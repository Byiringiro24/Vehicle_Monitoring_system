/**
 * ARTIC VMS — Navigation Section Configuration
 *
 * Defines the visual grouping of navigation items into sidebar sections.
 * Each section has a label, icon, and list of hrefs that belong to it.
 *
 * This is DISPLAY only — the access control source of truth is roles.ts.
 * The sidebar filters items to those the active role can see, then
 * groups them into these sections.
 */

export interface NavSection {
  id: string;
  label: string;
  icon: string;
}

// All sections in display order
export const NAV_SECTIONS: NavSection[] = [
  { id: 'platform',    label: 'Platform',              icon: 'Globe' },
  { id: 'portal',      label: 'My Portal',             icon: 'User' },
  { id: 'overview',    label: 'Overview',              icon: 'LayoutDashboard' },
  { id: 'fleet',       label: 'Fleet Operations',      icon: 'Truck' },
  { id: 'moto',        label: 'Vehicle Report',        icon: 'Bike' },
  { id: 'finance',     label: 'Financial Management',  icon: 'DollarSign' },
  { id: 'business',    label: 'Business Operations',   icon: 'ShoppingBag' },
  { id: 'hr',          label: 'Human Resources',       icon: 'UsersRound' },
  { id: 'compliance',  label: 'Compliance & Docs',     icon: 'ShieldCheck' },
  { id: 'analytics',   label: 'Analytics & Reports',   icon: 'BarChart3' },
  { id: 'admin',       label: 'Administration',        icon: 'Settings' },
  { id: 'support',     label: 'Support',               icon: 'Headphones' },
];

// Map each href to a section id
export const HREF_SECTION: Record<string, string> = {
  // Platform
  '/platform':                 'platform',
  '/platform?tab=companies':   'platform',
  '/platform?tab=plans':       'platform',
  '/platform?tab=features':    'platform',
  '/platform?tab=audit':       'platform',
  '/platform/users':           'platform',
  '/platform/support':         'platform',

  // My Portal
  '/rider':    'portal',
  '/owner':    'portal',
  '/customer': 'portal',
  '/seller':   'portal',

  // Overview
  '/dashboard': 'overview',

  // Fleet Operations
  '/vehicles':   'fleet',
  '/my-fleet':   'fleet',
  '/drivers':    'fleet',
  '/dispatch':   'fleet',
  '/map':        'fleet',
  '/telemetry':  'fleet',
  '/geofences':  'fleet',
  '/maintenance':'fleet',
  '/workshop':   'fleet',
  '/alerts':     'fleet',

  // Vehicle Report (moto/e-bike fleet)
  '/vehicle-report':              'moto',
  '/vehicle-report/payments':     'moto',
  '/vehicle-report/daily-report': 'moto',
  '/vehicle-report/garage':       'moto',
  '/vehicle-report/fines':        'moto',
  '/vehicle-report/reports':      'moto',
  '/vehicle-report/contract':     'moto',

  // Financial Management
  '/finance':  'finance',
  '/payouts':  'finance',
  '/approvals':'finance',
  '/invoices': 'finance',

  // Business Operations
  '/agreements':'business',
  '/customers': 'business',
  '/rentals':   'business',
  '/sales':     'business',

  // Human Resources
  '/staff': 'hr',

  // Compliance & Docs
  '/compliance': 'compliance',
  '/documents':  'compliance',

  // Analytics & Reports
  '/reports':    'analytics',
  '/audit-view': 'analytics',

  // Administration
  '/users':    'admin',
  '/settings': 'admin',

  // Support
  '/support':          'support',
  '/account/contexts': 'support',
  '/ai-documents':     'support',
};

/** Returns all section ids that contain at least one nav item this role can see */
export function getVisibleSections(navItems: { href: string }[]): Set<string> {
  const visible = new Set<string>();
  for (const item of navItems) {
    const section = HREF_SECTION[item.href] ?? HREF_SECTION[item.href.split('?')[0]];
    if (section) visible.add(section);
  }
  return visible;
}
