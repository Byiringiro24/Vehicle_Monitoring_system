/**
 * ARTIC VMS Auto-Translate Service
 *
 * Translates AI responses into the user's detected language using Ollama (local).
 * Zero external API dependencies — works fully offline.
 *
 * Supported languages: English, French, Kinyarwanda, Kiswahili, Arabic
 *
 * How it works:
 * - Detects user's language from their input
 * - If AI response is in English and user's language is different, translate
 * - If Ollama is unavailable, return English response as-is (graceful fallback)
 * - Translation is fast (< 2s) and accurate for fleet/business terms
 *
 * Usage:
 *   const userLang = detectLanguage(userPrompt);
 *   const translated = await translateResponse(aiResponseInEnglish, userLang);
 */

import { generateWithOllama } from './aiProvider.service';

export type SupportedLanguage = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

const LANGUAGE_NAMES: Record<SupportedLanguage, string> = {
  en: 'English',
  fr: 'French',
  rw: 'Kinyarwanda',
  sw: 'Kiswahili',
  ar: 'Arabic',
};

/**
 * Detect language from user input.
 * Returns 'en' | 'fr' | 'rw' | 'sw' | 'ar'
 */
export function detectLanguage(text: string): SupportedLanguage {
  if (!text || text.trim().length < 2) return 'en';

  // Arabic — has distinct Unicode range
  if (/[\u0600-\u06FF\u0750-\u077F]/.test(text)) return 'ar';

  // Kinyarwanda — unique particles and greetings
  if (/\b(muraho|mwaramutse|amakuru|erekana|umushoferi|imyishyur|imodoka|amafaranga|abashoferi|imyenda|ngahe|dufite|zingahe|ziri|izihe|ya ryari|ryari|yego|oya|murakoze|mbwira|witwa|uri inde|uri nde|ukora iki|ngaho|bishyuye|tariki|kwishyura|ongeramo|lisansi|mazutu|inkomoko|isanwa|ibyangombwa|sosiyete|amasezerano|versement|nshobora|nkeneye|ndaniwe|nitwa|ndi|nzitwa|bawe|wawe|yawe|zanyu|zacu|yacu|bacu|bose|bane|zose|zone|nkorera|kora|tegura|raporo|incamake)\b/i.test(text)) return 'rw';

  // Kiswahili — unique particles and greetings
  if (/\b(habari|onyesha|dereva|malipo|gharama|gari|magari|madereva|mangapi|lori|yanafanya|nionyeshe|nipatane|leo|jana|wiki|mwaka|kampuni|wafanyakazi|madeni|matengenezo|leseni|muhtasari|ripoti|fedha|jumla|kazi|biashara|makubaliano|mgao|safi)\b/i.test(text)) return 'sw';

  // French — common particles and greetings
  if (/\b(bonjour|affiche|dépenses?|chauffeurs?|véhicules?|paiements?|combien|notre|nos|avons|aujourd|hier|semaine|année|entreprise|conducteurs?|résumé|rapport|finances|total|travail|contrat|accord)\b/i.test(text)) return 'fr';

  // Default to English
  return 'en';
}

/**
 * Translate AI response to target language using Ollama.
 * If source === target OR Ollama unavailable, return original text.
 *
 * @param text - AI response text (typically in English)
 * @param targetLang - desired output language
 * @param sourceLang - source language (defaults to 'en')
 * @returns translated text, or original if translation fails
 */
export async function translateResponse(
  text: string,
  targetLang: SupportedLanguage,
  sourceLang: SupportedLanguage = 'en'
): Promise<string> {
  // No translation needed if source === target or target is English
  if (sourceLang === targetLang || targetLang === 'en') return text;
  if (!text || text.trim().length < 2) return text;

  const targetName = LANGUAGE_NAMES[targetLang];

  // Build system prompt for Ollama
  const system = [
    `You are a professional translator. Translate the following text from ${LANGUAGE_NAMES[sourceLang]} to ${targetName}.`,
    `Preserve formatting (bullets, emojis, **bold**, line breaks). Keep vehicle plates, numbers, and amounts exactly as-is.`,
    `Do NOT add commentary, explanations, or additional text. Output ONLY the translated text.`,
  ].join(' ');

  try {
    const result = await generateWithOllama({ prompt: text, system, formatJson: false });
    // If Ollama returns nothing or failed, return original
    if (!result || result.trim().length < text.length * 0.4) return text;
    return result.trim();
  } catch {
    // Graceful fallback — return English if Ollama unavailable
    return text;
  }
}

/**
 * Detect if the text contains mixed languages (e.g. English + Kinyarwanda).
 * Returns true if 2+ languages detected.
 */
export function isMixedLanguage(text: string): boolean {
  const hasEnglish = /\b(vehicle|driver|payment|fleet|report|show|how many|list)\b/i.test(text);
  const hasKinyarwanda = /\b(imodoka|umushoferi|amafaranga|abashoferi|raporo|erekana|zingahe)\b/i.test(text);
  const hasFrench = /\b(véhicule|chauffeur|paiement|rapport|affiche|combien)\b/i.test(text);
  const hasSwahili = /\b(gari|dereva|malipo|ripoti|onyesha|mangapi)\b/i.test(text);
  const hasArabic = /[\u0600-\u06FF]/.test(text);

  const langCount = [hasEnglish, hasKinyarwanda, hasFrench, hasSwahili, hasArabic].filter(Boolean).length;
  return langCount >= 2;
}

/**
 * Normalize mixed-language text to English for AI processing.
 * Replaces common Kinyarwanda/French/Swahili terms with English equivalents.
 */
export function normalizeMixedText(text: string): string {
  let norm = text;

  // Kinyarwanda → English
  norm = norm.replace(/\b(imodoka|magari)\b/gi, 'vehicle');
  norm = norm.replace(/\b(umushoferi|abashoferi|dereva|madereva)\b/gi, 'driver');
  norm = norm.replace(/\b(amafaranga|malipo|imari|fedha)\b/gi, 'payment');
  norm = norm.replace(/\b(raporo|ripoti)\b/gi, 'report');
  norm = norm.replace(/\b(erekana|onyesha|affiche)\b/gi, 'show');
  norm = norm.replace(/\b(zingahe|mangapi|combien|كم)\b/gi, 'how many');
  norm = norm.replace(/\b(imyenda|madeni|dettes|ديون)\b/gi, 'debt');
  norm = norm.replace(/\b(inkomoko|mapato|revenus|دخل)\b/gi, 'income');

  return norm;
}

/**
 * Quick check: should we attempt translation?
 * Returns false if the text is too short, all numbers, or already in target language.
 */
export function shouldTranslate(text: string, targetLang: SupportedLanguage): boolean {
  if (targetLang === 'en') return false;
  if (text.trim().length < 20) return false;  // too short
  if (/^[\d\s\.,\+\-×÷=]+$/.test(text)) return false;  // math expression
  return true;
}
