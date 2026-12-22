import { requireAdmin } from '@/helpers/auth.server';
import { ROW_KEY_PATTERN } from '@/helpers/row-identity';
import { readHistory } from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_LIMIT = 300;
const MAX_LIMIT = 1000;

/**
 * GET /api/v1/history?limit=300&rowKey=abcd1234
 * Newest first. `rowKey` narrows to one record's changes.
 */
export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const params = new URL(request.url).searchParams;
  const requested = Number(params.get('limit') ?? DEFAULT_LIMIT);
  const limit = Number.isInteger(requested)
    ? Math.min(Math.max(requested, 1), MAX_LIMIT)
    : DEFAULT_LIMIT;

  const rowKey = params.get('rowKey') ?? undefined;
  if (rowKey !== undefined && !ROW_KEY_PATTERN.test(rowKey)) {
    return Response.json({ message: 'rowKey inválido.' }, { status: 400 });
  }

  try {
    const entries = await readHistory({ limit, rowKey });
    return Response.json(entries, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[api/v1/history] GET failed', error);
    return Response.json({ message: 'Não foi possível carregar o histórico.' }, { status: 500 });
  }
}
