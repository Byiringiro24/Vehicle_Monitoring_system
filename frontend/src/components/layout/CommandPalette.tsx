'use client';
/**
 * ARTIC VMS — Global Command Palette
 * Opens with Ctrl+K / Cmd+K or by clicking the search icon in the TopBar.
 * Searches nav items (filtered to active role) + common actions.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X, ChevronRight, ArrowUp, ArrowDown, CornerDownLeft } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { getNavItems, type AppRole } from '@/lib/roles';
import { NAV_SECTIONS, HREF_SECTION } from '@/lib/navigation';
import { cn } from '@/lib/utils';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface SearchResult {
  label: string;
  href: string;
  section: string;
  icon?: string;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const { user, activeRole } = useAuthStore();
  const role = ((activeRole ?? user?.role ?? 'VIEWER')) as AppRole;

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Build searchable items from role nav
  const roleItems = getNavItems(role);
  const allResults: SearchResult[] = roleItems.map(item => {
    const basePath = item.href.split('?')[0];
    const sectionId = HREF_SECTION[item.href] ?? HREF_SECTION[basePath] ?? 'other';
    const section = NAV_SECTIONS.find(s => s.id === sectionId)?.label ?? sectionId;
    return { label: item.label, href: item.href, section, icon: item.icon };
  });

  // Deduplicate by href+label
  const unique = allResults.filter((r, i, arr) =>
    arr.findIndex(x => x.href === r.href && x.label === r.label) === i
  );

  const filtered = query.trim()
    ? unique.filter(r =>
        r.label.toLowerCase().includes(query.toLowerCase()) ||
        r.section.toLowerCase().includes(query.toLowerCase()) ||
        r.href.toLowerCase().includes(query.toLowerCase())
      )
    : unique.slice(0, 8); // show first 8 when no query

  useEffect(() => {
    setSelected(0);
  }, [query, open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  const navigate = useCallback((href: string) => {
    router.push(href);
    onClose();
    setQuery('');
  }, [router, onClose]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!open) return;
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(s => Math.min(s + 1, filtered.length - 1)); }
      if (e.key === 'ArrowUp')   { e.preventDefault(); setSelected(s => Math.max(s - 1, 0)); }
      if (e.key === 'Enter' && filtered[selected]) { navigate(filtered[selected].href); }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, filtered, selected, navigate, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[8vh] px-4"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" aria-hidden />

      {/* Panel */}
      <div className="relative w-full max-w-[560px] bg-white dark:bg-slate-900 rounded-2xl shadow-[0_32px_80px_rgba(0,0,0,0.3)] border border-slate-200 dark:border-slate-700 overflow-hidden">

        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-slate-700/80">
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search pages, features…"
            className="flex-1 bg-transparent text-sm text-slate-800 dark:text-slate-200 placeholder-slate-400 outline-none"
          />
          {query && (
            <button onClick={() => setQuery('')} className="p-1 text-slate-400 hover:text-slate-600 rounded">
              <X size={14} />
            </button>
          )}
          <kbd className="hidden sm:flex items-center gap-1 text-[10px] text-slate-400 font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-72 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No pages found for "{query}"
            </div>
          ) : (
            <ul className="py-2">
              {filtered.map((r, i) => (
                <li key={r.href + r.label}>
                  <button
                    onMouseEnter={() => setSelected(i)}
                    onClick={() => navigate(r.href)}
                    className={cn(
                      'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors',
                      selected === i ? 'bg-brand-50 dark:bg-brand-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                    )}
                  >
                    <div className="flex-1 min-w-0">
                      <p className={cn(
                        'text-sm font-medium truncate',
                        selected === i ? 'text-brand-700 dark:text-brand-300' : 'text-slate-700 dark:text-slate-200'
                      )}>
                        {r.label}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{r.section}</p>
                    </div>
                    <ChevronRight size={14} className={cn('shrink-0', selected === i ? 'text-brand-400' : 'text-slate-300')} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer hint */}
        <div className="flex items-center gap-4 px-4 py-2.5 border-t border-slate-100 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/60">
          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <kbd className="bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded px-1 py-0.5 font-mono text-[10px]"><ArrowUp size={9} /></kbd>
            <kbd className="bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded px-1 py-0.5 font-mono text-[10px]"><ArrowDown size={9} /></kbd>
            navigate
          </div>
          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <kbd className="bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded px-1 py-0.5 font-mono text-[10px]"><CornerDownLeft size={9} /></kbd>
            open
          </div>
          <div className="flex items-center gap-1 text-[10px] text-slate-400 ml-auto">
            {filtered.length} result{filtered.length !== 1 ? 's' : ''}
          </div>
        </div>
      </div>
    </div>
  );
}
