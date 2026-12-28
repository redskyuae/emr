// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { DeleteAppointmentDialog } from './delete-appointment-dialog';

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/app/queries/appointments/useDeleteAppointment', () => ({
  useDeleteAppointment: () => ({ isPending: false, mutateAsync: mocks.mutateAsync }),
}));

const appointment = {
  id: 42,
  bookingNumber: 'APT-1042',
  slotDate: '24-12-2026',
  appointmentStatus: { category: 'scheduled' },
  patient: { id: 7, firstName: 'Meera', lastName: 'Nair', mrn: 'MRN-1007' },
} as Appointment;

function open(category: Appointment['appointmentStatus']['category'] = 'scheduled') {
  const onClose = vi.fn();
  const appointmentStatus = { ...appointment.appointmentStatus, category };
  render(
    createElement(DeleteAppointmentDialog, {
      onClose,
      appointment: { ...appointment, appointmentStatus },
    })
  );
  return { onClose, user: userEvent.setup() };
}

beforeEach(() => {
  mocks.mutateAsync.mockReset().mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('DeleteAppointmentDialog', () => {
  it('should delete only once confirmed', async () => {
    const { user, onClose } = open();

    expect(screen.getByRole('heading', { name: 'Delete APT-1042?' })).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete Appointment' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.mutateAsync).toHaveBeenCalledWith({ appointmentId: 42, patientId: 7 });
  });

  it('should keep the Appointment when dismissed', async () => {
    const { user, onClose } = open();

    await user.click(screen.getByRole('button', { name: 'Keep Appointment' }));

    expect(onClose).toHaveBeenCalled();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('should suggest cancelling only while the Appointment can be cancelled', () => {
    open();
    expect(screen.getByText(/cancel it instead/)).toBeTruthy();

    cleanup();
    open('cancelled');
    expect(screen.queryByText(/cancel it instead/)).toBeNull();
  });

  it('should stay open and say why it was not deleted', async () => {
    mocks.mutateAsync.mockRejectedValue(
      new Error('An Appointment with a Visit cannot be deleted.')
    );
    const { user, onClose } = open();

    await user.click(screen.getByRole('button', { name: 'Delete Appointment' }));

    expect(await screen.findByText('Could not delete the Appointment')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
