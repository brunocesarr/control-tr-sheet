import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  redisRest: null as null | { url: string; token: string },
}));
vi.mock('@/configs/env.server', () => ({ serverEnv: env }));

import { readWriteRevision, toRevision, withWriteLock } from '@/helpers/write-lock';
import { WriteLockUnavailableError } from '@/helpers/write-lock-errors';

const redisReply = (result: unknown, status = 200) =>
  new Response(JSON.stringify({ result }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const bodyOf = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string) as string[];

describe('withWriteLock', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    env.redisRest = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('runs the task directly when no Redis backend is configured', async () => {
    await expect(withWriteLock('t', async () => 42)).resolves.toBe(42);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('acquires with SET NX PX and releases with a token-checked EVAL that bumps the revision', async () => {
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockResolvedValueOnce(redisReply('OK')).mockResolvedValueOnce(redisReply(1));

    await expect(withWriteLock('t', async () => 'done')).resolves.toBe('done');

    const [acquireCall, releaseCall] = fetchMock.mock.calls;
    const acquire = bodyOf(acquireCall!);
    const release = bodyOf(releaseCall!);

    expect(acquire.slice(0, 2)).toEqual(['SET', 'control-tr-sheet:lock:t']);
    expect(acquire).toContain('NX');
    expect(release[0]).toBe('EVAL');
    expect(release[1]).toContain('incr');
    expect(release.slice(2, 5)).toEqual(['2', 'control-tr-sheet:lock:t', 'control-tr-sheet:rev:t']);
    expect(release[5]).toBe(acquire[2]); // same random token
  });

  it('releases the lock (and bumps the revision) even when the task throws', async () => {
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockResolvedValueOnce(redisReply('OK')).mockResolvedValueOnce(redisReply(1));

    await expect(
      withWriteLock('t', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchMock.mock.calls[1]!)[0]).toBe('EVAL');
  });

  it('fails closed when Redis is unreachable', async () => {
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const task = vi.fn(async () => 'never');

    await expect(withWriteLock('t', task)).rejects.toBeInstanceOf(WriteLockUnavailableError);
    expect(task).not.toHaveBeenCalled();
  });

  it('gives up with a timeout while another holder keeps the lock', async () => {
    vi.useFakeTimers();
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockImplementation(async () => redisReply(null));
    const task = vi.fn(async () => 'never');

    const pending = withWriteLock('t', task);
    const assertion = expect(pending).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;
    expect(task).not.toHaveBeenCalled();
  });
});

describe('readWriteRevision', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    env.redisRest = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is null without a Redis backend', async () => {
    await expect(readWriteRevision('t')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the revision key, treating a missing key as 0', async () => {
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockResolvedValueOnce(redisReply('7')).mockResolvedValueOnce(redisReply(null));

    await expect(readWriteRevision('t')).resolves.toBe(7);
    await expect(readWriteRevision('t')).resolves.toBe(0);
    expect(bodyOf(fetchMock.mock.calls[0]!)).toEqual(['GET', 'control-tr-sheet:rev:t']);
  });

  it('normalises odd replies', () => {
    expect(toRevision('12')).toBe(12);
    expect(toRevision(null)).toBe(0);
    expect(toRevision('abc')).toBe(0);
    expect(toRevision(-3)).toBe(0);
  });
});
