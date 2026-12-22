'use client';

import { MdHomeWork } from 'react-icons/md';

import type { ProducerSummary } from '@/helpers/producers';

interface ProducerChipProps {
  producer: ProducerSummary;
  onClick: () => void;
}

/**
 * "3 imóveis · 2 entregues" on a record whose producer owns several farms.
 * Tapping it lists all of them (see ProducerBanner), where they can be
 * selected and marked together.
 */
export default function ProducerChip({ producer, onClick }: ProducerChipProps) {
  const allDone = producer.done === producer.total;
  return (
    <button
      type="button"
      onClick={onClick}
      title="Ver todos os imóveis deste produtor"
      aria-label={`Ver os ${producer.total} imóveis de ${producer.name}: ${producer.done} entregues`}
      className={`-my-1 inline-flex min-h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap focus-ring transition-colors ${
        allDone
          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
      }`}>
      <MdHomeWork aria-hidden className="text-sm" />
      {producer.total} imóveis · {producer.done} {producer.done === 1 ? 'entregue' : 'entregues'}
    </button>
  );
}
