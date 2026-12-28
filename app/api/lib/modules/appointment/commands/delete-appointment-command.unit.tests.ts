import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateDeleteAppointment } from '../validator/delete-appointment-validator';
import { deleteAppointmentCommand } from './delete-appointment-command';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { deleteAppointment: vi.fn() },
}));
vi.mock('../validator/delete-appointment-validator', () => ({
  APPOINTMENT_NOT_DELETABLE_ERROR: 'not deletable',
  validateDeleteAppointment: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateDeleteAppointment);

const run = () => deleteAppointmentCommand('10', 'user-1', 'tenant-1');

describe('deleteAppointmentCommand', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    validate.mockResolvedValue({ success: true, data: { id: 10, tenantId: 'tenant-1' } });
  });

  it('should return a validation failure without deleting', async () => {
    const failure = { success: false as const, errors: ['no'], status: StatusCodes.CONFLICT };
    validate.mockResolvedValue(failure);

    expect(await run()).toEqual(failure);
    expect(validate).toHaveBeenCalledWith('10', 'user-1', 'tenant-1');
    expect(repo.deleteAppointment).not.toHaveBeenCalled();
  });

  it('should delete the Appointment', async () => {
    repo.deleteAppointment.mockResolvedValue('deleted');

    expect(await run()).toEqual({ success: true, data: { id: 10 } });
    expect(repo.deleteAppointment).toHaveBeenCalledWith(10, 'tenant-1');
  });

  it.each([
    ['not-found', StatusCodes.NOT_FOUND, 'Appointment 10 was not found.'],
    ['ineligible', StatusCodes.CONFLICT, 'not deletable'],
    ['has-visit', StatusCodes.CONFLICT, 'An Appointment with a Visit cannot be deleted.'],
  ] as const)('should map the %s outcome to an error', async (outcome, status, error) => {
    repo.deleteAppointment.mockResolvedValue(outcome);

    expect(await run()).toEqual({ success: false, status, errors: [error] });
  });
});
