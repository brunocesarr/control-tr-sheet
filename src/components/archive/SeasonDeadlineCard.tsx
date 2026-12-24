'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MdEvent, MdWarningAmber } from 'react-icons/md';
import { toast } from 'react-toastify';

import { clientEnv } from '@/configs/env.client';
import { formatIsoDate } from '@/helpers/delivery-pace';
import { normaliseDeadline } from '@/helpers/season-deadline';
import { SEASON_SETTINGS_QUERY_KEY, useSeasonSettings } from '@/hooks/useSeasonDeadline';
import { saveSeasonDeadline } from '@/repositories/settings.client';

/**
 * Sets the season deadline on screen (Firestore), without a deploy.
 * "Usar o padrão" removes it, falling back to NEXT_PUBLIC_SEASON_DEADLINE.
 * Admin-only page (/arquivo); the API checks the role again.
 */
export default function SeasonDeadlineCard() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useSeasonSettings();
  /** null = untouched: the input shows the deadline in force. */
  const [draft, setDraft] = useState<string | null>(null);

  const override = data?.override ?? null;
  const fallback = clientEnv.seasonDeadline;
  const effective = override ?? fallback;
  const value = draft ?? effective ?? '';
  const editable = data?.editable ?? false;
  const changed = draft !== null && draft !== (effective ?? '');
  const valid = normaliseDeadline(value) !== null;

  const { mutate, isPending } = useMutation({
    mutationFn: (deadline: string | null) => saveSeasonDeadline(deadline),
    onSuccess: (saved) => {
      queryClient.setQueryData(SEASON_SETTINGS_QUERY_KEY, saved);
      setDraft(null);
      toast.success(
        saved.override
          ? `Prazo definido para ${formatIsoDate(saved.override)}.`
          : 'O prazo voltou ao padrão do servidor.'
      );
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar o prazo.');
    },
  });

  const source = override
    ? `Definido na tela${data?.updatedBy ? ` por ${data.updatedBy}` : ''}${
        data?.updatedAt ? ` em ${new Date(data.updatedAt).toLocaleDateString('pt-BR')}` : ''
      }.`
    : fallback
      ? 'Padrão do servidor (NEXT_PUBLIC_SEASON_DEADLINE).'
      : 'Sem prazo: a contagem regressiva não aparece no painel.';

  return (
    <section
      id="prazo"
      aria-labelledby="season-deadline-title"
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4 shadow-card sm:p-5">
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <MdEvent aria-hidden className="text-xl" />
        </span>
        <div className="min-w-0">
          <h2 id="season-deadline-title" className="text-sm font-semibold text-slate-900">
            Prazo da temporada
          </h2>
          <p className="text-xs text-slate-500">
            Contagem regressiva e alertas de ritmo no painel. {isLoading ? '' : source}
          </p>
        </div>
      </header>

      {!isLoading && !editable && (
        <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <MdWarningAmber aria-hidden className="mt-px shrink-0 text-base" />
          Para editar aqui, configure a conta de serviço do Firebase (FIREBASE_CLIENT_EMAIL e
          FIREBASE_PRIVATE_KEY). Até lá vale o NEXT_PUBLIC_SEASON_DEADLINE.
        </p>
      )}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (changed && valid) mutate(value);
        }}>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          Data
          <input
            type="date"
            value={value}
            min="2000-01-01"
            max="2100-12-31"
            onChange={(event) => setDraft(event.target.value)}
            disabled={!editable || isPending}
            className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-normal text-slate-900 outline-none focus:border-emerald-500 focus:bg-surface focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
          />
        </label>
        <button
          type="submit"
          disabled={!editable || !changed || !valid || isPending}
          className="h-10 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
          {isPending ? 'Salvando…' : 'Salvar'}
        </button>
        {draft !== null && (
          <button
            type="button"
            onClick={() => setDraft(null)}
            disabled={isPending}
            className="h-10 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-50">
            Descartar
          </button>
        )}
        {override !== null && (
          <button
            type="button"
            onClick={() => mutate(null)}
            disabled={!editable || isPending}
            className="h-10 rounded-xl px-3 text-sm font-medium text-slate-600 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50">
            Usar o padrão
          </button>
        )}
      </form>
    </section>
  );
}
