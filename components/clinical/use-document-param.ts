'use client';

import { parseAsInteger, useQueryState } from 'nuqs';

/** The saved document a URL parameter names, so an open dialog survives a refresh. */
export function useDocumentParam<TDocument extends { id: number }>(
  param: 'document' | 'removeDocument',
  documents: TDocument[]
) {
  const [id, setId] = useQueryState(param, parseAsInteger);

  return [
    documents.find((document) => document.id === id) ?? null,
    (document: TDocument | null) => void setId(document?.id ?? null),
  ] as const;
}
