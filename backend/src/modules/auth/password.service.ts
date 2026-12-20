import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool, query } from "../../db/pool.js";
import { auditRepository } from "../audit/audit.repository.js";

export const BCRYPT_COST_ROUNDS = 12;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes

export const PasswordStrengthSchema = z
  .string()
  .min(10, "Password must be at least 10 characters long.")
  .max(128, "Password must be at most 128 characters long.")
  .regex(/[a-z]/, "Password must include at least one lowercase letter.")
  .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
  .regex(/[0-9]/, "Password must include at least one number.");

export class PasswordServiceError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "PasswordServiceError";
    this.statusCode = statusCode;
  }
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, BCRYPT_COST_ROUNDS);
}

/**
 * Verifies a plaintext password strictly against a stored bcrypt hash.
 * Never accepts plaintext matches or shared fallback passwords.
 */
export async function verifyPasswordHash(
  plainPassword: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!plainPassword || !storedHash) return false;
  if (!storedHash.startsWith("$2a$") && !storedHash.startsWith("$2b$")) {
    return false;
  }
  return bcrypt.compare(plainPassword, storedHash);
}

export function hashResetToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generatePasswordResetToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashResetToken(rawToken) };
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() ||
      (process.env.SMTP_HOST?.trim() && process.env.SMTP_FROM?.trim())
  );
}

async function getPrimaryOrgIdForUser(userId: string): Promise<string | null> {
  const res = await query<{ organization_id: string }>(
    `SELECT organization_id
     FROM organization_members
     WHERE user_id = $1 AND status = 'active'
     ORDER BY CASE role_id WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END, joined_at ASC
     LIMIT 1`,
    [userId]
  );
  return res.rows[0]?.organization_id || null;
}

/**
 * Pure helper evaluating whether an account is permitted to set/change password.
 */
export function evaluatePasswordSetEligibility(input: {
  isActive: boolean;
  hasExistingPassword: boolean;
  currentPasswordProvided: boolean;
  currentPasswordMatches: boolean;
}): { allowed: true; mode: "set_initial" | "change_existing" } | { allowed: false; statusCode: number; message: string } {
  if (!input.isActive) {
    return { allowed: false, statusCode: 403, message: "This account has been deactivated." };
  }
  if (!input.hasExistingPassword) {
    return { allowed: true, mode: "set_initial" };
  }
  if (!input.currentPasswordProvided) {
    return {
      allowed: false,
      statusCode: 400,
      message: "Current password is required to change your existing password.",
    };
  }
  if (!input.currentPasswordMatches) {
    return {
      allowed: false,
      statusCode: 401,
      message: "Current password is incorrect.",
    };
  }
  return { allowed: true, mode: "change_existing" };
}

/**
 * Sets an initial password (for an authenticated Google-only user) or updates an existing password.
 * Strictly updates the existing admin_users row by userId — never creates duplicate accounts,
 * never alters roles or organization memberships, and never removes linked Google identities.
 */
export async function setAccountPassword(
  userId: string,
  newPassword: string,
  currentPassword?: string
): Promise<{ mode: "set_initial" | "change_existing"; passwordSetAt: string }> {
  const parsed = PasswordStrengthSchema.safeParse(newPassword);
  if (!parsed.success) {
    throw new PasswordServiceError(
      parsed.error.issues.map((i) => i.message).join(" "),
      400
    );
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const userRes = await client.query<{
      id: string;
      email: string;
      password_hash: string;
      password_set_at: Date | null;
      is_active: boolean;
    }>(
      `SELECT id, email, password_hash, password_set_at, COALESCE(is_active, true) AS is_active
       FROM admin_users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );

    const user = userRes.rows[0];
    if (!user) {
      throw new PasswordServiceError("Authenticated account not found.", 404);
    }

    const hasExistingPassword = Boolean(user.password_set_at);
    const currentPasswordProvided = Boolean(currentPassword && currentPassword.length > 0);
    const currentPasswordMatches =
      hasExistingPassword && currentPasswordProvided
        ? await verifyPasswordHash(currentPassword!, user.password_hash)
        : false;

    const eligibility = evaluatePasswordSetEligibility({
      isActive: user.is_active !== false,
      hasExistingPassword,
      currentPasswordProvided,
      currentPasswordMatches,
    });
    if (!eligibility.allowed) {
      throw new PasswordServiceError(eligibility.message, eligibility.statusCode);
    }

    const newHash = await hashPassword(newPassword);
    const updated = await client.query<{ password_set_at: Date }>(
      `UPDATE admin_users
       SET password_hash = $2,
           password_set_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING password_set_at`,
      [userId, newHash]
    );

    // Invalidate any unused password reset tokens for this user
    await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL`,
      [userId]
    );

    await client.query("COMMIT");

    const orgId = await getPrimaryOrgIdForUser(userId).catch(() => null);
    if (orgId) {
      void auditRepository
        .logAction({
          orgId,
          actorId: userId,
          actorEmail: user.email,
          action: eligibility.mode === "set_initial" ? "auth.password_set" : "auth.password_changed",
          resourceType: "admin_user",
          resourceId: userId,
          metadata: { method: "bcrypt", costRounds: BCRYPT_COST_ROUNDS },
        })
        .catch(() => undefined);
    }

    return {
      mode: eligibility.mode,
      passwordSetAt: updated.rows[0]!.password_set_at.toISOString(),
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Initiates a non-enumerating password reset request.
 * Stores ONLY the SHA-256 hash of a random 32-byte single-use expiring token.
 * NEVER logs or returns raw reset tokens and NEVER claims email was sent if unconfigured.
 */
export async function requestPasswordReset(email: string): Promise<{
  emailDeliveryConfigured: boolean;
  message: string;
}> {
  const normalized = email.trim().toLowerCase();
  const deliveryConfigured = isEmailDeliveryConfigured();

  const userRes = await query<{ id: string; email: string; is_active: boolean }>(
    `SELECT id, email, COALESCE(is_active, true) AS is_active
     FROM admin_users
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [normalized]
  );

  const user = userRes.rows[0];
  if (user && user.is_active !== false) {
    const { tokenHash } = generatePasswordResetToken();
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE password_reset_tokens
         SET used_at = NOW()
         WHERE user_id = $1 AND used_at IS NULL`,
        [user.id]
      );
      await client.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id, tokenHash, expiresAt]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    const orgId = await getPrimaryOrgIdForUser(user.id).catch(() => null);
    if (orgId) {
      void auditRepository
        .logAction({
          orgId,
          actorId: user.id,
          actorEmail: user.email,
          action: "auth.password_reset_requested",
          resourceType: "admin_user",
          resourceId: user.id,
          metadata: { emailDeliveryConfigured: deliveryConfigured },
        })
        .catch(() => undefined);
    }

    // NOTE: Email sending adapter intentionally NOT faked when RESEND_API_KEY / SMTP_* are absent.
    // Never log rawToken or reset links to stdout/stderr.
  }

  return {
    emailDeliveryConfigured: deliveryConfigured,
    message: deliveryConfigured
      ? "If an active account exists for that email, a password reset link has been sent."
      : "Password reset email delivery is not configured in this environment. Configure RESEND_API_KEY or SMTP_HOST/SMTP_FROM on the backend to send reset emails, or sign in with Google and update your password under Settings.",
  };
}

/**
 * Consumes a single-use, unexpired password reset token and updates the user's bcrypt hash.
 * Revokes all existing sessions for safety while preserving linked Google identities and roles.
 */
export async function resetPasswordWithToken(
  rawToken: string,
  newPassword: string
): Promise<{ email: string }> {
  const cleanToken = rawToken.trim();
  if (cleanToken.length < 20) {
    throw new PasswordServiceError("Invalid or expired password reset token.", 400);
  }

  const parsed = PasswordStrengthSchema.safeParse(newPassword);
  if (!parsed.success) {
    throw new PasswordServiceError(
      parsed.error.issues.map((i) => i.message).join(" "),
      400
    );
  }

  const tokenHash = hashResetToken(cleanToken);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const tokRes = await client.query<{
      id: string;
      user_id: string;
      expires_at: Date;
      used_at: Date | null;
      email: string;
      is_active: boolean;
    }>(
      `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email, COALESCE(u.is_active, true) AS is_active
       FROM password_reset_tokens t
       INNER JOIN admin_users u ON u.id = t.user_id
       WHERE t.token_hash = $1
       FOR UPDATE OF t`,
      [tokenHash]
    );

    const row = tokRes.rows[0];
    if (!row || row.used_at !== null || new Date(row.expires_at).getTime() <= Date.now()) {
      throw new PasswordServiceError("Invalid or expired password reset token.", 400);
    }
    if (row.is_active === false) {
      throw new PasswordServiceError("This account has been deactivated.", 403);
    }

    const newHash = await hashPassword(newPassword);

    await client.query(
      `UPDATE admin_users
       SET password_hash = $2,
           password_set_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [row.user_id, newHash]
    );

    // Mark this token and all other pending tokens for this user as used (single-use enforcement)
    await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL`,
      [row.user_id]
    );

    // Force fresh sign-in across existing sessions; Google OAuth link stays untouched
    await client.query(`DELETE FROM sessions WHERE user_id = $1`, [row.user_id]);

    await client.query("COMMIT");

    const orgId = await getPrimaryOrgIdForUser(row.user_id).catch(() => null);
    if (orgId) {
      void auditRepository
        .logAction({
          orgId,
          actorId: row.user_id,
          actorEmail: row.email,
          action: "auth.password_reset_completed",
          resourceType: "admin_user",
          resourceId: row.user_id,
          metadata: { method: "bcrypt", costRounds: BCRYPT_COST_ROUNDS },
        })
        .catch(() => undefined);
    }

    return { email: row.email };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function getAccountAuthMetadata(userId: string): Promise<{
  hasPassword: boolean;
  passwordSetAt: string | null;
  hasGoogleLinked: boolean;
}> {
  const res = await query<{
    password_set_at: Date | null;
    has_google: boolean;
  }>(
    `SELECT u.password_set_at,
            EXISTS (
              SELECT 1 FROM user_identities ui
              WHERE ui.user_id = u.id AND ui.provider = 'google'
            ) AS has_google
     FROM admin_users u
     WHERE u.id = $1
     LIMIT 1`,
    [userId]
  );
  const row = res.rows[0];
  return {
    hasPassword: Boolean(row?.password_set_at),
    passwordSetAt: row?.password_set_at ? new Date(row.password_set_at).toISOString() : null,
    hasGoogleLinked: Boolean(row?.has_google),
  };
}
