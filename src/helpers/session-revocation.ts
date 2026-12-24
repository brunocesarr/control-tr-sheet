import 'server-only';

import { createHash } from 'node:crypto';

import { serverEnv } from '@/configs/env.server';
import type { SessionClaims } from '@/helpers/jwt';
import { runRedis, safeRedisConfig } from '@/helpers/redis-rest';

/**
 * Server-side session revocation, in Redis.
 *
 * A session cookie is a signed token: without this, it stays valid until it
 * expires (SESSION_TTL_SECONDS) even after "Sair", or for up to a minute
 * after a block (until the users tab is read again). Two lists close that:
 *
 *   session  → one token, by sessionId, on sign-out. Kept until the token
 *              would have expired anyway.
 *   user     → every token of one e-mail issued up to a moment ("not
 *              before"), when an admin blocks, removes or resets the
 *              password of someone. Kept for SESSION_TTL_SECONDS, the longest
 *              a token can live. A new sign-in is issued after it, so it
 *              passes. Nothing is cleared on unblock: that would bring the
 *              old (maybe stolen) cookies back to life.
 *
 * Checked by reconcileSession on every authorised request. Without Redis the
 * feature is off (as before). With Redis unreachable the check answers
 * 'unknown': reads go on with the signed claims, writes are refused.
 *
 * Keys hold hashes, never the e-mail.
 */

const SESSION_PREFIX = 'control-tr-sheet:revoked:session:';
const USER_PREFIX = 'control-tr-sheet:revoked:user:';
/** Every authorised request waits on this: keep it short. */
const CHECK_TIMEOUT_MS = 1_000;
/** Clock skew between instances. */
const MARGIN_SECONDS = 60;

const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 32);
const sessionKey = (sessionId: string) => `${SESSION_PREFIX}${digest(sessionId)}`;
const userKey = (email: string) => `${USER_PREFIX}${digest(email.trim().toLowerCase())}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

let warned = false;
function warnOnce(message: string, error: unknown): void {
  if (warned) return;
  warned = true;
  console.warn(message, error);
}

export type RevocationCheck = boolean | 'unknown';

/** True when this token was revoked; 'unknown' when Redis could not be asked. */
export async function isSessionRevoked(claims: SessionClaims): Promise<RevocationCheck> {
  const config = safeRedisConfig();
  if (!config) return false;

  const keys = [sessionKey(claims.sessionId)];
  if (claims.email) keys.push(userKey(claims.email));

  try {
    const reply = await runRedis(config, ['MGET', ...keys], { timeoutMs: CHECK_TIMEOUT_MS });
    const [session, notBefore] = Array.isArray(reply) ? reply : [];
    if (session !== null && session !== undefined) return true;
    if (notBefore === null || notBefore === undefined) return false;
    // A token without iat cannot prove it is newer: treat it as revoked.
    return typeof claims.iat !== 'number' || claims.iat <= Number(notBefore);
  } catch (error) {
    warnOnce('[session-revocation] Redis unavailable; sessions cannot be checked.', error);
    return 'unknown';
  }
}

/** Revokes one token (sign-out). Never throws; false when it could not. */
export async function revokeSession(claims: SessionClaims): Promise<boolean> {
  const config = safeRedisConfig();
  if (!config) return false;

  const expiresAt = claims.exp ?? nowSeconds() + serverEnv.sessionTtlSeconds;
  const ttl = expiresAt - nowSeconds() + MARGIN_SECONDS;
  if (ttl <= 0) return true;

  try {
    await runRedis(config, ['SET', sessionKey(claims.sessionId), '1', 'EX', String(ttl)]);
    return true;
  } catch (error) {
    console.error('[session-revocation] could not revoke the session', error);
    return false;
  }
}

/** Revokes every token of this e-mail issued up to now. Never throws. */
export async function revokeUserSessions(email: string): Promise<boolean> {
  const config = safeRedisConfig();
  if (!config || !email.trim()) return false;

  const ttl = serverEnv.sessionTtlSeconds + MARGIN_SECONDS;
  try {
    await runRedis(config, ['SET', userKey(email), String(nowSeconds()), 'EX', String(ttl)]);
    return true;
  } catch (error) {
    console.error('[session-revocation] could not revoke the sessions of a user', error);
    return false;
  }
}
