// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppointmentDetailSheet } from './appointment-detail-sheet';

const mocks = vi.hoisted(() => ({ appointment: {} as unknown }));

vi.mock('@/app/queries/identity-access/useCurrentUser', () => ({
  useTenantTimeZone: () => 'Asia/Kolkata',
}));
vi.mock('@/app/queries/appointments/useAppointment', () => ({
  useAppointmentQuery: () => ({ isError: false, isLoading: false, data: mocks.appointment }),
}));

function open(notesForTherapist: string | null) {
  mocks.appointment = {
    id: 42,
    slots: [],
    remarks: null,
    doctor: null,
    treatment: null,
    notesForTherapist,
    slotDate: '31-12-2099',
    bookingNumber: 'APT-1042',
    bookingPath: 'PROCEDURE',
    appointmentStatus: { name: 'Checked In', category: 'checked_in' },
    patient: { firstName: 'Meera', lastName: 'Nair', mrn: 'MRN-1007' },
  };
  render(
    createElement(AppointmentDetailSheet, {
      appointmentId: 42,
      showTherapistNotes: false,
      treatmentEditor: { isAdmin: false, doctorId: null },
      onClose: () => {},
    })
  );
}

afterEach(cleanup);

describe('AppointmentDetailSheet', () => {
  it('should show the Notes for Therapist to anyone who can open the Appointment', () => {
    open('Warm oil only');

    expect(screen.getByText('Notes for Therapist')).toBeTruthy();
    expect(screen.getByText('Warm oil only')).toBeTruthy();
  });

  it('should leave them out when there are none', () => {
    open(null);

    expect(screen.queryByText('Notes for Therapist')).toBeNull();
  });
});
