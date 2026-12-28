import { describe, expect, it } from 'vitest';

import {
  cancelAppointmentSchema,
  createAppointmentSchema,
  listAppointmentsSchema,
  procedureResourceAvailabilitySchema,
  rescheduleAppointmentSchema,
  therapistDayScheduleSchema,
  setAppointmentTreatmentSchema,
  updateAppointmentSchema,
} from './appointment-schema';

const validPayload = {
  bookingPath: 'CONSULTATION',
  doctorId: 1,
  appointmentModeId: 2,
  appointmentTypeId: 3,
  appointmentReasonId: 4,
  patientId: 5,
  slotDate: '31-12-2099',
  doctorRotaId: 6,
  slotTimes: ['09:00', '09:15'],
  remarks: 'Follow-up',
};

const validProcedurePayload = {
  bookingPath: 'PROCEDURE',
  patientId: 5,
  slotDate: '31-12-2099',
  startTime: '10:00',
  endTime: '11:15',
  roomId: 7,
  therapistId: 8,
  patientTreatmentPlanId: 400,
  patientTreatmentPlanSessionId: 401,
};

const validCatalogueProcedurePayload = {
  bookingPath: 'PROCEDURE',
  patientId: 5,
  slotDate: '31-12-2099',
  startTime: '10:00',
  endTime: '11:15',
  roomId: 7,
  therapistId: 8,
  treatmentId: 400,
  totalSessions: 6,
};

const errorsOf = (payload: unknown) =>
  createAppointmentSchema.safeParse(payload).error?.issues.map((issue) => issue.message) ?? [];

describe('Appointment schema', () => {
  it('should require and normalize an Appointment Cancelled Reason ID', () => {
    expect(cancelAppointmentSchema.parse({ appointmentCancelledReasonId: '7' })).toEqual({
      appointmentCancelledReasonId: 7,
    });
    expect(
      cancelAppointmentSchema.safeParse({ appointmentCancelledReasonId: 0 }).error?.issues[0]
        ?.message
    ).toBe('Appointment cancelled reason ID must be positive');
    expect(cancelAppointmentSchema.safeParse({}).success).toBe(false);
    expect(
      cancelAppointmentSchema.safeParse({ appointmentCancelledReasonId: 7, note: 'extra' }).success
    ).toBe(false);
  });

  it('should normalize a Consultation reschedule request', () => {
    expect(
      rescheduleAppointmentSchema.parse({
        bookingPath: 'CONSULTATION',
        rescheduleReason: 'Patient requested a later time',
        doctorId: 7,
        slotDate: '31-12-2099',
        doctorRotaId: 8,
        slotTimes: ['10:00', '10:15'],
      })
    ).toEqual({
      bookingPath: 'CONSULTATION',
      rescheduleReason: 'Patient requested a later time',
      doctorId: 7,
      slotDate: '2099-12-31',
      doctorRotaId: 8,
      slotTimes: ['10:00', '10:15'],
    });
  });

  it('should normalize a Procedure reschedule request without accepting resource changes', () => {
    expect(
      rescheduleAppointmentSchema.parse({
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Therapist is unavailable',
        slotDate: '31-12-2099',
        startTime: '11:00',
        endTime: '12:15',
      })
    ).toEqual({
      bookingPath: 'PROCEDURE',
      rescheduleReason: 'Therapist is unavailable',
      slotDate: '2099-12-31',
      startTime: '11:00',
      endTime: '12:15',
    });

    expect(
      rescheduleAppointmentSchema.safeParse({
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Therapist is unavailable',
        doctorId: 7,
        slotDate: '31-12-2099',
        startTime: '11:00',
        endTime: '12:15',
      }).success
    ).toBe(false);

    expect(
      rescheduleAppointmentSchema.safeParse({
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Therapist is unavailable',
        therapistId: null,
        slotDate: '31-12-2099',
        startTime: '11:00',
        endTime: '12:15',
      }).success
    ).toBe(false);
  });

  it('should reject invalid Procedure reschedule windows and duplicate Consultation slots', () => {
    expect(
      rescheduleAppointmentSchema
        .safeParse({
          bookingPath: 'PROCEDURE',
          rescheduleReason: 'Therapist is unavailable',
          slotDate: '31-12-2099',
          startTime: '12:00',
          endTime: '11:00',
        })
        .error?.issues.map((issue) => issue.message)
    ).toContain('End time must be after start time');
    expect(
      rescheduleAppointmentSchema
        .safeParse({
          bookingPath: 'CONSULTATION',
          rescheduleReason: 'Doctor requested a schedule change',
          doctorId: 7,
          slotDate: '31-12-2099',
          doctorRotaId: 8,
          slotTimes: ['10:00', '10:00'],
        })
        .error?.issues.map((issue) => issue.message)
    ).toContain('Slot times must be unique');
  });

  it('should require and trim a Rescheduling reason', () => {
    expect(
      rescheduleAppointmentSchema.parse({
        bookingPath: 'PROCEDURE',
        rescheduleReason: '  Patient requested a later time  ',
        slotDate: '31-12-2099',
        startTime: '11:00',
        endTime: '12:15',
      }).rescheduleReason
    ).toBe('Patient requested a later time');
    expect(
      rescheduleAppointmentSchema
        .safeParse({
          bookingPath: 'PROCEDURE',
          slotDate: '31-12-2099',
          startTime: '11:00',
          endTime: '12:15',
        })
        .error?.issues.map((issue) => issue.message)
    ).toContain('Rescheduling reason is required');
  });

  it('should normalize DD-MM-YYYY slot date to ISO date and preserve HH:mm slot times', () => {
    expect(createAppointmentSchema.parse(validPayload)).toMatchObject({
      slotDate: '2099-12-31',
      slotTimes: ['09:00', '09:15'],
    });
  });

  it('should require exactly one of patientId or provisionalPatient', () => {
    expect(errorsOf({ ...validPayload, patientId: undefined })).toContain(
      'Exactly one of patientId or provisionalPatient is required'
    );
    expect(
      errorsOf({
        ...validPayload,
        provisionalPatient: { firstName: 'Asha', lastName: 'Rao', phone: '+971501234567' },
      })
    ).toContain('Exactly one of patientId or provisionalPatient is required');
  });

  it('should accept provisional patient minimum details when patientId is absent', () => {
    expect(
      createAppointmentSchema.parse({
        ...validPayload,
        patientId: undefined,
        provisionalPatient: { firstName: ' Asha ', lastName: ' Rao ', phone: ' 0501234567 ' },
      })
    ).toMatchObject({
      provisionalPatient: { firstName: 'Asha', lastName: 'Rao', phone: '+971501234567' },
    });
  });

  it('should save a booked phone in the same +<code><number> format as Patient Registration', () => {
    for (const phone of ['0501234567', '+971501234567', '00971501234567']) {
      expect(
        createAppointmentSchema.parse({
          ...validPayload,
          patientId: undefined,
          provisionalPatient: { firstName: 'Asha', lastName: 'Rao', phone },
        })
      ).toMatchObject({ provisionalPatient: { phone: '+971501234567' } });
    }
  });

  it('should reject a booked phone that breaks its country rule', () => {
    const book = (phone: string) =>
      errorsOf({
        ...validPayload,
        patientId: undefined,
        provisionalPatient: { firstName: 'Asha', lastName: 'Rao', phone },
      });

    expect(book('0571234567')).toContain(
      'Patient phone must be a 9-digit UAE mobile number starting with 5, or an 8-digit landline number'
    );
    expect(book('+91987654321')).toContain('Patient phone must be 10 digits for India (+91)');
  });

  it('should reject a provisional Patient Emirates ID that does not begin with 784', () => {
    expect(
      errorsOf({
        ...validPayload,
        patientId: undefined,
        provisionalPatient: {
          firstName: 'Asha',
          lastName: 'Rao',
          phone: '0501234567',
          emiratesId: '123456789012345',
        },
      })
    ).toContain('Patient Emirates ID must be 15 digits beginning with 784');
  });

  it('should accept provisional patient demographic fields documented by the OpenAPI contract', () => {
    expect(
      createAppointmentSchema.parse({
        ...validPayload,
        patientId: undefined,
        provisionalPatient: {
          race: 'asian',
          firstName: 'Asha',
          lastName: 'Rao',
          ethnicGroup: 'south-asian',
          phone: '0501234567',
          emergencyContactGender: 'female',
        },
      })
    ).toMatchObject({
      provisionalPatient: {
        race: 'asian',
        ethnicGroup: 'south-asian',
        emergencyContactGender: 'female',
      },
    });
  });

  it('should reject non-DD-MM-YYYY slot date and non-HH:mm slot time', () => {
    expect(errorsOf({ ...validPayload, slotDate: '2099-12-31' })).toContain(
      'Slot date must be in DD-MM-YYYY format'
    );
    expect(errorsOf({ ...validPayload, slotTimes: ['9:00'] })).toContain(
      'Slot time must be in HH:mm format'
    );
  });

  it('should reject duplicate slot times and unknown fields', () => {
    expect(errorsOf({ ...validPayload, slotTimes: ['09:00', '09:00'] })).toContain(
      'Slot times must be unique'
    );
    expect(errorsOf({ ...validPayload, facilityId: 1 })).toContain(
      'Unrecognized key: "facilityId"'
    );
  });

  it('should trim empty remarks to undefined and cap long remarks', () => {
    expect(
      createAppointmentSchema.parse({ ...validPayload, remarks: '   ' }).remarks
    ).toBeUndefined();
    expect(errorsOf({ ...validPayload, remarks: 'a'.repeat(1001) })).toContain(
      'Remarks must be at most 1000 characters'
    );
  });

  it('should require exactly one complete Procedure selection', () => {
    const withoutSelection = {
      bookingPath: validProcedurePayload.bookingPath,
      patientId: validProcedurePayload.patientId,
      slotDate: validProcedurePayload.slotDate,
      startTime: validProcedurePayload.startTime,
      endTime: validProcedurePayload.endTime,
      roomId: validProcedurePayload.roomId,
      therapistId: validProcedurePayload.therapistId,
    };

    expect(createAppointmentSchema.safeParse(withoutSelection).success).toBe(false);
    expect(
      createAppointmentSchema.safeParse({
        ...validProcedurePayload,
        treatmentId: 500,
      }).success
    ).toBe(false);
    expect(
      createAppointmentSchema.safeParse({
        ...withoutSelection,
        patientTreatmentPlanId: 400,
      }).success
    ).toBe(false);
    expect(
      createAppointmentSchema.safeParse({
        ...withoutSelection,
        patientTreatmentPlanSessionId: 401,
      }).success
    ).toBe(false);
  });

  it('should accept existing Plan and catalogue Procedure selections', () => {
    expect(createAppointmentSchema.parse(validProcedurePayload)).toEqual({
      ...validProcedurePayload,
      slotDate: '2099-12-31',
    });
    expect(createAppointmentSchema.parse(validCatalogueProcedurePayload)).toEqual({
      ...validCatalogueProcedurePayload,
      slotDate: '2099-12-31',
    });
  });

  it('should accept an optional Doctor assignment for a Procedure', () => {
    expect(createAppointmentSchema.parse({ ...validProcedurePayload, doctorId: 7 })).toMatchObject({
      bookingPath: 'PROCEDURE',
      doctorId: 7,
    });
  });

  it('should require a Therapist assignment for a Procedure', () => {
    const { therapistId: _therapistId, ...withoutTherapist } = validProcedurePayload;

    expect(errorsOf(withoutTherapist)).toContain('Therapist ID is required');
  });

  it('should normalize a required Therapist assignment for a Procedure', () => {
    expect(
      createAppointmentSchema.parse({ ...validProcedurePayload, therapistId: '8' })
    ).toMatchObject({
      bookingPath: 'PROCEDURE',
      therapistId: 8,
    });
  });

  it('should reject invalid Procedure time windows', () => {
    expect(errorsOf({ ...validProcedurePayload, startTime: '10' })).toContain(
      'Start time must be in HH:mm format'
    );
    expect(errorsOf({ ...validProcedurePayload, endTime: '10:00' })).toContain(
      'End time must be after start time'
    );
  });

  it('should reject Consultation-only fields on a Procedure', () => {
    expect(errorsOf({ ...validProcedurePayload, doctorRotaId: 6 })).toContain(
      'Unrecognized key: "doctorRotaId"'
    );
  });

  it('should accept a new Provisional Patient with a catalogue Treatment', () => {
    const provisionalPatient = { firstName: 'Asha', lastName: 'Rao', phone: '+971501234567' };
    expect(
      createAppointmentSchema.parse({
        ...validCatalogueProcedurePayload,
        patientId: undefined,
        provisionalPatient,
      })
    ).toMatchObject({ bookingPath: 'PROCEDURE', treatmentId: 400, provisionalPatient });
  });

  it('should reject a Provisional Patient with an existing Plan and server-owned snapshot fields on a Procedure', () => {
    const withoutPatient = {
      bookingPath: validProcedurePayload.bookingPath,
      slotDate: validProcedurePayload.slotDate,
      startTime: validProcedurePayload.startTime,
      endTime: validProcedurePayload.endTime,
      roomId: validProcedurePayload.roomId,
      therapistId: validProcedurePayload.therapistId,
      patientTreatmentPlanId: validProcedurePayload.patientTreatmentPlanId,
      patientTreatmentPlanSessionId: validProcedurePayload.patientTreatmentPlanSessionId,
    };

    expect(
      errorsOf({
        ...withoutPatient,
        provisionalPatient: { firstName: 'Asha', lastName: 'Rao', phone: '+971501234567' },
      })
    ).toContain('An existing Patient is required for a Patient Treatment Plan Session');
    expect(
      createAppointmentSchema.safeParse({
        ...validProcedurePayload,
        treatmentSessionId: 99,
      }).success
    ).toBe(false);
    expect(
      createAppointmentSchema.safeParse({
        ...validCatalogueProcedurePayload,
        treatmentName: 'Caller supplied snapshot',
      }).success
    ).toBe(false);
  });

  describe('listAppointmentsSchema', () => {
    it('should normalize DD-MM-YYYY slot date filters to ISO dates', () => {
      expect(
        listAppointmentsSchema.parse({ slotDate: '16-07-2026', fromDate: '17-07-2026' })
      ).toMatchObject({ slotDate: '2026-07-16', fromDate: '2026-07-17' });
    });

    it('should reject invalid date and id filters', () => {
      const result = listAppointmentsSchema.safeParse({
        slotDate: '2026-07-16',
        fromDate: '2026-07-17',
        doctorId: '0',
        therapistId: '0',
      });

      expect(result.error?.issues.map((issue) => issue.message)).toEqual([
        'Slot date must be in DD-MM-YYYY format',
        'From date must be in DD-MM-YYYY format',
        'Doctor ID must be positive',
        'Therapist ID must be positive',
      ]);
    });

    it('should coerce a valid Therapist filter', () => {
      expect(listAppointmentsSchema.parse({ therapistId: '8' })).toEqual({ therapistId: 8 });
    });

    it('should accept Appointment status category filters and reject unknown categories', () => {
      expect(
        listAppointmentsSchema.parse({ statusCategories: ['SCHEDULED', 'CHECKED_IN'] })
      ).toEqual({ statusCategories: ['SCHEDULED', 'CHECKED_IN'] });
      expect(listAppointmentsSchema.safeParse({ statusCategories: ['UNKNOWN'] }).success).toBe(
        false
      );
    });

    it('should trim query and coerce paging filters', () => {
      expect(listAppointmentsSchema.parse({ query: ' APT-1001 ', page: '2', limit: '5' })).toEqual({
        query: 'APT-1001',
        page: 2,
        limit: 5,
      });
    });

    it('should allow an empty filter set', () => {
      expect(listAppointmentsSchema.parse({})).toEqual({});
    });
  });

  describe('procedureResourceAvailabilitySchema', () => {
    it('should normalize a valid Procedure resource window', () => {
      expect(
        procedureResourceAvailabilitySchema.parse({
          slotDate: '31-12-2099',
          startTime: '10:00',
          endTime: '11:00',
        })
      ).toEqual({ slotDate: '2099-12-31', startTime: '10:00', endTime: '11:00' });
    });

    it('should reject an invalid Procedure resource date', () => {
      expect(
        procedureResourceAvailabilitySchema
          .safeParse({ slotDate: '2099-12-31', startTime: '11:00', endTime: '10:00' })
          .error?.issues.map((issue) => issue.message)
      ).toEqual(['Slot date must be in DD-MM-YYYY format']);
    });

    it('should reject a reversed Procedure resource window', () => {
      expect(
        procedureResourceAvailabilitySchema
          .safeParse({ slotDate: '31-12-2099', startTime: '11:00', endTime: '10:00' })
          .error?.issues.map((issue) => issue.message)
      ).toEqual(['End time must be after start time']);
    });
  });
  describe('therapistDayScheduleSchema', () => {
    it('should require the schedule day', () => {
      expect(
        therapistDayScheduleSchema.safeParse({}).error?.issues.map((issue) => issue.message)
      ).toEqual(['Slot date is required']);
    });

    it('should normalize the day to an ISO date and leave every Therapist when none is picked', () => {
      expect(therapistDayScheduleSchema.parse({ slotDate: ' 16-12-2026 ' })).toEqual({
        slotDate: '2026-12-16',
        therapistIds: undefined,
      });
      expect(
        therapistDayScheduleSchema.parse({ slotDate: '16-12-2026', therapistIds: [] })
      ).toEqual({ slotDate: '2026-12-16', therapistIds: undefined });
    });

    it('should coerce the picked Therapists and drop repeats in the order given', () => {
      expect(
        therapistDayScheduleSchema.parse({ slotDate: '16-12-2026', therapistIds: ['8', '3', '8'] })
      ).toEqual({ slotDate: '2026-12-16', therapistIds: [8, 3] });
    });

    it('should reject an invalid day and Therapist ids', () => {
      expect(
        therapistDayScheduleSchema
          .safeParse({ slotDate: '2026-12-16', therapistIds: ['0', 'abc'] })
          .error?.issues.map((issue) => issue.message)
      ).toEqual([
        'Slot date must be in DD-MM-YYYY format',
        'Therapist ID must be positive',
        'Therapist ID is required',
      ]);
    });

    it('should reject more than 100 Therapists', () => {
      const therapistIds = Array.from({ length: 101 }, (_, index) => index + 1);

      expect(
        therapistDayScheduleSchema
          .safeParse({ slotDate: '16-12-2026', therapistIds })
          .error?.issues.map((issue) => issue.message)
      ).toEqual(['Select at most 100 Therapists']);
      expect(
        therapistDayScheduleSchema.safeParse({
          slotDate: '16-12-2026',
          therapistIds: therapistIds.slice(1),
        }).success
      ).toBe(true);
    });
  });
});

describe('setAppointmentTreatmentSchema', () => {
  it('should accept a Treatment with or without a Session count', () => {
    expect(setAppointmentTreatmentSchema.parse({ treatmentId: '41' })).toEqual({ treatmentId: 41 });
    expect(setAppointmentTreatmentSchema.parse({ treatmentId: 41, totalSessions: 7 })).toEqual({
      treatmentId: 41,
      totalSessions: 7,
    });
  });

  it.each([
    [{ treatmentId: 0 }, 'Treatment ID must be positive'],
    [{ treatmentId: 41, totalSessions: 0 }, 'Total Sessions must be positive'],
    [{ treatmentId: 41, totalSessions: 1.5 }, 'Total Sessions must be an integer'],
    [{}, 'Treatment ID or Notes for Therapist is required'],
    [
      { totalSessions: 3, notesForTherapist: 'Warm oil' },
      'Total Sessions applies only with a Treatment ID',
    ],
    [
      { notesForTherapist: 'a'.repeat(1001) },
      'Notes for Therapist must be at most 1000 characters',
    ],
  ])('should reject %j', (payload, message) => {
    expect(setAppointmentTreatmentSchema.safeParse(payload).error?.issues[0].message).toBe(message);
  });

  it('should accept Notes for Therapist alone, and clear blank ones', () => {
    expect(setAppointmentTreatmentSchema.parse({ notesForTherapist: ' Warm oil ' })).toEqual({
      notesForTherapist: 'Warm oil',
    });
    expect(setAppointmentTreatmentSchema.parse({ notesForTherapist: '  ' })).toEqual({
      notesForTherapist: null,
    });
    expect(
      setAppointmentTreatmentSchema.safeParse({ notesForTherapist: 'a'.repeat(1000) }).success
    ).toBe(true);
  });

  it('should reject unknown fields such as a Doctor', () => {
    expect(setAppointmentTreatmentSchema.safeParse({ treatmentId: 41, doctorId: 3 }).success).toBe(
      false
    );
  });
});

describe('updateAppointmentSchema', () => {
  it('should clear blank Remarks and accept no Doctor', () => {
    expect(updateAppointmentSchema.parse({ remarks: '  ', doctorId: null })).toEqual({
      remarks: null,
      doctorId: null,
    });
    expect(updateAppointmentSchema.parse({ remarks: ' Note ' })).toEqual({ remarks: 'Note' });
  });

  it('should limit Remarks to 1000 characters', () => {
    expect(updateAppointmentSchema.safeParse({ remarks: 'a'.repeat(1000) }).success).toBe(true);
    expect(updateAppointmentSchema.safeParse({ remarks: 'a'.repeat(1001) }).success).toBe(false);
  });

  it.each([
    [{}, 'At least one field is required'],
    [{ roomId: 0 }, 'Room ID must be positive'],
    [{ therapistId: 1.5 }, 'Therapist ID must be an integer'],
  ])('should reject %j', (payload, message) => {
    const result = updateAppointmentSchema.safeParse(payload);

    expect(result.error?.issues.map((issue) => issue.message)).toEqual([message]);
  });

  it.each(['slotDate', 'treatmentId', 'tenantId', 'patientId'])(
    'should not accept %s, which an edit cannot change',
    (field) => {
      expect(updateAppointmentSchema.safeParse({ remarks: 'Note', [field]: 1 }).success).toBe(
        false
      );
    }
  );
});
