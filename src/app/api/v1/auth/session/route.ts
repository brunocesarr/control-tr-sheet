import { randomUUID } from 'node:crypto';

import { cookies } from 'next/headers';

import { SESSION_COOKIE_NAME } from '@/configs/local-storage-keys';
import { getAuthorisedClaims, getSessionClaims, jsonError } from '@/helpers/auth.server';
import { verifyFirebaseIdToken } from '@/helpers/firebase-token';
import { expiredSessionCookieOptions, sessionCookieOptions, signSessionToken } from '@/helpers/jwt';
import { sessionRoleFromAccess, sessionRoleOfClaims } from '@/helpers/roles';
import { revokeSession } from '@/helpers/session-revocation';
import { fetchUserAccess } from '@/helpers/user-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Shown on the login screen as is. */
const ACCESS_DENIED_MESSAGE = 'Seu acesso ao painel não está liberado. Fale com o administrador.';

/**
 * GET /api/v1/auth/session
 *
 * Reports whether the httpOnly cookie is valid, for whom, with which role,
 * and until when. The browser cannot read the cookie itself, and this is what
 * AuthProvider builds the signed-in user from, so page loads need no call to
 * Firebase. Returns no secrets.
 *
 * The role is reconciled with the "Usuários" tab (getAuthorisedClaims), so
 * the UI sees a role change within ~1 minute, and a removed, blocked or
 * revoked user is reported as signed out.
 */
export async function GET() {
  const claims = await getAuthorisedClaims();
  if (!claims) {
    return Response.json({ authenticated: false }, { headers: NO_STORE });
  }

  return Response.json(
    {
      authenticated: true,
      userId: claims.sub,
      email: claims.email ?? '',
      name: claims.name ?? '',
      isAdmin: claims.isAdmin,
      role: sessionRoleOfClaims(claims),
      expiresAt: claims.exp ? new Date(claims.exp * 1000).toISOString() : undefined,
    },
    { headers: NO_STORE }
  );
}

/**
 * POST /api/v1/auth/session  { idToken }
 *
 * Exchanges a Firebase ID token (from `user.getIdToken()` in the browser) for
 * our own httpOnly session cookie.
 *
 * Two checks, both server-side:
 *   1. The token is genuine (verifyFirebaseIdToken): proves who this is.
 *   2. The e-mail is allowed in the "Usuários" tab (fetchUserAccess): decides
 *      whether they may enter, and as what. A Firebase account alone grants
 *      nothing. If the sheet cannot be read, no new session is opened.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { idToken?: unknown } | null;
    const idToken = body?.idToken;
    if (typeof idToken !== 'string' || idToken.length === 0) {
      return jsonError('Missing Firebase ID token.', 400);
    }

    const identity = await verifyFirebaseIdToken(idToken);
    if (!identity) return jsonError('Invalid or expired Firebase ID token.', 401);

    const access = await fetchUserAccess(identity.email);
    if (access === 'unknown') {
      return jsonError(
        'Não foi possível conferir seu acesso agora. Tente novamente em instantes.',
        503
      );
    }
    if (!access.active) return jsonError(ACCESS_DENIED_MESSAGE, 403);

    const role = sessionRoleFromAccess(access);
    const { token, expiresAt } = await signSessionToken({
      userId: identity.uid,
      sessionId: randomUUID(),
      isAdmin: access.isAdmin,
      role,
      email: identity.email,
      name: identity.name,
    });

    const store = await cookies();
    store.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));

    return Response.json(
      {
        user: {
          id: identity.uid,
          name: identity.name ?? '',
          email: identity.email,
        },
        isAdmin: access.isAdmin,
        role,
        expiresAt: expiresAt.toISOString(),
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error('[auth/session] POST failed', error);
    return jsonError('Could not establish session.', 500);
  }
}

/**
 * DELETE /api/v1/auth/session — logout.
 *
 * Revokes the token on the server (session-revocation.ts), so a copy of the
 * cookie stops working too, then clears it. Revocation is best effort: the
 * cookie is cleared either way.
 */
export async function DELETE() {
  const claims = await getSessionClaims();
  if (claims) await revokeSession(claims);

  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, '', expiredSessionCookieOptions());
  return Response.json({ message: 'Session cleared.' });
}
