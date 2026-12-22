'use client';

import * as m from 'motion/react-m';
import { useContext } from 'react';

import { SheetContext } from '@/contexts/useSheetContext';
import { formatIsoDate } from '@/helpers/delivery-pace';
import { springPanel } from '@/helpers/motion';

/**
 * Season pace under the progress bar: deliveries per week (last 8 weeks) and
 * when the current pace finishes the remaining records.
 *
 * Only rendered when the sheet has delivery dates (DATA ENTREGA column).
 */
export default function SeasonOutlook() {
  const { deliveryPace: pace, stats } = useContext(SheetContext);
  if (!pace) return null;

  const peak = Math.max(1, ...pace.weeks.map((week) => week.count));
  const perWeek = Math.round(pace.perWeek);

  let projection: string;
  if (stats.pending === 0) projection = 'Temporada concluída.';
  else if (pace.projectedFinish === null) projection = 'Sem entregas nas últimas semanas.';
  else projection = `No ritmo atual, conclui por volta de ${formatIsoDate(pace.projectedFinish)}.`;

  return (
    <div className="flex items-end gap-3 border-t border-slate-100 pt-3">
      {/* Weekly bars, oldest to newest; the current (partial) week is lighter. */}
      <div
        role="img"
        aria-label={`Entregas por semana nas últimas ${pace.weeks.length} semanas: ${pace.weeks
          .map((week) => week.count)
          .join(', ')}`}
        className="flex h-8 shrink-0 items-end gap-1">
        {pace.weeks.map((week, index) => {
          const isCurrent = index === pace.weeks.length - 1;
          return (
            <m.span
              key={week.start}
              title={`Semana de ${formatIsoDate(week.start, false)}: ${week.count}`}
              initial={{ height: 2 }}
              animate={{ height: Math.max(2, (week.count / peak) * 32) }}
              transition={springPanel}
              className={`w-2 rounded-sm ${isCurrent ? 'bg-emerald-300' : 'bg-emerald-500'}`}
            />
          );
        })}
      </div>

      <p className="min-w-0 text-xs leading-snug text-slate-600">
        <span className="font-semibold text-slate-900 tabular-nums">≈ {perWeek}</span> entregas por
        semana. <span className="text-slate-500">{projection}</span>
      </p>
    </div>
  );
}
