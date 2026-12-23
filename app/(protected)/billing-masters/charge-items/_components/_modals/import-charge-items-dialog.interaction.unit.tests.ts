// @vitest-environment jsdom

import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImportChargeItemsRequest } from '@/app/api/v1/charge-items/import/types';
import { ImportChargeItemsDialog } from './import-charge-items-dialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = (request: ImportChargeItemsRequest) => Response;

const checkedRows = (request: ImportChargeItemsRequest, errorsOf: (code: unknown) => string[]) =>
  Response.json({
    data: {
      dryRun: true,
      created: 0,
      linkedTreatments: 0,
      rows: request.rows.map(({ name, code }, index) => ({
        index,
        name,
        code,
        unitPrice: 10,
        category: 'OTHER',
        treatmentCount: 0,
        errors: errorsOf(code),
      })),
    },
  });

function openWithFile(codes: string[], reply: Reply) {
  const requests: ImportChargeItemsRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as ImportChargeItemsRequest;
      requests.push(request);
      return reply(request);
    })
  );
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(ImportChargeItemsDialog, { open: true, onClose: vi.fn() })
    )
  );
  const csv = ['Name,Code,Category,Price', ...codes.map((code) => `Item ${code},${code},Other,10`)];
  fireEvent.change(screen.getByLabelText('Price list file'), {
    target: { files: [new File([csv.join('\n')], 'prices.csv')] },
  });

  return requests;
}

describe('ImportChargeItemsDialog', () => {
  it('should show a late conflict on its own spreadsheet row', async () => {
    let taken = false;
    const requests = openWithFile(['A', 'BAD', 'C'], (request) => {
      if (request.dryRun) {
        return checkedRows(request, (code) =>
          code === 'BAD' || (taken && code === 'C') ? [`Problem with ${String(code)}`] : []
        );
      }
      taken = true;
      return Response.json({ errors: ['Row 2: Problem with C'] }, { status: 400 });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 Charge Items' }));

    expect(await screen.findByText(/Some rows are no longer ready/)).toBeTruthy();
    expect(requests[1].rows.map((row) => row.code)).toEqual(['A', 'C']);
    // The file's row 4, although it was the second row sent.
    expect(screen.getByText('Problem with C').closest('tr')?.cells[0].textContent).toBe('4');
    expect(screen.queryByText(/Row 2:/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Import 1 Charge Item' })).toBeTruthy();
  });

  it('should let staff reach every problem beyond the first 200 rows', async () => {
    const codes = Array.from({ length: 201 }, (_, index) => `C${index}`);
    openWithFile(codes, (request) =>
      checkedRows(request, (code) => [`Problem with ${String(code)}`])
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));

    expect(screen.getByText('Problem with C200')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
});
