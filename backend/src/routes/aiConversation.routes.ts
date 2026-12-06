/**
 * ARTIC VMS — AI Conversation History & Document Library Routes
 *
 * GET  /api/v1/ai/conversations                    — list 7-day history
 * GET  /api/v1/ai/conversations/:id/messages       — get messages
 * DELETE /api/v1/ai/conversations/:id              — archive conversation
 * PATCH /api/v1/ai/conversations/:id/title         — rename
 *
 * GET  /api/v1/ai/documents                        — list generated documents
 * GET  /api/v1/ai/documents/:id/download           — download a file (auth check)
 * DELETE /api/v1/ai/documents/:id                  — archive document
 */
import { Router, Request, Response } from 'express';
import { authenticate, denyIfSuperAdmin } from '../middleware/auth';
import {
  listConversations, getConversationMessages,
  deleteConversation, renameConversation,
  listGeneratedDocuments, getDocumentForDownload,
} from '../services/aiConversation.service';
import { prisma } from '../config/database';

const router = Router();
router.use(authenticate as any, denyIfSuperAdmin as any);

// ── Conversations ─────────────────────────────────────────────────────────────

router.get('/conversations', async (req: any, res) => {
  try {
    const list = await listConversations(req.user.userId, req.user.organizationId);
    res.json(list);
  } catch { res.json([]); }
});

router.get('/conversations/:id/messages', async (req: any, res) => {
  try {
    const conv = await getConversationMessages(req.params.id, req.user.userId, req.user.organizationId);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    res.json(conv);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.delete('/conversations/:id', async (req: any, res) => {
  try {
    await deleteConversation(req.params.id, req.user.userId);
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.patch('/conversations/:id/title', async (req: any, res) => {
  try {
    const { title } = req.body;
    if (!title || typeof title !== 'string') return res.status(400).json({ error: 'title required' });
    await renameConversation(req.params.id, req.user.userId, title);
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// ── Generated Documents ───────────────────────────────────────────────────────

router.get('/documents', async (req: any, res) => {
  try {
    const docs = await listGeneratedDocuments(req.user.userId, req.user.organizationId);
    res.json(docs);
  } catch { res.json([]); }
});

router.get('/documents/:id/download', async (req: any, res) => {
  try {
    const result = await getDocumentForDownload(req.params.id, req.user.userId, req.user.organizationId);
    if (!result) return res.status(404).json({ error: 'Document not found or no longer available' });

    res.setHeader('Content-Type', result.doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.doc.originalFilename}"`);
    res.setHeader('Content-Length', result.doc.fileSize);
    res.sendFile(result.fullPath);
  } catch (err: any) { res.status(500).json({ error: 'Download failed' }); }
});

router.delete('/documents/:id', async (req: any, res) => {
  try {
    await (prisma.aiGeneratedDocument as any).updateMany({
      where: { id: req.params.id, userId: req.user.userId, organizationId: req.user.organizationId },
      data: { status: 'ARCHIVED', updatedAt: new Date() },
    });
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
