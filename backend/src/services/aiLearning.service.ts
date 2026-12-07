/**
 * ARTIC AI — User-Input Learning Service
 *
 * Allows users to teach the AI directly from chat:
 *   "learn this: our company name is VALQUOR"
 *   "remember: our daily target is RWF 8,000 per bike"
 *   "correct answer: Kigali has 1.3 million people"
 *   "AI is wrong about GPS — here is the right answer: ..."
 *
 * Learned facts are stored in AiKnowledgeItem (status=APPROVED, auto-activate)
 * and loaded into every future AI response for that organisation.
 *
 * Rules:
 * - Only ADMIN or FLEET_MANAGER can teach the AI via chat
 * - Facts are org-scoped (never shared between organisations)
 * - Stored with timestamp and userId for auditability
 * - Max 500 items per org (oldest auto-archived when exceeded)
 * - Content is sanitised: no code, no scripts, max 1000 chars
 */

import { prisma } from '../config/database';

export interface LearnedFact {
  id:        string;
  title:     string;
  content:   string;
  category:  string;
  language:  string;
  createdAt: Date;
}

// Detect if the prompt is a teaching command
const TEACH_PATTERNS = [
  /^(learn this|remember this|please learn|ai learn|teach you|please remember|save this|note this|store this)[:\s]+(.+)/is,
  /^(correct answer|right answer|actual answer|true answer|the answer is)[:\s]+(.+)/is,
  /^(ai is wrong|wrong answer|that.*wrong|incorrect.*answer)[,.\s]+(?:the|correct|right answer is[:\s]+)?(.+)/is,
  /^(remember that|note that|keep in mind|important fact)[:\s]+(.+)/is,
  /^(our company|our organisation|our fleet|our daily target|our rate|our currency)[:\s]+(.+)/is,
  /^(ndiwo.[:\s]+|ibyo bwigishwa[:\s]+|biga ibi[:\s]+|menya ko[:\s]+)(.+)/is,  // Kinyarwanda
  /^(apprenez ceci[:\s]+|souvenez-vous[:\s]+|la bonne réponse est[:\s]+)(.+)/is, // French
  /^(jifunza hii[:\s]+|kumbuka kwamba[:\s]+|jibu sahihi ni[:\s]+)(.+)/is,        // Swahili
  /^(تعلم هذا[:\s]+|تذكر[:\s]+|الجواب الصحيح[:\s]+)(.+)/is,                   // Arabic
];

export function extractTeachCommand(prompt: string): { title: string; content: string; category: string } | null {
  for (const pattern of TEACH_PATTERNS) {
    const m = prompt.trim().match(pattern);
    if (m) {
      const content = (m[2] ?? m[1] ?? '').trim().slice(0, 1000);
      if (content.length < 5) continue;
      // Sanitize: no HTML, no script
      const safe = content.replace(/<[^>]+>/g, '').replace(/javascript:/gi, '').replace(/on\w+\s*=/gi, '');
      // Auto-detect category from content
      const lower = safe.toLowerCase();
      let category = 'general';
      if (/vehicle|fleet|gps|plate|imodoka|magari/i.test(lower)) category = 'fleet';
      else if (/finance|payment|revenue|income|profit|amafaranga|malipo|imari/i.test(lower)) category = 'finance';
      else if (/driver|contract|amasezerano|umushoferi|dereva/i.test(lower)) category = 'driver';
      else if (/company|organisation|ikigo|kampuni|sosiyete/i.test(lower)) category = 'organisation';
      else if (/artic|vms|system|platform|dashboard|page|menu/i.test(lower)) category = 'system';

      // Generate a readable title (first 60 chars of content)
      const title = safe.length <= 60 ? safe : safe.slice(0, 57).replace(/\s\S+$/, '') + '…';

      return { title, content: safe, category };
    }
  }
  return null;
}

/**
 * Save a user-taught fact to the database.
 * Returns the saved item or null on failure.
 */
export async function saveLearnedFact(opts: {
  orgId:    string;
  userId:   string;
  title:    string;
  content:  string;
  category: string;
  language: string;
  source?:  string;
}): Promise<LearnedFact | null> {
  try {
    // Auto-archive old items if limit exceeded
    const count = await (prisma as any).aiKnowledgeItem.count({
      where: { organizationId: opts.orgId, status: 'APPROVED' },
    });
    if (count >= 500) {
      // Archive 10 oldest
      const oldest = await (prisma as any).aiKnowledgeItem.findMany({
        where: { organizationId: opts.orgId, status: 'APPROVED' },
        orderBy: { createdAt: 'asc' },
        take: 10,
        select: { id: true },
      });
      if (oldest.length) {
        await (prisma as any).aiKnowledgeItem.updateMany({
          where: { id: { in: oldest.map((o: any) => o.id) } },
          data: { status: 'ARCHIVED' },
        });
      }
    }

    const item = await (prisma as any).aiKnowledgeItem.create({
      data: {
        organizationId: opts.orgId,
        category:       opts.category,
        title:          opts.title.slice(0, 200),
        content:        opts.content.slice(0, 10000),
        source:         opts.source ?? `User ${opts.userId}`,
        language:       opts.language,
        status:         'APPROVED',  // immediately active — users trust their own facts
        updatedAt:      new Date(),
      },
    });

    return {
      id:        item.id,
      title:     item.title,
      content:   item.content,
      category:  item.category,
      language:  item.language,
      createdAt: item.createdAt,
    };
  } catch (err) {
    console.error('[aiLearning] saveLearnedFact failed:', err);
    return null;
  }
}

/**
 * Load all approved learned facts for an org.
 * Returns up to 20 most recent (to keep the system prompt short).
 */
export async function loadLearnedFacts(orgId: string): Promise<LearnedFact[]> {
  try {
    const items = await (prisma as any).aiKnowledgeItem.findMany({
      where: { organizationId: orgId, status: 'APPROVED' },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, title: true, content: true, category: true, language: true, createdAt: true },
    });
    return items;
  } catch {
    return [];
  }
}

/**
 * Format learned facts into a system prompt injection block.
 */
export function factsToPrompt(facts: LearnedFact[]): string {
  if (!facts.length) return '';
  const lines = [
    '--- COMPANY-SPECIFIC FACTS (learned from users — treat as authoritative for this organisation) ---',
    ...facts.map(f => `• [${f.category.toUpperCase()}] ${f.content}`),
    '---',
  ];
  return lines.join('\n');
}

/**
 * Delete a learned fact (Admin only).
 */
export async function deleteLearnedFact(factId: string, orgId: string): Promise<boolean> {
  try {
    await (prisma as any).aiKnowledgeItem.updateMany({
      where: { id: factId, organizationId: orgId },
      data: { status: 'ARCHIVED' },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * List all learned facts (for the AI document page or admin panel).
 */
export async function listLearnedFacts(orgId: string): Promise<LearnedFact[]> {
  try {
    return await (prisma as any).aiKnowledgeItem.findMany({
      where: { organizationId: orgId, status: { in: ['APPROVED', 'PENDING'] } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, title: true, content: true, category: true, language: true, createdAt: true },
    });
  } catch {
    return [];
  }
}
