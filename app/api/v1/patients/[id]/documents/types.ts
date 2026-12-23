import type {
  PatientDocument,
  PatientDocumentMetadata,
} from '@/app/api/lib/modules/patient-document/schemas/patient-document-schema';

export type ListPatientDocumentsResponse = {
  data: PatientDocument[];
};

// The Blob metadata returned by POST /patients/documents, sent back to persist the
// document against this Patient.
export type AddPatientDocumentRequest = PatientDocumentMetadata;

export type AddPatientDocumentResponse = {
  data: PatientDocument;
};
