// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/app/queries/api-error';
import { useUpdateTenant } from '@/app/queries/tenant/useUpdateTenant';
import { TenantTimeZoneCard } from './tenant-time-zone-card';

vi.mock('@/app/queries/tenant/useUpdateTenant', () => ({ useUpdateTenant: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// The searchable list is exercised by Base UI; a plain select stands in for picking a zone.
vi.mock('@/components/app/time-zone-combobox', () => ({
  TimeZoneCombobox: ({
    id,
    value,
    onValueChange,
  }: {
    id: string;
    value: string;
    onValueChange: (value: string) => void;
  }) =>
    createElement(
      'select',
      {
        id,
        value,
        onChange: (event: { target: { value: string } }) => onValueChange(event.target.value),
      },
      ['Asia/Kolkata', 'Asia/Dubai'].map((zone) =>
        createElement('option', { key: zone, value: zone }, zone)
      )
    ),
}));

const mutateAsync = vi.fn();
const tenant = {
  id: 'org-1',
  name: 'Al Noor Hospitals',
  slug: 'al-noor-hospitals',
  isActive: true,
  timeZone: 'Asia/Kolkata',
};

describe('Tenant time zone card', () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    vi.mocked(useUpdateTenant).mockReturnValue({
      mutateAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useUpdateTenant>);
  });

  afterEach(() => cleanup());

  it('should save the time zone the Tenant Owner picks', async () => {
    mutateAsync.mockResolvedValue({ data: { ...tenant, timeZone: 'Asia/Dubai' } });
    render(createElement(TenantTimeZoneCard, { tenant, canEdit: true }));

    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save time zone' });
    expect(save.disabled).toBe(true);

    await userEvent.selectOptions(screen.getByLabelText('Tenant time zone'), 'Asia/Dubai');
    await userEvent.click(save);

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        tenantId: 'org-1',
        request: { timeZone: 'Asia/Dubai' },
      })
    );
  });

  it('should show the exact server error on the field', async () => {
    mutateAsync.mockRejectedValue(
      new ApiError('Validation failed', ['Tenant time zone must be a valid IANA time zone'], 400)
    );
    render(createElement(TenantTimeZoneCard, { tenant, canEdit: true }));

    await userEvent.selectOptions(screen.getByLabelText('Tenant time zone'), 'Asia/Dubai');
    await userEvent.click(screen.getByRole('button', { name: 'Save time zone' }));

    expect(await screen.findByText('Tenant time zone must be a valid IANA time zone')).toBeTruthy();
  });

  it('should show the time zone read-only to anyone but the Tenant Owner', () => {
    render(createElement(TenantTimeZoneCard, { tenant, canEdit: false }));

    expect(screen.getByText(/^Asia\/Kolkata \(GMT\+5:30\)$/)).toBeTruthy();
    expect(screen.getByText('Only the Tenant Owner can change the time zone.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save time zone' })).toBeNull();
  });
});
