import { requireAdmin } from '@/helpers/auth.server';
import { writeErrorResponse } from '@/helpers/sheet-api';
import {
  ArchiveUnavailableError,
  closeSeason,
  saveBackup,
} from '@/repositories/archive.repository';
import { formatHistoryTime, recordHistory } from '@/repositories/history.repository';
import { listSnapshots, type SnapshotKind } from '@/repositories/snapshots.firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Hobby plan ceiling: maxDuration must be 1–60 there.
export const maxDuration = 60;

const KINDS = new Set<SnapshotKind>(['seasons', 'backups']);

function kindOf(raw: string): SnapshotKind | null {
  return KINDS.has(raw as SnapshotKind) ? (raw as SnapshotKind) : null;
}

function archiveError(error: unknown, fallback: string): Response {
  if (error instanceof ArchiveUnavailableError) {
    return Response.json({ message: error.message }, { status: 503 });
  }
  if (error instanceof Error && error.message.startsWith('Já existe uma temporada')) {
    return Response.json({ message: error.message }, { status: 409 });
  }
  return writeErrorResponse(error, fallback);
}

/** GET /api/v1/archive/{seasons|backups} — newest first. */
export async function GET(_request: Request, context: { params: Promise<{ kind: string }> }) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;
  const kind = kindOf((await context.params).kind);
  if (!kind) return Response.json({ message: 'Não encontrado.' }, { status: 404 });

  try {
    return Response.json(await listSnapshots(kind), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[api/v1/archive] GET failed', error);
    return archiveError(error, 'Não foi possível carregar a lista.');
  }
}

/**
 * POST /api/v1/archive/backups — a backup now (replaces today's).
 * POST /api/v1/archive/seasons { label } — closes the season: saves every
 * record as it stands, then marks all as "não entregue".
 */
export async function POST(request: Request, context: { params: Promise<{ kind: string }> }) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;
  const kind = kindOf((await context.params).kind);
  if (!kind) return Response.json({ message: 'Não encontrado.' }, { status: 404 });
  const who = guard.name?.trim() || guard.email || '—';

  try {
    if (kind === 'backups') {
      return Response.json(await saveBackup(who), { status: 201 });
    }

    const body = (await request.json().catch(() => null)) as { label?: unknown } | null;
    const label = typeof body?.label === 'string' ? body.label.trim().replace(/\s+/g, ' ') : '';
    if (label.length < 2 || label.length > 60) {
      return Response.json(
        { message: 'Dê um nome de 2 a 60 caracteres para a temporada.' },
        { status: 400 }
      );
    }

    const { summary, reset } = await closeSeason(label, who);
    recordHistory([
      {
        at: formatHistoryTime(new Date()),
        user: guard.name?.trim() || '—',
        email: guard.email?.trim() || '',
        action: 'Zerar temporada',
        row: null,
        cpf: '',
        name: `${reset} registros`,
        cib: '',
        before: `Temporada "${label}" fechada`,
        after: 'NÃO ENTREGUE',
        rowKey: '',
      },
    ]);
    return Response.json({ ...summary, reset }, { status: 201 });
  } catch (error) {
    console.error('[api/v1/archive] POST failed', error);
    return archiveError(error, 'Não foi possível concluir.');
  }
}
