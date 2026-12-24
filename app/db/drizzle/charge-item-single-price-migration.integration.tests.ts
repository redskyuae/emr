import { readFile } from 'node:fs/promises';

import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { chargeItem as chargeItemTable } from '@/app/db/schema/charge-item';
import { seedOrganization } from '@/test/helpers';

const tenantId = 'tenant-charge-item-price-migration-test';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

class Rollback extends Error {}

async function executeMigration(tx: Transaction) {
  const migration = await readFile(
    new URL('./0097_charge_item_single_price.sql', import.meta.url),
    'utf8'
  );

  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim()) {
      await tx.execute(sql.raw(statement));
    }
  }
}

// The test drops a column, so everything it does is rolled back.
async function inRolledBackTransaction(run: (tx: Transaction) => Promise<void>) {
  await db
    .transaction(async (tx) => {
      await run(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) {
        throw error;
      }
    });
}

async function readPrices(tx: Transaction) {
  const rows = await tx
    .select({ code: chargeItemTable.code, unitPrice: chargeItemTable.unitPrice })
    .from(chargeItemTable)
    .where(eq(chargeItemTable.tenantId, tenantId));

  return Object.fromEntries(rows.map(({ code, unitPrice }) => [code, unitPrice]));
}

describe('0097 charge item single price migration', () => {
  it('should copy the Cash Price once and keep prices changed before a second run', async () => {
    await seedOrganization(tenantId);

    await inRolledBackTransaction(async (tx) => {
      await tx.execute(sql`alter table "treatment" drop column "charge_item_id"`);
      await tx.insert(chargeItemTable).values([
        { tenantId, code: 'CASH', name: 'With Cash Price', unitPrice: 200, cashPrice: 150 },
        { tenantId, code: 'STANDARD', name: 'Without Cash Price', unitPrice: 80 },
      ]);

      await executeMigration(tx);
      expect(await readPrices(tx)).toEqual({ CASH: 150, STANDARD: 80 });

      await tx
        .update(chargeItemTable)
        .set({ unitPrice: 175 })
        .where(eq(chargeItemTable.code, 'CASH'));

      await executeMigration(tx);
      expect(await readPrices(tx)).toEqual({ CASH: 175, STANDARD: 80 });

      const restored = await tx.execute(sql`
        select 1 from pg_indexes where indexname = 'treatment_charge_item_idx'
        union all
        select 1 from pg_constraint where conname = 'treatment_charge_item_id_charge_item_id_fk'
      `);
      expect(restored.rows).toHaveLength(2);
    });
  });
});
