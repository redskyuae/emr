import { describe, expect, it } from 'vitest';

import { CHARGE_ITEM_IMPORT_TEMPLATE, parseCsv, toImportRows } from './charge-item-import-file';

const header = ['Name', 'Code', 'Category', 'Price'];

describe('parseCsv', () => {
  it('should read quoted cells, a byte order mark and Windows line ends', () => {
    expect(parseCsv('\uFEFFName,Code\r\n"Oil, warm ""60""\nmin",ABH\r\n')).toEqual([
      ['Name', 'Code'],
      ['Oil, warm "60"\nmin', 'ABH'],
    ]);
  });

  it('should detect semicolon and tab separators', () => {
    expect(parseCsv('Name;Price\nOil;1,5')).toEqual([
      ['Name', 'Price'],
      ['Oil', '1,5'],
    ]);
    expect(parseCsv('Name\tPrice\nOil\t2')).toEqual([
      ['Name', 'Price'],
      ['Oil', '2'],
    ]);
  });
});

describe('toImportRows', () => {
  it('should read the template it offers', () => {
    const result = toImportRows(parseCsv(CHARGE_ITEM_IMPORT_TEMPLATE));

    expect(result).toMatchObject({
      success: true,
      rows: [
        { rowNumber: 2, values: { name: 'General Consultation', unitPrice: 200, isActive: true } },
        {
          rowNumber: 3,
          values: { name: 'Abhyanga + Swedana', category: 'PROCEDURE', codeType: 'LOCAL' },
        },
      ],
    });
  });

  it('should find the heading row below a title and skip blank rows', () => {
    const result = toImportRows([
      ['Price list 2026'],
      [],
      ['Code', 'service name', 'CATEGORY', 'Unit_Price *', 'Remarks'],
      ['', '', '', ''],
      ['ABH', 'Abhyanga', 'procedure', '1,250.50', 'ignored'],
    ]);

    expect(result).toEqual({
      success: true,
      rows: [
        {
          rowNumber: 5,
          values: { code: 'ABH', name: 'Abhyanga', category: 'PROCEDURE', unitPrice: 1250.5 },
        },
      ],
    });
  });

  it('should pass on values it does not understand for the API to report', () => {
    const result = toImportRows([
      [...header, 'Active'],
      ['Oil', 'OIL', 'Spa', 'free', 'maybe'],
      ['Steam', 'STM', 'Procedure', '1,5', 'Inactive'],
    ]);

    expect(result).toMatchObject({
      success: true,
      rows: [
        { values: { category: 'SPA', unitPrice: 'free', isActive: 'maybe' } },
        { values: { unitPrice: '1,5', isActive: false } },
      ],
    });
  });

  it('should explain a file without the needed headings or without rows', () => {
    expect(toImportRows([['Name', 'Price']])).toEqual({
      success: false,
      error: 'The file needs a heading row with Name, Code, Category and Price columns.',
    });
    expect(toImportRows([header])).toEqual({
      success: false,
      error: 'The file has no Charge Items under its heading row.',
    });
  });
});
