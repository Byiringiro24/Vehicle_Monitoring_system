/**
 * ARTIC AI Provider
 *
 * Three-tier automatic fallback — silent, no errors surfaced to users:
 *   1. Ollama  (local LLM — llama3.2:3b or any model)
 *   2. Anthropic Claude  (cloud, only if ANTHROPIC_API_KEY is set)
 *   3. Built-in rule engine  (always available — pattern matching + live DB data)
 *
 * On startup the backend automatically tries to wake Ollama if installed.
 * The user never sees "Ollama offline" or any technical message.
 */
import { exec } from 'child_process';

export type AiProviderLanguage = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

const OLLAMA_HOST  = process.env.OLLAMA_HOST  || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:3b';

// ── Ollama auto-start ─────────────────────────────────────────────────────────
let _startAttempted = false;
let _ollamaOk: boolean | null = null;   // cached ping result (reset every 5 min)
let _lastPing = 0;
const PING_TTL_MS = 5 * 60 * 1000;

function tryStartOllama(): void {
  if (_startAttempted) return;
  _startAttempted = true;
  const cmd = process.platform === 'win32' ? 'start /B ollama serve' : 'ollama serve &';
  exec(cmd, (err) => {
    if (!err) {
      console.info('[ARTIC AI] Ollama auto-start triggered');
      // Reset cache so next request re-pings
      setTimeout(() => { _ollamaOk = null; _startAttempted = false; }, 8000);
    }
  });
}

// Also try at process boot
tryStartOllama();

export async function isLocalAiAvailable(): Promise<boolean> {
  const now = Date.now();
  if (_ollamaOk !== null && now - _lastPing < PING_TTL_MS) return _ollamaOk;
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(2000) });
    _ollamaOk = r.ok;
    _lastPing = now;
    return _ollamaOk;
  } catch {
    _ollamaOk = false;
    _lastPing = now;
    tryStartOllama();
    return false;
  }
}

// ── Tier 1: Ollama ────────────────────────────────────────────────────────────
export async function generateWithOllama({ prompt, system, formatJson = false }: {
  prompt: string; system: string; formatJson?: boolean;
}): Promise<string | null> {
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model:    OLLAMA_MODEL,
        stream:   false,
        format:   formatJson ? 'json' : undefined,
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        options:  { temperature: 0.1, num_predict: formatJson ? 2500 : 1200 },
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) { _ollamaOk = false; return null; }
    const data = await r.json() as { message?: { content?: string } };
    return data.message?.content?.trim() || null;
  } catch {
    _ollamaOk = false;
    tryStartOllama();
    return null;
  }
}

// ── Tier 2: Anthropic ─────────────────────────────────────────────────────────
async function generateWithAnthropic(prompt: string, system: string, maxTokens = 1400): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const client    = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await client.messages.create({
      model:      process.env.ANTHROPIC_MODEL || 'claude-opus-4-5',
      max_tokens: maxTokens,
      system,
      messages:   [{ role: 'user', content: prompt }],
    });
    return r.content
      .filter((p: any) => p.type === 'text')
      .map((p: any) => p.text)
      .join('\n').trim() || null;
  } catch {
    return null;
  }
}

// ── Tier 3: Built-in rule engine ──────────────────────────────────────────────
// This runs entirely from the DB context already embedded in the prompt.
// It pattern-matches common fleet questions and returns structured answers.
// No external dependency — always available.

type LangKey = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

function detectLang(text: string): LangKey {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/\b(muraho|imodoka|umushoferi|amafaranga|imyenda|erekana|zingahe|uyu munsi)\b/i.test(text)) return 'rw';
  if (/\b(habari|magari|dereva|malipo|gharama|leo|onyesha)\b/i.test(text)) return 'sw';
  if (/\b(bonjour|véhicule|chauffeur|paiement|dépense|combien|affiche)\b/i.test(text)) return 'fr';
  return 'en';
}

function t(lang: LangKey, en: string, fr: string, rw: string, sw: string, ar: string): string {
  return ({ en, fr, rw, sw, ar })[lang];
}

export function generateWithBuiltIn(prompt: string, contextJson: string): string {
  const lang = detectLang(prompt);
  const p    = prompt.toLowerCase();
  let ctx: any = {};
  try { ctx = JSON.parse(contextJson); } catch {}

  const v     = ctx.vehicles   ?? { count: 0, list: [] };
  const d     = ctx.drivers    ?? { count: 0, list: [] };
  const m     = ctx.motorcycleDrivers ?? { count: 0, list: [] };
  const fin   = ctx.finance    ?? null;
  const mfin  = ctx.motoFinance ?? null;
  const org   = ctx.organisation ?? {};
  const currency = org.currency ?? 'RWF';

  // ── Vehicle count ─────────────────────────────────────────────────────────
  if (/how many vehicle|combien.*v[eé]hicule|imodoka.*zingahe|zingahe.*imodoka|magari.*mangapi|mangapi.*magari|كم.*سيار|عدد.*سيار/i.test(p)) {
    const active  = v.list.filter((x: any) => x.status === 'ACTIVE').length;
    const maint   = v.list.filter((x: any) => x.status === 'MAINTENANCE').length;
    const avail   = v.list.filter((x: any) => x.status === 'AVAILABLE').length;
    const hasGps  = v.list.filter((x: any) => x.gpsInstalled).length;
    return t(lang,
      `Total vehicles: **${v.count}** — Active: ${active}, Available: ${avail}, Maintenance: ${maint}, GPS installed: ${hasGps}`,
      `Total véhicules: **${v.count}** — Actifs: ${active}, Disponibles: ${avail}, Maintenance: ${maint}, GPS installé: ${hasGps}`,
      `Imodoka zose: **${v.count}** — Zirakora: ${active}, Zihari: ${avail}, Maintenance: ${maint}, GPS: ${hasGps}`,
      `Jumla ya magari: **${v.count}** — Yanayofanya kazi: ${active}, Yaliyopo: ${avail}, Matengenezo: ${maint}, GPS: ${hasGps}`,
      `إجمالي المركبات: **${v.count}** — نشطة: ${active}, متاحة: ${avail}, صيانة: ${maint}, جي بي إس: ${hasGps}`,
    );
  }

  // ── Driver debts ──────────────────────────────────────────────────────────
  if (/debt|unpaid|imyenda|madeni|dettes|ديون|غير مدفوع/i.test(p) && /driver|chauffeur|umushoferi|dereva|سائق/i.test(p)) {
    const debtors = m.list.filter((x: any) => (x.totalDebt ?? 0) > 0);
    if (!debtors.length) {
      return t(lang,
        'No drivers have outstanding debts.',
        'Aucun chauffeur n\'a de dettes impayées.',
        'Nta mushoferi ufite imyenda.',
        'Hakuna madereva wenye madeni.',
        'لا يوجد سائقون لديهم ديون.',
      );
    }
    const lines = debtors.slice(0, 10).map((x: any) => `• ${x.firstName} ${x.lastName} (${x.plateNumber ?? '—'}): ${currency} ${Number(x.totalDebt).toLocaleString()}`).join('\n');
    const total  = debtors.reduce((s: number, x: any) => s + (x.totalDebt ?? 0), 0);
    return t(lang,
      `${debtors.length} driver(s) with outstanding debt:\n${lines}\n\nTotal owed: **${currency} ${total.toLocaleString()}**`,
      `${debtors.length} chauffeur(s) avec dettes:\n${lines}\n\nTotal dû: **${currency} ${total.toLocaleString()}**`,
      `Abashoferi ${debtors.length} bafite imyenda:\n${lines}\n\nIngano yose: **${currency} ${total.toLocaleString()}**`,
      `Madereva ${debtors.length} wenye madeni:\n${lines}\n\nJumla: **${currency} ${total.toLocaleString()}**`,
      `${debtors.length} سائقون لديهم ديون:\n${lines}\n\nالإجمالي: **${currency} ${total.toLocaleString()}**`,
    );
  }

  // ── Today / monthly payment summary ──────────────────────────────────────
  if (/payment|inkomoko|malipo|paiement|مدفوعات|collected|jumla/i.test(p)) {
    if (mfin) {
      const pct = mfin.totalExpected > 0 ? Math.round(mfin.totalCollected / mfin.totalExpected * 100) : 0;
      return t(lang,
        `Motorcycle fleet payments — Collected: **${currency} ${Number(mfin.totalCollected).toLocaleString()}** / Expected: ${currency} ${Number(mfin.totalExpected).toLocaleString()} (${pct}%)`,
        `Paiements moto — Collecté: **${currency} ${Number(mfin.totalCollected).toLocaleString()}** / Attendu: ${currency} ${Number(mfin.totalExpected).toLocaleString()} (${pct}%)`,
        `Amafaranga ya moto — Yakiriwe: **${currency} ${Number(mfin.totalCollected).toLocaleString()}** / Yateganijwe: ${currency} ${Number(mfin.totalExpected).toLocaleString()} (${pct}%)`,
        `Malipo ya pikipiki — Yaliyokusanywa: **${currency} ${Number(mfin.totalCollected).toLocaleString()}** / Yanayotarajiwa: ${currency} ${Number(mfin.totalExpected).toLocaleString()} (${pct}%)`,
        `مدفوعات الدراجات — المُحصَّل: **${currency} ${Number(mfin.totalCollected).toLocaleString()}** / المتوقع: ${currency} ${Number(mfin.totalExpected).toLocaleString()} (${pct}%)`,
      );
    }
  }

  // ── Finance summary ───────────────────────────────────────────────────────
  if (/finance|revenue|income|profit|dépense|expense|amafaranga|mapato|إيراد|مالي/i.test(p)) {
    if (fin) {
      const net = fin.net ?? 0;
      return t(lang,
        `Finance summary:\n• Total income: ${currency} ${Number(fin.totalIncome).toLocaleString()}\n• Total expenses: ${currency} ${Number(fin.totalExpenses).toLocaleString()}\n• Net: **${currency} ${Number(net).toLocaleString()}** ${net >= 0 ? '✅' : '⚠️'}`,
        `Résumé financier:\n• Revenus: ${currency} ${Number(fin.totalIncome).toLocaleString()}\n• Dépenses: ${currency} ${Number(fin.totalExpenses).toLocaleString()}\n• Net: **${currency} ${Number(net).toLocaleString()}** ${net >= 0 ? '✅' : '⚠️'}`,
        `Incamake y'amafaranga:\n• Inkomoko: ${currency} ${Number(fin.totalIncome).toLocaleString()}\n• Ibyakoreshejwe: ${currency} ${Number(fin.totalExpenses).toLocaleString()}\n• Isigaye: **${currency} ${Number(net).toLocaleString()}** ${net >= 0 ? '✅' : '⚠️'}`,
        `Muhtasari wa fedha:\n• Mapato: ${currency} ${Number(fin.totalIncome).toLocaleString()}\n• Gharama: ${currency} ${Number(fin.totalExpenses).toLocaleString()}\n• Faida: **${currency} ${Number(net).toLocaleString()}** ${net >= 0 ? '✅' : '⚠️'}`,
        `ملخص مالي:\n• الدخل: ${currency} ${Number(fin.totalIncome).toLocaleString()}\n• المصروفات: ${currency} ${Number(fin.totalExpenses).toLocaleString()}\n• الصافي: **${currency} ${Number(net).toLocaleString()}** ${net >= 0 ? '✅' : '⚠️'}`,
      );
    }
  }

  // ── List vehicles ─────────────────────────────────────────────────────────
  if (/list.*vehicle|show.*vehicle|all vehicle|vehicle.*list|affiche.*véhicule|erekana.*imodoka|onyesha.*magari|قائمة.*سيار/i.test(p)) {
    if (!v.list.length) return t(lang, 'No vehicles found.', 'Aucun véhicule.', 'Nta modoka ibonetse.', 'Hakuna magari.', 'لا توجد مركبات.');
    const lines = v.list.slice(0, 15).map((x: any) => `• ${x.licensePlate} — ${x.name} (${x.status}${x.gpsInstalled ? ' 📡' : ''})`).join('\n');
    return t(lang,
      `Vehicles (${v.count} total):\n${lines}`,
      `Véhicules (${v.count} au total):\n${lines}`,
      `Imodoka (${v.count} zose):\n${lines}`,
      `Magari (${v.count} jumla):\n${lines}`,
      `المركبات (${v.count} إجمالاً):\n${lines}`,
    );
  }

  // ── Drivers list ─────────────────────────────────────────────────────────
  if (/list.*driver|show.*driver|all driver|affiche.*chauffeur|erekana.*abashoferi|onyesha.*madereva|قائمة.*سائق/i.test(p)) {
    const src = d.list.length ? d.list : m.list;
    if (!src.length) return t(lang, 'No drivers found.', 'Aucun chauffeur.', 'Nta mushoferi ubonetse.', 'Hakuna madereva.', 'لا يوجد سائقون.');
    const lines = src.slice(0, 15).map((x: any) => `• ${x.name ?? (x.firstName + ' ' + x.lastName)} (${x.status ?? '—'}) — ${x.vehicle ?? x.plateNumber ?? '—'}`).join('\n');
    return `${t(lang,'Drivers','Chauffeurs','Abashoferi','Madereva','السائقون')} (${src.length}):\n${lines}`;
  }

  // ── GPS status ────────────────────────────────────────────────────────────
  if (/gps|tracker|installed|ibyinjijwe|imejengwa/i.test(p)) {
    const withGps    = v.list.filter((x: any) => x.gpsInstalled).length;
    const withoutGps = v.count - withGps;
    return t(lang,
      `GPS status: **${withGps}** vehicles have GPS installed, **${withoutGps}** do not.`,
      `GPS: **${withGps}** véhicules avec GPS, **${withoutGps}** sans GPS.`,
      `GPS: Imodoka **${withGps}** zifite GPS, **${withoutGps}** nta GPS.`,
      `GPS: Magari **${withGps}** yana GPS, **${withoutGps}** hayana GPS.`,
      `GPS: **${withGps}** مركبة بها جي بي إس، **${withoutGps}** بدون.`,
    );
  }

  // ── Alerts ────────────────────────────────────────────────────────────────
  if (/alert|alarme|akantu|tahadhari|تنبيه|إنذار/i.test(p)) {
    const al = ctx.activeAlerts ?? [];
    if (!al.length) return t(lang,'No active alerts.','Aucune alerte active.','Nta makuru mashya.','Hakuna tahadhari.','لا توجد تنبيهات نشطة.');
    const lines = al.slice(0, 8).map((x: any) => `• ${x.plate} — ${x.type} (${x.severity})`).join('\n');
    return `${t(lang,'Active alerts','Alertes actives','Amakuru ashya','Tahadhari za sasa','التنبيهات النشطة')} (${al.length}):\n${lines}`;
  }

  // ── Default fallback ──────────────────────────────────────────────────────
  return t(lang,
    `I can answer questions about your fleet. Try: "How many vehicles are active?", "Which drivers have debts?", "Show finance summary", "List vehicles", "GPS status".`,
    `Je peux répondre aux questions sur votre flotte. Essayez: "Combien de véhicules actifs?", "Résumé financier", "Liste des véhicules".`,
    `Nshobora gusubiza ibibazo ku imodoka. Gerageza: "Imodoka zingahe zirakora?", "Ni nde ufite imyenda?", "Incamake y'amafaranga".`,
    `Naweza kujibu maswali kuhusu meli yako. Jaribu: "Magari mangapi yanafanya kazi?", "Muhtasari wa fedha", "Orodha ya magari".`,
    `يمكنني الإجابة على أسئلة حول أسطولك. جرّب: "كم سيارة نشطة؟"، "ملخص مالي"، "قائمة المركبات".`,
  );
}

// ── Public API — used by aritcAi.service.ts ──────────────────────────────────

/**
 * Generate text — tries Ollama → Anthropic → Built-in, silently.
 * The `builtInContext` JSON string is passed so the rule engine can answer
 * even without an LLM.
 */
export async function generateAiText({ prompt, system, builtInContext = '{}' }: {
  prompt: string; system: string; builtInContext?: string;
}): Promise<string> {
  // Tier 1 — Ollama
  const ollamaResult = await generateWithOllama({ prompt, system });
  if (ollamaResult) return ollamaResult;

  // Tier 2 — Anthropic
  const anthropicResult = await generateWithAnthropic(prompt, system);
  if (anthropicResult) return anthropicResult;

  // Tier 3 — Built-in rule engine (always works)
  return generateWithBuiltIn(prompt, builtInContext);
}

/**
 * Generate JSON — tries Ollama → Anthropic → returns null (caller handles fallback).
 */
export async function generateAiJson({ prompt, system }: {
  prompt: string; system: string;
}): Promise<any | null> {
  const text = await generateWithOllama({ prompt, system, formatJson: true });
  if (text) {
    try { return JSON.parse(text); } catch {}
  }
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const Anthropic = (await import('@anthropic-ai/sdk')).default;
      const client    = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const r = await client.messages.create({
        model: process.env.ANTHROPIC_MODEL || 'claude-opus-4-5',
        max_tokens: 2000,
        system: `${system}\nReturn valid JSON only, no markdown.`,
        messages: [{ role: 'user', content: prompt }],
      });
      const raw = (r.content.find((p: any) => p.type === 'text') as any)?.text ?? '{}';
      return JSON.parse(raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim());
    } catch {}
  }
  return null;
}
