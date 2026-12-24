import { after } from 'next/server';

import { requireAdmin, requireOperator } from '@/helpers/auth.server';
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
import { moveToTrash, removeTrashByRowKey, trashAvailable } from '@/repositories/trash.firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/sheet — full ITR list. Admins and operators.
 *
 * Served from the revision-checked cache when SHEET_CACHE_TTL_SECONDS is set
 * (repositories/sheet-cache.ts); otherwise read from Google Sheets as before.
 */
export async function GET() {
  const guard = await requireOperator();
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

/**
 * PATCH /api/v1/sheet — toggle one row. Admins and operators.
 * Body: { cellRange, rowKey, hasDone }
 */
export async function PATCH(request: Request) {
  const guard = await requireOperator();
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
 * POST /api/v1/sheet — adds a record. Admin only.
 * Body: { cpf, name, cib?, imovelRural?, observations?, hasDone? }
 *
 * Validated with the same rules as the form (helpers/new-record). A record
 * with the same CPF/CNPJ and CIB already in the sheet is refused with 409.
 *
 * This is also how "Desfazer" brings a deleted record back, so any copy of it
 * in the trash is removed after answering.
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

    if (trashAvailable()) {
      after(async () => {
        try {
          await removeTrashByRowKey(record.rowKey);
        } catch (error) {
          console.warn('[api/v1/sheet] POST: could not clear the trash for this record', error);
        }
      });
    }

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
 * DELETE /api/v1/sheet — deletes one record's row. Admin only.
 * Body: { cellRange, rowKey }, as for a status change.
 *
 * With Firestore configured, the whole row (imóvel and observações included,
 * which the history does not keep) goes to the trash for 30 days first
 * (repositories/trash.firestore.ts). `trashed` in the answer says whether it
 * did; the deletion itself never depends on it.
 */
export async function DELETE(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = await request.json().catch(() => null);
  if (!isRowTarget(body)) {
    return Response.json({ message: 'cellRange ou rowKey inválido.' }, { status: 400 });
  }

  try {
    // The full row as it is right now. One extra read, on a rare action.
    // No match means the row moved: deleteRecord refuses it below with 409.
    const snapshot = trashAvailable()
      ? (await getSheet()).find(
          (row) => row.cellRange === body.cellRange && row.rowKey === body.rowKey
        )
      : undefined;

    const change = await deleteRecord({ cellRange: body.cellRange, rowKey: body.rowKey });
    recordHistory(toHistoryEntries(guard, 'Exclusão', [change]));

    let trashed = false;
    if (snapshot) {
      try {
        await moveToTrash(snapshot, {
          deletedBy: guard.name?.trim() || '—',
          deletedByEmail: guard.email?.trim() || '',
          rowNumber: change.row,
        });
        trashed = true;
      } catch (error) {
        // The row is gone already; it is still in the daily backup.
        console.error('[api/v1/sheet] DELETE: could not keep the record in the trash', error);
      }
    }

    return Response.json({ cellRange: body.cellRange, deleted: true, trashed });
  } catch (error) {
    console.error('[api/v1/sheet] DELETE failed', error);
    return writeErrorResponse(error, 'Não foi possível excluir o registro.');
  }
}
