'use client';

import { useQuery } from '@tanstack/react-query';
import { MdErrorOutline, MdHistory } from 'react-icons/md';

import HistoryEntryItem from '@/components/history/HistoryEntryItem';
import Modal from '@/components/Modal';
import Skeleton from '@/components/Skeleton';
import { useNow } from '@/hooks/useNow';
import type { SheetRowData } from '@/interfaces/tr-sheet';
import { readHistory } from '@/repositories/sheet.repository';

interface RecordHistoryModalProps {
  row: SheetRowData | null;
  onClose: () => void;
}

/**
 * Every change to one record, newest first.
 *
 * Found by the record's identity (CPF/CNPJ + CIB), so changes made before a
 * CPF or CIB correction are listed under the old identity, on the history page.
 */
export default function RecordHistoryModal({ row, onClose }: RecordHistoryModalProps) {
  const now = useNow();
  const { data, isLoading, error } = useQuery({
    queryKey: ['history', 'record', row?.rowKey],
    queryFn: () => readHistory({ rowKey: row!.rowKey, limit: 200 }),
    enabled: row !== null,
  });

  return (
    <Modal
      open={row !== null}
      onClose={onClose}
      size="lg"
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-600">
          <MdHistory aria-hidden className="text-xl" />
        </span>
      }
      title="Histórico do registro"
      description={row ? `${row.name || 'Registro'}${row.cib ? ` · CIB ${row.cib}` : ''}` : ''}>
      <div className="-mx-1 max-h-[60dvh] overflow-y-auto text-left">
        {error ? (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            <MdErrorOutline aria-hidden /> {(error as Error).message}
          </p>
        ) : isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-12 rounded-lg" />
            ))}
          </div>
        ) : (data ?? []).length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-slate-500">
            Nenhuma alteração feita pelo painel neste registro ainda.
          </p>
        ) : (
          <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {(data ?? []).map((entry, index) => (
              <HistoryEntryItem key={`${entry.at}-${index}`} entry={entry} now={now} withDate />
            ))}
          </ol>
        )}
      </div>
    </Modal>
  );
}
