import { describe, expect, it } from 'vitest';

import {
  buildImportPreview,
  detectColumns,
  detectDelimiter,
  describeProblem,
  parseDelimited,
} from '@/helpers/import-records';
import { rowIdentityKey } from '@/helpers/row-identity';

describe('import parsing', () => {
  it('detects the delimiter', () => {
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('a;b;c')).toBe(';');
    expect(detectDelimiter('a,b,c')).toBe(',');
  });

  it('parses quotes, escaped quotes, line breaks in quotes and a BOM', () => {
    expect(parseDelimited('\uFEFFa;"b;c";"say ""hi"""\r\n"multi\nline";x;\n\n', ';')).toEqual([
      ['a', 'b;c', 'say "hi"'],
      ['multi\nline', 'x', ''],
    ]);
  });

  it('finds columns by header, in any order', () => {
    expect(detectColumns(['Nome', 'Imóvel', 'CPF/CNPJ', 'Situação']).columns).toEqual({
      name: 0,
      imovelRural: 1,
      cpf: 2,
      status: 3,
    });
    expect(detectColumns(['935.411.347-80', 'DIANA']).hasHeader).toBe(false);
  });
});

describe('buildImportPreview', () => {
  const existingKey = rowIdentityKey({ cpf: '529.982.247-25', cib: '2.000.000-2' });

  it('checks every line and flags what cannot be imported', () => {
    const text = [
      'NOME\tCPF\tCIB\tSTATUS',
      'diana\t93541134780\t40000004\tentregue',
      'x\t111.111.111-11\t\t',
      'bruno\t529.982.247-25\t2.000.000-2\t',
      'diana\t935.411.347-80\t4.000.000-4\t',
    ].join('\n');
    const preview = buildImportPreview(text, new Map([[existingKey, 3]]));

    expect(preview.hasHeader).toBe(true);
    expect(preview.ready).toBe(1);
    expect(preview.rows[0]).toMatchObject({
      line: 2,
      input: { cpf: '935.411.347-80', name: 'DIANA', cib: '4.000.000-4', hasDone: true },
      problem: null,
    });
    expect(preview.rows.slice(1).map((row) => row.problem && describeProblem(row.problem))).toEqual(
      [
        'O nome precisa de pelo menos 3 letras.',
        'Já está na planilha (linha 3).',
        'Repetido: igual à linha 2 do arquivo.',
      ]
    );
  });

  it('assumes the template order without a header row', () => {
    const preview = buildImportPreview('935.411.347-80;Diana;;Fazenda X;;', new Map());
    expect(preview.hasHeader).toBe(false);
    expect(preview.rows[0]?.input).toMatchObject({ name: 'DIANA', imovelRural: 'FAZENDA X' });
  });
});
