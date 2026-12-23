import type { ListQueryResult } from '@/app/api/lib/utils/types';
import { isWithinShifts, resolveDoctorDay } from '@/lib/doctor-roster';
import { appointmentRepository } from '../../appointment/repository/appointment-repository';
import { doctorCustomScheduleRepository } from '../../doctor-custom-schedule/repository/doctor-custom-schedule-repository';
import { doctorScheduleRepository } from '../repository/doctor-schedule-repository';
import type { DoctorScheduleAppointment } from '../schemas/doctor-schedule-schema';
import { validateGetDoctorScheduleAppointments } from '../validator/get-doctor-schedule-appointments-validator';

const MAX_SCHEDULES_PER_DOCTOR = 999;

/** Keeps the Appointments booked at a time their Doctor is no longer on. */
async function onlyOutsideHours(appointments: DoctorScheduleAppointment[], tenantId: string) {
  const byDoctor = new Map<number, DoctorScheduleAppointment[]>();

  for (const appointment of appointments) {
    byDoctor.set(appointment.doctorId, [
      ...(byDoctor.get(appointment.doctorId) ?? []),
      appointment,
    ]);
  }

  const outside = await Promise.all(
    [...byDoctor].map(async ([doctorId, booked]) => {
      const range = {
        tenantId,
        doctorId,
        limit: MAX_SCHEDULES_PER_DOCTOR,
        toDate: booked[booked.length - 1].slotDate,
        fromDate: booked[0].slotDate,
      };
      const [{ data: schedules }, { data: customSchedules }] = await Promise.all([
        doctorScheduleRepository.getDoctorSchedules(range),
        doctorCustomScheduleRepository.getDoctorCustomSchedules(range),
      ]);

      return booked.filter(({ slotDate, startTime, endTime }) => {
        const { plan } = resolveDoctorDay({ schedules, customSchedules, doctorId, date: slotDate });
        return !isWithinShifts(plan, startTime, endTime);
      });
    })
  );
  const outsideIds = new Set(outside.flat().map((appointment) => appointment.id));

  return appointments.filter((appointment) => outsideIds.has(appointment.id));
}

/**
 * Consultation Appointments still to be seen. With `outsideHours` only those booked at a time the
 * Doctor is no longer on are returned: the ones staff must reschedule.
 */
export async function getDoctorScheduleAppointmentsQuery(
  params: unknown
): Promise<ListQueryResult<DoctorScheduleAppointment>> {
  const validationResult = await validateGetDoctorScheduleAppointments(params);

  if (!validationResult.success) {
    return validationResult;
  }

  const { now, tenantId, doctorId, toDate, fromDate, outsideHours } = validationResult.data;
  const booked = await appointmentRepository.getOpenConsultations({
    tenantId,
    doctorId,
    toDate,
    fromDate,
  });
  const upcoming = booked.filter(
    ({ slotDate, endTime }) => slotDate > now.date || endTime > now.time
  );
  const data = outsideHours ? await onlyOutsideHours(upcoming, tenantId) : upcoming;

  return { success: true, data, total: data.length };
}
