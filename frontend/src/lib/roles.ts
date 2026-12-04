/**
 * ARTIC VMS — Role-based access configuration
 *
 * SUPER_ADMIN = platform management only (approve orgs, plans, platform stats).
 *              NOT inside any company. Cannot see company vehicles, drivers,
 *              finance, reports. Only sees /platform and /users (SA-level).
 *
 * ADMIN = full company access within their own organisation.
 *
 * All other roles = scoped subset of company features.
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

// ── First page each role lands on after login ─────────────────────────────────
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
  VIEWER:              '/dashboard',
};

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  roles?: AppRole[];
};

export const NAV_ITEMS: NavItem[] = [
  // ── Platform (SUPER_ADMIN only — no company access) ───────────────────────
  { href: '/platform',         label: 'Platform Overview', icon: 'Globe',       roles: ['SUPER_ADMIN'] },
  { href: '/platform/support', label: 'Support Queue',     icon: 'Headphones',  roles: ['SUPER_ADMIN', 'PLATFORM_SUPPORT'] },
  { href: '/users',            label: 'All Users',         icon: 'Users',       roles: ['SUPER_ADMIN'] },

  // ── Dashboard (all company roles) ─────────────────────────────────────────
  { href: '/dashboard', label: 'Dashboard', icon: 'LayoutDashboard',
    roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','HR_MANAGER','MECHANIC','COMPLIANCE_OFFICER','RENTAL_MANAGER','SALES_AGENT','AUDITOR','DRIVER','VIEWER'] },

  // ── Vehicle Fleet ─────────────────────────────────────────────────────────
  { href: '/vehicles',   label: 'Vehicles',  icon: 'Truck',
    roles: ['ADMIN','FLEET_MANAGER','RENTAL_MANAGER','SALES_AGENT','AUDITOR'] },
  { href: '/my-fleet',   label: 'My Fleet',  icon: 'Layers',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/map',        label: 'Live Map',  icon: 'Map',
    roles: ['ADMIN','FLEET_MANAGER','VIEWER'] },
  { href: '/telemetry',  label: 'Telemetry', icon: 'Activity',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/geofences',  label: 'Geofences', icon: 'MapPin',
    roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/alerts',     label: 'Alerts',    icon: 'Bell',
    roles: ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER','AUDITOR'] },

  // ── Vehicle Report (moto/e-bike fleet daily operations) ───────────────────
  { href: '/vehicle-report',              label: 'Vehicle Report',  icon: 'Bike',         roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/payments',     label: 'Daily Collection',icon: 'DollarSign',   roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/daily-report', label: 'Daily Report',    icon: 'FileText',     roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/garage',       label: 'Garage',          icon: 'Wrench',       roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/fines',        label: 'Fines',           icon: 'AlertTriangle',roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/reports',      label: 'Vehicle Reports', icon: 'BarChart3',    roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'] },
  { href: '/vehicle-report/contract',     label: 'Contracts',       icon: 'FileText',     roles: ['ADMIN','FLEET_MANAGER'] },

  // ── Operations ────────────────────────────────────────────────────────────
  { href: '/drivers',     label: 'Drivers',     icon: 'UserCheck',  roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/dispatch',    label: 'Dispatch',    icon: 'Navigation', roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/maintenance', label: 'Maintenance', icon: 'Wrench',     roles: ['ADMIN','FLEET_MANAGER'] },
  { href: '/workshop',    label: 'Workshop',    icon: 'Hammer',     roles: ['ADMIN','FLEET_MANAGER','MECHANIC'] },
  { href: '/compliance',  label: 'Compliance',  icon: 'ShieldCheck',roles: ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER'] },

  // ── Finance & Business ────────────────────────────────────────────────────
  { href: '/finance',    label: 'Finance',    icon: 'DollarSign', roles: ['ADMIN','FINANCE_MANAGER'] },
  { href: '/agreements', label: 'Agreements', icon: 'FileText',   roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','RENTAL_MANAGER','SALES_AGENT'] },
  { href: '/customers',  label: 'Customers',  icon: 'Users2',     roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','RENTAL_MANAGER','SALES_AGENT'] },
  { href: '/rentals',    label: 'Rentals',    icon: 'CalendarDays',roles: ['ADMIN','RENTAL_MANAGER'] },
  { href: '/sales',      label: 'Sales',      icon: 'Tag',        roles: ['ADMIN','SALES_AGENT'] },
  { href: '/payouts',    label: 'Payouts',    icon: 'DollarSign', roles: ['ADMIN','FINANCE_MANAGER'] },
  { href: '/approvals',  label: 'Approvals',  icon: 'CheckSquare',roles: ['ADMIN','FINANCE_MANAGER'] },
  { href: '/reports',    label: 'Reports',    icon: 'BarChart3',  roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','AUDITOR'] },
  { href: '/invoices',   label: 'Invoices',   icon: 'FileText',   roles: ['ADMIN','FINANCE_MANAGER'] },

  // ── HR & Documents ────────────────────────────────────────────────────────
  { href: '/staff',     label: 'Staff / HR', icon: 'UsersRound', roles: ['ADMIN','HR_MANAGER'] },
  { href: '/documents', label: 'Documents',  icon: 'FolderOpen', roles: ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','COMPLIANCE_OFFICER','AUDITOR','HR_MANAGER'] },

  // ── Administration (company) ──────────────────────────────────────────────
  { href: '/users',    label: 'Team',    icon: 'Users',    roles: ['ADMIN'] },
  { href: '/settings', label: 'Settings',icon: 'Settings', roles: ['ADMIN'] },

  // ── Audit ─────────────────────────────────────────────────────────────────
  { href: '/audit-view', label: 'Audit Log', icon: 'Eye', roles: ['ADMIN','AUDITOR'] },

  // ── Personal portals ──────────────────────────────────────────────────────
  { href: '/rider',    label: 'Rider Hub',    icon: 'Bike',        roles: ['DRIVER'] },
  { href: '/owner',    label: 'My Vehicles',  icon: 'Car',         roles: ['VIEWER'] },
  { href: '/customer', label: 'My Bookings',  icon: 'ShoppingBag', roles: ['VIEWER'] },
  { href: '/seller',   label: 'My Listings',  icon: 'Tag',         roles: ['VIEWER'] },

  // ── My Account (all roles) ────────────────────────────────────────────────
  { href: '/support',          label: 'Support',    icon: 'Headphones' },
  { href: '/account/contexts', label: 'My Account', icon: 'User' },
];

// ── Page-level access rules (backend also enforces these) ─────────────────────
// SUPER_ADMIN is intentionally absent from all company routes
export const PAGE_ROLES: Record<string, AppRole[]> = {
  // Platform only
  '/platform':         ['SUPER_ADMIN'],
  '/platform/support': ['SUPER_ADMIN', 'PLATFORM_SUPPORT'],

  // Company management (ADMIN creates users, SA manages SA-level users)
  '/users':     ['SUPER_ADMIN', 'ADMIN'],
  '/settings':  ['ADMIN'],

  // Vehicles & Fleet
  '/vehicles':  ['ADMIN','FLEET_MANAGER','RENTAL_MANAGER','SALES_AGENT','AUDITOR'],
  '/my-fleet':  ['ADMIN','FLEET_MANAGER'],
  '/map':       ['ADMIN','FLEET_MANAGER','VIEWER'],
  '/telemetry': ['ADMIN','FLEET_MANAGER'],
  '/geofences': ['ADMIN','FLEET_MANAGER'],
  '/alerts':    ['ADMIN','FLEET_MANAGER','COMPLIANCE_OFFICER','AUDITOR'],

  // Vehicle Report
  '/vehicle-report':              ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/payments':     ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/daily-report': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/garage':       ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/fines':        ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/reports':      ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER'],
  '/vehicle-report/contract':     ['ADMIN','FLEET_MANAGER'],

  // Operations
  '/drivers':     ['ADMIN','FLEET_MANAGER'],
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
  '/documents': ['ADMIN','FLEET_MANAGER','FINANCE_MANAGER','COMPLIANCE_OFFICER','AUDITOR','HR_MANAGER'],

  // Audit
  '/audit-view': ['ADMIN','AUDITOR'],

  // Personal portals
  '/rider':    ['DRIVER'],
  '/owner':    ['VIEWER'],
  '/customer': ['VIEWER'],
  '/seller':   ['VIEWER'],
};

export function canAccess(role: AppRole | string, pathname: string): boolean {
  for (const [path, roles] of Object.entries(PAGE_ROLES)) {
    if (pathname === path || pathname.startsWith(path + '/')) {
      return (roles as string[]).includes(role);
    }
  }
  return true; // unprotected pages (login, register, etc.)
}

export function getNavItems(role: AppRole | string) {
  return NAV_ITEMS.filter(item =>
    !item.roles || (item.roles as string[]).includes(role)
  );
}
