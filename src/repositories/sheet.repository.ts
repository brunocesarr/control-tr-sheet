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
export async function readHistory(
  params: { limit?: number; rowKey?: string; from?: string; to?: string } = {}
) {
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

export interface RecordFieldsInput {
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
}

/** Resolves with the record's identity after the change (it moves with CPF/CIB). */
export async function updateRecordFields(
  { cellRange, rowKey }: RowRef,
  fields: RecordFieldsInput
): Promise<{ cellRange: string; rowKey: string; changed: boolean }> {
  const { data } = await apiManagerSheet.patch<{
    cellRange: string;
    rowKey: string;
    changed: boolean;
  }>('/api/v1/sheet/record', { cellRange, rowKey, ...fields });
  return data;
}

export interface ImportResult {
  added: number;
  /** By position in the records sent. */
  skipped: { index: number; reason: string }[];
}

export async function importRecords(records: NewRecordInput[]): Promise<ImportResult> {
  const { data } = await apiManagerSheet.post<ImportResult>('/api/v1/sheet/import', { records });
  return data;
}

export type ArchiveKind = 'seasons' | 'backups';

export interface ArchiveSummary {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  total: number;
  done: number;
  pending: number;
  rows: number;
  resetDone?: boolean;
}

export interface ArchiveRecord {
  row: number;
  rowKey: string;
  hasDone: boolean;
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
  observations: string;
  /** The same record in the sheet now. */
  now: 'done' | 'pending' | 'missing';
}

export async function listArchive(kind: ArchiveKind): Promise<ArchiveSummary[]> {
  const { data } = await apiManagerSheet.get<ArchiveSummary[]>(`/api/v1/archive/${kind}`);
  return data;
}

export async function readArchive(
  kind: ArchiveKind,
  id: string
): Promise<{ summary: ArchiveSummary; records: ArchiveRecord[] }> {
  const { data } = await apiManagerSheet.get<{
    summary: ArchiveSummary;
    records: ArchiveRecord[];
  }>(`/api/v1/archive/${kind}/${encodeURIComponent(id)}`);
  return data;
}

export async function createBackup(): Promise<ArchiveSummary> {
  const { data } = await apiManagerSheet.post<ArchiveSummary>('/api/v1/archive/backups', {});
  return data;
}

export async function closeSeason(label: string): Promise<ArchiveSummary & { reset: number }> {
  const { data } = await apiManagerSheet.post<ArchiveSummary & { reset: number }>(
    '/api/v1/archive/seasons',
    { label }
  );
  return data;
}

export async function restoreFromArchive(
  kind: ArchiveKind,
  id: string,
  rowKeys: string[]
): Promise<{ added: number; skipped: number }> {
  const { data } = await apiManagerSheet.post<{ added: number; skipped: number }>(
    `/api/v1/archive/${kind}/${encodeURIComponent(id)}`,
    { rowKeys }
  );
  return data;
}

/** The download URL (same-origin GET with the session cookie). */
export function archiveCsvUrl(kind: ArchiveKind, id: string): string {
  return `/api/v1/archive/${kind}/${encodeURIComponent(id)}?format=csv`;
}
