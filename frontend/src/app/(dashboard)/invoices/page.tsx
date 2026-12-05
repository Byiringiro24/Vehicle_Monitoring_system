'use client';
/**
 * /invoices — Invoice list page
 * Lists all invoices for the organisation. Click an invoice to view/print it.
 */
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { formatDate } from '@/lib/utils';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { FileText, Search, Printer, Eye, ExternalLink } from 'lucide-react';
import { useState } from 'react';

const STATUS_COLORS: Record<string, string> = {
  DRAFT:    'bg-slate-100 text-slate-600',
  SENT:     'bg-blue-100 text-blue-700',
  PAID:     'bg-green-100 text-green-700',
  OVERDUE:  'bg-red-100 text-red-700',
  CANCELLED:'bg-gray-100 text-gray-500',
  PARTIAL:  'bg-amber-100 text-amber-700',
};

export default function InvoicesPage() {
  const { user } = useAuthStore();
  const [search, setSearch] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['invoices-list'],
    queryFn: () => apiClient.get('/invoices?limit=100').then(r => r.data?.data ?? r.data ?? []),
  });

  const invoices: any[] = Array.isArray(data) ? data : [];

  const filtered = invoices.filter(inv => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      inv.invoiceNumber?.toLowerCase().includes(q) ||
      inv.customer?.name?.toLowerCase().includes(q) ||
      inv.description?.toLowerCase().includes(q)
    );
  });

  const totalUnpaid = invoices
    .filter(i => ['SENT','OVERDUE','PARTIAL'].includes(i.status))
    .reduce((s, i) => s + (i.balanceDue ?? i.totalAmount ?? 0), 0);

  const totalPaid = invoices
    .filter(i => i.status === 'PAID')
    .reduce((s, i) => s + (i.totalAmount ?? 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Invoices</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            {invoices.length} invoice{invoices.length !== 1 ? 's' : ''} · {user?.organization?.name}
          </p>
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total invoices', value: invoices.length, color: 'text-brand-600', bg: 'bg-brand-50 dark:bg-brand-950/30' },
          { label: 'Paid',    value: invoices.filter(i => i.status === 'PAID').length,    color: 'text-green-600', bg: 'bg-green-50 dark:bg-green-950/30' },
          { label: 'Outstanding', value: invoices.filter(i => ['SENT','OVERDUE','PARTIAL'].includes(i.status)).length, color: 'text-red-600', bg: 'bg-red-50 dark:bg-red-950/30' },
          { label: 'Draft',   value: invoices.filter(i => i.status === 'DRAFT').length,   color: 'text-slate-600', bg: 'bg-slate-50 dark:bg-slate-800' },
        ].map(c => (
          <div key={c.label} className={cn('rounded-xl border border-transparent p-4 shadow-sm', c.bg)}>
            <p className={cn('text-2xl font-bold tabular', c.color)}>{c.value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{c.label}</p>
          </div>
        ))}
      </div>

      {/* Outstanding + Collected totals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 shadow-sm">
          <p className="text-xs text-gray-400 uppercase tracking-wide font-medium mb-1">Total collected (Paid)</p>
          <p className="text-xl font-bold text-green-600 tabular">RWF {totalPaid.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 shadow-sm">
          <p className="text-xs text-gray-400 uppercase tracking-wide font-medium mb-1">Total outstanding</p>
          <p className="text-xl font-bold text-red-600 tabular">RWF {totalUnpaid.toLocaleString()}</p>
        </div>
      </div>

      {/* Search + table */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
        {/* Search bar */}
        <div className="p-4 border-b border-gray-100 dark:border-gray-700">
          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search invoices…"
              className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-300"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="p-6 space-y-2">
            {[1,2,3,4,5].map(i => <div key={i} className="h-12 bg-gray-100 dark:bg-gray-700 rounded-xl animate-pulse" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center">
            <FileText size={36} className="mx-auto text-gray-200 dark:text-gray-700 mb-3" />
            <p className="font-semibold text-gray-500 dark:text-gray-400">
              {search ? 'No invoices match your search' : 'No invoices yet'}
            </p>
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
              Invoices are created from Finance → Cash Flow or via agreements.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead className="bg-gray-50 dark:bg-gray-700/50 border-b border-gray-100 dark:border-gray-700">
                <tr>
                  {['Invoice #', 'Customer', 'Date', 'Due Date', 'Amount', 'Balance Due', 'Status', ''].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {filtered.map((inv: any) => (
                  <tr key={inv.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/40 transition">
                    <td className="px-4 py-3">
                      <Link href={`/invoices/${inv.id}`} className="text-sm font-mono font-semibold text-brand-600 dark:text-brand-400 hover:underline">
                        {inv.invoiceNumber ?? `INV-${inv.id.slice(0, 8).toUpperCase()}`}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
                      {inv.customer?.name ?? inv.customerName ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {inv.issuedAt ? formatDate(inv.issuedAt) : inv.createdAt ? formatDate(inv.createdAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {inv.dueDate ? formatDate(inv.dueDate) : '—'}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium text-gray-800 dark:text-gray-200 tabular whitespace-nowrap">
                      {inv.currency ?? 'RWF'} {(inv.totalAmount ?? 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium tabular whitespace-nowrap">
                      <span className={inv.balanceDue > 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}>
                        {inv.currency ?? 'RWF'} {(inv.balanceDue ?? 0).toLocaleString()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn('text-xs px-2 py-0.5 rounded-full font-semibold', STATUS_COLORS[inv.status] ?? 'bg-gray-100 text-gray-500')}>
                        {inv.status ?? 'UNKNOWN'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Link href={`/invoices/${inv.id}`} title="View invoice"
                          className="p-1.5 text-gray-400 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition">
                          <Eye size={14} />
                        </Link>
                        <button onClick={() => window.open(`/invoices/${inv.id}`, '_blank')} title="Print invoice"
                          className="p-1.5 text-gray-400 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition">
                          <Printer size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <style jsx global>{`
        @media print { .no-print { display: none !important; } }
      `}</style>
    </div>
  );
}
