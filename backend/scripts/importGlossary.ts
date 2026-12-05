/**
 * Import ARTIC glossary CSV into the knowledge_terms table.
 * Run: npx tsx scripts/importGlossary.ts
 *
 * Also activates the batch immediately so AI picks it up.
 */
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';

const prisma = new PrismaClient();

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/['']/g, "'");
}

async function main() {
  // Find glossary — could be in backend/data or artic-knowledge
  const candidates = [
    join(__dirname, '../data/glossary.csv'),
    join(__dirname, '../../artic-knowledge/artic-knowledge/data/glossary.csv'),
  ];

  let csvPath: string | null = null;
  for (const c of candidates) {
    try { readFileSync(c); csvPath = c; break; } catch {}
  }

  if (!csvPath) {
    console.error('[import] No glossary.csv found. Tried:', candidates);
    process.exit(1);
  }

  console.log('[import] Reading glossary from', csvPath);
  const content = readFileSync(csvPath, 'utf8');
  const lines = content.trim().split('\n').slice(1); // skip header

  // Check if already imported
  const existing = await prisma.knowledgeBatch.findFirst({
    where: { source: 'ARTIC built-in glossary' },
  });
  if (existing?.active) {
    console.log('[import] Glossary already imported and active (batch:', existing.id, ')');
    await prisma.$disconnect();
    return;
  }

  // Deactivate any old glossary batches
  if (existing) {
    await prisma.knowledgeBatch.update({ where: { id: existing.id }, data: { active: false } });
  }

  const batch = await prisma.knowledgeBatch.create({
    data: { source: 'ARTIC built-in glossary', license: 'Own', active: false },
  });

  const data = lines
    .map(line => {
      const parts = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      const [concept, language, word, definition] = parts;
      if (!word || !language) return null;
      return {
        batchId: batch.id,
        language,
        word,
        normalized: normalize(word),
        concept: concept || null,
        definition: definition || null,
        verified: true,
      };
    })
    .filter(Boolean) as any[];

  await prisma.knowledgeTerm.createMany({ data, skipDuplicates: true });

  // Activate immediately
  await prisma.knowledgeBatch.update({ where: { id: batch.id }, data: { active: true } });

  console.log(`[import] ✅ Imported ${data.length} terms into batch ${batch.id} — ACTIVE`);
  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
