import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateUpdateAppointment } from '../validator/update-appointment-validator';
import { updateAppointmentCommand } from './update-appointment-command';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { updateAppointment: vi.fn() },
}));
vi.mock('../validator/update-appointment-validator', () => ({
  validateUpdateAppointment: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateUpdateAppointment);
const validated = {
  id: 12,
  roomId: 4,
  doctorId: null,
  tenantId: 'tenant-1',
  bookingPath: 'PROCEDURE' as const,
};

describe('updateAppointmentCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validate.mockResolvedValue({ success: true, data: validated });
  });

  it('should return a validation failure without writing', async () => {
    const failure = { success: false as const, status: StatusCodes.CONFLICT, errors: ['Invalid'] };
    validate.mockResolvedValue(failure);

    await expect(updateAppointmentCommand('12', {}, 'tenant-1')).resolves.toEqual(failure);
    expect(repo.updateAppointment).not.toHaveBeenCalled();
  });

  it('should write the validated details and return the Appointment', async () => {
    const data = { id: 12, bookingNumber: 'APT-1012' } as never;
    repo.updateAppointment.mockResolvedValue({ success: true, data });

    await expect(updateAppointmentCommand('12', { roomId: 4 }, 'tenant-1')).resolves.toEqual({
      success: true,
      data,
    });
    expect(validate).toHaveBeenCalledWith('12', { roomId: 4 }, 'tenant-1');
    expect(repo.updateAppointment).toHaveBeenCalledWith(validated);
  });

  it.each([
    ['not-found', StatusCodes.NOT_FOUND, 'Appointment 12 was not found.'],
    ['ineligible', StatusCodes.CONFLICT, 'Only Scheduled or Confirmed Appointments can be edited.'],
    [
      'booking-path-mismatch',
      StatusCodes.CONFLICT,
      'Appointment Booking Path cannot be changed when editing.',
    ],
    [
      'room-unavailable',
      StatusCodes.CONFLICT,
      'The selected Room is already booked for this time.',
    ],
  ] as const)('should map the %s outcome to a clean error', async (outcome, status, error) => {
    repo.updateAppointment.mockResolvedValue({ success: false, outcome });

    await expect(updateAppointmentCommand('12', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      status,
      errors: [error],
    });
  });
});
