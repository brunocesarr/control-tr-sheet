import { useQuery } from '@tanstack/react-query';

import { clientEnv } from '@/configs/env.client';
import { fetchSeasonSettings } from '@/repositories/settings.client';

export const SEASON_SETTINGS_QUERY_KEY = ['settings', 'season'] as const;

/** The season settings from the server (needs a QueryProvider above). */
export function useSeasonSettings() {
  return useQuery({
    queryKey: SEASON_SETTINGS_QUERY_KEY,
    queryFn: fetchSeasonSettings,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

/**
 * The deadline in force: the one set on screen, else
 * NEXT_PUBLIC_SEASON_DEADLINE, else null (no countdown). Until the server
 * answers, or if it fails, the environment value is used, as before.
 */
export function useSeasonDeadline(): string | null {
  const { data } = useSeasonSettings();
  return data?.override ?? clientEnv.seasonDeadline;
}
