import { describe, expect, it } from 'vitest';

import {
  mapEmail,
  mapEmiratesId,
  mapGender,
  mapMaritalStatus,
  mapPhone,
  mapTitle,
  referenceKeys,
} from './source-patient-mapping';

describe('source Patient mapping', () => {
  it.each([
    ['Mr', 'mr'],
    ['MRS.', 'mrs'],
    ['Master', 'master'],
    ['Baby', 'baby'],
    ['Sheikh', null],
    [null, null],
  ])('should map the title %s to %s', (title, expected) => {
    expect(mapTitle(title)).toBe(expected);
  });

  it.each([
    ['M', 'male'],
    ['f', 'female'],
    ['O', 'other'],
    ['U', 'unknown'],
    ['X', 'unknown'],
    [null, 'unknown'],
  ])('should map the gender code %s to %s', (code, expected) => {
    expect(mapGender(code)).toBe(expected);
  });

  it.each([
    ['S', 'single'],
    ['M', 'married'],
    ['D', 'divorced'],
    ['W', 'widowed'],
    ['A', 'other'],
    ['P', 'other'],
    ['NA', null],
    ['U', null],
    ['Z', null],
    [null, null],
  ])('should map the marital status code %s to %s', (code, expected) => {
    expect(mapMaritalStatus(code)).toBe(expected);
  });

  it('should keep a real Emirates ID as digits only', () => {
    expect(mapEmiratesId('784-1988-1234567-1')).toBe('784198812345671');
  });

  it.each([
    ['111-1111-1111111-1', '111111111111111'],
    ['000-0000-0000000-0', '000000000000000'],
    ['784-1988-12345', '784198812345'],
  ])('should keep the Emirates ID %s as the Source System holds it', (value, expected) => {
    expect(mapEmiratesId(value)).toBe(expected);
  });

  it.each(['', '  ', 'N/A', '7841988123456712', null])(
    'should leave out the Emirates ID %s',
    (value) => {
      expect(mapEmiratesId(value)).toBeNull();
    }
  );

  it('should keep a well-formed email and drop anything else', () => {
    expect(mapEmail('asha@example.com')).toBe('asha@example.com');
    expect(mapEmail('asha at example')).toBeNull();
    expect(mapEmail(null)).toBeNull();
  });

  it('should compact the mobile and cut it to 20 characters', () => {
    expect(mapPhone(' 050 123 4567 ')).toBe('0501234567');
    expect(mapPhone('1'.repeat(25))).toBe('1'.repeat(20));
    expect(mapPhone('   ')).toBeNull();
  });

  it('should look a value up by itself and then by its EMR spelling', () => {
    expect(referenceKeys('religion', 'Muslim')).toEqual(['muslim', 'islam']);
    expect(referenceKeys('nationality', 'Philippine')).toEqual(['philippine', 'filipino']);
    expect(referenceKeys('country', 'United States of America')).toEqual([
      'united states of america',
      'united states',
    ]);
    expect(referenceKeys('nationality', 'Indian')).toEqual(['indian']);
  });

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'should look %s up as an ordinary value, not an alias',
    (value) => {
      expect(referenceKeys('nationality', value)).toEqual([value.toLowerCase()]);
    }
  );

  it.each(['Unknown', 'Other', ' ', null])('should not look up the value %s', (value) => {
    expect(referenceKeys('language', value)).toEqual([]);
  });
});
