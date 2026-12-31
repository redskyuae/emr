// @vitest-environment jsdom

import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ComposerTreatmentSuggestion } from './composer-treatment-suggestion';

const chargeItem = {
  id: 9,
  code: 'OIL',
  unitPrice: 250,
  name: 'Oil massage',
  effectiveDate: null,
  treatments: [{ id: 4, name: 'Abhyanga', code: 'ABH' }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const visitOf = (patientId: number) => ({
  id: 7,
  patient: { id: patientId },
  treatment: { id: 4, name: 'Abhyanga' },
});

function renderSuggestion({
  listed,
  byId,
  priced = chargeItem,
}: {
  listed: unknown[];
  byId?: unknown;
  priced?: unknown;
}) {
  const onAdd = vi.fn();
  const page = (data: unknown[]) => ({
    data,
    meta: { total: data.length, totalPages: 1, pageSize: 50, pageNumber: 1 },
  });
  const fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith('/api/v1/visits/')) return Response.json({ data: byId });
    return Response.json(page(url.startsWith('/api/v1/visits') ? listed : [priced]));
  });
  vi.stubGlobal('fetch', fetchMock);

  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      createElement(ComposerTreatmentSuggestion, {
        onAdd,
        visitId: 7,
        patientId: 3,
        today: '2026-12-23',
        addedChargeItemIds: [],
      })
    )
  );

  const requested = (path: string) => fetchMock.mock.calls.some(([url]) => url.startsWith(path));

  return { onAdd, requested };
}

describe('ComposerTreatmentSuggestion', () => {
  it('should offer the Charge Item for a listed Visit without loading the Visit itself', async () => {
    const { onAdd, requested } = renderSuggestion({ listed: [visitOf(3)] });

    fireEvent.click(await screen.findByRole('button', { name: 'Add this Charge' }));

    expect(screen.getByText('Price for Abhyanga on this Visit')).toBeTruthy();
    expect(onAdd).toHaveBeenCalledWith(chargeItem);
    expect(requested('/api/v1/visits/7')).toBe(false);
  });

  it('should load an older Visit by id when the list does not hold it', async () => {
    const { requested } = renderSuggestion({ listed: [], byId: visitOf(3) });

    await screen.findByRole('button', { name: 'Add this Charge' });

    expect(requested('/api/v1/visits/7')).toBe(true);
  });

  it.each([
    ['names no Treatments', undefined],
    ['prices another Treatment', [{ id: 5, name: 'Steam', code: 'STM' }]],
  ])('should offer nothing when the Charge Item it is sent %s', async (_case, treatments) => {
    const { requested } = renderSuggestion({
      listed: [visitOf(3)],
      priced: { ...chargeItem, treatments },
    });

    await waitFor(() => expect(requested('/api/v1/charge-items')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('should offer nothing when the Visit belongs to another Patient', async () => {
    const { requested } = renderSuggestion({ listed: [], byId: visitOf(5) });

    await waitFor(() => expect(requested('/api/v1/visits/7')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.queryByRole('button')).toBeNull();
    expect(requested('/api/v1/charge-items')).toBe(false);
  });
});
