/**
 * AI Provider — tries Ollama (local) first, falls back to Anthropic if key is set.
 * No API key needed when Ollama is running.
 * Auto-starts Ollama on Windows/Mac/Linux if it is installed but not running.
 */
import { exec } from 'child_process';

export type AiProviderLanguage = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

const OLLAMA_HOST  = process.env.OLLAMA_HOST  || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:3b';

let _startAttempted = false;

/** Try to launch Ollama if it is installed but not running. Fire-and-forget. */
function tryStartOllama(): void {
  if (_startAttempted) return;
  _startAttempted = true;
  // `ollama serve` starts the daemon; it exits immediately if already running.
  const cmd = process.platform === 'win32' ? 'start /B ollama serve' : 'ollama serve &';
  exec(cmd, (err) => {
    if (!err) console.info('[AI] Ollama auto-start triggered');
  });
}

export async function isLocalAiAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(2000) });
    return response.ok;
  } catch {
    // Not reachable — try to wake it up for the next request
    tryStartOllama();
    return false;
  }
}

export async function generateWithLocalAi({ prompt, system, formatJson = false }: {
  prompt: string; system: string; formatJson?: boolean;
}): Promise<string | null> {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model:   OLLAMA_MODEL,
        stream:  false,
        format:  formatJson ? 'json' : undefined,
        messages:[{ role: 'system', content: system }, { role: 'user', content: prompt }],
        options: { temperature: 0.1, num_predict: formatJson ? 2500 : 1200 },
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) return null;
    const result = await response.json() as { message?: { content?: string } };
    return result.message?.content?.trim() || null;
  } catch {
    tryStartOllama();
    return null;
  }
}

export async function generateAiText({ prompt, system }: { prompt: string; system: string }): Promise<string | null> {
  // 1. Try local Ollama first
  const local = await generateWithLocalAi({ prompt, system });
  if (local) return local;

  // 2. Fall back to Anthropic if key is configured
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const Anthropic = (await import('@anthropic-ai/sdk')).default;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const response = await client.messages.create({
        model:      process.env.ANTHROPIC_MODEL || 'claude-opus-4-5',
        max_tokens: 1400,
        system,
        messages:   [{ role: 'user', content: prompt }],
      });
      return response.content
        .filter((part: any) => part.type === 'text')
        .map((part: any) => part.text)
        .join('\n').trim();
    } catch {
      return null;
    }
  }
  return null;
}

export async function generateAiJson({ prompt, system }: { prompt: string; system: string }): Promise<any | null> {
  const text = await generateWithLocalAi({ prompt, system, formatJson: true });
  if (text) {
    try { return JSON.parse(text); } catch {}
  }
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const Anthropic = (await import('@anthropic-ai/sdk')).default;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const response = await client.messages.create({
        model: process.env.ANTHROPIC_MODEL || 'claude-opus-4-5',
        max_tokens: 3000,
        system: `${system}\nReturn valid JSON only.`,
        messages: [{ role: 'user', content: prompt }],
      });
      const raw = response.content.find((part: any) => part.type === 'text') as any;
      return JSON.parse((raw?.text || '{}').replace(/^```(?:json)?/i, '').replace(/```$/, '').trim());
    } catch { return null; }
  }
  return null;
}
