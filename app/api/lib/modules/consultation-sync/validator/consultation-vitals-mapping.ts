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

function parseNumber(value: string) {
  const text = value.replace(/%$/, '').trim();
  return NUMBER_PATTERN.test(text) ? Number(text) : null;
}

function roundTo(value: number, places: number) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

// Converts to the unit the column holds; an unknown unit is taken as already in it.
function inColumnUnit(measurement: Measurement, value: number, unit: string | null) {
  const key = unit?.toLowerCase().replace(/[^a-z]/g, '') ?? '';

  if (measurement === 'temperatureC') {
    // °F by unit, or with no unit a reading no human temperature in °C could be.
    const fahrenheit = key === 'f' || key === 'fahrenheit' || (key === '' && value > 45);
    return fahrenheit ? roundTo(((value - 32) * 5) / 9, 1) : value;
  }

  if (measurement === 'heightCm') {
    if (key === 'm') return value * 100;
    if (key === 'in' || key === 'inch' || key === 'inches') return roundTo(value * 2.54, 1);
  }

  if (measurement === 'weightKg' && (key === 'lb' || key === 'lbs' || key === 'pound')) {
    return roundTo(value * 0.453592, 1);
  }

  return value;
}

function accepted(measurement: Measurement, value: number) {
  const { min, max, whole } = BOUNDS[measurement];
  const stored = whole ? Math.round(value) : value;

  return stored >= min && stored <= max ? stored : null;
}

type VitalSet = { at: string | null; values: SyncedVitalSignValues; notes: string[] };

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
    const [systolic, diastolic] = vital.value.split('/').map((part) => parseNumber(part.trim()));

    if (systolic === null || diastolic === null || diastolic === undefined) {
      set.notes.push(raw);
      return;
    }

    put(set, 'systolic', accepted('systolic', systolic), raw);
    put(set, 'diastolic', accepted('diastolic', diastolic), raw);
    return;
  }

  const number = parseNumber(vital.value);
  const value = number === null ? null : accepted(alias, inColumnUnit(alias, number, vital.unit));
  put(set, alias, value, raw);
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
  const instant = (at: string | null) => (at ? tenantLocalToInstant(at, timeZone) : fallback);
  const setFor = (key: string, at: string | null) => {
    const existing = sets.get(key);

    if (existing) {
      return existing;
    }

    const created: VitalSet = { at, values: emptyValues(instant(at)), notes: [] };
    sets.set(key, created);
    return created;
  };

  for (const vital of source.vitalSigns) {
    const key = vital.setId === null ? `at:${vital.takenAt ?? ''}` : `set:${vital.setId}`;
    readInto(setFor(key, vital.takenAt), vital);
  }

  for (const [index, pain] of source.painAssessments.entries()) {
    if (pain.score === null) {
      continue;
    }

    const raw = `Pain score: ${pain.score}`;
    const score = accepted('painScore', pain.score);
    const sameTime = [...sets.values()].find(
      (set) => set.at !== null && set.at === pain.enteredAt && set.values.painScore === null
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
