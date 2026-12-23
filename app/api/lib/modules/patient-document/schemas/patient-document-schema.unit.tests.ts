import { describe, expect, it } from 'vitest';

import { MAX_VISIT_DOCUMENT_BYTES } from '../../visit-document/schemas/visit-document-schema';
import {
  isPatientDocumentUrl,
  patientDocumentIdSchema,
  patientDocumentMetadataSchema,
} from './patient-document-schema';

const errorsOf = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

const HOST = 'https://abc123.public.blob.vercel-storage.com';
const validMetadata = {
  fileName: 'passport.pdf',
  fileUrl: `${HOST}/tenants/tenant-1/patient-documents/passport-x1.pdf`,
  contentType: 'application/pdf',
  fileSize: 2048,
};

describe('Patient Document schema', () => {
  describe('patientDocumentMetadataSchema', () => {
    it('should accept valid metadata and trim the file name', () => {
      expect(
        patientDocumentMetadataSchema.parse({ ...validMetadata, fileName: '  passport.pdf ' })
      ).toEqual(validMetadata);
    });

    it('should require every field', () => {
      expect(errorsOf(patientDocumentMetadataSchema.safeParse({}))).toEqual([
        'File name is required',
        'File URL is required',
        'Content type is required',
        'File size is required',
      ]);
    });

    it('should accept a file at the 4.5MB cap and reject a larger one', () => {
      const parse = (fileSize: number) =>
        patientDocumentMetadataSchema.safeParse({ ...validMetadata, fileSize });

      expect(parse(MAX_VISIT_DOCUMENT_BYTES).success).toBe(true);
      expect(errorsOf(parse(MAX_VISIT_DOCUMENT_BYTES + 1))).toContain('File must be at most 4.5MB');
    });
  });

  describe('patientDocumentIdSchema', () => {
    it('should coerce a path value and reject a non-positive one', () => {
      expect(patientDocumentIdSchema.parse('4')).toBe(4);
      expect(errorsOf(patientDocumentIdSchema.safeParse('0'))).toEqual([
        'Document ID must be positive',
      ]);
    });
  });

  describe('isPatientDocumentUrl', () => {
    it('should accept a URL uploaded for the Tenant', () => {
      expect(isPatientDocumentUrl(validMetadata.fileUrl, 'tenant-1')).toBe(true);
    });

    it.each([
      ['another Tenant', `${HOST}/tenants/tenant-2/patient-documents/a.pdf`],
      ['a Visit document', `${HOST}/tenants/tenant-1/visit-documents/a.pdf`],
      [
        'a path that climbs out',
        `${HOST}/tenants/tenant-1/patient-documents/../../tenant-2/patient-documents/a.pdf`,
      ],
      ['another host', 'https://example.com/tenants/tenant-1/patient-documents/a.pdf'],
      [
        'a look-alike host',
        'https://x.public.blob.vercel-storage.com.example.com/tenants/tenant-1/patient-documents/a.pdf',
      ],
      ['a script URL', 'javascript:alert(1)'],
      ['text that is not a URL', 'not-a-url'],
    ])('should refuse %s', (_label, url) => {
      expect(isPatientDocumentUrl(url, 'tenant-1')).toBe(false);
    });
  });
});
