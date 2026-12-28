import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateUpdateAppointment } from '../validator/update-appointment-validator';
import { updateAppointmentCommand } from './update-appointment-command';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { updateAppointment: vi.fn() },
}));
vi.mock('../validator/update-appointment-validator', () => ({
  APPOINTMENT_NOT_EDITABLE_ERROR: 'not editable',
  validateUpdateAppointment: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateUpdateAppointment);
const editor = { userId: 'user-1', canReassignTherapist: true };
const data = { id: 10, roomId: 7, tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };

const run = () => updateAppointmentCommand('10', { roomId: 7 }, editor, 'tenant-1');

describe('updateAppointmentCommand', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    validate.mockResolvedValue({ success: true, data });
  });

  it('should return a validation failure without writing', async () => {
    const failure = { success: false as const, errors: ['no'], status: StatusCodes.CONFLICT };
    validate.mockResolvedValue(failure);

    expect(await run()).toEqual(failure);
    expect(validate).toHaveBeenCalledWith('10', { roomId: 7 }, editor, 'tenant-1');
    expect(repo.updateAppointment).not.toHaveBeenCalled();
  });

  it('should return the updated Appointment', async () => {
    const updated = { id: 10 } as never;
    repo.updateAppointment.mockResolvedValue({ success: true, data: updated });

    expect(await run()).toEqual({ success: true, data: updated });
    expect(repo.updateAppointment).toHaveBeenCalledWith(data);
  });

  it.each([
    ['not-found', StatusCodes.NOT_FOUND, 'Appointment 10 was not found.'],
    ['ineligible', StatusCodes.CONFLICT, 'not editable'],
    [
      'room-unavailable',
      StatusCodes.CONFLICT,
      'The selected Room is already booked for this time.',
    ],
    [
      'therapist-unavailable',
      StatusCodes.CONFLICT,
      'The selected Therapist is already booked for this time.',
    ],
    [
      'therapist-unskilled',
      StatusCodes.CONFLICT,
      'The selected Therapist does not have the required Therapist Skill.',
    ],
    [
      'therapist-past',
      StatusCodes.CONFLICT,
      'The Therapist of a past Appointment cannot be changed.',
    ],
    [
      'invalid-reference',
      StatusCodes.CONFLICT,
      'The selected Doctor, Room or Therapist is no longer available.',
    ],
  ] as const)('should map the %s outcome to an error', async (outcome, status, error) => {
    repo.updateAppointment.mockResolvedValue({ success: false, outcome });

    expect(await run()).toEqual({ success: false, status, errors: [error] });
  });
});
