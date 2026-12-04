'use client';

/**
 * ARTIC AI Assistant — floating chat widget.
 *
 * - Language auto-detected by backend from the text typed (no picker needed)
 * - No offline/online indicator visible to users — just "ARTIC AI"
 * - On backend error: shows a neutral "technical issue" message, not Ollama details
 * - Supports file attachment for document review
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { MessageCircle, X, Send, Paperclip, Bot, User, Loader2, CheckCircle, AlertCircle } from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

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
  fleetId?: string;
  fleetManagerId?: string;
  summary?: string;
  [key: string]: unknown;
}

// Role-specific suggestions — shown when user opens the AI widget
const ROLE_SUGGESTIONS: Record<string, string[]> = {
  ADMIN:              ['How many vehicles are active?', 'Show finance summary', 'Which drivers have debt?'],
  FLEET_MANAGER:      ['Show my fleet vehicles', 'Vehicles in maintenance?', 'Which drivers have debt?'],
  FINANCE_MANAGER:    ['Finance summary', 'How much fuel this month?', 'Outstanding payments?'],
  HR_MANAGER:         ['How many drivers?', 'Driver license expiry soon?', 'Staff attendance?'],
  MECHANIC:           ['Vehicles in maintenance?', 'Which vehicles need service?', 'Workshop jobs?'],
  COMPLIANCE_OFFICER: ['Expiring documents?', 'Active alerts?', 'Compliance status?'],
  RENTAL_MANAGER:     ['Available vehicles?', 'Show agreements', 'Customer bookings?'],
  SALES_AGENT:        ['Available vehicles?', 'Show customers', 'Pending quotations?'],
  AUDITOR:            ['Show vehicle records', 'Who approved this?', 'Recent audit log?'],
  DRIVER:             ['My assigned vehicle?', 'My payment status?', 'My contract?'],
  VIEWER:             ['My vehicles?', 'My bookings?', 'My agreements?'],
  SUPER_ADMIN:        ['How many organisations?', 'Platform status?', 'Active plans?'],
};
const DEFAULT_SUGGESTIONS = [
  'How many vehicles are active?',
  'Imodoka zingahe zirakora?',
  'Which drivers have debts?',
];

function uid() { return Math.random().toString(36).slice(2, 10); }

// Generic "AI unavailable" message — no technical details
const UNAVAILABLE_MSG =
  'ARTIC AI is temporarily unavailable. Please try again in a moment.';

// ─── Component ───────────────────────────────────────────────────────────────

export default function ArcticAiAssistant() {
  const { user, activeRole } = useAuthStore();
  const role = (activeRole ?? (user as any)?.role ?? 'ADMIN') as string;

  const [open, setOpen]       = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput]     = useState('');
  const [loading, setLoading] = useState(false);
  const [engine, setEngine]   = useState<string>('built-in');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Role-specific suggestions (recalculated when role changes)
  const suggestions = ROLE_SUGGESTIONS[role] ?? DEFAULT_SUGGESTIONS;

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef  = useRef<HTMLTextAreaElement>(null);
  const fileRef   = useRef<HTMLInputElement>(null);

  // ── Scroll to latest message ──────────────────────────────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // ── Fetch engine type once on mount ───────────────────────────────────────
  useEffect(() => {
    apiClient.get('/ai/status')
      .then(r => { if (r.data?.engine) setEngine(r.data.engine); })
      .catch(() => setEngine('built-in'));
  }, []);

  // ── Focus input when panel opens ──────────────────────────────────────────
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 120);
  }, [open]);

  const addMessage = useCallback((msg: Omit<Message, 'id' | 'timestamp'>) => {
    setMessages(prev => [...prev, { ...msg, id: uid(), timestamp: new Date() }]);
  }, []);

  const formatTime = (d: Date) =>
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // ── Send a message — backend auto-detects language ────────────────────────
  const sendMessage = useCallback(async (text?: string) => {
    const prompt = (text ?? input).trim();
    if (!prompt && !uploadFile) return;
    if (loading) return;

    setLoading(true);
    setInput('');
    setPendingAction(null);

    if (prompt) addMessage({ role: 'user', content: prompt });

    try {
      let answer = '';
      let action: PendingAction | undefined;
      let requiresConfirmation = false;

      if (uploadFile) {
        const form = new FormData();
        form.append('file', uploadFile);
        if (prompt) form.append('prompt', prompt);
        addMessage({ role: 'user', content: `📎 ${uploadFile.name}` });
        setUploadFile(null);
        const { data } = await apiClient.post('/ai/document/review', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        answer = data.summary || UNAVAILABLE_MSG;
      } else {
        const { data } = await apiClient.post('/ai/chat', { prompt });
        answer = data.answer || UNAVAILABLE_MSG;
        action = data.action;
        requiresConfirmation = !!data.requiresConfirmation;
      }

      addMessage({ role: 'assistant', content: answer, action, requiresConfirmation });
      if (requiresConfirmation && action) setPendingAction(action);
    } catch (err: any) {
      // Never show Ollama/technical details to the user
      const status = err?.response?.status;
      const serverMsg = err?.response?.data?.answer || err?.response?.data?.error;
      // If the server returned a real answer (e.g. "Ollama not running" in user language), show it
      // Otherwise show the neutral fallback
      const display = serverMsg && !serverMsg.toLowerCase().includes('ollama')
        ? serverMsg
        : UNAVAILABLE_MSG;
      addMessage({ role: 'assistant', content: display, error: status !== 503 });
    } finally {
      setLoading(false);
    }
  }, [input, uploadFile, loading, addMessage]);

  // ── Submit feedback on AI response ───────────────────────────────────────
  const submitFeedback = useCallback(async (msg: Message, rating: 'helpful' | 'unhelpful' | 'incorrect') => {
    const msgIndex = messages.indexOf(msg);
    const userMsg  = messages.slice(0, msgIndex).reverse().find(m => m.role === 'user');
    try {
      await apiClient.post('/ai/feedback', {
        question: userMsg?.content ?? '',
        answer:   msg.content.slice(0, 1000),
        rating,
      });
    } catch {}
  }, [messages]);

  // ── Confirm an AI action ──────────────────────────────────────────────────
  const executeAction = useCallback(async (action: PendingAction) => {
    setLoading(true);
    setPendingAction(null);
    try {
      const { data } = await apiClient.post('/ai/execute', { action });
      addMessage({
        role: 'assistant',
        content: data.success ? `✅ ${data.message}` : `❌ ${data.message || 'Action failed'}`,
      });
    } catch (err: any) {
      addMessage({ role: 'assistant', content: UNAVAILABLE_MSG, error: false });
    } finally {
      setLoading(false);
    }
  }, [addMessage]);

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setUploadFile(f);
    e.target.value = '';
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <>
      {/* ── Floating action button ─────────────────────────────────────────── */}
      <button
        onClick={() => setOpen(o => !o)}
        aria-label="Open ARTIC AI"
        className={[
          'fixed bottom-6 right-6 z-50 w-14 h-14 rounded-full shadow-2xl',
          'flex items-center justify-center transition-all duration-300',
          'bg-gradient-to-br from-indigo-600 to-purple-700 text-white',
          'hover:scale-110 hover:shadow-indigo-500/40',
        ].join(' ')}
      >
        {open ? <X size={24} /> : <MessageCircle size={24} />}
      </button>

      {/* ── Chat panel ─────────────────────────────────────────────────────── */}
      {open && (
        <div
          className="fixed bottom-24 right-6 z-50 w-[380px] max-w-[calc(100vw-1.5rem)] bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden"
          style={{ height: '540px' }}
        >
          {/* Header — just the name, no status indicator */}
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-indigo-600 to-purple-700 text-white shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                <Bot size={18} />
              </div>
              <div>
                <p className="font-semibold text-sm leading-none">ARTIC AI</p>
                <p className="text-[10px] text-indigo-200 mt-0.5">
                  {engine === 'ollama'
                    ? `● Ollama (${typeof window !== 'undefined' ? (process?.env?.NEXT_PUBLIC_OLLAMA_MODEL ?? 'llama3.2:3b') : 'llama3.2:3b'})`
                    : engine === 'anthropic'
                      ? '● Claude (cloud)'
                      : '● Built-in engine'}
                </p>
              </div>
            </div>
            <button onClick={() => setOpen(false)} className="hover:bg-white/20 rounded-full p-1.5 transition">
              <X size={16} />
            </button>
          </div>

          {/* Messages area */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">

            {/* Welcome / empty state */}
            {messages.length === 0 && (
              <div className="space-y-3 py-2">
                <div className="text-center space-y-1">
                  <Bot size={36} className="mx-auto text-indigo-500 mb-1" />
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">Hello! I'm ARTIC AI</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed max-w-[260px] mx-auto">
                    Ask me anything about your fleet. I answer in the same language you write in.
                  </p>
                </div>
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] text-gray-400 uppercase tracking-wide font-medium">Try asking:</p>
                  {suggestions.map(s => (
                    <button
                      key={s}
                      onClick={() => sendMessage(s)}
                      disabled={loading}
                      className="w-full text-left text-xs px-3 py-2 rounded-xl bg-indigo-50 dark:bg-gray-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-gray-700 transition disabled:opacity-50 leading-snug"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Chat bubbles */}
            {messages.map(msg => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={[
                  'max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                  msg.role === 'user'
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : msg.error
                      ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-800 dark:text-orange-300 rounded-bl-sm border border-orange-200 dark:border-orange-800'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-sm',
                ].join(' ')}>
                  <div className="flex items-start gap-1.5">
                    {msg.role === 'assistant' && (
                      msg.error
                        ? <AlertCircle size={13} className="mt-0.5 shrink-0 text-orange-500" />
                        : <Bot size={13} className="mt-0.5 shrink-0 text-indigo-500" />
                    )}
                    {msg.role === 'user' && <User size={13} className="mt-0.5 shrink-0 text-indigo-200" />}
                    <span className="whitespace-pre-wrap">{msg.content}</span>
                  </div>

                  {/* Action confirmation buttons */}
                  {msg.requiresConfirmation && msg.action && pendingAction?.type === msg.action.type && (
                    <div className="flex gap-2 mt-2.5">
                      <button
                        onClick={() => executeAction(msg.action!)}
                        disabled={loading}
                        className="flex items-center gap-1 text-xs bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white px-3 py-1.5 rounded-lg transition"
                      >
                        <CheckCircle size={12} /> Confirm
                      </button>
                      <button
                        onClick={() => { setPendingAction(null); addMessage({ role: 'system', content: 'Action cancelled.' }); }}
                        disabled={loading}
                        className="flex items-center gap-1 text-xs bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 disabled:opacity-50 text-gray-700 dark:text-gray-300 px-3 py-1.5 rounded-lg transition"
                      >
                        <X size={12} /> Cancel
                      </button>
                    </div>
                  )}

                  <p className={`text-[10px] mt-1 ${msg.role === 'user' ? 'text-indigo-200' : 'text-gray-400'}`}>
                    {formatTime(msg.timestamp)}
                  </p>

                  {/* Feedback buttons — only on assistant messages */}
                  {msg.role === 'assistant' && !msg.error && (
                    <div className="flex gap-1 mt-1">
                      <button onClick={() => submitFeedback(msg, 'helpful')}
                        title="Helpful"
                        className="text-[10px] text-gray-400 hover:text-green-500 transition px-1 py-0.5 rounded">👍</button>
                      <button onClick={() => submitFeedback(msg, 'unhelpful')}
                        title="Not helpful"
                        className="text-[10px] text-gray-400 hover:text-orange-500 transition px-1 py-0.5 rounded">👎</button>
                      <button onClick={() => submitFeedback(msg, 'incorrect')}
                        title="Incorrect"
                        className="text-[10px] text-gray-400 hover:text-red-500 transition px-1 py-0.5 rounded">⚠️</button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* Typing indicator */}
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
            <div className="px-4 py-2 bg-indigo-50 dark:bg-indigo-900/20 border-t border-indigo-100 dark:border-indigo-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-xs text-indigo-700 dark:text-indigo-300 truncate">
                <Paperclip size={12} />
                <span className="truncate">{uploadFile.name}</span>
                <span className="text-indigo-400">({(uploadFile.size / 1024).toFixed(0)} KB)</span>
              </div>
              <button onClick={() => setUploadFile(null)} className="text-indigo-400 hover:text-indigo-600 transition shrink-0">
                <X size={14} />
              </button>
            </div>
          )}

          {/* Input area */}
          <div className="px-3 py-3 border-t border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-900 shrink-0">
            <div className="flex items-end gap-2 bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 border border-gray-200 dark:border-gray-600 focus-within:border-indigo-400 transition">
              <button
                onClick={() => fileRef.current?.click()}
                className="text-gray-400 hover:text-indigo-500 transition shrink-0 mb-0.5"
                title="Attach document"
              >
                <Paperclip size={18} />
              </button>
              <input ref={fileRef} type="file" accept=".pdf,.txt,.csv,.doc,.docx" className="hidden" onChange={onFileChange} />

              <textarea
                ref={inputRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKey}
                placeholder="Type in any language…"
                rows={1}
                className="flex-1 bg-transparent resize-none text-sm text-gray-800 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-500 outline-none max-h-24 overflow-y-auto"
                style={{ lineHeight: '1.5' }}
                onInput={e => {
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
                }}
              />

              <button
                onClick={() => sendMessage()}
                disabled={loading || (!input.trim() && !uploadFile)}
                className="text-indigo-500 hover:text-indigo-700 disabled:text-gray-300 dark:disabled:text-gray-600 transition shrink-0 mb-0.5"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </div>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1 text-center">
              Enter to send · Shift+Enter for newline · Attach PDF/TXT/CSV
            </p>
          </div>
        </div>
      )}
    </>
  );
}
