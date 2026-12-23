import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';
import type { Paginated } from '@/app/api/lib/utils/types';

export type ListDoctorCustomSchedulesResponse = Paginated<DoctorCustomSchedule>;

export type SaveDoctorCustomScheduleRequest = {
  type: DoctorCustomSchedule['type'];
  toDate: string;
  reason?: string;
  /** Required for HOURS and not allowed otherwise. */
  rotaIds?: number[];
  doctorId: number;
  fromDate: string;
};

export type SaveDoctorCustomScheduleResponse = {
  data: DoctorCustomSchedule;
};
