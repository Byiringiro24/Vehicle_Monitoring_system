/**
 * ARTIC AI — Core intelligence service
 *
 * - 3-tier AI: Ollama → Anthropic → Built-in rule engine (always works, no API key needed)
 * - Spelling correction applied before intent classification (silent, never shown to user)
 * - Conversation memory: last 5 turns per user for follow-up questions
 * - 40+ intents in 5 languages: EN, FR, RW, SW, AR
 * - Role-scoped DB context: each role sees only authorised data
 */
import { prisma } from '../config/database';
import { generateAiText, generateAiJson } from './aiProvider.service';
import { correctQuery, normalizeMixedLanguage } from './spellCorrection.service';
import { addTurn, buildConversationSummary, resolveFollowUp } from './conversationMemory.service';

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
const ROLE_ACCESS: Record<string, string[]> = {
  SUPER_ADMIN:        ['vehicles','drivers','finance','moto','alerts','documents','users','reports'],
  ADMIN:              ['vehicles','drivers','finance','moto','alerts','documents','users','reports'],
  FLEET_MANAGER:      ['vehicles','drivers','moto','alerts','documents'],
  FINANCE_MANAGER:    ['vehicles','finance','moto','reports'],
  HR_MANAGER:         ['drivers','documents'],
  MECHANIC:           ['vehicles','documents'],
  COMPLIANCE_OFFICER: ['vehicles','documents','alerts'],
  RENTAL_MANAGER:     ['vehicles','documents'],
  SALES_AGENT:        ['vehicles'],
  AUDITOR:            ['vehicles','drivers','finance','documents','reports'],
  DRIVER:             ['vehicles'],
  VIEWER:             ['vehicles'],
};

export function detectAiLanguage(text: string, requested?: string): AiLanguage {
  const norm = String(requested || '').toLowerCase();
  if (['en','fr','rw','sw','ar'].includes(norm)) return norm as AiLanguage;
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/\b(muraho|erekana|umushoferi|imyishyur|imodoka|amafaranga|abashoferi|imyenda|ngahe)\b/i.test(text)) return 'rw';
  if (/\b(habari|onyesha|dereva|malipo|gharama|gari|magari|madereva|mangapi|lori)\b/i.test(text)) return 'sw';
  if (/\b(bonjour|affiche|dépenses?|chauffeurs?|véhicules?|paiements?|combien)\b/i.test(text)) return 'fr';
  return 'en';
}

function operatingRole(reqUser: any): string {
  return reqUser.activeRole ?? reqUser.role;
}

// ── Build role-scoped context from live DB ────────────────────────────────────
async function buildContext(orgId: string, role: string): Promise<object> {
  const access = ROLE_ACCESS[role] ?? ['vehicles'];
  const ctx: any = { role, timestamp: new Date().toISOString() };

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { name: true, country: true, currency: true },
  });
  ctx.organisation = org;

  if (access.includes('vehicles')) {
    const vehs = await prisma.vehicle.findMany({
      where: { organizationId: orgId },
      select: {
        name: true, licensePlate: true, status: true, vehicleClass: true,
        manufacturer: true, model: true, year: true, engineLocked: true,
        gpsInstalled: true,
        fleet: { select: { name: true, manager: { select: { firstName: true, lastName: true } } } },
        currentDriver: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } },
      },
      take: 100,
    });
    ctx.vehicles = { count: vehs.length, list: vehs };

    // Maintenance summary
    const inMaint = vehs.filter(v => v.status === 'MAINTENANCE').length;
    const active  = vehs.filter(v => v.status === 'ACTIVE').length;
    const avail   = vehs.filter(v => v.status === 'AVAILABLE').length;
    const withGps = vehs.filter(v => v.gpsInstalled).length;
    ctx.vehicleSummary = { total: vehs.length, active, available: avail, maintenance: inMaint, withGps };
  }

  if (access.includes('drivers')) {
    const drvs = await prisma.driver.findMany({
      where: { organizationId: orgId },
      include: {
        user: { select: { firstName: true, lastName: true, phone: true, isActive: true } },
        currentVehicle: { select: { licensePlate: true, name: true } },
      },
      take: 100,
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

    // License expiry check
    const soon = new Date(Date.now() + 30 * 86400000);
    const expiring = drvs.filter(d => d.licenseExpiry && d.licenseExpiry < soon).length;
    ctx.driverSummary = { total: drvs.length, active: drvs.filter(d => d.status === 'ACTIVE').length, expiringLicenses: expiring };
  }

  if (access.includes('moto')) {
    const moto = await (prisma.motoDriver as any).findMany({
      where: { organizationId: orgId },
      select: { firstName: true, lastName: true, phone: true, plateNumber: true, dailyRate: true, totalDebt: true, status: true, contractStatus: true },
      take: 100,
    });
    ctx.motorcycleDrivers = { count: moto.length, list: moto };
    ctx.motoSummary = {
      total: moto.length,
      active: moto.filter((m: any) => m.status === 'ACTIVE').length,
      withDebt: moto.filter((m: any) => (m.totalDebt ?? 0) > 0).length,
      totalDebt: moto.reduce((s: number, m: any) => s + (m.totalDebt ?? 0), 0),
    };
  }

  if (access.includes('finance')) {
    const [incAgg, expAgg] = await Promise.all([
      prisma.cashFlow.aggregate({ where: { organizationId: orgId }, _sum: { amount: true } }),
      prisma.vehicleExpense.aggregate({ where: { organizationId: orgId }, _sum: { amount: true } }),
    ]);
    const recentExp = await prisma.vehicleExpense.findMany({
      where: { organizationId: orgId }, orderBy: { date: 'desc' }, take: 30,
      include: { vehicle: { select: { licensePlate: true } } },
    });
    // Fuel expenses
    const fuelAgg = await prisma.vehicleExpense.aggregate({
      where: { organizationId: orgId, category: 'FUEL' }, _sum: { amount: true },
    });
    ctx.finance = {
      totalIncome:   incAgg._sum.amount ?? 0,
      totalExpenses: expAgg._sum.amount ?? 0,
      net: (incAgg._sum.amount ?? 0) - (expAgg._sum.amount ?? 0),
      fuelExpenses: fuelAgg._sum.amount ?? 0,
      recentExpenses: recentExp.map(e => ({
        date: e.date, plate: e.vehicle?.licensePlate,
        category: e.category, amount: e.amount, description: e.description,
      })),
    };
  }

  if (access.includes('moto') && access.includes('finance')) {
    const motoPayDay = await (prisma.dailyPayment as any).aggregate({
      where: { organizationId: orgId },
      _sum: { paidAmount: true, expectedAmount: true },
    });
    ctx.motoFinance = {
      totalCollected: motoPayDay._sum?.paidAmount ?? 0,
      totalExpected:  motoPayDay._sum?.expectedAmount ?? 0,
    };
  }

  if (access.includes('alerts')) {
    const alerts = await prisma.alert.findMany({
      where: { vehicle: { organizationId: orgId }, status: { not: 'RESOLVED' } },
      include: { vehicle: { select: { licensePlate: true } } },
      orderBy: { triggeredAt: 'desc' }, take: 20,
    });
    ctx.activeAlerts = alerts.map(a => ({ plate: a.vehicle.licensePlate, type: a.type, severity: a.severity, time: a.triggeredAt }));
    ctx.alertSummary = { total: alerts.length, critical: alerts.filter(a => a.severity === 'CRITICAL').length };
  }

  if (access.includes('documents')) {
    const now  = new Date();
    const in30 = new Date(Date.now() + 30 * 86400000);
    const expiring = await prisma.document.findMany({
      where: { organizationId: orgId, expiresAt: { gte: now, lte: in30 }, status: 'VERIFIED' },
      select: { label: true, category: true, expiresAt: true, ownerType: true },
      take: 20,
    });
    ctx.expiringDocuments = expiring;
    ctx.documentSummary = { expiringIn30Days: expiring.length };
  }

  if (access.includes('users') && ['SUPER_ADMIN','ADMIN'].includes(role)) {
    const users = await prisma.user.findMany({
      where: { organizationId: orgId, role: { not: 'SUPER_ADMIN' } },
      select: { firstName: true, lastName: true, role: true, roles: true, isActive: true },
      take: 50,
    });
    ctx.teamMembers = { count: users.length, list: users.map(u => ({ name: `${u.firstName} ${u.lastName}`, role: u.role, roles: u.roles, active: u.isActive })) };
  }

  return ctx;
}

// ── Main command processor ────────────────────────────────────────────────────
export async function processAiCommand(prompt: string, reqUser: any, requestedLanguage?: string): Promise<AiResponse> {
  const userId = reqUser.userId;
  const role   = operatingRole(reqUser);
  const orgId  = reqUser.organizationId;

  // 1. Spelling correction — silent, never shown to user
  const correction  = correctQuery(prompt.trim());
  const cleanPrompt = normalizeMixedLanguage(correction.corrected);

  // 2. Resolve follow-up references ("that vehicle", "it", "iyo modoka")
  const resolved = resolveFollowUp(userId, cleanPrompt);

  // 3. Language detection from corrected text
  const language = detectAiLanguage(resolved, requestedLanguage);
  const langName = LANGUAGE_NAMES[language];

  // 4. Store user turn in conversation memory
  addTurn(userId, 'user', prompt, { language });

  // 5. Get recent conversation for LLM context
  const conversationHistory = buildConversationSummary(userId);

  // ── Vehicle assignment action ─────────────────────────────────────────────
  if (/assign|attribu|affect|shyira|gawa|weka|كلف|إسناد/i.test(resolved) &&
      /vehicles?|fleet|véhicule|imodoka|gari|مركبة/i.test(resolved)) {

    if (!['SUPER_ADMIN','ADMIN'].includes(role)) {
      const msgs: Record<AiLanguage, string> = {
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
      system: 'Extract vehicle identifiers (plate numbers or names) and fleet manager name. Return JSON: {"vehicleIdentifiers":[],"managerName":""}',
      prompt: resolved,
    });

    const vehicleIdentifiers: string[] = parsed?.vehicleIdentifiers ?? [];
    const managerName: string = parsed?.managerName ?? '';

    const vehicles = vehicleIdentifiers.length ? await prisma.vehicle.findMany({
      where: {
        organizationId: orgId,
        OR: vehicleIdentifiers.flatMap((n: string) => [
          { licensePlate: { contains: n, mode: 'insensitive' } },
          { name: { contains: n, mode: 'insensitive' } },
        ]),
      },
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

    if (!manager) {
      const msgs: Record<AiLanguage, string> = {
        en: `Fleet manager "${managerName}" not found.`,
        fr: `Responsable de flotte "${managerName}" introuvable.`,
        rw: `Ntaboneka umuyobozi wa fleet "${managerName}".`,
        sw: `Meneja wa fleet "${managerName}" hajapatikana.`,
        ar: `لم يُعثر على مدير الأسطول "${managerName}".`,
      };
      const answer = msgs[language];
      addTurn(userId, 'assistant', answer, { intent: 'ASSIGN_VEHICLES' });
      return { answer, intent: 'ASSIGN_VEHICLES', requiresConfirmation: false };
    }

    if (!vehicles.length) {
      const msgs: Record<AiLanguage, string> = {
        en: 'No matching vehicles found. Use exact plate numbers.',
        fr: 'Aucun véhicule trouvé. Utilisez les plaques exactes.',
        rw: 'Nta binyabiziga bihuye. Koresha plaques nyayo.',
        sw: 'Hakuna magari yanayolingana.',
        ar: 'لم يتم العثور على مركبات مطابقة.',
      };
      const answer = msgs[language];
      addTurn(userId, 'assistant', answer, { intent: 'ASSIGN_VEHICLES' });
      return { answer, intent: 'ASSIGN_VEHICLES', requiresConfirmation: false };
    }

    let fleet = await prisma.fleet.findFirst({ where: { organizationId: orgId, managerId: manager.id } });
    if (!fleet) {
      fleet = await prisma.fleet.create({
        data: { name: `${manager.firstName} ${manager.lastName} Fleet`, organizationId: orgId, managerId: manager.id },
      });
    }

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

  // ── General question — build context, run through 3-tier AI ──────────────
  const ctx    = await buildContext(orgId, role);
  const ctxStr = JSON.stringify(ctx).slice(0, 20000);

  const historySection = conversationHistory
    ? `\n\n--- RECENT CONVERSATION ---\n${conversationHistory}`
    : '';

  const system = [
    `You are ARTIC AI, the fleet intelligence assistant for ARTIC VMS.`,
    `Answer ONLY using the real-time data provided. Never invent numbers, locations, names or events.`,
    `Respond in ${langName}. Preserve vehicle plates, amounts, and IDs exactly as given.`,
    `Be concise and helpful. For fleet questions, give specific numbers from the data.`,
    `If data is not in context, say clearly it is not available rather than guessing.`,
  ].join(' ');

  const answer = await generateAiText({
    system,
    prompt: `${resolved}${historySection}\n\n--- REAL-TIME SYSTEM DATA (${new Date().toISOString()}) ---\n${ctxStr}`,
    builtInContext: ctxStr,
    originalPrompt: resolved,  // ← intent classification uses only the user's question
  });

  addTurn(userId, 'assistant', answer, { intent: 'GENERAL', language });

  return {
    answer: answer || 'ARTIC AI is temporarily unavailable. Please try again in a moment.',
    intent: 'GENERAL',
    requiresConfirmation: false,
  };
}

// ── Execute confirmed action ──────────────────────────────────────────────────
export async function executeConfirmedAction(action: AiAction, reqUser: any) {
  const role = operatingRole(reqUser);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) throw new Error('Insufficient permission');
  if (action.type !== 'ASSIGN_VEHICLES_TO_FLEET_MANAGER') throw new Error('Unsupported action type');

  const fleet = await prisma.fleet.findFirst({ where: { id: action.fleetId, organizationId: reqUser.organizationId } });
  if (!fleet) throw new Error('Fleet not found');

  await prisma.vehicle.updateMany({
    where: { id: { in: action.vehicleIds }, organizationId: reqUser.organizationId },
    data:  { fleetId: action.fleetId },
  });

  return { success: true, message: action.summary, vehicleIds: action.vehicleIds };
}
