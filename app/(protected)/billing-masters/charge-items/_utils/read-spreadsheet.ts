import type { Cell, CellValue } from 'exceljs';

import { findCodeColumn, MISSING_RESULT, parseCsv } from './charge-item-import-file';

function isFormula(cell: Cell) {
  const { value } = cell;
  return (
    typeof value === 'object' && value !== null && ('formula' in value || 'sharedFormula' in value)
  );
}

// exceljs leaves a result of false or 0 out of a formula's value, but keeps it in the cell's result.
// A merged cell has the value of its master, and only the master has the result.
function cellValue(cell: Cell): CellValue {
  return isFormula(cell) ? (cell.master ?? cell).result : cell.value;
}

function valueText(value: CellValue): string {
  if (value === null || value === undefined) return '';
  // Excel dates carry no time zone; exceljs reads them as UTC.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== 'object') return String(value);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('text' in value) return valueText(value.text as CellValue);
  if ('error' in value) return value.error;
  return '';
}

// Excel can show the number 12 as 00012 or ABH-012, and that is the code staff mean. A format this
// cannot reproduce is reported as an error cell, never imported as another code.
function codeText(code: number, numberFormat: string | undefined): string {
  const text = String(code);
  const [format, ...otherSections] = (numberFormat ?? 'General').split(';');

  // The first section of a format is certain to apply only to numbers above zero.
  if (code <= 0 && otherSections.length > 0) return '#FORMAT!';
  if (/^(General|@)$/i.test(format)) return text;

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

// A formula cell that holds text, and the empty text saved as its result.
const EMPTY_TEXT_RESULT =
  /(<c\b[^>]*\bt="str"[^>]*>\s*<f\b(?:[^>]*\/>|[^>]*>[^<]*<\/f>)\s*)<v\b(?:[^>]*\/>|[^>]*><\/v>)/g;

// exceljs drops a result that is empty text, which then looks like a formula nobody worked out. A
// space in its place is kept, and is as blank as empty text to the import.
async function keepEmptyResults(workbook: ArrayBuffer): Promise<ArrayBuffer> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(workbook);

  await Promise.all(
    zip.file(/^xl\/worksheets\/[^/]+\.xml$/).map(async (sheet) => {
      const xml = await sheet.async('string');
      zip.file(sheet.name, xml.replace(EMPTY_TEXT_RESULT, '$1<v> </v>'));
    })
  );

  return zip.generateAsync({ type: 'arraybuffer' });
}

/** The cells of a CSV file, or of the first sheet of an Excel workbook, as text. */
export async function readSpreadsheet(file: File): Promise<string[][]> {
  if (!/\.xlsx$/i.test(file.name)) {
    return parseCsv(await file.text());
  }

  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  await workbook.xlsx.load(await keepEmptyResults(await file.arrayBuffer()));
  const table: string[][] = [];

  const sheet = workbook.worksheets[0];

  sheet?.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    row.eachCell((cell, column) => {
      const value = cellValue(cell);
      cells[column - 1] =
        isFormula(cell) && value === undefined ? MISSING_RESULT : valueText(value);
    });
    // Cells without a value are skipped above.
    table.push(Array.from(cells, (text) => text ?? ''));
  });

  const code = findCodeColumn(table);

  if (code) {
    for (let index = code.headerIndex + 1; index < table.length; index += 1) {
      const cell = sheet.getCell(index + 1, code.column + 1);
      const value = cellValue(cell);
      if (typeof value === 'number') {
        table[index][code.column] = codeText(value, cell.numFmt);
      }
    }
  }

  return table;
}
