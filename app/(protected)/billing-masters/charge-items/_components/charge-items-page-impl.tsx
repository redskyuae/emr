'use client';

import { useEffect, useState } from 'react';
import { useQueryState } from 'nuqs';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { CiCircleAlert, CiSearch } from 'react-icons/ci';
import {
  PiCaretLeftLight,
  PiCaretRightLight,
  PiPlusLight,
  PiReceiptDuotone,
  PiUploadSimpleLight,
  PiMagnifyingGlassDuotone,
} from 'react-icons/pi';

import type { ChargeItem } from '@/app/api/lib/modules/charge-item/schemas/charge-item-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useChargeItemsQuery } from '@/app/queries/billing/charge-items/useChargeItems';
import { useHasPermission } from '@/app/queries/identity-access/useCurrentUser';
import { EmptyState } from '@/components/app/empty-state';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CHARGE_ITEM_CATEGORY_OPTIONS } from '../_utils/charge-item-category';
import { DeleteChargeItemDialog } from './_modals/delete-charge-item-dialog';
import { ImportChargeItemsDialog } from './_modals/import-charge-items-dialog';
import { ChargeItemFormSheet } from './_sheets/charge-item-form-sheet';
import { ChargeItemTable, ChargeItemTableSkeleton } from './charge-item-table';

const PAGE_SIZE = 10;
const ALL_CATEGORIES = 'all';

export function ChargeItemsPageImpl() {
  const [chargeItemParam, setChargeItemParam] = useQueryState('charge-item');
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchTerm, { wait: 300 });
  const [page, setPage] = useState(1);
  const [chargeItemPendingDelete, setChargeItemPendingDelete] = useState<ChargeItem | null>(null);

  const { data: canCreate, isLoading: canCreateLoading } = useHasPermission('charge-item:create');
  const { data: canUpdate, isLoading: canUpdateLoading } = useHasPermission('charge-item:update');
  const { data: canDelete } = useHasPermission('charge-item:delete');

  const chargeItemsQuery = useChargeItemsQuery({
    query: debouncedSearch || undefined,
    category: categoryFilter !== ALL_CATEGORIES ? categoryFilter : undefined,
    page,
    limit: PAGE_SIZE,
  });

  const chargeItems = chargeItemsQuery.data?.data ?? [];
  const meta = chargeItemsQuery.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 0;
  const rangeStart = total > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, total);
  const isFiltered = Boolean(debouncedSearch) || categoryFilter !== ALL_CATEGORIES;

  // The sheet opens straight from the URL: ?charge-item=new creates,
  // ?charge-item=import uploads a file, ?charge-item=<id> edits once the row resolves from already-loaded query data.
  const isCreating = chargeItemParam === 'new' && canCreate;
  const isImporting = chargeItemParam === 'import' && Boolean(canCreate);
  const editingId =
    chargeItemParam !== null && chargeItemParam !== 'new' && /^\d+$/.test(chargeItemParam)
      ? Number(chargeItemParam)
      : null;
  const editingChargeItem =
    editingId !== null ? (chargeItems.find((row) => row.id === editingId) ?? null) : null;
  const sheetOpen = isCreating || (canUpdate && editingId !== null && editingChargeItem !== null);

  const chargeItemAccessDenied =
    ((chargeItemParam === 'new' || chargeItemParam === 'import') &&
      !canCreateLoading &&
      !canCreate) ||
    (editingId !== null && !canUpdateLoading && !canUpdate);

  useEffect(() => {
    if (chargeItemAccessDenied) {
      void setChargeItemParam(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chargeItemAccessDenied]);

  function closeSheet() {
    void setChargeItemParam(null);
  }

  return (
    <>
      <div className="space-y-4">
        <Card>
          <CardContent className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <InputGroup className="lg:max-w-sm">
              <InputGroupAddon>
                <CiSearch className="size-4" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                value={searchTerm}
                onChange={(event) => {
                  setSearchTerm(event.target.value);
                  setPage(1);
                }}
                placeholder="Search charge items..."
                aria-label="Search charge items"
              />
            </InputGroup>

            <Select
              value={categoryFilter}
              onValueChange={(value) => {
                setCategoryFilter(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full lg:w-48" aria-label="Filter by category">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_CATEGORIES}>All Categories</SelectItem>
                {CHARGE_ITEM_CATEGORY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {canCreate ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end lg:ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => void setChargeItemParam('import')}
                >
                  <PiUploadSimpleLight className="size-4" />
                  Import file
                </Button>
                <Button type="button" size="lg" onClick={() => void setChargeItemParam('new')}>
                  <PiPlusLight className="size-4" />
                  Add Charge Item
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {chargeItemsQuery.isError ? (
          <Alert variant="destructive">
            <CiCircleAlert className="size-4" />
            <AlertTitle>Could not load Charge Items</AlertTitle>
            <AlertDescription>{getApiErrorMessage(chargeItemsQuery.error)}</AlertDescription>
          </Alert>
        ) : null}

        <SkeletonCrossfade
          isLoading={chargeItemsQuery.isLoading}
          skeleton={<ChargeItemTableSkeleton canEdit={canUpdate} canDelete={canDelete} />}
        >
          {chargeItems.length === 0 && !isFiltered ? (
            <EmptyState
              tone="amber"
              icon={PiReceiptDuotone}
              title="No Charge Items yet"
              className="bg-card min-h-80 border"
              description="Build your priced catalogue of consultations, procedures, investigations and consumables so cashiers can add them to Invoices."
              actions={
                canCreate ? (
                  <Button type="button" onClick={() => void setChargeItemParam('new')}>
                    <PiPlusLight className="size-4" />
                    Add Charge Item
                  </Button>
                ) : null
              }
            />
          ) : chargeItems.length === 0 ? (
            <EmptyState
              tone="neutral"
              icon={PiMagnifyingGlassDuotone}
              title="No results found"
              className="bg-card min-h-72 border"
              description="No Charge Items match the current filters. Try a different search term or category."
            />
          ) : (
            <div className="space-y-4">
              <ChargeItemTable
                chargeItems={chargeItems}
                canEdit={canUpdate}
                canDelete={canDelete}
                onEdit={(chargeItem) => void setChargeItemParam(String(chargeItem.id))}
                onDelete={setChargeItemPendingDelete}
              />

              {totalPages > 0 ? (
                <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
                  <p className="text-muted-foreground text-sm">
                    Showing {rangeStart}&ndash;{rangeEnd} of {total}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                    >
                      <PiCaretLeftLight className="size-4" />
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((current) => current + 1)}
                    >
                      Next
                      <PiCaretRightLight className="size-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </SkeletonCrossfade>
      </div>

      <ChargeItemFormSheet
        open={sheetOpen}
        chargeItem={editingChargeItem}
        isCreating={isCreating}
        onClose={closeSheet}
      />

      <ImportChargeItemsDialog open={isImporting} onClose={closeSheet} />

      <DeleteChargeItemDialog
        chargeItem={canDelete ? chargeItemPendingDelete : null}
        onClose={() => setChargeItemPendingDelete(null)}
      />
    </>
  );
}
