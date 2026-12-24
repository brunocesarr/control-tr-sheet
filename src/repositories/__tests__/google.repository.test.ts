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
  deletes: 0,
  /** Rows appended to the history tab, and how they were sent. */
  history: null as null | { headers: string[]; rows: string[][]; rawFlags: boolean[] },
  formats: new Map<string, unknown>(),
}));

function reset(rows: (string | null)[][], headers: string[] = HEADERS) {
  sheet.grid = [headers, ...rows].map((row) => [...row]);
  sheet.formats.clear();
  sheet.loaded.clear();
  sheet.saves = 0;
  sheet.deletes = 0;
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
    rowCount: 1000,
    get columnCount() {
      return (sheet.grid[0] ?? []).length;
    },
    async resize() {},
    async loadHeaderRow() {},
    async getRows(options?: { offset?: number; limit?: number }) {
      const start = 1 + (options?.offset ?? 0);
      const end = options?.limit ? start + options.limit : undefined;
      return sheet.grid.slice(start, end).map((values, index) => ({
        rowNumber: start + index + 1,
        get: (header: string) => values[(sheet.grid[0] ?? []).indexOf(header)] ?? undefined,
        async delete() {
          sheet.deletes += 1;
          sheet.grid.splice(start + index, 1);
        },
      }));
    },
    async loadCells(ranges: string | string[]) {
      for (const range of [ranges].flat()) {
        const [from, to] = range.split(':');
        if (!to) {
          sheet.loaded.add(range);
          continue;
        }
        // 'A5:G7' → every cell in the block, as the real library loads them.
        const start = parseA1(from!);
        const end = parseA1(to);
        for (let row = start.row; row <= end.row; row += 1) {
          for (let column = start.column; column <= end.column; column += 1) {
            let letters = '';
            for (let n = column; n >= 0; n = Math.floor(n / 26) - 1) {
              letters = String.fromCharCode((n % 26) + 65) + letters;
            }
            sheet.loaded.add(`${letters}${row + 1}`);
          }
        }
      }
    },
    getCellByA1(a1: string) {
      if (!sheet.loaded.has(a1)) throw new Error(`Cell ${a1} not loaded`);
      const { row, column } = parseA1(a1);
      return {
        get value() {
          return sheet.grid[row]?.[column] ?? null;
        },
        set value(next: string | number | null) {
          (sheet.grid[row] ??= [])[column] = next;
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

describe('appendRecord', () => {
  beforeEach(() => reset([ANA, BRUNO, CARLA]));

  const input = {
    cpf: '935.411.347-80',
    name: 'DIANA',
    cib: '4.000.000-4',
    imovelRural: 'FAZENDA D',
    observations: '',
    hasDone: false,
  };

  it("writes the row after the last one in use, in the sheet's format", async () => {
    const { record, change } = await repository.appendRecord(input);

    expect(sheet.grid[4]).toEqual([
      undefined,
      'NÃO ENTREGUE',
      '935.411.347-80',
      'DIANA',
      '4.000.000-4',
      'FAZENDA D',
    ]);
    expect(sheet.saves).toBe(1);
    expect(record).toMatchObject({ cellRange: 'B5', name: 'DIANA', hasDone: false });
    expect(change).toMatchObject({ row: 5, before: '', after: 'NÃO ENTREGUE' });

    // It reads back like any other row, with the same identity.
    const rows = await repository.getSheet();
    expect(rows.at(-1)).toMatchObject({ cellRange: 'B5', rowKey: record.rowKey });
  });

  it('keeps blank rows in the middle, and writes after them', async () => {
    sheet.grid.push(['', '', '', '', '', '', '']);
    sheet.grid.push(['', 'NÃO ENTREGUE', '', '', '', '', null]); // status only: in use
    const { record } = await repository.appendRecord({ ...input, hasDone: true });
    expect(record.cellRange).toBe('B7');
    expect(sheet.grid[6]?.[1]).toBe('ENTREGUE');
  });

  it('refuses a record with the same CPF/CNPJ and CIB', async () => {
    await expect(
      repository.appendRecord({ ...input, cpf: '529.982.247-25', cib: '2.000.000-2' })
    ).rejects.toMatchObject({ name: 'DuplicateRecordError', row: 3 });
    expect(sheet.saves).toBe(0);
  });

  it('accepts another property of an existing producer', async () => {
    const { record } = await repository.appendRecord({
      ...input,
      cpf: '529.982.247-25',
      name: 'BRUNO',
      cib: '5.000.000-5',
    });
    expect(record.cellRange).toBe('B5');
  });

  it('refuses text that Sheets would run as a formula', async () => {
    await expect(
      repository.appendRecord({ ...input, imovelRural: '=IMPORTXML("x")' })
    ).rejects.toThrow('"="');
    expect(sheet.saves).toBe(0);
  });
});

describe('deleteRecord', () => {
  beforeEach(() => reset([ANA, BRUNO, CARLA]));

  it('deletes the row, moves the rest up, and reports what was there', async () => {
    const { BRUNO: bruno } = await readTargets();
    const change = await repository.deleteRecord(bruno!);

    expect(sheet.deletes).toBe(1);
    expect(sheet.grid.map((row) => row[3])).toEqual(['NOME', 'ANA', 'CARLA']);
    expect(change).toMatchObject({ row: 3, name: 'BRUNO', before: 'NÃO ENTREGUE', after: '' });
  });

  it('refuses when the row now holds another record', async () => {
    const { BRUNO: bruno } = await readTargets(); // B3
    sheet.grid.splice(1, 1); // ANA deleted in Sheets: CARLA is now on row 3

    await expect(repository.deleteRecord(bruno!)).rejects.toBeInstanceOf(RowMismatchError);
    expect(sheet.deletes).toBe(0);
    expect(sheet.grid.map((row) => row[3])).toEqual(['NOME', 'BRUNO', 'CARLA']);
  });

  it('only ever targets the STATUS column reference', async () => {
    const { ANA: ana } = await readTargets();
    await expect(repository.deleteRecord({ ...ana!, cellRange: 'D2' })).rejects.toThrow(
      'Escrita bloqueada'
    );
    expect(sheet.deletes).toBe(0);
  });
});

describe('updateRecord', () => {
  beforeEach(() => reset([ANA, BRUNO, CARLA]));

  const fieldsOf = (row: (string | null)[]) => ({
    cpf: String(row[2]),
    name: String(row[3]),
    cib: String(row[4]),
    imovelRural: String(row[5]),
  });

  it('writes only what changed and describes it', async () => {
    const { ANA: ana } = await readTargets();
    const { rowKey, change } = await repository.updateRecord(ana!, {
      ...fieldsOf(ANA),
      name: 'ANA MARIA',
      imovelRural: 'FAZENDA NOVA',
    });

    expect(sheet.grid[1]?.slice(2, 6)).toEqual([
      '111.444.777-35',
      'ANA MARIA',
      '1.000.000-1',
      'FAZENDA NOVA',
    ]);
    expect(rowKey).toBe(ana!.rowKey); // CPF and CIB did not change
    expect(change).toMatchObject({
      row: 2,
      before: 'Nome: ANA · Imóvel: FAZENDA A',
      after: 'Nome: ANA MARIA · Imóvel: FAZENDA NOVA',
    });
  });

  it('saves nothing when nothing changed', async () => {
    const { ANA: ana } = await readTargets();
    const result = await repository.updateRecord(ana!, fieldsOf(ANA));
    expect(result.change).toBeNull();
    expect(sheet.saves).toBe(0);
  });

  it('gives the record its new identity when CPF or CIB change', async () => {
    const { ANA: ana } = await readTargets();
    const { rowKey } = await repository.updateRecord(ana!, {
      ...fieldsOf(ANA),
      cib: '9.000.000-9',
    });
    expect(rowKey).not.toBe(ana!.rowKey);
    const rows = await repository.getSheet();
    expect(rows[0]?.rowKey).toBe(rowKey);
  });

  it("refuses an identity that is another row's", async () => {
    const { ANA: ana } = await readTargets();
    await expect(
      repository.updateRecord(ana!, { ...fieldsOf(BRUNO), name: 'ANA' })
    ).rejects.toMatchObject({ name: 'DuplicateRecordError', row: 3 });
    expect(sheet.saves).toBe(0);
  });

  it('refuses when the row now holds another record', async () => {
    const { BRUNO: bruno } = await readTargets();
    sheet.grid.splice(1, 1);
    await expect(
      repository.updateRecord(bruno!, { ...fieldsOf(BRUNO), name: 'BRUNO X' })
    ).rejects.toBeInstanceOf(RowMismatchError);
    expect(sheet.saves).toBe(0);
  });
});

describe('appendRecords', () => {
  beforeEach(() => reset([ANA, BRUNO, CARLA]));

  const record = (cpf: string, name: string, cib: string) => ({
    cpf,
    name,
    cib,
    imovelRural: '',
    observations: '',
    hasDone: false,
  });

  it('writes the new ones in consecutive rows, in one save, and skips the rest', async () => {
    const result = await repository.appendRecords([
      record('935.411.347-80', 'DIANA', '4.000.000-4'),
      record('529.982.247-25', 'BRUNO', '2.000.000-2'), // already row 3
      record('935.411.347-80', 'DIANA', '4.000.000-4'), // repeated in the batch
      record('935.411.347-80', 'DIANA', '5.000.000-5'), // another property
    ]);

    expect(result.added.map((item) => [item.index, item.record.cellRange])).toEqual([
      [0, 'B5'],
      [3, 'B6'],
    ]);
    expect(result.skipped).toEqual([
      { index: 1, row: 3 },
      { index: 2, row: null },
    ]);
    expect(sheet.saves).toBe(1);
    expect(sheet.grid[5]?.[4]).toBe('5.000.000-5');
  });

  it('writes nothing when every record is already there', async () => {
    const result = await repository.appendRecords([record('111.444.777-35', 'ANA', '1.000.000-1')]);
    expect(result.added).toEqual([]);
    expect(sheet.saves).toBe(0);
  });
});
