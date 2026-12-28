// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { SetTreatmentDialog } from './set-treatment-dialog';

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock('@tanstack/react-pacer', () => ({ useDebouncedValue: (value: string) => [value] }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/app/queries/appointments/useSetAppointmentTreatment', () => ({
  useSetAppointmentTreatment: () => ({ isPending: false, mutateAsync: mocks.mutateAsync }),
}));
vi.mock('@/app/queries/treatments/useTreatments', () => ({
  useTreatmentsQuery: () => ({
    isError: false,
    isFetching: false,
    data: {
      data: [
        { id: 40, code: 'ABH', name: 'Abhyanga', sessionStructure: 'SEQUENCED' },
        {
          id: 41,
          code: 'SHI',
          name: 'Shirodhara',
          defaultTotalSessions: 7,
          sessionStructure: 'REPEATABLE',
        },
      ],
    },
  }),
}));

const consultation = {
  id: 42,
  treatment: null,
  bookingNumber: 'APT-1042',
  bookingPath: 'CONSULTATION',
  patient: { id: 7, firstName: 'Meera', lastName: 'Nair', mrn: 'MRN-1007' },
} as Appointment;
const procedure = {
  ...consultation,
  bookingPath: 'PROCEDURE',
  treatment: { id: 40, code: 'ABH', name: 'Abhyanga' },
} as Appointment;

function open(appointment: Appointment) {
  const onClose = vi.fn();
  render(createElement(SetTreatmentDialog, { appointment, onClose }));
  return { onClose, user: userEvent.setup() };
}

async function pickShirodhara(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('combobox', { name: /Treatment/ }));
  await user.click(await screen.findByRole('option', { name: /Shirodhara/ }));
}

beforeEach(() => {
  mocks.mutateAsync.mockReset().mockResolvedValue({});
});

afterEach(cleanup);

describe('SetTreatmentDialog', () => {
  it('should add a Treatment to a Consultation without asking for Sessions', async () => {
    const { user, onClose } = open(consultation);

    expect(screen.getByRole('heading', { name: 'Add Treatment' })).toBeTruthy();
    await pickShirodhara(user);
    expect(screen.queryByLabelText(/Number of Sessions/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      patientId: 7,
      appointmentId: 42,
      request: { treatmentId: 41 },
    });
  });

  it('should change the Treatment of a Procedure with its default Sessions', async () => {
    const { user, onClose } = open(procedure);

    expect(screen.getByRole('heading', { name: 'Change Treatment' })).toBeTruthy();
    expect(screen.getByText('Abhyanga')).toBeTruthy();
    await pickShirodhara(user);
    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      patientId: 7,
      appointmentId: 42,
      request: { treatmentId: 41, totalSessions: 7 },
    });
  });

  it('should save Notes for Therapist with a new Treatment', async () => {
    const { user } = open(consultation);

    await pickShirodhara(user);
    await user.type(screen.getByLabelText('Notes for Therapist'), 'Warm oil only');
    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          request: { treatmentId: 41, notesForTherapist: 'Warm oil only' },
        })
      )
    );
  });

  it('should change or clear only the notes when no new Treatment is chosen', async () => {
    const { user, onClose } = open({ ...procedure, notesForTherapist: 'Warm oil only' });
    const notes = screen.getByLabelText<HTMLTextAreaElement>('Notes for Therapist');

    expect(notes.value).toBe('Warm oil only');
    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));
    expect(await screen.findByText('Choose a new Treatment or change the notes.')).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();

    await user.clear(notes);
    expect(screen.queryByText('Choose a new Treatment or change the notes.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      patientId: 7,
      appointmentId: 42,
      request: { notesForTherapist: null },
    });
  });

  it('should ask for a Treatment before saving', async () => {
    const { user } = open(consultation);

    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));

    expect(await screen.findByText('Treatment is required.')).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('should stay open and say why the Treatment was not saved', async () => {
    mocks.mutateAsync.mockRejectedValue(new Error('Treatment 41 is Invalid.'));
    const { user, onClose } = open(consultation);

    await pickShirodhara(user);
    await user.click(screen.getByRole('button', { name: 'Save Treatment' }));

    expect(await screen.findByText('Could not save the Treatment')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
