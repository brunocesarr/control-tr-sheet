import { describe, expect, it } from 'vitest';

import { checkCib, cibCheckDigit, compactCib } from '@/helpers/cib';

describe('cibCheckDigit', () => {
  it('follows the NIRF rule (modulo 11, weights 8 to 2)', () => {
    // 1·8 + 2·7 + 3·6 + 4·5 + 5·4 + 6·3 + 7·2 = 112; 112 % 11 = 2; 11 − 2 = 9
    expect(cibCheckDigit('1234567')).toBe(9);
    // 7·8 = 56; 56 % 11 = 1 → 0
    expect(cibCheckDigit('7000000')).toBe(0);
  });

  it('only takes a 7-digit numeric base', () => {
    expect(cibCheckDigit('123456')).toBeNull();
    expect(cibCheckDigit('ABC1234')).toBeNull();
  });
});

describe('checkCib', () => {
  it.each(['1.234.567-9', '12345679', '7.000.000-0', ' 1234567-9 '])('accepts %s', (value) => {
    expect(checkCib(value)).toBe('valid');
  });

  it('accepts a code whose leading zero the spreadsheet dropped', () => {
    // 0·8 + 1·7 + 2·6 + 3·5 + 4·4 + 5·3 + 6·2 = 77; 77 % 11 = 0 → 0
    expect(checkCib('0.123.456-0')).toBe('valid');
    expect(checkCib('1234560')).toBe('valid');
  });

  it.each(['1.234.567-8', '7.000.000-7', '123', 'x;y', '123456789'])('flags %s', (value) => {
    expect(checkCib(value)).toBe('invalid');
  });

  it('does not judge alphanumeric codes', () => {
    expect(checkCib('AB12CD3-X')).toBe('unchecked');
  });

  it('reports a missing code as empty', () => {
    expect(checkCib('')).toBe('empty');
    expect(checkCib(null)).toBe('empty');
    expect(checkCib(' . - ')).toBe('empty');
  });
});

describe('compactCib', () => {
  it('uppercases and strips punctuation', () => {
    expect(compactCib('ab.12-c')).toBe('AB12C');
  });
});
