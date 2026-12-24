'use client';

import * as m from 'motion/react-m';
import { useContext } from 'react';
import type { IconType } from 'react-icons';
import { MdErrorOutline, MdInventory2, MdSchedule, MdTaskAlt } from 'react-icons/md';

import Skeleton from '@/components/Skeleton';
import AnimatedNumber from '@/components/ui/AnimatedNumber';
import ProgressRing from '@/components/ui/ProgressRing';
import { SheetContext, type StatusFilter } from '@/contexts/useSheetContext';
import { buildDashboardSearch, DEFAULT_DASHBOARD_QUERY } from '@/helpers/dashboard-url';
import { fadeUp, springPanel, springSnap } from '@/helpers/motion';

type Tone = 'slate' | 'emerald' | 'amber' | 'red';

interface Kpi {
  key: StatusFilter;
  label: string;
  value: number;
  /** One short line under the number. */
  detail: string;
  icon: IconType;
  tone: Tone;
  /** Share of all records, 0–100; drawn as a ring. Omitted for "Todos". */
  share?: number;
}

/**
 * Full class strings per tone (Tailwind only ships classes it can see).
 * The dark theme remaps the 50/100/700 steps, so these work in both themes.
 */
const TONES: Record<Tone, { card: string; icon: string; ring: string; track: string }> = {
  slate: {
    card: 'from-slate-100/80',
    icon: 'bg-slate-100 text-slate-700',
    ring: 'stroke-slate-500',
    track: 'stroke-slate-200',
  },
  emerald: {
    card: 'from-emerald-50',
    icon: 'bg-emerald-100 text-emerald-700',
    ring: 'stroke-emerald-500',
    track: 'stroke-emerald-100',
  },
  amber: {
    card: 'from-amber-50',
    icon: 'bg-amber-100 text-amber-800',
    ring: 'stroke-amber-400',
    track: 'stroke-amber-100',
  },
  red: {
    card: 'from-red-50',
    icon: 'bg-red-100 text-red-700',
    ring: 'stroke-red-500',
    track: 'stroke-red-100',
  },
};

const share = (part: number, total: number) => (total === 0 ? 0 : Math.round((part / total) * 100));

/**
 * The four headline numbers.
 *
 * - mode "filter" (/registros): each card is a toggle button (aria-pressed)
 *   that filters the list below; clicking the active card clears it.
 * - mode "link" (overview): each card opens /registros already filtered.
 *
 * Status cards always pair the colour with an icon and a label, so colour
 * never carries the meaning alone.
 */
export default function KpiCards({ mode }: { mode: 'filter' | 'link' }) {
  const { stats, isLoading, filter, setStatusFilter } = useContext(SheetContext);

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden>
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[7.25rem] rounded-2xl sm:h-32" />
        ))}
      </div>
    );
  }

  const kpis: Kpi[] = [
    {
      key: 'all',
      label: 'Registros',
      value: stats.total,
      detail: 'na planilha',
      icon: MdInventory2,
      tone: 'slate',
    },
    {
      key: 'done',
      label: 'Entregues',
      value: stats.done,
      detail: `${stats.completion}% do total`,
      icon: MdTaskAlt,
      tone: 'emerald',
      share: stats.completion,
    },
    {
      key: 'pending',
      label: 'Pendentes',
      value: stats.pending,
      detail: `${share(stats.pending, stats.total)}% do total`,
      icon: MdSchedule,
      tone: 'amber',
      share: share(stats.pending, stats.total),
    },
    {
      key: 'invalid-document',
      label: 'CPF/CNPJ inválido',
      value: stats.invalidDocument,
      detail:
        stats.invalidDocument === 0 ? 'Nenhum erro encontrado' : 'Dígito verificador incorreto',
      icon: MdErrorOutline,
      tone: stats.invalidDocument > 0 ? 'red' : 'slate',
      share: share(stats.invalidDocument, stats.total),
    },
  ];

  return (
    <m.div
      role="group"
      aria-label={
        mode === 'filter'
          ? 'Indicadores da temporada. Clique para filtrar os registros.'
          : 'Indicadores da temporada. Clique para abrir os registros.'
      }
      variants={fadeUp}
      initial="hidden"
      animate="visible"
      className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {kpis.map((kpi) => {
        const tone = TONES[kpi.tone];
        const isActive = mode === 'filter' && filter.status === kpi.key;
        const Icon = kpi.icon;
        const className = `group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border bg-surface bg-gradient-to-br to-surface to-70% p-3.5 text-left shadow-card focus-ring transition-colors sm:p-4 ${tone.card} ${
          isActive ? 'border-transparent' : 'border-slate-200 hover:border-slate-300'
        }`;
        const name = `${kpi.label}: ${kpi.value.toLocaleString('pt-BR')}. ${kpi.detail}.`;
        const content = (
          <>
            {/* One ring travels between cards, so the eye follows the filter. */}
            {isActive && (
              <m.span
                layoutId="kpi-active-ring"
                transition={springPanel}
                className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-emerald-500 ring-inset"
              />
            )}

            <span className="flex items-start justify-between gap-2">
              <span
                aria-hidden
                className={`grid size-9 shrink-0 place-items-center rounded-xl text-lg ${tone.icon}`}>
                <Icon />
              </span>
              {kpi.share !== undefined && (
                <ProgressRing
                  value={kpi.share}
                  size={40}
                  stroke={4}
                  trackClassName={tone.track}
                  barClassName={tone.ring}
                  label={`${kpi.share}%`}
                />
              )}
            </span>

            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-xs font-medium text-slate-600 sm:text-sm">
                {kpi.label}
              </span>
              <AnimatedNumber
                value={kpi.value}
                className={`text-2xl leading-tight font-semibold sm:text-3xl ${
                  kpi.key === 'invalid-document' && kpi.value === 0
                    ? 'text-slate-400'
                    : 'text-slate-900'
                }`}
              />
              <span className="truncate text-xs text-slate-500">{kpi.detail}</span>
            </span>
          </>
        );

        // A plain <a>, not next/link: the list reads its filter from the
        // address when it mounts, and a client-side transition mounts it
        // before the address changes (the filter would be lost).
        if (mode === 'link') {
          return (
            <a
              key={kpi.key}
              href={`/registros${buildDashboardSearch({ ...DEFAULT_DASHBOARD_QUERY, status: kpi.key })}`}
              aria-label={`${name} Ver registros.`}
              className={className}>
              {content}
            </a>
          );
        }

        return (
          <m.button
            key={kpi.key}
            type="button"
            onClick={() => setStatusFilter(isActive && kpi.key !== 'all' ? 'all' : kpi.key)}
            aria-pressed={isActive}
            aria-label={name}
            whileTap={{ scale: 0.98 }}
            transition={springSnap}
            className={className}>
            {content}
          </m.button>
        );
      })}
    </m.div>
  );
}
