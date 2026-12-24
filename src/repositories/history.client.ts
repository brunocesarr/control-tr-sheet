import type { HistoryEntry } from '@/interfaces/history';
import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

export interface HistoryPageParams {
  limit?: number;
  rowKey?: string;
  from?: string;
  to?: string;
  /** The `nextCursor` of the previous page, with the same filters. */
  cursor?: string;
}

export interface ClientHistoryPage {
  entries: HistoryEntry[];
  nextCursor: string | null;
}

/**
 * One page of the change log, newest first. For "Carregar mais", e.g. with
 * useInfiniteQuery: getNextPageParam: (page) => page.nextCursor ?? undefined.
 */
export async function readHistoryPage(params: HistoryPageParams = {}): Promise<ClientHistoryPage> {
  const response = await apiManagerSheet.get<HistoryEntry[]>('/api/v1/history', { params });
  const header: unknown = response.headers?.['x-next-cursor'];
  return {
    entries: Array.isArray(response.data) ? response.data : [],
    nextCursor: typeof header === 'string' && header.length > 0 ? header : null,
  };
}
