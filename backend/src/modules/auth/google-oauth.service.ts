import crypto from "node:crypto";
import { query, pool } from "../../db/pool.js";
import { env } from "../../config/env.js";
import { auditRepository } from "../audit/audit.repository.js";

export const LEGACY_SEEDED_OWNER_EMAIL = "admin@flowmetrics.io";

export interface GoogleOAuthConfig {
  clientId?: string;
  clientSecret?: string;
  callbackUrl?: string;
  sessionSecret?: string;
  frontendUrl: string;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

export interface FlowmetricsUserRecord {
  id: string;
  email: string;
  name: string;
  role: string;
  is_active?: boolean;
}

export interface PendingInvitationMatch {
  id: string;
  organization_id: string;
  role_id: string;
  email: string;
}

export interface OnboardingDecisionInput {
  identity: GoogleIdentity;
  hasExistingIdentityLink: boolean;
  hasExistingUserByEmail: boolean;
  existingUserIsActive?: boolean;
  existingLinkMatchesSub: boolean;
  pendingInvitation: PendingInvitationMatch | null;
  organizationCount: number;
  ownerCount: number;
  soleActiveOwnerEmail?: string | null;
  bootstrapCompleted: boolean;
  bootstrapOwnerEmail?: string;
}

export type OnboardingDecision =
  | { action: "existing_linked" }
  | { action: "linked_by_email" }
  | { action: "accept_invitation"; roleId: "manager" | "member"; invitationId: string; organizationId: string }
  | { action: "bootstrap_owner" }
  | { action: "replace_seeded_owner"; replacedEmail: string }
  | {
      action: "reject";
      reason: string;
      code:
        | "unverified_email"
        | "account_disabled"
        | "identity_conflict"
        | "invitation_required"
        | "bootstrap_unavailable"
        | "bootstrap_email_mismatch";
    };

export type BootstrapMode = "fresh" | "replace_seeded_owner" | "disabled";

// Fixed 32-bit advisory lock key used to serialize one-time bootstrap across concurrent requests.
const BOOTSTRAP_ADVISORY_LOCK_KEY = 728391045;

export function getGoogleOAuthStatus(cfg: GoogleOAuthConfig): {
  configured: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!cfg.clientId?.trim()) missing.push("GOOGLE_CLIENT_ID");
  if (!cfg.clientSecret?.trim()) missing.push("GOOGLE_CLIENT_SECRET");
  if (!cfg.callbackUrl?.trim()) missing.push("GOOGLE_CALLBACK_URL");
  if (!cfg.sessionSecret?.trim()) missing.push("SESSION_SECRET");
  return { configured: missing.length === 0, missing };
}

function isLegacySeededOwnerSoleActive(
  ownerCount: number,
  soleActiveOwnerEmail?: string | null
): boolean {
  return (
    ownerCount === 1 &&
    Boolean(soleActiveOwnerEmail) &&
    soleActiveOwnerEmail!.trim().toLowerCase() === LEGACY_SEEDED_OWNER_EMAIL
  );
}

/**
 * Pure server-side onboarding policy evaluator.
 * - Never grants Owner/Manager arbitrarily.
 * - Blocks deactivated accounts everywhere.
 * - One-time Owner bootstrap requires: unclaimed system_bootstrap_state, verified Google email,
 *   exact match to BOOTSTRAP_OWNER_EMAIL, AND either:
 *     (a) zero organizations and zero active owners (fresh DB), OR
 *     (b) the sole active owner is the legacy seeded account `admin@flowmetrics.io` (safe replacement).
 * - Otherwise, new users MUST hold a valid pending invitation (capped at manager/member).
 */
export function evaluateOnboardingDecision(
  input: OnboardingDecisionInput
): OnboardingDecision {
  if (!input.identity.emailVerified) {
    return {
      action: "reject",
      code: "unverified_email",
      reason: "Your Google account email must be verified before signing in.",
    };
  }

  if (input.hasExistingIdentityLink) {
    if (input.existingUserIsActive === false) {
      return {
        action: "reject",
        code: "account_disabled",
        reason: "This account has been deactivated and can no longer sign in.",
      };
    }
    return { action: "existing_linked" };
  }

  if (input.hasExistingUserByEmail) {
    if (input.existingUserIsActive === false) {
      return {
        action: "reject",
        code: "account_disabled",
        reason: "This account has been deactivated and can no longer sign in.",
      };
    }
    if (!input.existingLinkMatchesSub) {
      return {
        action: "reject",
        code: "identity_conflict",
        reason: "This Flowmetrics account is already linked to a different Google identity.",
      };
    }
    return { action: "linked_by_email" };
  }

  // One-time initial Owner bootstrap or safe legacy seeded Owner replacement
  const normalizedBootstrap = input.bootstrapOwnerEmail?.trim().toLowerCase() || "";
  const normalizedEmail = input.identity.email.trim().toLowerCase();
  const isFreshEligible =
    !input.bootstrapCompleted &&
    input.organizationCount === 0 &&
    input.ownerCount === 0;
  const isSeededReplacementEligible =
    !input.bootstrapCompleted &&
    isLegacySeededOwnerSoleActive(input.ownerCount, input.soleActiveOwnerEmail);

  if (isSeededReplacementEligible && normalizedBootstrap && normalizedEmail === normalizedBootstrap) {
    return {
      action: "replace_seeded_owner",
      replacedEmail: LEGACY_SEEDED_OWNER_EMAIL,
    };
  }

  if (isFreshEligible && normalizedBootstrap) {
    if (normalizedEmail === normalizedBootstrap) {
      return { action: "bootstrap_owner" };
    }
    return {
      action: "reject",
      code: "bootstrap_email_mismatch",
      reason:
        "Initial Owner setup is restricted to the configured BOOTSTRAP_OWNER_EMAIL. Ask the Owner to invite you after setup completes.",
    };
  }

  if (isFreshEligible && !normalizedBootstrap) {
    return {
      action: "reject",
      code: "bootstrap_unavailable",
      reason:
        "No organization has been initialized yet. Set BOOTSTRAP_OWNER_EMAIL in backend/.env to authorize the first Owner account.",
    };
  }

  // Brand-new user with an explicit pending invitation (allowed after/alongside existing org)
  if (input.pendingInvitation) {
    const safeRole: "manager" | "member" =
      input.pendingInvitation.role_id === "manager" ? "manager" : "member";
    return {
      action: "accept_invitation",
      roleId: safeRole,
      invitationId: input.pendingInvitation.id,
      organizationId: input.pendingInvitation.organization_id,
    };
  }

  if (isSeededReplacementEligible && !normalizedBootstrap) {
    return {
      action: "reject",
      code: "bootstrap_unavailable",
      reason:
        "A legacy seeded Owner is still active. Set BOOTSTRAP_OWNER_EMAIL in backend/.env to replace it with your verified Google account, or sign in with an invited account.",
    };
  }

  if (isSeededReplacementEligible && normalizedBootstrap && normalizedEmail !== normalizedBootstrap) {
    return {
      action: "reject",
      code: "bootstrap_email_mismatch",
      reason:
        "Fresh Owner setup is restricted to the configured BOOTSTRAP_OWNER_EMAIL. Sign in with that Google account or ask an Owner for an invitation.",
    };
  }

  return {
    action: "reject",
    code: "invitation_required",
    reason:
      "This workspace already has an Owner. Ask an organization Owner to invite your email via Settings → Members & Roles before signing in with Google.",
  };
}

/**
 * Returns safe boolean bootstrap availability for the login screen.
 * NEVER exposes BOOTSTRAP_OWNER_EMAIL or existing user emails.
 */
export async function getBootstrapStatus(): Promise<{
  bootstrapReady: boolean;
  bootstrapMode: BootstrapMode;
  requiresInvitation: boolean;
  initialized: boolean;
}> {
  try {
    const [orgRes, ownersRes, bootRes] = await Promise.all([
      query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM organizations WHERE status = 'active'"),
      query<{ email: string }>(
        `SELECT LOWER(u.email) AS email
         FROM organization_members m
         INNER JOIN admin_users u ON u.id = m.user_id
         WHERE m.role_id = 'owner'
           AND m.status = 'active'
           AND COALESCE(u.is_active, true) = true`
      ),
      query<{ exists: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM system_bootstrap_state WHERE id = true) AS exists"
      ).catch(() => ({ rows: [{ exists: false }] })),
    ]);

    const orgCount = Number(orgRes.rows[0]?.cnt || 0);
    const activeOwnerEmails = ownersRes.rows.map((r) => r.email);
    const ownerCount = activeOwnerEmails.length;
    const soleActiveOwnerEmail = ownerCount === 1 ? activeOwnerEmails[0] : null;
    const bootstrapCompleted = Boolean(bootRes.rows[0]?.exists);
    const hasBootstrapEnv = Boolean(env.BOOTSTRAP_OWNER_EMAIL?.trim());

    if (!bootstrapCompleted && orgCount === 0 && ownerCount === 0) {
      return {
        bootstrapReady: hasBootstrapEnv,
        bootstrapMode: "fresh",
        requiresInvitation: false,
        initialized: false,
      };
    }

    if (!bootstrapCompleted && isLegacySeededOwnerSoleActive(ownerCount, soleActiveOwnerEmail)) {
      return {
        bootstrapReady: hasBootstrapEnv,
        bootstrapMode: "replace_seeded_owner",
        requiresInvitation: !hasBootstrapEnv,
        initialized: true,
      };
    }

    return {
      bootstrapReady: false,
      bootstrapMode: "disabled",
      requiresInvitation: true,
      initialized: true,
    };
  } catch {
    return {
      bootstrapReady: false,
      bootstrapMode: "disabled",
      requiresInvitation: true,
      initialized: true,
    };
  }
}

function slugifyOrgName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "flowmetrics-workspace";
}

function generateUnusableHash(): string {
  return crypto.createHash("sha256").update(crypto.randomBytes(48)).digest("hex");
}

function base64Url(input: Buffer | string): string {
  return (Buffer.isBuffer(input) ? input : Buffer.from(input))
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function fromBase64Url(input: string): string {
  let s = input.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Buffer.from(s, "base64").toString("utf-8");
}

/**
 * Generates CSRF state + PKCE verifier/challenge and returns an HMAC-signed cookie payload.
 */
export function createOAuthStateBundle(sessionSecret: string, ttlSeconds = 600): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
  cookieValue: string;
} {
  const state = base64Url(crypto.randomBytes(24));
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(
    crypto.createHash("sha256").update(codeVerifier).digest()
  );
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = base64Url(JSON.stringify({ state, codeVerifier, exp }));
  const sig = base64Url(
    crypto.createHmac("sha256", sessionSecret).update(body).digest()
  );
  return {
    state,
    codeVerifier,
    codeChallenge,
    cookieValue: `${body}.${sig}`,
  };
}

/**
 * Validates the signed state cookie against the callback `state` query param using timing-safe checks.
 */
export function verifyOAuthStateCookie(
  cookieValue: string | undefined,
  queryState: string | undefined,
  sessionSecret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): { valid: true; codeVerifier: string } | { valid: false; reason: string } {
  if (!cookieValue || !queryState) {
    return { valid: false, reason: "Missing OAuth state parameter or cookie." };
  }
  const parts = cookieValue.split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "Malformed OAuth state cookie." };
  }
  const [body, sig] = parts;
  const expectedSig = base64Url(
    crypto.createHmac("sha256", sessionSecret).update(body).digest()
  );

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: "Invalid OAuth state signature." };
  }

  let parsed: { state?: string; codeVerifier?: string; exp?: number };
  try {
    parsed = JSON.parse(fromBase64Url(body));
  } catch {
    return { valid: false, reason: "Corrupted OAuth state payload." };
  }

  if (!parsed.exp || parsed.exp < nowSeconds) {
    return { valid: false, reason: "OAuth state expired. Please try signing in again." };
  }
  if (!parsed.state || !parsed.codeVerifier) {
    return { valid: false, reason: "Incomplete OAuth state payload." };
  }

  const qBuf = Buffer.from(queryState);
  const sBuf = Buffer.from(parsed.state);
  if (qBuf.length !== sBuf.length || !crypto.timingSafeEqual(qBuf, sBuf)) {
    return { valid: false, reason: "OAuth state mismatch (possible CSRF)." };
  }

  return { valid: true, codeVerifier: parsed.codeVerifier };
}

export function buildGoogleAuthorizationUrl(
  cfg: Required<Pick<GoogleOAuthConfig, "clientId" | "callbackUrl">>,
  state: string,
  codeChallenge: string
): string {
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.callbackUrl,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode(
  cfg: Required<Pick<GoogleOAuthConfig, "clientId" | "clientSecret" | "callbackUrl">>,
  code: string,
  codeVerifier: string
): Promise<{ idToken: string; accessToken: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.callbackUrl,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
  });

  if (!res.ok) {
    throw new Error(`Google token exchange failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    id_token?: string;
    access_token?: string;
  };
  if (!data.id_token) {
    throw new Error("Google token response did not include an id_token.");
  }

  return {
    idToken: data.id_token,
    accessToken: data.access_token || "",
  };
}

/**
 * Pure validator for Google tokeninfo claims (audience, issuer, expiration, verified email).
 */
export function validateGoogleTokenClaims(
  claims: Record<string, unknown>,
  expectedClientId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): GoogleIdentity {
  const aud = String(claims.aud || "");
  if (aud !== expectedClientId) {
    throw new Error("Google token audience does not match GOOGLE_CLIENT_ID.");
  }

  const iss = String(claims.iss || "");
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") {
    throw new Error("Invalid Google token issuer.");
  }

  const exp = Number(claims.exp || 0);
  if (!Number.isFinite(exp) || exp < nowSeconds) {
    throw new Error("Google token has expired.");
  }

  const sub = String(claims.sub || "").trim();
  const email = String(claims.email || "").trim().toLowerCase();
  const emailVerified =
    claims.email_verified === true || claims.email_verified === "true";

  if (!sub || !email) {
    throw new Error("Google identity is missing required subject or email.");
  }
  if (!emailVerified) {
    throw new Error("Google account email must be verified before signing in.");
  }

  return {
    sub,
    email,
    emailVerified: true,
    name: String(claims.name || email.split("@")[0] || "Flowmetrics User").trim(),
    picture: typeof claims.picture === "string" ? claims.picture : undefined,
  };
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string
): Promise<GoogleIdentity> {
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );
  if (!res.ok) {
    throw new Error(`Google identity verification failed (HTTP ${res.status}).`);
  }
  const claims = (await res.json()) as Record<string, unknown>;
  return validateGoogleTokenClaims(claims, expectedClientId);
}

/**
 * Safely finds, links, bootstraps (fresh DB), replaces legacy seeded Owner (one-time,
 * preserving organizations/projects/audit logs via soft-deactivation), or accepts an explicit
 * invitation for a verified Google identity.
 * Concurrency-safe via pg_advisory_xact_lock + singleton system_bootstrap_state PK.
 */
export async function findOrCreateGoogleUser(
  identity: GoogleIdentity,
  options?: { bootstrapOwnerEmail?: string; bootstrapOrgName?: string }
): Promise<{
  user: FlowmetricsUserRecord;
  outcome:
    | "existing_linked"
    | "linked_by_email"
    | "accepted_invitation"
    | "bootstrapped_owner"
    | "replaced_seeded_owner";
  organizationId?: string;
}> {
  if (!identity.emailVerified) {
    throw new Error("Cannot link or create account for an unverified email.");
  }

  const bootstrapOwnerEmail = (options?.bootstrapOwnerEmail ?? env.BOOTSTRAP_OWNER_EMAIL)?.trim().toLowerCase();
  const bootstrapOrgName = (options?.bootstrapOrgName ?? env.BOOTSTRAP_ORG_NAME)?.trim() || "Flowmetrics Workspace";

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // 1. Check existing Google identity link
    const byIdentity = await client.query<FlowmetricsUserRecord>(
      `SELECT u.id, u.email, u.name, u.role, COALESCE(u.is_active, true) AS is_active
       FROM user_identities ui
       INNER JOIN admin_users u ON u.id = ui.user_id
       WHERE ui.provider = 'google' AND ui.provider_user_id = $1
       LIMIT 1`,
      [identity.sub]
    );
    if (byIdentity.rowCount && byIdentity.rows[0]) {
      const existing = byIdentity.rows[0];
      if (existing.is_active === false) {
        throw new Error("This account has been deactivated and can no longer sign in.");
      }
      await client.query(
        `UPDATE user_identities
         SET email = $2, email_verified = true, profile = $3::jsonb, updated_at = NOW()
         WHERE provider = 'google' AND provider_user_id = $1`,
        [identity.sub, identity.email, JSON.stringify({ name: identity.name, picture: identity.picture || null })]
      );
      await client.query("COMMIT");
      return { user: existing, outcome: "existing_linked" };
    }

    // 2. Check existing Flowmetrics user by verified email
    const byEmail = await client.query<FlowmetricsUserRecord>(
      `SELECT id, email, name, role, COALESCE(is_active, true) AS is_active
       FROM admin_users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [identity.email]
    );
    const existingUser = byEmail.rows[0] || null;
    let existingLinkMatchesSub = true;
    if (existingUser) {
      const existingLink = await client.query<{ provider_user_id: string }>(
        `SELECT provider_user_id FROM user_identities WHERE user_id = $1 AND provider = 'google' LIMIT 1`,
        [existingUser.id]
      );
      if (existingLink.rowCount && existingLink.rows[0].provider_user_id !== identity.sub) {
        existingLinkMatchesSub = false;
      }
    }

    if (existingUser) {
      const decision = evaluateOnboardingDecision({
        identity,
        hasExistingIdentityLink: false,
        hasExistingUserByEmail: true,
        existingUserIsActive: existingUser.is_active !== false,
        existingLinkMatchesSub,
        pendingInvitation: null,
        organizationCount: 1,
        ownerCount: 1,
        bootstrapCompleted: true,
      });
      if (decision.action === "reject") {
        throw new Error(decision.reason);
      }

      await client.query(
        `INSERT INTO user_identities (user_id, provider, provider_user_id, email, email_verified, profile)
         VALUES ($1, 'google', $2, $3, true, $4::jsonb)
         ON CONFLICT (provider, provider_user_id) DO NOTHING`,
        [existingUser.id, identity.sub, identity.email, JSON.stringify({ name: identity.name, picture: identity.picture || null })]
      );
      await client.query("COMMIT");
      return { user: existingUser, outcome: "linked_by_email" };
    }

    // Serialize brand-new provisioning so concurrent requests cannot race for Owner.
    await client.query("SELECT pg_advisory_xact_lock($1)", [BOOTSTRAP_ADVISORY_LOCK_KEY]);

    // 3. Look up valid pending invitation matching the verified email
    const invRes = await client.query<PendingInvitationMatch>(
      `SELECT id, organization_id, role_id, email
       FROM organization_invitations
       WHERE LOWER(email) = LOWER($1)
         AND status = 'pending'
         AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [identity.email]
    );
    const pendingInvitation = invRes.rows[0] || null;

    // 4. Inspect bootstrap eligibility strictly inside the locked transaction
    const [orgCntRes, activeOwnersRes, bootRes] = await Promise.all([
      client.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM organizations WHERE status = 'active'"),
      client.query<{ user_id: string; email: string }>(
        `SELECT DISTINCT u.id AS user_id, LOWER(u.email) AS email
         FROM organization_members m
         INNER JOIN admin_users u ON u.id = m.user_id
         WHERE m.role_id = 'owner'
           AND m.status = 'active'
           AND COALESCE(u.is_active, true) = true`
      ),
      client.query<{ exists: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM system_bootstrap_state WHERE id = true) AS exists"
      ),
    ]);

    const ownerCount = activeOwnersRes.rows.length;
    const soleActiveOwnerEmail = ownerCount === 1 ? activeOwnersRes.rows[0]!.email : null;

    const decision = evaluateOnboardingDecision({
      identity,
      hasExistingIdentityLink: false,
      hasExistingUserByEmail: false,
      existingLinkMatchesSub: true,
      pendingInvitation,
      organizationCount: Number(orgCntRes.rows[0]?.cnt || 0),
      ownerCount,
      soleActiveOwnerEmail,
      bootstrapCompleted: Boolean(bootRes.rows[0]?.exists),
      bootstrapOwnerEmail,
    });

    if (decision.action === "reject") {
      throw new Error(decision.reason);
    }

    // 5A. Safe one-time replacement of legacy seeded admin@flowmetrics.io Owner
    if (decision.action === "replace_seeded_owner") {
      const legacyOwnerId = activeOwnersRes.rows[0]!.user_id;

      // Collect organizations owned by legacy seeded admin (preserve all orgs & project data!)
      const legacyOrgs = await client.query<{ organization_id: string }>(
        `SELECT DISTINCT organization_id
         FROM organization_members
         WHERE user_id = $1 AND role_id = 'owner' AND status = 'active'`,
        [legacyOwnerId]
      );
      const primaryOrgId = legacyOrgs.rows[0]?.organization_id;
      if (!primaryOrgId) {
        throw new Error("No active organization found for the legacy seeded Owner.");
      }

      const inserted = await client.query<FlowmetricsUserRecord>(
        `INSERT INTO admin_users (email, password_hash, name, role, is_active)
         VALUES ($1, $2, $3, 'owner', true)
         RETURNING id, email, name, role, is_active`,
        [identity.email, generateUnusableHash(), identity.name]
      );
      const newOwner = inserted.rows[0]!;

      await client.query(
        `INSERT INTO user_profiles (user_id, full_name, avatar_url)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO NOTHING`,
        [newOwner.id, identity.name, identity.picture || null]
      );

      await client.query(
        `INSERT INTO user_identities (user_id, provider, provider_user_id, email, email_verified, profile)
         VALUES ($1, 'google', $2, $3, true, $4::jsonb)`,
        [newOwner.id, identity.sub, identity.email, JSON.stringify({ name: identity.name, picture: identity.picture || null })]
      );

      for (const row of legacyOrgs.rows) {
        await client.query(
          `INSERT INTO organization_members (organization_id, user_id, role_id, status)
           VALUES ($1, $2, 'owner', 'active')
           ON CONFLICT (organization_id, user_id) DO UPDATE
             SET role_id = 'owner', status = 'active', updated_at = NOW()`,
          [row.organization_id, newOwner.id]
        );
      }

      // Soft-deactivate legacy seeded account (preserves ALL FKs, comments, projects, audit logs)
      await client.query(
        `UPDATE admin_users
         SET is_active = false,
             disabled_at = NOW(),
             disabled_reason = 'Replaced by verified Google bootstrap Owner',
             role = 'disabled',
             password_hash = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [legacyOwnerId, generateUnusableHash()]
      );

      await client.query(
        `UPDATE organization_members
         SET role_id = 'member', status = 'inactive', updated_at = NOW()
         WHERE user_id = $1`,
        [legacyOwnerId]
      );

      await client.query(`DELETE FROM sessions WHERE user_id = $1`, [legacyOwnerId]);
      await client.query(`DELETE FROM user_identities WHERE user_id = $1`, [legacyOwnerId]);

      // Singleton row permanently locks bootstrap against concurrent or future reuse.
      await client.query(
        `INSERT INTO system_bootstrap_state (id, owner_user_id, organization_id, claimed_email, method, replaced_owner_email)
         VALUES (true, $1, $2, $3, 'google_oauth_owner_replacement', $4)`,
        [newOwner.id, primaryOrgId, identity.email, decision.replacedEmail]
      );

      await client.query("COMMIT");

      void auditRepository
        .logAction({
          orgId: primaryOrgId,
          actorId: newOwner.id,
          actorEmail: newOwner.email,
          action: "auth.seeded_owner_replaced",
          resourceType: "admin_user",
          resourceId: legacyOwnerId,
          metadata: {
            provider: "google",
            replacedOwnerEmail: decision.replacedEmail,
            newOwnerEmail: newOwner.email,
            orgsTransferred: legacyOrgs.rows.length,
          },
        })
        .catch(() => undefined);

      return { user: newOwner, outcome: "replaced_seeded_owner", organizationId: primaryOrgId };
    }

    // 5B. One-time fresh DB bootstrap
    if (decision.action === "bootstrap_owner") {
      const inserted = await client.query<FlowmetricsUserRecord>(
        `INSERT INTO admin_users (email, password_hash, name, role, is_active)
         VALUES ($1, $2, $3, 'owner', true)
         RETURNING id, email, name, role, is_active`,
        [identity.email, generateUnusableHash(), identity.name]
      );
      const ownerUser = inserted.rows[0]!;

      await client.query(
        `INSERT INTO user_profiles (user_id, full_name, avatar_url)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO NOTHING`,
        [ownerUser.id, identity.name, identity.picture || null]
      );

      await client.query(
        `INSERT INTO user_identities (user_id, provider, provider_user_id, email, email_verified, profile)
         VALUES ($1, 'google', $2, $3, true, $4::jsonb)`,
        [ownerUser.id, identity.sub, identity.email, JSON.stringify({ name: identity.name, picture: identity.picture || null })]
      );

      const orgSlug = slugifyOrgName(bootstrapOrgName);
      const orgInserted = await client.query<{ id: string }>(
        `INSERT INTO organizations (name, slug, status)
         VALUES ($1, $2, 'active')
         RETURNING id`,
        [bootstrapOrgName, orgSlug]
      );
      const orgId = orgInserted.rows[0]!.id;

      await client.query(
        `INSERT INTO organization_members (organization_id, user_id, role_id, status)
         VALUES ($1, $2, 'owner', 'active')`,
        [orgId, ownerUser.id]
      );

      await client.query(
        `INSERT INTO system_bootstrap_state (id, owner_user_id, organization_id, claimed_email, method)
         VALUES (true, $1, $2, $3, 'google_oauth_bootstrap')`,
        [ownerUser.id, orgId, identity.email]
      );

      await client.query("COMMIT");

      void auditRepository
        .logAction({
          orgId,
          actorId: ownerUser.id,
          actorEmail: ownerUser.email,
          action: "auth.initial_owner_bootstrap",
          resourceType: "organization",
          resourceId: orgId,
          metadata: { provider: "google", assignedRole: "owner" },
        })
        .catch(() => undefined);

      return { user: ownerUser, outcome: "bootstrapped_owner", organizationId: orgId };
    }

    if (decision.action !== "accept_invitation") {
      throw new Error("Onboarding policy did not authorize account creation.");
    }

    // 5C. Explicit pending invitation acceptance
    const inserted = await client.query<FlowmetricsUserRecord>(
      `INSERT INTO admin_users (email, password_hash, name, role, is_active)
       VALUES ($1, $2, $3, $4, true)
       RETURNING id, email, name, role, is_active`,
      [identity.email, generateUnusableHash(), identity.name, decision.roleId]
    );
    const invitedUser = inserted.rows[0]!;

    await client.query(
      `INSERT INTO user_profiles (user_id, full_name, avatar_url)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO NOTHING`,
      [invitedUser.id, identity.name, identity.picture || null]
    );

    await client.query(
      `INSERT INTO user_identities (user_id, provider, provider_user_id, email, email_verified, profile)
       VALUES ($1, 'google', $2, $3, true, $4::jsonb)`,
      [invitedUser.id, identity.sub, identity.email, JSON.stringify({ name: identity.name, picture: identity.picture || null })]
    );

    await client.query(
      `INSERT INTO organization_members (organization_id, user_id, role_id, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [decision.organizationId, invitedUser.id, decision.roleId]
    );

    await client.query(
      `UPDATE organization_invitations
       SET status = 'accepted'
       WHERE id = $1 AND status = 'pending'`,
      [decision.invitationId]
    );

    await client.query("COMMIT");

    void auditRepository
      .logAction({
        orgId: decision.organizationId,
        actorId: invitedUser.id,
        actorEmail: invitedUser.email,
        action: "auth.google_invitation_accepted",
        resourceType: "admin_user",
        resourceId: invitedUser.id,
        metadata: {
          provider: "google",
          invitationId: decision.invitationId,
          assignedRole: decision.roleId,
        },
      })
      .catch(() => undefined);

    return {
      user: invitedUser,
      outcome: "accepted_invitation",
      organizationId: decision.organizationId,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function createPersistentSession(
  userId: string,
  ttlSeconds: number,
  userAgent?: string,
  ipAddress?: string
): Promise<string> {
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  await query(
    `INSERT INTO sessions (session_token, user_id, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5)`,
    [sessionToken, userId, expiresAt, userAgent || null, ipAddress || null]
  );
  return sessionToken;
}

export async function deletePersistentSession(sessionToken: string | undefined): Promise<void> {
  if (!sessionToken) return;
  await query(`DELETE FROM sessions WHERE session_token = $1`, [sessionToken]).catch(() => undefined);
}
