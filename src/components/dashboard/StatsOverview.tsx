'use client';

import * as m from 'motion/react-m';
import { useContext } from 'react';

import DeadlineNotice from '@/components/dashboard/DeadlineNotice';
import SeasonOutlook from '@/components/dashboard/SeasonOutlook';
import Skeleton from '@/components/Skeleton';
import AnimatedNumber from '@/components/ui/AnimatedNumber';
import { SheetContext, type StatusFilter } from '@/contexts/useSheetContext';
import { fadeUp, springPanel, springSnap } from '@/helpers/motion';

interface FilterTile {
  key: StatusFilter;
  label: string;
  value: number;
  /** Colour of the dot, matching the progress bar segment. */
  dot: string;
  hint?: string;
}

/**
 * Season summary + status filter, in one block.
 *
 * Replaces four KPI cards plus a separate progress card. The completion rate
 * appeared three times (two card bars and the progress card), and on phones
 * the five cards filled the whole first screen before a single record showed.
 *
 * - Progress: one number and one segmented bar.
 * - Filters: the counts are the status filter (aria-pressed). Phones get a
 *   single scrollable row of chips; from `sm` they become four tiles.
 */
export default function StatsOverview() {
  const { stats, isLoading, filter, setStatusFilter } = useContext(SheetContext);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 lg:flex-row lg:items-center">
        <div className="flex flex-col gap-3 lg:w-72">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-2.5 rounded-full" />
        </div>
        <div className="flex gap-2 overflow-hidden sm:grid sm:flex-1 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton
              key={index}
              className="h-10 !w-28 shrink-0 rounded-full sm:h-16 sm:!w-auto sm:rounded-xl"
            />
          ))}
        </div>
      </div>
    );
  }

  const tiles: FilterTile[] = [
    { key: 'all', label: 'Todos', value: stats.total, dot: 'bg-slate-400' },
    { key: 'done', label: 'Entregues', value: stats.done, dot: 'bg-emerald-500' },
    { key: 'pending', label: 'Pendentes', value: stats.pending, dot: 'bg-amber-400' },
    {
      key: 'invalid-document',
      label: 'CPF/CNPJ inválido',
      value: stats.invalidDocument,
      dot: stats.invalidDocument > 0 ? 'bg-red-500' : 'bg-slate-300',
      hint: 'Dígito verificador incorreto',
    },
  ];

  const segments = [
    { key: 'done', value: stats.done, className: 'bg-emerald-500', label: 'Entregues' },
    { key: 'pending', value: stats.pending, className: 'bg-amber-400', label: 'Pendentes' },
  ].filter((segment) => segment.value > 0);

  return (
    <m.section
      aria-label="Resumo da temporada"
      variants={fadeUp}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5 lg:flex-row lg:items-center lg:gap-8">
      {/* ── Progress ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-2.5 lg:w-72 lg:shrink-0">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Progresso da temporada
            </p>
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-semibold text-slate-900 tabular-nums">
                {stats.done.toLocaleString('pt-BR')}
              </span>{' '}
              de <span className="tabular-nums">{stats.total.toLocaleString('pt-BR')}</span>{' '}
              entregues
            </p>
          </div>
          <AnimatedNumber
            value={stats.completion}
            suffix="%"
            className="text-3xl leading-none font-semibold text-slate-900 tabular-nums"
          />
        </div>

        <div
          role="img"
          aria-label={`${stats.done} entregues e ${stats.pending} pendentes`}
          className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100">
          {segments.map((segment) => (
            <m.span
              key={segment.key}
              initial={{ width: 0 }}
              animate={{ width: `${(segment.value / Math.max(stats.total, 1)) * 100}%` }}
              transition={springPanel}
              title={`${segment.label}: ${segment.value}`}
              className={`relative h-full overflow-hidden first:rounded-l-full last:rounded-r-full ${segment.className}`}>
              {segment.key === 'done' && (
                <span
                  aria-hidden
                  className="animate-sheen absolute inset-y-0 -left-full w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                />
              )}
            </m.span>
          ))}
        </div>

        <SeasonOutlook />
        <DeadlineNotice />
      </div>

      {/* ── Status filter ──────────────────────────────────────────────────
          Phones: one row of chips that scrolls sideways (-mx/px let it run to
          the card edges instead of clipping at the padding). From `sm`: four
          equal tiles. */}
      <div
        role="group"
        aria-label="Filtrar por status"
        className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:grid sm:flex-1 sm:grid-cols-4 sm:overflow-visible sm:px-0">
        {tiles.map((tile) => {
          const isActive = filter.status === tile.key;
          return (
            <m.button
              key={tile.key}
              type="button"
              onClick={() => setStatusFilter(tile.key)}
              aria-pressed={isActive}
              title={tile.hint}
              whileTap={{ scale: 0.97 }}
              transition={springSnap}
              className={`relative flex h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-left focus-ring transition-colors sm:h-auto sm:flex-col sm:items-start sm:gap-1 sm:rounded-xl sm:py-3 ${
                isActive
                  ? 'border-transparent bg-emerald-50'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}>
              {/* One shared ring travels between tiles, so the eye follows the
                  active filter instead of hunting for a changed border. */}
              {isActive && (
                <m.span
                  layoutId="status-filter-ring"
                  transition={springPanel}
                  className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-emerald-500 ring-inset sm:rounded-xl"
                />
              )}

              <span className="flex items-center gap-2">
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${tile.dot}`} />
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    isActive ? 'text-emerald-800' : 'text-slate-600'
                  }`}>
                  {tile.label}
                </span>
              </span>

              <AnimatedNumber
                value={tile.value}
                className={`text-sm font-semibold tabular-nums sm:pl-4 sm:text-xl ${
                  tile.key === 'invalid-document' && tile.value === 0
                    ? 'text-slate-400'
                    : 'text-slate-900'
                }`}
              />
            </m.button>
          );
        })}
      </div>
    </m.section>
  );
}
