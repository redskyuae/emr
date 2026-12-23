import { beforeEach, describe, expect, it, vi } from 'vitest';

import { therapistRepository } from '../../therapist/repository/therapist-repository';
import type { Therapist } from '../../therapist/schemas/therapist-schema';
import { validateGetTherapistDaySchedule } from './get-therapist-day-schedule-validator';

vi.mock('../../therapist/repository/therapist-repository', () => ({
  therapistRepository: { getTherapistById: vi.fn() },
}));

const therapistRepo = vi.mocked(therapistRepository);

function therapist(id: number, name: string) {
  return { id, name, tenantId: 'tenant-1', isActive: true } as Therapist;
}

describe('validateGetTherapistDaySchedule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    therapistRepo.getTherapistById.mockImplementation(async (id) =>
      id === 8 ? therapist(8, 'Shanthi') : id === 3 ? therapist(3, 'Arjun') : undefined
    );
  });

  it('should reject a blank tenant id and a missing day together without reading Therapists', async () => {
    const result = await validateGetTherapistDaySchedule({ therapistIds: ['8'] }, '  ');

    expect(result).toEqual({
      success: false,
      errors: ['Tenant ID cannot be empty', 'Slot date is required'],
    });
    expect(therapistRepo.getTherapistById).not.toHaveBeenCalled();
  });

  it('should accept a day for every Therapist without reading any', async () => {
    await expect(
      validateGetTherapistDaySchedule({ slotDate: '16-12-2026' }, 'tenant-1')
    ).resolves.toEqual({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1' },
    });
    expect(therapistRepo.getTherapistById).not.toHaveBeenCalled();
  });

  it('should resolve the picked Therapists in the Tenant in the order asked for', async () => {
    await expect(
      validateGetTherapistDaySchedule(
        { slotDate: '16-12-2026', therapistIds: ['8', '3'] },
        'tenant-1'
      )
    ).resolves.toEqual({
      success: true,
      data: {
        slotDate: '2026-12-16',
        tenantId: 'tenant-1',
        therapists: [
          { id: 8, name: 'Shanthi' },
          { id: 3, name: 'Arjun' },
        ],
      },
    });
    expect(therapistRepo.getTherapistById).toHaveBeenCalledWith(8, 'tenant-1');
    expect(therapistRepo.getTherapistById).toHaveBeenCalledWith(3, 'tenant-1');
  });

  it('should name every Therapist that is not in the Tenant', async () => {
    const result = await validateGetTherapistDaySchedule(
      { slotDate: '16-12-2026', therapistIds: ['8', '41', '42'] },
      'tenant-1'
    );

    expect(result).toEqual({
      success: false,
      errors: ['Therapist 41 is Invalid.', 'Therapist 42 is Invalid.'],
    });
    expect(result).not.toHaveProperty('status');
  });
});
