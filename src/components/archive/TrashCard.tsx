'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MdDeleteSweep, MdErrorOutline, MdRestore, MdWarningAmber } from 'react-icons/md';
import { toast } from 'react-toastify';

import Skeleton from '@/components/Skeleton';
import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import { formatRelativeTime } from '@/helpers/relative-time';
import { rowNumberFromA1 } from '@/helpers/sheet-observations';
import { useNow } from '@/hooks/useNow';
import { fetchTrash, restoreFromTrash, type TrashListItem } from '@/repositories/trash.client';

export const TRASH_QUERY_KEY = ['trash'] as const;

/**
 * Records deleted in the last 30 days, with "Restaurar". A restored record
 * goes back to the end of the sheet. Admin-only page (/arquivo).
 */
export default function TrashCard() {
  const now = useNow();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: TRASH_QUERY_KEY,
    queryFn: fetchTrash,
  });

  const { mutate, isPending, variables } = useMutation({
    mutationFn: (item: TrashListItem) => restoreFromTrash(item.id),
    onSuccess: (record, item) => {
      void queryClient.invalidateQueries({ queryKey: TRASH_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      const row = rowNumberFromA1(record.cellRange);
      toast.success(`${item.name} restaurado${row ? ` na linha ${row}` : ''}.`);
    },
    onError: (failure) => {
      void queryClient.invalidateQueries({ queryKey: TRASH_QUERY_KEY });
      toast.error(failure instanceof Error ? failure.message : 'Não foi possível restaurar.');
    },
  });

  const items = data?.items ?? [];
  const retention = data?.retentionDays ?? 30;

  return (
    <section
      aria-labelledby="trash-title"
      className="rounded-2xl border border-slate-200 bg-surface shadow-card">
      <header className="flex items-start gap-3 border-b border-slate-100 p-4 sm:p-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600">
          <MdDeleteSweep aria-hidden className="text-xl" />
        </span>
        <div className="min-w-0">
          <h2 id="trash-title" className="text-sm font-semibold text-slate-900">
            Lixeira
          </h2>
          <p className="text-xs text-slate-500">
            Registros excluídos nos últimos {retention} dias, com imóvel e observações. Restaurar
            devolve o registro ao fim da planilha.
          </p>
        </div>
      </header>

      {error ? (
        <p className="flex items-center justify-center gap-2 px-6 py-10 text-sm text-red-700">
          <MdErrorOutline aria-hidden className="text-lg" />
          {(error as Error).message || 'Não foi possível carregar a lixeira.'}
        </p>
      ) : isLoading ? (
        <div className="flex flex-col gap-3 p-4" aria-hidden>
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : data && !data.enabled ? (
        <p className="m-4 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <MdWarningAmber aria-hidden className="mt-px shrink-0 text-base" />A lixeira precisa da
          conta de serviço do Firebase (FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY). Sem ela,
          registros excluídos ficam só nas cópias diárias.
        </p>
      ) : items.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-slate-500">Nada na lixeira.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => {
            const restoring = isPending && variables?.id === item.id;
            const deletedAt = Date.parse(item.deletedAt);
            const when =
              now > 0 && Number.isFinite(deletedAt) ? formatRelativeTime(deletedAt, now) : '';
            return (
              <li
                key={item.id}
                className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {item.name || 'Sem nome'}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        item.hasDone
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                      {item.hasDone ? 'Entregue' : 'Pendente'}
                    </span>
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {[item.cpf, item.cib, item.imovelRural].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-xs text-slate-500">
                    {item.row ? `Era a linha ${item.row} · ` : ''}
                    Excluído {when || 'recentemente'}
                    {item.deletedBy ? ` por ${item.deletedBy}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => mutate(item)}
                  disabled={isPending}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-3 text-xs font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50">
                  <MdRestore aria-hidden className="text-base" />
                  {restoring ? 'Restaurando…' : 'Restaurar'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
