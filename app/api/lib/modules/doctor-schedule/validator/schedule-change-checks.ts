import type { ValidationResult } from '@/app/api/lib/utils/types';
import { shiftsOverlap } from '@/lib/doctor-roster';
import { tenantLocalDateTime } from '../../appointment/schemas/appointment-slot';
import { doctorRotaRepository } from '../../doctor-rota/repository/doctor-rota-repository';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { tenantRepository } from '../../tenant/repository/tenant-repository';

/** The Tenant's local date and time now. */
export async function getTenantNow(
  tenantId: string
): Promise<ValidationResult<{ date: string; time: string }>> {
  const tenant = await tenantRepository.getTenantById(tenantId);

  return tenant
    ? { success: true, data: tenantLocalDateTime(new Date(), tenant.timeZone) }
    : { success: false, errors: ['Tenant not found'] };
}

/** Errors for a Doctor who cannot be scheduled. */
export async function getDoctorErrors(doctorId: number, tenantId: string): Promise<string[]> {
  const doctor = await doctorRepository.getDoctorById(doctorId, tenantId);

  return doctor?.isActive ? [] : [`Doctor ${doctorId} is Invalid.`];
}

/**
 * Errors for the rotas worked on each day: every rota must be an active one of the Tenant, and two
 * rotas on the same day must not overlap, or the same time would be offered twice.
 */
export async function getDayRotaErrors(
  rotaIdsByDay: number[][],
  tenantId: string
): Promise<string[]> {
  const rotaIds = [...new Set(rotaIdsByDay.flat())];
  const rotas = await doctorRotaRepository.getActiveDoctorRotasByIds(rotaIds, tenantId);

  if (rotas.length !== rotaIds.length) {
    return ['One or more Doctor rotas are invalid.'];
  }

  const hasOverlap = rotaIdsByDay.some((ids) =>
    shiftsOverlap(rotas.filter((rota) => ids.includes(rota.id)))
  );

  return hasOverlap ? ['Doctor rotas on the same day cannot overlap.'] : [];
}
