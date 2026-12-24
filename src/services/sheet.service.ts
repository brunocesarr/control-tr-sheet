import { checkCib } from '@/helpers/cib';
import type { NewRecordInput } from '@/helpers/new-record';
import { detectDocumentType, validateDocument } from '@/helpers/validators';
import type { RawSheetRow, SheetRowData } from '@/interfaces/tr-sheet';
import {
  createRecord,
  deleteRecordRow,
  type RecordFieldsInput,
  updateRecordFields,
  ObservationUpdateResult,
  readManagerSheet,
  type RowRef,
  updateAllTRStatus,
  updateSelectedTRStatus,
  updateTRObservations,
  updateTRStatus,
} from '@/repositories/sheet.repository';

/**
 * The single boundary where RawSheetRow becomes SheetRowData.
 *
 * Keeping the document and CIB checks here rather than in either repository
 * means each check-digit rule is defined once, and both the server and client
 * layers stay ignorant of them.
 */
function enrich(row: RawSheetRow): SheetRowData {
  return {
    ...row,
    documentType: detectDocumentType(row.cpf),
    isDocumentValid: validateDocument(row.cpf),
    cibStatus: checkCib(row.cib),
  };
}

/**
 * Sorting was removed from this layer: SheetContext owns it so the user can
 * reorder columns. Sorting here too would be wasted work on every fetch.
 */
export async function getManagerTable(): Promise<SheetRowData[]> {
  const rows = await readManagerSheet();
  return rows.map(enrich);
}

export async function setRowStatus(row: SheetRowData, hasDone: boolean): Promise<void> {
  await updateTRStatus(row, hasDone);
}

export async function setAllRowsStatus(hasDone: boolean) {
  return updateAllTRStatus(hasDone);
}

/** Scoped bulk update — used by the selection bar and the producer page. */
export async function setSelectedRowsStatus(rows: RowRef[], hasDone: boolean) {
  return updateSelectedTRStatus(rows, hasDone);
}

/** Named for symmetry with setRowStatus / setAllRowsStatus. */
export async function setRowObservations(
  row: RowRef,
  observations: string
): Promise<ObservationUpdateResult> {
  return updateTRObservations(row, observations);
}

export async function addRecord(input: NewRecordInput): Promise<SheetRowData> {
  return enrich(await createRecord(input));
}

export async function removeRecord(row: RowRef): Promise<void> {
  await deleteRecordRow(row);
}

export async function editRecordFields(row: RowRef, fields: RecordFieldsInput) {
  return updateRecordFields(row, fields);
}
