import 'server-only';

import { serverEnv, type RedisRestConfig } from '@/configs/env.server';

/**
 * Minimal Upstash Redis client over the REST API (plain fetch, no SDK).
 *
 * Shared by the write lock (helpers/write-lock.ts), the sheet cache
 * (repositories/sheet-cache.ts) and the rate limiter (helpers/rate-limit.ts).
 * Each command is one HTTPS round trip; scripts (EVAL) keep multi-step
 * operations atomic in a single trip.
 */

const DEFAULT_TIMEOUT_MS = 3_000;

export type RedisCommand = readonly string[];

export async function runRedis(
  config: RedisRestConfig,
  command: RedisCommand,
  { timeoutMs = DEFAULT_TIMEOUT_MS } = {}
): Promise<unknown> {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const body = (await response.json().catch(() => null)) as {
    result?: unknown;
    error?: string;
  } | null;

  if (!response.ok || !body || typeof body.error === 'string') {
    throw new Error(`Redis respondeu ${response.status}${body?.error ? `: ${body.error}` : ''}`);
  }
  return body.result;
}

/**
 * The configured backend, or null when none is set. Throws when only half of
 * the URL/token pair is set (env.server.ts): write paths must surface that.
 */
export function redisConfig(): RedisRestConfig | null {
  return serverEnv.redisRest ?? null;
}

/**
 * Same as redisConfig, but a misconfiguration reads as "not configured".
 * For optional features (cache, rate limit) that must never break a request.
 */
export function safeRedisConfig(): RedisRestConfig | null {
  try {
    return redisConfig();
  } catch {
    return null;
  }
}
