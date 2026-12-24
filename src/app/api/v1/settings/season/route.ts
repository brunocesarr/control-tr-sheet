import { jsonError, requireAdmin, requireOperator } from '@/helpers/auth.server';
import { normaliseDeadline } from '@/helpers/season-deadline';
import { logEvent } from '@/helpers/server-log';
import {
  readSeasonSettings,
  settingsAvailable,
  writeSeasonDeadline,
  type SeasonSettings,
} from '@/repositories/settings.firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/**
 * /api/v1/settings/season
 *
 *   GET → { override, editable, updatedAt, updatedBy }   admins and operators
 *   PUT { deadline: 'YYYY-MM-DD' | null } → same shape    admin only
 *
 * `override` is the deadline set on screen; null means "use
 * NEXT_PUBLIC_SEASON_DEADLINE", which the browser already knows. A failed
 * read answers 200 with no override, so the countdown falls back to the
 * environment instead of disappearing.
 */

function toResponse(settings: SeasonSettings) {
  return {
    override: settings.deadline,
    editable: settingsAvailable(),
    updatedAt: settings.updatedAt,
    updatedBy: settings.updatedBy,
  };
}

export async function GET() {
  const guard = await requireOperator();
  if (guard instanceof Response) return guard;

  try {
    return Response.json(toResponse(await readSeasonSettings()), { headers: NO_STORE });
  } catch (error) {
    console.error('[api/v1/settings/season] GET failed', error);
    return Response.json(toResponse({ deadline: null, updatedAt: null, updatedBy: null }), {
      headers: NO_STORE,
    });
  }
}

export async function PUT(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = (await request.json().catch(() => null)) as { deadline?: unknown } | null;
  if (!body || !('deadline' in body)) {
    return jsonError('Informe o prazo (AAAA-MM-DD) ou null para usar o padrão.', 400);
  }

  const deadline = body.deadline === null ? null : normaliseDeadline(body.deadline);
  if (body.deadline !== null && deadline === null) {
    return jsonError('Informe uma data válida (AAAA-MM-DD).', 400);
  }

  if (!settingsAvailable()) {
    return jsonError(
      'O prazo editável precisa da conta de serviço do Firebase (FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY).',
      503
    );
  }

  try {
    const saved = await writeSeasonDeadline(deadline, guard.name?.trim() || guard.email || '—');
    // The actor is the uid, as in user-admin: no e-mail in the logs.
    logEvent('info', 'season-settings', { actor: guard.sub, deadline });
    return Response.json(toResponse(saved), { headers: NO_STORE });
  } catch (error) {
    console.error('[api/v1/settings/season] PUT failed', error);
    return jsonError('Não foi possível salvar o prazo.', 500);
  }
}
