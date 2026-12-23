import { Workbook } from 'exceljs';
import { describe, expect, it } from 'vitest';

import { readSpreadsheet } from './read-spreadsheet';

describe('readSpreadsheet', () => {
  it('should read a CSV file', async () => {
    const file = new File(['Name,Code\nOil,OIL'], 'prices.csv');

    await expect(readSpreadsheet(file)).resolves.toEqual([
      ['Name', 'Code'],
      ['Oil', 'OIL'],
    ]);
  });

  it('should read text, numbers, formulas and dates from the first Excel sheet', async () => {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Prices');
    sheet.getRow(1).values = ['Name', 'Price', 'Effective date'];
    sheet.getRow(3).values = [
      { richText: [{ text: 'Oil ' }, { text: 'massage' }] },
      { formula: '100*2.5', result: 250 },
      new Date('2026-07-01T00:00:00Z'),
    ];
    const file = new File([await workbook.xlsx.writeBuffer()], 'prices.XLSX');

    const table = await readSpreadsheet(file);

    // The blank row stays, so row numbers match the spreadsheet.
    expect(table).toHaveLength(3);
    expect(table[2]).toEqual(['Oil massage', '250', '2026-07-01']);
  });

  it('should read formulas that return false, zero or empty text', async () => {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Prices');
    sheet.addRow(['Name', 'Code', 'Category', 'Price', 'Active']);
    sheet.addRow([
      'Oil',
      { formula: '1-1', result: 0 },
      { formula: '""', result: '' },
      { formula: '5-5', result: 0 },
      { formula: '1=2', result: false },
    ]);
    const file = new File([await workbook.xlsx.writeBuffer()], 'prices.xlsx');

    const [, row] = await readSpreadsheet(file);

    expect(row).toEqual(['Oil', '0', '', '0', 'false']);
  });

  it('should mark formulas in a file that was never calculated', async () => {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Prices');
    sheet.addRow(['Name', 'Code', 'Category', 'Price', 'Active']);
    sheet.addRow(['Oil', { formula: 'A9' }, 'Other', 20, { formula: '1=2' }]);
    const file = new File([await workbook.xlsx.writeBuffer()], 'prices.xlsx');

    const [, row] = await readSpreadsheet(file);

    expect(row).toEqual(['Oil', '#FORMULA!', 'Other', '20', '#FORMULA!']);
  });

  it('should keep codes as Excel shows them and pass on error cells', async () => {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Prices');
    const codes: Array<[code: unknown, format: string | undefined, shown: string]> = [
      [12, '00000', '00012'],
      [12, '"ABH-"000', 'ABH-012'],
      [12345, '000-0', '1234-5'],
      ['00012', undefined, '00012'],
      [99213, undefined, '99213'],
      [99213, '0', '99213'],
      [{ formula: '6*2', result: 12 }, '0000', '0012'],
      [12, '??/??', '#FORMAT!'],
      [12, '0.00', '#FORMAT!'],
      [12, '#,##0', '#FORMAT!'],
      [12.5, '0', '#FORMAT!'],
      [{ error: '#N/A' }, undefined, '#N/A'],
    ];
    sheet.addRow(['Name', 'Code', 'Category', 'Price']);
    for (const [code, format] of codes) {
      const row = sheet.addRow(['Oil', code, 'Other', 20]);
      if (format) row.getCell(2).numFmt = format;
      row.getCell(4).numFmt = '"AED "000';
    }
    const file = new File([await workbook.xlsx.writeBuffer()], 'prices.xlsx');

    const [, ...rows] = await readSpreadsheet(file);

    expect(rows.map((row) => row[1])).toEqual(codes.map(([, , shown]) => shown));
    // Only codes follow their format: a price is a number.
    expect(rows.every((row) => row[3] === '20')).toBe(true);
  });
});
