'use client';

import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import { readSheetRevision } from '@/repositories/sheet-revision.client';

const POLL_MS = 30_000;

/** Its own key: under 'manager-sheet' it would be caught by the list's invalidations. */
export const SHEET_REVISION_QUERY_KEY = ['sheet-revision'] as const;

/**
 * Keeps the ITR list fresh without re-reading the whole sheet.
 *
 * Polls the write revision (one Redis GET on the server) every 30 s while the
 * tab is visible, and right away when the tab regains focus. When it moved —
 * another admin wrote, or this one did — the list query is invalidated once.
 *
 * Never refetches while a mutation of this tab is in flight: the refetch could
 * land before the write and wipe the optimistic update. The effect runs again
 * when the mutations settle, so the change is picked up then.
 *
 * Renders nothing. Without a Redis backend the server says `enabled: false`
 * and polling stops.
 */
export default function SheetRevisionWatcher() {
  const queryClient = useQueryClient();
  const mutating = useIsMutating();
  const seen = useRef<number | null>(null);

  const { data } = useQuery({
    queryKey: SHEET_REVISION_QUERY_KEY,
    queryFn: readSheetRevision,
    refetchInterval: (query) => (query.state.data?.enabled === false ? false : POLL_MS),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: false,
  });

  const revision = data?.revision ?? null;

  useEffect(() => {
    if (revision === null) return;
    if (seen.current === null) {
      seen.current = revision;
      return;
    }
    if (revision === seen.current || mutating > 0) return;

    seen.current = revision;
    void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY, exact: true });
  }, [revision, mutating, queryClient]);

  return null;
}
