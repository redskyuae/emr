import { and, asc, count, eq, gte, inArray, lte, ne } from 'drizzle-orm';

import { db } from '@/app/db';
import {
  doctorCustomSchedule as doctorCustomScheduleTable,
  doctorCustomScheduleRota as doctorCustomScheduleRotaTable,
} from '@/app/db/schema/doctor-custom-schedule';
import { doctorRota as doctorRotaTable } from '@/app/db/schema/doctor-rota';
import { addDays } from '@/lib/doctor-roster';
import {
  lockDoctorScheduleScope,
  type ScheduleTransaction,
} from '../../doctor-schedule/repository/lock-doctor-schedule-scope';
import type {
  CreateDoctorCustomScheduleData,
  DeleteDoctorCustomScheduleData,
  DoctorCustomSchedule,
  DoctorCustomScheduleListParams,
  UpdateDoctorCustomScheduleData,
} from '../schemas/doctor-custom-schedule-schema';

const customScheduleColumns = {
  id: doctorCustomScheduleTable.id,
  type: doctorCustomScheduleTable.type,
  reason: doctorCustomScheduleTable.reason,
  toDate: doctorCustomScheduleTable.toDate,
  tenantId: doctorCustomScheduleTable.tenantId,
  doctorId: doctorCustomScheduleTable.doctorId,
  fromDate: doctorCustomScheduleTable.fromDate,
  createdOn: doctorCustomScheduleTable.createdOn,
  modifiedOn: doctorCustomScheduleTable.modifiedOn,
};

type CustomScheduleRow = Omit<DoctorCustomSchedule, 'rotaDetails'>;

function activeCustomSchedule(id: number, tenantId: string) {
  return and(
    eq(doctorCustomScheduleTable.id, id),
    eq(doctorCustomScheduleTable.tenantId, tenantId),
    eq(doctorCustomScheduleTable.isDeleted, false)
  );
}

function activeRotaLinks(customScheduleId: number, tenantId: string) {
  return and(
    eq(doctorCustomScheduleRotaTable.doctorCustomScheduleId, customScheduleId),
    eq(doctorCustomScheduleRotaTable.tenantId, tenantId),
    eq(doctorCustomScheduleRotaTable.isDeleted, false)
  );
}

async function withRotaDetails(
  rows: CustomScheduleRow[],
  tenantId: string
): Promise<DoctorCustomSchedule[]> {
  if (rows.length === 0) {
    return [];
  }

  const rotas = await db
    .select({
      rotaId: doctorRotaTable.id,
      toTime: doctorRotaTable.toTime,
      rotaName: doctorRotaTable.name,
      fromTime: doctorRotaTable.fromTime,
      customScheduleId: doctorCustomScheduleRotaTable.doctorCustomScheduleId,
    })
    .from(doctorCustomScheduleRotaTable)
    .innerJoin(
      doctorRotaTable,
      and(
        eq(doctorRotaTable.id, doctorCustomScheduleRotaTable.doctorRotaId),
        eq(doctorRotaTable.tenantId, tenantId),
        eq(doctorRotaTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(doctorCustomScheduleRotaTable.tenantId, tenantId),
        eq(doctorCustomScheduleRotaTable.isDeleted, false),
        inArray(
          doctorCustomScheduleRotaTable.doctorCustomScheduleId,
          rows.map((row) => row.id)
        )
      )
    )
    .orderBy(asc(doctorRotaTable.fromTime), asc(doctorRotaTable.id));

  return rows.map((row) => ({
    ...row,
    rotaDetails: rotas
      .filter((rota) => rota.customScheduleId === row.id)
      .map(({ rotaId, rotaName, toTime, fromTime }) => ({
        rotaId,
        rotaName,
        toTime,
        fromTime,
        rotaTime: `${fromTime} - ${toTime}`,
      })),
  }));
}

async function getDoctorCustomScheduleById(
  id: number,
  tenantId: string
): Promise<DoctorCustomSchedule | undefined> {
  const rows = await db
    .select(customScheduleColumns)
    .from(doctorCustomScheduleTable)
    .where(activeCustomSchedule(id, tenantId))
    .limit(1);
  const [customSchedule] = await withRotaDetails(rows, tenantId);

  return customSchedule;
}

async function getDoctorCustomSchedules({
  tenantId,
  page = 1,
  limit = 10,
  doctorId,
  toDate,
  fromDate,
}: DoctorCustomScheduleListParams): Promise<{ data: DoctorCustomSchedule[]; total: number }> {
  const whereClause = and(
    eq(doctorCustomScheduleTable.tenantId, tenantId),
    eq(doctorCustomScheduleTable.isDeleted, false),
    doctorId === undefined ? undefined : eq(doctorCustomScheduleTable.doctorId, doctorId),
    fromDate === undefined ? undefined : gte(doctorCustomScheduleTable.toDate, fromDate),
    toDate === undefined ? undefined : lte(doctorCustomScheduleTable.fromDate, toDate)
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select(customScheduleColumns)
      .from(doctorCustomScheduleTable)
      .where(whereClause)
      .orderBy(
        asc(doctorCustomScheduleTable.fromDate),
        asc(doctorCustomScheduleTable.doctorId),
        asc(doctorCustomScheduleTable.id)
      )
      .limit(limit)
      .offset((page - 1) * limit),
    db.select({ total: count() }).from(doctorCustomScheduleTable).where(whereClause),
  ]);

  return { data: await withRotaDetails(rows, tenantId), total };
}

async function insertCustomSchedule(
  tx: ScheduleTransaction,
  {
    type,
    reason,
    toDate,
    rotaIds,
    tenantId,
    doctorId,
    fromDate,
  }: Omit<CreateDoctorCustomScheduleData, 'reason'> & { reason?: string | null }
) {
  const [created] = await tx
    .insert(doctorCustomScheduleTable)
    .values({ type, reason, toDate, tenantId, doctorId, fromDate })
    .returning({ id: doctorCustomScheduleTable.id });

  await insertRotaLinks(tx, { rotaIds, tenantId, customScheduleId: created.id });

  return created.id;
}

async function insertRotaLinks(
  tx: ScheduleTransaction,
  {
    rotaIds,
    tenantId,
    customScheduleId,
  }: { rotaIds: number[]; tenantId: string; customScheduleId: number }
) {
  if (rotaIds.length === 0) {
    return;
  }

  await tx.insert(doctorCustomScheduleRotaTable).values(
    rotaIds.map((doctorRotaId) => ({
      tenantId,
      doctorRotaId,
      doctorCustomScheduleId: customScheduleId,
    }))
  );
}

async function getRotaIds(tx: ScheduleTransaction, customScheduleId: number, tenantId: string) {
  const links = await tx
    .select({ doctorRotaId: doctorCustomScheduleRotaTable.doctorRotaId })
    .from(doctorCustomScheduleRotaTable)
    .where(activeRotaLinks(customScheduleId, tenantId));

  return links.map((link) => link.doctorRotaId);
}

async function removeCustomSchedule(tx: ScheduleTransaction, id: number, tenantId: string) {
  const now = new Date();
  const removed = { isDeleted: true, deletedOn: now, modifiedOn: now };

  await tx.update(doctorCustomScheduleTable).set(removed).where(activeCustomSchedule(id, tenantId));
  await tx.update(doctorCustomScheduleRotaTable).set(removed).where(activeRotaLinks(id, tenantId));
}

async function changeDates(
  tx: ScheduleTransaction,
  id: number,
  tenantId: string,
  dates: { toDate?: string; fromDate?: string }
) {
  await tx
    .update(doctorCustomScheduleTable)
    .set({ ...dates, modifiedOn: new Date() })
    .where(activeCustomSchedule(id, tenantId));
}

/** Frees a period of the Doctor's other Custom Schedules by shortening, splitting or removing. */
async function clearPeriod(
  tx: ScheduleTransaction,
  {
    toDate,
    tenantId,
    doctorId,
    fromDate,
    excludeId,
  }: {
    toDate: string;
    tenantId: string;
    doctorId: number;
    fromDate: string;
    excludeId?: number;
  }
) {
  const overlapping = await tx
    .select(customScheduleColumns)
    .from(doctorCustomScheduleTable)
    .where(
      and(
        eq(doctorCustomScheduleTable.tenantId, tenantId),
        eq(doctorCustomScheduleTable.doctorId, doctorId),
        eq(doctorCustomScheduleTable.isDeleted, false),
        lte(doctorCustomScheduleTable.fromDate, toDate),
        gte(doctorCustomScheduleTable.toDate, fromDate),
        excludeId === undefined ? undefined : ne(doctorCustomScheduleTable.id, excludeId)
      )
    )
    .for('update');

  for (const existing of overlapping) {
    const startsBefore = existing.fromDate < fromDate;
    const endsAfter = existing.toDate > toDate;

    if (startsBefore && endsAfter) {
      await insertCustomSchedule(tx, {
        ...existing,
        rotaIds: await getRotaIds(tx, existing.id, tenantId),
        fromDate: addDays(toDate, 1),
      });
    }

    if (startsBefore) {
      await changeDates(tx, existing.id, tenantId, { toDate: addDays(fromDate, -1) });
    } else if (endsAfter) {
      await changeDates(tx, existing.id, tenantId, { fromDate: addDays(toDate, 1) });
    } else {
      await removeCustomSchedule(tx, existing.id, tenantId);
    }
  }
}

async function readSaved(id: number, tenantId: string) {
  const saved = await getDoctorCustomScheduleById(id, tenantId);

  if (!saved) {
    throw new Error('Saved Doctor Custom Schedule could not be read');
  }

  return saved;
}

/** The new Custom Schedule takes its dates from any other the Doctor already has. */
async function createDoctorCustomSchedule(
  data: CreateDoctorCustomScheduleData
): Promise<DoctorCustomSchedule> {
  const id = await db.transaction(async (tx) => {
    await lockDoctorScheduleScope(tx, data.tenantId, data.doctorId);
    await clearPeriod(tx, data);

    return insertCustomSchedule(tx, data);
  });

  return readSaved(id, data.tenantId);
}

async function updateDoctorCustomSchedule(
  data: UpdateDoctorCustomScheduleData
): Promise<DoctorCustomSchedule | undefined> {
  const { id, type, today, reason, toDate, rotaIds, tenantId, doctorId, fromDate } = data;
  const updated = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ doctorId: doctorCustomScheduleTable.doctorId })
      .from(doctorCustomScheduleTable)
      .where(activeCustomSchedule(id, tenantId))
      .limit(1);

    if (!current) {
      return false;
    }

    // Always in the same order, so two edits that swap Doctors cannot wait on each other.
    for (const lockedDoctorId of [...new Set([current.doctorId, doctorId])].sort((a, b) => a - b)) {
      await lockDoctorScheduleScope(tx, tenantId, lockedDoctorId);
    }

    const [existing] = await tx
      .select(customScheduleColumns)
      .from(doctorCustomScheduleTable)
      .where(activeCustomSchedule(id, tenantId))
      .for('update')
      .limit(1);

    if (!existing) {
      return false;
    }

    if (existing.fromDate < today) {
      await insertCustomSchedule(tx, {
        ...existing,
        rotaIds: await getRotaIds(tx, id, tenantId),
        toDate: addDays(today, -1),
      });
    }

    await clearPeriod(tx, { toDate, tenantId, doctorId, fromDate, excludeId: id });
    await tx
      .update(doctorCustomScheduleTable)
      .set({ type, toDate, doctorId, fromDate, reason: reason ?? null, modifiedOn: new Date() })
      .where(activeCustomSchedule(id, tenantId));

    const now = new Date();
    await tx
      .update(doctorCustomScheduleRotaTable)
      .set({ isDeleted: true, deletedOn: now, modifiedOn: now })
      .where(activeRotaLinks(id, tenantId));
    await insertRotaLinks(tx, { rotaIds, tenantId, customScheduleId: id });

    return true;
  });

  return updated ? readSaved(id, tenantId) : undefined;
}

/** Removes today onwards; days already worked under the Custom Schedule stay on record. */
async function deleteDoctorCustomSchedule({
  id,
  today,
  tenantId,
}: DeleteDoctorCustomScheduleData): Promise<DoctorCustomSchedule | undefined> {
  const existing = await getDoctorCustomScheduleById(id, tenantId);

  if (!existing) {
    return undefined;
  }

  return db.transaction(async (tx) => {
    await lockDoctorScheduleScope(tx, tenantId, existing.doctorId);

    const [current] = await tx
      .select({ fromDate: doctorCustomScheduleTable.fromDate })
      .from(doctorCustomScheduleTable)
      .where(activeCustomSchedule(id, tenantId))
      .for('update')
      .limit(1);

    if (!current) {
      return undefined;
    }

    if (current.fromDate < today) {
      await changeDates(tx, id, tenantId, { toDate: addDays(today, -1) });
    } else {
      await removeCustomSchedule(tx, id, tenantId);
    }

    return existing;
  });
}

export const doctorCustomScheduleRepository = {
  getDoctorCustomSchedules,
  createDoctorCustomSchedule,
  deleteDoctorCustomSchedule,
  updateDoctorCustomSchedule,
  getDoctorCustomScheduleById,
};
