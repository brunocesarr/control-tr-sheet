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

type EncodedValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string };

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
        name: `${databasePath()}/${collection}/${encodeURIComponent(document.id)}`,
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
      .map((id) => ({ delete: `${databasePath()}/${collection}/${encodeURIComponent(id)}` }));
    await call(`${databasePath()}:commit`, { method: 'POST', body: { writes } });
  }
}

export async function getDocument(
  collection: string,
  id: string
): Promise<FirestoreDocument | null> {
  return call<FirestoreDocument>(
    `${databasePath()}/${collection}/${encodeURIComponent(id)}`,
    { method: 'GET' },
    { allowNotFound: true }
  );
}

export interface QueryOptions {
  /** Equality filters, combined with AND. */
  where?: Record<string, string>;
  /**
   * `from` ≤ field < `to`. On the same field as orderBy this needs no
   * composite index.
   */
  range?: { field: string; from?: Date; to?: Date };
  orderBy?: { field: string; direction: 'ASCENDING' | 'DESCENDING' };
  limit: number;
}

/**
 * Runs a query on one collection. Equality filters on a single field need no
 * index; combining a filter with orderBy on another field needs a composite
 * index, so callers sort those results themselves instead.
 */
export async function queryDocuments(
  collection: string,
  { where, range, orderBy, limit }: QueryOptions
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
  if (orderBy) {
    structuredQuery.orderBy = [
      { field: { fieldPath: orderBy.field }, direction: orderBy.direction },
    ];
  }

  const results =
    (await call<{ document?: FirestoreDocument }[]>(`${databasePath()}:runQuery`, {
      method: 'POST',
      body: { structuredQuery },
    })) ?? [];
  return results.flatMap((result) => (result.document ? [result.document] : []));
}
