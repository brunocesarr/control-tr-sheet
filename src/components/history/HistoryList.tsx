'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import {
  MdClose,
  MdDownload,
  MdErrorOutline,
  MdExpandMore,
  MdHistory,
  MdRefresh,
  MdSearch,
} from 'react-icons/md';

import HistoryEntryItem from '@/components/history/HistoryEntryItem';
import { ACTION_STYLE } from '@/components/history/history-format';
import Skeleton from '@/components/Skeleton';
import { historyToCsv, downloadCsv } from '@/helpers/csv';
import { todayIso } from '@/helpers/delivery-pace';
import { useNow } from '@/hooks/useNow';
import type { HistoryAction, HistoryEntry } from '@/interfaces/history';
import { readHistoryPage } from '@/repositories/history.client';

/** Entries per page; "Carregar mais" fetches the next page of the period. */
const PAGE_SIZE = 1000;

const PERIODS = [
  { value: '7', label: 'Últimos 7 dias' },
  { value: '30', label: 'Últimos 30 dias' },
  { value: '90', label: 'Últimos 90 dias' },
  { value: 'year', label: 'Este ano' },
  { value: 'all', label: 'Tudo' },
  { value: 'custom', label: 'Escolher datas…' },
] as const;
type Period = (typeof PERIODS)[number]['value'];

const ACTIONS = Object.keys(ACTION_STYLE) as HistoryAction[];

/** Plural labels for the summary chips. */
const ACTION_LABELS: Record<HistoryAction, string> = {
  Status: 'Status',
  'Status em lote': 'Em lote',
  'Zerar temporada': 'Temporada zerada',
  Observação: 'Observações',
  Inclusão: 'Inclusões',
  Exclusão: 'Exclusões',
  Edição: 'Edições',
};

function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Brasília dates for a period, both included; undefined = unbounded. */
function periodRange(period: Period, custom: { from: string; to: string }, today: string) {
  switch (period) {
    case '7':
    case '30':
    case '90':
      return { from: shiftDay(today, -(Number(period) - 1)), to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'custom':
      return { from: custom.from || undefined, to: custom.to || undefined };
    default:
      return { from: undefined, to: undefined };
  }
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

const SELECT =
  'h-10 min-w-0 rounded-xl border border-slate-200 bg-surface px-3 text-sm text-slate-700 shadow-card focus-ring transition-colors hover:border-slate-300';

/**
 * The change log, newest first, grouped by day. One responsive list rather
 * than a table: each entry is a sentence ("Bruna marcou ANA como entregue"),
 * which reads the same on a phone and a desktop.
 *
 * The period is applied by the server and loaded a page at a time
 * ("Carregar mais", cursor in X-Next-Cursor); action, person and text filter
 * what was loaded, instantly.
 */
export default function HistoryList() {
  const now = useNow();
  const ids = { period: useId(), action: useId(), person: useId(), from: useId(), to: useId() };
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [period, setPeriod] = useState<Period>('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [action, setAction] = useState<HistoryAction | 'all'>('all');
  const [person, setPerson] = useState('all');

  const today = todayIso();
  const range = periodRange(period, custom, today);

  const {
    data,
    isLoading,
    error,
    refetch,
    isFetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['history', 'feed', range.from ?? '', range.to ?? ''],
    queryFn: ({ pageParam }) =>
      readHistoryPage({ limit: PAGE_SIZE, from: range.from, to: range.to, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const entries = useMemo<HistoryEntry[]>(
    () => data?.pages.flatMap((page) => page.entries) ?? [],
    [data]
  );

  /** People who appear in what was loaded, by e-mail (names can repeat). */
  const people = useMemo(() => {
    const byEmail = new Map<string, string>();
    for (const entry of entries) {
      const key = entry.email || entry.user;
      if (!byEmail.has(key)) byEmail.set(key, entry.user);
    }
    return [...byEmail].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [entries]);

  const filtered = useMemo(() => {
    const needle = normalise(deferredQuery.trim());
    const digits = deferredQuery.replace(/\D/g, '');
    return entries.filter((entry) => {
      if (action !== 'all' && entry.action !== action) return false;
      if (person !== 'all' && (entry.email || entry.user) !== person) return false;
      if (!needle) return true;
      return (
        normalise(`${entry.name} ${entry.user} ${entry.email} ${entry.cib}`).includes(needle) ||
        (digits.length >= 3 && entry.cpf.replace(/\D/g, '').includes(digits))
      );
    });
  }, [entries, deferredQuery, action, person]);

  /** Per-action counts of what the person and text filters leave. */
  const counts = useMemo(() => {
    const result = new Map<HistoryAction, number>();
    const needle = normalise(deferredQuery.trim());
    for (const entry of entries) {
      if (person !== 'all' && (entry.email || entry.user) !== person) continue;
      if (needle && !normalise(`${entry.name} ${entry.user} ${entry.cib}`).includes(needle)) {
        continue;
      }
      result.set(entry.action, (result.get(entry.action) ?? 0) + 1);
    }
    return result;
  }, [entries, person, deferredQuery]);

  const groups = useMemo(() => {
    const byDay = new Map<string, HistoryEntry[]>();
    for (const entry of filtered) {
      const key = entry.at.slice(0, 10);
      byDay.set(key, [...(byDay.get(key) ?? []), entry]);
    }
    return [...byDay.values()];
  }, [filtered]);

  const hasFilters = query !== '' || action !== 'all' || person !== 'all';
  const clearFilters = () => {
    setQuery('');
    setAction('all');
    setPerson('all');
  };

  return (
    <>
      <div className="sticky top-14 z-20 -mx-4 flex flex-col gap-2 bg-slate-50/90 px-4 py-2 backdrop-blur-md sm:top-16 sm:-mx-6 sm:px-6">
        <div className="flex items-center gap-2">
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
              className="h-11 w-full rounded-xl border border-slate-200 bg-surface pr-11 pl-10 text-sm text-slate-900 shadow-card transition outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 [&::-webkit-search-cancel-button]:hidden"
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
            onClick={() => downloadCsv(historyToCsv(filtered), `historico-${today}.csv`)}
            disabled={filtered.length === 0}
            aria-label="Exportar CSV"
            title="Exporta as alterações filtradas em CSV (compatível com Excel pt-BR)"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-3 text-sm font-medium text-slate-600 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50">
            <MdDownload aria-hidden className="text-lg" />
            <span className="hidden sm:inline">CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Atualizar histórico"
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-surface text-slate-600 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-60">
            <MdRefresh aria-hidden className={`text-lg ${isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <label htmlFor={ids.period} className="sr-only">
            Período
          </label>
          <select
            id={ids.period}
            value={period}
            onChange={(event) => setPeriod(event.target.value as Period)}
            className={SELECT}>
            {PERIODS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <label htmlFor={ids.action} className="sr-only">
            Ação
          </label>
          <select
            id={ids.action}
            value={action}
            onChange={(event) => setAction(event.target.value as HistoryAction | 'all')}
            className={SELECT}>
            <option value="all">Todas as ações</option>
            {ACTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>

          <label htmlFor={ids.person} className="sr-only">
            Pessoa
          </label>
          <select
            id={ids.person}
            value={person}
            onChange={(event) => setPerson(event.target.value)}
            className={`${SELECT} col-span-2 sm:col-span-1`}>
            <option value="all">Todas as pessoas</option>
            {people.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>

          {period === 'custom' && (
            <div className="col-span-2 flex items-center gap-2">
              <label htmlFor={ids.from} className="text-xs text-slate-500">
                De
              </label>
              <input
                id={ids.from}
                type="date"
                value={custom.from}
                max={custom.to || today}
                onChange={(event) => setCustom((value) => ({ ...value, from: event.target.value }))}
                className={`${SELECT} flex-1`}
              />
              <label htmlFor={ids.to} className="text-xs text-slate-500">
                até
              </label>
              <input
                id={ids.to}
                type="date"
                value={custom.to}
                min={custom.from || undefined}
                max={today}
                onChange={(event) => setCustom((value) => ({ ...value, to: event.target.value }))}
                className={`${SELECT} flex-1`}
              />
            </div>
          )}

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="col-span-2 h-10 rounded-xl px-3 text-sm font-medium text-emerald-700 focus-ring hover:bg-emerald-50 sm:col-span-1">
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {!isLoading && !error && entries.length > 0 && (
        <div aria-live="polite" className="flex flex-col gap-2">
          <p className="px-1 text-sm text-slate-600">
            <strong className="font-semibold text-slate-900 tabular-nums">
              {filtered.length.toLocaleString('pt-BR')}
            </strong>{' '}
            {filtered.length === 1 ? 'alteração' : 'alterações'}
            {filtered.length !== entries.length &&
              ` de ${entries.length.toLocaleString('pt-BR')} no período`}
          </p>
          <ul aria-label="Alterações por ação" className="flex flex-wrap gap-1.5">
            {ACTIONS.filter((value) => counts.get(value)).map((value) => {
              const { icon: Icon, className } = ACTION_STYLE[value];
              const selected = action === value;
              return (
                <li key={value}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setAction(selected ? 'all' : value)}
                    className={`inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs font-medium focus-ring transition-colors ${
                      selected
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-surface text-slate-600 hover:border-slate-300'
                    }`}>
                    <span className={`grid size-5 place-items-center rounded-full ${className}`}>
                      <Icon aria-hidden className="text-xs" />
                    </span>
                    {ACTION_LABELS[value]}
                    <span className="text-slate-400 tabular-nums">{counts.get(value)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {hasNextPage && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Há alterações mais antigas neste período. Os filtros valem só para o que já foi
              carregado: use “Carregar mais” no fim da lista para incluí-las.
            </p>
          )}
        </div>
      )}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
          <MdErrorOutline aria-hidden className="mx-auto mb-2 text-2xl" />
          {(error as Error).message || 'Não foi possível carregar o histórico.'}
        </div>
      ) : isLoading ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-12 rounded-lg" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-surface px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
            <MdHistory aria-hidden className="text-2xl" />
          </span>
          <p className="text-sm font-semibold text-slate-900">
            {hasFilters ? 'Nada encontrado' : 'Nenhuma alteração neste período'}
          </p>
          <p className="max-w-sm text-xs text-slate-500">
            {hasFilters
              ? 'Tente outra busca, ação ou pessoa.'
              : 'Cada marcação, observação, inclusão, edição ou exclusão feita pelo painel aparece aqui, com quem fez e quando.'}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-1 rounded-lg px-3 py-1.5 text-sm font-medium text-emerald-700 focus-ring hover:bg-emerald-50">
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        groups.map((dayEntries) => (
          <section
            key={dayEntries[0]?.at.slice(0, 10)}
            aria-label={dayLabel(dayEntries[0]?.at ?? '', now)}>
            <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {dayLabel(dayEntries[0]?.at ?? '', now)}
            </h2>
            <ol className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-card">
              {dayEntries.map((entry, index) => (
                <HistoryEntryItem
                  key={`${entry.at}-${entry.rowKey}-${index}`}
                  entry={entry}
                  now={now}
                />
              ))}
            </ol>
          </section>
        ))
      )}

      {!error && !isLoading && hasNextPage && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-4 text-sm font-medium text-slate-700 shadow-card focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60">
            <MdExpandMore aria-hidden className="text-lg" />
            {isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
          </button>
        </div>
      )}
    </>
  );
}
