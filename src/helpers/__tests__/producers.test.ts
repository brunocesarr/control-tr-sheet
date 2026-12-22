import { describe, expect, it } from 'vitest';

import { buildProducerIndex, findFocusedProducer, producerKey } from '@/helpers/producers';

const row = (cellRange: string, cpf: string, name: string, hasDone: boolean) => ({
  cellRange,
  cpf,
  name,
  hasDone,
});

const rows = [
  row('B2', '057.082.126-67', 'ADAO NUNES', true),
  row('B3', '05708212667', 'ADAO NUNES DE ALMEIDA', false),
  row('B4', '057.082.126-67', 'ADAO NUNES DE ALMEIDA', true),
  row('B5', '111.168.878-86', 'ADAO DA CRUZ COSTA', false),
  row('B6', '', 'SEM DOCUMENTO', false),
];

describe('buildProducerIndex', () => {
  const index = buildProducerIndex(rows);

  it('groups properties by document regardless of formatting', () => {
    const adao = index.get('05708212667');
    expect(adao).toMatchObject({ total: 3, done: 2, cellRanges: ['B2', 'B3', 'B4'] });
  });

  it('keeps the most complete spelling of the name', () => {
    expect(index.get('05708212667')?.name).toBe('ADAO NUNES DE ALMEIDA');
  });

  it('skips rows without a document', () => {
    expect([...index.values()].map((p) => p.name)).not.toContain('SEM DOCUMENTO');
    expect(producerKey('')).toBeNull();
  });
});

describe('findFocusedProducer', () => {
  const index = buildProducerIndex(rows);

  it('finds a multi-property producer from their full document', () => {
    expect(findFocusedProducer(index, '057.082.126-67')?.total).toBe(3);
  });

  it('ignores single-property producers, partial numbers and names', () => {
    expect(findFocusedProducer(index, '111.168.878-86')).toBeNull();
    expect(findFocusedProducer(index, '057.082')).toBeNull();
    expect(findFocusedProducer(index, 'adao')).toBeNull();
  });
});
