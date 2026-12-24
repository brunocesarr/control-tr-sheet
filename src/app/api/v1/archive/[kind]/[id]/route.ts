import { requireAdmin } from '@/helpers/auth.server';
import { ROW_KEY_PATTERN } from '@/helpers/row-identity';
import { writeErrorResponse } from '@/helpers/sheet-api';
import { gridToCsv, gridToRecords } from '@/helpers/sheet-grid';
import { appendRecords, getSheet } from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';
import { readSnapshot, type SnapshotKind } from '@/repositories/snapshots.firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Hobby plan ceiling: maxDuration must be 1–60 there.
export const maxDuration = 60;

const KINDS = new Set<SnapshotKind>(['seasons', 'backups']);
const ID_PATTERN = /^[a-z0-9-]{1,80}$/;
const MAX_RESTORE = 500;

type Params = { params: Promise<{ kind: string; id: string }> };

async function resolve(context: Params) {
  const { kind, id } = await context.params;
  if (!KINDS.has(kind as SnapshotKind) || !ID_PATTERN.test(id)) return null;
  return { kind: kind as SnapshotKind, id };
}

/**
 * GET /api/v1/archive/{kind}/{id} — the saved records, each compared with
 * the sheet now (`now`: done | pending | missing).
 * GET …?format=csv — every column, exactly as saved.
 */
export async function GET(request: Request, context: Params) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;
  const target = await resolve(context);
  if (!target) return Response.json({ message: 'Não encontrado.' }, { status: 404 });

  try {
    const snapshot = await readSnapshot(target.kind, target.id);
    if (!snapshot) return Response.json({ message: 'Não encontrado.' }, { status: 404 });

    if (new URL(request.url).searchParams.get('format') === 'csv') {
      return new Response(gridToCsv(snapshot.grid), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${target.kind === 'seasons' ? 'temporada' : 'copia'}-${target.id}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }

    const current = new Map((await getSheet()).map((row) => [row.rowKey, row.hasDone]));
    const records = gridToRecords(snapshot.grid).map((record) => {
      const now = current.get(record.rowKey);
      return { ...record, now: now === undefined ? 'missing' : now ? 'done' : 'pending' };
    });
    return Response.json(
      { summary: snapshot.summary, records },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    console.error('[api/v1/archive/id] GET failed', error);
    return writeErrorResponse(error, 'Não foi possível abrir.');
  }
}

/**
 * POST /api/v1/archive/{kind}/{id} { rowKeys } — puts back records that are
 * in this copy but no longer in the sheet, at the end of the sheet, with the
 * status and fields they had in the copy. Records still in the sheet are
 * skipped, so a repeated click adds nothing twice.
 */
export async function POST(request: Request, context: Params) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;
  const target = await resolve(context);
  if (!target) return Response.json({ message: 'Não encontrado.' }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { rowKeys?: unknown } | null;
  const rowKeys = Array.isArray(body?.rowKeys) ? body.rowKeys : [];
  if (
    rowKeys.length === 0 ||
    rowKeys.length > MAX_RESTORE ||
    !rowKeys.every((key) => typeof key === 'string' && ROW_KEY_PATTERN.test(key))
  ) {
    return Response.json(
      { message: `Escolha de 1 a ${MAX_RESTORE} registros para restaurar.` },
      { status: 400 }
    );
  }

  try {
    const snapshot = await readSnapshot(target.kind, target.id);
    if (!snapshot) return Response.json({ message: 'Não encontrado.' }, { status: 404 });
    const wanted = new Set(rowKeys as string[]);
    const inputs = gridToRecords(snapshot.grid)
      .filter((record) => wanted.has(record.rowKey))
      .map((record) => ({
        cpf: record.cpf,
        name: record.name,
        cib: record.cib,
        imovelRural: record.imovelRural,
        observations: record.observations,
        hasDone: record.hasDone,
      }));

    const result = await appendRecords(inputs);
    recordHistory(
      toHistoryEntries(
        guard,
        'Inclusão',
        result.added.map((item) => ({ ...item.change, before: 'restaurado de cópia' }))
      )
    );
    return Response.json({ added: result.added.length, skipped: result.skipped.length });
  } catch (error) {
    console.error('[api/v1/archive/id] POST failed', error);
    return writeErrorResponse(error, 'Não foi possível restaurar.');
  }
}
