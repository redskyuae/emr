import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateSetAppointmentTreatment } from '../validator/set-appointment-treatment-validator';
import { setAppointmentTreatmentCommand } from './set-appointment-treatment-command';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { setAppointmentTreatment: vi.fn() },
}));
vi.mock('../validator/set-appointment-treatment-validator', () => ({
  NOT_OWN_APPOINTMENT_ERROR: 'not own',
  TREATMENT_NOT_CHANGEABLE_ERROR: 'not changeable',
  validateSetAppointmentTreatment: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateSetAppointmentTreatment);
const data = {
  id: 10,
  doctorId: 3,
  treatmentId: 41,
  tenantId: 'tenant-1',
  bookingPath: 'CONSULTATION' as const,
};

const run = () => setAppointmentTreatmentCommand('10', { treatmentId: 41 }, 'user-1', 'tenant-1');

describe('setAppointmentTreatmentCommand', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    validate.mockResolvedValue({ success: true, data });
  });

  it('should return a validation failure without writing', async () => {
    const failure = { success: false as const, errors: ['not own'], status: StatusCodes.FORBIDDEN };
    validate.mockResolvedValue(failure);

    expect(await run()).toEqual(failure);
    expect(validate).toHaveBeenCalledWith('10', { treatmentId: 41 }, 'user-1', 'tenant-1');
    expect(repo.setAppointmentTreatment).not.toHaveBeenCalled();
  });

  it('should return the updated Appointment', async () => {
    const updated = { id: 10 } as never;
    repo.setAppointmentTreatment.mockResolvedValue({ success: true, data: updated });

    expect(await run()).toEqual({ success: true, data: updated });
    expect(repo.setAppointmentTreatment).toHaveBeenCalledWith(data);
  });

  it.each([
    ['not-found', StatusCodes.NOT_FOUND, 'Appointment 10 was not found.'],
    ['not-own', StatusCodes.FORBIDDEN, 'not own'],
    ['ineligible', StatusCodes.CONFLICT, 'not changeable'],
    ['treatment-invalid', StatusCodes.CONFLICT, 'Treatment 41 is Invalid.'],
    [
      'therapist-unskilled',
      StatusCodes.CONFLICT,
      'The assigned Therapist does not have the Therapist Skill this Treatment requires.',
    ],
    [
      'plan-session-unavailable',
      StatusCodes.CONFLICT,
      'Patient Treatment Plan Session is not available.',
    ],
  ] as const)('should map the %s outcome to an error', async (outcome, status, error) => {
    repo.setAppointmentTreatment.mockResolvedValue({ success: false, outcome });

    expect(await run()).toEqual({ success: false, status, errors: [error] });
  });

  it('should let an unexpected error propagate', async () => {
    const error = new Error('database down');
    repo.setAppointmentTreatment.mockRejectedValue(error);

    await expect(run()).rejects.toBe(error);
  });
});
