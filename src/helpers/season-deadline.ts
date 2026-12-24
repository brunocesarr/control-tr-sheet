/**
 * The season deadline as stored and sent around: ISO 'YYYY-MM-DD', a real
 * calendar day between 2000 and 2100. Pure, safe on client and server.
 */

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The normalised date, or null for anything that is not a real day. */
export function normaliseDeadline(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = PATTERN.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100) return null;

  // Date.UTC rolls 2026-02-30 over to March: a round trip catches it.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}
