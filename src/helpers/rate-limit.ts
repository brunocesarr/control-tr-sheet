import 'server-only';

import { createHash } from 'node:crypto';

import { runRedis, safeRedisConfig } from '@/helpers/redis-rest';

/**
 * Fixed-window rate limiting, shared across instances through Redis.
 *
 * One EVAL per check: INCR the window's counter and set its expiry on the
 * first hit, atomically. Without Redis (or when it is slow or down) it falls
 * back to a per-instance counter: weaker, but a limiter must never be the
 * reason a request fails. It is abuse protection, not an authorisation check.
 *
 * Identities (IP, uid) are hashed before reaching Redis.
 */

export interface RateLimitRule {
  readonly name: string;
  readonly limit: number;
  readonly windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const KEY_PREFIX = 'control-tr-sheet:rl:';
/** A limiter sits in front of every write: never wait long for it. */
const REDIS_TIMEOUT_MS = 1_000;
const MAX_MEMORY_KEYS = 5_000;

/** KEYS[1] = counter, ARGV[1] = window in seconds → { count, ttl }. */
const SCRIPT =
  'local count = redis.call("incr", KEYS[1]) ' +
  'if count == 1 then redis.call("expire", KEYS[1], ARGV[1]) end ' +
  'return {count, redis.call("ttl", KEYS[1])}';

const memory = new Map<string, { count: number; resetAt: number }>();

let warned = false;
function warnOnce(error: unknown): void {
  if (warned) return;
  warned = true;
  console.warn('[rate-limit] Redis unavailable; limiting per instance only.', error);
}

export function hashIdentity(identity: string): string {
  return createHash('sha256').update(identity).digest('hex').slice(0, 24);
}

function toResult(rule: RateLimitRule, count: number, retryAfterSeconds: number): RateLimitResult {
  return {
    allowed: count <= rule.limit,
    remaining: Math.max(rule.limit - count, 0),
    retryAfterSeconds: Math.max(Math.ceil(retryAfterSeconds), 1),
  };
}

function consumeInMemory(rule: RateLimitRule, key: string, now = Date.now()): RateLimitResult {
  let entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    if (memory.size >= MAX_MEMORY_KEYS) memory.clear();
    entry = { count: 0, resetAt: now + rule.windowSeconds * 1000 };
    memory.set(key, entry);
  }
  entry.count += 1;
  return toResult(rule, entry.count, (entry.resetAt - now) / 1000);
}

/** Counts one hit of `identity` against `rule`. */
export async function consumeRateLimit(
  rule: RateLimitRule,
  identity: string
): Promise<RateLimitResult> {
  const key = `${KEY_PREFIX}${rule.name}:${hashIdentity(identity)}`;
  const config = safeRedisConfig();

  if (config) {
    try {
      const reply = await runRedis(config, ['EVAL', SCRIPT, '1', key, String(rule.windowSeconds)], {
        timeoutMs: REDIS_TIMEOUT_MS,
      });
      if (Array.isArray(reply)) {
        const count = Number(reply[0]);
        const ttl = Number(reply[1]);
        if (Number.isFinite(count)) {
          return toResult(rule, count, ttl > 0 ? ttl : rule.windowSeconds);
        }
      }
    } catch (error) {
      warnOnce(error);
    }
  }

  return consumeInMemory(rule, key);
}

/** Tests only. */
export function resetRateLimitMemory(): void {
  memory.clear();
  warned = false;
}
