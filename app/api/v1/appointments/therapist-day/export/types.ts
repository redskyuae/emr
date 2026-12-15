import type { AppointmentExportFormat } from '@/app/api/lib/modules/appointment/export/appointment-export';

export type DownloadTherapistDayExportRequest = {
  format: AppointmentExportFormat;
  /** The day, `DD-MM-YYYY`. */
  slotDate: string;
  /** The Therapists to include; none means every Therapist and the Appointments with none. */
  therapistIds?: number[];
};
