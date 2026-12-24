import { readFile } from 'node:fs/promises';

import { inArray, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { permissionRepository } from '@/app/api/lib/modules/permission/repository/permission-repository';
import { rolePermissionRepository } from '@/app/api/lib/modules/role-permission/repository/role-permission-repository';
import { roleRepository } from '@/app/api/lib/modules/role/repository/role-repository';
import { db } from '@/app/db';
import { permission as permissionTable } from '@/app/db/schema/permission';
import { seedOrganization } from '@/test/helpers';

const tenantId = 'tenant-appointment-edit-delete-test';
const names = ['appointment:update', 'appointment:delete'];

async function executeMigration() {
  const file = new URL('./0098_appointment_edit_delete_permissions.sql', import.meta.url);
  const migration = await readFile(file, 'utf8');

  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim()) await db.execute(sql.raw(statement));
  }
}

describe('0098 Appointment edit and delete permissions migration', () => {
  it('should let Roles that book edit, and only the Tenant Admin delete', async () => {
    await permissionRepository.seedPermissionCatalogue();
    await seedOrganization(tenantId);
    const roles = await roleRepository.seedSystemRolesForTenant(tenantId);
    await rolePermissionRepository.seedDefaultPermissionsForSystemRoles(tenantId, roles);
    const seeded = await db
      .select({ name: permissionTable.name, description: permissionTable.description })
      .from(permissionTable)
      .where(inArray(permissionTable.name, names));
    await db.delete(permissionTable).where(inArray(permissionTable.name, names));

    await executeMigration();
    await executeMigration();

    const migrated = await db
      .select({ name: permissionTable.name, description: permissionTable.description })
      .from(permissionTable)
      .where(inArray(permissionTable.name, names));
    expect(migrated).toHaveLength(2);
    expect(migrated).toEqual(expect.arrayContaining(seeded));

    const granted: Record<string, string[]> = {};
    for (const role of roles) {
      const assigned = await rolePermissionRepository.getAssignedPermissionsByRole(
        role.id,
        tenantId
      );
      granted[role.code] = assigned.map(({ name }) => name).filter((name) => names.includes(name));
    }

    expect(granted).toMatchObject({
      NURSE: [],
      THERAPIST: [],
      DOCTOR: ['appointment:update'],
      TENANT_ADMIN: ['appointment:delete', 'appointment:update'],
    });
  });
});
