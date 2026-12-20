-- ==============================================================================
-- 011_unified_context_and_drift.sql
-- Unified Context Graph, Commitments, Relationships & Operational Drift Engine
-- Reuses existing organizations, admin_users, projects, tasks, support_tickets,
-- knowledge_documents, and audit_logs tables without duplication.
-- ==============================================================================

-- 1. Context Sources (registered internal & external connectors per tenant)
CREATE TABLE IF NOT EXISTS context_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_type VARCHAR(50) NOT NULL, -- 'internal_operations', 'internal_knowledge', 'meeting_notes', 'github', 'gmail', 'teams', 'manual'
    name VARCHAR(255) NOT NULL,
    external_ref VARCHAR(255), -- non-secret identifier e.g. GitHub owner/repo
    status VARCHAR(40) NOT NULL DEFAULT 'disconnected', -- 'connected', 'disconnected', 'syncing', 'error', 'revoked'
    config JSONB NOT NULL DEFAULT '{}'::jsonb, -- non-secret metadata only; never store raw secrets
    cursor_state JSONB NOT NULL DEFAULT '{}'::jsonb, -- incremental sync cursor
    last_synced_at TIMESTAMPTZ,
    last_error TEXT,
    created_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, source_type, name)
);

CREATE INDEX IF NOT EXISTS idx_context_sources_org ON context_sources(organization_id);
CREATE INDEX IF NOT EXISTS idx_context_sources_type ON context_sources(source_type);
CREATE INDEX IF NOT EXISTS idx_context_sources_status ON context_sources(status);

-- 2. Normalized Context Records (provenance + content-hash deduplication)
CREATE TABLE IF NOT EXISTS context_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_id UUID NOT NULL REFERENCES context_sources(id) ON DELETE CASCADE,
    source_system VARCHAR(50) NOT NULL,
    external_id VARCHAR(255) NOT NULL,
    record_type VARCHAR(60) NOT NULL, -- 'project', 'task', 'ticket', 'document', 'meeting_note', 'decision', 'requirement', 'pr', 'commit', 'issue', 'message', 'evidence'
    title VARCHAR(500) NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    content_hash VARCHAR(64) NOT NULL, -- SHA-256 of normalized title+content+status for update detection
    source_url TEXT,
    author_ref VARCHAR(255),
    status VARCHAR(40) NOT NULL DEFAULT 'active', -- 'active', 'updated', 'revoked', 'deleted'
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    permission_scope JSONB NOT NULL DEFAULT '{"visibility": "organization"}'::jsonb,
    source_created_at TIMESTAMPTZ,
    source_updated_at TIMESTAMPTZ,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, source_system, external_id)
);

CREATE INDEX IF NOT EXISTS idx_context_records_org ON context_records(organization_id);
CREATE INDEX IF NOT EXISTS idx_context_records_source ON context_records(source_id);
CREATE INDEX IF NOT EXISTS idx_context_records_type ON context_records(record_type);
CREATE INDEX IF NOT EXISTS idx_context_records_status ON context_records(status);
CREATE INDEX IF NOT EXISTS idx_context_records_synced ON context_records(synced_at DESC);

-- 3. Commitments, Decisions & Requirements (explicit provenance + review gate)
CREATE TABLE IF NOT EXISTS commitments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_record_id UUID REFERENCES context_records(id) ON DELETE SET NULL,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
    kind VARCHAR(40) NOT NULL DEFAULT 'commitment', -- 'commitment', 'decision', 'requirement'
    title VARCHAR(300) NOT NULL,
    expected_outcome TEXT NOT NULL,
    owner_id UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    owner_label VARCHAR(255), -- only populated when explicit in source text
    deadline TIMESTAMPTZ, -- NULL when not explicit in source text
    confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.500 CHECK (confidence >= 0 AND confidence <= 1),
    ambiguity_notes TEXT,
    evidence_excerpt TEXT,
    source_reference TEXT,
    status VARCHAR(40) NOT NULL DEFAULT 'pending_review', -- 'pending_review', 'confirmed', 'rejected', 'fulfilled', 'superseded'
    requires_confirmation BOOLEAN NOT NULL DEFAULT true,
    reviewed_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commitments_org ON commitments(organization_id);
CREATE INDEX IF NOT EXISTS idx_commitments_status ON commitments(status);
CREATE INDEX IF NOT EXISTS idx_commitments_kind ON commitments(kind);
CREATE INDEX IF NOT EXISTS idx_commitments_project ON commitments(project_id);
CREATE INDEX IF NOT EXISTS idx_commitments_task ON commitments(task_id);
CREATE INDEX IF NOT EXISTS idx_commitments_deadline ON commitments(deadline);

-- 4. Context Graph Relationships
CREATE TABLE IF NOT EXISTS context_relationships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    from_type VARCHAR(50) NOT NULL, -- 'context_record', 'commitment', 'project', 'task', 'ticket', 'document', 'pr', 'drift_finding'
    from_id VARCHAR(255) NOT NULL,
    to_type VARCHAR(50) NOT NULL,
    to_id VARCHAR(255) NOT NULL,
    relation_type VARCHAR(60) NOT NULL, -- 'supports', 'tracks', 'blocks', 'evidences', 'conflicts_with', 'supersedes', 'derived_from', 'mentions'
    confidence NUMERIC(4, 3) NOT NULL DEFAULT 1.000 CHECK (confidence >= 0 AND confidence <= 1),
    provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, from_type, from_id, to_type, to_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_context_rel_org ON context_relationships(organization_id);
CREATE INDEX IF NOT EXISTS idx_context_rel_from ON context_relationships(from_type, from_id);
CREATE INDEX IF NOT EXISTS idx_context_rel_to ON context_relationships(to_type, to_id);
CREATE INDEX IF NOT EXISTS idx_context_rel_type ON context_relationships(relation_type);

-- 5. Operational Drift Findings (deduplicated per tenant + dedupe_key)
CREATE TABLE IF NOT EXISTS drift_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    dedupe_key VARCHAR(255) NOT NULL,
    finding_type VARCHAR(80) NOT NULL,
    -- 'commitment_untracked', 'commitment_overdue', 'requirement_missing_evidence',
    -- 'blocked_active_commitment', 'source_conflicts_decision', 'completed_task_missing_evidence'
    classification VARCHAR(40) NOT NULL DEFAULT 'potential_drift',
    -- 'confirmed_drift', 'potential_drift', 'insufficient_evidence', 'resolved_drift'
    severity VARCHAR(20) NOT NULL DEFAULT 'medium', -- 'critical', 'high', 'medium', 'low'
    title VARCHAR(300) NOT NULL,
    explanation TEXT NOT NULL,
    expected_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    observed_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    related_entities JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
    confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.700 CHECK (confidence >= 0 AND confidence <= 1),
    status VARCHAR(40) NOT NULL DEFAULT 'open', -- 'open', 'acknowledged', 'investigating', 'resolved', 'dismissed'
    resolution_notes TEXT,
    resolved_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_drift_findings_org ON drift_findings(organization_id);
CREATE INDEX IF NOT EXISTS idx_drift_findings_status ON drift_findings(status);
CREATE INDEX IF NOT EXISTS idx_drift_findings_class ON drift_findings(classification);
CREATE INDEX IF NOT EXISTS idx_drift_findings_severity ON drift_findings(severity);
CREATE INDEX IF NOT EXISTS idx_drift_findings_type ON drift_findings(finding_type);
CREATE INDEX IF NOT EXISTS idx_drift_findings_last_seen ON drift_findings(last_seen_at DESC);

-- 6. Granular RBAC Permissions for Context Graph & Drift Center
INSERT INTO permissions (id, name, description, category)
VALUES
    ('context.read', 'Read Context Graph', 'View context sources, normalized records, commitments, and relationships', 'intelligence'),
    ('context.manage', 'Manage Context Graph', 'Register sources, run syncs, extract/confirm commitments, and manage relationships', 'intelligence'),
    ('drift.read', 'Read Drift Findings', 'Inspect operational drift findings, evidence bundles, and investigation reports', 'intelligence'),
    ('drift.manage', 'Manage Drift Findings', 'Run drift detection, acknowledge, investigate, and resolve findings', 'intelligence')
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'owner', id FROM permissions WHERE id IN ('context.read', 'context.manage', 'drift.read', 'drift.manage')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'org_admin', id FROM permissions WHERE id IN ('context.read', 'context.manage', 'drift.read', 'drift.manage')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'operations_manager', id FROM permissions WHERE id IN ('context.read', 'context.manage', 'drift.read', 'drift.manage')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'project_manager', id FROM permissions WHERE id IN ('context.read', 'context.manage', 'drift.read', 'drift.manage')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'team_member', id FROM permissions WHERE id IN ('context.read', 'drift.read')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'viewer', id FROM permissions WHERE id IN ('context.read', 'drift.read')
ON CONFLICT DO NOTHING;

INSERT INTO schema_migrations (name)
VALUES ('011_unified_context_and_drift')
ON CONFLICT (name) DO NOTHING;
