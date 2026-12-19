import { readFile } from 'node:fs/promises';

import { inArray, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { permissionRepository } from '@/app/api/lib/modules/permission/repository/permission-repository';
import { permissionSeedData } from '@/app/api/lib/modules/permission/seed-data';
import { rolePermissionRepository } from '@/app/api/lib/modules/role-permission/repository/role-permission-repository';
import { roleRepository } from '@/app/api/lib/modules/role/repository/role-repository';
import { db } from '@/app/db';
import { permission as permissionTable } from '@/app/db/schema/permission';
import { seedOrganization } from '@/test/helpers';

const tenantId = 'tenant-appointment-edit-delete-permission-test';
const newPermissions = ['appointment:update', 'appointment:delete'];

async function executeMigration() {
  const migration = await readFile(
    new URL('./0094_appointment_edit_delete_permissions.sql', import.meta.url),
    'utf8'
  );

  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim()) {
      await db.execute(sql.raw(statement));
    }
  }
}

async function createCustomRole(code: string, permissionName: string) {
  const role = await roleRepository.createRole(tenantId, {
    code,
    name: `Custom ${code}`,
    description: undefined,
  });
  if (!role) throw new Error(`${code} role was not created`);

  const permissions = await db
    .select({ id: permissionTable.id })
    .from(permissionTable)
    .where(inArray(permissionTable.name, [permissionName]));
  await rolePermissionRepository.assignPermissions(
    role.id,
    tenantId,
    permissions.map(({ id }) => id)
  );

  return role;
}

async function getNewPermissions(roleId: number) {
  const assigned = await rolePermissionRepository.getAssignedPermissionsByRole(roleId, tenantId);

  return assigned.map(({ name }) => name).filter((name) => newPermissions.includes(name));
}

describe('0094 Appointment edit and delete permissions migration', () => {
  it('should grant editing to Roles that book and deleting to the Tenant Admin only', async () => {
    await permissionRepository.seedPermissionCatalogue();
    await seedOrganization(tenantId);
    const systemRoles = await roleRepository.seedSystemRolesForTenant(tenantId);
    await rolePermissionRepository.seedDefaultPermissionsForSystemRoles(tenantId, systemRoles);
    const booker = await createCustomRole('BOOKER', 'appointment:create');
    const reader = await createCustomRole('READER', 'appointment:read');
    // An existing Tenant was onboarded before these Permissions existed.
    await db.delete(permissionTable).where(inArray(permissionTable.name, newPermissions));

    await executeMigration();
    await executeMigration();

    const systemRoleId = (code: string) => systemRoles.find((role) => role.code === code)!.id;

    expect((await getNewPermissions(systemRoleId('TENANT_ADMIN'))).sort()).toEqual(
      [...newPermissions].sort()
    );
    expect(await getNewPermissions(systemRoleId('DOCTOR'))).toEqual(['appointment:update']);
    expect(await getNewPermissions(systemRoleId('THERAPIST'))).toEqual([]);
    expect(await getNewPermissions(booker.id)).toEqual(['appointment:update']);
    expect(await getNewPermissions(reader.id)).toEqual([]);

    const rows = await db
      .select({ name: permissionTable.name, description: permissionTable.description })
      .from(permissionTable)
      .where(inArray(permissionTable.name, newPermissions));
    expect(rows).toEqual(
      expect.arrayContaining(
        permissionSeedData
          .filter(({ name }) => newPermissions.includes(name))
          .map(({ name, description }) => ({ name, description }))
      )
    );
  });
});
