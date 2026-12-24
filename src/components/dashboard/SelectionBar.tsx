'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useContext, useState } from 'react';
import { MdClose, MdDoneAll, MdRemoveDone } from 'react-icons/md';

import { ConfirmModal } from '@/components/CustomModals';
import { SheetContext } from '@/contexts/useSheetContext';
import { springPanel, springSnap } from '@/helpers/motion';
import { pluralise } from '@/helpers/utils';
import ExportPdfButton from './ExportPdfButton';

/**
 * Action bar for the current selection, pinned to the bottom of the viewport
 * (a full-width sheet on phones, a floating pill from `sm`).
 *
 * Inline, it pushed the table down every time a checkbox was ticked — the row
 * you just clicked jumped out from under the cursor. Floating keeps the table
 * still and keeps the actions reachable no matter how far you have scrolled.
 */
/** From this many selected records, clearing asks first. */
const CONFIRM_CLEAR_FROM = 10;

export default function SelectionBar() {
  const { selectedRanges, selectedRows, clearSelection, updateSelectedStatus, isMutating } =
    useContext(SheetContext);

  const [pending, setPending] = useState<{ hasDone: boolean } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const count = selectedRanges.size;

  /**
   * A large hand-picked selection is work too: one stray tap on "Limpar"
   * should not throw away 40 records chosen one by one.
   */
  const requestClear = () => {
    if (count >= CONFIRM_CLEAR_FROM) setConfirmClear(true);
    else clearSelection();
  };

  return (
    <>
      <AnimatePresence>
        {count > 0 && (
          <m.div
            role="region"
            aria-label="Ações da seleção"
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={springPanel}
            // Phones: a full-width sheet on the bottom edge (safe-area aware),
            // where the thumb is. From `sm`: the floating pill.
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center sm:bottom-6 sm:px-4">
            <div className="theme-static pointer-events-auto flex w-full flex-col gap-2.5 rounded-t-2xl border-t border-white/10 bg-slate-900/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-overlay backdrop-blur-md sm:w-auto sm:flex-row sm:items-center sm:gap-3 sm:rounded-2xl sm:border sm:px-3 sm:py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span
                  aria-live="polite"
                  className="flex items-center gap-2 pl-1 text-sm font-medium text-white">
                  <m.span
                    key={count}
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={springSnap}
                    className="grid h-6 min-w-6 place-items-center rounded-full bg-emerald-500 px-1.5 text-xs font-bold text-white tabular-nums">
                    {count}
                  </m.span>
                  {pluralise(count, 'selecionado', 'selecionados')}
                </span>

                {/* Phones: clear sits on the summary line, top right. */}
                <button
                  type="button"
                  onClick={requestClear}
                  className="-mr-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-300 focus-ring transition hover:bg-white/10 hover:text-white sm:hidden">
                  Limpar
                </button>
              </div>

              <span aria-hidden className="hidden h-6 w-px bg-white/10 sm:block" />

              {/* Three equal buttons on phones (no wrapping at 320px). */}
              <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center">
                <m.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={springSnap}
                  onClick={() => setPending({ hasDone: true })}
                  disabled={isMutating}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white focus-ring transition hover:bg-emerald-500 disabled:opacity-50 sm:h-9">
                  <MdDoneAll aria-hidden className="shrink-0 text-base" />
                  <span className="sm:hidden">Entregue</span>
                  <span className="hidden sm:inline">Marcar entregue</span>
                </m.button>

                <m.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={springSnap}
                  onClick={() => setPending({ hasDone: false })}
                  disabled={isMutating}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-amber-200 focus-ring transition hover:bg-white/10 disabled:opacity-50 sm:h-9">
                  <MdRemoveDone aria-hidden className="shrink-0 text-base" />
                  <span className="sm:hidden">Pendente</span>
                  <span className="hidden sm:inline">Marcar pendente</span>
                </m.button>

                <ExportPdfButton rows={selectedRows} variant="selection" />

                <button
                  type="button"
                  onClick={requestClear}
                  aria-label="Limpar seleção"
                  className="hidden size-9 place-items-center rounded-lg text-slate-400 focus-ring transition hover:bg-white/10 hover:text-white sm:grid">
                  <MdClose aria-hidden />
                </button>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <ConfirmModal
        open={confirmClear}
        setOpen={setConfirmClear}
        title="Limpar seleção?"
        message={`Os ${count} registros selecionados serão desmarcados. Nada muda na planilha.`}
        confirmLabel="Limpar seleção"
        cancelLabel="Manter"
        variant="warning"
        confirmAction={() => {
          clearSelection();
          setConfirmClear(false);
        }}
      />

      <ConfirmModal
        open={pending !== null}
        setOpen={(open) => !open && setPending(null)}
        title="Confirmar alteração"
        variant={pending?.hasDone ? 'success' : 'warning'}
        // Green for "entregue"; red only when work is being undone.
        destructive={!pending?.hasDone}
        message={
          pending
            ? `${count} ${pluralise(count, 'registro será marcado', 'registros serão marcados')} como ${
                pending.hasDone ? 'ENTREGUE' : 'NÃO ENTREGUE'
              }. Você poderá desfazer logo em seguida.`
            : ''
        }
        confirmLabel="Confirmar"
        confirmAction={async () => {
          if (!pending) return;
          await updateSelectedStatus(pending.hasDone);
          setPending(null);
        }}
      />
    </>
  );
}
