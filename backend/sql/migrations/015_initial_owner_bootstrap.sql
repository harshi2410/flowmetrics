-- ==============================================================================
-- 015_initial_owner_bootstrap.sql
-- Tracks one-time initial Owner & organization bootstrap state using a singleton
-- row guard (id = true). Preserves all existing users, organizations, roles,
-- memberships, invitations, and audit history.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS system_bootstrap_state (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    owner_user_id UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    claimed_email VARCHAR(255) NOT NULL,
    method VARCHAR(50) NOT NULL DEFAULT 'google_oauth_bootstrap'
);

INSERT INTO schema_migrations (name)
VALUES ('015_initial_owner_bootstrap')
ON CONFLICT (name) DO NOTHING;
