import { Router, Request, Response } from "express";
import { z } from "zod";
import { query } from "../db/pool.js";
import { env } from "../config/env.js";
import { signJwt } from "../utils/jwt.js";
import { sendSuccess, sendError } from "../utils/response.js";
import {
  authMiddleware,
  AuthenticatedRequest,
  JWT_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  parseCookieHeader,
} from "../middleware/auth.middleware.js";
import { authRateLimiter } from "../middleware/rateLimit.middleware.js";
import {
  buildGoogleAuthorizationUrl,
  createOAuthStateBundle,
  createPersistentSession,
  deletePersistentSession,
  exchangeGoogleCode,
  findOrCreateGoogleUser,
  getBootstrapStatus,
  getGoogleOAuthStatus,
  verifyGoogleIdToken,
  verifyOAuthStateCookie,
} from "../modules/auth/google-oauth.service.js";
import {
  getAccountAuthMetadata,
  PasswordServiceError,
  requestPasswordReset,
  resetPasswordWithToken,
  setAccountPassword,
  verifyPasswordHash,
} from "../modules/auth/password.service.js";

export const authRouter = Router();

const OAUTH_STATE_COOKIE = "flowmetrics_oauth_state";
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours

const LoginSchema = z.object({
  email: z.string().email("Valid email address is required").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

const SetPasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(1, "New password is required"),
});

const ForgotPasswordSchema = z.object({
  email: z.string().email("Valid email address is required").toLowerCase(),
});

const ResetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token is required"),
  newPassword: z.string().min(1, "New password is required"),
});

function authCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds * 1000,
  };
}

function redirectWithAuthError(res: Response, message: string): void {
  const url = `${env.FRONTEND_URL}/?auth_error=${encodeURIComponent(message)}`;
  res.redirect(302, url);
}

/**
 * POST /api/auth/login
 * Email/password login issuing both HttpOnly JWT cookie and Bearer token response.
 */
authRouter.post("/login", authRateLimiter, async (req: Request, res: Response) => {
  const parseResult = LoginSchema.safeParse(req.body);
  if (!parseResult.success) {
    sendError(res, "Validation Error", "Invalid login parameters", 400, parseResult.error.issues);
    return;
  }

  const { email, password } = parseResult.data;

  try {
    let authenticatedUser: { id: string; email: string; name: string; role: string } | null = null;

    let dbRes;
    try {
      dbRes = await query<{
        id: string;
        email: string;
        name: string;
        role: string;
        password_hash: string;
        password_set_at: Date | null;
        is_active: boolean;
      }>(
        `SELECT id, email, name, role, password_hash, password_set_at, COALESCE(is_active, true) AS is_active
         FROM admin_users
         WHERE LOWER(email) = LOWER($1)
         LIMIT 1`,
        [email]
      );
    } catch (dbErr) {
      console.error("[Auth] Login failed because PostgreSQL is unavailable:", dbErr instanceof Error ? dbErr.message : dbErr);
      sendError(
        res,
        "Service Unavailable",
        "Database is unavailable. Authentication cannot proceed until PostgreSQL is online and initialized.",
        503
      );
      return;
    }

    if (dbRes.rowCount && dbRes.rows[0]) {
      const row = dbRes.rows[0];
      if (row.is_active === false) {
        sendError(res, "Forbidden", "This account has been deactivated and can no longer sign in.", 403);
        return;
      }
      if (row.password_set_at) {
        const valid = await verifyPasswordHash(password, row.password_hash);
        if (valid) {
          authenticatedUser = {
            id: row.id,
            email: row.email,
            name: row.name,
            role: row.role || "member",
          };
        }
      }
    }

    if (!authenticatedUser) {
      sendError(res, "Unauthorized", "Invalid email or password", 401);
      return;
    }

    const token = signJwt(
      {
        sub: authenticatedUser.id,
        email: authenticatedUser.email,
        name: authenticatedUser.name,
        role: authenticatedUser.role,
      },
      SESSION_TTL_SECONDS,
      env.JWT_SECRET
    );

    // Persist session row in PostgreSQL (fail closed if DB write fails)
    const sessionToken = await createPersistentSession(
      authenticatedUser.id,
      SESSION_TTL_SECONDS,
      req.get("user-agent"),
      req.ip
    );
    res.cookie(SESSION_COOKIE_NAME, sessionToken, authCookieOptions(SESSION_TTL_SECONDS));
    res.cookie(JWT_COOKIE_NAME, token, authCookieOptions(SESSION_TTL_SECONDS));

    sendSuccess(res, {
      token,
      tokenType: "Bearer",
      expiresIn: SESSION_TTL_SECONDS,
      user: authenticatedUser,
    });
  } catch (error) {
    console.error("Login authentication error:", error instanceof Error ? error.message : "unknown");
    sendError(res, "Internal Server Error", "Authentication processing failed", 500);
  }
});

/**
 * GET /api/auth/google/status
 * Reports Google OAuth config status and safe boolean bootstrap readiness (never exposes secrets or emails).
 */
authRouter.get("/google/status", async (_req: Request, res: Response) => {
  const status = getGoogleOAuthStatus({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    callbackUrl: env.GOOGLE_CALLBACK_URL,
    sessionSecret: env.SESSION_SECRET,
    frontendUrl: env.FRONTEND_URL,
  });
  const bootstrap = await getBootstrapStatus();
  sendSuccess(res, {
    configured: status.configured,
    bootstrapReady: bootstrap.bootstrapReady,
    bootstrapMode: bootstrap.bootstrapMode,
    requiresInvitation: bootstrap.requiresInvitation,
    initialized: bootstrap.initialized,
    ...(env.NODE_ENV !== "production" ? { missing: status.missing } : {}),
  });
});

/**
 * GET /api/auth/google
 * Initiates Google OAuth 2.0 Authorization Code Flow with CSRF state + PKCE.
 */
authRouter.get("/google", authRateLimiter, (_req: Request, res: Response) => {
  const status = getGoogleOAuthStatus({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    callbackUrl: env.GOOGLE_CALLBACK_URL,
    sessionSecret: env.SESSION_SECRET,
    frontendUrl: env.FRONTEND_URL,
  });

  if (!status.configured) {
    sendError(
      res,
      "OAuth Not Configured",
      `Google OAuth is unavailable. Missing backend environment variables: ${status.missing.join(", ")}.`,
      503
    );
    return;
  }

  const bundle = createOAuthStateBundle(env.SESSION_SECRET!);
  res.cookie(OAUTH_STATE_COOKIE, bundle.cookieValue, authCookieOptions(600));

  const redirectUrl = buildGoogleAuthorizationUrl(
    {
      clientId: env.GOOGLE_CLIENT_ID!,
      callbackUrl: env.GOOGLE_CALLBACK_URL!,
    },
    bundle.state,
    bundle.codeChallenge
  );
  res.redirect(302, redirectUrl);
});

/**
 * GET /api/auth/google/callback
 * Validates state/PKCE, verifies Google identity & verified email, upserts/links user
 * in PostgreSQL, issues persistent session + HttpOnly JWT cookies, redirects to workspace.
 */
authRouter.get("/google/callback", authRateLimiter, async (req: Request, res: Response) => {
  const status = getGoogleOAuthStatus({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    callbackUrl: env.GOOGLE_CALLBACK_URL,
    sessionSecret: env.SESSION_SECRET,
    frontendUrl: env.FRONTEND_URL,
  });

  if (!status.configured) {
    redirectWithAuthError(res, "Google OAuth is not configured on the backend.");
    return;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const stateCookie = cookies[OAUTH_STATE_COOKIE];
  res.clearCookie(OAUTH_STATE_COOKIE, { path: "/" });

  if (typeof req.query.error === "string") {
    redirectWithAuthError(res, `Google sign-in was cancelled or denied (${req.query.error}).`);
    return;
  }

  const code = typeof req.query.code === "string" ? req.query.code : undefined;
  const queryState = typeof req.query.state === "string" ? req.query.state : undefined;

  const stateCheck = verifyOAuthStateCookie(stateCookie, queryState, env.SESSION_SECRET!);
  if (!stateCheck.valid) {
    redirectWithAuthError(res, stateCheck.reason);
    return;
  }

  if (!code) {
    redirectWithAuthError(res, "Google callback did not include an authorization code.");
    return;
  }

  try {
    const tokens = await exchangeGoogleCode(
      {
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        callbackUrl: env.GOOGLE_CALLBACK_URL!,
      },
      code,
      stateCheck.codeVerifier
    );

    const identity = await verifyGoogleIdToken(tokens.idToken, env.GOOGLE_CLIENT_ID!);
    const { user } = await findOrCreateGoogleUser(identity);

    const sessionToken = await createPersistentSession(
      user.id,
      SESSION_TTL_SECONDS,
      req.get("user-agent"),
      req.ip
    );

    const jwtToken = signJwt(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
      SESSION_TTL_SECONDS,
      env.JWT_SECRET
    );

    res.cookie(SESSION_COOKIE_NAME, sessionToken, authCookieOptions(SESSION_TTL_SECONDS));
    res.cookie(JWT_COOKIE_NAME, jwtToken, authCookieOptions(SESSION_TTL_SECONDS));

    res.redirect(302, `${env.FRONTEND_URL}/admin`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Google authentication failed.";
    console.error("[Auth] Google OAuth callback error:", msg);
    redirectWithAuthError(res, msg);
  }
});

/**
 * GET /api/auth/me
 * Retrieves current authenticated user profile, linked auth methods, and org memberships.
 */
authRouter.get("/me", authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    let organizations: Array<Record<string, unknown>> = [];
    try {
      const orgRes = await query<Record<string, unknown>>(
        `SELECT o.id, o.name, o.slug, m.role_id
         FROM organization_members m
         INNER JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1 AND m.status = 'active' AND o.status = 'active'
         ORDER BY o.created_at ASC`,
        [req.user!.id]
      );
      organizations = orgRes.rows;
    } catch {
      organizations = [];
    }

    const authMethods = await getAccountAuthMetadata(req.user!.id).catch(() => ({
      hasPassword: false,
      passwordSetAt: null,
      hasGoogleLinked: false,
    }));

    sendSuccess(res, {
      user: req.user,
      organizations,
      authMethods,
    });
  } catch {
    sendError(res, "Internal Server Error", "Failed to fetch authenticated profile", 500);
  }
});

/**
 * POST /api/auth/password/set
 * Authenticated user sets an initial password (e.g., Google-only account) or changes their password.
 * Strictly updates the existing user ID; never duplicates accounts or unlinks Google OAuth.
 */
authRouter.post(
  "/password/set",
  authMiddleware,
  authRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const parseResult = SetPasswordSchema.safeParse(req.body);
    if (!parseResult.success) {
      sendError(res, "Validation Error", "Invalid password input", 400, parseResult.error.issues);
      return;
    }

    try {
      const result = await setAccountPassword(
        req.user!.id,
        parseResult.data.newPassword,
        parseResult.data.currentPassword
      );
      sendSuccess(res, {
        updated: true,
        mode: result.mode,
        passwordSetAt: result.passwordSetAt,
      });
    } catch (err) {
      if (err instanceof PasswordServiceError) {
        sendError(res, err.statusCode === 401 ? "Unauthorized" : "Bad Request", err.message, err.statusCode);
        return;
      }
      console.error("[Auth] Set password error:", err instanceof Error ? err.message : "unknown");
      sendError(res, "Internal Server Error", "Failed to update password.", 500);
    }
  }
);

/**
 * POST /api/auth/password/forgot
 * Non-enumerating password reset request. Never logs or returns raw reset tokens.
 */
authRouter.post("/password/forgot", authRateLimiter, async (req: Request, res: Response) => {
  const parseResult = ForgotPasswordSchema.safeParse(req.body);
  if (!parseResult.success) {
    sendError(res, "Validation Error", "Please enter a valid email address.", 400);
    return;
  }

  try {
    const result = await requestPasswordReset(parseResult.data.email);
    sendSuccess(res, result);
  } catch (err) {
    console.error("[Auth] Forgot password error:", err instanceof Error ? err.message : "unknown");
    sendError(res, "Internal Server Error", "Unable to process password reset request.", 500);
  }
});

/**
 * POST /api/auth/password/reset
 * Consumes a single-use, expiring hashed reset token and sets a new bcrypt password.
 */
authRouter.post("/password/reset", authRateLimiter, async (req: Request, res: Response) => {
  const parseResult = ResetPasswordSchema.safeParse(req.body);
  if (!parseResult.success) {
    sendError(res, "Validation Error", "Invalid reset request.", 400, parseResult.error.issues);
    return;
  }

  try {
    await resetPasswordWithToken(parseResult.data.token, parseResult.data.newPassword);
    sendSuccess(res, { reset: true });
  } catch (err) {
    if (err instanceof PasswordServiceError) {
      sendError(res, "Bad Request", err.message, err.statusCode);
      return;
    }
    console.error("[Auth] Password reset error:", err instanceof Error ? err.message : "unknown");
    sendError(res, "Internal Server Error", "Unable to reset password.", 500);
  }
});

/**
 * POST /api/auth/logout
 * Invalidates the persistent PostgreSQL session and clears HttpOnly auth cookies.
 */
authRouter.post("/logout", async (req: Request, res: Response) => {
  const cookies = parseCookieHeader(req.headers.cookie);
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  await deletePersistentSession(sessionToken);

  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
  res.clearCookie(JWT_COOKIE_NAME, { path: "/" });
  res.clearCookie(OAUTH_STATE_COOKIE, { path: "/" });

  sendSuccess(res, { loggedOut: true });
});
