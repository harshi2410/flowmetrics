-- ==============================================================================
-- 016_account_deactivation_and_owner_replacement.sql
-- Adds non-destructive account deactivation columns on admin_users so legacy
-- seeded Owner accounts can be permanently revoked without breaking foreign keys,
-- task comments, project assignments, or historical audit logs.
-- Also records replaced_owner_email on system_bootstrap_state for auditability.
-- ==============================================================================

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS disabled_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_admin_users_active
  ON admin_users(id)
  WHERE is_active = true;

ALTER TABLE system_bootstrap_state
  ADD COLUMN IF NOT EXISTS replaced_owner_email VARCHAR(255);

INSERT INTO schema_migrations (name)
VALUES ('016_account_deactivation_and_owner_replacement')
ON CONFLICT (name) DO NOTHING;
