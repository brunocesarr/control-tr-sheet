import 'server-only';

import { createHash } from 'node:crypto';

import { serverEnv } from '@/configs/env.server';
import { runRedis, safeRedisConfig } from '@/helpers/redis-rest';
import { readWriteRevision, toRevision, writeRevisionKey } from '@/helpers/write-lock';

/**
 * Shared, revision-checked cache of the ITR list.
 *
 * Every GET /api/v1/sheet used to read the whole sheet, and the service
 * account shares one Sheets read quota (~60/min per user per project) across
 * every admin and every instance. With the cache on, a read costs one Redis
 * round trip while nothing changed.
 *
 * Freshness:
 *   • Writes made by this app move the write revision (helpers/write-lock.ts)
 *     before the request answers, so the next read never serves the old rows.
 *   • Edits made directly in Google Sheets do not move it: they show up when
 *     the entry expires (SHEET_CACHE_TTL_SECONDS). Writes are still safe in
 *     between — assertRowIdentity() refuses a row that moved.
 *
 * OFF by default. The cached value contains CPF/CNPJ and names, so turning it
 * on stores personal data, briefly, at the Redis provider (Upstash). Enable
 * only once that is acceptable under the project's LGPD assessment.
 */

const CACHE_PREFIX = 'control-tr-sheet:cache:sheet:';
const MAX_TTL_SECONDS = 300;
/** Stay under Upstash's request size limit with room to spare. */
const MAX_CACHED_BYTES = 900_000;

/**
 * Must match the lock name in google.repository.ts → serialiseWrite():
 * `sheet:${serverEnv.googleSheetId}`. If one changes, change both.
 */
export function sheetLockName(): string {
  return `sheet:${serverEnv.googleSheetId}`;
}

/** 0 (off) unless SHEET_CACHE_TTL_SECONDS is a positive integer; capped at 300. */
export function sheetCacheTtlSeconds(
  raw: string | undefined = process.env.SHEET_CACHE_TTL_SECONDS
): number {
  const value = Number(raw ?? 0);
  return Number.isInteger(value) && value > 0 ? Math.min(value, MAX_TTL_SECONDS) : 0;
}

/** Hashed so the sheet id never appears in Redis key listings. */
function cacheKey(): string {
  const digest = createHash('sha256')
    .update(`${serverEnv.googleSheetId}|${serverEnv.googleSheetTabName}`)
    .digest('hex')
    .slice(0, 16);
  return `${CACHE_PREFIX}${digest}`;
}

const warned = new Set<string>();
function warnOnce(message: string, error?: unknown): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message, error ?? '');
}

interface CachedSheet<T> {
  revision: number;
  rows: T;
}

function parseCached<T>(raw: unknown): CachedSheet<T> | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedSheet<T>>;
    return typeof parsed.revision === 'number' && parsed.rows !== undefined
      ? { revision: parsed.revision, rows: parsed.rows }
      : null;
  } catch {
    return null;
  }
}

/**
 * Returns the cached rows while the write revision is unchanged; otherwise
 * calls `load` and caches the result under the revision read BEFORE loading.
 *
 * That ordering is what makes races harmless: a write landing during `load`
 * moves the revision past the one stored, so the next read reloads instead of
 * trusting rows that may predate the write.
 *
 * Any Redis failure falls back to `load`: the cache can only ever save reads,
 * never fail one.
 */
export async function readSheetCached<T>(load: () => Promise<T>): Promise<T> {
  const ttl = sheetCacheTtlSeconds();
  const config = ttl > 0 ? safeRedisConfig() : null;
  if (!config) return load();

  const key = cacheKey();
  let revision: number;
  try {
    const reply = await runRedis(config, ['MGET', writeRevisionKey(sheetLockName()), key]);
    const [rawRevision, rawCached] = Array.isArray(reply) ? reply : [];
    revision = toRevision(rawRevision);
    const cached = parseCached<T>(rawCached);
    if (cached && cached.revision === revision) return cached.rows;
  } catch (error) {
    warnOnce('[sheet-cache] Redis read failed; reading the sheet directly.', error);
    return load();
  }

  const rows = await load();

  const payload = JSON.stringify({ revision, rows } satisfies CachedSheet<T>);
  if (Buffer.byteLength(payload) > MAX_CACHED_BYTES) {
    warnOnce('[sheet-cache] sheet too large to cache; every read goes to Google Sheets.');
    return rows;
  }
  try {
    await runRedis(config, ['SET', key, payload, 'EX', String(ttl)]);
  } catch (error) {
    warnOnce('[sheet-cache] Redis write failed; the next read will load again.', error);
  }
  return rows;
}

/**
 * The sheet's write revision for GET /api/v1/sheet/revision, or null when
 * there is no Redis backend (then the client does not poll).
 */
export function readSheetRevision(): Promise<number | null> {
  return readWriteRevision(sheetLockName());
}
