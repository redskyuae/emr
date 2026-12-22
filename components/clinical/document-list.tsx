'use client';

import { useState } from 'react';
import { CiTrash } from 'react-icons/ci';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatFileSize } from '@/lib/format-file-size';

import { DocumentPreviewDialog, type DocumentFile } from './document-preview-dialog';
import { DocumentThumbnail } from './document-thumbnail';

const GRID_CLASS_NAME = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3';

export function DocumentListSkeleton({ label }: { label: string }) {
  return (
    <ul className={GRID_CLASS_NAME} aria-label={label}>
      {Array.from({ length: 2 }, (_, index) => (
        <li key={index} className="overflow-hidden rounded-lg border">
          <Skeleton className="h-28 rounded-none" />
          <div className="space-y-2 border-t p-2">
            <Skeleton className="h-4 w-28 max-w-full" />
            <Skeleton className="h-3 w-12" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Attached files, each with a small preview that opens the full one, and a Remove action when
 * `onRemove` is given.
 */
export function DocumentList<TDocument extends DocumentFile>({
  documents,
  onRemove,
}: {
  documents: TDocument[];
  onRemove?: (document: TDocument) => void;
}) {
  const [previewed, setPreviewed] = useState<TDocument | null>(null);

  return (
    <>
      <ul className={GRID_CLASS_NAME}>
        {documents.map((document) => (
          <li key={document.fileUrl} className="overflow-hidden rounded-lg border text-sm">
            <div className="bg-muted/40 relative h-28 overflow-hidden">
              <div aria-hidden className="size-full">
                <DocumentThumbnail file={document} />
              </div>
              {/* Laid over the thumbnail, because a button cannot contain a PDF frame. */}
              <button
                type="button"
                title="Open preview"
                aria-label={`Preview ${document.fileName}`}
                className="hover:bg-foreground/5 focus-visible:ring-ring absolute inset-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset"
                onClick={() => setPreviewed(document)}
              />
            </div>
            <div className="flex items-center gap-1 border-t p-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={document.fileName}>
                  {document.fileName}
                </p>
                <p className="text-muted-foreground text-xs">{formatFileSize(document.fileSize)}</p>
              </div>
              {onRemove ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive size-7 shrink-0"
                  aria-label={`Remove ${document.fileName}`}
                  onClick={() => onRemove(document)}
                >
                  <CiTrash className="size-4" />
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <DocumentPreviewDialog file={previewed} onClose={() => setPreviewed(null)} />
    </>
  );
}
