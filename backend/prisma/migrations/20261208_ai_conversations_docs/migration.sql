-- AI Conversation History (7-day rolling)
CREATE TABLE IF NOT EXISTS "ai_conversations" (
  "id"             TEXT NOT NULL,
  "userId"         TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "title"          TEXT NOT NULL DEFAULT 'New conversation',
  "language"       TEXT NOT NULL DEFAULT 'en',
  "status"         TEXT NOT NULL DEFAULT 'ACTIVE',
  "messageCount"   INTEGER NOT NULL DEFAULT 0,
  "hasDocuments"   BOOLEAN NOT NULL DEFAULT false,
  "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt"      TIMESTAMP(3) NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ai_conversations_userId_lastActivityAt_idx" ON "ai_conversations"("userId", "lastActivityAt" DESC);
CREATE INDEX IF NOT EXISTS "ai_conversations_organizationId_status_idx" ON "ai_conversations"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "ai_conversations_expiresAt_idx" ON "ai_conversations"("expiresAt");

-- AI Messages
CREATE TABLE IF NOT EXISTS "ai_messages" (
  "id"             TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "role"           TEXT NOT NULL,
  "content"        TEXT NOT NULL,
  "intent"         TEXT,
  "language"       TEXT,
  "metadata"       JSONB,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ai_conversations"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "ai_messages_conversationId_createdAt_idx" ON "ai_messages"("conversationId", "createdAt");

-- AI Generated Documents (persistent library)
CREATE TABLE IF NOT EXISTS "ai_generated_documents" (
  "id"               TEXT NOT NULL,
  "userId"           TEXT NOT NULL,
  "organizationId"   TEXT NOT NULL,
  "conversationId"   TEXT,
  "title"            TEXT NOT NULL,
  "originalFilename" TEXT NOT NULL,
  "format"           TEXT NOT NULL,
  "mimeType"         TEXT NOT NULL,
  "fileSize"         INTEGER NOT NULL DEFAULT 0,
  "language"         TEXT NOT NULL DEFAULT 'en',
  "category"         TEXT NOT NULL,
  "status"           TEXT NOT NULL DEFAULT 'READY',
  "storagePath"      TEXT NOT NULL,
  "storageKey"       TEXT,
  "templateVersion"  TEXT,
  "generationPrompt" TEXT,
  "metadata"         JSONB,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ai_generated_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_generated_documents_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ai_conversations"("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "ai_generated_documents_userId_createdAt_idx" ON "ai_generated_documents"("userId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "ai_generated_documents_organizationId_category_idx" ON "ai_generated_documents"("organizationId", "category");
CREATE INDEX IF NOT EXISTS "ai_generated_documents_conversationId_idx" ON "ai_generated_documents"("conversationId");
