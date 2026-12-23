import type { UploadedPatientDocument } from '@/app/api/lib/storage/patient-document-storage';

// The metadata returned after a file is uploaded to Blob. Clients send these fields back
// when persisting the document against a Patient (at registration or on the Patient page).
export type UploadPatientDocumentResponse = {
  data: UploadedPatientDocument;
};
