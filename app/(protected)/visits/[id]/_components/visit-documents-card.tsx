'use client';

import { PiFilesDuotone } from 'react-icons/pi';
import { toast } from 'sonner';

import { getApiErrorMessage } from '@/app/queries/api-error';
import { useHasPermission } from '@/app/queries/identity-access/useCurrentUser';
import { useAddVisitDocument } from '@/app/queries/visits/useAddVisitDocument';
import { useVisitDocumentsQuery } from '@/app/queries/visits/useVisitDocuments';
import { EmptyState } from '@/components/app/empty-state';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { DocumentList, DocumentListSkeleton } from '@/components/clinical/document-list';
import { useDocumentParam } from '@/components/clinical/use-document-param';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { VisitDocumentUploadButton } from '../../_components/visit-document-upload';
import { DeleteVisitDocumentDialog } from './_modals/delete-visit-document-dialog';

// Rendered only with `visit-document:read`; Upload and Remove each need their own permission.
export function VisitDocumentsCard({ visitId, active }: { visitId: number; active: boolean }) {
  const documentsQuery = useVisitDocumentsQuery(visitId);
  const addMutation = useAddVisitDocument();
  const { data: canUpload } = useHasPermission('visit-document:upload');
  const { data: canDelete } = useHasPermission('visit-document:delete');
  const showUpload = active && canUpload;
  const showDelete = active && canDelete;

  const documents = documentsQuery.data ?? [];
  const [previewed, setPreviewed] = useDocumentParam('document', documents);
  const [pendingDelete, setPendingDelete] = useDocumentParam('removeDocument', documents);

  async function handleUploaded(
    metadata: Parameters<typeof addMutation.mutateAsync>[0]['request']
  ) {
    try {
      await addMutation.mutateAsync({ visitId, request: metadata });
      toast.success('Document added.');
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <Card>
      <CardHeader className="flex items-center justify-between">
        <CardTitle className="text-base">Documents this Visit</CardTitle>
        {showUpload ? (
          <VisitDocumentUploadButton label="Upload" onUploaded={handleUploaded} />
        ) : null}
      </CardHeader>
      <CardContent>
        {documentsQuery.isError ? (
          <p className="text-destructive text-sm">{getApiErrorMessage(documentsQuery.error)}</p>
        ) : (
          <SkeletonCrossfade
            isLoading={documentsQuery.isLoading}
            skeleton={<DocumentListSkeleton label="Loading Visit documents" />}
          >
            {documents.length === 0 ? (
              <EmptyState
                size="sm"
                tone="blue"
                icon={PiFilesDuotone}
                title="No documents yet"
                className="min-h-56 rounded-lg border border-dashed"
                description={
                  showUpload
                    ? 'Upload reports, images, or other files for this Visit.'
                    : 'Reports, images, or other files added to this Visit appear here.'
                }
              />
            ) : (
              <DocumentList
                documents={documents}
                previewed={previewed}
                onPreview={setPreviewed}
                onRemove={showDelete ? setPendingDelete : undefined}
              />
            )}
          </SkeletonCrossfade>
        )}
      </CardContent>

      <DeleteVisitDocumentDialog
        visitId={visitId}
        document={showDelete ? pendingDelete : null}
        onClose={() => setPendingDelete(null)}
      />
    </Card>
  );
}
