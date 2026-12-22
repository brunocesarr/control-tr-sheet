import 'server-only';

import {
  GoogleSpreadsheet,
  type GoogleSpreadsheetRow,
  type GoogleSpreadsheetWorksheet,
} from 'google-spreadsheet';

import { normaliseObservation, rowNumberFromA1 } from '@/helpers/sheet-observations';

import { serverEnv } from '@/configs/env.server';
import { COLUMN_ALIASES, HeaderResolver, type HeaderMatch } from '@/helpers/sheet-headers';
import {
  detectWriteFormat,
  parseStatus,
  toCellValue,
  toDisplayStatus,
  type StatusWriteFormat,
} from '@/helpers/sheet-status';
import { withRetry } from '@/helpers/utils';
import type { RawSheetRow } from '@/interfaces/tr-sheet';
import { getSpreadSheetAccountAuth } from '@/repositories/base/apiGoogleSheet';

/**
 * There is deliberately NO hardcoded STATUS_COLUMN constant.
 *
 * Headers in this spreadsheet are:
 *   A='Coluna 1'  B='STATUS'  C='CPF'  D='NOME'  E='CIB'
 *   F='IMOVEL RURAL'  G='OBSERVAÇÕES'
 *
 * Assuming 'F' (as an earlier revision did) would have written booleans over
 * every rural property name. The column letter is derived from the header row
 * at runtime, so reordering columns in the sheet is a no-op here.
 *
 * This layer returns RawSheetRow, not SheetRowData: `isCpfValid` is derived in
 * sheet.service.ts so the CPF rule exists in exactly one place.
 */

interface LoadedSheet {
  worksheet: GoogleSpreadsheetWorksheet;
  headers: HeaderResolver;
  statusHeader: HeaderMatch;
}

/**
 * ── Worksheet cache ─────────────────────────────────────────────────────────
 * doc.loadInfo() fetches the metadata of the whole spreadsheet and used to run
 * on EVERY request, before the header read and the actual read/write. Fluid
 * Compute reuses function instances, so the worksheet handle is kept for a
 * short while and that round trip is skipped on warm requests.
 *
 * Only the handle is cached. The header row is still re-read on every request
 * (loadSheetWithHeaders), so inserting or moving a column in the sheet can
 * never make a write land in the wrong column, which is the failure this file
 * guards against everywhere else.
 */
const WORKSHEET_CACHE_TTL_MS = 5 * 60_000;
let worksheetCache: { value: Promise<GoogleSpreadsheetWorksheet>; expiresAt: number } | null = null;

async function fetchWorksheet(): Promise<GoogleSpreadsheetWorksheet> {
  const doc = new GoogleSpreadsheet(serverEnv.googleSheetId, getSpreadSheetAccountAuth());
  await withRetry(() => doc.loadInfo());

  const worksheet = doc.sheetsByTitle[serverEnv.googleSheetTabName];
  if (!worksheet) {
    throw new Error(
      `Aba "${serverEnv.googleSheetTabName}" não encontrada. ` +
        `Disponíveis: ${Object.keys(doc.sheetsByTitle).join(', ')}`
    );
  }
  return worksheet;
}

function loadWorksheet(): Promise<GoogleSpreadsheetWorksheet> {
  const now = Date.now();
  if (worksheetCache && worksheetCache.expiresAt > now) return worksheetCache.value;

  // Cache the promise, not the result, so concurrent cold requests share one
  // loadInfo() call instead of each starting their own.
  const value = fetchWorksheet();
  worksheetCache = { value, expiresAt: now + WORKSHEET_CACHE_TTL_MS };
  value.catch(() => invalidateWorksheetCache(value));
  return value;
}

/** Drops the cached handle, e.g. after the tab was renamed or deleted. */
function invalidateWorksheetCache(expected?: Promise<GoogleSpreadsheetWorksheet>): void {
  if (!expected || worksheetCache?.value === expected) worksheetCache = null;
}

/** Any failure discards the handle, so a broken one never outlives one request. */
async function withWorksheetRecovery<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    invalidateWorksheetCache();
    throw error;
  }
}

/**
 * Writes run one at a time per instance. The cached worksheet keeps a single
 * cell cache, and saveUpdatedCells() saves every dirty cell in it, so two
 * interleaved writes could otherwise save, or fail on, each other's cells.
 */
let writeQueue: Promise<unknown> = Promise.resolve();

function serialiseWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => undefined);
  return run;
}

async function loadSheetWithHeaders(): Promise<LoadedSheet> {
  const worksheet = await loadWorksheet();
  await withRetry(() => worksheet.loadHeaderRow());

  const headers = new HeaderResolver(worksheet.headerValues);
  const statusHeader = headers.require('STATUS', COLUMN_ALIASES.status);

  return { worksheet, headers, statusHeader };
}

function toCellRange(statusHeader: HeaderMatch, row: GoogleSpreadsheetRow): string {
  return `${statusHeader.letter}${row.rowNumber}`;
}

function resolveWriteFormat(currentValue: unknown): StatusWriteFormat {
  const configured = serverEnv.sheetStatusWriteMode;
  if (configured !== 'auto') return configured;
  // Empty cells give no signal — default to text, matching the visible column.
  return detectWriteFormat(currentValue) ?? 'text';
}

/** Returns RawSheetRow[] — enrichment happens in the service layer. */
export function getSheet(): Promise<RawSheetRow[]> {
  return withWorksheetRecovery(readSheet);
}

async function readSheet(): Promise<RawSheetRow[]> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  const rows = await withRetry(() => worksheet.getRows());
  const labels = serverEnv.sheetStatusLabels;

  return (
    rows
      .map((row) => {
        const hasDone = parseStatus(row.get(statusHeader.header));

        return {
          cellRange: toCellRange(statusHeader, row),
          hasDone,
          status: toDisplayStatus(hasDone, labels),
          cpf: headers.read(row, COLUMN_ALIASES.cpf),
          name: headers.read(row, COLUMN_ALIASES.name),
          cib: headers.read(row, COLUMN_ALIASES.cib) || undefined,
          imovelRural: headers.read(row, COLUMN_ALIASES.imovelRural) || undefined,
          observations: headers.read(row, COLUMN_ALIASES.observations) || undefined,
        } satisfies RawSheetRow;
      })
      // Trailing blank rows are common in shared sheets — drop them.
      .filter((row) => row.cpf !== '' || row.name !== '')
  );
}

export function updateStatus(cellRange: string, hasDone: boolean): Promise<void> {
  return serialiseWrite(() => withWorksheetRecovery(() => writeStatus(cellRange, hasDone)));
}

async function writeStatus(cellRange: string, hasDone: boolean): Promise<void> {
  const { worksheet, statusHeader } = await loadSheetWithHeaders();

  assertRangeTargetsStatusColumn(cellRange, statusHeader);

  await withRetry(() => worksheet.loadCells(cellRange));
  const cell = worksheet.getCellByA1(cellRange);

  const format = resolveWriteFormat(cell.value);
  cell.value = toCellValue(hasDone, format, serverEnv.sheetStatusLabels);

  await withRetry(() => worksheet.saveUpdatedCells());
}

/**
 * Bulk write in a single saveUpdatedCells() call — one API round trip instead
 * of N, which matters against the 60 requests/minute quota.
 */
export function updateAllStatus(cellRanges: string[], hasDone: boolean): Promise<number> {
  if (cellRanges.length === 0) return Promise.resolve(0);
  return serialiseWrite(() => withWorksheetRecovery(() => writeAllStatus(cellRanges, hasDone)));
}

async function writeAllStatus(cellRanges: string[], hasDone: boolean): Promise<number> {
  const { worksheet, statusHeader } = await loadSheetWithHeaders();
  cellRanges.forEach((range) => assertRangeTargetsStatusColumn(range, statusHeader));

  await withRetry(() => worksheet.loadCells(cellRanges));

  const labels = serverEnv.sheetStatusLabels;
  cellRanges.forEach((range) => {
    const cell = worksheet.getCellByA1(range);
    cell.value = toCellValue(hasDone, resolveWriteFormat(cell.value), labels);
  });

  await withRetry(() => worksheet.saveUpdatedCells());
  return cellRanges.length;
}

/**
 * Last line of defence: even though the route handler whitelists the A1 syntax,
 * refuse to write outside the resolved STATUS column. This is precisely the
 * mistake that would have clobbered 'IMOVEL RURAL' when the column letter was
 * hardcoded to 'F'.
 */
function assertRangeTargetsStatusColumn(cellRange: string, statusHeader: HeaderMatch): void {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(cellRange);
  // RegExpExecArray indexing is `string | undefined` under
  // noUncheckedIndexedAccess — bind the group before comparing it.
  const column = match?.[1];

  if (!column) {
    throw new Error(`Referência A1 inválida: "${cellRange}".`);
  }

  if (column !== statusHeader.letter) {
    throw new Error(
      `Escrita bloqueada: "${cellRange}" não pertence à coluna de STATUS ` +
        `("${statusHeader.letter}", cabeçalho "${statusHeader.header}").`
    );
  }
}

/**
 * Writes the OBSERVAÇÕES cell for the row identified by its STATUS reference.
 *
 * The client only ever knows `cellRange`, which is the STATUS cell (e.g. 'B7').
 * The observations column letter is resolved from the header row here and never
 * accepted from the request — same reasoning as the missing STATUS_COLUMN
 * constant. So a caller cannot aim this write at an arbitrary column.
 *
 * Returns the resolved target and the stored value so the API can echo exactly
 * what landed in the sheet after normalisation.
 */
export function updateObservations(
  statusCellRange: string,
  observations: string
): Promise<{ cellRange: string; observations: string }> {
  return serialiseWrite(() =>
    withWorksheetRecovery(() => writeObservations(statusCellRange, observations))
  );
}

async function writeObservations(
  statusCellRange: string,
  observations: string
): Promise<{ cellRange: string; observations: string }> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();

  // Validate the incoming reference against the STATUS column first: it proves
  // the caller is pointing at a real row rather than a fabricated address.
  assertRangeTargetsStatusColumn(statusCellRange, statusHeader);

  const rowNumber = rowNumberFromA1(statusCellRange);
  if (rowNumber === null) {
    throw new Error(`Referência A1 inválida: "${statusCellRange}".`);
  }

  const observationsHeader = headers.require('OBSERVAÇÕES', COLUMN_ALIASES.observations);

  // Defensive: a sheet whose STATUS and OBSERVAÇÕES aliases collide would make
  // this write silently flip a delivery status.
  if (observationsHeader.letter === statusHeader.letter) {
    throw new Error(
      `Conflito de colunas: OBSERVAÇÕES e STATUS resolveram para "${statusHeader.letter}".`
    );
  }

  const targetRange = `${observationsHeader.letter}${rowNumber}`;
  const value = normaliseObservation(observations);

  await withRetry(() => worksheet.loadCells(targetRange));
  const cell = worksheet.getCellByA1(targetRange);

  // null clears the cell; '' would leave an empty-string value behind that
  // reads back as a non-empty cell in some Sheets clients.
  cell.value = value.length === 0 ? null : value;

  await withRetry(() => worksheet.saveUpdatedCells());

  return { cellRange: targetRange, observations: value };
}
