// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter, type OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { createElement, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PatientDocumentsCard } from './patient-documents-card';

const mocks = vi.hoisted(() => ({ canUpdate: true }));
const scan = {
  id: 4,
  patientId: 7,
  fileSize: 2048,
  fileName: 'scan.tiff',
  contentType: 'image/tiff',
  fileUrl: 'https://abc.public.blob.vercel-storage.com/scan.tiff',
};

vi.mock('@/app/queries/identity-access/useCurrentUser', () => ({
  useHasPermission: () => ({ data: mocks.canUpdate }),
}));
vi.mock('@/app/queries/patients/usePatientDocuments', () => ({
  usePatientDocumentsQuery: () => ({ data: [scan], isError: false, isLoading: false }),
}));
vi.mock('@/app/queries/patients/useAddPatientDocument', () => ({
  useAddPatientDocument: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/app/queries/patients/useDeletePatientDocument', () => ({
  useDeletePatientDocument: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock('./patient-document-upload', () => ({ PatientDocumentUploadButton: () => null }));

function renderCard(searchParams = '') {
  const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
  render(
    createElement(
      NuqsTestingAdapter,
      { searchParams, onUrlUpdate, hasMemory: true } as unknown as ComponentProps<
        typeof NuqsTestingAdapter
      >,
      createElement(PatientDocumentsCard, { patientId: 7 })
    )
  );
  return onUrlUpdate;
}

afterEach(() => {
  cleanup();
  mocks.canUpdate = true;
});

describe('Patient documents card', () => {
  it('should keep the previewed document in the URL', async () => {
    const onUrlUpdate = renderCard();

    await userEvent.click(screen.getByRole('button', { name: 'Preview scan.tiff' }));

    expect(await screen.findByRole('dialog', { name: 'scan.tiff' })).toBeTruthy();
    expect(onUrlUpdate.mock.lastCall?.[0].queryString).toBe('?document=4');
  });

  it('should open the document or the removal the URL names', () => {
    renderCard('?document=4');
    expect(screen.getByRole('dialog', { name: 'scan.tiff' })).toBeTruthy();
    cleanup();

    renderCard('?removeDocument=4');
    expect(screen.getByRole('alertdialog', { name: 'Remove scan.tiff?' })).toBeTruthy();
  });

  it('should not open for an unknown document or a removal the user may not do', () => {
    renderCard('?document=99');
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    mocks.canUpdate = false;
    renderCard('?removeDocument=4');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
