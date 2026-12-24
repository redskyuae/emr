import { hasDoctorRole } from '@/app/lib/auth-route-guards';
import { doctorRepository } from '../doctor/repository/doctor-repository';
import { userRoleRepository } from '../user-role/repository/user-role-repository';
import { appointmentRepository } from './repository/appointment-repository';
import type { Appointment } from './schemas/appointment-schema';

/**
 * Which Appointments a user may read: a user with the Doctor Role only those of the Doctor linked
 * to them (`doctorId` is null, and so there are none, when no Doctor is); anyone else every one.
 */
export type AppointmentDoctorScope =
  { restricted: false } | { restricted: true; doctorId: number | null };

export async function resolveAppointmentDoctorScope(
  userId: string,
  tenantId: string
): Promise<AppointmentDoctorScope> {
  const roles = await userRoleRepository.getAssignedRolesByUser(userId, tenantId);

  if (!hasDoctorRole(roles)) return { restricted: false };

  const doctor = await doctorRepository.findByUserId(tenantId, userId);

  return { restricted: true, doctorId: doctor?.id ?? null };
}

/**
 * Whether one Appointment is in scope. A Doctor also keeps access to an Appointment whose Visit
 * is theirs: a Procedure can be booked with no Doctor, or checked in with another one.
 */
export async function isAppointmentInDoctorScope(
  appointment: Pick<Appointment, 'id' | 'doctor'>,
  tenantId: string,
  scope: AppointmentDoctorScope
): Promise<boolean> {
  if (!scope.restricted) return true;
  if (scope.doctorId === null) return false;
  if (appointment.doctor?.id === scope.doctorId) return true;

  return appointmentRepository.hasVisitWithDoctor(appointment.id, scope.doctorId, tenantId);
}
