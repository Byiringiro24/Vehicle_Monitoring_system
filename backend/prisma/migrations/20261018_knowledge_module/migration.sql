-- CreateTable: knowledge_batches
CREATE TABLE IF NOT EXISTS "knowledge_batches" (
  "id"        TEXT NOT NULL,
  "source"    TEXT NOT NULL,
  "license"   TEXT NOT NULL,
  "active"    BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "knowledge_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable: knowledge_terms
CREATE TABLE IF NOT EXISTS "knowledge_terms" (
  "id"         TEXT NOT NULL,
  "batchId"    TEXT NOT NULL,
  "language"   TEXT NOT NULL,
  "word"       TEXT NOT NULL,
  "normalized" TEXT NOT NULL,
  "concept"    TEXT,
  "definition" TEXT,
  "verified"   BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "knowledge_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable: knowledge_passages
CREATE TABLE IF NOT EXISTS "knowledge_passages" (
  "id"             TEXT NOT NULL,
  "batchId"        TEXT NOT NULL,
  "organizationId" TEXT,
  "language"       TEXT NOT NULL,
  "title"          TEXT NOT NULL,
  "content"        TEXT NOT NULL,
  "search"         TEXT NOT NULL,
  CONSTRAINT "knowledge_passages_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "knowledge_terms" ADD CONSTRAINT "knowledge_terms_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "knowledge_batches"("id") ON DELETE CASCADE;

ALTER TABLE "knowledge_passages" ADD CONSTRAINT "knowledge_passages_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "knowledge_batches"("id") ON DELETE CASCADE;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "knowledge_terms_normalized_idx" ON "knowledge_terms"("normalized");
CREATE INDEX IF NOT EXISTS "knowledge_terms_batchId_idx" ON "knowledge_terms"("batchId");
CREATE INDEX IF NOT EXISTS "knowledge_passages_organizationId_idx" ON "knowledge_passages"("organizationId");
CREATE INDEX IF NOT EXISTS "knowledge_passages_batchId_idx" ON "knowledge_passages"("batchId");
