'use client';

import { useState, type ReactNode } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

import { DocumentList } from './document-list';
import type { DocumentFile } from './document-preview-dialog';

/** Documents uploaded for a record that does not exist yet; they are saved together with it. */
export function PendingDocumentsCard({
  documents,
  description,
  uploadButton,
  onRemove,
  disabled,
}: {
  documents: DocumentFile[];
  description: string;
  uploadButton: ReactNode;
  onRemove: (document: DocumentFile) => void;
  /** Set while the record is being saved, when a change here would no longer reach it. */
  disabled: boolean;
}) {
  const [previewed, setPreviewed] = useState<DocumentFile | null>(null);

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>Documents</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {uploadButton}
      </CardHeader>
      <CardContent aria-live="polite">
        {documents.length > 0 ? (
          <DocumentList
            disabled={disabled}
            documents={documents}
            previewed={previewed}
            onRemove={onRemove}
            onPreview={setPreviewed}
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            PDF or image files (PNG, JPEG, WEBP, GIF, TIFF), up to 4.5MB each.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
