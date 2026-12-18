import { tenantLocalToInstant } from '../../visit-sync/validator/source-visit-mapping';
import type {
  SourceConsultation,
  SyncedVitalSignValues,
} from '../schemas/consultation-sync-schema';

type Measurement = Exclude<keyof SyncedVitalSignValues, 'notes' | 'recordedAt'>;

// The Source System names each measurement in free text. Names are matched after lower-casing
// and dropping everything but letters and digits, so "SpO2 %" and "spo2" match alike.
const NAME_ALIASES: Record<string, Measurement | 'bloodPressure'> = {
  bp: 'bloodPressure',
  bloodpressure: 'bloodPressure',
  systolic: 'systolic',
  sbp: 'systolic',
  systolicbp: 'systolic',
  bpsystolic: 'systolic',
  systolicbloodpressure: 'systolic',
  diastolic: 'diastolic',
  dbp: 'diastolic',
  diastolicbp: 'diastolic',
  bpdiastolic: 'diastolic',
  diastolicbloodpressure: 'diastolic',
  pulse: 'pulseBpm',
  pulserate: 'pulseBpm',
  heartrate: 'pulseBpm',
  hr: 'pulseBpm',
  pr: 'pulseBpm',
  rr: 'respRate',
  resp: 'respRate',
  respiration: 'respRate',
  resprate: 'respRate',
  respiratoryrate: 'respRate',
  respirationrate: 'respRate',
  temp: 'temperatureC',
  temperature: 'temperatureC',
  bodytemperature: 'temperatureC',
  spo2: 'spo2',
  sao2: 'spo2',
  o2sat: 'spo2',
  oxygensaturation: 'spo2',
  height: 'heightCm',
  ht: 'heightCm',
  weight: 'weightKg',
  wt: 'weightKg',
  bmi: 'bmi',
  pain: 'painScore',
  painscore: 'painScore',
};

// The bounds the Vital Signs API accepts (patient-vital-sign-schema.ts); BMI has none there.
const BOUNDS: Record<Measurement, { min: number; max: number; whole: boolean }> = {
  bmi: { min: 0, max: 200, whole: false },
  spo2: { min: 0, max: 100, whole: true },
  heightCm: { min: 0, max: 300, whole: false },
  weightKg: { min: 0, max: 700, whole: false },
  systolic: { min: 0, max: 400, whole: true },
  pulseBpm: { min: 0, max: 400, whole: true },
  respRate: { min: 0, max: 150, whole: true },
  diastolic: { min: 0, max: 400, whole: true },
  painScore: { min: 0, max: 10, whole: true },
  temperatureC: { min: 20, max: 45, whole: false },
};

const NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;

function nameKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// A number, with a trailing "%" allowed only where the reading is a percentage (SpO2): "5%" is
// no height, so it is not read as one.
function parseNumber(value: string, percent = false) {
  const text = (percent ? value.replace(/%$/, '') : value).trim();
  return NUMBER_PATTERN.test(text) ? Number(text) : null;
}

function roundTo(value: number, places: number) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

// Only a missing unit reads as "" (the schema reads a blank one as missing). A unit sent is
// lower-cased, with "%" written as "percent" and "²" and "³" as "2" and "3", then read without
// spaces and the separators ". / - ( ) °", so "°C", "/min" and "kg/m²" read as "c", "min" and
// "kgm2". A unit with any other character, or nothing left, reads as "?", which no column holds:
// dropping a character could turn it into one the column does hold ("m²" into "m").
const UNIT_SEPARATORS = /[\s./()°º-]/g;

function unitKey(unit: string | null) {
  if (unit === null) {
    return '';
  }

  const key = unit
    .toLowerCase()
    .replace(/%/g, 'percent')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(UNIT_SEPARATORS, '');
  return /^[a-z0-9]+$/.test(key) ? key : '?';
}

const BLOOD_PRESSURE_UNITS = ['', 'mmhg'];
const FAHRENHEIT_UNITS = ['f', 'degf', 'fahrenheit', 'degreesf'];
const METRE_UNITS = ['m', 'meter', 'meters', 'metre', 'metres'];
const INCH_UNITS = ['in', 'inch', 'inches'];
const POUND_UNITS = ['lb', 'lbs', 'pound', 'pounds'];

// The units each column already holds; no unit is taken as the column's own.
const COLUMN_UNITS: Record<Measurement, string[]> = {
  bmi: ['', 'kgm2'],
  spo2: ['', 'percent', 'pct'],
  heightCm: ['', 'cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'],
  weightKg: ['', 'kg', 'kgs', 'kilogram', 'kilograms'],
  systolic: BLOOD_PRESSURE_UNITS,
  pulseBpm: ['', 'bpm', 'min', 'perminute', 'beatsmin', 'beatsperminute'],
  respRate: ['', 'bpm', 'min', 'rpm', 'brpm', 'perminute', 'breathsmin', 'breathsperminute'],
  diastolic: BLOOD_PRESSURE_UNITS,
  painScore: ['', '10'],
  temperatureC: ['', 'c', 'degc', 'celsius', 'degreesc'],
};

/**
 * Converts to the unit the column holds, or returns null for a unit the column neither holds
 * nor converts from, so the reading is kept in notes rather than stored under the wrong unit.
 */
function inColumnUnit(measurement: Measurement, value: number, unit: string | null) {
  const key = unitKey(unit);

  if (measurement === 'temperatureC') {
    // °F by unit, or with no unit a reading no human temperature in °C could be.
    if (FAHRENHEIT_UNITS.includes(key) || (key === '' && value > 45)) {
      return roundTo(((value - 32) * 5) / 9, 1);
    }
  }

  if (measurement === 'heightCm') {
    if (METRE_UNITS.includes(key)) return roundTo(value * 100, 1);
    if (INCH_UNITS.includes(key)) return roundTo(value * 2.54, 1);
  }

  if (measurement === 'weightKg' && POUND_UNITS.includes(key)) {
    return roundTo(value * 0.453592, 1);
  }

  return COLUMN_UNITS[measurement].includes(key) ? value : null;
}

function accepted(measurement: Measurement, value: number) {
  const { min, max, whole } = BOUNDS[measurement];
  const stored = whole ? Math.round(value) : value;

  return stored >= min && stored <= max ? stored : null;
}

// `time` identifies when a set was taken (see timeKey), or is null when the Source gave none.
type VitalSet = { time: string | null; values: SyncedVitalSignValues; notes: string[] };

function emptyValues(recordedAt: Date): SyncedVitalSignValues {
  return {
    bmi: null,
    spo2: null,
    notes: null,
    heightCm: null,
    weightKg: null,
    systolic: null,
    pulseBpm: null,
    respRate: null,
    diastolic: null,
    painScore: null,
    recordedAt,
    temperatureC: null,
  };
}

function describe(name: string | null, value: string | null, unit: string | null) {
  return `${name ?? 'Unnamed'}: ${[value ?? '(no value)', unit].filter(Boolean).join(' ')}`;
}

// Sets a measurement once; a second reading of it in the same set is kept as a note.
function put(set: VitalSet, measurement: Measurement, value: number | null, raw: string) {
  if (value === null || set.values[measurement] !== null) {
    set.notes.push(raw);
    return;
  }

  set.values[measurement] = value;
}

function readInto(set: VitalSet, vital: SourceConsultation['vitalSigns'][number]) {
  const raw = describe(vital.name, vital.value, vital.unit);
  const key = vital.name ? nameKey(vital.name) : '';
  // Own keys only: a name such as "constructor" must not read Object.prototype.
  const alias = Object.hasOwn(NAME_ALIASES, key) ? NAME_ALIASES[key] : undefined;

  if (!alias || vital.value === null) {
    set.notes.push(raw);
    return;
  }

  if (alias === 'bloodPressure') {
    const parts = vital.value.split('/').map((part) => parseNumber(part.trim()));
    const [systolic, diastolic] = parts;

    // Exactly "systolic/diastolic", in mmHg; anything else is kept as it was sent.
    if (
      parts.length !== 2 ||
      systolic === null ||
      diastolic === null ||
      diastolic === undefined ||
      !BLOOD_PRESSURE_UNITS.includes(unitKey(vital.unit))
    ) {
      set.notes.push(raw);
      return;
    }

    put(set, 'systolic', accepted('systolic', systolic), raw);
    put(set, 'diastolic', accepted('diastolic', diastolic), raw);
    return;
  }

  const number = parseNumber(vital.value, alias === 'spo2');
  const converted = number === null ? null : inColumnUnit(alias, number, vital.unit);
  put(set, alias, converted === null ? null : accepted(alias, converted), raw);
}

/**
 * A Source time as a key that equal times share: the instant to the millisecond, then any finer
 * digits the Source sent (it may send seven), without trailing zeros. So 09:00:00 and
 * 09:00:00.000 are one time, while 09:00:00.0001 and 09:00:00.0002 stay apart.
 */
function timeKey(at: string, timeZone: string) {
  const finer = /\.\d{3}(\d*)$/.exec(at)?.[1].replace(/0+$/, '') ?? '';
  return `${tenantLocalToInstant(at, timeZone).getTime()}${finer && `.${finer}`}`;
}

/**
 * The Vital Signs rows a Source Consultation records: one per vital sign set (its setId, or its
 * time when it has none), taken at its takenAt in the Tenant Time Zone, or else at `fallback`.
 * A pain score joins the set taken at the same time, or makes a row of its own. Measurements
 * the EMR has no column for, cannot read, or would refuse as out of range are kept in notes.
 */
export function consultationVitalSigns(
  source: SourceConsultation,
  timeZone: string,
  fallback: Date
): SyncedVitalSignValues[] {
  const sets = new Map<string, VitalSet>();
  const timeOf = (at: string | null) => (at === null ? null : timeKey(at, timeZone));
  const setFor = (key: string, at: string | null) => {
    const existing = sets.get(key);

    if (existing) {
      return existing;
    }

    const recordedAt = at === null ? fallback : tenantLocalToInstant(at, timeZone);
    const created: VitalSet = { time: timeOf(at), values: emptyValues(recordedAt), notes: [] };
    sets.set(key, created);
    return created;
  };

  for (const vital of source.vitalSigns) {
    const time = timeOf(vital.takenAt);
    const key = vital.setId === null ? `at:${time ?? ''}` : `set:${vital.setId}`;
    readInto(setFor(key, vital.takenAt), vital);
  }

  for (const [index, pain] of source.painAssessments.entries()) {
    if (pain.score === null) {
      continue;
    }

    const raw = `Pain score: ${pain.score}`;
    const time = timeOf(pain.enteredAt);
    const score = accepted('painScore', pain.score);
    const sameTime = [...sets.values()].find(
      (set) => set.time !== null && set.time === time && set.values.painScore === null
    );

    put(sameTime ?? setFor(`pain:${index}`, pain.enteredAt), 'painScore', score, raw);
  }

  return [...sets.values()].flatMap((set) => {
    const notes = set.notes.join('\n') || null;
    const measured = Object.keys(BOUNDS).some(
      (measurement) => set.values[measurement as Measurement] !== null
    );

    return measured || notes ? [{ ...set.values, notes }] : [];
  });
}
