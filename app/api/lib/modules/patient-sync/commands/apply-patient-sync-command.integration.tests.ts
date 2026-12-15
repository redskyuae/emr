import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { patient as patientTable } from '@/app/db/schema/patient';
import { seedOrganization, waitForBlockedQuery } from '@/test/helpers';
import { allocatePatientMrn } from '../../patient/repository/patient-mrn';
import { applyPatientSyncCommand } from './apply-patient-sync-command';

const tenantA = 'tenant-a-test';
const context = { tenantId: tenantA, timeZone: 'Asia/Dubai' };

function message(mrn: string) {
  return {
    sourceId: 4512,
    sourceVersion: 1,
    hash: '1'.repeat(64),
    operation: 'upsert',
    mergedIntoSourceId: null,
    data: {
      mrn,
      tempMrn: null,
      firstName: 'Asha',
      lastName: 'Rao',
      mobile: '0501234567',
      isVip: false,
      isActive: true,
    },
  };
}

beforeEach(async () => {
  await seedOrganization(tenantA);
});

describe('applyPatientSyncCommand concurrency', () => {
  it('should take over a Patient registered under the MRN while the message was being applied', async () => {
    let synced: ReturnType<typeof applyPatientSyncCommand> | undefined;

    const registeredId = await db.transaction(async (tx) => {
      const mrn = await allocatePatientMrn(tx, tenantA);
      const [registered] = await tx
        .insert(patientTable)
        .values({ tenantId: tenantA, mrn, firstName: 'Asha', lastName: 'Rao', phone: '0501234567' })
        .returning({ id: patientTable.id });

      // The sync validates before this registration commits, so it plans to create the
      // Patient, then waits for the MRN lock the registration holds.
      synced = applyPatientSyncCommand(message(mrn), context);
      synced.catch(() => undefined);
      await waitForBlockedQuery();

      return registered.id;
    });

    expect(await synced).toEqual({
      success: true,
      data: { outcome: 'updated', sourceId: 4512, patientId: registeredId, mrn: 'MRN-1001' },
    });
    const rows = await db.select().from(patientTable).where(eq(patientTable.tenantId, tenantA));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: registeredId, sourceId: 4512, sourceVersion: 1 });
  });
});
