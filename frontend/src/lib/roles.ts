/**
 * ARTIC VMS — Role-based access configuration (central source of truth)
 *
 * Rules:
 * - SUPER_ADMIN = platform management only. No company data.
 * - PLATFORM_SUPPORT = support queue only.
 * - ADMIN = full company access within their own organisation.
 * - All other roles = scoped subset of company features.
 * - DRIVER = own record only.
 * - VIEWER = own vehicles/bookings only.
 * - AUDITOR = read-only across vehicles, documents, reports, audit log.
 * - MECHANIC = workshop + vehicles (read), documents (read).
 *
 * This file is consumed by:
 *   - Sidebar.tsx (renders nav items)
 *   - layout.tsx (canAccess route guard)
 *   - Backend middleware (authorize() checks role against allowed list)
 */

export type AppRole =
  | 'SUPER_ADMIN'
  | 'PLATFORM_SUPPORT'
  | 'ADMIN'
  | 'FLEET_MANAGER'
  | 'FINANCE_MANAGER'
  | 'HR_MANAGER'
  | 'MECHANIC'
  | 'COMPLIANCE_OFFICER'
  | 'RENTAL_MANAGER'
  | 'SALES_AGENT'
  | 'AUDITOR'
  | 'DRIVER'
  | 'VIEWER';

// ── Default landing page for each role ───────────────────────────────────────
export const ROLE_HOME: Record<AppRole, string> = {
  SUPER_ADMIN:         '/platform',
  PLATFORM_SUPPORT:    '/platform/support',
  ADMIN:               '/dashboard',
  FLEET_MANAGER:       '/my-fleet',
  FINANCE_MANAGER:     '/finance',
  HR_MANAGER:          '/staff',
  MECHANIC:            '/workshop',
  COMPLIANCE_OFFICER:  '/compliance',
  RENTAL_MANAGER:      '/rentals',
  SALES_AGENT:         '/sales',
  AUDITOR:             '/audit-view',
  DRIVER:              '/rider',
  VIEWER:              '/owner',
};

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  roles?: AppRole[];
  /** If true, backend only allows reads for this role on this page */
  readOnly?: AppRole[];
};

// ── Central navigation item list ─────────────────────────────────────────────
// Ordered: platform → company overview → fleet → operations → finance → hr → admin
export const NAV_ITEMS: NavItem[] = [

  // ═══════════════════════════════════════════════════════════════════════════
  // PLATFORM (SUPER_ADMIN and PLATFORM_SUPPORT only)
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/platform',                    label: 'Platform Overview',  icon: 'Globe',      roles: ['SUPER_ADMIN'] },
  { href: '/platform?tab=companies',      label: 'Organisations',      icon: 'Building2',  roles: ['SUPER_ADMIN'] },
  { href: '/platform?tab=plans',          label: 'Subscription Plans', icon: 'CreditCard', roles: ['SUPER_ADMIN'] },
  { href: '/platform?tab=features',       label: 'Feature Management', icon: 'Settings2',  roles: ['SUPER_ADMIN'] },
  { href: '/platform?tab=audit',          label: 'Platform Audit',     icon: 'ShieldCheck',roles: ['SUPER_ADMIN'] },
  { href: '/platform/users',              label: 'Platform Users',     icon: 'Users',      roles: ['SUPER_ADMIN'] },
  { href: '/platform/support',            label: 'Support Tickets',    icon: 'Headphones', roles: ['SUPER_ADMIN', 'PLATFORM_SUPPORT'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // OVERVIEW (all company roles — not platform)
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/dashboard', label: 'Dashboard', icon: 'LayoutDashboard',
    roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','HR_MANAGER','MECHANIC',
            'COMPLIANCE_OFFICER','RENTAL_MANAGER','SALES_AGENT','AUDITOR'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // VEHICLE FLEET
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/vehicles',   label: 'Vehicles',   icon: 'Truck',
    roles: ['ADMIN','FLEET_MANAGER','RENTAL_MANAGER','SALES_AGENT'],
    readOnly: ['MECHANIC','AUDITOR'] },
  { href: '/vehicles',   label: 'Vehicles',   icon: 'Truck',
    roles: ['MECHANIC','AUDITOR'] },
  { href: '/my-fleet',   label: 'My Fleet',   icon: 'Layers',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/map',        label: 'Live Map',   icon: 'Map',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/telemetry',  label: 'Telemetry',  icon: 'Activity',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/geofences',  label: 'Geofences',  icon: 'MapPin',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/alerts',     label: 'Alerts',     icon: 'Bell',
    roles: ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER'],
    readOnly: ['AUDITOR'] },
  { href: '/alerts',     label: 'Alerts',     icon: 'Bell',
    roles: ['AUDITOR'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // VEHICLE REPORT (moto fleet daily operations)
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/vehicle-report',              label: 'Vehicle Report',   icon: 'Bike',         roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/payments',     label: 'Daily Collection', icon: 'DollarSign',   roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/daily-report', label: 'Daily Report',     icon: 'FileText',     roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/garage',       label: 'Garage',           icon: 'Wrench',       roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/vehicle-report/fines',        label: 'Fines',            icon: 'AlertTriangle',roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/vehicle-report/reports',      label: 'Vehicle Reports',  icon: 'BarChart3',    roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/contract',     label: 'Contracts',        icon: 'FileText',     roles: ['ADMIN','FLEET_MANAGER'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // OPERATIONS
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/drivers',     label: 'Drivers',     icon: 'UserCheck',  roles: ['ADMIN','FLEET_MANAGER','HR_MANAGER'] },
  { href: '/dispatch',    label: 'Dispatch',    icon: 'Navigation', roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/maintenance', label: 'Maintenance', icon: 'Wrench',     roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/workshop',    label: 'Workshop',    icon: 'Hammer',     roles: ['ADMIN','FLEET_MANAGER','MECHANIC'] },
  { href: '/compliance',  label: 'Compliance',  icon: 'ShieldCheck',roles: ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // FINANCE & BUSINESS
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/finance',    label: 'Finance',    icon: 'DollarSign', roles: ['ADMIN','FINANCE_MANAGER'] },
  { href: '/agreements', label: 'Agreements', icon: 'FileText',   roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','RENTAL_MANAGER','SALES_AGENT'] },
  { href: '/customers',  label: 'Customers',  icon: 'Users2',     roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','RENTAL_MANAGER','SALES_AGENT'] },
  { href: '/rentals',    label: 'Rentals',    icon: 'CalendarDays',roles: ['ADMIN','RENTAL_MANAGER'] },
  { href: '/sales',      label: 'Sales',      icon: 'Tag',        roles: ['ADMIN','SALES_AGENT'] },
  { href: '/payouts',    label: 'Payouts',    icon: 'DollarSign', roles: ['ADMIN','FINANCE_MANAGER'] },
  { href: '/approvals',  label: 'Approvals',  icon: 'CheckSquare',roles: ['ADMIN','FINANCE_MANAGER'] },
  { href: '/reports',    label: 'Reports',    icon: 'BarChart3',  roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
    readOnly: ['AUDITOR'] },
  { href: '/reports',    label: 'Reports',    icon: 'BarChart3',  roles: ['AUDITOR'] },
  { href: '/invoices',   label: 'Invoices',   icon: 'FileText',   roles: ['ADMIN','FINANCE_MANAGER'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // HR & DOCUMENTS
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/staff',      label: 'Staff / HR',  icon: 'UsersRound', roles: ['ADMIN','HR_MANAGER'] },
  { href: '/documents',  label: 'Documents',   icon: 'FolderOpen',
    roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','COMPLIANCE_OFFICER','HR_MANAGER'],
    readOnly: ['MECHANIC','AUDITOR'] },
  { href: '/documents',  label: 'Documents',   icon: 'FolderOpen', roles: ['MECHANIC','AUDITOR'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // ADMINISTRATION
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/users',    label: 'Team',    icon: 'Users',    roles: ['ADMIN'] },
  { href: '/settings', label: 'Settings',icon: 'Settings', roles: ['ADMIN'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // AUDIT
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/audit-view', label: 'Audit Log', icon: 'Eye', roles: ['ADMIN','AUDITOR'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // PERSONAL PORTALS
  // ═══════════════════════════════════════════════════════════════════════════
  // DRIVER portal — all in one page (sub-pages don't exist yet)
  { href: '/rider',    label: 'My Dashboard',   icon: 'LayoutDashboard', roles: ['DRIVER'] },

  // VIEWER portal
  { href: '/owner',    label: 'My Dashboard', icon: 'LayoutDashboard', roles: ['VIEWER'] },
  { href: '/owner',    label: 'My Vehicles',  icon: 'Car',             roles: ['VIEWER'] },
  { href: '/customer', label: 'My Bookings',  icon: 'ShoppingBag',     roles: ['VIEWER'] },
  { href: '/customer', label: 'My Agreements',icon: 'FileText',        roles: ['VIEWER'] },

  // ═══════════════════════════════════════════════════════════════════════════
  // SUPPORT (available to all authenticated users)
  // ═══════════════════════════════════════════════════════════════════════════
  { href: '/ai-documents', label: 'My AI Documents', icon: 'FileText',
    roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','HR_MANAGER','MECHANIC',
            'COMPLIANCE_OFFICER','RENTAL_MANAGER','SALES_AGENT','AUDITOR','DRIVER','VIEWER'] },
  { href: '/support',          label: 'Support',    icon: 'Headphones' },
  { href: '/account/contexts', label: 'My Account', icon: 'User' },
];

// ── Page-level access rules ───────────────────────────────────────────────────
// SUPER_ADMIN is intentionally absent from all company routes.
// These are checked on the frontend AND must be mirrored in backend authorize().
export const PAGE_ROLES: Record<string, AppRole[]> = {
  // Platform only
  '/platform':          ['SUPER_ADMIN'],
  '/platform/users':    ['SUPER_ADMIN'],
  '/platform/support':  ['SUPER_ADMIN', 'PLATFORM_SUPPORT'],

  // Company management
  '/users':     ['ADMIN'],
  '/settings':  ['ADMIN'],

  // Dashboard
  '/dashboard': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','HR_MANAGER','MECHANIC',
                 'COMPLIANCE_OFFICER','RENTAL_MANAGER','SALES_AGENT','AUDITOR'],

  // Vehicles & Fleet
  '/vehicles':  ['ADMIN','FLEET_MANAGER','RENTAL_MANAGER','SALES_AGENT','AUDITOR','MECHANIC'],
  '/my-fleet':  ['ADMIN','FLEET_MANAGER'],
  '/map':       ['ADMIN','FLEET_MANAGER'],
  '/telemetry': ['ADMIN','FLEET_MANAGER'],
  '/geofences': ['ADMIN','FLEET_MANAGER'],
  '/alerts':    ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER','AUDITOR'],

  // Vehicle Report
  '/vehicle-report':              ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/payments':     ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/daily-report': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/garage':       ['ADMIN','FLEET_MANAGER'],
  '/vehicle-report/fines':        ['ADMIN','FLEET_MANAGER'],
  '/vehicle-report/reports':      ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/contract':     ['ADMIN','FLEET_MANAGER'],

  // Operations
  '/drivers':     ['ADMIN','FLEET_MANAGER','HR_MANAGER'],
  '/dispatch':    ['ADMIN','FLEET_MANAGER'],
  '/maintenance': ['ADMIN','FLEET_MANAGER'],
  '/workshop':    ['ADMIN','FLEET_MANAGER','MECHANIC'],
  '/compliance':  ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER'],

  // Finance
  '/finance':    ['ADMIN','FINANCE_MANAGER'],
  '/agreements': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','RENTAL_MANAGER','SALES_AGENT'],
  '/customers':  ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','RENTAL_MANAGER','SALES_AGENT'],
  '/rentals':    ['ADMIN','RENTAL_MANAGER'],
  '/sales':      ['ADMIN','SALES_AGENT'],
  '/payouts':    ['ADMIN','FINANCE_MANAGER'],
  '/approvals':  ['ADMIN','FINANCE_MANAGER'],
  '/reports':    ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','AUDITOR'],
  '/invoices':   ['ADMIN','FINANCE_MANAGER'],

  // HR & Docs
  '/staff':     ['ADMIN','HR_MANAGER'],
  '/documents': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','COMPLIANCE_OFFICER','AUDITOR','HR_MANAGER','MECHANIC'],

  // Audit
  '/audit-view': ['ADMIN','AUDITOR'],

  // AI Documents — available to all company roles
  '/ai-documents': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','HR_MANAGER','MECHANIC',
                    'COMPLIANCE_OFFICER','RENTAL_MANAGER','SALES_AGENT','AUDITOR','DRIVER','VIEWER'],

  // Personal portals
  '/rider':    ['DRIVER'],
  '/owner':    ['VIEWER'],
  '/customer': ['VIEWER'],
  '/seller':   ['VIEWER'],
};

export function canAccess(role: AppRole | string, pathname: string): boolean {
  // Always allow support and account pages
  if (pathname.startsWith('/support') || pathname.startsWith('/account')) return true;
  if (pathname === '/profile') return true;

  for (const [path, roles] of Object.entries(PAGE_ROLES)) {
    if (pathname === path || pathname.startsWith(path + '/')) {
      return (roles as string[]).includes(role);
    }
  }
  // Unprotected pages (login, register, etc.) — allow
  return true;
}

/** Returns the nav items visible to this role, with duplicates removed (same href shown once). */
export function getNavItems(role: AppRole | string): NavItem[] {
  const seen = new Set<string>();
  return NAV_ITEMS.filter(item => {
    if (item.roles && !(item.roles as string[]).includes(role)) return false;
    if (seen.has(item.href + item.label)) return false;
    seen.add(item.href + item.label);
    return true;
  });
}

/** Human-friendly role labels */
export const ROLE_LABELS: Record<AppRole, string> = {
  SUPER_ADMIN:        'Super Admin',
  PLATFORM_SUPPORT:   'Platform Support',
  ADMIN:              'Admin',
  FLEET_MANAGER:      'Fleet Manager',
  FINANCE_MANAGER:    'Finance Manager',
  HR_MANAGER:         'HR Manager',
  MECHANIC:           'Mechanic',
  COMPLIANCE_OFFICER: 'Compliance Officer',
  RENTAL_MANAGER:     'Rental Manager',
  SALES_AGENT:        'Sales Agent',
  AUDITOR:            'Auditor',
  DRIVER:             'Driver',
  VIEWER:             'Viewer',
};
