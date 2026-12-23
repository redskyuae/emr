import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { validatePatientExists } from '../../patient/validator/patient-existence-validator';
import { visitRepository } from '../repository/visit-repository';
import { getActiveVisitQuery } from './get-active-visit-query';

vi.mock('../../patient/validator/patient-existence-validator', () => ({
  validatePatientExists: vi.fn(),
}));
vi.mock('../repository/visit-repository', () => ({
  visitRepository: { findActiveVisitByPatientId: vi.fn() },
}));

const validate = vi.mocked(validatePatientExists);
const repo = vi.mocked(visitRepository);

describe('getActiveVisitQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validate.mockResolvedValue({ success: true, data: 7 });
  });

  it('should not look for a Visit when the Patient is not valid', async () => {
    const failure = {
      success: false as const,
      errors: ['Patient not found'],
      status: StatusCodes.NOT_FOUND,
    };
    validate.mockResolvedValue(failure);

    await expect(getActiveVisitQuery('7', 'tenant-1')).resolves.toEqual(failure);
    expect(repo.findActiveVisitByPatientId).not.toHaveBeenCalled();
  });

  it('should return the Active Visit of the Patient in the Tenant', async () => {
    const visit = { id: 9, visitNumber: 'VST-1001', status: 'CHECKED_IN' };
    repo.findActiveVisitByPatientId.mockResolvedValue(visit as never);

    await expect(getActiveVisitQuery('7', 'tenant-1')).resolves.toEqual({
      success: true,
      data: visit,
    });
    expect(repo.findActiveVisitByPatientId).toHaveBeenCalledWith('tenant-1', 7);
  });

  it('should return null when the Patient has no Active Visit', async () => {
    repo.findActiveVisitByPatientId.mockResolvedValue(undefined);

    await expect(getActiveVisitQuery('7', 'tenant-1')).resolves.toEqual({
      success: true,
      data: null,
    });
  });
});
