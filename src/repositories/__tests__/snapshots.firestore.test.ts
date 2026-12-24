import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  docs: new Map<string, { id: string; fields: Record<string, unknown> }>(),
}));

vi.mock('server-only', () => ({}));

/** In-memory helpers/firestore, encoding fields the way Firestore returns them. */
vi.mock('@/helpers/firestore', async () => {
  const actual = await vi.importActual<typeof import('@/helpers/firestore')>('@/helpers/firestore');
  const toDocument = (path: string, doc: { fields: Record<string, unknown> }) => ({
    name: `projects/p/databases/(default)/documents/${path}`,
    fields: actual.encodeFields(doc.fields as never),
  });
  return {
    ...actual,
    setDocuments: vi.fn(
      async (collection: string, docs: { id: string; fields: Record<string, unknown> }[]) => {
        for (const doc of docs) store.docs.set(`${collection}/${doc.id}`, doc);
      }
    ),
    deleteDocuments: vi.fn(async (collection: string, ids: string[]) => {
      for (const id of ids) store.docs.delete(`${collection}/${id}`);
    }),
    getDocument: vi.fn(async (collection: string, id: string) => {
      const doc = store.docs.get(`${collection}/${id}`);
      return doc ? toDocument(`${collection}/${id}`, doc) : null;
    }),
    queryDocuments: vi.fn(async (collection: string, options: { limit: number }) =>
      [...store.docs.entries()]
        .filter(([key]) => key.split('/').length === 2 && key.startsWith(`${collection}/`))
        .sort(
          ([, a], [, b]) =>
            (b.fields.createdAt as Date).getTime() - (a.fields.createdAt as Date).getTime()
        )
        .slice(0, options.limit)
        .map(([key, doc]) => toDocument(key, doc))
    ),
  };
});

const load = () => import('@/repositories/snapshots.firestore');

const grid = (count: number) => ({
  headers: ['STATUS', 'CPF', 'NOME'],
  rows: Array.from({ length: count }, (_, index) => ({
    row: index + 2,
    values: [index % 2 ? 'ENTREGUE' : 'NÃO ENTREGUE', `${index}`, `NOME ${index}`],
  })),
});

describe('snapshots', () => {
  beforeEach(() => store.docs.clear());

  it('splits big sheets into chunks and reads them back in order', async () => {
    const { saveSnapshot, readSnapshot, listSnapshots } = await load();
    await saveSnapshot('backups', '2026-12-24', grid(1201), {
      label: 'Cópia',
      createdBy: 'Automática',
      createdAt: new Date('2026-12-24T12:00:00Z'),
      total: 1201,
      done: 600,
      pending: 601,
    });

    expect([...store.docs.keys()].filter((key) => key.includes('/chunks/'))).toHaveLength(3);
    const snapshot = await readSnapshot('backups', '2026-12-24');
    expect(snapshot?.grid.rows).toHaveLength(1201);
    expect(snapshot?.grid.rows.at(-1)?.row).toBe(1202);
    expect(snapshot?.grid.headers).toEqual(['STATUS', 'CPF', 'NOME']);
    expect((await listSnapshots('backups'))[0]).toMatchObject({
      id: '2026-12-24',
      total: 1201,
      done: 600,
      rows: 1201,
    });
  });

  it('marks a season reset without losing its fields', async () => {
    const { saveSnapshot, markSeasonReset, getSnapshotSummary } = await load();
    await saveSnapshot('seasons', '2026-12-24-itr-2026', grid(2), {
      label: 'ITR 2026',
      createdBy: 'Ana',
      createdAt: new Date('2026-12-24T12:00:00Z'),
      total: 2,
      done: 1,
      pending: 1,
      resetDone: false,
    });
    await markSeasonReset('2026-12-24-itr-2026');
    expect(await getSnapshotSummary('seasons', '2026-12-24-itr-2026')).toMatchObject({
      label: 'ITR 2026',
      resetDone: true,
      done: 1,
      createdAt: '2026-12-24T12:00:00.000Z',
    });
  });

  it('deletes the summary and its chunks', async () => {
    const { saveSnapshot, deleteSnapshot } = await load();
    await saveSnapshot('backups', 'old', grid(3), {
      label: 'x',
      createdBy: 'y',
      createdAt: new Date(),
      total: 3,
      done: 1,
      pending: 2,
    });
    await deleteSnapshot('backups', 'old');
    expect(store.docs.size).toBe(0);
  });
});
