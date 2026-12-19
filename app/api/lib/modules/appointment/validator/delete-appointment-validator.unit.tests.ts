import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateDeleteAppointment } from './delete-appointment-validator';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { getAppointmentById: vi.fn() },
}));

const repo = vi.mocked(appointmentRepository);

describe('Delete Appointment validator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(['scheduled', 'confirmed'])(
    'should allow deleting a %s Appointment',
    async (category) => {
      repo.getAppointmentById.mockResolvedValue({ appointmentStatus: { category } } as never);

      await expect(validateDeleteAppointment('12', 'tenant-1')).resolves.toEqual({
        success: true,
        data: { id: 12, tenantId: 'tenant-1' },
      });
      expect(repo.getAppointmentById).toHaveBeenCalledWith(12, 'tenant-1');
    }
  );

  it.each(['checked_in', 'completed', 'cancelled', 'no_show'])(
    'should reject deleting a %s Appointment',
    async (category) => {
      repo.getAppointmentById.mockResolvedValue({ appointmentStatus: { category } } as never);

      await expect(validateDeleteAppointment('12', 'tenant-1')).resolves.toEqual({
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ['Only Scheduled or Confirmed Appointments can be deleted.'],
      });
    }
  );

  it('should reject an invalid ID without reading the Appointment', async () => {
    await expect(validateDeleteAppointment('abc', 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Appointment abc is Invalid.'],
    });
    expect(repo.getAppointmentById).not.toHaveBeenCalled();
  });

  it('should reject a missing or cross-Tenant Appointment', async () => {
    repo.getAppointmentById.mockResolvedValue(undefined);

    await expect(validateDeleteAppointment('12', 'tenant-2')).resolves.toEqual({
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Appointment 12 was not found.'],
    });
  });
});
