'use client';

import { useRef } from 'react';
import { CiExport } from 'react-icons/ci';
import { PiCircleNotchLight } from 'react-icons/pi';
import { toast } from 'sonner';

import {
  ACCEPTED_VISIT_DOCUMENT_TYPES,
  MAX_VISIT_DOCUMENT_BYTES,
} from '@/app/api/lib/modules/visit-document/schemas/visit-document-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { Button } from '@/components/ui/button';

import type { DocumentFile } from './document-preview-dialog';

/**
 * A file picker that uploads each selected file and hands its metadata back. The caller decides
 * what to do with it: collect it for a new record, or save it against an existing one.
 */
export function DocumentUploadButton({
  label,
  upload,
  uploading,
  onUploaded,
  maxFiles = Infinity,
  disabled = false,
}: {
  label: string;
  upload: (file: File) => Promise<DocumentFile>;
  uploading: boolean;
  onUploaded: (document: DocumentFile) => void | Promise<void>;
  /** How many more files the caller can take. */
  maxFiles?: number;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFiles(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    // Allow re-picking the same file after a failed or repeated upload.
    input.value = '';

    if (files.length > maxFiles) {
      toast.error(
        `Only ${maxFiles} more ${maxFiles === 1 ? 'document' : 'documents'} can be added.`
      );
    }

    for (const file of files.slice(0, maxFiles)) {
      // Larger requests are cut off by the host before our own check can explain why.
      if (file.size > MAX_VISIT_DOCUMENT_BYTES) {
        toast.error(`${file.name} is larger than 4.5MB.`);
        continue;
      }

      try {
        await onUploaded(await upload(file));
      } catch (error) {
        toast.error(getApiErrorMessage(error));
      }
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        aria-label={label}
        className="hidden"
        accept={ACCEPTED_VISIT_DOCUMENT_TYPES.join(',')}
        onChange={(event) => void handleFiles(event.target)}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || uploading || maxFiles <= 0}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <PiCircleNotchLight className="size-4 animate-spin" />
        ) : (
          <CiExport className="size-4" />
        )}
        {uploading ? 'Uploading…' : label}
      </Button>
    </>
  );
}
