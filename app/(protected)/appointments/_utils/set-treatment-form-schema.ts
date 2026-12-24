import { z } from 'zod';

export const setTreatmentFormSchema = z.object({
  treatmentId: z.string().min(1, 'Treatment is required.'),
  /** Empty when the Treatment or the Appointment does not take a Session count. */
  totalSessions: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === '' || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 100),
      'Number of Sessions must be between 1 and 100.'
    ),
});

export type SetTreatmentFormValues = z.infer<typeof setTreatmentFormSchema>;
