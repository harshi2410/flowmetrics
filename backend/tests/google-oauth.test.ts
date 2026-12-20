import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Response, NextFunction } from "express";

import {
  buildGoogleAuthorizationUrl,
  createOAuthStateBundle,
  evaluateOnboardingDecision,
  getGoogleOAuthStatus,
  validateGoogleTokenClaims,
  verifyOAuthStateCookie,
} from "../src/modules/auth/google-oauth.service.js";
import {
  authMiddleware,
  JWT_COOKIE_NAME,
  parseCookieHeader,
  type AuthenticatedRequest,
} from "../src/middleware/auth.middleware.js";
import { signJwt } from "../src/utils/jwt.js";
import { env } from "../src/config/env.js";

function runAuthMiddleware(headers: Record<string, string>) {
  let statusCode = 200;
  let body: Record<string, unknown> | null = null;
  let calledNext = false;

  const req = { headers } as unknown as AuthenticatedRequest;
  const res = {
    locals: {},
    getHeader: () => undefined,
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  const next: NextFunction = () => {
    calledNext = true;
  };

  return authMiddleware(req, res, next).then(() => ({
    statusCode,
    body,
    calledNext,
    user: req.user,
  }));
}

test("getGoogleOAuthStatus detects missing env variables without leaking secrets", () => {
  const empty = getGoogleOAuthStatus({ frontendUrl: "http://localhost:3000" });
  assert.equal(empty.configured, false);
  assert.deepEqual(empty.missing.sort(), [
    "GOOGLE_CALLBACK_URL",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "SESSION_SECRET",
  ]);

  const partial = getGoogleOAuthStatus({
    clientId: "cid",
    callbackUrl: "http://localhost:5000/api/auth/google/callback",
    frontendUrl: "http://localhost:3000",
  });
  assert.equal(partial.configured, false);
  assert.deepEqual(partial.missing.sort(), ["GOOGLE_CLIENT_SECRET", "SESSION_SECRET"]);

  const complete = getGoogleOAuthStatus({
    clientId: "cid",
    clientSecret: "csecret",
    callbackUrl: "http://localhost:5000/api/auth/google/callback",
    sessionSecret: "0123456789abcdef0123456789abcdef",
    frontendUrl: "http://localhost:3000",
  });
  assert.equal(complete.configured, true);
  assert.deepEqual(complete.missing, []);
});

test("buildGoogleAuthorizationUrl includes PKCE S256, state, scope, and callback", () => {
  const bundle = createOAuthStateBundle("super-secret-session-key-123456");
  const raw = buildGoogleAuthorizationUrl(
    {
      clientId: "test-client-id.apps.googleusercontent.com",
      callbackUrl: "http://localhost:5000/api/auth/google/callback",
    },
    bundle.state,
    bundle.codeChallenge
  );

  const url = new URL(raw);
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "test-client-id.apps.googleusercontent.com");
  assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:5000/api/auth/google/callback");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("state"), bundle.state);
  assert.equal(url.searchParams.get("code_challenge"), bundle.codeChallenge);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
});

test("OAuth state cookie verification blocks missing, tampered, mismatched, and expired states", () => {
  const secret = "hmac-signing-secret-for-tests-1234";
  const now = 1_700_000_000;
  const bundle = createOAuthStateBundle(secret, 600);

  const ok = verifyOAuthStateCookie(bundle.cookieValue, bundle.state, secret);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.codeVerifier, bundle.codeVerifier);
  }

  assert.equal(verifyOAuthStateCookie(undefined, bundle.state, secret).valid, false);
  assert.equal(verifyOAuthStateCookie(bundle.cookieValue, undefined, secret).valid, false);
  assert.equal(verifyOAuthStateCookie(bundle.cookieValue, "wrong-state", secret).valid, false);
  assert.equal(verifyOAuthStateCookie(`${bundle.cookieValue}tamper`, bundle.state, secret).valid, false);
  assert.equal(verifyOAuthStateCookie(bundle.cookieValue, bundle.state, "different-secret-999999").valid, false);

  const expired = verifyOAuthStateCookie(bundle.cookieValue, bundle.state, secret, now + 999_999_999);
  assert.equal(expired.valid, false);
});

test("validateGoogleTokenClaims enforces audience, issuer, expiry, and verified email", () => {
  const now = 1_700_000_000;
  const clientId = "client-123.apps.googleusercontent.com";
  const validClaims = {
    aud: clientId,
    iss: "https://accounts.google.com",
    exp: now + 3600,
    sub: "google-sub-999",
    email: "Alice@Example.com",
    email_verified: "true",
    name: "Alice Doe",
    picture: "https://example.com/alice.png",
  };

  const identity = validateGoogleTokenClaims(validClaims, clientId, now);
  assert.equal(identity.sub, "google-sub-999");
  assert.equal(identity.email, "alice@example.com");
  assert.equal(identity.emailVerified, true);
  assert.equal(identity.name, "Alice Doe");

  assert.throws(
    () => validateGoogleTokenClaims({ ...validClaims, aud: "other-client" }, clientId, now),
    /audience/i
  );
  assert.throws(
    () => validateGoogleTokenClaims({ ...validClaims, iss: "https://evil.example" }, clientId, now),
    /issuer/i
  );
  assert.throws(
    () => validateGoogleTokenClaims({ ...validClaims, exp: now - 10 }, clientId, now),
    /expired/i
  );
  assert.throws(
    () => validateGoogleTokenClaims({ ...validClaims, email_verified: false }, clientId, now),
    /verified/i
  );
  assert.throws(
    () => validateGoogleTokenClaims({ ...validClaims, email_verified: "false" }, clientId, now),
    /verified/i
  );
  assert.throws(
    () => validateGoogleTokenClaims({ ...validClaims, sub: "" }, clientId, now),
    /subject|email/i
  );
});

test("parseCookieHeader parses multiple cookies and preserves encoded values", () => {
  const parsed = parseCookieHeader("foo=bar; flowmetrics_jwt=a.b.c; name=Alice%20Doe; empty=");
  assert.equal(parsed.foo, "bar");
  assert.equal(parsed.flowmetrics_jwt, "a.b.c");
  assert.equal(parsed.name, "Alice Doe");
  assert.equal(parsed.empty, "");
  assert.deepEqual(parseCookieHeader(undefined), {});
});

test("authMiddleware accepts valid Bearer or HttpOnly JWT cookie and rejects missing/forged tokens", async () => {
  const validToken = signJwt(
    {
      sub: "user-123",
      email: "member@northstar.test",
      name: "Member User",
      role: "member",
    },
    3600,
    env.JWT_SECRET
  );

  const missing = await runAuthMiddleware({});
  assert.equal(missing.statusCode, 401);
  assert.equal(missing.calledNext, false);

  const forged = await runAuthMiddleware({
    authorization: `Bearer ${signJwt(
      { sub: "evil", email: "evil@x.com", role: "owner" },
      3600,
      "wrong-signing-secret-that-must-fail"
    )}`,
  });
  assert.equal(forged.statusCode, 401);
  assert.equal(forged.calledNext, false);

  const bearerOk = await runAuthMiddleware({
    authorization: `Bearer ${validToken}`,
  });
  assert.equal(bearerOk.calledNext, true);
  assert.equal(bearerOk.user?.id, "user-123");
  assert.equal(bearerOk.user?.role, "member");

  const cookieOk = await runAuthMiddleware({
    cookie: `${JWT_COOKIE_NAME}=${encodeURIComponent(validToken)}`,
  });
  assert.equal(cookieOk.calledNext, true);
  assert.equal(cookieOk.user?.email, "member@northstar.test");
});

test("014_oauth_identities migration enforces unique provider constraints without storing raw tokens", () => {
  const sqlPath = path.resolve(process.cwd(), "backend/sql/migrations/014_oauth_identities.sql");
  const sql = fs.readFileSync(sqlPath, "utf-8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS user_identities/i);
  assert.match(sql, /REFERENCES admin_users\(id\) ON DELETE CASCADE/i);
  assert.match(sql, /UNIQUE\s*\(\s*provider,\s*provider_user_id\s*\)/i);
  assert.match(sql, /UNIQUE\s*\(\s*user_id,\s*provider\s*\)/i);
  assert.doesNotMatch(sql, /\baccess_token\b/i);
  assert.doesNotMatch(sql, /\brefresh_token\b/i);
});

test("Active authentication files contain zero Supabase imports and guard Owner bootstrap strictly", () => {
  const root = process.cwd();
  const activeAuthFiles = [
    "backend/src/middleware/auth.middleware.ts",
    "backend/src/routes/auth.routes.ts",
    "backend/src/modules/auth/google-oauth.service.ts",
    "lib/api-client.ts",
    "components/auth/AuthExperience.tsx",
    "app/page.tsx",
    "app/admin/login/page.tsx",
  ];

  for (const rel of activeAuthFiles) {
    const content = fs.readFileSync(path.join(root, rel), "utf-8");
    assert.doesNotMatch(
      content,
      /@supabase|supabase\.auth|NEXT_PUBLIC_SUPABASE/i,
      `Unexpected Supabase Auth reference found in ${rel}`
    );
  }

  const oauthService = fs.readFileSync(
    path.join(root, "backend/src/modules/auth/google-oauth.service.ts"),
    "utf-8"
  );
  assert.match(oauthService, /pg_advisory_xact_lock/);
  assert.match(oauthService, /system_bootstrap_state/);
  assert.match(oauthService, /decision\.action === "bootstrap_owner"/);
  assert.match(oauthService, /organization_invitations/);
});

test("evaluateOnboardingDecision enforces secure one-time Owner bootstrap and invite-only onboarding", () => {
  const verifiedIdentity = (email: string) => ({
    sub: `sub-${email}`,
    email,
    emailVerified: true,
    name: "Test User",
  });

  // 1. Fresh DB + matching BOOTSTRAP_OWNER_EMAIL -> bootstrap_owner
  const boot = evaluateOnboardingDecision({
    identity: verifiedIdentity("founder@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 0,
    ownerCount: 0,
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "  Founder@Example.com ",
  });
  assert.equal(boot.action, "bootstrap_owner");

  // 2. Fresh DB + non-matching email -> rejected (unauthorized bootstrap)
  const wrongEmail = evaluateOnboardingDecision({
    identity: verifiedIdentity("intruder@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 0,
    ownerCount: 0,
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "founder@example.com",
  });
  assert.equal(wrongEmail.action, "reject");
  if (wrongEmail.action === "reject") assert.equal(wrongEmail.code, "bootstrap_email_mismatch");

  // 3. Fresh DB + unset BOOTSTRAP_OWNER_EMAIL -> rejected (first Google user is NEVER auto-Owner)
  const noEnv = evaluateOnboardingDecision({
    identity: verifiedIdentity("first@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 0,
    ownerCount: 0,
    bootstrapCompleted: false,
    bootstrapOwnerEmail: undefined,
  });
  assert.equal(noEnv.action, "reject");
  if (noEnv.action === "reject") assert.equal(noEnv.code, "bootstrap_unavailable");

  // 4. Duplicate / concurrent bootstrap after completion -> rejected
  const alreadyBootstrapped = evaluateOnboardingDecision({
    identity: verifiedIdentity("founder@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 0,
    ownerCount: 0,
    bootstrapCompleted: true,
    bootstrapOwnerEmail: "founder@example.com",
  });
  assert.equal(alreadyBootstrapped.action, "reject");
  if (alreadyBootstrapped.action === "reject") {
    assert.equal(alreadyBootstrapped.code, "invitation_required");
  }

  // 5. Existing organization without invitation -> rejected
  const existingOrg = evaluateOnboardingDecision({
    identity: verifiedIdentity("newperson@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "newperson@example.com",
  });
  assert.equal(existingOrg.action, "reject");
  if (existingOrg.action === "reject") {
    assert.equal(existingOrg.code, "invitation_required");
  }

  // 6. Invited user -> accepted with invited role (manager allowed; owner capped to member)
  const invitedManager = evaluateOnboardingDecision({
    identity: verifiedIdentity("mgr@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: {
      id: "inv-1",
      organization_id: "org-1",
      role_id: "manager",
      email: "mgr@example.com",
    },
    organizationCount: 1,
    ownerCount: 1,
    bootstrapCompleted: true,
  });
  assert.equal(invitedManager.action, "accept_invitation");
  if (invitedManager.action === "accept_invitation") {
    assert.equal(invitedManager.roleId, "manager");
  }

  const invitedOwnerAttempt = evaluateOnboardingDecision({
    identity: verifiedIdentity("sneaky@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: {
      id: "inv-2",
      organization_id: "org-1",
      role_id: "owner",
      email: "sneaky@example.com",
    },
    organizationCount: 1,
    ownerCount: 1,
    bootstrapCompleted: true,
  });
  assert.equal(invitedOwnerAttempt.action, "accept_invitation");
  if (invitedOwnerAttempt.action === "accept_invitation") {
    assert.equal(invitedOwnerAttempt.roleId, "member");
  }

  // 7. Existing user signs in normally even after bootstrap completes
  const existingLinked = evaluateOnboardingDecision({
    identity: verifiedIdentity("founder@example.com"),
    hasExistingIdentityLink: true,
    hasExistingUserByEmail: true,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    bootstrapCompleted: true,
  });
  assert.equal(existingLinked.action, "existing_linked");

  // 8. Existing email linked to a DIFFERENT Google sub -> rejected
  const conflict = evaluateOnboardingDecision({
    identity: verifiedIdentity("founder@example.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: true,
    existingLinkMatchesSub: false,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    bootstrapCompleted: true,
  });
  assert.equal(conflict.action, "reject");
  if (conflict.action === "reject") assert.equal(conflict.code, "identity_conflict");

  // 9. Unverified email -> always rejected
  const unverified = evaluateOnboardingDecision({
    identity: { sub: "sub-x", email: "founder@example.com", emailVerified: false, name: "X" },
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 0,
    ownerCount: 0,
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "founder@example.com",
  });
  assert.equal(unverified.action, "reject");
  if (unverified.action === "reject") assert.equal(unverified.code, "unverified_email");
});

test("015_initial_owner_bootstrap migration enforces singleton row guard without deleting data", () => {
  const sqlPath = path.resolve(
    process.cwd(),
    "backend/sql/migrations/015_initial_owner_bootstrap.sql"
  );
  const sql = fs.readFileSync(sqlPath, "utf-8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS system_bootstrap_state/i);
  assert.match(sql, /CHECK\s*\(\s*id\s*=\s*true\s*\)/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b|\bTRUNCATE\b|\bDROP\s+TABLE\b/i);
});

test("evaluateOnboardingDecision supports safe one-time replacement of legacy seeded Owner only", () => {
  const verified = (email: string) => ({
    sub: `sub-${email}`,
    email,
    emailVerified: true,
    name: "Real Owner",
  });

  // 1. Authorized Google email replaces sole legacy seeded admin@flowmetrics.io Owner
  const replace = evaluateOnboardingDecision({
    identity: verified("real.owner@gmail.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    soleActiveOwnerEmail: "admin@flowmetrics.io",
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "  Real.Owner@Gmail.com ",
  });
  assert.equal(replace.action, "replace_seeded_owner");
  if (replace.action === "replace_seeded_owner") {
    assert.equal(replace.replacedEmail, "admin@flowmetrics.io");
  }

  // 2. Unauthorized Google email cannot replace legacy seeded Owner
  const unauthorized = evaluateOnboardingDecision({
    identity: verified("attacker@gmail.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    soleActiveOwnerEmail: "admin@flowmetrics.io",
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "real.owner@gmail.com",
  });
  assert.equal(unauthorized.action, "reject");
  if (unauthorized.action === "reject") {
    assert.equal(unauthorized.code, "bootstrap_email_mismatch");
  }

  // 3. After replacement completes, repeated bootstrap attempt is rejected (idempotent lock)
  const repeat = evaluateOnboardingDecision({
    identity: verified("real.owner@gmail.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    soleActiveOwnerEmail: "real.owner@gmail.com",
    bootstrapCompleted: true,
    bootstrapOwnerEmail: "real.owner@gmail.com",
  });
  assert.equal(repeat.action, "reject");
  if (repeat.action === "reject") {
    assert.equal(repeat.code, "invitation_required");
  }

  // 4. Existing real Owner (not admin@flowmetrics.io) can NEVER be replaced even if unclaimed
  const realOwnerProtected = evaluateOnboardingDecision({
    identity: verified("other@gmail.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    soleActiveOwnerEmail: "founder@realcompany.com",
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "other@gmail.com",
  });
  assert.equal(realOwnerProtected.action, "reject");
  if (realOwnerProtected.action === "reject") {
    assert.equal(realOwnerProtected.code, "invitation_required");
  }

  // 5. Deactivated legacy admin account can NEVER sign in again
  const disabledLogin = evaluateOnboardingDecision({
    identity: verified("admin@flowmetrics.io"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: true,
    existingUserIsActive: false,
    existingLinkMatchesSub: true,
    pendingInvitation: null,
    organizationCount: 1,
    ownerCount: 1,
    soleActiveOwnerEmail: "real.owner@gmail.com",
    bootstrapCompleted: true,
  });
  assert.equal(disabledLogin.action, "reject");
  if (disabledLogin.action === "reject") {
    assert.equal(disabledLogin.code, "account_disabled");
  }

  // 6. Normal invited user still onboards cleanly even while legacy seeded Owner is still active
  const invited = evaluateOnboardingDecision({
    identity: verified("teammate@company.com"),
    hasExistingIdentityLink: false,
    hasExistingUserByEmail: false,
    existingLinkMatchesSub: true,
    pendingInvitation: {
      id: "inv-3",
      organization_id: "org-1",
      role_id: "member",
      email: "teammate@company.com",
    },
    organizationCount: 1,
    ownerCount: 1,
    soleActiveOwnerEmail: "admin@flowmetrics.io",
    bootstrapCompleted: false,
    bootstrapOwnerEmail: "real.owner@gmail.com",
  });
  assert.equal(invited.action, "accept_invitation");
  if (invited.action === "accept_invitation") {
    assert.equal(invited.roleId, "member");
  }
});

test("016_account_deactivation_and_owner_replacement migration is non-destructive", () => {
  const sqlPath = path.resolve(
    process.cwd(),
    "backend/sql/migrations/016_account_deactivation_and_owner_replacement.sql"
  );
  const sql = fs.readFileSync(sqlPath, "utf-8");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS replaced_owner_email VARCHAR\(255\)/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b|\bTRUNCATE\b|\bDROP\s+TABLE\b/i);
});
