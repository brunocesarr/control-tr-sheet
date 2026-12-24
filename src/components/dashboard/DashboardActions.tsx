'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useContext, useState } from 'react';
import { MdAdd, MdDownload, MdRestartAlt } from 'react-icons/md';
import { toast } from 'react-toastify';

import { ConfirmModal } from '@/components/CustomModals';
import NewRecordModal from '@/components/dashboard/NewRecordModal';
import SyncIndicator from '@/components/dashboard/SyncIndicator';
import ActionMenu from '@/components/ui/ActionMenu';
import { SHEET_QUERY_KEY, SheetContext } from '@/contexts/useSheetContext';
import { buildCsvFilename, downloadCsv, rowsToCsv } from '@/helpers/csv';
import { rowNumberFromA1 } from '@/helpers/sheet-observations';
import type { SheetRowData } from '@/interfaces/tr-sheet';

/**
 * Page-level actions in the header.
 *
 * Sync pill (refresh), "Novo registro", CSV export from `sm`, and a "⋯"
 * menu holding CSV on phones plus the season reset.
 */
export default function DashboardActions() {
  const { response, totalRows, updateAllToNoDeliveryStatus, isMutating, focusProducer } =
    useContext(SheetContext);
  const queryClient = useQueryClient();
  const [confirmReset, setConfirmReset] = useState(false);
  /** Bumped per opening, so the form always starts empty. */
  const [newRecordKey, setNewRecordKey] = useState(0);
  const [newRecordOpen, setNewRecordOpen] = useState(false);

  const handleCreated = useCallback(
    (record: SheetRowData) => {
      setNewRecordOpen(false);
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      // Narrow the list to this producer, so the new row is in view.
      focusProducer(record);
      const row = rowNumberFromA1(record.cellRange);
      toast.success(`${record.name} incluído${row ? ` na linha ${row}` : ''}.`);
    },
    [focusProducer, queryClient]
  );

  /** Exports what is on screen, respecting filter and sort order. */
  const exportCsv = useCallback(() => {
    downloadCsv(rowsToCsv(response), buildCsvFilename());
  }, [response]);

  return (
    <>
      <SyncIndicator />

      <button
        type="button"
        onClick={() => {
          setNewRecordKey((key) => key + 1);
          setNewRecordOpen(true);
        }}
        disabled={isMutating}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 text-xs font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 sm:px-3">
        <MdAdd aria-hidden className="text-base" />
        <span className="sr-only sm:not-sr-only">Novo registro</span>
      </button>

      <button
        type="button"
        onClick={exportCsv}
        disabled={response.length === 0}
        title="Exporta os registros filtrados em CSV (compatível com Excel pt-BR)"
        className="hidden h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-3 text-xs font-medium text-slate-600 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 sm:inline-flex">
        <MdDownload aria-hidden className="text-base" /> Exportar CSV
      </button>

      <ActionMenu
        items={[
          {
            key: 'csv',
            label: 'Exportar CSV',
            description: `${response.length} registros do filtro atual`,
            icon: MdDownload,
            onSelect: exportCsv,
            disabled: response.length === 0,
            className: 'sm:hidden',
          },
          {
            key: 'reset',
            label: 'Zerar temporada',
            description: 'Marca todos como não entregues',
            icon: MdRestartAlt,
            tone: 'danger',
            onSelect: () => setConfirmReset(true),
            disabled: isMutating || totalRows === 0,
          },
        ]}
      />

      <NewRecordModal
        key={newRecordKey}
        open={newRecordOpen}
        onClose={() => setNewRecordOpen(false)}
        onCreated={handleCreated}
      />

      {/*
        `requireTyping`: this writes to every row in the spreadsheet and cannot
        be undone, so a single click is too cheap.
      */}
      <ConfirmModal
        open={confirmReset}
        setOpen={setConfirmReset}
        title="Zerar a temporada"
        message={`TODOS os ${totalRows} registros serão marcados como NÃO ENTREGUES, inclusive os que não estão visíveis nos filtros atuais. Esta ação não pode ser desfeita.`}
        confirmLabel="Sim, zerar tudo"
        requireTyping="ZERAR"
        confirmAction={async () => {
          await updateAllToNoDeliveryStatus();
          setConfirmReset(false);
        }}
      />
    </>
  );
}
