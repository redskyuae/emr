import type { CellValue } from 'exceljs';

import { parseCsv } from './charge-item-import-file';

function cellText(value: CellValue): string {
  if (value === null || value === undefined) return '';
  // Excel dates carry no time zone; exceljs reads them as UTC.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== 'object') return String(value);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('text' in value) return cellText(value.text as CellValue);
  if ('result' in value) return cellText(value.result as CellValue);
  return '';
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

  workbook.worksheets[0]?.eachRow({ includeEmpty: true }, (row) => {
    // exceljs numbers cells from 1, leaving the first entry unused.
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    table.push(Array.from(values, (value) => cellText(value as CellValue)));
  });

  return table;
}
