import { describe, expect, it } from 'vitest';

import { decodeHistoryCursor, encodeHistoryCursor } from '@/helpers/history-cursor';

describe('history cursor', () => {
  it('round-trips', () => {
    const cursor = { at: '2026-12-24T13:00:00.000Z', id: 'm4x9k2a1b-1a2b3c4d' };
    const encoded = encodeHistoryCursor(cursor);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/); // URL-safe
    expect(decodeHistoryCursor(encoded)).toEqual(cursor);
  });

  it('accepts ids of imported spreadsheet entries', () => {
    const cursor = { at: '2026-01-02T10:00:00Z', id: 'sheet-0123456789abcdef0123' };
    expect(decodeHistoryCursor(encodeHistoryCursor(cursor))).toEqual(cursor);
  });

  it.each([
    ['empty', ''],
    ['not base64 JSON', 'not-a-cursor'],
    ['too long', 'a'.repeat(600)],
    ['wrong shape', Buffer.from(JSON.stringify({ at: 'x' })).toString('base64url')],
    ['bad date', Buffer.from(JSON.stringify(['yesterday', 'abc'])).toString('base64url')],
    [
      'id with a path',
      Buffer.from(JSON.stringify(['2026-12-24T13:00:00Z', '../users/x'])).toString('base64url'),
    ],
  ])('rejects %s', (_label, value) => {
    expect(decodeHistoryCursor(value)).toBeNull();
  });
});
