import { z } from 'zod';

// Mirrors the server's cap on Therapists in one Therapist Day Schedule download.
const MAX_THERAPISTS = 100;

export const therapistDayExportFormSchema = z
  .object({
    scope: z.enum(['all', 'selected']),
    therapistIds: z.array(z.number().int().positive()),
  })
  .superRefine((values, context) => {
    if (values.scope === 'all') return;

    if (values.therapistIds.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['therapistIds'],
        message: 'Select at least one Therapist.',
      });
    } else if (values.therapistIds.length > MAX_THERAPISTS) {
      context.addIssue({
        code: 'custom',
        path: ['therapistIds'],
        message: `Select at most ${MAX_THERAPISTS} Therapists.`,
      });
    }
  })
  // Every Therapist sends no Therapist filter, so the download also keeps the unassigned bookings.
  .transform((values) => ({
    therapistIds: values.scope === 'all' ? undefined : values.therapistIds,
  }));

export type TherapistDayExportFormInput = z.input<typeof therapistDayExportFormSchema>;
export type TherapistDayExportFormValues = z.output<typeof therapistDayExportFormSchema>;
