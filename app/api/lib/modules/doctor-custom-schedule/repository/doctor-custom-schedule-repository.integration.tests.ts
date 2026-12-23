import { describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { organization, user } from '@/app/db/schema/auth';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { doctorRota as doctorRotaTable } from '@/app/db/schema/doctor-rota';
import { specialty as specialtyTable } from '@/app/db/schema/specialty';
import { doctorScheduleRepository } from '../../doctor-schedule/repository/doctor-schedule-repository';
import type { CreateDoctorCustomScheduleData } from '../schemas/doctor-custom-schedule-schema';
import { doctorCustomScheduleRepository } from './doctor-custom-schedule-repository';

let sequence = 0;

async function createFixtures() {
  sequence += 1;
  const tenantId = `custom-schedule-tenant-${sequence}`;
  const userId = `${tenantId}-user`;
  await db.insert(organization).values({
    id: tenantId,
    name: `Custom Schedule Hospital ${sequence}`,
    slug: tenantId,
    createdAt: new Date(),
  });
  await db.insert(user).values({ id: userId, name: 'Dr. Faheema', email: `${userId}@example.com` });
  const [specialty] = await db
    .insert(specialtyTable)
    .values({ tenantId, name: 'Ayurveda', code: `AYU${sequence}` })
    .returning({ id: specialtyTable.id });
  const [doctor] = await db
    .insert(doctorTable)
    .values({ tenantId, userId, specialtyId: specialty.id, isActive: true })
    .returning({ id: doctorTable.id });
  const rotas = await db
    .insert(doctorRotaTable)
    .values([
      { tenantId, name: 'Morning', fromTime: '08:00', toTime: '09:00' },
      { tenantId, name: 'Evening', fromTime: '16:00', toTime: '17:00' },
    ])
    .returning({ id: doctorRotaTable.id });

  return { tenantId, doctorId: doctor.id, morningId: rotas[0].id, eveningId: rotas[1].id };
}

type Fixtures = Awaited<ReturnType<typeof createFixtures>>;

function customData(
  { tenantId, doctorId, eveningId }: Fixtures,
  overrides: Partial<CreateDoctorCustomScheduleData> = {}
): CreateDoctorCustomScheduleData {
  return {
    tenantId,
    doctorId,
    type: 'HOURS',
    rotaIds: [eveningId],
    fromDate: '2099-12-10',
    toDate: '2099-12-20',
    ...overrides,
  };
}

async function periods({ tenantId, doctorId }: Fixtures) {
  const { data } = await doctorCustomScheduleRepository.getDoctorCustomSchedules({
    tenantId,
    doctorId,
    limit: 100,
  });
  return data.map((custom) => [
    custom.type,
    custom.fromDate,
    custom.toDate,
    custom.rotaDetails.map((rota) => rota.rotaName).join(),
  ]);
}

describe('doctorCustomScheduleRepository', () => {
  it('should create and read a Custom Schedule within its Tenant only', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const created = await doctorCustomScheduleRepository.createDoctorCustomSchedule(
      customData(fixtures, { reason: 'Clinic event' })
    );

    expect(created).toMatchObject({
      type: 'HOURS',
      reason: 'Clinic event',
      rotaDetails: [{ rotaId: fixtures.eveningId, rotaTime: '16:00 - 17:00' }],
    });
    await expect(
      doctorCustomScheduleRepository.getDoctorCustomScheduleById(created.id, other.tenantId)
    ).resolves.toBeUndefined();
    await expect(periods({ ...other, doctorId: fixtures.doctorId })).resolves.toEqual([]);
    await expect(
      doctorCustomScheduleRepository.deleteDoctorCustomSchedule({
        id: created.id,
        tenantId: other.tenantId,
        today: '2099-12-01',
      })
    ).resolves.toBeUndefined();
    await expect(periods(fixtures)).resolves.toHaveLength(1);
  });

  it('should filter by dates and page the list', async () => {
    const fixtures = await createFixtures();
    for (const date of ['2099-12-01', '2099-12-05', '2099-12-09']) {
      await doctorCustomScheduleRepository.createDoctorCustomSchedule(
        customData(fixtures, { type: 'LEAVE', rotaIds: [], fromDate: date, toDate: date })
      );
    }
    const { tenantId } = fixtures;
    const inRange = await doctorCustomScheduleRepository.getDoctorCustomSchedules({
      tenantId,
      fromDate: '2099-12-05',
      toDate: '2099-12-08',
    });
    expect(inRange.data.map((custom) => custom.fromDate)).toEqual(['2099-12-05']);
    const secondPage = await doctorCustomScheduleRepository.getDoctorCustomSchedules({
      tenantId,
      page: 2,
      limit: 2,
    });
    expect(secondPage.total).toBe(3);
    expect(secondPage.data.map((custom) => custom.fromDate)).toEqual(['2099-12-09']);
  });

  it('should split, shorten and replace the Custom Schedules a new one covers', async () => {
    const fixtures = await createFixtures();
    await doctorCustomScheduleRepository.createDoctorCustomSchedule(customData(fixtures));
    await doctorCustomScheduleRepository.createDoctorCustomSchedule(
      customData(fixtures, {
        type: 'LEAVE',
        rotaIds: [],
        fromDate: '2099-12-13',
        toDate: '2099-12-14',
      })
    );
    await expect(periods(fixtures)).resolves.toEqual([
      ['HOURS', '2099-12-10', '2099-12-12', 'Evening'],
      ['LEAVE', '2099-12-13', '2099-12-14', ''],
      ['HOURS', '2099-12-15', '2099-12-20', 'Evening'],
    ]);

    await doctorCustomScheduleRepository.createDoctorCustomSchedule(
      customData(fixtures, {
        type: 'WEEK_OFF',
        rotaIds: [],
        fromDate: '2099-12-12',
        toDate: '2099-12-15',
      })
    );
    await expect(periods(fixtures)).resolves.toEqual([
      ['HOURS', '2099-12-10', '2099-12-11', 'Evening'],
      ['WEEK_OFF', '2099-12-12', '2099-12-15', ''],
      ['HOURS', '2099-12-16', '2099-12-20', 'Evening'],
    ]);
  });

  it('should keep the days already past when updating and deleting', async () => {
    const fixtures = await createFixtures();
    const { id, tenantId } = await doctorCustomScheduleRepository.createDoctorCustomSchedule(
      customData(fixtures)
    );
    const updated = await doctorCustomScheduleRepository.updateDoctorCustomSchedule({
      ...customData(fixtures, {
        rotaIds: [fixtures.morningId],
        fromDate: '2099-12-15',
        toDate: '2099-12-18',
      }),
      id,
      today: '2099-12-13',
    });
    expect(updated).toMatchObject({ id, rotaDetails: [{ rotaId: fixtures.morningId }] });
    await expect(periods(fixtures)).resolves.toEqual([
      ['HOURS', '2099-12-10', '2099-12-12', 'Evening'],
      ['HOURS', '2099-12-15', '2099-12-18', 'Morning'],
    ]);

    await doctorCustomScheduleRepository.deleteDoctorCustomSchedule({
      id,
      tenantId,
      today: '2099-12-16',
    });
    await expect(periods(fixtures)).resolves.toEqual([
      ['HOURS', '2099-12-10', '2099-12-12', 'Evening'],
      ['HOURS', '2099-12-15', '2099-12-15', 'Morning'],
    ]);
  });

  it('should remove an upcoming Custom Schedule and return the regular hours', async () => {
    const fixtures = await createFixtures();
    const { tenantId, doctorId, morningId } = fixtures;
    await doctorScheduleRepository.saveRegularDoctorSchedule({
      tenantId,
      doctorId,
      cycleWeeks: 1,
      slotFromDate: '2099-12-01',
      slotToDate: '2099-12-31',
      slotDurationMinutes: 30,
      days: [0, 1, 2, 3, 4, 5, 6].map((cycleDay) => ({ cycleDay, rotaIds: [morningId] })),
    });
    const { id } = await doctorCustomScheduleRepository.createDoctorCustomSchedule(
      customData(fixtures)
    );
    const slotTimes = async () => {
      const [{ rotas }] = await doctorScheduleRepository.getDoctorSlots(
        tenantId,
        doctorId,
        '2099-12-11'
      );
      return rotas.map((rota) => [rota.rotaName, rota.duration, rota.slots.length]);
    };
    await expect(slotTimes()).resolves.toEqual([['Evening', 30, 2]]);

    await doctorCustomScheduleRepository.deleteDoctorCustomSchedule({
      id,
      tenantId,
      today: '2099-12-01',
    });
    await expect(slotTimes()).resolves.toEqual([['Morning', 30, 2]]);
    await expect(
      doctorCustomScheduleRepository.getDoctorCustomScheduleById(id, tenantId)
    ).resolves.toBeUndefined();
  });

  it('should offer no slots on a Week Off or Leave', async () => {
    const fixtures = await createFixtures();
    await doctorCustomScheduleRepository.createDoctorCustomSchedule(
      customData(fixtures, { type: 'LEAVE', rotaIds: [] })
    );
    const [{ rotas }] = await doctorScheduleRepository.getDoctorSlots(
      fixtures.tenantId,
      fixtures.doctorId,
      '2099-12-11'
    );
    expect(rotas).toEqual([]);
  });

  it('should never leave overlapping periods when two are saved at once', async () => {
    const fixtures = await createFixtures();
    await Promise.all(
      ['2099-12-05', '2099-12-08', '2099-12-11'].map((fromDate) =>
        doctorCustomScheduleRepository.createDoctorCustomSchedule(
          customData(fixtures, { fromDate, toDate: '2099-12-15' })
        )
      )
    );
    const saved = await periods(fixtures);
    saved.slice(1).forEach((period, index) => expect(period[1] > saved[index][2]).toBe(true));
  });
});
