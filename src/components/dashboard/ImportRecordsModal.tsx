'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useId, useMemo, useRef, useState } from 'react';
import {
  MdCheckCircle,
  MdDownload,
  MdErrorOutline,
  MdUploadFile,
  MdWarningAmber,
} from 'react-icons/md';

import Modal from '@/components/Modal';
import { SHEET_QUERY_KEY } from '@/contexts/useSheetContext';
import { downloadCsv } from '@/helpers/csv';
import {
  buildImportPreview,
  describeProblem,
  importTemplateCsv,
  IMPORT_TEMPLATE_HEADERS,
  MAX_IMPORT_RECORDS,
} from '@/helpers/import-records';
import { rowNumberFromA1 } from '@/helpers/sheet-observations';
import type { SheetRowData } from '@/interfaces/tr-sheet';
import { importRecords, type ImportResult } from '@/repositories/sheet.repository';

interface ImportRecordsModalProps {
  open: boolean;
  onClose: () => void;
  /** After a successful import, with how many were added. */
  onImported: (added: number) => void;
}

/** Rows drawn in the preview; the summary always counts all of them. */
const PREVIEW_ROWS = 200;

/**
 * UTF-8 first; Excel on Windows still saves "CSV" as Windows-1252, which
 * would turn "JOÃO" into "JO�O" if read as UTF-8.
 */
async function readFileText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/**
 * "Importar registros": paste lines from Excel / Google Sheets or choose a
 * CSV, check every line before anything is sent (same rules as the form,
 * plus what is already in the sheet), then add the valid ones in one go.
 * Mount with a new `key` per opening so it starts empty.
 */
export default function ImportRecordsModal({ open, onClose, onImported }: ImportRecordsModalProps) {
  const queryClient = useQueryClient();
  const textId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failure, setFailure] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  /** Identity → sheet row of every loaded record. */
  const [existing] = useState(() => {
    const rows = queryClient.getQueryData<SheetRowData[]>(SHEET_QUERY_KEY) ?? [];
    return new Map(rows.map((row) => [row.rowKey, rowNumberFromA1(row.cellRange) ?? 0]));
  });

  const deferredText = useDeferredValue(text);
  const preview = useMemo(
    () => buildImportPreview(deferredText, existing),
    [deferredText, existing]
  );
  const problems = preview.rows.length - preview.ready;
  const visible = (onlyProblems ? preview.rows.filter((row) => row.problem) : preview.rows).slice(
    0,
    PREVIEW_ROWS
  );

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setText(await readFileText(file));
    setResult(null);
  };

  const submit = async () => {
    const ready = preview.rows.filter((row) => row.problem === null);
    if (ready.length === 0) return;
    setIsSubmitting(true);
    setFailure('');
    try {
      const outcome = await importRecords(ready.map((row) => row.input));
      // Report problems by file line, not by position in what was sent.
      setResult({
        ...outcome,
        skipped: outcome.skipped.map((item) => ({
          index: ready[item.index]?.line ?? item.index,
          reason: item.reason,
        })),
      });
      if (outcome.added > 0) onImported(outcome.added);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Não foi possível importar.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      dismissible={!isSubmitting}
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <MdUploadFile aria-hidden className="text-xl" />
        </span>
      }
      title={result ? 'Importação concluída' : 'Importar registros'}
      description={
        result
          ? undefined
          : `Cole linhas copiadas do Excel ou do Google Sheets, ou escolha um arquivo CSV. Até ${MAX_IMPORT_RECORDS} por vez.`
      }>
      {result ? (
        <div className="flex flex-col gap-4 text-left">
          <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            <MdCheckCircle aria-hidden className="shrink-0 text-lg" />
            {result.added === 1
              ? '1 registro incluído no fim da planilha.'
              : `${result.added} registros incluídos no fim da planilha.`}
          </p>
          {result.skipped.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">
                {result.skipped.length === 1
                  ? '1 linha não foi incluída:'
                  : `${result.skipped.length} linhas não foram incluídas:`}
              </p>
              <ul className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 text-sm">
                {result.skipped.map((item) => (
                  <li
                    key={`${item.index}-${item.reason}`}
                    className="flex gap-3 border-b border-slate-100 px-3 py-2 last:border-0">
                    <span className="w-16 shrink-0 text-slate-500 tabular-nums">
                      Linha {item.index}
                    </span>
                    <span className="text-slate-700">{item.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring hover:bg-emerald-500">
            Concluir
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(event) => void chooseFile(event.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-700 focus-ring hover:bg-slate-50 disabled:opacity-50">
              <MdUploadFile aria-hidden className="text-lg" /> Escolher arquivo CSV
            </button>
            <button
              type="button"
              onClick={() => downloadCsv(importTemplateCsv(), 'modelo-importacao.csv')}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-emerald-700 focus-ring hover:bg-emerald-50">
              <MdDownload aria-hidden className="text-lg" /> Baixar modelo
            </button>
            {fileName && (
              <span className="truncate text-xs text-slate-500" title={fileName}>
                {fileName}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={textId} className="text-sm font-medium text-slate-700">
              Linhas a importar
            </label>
            <textarea
              id={textId}
              rows={5}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setFileName('');
              }}
              disabled={isSubmitting}
              spellCheck={false}
              placeholder={`${IMPORT_TEMPLATE_HEADERS.join('\t')}\n935.411.347-80\tFULANO DE TAL\t1.234.567-8\tFAZENDA EXEMPLO`}
              className="w-full resize-y rounded-lg border border-slate-300 bg-surface px-3.5 py-2.5 font-mono text-xs text-slate-900 transition outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            />
            <p className="text-xs text-slate-500">
              A primeira linha pode ter os títulos das colunas (em qualquer ordem). Sem títulos, a
              ordem esperada é: {IMPORT_TEMPLATE_HEADERS.join(', ')}.
            </p>
          </div>

          {preview.rows.length > 0 && (
            <div className="flex flex-col gap-2" aria-live="polite">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
                  <MdCheckCircle aria-hidden /> {preview.ready} prontos
                </span>
                {problems > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800">
                    <MdWarningAmber aria-hidden /> {problems} com problema (ficam de fora)
                  </span>
                )}
                {problems > 0 && (
                  <label className="ml-auto inline-flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={onlyProblems}
                      onChange={(event) => setOnlyProblems(event.target.checked)}
                      className="size-4 accent-emerald-600"
                    />
                    Só os com problema
                  </label>
                )}
              </div>
              {preview.truncated && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Só as primeiras {MAX_IMPORT_RECORDS} linhas foram lidas. Importe o restante em
                  seguida.
                </p>
              )}
              <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <caption className="sr-only">Prévia da importação</caption>
                  <thead className="sticky top-0 bg-slate-50 text-slate-500">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Linha
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Nome
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        CPF/CNPJ
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        CIB
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Resultado
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((row) => (
                      <tr key={row.line}>
                        <td className="px-3 py-2 text-slate-500 tabular-nums">{row.line}</td>
                        <td className="max-w-40 truncate px-3 py-2 text-slate-900">
                          {row.input.name || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-700">
                          {row.input.cpf || '—'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-700">
                          {row.input.cib || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {row.problem ? (
                            <span className="inline-flex items-start gap-1 text-amber-800">
                              <MdWarningAmber aria-hidden className="mt-px shrink-0" />
                              {describeProblem(row.problem)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              <MdCheckCircle aria-hidden />
                              {row.input.hasDone ? 'Pronto (entregue)' : 'Pronto'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {failure && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              <MdErrorOutline aria-hidden /> {failure}
            </p>
          )}

          <div className="modal-actions flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-50">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void submit()}
              disabled={isSubmitting || preview.ready === 0}
              className="flex-[2] rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
              {isSubmitting
                ? 'Importando…'
                : preview.ready === 1
                  ? 'Importar 1 registro'
                  : `Importar ${preview.ready} registros`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
