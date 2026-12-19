// @vitest-environment jsdom

import { createElement, type ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { DeleteAppointmentDialog } from './_modals/delete-appointment-dialog';
import { EditAppointmentSheet } from './_sheets/edit-appointment-sheet';

const consultation = {
  id: 42,
  roomId: null,
  remarks: 'Old note',
  slotDate: '19-10-2099',
  startTime: '10:00',
  endTime: '10:30',
  bookingNumber: 'APT-1042',
  bookingPath: 'CONSULTATION',
  patient: { id: 7, firstName: 'Meera', lastName: 'Nair', mrn: 'MRN-1007' },
  doctor: { id: 11, name: 'Dr Kumar' },
  appointmentMode: { id: 3, name: 'In person' },
  appointmentType: { id: 2, name: 'Consultation' },
  appointmentReason: { id: 4, name: 'Follow-up' },
} as Appointment;
const procedure = {
  ...consultation,
  roomId: 1,
  bookingPath: 'PROCEDURE',
  appointmentMode: null,
  appointmentType: null,
  appointmentReason: null,
} as Appointment;

const lists: Record<string, unknown> = {
  '/api/v1/me': { data: { permissions: ['appointment:reschedule'] } },
  '/api/v1/appointments/modes': { data: [{ id: 5, name: 'Video' }] },
  '/api/v1/appointments/types': { data: [{ id: 2, name: 'Consultation' }] },
  '/api/v1/appointments/reasons': { data: [{ id: 4, name: 'Follow-up' }] },
  '/api/v1/doctors': { data: [{ id: 11, name: 'Dr Kumar' }] },
  '/api/v1/rooms': {
    data: [
      { id: 1, roomNumber: '101', status: 'AVAILABLE' },
      { id: 2, roomNumber: '102', status: 'AVAILABLE' },
      { id: 3, roomNumber: '103', status: 'AVAILABLE' },
    ],
  },
  '/api/v1/appointments/resource-availability': { data: { roomIds: [1, 2], therapistIds: [] } },
};

const writes = vi.fn<(method: string, path: string, body: unknown) => Response>();

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0];
    if (init?.method) {
      return writes(init.method, path, init.body ? JSON.parse(String(init.body)) : undefined);
    }
    return Response.json(lists[path] ?? {}, { status: path in lists ? 200 : 404 });
  });
});

afterEach(() => {
  cleanup();
  writes.mockReset();
  vi.unstubAllGlobals();
});

function open(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(QueryClientProvider, { client }, element));
  return userEvent.setup();
}

describe('Edit Appointment sheet', () => {
  it('should save changed Consultation details and keep the rest', async () => {
    writes.mockReturnValue(Response.json({ data: consultation }));
    const onClose = vi.fn();
    const user = open(createElement(EditAppointmentSheet, { appointment: consultation, onClose }));

    await screen.findByRole('option', { name: 'Video' });
    await user.selectOptions(screen.getByLabelText(/Appointment Mode/), 'Video');
    await user.clear(screen.getByLabelText('Remarks'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes).toHaveBeenCalledExactlyOnceWith('PUT', '/api/v1/appointments/42', {
      bookingPath: 'CONSULTATION',
      appointmentModeId: 5,
      appointmentTypeId: 2,
      appointmentReasonId: 4,
    });
  });

  it('should offer free Rooms and N/A for the Doctor of a Procedure', async () => {
    writes.mockReturnValue(Response.json({ data: procedure }));
    const onClose = vi.fn();
    const user = open(createElement(EditAppointmentSheet, { appointment: procedure, onClose }));

    const booked = await screen.findByRole<HTMLOptionElement>('option', { name: /Room 102/ });
    expect(booked.disabled).toBe(true);
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Room 101' }).disabled).toBe(
      false
    );

    await user.selectOptions(screen.getByLabelText(/Room/), 'Room 103');
    await user.selectOptions(await screen.findByLabelText('Doctor'), 'N/A');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes).toHaveBeenCalledExactlyOnceWith('PUT', '/api/v1/appointments/42', {
      bookingPath: 'PROCEDURE',
      roomId: 3,
      doctorId: null,
      remarks: 'Old note',
    });
  });

  it('should stay open and show why the Appointment was not saved', async () => {
    const error = 'Only Scheduled or Confirmed Appointments can be edited.';
    writes.mockReturnValue(Response.json({ message: error, errors: [error] }, { status: 409 }));
    const onClose = vi.fn();
    const user = open(createElement(EditAppointmentSheet, { appointment: consultation, onClose }));

    await screen.findByRole('option', { name: 'Video' });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(error)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Delete Appointment dialog', () => {
  it('should delete only after confirmation', async () => {
    writes.mockReturnValue(new Response(null, { status: 204 }));
    const onClose = vi.fn();
    const user = open(
      createElement(DeleteAppointmentDialog, { appointment: consultation, onClose })
    );

    expect(screen.getByRole('alertdialog', { name: 'Delete APT-1042?' })).toBeTruthy();
    expect(writes).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete Appointment' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes).toHaveBeenCalledExactlyOnceWith('DELETE', '/api/v1/appointments/42', undefined);
  });

  it('should keep the dialog open when the Appointment has a Visit', async () => {
    const error = 'An Appointment with a Visit cannot be deleted. Cancel it instead.';
    writes.mockReturnValue(Response.json({ message: error, errors: [error] }, { status: 409 }));
    const onClose = vi.fn();
    const user = open(
      createElement(DeleteAppointmentDialog, { appointment: consultation, onClose })
    );

    await user.click(screen.getByRole('button', { name: 'Delete Appointment' }));

    expect(await screen.findByText(error)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
