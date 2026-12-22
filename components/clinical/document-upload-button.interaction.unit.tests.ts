// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAX_VISIT_DOCUMENT_BYTES } from '@/app/api/lib/modules/visit-document/schemas/visit-document-schema';

import { DocumentUploadButton } from './document-upload-button';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const stored = (file: File) => ({
  fileName: file.name,
  fileSize: file.size,
  contentType: file.type,
  fileUrl: `https://abc.public.blob.vercel-storage.com/${file.name}`,
});

function pdf(name: string, bytes = 4) {
  return new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
}

function renderButton(props: { maxFiles?: number } = {}) {
  const upload = vi.fn(async (file: File) => stored(file));
  const onUploaded = vi.fn();
  render(
    createElement(DocumentUploadButton, {
      label: 'Upload document',
      uploading: false,
      onUploaded,
      upload,
      ...props,
    })
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  return { input, upload, onUploaded };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Document upload button', () => {
  it('should upload every selected file and hand back its metadata', async () => {
    const { input, onUploaded } = renderButton();

    await userEvent.upload(input, [pdf('a.pdf'), pdf('b.pdf')]);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(2));
    expect(onUploaded.mock.calls.map(([document]) => document.fileName)).toEqual([
      'a.pdf',
      'b.pdf',
    ]);
  });

  it('should refuse a file over the limit without uploading it', async () => {
    const { input, upload } = renderButton();

    await userEvent.upload(input, pdf('large.pdf', MAX_VISIT_DOCUMENT_BYTES + 1));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('large.pdf is larger than 4.5MB.')
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it('should keep the remaining files when one upload fails', async () => {
    const { input, upload, onUploaded } = renderButton();
    upload.mockRejectedValueOnce(new Error('Could not upload the document'));

    await userEvent.upload(input, [pdf('a.pdf'), pdf('b.pdf')]);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledOnce());
    expect(toast.error).toHaveBeenCalled();
  });

  it('should stop at the number of files the record can still take', async () => {
    const { input, onUploaded } = renderButton({ maxFiles: 1 });

    await userEvent.upload(input, [pdf('a.pdf'), pdf('b.pdf')]);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledOnce());
    expect(toast.error).toHaveBeenCalledWith('Only 1 more document can be added.');
  });

  it('should be disabled once no more files can be added', () => {
    renderButton({ maxFiles: 0 });

    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Upload document' }).disabled
    ).toBe(true);
  });
});
