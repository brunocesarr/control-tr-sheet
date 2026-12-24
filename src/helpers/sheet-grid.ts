import { parseSheetDate } from '@/helpers/delivery-pace';
import { rowIdentityKey } from '@/helpers/row-identity';
import { COLUMN_ALIASES, HeaderResolver } from '@/helpers/sheet-headers';
import { parseStatus } from '@/helpers/sheet-status';

/**
 * The data tab exactly as it was at one moment: every column, as text.
 * Stored by season closes and daily backups, so nothing the app does not
 * know about (other columns) is lost.
 */
export interface SheetGrid {
  headers: string[];
  /** Rows in use, with their sheet row number. */
  rows: { row: number; values: string[] }[];
}

/** One record read back from a grid, with the fields the app works with. */
export interface GridRecord {
  row: number;
  rowKey: string;
  hasDone: boolean;
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
  observations: string;
  deliveredAt?: string;
}

/** Same header rules as the live sheet, so old snapshots read the same way. */
export function gridToRecords(grid: SheetGrid): GridRecord[] {
  const headers = new HeaderResolver(grid.headers);
  const column = (aliases: readonly string[]) => headers.find(aliases)?.index;
  const at = {
    status: column(COLUMN_ALIASES.status),
    cpf: column(COLUMN_ALIASES.cpf),
    name: column(COLUMN_ALIASES.name),
    cib: column(COLUMN_ALIASES.cib),
    imovelRural: column(COLUMN_ALIASES.imovelRural),
    observations: column(COLUMN_ALIASES.observations),
    deliveredAt: column(COLUMN_ALIASES.deliveredAt),
  };
  const read = (values: readonly string[], index: number | undefined) =>
    index === undefined ? '' : (values[index] ?? '').trim();

  return grid.rows
    .map(({ row, values }) => {
      const cpf = read(values, at.cpf);
      const name = read(values, at.name);
      const cib = read(values, at.cib);
      return {
        row,
        rowKey: rowIdentityKey({ cpf, cib, name }),
        hasDone: parseStatus(read(values, at.status)),
        cpf,
        name,
        cib,
        imovelRural: read(values, at.imovelRural),
        observations: read(values, at.observations),
        deliveredAt: parseSheetDate(read(values, at.deliveredAt)) ?? undefined,
      };
    })
    .filter((record) => record.cpf !== '' || record.name !== '');
}

/** Delivered / pending / total of a grid. */
export function summariseGrid(grid: SheetGrid) {
  const records = gridToRecords(grid);
  const done = records.filter((record) => record.hasDone).length;
  return { total: records.length, done, pending: records.length - done };
}

/** The grid as a CSV Excel pt-BR opens correctly (all columns, as stored). */
export function gridToCsv(grid: SheetGrid): string {
  const escape = (value: string) => {
    const raw = value.replace(/\r?\n/g, ' ').trim();
    const guarded = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return /[";\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
  };
  const lines = [
    ['LINHA', ...grid.headers].map(escape).join(';'),
    ...grid.rows.map(({ row, values }) =>
      [String(row), ...grid.headers.map((_, index) => values[index] ?? '')].map(escape).join(';')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
