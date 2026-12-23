import type { DoctorScheduleAppointment } from '@/app/api/lib/modules/doctor-schedule/schemas/doctor-schedule-schema';

export type ListDoctorScheduleAppointmentsResponse = {
  data: DoctorScheduleAppointment[];
};
