// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Visit } from '@/app/api/lib/modules/visit/schemas/visit-schema';

import { PreviousVisitsTable } from './previous-visits-table';

vi.mock('@/app/queries/identity-access/useCurrentUser', () => ({
  useHasPermission: () => ({ data: false }),
  useTenantTimeZone: () => 'Asia/Dubai',
}));

function visit(id: number, isLegacy: boolean, legacyVisitNumber: string | null) {
  return {
    id,
    legacyVisitNumber,
    status: 'COMPLETED',
    visitDate: '01-10-2026',
    visitNumber: `VST-${id}`,
    checkedInAt: '2026-10-01T09:00:00.000Z',
    patient: { id, isLegacy, mrn: 'X', phone: '1', firstName: 'Asha', lastName: `Rao${id}` },
    doctor: null,
    appointment: null,
    visitType: { id: 1, name: 'Follow-up', code: 'FUP' },
  } as unknown as Visit;
}

function renderTable(visits: Visit[]) {
  render(
    createElement(PreviousVisitsTable, {
      visits,
      page: 1,
      totalPages: 1,
      isFetching: false,
      total: visits.length,
      onPageChange: vi.fn(),
    })
  );

  // The phone cards and the desktop table are both in the page; CSS shows one of them.
  return [screen.getByRole('list', { name: 'Previous Visits' }), screen.getByRole('table')];
}

afterEach(cleanup);

describe('Previous Visits table', () => {
  it('should mark a Legacy Patient apart from one created in this application', () => {
    for (const layout of renderTable([visit(1, true, null), visit(2, false, null)])) {
      expect(within(layout).getAllByText('Legacy')).toHaveLength(1);
      expect(within(layout).getAllByText('Created here')).toHaveLength(1);
    }
  });

  it('should colour the legacy Visit number', () => {
    for (const layout of renderTable([visit(1, true, '1453')])) {
      expect(within(layout).getByText('Legacy #1453').className).toContain('text-legacy');
    }
  });

  it('should show no legacy Visit number for a Visit created here, even for a Legacy Patient', () => {
    renderTable([visit(1, true, null)]);

    expect(screen.queryByText(/Legacy #/)).toBeNull();
  });
});
