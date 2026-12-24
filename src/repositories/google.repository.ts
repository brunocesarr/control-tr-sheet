import 'server-only';

import {
  GoogleSpreadsheet,
  type GoogleSpreadsheetRow,
  type GoogleSpreadsheetWorksheet,
} from 'google-spreadsheet';

import { isoToSheetSerial, parseSheetDate, todayIso } from '@/helpers/delivery-pace';
import { startsLikeFormula, type NewRecordInput } from '@/helpers/new-record';
import type { SheetGrid } from '@/helpers/sheet-grid';
import { RowMismatchError, rowIdentityKey } from '@/helpers/row-identity';
import { normaliseObservation, rowNumberFromA1 } from '@/helpers/sheet-observations';

import { serverEnv } from '@/configs/env.server';
import {
  COLUMN_ALIASES,
  HeaderResolver,
  columnIndexToLetter,
  type HeaderMatch,
} from '@/helpers/sheet-headers';
import {
  detectWriteFormat,
  parseStatus,
  toCellValue,
  toDisplayStatus,
  type StatusWriteFormat,
} from '@/helpers/sheet-status';
import { withRetry } from '@/helpers/utils';
import { withWriteLock } from '@/helpers/write-lock';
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
 *
 * The cache is per instance, and that is fine: it holds no data that a write
 * decision depends on. Cells are always re-fetched with loadCells() before
 * they are checked or written.
 */
const WORKSHEET_CACHE_TTL_MS = 5 * 60_000;
let documentCache: { value: Promise<GoogleSpreadsheet>; expiresAt: number } | null = null;

async function fetchDocument(): Promise<GoogleSpreadsheet> {
  const doc = new GoogleSpreadsheet(serverEnv.googleSheetId, getSpreadSheetAccountAuth());
  await withRetry(() => doc.loadInfo());
  return doc;
}

/**
 * The loaded spreadsheet (tab list included), cached like the worksheet was:
 * the data tab and the history tab are both read from it, so the history
 * costs no extra loadInfo() call.
 */
export function loadDocument(): Promise<GoogleSpreadsheet> {
  const now = Date.now();
  if (documentCache && documentCache.expiresAt > now) return documentCache.value;

  // Cache the promise, not the result, so concurrent cold requests share one
  // loadInfo() call instead of each starting their own.
  const value = fetchDocument();
  documentCache = { value, expiresAt: now + WORKSHEET_CACHE_TTL_MS };
  value.catch(() => invalidateDocumentCache(value));
  return value;
}

export function invalidateDocumentCache(expected?: Promise<GoogleSpreadsheet>): void {
  if (!expected || documentCache?.value === expected) documentCache = null;
}

async function loadWorksheet(): Promise<GoogleSpreadsheetWorksheet> {
  const doc = await loadDocument();
  const worksheet = doc.sheetsByTitle[serverEnv.googleSheetTabName];
  if (!worksheet) {
    throw new Error(
      `Aba "${serverEnv.googleSheetTabName}" não encontrada. ` +
        `Disponíveis: ${Object.keys(doc.sheetsByTitle).join(', ')}`
    );
  }
  return worksheet;
}

async function withWorksheetRecovery<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    invalidateDocumentCache();
    throw error;
  }
}

/**
 * Writes are serialised at two levels, because they solve different problems:
 *
 *   1. writeQueue (in memory, per instance). The cached worksheet keeps a
 *      single cell cache, and saveUpdatedCells() saves every dirty cell in it,
 *      so two interleaved writes in the SAME instance could otherwise save, or
 *      fail on, each other's cells.
 *
 *   2. withWriteLock (Redis, across instances). Vercel runs several instances
 *      at once; the queue above cannot see the others. The lock makes the
 *      whole read → assertRowIdentity → write sequence exclusive among every
 *      writer of this app, so a check can never be invalidated by another
 *      instance between the read and the save.
 *
 * The local queue runs first so an instance never holds the distributed lock
 * while its own writes wait behind each other.
 */
let writeQueue: Promise<unknown> = Promise.resolve();

function serialiseWrite<T>(task: () => Promise<T>): Promise<T> {
  const locked = () => withWriteLock(`sheet:${serverEnv.googleSheetId}`, task);
  const run = writeQueue.then(locked, locked);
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

/** A write target: the STATUS cell plus the identity the client last saw there. */
export interface RowTarget {
  cellRange: string;
  rowKey: string;
}

/** What one write changed, for the history log (see history.repository). */
export interface SheetChange {
  /** Sheet row number, as a person would find it in Google Sheets. */
  row: number;
  rowKey: string;
  cpf: string;
  name: string;
  cib: string;
  before: string;
  after: string;
}

interface RowIdentity {
  cpf: string;
  cib: string;
  name: string;
}

/** The identity cells (CPF, CIB, NOME) of one sheet row, as A1 ranges. */
function identityRanges(headers: HeaderResolver, rowNumber: number) {
  const cell = (aliases: readonly string[]) => {
    const match = headers.find(aliases);
    return match ? `${match.letter}${rowNumber}` : null;
  };
  return {
    cpf: cell(COLUMN_ALIASES.cpf),
    cib: cell(COLUMN_ALIASES.cib),
    name: cell(COLUMN_ALIASES.name),
  };
}

function rowNumberOf(cellRange: string): number {
  const rowNumber = rowNumberFromA1(cellRange);
  if (rowNumber === null) throw new Error(`Referência A1 inválida: "${cellRange}".`);
  return rowNumber;
}

/**
 * The optional DATA ENTREGA cell of a row, or null when the sheet has no
 * such column (the feature then simply stays off).
 */
function deliveryDateRange(headers: HeaderResolver, cellRange: string): string | null {
  const match = headers.find(COLUMN_ALIASES.deliveredAt);
  return match ? `${match.letter}${rowNumberOf(cellRange)}` : null;
}

/**
 * Stamps today's date when a record becomes delivered, clears it when it goes
 * back to pending, and leaves it alone when the status did not change (a
 * re-sent "entregue" must not move the original date). Written as a real date
 * so the column sorts and filters as dates in Google Sheets.
 */
function stampDeliveryDate(
  worksheet: GoogleSpreadsheetWorksheet,
  range: string | null,
  wasDone: boolean,
  hasDone: boolean,
  today: string
): void {
  if (!range || wasDone === hasDone) return;
  const cell = worksheet.getCellByA1(range);
  if (hasDone) {
    cell.value = isoToSheetSerial(today);
    cell.numberFormat = { type: 'DATE', pattern: 'dd/mm/yyyy' };
  } else {
    cell.value = null;
  }
}

/** Every identity range for these targets, to load alongside the cells being written. */
function identityRangesFor(headers: HeaderResolver, targets: readonly RowTarget[]): string[] {
  return targets.flatMap(({ cellRange }) =>
    Object.values(identityRanges(headers, rowNumberOf(cellRange))).filter(
      (range): range is string => range !== null
    )
  );
}

/**
 * Refuses the write when the row at `cellRange` is no longer the record the
 * client saw (rows inserted, deleted or sorted in Google Sheets since its last
 * read). The identity cells must already be loaded (see identityRangesFor), so
 * this costs no extra API call.
 *
 * formattedValue matches what row.get() returned when the key was issued
 * (a CPF typed as a number would otherwise lose its leading zeros here).
 */
function assertRowIdentity(
  worksheet: GoogleSpreadsheetWorksheet,
  headers: HeaderResolver,
  { cellRange, rowKey }: RowTarget
): RowIdentity {
  const ranges = identityRanges(headers, rowNumberOf(cellRange));
  const read = (range: string | null) => {
    if (!range) return '';
    const cell = worksheet.getCellByA1(range);
    return String(cell.formattedValue ?? cell.value ?? '').trim();
  };

  const identity = { cpf: read(ranges.cpf), cib: read(ranges.cib), name: read(ranges.name) };
  if (rowIdentityKey(identity) !== rowKey) throw new RowMismatchError(cellRange);
  return identity;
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

        const cpf = headers.read(row, COLUMN_ALIASES.cpf);
        const name = headers.read(row, COLUMN_ALIASES.name);
        const cib = headers.read(row, COLUMN_ALIASES.cib);

        return {
          cellRange: toCellRange(statusHeader, row),
          rowKey: rowIdentityKey({ cpf, cib, name }),
          hasDone,
          status: toDisplayStatus(hasDone, labels),
          cpf,
          name,
          cib: cib || undefined,
          imovelRural: headers.read(row, COLUMN_ALIASES.imovelRural) || undefined,
          observations: headers.read(row, COLUMN_ALIASES.observations) || undefined,
          deliveredAt: parseSheetDate(headers.read(row, COLUMN_ALIASES.deliveredAt)) ?? undefined,
        } satisfies RawSheetRow;
      })
      // Trailing blank rows are common in shared sheets — drop them.
      .filter((row) => row.cpf !== '' || row.name !== '')
  );
}

export function updateStatus(target: RowTarget, hasDone: boolean): Promise<SheetChange> {
  return serialiseWrite(() => withWorksheetRecovery(() => writeStatus(target, hasDone)));
}

async function writeStatus(target: RowTarget, hasDone: boolean): Promise<SheetChange> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  const { cellRange } = target;

  assertRangeTargetsStatusColumn(cellRange, statusHeader);

  const dateRange = deliveryDateRange(headers, cellRange);

  // One loadCells call for the status cell, the row's identity cells and the
  // optional delivery date.
  await withRetry(() =>
    worksheet.loadCells([
      cellRange,
      ...identityRangesFor(headers, [target]),
      ...(dateRange ? [dateRange] : []),
    ])
  );
  const identity = assertRowIdentity(worksheet, headers, target);

  const cell = worksheet.getCellByA1(cellRange);
  const labels = serverEnv.sheetStatusLabels;
  const wasDone = parseStatus(cell.value);
  const before = toDisplayStatus(wasDone, labels);

  const format = resolveWriteFormat(cell.value);
  cell.value = toCellValue(hasDone, format, labels);
  stampDeliveryDate(worksheet, dateRange, wasDone, hasDone, todayIso());

  await withRetry(() => worksheet.saveUpdatedCells());

  return {
    row: rowNumberOf(cellRange),
    rowKey: target.rowKey,
    ...identity,
    before,
    after: toDisplayStatus(hasDone, labels),
  };
}

/**
 * Bulk write in a single saveUpdatedCells() call — one API round trip instead
 * of N, which matters against the 60 requests/minute quota.
 */
export function updateAllStatus(targets: RowTarget[], hasDone: boolean): Promise<SheetChange[]> {
  if (targets.length === 0) return Promise.resolve([]);
  return serialiseWrite(() => withWorksheetRecovery(() => writeAllStatus(targets, hasDone)));
}

/**
 * All-or-nothing: if any target row changed identity, nothing is written, so
 * a bulk "Marcar entregue" never half-applies to a shifted sheet.
 */
async function writeAllStatus(targets: RowTarget[], hasDone: boolean): Promise<SheetChange[]> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  const cellRanges = targets.map((target) => target.cellRange);
  cellRanges.forEach((range) => assertRangeTargetsStatusColumn(range, statusHeader));

  const dateRanges = cellRanges.map((range) => deliveryDateRange(headers, range));

  await withRetry(() =>
    worksheet.loadCells([
      ...cellRanges,
      ...identityRangesFor(headers, targets),
      ...dateRanges.filter((range): range is string => range !== null),
    ])
  );
  // Check every row before touching any cell: all-or-nothing.
  const identities = targets.map((target) => assertRowIdentity(worksheet, headers, target));

  const labels = serverEnv.sheetStatusLabels;
  const after = toDisplayStatus(hasDone, labels);
  const today = todayIso();
  const changes = targets.map((target, index): SheetChange => {
    const cell = worksheet.getCellByA1(target.cellRange);
    const wasDone = parseStatus(cell.value);
    const before = toDisplayStatus(wasDone, labels);
    cell.value = toCellValue(hasDone, resolveWriteFormat(cell.value), labels);
    stampDeliveryDate(worksheet, dateRanges[index] ?? null, wasDone, hasDone, today);
    return {
      row: rowNumberOf(target.cellRange),
      rowKey: target.rowKey,
      ...(identities[index] as RowIdentity),
      before,
      after,
    };
  });

  await withRetry(() => worksheet.saveUpdatedCells());
  return changes;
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
  target: RowTarget,
  observations: string
): Promise<{ cellRange: string; observations: string; change: SheetChange }> {
  return serialiseWrite(() => withWorksheetRecovery(() => writeObservations(target, observations)));
}

async function writeObservations(
  target: RowTarget,
  observations: string
): Promise<{ cellRange: string; observations: string; change: SheetChange }> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  const statusCellRange = target.cellRange;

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

  await withRetry(() =>
    worksheet.loadCells([targetRange, ...identityRangesFor(headers, [target])])
  );
  const identity = assertRowIdentity(worksheet, headers, target);

  const cell = worksheet.getCellByA1(targetRange);
  const before = String(cell.formattedValue ?? cell.value ?? '').trim();

  // null clears the cell; '' would leave an empty-string value behind that
  // reads back as a non-empty cell in some Sheets clients.
  cell.value = value.length === 0 ? null : value;

  await withRetry(() => worksheet.saveUpdatedCells());

  return {
    cellRange: targetRange,
    observations: value,
    change: { row: rowNumber, rowKey: target.rowKey, ...identity, before, after: value },
  };
}

/** Sheet row number of the first record with this identity, or null. */
function findRowWithKey(
  rows: readonly GoogleSpreadsheetRow[],
  headers: HeaderResolver,
  rowKey: string,
  exceptRow?: number
): number | null {
  for (const row of rows) {
    if (row.rowNumber === exceptRow) continue;
    const identity = {
      cpf: headers.read(row, COLUMN_ALIASES.cpf),
      cib: headers.read(row, COLUMN_ALIASES.cib),
      name: headers.read(row, COLUMN_ALIASES.name),
    };
    if (!identity.cpf && !identity.name) continue;
    if (rowIdentityKey(identity) === rowKey) return row.rowNumber;
  }
  return null;
}

/** A record with the same CPF/CNPJ and CIB already exists (sheet row `row`). */
export class DuplicateRecordError extends Error {
  constructor(readonly row: number) {
    super(`Registro já existe na linha ${row}.`);
    this.name = 'DuplicateRecordError';
  }
}

/** What happened to each record of an import, by its position in the input. */
export interface AppendResult {
  added: { index: number; record: RawSheetRow; change: SheetChange }[];
  /** Already in the sheet (`row`), or repeated earlier in the same batch. */
  skipped: { index: number; row: number | null }[];
}

/**
 * Adds a record in the first row after the last one in use.
 *
 * Runs under the same write lock as every other write, so two people adding
 * at once cannot pick the same row. The target row is still checked empty
 * right before writing, in case someone typed into it in Google Sheets.
 */
export async function appendRecord(
  input: NewRecordInput
): Promise<{ record: RawSheetRow; change: SheetChange }> {
  const { added, skipped } = await appendRecords([input]);
  const [first] = added;
  if (!first) throw new DuplicateRecordError(skipped[0]?.row ?? 0);
  return { record: first.record, change: first.change };
}

/**
 * Adds several records in consecutive rows after the last one in use, in one
 * save. Records already in the sheet (same CPF/CNPJ + CIB), or repeated in
 * the batch, are skipped and reported; the others are written.
 */
export function appendRecords(inputs: readonly NewRecordInput[]): Promise<AppendResult> {
  if (inputs.length === 0) return Promise.resolve({ added: [], skipped: [] });
  return serialiseWrite(() => withWorksheetRecovery(() => writeNewRecords(inputs)));
}

async function writeNewRecords(inputs: readonly NewRecordInput[]): Promise<AppendResult> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  const cpfHeader = headers.require('CPF', COLUMN_ALIASES.cpf);
  const nameHeader = headers.require('NOME', COLUMN_ALIASES.name);
  const cibHeader = headers.find(COLUMN_ALIASES.cib);
  const imovelHeader = headers.find(COLUMN_ALIASES.imovelRural);
  const observationsHeader = headers.find(COLUMN_ALIASES.observations);
  const dateHeader = headers.find(COLUMN_ALIASES.deliveredAt);

  const rows = await withRetry(() => worksheet.getRows());
  const existing = new Map<string, number>();
  for (const row of rows) {
    const identity = {
      cpf: headers.read(row, COLUMN_ALIASES.cpf),
      cib: headers.read(row, COLUMN_ALIASES.cib),
      name: headers.read(row, COLUMN_ALIASES.name),
    };
    if (!identity.cpf && !identity.name) continue;
    const key = rowIdentityKey(identity);
    if (!existing.has(key)) existing.set(key, row.rowNumber);
  }

  const skipped: AppendResult['skipped'] = [];
  const accepted: { index: number; input: NewRecordInput; rowKey: string }[] = [];
  const inBatch = new Set<string>();
  inputs.forEach((input, index) => {
    const rowKey = rowIdentityKey(input);
    if (existing.has(rowKey)) skipped.push({ index, row: existing.get(rowKey) ?? null });
    else if (inBatch.has(rowKey)) skipped.push({ index, row: null });
    else {
      inBatch.add(rowKey);
      accepted.push({ index, input, rowKey });
    }
  });
  if (accepted.length === 0) return { added: [], skipped };

  // getRows() stops at the last row with any value, blank rows in between
  // included, so the rows after it are free.
  const first = (rows.at(-1)?.rowNumber ?? 1) + 1;
  const last = first + accepted.length - 1;
  if (last > worksheet.rowCount) {
    await withRetry(() =>
      worksheet.resize({ rowCount: last + 100, columnCount: worksheet.columnCount })
    );
  }

  const lastLetter = columnIndexToLetter(Math.max(worksheet.headerValues.length, 1) - 1);
  const previousStatus = first > 2 ? `${statusHeader.letter}${first - 1}` : null;
  await withRetry(() =>
    worksheet.loadCells([
      `A${first}:${lastLetter}${last}`,
      ...(previousStatus ? [previousStatus] : []),
    ])
  );

  const columnCount = Math.max(worksheet.headerValues.length, 1);
  for (let rowNumber = first; rowNumber <= last; rowNumber += 1) {
    for (let column = 0; column < columnCount; column += 1) {
      const value = worksheet.getCellByA1(`${columnIndexToLetter(column)}${rowNumber}`).value;
      if (value !== null && value !== undefined && value !== '' && value !== false) {
        throw new RowMismatchError(`${statusHeader.letter}${rowNumber}`);
      }
    }
  }

  const labels = serverEnv.sheetStatusLabels;
  // A fresh row gives no hint, so follow the row above (checkbox or text).
  const formatHint =
    worksheet.getCellByA1(`${statusHeader.letter}${first}`).value ??
    (previousStatus ? worksheet.getCellByA1(previousStatus).value : null);
  const format = resolveWriteFormat(formatHint);
  const today = todayIso();

  const added = accepted.map(({ index, input, rowKey }, offset): AppendResult['added'][number] => {
    const target = first + offset;
    const writeText = (header: HeaderMatch | null, text: string) => {
      if (!header || !text) return;
      // Last line of defence; the routes already refuse these.
      if (startsLikeFormula(text)) throw new Error('Texto começando com "=" não é aceito.');
      worksheet.getCellByA1(`${header.letter}${target}`).value = text;
    };
    writeText(cpfHeader, input.cpf);
    writeText(nameHeader, input.name);
    writeText(cibHeader, input.cib);
    writeText(imovelHeader, input.imovelRural);
    writeText(observationsHeader, input.observations);

    const statusRange = `${statusHeader.letter}${target}`;
    worksheet.getCellByA1(statusRange).value = toCellValue(input.hasDone, format, labels);
    stampDeliveryDate(
      worksheet,
      dateHeader ? `${dateHeader.letter}${target}` : null,
      false,
      input.hasDone,
      today
    );

    const status = toDisplayStatus(input.hasDone, labels);
    return {
      index,
      record: {
        cellRange: statusRange,
        rowKey,
        hasDone: input.hasDone,
        status,
        cpf: input.cpf,
        name: input.name,
        cib: input.cib || undefined,
        imovelRural: input.imovelRural || undefined,
        observations: input.observations || undefined,
        deliveredAt: input.hasDone && dateHeader ? today : undefined,
      },
      change: {
        row: target,
        rowKey,
        cpf: input.cpf,
        name: input.name,
        cib: input.cib,
        before: '',
        after: status,
      },
    };
  });

  await withRetry(() => worksheet.saveUpdatedCells());
  return { added, skipped };
}

/**
 * Deletes the record's row; the rows below move up, as in Google Sheets.
 *
 * Same identity check as every write: if the row no longer holds the record
 * the client saw, nothing is deleted (RowMismatchError). Other open screens
 * notice the shift through that same check and reload before their next write.
 */
export function deleteRecord(target: RowTarget): Promise<SheetChange> {
  return serialiseWrite(() => withWorksheetRecovery(() => removeRecordRow(target)));
}

async function removeRecordRow(target: RowTarget): Promise<SheetChange> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  assertRangeTargetsStatusColumn(target.cellRange, statusHeader);
  const rowNumber = rowNumberOf(target.cellRange);

  await withRetry(() =>
    worksheet.loadCells([target.cellRange, ...identityRangesFor(headers, [target])])
  );
  const identity = assertRowIdentity(worksheet, headers, target);
  const status = toDisplayStatus(
    parseStatus(worksheet.getCellByA1(target.cellRange).value),
    serverEnv.sheetStatusLabels
  );

  // offset counts from the first row under the header (row 2).
  const [row] = await withRetry(() => worksheet.getRows({ offset: rowNumber - 2, limit: 1 }));
  if (!row || row.rowNumber !== rowNumber) throw new RowMismatchError(target.cellRange);

  // Deliberately NOT retried: if a timed-out delete had in fact gone through,
  // a retry would delete the row that moved up into its place.
  await row.delete();

  return { row: rowNumber, rowKey: target.rowKey, ...identity, before: status, after: '' };
}

/** The identifying fields a person can correct from the edit form. */
export interface RecordFields {
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
}

const FIELD_LABELS: Record<keyof RecordFields, string> = {
  cpf: 'CPF/CNPJ',
  name: 'Nome',
  cib: 'CIB',
  imovelRural: 'Imóvel',
};

/**
 * Corrects a record's CPF/CNPJ, name, CIB or property.
 *
 * Same identity check as every write. Changing CPF or CIB changes the
 * record's identity, so the new identity must not belong to another row
 * (DuplicateRecordError). Returns the new rowKey, and `change: null` when
 * nothing differed (nothing is saved then).
 */
export function updateRecord(
  target: RowTarget,
  fields: RecordFields
): Promise<{ rowKey: string; change: SheetChange | null }> {
  return serialiseWrite(() => withWorksheetRecovery(() => writeRecordFields(target, fields)));
}

async function writeRecordFields(
  target: RowTarget,
  fields: RecordFields
): Promise<{ rowKey: string; change: SheetChange | null }> {
  const { worksheet, headers, statusHeader } = await loadSheetWithHeaders();
  assertRangeTargetsStatusColumn(target.cellRange, statusHeader);
  const rowNumber = rowNumberOf(target.cellRange);

  const columns: Record<keyof RecordFields, HeaderMatch | null> = {
    cpf: headers.require('CPF', COLUMN_ALIASES.cpf),
    name: headers.require('NOME', COLUMN_ALIASES.name),
    cib: headers.find(COLUMN_ALIASES.cib),
    imovelRural: headers.find(COLUMN_ALIASES.imovelRural),
  };

  const rowKey = rowIdentityKey(fields);
  if (rowKey !== target.rowKey) {
    const rows = await withRetry(() => worksheet.getRows());
    const duplicateRow = findRowWithKey(rows, headers, rowKey, rowNumber);
    if (duplicateRow !== null) throw new DuplicateRecordError(duplicateRow);
  }

  const ranges = Object.values(columns).flatMap((column) =>
    column ? [`${column.letter}${rowNumber}`] : []
  );
  await withRetry(() =>
    worksheet.loadCells([...new Set([...ranges, ...identityRangesFor(headers, [target])])])
  );
  assertRowIdentity(worksheet, headers, target);

  const before: string[] = [];
  const after: string[] = [];
  for (const key of Object.keys(columns) as (keyof RecordFields)[]) {
    const column = columns[key];
    if (!column) continue;
    const cell = worksheet.getCellByA1(`${column.letter}${rowNumber}`);
    const current = String(cell.formattedValue ?? cell.value ?? '').trim();
    const next = fields[key];
    if (current === next) continue;
    if (startsLikeFormula(next)) throw new Error('Texto começando com "=" não é aceito.');
    cell.value = next === '' ? null : next;
    before.push(`${FIELD_LABELS[key]}: ${current || '—'}`);
    after.push(`${FIELD_LABELS[key]}: ${next || '—'}`);
  }

  if (before.length === 0) return { rowKey: target.rowKey, change: null };
  await withRetry(() => worksheet.saveUpdatedCells());

  return {
    rowKey,
    change: {
      row: rowNumber,
      rowKey,
      cpf: fields.cpf,
      name: fields.name,
      cib: fields.cib,
      before: before.join(' · '),
      after: after.join(' · '),
    },
  };
}

/** Every column of every row in use, as displayed (see helpers/sheet-grid). */
export function readGrid(): Promise<SheetGrid> {
  return withWorksheetRecovery(async () => {
    const { worksheet } = await loadSheetWithHeaders();
    const headers = worksheet.headerValues.map((header) => header ?? '');
    const rows = await withRetry(() => worksheet.getRows());
    return {
      headers,
      rows: rows
        .map((row) => ({
          row: row.rowNumber,
          values: headers.map((header) => {
            const value = header ? row.get(header) : undefined;
            return value === null || value === undefined ? '' : String(value);
          }),
        }))
        .filter(({ values }) => values.some((value) => value.trim() !== '')),
    };
  });
}
