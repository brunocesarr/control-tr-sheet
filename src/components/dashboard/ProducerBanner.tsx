'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useContext } from 'react';
import { MdArrowBack, MdHomeWork, MdLibraryAddCheck } from 'react-icons/md';

import { SheetContext } from '@/contexts/useSheetContext';
import { fadeUp } from '@/helpers/motion';
import { formatDocument } from '@/helpers/utils';

/**
 * Shown when the list is pinned to one producer (via a ProducerChip): who
 * they are, how many of their properties are delivered, and one tap to
 * select them all. Marking then goes through the selection bar, which asks
 * for confirmation and offers undo.
 */
export default function ProducerBanner() {
  const {
    focusedProducer: producer,
    selectedRanges,
    selectRanges,
    resetFilter,
  } = useContext(SheetContext);

  const allSelected =
    producer !== null && producer.cellRanges.every((range) => selectedRanges.has(range));
  const percent = producer ? Math.round((producer.done / producer.total) * 100) : 0;

  return (
    <AnimatePresence initial={false}>
      {producer && (
        <m.section
          key={producer.key}
          aria-label="Produtor"
          variants={fadeUp}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:flex-row sm:items-center sm:gap-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface text-emerald-700 shadow-card">
              <MdHomeWork aria-hidden className="text-xl" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-snug font-semibold text-slate-900">
                {producer.name}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                <span className="font-mono">{formatDocument(producer.cpf)}</span> ·{' '}
                <span className="tabular-nums">
                  {producer.done} de {producer.total} imóveis entregues
                </span>
              </p>
              <div
                role="img"
                aria-label={`${percent}% entregue`}
                className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button
              type="button"
              onClick={resetFilter}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-3.5 text-sm font-medium text-slate-700 focus-ring transition-colors hover:bg-slate-50 sm:h-10">
              <MdArrowBack aria-hidden /> Voltar
            </button>
            <button
              type="button"
              onClick={() => selectRanges(producer.cellRanges)}
              disabled={allSelected}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:bg-emerald-600/50 sm:h-10">
              <MdLibraryAddCheck aria-hidden />
              {allSelected ? 'Selecionados' : `Selecionar os ${producer.total}`}
            </button>
          </div>
        </m.section>
      )}
    </AnimatePresence>
  );
}
