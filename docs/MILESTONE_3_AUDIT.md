# Flowmetrics — Milestone 3: Product Restructuring, Feature Audit & Workspace Simplification

This document audits every existing route, frontend module, backend API, and database entity in Flowmetrics against its target vision: an **AI-powered Operational Intelligence Platform** featuring unified organizational context, operational drift detection, evidence-backed investigation, and governed autonomous execution powered by Hermes.

---

## Phase 1 — Complete Feature Inventory

Legend for recommendations:
- **KEEP** — Directly aligned with core Operational Intelligence vision.
- **SIMPLIFY** — Useful as a lightweight supporting surface; trim chrome/clutter.
- **MERGE** — Overlaps or fragments another module; consolidate behind shared tab navigation.
- **REPURPOSE** — Re-frame existing capability toward context, investigation, or governance.
- **DEPRECATE** — Remove from primary Operational Intelligence navigation; preserve route/API reversibly until formally retired.
- **REMOVE** — Safe to delete (none deleted blindly in Milestone 3 to keep changes reversible).

### A. Admin Workspace Routes (24 existing routes: 23 pages + 1 redirect)

| Feature | Route & Key Files | Purpose | Works? | Real Backend? | Duplicates? | Contributes to Vision? | Recommendation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Operational Overview | `/admin` (`app/admin/(dashboard)/page.tsx`) | Live command view of open tickets, project health, agent runs, approvals, audit logs, and connected systems | Yes | Yes (direct PostgreSQL queries) | No | **Core** — Operational Intelligence posture | **KEEP** |
| Projects | `/admin/projects` (`ProjectManagement.tsx`) | Manage active projects, keys, health status, and task completion | Yes | Yes (`/api/operations/projects`) | Partial w/ Overview | Yes — anchor entity linking work to context & drift | **SIMPLIFY** |
| Tasks (Kanban Board) | `/admin/tasks` (`KanbanBoard.tsx`) | Full 4-column task board (`to_do`, `in_progress`, `in_review`, `done`) | Yes | Yes (`/api/operations/tasks`) | No (generic PM) | Low as full Kanban; medium as tracked execution/commitments | **SIMPLIFY** |
| Sprints | `/admin/sprints` (`SprintManagement.tsx`) | Sprint creation, goals, and date tracking | Yes | Yes (`/api/operations/sprints`) | Overlaps Jira/Linear | Low — duplicates external PM tools | **DEPRECATE** (accessible under Projects tab for now; hide from sidebar) |
| Workload | `/admin/workload` (`WorkloadTracker.tsx`) | Member capacity vs assigned hours & overload indicator | Yes | Yes (`/api/operations/workload`) | No | Medium — capacity drift signal | **MERGE** (sub-tab under Projects & Work) |
| Teams | `/admin/teams` (`TeamManagement.tsx`) | Engineering squads and lead assignment | Yes | Yes (`/api/operations/teams`) | Overlaps Members/Org | Low-medium — ownership metadata for investigations | **MERGE** (sub-tab under Projects & Work) |
| Support Tickets | `/admin/support` (`SupportTicketsTable.tsx`) | Incident/ticket queue, priority filtering, internal notes, comments | Yes | Yes (`/api/support/tickets`) | No | Medium-High — live operational signal & agent triage target | **REPURPOSE** (as Incidents & Support signal inbox) |
| Support Queues | `/admin/support/queues` (`QueueManagement.tsx`) | Routing queues linked to teams | Yes | Yes (`/api/support/queues`) | Sub-feature of Support | Low — helpdesk setup clutter | **MERGE** (sub-tab under Incidents & Support) |
| SLA Policies | `/admin/support/sla` (`SlaManagement.tsx`) | Response/resolution time thresholds by priority | Yes | Yes (`/api/support/sla`) | Sub-feature of Support | Medium — defines expected state for SLA drift | **MERGE** (sub-tab under Incidents & Support) |
| Knowledge Base | `/admin/knowledge` (`KnowledgeBaseManager.tsx`) | Document ingestion, chunking, semantic RAG search (`pgvector`/JSONB) | Yes | Yes (`/api/knowledge/*`) | No | **Core** — foundation of Unified Context | **REPURPOSE** (label as **Context** in navigation) |
| Agents (Control Deck) | `/admin/agents` (`AgentOpsDashboard.tsx`) | Dispatch `support_triage` / `ops_orchestrator`, shadow mode, tool registry, inline approvals | Yes | Yes (`/api/agents/execute`, `/tools`, `/approvals`) | **Yes** — inline approvals duplicate `/admin/approvals` | **Core** — autonomous investigation & Hermes gateway | **SIMPLIFY** (deduplicate approvals emphasis; keep link to `/admin/approvals`) |
| Agent Runs | `/admin/agent-runs` (`AgentRunsViewer.tsx`) | Chronological agent executions, tokens, latency, step trace modal | Yes | Yes (`/api/agents/executions`, `/trace`) | **Yes** — overlaps `/admin/observability` | **Core** — execution audit & Hermes run reporting | **MERGE** (primary hub; Observability & Evaluations as sub-tabs) |
| Observability | `/admin/observability` (`ObservabilityViewer.tsx`) | Split-pane trace steps, tool calls, and evaluation scorecard | Yes | Yes (`/api/agents/executions`, `/evaluations`) | **Yes** — overlaps `AgentRunsViewer` & `EvaluationsDeck` | High (evidence traces & tool telemetry) | **MERGE** (sub-tab under Agent Runs) |
| Evaluations | `/admin/evaluations` (`EvaluationsDeck.tsx`) | Run benchmark suites, pass rate, avg/p95 latency, tokens | Yes | Yes (`/api/agents/evaluations`) | **Yes** — overlaps eval panel in `ObservabilityViewer` | High — quality & regression guardrail for agents | **MERGE** (sub-tab under Agent Runs) |
| Approvals | `/admin/approvals` (`ApprovalsInbox.tsx`) | Human-in-the-loop authorization queue for high-risk agent & MCP tools | Yes | Yes (`/api/agents/approvals/*`) | Partial w/ `AgentOpsDashboard` | **Core** — governed autonomous execution | **KEEP** |
| Workflows | `/admin/workflows` (`WorkflowAutomationManager.tsx`) | Event-condition-action automation rules + trigger simulation | Yes | Yes (`/api/workflows/*`) | No | High — event-driven drift/investigation triggers | **MERGE** (sub-tab under AI Workspace) |
| Audit Logs | `/admin/audit` (`AuditLogsViewer.tsx`) | Immutable log of user, security, MCP, and agent actions | Yes | Yes (`/api/audit/logs`) | No | **Core** — historical changes & compliance trail | **KEEP** |
| Settings | `/admin/settings` (`OrganizationSettings.tsx`) | Workspace identity, timezone, logo URL, light/dark appearance | Yes | Yes (`/api/organizations`) | No | Essential workspace admin | **KEEP** (primary hub for Members & Roles) |
| Organization Redirect | `/admin/organization` (`page.tsx`) | Redirects to `/admin/settings` | Yes | N/A | Redirect | Preserves legacy URL | **KEEP** (legacy redirect) |
| Members | `/admin/members` (`MemberManagement.tsx`) | List, invite, role-update, remove organization members | Yes | Yes (`/api/organizations/:orgId/members`, `/invitations`) | No | Essential multi-tenant access | **MERGE** (sub-tab under Settings) |
| Roles | `/admin/roles` (`RolesPermissionsManager.tsx`) | Read-only RBAC matrix of roles & capability permissions | Yes | Yes (`/api/organizations/roles`) | No | Essential governance visibility | **MERGE** (sub-tab under Settings) |
| Blog CMS | `/admin/blog` (`BlogPostEditor.tsx`) | Create/edit/publish marketing blog articles | Yes | Yes (`/api/admin/blog`) | No | None — marketing CMS, not Operational Intelligence | **DEPRECATE** (remove from main sidebar; keep route & API intact) |
| Pricing CMS | `/admin/pricing` (`PricingPlanEditor.tsx`) | Edit public landing pricing tiers | Yes | Yes (`/api/admin/pricing`) | No | None — marketing CMS, not Operational Intelligence | **DEPRECATE** (remove from main sidebar; keep route & API intact) |
| AI Content Studio | `/admin/generator` (`ContentGenerator.tsx`) | Marketing blog/social caption/summary generator | Yes | Yes (`/api/ai/generate`) | No | None — unrelated marketing tool | **DEPRECATE** (remove from main sidebar; keep route & API intact) |

### B. Public & API Routes

| Surface | Route / File | Real Backend? | Role | Recommendation |
| --- | --- | --- | --- | --- |
| Marketing Landing | `/` (`app/page.tsx`, `components/landing/*`) | Reads `/api/pricing`, `/api/blog`, `analytics.service` | Public product front door | **KEEP** |
| Blog Post Detail | `/blog/[slug]` | Reads `/api/blog/:slug` | Public article view | **KEEP** |
| Admin Login | `/admin/login` | `/api/auth/login` + Supabase fallback + cookie session | Auth entry point | **KEEP** |
| Health API | `/api/health` (Next & Express) | Live PostgreSQL ping | Connectivity check | **KEEP** |
| Events API | `/api/events` | `analytics.service` | Public hero event stream | **KEEP** |
| AI Generate API | `/api/ai/generate` | `lib/ai/content-generator.ts` | Backs deprecated Content Studio | **DEPRECATE** (keep intact until retired) |
| MCP JSON-RPC 2.0 | Backend `/api/mcp` (`mcp.controller.ts`) | Yes — exposes `ToolRegistry` + HITL approval gate + audit log | **Core** Hermes/external agent integration surface | **KEEP** |

### C. Backend Modules & Database Tables

All 9 migration groups are preserved intact (zero schema deletions):
- **Core Auth & Multi-tenancy (`001–002`)**: `admin_users`, `sessions`, `organizations`, `roles`, `permissions`, `role_permissions`, `organization_members`, `invitations`.
- **Operations & Support (`003`)**: `teams`, `team_members`, `projects`, `project_milestones`, `sprints`, `tasks`, `task_comments`, `support_queues`, `sla_policies`, `support_tickets`, `ticket_comments`.
- **Context / RAG (`004`, `007`)**: `knowledge_documents`, `knowledge_chunks` (with optional `pgvector` HNSW index).
- **AI Agents & Governance (`005`)**: `agent_executions`, `agent_execution_steps`, `agent_tool_calls`, `agent_approvals`, `agent_evaluations`.
- **Automation & Audit (`006`)**: `workflow_rules`, `audit_logs`.
- **CMS**: `pricing_plans`, `blog_posts`.

**Authentication & RBAC check:**
- Next.js `proxy.ts` gates all `/admin/:path*` routes behind the `flowmetrics_session` cookie (redirecting unauthenticated requests to `/admin/login`).
- Server helper `getCurrentAdmin()` / `requireAuth()` validates session cookie against PostgreSQL `sessions` table (with memory fallback).
- Express API routes enforce `authMiddleware` (JWT) + `tenantMiddleware` (`X-Organization-Id` membership verification) + `requirePermission(...)` for operations, agents, approvals, knowledge, workflows, audit, and organizations.

---

## Phase 2 — Product Direction Alignment

| Future Pillar | What Exists Today | Missing (Next Milestones) |
| --- | --- | --- |
| **1. Unified Context** | `knowledge_documents` / `knowledge_chunks` RAG + `projects`, `tasks`, `support_tickets` | Connectors for Gmail, Microsoft Teams, GitHub, meetings/commitments, and cross-entity relationship graph |
| **2. Operational Intelligence** | Overview joins open tickets, project health, agent runs, approvals, and audit logs | Expected-vs-actual state modeling and impact explanations linking decisions to execution |
| **3. Drift Detection** | Project health (`healthy`/`at_risk`/`critical`) and SLA breach window (`<= 4h`) | Dedicated drift engine, `drift_findings` table, API, and **Drift Center** UI |
| **4. Autonomous Investigation** | `ExecutionEngine` (bounded 6-step loop), `ToolRegistry` (6 tools), `agent_execution_steps`, `agent_tool_calls`, `ApprovalsInbox` | Evidence bundles, root-cause timeline view, outcome verification loop |
| **5. Hermes Integration** | Backend `/api/mcp` JSON-RPC 2.0 server with HITL approval gate & audit logging | Persistent memory, skills registry, scheduled runs, recovery/reporting, and **Integrations** UI |

---

## Phase 3 — Projects & Operations Simplification

Flowmetrics must **not** become a competing Jira, Linear, or Asana.

**Keep as lightweight operational anchor entities:**
- `projects` — Top-level initiative context (`key`, `name`, `health`, `health_reason`, `target_date`).
- `tasks` (simplified) — Execution/commitment references linked to projects and owners (not full Agile backlog tooling).
- `workload` — Signal for capacity overload/drift.
- `teams` — Ownership context for routing investigations and approvals.

**Deprecate from primary navigation (preserve DB/API reversibly):**
- `sprints` — Redundant Agile sprint ceremony better handled in external trackers (Jira/Linear). Kept accessible inside the Projects tab bar without cluttering the sidebar.
- `support/queues` and `support/sla` — Configuration sub-screens folded inside **Incidents & Support** tab bar.

**Target Simplified Structure (`Projects & Work` hub):**
`Projects` (default) · `Tasks` · `Workload` · `Teams` · `Sprints (Legacy)`

---

## Phase 4 — Redesigned Navigation Structure

Reduced sidebar from **23 links across 6 sections** down to **9 focused links across 4 sections**, with zero empty placeholder routes and zero duplicate links:

- *(Top)*
  - **Overview** → `/admin`
- **Intelligence & Context**
  - **Context** → `/admin/knowledge`
  - **Projects & Work** → `/admin/projects` *(tabs: Projects, Tasks, Workload, Teams, Sprints)*
  - **Incidents & Support** → `/admin/support` *(tabs: Tickets, Queues, SLA Policies)*
- **AI & Governance**
  - **AI Workspace** → `/admin/agents` *(tabs: Control Deck, Automation Rules)*
  - **Agent Runs** → `/admin/agent-runs` *(tabs: Execution History, Observability, Evaluations)*
  - **Approvals** → `/admin/approvals`
- **Administration**
  - **Audit Logs** → `/admin/audit`
  - **Settings** → `/admin/settings` *(tabs: Workspace, Members, Roles)*

**Not added as empty placeholders:** `Drift Center` and `Integrations` (MCP/connectors) stay honestly documented on the Overview *Connected systems* panel until their real backend tables and endpoints are built in Milestone 4.

**Removed from primary sidebar (routes preserved reversibly):**
`/admin/blog`, `/admin/pricing`, `/admin/generator` (marketing CMS).
