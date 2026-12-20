import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { pool, query } from "./pool.js";
import { computeContentHash } from "../modules/context/context.types.js";
import { evaluateDriftRules } from "../modules/drift/drift.engine.js";
import { driftRepository } from "../modules/drift/drift.repository.js";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "backend", ".env") });

export const DEMO_ORG_SLUG = "northstar-labs";
export const DEMO_ORG_NAME = "Northstar Labs";
export const ISOLATION_ORG_SLUG = "acme-sandbox";

/**
 * Deterministic UUID derived from a namespaced seed key so repeated runs are idempotent.
 */
export function deterministicUuid(key: string): string {
  const hash = crypto.createHash("sha256").update(`northstar-m5:${key}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function assertSeedAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === "production" && env.ALLOW_DEMO_SEED !== "true") {
    throw new Error(
      "Refusing to run demo seed in production. Set ALLOW_DEMO_SEED=true only in isolated non-production environments."
    );
  }
}

/**
 * Returns date offset relative to `now` in ISO YYYY-MM-DD (or full ISO timestamp).
 */
export function relativeDate(offsetDays: number, now: Date = new Date()): string {
  const d = new Date(now.getTime() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function relativeIso(offsetDays: number, now: Date = new Date()): string {
  const d = new Date(now.getTime() + offsetDays * 86_400_000);
  d.setUTCHours(17, 0, 0, 0);
  return d.toISOString();
}

export function upcomingFridayOffset(now: Date = new Date()): number {
  const day = now.getUTCDay(); // 0=Sun..5=Fri..6=Sat
  const diff = (5 - day + 7) % 7;
  return diff === 0 ? 7 : diff;
}

export const DEMO_MEMBERS = [
  { key: "alex", name: "Alex Morgan", email: "alex.morgan@northstar.demo", role: "owner", title: "Founder & CEO" },
  { key: "daniel", name: "Daniel Reed", email: "daniel.reed@northstar.demo", role: "manager", title: "Operations Manager" },
  { key: "maya", name: "Maya Patel", email: "maya.patel@northstar.demo", role: "manager", title: "Customer Portal Manager" },
  { key: "ethan", name: "Ethan Brooks", email: "ethan.brooks@northstar.demo", role: "member", title: "Billing Integration Developer" },
  { key: "sana", name: "Sana Iqbal", email: "sana.iqbal@northstar.demo", role: "member", title: "Frontend Developer" },
  { key: "tom", name: "Tom Becker", email: "tom.becker@northstar.demo", role: "member", title: "Support Engineer" },
] as const;

async function resetDemoData(): Promise<void> {
  assertSeedAllowed();
  for (const slug of [DEMO_ORG_SLUG, ISOLATION_ORG_SLUG]) {
    const orgRes = await query<{ id: string }>(
      `SELECT id FROM organizations WHERE slug = $1 LIMIT 1`,
      [slug]
    );
    if (orgRes.rows[0]) {
      await query(`DELETE FROM organizations WHERE id = $1`, [orgRes.rows[0].id]);
      console.log(`Deleted demo organization '${slug}'.`);
    }
  }
  await query(`DELETE FROM admin_users WHERE email LIKE '%.demo'`);
  console.log("Removed .demo user accounts.");
}

async function seedDemoData(): Promise<void> {
  assertSeedAllowed();

  // Never hardcode credentials in repo: require DEMO_PASSWORD in env
  const demoPassword = process.env.DEMO_PASSWORD;
  if (!demoPassword || demoPassword.trim().length < 6) {
    throw new Error(
      "DEMO_PASSWORD environment variable is required (min 6 chars). Configure it in your local .env (see .env.example)."
    );
  }
  const passwordHash = crypto.createHash("sha256").update(demoPassword.trim()).digest("hex");
  const now = new Date();
  const fridayOffset = upcomingFridayOffset(now);

  // 1. Primary Demo Organization: Northstar Labs
  const orgId = deterministicUuid("org:northstar");
  await query(
    `INSERT INTO organizations (id, name, slug, timezone, status, settings)
     VALUES ($1, $2, $3, 'America/New_York', 'active', $4::jsonb)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, status = 'active'`,
    [
      orgId,
      DEMO_ORG_NAME,
      DEMO_ORG_SLUG,
      JSON.stringify({ is_demo: true, allowMemberInvites: true }),
    ]
  );
  const resolvedOrgId = (
    await query<{ id: string }>(`SELECT id FROM organizations WHERE slug = $1 LIMIT 1`, [DEMO_ORG_SLUG])
  ).rows[0]!.id;

  // 2. Members (strictly 3 roles: owner, manager, member)
  const userIds: Record<string, string> = {};
  for (const m of DEMO_MEMBERS) {
    const uid = deterministicUuid(`user:${m.key}`);
    await query(
      `INSERT INTO admin_users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
      [uid, m.email, passwordHash, m.name, m.role === "owner" ? "admin" : "editor"]
    );
    const actualUid = (
      await query<{ id: string }>(`SELECT id FROM admin_users WHERE email = $1 LIMIT 1`, [m.email])
    ).rows[0]!.id;
    userIds[m.key] = actualUid;

    await query(
      `INSERT INTO user_profiles (user_id, full_name, job_title)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, job_title = EXCLUDED.job_title`,
      [actualUid, m.name, m.title]
    );

    await query(
      `INSERT INTO organization_members (organization_id, user_id, role_id, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (organization_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, status = 'active'`,
      [resolvedOrgId, actualUid, m.role]
    );
  }

  // Team
  const teamId = deterministicUuid("team:delivery");
  await query(
    `INSERT INTO teams (id, organization_id, name, description, lead_user_id)
     VALUES ($1, $2, 'Product Delivery', 'Core delivery team for Northstar Labs', $3)
     ON CONFLICT (id) DO NOTHING`,
    [teamId, resolvedOrgId, userIds.maya]
  );

  // Assign Ethan heavy hours so workload highlights overload honestly
  for (const [key, hrs] of [["ethan", 40], ["sana", 40], ["tom", 40]] as const) {
    await query(
      `INSERT INTO team_members (team_id, user_id, weekly_capacity_hours, role)
       VALUES ($1, $2, $3, 'member')
       ON CONFLICT (team_id, user_id) DO UPDATE SET weekly_capacity_hours = EXCLUDED.weekly_capacity_hours`,
      [teamId, userIds[key], hrs]
    );
  }

  // 3. Projects (3 realistic projects)
  const projPortal = deterministicUuid("project:portal");
  const projAi = deterministicUuid("project:aisup");
  const projBill = deterministicUuid("project:bill");

  const projects = [
    {
      id: projPortal,
      key: "PORTAL",
      name: "Customer Portal Release",
      desc: "Enterprise customer portal due this Friday with auth, billing, and frontend integration.",
      health: "at_risk",
      reason: "Billing Integration blocked on upstream dependency for 6 days; PR awaiting review 4 days.",
      target: relativeDate(fridayOffset, now),
    },
    {
      id: projAi,
      key: "AISUP",
      name: "AI Support Automation",
      desc: "Ticket classification, queue routing, and evaluation harness.",
      health: "healthy",
      reason: "Classification pipeline active; one completed task awaits verification evidence.",
      target: relativeDate(18, now),
    },
    {
      id: projBill,
      key: "BILL",
      name: "Billing Platform Migration",
      desc: "Schema migration, data backfill, and cutover plan.",
      health: "critical",
      reason: "Conflicting cutover decision recorded in two sources.",
      target: relativeDate(5, now),
    },
  ];

  for (const p of projects) {
    await query(
      `INSERT INTO projects (id, organization_id, name, key, description, manager_id, team_id, status, target_date, health, health_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8,$9,$10)
       ON CONFLICT (organization_id, key) DO UPDATE SET
         target_date = EXCLUDED.target_date, health = EXCLUDED.health, health_reason = EXCLUDED.health_reason`,
      [p.id, resolvedOrgId, p.name, p.key, p.desc, userIds.maya, teamId, p.target, p.health, p.reason]
    );
  }

  // 4. Tasks (21 realistic tasks, Ethan overloaded >40h)
  const taskDefs = [
    // Customer Portal Release (7 tasks)
    { key: "p_auth", project: projPortal, num: 101, title: "Authentication API", status: "done", priority: "high", owner: "ethan", hrs: 10, due: -4 },
    { key: "p_billing", project: projPortal, num: 102, title: "Billing Integration", status: "blocked", priority: "critical", owner: "ethan", hrs: 16, due: -1 },
    { key: "p_frontend", project: projPortal, num: 103, title: "Frontend Integration", status: "in_progress", priority: "high", owner: "sana", hrs: 14, due: fridayOffset - 1 },
    { key: "p_qa", project: projPortal, num: 104, title: "QA Sign-Off", status: "to_do", priority: "high", owner: "tom", hrs: 8, due: fridayOffset },
    { key: "p_docs", project: projPortal, num: 105, title: "Update customer release notes", status: "to_do", priority: "medium", owner: "sana", hrs: 4, due: fridayOffset },
    { key: "p_sso", project: projPortal, num: 106, title: "Verify SAML session timeout flow", status: "in_review", priority: "medium", owner: "ethan", hrs: 6, due: fridayOffset - 2 },
    { key: "p_perf", project: projPortal, num: 107, title: "Portal dashboard latency benchmark", status: "done", priority: "low", owner: "sana", hrs: 4, due: -2 },
    // AI Support Automation (7 tasks)
    { key: "a_cls", project: projAi, num: 201, title: "Ticket classification model routing", status: "done", priority: "high", owner: "ethan", hrs: 10, due: -3 },
    { key: "a_queue", project: projAi, num: 202, title: "Priority queue escalation rules", status: "in_progress", priority: "medium", owner: "tom", hrs: 8, due: 6 },
    { key: "a_eval", project: projAi, num: 203, title: "Evaluation harness regression suite", status: "in_progress", priority: "high", owner: "tom", hrs: 10, due: 8 },
    { key: "a_prompt", project: projAi, num: 204, title: "Audit prompt-injection guardrails", status: "to_do", priority: "medium", owner: "ethan", hrs: 6, due: 12 },
    { key: "a_fb", project: projAi, num: 205, title: "Capture agent override feedback", status: "to_do", priority: "low", owner: "sana", hrs: 5, due: 14 },
    { key: "a_dash", project: projAi, num: 206, title: "Triage accuracy summary view", status: "done", priority: "low", owner: "sana", hrs: 4, due: -5 },
    { key: "a_sla", project: projAi, num: 207, title: "SLA breach alert threshold check", status: "in_review", priority: "medium", owner: "tom", hrs: 4, due: 4 },
    // Billing Platform Migration (7 tasks)
    { key: "b_schema", project: projBill, num: 301, title: "Target ledger schema migration", status: "done", priority: "high", owner: "ethan", hrs: 12, due: -6 },
    { key: "b_backfill", project: projBill, num: 302, title: "Historical invoice data backfill", status: "in_progress", priority: "critical", owner: "ethan", hrs: 14, due: 2 },
    { key: "b_cutover", project: projBill, num: 303, title: "Production cutover plan & rollback", status: "blocked", priority: "critical", owner: "maya", hrs: 8, due: 3 },
    { key: "b_recon", project: projBill, num: 304, title: "Automated balance reconciliation check", status: "in_review", priority: "high", owner: "ethan", hrs: 8, due: 1 },
    { key: "b_notify", project: projBill, num: 305, title: "Customer billing maintenance notice", status: "to_do", priority: "medium", owner: "tom", hrs: 3, due: 4 },
    { key: "b_webhook", project: projBill, num: 306, title: "Idempotent webhook replay handler", status: "in_progress", priority: "high", owner: "sana", hrs: 8, due: 5 },
    { key: "b_signoff", project: projBill, num: 307, title: "Finance reconciliation sign-off", status: "to_do", priority: "high", owner: "daniel", hrs: 4, due: 6 },
  ];

  const taskIds: Record<string, string> = {};
  for (const t of taskDefs) {
    const id = deterministicUuid(`task:${t.key}`);
    taskIds[t.key] = id;
    await query(
      `INSERT INTO tasks (id, organization_id, project_id, task_number, title, description, status, priority, assignee_id, reporter_id, estimated_hours, due_date, labels)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'["is_demo"]'::jsonb)
       ON CONFLICT (project_id, task_number) DO UPDATE SET
         status = EXCLUDED.status, due_date = EXCLUDED.due_date, assignee_id = EXCLUDED.assignee_id`,
      [id, resolvedOrgId, t.project, t.num, t.title, `[Demo] ${t.title}`, t.status, t.priority, userIds[t.owner], userIds.maya, t.hrs, relativeDate(t.due, now)]
    );
  }

  // 5. Support Tickets (4 tickets; #4001 linked to portal release)
  const ticketPortal = deterministicUuid("ticket:4001");
  const tickets = [
    { id: ticketPortal, num: 4001, subject: "Enterprise customer blocked on portal billing sync preview", desc: "Pilot customer reported missing billing webhook updates during Friday release rehearsal.", priority: "critical", status: "open", assignee: "tom" },
    { id: deterministicUuid("ticket:4002"), num: 4002, subject: "Intermittent 401 on refreshed SSO session", desc: "Affects newly invited members after clock skew.", priority: "high", status: "in_progress", assignee: "ethan" },
    { id: deterministicUuid("ticket:4003"), num: 4003, subject: "CSV export column ordering request", desc: "Finance prefers ISO date column first.", priority: "low", status: "open", assignee: "tom" },
    { id: deterministicUuid("ticket:4004"), num: 4004, subject: "Invoice backfill rounding discrepancy ($0.01)", desc: "Observed on 2 legacy multi-currency accounts.", priority: "high", status: "open", assignee: "ethan" },
  ];
  for (const tk of tickets) {
    await query(
      `INSERT INTO support_tickets (id, ticket_number, organization_id, subject, description, requester_email, requester_name, category, priority, status, assignee_id, metadata)
       VALUES ($1,$2,$3,$4,$5,'pilot@northstar-customer.demo','Pilot Customer','operations',$6,$7,$8,'{"is_demo": true}'::jsonb)
       ON CONFLICT (organization_id, ticket_number) DO NOTHING`,
      [tk.id, tk.num, resolvedOrgId, tk.subject, tk.desc, tk.priority, tk.status, userIds[tk.assignee]]
    );
  }

  // 6. Context Sources & 14 Context Records
  const srcNotes = deterministicUuid("source:notes");
  const srcGithub = deterministicUuid("source:github");
  const srcSupport = deterministicUuid("source:support");

  await query(
    `INSERT INTO context_sources (id, organization_id, source_type, name, status, config, created_by, last_synced_at)
     VALUES
       ($1, $4, 'meeting_notes', 'Northstar Weekly Sync Notes', 'connected', '{"is_demo": true}'::jsonb, $5, NOW()),
       ($2, $4, 'internal_operations', 'Portal Support Signals', 'connected', '{"is_demo": true}'::jsonb, $5, NOW()),
       ($3, $4, 'github', 'northstar-labs/portal (Demo Record)', 'disconnected', '{"is_demo": true}'::jsonb, $5, NULL)
     ON CONFLICT (organization_id, source_type, name) DO UPDATE SET status = EXCLUDED.status`,
    [srcNotes, srcSupport, srcGithub, resolvedOrgId, userIds.daniel]
  );

  const recDefs = [
    { key: "note_release", src: srcNotes, sys: "meeting_notes", type: "meeting_note", title: "Customer Portal Release Sync", content: "Confirmed release target for this Friday. Billing Integration must unblock upstream webhook contract." },
    { key: "note_blocker", src: srcNotes, sys: "meeting_notes", type: "meeting_note", title: "Daily Standup — Billing Blocker (Day 6)", content: "Billing Integration has remained blocked 6 days waiting on upstream invoice endpoint." },
    { key: "note_eval", src: srcNotes, sys: "meeting_notes", type: "meeting_note", title: "AI Support Triage Review", content: "Agreed on evaluation target of >=90% priority classification accuracy before auto-routing." },
    { key: "note_backfill", src: srcNotes, sys: "meeting_notes", type: "meeting_note", title: "Migration Readiness Notes", content: "Data backfill must finish before cutover rehearsal." },
    { key: "req_portal", src: srcNotes, sys: "meeting_notes", type: "requirement", title: "Customer Portal Release Requirements", content: "Must pass auth regression, billing webhook idempotency, and QA sign-off." },
    { key: "req_audit", src: srcNotes, sys: "meeting_notes", type: "requirement", title: "Compliance Audit Trail Requirement", content: "All high-risk billing changes require Owner approval and linked evidence." },
    { key: "dec_bill_dec", src: srcNotes, sys: "meeting_notes", type: "decision", title: "Decision: Complete Billing Cutover This Quarter", content: "Engineering leadership approved completing migration before quarter close." },
    { key: "dec_bill_hold", src: srcNotes, sys: "meeting_notes", type: "decision", title: "Finance Memo: Hold Billing Cutover Until Audit Freeze Ends", content: "Conflicting directive requests delaying cutover until post-freeze reconciliation." },
    { key: "pr_billing", src: srcGithub, sys: "github", type: "pr", title: "PR #142: Billing webhook retry handler (open 4 days)", content: "Awaiting review for 4 days; required by Customer Portal Billing Integration." },
    { key: "tk_portal", src: srcSupport, sys: "internal_operations", type: "ticket", title: "Support Ticket #4001: Portal billing preview blocked", content: "Pilot customer escalated missing webhook sync ahead of Friday launch." },
    { key: "status_portal", src: srcNotes, sys: "meeting_notes", type: "evidence", title: "Status Update: Portal Auth API Complete", content: "Auth endpoints passed staging smoke tests." },
    { key: "status_ai", src: srcNotes, sys: "meeting_notes", type: "evidence", title: "Status Update: AI Support Classification", content: "Ticket classification code merged; test run link not attached." },
    { key: "note_qa", src: srcNotes, sys: "meeting_notes", type: "meeting_note", title: "QA Readiness Check-In", content: "QA sign-off cannot start until Billing Integration merges." },
    { key: "note_capacity", src: srcNotes, sys: "meeting_notes", type: "meeting_note", title: "Weekly Capacity Check", content: "Ethan Brooks is over 100% allocated across Portal and Billing Migration." },
  ];

  const recIds: Record<string, string> = {};
  for (const r of recDefs) {
    const id = deterministicUuid(`rec:${r.key}`);
    recIds[r.key] = id;
    const hash = computeContentHash({ title: r.title, content: r.content, status: "active" });
    await query(
      `INSERT INTO context_records (id, organization_id, source_id, source_system, external_id, record_type, title, content, content_hash, author_ref, status, metadata, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'daniel.reed@northstar.demo','active','{"is_demo": true}'::jsonb,NOW())
       ON CONFLICT (organization_id, source_system, external_id) DO UPDATE SET content_hash = EXCLUDED.content_hash`,
      [id, resolvedOrgId, r.src, r.sys, `northstar:${r.key}`, r.type, r.title, r.content, hash]
    );
  }

  // 7. Commitments (8 total: 6 confirmed triggering all 6 drift rules + 2 pending_review)
  const comDefs = [
    { key: "untracked", proj: projPortal, task: null, kind: "commitment", title: "Publish portal launch rollback runbook", outcome: "Ops runbook reviewed prior to Friday release.", owner: "Daniel Reed", due: fridayOffset, status: "confirmed", rec: "note_release" },
    { key: "overdue", proj: projPortal, task: taskIds.p_billing, kind: "commitment", title: "Deliver Billing Integration before release freeze", outcome: "Staging webhook integration complete.", owner: "Ethan Brooks", due: -2, status: "confirmed", rec: "note_blocker" },
    { key: "req_missing", proj: projBill, task: null, kind: "requirement", title: "Billing webhooks must enforce idempotency keys", outcome: "Verified implementation evidence linked.", owner: null, due: null, status: "confirmed", rec: "req_audit" },
    { key: "blocked_portal", proj: projPortal, task: taskIds.p_billing, kind: "commitment", title: "Ship Customer Portal Release on schedule", outcome: "All critical path tasks unblocked for Friday launch.", owner: "Maya Patel", due: fridayOffset, status: "confirmed", rec: "note_release" },
    { key: "conflict_bill", proj: projBill, task: taskIds.b_cutover, kind: "decision", title: "Proceed with Billing Platform cutover before quarter close", outcome: "Aligned engineering and finance cutover window.", owner: "Alex Morgan", due: null, status: "confirmed", rec: "dec_bill_dec" },
    { key: "done_no_ev", proj: projAi, task: taskIds.a_cls, kind: "commitment", title: "Verify AI ticket classification accuracy target", outcome: "Benchmark report linked to completed task.", owner: "Tom Becker", due: null, status: "confirmed", rec: "note_eval" },
    { key: "pending_1", proj: projAi, task: null, kind: "commitment", title: "Draft support escalation threshold update", outcome: "Proposed by Tom Becker for review.", owner: null, due: null, status: "pending_review", rec: "note_eval" },
    { key: "pending_2", proj: projPortal, task: null, kind: "commitment", title: "Confirm accessibility review owner", outcome: "Proposed by Sana Iqbal for Friday release.", owner: null, due: null, status: "pending_review", rec: "note_qa" },
  ];

  const comIds: Record<string, string> = {};
  for (const c of comDefs) {
    const id = deterministicUuid(`com:${c.key}`);
    comIds[c.key] = id;
    await query(
      `INSERT INTO commitments (id, organization_id, source_record_id, project_id, task_id, kind, title, expected_outcome, owner_label, deadline, confidence, ambiguity_notes, evidence_excerpt, source_reference, status, requires_confirmation, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'Northstar Labs Context',$14,$15,'{"is_demo": true}'::jsonb)
       ON CONFLICT (id) DO UPDATE SET deadline = EXCLUDED.deadline, status = EXCLUDED.status`,
      [
        id,
        resolvedOrgId,
        recIds[c.rec],
        c.proj,
        c.task,
        c.kind,
        c.title,
        c.outcome,
        c.owner,
        c.due !== null ? relativeIso(c.due, now) : null,
        c.status === "pending_review" ? 0.6 : 0.92,
        c.status === "pending_review" ? "Owner or deadline needs confirmation." : null,
        c.outcome,
        c.status,
        c.status === "pending_review",
      ]
    );
  }

  // 8. Relationships (linking requirements, commitments, tasks, blocker, PR, ticket, conflicting decision)
  const rels = [
    ["context_record", recIds.dec_bill_hold, "commitment", comIds.conflict_bill, "conflicts_with"],
    ["context_record", recIds.pr_billing, "task", taskIds.p_billing, "mentions"],
    ["context_record", recIds.tk_portal, "commitment", comIds.blocked_portal, "mentions"],
    ["task", taskIds.p_billing, "task", taskIds.p_frontend, "blocks"],
    ["task", taskIds.p_billing, "commitment", comIds.blocked_portal, "tracks"],
    ["context_record", recIds.req_portal, "project", projPortal, "supports"],
  ] as const;

  for (const [ft, fid, tt, tid, rt] of rels) {
    await query(
      `INSERT INTO context_relationships (organization_id, from_type, from_id, to_type, to_id, relation_type, confidence, provenance)
       VALUES ($1,$2,$3,$4,$5,$6,0.95,'{"is_demo": true}'::jsonb)
       ON CONFLICT (organization_id, from_type, from_id, to_type, to_id, relation_type) DO NOTHING`,
      [resolvedOrgId, ft, fid, tt, tid, rt]
    );
  }

  // 9. Run REAL drift engine so findings are computed from seeded records
  const snapshot = await driftRepository.loadEvaluationSnapshot(resolvedOrgId);
  const candidates = evaluateDriftRules(snapshot, now);
  for (const cand of candidates) {
    await driftRepository.upsertFinding(resolvedOrgId, cand);
  }

  // 10. Seed 3 agent runs + 4 approvals (medium pending, high pending Owner-only, approved+executed, rejected)
  const execDone = deterministicUuid("exec:done");
  const execRecovered = deterministicUuid("exec:recovered");
  const execPending = deterministicUuid("exec:pending");

  await query(
    `INSERT INTO agent_executions (id, organization_id, agent_type, status, input, output, tokens_used, duration_ms, created_by)
     VALUES
       ($1,$4,'investigation_agent','completed','{"finding":"blocked_active_commitment"}'::jsonb,'{"summary":"Gathered 4 linked evidence records"}'::jsonb,380,620,$5),
       ($2,$4,'remediation_agent','completed','{"action":"reassign_task"}'::jsonb,'{"verification":"failed_verification_then_recovered"}'::jsonb,520,1150,$5),
       ($3,$4,'support_triage','awaiting_approval','{"ticket":"#4001"}'::jsonb,'{"proposedTool":"escalate_ticket_priority"}'::jsonb,410,740,$5)
     ON CONFLICT (id) DO NOTHING`,
    [execDone, execRecovered, execPending, resolvedOrgId, userIds.daniel]
  );

  const approvals = [
    { id: deterministicUuid("app:med_pending"), exec: execPending, tool: "create_operations_task", action: "Create unblocking dependency task for Billing Integration API contract.", risk: "medium", status: "pending", execStatus: "pending", reviewer: null, comment: null, payload: { projectId: projPortal, title: "Resolve upstream billing webhook contract", priority: "critical", is_demo: true } },
    { id: deterministicUuid("app:high_pending"), exec: execPending, tool: "change_commitment_due_date", action: "Shift Customer Portal Release commitment deadline by 5 days (Owner approval required).", risk: "high", status: "pending", execStatus: "pending", reviewer: null, comment: null, payload: { commitmentId: comIds.blocked_portal, newDeadline: relativeIso(fridayOffset + 5, now), is_demo: true } },
    { id: deterministicUuid("app:approved_exec"), exec: execDone, tool: "add_internal_note", action: "Attach blocker triage note to Ticket #4001.", risk: "low", status: "approved", execStatus: "verified", reviewer: userIds.daniel, comment: "Approved and verified.", payload: { ticketId: ticketPortal, note: "Linked to Billing Integration blocker.", is_demo: true } },
    { id: deterministicUuid("app:rejected"), exec: execRecovered, tool: "escalate_ticket_priority", action: "Escalate low-priority CSV column request to critical.", risk: "high", status: "rejected", execStatus: "rejected", reviewer: userIds.alex, comment: "Not a production outage.", payload: { ticketNumber: 4003, is_demo: true } },
  ];

  for (const a of approvals) {
    await query(
      `INSERT INTO agent_approvals (id, organization_id, execution_id, tool_name, proposed_action, payload, risk_level, status, execution_status, reviewed_by, reviewer_comment, reviewed_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,CASE WHEN $10 IS NOT NULL THEN NOW() ELSE NULL END)
       ON CONFLICT (id) DO NOTHING`,
      [a.id, resolvedOrgId, a.exec, a.tool, a.action, JSON.stringify(a.payload), a.risk, a.status, a.execStatus, a.reviewer, a.comment]
    );
  }

  // 11. Seed ~30 audit log entries across roles including a denied Member action
  const auditSeeds = [
    { idx: 1, actor: "alex", action: "organization.created", type: "organization", resId: resolvedOrgId, meta: { seeded: true } },
    { idx: 2, actor: "alex", action: "member.invited", type: "member", resId: userIds.daniel, meta: { role: "manager" } },
    { idx: 3, actor: "alex", action: "member.invited", type: "member", resId: userIds.maya, meta: { role: "manager" } },
    { idx: 4, actor: "alex", action: "member.invited", type: "member", resId: userIds.ethan, meta: { role: "member" } },
    { idx: 5, actor: "alex", action: "member.invited", type: "member", resId: userIds.sana, meta: { role: "member" } },
    { idx: 6, actor: "alex", action: "member.invited", type: "member", resId: userIds.tom, meta: { role: "member" } },
    { idx: 7, actor: "maya", action: "project.created", type: "project", resId: projPortal, meta: { key: "PORTAL" } },
    { idx: 8, actor: "maya", action: "project.created", type: "project", resId: projAi, meta: { key: "AISUP" } },
    { idx: 9, actor: "daniel", action: "project.created", type: "project", resId: projBill, meta: { key: "BILL" } },
    { idx: 10, actor: "ethan", action: "task.status_updated", type: "task", resId: taskIds.p_auth, meta: { after: "done" } },
    { idx: 11, actor: "ethan", action: "task.status_updated", type: "task", resId: taskIds.p_billing, meta: { after: "blocked", reason: "Upstream API" } },
    { idx: 12, actor: "sana", action: "task.status_updated", type: "task", resId: taskIds.p_frontend, meta: { after: "in_progress" } },
    { idx: 13, actor: "tom", action: "ticket.triaged", type: "support_ticket", resId: ticketPortal, meta: { priority: "critical" } },
    { idx: 14, actor: "daniel", action: "context.source_synced", type: "context_source", resId: srcNotes, meta: { inserted: 12 } },
    { idx: 15, actor: "daniel", action: "context.commitment_confirmed", type: "commitment", resId: comIds.blocked_portal, meta: {} },
    { idx: 16, actor: "maya", action: "context.commitment_confirmed", type: "commitment", resId: comIds.overdue, meta: {} },
    { idx: 17, actor: "alex", action: "context.commitment_confirmed", type: "commitment", resId: comIds.conflict_bill, meta: {} },
    { idx: 18, actor: "tom", action: "context.commitment_proposed", type: "commitment", resId: comIds.pending_1, meta: { status: "pending_review" } },
    { idx: 19, actor: "sana", action: "context.commitment_proposed", type: "commitment", resId: comIds.pending_2, meta: { status: "pending_review" } },
    { idx: 20, actor: "ethan", action: "context.evidence_added", type: "context_record", resId: recIds.status_portal, meta: {} },
    { idx: 21, actor: "tom", action: "context.evidence_added", type: "context_record", resId: recIds.status_ai, meta: {} },
    { idx: 22, actor: "daniel", action: "drift.detection_executed", type: "drift_scan", resId: "seed-scan", meta: { findings: candidates.length } },
    { idx: 23, actor: "daniel", action: "agent.approval_approved", type: "agent_approval", resId: deterministicUuid("app:approved_exec"), meta: { riskLevel: "low" } },
    { idx: 24, actor: "alex", action: "agent.approval_rejected", type: "agent_approval", resId: deterministicUuid("app:rejected"), meta: { riskLevel: "high" } },
    { idx: 25, actor: "ethan", action: "authorization.denied", type: "endpoint", resId: "POST /api/drift/detect", meta: { role: "member", requiredPermission: "drift.manage", result: "denied" } },
    { idx: 26, actor: "sana", action: "authorization.denied", type: "endpoint", resId: "POST /api/agents/approvals/:id/review", meta: { role: "member", requiredPermission: "agents.approve.standard", result: "denied" } },
    { idx: 27, actor: "maya", action: "task.assigned", type: "task", resId: taskIds.b_backfill, meta: { assignee: "ethan" } },
    { idx: 28, actor: "daniel", action: "remediation.proposed", type: "agent_approval", resId: deterministicUuid("app:med_pending"), meta: { riskLevel: "medium" } },
    { idx: 29, actor: "maya", action: "remediation.proposed", type: "agent_approval", resId: deterministicUuid("app:high_pending"), meta: { riskLevel: "high" } },
    { idx: 30, actor: "alex", action: "governance.policy_reviewed", type: "organization", resId: resolvedOrgId, meta: { threeRoleModel: true } },
  ];

  for (const entry of auditSeeds) {
    const member = DEMO_MEMBERS.find((m) => m.key === entry.actor)!;
    await query(
      `INSERT INTO audit_logs (id, organization_id, actor_id, actor_email, action, resource_type, resource_id, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        deterministicUuid(`audit:${entry.idx}`),
        resolvedOrgId,
        userIds[entry.actor],
        member.email,
        entry.action,
        entry.type,
        entry.resId,
        JSON.stringify({ ...entry.meta, is_demo: true }),
      ]
    );
  }

  // 12. Second Isolation Organization: acme-sandbox (proves tenant isolation in tests)
  const isoOrgId = deterministicUuid("org:acme");
  await query(
    `INSERT INTO organizations (id, name, slug, timezone, status, settings)
     VALUES ($1, 'Acme Sandbox (Isolation Fixture)', $2, 'UTC', 'active', '{"is_demo": true, "isolationFixture": true}'::jsonb)
     ON CONFLICT (slug) DO NOTHING`,
    [isoOrgId, ISOLATION_ORG_SLUG]
  );
  const resolvedIsoId = (
    await query<{ id: string }>(`SELECT id FROM organizations WHERE slug = $1 LIMIT 1`, [ISOLATION_ORG_SLUG])
  ).rows[0]!.id;
  const isoUserId = deterministicUuid("user:acme_owner");
  await query(
    `INSERT INTO admin_users (id, email, password_hash, name, role)
     VALUES ($1, 'owner@acme-sandbox.demo', $2, 'Acme Sandbox Owner', 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [isoUserId, passwordHash]
  );
  await query(
    `INSERT INTO organization_members (organization_id, user_id, role_id, status)
     VALUES ($1, $2, 'owner', 'active')
     ON CONFLICT (organization_id, user_id) DO NOTHING`,
    [resolvedIsoId, isoUserId]
  );
  await query(
    `INSERT INTO projects (id, organization_id, name, key, description, status, health)
     VALUES ($1, $2, 'Isolated Secret Project', 'ACME', 'Must never be visible to Northstar Labs.', 'active', 'healthy')
     ON CONFLICT (organization_id, key) DO NOTHING`,
    [deterministicUuid("project:acme"), resolvedIsoId]
  );

  console.log(
    `✓ Seeded Northstar Labs (${DEMO_ORG_SLUG}): 6 members (3 roles), 3 projects, ${taskDefs.length} tasks, ${comDefs.length} commitments, ${recDefs.length} context records, ${candidates.length} drift findings, 4 approvals, 30 audit entries + isolation fixture '${ISOLATION_ORG_SLUG}'.`
  );
}

const isMain =
  process.argv[1]?.includes("seed-demo.ts") ||
  process.argv[1]?.includes("seed-demo.js");

if (isMain) {
  const isReset = process.argv.includes("--reset");
  const runner = isReset ? resetDemoData : seedDemoData;
  runner()
    .catch((err) => {
      console.error("Demo seed failed:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end().catch(() => undefined);
    });
}
