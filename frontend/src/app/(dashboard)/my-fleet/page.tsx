'use client';
/**
 * My Fleet — Fleet Manager + Admin view
 *
 * Features:
 * - List all vehicles in assigned fleet(s) with driver info
 * - Filter by type, status, GPS, date registered
 * - Assign / reassign drivers with full history tracking
 * - Driver assignment history per vehicle (shows each driver, period, expenses, fines)
 * - Export well-designed Excel and PDF
 * - Print vehicle-driver assignment list
 */
import { useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fleetApi, driverApi, vehicleApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { exportExcel, exportPdf, type ExportColumn } from '@/lib/exportUtils';
import { cn, formatDate } from '@/lib/utils';
import {
  Truck, Users, Search, Printer, Wifi, WifiOff,
  UserCheck, User, Download, RefreshCw, Layers,
  X, Check, Clock, History, ChevronDown, ChevronRight,
  FileSpreadsheet, Calendar, AlertTriangle, Wrench,
  Filter,
} from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_STYLE: Record<string, string> = {
  ACTIVE:        'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  AVAILABLE:     'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  MAINTENANCE:   'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  OFFLINE:       'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400',
  OUT_OF_SERVICE:'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  IDLE:          'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300',
};

function Badge({ status }: { status: string }) {
  return (
    <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-semibold', STATUS_STYLE[status] ?? 'bg-gray-100 text-gray-600')}>
      {status.replace(/_/g,' ')}
    </span>
  );
}

function GpsBadge({ installed, hasDevice }: { installed: boolean; hasDevice: boolean }) {
  const active = installed || hasDevice;
  return (
    <span className={cn('flex items-center gap-1 text-[10px] font-semibold',
      active ? 'text-green-600 dark:text-green-400' : 'text-gray-400 dark:text-gray-500')}>
      {active ? <Wifi size={10}/> : <WifiOff size={10}/>}
      {active ? 'GPS' : 'No GPS'}
    </span>
  );
}

// ─── Assign Driver Modal ───────────────────────────────────────────────────────
function AssignDriverModal({
  vehicle, fleetId, onClose,
}: { vehicle: any; fleetId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');

  const { data: driversRaw = [] } = useQuery({
    queryKey: ['drivers-for-assign'],
    queryFn:  () => driverApi.list(),
  });
  const all = (Array.isArray(driversRaw) ? driversRaw : (driversRaw as any)?.data ?? []) as any[];
  const filtered = search
    ? all.filter((d: any) => `${d.user?.firstName} ${d.user?.lastName} ${d.user?.phone ?? ''}`
        .toLowerCase().includes(search.toLowerCase()))
    : all;

  const assign = useMutation({
    mutationFn: (driverId: string | null) =>
      fleetApi.assignDriver(fleetId, vehicle.id, driverId),
    onSuccess: () => {
      toast.success('Driver assignment updated');
      qc.invalidateQueries({ queryKey: ['my-fleets'] });
      qc.invalidateQueries({ queryKey: ['vehicle-history', vehicle.id] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.response?.data?.error ?? 'Failed to assign driver'),
  });

  const currentDriverId = vehicle.currentDriver?.id;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md border border-gray-200 dark:border-gray-700">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b dark:border-gray-700">
          <div>
            <p className="font-bold text-gray-900 dark:text-white">Assign / Reassign Driver</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {vehicle.name} · <span className="font-mono">{vehicle.licensePlate}</span>
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
            <X size={20}/>
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search by name or phone…"
              className="w-full pl-9 pr-4 py-2 border border-gray-200 dark:border-gray-600 rounded-xl text-sm bg-white dark:bg-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300"/>
          </div>

          {/* Remove driver option */}
          {currentDriverId && (
            <button onClick={() => assign.mutate(null)} disabled={assign.isPending}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-900/20 transition text-left">
              <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/40 flex items-center justify-center shrink-0">
                <X size={14} className="text-red-600"/>
              </div>
              <div>
                <p className="text-sm font-medium text-red-700 dark:text-red-400">Remove driver</p>
                <p className="text-xs text-gray-500">
                  {vehicle.currentDriver?.user?.firstName} {vehicle.currentDriver?.user?.lastName}
                </p>
              </div>
            </button>
          )}

          <div className="max-h-64 overflow-y-auto space-y-1">
            {filtered.map((d: any) => {
              const isCurrent = d.id === currentDriverId;
              const isBusy    = !!d.currentVehicleId && d.currentVehicleId !== vehicle.id;
              return (
                <button key={d.id} disabled={assign.isPending}
                  onClick={() => !isBusy && assign.mutate(d.id)}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border transition text-left',
                    isCurrent
                      ? 'border-indigo-300 bg-indigo-50 dark:bg-indigo-900/30 dark:border-indigo-700'
                      : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800',
                    isBusy ? 'opacity-50 cursor-not-allowed' : '',
                  )}>
                  <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center shrink-0">
                    <User size={13} className="text-indigo-600"/>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {d.user?.firstName} {d.user?.lastName}
                    </p>
                    <p className="text-xs text-gray-500">
                      {d.user?.phone ?? '—'} · {d.licenseClass ?? 'No class'}
                    </p>
                  </div>
                  {isCurrent && <Check size={15} className="text-indigo-600 shrink-0"/>}
                  {isBusy && !isCurrent && (
                    <span className="text-[10px] text-orange-600 font-medium shrink-0">On another vehicle</span>
                  )}
                </button>
              );
            })}
            {!filtered.length && (
              <p className="text-center text-gray-400 py-8 text-sm">No drivers found</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Vehicle History Modal ─────────────────────────────────────────────────────
function HistoryModal({ vehicle, onClose }: { vehicle: any; onClose: () => void }) {
  const { data: history = [], isLoading } = useQuery({
    queryKey: ['vehicle-history', vehicle.id],
    queryFn:  () => vehicleApi.assignmentHistory(vehicle.id),
  });

  const records = history as any[];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-2xl border border-gray-200 dark:border-gray-700 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b dark:border-gray-700 shrink-0">
          <div>
            <p className="font-bold text-gray-900 dark:text-white">Assignment History</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {vehicle.name} · <span className="font-mono">{vehicle.licensePlate}</span>
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
            <X size={20}/>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-4 border-indigo-200 border-t-indigo-600"/>
            </div>
          ) : !records.length ? (
            <div className="text-center py-12">
              <History size={36} className="mx-auto text-gray-300 mb-3"/>
              <p className="text-gray-500 text-sm">No assignment history yet</p>
            </div>
          ) : (
            <div className="relative">
              {/* Timeline line */}
              <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-gray-200 dark:bg-gray-700"/>

              <div className="space-y-4 pl-10">
                {records.map((r: any, i: number) => {
                  const isActive = !r.endDate;
                  return (
                    <div key={r.id} className="relative">
                      {/* Circle */}
                      <div className={cn(
                        'absolute -left-10 w-4 h-4 rounded-full border-2 flex items-center justify-center',
                        isActive
                          ? 'bg-green-500 border-green-500'
                          : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-600',
                      )} style={{ top: '10px' }}>
                        {isActive && <div className="w-2 h-2 rounded-full bg-white"/>}
                      </div>

                      <div className={cn(
                        'rounded-xl border p-4 space-y-2',
                        isActive
                          ? 'border-green-200 bg-green-50 dark:bg-green-900/20 dark:border-green-800'
                          : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800',
                      )}>
                        {/* Driver */}
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center shrink-0">
                              <User size={14} className="text-indigo-600"/>
                            </div>
                            <div>
                              <p className="font-semibold text-sm text-gray-900 dark:text-white">
                                {r.driver?.user?.firstName} {r.driver?.user?.lastName}
                              </p>
                              <p className="text-xs text-gray-500">{r.driver?.user?.phone ?? '—'}</p>
                            </div>
                          </div>
                          {isActive && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300 font-semibold">
                              CURRENT
                            </span>
                          )}
                        </div>

                        {/* Period */}
                        <div className="flex items-center gap-4 text-xs text-gray-500">
                          <span className="flex items-center gap-1">
                            <Calendar size={11}/>
                            From: {formatDate(r.startDate)}
                          </span>
                          <span className="flex items-center gap-1">
                            <Calendar size={11}/>
                            To: {r.endDate ? formatDate(r.endDate) : 'Present'}
                          </span>
                        </div>

                        {/* Stats */}
                        {r.stats && (
                          <div className="grid grid-cols-3 gap-2 mt-2">
                            {[
                              { label: 'Expenses', value: `RWF ${Number(r.stats.totalExpenses).toLocaleString()}`, color: 'text-red-600 dark:text-red-400' },
                              { label: 'Fines',    value: `RWF ${Number(r.stats.totalFines).toLocaleString()}`, color: 'text-orange-600 dark:text-orange-400' },
                              { label: 'Count',    value: `${r.stats.expenseCount} records`, color: 'text-gray-600 dark:text-gray-400' },
                            ].map(s => (
                              <div key={s.label} className="bg-white dark:bg-gray-900 rounded-lg px-2 py-1.5 border border-gray-100 dark:border-gray-700">
                                <p className="text-[10px] text-gray-400">{s.label}</p>
                                <p className={cn('text-xs font-bold', s.color)}>{s.value}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Notes */}
                        {r.notes && (
                          <p className="text-xs text-gray-400 italic">{r.notes}</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function MyFleetPage() {
  const { user } = useAuthStore();
  const role     = (user as any)?.role ?? '';
  const isAdmin  = ['SUPER_ADMIN', 'ADMIN'].includes(role);
  const orgName  = (user as any)?.organization?.name ?? 'ARTIC VMS';
  const currency = (user as any)?.organization?.currency ?? 'RWF';

  const [search,       setSearch]       = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterClass,  setFilterClass]  = useState('');
  const [filterGps,    setFilterGps]    = useState('');
  const [selectedFleet, setSelectedFleet] = useState('');
  const [assignModal,  setAssignModal]  = useState<{ vehicle: any; fleetId: string } | null>(null);
  const [historyModal, setHistoryModal] = useState<any | null>(null);

  const { data: fleetsRaw = [], isLoading, refetch } = useQuery({
    queryKey: ['my-fleets'],
    queryFn:  () => isAdmin ? fleetApi.list() : fleetApi.my(),
    refetchInterval: 60000,
  });

  const fleets     = Array.isArray(fleetsRaw) ? fleetsRaw : [];
  const allVehicles: any[] = fleets.flatMap((f: any) =>
    (f.vehicles ?? []).map((v: any) => ({
      ...v,
      _fleetName:  f.name,
      _fleetId:    f.id,
      _fleetColor: f.color ?? '#6366f1',
      _manager:    f.manager,
    }))
  );

  // Filter
  const filtered = allVehicles.filter(v => {
    if (selectedFleet && v._fleetId !== selectedFleet) return false;
    if (filterStatus  && v.status !== filterStatus) return false;
    if (filterClass   && v.vehicleClass !== filterClass) return false;
    if (filterGps === 'yes' && !v.gpsInstalled && !v.gpsDevice) return false;
    if (filterGps === 'no'  && (v.gpsInstalled  ||  v.gpsDevice)) return false;
    if (search) {
      const q = search.toLowerCase();
      return v.name?.toLowerCase().includes(q)
        || v.licensePlate?.toLowerCase().includes(q)
        || `${v.currentDriver?.user?.firstName ?? ''} ${v.currentDriver?.user?.lastName ?? ''}`.toLowerCase().includes(q);
    }
    return true;
  });

  const statusOptions = Array.from(new Set(allVehicles.map(v => v.status as string))).filter(Boolean);
  const classOptions  = Array.from(new Set(allVehicles.map(v => v.vehicleClass as string))).filter(Boolean);

  // ── Excel Export ─────────────────────────────────────────────────────────
  const handleExcel = useCallback(async () => {
    const columns: ExportColumn[] = [
      { header: 'Fleet',          key: 'fleet',         width: 18 },
      { header: 'Plate',          key: 'plate',         width: 12 },
      { header: 'Vehicle',        key: 'vehicle',       width: 24 },
      { header: 'Type',           key: 'type',          width: 12 },
      { header: 'Status',         key: 'status',        width: 14 },
      { header: 'GPS',            key: 'gps',           width: 10 },
      { header: 'Driver',         key: 'driver',        width: 24 },
      { header: 'Phone',          key: 'phone',         width: 14 },
      { header: 'License Class',  key: 'licenseClass',  width: 14 },
      { header: 'Registered',     key: 'registered',    width: 14 },
    ];
    const rows = filtered.map(v => ({
      fleet:       v._fleetName,
      plate:       v.licensePlate,
      vehicle:     v.name,
      type:        v.vehicleClass,
      status:      v.status,
      gps:         v.gpsInstalled || v.gpsDevice ? 'GPS Active' : 'No GPS',
      driver:      v.currentDriver
        ? `${v.currentDriver.user?.firstName} ${v.currentDriver.user?.lastName}`
        : 'Unassigned',
      phone:       v.currentDriver?.user?.phone ?? '—',
      licenseClass: v.currentDriver?.licenseClass ?? '—',
      registered:  v.createdAt?.slice(0, 10) ?? '—',
    }));

    // Route to backend ExcelJS engine for professional output
    try {
      const { exportApi } = await import('@/lib/api');
      const from = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
      const to   = new Date().toISOString().slice(0, 10);
      const r = await exportApi.vehicleProfitability(from, to);
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fleet-report-${to}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Fallback to exportUtils if backend fails
      exportExcel({
        title:    'Fleet Vehicle-Driver Assignment',
        subtitle: `${orgName} · Generated: ${new Date().toLocaleString()}`,
        columns, rows, orgName, currency,
        filename: 'fleet-assignment',
      });
    }
  }, [filtered, orgName, currency]);

  // ── PDF Export ────────────────────────────────────────────────────────────
  const handlePdf = useCallback(async () => {
    const columns: ExportColumn[] = [
      { header: 'Fleet',    key: 'fleet',   width: 18 },
      { header: 'Plate',    key: 'plate',   width: 12 },
      { header: 'Vehicle',  key: 'vehicle', width: 24 },
      { header: 'Type',     key: 'type',    width: 12 },
      { header: 'Status',   key: 'status',  width: 12 },
      { header: 'GPS',      key: 'gps',     width: 10 },
      { header: 'Driver',   key: 'driver',  width: 24 },
      { header: 'Phone',    key: 'phone',   width: 14 },
    ];
    const rows = filtered.map(v => ({
      fleet:   v._fleetName,
      plate:   v.licensePlate,
      vehicle: v.name,
      type:    v.vehicleClass,
      status:  v.status,
      gps:     v.gpsInstalled || v.gpsDevice ? '📡 GPS' : '—',
      driver:  v.currentDriver
        ? `${v.currentDriver.user?.firstName} ${v.currentDriver.user?.lastName}`
        : 'Unassigned',
      phone:   v.currentDriver?.user?.phone ?? '—',
    }));
    // Try to load org logo
    let logoUrl: string | undefined;
    const orgLogoUrl = (user as any)?.organization?.logoUrl;
    if (orgLogoUrl) {
      try {
        const r = await fetch(orgLogoUrl);
        const blob = await r.blob();
        logoUrl = await new Promise<string>(res => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result as string);
          fr.readAsDataURL(blob);
        });
      } catch {}
    }
    await exportPdf({
      title:    'Fleet Vehicle-Driver Assignment',
      subtitle: `${orgName} · ${new Date().toLocaleString()}`,
      columns, rows, orgName, logoUrl, currency,
      filename: 'fleet-assignment',
    });
  }, [filtered, orgName, currency, user]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-indigo-200 border-t-indigo-600"/>
      </div>
    );
  }

  if (!fleets.length) {
    return (
      <div className="text-center py-16">
        <Layers size={48} className="mx-auto text-gray-300 dark:text-gray-600 mb-4"/>
        <h2 className="text-lg font-semibold text-gray-700 dark:text-gray-300">No fleet assigned</h2>
        <p className="text-sm text-gray-500 mt-1">
          {isAdmin
            ? 'Create a fleet and assign a manager from the Vehicles section.'
            : 'Ask your Company Admin to assign a fleet group to you.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {isAdmin ? 'All Fleets' : 'My Fleet'}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-0.5">
            {fleets.length} fleet{fleets.length !== 1 ? 's' : ''} ·{' '}
            {allVehicles.length} vehicles ·{' '}
            {filtered.length} shown
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => refetch()}
            className="p-2 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition"
            title="Refresh">
            <RefreshCw size={16} className="text-gray-500"/>
          </button>
          <button onClick={handleExcel}
            className="flex items-center gap-1.5 px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium rounded-xl transition">
            <FileSpreadsheet size={14}/> Excel
          </button>
          <button onClick={handlePdf}
            className="flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-xl transition">
            <Download size={14}/> PDF
          </button>
          <button onClick={() => window.print()}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition">
            <Printer size={14}/> Print
          </button>
        </div>
      </div>

      {/* ── Fleet tabs ───────────────────────────────────────────────────── */}
      {fleets.length > 1 && (
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setSelectedFleet('')}
            className={cn('px-4 py-1.5 rounded-full text-sm font-medium border transition',
              !selectedFleet
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-indigo-400')}>
            All ({allVehicles.length})
          </button>
          {fleets.map((f: any) => (
            <button key={f.id} onClick={() => setSelectedFleet(f.id)}
              className={cn('px-4 py-1.5 rounded-full text-sm font-medium border transition',
                selectedFleet === f.id
                  ? 'text-white border-transparent'
                  : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-indigo-400')}
              style={selectedFleet === f.id ? { background: f.color ?? '#6366f1' } : {}}>
              {f.name} ({f.vehicles?.length ?? 0})
            </button>
          ))}
        </div>
      )}

      {/* ── Filters ──────────────────────────────────────────────────────── */}
      <div className="flex gap-2 flex-wrap items-center">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search vehicle or driver…"
            className="pl-9 pr-4 py-2 border border-gray-200 dark:border-gray-700 rounded-xl text-sm bg-white dark:bg-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300 w-56"/>
        </div>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
          className="border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300">
          <option value="">All statuses</option>
          {statusOptions.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={filterClass} onChange={e => setFilterClass(e.target.value)}
          className="border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300">
          <option value="">All types</option>
          {classOptions.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={filterGps} onChange={e => setFilterGps(e.target.value)}
          className="border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300">
          <option value="">GPS: all</option>
          <option value="yes">GPS installed</option>
          <option value="no">No GPS</option>
        </select>
        {(search || filterStatus || filterClass || filterGps) && (
          <button onClick={() => { setSearch(''); setFilterStatus(''); setFilterClass(''); setFilterGps(''); }}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-red-500 dark:text-gray-400 dark:hover:text-red-400 px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-red-200 transition">
            <X size={12}/> Clear
          </button>
        )}
      </div>

      {/* ── Summary cards ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total vehicles', value: allVehicles.length,            icon: Truck,     color: 'text-blue-600 dark:text-blue-400' },
          { label: 'With GPS',       value: allVehicles.filter(v => v.gpsInstalled || v.gpsDevice).length, icon: Wifi, color: 'text-green-600 dark:text-green-400' },
          { label: 'No GPS',         value: allVehicles.filter(v => !v.gpsInstalled && !v.gpsDevice).length, icon: WifiOff, color: 'text-gray-500 dark:text-gray-400' },
          { label: 'With driver',    value: allVehicles.filter(v => !!v.currentDriver).length, icon: UserCheck, color: 'text-indigo-600 dark:text-indigo-400' },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3 flex items-center gap-3">
            <Icon size={22} className={color}/>
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
              <p className={cn('text-xl font-bold', color)}>{value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ── Vehicle table ─────────────────────────────────────────────────── */}
      <div id="fleet-print" className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
        {/* Print header (screen-hidden) */}
        <div className="hidden print:block p-6 border-b">
          <h1 className="text-2xl font-black text-gray-900">{orgName}</h1>
          <p className="text-gray-600 mt-0.5">Fleet Vehicle-Driver Assignment · {new Date().toLocaleDateString()}</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
              <tr>
                {['#','Fleet','Plate','Vehicle','Type','Status','GPS','Driver','Phone',''].map(h => (
                  <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {filtered.map((v, i) => (
                <tr key={v.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition">
                  <td className="px-3 py-2.5 text-gray-400 text-xs">{i + 1}</td>
                  <td className="px-3 py-2.5">
                    <span className="text-[10px] px-2 py-0.5 rounded-full text-white font-medium"
                      style={{ background: v._fleetColor }}>
                      {v._fleetName}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-mono font-bold text-xs text-gray-900 dark:text-white">
                      {v.licensePlate}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-medium text-gray-800 dark:text-gray-200 max-w-[160px] truncate">
                    {v.name}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-gray-500 dark:text-gray-400">{v.vehicleClass}</td>
                  <td className="px-3 py-2.5"><Badge status={v.status}/></td>
                  <td className="px-3 py-2.5">
                    <GpsBadge installed={v.gpsInstalled} hasDevice={!!v.gpsDevice}/>
                  </td>
                  <td className="px-3 py-2.5">
                    {v.currentDriver ? (
                      <div className="flex items-center gap-1.5">
                        <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center shrink-0">
                          <User size={11} className="text-indigo-600"/>
                        </div>
                        <span className="text-xs font-medium text-gray-800 dark:text-gray-200 max-w-[130px] truncate">
                          {v.currentDriver.user?.firstName} {v.currentDriver.user?.lastName}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400 italic">Unassigned</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-gray-500 dark:text-gray-400">
                    {v.currentDriver?.user?.phone ?? '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1 no-print">
                      <button onClick={() => setAssignModal({ vehicle: v, fleetId: v._fleetId })}
                        className="flex items-center gap-1 text-[11px] px-2 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 rounded-lg transition font-medium">
                        <UserCheck size={11}/> Assign
                      </button>
                      <button onClick={() => setHistoryModal(v)}
                        className="flex items-center gap-1 text-[11px] px-2 py-1.5 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300 rounded-lg transition">
                        <History size={11}/> History
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={10} className="text-center py-14 text-gray-400 dark:text-gray-500">
                    <Truck size={36} className="mx-auto mb-2 opacity-30"/>
                    <p>No vehicles match the filters</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Print footer (screen-hidden) */}
        <div className="hidden print:block p-4 border-t text-xs text-gray-400 text-center">
          ARTIC VMS Fleet Report · {orgName} · {new Date().toLocaleString()}
          <br/>
          Fleet Manager: ______________________ &nbsp;&nbsp; Company Admin: ______________________
        </div>
      </div>

      {/* Modals */}
      {assignModal && (
        <AssignDriverModal
          vehicle={assignModal.vehicle}
          fleetId={assignModal.fleetId}
          onClose={() => setAssignModal(null)}
        />
      )}
      {historyModal && (
        <HistoryModal
          vehicle={historyModal}
          onClose={() => setHistoryModal(null)}
        />
      )}

      <style jsx global>{`
        @media print {
          body * { visibility: hidden; }
          #fleet-print, #fleet-print * { visibility: visible; }
          #fleet-print { position: absolute; left: 0; top: 0; width: 100%; font-size: 10px; }
          .no-print { display: none !important; }
        }
      `}</style>
    </div>
  );
}
