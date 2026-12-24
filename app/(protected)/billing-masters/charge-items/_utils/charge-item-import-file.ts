import { CHARGE_ITEM_CATEGORY_OPTIONS } from './charge-item-category';
import type { ImportChargeItemsRequest } from '@/app/api/v1/charge-items/import/types';

type ImportRowValues = ImportChargeItemsRequest['rows'][number];

/** One data row, with the row number the user sees in their spreadsheet. */
export type ChargeItemFileRow = {
  rowNumber: number;
  values: ImportRowValues;
  /** Cells the spreadsheet itself could not work out. The row must not be imported. */
  cellErrors: string[];
};

type ParsedImportFile =
  { success: true; rows: ChargeItemFileRow[] } | { success: false; error: string };

const COLUMN_NAMES: Record<string, keyof ImportRowValues> = {
  name: 'name',
  'service name': 'name',
  'charge item': 'name',
  code: 'code',
  'service code': 'code',
  price: 'unitPrice',
  'unit price': 'unitPrice',
  category: 'category',
  'code type': 'codeType',
  status: 'isActive',
  active: 'isActive',
  'effective date': 'effectiveDate',
  description: 'description',
};

// A price list exported from another system often opens with a title and a blank line.
const HEADER_SEARCH_ROWS = 10;

export const CHARGE_ITEM_IMPORT_TEMPLATE = [
  'Name,Code,Category,Price,Code type,Effective date,Description,Active',
  'General Consultation,CONS_GEN,Consultation,200.00,Local,,Outpatient consultation,Yes',
  'Abhyanga + Swedana,PK-ABH,Procedure,250.00,Local,,One 60 minute session,Yes',
  '',
].join('\r\n');

function normalizeHeader(cell: string) {
  return cell
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, ' ')
    .replace(/\s*\*$/, '');
}

/** Where the code column and its rows are, for a reader that must treat codes differently. */
export function findCodeColumn(table: string[][]) {
  const headerIndex = findHeaderIndex(table);

  return headerIndex === -1
    ? null
    : {
        headerIndex,
        column: table[headerIndex].findIndex(
          (cell) => COLUMN_NAMES[normalizeHeader(cell)] === 'code'
        ),
      };
}

function findHeaderIndex(table: string[][]) {
  return table.slice(0, HEADER_SEARCH_ROWS).findIndex((cells) => {
    const fields = new Set(cells.map((cell) => COLUMN_NAMES[normalizeHeader(cell)]));
    return (['name', 'code', 'category', 'unitPrice'] as const).every((field) => fields.has(field));
  });
}

/**
 * Splits CSV text into rows of cells, separated by commas, semicolons or tabs. The separator is the
 * one that yields a heading row, because a title above the headings may hold none, or another one.
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const tables = [',', ';', '\t'].map((separator) => splitCells(source, separator));

  return tables.find((table) => findHeaderIndex(table) !== -1) ?? tables[0];
}

function splitCells(source: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (quoted) {
      if (character !== '"') {
        cell += character;
      } else if (source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (character === '"' && cell === '') {
      quoted = true;
    } else if (character === separator) {
      row.push(cell);
      cell = '';
    } else if (character === '\n') {
      rows.push([...row, cell.replace(/\r$/, '')]);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }

  if (cell !== '' || row.length > 0) {
    rows.push([...row, cell]);
  }

  return rows;
}

// What Excel shows in place of a value it could not work out, such as #N/A or #DIV/0!.
const SPREADSHEET_ERROR = /^#(N\/A|[A-Z0-9/]+[!?])$/;

/** Stands for a formula whose result the file does not hold. */
export const MISSING_RESULT = '#FORMULA!';

// Text the API would refuse is passed on as typed, so its message names the problem.
function toFieldValue(field: keyof ImportRowValues, text: string): unknown {
  switch (field) {
    case 'unitPrice': {
      const plain = text.replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, '');
      return plain !== '' && Number.isFinite(Number(plain)) ? Number(plain) : text;
    }
    case 'category':
      return (
        CHARGE_ITEM_CATEGORY_OPTIONS.find(
          (option) => option.label.toLowerCase() === text.toLowerCase()
        )?.value ?? text.toUpperCase()
      );
    case 'codeType':
      return text.toUpperCase();
    case 'isActive':
      if (/^(yes|y|true|1|active)$/i.test(text)) return true;
      if (/^(no|n|false|0|inactive)$/i.test(text)) return false;
      return text;
    default:
      return text;
  }
}

/** Reads the cells of a price list into Charge Item rows, finding the columns by their headings. */
export function toImportRows(table: string[][]): ParsedImportFile {
  const headerIndex = findHeaderIndex(table);

  if (headerIndex === -1) {
    return {
      success: false,
      error: 'The file needs a heading row with Name, Code, Category and Price columns.',
    };
  }

  const fields = table[headerIndex].map((cell) => COLUMN_NAMES[normalizeHeader(cell)]);
  const rows = table.slice(headerIndex + 1).flatMap((cells, index): ChargeItemFileRow[] => {
    const values: ImportRowValues = {};
    const cellErrors: string[] = [];

    cells.forEach((cell, column) => {
      const field = fields[column];
      const text = cell.trim();
      if (field && SPREADSHEET_ERROR.test(text)) {
        const heading = table[headerIndex][column].trim();
        cellErrors.push(
          text === MISSING_RESULT
            ? `${heading} has a formula without a saved result. Save the file in Excel, or replace the formula with its value, and try again.`
            : `${heading} shows ${text} in the file.`
        );
      }
      if (field && text !== '' && values[field] === undefined) {
        values[field] = toFieldValue(field, text);
      }
    });

    // Rows are numbered from 1 in a spreadsheet, and blank rows are skipped.
    return Object.keys(values).length > 0
      ? [{ rowNumber: headerIndex + index + 2, values, cellErrors }]
      : [];
  });

  return rows.length > 0
    ? { success: true, rows }
    : { success: false, error: 'The file has no Charge Items under its heading row.' };
}
