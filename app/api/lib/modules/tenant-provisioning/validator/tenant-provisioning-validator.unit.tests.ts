import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { tenantProvisioningRepository } from '../repository/tenant-provisioning-repository';
import { validateTenantProvisioning } from './tenant-provisioning-validator';

vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { findTenantByName: vi.fn(), findTenantBySlug: vi.fn() },
}));

vi.mock('../repository/tenant-provisioning-repository', () => ({
  tenantProvisioningRepository: { findUserByEmail: vi.fn() },
}));

const tenantRepo = vi.mocked(tenantRepository);
const provisioningRepo = vi.mocked(tenantProvisioningRepository);

const validSignup = {
  password: 'StrongerPass123',
  ownerName: 'Dr. Aisha Rahman',
  tenantName: 'Al Noor Hospitals',
  ownerEmail: 'Aisha@AlNoor.example',
  timeZone: 'Asia/Dubai',
};

describe('validateTenantProvisioning', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    provisioningRepo.findUserByEmail.mockResolvedValue(undefined);
    tenantRepo.findTenantByName.mockResolvedValue(undefined);
    tenantRepo.findTenantBySlug.mockResolvedValue(undefined);
  });

  it('should return the signup with its slug and chosen time zone', async () => {
    const result = await validateTenantProvisioning(validSignup);

    expect(result).toEqual({
      success: true,
      data: {
        ...validSignup,
        ownerEmail: 'aisha@alnoor.example',
        tenantSlug: 'al-noor-hospitals',
      },
    });
  });

  it('should fail without repository calls when the time zone is invalid', async () => {
    const result = await validateTenantProvisioning({ ...validSignup, timeZone: 'GST' });

    expect(result).toEqual({
      success: false,
      errors: ['Tenant time zone must be a valid IANA time zone'],
    });
    expect(provisioningRepo.findUserByEmail).not.toHaveBeenCalled();
    expect(tenantRepo.findTenantByName).not.toHaveBeenCalled();
    expect(tenantRepo.findTenantBySlug).not.toHaveBeenCalled();
  });

  it('should return a conflict when the Tenant name is taken', async () => {
    tenantRepo.findTenantByName.mockResolvedValue({ id: 'org-2' } as never);

    const result = await validateTenantProvisioning(validSignup);

    expect(result).toEqual({
      success: false,
      errors: ['A tenant with this name already exists.'],
      status: StatusCodes.CONFLICT,
    });
  });

  it('should return a conflict when the owner email is taken', async () => {
    provisioningRepo.findUserByEmail.mockResolvedValue({
      id: 'user-2',
      email: 'aisha@alnoor.example',
    });

    const result = await validateTenantProvisioning(validSignup);

    expect(provisioningRepo.findUserByEmail).toHaveBeenCalledWith('aisha@alnoor.example');
    expect(result).toEqual({
      success: false,
      errors: ['A user with this email already exists.'],
      status: StatusCodes.CONFLICT,
    });
  });

  it('should return a conflict when the Tenant slug is taken', async () => {
    tenantRepo.findTenantBySlug.mockResolvedValue({ id: 'org-3' } as never);

    const result = await validateTenantProvisioning(validSignup);

    expect(tenantRepo.findTenantBySlug).toHaveBeenCalledWith('al-noor-hospitals');
    expect(result).toEqual({
      success: false,
      errors: ['A tenant with this slug already exists.'],
      status: StatusCodes.CONFLICT,
    });
  });

  it('should report every conflict at once', async () => {
    provisioningRepo.findUserByEmail.mockResolvedValue({
      id: 'user-2',
      email: 'aisha@alnoor.example',
    });
    tenantRepo.findTenantByName.mockResolvedValue({ id: 'org-2' } as never);
    tenantRepo.findTenantBySlug.mockResolvedValue({ id: 'org-2' } as never);

    await expect(validateTenantProvisioning(validSignup)).resolves.toEqual({
      success: false,
      errors: [
        'A user with this email already exists.',
        'A tenant with this name already exists.',
        'A tenant with this slug already exists.',
      ],
      status: StatusCodes.CONFLICT,
    });
  });
});
