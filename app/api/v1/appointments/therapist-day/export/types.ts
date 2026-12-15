import type { AppointmentExportFormat } from '@/app/api/lib/modules/appointment/export/appointment-export';

export type DownloadTherapistDayExportRequest = {
  format: AppointmentExportFormat;
  /** The day, `DD-MM-YYYY`. */
  slotDate: string;
  /** The Therapists to include; none means every Therapist and the Appointments with none. */
  therapistIds?: number[];
};

// GET /api/v1/appointments/therapist-day/export responds with a file body, not JSON:
// application/pdf for `format=pdf` and an .xlsx workbook for `format=excel`.
export type DownloadTherapistDayExportResponse = ArrayBuffer;
