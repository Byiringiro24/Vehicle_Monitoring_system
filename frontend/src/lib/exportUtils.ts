/**
 * ARTIC VMS — Shared Export Utilities
 * Produces well-designed Excel (.xlsx) and PDF files with:
 *   - Company logo (uploaded by admin, falls back to text header)
 *   - Consistent branding: navy header, indigo accents, alternating row shading
 *   - Proper column widths, number formatting, borders
 *
 * Usage:
 *   exportExcel({ title, columns, rows, orgName, logoUrl, filename })
 *   exportPdf({ title, columns, rows, orgName, logoUrl, filename, subtitle })
 */
import * as XLSX from 'xlsx';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ExportColumn {
  header: string;
  key: string;
  width?: number;           // character width for Excel
  format?: 'text' | 'number' | 'currency' | 'date' | 'percent';
  align?: 'left' | 'center' | 'right';
}

export interface ExportOptions {
  title: string;
  subtitle?: string;
  columns: ExportColumn[];
  rows: Record<string, any>[];
  orgName: string;
  logoUrl?: string;         // base64 or URL — used for PDF
  currency?: string;
  filename?: string;
  sheetName?: string;
}

// ─── Color palette ────────────────────────────────────────────────────────────
const C = {
  headerBg:    '1E3A6E',   // dark navy
  headerFg:    'FFFFFF',
  subBg:       '2563EB',   // indigo-600
  subFg:       'FFFFFF',
  altRow:      'EEF2FF',   // indigo-50
  border:      'CBD5E1',   // slate-300
  total:       'DBEAFE',   // blue-100
  totalFg:     '1E3A6E',
  currency:    '15803D',   // green-700
  negative:    'DC2626',   // red-600
};

// ─── Excel Export ─────────────────────────────────────────────────────────────

function cellRef(row: number, col: number): string {
  const colLetter = String.fromCharCode(65 + col);
  return `${colLetter}${row}`;
}

function applyBorder(ws: XLSX.WorkSheet, cell: string) {
  if (!ws[cell]) ws[cell] = { t: 's', v: '' };
  ws[cell].s = {
    ...(ws[cell].s ?? {}),
    border: {
      top:    { style: 'thin', color: { rgb: C.border } },
      bottom: { style: 'thin', color: { rgb: C.border } },
      left:   { style: 'thin', color: { rgb: C.border } },
      right:  { style: 'thin', color: { rgb: C.border } },
    },
  };
}

export function exportExcel(opts: ExportOptions): void {
  const {
    title, subtitle, columns, rows, orgName,
    currency = 'RWF', filename = 'report', sheetName,
  } = opts;

  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};
  const cols = columns.length;
  let r = 0; // current row (0-indexed)

  // ── Row 1: Company name ───────────────────────────────────────────────────
  ws[cellRef(r + 1, 0)] = {
    t: 's', v: orgName.toUpperCase(),
    s: {
      font:      { bold: true, sz: 16, color: { rgb: C.headerBg } },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };
  ws['!merges'] = ws['!merges'] ?? [];
  ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: cols - 1 } });
  r++;

  // ── Row 2: Title ──────────────────────────────────────────────────────────
  ws[cellRef(r + 1, 0)] = {
    t: 's', v: title,
    s: {
      font:      { bold: true, sz: 13, color: { rgb: 'FFFFFF' } },
      fill:      { fgColor: { rgb: C.headerBg } },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };
  ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: cols - 1 } });
  r++;

  // ── Row 3: Subtitle / date ────────────────────────────────────────────────
  const dateStr = subtitle ?? `Generated: ${new Date().toLocaleString()} · ${orgName}`;
  ws[cellRef(r + 1, 0)] = {
    t: 's', v: dateStr,
    s: {
      font:      { italic: true, sz: 10, color: { rgb: '64748B' } },
      alignment: { horizontal: 'center' },
    },
  };
  ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: cols - 1 } });
  r++;

  // ── Empty row ─────────────────────────────────────────────────────────────
  r++;

  // ── Column headers ────────────────────────────────────────────────────────
  columns.forEach((col, c) => {
    const cell = cellRef(r + 1, c);
    ws[cell] = {
      t: 's', v: col.header,
      s: {
        font:      { bold: true, sz: 11, color: { rgb: C.headerFg } },
        fill:      { fgColor: { rgb: C.subBg } },
        alignment: { horizontal: col.align ?? (col.format === 'number' || col.format === 'currency' ? 'right' : 'left'), vertical: 'center', wrapText: true },
        border: {
          top:    { style: 'medium', color: { rgb: C.headerBg } },
          bottom: { style: 'medium', color: { rgb: C.headerBg } },
          left:   { style: 'thin',   color: { rgb: C.headerFg } },
          right:  { style: 'thin',   color: { rgb: C.headerFg } },
        },
      },
    };
  });
  r++;

  // ── Data rows ─────────────────────────────────────────────────────────────
  const totals: number[] = new Array(cols).fill(0);
  const hasTotals        = columns.some(c => c.format === 'currency' || c.format === 'number');

  rows.forEach((row, rowIdx) => {
    const isAlt = rowIdx % 2 === 1;
    columns.forEach((col, c) => {
      const raw   = row[col.key];
      const cell  = cellRef(r + 1, c);
      const isNum = col.format === 'number' || col.format === 'currency';
      const val   = isNum ? (Number(raw) || 0) : (raw ?? '');

      if (isNum && typeof val === 'number') totals[c] += val;

      const numFmt = col.format === 'currency'
        ? `#,##0.00 "${currency}"`
        : col.format === 'percent'
          ? '0.00%'
          : col.format === 'number'
            ? '#,##0'
            : '@';

      ws[cell] = {
        t: isNum ? 'n' : 's',
        v: val,
        z: isNum ? numFmt : undefined,
        s: {
          font:      { sz: 10, color: isNum && typeof val === 'number' && val < 0 ? { rgb: C.negative } : undefined },
          fill:      isAlt ? { fgColor: { rgb: C.altRow } } : undefined,
          alignment: { horizontal: col.align ?? (isNum ? 'right' : 'left'), vertical: 'center' },
          border: {
            top:    { style: 'thin', color: { rgb: C.border } },
            bottom: { style: 'thin', color: { rgb: C.border } },
            left:   { style: 'thin', color: { rgb: C.border } },
            right:  { style: 'thin', color: { rgb: C.border } },
          },
        },
      };
    });
    r++;
  });

  // ── Totals row ────────────────────────────────────────────────────────────
  if (hasTotals && rows.length > 0) {
    columns.forEach((col, c) => {
      const cell  = cellRef(r + 1, c);
      const isNum = col.format === 'currency' || col.format === 'number';
      const numFmt = col.format === 'currency' ? `#,##0.00 "${currency}"` : col.format === 'number' ? '#,##0' : '@';
      ws[cell] = {
        t: c === 0 ? 's' : isNum ? 'n' : 's',
        v: c === 0 ? 'TOTAL' : isNum ? totals[c] : '',
        z: isNum ? numFmt : undefined,
        s: {
          font:      { bold: true, sz: 10, color: { rgb: C.totalFg } },
          fill:      { fgColor: { rgb: C.total } },
          alignment: { horizontal: c === 0 ? 'left' : 'right', vertical: 'center' },
          border: {
            top:    { style: 'medium', color: { rgb: C.subBg } },
            bottom: { style: 'medium', color: { rgb: C.border } },
            left:   { style: 'thin',   color: { rgb: C.border } },
            right:  { style: 'thin',   color: { rgb: C.border } },
          },
        },
      };
    });
    r++;
  }

  // ── Column widths ─────────────────────────────────────────────────────────
  ws['!cols'] = columns.map(col => ({
    wch: col.width ?? Math.max(
      col.header.length + 2,
      ...rows.slice(0, 50).map(row => String(row[col.key] ?? '').length),
    ),
  }));

  // ── Row heights ───────────────────────────────────────────────────────────
  ws['!rows'] = [
    { hpt: 28 }, // org name
    { hpt: 22 }, // title
    { hpt: 16 }, // subtitle
    { hpt: 6  }, // empty
    { hpt: 22 }, // headers
    ...rows.map(() => ({ hpt: 18 })),
    { hpt: 20 }, // totals
  ];

  // ── Sheet range ───────────────────────────────────────────────────────────
  ws['!ref'] = `A1:${cellRef(r, cols - 1)}`;

  XLSX.utils.book_append_sheet(wb, ws, (sheetName ?? title).substring(0, 31));
  XLSX.writeFile(wb, `${filename}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

// ─── Multi-sheet Excel ────────────────────────────────────────────────────────
export function exportExcelMultiSheet(
  sheets: Array<ExportOptions & { sheetName: string }>,
  filename: string,
): void {
  if (sheets.length === 1) {
    exportExcel({ ...sheets[0], filename });
    return;
  }
  const wb = XLSX.utils.book_new();
  // Add cover sheet
  const cover: XLSX.WorkSheet = {};
  cover['A1'] = { t: 's', v: sheets[0].orgName, s: { font: { bold: true, sz: 18, color: { rgb: C.headerBg } } } };
  cover['A2'] = { t: 's', v: filename.replace(/_/g, ' ').replace(/-/g, ' ') };
  cover['A3'] = { t: 's', v: `Generated: ${new Date().toLocaleString()}` };
  cover['A5'] = { t: 's', v: 'Contents:', s: { font: { bold: true } } };
  sheets.forEach((s, i) => {
    cover[`A${6 + i}`] = { t: 's', v: `${i + 1}. ${s.sheetName}` };
  });
  cover['!ref'] = `A1:A${6 + sheets.length}`;
  cover['!cols'] = [{ wch: 50 }];
  XLSX.utils.book_append_sheet(wb, cover, 'Contents');

  sheets.forEach(s => {
    // We build each sheet independently but skip writing to file
    // Instead we build the worksheet and append it
    const tmpWb = XLSX.utils.book_new();
    exportExcel({ ...s, filename: '__tmp__' });
    // Since we can't intercept XLSX.writeFile, we re-build inline:
    const ws = buildSheet(s);
    XLSX.utils.book_append_sheet(wb, ws, s.sheetName.substring(0, 31));
  });

  XLSX.writeFile(wb, `${filename}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function buildSheet(opts: ExportOptions): XLSX.WorkSheet {
  const { title, subtitle, columns, rows, orgName, currency = 'RWF' } = opts;
  const ws: XLSX.WorkSheet = {};
  const cols = columns.length;
  let r = 0;
  ws['!merges'] = [];

  // org name
  ws[cellRef(r + 1, 0)] = { t: 's', v: orgName.toUpperCase(), s: { font: { bold: true, sz: 14, color: { rgb: C.headerBg } }, alignment: { horizontal: 'center' } } };
  ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: cols - 1 } }); r++;
  // title
  ws[cellRef(r + 1, 0)] = { t: 's', v: title, s: { font: { bold: true, sz: 12, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: C.headerBg } }, alignment: { horizontal: 'center' } } };
  ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: cols - 1 } }); r++;
  // subtitle
  ws[cellRef(r + 1, 0)] = { t: 's', v: subtitle ?? `Generated: ${new Date().toLocaleString()}`, s: { font: { italic: true, sz: 9 }, alignment: { horizontal: 'center' } } };
  ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: cols - 1 } }); r++;
  r++; // blank

  // headers
  columns.forEach((col, c) => {
    ws[cellRef(r + 1, c)] = {
      t: 's', v: col.header,
      s: { font: { bold: true, sz: 10, color: { rgb: C.headerFg } }, fill: { fgColor: { rgb: C.subBg } }, alignment: { horizontal: col.format === 'currency' || col.format === 'number' ? 'right' : 'left' } },
    };
  }); r++;

  rows.forEach((row, rowIdx) => {
    const isAlt = rowIdx % 2 === 1;
    columns.forEach((col, c) => {
      const raw = row[col.key];
      const isNum = col.format === 'number' || col.format === 'currency';
      const val = isNum ? (Number(raw) || 0) : (raw ?? '');
      const numFmt = col.format === 'currency' ? `#,##0 "${currency}"` : col.format === 'number' ? '#,##0' : '@';
      ws[cellRef(r + 1, c)] = {
        t: isNum ? 'n' : 's', v: val,
        z: isNum ? numFmt : undefined,
        s: {
          fill:      isAlt ? { fgColor: { rgb: C.altRow } } : undefined,
          alignment: { horizontal: isNum ? 'right' : 'left' },
          border:    { top: { style: 'thin', color: { rgb: C.border } }, bottom: { style: 'thin', color: { rgb: C.border } }, left: { style: 'thin', color: { rgb: C.border } }, right: { style: 'thin', color: { rgb: C.border } } },
        },
      };
    });
    r++;
  });

  ws['!ref'] = `A1:${cellRef(r, cols - 1)}`;
  ws['!cols'] = columns.map(col => ({ wch: col.width ?? Math.max(col.header.length + 2, ...rows.slice(0, 30).map(row => String(row[col.key] ?? '').length)) }));
  return ws;
}

// ─── PDF Export ───────────────────────────────────────────────────────────────

export async function exportPdf(opts: ExportOptions): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const {
    title, subtitle, columns, rows, orgName,
    logoUrl, currency = 'RWF', filename = 'report',
  } = opts;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // ── Header background ─────────────────────────────────────────────────────
  doc.setFillColor(30, 58, 110);  // navy
  doc.rect(0, 0, pageW, 28, 'F');

  // ── Logo ─────────────────────────────────────────────────────────────────
  let logoX = 10;
  if (logoUrl) {
    try {
      doc.addImage(logoUrl, 'PNG', 10, 4, 20, 20);
      logoX = 34;
    } catch {}
  }

  // ── Org name + title ─────────────────────────────────────────────────────
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(orgName.toUpperCase(), logoX, 12);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(title, logoX, 19);

  // ── Date (right-aligned) ──────────────────────────────────────────────────
  doc.setFontSize(8);
  const dateText = subtitle ?? `Generated: ${new Date().toLocaleString()}`;
  doc.text(dateText, pageW - 10, 12, { align: 'right' });

  // ── ARTIC VMS watermark ───────────────────────────────────────────────────
  doc.setFontSize(7);
  doc.setTextColor(180, 200, 255);
  doc.text('ARTIC VMS', pageW - 10, 20, { align: 'right' });

  // ── Table ─────────────────────────────────────────────────────────────────
  doc.setTextColor(0, 0, 0);

  const tableColumns = columns.map(col => ({
    header: col.header,
    dataKey: col.key,
  }));

  const tableRows = rows.map(row =>
    Object.fromEntries(
      columns.map(col => {
        const val = row[col.key];
        if (col.format === 'currency' && typeof val === 'number') {
          return [col.key, `${currency} ${val.toLocaleString()}`];
        }
        if (col.format === 'number' && typeof val === 'number') {
          return [col.key, val.toLocaleString()];
        }
        return [col.key, val ?? ''];
      })
    )
  );

  autoTable(doc, {
    columns: tableColumns,
    body: tableRows,
    startY: 32,
    margin: { left: 10, right: 10 },
    styles: {
      fontSize:  8,
      cellPadding: 2.5,
      overflow:  'linebreak',
      valign:    'middle',
    },
    headStyles: {
      fillColor:   [37, 99, 235],  // indigo-600
      textColor:   [255, 255, 255],
      fontStyle:   'bold',
      fontSize:    8,
      halign:      'left',
    },
    alternateRowStyles: {
      fillColor: [238, 242, 255],  // indigo-50
    },
    columnStyles: Object.fromEntries(
      columns.map((col, i) => [
        col.key,
        { halign: col.format === 'currency' || col.format === 'number' ? 'right' : (col.align ?? 'left') },
      ])
    ),
    didDrawPage: (data: any) => {
      // Footer on every page
      const pageNum = (doc as any).internal.getNumberOfPages();
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(`Page ${data.pageNumber}`, pageW / 2, pageH - 5, { align: 'center' });
      doc.text(orgName, 10, pageH - 5);
      doc.text(new Date().toLocaleDateString(), pageW - 10, pageH - 5, { align: 'right' });
      // Bottom line
      doc.setDrawColor(203, 213, 225);
      doc.line(10, pageH - 8, pageW - 10, pageH - 8);
    },
    // Totals row styling
    foot: columns.some(c => c.format === 'currency' || c.format === 'number')
      ? [Object.fromEntries(columns.map((col, i) => {
          const isNum = col.format === 'currency' || col.format === 'number';
          if (!isNum) return [col.key, i === 0 ? 'TOTAL' : ''];
          const total = rows.reduce((s, row) => s + (Number(row[col.key]) || 0), 0);
          return [col.key, col.format === 'currency' ? `${currency} ${total.toLocaleString()}` : total.toLocaleString()];
        }))]
      : undefined,
    footStyles: {
      fillColor:  [219, 234, 254],  // blue-100
      textColor:  [30, 58, 110],
      fontStyle:  'bold',
      halign:     'right',
    },
  });

  doc.save(`${filename}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
