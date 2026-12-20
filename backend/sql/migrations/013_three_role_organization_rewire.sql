-- ==============================================================================
-- 013_three_role_organization_rewire.sql
-- Simplifies the 6-role RBAC model to strictly 3 roles: owner, manager, member.
-- Removes the viewer role completely. Preserves all users, memberships, and
-- immutable audit_logs history (old role names stay intact in historical JSON).
-- Also adds optimistic concurrency version columns, persisted investigations,
-- and idempotent/verified approval execution tracking.
--
-- ROLLBACK NOTE:
-- To roll back role constraint changes, drop constraints
-- `chk_org_members_three_roles` and `chk_org_invites_three_roles`, re-insert
-- legacy role rows from migration 002, and restore role_permissions from 002/011.
-- Audit logs are never modified by this migration.
-- ==============================================================================

-- 1. Ensure the 3 canonical roles exist
INSERT INTO roles (id, name, description)
VALUES
    ('owner', 'Owner', 'Runs the organization. Full control over governance policy, members, and high-risk approvals.'),
    ('manager', 'Manager', 'Runs delivery and operations. Investigates drift, manages projects and commitments, approves low/medium-risk actions.'),
    ('member', 'Member', 'Executes assigned work. Updates own tasks, adds evidence, views scoped context, proposes commitments.')
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description;

-- 2. Safely map existing organization_members to the 3 roles
UPDATE organization_members
SET role_id = CASE
    WHEN role_id = 'owner' THEN 'owner'
    WHEN role_id IN ('org_admin', 'operations_manager', 'project_manager', 'support_manager') THEN 'manager'
    WHEN role_id IN ('team_member', 'support_agent', 'viewer') THEN 'member'
    ELSE 'member'
END,
updated_at = NOW()
WHERE role_id NOT IN ('owner', 'manager', 'member');

-- 3. Safely map pending/existing organization_invitations to the 3 roles
UPDATE organization_invitations
SET role_id = CASE
    WHEN role_id = 'owner' THEN 'owner'
    WHEN role_id IN ('org_admin', 'operations_manager', 'project_manager', 'support_manager') THEN 'manager'
    WHEN role_id IN ('team_member', 'support_agent', 'viewer') THEN 'member'
    ELSE 'member'
END
WHERE role_id NOT IN ('owner', 'manager', 'member');

-- 4. Update default role values and enforce strict 3-role CHECK constraints
ALTER TABLE organization_members ALTER COLUMN role_id SET DEFAULT 'member';
ALTER TABLE organization_invitations ALTER COLUMN role_id SET DEFAULT 'member';

ALTER TABLE organization_members DROP CONSTRAINT IF EXISTS chk_org_members_three_roles;
ALTER TABLE organization_members
    ADD CONSTRAINT chk_org_members_three_roles CHECK (role_id IN ('owner', 'manager', 'member'));

ALTER TABLE organization_invitations DROP CONSTRAINT IF EXISTS chk_org_invites_three_roles;
ALTER TABLE organization_invitations
    ADD CONSTRAINT chk_org_invites_three_roles CHECK (role_id IN ('owner', 'manager', 'member'));

-- 5. Remove deprecated role definitions (including viewer)
DELETE FROM role_permissions WHERE role_id NOT IN ('owner', 'manager', 'member');
DELETE FROM roles WHERE id NOT IN ('owner', 'manager', 'member');

-- 6. Rebuild clean 3-role permission registry
INSERT INTO permissions (id, name, description, category)
VALUES
    ('organization.read', 'Read Organization', 'View organization overview and profile', 'organization'),
    ('organization.manage', 'Manage Organization', 'Update organization settings and governance policies', 'organization'),
    ('organization.transfer', 'Transfer Ownership', 'Owner-only destructive or ownership-transfer actions', 'organization'),
    ('members.read', 'Read Members', 'View member list and roles', 'members'),
    ('members.invite', 'Invite Members', 'Invite new organization members', 'members'),
    ('members.manage', 'Manage Members', 'Change roles or remove organization members', 'members'),
    ('projects.read', 'Read Projects', 'View projects within scope', 'operations'),
    ('projects.create', 'Create Projects', 'Create new projects', 'operations'),
    ('projects.update', 'Update Projects', 'Edit project details and health', 'operations'),
    ('projects.delete', 'Delete Projects', 'Owner-only project deletion', 'operations'),
    ('tasks.read', 'Read Tasks', 'View tasks within scope', 'operations'),
    ('tasks.create', 'Create Tasks', 'Create tasks in allowed projects', 'operations'),
    ('tasks.update', 'Update Tasks', 'Update task status (own for Member, any for Manager/Owner)', 'operations'),
    ('tasks.assign', 'Assign Tasks', 'Reassign any task across team members', 'operations'),
    ('tickets.read', 'Read Tickets', 'View support tickets', 'support'),
    ('tickets.manage', 'Manage Tickets', 'Manage and resolve support tickets', 'support'),
    ('knowledge.read', 'Read Knowledge', 'Query knowledge base documents', 'knowledge'),
    ('knowledge.manage', 'Manage Knowledge', 'Upload and manage knowledge documents', 'knowledge'),
    ('context.read', 'Read Context', 'View context records and commitments within scope', 'intelligence'),
    ('context.evidence', 'Add Evidence', 'Add evidence records and notes within scope', 'intelligence'),
    ('context.propose', 'Propose Commitments', 'Submit commitments for review (pending_review)', 'intelligence'),
    ('context.manage', 'Manage Context & Commitments', 'Register sources, sync, confirm/edit/reject commitments', 'intelligence'),
    ('drift.read', 'Read Drift Findings', 'View drift findings within scope', 'intelligence'),
    ('drift.manage', 'Manage Drift Findings', 'Run drift scans, acknowledge, and resolve findings', 'intelligence'),
    ('investigations.manage', 'Manage Investigations', 'Start investigations and propose remediations', 'intelligence'),
    ('agents.read', 'Read Agent Activity', 'View agent runs and execution history within scope', 'ai'),
    ('agents.execute', 'Execute Agents', 'Trigger agent runs and approved remediations', 'ai'),
    ('agents.configure', 'Configure Agents', 'Change agent and governance policies', 'ai'),
    ('agents.approve.standard', 'Approve Low/Medium Risk', 'Approve or reject low and medium risk actions', 'ai'),
    ('agents.approve.high', 'Approve High Risk', 'Approve or reject high risk actions (Owner only)', 'ai'),
    ('agents.approve', 'Approve Actions', 'Legacy alias for standard approval checks', 'ai'),
    ('workflows.manage', 'Manage Workflows', 'Manage workflow automation rules', 'automation'),
    ('audit.read', 'Read Audit Log', 'View organization activity and audit logs', 'governance'),
    ('website.manage', 'Manage Website CMS', 'Manage marketing blog, pricing, and content studio (Owner only)', 'website')
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    category = EXCLUDED.category;

DELETE FROM role_permissions;

-- Owner: all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT 'owner', id FROM permissions
ON CONFLICT DO NOTHING;

-- Manager: delivery, operations, context, drift, investigations, standard approvals, audit
INSERT INTO role_permissions (role_id, permission_id)
VALUES
    ('manager', 'organization.read'),
    ('manager', 'members.read'),
    ('manager', 'projects.read'),
    ('manager', 'projects.create'),
    ('manager', 'projects.update'),
    ('manager', 'tasks.read'),
    ('manager', 'tasks.create'),
    ('manager', 'tasks.update'),
    ('manager', 'tasks.assign'),
    ('manager', 'tickets.read'),
    ('manager', 'tickets.manage'),
    ('manager', 'knowledge.read'),
    ('manager', 'knowledge.manage'),
    ('manager', 'context.read'),
    ('manager', 'context.evidence'),
    ('manager', 'context.propose'),
    ('manager', 'context.manage'),
    ('manager', 'drift.read'),
    ('manager', 'drift.manage'),
    ('manager', 'investigations.manage'),
    ('manager', 'agents.read'),
    ('manager', 'agents.execute'),
    ('manager', 'agents.approve.standard'),
    ('manager', 'agents.approve'),
    ('manager', 'workflows.manage'),
    ('manager', 'audit.read')
ON CONFLICT DO NOTHING;

-- Member: own work, assigned projects, scoped context, add evidence, propose commitments, own activity
INSERT INTO role_permissions (role_id, permission_id)
VALUES
    ('member', 'organization.read'),
    ('member', 'members.read'),
    ('member', 'projects.read'),
    ('member', 'tasks.read'),
    ('member', 'tasks.create'),
    ('member', 'tasks.update'),
    ('member', 'tickets.read'),
    ('member', 'knowledge.read'),
    ('member', 'context.read'),
    ('member', 'context.evidence'),
    ('member', 'context.propose'),
    ('member', 'drift.read'),
    ('member', 'agents.read'),
    ('member', 'audit.read')
ON CONFLICT DO NOTHING;

-- 7. Optimistic concurrency version columns for safe concurrent edits
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
ALTER TABLE drift_findings ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

-- 8. Persisted Investigations Table (real evidence-backed investigation reports)
CREATE TABLE IF NOT EXISTS investigations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    finding_id UUID REFERENCES drift_findings(id) ON DELETE SET NULL,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    title VARCHAR(300) NOT NULL,
    summary TEXT NOT NULL,
    analysis_mode VARCHAR(40) NOT NULL DEFAULT 'rules_based', -- 'rules_based' | 'llm_summarized'
    status VARCHAR(40) NOT NULL DEFAULT 'open', -- 'open' | 'completed' | 'closed'
    evidence_bundle JSONB NOT NULL DEFAULT '{}'::jsonb,
    linked_records JSONB NOT NULL DEFAULT '[]'::jsonb,
    suggested_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
    autonomous_execution_allowed BOOLEAN NOT NULL DEFAULT false,
    started_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_investigations_org ON investigations(organization_id);
CREATE INDEX IF NOT EXISTS idx_investigations_finding ON investigations(finding_id);
CREATE INDEX IF NOT EXISTS idx_investigations_project ON investigations(project_id);
CREATE INDEX IF NOT EXISTS idx_investigations_created ON investigations(created_at DESC);

-- 9. Extend agent_approvals for idempotent execution & post-execution verification
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255);
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS execution_status VARCHAR(40) NOT NULL DEFAULT 'pending';
    -- 'pending' | 'approved' | 'rejected' | 'executing' | 'verified' | 'failed_verification' | 'failed'
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS verification_result JSONB;
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS executed_by UUID REFERENCES admin_users(id) ON DELETE SET NULL;
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS executed_at TIMESTAMPTZ;
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS finding_id UUID REFERENCES drift_findings(id) ON DELETE SET NULL;
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS investigation_id UUID REFERENCES investigations(id) ON DELETE SET NULL;
ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS expected_after JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_approvals_idempotency
    ON agent_approvals(organization_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 10. Audit log enrichment (before/after/result metadata already fits JSONB; index resource lookups)
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_logs(resource_type, resource_id);

INSERT INTO schema_migrations (name)
VALUES ('013_three_role_organization_rewire')
ON CONFLICT (name) DO NOTHING;
