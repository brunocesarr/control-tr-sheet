'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useContext, useMemo } from 'react';
import {
  MdArrowBack,
  MdCheckCircle,
  MdDoneAll,
  MdErrorOutline,
  MdHistory,
  MdPersonSearch,
  MdRadioButtonUnchecked,
} from 'react-icons/md';
import { toast } from 'react-toastify';

import HistoryEntryItem from '@/components/history/HistoryEntryItem';
import Skeleton from '@/components/Skeleton';
import { AuthContext } from '@/contexts/useAuthContext';
import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import { checkCib, type CibCheck } from '@/helpers/cib';
import { formatIsoDate } from '@/helpers/delivery-pace';
import { producerSlug } from '@/helpers/producer-slug';
import { producerKey } from '@/helpers/producers';
import { rowNumberFromA1 } from '@/helpers/sheet-observations';
import { formatDocument } from '@/helpers/utils';
import { useLatestSeason } from '@/hooks/useLatestSeason';
import { useNow } from '@/hooks/useNow';
import type { SheetRowData } from '@/interfaces/tr-sheet';
import { readHistory } from '@/repositories/sheet.repository';
import { getManagerTable, setRowStatus, setSelectedRowsStatus } from '@/services/sheet.service';

const CIB_LABEL: Record<CibCheck, { label: string; className: string }> = {
  valid: { label: 'CIB conferido', className: 'text-emerald-700' },
  invalid: { label: 'Dígito do CIB não confere', className: 'text-amber-800' },
  unchecked: { label: 'CIB alfanumérico (não conferido)', className: 'text-slate-500' },
  empty: { label: 'Sem CIB', className: 'text-slate-500' },
};

const HISTORY_PER_PROPERTY = 20;
const HISTORY_SHOWN = 30;

const BUTTON =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold focus-ring transition-colors disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Everything about one producer (CPF/CNPJ) on one page: every property, its
 * status, CIB check, observations, how it stood in the last closed season
 * (admins), and the change history of all of them.
 *
 * Reads the same list query as the dashboard, so it costs no extra sheet
 * read when the list is already loaded. Status changes go through the same
 * routes as the list (operators allowed).
 */
export default function ProducerDetail({ slug }: { slug: string }) {
  const { data, isLoading, error } = useQuery<SheetRowData[], Error>({
    queryKey: SHEET_QUERY_KEY,
    queryFn: getManagerTable,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  /** Usually one group; more only if two documents share a slug. */
  const groups = useMemo(() => {
    const byKey = new Map<string, SheetRowData[]>();
    for (const row of data ?? []) {
      if (producerSlug(row.cpf) !== slug) continue;
      const key = producerKey(row.cpf);
      if (!key) continue;
      byKey.set(key, [...(byKey.get(key) ?? []), row]);
    }
    return [...byKey.entries()];
  }, [data, slug]);

  const back = (
    <Link
      href="/registros"
      className="inline-flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-slate-600 focus-ring hover:bg-slate-100 hover:text-slate-900">
      <MdArrowBack aria-hidden /> Registros
    </Link>
  );

  if (error) {
    return (
      <>
        {back}
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
          <MdErrorOutline aria-hidden className="mx-auto mb-2 text-2xl" />
          {error.message || 'Não foi possível carregar a planilha.'}
        </div>
      </>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3" aria-hidden>
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <>
        {back}
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-surface px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
            <MdPersonSearch aria-hidden className="text-2xl" />
          </span>
          <p className="text-sm font-semibold text-slate-900">Produtor não encontrado</p>
          <p className="max-w-sm text-xs text-slate-500">
            O CPF/CNPJ pode ter sido corrigido ou os registros excluídos da planilha.
          </p>
        </div>
      </>
    );
  }

  return (
    <>
      {back}
      {groups.map(([key, rows]) => (
        <ProducerSection key={key} rows={rows} />
      ))}
    </>
  );
}

function ProducerSection({ rows }: { rows: SheetRowData[] }) {
  const queryClient = useQueryClient();
  const now = useNow();
  const { isAdmin } = useContext(AuthContext);
  const season = useLatestSeason(isAdmin, { loadRecords: true });

  const first = rows[0]!;
  const name = rows.reduce(
    (longest, row) => (row.name.length > longest.length ? row.name : longest),
    ''
  );
  const done = rows.filter((row) => row.hasDone).length;
  const pendingRows = rows.filter((row) => !row.hasDone);
  const percent = Math.round((done / rows.length) * 100);
  const headingId = `producer-${first.rowKey}`;

  const seasonByKey = useMemo(
    () => new Map((season.records ?? []).map((record) => [record.rowKey, record])),
    [season.records]
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ['history'] });
  };

  const toggle = useMutation({
    mutationFn: ({ row, hasDone }: { row: SheetRowData; hasDone: boolean }) =>
      setRowStatus(row, hasDone),
    onSuccess: (_result, { row, hasDone }) => {
      toast.success(
        `${row.imovelRural || row.name} marcado como ${hasDone ? 'entregue' : 'pendente'}.`
      );
    },
    onError: (failure) => {
      toast.error(
        failure instanceof Error ? failure.message : 'Não foi possível atualizar o status.'
      );
    },
    onSettled: refresh,
  });

  const markAll = useMutation({
    mutationFn: (targets: SheetRowData[]) => setSelectedRowsStatus(targets, true),
    onSuccess: (_result, targets) => {
      toast.success(
        targets.length === 1
          ? '1 imóvel marcado como entregue.'
          : `${targets.length} imóveis marcados como entregues.`
      );
    },
    onError: (failure) => {
      toast.error(
        failure instanceof Error ? failure.message : 'Não foi possível atualizar os status.'
      );
    },
    onSettled: refresh,
  });

  const busy = toggle.isPending || markAll.isPending;

  const rowKeys = useMemo(() => [...new Set(rows.map((row) => row.rowKey))], [rows]);
  const history = useQueries({
    queries: rowKeys.map((rowKey) => ({
      queryKey: ['history', 'record', rowKey],
      queryFn: () => readHistory({ limit: HISTORY_PER_PROPERTY, rowKey }),
      staleTime: 60_000,
    })),
    combine: (results) => ({
      entries: results.flatMap((result) => result.data ?? []),
      isLoading: results.some((result) => result.isLoading),
      failed: results.some((result) => result.isError),
    }),
  });

  const timeline = useMemo(
    () =>
      [...history.entries]
        .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
        .slice(0, HISTORY_SHOWN),
    [history.entries]
  );

  return (
    <div className="flex flex-col gap-4">
      {/* ── Producer ─────────────────────────────────────────────────── */}
      <section
        aria-labelledby={headingId}
        className="rounded-2xl border border-slate-200 bg-surface p-4 shadow-card sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 id={headingId} className="text-lg font-semibold text-slate-900">
              {name || 'Sem nome'}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-slate-600">
              <span className="font-mono">{formatDocument(first.cpf)}</span>
              <span>{first.documentType === 'cnpj' ? 'CNPJ' : 'CPF'}</span>
              {!first.isDocumentValid && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                  Documento inválido
                </span>
              )}
            </p>
          </div>
          {pendingRows.length > 0 && (
            <button
              type="button"
              onClick={() => markAll.mutate(pendingRows)}
              disabled={busy}
              className={`${BUTTON} bg-emerald-600 text-white hover:bg-emerald-500`}>
              <MdDoneAll aria-hidden className="text-base" />
              Marcar todos como entregues
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <p className="text-sm text-slate-700">
            {done} de {rows.length} {rows.length === 1 ? 'imóvel entregue' : 'imóveis entregues'}
          </p>
          <div
            role="progressbar"
            aria-label="Imóveis entregues"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      </section>

      {/* ── Properties ───────────────────────────────────────────────── */}
      <section aria-labelledby={`${headingId}-properties`} className="flex flex-col gap-2">
        <h3
          id={`${headingId}-properties`}
          className="px-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          Imóveis
        </h3>
        <ul className="flex flex-col gap-2">
          {rows.map((row) => {
            const cib = CIB_LABEL[row.cibStatus ?? checkCib(row.cib)];
            const then = seasonByKey.get(row.rowKey);
            const line = rowNumberFromA1(row.cellRange);
            const label = row.imovelRural || row.cib || (line ? `linha ${line}` : 'imóvel');
            const StatusIcon = row.hasDone ? MdCheckCircle : MdRadioButtonUnchecked;
            return (
              <li
                key={row.cellRange}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">
                    {row.imovelRural || 'Imóvel sem nome'}
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                    <span className="tabular-nums">CIB {row.cib || '—'}</span>
                    <span className={cib.className}>{cib.label}</span>
                    {line && <span className="tabular-nums">Linha {line}</span>}
                  </p>
                  {row.observations && (
                    <p className="mt-1 text-xs whitespace-pre-line text-slate-600">
                      {row.observations}
                    </p>
                  )}
                  {season.season && (
                    <p className="mt-1 text-xs text-slate-500">
                      {then
                        ? `${season.season.label}: ${then.hasDone ? 'entregue' : 'pendente'}`
                        : `Não estava em ${season.season.label}`}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                      row.hasDone ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                    }`}>
                    <StatusIcon aria-hidden />
                    {row.hasDone ? 'Entregue' : 'Pendente'}
                    {row.hasDone && row.deliveredAt ? ` em ${formatIsoDate(row.deliveredAt)}` : ''}
                  </span>
                  <button
                    type="button"
                    aria-label={`Marcar ${label} como ${row.hasDone ? 'pendente' : 'entregue'}`}
                    onClick={() => toggle.mutate({ row, hasDone: !row.hasDone })}
                    disabled={busy}
                    className={`${BUTTON} border border-slate-200 bg-surface text-slate-700 hover:bg-slate-50 hover:text-slate-900`}>
                    {row.hasDone ? 'Marcar pendente' : 'Marcar entregue'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ── History ──────────────────────────────────────────────────── */}
      <section aria-labelledby={`${headingId}-history`} className="flex flex-col gap-2">
        <h3
          id={`${headingId}-history`}
          className="flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <MdHistory aria-hidden className="text-sm" /> Histórico
        </h3>
        {history.isLoading ? (
          <Skeleton className="h-24 rounded-2xl" />
        ) : timeline.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-surface p-4 text-sm text-slate-500">
            {history.failed
              ? 'Não foi possível carregar o histórico.'
              : 'Nenhuma alteração registrada para estes imóveis.'}
          </p>
        ) : (
          <ol className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-card">
            {timeline.map((entry, index) => (
              <HistoryEntryItem
                key={`${entry.at}-${entry.rowKey}-${index}`}
                entry={entry}
                now={now}
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
