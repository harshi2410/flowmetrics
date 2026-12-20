import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { computeContentHash, type CommitmentRow, type ContextRecordRow, type ContextRelationshipRow } from "../src/modules/context/context.types.js";
import {
  extractCommitmentsDeterministic,
  extractExplicitDeadline,
  extractExplicitOwner,
} from "../src/modules/context/commitment.extractor.js";
import {
  CreateCommitmentSchema,
  CreateRelationshipSchema,
  CreateSourceSchema,
  ExtractCommitmentsSchema,
} from "../src/modules/context/context.schema.js";
import { getContextAdapter } from "../src/modules/context/context.adapters.js";
import { evaluateDriftRules } from "../src/modules/drift/drift.engine.js";

function makeCommitment(overrides: Partial<CommitmentRow> = {}): CommitmentRow {
  return {
    id: "com-1",
    organization_id: "org-1",
    source_record_id: "rec-1",
    project_id: "proj-1",
    task_id: null,
    kind: "commitment",
    title: "Publish webhook retry runbook",
    expected_outcome: "Runbook published and reviewed",
    owner_id: null,
    owner_label: "Alice",
    deadline: null,
    confidence: 0.9,
    ambiguity_notes: null,
    evidence_excerpt: "Alice will publish the webhook retry runbook.",
    source_reference: "Weekly Sync",
    status: "confirmed",
    requires_confirmation: false,
    reviewed_by: null,
    reviewed_at: null,
    metadata: {},
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRecord(overrides: Partial<ContextRecordRow> = {}): ContextRecordRow {
  return {
    id: "rec-1",
    organization_id: "org-1",
    source_id: "src-1",
    source_system: "meeting_notes",
    external_id: "note:abc",
    record_type: "meeting_note",
    title: "Weekly Sync",
    content: "Alice will publish the webhook retry runbook.",
    content_hash: "hash",
    source_url: "https://example.com/notes/1",
    author_ref: "alice@example.com",
    status: "active",
    metadata: {},
    permission_scope: { visibility: "organization" },
    source_created_at: null,
    source_updated_at: null,
    synced_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

test("computeContentHash detects content updates and stays stable for identical input", () => {
  const h1 = computeContentHash({ title: "A", content: "Body", status: "active" });
  const h2 = computeContentHash({ title: " A ", content: "Body\n", status: "active" });
  const h3 = computeContentHash({ title: "A", content: "Body updated", status: "active" });
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test("extractExplicitDeadline extracts ISO and month-day dates but rejects vague phrases", () => {
  assert.equal(extractExplicitDeadline("Ship fix by 2026-12-25"), "2026-12-25T17:00:00.000Z");
  assert.equal(extractExplicitDeadline("Due by Dec 15, 2026", 2026), "2026-12-15T17:00:00.000Z");
  assert.equal(extractExplicitDeadline("We will ship this soon"), null);
  assert.equal(extractExplicitDeadline("Finish next week"), null);
});

test("extractExplicitOwner only captures explicit owners and never invents one", () => {
  assert.equal(extractExplicitOwner("Owner: Sarah Chen"), "Sarah Chen");
  assert.equal(extractExplicitOwner("Ping @rohan for review"), "rohan");
  assert.equal(extractExplicitOwner("Alice will update the runbook"), "Alice");
  assert.equal(extractExplicitOwner("We will update the runbook"), null);
  assert.equal(extractExplicitOwner("Someone should fix the alert"), null);
});

test("extractCommitmentsDeterministic flags missing owner/deadline for confirmation", () => {
  const items = extractCommitmentsDeterministic(
    [
      "Decision: Standardize webhook retries with exponential backoff.",
      "Alice will publish the retry runbook by 2026-12-28.",
      "Need to improve alert routing soon.",
      "Action: Review replica failover limits next week.",
      "Requirement: API must support idempotency keys.",
    ].join("\n")
  );

  assert.ok(items.length >= 4);
  const decision = items.find((i) => i.kind === "decision");
  assert.ok(decision);

  const explicit = items.find((i) => i.title.includes("Alice will publish"));
  assert.ok(explicit);
  assert.equal(explicit.ownerLabel, "Alice");
  assert.equal(explicit.deadline, "2026-12-28T17:00:00.000Z");

  const vague = items.find((i) => i.title.includes("replica failover"));
  assert.ok(vague);
  assert.equal(vague.ownerLabel, null);
  assert.equal(vague.deadline, null);
  assert.equal(vague.requiresConfirmation, true);
  assert.ok(vague.ambiguityNotes?.includes("No explicit owner"));

  const req = items.find((i) => i.kind === "requirement");
  assert.ok(req);
});

test("evaluateDriftRules detects all 6 scenarios and preserves provenance", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const relationships: ContextRelationshipRow[] = [
    {
      id: "rel-conflict",
      organization_id: "org-1",
      from_type: "context_record",
      from_id: "rec-conflict",
      to_type: "commitment",
      to_id: "com-decision",
      relation_type: "conflicts_with",
      confidence: 0.9,
      provenance: {},
      created_at: now.toISOString(),
    },
  ];

  const findings = evaluateDriftRules(
    {
      commitments: [
        // 1. Untracked commitment
        makeCommitment({ id: "com-untracked", task_id: null }),
        // 2. Overdue commitment (10 days overdue -> critical)
        makeCommitment({
          id: "com-overdue",
          task_id: "task-inprog",
          deadline: "2026-12-10T12:00:00.000Z",
        }),
        // 3. Requirement missing evidence (no connected source -> insufficient_evidence)
        makeCommitment({
          id: "com-req",
          kind: "requirement",
          title: "Support SAML SSO",
          task_id: null,
        }),
        // 4. Active commitment on blocked task
        makeCommitment({
          id: "com-blocked",
          task_id: "task-blocked",
        }),
        // 5. Conflicting source against confirmed decision
        makeCommitment({
          id: "com-decision",
          kind: "decision",
          title: "Use PostgreSQL read replica",
        }),
        // 6. Completed task missing verification evidence
        makeCommitment({
          id: "com-done",
          task_id: "task-done",
        }),
        // Pending review MUST NOT generate findings
        makeCommitment({
          id: "com-pending",
          status: "pending_review",
        }),
      ],
      projects: [
        { id: "proj-1", key: "FLOW", name: "Core Platform", status: "active", health: "healthy", health_reason: null },
      ],
      tasks: [
        { id: "task-inprog", project_id: "proj-1", task_number: 1, title: "Write docs", status: "in_progress", priority: "high", due_date: null },
        { id: "task-blocked", project_id: "proj-1", task_number: 2, title: "Migrate DB", status: "blocked", priority: "high", due_date: null },
        { id: "task-done", project_id: "proj-1", task_number: 3, title: "Ship patch", status: "done", priority: "medium", due_date: null },
      ],
      records: [
        makeRecord({ id: "rec-1" }),
        makeRecord({ id: "rec-conflict", title: "New memo reversing DB replica decision", source_system: "github" }),
      ],
      relationships,
      hasConnectedEvidenceSource: false,
    },
    now
  );

  const types = new Set(findings.map((f) => f.findingType));
  assert.ok(types.has("commitment_untracked"));
  assert.ok(types.has("commitment_overdue"));
  assert.ok(types.has("requirement_missing_evidence"));
  assert.ok(types.has("blocked_active_commitment"));
  assert.ok(types.has("source_conflicts_decision"));
  assert.ok(types.has("completed_task_missing_evidence"));

  // Pending review ignored
  assert.equal(findings.some((f) => f.dedupeKey.includes("com-pending")), false);

  // Overdue >= 7d is critical + confirmed_drift
  const overdue = findings.find((f) => f.findingType === "commitment_overdue");
  assert.equal(overdue?.severity, "critical");
  assert.equal(overdue?.classification, "confirmed_drift");

  // Requirement without external connector is insufficient_evidence
  const reqFinding = findings.find((f) => f.findingType === "requirement_missing_evidence");
  assert.equal(reqFinding?.classification, "insufficient_evidence");

  // Conflict carries both source evidence refs
  const conflict = findings.find((f) => f.findingType === "source_conflicts_decision");
  assert.equal(conflict?.evidenceRefs.length, 2);

  // Dedupe keys deterministic on repeated run
  const keysRun1 = findings.map((f) => f.dedupeKey).sort();
  const findingsRun2 = evaluateDriftRules(
    {
      commitments: [makeCommitment({ id: "com-untracked", task_id: null })],
      projects: [],
      tasks: [],
      records: [makeRecord({ id: "rec-1" })],
      relationships: [],
      hasConnectedEvidenceSource: false,
    },
    now
  );
  assert.equal(findingsRun2[0]?.dedupeKey, "commitment_untracked:com-untracked");
  assert.ok(keysRun1.includes("commitment_untracked:com-untracked"));
});

test("External connector adapters report honest disconnected states without credentials", async () => {
  const prevToken = process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_TOKEN;

  try {
    const github = getContextAdapter("github")!;
    const check = github.isConfigured({
      id: "s1",
      organization_id: "org-1",
      source_type: "github",
      name: "GitHub",
      external_ref: "owner/repo",
      status: "disconnected",
      config: {},
      cursor_state: {},
      last_synced_at: null,
      last_error: null,
      created_by: null,
      created_at: "",
      updated_at: "",
    });
    assert.equal(check.configured, false);
    assert.ok(check.reason?.includes("GITHUB_TOKEN"));

    const stubSource = {
      id: "s1",
      organization_id: "org-1",
      source_type: "gmail" as const,
      name: "Gmail",
      external_ref: null,
      status: "disconnected" as const,
      config: {},
      cursor_state: {},
      last_synced_at: null,
      last_error: null,
      created_by: null,
      created_at: "",
      updated_at: "",
    };

    const gmail = getContextAdapter("gmail")!;
    const gmailRes = await gmail.fetchRecords("org-1", stubSource, {});
    assert.equal(gmailRes.connected, false);
    assert.equal(gmailRes.records.length, 0);

    const teams = getContextAdapter("teams")!;
    const teamsRes = await teams.fetchRecords("org-1", { ...stubSource, source_type: "teams", name: "Teams" }, {});
    assert.equal(teamsRes.connected, false);
    assert.equal(teamsRes.records.length, 0);
  } finally {
    if (prevToken !== undefined) process.env.GITHUB_TOKEN = prevToken;
  }
});

test("Zod schemas validate API payloads strictly", () => {
  assert.equal(CreateSourceSchema.safeParse({ sourceType: "github", name: "Core Repo", externalRef: "org/repo" }).success, true);
  assert.equal(CreateSourceSchema.safeParse({ sourceType: "invalid_type", name: "X" }).success, false);
  assert.equal(ExtractCommitmentsSchema.safeParse({ text: "short" }).success, false);
  assert.equal(CreateCommitmentSchema.safeParse({ title: "A", expectedOutcome: "B" }).success, false);
  assert.equal(
    CreateRelationshipSchema.safeParse({
      fromType: "task",
      fromId: "t1",
      toType: "commitment",
      toId: "c1",
      relationType: "tracks",
    }).success,
    true
  );
});

test("Migration 011 enforces tenant isolation, uniqueness constraints, and RBAC grants", () => {
  const migrationPath = path.resolve(process.cwd(), "backend/sql/migrations/011_unified_context_and_drift.sql");
  const sql = fs.readFileSync(migrationPath, "utf-8");

  for (const table of [
    "context_sources",
    "context_records",
    "commitments",
    "context_relationships",
    "drift_findings",
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Missing table ${table}`);
  }
  assert.equal((sql.match(/organization_id UUID NOT NULL REFERENCES organizations\(id\)/g) || []).length, 5);
  assert.ok(sql.includes("UNIQUE (organization_id, source_system, external_id)"));
  assert.ok(sql.includes("UNIQUE (organization_id, dedupe_key)"));
  assert.ok(sql.includes("'context.read'"));
  assert.ok(sql.includes("'context.manage'"));
  assert.ok(sql.includes("'drift.read'"));
  assert.ok(sql.includes("'drift.manage'"));
});
