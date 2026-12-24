import { beforeEach, describe, expect, it, vi } from 'vitest';

import { decodeHistoryCursor } from '@/helpers/history-cursor';
import type { HistoryEntry } from '@/interfaces/history';

const store = vi.hoisted(() => ({
  docs: new Map<string, { id: string; fields: Record<string, unknown> }>(),
  writes: 0,
  failNextGet: false,
}));

/**
 * In-memory stand-in for helpers/firestore: documents keep the plain fields
 * they were written with, encoded the way Firestore returns them.
 *
 * Ordering mirrors the real query: newest `at` first, then document name
 * descending as the tie-breaker. `startAfter` takes [Date, { reference }],
 * as history.firestore sends it.
 */
vi.mock('@/helpers/firestore', async () => {
  const actual = await vi.importActual<typeof import('@/helpers/firestore')>('@/helpers/firestore');
  const toDocument = (
    collection: string,
    doc: { id: string; fields: Record<string, unknown> }
  ) => ({
    name: `${collection}/${doc.id}`,
    fields: actual.encodeFields(doc.fields as never),
  });
  const time = (doc: { fields: Record<string, unknown> }) => (doc.fields.at as Date).getTime();
  return {
    ...actual,
    // Same shape as the stored keys and document names above; no project id needed.
    documentName: (collection: string, id: string) => `${collection}/${id}`,
    setDocuments: vi.fn(
      async (collection: string, docs: { id: string; fields: Record<string, unknown> }[]) => {
        for (const doc of docs) {
          store.writes += 1;
          store.docs.set(`${collection}/${doc.id}`, doc);
        }
      }
    ),
    getDocument: vi.fn(async (collection: string, id: string) => {
      const doc = store.docs.get(`${collection}/${id}`);
      return doc ? toDocument(collection, doc) : null;
    }),
    queryDocuments: vi.fn(
      async (
        collection: string,
        options: {
          where?: Record<string, string>;
          orderBy?: { field: string } | readonly { field: string }[];
          startAfter?: readonly unknown[];
          limit: number;
        }
      ) => {
        let docs = [...store.docs.entries()]
          .filter(([key]) => key.startsWith(`${collection}/`))
          .map(([key, doc]) => ({ key, doc }));
        for (const [field, value] of Object.entries(options.where ?? {})) {
          docs = docs.filter(({ doc }) => doc.fields[field] === value);
        }
        if (options.orderBy) {
          docs.sort(
            (a, b) => time(b.doc) - time(a.doc) || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0)
          );
        }
        if (options.startAfter) {
          const [at, ref] = options.startAfter as [Date, { reference: string }];
          docs = docs.filter(
            ({ key, doc }) =>
              time(doc) < at.getTime() || (time(doc) === at.getTime() && key < ref.reference)
          );
        }
        return docs.slice(0, options.limit).map(({ doc }) => toDocument(collection, doc));
      }
    ),
  };
});

const entry = (
  at: string,
  rowKey: string,
  overrides: Partial<HistoryEntry> = {}
): HistoryEntry => ({
  at,
  user: 'Ana',
  email: 'ana@x.com',
  action: 'Status',
  row: 7,
  cpf: '111.444.777-35',
  name: 'FULANO',
  cib: '1.000.000-0',
  before: 'NÃO ENTREGUE',
  after: 'ENTREGUE',
  rowKey,
  ...overrides,
});

async function load() {
  vi.resetModules();
  return import('@/repositories/history.firestore');
}

beforeEach(() => {
  store.docs.clear();
  store.writes = 0;
});

describe('history in Firestore', () => {
  it('converts Brasília wall-clock text to a timestamp', async () => {
    const { brasiliaTextToDate } = await load();
    expect(brasiliaTextToDate('2026-12-24 09:30:00')?.toISOString()).toBe(
      '2026-12-24T12:30:00.000Z'
    );
    expect(brasiliaTextToDate('2026-12-24 09:30')?.toISOString()).toBe('2026-12-24T12:30:00.000Z');
    expect(brasiliaTextToDate('ontem')).toBeNull();
  });

  it('round-trips an entry, including a whole-sheet action without a row', async () => {
    const { appendHistoryToFirestore, readHistoryFromFirestore } = await load();
    const reset = entry('2026-12-24 10:00:00', '', {
      action: 'Zerar temporada',
      row: null,
      cpf: '',
      name: '2093 registros',
    });
    await appendHistoryToFirestore([entry('2026-12-24 09:00:00', 'aaaa1111'), reset]);

    const all = await readHistoryFromFirestore({ limit: 10 });
    expect(all).toEqual([reset, entry('2026-12-24 09:00:00', 'aaaa1111')]);
  });

  it('reads newest first, honours the limit, and narrows to one record', async () => {
    const { appendHistoryToFirestore, readHistoryFromFirestore } = await load();
    await appendHistoryToFirestore([
      entry('2026-12-20 08:00:00', 'aaaa1111'),
      entry('2026-12-22 08:00:00', 'bbbb2222'),
      entry('2026-12-23 08:00:00', 'aaaa1111'),
    ]);

    expect((await readHistoryFromFirestore({ limit: 2 })).map((item) => item.at)).toEqual([
      '2026-12-23 08:00:00',
      '2026-12-22 08:00:00',
    ]);
    expect(
      (await readHistoryFromFirestore({ limit: 10, rowKey: 'aaaa1111' })).map((item) => item.at)
    ).toEqual(['2026-12-23 08:00:00', '2026-12-20 08:00:00']);
  });

  it('imports the spreadsheet history once, without duplicates', async () => {
    const { ensureSheetHistoryImported, readHistoryFromFirestore } = await load();
    const sheet = vi.fn(async () => [
      entry('2026-12-02 08:00:00', 'bbbb2222'),
      entry('2026-12-01 08:00:00', 'aaaa1111'),
    ]);

    await ensureSheetHistoryImported(sheet);
    await ensureSheetHistoryImported(sheet);
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(await readHistoryFromFirestore({ limit: 10 })).toHaveLength(2);

    // Another server instance: the marker stops it from importing again.
    const other = await load();
    await other.ensureSheetHistoryImported(sheet);
    expect(sheet).toHaveBeenCalledTimes(1);
  });

  it('gives imported rows stable ids, so a repeated import overwrites', async () => {
    const { importId } = await load();
    const first = entry('2026-12-01 08:00:00', 'aaaa1111');
    expect(importId(first, 0)).toBe(importId({ ...first }, 0));
    expect(importId(first, 0)).not.toBe(importId(first, 1));
  });
});

describe('history pages', () => {
  it('pages with a cursor, without skipping entries that share a timestamp', async () => {
    const { appendHistoryToFirestore, readHistoryPageFromFirestore } = await load();
    // A bulk action stamps every entry with the same second.
    await appendHistoryToFirestore([
      entry('2026-12-24 10:00:00', 'aaaa1111'),
      entry('2026-12-24 10:00:00', 'bbbb2222'),
      entry('2026-12-24 10:00:00', 'cccc3333'),
      entry('2026-12-23 08:00:00', 'dddd4444'),
    ]);

    const first = await readHistoryPageFromFirestore({ limit: 2 });
    expect(first.entries).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();

    const cursor = decodeHistoryCursor(first.nextCursor!);
    expect(cursor).not.toBeNull();
    const second = await readHistoryPageFromFirestore({ limit: 2, cursor: cursor! });
    expect(second.entries).toHaveLength(2);
    expect(second.nextCursor).toBeNull();

    const keys = [...first.entries, ...second.entries].map((item) => item.rowKey);
    expect(new Set(keys).size).toBe(4);
    expect(keys[3]).toBe('dddd4444');
  });

  it("pages one record's changes and has no cursor on the last page", async () => {
    const { appendHistoryToFirestore, readHistoryPageFromFirestore } = await load();
    await appendHistoryToFirestore([
      entry('2026-12-20 08:00:00', 'aaaa1111'),
      entry('2026-12-21 08:00:00', 'bbbb2222'),
      entry('2026-12-22 08:00:00', 'aaaa1111'),
      entry('2026-12-23 08:00:00', 'aaaa1111'),
    ]);

    const first = await readHistoryPageFromFirestore({ limit: 2, rowKey: 'aaaa1111' });
    expect(first.entries.map((item) => item.at)).toEqual([
      '2026-12-23 08:00:00',
      '2026-12-22 08:00:00',
    ]);

    const second = await readHistoryPageFromFirestore({
      limit: 2,
      rowKey: 'aaaa1111',
      cursor: decodeHistoryCursor(first.nextCursor!)!,
    });
    expect(second.entries.map((item) => item.at)).toEqual(['2026-12-20 08:00:00']);
    expect(second.nextCursor).toBeNull();

    const everything = await readHistoryPageFromFirestore({ limit: 10 });
    expect(everything.entries).toHaveLength(4);
    expect(everything.nextCursor).toBeNull();
  });
});

describe('history periods', () => {
  it('turns Brasília days into instants, end exclusive', async () => {
    const { dayStart } = await load();
    expect(dayStart('2026-12-01')?.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(dayStart('2026-12-31', 1)?.toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(dayStart(undefined)).toBeNull;
  });
});
