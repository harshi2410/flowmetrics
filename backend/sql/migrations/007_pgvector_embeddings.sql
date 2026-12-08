-- ==============================================================================
-- 007_pgvector_embeddings.sql
-- Optional pgvector extension + 1536-dim OpenAI text-embedding-3-small vector column
-- Safe on databases with or without pgvector installed.
-- ==============================================================================

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'pgvector extension unavailable; continuing with JSONB embedding fallback.';
END $$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') THEN
        ALTER TABLE knowledge_chunks
            ADD COLUMN IF NOT EXISTS embedding_vec vector(1536);

        CREATE INDEX IF NOT EXISTS idx_kchunks_embedding_vec
            ON knowledge_chunks
            USING hnsw (embedding_vec vector_cosine_ops);
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'Could not create pgvector column/index; continuing with JSONB fallback.';
END $$;

INSERT INTO schema_migrations (name)
VALUES ('007_pgvector_embeddings')
ON CONFLICT (name) DO NOTHING;
