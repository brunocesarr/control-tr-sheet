import { describe, expect, it } from 'vitest';

import { rowIdentityKey } from '@/helpers/row-identity';
import { gridToCsv, gridToRecords, summariseGrid } from '@/helpers/sheet-grid';

const grid = {
  headers: ['Coluna 1', 'STATUS', 'CPF', 'NOME', 'CIB', 'IMOVEL RURAL', 'OBSERVAÇÕES'],
  rows: [
    { row: 2, values: ['', 'ENTREGUE', '111.444.777-35', 'ANA', '1.000.000-1', 'FAZ A', ''] },
    { row: 3, values: ['', 'NÃO ENTREGUE', '529.982.247-25', 'BRUNO', '', '', '=HYPERLINK()'] },
    { row: 5, values: ['nota', '', '', '', '', '', ''] },
  ],
};

describe('sheet grid', () => {
  it('reads records with the live sheet header rules and identity', () => {
    const records = gridToRecords(grid);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      row: 2,
      hasDone: true,
      name: 'ANA',
      imovelRural: 'FAZ A',
      rowKey: rowIdentityKey({ cpf: '111.444.777-35', cib: '1.000.000-1', name: 'ANA' }),
    });
    expect(summariseGrid(grid)).toEqual({ total: 2, done: 1, pending: 1 });
  });

  it('exports every column, guarding formulas', () => {
    const csv = gridToCsv(grid);
    expect(csv.startsWith('\uFEFFLINHA;Coluna 1;STATUS')).toBe(true);
    expect(csv).toContain("3;;NÃO ENTREGUE;529.982.247-25;BRUNO;;;'=HYPERLINK()");
    expect(csv).toContain('5;nota;;;;;;');
  });
});
