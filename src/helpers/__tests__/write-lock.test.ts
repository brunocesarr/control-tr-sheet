import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  redisRest: null as null | { url: string; token: string },
}));
vi.mock('@/configs/env.server', () => ({ serverEnv: env }));

import { withWriteLock } from '@/helpers/write-lock';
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

  it('acquires with SET NX PX and releases with a token-checked EVAL', async () => {
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockResolvedValueOnce(redisReply('OK')).mockResolvedValueOnce(redisReply(1));

    await expect(withWriteLock('t', async () => 'done')).resolves.toBe('done');

    const [acquireCall, releaseCall] = fetchMock.mock.calls;
    const acquire = bodyOf(acquireCall!);
    const release = bodyOf(releaseCall!);

    expect(acquire.slice(0, 2)).toEqual(['SET', 'control-tr-sheet:lock:t']);
    expect(acquire).toContain('NX');
    expect(release[0]).toBe('EVAL');
    expect(release[4]).toBe(acquire[2]); // same random token
  });

  it('releases the lock even when the task throws', async () => {
    env.redisRest = { url: 'https://redis.test', token: 'tkn' };
    fetchMock.mockResolvedValueOnce(redisReply('OK')).mockResolvedValueOnce(redisReply(1));

    await expect(
      withWriteLock('t', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
