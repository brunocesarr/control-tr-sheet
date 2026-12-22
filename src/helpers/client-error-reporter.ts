import { sanitiseReport, type ErrorReport } from '@/helpers/error-report';

/**
 * Sends browser errors to /api/v1/client-errors, which writes them to the
 * server logs. Without this, an error on someone's phone was only ever seen
 * by that person.
 *
 * Production only, at most 10 distinct reports per page load, scrubbed
 * before leaving the browser (and again on the server). Uses sendBeacon so a
 * report survives the page being closed, and never goes through axios, so a
 * failing report cannot report itself.
 */
export const CLIENT_ERRORS_ENDPOINT = '/api/v1/client-errors';
const MAX_REPORTS_PER_PAGE = 10;

const seen = new Set<string>();

export function reportClientError(input: Omit<ErrorReport, 'path'>): void {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'production') return;

  const report = sanitiseReport({ ...input, path: window.location.pathname });
  if (!report) return;

  const key = `${report.kind}|${report.message}|${report.endpoint ?? ''}`;
  if (seen.has(key) || seen.size >= MAX_REPORTS_PER_PAGE) return;
  seen.add(key);

  const body = JSON.stringify(report);
  try {
    const queued = navigator.sendBeacon?.(
      CLIENT_ERRORS_ENDPOINT,
      new Blob([body], { type: 'application/json' })
    );
    if (queued) return;
  } catch {
    // Fall through to fetch.
  }
  void fetch(CLIENT_ERRORS_ENDPOINT, {
    method: 'POST',
    body,
    keepalive: true,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
  }).catch(() => {});
}

/** message + stack of anything thrown. */
export function describeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack };
  if (typeof error === 'string') return { message: error };
  try {
    return { message: JSON.stringify(error) ?? String(error) };
  } catch {
    return { message: String(error) };
  }
}
