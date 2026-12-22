'use client';

import { useUploadPatientDocument } from '@/app/queries/patients/useUploadPatientDocument';
import type { DocumentFile } from '@/components/clinical/document-preview-dialog';
import { DocumentUploadButton } from '@/components/clinical/document-upload-button';

/** Uploads Patient documents and hands back their metadata. */
export function PatientDocumentUploadButton({
  onUploaded,
  maxFiles,
}: {
  onUploaded: (document: DocumentFile) => void | Promise<void>;
  maxFiles?: number;
}) {
  const uploadMutation = useUploadPatientDocument();

  return (
    <DocumentUploadButton
      maxFiles={maxFiles}
      label="Upload document"
      onUploaded={onUploaded}
      uploading={uploadMutation.isPending}
      upload={async (file) => (await uploadMutation.mutateAsync(file)).data}
    />
  );
}
