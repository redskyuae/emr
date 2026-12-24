import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isAppointmentInDoctorScope,
  resolveAppointmentDoctorScope,
} from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import { validateDeleteAppointment } from './delete-appointment-validator';

vi.mock('../appointment-doctor-scope', () => ({
  isAppointmentInDoctorScope: vi.fn(),
  resolveAppointmentDoctorScope: vi.fn(),
}));
vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { getAppointmentById: vi.fn() },
}));

const appointments = vi.mocked(appointmentRepository);

function withStatus(category: string) {
  appointments.getAppointmentById.mockResolvedValue({
    id: 10,
    appointmentStatus: { category },
  } as never);
}

const validate = (id: unknown = '10') => validateDeleteAppointment(id, 'user-1', 'tenant-1');

describe('validateDeleteAppointment', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(resolveAppointmentDoctorScope).mockResolvedValue({ restricted: false });
    vi.mocked(isAppointmentInDoctorScope).mockResolvedValue(true);
  });

  it('should not read anything for an invalid ID', async () => {
    expect(await validate('abc')).toMatchObject({ success: false });
    expect(appointments.getAppointmentById).not.toHaveBeenCalled();
  });

  it('should not find an absent Appointment, nor one outside the scope of a Doctor', async () => {
    const notFound = {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Appointment 10 was not found.'],
    };
    appointments.getAppointmentById.mockResolvedValue(undefined);
    expect(await validate()).toEqual(notFound);

    withStatus('scheduled');
    vi.mocked(isAppointmentInDoctorScope).mockResolvedValue(false);
    expect(await validate()).toEqual(notFound);
  });

  it.each(['scheduled', 'confirmed', 'cancelled', 'no_show'])(
    'should accept a %s Appointment',
    async (category) => {
      withStatus(category);

      expect(await validate()).toEqual({ success: true, data: { id: 10, tenantId: 'tenant-1' } });
    }
  );

  it.each(['checked_in', 'completed'])('should refuse a %s Appointment', async (category) => {
    withStatus(category);

    expect(await validate()).toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Checked In and Completed Appointments cannot be deleted.'],
    });
  });
});
