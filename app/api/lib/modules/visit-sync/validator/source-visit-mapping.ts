import { utcDate } from '../../source-sync/schemas/source-sync-schema';
import type { VisitStatus } from '../../visit/schemas/visit-schema';
import type { SourceVisit, SyncedVisit } from '../schemas/visit-sync-schema';

// The Source System sends HL7 admit source names (table 0023, plus a walk-in value). Each
// names a default Admit Source by its code; "Information not available" names none.
const ADMIT_SOURCE_ALIASES: Record<string, string | null> = {
  'patient/self/walk-in': 'SELF',
  'physician referral': 'DOCREF',
  'clinic referral': 'CLINREF',
  'transfer from a hospital': 'HOSPTRF',
  'emergency room': 'EMER',
  'hmo referral': 'OTHER',
  'transfer from a skilled nursing facility': 'OTHER',
  'transfer from another health care facility': 'OTHER',
  'court/law enforcement': 'OTHER',
  'information not available': null,
};

/**
 * The codes or names to look a Source admit source up by: the value itself first, so an Admit
 * Source the Tenant named exactly as the Source System wins, then its default code. Empty for
 * a value that says no admit source is known.
 */
export function admitSourceKeys(value: string | null) {
  const key = value?.trim().toLowerCase() ?? '';

  if (!key) {
    return [];
  }

  // Own keys only: a value such as "constructor" must not read Object.prototype.
  if (!Object.hasOwn(ADMIT_SOURCE_ALIASES, key)) {
    return [key];
  }

  const alias = ADMIT_SOURCE_ALIASES[key];

  return alias === null ? [] : [key, alias.toLowerCase()];
}

type ExistingTimes = Pick<
  SyncedVisit,
  'consultationStartedAt' | 'completedAt' | 'cancelledAt'
> | null;

function zoneOffsetMs(instantMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    era: 'short',
  }).formatToParts(new Date(instantMs));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value;
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(part(type));
  // Years count from 1 in each era: 1 BC is year 0 and 2 BC year -1 (proleptic Gregorian).
  const year = part('era') === 'BC' ? 1 - value('year') : value('year');
  const wallClockAsUtc = utcDate(
    year,
    value('month'),
    value('day'),
    value('hour'),
    value('minute'),
    value('second')
  ).getTime();

  return wallClockAsUtc - (instantMs - (((instantMs % 1000) + 1000) % 1000));
}

/**
 * Reads a Source System wall-clock time (yyyy-MM-ddTHH:mm:ss) in the Tenant Time Zone
 * (ADR 0026). The offset is taken twice so a time near a daylight-saving change lands right.
 */
export function tenantLocalToInstant(local: string, timeZone: string): Date {
  const [datePart, timePart] = local.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute, secondText] = timePart.split(':');
  const [wholeSeconds, fraction = ''] = secondText.split('.');
  // Up to seven fractional digits arrive; the first three are kept, never rounded up, so a time
  // just before midnight stays on its day.
  const milliseconds = Number(fraction.slice(0, 3).padEnd(3, '0'));
  const wallClockAsUtc = utcDate(
    year,
    month,
    day,
    Number(hour),
    Number(minute),
    Number(wholeSeconds),
    milliseconds
  ).getTime();
  const firstGuess = wallClockAsUtc - zoneOffsetMs(wallClockAsUtc, timeZone);

  return new Date(wallClockAsUtc - zoneOffsetMs(firstGuess, timeZone));
}

/** The local calendar date of a Source System wall-clock time. */
export function localDateOf(local: string) {
  return local.slice(0, 10);
}

/** Today's calendar date (yyyy-MM-dd) in the Tenant Time Zone. */
export function tenantToday(now: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * The Source System settles whether a Visit is cancelled or finished; while it is still open
 * the EMR owns its progress. An open Source Visit therefore never moves a Visit back from
 * In Consultation or Completed, which a Doctor reached here, and reopens a cancelled one.
 *
 * A Visit from an earlier day cannot still be waiting, so one the Source System left open is
 * Completed, as the Dhathri import treats past Visits. Only today's Visits stay Active.
 */
export function resolveSyncedStatus(
  source: SourceVisit,
  existing: VisitStatus | null,
  isPastVisit: boolean
): VisitStatus {
  if (source.isCancelled) {
    return 'CANCELLED';
  }

  if (source.isEnded || source.isDischarged || source.isDoctorAssessmentDone || isPastVisit) {
    return 'COMPLETED';
  }

  if (existing === null || existing === 'CANCELLED') {
    return 'CHECKED_IN';
  }

  return existing;
}

/**
 * The transition times that match the resolved Visit Status. A time the EMR already recorded
 * is kept; otherwise it comes from the Source Visit, falling back to the Check-in time.
 */
export function resolveTransitionTimes(
  status: VisitStatus,
  source: SourceVisit,
  existing: ExistingTimes,
  checkedInAt: Date,
  timeZone: string,
  now: Date
) {
  const at = (local: string | null) => (local ? tenantLocalToInstant(local, timeZone) : null);

  switch (status) {
    case 'COMPLETED':
      return {
        consultationStartedAt: existing?.consultationStartedAt ?? checkedInAt,
        completedAt:
          existing?.completedAt ??
          at(source.doctorAssessmentCompletedAt ?? source.visitEndDate ?? source.dischargeDate) ??
          checkedInAt,
        cancelledAt: null,
      };
    case 'CANCELLED':
      return {
        consultationStartedAt: existing?.consultationStartedAt ?? null,
        completedAt: null,
        cancelledAt: existing?.cancelledAt ?? at(source.visitEndDate) ?? now,
      };
    case 'IN_CONSULTATION':
      return {
        consultationStartedAt: existing?.consultationStartedAt ?? checkedInAt,
        completedAt: null,
        cancelledAt: null,
      };
    case 'CHECKED_IN':
      return { consultationStartedAt: null, completedAt: null, cancelledAt: null };
  }
}
