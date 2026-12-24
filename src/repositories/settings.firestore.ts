import 'server-only';

import { serverEnv } from '@/configs/env.server';
import { decodeValue, getDocument, setDocuments } from '@/helpers/firestore';
import { normaliseDeadline } from '@/helpers/season-deadline';

/**
 * App settings an admin edits on screen, in Firestore (`settings/season`).
 *
 * Today: the season deadline. When none is set here, the app falls back to
 * NEXT_PUBLIC_SEASON_DEADLINE (the previous, deploy-time setting), so an
 * environment without Firestore behaves exactly as before.
 *
 * Cached per instance for 30 s; a write clears the cache of the instance
 * that made it, others catch up within that window.
 */

const COLLECTION = 'settings';
const SEASON_DOCUMENT = 'season';
const CACHE_TTL_MS = 30_000;

export interface SeasonSettings {
  /** The on-screen override, or null to use NEXT_PUBLIC_SEASON_DEADLINE. */
  deadline: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

const EMPTY: SeasonSettings = { deadline: null, updatedAt: null, updatedBy: null };

/** Firestore needs the Firebase service account, like the history. */
export function settingsAvailable(): boolean {
  return Boolean(serverEnv.firebaseAdmin);
}

let cache: { value: Promise<SeasonSettings>; expiresAt: number } | null = null;

export function readSeasonSettings(): Promise<SeasonSettings> {
  if (!settingsAvailable()) return Promise.resolve(EMPTY);

  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.value;

  const entry = {
    value: (async (): Promise<SeasonSettings> => {
      const document = await getDocument(COLLECTION, SEASON_DOCUMENT);
      const fields = document?.fields ?? {};
      const text = (key: string) => {
        const value = decodeValue(fields[key]);
        return typeof value === 'string' && value.length > 0 ? value : null;
      };
      return {
        deadline: normaliseDeadline(text('deadline')),
        updatedAt: text('updatedAt'),
        updatedBy: text('updatedBy'),
      };
    })(),
    expiresAt: now + CACHE_TTL_MS,
  };
  // A failed read is not cached: the next request tries again.
  entry.value.catch(() => {
    if (cache === entry) cache = null;
  });
  cache = entry;
  return entry.value;
}

/** Sets (or, with null, removes) the on-screen deadline. */
export async function writeSeasonDeadline(
  deadline: string | null,
  updatedBy: string
): Promise<SeasonSettings> {
  const updatedAt = new Date();
  await setDocuments(COLLECTION, [
    { id: SEASON_DOCUMENT, fields: { deadline, updatedAt, updatedBy } },
  ]);
  cache = null;
  return { deadline, updatedAt: updatedAt.toISOString(), updatedBy };
}
