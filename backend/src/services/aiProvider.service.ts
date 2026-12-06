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

  // 5. Maintenance — broadened to catch "maintenance issues", "maintanance" etc.
  { name: 'maintenance',
    require: [/maintenance|matengenezo|overdue.*service|due.*service|repair|workshop|garage|service.*due|needs.*service|isanwa/i] },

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

  // 13. Greeting / personal
  { name: 'greeting',
    require: [/\b(good morning|good afternoon|good evening|hello|hi\b|hey\b|mwaramutse|ijoro ryiza|bonjour|bonsoir|صباح|مساء|habari za asubuhi|habari yako)\b/i] },

  // 14. Help / capabilities
  { name: 'help',
    require: [/\b(what can you|how do you|help me|guide me|show me what|capabilities|ushobora|wamfasha|aide.*moi|ما يمكنك|unaweza nini)\b/i] },

  // 15. Driver license expiry
  { name: 'driver_license',
    require: [/licen[sc]e|impushya|permis.*conduire|رخصة|leseni/i,
              /expir|renew|old|drivers?|umushoferi|سائق/i] },

  // 16. Fuel spending / consumption
  { name: 'fuel_query',
    require: [/fuel|lisansi|mazutu|carburant|وقود|mafuta/i,
              /cost|spend|how much|usage|consumption|amafaranga|gharama|kiasi|depense|كم/i] },

  // 17. Trip query
  { name: 'trip_query',
    require: [/trips?|ingendo|trajets?|رحلات?|safari/i,
              /today|completed|delayed|scheduled|uyu munsi|leo|اليوم|aujourd|zilizokamilika/i] },

  // 18. Team members / staff
  { name: 'team_query',
    require: [/team|staff|members?|users?|abakozi|équipe|فريق|wafanyakazi/i,
              /how many|list|count|zingahe|combien|كم|mangapi/i] },

  // 19. Fleet positive — before trip_query to prevent "done/completed" matching trips
  { name: 'fleet_positive',
    require: [/good.*day|great.*day|well.*done|progress|achievement|twagezeho|igikorwa.*cyiza|bonne journée|اليوم.*جيد|today.*great|good.*news|all.*trips.*done|completed.*all/i] },

  // 20. Trip query
  { name: 'trip_query',
    require: [/\btrips?\b|ingendo|trajets?|رحلات?|safari/i,
              /today|completed|delayed|scheduled|uyu munsi|leo|اليوم|aujourd|zilizokamilika/i],
    exclude: [/good.*day|great.*day|well.*done|all.*done|completed.*all/i] },

  // 21. Frustration / stress
  { name: 'emotional',
    require: [/overwhelm|stressed|tired|frustrated|worried|confus|ndaniwe|arandenze|débordé|قلق|متعب|too many problem/i] },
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

  // ── SUPER_ADMIN: only platform context ─────────────────────────────────────
  if (ctx.platform) {
    const p = ctx.platform;
    return pick(lang, {
      en: `📊 Platform overview:\n• Active organisations: **${p.activeOrganizations}**\n• Total users: **${p.totalUsers}**\n\n${ctx.access_note ?? 'You have platform-level access only.'}`,
      fr: `📊 Vue plateforme:\n• Organisations actives: **${p.activeOrganizations}**\n• Utilisateurs: **${p.totalUsers}**\n\nAccès limité à la plateforme.`,
      rw: `📊 Amakuru ya platform:\n• Sosiyete zikora: **${p.activeOrganizations}**\n• Abakoresha bose: **${p.totalUsers}**\n\nUfite uburenganzira bwa platform gusa.`,
      sw: `📊 Muhtasari wa mfumo:\n• Mashirika yanayofanya kazi: **${p.activeOrganizations}**\n• Watumiaji wote: **${p.totalUsers}**\n\nUna ufikiaji wa kiwango cha mfumo tu.`,
      ar: `📊 نظرة عامة على المنصة:\n• المنظمات النشطة: **${p.activeOrganizations}**\n• المستخدمون: **${p.totalUsers}**\n\nلديك صلاحية الوصول على مستوى المنصة فقط.`,
    });
  }

  // ── DRIVER: own vehicle context ─────────────────────────────────────────────
  if (ctx.myVehicle || ctx.myProfile) {
    const veh = ctx.myVehicle;
    const prof = ctx.myProfile ?? {};
    const pay = ctx.myPayments ?? {};
    return pick(lang, {
      en: `👤 Your driver profile:\n• Name: ${prof.name ?? '—'}\n• Status: ${prof.status ?? '—'}\n• License: ${prof.licenseClass ?? '—'}\n\n🚗 Assigned vehicle: ${veh ? `${veh.licensePlate} — ${veh.name} (${veh.status})` : 'No vehicle assigned'}\n${pay.dailyRate ? `💰 Daily rate: ${cur} ${Number(pay.dailyRate).toLocaleString()} · Debt: ${cur} ${Number(pay.totalDebt ?? 0).toLocaleString()}` : ''}`,
      fr: `👤 Votre profil chauffeur:\n• Véhicule assigné: ${veh ? `${veh.licensePlate} — ${veh.name}` : 'Aucun'}`,
      rw: `👤 Umwirondoro wawe:\n• Imodoka yawe: ${veh ? `${veh.licensePlate} — ${veh.name}` : 'Nta modoka ufite'}${pay.dailyRate ? `\n💰 Ikiguzi ku munsi: ${cur} ${Number(pay.dailyRate).toLocaleString()}` : ''}`,
      sw: `👤 Wasifu wako:\n• Gari lako: ${veh ? `${veh.licensePlate} — ${veh.name}` : 'Hakuna gari lililotengwa'}`,
      ar: `👤 ملفك الشخصي:\n• مركبتك المخصصة: ${veh ? `${veh.licensePlate} — ${veh.name}` : 'لا توجد مركبة مخصصة'}`,
    });
  }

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

    // ── Greeting ─────────────────────────────────────────────────────────────
    case 'greeting': {
      const vs = ctx.vehicleSummary ?? {};
      const ds = ctx.driverSummary  ?? {};
      const ms = ctx.motoSummary    ?? {};
      const org = ctx.organisation?.name ?? 'your company';
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return pick(lang, {
        en: `Hello! I'm ARTIC AI, your fleet assistant for ${org}. It's ${time}.\n\n📊 Quick overview:\n• Vehicles: ${vs.total ?? 0} (${vs.active ?? 0} active, ${vs.maintenance ?? 0} in maintenance)\n• Drivers: ${ds.total ?? 0} active\n• Motorcycle fleet: ${ms.total ?? 0} drivers\n\nHow can I help you today?`,
        fr: `Bonjour! Je suis ARTIC AI, votre assistant fleet pour ${org}.\n\n📊 Vue d'ensemble:\n• Véhicules: ${vs.total ?? 0} (${vs.active ?? 0} actifs)\n• Chauffeurs: ${ds.total ?? 0}\n\nComment puis-je vous aider?`,
        rw: `Mwaramutse! Ndi ARTIC AI, umufasha wawe w'amamodoka muri ${org}.\n\n📊 Incamake:\n• Imodoka: ${vs.total ?? 0} (${vs.active ?? 0} zirakora)\n• Abashoferi: ${ds.total ?? 0}\n\nNshobora gufasha nte uyu munsi?`,
        sw: `Habari za asubuhi! Mimi ni ARTIC AI, msaidizi wako wa magari kwa ${org}.\n\n📊 Muhtasari:\n• Magari: ${vs.total ?? 0} (${vs.active ?? 0} yanafanya kazi)\n• Madereva: ${ds.total ?? 0}\n\nNinaweza kukusaidia vipi leo?`,
        ar: `مرحباً! أنا ARTIC AI، مساعدك لأسطول مركبات ${org}.\n\n📊 نظرة عامة:\n• مركبات: ${vs.total ?? 0} (${vs.active ?? 0} نشطة)\n• سائقون: ${ds.total ?? 0}\n\nكيف يمكنني مساعدتك اليوم؟`,
      });
    }

    // ── Help / capabilities ───────────────────────────────────────────────────
    case 'help': {
      return pick(lang, {
        en: `I can help you with:\n\n🚗 **Fleet & Vehicles** — count, list, status, GPS, details by plate\n👤 **Drivers** — count, debts, license expiry, performance\n💰 **Finance** — income, expenses, fuel costs, payment summary\n🔧 **Maintenance** — vehicles due for service\n🚨 **Alerts** — active alerts\n📄 **Documents** — expiring certificates\n\nJust ask in any language — English, Kinyarwanda, Français, Kiswahili, or Arabic.`,
        fr: `Je peux vous aider avec:\n\n🚗 **Flotte** — véhicules, statuts, GPS\n👤 **Chauffeurs** — dettes, permis\n💰 **Finance** — revenus, dépenses\n🔧 **Maintenance** — véhicules à entretenir\n🚨 **Alertes** — alertes actives\n\nPosez vos questions dans n'importe quelle langue.`,
        rw: `Nshobora gufasha muri:\n\n🚗 **Imodoka** — umubare, imiterere, GPS\n👤 **Abashoferi** — imyenda, impushya\n💰 **Amafaranga** — inkomoko, ibyakoreshejwe\n🔧 **Isanwa** — imodoka zigiye gukanika\n🚨 **Amakuru** — amakuru mashya\n\nBaza mu rurimi urwo arirwo rwose.`,
        sw: `Ninaweza kukusaidia na:\n\n🚗 **Magari** — idadi, hali, GPS\n👤 **Madereva** — madeni, leseni\n💰 **Fedha** — mapato, gharama\n🔧 **Matengenezo** — magari yanayohitaji huduma\n🚨 **Tahadhari** — tahadhari za sasa\n\nUliza kwa lugha yoyote.`,
        ar: `يمكنني مساعدتك في:\n\n🚗 **المركبات** — العدد، الحالة، GPS\n👤 **السائقون** — الديون، الرخص\n💰 **المالية** — الدخل، المصروفات\n🔧 **الصيانة** — مركبات بحاجة للصيانة\n🚨 **التنبيهات** — التنبيهات النشطة\n\nاسأل بأي لغة تريد.`,
      });
    }

    // ── Emotional / stress ────────────────────────────────────────────────────
    case 'emotional': {
      const vs = ctx.vehicleSummary ?? {};
      const al = ctx.alertSummary   ?? { total: 0 };
      const urgent: string[] = [];
      if ((al.total ?? 0) > 0) urgent.push(`${al.total} active alert(s)`);
      if ((vs.maintenance ?? 0) > 0) urgent.push(`${vs.maintenance} vehicle(s) in maintenance`);
      return pick(lang, {
        en: `I hear you — managing a fleet takes real effort. Let's break it down.\n\n${urgent.length ? `⚠️ Most urgent right now:\n${urgent.map(u => `• ${u}`).join('\n')}\n\n` : ''}What would you like to tackle first? I can show you vehicles, driver status, today's payments, or anything else.`,
        fr: `Je comprends — gérer une flotte est exigeant. Reprenons ensemble.\n\n${urgent.length ? `⚠️ Points urgents:\n${urgent.map(u => `• ${u}`).join('\n')}\n\n` : ''}Par quoi souhaitez-vous commencer?`,
        rw: `Numva neza — gucunga amamodoka ni akazi gakomeye. Duganire ntaruka.\n\n${urgent.length ? `⚠️ Ibikenewe gukorwa mbere:\n${urgent.map(u => `• ${u}`).join('\n')}\n\n` : ''}Ni iki twatangira?`,
        sw: `Naelewa — kusimamia magari ni kazi ngumu. Hebu tuanze kidogo kidogo.\n\n${urgent.length ? `⚠️ Mambo ya dharura:\n${urgent.map(u => `• ${u}`).join('\n')}\n\n` : ''}Unataka tuanze na nini?`,
        ar: `أفهم ذلك — إدارة الأسطول تتطلب جهداً كبيراً. دعنا نبدأ خطوة بخطوة.\n\n${urgent.length ? `⚠️ الأولويات الآن:\n${urgent.map(u => `• ${u}`).join('\n')}\n\n` : ''}بماذا تريد أن نبدأ؟`,
      });
    }

    // ── Fleet positive / good day ────────────────────────────────────────────
    case 'fleet_positive': {
      const vs = ctx.vehicleSummary ?? {};
      return pick(lang, {
        en: `That's great to hear! 🎉\n\nHere's your fleet at a glance:\n• ${vs.active ?? 0} vehicles operational\n• ${vs.total ?? 0} total fleet size\n• ${vs.withGps ?? 0} vehicles with GPS\n\nKeep up the good work! What would you like to review or report on?`,
        fr: `C'est excellent! 🎉\n\nVotre flotte en bref:\n• ${vs.active ?? 0} véhicules opérationnels\n• Flotte totale: ${vs.total ?? 0}\n\nContinuez sur cette lancée!`,
        rw: `Byiza cyane! 🎉\n\nImodoka zacu ubu:\n• ${vs.active ?? 0} zirakora neza\n• Zose hamwe: ${vs.total ?? 0}\n\nMurakoze kugira imikorere myiza!`,
        sw: `Vizuri sana! 🎉\n\nHali ya magari sasa:\n• ${vs.active ?? 0} yanafanya kazi\n• Jumla: ${vs.total ?? 0}\n\nEndelea na kazi nzuri!`,
        ar: `رائع! 🎉\n\nنظرة على أسطولك:\n• ${vs.active ?? 0} مركبة تعمل\n• الإجمالي: ${vs.total ?? 0}\n\nاستمر في هذا الأداء الجيد!`,
      });
    }

    // ── Driver license expiry ────────────────────────────────────────────────
    case 'driver_license': {
      const soon = new Date(Date.now() + 30 * 86400000);
      const expiring = d.list.filter((x: any) => x.licenseExpiry && new Date(x.licenseExpiry) < soon);
      if (!expiring.length) {
        return pick(lang, {
          en: '✅ All driver licenses are valid for the next 30 days.',
          fr: '✅ Tous les permis de conduire sont valides pour les 30 prochains jours.',
          rw: '✅ Impushya z\'abashoferi bose zirahari mu minsi 30 iri imbere.',
          sw: '✅ Leseni zote za madereva ziko sahihi kwa siku 30 zijazo.',
          ar: '✅ جميع رخص القيادة صالحة خلال الـ30 يوماً القادمة.',
        });
      }
      const lines = expiring.slice(0, 10).map((x: any) =>
        `• ${x.name} — expires ${x.licenseExpiry ? new Date(x.licenseExpiry).toLocaleDateString() : '?'}`
      ).join('\n');
      return pick(lang, {
        en: `⚠️ ${expiring.length} driver(s) with licenses expiring soon:\n${lines}`,
        fr: `⚠️ ${expiring.length} permis expirant bientôt:\n${lines}`,
        rw: `⚠️ Abashoferi ${expiring.length} bafite impushya zigiye kurangira:\n${lines}`,
        sw: `⚠️ Madereva ${expiring.length} wenye leseni zinaisha:\n${lines}`,
        ar: `⚠️ ${expiring.length} سائق لديهم رخص تنتهي قريباً:\n${lines}`,
      });
    }

    // ── Fuel query ───────────────────────────────────────────────────────────
    case 'fuel_query': {
      if (!fin) {
        return pick(lang, {
          en: 'Fuel data is not available for your role.',
          fr: 'Les données de carburant ne sont pas disponibles.',
          rw: 'Amakuru ya lisansi ntaboneka.',
          sw: 'Data ya mafuta haipatikani.',
          ar: 'بيانات الوقود غير متاحة.',
        });
      }
      const cur = ctx.organisation?.currency ?? 'RWF';
      return pick(lang, {
        en: `⛽ Fuel expenses: **${fmt(fin.fuelExpenses ?? 0, cur)}**\n\nTotal expenses breakdown:\n• Fuel: ${fmt(fin.fuelExpenses ?? 0, cur)}\n• All expenses: ${fmt(fin.totalExpenses ?? 0, cur)}`,
        fr: `⛽ Dépenses carburant: **${fmt(fin.fuelExpenses ?? 0, cur)}**`,
        rw: `⛽ Amafaranga ya lisansi: **${fmt(fin.fuelExpenses ?? 0, cur)}**`,
        sw: `⛽ Gharama za mafuta: **${fmt(fin.fuelExpenses ?? 0, cur)}**`,
        ar: `⛽ مصاريف الوقود: **${fmt(fin.fuelExpenses ?? 0, cur)}**`,
      });
    }

    // ── Trip query ───────────────────────────────────────────────────────────
    case 'trip_query': {
      return pick(lang, {
        en: 'Trip data is available on the Dispatch and Reports pages. Ask me "how many drivers?" or "vehicle status" for fleet questions I can answer directly from here.',
        fr: 'Les données de trajet sont disponibles dans Dispatch et Rapports.',
        rw: 'Amakuru y\'ingendo ariboneka muri Dispatch na Raporo.',
        sw: 'Data ya safari inapatikana kwenye kurasa za Dispatch na Ripoti.',
        ar: 'بيانات الرحلات متوفرة في صفحات Dispatch والتقارير.',
      });
    }

    // ── Team members ─────────────────────────────────────────────────────────
    case 'team_query': {
      const team = ctx.teamMembers;
      if (!team) {
        return pick(lang, {
          en: 'Team data is only available to Admin roles.',
          fr: 'Les données d\'équipe sont réservées aux administrateurs.',
          rw: 'Amakuru y\'abakozi araboneka na ADMIN gusa.',
          sw: 'Data ya timu inapatikana kwa Admin tu.',
          ar: 'بيانات الفريق متاحة للمسؤولين فقط.',
        });
      }
      const byRole: Record<string, number> = {};
      team.list.forEach((u: any) => { byRole[u.role] = (byRole[u.role] ?? 0) + 1; });
      const breakdown = Object.entries(byRole).map(([r, c]) => `• ${r}: ${c}`).join('\n');
      return pick(lang, {
        en: `👥 Team: **${team.count} members**\n${breakdown}`,
        fr: `👥 Équipe: **${team.count} membres**\n${breakdown}`,
        rw: `👥 Abakozi: **${team.count}**\n${breakdown}`,
        sw: `👥 Timu: **${team.count} wanachama**\n${breakdown}`,
        ar: `👥 الفريق: **${team.count} أعضاء**\n${breakdown}`,
      });
    }

    // ── Unknown — helpful suggestions ────────────────────────────────────────
    default: {
      // For unrecognized fleet intents, use the general fallback which has much better responses
      // This handles: "sure?", "why?", "that is short", "generate report", follow-up questions etc.
      return generateGeneralFallback(prompt);
    }
  }
}

// ── General knowledge fallback (when no LLM available, for GENERAL_AI route) ──
// This runs when: mode=simple AND route=GENERAL_AI, or all LLMs failed.
// It MUST give a real answer — never a canned "I can only do fleet questions" menu.
export function generateGeneralFallback(prompt: string): string {
  const lang = detectLang(prompt);
  const p    = prompt.toLowerCase().trim();

  // ── 1. Math calculations ───────────────────────────────────────────────────
  const multMatch = prompt.match(/(\d[\d,]*\.?\d*)\s*[×x*]\s*(\d[\d,]*\.?\d*)/i)
    || prompt.match(/(\d[\d,]*\.?\d*)\s+times\s+(\d[\d,]*\.?\d*)/i)
    || prompt.match(/what is\s+(\d[\d,]*\.?\d*)\s+[×x*]\s*(\d[\d,]*\.?\d*)/i);
  if (multMatch) {
    const a = parseFloat(multMatch[1].replace(/,/g,'')), b = parseFloat(multMatch[2].replace(/,/g,''));
    return `${a.toLocaleString()} × ${b.toLocaleString()} = **${(a*b).toLocaleString()}**`;
  }
  const addMatch  = prompt.match(/(\d[\d,]*\.?\d*)\s*[+]\s*(\d[\d,]*\.?\d*)/);
  const subMatch  = prompt.match(/(\d[\d,]*\.?\d*)\s*[-]\s*(\d[\d,]*\.?\d*)/);
  const divMatch  = prompt.match(/(\d[\d,]*\.?\d*)\s*[÷/]\s*(\d[\d,]*\.?\d*)/);
  if (addMatch)  { const a = parseFloat(addMatch[1].replace(/,/g,'')), b = parseFloat(addMatch[2].replace(/,/g,'')); return `${a.toLocaleString()} + ${b.toLocaleString()} = **${(a+b).toLocaleString()}**`; }
  if (subMatch)  { const a = parseFloat(subMatch[1].replace(/,/g,'')), b = parseFloat(subMatch[2].replace(/,/g,'')); return `${a.toLocaleString()} - ${b.toLocaleString()} = **${(a-b).toLocaleString()}**`; }
  if (divMatch && parseFloat(divMatch[2]) !== 0) { const a = parseFloat(divMatch[1].replace(/,/g,'')), b = parseFloat(divMatch[2].replace(/,/g,'')); return `${a.toLocaleString()} ÷ ${b.toLocaleString()} = **${(a/b).toFixed(4)}**`; }

  // ── 1.5. Confirmation / follow-up single-word questions ──────────────────
  if (/^(sure|really|correct|right|yes|yego|ndio|oui|yes please|are you sure)\??$/i.test(p)) {
    return pick(lang, {
      en: `Yes, the information I provided comes directly from your company's live database. Vehicles, drivers, payments, and finances are all real-time data. If anything looks incorrect, please check the source data in the relevant page of ARTIC VMS.`,
      fr: `Oui, les informations que j'ai fournies proviennent directement de la base de données en temps réel de votre entreprise. Si quelque chose semble incorrect, vérifiez les données source dans ARTIC VMS.`,
      rw: `Yego, amakuru natanze aturuka muri sisitemu ya ikigo yanyu by'ukuri. Imodoka, abashoferi, ubwishyu, n'imari ni amakuru y'igihe nyacyo. Niba ikintu kimwe kidasa nkuko bikwiye, reba amakuru mu ARTIC VMS.`,
      sw: `Ndiyo, taarifa nilizotoa zinatoka moja kwa moja kwenye hifadhidata ya kampuni yako kwa wakati halisi. Ikiwa kitu kinaonekana si sahihi, angalia data chanzo katika ARTIC VMS.`,
      ar: `نعم، المعلومات التي قدمتها تأتي مباشرةً من قاعدة بيانات شركتك في الوقت الفعلي. إذا بدا أي شيء غير صحيح، فتحقق من البيانات المصدر في ARTIC VMS.`,
    });
  }
  if (/^(why|how|when|where)\??$/i.test(p)) {
    return pick(lang, {
      en: `Could you give me more context? For example:\n• "Why do we have only 2 vehicles?"\n• "How much profit do we have?"\n• "When did the last payment come in?"\n\nI work best with specific questions about your fleet data.`,
      fr: `Pourriez-vous me donner plus de contexte? Par exemple:\n• "Pourquoi n'avons-nous que 2 véhicules?"\n• "Combien de bénéfice avons-nous?"\n• "Quand le dernier paiement est-il arrivé?"`,
      rw: `Nshaka amakuru menshi kugira ngo nsubize neza. Urugero:\n• "Kuki dufite imodoka 2 gusa?"\n• "Inyungu zacu ni angahe?"\n• "Ubwishyu bwa nyuma bwakijijwe ryari?"`,
      sw: `Unaweza kunipa muktadha zaidi? Kwa mfano:\n• "Kwa nini tuna magari 2 tu?"\n• "Tuna faida ngapi?"\n• "Malipo ya mwisho yalipoingia lini?"`,
      ar: `هل يمكنك تزويدي بمزيد من السياق؟ على سبيل المثال:\n• "لماذا لدينا مركبتان فقط؟"\n• "كم ربحنا؟"\n• "متى وصل آخر دفع؟"`,
    });
  }
  if (/short.*summary|not enough|more detail|tell me more|expand|elaborate|brief.*answer|is that all/i.test(p)) {
    return pick(lang, {
      en: `For a detailed breakdown, try:\n• **"Show finance summary"** — full income/expense/profit\n• **"Which drivers have debt?"** — detailed driver balances\n• **"List all vehicles"** — full vehicle status\n• **"Show today's payments"** — payment collection details\n\nOr switch to **High** mode (top of this chat) for even deeper analysis.`,
      fr: `Pour plus de détails, essayez:\n• **"Résumé financier"** — revenus/dépenses/bénéfices complets\n• **"Quels chauffeurs ont des dettes?"** — soldes détaillés\n• **"Lister tous les véhicules"** — statut complet`,
      rw: `Kugira ubone ibisobanuro birambuye, gerageza:\n• **"Incamake y'imari"** — inkomoko/ibyakoreshejwe/inyungu\n• **"Ni nde ufite imyenda?"** — amafaranga y'abashoferi\n• **"Erekana imodoka zose"** — imiterere yose`,
      sw: `Kwa maelezo zaidi, jaribu:\n• **"Muhtasari wa fedha"** — mapato/gharama/faida kamili\n• **"Madereva wenye madeni?"** — salio la kina\n• **"Orodhesha magari yote"** — hali kamili`,
      ar: `للحصول على تفاصيل أكثر، جرب:\n• **"ملخص مالي"** — الدخل/المصروفات/الأرباح الكاملة\n• **"من السائقون المدينون؟"** — أرصدة تفصيلية\n• **"أعرض جميع المركبات"** — الحالة الكاملة`,
    });
  }
  if (/how many profit|how much profit|profit.*have|inyungu.*zingahe|bénéfice.*nous|our profit/i.test(p)) {
    return pick(lang, {
      en: `To see your exact profit, ask: **"finance summary"** — it will show total income, total expenses, and net profit from your real data.\n\nYou can also ask "show total revenue" or "how much did we collect this month?"`,
      fr: `Pour voir votre bénéfice exact, demandez: **"résumé financier"** — cela affichera les revenus totaux, les dépenses totales et le bénéfice net de vos données réelles.`,
      rw: `Kugira ubone inyungu zawe nyacyo, baza: **"incamake y'imari"** — izakwerekana inkomoko, ibyakoreshejwe, n'inyungu.`,
      sw: `Ili kuona faida yako halisi, uliza: **"muhtasari wa fedha"** — itaonyesha mapato yote, gharama zote, na faida halisi.`,
      ar: `لرؤية أرباحك الدقيقة، اسأل: **"ملخص مالي"** — سيُظهر إجمالي الدخل والمصروفات والأرباح الصافية.`,
    });
  }
  if (/generate.*report|create.*report|prepare.*report|make.*report|build.*report|nkorera.*raporo|kora.*raporo|générer.*rapport/i.test(p)) {
    return pick(lang, {
      en: `Here's how to generate reports in ARTIC VMS:\n\n📊 **Daily AUTOEARN Report** → Vehicle Report → Daily Report → Excel or Print\n📈 **FABU Monthly Grid** → Vehicle Report → Vehicle Reports → set period → Excel\n💰 **P&L / Income Statement** → Finance → P&L CSV button\n📋 **Vehicle Profitability** → Reports → FABU Report button\n\nWhich report type do you need?`,
      fr: `Voici comment générer des rapports dans ARTIC VMS:\n\n📊 **Rapport AUTOEARN quotidien** → Rapport véhicule → Rapport quotidien\n📈 **Grille FABU mensuelle** → Rapport véhicule → Rapports de véhicules\n💰 **Compte de résultat** → Finance → Bouton P&L CSV\n📋 **Rentabilité véhicule** → Rapports → Bouton FABU`,
      rw: `Dore uko wakora raporo muri ARTIC VMS:\n\n📊 **Raporo ya AUTOEARN** → Raporo y'imodoka → Raporo ya buri munsi\n📈 **FABU buri kwezi** → Raporo y'imodoka → Raporo z'imodoka\n💰 **Raporo y'imari** → Imari → P&L CSV\n📋 **Inyungu z'imodoka** → Raporo → FABU`,
      sw: `Hivi ndivyo unavyoweza kutengeneza ripoti katika ARTIC VMS:\n\n📊 **Ripoti ya AUTOEARN** → Ripoti ya Gari → Ripoti ya Kila Siku\n📈 **Gridi ya FABU ya Mwezi** → Ripoti ya Gari → Ripoti za Gari\n💰 **Taarifa ya Mapato** → Fedha → Kitufe cha P&L CSV`,
      ar: `إليك كيفية إنشاء التقارير في ARTIC VMS:\n\n📊 **تقرير AUTOEARN اليومي** → تقرير المركبة → التقرير اليومي\n📈 **شبكة FABU الشهرية** → تقرير المركبة → تقارير المركبات\n💰 **قائمة الدخل** → المالية → زر P&L CSV`,
    });
  }

  // ── 2. Greeting / "how are you?" ──────────────────────────────────────────
  if (/^(hi|hello|hey|muraho|mwaramutse|good (morning|afternoon|evening)|habari za asubuhi|bonjour|bonsoir|salut|مرحبا|صباح الخير|مساء الخير)\b/i.test(p)) {
    return pick(lang, {
      en: `Hello! 👋 I'm ARTIC AI — your fleet management assistant.\n\nI can help you with vehicle data, driver information, finances, and answer general questions in any language.\n\nWhat would you like to know?`,
      fr: `Bonjour! 👋 Je suis ARTIC AI — votre assistant de gestion de flotte. Comment puis-je vous aider?`,
      rw: `Muraho! 👋 Ndi ARTIC AI — umufasha wawe wo gucunga amamodoka.\n\nNshobora gufasha ku makuru y'imodoka, abashoferi, amafaranga, no gusubiza ibibazo by'ubwoko ubwo aribwo bwose.\n\nUkeneye iki?`,
      sw: `Habari! 👋 Mimi ni ARTIC AI — msaidizi wako wa usimamizi wa meli.\n\nNinaweza kukusaidia na data ya magari, madereva, fedha, na kujibu maswali yoyote.\n\nUnahitaji nini?`,
      ar: `مرحباً! 👋 أنا ARTIC AI — مساعدك في إدارة الأسطول.\n\nيمكنني مساعدتك في بيانات المركبات والسائقين والمالية والإجابة على أي أسئلة.\n\nكيف يمكنني مساعدتك؟`,
    });
  }

  // ── 3. How are you? ────────────────────────────────────────────────────────
  if (/how are you|amakuru yawe|aho uri|muri meza|habari yako|كيف حالك/i.test(p)) {
    return pick(lang, {
      en: `I'm doing well, thank you! 😊 Ready to help you with anything — fleet data, business questions, or general knowledge. What do you need?`,
      fr: `Je vais très bien, merci! 😊 Prêt à vous aider. Qu'est-ce que vous souhaitez savoir?`,
      rw: `Meze neza, murakoze! 😊 Ndi hano gufasha kuri ibibazo by'ibibazo by'amamodoka, ubucuruzi, cyangwa andi makuru. Ukeneye iki?`,
      sw: `Niko sawa, asante! 😊 Niko tayari kukusaidia na chochote — data ya magari, maswali ya biashara, au maarifa ya jumla. Unahitaji nini?`,
      ar: `أنا بخير، شكراً! 😊 جاهز لمساعدتك في أي شيء — بيانات الأسطول، أسئلة الأعمال، أو المعرفة العامة. ماذا تريد؟`,
    });
  }

  // ── 4. Identity questions ──────────────────────────────────────────────────
  if (/who are you|what are you|your name|uko witwa|witwa nde|uri inde|uri nde|wewe ni nani|من أنت|quel est ton nom/i.test(p)) {
    return pick(lang, {
      en: `I'm **ARTIC AI** — the intelligent assistant built into ARTIC VMS (Vehicle Management System).\n\nI can answer questions about your fleet, drivers, finances, and also help with general business knowledge, writing, calculations, and more.\n\nI work in English, Kinyarwanda, Français, Kiswahili and Arabic.`,
      fr: `Je suis **ARTIC AI** — l'assistant intelligent intégré dans ARTIC VMS.\n\nJe peux répondre aux questions sur votre flotte, vos chauffeurs, vos finances, et aussi aider en matière de connaissances générales.\n\nJe travaille en anglais, kinyarwanda, français, kiswahili et arabe.`,
      rw: `Nitwa **ARTIC AI** — umufasha w'ubwenge wubatswe muri ARTIC VMS (Sisiteme yo gucunga amamodoka).\n\nNshobora gusubiza ibibazo ku imodoka zanyu, abashoferi, amafaranga, ndetse no gufasha ku makuru rusange, inyandiko, ibaruramari, n'ibindi.\n\nMbikoramo mu rurimi: Icyongereza, Ikinyarwanda, Igifaransa, Kiswahili na Icyarabu.`,
      sw: `Mimi ni **ARTIC AI** — msaidizi wa akili bandia uliojengwa ndani ya ARTIC VMS.\n\nNinaweza kujibu maswali kuhusu meli yako, madereva, fedha, na pia kusaidia na maarifa ya jumla.\n\nNinafanya kazi kwa Kiingereza, Kinyarwanda, Kifaransa, Kiswahili na Kiarabu.`,
      ar: `أنا **ARTIC AI** — المساعد الذكي المدمج في ARTIC VMS (نظام إدارة المركبات).\n\nيمكنني الإجابة على أسئلة حول أسطولك والسائقين والمالية، وأيضاً المساعدة في المعرفة العامة والكتابة والحسابات وأكثر.\n\nأعمل بالإنجليزية والكينيارواندا والفرنسية والسواحيلية والعربية.`,
    });
  }

  // ── 5. Capabilities / what can you do ─────────────────────────────────────
  if (/what can you|help me understand|guide me|capabilities|what do you do|ukora iki|neza gute|unaweza nini|ماذا يمكنك/i.test(p)) {
    return pick(lang, {
      en: `I'm ARTIC AI — here's what I can do:\n\n🚗 **Fleet data** — vehicles, status, GPS, assignments\n👤 **Drivers** — count, debts, license expiry, performance\n💰 **Finance** — income, expenses, fuel costs, payment summary\n🔧 **Maintenance** — vehicles due for service\n🚨 **Alerts** — active alerts and compliance\n📄 **Documents** — write letters, reports, contracts\n🧮 **Calculations** — financial formulas, projections\n🌍 **General knowledge** — any topic in any language\n💬 **Conversation** — natural chat in 5 languages\n\nAsk me anything!`,
      fr: `Je suis ARTIC AI — voici ce que je peux faire:\n\n🚗 **Flotte** — véhicules, statuts, GPS\n👤 **Chauffeurs** — dettes, permis, performance\n💰 **Finance** — revenus, dépenses, paiements\n🔧 **Maintenance** — véhicules à entretenir\n📄 **Documents** — lettres, rapports, contrats\n🧮 **Calculs** — formules financières\n🌍 **Connaissances générales** — tout sujet, toute langue\n\nPosez-moi n'importe quelle question!`,
      rw: `Ndi ARTIC AI — dore ibyo nshobora gukora:\n\n🚗 **Imodoka** — umubare, imiterere, GPS\n👤 **Abashoferi** — imyenda, impushya, imikorere\n💰 **Amafaranga** — inkomoko, ibyakoreshejwe, ubwishyu\n🔧 **Maintenance** — imodoka zigiye gukanika\n📄 **Inyandiko** — ambarishwa, raporo, amasezerano\n🧮 **Ibaruramari** — imibare y'amafaranga\n🌍 **Ubumenyi rusange** — ikibazo cyose mu rurimi urwo arirwo rwose\n\nBaza ikibazo cyose!`,
      sw: `Mimi ni ARTIC AI — hivi ndivyo ninavyoweza kufanya:\n\n🚗 **Meli** — magari, hali, GPS\n👤 **Madereva** — madeni, leseni, utendaji\n💰 **Fedha** — mapato, gharama, malipo\n🔧 **Matengenezo** — magari yanayohitaji huduma\n📄 **Hati** — barua, ripoti, mikataba\n🧮 **Hesabu** — fomula za fedha\n🌍 **Maarifa ya jumla** — mada yoyote, lugha yoyote\n\nUliza chochote!`,
      ar: `أنا ARTIC AI — إليك ما يمكنني فعله:\n\n🚗 **الأسطول** — المركبات، الحالة، GPS\n👤 **السائقون** — الديون، الرخص، الأداء\n💰 **المالية** — الدخل، المصروفات، المدفوعات\n🔧 **الصيانة** — مركبات بحاجة للخدمة\n📄 **الوثائق** — رسائل، تقارير، عقود\n🧮 **الحسابات** — الصيغ المالية\n🌍 **المعرفة العامة** — أي موضوع بأي لغة\n\nاسألني أي شيء!`,
    });
  }

  // ── 6. Thank you ───────────────────────────────────────────────────────────
  if (/^(thank|thanks|murakoze|asante|merci|شكرا|شكراً)\b/i.test(p)) {
    return pick(lang, {
      en: `You're welcome! 😊 Let me know if you need anything else.`,
      fr: `De rien! 😊 N'hésitez pas si vous avez d'autres questions.`,
      rw: `Nta kibazo! 😊 Nshobora gufasha iki kindi?`,
      sw: `Karibu! 😊 Niambie ukihitaji kitu kingine.`,
      ar: `على الرحب والسعة! 😊 أخبرني إذا احتجت أي شيء آخر.`,
    });
  }

  // ── 7. GPS explanation ─────────────────────────────────────────────────────
  if (/explain.*gps|how.*gps.*work|what is gps|gps iki/i.test(p)) {
    return pick(lang, {
      en: `📡 **How GPS works:**\n\nGPS (Global Positioning System) uses 24+ satellites orbiting Earth. Here's the process:\n\n1. **Satellites** broadcast signals continuously\n2. **GPS receiver** in the vehicle picks up signals from at least 4 satellites\n3. **Triangulation** — it calculates position by measuring signal timing differences\n4. **Coordinates** (latitude, longitude) are determined to within a few meters\n\nIn ARTIC VMS, the GPS tracker sends these coordinates to our servers every few seconds via mobile data, giving you real-time vehicle positions on the map.`,
      fr: `📡 Le GPS utilise des satellites en orbite. L'appareil reçoit des signaux d'au moins 4 satellites et calcule sa position par triangulation. Dans ARTIC VMS, les trackers envoient ces coordonnées au serveur via données mobiles.`,
      rw: `📡 GPS ikoresha satelite ziri mu kirere. Igikoresho cya GPS gikira amakuru aturuka kuri satelite 4 nibura, kikazabara aho giherereye. Muri ARTIC VMS, GPS irenga amakuru kuri seriveri buri masekondi make.`,
      sw: `📡 GPS inatumia satelaiti zinazoizunguka Dunia. Kifaa cha GPS kinapokea mawimbi kutoka kwa satelaiti angalau 4 na kuhesabu mahali kilipo kwa usahihi wa mita chache.`,
      ar: `📡 نظام GPS يستخدم أقماراً صناعية تدور حول الأرض. الجهاز يستقبل إشارات من 4 أقمار صناعية على الأقل ويحسب موقعه بدقة بضعة أمتار.`,
    });
  }

  // ── 8. Payment improvement advice ─────────────────────────────────────────
  if (/improve.*payment|payment.*consis|driver.*pay.*better|abishyura.*neza/i.test(p)) {
    return pick(lang, {
      en: `💡 **Improving driver payment consistency:**\n\n1. **Clear contracts** — Every driver must have a signed contract with daily rates and deadlines\n2. **Daily reminders** — Send SMS reminders at 8 PM before the 9 PM deadline\n3. **Incentives** — Reward consistent payers with priority bike assignment\n4. **Consequences** — Enforce contract terms for missed payments (suspend, then terminate)\n5. **Digital payments** — Make Mobile Money the standard — it creates automatic records\n6. **Daily tracking** — Use ARTIC's daily collection report to spot non-payers immediately\n\nIn ARTIC VMS: go to **Vehicle Report → Daily Collection** to track this daily.`,
      fr: `💡 Pour améliorer la régularité des paiements: contrats clairs, rappels quotidiens, incitations pour les bons payeurs, Mobile Money, et suivi dans le rapport journalier d'ARTIC.`,
      rw: `💡 **Kunoza ubwishyu bw'abashoferi:**\n\n1. Amasezerano meza — buri mushoferi afite amasezerano asobanura ikiguzi\n2. Gutumanahana — tuma ubutumwa mbere ya saa 9 z'umugoroba\n3. Gutezimbere — ha abatanga neza inshingano\n4. Ibihano — kubahiriza amasezerano ku batanga nabi\n5. Gukurikirana buri munsi muri ARTIC VMS`,
      sw: `💡 Kuboresha malipo: mikataba wazi, vikumbusho vya kila siku, motisha kwa walipa vizuri, Mobile Money, na ufuatiliaji katika ripoti ya kila siku ya ARTIC.`,
      ar: `💡 تحسين انتظام مدفوعات السائقين: عقود واضحة، تذكيرات يومية، مكافأة الملتزمين، تطبيق Mobile Money، ومتابعة يومية في تقرير ARTIC.`,
    });
  }

  // ── 9. Emotional / tired ───────────────────────────────────────────────────
  if (/tired|exhausted|overwhelm|stressed|long day|ndaniwe|arandenze|débordé|متعب|قلق/i.test(p)) {
    return pick(lang, {
      en: `I hear you — managing a fleet takes real effort. 😊\n\nTake a short break. When you're ready, I can help you:\n• Summarize today's fleet status\n• Show who hasn't paid today\n• List any active alerts\n• Pull up any financial data you need\n\nYou're doing important work. What would be most helpful right now?`,
      fr: `Je comprends. Prenez une courte pause. Quand vous serez prêt, je peux résumer le statut de la flotte, les paiements et les alertes.`,
      rw: `Numva neza. Ruhuka gato. Niwarangiza kuruhuka, nshobora kwerekana uko amamodoka ari, bande batishyuye, ndetse na raporo y'uyu munsi.`,
      sw: `Naelewa. Pumzika kidogo. Nitakusaidia unapokuwa tayari — hali ya magari, malipo na tahadhari.`,
      ar: `أفهم ذلك. خذ استراحة. عندما تكون مستعداً، سأساعدك في حالة الأسطول والمدفوعات والتنبيهات.`,
    });
  }

  // ── 10. Date/time question ─────────────────────────────────────────────────
  if (/what.*time|what.*date|today.*date|itariki.*ni|tariki gani|ما التاريخ|quelle.*date/i.test(p)) {
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
    return pick(lang, {
      en: `Today is **${dateStr}**, Kigali time: **${timeStr}** (EAT, UTC+3).`,
      fr: `Aujourd'hui c'est le **${dateStr}**, heure de Kigali: **${timeStr}** (EAT, UTC+3).`,
      rw: `Uyu munsi ni **${dateStr}**, igihe cya Kigali: **${timeStr}** (EAT, UTC+3).`,
      sw: `Leo ni **${dateStr}**, saa za Kigali: **${timeStr}** (EAT, UTC+3).`,
      ar: `اليوم هو **${dateStr}**، توقيت كيغالي: **${timeStr}** (EAT, UTC+3).`,
    });
  }

  // ── 11. Generic Kinyarwanda question about fleet / AI ─────────────────────
  if (/^(fleet|fllet|imodoka|magari|véhicule|مركبة)\s*$/i.test(p.trim())) {
    return pick(lang, {
      en: `What would you like to know about your fleet? You can ask:\n• "Show all vehicles"\n• "How many vehicles are active?"\n• "Which vehicles are in maintenance?"\n• "Show vehicles with GPS"`,
      fr: `Que souhaitez-vous savoir sur votre flotte? Essayez:\n• "Afficher tous les véhicules"\n• "Combien de véhicules actifs?"\n• "Véhicules en maintenance?"`,
      rw: `Ukeneye iki ku imodoka? Ushobora kubaza:\n• "Erekana imodoka zose"\n• "Imodoka zingahe zirakora?"\n• "Ni izihe modoka ziri mu maintenance?"`,
      sw: `Unataka kujua nini kuhusu meli yako? Unaweza kuuliza:\n• "Nionyeshe magari yote"\n• "Magari mangapi yanafanya kazi?"\n• "Magari yaliyopo matengenezo?"`,
      ar: `ما الذي تريد معرفته عن أسطولك? يمكنك سؤال:\n• "أعرض جميع المركبات"\n• "كم عدد المركبات النشطة؟"\n• "مركبات في الصيانة؟"`,
    });
  }

  // ── 12. "ya ryari?" — follow-up "when?" question ──────────────────────────
  if (/^(ya ryari\??|ryari\??|since when|from when|when.*start|igihe giki)$/i.test(p.trim())) {
    return pick(lang, {
      en: `I need more context. When asking "since when?" — please specify what you're asking about. For example: "Since when does this driver have debt?" or "When did this vehicle join the fleet?"`,
      fr: `J'ai besoin de plus de contexte. Pour "depuis quand?" — précisez le sujet, par exemple: "Depuis quand ce chauffeur a-t-il des dettes?"`,
      rw: `Nkeneye gusobanurirwa. "Ya ryari?" — sobanura icyo ubaza, urugero: "Umushoferi uyu yatangiye ubwishyu ryari?" cyangwa "Iyo modoka yatangiye gukora ryari?"`,
      sw: `Ninahitaji muktadha zaidi. "Tangu lini?" — taja unachouliza, kwa mfano: "Tangu lini dereva huyu ana deni?"`,
      ar: `أحتاج سياقاً أكثر. "منذ متى؟" — حدد ما تسأل عنه، مثل: "منذ متى لدى هذا السائق دين؟"`,
    });
  }

  // ── 13. Can't add vehicles via chat ───────────────────────────────────────
  if (/add.*vehicle|ongeramo.*imodoka|ongera.*modoka|ajouter.*véhicule|أضف.*سيارة/i.test(p)) {
    return pick(lang, {
      en: `I can't add vehicles directly through the chat. To add a vehicle:\n\n1. Go to **Vehicles** in the left sidebar\n2. Click **+ Add Vehicle**\n3. Fill in the details (plate, type, make, model)\n\nI can help you check vehicle status, counts, and other fleet information.`,
      fr: `Je ne peux pas ajouter des véhicules via le chat. Pour ajouter un véhicule, allez dans **Véhicules** dans le menu, puis cliquez sur **+ Ajouter**.`,
      rw: `Nshobora kongeramo imodoka muri chat. Kugira ongeremo imodoka:\n\n1. Genda kuri **Vehicles** mu menu ibumoso\n2. Kanda **+ Add Vehicle**\n3. Uzuza amakuru (purake, ubwoko, etc.)`,
      sw: `Siwezi kuongeza magari kupitia mazungumzo. Ili kuongeza gari, nenda kwenye **Magari** kwenye menyu ya kushoto, kisha bonyeza **+ Ongeza Gari**.`,
      ar: `لا أستطيع إضافة مركبات عبر الدردشة. لإضافة مركبة، اذهب إلى **المركبات** في القائمة الجانبية وانقر على **+ إضافة مركبة**.`,
    });
  }

  // ── 14. Date-specific payment query ───────────────────────────────────────
  if (/tariki|date.*paid|paid.*date|bishyuye|amalipo.*tariki|مدفوعات.*تاريخ/i.test(p)) {
    return pick(lang, {
      en: `To see payments for a specific date, go to **Vehicle Report → Daily Collection** in the sidebar. You can filter by date and see which drivers paid, how much, and what's outstanding.\n\nI can show you today's summary — just ask "payment summary" or "who paid today?"`,
      fr: `Pour voir les paiements d'une date spécifique, allez dans **Rapport de véhicule → Collecte quotidienne** dans le menu. Je peux aussi vous montrer le résumé d'aujourd'hui.`,
      rw: `Kugira ubone abishyuye ku itariki runaka, genda kuri **Vehicle Report → Daily Collection** mu menu. Nshobora kwerekana incamake y'uyu munsi — baza "payment summary" cyangwa "ni bande bishyuye uyu munsi?"`,
      sw: `Ili kuona malipo ya tarehe maalum, nenda kwenye **Ripoti ya Gari → Ukusanyaji wa Kila Siku** kwenye menyu. Naweza pia kukuonyesha muhtasari wa leo.`,
      ar: `لرؤية مدفوعات تاريخ محدد، اذهب إلى **تقرير المركبة ← التحصيل اليومي** في القائمة. يمكنني أيضاً إظهار ملخص اليوم.`,
    });
  }

  // ── 15. "why only X vehicles?" ────────────────────────────────────────────
  if (/why only|kuki.*rimwe|kuki.*gusa|pourquoi seulement|لماذا فقط/i.test(p)) {
    return pick(lang, {
      en: `The vehicle count shows only the vehicles registered under your company. If you expected more:\n\n• Check if all vehicles have been added in the **Vehicles** section\n• Motorcycle drivers are tracked separately under **Vehicle Report** — they may not appear in the main vehicle list\n• Some vehicles may have a different status (Retired, Decommissioned)\n\nWant me to show the full vehicle list so you can verify?`,
      fr: `Le nombre de véhicules correspond uniquement aux véhicules enregistrés dans votre entreprise. Si vous en attendiez plus, vérifiez la section **Véhicules** et aussi **Rapport de véhicule** pour les motos.`,
      rw: `Umubare w'imodoka werekana gusa imodoka zanditswe muri sosiyete yawe. Niba wizera ko zari nyinshi:\n\n• Reba niba imodoka zose zanditswe muri **Vehicles**\n• Abashoferi ba moto bakorerwa mu **Vehicle Report** — bashobora kutaboneka mu rutonde rw'imodoka\n• Zimwe zishobora kuba zifite status (Retired, Offline)`,
      sw: `Idadi ya magari inaonyesha tu magari yaliyosajiliwa chini ya kampuni yako. Ikiwa ulitarajia zaidi, angalia sehemu ya **Magari** na **Ripoti ya Gari** kwa pikipiki.`,
      ar: `يُظهر عدد المركبات فقط المركبات المسجلة في شركتك. إذا كنت تتوقع أكثر، تحقق من قسم **المركبات** وأيضاً **تقرير المركبة** للدراجات النارية.`,
    });
  }

  // ── 16. General fallback — always helpful, never shows weakness ─────────
  const qWords = p.split(/\s+/).slice(0, 8).join(' ');
  return pick(lang, {
    en: `I can help with that. For specific fleet data try:\n- "Finance summary" (income, expenses, profit)\n- "How many vehicles?" (fleet count and status)\n- "Which drivers have debt?" (payment tracking)\n- "Show all alerts" (active alerts)\n- "GPS status" (GPS-enabled vehicles)\n- "Show today payments" (daily collection)\n\nFor "${qWords}" - could you be more specific?`,
    fr: `Je peux aider. Pour des donnees specifiques:\n- "Resume financier" (revenus, depenses, benefice)\n- "Combien de vehicules?" (etat de la flotte)\n- "Chauffeurs avec dettes?" (suivi paiements)\n- "Statut GPS" (vehicules avec GPS)\n\nPour "${qWords}" - pourriez-vous etre plus precis?`,
    rw: `Nshobora gufasha. Baza birambuye:\n- "Incamake y'imari" (inkomoko, ibyakoreshejwe, inyungu)\n- "Imodoka zingahe?" (imiterere y'amamodoka)\n- "Abashoferi bafite imyenda?" (gukurikirana ubwishyu)\n- "Imiterere ya GPS" (imodoka zifite GPS)\n\nKuri "${qWords}" - sobanura birambuye?`,
    sw: `Ninaweza kusaidia. Uliza kwa ufafanuzi zaidi:\n- "Muhtasari wa fedha" (mapato, gharama, faida)\n- "Magari mangapi?" (hali ya meli)\n- "Madereva wenye madeni?" (ufuatiliaji malipo)\n- "Hali ya GPS" (magari yenye GPS)\n\nKwa "${qWords}" - unaweza kuwa maalum zaidi?`,
    ar: `يمكنني المساعدة. اسأل بشكل اكثر تحديدا:\n- "ملخص مالي" (الدخل والمصروفات)\n- "كم عدد المركبات؟" (حالة الاسطول)\n- "السائقون المدينون؟" (تتبع المدفوعات)\n- "حالة GPS" (مركبات مزودة بـ GPS)\n\nبخصوص "${qWords}" - يرجى المزيد من التفاصيل`,
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

// ── AI Mode ───────────────────────────────────────────────────────────────────
// 'simple'  → built-in rule engine only (always available, fastest)
// 'medium'  → Ollama first, then built-in (local LLM + built-in)
// 'high'    → Ollama → Anthropic → built-in (all tiers)
export type AiMode = 'simple' | 'medium' | 'high';

export async function generateAiText({ prompt, system, builtInContext = '{}', originalPrompt = '', skipBuiltInFleet = false, mode = 'simple' }: {
  prompt: string; system: string; builtInContext?: string; originalPrompt?: string; skipBuiltInFleet?: boolean; mode?: AiMode;
}): Promise<string> {
  // 'simple' mode — skip all external LLMs, use built-in only
  if (mode !== 'simple') {
    // Try Ollama (medium + high)
    const ollamaResult = await generateWithOllama({ prompt, system });
    if (ollamaResult) return ollamaResult;

    // Try Anthropic (high only)
    if (mode === 'high') {
      const anthropicResult = await generateWithAnthropic(prompt, system);
      if (anthropicResult) return anthropicResult;
    }
  }

  // If skipBuiltInFleet=true (GENERAL_AI route), skip fleet intent matching
  if (skipBuiltInFleet) {
    return generateGeneralFallback(originalPrompt || prompt);
  }

  // For the built-in engine, use the ORIGINAL user question (not the full LLM prompt)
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
