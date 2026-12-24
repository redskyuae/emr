// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSourceSyncStatusQuery } from '@/app/queries/source-sync/useSourceSyncStatus';
import { SourceSyncBadge } from './source-sync-badge';

vi.mock('@/app/queries/source-sync/useSourceSyncStatus', () => ({
  useSourceSyncStatusQuery: vi.fn(),
}));

afterEach(cleanup);

function renderBadge(query: { isLoading: boolean; data?: unknown }) {
  vi.mocked(useSourceSyncStatusQuery).mockReturnValue(query as never);
  render(createElement(SourceSyncBadge, { timeZone: 'Asia/Kolkata' }));
}

describe('SourceSyncBadge', () => {
  it('should say in words how the last sync went', () => {
    const lastSyncedOn = '2026-01-02T05:12:00Z';
    renderBadge({
      isLoading: false,
      data: { lastOutcome: 'FAILED', lastSyncedOn, lastSucceededOn: null },
    });

    expect(screen.getByRole('status').textContent).toBe('Last sync failed · 2 Jan 2026, 10:42');
  });

  it('should show a skeleton while loading', () => {
    renderBadge({ isLoading: true });

    expect(screen.getByLabelText('Loading last sync status')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('should not claim a status it could not load', () => {
    renderBadge({ isLoading: false });

    expect(screen.getByRole('status').textContent).toBe('Sync status unavailable');
  });
});
