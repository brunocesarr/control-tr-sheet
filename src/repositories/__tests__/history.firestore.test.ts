import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HistoryEntry } from '@/interfaces/history';

const store = vi.hoisted(() => ({
  docs: new Map<string, { id: string; fields: Record<string, unknown> }>(),
  writes: 0,
  failNextGet: false,
}));

/**
 * In-memory stand-in for helpers/firestore: documents keep the plain fields
 * they were written with, encoded the way Firestore returns them.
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
  return {
    ...actual,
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
        options: { where?: Record<string, string>; orderBy?: { field: string }; limit: number }
      ) => {
        let docs = [...store.docs.entries()]
          .filter(([key]) => key.startsWith(`${collection}/`))
          .map(([, doc]) => doc);
        for (const [field, value] of Object.entries(options.where ?? {})) {
          docs = docs.filter((doc) => doc.fields[field] === value);
        }
        if (options.orderBy) {
          docs.sort((a, b) => (b.fields.at as Date).getTime() - (a.fields.at as Date).getTime());
        }
        return docs.slice(0, options.limit).map((doc) => toDocument(collection, doc));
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

describe('history periods', () => {
  it('turns Brasília days into instants, end exclusive', async () => {
    const { dayStart } = await load();
    expect(dayStart('2026-12-01')?.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(dayStart('2026-12-31', 1)?.toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(dayStart(undefined)).toBeUndefined();
  });
});
