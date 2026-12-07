/**
 * ARTIC AI — Web Search Service
 *
 * Provides internet search capability so the AI can answer questions
 * that go beyond its built-in knowledge base.
 *
 * Strategy (no API key required by default):
 *   1. DuckDuckGo Instant Answer API (free, no key)
 *   2. DuckDuckGo HTML scrape for broader results
 *   3. Wikipedia summary API (free, no key) for factual questions
 *   4. Rate-limited: max 1 search per 2 seconds per org
 *
 * Optional (set SERPER_API_KEY in .env for Google results):
 *   5. Serper.dev Google Search API (1000 free searches/month)
 *
 * Usage:
 *   const result = await webSearch('capital of Rwanda');
 *   // → { answer: 'Kigali is the capital...', source: 'Wikipedia', url: '...' }
 */

export interface SearchResult {
  answer:    string;
  source:    string;
  url?:      string;
  abstract?: string;
  snippets:  string[];
  fromCache: boolean;
}

// ── Simple in-memory cache (TTL = 10 minutes) ─────────────────────────────────
const CACHE = new Map<string, { result: SearchResult; exp: number }>();
const CACHE_TTL = 10 * 60 * 1000;
const RATE_LIMIT = new Map<string, number>();       // orgId → last-search timestamp
const RATE_MS    = 2000;                            // min 2s between searches per org

function cacheKey(q: string) { return q.trim().toLowerCase().slice(0, 120); }

function fromCache(q: string): SearchResult | null {
  const k = cacheKey(q);
  const e = CACHE.get(k);
  if (!e) return null;
  if (Date.now() > e.exp) { CACHE.delete(k); return null; }
  return { ...e.result, fromCache: true };
}

function toCache(q: string, r: SearchResult) {
  CACHE.set(cacheKey(q), { result: r, exp: Date.now() + CACHE_TTL });
}

function checkRateLimit(orgId: string): boolean {
  const last = RATE_LIMIT.get(orgId) ?? 0;
  if (Date.now() - last < RATE_MS) return false;
  RATE_LIMIT.set(orgId, Date.now());
  return true;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function cleanText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function truncate(s: string, max = 400): string {
  if (s.length <= max) return s;
  return s.slice(0, max).replace(/\s\S+$/, '') + '…';
}

// ── Tier 1: DuckDuckGo Instant Answer API ─────────────────────────────────────
async function duckduckgoInstant(query: string): Promise<SearchResult | null> {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'ARTIC-VMS-AI/1.0 (fleet management assistant)' },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return null;
    const data = await r.json() as any;

    const snippets: string[] = [];
    let answer = '';
    let source = 'DuckDuckGo';
    let resultUrl: string | undefined;

    // Abstract (Wikipedia excerpt)
    if (data.Abstract && data.Abstract.length > 20) {
      answer = truncate(data.Abstract, 500);
      source = data.AbstractSource || 'DuckDuckGo';
      resultUrl = data.AbstractURL || undefined;
    }

    // Instant answer (calculator, definitions, etc.)
    if (!answer && data.Answer && data.Answer.length > 3) {
      answer = data.Answer;
      source = data.AnswerType || 'DuckDuckGo';
    }

    // Related topics
    if (data.RelatedTopics) {
      (data.RelatedTopics as any[]).slice(0, 5).forEach(t => {
        if (t.Text && t.Text.length > 10) snippets.push(truncate(t.Text, 200));
      });
    }

    if (!answer && !snippets.length) return null;

    return {
      answer: answer || snippets[0] || '',
      source,
      url: resultUrl,
      abstract: data.Abstract || undefined,
      snippets: snippets.slice(0, 4),
      fromCache: false,
    };
  } catch {
    return null;
  }
}

// ── Tier 2: Wikipedia REST API ────────────────────────────────────────────────
async function wikipediaSummary(query: string): Promise<SearchResult | null> {
  try {
    // Try to find the page
    const searchUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g, '_'))}`;
    const r = await fetch(searchUrl, {
      headers: { 'User-Agent': 'ARTIC-VMS-AI/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    const data = await r.json() as any;
    if (!data.extract || data.extract.length < 20) return null;

    return {
      answer: truncate(data.extract, 600),
      source: 'Wikipedia',
      url: data.content_urls?.desktop?.page,
      snippets: [],
      fromCache: false,
    };
  } catch {
    return null;
  }
}

// ── Tier 3: Serper.dev Google Search (optional — needs API key) ───────────────
async function serperSearch(query: string): Promise<SearchResult | null> {
  const key = process.env.SERPER_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl: 'rw', hl: 'en', num: 5 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const data = await r.json() as any;

    const snippets: string[] = [];
    let answer = data.answerBox?.answer || data.answerBox?.snippet || '';
    let source = 'Google';
    let resultUrl: string | undefined;

    if (data.organic) {
      (data.organic as any[]).slice(0, 4).forEach(item => {
        if (item.snippet) snippets.push(truncate(item.snippet, 200));
        if (!resultUrl) resultUrl = item.link;
        if (!answer) { answer = truncate(item.snippet, 400); source = item.source || 'Web'; }
      });
    }

    if (!answer && !snippets.length) return null;

    return {
      answer: answer || snippets[0],
      source,
      url: resultUrl,
      snippets: snippets.slice(0, 4),
      fromCache: false,
    };
  } catch {
    return null;
  }
}

// ── Main exported function ────────────────────────────────────────────────────

/**
 * Search the web for an answer.
 *
 * @param query - The search query (cleaned question text)
 * @param orgId - Used for rate limiting per organisation
 * @param opts  - Optional overrides
 */
export async function webSearch(
  query: string,
  orgId = 'global',
  opts: { forceWikipedia?: boolean; timeout?: number } = {}
): Promise<SearchResult | null> {
  if (!query || query.trim().length < 3) return null;

  // Cache hit
  const cached = fromCache(query);
  if (cached) return cached;

  // Rate limit
  if (!checkRateLimit(orgId)) return null;

  const q = query.trim().slice(0, 200);

  // Try tiers in order
  let result: SearchResult | null = null;

  // Wikipedia works well for factual questions (what is, who is, explain, etc.)
  if (opts.forceWikipedia || /^(what is|who is|explain|define|tell me about|history of)/i.test(q)) {
    result = await wikipediaSummary(q);
  }

  if (!result) result = await duckduckgoInstant(q);
  if (!result) result = await wikipediaSummary(q);
  if (!result) result = await serperSearch(q);

  if (result) toCache(query, result);
  return result;
}

/**
 * Format a web search result into a readable AI response.
 * Always attributes the source.
 */
export function formatSearchResult(query: string, result: SearchResult, lang: string): string {
  const sourceNote = result.url
    ? `\n\n📌 Source: [${result.source}](${result.url})`
    : `\n\n📌 Source: ${result.source}`;

  const cached = result.fromCache ? ' (cached)' : '';

  if (result.snippets.length > 0 && !result.answer) {
    const list = result.snippets.map((s, i) => `${i + 1}. ${s}`).join('\n');
    return `🌐 Web search results${cached}:\n\n${list}${sourceNote}`;
  }

  if (result.answer) {
    const extra = result.snippets.length
      ? '\n\n**Related:**\n' + result.snippets.slice(0, 2).map(s => `• ${s}`).join('\n')
      : '';
    return `🌐 ${result.answer}${extra}${sourceNote}`;
  }

  return '';
}

/**
 * Decide whether a question should trigger a web search.
 * Returns true when the question is about current events, specific facts,
 * prices, news, or anything that changes over time.
 */
export function shouldWebSearch(prompt: string): boolean {
  const p = prompt.toLowerCase().trim();

  // Fleet data questions should NOT be web searched — answered from DB
  if (/\b(how many|imodoka|abashoferi|magari|madereva|vehicles?|drivers?|finance|payment|debt|gps|maintenance|alert)\b/i.test(p)) {
    return false;
  }

  // Explicit web search requests
  if (/\b(search|google|look up|find online|current|latest|today.*news|news about|what.*happening|trending|price of|cost of|exchange rate|weather|forecast)\b/i.test(p)) {
    return true;
  }

  // Factual questions about the real world (not fleet)
  if (/^(what is|who is|who was|when did|where is|how does|explain|define|tell me about|what happened|what are the)\b/i.test(p)) {
    // But not about ARTIC VMS (handled by built-in)
    if (/\bartic\b|vms|autoearn|fabu|amasezerano/i.test(p)) return false;
    return true;
  }

  // Current events / news
  if (/\b(rwanda|africa|global|world|economy|politics|government|election|president|country|population|gdp|inflation|currency|dollar|euro|franc)\b/i.test(p)) {
    return true;
  }

  return false;
}

/**
 * Cache stats for monitoring.
 */
export function getSearchCacheStats() {
  return { size: CACHE.size, rateLimitEntries: RATE_LIMIT.size };
}
