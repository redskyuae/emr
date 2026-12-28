import { describe, expect, it } from 'vitest';

import { appointmentTypeLabel } from './appointment-type-label';

const type = (code: string) => ({ id: 1, code, name: 'Any' });

describe('appointmentTypeLabel', () => {
  it.each(['NEW', 'new '])('should call the %j type Consultation', (code) => {
    expect(appointmentTypeLabel({ bookingPath: 'CONSULTATION', appointmentType: type(code) })).toBe(
      'Consultation'
    );
  });

  it('should keep the code of any other type', () => {
    expect(
      appointmentTypeLabel({ bookingPath: 'CONSULTATION', appointmentType: type('FUP') })
    ).toBe('FUP');
  });

  it('should fall back to the Booking Path when there is no type', () => {
    expect(appointmentTypeLabel({ bookingPath: 'PROCEDURE', appointmentType: null })).toBe(
      'Procedure'
    );
  });
});
