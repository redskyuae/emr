'use client';

import { useEffect, useRef, useState } from 'react';
import { CiCircleAlert, CiCircleCheck } from 'react-icons/ci';
import { PiDownloadSimpleLight, PiUploadSimpleLight } from 'react-icons/pi';
import { toast } from 'sonner';

import type { ChargeItemImportRow } from '@/app/api/lib/modules/charge-item/schemas/charge-item-import-schema';
import { ApiError, getApiErrors } from '@/app/queries/api-error';
import { useImportChargeItems } from '@/app/queries/billing/charge-items/useImportChargeItems';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { tableHeadRowClass } from '@/components/ui/table-styles';
import { cn } from '@/lib/utils';
import { formatUnitPrice, getChargeItemCategoryLabel } from '../../_utils/charge-item-category';
import {
  CHARGE_ITEM_IMPORT_TEMPLATE,
  toImportRows,
  type ChargeItemFileRow,
} from '../../_utils/charge-item-import-file';
import { readSpreadsheet } from '../../_utils/read-spreadsheet';

// Rows shown at first, and added by each "Show more", so a long file stays quick to open.
const PREVIEW_ROWS = 200;
const cellClass = 'px-3 py-2 align-top';

const UNCONFIRMED_IMPORT = [
  'The server did not confirm the import, so these Charge Items may already be saved.',
  'An import saves every row or none. Rows that now show as already existing were saved by this import or by someone else, so check the Charge Items list before you import again.',
];

type CheckedFile = {
  name: string;
  fileRows: ChargeItemFileRow[];
  results: ChargeItemImportRow[];
};

export function ImportChargeItemsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="shadow-fluent-64 max-h-[85svh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl">
        <DialogHeader className="pr-8">
          <DialogTitle>Import Charge Items</DialogTitle>
          <DialogDescription>
            Upload a CSV or Excel (.xlsx) price list. You see every problem before anything is
            saved.
          </DialogDescription>
        </DialogHeader>
        {/* Rendered only while open, so each import starts from an empty dialog. */}
        {open ? <ImportChargeItems onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ImportChargeItems({ onClose }: { onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  // The dialog can be dismissed while an import runs. The import still finishes, but closing then
  // would close whatever staff opened since.
  const onScreen = useRef(false);
  const [checking, setChecking] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [checked, setChecked] = useState<CheckedFile | null>(null);
  const importMutation = useImportChargeItems();

  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);

  const readyRows = checked?.results.filter((row) => row.errors.length === 0) ?? [];
  const problemRows = checked?.results.filter((row) => row.errors.length > 0) ?? [];
  const linkedTreatments = readyRows.reduce((total, row) => total + row.treatmentCount, 0);
  const importing = importMutation.isPending && !checking;

  async function checkRows(fileRows: ChargeItemFileRow[]): Promise<ChargeItemImportRow[]> {
    // Rows with a cell the spreadsheet could not work out are never imported, so they are not sent:
    // their name and code would make a good row further down look like a duplicate.
    const sentRows = fileRows.flatMap((row, index) =>
      row.cellErrors.length === 0 ? [{ index, values: row.values }] : []
    );
    const results = fileRows.map(({ values, cellErrors }, index): ChargeItemImportRow => ({
      index,
      name: typeof values.name === 'string' ? values.name : null,
      code: typeof values.code === 'string' ? values.code : null,
      errors: cellErrors,
      category: null,
      unitPrice: null,
      treatmentCount: 0,
    }));

    if (sentRows.length > 0) {
      const { data } = await importMutation.mutateAsync({
        dryRun: true,
        rows: sentRows.map((row) => row.values),
      });
      for (const row of data.rows) {
        const { index } = sentRows[row.index];
        results[index] = { ...row, index };
      }
    }

    return results;
  }

  async function checkFile(file: File | undefined) {
    if (!file) return;
    setChecking(true);
    setErrors([]);
    setChecked(null);

    try {
      const parsed = toImportRows(
        await readSpreadsheet(file).catch(() => {
          throw new Error('The file could not be read. Save it as CSV or .xlsx and try again.');
        })
      );

      if (!parsed.success) {
        setErrors([parsed.error]);
        return;
      }

      const results = await checkRows(parsed.rows);
      setChecked({ name: file.name, fileRows: parsed.rows, results });
    } catch (error) {
      setErrors(getApiErrors(error));
    } finally {
      setChecking(false);
      // Lets the same file be chosen again once it is corrected.
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function importReadyRows() {
    if (!checked) return;
    setErrors([]);

    try {
      const { data } = await importMutation.mutateAsync({
        rows: readyRows.map((row) => checked.fileRows[row.index].values),
      });
      toast.success(
        `${count(data.created, 'Charge Item')} imported.` +
          (data.linkedTreatments > 0 ? ` ${count(data.linkedTreatments, 'Treatment')} linked.` : '')
      );
      if (onScreen.current) onClose();
    } catch (error) {
      // Only a refusal proves that nothing was saved. A lost or failed response does not.
      if (!(error instanceof ApiError) || (error.status ?? 500) >= 500) {
        await recheckRows(checked, UNCONFIRMED_IMPORT);
        setErrors(UNCONFIRMED_IMPORT);
        return;
      }

      // The refusal numbers the rows that were sent; staff know them by their row in the file.
      const refusal = getApiErrors(error).map((message) =>
        message.replace(/^Row (\d+):/, (text, position) => {
          const row = readyRows[Number(position) - 1];
          return row ? `Row ${checked.fileRows[row.index].rowNumber}:` : text;
        })
      );
      setErrors(await recheckRows(checked, refusal));
    }
  }

  // Someone may have used a name or code since the check, so the whole file is checked again and the
  // preview shows each new problem on its own row. Without any, the refusal itself is shown.
  async function recheckRows(file: CheckedFile, refusal: string[]) {
    try {
      const results = await checkRows(file.fileRows);
      const problems = results.filter((row) => row.errors.length > 0).length;
      setChecked({ ...file, results });

      return problems > problemRows.length
        ? ['Some rows are no longer ready. Their problems are listed first below.']
        : refusal;
    } catch {
      return refusal;
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(
      new Blob([CHARGE_ITEM_IMPORT_TEMPLATE], { type: 'text/csv;charset=utf-8' })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'charge-items-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="min-h-0 space-y-4 overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            aria-label="Price list file"
            onChange={(event) => void checkFile(event.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            disabled={checking || importing}
            onClick={() => inputRef.current?.click()}
          >
            <PiUploadSimpleLight className="size-4" />
            {checked ? 'Choose another file' : 'Choose file'}
          </Button>
          <Button type="button" variant="ghost" onClick={downloadTemplate}>
            <PiDownloadSimpleLight className="size-4" />
            Download template
          </Button>
          {checked ? (
            <span className="text-muted-foreground min-w-0 truncate">{checked.name}</span>
          ) : null}
        </div>

        {errors.length > 0 ? (
          <Alert variant="destructive">
            <CiCircleAlert className="size-4" />
            <AlertTitle>
              {errors === UNCONFIRMED_IMPORT
                ? 'The import could not be confirmed'
                : 'Nothing was imported'}
            </AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}

        {checking ? (
          <div className="space-y-2" aria-label="Checking the file">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : checked ? (
          <>
            <div aria-live="polite" className="space-y-1">
              <p className="flex items-center gap-2 font-medium">
                <CiCircleCheck className="text-success size-4" />
                {readyRows.length} of {count(checked.results.length, 'row')} ready to import
              </p>
              {problemRows.length > 0 ? (
                <p className="text-destructive">
                  {count(problemRows.length, 'row')} with problems will be left out.
                </p>
              ) : null}
              {linkedTreatments > 0 ? (
                <p className="text-muted-foreground">
                  {count(linkedTreatments, 'Treatment')} with a matching code will be linked.
                </p>
              ) : null}
            </div>
            <ImportPreviewTable
              rows={[...problemRows, ...readyRows]}
              rowNumber={(row) => checked.fileRows[row.index].rowNumber}
            />
          </>
        ) : (
          <p className="text-muted-foreground">
            The file needs Name, Code, Category and Price columns. Code type, Effective date,
            Description and Active are optional. Existing Charge Items are never changed.
          </p>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={importing} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={readyRows.length === 0 || checking || importing}
          onClick={() => void importReadyRows()}
        >
          {importing
            ? 'Importing…'
            : readyRows.length > 0
              ? `Import ${count(readyRows.length, 'Charge Item')}`
              : 'Import'}
        </Button>
      </DialogFooter>
    </>
  );
}

function ImportPreviewTable({
  rows,
  rowNumber,
}: {
  rows: ChargeItemImportRow[];
  rowNumber: (row: ChargeItemImportRow) => number;
}) {
  const [visibleRows, setVisibleRows] = useState(PREVIEW_ROWS);

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-sm">
          <thead>
            <tr className={tableHeadRowClass}>
              <th className={cn(cellClass, 'text-left')}>Row</th>
              <th className={cn(cellClass, 'text-left')}>Charge Item</th>
              <th className={cn(cellClass, 'text-left')}>Category</th>
              <th className={cn(cellClass, 'text-right')}>Price</th>
              <th className={cn(cellClass, 'text-left')}>Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, visibleRows).map((row) => (
              <tr key={row.index} className="border-b last:border-b-0">
                <td className={cn(cellClass, 'tabular-nums')}>{rowNumber(row)}</td>
                <td className={cellClass}>
                  {row.name ?? '—'}
                  <span className="text-muted-foreground block font-mono text-xs">{row.code}</span>
                </td>
                <td className={cellClass}>
                  {row.category ? getChargeItemCategoryLabel(row.category) : '—'}
                </td>
                <td className={cn(cellClass, 'text-right tabular-nums')}>
                  {row.unitPrice === null ? '—' : formatUnitPrice(row.unitPrice)}
                </td>
                <td className={cellClass}>
                  {row.errors.length > 0 ? (
                    <ul className="text-destructive">
                      {row.errors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  ) : row.treatmentCount > 0 ? (
                    `Ready · links ${count(row.treatmentCount, 'Treatment')}`
                  ) : (
                    'Ready'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > visibleRows ? (
        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
          Showing the first {visibleRows} of {rows.length} rows, problems first.
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setVisibleRows((current) => current + PREVIEW_ROWS)}
          >
            Show more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function count(total: number, noun: string) {
  return `${total} ${noun}${total === 1 ? '' : 's'}`;
}
