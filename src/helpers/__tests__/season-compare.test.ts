import { describe, expect, it } from 'vitest';

import { compareSeason, groupByProducer, type SeasonRecordLike } from '@/helpers/season-compare';

const record = (
  rowKey: string,
  hasDone: boolean,
  now: SeasonRecordLike['now'],
  cpf = '390.533.447-05',
  name = 'CARLA DIAS'
): SeasonRecordLike => ({ rowKey, hasDone, now, cpf, name });

describe('compareSeason', () => {
  const records = [
    record('a', true, 'pending'),
    record('b', true, 'done'),
    record('c', false, 'done'),
    record('d', false, 'pending'),
    record('e', true, 'missing'),
  ];

  it('uses the state the archive computed', () => {
    const result = compareSeason(records);
    expect(result.total).toBe(5);
    expect(result.deliveredThen).toBe(3);
    expect(result.deliveredAgain).toBe(1);
    expect(result.recovered).toBe(1);
    expect(result.deliveredThenPendingNow.map((item) => item.rowKey)).toEqual(['a']);
    expect(result.missingNow.map((item) => item.rowKey)).toEqual(['e']);
  });

  it('prefers the rows loaded now, when given', () => {
    // 'a' was delivered a moment ago; 'b' went back to pending; 'e' is still gone.
    const current = new Map([
      ['a', true],
      ['b', false],
      ['c', true],
      ['d', false],
    ]);
    const result = compareSeason(records, current);
    expect(result.deliveredAgain).toBe(1);
    expect(result.deliveredThenPendingNow.map((item) => item.rowKey)).toEqual(['b']);
    expect(result.missingNow.map((item) => item.rowKey)).toEqual(['e']);
  });
});

describe('groupByProducer', () => {
  it('groups properties by document, keeps the longest name and sorts by name', () => {
    const grouped = groupByProducer([
      record('a', true, 'pending', '390.533.447-05', 'CARLA'),
      record('b', true, 'pending', '39053344705', 'CARLA DIAS'),
      record('c', true, 'pending', '529.982.247-25', 'BRUNO COSTA'),
      record('d', true, 'pending', '', 'SEM DOCUMENTO'),
    ]);
    expect(grouped.map((item) => [item.name, item.properties])).toEqual([
      ['BRUNO COSTA', 1],
      ['CARLA DIAS', 2],
    ]);
    expect(grouped[1]?.slug).toMatch(/^[0-9a-f]{8}$/);
  });
});
