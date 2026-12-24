'use client';

import { MdCheck, MdContentCopy, MdDeleteOutline, MdErrorOutline } from 'react-icons/md';

import ObservationCell from '@/components/dashboard/ObservationCell';
import ProducerChip from '@/components/dashboard/ProducerChip';
import StatusToggle from '@/components/dashboard/StatusToggle';
import { formatIsoDate } from '@/helpers/delivery-pace';
import type { ProducerSummary } from '@/helpers/producers';
import { formatDocument } from '@/helpers/utils';
import type { SheetRowData } from '@/interfaces/tr-sheet';

interface SheetRowCardProps {
  row: SheetRowData;
  isSelected: boolean;
  isMutating: boolean;
  copiedKey: string | null;
  onToggleSelect: () => void;
  onToggleStatus: () => void;
  onCopy: (value: string, key: string) => void;
  onEditObservations: () => void;
  onDelete: () => void;
  /** Set when the producer owns more than one property. */
  producer?: ProducerSummary | null;
  onFocusProducer?: () => void;
}

/**
 * Mobile presentation of a row.
 *
 * The table needs min-w-[900px] for six columns, which forced horizontal
 * scrolling on phones and tablets. This renders below `lg` instead.
 */
export default function SheetRowCard({
  row,
  isSelected,
  isMutating,
  copiedKey,
  onToggleSelect,
  onToggleStatus,
  onCopy,
  onEditObservations,
  onDelete,
  producer,
  onFocusProducer,
}: SheetRowCardProps) {
  const documentKey = `${row.cellRange}-document`;

  return (
    // The 3px left stripe carries the status colour used by the summary
    // (emerald = entregue, amber = pendente), so a scrolled list can be
    // scanned for what is left without reading a single label.
    <article
      className={`relative flex flex-col gap-3 border-b border-slate-100 py-4 pr-4 pl-5 transition-colors ${
        isSelected ? 'bg-emerald-50/60' : 'bg-surface'
      }`}>
      <span
        aria-hidden
        className={`absolute inset-y-0 left-0 w-[3px] transition-colors ${
          row.hasDone ? 'bg-emerald-500' : 'bg-amber-400'
        }`}
      />

      <div className="flex items-start gap-3">
        {/* The label pads the 20px box to a ~40px touch target. */}
        <label className="-m-2.5 flex shrink-0 cursor-pointer p-2.5">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={onToggleSelect}
            aria-label={`Selecionar ${row.name}`}
            className="size-5 cursor-pointer accent-emerald-600 focus-ring"
          />
        </label>

        <div className="min-w-0 flex-1">
          {/* Full width, up to two lines: nothing shares the name's row. */}
          <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold text-slate-900">
            {row.name || '—'}
          </h3>

          {/* flex-wrap: a masked CNPJ plus two badges overflows 360px viewports. */}
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="font-mono text-xs text-slate-600">
              {row.cpf ? formatDocument(row.cpf) : '—'}
            </span>

            {row.documentType === 'cnpj' && (
              <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                CNPJ
              </span>
            )}

            {row.cpf && !row.isDocumentValid && (
              <span
                title={
                  row.documentType === 'unknown'
                    ? 'Documento com quantidade de caracteres inválida'
                    : 'Dígito verificador inválido'
                }
                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                <MdErrorOutline aria-hidden /> Inválido
              </span>
            )}

            {row.cpf && (
              <button
                type="button"
                onClick={() => onCopy(row.cpf, documentKey)}
                aria-label={`Copiar documento de ${row.name}`}
                className="-my-1 rounded-md p-2 text-slate-500 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-700">
                {copiedKey === documentKey ? (
                  <MdCheck aria-hidden className="text-emerald-600" />
                ) : (
                  <MdContentCopy aria-hidden />
                )}
              </button>
            )}

            {producer && onFocusProducer && (
              <ProducerChip producer={producer} onClick={onFocusProducer} />
            )}
          </div>

          {/* Secondary facts on one quiet line, labelled for screen readers. */}
          <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <div className="flex min-w-0 gap-1">
              <dt className="text-slate-400">CIB</dt>
              <dd className="truncate text-slate-700">{row.cib || '—'}</dd>
            </div>
            <div className="flex min-w-0 gap-1">
              <dt className="text-slate-400">Imóvel</dt>
              <dd className="truncate text-slate-700">{row.imovelRural || '—'}</dd>
            </div>
            {row.hasDone && row.deliveredAt && (
              <div className="flex min-w-0 gap-1">
                <dt className="text-slate-400">Entregue em</dt>
                <dd className="text-slate-700 tabular-nums">{formatIsoDate(row.deliveredAt)}</dd>
              </div>
            )}
          </dl>
        </div>

        <button
          type="button"
          onClick={onDelete}
          disabled={isMutating}
          aria-label={`Excluir ${row.name || 'registro'}`}
          className="-mt-1.5 -mr-2 shrink-0 rounded-lg p-2.5 text-slate-400 focus-ring transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40">
          <MdDeleteOutline aria-hidden className="text-lg" />
        </button>
      </div>

      {/* Footer: the two things you do from a phone, side by side at the
          bottom of the card where the thumb already is. The observation
          trigger is always rendered, so a note can be added from a phone. */}
      <div className="flex items-center gap-3 pl-8">
        <div className="min-w-0 flex-1">
          <ObservationCell
            observations={row.observations}
            name={row.name}
            disabled={isMutating}
            onEdit={onEditObservations}
            variant="card"
          />
        </div>

        <StatusToggle
          hasDone={row.hasDone}
          label={row.hasDone ? 'Entregue' : 'Pendente'}
          name={row.name}
          disabled={isMutating}
          onToggle={onToggleStatus}
        />
      </div>
    </article>
  );
}
