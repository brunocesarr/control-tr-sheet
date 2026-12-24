import 'server-only';

import type { GoogleSpreadsheetWorksheet } from 'google-spreadsheet';
import { after } from 'next/server';

import { serverEnv } from '@/configs/env.server';
import type { SessionClaims } from '@/helpers/jwt';
import { withRetry } from '@/helpers/utils';
import type { HistoryAction, HistoryEntry } from '@/interfaces/history';
import {
  appendHistoryToFirestore,
  ensureSheetHistoryImported,
  readHistoryFromFirestore,
  readHistoryPageFromFirestore,
  type HistoryPage,
  type HistoryQuery,
} from '@/repositories/history.firestore';
import {
  invalidateDocumentCache,
  loadDocument,
  type SheetChange,
} from '@/repositories/google.repository';

export type { HistoryPage, HistoryQuery };

/**
 * Append-only change log.
 *
 * Where it lives:
 *   • Firestore (collection `history`) when the Firebase service account is
 *     configured: the normal case. The spreadsheet's "Histórico" tab, used
 *     before, is copied over once on the first read and then left as it was
 *     (an archive; nothing writes to it anymore).
 *   • The "Histórico" tab otherwise (an environment without the service
 *     account), as before. That backend does not page: it answers one page
 *     and no cursor.
 *
 * Tab column order is the contract with people reading the tab. Append new
 * columns at the end only.
 */
export const HISTORY_HEADERS = [
  'Data (Brasília)',
  'Usuário',
  'E-mail',
  'Ação',
  'Linha',
  'CPF/CNPJ',
  'Nome',
  'CIB',
  'Antes',
  'Depois',
  'Chave',
] as const;

const TIME_ZONE = 'America/Sao_Paulo';

/** 'YYYY-MM-DD HH:mm:ss' in Brasília time: readable, and sorts as text. */
export function formatHistoryTime(date: Date): string {
  // sv-SE formats as ISO-like 'YYYY-MM-DD HH:mm:ss'.
  return date.toLocaleString('sv-SE', { timeZone: TIME_ZONE, hour12: false });
}

function toRow(entry: HistoryEntry): string[] {
  return [
    entry.at,
    entry.user,
    entry.email,
    entry.action,
    entry.row === null ? '' : String(entry.row),
    entry.cpf,
    entry.name,
    entry.cib,
    entry.before,
    entry.after,
    entry.rowKey,
  ];
}

function fromRow(values: (key: (typeof HISTORY_HEADERS)[number]) => string): HistoryEntry {
  const row = Number(values('Linha'));
  return {
    at: values('Data (Brasília)'),
    user: values('Usuário'),
    email: values('E-mail'),
    action: values('Ação') as HistoryAction,
    row: Number.isInteger(row) && row > 0 ? row : null,
    cpf: values('CPF/CNPJ'),
    name: values('Nome'),
    cib: values('CIB'),
    before: values('Antes'),
    after: values('Depois'),
    rowKey: values('Chave'),
  };
}

async function findHistorySheet(): Promise<GoogleSpreadsheetWorksheet | null> {
  const doc = await loadDocument();
  return doc.sheetsByTitle[serverEnv.historyTabName] ?? null;
}

/**
 * The tab, created on first use. A concurrent first write may create it in
 * between, so a failed addSheet is retried once against fresh metadata.
 */
async function ensureHistorySheet(): Promise<GoogleSpreadsheetWorksheet> {
  const existing = await findHistorySheet();
  if (existing) return existing;

  try {
    const doc = await loadDocument();
    return await doc.addSheet({
      title: serverEnv.historyTabName,
      headerValues: [...HISTORY_HEADERS],
      gridProperties: { rowCount: 1000, columnCount: HISTORY_HEADERS.length, frozenRowCount: 1 },
    });
  } catch (error) {
    invalidateDocumentCache();
    const created = await findHistorySheet();
    if (created) return created;
    throw error;
  }
}

/** Appends run one at a time so the first-use creation cannot race itself. */
let appendQueue: Promise<unknown> = Promise.resolve();

/** Firestore when the service account is set (see the header comment). */
function usesFirestore(): boolean {
  return Boolean(serverEnv.firebaseAdmin);
}

export function appendHistory(entries: HistoryEntry[]): Promise<void> {
  if (entries.length === 0) return Promise.resolve();
  if (usesFirestore()) return appendHistoryToFirestore(entries);
  return appendHistoryToSheet(entries);
}

function appendHistoryToSheet(entries: HistoryEntry[]): Promise<void> {
  const run = appendQueue.then(async () => {
    const sheet = await ensureHistorySheet();
    // raw: true stores text exactly as given. Besides keeping CPFs and dates
    // as typed, it means a name like "=HYPERLINK(...)" can never become a
    // formula in the log.
    await withRetry(() => sheet.addRows(entries.map(toRow), { raw: true, insert: true }));
  });
  appendQueue = run.catch(() => undefined);
  return run;
}

/** Builds entries for one request's changes, stamped with who made them. */
export function toHistoryEntries(
  claims: SessionClaims,
  action: HistoryAction,
  changes: readonly SheetChange[],
  now = new Date()
): HistoryEntry[] {
  const at = formatHistoryTime(now);
  return changes.map((change) => ({
    at,
    user: claims.name?.trim() || '—',
    email: claims.email?.trim() || '',
    action,
    row: change.row,
    cpf: change.cpf,
    name: change.name,
    cib: change.cib,
    before: change.before,
    after: change.after,
    rowKey: change.rowKey,
  }));
}

/**
 * Records entries after the response is sent (next/server `after`), so the
 * log never slows a click down. Best effort: the sheet write has already
 * succeeded and cannot be rolled back, so a failure here is logged, not
 * surfaced to the user.
 */
export function recordHistory(entries: HistoryEntry[]): void {
  if (entries.length === 0) return;
  after(async () => {
    try {
      await appendHistory(entries);
    } catch (error) {
      console.error('[history] append failed', { entries: entries.length }, error);
    }
  });
}

/** Copies the old "Histórico" tab into Firestore the first time (see history.firestore). */
function ensureImported(): Promise<void> {
  return ensureSheetHistoryImported(() => readHistoryFromSheet({ limit: Number.MAX_SAFE_INTEGER }));
}

/** One page, newest first, with the cursor for the next one. */
export async function readHistoryPage(params: HistoryQuery): Promise<HistoryPage> {
  if (!usesFirestore()) {
    return { entries: await readHistoryFromSheet(params), nextCursor: null };
  }
  await ensureImported();
  return readHistoryPageFromFirestore(params);
}

/** Newest first. `rowKey` narrows to one record. First page only. */
export async function readHistory(params: HistoryQuery): Promise<HistoryEntry[]> {
  if (!usesFirestore()) return readHistoryFromSheet(params);
  await ensureImported();
  return readHistoryFromFirestore(params);
}

async function readHistoryFromSheet({
  limit,
  rowKey,
  from,
  to,
}: HistoryQuery): Promise<HistoryEntry[]> {
  const sheet = await findHistorySheet();
  if (!sheet) return [];

  const rows = await withRetry(() => sheet.getRows());
  const entries: HistoryEntry[] = [];
  for (let index = rows.length - 1; index >= 0 && entries.length < limit; index -= 1) {
    const row = rows[index];
    if (!row) continue;
    const entry = fromRow((key) => String(row.get(key) ?? '').trim());
    if (rowKey && entry.rowKey !== rowKey) continue;
    // 'YYYY-MM-DD HH:mm:ss' sorts as text, so dates compare as strings.
    if (from && entry.at.slice(0, 10) < from) continue;
    if (to && entry.at.slice(0, 10) > to) continue;
    entries.push(entry);
  }
  return entries;
}
