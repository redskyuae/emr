// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { EditAppointmentSheet } from './edit-appointment-sheet';

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn(), therapists: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/app/queries/appointments/useUpdateAppointment', () => ({
  useUpdateAppointment: () => ({ isPending: false, mutateAsync: mocks.mutateAsync }),
}));
vi.mock('@/app/queries/appointment-masters/types/useAppointmentTypes', () => ({
  useAppointmentTypesQuery: () => ({ data: { data: [{ id: 1, name: 'New' }] } }),
}));
vi.mock('@/app/queries/appointment-masters/reasons/useAppointmentReasons', () => ({
  useAppointmentReasonsQuery: () => ({
    data: {
      data: [
        { id: 2, name: 'Back pain' },
        { id: 5, name: 'Review' },
      ],
    },
  }),
}));
vi.mock('@/app/queries/doctors/useDoctors', () => ({
  useDoctorsQuery: () => ({ data: { data: [{ id: 3, name: 'Dr Kumar' }] } }),
}));
vi.mock('@/app/queries/rooms/useRooms', () => ({
  useRoomsQuery: () => ({
    data: {
      data: [
        { id: 6, roomNumber: '101' },
        { id: 7, roomNumber: '102' },
        { id: 9, roomNumber: '103' },
      ],
    },
  }),
}));
vi.mock('@/app/queries/therapists/useTherapists', () => ({
  useTherapistsQuery: (...args: unknown[]) => {
    mocks.therapists(...args);
    return { data: { data: [] } };
  },
}));
vi.mock('@/app/queries/appointments/useProcedureResourceAvailability', () => ({
  useProcedureResourceAvailabilityQuery: () => ({ data: { roomIds: [6, 7], therapistIds: [8] } }),
}));

const consultation = {
  id: 42,
  roomId: null,
  remarks: null,
  therapist: null,
  bookingNumber: 'APT-1042',
  bookingPath: 'CONSULTATION',
  doctor: { id: 3, name: 'Dr Kumar' },
  appointmentType: { id: 1, name: 'New' },
  appointmentReason: { id: 2, name: 'Back pain' },
  patient: { id: 7, firstName: 'Meera', lastName: 'Nair', mrn: 'MRN-1007' },
} as Appointment;
const procedure = {
  ...consultation,
  roomId: 6,
  startTime: '10:00',
  endTime: '11:00',
  bookingPath: 'PROCEDURE',
  therapist: { id: 8, name: 'Leela Krishnan' },
  appointmentType: null,
  appointmentReason: null,
} as Appointment;

function open(appointment: Appointment, canReassignTherapist = true) {
  const onClose = vi.fn();
  render(createElement(EditAppointmentSheet, { appointment, canReassignTherapist, onClose }));
  return { onClose, user: userEvent.setup() };
}

const saveButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save Changes' });

beforeEach(() => {
  mocks.therapists.mockClear();
  mocks.mutateAsync.mockReset().mockResolvedValue({});
  // Radix Select needs these, which jsdom lacks.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});

afterEach(cleanup);

describe('EditAppointmentSheet', () => {
  it('should save only what changed on a Consultation', async () => {
    const { user, onClose } = open(consultation);

    expect(saveButton().disabled).toBe(true);
    expect(screen.queryByRole('combobox', { name: 'Room' })).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Appointment Reason' }));
    await user.click(await screen.findByRole('option', { name: 'Review' }));
    await user.type(screen.getByLabelText('Remarks'), 'Bring reports');
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      appointmentId: 42,
      request: { appointmentReasonId: 5, remarks: 'Bring reports' },
    });
  });

  it('should offer only the Rooms that are free at the booked time', async () => {
    const { user } = open(procedure);

    expect(screen.queryByRole('combobox', { name: 'Appointment Type' })).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Room' }));

    const disabled = (name: string) =>
      screen.getByRole('option', { name }).getAttribute('aria-disabled') === 'true';
    expect(disabled('Room 101')).toBe(false);
    expect(disabled('Room 102 · Booked')).toBe(true);
    await user.click(screen.getByRole('option', { name: 'Room 103' }));
    await user.click(saveButton());

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({ appointmentId: 42, request: { roomId: 9 } })
    );
  });

  it('should show the Therapist read-only without the Permission to reassign', () => {
    open(procedure, false);

    const therapist = screen.getByRole<HTMLButtonElement>('combobox', { name: 'Therapist' });
    expect(therapist.disabled).toBe(true);
    expect(therapist.textContent).toContain('Leela Krishnan');
    expect(mocks.therapists).toHaveBeenLastCalledWith(expect.anything(), { enabled: false });
  });

  it('should stay open and say why it was not saved', async () => {
    mocks.mutateAsync.mockRejectedValue(new Error('Conflict'));
    const { user, onClose } = open(consultation);

    await user.type(screen.getByLabelText('Remarks'), 'Note');
    await user.click(saveButton());

    expect(await screen.findByText('Could not save the Appointment')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
