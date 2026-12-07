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
import conversationRouter from './aiConversation.routes';
import {
  getOrCreateConversation, saveMessage, autoTitle, updateConversationTitle,
  saveGeneratedDocument,
} from '../services/aiConversation.service';
import {
  generateDailyCollectionExcel, generateVehicleProfitabilityExcel,
  generateAmasezeranoDocx, generateInvestorAgreementDocx,
  generateIncomeStatementExcel,
} from '../services/reportExport.service';
import { webSearch, shouldWebSearch, formatSearchResult, getSearchCacheStats } from '../services/webSearch.service';
import { listLearnedFacts, deleteLearnedFact, saveLearnedFact } from '../services/aiLearning.service';
import { prisma } from '../config/database';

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
    const { prompt, language, conversationId: reqConvId } = req.body as { prompt?: string; language?: string; conversationId?: string };
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 1) {
      return res.status(400).json({ error: 'prompt is required' });
    }
    if (prompt.trim().length > 2000) {
      return res.status(400).json({ error: 'prompt exceeds 2000 characters' });
    }

    const rawMode = (req.headers['x-ai-mode'] as string || 'simple').toLowerCase();
    const aiMode = (['simple','medium','high'].includes(rawMode) ? rawMode : 'simple') as 'simple' | 'medium' | 'high';
    const user = (req as any).user;

    // Persist conversation
    let convId: string | undefined;
    try {
      convId = await getOrCreateConversation(user.userId, user.organizationId, reqConvId, language ?? 'en');
      // Auto-title on first message
      if (!reqConvId) await updateConversationTitle(convId, autoTitle(prompt.trim()));
      await saveMessage(convId, 'user', prompt.trim(), { language });
    } catch { /* non-fatal — chat still works without persistence */ }

    const result = await processAiCommand(prompt.trim(), user, language, aiMode);

    // Persist assistant response
    if (convId) {
      try {
        await saveMessage(convId, 'assistant', result.answer, { intent: result.intent });
      } catch {}
    }

    return res.json({ ...result, conversationId: convId });
  } catch (err: any) {
    console.error('[AI /chat]', err?.message);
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

// Mount feedback, knowledge and conversation sub-routers
router.use('/', feedbackRouter);
router.use('/', conversationRouter);

// ─── Web Search endpoint ───────────────────────────────────────────────────────
/**
 * POST /api/v1/ai/search
 * Body: { query: string }
 * Performs a web search and returns structured results.
 * This is called by the AI pipeline automatically, but also exposed for direct use.
 */
router.post('/search', authenticate, async (req: any, res: Response) => {
  try {
    const { query } = req.body as { query?: string };
    if (!query || query.trim().length < 2) {
      return res.status(400).json({ error: 'query is required' });
    }
    if (query.length > 300) {
      return res.status(400).json({ error: 'query too long (max 300 chars)' });
    }
    const result = await webSearch(query.trim(), req.user.organizationId);
    if (!result) {
      return res.json({ found: false, answer: null, source: null });
    }
    return res.json({ found: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: 'Search failed', detail: err?.message });
  }
});

/**
 * GET /api/v1/ai/search/status
 * Returns web search capability status.
 */
router.get('/search/status', authenticate, async (_req: Request, res: Response) => {
  const stats = getSearchCacheStats();
  res.json({
    duckduckgo:  true,     // always available, no key required
    wikipedia:   true,     // always available, no key required
    serper:      !!process.env.SERPER_API_KEY,  // only if key configured
    google:      !!process.env.SERPER_API_KEY,  // alias
    cacheSize:   stats.size,
    rateLimitSlots: stats.rateLimitEntries,
  });
});

// ─── Learned Facts (User-Taught Knowledge) ────────────────────────────────────
/**
 * GET /api/v1/ai/facts
 * List all facts learned by the AI for this organisation.
 */
router.get('/facts', authenticate, async (req: any, res: Response) => {
  try {
    const facts = await listLearnedFacts(req.user.organizationId);
    res.json(facts);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load facts' });
  }
});

/**
 * POST /api/v1/ai/facts
 * Manually add a fact (Admin only).
 * Body: { title, content, category, language }
 */
router.post('/facts', authenticate, async (req: any, res: Response) => {
  try {
    const { title, content, category = 'general', language = 'en' } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'title and content required' });
    const fact = await saveLearnedFact({
      orgId: req.user.organizationId,
      userId: req.user.userId,
      title: String(title).slice(0, 200),
      content: String(content).slice(0, 1000),
      category,
      language,
      source: `Admin manual entry`,
    });
    if (!fact) return res.status(500).json({ error: 'Failed to save fact' });
    res.status(201).json(fact);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save fact' });
  }
});

/**
 * DELETE /api/v1/ai/facts/:id
 * Archive (soft-delete) a learned fact.
 */
router.delete('/facts/:id', authenticate, async (req: any, res: Response) => {
  try {
    const ok = await deleteLearnedFact(req.params.id, req.user.organizationId);
    if (!ok) return res.status(404).json({ error: 'Fact not found' });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete fact' });
  }
});

// ─── AI Document Generation from Chat ────────────────────────────────────────
/**
 * POST /api/v1/ai/generate-document
 * Body: { type, driverId?, from?, to?, date?, language?, format? }
 * Returns a downloadable file generated by the backend document engine.
 * This is what allows the AI to say "here is your document" instead of
 * "go to Vehicle Report → Contracts to generate it".
 */
router.post('/generate-document', authenticate, async (req: any, res: Response) => {
  try {
    const {
      type, driverId, from, to, date,
      language = 'en', format = 'xlsx',
      title, conversationId, prompt,
      investorName, investorId, investorPhone,
      vehiclePlate, vehicleModel, agreedAmount, managementFeePercent, startDate,
    } = req.body;

    const orgId   = req.user.organizationId;
    const userId  = req.user.userId;
    const orgName = req.user.organizationName ?? 'ARTIC VMS';
    const today   = new Date().toISOString().slice(0, 10);

    let fileBuffer: Buffer;
    let filename: string;
    let mimeType: string;
    let fileFormat: string;
    let category: string;
    let docTitle: string;

    switch (type) {
      case 'daily-collection': {
        const d = date ?? today;
        fileBuffer = await generateDailyCollectionExcel(orgId, d);
        filename   = `AUTOEARN-${d}.xlsx`;
        mimeType   = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileFormat = 'xlsx'; category = 'report';
        docTitle   = title ?? `Daily Collection Report — ${d}`;
        break;
      }
      case 'vehicle-profitability': {
        const f = from ?? (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0,10); })();
        const t = to ?? today;
        fileBuffer = await generateVehicleProfitabilityExcel(orgId, f, t);
        filename   = `FABU-${f}-${t}.xlsx`;
        mimeType   = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileFormat = 'xlsx'; category = 'report';
        docTitle   = title ?? `Vehicle Profitability — ${f} to ${t}`;
        break;
      }
      case 'income-statement': {
        const f = from ?? (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0,10); })();
        const t = to ?? today;
        fileBuffer = await generateIncomeStatementExcel(orgId, f, t);
        filename   = `income-statement-${t}.xlsx`;
        mimeType   = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileFormat = 'xlsx'; category = 'financial';
        docTitle   = title ?? `Income Statement — ${f} to ${t}`;
        break;
      }
      case 'driver-contract': {
        if (!driverId) return res.status(400).json({ error: 'driverId is required for driver-contract' });
        fileBuffer = await generateAmasezeranoDocx(driverId, orgName);
        filename   = `AMASEZERANO-${driverId.slice(0,8)}.docx`;
        mimeType   = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        fileFormat = 'docx'; category = 'contract';
        // Get driver name for title
        const drv = await (prisma.motoDriver as any).findUnique({ where: { id: driverId }, select: { firstName: true, lastName: true } }).catch(() => null);
        docTitle   = title ?? `Driver Contract — ${drv ? `${drv.firstName} ${drv.lastName}` : driverId}`;
        break;
      }
      case 'investor-agreement': {
        if (!investorName) return res.status(400).json({ error: 'investorName is required' });
        fileBuffer = await generateInvestorAgreementDocx(
          investorName, investorId ?? '—', investorPhone ?? '—',
          vehiclePlate ?? '—', vehicleModel ?? '—',
          parseFloat(agreedAmount) || 6000,
          parseFloat(managementFeePercent) || 20,
          startDate ?? today, orgName
        );
        filename   = `investor-agreement-${(vehiclePlate ?? 'agreement').replace(/\s/g,'-')}.docx`;
        mimeType   = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        fileFormat = 'docx'; category = 'contract';
        docTitle   = title ?? `Investor Agreement — ${investorName}`;
        break;
      }
      default:
        return res.status(400).json({ error: `Unknown document type: ${type}. Supported: daily-collection, vehicle-profitability, income-statement, driver-contract, investor-agreement` });
    }

    // Save to AI documents library
    const saved = await saveGeneratedDocument({
      userId, orgId, conversationId: conversationId ?? undefined,
      title: docTitle, filename, format: fileFormat, mimeType,
      fileBuffer, language, category, generationPrompt: prompt,
    });

    res.json({
      success: true,
      document: {
        id: saved.id,
        title: docTitle,
        filename,
        format: fileFormat,
        downloadUrl: saved.downloadUrl,
        size: fileBuffer.length,
      },
    });
  } catch (err: any) {
    console.error('[AI /generate-document]', err?.message);
    res.status(500).json({ error: `Document generation failed: ${err?.message ?? 'Unknown error'}` });
  }
});

export default router;
