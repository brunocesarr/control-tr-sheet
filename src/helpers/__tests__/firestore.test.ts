import { describe, expect, it } from 'vitest';

import { decodeValue, encodeFields, encodeValue } from '@/helpers/firestore';

describe('Firestore value encoding', () => {
  it('encodes each scalar type', () => {
    expect(encodeValue('a')).toEqual({ stringValue: 'a' });
    expect(encodeValue(7)).toEqual({ integerValue: '7' });
    expect(encodeValue(1.5)).toEqual({ doubleValue: 1.5 });
    expect(encodeValue(true)).toEqual({ booleanValue: true });
    expect(encodeValue(null)).toEqual({ nullValue: null });
    expect(encodeValue(new Date('2026-12-24T12:00:00Z'))).toEqual({
      timestampValue: '2026-12-24T12:00:00.000Z',
    });
  });

  it('decodes what it encodes', () => {
    const fields = encodeFields({ name: '=HYPERLINK("x")', row: 12, ok: false, none: null });
    expect(decodeValue(fields.name)).toBe('=HYPERLINK("x")');
    expect(decodeValue(fields.row)).toBe(12);
    expect(decodeValue(fields.ok)).toBe(false);
    expect(decodeValue(fields.none)).toBeNull();
    expect(decodeValue(undefined)).toBeNull();
  });
});
