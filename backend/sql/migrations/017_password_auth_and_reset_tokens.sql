-- ==============================================================================
-- 017_password_auth_and_reset_tokens.sql
-- Adds password_set_at on admin_users (distinguishing real user-set passwords
-- from Google-only accounts whose random placeholder hash is unusable) and
-- creates password_reset_tokens storing ONLY SHA-256 hashes of single-use,
-- expiring reset tokens. Preserves all existing users, identities, orgs, and data.
-- ==============================================================================

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS password_set_at TIMESTAMPTZ;

-- Backfill password_set_at only for existing bcrypt hashes (never Google-only accounts)
UPDATE admin_users
SET password_set_at = created_at
WHERE password_set_at IS NULL
  AND (password_hash LIKE '$2a$%' OR password_hash LIKE '$2b$%');

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
  ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at
  ON password_reset_tokens(expires_at)
  WHERE used_at IS NULL;

INSERT INTO schema_migrations (name)
VALUES ('017_password_auth_and_reset_tokens')
ON CONFLICT (name) DO NOTHING;
