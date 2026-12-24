import { requireOperator } from '@/helpers/auth.server';
import { readSheetRevision } from '@/repositories/sheet-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/**
 * GET /api/v1/sheet/revision → { enabled, revision }. Admins and operators.
 *
 * The sheet's write revision (helpers/write-lock.ts): one Redis GET, no
 * Google Sheets call. The dashboard polls it and refetches the full list only
 * when it moved (components/dashboard/SheetRevisionWatcher.tsx).
 *
 *   enabled: false → no Redis backend; the client stops polling.
 *   revision: null → Redis hiccup; the client keeps polling and compares
 *                    nothing this round. Answered as 200 on purpose: a 5xx
 *                    would be reported as a client error every 30 s.
 */
export async function GET() {
  const guard = await requireOperator();
  if (guard instanceof Response) return guard;

  try {
    const revision = await readSheetRevision();
    return Response.json({ enabled: revision !== null, revision }, { headers: NO_STORE });
  } catch (error) {
    console.error('[api/v1/sheet/revision] GET failed', error);
    return Response.json({ enabled: true, revision: null }, { headers: NO_STORE });
  }
}
