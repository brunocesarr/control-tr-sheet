import 'server-only';

import { fetchUserAccess } from '@/helpers/user-access';
import { signSessionToken, type SessionClaims } from '@/helpers/jwt';
import { sessionRoleFromAccess, sessionRoleOfClaims } from '@/helpers/roles';

/**
 * Reconciles verified session claims with the user's CURRENT access in the
 * "Usuários" tab (user-access.ts). Transport-agnostic: proxy.ts applies the
 * result to a NextResponse, auth.server.ts to next/headers cookies().
 *
 *   unchanged  → claims still match the sheet.
 *   unverified → the sheet gave no definitive answer (read failed or quota
 *                exhausted). The signed claims are returned so READS keep
 *                working during an outage, but they may be stale: someone
 *                blocked a minute ago would still look active. Callers that
 *                WRITE must refuse this state — proxy.ts answers 503 for
 *                every state-changing /api/v1 request.
 *   updated    → role changed (admin, operator or user): use the new claims
 *                and re-issue the cookie. The new token keeps the ORIGINAL
 *                expiry, so a role change never extends a session.
 *   revoked    → e-mail removed or marked inactive: treat as signed out.
 */
export type ReconciledSession =
  | { state: 'unchanged'; claims: SessionClaims }
  | { state: 'unverified'; claims: SessionClaims }
  | { state: 'updated'; claims: SessionClaims; token: string; expiresAt: Date }
  | { state: 'revoked' };

export async function reconcileSession(claims: SessionClaims): Promise<ReconciledSession> {
  const access = await fetchUserAccess(claims.email);

  if (access === 'unknown') return { state: 'unverified', claims };
  if (!access.active) return { state: 'revoked' };

  const role = sessionRoleFromAccess(access);
  if (role === sessionRoleOfClaims(claims)) return { state: 'unchanged', claims };

  const { token, expiresAt } = await signSessionToken({
    userId: claims.sub,
    sessionId: claims.sessionId,
    isAdmin: access.isAdmin,
    role,
    email: claims.email,
    name: claims.name,
    expiresAt: claims.exp ? new Date(claims.exp * 1000) : undefined,
  });

  return {
    state: 'updated',
    claims: { ...claims, isAdmin: access.isAdmin, role },
    token,
    expiresAt,
  };
}
