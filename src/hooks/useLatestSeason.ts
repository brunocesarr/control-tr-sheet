import { useQuery } from '@tanstack/react-query';

import { useSeasonSettings } from '@/hooks/useSeasonDeadline';
import { fetchSeasonRecords, fetchSeasons } from '@/repositories/seasons.client';

/** Own prefix, apart from the archive screen's keys. */
export const SEASONS_QUERY_KEY = ['seasons-compare'] as const;

const STALE_MS = 10 * 60_000;

/**
 * The most recent closed season and, when `loadRecords`, its records.
 *
 * Only asked for when `enabled` (admins: the archive routes are admin-only)
 * and when the server has Firestore. The settings answer says so
 * (`editable`), which avoids a 503 on every page load in environments
 * without it.
 */
export function useLatestSeason(enabled: boolean, { loadRecords = false } = {}) {
  const { data: settings } = useSeasonSettings();
  const available = enabled && settings?.editable === true;

  const list = useQuery({
    queryKey: [...SEASONS_QUERY_KEY, 'list'],
    queryFn: fetchSeasons,
    enabled: available,
    staleTime: STALE_MS,
    retry: false,
  });
  const season = list.data?.[0] ?? null;

  const detail = useQuery({
    queryKey: [...SEASONS_QUERY_KEY, 'records', season?.id ?? ''],
    queryFn: () => fetchSeasonRecords(season?.id ?? ''),
    enabled: available && loadRecords && season !== null,
    staleTime: STALE_MS,
    retry: false,
  });

  return {
    available,
    season,
    records: detail.data?.records ?? null,
    isLoading: list.isLoading || detail.isLoading,
    error: list.error ?? detail.error,
  };
}
