import 'server-only';

import type { GoogleSpreadsheetWorksheet } from 'google-spreadsheet';

import { serverEnv } from '@/configs/env.server';
import { withRetry } from '@/helpers/utils';
import { withWriteLock } from '@/helpers/write-lock';
import { invalidateDocumentCache, loadDocument } from '@/repositories/google.repository';

/**
 * The "Usuários" tab: who may sign in, and with which role.
 *
 *   E-mail            | Nome  | Papel          | Ativo
 *   fulano@gmail.com  | Fulano| Usuário        | Sim
 *   beltrano@x.com    |       | Operador       | Sim
 *   ciclano@empresa…  |       | Administrador  | Sim
 *
 * The e-mail is the key: it is what the person types to sign in, and what
 * Firebase puts in the ID token. Column order is the contract with whoever
 * edits the tab by hand: append new columns at the end only.
 */
export const USERS_HEADERS = ['E-mail', 'Nome', 'Papel', 'Ativo'] as const;

export interface UserRecord {
  email: string;
  name: string;
  /** Raw "Papel" cell, interpreted by user-access.ts. */
  role: string;
  /** Raw "Ativo" cell, interpreted by user-access.ts. */
  active: string;
}

async function findUsersSheet(): Promise<GoogleSpreadsheetWorksheet | null> {
  const doc = await loadDocument();
  return doc.sheetsByTitle[serverEnv.usersTabName] ?? null;
}

/**
 * The tab, created with its headers on first use, so the admin finds the
 * columns ready instead of having to guess their names. A concurrent first
 * read may create it in between, so a failed addSheet is retried once
 * against fresh metadata (same pattern as the history tab).
 */
async function ensureUsersSheet(): Promise<GoogleSpreadsheetWorksheet> {
  const existing = await findUsersSheet();
  if (existing) return existing;

  try {
    const doc = await loadDocument();
    return await doc.addSheet({
      title: serverEnv.usersTabName,
      headerValues: [...USERS_HEADERS],
      gridProperties: { rowCount: 100, columnCount: USERS_HEADERS.length, frozenRowCount: 1 },
    });
  } catch (error) {
    invalidateDocumentCache();
    const created = await findUsersSheet();
    if (created) return created;
    throw error;
  }
}

/** Every row with an e-mail. Throws when the sheet cannot be read. */
export async function readUserRecords(): Promise<UserRecord[]> {
  const sheet = await ensureUsersSheet();
  const rows = await withRetry(() => sheet.getRows());
  const cell = (row: (typeof rows)[number], key: (typeof USERS_HEADERS)[number]) =>
    String(row.get(key) ?? '').trim();

  return rows
    .map((row) => ({
      email: cell(row, 'E-mail').toLowerCase(),
      name: cell(row, 'Nome'),
      role: cell(row, 'Papel'),
      active: cell(row, 'Ativo'),
    }))
    .filter((record) => record.email.length > 0);
}

// ── Writes (the "Usuários" screen) ──────────────────────────────────────────

/**
 * What the screen writes, so the tab stays readable by people. Each label is
 * recognised back by user-access.ts (isAdminCell / isOperatorCell).
 */
export const ROLE_LABELS = {
  admin: 'Administrador',
  operator: 'Operador',
  user: 'Usuário',
} as const;
export const ACTIVE_LABELS = { yes: 'Sim', no: 'Não' } as const;

export interface UserRecordPatch {
  name?: string;
  role?: keyof typeof ROLE_LABELS;
  active?: boolean;
}

/**
 * Writes run one at a time per instance, and under the shared write lock
 * across instances, so two admins editing at once cannot add the same
 * e-mail twice or save over each other's row.
 */
let writeQueue: Promise<unknown> = Promise.resolve();

function serialiseWrite<T>(task: () => Promise<T>): Promise<T> {
  const locked = () => withWriteLock(`users:${serverEnv.googleSheetId}`, task);
  const run = writeQueue.then(locked, locked);
  writeQueue = run.catch(() => undefined);
  return run;
}

/**
 * Updates every row of this e-mail (a duplicate typed by hand gets the same
 * values, so it can never undo a block), or appends one. Cells not in the
 * patch are left as they are.
 */
export function upsertUserRecord(email: string, patch: UserRecordPatch): Promise<void> {
  const key = email.trim().toLowerCase();
  return serialiseWrite(async () => {
    const sheet = await ensureUsersSheet();
    const rows = await withRetry(() => sheet.getRows());
    const matches = rows.filter(
      (row) =>
        String(row.get('E-mail') ?? '')
          .trim()
          .toLowerCase() === key
    );

    const values: Partial<Record<(typeof USERS_HEADERS)[number], string>> = {};
    if (patch.name !== undefined) values.Nome = patch.name.trim();
    if (patch.role !== undefined) values.Papel = ROLE_LABELS[patch.role];
    if (patch.active !== undefined)
      values.Ativo = patch.active ? ACTIVE_LABELS.yes : ACTIVE_LABELS.no;

    if (matches.length === 0) {
      // raw: true stores text as typed, so a name like "=HYPERLINK(…)" can
      // never become a formula. Not retried: a retry after a lost response
      // would append the row twice.
      await sheet.addRow(
        {
          'E-mail': key,
          Nome: values.Nome ?? '',
          Papel: values.Papel ?? ROLE_LABELS.user,
          Ativo: values.Ativo ?? ACTIVE_LABELS.yes,
        },
        { raw: true }
      );
      return;
    }

    for (const row of matches) {
      row.assign(values);
      await withRetry(() => row.save({ raw: true }));
    }
  });
}

/** Removes every row of this e-mail. Bottom-up, so indexes stay valid. */
export function deleteUserRecords(email: string): Promise<void> {
  const key = email.trim().toLowerCase();
  return serialiseWrite(async () => {
    const sheet = await findUsersSheet();
    if (!sheet) return;
    const rows = await withRetry(() => sheet.getRows());
    const matches = rows
      .filter(
        (row) =>
          String(row.get('E-mail') ?? '')
            .trim()
            .toLowerCase() === key
      )
      .sort((a, b) => b.rowNumber - a.rowNumber);
    // Not retried: deletion is by row index, and a retry after a lost
    // response would delete the row below.
    for (const row of matches) {
      await row.delete();
    }
  });
}
