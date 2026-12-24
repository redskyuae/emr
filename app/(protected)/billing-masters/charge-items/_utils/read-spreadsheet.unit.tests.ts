import { Workbook } from 'exceljs';
import JSZip from 'jszip';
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

  it('should tell formulas that returned empty text from formulas without a result', async () => {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Prices');
    sheet.addRow(['Name', 'Code', 'Price', 'Active', 'Description', 'Effective date', 'Category']);
    sheet.addRow([
      'Oil',
      { formula: '1-1', result: 0 },
      { formula: '5-5', result: 0 },
      { formula: '1=2', result: false },
      { formula: 'B9' },
      { formula: 'C9' },
      { formula: 'D9' },
    ]);
    // exceljs cannot write an empty result, so these are written the way Excel does. The last one is
    // how other tools write a formula they did not work out.
    const zip = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
    const path = 'xl/worksheets/sheet1.xml';
    const xml = await zip.file(path)!.async('string');
    const saved = xml
      .replace(/<c r="E2"[^>]*><f>B9<\/f><\/c>/, '<c r="E2" t="str"><f>B9</f><v></v></c>')
      .replace(/<c r="F2"[^>]*><f>C9<\/f><\/c>/, '<c r="F2" s="0" t="str"><f>C9</f><v/></c>')
      .replace(/<c r="G2"[^>]*><f>D9<\/f><\/c>/, '<c r="G2"><f>D9</f><v></v></c>');
    expect(saved.match(/<v><\/v>|<v\/>/g)).toHaveLength(3);
    zip.file(path, saved);
    const file = new File([await zip.generateAsync({ type: 'arraybuffer' })], 'prices.xlsx');

    const [, row] = await readSpreadsheet(file);

    expect(row.map((text) => text.trim())).toEqual(['Oil', '0', '0', 'false', '', '', '#FORMULA!']);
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
      [12, '0;0;"00000"', '12'],
      [0, '0;0;"00000"', '#FORMAT!'],
      [-5, 'General;"X"', '#FORMAT!'],
      [0, '0000', '0000'],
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
