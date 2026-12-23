// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EMPTY_PATIENT_FORM_VALUES } from '@/app/(protected)/patients/_utils/patient-form-values';

import { PatientRegistrationImpl } from './patient-registration-impl';

const mocks = vi.hoisted(() => ({
  register: vi.fn(),
  upload: vi.fn(),
  saving: false,
  uploading: false,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/queries/identity-access/useCurrentUser', () => ({
  useHasPermission: () => ({ data: true }),
}));
vi.mock('@/app/queries/patients/useRegisterPatient', () => ({
  useRegisterPatient: () => ({
    isPending: mocks.saving,
    isSuccess: false,
    mutateAsync: mocks.register,
  }),
}));
vi.mock('@/app/queries/patients/useUploadPatientDocument', () => ({
  useIsUploadingPatientDocument: () => mocks.uploading,
  useUploadPatientDocument: () => ({ isPending: mocks.uploading, mutateAsync: mocks.upload }),
}));
vi.mock('@/app/(protected)/patients/_components/use-patient-form-analytics', () => ({
  usePatientFormAnalytics: () => ({
    recordSaved: vi.fn(),
    recordInvalid: vi.fn(),
    recordSubmitted: vi.fn(),
  }),
}));
vi.mock('@/app/(protected)/patients/_components/patient-form', () => ({
  PatientForm: ({
    onSave,
    documents,
    submitDisabled,
  }: {
    onSave: (values: typeof EMPTY_PATIENT_FORM_VALUES) => void;
    documents: ReactNode;
    submitDisabled: boolean;
  }) =>
    createElement(
      'div',
      null,
      documents,
      createElement(
        'button',
        { disabled: submitDisabled, onClick: () => onSave(EMPTY_PATIENT_FORM_VALUES) },
        'Save'
      )
    ),
}));

const uploaded = {
  fileSize: 4,
  fileName: 'insurance.pdf',
  contentType: 'application/pdf',
  fileUrl: 'https://abc.public.blob.vercel-storage.com/tenants/t1/patient-documents/insurance.pdf',
};

async function addDocument() {
  mocks.upload.mockResolvedValue({ data: uploaded });
  await userEvent.upload(
    document.querySelector<HTMLInputElement>('input[type="file"]')!,
    new File(['test'], 'insurance.pdf', { type: 'application/pdf' })
  );
  await screen.findByRole('button', { name: 'Preview insurance.pdf' });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.saving = false;
  mocks.uploading = false;
});

describe('Patient Registration documents', () => {
  it('should save the uploaded documents with the Patient', async () => {
    mocks.register.mockResolvedValue({ data: { id: 42, mrn: 'MRN-1042' } });
    render(createElement(PatientRegistrationImpl));

    await addDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(
        expect.objectContaining({ documents: [uploaded] })
      )
    );
  });

  it('should leave out a document removed before saving', async () => {
    mocks.register.mockResolvedValue({ data: { id: 42, mrn: 'MRN-1042' } });
    render(createElement(PatientRegistrationImpl));

    await addDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove insurance.pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ documents: [] }))
    );
  });

  it('should not let documents change while the Patient is being saved', async () => {
    const { rerender } = render(createElement(PatientRegistrationImpl));
    await addDocument();

    mocks.saving = true;
    rerender(createElement(PatientRegistrationImpl));

    for (const name of ['Upload document', 'Remove insurance.pdf']) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
  });

  it('should hold back saving while a document uploads', () => {
    mocks.uploading = true;
    render(createElement(PatientRegistrationImpl));

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
  });
});
