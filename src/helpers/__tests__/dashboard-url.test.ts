import { describe, expect, it } from 'vitest';

import {
  buildDashboardSearch,
  DEFAULT_DASHBOARD_QUERY,
  parseDashboardQuery,
} from '@/helpers/dashboard-url';

describe('parseDashboardQuery', () => {
  it('reads search, status and page', () => {
    expect(parseDashboardQuery('?busca=862.103.006-34&status=pendentes&pagina=3')).toEqual({
      keyword: '862.103.006-34',
      status: 'pending',
      page: 3,
    });
  });

  it('decodes spaces and accents', () => {
    expect(parseDashboardQuery('?busca=s%C3%A3o+jo%C3%A3o').keyword).toBe('são joão');
    expect(parseDashboardQuery('?status=duplicados').status).toBe('duplicates');
  });

  it('falls back to defaults on anything unexpected', () => {
    expect(parseDashboardQuery('')).toEqual(DEFAULT_DASHBOARD_QUERY);
    expect(parseDashboardQuery('?status=todos&pagina=-2')).toEqual(DEFAULT_DASHBOARD_QUERY);
    expect(parseDashboardQuery('?pagina=abc').page).toBe(1);
    expect(parseDashboardQuery('?pagina=0').page).toBe(1);
    expect(parseDashboardQuery(`?busca=${'x'.repeat(500)}`).keyword).toHaveLength(100);
  });
});

describe('buildDashboardSearch', () => {
  it('omits defaults, so the plain dashboard has no query string', () => {
    expect(buildDashboardSearch(DEFAULT_DASHBOARD_QUERY)).toBe('');
    expect(buildDashboardSearch({ keyword: '   ', status: 'all', page: 1 })).toBe('');
  });

  it('writes readable values', () => {
    expect(buildDashboardSearch({ keyword: 'são joão', status: 'invalid-document', page: 2 })).toBe(
      '?busca=s%C3%A3o+jo%C3%A3o&status=documento-invalido&pagina=2'
    );
  });

  it('keeps unrelated params', () => {
    expect(buildDashboardSearch({ keyword: '', status: 'done', page: 1 }, '?utm=x&pagina=4')).toBe(
      '?utm=x&status=entregues'
    );
  });

  it('round-trips', () => {
    const query = { keyword: '057.082.126-67', status: 'done' as const, page: 7 };
    expect(parseDashboardQuery(buildDashboardSearch(query))).toEqual(query);
  });
});
