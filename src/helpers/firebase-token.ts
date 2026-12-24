import 'server-only';

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

import { clientEnv } from '@/configs/env.client';

/**
 * Verifies a Firebase Auth ID token without the Admin SDK or a service
 * account: the token is an RS256 JWT signed by Google, whose public keys are
 * published as a JWKS. These are the checks Firebase documents for
 * third-party verification:
 *
 *   • signature against Google's securetoken keys (jose caches them and
 *     refetches on an unknown `kid`, so key rotation needs nothing from us);
 *   • `aud` = project id and `iss` = https://securetoken.google.com/<project id>;
 *   • `exp` in the future, `iat` and `auth_time` in the past;
 *   • `sub` (the Firebase uid) non-empty.
 *
 * It does NOT check whether the account was disabled in Firebase after the
 * token was issued (that needs the Admin SDK). Access is revoked through the
 * "Usuários" tab instead, which every request re-checks (user-access.ts).
 */

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export interface FirebaseIdentity {
  uid: string;
  email: string;
  name?: string;
}

let remoteKeySet: JWTVerifyGetKey | null = null;
function googleKeySet(): JWTVerifyGetKey {
  if (!remoteKeySet) remoteKeySet = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
  return remoteKeySet;
}

/** Returns null on ANY failure: callers treat null as "not signed in". */
export async function verifyFirebaseIdToken(
  token: string,
  options: { projectId?: string; keySet?: JWTVerifyGetKey } = {}
): Promise<FirebaseIdentity | null> {
  const projectId = options.projectId ?? clientEnv.firebaseProjectId;

  try {
    const { payload } = await jwtVerify(token, options.keySet ?? googleKeySet(), {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      clockTolerance: 5,
    });

    const now = Math.floor(Date.now() / 1000) + 5;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;
    if (typeof payload.iat === 'number' && payload.iat > now) return null;
    if (typeof payload.auth_time !== 'number' || payload.auth_time > now) return null;

    // Access is granted per e-mail, so a token without one is useless here.
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email) return null;

    const name =
      typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : undefined;
    return { uid: payload.sub, email, name };
  } catch {
    return null;
  }
}
