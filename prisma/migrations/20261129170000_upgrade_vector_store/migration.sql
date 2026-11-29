-- Phase 1: Upgrade vector_store for deterministic upserts, incremental hashing, metadata, and HNSW search
ALTER TABLE "vector_store"
  ADD COLUMN IF NOT EXISTS "metadata" JSONB,
  ADD COLUMN IF NOT EXISTS "contentHash" TEXT NOT NULL DEFAULT '';

ALTER TABLE "vector_store"
  ALTER COLUMN "embeddingModel" SET DEFAULT 'gemini-embedding-001';

CREATE UNIQUE INDEX IF NOT EXISTS "vector_store_sourceType_sourceRecordId_key"
  ON "vector_store"("sourceType", "sourceRecordId");

CREATE INDEX IF NOT EXISTS "vector_store_embedding_hnsw_idx"
  ON "vector_store" USING hnsw ("embedding" vector_cosine_ops);
