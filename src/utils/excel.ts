type Cell = string | number | Date | null | undefined;
export type Sheet = {
  name: string;
  headers: string[];
  rows: Cell[][];
  money?: number[];
  rates?: number[];
  sums?: number[];
  subtitle?: string;
};
export const excelDay = (d: Date | string | null | undefined) =>
  d
    ? new Date(new Date(+new Date(d) + 3600000).toISOString().slice(0, 10))
    : null;
export async function workbook(sheets: Sheet[]) {
  const { Workbook } = await import('exceljs/dist/exceljs.min.js');
  const book = new Workbook();
  book.creator = 'PharmaCare';
  sheets.forEach(
    (
      { name, headers, rows, money = [], rates = [], sums = [], subtitle },
      index,
    ) => {
      const ws = book.addWorksheet(name, {
        views: [
          { state: 'frozen', ySplit: 4, xSplit: 1, showGridLines: false },
        ],
        pageSetup: {
          orientation: 'landscape',
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          printTitlesRow: '1:4',
        },
      });
      const band = (
        row: number,
        title: string,
        bg: string,
        color: string,
        size: number,
      ) => {
        ws.mergeCells(row, 1, row, headers.length);
        const c = ws.getCell(row, 1);
        c.value = title;
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        c.font = { name: 'Calibri', size, bold: true, color: { argb: color } };
        c.alignment = { vertical: 'middle', indent: 1 };
        ws.getRow(row).height = size + 14;
      };
      band(1, 'PharmaCare   /   ' + name, 'FF114B3C', 'FFFFFFFF', 16);
      band(
        2,
        [
          subtitle,
          rows.length + ' ligne(s)',
          new Date().toLocaleDateString('fr-FR', { timeZone: 'Africa/Niamey' }),
        ]
          .filter(Boolean)
          .join('    •    '),
        'FFE5F5EC',
        'FF175C47',
        11,
      );
      ws.getRow(3).height = 6;
      const values = rows.map((r) => r.map((v) => v ?? null));
      if (rows.length)
        ws.addTable({
          name: 'Registre' + (index + 1),
          ref: 'A4',
          headerRow: true,
          totalsRow: false,
          style: { theme: 'TableStyleMedium4', showRowStripes: true },
          columns: headers.map((name) => ({ name, filterButton: true })),
          rows: values,
        });
      else ws.getRow(4).values = headers;
      ws.getRow(4).height = 26;
      headers.forEach((label, i) => {
        const col = ws.getColumn(i + 1);
        col.width = Math.min(
          48,
          values.reduce(
            (w, r) =>
              Math.max(
                w,
                r[i] instanceof Date ? 16 : String(r[i] ?? '').length + 4,
              ),
            Math.max(money.includes(i) ? 21 : 14, label.length + 6),
          ),
        );
        const h = ws.getCell(4, i + 1);
        h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        h.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF187559' },
        };
        h.alignment = { vertical: 'middle', indent: 1, horizontal: 'left' };
      });
      const end = rows.length + 4;
      if (sums.length && rows.length) {
        const total = ws.getRow(end + 1);
        total.getCell(1).value = 'Total filtré';
        sums.forEach((i) => {
          const l = ws.getColumn(i + 1).letter;
          total.getCell(i + 1).value = {
            formula: 'SUBTOTAL(109,' + l + '5:' + l + end + ')',
            result: values.reduce((sum, r) => sum + Number(r[i] ?? 0), 0),
          };
        });
        total.font = { bold: true, color: { argb: 'FF114B3C' } };
        total.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFD5F0E4' },
        };
      }
      ws.eachRow((row, n) => {
        if (n <= 4) return;
        let lines = 1;
        row.eachCell((cell, j) => {
          const i = j - 1;
          if (cell.value instanceof Date) cell.numFmt = 'dd/mm/yyyy';
          if (money.includes(i))
            cell.numFmt = '#,##0 "FCFA";[Red]-#,##0 "FCFA";0 "FCFA"';
          if (rates.includes(i)) cell.numFmt = '0.00%';
          const text = typeof cell.value === 'string';
          if (text)
            lines = Math.max(
              lines,
              Math.ceil(
                String(cell.value).length / ((ws.getColumn(j).width || 14) - 3),
              ),
            );
          cell.alignment = { vertical: 'middle', wrapText: text };
        });
        row.height = Math.min(400, lines * 17 + 6);
      });
    },
  );
  return book;
}
export async function downloadExcel(file: string, sheets: Sheet[]) {
  try {
    const bytes = await (await workbook(sheets)).xlsx.writeBuffer();
    const href = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    const a = document.createElement('a');
    a.href = href;
    a.download = file.replace(/[^\p{L}\d._-]+/gu, '-') + '.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  } catch {
    window.dispatchEvent(
      new CustomEvent('pharmacare:error', {
        detail:
          'Impossible de générer le fichier Excel. Vérifiez la connexion et réessayez.',
      }),
    );
  }
}
