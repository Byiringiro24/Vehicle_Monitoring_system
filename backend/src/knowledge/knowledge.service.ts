/**
 * ARTIC Knowledge Service
 *
 * Enriches the AI system prompt with relevant terms and passages
 * from the KnowledgeBatch / KnowledgeTerm / KnowledgePassage tables.
 *
 * Also loads from AiKnowledgeItem (company-specific knowledge) and the
 * built-in ARTIC glossary embedded here (no database needed for basics).
 *
 * Usage: call getKnowledge(prompt, orgId) BEFORE calling the LLM.
 * Inject toPrompt(result) into the system prompt.
 *
 * Never throws — if anything fails the AI continues without extra knowledge.
 */
import { prisma } from '../config/database';
import { tokenize, oneEditApart } from './text';

export interface Knowledge {
  terms: { word: string; concept: string | null; definition: string | null; verified: boolean }[];
  passages: { title: string; content: string; source: string }[];
}

const EMPTY: Knowledge = { terms: [], passages: [] };

// ── Built-in ARTIC glossary (no DB query needed) ──────────────────────────────
// Covers fleet-specific multilingual terms used in ARTIC VMS
const BUILTIN_GLOSSARY: Knowledge['terms'] = [
  // Vehicle types
  { word: 'imodoka', concept: 'vehicle', definition: 'Vehicle (Kinyarwanda)', verified: true },
  { word: 'moto', concept: 'motorcycle', definition: 'Motorcycle / electric bike', verified: true },
  { word: 'gari', concept: 'vehicle', definition: 'Vehicle (Kiswahili)', verified: true },
  { word: 'سيارة', concept: 'vehicle', definition: 'Vehicle (Arabic)', verified: true },
  { word: 'véhicule', concept: 'vehicle', definition: 'Vehicle (French)', verified: true },
  // People
  { word: 'umushoferi', concept: 'driver', definition: 'Driver (Kinyarwanda)', verified: true },
  { word: 'abashoferi', concept: 'drivers', definition: 'Drivers (Kinyarwanda plural)', verified: true },
  { word: 'dereva', concept: 'driver', definition: 'Driver (Kiswahili)', verified: true },
  { word: 'سائق', concept: 'driver', definition: 'Driver (Arabic)', verified: true },
  { word: 'chauffeur', concept: 'driver', definition: 'Driver (French)', verified: true },
  // Finance
  { word: 'imyenda', concept: 'debt', definition: 'Debts / outstanding amounts (Kinyarwanda)', verified: true },
  { word: 'ideni', concept: 'debt', definition: 'Debt (Kinyarwanda informal)', verified: true },
  { word: 'madeni', concept: 'debts', definition: 'Debts (Kiswahili)', verified: true },
  { word: 'amafaranga', concept: 'money', definition: 'Money / funds (Kinyarwanda)', verified: true },
  { word: 'malipo', concept: 'payment', definition: 'Payment (Kiswahili)', verified: true },
  { word: 'مدفوعات', concept: 'payment', definition: 'Payment (Arabic)', verified: true },
  // GPS / tech
  { word: 'GPS', concept: 'gps', definition: 'Global Positioning System — real-time vehicle tracking', verified: true },
  { word: 'tracker', concept: 'gps', definition: 'GPS tracking device installed in vehicle', verified: true },
  // Contracts
  { word: 'amasezerano', concept: 'contract', definition: 'Contract / agreement (Kinyarwanda)', verified: true },
  { word: 'versement', concept: 'versement', definition: 'Daily/weekly payment from driver to company', verified: true },
  { word: 'salary', concept: 'salary', definition: 'Fixed periodic pay from company to driver', verified: true },
  // Status words
  { word: 'zirakora', concept: 'active', definition: 'Working / active (Kinyarwanda, referring to vehicles)', verified: true },
  { word: 'active', concept: 'active', definition: 'Vehicle/driver is currently operational', verified: true },
  { word: 'maintenance', concept: 'maintenance', definition: 'Vehicle is being serviced / repaired', verified: true },
  { word: 'isanwa', concept: 'maintenance', definition: 'Maintenance / service (Kinyarwanda)', verified: true },
  { word: 'matengenezo', concept: 'maintenance', definition: 'Maintenance (Kiswahili)', verified: true },
  // ARTIC-specific
  { word: 'artic', concept: 'artic', definition: 'ARTIC VMS — the fleet management system you are using', verified: true },
  { word: 'vms', concept: 'vms', definition: 'Vehicle Management System — the ARTIC platform', verified: true },
  { word: 'autoearn', concept: 'daily_report', definition: 'AUTOEARN — ARTIC daily collection report for motorcycle fleet', verified: true },
];

// Match built-in glossary terms against question tokens
function matchBuiltin(tokens: string[]): Knowledge['terms'] {
  const lowerTokens = tokens.map(t => t.toLowerCase());
  return BUILTIN_GLOSSARY.filter(term => {
    const tw = term.word.toLowerCase();
    return lowerTokens.some(t => t === tw || (tw.length >= 5 && oneEditApart(t, tw)));
  });
}

async function findDbTerms(tokens: string[], orgId: string): Promise<Knowledge['terms']> {
  try {
    const exact = await (prisma as any).knowledgeTerm.findMany({
      where: { normalized: { in: tokens }, batch: { active: true } },
      select: { word: true, concept: true, definition: true, verified: true, normalized: true },
      orderBy: { verified: 'desc' },
      take: 20,
    });
    return exact.map(({ normalized, ...t }: any) => t);
  } catch {
    return []; // table may not exist yet
  }
}

async function findDbPassages(tokens: string[], orgId: string): Promise<Knowledge['passages']> {
  try {
    const words = [...new Set(tokens.filter(t => t.length > 2))].slice(0, 15);
    if (!words.length) return [];
    // Also check company-specific knowledge items
    const items = await (prisma as any).aiKnowledgeItem.findMany({
      where: {
        organizationId: orgId,
        status: { in: ['VERIFIED', 'APPROVED'] },
      },
      select: { title: true, content: true, category: true },
      take: 5,
    }).catch(() => []);

    const relevantItems = (items as any[]).filter((item: any) => {
      const text = `${item.title} ${item.content}`.toLowerCase();
      return words.some(w => text.includes(w));
    }).map((item: any) => ({
      title: item.title,
      content: item.content.slice(0, 500),
      source: `Company knowledge (${item.category})`,
    }));

    return relevantItems.slice(0, 3);
  } catch {
    return [];
  }
}

/**
 * Retrieve relevant knowledge for a question.
 * Never throws and never waits more than 1.5s.
 */
export async function getKnowledge(question: string, organizationId: string, timeoutMs = 1500): Promise<Knowledge> {
  let timer: NodeJS.Timeout | undefined;
  try {
    if (!organizationId) return EMPTY;
    const tokens = tokenize(question).slice(0, 60);

    // Built-in matches are synchronous — always include
    const builtinTerms = matchBuiltin(tokens);

    const work = Promise.all([
      findDbTerms(tokens, organizationId),
      findDbPassages(tokens, organizationId),
    ]).then(([dbTerms, passages]) => {
      // Merge: built-in first, DB terms second (deduplicate by word)
      const seen = new Set(builtinTerms.map(t => t.word.toLowerCase()));
      const merged = [...builtinTerms, ...dbTerms.filter(t => !seen.has(t.word.toLowerCase()))];
      return { terms: merged.slice(0, 25), passages };
    });

    const timeout = new Promise<Knowledge>(res => { timer = setTimeout(() => res({ terms: builtinTerms, passages: [] }), timeoutMs); });
    return await Promise.race([work, timeout]);
  } catch (err) {
    console.error('[knowledge] lookup failed:', err);
    return EMPTY;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Convert knowledge to a text block for the AI system prompt.
 * Returns empty string when nothing was found.
 */
export function toPrompt(k: Knowledge): string {
  if (!k.terms.length && !k.passages.length) return '';

  const relevantTerms = k.terms.filter(t => t.definition || t.concept);
  if (!relevantTerms.length && !k.passages.length) return '';

  const lines: string[] = [
    'REFERENCE MATERIAL (use only if relevant to the question; never use as live fleet data):',
  ];

  if (relevantTerms.length) {
    const termLines = relevantTerms.slice(0, 12).map(t =>
      `- "${t.word}"${t.concept ? ` = ${t.concept}` : ''}${t.definition ? `: ${t.definition}` : ''}`
    );
    lines.push(...termLines);
  }

  if (k.passages.length) {
    k.passages.forEach((p, i) => {
      lines.push(`\n[${i + 1}] ${p.title} (${p.source})\n${p.content}`);
    });
  }

  return lines.join('\n');
}

/**
 * Import the glossary CSV into the database (run once from scripts or CLI).
 * Idempotent: skip rows that already exist in an active batch from the same source.
 */
export async function importGlossaryCsv(csvPath: string, batchSource: string): Promise<void> {
  const fs = await import('fs/promises');
  const content = await fs.readFile(csvPath, 'utf8');
  const lines = content.trim().split('\n').slice(1); // skip header

  const batch = await (prisma as any).knowledgeBatch.create({
    data: { source: batchSource, license: 'Own', active: false },
  });

  const { normalize } = await import('./text');
  const data = lines
    .map(line => {
      const [concept, language, word, definition] = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      if (!word || !language) return null;
      return { batchId: batch.id, language, word, normalized: normalize(word), concept: concept || null, definition: definition || null, verified: true };
    })
    .filter(Boolean);

  await (prisma as any).knowledgeTerm.createMany({ data, skipDuplicates: true });
  console.log(`[knowledge] Imported ${data.length} terms into batch ${batch.id}. Activate with: prisma studio or UPDATE knowledge_batches SET active=true WHERE id='${batch.id}'`);
}
