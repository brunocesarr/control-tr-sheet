export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/health — public liveness probe for uptime monitors.
 *
 * Deliberately unauthenticated and skipped by proxy.ts: it must answer even
 * when the auth layer is broken. Leaks nothing beyond a liveness boolean.
 *
 * It used to probe Appwrite and double as its keep-alive. Login now goes
 * through Firebase Auth, which does not pause idle projects, so there is
 * nothing to keep awake.
 */
const NO_CACHE = { 'Cache-Control': 'no-store, max-age=0, must-revalidate' };

export function GET() {
  return Response.json(
    {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      services: { app: { ok: true } },
    },
    { headers: NO_CACHE }
  );
}

/** Body-less variant for uptime monitors. */
export function HEAD() {
  return new Response(null, { status: 200, headers: NO_CACHE });
}
