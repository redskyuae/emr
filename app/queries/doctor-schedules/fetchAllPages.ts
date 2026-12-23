import type { Paginated } from '@/app/api/lib/utils/types';
import { parseApiError } from '@/app/queries/api-error';

const PAGE_SIZE = 999;

/** Reads every page of a list: a roster with some schedules missing would show wrong days. */
export async function fetchAllPages<T>(
  path: string,
  filters: Record<string, string>,
  errorMessage: string
): Promise<T[]> {
  const rows: T[] = [];
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page += 1) {
    const params = new URLSearchParams({
      ...filters,
      page: String(page),
      limit: String(PAGE_SIZE),
    });
    const response = await fetch(`${path}?${params}`, { credentials: 'same-origin' });

    if (!response.ok) {
      throw await parseApiError(response, errorMessage);
    }

    const { data, meta } = (await response.json()) as Paginated<T>;
    rows.push(...data);
    totalPages = meta.totalPages;
  }

  return rows;
}
