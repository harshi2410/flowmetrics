-- ==============================================================================
-- 014_oauth_identities.sql
-- Provider-linked external identities (Google OAuth 2.0) mapped to existing
-- PostgreSQL admin_users. Reuses existing admin_users, sessions, organizations,
-- and organization_members tables. Never stores raw OAuth access/refresh tokens.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS user_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    provider VARCHAR(40) NOT NULL, -- 'google'
    provider_user_id VARCHAR(255) NOT NULL, -- stable provider subject ('sub')
    email VARCHAR(255) NOT NULL,
    email_verified BOOLEAN NOT NULL DEFAULT false,
    profile JSONB NOT NULL DEFAULT '{}'::jsonb, -- non-secret display metadata only
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_identities_provider_sub UNIQUE (provider, provider_user_id),
    CONSTRAINT uq_user_identities_user_provider UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_user_identities_user_id ON user_identities(user_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_email ON user_identities(email);
CREATE INDEX IF NOT EXISTS idx_user_identities_provider ON user_identities(provider);

INSERT INTO schema_migrations (name)
VALUES ('014_oauth_identities')
ON CONFLICT (name) DO NOTHING;
