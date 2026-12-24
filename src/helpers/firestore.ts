import 'server-only';

import { clientEnv } from '@/configs/env.client';
import { firebaseAccessToken } from '@/helpers/firebase-admin';

/**
 * Minimal Firestore client over the REST API, signed with the Firebase
 * service account (same reasoning as firebase-admin.ts: a handful of calls do
 * not justify the gRPC-based SDK).
 *
 * The server is the only reader and writer. Firestore security rules should
 * deny all client access; the service account is not subject to them.
 */

const REQUEST_TIMEOUT_MS = 10_000;
/** Firestore's limit per commit. */
const MAX_WRITES_PER_COMMIT = 500;

export class FirestoreError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(`Firestore ${status} ${code}: ${message}`);
    this.name = 'FirestoreError';
  }
}

export type FirestoreScalar = string | number | boolean | null | Date;
export type FirestoreFields = Record<string, FirestoreScalar>;

/** A query cursor position: a field value, or a document reference for `__name__`. */
export type CursorValue = FirestoreScalar | { reference: string };

type EncodedValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { referenceValue: string };

export interface FirestoreDocument {
  name: string;
  fields?: Record<string, EncodedValue | Record<string, unknown>>;
}

export function encodeValue(value: FirestoreScalar): EncodedValue {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  return { stringValue: value };
}

function encodeCursorValue(value: CursorValue): EncodedValue {
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    return { referenceValue: value.reference };
  }
  return encodeValue(value);
}

export function encodeFields(fields: FirestoreFields): Record<string, EncodedValue> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, encodeValue(value)])
  );
}

/** Reads one field back as a plain value; unknown shapes become null. */
export function decodeValue(value: unknown): string | number | boolean | null {
  if (!value || typeof value !== 'object') return null;
  const encoded = value as Record<string, unknown>;
  if (typeof encoded.stringValue === 'string') return encoded.stringValue;
  if (typeof encoded.integerValue === 'string') return Number(encoded.integerValue);
  if (typeof encoded.doubleValue === 'number') return encoded.doubleValue;
  if (typeof encoded.booleanValue === 'boolean') return encoded.booleanValue;
  if (typeof encoded.timestampValue === 'string') return encoded.timestampValue;
  return null;
}

const databasePath = () =>
  `projects/${encodeURIComponent(clientEnv.firebaseProjectId)}/databases/(default)/documents`;

/** Full resource name of a document, as used by references and cursors. */
export function documentName(collection: string, id: string): string {
  return `${databasePath()}/${collection}/${encodeURIComponent(id)}`;
}

/** The id (last path segment) of a document returned by the API. */
export function documentId(document: FirestoreDocument): string {
  const last = document.name.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

const API = 'https://firestore.googleapis.com/v1';

async function call<T>(
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown },
  { allowNotFound = false } = {}
): Promise<T | null> {
  const token = await firebaseAccessToken();
  const response = await fetch(`${API}/${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (allowNotFound && response.status === 404) return null;

  const payload = (await response.json().catch(() => ({}))) as {
    error?: { status?: string; message?: string };
  };
  if (!response.ok) {
    throw new FirestoreError(
      response.status,
      payload.error?.status ?? `HTTP_${response.status}`,
      payload.error?.message ?? 'request failed'
    );
  }
  return payload as T;
}

/**
 * Creates or replaces documents, in commits of at most 500 writes. Each
 * commit is atomic; a failure stops before the following ones.
 */
export async function setDocuments(
  collection: string,
  documents: readonly { id: string; fields: FirestoreFields }[]
): Promise<void> {
  for (let start = 0; start < documents.length; start += MAX_WRITES_PER_COMMIT) {
    const writes = documents.slice(start, start + MAX_WRITES_PER_COMMIT).map((document) => ({
      update: {
        name: documentName(collection, document.id),
        fields: encodeFields(document.fields),
      },
    }));
    await call(`${databasePath()}:commit`, { method: 'POST', body: { writes } });
  }
}

/** Deletes documents (missing ones are fine), in commits of at most 500. */
export async function deleteDocuments(collection: string, ids: readonly string[]): Promise<void> {
  for (let start = 0; start < ids.length; start += MAX_WRITES_PER_COMMIT) {
    const writes = ids
      .slice(start, start + MAX_WRITES_PER_COMMIT)
      .map((id) => ({ delete: documentName(collection, id) }));
    await call(`${databasePath()}:commit`, { method: 'POST', body: { writes } });
  }
}

export async function getDocument(
  collection: string,
  id: string
): Promise<FirestoreDocument | null> {
  return call<FirestoreDocument>(
    documentName(collection, id),
    { method: 'GET' },
    { allowNotFound: true }
  );
}

export interface OrderBy {
  field: string;
  direction: 'ASCENDING' | 'DESCENDING';
}

export interface QueryOptions {
  /** Equality filters, combined with AND. */
  where?: Record<string, string>;
  /**
   * `from` ≤ field < `to`. On the same field as orderBy this needs no
   * composite index.
   */
  range?: { field: string; from?: Date; to?: Date };
  /**
   * One ordering, or several (e.g. a field then `__name__` as a tie-breaker,
   * which the single-field index already covers).
   */
  orderBy?: OrderBy | readonly OrderBy[];
  /**
   * Resume strictly after this position: one value per orderBy entry, in the
   * same order. Use `{ reference }` for `__name__`.
   */
  startAfter?: readonly CursorValue[];
  limit: number;
}

const isOrderList = (value: OrderBy | readonly OrderBy[]): value is readonly OrderBy[] =>
  Array.isArray(value);

function toOrderList(orderBy: QueryOptions['orderBy']): readonly OrderBy[] {
  if (!orderBy) return [];
  return isOrderList(orderBy) ? orderBy : [orderBy];
}

/**
 * Runs a query on one collection. Equality filters on a single field need no
 * index; combining a filter with orderBy on another field needs a composite
 * index (firestore.indexes.json).
 */
export async function queryDocuments(
  collection: string,
  { where, range, orderBy, startAfter, limit }: QueryOptions
): Promise<FirestoreDocument[]> {
  const filters: Record<string, unknown>[] = Object.entries(where ?? {}).map(([field, value]) => ({
    fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: encodeValue(value) },
  }));
  if (range?.from) {
    filters.push({
      fieldFilter: {
        field: { fieldPath: range.field },
        op: 'GREATER_THAN_OR_EQUAL',
        value: encodeValue(range.from),
      },
    });
  }
  if (range?.to) {
    filters.push({
      fieldFilter: {
        field: { fieldPath: range.field },
        op: 'LESS_THAN',
        value: encodeValue(range.to),
      },
    });
  }
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: collection }],
    limit,
  };
  if (filters.length === 1) structuredQuery.where = filters[0];
  if (filters.length > 1) {
    structuredQuery.where = { compositeFilter: { op: 'AND', filters } };
  }

  const orders = toOrderList(orderBy);
  if (orders.length > 0) {
    structuredQuery.orderBy = orders.map((order) => ({
      field: { fieldPath: order.field },
      direction: order.direction,
    }));
  }
  if (startAfter && startAfter.length > 0) {
    // before: false → the position just AFTER these values.
    structuredQuery.startAt = { values: startAfter.map(encodeCursorValue), before: false };
  }

  const results =
    (await call<{ document?: FirestoreDocument }[]>(`${databasePath()}:runQuery`, {
      method: 'POST',
      body: { structuredQuery },
    })) ?? [];
  return results.flatMap((result) => (result.document ? [result.document] : []));
}
