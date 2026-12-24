import { request as playwrightRequest } from '@playwright/test';

import { E2E_BASE_URL, E2E_SESSION_COOKIE } from './env';
import { expect, mintSession, test } from './fixtures';

test('reports a server failure without personal data', async ({ page, sheet }) => {
  sheet.allowReports = true;
  // A search with a CPF in the address: it must not reach the logs.
  await page.goto('/registros?busca=111.444.777-35');
  await page.getByRole('switch', { name: 'Marcar entrega de ANA PEREIRA' }).waitFor();

  sheet.failNextWriteWithServerError();
  await page.getByRole('switch', { name: 'Marcar entrega de ANA PEREIRA' }).click();
  await expect(page.getByText('Não foi possível atualizar o status.')).toBeVisible();

  await expect.poll(() => sheet.calls.reports.length).toBe(1);
  expect(sheet.calls.reports[0]).toEqual({
    kind: 'request',
    message: 'Não foi possível atualizar o status.',
    status: 500,
    path: '/registros',
    endpoint: 'PATCH /api/v1/sheet',
  });
  expect(JSON.stringify(sheet.calls.reports)).not.toContain('111.444.777-35');
});

test.describe('error report endpoint (real server)', () => {
  const report = { kind: 'error', message: 'Falha em 111.444.777-35', path: '/home?busca=x' };

  test('accepts a report from a signed-in user', async () => {
    const api = await playwrightRequest.newContext({
      baseURL: E2E_BASE_URL,
      extraHTTPHeaders: { Cookie: `${E2E_SESSION_COOKIE}=${await mintSession()}` },
    });
    expect((await api.post('/api/v1/client-errors', { data: report })).status()).toBe(204);
    expect((await api.post('/api/v1/client-errors', { data: { kind: 'nope' } })).status()).toBe(
      400
    );
    expect(
      (
        await api.post('/api/v1/client-errors', { data: { ...report, message: 'x'.repeat(9_000) } })
      ).status()
    ).toBe(413);
    await api.dispose();
  });

  test('refuses anonymous reports', async () => {
    const api = await playwrightRequest.newContext({ baseURL: E2E_BASE_URL });
    expect((await api.post('/api/v1/client-errors', { data: report })).status()).toBe(401);
    await api.dispose();
  });
});
