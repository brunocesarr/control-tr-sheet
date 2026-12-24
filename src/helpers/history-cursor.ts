/**
 * Opaque "load more" cursor for the change log: the timestamp and document
 * id of the last entry on a page, base64url-encoded JSON.
 *
 * The id is the tie-breaker: a bulk action writes up to 500 entries with the
 * same timestamp, so a cursor on time alone would skip or repeat them.
 *
 * Server-only in practice (Buffer); the browser just echoes the string back.
 */

export interface HistoryCursor {
  /** RFC 3339 timestamp, as Firestore returns it. */
  at: string;
  /** Firestore document id in the `history` collection. */
  id: string;
}

const MAX_CURSOR_LENGTH = 512;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function encodeHistoryCursor(cursor: HistoryCursor): string {
  return Buffer.from(JSON.stringify([cursor.at, cursor.id]), 'utf8').toString('base64url');
}

/** Null for anything that is not a cursor this server produced. */
export function decodeHistoryCursor(value: string): HistoryCursor | null {
  if (!value || value.length > MAX_CURSOR_LENGTH) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [at, id] = parsed as unknown[];
    if (typeof at !== 'string' || typeof id !== 'string') return null;
    if (Number.isNaN(Date.parse(at)) || !ID_PATTERN.test(id)) return null;
    return { at, id };
  } catch {
    return null;
  }
}
