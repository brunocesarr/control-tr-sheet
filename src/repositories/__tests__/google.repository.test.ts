import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * google.repository against an in-memory sheet.
 *
 * What matters here is the write guard: a write must land only if the row at
 * that position is still the record the client saw. The fake mirrors the
 * parts of google-spreadsheet the repository relies on, including that
 * getCellByA1() throws for a cell that was never loaded (so a guard that
 * forgot to load the identity cells would fail here, as it would in prod).
 */

const HEADERS = ['Coluna 1', 'STATUS', 'CPF', 'NOME', 'CIB', 'IMOVEL RURAL', 'OBSERVAÇÕES'];

const sheet = vi.hoisted(() => ({
  grid: [] as (string | number | null)[][],
  loaded: new Set<string>(),
  saves: 0,
  /** Rows appended to the history tab, and how they were sent. */
  history: null as null | { headers: string[]; rows: string[][]; rawFlags: boolean[] },
  formats: new Map<string, unknown>(),
}));

function reset(rows: (string | null)[][], headers: string[] = HEADERS) {
  sheet.grid = [headers, ...rows].map((row) => [...row]);
  sheet.formats.clear();
  sheet.loaded.clear();
  sheet.saves = 0;
  sheet.history = null;
}

/** Simulates someone inserting a row in Google Sheets above `beforeRow` (1-based). */
function insertRowAbove(beforeRow: number, row: (string | null)[]) {
  sheet.grid.splice(beforeRow - 1, 0, [...row]);
}

vi.mock('@/configs/env.server', () => ({
  serverEnv: {
    googleSheetId: 'sheet-id',
    googleSheetTabName: 'Lista',
    historyTabName: 'Histórico',
    sheetStatusLabels: { done: 'ENTREGUE', pending: 'NÃO ENTREGUE' },
    sheetStatusWriteMode: 'text',
  },
}));

// `after` runs the callback once the response is sent; in tests, right away.
vi.mock('next/server', () => ({
  after: (task: () => unknown) => void task(),
}));

vi.mock('@/repositories/base/apiGoogleSheet', () => ({
  getSpreadSheetAccountAuth: () => ({}),
}));

vi.mock('google-spreadsheet', () => {
  const parseA1 = (a1: string) => {
    const match = /^([A-Z]+)(\d+)$/.exec(a1);
    if (!match) throw new Error(`bad A1 ${a1}`);
    const [, letters = '', digits = ''] = match;
    const column = [...letters].reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    return { row: Number(digits) - 1, column };
  };

  const worksheet = {
    get headerValues() {
      return sheet.grid[0] as string[];
    },
    async loadHeaderRow() {},
    async getRows() {
      return sheet.grid.slice(1).map((values, index) => ({
        rowNumber: index + 2,
        get: (header: string) => values[(sheet.grid[0] ?? []).indexOf(header)] ?? undefined,
      }));
    },
    async loadCells(ranges: string | string[]) {
      for (const range of [ranges].flat()) sheet.loaded.add(range);
    },
    getCellByA1(a1: string) {
      if (!sheet.loaded.has(a1)) throw new Error(`Cell ${a1} not loaded`);
      const { row, column } = parseA1(a1);
      return {
        get value() {
          return sheet.grid[row]?.[column] ?? null;
        },
        set value(next: string | number | null) {
          const target = sheet.grid[row];
          if (target) target[column] = next;
        },
        get formattedValue() {
          return sheet.grid[row]?.[column] ?? null;
        },
        set numberFormat(format: unknown) {
          sheet.formats.set(a1, format);
        },
      };
    },
    async saveUpdatedCells() {
      sheet.saves += 1;
    },
  };

  const historySheet = () => ({
    async addRows(rows: string[][], options?: { raw?: boolean }) {
      sheet.history?.rows.push(...rows);
      sheet.history?.rawFlags.push(Boolean(options?.raw));
    },
    async getRows() {
      const headers = sheet.history?.headers ?? [];
      return (sheet.history?.rows ?? []).map((values) => ({
        get: (header: string) => values[headers.indexOf(header)],
      }));
    },
  });

  class GoogleSpreadsheet {
    get sheetsByTitle() {
      return sheet.history ? { Lista: worksheet, Histórico: historySheet() } : { Lista: worksheet };
    }
    async loadInfo() {}
    async addSheet({ headerValues }: { headerValues: string[] }) {
      sheet.history = { headers: headerValues, rows: [], rawFlags: [] };
      return historySheet();
    }
  }

  return { GoogleSpreadsheet };
});

const repository = await import('@/repositories/google.repository');
const history = await import('@/repositories/history.repository');
const { RowMismatchError } = await import('@/helpers/row-identity');

const ANA = ['', 'NÃO ENTREGUE', '111.444.777-35', 'ANA', '1.000.000-1', 'FAZENDA A', null];
const BRUNO = ['', 'NÃO ENTREGUE', '529.982.247-25', 'BRUNO', '2.000.000-2', 'FAZENDA B', null];
const CARLA = ['', 'ENTREGUE', '390.533.447-05', 'CARLA', '3.000.000-3', 'FAZENDA C', 'ok'];

async function readTargets() {
  const rows = await repository.getSheet();
  return Object.fromEntries(
    rows.map((row) => [row.name, { cellRange: row.cellRange, rowKey: row.rowKey }])
  );
}

describe('google.repository write guard', () => {
  beforeEach(() => reset([ANA, BRUNO, CARLA]));

  it('issues a row key with every row', async () => {
    const rows = await repository.getSheet();
    expect(rows.map((row) => row.cellRange)).toEqual(['B2', 'B3', 'B4']);
    expect(new Set(rows.map((row) => row.rowKey)).size).toBe(3);
  });

  it('writes when the row is unchanged, and reports what changed', async () => {
    const { ANA: ana } = await readTargets();
    const change = await repository.updateStatus(ana!, true);
    expect(sheet.grid[1]?.[1]).toBe('ENTREGUE');
    expect(sheet.saves).toBe(1);
    expect(change).toMatchObject({
      row: 2,
      name: 'ANA',
      cpf: '111.444.777-35',
      before: 'NÃO ENTREGUE',
      after: 'ENTREGUE',
    });
  });

  it('refuses a status write after a row was inserted above it', async () => {
    const { BRUNO: bruno } = await readTargets(); // B3
    insertRowAbove(3, ['', 'NÃO ENTREGUE', '000.000.001-91', 'NOVO', '9', 'X', null]);

    await expect(repository.updateStatus(bruno!, true)).rejects.toBeInstanceOf(RowMismatchError);
    // B3 now holds NOVO, and it was not touched; nothing was saved.
    expect(sheet.grid[2]?.[3]).toBe('NOVO');
    expect(sheet.grid[2]?.[1]).toBe('NÃO ENTREGUE');
    expect(sheet.saves).toBe(0);
  });

  it('refuses an observation write to a row that moved', async () => {
    const { CARLA: carla } = await readTargets(); // B4
    sheet.grid.splice(1, 1); // ANA deleted: CARLA moves up to row 3
    await expect(repository.updateObservations(carla!, 'nota')).rejects.toBeInstanceOf(
      RowMismatchError
    );
    expect(sheet.saves).toBe(0);
  });

  it('is all-or-nothing for bulk writes', async () => {
    const { ANA: ana, BRUNO: bruno } = await readTargets();
    insertRowAbove(3, ['', 'NÃO ENTREGUE', '000.000.001-91', 'NOVO', '9', 'X', null]);

    await expect(repository.updateAllStatus([ana!, bruno!], true)).rejects.toBeInstanceOf(
      RowMismatchError
    );
    // ANA was still in place, but nothing was written for her either.
    expect(sheet.grid[1]?.[1]).toBe('NÃO ENTREGUE');
    expect(sheet.saves).toBe(0);
  });

  it('accepts a name correction on the same row (key is CPF + CIB)', async () => {
    const { ANA: ana } = await readTargets();
    const row = sheet.grid[1];
    if (row) row[3] = 'ANA MARIA';
    await repository.updateStatus(ana!, true);
    expect(sheet.saves).toBe(1);
  });
});

describe('history log', () => {
  beforeEach(() => reset([ANA, BRUNO, CARLA]));

  const claims = {
    sub: 'u1',
    sessionId: 's1',
    name: 'Bruna',
    email: 'bruna@example.invalid',
    isAdmin: true,
  };

  it('formats time in Brasília as sortable text', () => {
    // 15:00 UTC is 12:00 in São Paulo (UTC-3, no DST since 2019).
    expect(history.formatHistoryTime(new Date('2026-12-22T15:00:00Z'))).toBe('2026-12-22 12:00:00');
  });

  it('creates the tab on first use and stores values literally', async () => {
    const { ANA: ana } = await readTargets();
    const change = await repository.updateStatus(ana!, true);
    await history.appendHistory(history.toHistoryEntries(claims, 'Status', [change]));

    expect(sheet.history?.headers).toEqual([...history.HISTORY_HEADERS]);
    expect(sheet.history?.rawFlags).toEqual([true]); // no formula injection
    expect(sheet.history?.rows[0]).toEqual([
      expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/),
      'Bruna',
      'bruna@example.invalid',
      'Status',
      '2',
      '111.444.777-35',
      'ANA',
      '1.000.000-1',
      'NÃO ENTREGUE',
      'ENTREGUE',
      ana!.rowKey,
    ]);
  });

  it('reads newest first and filters by record', async () => {
    const { ANA: ana, BRUNO: bruno } = await readTargets();
    await history.appendHistory(
      history.toHistoryEntries(claims, 'Status', [
        await repository.updateStatus(ana!, true),
        await repository.updateStatus(bruno!, true),
      ])
    );
    await history.appendHistory(
      history.toHistoryEntries(claims, 'Status', [await repository.updateStatus(ana!, false)])
    );

    const all = await history.readHistory({ limit: 10 });
    expect(all.map((entry) => `${entry.name}:${entry.after}`)).toEqual([
      'ANA:NÃO ENTREGUE',
      'BRUNO:ENTREGUE',
      'ANA:ENTREGUE',
    ]);

    const anaOnly = await history.readHistory({ limit: 10, rowKey: ana!.rowKey });
    expect(anaOnly).toHaveLength(2);
    expect(await history.readHistory({ limit: 1 })).toHaveLength(1);
  });

  it('returns an empty list before anything was logged', async () => {
    expect(await history.readHistory({ limit: 10 })).toEqual([]);
  });
});

describe('delivery date column', () => {
  const WITH_DATE = [...HEADERS, 'DATA ENTREGA'];
  const row = (status: string, cpf: string, name: string, date: string | null) => [
    '',
    status,
    cpf,
    name,
    '1',
    'X',
    null,
    date,
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
    reset(
      [
        row('NÃO ENTREGUE', '111.444.777-35', 'ANA', null),
        row('ENTREGUE', '529.982.247-25', 'BRUNO', '10/12/2026'),
      ],
      WITH_DATE
    );
  });

  afterEach(() => vi.useRealTimers());

  it('reads the date as ISO', async () => {
    const rows = await repository.getSheet();
    expect(rows.map((r) => r.deliveredAt)).toEqual([undefined, '2026-12-10']);
  });

  it('stamps today as a real date when a record is delivered', async () => {
    const { ANA: ana } = await readTargets();
    await repository.updateStatus(ana!, true);
    expect(sheet.grid[1]?.[7]).toBe(46378); // 2026-12-22 as a Sheets serial
    expect(sheet.formats.get('H2')).toEqual({ type: 'DATE', pattern: 'dd/mm/yyyy' });
  });

  it('clears it when the record goes back to pending', async () => {
    const { BRUNO: bruno } = await readTargets();
    await repository.updateStatus(bruno!, false);
    expect(sheet.grid[2]?.[7]).toBeNull();
  });

  it('keeps the original date when "entregue" is sent again', async () => {
    const { BRUNO: bruno } = await readTargets();
    await repository.updateStatus(bruno!, true);
    expect(sheet.grid[2]?.[7]).toBe('10/12/2026');
  });

  it('stamps every row of a bulk update', async () => {
    const { ANA: ana, BRUNO: bruno } = await readTargets();
    await repository.updateAllStatus([ana!, bruno!], true);
    expect(sheet.grid[1]?.[7]).toBe(46378);
    expect(sheet.grid[2]?.[7]).toBe('10/12/2026');
  });

  it('does nothing extra on a sheet without the column', async () => {
    reset([ANA]);
    const { ANA: ana } = await readTargets();
    await repository.updateStatus(ana!, true);
    expect(sheet.grid[1]).toHaveLength(HEADERS.length);
    expect(sheet.formats.size).toBe(0);
  });
});
