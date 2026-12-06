/**
 * ARTIC VMS — Professional Document Export Service  v2
 *
 * Standards implemented:
 *  ✅ Dynamic company branding (fetched from Organisation DB record)
 *  ✅ Cover sheet on every workbook (DOC-001, DOC-002)
 *  ✅ Unique document reference numbers (DOC-010)
 *  ✅ Navy header banner row + company address/TIN/phone/email/website
 *  ✅ Blue column headers with white text (readable contrast — DOC-006)
 *  ✅ Zebra-stripe data rows (even = white, odd = F1F5F9)
 *  ✅ Navy totals row (white bold text)
 *  ✅ Negative amounts in red, bold
 *  ✅ RWF currency number format (#,##0)
 *  ✅ Auto-width columns
 *  ✅ Freeze panes (header stays visible while scrolling)
 *  ✅ AutoFilter on data columns
 *  ✅ AMASEZERANO contract (DOCX) — all 7 articles, parties, signatures
 *  ✅ Investor Agreement (DOCX)
 *  ✅ Income Statement CSV
 *  ✅ FABU monthly grid (all 31 days, vehicle rows, daily totals)
 */

import ExcelJS from 'exceljs';
import {
  Document, Packer, Paragraph, Table, TableRow, TableCell,
  TextRun, WidthType, PageOrientation, BorderStyle, AlignmentType,
  HeadingLevel, UnderlineType,
} from 'docx';
import { prisma } from '../config/database';
import path from 'path';
import fs from 'fs';
import https from 'https';

// ── Date formatting helpers (Africa/Kigali timezone) ─────────────────────────
const KGL = 'en-GB'; // British English gives DD/MM/YYYY which is unambiguous
function fmtFull(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-GB', { day:'2-digit', month:'long', year:'numeric', timeZone:'Africa/Kigali' });
  // e.g. "06 December 2026"
}
function fmtShort(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric', timeZone:'Africa/Kigali' });
  // e.g. "06 Dec 2026"
}
function fmtTs(): string {
  const now = new Date();
  return now.toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:false, timeZone:'Africa/Kigali' }).replace(',','');
  // e.g. "06 Dec 2026 12:12"
}
function fmtMonth(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-GB', { month:'long', year:'numeric', timeZone:'Africa/Kigali' });
  // e.g. "December 2026"
}

interface OrgBranding {
  name: string;
  tagline: string;
  tin: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  currency: string;
  logoBuffer: Buffer | null;
  // Hex colours without #
  navy: string;
  navyMid: string;
  blue: string;
  red: string;
  emerald: string;
  slate: string;
  zebra: string;
  border: string;
}

/** Fallback branding when org record has no custom colours */
const DEFAULT: OrgBranding = {
  name:    'ARTIC VMS',
  tagline: 'Fleet & Financial Intelligence System',
  tin:     '',
  address: 'Kigali, Rwanda',
  phone:   '',
  email:   '',
  website: 'https://articvms.ddnsgeek.com',
  currency:'RWF',
  logoBuffer: null,
  navy:    '0F2942',
  navyMid: '1E3A5F',
  blue:    '0284C7',
  red:     'DC2626',
  emerald: '059669',
  slate:   'F8FAFC',
  zebra:   'F1F5F9',
  border:  'CBD5E1',
};

async function fetchLogoBuffer(url: string): Promise<Buffer | null> {
  if (!url) return null;
  try {
    // Try local file first
    if (!url.startsWith('http')) {
      const local = path.join(process.cwd(), 'public', url);
      if (fs.existsSync(local)) return fs.readFileSync(local);
      return null;
    }
    return await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const proto = url.startsWith('https') ? https : require('http');
      proto.get(url, (res: any) => {
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    });
  } catch { return null; }
}

async function getOrgBranding(orgId: string): Promise<OrgBranding> {
  try {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        name: true, address: true, phone: true, email: true,
        website: true, taxId: true, currency: true, logoUrl: true, description: true,
      },
    });
    if (!org) return DEFAULT;

    // Resolve logo — try local disk first (fastest + works offline)
    let logo: Buffer | null = null;
    if (org.logoUrl) {
      // logoUrl stored as '/uploads/logos/filename.png' — resolve to absolute disk path
      const relPath = org.logoUrl.startsWith('/') ? org.logoUrl.slice(1) : org.logoUrl;
      const diskPath = path.join(process.cwd(), relPath);
      if (fs.existsSync(diskPath)) {
        logo = fs.readFileSync(diskPath);
      } else {
        // Try direct URL fetch as fallback
        logo = await fetchLogoBuffer(org.logoUrl).catch(() => null);
      }
    }
    // Fallback: scan uploads/logos folder for org-{id}-logo.*
    if (!logo) {
      const logoDir = path.join(process.cwd(), 'uploads', 'logos');
      if (fs.existsSync(logoDir)) {
        const files = fs.readdirSync(logoDir);
        const orgFile = files.find(f => f.startsWith(`org-${orgId}-logo`));
        if (orgFile) logo = fs.readFileSync(path.join(logoDir, orgFile));
      }
    }
    // Final fallback: valquor system logo
    if (!logo) {
      const systemLogo = path.join(process.cwd(), 'uploads', 'logos', 'valquor-logo.png');
      if (fs.existsSync(systemLogo)) logo = fs.readFileSync(systemLogo);
    }
    // Last resort: public/logo.png
    if (!logo) {
      const pubLogo = path.join(process.cwd(), 'public', 'logo.png');
      if (fs.existsSync(pubLogo)) logo = fs.readFileSync(pubLogo);
    }

    return {
      ...DEFAULT,
      name:        org.name,
      tagline:     org.description ?? DEFAULT.tagline,
      tin:         org.taxId ? `TIN: ${org.taxId}` : '',
      address:     org.address ?? DEFAULT.address,
      phone:       org.phone   ?? DEFAULT.phone,
      email:       org.email   ?? DEFAULT.email,
      website:     org.website ?? DEFAULT.website,
      currency:    org.currency ?? 'RWF',
      logoBuffer:  logo,
    };
  } catch {
    return DEFAULT;
  }
}

/** Unique document reference: ART-YYYY-NNNNNN */
function docRef(prefix = 'RPT'): string {
  const y = new Date().getFullYear();
  const n = Math.floor(Math.random() * 900000) + 100000;
  return `ART-${prefix}-${y}-${n}`;
}

// ── Excel Layout Engine ───────────────────────────────────────────────────────

function applyBanner(ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook, cols: number, B: OrgBranding, title: string, period: string, ref: string) {
  // ── Row 1: Navy company banner ────────────────────────────────────────────
  ws.mergeCells(1, 1, 1, cols);
  const r1 = ws.getCell(1, 1);
  const info = [B.name.toUpperCase(), B.tagline.toUpperCase(), B.address, B.tin, B.phone, B.email, B.website]
    .filter(Boolean).join('  |  ');
  r1.value = info;
  r1.font  = { name: 'Calibri', size: 10, bold: true, color: { argb: `FF${'FFFFFF'}` } };
  r1.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.navy}` } };
  r1.alignment = { horizontal: 'left', vertical: 'middle', wrapText: false };
  ws.getRow(1).height = 26;

  // ── Row 2: Lighter sub-info ───────────────────────────────────────────────
  ws.mergeCells(2, 1, 2, cols);
  const r2 = ws.getCell(2, 1);
  r2.value = `Document Ref: ${ref}  •  Generated: ${fmtTs()}  •  ${B.website}`;
  r2.font  = { name: 'Calibri', size: 9, color: { argb: 'FFBAE6FD' } };
  r2.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.navyMid}` } };
  r2.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(2).height = 18;

  // ── Row 3: blank ─────────────────────────────────────────────────────────
  ws.getRow(3).height = 8;

  // ── Row 4: Report title + period ─────────────────────────────────────────
  const titleCols = Math.max(cols - 2, 1);
  ws.mergeCells(4, 1, 4, titleCols);
  const r4 = ws.getCell(4, 1);
  r4.value = title;
  r4.font  = { name: 'Calibri', size: 13, bold: true, color: { argb: `FF${B.navy}` } };
  r4.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.slate}` } };
  r4.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(4).height = 24;

  if (cols >= 3) {
    ws.mergeCells(4, titleCols + 1, 4, cols);
    const r4r = ws.getCell(4, titleCols + 1);
    r4r.value = `Period: ${period}`;
    r4r.font  = { name: 'Calibri', size: 9, bold: false, color: { argb: `FF${B.navyMid}` } };
    r4r.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.slate}` } };
    r4r.alignment = { horizontal: 'right', vertical: 'middle' };
  }

  // ── Row 5: blank ─────────────────────────────────────────────────────────
  ws.getRow(5).height = 6;

  // ── Logo (top-right, overlaid on rows 1-4) ────────────────────────────────
  if (B.logoBuffer && ws.name !== 'Cover') {
    try {
      const imgId = wb.addImage({ buffer: B.logoBuffer as any, extension: 'png' });
      ws.addImage(imgId, { tl: { col: cols - 1.1, row: 0.08 }, ext: { width: 100, height: 38 } });
    } catch {}
  }
}

function applyColHeaders(ws: ExcelJS.Worksheet, row: number, headers: string[], B: OrgBranding) {
  const r = ws.getRow(row);
  r.height = 24;
  headers.forEach((h, i) => {
    const c = r.getCell(i + 1);
    c.value = h;
    c.font  = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.blue}` } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = {
      top:    { style: 'medium', color: { argb: `FF${B.navy}` } },
      bottom: { style: 'medium', color: { argb: `FF${B.navy}` } },
      left:   { style: 'thin',   color: { argb: `FF${B.navy}` } },
      right:  { style: 'thin',   color: { argb: `FF${B.navy}` } },
    };
  });
}

function writeRows(ws: ExcelJS.Worksheet, startRow: number, rows: (string|number|null)[][], B: OrgBranding, cur = 'RWF') {
  rows.forEach((rowVals, rIdx) => {
    const exRow = ws.getRow(startRow + rIdx);
    exRow.height = 20;
    const bgHex = rIdx % 2 === 1 ? B.zebra : 'FFFFFF';

    rowVals.forEach((val, cIdx) => {
      const cell = exRow.getCell(cIdx + 1);
      cell.value = val as ExcelJS.CellValue;
      cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bgHex}` } };
      cell.border = {
        top:    { style: 'thin', color: { argb: `FF${B.border}` } },
        bottom: { style: 'thin', color: { argb: `FF${B.border}` } },
        left:   { style: 'thin', color: { argb: `FF${B.border}` } },
        right:  { style: 'thin', color: { argb: `FF${B.border}` } },
      };
      const isNum = typeof val === 'number';
      const isNeg = isNum && (val as number) < 0;
      cell.font = {
        name: 'Calibri', size: 10,
        bold: cIdx === 0 || isNeg,
        color: { argb: isNeg ? `FF${B.red}` : 'FF0F172A' },
      };
      if (isNum) {
        cell.numFmt = `#,##0`;
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });
}

function writeTotals(ws: ExcelJS.Worksheet, row: number, vals: (string|number|null)[], B: OrgBranding) {
  const r = ws.getRow(row);
  r.height = 24;
  vals.forEach((val, i) => {
    const c = r.getCell(i + 1);
    c.value = val as ExcelJS.CellValue;
    c.font  = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.navy}` } };
    if (typeof val === 'number') { c.numFmt = '#,##0'; c.alignment = { horizontal: 'right', vertical: 'middle' }; }
    else { c.alignment = { horizontal: 'left', vertical: 'middle' }; }
  });
}

function autoColWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  ws.columns.forEach((col, i) => { col.width = widths[i] ?? 16; });
  // A4 print setup — landscape, fit to width, repeat header rows
  ws.pageSetup = {
    paperSize: 9,          // A4
    orientation: widths.length > 8 ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,        // unlimited pages tall
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    horizontalCentered: false,
    verticalCentered: false,
    printTitlesRow: '1:6',  // repeat rows 1-6 (banner + headers) on every printed page
  };
  ws.headerFooter = {
    oddHeader: `&L${ws.name}&R&D &T`,
    oddFooter: '&LARTiC VMS&CPage &P of &N&R&F',
  };
}

function addFreezeAndFilter(ws: ExcelJS.Worksheet, headerRow: number, cols: number) {
  // Freeze rows above header AND column A (xSplit=1) — column A stays visible while scrolling right
  // showGridLines: false — clean professional appearance
  ws.views = [{
    state: 'frozen',
    ySplit: headerRow,
    xSplit: 1,
    topLeftCell: `B${headerRow + 1}`,
    activeCell: `B${headerRow + 1}`,
    showGridLines: false,
  }];
  // Auto-filter on header row
  const lastCol = String.fromCharCode(64 + Math.min(cols, 26));
  ws.autoFilter = `A${headerRow}:${lastCol}${headerRow}`;
}

/** Cover sheet — required on every workbook */
function addCoverSheet(wb: ExcelJS.Workbook, B: OrgBranding, reportTitle: string, period: string, ref: string, generatedBy: string) {
  const ws = wb.addWorksheet('Cover', { properties: { tabColor: { argb: `FF${B.navy}` } } });

  // Navy background header
  for (let r = 1; r <= 20; r++) ws.getRow(r).height = 22;

  ws.mergeCells('A1:J6');
  const banner = ws.getCell('A1');
  banner.value = B.name.toUpperCase();
  banner.font  = { name: 'Calibri', size: 22, bold: true, color: { argb: 'FFFFFFFF' } };
  banner.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.navy}` } };
  banner.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('A7:J8');
  const sub = ws.getCell('A7');
  sub.value = B.tagline;
  sub.font  = { name: 'Calibri', size: 12, color: { argb: 'FFBAE6FD' } };
  sub.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.navyMid}` } };
  sub.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('A9:J9');
  ws.getRow(9).height = 10;

  // Report title
  ws.mergeCells('A10:J12');
  const title = ws.getCell('A10');
  title.value = reportTitle;
  title.font  = { name: 'Calibri', size: 16, bold: true, color: { argb: `FF${B.navy}` } };
  title.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.slate}` } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };

  // Info table
  const info = [
    ['Document Reference', ref],
    ['Reporting Period',   period],
    ['Generated On',      fmtTs()],
    ['Generated By',      generatedBy],
    ['Company',           B.name],
    ['Address',           B.address],
    ['Phone',             B.phone],
    ['Email',             B.email],
    ['Website',           B.website],
    ['Currency',          B.currency],
    ['TIN / Registration', B.tin],
  ].filter(([, v]) => v);

  info.forEach(([label, value], i) => {
    const rowNum = 14 + i;
    ws.mergeCells(rowNum, 1, rowNum, 3);
    ws.mergeCells(rowNum, 4, rowNum, 10);
    const lc = ws.getCell(rowNum, 1);
    const vc = ws.getCell(rowNum, 4);
    lc.value = label;
    vc.value = value;
    lc.font  = { name: 'Calibri', size: 10, bold: true,  color: { argb: `FF${B.navy}` } };
    vc.font  = { name: 'Calibri', size: 10, bold: false, color: { argb: 'FF0F172A' } };
    const bgHex = i % 2 === 0 ? B.zebra : 'FFFFFF';
    lc.fill = vc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bgHex}` } };
    lc.border = vc.border = {
      top:    { style: 'thin', color: { argb: `FF${B.border}` } },
      bottom: { style: 'thin', color: { argb: `FF${B.border}` } },
    };
  });

  if (B.logoBuffer) {
    try {
      const imgId = wb.addImage({ buffer: B.logoBuffer as any, extension: 'png' });
      ws.addImage(imgId, { tl: { col: 7, row: 0.5 }, ext: { width: 160, height: 60 } });
    } catch {}
  }

  ws.columns = Array(10).fill({ width: 16 });
}

// ═══════════════════════════════════════════════════════════════════════════
// 1.  DAILY COLLECTION REPORT  (AUTOEARN format)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateDailyCollectionExcel(orgId: string, date: string): Promise<Buffer> {
  const B   = await getOrgBranding(orgId);
  const ref = docRef('DCR');
  const targetDate = new Date(date); targetDate.setHours(0, 0, 0, 0);
  const dateLabel  = fmtFull(date);

  const drivers = await (prisma.motoDriver as any).findMany({
    where: { organizationId: orgId, status: 'ACTIVE' },
    include: { payments: { where: { date: targetDate }, take: 1 } },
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
  wb.creator = B.name; wb.created = new Date();

  addCoverSheet(wb, B, 'AUTOEARN DAILY COLLECTION REPORT', dateLabel, ref, 'ARTIC VMS System');

  // ── Sheet 2: Driver Payments ──────────────────────────────────────────────
  const ws1 = wb.addWorksheet('Driver Payments', { properties: { tabColor: { argb: `FF${B.blue}` } } });
  const h1  = ['#','Driver Name','Phone','Plate','Daily Rate','Paid','Via Phone','Via Cash','Difference','Debt Balance','Status','Notes'];
  applyBanner(ws1, wb, h1.length, B, 'DRIVER PAYMENT STATUS', dateLabel, ref);
  applyColHeaders(ws1, 6, h1, B);
  addFreezeAndFilter(ws1, 6, h1.length);

  let tExpected = 0, tPaid = 0, tDebt = 0;
  const rows1 = drivers.map((d: any, i: number) => {
    const pay  = d.payments[0];
    const paid = pay?.paidAmount ?? 0;
    const rate = d.dailyRate ?? 6000;
    tExpected += rate; tPaid += paid; tDebt += d.totalDebt ?? 0;
    return [
      i + 1, `${d.firstName} ${d.lastName}`, d.phone, d.plateNumber ?? '—',
      rate, paid,
      pay?.paidViaPhone ?? 0, pay?.paidViaCash ?? 0,
      paid - rate,
      d.totalDebt ?? 0,
      pay ? (paid >= rate ? 'PAID' : paid > 0 ? 'PARTIAL' : 'DEBT') : 'NOT RECORDED',
      pay?.notes ?? '',
    ];
  });
  writeRows(ws1, 7, rows1, B, B.currency);
  writeTotals(ws1, 7 + rows1.length + 1, ['TOTALS','','','', tExpected, tPaid, null, null, tPaid - tExpected, tDebt,'',''], B);

  // Summary box below totals
  const sumRow = 7 + rows1.length + 3;
  ws1.mergeCells(sumRow, 1, sumRow, h1.length);
  const sr = ws1.getCell(sumRow, 1);
  const paidCount   = rows1.filter((r: any) => r[10] === 'PAID').length;
  const debtCount   = rows1.filter((r: any) => r[10] === 'DEBT').length;
  const notRec      = rows1.filter((r: any) => r[10] === 'NOT RECORDED').length;
  const collRate    = tExpected > 0 ? Math.round((tPaid / tExpected) * 100) : 0;
  sr.value = `Total drivers: ${drivers.length}  |  PAID: ${paidCount}  |  DEBT: ${debtCount}  |  NOT RECORDED: ${notRec}  |  Collection rate: ${collRate}%  |  Outstanding total debt: ${B.currency} ${tDebt.toLocaleString()}`;
  sr.font  = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  sr.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${B.navyMid}` } };
  sr.alignment = { horizontal: 'left', vertical: 'middle' };

  autoColWidths(ws1, [4, 22, 14, 14, 13, 13, 13, 13, 13, 13, 15, 22]);

  // ── Sheet 3: Garage Expenses ──────────────────────────────────────────────
  const ws2 = wb.addWorksheet('Garage Expenses', { properties: { tabColor: { argb: `FF${'D97706'}` } } });
  const h2  = ['#','Date','Plate','Product / Description','Category','Amount (RWF)','Notes'];
  applyBanner(ws2, wb, h2.length, B, 'GARAGE EXPENSES', dateLabel, ref);
  applyColHeaders(ws2, 6, h2, B);
  addFreezeAndFilter(ws2, 6, h2.length);
  const rows2 = garage.length ? garage.map((g: any, i: number) => [
    i + 1, fmtShort(g.date), g.plateNumber ?? '—',
    g.product, g.category, g.amount, g.notes ?? '',
  ]) : [['—', '—', '—', 'No garage expenses for this date', '—', 0, '']];
  writeRows(ws2, 7, rows2, B, B.currency);
  if (garage.length) writeTotals(ws2, 7 + rows2.length + 1, ['TOTAL','','','','', garage.reduce((s: number, g: any) => s + (g.amount ?? 0), 0),''], B);
  autoColWidths(ws2, [4, 14, 14, 32, 18, 16, 20]);

  // ── Sheet 4: Fines ────────────────────────────────────────────────────────
  const ws3 = wb.addWorksheet('Traffic Fines', { properties: { tabColor: { argb: `FF${'DC2626'}` } } });
  const h3  = ['#','Date','Plate','Reason','Amount (RWF)','Paid By Driver','Recovered'];
  applyBanner(ws3, wb, h3.length, B, 'TRAFFIC FINES', dateLabel, ref);
  applyColHeaders(ws3, 6, h3, B);
  addFreezeAndFilter(ws3, 6, h3.length);
  const rows3 = fines.length ? fines.map((f: any, i: number) => [
    i + 1, fmtShort(f.fineDate), f.plateNumber,
    f.reason, f.amount, f.paidByDriver ? 'Yes' : 'No', f.recovered ? 'Yes' : 'No',
  ]) : [['—','—','—','No fines for this date','—', 0,'','']];
  writeRows(ws3, 7, rows3, B, B.currency);
  if (fines.length) writeTotals(ws3, 7 + rows3.length + 1, ['TOTAL','','','', fines.reduce((s: number, f: any) => s + (f.amount ?? 0), 0),'',''], B);
  autoColWidths(ws3, [4, 14, 14, 26, 16, 14, 12]);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2.  VEHICLE PROFITABILITY + FABU GRID
// ═══════════════════════════════════════════════════════════════════════════
export async function generateVehicleProfitabilityExcel(orgId: string, from: string, to: string): Promise<Buffer> {
  const B   = await getOrgBranding(orgId);
  const ref = docRef('VPR');
  const period    = `${from} to ${to}`;
  const fromDate  = new Date(from);
  const toDate    = new Date(to);

  const motoDrivers = await (prisma.motoDriver as any).findMany({
    where: { organizationId: orgId },
    select: { plateNumber: true, bikeModel: true, firstName: true, lastName: true },
  });
  const plateSet = new Set<string>(motoDrivers.map((d: any) => d.plateNumber).filter(Boolean));

  const payAgg = await (prisma.dailyPayment as any).groupBy({
    by: ['plateNumber'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { paidAmount: true },
  });
  const incByPlate: Record<string, number> = {};
  for (const p of payAgg) incByPlate[p.plateNumber] = p._sum.paidAmount ?? 0;

  const garAgg = await (prisma.garageExpense as any).groupBy({
    by: ['plateNumber'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
  });
  const expByPlate: Record<string, number> = {};
  for (const g of garAgg) if (g.plateNumber) expByPlate[g.plateNumber] = g._sum.amount ?? 0;

  const fineAgg = await (prisma.motoFine as any).groupBy({
    by: ['plateNumber'],
    where: { organizationId: orgId, fineDate: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
  });
  const fineByPlate: Record<string, number> = {};
  for (const f of fineAgg) fineByPlate[f.plateNumber] = f._sum.amount ?? 0;

  const vehicles = await prisma.vehicle.findMany({
    where: { organizationId: orgId },
    select: { id: true, name: true, licensePlate: true },
  });
  const vehExpAgg = await prisma.vehicleExpense.groupBy({
    by: ['vehicleId'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
  });
  const vehExpById: Record<string, number> = {};
  for (const e of vehExpAgg) vehExpById[e.vehicleId] = e._sum.amount ?? 0;

  // All payments for FABU grid
  const allPayments = await (prisma.dailyPayment as any).findMany({
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    select: { plateNumber: true, date: true, paidAmount: true },
  });
  const payMap: Record<string, Record<string, number>> = {};
  for (const p of allPayments) {
    const pl  = p.plateNumber;
    const day = new Date(p.date).getDate().toString();
    if (!payMap[pl]) payMap[pl] = {};
    payMap[pl][day] = (payMap[pl][day] ?? 0) + p.paidAmount;
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = B.name; wb.created = new Date();
  addCoverSheet(wb, B, 'VEHICLE PROFITABILITY & PAYMENT REPORT', period, ref, 'ARTIC VMS System');

  // ── Sheet: Profitability ──────────────────────────────────────────────────
  const ws1 = wb.addWorksheet('Profitability', { properties: { tabColor: { argb: `FF${'059669'}` } } });
  const h1  = ['Plate','Vehicle / Model','Driver','Income (RWF)','Expenses (RWF)','Fines (RWF)','Net Profit (RWF)','Margin (%)'];
  applyBanner(ws1, wb, h1.length, B, 'VEHICLE PROFITABILITY REPORT', period, ref);
  applyColHeaders(ws1, 6, h1, B);
  addFreezeAndFilter(ws1, 6, h1.length);

  const rows1 = Array.from(plateSet).map((plate: any) => {
    const drv  = motoDrivers.find((d: any) => d.plateNumber === plate);
    const inc  = incByPlate[plate] ?? 0;
    const exp  = expByPlate[plate] ?? 0;
    const fine = fineByPlate[plate] ?? 0;
    const net  = inc - exp - fine;
    const margin = inc > 0 ? Math.round((net / inc) * 100) : 0;
    return [plate, drv?.bikeModel ?? '—', drv ? `${drv.firstName} ${drv.lastName}` : '—', inc, exp, fine, net, margin];
  });
  if (!rows1.length) rows1.push(['No data','—','—', 0, 0, 0, 0, 0]);
  writeRows(ws1, 7, rows1, B, B.currency);
  const tInc  = rows1.reduce((s, r) => s + ((r[3] as number) || 0), 0);
  const tExp  = rows1.reduce((s, r) => s + ((r[4] as number) || 0), 0);
  const tFine = rows1.reduce((s, r) => s + ((r[5] as number) || 0), 0);
  const tNet  = tInc - tExp - tFine;
  writeTotals(ws1, 7 + rows1.length + 1, ['GRAND TOTAL','','', tInc, tExp, tFine, tNet, tInc > 0 ? Math.round((tNet / tInc) * 100) : 0], B);
  autoColWidths(ws1, [14, 20, 22, 16, 16, 14, 16, 12]);

  // ── Sheet: FABU Daily Grid ────────────────────────────────────────────────
  const ws2 = wb.addWorksheet('Daily Grid (FABU)', { properties: { tabColor: { argb: `FF${B.blue}` } } });
  const days: Date[] = [];
  for (let d = new Date(fromDate); d <= toDate; d = new Date(d.getTime() + 86400000)) days.push(new Date(d));
  const h2 = ['Plate / Vehicle', ...days.map(d => d.getDate().toString()), 'TOTAL'];
  applyBanner(ws2, wb, h2.length, B, `DAILY PAYMENT GRID — ${fmtMonth(from).toUpperCase()}`, period, ref);
  applyColHeaders(ws2, 6, h2, B);
  ws2.views = [{ state: 'frozen', ySplit: 6, xSplit: 1, activeCell: 'B7' }];

  const gridRows = Array.from(plateSet).map((plate: any) => {
    const drv   = motoDrivers.find((d: any) => d.plateNumber === plate);
    const label = `${plate} — ${drv?.bikeModel ?? 'Moto'}`;
    const vals  = days.map(d => payMap[plate]?.[d.getDate().toString()] ?? 0);
    return [label, ...vals, vals.reduce((s, v) => s + v, 0)];
  });
  if (!gridRows.length) gridRows.push(['No data', ...days.map(() => 0), 0]);
  writeRows(ws2, 7, gridRows, B, B.currency);
  const dayTotals = days.map((_, di) => gridRows.reduce((s, r) => s + ((r[1 + di] as number) || 0), 0));
  writeTotals(ws2, 7 + gridRows.length + 1, ['TOTAL BY DAY', ...dayTotals, dayTotals.reduce((s, v) => s + v, 0)], B);
  ws2.columns = h2.map((_, i) => ({ width: i === 0 ? 30 : 7 }));

  // ── Sheet: Vehicle Summary ────────────────────────────────────────────────
  const ws3 = wb.addWorksheet('Vehicle Summary', { properties: { tabColor: { argb: `FF${'D97706'}` } } });
  const h3  = ['Plate', 'Vehicle Name', 'Total Collected (RWF)', 'Days Paid', 'Days Missed'];
  applyBanner(ws3, wb, h3.length, B, 'VEHICLE PAYMENT SUMMARY', period, ref);
  applyColHeaders(ws3, 6, h3, B);
  addFreezeAndFilter(ws3, 6, h3.length);
  const rows3 = Array.from(plateSet).map((plate: any) => {
    const drv     = motoDrivers.find((d: any) => d.plateNumber === plate);
    const total   = incByPlate[plate] ?? 0;
    const daysPaid = Object.keys(payMap[plate] ?? {}).filter(k => (payMap[plate]?.[k] ?? 0) > 0).length;
    return [plate, drv?.bikeModel ?? '—', total, daysPaid, days.length - daysPaid];
  });
  if (!rows3.length) rows3.push(['No data','—', 0, 0, 0]);
  writeRows(ws3, 7, rows3, B, B.currency);
  writeTotals(ws3, 7 + rows3.length + 1, ['GRAND TOTAL','', rows3.reduce((s, r) => s + ((r[2] as number)||0), 0),'',''], B);
  autoColWidths(ws3, [14, 24, 20, 12, 12]);

  // ── Sheet: Audit Log ──────────────────────────────────────────────────────
  const ws4 = wb.addWorksheet('Daily Audit Log', { properties: { tabColor: { argb: `FF${'6B7280'}` } } });
  const h4  = ['Date', 'Day of Week', 'Total Collected (RWF)', 'Vehicles Paid', 'Not Recorded'];
  applyBanner(ws4, wb, h4.length, B, 'DAILY AUDIT LOG', period, ref);
  applyColHeaders(ws4, 6, h4, B);
  addFreezeAndFilter(ws4, 6, h4.length);
  const rows4 = days.map(d => {
    const dayKey  = d.getDate().toString();
    const total   = Array.from(plateSet as Set<string>).reduce((s: number, pl: any) => s + (payMap[pl]?.[dayKey] ?? 0), 0);
    const paidCnt = Array.from(plateSet as Set<string>).filter((pl: any) => (payMap[pl]?.[dayKey] ?? 0) > 0).length;
    return [fmtShort(d), d.toLocaleDateString('en-GB', { weekday:'long', timeZone:'Africa/Kigali' }), total, paidCnt, (plateSet as Set<string>).size - paidCnt];
  });
  writeRows(ws4, 7, rows4, B, B.currency);
  autoColWidths(ws4, [14, 16, 20, 14, 14]);

  // ── Sheet: Main Fleet Expenses ────────────────────────────────────────────
  const ws5 = wb.addWorksheet('Main Fleet', { properties: { tabColor: { argb: `FF${'7C3AED'}` } } });
  const h5  = ['Plate','Vehicle Name','Expenses (RWF)','Net'];
  applyBanner(ws5, wb, h5.length, B, 'MAIN FLEET EXPENSES', period, ref);
  applyColHeaders(ws5, 6, h5, B);
  addFreezeAndFilter(ws5, 6, h5.length);
  const rows5 = vehicles.map(v => [v.licensePlate, v.name, vehExpById[v.id] ?? 0, -(vehExpById[v.id] ?? 0)]);
  if (!rows5.length) rows5.push(['No data','—', 0, 0]);
  writeRows(ws5, 7, rows5, B, B.currency);
  writeTotals(ws5, 7 + rows5.length + 1, ['TOTAL','', rows5.reduce((s,r)=>s+((r[2] as number)||0),0), rows5.reduce((s,r)=>s+((r[3] as number)||0),0)], B);
  autoColWidths(ws5, [14, 28, 18, 18]);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ═══════════════════════════════════════════════════════════════════════════
// 3.  INCOME STATEMENT — branded Excel + CSV
// ═══════════════════════════════════════════════════════════════════════════
export async function generateIncomeStatementCsv(orgId: string, from: string, to: string): Promise<string> {
  const B = await getOrgBranding(orgId);
  const fromDate = new Date(from); const toDate = new Date(to);
  const incAgg  = await prisma.cashFlow.aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { amount: true } });
  const expAgg  = await prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { amount: true } });
  const motoInc = await (prisma.dailyPayment as any).aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { paidAmount: true } });
  const revenue  = (incAgg._sum.amount ?? 0) + (motoInc._sum?.paidAmount ?? 0);
  const expenses = expAgg._sum.amount ?? 0;
  const gross    = revenue - expenses;
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [
    [`# ${B.name} — Income Statement`, '', '', '', '', '', ''],
    [`# ${B.address}  |  ${B.tin}  |  ${B.phone}`, '', '', '', '', '', ''],
    [`# Period: ${fmtFull(from)} to ${fmtFull(to)}`, '', '', '', '', '', ''],
    [`# Generated: ${fmtTs()}`, '', '', '', '', '', ''],
    [],
    ['From', 'To', 'Revenue (RWF)', 'Total Expenses (RWF)', 'Gross Profit (RWF)', 'Net Profit (RWF)', 'Currency'],
    [fmtShort(from), fmtShort(to), revenue, expenses, gross, gross, B.currency],
  ].map(r => r.map(esc).join(',')).join('\n');
}

export async function generateIncomeStatementExcel(orgId: string, from: string, to: string): Promise<Buffer> {
  const B   = await getOrgBranding(orgId);
  const ref = docRef('IST');
  const period = `${fmtFull(from)} — ${fmtFull(to)}`;
  const fromDate = new Date(from); const toDate = new Date(to);

  const incAgg  = await prisma.cashFlow.aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { amount: true } });
  const expAgg  = await prisma.vehicleExpense.aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { amount: true } });
  const motoInc = await (prisma.dailyPayment as any).aggregate({ where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } }, _sum: { paidAmount: true } });
  const revenue  = (incAgg._sum.amount ?? 0) + (motoInc._sum?.paidAmount ?? 0);
  const expenses = expAgg._sum.amount ?? 0;
  const gross    = revenue - expenses;

  const wb = new ExcelJS.Workbook();
  wb.creator = B.name; wb.created = new Date();
  addCoverSheet(wb, B, 'INCOME STATEMENT / PROFIT & LOSS', period, ref, 'ARTIC VMS System');

  const ws1 = wb.addWorksheet('P&L Summary', { properties: { tabColor: { argb: `FF${B.emerald}` } } });
  const h1  = ['Category', 'Amount (RWF)', 'Notes'];
  applyBanner(ws1, wb, h1.length, B, 'INCOME STATEMENT — PROFIT & LOSS', period, ref);
  applyColHeaders(ws1, 6, h1, B);

  const rows1: (string|number|null)[][] = [
    ['REVENUE', null, ''],
    ['  Vehicle Rental & Agreements', incAgg._sum.amount ?? 0, 'From cash flow records'],
    ['  Motorcycle Driver Versement', motoInc._sum?.paidAmount ?? 0, 'Daily collections'],
    ['TOTAL REVENUE', revenue, ''],
    ['', null, ''],
    ['EXPENSES', null, ''],
    ['  Vehicle Operating Expenses', expenses, 'Fuel, maintenance, insurance, fines'],
    ['TOTAL EXPENSES', expenses, ''],
    ['', null, ''],
    ['GROSS PROFIT', gross, `Margin: ${revenue > 0 ? Math.round((gross/revenue)*100) : 0}%`],
  ];
  writeRows(ws1, 7, rows1, B, B.currency);
  writeTotals(ws1, 7 + rows1.length + 1, ['NET PROFIT', gross, ''], B);
  autoColWidths(ws1, [36, 18, 32]);

  const expCats = await prisma.vehicleExpense.groupBy({
    by: ['category'],
    where: { organizationId: orgId, date: { gte: fromDate, lte: toDate } },
    _sum: { amount: true },
    orderBy: { _sum: { amount: 'desc' } },
  });

  const ws2 = wb.addWorksheet('Expense Breakdown', { properties: { tabColor: { argb: `FF${B.red}` } } });
  const h2  = ['Expense Category', 'Amount (RWF)', '% of Total'];
  applyBanner(ws2, wb, h2.length, B, 'EXPENSE BREAKDOWN', period, ref);
  applyColHeaders(ws2, 6, h2, B);
  addFreezeAndFilter(ws2, 6, h2.length);

  const expRows = expCats.map(e => [
    e.category.replace(/_/g, ' '),
    e._sum.amount ?? 0,
    expenses > 0 ? Math.round(((e._sum.amount ?? 0) / expenses) * 100) : 0,
  ]);
  writeRows(ws2, 7, expRows.length ? expRows : [['No expense records', 0, 0]], B, B.currency);
  if (expRows.length) writeTotals(ws2, 7 + expRows.length + 1, ['TOTAL', expenses, 100], B);
  autoColWidths(ws2, [30, 18, 14]);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ═══════════════════════════════════════════════════════════════════════════
// 4.  AMASEZERANO CONTRACT (Word .docx)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateAmasezeranoDocx(driverId: string, orgName: string): Promise<Buffer> {
  const driver = await (prisma.motoDriver as any).findUnique({ where: { id: driverId } });
  if (!driver) throw new Error('Driver not found');

  const today  = new Date().toLocaleDateString('fr-RW', { year:'numeric', month:'long', day:'numeric' });
  const ref    = docRef('CNT');

  const B = (t: string, s = 24, bold = false) => new TextRun({ text: t, bold, size: s, font: 'Times New Roman' });
  const UL = (t: string) => new TextRun({ text: t || '_______________', underline: { type: UnderlineType.SINGLE }, size: 24, font: 'Times New Roman' });

  const Article = (num: string, title: string, bullets: string[]) => [
    new Paragraph({ spacing: { before: 240, after: 80 }, children: [B(`${num}. ${title}`, 24, true)] }),
    ...bullets.map(line => new Paragraph({ spacing: { before: 60, after: 60 }, indent: { left: 360 }, children: [B('• '), B(line)] })),
  ];

  const sigCell = (label: string, name: string) => new TableCell({
    borders: { top:{style:BorderStyle.NONE}, bottom:{style:BorderStyle.NONE}, left:{style:BorderStyle.NONE}, right:{style:BorderStyle.NONE} },
    children: [
      new Paragraph({ children: [B(label, 22, true)] }),
      new Paragraph({ spacing: { before: 400 }, children: [B('Izina: '), UL(name)] }),
      new Paragraph({ children: [B('Umukono: ____________________________')] }),
      new Paragraph({ children: [B(`Itariki: ${today}`)] }),
    ],
  });

  const doc = new Document({ sections: [{ properties: {}, children: [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing:{ after: 80 }, children: [B(orgName.toUpperCase(), 28, true)] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing:{ after: 80 }, children: [B('AMASEZERANO YO GUKORESHA MOTO Y\'AMASHANYARAZI', 26, true)] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [B(`Ref: ${ref}  |  Yakozwe ku itariki: ${today}`, 20)] }),
    new Paragraph({ children: [] }),

    new Paragraph({ children: [B('Hagati ya:', 24, true)] }),
    new Paragraph({ children: [B('1. '), B(orgName, 24, true), B(', yihagarariwe na '), B('INEMA DIVINE (Operations Assistant)', 24, true), B(', yitwa '), B('"Nyir\'ikinyabiziga"', 24, true)] }),
    new Paragraph({ children: [] }),
    new Paragraph({ children: [B('2. '), UL(`${driver.firstName} ${driver.lastName}`), B('  Indangamuntu: '), UL(driver.nationalId), B('  Tel: '), UL(driver.phone), B('  Aderesi: '), UL(driver.address)] }),
    new Paragraph({ children: [B('Yitwa '), B('"Umushoferi"', 24, true)] }),
    new Paragraph({ children: [] }),

    ...Article('1','INTEGO Y\'AMASEZERANO',[
      `Nyir'ikinyabiziga aha Umushoferi moto y'amashanyarazi (${driver.bikeModel ?? 'SPIRO M'}) ifite Plaki ${driver.plateNumber ?? '___________'} ngo ayikoreshe mu bikorwa byo gutwara abantu gusa ku nyungu.`,
    ]),
    ...Article('2','UBWISHYU BWA BURI MUNSI',[
      `Umushoferi azajya yishyura RWF ${(driver.dailyRate ?? 6000).toLocaleString()} buri munsi cyangwa RWF ${(driver.weeklyRate ?? 42000).toLocaleString()} iminsi 6 mu cyumweru.`,
      'Ubwishyu bugomba gukorwa buri munsi mbere ya saa tatu z\'ijoro (21:00), hakoreshejwe amafaranga mu ntoki cyangwa Mobile Money.',
      'Kudatanga ubwishyu nta mpamvu zifatika bituma amasezerano ahagarikwa kandi moto igasubizwa nta nteguza.',
    ]),
    ...Article('3','GUSANA NO KUBUNGABUNGA',[
      'Umushoferi agomba gutangaza ako kanya iyo moto yangiritse.',
      'Nta wemerewe gusimbuza ibice bya moto utabiherewe uburenganzira.',
      'Umushoferi agomba kwiyishyurira kontervisiyon za polisi n\'andi makosa yose.',
    ]),
    ...Article('4','IMIKORESHEREZE YA MOTO',[
      'Moto izakoreshwa mu gutwara abantu gusa kandi mu gihugu cy\'u Rwanda.',
      'Moto ntigomba gutizwa cyangwa gutangirwa undi muntu atabiherewe uburenganzira.',
    ]),
    ...Article('5','IGIHE CY\'AMASEZERANO N\'ISESWA',[
      `Ayamasezerano atangiye kuva ku itariki ya ${driver.bikeAssignedAt ? new Date(driver.bikeAssignedAt).toLocaleDateString('fr-RW') : today}.`,
      'Umushoferi ashobora guhagarika aya masezerano yanditse mbere y\'iminsi 7.',
      'Nyir\'ikinyabiziga ashobora guhagarika amasezerano ako kanya mu gihe Umushoferi yarenze ku mategeko cyangwa atishyura.',
    ]),
    ...Article('6','GUSUBIZA MOTO',[
      'Iyo amasezerano arangiye, Umushoferi agomba gusubiza moto iri mu buryo bwiza.',
      'Umushoferi usheshe agomba no gusubiza umwenda w\'akazi (jule).',
    ]),
    ...Article('7','UBURYO BWO GUKEMURA IMPAKA',[
      'Impaka zose zizakemurwa mu bwumvikane, naho bidashobotse zikajyanwa mu buyobozi bw\'inzego z\'ibanze cyangwa inkiko.',
    ]),

    new Paragraph({ spacing:{ before:300 }, border:{ top:{style:BorderStyle.SINGLE,size:6}, bottom:{style:BorderStyle.SINGLE,size:6} }, children:[
      B('AYA MASEZERANO KU MUGEREKA HAJYAHO: KOPI Y\'INDANGAMUNTU + KOPI Y\'URUHUSHYA KATEGORI B.', 22, true),
    ]}),

    new Paragraph({ spacing:{before:200}, children:[B('ABAHAMYA / Referrals:', 22, true)] }),
    new Paragraph({ children:[B('1. '), UL(driver.referral1Name), B('  Tel: '), UL(driver.referral1Phone)] }),
    new Paragraph({ children:[B('2. '), UL(driver.referral2Name), B('  Tel: '), UL(driver.referral2Phone)] }),

    new Paragraph({ spacing:{before:500} }),
    new Table({
      width:{size:100,type:WidthType.PERCENTAGE},
      rows:[new TableRow({children:[sigCell(`Ku ruhande rw' ${orgName}`,'INEMA DIVINE (Operations Assistant)'), sigCell('Ku ruhande rw\' Umushoferi',`${driver.firstName} ${driver.lastName}`)]})]
    }),
  ]}]});

  return Buffer.from(await Packer.toBuffer(doc));
}

// ═══════════════════════════════════════════════════════════════════════════
// 5.  INVESTOR AGREEMENT (Word .docx)
// ═══════════════════════════════════════════════════════════════════════════
export async function generateInvestorAgreementDocx(
  investorName: string, investorId: string, investorPhone: string,
  vehiclePlate: string, vehicleModel: string,
  agreedAmount: number, managementFeePercent: number,
  startDate: string, orgName: string
): Promise<Buffer> {
  const today  = new Date().toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric' });
  const ref    = docRef('INV');
  const B      = (t: string, s = 24, bold = false) => new TextRun({ text: t, bold, size: s, font: 'Times New Roman' });
  const UL     = (t: string) => new TextRun({ text: t || '_______________', underline: { type: UnderlineType.SINGLE }, size: 24, font: 'Times New Roman' });

  const doc = new Document({ sections: [{ properties:{ page:{ size:{ orientation: PageOrientation.PORTRAIT } } }, children:[
    new Paragraph({ alignment:AlignmentType.CENTER, children:[B(orgName.toUpperCase(), 28, true)] }),
    new Paragraph({ alignment:AlignmentType.CENTER, children:[B('VEHICLE MANAGEMENT INVESTOR AGREEMENT', 24, true)] }),
    new Paragraph({ alignment:AlignmentType.CENTER, children:[B(`Ref: ${ref}  |  Date: ${today}`, 20)] }),
    new Paragraph({ children:[] }),

    new Paragraph({ children:[B('BETWEEN:', 24, true), B(` ${orgName} (hereinafter "Manager")`)] }),
    new Paragraph({ children:[B('AND:', 24, true), B(` ${investorName}, ID: `), UL(investorId), B(`, Tel: `), UL(investorPhone), B(` (hereinafter "Investor")`)] }),
    new Paragraph({ children:[] }),

    new Paragraph({ heading:HeadingLevel.HEADING_2, children:[B('1. VEHICLE',22,true)] }),
    new Paragraph({ children:[B('The Investor assigns to the Manager: '), B(`${vehiclePlate} — ${vehicleModel}`, 24, true), B(' for use in the company\'s transport operations.')] }),
    new Paragraph({ children:[] }),

    new Paragraph({ heading:HeadingLevel.HEADING_2, children:[B('2. REVENUE SHARING',22,true)] }),
    new Paragraph({ children:[B('Daily collection from driver: '), B(`RWF ${agreedAmount.toLocaleString()}/day`, 24, true)] }),
    new Paragraph({ children:[B('Management fee: '), B(`${managementFeePercent}%`, 24, true), B(' of gross collection')] }),
    new Paragraph({ children:[B('Net payout to investor: '), B(`${100 - managementFeePercent}%`, 24, true), B(' after deducting management fee and vehicle expenses')] }),
    new Paragraph({ children:[] }),

    new Paragraph({ heading:HeadingLevel.HEADING_2, children:[B('3. RESPONSIBILITIES',22,true)] }),
    new Paragraph({ children:[B('Manager: driver selection, daily payment collection, maintenance coordination, monthly reporting.')] }),
    new Paragraph({ children:[B('Investor: vehicle registration and insurance, cooperation with management decisions.')] }),
    new Paragraph({ children:[] }),

    new Paragraph({ heading:HeadingLevel.HEADING_2, children:[B('4. REPORTING & PAYOUTS',22,true)] }),
    new Paragraph({ children:[B('Monthly statement provided by the 5th of the following month. Payout via Mobile Money or bank transfer.')] }),
    new Paragraph({ children:[] }),

    new Paragraph({ heading:HeadingLevel.HEADING_2, children:[B('5. DURATION',22,true)] }),
    new Paragraph({ children:[B('Commences: '), UL(startDate), B('. Terminable by either party with 30 days written notice.')] }),
    new Paragraph({ children:[] }),

    new Paragraph({ heading:HeadingLevel.HEADING_2, children:[B('6. DISPUTE RESOLUTION',22,true)] }),
    new Paragraph({ children:[B('Disputes resolved amicably or referred to competent Rwandan courts.')] }),
    new Paragraph({ spacing:{before:500} }),

    new Table({ width:{size:100,type:WidthType.PERCENTAGE}, rows:[new TableRow({ children:[
      new TableCell({ borders:{top:{style:BorderStyle.NONE},bottom:{style:BorderStyle.NONE},left:{style:BorderStyle.NONE},right:{style:BorderStyle.NONE}}, children:[
        new Paragraph({ children:[B(`For ${orgName}`, 22, true)] }),
        new Paragraph({ spacing:{before:300}, children:[B('Signed: _______________________')] }),
        new Paragraph({ children:[B(`Date: ${today}`)] }),
      ]}),
      new TableCell({ borders:{top:{style:BorderStyle.NONE},bottom:{style:BorderStyle.NONE},left:{style:BorderStyle.NONE},right:{style:BorderStyle.NONE}}, children:[
        new Paragraph({ children:[B(`Investor: ${investorName}`, 22, true)] }),
        new Paragraph({ spacing:{before:300}, children:[B('Signed: _______________________')] }),
        new Paragraph({ children:[B(`Date: ${today}`)] }),
      ]}),
    ]})]})
  ]}]});

  return Buffer.from(await Packer.toBuffer(doc));
}

// ═══════════════════════════════════════════════════════════════════════════
// Generic CSV helper
// ═══════════════════════════════════════════════════════════════════════════
export function toCsv(headers: string[], rows: (string|number|null)[][]): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\n');
}
