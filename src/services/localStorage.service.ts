'use client';

import { LocalStorageKeysCache } from '@/configs/local-storage-keys';

/**
 * TTL-aware localStorage wrapper. Plain JSON, on purpose.
 *
 * Earlier versions "encrypted" values with AES and a key from
 * NEXT_PUBLIC_STORAGE_OBFUSCATION_KEY. Every NEXT_PUBLIC_* value ships inside
 * the JS bundle, so that key protected nothing, while the "Secret" label on
 * Vercel suggested it did. The AES layer and the variable were removed
 * instead of pretending.
 *
 * RULE: only UI preferences live here. Never credentials, tokens or personal
 * data (CPF/CNPJ, names, observations). The same policy as public/sw.js,
 * which caches no page or API response for exactly this reason. The session
 * token lives in an httpOnly cookie because JS must not read it.
 *
 * Migration: values written by the AES version are not valid JSON, so they
 * are dropped on first read and the preference falls back to its default.
 */

const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const ENVELOPE_VERSION = 2;

interface StoredEnvelope<T> {
  v: typeof ENVELOPE_VERSION;
  value: T;
  expiresAt: number | null;
}

/**
 * Keys older versions wrote that must not linger on the device. The cached
 * sheet payload contained CPF/CNPJ and names.
 */
const LEGACY_KEYS = [LocalStorageKeysCache.CACHE_SHEET_TR_DATA] as const;

const isBrowser = () => typeof window !== 'undefined' && !!window.localStorage;

let legacyPurged = false;
function purgeLegacyOnce(): void {
  if (legacyPurged) return;
  legacyPurged = true;
  try {
    LEGACY_KEYS.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* storage disabled — nothing to purge */
  }
}

function isEnvelope(value: unknown): value is StoredEnvelope<unknown> {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.v === ENVELOPE_VERSION &&
    'value' in candidate &&
    (candidate.expiresAt === null || typeof candidate.expiresAt === 'number')
  );
}

function parse<T>(raw: string): StoredEnvelope<T> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isEnvelope(parsed) ? (parsed as StoredEnvelope<T>) : null;
  } catch {
    return null;
  }
}

function getItem<T>(key: string): T | null {
  if (!isBrowser()) return null;
  purgeLegacyOnce();

  const raw = window.localStorage.getItem(key);
  if (!raw) return null;

  const envelope = parse<T>(raw);
  if (!envelope) {
    // Legacy AES value or corrupted data — drop it rather than throw.
    window.localStorage.removeItem(key);
    return null;
  }

  if (envelope.expiresAt !== null && Date.now() > envelope.expiresAt) {
    window.localStorage.removeItem(key);
    return null;
  }

  return envelope.value;
}

function setItem<T>(key: string, value: T, ttlMs: number | null = DEFAULT_TTL_MS): void {
  if (!isBrowser()) return;
  purgeLegacyOnce();

  const envelope: StoredEnvelope<T> = {
    v: ENVELOPE_VERSION,
    value,
    expiresAt: ttlMs === null ? null : Date.now() + ttlMs,
  };

  try {
    window.localStorage.setItem(key, JSON.stringify(envelope));
  } catch (error) {
    // QuotaExceededError / Safari private mode — caching is best-effort.
    console.warn(`[localStorage] Could not persist "${key}".`, error);
  }
}

function deleteItem(key: string): void {
  if (!isBrowser()) return;
  window.localStorage.removeItem(key);
}

function clearNamespace(prefix: string): void {
  if (!isBrowser()) return;
  Object.keys(window.localStorage)
    .filter((key) => key.startsWith(prefix))
    .forEach((key) => window.localStorage.removeItem(key));
}

const localStorageService = { getItem, setItem, deleteItem, clearNamespace };

export default localStorageService;
