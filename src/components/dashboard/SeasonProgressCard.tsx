'use client';

import * as m from 'motion/react-m';
import { useContext, useMemo } from 'react';

import DeadlineNotice from '@/components/dashboard/DeadlineNotice';
import DashboardCard from '@/components/dashboard/DashboardCard';
import AnimatedNumber from '@/components/ui/AnimatedNumber';
import { SheetContext } from '@/contexts/useSheetContext';
import { formatIsoDate, recentDeliveries, todayIso } from '@/helpers/delivery-pace';
import { springPanel } from '@/helpers/motion';
import { useNow } from '@/hooks/useNow';

const SIZE = 148;
const STROKE = 16;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Arc length of the surface-coloured gap between the two parts. */
const GAP = 4;

interface Part {
  key: 'done' | 'pending';
  label: string;
  value: number;
  className: string;
  swatch: string;
}

/**
 * The season as one whole: delivered vs pending, as a donut with the
 * completion rate in the middle, then the pace (today, this week, projected
 * finish) and the deadline.
 */
export default function SeasonProgressCard() {
  const { stats, deliveryDates, deliveryPace } = useContext(SheetContext);
  const now = useNow();
  const today = now ? todayIso(new Date(now)) : todayIso();
  const recent = useMemo(
    () => (deliveryDates ? recentDeliveries(deliveryDates, today) : null),
    [deliveryDates, today]
  );

  const parts: Part[] = [
    {
      key: 'done',
      label: 'Entregues',
      value: stats.done,
      className: 'stroke-emerald-500',
      swatch: 'bg-emerald-500',
    },
    {
      key: 'pending',
      label: 'Pendentes',
      value: stats.pending,
      className: 'stroke-amber-400',
      swatch: 'bg-amber-400',
    },
  ];
  const drawn = parts.filter((part) => part.value > 0);
  const gaps = drawn.length > 1 ? GAP * drawn.length : 0;
  let offset = 0;

  let projection: string | null = null;
  if (deliveryPace) {
    if (stats.pending === 0) projection = 'Temporada concluída.';
    else if (deliveryPace.projectedFinish === null)
      projection = 'Sem entregas nas últimas semanas.';
    else
      projection = `No ritmo atual, conclui por volta de ${formatIsoDate(deliveryPace.projectedFinish)}.`;
  }

  return (
    <DashboardCard title="Progresso da temporada" titleId="season-progress-title">
      <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
        <div
          role="img"
          aria-label={`${stats.completion}% concluído: ${stats.done} entregues e ${stats.pending} pendentes de ${stats.total}.`}
          className="relative grid shrink-0 place-items-center"
          style={{ width: SIZE, height: SIZE }}>
          <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90">
            {drawn.length === 0 && (
              <circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                strokeWidth={STROKE}
                className="stroke-slate-100"
              />
            )}
            {drawn.map((part) => {
              const length = (part.value / Math.max(stats.total, 1)) * (CIRCUMFERENCE - gaps);
              const start = offset;
              offset += length + (drawn.length > 1 ? GAP : 0);
              return (
                <m.circle
                  key={part.key}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  strokeWidth={STROKE}
                  className={part.className}
                  initial={{ strokeDasharray: `0 ${CIRCUMFERENCE}` }}
                  animate={{ strokeDasharray: `${length} ${CIRCUMFERENCE - length}` }}
                  transition={springPanel}
                  strokeDashoffset={-start}
                />
              );
            })}
          </svg>
          <span className="absolute flex flex-col items-center">
            <AnimatedNumber
              value={stats.completion}
              suffix="%"
              className="text-4xl leading-none font-semibold text-slate-900"
            />
            <span className="mt-1 text-xs text-slate-500">concluído</span>
          </span>
        </div>

        <div className="flex w-full min-w-0 flex-col gap-3">
          <ul className="flex flex-col gap-2" aria-label="Legenda">
            {parts.map((part) => (
              <li key={part.key} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-slate-600">
                  <span aria-hidden className={`size-2.5 rounded-sm ${part.swatch}`} />
                  {part.label}
                </span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {part.value.toLocaleString('pt-BR')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {recent && (
        <dl className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-slate-50 px-3 py-2">
            <dt className="text-xs text-slate-500">Hoje</dt>
            <dd className="text-lg font-semibold text-slate-900">
              {recent.today.toLocaleString('pt-BR')}
            </dd>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2">
            <dt className="text-xs text-slate-500">Esta semana</dt>
            <dd className="text-lg font-semibold text-slate-900">
              {recent.week.toLocaleString('pt-BR')}
            </dd>
          </div>
        </dl>
      )}

      {(projection || deliveryPace) && (
        <p className="mt-4 text-xs leading-snug text-slate-600">
          {deliveryPace && (
            <>
              <span className="font-semibold text-slate-900">
                ≈ {Math.round(deliveryPace.perWeek).toLocaleString('pt-BR')}
              </span>{' '}
              entregas por semana.{' '}
            </>
          )}
          <span className="text-slate-500">{projection}</span>
        </p>
      )}

      <div className="mt-3 empty:hidden">
        <DeadlineNotice />
      </div>
    </DashboardCard>
  );
}
