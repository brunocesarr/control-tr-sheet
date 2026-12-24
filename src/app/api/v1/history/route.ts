import { requireOperator } from '@/helpers/auth.server';
import { decodeHistoryCursor } from '@/helpers/history-cursor';
import { ROW_KEY_PATTERN } from '@/helpers/row-identity';
import { readHistoryPage } from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_LIMIT = 300;
const MAX_LIMIT = 1000;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/v1/history?limit=300&rowKey=abcd1234&from=2026-12-01&to=2026-12-31&cursor=…
 * Admins and operators.
 *
 * Newest first. `rowKey` narrows to one record's changes; `from`/`to` are
 * Brasília dates, both included.
 *
 * Paging: the body stays a plain array (existing callers keep working). When
 * there is another page, its cursor comes in the `X-Next-Cursor` header; send
 * it back as `cursor` with the same filters.
 */
export async function GET(request: Request) {
  const guard = await requireOperator();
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

  const from = params.get('from') ?? undefined;
  const to = params.get('to') ?? undefined;
  if ((from && !DAY_PATTERN.test(from)) || (to && !DAY_PATTERN.test(to))) {
    return Response.json({ message: 'Datas devem estar no formato AAAA-MM-DD.' }, { status: 400 });
  }

  const rawCursor = params.get('cursor');
  const cursor = rawCursor ? decodeHistoryCursor(rawCursor) : undefined;
  if (cursor === null) {
    return Response.json({ message: 'cursor inválido.' }, { status: 400 });
  }

  try {
    const page = await readHistoryPage({ limit, rowKey, from, to, cursor });
    const headers: Record<string, string> = { 'Cache-Control': 'private, no-store' };
    if (page.nextCursor) headers['X-Next-Cursor'] = page.nextCursor;
    return Response.json(page.entries, { headers });
  } catch (error) {
    console.error('[api/v1/history] GET failed', error);
    return Response.json({ message: 'Não foi possível carregar o histórico.' }, { status: 500 });
  }
}
