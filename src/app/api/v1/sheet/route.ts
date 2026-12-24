import { requireAdmin } from '@/helpers/auth.server';
import { scheduleDailyBackup } from '@/repositories/archive.repository';
import { isRowTarget, writeErrorResponse } from '@/helpers/sheet-api';
import { normaliseNewRecord, validateNewRecord } from '@/helpers/new-record';
import {
  appendRecord,
  deleteRecord,
  DuplicateRecordError,
  getSheet,
  updateStatus,
} from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';
import { readSheetCached } from '@/repositories/sheet-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/sheet — full ITR list.
 *
 * Served from the revision-checked cache when SHEET_CACHE_TTL_SECONDS is set
 * (repositories/sheet-cache.ts); otherwise read from Google Sheets as before.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  try {
    const rows = await readSheetCached(getSheet);
    // First read of the day saves a backup after answering (see archive.repository).
    scheduleDailyBackup();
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

/**
 * POST /api/v1/sheet — adds a record.
 * Body: { cpf, name, cib?, imovelRural?, observations?, hasDone? }
 *
 * Validated with the same rules as the form (helpers/new-record). A record
 * with the same CPF/CNPJ and CIB already in the sheet is refused with 409.
 */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return Response.json({ message: 'Corpo da requisição inválido.' }, { status: 400 });
  }

  const input = normaliseNewRecord(body);
  const errors = validateNewRecord(input);
  if (Object.keys(errors).length > 0) {
    return Response.json({ message: 'Confira os campos destacados.', errors }, { status: 400 });
  }

  try {
    const { record, change } = await appendRecord(input);
    recordHistory(toHistoryEntries(guard, 'Inclusão', [change]));
    return Response.json(record, { status: 201 });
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
    console.error('[api/v1/sheet] POST failed', error);
    return writeErrorResponse(error, 'Não foi possível incluir o registro.');
  }
}

/**
 * DELETE /api/v1/sheet — deletes one record's row.
 * Body: { cellRange, rowKey }, as for a status change.
 */
export async function DELETE(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = await request.json().catch(() => null);
  if (!isRowTarget(body)) {
    return Response.json({ message: 'cellRange ou rowKey inválido.' }, { status: 400 });
  }

  try {
    const change = await deleteRecord({ cellRange: body.cellRange, rowKey: body.rowKey });
    recordHistory(toHistoryEntries(guard, 'Exclusão', [change]));
    return Response.json({ cellRange: body.cellRange, deleted: true });
  } catch (error) {
    console.error('[api/v1/sheet] DELETE failed', error);
    return writeErrorResponse(error, 'Não foi possível excluir o registro.');
  }
}
