'use client';
/**
 * ARTIC VMS — Professional Export Bar
 *
 * Drop this component into any page that needs export buttons.
 * It calls the backend ExcelJS engine which produces:
 *   - Cover sheet with company branding
 *   - Navy header banner + contact info
 *   - Blue column headers
 *   - Zebra-stripe rows
 *   - Totals row in navy
 *   - Freeze panes + AutoFilter
 *   - Unique document reference number
 *
 * Usage:
 *   <ExportBar type="daily-collection" date="2026-12-06" />
 *   <ExportBar type="vehicle-profitability" from="2026-12-01" to="2026-12-31" />
 *   <ExportBar type="income-statement" from="2026-12-01" to="2026-12-31" />
 */

import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { exportApi } from '@/lib/api';

type ExportType = 'daily-collection' | 'vehicle-profitability' | 'income-statement';

interface ExportBarProps {
  type: ExportType;
  date?: string;
  from?: string;
  to?: string;
  compact?: boolean;
}

const TYPE_CONFIG: Record<ExportType, { label: string; filename: (p: ExportBarProps) => string; icon: React.ReactNode }> = {
  'daily-collection': {
    label: 'Excel Report',
    filename: p => `AUTOEARN-${p.date ?? 'today'}.xlsx`,
    icon: <FileSpreadsheet size={14} />,
  },
  'vehicle-profitability': {
    label: 'FABU Report',
    filename: p => `FABU-${p.from}-${p.to}.xlsx`,
    icon: <FileSpreadsheet size={14} />,
  },
  'income-statement': {
    label: 'P&L CSV',
    filename: p => `income-statement-${p.to}.csv`,
    icon: <FileText size={14} />,
  },
};

async function triggerDownload(res: { data: Blob }, filename: string) {
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export function ExportBar({ type, date, from, to, compact = false }: ExportBarProps) {
  const [loading, setLoading] = useState(false);
  const cfg = TYPE_CONFIG[type];

  const handleExport = async () => {
    setLoading(true);
    try {
      let res: { data: Blob };
      if (type === 'daily-collection')      res = await exportApi.dailyCollection(date ?? new Date().toISOString().slice(0,10));
      else if (type === 'vehicle-profitability') res = await exportApi.vehicleProfitability(from ?? '', to ?? '');
      else                                   res = await exportApi.incomeStatement(from ?? '', to ?? '');
      await triggerDownload(res, cfg.filename({ type, date, from, to }));
    } catch (err) {
      console.error('[ExportBar]', err);
      alert('Export failed — please try again');
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleExport}
      disabled={loading}
      className={[
        'flex items-center gap-1.5 font-medium rounded-xl transition disabled:opacity-60',
        compact
          ? 'px-3 py-1.5 text-xs bg-green-600 hover:bg-green-700 text-white shadow-sm'
          : 'px-4 py-2 text-sm bg-green-600 hover:bg-green-700 text-white shadow-sm',
      ].join(' ')}
      title={`Download ${cfg.label} — professionally branded Excel/CSV`}
    >
      {loading
        ? <Loader2 size={compact ? 12 : 14} className="animate-spin" />
        : cfg.icon}
      {cfg.label}
    </button>
  );
}

/**
 * Full export toolbar — shows Excel + CSV + Word when applicable
 */
export function FullExportToolbar({ from, to, driverId }: { from?: string; to?: string; driverId?: string }) {
  const [loading, setLoading] = useState<string | null>(null);

  const dl = async (key: string, fn: () => Promise<{ data: Blob }>, filename: string) => {
    setLoading(key);
    try { await triggerDownload(await fn(), filename); }
    catch { alert('Export failed'); }
    finally { setLoading(null); }
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {from && to && (
        <>
          <button
            onClick={() => dl('fabu', () => exportApi.vehicleProfitability(from, to), `FABU-${from}-${to}.xlsx`)}
            disabled={!!loading}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-green-600 hover:bg-green-700 text-white rounded-xl transition shadow-sm disabled:opacity-60">
            {loading === 'fabu' ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
            FABU Excel
          </button>
          <button
            onClick={() => dl('csv', () => exportApi.incomeStatement(from, to), `income-${to}.csv`)}
            disabled={!!loading}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-xl transition shadow-sm disabled:opacity-60">
            {loading === 'csv' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            P&L CSV
          </button>
        </>
      )}
      {driverId && (
        <button
          onClick={() => dl('contract', () => exportApi.driverContract(driverId), `AMASEZERANO-${driverId.slice(0,8)}.docx`)}
          disabled={!!loading}
          className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-indigo-300 hover:bg-indigo-50 text-indigo-700 rounded-xl transition shadow-sm disabled:opacity-60">
          {loading === 'contract' ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
          Contract Word
        </button>
      )}
    </div>
  );
}
