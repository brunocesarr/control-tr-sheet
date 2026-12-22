/**
 * Error reports: what the browser sends to /api/v1/client-errors and what
 * the server writes to its logs (Vercel → Logs).
 *
 * The sheet holds CPF/CNPJ, names and e-mails, and errors can echo them
 * (a message quoting a record, a search in the URL). So every report is
 * scrubbed and capped here, on both sides, before anything is logged:
 * documents and e-mails are masked, URLs lose their query string, and the
 * fields are a fixed whitelist.
 */

export type ErrorKind = 'error' | 'unhandledrejection' | 'boundary' | 'request';

export interface ErrorReport {
  kind: ErrorKind;
  message: string;
  /** First frames only. */
  stack?: string;
  /** Pathname only, never the query string. */
  path: string;
  /** Next.js error digest (server render errors). */
  digest?: string;
  /** HTTP status, for failed API requests. */
  status?: number;
  /** API endpoint pathname, for failed API requests. */
  endpoint?: string;
}

const KINDS: readonly ErrorKind[] = ['error', 'unhandledrejection', 'boundary', 'request'];
const MAX_MESSAGE = 500;
const MAX_STACK = 1_500;
const MAX_STACK_LINES = 8;

// CPF (11) and CNPJ (14, possibly alphanumeric since 2026), formatted or not.
const DOCUMENT =
  /\b(?:\d{3}\.?\d{3}\.?\d{3}-?\d{2}|[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2})\b/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const QUERY = /(https?:\/\/[^\s?#]+|\/[\w\-./]*)\?[^\s#)"']*/g;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Masks documents and e-mails, drops query strings and control characters. */
export function scrubSensitive(text: string): string {
  return text
    .replace(CONTROL, '')
    .replace(QUERY, '$1')
    .replace(EMAIL, '[email]')
    .replace(DOCUMENT, (match) => (/\d{5,}|\d{3}\.\d{3}/.test(match) ? '[documento]' : match));
}

/** '/home?busca=…#x' → '/home'. Accepts full URLs too. */
export function pathnameOnly(value: string): string {
  try {
    return new URL(value, 'http://local').pathname.slice(0, 200);
  } catch {
    return '/';
  }
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

function cleanStack(stack: unknown): string | undefined {
  if (typeof stack !== 'string' || !stack) return undefined;
  const lines = stack.split('\n').slice(0, MAX_STACK_LINES).join('\n');
  return clip(scrubSensitive(lines), MAX_STACK);
}

/**
 * Validates and scrubs an untrusted report (the request body on the server,
 * or what the browser built). Returns null when it is not a report.
 */
export function sanitiseReport(input: unknown): ErrorReport | null {
  if (typeof input !== 'object' || input === null) return null;
  const raw = input as Record<string, unknown>;

  if (!KINDS.includes(raw.kind as ErrorKind)) return null;
  if (typeof raw.message !== 'string' || raw.message.trim() === '') return null;

  const report: ErrorReport = {
    kind: raw.kind as ErrorKind,
    message: clip(scrubSensitive(raw.message.trim()), MAX_MESSAGE),
    path: pathnameOnly(typeof raw.path === 'string' ? raw.path : '/'),
  };
  const stack = cleanStack(raw.stack);
  if (stack) report.stack = stack;
  if (typeof raw.digest === 'string' && /^[\w-]{1,64}$/.test(raw.digest))
    report.digest = raw.digest;
  if (
    typeof raw.status === 'number' &&
    Number.isInteger(raw.status) &&
    raw.status >= 0 &&
    raw.status < 600
  ) {
    report.status = raw.status;
  }
  if (typeof raw.endpoint === 'string') {
    // "PATCH /api/v1/sheet?x=1" → "PATCH /api/v1/sheet"
    const match = /^([A-Z]{3,7}) (.+)$/.exec(raw.endpoint.trim());
    report.endpoint = match
      ? `${match[1]} ${pathnameOnly(match[2] ?? '')}`
      : pathnameOnly(raw.endpoint);
  }
  return report;
}
