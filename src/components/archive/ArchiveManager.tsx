'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  MdArchive,
  MdBackup,
  MdCheckCircle,
  MdChevronRight,
  MdDownload,
  MdErrorOutline,
  MdRestore,
  MdSchedule,
} from 'react-icons/md';

import Modal from '@/components/Modal';
import Skeleton from '@/components/Skeleton';
import Tabs from '@/components/ui/Tabs';
import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import {
  archiveCsvUrl,
  closeSeason,
  createBackup,
  listArchive,
  readArchive,
  restoreFromArchive,
  type ArchiveKind,
  type ArchiveRecord,
  type ArchiveSummary,
} from '@/repositories/sheet.repository';

const DATE_TIME = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : DATE_TIME.format(date);
}

function percent(done: number, total: number): string {
  return total === 0 ? '0%' : `${Math.round((done / total) * 100)}%`;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

const NOW_LABEL: Record<ArchiveRecord['now'], { text: string; className: string }> = {
  done: { text: 'Entregue agora', className: 'text-emerald-700' },
  pending: { text: 'Pendente agora', className: 'text-slate-600' },
  missing: { text: 'Não está mais na planilha', className: 'text-red-700' },
};

/**
 * "Temporadas e cópias": closed seasons (a record of who was delivered,
 * compared with today) and daily backups of the sheet (download, and put
 * back records deleted since).
 */
export default function ArchiveManager() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<ArchiveKind>('seasons');
  const [closeOpen, setCloseOpen] = useState(searchParams.get('fechar') === '1');
  const [opened, setOpened] = useState<{ kind: ArchiveKind; id: string } | null>(null);

  // "Fechar temporada" in the records menu lands here with ?fechar=1; drop
  // it so a reload does not reopen the dialog.
  useEffect(() => {
    if (searchParams.get('fechar') === '1') router.replace('/arquivo');
  }, [searchParams, router]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          scope="archive"
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'seasons', label: 'Temporadas', icon: MdArchive },
            { id: 'backups', label: 'Cópias diárias', icon: MdBackup },
          ]}
        />
        {tab === 'seasons' ? (
          <button
            type="button"
            onClick={() => setCloseOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white focus-ring hover:bg-red-500">
            <MdArchive aria-hidden className="text-lg" /> Fechar temporada
          </button>
        ) : (
          <BackupNowButton />
        )}
      </div>

      {tab === 'seasons' ? (
        <SnapshotList kind="seasons" onOpen={(id) => setOpened({ kind: 'seasons', id })} />
      ) : (
        <>
          <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-surface px-4 py-3 text-sm text-slate-600">
            <MdSchedule aria-hidden className="mt-0.5 shrink-0 text-lg text-slate-400" />
            <span>
              Uma cópia da planilha inteira é feita automaticamente no primeiro acesso de cada dia e
              guardada por 30 dias. Em um dia sem acesso ao painel não é feita cópia; use{' '}
              <strong className="font-semibold text-slate-800">Fazer cópia agora</strong> antes de
              mexer muito na planilha.
            </span>
          </p>
          <SnapshotList kind="backups" onOpen={(id) => setOpened({ kind: 'backups', id })} />
        </>
      )}

      {closeOpen && <CloseSeasonModal onClose={() => setCloseOpen(false)} />}
      {opened && (
        <SnapshotModal
          key={`${opened.kind}-${opened.id}`}
          kind={opened.kind}
          id={opened.id}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

function BackupNowButton() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: createBackup,
    onSuccess: () => {
      toast.success('Cópia da planilha guardada.');
      void queryClient.invalidateQueries({ queryKey: ['archive', 'backups'] });
    },
    onError: (error) => toast.error(messageOf(error, 'Não foi possível fazer a cópia.')),
  });
  return (
    <button
      type="button"
      onClick={() => mutation.mutate()}
      disabled={mutation.isPending}
      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white focus-ring hover:bg-emerald-500 disabled:opacity-60">
      <MdBackup aria-hidden className="text-lg" />
      {mutation.isPending ? 'Copiando…' : 'Fazer cópia agora'}
    </button>
  );
}

function SnapshotList({ kind, onOpen }: { kind: ArchiveKind; onOpen: (id: string) => void }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['archive', kind],
    queryFn: () => listArchive(kind),
  });

  if (error) {
    return (
      <p
        role="alert"
        className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <MdErrorOutline aria-hidden className="shrink-0 text-lg" />
        {messageOf(error, 'Não foi possível carregar a lista.')}
      </p>
    );
  }
  if (isLoading) {
    return (
      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-surface p-4">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-14 rounded-lg" />
        ))}
      </div>
    );
  }
  if (!data || data.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-surface px-6 py-12 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
          {kind === 'seasons' ? (
            <MdArchive aria-hidden className="text-2xl" />
          ) : (
            <MdBackup aria-hidden className="text-2xl" />
          )}
        </span>
        <p className="text-sm font-semibold text-slate-900">
          {kind === 'seasons' ? 'Nenhuma temporada fechada ainda' : 'Nenhuma cópia ainda'}
        </p>
        <p className="max-w-sm text-xs text-slate-500">
          {kind === 'seasons'
            ? 'Ao fechar a temporada, a situação de cada registro fica guardada aqui antes de os status serem zerados.'
            : 'A primeira cópia é feita no próximo acesso ao painel.'}
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-card">
      {data.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onOpen(item.id)}
            className="flex w-full items-center gap-3 px-4 py-3 text-left focus-ring transition-colors hover:bg-slate-50">
            <SummaryText item={item} kind={kind} />
            <MdChevronRight aria-hidden className="shrink-0 text-xl text-slate-400" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function SummaryText({ item, kind }: { item: ArchiveSummary; kind: ArchiveKind }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-sm font-semibold text-slate-900">
        {kind === 'seasons' ? item.label : formatWhen(item.createdAt)}
      </span>
      <span className="text-xs text-slate-500">
        {kind === 'seasons' ? `Fechada em ${formatWhen(item.createdAt)} por ${item.createdBy}` : ''}
        {kind === 'backups' && (item.createdBy === 'Automática' ? 'Automática' : item.createdBy)}
        {' · '}
        <span className="tabular-nums">
          {item.done.toLocaleString('pt-BR')} de {item.total.toLocaleString('pt-BR')} entregues (
          {percent(item.done, item.total)})
        </span>
        {kind === 'seasons' && item.resetDone === false && (
          <span className="text-amber-700"> · status não foram zerados</span>
        )}
      </span>
    </span>
  );
}

function CloseSeasonModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const labelId = useId();
  const confirmId = useId();
  const [label, setLabel] = useState(`ITR ${new Date().getFullYear()}`);
  const [typed, setTyped] = useState('');
  const mutation = useMutation({
    mutationFn: () => closeSeason(label.trim()),
    onSuccess: (result) => {
      toast.success(
        `Temporada "${result.label}" guardada; ${result.reset} registros voltaram para não entregue.`
      );
      void queryClient.invalidateQueries({ queryKey: ['archive'] });
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      onClose();
    },
  });
  const valid = label.trim().length >= 2 && typed.trim().toUpperCase() === 'FECHAR';

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!mutation.isPending}
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-red-50 text-red-600">
          <MdArchive aria-hidden className="text-xl" />
        </span>
      }
      title="Fechar a temporada"
      description="Guarda a situação de todos os registros e depois marca todos como NÃO ENTREGUES, para começar o próximo ano.">
      <form
        className="flex flex-col gap-4 text-left"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !mutation.isPending) mutation.mutate();
        }}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={labelId} className="text-sm font-medium text-slate-700">
            Nome da temporada
          </label>
          <input
            id={labelId}
            value={label}
            maxLength={60}
            onChange={(event) => setLabel(event.target.value)}
            disabled={mutation.isPending}
            className="h-11 rounded-lg border border-slate-300 bg-surface px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
          />
        </div>
        <ul className="list-disc space-y-1 rounded-lg bg-slate-50 py-3 pr-3 pl-8 text-xs text-slate-600">
          <li>A cópia é guardada antes de qualquer mudança e pode ser baixada depois.</li>
          <li>Os status zerados não voltam com &quot;Desfazer&quot;.</li>
          <li>Pode levar alguns segundos com muitos registros.</li>
        </ul>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={confirmId} className="text-sm font-medium text-slate-700">
            Digite <strong className="font-mono">FECHAR</strong> para confirmar
          </label>
          <input
            id={confirmId}
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
            disabled={mutation.isPending}
            className="h-11 rounded-lg border border-slate-300 bg-surface px-3.5 font-mono text-sm text-slate-900 uppercase outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
          />
        </div>
        {mutation.error && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            <MdErrorOutline aria-hidden />{' '}
            {messageOf(mutation.error, 'Não foi possível fechar a temporada.')}
          </p>
        )}
        <div className="modal-actions flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 focus-ring hover:bg-slate-50 disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!valid || mutation.isPending}
            className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
            {mutation.isPending ? 'Fechando…' : 'Fechar temporada'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

type RecordFilter = 'pending' | 'missing' | 'all';

function SnapshotModal({
  kind,
  id,
  onClose,
}: {
  kind: ArchiveKind;
  id: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['archive', kind, id],
    queryFn: () => readArchive(kind, id),
  });
  const [filter, setFilter] = useState<RecordFilter>(kind === 'seasons' ? 'pending' : 'missing');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const records = data?.records ?? [];
    return {
      pending: records.filter((record) => !record.hasDone).length,
      missing: records.filter((record) => record.now === 'missing').length,
      all: records.length,
      stillPending: records.filter((record) => !record.hasDone && record.now === 'pending').length,
    };
  }, [data]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const digits = query.replace(/\D/g, '');
    return (data?.records ?? []).filter((record) => {
      if (filter === 'pending' && record.hasDone) return false;
      if (filter === 'missing' && record.now !== 'missing') return false;
      if (!needle) return true;
      return (
        record.name.toLowerCase().includes(needle) ||
        (digits.length >= 3 && record.cpf.replace(/\D/g, '').includes(digits))
      );
    });
  }, [data, filter, query]);

  const restore = useMutation({
    mutationFn: (rowKeys: string[]) => restoreFromArchive(kind, id, rowKeys),
    onSuccess: (result) => {
      toast.success(
        result.added === 1
          ? '1 registro restaurado no fim da planilha.'
          : `${result.added} registros restaurados no fim da planilha.`
      );
      void queryClient.invalidateQueries({ queryKey: ['archive', kind, id] });
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
    },
    onError: (failure) => toast.error(messageOf(failure, 'Não foi possível restaurar.')),
  });
  const missing = (data?.records ?? []).filter((record) => record.now === 'missing');

  const summary = data?.summary;
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      dismissible={!restore.isPending}
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          {kind === 'seasons' ? (
            <MdArchive aria-hidden className="text-xl" />
          ) : (
            <MdBackup aria-hidden className="text-xl" />
          )}
        </span>
      }
      title={
        summary
          ? kind === 'seasons'
            ? summary.label
            : `Cópia de ${formatWhen(summary.createdAt)}`
          : 'Carregando…'
      }
      description={
        summary
          ? `${summary.total.toLocaleString('pt-BR')} registros · ${summary.done.toLocaleString('pt-BR')} entregues (${percent(summary.done, summary.total)}) · ${summary.pending.toLocaleString('pt-BR')} pendentes`
          : undefined
      }>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {messageOf(error, 'Não foi possível abrir.')}
        </p>
      ) : isLoading || !data ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-10 rounded-lg" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-left">
          {kind === 'seasons' && counts.pending > 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Dos {counts.pending} que ficaram pendentes nessa temporada,{' '}
              <strong className="font-semibold text-slate-900">{counts.stillPending}</strong>{' '}
              continuam pendentes agora.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Mostrar" className="flex flex-wrap gap-1.5">
              {(
                [
                  ['pending', `Pendentes na ${kind === 'seasons' ? 'temporada' : 'cópia'}`],
                  ['missing', 'Excluídos desde então'],
                  ['all', 'Todos'],
                ] as const
              ).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium focus-ring ${
                    filter === value
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}>
                  {text} <span className="text-slate-400 tabular-nums">{counts[value]}</span>
                </button>
              ))}
            </div>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar nome ou CPF"
              aria-label="Buscar na cópia"
              className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-surface px-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 sm:max-w-56"
            />
          </div>

          <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
            {visible.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-500">
                {filter === 'missing'
                  ? 'Nenhum registro desta cópia foi excluído da planilha.'
                  : 'Nada para mostrar.'}
              </p>
            ) : (
              <table className="w-full min-w-[520px] text-left text-xs">
                <caption className="sr-only">Registros guardados</caption>
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Nome
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      CPF/CNPJ
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Na {kind === 'seasons' ? 'temporada' : 'cópia'}
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Agora
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visible.slice(0, 300).map((record) => (
                    <tr key={`${record.row}-${record.rowKey}`}>
                      <td className="max-w-48 truncate px-3 py-2 text-slate-900">{record.name}</td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-700">
                        {record.cpf}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {record.hasDone ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <MdCheckCircle aria-hidden /> Entregue
                          </span>
                        ) : (
                          <span className="text-slate-600">Pendente</span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2 whitespace-nowrap ${NOW_LABEL[record.now].className}`}>
                        {NOW_LABEL[record.now].text}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {visible.length > 300 && (
            <p className="text-xs text-slate-500">
              Mostrando 300 de {visible.length}. Baixe o CSV para ver todos.
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <a
              href={archiveCsvUrl(kind, id)}
              download
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 focus-ring hover:bg-slate-50">
              <MdDownload aria-hidden className="text-lg" /> Baixar CSV completo
            </a>
            {missing.length > 0 && (
              <button
                type="button"
                disabled={restore.isPending}
                onClick={() => restore.mutate(missing.slice(0, 500).map((r) => r.rowKey))}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring hover:bg-emerald-500 disabled:opacity-60">
                <MdRestore aria-hidden className="text-lg" />
                {restore.isPending
                  ? 'Restaurando…'
                  : missing.length === 1
                    ? 'Restaurar 1 excluído'
                    : `Restaurar ${Math.min(missing.length, 500)} excluídos`}
              </button>
            )}
          </div>
          {missing.length > 0 && (
            <p className="text-xs text-slate-500">
              Os restaurados voltam no fim da planilha, com o status e os dados que tinham na{' '}
              {kind === 'seasons' ? 'temporada' : 'cópia'}.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
