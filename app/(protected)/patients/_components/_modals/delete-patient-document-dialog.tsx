'use client';

import { toast } from 'sonner';

import type { PatientDocument } from '@/app/api/lib/modules/patient-document/schemas/patient-document-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDeletePatientDocument } from '@/app/queries/patients/useDeletePatientDocument';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

export function DeletePatientDocumentDialog({
  patientId,
  document,
  onClose,
}: {
  patientId: number;
  document: PatientDocument | null;
  onClose: () => void;
}) {
  return (
    <AlertDialog open={document !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <AlertDialogContent>
        {document ? (
          <DeletePatientDocumentBody patientId={patientId} document={document} onClose={onClose} />
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeletePatientDocumentBody({
  patientId,
  document,
  onClose,
}: {
  patientId: number;
  document: PatientDocument;
  onClose: () => void;
}) {
  const deleteMutation = useDeletePatientDocument();

  async function handleConfirm() {
    try {
      await deleteMutation.mutateAsync({ patientId, documentId: document.id });
      toast.success('Document removed.');
      onClose();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Remove {document.fileName}?</AlertDialogTitle>
        <AlertDialogDescription>
          The file is permanently deleted from this Patient and cannot be recovered.
        </AlertDialogDescription>
      </AlertDialogHeader>

      <AlertDialogFooter>
        <AlertDialogCancel disabled={deleteMutation.isPending}>Keep document</AlertDialogCancel>
        <Button
          type="button"
          variant="destructive"
          disabled={deleteMutation.isPending}
          onClick={() => void handleConfirm()}
        >
          {deleteMutation.isPending ? 'Removing…' : 'Remove document'}
        </Button>
      </AlertDialogFooter>
    </>
  );
}
