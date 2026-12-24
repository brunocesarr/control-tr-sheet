import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionClaims } from '@/helpers/jwt';

const mocks = vi.hoisted(() => ({
  runRedis: vi.fn(),
  config: { url: 'https://redis.test', token: 'tkn' } as null | { url: string; token: string },
}));

vi.mock('@/configs/env.server', () => ({ serverEnv: { sessionTtlSeconds: 3600 } }));
vi.mock('@/helpers/redis-rest', () => ({
  runRedis: mocks.runRedis,
  safeRedisConfig: () => mocks.config,
}));

import { isSessionRevoked, revokeSession, revokeUserSessions } from '@/helpers/session-revocation';

const now = () => Math.floor(Date.now() / 1000);

const claims = (overrides: Partial<SessionClaims> = {}): SessionClaims => ({
  sub: 'uid-1',
  sessionId: 'session-1',
  isAdmin: false,
  email: 'Ana@Example.com',
  iat: now() - 100,
  exp: now() + 3000,
  ...overrides,
});

describe('session revocation', () => {
  beforeEach(() => {
    mocks.runRedis.mockReset();
    mocks.config = { url: 'https://redis.test', token: 'tkn' };
  });

  it('is off without Redis', async () => {
    mocks.config = null;
    await expect(isSessionRevoked(claims())).resolves.toBe(false);
    await expect(revokeSession(claims())).resolves.toBe(false);
    expect(mocks.runRedis).not.toHaveBeenCalled();
  });

  it('lets a token through when neither list has it', async () => {
    mocks.runRedis.mockResolvedValueOnce([null, null]);
    await expect(isSessionRevoked(claims())).resolves.toBe(false);
  });

  it('refuses a signed-out token', async () => {
    mocks.runRedis.mockResolvedValueOnce(['1', null]);
    await expect(isSessionRevoked(claims())).resolves.toBe(true);
  });

  it('refuses tokens issued before the user was revoked, not after', async () => {
    const revokedAt = now() - 50;
    mocks.runRedis.mockResolvedValue([null, String(revokedAt)]);

    await expect(isSessionRevoked(claims({ iat: revokedAt - 10 }))).resolves.toBe(true);
    await expect(isSessionRevoked(claims({ iat: revokedAt + 10 }))).resolves.toBe(false);
  });

  it('answers unknown when Redis fails', async () => {
    mocks.runRedis.mockRejectedValueOnce(new Error('timeout'));
    await expect(isSessionRevoked(claims())).resolves.toBe('unknown');
  });

  it('keeps no e-mail in Redis keys', async () => {
    mocks.runRedis.mockResolvedValueOnce([null, null]).mockResolvedValueOnce('OK');
    await isSessionRevoked(claims());
    await revokeUserSessions('Ana@Example.com');
    const sent = mocks.runRedis.mock.calls.map((call) => (call[1] as string[]).join(' ')).join(' ');
    expect(sent.toLowerCase()).not.toContain('ana@example.com');
  });

  it('revokes a session until it would have expired', async () => {
    mocks.runRedis.mockResolvedValueOnce('OK');
    await expect(revokeSession(claims({ exp: now() + 600 }))).resolves.toBe(true);
    const [command, , value, ex, ttl] = mocks.runRedis.mock.calls[0]![1] as string[];
    expect([command, value, ex]).toEqual(['SET', '1', 'EX']);
    expect(Number(ttl)).toBeGreaterThan(600);
    expect(Number(ttl)).toBeLessThanOrEqual(661);
  });

  it('never throws when revoking fails', async () => {
    mocks.runRedis.mockRejectedValue(new Error('down'));
    await expect(revokeSession(claims())).resolves.toBe(false);
    await expect(revokeUserSessions('ana@example.com')).resolves.toBe(false);
  });
});
