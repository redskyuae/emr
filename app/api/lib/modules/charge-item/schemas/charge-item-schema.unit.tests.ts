import { describe, expect, it } from 'vitest';

import {
  CHARGE_ITEM_CODE_TYPES,
  chargeItemIdSchema,
  chargeItemTenantIdSchema,
  createChargeItemSchema,
  updateChargeItemSchema,
} from './charge-item-schema';

const errorsOf = (result: ReturnType<typeof createChargeItemSchema.safeParse>) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

const validPayload = {
  name: 'General Consultation',
  code: 'CONS',
  category: 'CONSULTATION',
  unitPrice: 500,
};

describe('ChargeItem schema', () => {
  it('should return validation error when name is missing', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, name: undefined }))
    ).toContain('Charge item name is required');
  });

  it('should return validation error when code is missing', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, code: undefined }))
    ).toContain('Charge item code is required');
  });

  it('should return validation error when name is empty after trimming', () => {
    expect(errorsOf(createChargeItemSchema.safeParse({ ...validPayload, name: '   ' }))).toContain(
      'Charge item name cannot be empty'
    );
  });

  it('should return validation error when name exceeds 150 characters', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, name: 'a'.repeat(151) }))
    ).toContain('Charge item name must be at most 150 characters');
  });

  it('should return validation error when code exceeds 20 characters', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, code: 'a'.repeat(21) }))
    ).toContain('Charge item code must be at most 20 characters');
  });

  it('should return validation error when category is not a known value', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, category: 'SURGERY' }))
    ).toContain(
      'Charge item category must be one of CONSULTATION, PROCEDURE, INVESTIGATION, BED, CONSUMABLE, OTHER'
    );
  });

  it('should return validation error when unit price is missing', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, unitPrice: undefined }))
    ).toContain('Charge item unit price is required');
  });

  it('should return validation error when unit price is negative', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, unitPrice: -1 }))
    ).toContain('Charge item unit price must be zero or more');
  });

  it('should reject a blank, whitespace-only, or null unit price as required, not coerce it to zero', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, unitPrice: '' }))
    ).toContain('Charge item unit price is required');
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, unitPrice: '   ' }))
    ).toContain('Charge item unit price is required');
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, unitPrice: null }))
    ).toContain('Charge item unit price is required');
  });

  it('should say when a unit price is not a number', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, unitPrice: 'free' }))
    ).toEqual(['Charge item unit price must be a number']);
  });

  it('should uppercase code and trim name on successful parse', () => {
    expect(
      createChargeItemSchema.parse({
        ...validPayload,
        name: ' General Consultation ',
        code: ' cons ',
      })
    ).toMatchObject({ name: 'General Consultation', code: 'CONS' });
  });

  it('should coerce a numeric string unit price and round to two decimals', () => {
    expect(createChargeItemSchema.parse({ ...validPayload, unitPrice: '199.999' }).unitPrice).toBe(
      200
    );
  });

  it('should default isActive to true when omitted', () => {
    expect(createChargeItemSchema.parse(validPayload).isActive).toBe(true);
  });

  it('should transform blank description to undefined', () => {
    expect(
      createChargeItemSchema.parse({ ...validPayload, description: '   ' }).description
    ).toBeUndefined();
  });

  it('should keep a provided description', () => {
    expect(
      createChargeItemSchema.parse({ ...validPayload, description: ' Standard OPD fee ' })
        .description
    ).toBe('Standard OPD fee');
  });

  it('should export the fixed Charge Item code types', () => {
    expect(CHARGE_ITEM_CODE_TYPES).toEqual(['CPT', 'HCPCS', 'SERVICE', 'LOCAL']);
  });

  it('should default codeType to LOCAL on create', () => {
    expect(createChargeItemSchema.parse(validPayload).codeType).toBe('LOCAL');
  });

  it('should leave codeType undefined on update when omitted', () => {
    expect(updateChargeItemSchema.parse(validPayload).codeType).toBeUndefined();
  });

  it('should reject an unknown codeType', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, codeType: 'ICD' }))
    ).toContain('Charge item code type must be one of CPT, HCPCS, SERVICE, LOCAL');
  });

  it.each(['99213', '0001F', '0042T', '0001U'])('should accept the CPT code %s', (code) => {
    expect(
      createChargeItemSchema.safeParse({ ...validPayload, code, codeType: 'CPT' }).success
    ).toBe(true);
  });

  it.each(['9921', '992133', 'J1100', '9921A', 'CONS'])(
    'should reject %s as a CPT code',
    (code) => {
      expect(
        errorsOf(createChargeItemSchema.safeParse({ ...validPayload, code, codeType: 'CPT' }))
      ).toEqual(['Charge item code must be a valid 5-character CPT code, e.g. 99213.']);
    }
  );

  it('should apply the code format rule on update', () => {
    expect(
      updateChargeItemSchema
        .safeParse({ ...validPayload, code: 'W1100', codeType: 'HCPCS' })
        .error?.issues.map(({ message }) => message)
    ).toEqual(['Charge item code must be a valid HCPCS code, e.g. J1100.']);
  });

  it('should validate the CPT format after uppercasing the code', () => {
    expect(
      createChargeItemSchema.parse({ ...validPayload, code: '0001f', codeType: 'CPT' }).code
    ).toBe('0001F');
  });

  it('should accept an HCPCS code after uppercasing', () => {
    expect(
      createChargeItemSchema.parse({ ...validPayload, code: 'j1100', codeType: 'HCPCS' })
    ).toMatchObject({ code: 'J1100', codeType: 'HCPCS' });
  });

  it.each(['W1100', 'J110', 'J11000', '99213'])('should reject %s as an HCPCS code', (code) => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, code, codeType: 'HCPCS' }))
    ).toEqual(['Charge item code must be a valid HCPCS code, e.g. J1100.']);
  });

  it('should keep the general code rule for SERVICE and LOCAL codes', () => {
    expect(
      createChargeItemSchema.parse({ ...validPayload, code: '17-01', codeType: 'SERVICE' })
    ).toMatchObject({ code: '17-01', codeType: 'SERVICE' });
    expect(
      createChargeItemSchema.parse({ ...validPayload, code: 'cons_new', codeType: 'LOCAL' })
    ).toMatchObject({ code: 'CONS_NEW', codeType: 'LOCAL' });
  });

  it('should accept the same shape for update as for create', () => {
    expect(updateChargeItemSchema.parse({ ...validPayload, code: 'cons' })).toMatchObject({
      code: 'CONS',
    });
  });

  it('should leave isActive undefined on update when omitted, unlike create which defaults it', () => {
    expect(updateChargeItemSchema.parse(validPayload).isActive).toBeUndefined();
    expect(createChargeItemSchema.parse(validPayload).isActive).toBe(true);
  });

  it('should return validation error when description exceeds 500 characters', () => {
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, description: 'a'.repeat(501) }))
    ).toContain('Charge item description must be at most 500 characters');
  });

  it('should accept a coded Visit service with its price and effective date', () => {
    expect(
      createChargeItemSchema.parse({
        ...validPayload,
        name: 'Established Patient – Level 3',
        code: '99213',
        unitPrice: 150,
        effectiveDate: '2026-01-01',
        visitChargeKind: 'ESTABLISHED_CONSULTATION',
      })
    ).toMatchObject({
      code: '99213',
      effectiveDate: '2026-01-01',
      visitChargeKind: 'ESTABLISHED_CONSULTATION',
    });
  });

  it('should reject invalid dates and free follow-up on the wrong service', () => {
    expect(
      createChargeItemSchema.safeParse({ ...validPayload, effectiveDate: '2026-02-30' }).success
    ).toBe(false);
    expect(
      errorsOf(
        createChargeItemSchema.safeParse({
          ...validPayload,
          freeFollowUpEligible: true,
          visitChargeKind: 'NEW_CONSULTATION',
        })
      )
    ).toContain(
      'Only Follow-up or Established Consultation Charge Items can be free follow-up eligible'
    );
    expect(
      createChargeItemSchema.safeParse({
        ...validPayload,
        freeFollowUpEligible: true,
        visitChargeKind: 'ESTABLISHED_CONSULTATION',
      }).success
    ).toBe(true);
    expect(
      errorsOf(
        createChargeItemSchema.safeParse({
          ...validPayload,
          category: 'PROCEDURE',
          visitChargeKind: 'ESTABLISHED_CONSULTATION',
        })
      )
    ).toContain('Consultation Charge Items must have Consultation category');
  });

  it('should validate id is a positive integer and tenant id is non-empty', () => {
    expect(chargeItemIdSchema.safeParse('0').success).toBe(false);
    expect(chargeItemIdSchema.safeParse('abc').success).toBe(false);
    expect(chargeItemIdSchema.parse('7')).toBe(7);
    expect(chargeItemTenantIdSchema.safeParse('   ').success).toBe(false);
    expect(chargeItemTenantIdSchema.parse(' tenant-1 ')).toBe('tenant-1');
  });

  it('should reject unsupported characters in name and code', () => {
    expect(
      errorsOf(
        createChargeItemSchema.safeParse({
          name: 'In*Person',
          code: 'INP',
          category: 'CONSULTATION',
          unitPrice: 500,
        })
      )
    ).toContain('Charge item name contains unsupported characters.');

    expect(
      errorsOf(
        createChargeItemSchema.safeParse({
          name: 'In Person',
          code: 'IN.P',
          category: 'CONSULTATION',
          unitPrice: 500,
        })
      )
    ).toContain('Charge item code must contain only letters, numbers, hyphens, and underscores.');
  });

  it.each(['Abhyanga + Swedana', 'Dr. Follow up', 'Pizhichil [60 min]'])(
    'should accept the name %s, as a Treatment name does',
    (name) => {
      expect(createChargeItemSchema.parse({ ...validPayload, name }).name).toBe(name);
    }
  );

  it('should drop the retired cash and insurance prices', () => {
    const parsed = createChargeItemSchema.parse({
      ...validPayload,
      cashPrice: 90,
      insuranceContractPrice: 80,
    });

    expect(parsed).not.toHaveProperty('cashPrice');
    expect(parsed).not.toHaveProperty('insuranceContractPrice');
  });

  it('should link distinct Treatments to a Procedure only', () => {
    expect(
      createChargeItemSchema.parse({
        ...validPayload,
        category: 'PROCEDURE',
        treatmentIds: [4, 4, 5],
      }).treatmentIds
    ).toEqual([4, 5]);
    expect(
      errorsOf(createChargeItemSchema.safeParse({ ...validPayload, treatmentIds: [4] }))
    ).toContain('Only Procedure Charge Items can price Treatments');
  });

  it('should accept at most 2000 Treatments', () => {
    const withTreatments = (length: number) =>
      createChargeItemSchema.safeParse({
        ...validPayload,
        category: 'PROCEDURE',
        treatmentIds: Array.from({ length }, (_, index) => index + 1),
      });

    expect(withTreatments(2000).success).toBe(true);
    expect(errorsOf(withTreatments(2001))).toEqual([
      'A Charge Item can price at most 2000 Treatments',
    ]);
  });

  it('should leave treatmentIds undefined on update when omitted', () => {
    expect(updateChargeItemSchema.parse(validPayload).treatmentIds).toBeUndefined();
  });
});
