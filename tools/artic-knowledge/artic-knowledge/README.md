# ARTIC knowledge module

Free data is imported into YOUR database. Chat never calls these websites.

## Free resources
| Resource | Link | Use | Licence (re-check before use) | Import mode |
|---|---|---|---|---|
| Wiktionary data (Kaikki) | https://kaikki.org/dictionary/ | Dictionaries; definitions are in English | CC BY-SA / GFDL, credit required | kaikki |
| Mbaza Kinyarwanda texts | https://huggingface.co/datasets/mbazaNLP/kinyarwanda_monolingual_v01.1 | Spelling, tests | CC BY 4.0 | needs conversion to .txt |
| Mbaza Kinyarwanda-English | https://huggingface.co/datasets/mbazaNLP/common-voice-kinyarwanda-english-dataset | Translation tests | CC BY 4.0 | not a dictionary; use for tests |
| African Storybook | https://my.africanstorybook.org | Language samples | Open licences, check each story | book (.txt) |
| OpenStax | https://openstax.org | English textbooks | Varies per book; some are non-commercial | book (.txt) |
| Wikipedia / Wikibooks dumps | https://dumps.wikimedia.org | General knowledge | CC BY-SA | needs conversion to .txt |
| Your manuals and policies | - | Best source for your system | Own | book (.txt) |

## Install (back up the database first; try on a copy)
1. Copy `src/*.ts` to `backend/src/knowledge/`, `scripts/import.ts` to `backend/scripts/`, `data/` to `backend/data/`.
2. Append `prisma/knowledge.prisma` to `backend/prisma/schema.prisma`.
3. `cd backend` then `npx prisma migrate dev --name knowledge` (development).
   In production use `npx prisma migrate deploy`. If Prisma asks to reset the database, say NO.
4. `npx tsx scripts/import.ts glossary data/glossary.csv "ARTIC glossary" "Own"`
5. Run the `activate` command it prints.
6. Have native speakers check the starter glossary.

## Connect to the AI (in your AI service, before calling Ollama or Anthropic)
```ts
import { getKnowledge, toPrompt } from '../knowledge/knowledge.service';

// organizationId must come from the logged-in user's token, never the request body
const knowledge = await getKnowledge(prompt, req.user.organizationId);
const extra = toPrompt(knowledge);
const finalSystemPrompt = extra ? `${systemPrompt}\n\n${extra}` : systemPrompt;
```
Adjust the variable names to match your code. The built-in rule engine does not read prompts.

## Updates and rollback
Imports are inactive until activated. To update: import, inspect with `npx prisma studio`,
activate the new batch, deactivate the old one. To roll back, do the reverse.
Run imports at quiet hours; they are separate processes from your API.

## Limits
- Keyword search only: a question in one language will not find a manual written in another.
- Large dictionaries add noise; import only what you need.
