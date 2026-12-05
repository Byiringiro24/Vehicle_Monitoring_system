'use client';
import { useEffect, useState, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '@/store/authStore';
import { canAccess, ROLE_HOME, type AppRole } from '@/lib/roles';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { AppLauncher } from '@/components/layout/AppLauncher';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { authApi } from '@/lib/api';
import ArcticAiAssistant from '@/components/ArcticAiAssistant';

const pageVariants = {
  hidden: { opacity: 0, y: 6 },
  show:   { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
  exit:   { opacity: 0,       transition: { duration: 0.1 } },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, setAuth, accessToken, refreshToken, activeRole } = useAuthStore();
  const router   = useRouter();
  const pathname = usePathname();

  // Mobile sidebar overlay
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Desktop sidebar: collapsed (icon-only) vs expanded — persisted in localStorage
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('sidebar-collapsed') === 'true';
  });

  // Command palette + app launcher
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);

  const toggleCollapse = useCallback(() => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('sidebar-collapsed', String(next));
      return next;
    });
  }, []);

  // Ctrl+K to open command palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setPaletteOpen(v => !v);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // Refresh user from server on mount
  useEffect(() => {
    if (!isAuthenticated || !accessToken) return;
    authApi.me().then((fresh) => {
      if (fresh && accessToken && refreshToken) setAuth(fresh, accessToken, refreshToken);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isAuthenticated) { router.replace('/login'); return; }
    if (!user) return;

    const orgStatus = user.organization?.status;
    if (orgStatus === 'PENDING' && pathname !== '/pending-approval') { router.replace('/pending-approval'); return; }
    if (orgStatus === 'REJECTED' && pathname !== '/rejected') { router.replace('/rejected'); return; }

    // Use activeRole (may differ from user.role when multi-role user switched)
    const effectiveRole = (activeRole ?? user.role) as AppRole;
    if (orgStatus === 'ACTIVE' && !canAccess(effectiveRole, pathname)) {
      router.replace(ROLE_HOME[effectiveRole] ?? '/dashboard');
    }
  }, [isAuthenticated, user, pathname, router, activeRole]);

  if (!isAuthenticated || !user) return null;

  const effectiveRole = (activeRole ?? user.role) as AppRole;
  if (!canAccess(effectiveRole, pathname)) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950">

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar — mobile: overlay, desktop: persistent */}
      <div className={`
        fixed inset-y-0 left-0 z-50 lg:relative lg:z-auto
        transform transition-transform duration-300 ease-in-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        <Sidebar
          onClose={() => setSidebarOpen(false)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleCollapse}
        />
      </div>

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar
          onMenuClick={() => setSidebarOpen(true)}
          onSearchOpen={() => setPaletteOpen(true)}
          onLauncherOpen={() => setLauncherOpen(true)}
        />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <div className="mx-auto max-w-[1600px]">
            <Breadcrumbs />
            <AnimatePresence mode="wait">
              <motion.div
                key={pathname}
                variants={pageVariants}
                initial="hidden"
                animate="show"
                exit="exit"
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Command palette (Ctrl+K) */}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* Application launcher */}
      <AppLauncher open={launcherOpen} onClose={() => setLauncherOpen(false)} />

      {/* ARTIC AI floating assistant */}
      <ArcticAiAssistant />
    </div>
  );
}
