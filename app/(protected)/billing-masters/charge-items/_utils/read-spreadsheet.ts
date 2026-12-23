import type { Cell, CellValue } from 'exceljs';

import { findCodeColumn, parseCsv } from './charge-item-import-file';

function cellText(value: CellValue): string {
  if (value === null || value === undefined) return '';
  // Excel dates carry no time zone; exceljs reads them as UTC.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== 'object') return String(value);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('text' in value) return cellText(value.text as CellValue);
  if ('result' in value) return cellText(value.result as CellValue);
  if ('error' in value) return value.error;
  return '';
}

// Excel can show the number 12 as 00012 or ABH-012, and that is the code staff mean. A format this
// cannot reproduce is reported as an error cell, never imported as another code.
function codeText(cell: Cell): string {
  const text = cellText(cell.value);
  const format = cell.numFmt?.split(';')[0] ?? 'General';
  const isNumber = typeof (cell.result ?? cell.value) === 'number';

  if (!isNumber || /^(General|@|#|[#,]*0(\.0+)?)$/i.test(format)) return text;

  const parts = format.match(/"[^"]*"|\\.|0|[-/ ]|./g) ?? [];
  const isLiteral = (part: string) => part.length > 1 || /[-/ ]/.test(part);
  if (!/^\d+$/.test(text) || !parts.every((part) => part === '0' || isLiteral(part))) {
    return '#FORMAT!';
  }

  const places = parts.filter((part) => part === '0').length;
  const digits = [...text.padStart(places, '0')];
  // Digits beyond the places all go in the first one, as Excel shows them.
  const slots = [digits.splice(0, digits.length - places + 1).join(''), ...digits];

  return parts
    .map((part) => (part === '0' ? slots.shift() : part.replace(/^"|"$|^\\/g, '')))
    .join('');
}

/** The cells of a CSV file, or of the first sheet of an Excel workbook, as text. */
export async function readSpreadsheet(file: File): Promise<string[][]> {
  if (!/\.xlsx$/i.test(file.name)) {
    return parseCsv(await file.text());
  }

  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const table: string[][] = [];

  const sheet = workbook.worksheets[0];

  sheet?.eachRow({ includeEmpty: true }, (row) => {
    // exceljs numbers cells from 1, leaving the first entry unused.
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    table.push(Array.from(values, (value) => cellText(value as CellValue)));
  });

  const code = findCodeColumn(table);

  if (code) {
    for (let index = code.headerIndex + 1; index < table.length; index += 1) {
      if (table[index][code.column]) {
        table[index][code.column] = codeText(sheet.getCell(index + 1, code.column + 1));
      }
    }
  }

  return table;
}
