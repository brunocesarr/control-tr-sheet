'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { MdInfoOutline, MdPlaylistAdd } from 'react-icons/md';

import TextField from '@/components/auth/TextField';
import Modal from '@/components/Modal';
import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import {
  NEW_RECORD_LIMITS,
  normaliseNewRecord,
  validateNewRecord,
  type NewRecordField,
} from '@/helpers/new-record';
import { rowIdentityKey } from '@/helpers/row-identity';
import { MAX_OBSERVATION_LENGTH, rowNumberFromA1 } from '@/helpers/sheet-observations';
import { pluralise } from '@/helpers/utils';
import { normaliseDocument } from '@/helpers/validators';
import type { SheetRowData } from '@/interfaces/tr-sheet';
import { addRecord } from '@/services/sheet.service';

interface NewRecordModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (record: SheetRowData) => void;
}

const STATUS_OPTIONS = [
  { value: false, label: 'Não entregue', hint: 'Ainda falta declarar' },
  { value: true, label: 'Entregue', hint: 'Declaração já enviada' },
] as const;

/**
 * "Novo registro": adds a row to the spreadsheet.
 *
 * The same rules run on the server (helpers/new-record), so this form only
 * spares a round trip. The loaded list is used to warn early about an exact
 * duplicate (same CPF/CNPJ and CIB) and to show when the producer already has
 * other properties. Mount with a new `key` per opening so it starts empty.
 */
export default function NewRecordModal({ open, onClose, onCreated }: NewRecordModalProps) {
  const queryClient = useQueryClient();
  const observationsId = useId();

  const [values, setValues] = useState({
    cpf: '',
    name: '',
    cib: '',
    imovelRural: '',
    observations: '',
  });
  const [hasDone, setHasDone] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<NewRecordField, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failure, setFailure] = useState('');

  const input = useMemo(() => normaliseNewRecord({ ...values, hasDone }), [values, hasDone]);
  const errors = useMemo(() => validateNewRecord(input), [input]);

  /** Every row loaded in the list (not just the filtered page). */
  const [rows] = useState(() => queryClient.getQueryData<SheetRowData[]>(SHEET_QUERY_KEY) ?? []);
  const document = normaliseDocument(input.cpf);
  const sameProducer = useMemo(
    () => (document ? rows.filter((row) => normaliseDocument(row.cpf) === document) : []),
    [rows, document]
  );
  const duplicate = useMemo(() => {
    if (errors.cpf || !document) return null;
    const key = rowIdentityKey(input);
    return sameProducer.find((row) => row.rowKey === key) ?? null;
  }, [errors.cpf, document, input, sameProducer]);

  const duplicateMessage = duplicate
    ? `Já existe um registro com este CPF/CNPJ e CIB (linha ${rowNumberFromA1(duplicate.cellRange) ?? '?'}).`
    : '';

  const show = (field: NewRecordField) =>
    (submitted || touched[field]) && errors[field] ? errors[field] : '';
  const set = (field: NewRecordField) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));
  const touch = (field: NewRecordField, format?: (value: string) => string) => () => {
    setTouched((current) => ({ ...current, [field]: true }));
    // Show the stored format once the person leaves the field.
    if (format) setValues((current) => ({ ...current, [field]: format(current[field]) }));
  };

  const canSubmit = Object.keys(errors).length === 0 && !duplicate;
  const knownName = sameProducer[0]?.name ?? '';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setFailure('');
    if (!canSubmit) return;

    setIsSubmitting(true);
    try {
      onCreated(await addRecord(input));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Não foi possível incluir o registro.');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      dismissible={!isSubmitting}
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <MdPlaylistAdd aria-hidden className="text-xl" />
        </span>
      }
      title="Novo registro"
      description="Adiciona uma linha no fim da planilha. Campos com * são obrigatórios.">
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 text-left">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <TextField
              label="CPF ou CNPJ *"
              autoComplete="off"
              placeholder="000.000.000-00"
              value={values.cpf}
              onChange={set('cpf')}
              onBlur={touch('cpf', (value) => normaliseNewRecord({ cpf: value }).cpf)}
              error={show('cpf')}
              maxLength={20}
              uppercase
              disabled={isSubmitting}
              autoFocus
            />
            {!errors.cpf && sameProducer.length > 0 && (
              <p className="flex items-start gap-1 text-xs text-slate-500">
                <MdInfoOutline aria-hidden className="mt-px shrink-0" />
                <span>
                  Este contribuinte já tem{' '}
                  {pluralise(sameProducer.length, '1 imóvel', `${sameProducer.length} imóveis`)} na
                  planilha.
                  {knownName && values.name.trim() === '' && (
                    <>
                      {' '}
                      <button
                        type="button"
                        onClick={() => setValues((current) => ({ ...current, name: knownName }))}
                        className="rounded font-semibold text-emerald-700 underline underline-offset-2 focus-ring hover:text-emerald-800">
                        Usar o nome {knownName}
                      </button>
                    </>
                  )}
                </span>
              </p>
            )}
          </div>

          <TextField
            label="CIB"
            autoComplete="off"
            placeholder="0.000.000-0"
            hint="Código do imóvel na Receita. Diferencia imóveis do mesmo contribuinte."
            value={values.cib}
            onChange={set('cib')}
            onBlur={touch('cib', (value) => normaliseNewRecord({ cib: value }).cib)}
            error={show('cib') || duplicateMessage}
            maxLength={NEW_RECORD_LIMITS.cib}
            uppercase
            disabled={isSubmitting}
          />
        </div>

        <TextField
          label="Nome do contribuinte *"
          autoComplete="off"
          placeholder="Como está na declaração"
          value={values.name}
          onChange={set('name')}
          onBlur={touch('name')}
          error={show('name')}
          maxLength={NEW_RECORD_LIMITS.name}
          uppercase
          disabled={isSubmitting}
        />

        <TextField
          label="Imóvel rural"
          autoComplete="off"
          placeholder="Nome da fazenda ou sítio"
          value={values.imovelRural}
          onChange={set('imovelRural')}
          onBlur={touch('imovelRural')}
          error={show('imovelRural')}
          maxLength={NEW_RECORD_LIMITS.imovelRural}
          uppercase
          disabled={isSubmitting}
        />

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Situação</legend>
          <div className="grid grid-cols-2 gap-2">
            {STATUS_OPTIONS.map((option) => (
              <label
                key={option.label}
                className={`flex cursor-pointer flex-col rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500/40 ${
                  hasDone === option.value
                    ? 'border-emerald-500 bg-emerald-50'
                    : 'border-slate-300 hover:bg-slate-50'
                }`}>
                <input
                  type="radio"
                  name="status"
                  checked={hasDone === option.value}
                  onChange={() => setHasDone(option.value)}
                  disabled={isSubmitting}
                  className="sr-only"
                />
                <span className="text-sm font-semibold text-slate-900">{option.label}</span>
                <span className="text-xs text-slate-500">{option.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor={observationsId} className="text-sm font-medium text-slate-700">
              Observações
            </label>
            <span className="text-xs text-slate-400 tabular-nums" aria-hidden>
              {values.observations.length}/{MAX_OBSERVATION_LENGTH}
            </span>
          </div>
          <textarea
            id={observationsId}
            rows={3}
            value={values.observations}
            onChange={(event) => set('observations')(event.target.value)}
            onBlur={touch('observations')}
            maxLength={MAX_OBSERVATION_LENGTH}
            disabled={isSubmitting}
            aria-invalid={Boolean(show('observations'))}
            aria-describedby={show('observations') ? `${observationsId}-error` : undefined}
            className={`w-full resize-y rounded-lg border bg-surface px-3.5 py-2.5 text-sm text-slate-900 transition outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:bg-slate-50 ${
              show('observations')
                ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100'
                : 'border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100'
            }`}
          />
          {show('observations') && (
            <p
              id={`${observationsId}-error`}
              role="alert"
              className="text-xs font-medium text-red-600">
              {show('observations')}
            </p>
          )}
        </div>

        {failure && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            {failure}
          </p>
        )}

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting || (submitted && !canSubmit) || Boolean(duplicate)}
            className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
            {isSubmitting ? 'Incluindo…' : 'Incluir registro'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
