import { requireAdmin } from '@/helpers/auth.server';
import { MAX_IMPORT_RECORDS } from '@/helpers/import-records';
import { normaliseNewRecord, validateNewRecord, type NewRecordInput } from '@/helpers/new-record';
import { writeErrorResponse } from '@/helpers/sheet-api';
import { appendRecords } from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/sheet/import — adds several records at once.
 * Body: { records: [{ cpf, name, cib?, imovelRural?, observations?, hasDone? }] }
 *
 * Every record is checked with the same rules as the form. Invalid ones,
 * and ones already in the sheet or repeated, are skipped and reported by
 * their position; the rest are written in one save.
 */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = (await request.json().catch(() => null)) as { records?: unknown } | null;
  if (!body || !Array.isArray(body.records) || body.records.length === 0) {
    return Response.json({ message: 'Envie ao menos um registro.' }, { status: 400 });
  }
  if (body.records.length > MAX_IMPORT_RECORDS) {
    return Response.json(
      { message: `Envie até ${MAX_IMPORT_RECORDS} registros por vez.` },
      { status: 400 }
    );
  }

  const skipped: { index: number; reason: string }[] = [];
  const valid: { index: number; input: NewRecordInput }[] = [];
  body.records.forEach((raw, index) => {
    const input = normaliseNewRecord(raw);
    const [error] = Object.values(validateNewRecord(input));
    if (error) skipped.push({ index, reason: error });
    else valid.push({ index, input });
  });

  try {
    const result = await appendRecords(valid.map((item) => item.input));
    for (const item of result.skipped) {
      skipped.push({
        index: valid[item.index]?.index ?? item.index,
        reason:
          item.row === null
            ? 'Repetido na importação.'
            : `Já está na planilha (linha ${item.row}).`,
      });
    }
    recordHistory(
      toHistoryEntries(
        guard,
        'Inclusão',
        result.added.map((item) => item.change)
      )
    );
    return Response.json(
      { added: result.added.length, skipped: skipped.sort((a, b) => a.index - b.index) },
      { status: result.added.length > 0 ? 201 : 200 }
    );
  } catch (error) {
    console.error('[api/v1/sheet/import] POST failed', error);
    return writeErrorResponse(error, 'Não foi possível importar os registros.');
  }
}
