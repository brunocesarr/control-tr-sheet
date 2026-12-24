import 'server-only';

import { randomUUID } from 'node:crypto';

import { serverEnv, type RedisRestConfig } from '@/configs/env.server';
import { WriteLockUnavailableError } from '@/helpers/write-lock-errors';

/**
 * Cross-instance mutual exclusion for spreadsheet writes.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 * google.repository serialises writes with an in-memory promise chain. That
 * only orders writes INSIDE one function instance. Vercel runs several
 * instances in parallel, so two of them could both pass assertRowIdentity()
 * and interleave their read → check → write sequences. Holding this lock for
 * the whole sequence makes it exclusive among every writer of this app.
 *
 * People editing the sheet directly in Google Sheets are outside any lock;
 * assertRowIdentity() remains the protection against that.
 *
 * ── How ─────────────────────────────────────────────────────────────────────
 * Classic single-node Redis lock over the Upstash REST API (plain fetch, no
 * SDK dependency):
 *   acquire: SET key <random token> NX PX <ttl>
 *   release: EVAL — delete only if the value is still OUR token, so a lock
 *            that expired and was re-acquired by someone else is never freed
 *            by us.
 *
 * ── Failure policy ──────────────────────────────────────────────────────────
 *   • Backend not configured → run the task anyway (per-instance ordering
 *     only, same as before) and warn once in production.
 *   • Backend configured but unreachable → FAIL CLOSED. Refusing a write is
 *     recoverable (the user retries); a corrupted sheet is not.
 */

/** Longest a lock can outlive a crashed holder. Far above a 500-row bulk write. */
const LOCK_TTL_MS = 60_000;
/** Longest a request waits for the lock before answering 503. */
const ACQUIRE_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 3_000;
const RETRY_MIN_MS = 75;
const RETRY_MAX_MS = 750;

const KEY_PREFIX = 'control-tr-sheet:lock:';

const RELEASE_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

type RedisCommand = readonly string[];

async function runRedis(config: RedisRestConfig, command: RedisCommand): Promise<unknown> {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let warnedMissingBackend = false;
function warnMissingBackendOnce(): void {
  if (warnedMissingBackend || process.env.NODE_ENV !== 'production') return;
  warnedMissingBackend = true;
  console.warn(
    '[write-lock] UPSTASH_REDIS_REST_URL/TOKEN (or KV_REST_API_URL/TOKEN) not set: ' +
      'spreadsheet writes are serialised per instance only. Concurrent instances rely ' +
      'solely on the row identity check.'
  );
}

async function acquire(config: RedisRestConfig, key: string, token: string): Promise<void> {
  const deadline = Date.now() + ACQUIRE_TIMEOUT_MS;
  let delay = RETRY_MIN_MS;

  for (;;) {
    let result: unknown;
    try {
      result = await runRedis(config, ['SET', key, token, 'NX', 'PX', String(LOCK_TTL_MS)]);
    } catch (error) {
      throw new WriteLockUnavailableError('backend', { cause: error });
    }

    if (result === 'OK') return;

    if (Date.now() + delay > deadline) throw new WriteLockUnavailableError('timeout');

    // Jitter so instances that queued together do not retry in lockstep.
    await sleep(delay + Math.floor(Math.random() * delay));
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  }
}

async function release(config: RedisRestConfig, key: string, token: string): Promise<void> {
  try {
    await runRedis(config, ['EVAL', RELEASE_SCRIPT, '1', key, token]);
  } catch (error) {
    // Not fatal: the TTL frees the lock. Logged because a pattern of these
    // means writes are waiting up to LOCK_TTL_MS for nothing.
    console.warn('[write-lock] release failed; lock will expire via TTL.', error);
  }
}

/**
 * Runs `task` while holding the named lock across all instances.
 * Throws WriteLockUnavailableError (→ 503) when the lock cannot be obtained.
 */
export async function withWriteLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  const config = serverEnv.redisRest ?? null;
  if (!config) {
    warnMissingBackendOnce();
    return task();
  }

  const key = `${KEY_PREFIX}${name}`;
  const token = randomUUID();

  await acquire(config, key, token);
  try {
    return await task();
  } finally {
    await release(config, key, token);
  }
}
