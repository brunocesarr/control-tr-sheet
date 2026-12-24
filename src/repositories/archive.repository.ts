import 'server-only';

import { after } from 'next/server';

import { todayIso } from '@/helpers/delivery-pace';
import { isFirebaseAdminConfigured } from '@/helpers/firebase-admin';
import { summariseGrid, type SheetGrid } from '@/helpers/sheet-grid';
import { getSheet, readGrid, updateAllStatus } from '@/repositories/google.repository';
import {
  deleteSnapshot,
  getSnapshotSummary,
  listSnapshots,
  markSeasonReset,
  saveSnapshot,
  type SnapshotSummary,
} from '@/repositories/snapshots.firestore';

/**
 * Daily backups and season closes: whole-sheet snapshots in Firestore.
 *
 * Backups are taken by the app itself, not by a scheduler: the first sheet
 * read of each day (Brasília) saves a copy after answering. No cron, secret
 * or extra service to keep running; the trade-off is that a day nobody opens
 * the panel has no copy of its own (the previous one still covers it).
 */

/** Days of backups kept; older ones are deleted when a new one is saved. */
export const BACKUP_RETENTION_DAYS = 30;

export class ArchiveUnavailableError extends Error {
  constructor() {
    super('Cópias e temporadas precisam do Firebase configurado no servidor.');
    this.name = 'ArchiveUnavailableError';
  }
}

function requireFirestore() {
  if (!isFirebaseAdminConfigured()) throw new ArchiveUnavailableError();
}

function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Saves a backup with today's id (overwriting today's), then prunes old ones. */
export async function saveBackup(createdBy: string, grid?: SheetGrid): Promise<SnapshotSummary> {
  requireFirestore();
  const id = todayIso();
  const data = grid ?? (await readGrid());
  const createdAt = new Date();
  const summary = { label: `Cópia de ${id}`, createdBy, createdAt, ...summariseGrid(data) };
  await saveSnapshot('backups', id, data, summary);

  const cutoff = shiftDay(id, -(BACKUP_RETENTION_DAYS - 1));
  const old = (await listSnapshots('backups', 200)).filter((backup) => backup.id < cutoff);
  for (const backup of old) await deleteSnapshot('backups', backup.id);

  return {
    id,
    ...summary,
    createdAt: createdAt.toISOString(),
    rows: data.rows.length,
  };
}

/** Day already backed up in this instance; spares a Firestore read per request. */
let checkedDay = '';
let running: Promise<unknown> | null = null;

/** After the response: today's backup, if there is none yet. Never throws. */
export function scheduleDailyBackup(): void {
  if (!isFirebaseAdminConfigured()) return;
  const today = todayIso();
  if (checkedDay === today || running) return;
  after(async () => {
    running = (async () => {
      try {
        if (!(await getSnapshotSummary('backups', today))) {
          await saveBackup('Automática');
          console.info('[backup] daily copy saved', { day: today });
        }
        checkedDay = today;
      } catch (error) {
        console.error('[backup] daily copy failed', error);
      } finally {
        running = null;
      }
    })();
    await running;
  });
}

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

/**
 * Closes a season: snapshot every record as it stands (statuses included),
 * then mark everything "não entregue". The snapshot is written and
 * confirmed before any status changes, so a failure in the middle leaves the
 * sheet untouched or the season saved, never neither.
 */
export async function closeSeason(
  label: string,
  createdBy: string
): Promise<{ summary: SnapshotSummary; reset: number }> {
  requireFirestore();
  const grid = await readGrid();
  const createdAt = new Date();
  const id = `${todayIso()}-${slug(label) || 'temporada'}`;
  if (await getSnapshotSummary('seasons', id)) {
    throw new Error(`Já existe uma temporada "${label}" fechada hoje.`);
  }
  const counts = summariseGrid(grid);
  await saveSnapshot('seasons', id, grid, {
    label,
    createdBy,
    createdAt,
    resetDone: false,
    ...counts,
  });

  const rows = await getSheet();
  const stale = rows
    .filter((row) => row.hasDone)
    .map(({ cellRange, rowKey }) => ({ cellRange, rowKey }));
  const changes = await updateAllStatus(stale, false);
  await markSeasonReset(id);

  return {
    summary: {
      id,
      label,
      createdBy,
      createdAt: createdAt.toISOString(),
      rows: grid.rows.length,
      resetDone: true,
      ...counts,
    },
    reset: changes.length,
  };
}
