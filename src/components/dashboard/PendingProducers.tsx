'use client';

import { useContext } from 'react';
import { MdChevronRight, MdVerified } from 'react-icons/md';

import DashboardCard from '@/components/dashboard/DashboardCard';
import { SheetContext } from '@/contexts/useSheetContext';
import { buildDashboardSearch, DEFAULT_DASHBOARD_QUERY } from '@/helpers/dashboard-url';
import { formatDocument } from '@/helpers/utils';

/**
 * Who to call first: the producers with the most pending properties.
 * Clicking one filters the records to all of their properties.
 */
export default function PendingProducers() {
  const { pendingProducers, stats } = useContext(SheetContext);

  return (
    <DashboardCard
      title="Produtores com mais pendências"
      titleId="pending-producers-title"
      subtitle="Clique para ver todos os imóveis do produtor">
      {pendingProducers.length === 0 ? (
        <p className="flex flex-1 items-center justify-center gap-2 py-8 text-sm text-slate-500">
          <MdVerified aria-hidden className="text-lg text-emerald-600" />
          {stats.total === 0 ? 'Nenhum registro ainda.' : 'Nenhum produtor com pendências.'}
        </p>
      ) : (
        <ol className="-mx-2 flex flex-col">
          {pendingProducers.map((producer, index) => {
            const pending = producer.total - producer.done;
            return (
              <li key={producer.key}>
                {/* Plain <a>: see KpiCards (the list reads the URL on mount). */}
                <a
                  href={`/registros${buildDashboardSearch({
                    ...DEFAULT_DASHBOARD_QUERY,
                    keyword: formatDocument(producer.cpf),
                  })}`}
                  aria-label={`${producer.name}: ${pending} de ${producer.total} imóveis pendentes. Ver imóveis.`}
                  className="group flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left focus-ring transition-colors hover:bg-slate-50">
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600">
                    {index + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm font-medium text-slate-900">
                        {producer.name || formatDocument(producer.cpf)}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900 tabular-nums">{pending}</span>{' '}
                        de {producer.total} pendentes
                      </span>
                    </span>
                    {/* Thin segmented bar: delivered | pending, same colours as the donut. */}
                    <span
                      aria-hidden
                      className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
                      {producer.done > 0 && (
                        <span
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${(producer.done / producer.total) * 100}%` }}
                        />
                      )}
                      <span
                        className="h-full rounded-full bg-amber-400"
                        style={{ width: `${(pending / producer.total) * 100}%` }}
                      />
                    </span>
                  </span>
                  <MdChevronRight
                    aria-hidden
                    className="shrink-0 text-lg text-slate-400 transition-transform group-hover:translate-x-0.5"
                  />
                </a>
              </li>
            );
          })}
        </ol>
      )}
    </DashboardCard>
  );
}
