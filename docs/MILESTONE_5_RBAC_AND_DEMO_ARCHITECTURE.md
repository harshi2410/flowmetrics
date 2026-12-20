# Flowmetrics — Milestone 5: Role-Based AI Governance & Demo Architecture

## 1. Existing Authorization Audit & Gaps Identified

Verified directly against the repository before making changes:

| Area | Existing Implementation | Gap Found | Fix in Milestone 5 |
| --- | --- | --- | --- |
| Auth & JWT | `backend/src/middleware/auth.middleware.ts` verifies local HMAC JWT or Supabase JWT (`getUser(token)`). | `backend/src/routes/auth.routes.ts` checks bcrypt hashes against `env.ADMIN_PASSWORD` instead of `bcryptjs` (documented; demo seed uses SHA-256 hash format compatible with existing `timingSafeEqual` path). | Documented for Milestone 6 bcrypt parity; zero second auth system added. |
| Tenant isolation | `tenantMiddleware` resolves `X-Organization-Id` / `orgId`, verifies active `organization_members` row, loads DB `role_permissions`. | In-memory fallback grants generic permissions; safe when DB is active. | Keep DB path authoritative; add `GET /api/organizations/:orgId/me/permissions`. |
| Agent Trace IDOR | `agent.controller.ts` calls `agentService.getExecutionTrace(id)` without verifying `execution.organization_id === req.organizationId`. | **Cross-tenant read gap** if UUID is guessed. | Enforce `execution.organization_id === req.organizationId` (return `404` otherwise). |
| Approval Tenant / Replay | `agent.repository.ts` `resolveApproval` updates `WHERE id = $4 AND status = 'pending'` without `organization_id` filter. | **Cross-tenant approval gap** if UUID is guessed. | Enforce `AND organization_id = $5` in SQL and memory fallback. |
| Agent Route Guards | `agent.routes.ts` required `audit.read` on `GET /executions` and omitted permission checks on `GET /approvals`, `GET /tools`, `GET /evaluations`. | Blocked `project_manager` from viewing runs while leaving read endpoints unguarded. | Require `agents.read` on all agent read endpoints; `agents.approve` on review; `agents.execute` on execute. |
| Operations Route Guards | `operations.routes.ts` required `projects.update` on `GET /teams` and `tasks.assign` on `POST/PUT /tasks`. | Blocked `team_member` from updating task status and `viewer` from reading teams. | Align with `projects.read`, `tasks.read`, `tasks.create`, `tasks.update`. |
| Owner-only Boundaries | `roles` table had `owner` wildcard `*`, but no explicit `organization.transfer` or `projects.delete` permissions. | `org_admin` wasn't explicitly separated from owner-only destructive actions. | Added `organization.transfer` and `projects.delete` in Migration `012` (owner-only). |

---

## 2. Permission Matrix (6 Roles × Core Capabilities)

Legend: **R** = Read · **C** = Create · **U** = Update · **D** = Delete · **As** = Assign · **In** = Investigate · **Ex** = Execute · **Ap** = Approve · **Ad** = Administer

| Module | Owner | Org Admin | Ops Manager | Project Manager | Team Member | Viewer |
| --- | --- | --- | --- | --- | --- | --- |
| Organization Overview | R, Ad | R, Ad | R | R | R | R |
| Projects | R, C, U, D | R, C, U | R, C, U | R, C, U | R | R |
| Tasks | R, C, U, As | R, C, U, As | R, C, U, As | R, C, U, As | R, C, U | R |
| Context Sources | R, C, U, Ad | R, C, U | R, C, U | R, C, U | R | R |
| Context Records | R, C, U | R, C, U | R, C, U | R, C, U | R | R |
| Commitments | R, C, U, Ap | R, C, U, Ap | R, C, U, Ap | R, C, U, Ap | R | R |
| Drift Findings | R, In, U, Ap | R, In, U | R, In, U | R, In, U | R | R |
| Investigations | R, In | R, In | R, In | R, In | R | R |
| Agent Execution | R, Ex, Ad | R, Ex, Ad | R, Ex | R, Ex | R | R |
| Remediation Proposals | R, C, Ap | R, C, Ap | R, C, Ap | R, C | R | R |
| Approvals | R, Ap | R, Ap | R, Ap | R | R | R |
| Integrations (MCP) | R, Ad | R, Ad | R | R | — | — |
| Members | R, C, U, D, Ad | R, C, U, D | R, C | R | R | R |
| Roles | R, Ad | R | R | R | R | R |
| Settings | R, Ad | R, U | R | R | R | R |
| Ownership Transfer | Ad (Owner only) | — | — | — | — | — |
| Audit Logs | R | R | R | — | — | — |

Backend enforcement maps cleanly to existing permission IDs (`organization.read`, `organization.manage`, `organization.transfer`, `members.*`, `projects.read/create/update/delete`, `tasks.read/create/assign/update`, `tickets.*`, `knowledge.*`, `context.read/manage`, `drift.read/manage`, `agents.read/configure/execute/approve`, `workflows.manage`, `audit.read`).

---

## 3. Governed Agent Lifecycle (14 Steps)

1. **Request**: User requests investigation or action in UI or MCP.
2. **Authenticate**: Backend verifies JWT / Supabase session (`authMiddleware`).
3. **Tenant Scope**: `tenantMiddleware` verifies active membership & loads DB permissions.
4. **Authorized Context Retrieval**: Agent reads only tenant-scoped `context_records`, `commitments`, `projects`, `tasks`, `support_tickets`.
5. **Structured Plan**: Bounded 6-step `ExecutionEngine` produces JSON plan (`agent_execution_steps`).
6. **Tool Validation**: Proposed tools validated strictly against `ToolRegistry`.
7. **Risk Classification**: `low` (read/note), `medium` (status/task creation), `high`/`critical` (escalation/external change).
8. **Permission Check**: Backend verifies caller holds required permission (LLM never decides permissions).
9. **Approval Gate**: High/critical risk tools (or MCP `tools/call` requiring approval) pause as `awaiting_approval` and create `agent_approvals` row.
10. **Human Decision**: Authorized reviewer (`agents.approve`) approves or rejects; decision records `reviewed_by`, `reviewed_at`, `reviewer_comment`. Rejected requests never execute.
11. **Controlled Execution**: Approved tool executes once with `organization_id` scoping (`agent_tool_calls`).
12. **Verification & Persistence**: Execution output and state changes persisted in PostgreSQL.
13. **Audit Trail**: Immutable `audit_logs` record written for every dispatch, approval, rejection, and execution.
14. **Truthful Report**: Final response distinguishes read-only investigation (`autonomousExecutionAllowed: false`), proposed changes, executed actions, and skipped/failed steps.

---

## 4. Northstar Labs Demo Environment Setup

The seed script is **strictly development-only** (`NODE_ENV === "production"` aborts unless `ALLOW_DEMO_SEED=true` is explicitly set).

### Commands
```bash
# 1. Apply migrations (including 011 and 012)
npm --prefix backend run db:init

# 2. Seed Northstar Labs idempotently
npm run db:seed:demo

# 3. Reset ONLY the Northstar Labs demo organization (non-production only)
npm run db:seed:demo:reset
```

### Demo Accounts Provisioned (Development Only)
Password comes from `DEMO_USER_PASSWORD` env var (defaults to `NorthstarDemo2026!` in local dev only; **never** used in production):

| Name | Email | Role |
| --- | --- | --- |
| Alex Morgan | `alex.morgan@northstar.demo` | `owner` |
| Priya Shah | `priya.shah@northstar.demo` | `org_admin` |
| Daniel Reed | `daniel.reed@northstar.demo` | `operations_manager` |
| Maya Patel | `maya.patel@northstar.demo` | `project_manager` |
| Ethan Brooks | `ethan.brooks@northstar.demo` | `team_member` |
| Olivia Chen | `olivia.chen@northstar.demo` | `viewer` |

### Seeded Scenarios (Consistent With Drift Engine)
Three fictional projects (`PORTAL` — Customer Portal Release, `AISUP` — AI Support Automation, `BILL` — Billing Platform Migration) with real underlying records that genuinely trigger all 6 drift rules when `evaluateDriftRules()` runs:
1. `commitment_untracked` — Confirmed release checklist commitment with no linked task.
2. `commitment_overdue` — Overdue SOC 2 evidence commitment linked to an incomplete task.
3. `requirement_missing_evidence` — Confirmed billing migration requirement with no linked PR/doc evidence.
4. `blocked_active_commitment` — Active migration commitment tied to a `blocked` task on critical project `BILL`.
5. `source_conflicts_decision` — New architecture memo (`conflicts_with` edge) conflicting with confirmed billing decision.
6. `completed_task_missing_evidence` — Completed task linked to a confirmed commitment without verification evidence edge.
