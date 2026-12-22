'use client';

import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useMemo, useState } from 'react';
import {
  MdClose,
  MdDoneAll,
  MdErrorOutline,
  MdHistory,
  MdNotes,
  MdRefresh,
  MdRestartAlt,
  MdSearch,
  MdToggleOn,
} from 'react-icons/md';

import Skeleton from '@/components/Skeleton';
import { formatRelativeTime } from '@/helpers/relative-time';
import { useNow } from '@/hooks/useNow';
import type { HistoryAction, HistoryEntry } from '@/interfaces/history';
import { readHistory } from '@/repositories/sheet.repository';

const ACTION_STYLE: Record<HistoryAction, { icon: typeof MdHistory; className: string }> = {
  Status: { icon: MdToggleOn, className: 'bg-emerald-50 text-emerald-700' },
  'Status em lote': { icon: MdDoneAll, className: 'bg-emerald-50 text-emerald-700' },
  'Zerar temporada': { icon: MdRestartAlt, className: 'bg-red-50 text-red-700' },
  Observação: { icon: MdNotes, className: 'bg-sky-50 text-sky-700' },
};

/** Entries are stored as Brasília wall-clock time ('YYYY-MM-DD HH:mm:ss'). */
function toTimestamp(at: string): number {
  const parsed = Date.parse(`${at.replace(' ', 'T')}-03:00`);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function dayLabel(at: string, now: number): string {
  const day = at.slice(0, 10);
  const today = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const yesterday = new Date(now - 86_400_000).toLocaleDateString('sv-SE', {
    timeZone: 'America/Sao_Paulo',
  });
  if (day === today) return 'Hoje';
  if (day === yesterday) return 'Ontem';
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

function normalise(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** One readable sentence per change: who did what to whom. */
function describe(entry: HistoryEntry) {
  switch (entry.action) {
    case 'Zerar temporada':
      return (
        <>
          zerou a temporada <span className="text-slate-500">({entry.name})</span>
        </>
      );
    case 'Observação':
      return (
        <>
          {entry.after ? 'editou a observação de' : 'removeu a observação de'}{' '}
          <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong>
        </>
      );
    default:
      return (
        <>
          marcou <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong> como{' '}
          <span
            className={`font-semibold ${
              entry.after === entry.before
                ? 'text-slate-700'
                : /^N[ÃA]O /i.test(entry.after)
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}>
            {entry.after.toLowerCase()}
          </span>
          {entry.action === 'Status em lote' && <span className="text-slate-500"> (em lote)</span>}
        </>
      );
  }
}

/**
 * The change log, newest first, grouped by day. One responsive list rather
 * than a table: each entry is a sentence ("Bruna marcou ANA como entregue"),
 * which reads the same on a phone and a desktop.
 */
export default function HistoryList() {
  const now = useNow();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['history'],
    queryFn: () => readHistory({ limit: 500 }),
  });

  const groups = useMemo(() => {
    const needle = normalise(deferredQuery.trim());
    const digits = deferredQuery.replace(/\D/g, '');
    const entries = (data ?? []).filter((entry) => {
      if (!needle) return true;
      return (
        normalise(`${entry.name} ${entry.user} ${entry.email} ${entry.cib}`).includes(needle) ||
        (digits.length >= 3 && entry.cpf.replace(/\D/g, '').includes(digits))
      );
    });

    const byDay = new Map<string, HistoryEntry[]>();
    for (const entry of entries) {
      const key = entry.at.slice(0, 10);
      byDay.set(key, [...(byDay.get(key) ?? []), entry]);
    }
    return [...byDay.values()];
  }, [data, deferredQuery]);

  return (
    <>
      <div className="sticky top-14 z-20 -mx-4 flex items-center gap-2 bg-slate-50/90 px-4 py-2 backdrop-blur-md sm:top-16 sm:-mx-6 sm:px-6">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar no histórico</span>
          <MdSearch
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-lg text-slate-400"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por registro, CPF ou usuário…"
            enterKeyHint="search"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pr-11 pl-10 text-sm text-slate-900 shadow-card transition outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 focus-ring hover:bg-slate-100 hover:text-slate-700">
              <MdClose aria-hidden />
            </button>
          )}
        </label>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label="Atualizar histórico"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-60">
          <MdRefresh aria-hidden className={`text-lg ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
          <MdErrorOutline aria-hidden className="mx-auto mb-2 text-2xl" />
          {(error as Error).message || 'Não foi possível carregar o histórico.'}
        </div>
      ) : isLoading ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-12 rounded-lg" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
            <MdHistory aria-hidden className="text-2xl" />
          </span>
          <p className="text-sm font-semibold text-slate-900">
            {query ? 'Nada encontrado' : 'Nenhuma alteração registrada ainda'}
          </p>
          <p className="max-w-sm text-xs text-slate-500">
            {query
              ? 'Tente outro nome, CPF ou usuário.'
              : 'Cada marcação, observação ou alteração em lote feita pelo painel aparece aqui, com quem fez e quando.'}
          </p>
        </div>
      ) : (
        groups.map((entries) => (
          <section
            key={entries[0]?.at.slice(0, 10)}
            aria-label={dayLabel(entries[0]?.at ?? '', now)}>
            <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {dayLabel(entries[0]?.at ?? '', now)}
            </h2>
            <ol className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
              {entries.map((entry, index) => {
                const { icon: Icon, className } = ACTION_STYLE[entry.action] ?? ACTION_STYLE.Status;
                const timestamp = toTimestamp(entry.at);
                return (
                  <li key={`${entry.at}-${entry.rowKey}-${index}`} className="flex gap-3 p-4">
                    <span
                      className={`grid size-9 shrink-0 place-items-center rounded-xl ${className}`}>
                      <Icon aria-hidden className="text-lg" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-snug text-slate-700">
                        <span className="font-semibold text-slate-900">{entry.user}</span>{' '}
                        {describe(entry)}
                      </p>
                      {entry.action === 'Observação' && entry.after && (
                        <p className="mt-1 line-clamp-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                          “{entry.after}”
                        </p>
                      )}
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                        <time dateTime={new Date(timestamp || 0).toISOString()} title={entry.at}>
                          {entry.at.slice(11, 16)}
                          {now > 0 && timestamp > 0 && ` · ${formatRelativeTime(timestamp, now)}`}
                        </time>
                        {entry.row !== null && <span>Linha {entry.row}</span>}
                        {entry.cpf && <span className="font-mono">{entry.cpf}</span>}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
    </>
  );
}
