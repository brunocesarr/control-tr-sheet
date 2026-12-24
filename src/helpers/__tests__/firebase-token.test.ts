import {
  SignJWT,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  type CryptoKey,
} from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';

import { verifyFirebaseIdToken } from '@/helpers/firebase-token';

const PROJECT = 'demo-project';
const KID = 'test-key';

let privateKey: CryptoKey;
let keySet: ReturnType<typeof createLocalJWKSet>;
let otherKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'RS256' };
  keySet = createLocalJWKSet({ keys: [jwk] });
  otherKey = (await generateKeyPair('RS256')).privateKey;
});

const now = () => Math.floor(Date.now() / 1000);

function token(
  overrides: JWTPayload = {},
  { key = privateKey, kid = KID, exp = now() + 3600 } = {}
) {
  return new SignJWT({
    email: 'Fulano@Empresa.com',
    name: 'Fulano',
    auth_time: now() - 60,
    ...overrides,
  })
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT)
    .setSubject('uid-123')
    .setIssuedAt(now() - 60)
    .setExpirationTime(exp)
    .sign(key);
}

const verify = (jwt: string) => verifyFirebaseIdToken(jwt, { projectId: PROJECT, keySet });

describe('verifyFirebaseIdToken', () => {
  it('accepts a genuine token and normalises the e-mail', async () => {
    await expect(verify(await token())).resolves.toEqual({
      uid: 'uid-123',
      email: 'fulano@empresa.com',
      name: 'Fulano',
    });
  });

  it('rejects a token signed by another key', async () => {
    await expect(verify(await token({}, { key: otherKey }))).resolves.toBeNull();
  });

  it('rejects a token for another project', async () => {
    const jwt = await new SignJWT({ email: 'a@b.c', auth_time: now() - 60 })
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setIssuer('https://securetoken.google.com/other-project')
      .setAudience('other-project')
      .setSubject('uid-123')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
    await expect(verify(jwt)).resolves.toBeNull();
  });

  it('rejects an expired token', async () => {
    await expect(verify(await token({}, { exp: now() - 120 }))).resolves.toBeNull();
  });

  it('rejects a token without e-mail or auth_time', async () => {
    await expect(verify(await token({ email: undefined }))).resolves.toBeNull();
    await expect(verify(await token({ auth_time: undefined }))).resolves.toBeNull();
    await expect(verify(await token({ auth_time: now() + 3600 }))).resolves.toBeNull();
  });

  it('rejects garbage', async () => {
    await expect(verify('not-a-jwt')).resolves.toBeNull();
  });
});
