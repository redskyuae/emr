'use client';

import { useState } from 'react';
import { CiFileOn } from 'react-icons/ci';

import { Skeleton } from '@/components/ui/skeleton';

import { PREVIEWABLE_IMAGE_TYPES, type DocumentFile } from './document-preview-dialog';
import { usePdfObjectUrl } from './use-pdf-object-url';

function FileIcon() {
  return (
    <div className="flex size-full items-center justify-center">
      <CiFileOn className="text-muted-foreground size-8" />
    </div>
  );
}

function PdfThumbnail({ file }: { file: DocumentFile }) {
  const { objectUrl, failed } = usePdfObjectUrl(file.fileUrl);

  if (failed) return <FileIcon />;
  if (!objectUrl) return <Skeleton className="size-full rounded-none" />;

  // Slightly larger than its box, so the viewer's own border and scrollbar are cut off.
  return (
    <iframe
      tabIndex={-1}
      title={`First page of ${file.fileName}`}
      className="pointer-events-none -mt-1 -ml-1 h-[calc(100%+0.25rem)] w-[calc(100%+1.25rem)] max-w-none border-0"
      src={`${objectUrl}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
    />
  );
}

function ImageThumbnail({ file }: { file: DocumentFile }) {
  const [failed, setFailed] = useState(false);

  if (failed) return <FileIcon />;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- Uploaded clinical files must not pass through the image optimiser.
    <img
      alt=""
      loading="lazy"
      src={file.fileUrl}
      className="size-full object-cover"
      onError={() => setFailed(true)}
    />
  );
}

/** A small picture of the file, or a file icon where the browser cannot draw one. */
export function DocumentThumbnail({ file }: { file: DocumentFile }) {
  // Mobile browsers have no built-in PDF viewer and would show an "Open" prompt in the frame.
  if (file.contentType === 'application/pdf' && navigator.pdfViewerEnabled !== false) {
    return <PdfThumbnail file={file} />;
  }
  if (PREVIEWABLE_IMAGE_TYPES.has(file.contentType)) return <ImageThumbnail file={file} />;

  return <FileIcon />;
}
