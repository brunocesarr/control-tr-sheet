import { requireAdmin } from '@/helpers/auth.server';
import { normaliseNewRecord, validateNewRecord } from '@/helpers/new-record';
import { isRowTarget, writeErrorResponse } from '@/helpers/sheet-api';
import { DuplicateRecordError, updateRecord } from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PATCH /api/v1/sheet/record — corrects a record's identifying fields.
 * Body: { cellRange, rowKey, cpf, name, cib?, imovelRural? }
 *
 * Status and observations keep their own routes. Same rules as a new record
 * (helpers/new-record); the new CPF/CNPJ + CIB must not be another row's.
 */
export async function PATCH(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!isRowTarget(body)) {
    return Response.json({ message: 'cellRange ou rowKey inválido.' }, { status: 400 });
  }

  const input = normaliseNewRecord({ ...body, observations: '', hasDone: false });
  const errors = validateNewRecord(input);
  if (Object.keys(errors).length > 0) {
    return Response.json({ message: 'Confira os campos destacados.', errors }, { status: 400 });
  }

  try {
    const { rowKey, change } = await updateRecord(
      { cellRange: body.cellRange, rowKey: body.rowKey },
      { cpf: input.cpf, name: input.name, cib: input.cib, imovelRural: input.imovelRural }
    );
    if (change) recordHistory(toHistoryEntries(guard, 'Edição', [change]));
    return Response.json({ cellRange: body.cellRange, rowKey, changed: change !== null });
  } catch (error) {
    if (error instanceof DuplicateRecordError) {
      return Response.json(
        {
          message: `Já existe um registro com este CPF/CNPJ e CIB (linha ${error.row} da planilha).`,
          code: 'duplicate',
        },
        { status: 409 }
      );
    }
    console.error('[api/v1/sheet/record] PATCH failed', error);
    return writeErrorResponse(error, 'Não foi possível salvar o registro.');
  }
}
