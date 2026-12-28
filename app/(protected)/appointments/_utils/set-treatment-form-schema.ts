import { z } from 'zod';

export const setTreatmentFormSchema = z.object({
  /** Empty keeps the current Treatment; the dialog requires one when there is none. */
  treatmentId: z.string(),
  /** Empty when the Treatment or the Appointment does not take a Session count. */
  totalSessions: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === '' || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 100),
      'Number of Sessions must be between 1 and 100.'
    ),
  notesForTherapist: z
    .string()
    .trim()
    .max(1000, 'Notes for Therapist must be at most 1000 characters.'),
});

export type SetTreatmentFormValues = z.infer<typeof setTreatmentFormSchema>;
