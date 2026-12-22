import { describe, expect, it } from 'vitest';

import { duplicateKey, findDuplicateGroups } from '@/helpers/duplicates';

const row = (line: number, cpf: string, cib: string, extra: Record<string, unknown> = {}) => ({
  cellRange: `B${line}`,
  cpf,
  cib,
  name: 'ANA',
  hasDone: false,
  imovelRural: 'FAZENDA',
  ...extra,
});

describe('duplicateKey', () => {
  it('ignores formatting of document and CIB', () => {
    expect(duplicateKey({ cpf: '111.444.777-35', cib: '6.784.040-0' })).toBe(
      duplicateKey({ cpf: '11144477735', cib: '67840400' })
    );
  });

  it('needs both document and CIB', () => {
    expect(duplicateKey({ cpf: '', cib: '1' })).toBeNull();
    expect(duplicateKey({ cpf: '11144477735', cib: '' })).toBeNull();
  });
});

describe('findDuplicateGroups', () => {
  it('groups copies in sheet order and lists what differs', () => {
    const groups = findDuplicateGroups([
      row(10, '111.444.777-35', '1.000.000-0', { hasDone: true, observations: 'ok' }),
      row(3, '529.982.247-25', '2.000.000-0'),
      row(2, '11144477735', '10000000', { name: ' ana ' }),
      row(7, '529.982.247-25', '3.000.000-0'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.rows.map((r) => r.cellRange)).toEqual(['B2', 'B10']);
    // Name differs only in case/spacing: not a real difference.
    expect(groups[0]?.differences).toEqual(['status', 'observations']);
  });

  it('reports identical copies with no differences', () => {
    const groups = findDuplicateGroups([
      row(4, '111.444.777-35', '1'),
      row(9, '111.444.777-35', '1'),
    ]);
    expect(groups[0]?.differences).toEqual([]);
  });

  it('does not group the same producer with different properties', () => {
    expect(
      findDuplicateGroups([row(2, '111.444.777-35', '1'), row(3, '111.444.777-35', '2')])
    ).toEqual([]);
  });
});
