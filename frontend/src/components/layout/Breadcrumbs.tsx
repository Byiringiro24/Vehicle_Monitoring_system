'use client';
/**
 * ARTIC VMS — Breadcrumbs
 * Auto-generates a breadcrumb trail from the current pathname.
 * Label map covers all known routes. Falls back to title-cased path segment.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight, Home } from 'lucide-react';

// Map path segments to human-readable labels
const SEGMENT_LABELS: Record<string, string> = {
  'dashboard':          'Dashboard',
  'vehicles':           'Vehicles',
  'my-fleet':           'My Fleet',
  'vehicle-report':     'Vehicle Report',
  'payments':           'Daily Collection',
  'daily-report':       'Daily Report',
  'garage':             'Garage',
  'fines':              'Fines',
  'reports':            'Reports',
  'contract':           'Contracts',
  'drivers':            'Drivers',
  'dispatch':           'Dispatch',
  'maintenance':        'Maintenance',
  'workshop':           'Workshop',
  'compliance':         'Compliance',
  'map':                'Live Map',
  'telemetry':          'Telemetry',
  'geofences':          'Geofences',
  'alerts':             'Alerts',
  'finance':            'Finance',
  'agreements':         'Agreements',
  'customers':          'Customers',
  'rentals':            'Rentals',
  'sales':              'Sales',
  'payouts':            'Payouts',
  'approvals':          'Approvals',
  'invoices':           'Invoices',
  'staff':              'Staff / HR',
  'documents':          'Documents',
  'audit-view':         'Audit Log',
  'users':              'Team',
  'settings':           'Settings',
  'platform':           'Platform',
  'support':            'Support',
  'rider':              'My Portal',
  'owner':              'My Vehicles',
  'customer':           'My Bookings',
  'profile':            'My Profile',
  'account':            'Account',
  'contexts':           'Contexts',
  'moto':               'Moto Fleet',
};

function titleCase(s: string) {
  return s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function labelForSegment(seg: string): string {
  return SEGMENT_LABELS[seg] ?? titleCase(seg);
}

export function Breadcrumbs() {
  const pathname = usePathname();

  // Split and filter empty segments
  const segments = pathname.split('/').filter(Boolean);

  // Don't show on root dashboard — it's already the home
  if (segments.length <= 1) return null;

  // Build crumb list
  const crumbs: { label: string; href: string }[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    // Skip UUIDs (don't add noise for /drivers/abc123)
    if (/^[0-9a-f-]{20,}$/i.test(seg)) {
      crumbs.push({ label: 'Detail', href: '/' + segments.slice(0, i + 1).join('/') });
      break;
    }
    crumbs.push({
      label: labelForSegment(seg),
      href: '/' + segments.slice(0, i + 1).join('/'),
    });
  }

  if (crumbs.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500 mb-4 flex-wrap">
      <Link href="/dashboard" className="flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400 transition">
        <Home size={12} />
      </Link>
      {crumbs.map((crumb, i) => (
        <span key={crumb.href} className="flex items-center gap-1">
          <ChevronRight size={12} className="opacity-40" />
          {i === crumbs.length - 1 ? (
            <span className="text-slate-600 dark:text-slate-300 font-medium">{crumb.label}</span>
          ) : (
            <Link href={crumb.href} className="hover:text-brand-600 dark:hover:text-brand-400 transition">
              {crumb.label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}
