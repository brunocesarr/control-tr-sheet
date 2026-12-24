'use client';

import * as m from 'motion/react-m';
import { useContext, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { MdInsights } from 'react-icons/md';

import DashboardCard from '@/components/dashboard/DashboardCard';
import { LocalStorageKeysCache } from '@/configs/local-storage-keys';
import { SheetContext } from '@/contexts/useSheetContext';
import {
  bucketAxisLabel,
  bucketDeliveries,
  bucketLongLabel,
  todayIso,
  type DeliveryBucket,
  type DeliveryGrain,
} from '@/helpers/delivery-pace';
import { springPanel } from '@/helpers/motion';
import { usePersistedState } from '@/hooks/usePersistedState';

const GRAINS: { key: DeliveryGrain; label: string; count: number; per: string }[] = [
  { key: 'day', label: 'Dias', count: 14, per: 'por dia' },
  { key: 'week', label: 'Semanas', count: 12, per: 'por semana' },
  { key: 'month', label: 'Meses', count: 6, per: 'por mês' },
];

const PLOT_HEIGHT = 176;

/** Round tick step for an axis that reaches `max`: 1, 2, 5, 10, 20, 50… */
function niceStep(max: number, ticks = 4): number {
  const raw = Math.max(max, 1) / ticks;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalised = raw / magnitude;
  const step = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return Math.max(1, step * magnitude);
}

const plural = (count: number) =>
  count === 1 ? '1 entrega' : `${count.toLocaleString('pt-BR')} entregas`;

/**
 * Deliveries over time: one series (records marked as delivered), as
 * columns per day, week or month.
 *
 * - One colour; the current, still-filling bucket is a lighter step and the
 *   axis note says so.
 * - Every column takes keyboard focus (arrow keys move between them) and
 *   shows the same tooltip as on hover.
 * - A visually hidden table carries every value for screen readers.
 */
export default function DeliveriesChart() {
  const { deliveryDates } = useContext(SheetContext);
  const [grain, setGrain] = usePersistedState<DeliveryGrain>(
    LocalStorageKeysCache.DELIVERIES_GRAIN,
    'week'
  );
  const config = GRAINS.find((item) => item.key === grain) ?? GRAINS[1]!;
  const [active, setActive] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const barsRef = useRef<(HTMLDivElement | null)[]>([]);
  const tooltipId = useId();

  const buckets = useMemo(
    () =>
      deliveryDates ? bucketDeliveries(deliveryDates, config.key, config.count, todayIso()) : [],
    [deliveryDates, config.key, config.count]
  );

  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const full = buckets.filter((bucket) => !bucket.current);
  const average = full.length
    ? full.reduce((sum, bucket) => sum + bucket.count, 0) / full.length
    : 0;
  const peak = Math.max(0, ...buckets.map((bucket) => bucket.count));
  const step = niceStep(peak);
  const axisMax = Math.max(step, Math.ceil(peak / step) * step);
  const ticks = Array.from({ length: Math.round(axisMax / step) + 1 }, (_, index) => index * step);
  const roving = focusIndex ?? buckets.length - 1;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = Math.min(buckets.length - 1, index + 1);
    if (event.key === 'ArrowLeft') next = Math.max(0, index - 1);
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = buckets.length - 1;
    if (next === null) return;
    event.preventDefault();
    setFocusIndex(next);
    barsRef.current[next]?.focus();
  };

  const grainTabs = (
    <div
      role="radiogroup"
      aria-label="Agrupar entregas por"
      className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
      {GRAINS.map((item) => {
        const checked = item.key === config.key;
        return (
          <button
            key={item.key}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => {
              setGrain(item.key);
              setFocusIndex(null);
              setActive(null);
            }}
            className={`relative rounded-[0.6rem] px-3 py-1.5 text-xs font-medium focus-ring transition-colors ${
              checked ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
            }`}>
            {checked && (
              <m.span
                layoutId="deliveries-grain"
                transition={springPanel}
                className="absolute inset-0 rounded-[0.6rem] bg-surface shadow-sm ring-1 ring-slate-200"
              />
            )}
            <span className="relative">{item.label}</span>
          </button>
        );
      })}
    </div>
  );

  if (!deliveryDates) {
    return (
      <DashboardCard title="Entregas" titleId="deliveries-title" className="lg:col-span-2">
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 px-6 py-10 text-center">
          <MdInsights aria-hidden className="text-3xl text-slate-400" />
          <p className="text-sm font-medium text-slate-700">Sem datas de entrega ainda</p>
          <p className="max-w-sm text-xs text-slate-500">
            O gráfico aparece quando a planilha tem a coluna DATA ENTREGA. O app preenche a data
            sozinho ao marcar um registro como entregue.
          </p>
        </div>
      </DashboardCard>
    );
  }

  const activeBucket: DeliveryBucket | undefined = active === null ? undefined : buckets[active];

  return (
    <DashboardCard
      title="Entregas"
      titleId="deliveries-title"
      className="lg:col-span-2"
      subtitle={
        <>
          <span className="font-semibold text-slate-900">{plural(total)}</span> no período · média
          de{' '}
          <span className="font-semibold text-slate-900">
            {average.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
          </span>{' '}
          {config.per}
        </>
      }
      action={grainTabs}>
      <div className="flex flex-1 flex-col">
        <div className="relative flex gap-2" style={{ height: PLOT_HEIGHT }}>
          {/* Y axis: clean round ticks, hairline grid behind the columns. */}
          <div
            aria-hidden
            className="relative w-7 shrink-0 text-right text-[11px] text-slate-500 tabular-nums">
            {ticks.map((tick) => (
              <span
                key={tick}
                className="absolute right-0 -translate-y-1/2 leading-none"
                style={{ top: `${(1 - tick / axisMax) * 100}%` }}>
                {tick.toLocaleString('pt-BR')}
              </span>
            ))}
          </div>

          <div className="relative min-w-0 flex-1">
            {ticks.map((tick) => (
              <span
                key={tick}
                aria-hidden
                className={`absolute inset-x-0 h-px ${tick === 0 ? 'bg-slate-300' : 'bg-slate-100'}`}
                style={{ top: `${(1 - tick / axisMax) * 100}%` }}
              />
            ))}

            <div
              role="group"
              aria-label={`Entregas ${config.per}, últimos ${config.count} períodos. Use as setas para navegar.`}
              className="absolute inset-0 flex items-end">
              {buckets.map((bucket, index) => {
                const height = axisMax === 0 ? 0 : (bucket.count / axisMax) * 100;
                const isActive = active === index;
                return (
                  <div
                    key={bucket.start}
                    ref={(node) => {
                      barsRef.current[index] = node;
                    }}
                    role="img"
                    tabIndex={index === roving ? 0 : -1}
                    aria-label={`${bucketLongLabel(bucket, config.key)}: ${plural(bucket.count)}${
                      bucket.current ? ' (período atual, ainda em andamento)' : ''
                    }`}
                    aria-describedby={isActive ? tooltipId : undefined}
                    onPointerEnter={() => setActive(index)}
                    onPointerLeave={() =>
                      setActive((current) => (current === index ? null : current))
                    }
                    onFocus={() => {
                      setActive(index);
                      setFocusIndex(index);
                    }}
                    onBlur={() => setActive(null)}
                    onKeyDown={(event) => onKeyDown(event, index)}
                    className="group relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center rounded-md px-px outline-none focus-visible:bg-slate-100/70 sm:px-1">
                    <m.span
                      initial={{ height: 0 }}
                      animate={{ height: `${height}%` }}
                      transition={springPanel}
                      className={`block w-full max-w-6 rounded-t-[4px] transition-[filter] ${
                        bucket.current ? 'bg-emerald-500/45' : 'bg-emerald-500'
                      } ${isActive ? 'brightness-110' : ''}`}
                      style={{ minHeight: bucket.count > 0 ? 2 : 0 }}
                    />
                  </div>
                );
              })}
            </div>

            {activeBucket && active !== null && (
              <div
                id={tooltipId}
                role="tooltip"
                className="theme-static pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg"
                style={{
                  left: `${((active + 0.5) / buckets.length) * 100}%`,
                  bottom: `calc(${Math.min(100, (activeBucket.count / Math.max(axisMax, 1)) * 100)}% + 8px)`,
                }}>
                <span className="block text-sm font-semibold">{plural(activeBucket.count)}</span>
                <span className="block text-slate-300">
                  {bucketLongLabel(activeBucket, config.key)}
                  {activeBucket.current ? ' · em andamento' : ''}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* X axis: label every other bucket when they are dense. */}
        <div aria-hidden className="mt-2 flex gap-2">
          <span className="w-7 shrink-0" />
          <div className="flex min-w-0 flex-1">
            {buckets.map((bucket, index) => {
              // Count back from the newest bucket so the current one is
              // always labelled; phones keep every 4th label, wider screens
              // every 2nd once the buckets get dense.
              const fromEnd = buckets.length - 1 - index;
              const dense = buckets.length > 8;
              const show = !dense || fromEnd % 2 === 0;
              const showOnPhone = buckets.length <= 6 || fromEnd % 4 === 0;
              return (
                <span
                  key={bucket.start}
                  className="relative min-w-0 flex-1 text-center text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                  {show && (
                    // Centred under its column and allowed to overflow into
                    // the unlabelled neighbours instead of being cut.
                    <span
                      className={`absolute left-1/2 -translate-x-1/2 ${showOnPhone ? '' : 'hidden sm:inline'}`}>
                      {bucketAxisLabel(bucket, config.key)}
                    </span>
                  )}
                  &nbsp;
                </span>
              );
            })}
          </div>
        </div>

        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
          <span aria-hidden className="size-2.5 rounded-sm bg-emerald-500/45" />
          Barra mais suave: período atual, ainda em andamento.
        </p>

        <table className="sr-only">
          <caption>Entregas {config.per}</caption>
          <thead>
            <tr>
              <th scope="col">Período</th>
              <th scope="col">Entregas</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket) => (
              <tr key={bucket.start}>
                <th scope="row">
                  {bucketLongLabel(bucket, config.key)}
                  {bucket.current ? ' (em andamento)' : ''}
                </th>
                <td>{bucket.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashboardCard>
  );
}
