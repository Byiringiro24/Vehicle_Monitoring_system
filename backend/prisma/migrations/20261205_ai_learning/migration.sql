-- AI Learning System tables
CREATE TABLE IF NOT EXISTS "ai_feedback" (
  "id"             TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "organizationId" TEXT NOT NULL,
  "userId"         TEXT NOT NULL,
  "conversationId" TEXT,
  "question"       TEXT NOT NULL,
  "answer"         TEXT NOT NULL,
  "rating"         TEXT NOT NULL,
  "reason"         TEXT,
  "intent"         TEXT,
  "language"       TEXT,
  "route"          TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_feedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ai_feedback_org_created_idx" ON "ai_feedback"("organizationId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "ai_feedback_rating_idx"       ON "ai_feedback"("rating");

CREATE TABLE IF NOT EXISTS "ai_learning_events" (
  "id"                     TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "organizationId"         TEXT,
  "eventType"              TEXT NOT NULL,
  "question"               TEXT,
  "intent"                 TEXT,
  "language"               TEXT,
  "failureReason"          TEXT,
  "proposedImprovement"    TEXT,
  "status"                 TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedBy"             TEXT,
  "reviewNote"             TEXT,
  "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_learning_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ai_learning_events_type_status_idx" ON "ai_learning_events"("eventType", "status");
CREATE INDEX IF NOT EXISTS "ai_learning_events_created_idx"      ON "ai_learning_events"("createdAt" DESC);

CREATE TABLE IF NOT EXISTS "ai_knowledge_items" (
  "id"             TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "organizationId" TEXT NOT NULL,
  "category"       TEXT NOT NULL,
  "title"          TEXT NOT NULL,
  "content"        TEXT NOT NULL,
  "source"         TEXT,
  "status"         TEXT NOT NULL DEFAULT 'PENDING',
  "approvedBy"     TEXT,
  "language"       TEXT NOT NULL DEFAULT 'en',
  "version"        INTEGER NOT NULL DEFAULT 1,
  "expiresAt"      TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_knowledge_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ai_knowledge_items_org_cat_status_idx" ON "ai_knowledge_items"("organizationId", "category", "status");
