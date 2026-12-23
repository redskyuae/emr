import { z } from 'zod';

export const tenantTimeZoneFormSchema = z.object({
  timeZone: z.string().trim().min(1, 'Choose a time zone'),
});

export type TenantTimeZoneFormValues = z.infer<typeof tenantTimeZoneFormSchema>;
