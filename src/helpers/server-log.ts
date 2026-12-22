/**
 * One JSON line per event, so Vercel → Logs can be searched by field
 * (e.g. "event":"client-error") and a log drain can parse it as is.
 * Callers pass already-scrubbed fields (see helpers/error-report.ts).
 */
export function logEvent(
  level: 'error' | 'warn' | 'info',
  event: string,
  fields: Record<string, unknown>
): void {
  const line = JSON.stringify({ level, event, at: new Date().toISOString(), ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}
