import { timingSafeEqual } from 'node:crypto';

/** Whether the request carries `Authorization: Bearer <CRON_SECRET>`, compared in constant time. */
export function isCronAuthorized(header: string | null, secret: string) {
  const given = Buffer.from(header ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
