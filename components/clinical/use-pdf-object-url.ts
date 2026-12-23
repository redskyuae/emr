import { useEffect, useState } from 'react';

/**
 * Reads a stored PDF and returns an in-memory URL to frame. Blob storage answers with a
 * Content-Security-Policy that can stop a browser from framing the file's own URL.
 */
export function usePdfObjectUrl(fileUrl: string) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let createdUrl: string | null = null;

    async function load() {
      try {
        const response = await fetch(fileUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('Could not read the document');

        const content = await response.arrayBuffer();
        if (controller.signal.aborted) return;

        createdUrl = URL.createObjectURL(new Blob([content], { type: 'application/pdf' }));
        setObjectUrl(createdUrl);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }

    void load();

    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [fileUrl]);

  return { objectUrl, failed };
}
