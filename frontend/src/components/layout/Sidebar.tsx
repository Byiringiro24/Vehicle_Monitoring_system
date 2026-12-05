'use client';
/**
 * ARTIC VMS Sidebar — Professional collapsible navigation
 *
 * Features:
 * - Expanded (256px) or compact (64px icon-only) mode — toggle saved to localStorage
 * - 10 logical sections per spec (Fleet Operations, Financial, HR, etc.)
 * - Each section collapsible/expandable
 * - Active route highlighted
 * - Tooltips in compact mode
 * - Role-based: shows ONLY items the active role can access
 * - Instant update when user switches roles via TopBar
 * - Responsive: mobile uses overlay drawer, desktop uses persistent sidebar
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { getNavItems, type AppRole } from '@/lib/roles';
import { NAV_SECTIONS, HREF_SECTION, getVisibleSections } from '@/lib/navigation';
import { WorkspaceSwitcher } from '@/components/layout/WorkspaceSwitcher';
import {
  Truck, X, Settings, ChevronRight, ChevronDown,
  Globe, LayoutDashboard, DollarSign, ShoppingBag,
  UsersRound, ShieldCheck, BarChart3, Headphones, User,
  Bike, PanelLeftClose, PanelLeftOpen,
  // Nav icons
  Bell, Map, Users, FileText, Navigation, Hammer, Wrench,
  Activity, MapPin, UserCheck, DollarSign as Dollar2, CalendarDays,
  Tag, Eye, FolderOpen, Car, Layers, Building2, CreditCard,
  AlertTriangle, Users2, Settings2, CheckSquare,
} from 'lucide-react';

// Icon registry — maps string icon name → component
const ICONS: Record<string, React.ElementType> = {
  Globe, LayoutDashboard, Truck, Bell, Map, Users, Settings, FileText,
  Navigation, Hammer, Wrench, Activity, MapPin, UserCheck, DollarSign,
  CalendarDays, Tag, Eye, FolderOpen, Car, Layers, Building2, CreditCard,
  AlertTriangle, Users2, UsersRound, ShieldCheck, BarChart3, Headphones,
  User, Bike, ShoppingBag, Settings2, CheckSquare,
};

// Section icon map
const SECTION_ICONS: Record<string, React.ElementType> = {
  platform:   Globe,
  portal:     User,
  overview:   LayoutDashboard,
  fleet:      Truck,
  moto:       Bike,
  finance:    DollarSign,
  business:   ShoppingBag,
  hr:         UsersRound,
  compliance: ShieldCheck,
  analytics:  BarChart3,
  admin:      Settings,
  support:    Headphones,
};

interface SidebarProps {
  onClose?: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({ onClose, collapsed, onToggleCollapse }: SidebarProps) {
  const pathname = usePathname();
  const { user, activeRole } = useAuthStore();

  // Always use activeRole — updates immediately when user switches roles
  const role = ((activeRole ?? user?.role ?? 'VIEWER')) as AppRole;

  // Nav items filtered to this role
  const roleItems = getNavItems(role);
  const visibleSectionIds = getVisibleSections(roleItems);

  // Which sections are open
  const [openSections, setOpenSections] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set(['overview', 'fleet', 'moto', 'finance', 'platform', 'portal']);
    try {
      const stored = localStorage.getItem('sidebar-sections');
      if (stored) return new Set<string>(JSON.parse(stored));
    } catch {}
    return new Set(['overview', 'fleet', 'moto', 'finance', 'platform', 'portal',
                    'business', 'hr', 'compliance', 'analytics', 'admin']);
  });

  // Auto-open the section of the current page
  useEffect(() => {
    const basePathname = pathname.split('?')[0];
    const sectionId = HREF_SECTION[basePathname] ?? HREF_SECTION[pathname];
    if (sectionId && !openSections.has(sectionId)) {
      setOpenSections(prev => {
        const next = new Set([...Array.from(prev), sectionId]);
        if (typeof window !== 'undefined') localStorage.setItem('sidebar-sections', JSON.stringify(Array.from(next)));
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const toggleSection = useCallback((id: string) => {
    setOpenSections(prev => {
      const next = new Set(Array.from(prev));
      next.has(id) ? next.delete(id) : next.add(id);
      if (typeof window !== 'undefined') localStorage.setItem('sidebar-sections', JSON.stringify(Array.from(next)));
      return next;
    });
  }, []);

  function isActive(href: string) {
    if (href.includes('?')) {
      const base = href.split('?')[0];
      return pathname === base || pathname.startsWith(base + '/');
    }
    if (href === '/dashboard' || href === '/owner' || href === '/rider') return pathname === href;
    return pathname === href || pathname.startsWith(href + '/');
  }

  return (
    <aside
      className={cn(
        'flex flex-col h-full transition-all duration-300 ease-in-out shrink-0',
        'bg-gradient-to-b from-[#0b1220] via-[#0f1a30] to-[#101b35]',
        'shadow-[4px_0_24px_rgba(0,0,0,0.3)]',
        collapsed ? 'w-16' : 'w-64'
      )}
    >
      {/* ── Logo + collapse toggle ────────────────────────────────────── */}
      <div className={cn(
        'h-16 flex items-center border-b border-white/8 shrink-0 px-3 gap-2',
        collapsed ? 'justify-center' : 'justify-between'
      )}>
        {!collapsed && (
          <Link href="/" className="flex items-center gap-2.5 min-w-0 group" title="ARTIC VMS">
            <div className="bg-gradient-to-br from-brand-500 to-cyan-400 p-2 rounded-xl shadow-lg shrink-0">
              <Truck size={17} className="text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-black text-sm text-white leading-tight tracking-[0.1em] uppercase truncate">ARTIC VMS</p>
              <p className="text-[10px] text-sky-300/70 leading-tight">Fleet Management</p>
            </div>
          </Link>
        )}
        {collapsed && (
          <Link href="/" title="ARTIC VMS">
            <div className="bg-gradient-to-br from-brand-500 to-cyan-400 p-2 rounded-xl shadow-lg">
              <Truck size={17} className="text-white" />
            </div>
          </Link>
        )}

        <div className="flex items-center gap-1">
          {onClose && (
            <button onClick={onClose} className="lg:hidden p-1.5 text-sky-200/60 hover:text-white rounded-lg hover:bg-white/10 transition" aria-label="Close sidebar">
              <X size={16} />
            </button>
          )}
          <button
            onClick={onToggleCollapse}
            className="hidden lg:flex p-1.5 text-sky-200/50 hover:text-white rounded-lg hover:bg-white/10 transition"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
      </div>

      {/* ── Role badge ──────────────────────────────────────────────────── */}
      {!collapsed && (
        <div className="px-3 pt-2.5 pb-1 shrink-0">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/8">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0 animate-pulse" />
            <p className="text-[11px] font-semibold text-sky-200 flex-1 truncate">{role.replace(/_/g, ' ')}</p>
          </div>
        </div>
      )}
      {collapsed && (
        <div className="flex justify-center pt-2 pb-1 shrink-0">
          <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" title={role.replace(/_/g, ' ')} />
        </div>
      )}

      {/* ── Navigation sections ──────────────────────────────────────────── */}
      <nav className="flex-1 overflow-y-auto py-1 space-y-0 px-2 overflow-x-hidden">
        {NAV_SECTIONS.map(section => {
          if (!visibleSectionIds.has(section.id)) return null;

          // Items for this section, filtered to active role, deduplicated
          const seen = new Set<string>();
          const sectionItems = roleItems.filter(item => {
            const href = item.href.split('?')[0];
            const sid = HREF_SECTION[item.href] ?? HREF_SECTION[href];
            if (sid !== section.id) return false;
            if (seen.has(item.href)) return false;
            seen.add(item.href);
            return true;
          });

          if (!sectionItems.length) return null;

          const SectionIcon = SECTION_ICONS[section.id] ?? Globe;
          const isOpen = !collapsed && openSections.has(section.id);
          const hasActiveItem = sectionItems.some(item => isActive(item.href));

          if (collapsed) {
            // Compact mode: show section icon + item icons as tooltips
            return (
              <div key={section.id} className="mb-1">
                {sectionItems.map(item => {
                  const Icon = ICONS[item.icon] ?? FileText;
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href + item.label}
                      href={item.href}
                      onClick={onClose}
                      title={item.label}
                      className={cn(
                        'flex items-center justify-center w-10 h-10 mx-auto rounded-xl transition-all duration-150',
                        active
                          ? 'bg-brand-600 text-white shadow-[0_4px_12px_rgba(37,99,235,0.4)]'
                          : 'text-slate-400 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <Icon size={18} />
                    </Link>
                  );
                })}
              </div>
            );
          }

          // Expanded mode: section header + items
          return (
            <div key={section.id} className="mb-0.5">
              <button
                onClick={() => toggleSection(section.id)}
                className={cn(
                  'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-[0.12em] transition-all duration-150 group',
                  hasActiveItem
                    ? 'text-cyan-300'
                    : 'text-slate-500 hover:text-slate-300'
                )}
              >
                <SectionIcon size={12} className={cn('shrink-0', hasActiveItem ? 'text-cyan-400' : 'text-slate-600 group-hover:text-slate-400')} />
                <span className="flex-1 text-left truncate">{section.label}</span>
                <ChevronDown
                  size={11}
                  className={cn('shrink-0 transition-transform duration-200 opacity-50', isOpen ? 'rotate-0' : '-rotate-90')}
                />
              </button>

              {isOpen && (
                <div className="ml-1 mt-0.5 mb-1 space-y-0.5">
                  {sectionItems.map(item => {
                    const Icon = ICONS[item.icon] ?? FileText;
                    const active = isActive(item.href);

                    return (
                      <Link
                        key={item.href + item.label}
                        href={item.href}
                        onClick={onClose}
                        className={cn(
                          'flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-all duration-150 group',
                          active
                            ? 'bg-gradient-to-r from-brand-600/90 to-brand-500/70 text-white shadow-[0_4px_12px_rgba(37,99,235,0.3)]'
                            : 'text-slate-400 hover:bg-white/8 hover:text-white'
                        )}
                      >
                        <Icon
                          size={15}
                          className={cn(
                            'shrink-0 transition-colors',
                            active ? 'text-white' : 'text-slate-500 group-hover:text-sky-300'
                          )}
                        />
                        <span className="flex-1 truncate leading-snug">{item.label}</span>
                        {active && <ChevronRight size={11} className="shrink-0 opacity-40" />}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* ── Workspace switcher — hidden in compact ───────────────────── */}
      {!collapsed && (
        <div className="px-2 border-t border-white/8 pt-2 shrink-0">
          <WorkspaceSwitcher />
        </div>
      )}

      {/* ── User card ─────────────────────────────────────────────────── */}
      <div className={cn('border-t border-white/8 shrink-0 p-2')}>
        <Link
          href="/profile"
          onClick={onClose}
          className={cn(
            'flex items-center rounded-xl hover:bg-white/10 transition group cursor-pointer',
            collapsed ? 'justify-center p-2' : 'gap-2.5 p-2'
          )}
          title={`${user?.firstName} ${user?.lastName}`}
        >
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-brand-500 to-cyan-500 flex items-center justify-center text-xs font-bold shrink-0 shadow">
            {user?.firstName?.[0]}{user?.lastName?.[0]}
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-white/90 truncate leading-tight">{user?.firstName} {user?.lastName}</p>
              <p className="text-[10px] text-sky-300/60 truncate leading-tight">{role.replace(/_/g,' ')}</p>
            </div>
          )}
          {!collapsed && <Settings size={12} className="text-slate-500 group-hover:text-white transition shrink-0" />}
        </Link>
      </div>
    </aside>
  );
}
