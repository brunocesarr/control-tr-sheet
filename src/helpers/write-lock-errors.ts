/**
 * Errors of the cross-instance write lock (see write-lock.ts).
 *
 * Kept apart from write-lock.ts on purpose: that module is server-only, while
 * this one is imported by sheet-api.ts, which must stay importable anywhere —
 * the same split as RowMismatchError in row-identity.ts.
 */

export const WRITE_BUSY_MESSAGE =
  'Outra alteração está sendo salva na planilha. Tente novamente em alguns segundos.';

export type WriteLockFailure = 'timeout' | 'backend';

export class WriteLockUnavailableError extends Error {
  readonly reason: WriteLockFailure;

  constructor(reason: WriteLockFailure, options?: { cause?: unknown }) {
    super(
      reason === 'timeout'
        ? 'Timed out waiting for the spreadsheet write lock.'
        : 'The write lock backend is unavailable.',
      options
    );
    this.name = 'WriteLockUnavailableError';
    this.reason = reason;
  }
}
