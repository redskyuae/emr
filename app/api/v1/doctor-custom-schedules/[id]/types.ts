import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';
import type { SaveDoctorCustomScheduleRequest } from '../types';

export type GetDoctorCustomScheduleResponse = { data: DoctorCustomSchedule };
export type UpdateDoctorCustomScheduleRequest = SaveDoctorCustomScheduleRequest;
export type UpdateDoctorCustomScheduleResponse = { data: DoctorCustomSchedule };
export type DeleteDoctorCustomScheduleResponse = void;
