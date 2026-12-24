import 'server-only';

import { fetchUserAccess } from '@/helpers/user-access';
import { signSessionToken, type SessionClaims } from '@/helpers/jwt';
import { sessionRoleFromAccess, sessionRoleOfClaims } from '@/helpers/roles';
import { isSessionRevoked } from '@/helpers/session-revocation';

/**
 * Reconciles verified session claims with the user's CURRENT access in the
 * "Usuários" tab (user-access.ts) and with the revocation list
 * (session-revocation.ts). Transport-agnostic: proxy.ts applies the result to
 * a NextResponse, auth.server.ts to next/headers cookies().
 *
 *   unchanged  → claims still match the sheet.
 *   unverified → the sheet or the revocation list gave no definitive answer
 *                (read failed, quota exhausted, Redis down). The signed claims
 *                are returned so READS keep working during an outage, but they
 *                may be stale. Callers that WRITE must refuse this state —
 *                proxy.ts answers 503 for every state-changing /api/v1 request.
 *   updated    → role changed (admin, operator or user): use the new claims
 *                and re-issue the cookie. The new token keeps the ORIGINAL
 *                expiry, so a role change never extends a session.
 *   revoked    → signed out, e-mail removed or marked inactive, or every
 *                session of the user revoked by an admin: treat as signed out.
 */
export type ReconciledSession =
  | { state: 'unchanged'; claims: SessionClaims }
  | { state: 'unverified'; claims: SessionClaims }
  | { state: 'updated'; claims: SessionClaims; token: string; expiresAt: Date }
  | { state: 'revoked' };

export async function reconcileSession(claims: SessionClaims): Promise<ReconciledSession> {
  const [access, revoked] = await Promise.all([
    fetchUserAccess(claims.email),
    isSessionRevoked(claims),
  ]);

  // A definite "revoked" wins even when the sheet could not be read.
  if (revoked === true) return { state: 'revoked' };
  if (access === 'unknown' || revoked === 'unknown') return { state: 'unverified', claims };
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
