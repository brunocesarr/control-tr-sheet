import { jsonError, requireAdmin } from '@/helpers/auth.server';
import { normaliseNewRecord, startsLikeFormula } from '@/helpers/new-record';
import { writeErrorResponse } from '@/helpers/sheet-api';
import { appendRecord, DuplicateRecordError } from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';
import {
  TRASH_ID_PATTERN,
  TRASH_RETENTION_DAYS,
  getTrashItem,
  listTrash,
  removeFromTrash,
  trashAvailable,
  type TrashItem,
} from '@/repositories/trash.firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** What the screen needs; the deleter's e-mail and the rowKey stay server-side. */
function toPublic(item: TrashItem) {
  return {
    id: item.id,
    deletedAt: item.deletedAt,
    deletedBy: item.deletedBy,
    row: item.row,
    cpf: item.cpf,
    name: item.name,
    cib: item.cib,
    imovelRural: item.imovelRural,
    observations: item.observations,
    hasDone: item.hasDone,
  };
}

/** Best effort: a stale entry left behind is refused again as a duplicate. */
async function dropFromTrash(id: string): Promise<void> {
  try {
    await removeFromTrash(id);
  } catch (error) {
    console.error('[api/v1/trash] could not remove the entry from the trash', error);
  }
}

/** GET /api/v1/trash → { enabled, retentionDays, items } — admin only. */
export async function GET() {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  if (!trashAvailable()) {
    return Response.json(
      { enabled: false, retentionDays: TRASH_RETENTION_DAYS, items: [] },
      { headers: NO_STORE }
    );
  }

  try {
    const items = await listTrash();
    return Response.json(
      { enabled: true, retentionDays: TRASH_RETENTION_DAYS, items: items.map(toPublic) },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error('[api/v1/trash] GET failed', error);
    return jsonError('Não foi possível carregar a lixeira.', 500);
  }
}

/**
 * POST /api/v1/trash { id } — puts a deleted record back, at the end of the
 * sheet (same path as "Novo registro", so CPF/CNPJ + CIB duplicates are
 * refused with 409). Admin only.
 *
 * The data came from the sheet itself, so the document is not re-validated:
 * a record with an invalid CPF comes back as it was, and the list still
 * flags it. Only a value that would turn into a formula is refused.
 *
 * A record already back in the sheet (restored by "Desfazer" or typed again)
 * answers 409 and leaves the trash, so it is not offered again.
 *
 * The delivery date is not carried over: a delivered record comes back
 * delivered, with the date the sheet stamps now.
 */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!TRASH_ID_PATTERN.test(id)) return jsonError('id inválido.', 400);

  if (!trashAvailable()) {
    return jsonError('A lixeira precisa da conta de serviço do Firebase.', 503);
  }

  try {
    const item = await getTrashItem(id);
    if (!item) return jsonError('Este registro não está mais na lixeira.', 404);

    const input = normaliseNewRecord({
      cpf: item.cpf,
      name: item.name,
      cib: item.cib,
      imovelRural: item.imovelRural,
      observations: item.observations,
      hasDone: item.hasDone,
    });
    if (!input.name) return jsonError('O registro não tem nome; inclua-o manualmente.', 422);
    if ([input.name, input.imovelRural, input.observations].some(startsLikeFormula)) {
      return jsonError('O registro tem um campo começando com "="; inclua-o manualmente.', 422);
    }

    const { record, change } = await appendRecord(input);
    recordHistory(toHistoryEntries(guard, 'Inclusão', [change]));
    await dropFromTrash(id);

    return Response.json(record, { status: 201 });
  } catch (error) {
    if (error instanceof DuplicateRecordError) {
      await dropFromTrash(id);
      return Response.json(
        {
          message: `Este registro já está na planilha (linha ${error.row}). Ele saiu da lixeira.`,
          code: 'duplicate',
        },
        { status: 409 }
      );
    }
    console.error('[api/v1/trash] POST failed', error);
    return writeErrorResponse(error, 'Não foi possível restaurar o registro.');
  }
}
