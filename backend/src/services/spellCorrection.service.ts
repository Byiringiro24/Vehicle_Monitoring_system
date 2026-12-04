/**
 * ARTIC VMS — Multilingual Spelling Correction & Query Normalization
 *
 * Supports: English, Kinyarwanda, French, Arabic, Kiswahili
 *
 * Rules:
 * - Auto-correct typos silently when confidence ≥ 95%
 * - Ask clarification when 60-94% (handled by caller)
 * - NEVER alter: vehicle plates, IDs, amounts, coordinates, phone numbers, code
 *
 * Techniques:
 * 1. Dictionary-based exact/near-exact matching
 * 2. Protected token preservation
 * 3. Fuzzy matching (edit distance ≤ 2 for words > 4 chars)
 * 4. Context-aware fleet vocabulary
 */

// ── Protected token patterns — never modify these ─────────────────────────────
const PROTECTED_PATTERNS: RegExp[] = [
  /\bRA[BCDEFGHIJKLMNOPQRSTUVWXYZ]\s?\d{3}\s?[A-Z]\b/gi, // Vehicle plates: RAB 001 A
  /\b[A-Z]{2,4}-\d{4,}-\d+\b/gi,                          // IDs: INV-2026-001
  /\b0[7-9]\d{8}\b/g,                                      // Rwanda phones: 0788001003
  /\b\d{1,3},\d{3,}\b/g,                                   // Amounts: 6,000
  /\bRWF\s*\d+/gi,                                         // RWF 6000
  /[-]?\d+\.\d{4,},\s*\d+\.\d{4,}/g,                      // GPS coordinates
  /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g,              // IP addresses
  /\b(https?|ftp):\/\/\S+/gi,                              // URLs
  /`[^`]+`/g,                                              // Code snippets
];

// ── Multi-language dictionary: common typos → correct forms ─────────────────
const CORRECTION_MAP: Record<string, string> = {
  // === ENGLISH ===
  // Vehicles
  'vehcieco': 'vehicle', 'vehcile': 'vehicle', 'vehicel': 'vehicle',
  'veicle': 'vehicle', 'vehicule_en': 'vehicle', 'vehcle': 'vehicle',
  'veiclce': 'vehicle', 'vheicle': 'vehicle', 'vehiclee': 'vehicle',
  'veehicle': 'vehicle', 'vehciles': 'vehicles',
  'truk': 'truck', 'trucck': 'truck', 'truuck': 'truck', 'tuck': 'truck',
  'buss': 'bus', 'busses': 'buses',
  'motorcyle': 'motorcycle', 'motrcycle': 'motorcycle',

  // GPS & tracking
  'traker': 'tracker', 'trackr': 'tracker', 'traccker': 'tracker',
  'gsp': 'gps', 'gpss': 'gps',
  'ofline': 'offline', 'offine': 'offline', 'offl1ne': 'offline',
  'disconected': 'disconnected', 'disconect': 'disconnect',
  'locaton': 'location', 'locaiton': 'location', 'loction': 'location',
  'locaion': 'location', 'lcation': 'location',
  'postoin': 'position', 'positon': 'position',

  // Operations
  'maintanance': 'maintenance', 'maintenace': 'maintenance',
  'maintainance': 'maintenance', 'maintnance': 'maintenance',
  'maintenence': 'maintenance', 'maintenancce': 'maintenance',
  'drver': 'driver', 'drvr': 'driver', 'dirver': 'driver',
  'drives': 'drivers', 'driers': 'drivers',
  'expirey': 'expiry', 'expiry': 'expiry', 'expriy': 'expiry',
  'experation': 'expiration',
  'asign': 'assign', 'assingn': 'assign', 'assigne': 'assign',
  'dispach': 'dispatch', 'despatch': 'dispatch',
  'inspecton': 'inspection', 'inspction': 'inspection',

  // Finance
  'expences': 'expenses', 'expnses': 'expenses', 'expenss': 'expenses',
  'revnue': 'revenue', 'revenu': 'revenue', 'revnew': 'revenue',
  'profite': 'profit', 'proift': 'profit',
  'budjet': 'budget', 'budge': 'budget',
  'invoce': 'invoice', 'invioce': 'invoice', 'invioice': 'invoice',
  'paymant': 'payment', 'payement': 'payment', 'paiment': 'payment',
  'finacial': 'financial', 'finacnial': 'financial',
  'summery': 'summary', 'summory': 'summary', 'sumary': 'summary',
  'mounth': 'month', 'mnth': 'month',
  'receit': 'receipt', 'reciept': 'receipt',
  'purchace': 'purchase', 'purchse': 'purchase',

  // Questions
  'meny': 'many', 'mamy': 'many', 'maney': 'many',
  'shwo': 'show', 'shov': 'show',
  'genrate': 'generate', 'gnerate': 'generate', 'generte': 'generate',
  'prepear': 'prepare', 'prepere': 'prepare',
  'sarch': 'search', 'serach': 'search', 'seach': 'search',
  'fnd': 'find', 'fnid': 'find',
  'lisst': 'list', 'lsit': 'list',
  'reprot': 'report', 'reprort': 'report', 'repot': 'report',
  'compair': 'compare', 'compere': 'compare',
  'wher': 'where', 'whre': 'where', 'whr': 'where',
  'wich': 'which', 'whch': 'which',
  'movng': 'moving', 'moivng': 'moving',
  'nerest': 'nearest', 'nearset': 'nearest',
  'availble': 'available', 'avialable': 'available', 'avaliable': 'available',
  'histroy': 'history', 'histiry': 'history',
  'yestarday': 'yesterday', 'yestrerday': 'yesterday',
  'tomarow': 'tomorrow', 'tommorrow': 'tomorrow',
  'motnh': 'month', 'motnly': 'monthly',

  // === KINYARWANDA ===
  'imodka': 'imodoka', 'imodok': 'imodoka', 'imoodoka': 'imodoka',
  'imodokaa': 'imodoka', 'imoddoka': 'imodoka',
  'amamodka': 'amamodoka', 'amamdoka': 'amamodoka',
  'umushofri': 'umushoferi', 'umushoferi': 'umushoferi',
  'abashofri': 'abashoferi', 'abashofrei': 'abashoferi',
  'lisanisi': 'lisansi', 'lsansi': 'lisansi', 'lisans': 'lisansi',
  'mazutu': 'mazutu', // correct as-is
  'nyerek': 'nyereka', 'nyrekea': 'nyereka',
  'shak': 'shaka', 'shka': 'shaka',
  'ger': 'gera', 'gera': 'gera',
  'isanw': 'isanwa', 'isanwaa': 'isanwa',
  'imyend': 'imyenda', 'imyendaa': 'imyenda',
  'incamak': 'incamake', 'incamkae': 'incamake',
  'raporo': 'raporo', // correct
  'amafarang': 'amafaranga', 'amafarange': 'amafaranga',
  'urugend': 'urugendo', 'urugendo': 'urugendo',
  'inzer': 'inzira', 'nzira': 'inzira',
  'gahund': 'gahunda', 'gahundaa': 'gahunda',

  // === FRENCH ===
  'vehicule': 'véhicule', 'vehicul': 'véhicule', 'vehic': 'véhicule',
  'chauffuer': 'chauffeur', 'chaufeur': 'chauffeur',
  'depenses': 'dépenses',
  'maintanence': 'maintenance',
  'preparer': 'préparer',
  'generer': 'générer',
  'disponble': 'disponible', 'dispnible': 'disponible',
  'financiere': 'financier',

  // === KISWAHILI ===
  'garii': 'gari', 'gati': 'gari',
  'mafut': 'mafuta', 'mafutta': 'mafuta',
  'derevaa': 'dereva', 'dreva': 'dereva',
  'magarii': 'magari', 'maagari': 'magari',
  'matengenezzo': 'matengenezo',
  'ripooti': 'ripoti', 'rippoti': 'ripoti',

  // === ABBREVIATIONS (expand) ===
  'veh': 'vehicle', 'veh loc': 'vehicle location',
  'maint': 'maintenance', 'mntnc': 'maintenance',
  'drv': 'driver', 'dr': 'driver',
  'fin': 'finance', 'fnc': 'finance',
  'rep': 'report', 'rpt': 'report',
  'avail': 'available', 'avlb': 'available',
  'dept': 'department', 'dpt': 'department',
  'inv': 'invoice', 'invc': 'invoice',
  'trp': 'trip', 'jrny': 'journey',
  'loc': 'location', 'lctn': 'location',
};

// ── Fuzzy matching (Levenshtein distance) ─────────────────────────────────────
function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0)
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i-1] === b[j-1]
        ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
    }
  }
  return dp[m][n];
}

function fuzzyCorrect(word: string): string | null {
  const lower = word.toLowerCase();
  if (lower.length <= 3) return null; // too short to safely correct

  let best: string | null = null;
  let bestDist = Infinity;

  for (const [typo, correct] of Object.entries(CORRECTION_MAP)) {
    if (typo.length <= 3) continue;
    const dist = levenshtein(lower, typo);
    if (dist <= 2 && dist < bestDist) {
      bestDist = dist;
      best = correct;
    }
  }
  return best;
}

// ── Main correction function ──────────────────────────────────────────────────
export interface CorrectionResult {
  original: string;
  corrected: string;
  corrections: Array<{ original: string; corrected: string; type: 'exact' | 'fuzzy' | 'abbreviation' }>;
  wasModified: boolean;
}

export function correctQuery(input: string): CorrectionResult {
  const corrections: CorrectionResult['corrections'] = [];

  // Step 1: mask protected tokens
  const protectedValues: string[] = [];
  let masked = input;
  for (const pattern of PROTECTED_PATTERNS) {
    masked = masked.replace(pattern, (match) => {
      protectedValues.push(match);
      return `__P${protectedValues.length - 1}__`;
    });
  }

  // Step 2: word-by-word correction
  const words = masked.split(/(\s+|[^a-zA-ZÀ-ÿàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞŸ\u0600-\u06FF]+)/);
  const correctedWords = words.map(token => {
    // Skip whitespace, punctuation, protected placeholders
    if (/^\s+$/.test(token) || /^__P\d+__$/.test(token) || /^[^a-zA-ZÀ-ÿ\u0600-\u06FF]+$/.test(token)) {
      return token;
    }

    const lower = token.toLowerCase();

    // Exact dictionary match
    if (CORRECTION_MAP[lower]) {
      const corrected = CORRECTION_MAP[lower];
      if (corrected !== lower) {
        // Preserve capitalization
        const result = token[0] === token[0].toUpperCase()
          ? corrected[0].toUpperCase() + corrected.slice(1)
          : corrected;
        corrections.push({ original: token, corrected: result, type: 'exact' });
        return result;
      }
      return token;
    }

    // Fuzzy match (only for longer words to avoid false positives)
    if (token.length > 5) {
      const fuzzy = fuzzyCorrect(lower);
      if (fuzzy && fuzzy !== lower) {
        const result = token[0] === token[0].toUpperCase()
          ? fuzzy[0].toUpperCase() + fuzzy.slice(1)
          : fuzzy;
        corrections.push({ original: token, corrected: result, type: 'fuzzy' });
        return result;
      }
    }

    return token;
  });

  // Step 3: restore protected tokens
  let corrected = correctedWords.join('');
  protectedValues.forEach((val, i) => {
    corrected = corrected.replace(`__P${i}__`, val);
  });

  return {
    original: input,
    corrected,
    corrections,
    wasModified: corrections.length > 0,
  };
}

// ── Normalize mixed-language markers ─────────────────────────────────────────
export function normalizeMixedLanguage(text: string): string {
  // Common code-switches that should be understood
  return text
    .replace(/\b(show me|nyereka|affiche|اعرض|onyesha)\b/gi, 'show')
    .replace(/\b(find|shaka|trouve|ابحث|tafuta)\b/gi, 'find')
    .replace(/\b(list|urutonde|liste|قائمة|orodha)\b/gi, 'list')
    .replace(/\b(report|raporo|rapport|تقرير|ripoti)\b/gi, 'report');
  // Note: we only normalize for intent detection, not for display — the original is preserved
}

// ── Build vocabulary context from live DB (called once per server start) ──────
// Company-specific: vehicle plates, driver names, customer names are added at runtime
let _dynamicVocab: Record<string, string> = {};

export function addDynamicVocabulary(entries: Record<string, string>) {
  _dynamicVocab = { ..._dynamicVocab, ...entries };
}

export function getDynamicCorrection(word: string): string | null {
  return _dynamicVocab[word.toLowerCase()] ?? null;
}
