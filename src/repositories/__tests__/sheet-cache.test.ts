import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runRedis: vi.fn(),
  config: { url: 'https://redis.test', token: 'tkn' } as null | { url: string; token: string },
}));

vi.mock('@/configs/env.server', () => ({
  serverEnv: { googleSheetId: 'sheet-1', googleSheetTabName: 'Lista', redisRest: null },
}));
vi.mock('@/helpers/redis-rest', () => ({
  runRedis: mocks.runRedis,
  redisConfig: () => mocks.config,
  safeRedisConfig: () => mocks.config,
}));

import { readSheetCached, sheetCacheTtlSeconds } from '@/repositories/sheet-cache';

describe('sheetCacheTtlSeconds', () => {
  it('is off unless a positive integer is set, and capped', () => {
    expect(sheetCacheTtlSeconds(undefined)).toBe(0);
    expect(sheetCacheTtlSeconds('0')).toBe(0);
    expect(sheetCacheTtlSeconds('abc')).toBe(0);
    expect(sheetCacheTtlSeconds('1.5')).toBe(0);
    expect(sheetCacheTtlSeconds('30')).toBe(30);
    expect(sheetCacheTtlSeconds('9999')).toBe(300);
  });
});

describe('readSheetCached', () => {
  beforeEach(() => {
    mocks.runRedis.mockReset();
    mocks.config = { url: 'https://redis.test', token: 'tkn' };
    vi.stubEnv('SHEET_CACHE_TTL_SECONDS', '30');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('goes straight to the sheet when the cache is off', async () => {
    vi.stubEnv('SHEET_CACHE_TTL_SECONDS', '0');
    const load = vi.fn(async () => ['a']);

    await expect(readSheetCached(load)).resolves.toEqual(['a']);
    expect(mocks.runRedis).not.toHaveBeenCalled();
  });

  it('goes straight to the sheet without a Redis backend', async () => {
    mocks.config = null;
    const load = vi.fn(async () => ['a']);

    await expect(readSheetCached(load)).resolves.toEqual(['a']);
    expect(mocks.runRedis).not.toHaveBeenCalled();
  });

  it('serves the cached rows while the revision is unchanged', async () => {
    mocks.runRedis.mockResolvedValueOnce(['4', JSON.stringify({ revision: 4, rows: ['cached'] })]);
    const load = vi.fn(async () => ['fresh']);

    await expect(readSheetCached(load)).resolves.toEqual(['cached']);
    expect(load).not.toHaveBeenCalled();
    expect(mocks.runRedis.mock.calls[0]![1]).toEqual([
      'MGET',
      'control-tr-sheet:rev:sheet:sheet-1',
      expect.stringMatching(/^control-tr-sheet:cache:sheet:[0-9a-f]{16}$/),
    ]);
  });

  it('reloads and stores under the new revision once a write moved it', async () => {
    mocks.runRedis
      .mockResolvedValueOnce(['5', JSON.stringify({ revision: 4, rows: ['old'] })])
      .mockResolvedValueOnce('OK');
    const load = vi.fn(async () => ['fresh']);

    await expect(readSheetCached(load)).resolves.toEqual(['fresh']);
    const [command, key, payload, ex, ttl] = mocks.runRedis.mock.calls[1]![1] as string[];
    expect(command).toBe('SET');
    expect(key).toMatch(/^control-tr-sheet:cache:sheet:/);
    expect(JSON.parse(payload!)).toEqual({ revision: 5, rows: ['fresh'] });
    expect([ex, ttl]).toEqual(['EX', '30']);
  });

  it('falls back to the sheet when Redis fails', async () => {
    mocks.runRedis.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const load = vi.fn(async () => ['fresh']);

    await expect(readSheetCached(load)).resolves.toEqual(['fresh']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('still answers when storing the rows fails', async () => {
    mocks.runRedis.mockResolvedValueOnce([null, null]).mockRejectedValueOnce(new Error('full'));
    const load = vi.fn(async () => ['fresh']);

    await expect(readSheetCached(load)).resolves.toEqual(['fresh']);
  });
});
