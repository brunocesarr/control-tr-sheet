import { requireOperator } from '@/helpers/auth.server';
import { isRowTarget, writeErrorResponse } from '@/helpers/sheet-api';
import { startsLikeFormula } from '@/helpers/new-record';
import { MAX_OBSERVATION_LENGTH, normaliseObservation } from '@/helpers/sheet-observations';
import { updateObservations } from '@/repositories/google.repository';
import { recordHistory, toHistoryEntries } from '@/repositories/history.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PATCH /api/v1/sheet/observations — admins and operators.
 * Body: { cellRange: string; rowKey: string; observations: string }
 *
 * `cellRange` is the row's STATUS reference. The repository derives the
 * OBSERVAÇÕES target from the header row — the column is never client-supplied.
 */
export async function PATCH(request: Request) {
  const guard = await requireOperator();
  if (guard instanceof Response) return guard;

  try {
    const body = (await request.json().catch(() => null)) as {
      cellRange?: unknown;
      rowKey?: unknown;
      observations?: unknown;
    } | null;

    // Same whitelist and identity check as PATCH /api/v1/sheet.
    if (!isRowTarget(body)) {
      return Response.json({ message: 'cellRange ou rowKey inválido.' }, { status: 400 });
    }

    // Absent is not the same as empty: clearing a note sends ''.
    if (body.observations !== undefined && typeof body.observations !== 'string') {
      return Response.json({ message: 'observations deve ser texto.' }, { status: 400 });
    }

    const raw = typeof body.observations === 'string' ? body.observations : '';

    // Reject rather than silently truncate — a caller that exceeds the limit
    // has a bug, and quietly losing the tail is worse than a 400.
    if (raw.length > MAX_OBSERVATION_LENGTH) {
      return Response.json(
        { message: `A observação excede ${MAX_OBSERVATION_LENGTH} caracteres.` },
        { status: 400 }
      );
    }

    // Sheets would store "=…" as a formula, not as the note that was typed.
    if (startsLikeFormula(raw)) {
      return Response.json({ message: 'A observação não pode começar com "=".' }, { status: 400 });
    }

    const result = await updateObservations(
      { cellRange: body.cellRange, rowKey: body.rowKey },
      normaliseObservation(raw)
    );

    if (result.change.before !== result.change.after) {
      recordHistory(toHistoryEntries(guard, 'Observação', [result.change]));
    }

    return Response.json({
      statusCellRange: body.cellRange,
      observationsCellRange: result.cellRange,
      observations: result.observations,
    });
  } catch (error) {
    console.error('[api/v1/sheet/observations] PATCH failed', error);

    /**
     * A missing OBSERVAÇÕES column is a configuration problem the user can
     * actually fix, so surface that one case. Everything else stays generic to
     * avoid leaking sheet ids or service-account emails.
     */
    const isMissingColumn =
      error instanceof Error && error.message.includes('não encontrada na planilha');

    return writeErrorResponse(
      error,
      'Não foi possível salvar a observação.',
      isMissingColumn
        ? Response.json(
            { message: 'A coluna "OBSERVAÇÕES" não foi encontrada na planilha.' },
            { status: 422 }
          )
        : undefined
    );
  }
}
