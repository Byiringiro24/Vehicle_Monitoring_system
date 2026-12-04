/**
 * AI Feedback & Learning Routes
 *
 * POST /api/v1/ai/feedback         — Submit feedback on an AI response
 * GET  /api/v1/ai/feedback/stats   — Feedback statistics (Admin only)
 * POST /api/v1/ai/knowledge        — Submit a new knowledge item (Admin)
 * GET  /api/v1/ai/knowledge        — List approved knowledge items
 */
import { Router, Request, Response } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { prisma } from '../config/database';

const router = Router();

// ── Submit feedback ───────────────────────────────────────────────────────────
router.post('/feedback', authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { question, answer, rating, reason, intent, language, route, conversationId } = req.body;

    if (!question || !answer || !rating) {
      return res.status(400).json({ error: 'question, answer and rating are required' });
    }

    const validRatings = ['helpful', 'partial', 'unhelpful', 'incorrect'];
    if (!validRatings.includes(rating)) {
      return res.status(400).json({ error: `rating must be one of: ${validRatings.join(', ')}` });
    }

    const feedback = await (prisma.aiFeedback as any).create({
      data: {
        organizationId: user.organizationId,
        userId:         user.userId,
        conversationId: conversationId ?? null,
        question:       String(question).slice(0, 1000),
        answer:         String(answer).slice(0, 2000),
        rating,
        reason:   reason ? String(reason).slice(0, 500) : null,
        intent:   intent ?? null,
        language: language ?? null,
        route:    route ?? null,
      },
    });

    // If unhelpful or incorrect, create a learning event
    if (rating === 'unhelpful' || rating === 'incorrect') {
      await (prisma.aiLearningEvent as any).create({
        data: {
          organizationId: user.organizationId,
          eventType:      'failure',
          question:       String(question).slice(0, 500),
          intent:         intent ?? null,
          language:       language ?? null,
          failureReason:  rating === 'incorrect' ? 'User reported incorrect answer' : 'User found answer unhelpful',
          proposedImprovement: reason ? String(reason).slice(0, 500) : null,
          status:         'PENDING',
        },
      });
    }

    res.status(201).json({ success: true, id: feedback.id });
  } catch (err: any) {
    console.error('[AI Feedback]', err?.message);
    res.status(500).json({ error: 'Failed to save feedback' });
  }
});

// ── Feedback statistics (Admin only) ─────────────────────────────────────────
router.get('/feedback/stats', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const orgId = user.organizationId;

    const stats = await (prisma.aiFeedback as any).groupBy({
      by: ['rating'],
      where: user.role === 'SUPER_ADMIN' ? {} : { organizationId: orgId },
      _count: { id: true },
    });

    const total = await (prisma.aiFeedback as any).count({
      where: user.role === 'SUPER_ADMIN' ? {} : { organizationId: orgId },
    });

    const learningEvents = await (prisma.aiLearningEvent as any).count({
      where: { status: 'PENDING' },
    });

    const recent = await (prisma.aiFeedback as any).findMany({
      where: user.role === 'SUPER_ADMIN' ? { rating: { in: ['unhelpful','incorrect'] } } : { organizationId: orgId, rating: { in: ['unhelpful','incorrect'] } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { question: true, rating: true, reason: true, language: true, createdAt: true },
    });

    res.json({
      total,
      byRating: Object.fromEntries(stats.map((s: any) => [s.rating, s._count.id])),
      pendingLearningEvents: learningEvents,
      recentIssues: recent,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

// ── Submit knowledge item ─────────────────────────────────────────────────────
router.post('/knowledge', authenticate, authorize('ADMIN'), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { category, title, content, source, language } = req.body;

    if (!category || !title || !content) {
      return res.status(400).json({ error: 'category, title and content are required' });
    }

    const item = await (prisma.aiKnowledgeItem as any).create({
      data: {
        organizationId: user.organizationId,
        category: String(category),
        title:    String(title).slice(0, 200),
        content:  String(content).slice(0, 10000),
        source:   source ? String(source).slice(0, 200) : null,
        language: language ?? 'en',
        status:   'PENDING',
      },
    });

    res.status(201).json(item);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save knowledge item' });
  }
});

// ── List approved knowledge items ────────────────────────────────────────────
router.get('/knowledge', authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { category, language } = req.query as any;

    const items = await (prisma.aiKnowledgeItem as any).findMany({
      where: {
        organizationId: user.organizationId,
        status:         'APPROVED',
        ...(category ? { category } : {}),
        ...(language ? { language } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    res.json(items);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch knowledge items' });
  }
});

export default router;
