import { requireAdmin } from '@/helpers/auth.server';
import { isRowTarget, writeErrorResponse } from '@/helpers/sheet-api';
import { getSheet, updateStatus } from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/sheet — full ITR list. */
export async function GET() {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  try {
    const rows = await getSheet();
    return Response.json(rows, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[api/v1/sheet] GET failed', error);
    // Never echo raw error messages — they can leak sheet ids / emails.
    return Response.json({ message: 'Não foi possível carregar a planilha.' }, { status: 500 });
  }
}

/** PATCH /api/v1/sheet — toggle one row. Body: { cellRange, rowKey, hasDone } */
export async function PATCH(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  try {
    const body = (await request.json().catch(() => null)) as {
      cellRange?: unknown;
      rowKey?: unknown;
      hasDone?: unknown;
    } | null;

    // cellRange is whitelisted (it reaches a spreadsheet range); rowKey is
    // what lets the repository refuse a write to a row that moved.
    if (!isRowTarget(body)) {
      return Response.json({ message: 'cellRange ou rowKey inválido.' }, { status: 400 });
    }
    if (typeof body.hasDone !== 'boolean') {
      return Response.json({ message: 'hasDone deve ser booleano.' }, { status: 400 });
    }

    const change = await updateStatus(
      { cellRange: body.cellRange, rowKey: body.rowKey },
      body.hasDone
    );
    recordHistory(toHistoryEntries(guard, 'Status', [change]));
    return Response.json({ cellRange: body.cellRange, hasDone: body.hasDone });
  } catch (error) {
    console.error('[api/v1/sheet] PATCH failed', error);
    return writeErrorResponse(error, 'Não foi possível atualizar o status.');
  }
}
