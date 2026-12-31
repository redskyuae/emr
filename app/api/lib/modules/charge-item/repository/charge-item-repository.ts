import { and, asc, count, eq, ilike, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { chargeItem as chargeItemTable } from '@/app/db/schema/charge-item';
import { treatment as treatmentTable } from '@/app/db/schema/treatment';
import { TreatmentLinkConflictError } from '../errors/treatment-link-conflict-error';
import type { TreatmentSummary } from '../../treatment/schemas/treatment-schema';
import {
  MAX_LINKED_TREATMENTS,
  TREATMENTS_NEED_PROCEDURE,
  tooManyTreatmentsError,
} from '../schemas/charge-item-schema';
import type {
  ChargeItem,
  ChargeItemListParams,
  CreateChargeItemData,
  CreateChargeItemInput,
  UpdateChargeItemData,
} from '../schemas/charge-item-schema';
import type { VisitChargeItemSeed } from '../seed-data';

// Rows per INSERT, to stay under the Postgres bind-parameter limit.
const IMPORT_CHUNK_SIZE = 500;

async function seedDefaultVisitChargeItems(
  tenantId: string,
  defaults: readonly VisitChargeItemSeed[]
) {
  for (const item of defaults) {
    // Include soft-deleted rows: removing a default must not resurrect it on retry.
    const [existing] = await db
      .select({ id: chargeItemTable.id })
      .from(chargeItemTable)
      .where(
        and(
          eq(chargeItemTable.tenantId, tenantId),
          or(
            sql`lower(${chargeItemTable.code}) = ${item.code.toLowerCase()}`,
            sql`lower(${chargeItemTable.name}) = ${item.name.toLowerCase()}`,
            eq(chargeItemTable.visitChargeKind, item.visitChargeKind)
          )
        )
      )
      .limit(1);
    if (existing) continue;

    await db
      .insert(chargeItemTable)
      .values({ tenantId, ...item, isActive: true })
      .onConflictDoNothing();
  }
}

const chargeItemColumns = {
  id: chargeItemTable.id,
  name: chargeItemTable.name,
  code: chargeItemTable.code,
  tenantId: chargeItemTable.tenantId,
  codeType: chargeItemTable.codeType,
  category: chargeItemTable.category,
  unitPrice: chargeItemTable.unitPrice,
  freeFollowUpEligible: chargeItemTable.freeFollowUpEligible,
  effectiveDate: chargeItemTable.effectiveDate,
  visitChargeKind: chargeItemTable.visitChargeKind,
  isActive: chargeItemTable.isActive,
  description: chargeItemTable.description,
  createdOn: chargeItemTable.createdOn,
  modifiedOn: chargeItemTable.modifiedOn,
};

type Executor = Pick<typeof db, 'select' | 'insert' | 'update'>;
type ChargeItemRow = Omit<ChargeItem, 'treatments'>;

// Attaches the Treatments each Charge Item prices, in one query for the whole page.
async function withTreatments(
  rows: ChargeItemRow[],
  tenantId: string,
  executor: Executor = db
): Promise<ChargeItem[]> {
  if (rows.length === 0) {
    return [];
  }

  const linkedTreatments = await executor
    .select({
      id: treatmentTable.id,
      name: treatmentTable.name,
      code: treatmentTable.code,
      chargeItemId: treatmentTable.chargeItemId,
    })
    .from(treatmentTable)
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.isDeleted, false),
        inArray(
          treatmentTable.chargeItemId,
          rows.map((row) => row.id)
        )
      )
    )
    .orderBy(asc(treatmentTable.name), asc(treatmentTable.id));

  const treatmentsByChargeItem = new Map<number | null, TreatmentSummary[]>();

  for (const { chargeItemId, ...summary } of linkedTreatments) {
    treatmentsByChargeItem.set(chargeItemId, [
      ...(treatmentsByChargeItem.get(chargeItemId) ?? []),
      summary,
    ]);
  }

  return rows.map((row) => ({ ...row, treatments: treatmentsByChargeItem.get(row.id) ?? [] }));
}

// Makes treatmentIds (without repeats) the exact set this Charge Item prices. A Treatment priced by
// another Charge Item is never taken over: the validator reports it first, and one that was claimed
// or removed since then throws here, so the caller's transaction rolls back the whole save.
async function replaceTreatmentLinks(
  executor: Executor,
  chargeItemId: number,
  tenantId: string,
  treatmentIds: number[]
) {
  const modifiedOn = new Date();

  await executor
    .update(treatmentTable)
    .set({ chargeItemId: null, modifiedOn })
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.chargeItemId, chargeItemId),
        treatmentIds.length > 0
          ? sql`${treatmentTable.id} not in (${sql.join(
              treatmentIds.map((id) => sql`${id}`),
              sql`, `
            )})`
          : undefined
      )
    );

  if (treatmentIds.length === 0) {
    return;
  }

  await executor
    .update(treatmentTable)
    .set({ chargeItemId, modifiedOn })
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.isDeleted, false),
        inArray(treatmentTable.id, treatmentIds),
        isNull(treatmentTable.chargeItemId)
      )
    );

  const [{ linked }] = await executor
    .select({ linked: count() })
    .from(treatmentTable)
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.isDeleted, false),
        eq(treatmentTable.chargeItemId, chargeItemId),
        inArray(treatmentTable.id, treatmentIds)
      )
    );

  if (linked !== treatmentIds.length) {
    throw new TreatmentLinkConflictError();
  }
}

function toInsertValues(data: CreateChargeItemData) {
  return {
    tenantId: data.tenantId,
    name: data.name,
    code: data.code,
    codeType: data.codeType,
    category: data.category,
    unitPrice: data.unitPrice,
    freeFollowUpEligible: data.freeFollowUpEligible,
    effectiveDate: data.effectiveDate ?? null,
    visitChargeKind: data.visitChargeKind ?? null,
    description: data.description ?? null,
    isActive: data.isActive,
  };
}

async function createChargeItem(data: CreateChargeItemData): Promise<ChargeItem> {
  return db.transaction(async (tx) => {
    const [createdChargeItem] = await tx
      .insert(chargeItemTable)
      .values(toInsertValues(data))
      .returning(chargeItemColumns);

    if (data.treatmentIds?.length) {
      await replaceTreatmentLinks(tx, createdChargeItem.id, data.tenantId, data.treatmentIds);
    }

    const [chargeItem] = await withTreatments([createdChargeItem], data.tenantId, tx);

    return chargeItem;
  });
}

// Creates every row or none. A Procedure Charge Item is linked to the Treatments that share its
// code and have no Charge Item yet, so an imported price list prices them without manual work.
async function importChargeItems(tenantId: string, items: CreateChargeItemInput[]) {
  return db.transaction(async (tx) => {
    let linkedTreatments = 0;

    for (let start = 0; start < items.length; start += IMPORT_CHUNK_SIZE) {
      const chunk = items.slice(start, start + IMPORT_CHUNK_SIZE);
      const created = await tx
        .insert(chargeItemTable)
        .values(chunk.map((item) => toInsertValues({ ...item, tenantId })))
        .returning({ id: chargeItemTable.id });

      const linked = await tx
        .update(treatmentTable)
        .set({ chargeItemId: chargeItemTable.id, modifiedOn: new Date() })
        .from(chargeItemTable)
        .where(
          and(
            eq(treatmentTable.tenantId, tenantId),
            eq(treatmentTable.isDeleted, false),
            isNull(treatmentTable.chargeItemId),
            eq(chargeItemTable.tenantId, tenantId),
            eq(chargeItemTable.category, 'PROCEDURE'),
            sql`lower(${chargeItemTable.code}) = lower(${treatmentTable.code})`,
            inArray(
              chargeItemTable.id,
              created.map((row) => row.id)
            )
          )
        )
        .returning({ code: chargeItemTable.code });

      // The validator checks this first. It is repeated on what was really linked, because more
      // Treatments may have become unpriced in between.
      const linkedByCode = new Map<string, number>();
      for (const { code } of linked) {
        linkedByCode.set(code, (linkedByCode.get(code) ?? 0) + 1);
      }
      for (const [code, total] of linkedByCode) {
        if (total > MAX_LINKED_TREATMENTS) {
          throw new TreatmentLinkConflictError(tooManyTreatmentsError(code, total));
        }
      }

      linkedTreatments += linked.length;
    }

    return { created: items.length, linkedTreatments };
  });
}

async function updateChargeItem(
  id: number,
  data: UpdateChargeItemData
): Promise<ChargeItem | undefined> {
  return db.transaction(async (tx) => {
    const [updatedChargeItem] = await tx
      .update(chargeItemTable)
      .set({
        name: data.name,
        code: data.code,
        codeType: data.codeType,
        category: data.category,
        unitPrice: data.unitPrice,
        freeFollowUpEligible: data.freeFollowUpEligible,
        effectiveDate: data.effectiveDate,
        visitChargeKind: data.visitChargeKind,
        description: data.description ?? null,
        isActive: data.isActive,
        modifiedOn: new Date(),
      })
      .where(
        and(
          eq(chargeItemTable.id, id),
          eq(chargeItemTable.tenantId, data.tenantId),
          eq(chargeItemTable.isDeleted, false)
        )
      )
      .returning(chargeItemColumns);

    if (!updatedChargeItem) {
      return undefined;
    }

    if (data.treatmentIds) {
      await replaceTreatmentLinks(tx, id, data.tenantId, data.treatmentIds);
    }

    const [chargeItem] = await withTreatments([updatedChargeItem], data.tenantId, tx);

    // The validator checks this first. It is repeated under the row lock taken by the update above,
    // because another save may have linked a Treatment in between.
    if (chargeItem.category !== 'PROCEDURE' && chargeItem.treatments.length > 0) {
      throw new TreatmentLinkConflictError(TREATMENTS_NEED_PROCEDURE);
    }

    return chargeItem;
  });
}

// Deleting a Charge Item also releases its Treatments, so another one can price them.
async function deleteChargeItem(id: number, tenantId: string): Promise<ChargeItem | undefined> {
  return db.transaction(async (tx) => {
    const deletedOn = new Date();

    const [deletedChargeItem] = await tx
      .update(chargeItemTable)
      .set({
        isDeleted: true,
        modifiedOn: deletedOn,
        deletedOn,
      })
      .where(
        and(
          eq(chargeItemTable.id, id),
          eq(chargeItemTable.tenantId, tenantId),
          eq(chargeItemTable.isDeleted, false)
        )
      )
      .returning(chargeItemColumns);

    if (!deletedChargeItem) {
      return undefined;
    }

    await replaceTreatmentLinks(tx, id, tenantId, []);

    return { ...deletedChargeItem, treatments: [] };
  });
}

async function getChargeItemById(id: number, tenantId: string): Promise<ChargeItem | undefined> {
  const rows = await db
    .select(chargeItemColumns)
    .from(chargeItemTable)
    .where(
      and(
        eq(chargeItemTable.id, id),
        eq(chargeItemTable.tenantId, tenantId),
        eq(chargeItemTable.isDeleted, false)
      )
    )
    .limit(1);

  const [chargeItem] = await withTreatments(rows, tenantId);

  return chargeItem;
}

// What Check-in can offer without a search: every Consultation, plus the Procedures marked as a
// Treatment Session (or named as one, for items created before that designation existed).
const offeredAtCheckIn = or(
  isNotNull(chargeItemTable.visitChargeKind),
  eq(chargeItemTable.category, 'CONSULTATION'),
  and(
    eq(chargeItemTable.category, 'PROCEDURE'),
    or(ilike(chargeItemTable.name, '%session%'), ilike(chargeItemTable.code, '%session%'))
  )
);

async function getChargeItems({
  tenantId,
  page = 1,
  limit = 10,
  query,
  category,
  isActive,
  forVisit,
  treatmentId,
}: ChargeItemListParams) {
  const offset = (page - 1) * limit;
  const trimmedQuery = query?.trim();
  const searchCondition = trimmedQuery
    ? or(
        ilike(chargeItemTable.name, `%${trimmedQuery}%`),
        ilike(chargeItemTable.code, `%${trimmedQuery}%`)
      )
    : undefined;
  const whereClause = and(
    eq(chargeItemTable.tenantId, tenantId),
    eq(chargeItemTable.isDeleted, false),
    category ? eq(chargeItemTable.category, category) : undefined,
    isActive === undefined ? undefined : eq(chargeItemTable.isActive, isActive),
    forVisit ? offeredAtCheckIn : undefined,
    treatmentId
      ? inArray(
          chargeItemTable.id,
          db
            .select({ id: treatmentTable.chargeItemId })
            .from(treatmentTable)
            .where(
              and(
                eq(treatmentTable.id, treatmentId),
                eq(treatmentTable.tenantId, tenantId),
                eq(treatmentTable.isDeleted, false)
              )
            )
        )
      : undefined,
    searchCondition
  );

  const [rows, [{ total }]] = await Promise.all([
    db
      .select(chargeItemColumns)
      .from(chargeItemTable)
      .where(whereClause)
      .orderBy(asc(chargeItemTable.name), asc(chargeItemTable.id))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(chargeItemTable).where(whereClause),
  ]);

  return { data: await withTreatments(rows, tenantId), total };
}

async function findActiveByName(
  tenantId: string,
  name: string,
  { excludeId }: { excludeId?: number } = {}
): Promise<ChargeItemRow | undefined> {
  const [chargeItem] = await db
    .select(chargeItemColumns)
    .from(chargeItemTable)
    .where(
      and(
        eq(chargeItemTable.tenantId, tenantId),
        eq(chargeItemTable.isDeleted, false),
        sql`lower(${chargeItemTable.name}) = ${name.toLowerCase()}`,
        excludeId ? ne(chargeItemTable.id, excludeId) : undefined
      )
    )
    .limit(1);

  return chargeItem;
}

async function findActiveByCode(
  tenantId: string,
  code: string,
  { excludeId }: { excludeId?: number } = {}
): Promise<ChargeItemRow | undefined> {
  const [chargeItem] = await db
    .select(chargeItemColumns)
    .from(chargeItemTable)
    .where(
      and(
        eq(chargeItemTable.tenantId, tenantId),
        eq(chargeItemTable.isDeleted, false),
        sql`lower(${chargeItemTable.code}) = ${code.toLowerCase()}`,
        excludeId ? ne(chargeItemTable.id, excludeId) : undefined
      )
    )
    .limit(1);

  return chargeItem;
}

// Which of these names and codes (compared case-insensitively) the Tenant already uses.
async function findTakenNamesAndCodes(tenantId: string, names: string[], codes: string[]) {
  if (names.length === 0) {
    return [];
  }

  return db
    .select({ name: chargeItemTable.name, code: chargeItemTable.code })
    .from(chargeItemTable)
    .where(
      and(
        eq(chargeItemTable.tenantId, tenantId),
        eq(chargeItemTable.isDeleted, false),
        or(
          inArray(
            sql`lower(${chargeItemTable.name})`,
            names.map((name) => name.toLowerCase())
          ),
          inArray(
            sql`lower(${chargeItemTable.code})`,
            codes.map((code) => code.toLowerCase())
          )
        )
      )
    );
}

// The requested Treatments that exist in the Tenant, with the Charge Item pricing each today.
async function findTreatmentLinks(tenantId: string, treatmentIds: number[]) {
  if (treatmentIds.length === 0) {
    return [];
  }

  return db
    .select({
      id: treatmentTable.id,
      name: treatmentTable.name,
      chargeItemId: treatmentTable.chargeItemId,
    })
    .from(treatmentTable)
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.isDeleted, false),
        inArray(treatmentTable.id, treatmentIds)
      )
    );
}

// How many Treatments without a Charge Item share each code (codes in lower case).
async function countUnpricedTreatmentsByCode(tenantId: string, codes: string[]) {
  if (codes.length === 0) {
    return new Map<string, number>();
  }

  const code = sql<string>`lower(${treatmentTable.code})`;
  const rows = await db
    .select({ code, total: count() })
    .from(treatmentTable)
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.isDeleted, false),
        isNull(treatmentTable.chargeItemId),
        inArray(
          code,
          codes.map((value) => value.toLowerCase())
        )
      )
    )
    .groupBy(code);

  return new Map(rows.map((row) => [row.code, row.total]));
}

export const chargeItemRepository = {
  seedDefaultVisitChargeItems,
  getChargeItems,
  findActiveByCode,
  findActiveByName,
  createChargeItem,
  updateChargeItem,
  deleteChargeItem,
  importChargeItems,
  getChargeItemById,
  findTreatmentLinks,
  findTakenNamesAndCodes,
  countUnpricedTreatmentsByCode,
};
