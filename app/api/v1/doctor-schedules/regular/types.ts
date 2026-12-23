import type { DoctorSchedule } from '@/app/api/lib/modules/doctor-schedule/schemas/doctor-schedule-schema';

export type SaveRegularDoctorScheduleRequest = {
  /** The days worked. 0 is the Monday the cycle starts on; a day left out is a Week Off. */
  days: { cycleDay: number; rotaIds: number[] }[];
  doctorId: number;
  cycleWeeks: 1 | 2;
  slotToDate: string;
  slotFromDate: string;
  slotDurationMinutes: number;
};

export type SaveRegularDoctorScheduleResponse = {
  data: DoctorSchedule;
};
