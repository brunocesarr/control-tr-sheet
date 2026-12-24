import 'server-only';

import { SignJWT, jwtVerify, type JWTPayload } from 'jose';

import { serverEnv } from '@/configs/env.server';
import { sessionRoleOfClaims, type SessionRole } from '@/helpers/roles';

const ISSUER = 'control-tr-sheet';
const AUDIENCE = 'control-tr-sheet:web';
const ALGORITHM = 'HS256';

export interface SessionClaims extends JWTPayload {
  sub: string;
  sessionId: string;
  isAdmin: boolean;
  /**
   * Always set by verifySessionToken. Claims built by hand (tests) may omit
   * it: read the role through sessionRoleOfClaims, never this field alone.
   */
  role?: SessionRole;
  email?: string;
  name?: string;
}

let cachedKey: Uint8Array | null = null;
function secretKey(): Uint8Array {
  if (!cachedKey) cachedKey = new TextEncoder().encode(serverEnv.jwtSecret);
  return cachedKey;
}

export async function signSessionToken(input: {
  userId: string;
  sessionId: string;
  isAdmin: boolean;
  /** Only 'operator' changes anything: admin always follows isAdmin. */
  role?: SessionRole;
  email?: string;
  name?: string;
  expiresAt?: Date;
}): Promise<{ token: string; expiresAt: Date }> {
  const ttl = serverEnv.sessionTtlSeconds;
  const issuedAt = Math.floor(Date.now() / 1000);
  const requested = input.expiresAt ? Math.floor(input.expiresAt.getTime() / 1000) : null;
  const expiresAt = requested !== null ? Math.min(requested, issuedAt + ttl) : issuedAt + ttl;
  // Kept consistent with the flag, whatever the caller passed.
  const role = sessionRoleOfClaims({ isAdmin: input.isAdmin, role: input.role });

  const token = await new SignJWT({
    sessionId: input.sessionId,
    isAdmin: input.isAdmin,
    role,
    email: input.email,
    name: input.name,
  })
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setSubject(input.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(secretKey());

  return { token, expiresAt: new Date(expiresAt * 1000) };
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionClaims | null> {
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      clockTolerance: 5,
    });

    if (typeof payload.sub !== 'string' || typeof payload.sessionId !== 'string') {
      return null;
    }

    const isAdmin = payload.isAdmin === true;
    return {
      ...payload,
      sub: payload.sub,
      sessionId: payload.sessionId,
      isAdmin,
      // Tokens issued before roles existed have no `role`: derived from the flag.
      role: sessionRoleOfClaims({ isAdmin, role: payload.role }),
    } as SessionClaims;
  } catch {
    return null;
  }
}

export const sessionCookieOptions = (expiresAt: Date) =>
  ({
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  }) satisfies Partial<Record<string, unknown>>;

export const expiredSessionCookieOptions = () =>
  ({
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  }) satisfies Partial<Record<string, unknown>>;
