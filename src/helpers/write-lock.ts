import 'server-only';

import { randomUUID } from 'node:crypto';

import type { RedisRestConfig } from '@/configs/env.server';
import { redisConfig, runRedis } from '@/helpers/redis-rest';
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
 * Classic single-node Redis lock over the Upstash REST API:
 *   acquire: SET key <random token> NX PX <ttl>
 *   release: EVAL — delete only if the value is still OUR token, so a lock
 *            that expired and was re-acquired by someone else is never freed
 *            by us.
 *
 * ── Write revision ──────────────────────────────────────────────────────────
 * The release script also INCRs a revision counter per lock name, in the same
 * round trip. Every write made by this app under lock "X" therefore moves
 * revision "X", which lets readers know cheaply that their copy is stale
 * (repositories/sheet-cache.ts, GET /api/v1/sheet/revision). It is bumped
 * even when the task threw: a failed task may have written part of its cells.
 * Edits made directly in Google Sheets do NOT move it.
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
const RETRY_MIN_MS = 75;
const RETRY_MAX_MS = 750;

const KEY_PREFIX = 'control-tr-sheet:lock:';
const REVISION_PREFIX = 'control-tr-sheet:rev:';

/** KEYS[1] = lock, KEYS[2] = revision, ARGV[1] = our token. */
const RELEASE_SCRIPT =
  'redis.call("incr", KEYS[2]) ' +
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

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

/** Redis key holding the write revision of lock `name`. */
export const writeRevisionKey = (name: string): string => `${REVISION_PREFIX}${name}`;

/** A Redis reply → a non-negative revision (missing key → 0). */
export function toRevision(value: unknown): number {
  const revision = Number(value ?? 0);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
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

async function release(
  config: RedisRestConfig,
  key: string,
  revisionKey: string,
  token: string
): Promise<void> {
  try {
    await runRedis(config, ['EVAL', RELEASE_SCRIPT, '2', key, revisionKey, token]);
  } catch (error) {
    // Not fatal: the TTL frees the lock. Logged because a pattern of these
    // means writes are waiting up to LOCK_TTL_MS for nothing, and readers may
    // keep a cached copy until it expires.
    console.warn('[write-lock] release failed; lock will expire via TTL.', error);
  }
}

/**
 * Runs `task` while holding the named lock across all instances, then moves
 * the lock's write revision.
 * Throws WriteLockUnavailableError (→ 503) when the lock cannot be obtained.
 */
export async function withWriteLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  const config = redisConfig();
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
    await release(config, key, writeRevisionKey(name), token);
  }
}

/**
 * Current write revision of lock `name`, or null without a Redis backend
 * (a per-instance counter would mean nothing to the other instances).
 */
export async function readWriteRevision(name: string): Promise<number | null> {
  const config = redisConfig();
  if (!config) return null;
  return toRevision(await runRedis(config, ['GET', writeRevisionKey(name)]));
}
