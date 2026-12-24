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
    expect(parseCsv('Name;Code;Category;Price\nOil;OIL;Other;1,5')).toEqual([
      header,
      ['Oil', 'OIL', 'Other', '1,5'],
    ]);
    expect(parseCsv('Name\tCode\tCategory\tPrice\nOil\tOIL\tOther\t2')).toEqual([
      header,
      ['Oil', 'OIL', 'Other', '2'],
    ]);
  });

  it.each([';', '\t'])('should detect a %j separator below a title with commas', (separator) => {
    const lines = ['Price list, Dubai, 2026, final, v2', '', header.join(separator)];
    const result = toImportRows(
      parseCsv([...lines, ['Oil', 'OIL', 'Other', '2'].join(separator)].join('\n'))
    );

    expect(result).toMatchObject({
      success: true,
      rows: [{ rowNumber: 4, values: { name: 'Oil', code: 'OIL', unitPrice: 2 } }],
    });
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
          cellErrors: [],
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

  it('should explain a formula without a stored result', () => {
    expect(
      toImportRows([
        [...header, 'Active'],
        ['Oil', 'OIL', 'Other', '20', '#FORMULA!'],
      ])
    ).toMatchObject({
      rows: [
        {
          cellErrors: [
            'Active has a formula without a saved result. Save the file in Excel, or replace the formula with its value, and try again.',
          ],
        },
      ],
    });
  });

  it('should keep spreadsheet errors on their own rows, except in columns it ignores', () => {
    const result = toImportRows([
      [...header, 'Active', 'Margin'],
      ['Oil', 'OIL', 'Other', '#DIV/0!', '#N/A', ''],
      ['Steam', 'STM', 'Other', '20', '', '#REF!'],
    ]);

    expect(result).toMatchObject({
      success: true,
      rows: [
        {
          rowNumber: 2,
          cellErrors: ['Price shows #DIV/0! in the file.', 'Active shows #N/A in the file.'],
        },
        { rowNumber: 3, cellErrors: [] },
      ],
    });
  });
});
