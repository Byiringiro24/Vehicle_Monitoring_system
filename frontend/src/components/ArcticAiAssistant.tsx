'use client';

/**
 * ARTIC AI Assistant — floating chat widget.
 *
 * Features:
 * - Language auto-detected by backend from text typed
 * - Mode selector: Simple / Medium / High (stored in localStorage)
 * - Categorized file attachment picker (like ChatGPT)
 * - No technical messages (Ollama, API keys, engine names) shown to users
 * - Feedback system (👍 👎 ⚠️)
 * - Draggable: grab the header to move the panel anywhere on screen
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import {
  MessageCircle, X, Send, Paperclip, Bot, User, Loader2,
  CheckCircle, AlertCircle, Image, FileText,
  FileSpreadsheet, File, ChevronDown, GripHorizontal,
} from 'lucide-react';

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

type AiMode = 'simple' | 'medium' | 'high';

const MODE_LABELS: Record<AiMode, string> = {
  simple: 'Simple',
  medium: 'Medium',
  high:   'High',
};

const MODE_DESC: Record<AiMode, string> = {
  simple: 'Built-in fleet intelligence — fast and always available',
  medium: 'Enhanced reasoning with deeper analysis',
  high:   'Advanced AI with full business intelligence',
};

// File categories for the picker
interface FileCategory {
  label: string;
  icon: React.ReactNode;
  accept: string;
  description: string;
}

const FILE_CATEGORIES: FileCategory[] = [
  {
    label: 'Photos & Images',
    icon: <Image size={16} />,
    accept: 'image/*',
    description: 'JPG, PNG, GIF, WebP',
  },
  {
    label: 'PDF Documents',
    icon: <FileText size={16} />,
    accept: '.pdf',
    description: 'Contracts, reports, certificates',
  },
  {
    label: 'Word Documents',
    icon: <File size={16} />,
    accept: '.doc,.docx',
    description: 'Microsoft Word files',
  },
  {
    label: 'Excel Spreadsheets',
    icon: <FileSpreadsheet size={16} />,
    accept: '.xls,.xlsx',
    description: 'Spreadsheets and data tables',
  },
  {
    label: 'Data Files',
    icon: <FileText size={16} />,
    accept: '.csv,.json,.txt',
    description: 'CSV, JSON, text files',
  },
];

// Role-specific suggestions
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

const UNAVAILABLE_MSG = 'ARTIC AI is temporarily unavailable. Please try again in a moment.';

// ─── Component ───────────────────────────────────────────────────────────────

export default function ArcticAiAssistant() {
  const { user, activeRole } = useAuthStore();
  const role = (activeRole ?? (user as any)?.role ?? 'ADMIN') as string;

  const [open, setOpen]       = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput]     = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Mode selector
  const [mode, setMode] = useState<AiMode>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('artic_ai_mode') as AiMode) ?? 'simple';
    }
    return 'simple';
  });
  const [showModeMenu, setShowModeMenu] = useState(false);

  // File picker
  const [showFilePicker, setShowFilePicker] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileAccept, setFileAccept] = useState('*');

  const suggestions = ROLE_SUGGESTIONS[role] ?? DEFAULT_SUGGESTIONS;

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef  = useRef<HTMLTextAreaElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const filePickerRef = useRef<HTMLDivElement>(null);

  // ── Drag state ─────────────────────────────────────────────────────────────
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null); // null = use default bottom-right
  const dragRef  = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const onDragStart = useCallback((e: React.MouseEvent) => {
    if (!panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top };
    e.preventDefault();
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const newX = dragRef.current.origX + dx;
      const newY = dragRef.current.origY + dy;
      // Clamp to viewport
      const panel = panelRef.current;
      if (!panel) return;
      const maxX = window.innerWidth - panel.offsetWidth;
      const maxY = window.innerHeight - panel.offsetHeight;
      setPos({ x: Math.max(0, Math.min(newX, maxX)), y: Math.max(0, Math.min(newY, maxY)) });
    };
    const onUp = () => { dragRef.current = null; };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 120);
  }, [open]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setShowModeMenu(false);
      }
      if (filePickerRef.current && !filePickerRef.current.contains(e.target as Node)) {
        setShowFilePicker(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const setModeAndSave = (m: AiMode) => {
    setMode(m);
    localStorage.setItem('artic_ai_mode', m);
    setShowModeMenu(false);
  };

  const addMessage = useCallback((msg: Omit<Message, 'id' | 'timestamp'>) => {
    setMessages(prev => [...prev, { ...msg, id: uid(), timestamp: new Date() }]);
  }, []);

  const formatTime = (d: Date) =>
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // ── Send a message ─────────────────────────────────────────────────────────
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
          headers: { 'Content-Type': 'multipart/form-data', 'x-ai-mode': mode },
        });
        answer = data.summary || UNAVAILABLE_MSG;
      } else {
        const { data } = await apiClient.post('/ai/chat', { prompt }, {
          headers: { 'x-ai-mode': mode },
        });
        answer = data.answer || UNAVAILABLE_MSG;
        action = data.action;
        requiresConfirmation = !!data.requiresConfirmation;
      }

      addMessage({ role: 'assistant', content: answer, action, requiresConfirmation });
      if (requiresConfirmation && action) setPendingAction(action);
    } catch (err: any) {
      const serverMsg = err?.response?.data?.answer || err?.response?.data?.error;
      // Never pass through technical error messages containing "ollama", "api_key", etc.
      const isTechnical = serverMsg && (
        /ollama|anthropic|api.?key|llm|model.*not.*found/i.test(serverMsg)
      );
      const display = serverMsg && !isTechnical ? serverMsg : UNAVAILABLE_MSG;
      addMessage({ role: 'assistant', content: display, error: true });
    } finally {
      setLoading(false);
    }
  }, [input, uploadFile, loading, addMessage, mode]);

  // ── Submit feedback ────────────────────────────────────────────────────────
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

  // ── Confirm an AI action ───────────────────────────────────────────────────
  const executeAction = useCallback(async (action: PendingAction) => {
    setLoading(true);
    setPendingAction(null);
    try {
      const { data } = await apiClient.post('/ai/execute', { action });
      addMessage({
        role: 'assistant',
        content: data.success ? `✅ ${data.message}` : `❌ ${data.message || 'Action failed'}`,
      });
    } catch {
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

  const openFilePicker = (category: FileCategory) => {
    setFileAccept(category.accept);
    setShowFilePicker(false);
    // small delay to let accept attr update
    setTimeout(() => fileRef.current?.click(), 50);
  };

  // ─── Mode pill color ───────────────────────────────────────────────────────
  const modePillColor: Record<AiMode, string> = {
    simple: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
    medium: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    high:   'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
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
          ref={panelRef}
          className="fixed z-50 w-[380px] max-w-[calc(100vw-1.5rem)] bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden"
          style={pos
            ? { left: pos.x, top: pos.y, height: '560px' }
            : { bottom: '6rem', right: '1.5rem', height: '560px' }
          }
        >
          {/* ── Header ───────────────────────────────────────────────────── */}
          <div
            className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-indigo-600 to-purple-700 text-white shrink-0 cursor-grab active:cursor-grabbing select-none"
            onMouseDown={onDragStart}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                <Bot size={18} />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="font-semibold text-sm leading-none">ARTIC AI</p>
                  <GripHorizontal size={12} className="text-indigo-300 opacity-60" />
                </div>
                <p className="text-[10px] text-indigo-200 mt-0.5">Your fleet & business assistant</p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Mode selector */}
              <div className="relative" ref={modeMenuRef}>
                <button
                  onClick={() => setShowModeMenu(v => !v)}
                  className="flex items-center gap-1 text-[11px] font-medium bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-full transition"
                  title="AI Mode"
                >
                  {MODE_LABELS[mode]}
                  <ChevronDown size={11} />
                </button>
                {showModeMenu && (
                  <div className="absolute right-0 top-full mt-1.5 w-64 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-600 overflow-hidden z-10">
                    <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-700">
                      <p className="text-xs font-semibold text-gray-600 dark:text-gray-400">AI Mode</p>
                    </div>
                    {(Object.keys(MODE_LABELS) as AiMode[]).map(m => (
                      <button
                        key={m}
                        onClick={() => setModeAndSave(m)}
                        className={[
                          'w-full text-left px-3 py-2.5 flex items-start gap-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition',
                          mode === m ? 'bg-indigo-50 dark:bg-indigo-900/20' : '',
                        ].join(' ')}
                      >
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full mt-0.5 ${modePillColor[m]}`}>
                          {MODE_LABELS[m]}
                        </span>
                        <div>
                          <p className="text-xs font-medium text-gray-700 dark:text-gray-300">{MODE_LABELS[m]} Mode</p>
                          <p className="text-[10px] text-gray-500 dark:text-gray-500 leading-snug">{MODE_DESC[m]}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button onClick={() => setOpen(false)} className="hover:bg-white/20 rounded-full p-1.5 transition ml-1">
                <X size={16} />
              </button>
            </div>
          </div>

          {/* ── Messages area ────────────────────────────────────────────── */}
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

                  {/* Feedback buttons */}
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
                  <span className="text-xs text-gray-500 dark:text-gray-400">ARTIC AI is thinking…</span>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* ── File preview bar ──────────────────────────────────────────── */}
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

          {/* ── Input area ────────────────────────────────────────────────── */}
          <div className="px-3 py-3 border-t border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-900 shrink-0">
            <div className="flex items-end gap-2 bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 border border-gray-200 dark:border-gray-600 focus-within:border-indigo-400 transition relative">

              {/* File attachment button with picker */}
              <div className="relative shrink-0 mb-0.5" ref={filePickerRef}>
                <button
                  onClick={() => setShowFilePicker(v => !v)}
                  className="text-gray-400 hover:text-indigo-500 transition"
                  title="Attach file"
                >
                  <Paperclip size={18} />
                </button>

                {showFilePicker && (
                  <div className="absolute bottom-full left-0 mb-2 w-56 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-600 overflow-hidden z-20">
                    <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-700">
                      <p className="text-[11px] font-semibold text-gray-600 dark:text-gray-400">Attach a file</p>
                    </div>
                    {FILE_CATEGORIES.map(cat => (
                      <button
                        key={cat.label}
                        onClick={() => openFilePicker(cat)}
                        className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700 transition text-left"
                      >
                        <span className="text-indigo-500 shrink-0">{cat.icon}</span>
                        <div>
                          <p className="text-xs font-medium text-gray-700 dark:text-gray-300">{cat.label}</p>
                          <p className="text-[10px] text-gray-400 dark:text-gray-500">{cat.description}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Hidden file input — accept updated dynamically */}
              <input ref={fileRef} type="file" accept={fileAccept} className="hidden" onChange={onFileChange} />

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
              Enter to send · Shift+Enter for newline
            </p>
          </div>
        </div>
      )}
    </>
  );
}
