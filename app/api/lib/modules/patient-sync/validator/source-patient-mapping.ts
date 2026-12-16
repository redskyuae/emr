import { normaliseEmiratesId } from '../../patient/schemas/patient-schema';

const TITLES = new Set(['mr', 'mrs', 'miss', 'baby', 'master', 'ms', 'dr']);

const GENDERS: Record<string, string> = { M: 'male', F: 'female', O: 'other', U: 'unknown' };

// S single, M married, D divorced, W widowed. A and P (annulled, partnered) have no EMR value
// of their own; NA and U say nothing is known, so the Patient keeps no marital status.
const MARITAL_STATUSES: Record<string, string | null> = {
  S: 'single',
  M: 'married',
  D: 'divorced',
  W: 'widowed',
  A: 'other',
  P: 'other',
  NA: null,
  U: null,
};

// Source System spellings that differ from the EMR's reference data names.
const REFERENCE_ALIASES = {
  nationality: { philippine: 'Filipino' },
  religion: { muslim: 'Islam', hindu: 'Hinduism', christian: 'Christianity' },
  language: {
    'philippine languages': 'Filipino',
    tagalog: 'Filipino',
    'persian / farsi': 'Persian',
  },
  country: { 'united states of america': 'United States', usa: 'United States' },
} satisfies Record<string, Record<string, string>>;

// Values that mean "not known" rather than naming a reference row.
const UNKNOWN_REFERENCE_VALUES = new Set(['unknown', 'other', 'na', 'n/a', 'none']);

export function clip(value: string | null, max: number) {
  return value === null ? null : value.slice(0, max);
}

export function mapTitle(value: string | null) {
  const key = value?.replace(/\./g, '').trim().toLowerCase() ?? '';
  return TITLES.has(key) ? key : null;
}

/** An unrecognised or missing gender code is stored as unknown, never guessed. */
export function mapGender(code: string | null) {
  return GENDERS[code?.toUpperCase() ?? ''] ?? 'unknown';
}

export function mapMaritalStatus(code: string | null) {
  return MARITAL_STATUSES[code?.toUpperCase() ?? ''] ?? null;
}

// The Patient's emirates_id column holds 15 digits.
const EMIRATES_ID_MAX_DIGITS = 15;

/**
 * The Emirates ID as the Source System holds it, digits only: a real card (784…) or a no-card
 * placeholder (000…, 111…, 222…, 999…) alike. Only real cards are unique per Tenant. A value
 * with no digits, or more than the column holds, is left out rather than cut short.
 */
export function mapEmiratesId(value: string | null) {
  const digits = normaliseEmiratesId(value ?? '');
  return digits && digits.length <= EMIRATES_ID_MAX_DIGITS ? digits : null;
}

export function mapEmail(value: string | null) {
  return value && value.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

/** The mobile as the Source System holds it, spaces removed, cut to the column's 20 characters. */
export function mapPhone(value: string | null) {
  const compact = value?.replace(/\s+/g, '') ?? '';
  return compact ? compact.slice(0, 20) : null;
}

/**
 * The names to look a Source System value up by: the value itself, then the EMR's spelling
 * when the two differ. Empty for a value that only says the answer is unknown.
 */
export function referenceKeys(kind: keyof typeof REFERENCE_ALIASES, value: string | null) {
  const key = value?.trim().toLowerCase() ?? '';

  if (!key || UNKNOWN_REFERENCE_VALUES.has(key)) {
    return [];
  }

  const aliases: Record<string, string> = REFERENCE_ALIASES[kind];
  // Own keys only: a value such as "constructor" must not read Object.prototype.
  const alias = Object.hasOwn(aliases, key) ? aliases[key].toLowerCase() : undefined;

  return alias && alias !== key ? [key, alias] : [key];
}
