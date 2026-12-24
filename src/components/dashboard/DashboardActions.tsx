'use client';

import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useContext, useState } from 'react';
import { MdAdd, MdDownload, MdRestartAlt, MdUploadFile } from 'react-icons/md';
import { toast } from 'react-toastify';

import ImportRecordsModal from '@/components/dashboard/ImportRecordsModal';
import RecordFormModal from '@/components/dashboard/RecordFormModal';
import SyncIndicator from '@/components/dashboard/SyncIndicator';
import ActionMenu from '@/components/ui/ActionMenu';
import { AuthContext } from '@/contexts/useAuthContext';
import { SHEET_QUERY_KEY, SheetContext } from '@/contexts/useSheetContext';
import { buildCsvFilename, downloadCsv, rowsToCsv } from '@/helpers/csv';
import { rowNumberFromA1 } from '@/helpers/sheet-observations';
import type { SheetRowData } from '@/interfaces/tr-sheet';

/**
 * Page-level actions in the header.
 *
 * Everyone: sync pill (refresh) and CSV export.
 * Admins: "Novo registro", and a "⋯" menu holding CSV on phones, import and
 * the season reset. Operators get the CSV button on every screen size instead.
 */
export default function DashboardActions() {
  const { isAdmin } = useContext(AuthContext);
  const { response, totalRows, isMutating, focusProducer } = useContext(SheetContext);
  const queryClient = useQueryClient();
  const router = useRouter();
  /** Bumped per opening, so the form always starts empty. */
  const [newRecordKey, setNewRecordKey] = useState(0);
  const [newRecordOpen, setNewRecordOpen] = useState(false);
  const [importKey, setImportKey] = useState(0);
  const [importOpen, setImportOpen] = useState(false);

  const handleImported = useCallback(
    (added: number) => {
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      toast.success(added === 1 ? '1 registro importado.' : `${added} registros importados.`);
    },
    [queryClient]
  );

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

      {isAdmin && (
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
      )}

      <button
        type="button"
        onClick={exportCsv}
        disabled={response.length === 0}
        title="Exporta os registros filtrados em CSV (compatível com Excel pt-BR)"
        className={`${
          isAdmin ? 'hidden sm:inline-flex' : 'inline-flex'
        } h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-3 text-xs font-medium text-slate-600 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50`}>
        <MdDownload aria-hidden className="text-base" /> Exportar CSV
      </button>

      {isAdmin && (
        <>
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
                key: 'import',
                label: 'Importar registros',
                description: 'Colar do Excel ou enviar um CSV',
                icon: MdUploadFile,
                onSelect: () => {
                  setImportKey((key) => key + 1);
                  setImportOpen(true);
                },
                disabled: isMutating,
              },
              {
                key: 'reset',
                label: 'Fechar temporada',
                description: 'Guarda a temporada e zera os status',
                icon: MdRestartAlt,
                tone: 'danger',
                onSelect: () => router.push('/arquivo?fechar=1'),
                disabled: isMutating || totalRows === 0,
              },
            ]}
          />

          <ImportRecordsModal
            key={`import-${importKey}`}
            open={importOpen}
            onClose={() => setImportOpen(false)}
            onImported={handleImported}
          />

          <RecordFormModal
            key={newRecordKey}
            open={newRecordOpen}
            onClose={() => setNewRecordOpen(false)}
            onCreated={handleCreated}
          />
        </>
      )}
    </>
  );
}
