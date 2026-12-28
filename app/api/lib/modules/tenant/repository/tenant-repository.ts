import { and, eq, ne, sql } from 'drizzle-orm';
import { DEFAULT_TENANT_TIME_ZONE } from '@/lib/tenant-time-zone';

import { db } from '@/app/db';
import { member, organization } from '@/app/db/schema/auth';
import type { Tenant, TenantMembership, UpdateTenantInput } from '../schemas/tenant-schema';

const tenantColumns = {
  id: organization.id,
  name: organization.name,
  slug: organization.slug,
  logo: organization.logo,
  metadata: organization.metadata,
  createdAt: organization.createdAt,
};

const membershipColumns = {
  id: member.id,
  role: member.role,
  userId: member.userId,
  tenantId: member.organizationId,
};

type TenantRow = typeof organization.$inferSelect;

function parseMetadata(metadata: string | null) {
  if (!metadata) {
    return {};
  }

  try {
    const parsed = JSON.parse(metadata) as unknown;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isActiveTenant(metadata: string | null) {
  return parseMetadata(metadata).isActive !== false;
}

function isOnboardedTenant(metadata: string | null) {
  return typeof parseMetadata(metadata).onboardedAt === 'string';
}

function tenantTimeZone(metadata: string | null) {
  const timeZone = parseMetadata(metadata).timeZone;
  return typeof timeZone === 'string' ? timeZone : DEFAULT_TENANT_TIME_ZONE;
}

function toTenant(
  row: Pick<TenantRow, 'id' | 'name' | 'slug' | 'logo' | 'metadata' | 'createdAt'>
) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logo: row.logo,
    createdAt: row.createdAt,
    timeZone: tenantTimeZone(row.metadata),
    isActive: isActiveTenant(row.metadata),
    isOnboarded: isOnboardedTenant(row.metadata),
  } satisfies Tenant;
}

function hasOwnerRole(role: string) {
  return role
    .split(',')
    .map((value) => value.trim())
    .includes('owner');
}

async function getTenantById(id: string): Promise<Tenant | undefined> {
  const [tenant] = await db
    .select(tenantColumns)
    .from(organization)
    .where(eq(organization.id, id))
    .limit(1);

  return tenant ? toTenant(tenant) : undefined;
}

/**
 * Every active Tenant's id and time zone, for scheduled jobs that work through the Tenants one by
 * one. Never return it from an API: Tenants must not learn of each other.
 */
async function getActiveTenantTimeZones(): Promise<Array<Pick<Tenant, 'id' | 'timeZone'>>> {
  const rows = await db
    .select({ id: organization.id, metadata: organization.metadata })
    .from(organization)
    .orderBy(organization.id);

  return rows
    .filter(({ metadata }) => isActiveTenant(metadata))
    .map(({ id, metadata }) => ({ id, timeZone: tenantTimeZone(metadata) }));
}

async function findTenantByName(
  name: string,
  { excludeId }: { excludeId?: string } = {}
): Promise<Tenant | undefined> {
  const [tenant] = await db
    .select(tenantColumns)
    .from(organization)
    .where(
      and(
        sql`lower(${organization.name}) = ${name.toLowerCase()}`,
        excludeId ? ne(organization.id, excludeId) : undefined
      )
    )
    .limit(1);

  return tenant ? toTenant(tenant) : undefined;
}

async function findTenantBySlug(
  slug: string,
  { excludeId }: { excludeId?: string } = {}
): Promise<Tenant | undefined> {
  const [tenant] = await db
    .select(tenantColumns)
    .from(organization)
    .where(and(eq(organization.slug, slug), excludeId ? ne(organization.id, excludeId) : undefined))
    .limit(1);

  return tenant ? toTenant(tenant) : undefined;
}

async function updateTenant(id: string, data: UpdateTenantInput): Promise<Tenant | undefined> {
  const updateData: Partial<Pick<TenantRow, 'name' | 'logo' | 'metadata'>> = {};

  if (data.name !== undefined) {
    updateData.name = data.name;
  }

  if (data.logo !== undefined) {
    updateData.logo = data.logo;
  }

  if (data.timeZone !== undefined) {
    const [tenant] = await db
      .select({ metadata: organization.metadata })
      .from(organization)
      .where(eq(organization.id, id))
      .limit(1);

    if (!tenant) {
      return undefined;
    }

    updateData.metadata = JSON.stringify({
      ...parseMetadata(tenant.metadata),
      timeZone: data.timeZone,
    });
  }

  const [updatedTenant] = await db
    .update(organization)
    .set(updateData)
    .where(eq(organization.id, id))
    .returning(tenantColumns);

  return updatedTenant ? toTenant(updatedTenant) : undefined;
}

async function setTenantActive(id: string, isActive: boolean): Promise<Tenant | undefined> {
  const [tenant] = await db
    .select(tenantColumns)
    .from(organization)
    .where(eq(organization.id, id))
    .limit(1);

  if (!tenant) {
    return undefined;
  }

  const metadata = {
    ...parseMetadata(tenant.metadata),
    isActive,
  };

  const [updatedTenant] = await db
    .update(organization)
    .set({ metadata: JSON.stringify(metadata) })
    .where(eq(organization.id, id))
    .returning(tenantColumns);

  return updatedTenant ? toTenant(updatedTenant) : undefined;
}

async function markTenantOnboarded(id: string): Promise<Tenant | undefined> {
  const [tenant] = await db
    .select(tenantColumns)
    .from(organization)
    .where(eq(organization.id, id))
    .limit(1);

  if (!tenant) {
    return undefined;
  }

  const metadata = parseMetadata(tenant.metadata);

  if (typeof metadata.onboardedAt === 'string') {
    return toTenant(tenant);
  }

  const [updatedTenant] = await db
    .update(organization)
    .set({ metadata: JSON.stringify({ ...metadata, onboardedAt: new Date().toISOString() }) })
    .where(eq(organization.id, id))
    .returning(tenantColumns);

  return updatedTenant ? toTenant(updatedTenant) : undefined;
}

async function findTenantMembership(
  tenantId: string,
  userId: string
): Promise<TenantMembership | undefined> {
  const [membership] = await db
    .select(membershipColumns)
    .from(member)
    .where(and(eq(member.organizationId, tenantId), eq(member.userId, userId)))
    .limit(1);

  return membership satisfies TenantMembership | undefined;
}

async function isTenantMember(tenantId: string, userId: string) {
  return Boolean(await findTenantMembership(tenantId, userId));
}

async function isTenantOwner(tenantId: string, userId: string) {
  const membership = await findTenantMembership(tenantId, userId);

  return membership ? hasOwnerRole(membership.role) : false;
}

export const tenantRepository = {
  updateTenant,
  getTenantById,
  isTenantOwner,
  isTenantMember,
  setTenantActive,
  findTenantByName,
  findTenantBySlug,
  markTenantOnboarded,
  findTenantMembership,
  getActiveTenantTimeZones,
};
