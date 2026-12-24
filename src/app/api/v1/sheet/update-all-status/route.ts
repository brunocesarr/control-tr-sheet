import { jsonError, requireOperator } from '@/helpers/auth.server';
import { RowMismatchError } from '@/helpers/row-identity';
import { isRowTarget, writeErrorResponse } from '@/helpers/sheet-api';
import { getSheet, updateAllStatus, type RowTarget } from '@/repositories/google.repository';
import {
  formatHistoryTime,
  recordHistory,
  toHistoryEntries,
} from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Ceiling so one request cannot fan out into an unbounded Sheets write. */
const MAX_SELECTION = 500;

/**
 * POST /api/v1/sheet/update-all-status
 * Body: { hasDone: boolean, targets?: { cellRange, rowKey }[] }
 *
 * Without `targets` every row is targeted (the season reset): admin only.
 * With `targets` only that subset is: the dashboard's selection bar, open to
 * operators too.
 *
 * Each target carries the identity the client saw. If a selected row no
 * longer holds that record (rows moved in Google Sheets), the whole request is
 * refused with 409 and nothing is written.
 *
 * Either way rows already in the target state are diffed out before writing.
 */
export async function POST(request: Request) {
  const guard = await requireOperator();
  if (guard instanceof Response) return guard;

  try {
    const body = (await request.json().catch(() => null)) as {
      hasDone?: unknown;
      targets?: unknown;
    } | null;

    if (typeof body?.hasDone !== 'boolean') {
      return Response.json({ message: 'hasDone deve ser booleano.' }, { status: 400 });
    }
    const hasDone = body.hasDone;

    if (body.targets === undefined && !guard.isAdmin) {
      return jsonError('Só administradores podem mudar o status de todos os registros.', 403);
    }

    let selection: Map<string, string> | null = null;
    if (body.targets !== undefined) {
      if (!Array.isArray(body.targets) || body.targets.length === 0) {
        return Response.json({ message: 'targets deve ser um array não vazio.' }, { status: 400 });
      }
      if (body.targets.length > MAX_SELECTION) {
        return Response.json(
          { message: `Selecione no máximo ${MAX_SELECTION} registros por vez.` },
          { status: 400 }
        );
      }
      if (!body.targets.every(isRowTarget)) {
        return Response.json({ message: 'targets contém referência inválida.' }, { status: 400 });
      }
      selection = new Map((body.targets as RowTarget[]).map((t) => [t.cellRange, t.rowKey]));
    }

    const rows = await getSheet();

    // A selected position that now holds another record (or no record) means
    // the sheet moved under the user: refuse everything rather than guess.
    if (selection) {
      const byRange = new Map(rows.map((row) => [row.cellRange, row.rowKey]));
      for (const [cellRange, rowKey] of selection) {
        if (byRange.get(cellRange) !== rowKey) throw new RowMismatchError(cellRange);
      }
    }

    const scoped = selection ? rows.filter((row) => selection.has(row.cellRange)) : rows;
    const stale: RowTarget[] = scoped
      .filter((row) => row.hasDone !== hasDone)
      .map(({ cellRange, rowKey }) => ({ cellRange, rowKey }));

    // updateAllStatus re-checks each row's identity and the STATUS column
    // right before writing (defence in depth, and it closes the gap between
    // the read above and the write).
    const changes = await updateAllStatus(stale, hasDone);
    const updated = changes.length;

    // A selection logs one line per record. The season reset logs a single
    // summary line: 2,000 identical "-> NÃO ENTREGUE" lines would bury
    // everything else in the tab.
    if (selection) {
      recordHistory(toHistoryEntries(guard, 'Status em lote', changes));
    } else if (updated > 0) {
      recordHistory([
        {
          at: formatHistoryTime(new Date()),
          user: guard.name?.trim() || '—',
          email: guard.email?.trim() || '',
          action: 'Zerar temporada',
          row: null,
          cpf: '',
          name: `${updated} registros`,
          cib: '',
          before: '',
          after: changes[0]?.after ?? '',
          rowKey: '',
        },
      ]);
    }

    // `changed` lets the client offer "Desfazer" for exactly these records
    // (selection only: the season reset is confirmed by typing instead).
    return Response.json({
      updated,
      skipped: scoped.length - updated,
      hasDone,
      changed: selection ? stale : [],
    });
  } catch (error) {
    console.error('[api/v1/sheet/update-all-status] POST failed', error);
    return writeErrorResponse(error, 'Não foi possível atualizar os status.');
  }
}
