import { describe, expect, it } from 'vitest';

import { ROW_KEY_PATTERN, RowMismatchError, rowIdentityKey } from '@/helpers/row-identity';

describe('rowIdentityKey', () => {
  it('produces an 8-char hex key the API accepts', () => {
    expect(rowIdentityKey({ cpf: '862.103.006-34', cib: '6.784.040-0' })).toMatch(ROW_KEY_PATTERN);
  });

  it('ignores formatting, case and accents', () => {
    const a = rowIdentityKey({ cpf: '862.103.006-34', cib: '6.784.040-0', name: 'João' });
    const b = rowIdentityKey({ cpf: '86210300634', cib: '67840400', name: 'JOAO' });
    expect(a).toBe(b);
  });

  it('tells apart two properties of the same producer', () => {
    const first = rowIdentityKey({ cpf: '86210300634', cib: '6.784.040-0' });
    const second = rowIdentityKey({ cpf: '86210300634', cib: '9.9T4.SX9-4' });
    expect(first).not.toBe(second);
  });

  it('tells apart different producers', () => {
    expect(rowIdentityKey({ cpf: '86210300634', cib: '1' })).not.toBe(
      rowIdentityKey({ cpf: '42735505634', cib: '1' })
    );
  });

  it('does not depend on the name when a document or CIB exists', () => {
    expect(rowIdentityKey({ cpf: '86210300634', name: 'ADALMIR' })).toBe(
      rowIdentityKey({ cpf: '86210300634', name: 'ADALMIR MARQUES' })
    );
  });

  it('falls back to the name when document and CIB are empty', () => {
    expect(rowIdentityKey({ name: 'Maria' })).not.toBe(rowIdentityKey({ name: 'José' }));
    expect(rowIdentityKey({ cpf: '', cib: undefined, name: 'Maria' })).toBe(
      rowIdentityKey({ cpf: null, cib: '', name: 'MARIA' })
    );
  });
});

describe('RowMismatchError', () => {
  it('names the sheet row, not the column', () => {
    expect(new RowMismatchError('B123').message).toContain('linha 123');
  });
});
