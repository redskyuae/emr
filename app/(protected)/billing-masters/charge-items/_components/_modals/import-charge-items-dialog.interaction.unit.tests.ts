// @vitest-environment jsdom

import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImportChargeItemsRequest } from '@/app/api/v1/charge-items/import/types';
import { ImportChargeItemsDialog } from './import-charge-items-dialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = (request: ImportChargeItemsRequest) => Response | Promise<Response>;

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

function dialogWith(client: QueryClient, open: boolean, onClose: () => void) {
  return createElement(
    QueryClientProvider,
    { client },
    createElement(ImportChargeItemsDialog, { open, onClose })
  );
}

function openWithFile(
  codes: string[],
  reply: Reply,
  moreLines: string[] = [],
  onClose: () => void = vi.fn()
) {
  const requests: ImportChargeItemsRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as ImportChargeItemsRequest;
      requests.push(request);
      return reply(request);
    })
  );
  const client = new QueryClient();
  const view = render(dialogWith(client, true, onClose));
  const lines = codes.map((code) => `Item ${code},${code},Other,10`);
  const csv = ['Name,Code,Category,Price', ...lines, ...moreLines];
  fireEvent.change(screen.getByLabelText('Price list file'), {
    target: { files: [new File([csv.join('\n')], 'prices.csv')] },
  });

  return Object.assign(requests, {
    setOpen: (open: boolean) => view.rerender(dialogWith(client, open, onClose)),
  });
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

  it.each([
    ['the second check fails', () => Response.json({ errors: ['Down'] }, { status: 500 })],
    ['the second check finds nothing new', null],
  ])('should number the refusal by spreadsheet row when %s', async (_case, secondCheck) => {
    let refused = false;
    openWithFile(['A', 'BAD', 'C'], (request) => {
      if (!request.dryRun) {
        refused = true;
        return Response.json({ errors: ['Row 2: Problem with C'] }, { status: 400 });
      }
      if (refused && secondCheck) return secondCheck();
      return checkedRows(request, (code) => (code === 'BAD' ? ['Problem with BAD'] : []));
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 Charge Items' }));

    // The second row sent is the file's row 4.
    expect(await screen.findByText('Row 4: Problem with C')).toBeTruthy();
    expect(screen.queryByText(/Row 2:/)).toBeNull();
  });

  it.each([
    ['is lost', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['is a server failure', () => Response.json({ message: 'Bad gateway' }, { status: 502 })],
  ])('should say the import may be saved when its response %s', async (_case, reply) => {
    let saved = false;
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    openWithFile(['A'], (request) => {
      if (request.dryRun) return checkedRows(request, () => (saved ? ['Already exists'] : []));
      saved = true;
      return reply();
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1 Charge Item' }));

    expect(await screen.findByText('The import could not be confirmed')).toBeTruthy();
    expect(screen.getByText(/may already be saved/)).toBeTruthy();
    expect(screen.queryByText('Nothing was imported')).toBeNull();
    expect(screen.getByText('Already exists')).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['charge-items'] });
    invalidate.mockRestore();
  });

  it.each([
    ['close the dialog when it is still open', [], 1],
    ['close nothing after staff dismissed the dialog', [false], 0],
    ['leave a dialog that staff opened since alone', [false, true], 0],
  ])('should, once imported, %s', async (_case, openSteps, closed) => {
    let finishImport: (response: Response) => void = () => {};
    const onClose = vi.fn();
    const success = vi.spyOn(toast, 'success');
    const dialog = openWithFile(
      ['A'],
      (request) =>
        request.dryRun
          ? checkedRows(request, () => [])
          : new Promise<Response>((resolve) => (finishImport = resolve)),
      [],
      onClose
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1 Charge Item' }));
    await waitFor(() => expect(dialog).toHaveLength(2));

    openSteps.forEach(dialog.setOpen);
    finishImport(
      Response.json({ data: { rows: [], dryRun: false, created: 1, linkedTreatments: 0 } })
    );

    await waitFor(() => expect(success).toHaveBeenCalledWith('1 Charge Item imported.'));
    expect(onClose).toHaveBeenCalledTimes(closed);
    success.mockRestore();
  });

  it('should import the good rows beside one with a spreadsheet error', async () => {
    const requests = openWithFile(
      ['A', 'B'],
      (request) =>
        request.dryRun
          ? checkedRows(request, () => [])
          : Response.json({ data: { rows: [], dryRun: false, created: 1, linkedTreatments: 0 } }),
      ['Item C,C,Other,#DIV/0!']
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 Charge Items' }));

    expect(screen.getByText('Price shows #DIV/0! in the file.')).toBeTruthy();
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1].rows.map((row) => row.code)).toEqual(['A', 'B']);
  });

  it('should not check rows with a spreadsheet error, so they cannot block a good row', async () => {
    const requests = openWithFile(
      [],
      (request) =>
        request.dryRun
          ? checkedRows(request, (code) => (code === 'B' ? ['Problem with B'] : []))
          : Response.json({ data: { rows: [], dryRun: false, created: 1, linkedTreatments: 0 } }),
      ['Item A,A,Other,#REF!', 'Item A,A,Other,10', 'Item B,B,Other,10']
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Import 1 Charge Item' }));

    expect(requests[0].rows.map((row) => row.code)).toEqual(['A', 'B']);
    const fileRowOf = (problem: string) =>
      screen.getByText(problem).closest('tr')?.cells[0].textContent;
    expect(fileRowOf('Price shows #REF! in the file.')).toBe('2');
    expect(fileRowOf('Problem with B')).toBe('4');
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1].rows).toEqual([requests[0].rows[0]]);
  });

  it('should show the problems without a check when every row has a spreadsheet error', async () => {
    const requests = openWithFile([], () => Response.json({}), ['Item C,C,Other,#DIV/0!']);

    expect(await screen.findByText('Price shows #DIV/0! in the file.')).toBeTruthy();
    expect(screen.getByText('Item C')).toBeTruthy();
    expect(requests).toHaveLength(0);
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
