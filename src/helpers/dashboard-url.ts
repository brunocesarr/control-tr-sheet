import type { StatusFilter } from '@/contexts/useSheetContext';

/**
 * The dashboard's filter in the address bar: shareable ("send me the pending
 * list"), bookmarkable, and the browser's back button steps through it.
 *
 *   /registros?busca=862.103.006-34&status=pendentes&pagina=2
 *
 * Defaults are omitted, so the plain list stays at /registros. Old /home
 * links with these params are redirected there by proxy.ts.
 */
export interface DashboardQuery {
  keyword: string;
  status: StatusFilter;
  page: number;
}

export const DEFAULT_DASHBOARD_QUERY: DashboardQuery = { keyword: '', status: 'all', page: 1 };

const STATUS_SLUGS: Record<Exclude<StatusFilter, 'all'>, string> = {
  done: 'entregues',
  pending: 'pendentes',
  'invalid-document': 'documento-invalido',
  duplicates: 'duplicados',
};

const STATUS_BY_SLUG = new Map(
  Object.entries(STATUS_SLUGS).map(([status, slug]) => [slug, status as StatusFilter])
);

const PARAMS = { keyword: 'busca', status: 'status', page: 'pagina' } as const;
const MAX_KEYWORD = 100;
const MAX_PAGE = 10_000;

/** Unknown or malformed values fall back to the defaults instead of failing. */
export function parseDashboardQuery(search: string): DashboardQuery {
  const params = new URLSearchParams(search);
  const keyword = (params.get(PARAMS.keyword) ?? '').slice(0, MAX_KEYWORD);
  const status = STATUS_BY_SLUG.get(params.get(PARAMS.status) ?? '') ?? 'all';
  const rawPage = params.get(PARAMS.page) ?? '';
  const page = /^\d{1,5}$/.test(rawPage) ? Math.min(Math.max(Number(rawPage), 1), MAX_PAGE) : 1;
  return { keyword, status, page };
}

/**
 * The query string for this state, keeping any unrelated params already in
 * `currentSearch`. Returns '' or '?…'.
 */
export function buildDashboardSearch(query: DashboardQuery, currentSearch = ''): string {
  const params = new URLSearchParams(currentSearch);
  const keyword = query.keyword.trim();

  if (keyword) params.set(PARAMS.keyword, keyword.slice(0, MAX_KEYWORD));
  else params.delete(PARAMS.keyword);

  if (query.status === 'all') params.delete(PARAMS.status);
  else params.set(PARAMS.status, STATUS_SLUGS[query.status]);

  if (query.page > 1) params.set(PARAMS.page, String(query.page));
  else params.delete(PARAMS.page);

  const search = params.toString();
  return search ? `?${search}` : '';
}
