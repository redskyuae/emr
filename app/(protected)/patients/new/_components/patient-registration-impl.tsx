'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PiArrowLeftLight, PiLockKeyDuotone } from 'react-icons/pi';
import { toast } from 'sonner';

import { MAX_REGISTRATION_DOCUMENTS } from '@/app/api/lib/modules/patient-document/schemas/patient-document-schema';
import { PatientDocumentUploadButton } from '@/app/(protected)/patients/_components/patient-document-upload';
import { PatientForm } from '@/app/(protected)/patients/_components/patient-form';
import {
  EMPTY_PATIENT_FORM_VALUES,
  patientFormValuesToRequest,
} from '@/app/(protected)/patients/_utils/patient-form-values';
import { useRegisterPatient } from '@/app/queries/patients/useRegisterPatient';
import { useIsUploadingPatientDocument } from '@/app/queries/patients/useUploadPatientDocument';
import { useHasPermission } from '@/app/queries/identity-access/useCurrentUser';
import { usePatientFormAnalytics } from '@/app/(protected)/patients/_components/use-patient-form-analytics';
import { EmptyState } from '@/components/app/empty-state';
import type { DocumentFile } from '@/components/clinical/document-preview-dialog';
import { PendingDocumentsCard } from '@/components/clinical/pending-documents-card';
import { Button } from '@/components/ui/button';

export function PatientRegistrationImpl() {
  const router = useRouter();
  const registerPatient = useRegisterPatient();
  const uploading = useIsUploadingPatientDocument();
  const [documents, setDocuments] = useState<DocumentFile[]>([]);
  const { data: canCreate } = useHasPermission('patient:create');
  const analytics = usePatientFormAnalytics(canCreate ? 'register' : null);

  // The request holds the documents as they were on Save, and the page leaves once it succeeds.
  const documentsLocked = registerPatient.isPending || registerPatient.isSuccess;

  if (!canCreate) {
    return (
      <div className="space-y-4">
        <Button type="button" variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/patients">
            <PiArrowLeftLight className="size-4" />
            Patients
          </Link>
        </Button>
        <EmptyState
          tone="danger"
          orbit={false}
          className="min-h-72"
          icon={PiLockKeyDuotone}
          title="You don't have permission to register Patients."
          description="Contact a Tenant Admin if you need access."
        />
      </div>
    );
  }

  return (
    <PatientForm
      mode="create"
      defaultValues={EMPTY_PATIENT_FORM_VALUES}
      isSaving={registerPatient.isPending}
      submitDisabled={uploading}
      documents={
        <PendingDocumentsCard
          documents={documents}
          disabled={documentsLocked}
          description="Identity scans, insurance cards and earlier reports. Saved with the Patient."
          onRemove={(removed) =>
            setDocuments((current) => current.filter((item) => item.fileUrl !== removed.fileUrl))
          }
          uploadButton={
            <PatientDocumentUploadButton
              disabled={documentsLocked}
              maxFiles={MAX_REGISTRATION_DOCUMENTS - documents.length}
              onUploaded={(document) => setDocuments((current) => [...current, document])}
            />
          }
        />
      }
      onCancel={() => router.push('/patients')}
      onInvalid={analytics.recordInvalid}
      onSave={async (values) => {
        analytics.recordSubmitted(values);
        const result = await registerPatient.mutateAsync({
          ...patientFormValuesToRequest(values),
          documents,
        });
        analytics.recordSaved();
        toast.success(`Patient registered as ${result.data.mrn}.`);
        router.push(`/patients/${result.data.id}`);
      }}
    />
  );
}
