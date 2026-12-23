'use client';

import { PiFilesDuotone } from 'react-icons/pi';
import { toast } from 'sonner';

import { getApiErrorMessage } from '@/app/queries/api-error';
import { useHasPermission } from '@/app/queries/identity-access/useCurrentUser';
import { useAddPatientDocument } from '@/app/queries/patients/useAddPatientDocument';
import { usePatientDocumentsQuery } from '@/app/queries/patients/usePatientDocuments';
import { EmptyState } from '@/components/app/empty-state';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { DocumentList, DocumentListSkeleton } from '@/components/clinical/document-list';
import type { DocumentFile } from '@/components/clinical/document-preview-dialog';
import { useDocumentParam } from '@/components/clinical/use-document-param';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

import { DeletePatientDocumentDialog } from './_modals/delete-patient-document-dialog';
import { PatientDocumentUploadButton } from './patient-document-upload';

/**
 * The files kept with an existing Patient. Each upload and removal is saved on its own, so inside
 * the Patient form it does not wait for Save changes.
 */
export function PatientDocumentsCard({ patientId }: { patientId: number }) {
  const addMutation = useAddPatientDocument();
  const documentsQuery = usePatientDocumentsQuery(patientId);
  const { data: canUpdate } = useHasPermission('patient:update');
  const documents = documentsQuery.data ?? [];
  const [previewed, setPreviewed] = useDocumentParam('document', documents);
  const [pendingDelete, setPendingDelete] = useDocumentParam('removeDocument', documents);

  async function handleUploaded(request: DocumentFile) {
    await addMutation.mutateAsync({ patientId, request });
    toast.success('Document added.');
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>Documents</CardTitle>
          <CardDescription>
            Identity scans, insurance cards and earlier reports kept with this Patient.
          </CardDescription>
        </div>
        {canUpdate ? <PatientDocumentUploadButton onUploaded={handleUploaded} /> : null}
      </CardHeader>
      <CardContent>
        {documentsQuery.isError ? (
          <p className="text-destructive text-sm">{getApiErrorMessage(documentsQuery.error)}</p>
        ) : (
          <SkeletonCrossfade
            isLoading={documentsQuery.isLoading}
            skeleton={<DocumentListSkeleton label="Loading Patient documents" />}
          >
            {documents.length === 0 ? (
              <EmptyState
                size="sm"
                tone="blue"
                icon={PiFilesDuotone}
                title="No documents yet"
                description="Files uploaded for this Patient appear here."
              />
            ) : (
              <DocumentList
                documents={documents}
                previewed={previewed}
                onPreview={setPreviewed}
                onRemove={canUpdate ? setPendingDelete : undefined}
              />
            )}
          </SkeletonCrossfade>
        )}
      </CardContent>

      <DeletePatientDocumentDialog
        patientId={patientId}
        document={canUpdate ? pendingDelete : null}
        onClose={() => setPendingDelete(null)}
      />
    </Card>
  );
}
