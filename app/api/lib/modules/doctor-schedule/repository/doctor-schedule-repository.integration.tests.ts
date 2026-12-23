import { describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { organization, user } from '@/app/db/schema/auth';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { doctorRota as doctorRotaTable } from '@/app/db/schema/doctor-rota';
import { specialty as specialtyTable } from '@/app/db/schema/specialty';
import { doctorScheduleRepository } from './doctor-schedule-repository';

let sequence = 0;

async function createTenantFixtures(tenantId: string) {
  sequence += 1;
  await db.insert(organization).values({
    id: tenantId,
    name: `Hospital ${tenantId}`,
    slug: `hospital-${tenantId}-${sequence}`,
    createdAt: new Date(),
  });
  await db.insert(user).values({
    id: `${tenantId}-doctor-user`,
    name: 'Anita Mehta',
    email: `${tenantId}-${sequence}@example.com`,
  });
  const [specialty] = await db
    .insert(specialtyTable)
    .values({ name: 'Cardiology', code: 'CARD', tenantId })
    .returning({ id: specialtyTable.id });
  const [doctor] = await db
    .insert(doctorTable)
    .values({
      tenantId,
      userId: `${tenantId}-doctor-user`,
      specialtyId: specialty.id,
      isActive: true,
    })
    .returning({ id: doctorTable.id });
  const [morningRota] = await db
    .insert(doctorRotaTable)
    .values({
      tenantId,
      name: 'Morning Rota',
      fromTime: '09:00',
      toTime: '10:00',
      isActive: true,
    })
    .returning({ id: doctorRotaTable.id });
  const [eveningRota] = await db
    .insert(doctorRotaTable)
    .values({
      tenantId,
      name: 'Evening Rota',
      fromTime: '17:00',
      toTime: '18:00',
      isActive: true,
    })
    .returning({ id: doctorRotaTable.id });

  return { doctorId: doctor.id, morningRotaId: morningRota.id, eveningRotaId: eveningRota.id };
}

describe('DoctorSchedule repository', () => {
  it('should create and read a doctor schedule with rota details', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    const created = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    expect(created).toMatchObject({
      id: expect.any(Number),
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      slotInMinute: '00:15',
      rotaDetails: [{ rotaId: fixtures.morningRotaId, rotaName: 'Morning Rota' }],
    });
    await expect(
      doctorScheduleRepository.getDoctorScheduleById(created.id, 'tenant-a')
    ).resolves.toMatchObject({ id: created.id });
  });

  it('should create a doctor schedule without rota links when rota ids are empty', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    const created = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    expect(created).toMatchObject({
      id: expect.any(Number),
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaDetails: [],
    });
  });

  it('should isolate schedules by tenant', async () => {
    const tenantA = await createTenantFixtures('tenant-a');
    await createTenantFixtures('tenant-b');
    const created = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: tenantA.doctorId,
      rotaIds: [tenantA.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    await expect(
      doctorScheduleRepository.getDoctorScheduleById(created.id, 'tenant-b')
    ).resolves.toBeUndefined();
    await expect(
      doctorScheduleRepository.getDoctorSchedules({ tenantId: 'tenant-b' })
    ).resolves.toMatchObject({ data: [], total: 0 });
  });

  it('should soft-delete doctor schedule and exclude it from future reads', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    const created = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    await expect(
      doctorScheduleRepository.deleteDoctorSchedule(created.id, 'tenant-a')
    ).resolves.toMatchObject({ id: created.id });
    await expect(
      doctorScheduleRepository.getDoctorScheduleById(created.id, 'tenant-a')
    ).resolves.toBeUndefined();
    await expect(
      doctorScheduleRepository.getDoctorSchedules({ tenantId: 'tenant-a' })
    ).resolves.toMatchObject({ data: [], total: 0 });
  });

  it('should list schedules with pagination and doctor filter', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-15',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });
    await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.eveningRotaId],
      slotToDate: '2026-07-16',
      slotFromDate: '2026-07-16',
      slotDurationMinutes: 30,
    });

    const result = await doctorScheduleRepository.getDoctorSchedules({
      page: 2,
      limit: 1,
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
    });
    expect(result.total).toBe(2);
    expect(result.data).toHaveLength(1);
    expect(result.data[0]?.slotFromDate).toBe('2026-07-16');
  });

  it('should add and remove rota links on update', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    const created = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-15',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    const afterAdd = await doctorScheduleRepository.updateDoctorSchedule(created.id, {
      tenantId: 'tenant-a',
      rotaIds: [fixtures.eveningRotaId],
      rotaType: 'new',
    });

    expect(afterAdd?.rotaDetails.map((rota) => rota.rotaName)).toEqual([
      'Evening Rota',
      'Morning Rota',
    ]);

    const afterRemove = await doctorScheduleRepository.updateDoctorSchedule(created.id, {
      tenantId: 'tenant-a',
      rotaIds: [fixtures.morningRotaId],
      rotaType: 'remove',
    });

    expect(afterRemove?.rotaDetails.map((rota) => rota.rotaName)).toEqual(['Evening Rota']);
  });

  it('should generate available slots from assigned rotas', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-15',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    await expect(
      doctorScheduleRepository.getDoctorSlots('tenant-a', fixtures.doctorId, '2026-07-15')
    ).resolves.toEqual([
      {
        slotDate: '2026-07-15',
        status: 'Available',
        rotas: [
          {
            duration: 15,
            doctorRotaId: fixtures.morningRotaId,
            rotaName: 'Morning Rota',
            slots: [
              { slot: 1, slotTime: '09:00', slotStatus: 'Available' },
              { slot: 2, slotTime: '09:15', slotStatus: 'Available' },
              { slot: 3, slotTime: '09:30', slotStatus: 'Available' },
              { slot: 4, slotTime: '09:45', slotStatus: 'Available' },
            ],
          },
        ],
      },
    ]);
  });

  it('should detect overlapping schedules for the same doctor and tenant', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    const created = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    await expect(
      doctorScheduleRepository.hasOverlappingSchedule(
        'tenant-a',
        fixtures.doctorId,
        '2026-07-18',
        '2026-07-25'
      )
    ).resolves.toBe(true);
    await expect(
      doctorScheduleRepository.hasOverlappingSchedule(
        'tenant-a',
        fixtures.doctorId,
        '2026-07-18',
        '2026-07-25',
        { excludeId: created.id }
      )
    ).resolves.toBe(false);
  });

  it('should reject creating an overlapping schedule inside the transaction', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    await expect(
      doctorScheduleRepository.createDoctorSchedule({
        tenantId: 'tenant-a',
        doctorId: fixtures.doctorId,
        rotaIds: [fixtures.eveningRotaId],
        slotToDate: '2026-07-25',
        slotFromDate: '2026-07-18',
        slotDurationMinutes: 15,
      })
    ).rejects.toThrow('Doctor schedule overlaps with an existing schedule.');
  });

  it('should reject updating a schedule into an overlapping date range inside the transaction', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });
    const laterSchedule = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      rotaIds: [fixtures.eveningRotaId],
      slotToDate: '2026-07-25',
      slotFromDate: '2026-07-21',
      slotDurationMinutes: 15,
    });

    await expect(
      doctorScheduleRepository.updateDoctorSchedule(laterSchedule.id, {
        tenantId: 'tenant-a',
        slotFromDate: '2026-07-18',
      })
    ).rejects.toThrow('Doctor schedule overlaps with an existing schedule.');
  });

  it('should follow the pattern of a Regular Schedule when offering slots', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    // Wednesday 15 July 2026 is cycle day 2.
    const saved = await doctorScheduleRepository.saveRegularDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      cycleWeeks: 1,
      slotToDate: '2026-07-31',
      slotFromDate: '2026-07-13',
      slotDurationMinutes: 30,
      days: [
        { cycleDay: 0, rotaIds: [fixtures.morningRotaId] },
        { cycleDay: 2, rotaIds: [fixtures.morningRotaId, fixtures.eveningRotaId] },
      ],
    });
    expect(saved.cycleWeeks).toBe(1);
    expect(saved.rotaDetails).toHaveLength(2);
    expect(saved.cycleDays).toHaveLength(3);

    const rotaNames = async (slotDate: string) => {
      const [{ rotas }] = await doctorScheduleRepository.getDoctorSlots(
        'tenant-a',
        fixtures.doctorId,
        slotDate
      );
      return rotas.map((rota) => rota.rotaName);
    };
    await expect(rotaNames('2026-07-13')).resolves.toEqual(['Morning Rota']);
    await expect(rotaNames('2026-07-14')).resolves.toEqual([]);
    await expect(rotaNames('2026-07-15')).resolves.toEqual(['Morning Rota', 'Evening Rota']);
  });

  it('should split the Regular Schedule it replaces and keep its pattern', async () => {
    const fixtures = await createTenantFixtures('tenant-a');
    const base = {
      tenantId: 'tenant-a',
      doctorId: fixtures.doctorId,
      slotDurationMinutes: 15,
    };
    await doctorScheduleRepository.saveRegularDoctorSchedule({
      ...base,
      cycleWeeks: 2,
      slotToDate: '2026-07-31',
      slotFromDate: '2026-07-01',
      days: [{ cycleDay: 9, rotaIds: [fixtures.morningRotaId] }],
    });
    await doctorScheduleRepository.saveRegularDoctorSchedule({
      ...base,
      cycleWeeks: 1,
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-10',
      days: [{ cycleDay: 1, rotaIds: [fixtures.eveningRotaId] }],
    });

    const { data } = await doctorScheduleRepository.getDoctorSchedules({ tenantId: 'tenant-a' });
    const summary = data
      .map(({ slotFromDate, slotToDate, cycleWeeks, cycleDays }) => ({
        slotFromDate,
        slotToDate,
        cycleWeeks,
        cycleDays: cycleDays.map(({ cycleDay }) => cycleDay),
      }))
      .sort((left, right) => left.slotFromDate.localeCompare(right.slotFromDate));
    expect(summary).toEqual([
      { slotFromDate: '2026-07-01', slotToDate: '2026-07-09', cycleWeeks: 2, cycleDays: [9] },
      { slotFromDate: '2026-07-10', slotToDate: '2026-07-20', cycleWeeks: 1, cycleDays: [1] },
      { slotFromDate: '2026-07-21', slotToDate: '2026-07-31', cycleWeeks: 2, cycleDays: [9] },
    ]);
  });

  it('should replace a covered schedule but leave other Doctors and Tenants alone', async () => {
    const tenantA = await createTenantFixtures('tenant-a');
    const tenantB = await createTenantFixtures('tenant-b');
    const legacy = await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: tenantA.doctorId,
      rotaIds: [tenantA.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });
    expect(legacy.cycleDays).toEqual([{ rotaId: tenantA.morningRotaId, cycleDay: null }]);
    await doctorScheduleRepository.createDoctorSchedule({
      tenantId: 'tenant-b',
      doctorId: tenantB.doctorId,
      rotaIds: [tenantB.morningRotaId],
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
    });

    const saved = await doctorScheduleRepository.saveRegularDoctorSchedule({
      tenantId: 'tenant-a',
      doctorId: tenantA.doctorId,
      cycleWeeks: 1,
      slotToDate: '2026-07-20',
      slotFromDate: '2026-07-15',
      slotDurationMinutes: 15,
      days: [{ cycleDay: 2, rotaIds: [tenantA.eveningRotaId] }],
    });

    const listA = await doctorScheduleRepository.getDoctorSchedules({ tenantId: 'tenant-a' });
    expect(listA.data.map((schedule) => schedule.id)).toEqual([saved.id]);
    const listB = await doctorScheduleRepository.getDoctorSchedules({ tenantId: 'tenant-b' });
    expect(listB.total).toBe(1);
  });
});
