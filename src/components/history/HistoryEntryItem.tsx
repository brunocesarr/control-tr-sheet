'use client';

import {
  ACTION_STYLE,
  describeHistoryEntry,
  toTimestamp,
} from '@/components/history/history-format';
import { formatRelativeTime } from '@/helpers/relative-time';
import type { HistoryEntry } from '@/interfaces/history';

interface HistoryEntryItemProps {
  entry: HistoryEntry;
  now: number;
  /** Show the date too (lists not grouped by day). */
  withDate?: boolean;
}

/** One change as a sentence, shared by the history page and a record's history. */
export default function HistoryEntryItem({ entry, now, withDate = false }: HistoryEntryItemProps) {
  const { icon: Icon, className } = ACTION_STYLE[entry.action] ?? ACTION_STYLE.Status;
  const timestamp = toTimestamp(entry.at);
  const [year, month, day] = entry.at.slice(0, 10).split('-');

  return (
    <li className="flex gap-3 p-4">
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${className}`}>
        <Icon aria-hidden className="text-lg" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug text-slate-700">
          <span className="font-semibold text-slate-900">{entry.user}</span>{' '}
          {describeHistoryEntry(entry)}
        </p>
        {entry.action === 'Observação' && entry.after && (
          <p className="mt-1 line-clamp-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
            “{entry.after}”
          </p>
        )}
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
          <time dateTime={new Date(timestamp || 0).toISOString()} title={entry.at}>
            {withDate && `${day}/${month}/${year} `}
            {entry.at.slice(11, 16)}
            {now > 0 && timestamp > 0 && ` · ${formatRelativeTime(timestamp, now)}`}
          </time>
          {entry.row !== null && <span>Linha {entry.row}</span>}
          {entry.cpf && <span className="font-mono">{entry.cpf}</span>}
        </p>
      </div>
    </li>
  );
}
