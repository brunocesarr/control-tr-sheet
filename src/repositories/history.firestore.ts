import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import {
  decodeValue,
  getDocument,
  queryDocuments,
  setDocuments,
  type FirestoreDocument,
  type FirestoreFields,
} from '@/helpers/firestore';
import type { HistoryAction, HistoryEntry } from '@/interfaces/history';

/**
 * The change log in Firestore: one document per change in `history`.
 *
 * Fields mirror HistoryEntry, plus `at` as a real timestamp (for ordering)
 * next to `atLocal`, the Brasília wall-clock text the UI shows.
 */
export const HISTORY_COLLECTION = 'history';
/** Marker written once the spreadsheet tab has been copied over. */
const META_COLLECTION = 'meta';
const IMPORT_MARKER = 'history-import';

/** 'YYYY-MM-DD HH:mm:ss' in Brasília (UTC-3, no DST since 2019) → Date. */
export function brasiliaTextToDate(text: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(text.trim());
  if (!match) return null;
  const time = match[2]!.length === 5 ? `${match[2]}:00` : match[2];
  const parsed = new Date(`${match[1]}T${time}-03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function toFields(entry: HistoryEntry): FirestoreFields {
  return {
    at: brasiliaTextToDate(entry.at) ?? new Date(0),
    atLocal: entry.at,
    user: entry.user,
    email: entry.email,
    action: entry.action,
    row: entry.row,
    cpf: entry.cpf,
    name: entry.name,
    cib: entry.cib,
    before: entry.before,
    after: entry.after,
    rowKey: entry.rowKey,
  };
}

export function fromDocument(document: FirestoreDocument): HistoryEntry {
  const fields = document.fields ?? {};
  const text = (key: string) => {
    const value = decodeValue(fields[key]);
    return value === null ? '' : String(value);
  };
  const row = decodeValue(fields.row);
  return {
    at: text('atLocal'),
    user: text('user'),
    email: text('email'),
    action: text('action') as HistoryAction,
    row: typeof row === 'number' && Number.isInteger(row) && row > 0 ? row : null,
    cpf: text('cpf'),
    name: text('name'),
    cib: text('cib'),
    before: text('before'),
    after: text('after'),
    rowKey: text('rowKey'),
  };
}

/**
 * Query for a page of history. `from`/`to` are Brasília dates
 * ('YYYY-MM-DD'), both included.
 */
export interface HistoryQuery {
  limit: number;
  rowKey?: string;
  from?: string;
  to?: string;
}

/** Midnight in Brasília of `day` (+ `addDays`), or undefined. */
export function dayStart(day: string | undefined, addDays = 0): Date | undefined {
  if (!day) return undefined;
  const start = brasiliaTextToDate(`${day} 00:00:00`);
  return start ? new Date(start.getTime() + addDays * 86_400_000) : undefined;
}

/** Sortable and unique: time first, so ids also order by creation. */
function newId(entry: HistoryEntry): string {
  const at = brasiliaTextToDate(entry.at)?.getTime() ?? Date.now();
  return `${at.toString(36).padStart(9, '0')}-${randomUUID().slice(0, 8)}`;
}

/**
 * Deterministic id for an imported spreadsheet row: importing twice (two
 * instances racing, or a retry) rewrites the same documents instead of
 * duplicating them.
 */
export function importId(entry: HistoryEntry, index: number): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([index, entry]))
    .digest('hex')
    .slice(0, 20);
  return `sheet-${digest}`;
}

export async function appendHistoryToFirestore(entries: readonly HistoryEntry[]): Promise<void> {
  await setDocuments(
    HISTORY_COLLECTION,
    entries.map((entry) => ({ id: newId(entry), fields: toFields(entry) }))
  );
}

/** Newest first. `rowKey` narrows to one record. */
export async function readHistoryFromFirestore({
  limit,
  rowKey,
  from,
  to,
}: HistoryQuery): Promise<HistoryEntry[]> {
  if (rowKey) {
    // Equality alone needs no composite index; one record's log is short,
    // so sorting it here is cheap.
    const documents = await queryDocuments(HISTORY_COLLECTION, { where: { rowKey }, limit: 1000 });
    return documents
      .map(fromDocument)
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, limit);
  }
  const documents = await queryDocuments(HISTORY_COLLECTION, {
    orderBy: { field: 'at', direction: 'DESCENDING' },
    range: { field: 'at', from: dayStart(from), to: dayStart(to, 1) },
    limit,
  });
  return documents.map(fromDocument);
}

let importChecked: Promise<void> | null = null;

/**
 * Copies the spreadsheet's "Histórico" tab into Firestore, once per project.
 *
 * Runs before the first read on each server instance; after the marker
 * exists it costs one document read per instance. `readSheet` is injected so
 * this module does not depend on the spreadsheet code.
 */
export function ensureSheetHistoryImported(
  readSheet: () => Promise<HistoryEntry[]>
): Promise<void> {
  importChecked ??= (async () => {
    if (await getDocument(META_COLLECTION, IMPORT_MARKER)) return;

    // Oldest first, so the deterministic ids are stable across runs.
    const entries = (await readSheet()).reverse();
    await setDocuments(
      HISTORY_COLLECTION,
      entries.map((entry, index) => ({ id: importId(entry, index), fields: toFields(entry) }))
    );
    await setDocuments(META_COLLECTION, [
      { id: IMPORT_MARKER, fields: { importedAt: new Date(), count: entries.length } },
    ]);
    console.info('[history] imported spreadsheet history into Firestore', {
      count: entries.length,
    });
  })().catch((error: unknown) => {
    importChecked = null; // try again on the next read
    throw error;
  });
  return importChecked;
}
