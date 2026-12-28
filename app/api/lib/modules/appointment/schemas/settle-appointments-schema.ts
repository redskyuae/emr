import { z } from 'zod';

export const settleAppointmentsSchema = z.object({
  now: z.date({ error: 'The time to settle Appointments at must be a valid date' }),
});

export type SettleAppointmentsInput = z.infer<typeof settleAppointmentsSchema>;
