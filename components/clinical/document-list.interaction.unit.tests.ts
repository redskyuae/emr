// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentList } from './document-list';
import type { DocumentFile } from './document-preview-dialog';

const pdf: DocumentFile = {
  fileSize: 20480,
  fileName: 'referral.pdf',
  contentType: 'application/pdf',
  fileUrl: 'https://abc.public.blob.vercel-storage.com/referral.pdf',
};
const image: DocumentFile = {
  ...pdf,
  fileName: 'card.png',
  contentType: 'image/png',
  fileUrl: 'https://abc.public.blob.vercel-storage.com/card.png',
};
const tiff: DocumentFile = { ...image, fileName: 'scan.tiff', contentType: 'image/tiff' };

function List(props: {
  documents: DocumentFile[];
  disabled?: boolean;
  onRemove?: (document: DocumentFile) => void;
}) {
  const [previewed, onPreview] = useState<DocumentFile | null>(null);
  return createElement(DocumentList<DocumentFile>, { ...props, previewed, onPreview });
}

const fetchMock = vi.fn();
const createObjectURL = vi.fn(() => 'blob:preview');
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function preview(document: DocumentFile) {
  render(createElement(List, { documents: [document] }));
  return userEvent.click(screen.getByRole('button', { name: `Preview ${document.fileName}` }));
}

describe('Document list', () => {
  it('should show a small preview of images and PDFs without being asked', async () => {
    fetchMock.mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });

    const { container } = render(createElement(List, { documents: [image, pdf] }));

    expect(container.querySelector('img')?.getAttribute('src')).toBe(image.fileUrl);
    const frame = await screen.findByTitle('First page of referral.pdf');
    expect(frame.getAttribute('src')).toMatch(/^blob:preview#/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should show a file icon when there is no small preview to draw', async () => {
    fetchMock.mockResolvedValue({ ok: false });

    const { container } = render(createElement(List, { documents: [tiff, pdf] }));

    await waitFor(() => expect(container.querySelectorAll('svg')).toHaveLength(2));
    expect(container.querySelector('img, iframe')).toBeNull();
  });

  it('should preview a PDF from memory and release it when closed', async () => {
    fetchMock.mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });

    await preview(pdf);

    const frame = await screen.findByTitle('Preview of referral.pdf');
    expect(frame.getAttribute('src')).toBe('blob:preview');
    expect(fetchMock).toHaveBeenCalledWith(pdf.fileUrl, expect.any(Object));

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview'));
  });

  it('should preview an image and link to the original file', async () => {
    await preview(image);

    expect(screen.getByAltText('Preview of card.png').getAttribute('src')).toBe(image.fileUrl);
    expect(screen.getByRole('link', { name: 'Open in new tab' }).getAttribute('href')).toBe(
      image.fileUrl
    );
  });

  it('should explain when a file type cannot be previewed', async () => {
    await preview(tiff);

    expect(screen.getByText('Preview not available')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open in new tab' })).toBeTruthy();
  });

  it('should explain when a PDF cannot be loaded', async () => {
    fetchMock.mockResolvedValue({ ok: false });

    await preview(pdf);

    expect(await screen.findByText('Preview not available')).toBeTruthy();
  });

  it('should offer Remove only when the caller handles it', async () => {
    const onRemove = vi.fn();
    const { rerender } = render(createElement(List, { documents: [pdf] }));
    expect(screen.queryByRole('button', { name: 'Remove referral.pdf' })).toBeNull();

    rerender(createElement(List, { documents: [pdf], onRemove }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove referral.pdf' }));
    expect(onRemove).toHaveBeenCalledWith(pdf);

    rerender(createElement(List, { documents: [pdf], onRemove, disabled: true }));
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Remove referral.pdf' }).disabled
    ).toBe(true);
  });
});
