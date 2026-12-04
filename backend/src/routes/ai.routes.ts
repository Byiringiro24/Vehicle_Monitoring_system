/**
 * ARTIC AI routes — local Ollama first, Anthropic fallback.
 * No external API key required when Ollama is running.
 *
 * GET  /api/v1/ai/status           — Ollama availability
 * POST /api/v1/ai/chat             — natural-language command / query
 * POST /api/v1/ai/execute          — execute a confirmed AI action
 * POST /api/v1/ai/document/review  — upload a document for AI analysis
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import { authenticate } from '../middleware/auth';
import { isLocalAiAvailable } from '../services/aiProvider.service';
import { processAiCommand, executeConfirmedAction } from '../services/aritcAi.service';
import feedbackRouter from './aiFeedback.routes';

const router = Router();

// Multer: in-memory storage for document review (max 10 MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'text/plain', 'text/csv',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword'];
    cb(null, allowed.includes(file.mimetype));
  },
});

// ─── Helper ─────────────────────────────────────────────────────────────────

function extractTextFromBuffer(buffer: Buffer, mimetype: string): string {
  if (mimetype === 'text/plain' || mimetype === 'text/csv') {
    return buffer.toString('utf8').slice(0, 15000);
  }
  // For PDF / DOCX we do a best-effort raw text extraction
  // (keeps the dependency list clean — a proper parser can be added later)
  const raw = buffer.toString('utf8', 0, Math.min(buffer.length, 100000));
  // Strip binary noise, keep printable ASCII + common Latin chars
  return raw.replace(/[^\x20-\x7E\n\r\t]/g, ' ')
            .replace(/\s{3,}/g, '  ')
            .slice(0, 15000);
}

// ─── Routes ──────────────────────────────────────────────────────────────────

/**
 * GET /api/v1/ai/status
 * Public endpoint — tells the UI whether Ollama is available.
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const local = await isLocalAiAvailable();
    const anthropicConfigured = !!process.env.ANTHROPIC_API_KEY;
    // Built-in rule engine is ALWAYS available — so available is always true
    res.json({
      available: true,
      local,
      cloud: anthropicConfigured,
      model: local ? (process.env.OLLAMA_MODEL || 'llama3.2:3b') : null,
      engine: local ? 'ollama' : anthropicConfigured ? 'anthropic' : 'built-in',
      message: local
        ? `ARTIC AI ready — Ollama (${process.env.OLLAMA_MODEL || 'llama3.2:3b'})`
        : anthropicConfigured
          ? 'ARTIC AI ready — Cloud (Anthropic)'
          : 'ARTIC AI ready — Built-in engine',
    });
  } catch (err) {
    // Even on error, built-in is always available
    res.json({ available: true, local: false, cloud: false, engine: 'built-in', message: 'ARTIC AI ready — Built-in engine' });
  }
});

/**
 * POST /api/v1/ai/chat
 * Body: { prompt: string; language?: string }
 * Returns: { answer, action?, requiresConfirmation }
 * Always returns 200 — a friendly message when AI is unavailable, never technical errors.
 */
router.post('/chat', authenticate, async (req: Request, res: Response) => {
  try {
    const { prompt, language } = req.body as { prompt?: string; language?: string };
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 1) {
      return res.status(400).json({ error: 'prompt is required' });
    }
    if (prompt.trim().length > 2000) {
      return res.status(400).json({ error: 'prompt exceeds 2000 characters' });
    }

    // Read AI mode from header (sent by widget), default to 'simple'
    const rawMode = (req.headers['x-ai-mode'] as string || 'simple').toLowerCase();
    const aiMode = (['simple','medium','high'].includes(rawMode) ? rawMode : 'simple') as 'simple' | 'medium' | 'high';

    const result = await processAiCommand(prompt.trim(), (req as any).user, language, aiMode);
    return res.json(result);
  } catch (err: any) {
    console.error('[AI /chat]', err?.message);
    // Return a friendly message — the frontend should not see raw errors
    return res.json({
      answer: 'ARTIC AI is temporarily unavailable. Please try again in a moment.',
      intent: 'ERROR',
      requiresConfirmation: false,
    });
  }
});

/**
 * POST /api/v1/ai/execute
 * Body: { action: AiAction }
 * Executes a confirmed action returned by /chat.
 */
router.post('/execute', authenticate, async (req: Request, res: Response) => {
  try {
    const { action } = req.body as { action?: any };
    if (!action || typeof action !== 'object' || !action.type) {
      return res.status(400).json({ error: 'action object with type is required' });
    }

    const result = await executeConfirmedAction(action, (req as any).user);
    return res.json(result);
  } catch (err: any) {
    console.error('[AI /execute]', err?.message);
    return res.status(500).json({ error: 'Action execution failed', detail: err?.message });
  }
});

/**
 * POST /api/v1/ai/document/review
 * Multipart: file (PDF / TXT / CSV / DOCX) + optional language field
 * Returns: { summary, records, language }
 */
router.post('/document/review', authenticate, upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. Send a PDF, TXT, CSV, or DOCX.' });
    }

    const language = (req.body as any).language as string | undefined;
    const rawText = extractTextFromBuffer(req.file.buffer, req.file.mimetype);

    if (!rawText.trim()) {
      return res.status(422).json({ error: 'Could not extract text from the uploaded file.' });
    }

    // Build a document review prompt and use the AI pipeline
    const prompt = `Review this document and extract key information:\n\n${rawText}`;
    const result = await processAiCommand(prompt, (req as any).user, language);

    return res.json({
      summary: result.answer,
      records: (result as any).records ?? [],
      language: (result as any).language ?? 'en',
    });
  } catch (err: any) {
    console.error('[AI /document/review]', err?.message);
    return res.json({
      summary: 'ARTIC AI is temporarily unavailable. Please try again in a moment.',
      records: [],
    });
  }
});

// Mount feedback and knowledge sub-router
router.use('/', feedbackRouter);

export default router;
