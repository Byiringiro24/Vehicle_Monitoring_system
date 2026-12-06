/**
 * ARTIC VMS — Professional Report Export Service
 *
 * Generates branded Excel (.xlsx), Word (.docx), and CSV files.
 * Every format uses the same company profile and colour scheme.
 *
 * Documents produced:
 *  1. Daily Collection Report    (AUTOEARN format)
 *  2. Vehicle Profitability      (FABU format)
 *  3. Income Statement / P&L     (CSV + Excel)
 *  4. Driver Payment History
 *  5. AMASEZERANO Contract       (DOCX)
 *  6. Investor Agreement         (DOCX)
 *  7. Weekly / Monthly Summary   (Excel)
 *
 * References:
 *   - docs/business docs/AUTOEARN BY VALQUOR DAILY REPORT.docx
 *   - docs/business docs/FABU.xlsx
 *   - docs/contract_text.txt
 *   - tools/ARTIC_VMS_Trilingual_Contracts_and_Investor_Agreement.docx
 */

import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType, PageOrientation, ShadingType, BorderStyle, AlignmentType, HeadingLevel, UnderlineType } from 'docx';
import { prisma } from '../config/database';
import path from 'path';
import fs from 'fs';

// ── Company profile (single source of truth) ─────────────────────────────────
const C = {
  name:    'ValQuor Ltd / ARTIC VMS',
  short:   'ARTIC VMS',
  tagline: 'Fleet & Financial Intelligence System',
  tin:     'TIN: 109-884-210',
  address: 'Nyarugenge, Kigali, Rwanda',
  phone:   '+250 788 000 000',
  email:   'reports@articvms.rw',
  website: 'https://articvms.ddnsgeek.com',
  // Hex colours (no #)
  navy:    '0F2942',
  navyMid: '1E3A5F',
  blue:    '0284C7',
  emerald: '059669',
  red:     'DC2626',
  amber:   'D97706',
  slate:   'F8FAFC',
  zebra:   'F1F5F9',
  border:  'CBD5E1',
  white:   'FFFFFF',
};

function logoBuffer(): Buffer | null {
  const p = path.join(process.cwd(), 'public', 'logo.png');
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
}

// ── EXCEL helpers ─────────────────────────────────────────────────────────────

function applyHeaderBanner(ws: ExcelJS.Worksheet, cols: number, title: string, period: string) {
  // Row 1: Company banner
  ws.mergeCells(1, 1, 1, cols);
  const r1 = ws.getCell(1, 1);
  r1.value = `${C.short.toUpperCase()}  —  ${C.tagline.toUpperCase()}  |  ${C.address}  •  ${C.tin}  •  ${C.phone}`;
  r1.font  = { name: 'Calibri', size: 11, bold: true, color: { argb: `FF${C.white}` } };
  r1.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.navy}` } };
  r1.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(1).height = 26;

  // Row 2: Sub-info
  ws.mergeCells(2, 1, 2, cols);
  const r2 = ws.getCell(2, 1);
  r2.value = `${C.name}  •  ${C.email}  •  ${C.website}`;
  r2.font  = { name: 'Calibri', size: 9, color: { argb: 'FFBAE6FD' } };
  r2.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.navyMid}` } };
  r2.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(2).height = 18;

  // Row 3: blank separator
  ws.getRow(3).height = 8;

  // Row 4: Report title + period
  ws.mergeCells(4, 1, 4, Math.max(cols - 2, 1));
  const r4 = ws.getCell(4, 1);
  r4.value = title;
  r4.font  = { name: 'Calibri', size: 13, bold: true, color: { argb: `FF${C.navy}` } };
  r4.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.slate}` } };
  r4.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(4).height = 22;

  // Row 4 right: period + generated
  if (cols >= 3) {
    ws.mergeCells(4, cols - 1, 4, cols);
    const r4r = ws.getCell(4, cols - 1);
    r4r.value = `Period: ${period}  |  Generated: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    r4r.font  = { name: 'Calibri', size: 9, color: { argb: `FF${C.navyMid}` } };
    r4r.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.slate}` } };
    r4r.alignment = { horizontal: 'right', vertical: 'middle' };
  }

  // Row 5: blank
  ws.getRow(5).height = 6;
}

function applyColumnHeaders(ws: ExcelJS.Worksheet, row: number, headers: string[]) {
  const r = ws.getRow(row);
  r.height = 24;
  headers.forEach((h, i) => {
    const c = r.getCell(i + 1);
    c.value = h;
    c.font  = { name: 'Calibri', size: 10, bold: true, color: { argb: `FF${C.white}` } };
    c.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.blue}` } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = {
      top:    { style: 'thin', color: { argb: `FF${C.navy}` } },
      bottom: { style: 'thin', color: { argb: `FF${C.navy}` } },
      left:   { style: 'thin', color: { argb: `FF${C.navy}` } },
      right:  { style: 'thin', color: { argb: `FF${C.navy}` } },
    };
  });
}

function writeDataRows(ws: ExcelJS.Worksheet, startRow: number, rows: (string | number | null)[][]) {
  rows.forEach((rowVals, rIdx) => {
    const excelRow = ws.getRow(startRow + rIdx);
    excelRow.height = 20;
    const bgHex = rIdx % 2 === 1 ? C.zebra : C.white;

    rowVals.forEach((val, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      cell.value = val as ExcelJS.CellValue;
      cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bgHex}` } };
      cell.border = {
        top:    { style: 'thin', color: { argb: `FF${C.border}` } },
        bottom: { style: 'thin', color: { argb: `FF${C.border}` } },
        left:   { style: 'thin', color: { argb: `FF${C.border}` } },
        right:  { style: 'thin', color: { argb: `FF${C.border}` } },
      };
      const isNum = typeof val === 'number';
      const isNeg = isNum && val < 0;
      cell.font = {
        name: 'Calibri', size: 10,
        bold: cIdx === 0 || isNeg,
        color: { argb: isNeg ? `FF${C.red}` : 'FF0F172A' },
      };
      if (isNum) {
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });
}

function writeTotalsRow(ws: ExcelJS.Worksheet, row: number, vals: (string | number | null)[]) {
  const r = ws.getRow(row);
  r.height = 22;
  vals.forEach((val, i) => {
    const c = r.getCell(i + 1);
    c.value = val as ExcelJS.CellValue;
    c.font  = { name: 'Calibri', size: 10, bold: true, color: { argb: `FF${C.white}` } };
    c.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.navy}` } };
    c.numFmt = '#,##0';
    c.alignment = { horizontal: typeof val === 'number' ? 'right' : 'left', vertical: 'middle' };
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. DAILY COLLECTION REPORT  (AUTOEARN format)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateDailyCollectionExcel(orgId: string, date: string): Promise<Buffer> {
  const targetDate = new Date(date);
  targetDate.setHours(0, 0, 0, 0);

  const drivers = await (prisma.motoDriver as any).findMany({
    where: { organizationId: orgId, status: 'ACTIVE' },
    include: {
      payments: {
        where: { date: targetDate },
        take: 1,
      },
    },
    orderBy: { plateNumber: 'asc' },
  });

  const garage = await (prisma.garageExpense as any).findMany({
    where: { organizationId: orgId, date: { gte: targetDate, lt: new Date(targetDate.getTime() + 86400000) } },
    orderBy: { createdAt: 'asc' },
  });

  const fines = await (prisma.motoFine as any).findMany({
    where: { organizationId: orgId, fineDate: { gte: targetDate, lt: new Date(targetDate.getTime() + 86400000) } },
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = C.name;
  wb.created = new Date();

  const dateLabel = new Date(date).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  // ── Sheet 1: Driver Payments ──────────────────────────────────────────────
  const ws1 = wb.addWorksheet('Driver Payments');
  const headers = ['#', 'Driver Name', 'Phone', 'Plate', 'Daily Rate', 'Paid', 'Via Phone', 'Via Cash', 'Difference', 'Debt After', 'Status', 'Notes'];
  applyHeaderBanner(ws1, headers.length, 'AUTOEARN DAILY COLLECTION REPORT', dateLabel);
  applyColumnHeaders(ws1, 6, headers);

  let totalExpected = 0, totalPaid = 0;
  const rows: (string | number | null)[][] = drivers.map((d: any, i: number) => {
    const pay = d.payments[0];
    const paid = pay?.paidAmount ?? 0;
    const rate = d.dailyRate ?? 6000;
    const diff = paid - rate;
    totalExpected += rate;
    totalPaid += paid;
    return [
      i + 1,
      `${d.firstName} ${d.lastName}`,
      d.phone,
      d.plateNumber ?? '—',
      rate,
      paid,
      pay?.paidViaPhone ?? 0,
      pay?.paidViaCash ?? 0,
      diff,
      d.totalDebt ?? 0,
      pay ? (paid >= rate ? 'PAID' : paid > 0 ? 'PARTIAL' : 'DEBT') : 'NOT RECORDED',
      pay?.notes ?? '',
    ];
  });

  writeDataRows(ws1, 7, rows);
  writeTotalsRow(ws1, 7 + rows.length + 1, [
    'TOTALS', '', '', '', totalExpected, totalPaid, null, null, totalPaid - totalExpected, null, null, '',
  ]);

  // Summary box
  const sumRow = 7 + rows.length + 3;
  ws1.mergeCells(sumRow, 1, sumRow, 4);
  ws1.getCell(sumRow, 1).value = `Total drivers: ${drivers.length}  |  Paid: ${rows.filter((r: any) => r[10] === 'PAID').length}  |  Debt: ${rows.filter((r: any) => r[10] === 'DEBT').length}  |  Collection rate: ${totalExpected > 0 ? Math.round((totalPaid / totalExpected) * 100) : 0}%`;
  ws1.getCell(sumRow, 1).font = { name: 'Calibri', size: 10, bold: true };

  ws1.columns = headers.map((_, i) => ({ width: [4, 22, 14, 12, 12, 12, 12, 12, 12, 12, 14, 20][i] }));

  // ── Sheet 2: Garage Expenses ──────────────────────────────────────────────
  const ws2 = wb.addWorksheet('Garage Expenses');
  const gHeaders = ['#', 'Date', 'Plate', 'Product / Description', 'Category', 'Amount (RWF)', 'Recorded By'];
  applyHeaderBanner(ws2, gHeaders.length, 'GARAGE EXPENSES', dateLabel);
  applyColumnHeaders(ws2, 6, gHeaders);

  const gRows = garage.map((g: any, i: number) => [
    i + 1,
    new Date(g.date).toLocaleDateString(),
    g.plateNumber ?? '—',
    g.product,
    g.category,
    g.amount,
    g.recordedBy ?? '—',
  ]);
  writeDataRows(ws2, 7, gRows.length ? gRows : [['No garage expenses for this date', '', '', '', '', 0, '']]);
  if (gRows.length) {
    writeTotalsRow(ws2, 7 + gRows.length + 1, ['TOTAL', '', '', '', '', gRows.reduce((s: number, r: any) => s + (r[5] as number), 0), '']);
  }
  ws2.columns = gHeaders.map((_, i) => ({ width: [4, 14, 12, 30, 16, 14, 16][i] }));

  // ── Sheet 3: Fines ────────────────────────────────────────────────────────
  const ws3 = wb.addWorksheet('Fines');
  const fHeaders = ['#', 'Date', 'Plate', 'Reason', 'Amount (RWF)', 'Paid By Driver', 'Recovered'];
  applyHeaderBanner(ws3, fHeaders.length, 'TRAFFIC FINES', dateLabel);
  applyColumnHeaders(ws3, 6, fHeaders);

  const fRows = fines.map((f: any, i: number) => [
    i + 1,
    new Date(f.fineDate).toLocaleDateString(),
    f.plateNumber,
    f.reason,
    f.amount,
    f.paidByDriver ? 'Yes' : 'No',
    f.recovered ? 'Yes' : 'No',
  ]);
  writeDataRows(ws3, 7, fRows.length ? fRows : [['No fines for this date', '', '', '', 0, '', '']]);
  if (fRows.length) {
    writeTotalsRow(ws3, 7 + fRows.length + 1, ['TOTAL', '', '', '', fRows.reduce((s: number, r: any) => s + (r[4] as number), 0), '', '']);
  }
  ws3.columns = fHeaders.map((_, i) => ({ width: [4, 14, 12, 24, 14, 14, 12][i] }));

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. VEHICLE PROFITABILITY (FABU format — per vehicle P&L)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateVehicleProfitabilityExcel(orgId: string, from: string, to: string): Promise<Buffer> {
  const fromDate = new Date(from);
  const toDate   = new Date(to);
  const period   = `${from} to ${to}`;

  // Get vehicle income (moto daily payments + vehicle contracts)
  const motoDrivers = await (prisma.motoDriver as any).findMany({
    where: { organizationId: orgId },
    select: { plateNumber: true, bikeModel: true, firstName: true, lastName: true },
  });

  const plateSet = new Set(motoDrivers.map((d: any) => d.plateNumber).filter(Boolean));

  // Payments per plate
  const paymentAgg = await (prisma.dailyPayment as any).groupBy({
    by: ['plateNumber'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { paidAmount: true },
  });
  const incomeByPlate: Record<string, number> = {};
  for (const p of paymentAgg) {
    incomeByPlate[p.plateNumber] = p._sum.paidAmount ?? 0;
  }

  // Expenses per plate (garage)
  const garageAgg = await (prisma.garageExpense as any).groupBy({
    by: ['plateNumber'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
  });
  const expenseByPlate: Record<string, number> = {};
  for (const g of garageAgg) {
    if (g.plateNumber) expenseByPlate[g.plateNumber] = g._sum.amount ?? 0;
  }

  // Fines per plate
  const fineAgg = await (prisma.motoFine as any).groupBy({
    by: ['plateNumber'],
    where: { organizationId: orgId, fineDate: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
  });
  const fineByPlate: Record<string, number> = {};
  for (const f of fineAgg) fineByPlate[f.plateNumber] = f._sum.amount ?? 0;

  // Also get main vehicle expenses
  const vehicles = await prisma.vehicle.findMany({
    where: { organizationId: orgId },
    select: { id: true, name: true, licensePlate: true },
  });
  const vehicleExpAgg = await prisma.vehicleExpense.groupBy({
    by: ['vehicleId'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
  });
  const vehicleById: Record<string, number> = {};
  for (const e of vehicleExpAgg) vehicleById[e.vehicleId] = e._sum.amount ?? 0;

  const wb = new ExcelJS.Workbook();
  wb.creator = C.name;
  wb.created = new Date();

  // ── Sheet 1: Moto Vehicle Profitability (FABU grid) ───────────────────────
  const ws1 = wb.addWorksheet('Vehicle Profitability');
  const headers = ['Plate', 'Vehicle / Model', 'Driver', 'Income (RWF)', 'Expenses (RWF)', 'Fines (RWF)', 'Net Profit (RWF)', 'Margin (%)'];
  applyHeaderBanner(ws1, headers.length, 'VEHICLE PROFITABILITY REPORT', period);
  applyColumnHeaders(ws1, 6, headers);

  const motoRows: (string | number | null)[][] = Array.from(plateSet).map((plate: any) => {
    const driver = motoDrivers.find((d: any) => d.plateNumber === plate);
    const inc  = incomeByPlate[plate] ?? 0;
    const exp  = (expenseByPlate[plate] ?? 0) + (fineByPlate[plate] ?? 0);
    const fine = fineByPlate[plate] ?? 0;
    const net  = inc - exp;
    const margin = inc > 0 ? Math.round((net / inc) * 100) : 0;
    return [
      plate,
      driver?.bikeModel ?? '—',
      driver ? `${driver.firstName} ${driver.lastName}` : '—',
      inc, expenseByPlate[plate] ?? 0, fine, net, margin,
    ];
  });

  if (motoRows.length === 0) {
    motoRows.push(['No motorcycle vehicles in this period', '—', '—', 0, 0, 0, 0, 0]);
  }

  writeDataRows(ws1, 7, motoRows);
  const tInc  = motoRows.reduce((s, r) => s + (r[3] as number || 0), 0);
  const tExp  = motoRows.reduce((s, r) => s + (r[4] as number || 0), 0);
  const tFine = motoRows.reduce((s, r) => s + (r[5] as number || 0), 0);
  const tNet  = tInc - tExp - tFine;
  writeTotalsRow(ws1, 7 + motoRows.length + 1, [
    'GRAND TOTAL', '', '', tInc, tExp, tFine, tNet, tInc > 0 ? Math.round((tNet / tInc) * 100) : 0,
  ]);
  ws1.columns = headers.map((_, i) => ({ width: [14, 18, 20, 16, 16, 14, 16, 12][i] }));

  // ── Sheet 2: Monthly Daily Grid (FABU-style) ──────────────────────────────
  // Builds the grid: rows = vehicles, cols = days of the period
  const ws2 = wb.addWorksheet('Daily Grid');
  const days: Date[] = [];
  for (let d = new Date(fromDate); d <= toDate; d = new Date(d.getTime() + 86400000)) {
    days.push(new Date(d));
  }

  const gridHeaders = ['Plate / Vehicle', ...days.map(d => d.getDate().toString()), 'TOTAL'];
  applyHeaderBanner(ws2, gridHeaders.length, `DAILY PAYMENT GRID — ${new Date(from).toLocaleString('default', { month: 'long', year: 'numeric' }).toUpperCase()}`, period);
  applyColumnHeaders(ws2, 6, gridHeaders);

  // Fetch all payments in period
  const allPayments = await (prisma.dailyPayment as any).findMany({
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    select: { plateNumber: true, date: true, paidAmount: true },
  });
  const payMap: Record<string, Record<string, number>> = {};
  for (const p of allPayments) {
    const plate = p.plateNumber;
    const day   = new Date(p.date).getDate().toString();
    if (!payMap[plate]) payMap[plate] = {};
    payMap[plate][day] = (payMap[plate][day] ?? 0) + p.paidAmount;
  }

  const gridRows: (string | number)[][] = Array.from(plateSet).map((plate: any) => {
    const driver = motoDrivers.find((d: any) => d.plateNumber === plate);
    const label  = `${plate} — ${driver?.bikeModel ?? 'Moto'}`;
    const dayVals = days.map(d => payMap[plate]?.[d.getDate().toString()] ?? 0);
    const rowTotal = dayVals.reduce((s, v) => s + v, 0);
    return [label, ...dayVals, rowTotal];
  });

  writeDataRows(ws2, 7, gridRows.length ? gridRows : [['No data', ...days.map(() => 0), 0]]);

  // Day totals row
  const dayTotals = days.map((_, di) => gridRows.reduce((s, r) => s + (r[1 + di] as number || 0), 0));
  writeTotalsRow(ws2, 7 + gridRows.length + 1, ['TOTAL BY DAY', ...dayTotals, dayTotals.reduce((s, v) => s + v, 0)]);

  ws2.columns = gridHeaders.map((_, i) => ({ width: i === 0 ? 28 : 6 }));

  // ── Sheet 3: Vehicle Summary (main vehicles) ──────────────────────────────
  const ws3 = wb.addWorksheet('Vehicle Summary');
  const vs_headers = ['Plate', 'Vehicle Name', 'Expenses (RWF)', 'Net'];
  applyHeaderBanner(ws3, vs_headers.length, 'MAIN FLEET EXPENSES', period);
  applyColumnHeaders(ws3, 6, vs_headers);

  const vs_rows = vehicles.map(v => {
    const exp = vehicleById[v.id] ?? 0;
    return [v.licensePlate, v.name, exp, -exp];
  });

  writeDataRows(ws3, 7, vs_rows.length ? vs_rows : [['No main vehicles', '—', 0, 0]]);
  writeTotalsRow(ws3, 7 + vs_rows.length + 1, [
    'TOTAL', '',
    vs_rows.reduce((s, r) => s + (r[2] as number || 0), 0),
    vs_rows.reduce((s, r) => s + (r[3] as number || 0), 0),
  ]);
  ws3.columns = [{ width: 14 }, { width: 24 }, { width: 16 }, { width: 16 }];

  // ── Sheet 4: Daily Audit Log ───────────────────────────────────────────────
  const ws4 = wb.addWorksheet('Daily Audit Log');
  const al_headers = ['Date', 'Day', 'Total Collected (RWF)', 'Vehicles Paid', 'Not Recorded'];
  applyHeaderBanner(ws4, al_headers.length, 'DAILY AUDIT LOG', period);
  applyColumnHeaders(ws4, 6, al_headers);

  const auditRows = days.map(d => {
    const dayKey = d.getDate().toString();
    const dayTotal = Array.from(plateSet as Set<string>).reduce((s: number, plate: any) => s + (payMap[plate]?.[dayKey] ?? 0), 0);
    const paidCount = Array.from(plateSet as Set<string>).filter((plate: any) => (payMap[plate]?.[dayKey] ?? 0) > 0).length;
    const notRec    = (plateSet as Set<string>).size - paidCount;
    return [
      d.toLocaleDateString('en-US'),
      d.toLocaleDateString('en-US', { weekday: 'long' }),
      dayTotal,
      paidCount,
      notRec,
    ];
  });
  writeDataRows(ws4, 7, auditRows);
  ws4.columns = [{ width: 14 }, { width: 14 }, { width: 20 }, { width: 14 }, { width: 14 }];

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. INCOME STATEMENT / P&L
// ═══════════════════════════════════════════════════════════════════════════
export async function generateIncomeStatementCsv(orgId: string, from: string, to: string): Promise<string> {
  const fromDate = new Date(from);
  const toDate   = new Date(to);

  const incAgg  = await prisma.cashFlow.aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { amount: true } });
  const expAgg  = await prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { amount: true } });

  const revenue  = incAgg._sum.amount   ?? 0;
  const expenses = expAgg._sum.amount   ?? 0;
  const gross    = revenue - expenses;

  // Add moto payments as income
  const motoInc = await (prisma.dailyPayment as any).aggregate({
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { paidAmount: true },
  });
  const totalRevenue = revenue + (motoInc._sum?.paidAmount ?? 0);
  const netProfit = totalRevenue - expenses;

  const rows = [
    ['From', 'To', 'Revenue', 'TotalExpenses', 'GrossProfit', 'NetProfit'],
    [from, to, totalRevenue, expenses, gross, netProfit],
  ];
  return rows.map(r => r.map(v => `"${v}"`).join(',')).join('\n');
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. AMASEZERANO CONTRACT (Word .docx)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateAmasezeranoDocx(driverId: string, orgName: string): Promise<Buffer> {
  const driver = await (prisma.motoDriver as any).findUnique({ where: { id: driverId } });
  if (!driver) throw new Error('Driver not found');

  const today = new Date().toLocaleDateString('fr-RW', { year: 'numeric', month: 'long', day: 'numeric' });

  function bold(text: string) {
    return new TextRun({ text, bold: true, size: 24, font: 'Times New Roman' });
  }
  function normal(text: string) {
    return new TextRun({ text, size: 24, font: 'Times New Roman' });
  }
  function underlined(text: string) {
    return new TextRun({ text, underline: { type: UnderlineType.SINGLE }, size: 24, font: 'Times New Roman' });
  }

  function articleParagraph(num: string, title: string, body: string[]) {
    return [
      new Paragraph({ spacing: { before: 200, after: 80 }, children: [bold(`${num}. ${title}`)] }),
      ...body.map(line => new Paragraph({ spacing: { before: 60, after: 60 }, children: [normal(`• ${line}`)] })),
    ];
  }

  function sigLine(label: string, name: string) {
    return new TableCell({
      borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
      children: [
        new Paragraph({ children: [bold(label)] }),
        new Paragraph({ spacing: { before: 300 }, children: [normal('Izina: '), underlined(name)] }),
        new Paragraph({ children: [normal('Umukono: ____________________________')] }),
        new Paragraph({ children: [normal(`Itariki: ${today}`)] }),
      ],
    });
  }

  const doc = new Document({
    sections: [{
      properties: {},
      children: [
        // Header
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 100 },
          children: [
            bold(orgName.toUpperCase()),
            new TextRun({ text: '\n', break: 1 }),
            bold('AMASEZERANO YO GUKORESHA MOTO Y\'AMASHANYARAZI'),
          ],
          heading: HeadingLevel.HEADING_1,
        }),
        new Paragraph({ alignment: AlignmentType.CENTER, children: [normal(`Yakozwe ku itariki: ${today}`)] }),
        new Paragraph({ children: [] }),

        // Parties
        new Paragraph({ spacing: { before: 200 }, children: [bold('Hagati ya:')] }),
        new Paragraph({ children: [
          bold('1. '), normal(`${orgName}`), normal(', yihagarariwe na '), bold('INEMA DIVINE (Operations Assistant)'),
          normal(', yitwa muri aya masezerano '), bold('"Nyir\'ikinyabiziga"'),
        ]}),
        new Paragraph({ children: [] }),
        new Paragraph({ children: [
          bold('2. '), underlined(`${driver.firstName} ${driver.lastName}`),
          normal(', ufite Indangamuntu No. '), underlined(driver.nationalId ?? '___________________'),
          normal(', Telefoni: '), underlined(driver.phone ?? '___________________'),
          normal(', Aderesi: '), underlined(driver.address ?? '___________________'),
          normal(', yitwa muri aya masezerano '), bold('"Umushoferi"'),
        ]}),
        new Paragraph({ children: [] }),

        // Articles
        ...articleParagraph('1', 'INTEGO Y\'AMASEZERANO',
          [`Nyir'ikinyabiziga aha Umushoferi moto y'amashanyarazi (${driver.bikeModel ?? 'SPIRO M'}) ifite Plaki ${driver.plateNumber ?? '___________'} ngo ayikoreshe mu bikorwa byo gutwara abantu gusa ku nyungu.`]
        ),
        ...articleParagraph('2', 'UBWISHYU BWA BURI MUNSI', [
          `Umushoferi azajya yishyura RWF ${(driver.dailyRate ?? 6000).toLocaleString()} buri munsi cyangwa RWF ${(driver.weeklyRate ?? 42000).toLocaleString()} iminsi 6 mu cyumweru.`,
          'Ubwishyu bugomba gukorwa buri munsi mbere ya saa tatu z\'ijoro (21:00), hakoreshejwe amafaranga mu ntoki cyangwa Mobile Money.',
          'Kudatanga ubwishyu nta mpamvu zifatika bituma amasezerano ahagarikwa kandi moto igasubizwa.',
        ]),
        ...articleParagraph('3', 'GUSANA NO KUBUNGABUNGA', [
          'Umushoferi agomba gutangaza ako kanya iyo moto yangiritse.',
          'Nta wemerewe gusimbuza ibice bya moto utabiherewe uburenganzira.',
          'Umushoferi agomba kwiyishyurira kontervisiyon za polisi n\'andi makosa yose yakorewe mu muhanda.',
        ]),
        ...articleParagraph('4', 'IMIKORESHEREZE YA MOTO', [
          'Moto izakoreshwa mu gutwara abantu gusa kandi mu gihugu cy\'u Rwanda.',
          'Moto ntigomba gutizwa cyangwa gutangirwa undi muntu atabiherewe uburenganzira.',
        ]),
        ...articleParagraph('5', 'IGIHE CY\'AMASEZERANO N\'ISESWA', [
          `Ayamasezerano atangiye kuva ku itariki ya ${driver.bikeAssignedAt ? new Date(driver.bikeAssignedAt).toLocaleDateString('fr-RW') : today}.`,
          'Umushoferi ashobora guhagarika aya masezerano yanditse mbere y\'iminsi 7.',
          'Nyir\'ikinyabiziga ashobora guhagarika amasezerano ako kanya mu gihe Umushoferi yarenze ku mategeko cyangwa atishyura ku gihe.',
        ]),
        ...articleParagraph('6', 'GUSUBIZA MOTO', [
          'Iyo amasezerano arangiye, Umushoferi agomba gusubiza moto iri mu buryo bwiza.',
          'Umushoferi usheshe amasezerano agomba no gusubiza umwenda w\'akazi (jule).',
        ]),
        ...articleParagraph('7', 'UBURYO BWO GUKEMURA IMPAKA', [
          'Impaka zose zizakemurwa mu bwumvikane, naho bidashobotse zikajyanwa mu buyobozi bw\'inzego z\'ibanze cyangwa inkiko z\'igihugu.',
        ]),

        // Important note
        new Paragraph({ spacing: { before: 300 } }),
        new Paragraph({
          border: { top: { style: BorderStyle.SINGLE, size: 6 }, bottom: { style: BorderStyle.SINGLE, size: 6 } },
          children: [bold('AYA MASEZERANO KU MUGEREKA HAJYAHO: KOPI Y\'INDANGAMUNTU + KOPI Y\'URUHUSHYA RWO GUTWARA IBINYABIZIGA KATEGORI B.')],
        }),

        // Referrals
        new Paragraph({ spacing: { before: 200 }, children: [bold('ABAHAMYA (Contract Witnesses):')] }),
        new Paragraph({ children: [
          normal('1. '), underlined(driver.referral1Name ?? '______________________'),
          normal('  Tel: '), underlined(driver.referral1Phone ?? '______________________'),
        ]}),
        new Paragraph({ children: [
          normal('2. '), underlined(driver.referral2Name ?? '______________________'),
          normal('  Tel: '), underlined(driver.referral2Phone ?? '______________________'),
        ]}),

        // Signatures
        new Paragraph({ spacing: { before: 400 } }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                sigLine(`Ku ruhande rw' ${orgName}`, 'INEMA DIVINE (Operations Assistant)'),
                sigLine('Ku ruhande rw\' Umushoferi', `${driver.firstName} ${driver.lastName}`),
              ],
            }),
          ],
        }),
      ],
    }],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. INVESTOR AGREEMENT (Word .docx)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateInvestorAgreementDocx(
  investorName: string, investorId: string, investorPhone: string,
  vehiclePlate: string, vehicleModel: string,
  agreedAmount: number, managementFeePercent: number,
  startDate: string, orgName: string
): Promise<Buffer> {
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  function bold(t: string) { return new TextRun({ text: t, bold: true, size: 24, font: 'Times New Roman' }); }
  function normal(t: string) { return new TextRun({ text: t, size: 24, font: 'Times New Roman' }); }
  function underlined(t: string) { return new TextRun({ text: t, underline: { type: UnderlineType.SINGLE }, size: 24, font: 'Times New Roman' }); }

  const doc = new Document({
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.PORTRAIT } } },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          heading: HeadingLevel.HEADING_1,
          children: [bold(orgName.toUpperCase())],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [bold('VEHICLE MANAGEMENT INVESTOR AGREEMENT')],
        }),
        new Paragraph({ alignment: AlignmentType.CENTER, children: [normal(`Date: ${today}`)] }),
        new Paragraph({ children: [] }),

        new Paragraph({ children: [bold('BETWEEN:'), normal(` ${orgName} (hereinafter "Manager")`)] }),
        new Paragraph({ children: [bold('AND:'), normal(` ${investorName}, ID: ${investorId}, Tel: ${investorPhone} (hereinafter "Investor")`)] }),
        new Paragraph({ children: [] }),

        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [bold('1. VEHICLE')] }),
        new Paragraph({ children: [normal(`The Investor assigns to the Manager: `), bold(`${vehiclePlate} — ${vehicleModel}`), normal(` for use in the company's motorcycle transport operations.`)] }),
        new Paragraph({ children: [] }),

        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [bold('2. REVENUE SHARING')] }),
        new Paragraph({ children: [normal(`Daily collection from the driver: `), bold(`RWF ${agreedAmount.toLocaleString()}/day`)] }),
        new Paragraph({ children: [normal(`Management fee: `), bold(`${managementFeePercent}%`), normal(` of gross collection`)] }),
        new Paragraph({ children: [normal(`Net payout to investor: `), bold(`${100 - managementFeePercent}%`), normal(` after deducting management fee and vehicle expenses (repairs, fines)`)] }),
        new Paragraph({ children: [] }),

        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [bold('3. RESPONSIBILITIES')] }),
        new Paragraph({ children: [normal('The Manager is responsible for: driver selection, daily payment collection, maintenance coordination, and monthly reporting.')] }),
        new Paragraph({ children: [normal('The Investor is responsible for: vehicle registration and insurance, and cooperating with management decisions.')] }),
        new Paragraph({ children: [] }),

        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [bold('4. REPORTING & PAYOUTS')] }),
        new Paragraph({ children: [normal('The Manager will provide a monthly statement showing: gross income, expenses, management fee, and net payout. Payouts are made by the 5th of the following month via Mobile Money or bank transfer.')] }),
        new Paragraph({ children: [] }),

        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [bold('5. DURATION')] }),
        new Paragraph({ children: [normal(`This agreement commences on `), underlined(startDate), normal(' and continues until terminated by either party with 30 days written notice.')] }),
        new Paragraph({ children: [] }),

        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [bold('6. DISPUTE RESOLUTION')] }),
        new Paragraph({ children: [normal('Disputes shall be resolved amicably or referred to competent Rwandan courts.')] }),
        new Paragraph({ children: [] }),

        new Paragraph({ spacing: { before: 500 } }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({
            children: [
              new TableCell({
                borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
                children: [
                  new Paragraph({ children: [bold('For ' + orgName)] }),
                  new Paragraph({ spacing: { before: 300 }, children: [normal('Signed: _______________________')] }),
                  new Paragraph({ children: [normal(`Date: ${today}`)] }),
                ],
              }),
              new TableCell({
                borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
                children: [
                  new Paragraph({ children: [bold('Investor: ' + investorName)] }),
                  new Paragraph({ spacing: { before: 300 }, children: [normal('Signed: _______________________')] }),
                  new Paragraph({ children: [normal(`Date: ${today}`)] }),
                ],
              }),
            ],
          })],
        }),
      ],
    }],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. CSV export (generic)
// ═══════════════════════════════════════════════════════════════════════════
export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\n');
}
