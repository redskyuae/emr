import type { Visit } from '@/app/api/lib/modules/visit/schemas/visit-schema';

/** `null` when the Patient has no Active Visit. */
export type GetActiveVisitResponse = { data: Visit | null };
