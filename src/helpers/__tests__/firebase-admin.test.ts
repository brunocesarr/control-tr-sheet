import { describe, expect, it } from 'vitest';

import { toAccount } from '@/helpers/firebase-admin';

describe('toAccount', () => {
  it('maps the Identity Toolkit shape', () => {
    expect(
      toAccount({
        localId: 'abc',
        email: 'Fulano@X.com ',
        displayName: ' Fulano ',
        disabled: false,
        createdAt: '1766500000000',
        lastLoginAt: '1766600000000',
      })
    ).toEqual({
      uid: 'abc',
      email: 'fulano@x.com',
      name: 'Fulano',
      disabled: false,
      createdAt: new Date(1766500000000).toISOString(),
      lastLoginAt: new Date(1766600000000).toISOString(),
    });
  });

  it('skips accounts without an e-mail, and missing dates', () => {
    expect(toAccount({ localId: 'abc' })).toBeNull();
    expect(toAccount({ localId: 'abc', email: 'a@b.c' })).toMatchObject({
      createdAt: undefined,
      lastLoginAt: undefined,
      disabled: false,
    });
  });
});
