import { describe, expect, it } from 'vitest';

import { isCrossSiteWrite } from '@/helpers/request-origin';

const headers = (values: Record<string, string>) => new Headers(values);

describe('isCrossSiteWrite', () => {
  it('never blocks reads', () => {
    expect(
      isCrossSiteWrite('GET', headers({ origin: 'https://evil.test', host: 'app.test' }))
    ).toBe(false);
  });

  it('allows a same-origin write', () => {
    expect(
      isCrossSiteWrite(
        'POST',
        headers({ origin: 'https://app.test', host: 'app.test', 'sec-fetch-site': 'same-origin' })
      )
    ).toBe(false);
  });

  it('matches the forwarded host behind a proxy', () => {
    expect(
      isCrossSiteWrite(
        'PATCH',
        headers({
          origin: 'https://app.test',
          host: 'internal:3000',
          'x-forwarded-host': 'app.test',
        })
      )
    ).toBe(false);
  });

  it('blocks a write from another origin', () => {
    expect(
      isCrossSiteWrite('DELETE', headers({ origin: 'https://evil.test', host: 'app.test' }))
    ).toBe(true);
  });

  it('blocks when Sec-Fetch-Site says cross-site or same-site, even without Origin', () => {
    expect(
      isCrossSiteWrite('POST', headers({ 'sec-fetch-site': 'cross-site', host: 'app.test' }))
    ).toBe(true);
    expect(
      isCrossSiteWrite('POST', headers({ 'sec-fetch-site': 'same-site', host: 'app.test' }))
    ).toBe(true);
  });

  it('blocks an opaque "null" origin', () => {
    expect(isCrossSiteWrite('POST', headers({ origin: 'null', host: 'app.test' }))).toBe(true);
  });

  it('lets non-browser clients (no Origin, no Sec-Fetch-Site) through', () => {
    expect(isCrossSiteWrite('POST', headers({ host: 'app.test' }))).toBe(false);
  });
});
