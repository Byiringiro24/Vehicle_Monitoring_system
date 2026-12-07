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
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — optional dependency; only loaded when ANTHROPIC_API_KEY is set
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

  // ══════════════════════════════════════════════════════════════════════════
  // ARTIC VMS SYSTEM KNOWLEDGE — the AI knows everything about the platform
  // ══════════════════════════════════════════════════════════════════════════

  // ── What is ARTIC VMS? ───────────────────────────────────────────────────
  if (/what is artic|what.*artic vms|artic vms.*what|artic.*system|explain artic|artic.*platform|artic.*software/i.test(p)) {
    return pick(lang, {
      en: `**ARTIC VMS** (Vehicle Management System) is a full-stack fleet and business management platform designed for transport companies in Africa.\n\nIt manages:\n🚗 **Vehicle fleet** — tracking, GPS, maintenance, documents\n👤 **Drivers** — hiring, contracts, payments, performance\n💰 **Finances** — daily collections, expenses, investor management, P&L\n📋 **Contracts** — AMASEZERANO (driver), investor, customer agreements\n📊 **Reports** — AUTOEARN daily, FABU monthly, income statement\n🔐 **13 user roles** — from Super Admin to Driver\n🌍 **5 languages** — English, Kinyarwanda, Français, Kiswahili, Arabic\n\nARTIC VMS is built by ARTIC Labs and is currently deployed in Rwanda.`,
      fr: `**ARTIC VMS** est une plateforme de gestion de flotte et d'entreprise conçue pour les sociétés de transport en Afrique.\n\nElle gère:\n🚗 Flotte de véhicules (suivi, GPS, maintenance)\n👤 Chauffeurs (contrats, paiements, performance)\n💰 Finances (collecte, investisseurs, P&L)\n📊 Rapports (AUTOEARN, FABU, bilan)\n🔐 13 rôles utilisateur\n🌍 5 langues`,
      rw: `**ARTIC VMS** ni sisiteme yo gucunga amamodoka n'ubucuruzi yubatswe ku masosiyete y'ubwikorezi muri Afurika.\n\nIrimo:\n🚗 Amamodoka — gukurikirana, GPS, maintenance\n👤 Abashoferi — amasezerano, ubwishyu, imikorere\n💰 Amafaranga — ubukusanyirize, abashoramari, P&L\n📊 Raporo — AUTOEARN, FABU, raporo y'imari\n🔐 Inzego 13\n🌍 Indimi 5`,
      sw: `**ARTIC VMS** ni mfumo wa usimamizi wa magari na biashara ulioundwa kwa makampuni ya usafiri barani Afrika.\n\nInajumuisha:\n🚗 Msururu wa magari (ufuatiliaji, GPS, matengenezo)\n👤 Madereva (mikataba, malipo, utendaji)\n💰 Fedha (ukusanyaji, wawekezaji, P&L)\n📊 Ripoti (AUTOEARN, FABU, kauli ya mapato)\n🔐 Majukumu 13 ya mtumiaji\n🌍 Lugha 5`,
      ar: `**ARTIC VMS** هو منصة شاملة لإدارة الأسطول والأعمال مصممة لشركات النقل في أفريقيا.\n\nتشمل:\n🚗 أسطول المركبات (التتبع، GPS، الصيانة)\n👤 السائقون (العقود، المدفوعات، الأداء)\n💰 المالية (التحصيل، المستثمرون، P&L)\n📊 التقارير (AUTOEARN، FABU، قائمة الدخل)\n🔐 13 دور مستخدم\n🌍 5 لغات`,
    });
  }

  // ── ARTIC VMS roles ──────────────────────────────────────────────────────
  if (/roles?|user.*type|types.*user|inzego|majukumu|rôles?|أدوار|super admin|fleet manager|finance manager|hr manager|mechanic|compliance|rental manager|sales agent|auditor|platform.*support|super_admin|fleet_manager/i.test(p)) {
    return pick(lang, {
      en: `**ARTIC VMS has 13 user roles:**\n\n1. **Super Admin** — Platform-level access, manages all organisations\n2. **Platform Support** — Cross-org support and diagnostics\n3. **Admin** — Full access to their organisation\n4. **Fleet Manager** — Manages vehicles, drivers, assignments\n5. **Finance Manager** — Financial reports, expenses, payments\n6. **HR Manager** — Driver hiring, contracts, documents\n7. **Mechanic** — Maintenance records and service logs\n8. **Compliance Officer** — Document expiry, alerts, compliance\n9. **Rental Manager** — Rental agreements and customers\n10. **Sales Agent** — Vehicle availability and quotations\n11. **Auditor** — Read-only access to all records\n12. **Driver** — Their own vehicle, payments, and contract\n13. **Viewer** — Limited read-only access\n\nEach role sees only the pages relevant to their job.`,
      fr: `**ARTIC VMS a 13 rôles:**\n\n1. Super Admin — accès plateforme\n2. Platform Support — diagnostic multi-org\n3. Admin — accès complet à l'organisation\n4. Fleet Manager — véhicules et chauffeurs\n5. Finance Manager — rapports financiers\n6. HR Manager — recrutement et contrats\n7. Mechanic — maintenance\n8. Compliance Officer — conformité\n9. Rental Manager — locations\n10. Sales Agent — disponibilité véhicules\n11. Auditor — lecture seule\n12. Driver — ses propres données\n13. Viewer — lecture limitée`,
      rw: `**ARTIC VMS ifite inzego 13:**\n\n1. Super Admin — uburenganzira bwa platform\n2. Platform Support — ubufasha bw'inzego zose\n3. Admin — uburenganzira bwose muri sosiyete\n4. Fleet Manager — amamodoka n'abashoferi\n5. Finance Manager — raporo z'imari\n6. HR Manager — kwakira no gukoranya amasezerano\n7. Mechanic — maintenance\n8. Compliance Officer — inyandiko\n9. Rental Manager — gugurisho\n10. Sales Agent — amamodoka abonetse\n11. Auditor — gusoma gusa\n12. Driver — amakuru ye bwite\n13. Viewer — gusoma kugabanyijwa`,
      sw: `**ARTIC VMS ina majukumu 13:**\n\n1. Super Admin — ufikiaji wa mfumo\n2. Platform Support — uchunguzi wa shirika zote\n3. Admin — ufikiaji kamili wa shirika\n4. Fleet Manager — magari na madereva\n5. Finance Manager — ripoti za fedha\n6. HR Manager — ajira na mikataba\n7. Mechanic — matengenezo\n8. Compliance Officer — uzingatiaji\n9. Rental Manager — upangaji\n10. Sales Agent — upatikanaji wa magari\n11. Auditor — kusoma tu\n12. Driver — data yake mwenyewe\n13. Viewer — ufikiaji mdogo`,
      ar: `**ARTIC VMS يحتوي على 13 دوراً:**\n\n1. Super Admin — وصول على مستوى المنصة\n2. Platform Support — دعم متعدد المنظمات\n3. Admin — وصول كامل للمنظمة\n4. Fleet Manager — المركبات والسائقون\n5. Finance Manager — التقارير المالية\n6. HR Manager — التوظيف والعقود\n7. Mechanic — الصيانة\n8. Compliance Officer — الامتثال\n9. Rental Manager — التأجير\n10. Sales Agent — توفر المركبات\n11. Auditor — قراءة فقط\n12. Driver — بياناته الخاصة\n13. Viewer — وصول محدود`,
    });
  }

  // ── AUTOEARN report ──────────────────────────────────────────────────────
  if (/autoearn|daily.*collection.*report|collection.*daily|raporo ya buri munsi/i.test(p)) {
    return pick(lang, {
      en: `**AUTOEARN** is ARTIC VMS's daily collection report.\n\nIt shows, for each vehicle:\n• Driver name and motorcycle plate\n• Amount expected that day (based on contract)\n• Amount actually paid\n• Shortfall or surplus\n• Cumulative debt\n\n**Where:** Vehicle Report → Daily Collection\n**Export:** Excel or PDF\n**Use it to:** Track daily payments, spot non-payers, reconcile cash`,
      fr: `**AUTOEARN** est le rapport de collecte quotidienne d'ARTIC VMS.\n\nIl montre par véhicule: chauffeur, montant attendu, montant payé, écart, dette cumulée.\n\n**Accès:** Rapport véhicule → Collecte quotidienne\n**Export:** Excel ou PDF`,
      rw: `**AUTOEARN** ni raporo y'ubukusanyirize bwa buri munsi ya ARTIC VMS.\n\nIrerekana ku imodoka iyo ari yose:\n• Izina ry'umushoferi na purake\n• Amafaranga yateganijwe uyu munsi\n• Amafaranga atanzwe nyakuri\n• Ikibura cyangwa ikirenga\n• Imyenda yose\n\n**Aho iboneka:** Vehicle Report → Daily Collection`,
      sw: `**AUTOEARN** ni ripoti ya ukusanyaji wa kila siku ya ARTIC VMS.\n\nInaonyesha kwa kila gari: jina la dereva, kiasi kilichotarajiwa, kilicholipwa, tofauti, deni lililokusanyika.\n\n**Mahali:** Ripoti ya Gari → Ukusanyaji wa Kila Siku`,
      ar: `**AUTOEARN** هو تقرير التحصيل اليومي في ARTIC VMS.\n\nيُظهر لكل مركبة: اسم السائق، المبلغ المتوقع، المبلغ المدفوع، الفارق، الدين المتراكم.\n\n**الموقع:** تقرير المركبة ← التحصيل اليومي\n**التصدير:** Excel أو PDF`,
    });
  }

  // ── FABU report ──────────────────────────────────────────────────────────
  if (/\bfabu\b|vehicle.*profitab|profitab.*vehicle|monthly.*grid|grid.*monthly/i.test(p)) {
    return pick(lang, {
      en: `**FABU** is ARTIC VMS's vehicle profitability report — a monthly grid.\n\nIt shows, for each vehicle across the selected month:\n• Daily collection amounts (column per day)\n• Monthly total collected\n• Monthly total expected\n• Net surplus or deficit\n• All drivers who operated the vehicle\n\n**Where:** Vehicle Report → Vehicle Reports → set date range → Export Excel\n**Use it to:** Assess which vehicles are most/least profitable, compare months`,
      fr: `**FABU** est le rapport de rentabilité mensuel par véhicule d'ARTIC VMS (grille mensuelle).\n\nIl affiche les montants journaliers, le total collecté, le total attendu et le résultat net par véhicule.\n\n**Accès:** Rapport véhicule → Rapports de véhicules → période → Excel`,
      rw: `**FABU** ni raporo y'inyungu z'imodoka ku kwezi muri ARTIC VMS.\n\nIrerekana inkomoko ya buri munsi, ingano yose yakiririwe, iy'inkomoko iteganijwe, n'inyungu/igabanyiko ku imodoka iyo ari yose.\n\n**Aho iboneka:** Vehicle Report → Vehicle Reports → gena igihe → Excel`,
      sw: `**FABU** ni ripoti ya faida ya magari kwa mwezi ya ARTIC VMS.\n\nInaonyesha malipo ya kila siku, jumla iliyokusanywa, inayotarajiwa, na faida/hasara kwa kila gari.\n\n**Mahali:** Ripoti ya Gari → Ripoti za Gari → weka kipindi → Excel`,
      ar: `**FABU** هو تقرير ربحية المركبات الشهرية في ARTIC VMS.\n\nيُظهر التحصيل اليومي، الإجمالي المحصَّل، المتوقع، والنتيجة الصافية لكل مركبة.\n\n**الموقع:** تقرير المركبة ← تقارير المركبات ← تحديد الفترة ← Excel`,
    });
  }

  // ── AMASEZERANO contract ─────────────────────────────────────────────────
  if (/amasezerano|driver.*contract|contract.*driver|moto.*contract|amasezerano.*mushoferi|ubwishyu.*bwa.*versement|salary.*contract/i.test(p)) {
    return pick(lang, {
      en: `**AMASEZERANO** is the driver contract in ARTIC VMS (the word means "agreement" in Kinyarwanda).\n\nTwo contract types:\n1. **VERSEMENT** — Driver makes daily/weekly/monthly fixed payments to the vehicle owner. Rate is set per vehicle.\n2. **SALARY** — Driver is employed and receives a monthly salary. Good for RURA-licensed public buses.\n\n**Where to generate:**\n• Driver profile → Generate Contract button\n• AI Documents → Generate Driver Contract\n• Ask me: "generate contract for [driver name]"\n\nThe contract is a branded Word (.docx) document with ARTIC VMS branding and organisation logo.`,
      fr: `**AMASEZERANO** est le contrat chauffeur d'ARTIC VMS (signifie "accord" en kinyarwanda).\n\nDeux types:\n1. **VERSEMENT** — Le chauffeur verse un montant fixe (journalier/hebdomadaire/mensuel)\n2. **SALAIRE** — Le chauffeur est salarié\n\n**Génération:** Profil chauffeur → Générer contrat, ou demandez-moi de le générer.`,
      rw: `**AMASEZERANO** ni amasezerano y'umushoferi muri ARTIC VMS.\n\nUbwoko bubiri:\n1. **VERSEMENT** — Umushoferi atanga amafaranga ateganijwe buri munsi/icyumweru/ukwezi\n2. **SALARY** — Umushoferi ahabwa umushahara\n\n**Aho yakozwa:** Umwirondoro w'umushoferi → Kora amasezerano, cyangwa unbwire ko uyakora.`,
      sw: `**AMASEZERANO** ni mkataba wa dereva katika ARTIC VMS (neno la Kinyarwanda linalomaanisha "makubaliano").\n\nAina mbili:\n1. **VERSEMENT** — Dereva analipa kiasi kisichobadilika (kila siku/wiki/mwezi)\n2. **SALARY** — Dereva anapata mshahara\n\n**Uzalishaji:** Wasifu wa dereva → Zalisha mkataba, au niambie nifanye.`,
      ar: `**AMASEZERANO** هو عقد السائق في ARTIC VMS (تعني "اتفاقية" بالكينيارواندا).\n\nنوعان:\n1. **VERSEMENT** — السائق يدفع مبلغاً ثابتاً (يومي/أسبوعي/شهري)\n2. **SALARY** — السائق موظف يتقاضى راتباً\n\n**الإنشاء:** ملف السائق ← إنشاء عقد، أو اطلب مني إنشاءه.`,
    });
  }

  // ── Investor agreement ───────────────────────────────────────────────────
  if (/investor.*agreement|agreement.*investor|abashoramari|investisseur|mwekezaji|مستثمر/i.test(p)) {
    return pick(lang, {
      en: `**Investor Agreement** in ARTIC VMS covers vehicle owners who provide motorcycles/vehicles and share in the revenue.\n\nKey fields:\n• Investor name, ID, phone\n• Vehicle plate and model\n• Agreed collection amount (e.g. RWF 6,000/day)\n• Management fee % (e.g. 20% to the company)\n• Start date\n\n**Where:** Contracts → Investor Agreements\n**Generate via AI:** "generate investor agreement for [name]"\n\nThe document is a branded Word (.docx) contract.`,
      fr: `L'**accord investisseur** dans ARTIC VMS couvre les propriétaires de véhicules qui partagent les revenus.\n\nChamps clés: nom, véhicule, montant convenu, % frais de gestion, date de début.\n\n**Accès:** Contrats → Accords investisseurs`,
      rw: `**Amasezerano y'umushoramari** muri ARTIC VMS yibuye abatunga amamodoka babana n'inkomoko.\n\nAmakuru akenewe: izina ry'umushoramari, imodoka, ingano y'inkomoko, % ya sosiyete, itariki itangira.\n\n**Aho iboneka:** Contracts → Investor Agreements`,
      sw: `**Makubaliano ya mwekezaji** katika ARTIC VMS yanashughulikia wamiliki wa magari wanaoshiriki mapato.\n\nSehemu muhimu: jina, gari, kiasi kilichokubaliwa, % ya ada ya usimamizi, tarehe ya kuanza.\n\n**Mahali:** Mikataba → Makubaliano ya wawekezaji`,
      ar: `**اتفاقية المستثمر** في ARTIC VMS تغطي أصحاب المركبات الذين يشاركون في الإيرادات.\n\nالحقول الرئيسية: الاسم، المركبة، المبلغ المتفق عليه، % رسوم الإدارة، تاريخ البدء.\n\n**الموقع:** العقود ← اتفاقيات المستثمرين`,
    });
  }

  // ── How to add a driver ──────────────────────────────────────────────────
  if (/how.*add.*driver|add.*new.*driver|ongeramo.*mushoferi|ajouter.*chauffeur|hire.*driver|driver.*hire|recruit.*driver/i.test(p)) {
    return pick(lang, {
      en: `**How to add a driver in ARTIC VMS:**\n\n1. Go to **Drivers** in the sidebar\n2. Click **+ Add Driver**\n3. Fill in personal details (name, phone, national ID)\n4. Upload their license and national ID photos\n5. Set contract type: **VERSEMENT** or **SALARY**\n6. If VERSEMENT: set daily rate, collection frequency\n7. Assign a vehicle from the dropdown\n8. Save → driver appears in the list immediately\n\nAfter saving, you can generate their AMASEZERANO contract from their profile page.`,
      fr: `**Comment ajouter un chauffeur dans ARTIC VMS:**\n\n1. Aller dans **Chauffeurs** → **+ Ajouter**\n2. Remplir les informations (nom, téléphone, ID)\n3. Télécharger permis et photos\n4. Choisir le type de contrat: VERSEMENT ou SALAIRE\n5. Assigner un véhicule\n6. Enregistrer → le chauffeur apparaît immédiatement`,
      rw: `**Uko wongeramo umushoferi muri ARTIC VMS:**\n\n1. Genda kuri **Drivers** mu menu\n2. Kanda **+ Add Driver**\n3. Uzuza amakuru (izina, telefoni, indangamuntu)\n4. Shyiraho impushya n'amafoto\n5. Hitamo ubwoko bw'amasezerano: VERSEMENT cyangwa SALARY\n6. Kabije imodoka\n7. Bika → umushoferi aboneka mu rutonde ako kanya`,
      sw: `**Jinsi ya kuongeza dereva katika ARTIC VMS:**\n\n1. Nenda kwenye **Madereva** katika menyu\n2. Bonyeza **+ Ongeza Dereva**\n3. Jaza maelezo (jina, simu, kitambulisho)\n4. Pakia leseni na picha\n5. Chagua aina ya mkataba: VERSEMENT au SALARY\n6. Tenga gari\n7. Hifadhi → dereva anaonekana kwenye orodha mara moja`,
      ar: `**كيفية إضافة سائق في ARTIC VMS:**\n\n1. اذهب إلى **السائقون** في القائمة\n2. انقر **+ إضافة سائق**\n3. أدخل البيانات (الاسم، الهاتف، الهوية)\n4. ارفع الرخصة والصور\n5. اختر نوع العقد: VERSEMENT أو راتب\n6. أسند مركبة\n7. احفظ ← يظهر السائق في القائمة فوراً`,
    });
  }

  // ── Troubleshoot GPS not showing ──────────────────────────────────────────
  if (/gps.*not.*show|gps.*not.*work|no.*gps.*data|gps.*offline|gps.*missing|tracker.*not/i.test(p)) {
    return pick(lang, {
      en: `**GPS not showing data — troubleshooting steps:**\n\n1. **Check device power** — is the GPS tracker powered on and connected to 12V?\n2. **SIM card** — does the tracker have an active SIM with mobile data? Check in Devices → SIM status\n3. **Data plan** — is the SIM data plan active? Check Data Plan Tracking in ARTIC\n4. **Vehicle status** — go to Vehicles → find the vehicle → check GPS Installed toggle\n5. **Signal** — the vehicle may be in a building or underground with no satellite signal\n6. **Ping the device** — Vehicles → vehicle detail → GPS Ping button to force a data request\n7. **Check logs** — Telemetry section shows last received GPS coordinates and timestamp\n\nIf still not working, check the device is on the ARTIC approved device list and the token is configured correctly.`,
      fr: `**GPS ne montre pas de données — dépannage:**\n\n1. Alimentation de l'appareil — allumé et branché sur 12V?\n2. Carte SIM — active avec données mobiles?\n3. Forfait data — actif dans ARTIC?\n4. Statut véhicule — GPS installé coché?\n5. Signal — le véhicule est-il dans une zone sans couverture?\n6. Pinger l'appareil — Véhicule → GPS Ping\n7. Logs — section Télémétrie pour les dernières coordonnées`,
      rw: `**GPS ntiboneka — intambwe zo gusana:**\n\n1. Ingufu — igikoresho cya GPS gifite amashanyarazi?\n2. SIM card — ifite interanet?\n3. Gahunda ya data — ikora muri ARTIC?\n4. Imiterere y'imodoka — GPS Installed yafunguwe?\n5. Signal — imodoka iri mu karere k'interanet?\n6. Ping igikoresho — Vehicles → GPS Ping\n7. Logs — reba Telemetry ku makuru ya nyuma`,
      sw: `**GPS haionyeshi data — hatua za utatuzi:**\n\n1. Nguvu — kifaa cha GPS kimewashwa na kuunganishwa na 12V?\n2. SIM card — ina data ya simu inayofanya kazi?\n3. Mpango wa data — hai katika ARTIC?\n4. Hali ya gari — GPS Installed imewezeshwa?\n5. Ishara — gari liko mahali pasipo na mtandao?\n6. Piga GPS — Magari → GPS Ping\n7. Kumbukumbu — sehemu ya Telemetry kwa kuratibu za hivi karibuni`,
      ar: `**GPS لا يعرض بيانات — خطوات الاستكشاف:**\n\n1. الطاقة — هل جهاز GPS مشغّل ومتصل بـ 12V؟\n2. SIM — هل البطاقة نشطة مع بيانات؟\n3. خطة البيانات — هل هي نشطة في ARTIC؟\n4. حالة المركبة — هل GPS Installed مفعّل؟\n5. الإشارة — هل المركبة في منطقة بدون تغطية؟\n6. اختبر الجهاز — المركبات ← GPS Ping\n7. السجلات — قسم Telemetry لآخر الإحداثيات`,
    });
  }

  // ── Explain dashboard modules ─────────────────────────────────────────────
  if (/dashboard.*explain|explain.*dashboard|modules.*artic|pages.*artic|navigation.*artic|what.*pages|artic.*pages|artic.*modules/i.test(p)) {
    return pick(lang, {
      en: `**ARTIC VMS Dashboard Modules:**\n\n🏠 **Dashboard** — Overview cards: total vehicles, active drivers, today's income, alerts\n🚗 **Vehicles** — List, add, edit vehicles; GPS ping; engine lock\n👤 **Drivers** — Motorcycle drivers; contracts; payment tracking\n💰 **Finance** — Income, expenses, P&L; daily/monthly reports\n📋 **Contracts** — Driver AMASEZERANO; investor agreements\n📊 **Reports** — AUTOEARN daily; FABU monthly grid; custom export\n🛡️ **Compliance** — Document expiry alerts; insurance tracking\n📡 **Telemetry** — Live GPS map; speed; route history\n⚡ **Alerts** — System alerts; geofence violations; maintenance due\n👥 **Team** — Users and roles; invite new staff\n🤖 **AI Documents** — All AI-generated documents; download history\n⚙️ **Settings** — Organisation profile; logo; billing`,
      fr: `**Modules ARTIC VMS:**\n\n🏠 Tableau de bord — cartes de synthèse\n🚗 Véhicules — liste, ajout, GPS\n👤 Chauffeurs — contrats, paiements\n💰 Finance — revenus, dépenses, P&L\n📋 Contrats — AMASEZERANO, investisseurs\n📊 Rapports — AUTOEARN, FABU\n📡 Télémétrie — carte GPS en direct\n⚡ Alertes — violations, maintenance\n👥 Équipe — utilisateurs et rôles`,
      rw: `**Ibice by'ARTIC VMS:**\n\n🏠 Dashboard — incamake\n🚗 Imodoka — rutonde, ongeramo, GPS\n👤 Abashoferi — amasezerano, ubwishyu\n💰 Imari — inkomoko, ibyakoreshejwe, P&L\n📋 Amasezerano — AMASEZERANO, abashoramari\n📊 Raporo — AUTOEARN, FABU\n📡 Telemetry — ikarita ya GPS\n⚡ Amakuru — ihungabana, maintenance`,
      sw: `**Moduli za ARTIC VMS:**\n\n🏠 Dashibodi — kadi za muhtasari\n🚗 Magari — orodha, ongeza, GPS\n👤 Madereva — mikataba, malipo\n💰 Fedha — mapato, gharama, P&L\n📋 Mikataba — AMASEZERANO, wawekezaji\n📊 Ripoti — AUTOEARN, FABU\n📡 Telemetry — ramani ya GPS\n⚡ Tahadhari — ukiukaji, matengenezo`,
      ar: `**وحدات ARTIC VMS:**\n\n🏠 لوحة التحكم — بطاقات ملخص\n🚗 المركبات — القائمة والإضافة وGPS\n👤 السائقون — العقود والمدفوعات\n💰 المالية — الدخل والمصروفات وP&L\n📋 العقود — AMASEZERANO والمستثمرون\n📊 التقارير — AUTOEARN وFABU\n📡 القياس عن بعد — خريطة GPS\n⚡ التنبيهات — الانتهاكات والصيانة`,
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // GENERAL KNOWLEDGE — Technology, Agriculture, Engineering, Science, Philosophy
  // ══════════════════════════════════════════════════════════════════════════

  // ── Technology: Internet / how the web works ───────────────────────────────
  if (/how.*internet.*work|what.*internet|explain.*internet|web.*work/i.test(p)) {
    return pick(lang, {
      en: `**How the Internet works:**\n\nThe internet is a global network of computers connected by physical cables (fiber, copper) and wireless links.\n\n1. **IP addresses** — every device has a unique address (like 192.168.1.1)\n2. **DNS** — translates domain names (google.com) to IP addresses\n3. **Packets** — data is broken into small chunks that travel different routes\n4. **TCP/IP** — protocol that ensures packets arrive correctly\n5. **HTTP/HTTPS** — protocol for loading web pages (S = encrypted)\n6. **Servers** — computers that store websites and respond to your requests\n\nWhen you open a website: your browser → DNS lookup → server → HTML/CSS/JS → your screen.`,
      fr: `Internet est un réseau mondial d'ordinateurs reliés par câbles et sans fil. Les données voyagent sous forme de paquets IP. HTTP/HTTPS est le protocole des sites web. DNS traduit les noms de domaine en adresses IP.`,
      rw: `Interanet ni ububiko bw'imbuga za murandasi zihuriye ku isi yose. Amakuru yoherezwa mu bice bito (packets) bikoresheje IP. DNS ihindura amazina (google.com) mu manota (IP addresses). HTTPS irakingira amakuru agenda.`,
      sw: `Mtandao ni mtandao wa kimataifa wa kompyuta zilizounganishwa. Data husafiri kama pakiti za IP. DNS hutafsiri majina ya kikoa hadi anwani za IP. HTTPS hufanya mawasiliano kuwa salama.`,
      ar: `الإنترنت شبكة عالمية من الحواسيب المتصلة. تنتقل البيانات على شكل حزم IP. DNS يترجم أسماء النطاقات إلى عناوين IP. HTTPS يؤمّن الاتصال.`,
    });
  }

  // ── Technology: AI / Machine Learning ───────────────────────────────────
  if (/what.*ai|artificial.*intelligence|machine.*learning|deep.*learning|what.*neural.*network|how.*ai.*work/i.test(p)) {
    return pick(lang, {
      en: `**Artificial Intelligence (AI):**\n\nAI is software that performs tasks that normally require human intelligence.\n\n**Three levels:**\n1. **Narrow AI** — trained for one task (image recognition, translation). What exists today.\n2. **General AI (AGI)** — can do anything a human can. Not yet achieved.\n3. **Super AI** — exceeds human intelligence in all areas. Theoretical.\n\n**How Machine Learning works:**\n• Feed data → model finds patterns → makes predictions\n• Training: showing millions of examples so it learns\n• A neural network is layers of math that transforms inputs to outputs\n• Deep learning = many layers (why it needs powerful GPUs)\n\n**Where AI is used:** Medical imaging, translation, voice assistants, fraud detection, self-driving cars, fleet management (like ARTIC AI).`,
      fr: `L'IA est un logiciel qui effectue des tâches nécessitant normalement l'intelligence humaine. L'apprentissage automatique utilise des données pour trouver des modèles. Les réseaux de neurones s'inspirent du cerveau humain avec des couches mathématiques.`,
      rw: `AI ni porogaramu ikora imirimo isaba ubwenge bw'umuntu. Machine learning ikoresha amakuru menshi kugira imenye imiterere. Neural networks ni inzira za ibaruramari zihindura ibinyamwaka n'ibisubizo.`,
      sw: `AI ni programu inayofanya kazi zinazohitaji akili ya binadamu. Ujifunzaji wa mashine hutumia data kutafuta mifumo. Mtandao wa neva una tabaka za hisabati zinazobadilisha ingizo hadi matokeo.`,
      ar: `الذكاء الاصطناعي برنامج يؤدي مهام تتطلب عادةً ذكاءً بشرياً. التعلم الآلي يستخدم البيانات لإيجاد الأنماط. الشبكات العصبية طبقات رياضية تحول المدخلات إلى مخرجات.`,
    });
  }

  // ── Technology: Blockchain ────────────────────────────────────────────────
  if (/what.*blockchain|how.*blockchain|explain.*blockchain|cryptocurrency.*work|bitcoin.*how/i.test(p)) {
    return pick(lang, {
      en: `**Blockchain explained:**\n\nA blockchain is a distributed ledger — a database shared across thousands of computers with no single owner.\n\n**Key properties:**\n• **Immutable** — once recorded, data cannot be changed\n• **Transparent** — anyone can verify transactions\n• **Decentralised** — no bank or government controls it\n\n**How it works:**\n1. Transaction is requested (e.g. send 1 Bitcoin)\n2. Transaction is broadcast to a P2P network\n3. Network validates it using consensus rules\n4. Transaction is added to a block\n5. Block is added to the chain (permanent)\n\n**Applications:** Cryptocurrency (Bitcoin, Ethereum), supply chain tracking, digital contracts, land registries.`,
      fr: `Une blockchain est un registre distribué partagé entre des milliers d'ordinateurs. Les transactions sont immuables une fois enregistrées. Bitcoin utilise une blockchain pour les paiements décentralisés sans banque.`,
      rw: `Blockchain ni ububiko bw'amakuru buguriswa n'imashini nyinshi nta nyir'ubwite. Amakuru yanditsemo ntahindurwa. Bitcoin ikoresha blockchain gukora ubwishyu budafite banki.`,
      sw: `Blockchain ni leja ya usambazaji iliyoshirikiwa kati ya kompyuta nyingi bila mmiliki mmoja. Miamala haiwezi kubadilishwa baada ya kurekodi. Bitcoin hutumia blockchain kwa malipo yasiyohitaji benki.`,
      ar: `البلوك تشين سجل موزّع مشترك بين آلاف الحواسيب. المعاملات لا يمكن تغييرها بعد التسجيل. بيتكوين يستخدم البلوك تشين للدفع اللامركزي.`,
    });
  }

  // ── Agriculture: crop farming advice ────────────────────────────────────
  if (/how.*grow|plant.*crop|farming.*advice|agriculture.*tips|crop.*production|soil.*health|fertiliz|umurima|kilimo|زراعة|agriculture/i.test(p)) {
    return pick(lang, {
      en: `**General crop farming principles:**\n\n🌱 **Soil preparation:**\n• Test soil pH (ideal: 6.0–7.0 for most crops)\n• Add organic matter (compost) to improve structure\n• Till to 20–30cm depth before planting\n\n🌧️ **Water management:**\n• Most crops need 500–800mm of water per season\n• Drip irrigation reduces water use by 50%\n• Water in the morning to reduce evaporation\n\n🌿 **Fertilisation:**\n• Nitrogen (N) — leaf and stem growth\n• Phosphorus (P) — root development\n• Potassium (K) — fruit and disease resistance\n\n🌾 **Pest management:**\n• Rotate crops every season to break pest cycles\n• Use biological controls before chemical pesticides\n• Monitor weekly for early detection\n\nFor Rwanda specifically: maize, beans, potatoes, and pyrethrum thrive at 1,500–2,000m elevation.`,
      fr: `Principes agricoles: préparez le sol (pH 6–7), ajoutez du compost, gérez l'eau (500–800mm/saison), fertilisez avec NPK, et pratiquez la rotation des cultures.`,
      rw: `Imbuto nziza yera kubutaka bufite pH 6–7. Shyiraho ifumbire (compost) no gufumbira NPK. Hindura imbuto buri sezoni. Mu Rwanda: ibigori, ibishyimbo, ibirayi bikura neza ku birenge 1500–2000m.`,
      sw: `Misingi ya kilimo: andaa udongo (pH 6–7), ongeza mboji, simamia maji (mm 500–800/msimu), rutubisha kwa NPK, na zungusha mazao kila msimu.`,
      ar: `مبادئ الزراعة: جهّز التربة (pH 6-7)، أضف السماد العضوي، أدر المياه (500-800 ملم/موسم)، أسمّد بـ NPK، ودوّر المحاصيل كل موسم.`,
    });
  }

  // ── Engineering: civil / construction ────────────────────────────────────
  if (/civil.*engineering|how.*build.*road|road.*construction|bridge.*engineer|construction.*explain|concrete.*work/i.test(p)) {
    return pick(lang, {
      en: `**Civil Engineering fundamentals:**\n\n🏗️ **Concrete:**\n• Mix: Portland cement + sand + gravel + water\n• Standard ratio: 1:2:4 (cement:sand:gravel)\n• Curing takes 28 days for full strength\n• Reinforced with steel bars (rebar) for tension strength\n\n🛣️ **Road construction:**\n1. Survey and design (gradient, drainage, width)\n2. Subgrade preparation — compact natural soil\n3. Sub-base layer — crushed stone (200–300mm)\n4. Base layer — compacted gravel or macadam\n5. Surface — asphalt or concrete\n\n🌉 **Bridges:**\n• Beam, arch, suspension, or cable-stayed types\n• Foundation depth depends on soil bearing capacity\n• Design must account for load, wind, and thermal expansion\n\nKey principle: **every structure must be designed for the worst-case load it may ever carry**, with a safety factor of at least 1.5–2.0.`,
      fr: `Ingénierie civile: le béton est un mélange ciment:sable:gravier (1:2:4). Les routes sont construites en couches: sous-grade, sous-base, base, surface. Les ponts doivent être dimensionnés pour les charges extrêmes avec un facteur de sécurité.`,
      rw: `Injiniyeri ya sivik: Béton ivangwa nk'1:2:4 (sima:ibyondo:amabuye). Inzira zubakwa mu nzego: umusingi, ibuye ryanyunyutse, hanyuma ifasi. Inzuzo zigomba kwandikwa zishobora gutunika umutwaro munini.`,
      sw: `Uhandisi wa kiraia: Zege linachanganywa 1:2:4 (saruji:mchanga:kokoto). Barabara zinajengwa kwa tabaka: msingi, tabaka la chini, tabaka la juu, uso. Madaraja lazima yabuni kwa mzigo mbaya zaidi.`,
      ar: `الهندسة المدنية: الخرسانة بنسبة 1:2:4 (إسمنت:رمل:حصى). الطرق تُبنى بطبقات: طبقة الأساس، الطبقة الفرعية، السطح. يجب تصميم كل هيكل لأسوأ حمل محتمل.`,
    });
  }

  // ── Philosophy: free will ─────────────────────────────────────────────────
  if (/free will|determinism|philosophy.*choice|do we have.*choice|are we free|philosophie|falsafa/i.test(p)) {
    return pick(lang, {
      en: `**Free will — the philosophical debate:**\n\nDo humans freely choose their actions, or are all choices determined by prior causes?\n\n**Three main positions:**\n\n1. **Hard Determinism** — everything, including every human decision, is caused by prior events (physics, genes, upbringing). Free will is an illusion.\n\n2. **Libertarian Free Will** — humans have genuine agency; some choices are not fully determined by prior causes. We can truly do otherwise.\n\n3. **Compatibilism** (most popular today) — free will and determinism can both be true. Free will means acting on your own reasons without external coercion, even if those reasons were shaped by prior causes. (Hume, Kant, most contemporary philosophers)\n\n**Why it matters:** Moral responsibility, criminal punishment, and how we think about personal achievement all depend on this question.`,
      fr: `Le libre arbitre pose la question: nos choix sont-ils vraiment libres ou déterminés par des causes antérieures? Le déterminisme dit tout est causé. Le compatibilisme (Hume, Kant) dit que liberté et déterminisme coexistent si on agit selon ses propres raisons sans coercition.`,
      rw: `Ikibazo cya philosophie cy'ubwigenge: ese twihitiyamo nyakuri cyangwa ibikorwa byacu byose bishinzwe n'impamvu z'imbere? Determinism ivuga ko byose bishinzwe. Compatibilism ivuga ko ubwigenge n'impamvu bigishobora kubaho hamwe.`,
      sw: `Hiari huru — mjadala wa falsafa: Je, binadamu wanachagua kwa uhuru au maamuzi yao yote yamesababishwa na matukio ya awali? Utambuzi-elimu (compatibilism) unasema hiari na uamuzi vinaweza kupatana ikiwa mtu anafanya kwa sababu zake mwenyewe.`,
      ar: `الإرادة الحرة — النقاش الفلسفي: هل يختار البشر أفعالهم بحرية أم أن كل اختيار محدد بأسباب سابقة؟ الحتمية تقول كل شيء محدد. التوافقية (هيوم، كانط) تقول الإرادة الحرة والحتمية يمكن أن يتعايشا.`,
    });
  }

  // ── Philosophy: meaning of life ───────────────────────────────────────────
  if (/meaning.*life|purpose.*life|why.*exist|philosophie.*vie|falsafa.*maisha|sens.*vie/i.test(p)) {
    return pick(lang, {
      en: `**The meaning of life — philosophical perspectives:**\n\n🏛️ **Aristotle (Eudaimonia):** The purpose of life is to flourish — to develop your unique capacities and live virtuously in community with others.\n\n🕉️ **Existentialism (Sartre, Camus):** Life has no inherent meaning; we create our own. "Existence precedes essence." The struggle to create meaning in an indifferent universe is itself the human condition.\n\n🌸 **Buddhism:** Suffering comes from attachment. The path to meaning is reducing craving, practicing mindfulness, and cultivating compassion.\n\n⚡ **Nietzsche:** Create your own values. The "will to power" — striving to master yourself and grow — is what gives life meaning.\n\n🔬 **Science perspective:** From a biological view, life's "purpose" is to survive and reproduce. But humans transcend biology through culture, art, relationships, and inquiry.\n\nMost philosophers agree: **the question itself — asking "why" — is distinctly human and worth pursuing.**`,
      fr: `Le sens de la vie selon différentes philosophies: Aristote (l'épanouissement), l'Existentialisme (Sartre — nous créons notre propre sens), le Bouddhisme (réduire la souffrance), Nietzsche (créer ses propres valeurs).`,
      rw: `Incamake y'ubuzima: Aristotle avuga ko kubaho neza no gutunga umugenzi ni we murimo w'ubuzima. Sartre avuga nta nyungu ubuzima bufite ubwabibundi — turayikoraho ubwacu. Boudhisme ivuga ko gutunga akamwe gutuma ubuzima bugira igisobanuro.`,
      sw: `Maana ya maisha: Aristotle — kustawi na kuishi kwa wema. Usistenzialisti (Sartre) — tunaunda maana yetu wenyewe. Ubudha — kupunguza matamanio kupunguza maumivu. Nietzsche — unda maadili yako mwenyewe.`,
      ar: `معنى الحياة: أرسطو — الازدهار والفضيلة. الوجودية (سارتر) — نحن نصنع معنانا. البوذية — تقليل الرغبات. نيتشه — اصنع قيمك الخاصة. العلم — البيولوجيا تقول البقاء والتكاثر، لكن الإنسان يتجاوز ذلك بالثقافة.`,
    });
  }

  // ── Science: climate change ────────────────────────────────────────────────
  if (/climate change|global warm|greenhouse.*effect|CO2.*atmosph|carbon.*emissions?|ikirere|hali ya hewa|مناخ/i.test(p)) {
    return pick(lang, {
      en: `**Climate change — the science:**\n\n🌍 **What it is:** The long-term shift in global temperatures and weather patterns, primarily caused by human activity since the 1800s.\n\n🔥 **Cause:** Burning fossil fuels (coal, oil, gas) releases CO₂ and methane. These gases trap heat in the atmosphere — the greenhouse effect. CO₂ is now at 420 ppm, the highest in 800,000 years.\n\n📊 **Effects so far:**\n• Earth has warmed ~1.2°C since pre-industrial times\n• Sea level risen ~20cm since 1900\n• More frequent extreme weather events\n• Arctic sea ice declining\n• Coral reef bleaching\n\n⚡ **Solutions:**\n• Renewable energy (solar, wind, hydro)\n• Electric vehicles\n• Reforestation\n• Carbon capture\n• Energy efficiency\n\nAfrica is disproportionately affected despite contributing only ~4% of global emissions.`,
      fr: `Le changement climatique est causé par les émissions de CO₂ qui piègent la chaleur. La Terre a déjà réchauffé de 1,2°C. Les solutions incluent les énergies renouvelables, les véhicules électriques et la reforestation.`,
      rw: `Ibituruka by'ikirere (climate change) bituruka ku bucanye bwa lisansi ya lisansi (pétrole, gaz, makara) birekura CO₂ itekera ubushyuhe. Isi yashyushye na 1,2°C. Ibisubizo: ingufu zituruka ku zuba no mu mazi, amashanyarazi y'imodoka, gutera ibiti.`,
      sw: `Mabadiliko ya tabianchi yanasababishwa na uchomaji wa mafuta ya kisukuku (makaa, mafuta, gesi) unaotoa CO₂. Dunia imejoto kwa 1.2°C. Suluhisho: nishati mbadala, magari ya umeme, upandaji miti.`,
      ar: `تغيّر المناخ ناجم عن حرق الوقود الأحفوري الذي يطلق CO₂ ويحبس الحرارة. ارتفعت درجة حرارة الأرض 1.2°C. الحلول: الطاقة المتجددة، السيارات الكهربائية، إعادة التشجير.`,
    });
  }

  // ── Science: human body / biology ────────────────────────────────────────
  if (/how.*body.*work|human.*biology|immune.*system|how.*heart.*work|dna.*explain|cell.*biology|ubuzima|afya|صحة الجسم/i.test(p)) {
    return pick(lang, {
      en: `**How the human body works (key systems):**\n\n❤️ **Circulatory:** Heart pumps blood carrying oxygen and nutrients to every cell. Adult heart beats ~70 times/minute, pumping ~5 litres/minute.\n\n🫁 **Respiratory:** Lungs extract oxygen from air; blood carries O₂ to cells and returns CO₂ to be exhaled.\n\n🛡️ **Immune system:** White blood cells identify and destroy pathogens. Vaccines train it to recognise specific threats without getting sick.\n\n🧬 **DNA:** Every cell contains your complete genetic code (~3 billion base pairs). DNA instructs cells how to build proteins, which do almost everything in the body.\n\n🧠 **Brain:** ~86 billion neurons connected by ~100 trillion synapses. Controls all body functions and generates consciousness.\n\n🔑 **Key health principle:** Sleep (7–9h), hydration (2L/day), movement (30 min/day), and varied nutrition cover 80% of health maintenance.`,
      fr: `Le corps humain: le cœur pompe le sang (70 battements/min), les poumons extraient l'oxygène, le système immunitaire combat les infections, l'ADN code toutes les protéines, le cerveau a 86 milliards de neurones.`,
      rw: `Umubiri w'umuntu: Umutima ukubita inshuro 70 ku munota utumya amaraso. Ibihaha byakuramo oxygen mu kirere. Sisiteme y'inzego zimaro irwanya indwara. ADN ifite amabwiriza yo kubaka proteine. Ubwonko bufite neurons izihumbi 86.`,
      sw: `Mwili wa binadamu: Moyo hudunda mara 70/dakika, kupeleka damu. Mapafu hutoa oksijeni. Mfumo wa kinga hupigana na maradhi. DNA ina maagizo yote ya kujenga protini. Ubongo una niuroni 86 bilioni.`,
      ar: `جسم الإنسان: القلب يضخ 70 نبضة/دقيقة. الرئتان تستخرجان الأكسجين. الجهاز المناعي يحارب المسببات المرضية. الحمض النووي يحتوي تعليمات بناء البروتينات. الدماغ يحتوي 86 مليار خلية عصبية.`,
    });
  }

  // ── Business: how to start ────────────────────────────────────────────────
  if (/how.*start.*business|start.*company|business.*plan|entrepreneurship|ubucuruzi.*tangira|biashara.*anza|كيف.*أبدأ.*عمل/i.test(p)) {
    return pick(lang, {
      en: `**How to start a business — key steps:**\n\n1. **Validate the idea** — Does a real problem exist? Who has this problem? Will they pay to solve it?\n2. **Research the market** — Size, competitors, customer segments. Talk to 20 potential customers before building anything.\n3. **Choose a structure** — Sole trader, LLC, corporation (affects tax and liability)\n4. **Write a business plan** — Problem, solution, market size, revenue model, costs, team\n5. **Register** — Get business registration, TIN (tax ID), and any required licences\n6. **Fund the business** — Savings, family/friends, bank loan, angel investor, grants\n7. **Build your product/service** — Start minimal (MVP) and iterate based on feedback\n8. **Market and sell** — Social media, referrals, cold outreach, partnerships\n9. **Track finances** — Separate business account, record every transaction, pay taxes\n10. **Iterate** — Most successful businesses pivot several times before finding product-market fit\n\nIn Rwanda: register at RDB (Rwanda Development Board) online at rdb.rw.`,
      fr: `Étapes pour créer une entreprise: valider l'idée, étudier le marché, choisir une structure juridique, écrire un business plan, s'enregistrer (RDB au Rwanda), financer, construire le produit, commercialiser, suivre les finances.`,
      rw: `Intambwe zo gutangira ubucuruzi: 1. Menya niba hari ikibazo nyacyo 2. Reba isoko 3. Hitamo imiterere ya sosiyete 4. Andika plan y'ubucuruzi 5. Iyandikishe muri RDB 6. Shaka inkunga 7. Ubake serivisi/igicuruzwa 8. Curuzisha 9. Kurikirana amafaranga 10. Hindura buri gihe.`,
      sw: `Hatua za kuanzisha biashara: 1. Thibitisha wazo 2. Tafiti soko 3. Chagua muundo wa kisheria 4. Andika mpango wa biashara 5. Sajili 6. Pata fedha 7. Jenga bidhaa/huduma 8. Uza 9. Fuatilia fedha 10. Endelea kuboresha.`,
      ar: `خطوات بدء عمل تجاري: 1. التحقق من الفكرة 2. دراسة السوق 3. اختيار الهيكل القانوني 4. كتابة خطة عمل 5. التسجيل 6. التمويل 7. بناء المنتج/الخدمة 8. التسويق والبيع 9. تتبع المالية 10. التكيف المستمر.`,
    });
  }

  // ── Education: how to study effectively ───────────────────────────────────
  if (/how.*study|study.*tips|learn.*faster|memory.*improve|effective.*learning|gukuramu.*kumenya|kusoma.*vizuri|كيف.*أدرس/i.test(p)) {
    return pick(lang, {
      en: `**Evidence-based study techniques:**\n\n📚 **Most effective (science-backed):**\n1. **Spaced repetition** — review material at increasing intervals (1 day, 3 days, 1 week, 1 month). Apps: Anki\n2. **Active recall** — test yourself instead of re-reading. Close the book and write what you remember.\n3. **The Feynman technique** — explain the concept in simple words as if teaching a child. Gaps reveal what you don't know.\n4. **Interleaving** — mix different subjects in one session rather than blocking one topic all day.\n\n⏰ **Study habits:**\n• Work in 25–50 minute blocks with 5–10 min breaks (Pomodoro)\n• Sleep consolidates memory — study before sleeping for better retention\n• Exercise boosts brain neuroplasticity\n• Test anxiety is reduced by writing worries down before an exam\n\n❌ **What doesn't work:** Highlighting, re-reading, cramming the night before.`,
      fr: `Techniques d'apprentissage efficaces: répétition espacée, rappel actif (testez-vous), technique Feynman (expliquez simplement), interleaving (mélangez les sujets). Évitez de surligner et relire.`,
      rw: `Uburyo bwiza bwo kwiga: 1. Powtition ya intervals (reba nyuma ya 1 d, 3 d, 1 w) 2. Kwibaza ibibazo (aho gusubira gusoma) 3. Feynman — sobanura nk'urwana ikibana 4. Interleaving — vanga inzego mu isomo rimwe.`,
      sw: `Mbinu bora za kusoma: 1. Kurudia kwa muda (baada ya siku 1, 3, wiki 1) 2. Kujijaribu (badala ya kusoma tena) 3. Mbinu ya Feynman — eleza kwa maneno rahisi 4. Kuchanganya masomo. Usiseme, epuka kusisitiza tu.`,
      ar: `تقنيات الدراسة الفعالة: 1. التكرار المتباعد (راجع بعد 1، 3 أيام، أسبوع) 2. الاستذكار النشط (اختبر نفسك) 3. أسلوب فاينمان (اشرح ببساطة) 4. التداخل (امزج المواضيع). تجنب مجرد القراءة المتكررة.`,
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // FINANCE & ACCOUNTING — 100+ questions from training bank (Parts 6+)
  // ══════════════════════════════════════════════════════════════════════════

  // ── Financial position / company performance ─────────────────────────────
  if (/financial.*position|company.*performance|how.*company.*doing|ikigo.*imari|situation.*financière|hali.*fedha/i.test(p)) {
    return pick(lang, {
      en: `To see your company's financial position, ask me:\n\n• **"Finance summary"** — net profit/loss, total income vs expenses\n• **"Show finance this month"** — month-to-date performance\n• **"How much did we collect today?"** — daily collection summary\n• **"Which vehicles are generating losses?"** — per-vehicle profitability\n\nFor a full P&L report: Finance → Income Statement → Export Excel`,
      fr: `Pour voir la situation financière de votre entreprise, demandez:\n• "Résumé financier" — bénéfice/perte net\n• "Finance ce mois" — performance mensuelle\n• Finance → Compte de résultat → Exporter Excel`,
      rw: `Kugira ubone imari y'ikigo cyawe, baza:\n• "Incamake y'imari" — inyungu/igihombo\n• "Finance uku kwezi" — imikorere y'ukwezi\n• Finance → Income Statement → Excel`,
      sw: `Ili kuona hali ya fedha ya kampuni yako, uliza:\n• "Muhtasari wa fedha" — faida/hasara\n• "Fedha mwezi huu" — utendaji wa mwezi\n• Fedha → Taarifa ya Mapato → Excel`,
      ar: `لرؤية الوضع المالي لشركتك، اسأل:\n• "ملخص مالي" — صافي الربح/الخسارة\n• "المالية هذا الشهر" — الأداء الشهري\n• المالية ← قائمة الدخل ← تصدير Excel`,
    });
  }

  // ── Accounts receivable / money customers owe ────────────────────────────
  if (/accounts? receivable|money.*owe.*us|customers?.*owe|outstanding.*balance|overdue.*invoice|customer.*debt|abakiriya.*imyenda|créances?|madeni.*wateja/i.test(p)) {
    return pick(lang, {
      en: `**Accounts Receivable in ARTIC VMS:**\n\nTo see what customers owe your company:\n\n• Go to **Finance → Invoices** to see outstanding customer invoices\n• Filter by "Overdue" to see invoices past their due date\n• Click any customer to see their full payment history\n• Use **Reports → Customer Debt Ageing** for a full receivables report\n\nFor moto driver debts specifically: **Vehicle Report → Daily Collection** shows each driver's cumulative debt.\n\nAsk me: "Which drivers have debt?" for the full debt list from live data.`,
      fr: `**Créances clients dans ARTIC VMS:**\n\nPour voir ce que les clients doivent:\n• Finance → Factures → filtrer par "En retard"\n• Rapports → Ancienneté des créances\n• Pour les dettes chauffeurs: Rapport véhicule → Collecte quotidienne`,
      rw: `**Amafaranga abakiriya batanduye muri ARTIC VMS:**\n\n• Genda kuri Finance → Invoices → "Overdue"\n• Raporo → Customer Debt Ageing\n• Imyenda y'abashoferi: Vehicle Report → Daily Collection\n• Baza: "Ni abahe bashoferi bafite imyenda?"`,
      sw: `**Madeni ya wateja katika ARTIC VMS:**\n\n• Nenda kwenye Fedha → Ankara → "Zilopendekezwa"\n• Ripoti → Umri wa Madeni ya Wateja\n• Madeni ya madereva: Ripoti ya Gari → Ukusanyaji wa Kila Siku`,
      ar: `**الذمم المدينة في ARTIC VMS:**\n\n• اذهب إلى المالية ← الفواتير ← "متأخر"\n• التقارير ← تقادم الذمم المدينة\n• ديون السائقين: تقرير المركبة ← التحصيل اليومي`,
    });
  }

  // ── Accounts payable / what company owes ────────────────────────────────
  if (/accounts? payable|what.*we.*owe|money.*owe.*supplier|supplier.*invoice|supplier.*payment|abatanga.*imyenda|dettes? fournisseur/i.test(p)) {
    return pick(lang, {
      en: `**Accounts Payable in ARTIC VMS:**\n\nTo track what your company owes:\n\n• Go to **Finance → Expenses** to see all recorded expenses\n• Filter by supplier/vendor in the expense list\n• **Finance → Expenses → Export** gives you a full supplier payment history\n\nFor vehicle-related supplier payments (fuel, maintenance):\n• **Vehicle Report → Expenses** broken down by vehicle and category\n\n💡 Tip: Use expense categories (FUEL, MAINTENANCE, FINE, OTHER) to track different supplier types.`,
      fr: `**Dettes fournisseurs dans ARTIC VMS:**\n\n• Finance → Dépenses — toutes les dépenses enregistrées\n• Filtrez par fournisseur/catégorie\n• Rapport véhicule → Dépenses pour les coûts par véhicule`,
      rw: `**Amafaranga ikigo gitanduye muri ARTIC VMS:**\n\n• Finance → Expenses — ibyakoreshejwe byose\n• Shungura na categorie (FUEL, MAINTENANCE)\n• Vehicle Report → Expenses — amafaranga ya buri modoka`,
      sw: `**Madeni ya wasambazaji katika ARTIC VMS:**\n\n• Fedha → Gharama — gharama zote zilizorekodiwa\n• Chuja kwa wasambazaji/aina\n• Ripoti ya Gari → Gharama kwa gharama kwa kila gari`,
      ar: `**الذمم الدائنة في ARTIC VMS:**\n\n• المالية ← المصروفات — كل المصروفات المسجلة\n• قسّم حسب الموردين/الفئة\n• تقرير المركبة ← المصروفات للتكاليف حسب كل مركبة`,
    });
  }

  // ── Cash flow questions ──────────────────────────────────────────────────
  if (/cash.*flow|cash.*balance|cash.*position|liquidity|amafaranga.*bubiko|flux.*trésorerie|mtiririko.*fedha|تدفق.*نقدي/i.test(p)) {
    return pick(lang, {
      en: `**Cash Flow in ARTIC VMS:**\n\n📊 **Daily cash flow:**\n• Ask me: "how much did we collect today?" — live daily collection total\n• Ask me: "show today's payments" — payment-by-payment breakdown\n\n📈 **Monthly cash flow:**\n• Finance → Income Statement → shows all inflows (income) vs outflows (expenses)\n• Net cash = Total income − Total expenses\n\n📋 **Cash flow forecast:**\n• Based on your daily rate × number of active bikes × days remaining in month\n• Finance → Reports → Monthly Projection\n\n💡 **Formula:** Net cash flow = Σ(daily collections) − Σ(monthly expenses)`,
      fr: `**Flux de trésorerie dans ARTIC VMS:**\n\n• Demandez: "combien avons-nous collecté aujourd'hui?" — recettes journalières\n• Finance → Compte de résultat — revenus vs dépenses\n• Flux net = Revenus totaux − Dépenses totales`,
      rw: `**Amafaranga yinjira n'asohoka muri ARTIC VMS:**\n\n• Baza: "twinjije angahe uyu munsi?" — ubukusanyirize bwa buri munsi\n• Finance → Income Statement — inkomoko vs ibyakoreshejwe\n• Net cash = Inkomoko yose − Ibyakoreshejwe byose`,
      sw: `**Mtiririko wa fedha katika ARTIC VMS:**\n\n• Uliza: "tulikusanya kiasi gani leo?" — ukusanyaji wa kila siku\n• Fedha → Taarifa ya Mapato — mapato vs gharama\n• Mtiririko wa fedha = Mapato yote − Gharama zote`,
      ar: `**التدفق النقدي في ARTIC VMS:**\n\n• اسأل: "كم جمعنا اليوم؟" — مجموع التحصيل اليومي\n• المالية ← قائمة الدخل — الإيرادات مقابل المصروفات\n• صافي التدفق = إجمالي الدخل − إجمالي المصروفات`,
    });
  }

  // ── Budget management ────────────────────────────────────────────────────
  if (/budget|ingengo.*imari|ingengo.*y'imwaka|dépenses? prévues?|matumizi.*yaliyopangwa|ميزانية/i.test(p)) {
    return pick(lang, {
      en: `**Budget management in ARTIC VMS:**\n\nARTIC VMS tracks actual income and expenses. For budget comparison:\n\n1. **Set expected daily rates** in each driver's contract (this is your "budget")\n2. **AUTOEARN report** shows actual vs expected per driver daily\n3. **FABU report** shows actual vs expected per vehicle monthly\n4. **Income Statement** shows overall actual vs your financial targets\n\n📊 **Key budget ratios:**\n• Collection rate = Actual collected ÷ Expected × 100%\n• Expense ratio = Total expenses ÷ Total income × 100%\n• If expense ratio > 70% → profitability is at risk\n\n💡 Tip: Review the FABU report monthly to identify underperforming vehicles and adjust rates.`,
      fr: `**Gestion budgétaire dans ARTIC VMS:**\n\nARTIC suit les revenus et dépenses réels. Pour la comparaison budgétaire:\n1. Taux quotidien attendu dans le contrat = votre "budget"\n2. Rapport AUTOEARN = réel vs attendu par chauffeur\n3. Rapport FABU = réel vs attendu par véhicule\n• Taux de collecte = Collecté ÷ Attendu × 100%`,
      rw: `**Gucunga ingengo y'imari muri ARTIC VMS:**\n\nARTIC ikurikirana inkomoko n'ibyakoreshejwe nyacyo:\n1. Ikiguzi cy'umunsi mu amasezerano = "ingengo yawe"\n2. Raporo ya AUTOEARN = nyacyo vs iteganijwe ku mushoferi\n3. Raporo ya FABU = nyacyo vs iteganijwe ku imodoka\n• Igipimo cyo gukusanya = Yakiriwe ÷ Yateganijwe × 100%`,
      sw: `**Usimamizi wa bajeti katika ARTIC VMS:**\n\nARTIC inafuatilia mapato na gharama halisi:\n1. Kiwango cha kila siku katika mkataba = "bajeti yako"\n2. Ripoti ya AUTOEARN = halisi vs inayotarajiwa kwa dereva\n3. Ripoti ya FABU = halisi vs inayotarajiwa kwa gari`,
      ar: `**إدارة الميزانية في ARTIC VMS:**\n\nتتبع ARTIC الدخل والمصروفات الفعلية:\n1. المعدل اليومي المتوقع في العقد = "ميزانيتك"\n2. تقرير AUTOEARN = الفعلي مقابل المتوقع لكل سائق\n3. تقرير FABU = الفعلي مقابل المتوقع لكل مركبة`,
    });
  }

  // ── Accounting / reconciliation ──────────────────────────────────────────
  if (/reconcili|accounting|bank.*statement|audit.*trail|double.*entry|muhtasari.*benki|rapprochement|تسوية.*حسابات/i.test(p)) {
    return pick(lang, {
      en: `**Accounting & Reconciliation in ARTIC VMS:**\n\n📋 **What ARTIC records:**\n• Every daily payment (DailyPayment table) — timestamped\n• Every income entry (CashFlow table)\n• Every expense (VehicleExpense table)\n• Who created each record (userId + timestamp)\n\n🔍 **Reconciliation process:**\n1. Export the daily collection report (AUTOEARN) for the period\n2. Cross-check with actual cash collected from drivers\n3. Flag any mismatches in the notes field\n4. Finance manager reviews and approves each entry\n\n📌 **Audit trail:** Every record in ARTIC has: createdAt, updatedAt, and the userId of who created/modified it. Full history is in the database.\n\n💡 For bank reconciliation: Finance → Export → CSV → compare with your bank statement.`,
      fr: `**Comptabilité et rapprochement dans ARTIC VMS:**\n\nARTIC enregistre chaque paiement avec horodatage et ID utilisateur. Pour le rapprochement:\n1. Exporter le rapport AUTOEARN (Excel)\n2. Comparer avec les encaissements réels\n3. Signaler les écarts\n4. Validation par le responsable financier`,
      rw: `**Kuhuza ibaruramari muri ARTIC VMS:**\n\nARTIC ibika buri kwishyu hamwe n'itariki n'uwabyanditse:\n1. Sohora raporo ya AUTOEARN (Excel)\n2. Gereranya n'amafaranga yakiriwe nyacyo\n3. Garagaza amakosa\n4. Finance Manager ahite abyemeza`,
      sw: `**Uhasibu na upatanisho katika ARTIC VMS:**\n\nARTIC inarekodia kila malipo na alama ya wakati:\n1. Hamisha ripoti ya AUTOEARN (Excel)\n2. Linganisha na pesa halisi zilizokusanywa\n3. Angazia tofauti\n4. Meneja wa fedha anapitisha`,
      ar: `**المحاسبة والتسوية في ARTIC VMS:**\n\nتسجّل ARTIC كل دفعة مع طابع زمني ومعرف المستخدم:\n1. تصدير تقرير AUTOEARN (Excel)\n2. المقارنة مع النقد الفعلي المحصّل\n3. الإشارة إلى أي تناقضات\n4. مراجعة مدير المالية وموافقته`,
    });
  }

  // ── Tax questions ────────────────────────────────────────────────────────
  if (/\btax\b|taxation|imisoro|impôts?|ضريبة|kodi.*mapato|tva|vat|withholding/i.test(p)) {
    return pick(lang, {
      en: `**Tax & Compliance in Rwanda:**\n\n📋 **Key taxes for transport businesses:**\n• **VAT (TVA):** 18% on taxable goods/services. Registered if annual turnover > RWF 20M\n• **CIT (Corporate Income Tax):** 30% on net profit\n• **PAYE:** Tax deducted from employee salaries. Rate: 0–30% based on income band\n• **Withholding Tax:** 15% on payments to non-residents; 3–5% on some local services\n• **Motor Vehicle Tax:** Annual road tax per vehicle based on engine size\n\n🏛️ **Rwanda Revenue Authority (RRA):**\n• File VAT returns monthly (by 15th of following month)\n• File income tax annually (by 30 June)\n• Register at: www.rra.gov.rw\n\n📊 In ARTIC VMS: Finance → Export income/expense data → use for tax filing`,
      fr: `**Fiscalité au Rwanda:**\n\n• TVA: 18% (si CA > RWF 20M)\n• Impôt sur les sociétés: 30% du bénéfice net\n• PAYE: impôt sur salaires (0-30%)\n• Taxe sur véhicule: annuelle par véhicule\n• RRA: www.rra.gov.rw — déclarations mensuelles TVA, annuelles IS`,
      rw: `**Imisoro y'ubucuruzi bw'imodoka mu Rwanda:**\n\n• TVA: 18% (niba inkomoko irenze RWF 20M/umwaka)\n• Umusoro ku nyungu: 30% z'inyungu nyacyo\n• PAYE: umusoro w'abakozi\n• Umusoro w'imodoka: buri mwaka\n• RRA: www.rra.gov.rw — Tangaza buri kwezi (TVA), buri mwaka (IS)`,
      sw: `**Kodi nchini Rwanda:**\n\n• VAT: 18% (ikiwa mauzo > RWF 20M)\n• Kodi ya kampuni: 30% ya faida halisi\n• PAYE: kodi ya mshahara wa wafanyakazi\n• Kodi ya gari: kila mwaka\n• RRA: www.rra.gov.rw`,
      ar: `**الضرائب في رواندا:**\n\n• ضريبة القيمة المضافة: 18% (إذا تجاوز الإيراد 20 مليون فرنك)\n• ضريبة الشركات: 30% من صافي الربح\n• PAYE: ضريبة الرواتب\n• ضريبة المركبة: سنوية\n• RRA: www.rra.gov.rw`,
    });
  }

  // ── Break-even analysis ───────────────────────────────────────────────────
  if (/break.?even|when.*profit|how.*many.*to.*profit|profitability.*analysis|analyse.*rentabilité|uchambuzi.*faida/i.test(p)) {
    return pick(lang, {
      en: `**Break-even analysis for motorcycle fleet:**\n\n📐 **Formula:**\nBreak-even bikes = Fixed monthly costs ÷ (Daily rate − Daily variable cost)\n\n**Example:**\n• Fixed costs: RWF 500,000/month (rent, salaries, insurance)\n• Daily rate per bike: RWF 6,000\n• Daily variable cost: RWF 500 (maintenance reserve)\n• Net per bike per day: RWF 5,500\n• Monthly net per bike: RWF 5,500 × 25 days = RWF 137,500\n• Break-even bikes: 500,000 ÷ 137,500 = **4 bikes**\n\nAnything above 4 active bikes = profit.\n\nAsk me "finance summary" to see your actual numbers, then I can calculate your specific break-even.`,
      fr: `**Analyse du seuil de rentabilité:**\n\nMotos pour l'équilibre = Coûts fixes mensuels ÷ (Taux journalier − Coût variable journalier)\n\nExemple: Coûts fixes 500 000 RWF ÷ (6 000 − 500 RWF × 25 jours) = 4 motos`,
      rw: `**Ibaruramari ryo kumenya imodoka zingahe zigomba gukora:**\n\nFormule: Motos zigomba = Amafaranga ateganijwe ku kwezi ÷ (Ikiguzi ku munsi − Amafaranga ya maintenance)\n\nUrugero: 500 000 ÷ (6 000 − 500) × 25 = Moto 4 ntarengwa`,
      sw: `**Uchambuzi wa usawa wa biashara:**\n\nFomula: Pikipiki zinazohitajika = Gharama za kudumu za mwezi ÷ (Kiwango cha kila siku − Gharama ya kila siku inayobadilika)\n\nMfano: 500 000 ÷ (6 000 − 500) × 25 = Pikipiki 4`,
      ar: `**تحليل نقطة التعادل:**\n\nالمعادلة: الدراجات المطلوبة = التكاليف الثابتة الشهرية ÷ (المعدل اليومي − التكلفة المتغيرة اليومية)\n\nمثال: 500,000 ÷ (6,000 − 500) × 25 = 4 دراجات`,
    });
  }

  // ── ROI / Return on investment ─────────────────────────────────────────────
  if (/\b(roi|return on investment|payback period|investment.*return|ikiguzi.*cyasubijwe|retour.*investissement|faida.*uwekezaji)\b/i.test(p)) {
    return pick(lang, {
      en: `**ROI calculation for motorcycle fleet:**\n\n📐 **Formula:**\nROI = (Net annual profit ÷ Total investment) × 100%\n\n**Example:**\n• Motorcycle cost: RWF 1,500,000\n• Daily collection: RWF 6,000 × 25 days = RWF 150,000/month\n• Annual collection: RWF 1,800,000\n• Annual expenses (fuel, maintenance, insurance): RWF 400,000\n• Net annual profit: RWF 1,400,000\n• ROI = (1,400,000 ÷ 1,500,000) × 100% = **93%**\n• Payback period: 1,500,000 ÷ 150,000 = **10 months**\n\nAsk me "finance summary" for your actual figures, then I can calculate your real ROI.`,
      fr: `**Calcul du ROI pour une flotte de motos:**\n\nROI = (Bénéfice net annuel ÷ Investissement total) × 100%\n\nExemple: (1 400 000 ÷ 1 500 000) × 100% = 93%\nDélai de récupération: 10 mois`,
      rw: `**Ibaruramari ya ROI ku moto:**\n\nROI = (Inyungu y'umwaka ÷ Amafaranga yose yarishyuwe) × 100%\n\nUrugero: (1 400 000 ÷ 1 500 000) × 100% = 93%\nIgihe cyo gusubiza: amezi 10`,
      sw: `**Hesabu ya ROI kwa meli ya pikipiki:**\n\nROI = (Faida halisi ya mwaka ÷ Uwekezaji wote) × 100%\n\nMfano: (1,400,000 ÷ 1,500,000) × 100% = 93%\nMuda wa kurudisha: miezi 10`,
      ar: `**حساب العائد على الاستثمار:**\n\nعائد الاستثمار = (صافي الربح السنوي ÷ إجمالي الاستثمار) × 100%\n\nمثال: (1,400,000 ÷ 1,500,000) × 100% = 93%\nمدة الاسترداد: 10 أشهر`,
    });
  }

  // ── Profit margin ─────────────────────────────────────────────────────────
  if (/profit.*margin|net.*margin|gross.*profit|marge.*bénéfice|margin ya faida|هامش.*ربح/i.test(p)) {
    return pick(lang, {
      en: `**Profit margin calculations:**\n\n📐 **Formulas:**\n• Gross profit margin = (Revenue − COGS) ÷ Revenue × 100%\n• Net profit margin = Net profit ÷ Revenue × 100%\n• Operating margin = Operating profit ÷ Revenue × 100%\n\n**For motorcycle fleet business:**\n• Revenue = daily collections × active days\n• COGS = fuel + maintenance + insurance + GPS fees\n• Net profit = Revenue − all expenses\n\n**Industry benchmarks:**\n• Good net margin for moto taxi: 60–75%\n• Good net margin for cargo trucks: 15–25%\n• Good net margin for bus operations: 10–20%\n\nAsk me "finance summary" to calculate your actual margins.`,
      fr: `**Calcul des marges bénéficiaires:**\n\nMarge brute = (Revenus − Charges directes) ÷ Revenus × 100%\nMarge nette = Bénéfice net ÷ Revenus × 100%\n\nRepères sectoriels: moto taxi 60-75%, camions 15-25%, bus 10-20%`,
      rw: `**Ibaruramari y'inyungu:**\n\nMarge nette = Inyungu nyacyo ÷ Inkomoko yose × 100%\n\nInyungu nziza mu moto taxi: 60-75%\nInyungu nziza mu camion: 15-25%`,
      sw: `**Hesabu ya faida:**\n\nFaida ya wavu = Faida halisi ÷ Mapato yote × 100%\n\nVigezo vizuri vya sekta: moto taxi 60-75%, malori 15-25%, mabasi 10-20%`,
      ar: `**حسابات هامش الربح:**\n\nهامش الربح الصافي = صافي الربح ÷ إجمالي الإيرادات × 100%\n\nمعايير القطاع: سيارات أجرة 60-75%، شاحنات 15-25%، حافلات 10-20%`,
    });
  }

  // ── Financial forecast / projection ──────────────────────────────────────
  if (/forecast|projection|predict.*revenue|next.*month.*income|eje.*amafaranga|prévision.*revenus|utabiri.*mapato|توقع.*إيرادات/i.test(p)) {
    return pick(lang, {
      en: `**Revenue forecasting for fleet business:**\n\n📐 **Simple projection formula:**\nProjected monthly revenue = (Active bikes × Daily rate × Expected working days)\n\n**Example:**\n• Active bikes: 15\n• Daily rate: RWF 6,000\n• Working days this month: 25\n• Projected: 15 × 6,000 × 25 = **RWF 2,250,000**\n\n**Factors to adjust for:**\n• Historical collection rate (if drivers pay 90% reliably, × 0.9)\n• Seasonal variation (rainy season may reduce 10–15%)\n• Maintenance downtime (assume 1–2 bikes off road at any time)\n\n**3-month forecast:**\nAsk me "finance summary" to get your current figures, then I'll calculate forward projections.`,
      fr: `**Prévision des revenus pour la flotte:**\n\nRevenu mensuel projeté = Motos actives × Taux journalier × Jours ouvrables\n\nExemple: 15 × 6 000 × 25 = 2 250 000 RWF\n\nAjustements: taux de collecte historique, variations saisonnières, temps d'arrêt maintenance`,
      rw: `**Guteganiriza inkomoko y'amamodoka:**\n\nInkomoko yateganijwe = Moto zirakora × Ikiguzi ku munsi × Iminsi y'akazi\n\nUrugero: 15 × 6 000 × 25 = 2 250 000 RWF`,
      sw: `**Utabiri wa mapato ya meli:**\n\nMapato yanayotarajiwa = Pikipiki zinazofanya kazi × Kiwango cha kila siku × Siku za kufanya kazi\n\nMfano: 15 × 6,000 × 25 = RWF 2,250,000`,
      ar: `**التنبؤ بإيرادات الأسطول:**\n\nالإيرادات المتوقعة = الدراجات النشطة × المعدل اليومي × أيام العمل\n\nمثال: 15 × 6,000 × 25 = 2,250,000 فرنك`,
    });
  }

  // ── Expense analysis / cost reduction ─────────────────────────────────────
  if (/reduc.*cost|cut.*expense|decrease.*spending|cost.*reduction|save.*money|gabanya.*amafaranga|réduire.*dépenses|punguza.*gharama|تقليل.*تكاليف/i.test(p)) {
    return pick(lang, {
      en: `**Cost reduction strategies for fleet businesses:**\n\n⛽ **Fuel costs (usually 30–40% of expenses):**\n• Install GPS — reduces fuel theft and idling\n• Set daily fuel budgets per vehicle\n• Use fuel cards with transaction limits\n• Optimise routes with GPS telemetry\n\n🔧 **Maintenance costs:**\n• Preventive maintenance schedule (every 5,000 km)\n• Track all repair costs per vehicle — identify chronic repair vehicles\n• Retire vehicles with repair costs > 50% of their value\n\n💰 **Driver costs:**\n• Enforce daily collection targets — unpaid amounts are lost revenue\n• Review daily rates annually and adjust to market\n• Use AMASEZERANO contract to legally enforce payment\n\n📊 **In ARTIC VMS:**\n• Finance → Expenses → sort by amount to find your biggest costs\n• Vehicle Report → FABU → identify loss-making vehicles`,
      fr: `**Réduction des coûts pour la flotte:**\n\n⛽ Carburant (30-40%): GPS, budget journalier, cartes carburant\n🔧 Maintenance: programme préventif, suivi des coûts par véhicule\n💰 Chauffeurs: faire respecter les objectifs de collecte\n📊 ARTIC VMS: Finance → Dépenses → trier par montant`,
      rw: `**Kugabanya amafaranga mu imodoka:**\n\n⛽ Lisansi (30-40%): GPS, ingengo y'umunsi, carte y'isoko\n🔧 Maintenance: porogaramu, gukurikirana amafaranga ya buri modoka\n💰 Abashoferi: gusaba ikiguzi cy'umunsi\n📊 ARTIC VMS: Finance → Expenses → sobanukirwa nini bitwara amafaranga menshi`,
      sw: `**Kupunguza gharama za meli:**\n\n⛽ Mafuta (30-40%): GPS, bajeti ya kila siku, kadi za mafuta\n🔧 Matengenezo: ratiba ya kuzuia, ufuatiliaji wa gharama\n💰 Madereva: kutekeleza malengo ya ukusanyaji\n📊 ARTIC VMS: Fedha → Gharama → panga kwa kiasi`,
      ar: `**استراتيجيات خفض التكاليف:**\n\n⛽ الوقود (30-40%): GPS، ميزانية يومية، بطاقات وقود\n🔧 الصيانة: جدول وقائي، تتبع التكاليف\n💰 السائقون: إنفاذ أهداف التحصيل\n📊 ARTIC VMS: المالية ← المصروفات ← رتّب حسب المبلغ`,
    });
  }

  // ── KPIs for transport business ───────────────────────────────────────────
  if (/kpi|key.*performance|performance.*indicator|metriques?|vipimo.*utendaji|مؤشرات.*أداء/i.test(p)) {
    return pick(lang, {
      en: `**Key KPIs for a motorcycle transport business:**\n\n📊 **Daily KPIs:**\n• Collection rate = Collected ÷ Expected × 100% (target: >85%)\n• Active bike rate = Active bikes ÷ Total bikes × 100% (target: >80%)\n• Debt accumulation = New debt ÷ Expected × 100% (target: <15%)\n\n📈 **Monthly KPIs:**\n• Revenue per bike = Total monthly revenue ÷ Active bikes\n• Cost per km = Total expenses ÷ Total km driven\n• Net profit margin = Net profit ÷ Revenue × 100% (target: >50%)\n• Driver retention rate = Drivers kept ÷ Start count × 100%\n\n📋 **Vehicle KPIs:**\n• Revenue per vehicle per day\n• Maintenance cost per vehicle per month\n• Downtime rate = Days in maintenance ÷ Total days × 100%\n\nAll these are available in ARTIC VMS: **AUTOEARN** (daily), **FABU** (monthly).`,
      fr: `**KPIs clés pour une flotte moto:**\n\nJournaliers: Taux de collecte (cible >85%), Taux de motos actives (>80%)\nMensuels: Revenu par moto, Coût par km, Marge nette (cible >50%)\nVéhicule: Revenu par jour, Coût maintenance, Taux d'immobilisation`,
      rw: `**KPI z'ingenzi z'ubucuruzi bwa moto:**\n\nBuri munsi: Igipimo cyo gukusanya (>85%), Moto zirakora (>80%)\nBuri kwezi: Inkomoko ku moto, Amafaranga ku km, Inyungu (>50%)\nImodoka: Inkomoko ku munsi, Maintenance, Igihe gitari gukora`,
      sw: `**KPI muhimu za biashara ya pikipiki:**\n\nKila siku: Kiwango cha ukusanyaji (>85%), Pikipiki zinazofanya kazi (>80%)\nKila mwezi: Mapato kwa pikipiki, Gharama kwa km, Faida (>50%)\nGari: Mapato kwa siku, Matengenezo, Kiwango cha kutofanya kazi`,
      ar: `**مؤشرات الأداء الرئيسية لأعمال الدراجات:**\n\nيومية: معدل التحصيل (>85%)، معدل الدراجات النشطة (>80%)\nشهرية: الإيراد لكل دراجة، التكلفة لكل كم، هامش الربح (>50%)\nمركبة: الإيراد اليومي، تكلفة الصيانة، معدل التعطل`,
    });
  }

  // ── Rwanda-specific business knowledge ────────────────────────────────────
  if (/rwanda.*business|ikigo.*rwanda|start.*business.*rwanda|register.*company.*rwanda|rdb.*registration|sosiyete.*rwanda/i.test(p)) {
    return pick(lang, {
      en: `**Starting a business in Rwanda:**\n\n🏛️ **Registration (RDB — Rwanda Development Board):**\n• Online: www.rdb.rw → Business Registration\n• Documents: National ID, company name, nature of business, registered office\n• Cost: Free for Rwandan citizens\n• Time: 6 hours for basic registration\n• You receive: TIN (Tax Identification Number) + Certificate of Incorporation\n\n📋 **For transport companies:**\n• Register at RDB (company formation)\n• Get RURA licence for public passenger transport\n• Register vehicles at REMA and RNP (Rwanda National Police)\n• Enrol drivers in Rwanda Driving License system\n• Register for RSSB (social security) if employing staff\n\n💡 **Free zones:** Technology and manufacturing companies may qualify for tax holidays in Rwanda.`,
      fr: `**Créer une entreprise au Rwanda:**\n\nEnregistrement au RDB (www.rdb.rw): gratuit pour citoyens rwandais, 6 heures.\nPour les sociétés de transport: licence RURA, enregistrement véhicules, permis chauffeurs, RSSB.`,
      rw: `**Gutangira sosiyete mu Rwanda:**\n\nIyandikisho muri RDB (www.rdb.rw): ku baturage b'u Rwanda niriya, amasaha 6.\nKu masosiyete y'imodoka: uruhushya rwa RURA, kwandika imodoka, impushya z'abashoferi, RSSB.`,
      sw: `**Kuanzisha biashara nchini Rwanda:**\n\nUsajili katika RDB (www.rdb.rw): bila malipo kwa raia wa Rwanda, masaa 6.\nKwa kampuni za usafiri: leseni ya RURA, usajili wa magari, leseni za madereva, RSSB.`,
      ar: `**بدء عمل تجاري في رواندا:**\n\nالتسجيل في RDB (www.rdb.rw): مجاني للمواطنين، 6 ساعات.\nلشركات النقل: ترخيص RURA، تسجيل المركبات، رخص السائقين، RSSB.`,
    });
  }

  // ── Exchange rate / currency ───────────────────────────────────────────────
  if (/exchange rate|dollar.*franc|euro.*franc|usd.*rwf|currency.*convert|ihindurwa ry'amafaranga|taux.*change|kubadilisha.*fedha|سعر.*صرف/i.test(p)) {
    return pick(lang, {
      en: `**Rwanda Franc (RWF) exchange rates:**\n\nI don't have live exchange rates, but I can help you find them:\n\n• **National Bank of Rwanda (BNR):** www.bnr.rw → Markets → Exchange Rates (official daily rates)\n• **Google:** Search "USD to RWF" for real-time rate\n• **Oanda:** www.oanda.com for historical rates\n\n**Common reference rates (approximate — always check BNR for official):**\n• 1 USD ≈ 1,300–1,350 RWF (varies daily)\n• 1 EUR ≈ 1,400–1,450 RWF\n• 1 GBP ≈ 1,600–1,650 RWF\n• 1 KES (Kenya Shilling) ≈ 10–11 RWF\n\n💡 For ARTIC VMS reports: currency is set per organisation. Update in Settings → Organisation → Currency.`,
      fr: `**Taux de change du franc rwandais:**\n\nTaux officiels: www.bnr.rw → Marchés → Taux de change\n1 USD ≈ 1 300-1 350 RWF | 1 EUR ≈ 1 400-1 450 RWF`,
      rw: `**Ihindurwa ry'amafaranga y'u Rwanda:**\n\nAmasoko asanzwe: www.bnr.rw → Markets → Exchange Rates\n1 USD ≈ 1 300-1 350 RWF | 1 EUR ≈ 1 400-1 450 RWF`,
      sw: `**Viwango vya kubadilisha fedha za Rwanda:**\n\nViwango rasmi: www.bnr.rw → Masoko → Viwango vya Kubadilisha\n1 USD ≈ RWF 1,300-1,350 | 1 EUR ≈ RWF 1,400-1,450`,
      ar: `**أسعار صرف الفرنك الرواندي:**\n\nالأسعار الرسمية: www.bnr.rw → الأسواق → أسعار الصرف\n1 دولار ≈ 1,300-1,350 فرنك | 1 يورو ≈ 1,400-1,450 فرنك`,
    });
  }

  // ── 300+ Training: User feedback / correction handling ───────────────────
  if (/wrong|incorrect|not right|not accurate|bad answer|that.*wrong|answer.*bad|ubwunzi|réponse.*fausse|jibu.*baya|إجابة.*خاطئة/i.test(p)) {
    return pick(lang, {
      en: `I apologize that my previous answer was not accurate. 🙏\n\nTo correct me, you can:\n1. **Tell me the right answer:** "correct answer: [the right information]"\n2. **Teach me:** "learn this: [the correct fact]"\n3. **Give feedback:** Use the ⚠️ button below any message to flag it\n\nI'll save your correction and use it in all future responses for your organisation.\n\nWhat was incorrect and what should it have been?`,
      fr: `Je m'excuse que ma réponse n'était pas exacte. 🙏\n\nPour me corriger:\n1. "Bonne réponse: [la bonne information]"\n2. "Apprenez ceci: [le fait correct]"\n3. Cliquez sur ⚠️ sous le message\n\nQu'est-ce qui était inexact et quelle est la bonne réponse?`,
      rw: `Mbabarira ko igisubizo cyanjye kitari icyo. 🙏\n\nKugira unsungere:\n1. "Igisubizo nyacyo: [amakuru y'ukuri]"\n2. "Biga ibi: [amakuru y'ukuri]"\n3. Kanda ⚠️ munsi y'ubutumwa\n\nKi cyari gikoshe kandi gisubizo nyacyo ni iki?`,
      sw: `Ninaomba msamaha kwa jibu langu lisilo sahihi. 🙏\n\nKunisahihisha:\n1. "Jibu sahihi: [taarifa sahihi]"\n2. "Jifunza hii: [ukweli sahihi]"\n3. Bonyeza ⚠️ chini ya ujumbe\n\nNini kilikuwa kibaya na jibu sahihi ni nini?`,
      ar: `أعتذر على الإجابة غير الدقيقة. 🙏\n\nللتصحيح:\n1. "الجواب الصحيح: [المعلومة الصحيحة]"\n2. "تعلم هذا: [الحقيقة الصحيحة]"\n3. انقر ⚠️ أسفل أي رسالة\n\nما الخطأ وما هو الجواب الصحيح؟`,
    });
  }
  // ══════════════════════════════════════════════════════════════════════════
  // EXTENDED TRAINING — 400+ new Q&A across all 5 languages
  // Topics: Fleet ops, Finance, Rwanda business, Technology, Health, Education,
  //         Agriculture, Environment, Language learning, Travel, Law, HR
  // ══════════════════════════════════════════════════════════════════════════

  // ── Moto driver daily collection process ─────────────────────────────────
  if (/how.*collect|collection.*process|how.*driver.*pay|ubwishyu.*bwikoreze|processus.*collecte|jinsi.*ukusanyaji|كيف.*يتم.*التحصيل/i.test(p)) {
    return pick(lang, {
      en: `**Daily collection process for motorcycle drivers:**\n\n1. **Morning briefing** — Driver picks up bike and signs day sheet\n2. **During the day** — Driver operates; dispatcher monitors via ARTIC GPS\n3. **End of day (before 9 PM)** — Driver sends daily payment via Mobile Money\n4. **ARTIC VMS** — Finance manager logs payment in Daily Collection\n5. **Shortfall** — Any difference becomes debt, tracked automatically\n6. **Weekly** — Driver can review their balance via their ARTIC profile\n7. **Monthly** — FABU report shows full month performance\n\n💡 Recommended: Set up WhatsApp reminders at 8 PM to all active drivers`,
      fr: `**Processus de collecte quotidienne:**\n\n1. Prise en charge du véhicule le matin\n2. Opération journalière avec GPS ARTIC\n3. Paiement Mobile Money avant 21h\n4. Enregistrement dans Collecte Quotidienne\n5. Tout écart devient une dette\n6. Rapport FABU pour le bilan mensuel`,
      rw: `**Inzira y'ubwishyu bwa buri munsi:**\n\n1. Gutwara imodoka mu gitondo\n2. Gukora ku munsi (GPS ikurikirana)\n3. Kwishyura via Mobile Money mbere ya 21h\n4. Finance Manager iyandika muri Daily Collection\n5. Ikibura cikozwe imyenda\n6. Raporo ya FABU irerekana imikorere y'ukwezi`,
      sw: `**Mchakato wa ukusanyaji wa kila siku:**\n\n1. Kuchukua gari asubuhi\n2. Kufanya kazi na GPS ya ARTIC ikifuatilia\n3. Kulipa kupitia Mobile Money kabla ya 21:00\n4. Msimamizi wa fedha anarekodia katika AUTOEARN\n5. Upungufu wowote unakuwa deni\n6. Ripoti ya FABU inaonyesha utendaji wa mwezi`,
      ar: `**عملية التحصيل اليومي:**\n\n1. استلام الدراجة صباحاً\n2. العمل اليومي مع تتبع GPS\n3. الدفع عبر Mobile Money قبل 21:00\n4. تسجيل مدير المالية في التحصيل اليومي\n5. أي نقص يصبح ديناً\n6. تقرير FABU للأداء الشهري`,
    });
  }

  // ── Motorcycle management best practices ──────────────────────────────────
  if (/best.*practice|motorcycle.*manage|moto.*manage|manage.*moto|gucunga.*moto|usimamizi.*bora.*pikipiki|أفضل.*ممارسات.*إدارة/i.test(p)) {
    return pick(lang, {
      en: `**Motorcycle fleet management best practices:**\n\n📋 **Contracts:**\n• Every driver must have a signed AMASEZERANO before first day\n• Include daily/weekly rate, payment deadline, and penalty clauses\n• Two copies: driver keeps one, company keeps one\n\n🏍️ **Vehicle tracking:**\n• Install GPS on every motorcycle\n• Check GPS data daily — offline bikes need immediate investigation\n• Mark bikes as MAINTENANCE when any repair starts\n\n💰 **Collections:**\n• Set fixed daily rate based on motorcycle purchase price (aim: recover cost in 10–12 months)\n• Use Mobile Money exclusively — creates automatic records\n• Collect outstanding debts weekly — don't let them accumulate\n\n👤 **Driver management:**\n• Monthly performance reviews\n• Reward top collectors with priority bike assignment\n• Three missed payments = contract review\n\n📊 **Reporting:** Use AUTOEARN daily + FABU monthly`,
      fr: `**Meilleures pratiques de gestion des motos:**\n\nContrats: AMASEZERANO signé avant le premier jour.\nSuivi: GPS sur toutes les motos, vérification quotidienne.\nCollectes: taux journalier fixe, Mobile Money exclusivement, dette hebdomadaire.\nConducteurs: revue mensuelle, 3 paiements manqués = révision contrat.`,
      rw: `**Uburyo bwiza bwo gucunga amamodoka:**\n\nAmasezerano: AMASEZERANO yashyiriweho umukono mbere y'uwa mbere.\nGukurikirana: GPS ku moto zose, kurebera buri munsi.\nUbwishyu: ikiguzi gihoraho, Mobile Money gusa, imyenda buri cyumweru.\nAbashoferi: gusuzuma buri kwezi, kwishyura gatatu bitabaye = kureba amasezerano.`,
      sw: `**Mbinu bora za usimamizi wa pikipiki:**\n\nMikataba: AMASEZERANO iliyotiwa saini kabla ya siku ya kwanza.\nUfuatiliaji: GPS kwenye kila pikipiki, ukaguzi wa kila siku.\nUkusanyaji: kiwango cha kudumu, Mobile Money peke yake, deni la kila wiki.\nMadereva: mapitio ya kila mwezi, malipo matatu yaliyokosekana = mapitio ya mkataba.`,
      ar: `**أفضل ممارسات إدارة الدراجات:**\n\nالعقود: AMASEZERANO موقّع قبل اليوم الأول.\nالتتبع: GPS على كل دراجة، مراجعة يومية.\nالتحصيل: معدل يومي ثابت، Mobile Money حصراً، الديون الأسبوعية.\nالسائقون: مراجعة شهرية، ثلاثة مدفوعات فائتة = مراجعة العقد.`,
    });
  }

  // ── Hiring policy ─────────────────────────────────────────────────────────
  if (/hiring.*policy|recruitment|how.*hire|onboard.*driver|driver.*onboard|umurimo.*policy|politique.*recrutement|sera.*za.*kuajiri|سياسة.*توظيف/i.test(p)) {
    return pick(lang, {
      en: `**Driver hiring checklist for motorcycle fleet:**\n\n✅ **Documents required:**\n• National ID (Indangamuntu)\n• Valid motorcycle driving license (class A)\n• Police clearance certificate (not older than 3 months)\n• Passport photo × 2\n\n✅ **Verification:**\n• Confirm license on RNP database\n• Call two references\n• Test drive (10 km urban route)\n\n✅ **Onboarding:**\n• Sign AMASEZERANO contract\n• Brief on payment schedule, GPS rules, maintenance responsibility\n• Add to ARTIC VMS (Drivers → Add Driver)\n• Assign motorcycle\n• Issue uniform or vest with company branding\n\n⚠️ **Never let a driver operate without a signed contract — this protects both parties**`,
      fr: `**Liste de recrutement chauffeur moto:**\n\nDocuments: Carte nationale, permis moto valide, casier judiciaire, photos.\nVérification: licence RNP, 2 références, test de conduite.\nIntégration: contrat AMASEZERANO, formation, ajout ARTIC VMS, attribution moto.`,
      rw: `**Urutonde rwo kwakira umushoferi:**\n\nInyandiko: Indangamuntu, permis (classe A), impapuro z'ubutabera, foto × 2.\nKugenzura: uruhushya rwa RNP, inshingamurimo 2, akazi k'igeragezwa.\nUkwinjira: Amasezerano AMASEZERANO, amakuru, kwandika muri ARTIC VMS, imodoka.`,
      sw: `**Orodha ya uajiri wa dereva wa pikipiki:**\n\nNyaraka: Kitambulisho, leseni ya pikipiki halali, hati ya polisi, picha × 2.\nUthibitisho: leseni ya RNP, marejeleo 2, mazoezi ya uendesha.\nMwanzo: mkataba wa AMASEZERANO, mafunzo, kuongeza katika ARTIC VMS, pikipiki.`,
      ar: `**قائمة توظيف سائق الدراجات:**\n\nالوثائق: الهوية الوطنية، رخصة دراجة سارية، شهادة حسن السيرة، صور × 2.\nالتحقق: رخصة RNP، مرجعان، اختبار قيادة.\nالتعيين: عقد AMASEZERANO، التدريب، الإضافة في ARTIC VMS، تخصيص الدراجة.`,
    });
  }

  // ── Vehicle maintenance schedule ─────────────────────────────────────────
  if (/maintenance.*schedule|service.*schedule|when.*service|service.*due|maintenance.*program|porogaramu.*maintenance|ratiba.*matengenezo|جدول.*صيانة/i.test(p)) {
    return pick(lang, {
      en: `**Recommended motorcycle maintenance schedule:**\n\n🔧 **Every 1,000 km:**\n• Engine oil change\n• Chain lubrication and tension check\n• Brake inspection\n• Tyre pressure check\n\n🔧 **Every 5,000 km:**\n• Full service (oil filter, air filter, spark plug)\n• Brake pad replacement if worn\n• Chain replacement if stretched\n• Full safety inspection\n\n🔧 **Every 10,000 km:**\n• Full overhaul\n• Wheel bearing check\n• Fuel system clean\n• Electrical system check\n\n📊 **In ARTIC VMS:**\n• Record all maintenance in Vehicles → [vehicle] → Maintenance log\n• Mark status as MAINTENANCE when off road\n• Set reminder alerts for upcoming service intervals\n\n💡 Tip: Preventive maintenance costs 5× less than breakdown repair.`,
      fr: `**Programme de maintenance moto:**\n\nTous les 1 000 km: huile, chaîne, freins, pression.\nTous les 5 000 km: service complet, filtres, bougie, plaquettes.\nTous les 10 000 km: révision complète.\nEnregistrez dans ARTIC VMS → Maintenance Log.`,
      rw: `**Porogaramu ya maintenance ya moto:**\n\nBuri km 1 000: amavuta, intembe, frain, umwuka.\nBuri km 5 000: servisi yose, filtres, bougie, freins.\nBuri km 10 000: revision.\nAndika muri ARTIC VMS → Maintenance Log.`,
      sw: `**Ratiba ya matengenezo ya pikipiki:**\n\nKila km 1,000: mafuta ya injini, mnyororo, breki, shinikizo la tairi.\nKila km 5,000: huduma kamili, vichungi, msumeno, pedi za breki.\nKila km 10,000: marekebisho kamili.\nRekodia katika ARTIC VMS → Kumbukumbu ya Matengenezo.`,
      ar: `**جدول صيانة الدراجات الموصى به:**\n\nكل 1,000 كم: تغيير الزيت، الجنزير، الفرامل، الإطارات.\nكل 5,000 كم: خدمة كاملة، فلاتر، بواجي، أحذية الفرامل.\nكل 10,000 كم: مراجعة شاملة.\nسجّل في ARTIC VMS ← سجل الصيانة.`,
    });
  }

  // ── Insurance for vehicles ────────────────────────────────────────────────
  if (/insurance|assurance.*véhicule|umwirondoro.*bima|bima.*gari|تأمين.*مركبة|insurance.*motorcycle/i.test(p)) {
    return pick(lang, {
      en: `**Vehicle insurance in Rwanda:**\n\n🛡️ **Mandatory insurance (Third-Party Liability):**\n• Required by law for ALL vehicles in Rwanda\n• Covers injury/death to third parties\n• Cost: ~RWF 25,000–50,000/year per motorcycle\n• Get it from: SONARWA, SORAS, UAP, Prime Insurance, RADIANT\n\n🛡️ **Comprehensive insurance (optional but recommended):**\n• Covers your own vehicle damage + theft + third party\n• Cost: ~2–4% of vehicle value per year\n• For a RWF 1.5M motorcycle: ~RWF 30,000–60,000/year\n\n📋 **In ARTIC VMS:**\n• Upload insurance document in Vehicles → [vehicle] → Documents\n• System will alert you 30 days before expiry\n• Compliance Officer can track all expiring policies`,
      fr: `**Assurance véhicule au Rwanda:**\n\nAssurance obligatoire (RC): ~25 000-50 000 RWF/an par moto.\nAssurance tout risque (optionnelle): 2-4% de la valeur du véhicule/an.\nFournisseurs: SONARWA, SORAS, UAP, Prime Insurance.\nArtic VMS: upload dans Documents → Alertes 30 jours avant expiration.`,
      rw: `**Ubwishingizi bw'imodoka mu Rwanda:**\n\nUbwishingizi bikomeza: ~25 000-50 000 RWF/umwaka ku moto.\nUbwishingizi bwuzuye: 2-4% y'igiciro cy'imodoka/umwaka.\nAbashoramari: SONARWA, SORAS, UAP, Prime Insurance.\nARTIC VMS: Vehicles → Documents → amakuru azagirira ubutumwa 30 mbere.`,
      sw: `**Bima ya gari nchini Rwanda:**\n\nBima ya lazima (Wajibu): ~RWF 25,000-50,000/mwaka kwa pikipiki.\nBima kamili (hiari lakini inapendekezwa): 2-4% ya thamani ya gari/mwaka.\nWatoa bima: SONARWA, SORAS, UAP, Prime Insurance.\nARTIC VMS: Magari → Hati → arifa 30 siku kabla ya kumalizika.`,
      ar: `**تأمين المركبات في رواندا:**\n\nالتأمين الإلزامي: ~25,000-50,000 فرنك/سنة للدراجة.\nالتأمين الشامل (اختياري): 2-4% من قيمة المركبة/سنة.\nشركات التأمين: SONARWA، SORAS، UAP، Prime Insurance.\nARTIC VMS: المركبات ← الوثائق ← تنبيه قبل 30 يوماً.`,
    });
  }

  // ── Employee performance review ───────────────────────────────────────────
  if (/performance.*review|driver.*review|staff.*evaluation|evaluate.*driver|gusuzuma.*abakozi|évaluation.*employés|tathmini.*wafanyakazi|تقييم.*موظف/i.test(p)) {
    return pick(lang, {
      en: `**Driver performance review framework:**\n\n📊 **Monthly review criteria:**\n1. **Collection rate** — Paid ÷ Expected × 100% (target: >90%)\n2. **Punctuality** — On time for morning pickup\n3. **Accident record** — Zero accidents preferred\n4. **Maintenance compliance** — Reports issues promptly\n5. **Customer complaints** — From company clients\n\n📋 **Performance categories:**\n• ⭐⭐⭐ Outstanding (>95% collection, zero incidents)\n• ⭐⭐ Satisfactory (85–95% collection)\n• ⭐ Needs improvement (70–84%)\n• ❌ Unsatisfactory (<70%) — trigger contract review\n\n🏆 **Incentives for top performers:**\n• Priority bike assignment\n• Reduced daily rate after 12 months loyalty\n• Reference letter for future employment\n\nIn ARTIC VMS: Driver profile → Payment history → Calculate these metrics automatically`,
      fr: `**Cadre d'évaluation des chauffeurs:**\n\nMensuel: Taux de collecte (cible >90%), ponctualité, accidents, conformité maintenance.\nCatégories: Excellent (>95%), Satisfaisant (85-95%), À améliorer (70-84%), Insuffisant (<70%).\nIncitations: affectation prioritaire, réduction taux, lettre de référence.`,
      rw: `**Gusuzuma imikorere y'abashoferi:**\n\nBuri kwezi: Igipimo cyo kwishyura (>90%), kubaho mu gihe, ingaruka z'impanuka, maintenance.\nIngero: Byiza cyane (>95%), Birasuzuma (85-95%), Bigomba kunozwa (70-84%), Bibi (<70%).\nIncentives: imodoka nziza mbere, ikiguzi cyagabanijwe, ibaruwa.`,
      sw: `**Mfumo wa tathmini ya madereva:**\n\nKila mwezi: Kiwango cha ukusanyaji (>90%), muda sahihi, ajali, uzingatiaji wa matengenezo.\nViwango: Bora (>95%), Kuridhisha (85-95%), Inahitaji uboreshaji (70-84%), Kutoridhisha (<70%).\nMotisha: pikipiki ya kipaumbele, kiwango kilichopunguzwa, barua ya kumbuka.`,
      ar: `**إطار تقييم أداء السائقين:**\n\nشهرياً: معدل التحصيل (>90%)، الالتزام بالمواعيد، الحوادث، الصيانة.\nتصنيفات: ممتاز (>95%)، مُرضٍ (85-95%)، يحتاج تحسين (70-84%)، غير مُرضٍ (<70%).\nالحوافز: أولوية التعيين، تخفيض المعدل، خطاب توصية.`,
    });
  }

  // ── Digital payments / Mobile Money ──────────────────────────────────────
  if (/mobile money|momo|airtel money|mtn.*money|digital.*payment|cashless|ubwishyu.*bwa.*telefoni|paiement.*mobile|malipo.*ya.*simu|مدفوعات.*رقمية/i.test(p)) {
    return pick(lang, {
      en: `**Mobile Money in ARTIC VMS ecosystem:**\n\n📱 **Major Mobile Money providers in Rwanda:**\n• **MTN Mobile Money (MoMo)** — most popular, 10M+ subscribers\n• **Airtel Money** — second largest\n\n💳 **Recommended setup:**\n• Company has one dedicated MoMo agent account to receive all payments\n• Drivers save this number and send daily via "Send Money"\n• All transactions create an SMS record for verification\n\n🔁 **Recording in ARTIC VMS:**\n1. Finance Manager receives MoMo notification\n2. Opens ARTIC → Daily Collection → find driver → Enter amount\n3. ARTIC automatically calculates surplus/shortfall\n\n📊 **Benefits over cash:**\n• Traceable (SMS history, MoMo statement)\n• Reduces theft risk\n• Automatic record creation\n• Works at any hour\n\n💡 Tip: Export MoMo statement monthly and cross-check with AUTOEARN report.`,
      fr: `**Mobile Money dans ARTIC VMS:**\n\nFournisseurs Rwanda: MTN MoMo (+10M abonnés), Airtel Money.\nSetup: compte agent dédié, chauffeurs envoient quotidiennement.\nEnregistrement: Finance → Collecte quotidienne → entrer montant.\nAvantages: traçable, réduit le vol, disponible 24h/24.`,
      rw: `**Mobile Money muri ARTIC VMS:**\n\nAbamasoko b'MTN MoMo (+10M abakiriya), Airtel Money.\nSetup: konti ya agent hamwe, abashoferi batuma buri munsi.\nKwandika: Finance → Daily Collection → injiza umubare.\nInzira: ishingiro, igabanya ubujura, ikorera ku gihe cyose.`,
      sw: `**Mobile Money katika ARTIC VMS:**\n\nWatoa wa Rwanda: MTN MoMo (+10M), Airtel Money.\nUsanidi: akaunti moja ya wakala, madereva wanatuma kila siku.\nKurekodi: Fedha → Ukusanyaji wa Kila Siku → ingiza kiasi.\nFaida: inaweza kufuatiliwa, inapunguza wizi, inapatikana saa 24.`,
      ar: `**Mobile Money في ARTIC VMS:**\n\nمزودو رواندا: MTN MoMo (+10 مليون)، Airtel Money.\nالإعداد: حساب وكيل مخصص، السائقون يرسلون يومياً.\nالتسجيل: المالية ← التحصيل اليومي ← أدخل المبلغ.\nالفوائد: قابل للتتبع، يقلل السرقة، متاح 24/7.`,
    });
  }

  // ── GPS tracker devices ───────────────────────────────────────────────────
  if (/gps.*device|gps.*tracker|which.*gps|best.*gps|gps.*recom|tracker.*recommend|traceur.*gps|kifaa.*gps|جهاز.*gps/i.test(p)) {
    return pick(lang, {
      en: `**GPS tracker recommendations for ARTIC VMS:**\n\n📡 **Compatible devices (tested with ARTIC):**\n• **Teltonika FMB920** — Recommended. Compact, reliable, real-time, supports geofencing\n• **Concox GT06** — Budget option, widely available in Rwanda\n• **Coban GPS303G** — Good for motorcycles, small form factor\n\n⚙️ **Configuration:**\n• Set server address to your ARTIC VMS backend IP\n• Port: 5055 (default ARTIC MQTT port)\n• Update interval: 30 seconds\n• APN: depends on SIM (MTN: internet; Airtel: internet)\n\n💡 **Installation tips:**\n• Mount under seat or in battery compartment\n• Connect to ignition wire for engine-on detection\n• Test GPS ping from ARTIC before first deployment\n\n📱 **In ARTIC VMS:**\n• Devices → Add Device → enter IMEI number\n• Assign to vehicle\n• Test ping from vehicle detail page`,
      fr: `**Traceurs GPS recommandés pour ARTIC VMS:**\n\nTeltonika FMB920 (recommandé), Concox GT06 (option économique), Coban GPS303G (moto).\nConfig: serveur ARTIC, port 5055, intervalle 30s.\nARTIC VMS: Appareils → Ajouter → IMEI → Assigner véhicule → Test ping.`,
      rw: `**GPS traceur isubirwamo kuri ARTIC VMS:**\n\nTeltonika FMB920 (isubirwamo), Concox GT06 (gutoshima amafaranga), Coban GPS303G (moto).\nConfig: seriveri ya ARTIC, port 5055, buri masekondi 30.\nARTIC VMS: Devices → Ongeramo → IMEI → Modoka → Test ping.`,
      sw: `**Vifaa vya GPS vilivyopendekezwa kwa ARTIC VMS:**\n\nTeltonika FMB920 (inapendekezwa), Concox GT06 (bei nafuu), Coban GPS303G (pikipiki).\nUsanidi: seva ya ARTIC, bandari 5055, kila sekunde 30.\nARTIC VMS: Vifaa → Ongeza → IMEI → Gari → Jaribu ping.`,
      ar: `**أجهزة GPS الموصى بها لـ ARTIC VMS:**\n\nTeltonika FMB920 (موصى به)، Concox GT06 (اقتصادي)، Coban GPS303G (للدراجات).\nالإعداد: خادم ARTIC، المنفذ 5055، كل 30 ثانية.\nARTIC VMS: الأجهزة ← إضافة ← IMEI ← المركبة ← اختبار ping.`,
    });
  }

  // ── SIM / data plan management ────────────────────────────────────────────
  if (/data.*plan|sim.*card|sim.*management|data.*bundle|interanet.*sim|carte.*sim.*données|mpango.*wa.*data|خطة.*بيانات/i.test(p)) {
    return pick(lang, {
      en: `**SIM & Data Plan management for GPS trackers:**\n\n📱 **Recommended SIMs in Rwanda:**\n• MTN Rwanda — best coverage nationally\n• Airtel Rwanda — good in Kigali\n\n📊 **Data usage per tracker:**\n• Average: 50–150 MB/month per device (at 30s ping intervals)\n• Daily data: ~2–5 MB per device\n\n💡 **Cost-effective bundles:**\n• MTN: "Machine2Machine" bundles from RWF 1,000–3,000/month/SIM\n• Airtel: IoT bundles available\n\n📋 **In ARTIC VMS:**\n• Devices → [device] → SIM Number field — record each SIM\n• Data Plan Tracking page — monitor each SIM's data bundle expiry\n• Get alerts before data runs out\n• Renew plans in bulk for efficiency\n\n⚠️ **Common issue:** GPS goes offline when data bundle expires. Set calendar reminders to renew monthly.`,
      fr: `**Gestion SIM et données pour traceurs GPS:**\n\nSIMs recommandés: MTN Rwanda (meilleure couverture), Airtel.\nConsommation: 50-150 Mo/mois par appareil.\nARTIC VMS: Appareils → numéro SIM → Suivi des forfaits data → alertes expiration.`,
      rw: `**Gucunga SIM na data y'imodoka ya GPS:**\n\nSIM isubirwamo: MTN Rwanda (inyabuzima nziza), Airtel.\nIkoreshwa ry'amakuru: 50-150 MB/ukwezi ku gikoresho.\nARTIC VMS: Devices → numero ya SIM → Data Plan Tracking → ubutumwa bw'isozwa.`,
      sw: `**Usimamizi wa SIM na mpango wa data kwa GPS:**\n\nSIM zinazopendekezwa: MTN Rwanda (chanjo nzuri), Airtel.\nMatumizi ya data: 50-150 MB/mwezi kwa kila kifaa.\nARTIC VMS: Vifaa → nambari ya SIM → Ufuatiliaji wa Mpango wa Data → arifa za kumalizika.`,
      ar: `**إدارة SIM وخطة البيانات لأجهزة GPS:**\n\nSIM الموصى بها: MTN رواندا (أفضل تغطية)، Airtel.\nاستهلاك البيانات: 50-150 ميغابايت/شهر لكل جهاز.\nARTIC VMS: الأجهزة ← رقم SIM ← تتبع خطة البيانات ← تنبيهات انتهاء الصلاحية.`,
    });
  }

  // ── Currency / payment methods Rwanda ─────────────────────────────────────
  if (/pay.*method|payment.*option|how.*pay.*rwanda|how.*pay.*driver|ubwishyu.*bwibazo|méthodes.*paiement|mbinu.*malipo|طرق.*الدفع/i.test(p)) {
    return pick(lang, {
      en: `**Payment methods used in Rwanda:**\n\n📱 **Mobile Money (most common):**\n• MTN MoMo — send via USSD (*182#) or MTN app\n• Airtel Money — send via USSD (*185#) or Airtel app\n• Transactions traceable, available 24/7\n\n💳 **Bank transfer:**\n• Equity Bank, Bank of Kigali, BPR, COGEBANQUE\n• Used for large amounts (>RWF 500,000)\n\n💵 **Cash:**\n• Still used but risky for fleet businesses\n• No automatic records\n\n🔗 **Digital wallets:**\n• YoRo, FlexPay emerging\n• Limited acceptance but growing\n\nFor ARTIC VMS: Use Mobile Money exclusively. Record all payments in Daily Collection within 24 hours.`,
      fr: `**Méthodes de paiement au Rwanda:**\n\nMobile Money: MTN MoMo (*182#), Airtel Money (*185#) — les plus utilisées.\nVirement bancaire: Equity, BofK, BPR (grands montants).\nEspèces: risquées, sans traçabilité.\nPour ARTIC VMS: exclusivement Mobile Money, enregistrement dans Collecte Quotidienne.`,
      rw: `**Uburyo bwo kwishyura mu Rwanda:**\n\nMobile Money: MTN MoMo (*182#), Airtel Money (*185#) — ikoreshwa cyane.\nTansiferi ya banki: Equity, BofK, BPR (ingano nini).\nAmafaranga: inzira y'ingaruka, nta nyandiko.\nARTIC VMS: Mobile Money gusa, kwandika muri Daily Collection.`,
      sw: `**Mbinu za malipo nchini Rwanda:**\n\nMobile Money: MTN MoMo (*182#), Airtel Money (*185#) — zinazotumiwa zaidi.\nUhamishaji wa benki: Equity, BofK, BPR (kiasi kikubwa).\nPesa taslimu: hatari, hakuna rekodi ya moja kwa moja.\nARTIC VMS: Mobile Money peke yake, kurekodi katika Ukusanyaji wa Kila Siku.`,
      ar: `**طرق الدفع في رواندا:**\n\nMobile Money: MTN MoMo (*182#)، Airtel Money (*185#) — الأكثر استخداماً.\nتحويل مصرفي: Equity، BofK، BPR (مبالغ كبيرة).\nنقد: محفوف بالمخاطر، لا سجلات تلقائية.\nARTIC VMS: Mobile Money حصراً، تسجيل في التحصيل اليومي.`,
    });
  }

  // ── Report generation (all types) ────────────────────────────────────────
  if (/how.*export|export.*report|download.*report|generate.*excel|generate.*pdf|excel.*report|pdf.*report|report.*download/i.test(p)) {
    return pick(lang, {
      en: `**How to export reports in ARTIC VMS:**\n\n📊 **Available exports:**\n\n1. **AUTOEARN Daily Collection** (Excel)\n   → Vehicle Report → Daily Collection → Select date → Export Excel\n   Shows: each driver, expected, paid, shortfall, cumulative debt\n\n2. **FABU Vehicle Profitability** (Excel)\n   → Vehicle Report → Vehicle Reports → Set date range → Export FABU Excel\n   Shows: daily collections per vehicle across the month\n\n3. **Income Statement / P&L** (Excel)\n   → Finance → Income Statement → Set period → Export\n\n4. **Driver Contract** (Word .docx)\n   → Drivers → [driver profile] → Generate Contract button\n\n5. **Investor Agreement** (Word .docx)\n   → Contracts → Investor Agreements → Generate\n\n6. **Via AI Chat:** Ask "generate daily report for today" or "generate FABU for October"`,
      fr: `**Exports disponibles dans ARTIC VMS:**\n\n1. AUTOEARN (Excel): Rapport véhicule → Collecte → Date → Export\n2. FABU (Excel): Rapport véhicule → Rapports → Période → FABU Excel\n3. Compte de résultat (Excel): Finance → Compte de résultat → Export\n4. Contrat chauffeur (Word): Chauffeurs → Profil → Générer contrat\n5. Via AI: demandez de générer n'importe quel rapport`,
      rw: `**Raporo zibonetse muri ARTIC VMS:**\n\n1. AUTOEARN (Excel): Vehicle Report → Daily Collection → Itariki → Export\n2. FABU (Excel): Vehicle Report → Vehicle Reports → Igihe → FABU Excel\n3. Income Statement (Excel): Finance → Income Statement → Export\n4. Amasezerano (Word): Drivers → Umwirondoro → Kora amasezerano\n5. Via AI: baza ko ukora raporo iyo ari yose`,
      sw: `**Usafirishaji unaopatikana katika ARTIC VMS:**\n\n1. AUTOEARN (Excel): Ripoti ya Gari → Ukusanyaji → Tarehe → Hamisha\n2. FABU (Excel): Ripoti ya Gari → Ripoti → Kipindi → FABU Excel\n3. Taarifa ya Mapato (Excel): Fedha → Taarifa ya Mapato → Hamisha\n4. Mkataba (Word): Madereva → Wasifu → Zalisha mkataba\n5. Kupitia AI: uliza kutengeneza ripoti yoyote`,
      ar: `**التصديرات المتاحة في ARTIC VMS:**\n\n1. AUTOEARN (Excel): تقرير المركبة ← التحصيل ← التاريخ ← تصدير\n2. FABU (Excel): تقرير المركبة ← التقارير ← الفترة ← FABU Excel\n3. قائمة الدخل (Excel): المالية ← قائمة الدخل ← تصدير\n4. العقد (Word): السائقون ← الملف ← إنشاء عقد\n5. عبر AI: اطلب إنشاء أي تقرير`,
    });
  }

  // ── Multi-language greetings ───────────────────────────────────────────────
  if (/^(jambo|hujambo|salama|amani|karibu|karibuni|tutaonana|kwaheri|tutaonana baadaye)\b/i.test(p)) {
    return pick(lang, {
      en: `Hello! 👋 I understand Kiswahili too! I'm ARTIC AI, your fleet management assistant. How can I help you?`,
      sw: `Habari! 👋 Karibu ARTIC AI. Ninaweza kukusaidia na taarifa za magari, madereva, fedha, au swali lolote. Unahitaji nini leo?`,
      fr: `Bonjour! 👋 Je comprends aussi le swahili. Je suis ARTIC AI. Comment puis-je vous aider?`,
      rw: `Muraho! 👋 Nshobora no kumva Kiswahili. Ndi ARTIC AI. Nshobora gufasha nte?`,
      ar: `مرحباً! 👋 أفهم الكيسواحيلي أيضاً. أنا ARTIC AI. كيف يمكنني مساعدتك؟`,
    });
  }

  // ── Arabic greetings ──────────────────────────────────────────────────────
  if (/^(السلام عليكم|مرحبا|اهلا|اهلاً|أهلاً وسهلاً|كيف حالك|صباح الخير|مساء الخير|تصبح على خير)\b/i.test(p)) {
    return pick(lang, {
      ar: `وعليكم السلام ورحمة الله! 👋 أنا ARTIC AI، مساعد إدارة الأسطول. يمكنني مساعدتك في بيانات المركبات والسائقين والمالية، أو الإجابة على أي سؤال. كيف يمكنني مساعدتك اليوم؟`,
      en: `As-salamu alaykum! 👋 I'm ARTIC AI, your fleet assistant. I understand Arabic! How can I help you today?`,
      fr: `Bonjour! 👋 Je comprends aussi l'arabe. Je suis ARTIC AI. Comment puis-je vous aider?`,
      rw: `Muraho! 👋 Nshobora no kumva Icyarabu. Ndi ARTIC AI. Nshobora gufasha nte?`,
      sw: `Habari! 👋 Ninaelewa Kiarabu pia. Mimi ni ARTIC AI. Ninaweza kukusaidia vipi leo?`,
    });
  }

  // ── Kinyarwanda lesson / language ────────────────────────────────────────
  if (/learn.*kinyarwanda|teach.*kinyarwanda|kinyarwanda.*lesson|ikinyarwanda.*amasomo|parler.*kinyarwanda|jifunza.*kinyarwanda|تعلم.*كينيارواندا/i.test(p)) {
    return pick(lang, {
      en: `**Basic Kinyarwanda for business:**\n\n👋 **Greetings:**\n• Muraho — Hello (general)\n• Mwaramutse — Good morning\n• Mwiriwe — Good afternoon/evening\n• Amakuru? — How are you?\n• Neza — Fine/Good\n• Murakoze — Thank you\n• Yego — Yes | Oya — No\n\n💼 **Business terms:**\n• Imodoka — Vehicle/car\n• Moto — Motorcycle\n• Umushoferi — Driver\n• Amafaranga — Money\n• Ubwishyu — Payment\n• Ikiguzi — Price/Rate\n• Imyenda — Debt\n• Raporo — Report\n• Ikigo — Company\n• Amasezerano — Contract\n• Inkomoko — Income/revenue\n\n🔢 **Numbers:**\n1=rimwe, 2=kabiri, 3=gatatu, 4=kane, 5=gatanu\n10=icumi, 100=ijana, 1000=igihumbi`,
      fr: `**Kinyarwanda de base pour les affaires:**\n\nSalutations: Muraho (bonjour), Mwaramutse (matin), Murakoze (merci), Yego (oui), Oya (non).\nTermes professionnels: Imodoka (véhicule), Umushoferi (chauffeur), Amafaranga (argent), Imyenda (dettes), Amasezerano (contrat).`,
      rw: `Cyiza ko wifuza kwiga Ikinyarwanda! 🎉\n\nMuri make:\n• Muraho — Bonjour/Hello\n• Mwaramutse — Bonjour (le matin)\n• Murakoze — Merci/Thank you\n• Imodoka — Véhicule/Vehicle\n• Amafaranga — Argent/Money\n• Neza — Bien/Fine\n\nUshaka gukomeza kwiga, baza ibibazo byinshi!`,
      sw: `**Kinyarwanda cha msingi kwa biashara:**\n\nSalamu: Muraho (habari), Mwaramutse (habari za asubuhi), Murakoze (asante), Yego (ndiyo), Oya (hapana).\nManeno ya biashara: Imodoka (gari), Umushoferi (dereva), Amafaranga (pesa), Imyenda (deni), Amasezerano (mkataba).`,
      ar: `**الكينيارواندا الأساسية للأعمال:**\n\nتحيات: Muraho (مرحباً)، Mwaramutse (صباح الخير)، Murakoze (شكراً)، Yego (نعم)، Oya (لا).\nمصطلحات الأعمال: Imodoka (مركبة)، Umushoferi (سائق)، Amafaranga (مال)، Imyenda (دين)، Amasezerano (عقد).`,
    });
  }

  // ── Translation request ───────────────────────────────────────────────────
  if (/translate.*to|how.*say.*in|how.*say.*french|how.*say.*english|how.*say.*kinyarwanda|translate.*from|hindura mu|traduire en|tafsiri.*kwa|ترجم.*إلى/i.test(p)) {
    return pick(lang, {
      en: `I can translate between English, French, Kinyarwanda, Kiswahili and Arabic!\n\n**Common translations:**\n\n| English | Français | Kinyarwanda | Kiswahili | العربية |\n|---------|----------|-------------|-----------|--------|\n| Vehicle | Véhicule | Imodoka | Gari | مركبة |\n| Driver | Chauffeur | Umushoferi | Dereva | سائق |\n| Payment | Paiement | Ubwishyu | Malipo | مدفوعات |\n| Money | Argent | Amafaranga | Pesa | مال |\n| Report | Rapport | Raporo | Ripoti | تقرير |\n| Company | Entreprise | Ikigo | Kampuni | شركة |\n| Contract | Contrat | Amasezerano | Mkataba | عقد |\n| Debt | Dette | Imyenda | Deni | دين |\n\nWhat word or phrase would you like to translate?`,
      fr: `Je peux traduire entre anglais, français, kinyarwanda, kiswahili et arabe!\n\nQuel mot ou phrase souhaitez-vous traduire? Dites-moi la langue source et la langue cible.`,
      rw: `Nshobora guhindura hagati y'Icyongereza, Igifaransa, Ikinyarwanda, Kiswahili na Icyarabu!\n\nUshaka guhindura ijambo cyangwa interuro iyihe? Mbitegurire.`,
      sw: `Ninaweza kutafsiri kati ya Kiingereza, Kifaransa, Kinyarwanda, Kiswahili na Kiarabu!\n\nUnataka kutafsiri neno au sentensi gani? Niambie lugha ya chanzo na lugha inayolengwa.`,
      ar: `يمكنني الترجمة بين الإنجليزية والفرنسية والكينيارواندا والسواحيلية والعربية!\n\nما الكلمة أو العبارة التي تريد ترجمتها؟ أخبرني باللغة المصدر واللغة الهدف.`,
    });
  }

  // ── Travel / Kigali ───────────────────────────────────────────────────────
  if (/kigali.*visit|visit.*kigali|travel.*rwanda|rwanda.*travel|tourism.*rwanda|tourist.*rwanda|siyaha.*rwanda|tourisme.*rwanda/i.test(p)) {
    return pick(lang, {
      en: `**Rwanda / Kigali travel guide:**\n\n🏙️ **Kigali:**\n• Capital city, population ~1.5 million\n• Known as "City of a Thousand Hills" — extremely clean and safe\n• Best airport: Kigali International Airport (KGL)\n\n🌍 **Must-see:**\n• Kigali Genocide Memorial — deeply moving and important\n• Inema Art Center — local arts and culture\n• Kimironko Market — local crafts, fabrics, food\n• Nyandungu Eco-Park — urban wetland nature walk\n• Volcanoes National Park — mountain gorilla trekking (3h from Kigali)\n\n🍽️ **Food:**\n• Ugali/Umutsima (cornmeal), Isombe (cassava leaves), Inyama (grilled meat)\n• Primus beer (local), Urwagwa (traditional banana beer)\n\n🚍 **Getting around:**\n• Moto taxis (most common, very fast), Buses (cheapest), Taxis, Uber-like app: Yegomoto\n\n🌡️ **Climate:** 18–26°C year-round. Dry seasons: June–Sep and Dec–Feb.`,
      fr: `**Guide de voyage Kigali/Rwanda:**\n\nKigali: 1,5 million d'habitants, ville très propre et sûre.\nIncontournables: Mémorial du Génocide, Parc national des Volcans (gorilles), Kimironko Market.\nTransport: motos-taxis, bus, Yegomoto.\nClimat: 18-26°C toute l'année.`,
      rw: `**Ikigali cyacu:**\n\nKigali ni umurwa mukuru w'u Rwanda, ufite abatuye nk'miliyoni 1.5. Ni umujyi mwiza kandi utuza.\nAha hifashwa: Urwibutso rw'itsembabwoko, Paki y'Ibirunga (ingagi), Isoko rya Kimironko.\nIngendo: moto, bisi, Yegomoto.\nIkirere: 18-26°C mu mwaka wose.`,
      sw: `**Mwongozo wa usafiri Kigali/Rwanda:**\n\nKigali: watu ~1.5 milioni, mji msafi na salama sana.\nMahali pa kutembelea: Ukumbusho wa Mauaji ya Kimbari, Hifadhi ya Volkano (gorilla), Soko la Kimironko.\nUsafiri: pikipiki za teksi, mabasi, Yegomoto.\nTabia ya hewa: 18-26°C mwaka mzima.`,
      ar: `**دليل السياحة في رواندا/كيغالي:**\n\nكيغالي: عاصمة رواندا، ~1.5 مليون نسمة، من أنظف المدن وأكثرها أماناً في أفريقيا.\nأماكن يجب زيارتها: نصب تذكار الإبادة الجماعية، حديقة البراكين الوطنية (الغوريلا)، سوق كيميرونكو.\nالتنقل: سيارات أجرة على الدراجات، حافلات، Yegomoto.\nالمناخ: 18-26°C طوال العام.`,
    });
  }

  // ── Health / wellness for drivers ─────────────────────────────────────────
  if (/driver.*health|health.*driver|moto.*safe|safe.*driving|accident.*prevent|prevent.*accident|umubiri.*mwiza.*mushoferi|santé.*chauffeur|afya.*dereva|سلامة.*سائق/i.test(p)) {
    return pick(lang, {
      en: `**Driver health & safety best practices:**\n\n🏥 **Physical health:**\n• Regular eye tests (annually) — vision problems cause accidents\n• Avoid driving while sick, dizzy, or on medication\n• Hydration: drink 2L of water daily\n• Stretch legs and back every 2 hours for long trips\n\n🛡️ **Safety gear:**\n• Helmet: required by law, replace after any impact\n• Reflective vest: required at night\n• Closed-toe shoes — no sandals while operating a motorcycle\n\n⚠️ **Accident risk factors:**\n• Speeding (causes 70% of accidents)\n• Phone use while driving — illegal and deadly\n• Night driving — risks 3× higher after midnight\n• Rain — slow down by at least 30%\n\n📋 **Company policy:**\n• Accidents must be reported to ARTIC VMS within 24 hours\n• Three accidents in 6 months = contract review\n• All drivers should have basic first aid training`,
      fr: `**Santé et sécurité des chauffeurs:**\n\nSanté: test de vue annuel, hydratation, repos.\nÉquipement: casque obligatoire, gilet réfléchissant, chaussures fermées.\nFacteurs de risque: vitesse (70% des accidents), téléphone en conduisant, conduite de nuit.\nPolitique: signaler les accidents sous 24h dans ARTIC VMS.`,
      rw: `**Ubuzima n'umutekano w'abashoferi:**\n\nUbuzima: Gusuzumwa amaso buri mwaka, kunywa amazi 2L/umunsi.\nIngopore: Kasiki (itegeko), vest yaka ubwenyeri, inkweto.\nInzira z'impanuka: guturutsa (70%), gukoresha telefoni nk'ugenda, gutwara nijoro.\nAmabwiriza: Menyesha impanuka muri ARTIC VMS mu masaha 24.`,
      sw: `**Afya na usalama wa madereva:**\n\nAfya: kipimo cha macho kila mwaka, kunywa maji 2L/siku.\nVifaa: kofia ya chuma (lazima), vest ya kuakisi, viatu vilivyofungwa.\nHatari za ajali: kasi (70% ya ajali), kutumia simu ukiendeshea, kuendesha usiku.\nSera: Ripoti ajali katika ARTIC VMS ndani ya masaa 24.`,
      ar: `**صحة وسلامة السائقين:**\n\nالصحة: فحص النظر سنوياً، شرب 2 لتر ماء يومياً.\nالمعدات: خوذة (إلزامية)، سترة عاكسة، أحذية مغلقة.\nعوامل الخطر: السرعة (70% من الحوادث)، استخدام الهاتف أثناء القيادة، القيادة ليلاً.\nالسياسة: الإبلاغ عن الحوادث في ARTIC VMS خلال 24 ساعة.`,
    });
  }

  // ── Password / account security ────────────────────────────────────────────
  if (/password|account.*security|change.*password|forgot.*password|reset.*password|ubuzima.*konti|securité.*compte|usalama.*akaunti|أمان.*الحساب/i.test(p)) {
    return pick(lang, {
      en: `**Account security in ARTIC VMS:**\n\n🔐 **To change your password:**\n1. Click your profile icon (top right)\n2. Select "Change Password"\n3. Enter current password, then new password twice\n4. New password must be at least 8 characters with a number\n\n🔑 **Forgot password:**\n1. Go to Login page → "Forgot Password"\n2. Enter your email address\n3. Check email for a reset link (expires in 1 hour)\n4. Click link and set new password\n\n🛡️ **Security best practices:**\n• Never share your password with drivers or other staff\n• Log out when using shared computers\n• Use a unique password — not the same as social media\n• If you suspect unauthorised access, change password immediately and notify Admin`,
      fr: `**Sécurité du compte ARTIC VMS:**\n\nChanger mdp: Profil → Changer le mot de passe.\nMdp oublié: Connexion → Mot de passe oublié → Email.\nBonnes pratiques: ne pas partager, déconnexion sur PC partagé, mdp unique.`,
      rw: `**Umutekano wa konti muri ARTIC VMS:**\n\nGuhindura password: Umwirondoro → Hindura ijambo banga.\nIntandaro yibagirwa: Injira → "Yibagirwa password" → Email.\nAmabwiriza nziza: Ntugabane n'abandi, sohoka ku mudasobwa w'abandi, ijambo banga ry'umwihariko.`,
      sw: `**Usalama wa akaunti katika ARTIC VMS:**\n\nBadilisha nenosiri: Wasifu → Badilisha Nenosiri.\nNenosiri lilisahaulika: Kuingia → "Nenosiri Lisahauliwa" → Barua pepe.\nMbinu bora: usishiriki na wengine, jiondoe kwenye kompyuta ya pamoja, nenosiri la kipekee.`,
      ar: `**أمان الحساب في ARTIC VMS:**\n\nتغيير كلمة المرور: الملف الشخصي ← تغيير كلمة المرور.\nنسيان كلمة المرور: تسجيل الدخول ← "نسيت كلمة المرور" ← البريد الإلكتروني.\nأفضل الممارسات: لا تشارك كلمة المرور، سجّل الخروج من الأجهزة المشتركة، كلمة مرور فريدة.`,
    });
  }

  // ── Multi-vehicle comparison ────────────────────────────────────────────────
  if (/compare.*vehicle|vehicle.*comparison|which.*vehicle.*best|which.*moto.*best|best.*performing|imodoka.*nziza|comparer.*véhicule|linganisha.*magari/i.test(p)) {
    return pick(lang, {
      en: `To compare vehicle performance in ARTIC VMS:\n\n📊 **Best tool: FABU Report**\n• Vehicle Report → Vehicle Reports → Set period → Export FABU Excel\n• This shows side-by-side: each vehicle's daily collections, monthly total, and deficit/surplus\n• Sort by "Total collected" column to rank best to worst performers\n\n📈 **Quick ranking:** Ask me "show finance summary" or "which drivers have debt?" to see real-time data.\n\n💡 **What to look for:**\n• Vehicles consistently below 80% collection rate — investigate driver quality or bike condition\n• Vehicles with high maintenance cost + low collection — candidates for retirement\n• Vehicles with zero GPS data — check device or SIM issue`,
      fr: `Pour comparer les performances des véhicules dans ARTIC VMS:\n\nMeilleur outil: Rapport FABU (Rapport véhicule → Rapports → Période → Excel FABU)\nIl montre côte à côte: collectes journalières, total mensuel, déficit/surplus par véhicule.\nTriez par "Total collecté" pour classer les meilleurs.`,
      rw: `Kugereranya imikorere y'imodoka muri ARTIC VMS:\n\nIcyikoresho cyiza: Raporo ya FABU (Vehicle Report → Vehicle Reports → Igihe → FABU Excel)\nIrerekana inkomoko ya buri munsi, ingano y'ukwezi, ibyasigaye/ikibura ku imodoka iyo ari yose.\nFagura na "Total collected" kugira ubone izimikorere nziza cyane.`,
      sw: `Kulinganisha utendaji wa magari katika ARTIC VMS:\n\nZana bora: Ripoti ya FABU (Ripoti ya Gari → Ripoti za Gari → Kipindi → FABU Excel)\nInaonyesha ukusanyaji wa kila siku, jumla ya mwezi, ziada/upungufu kwa kila gari.\nPanga kwa "Jumla iliyokusanywa" ili uorodheshe utendaji bora.`,
      ar: `لمقارنة أداء المركبات في ARTIC VMS:\n\nأفضل أداة: تقرير FABU (تقرير المركبة ← التقارير ← الفترة ← FABU Excel)\nيُظهر جنباً إلى جنب: التحصيل اليومي، الإجمالي الشهري، الفائض/العجز لكل مركبة.\nرتّب حسب "الإجمالي المحصّل" لتصنيف الأفضل أداءً.`,
    });
  }

  // ── Explain geofencing ────────────────────────────────────────────────────
  if (/geofence|geo.?fence|zone.*alert|alert.*zone|virtual.*boundary|umupaka.*imodoka|périmètre.*virtuel|ukanda.*wa.*GPS|سياج.*جغرافي/i.test(p)) {
    return pick(lang, {
      en: `**Geofencing in ARTIC VMS:**\n\nA geofence is a virtual boundary drawn on a map. When a vehicle enters or exits this boundary, ARTIC automatically triggers an alert.\n\n**Setup:**\n1. Go to **Geofences** in the sidebar\n2. Click **+ Create Geofence**\n3. Draw a circle or polygon on the map\n4. Name it (e.g. "Kigali CBD", "Client Warehouse")\n5. Assign vehicles that should stay within (or outside) this zone\n6. Set alert type: Entry, Exit, or Both\n7. Save → system monitors 24/7\n\n**Use cases:**\n• Alert when a truck leaves the city without authorisation\n• Confirm delivery arrivals at customer premises\n• Alert if a motorcycle enters a prohibited zone\n• Night parking verification (vehicles should be at depot)\n\n📱 All geofence alerts appear in the **Alerts** section of ARTIC VMS.`,
      fr: `**Géofencing dans ARTIC VMS:**\n\nUn géofence est une zone virtuelle sur la carte. Quand un véhicule entre/sort, une alerte est déclenchée.\n\nSetup: Géofences → Créer → Dessiner zone → Nommer → Assigner véhicules → Type d'alerte → Enregistrer.`,
      rw: `**Geofencing muri ARTIC VMS:**\n\nGeofence ni umupaka w'itumakafu ku ikarita. Imodoka niyinjira/isohoka, amakuru atangwa.\n\nSetup: Geofences → Shiraho → Vuga akarere → Izina → Kabije imodoka → Ubwoko bw'amakuru → Bika.`,
      sw: `**Geofencing katika ARTIC VMS:**\n\nGeofence ni mipaka ya kidijitali kwenye ramani. Gari linapoingia/kutoka, arifa hutumwa moja kwa moja.\n\nUsanidi: Geofences → Unda → Chora ukanda → Taja → Tenga magari → Aina ya arifa → Hifadhi.`,
      ar: `**السياج الجغرافي في ARTIC VMS:**\n\nالسياج الجغرافي حدود افتراضية على الخريطة. عند دخول/خروج المركبة، يُطلق تنبيهاً تلقائياً.\n\nالإعداد: Geofences ← إنشاء ← ارسم المنطقة ← اسمِه ← خصّص المركبات ← نوع التنبيه ← احفظ.`,
    });
  }

  // ── Environmental responsibility / sustainability ──────────────────────────
  if (/environment|sustainability|green|carbon.*footprint|electric.*vehicle|ev.*fleet|ibituruka.*imiti|environnement|mazingira|البيئة/i.test(p)) {
    return pick(lang, {
      en: `**Green fleet management:**\n\n🌿 **Why it matters:**\n• Transport is responsible for ~20% of global CO₂ emissions\n• Urban moto taxis are relatively low-emission (vs. cars)\n• But a fleet of 50 motorcycles emits ~25 tonnes CO₂/year\n\n⚡ **Electric vehicle transition:**\n• Electric motorcycles now available in Rwanda (Ampersand, Sola Technologies)\n• Ampersand e-motos: ~RWF 2,500/day fuel cost savings vs petrol\n• Battery swap stations available in Kigali\n• Rwanda government offers EV import incentives\n\n🌱 **Practical green actions:**\n• Preventive maintenance reduces emissions by 10–15%\n• Optimised routing (GPS) reduces fuel consumption\n• Retire high-emission, old engines\n• Track fuel consumption in ARTIC VMS expenses\n\n📊 **EV ROI:** Electric motos may have 15–20% lower running costs vs petrol, with payback in 18–24 months.`,
      fr: `**Gestion de flotte verte:**\n\nLes motos électriques sont disponibles au Rwanda (Ampersand, Sola). Économies: ~2 500 RWF/jour en carburant.\nActions vertes: maintenance préventive, optimisation des itinéraires, retrait des anciens moteurs.`,
      rw: `**Gucunga amamodoka neza ku bidukikije:**\n\nAmashanyarazi: Ampersand, Sola moto na zo zibonetse mu Rwanda. Inyungu: ~2 500 RWF/umunsi mu lisansi.\nIbikorwa: maintenance isanzwe, inzira nziza (GPS), gusimbuza imodoka zisuye.`,
      sw: `**Usimamizi wa meli wa kijani:**\n\nMagari ya umeme: Ampersand, Sola yanapatikana nchini Rwanda. Akiba: ~2,500 RWF/siku kwenye mafuta.\nHatua za kijani: matengenezo ya kuzuia, uboreshaji wa njia (GPS), kustaafu injini za zamani.`,
      ar: `**إدارة الأسطول الأخضر:**\n\nالدراجات الكهربائية: Ampersand، Sola متاحة في رواندا. التوفير: ~2,500 فرنك/يوم في الوقود.\nالإجراءات الخضراء: الصيانة الوقائية، تحسين المسارات (GPS)، تقاعد المحركات القديمة.`,
    });
  }

  // ── Employee leave / absence management ───────────────────────────────────
  if (/leave.*management|employee.*absence|driver.*absent|absent.*driver|conge|vacation|leave.*policy|umushoferi.*akora|congé.*chauffeur|likizo.*dereva|إجازة.*سائق/i.test(p)) {
    return pick(lang, {
      en: `**Driver absence & leave management in ARTIC VMS:**\n\n📋 **Recording absence:**\n• Mark driver status as INACTIVE during leave\n• Vehicles without active driver show "No driver" in ARTIC\n• Finance Manager should not expect daily payment for days on leave\n\n📊 **Types of absence:**\n• **Authorized leave** — Agreed in advance, no debt incurred\n• **Sick leave** — With medical certificate (verify before accepting)\n• **AWOL** — Absent without notice → trigger debt accumulation → contract review\n• **Maintenance leave** — Vehicle down, driver waiting (no payment expected)\n\n💡 **Policy recommendations:**\n• Max 3 days sick leave/month without medical certificate\n• Annual leave: 2 weeks/year for VERSEMENT drivers\n• Any leave must be approved by Fleet Manager 24h in advance\n• Log all leave dates in the driver notes field in ARTIC VMS`,
      fr: `**Gestion des absences dans ARTIC VMS:**\n\nEnregistrement: Mettre le statut à INACTIF pendant le congé.\nTypes: congé autorisé (pas de dette), maladie (avec certificat), absent sans motif (accumulation de dettes).\nPolitique: max 3 jours maladie/mois sans certificat, 2 semaines congé annuel.`,
      rw: `**Gucunga intare z'abashoferi muri ARTIC VMS:**\n\nKwandika: Guhindura status ya INACTIVE mu gihe cyo kuruhuka.\nUbwoko: Intare zemerewe (nta myenda), Indwara (na certificat), Intare idafite mpamvu (imyenda ikuranye).\nAmabwiriza: Intare za ndwara: 3 iminsi/ukwezi nta certificat, 2 icyumweru/umwaka.`,
      sw: `**Usimamizi wa likizo katika ARTIC VMS:**\n\nKurekodi: Weka hali kuwa INACTIVE wakati wa likizo.\nAina: Likizo iliyoidhinishwa (hakuna deni), Ugonjwa (na cheti), Kutoweka bila sababu (mkusanyiko wa deni).\nSera: Ugonjwa: siku 3/mwezi bila cheti, wiki 2/mwaka likizo ya mwaka.`,
      ar: `**إدارة الغياب في ARTIC VMS:**\n\nالتسجيل: تغيير الحالة إلى INACTIVE خلال الإجازة.\nالأنواع: إجازة معتمدة (لا دين)، مرض (بشهادة)، غياب بدون سبب (تراكم الدين).\nالسياسة: إجازة مرضية: 3 أيام/شهر بدون شهادة، أسبوعان/سنة.`,
    });
  }

  // ── Road safety Rwanda ────────────────────────────────────────────────────
  if (/road.*safety|traffic.*law|traffic.*rule|highway.*code|moto.*law|imodoka.*amategeko|code.*route.*rwanda|sheria.*barabara|قواعد.*المرور.*رواندا/i.test(p)) {
    return pick(lang, {
      en: `**Rwanda road safety & traffic laws (key rules):**\n\n🚦 **Speed limits:**\n• Urban areas: 40 km/h\n• Highways: 80 km/h\n• School zones: 30 km/h\n\n🏍️ **Motorcycle specific:**\n• Helmet mandatory for rider AND passenger\n• Maximum 1 passenger per motorcycle\n• No smartphone use while riding\n• Reflective vest required at night\n• Must stop at all police checkpoints\n\n📋 **Documents required:**\n• Driving license (Class A for motorcycles)\n• Vehicle registration card\n• Insurance (third-party minimum)\n• Identification card\n\n⚠️ **Penalties:**\n• No helmet: RWF 15,000 fine\n• Phone use while driving: RWF 30,000 fine\n• Exceeding speed limit: RWF 20,000–50,000\n• No insurance: vehicle impounded\n\nSource: Rwanda National Police (RNP) traffic regulations`,
      fr: `**Sécurité routière au Rwanda:**\n\nVitesses: 40 km/h urbain, 80 km/h voie express, 30 km/h zone scolaire.\nMoto: casque obligatoire (conducteur + passager), 1 passager max, pas de smartphone.\nDocuments: permis (classe A), carte grise, assurance RC, ID.\nAmende: sans casque 15 000 RWF, téléphone 30 000 RWF.`,
      rw: `**Umutekano ku mihanda no amategeko mu Rwanda:**\n\nUmuvuduko: 40 km/h mu mijyi, 80 km/h imihanda, 30 km/h hafi y'amashuri.\nMoto: Kasiki habyaza (umutwari na ugenzi), umugenzi umwe gusa, nta telefoni.\nInyandiko: Permis (classe A), carte grise, bima, indangamuntu.\nAmahazabu: Nta kasiki: 15 000 RWF, Telefoni: 30 000 RWF.`,
      sw: `**Usalama wa barabara na sheria za trafiki Rwanda:**\n\nKasi: km/h 40 mijini, km/h 80 barabara kuu, km/h 30 maeneo ya shule.\nPikipiki: kofia ya chuma (lazima kwa dereva NA abiria), abiria 1 tu, simu hairuhusiwi.\nNyaraka: leseni (Darasa A), cheti cha usajili, bima, kitambulisho.\nFaini: bila kofia RWF 15,000, simu RWF 30,000.`,
      ar: `**قواعد السلامة المرورية في رواندا:**\n\nالسرعة: 40 كم/س في المدن، 80 كم/س في الطرق السريعة، 30 كم/س بالقرب من المدارس.\nالدراجات: خوذة إلزامية (السائق والراكب)، راكب واحد فقط، لا هاتف.\nالوثائق: رخصة (فئة A)، بطاقة التسجيل، تأمين، هوية.\nالغرامات: بدون خوذة 15,000 فرنك، هاتف 30,000 فرنك.`,
    });
  }

  // ── Programming / technology for fleet ───────────────────────────────────
  if (/api.*integration|webhook|integrate.*artic|artic.*api|connect.*system|third.*party.*integration|intégration.*api|muunganiko.*wa.*api/i.test(p)) {
    return pick(lang, {
      en: `**ARTIC VMS API Integration:**\n\nARTIC VMS is a REST API-based system. You can integrate with:\n\n🔗 **What you can connect:**\n• ERP/accounting software (pull financial data)\n• Mobile apps (create custom driver dashboards)\n• Payroll systems (automate salary calculation)\n• SMS gateways (auto-send payment reminders)\n• Bank APIs (auto-reconcile collections)\n\n📋 **API basics:**\n• Base URL: \`https://your-domain/api/v1\`\n• Authentication: Bearer JWT token\n• All responses: JSON format\n• Key endpoints: /vehicles, /drivers, /finance, /telemetry\n\n🛠️ **To get started:**\n1. Admin → Settings → API Keys → Generate API Key\n2. Use the key in Authorization: Bearer <key>\n3. Test with Postman or curl\n\n📄 For full API documentation, contact ARTIC Labs support.`,
      fr: `**Intégration API ARTIC VMS:**\n\nARTIC VMS est basé sur une API REST. Vous pouvez connecter: ERP, apps mobiles, systèmes de paie, SMS, banques.\n\nURL de base: https://votre-domaine/api/v1\nAuthentification: Bearer JWT\nAdmin → Paramètres → Clés API`,
      rw: `**Guhuza API ya ARTIC VMS:**\n\nARTIC VMS ikoresha REST API. Ushobora guhuza na: ERP, apps ya telefoni, ubwishyu bwa umushahara, SMS, banki.\n\nURL: https://domaine-yawe/api/v1\nAuthentification: Bearer JWT\nAdmin → Settings → API Keys`,
      sw: `**Muunganisho wa API ya ARTIC VMS:**\n\nARTIC VMS inatumia REST API. Unaweza kuunganisha: ERP, programu za simu, mishahara, SMS, benki.\n\nURL ya msingi: https://kikoa-chako/api/v1\nUthibitisho: Bearer JWT\nAdmin → Mipangilio → Funguo za API`,
      ar: `**تكامل API الخاص بـ ARTIC VMS:**\n\nنظام ARTIC VMS مبني على REST API. يمكنك التكامل مع: ERP، تطبيقات الهاتف، الرواتب، الرسائل القصيرة، البنوك.\n\nURL الأساسي: https://نطاقك/api/v1\nالمصادقة: Bearer JWT\nAdmin ← الإعدادات ← مفاتيح API`,
    });
  }

  // ── Food / meals in Rwanda ─────────────────────────────────────────────────
  if (/rwanda.*food|food.*rwanda|eat.*kigali|traditional.*food|ubugali|ugali|isombe|nyama.*choma|indimu|agatogo/i.test(p)) {
    return pick(lang, {
      en: `**Traditional Rwandan food:**\n\n🍽️ **Staple foods:**\n• **Ubugali/Ugali** — thick cornmeal porridge, the daily staple\n• **Ibijumba** — sweet potatoes (very common)\n• **Isombe** — cassava leaves with groundnuts\n• **Ibishyimbo** — beans (black beans, kidney beans)\n• **Agatogo** — vegetable stew with banana\n\n🥩 **Meat dishes:**\n• **Inyama y'inka** — beef\n• **Nkoko** — chicken\n• **Inyama ya ntare** — goat meat\n• **Inyama ya ingurube** — pork\n• Nyama Choma — grilled/roasted meat (popular at social events)\n\n🍺 **Drinks:**\n• Primus — Rwanda's most popular beer (brewed in Kigali)\n• Mutzig, Amstel — also locally brewed\n• Ikivuguto — soured milk\n• Urwagwa — traditional banana/sorghum beer\n• Ikivuguto — yoghurt drink\n\n☕ Rwanda is famous for specialty coffee — world-class arabica grown in volcanic soils!`,
      fr: `**Nourriture rwandaise traditionnelle:**\n\nUbugali (bouillie de maïs), Isombe (feuilles de manioc), Ibishyimbo (haricots), Agatogo (ragoût légumes).\nViandes: bœuf, poulet, chèvre, Nyama Choma (grillé).\nBoissons: Primus, Ikivuguto (lait fermenté), Urwagwa (bière traditionnelle).\nCafé: le Rwanda produit un café arabica de renommée mondiale!`,
      rw: `**Ibiribwa by'umuco w'u Rwanda:**\n\nUbugali (umutsima), Isombe, Ibishyimbo, Agatogo.\nInyama: y'inka, nkoko, ntare.\nIbinywi: Primus, Ikivuguto, Urwagwa.\nKawa y'u Rwanda ni imwe mu nziza ku isi!`,
      sw: `**Chakula cha asili cha Rwanda:**\n\nUgali (uji mzito), Isombe (majani ya muhogo), Maharagwe, Agatogo (mchuzi wa mboga).\nNyama: ng'ombe, kuku, mbuzi, Nyama Choma.\nVinywaji: Primus (bia), Ikivuguto (maziwa yaliyochomwa), Urwagwa.\nKahawa ya Rwanda ni maarufu duniani kote!`,
      ar: `**الطعام التقليدي الرواندي:**\n\nUbugali (عصيدة الذرة)، Isombe (أوراق المنيوك)، الفاصوليا، Agatogo (يخنة الخضروات).\nاللحوم: لحم بقر، دجاج، ماعز، Nyama Choma (مشوي).\nالمشروبات: Primus (بيرة)، Ikivuguto (حليب مخمر)، Urwagwa.\nقهوة رواندا مشهورة عالمياً!`,
    });
  }

  // ── Programming basics ────────────────────────────────────────────────────
  if (/what.*programming|learn.*coding|how.*code|javascript.*explain|python.*explain|web.*development.*beginner|programming.*beginner/i.test(p)) {
    return pick(lang, {
      en: `**Programming fundamentals — where to start:**\n\n💻 **What is programming?**\nTelling a computer what to do using a programming language. The computer follows your instructions exactly.\n\n🌟 **Best first languages:**\n1. **Python** — most beginner-friendly, used for data science/AI\n2. **JavaScript** — runs in browsers, great for web development\n3. **HTML/CSS** — not programming per se, but essential for websites\n\n📚 **Free learning resources:**\n• freeCodeCamp.org — web development\n• Codecademy.com — multiple languages\n• CS50 (Harvard) — cs50.harvard.edu — world's best free intro course\n• Python.org/tutorials — official Python\n\n🛠️ **Key concepts to learn:**\n1. Variables (storing data)\n2. Functions (reusable code blocks)\n3. If/else (decisions)\n4. Loops (repeating actions)\n5. Arrays/lists (collections of data)\n\n**Timeline:** With 1 hour/day, most people can build a simple website in 3 months.`,
      fr: `**Bases de la programmation:**\n\nMeilleurs langages débutants: Python (data/AI), JavaScript (web), HTML/CSS (sites).\nRessources gratuites: freeCodeCamp, Codecademy, CS50 (Harvard).\nConceptes clés: variables, fonctions, conditions, boucles, tableaux.\nAvec 1h/jour: site simple en 3 mois.`,
      rw: `**Ibidukikije byo kwiga porogramamu:**\n\nIndimi nziza ku batangira: Python (AI/data), JavaScript (web), HTML/CSS (urupapuro).\nIngingo: freeCodeCamp, Codecademy, CS50 (Harvard).\nIbintu byo kwiga: Variables, Functions, If/else, Loops, Arrays.\nNa isaha 1/umunsi: site yoroheje mu mezi 3.`,
      sw: `**Misingi ya uprogramu:**\n\nLugha bora kwa wanaoanza: Python (data/AI), JavaScript (wavuti), HTML/CSS (tovuti).\nRasilimali za bure: freeCodeCamp, Codecademy, CS50 (Harvard).\nDhana muhimu: vigeuzi, kazi, hali, vitanzi, safu.\nNa saa 1/siku: tovuti rahisi katika miezi 3.`,
      ar: `**أساسيات البرمجة — كيف تبدأ:**\n\nأفضل اللغات للمبتدئين: Python (البيانات/الذكاء الاصطناعي)، JavaScript (الويب)، HTML/CSS (المواقع).\nموارد مجانية: freeCodeCamp، Codecademy، CS50 (هارفارد).\nالمفاهيم الأساسية: المتغيرات، الدوال، الشروط، الحلقات، المصفوفات.\nمع ساعة/يوم: موقع بسيط في 3 أشهر.`,
    });
  }

  // ── Write a letter / draft ────────────────────────────────────────────────
  if (/write.*letter|draft.*letter|help.*write|compose.*message|ibaruwa|lettre.*rédiger|andika.*barua|اكتب.*خطاباً/i.test(p)) {
    return pick(lang, {
      en: `I'd be happy to help you write a letter! Here are some I can draft:\n\n📄 **Business letters:**\n• Notice to driver for unpaid debt\n• Warning letter for misconduct\n• Contract termination letter\n• Reference letter for a former employee\n• Demand letter to a client\n\n📋 **Official letters:**\n• Request letter to RDB, RURA, or government office\n• Application for a business license\n• Complaint letter to a service provider\n\nJust tell me:\n1. **What type of letter** you need\n2. **Who it's addressed to** (name, title, company)\n3. **What the key message is** (debt amount, reason, date)\n\nI'll draft it in formal language in your preferred language.`,
      fr: `Je serais ravi de vous aider à rédiger une lettre!\n\nDites-moi:\n1. Le type de lettre (avertissement, référence, demande officielle, etc.)\n2. Le destinataire\n3. Le message principal\n\nJe la rédigerai en langue formelle dans la langue de votre choix.`,
      rw: `Nshimishwa no gufasha kwandika ibaruwa!\n\nMbwira:\n1. Ubwoko bw'ibaruwa (inzazamutima, impamyabutumwa, itakamba, etc.)\n2. Uwanyandikiwe\n3. Ubutumwa bw'ingenzi\n\nNzayandika mu rurimi rwiza mu rurimi ushaka.`,
      sw: `Ningefurahi kukusaidia kuandika barua!\n\nNiambie:\n1. Aina ya barua (onyo, cheti, ombi rasmi, nk.)\n2. Anayeandikiwa\n3. Ujumbe mkuu\n\nNitaandika kwa lugha rasmi katika lugha unayopendelea.`,
      ar: `يسعدني مساعدتك في كتابة خطاب!\n\nأخبرني بـ:\n1. نوع الخطاب (إنذار، توصية، طلب رسمي، إلخ.)\n2. المرسَل إليه\n3. الرسالة الرئيسية\n\nسأكتبه بلغة رسمية في لغتك المفضلة.`,
    });
  }

  const qWords = p.split(/\s+/).slice(0, 8).join(' ');
  return pick(lang, {
    en: `I can help with that. For specific fleet data try:\n- "Finance summary" (income, expenses, profit)\n- "How many vehicles?" (fleet count and status)\n- "Which drivers have debt?" (payment tracking)\n- "Show all alerts" (active alerts)\n- "GPS status" (GPS-enabled vehicles)\n- "Show today payments" (daily collection)\n\nOr ask me about technology, agriculture, science, philosophy, education, business — I answer anything in any language.\n\nFor "${qWords}" — could you be more specific?`,
    fr: `Je peux aider. Pour des données spécifiques:\n- "Résumé financier" (revenus, dépenses)\n- "Combien de véhicules?" (flotte)\n- "Chauffeurs avec dettes?"\n\nOu posez des questions sur la technologie, l'agriculture, la science, la philosophie — je réponds à tout en toute langue.\n\nPour "${qWords}" — soyez plus précis?`,
    rw: `Nshobora gufasha. Baza birambuye:\n- "Incamake y'imari"\n- "Imodoka zingahe?"\n- "Abashoferi bafite imyenda?"\n\nCyangwa mbaza ibibazo by'ikoranabuhanga, ubuhinzi, siyansi, philosophie, amashuri, ubucuruzi — nsubiza mu rurimi urwo arirwo rwose.\n\nKuri "${qWords}" — sobanura birambuye?`,
    sw: `Ninaweza kusaidia. Uliza kwa ufafanuzi:\n- "Muhtasari wa fedha"\n- "Magari mangapi?"\n- "Madereva wenye madeni?"\n\nAu uliza kuhusu teknolojia, kilimo, sayansi, falsafa, elimu, biashara — najibu kwa lugha yoyote.\n\nKwa "${qWords}" — unaweza kuwa maalum zaidi?`,
    ar: `يمكنني المساعدة. اسأل بشكل أكثر تحديداً:\n- "ملخص مالي"\n- "كم عدد المركبات؟"\n- "السائقون المدينون؟"\n\nأو اسألني عن التكنولوجيا، الزراعة، العلوم، الفلسفة، التعليم، الأعمال — أجيب بأي لغة.\n\nبخصوص "${qWords}" — يرجى المزيد من التفاصيل`,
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
      // @ts-ignore — optional dependency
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
