import { describe, expect, it } from 'vitest';

import { getServerErrorField } from './therapist-server-errors';

describe('getServerErrorField', () => {
  it('should map a duplicate email to the email field', () => {
    expect(getServerErrorField('A Staff member with this email already exists.')).toBe('email');
  });

  it('should map a duplicate staff code to the staff code field', () => {
    expect(getServerErrorField("Staff code 'THR-1' already exists.")).toBe('staffCode');
  });

  it('should map a duplicate registration number to the registration number field', () => {
    expect(getServerErrorField('Therapist registration number REG-1 already exists.')).toBe(
      'registrationNumber'
    );
  });

  it('should ignore field keywords inside the submitted value', () => {
    expect(
      getServerErrorField('Therapist registration number Staff code 123 already exists.')
    ).toBe('registrationNumber');
    expect(getServerErrorField("Staff code 'Therapist registration number' already exists.")).toBe(
      'staffCode'
    );
    expect(getServerErrorField("Staff code 'Email 1' already exists.")).toBe('staffCode');
  });

  it('should map each overlapping duplicate to its own field', () => {
    expect(
      ["Staff code '123' already exists.", 'Therapist registration number 123 already exists.'].map(
        getServerErrorField
      )
    ).toEqual(['staffCode', 'registrationNumber']);
  });

  it('should leave messages without a field prefix unmapped', () => {
    expect(getServerErrorField('One or more Therapist Skills are Invalid.')).toBeUndefined();
    expect(getServerErrorField('Staff user already belongs to a Tenant.')).toBeUndefined();
  });
});
