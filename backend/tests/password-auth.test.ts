import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  BCRYPT_COST_ROUNDS,
  evaluatePasswordSetEligibility,
  generatePasswordResetToken,
  hashPassword,
  hashResetToken,
  PasswordStrengthSchema,
  verifyPasswordHash,
} from "../src/modules/auth/password.service.js";

test("hashPassword uses bcrypt cost 12 and never stores plaintext", async () => {
  const plain = "StrongPass2026!";
  const hash = await hashPassword(plain);

  assert.notEqual(hash, plain);
  assert.doesNotMatch(hash, /StrongPass2026/);
  assert.match(hash, /^\$2[ab]\$12\$/);
  assert.equal(BCRYPT_COST_ROUNDS, 12);

  assert.equal(await verifyPasswordHash(plain, hash), true);
  assert.equal(await verifyPasswordHash("WrongPass2026!", hash), false);
  assert.equal(await verifyPasswordHash("", hash), false);
  // Plaintext or random SHA-256 placeholder hashes must never authenticate
  assert.equal(await verifyPasswordHash(plain, plain), false);
  assert.equal(
    await verifyPasswordHash(
      plain,
      "33a0bcf4e58db5469faee98436eb4a36f6d0f5e1dbfa38b1f5fe0ffadbb544f8"
    ),
    false
  );
});

test("PasswordStrengthSchema enforces length, upper, lower, and number rules", () => {
  assert.equal(PasswordStrengthSchema.safeParse("StrongPass2026").success, true);
  assert.equal(PasswordStrengthSchema.safeParse("short1A").success, false);
  assert.equal(PasswordStrengthSchema.safeParse("alllowercase123").success, false);
  assert.equal(PasswordStrengthSchema.safeParse("ALLUPPERCASE123").success, false);
  assert.equal(PasswordStrengthSchema.safeParse("NoNumbersHereAtAll").success, false);
});

test("generatePasswordResetToken creates cryptographically random tokens and stores only SHA-256 hash", () => {
  const first = generatePasswordResetToken();
  const second = generatePasswordResetToken();

  assert.notEqual(first.rawToken, second.rawToken);
  assert.notEqual(first.tokenHash, first.rawToken);
  assert.equal(first.tokenHash.length, 64);
  assert.equal(hashResetToken(first.rawToken), first.tokenHash);
  assert.notEqual(hashResetToken("tampered-token"), first.tokenHash);
});

test("evaluatePasswordSetEligibility allows Google-only initial setup and requires current password when changing", () => {
  // Google-only user setting initial password -> allowed without currentPassword
  const initial = evaluatePasswordSetEligibility({
    isActive: true,
    hasExistingPassword: false,
    currentPasswordProvided: false,
    currentPasswordMatches: false,
  });
  assert.deepEqual(initial, { allowed: true, mode: "set_initial" });

  // User with existing password must supply matching currentPassword
  const missingCurrent = evaluatePasswordSetEligibility({
    isActive: true,
    hasExistingPassword: true,
    currentPasswordProvided: false,
    currentPasswordMatches: false,
  });
  assert.equal(missingCurrent.allowed, false);
  if (!missingCurrent.allowed) assert.equal(missingCurrent.statusCode, 400);

  const wrongCurrent = evaluatePasswordSetEligibility({
    isActive: true,
    hasExistingPassword: true,
    currentPasswordProvided: true,
    currentPasswordMatches: false,
  });
  assert.equal(wrongCurrent.allowed, false);
  if (!wrongCurrent.allowed) assert.equal(wrongCurrent.statusCode, 401);

  const validChange = evaluatePasswordSetEligibility({
    isActive: true,
    hasExistingPassword: true,
    currentPasswordProvided: true,
    currentPasswordMatches: true,
  });
  assert.deepEqual(validChange, { allowed: true, mode: "change_existing" });

  // Deactivated account always rejected
  const disabled = evaluatePasswordSetEligibility({
    isActive: false,
    hasExistingPassword: false,
    currentPasswordProvided: false,
    currentPasswordMatches: false,
  });
  assert.equal(disabled.allowed, false);
  if (!disabled.allowed) assert.equal(disabled.statusCode, 403);
});

test("017_password_auth_and_reset_tokens migration preserves existing users and stores only token hashes", () => {
  const sqlPath = path.resolve(
    process.cwd(),
    "backend/sql/migrations/017_password_auth_and_reset_tokens.sql"
  );
  const sql = fs.readFileSync(sqlPath, "utf-8");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS password_set_at TIMESTAMPTZ/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS password_reset_tokens/i);
  assert.match(sql, /token_hash VARCHAR\(64\) UNIQUE NOT NULL/i);
  assert.match(sql, /used_at TIMESTAMPTZ/i);
  assert.match(sql, /expires_at TIMESTAMPTZ NOT NULL/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b|\bTRUNCATE\b|\bDROP\s+TABLE\b/i);
});

test("auth.routes.ts removes shared ADMIN_PASSWORD login backdoor and never returns password_hash or raw reset token", () => {
  const routes = fs.readFileSync(
    path.resolve(process.cwd(), "backend/src/routes/auth.routes.ts"),
    "utf-8"
  );
  assert.doesNotMatch(routes, /password === env\.ADMIN_PASSWORD/);
  assert.doesNotMatch(routes, /rawToken/);
  assert.match(routes, /\/password\/set/);
  assert.match(routes, /\/password\/forgot/);
  assert.match(routes, /\/password\/reset/);
  assert.match(routes, /authMiddleware/);
});
