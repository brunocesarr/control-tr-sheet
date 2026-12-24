import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionClaims } from '@/helpers/jwt';

const mocks = vi.hoisted(() => ({
  fetchUserAccess: vi.fn(),
  signSessionToken: vi.fn(),
}));

vi.mock('@/helpers/user-access', () => ({ fetchUserAccess: mocks.fetchUserAccess }));
vi.mock('@/helpers/jwt', () => ({ signSessionToken: mocks.signSessionToken }));

import { reconcileSession } from '@/helpers/session-access';

const EXP = 2_000_000_000;

const claims: SessionClaims = {
  sub: 'uid-1',
  sessionId: 'session-1',
  isAdmin: true,
  email: 'ana@example.com',
  name: 'Ana',
  exp: EXP,
};

describe('reconcileSession', () => {
  beforeEach(() => {
    mocks.fetchUserAccess.mockReset();
    mocks.signSessionToken.mockReset();
  });

  it('is unverified, keeping the signed claims, when the sheet gives no answer', async () => {
    mocks.fetchUserAccess.mockResolvedValue('unknown');

    const session = await reconcileSession(claims);

    expect(session).toEqual({ state: 'unverified', claims });
    expect(mocks.signSessionToken).not.toHaveBeenCalled();
  });

  it('revokes a user marked inactive', async () => {
    mocks.fetchUserAccess.mockResolvedValue({ active: false, isAdmin: false, role: null });

    expect(await reconcileSession(claims)).toEqual({ state: 'revoked' });
  });

  it('is unchanged when the role still matches', async () => {
    mocks.fetchUserAccess.mockResolvedValue({ active: true, isAdmin: true, role: 'admin' });

    expect(await reconcileSession(claims)).toEqual({ state: 'unchanged', claims });
    expect(mocks.signSessionToken).not.toHaveBeenCalled();
  });

  it('re-issues the token with the original expiry when the role changed', async () => {
    const expiresAt = new Date(EXP * 1000);
    mocks.fetchUserAccess.mockResolvedValue({ active: true, isAdmin: false, role: 'user' });
    mocks.signSessionToken.mockResolvedValue({ token: 'new-token', expiresAt });

    const session = await reconcileSession(claims);

    expect(mocks.signSessionToken).toHaveBeenCalledWith({
      userId: 'uid-1',
      sessionId: 'session-1',
      isAdmin: false,
      email: 'ana@example.com',
      name: 'Ana',
      expiresAt,
    });
    expect(session).toEqual({
      state: 'updated',
      claims: { ...claims, isAdmin: false },
      token: 'new-token',
      expiresAt,
    });
  });
});
