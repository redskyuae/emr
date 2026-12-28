import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';
import { expect, vi } from 'vitest';

import { db } from '@/app/db';
import { member, organization, user } from '@/app/db/schema/auth';
import { permission as permissionTable } from '@/app/db/schema/permission';

// Tenant-scoped tables (role, staff_profile, ...) carry a `tenantId` FK to the
// BetterAuth `organization` table, so integration tests must seed an org row for
// each tenant id they use before inserting tenant-scoped data.
export async function seedOrganization(id: string) {
  await db
    .insert(organization)
    .values({ id, name: id, slug: id, createdAt: new Date() })
    .onConflictDoNothing();
}

export async function createTestUser(
  overrides: { id?: string; name?: string; email?: string } = {}
) {
  const id = overrides.id ?? randomUUID();
  const [created] = await db
    .insert(user)
    .values({
      id,
      name: overrides.name ?? 'Test User',
      email: overrides.email ?? `${id}@example.com`,
      emailVerified: true,
    })
    .returning();
  return created!;
}

export async function addOrganizationMember(organizationId: string, userId: string, role: string) {
  const [created] = await db
    .insert(member)
    .values({ id: randomUUID(), organizationId, userId, role, createdAt: new Date() })
    .returning();
  return created!;
}

// The permission catalogue has no public deactivate/update API — it is only ever
// seeded and read — so tests that need an inactive row to assert filtering behavior
// must reach past the repository. Centralized here to avoid duplicating the raw
// Drizzle write across every module that needs this fixture.
export async function deactivatePermission(id: number) {
  await db.update(permissionTable).set({ isActive: false }).where(eq(permissionTable.id, id));
}

/** Waits until another session's query is blocked on a lock, so a race starts in a known order. */
export async function waitForBlockedQuery() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await db.execute(
      sql`select 1 from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and pid <> pg_backend_pid()`
    );

    if (result.rows.length > 0) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('No query became blocked on a lock.');
}

/** Waits until another connection is blocked by a lock this transaction holds. */
export async function waitUntilBlocking(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0]
): Promise<void> {
  const {
    rows: [{ pid }],
  } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);

  await vi.waitFor(
    async () => {
      const { rows } = await db.execute(
        sql`select pid from pg_stat_activity where ${pid}::int = any(pg_blocking_pids(pid))`
      );
      expect(rows).toHaveLength(1);
    },
    { timeout: 10_000, interval: 100 }
  );
}
