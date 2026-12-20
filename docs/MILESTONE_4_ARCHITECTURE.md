# Flowmetrics — Milestone 4 Architecture & Operational Guide

## Unified Context Graph + Operational Drift Detection Engine

### 1. Schema Reuse & Migration `011_unified_context_and_drift.sql`
Reuses existing `organizations`, `admin_users`, `projects`, `tasks`, `support_tickets`, `knowledge_documents`, `roles`, `permissions`, and `audit_logs` tables.

New tables (all tenant-scoped with `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`):
- `context_sources` — Source registrations, incremental `cursor_state`, `status`, and non-secret metadata.
- `context_records` — Normalized records with SHA-256 `content_hash` deduplication (`UNIQUE(organization_id, source_system, external_id)`), provenance URLs, permission scope, and `revoked`/`deleted` lifecycle.
- `commitments` — Extracted or operator-authored `commitment`, `decision`, and `requirement` records with explicit-only `owner_label` & `deadline`, `confidence`, `ambiguity_notes`, `evidence_excerpt`, and mandatory review gate (`pending_review`).
- `context_relationships` — Graph edges (`supports`, `tracks`, `blocks`, `evidences`, `conflicts_with`, `supersedes`, `derived_from`, `mentions`).
- `drift_findings` — Deduplicated explainable findings (`UNIQUE(organization_id, dedupe_key)`), classification (`confirmed_drift`, `potential_drift`, `insufficient_evidence`, `resolved_drift`), severity, expected/observed state JSON, related entities, evidence references, and resolution audit fields.

### 2. Ingestion & Connector Architecture (`backend/src/modules/context/`)
- **Internal Operations Adapter**: Reads `projects`, `tasks`, and `support_tickets` directly from PostgreSQL and links `task --supports--> project` edges.
- **Internal Knowledge Adapter**: Normalizes `knowledge_documents` into `context_records`.
- **GitHub Adapter**: Calls GitHub REST API (`pulls` & `issues`) only when `GITHUB_TOKEN` env var and valid `owner/repo` `external_ref` are configured. Never fabricates data when disconnected.
- **Gmail / Teams Adapters**: Clean `ContextAdapter` contracts reporting honest `disconnected` state until OAuth credentials are provisioned.
- **Secret Hygiene**: `contextService.registerSource()` strips secret-like keys (`token`, `secret`, `password`, `apikey`, `credential`) before persisting `config`.

### 3. Commitment Extraction (`commitment.extractor.ts`)
- Uses `aiProvider` (OpenAI `gpt-4o-mini` JSON mode) when `OPENAI_API_KEY` starts with `sk-`, validated strictly with Zod.
- Falls back to a conservative deterministic extractor when offline.
- Never invents owners or deadlines (`null` when unstated or vague like `"next week"` / `"soon"`).
- Always persists extracted items as `pending_review` requiring human confirmation before drift evaluation.

### 4. Drift Detection Engine (`drift.engine.ts`)
Evaluates 6 explainable scenarios against confirmed commitments/decisions/requirements:
1. `commitment_untracked`
2. `commitment_overdue`
3. `requirement_missing_evidence`
4. `blocked_active_commitment`
5. `source_conflicts_decision`
6. `completed_task_missing_evidence`

Repeated scans upsert by `(organization_id, dedupe_key)` (updating `last_seen_at`, never creating duplicates) and auto-resolve findings whose condition is no longer detected.

### 5. Investigation Foundation (`drift.service.ts`)
`POST /api/drift/findings/:id/investigate` gathers a structured, read-only evidence bundle (`contextRecords`, `linkedCommitments`, `previousDecisions`, `projects`, `tasks`, `operationalSignals`) and sets `autonomousExecutionAllowed: false`. Ready for Hermes execution gating in Milestone 5.

### 6. Applying Migration 011
Run the existing initializer against your target PostgreSQL database:
```bash
npm --prefix backend run db:init
```
All statements use `IF NOT EXISTS` and `ON CONFLICT DO NOTHING` for safe, repeatable execution.
