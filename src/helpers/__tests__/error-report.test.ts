import { describe, expect, it } from 'vitest';

import { pathnameOnly, sanitiseReport, scrubSensitive } from '@/helpers/error-report';

describe('scrubSensitive', () => {
  it.each([
    ['Falha em 057.082.126-67', 'Falha em [documento]'],
    ['cpf 05708212667 inválido', 'cpf [documento] inválido'],
    ['CNPJ 12.345.678/0001-95', 'CNPJ [documento]'],
    ['de ana.maria+x@empresa.com.br', 'de [email]'],
    ['GET /home?busca=ADAO%20NUNES failed', 'GET /home failed'],
    // Where the query ends is ambiguous: dropping too much is the safe side.
    ['at https://app.test/api/v1/history?rowKey=abc:1:2', 'at https://app.test/api/v1/history'],
  ])('masks %s', (input, expected) => {
    expect(scrubSensitive(input)).toBe(expected);
  });

  it('keeps ordinary text, numbers and CIBs', () => {
    const text = 'Request failed with status code 500 (CIB 6.784.040-0, linha 123)';
    expect(scrubSensitive(text)).toBe(text);
  });
});

describe('pathnameOnly', () => {
  it('drops query string and hash', () => {
    expect(pathnameOnly('/home?status=pendentes&busca=057.082.126-67#top')).toBe('/home');
    expect(pathnameOnly('https://x.test/history?rowKey=1')).toBe('/history');
  });
});

describe('sanitiseReport', () => {
  it('keeps only whitelisted, scrubbed fields', () => {
    const report = sanitiseReport({
      kind: 'request',
      message: 'Erro ao salvar 057.082.126-67',
      path: '/home?busca=057.082.126-67',
      status: 500,
      endpoint: 'PATCH /api/v1/sheet?x=1',
      stack:
        'Error: x\n' +
        Array.from({ length: 20 }, (_, i) => `    at f${i} (app.js:1:${i})`).join('\n'),
      digest: 'abc123',
      cookie: 'user_session=secret',
      email: 'someone@x.com',
    });
    expect(report).toEqual({
      kind: 'request',
      message: 'Erro ao salvar [documento]',
      path: '/home',
      status: 500,
      endpoint: 'PATCH /api/v1/sheet',
      digest: 'abc123',
      stack: expect.any(String),
    });
    expect(report?.stack?.split('\n')).toHaveLength(8);
  });

  it('caps long messages', () => {
    expect(
      sanitiseReport({ kind: 'error', message: 'x'.repeat(5_000), path: '/' })?.message
    ).toHaveLength(501);
  });

  it.each([
    null,
    'text',
    { kind: 'other', message: 'x', path: '/' },
    { kind: 'error', message: '   ', path: '/' },
    { kind: 'error', path: '/' },
  ])('rejects %j', (input) => {
    expect(sanitiseReport(input)).toBeNull();
  });

  it('drops malformed optional fields', () => {
    expect(
      sanitiseReport({ kind: 'error', message: 'x', path: '/', status: 99999, digest: '<script>' })
    ).toEqual({ kind: 'error', message: 'x', path: '/' });
  });
});
