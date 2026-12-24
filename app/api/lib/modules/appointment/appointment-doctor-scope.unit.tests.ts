import { beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorRepository } from '../doctor/repository/doctor-repository';
import { tenantRepository } from '../tenant/repository/tenant-repository';
import { userRoleRepository } from '../user-role/repository/user-role-repository';
import {
  isAppointmentInDoctorScope,
  resolveAppointmentDoctorScope,
} from './appointment-doctor-scope';
import { appointmentRepository } from './repository/appointment-repository';

vi.mock('../doctor/repository/doctor-repository', () => ({
  doctorRepository: { findByUserId: vi.fn() },
}));
vi.mock('../tenant/repository/tenant-repository', () => ({
  tenantRepository: { findTenantMembership: vi.fn() },
}));
vi.mock('../user-role/repository/user-role-repository', () => ({
  userRoleRepository: { getAssignedRolesByUser: vi.fn() },
}));
vi.mock('./repository/appointment-repository', () => ({
  appointmentRepository: { hasVisitWithDoctor: vi.fn() },
}));

const doctors = vi.mocked(doctorRepository);
const userRoles = vi.mocked(userRoleRepository);
const appointments = vi.mocked(appointmentRepository);
const ownAppointment = { id: 5, doctor: { id: 11, name: 'Dr Kumar' } };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(tenantRepository.findTenantMembership).mockResolvedValue({ role: 'member' } as never);
});

describe('resolveAppointmentDoctorScope', () => {
  it('should not restrict a user without the Doctor Role', async () => {
    userRoles.getAssignedRolesByUser.mockResolvedValue([{ code: 'RECEPTIONIST' }] as never);

    expect(await resolveAppointmentDoctorScope('user-1', 'tenant-1')).toEqual({
      restricted: false,
    });
    expect(doctors.findByUserId).not.toHaveBeenCalled();
  });

  it('should restrict a user with the Doctor Role to the Doctor linked to them', async () => {
    userRoles.getAssignedRolesByUser.mockResolvedValue([{ code: 'DOCTOR' }] as never);
    doctors.findByUserId.mockResolvedValue({ id: 11 } as never);

    expect(await resolveAppointmentDoctorScope('user-1', 'tenant-1')).toEqual({
      restricted: true,
      doctorId: 11,
    });
    expect(doctors.findByUserId).toHaveBeenCalledWith('tenant-1', 'user-1');
  });

  it.each([
    ['the Tenant Owner', 'owner', ['DOCTOR']],
    ['a user with the Tenant Admin Role', 'member', ['DOCTOR', 'TENANT_ADMIN']],
  ])('should not restrict %s who is also a Doctor', async (_who, role, codes) => {
    vi.mocked(tenantRepository.findTenantMembership).mockResolvedValue({ role } as never);
    userRoles.getAssignedRolesByUser.mockResolvedValue(codes.map((code) => ({ code })) as never);

    expect(await resolveAppointmentDoctorScope('user-1', 'tenant-1')).toEqual({
      restricted: false,
    });
    expect(doctors.findByUserId).not.toHaveBeenCalled();
  });

  it('should leave a user with the Doctor Role and no linked Doctor without Appointments', async () => {
    userRoles.getAssignedRolesByUser.mockResolvedValue([{ code: 'DOCTOR' }] as never);
    doctors.findByUserId.mockResolvedValue(undefined);

    expect(await resolveAppointmentDoctorScope('user-1', 'tenant-1')).toEqual({
      restricted: true,
      doctorId: null,
    });
  });
});

describe('isAppointmentInDoctorScope', () => {
  it('should allow every Appointment when the user is not restricted', async () => {
    expect(
      await isAppointmentInDoctorScope(ownAppointment, 'tenant-1', { restricted: false })
    ).toBe(true);
  });

  it('should allow the Doctor their own Appointment without looking for a Visit', async () => {
    const scope = { restricted: true as const, doctorId: 11 };

    expect(await isAppointmentInDoctorScope(ownAppointment, 'tenant-1', scope)).toBe(true);
    expect(appointments.hasVisitWithDoctor).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "should decide another Doctor's Appointment by whose its Visit is (%s)",
    async (hasVisit) => {
      appointments.hasVisitWithDoctor.mockResolvedValue(hasVisit);
      const scope = { restricted: true as const, doctorId: 12 };

      expect(await isAppointmentInDoctorScope(ownAppointment, 'tenant-1', scope)).toBe(hasVisit);
      expect(appointments.hasVisitWithDoctor).toHaveBeenCalledWith(5, 12, 'tenant-1');
    }
  );

  it('should refuse everything when no Doctor is linked', async () => {
    const scope = { restricted: true as const, doctorId: null };

    expect(await isAppointmentInDoctorScope({ id: 5, doctor: null }, 'tenant-1', scope)).toBe(
      false
    );
  });
});
