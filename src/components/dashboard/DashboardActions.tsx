'use client';

import { useCallback, useContext, useState } from 'react';
import { MdDownload, MdRestartAlt } from 'react-icons/md';

import { ConfirmModal } from '@/components/CustomModals';
import SyncIndicator from '@/components/dashboard/SyncIndicator';
import ActionMenu from '@/components/ui/ActionMenu';
import { SheetContext } from '@/contexts/useSheetContext';
import { buildCsvFilename, downloadCsv, rowsToCsv } from '@/helpers/csv';

/**
 * Page-level actions in the header.
 *
 * Previously spread across the filter card: "Atualizar" duplicated the sync
 * pill already in the header, and the destructive "Zerar temporada" sat in red
 * next to everyday buttons. Now: sync pill (refresh), CSV export from `sm`,
 * and a "⋯" menu holding CSV on phones plus the season reset.
 */
export default function DashboardActions() {
  const { response, totalRows, updateAllToNoDeliveryStatus, isMutating } = useContext(SheetContext);
  const [confirmReset, setConfirmReset] = useState(false);

  /** Exports what is on screen, respecting filter and sort order. */
  const exportCsv = useCallback(() => {
    downloadCsv(rowsToCsv(response), buildCsvFilename());
  }, [response]);

  return (
    <>
      <SyncIndicator />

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
