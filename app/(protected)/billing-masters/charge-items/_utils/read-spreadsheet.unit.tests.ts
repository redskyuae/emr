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
});
