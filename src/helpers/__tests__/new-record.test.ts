import { describe, expect, it } from 'vitest';

import {
  formatCib,
  normaliseNewRecord,
  startsLikeFormula,
  validateNewRecord,
} from '@/helpers/new-record';

describe('new record rules', () => {
  it("normalises to the sheet's conventions", () => {
    expect(
      normaliseNewRecord({
        cpf: '93541134780',
        name: '  diana   souza ',
        cib: '40000004',
        imovelRural: 'fazenda  boa vista',
        observations: ' ok\r\n',
        hasDone: 'yes',
      })
    ).toEqual({
      cpf: '935.411.347-80',
      name: 'DIANA SOUZA',
      cib: '4.000.000-4',
      imovelRural: 'FAZENDA BOA VISTA',
      observations: 'ok',
      hasDone: false,
    });
  });

  it('ignores fields of the wrong type', () => {
    expect(normaliseNewRecord({ name: 42, cpf: null })).toMatchObject({ name: '', cpf: '' });
    expect(normaliseNewRecord(null).name).toBe('');
  });

  it('formats a numeric CIB and keeps any other code as typed', () => {
    expect(formatCib('4.000.000-4')).toBe('4.000.000-4');
    expect(formatCib('40000004')).toBe('4.000.000-4');
    expect(formatCib('ab.c12-x')).toBe('AB.C12-X');
  });

  it('requires a name and a valid CPF or CNPJ', () => {
    expect(validateNewRecord(normaliseNewRecord({}))).toMatchObject({
      name: expect.any(String),
      cpf: expect.any(String),
    });
    expect(validateNewRecord(normaliseNewRecord({ name: 'Al', cpf: '111.111.111-11' }))).toEqual({
      name: 'O nome precisa de pelo menos 3 letras.',
      cpf: 'CPF ou CNPJ inválido. Confira os números.',
    });
    expect(validateNewRecord(normaliseNewRecord({ name: 'Diana', cpf: '93541134780' }))).toEqual(
      {}
    );
    expect(
      validateNewRecord(normaliseNewRecord({ name: 'Empresa', cpf: '11.222.333/0001-81' }))
    ).toEqual({});
  });

  it('refuses text that Sheets would run as a formula', () => {
    expect(startsLikeFormula(' =SUM(A1)')).toBe(true);
    expect(startsLikeFormula('a = b')).toBe(false);
    expect(
      validateNewRecord(
        normaliseNewRecord({ name: '=HYPERLINK("x")', cpf: '93541134780', observations: '=1' })
      )
    ).toEqual({ name: 'Não pode começar com "=".', observations: 'Não pode começar com "=".' });
  });

  it('limits the CIB to codes', () => {
    expect(
      validateNewRecord(normaliseNewRecord({ name: 'Diana', cpf: '93541134780', cib: 'x;y' }))
    ).toEqual({ cib: 'Use só letras, números, ponto e hífen.' });
  });
});
