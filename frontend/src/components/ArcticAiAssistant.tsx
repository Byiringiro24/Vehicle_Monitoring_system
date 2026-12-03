'use client';

/**
 * ARITC AI Assistant — floating chat widget.
 *
 * Uses the backend /api/v1/ai/* endpoints (Ollama-first, no API key required).
 * Supports 5 languages: English, French, Kinyarwanda, Swahili, Arabic.
 * Supports file upload for document review.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { apiClient } from '@/lib/api';
import {
  MessageCircle, X, Send, Paperclip, ChevronDown,
  Bot, User, AlertCircle, CheckCircle, Loader2, Mic,
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

type Lang = 'en' | 'fr' | 'rw' | 'sw' | 'ar';

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  action?: PendingAction;
  requiresConfirmation?: boolean;
  error?: boolean;
}

interface PendingAction {
  type: string;
  vehicleIds?: string[];
  driverId?: string;
  amount?: number;
  targetStatus?: string;
  [key: string]: unknown;
}

const LANGUAGES: { code: Lang; label: string; flag: string }[] = [
  { code: 'en', label: 'English',      flag: '🇬🇧' },
  { code: 'fr', label: 'Français',     flag: '🇫🇷' },
  { code: 'rw', label: 'Kinyarwanda',  flag: '🇷🇼' },
  { code: 'sw', label: 'Kiswahili',    flag: '🇹🇿' },
  { code: 'ar', label: 'العربية',      flag: '🇸🇦' },
];

const SUGGESTIONS: Record<Lang, string[]> = {
  en: ['How many vehicles are active?', 'Show today\'s payments summary', 'Which drivers have unpaid debts?'],
  fr: ['Combien de véhicules actifs?', 'Résumé des paiements aujourd\'hui', 'Quels chauffeurs ont des dettes?'],
  rw: ['Imodoka zingahe zirakora?', 'Integanyamirasire y\'uyu munsi', 'Ni nde ufite imyenda?'],
  sw: ['Magari mangapi yanafanya kazi?', 'Muhtasari wa malipo ya leo', 'Madereva wapi wana madeni?'],
  ar: ['كم سيارة نشطة؟', 'ملخص مدفوعات اليوم', 'أي سائقين لديهم ديون؟'],
};

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function ArcticAiAssistant() {
  const [open, setOpen]               = useState(false);
  const [messages, setMessages]       = useState<Message[]>([]);
  const [input, setInput]             = useState('');
  const [lang, setLang]               = useState<Lang>('en');
  const [loading, setLoading]         = useState(false);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [pendingAction, setPendingAction]   = useState<PendingAction | null>(null);
  const [uploadFile, setUploadFile]         = useState<File | null>(null);

  const bottomRef  = useRef<HTMLDivElement>(null);
  const inputRef   = useRef<HTMLTextAreaElement>(null);
  const fileRef    = useRef<HTMLInputElement>(null);

  // ── Check AI availability on mount ────────────────────────────────────────
  useEffect(() => {
    apiClient.get('/ai/status')
      .then(r => setAiAvailable(r.data?.available === true))
      .catch(() => setAiAvailable(false));
  }, []);

  // ── Scroll to bottom whenever messages change ──────────────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ── Focus input when panel opens ──────────────────────────────────────────
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 100);
  }, [open]);

  // ── Helpers ───────────────────────────────────────────────────────────────

  const addMessage = useCallback((msg: Omit<Message, 'id' | 'timestamp'>) => {
    setMessages(prev => [...prev, { ...msg, id: uid(), timestamp: new Date() }]);
  }, []);

  const formatTime = (d: Date) =>
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // ── Send a chat message ───────────────────────────────────────────────────
  const sendMessage = useCallback(async (text?: string) => {
    const prompt = (text ?? input).trim();
    if (!prompt && !uploadFile) return;
    if (loading) return;

    setLoading(true);
    setInput('');
    setPendingAction(null);

    // Show user bubble
    if (prompt) addMessage({ role: 'user', content: prompt });

    try {
      let answer = '';
      let action: PendingAction | undefined;
      let requiresConfirmation = false;

      if (uploadFile) {
        // Document review path
        const form = new FormData();
        form.append('file', uploadFile);
        form.append('language', lang);
        if (prompt) form.append('prompt', prompt);

        addMessage({ role: 'user', content: `📎 ${uploadFile.name}` });
        setUploadFile(null);

        const { data } = await apiClient.post('/ai/document/review', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        answer = data.summary || 'No summary returned.';
      } else {
        // Normal chat
        const { data } = await apiClient.post('/ai/chat', { prompt, language: lang });
        answer = data.answer || '';
        action = data.action;
        requiresConfirmation = !!data.requiresConfirmation;
      }

      addMessage({ role: 'assistant', content: answer, action, requiresConfirmation });

      if (requiresConfirmation && action) {
        setPendingAction(action);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Unknown error';
      addMessage({ role: 'assistant', content: `⚠️ ${msg}`, error: true });
    } finally {
      setLoading(false);
    }
  }, [input, uploadFile, loading, lang, addMessage]);

  // ── Execute a confirmed action ─────────────────────────────────────────────
  const executeAction = useCallback(async (action: PendingAction) => {
    setLoading(true);
    setPendingAction(null);
    try {
      const { data } = await apiClient.post('/ai/execute', { action });
      addMessage({
        role: 'assistant',
        content: data.success
          ? `✅ ${data.message}`
          : `❌ ${data.message || 'Action failed'}`,
      });
    } catch (err: any) {
      addMessage({ role: 'assistant', content: `❌ ${err?.response?.data?.error || err?.message}`, error: true });
    } finally {
      setLoading(false);
    }
  }, [addMessage]);

  // ── Key handler (Enter sends, Shift+Enter newline) ─────────────────────────
  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // ── File selected ──────────────────────────────────────────────────────────
  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setUploadFile(f);
    e.target.value = '';
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <>
      {/* FAB Button */}
      <button
        onClick={() => setOpen(o => !o)}
        aria-label="Open ARITC AI Assistant"
        className={[
          'fixed bottom-6 right-6 z-50 w-14 h-14 rounded-full shadow-2xl',
          'flex items-center justify-center transition-all duration-300',
          'bg-gradient-to-br from-indigo-600 to-purple-700 text-white',
          'hover:scale-110 hover:shadow-indigo-500/40',
          open ? 'rotate-180 opacity-80' : '',
        ].join(' ')}
      >
        {open ? <X size={24} /> : <MessageCircle size={24} />}
      </button>

      {/* Panel */}
      {open && (
        <div
          className={[
            'fixed bottom-24 right-6 z-50 w-[380px] max-w-[calc(100vw-1.5rem)]',
            'bg-white dark:bg-gray-900 rounded-2xl shadow-2xl',
            'border border-gray-200 dark:border-gray-700',
            'flex flex-col overflow-hidden',
          ].join(' ')}
          style={{ height: '540px' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-indigo-600 to-purple-700 text-white">
            <div className="flex items-center gap-2">
              <Bot size={20} />
              <span className="font-semibold text-sm">ARITC AI</span>
              {aiAvailable === true && (
                <span className="text-xs bg-white/20 rounded-full px-2 py-0.5">● Live</span>
              )}
              {aiAvailable === false && (
                <span className="text-xs bg-yellow-400/80 text-yellow-900 rounded-full px-2 py-0.5">Offline</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {/* Language picker */}
              <div className="relative">
                <button
                  onClick={() => setShowLangPicker(p => !p)}
                  className="text-xs flex items-center gap-1 bg-white/20 hover:bg-white/30 rounded-full px-2 py-1 transition"
                >
                  {LANGUAGES.find(l => l.code === lang)?.flag}
                  <ChevronDown size={12} />
                </button>
                {showLangPicker && (
                  <div className="absolute top-8 right-0 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-600 overflow-hidden z-50 w-40">
                    {LANGUAGES.map(l => (
                      <button
                        key={l.code}
                        onClick={() => { setLang(l.code); setShowLangPicker(false); }}
                        className={[
                          'w-full text-left px-3 py-2 text-sm flex items-center gap-2',
                          'hover:bg-indigo-50 dark:hover:bg-gray-700 transition',
                          lang === l.code ? 'bg-indigo-50 dark:bg-gray-700 font-semibold' : 'text-gray-700 dark:text-gray-200',
                        ].join(' ')}
                      >
                        <span>{l.flag}</span>
                        <span>{l.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button onClick={() => setOpen(false)} className="hover:bg-white/20 rounded-full p-1 transition">
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 scroll-smooth">
            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="text-center">
                  <Bot size={36} className="mx-auto text-indigo-500 mb-2" />
                  <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">ARITC AI Assistant</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Ask anything about your fleet. Data is filtered to your role and company.
                  </p>
                  {aiAvailable === false && (
                    <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl text-xs text-amber-700 dark:text-amber-400 text-left">
                      <strong>Ollama not detected.</strong> To enable local AI:
                      <ol className="mt-1 ml-3 list-decimal space-y-0.5">
                        <li>Download from <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className="underline">ollama.com/download</a></li>
                        <li>Run: <code className="bg-amber-100 dark:bg-amber-900 px-1 rounded">ollama pull llama3.2:3b</code></li>
                        <li>Restart the backend</li>
                      </ol>
                    </div>
                  )}
                </div>
                {/* Suggestion chips */}
                <div className="space-y-1.5">
                  <p className="text-xs text-gray-400 dark:text-gray-500">Try asking:</p>
                  {(SUGGESTIONS[lang] ?? SUGGESTIONS.en).map(s => (
                    <button
                      key={s}
                      onClick={() => sendMessage(s)}
                      className="w-full text-left text-xs px-3 py-2 rounded-xl bg-indigo-50 dark:bg-gray-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-gray-700 transition"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map(msg => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={[
                  'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                  msg.role === 'user'
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : msg.error
                      ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-bl-sm border border-red-200 dark:border-red-800'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-sm',
                ].join(' ')}>
                  <div className="flex items-start gap-1.5">
                    {msg.role === 'assistant' && (
                      msg.error
                        ? <AlertCircle size={14} className="mt-0.5 shrink-0 text-red-500" />
                        : <Bot size={14} className="mt-0.5 shrink-0 text-indigo-500" />
                    )}
                    {msg.role === 'user' && <User size={14} className="mt-0.5 shrink-0 text-indigo-200" />}
                    <span className="whitespace-pre-wrap">{msg.content}</span>
                  </div>

                  {/* Confirmation buttons for pending action */}
                  {msg.requiresConfirmation && msg.action && pendingAction?.type === msg.action.type && (
                    <div className="flex gap-2 mt-2">
                      <button
                        onClick={() => executeAction(msg.action!)}
                        className="flex items-center gap-1 text-xs bg-green-600 hover:bg-green-700 text-white px-3 py-1.5 rounded-lg transition"
                      >
                        <CheckCircle size={12} />
                        Confirm
                      </button>
                      <button
                        onClick={() => { setPendingAction(null); addMessage({ role: 'system', content: 'Action cancelled.' }); }}
                        className="flex items-center gap-1 text-xs bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 px-3 py-1.5 rounded-lg transition"
                      >
                        <X size={12} />
                        Cancel
                      </button>
                    </div>
                  )}

                  <p className={`text-[10px] mt-1 ${msg.role === 'user' ? 'text-indigo-200' : 'text-gray-400'}`}>
                    {formatTime(msg.timestamp)}
                  </p>
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-gray-100 dark:bg-gray-800 rounded-2xl rounded-bl-sm px-4 py-2.5 flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin text-indigo-500" />
                  <span className="text-xs text-gray-500 dark:text-gray-400">Thinking…</span>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* File preview bar */}
          {uploadFile && (
            <div className="px-4 py-2 bg-indigo-50 dark:bg-indigo-900/20 border-t border-indigo-100 dark:border-indigo-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-indigo-700 dark:text-indigo-300 truncate">
                <Paperclip size={12} />
                <span className="truncate">{uploadFile.name}</span>
                <span className="text-indigo-400">({(uploadFile.size / 1024).toFixed(0)} KB)</span>
              </div>
              <button
                onClick={() => setUploadFile(null)}
                className="text-indigo-400 hover:text-indigo-600 transition shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Input area */}
          <div className="px-3 py-3 border-t border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-900">
            <div className="flex items-end gap-2 bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 border border-gray-200 dark:border-gray-600 focus-within:border-indigo-400 transition">
              {/* Attach file */}
              <button
                onClick={() => fileRef.current?.click()}
                className="text-gray-400 hover:text-indigo-500 transition shrink-0 mb-0.5"
                title="Attach document"
              >
                <Paperclip size={18} />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.txt,.csv,.doc,.docx"
                className="hidden"
                onChange={onFileChange}
              />

              {/* Textarea */}
              <textarea
                ref={inputRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKey}
                placeholder={
                  lang === 'rw' ? 'Baza ikibazo...' :
                  lang === 'fr' ? 'Posez votre question...' :
                  lang === 'sw' ? 'Uliza swali...' :
                  lang === 'ar' ? 'اطرح سؤالاً...' :
                  'Ask anything about your fleet...'
                }
                rows={1}
                className="flex-1 bg-transparent resize-none text-sm text-gray-800 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-500 outline-none max-h-28 overflow-y-auto"
                style={{ lineHeight: '1.5' }}
                onInput={e => {
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
                }}
              />

              {/* Send */}
              <button
                onClick={() => sendMessage()}
                disabled={loading || (!input.trim() && !uploadFile)}
                className="text-indigo-500 hover:text-indigo-700 disabled:text-gray-300 dark:disabled:text-gray-600 transition shrink-0 mb-0.5"
                title="Send (Enter)"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </div>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1 text-center">
              Enter to send · Shift+Enter for newline · PDF/TXT/CSV supported
            </p>
          </div>
        </div>
      )}
    </>
  );
}
