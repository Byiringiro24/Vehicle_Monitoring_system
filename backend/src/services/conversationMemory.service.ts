/**
 * ARTIC AI — Conversation Memory
 *
 * Stores the last 5 turns per user in memory (upgradeable to Redis).
 * Enables follow-up questions without repeating context.
 *
 * "What about that vehicle?" → resolves from previous turn
 * "And the driver?" → refers to same subject
 * "Compare with last month" → uses same query context
 */

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  intent?: string;
  entities?: Record<string, string>;
  timestamp: number;
}

interface ConversationContext {
  turns: Turn[];
  lastVehicleId?: string;
  lastVehiclePlate?: string;
  lastDriverId?: string;
  lastDriverName?: string;
  lastSubject?: string;
  lastIntent?: string;
  lastLanguage?: string;
}

// In-memory store: userId → context
const store = new Map<string, ConversationContext>();
const MAX_TURNS = 5;
const TTL_MS = 30 * 60 * 1000; // 30 minutes idle timeout

function getContext(userId: string): ConversationContext {
  const existing = store.get(userId);
  if (existing) return existing;
  const ctx: ConversationContext = { turns: [] };
  store.set(userId, ctx);
  return ctx;
}

export function addTurn(userId: string, role: 'user' | 'assistant', content: string, metadata?: {
  intent?: string;
  entities?: Record<string, string>;
  language?: string;
}) {
  const ctx = getContext(userId);
  ctx.turns.push({ role, content, intent: metadata?.intent, entities: metadata?.entities, timestamp: Date.now() });
  // Keep only last MAX_TURNS
  if (ctx.turns.length > MAX_TURNS * 2) {
    ctx.turns = ctx.turns.slice(-MAX_TURNS * 2);
  }
  // Extract and cache important entities for quick follow-up resolution
  if (metadata?.entities) {
    if (metadata.entities.vehiclePlate) ctx.lastVehiclePlate = metadata.entities.vehiclePlate;
    if (metadata.entities.vehicleId)    ctx.lastVehicleId   = metadata.entities.vehicleId;
    if (metadata.entities.driverName)   ctx.lastDriverName  = metadata.entities.driverName;
    if (metadata.entities.driverId)     ctx.lastDriverId    = metadata.entities.driverId;
  }
  if (metadata?.intent) ctx.lastIntent = metadata.intent;
  if (metadata?.language) ctx.lastLanguage = metadata.language;
}

export function getHistory(userId: string): Turn[] {
  return getContext(userId).turns;
}

export function getLastEntities(userId: string) {
  const ctx = getContext(userId);
  return {
    vehiclePlate: ctx.lastVehiclePlate,
    vehicleId:    ctx.lastVehicleId,
    driverName:   ctx.lastDriverName,
    driverId:     ctx.lastDriverId,
    lastIntent:   ctx.lastIntent,
    lastLanguage: ctx.lastLanguage,
    lastSubject:  ctx.lastSubject,
  };
}

/** Build a compact conversation summary for the LLM prompt */
export function buildConversationSummary(userId: string): string {
  const turns = getHistory(userId);
  if (!turns.length) return '';
  const recent = turns.slice(-4); // last 4 turns
  return recent.map(t => `${t.role === 'user' ? 'User' : 'AI'}: ${t.content.slice(0, 200)}`).join('\n');
}

/** Resolve follow-up pronouns/references using stored context */
export function resolveFollowUp(userId: string, prompt: string): string {
  const p = prompt.toLowerCase().trim();
  const ctx = getContext(userId);

  // If user just says "that vehicle", "it", "this one", "iyo modoka" → inject plate
  const isFollowUp = /\b(it|that|this one|the same|iyo|iyi|hiyo|celle-ci|نفسها|hiyo)\b/i.test(p)
    && p.length < 50;

  if (isFollowUp && ctx.lastVehiclePlate) {
    return `${prompt} [referring to vehicle ${ctx.lastVehiclePlate}]`;
  }
  if (isFollowUp && ctx.lastDriverName) {
    return `${prompt} [referring to driver ${ctx.lastDriverName}]`;
  }
  return prompt;
}

// ── Periodic cleanup of idle sessions ────────────────────────────────────────
setInterval(() => {
  const cutoff = Date.now() - TTL_MS;
  for (const [userId, ctx] of store.entries()) {
    const lastTurn = ctx.turns[ctx.turns.length - 1];
    if (!lastTurn || lastTurn.timestamp < cutoff) {
      store.delete(userId);
    }
  }
}, 10 * 60 * 1000); // every 10 minutes
