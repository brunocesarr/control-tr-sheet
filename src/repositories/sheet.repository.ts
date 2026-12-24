import type { NewRecordInput } from '@/helpers/new-record';
import type { HistoryEntry } from '@/interfaces/history';
import type { RawSheetRow } from '@/interfaces/tr-sheet';

/** Where a write lands, plus the identity the client last saw there. */
export interface RowRef {
  cellRange: string;
  rowKey: string;
}
import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

export interface BulkStatusResult {
  updated: number;
  skipped: number;
  /** Rows actually written (selection updates only), for "Desfazer". */
  changed?: RowRef[];
}

/**
 * The API returns rows without derived fields; sheet.service.ts adds
 * `isCpfValid`. Previously this file declared its own local
 * `Omit<SheetRowData, 'isCpfValid'>`, which duplicated the definition —
 * RawSheetRow is now shared with google.repository.ts.
 */
export async function readManagerSheet(): Promise<RawSheetRow[]> {
  const { data } = await apiManagerSheet.get<RawSheetRow[]>('/api/v1/sheet');
  // An empty sheet is a valid state, not an error.
  return Array.isArray(data) ? data : [];
}

export async function updateTRStatus(
  { cellRange, rowKey }: RowRef,
  hasDone: boolean
): Promise<void> {
  await apiManagerSheet.patch('/api/v1/sheet', { cellRange, rowKey, hasDone });
}

export async function updateAllTRStatus(hasDone: boolean): Promise<BulkStatusResult> {
  const { data } = await apiManagerSheet.post<BulkStatusResult>('/api/v1/sheet/update-all-status', {
    hasDone,
  });
  return data;
}

/** Same endpoint, scoped to explicit rows. */
export async function updateSelectedTRStatus(
  rows: RowRef[],
  hasDone: boolean
): Promise<BulkStatusResult> {
  const { data } = await apiManagerSheet.post<BulkStatusResult>('/api/v1/sheet/update-all-status', {
    hasDone,
    targets: rows.map(({ cellRange, rowKey }) => ({ cellRange, rowKey })),
  });
  return data;
}

export interface ObservationUpdateResult {
  statusCellRange: string;
  observationsCellRange: string;
  /** Post-normalisation value actually stored in the sheet. */
  observations: string;
}

/** `cellRange` is the row's STATUS reference, as carried by SheetRowData. */
export async function updateTRObservations(
  { cellRange, rowKey }: RowRef,
  observations: string
): Promise<ObservationUpdateResult> {
  const { data } = await apiManagerSheet.patch<ObservationUpdateResult>(
    '/api/v1/sheet/observations',
    { cellRange, rowKey, observations }
  );
  return data;
}

/** Newest first; `rowKey` narrows to one record. */
export async function readHistory(params: { limit?: number; rowKey?: string } = {}) {
  const { data } = await apiManagerSheet.get<HistoryEntry[]>('/api/v1/history', { params });
  return Array.isArray(data) ? data : [];
}

/** Adds a record; resolves with it as stored (formatted, with its cell reference). */
export async function createRecord(input: NewRecordInput): Promise<RawSheetRow> {
  const { data } = await apiManagerSheet.post<RawSheetRow>('/api/v1/sheet', input);
  return data;
}

export async function deleteRecordRow({ cellRange, rowKey }: RowRef): Promise<void> {
  await apiManagerSheet.delete('/api/v1/sheet', { data: { cellRange, rowKey } });
}
