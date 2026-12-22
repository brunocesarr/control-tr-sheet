import { requireUser } from '@/helpers/auth.server';
import { sanitiseReport } from '@/helpers/error-report';
import { logEvent } from '@/helpers/server-log';

/**
 * Receives browser error reports and writes them to the server logs as
 * {"event":"client-error", …} (Vercel → Logs). Signed-in users only, small
 * bodies only, and a per-user rate limit, so it cannot be used to flood the
 * logs. The body is re-sanitised here: never trust the browser's scrubbing.
 */
const MAX_BODY_BYTES = 8 * 1024;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;

/** Per instance (Fluid Compute reuses instances): good enough as a brake. */
const recent = new Map<string, { start: number; count: number }>();

function allow(userId: string, now: number): boolean {
  const entry = recent.get(userId);
  if (!entry || now - entry.start > WINDOW_MS) {
    if (recent.size > 1_000) recent.clear();
    recent.set(userId, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

export async function POST(request: Request) {
  const claims = await requireUser();
  if (claims instanceof Response) return claims;

  const text = await request.text().catch(() => '');
  if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });

  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // handled below
  }
  const report = sanitiseReport(body);
  if (!report) return Response.json({ message: 'Relatório inválido.' }, { status: 400 });

  if (!allow(claims.sub, Date.now())) return new Response(null, { status: 429 });

  logEvent('error', 'client-error', {
    ...report,
    // Appwrite user id: enough to follow up, without the name or e-mail.
    user: claims.sub,
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  return new Response(null, { status: 204 });
}
