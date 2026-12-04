/**
 * ARTIC AI Provider — Three-tier automatic fallback
 *
 * 1. Ollama  (local LLM — llama3.2:3b or any configured model)
 * 2. Anthropic Claude  (cloud, only if ANTHROPIC_API_KEY is set)
 * 3. Built-in rule engine  (always available — precise intent matching + live DB data)
 *
 * The user NEVER sees any error or "offline" message.
 * Built-in engine uses strict intent classification — not broad regex — so it
 * always returns the right answer for the right question.
 */
import { exec } from 'child_process';

export type AiProviderLanguage = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

const OLLAMA_HOST  = process.env.OLLAMA_HOST  || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:3b';

// ── Ollama auto-start ─────────────────────────────────────────────────────────
let _startAttempted = false;
let _ollamaOk: boolean | null = null;
let _lastPing = 0;
const PING_TTL = 5 * 60 * 1000;

function tryStartOllama(): void {
  if (_startAttempted) return;
  _startAttempted = true;
  const cmd = process.platform === 'win32' ? 'start /B ollama serve' : 'ollama serve &';
  exec(cmd, (err) => {
    if (!err) {
      console.info('[ARTIC AI] Ollama auto-start triggered');
      setTimeout(() => { _ollamaOk = null; _startAttempted = false; }, 8000);
    }
  });
}
tryStartOllama();

export async function isLocalAiAvailable(): Promise<boolean> {
  const now = Date.now();
  if (_ollamaOk !== null && now - _lastPing < PING_TTL) return _ollamaOk;
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(2000) });
    _ollamaOk = r.ok; _lastPing = now;
    return _ollamaOk;
  } catch {
    _ollamaOk = false; _lastPing = now;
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
async function generateWithAnthropic(prompt: string, system: string): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const client    = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await client.messages.create({
      model:      process.env.ANTHROPIC_MODEL || 'claude-opus-4-5',
      max_tokens: 1400,
      system,
      messages:   [{ role: 'user', content: prompt }],
    });
    return r.content.filter((p: any) => p.type === 'text').map((p: any) => p.text).join('\n').trim() || null;
  } catch {
    return null;
  }
}

// ── Tier 3: Built-in rule engine ──────────────────────────────────────────────
// STRICT INTENT CLASSIFICATION — each intent has specific keywords it MUST match.
// The classifier scores each intent and picks the highest score.
// This prevents "how many drivers?" from matching the "debt" intent.

type Lang = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

function detectLang(text: string): Lang {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/\b(muraho|imodoka|umushoferi|amafaranga|imyenda|erekana|zingahe|uyu munsi|abashoferi|ibyangiritse|intambwe)\b/i.test(text)) return 'rw';
  if (/\b(habari|magari|dereva|malipo|gharama|leo|onyesha|mangapi|yanafanya|madereva|jumla)\b/i.test(text)) return 'sw';
  if (/\b(bonjour|véhicule|chauffeur|paiement|dépense|combien|affiche|conducteur|résumé)\b/i.test(text)) return 'fr';
  return 'en';
}

function pick(lang: Lang, map: Record<Lang, string>): string { return map[lang]; }

// ── Intent definitions — keyword sets that MUST all be present ────────────────
interface Intent {
  name: string;
  // ALL of these word-groups must match (each group: at least one word must match)
  require: RegExp[];
  // NONE of these may match (exclusions to prevent false positives)
  exclude?: RegExp[];
}

const INTENTS: Intent[] = [
  // Priority order matters — most specific first, most general last.
  // Each intent uses regex WITHOUT \b around plural forms to handle "drivers", "alerts" etc.

  // 1. Driver debts — specific: debt + driver (before driver_list to avoid false match)
  { name: 'driver_debt',
    require: [/debt|owe|unpaid|outstanding|imyenda|madeni|dettes|ديون/i,
              /drivers?|chauffeurs?|umushoferi|dereva|سائق|imyenda|madeni/i] },

  // 2. GPS status — explicit GPS keyword
  { name: 'gps_status',
    require: [/\bgps\b|tracker|tracking|satellite/i] },

  // 3. Finance summary
  { name: 'finance_summary',
    require: [/\b(finance|revenue|income|profit|loss|cash flow|financial|amafaranga yose|mapato|finances|مالي|دخل|ربح)\b/i] },

  // 4. Payment summary — payment + time word
  { name: 'payment_summary',
    require: [/payment|malipo|inkomoko|paiement|مدفوعات/i,
              /today|daily|leo|uyu munsi|اليوم|summary|muhtasari/i] },

  // 5. Maintenance
  { name: 'maintenance',
    require: [/maintenance|matengenezo|overdue.*service|due.*service|repair|workshop|garage/i,
              /vehicles?|magari|imodoka|سيار/i] },

  // 6. Alerts
  { name: 'alerts',
    require: [/\balerts?\b|alarm|warning|danger|tahadhari|alarme|تنبيه|إنذار/i] },

  // 7. Documents / compliance
  { name: 'documents',
    require: [/documents?|expir|insurance|licen[cs]e|permit|certificate|compliance/i] },

  // 8. Driver list / count (excludes debt)
  { name: 'driver_list',
    require: [/how many|list|show|all|count|total|combien|abashoferi|madereva|كم/i,
              /drivers?|chauffeurs?|umushoferi|dereva|سائق|abashoferi|madereva/i],
    exclude: [/debt|owe|unpaid|imyenda|madeni|dettes|ديون/i] },

  // 9. Vehicle list (explicit list command)
  { name: 'vehicle_list',
    require: [/\b(list|show|display|affiche|erekana|onyesha|قائمة|orodha)\b/i,
              /vehicles?|cars?|imodoka|magari|سيار/i],
    exclude: [/how many|count|combien|zingahe|mangapi|كم/i] },

  // 10. Vehicle status breakdown
  { name: 'vehicle_status',
    require: [/\b(active|inactive|available|offline|status|breakdown|zirakora|yanafanya)\b/i,
              /vehicles?|cars?|imodoka|magari|سيار/i],
    exclude: [/how many|count|combien|zingahe|mangapi|كم|عدد|drivers?|umushoferi/i] },

  // 11. Specific vehicle by plate
  { name: 'vehicle_detail',
    require: [/[A-Z]{2,3}\s?\d{3}\s?[A-Z]/i] },

  // 12. Vehicle count — MOST general, check last, excluded by driver/finance/gps subjects
  { name: 'vehicle_count',
    require: [/how many|count|total|combien|zingahe|mangapi|كم|overview|fleet size/i,
              /vehicles?|cars?|fleet|imodoka|magari|meli|سيار/i],
    exclude: [/drivers?|chauffeurs?|umushoferi|dereva|سائق|finance|revenue|income|gps|debt|alert/i] },
];

function classifyIntent(prompt: string): string {
  const p = prompt.toLowerCase();
  for (const intent of INTENTS) {
    const allMatch = intent.require.every(re => re.test(p));
    const noExclude = !intent.exclude?.some(re => re.test(p));
    if (allMatch && noExclude) return intent.name;
  }
  return 'unknown';
}

function fmt(n: number, cur: string): string {
  return `${cur} ${Number(n).toLocaleString()}`;
}

export function generateWithBuiltIn(prompt: string, contextJson: string): string {
  const lang = detectLang(prompt);
  const intent = classifyIntent(prompt);
  let ctx: any = {};
  try { ctx = JSON.parse(contextJson); } catch {}

  const v    = ctx.vehicles   ?? { count: 0, list: [] };
  const d    = ctx.drivers    ?? { count: 0, list: [] };
  const m    = ctx.motorcycleDrivers ?? { count: 0, list: [] };
  const fin  = ctx.finance    ?? null;
  const mfin = ctx.motoFinance ?? null;
  const org  = ctx.organisation ?? {};
  const cur  = org.currency ?? 'RWF';
  const team = ctx.teamMembers ?? null;

  switch (intent) {

    // ── Vehicle count ───────────────────────────────────────────────────────
    case 'vehicle_count': {
      const active = v.list.filter((x: any) => x.status === 'ACTIVE').length;
      const avail  = v.list.filter((x: any) => x.status === 'AVAILABLE').length;
      const maint  = v.list.filter((x: any) => x.status === 'MAINTENANCE').length;
      const offline= v.list.filter((x: any) => x.status === 'OFFLINE').length;
      const gps    = v.list.filter((x: any) => x.gpsInstalled).length;
      return pick(lang, {
        en: `Fleet overview: **${v.count} vehicles**\n• Active (in operation): ${active}\n• Available: ${avail}\n• In maintenance: ${maint}\n• Offline: ${offline}\n• GPS installed: ${gps}`,
        fr: `Vue d'ensemble: **${v.count} véhicules**\n• Actifs: ${active}\n• Disponibles: ${avail}\n• En maintenance: ${maint}\n• Hors ligne: ${offline}\n• GPS installé: ${gps}`,
        rw: `Imodoka zose: **${v.count}**\n• Zirakora: ${active}\n• Zihari: ${avail}\n• Maintenance: ${maint}\n• Offline: ${offline}\n• Zifite GPS: ${gps}`,
        sw: `Muhtasari wa meli: **${v.count} magari**\n• Yanafanya kazi: ${active}\n• Yanapatikana: ${avail}\n• Matengenezo: ${maint}\n• Nje ya mtandao: ${offline}\n• Yana GPS: ${gps}`,
        ar: `نظرة عامة على الأسطول: **${v.count} مركبة**\n• نشطة: ${active}\n• متاحة: ${avail}\n• في الصيانة: ${maint}\n• غير متصلة: ${offline}\n• مزودة بـ GPS: ${gps}`,
      });
    }

    // ── Driver list / count ─────────────────────────────────────────────────
    case 'driver_list': {
      const regularCount = d.count;
      const motoCount    = m.count;
      const total        = regularCount + motoCount;

      let lines = '';
      if (d.list.length) {
        lines += d.list.slice(0, 10).map((x: any) =>
          `• ${x.name} — ${x.status} — ${x.vehicle ?? 'No vehicle'}`
        ).join('\n');
      }
      if (m.list.length) {
        if (lines) lines += '\n';
        lines += m.list.slice(0, 10).map((x: any) =>
          `• ${x.firstName} ${x.lastName} — ${x.status} — ${x.plateNumber ?? 'No bike'}`
        ).join('\n');
      }

      if (!total) {
        return pick(lang, {
          en: 'No drivers registered yet.',
          fr: 'Aucun chauffeur enregistré.',
          rw: 'Nta mushoferi wanditswe.',
          sw: 'Hakuna madereva waliowekwa.',
          ar: 'لا يوجد سائقون مسجلون حتى الآن.',
        });
      }

      return pick(lang, {
        en: `Total drivers: **${total}** (${regularCount} regular + ${motoCount} motorcycle)\n${lines}`,
        fr: `Chauffeurs: **${total}** (${regularCount} réguliers + ${motoCount} moto)\n${lines}`,
        rw: `Abashoferi bose: **${total}** (${regularCount} basanzwe + ${motoCount} moto)\n${lines}`,
        sw: `Madereva wote: **${total}** (${regularCount} wa kawaida + ${motoCount} pikipiki)\n${lines}`,
        ar: `إجمالي السائقين: **${total}** (${regularCount} عادي + ${motoCount} دراجة نارية)\n${lines}`,
      });
    }

    // ── Driver debts ────────────────────────────────────────────────────────
    case 'driver_debt': {
      const debtors = m.list.filter((x: any) => (x.totalDebt ?? 0) > 0);
      if (!debtors.length) {
        return pick(lang, {
          en: '✅ No drivers have outstanding debts.',
          fr: '✅ Aucun chauffeur n\'a de dettes.',
          rw: '✅ Nta mushoferi ufite imyenda.',
          sw: '✅ Hakuna madereva wenye madeni.',
          ar: '✅ لا يوجد سائقون لديهم ديون.',
        });
      }
      const lines = debtors.slice(0, 15).map((x: any) =>
        `• ${x.firstName} ${x.lastName} (${x.plateNumber ?? '—'}): ${fmt(x.totalDebt, cur)}`
      ).join('\n');
      const total = debtors.reduce((s: number, x: any) => s + (x.totalDebt ?? 0), 0);
      return pick(lang, {
        en: `⚠️ ${debtors.length} driver(s) with outstanding debt:\n${lines}\n\nTotal owed: **${fmt(total, cur)}**`,
        fr: `⚠️ ${debtors.length} chauffeur(s) avec dettes:\n${lines}\n\nTotal dû: **${fmt(total, cur)}**`,
        rw: `⚠️ Abashoferi ${debtors.length} bafite imyenda:\n${lines}\n\nIngano yose: **${fmt(total, cur)}**`,
        sw: `⚠️ Madereva ${debtors.length} wenye madeni:\n${lines}\n\nJumla: **${fmt(total, cur)}**`,
        ar: `⚠️ ${debtors.length} سائق لديهم ديون:\n${lines}\n\nالإجمالي: **${fmt(total, cur)}**`,
      });
    }

    // ── Payment summary ─────────────────────────────────────────────────────
    case 'payment_summary': {
      if (!mfin) {
        return pick(lang, {
          en: 'No payment data available yet.',
          fr: 'Aucune donnée de paiement disponible.',
          rw: 'Nta makuru y\'ubwishyu abonetse.',
          sw: 'Hakuna data ya malipo bado.',
          ar: 'لا تتوفر بيانات الدفع حتى الآن.',
        });
      }
      const pct = mfin.totalExpected > 0
        ? Math.round((mfin.totalCollected / mfin.totalExpected) * 100) : 0;
      return pick(lang, {
        en: `📊 Daily collection summary:\n• Collected: **${fmt(mfin.totalCollected, cur)}**\n• Expected: ${fmt(mfin.totalExpected, cur)}\n• Rate: ${pct}%`,
        fr: `📊 Résumé de collecte:\n• Collecté: **${fmt(mfin.totalCollected, cur)}**\n• Attendu: ${fmt(mfin.totalExpected, cur)}\n• Taux: ${pct}%`,
        rw: `📊 Incamake y'ubwishyu:\n• Yakiriwe: **${fmt(mfin.totalCollected, cur)}**\n• Yateganijwe: ${fmt(mfin.totalExpected, cur)}\n• %: ${pct}%`,
        sw: `📊 Muhtasari wa ukusanyaji:\n• Iliyokusanywa: **${fmt(mfin.totalCollected, cur)}**\n• Inayotarajiwa: ${fmt(mfin.totalExpected, cur)}\n• Kiwango: ${pct}%`,
        ar: `📊 ملخص التحصيل اليومي:\n• المُحصَّل: **${fmt(mfin.totalCollected, cur)}**\n• المتوقع: ${fmt(mfin.totalExpected, cur)}\n• النسبة: ${pct}%`,
      });
    }

    // ── Finance summary ─────────────────────────────────────────────────────
    case 'finance_summary': {
      if (!fin) {
        return pick(lang, {
          en: 'Finance data is not available for your role.',
          fr: 'Les données financières ne sont pas disponibles.',
          rw: 'Amakuru y\'amafaranga ntaboneka.',
          sw: 'Data ya fedha haipatikani.',
          ar: 'بيانات المالية غير متاحة.',
        });
      }
      const net = (fin.totalIncome ?? 0) - (fin.totalExpenses ?? 0);
      return pick(lang, {
        en: `💰 Finance summary:\n• Total income: ${fmt(fin.totalIncome ?? 0, cur)}\n• Total expenses: ${fmt(fin.totalExpenses ?? 0, cur)}\n• Net: **${fmt(net, cur)}** ${net >= 0 ? '✅ profit' : '⚠️ loss'}`,
        fr: `💰 Résumé financier:\n• Revenus: ${fmt(fin.totalIncome ?? 0, cur)}\n• Dépenses: ${fmt(fin.totalExpenses ?? 0, cur)}\n• Net: **${fmt(net, cur)}** ${net >= 0 ? '✅ bénéfice' : '⚠️ perte'}`,
        rw: `💰 Incamake y'amafaranga:\n• Inkomoko: ${fmt(fin.totalIncome ?? 0, cur)}\n• Ibyakoreshejwe: ${fmt(fin.totalExpenses ?? 0, cur)}\n• Isigaye: **${fmt(net, cur)}** ${net >= 0 ? '✅' : '⚠️'}`,
        sw: `💰 Muhtasari wa fedha:\n• Mapato: ${fmt(fin.totalIncome ?? 0, cur)}\n• Gharama: ${fmt(fin.totalExpenses ?? 0, cur)}\n• Faida: **${fmt(net, cur)}** ${net >= 0 ? '✅' : '⚠️'}`,
        ar: `💰 ملخص مالي:\n• الدخل: ${fmt(fin.totalIncome ?? 0, cur)}\n• المصروفات: ${fmt(fin.totalExpenses ?? 0, cur)}\n• الصافي: **${fmt(net, cur)}** ${net >= 0 ? '✅ ربح' : '⚠️ خسارة'}`,
      });
    }

    // ── Vehicle list ────────────────────────────────────────────────────────
    case 'vehicle_list': {
      if (!v.list.length) {
        return pick(lang, {
          en: 'No vehicles registered.',
          fr: 'Aucun véhicule enregistré.',
          rw: 'Nta modoka yanditswe.',
          sw: 'Hakuna magari yaliyosajiliwa.',
          ar: 'لا توجد مركبات مسجلة.',
        });
      }
      const lines = v.list.slice(0, 15).map((x: any, i: number) =>
        `${i + 1}. ${x.licensePlate} — ${x.name} [${x.status}]${x.gpsInstalled ? ' 📡' : ''}`
      ).join('\n');
      const more = v.count > 15 ? `\n… and ${v.count - 15} more` : '';
      return pick(lang, {
        en: `🚗 Vehicles (${v.count}):\n${lines}${more}`,
        fr: `🚗 Véhicules (${v.count}):\n${lines}${more}`,
        rw: `🚗 Imodoka (${v.count}):\n${lines}${more}`,
        sw: `🚗 Magari (${v.count}):\n${lines}${more}`,
        ar: `🚗 المركبات (${v.count}):\n${lines}${more}`,
      });
    }

    // ── GPS status ──────────────────────────────────────────────────────────
    case 'gps_status': {
      const withGps    = v.list.filter((x: any) => x.gpsInstalled || x.gpsDevice).length;
      const withoutGps = v.count - withGps;
      const gpsVehicles = v.list.filter((x: any) => x.gpsInstalled || x.gpsDevice)
        .slice(0, 10).map((x: any) => `• ${x.licensePlate} — ${x.name}`).join('\n');
      return pick(lang, {
        en: `📡 GPS status:\n• **${withGps}** vehicles have GPS installed\n• **${withoutGps}** vehicles have no GPS\n${gpsVehicles ? '\nVehicles with GPS:\n' + gpsVehicles : ''}`,
        fr: `📡 GPS:\n• **${withGps}** véhicules avec GPS\n• **${withoutGps}** sans GPS`,
        rw: `📡 GPS:\n• Imodoka **${withGps}** zifite GPS\n• Imodoka **${withoutGps}** nta GPS\n${gpsVehicles}`,
        sw: `📡 GPS:\n• Magari **${withGps}** yana GPS\n• Magari **${withoutGps}** hayana GPS`,
        ar: `📡 حالة GPS:\n• **${withGps}** مركبة بها جهاز GPS\n• **${withoutGps}** بدون GPS`,
      });
    }

    // ── Vehicle status breakdown ────────────────────────────────────────────
    case 'vehicle_status': {
      const groups: Record<string, any[]> = {};
      v.list.forEach((x: any) => {
        groups[x.status] = groups[x.status] ?? [];
        groups[x.status].push(x);
      });
      const lines = Object.entries(groups).map(([s, arr]) =>
        `• ${s}: ${arr.length} vehicle(s)`
      ).join('\n');
      return pick(lang, {
        en: `Vehicle status breakdown:\n${lines}`,
        fr: `Statut des véhicules:\n${lines}`,
        rw: `Imiterere y'imodoka:\n${lines}`,
        sw: `Hali ya magari:\n${lines}`,
        ar: `تفاصيل حالة المركبات:\n${lines}`,
      });
    }

    // ── Alerts ──────────────────────────────────────────────────────────────
    case 'alerts': {
      const al = ctx.activeAlerts ?? [];
      if (!al.length) {
        return pick(lang, {
          en: '✅ No active alerts.',
          fr: '✅ Aucune alerte active.',
          rw: '✅ Nta makuru mashya.',
          sw: '✅ Hakuna tahadhari za sasa.',
          ar: '✅ لا توجد تنبيهات نشطة.',
        });
      }
      const lines = al.slice(0, 10).map((x: any) =>
        `• ${x.plate} — ${x.type} [${x.severity}]`
      ).join('\n');
      return pick(lang, {
        en: `🚨 ${al.length} active alert(s):\n${lines}`,
        fr: `🚨 ${al.length} alerte(s):\n${lines}`,
        rw: `🚨 Amakuru ${al.length}:\n${lines}`,
        sw: `🚨 Tahadhari ${al.length}:\n${lines}`,
        ar: `🚨 ${al.length} تنبيه نشط:\n${lines}`,
      });
    }

    // ── Documents / compliance ──────────────────────────────────────────────
    case 'documents': {
      const exp = ctx.expiringDocuments ?? [];
      if (!exp.length) {
        return pick(lang, {
          en: '✅ No documents expiring in the next 30 days.',
          fr: '✅ Aucun document n\'expire dans les 30 prochains jours.',
          rw: '✅ Nta nyandiko zegereje kurangira mu minsi 30.',
          sw: '✅ Hakuna hati zinazoisha muda ndani ya siku 30.',
          ar: '✅ لا توجد وثائق تنتهي صلاحيتها خلال 30 يوماً.',
        });
      }
      const lines = exp.slice(0, 10).map((x: any) =>
        `• ${x.label} (${x.ownerType}) — expires ${x.expiresAt?.slice(0, 10) ?? '—'}`
      ).join('\n');
      return pick(lang, {
        en: `⚠️ ${exp.length} document(s) expiring soon:\n${lines}`,
        fr: `⚠️ ${exp.length} document(s) expirant bientôt:\n${lines}`,
        rw: `⚠️ Inyandiko ${exp.length} zegereje kurangira:\n${lines}`,
        sw: `⚠️ Hati ${exp.length} zinaisha muda hivi karibuni:\n${lines}`,
        ar: `⚠️ ${exp.length} وثيقة تنتهي قريباً:\n${lines}`,
      });
    }

    // ── Maintenance ─────────────────────────────────────────────────────────
    case 'maintenance': {
      const inMaint = v.list.filter((x: any) => x.status === 'MAINTENANCE');
      if (!inMaint.length) {
        return pick(lang, {
          en: 'No vehicles are currently in maintenance.',
          fr: 'Aucun véhicule en maintenance.',
          rw: 'Nta modoka iri mu maintenance.',
          sw: 'Hakuna magari yaliyopo matengenezo.',
          ar: 'لا توجد مركبات في الصيانة حالياً.',
        });
      }
      const lines = inMaint.map((x: any) => `• ${x.licensePlate} — ${x.name}`).join('\n');
      return pick(lang, {
        en: `🔧 ${inMaint.length} vehicle(s) in maintenance:\n${lines}`,
        fr: `🔧 ${inMaint.length} véhicule(s) en maintenance:\n${lines}`,
        rw: `🔧 Imodoka ${inMaint.length} iri mu maintenance:\n${lines}`,
        sw: `🔧 Magari ${inMaint.length} yaliyopo matengenezo:\n${lines}`,
        ar: `🔧 ${inMaint.length} مركبة في الصيانة:\n${lines}`,
      });
    }

    // ── Vehicle detail by plate ─────────────────────────────────────────────
    case 'vehicle_detail': {
      // Extract plate from prompt
      const plateMatch = prompt.match(/\b([A-Z]{2,3}\s?\d{3}\s?[A-Z])\b/i);
      if (plateMatch) {
        const plate = plateMatch[1].toUpperCase();
        const vehicle = v.list.find((x: any) =>
          x.licensePlate.replace(/\s/g,'').toUpperCase() === plate.replace(/\s/g,'').toUpperCase()
        );
        if (vehicle) {
          return pick(lang, {
            en: `🚗 ${vehicle.licensePlate} — ${vehicle.name}\n• Status: ${vehicle.status}\n• Type: ${vehicle.vehicleClass}\n• Make: ${vehicle.manufacturer} ${vehicle.model} ${vehicle.year}\n• GPS: ${vehicle.gpsInstalled ? '✅ Installed' : '❌ Not installed'}\n• Engine locked: ${vehicle.engineLocked ? '🔒 Yes' : '🔓 No'}`,
            fr: `🚗 ${vehicle.licensePlate} — ${vehicle.name}\n• Statut: ${vehicle.status}\n• GPS: ${vehicle.gpsInstalled ? '✅' : '❌'}`,
            rw: `🚗 ${vehicle.licensePlate} — ${vehicle.name}\n• Imiterere: ${vehicle.status}\n• GPS: ${vehicle.gpsInstalled ? '✅' : '❌'}`,
            sw: `🚗 ${vehicle.licensePlate} — ${vehicle.name}\n• Hali: ${vehicle.status}\n• GPS: ${vehicle.gpsInstalled ? '✅' : '❌'}`,
            ar: `🚗 ${vehicle.licensePlate} — ${vehicle.name}\n• الحالة: ${vehicle.status}\n• GPS: ${vehicle.gpsInstalled ? '✅' : '❌'}`,
          });
        }
      }
      return pick(lang, {
        en: 'Vehicle not found. Please provide the exact plate number.',
        fr: 'Véhicule introuvable. Fournissez la plaque exacte.',
        rw: 'Nta modoka ibonetse. Tanga plaque nyayo.',
        sw: 'Gari halijapatikana. Toa nambari sahihi ya usajili.',
        ar: 'لم يتم العثور على المركبة. يرجى تقديم رقم اللوحة الدقيق.',
      });
    }

    // ── Unknown — helpful suggestions ───────────────────────────────────────
    default: {
      // Build a helpful summary of what we know
      const summary: string[] = [];
      if (v.count)  summary.push(pick(lang, { en:`${v.count} vehicles`, fr:`${v.count} véhicules`, rw:`imodoka ${v.count}`, sw:`magari ${v.count}`, ar:`${v.count} مركبة` }));
      if (d.count + m.count > 0) summary.push(pick(lang, { en:`${d.count + m.count} drivers`, fr:`${d.count + m.count} chauffeurs`, rw:`abashoferi ${d.count + m.count}`, sw:`madereva ${d.count + m.count}`, ar:`${d.count + m.count} سائق` }));

      const contextHint = summary.length
        ? pick(lang, { en:`I have data on: ${summary.join(', ')}.`, fr:`J'ai des données sur: ${summary.join(', ')}.`, rw:`Mfite amakuru kuri: ${summary.join(', ')}.`, sw:`Nina data kuhusu: ${summary.join(', ')}.`, ar:`لدي بيانات حول: ${summary.join(', ')}.` })
        : '';

      return pick(lang, {
        en: `${contextHint}\n\nI can answer questions like:\n• "How many vehicles are active?"\n• "How many drivers do we have?"\n• "Which drivers have outstanding debt?"\n• "Show finance summary"\n• "List all vehicles"\n• "GPS status"\n• "Any active alerts?"\n• "Vehicles in maintenance?"`,
        fr: `${contextHint}\n\nJe peux répondre à:\n• "Combien de véhicules actifs?"\n• "Combien de chauffeurs?"\n• "Quels chauffeurs ont des dettes?"\n• "Résumé financier"`,
        rw: `${contextHint}\n\nNshobora gusubiza:\n• "Imodoka zingahe zirakora?"\n• "Abashoferi bangahe twadukanye?"\n• "Ni nde ufite imyenda?"\n• "Incamake y'amafaranga"`,
        sw: `${contextHint}\n\nNaweza kujibu:\n• "Magari mangapi yanafanya kazi?"\n• "Tuna madereva wangapi?"\n• "Madereva wapi wana madeni?"\n• "Muhtasari wa fedha"`,
        ar: `${contextHint}\n\nيمكنني الإجابة على:\n• "كم سيارة نشطة؟"\n• "كم عدد السائقين؟"\n• "من السائقون المدينون؟"\n• "ملخص مالي"`,
      });
    }
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function generateAiText({ prompt, system, builtInContext = '{}', originalPrompt = '' }: {
  prompt: string; system: string; builtInContext?: string; originalPrompt?: string;
}): Promise<string> {
  const ollamaResult = await generateWithOllama({ prompt, system });
  if (ollamaResult) return ollamaResult;

  const anthropicResult = await generateWithAnthropic(prompt, system);
  if (anthropicResult) return anthropicResult;

  // For the built-in engine, use the ORIGINAL user question (not the full LLM prompt
  // which includes context JSON — that would cause wrong intent classification)
  return generateWithBuiltIn(originalPrompt || prompt, builtInContext);
}

export async function generateAiJson({ prompt, system }: {
  prompt: string; system: string;
}): Promise<any | null> {
  const text = await generateWithOllama({ prompt, system, formatJson: true });
  if (text) { try { return JSON.parse(text); } catch {} }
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
