/**
 * ARTIC AI — Open-Ended Fleet & Business Intelligence
 *
 * Architecture:
 *   1. Spell-correct the prompt
 *   2. Classify into one of three routing categories:
 *      A. FLEET_DATA   — precise DB query via built-in engine (always accurate)
 *      B. BUSINESS     — analysis/planning using DB + LLM reasoning
 *      C. GENERAL      — any question using LLM (general knowledge, writing, math)
 *   3. Run through 3-tier AI fallback: Ollama → Claude → Built-in
 *   4. All DB queries are role/org scoped
 *
 * The AI is NOT limited to predefined questions.
 * It understands any new question via the LLM tiers.
 * The built-in engine provides fast, accurate answers for common fleet questions.
 */
import { prisma } from '../config/database';
import { generateAiText, generateAiJson, AiMode } from './aiProvider.service';
import { correctQuery, normalizeMixedLanguage } from './spellCorrection.service';
import { addTurn, buildConversationSummary, resolveFollowUp } from './conversationMemory.service';
import { getKnowledge, toPrompt } from '../knowledge/knowledge.service';
import { webSearch, shouldWebSearch, formatSearchResult } from './webSearch.service';
import { extractTeachCommand, saveLearnedFact, loadLearnedFacts, factsToPrompt } from './aiLearning.service';

export type AiLanguage = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

export type AiAction = {
  type: 'ASSIGN_VEHICLES_TO_FLEET_MANAGER';
  vehicleIds: string[];
  fleetManagerId: string;
  fleetId: string;
  summary: string;
};

export type AiResponse = {
  answer: string;
  intent: string;
  data?: unknown;
  action?: AiAction;
  requiresConfirmation: boolean;
};

const LANGUAGE_NAMES: Record<AiLanguage, string> = {
  en: 'English', fr: 'French', rw: 'Kinyarwanda', sw: 'Kiswahili', ar: 'Arabic',
};

// ── Role-based data access ────────────────────────────────────────────────────
// SUPER_ADMIN: platform only — no company operational data
const ROLE_ACCESS: Record<string, string[]> = {
  SUPER_ADMIN:        ['platform'],
  PLATFORM_SUPPORT:   ['platform'],
  ADMIN:              ['vehicles','drivers','finance','moto','alerts','documents','users','reports'],
  FLEET_MANAGER:      ['vehicles','drivers','moto','alerts','documents'],
  FINANCE_MANAGER:    ['vehicles','finance','moto','reports'],
  HR_MANAGER:         ['drivers','documents'],
  MECHANIC:           ['vehicles','documents'],
  COMPLIANCE_OFFICER: ['vehicles','documents','alerts'],
  RENTAL_MANAGER:     ['vehicles','documents'],
  SALES_AGENT:        ['vehicles'],
  AUDITOR:            ['vehicles','drivers','finance','documents','reports'],
  DRIVER:             ['own_vehicle'],
  VIEWER:             ['own_vehicles'],
};

export function detectAiLanguage(text: string, requested?: string): AiLanguage {
  const norm = String(requested || '').toLowerCase();
  if (['en','fr','rw','sw','ar'].includes(norm)) return norm as AiLanguage;
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  // Extended Kinyarwanda detection — covers conversational + fleet terms
  if (/\b(muraho|mwaramutse|amakuru|erekana|umushoferi|imyishyur|imodoka|amafaranga|abashoferi|imyenda|ngahe|dufite|zingahe|ziri|izihe|ya ryari|ryari|yego|oya|murakoze|mbwira|witwa|uri inde|uri nde|ukora iki|ngaho|bishyuye|tariki|kwishyura|ongeramo|lisansi|mazutu|inkomoko|isanwa|ibyangombwa|sosiyete|amasezerano|versement|nshobora|nkeneye|ndaniwe|nitwa|ndi|nzitwa|bawe|wawe|yawe|zanyu|zacu|yacu|bacu|bose|bane|bane|zose|zone)\b/i.test(text)) return 'rw';
  if (/\b(habari|onyesha|dereva|malipo|gharama|gari|magari|madereva|mangapi|lori|yanafanya|nionyeshe|nipatane|leo|jana|wiki|mwaka|kampuni|wafanyakazi|madeni|matengenezo|leseni)\b/i.test(text)) return 'sw';
  if (/\b(bonjour|affiche|dépenses?|chauffeurs?|véhicules?|paiements?|combien|notre|nos|avons|aujourd|hier|semaine|année|entreprise|conducteurs?)\b/i.test(text)) return 'fr';
  return 'en';
}

function operatingRole(reqUser: any): string {
  return reqUser.activeRole ?? reqUser.role;
}

// ── Build role-scoped context from live DB ────────────────────────────────────
async function buildContext(orgId: string, role: string, userId?: string): Promise<object> {
  const access = ROLE_ACCESS[role] ?? ['vehicles'];
  const ctx: any = { role, timestamp: new Date().toISOString() };

  // SUPER_ADMIN / PLATFORM_SUPPORT: platform stats only
  if (access.includes('platform')) {
    const [orgCount, userCount] = await Promise.all([
      prisma.organization.count({ where: { status: 'ACTIVE' } }),
      prisma.user.count({ where: { role: { not: 'SUPER_ADMIN' } } }),
    ]);
    ctx.platform = { activeOrganizations: orgCount, totalUsers: userCount };
    ctx.access_note = 'SUPER_ADMIN: platform-level access only. Company operational data is not accessible.';
    return ctx;
  }

  const org = await prisma.organization.findUnique({
    where: { id: orgId }, select: { name: true, country: true, currency: true },
  });
  ctx.organisation = org;
  const cur = org?.currency ?? 'RWF';

  if (access.includes('vehicles')) {
    const vehs = await prisma.vehicle.findMany({
      where: { organizationId: orgId },
      select: {
        name: true, licensePlate: true, status: true, vehicleClass: true,
        manufacturer: true, model: true, year: true, engineLocked: true,
        gpsInstalled: true, purchasePrice: true, currentValue: true,
        fleet: { select: { name: true, manager: { select: { firstName: true, lastName: true } } } },
        currentDriver: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } },
        gpsDevice: { select: { status: true, lastCommunication: true } },
      },
      take: 200,
    });
    ctx.vehicles = { count: vehs.length, list: vehs };
    ctx.vehicleSummary = {
      total: vehs.length,
      active: vehs.filter(v => v.status === 'ACTIVE').length,
      available: vehs.filter(v => v.status === 'AVAILABLE').length,
      maintenance: vehs.filter(v => v.status === 'MAINTENANCE').length,
      offline: vehs.filter(v => v.status === 'OFFLINE').length,
      withGps: vehs.filter(v => v.gpsInstalled || v.gpsDevice).length,
      withDriver: vehs.filter(v => !!v.currentDriver).length,
      withoutDriver: vehs.filter(v => !v.currentDriver).length,
      totalValue: vehs.reduce((s, v) => s + (v.currentValue ?? v.purchasePrice ?? 0), 0),
    };
  }

  if (access.includes('drivers')) {
    const drvs = await prisma.driver.findMany({
      where: { organizationId: orgId },
      include: {
        user: { select: { firstName: true, lastName: true, phone: true, isActive: true } },
        currentVehicle: { select: { licensePlate: true, name: true } },
      },
      take: 200,
    });
    ctx.drivers = {
      count: drvs.length,
      list: drvs.map(d => ({
        name: `${d.user.firstName} ${d.user.lastName}`,
        phone: d.user.phone,
        license: d.licenseNumber,
        licenseClass: d.licenseClass,
        licenseExpiry: d.licenseExpiry,
        status: d.status,
        vehicle: d.currentVehicle?.licensePlate ?? null,
        active: d.user.isActive,
      })),
    };
    const soon = new Date(Date.now() + 30 * 86400000);
    ctx.driverSummary = {
      total: drvs.length,
      active: drvs.filter(d => d.status === 'ACTIVE').length,
      withVehicle: drvs.filter(d => !!d.currentVehicle).length,
      withoutVehicle: drvs.filter(d => !d.currentVehicle).length,
      expiringLicenses: drvs.filter(d => d.licenseExpiry && d.licenseExpiry < soon).length,
    };
  }

  if (access.includes('moto')) {
    const moto = await (prisma.motoDriver as any).findMany({
      where: { organizationId: orgId },
      select: { firstName: true, lastName: true, phone: true, plateNumber: true, dailyRate: true, totalDebt: true, status: true, contractStatus: true, bikeModel: true },
      take: 200,
    });
    ctx.motorcycleDrivers = { count: moto.length, list: moto };
    ctx.motoSummary = {
      total: moto.length,
      active: moto.filter((m: any) => m.status === 'ACTIVE').length,
      withDebt: moto.filter((m: any) => (m.totalDebt ?? 0) > 0).length,
      totalDebt: moto.reduce((s: number, m: any) => s + (m.totalDebt ?? 0), 0),
      totalExpected: moto.reduce((s: number, m: any) => s + (m.dailyRate ?? 0), 0),
      contractPending: moto.filter((m: any) => m.contractStatus === 'PENDING').length,
    };
  }

  if (access.includes('finance')) {
    const [incAgg, expAgg, fuelAgg, maintAgg, fineAgg] = await Promise.all([
      prisma.cashFlow.aggregate({ where: { organizationId: orgId }, _sum: { amount: true } }),
      prisma.vehicleExpense.aggregate({ where: { organizationId: orgId }, _sum: { amount: true } }),
      prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, category: 'FUEL' }, _sum: { amount: true } }),
      prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, category: 'MAINTENANCE' }, _sum: { amount: true } }),
      prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, category: 'FINE' }, _sum: { amount: true } }),
    ]);

    // This month
    const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0,0,0,0);
    const [monthInc, monthExp] = await Promise.all([
      prisma.cashFlow.aggregate({ where: { organizationId: orgId, date: { gte: monthStart } }, _sum: { amount: true } }),
      prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, date: { gte: monthStart } }, _sum: { amount: true } }),
    ]);

    ctx.finance = {
      currency: cur,
      totalIncome:   incAgg._sum.amount   ?? 0,
      totalExpenses: expAgg._sum.amount   ?? 0,
      net: (incAgg._sum.amount ?? 0) - (expAgg._sum.amount ?? 0),
      fuelExpenses:  fuelAgg._sum.amount  ?? 0,
      maintenanceExpenses: maintAgg._sum.amount ?? 0,
      finesTotal:    fineAgg._sum.amount  ?? 0,
      thisMonth: {
        income:   monthInc._sum.amount ?? 0,
        expenses: monthExp._sum.amount ?? 0,
        net: (monthInc._sum.amount ?? 0) - (monthExp._sum.amount ?? 0),
      },
    };

    if (access.includes('moto') || access.includes('reports')) {
      const motoPayAgg = await (prisma.dailyPayment as any).aggregate({
        where: { organizationId: orgId },
        _sum: { paidAmount: true, expectedAmount: true },
      });
      ctx.motoFinance = {
        totalCollected: motoPayAgg._sum?.paidAmount ?? 0,
        totalExpected:  motoPayAgg._sum?.expectedAmount ?? 0,
      };
    }
  }

  if (access.includes('alerts')) {
    const alerts = await prisma.alert.findMany({
      where: { vehicle: { organizationId: orgId }, status: { not: 'RESOLVED' } },
      include: { vehicle: { select: { licensePlate: true } } },
      orderBy: { triggeredAt: 'desc' }, take: 30,
    });
    ctx.activeAlerts = alerts.map(a => ({ plate: a.vehicle.licensePlate, type: a.type, severity: a.severity, time: a.triggeredAt }));
    ctx.alertSummary = { total: alerts.length, critical: alerts.filter(a => a.severity === 'CRITICAL').length };
  }

  if (access.includes('documents')) {
    const now = new Date();
    const in30 = new Date(Date.now() + 30 * 86400000);
    const expiring = await prisma.document.findMany({
      where: { organizationId: orgId, expiresAt: { gte: now, lte: in30 } },
      select: { label: true, category: true, expiresAt: true, ownerType: true },
      take: 30,
    });
    const expired = await prisma.document.count({
      where: { organizationId: orgId, expiresAt: { lt: now } },
    });
    ctx.expiringDocuments = expiring;
    ctx.documentSummary = { expiringIn30Days: expiring.length, alreadyExpired: expired };
  }

  if (access.includes('users') && ['ADMIN'].includes(role)) {
    const users = await prisma.user.findMany({
      where: { organizationId: orgId, role: { not: 'SUPER_ADMIN' } },
      select: { firstName: true, lastName: true, role: true, roles: true, isActive: true },
      take: 100,
    });
    ctx.teamMembers = { count: users.length, list: users.map(u => ({ name: `${u.firstName} ${u.lastName}`, role: u.role, roles: u.roles, active: u.isActive })) };
    ctx.teamSummary = {
      total: users.length,
      active: users.filter(u => u.isActive).length,
      byRole: users.reduce((acc: any, u) => { acc[u.role] = (acc[u.role] ?? 0) + 1; return acc; }, {}),
    };
  }

  // DRIVER: own record only
  if (access.includes('own_vehicle') && userId) {
    const driver = await prisma.driver.findFirst({
      where: { userId, organizationId: orgId },
      include: {
        currentVehicle: { select: { name: true, licensePlate: true, status: true, gpsInstalled: true } },
        user: { select: { firstName: true, lastName: true, phone: true } },
      },
    });
    if (driver) {
      ctx.myProfile = { name: `${driver.user.firstName} ${driver.user.lastName}`, status: driver.status, licenseClass: driver.licenseClass };
      ctx.myVehicle = driver.currentVehicle ?? null;
    }
    return ctx;
  }

  // VIEWER: own vehicles only
  if (access.includes('own_vehicles') && userId) {
    const owned = await prisma.vehicle.findMany({
      where: { organizationId: orgId, ownerUserId: userId },
      select: { name: true, licensePlate: true, status: true, vehicleClass: true },
      take: 20,
    });
    ctx.myVehicles = { count: owned.length, list: owned };
    return ctx;
  }

  return ctx;
}

// ── Request routing ───────────────────────────────────────────────────────────
// Three categories:
// A. FLEET_DATA    → built-in engine (fast, DB-accurate, no LLM needed)
// B. BUSINESS_AI   → LLM + DB context (analysis, planning, calculations)
// C. GENERAL_AI    → LLM only (general knowledge, math, writing, etc.)

const FLEET_DATA_PATTERNS = [
  /\b(how many|count|total|list|show|display|zingahe|mangapi|combien|كم)\b.*\b(vehicle|driver|fleet|payment|debt|alert|document|imodoka|magari|abashoferi|madereva|véhicule|سيار|مركبة)\b/i,
  /\b(vehicle|driver|fleet|payment|debt|alert|document|gps|maintenance)\b.*\b(count|list|status|how many|active|inactive|expired|pending|zingahe|mangapi)\b/i,
  /\b(which|what|show|list|find|display|nyereka|shaka|onyesha|affiche|اعرض|قائمة)\b.{0,30}\b(vehicle|driver|fleet|payment|debt|alert|maintenance|gps|document|imodoka|magari|abashoferi|مركبة|سيار)\b/i,
  /\b(gps|tracker|tracking|installed|offline|active|inactive|maintenance|debt|imyenda|madeni)\b/i,
  /\b(finance|revenue|income|profit|payment|expense|fuel|lisansi|amafaranga|mapato|مالي|دخل)\b/i,
  /\b(imodoka|umushoferi|abashoferi|lisansi|mazutu|inkomoko|imyenda|amafaranga|ibyangombwa)\b/i,
  /\b(gari|magari|dereva|madereva|malipo|mafuta|madeni|matengenezo)\b/i,
  /\b(السيارة|المركبة|السائق|الوقود|المدفوعات|الديون|الصيانة)\b/i,
  // Financial summary questions — common short forms
  /\b(profit|loss|revenue|income|expenses|collected|outstanding|summary|statement|balance|net)\b/i,
  /\b(inyungu|amafaranga|imari|ubwishyu|incamake|umwenda|isoko)\b/i,
  // Follow-up / contextual questions that relate to fleet data
  /\b(sure|really|correct|accurate|right|wrong|false|true|verify|confirm|check)\b/i,
  /\b(why|how|when|where|who|what|show|tell|give|more|less|detail|explain|breakdown)\b.*\b(vehicle|driver|payment|debt|money|income|profit|fleet|report)\b/i,
  /\b(generate|create|make|prepare|build|export|download)\b.*\b(report|excel|pdf|csv|document|invoice|statement)\b/i,
];

const BUSINESS_AI_PATTERNS = [
  /\b(analys|analyse|compare|comparison|forecast|predict|plan|strategy|growth|expand|profit|loss|trend|performance|recommend|advise|suggest|improve|optimize|risk|opportunity)\b/i,
  /\b(business plan|strategic plan|financial plan|ten year|5 year|annual report|investment|budget|cash flow|ROI|profitability|break.?even|valuation)\b/i,
  /\b(should I|what if|if we|when to|how to grow|how to improve|how to reduce|how can|what should)\b/i,
  /\b(gahunda|guteza imbere|ubucuruzi|inyungu|gutegura|kwagura|amafaranga y'ejo|ubushobozi)\b/i,
  /\b(muhtasari wa biashara|mpango wa biashara|ukuaji|faida|hasara)\b/i,
  // Report generation requests
  /\b(generate.*report|create.*report|prepare.*report|make.*report|build.*report)\b/i,
  /\b(nkorera.*raporo|kora.*raporo|tegura.*raporo)\b/i,
];

function routeRequest(prompt: string): 'FLEET_DATA' | 'BUSINESS_AI' | 'GENERAL_AI' {
  const p = prompt.toLowerCase().trim();

  // Very short single-word or 2-word queries — route to FLEET_DATA for context-aware answers
  const wordCount = p.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 3 && !/^(hi|hello|hey|muraho|bonjour|habari|مرحبا)\b/i.test(p)) {
    // Short queries likely relate to fleet data the user has been discussing
    return 'FLEET_DATA';
  }

  // These are definitively general knowledge — override everything else
  const ALWAYS_GENERAL = [
    /^(explain|tell me about|what is|what are|how does|how do|describe|define|teach me|help me understand)\s+/i,
    /\b(good morning|good afternoon|good evening|hello|hi\b|hey\b|mwaramutse|bonjour|habari|thank you|thanks|goodbye)\b/i,
    /\b(i am tired|i feel|i'm stressed|i'm worried|i'm overwhelmed|i'm happy|i'm excited)\b/i,
    /\b(write me|write a|draft a|compose|prepare a letter|prepare a plan|help me write|help me plan)\b/i,
    /^\d+\s*(times|multiplied|\*|x|\+|-|divided|plus|minus)\s*\d+/i,
    /\b(what is \d|calculate \d|compute \d|\d+\s*[+\-*/]\s*\d+)\b/i,
  ];
  for (const pattern of ALWAYS_GENERAL) {
    if (pattern.test(p)) return 'GENERAL_AI';
  }

  // Check fleet data patterns FIRST — these are always data questions
  for (const pattern of FLEET_DATA_PATTERNS) {
    if (pattern.test(p)) return 'FLEET_DATA';
  }

  // Check business AI patterns
  for (const pattern of BUSINESS_AI_PATTERNS) {
    if (pattern.test(p)) return 'BUSINESS_AI';
  }

  // Everything else → still try FLEET_DATA since we have real data to show
  // This ensures follow-up questions get a data-driven response
  if (wordCount <= 10) return 'FLEET_DATA';

  return 'GENERAL_AI';
}

// ── Main command processor ────────────────────────────────────────────────────
export async function processAiCommand(prompt: string, reqUser: any, requestedLanguage?: string, aiMode: AiMode = 'simple'): Promise<AiResponse> {
  const userId = reqUser.userId;
  const role   = operatingRole(reqUser);
  const orgId  = reqUser.organizationId;

  // 1. Spelling correction (silent)
  const correction  = correctQuery(prompt.trim());
  const cleanPrompt = normalizeMixedLanguage(correction.corrected);

  // 2. Resolve follow-up context
  const resolved = resolveFollowUp(userId, cleanPrompt);

  // 3. Language detection
  const language = detectAiLanguage(resolved, requestedLanguage);
  const langName = LANGUAGE_NAMES[language];

  // 4. Store user turn
  addTurn(userId, 'user', prompt, { language });

  // 4b. ── TEACH COMMAND — user is teaching the AI a fact ───────────────────
  // Allowed for ADMIN and FLEET_MANAGER roles only
  const teachCmd = extractTeachCommand(resolved);
  if (teachCmd && ['ADMIN', 'FLEET_MANAGER', 'HR_MANAGER', 'FINANCE_MANAGER'].includes(role)) {
    const saved = await saveLearnedFact({
      orgId, userId, language,
      title:    teachCmd.title,
      content:  teachCmd.content,
      category: teachCmd.category,
      source:   `Taught by ${role} via chat`,
    });
    const confirmMsgs: Record<AiLanguage, string> = {
      en: `✅ I've learned that: **"${teachCmd.content}"**\n\nThis fact is now saved and I'll use it in all future responses for your organisation. You can view and manage learned facts in the AI Documents section.`,
      fr: `✅ J'ai retenu: **"${teachCmd.content}"**\n\nCe fait est maintenant sauvegardé et sera utilisé dans toutes mes réponses futures pour votre organisation.`,
      rw: `✅ Nabigiye: **"${teachCmd.content}"**\n\nIbi byabitswe kandi nzabikoresha mu bisubizo byanjye byose mu gihe kizaza.`,
      sw: `✅ Nimejifunza: **"${teachCmd.content}"**\n\nUkweli huu umehifadhiwa na nitatumia katika majibu yangu yote ya baadaye.`,
      ar: `✅ لقد تعلمت: **"${teachCmd.content}"**\n\nتم حفظ هذه الحقيقة وسأستخدمها في جميع ردودي المستقبلية لمؤسستك.`,
    };
    const answer = saved ? confirmMsgs[language] : (language === 'rw' ? 'Byanze kubikwa. Ongera ugerageze.' : 'Could not save this fact. Please try again.');
    addTurn(userId, 'assistant', answer, { intent: 'TEACH_AI', language });
    return { answer, intent: 'TEACH_AI', requiresConfirmation: false };
  }

  // 5. Conversation history
  const conversationHistory = buildConversationSummary(userId);

  // 6. Vehicle assignment action
  if (/\b(assign|attribu|affect|shyira|gawa|weka|كلف|إسناد)\b.{0,30}\b(vehicles?|fleet|véhicule|imodoka|gari|مركبة)\b/i.test(resolved)) {
    if (!['SUPER_ADMIN','ADMIN'].includes(role)) {
      const msgs: Record<AiLanguage,string> = {
        en: 'Only ADMIN or SUPER_ADMIN can assign vehicles.',
        fr: 'Seul un ADMIN peut attribuer des véhicules.',
        rw: 'Ni ADMIN gusa ushobora guha ibinyabiziga.',
        sw: 'Ni ADMIN pekee anaweza kugawa magari.',
        ar: 'لا يمكن الإسناد إلا بواسطة ADMIN.',
      };
      const answer = msgs[language];
      addTurn(userId, 'assistant', answer, { intent: 'ASSIGN_VEHICLES' });
      return { answer, intent: 'ASSIGN_VEHICLES', requiresConfirmation: false };
    }
    const parsed = await generateAiJson({
      system: 'Extract vehicle identifiers and fleet manager name. Return JSON: {"vehicleIdentifiers":[],"managerName":""}',
      prompt: resolved,
    });
    const vehicleIdentifiers: string[] = parsed?.vehicleIdentifiers ?? [];
    const managerName: string = parsed?.managerName ?? '';
    const vehicles = vehicleIdentifiers.length ? await prisma.vehicle.findMany({
      where: { organizationId: orgId, OR: vehicleIdentifiers.flatMap((n: string) => [
        { licensePlate: { contains: n, mode: 'insensitive' } },
        { name: { contains: n, mode: 'insensitive' } },
      ])},
      select: { id: true, name: true, licensePlate: true },
    }) : [];
    const allUsers = await prisma.user.findMany({
      where: { organizationId: orgId, isActive: true },
      select: { id: true, firstName: true, lastName: true, role: true, roles: true },
    });
    const manager = managerName ? allUsers.find(u => {
      const fullName = `${u.firstName} ${u.lastName}`.toLowerCase();
      const isFM = u.role === 'FLEET_MANAGER' || (u.roles as string[])?.includes('FLEET_MANAGER');
      return isFM && (fullName.includes(managerName.toLowerCase()) || managerName.toLowerCase().includes(fullName));
    }) : null;
    if (!manager || !vehicles.length) {
      const answer = manager
        ? `No matching vehicles found. Use exact plate numbers.`
        : `Fleet manager "${managerName}" not found.`;
      addTurn(userId, 'assistant', answer, { intent: 'ASSIGN_VEHICLES' });
      return { answer, intent: 'ASSIGN_VEHICLES', requiresConfirmation: false };
    }
    let fleet = await prisma.fleet.findFirst({ where: { organizationId: orgId, managerId: manager.id } });
    if (!fleet) fleet = await prisma.fleet.create({ data: { name: `${manager.firstName} ${manager.lastName} Fleet`, organizationId: orgId, managerId: manager.id } });
    const action: AiAction = {
      type: 'ASSIGN_VEHICLES_TO_FLEET_MANAGER',
      fleetManagerId: manager.id,
      fleetId: fleet.id,
      vehicleIds: vehicles.map(v => v.id),
      summary: `Assign ${vehicles.map(v => v.licensePlate).join(', ')} to ${manager.firstName} ${manager.lastName}`,
    };
    const answer = `Please confirm: ${action.summary}. This will update ${vehicles.length} vehicle(s).`;
    addTurn(userId, 'assistant', answer, { intent: 'ASSIGN_VEHICLES' });
    return { answer, intent: 'ASSIGN_VEHICLES', data: { vehicles, manager, fleet }, action, requiresConfirmation: true };
  }

  // 7. Route the request
  const route = routeRequest(resolved);

  // 8. Build DB context (for fleet and business routes)
  const ctx    = (route !== 'GENERAL_AI') ? await buildContext(orgId, role, userId) : { role, timestamp: new Date().toISOString() };
  const ctxStr = JSON.stringify(ctx);

  // 8b. Build knowledge enrichment (terms + company knowledge items)
  const knowledge = await getKnowledge(resolved, orgId);
  const knowledgeSection = toPrompt(knowledge);

  // 8c. Load user-taught facts for this org
  const learnedFacts = await loadLearnedFacts(orgId);
  const learnedSection = factsToPrompt(learnedFacts);

  // 8d. Web search — run when GENERAL_AI and question warrants it
  let webSearchSection = '';
  if (route === 'GENERAL_AI' && shouldWebSearch(resolved)) {
    try {
      const searchResult = await webSearch(resolved, orgId);
      if (searchResult?.answer) {
        webSearchSection = `\n\n--- WEB SEARCH RESULT (use this to answer the question accurately) ---\n${formatSearchResult(resolved, searchResult, language)}`;
      }
    } catch { /* non-fatal */ }
  }

  // 9. Build system prompt based on route
  const historySection = conversationHistory ? `\n\n--- RECENT CONVERSATION ---\n${conversationHistory}` : '';

  let system: string;
  if (route === 'FLEET_DATA') {
    system = [
      `You are ARTIC AI, the fleet intelligence assistant. Answer using ONLY the real-time data provided.`,
      `Never invent numbers, locations, names or events. Respond in ${langName}.`,
      `Preserve vehicle plates, amounts and IDs exactly. Be concise and specific.`,
      `If data is not in context, say clearly it is unavailable.`,
      knowledgeSection ? `\n${knowledgeSection}` : '',
      learnedSection   ? `\n${learnedSection}` : '',
    ].join(' ');
  } else if (route === 'BUSINESS_AI') {
    system = [
      `You are ARTIC AI, an intelligent business advisor for a fleet management company.`,
      `You have access to the company's real data below. Use it for your analysis.`,
      `Distinguish facts (from database) from estimates (your calculations) from forecasts (assumptions).`,
      `For financial calculations, show formulas. For forecasts, state assumptions clearly.`,
      `Respond in ${langName}. Be thorough but clear.`,
      knowledgeSection ? `\n${knowledgeSection}` : '',
      learnedSection   ? `\n${learnedSection}` : '',
    ].join(' ');
  } else {
    // GENERAL_AI — no DB context needed, just answer the question
    system = [
      `You are ARTIC AI, an intelligent assistant. You can answer any question on any topic.`,
      `You are integrated into ARTIC VMS, a fleet management platform, but you are not limited to fleet questions.`,
      `You understand business, mathematics, writing, strategy, technology and general knowledge.`,
      `Respond in ${langName}. Be helpful, accurate and honest.`,
      `If asked about the user's specific fleet data, explain that you need them to ask a fleet-specific question.`,
      knowledgeSection ? `\n${knowledgeSection}` : '',
      learnedSection   ? `\n${learnedSection}` : '',
    ].join(' ');
  }

  const contextSection = (route !== 'GENERAL_AI' && ctxStr.length > 10)
    ? `\n\n--- REAL-TIME COMPANY DATA (${new Date().toISOString()}) ---\n${ctxStr.slice(0, 18000)}`
    : '';

  const answer = await generateAiText({
    system,
    prompt: `${resolved}${historySection}${contextSection}${webSearchSection}`,
    builtInContext: ctxStr,
    originalPrompt: resolved,
    // Skip fleet intent matching for GENERAL_AI and BUSINESS_AI — they need LLM reasoning
    skipBuiltInFleet: route !== 'FLEET_DATA',
    mode: aiMode,
  });

  addTurn(userId, 'assistant', answer, { intent: route, language });

  return {
    answer: answer || 'ARTIC AI is temporarily unavailable. Please try again in a moment.',
    intent: route,
    requiresConfirmation: false,
  };
}

// ── Execute confirmed action ──────────────────────────────────────────────────
export async function executeConfirmedAction(action: AiAction, reqUser: any) {
  const role = operatingRole(reqUser);
  if (!['SUPER_ADMIN','ADMIN'].includes(role)) throw new Error('Insufficient permission');
  if (action.type !== 'ASSIGN_VEHICLES_TO_FLEET_MANAGER') throw new Error('Unsupported action type');
  const fleet = await prisma.fleet.findFirst({ where: { id: action.fleetId, organizationId: reqUser.organizationId } });
  if (!fleet) throw new Error('Fleet not found');
  await prisma.vehicle.updateMany({
    where: { id: { in: action.vehicleIds }, organizationId: reqUser.organizationId },
    data: { fleetId: action.fleetId },
  });
  return { success: true, message: action.summary, vehicleIds: action.vehicleIds };
}
