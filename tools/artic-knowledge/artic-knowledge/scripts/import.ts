// Usage (from backend/):
//   npx tsx scripts/import.ts glossary data/glossary.csv "ARTIC glossary" "Own"
//   npx tsx scripts/import.ts kaikki   data/swahili.jsonl "Wiktionary via Kaikki" "CC BY-SA"
//   npx tsx scripts/import.ts book     data/manual.txt "Fleet manual" "Own" en [organizationId]
//   npx tsx scripts/import.ts activate <batchId>
//   npx tsx scripts/import.ts deactivate <batchId>
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';
import { PrismaClient, Prisma } from '@prisma/client';
import { normalize, tokenize, chunk } from '../src/knowledge/text';

const prisma = new PrismaClient();
const LANGS = new Set(['en', 'rw', 'fr', 'ar', 'sw']);

async function main() {
  const [mode, file, source, license, lang, org] = process.argv.slice(2);
  if (mode === 'activate' || mode === 'deactivate') {
    await prisma.knowledgeBatch.update({ where: { id: file }, data: { active: mode === 'activate' } });
    return console.log(`${mode}d ${file}`);
  }
  if (!['glossary', 'kaikki', 'book'].includes(mode) || !file || !source || !license)
    throw new Error('See usage at the top of scripts/import.ts');
  if (mode === 'book' && !LANGS.has(lang)) throw new Error('Book language must be en, rw, fr, ar or sw');

  const batch = await prisma.knowledgeBatch.create({ data: { source, license } });
  let count = 0;
  let rows: Prisma.TermCreateManyInput[] = [];
  const flush = async () => {
    if (rows.length) { await prisma.term.createMany({ data: rows }); count += rows.length; rows = []; }
  };

  try {
    if (mode === 'glossary') {
      // CSV header: concept,language,word,definition   (no commas except in definition)
      for (const line of readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1)) {
        const [concept, language, word, ...def] = line.split(',').map(s => s.trim());
        if (!word || !LANGS.has(language)) { if (line.trim()) console.warn('Skipped:', line); continue; }
        rows.push({ batchId: batch.id, concept, language, word, normalized: normalize(word),
          definition: def.join(', ') || null, verified: true });
      }
    } else if (mode === 'kaikki') {
      let bad = 0;
      for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
        try {
          const e = JSON.parse(line);
          const gloss = e.senses?.[0]?.glosses?.[0];
          if (!e.word || !gloss || !LANGS.has(e.lang_code)) continue;
          rows.push({ batchId: batch.id, language: e.lang_code, word: e.word,
            normalized: normalize(e.word), definition: String(gloss).slice(0, 500) });
        } catch { bad++; }
        if (rows.length >= 2000) await flush();
      }
      if (bad) console.warn(`${bad} unreadable lines skipped`);
    } else {
      const parts = chunk(readFileSync(file, 'utf8'));
      await prisma.passage.createMany({ data: parts.map(content => ({
        batchId: batch.id, organizationId: org || null, language: lang,
        title: basename(file), content, search: tokenize(content).join(' '),
      })) });
      count = parts.length;
    }
    await flush();
    if (!count) throw new Error('Nothing imported; check the file format');
  } catch (err) {
    await prisma.knowledgeBatch.delete({ where: { id: batch.id } }); // no half-imports
    throw err;
  }
  console.log(`Imported ${count} rows. Check them, then run: npx tsx scripts/import.ts activate ${batch.id}`);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
