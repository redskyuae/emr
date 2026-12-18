import { describe, expect, it } from 'vitest';

import {
  consultationSyncMessageSchema,
  type SourceConsultation,
} from '../schemas/consultation-sync-schema';
import { consultationVitalSigns } from './consultation-vitals-mapping';

// Asia/Dubai is UTC+4 with no daylight saving.
const TIME_ZONE = 'Asia/Dubai';
const FALLBACK = new Date('2026-11-24T04:00:00.000Z');

function source(data: Record<string, unknown>): SourceConsultation {
  const parsed = consultationSyncMessageSchema.parse({
    sourceId: 14988,
    sourceVersion: 1,
    hash: 'a'.repeat(64),
    operation: 'upsert',
    data: { visitSourceId: 15074, patientSourceId: 9001, ...data },
  });

  if (parsed.operation !== 'upsert') {
    throw new Error('expected an upsert');
  }

  return parsed.data;
}

function vitals(vitalSigns: unknown[], painAssessments: unknown[] = []) {
  return consultationVitalSigns(source({ vitalSigns, painAssessments }), TIME_ZONE, FALLBACK);
}

const AT = '2026-11-24T09:00:00';

describe('consultationVitalSigns', () => {
  it('should group measurements of one set into one row taken at its time', () => {
    const [row, ...rest] = vitals([
      { setId: 1, takenAt: AT, name: 'Pulse', value: '78', unit: 'bpm' },
      { setId: 1, takenAt: AT, name: 'SpO2', value: '98', unit: '%' },
      { setId: 1, takenAt: AT, name: 'Resp. Rate', value: '18' },
    ]);

    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      pulseBpm: 78,
      spo2: 98,
      respRate: 18,
      notes: null,
      recordedAt: new Date('2026-11-24T05:00:00.000Z'),
    });
  });

  it('should make one row per set', () => {
    const rows = vitals([
      { setId: 1, takenAt: AT, name: 'Pulse', value: '78' },
      { setId: 2, takenAt: '2026-11-24T10:00:00', name: 'Pulse', value: '72' },
    ]);

    expect(rows.map((row) => row.pulseBpm)).toEqual([78, 72]);
  });

  it('should split a blood pressure reading', () => {
    const [row] = vitals([{ setId: 1, takenAt: AT, name: 'BP', value: '120/80', unit: 'mmHg' }]);

    expect(row).toMatchObject({ systolic: 120, diastolic: 80 });
  });

  it('should keep a blood pressure reading in notes unless it is exactly two parts in mmHg', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'BP', value: '120/80/90', unit: 'mmHg' },
      { setId: 1, takenAt: AT, name: 'BP', value: '120', unit: 'mmHg' },
      { setId: 1, takenAt: AT, name: 'BP', value: '16/10', unit: 'kPa' },
    ]);

    expect(row).toMatchObject({ systolic: null, diastolic: null });
    expect(row.notes).toBe(['BP: 120/80/90 mmHg', 'BP: 120 mmHg', 'BP: 16/10 kPa'].join('\n'));
  });

  it('should convert °F to °C', () => {
    const [byUnit] = vitals([{ setId: 1, takenAt: AT, name: 'Temp', value: '98.6', unit: '°F' }]);
    const [byRange] = vitals([{ setId: 1, takenAt: AT, name: 'Temperature', value: '100.4' }]);
    const [celsius] = vitals([{ setId: 1, takenAt: AT, name: 'Temp', value: '37.2', unit: '°C' }]);

    expect(byUnit.temperatureC).toBe(37);
    expect(byRange.temperatureC).toBe(38);
    expect(celsius.temperatureC).toBe(37.2);
  });

  it('should convert height in metres and weight in pounds', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Height', value: '1.72', unit: 'm' },
      { setId: 1, takenAt: AT, name: 'Weight', value: '154', unit: 'lbs' },
    ]);

    expect(row.heightCm).toBe(172);
    expect(row.weightKg).toBe(69.9);
  });

  it('should read units written out in full', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Height', value: '1.72', unit: 'metres' },
      { setId: 1, takenAt: AT, name: 'Weight', value: '70', unit: 'Kg' },
      { setId: 1, takenAt: AT, name: 'Pulse', value: '78', unit: 'beats/min' },
      { setId: 1, takenAt: AT, name: 'SpO2', value: '98', unit: '%' },
    ]);

    expect(row).toMatchObject({ heightCm: 172, weightKg: 70, pulseBpm: 78, spo2: 98 });
    expect(row.notes).toBeNull();
  });

  it('should read a "%" in the value only for SpO2', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'SpO2', value: '98%' },
      { setId: 1, takenAt: AT, name: 'Height', value: '5%' },
      { setId: 1, takenAt: AT, name: 'BP', value: '120%/80%' },
    ]);

    expect(row).toMatchObject({ spo2: 98, heightCm: null, systolic: null, diastolic: null });
    expect(row.notes).toBe(['Height: 5%', 'BP: 120%/80%'].join('\n'));
  });

  it('should not read a unit that is only a symbol as a missing unit', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Height', value: '5', unit: '%' },
      { setId: 1, takenAt: AT, name: 'BP', value: '120/80', unit: '%' },
      { setId: 1, takenAt: AT, name: 'Temp', value: '98.6', unit: '°' },
      { setId: 1, takenAt: AT, name: 'SpO2', value: '97', unit: '%' },
    ]);

    expect(row).toMatchObject({
      spo2: 97,
      heightCm: null,
      systolic: null,
      temperatureC: null,
    });
    expect(row.notes).toBe(['Height: 5 %', 'BP: 120/80 %', 'Temp: 98.6 °'].join('\n'));
  });

  it('should keep a unit in notes that would match a column only with a character dropped', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Height', value: '1.72', unit: 'm²' },
      { setId: 1, takenAt: AT, name: 'Weight', value: '70', unit: 'kg*' },
      { setId: 1, takenAt: AT, name: 'BMI', value: '23.7', unit: 'kg/m²' },
    ]);

    expect(row).toMatchObject({ heightCm: null, weightKg: null, bmi: 23.7 });
    expect(row.notes).toBe(['Height: 1.72 m²', 'Weight: 70 kg*'].join('\n'));
  });

  it('should keep a measurement with a unit the column cannot hold in notes', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Weight', value: '70', unit: 'oz' },
      { setId: 1, takenAt: AT, name: 'Height', value: '5', unit: 'ft' },
      { setId: 1, takenAt: AT, name: 'Temp', value: '310', unit: 'K' },
    ]);

    expect(row).toMatchObject({ weightKg: null, heightCm: null, temperatureC: null });
    expect(row.notes).toBe(['Weight: 70 oz', 'Height: 5 ft', 'Temp: 310 K'].join('\n'));
  });

  it('should keep unknown, unreadable and out-of-range measurements in notes', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Pulse', value: '78' },
      { setId: 1, takenAt: AT, name: 'Blood sugar', value: '110', unit: 'mg/dL' },
      { setId: 1, takenAt: AT, name: 'SpO2', value: 'low' },
      { setId: 1, takenAt: AT, name: 'Resp Rate', value: '400' },
      { setId: 1, takenAt: AT, name: 'Constructor', value: '1' },
    ]);

    expect(row.pulseBpm).toBe(78);
    expect(row.spo2).toBeNull();
    expect(row.respRate).toBeNull();
    expect(row.notes).toBe(
      ['Blood sugar: 110 mg/dL', 'SpO2: low', 'Resp Rate: 400', 'Constructor: 1'].join('\n')
    );
  });

  it('should keep a second reading of one measurement in notes', () => {
    const [row] = vitals([
      { setId: 1, takenAt: AT, name: 'Pulse', value: '78' },
      { setId: 1, takenAt: AT, name: 'Pulse', value: '82' },
    ]);

    expect(row.pulseBpm).toBe(78);
    expect(row.notes).toBe('Pulse: 82');
  });

  it('should take the fallback time for a set with no takenAt', () => {
    const [row] = vitals([{ setId: 1, name: 'Pulse', value: '78' }]);

    expect(row.recordedAt).toEqual(FALLBACK);
  });

  it('should add a pain score to the set taken at the same time', () => {
    const rows = vitals(
      [{ setId: 1, takenAt: AT, name: 'Pulse', value: '78' }],
      [{ enteredAt: AT, score: 7 }]
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pulseBpm: 78, painScore: 7 });
  });

  it('should match times written with and without fractional seconds', () => {
    const rows = vitals(
      [
        { takenAt: AT, name: 'Pulse', value: '78' },
        { takenAt: `${AT}.000`, name: 'RR', value: '16' },
      ],
      [{ enteredAt: `${AT}.0`, score: 3 }]
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pulseBpm: 78, respRate: 16, painScore: 3 });
  });

  it('should keep times apart that differ below a millisecond', () => {
    const rows = vitals(
      [
        { takenAt: `${AT}.0001`, name: 'Pulse', value: '78' },
        { takenAt: `${AT}.0002`, name: 'RR', value: '16' },
      ],
      [{ enteredAt: `${AT}.00020`, score: 3 }]
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ pulseBpm: 78, painScore: null });
    expect(rows[1]).toMatchObject({ respRate: 16, painScore: 3 });
  });

  it('should keep times with different fractional seconds apart', () => {
    const rows = vitals(
      [{ takenAt: AT, name: 'Pulse', value: '78' }],
      [{ enteredAt: `${AT}.5`, score: 3 }]
    );

    expect(rows).toHaveLength(2);
  });

  it('should make a row of its own for a pain score taken at another time', () => {
    const rows = vitals(
      [{ setId: 1, takenAt: AT, name: 'Pulse', value: '78' }],
      [{ enteredAt: '2026-11-24T09:30:00', score: 4 }]
    );

    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      painScore: 4,
      pulseBpm: null,
      recordedAt: new Date('2026-11-24T05:30:00.000Z'),
    });
  });

  it('should keep an out-of-range pain score in notes and skip one with no score', () => {
    const rows = vitals(
      [],
      [
        { enteredAt: AT, score: 12 },
        { enteredAt: AT, score: null },
      ]
    );

    expect(rows).toEqual([expect.objectContaining({ painScore: null, notes: 'Pain score: 12' })]);
  });

  it('should drop a set with nothing to record', () => {
    expect(vitals([])).toEqual([]);
  });
});
