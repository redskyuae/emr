import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateDeleteAppointment } from '../validator/delete-appointment-validator';
import { deleteAppointmentCommand } from './delete-appointment-command';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { deleteAppointment: vi.fn() },
}));
vi.mock('../validator/delete-appointment-validator', () => ({
  validateDeleteAppointment: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateDeleteAppointment);

describe('deleteAppointmentCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validate.mockResolvedValue({ success: true, data: { id: 12, tenantId: 'tenant-1' } });
  });

  it('should return a validation failure without deleting', async () => {
    const failure = { success: false as const, errors: ['Appointment abc is Invalid.'] };
    validate.mockResolvedValue(failure);

    await expect(deleteAppointmentCommand('abc', 'tenant-1')).resolves.toEqual(failure);
    expect(repo.deleteAppointment).not.toHaveBeenCalled();
  });

  it('should delete the Appointment in the active Tenant', async () => {
    repo.deleteAppointment.mockResolvedValue({ success: true, data: { id: 12 } });

    await expect(deleteAppointmentCommand('12', 'tenant-1')).resolves.toEqual({
      success: true,
      data: { id: 12 },
    });
    expect(repo.deleteAppointment).toHaveBeenCalledWith(12, 'tenant-1');
  });

  it.each([
    ['not-found', StatusCodes.NOT_FOUND, 'Appointment 12 was not found.'],
    [
      'ineligible',
      StatusCodes.CONFLICT,
      'Only Scheduled or Confirmed Appointments can be deleted.',
    ],
    [
      'has-visit',
      StatusCodes.CONFLICT,
      'An Appointment with a Visit cannot be deleted. Cancel it instead.',
    ],
  ] as const)('should map the %s outcome to a clean error', async (outcome, status, error) => {
    repo.deleteAppointment.mockResolvedValue({ success: false, outcome });

    await expect(deleteAppointmentCommand('12', 'tenant-1')).resolves.toEqual({
      success: false,
      status,
      errors: [error],
    });
  });
});
