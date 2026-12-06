/**
 * ARTIC VMS — AI Conversation History Service
 *
 * Persists conversations and messages to PostgreSQL.
 * 7-day rolling retention: expiresAt = lastActivityAt + 7 days
 * Generated documents are retained independently (no auto-delete).
 */
import { prisma } from '../config/database';
import path from 'path';
import fs from 'fs';

const EXPIRY_DAYS = 7;

function expiresAt(from = new Date()): Date {
  const d = new Date(from);
  d.setDate(d.getDate() + EXPIRY_DAYS);
  return d;
}

// ── Conversations ─────────────────────────────────────────────────────────────

export async function getOrCreateConversation(
  userId: string, orgId: string,
  conversationId?: string, language = 'en'
): Promise<string> {
  if (conversationId) {
    // Try to find and refresh expiry
    const conv = await (prisma.aiConversation as any).findFirst({
      where: { id: conversationId, userId, organizationId: orgId, status: 'ACTIVE' },
    });
    if (conv) {
      await (prisma.aiConversation as any).update({
        where: { id: conversationId },
        data: { lastActivityAt: new Date(), expiresAt: expiresAt() },
      });
      return conversationId;
    }
  }
  // Create new
  const conv = await (prisma.aiConversation as any).create({
    data: {
      userId, organizationId: orgId, language,
      lastActivityAt: new Date(),
      expiresAt: expiresAt(),
      updatedAt: new Date(),
    },
  });
  return conv.id;
}

export async function saveMessage(
  conversationId: string,
  role: 'user' | 'assistant' | 'system',
  content: string,
  meta?: { intent?: string; language?: string; metadata?: any }
): Promise<void> {
  await (prisma.aiMessage as any).create({
    data: { conversationId, role, content, ...meta },
  });
  // Update conversation activity + count
  await (prisma.aiConversation as any).update({
    where: { id: conversationId },
    data: {
      lastActivityAt: new Date(),
      expiresAt: expiresAt(),
      messageCount: { increment: 1 },
      updatedAt: new Date(),
    },
  });
}

export async function updateConversationTitle(conversationId: string, title: string): Promise<void> {
  await (prisma.aiConversation as any).update({
    where: { id: conversationId },
    data: { title, updatedAt: new Date() },
  });
}

/** Auto-generate a title from first user message */
export function autoTitle(firstMessage: string): string {
  const clean = firstMessage.replace(/[^\w\s\u00C0-\u017E\u0400-\u04FF\u0600-\u06FF]/g, ' ').trim();
  const words = clean.split(/\s+/).slice(0, 6);
  const title = words.join(' ');
  return title.length > 3 ? title.charAt(0).toUpperCase() + title.slice(1) : 'New conversation';
}

export async function listConversations(userId: string, orgId: string, limit = 50) {
  return (prisma.aiConversation as any).findMany({
    where: {
      userId, organizationId: orgId,
      status: 'ACTIVE',
      expiresAt: { gt: new Date() },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: limit,
    select: {
      id: true, title: true, language: true, messageCount: true,
      hasDocuments: true, lastActivityAt: true, expiresAt: true, createdAt: true,
    },
  });
}

export async function getConversationMessages(
  conversationId: string, userId: string, orgId: string
) {
  const conv = await (prisma.aiConversation as any).findFirst({
    where: { id: conversationId, userId, organizationId: orgId },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
        select: { id: true, role: true, content: true, intent: true, language: true, createdAt: true },
      },
    },
  });
  return conv;
}

export async function deleteConversation(conversationId: string, userId: string): Promise<void> {
  await (prisma.aiConversation as any).updateMany({
    where: { id: conversationId, userId },
    data: { status: 'ARCHIVED', updatedAt: new Date() },
  });
}

export async function renameConversation(
  conversationId: string, userId: string, title: string
): Promise<void> {
  await (prisma.aiConversation as any).updateMany({
    where: { id: conversationId, userId },
    data: { title: title.slice(0, 100), updatedAt: new Date() },
  });
}

// ── Generated Documents ───────────────────────────────────────────────────────

export async function saveGeneratedDocument(opts: {
  userId: string;
  orgId: string;
  conversationId?: string;
  title: string;
  filename: string;
  format: string;
  mimeType: string;
  fileBuffer: Buffer;
  language?: string;
  category: string;
  generationPrompt?: string;
}): Promise<{ id: string; storagePath: string; downloadUrl: string }> {
  // Save to uploads/ai-docs/
  const dir = path.join(process.cwd(), 'uploads', 'ai-docs', opts.orgId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const filename = `${id}-${opts.filename}`;
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, opts.fileBuffer);

  const storagePath = `uploads/ai-docs/${opts.orgId}/${filename}`;

  const doc = await (prisma.aiGeneratedDocument as any).create({
    data: {
      userId:          opts.userId,
      organizationId:  opts.orgId,
      conversationId:  opts.conversationId ?? null,
      title:           opts.title,
      originalFilename:opts.filename,
      format:          opts.format,
      mimeType:        opts.mimeType,
      fileSize:        opts.fileBuffer.length,
      language:        opts.language ?? 'en',
      category:        opts.category,
      status:          'READY',
      storagePath,
      generationPrompt: opts.generationPrompt,
      updatedAt: new Date(),
    },
  });

  // Mark conversation as having documents
  if (opts.conversationId) {
    await (prisma.aiConversation as any).updateMany({
      where: { id: opts.conversationId },
      data: { hasDocuments: true, updatedAt: new Date() },
    });
  }

  return { id: doc.id, storagePath, downloadUrl: `/api/v1/ai/documents/${doc.id}/download` };
}

export async function listGeneratedDocuments(userId: string, orgId: string, limit = 100) {
  return (prisma.aiGeneratedDocument as any).findMany({
    where: { userId, organizationId: orgId, status: { not: 'ARCHIVED' } },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true, title: true, originalFilename: true, format: true,
      mimeType: true, fileSize: true, language: true, category: true,
      status: true, generationPrompt: true, conversationId: true, createdAt: true,
    },
  });
}

export async function getDocumentForDownload(docId: string, userId: string, orgId: string) {
  const doc = await (prisma.aiGeneratedDocument as any).findFirst({
    where: { id: docId, userId, organizationId: orgId, status: { not: 'ARCHIVED' } },
  });
  if (!doc) return null;
  const fullPath = path.join(process.cwd(), doc.storagePath);
  if (!fs.existsSync(fullPath)) return null;
  return { doc, fullPath };
}

/** Cleanup expired conversations (run daily) */
export async function cleanupExpiredConversations(): Promise<number> {
  const result = await (prisma.aiConversation as any).updateMany({
    where: { expiresAt: { lt: new Date() }, status: 'ACTIVE' },
    data: { status: 'EXPIRED' },
  });
  return result.count;
}
