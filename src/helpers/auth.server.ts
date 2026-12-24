import 'server-only';

import { cookies } from 'next/headers';

import { SESSION_COOKIE_NAME } from '@/configs/local-storage-keys';
import {
  expiredSessionCookieOptions,
  sessionCookieOptions,
  verifySessionToken,
  type SessionClaims,
} from '@/helpers/jwt';
import { canOperate, sessionRoleOfClaims } from '@/helpers/roles';
import { reconcileSession } from '@/helpers/session-access';

/**
 * Signature check ONLY. The role it returns may be up to a session old.
 * Fine for display; for authorisation use getAuthorisedClaims / requireAdmin
 * / requireOperator.
 */
export async function getSessionClaims(): Promise<SessionClaims | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

/**
 * Cookies are writable in Route Handlers and Server Actions, but not while a
 * Server Component renders. Syncing the cookie is an optimisation (the next
 * request would reconcile again), so it must never break the caller.
 */
function trySync(apply: () => void): void {
  try {
    apply();
  } catch {
    /* read-only cookie context — ignore */
  }
}

/**
 * Signature check + the user's CURRENT access from the "Usuários" tab
 * (cached ~60 s). Re-issues the cookie when the role changed and clears it
 * when the user was removed or blocked. Falls back to the signed claims when
 * the sheet gives no definitive answer (see user-access.ts).
 */
export async function getAuthorisedClaims(): Promise<SessionClaims | null> {
  const claims = await getSessionClaims();
  if (!claims) return null;

  const session = await reconcileSession(claims);
  const store = await cookies();

  if (session.state === 'revoked') {
    trySync(() => store.set(SESSION_COOKIE_NAME, '', expiredSessionCookieOptions()));
    return null;
  }

  if (session.state === 'updated') {
    trySync(() =>
      store.set(SESSION_COOKIE_NAME, session.token, sessionCookieOptions(session.expiresAt))
    );
  }

  return session.claims;
}

export function jsonError(message: string, status: number): Response {
  return Response.json({ message }, { status });
}

/**
 * Route-handler guard. Returns claims on success, or a ready-to-return
 * Response on failure.
 *
 *   const guard = await requireAdmin();
 *   if (guard instanceof Response) return guard;
 *   // guard.sub, guard.isAdmin ...
 */
export async function requireAdmin(): Promise<SessionClaims | Response> {
  const claims = await getAuthorisedClaims();
  if (!claims) return jsonError('Unauthorized', 401);
  if (!claims.isAdmin) return jsonError('Forbidden', 403);
  return claims;
}

/**
 * Admins and operators: reading the list and the history, marking
 * deliveries and editing observations (helpers/roles.ts).
 */
export async function requireOperator(): Promise<SessionClaims | Response> {
  const claims = await getAuthorisedClaims();
  if (!claims) return jsonError('Unauthorized', 401);
  if (!canOperate(sessionRoleOfClaims(claims))) return jsonError('Forbidden', 403);
  return claims;
}

export async function requireUser(): Promise<SessionClaims | Response> {
  const claims = await getAuthorisedClaims();
  if (!claims) return jsonError('Unauthorized', 401);
  return claims;
}
