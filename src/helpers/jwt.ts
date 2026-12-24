/**
 * Session token signing + verification using `jose`.
 *
 * Why jose and not jwt-simple / jwt-decode:
 *   • jose runs in every Next.js runtime (Node for proxy.ts and route
 *     handlers in Next 16), so the proxy can verify signatures.
 *   • jwt-decode does NOT verify — it only base64-decodes. Trusting its
 *     output for authorisation lets anyone forge `isAdmin: true`.
 *
 * This module is server-only. The browser never sees the secret and never
 * needs to read the token (the cookie is httpOnly).
 */
import 'server-only';

import { SignJWT, jwtVerify, type JWTPayload } from 'jose';

import { serverEnv } from '@/configs/env.server';

const ISSUER = 'control-tr-sheet';
const AUDIENCE = 'control-tr-sheet:web';
const ALGORITHM = 'HS256';

export interface SessionClaims extends JWTPayload {
  /** Firebase uid. */
  sub: string;
  /** Opaque id of this sign-in, for correlating logs. */
  sessionId: string;
  /**
   * Role at signing time. Authorisation decisions re-check it against the
   * "Usuários" tab (see session-access.ts), so a stale value lasts ~1 minute,
   * not the whole session.
   */
  isAdmin: boolean;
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
  email?: string;
  name?: string;
  /**
   * Keep this expiry instead of starting a new TTL. Used when re-issuing a
   * token after a role change: that must never extend the session. Capped at
   * the normal TTL.
   */
  expiresAt?: Date;
}): Promise<{ token: string; expiresAt: Date }> {
  const ttl = serverEnv.sessionTtlSeconds;
  const issuedAt = Math.floor(Date.now() / 1000);
  const requested = input.expiresAt ? Math.floor(input.expiresAt.getTime() / 1000) : null;
  const expiresAt = requested !== null ? Math.min(requested, issuedAt + ttl) : issuedAt + ttl;

  const token = await new SignJWT({
    sessionId: input.sessionId,
    isAdmin: input.isAdmin,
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

/**
 * Verifies signature, issuer, audience and expiry.
 * Returns null on ANY failure — callers must treat null as unauthenticated.
 */
export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionClaims | null> {
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: [ALGORITHM], // pin the alg — blocks `alg: none` downgrades
      issuer: ISSUER,
      audience: AUDIENCE,
      clockTolerance: 5,
    });

    if (typeof payload.sub !== 'string' || typeof payload.sessionId !== 'string') {
      return null;
    }

    return {
      ...payload,
      sub: payload.sub,
      sessionId: payload.sessionId,
      isAdmin: payload.isAdmin === true,
    } as SessionClaims;
  } catch {
    // Expired, tampered, wrong secret, malformed — all identical to us.
    return null;
  }
}

export const sessionCookieOptions = (expiresAt: Date) =>
  ({
    httpOnly: true, // ← unreadable by any script on the page
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  }) satisfies Partial<Record<string, unknown>>;

/** Same attributes as sessionCookieOptions, so the browser matches and drops the cookie. */
export const expiredSessionCookieOptions = () =>
  ({
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  }) satisfies Partial<Record<string, unknown>>;
