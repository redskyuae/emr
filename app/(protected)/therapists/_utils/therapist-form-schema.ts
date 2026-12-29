import { z } from 'zod';

import { getPhoneError } from '@/lib/phone-numbers';

export function getTodayDateInputValue() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');

  return `${today.getFullYear()}-${month}-${day}`;
}

export const therapistFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required'),
    email: z.string().trim().email('Email must be valid'),
    password: z.string().max(128).optional(),
    phone: z.string().trim().optional(),
    // The phone as saved, so an unchanged one that predates the rules still saves.
    savedPhone: z.string().optional(),
    staffCode: z.string().trim().max(20).optional(),
    designation: z.string().trim().max(100).optional(),
    gender: z.enum(['Male', 'Female', 'Other', 'Prefer not to say']).optional(),
    dateOfBirth: z
      .string()
      .optional()
      .refine(
        (value) => !value || value <= getTodayDateInputValue(),
        'Date of birth cannot be in the future.'
      ),
    qualifications: z.string().trim().optional(),
    registrationNumber: z.string().trim().max(100).optional(),
    therapistSkillIds: z.array(z.number().int().positive()),
  })
  .superRefine((data, ctx) => {
    const message = getPhoneError(data.phone ?? '', data.savedPhone);

    if (message) {
      ctx.addIssue({ code: 'custom', message, path: ['phone'] });
    }
  });

export type TherapistFormValues = z.infer<typeof therapistFormSchema>;
