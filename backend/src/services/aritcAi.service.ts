/**
 * ARITC AI — core intelligence service
 *
 * Runs entirely locally via Ollama (llama3.2, mistral, gemma2, etc.)
 * No external API key required. Data is read from your PostgreSQL in real-time.
 * Falls back to Anthropic cloud if ANTHROPIC_API_KEY is set and Ollama is unavailable.
 *
 * Data is scoped by role — each user only receives context matching their permissions.
 * Supported languages: English, French, Kinyarwanda, Kiswahili, Arabic.
 */
import { prisma } from '../config/database';
import { generateAiText, generateAiJson } from './aiProvider.service';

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

// ── Role-based data access scopes ─────────────────────────────────────────────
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
  if (/\b(bonjour|affiche|dépenses|chauffeur|véhicule|paiements?)\b/i.test(text)) return 'fr';
  if (/\b(muraho|erekana|umushoferi|imyishyur|imodoka|amafaranga)\b/i.test(text)) return 'rw';
  if (/\b(habari|onyesha|dereva|malipo|gharama|gari)\b/i.test(text)) return 'sw';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  return 'en';
}

function operatingRole(reqUser: any): string {
  return reqUser.activeRole ?? reqUser.role;
}

async function buildContext(orgId: string, role: string): Promise<object> {
  const access = ROLE_ACCESS[role] ?? ['vehicles'];
  const ctx: any = { role, timestamp: new Date().toISOString() };

  const org = await prisma.organization.findUnique({
    where: { id: orgId }, select: { name: true, country: true, currency: true },
  });
  ctx.organisation = org;

  if (access.includes('vehicles')) {
    const vehs = await prisma.vehicle.findMany({
      where: { organizationId: orgId },
      select: { name:true, licensePlate:true, status:true, vehicleClass:true, manufacturer:true, model:true, year:true, engineLocked:true, fleet:{ select:{ name:true, manager:{ select:{ firstName:true, lastName:true } } } } },
      take: 100,
    });
    ctx.vehicles = { count: vehs.length, list: vehs };
  }

  if (access.includes('drivers')) {
    const drvs = await prisma.driver.findMany({
      where: { organizationId: orgId },
      include: {
        user: { select: { firstName:true, lastName:true, phone:true, isActive:true } },
        currentVehicle: { select: { licensePlate:true, name:true } },
      },
      take: 100,
    });
    ctx.drivers = { count: drvs.length, list: drvs.map(d => ({
      name: `${d.user.firstName} ${d.user.lastName}`,
      phone: d.user.phone,
      license: d.licenseNumber,
      licenseClass: d.licenseClass,
      status: d.status,
      vehicle: d.currentVehicle?.licensePlate ?? null,
      active: d.user.isActive,
    }))};
  }

  if (access.includes('moto')) {
    const moto = await (prisma.motoDriver as any).findMany({
      where: { organizationId: orgId },
      select: { firstName:true, lastName:true, phone:true, plateNumber:true, dailyRate:true, totalDebt:true, status:true, contractStatus:true },
      take: 100,
    });
    ctx.motorcycleDrivers = { count: moto.length, list: moto };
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
    ctx.finance = {
      totalIncome:   incAgg._sum.amount   ?? 0,
      totalExpenses: expAgg._sum.amount   ?? 0,
      net:           (incAgg._sum.amount ?? 0) - (expAgg._sum.amount ?? 0),
      recentExpenses: recentExp.map(e => ({ date: e.date, plate: e.vehicle?.licensePlate, category: e.category, amount: e.amount, description: e.description })),
    };
  }

  if (access.includes('moto') && access.includes('finance')) {
    const motoPayDay = await (prisma.dailyPayment as any).aggregate({
      where: { organizationId: orgId },
      _sum: { paidAmount: true, expectedAmount: true },
    });
    ctx.motoFinance = {
      totalCollected: motoPayDay._sum?.paidAmount   ?? 0,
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
  }

  if (access.includes('documents')) {
    const now = new Date();
    const in30 = new Date(Date.now() + 30 * 86400000);
    const expiring = await prisma.document.findMany({
      where: { organizationId: orgId, expiresAt: { gte: now, lte: in30 }, status: 'VERIFIED' },
      select: { label: true, category: true, expiresAt: true, ownerType: true },
      take: 20,
    });
    ctx.expiringDocuments = expiring;
  }

  if (access.includes('users') && ['SUPER_ADMIN','ADMIN'].includes(role)) {
    const users = await prisma.user.findMany({
      where: { organizationId: orgId, role: { not: 'SUPER_ADMIN' } },
      select: { firstName:true, lastName:true, role:true, roles:true, isActive:true },
      take: 50,
    });
    ctx.teamMembers = { count: users.length, list: users.map(u => ({ name:`${u.firstName} ${u.lastName}`, role:u.role, roles:u.roles, active:u.isActive })) };
  }

  return ctx;
}

// ── Main command processor ────────────────────────────────────────────────────
export async function processAiCommand(prompt: string, reqUser: any, requestedLanguage?: string): Promise<AiResponse> {
  const text     = prompt.trim();
  const role     = operatingRole(reqUser);
  const orgId    = reqUser.organizationId;
  const language = detectAiLanguage(text, requestedLanguage);
  const langName = LANGUAGE_NAMES[language];

  // Vehicle-to-fleet-manager assignment
  if (/assign|attribu|affect|shyira|gawa|weka|كلف|إسناد/i.test(text) &&
      /vehicle|fleet|véhicule|imodoka|gari|مركبة/i.test(text)) {

    if (!['SUPER_ADMIN','ADMIN'].includes(role)) {
      const msgs: Record<AiLanguage,string> = { en:'Only ADMIN or SUPER_ADMIN can assign vehicles.', fr:'Seul un ADMIN peut attribuer des véhicules.', rw:'Ni ADMIN gusa ushobora guha ibinyabiziga.', sw:'Ni ADMIN pekee anaweza kugawa magari.', ar:'لا يمكن الإسناد إلا بواسطة ADMIN.' };
      return { answer: msgs[language], intent:'ASSIGN_VEHICLES', requiresConfirmation:false };
    }

    // Extract entities with AI
    const parsed = await generateAiJson({
      system: `Extract vehicle identifiers (plate numbers or names) and fleet manager name from this command. Return JSON only: {"vehicleIdentifiers":[],"managerName":""}`,
      prompt: text,
    });

    const vehicleIds = parsed?.vehicleIdentifiers ?? [];
    const managerName: string = parsed?.managerName ?? '';

    const vehicles = vehicleIds.length ? await prisma.vehicle.findMany({
      where: { organizationId: orgId, OR: vehicleIds.flatMap((n: string) => [
        { licensePlate: { contains: n, mode: 'insensitive' } },
        { name: { contains: n, mode: 'insensitive' } },
      ])},
      select: { id:true, name:true, licensePlate:true },
    }) : [];

    const allUsers = await prisma.user.findMany({
      where: { organizationId: orgId, isActive: true },
      select: { id:true, firstName:true, lastName:true, role:true, roles:true },
    });
    const manager = managerName ? allUsers.find(u => {
      const fullName = `${u.firstName} ${u.lastName}`.toLowerCase();
      const isFM = u.role === 'FLEET_MANAGER' || (u.roles as string[])?.includes('FLEET_MANAGER');
      return isFM && (fullName.includes(managerName.toLowerCase()) || managerName.toLowerCase().includes(fullName));
    }) : null;

    if (!manager) {
      const msgs: Record<AiLanguage,string> = { en:`Fleet manager "${managerName}" not found. Check the name.`, fr:`Responsable "${managerName}" introuvable.`, rw:`Ntaboneka umuyobozi wa fleet "${managerName}".`, sw:`Meneja wa fleet "${managerName}" hajapatikana.`, ar:`لم يُعثر على مدير الأسطول "${managerName}".` };
      return { answer: msgs[language], intent:'ASSIGN_VEHICLES', requiresConfirmation:false };
    }
    if (!vehicles.length) {
      const msgs: Record<AiLanguage,string> = { en:'No matching vehicles found. Use exact plate numbers or names.', fr:'Aucun véhicule trouvé. Utilisez les plaques exactes.', rw:'Nta binyabiziga bihuye. Koresha plaques nyayo.', sw:'Hakuna magari yanayolingana. Tumia namba za plates halisi.', ar:'لم يتم العثور على مركبات مطابقة.' };
      return { answer: msgs[language], intent:'ASSIGN_VEHICLES', requiresConfirmation:false };
    }

    let fleet = await prisma.fleet.findFirst({ where: { organizationId: orgId, managerId: manager.id } });
    if (!fleet) {
      fleet = await prisma.fleet.create({ data: { name:`${manager.firstName} ${manager.lastName} Fleet`, organizationId: orgId, managerId: manager.id } });
    }

    const action: AiAction = {
      type: 'ASSIGN_VEHICLES_TO_FLEET_MANAGER',
      fleetManagerId: manager.id,
      fleetId: fleet.id,
      vehicleIds: vehicles.map(v => v.id),
      summary: `Assign ${vehicles.map(v => v.licensePlate).join(', ')} to fleet manager ${manager.firstName} ${manager.lastName}`,
    };
    return {
      answer: `Please confirm: ${action.summary}. This will assign ${vehicles.length} vehicle(s) to their fleet.`,
      intent: 'ASSIGN_VEHICLES', data: { vehicles, manager, fleet }, action, requiresConfirmation: true,
    };
  }

  // General question — read org context and ask AI
  const ctx = await buildContext(orgId, role);
  const system = `You are ARITC AI, an intelligent assistant for ARTIC VMS (fleet & vehicle management system). Answer questions using ONLY the data provided below. Be accurate, concise, and helpful. Never invent data. Respond in ${langName}. Preserve numbers, plate numbers, names, and currencies exactly as shown.`;

  const ctxStr = JSON.stringify(ctx).slice(0, 20000);
  const answer = await generateAiText({
    system,
    prompt: `${text}\n\n--- REAL-TIME SYSTEM DATA (${new Date().toISOString()}) ---\n${ctxStr}`,
  });

  return {
    answer: answer || (language === 'rw'
      ? 'Mbabarira, ntashobora gusubiza ubu. Reba ko Ollama irakora (ollama pull llama3.2:3b).'
      : language === 'fr'
        ? 'Désolé, je ne peux pas répondre maintenant. Vérifiez qu\'Ollama est en cours d\'exécution.'
        : 'Sorry, I cannot answer right now. Make sure Ollama is running: run "ollama pull llama3.2:3b" then restart Ollama.'),
    intent: 'GENERAL',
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
    data:  { fleetId: action.fleetId },
  });

  return { success: true, message: action.summary, vehicleIds: action.vehicleIds };
}
