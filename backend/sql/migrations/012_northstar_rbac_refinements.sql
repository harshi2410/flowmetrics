-- ==============================================================================
-- 012_northstar_rbac_refinements.sql
-- Tightens owner-only destructive boundaries and ensures consistent read access
-- for team_member and viewer roles across Context, Drift, and Agent Runs.
-- ==============================================================================

INSERT INTO permissions (id, name, description, category)
VALUES
    ('organization.transfer', 'Transfer Organization Ownership', 'Transfer or delete the organization (Owner only)', 'organization'),
    ('projects.delete', 'Delete Projects', 'Permanently delete or archive projects (Owner only)', 'operations')
ON CONFLICT (id) DO NOTHING;

-- Owner holds all permissions including ownership transfer & project deletion
INSERT INTO role_permissions (role_id, permission_id)
SELECT 'owner', id FROM permissions
WHERE id IN ('organization.transfer', 'projects.delete')
ON CONFLICT DO NOTHING;

-- Ensure org_admin explicitly does NOT receive owner-only permissions
DELETE FROM role_permissions
WHERE role_id = 'org_admin'
  AND permission_id IN ('organization.transfer', 'projects.delete');

-- Consistent read-only visibility for agents runs/findings/context across team_member & viewer
INSERT INTO role_permissions (role_id, permission_id)
VALUES
    ('team_member', 'agents.read'),
    ('viewer', 'agents.read')
ON CONFLICT DO NOTHING;

-- Ensure viewer holds zero write/manage/execute/approve permissions
DELETE FROM role_permissions
WHERE role_id = 'viewer'
  AND permission_id IN (
    'organization.manage', 'organization.transfer',
    'members.invite', 'members.manage',
    'projects.create', 'projects.update', 'projects.delete',
    'tasks.create', 'tasks.assign', 'tasks.update',
    'tickets.manage', 'knowledge.manage',
    'context.manage', 'drift.manage',
    'agents.configure', 'agents.execute', 'agents.approve',
    'workflows.manage', 'billing.manage'
  );

-- Support managers & support agents read context/drift where relevant
INSERT INTO role_permissions (role_id, permission_id)
VALUES
    ('support_manager', 'context.read'),
    ('support_manager', 'drift.read'),
    ('support_agent', 'context.read'),
    ('support_agent', 'drift.read')
ON CONFLICT DO NOTHING;

INSERT INTO schema_migrations (name)
VALUES ('012_northstar_rbac_refinements')
ON CONFLICT (name) DO NOTHING;
