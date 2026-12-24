import { describe, expect, it } from 'vitest';

import {
  bucketAxisLabel,
  bucketDeliveries,
  bucketLongLabel,
  computeDeadlineStatus,
  computeDeliveryPace,
  formatIsoDate,
  isoToSheetSerial,
  parseSheetDate,
  recentDeliveries,
  todayIso,
} from '@/helpers/delivery-pace';

describe('parseSheetDate', () => {
  it.each([
    ['22/12/2026', '2026-12-22'],
    ['2/3/2026', '2026-03-02'],
    ['22/12/26', '2026-12-22'],
    ['2026-12-22', '2026-12-22'],
    ['2026-12-22 14:03:11', '2026-12-22'],
    [' 05/01/2027 ', '2027-01-05'],
  ])('reads %s', (input, expected) => {
    expect(parseSheetDate(input)).toBe(expected);
  });

  it.each(['', 'ontem', '31/02/2026', '13/13/2026', '46000'])('rejects %s', (input) => {
    expect(parseSheetDate(input)).toBeNull();
  });
});

describe('date helpers', () => {
  it('converts to a Google Sheets serial', () => {
    expect(isoToSheetSerial('1899-12-31')).toBe(1);
    expect(isoToSheetSerial('2026-12-22')).toBe(46378);
  });

  it('formats for display', () => {
    expect(formatIsoDate('2026-12-22')).toBe('22/12/2026');
    expect(formatIsoDate('2026-12-22', false)).toBe('22/12');
  });

  it('uses Brasília for "today"', () => {
    // 01:30 UTC on the 23rd is still the 22nd in São Paulo.
    expect(todayIso(new Date('2026-12-23T01:30:00Z'))).toBe('2026-12-22');
  });
});

describe('computeDeliveryPace', () => {
  // Tuesday. Its week starts Monday 2026-12-21.
  const today = '2026-12-22';

  it('buckets by ISO week, ending with the current one', () => {
    const pace = computeDeliveryPace(['2026-12-21', '2026-12-22', '2026-12-14'], 10, {
      today,
      weeks: 3,
    });
    expect(pace.weeks).toEqual([
      { start: '2026-12-07', count: 0 },
      { start: '2026-12-14', count: 1 },
      { start: '2026-12-21', count: 2 },
    ]);
    expect(pace.dated).toBe(3);
  });

  it('averages full weeks only and projects completion', () => {
    // 10 per week in each of the 4 full weeks before this one.
    const dates = ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].flatMap((monday) =>
      Array.from({ length: 10 }, () => monday)
    );
    const pace = computeDeliveryPace([...dates, '2026-12-22'], 25, { today });
    expect(pace.perWeek).toBe(10);
    expect(pace.weeksToFinish).toBe(3);
    expect(pace.projectedFinish).toBe('2027-01-12');
  });

  it('has no projection without dated deliveries', () => {
    const pace = computeDeliveryPace([null, undefined], 5, { today });
    expect(pace.perWeek).toBe(0);
    expect(pace.weeksToFinish).toBeNull();
    expect(pace.projectedFinish).toBeNull();
  });

  it('is finished when nothing is pending', () => {
    expect(computeDeliveryPace([], 0, { today }).weeksToFinish).toBe(0);
  });
});

describe('computeDeadlineStatus', () => {
  const today = '2026-12-22';
  const pace = (projectedFinish: string | null, dated = 10) => ({
    weeks: [],
    perWeek: 10,
    weeksToFinish: null,
    projectedFinish,
    dated,
  });

  it('counts days left, the deadline day included in the weekly need', () => {
    const status = computeDeadlineStatus('2027-02-01', 60, null, today);
    expect(status.daysLeft).toBe(41);
    expect(status.neededPerWeek).toBe(10); // 41 days + the deadline day = 6 weeks
    expect(status.level).toBe('calm');
  });

  it('escalates as the deadline approaches', () => {
    expect(computeDeadlineStatus('2027-01-15', 5, null, today).level).toBe('soon');
    expect(computeDeadlineStatus('2026-12-29', 5, null, today).level).toBe('urgent');
    expect(computeDeadlineStatus('2026-12-22', 5, null, today).level).toBe('urgent');
    expect(computeDeadlineStatus('2026-12-21', 5, null, today)).toMatchObject({
      level: 'overdue',
      daysLeft: -1,
      neededPerWeek: null,
    });
  });

  it('warns early when the pace finishes after the deadline', () => {
    const late = computeDeadlineStatus('2027-03-01', 50, pace('2027-04-01'), today);
    expect(late).toMatchObject({ level: 'soon', behindPace: true });
    const onTime = computeDeadlineStatus('2027-03-01', 50, pace('2027-02-01'), today);
    expect(onTime).toMatchObject({ level: 'calm', behindPace: false });
  });

  it('does not guess a pace without dated deliveries', () => {
    expect(computeDeadlineStatus('2027-03-01', 50, pace(null, 0), today).behindPace).toBe(false);
  });

  it('is done when nothing is pending, even past the deadline', () => {
    expect(computeDeadlineStatus('2026-12-01', 0, null, today).level).toBe('done');
  });
});

describe('bucketDeliveries', () => {
  const today = '2026-12-23'; // a Wednesday

  it('groups by Monday-start weeks, oldest first, ending with the current week', () => {
    const buckets = bucketDeliveries(
      ['2026-12-21', '2026-12-23', '2026-12-20', '2026-12-14', '2026-11-01'],
      'week',
      3,
      today
    );
    expect(
      buckets.map((bucket) => [bucket.start, bucket.end, bucket.count, bucket.current])
    ).toEqual([
      ['2026-12-07', '2026-12-13', 0, false],
      ['2026-12-14', '2026-12-20', 2, false],
      ['2026-12-21', '2026-12-27', 2, true],
    ]);
  });

  it('groups by calendar month across a year boundary', () => {
    const buckets = bucketDeliveries(
      ['2026-01-31', '2025-12-01', '2026-02-01'],
      'month',
      3,
      '2026-02-10'
    );
    expect(buckets.map((bucket) => [bucket.start, bucket.end, bucket.count])).toEqual([
      ['2025-12-01', '2025-12-31', 1],
      ['2026-01-01', '2026-01-31', 1],
      ['2026-02-01', '2026-02-28', 1],
    ]);
  });

  it('counts single days and ignores dates in the future', () => {
    const buckets = bucketDeliveries(['2026-12-23', '2026-12-22', '2026-12-24'], 'day', 2, today);
    expect(buckets.map((bucket) => bucket.count)).toEqual([1, 1]);
  });

  it('labels buckets for the axis and the tooltip', () => {
    const [week] = bucketDeliveries([], 'week', 1, today);
    const [month] = bucketDeliveries([], 'month', 1, today);
    expect(bucketAxisLabel(week!, 'week')).toBe('21/12');
    expect(bucketLongLabel(week!, 'week')).toBe('Semana de 21/12 a 27/12');
    expect(bucketAxisLabel(month!, 'month')).toBe('dez');
    expect(bucketLongLabel(month!, 'month')).toBe('Dezembro de 2026');
  });
});

describe('recentDeliveries', () => {
  it('counts today and the current week (Monday to today)', () => {
    expect(
      recentDeliveries(['2026-12-23', '2026-12-23', '2026-12-21', '2026-12-20'], '2026-12-23')
    ).toEqual({ today: 2, week: 3 });
  });
});
