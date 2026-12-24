import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runRedis: vi.fn(),
  config: null as null | { url: string; token: string },
}));

vi.mock('@/helpers/redis-rest', () => ({
  runRedis: mocks.runRedis,
  safeRedisConfig: () => mocks.config,
}));

import { consumeRateLimit, hashIdentity, resetRateLimitMemory } from '@/helpers/rate-limit';

const rule = { name: 'test', limit: 2, windowSeconds: 60 };

describe('consumeRateLimit', () => {
  beforeEach(() => {
    mocks.runRedis.mockReset();
    mocks.config = null;
    resetRateLimitMemory();
  });

  it('counts per instance without Redis', async () => {
    await expect(consumeRateLimit(rule, 'ana')).resolves.toMatchObject({
      allowed: true,
      remaining: 1,
    });
    await expect(consumeRateLimit(rule, 'ana')).resolves.toMatchObject({
      allowed: true,
      remaining: 0,
    });
    const third = await consumeRateLimit(rule, 'ana');
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);

    // Another identity has its own budget.
    await expect(consumeRateLimit(rule, 'bia')).resolves.toMatchObject({ allowed: true });
  });

  it('uses the shared Redis counter when configured, hashing the identity', async () => {
    mocks.config = { url: 'https://redis.test', token: 'tkn' };
    mocks.runRedis.mockResolvedValueOnce([3, 42]);

    const result = await consumeRateLimit(rule, '203.0.113.9');

    expect(result).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 42 });
    const command = mocks.runRedis.mock.calls[0]![1] as string[];
    expect(command[0]).toBe('EVAL');
    expect(command[3]).toBe(`control-tr-sheet:rl:test:${hashIdentity('203.0.113.9')}`);
    expect(command.join(' ')).not.toContain('203.0.113.9');
    expect(command[4]).toBe('60');
  });

  it('falls back to the per-instance counter when Redis fails', async () => {
    mocks.config = { url: 'https://redis.test', token: 'tkn' };
    mocks.runRedis.mockRejectedValue(new Error('timeout'));

    await expect(consumeRateLimit(rule, 'ana')).resolves.toMatchObject({ allowed: true });
    await expect(consumeRateLimit(rule, 'ana')).resolves.toMatchObject({ allowed: true });
    await expect(consumeRateLimit(rule, 'ana')).resolves.toMatchObject({ allowed: false });
  });
});
