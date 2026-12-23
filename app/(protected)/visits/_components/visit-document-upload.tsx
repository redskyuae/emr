'use client';

import { useHasPermission } from '@/app/queries/identity-access/useCurrentUser';
import { useUploadVisitDocument } from '@/app/queries/visits/useUploadVisitDocument';
import type { DocumentFile } from '@/components/clinical/document-preview-dialog';
import { DocumentUploadButton } from '@/components/clinical/document-upload-button';

/** Uploads Visit documents and hands back their metadata. Hidden without `visit-document:upload`. */
export function VisitDocumentUploadButton({
  onUploaded,
  maxFiles,
  disabled,
  label = 'Upload document',
}: {
  onUploaded: (document: DocumentFile) => void | Promise<void>;
  maxFiles?: number;
  disabled?: boolean;
  label?: string;
}) {
  const uploadMutation = useUploadVisitDocument();
  const { data: canUpload } = useHasPermission('visit-document:upload');

  if (!canUpload) {
    return null;
  }

  return (
    <DocumentUploadButton
      label={label}
      disabled={disabled}
      maxFiles={maxFiles}
      onUploaded={onUploaded}
      uploading={uploadMutation.isPending}
      upload={async (file) => (await uploadMutation.mutateAsync(file)).data}
    />
  );
}
