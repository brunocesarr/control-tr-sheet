'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useContext, useMemo, useState } from 'react';
import { MdCompareArrows, MdWarningAmber } from 'react-icons/md';

import Skeleton from '@/components/Skeleton';
import { AuthContext } from '@/contexts/useAuthContext';
import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import { compareSeason, groupByProducer } from '@/helpers/season-compare';
import { useLatestSeason } from '@/hooks/useLatestSeason';
import type { SheetRowData } from '@/interfaces/tr-sheet';
import { getManagerTable } from '@/services/sheet.service';

const PREVIEW = 8;

/**
 * The last closed season against this one: who delivered then and is still
 * pending now, each linking to the producer page. Admins only (the archive
 * routes are admin-only); renders nothing without a closed season.
 *
 * The season's records (one per row of the sheet back then) load only when
 * asked for, and are compared with the rows already in the browser, so the
 * numbers follow every click without fetching the season again.
 */
export default function SeasonComparisonCard() {
  const { isAdmin } = useContext(AuthContext);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { available, season, records, isLoading, error } = useLatestSeason(isAdmin, {
    loadRecords: open,
  });

  // Same query (and cache) as the SheetProvider on the page.
  const { data: rows } = useQuery<SheetRowData[], Error>({
    queryKey: SHEET_QUERY_KEY,
    queryFn: getManagerTable,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
    enabled: open,
  });

  const comparison = useMemo(() => {
    if (!records) return null;
    const current = rows ? new Map(rows.map((row) => [row.rowKey, row.hasDone])) : undefined;
    return compareSeason(records, current);
  }, [records, rows]);

  const producers = useMemo(
    () => (comparison ? groupByProducer(comparison.deliveredThenPendingNow) : []),
    [comparison]
  );

  if (!available || error) return null;
  if (!season) return isLoading ? <Skeleton className="h-28 rounded-2xl" /> : null;

  const shown = expanded ? producers : producers.slice(0, PREVIEW);
  const pending = comparison?.deliveredThenPendingNow.length ?? 0;

  return (
    <section
      aria-labelledby="season-compare-title"
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-surface p-4 shadow-card sm:p-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700">
            <MdCompareArrows aria-hidden className="text-xl" />
          </span>
          <div className="min-w-0">
            <h2 id="season-compare-title" className="text-sm font-semibold text-slate-900">
              Comparar com {season.label}
            </h2>
            <p className="text-xs text-slate-500">
              Quem entregou na temporada passada e ainda não entregou nesta.
            </p>
          </div>
        </div>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-surface px-3 text-xs font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900">
            Ver comparação
          </button>
        )}
      </header>

      {open && (!comparison || isLoading) && (
        <div className="flex flex-col gap-2" aria-hidden>
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-10 rounded-xl" />
        </div>
      )}

      {open && comparison && !isLoading && (
        <>
          <dl className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-medium text-slate-500">
                Entregaram em {season.label}
              </dt>
              <dd className="text-xl font-semibold text-slate-900 tabular-nums">
                {comparison.deliveredThen.toLocaleString('pt-BR')}
              </dd>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3">
              <dt className="text-[11px] font-medium text-emerald-800">Já entregaram de novo</dt>
              <dd className="text-xl font-semibold text-emerald-900 tabular-nums">
                {comparison.deliveredAgain.toLocaleString('pt-BR')}
              </dd>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <dt className="text-[11px] font-medium text-amber-800">Imóveis ainda pendentes</dt>
              <dd className="text-xl font-semibold text-amber-900 tabular-nums">
                {pending.toLocaleString('pt-BR')}
              </dd>
            </div>
          </dl>

          {comparison.recovered > 0 && (
            <p className="text-xs text-slate-600">
              {comparison.recovered === 1
                ? `1 imóvel pendente em ${season.label} já foi entregue nesta temporada.`
                : `${comparison.recovered.toLocaleString('pt-BR')} imóveis pendentes em ${season.label} já foram entregues nesta temporada.`}
            </p>
          )}

          {comparison.missingNow.length > 0 && (
            <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <MdWarningAmber aria-hidden className="mt-px shrink-0 text-base" />
              <span>
                {comparison.missingNow.length === 1
                  ? `1 registro de ${season.label} não está mais na planilha.`
                  : `${comparison.missingNow.length.toLocaleString('pt-BR')} registros de ${season.label} não estão mais na planilha.`}{' '}
                <Link href="/arquivo" className="font-semibold underline-offset-2 hover:underline">
                  Ver em Temporadas e cópias
                </Link>
              </span>
            </p>
          )}

          {producers.length === 0 ? (
            comparison.deliveredThen > 0 && (
              <p className="text-sm text-emerald-700">
                Todos que entregaram em {season.label} já entregaram nesta temporada.
              </p>
            )
          ) : (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Produtores para contatar ({producers.length.toLocaleString('pt-BR')})
              </h3>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {shown.map((producer) => (
                  <li key={producer.key}>
                    <Link
                      href={`/produtores/${producer.slug}`}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm focus-ring transition-colors hover:bg-slate-50">
                      <span className="min-w-0 truncate font-medium text-slate-900">
                        {producer.name || 'Sem nome'}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                        {producer.properties === 1 ? '1 imóvel' : `${producer.properties} imóveis`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {producers.length > PREVIEW && (
                <button
                  type="button"
                  onClick={() => setExpanded((value) => !value)}
                  className="self-start rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 focus-ring hover:bg-emerald-50">
                  {expanded ? 'Mostrar menos' : `Ver todos (${producers.length})`}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
