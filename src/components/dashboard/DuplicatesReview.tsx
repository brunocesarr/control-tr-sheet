'use client';

import { useContext, useMemo } from 'react';
import { MdArrowBack, MdCheckCircle, MdWarningAmber } from 'react-icons/md';

import { SheetContext } from '@/contexts/useSheetContext';
import { formatIsoDate } from '@/helpers/delivery-pace';
import { rowNumber, type ComparedField } from '@/helpers/duplicates';
import { formatDocument } from '@/helpers/utils';
import type { SheetRowData } from '@/interfaces/tr-sheet';

const FIELD_LABEL: Record<ComparedField, string> = {
  status: 'status',
  name: 'nome',
  imovelRural: 'imóvel',
  observations: 'observação',
  deliveredAt: 'data da entrega',
};

/** Builds "status e observação" / "status, nome e imóvel". */
function listFields(fields: readonly ComparedField[]): string {
  const labels = fields.map((field) => FIELD_LABEL[field]);
  return labels.length <= 1
    ? (labels[0] ?? '')
    : `${labels.slice(0, -1).join(', ')} e ${labels.at(-1)}`;
}

function Field({ label, value, highlight }: { label: string; value: string; highlight: boolean }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="w-24 shrink-0 text-slate-400">{label}</dt>
      <dd
        className={`min-w-0 break-words ${
          highlight
            ? '-mx-1 rounded bg-amber-100 px-1 font-medium text-amber-900'
            : 'text-slate-700'
        }`}>
        {value || '—'}
      </dd>
    </div>
  );
}

function Copy({ row, differences }: { row: SheetRowData; differences: ComparedField[] }) {
  const differs = (field: ComparedField) => differences.includes(field);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">
          Linha <span className="tabular-nums">{rowNumber(row.cellRange)}</span>
        </p>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            row.hasDone ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
          } ${differs('status') ? 'ring-2 ring-amber-300' : ''}`}>
          {row.hasDone ? 'Entregue' : 'Pendente'}
        </span>
      </div>
      <dl className="flex flex-col gap-1 text-xs">
        <Field label="Nome" value={row.name} highlight={differs('name')} />
        <Field label="Imóvel" value={row.imovelRural ?? ''} highlight={differs('imovelRural')} />
        <Field
          label="Observação"
          value={row.observations ?? ''}
          highlight={differs('observations')}
        />
        {(row.deliveredAt || differs('deliveredAt')) && (
          <Field
            label="Entregue em"
            value={row.deliveredAt ? formatIsoDate(row.deliveredAt) : ''}
            highlight={differs('deliveredAt')}
          />
        )}
      </dl>
    </div>
  );
}

/**
 * Review of records that appear in more than one row (?status=duplicados):
 * the copies side by side with their row numbers and what differs, so the
 * team can decide which row to keep and delete the other in the sheet.
 * Nothing is deleted from here.
 */
export default function DuplicatesReview() {
  const { duplicateGroups, response, resetFilter, filter } = useContext(SheetContext);

  // The search box still narrows the review.
  const visible = useMemo(() => {
    const matching = new Set(response.map((row) => row.cellRange));
    return duplicateGroups.filter((group) => group.rows.some((row) => matching.has(row.cellRange)));
  }, [duplicateGroups, response]);

  return (
    <section aria-labelledby="duplicates-title" className="flex flex-col gap-3">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4 shadow-card sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h2 id="duplicates-title" className="text-base font-semibold text-slate-900">
            Registros duplicados
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
            Mesmo CPF/CNPJ e mesmo CIB em mais de uma linha. Confira qual linha manter e apague a
            outra direto na planilha: o painel atualiza sozinho em até 1 minuto (ou toque em
            atualizar). Os campos em destaque são diferentes entre as cópias.
          </p>
        </div>
        <button
          type="button"
          onClick={resetFilter}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-surface px-3.5 text-sm font-medium text-slate-700 focus-ring transition-colors hover:bg-slate-50 sm:h-10">
          <MdArrowBack aria-hidden /> Voltar
        </button>
      </header>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-surface p-6 text-center text-sm text-slate-600">
          {duplicateGroups.length === 0
            ? 'Nenhum registro duplicado. Tudo certo.'
            : `Nenhum duplicado corresponde a “${filter.keyword}”.`}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((group) => {
            const first = group.rows[0]!;
            const name = group.rows.reduce(
              (longest, row) => (row.name.length > longest.length ? row.name : longest),
              ''
            );
            return (
              <li
                key={group.key}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4 shadow-card">
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <p className="text-[15px] leading-snug font-semibold text-slate-900">{name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      <span className="font-mono">{formatDocument(first.cpf)}</span> · CIB{' '}
                      <span className="tabular-nums">{first.cib}</span> ·{' '}
                      <span className="tabular-nums">{group.rows.length} linhas</span>
                    </p>
                  </div>
                  {group.differences.length === 0 ? (
                    <span className="inline-flex w-fit shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                      <MdCheckCircle aria-hidden /> Cópias idênticas
                    </span>
                  ) : (
                    <span className="inline-flex w-fit shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                      <MdWarningAmber aria-hidden /> Diferem em {listFields(group.differences)}
                    </span>
                  )}
                </div>
                <div
                  className={`grid gap-2 md:grid-cols-2 ${group.rows.length > 2 ? 'xl:grid-cols-3' : ''}`}>
                  {group.rows.map((row) => (
                    <Copy key={row.cellRange} row={row} differences={group.differences} />
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
