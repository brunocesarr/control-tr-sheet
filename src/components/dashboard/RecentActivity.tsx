'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useContext } from 'react';
import { MdArrowForward, MdHistory } from 'react-icons/md';

import DashboardCard from '@/components/dashboard/DashboardCard';
import {
  ACTION_STYLE,
  describeHistoryEntry,
  toTimestamp,
} from '@/components/history/history-format';
import Skeleton from '@/components/Skeleton';
import { SheetContext } from '@/contexts/useSheetContext';
import { formatRelativeTime } from '@/helpers/relative-time';
import { useNow } from '@/hooks/useNow';
import { readHistory } from '@/repositories/sheet.repository';

const LIMIT = 5;

/** The last few changes, with a link to the full history. */
export default function RecentActivity() {
  const now = useNow();
  const { dataUpdatedAt } = useContext(SheetContext);

  // Keyed on the sheet's last fetch: after a write refetches the sheet, the
  // list follows. Previous entries stay on screen while it reloads.
  const { data, isLoading, error } = useQuery({
    queryKey: ['history', 'recent', dataUpdatedAt],
    queryFn: () => readHistory({ limit: LIMIT }),
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  });

  return (
    <DashboardCard
      title="Atividade recente"
      titleId="recent-activity-title"
      action={
        <Link
          href="/history"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-emerald-700 focus-ring transition-colors hover:bg-emerald-50">
          Ver histórico
          <MdArrowForward aria-hidden />
        </Link>
      }>
      {isLoading ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="size-8 rounded-lg" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-slate-500">
          Não foi possível carregar a atividade.
        </p>
      ) : !data || data.length === 0 ? (
        <p className="flex flex-1 items-center justify-center gap-2 py-8 text-sm text-slate-500">
          <MdHistory aria-hidden className="text-lg" />
          Nenhuma alteração registrada ainda.
        </p>
      ) : (
        <ol className="flex flex-col gap-3.5">
          {data.slice(0, LIMIT).map((entry, index) => {
            const style = ACTION_STYLE[entry.action] ?? ACTION_STYLE.Status;
            const Icon = style.icon;
            const timestamp = toTimestamp(entry.at);
            return (
              <li key={`${entry.at}-${index}`} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={`grid size-8 shrink-0 place-items-center rounded-lg text-base ${style.className}`}>
                  <Icon />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug text-slate-700">
                    <span className="font-medium text-slate-900">{entry.user || 'Alguém'}</span>{' '}
                    {describeHistoryEntry(entry)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    <time dateTime={entry.at.replace(' ', 'T')}>
                      {now && timestamp
                        ? formatRelativeTime(timestamp, now)
                        : entry.at.slice(0, 16)}
                    </time>
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </DashboardCard>
  );
}
