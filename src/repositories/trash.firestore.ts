import 'server-only';

import { randomUUID } from 'node:crypto';

import { serverEnv } from '@/configs/env.server';
import {
  decodeValue,
  deleteDocuments,
  documentId,
  getDocument,
  queryDocuments,
  setDocuments,
  type FirestoreDocument,
} from '@/helpers/firestore';
import type { RawSheetRow } from '@/interfaces/tr-sheet';

/**
 * Deleted records, kept whole for TRASH_RETENTION_DAYS (collection `trash`).
 *
 * The history keeps who deleted what, but not the imóvel or the
 * observações; this keeps the full row so it can be put back
 * (POST /api/v1/trash). Older entries are pruned when the list is read.
 *
 * A record that comes back by another way ("Desfazer", "Novo registro")
 * leaves the trash too (removeTrashByRowKey), so the list never offers to
 * restore something already in the sheet.
 */
export const TRASH_COLLECTION = 'trash';
export const TRASH_RETENTION_DAYS = 30;

const LIST_LIMIT = 200;
const PRUNE_BATCH = 200;
/** One record deleted and restored over and over still fits. */
const SAME_RECORD_LIMIT = 50;
const DAY_MS = 86_400_000;

export const TRASH_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface TrashItem {
  id: string;
  /** RFC 3339. */
  deletedAt: string;
  deletedBy: string;
  /** Sheet row it was deleted from; rows below have moved up since. */
  row: number | null;
  rowKey: string;
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
  observations: string;
  hasDone: boolean;
  deliveredAt: string;
}

export function trashAvailable(): boolean {
  return Boolean(serverEnv.firebaseAdmin);
}

/** Sortable and unique: time first. */
function newId(): string {
  return `${Date.now().toString(36).padStart(9, '0')}-${randomUUID().slice(0, 8)}`;
}

function toItem(document: FirestoreDocument): TrashItem {
  const fields = document.fields ?? {};
  const text = (key: string) => {
    const value = decodeValue(fields[key]);
    return value === null ? '' : String(value);
  };
  const row = decodeValue(fields.row);
  return {
    id: documentId(document),
    deletedAt: text('deletedAt'),
    deletedBy: text('deletedBy'),
    row: typeof row === 'number' && Number.isInteger(row) && row > 0 ? row : null,
    rowKey: text('rowKey'),
    cpf: text('cpf'),
    name: text('name'),
    cib: text('cib'),
    imovelRural: text('imovelRural'),
    observations: text('observations'),
    hasDone: decodeValue(fields.hasDone) === true,
    deliveredAt: text('deliveredAt'),
  };
}

export async function moveToTrash(
  row: RawSheetRow,
  meta: { deletedBy: string; deletedByEmail: string; rowNumber: number | null }
): Promise<string> {
  const id = newId();
  await setDocuments(TRASH_COLLECTION, [
    {
      id,
      fields: {
        deletedAt: new Date(),
        deletedBy: meta.deletedBy,
        deletedByEmail: meta.deletedByEmail,
        row: meta.rowNumber,
        rowKey: row.rowKey,
        cpf: row.cpf,
        name: row.name,
        cib: row.cib ?? '',
        imovelRural: row.imovelRural ?? '',
        observations: row.observations ?? '',
        hasDone: row.hasDone,
        deliveredAt: row.deliveredAt ?? '',
      },
    },
  ]);
  return id;
}

/** Deletes entries older than the retention. Best effort. */
async function prune(): Promise<void> {
  const cutoff = new Date(Date.now() - TRASH_RETENTION_DAYS * DAY_MS);
  const expired = await queryDocuments(TRASH_COLLECTION, {
    range: { field: 'deletedAt', to: cutoff },
    orderBy: { field: 'deletedAt', direction: 'ASCENDING' },
    limit: PRUNE_BATCH,
  });
  if (expired.length > 0) {
    await deleteDocuments(TRASH_COLLECTION, expired.map(documentId));
  }
}

/** Newest first. */
export async function listTrash(): Promise<TrashItem[]> {
  await prune().catch((error: unknown) => {
    console.warn('[trash] prune failed; expired entries stay until the next read.', error);
  });
  const documents = await queryDocuments(TRASH_COLLECTION, {
    orderBy: { field: 'deletedAt', direction: 'DESCENDING' },
    limit: LIST_LIMIT,
  });
  return documents.map(toItem);
}

export async function getTrashItem(id: string): Promise<TrashItem | null> {
  const document = await getDocument(TRASH_COLLECTION, id);
  return document ? toItem(document) : null;
}

export async function removeFromTrash(id: string): Promise<void> {
  await deleteDocuments(TRASH_COLLECTION, [id]);
}

/**
 * Removes every trashed copy of a record that is back in the sheet. The
 * rowKey comes from CPF/CNPJ + CIB (helpers/row-identity.ts), so the same
 * record re-added has the same key. Equality on one field: no index needed.
 */
export async function removeTrashByRowKey(rowKey: string): Promise<number> {
  if (!rowKey) return 0;
  const documents = await queryDocuments(TRASH_COLLECTION, {
    where: { rowKey },
    limit: SAME_RECORD_LIMIT,
  });
  if (documents.length > 0) {
    await deleteDocuments(TRASH_COLLECTION, documents.map(documentId));
  }
  return documents.length;
}
