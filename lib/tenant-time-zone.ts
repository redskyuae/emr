/**
 * The Tenant Time Zone used when a Tenant has none recorded (see `CONTEXT.md`). A new Tenant gets
 * the time zone chosen at signup instead, and a Tenant Owner can change it on the Tenant Profile.
 */
export const DEFAULT_TENANT_TIME_ZONE = 'Asia/Kolkata';

// Some runtimes still list a zone under its old IANA name (Node lists `Asia/Calcutta`, not
// `Asia/Kolkata`). Both names work; this keeps the current name in what people see and store.
const RENAMED_TIME_ZONES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Europe/Kiev': 'Europe/Kyiv',
  'Africa/Asmera': 'Africa/Asmara',
  'America/Godthab': 'America/Nuuk',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
};

function currentTimeZoneName(timeZone: string) {
  return RENAMED_TIME_ZONES[timeZone] ?? timeZone;
}

/**
 * Every IANA time zone a Tenant may choose, sorted, with `include` added when the runtime does not
 * list it (so a Tenant's stored time zone always shows as selected).
 */
export function tenantTimeZoneOptions(include?: string): string[] {
  const names = new Set(Intl.supportedValuesOf('timeZone').map(currentTimeZoneName));

  names.add('UTC');

  if (include) {
    names.add(include);
  }

  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/** The browser's own time zone, the starting choice for a new Tenant. */
export function browserTimeZone(): string {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return timeZone ? currentTimeZoneName(timeZone) : DEFAULT_TENANT_TIME_ZONE;
}

/** "Asia/Dubai (GMT+4)": the time zone with its UTC offset at `at`. */
export function timeZoneLabel(timeZone: string, at = new Date()): string {
  try {
    const offset = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find((part) => part.type === 'timeZoneName')?.value;

    return offset ? `${timeZone} (${offset})` : timeZone;
  } catch {
    return timeZone;
  }
}
