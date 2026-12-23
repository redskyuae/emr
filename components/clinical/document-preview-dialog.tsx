'use client';

import { useState } from 'react';
import { PiArrowSquareOutLight, PiFilesDuotone } from 'react-icons/pi';

import { EmptyState } from '@/components/app/empty-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { formatFileSize } from '@/lib/format-file-size';

import { usePdfObjectUrl } from './use-pdf-object-url';

/** The stored-file details every Visit and Patient document carries. */
export type DocumentFile = {
  /** Absent until the document is saved. */
  id?: number;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  contentType: string;
};

// Browsers do not draw TIFF scans, so those are offered as a file to open instead.
export const PREVIEWABLE_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function PreviewUnavailable({ description }: { description: string }) {
  return (
    <EmptyState
      size="sm"
      tone="blue"
      icon={PiFilesDuotone}
      className="min-h-64"
      title="Preview not available"
      description={description}
    />
  );
}

function PdfPreview({ file }: { file: DocumentFile }) {
  const { objectUrl, failed } = usePdfObjectUrl(file.fileUrl);

  if (failed) {
    return (
      <PreviewUnavailable description="The document could not be loaded. Open it in a new tab instead." />
    );
  }

  return objectUrl ? (
    <iframe
      src={objectUrl}
      title={`Preview of ${file.fileName}`}
      className="h-[70svh] w-full rounded-lg border"
    />
  ) : (
    <Skeleton className="h-[70svh] w-full rounded-lg" aria-label="Loading document preview" />
  );
}

function ImagePreview({ file }: { file: DocumentFile }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <PreviewUnavailable description="The image could not be loaded. Open it in a new tab instead." />
    );
  }

  return (
    <div className="bg-muted/40 flex max-h-[70svh] justify-center overflow-auto rounded-lg border">
      {/* eslint-disable-next-line @next/next/no-img-element -- Uploaded clinical files must not pass through the image optimiser. */}
      <img
        src={file.fileUrl}
        alt={`Preview of ${file.fileName}`}
        className="max-h-[70svh] object-contain"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

function DocumentPreview({ file }: { file: DocumentFile }) {
  if (file.contentType === 'application/pdf') return <PdfPreview file={file} />;
  if (PREVIEWABLE_IMAGE_TYPES.has(file.contentType)) return <ImagePreview file={file} />;

  return (
    <PreviewUnavailable description="This file type cannot be shown here. Open it in a new tab instead." />
  );
}

/** Shows one document over the page it was opened from; `file` null keeps the dialog closed. */
export function DocumentPreviewDialog({
  file,
  onClose,
}: {
  file: DocumentFile | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={file !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-4xl">
        {file ? (
          <>
            <DialogHeader className="pr-10">
              <DialogTitle className="leading-snug break-words">{file.fileName}</DialogTitle>
              <DialogDescription>{formatFileSize(file.fileSize)}</DialogDescription>
            </DialogHeader>
            <DocumentPreview key={file.fileUrl} file={file} />
            <div className="flex justify-end">
              <Button asChild size="sm" variant="outline">
                <a href={file.fileUrl} target="_blank" rel="noopener noreferrer">
                  <PiArrowSquareOutLight className="size-4" />
                  Open in new tab
                </a>
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
