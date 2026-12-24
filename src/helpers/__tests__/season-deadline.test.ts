import { describe, expect, it } from 'vitest';

import { normaliseDeadline } from '@/helpers/season-deadline';

describe('normaliseDeadline', () => {
  it('accepts a real ISO day, trimming spaces', () => {
    expect(normaliseDeadline('2026-09-30')).toBe('2026-09-30');
    expect(normaliseDeadline(' 2027-02-28 ')).toBe('2027-02-28');
    expect(normaliseDeadline('2028-02-29')).toBe('2028-02-29'); // leap year
  });

  it.each([
    ['not a string', 20260930],
    ['empty', ''],
    ['Brazilian format', '30/09/2026'],
    ['impossible day', '2026-02-30'],
    ['not a leap year', '2027-02-29'],
    ['month 13', '2026-13-01'],
    ['too far back', '1999-12-31'],
    ['too far ahead', '2101-01-01'],
    ['with time', '2026-09-30T00:00:00Z'],
  ])('rejects %s', (_label, value) => {
    expect(normaliseDeadline(value)).toBeNull();
  });
});
