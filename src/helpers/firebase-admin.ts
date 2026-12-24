import 'server-only';

import { JWT } from 'google-auth-library';

import { clientEnv } from '@/configs/env.client';
import { serverEnv, type FirebaseAdminConfig } from '@/configs/env.server';

/**
 * Firebase Auth administration through the Identity Toolkit REST API, signed
 * with the Firebase service account (FIREBASE_CLIENT_EMAIL / _PRIVATE_KEY).
 *
 * Why REST and not the `firebase-admin` package: five calls is all the
 * "Usuários" screen needs, google-auth-library is already a dependency (the
 * spreadsheet uses it), and firebase-admin would pull Firestore, Storage and
 * their gRPC stack into the server bundle for nothing.
 */

const API = 'https://identitytoolkit.googleapis.com/v1';
const SCOPES = [
  'https://www.googleapis.com/auth/identitytoolkit',
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/cloud-platform',
];
const REQUEST_TIMEOUT_MS = 10_000;

export interface FirebaseAccount {
  uid: string;
  email: string;
  name: string;
  disabled: boolean;
  /** ISO dates; absent when Firebase has none (e.g. never signed in). */
  createdAt?: string;
  lastLoginAt?: string;
}

/** A refusal from Identity Toolkit, e.g. EMAIL_EXISTS or WEAK_PASSWORD. */
export class FirebaseAdminError extends Error {
  constructor(
    readonly code: string,
    readonly status: number
  ) {
    super(`Firebase Admin: ${code}`);
    this.name = 'FirebaseAdminError';
  }
}

export class FirebaseAdminNotConfiguredError extends Error {
  constructor() {
    super('FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are not set.');
    this.name = 'FirebaseAdminNotConfiguredError';
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return serverEnv.firebaseAdmin !== null;
}

let cachedClient: { config: FirebaseAdminConfig; jwt: JWT } | null = null;

function client(): JWT {
  const config = serverEnv.firebaseAdmin;
  if (!config) throw new FirebaseAdminNotConfiguredError();
  if (cachedClient?.config.clientEmail !== config.clientEmail) {
    cachedClient = {
      config,
      jwt: new JWT({ email: config.clientEmail, key: config.privateKey, scopes: SCOPES }),
    };
  }
  return cachedClient.jwt;
}

/** Bearer token for Google APIs, also used by the Firestore client. */
export async function firebaseAccessToken(): Promise<string> {
  const { token } = await client().getAccessToken();
  if (!token) throw new FirebaseAdminError('NO_ACCESS_TOKEN', 500);
  return token;
}

const projectPath = () => `${API}/projects/${encodeURIComponent(clientEnv.firebaseProjectId)}`;

async function call<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const token = await firebaseAccessToken();
  const response = await fetch(`${projectPath()}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
  };
  if (!response.ok) {
    // Messages look like "EMAIL_EXISTS" or "WEAK_PASSWORD : Password should…".
    const code = payload.error?.message?.split(' ')[0]?.trim() || `HTTP_${response.status}`;
    throw new FirebaseAdminError(code, response.status);
  }
  return payload as T;
}

interface RawAccount {
  localId?: string;
  email?: string;
  displayName?: string;
  disabled?: boolean;
  createdAt?: string;
  lastLoginAt?: string;
}

/** Firebase sends these as millisecond timestamps in strings. */
function isoFromMillis(value: string | undefined): string | undefined {
  const millis = Number(value);
  return Number.isFinite(millis) && millis > 0 ? new Date(millis).toISOString() : undefined;
}

export function toAccount(raw: RawAccount): FirebaseAccount | null {
  if (!raw.localId || !raw.email) return null;
  return {
    uid: raw.localId,
    email: raw.email.trim().toLowerCase(),
    name: raw.displayName?.trim() ?? '',
    disabled: raw.disabled === true,
    createdAt: isoFromMillis(raw.createdAt),
    lastLoginAt: isoFromMillis(raw.lastLoginAt),
  };
}

/** Every account in the project. Pages through, though 10 users fit in one. */
export async function listAccounts(): Promise<FirebaseAccount[]> {
  const accounts: FirebaseAccount[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ maxResults: '500' });
    if (pageToken) query.set('nextPageToken', pageToken);
    const page = await call<{ users?: RawAccount[]; nextPageToken?: string }>(
      `/accounts:batchGet?${query.toString()}`,
      { method: 'GET' }
    );
    for (const raw of page.users ?? []) {
      const account = toAccount(raw);
      if (account) accounts.push(account);
    }
    pageToken = page.users?.length ? page.nextPageToken : undefined;
  } while (pageToken);
  return accounts;
}

export async function findAccountByEmail(email: string): Promise<FirebaseAccount | null> {
  const result = await call<{ users?: RawAccount[] }>('/accounts:lookup', {
    method: 'POST',
    body: { email: [email.trim().toLowerCase()] },
  });
  const raw = result.users?.[0];
  return raw ? toAccount(raw) : null;
}

export async function createAccount(input: {
  email: string;
  password: string;
  name?: string;
}): Promise<string> {
  const result = await call<{ localId?: string }>('/accounts', {
    method: 'POST',
    body: {
      email: input.email.trim().toLowerCase(),
      password: input.password,
      displayName: input.name?.trim() || undefined,
    },
  });
  if (!result.localId) throw new FirebaseAdminError('NO_LOCAL_ID', 500);
  return result.localId;
}

export async function updateAccount(
  uid: string,
  changes: { password?: string; name?: string; disabled?: boolean }
): Promise<void> {
  await call('/accounts:update', {
    method: 'POST',
    body: {
      localId: uid,
      password: changes.password,
      displayName: changes.name?.trim() || undefined,
      disableUser: changes.disabled,
    },
  });
}

export async function deleteAccount(uid: string): Promise<void> {
  await call('/accounts:delete', { method: 'POST', body: { localId: uid } });
}
