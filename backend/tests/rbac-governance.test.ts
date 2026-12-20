import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Response, NextFunction } from "express";

import {
  CANONICAL_ROLE_PERMISSIONS,
  canPermissionsApproveRisk,
  canRoleApproveRisk,
  classifyActionRisk,
  hasPermission,
  mapLegacyRole,
  OWNER_ONLY_PERMISSIONS,
  ROLE_IDS,
} from "../src/modules/organizations/permission.policy.js";
import { requirePermission, type TenantRequest } from "../src/middleware/tenant.middleware.js";
import {
  canExecuteApproval,
  isVersionMatch,
  verifyExpectedState,
} from "../src/modules/governance/action.verifier.js";
import {
  assertSeedAllowed,
  DEMO_MEMBERS,
  deterministicUuid,
  relativeDate,
  upcomingFridayOffset,
} from "../src/db/seed-demo.js";

function invokeMiddleware(permissions: string[] | undefined, required: string) {
  let statusCode = 200;
  let calledNext = false;
  const req = { permissions, method: "POST", path: "/test" } as unknown as TenantRequest;
  const res = {
    locals: {},
    getHeader: () => undefined,
    status(code: number) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  const next: NextFunction = () => {
    calledNext = true;
  };
  requirePermission(required)(req, res, next);
  return { statusCode, calledNext };
}

test("Strictly three roles exist: owner, manager, member (no viewer)", () => {
  assert.deepEqual([...ROLE_IDS], ["owner", "manager", "member"]);
  assert.equal("viewer" in CANONICAL_ROLE_PERMISSIONS, false);
});

test("Legacy role mapping preserves Owner, consolidates Managers, maps Viewer to Member", () => {
  assert.equal(mapLegacyRole("owner"), "owner");
  assert.equal(mapLegacyRole("org_admin"), "manager");
  assert.equal(mapLegacyRole("operations_manager"), "manager");
  assert.equal(mapLegacyRole("project_manager"), "manager");
  assert.equal(mapLegacyRole("support_manager"), "manager");
  assert.equal(mapLegacyRole("team_member"), "member");
  assert.equal(mapLegacyRole("support_agent"), "member");
  assert.equal(mapLegacyRole("viewer"), "member");
});

test("Owner has full access; Manager cannot run owner-only actions or high-risk approvals", () => {
  const owner = CANONICAL_ROLE_PERMISSIONS.owner;
  const manager = CANONICAL_ROLE_PERMISSIONS.manager;

  for (const p of OWNER_ONLY_PERMISSIONS) {
    assert.equal(hasPermission(owner, p), true, `Owner must hold ${p}`);
    assert.equal(hasPermission(manager, p), false, `Manager must NOT hold ${p}`);
  }

  assert.equal(canRoleApproveRisk("owner", "high"), true);
  assert.equal(canRoleApproveRisk("manager", "high"), false);
  assert.equal(canRoleApproveRisk("manager", "medium"), true);
  assert.equal(canRoleApproveRisk("manager", "low"), true);
  assert.equal(canRoleApproveRisk("member", "low"), false);
  assert.equal(canPermissionsApproveRisk(manager, "high"), false);
  assert.equal(canPermissionsApproveRisk(manager, "medium"), true);
});

test("Former Viewer mapped to Member cannot perform Manager/Owner writes or approvals", () => {
  const formerViewerRole = mapLegacyRole("viewer");
  const perms = [...CANONICAL_ROLE_PERMISSIONS[formerViewerRole]];

  for (const forbidden of [
    "projects.create",
    "projects.update",
    "projects.delete",
    "tasks.assign",
    "context.manage",
    "drift.manage",
    "investigations.manage",
    "agents.execute",
    "agents.approve.standard",
    "agents.approve.high",
    "members.invite",
    "members.manage",
    "organization.manage",
    "website.manage",
  ]) {
    assert.equal(hasPermission(perms, forbidden), false, `Member must NOT hold ${forbidden}`);
    assert.equal(invokeMiddleware(perms, forbidden).statusCode, 403);
  }

  // Allowed Member actions
  assert.equal(invokeMiddleware(perms, "tasks.update").calledNext, true);
  assert.equal(invokeMiddleware(perms, "context.evidence").calledNext, true);
  assert.equal(invokeMiddleware(perms, "context.propose").calledNext, true);
});

test("Shared risk classifier assigns low, medium, high, and escalates multi-project changes", () => {
  assert.equal(classifyActionRisk("add_evidence"), "low");
  assert.equal(classifyActionRisk("acknowledge_finding"), "low");
  assert.equal(classifyActionRisk("create_dependency_task"), "medium");
  assert.equal(classifyActionRisk("reassign_task"), "medium");
  assert.equal(classifyActionRisk("change_commitment_due_date"), "high");
  assert.equal(classifyActionRisk("change_permissions"), "high");
  assert.equal(classifyActionRisk("unknown_action"), "high");
  assert.equal(classifyActionRisk("create_task", { affectedProjectCount: 2 }), "high");
});

test("Action lifecycle guards enforce idempotency, reject blocked, and verify outcomes", () => {
  assert.equal(canExecuteApproval({ status: "rejected", execution_status: "rejected" }).allowed, false);
  assert.equal(canExecuteApproval({ status: "pending", execution_status: "pending" }).allowed, false);
  const already = canExecuteApproval({ status: "approved", execution_status: "verified" });
  assert.equal(already.allowed, false);
  assert.equal(already.alreadyExecuted, true);
  assert.equal(canExecuteApproval({ status: "approved", execution_status: "approved" }).allowed, true);

  assert.equal(isVersionMatch(2, 2), true);
  assert.equal(isVersionMatch(2, 3), false);

  const ok = verifyExpectedState({ status: "blocked" }, { status: "blocked" });
  assert.equal(ok.verified, true);
  assert.equal(ok.mismatches.length, 0);

  const bad = verifyExpectedState({ status: "done" }, { status: "in_progress" });
  assert.equal(bad.verified, false);
  assert.equal(bad.mismatches.length, 1);

  const missingRow = verifyExpectedState({ status: "done" }, null);
  assert.equal(missingRow.verified, false);
});

test("Northstar Labs demo seed enforces prod guard, 3 roles, deterministic UUIDs, and relative dates", () => {
  assert.throws(() => assertSeedAllowed({ NODE_ENV: "production" }), /Refusing to run demo seed/);
  assert.doesNotThrow(() => assertSeedAllowed({ NODE_ENV: "development" }));
  assert.doesNotThrow(() => assertSeedAllowed({ NODE_ENV: "production", ALLOW_DEMO_SEED: "true" }));

  assert.equal(DEMO_MEMBERS.length, 6);
  const roles = new Set(DEMO_MEMBERS.map((m) => m.role));
  assert.deepEqual([...roles].sort(), ["manager", "member", "owner"]);

  assert.equal(deterministicUuid("org:northstar"), deterministicUuid("org:northstar"));
  assert.notEqual(deterministicUuid("org:northstar"), deterministicUuid("org:acme"));

  const now = new Date("2026-12-20T12:00:00.000Z"); // Sunday
  assert.equal(upcomingFridayOffset(now), 5);
  assert.equal(relativeDate(5, now), "2026-12-25");
});

test("Migration 013 enforces 3-role CHECK constraint, drops viewer, adds version & investigations", () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), "backend/sql/migrations/013_three_role_organization_rewire.sql"),
    "utf-8"
  );
  assert.ok(sql.includes("CHECK (role_id IN ('owner', 'manager', 'member'))"));
  assert.ok(sql.includes("DELETE FROM roles WHERE id NOT IN ('owner', 'manager', 'member')"));
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS investigations"));
  assert.ok(sql.includes("ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1"));
  assert.ok(sql.includes("idx_agent_approvals_idempotency"));
  assert.ok(!sql.includes("DELETE FROM audit_logs"));
});
