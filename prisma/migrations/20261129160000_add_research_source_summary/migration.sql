-- Add concise factual study summary column to research_sources for Pillar 5 / RAG STUDY vectors
ALTER TABLE "research_sources" ADD COLUMN IF NOT EXISTS "summary" TEXT;
