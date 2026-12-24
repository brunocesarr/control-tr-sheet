/**
 * Server-only environment access.
 *
 * Importing this file from a 'use client' module throws at build time, which
 * makes the JWT_SECRET leak impossible to reintroduce by accident.
 */
import 'server-only';

import type { StatusWriteFormat } from '@/helpers/sheet-status';

class MissingEnvError extends Error {
  constructor(name: string, hint?: string) {
    super(
      `[env] Missing or invalid required environment variable: ${name}${hint ? ` — ${hint}` : ''}`
    );
    this.name = 'MissingEnvError';
  }
}

function required(name: string, hint?: string): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) throw new MissingEnvError(name, hint);
  return value.trim();
}

function optionalNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Google service-account keys arrive with escaped newlines from most hosts. */
function normalisePrivateKey(raw: string, name = 'GOOGLE_PRIVATE_KEY'): string {
  const key = raw.replace(/\\n/g, '\n').replace(/^["']|["']$/g, '');
  if (!key.includes('BEGIN PRIVATE KEY')) {
    throw new MissingEnvError(name, 'does not look like a PEM private key');
  }
  return key;
}

/** Firebase Admin service account, used by the "Usuários" screen. */
export interface FirebaseAdminConfig {
  clientEmail: string;
  privateKey: string;
}

/** Upstash Redis REST endpoint + token, used by the cross-instance write lock. */
export interface RedisRestConfig {
  url: string;
  token: string;
}

export const serverEnv = {
  get jwtSecret(): string {
    const secret = required('JWT_SECRET', 'generate one with `openssl rand -base64 48`');
    if (secret.length < 32) {
      throw new MissingEnvError(
        'JWT_SECRET',
        `must be at least 32 characters (got ${secret.length})`
      );
    }
    return secret;
  },

  get sessionTtlSeconds(): number {
    return optionalNumber('SESSION_TTL_SECONDS', 60 * 60);
  },

  get googleSheetId(): string {
    return required('GOOGLE_SERVICE_SHEET_ID');
  },

  get googleServiceAccountEmail(): string {
    return required('GOOGLE_SERVICE_ACCOUNT_EMAIL');
  },

  get googlePrivateKey(): string {
    return normalisePrivateKey(required('GOOGLE_PRIVATE_KEY'));
  },

  get googleSheetTabName(): string {
    return process.env.GOOGLE_SHEET_TAB_NAME?.trim() || "Lista de ITR's";
  },

  /**
   * Tab that records who changed what (see history.repository). Created on
   * the first write if it does not exist.
   */
  get historyTabName(): string {
    return process.env.GOOGLE_SHEET_HISTORY_TAB_NAME?.trim() || 'Histórico';
  },

  /** Labels written back when the STATUS column stores text, not a checkbox. */
  get sheetStatusLabels(): { done: string; pending: string } {
    return {
      done: process.env.GOOGLE_SHEET_STATUS_DONE?.trim() || 'ENTREGUE',
      pending: process.env.GOOGLE_SHEET_STATUS_PENDING?.trim() || 'NÃO ENTREGUE',
    };
  },

  /**
   * 'auto' (default) mirrors whatever the cell already contains.
   * Force 'boolean' or 'text' only if auto-detection guesses wrong.
   */
  get sheetStatusWriteMode(): StatusWriteFormat | 'auto' {
    const mode = process.env.GOOGLE_SHEET_STATUS_WRITE_MODE?.trim().toLowerCase();
    return mode === 'boolean' || mode === 'text' ? mode : 'auto';
  },

  /**
   * Tab listing who may sign in and with which role (see user-access.ts).
   * Created with its header row on first use if it does not exist.
   */
  get usersTabName(): string {
    return process.env.GOOGLE_SHEET_USERS_TAB_NAME?.trim() || 'Usuários';
  },

  /**
   * The app's owners (the developer), comma-separated e-mails. Always allowed
   * in, always admin, whatever the "Usuários" tab says, so nobody can lock the
   * owner out by editing the sheet. Lower-cased for comparison.
   *
   * OPTIONAL — empty means access comes from the tab alone.
   */
  get ownerEmails(): readonly string[] {
    return (process.env.OWNER_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.length > 0);
  },

  /**
   * Firebase Admin service account (Console do Firebase → Project settings →
   * Service accounts → Generate new private key): `client_email` and
   * `private_key` of that JSON. Lets the admin create accounts, set passwords
   * and block people from the "Usuários" screen (helpers/firebase-admin.ts).
   *
   * OPTIONAL — without it the screen reports that it is not configured, and
   * accounts are managed in the Firebase Console instead. Set both or neither.
   */
  get firebaseAdmin(): FirebaseAdminConfig | null {
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const rawKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
    if (!clientEmail && !rawKey) return null;
    if (!clientEmail || !rawKey) {
      throw new MissingEnvError(
        'FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY',
        'set both or neither'
      );
    }
    return { clientEmail, privateKey: normalisePrivateKey(rawKey, 'FIREBASE_PRIVATE_KEY') };
  },

  /**
   * Upstash Redis (REST) backing the cross-instance write lock
   * (helpers/write-lock.ts).
   *
   * Accepts the Upstash names and the names injected by the Vercel Marketplace
   * integration (KV_REST_API_URL / KV_REST_API_TOKEN).
   *
   * OPTIONAL — without it, spreadsheet writes are serialised per instance
   * only. Set both values or neither.
   */
  get redisRest(): RedisRestConfig | null {
    const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)?.trim();
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)?.trim();

    if (!url && !token) return null;
    if (!url || !token) {
      throw new MissingEnvError(
        'UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN',
        'set both or neither'
      );
    }
    if (!/^https?:\/\//.test(url)) {
      throw new MissingEnvError('UPSTASH_REDIS_REST_URL', 'must be an http(s) URL');
    }
    return { url: url.replace(/\/+$/, ''), token };
  },
} as const;

/**
 * Call once from instrumentation so a misconfigured deploy fails on boot
 * rather than on the first user request.
 */
export function assertServerEnv(): void {
  void serverEnv.jwtSecret;
  void serverEnv.ownerEmails;
  void serverEnv.firebaseAdmin;
  void serverEnv.redisRest;
  void serverEnv.googleSheetId;
  void serverEnv.googleServiceAccountEmail;
  void serverEnv.googlePrivateKey;
}
