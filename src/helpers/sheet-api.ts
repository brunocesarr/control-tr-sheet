import { ROW_KEY_PATTERN, ROW_MISMATCH_MESSAGE, RowMismatchError } from '@/helpers/row-identity';
import { WRITE_BUSY_MESSAGE, WriteLockUnavailableError } from '@/helpers/write-lock-errors';
import type { RowTarget } from '@/repositories/google.repository';

/**
 * Request validation shared by the sheet write routes.
 *
 * The A1 whitelist matters: this string is interpolated into a spreadsheet
 * range, so it must never accept arbitrary input.
 */
export const A1_PATTERN = /^[A-Z]{1,3}[1-9]\d{0,6}$/;

/** Generic so the caller keeps its other body fields after narrowing. */
export function isRowTarget<T>(value: T): value is T & RowTarget {
  if (!value || typeof value !== 'object') return false;
  const { cellRange, rowKey } = value as Record<string, unknown>;
  return (
    typeof cellRange === 'string' &&
    A1_PATTERN.test(cellRange) &&
    typeof rowKey === 'string' &&
    ROW_KEY_PATTERN.test(rowKey)
  );
}

/**
 * Maps a write failure to a response.
 *
 *   • A row that moved → 409, with a message the user can act on.
 *   • The cross-instance write lock could not be taken → 503 + Retry-After.
 *     Nothing was written, so retrying is always safe.
 *   • Anything else stays generic, so sheet ids and service-account emails
 *     never leak.
 */
export function writeErrorResponse(error: unknown, fallback: string, extra?: Response): Response {
  if (error instanceof RowMismatchError) {
    return Response.json({ message: ROW_MISMATCH_MESSAGE, code: 'row-mismatch' }, { status: 409 });
  }
  if (error instanceof WriteLockUnavailableError) {
    console.warn(`[sheet-api] write lock unavailable (${error.reason})`, error.cause ?? '');
    return Response.json(
      { message: WRITE_BUSY_MESSAGE, code: 'write-busy' },
      { status: 503, headers: { 'Retry-After': '2' } }
    );
  }
  return extra ?? Response.json({ message: fallback }, { status: 500 });
}
