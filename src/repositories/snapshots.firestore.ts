import 'server-only';

import {
  decodeValue,
  deleteDocuments,
  getDocument,
  queryDocuments,
  setDocuments,
  type FirestoreDocument,
  type FirestoreFields,
} from '@/helpers/firestore';
import type { SheetGrid } from '@/helpers/sheet-grid';

/**
 * Whole-sheet snapshots in Firestore (season closes and daily backups).
 *
 * Layout: `{collection}/{id}` holds the summary; the rows live in
 * `{collection}/{id}/chunks/{n}` as JSON text, ROWS_PER_CHUNK each, so a
 * document never nears Firestore's 1 MiB limit however big the sheet grows.
 * Chunks are written first and the summary last: a snapshot whose summary
 * exists is complete.
 */
const ROWS_PER_CHUNK = 500;

export type SnapshotKind = 'seasons' | 'backups';

export interface SnapshotSummary {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  total: number;
  done: number;
  pending: number;
  rows: number;
  /** Seasons only: whether the statuses were reset after the snapshot. */
  resetDone?: boolean;
}

function toSummary(document: FirestoreDocument): SnapshotSummary {
  const fields = document.fields ?? {};
  const value = (key: string) => decodeValue(fields[key]);
  const number = (key: string) => {
    const raw = value(key);
    return typeof raw === 'number' ? raw : 0;
  };
  const reset = value('resetDone');
  return {
    id: decodeURIComponent(document.name.split('/').pop() ?? ''),
    label: String(value('label') ?? ''),
    createdAt: String(value('createdAt') ?? ''),
    createdBy: String(value('createdBy') ?? ''),
    total: number('total'),
    done: number('done'),
    pending: number('pending'),
    rows: number('rows'),
    ...(typeof reset === 'boolean' ? { resetDone: reset } : {}),
  };
}

export async function saveSnapshot(
  kind: SnapshotKind,
  id: string,
  grid: SheetGrid,
  summary: Omit<SnapshotSummary, 'id' | 'rows' | 'createdAt'> & { createdAt: Date }
): Promise<void> {
  const chunks: { id: string; fields: FirestoreFields }[] = [];
  for (let start = 0; start < grid.rows.length || start === 0; start += ROWS_PER_CHUNK) {
    chunks.push({
      id: String(chunks.length),
      fields: { data: JSON.stringify(grid.rows.slice(start, start + ROWS_PER_CHUNK)) },
    });
    if (grid.rows.length === 0) break;
  }
  await setDocuments(`${kind}/${encodeURIComponent(id)}/chunks`, chunks);

  const { resetDone, ...rest } = summary;
  await setDocuments(kind, [
    {
      id,
      fields: {
        ...rest,
        headers: JSON.stringify(grid.headers),
        rows: grid.rows.length,
        chunks: chunks.length,
        ...(resetDone === undefined ? {} : { resetDone }),
      },
    },
  ]);
}

export async function getSnapshotSummary(
  kind: SnapshotKind,
  id: string
): Promise<SnapshotSummary | null> {
  const document = await getDocument(kind, id);
  return document ? toSummary(document) : null;
}

/** Newest first. */
export async function listSnapshots(kind: SnapshotKind, limit = 100): Promise<SnapshotSummary[]> {
  const documents = await queryDocuments(kind, {
    orderBy: { field: 'createdAt', direction: 'DESCENDING' },
    limit,
  });
  return documents.map(toSummary);
}

export async function readSnapshot(
  kind: SnapshotKind,
  id: string
): Promise<{ summary: SnapshotSummary; grid: SheetGrid } | null> {
  const document = await getDocument(kind, id);
  if (!document) return null;
  const fields = document.fields ?? {};
  const chunkCount = Number(decodeValue(fields.chunks) ?? 0);
  const headers = JSON.parse(String(decodeValue(fields.headers) ?? '[]')) as string[];

  const chunks = await Promise.all(
    Array.from({ length: chunkCount }, (_, index) =>
      getDocument(`${kind}/${encodeURIComponent(id)}/chunks`, String(index))
    )
  );
  const rows = chunks.flatMap(
    (chunk) => JSON.parse(String(decodeValue(chunk?.fields?.data) ?? '[]')) as SheetGrid['rows']
  );
  return { summary: toSummary(document), grid: { headers, rows } };
}

/** Marks a season's statuses as reset (the summary is rewritten as a whole). */
export async function markSeasonReset(id: string): Promise<void> {
  const document = await getDocument('seasons', id);
  if (!document?.fields) return;
  const fields: FirestoreFields = {};
  for (const [key, value] of Object.entries(document.fields)) {
    const decoded = decodeValue(value);
    fields[key] = key === 'createdAt' && typeof decoded === 'string' ? new Date(decoded) : decoded;
  }
  fields.resetDone = true;
  await setDocuments('seasons', [{ id, fields }]);
}

export async function deleteSnapshot(kind: SnapshotKind, id: string): Promise<void> {
  const summary = await getDocument(kind, id);
  const chunkCount = Number(decodeValue(summary?.fields?.chunks) ?? 0);
  // Summary first: a snapshot without its summary is treated as absent.
  await deleteDocuments(kind, [id]);
  await deleteDocuments(
    `${kind}/${encodeURIComponent(id)}/chunks`,
    Array.from({ length: chunkCount }, (_, index) => String(index))
  );
}
