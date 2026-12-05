'use client';
/**
 * ARTIC VMS — Application / Feature Launcher
 * A grid of module cards. Only shows modules the active role can access.
 * Grouped by logical category. Opened from TopBar via grid icon.
 */
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { getNavItems, type AppRole } from '@/lib/roles';
import { NAV_SECTIONS, HREF_SECTION } from '@/lib/navigation';
import { cn } from '@/lib/utils';

interface AppLauncherProps {
  open: boolean;
  onClose: () => void;
}

// Module color themes per section
const SECTION_THEME: Record<string, { bg: string; text: string; border: string; iconBg: string }> = {
  platform:   { bg: 'bg-red-50 dark:bg-red-950/30',    text: 'text-red-700 dark:text-red-300',    border: 'border-red-100 dark:border-red-800/40',    iconBg: 'bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400' },
  portal:     { bg: 'bg-green-50 dark:bg-green-950/30', text: 'text-green-700 dark:text-green-300', border: 'border-green-100 dark:border-green-800/40', iconBg: 'bg-green-100 dark:bg-green-900/50 text-green-600 dark:text-green-400' },
  overview:   { bg: 'bg-blue-50 dark:bg-blue-950/30',   text: 'text-blue-700 dark:text-blue-300',   border: 'border-blue-100 dark:border-blue-800/40',   iconBg: 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400' },
  fleet:      { bg: 'bg-blue-50 dark:bg-blue-950/30',   text: 'text-blue-700 dark:text-blue-300',   border: 'border-blue-100 dark:border-blue-800/40',   iconBg: 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400' },
  moto:       { bg: 'bg-indigo-50 dark:bg-indigo-950/30',text: 'text-indigo-700 dark:text-indigo-300',border: 'border-indigo-100 dark:border-indigo-800/40',iconBg:'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-400' },
  finance:    { bg: 'bg-emerald-50 dark:bg-emerald-950/30',text:'text-emerald-700 dark:text-emerald-300',border:'border-emerald-100 dark:border-emerald-800/40',iconBg:'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400' },
  business:   { bg: 'bg-teal-50 dark:bg-teal-950/30',   text: 'text-teal-700 dark:text-teal-300',   border: 'border-teal-100 dark:border-teal-800/40',   iconBg: 'bg-teal-100 dark:bg-teal-900/50 text-teal-600 dark:text-teal-400' },
  hr:         { bg: 'bg-violet-50 dark:bg-violet-950/30',text:'text-violet-700 dark:text-violet-300',border:'border-violet-100 dark:border-violet-800/40', iconBg:'bg-violet-100 dark:bg-violet-900/50 text-violet-600 dark:text-violet-400' },
  compliance: { bg: 'bg-amber-50 dark:bg-amber-950/30', text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-100 dark:border-amber-800/40', iconBg: 'bg-amber-100 dark:bg-amber-900/50 text-amber-600 dark:text-amber-400' },
  analytics:  { bg: 'bg-purple-50 dark:bg-purple-950/30',text:'text-purple-700 dark:text-purple-300',border:'border-purple-100 dark:border-purple-800/40', iconBg:'bg-purple-100 dark:bg-purple-900/50 text-purple-600 dark:text-purple-400' },
  admin:      { bg: 'bg-slate-50 dark:bg-slate-800/60', text: 'text-slate-700 dark:text-slate-300', border: 'border-slate-200 dark:border-slate-700',    iconBg: 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400' },
  support:    { bg: 'bg-sky-50 dark:bg-sky-950/30',     text: 'text-sky-700 dark:text-sky-300',     border: 'border-sky-100 dark:border-sky-800/40',     iconBg: 'bg-sky-100 dark:bg-sky-900/50 text-sky-600 dark:text-sky-400' },
};

// Lucide icons as SVG paths (using inline emoji-free display)
const MODULE_ICONS: Record<string, string> = {
  LayoutDashboard: '📊', Truck: '🚛', Bike: '🛵', DollarSign: '💰',
  ShoppingBag: '🛍️', UsersRound: '👥', ShieldCheck: '🛡️', BarChart3: '📈',
  Settings: '⚙️', Headphones: '🎧', User: '👤', Globe: '🌐',
  Map: '🗺️', Bell: '🔔', Wrench: '🔧', Navigation: '🧭',
  FileText: '📄', UserCheck: '🪪', CalendarDays: '📅', Tag: '🏷️',
  Eye: '👁️', FolderOpen: '📁', Hammer: '🔨', Activity: '📡',
  Users: '👤', Building2: '🏢', CreditCard: '💳', AlertTriangle: '⚠️',
  MapPin: '📍', Car: '🚗', Layers: '📚', CheckSquare: '✅',
};

export function AppLauncher({ open, onClose }: AppLauncherProps) {
  const router = useRouter();
  const { user, activeRole } = useAuthStore();
  const role = ((activeRole ?? user?.role ?? 'VIEWER')) as AppRole;

  const roleItems = getNavItems(role);

  // Group items by section, deduplicated
  const groups: { section: typeof NAV_SECTIONS[number]; items: typeof roleItems }[] = [];
  for (const section of NAV_SECTIONS) {
    const seen = new Set<string>();
    const items = roleItems.filter(item => {
      const basePath = item.href.split('?')[0];
      const sid = HREF_SECTION[item.href] ?? HREF_SECTION[basePath];
      if (sid !== section.id) return false;
      if (seen.has(item.href)) return false;
      seen.add(item.href);
      return true;
    });
    if (items.length > 0) groups.push({ section, items });
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center pt-[7vh] px-4 pb-10"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" aria-hidden />

      {/* Panel */}
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl shadow-[0_32px_80px_rgba(0,0,0,0.25)] border border-slate-200 dark:border-slate-700 overflow-hidden max-h-[85vh] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-700 shrink-0">
          <div>
            <p className="font-semibold text-slate-800 dark:text-white text-sm">Applications</p>
            <p className="text-xs text-slate-400 mt-0.5">Your authorised modules · {role.replace(/_/g,' ')}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* Module groups */}
        <div className="overflow-y-auto px-5 py-4 space-y-5 flex-1">
          {groups.map(({ section, items }) => {
            const theme = SECTION_THEME[section.id] ?? SECTION_THEME.admin;
            return (
              <div key={section.id}>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 mb-2">{section.label}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {items.map(item => (
                    <button
                      key={item.href + item.label}
                      onClick={() => { router.push(item.href); onClose(); }}
                      className={cn(
                        'flex flex-col items-center gap-2 p-3 rounded-xl border text-center transition-all duration-150 hover:scale-[1.02] hover:shadow-md',
                        theme.bg, theme.border, 'hover:border-opacity-60'
                      )}
                    >
                      <span className={cn('w-9 h-9 rounded-xl flex items-center justify-center text-lg', theme.iconBg)}>
                        {MODULE_ICONS[item.icon] ?? '📄'}
                      </span>
                      <span className={cn('text-[11px] font-semibold leading-tight', theme.text)}>
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
