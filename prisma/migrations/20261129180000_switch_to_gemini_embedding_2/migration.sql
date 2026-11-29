-- Align default embeddingModel with gemini-embedding-2
ALTER TABLE "vector_store"
  ALTER COLUMN "embeddingModel" SET DEFAULT 'gemini-embedding-2';
