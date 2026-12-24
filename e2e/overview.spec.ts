import { E2E_BASE_URL } from './env';
import { expect, record, test } from './fixtures';

test.describe('dashboard overview', () => {
  test('KPI cards filter the list and toggle back', async ({ page, sheet }) => {
    void sheet;
    await page.goto('/registros');
    await expect(record(page, 'ANA PEREIRA')).toBeVisible();

    const done = page.getByRole('button', { name: /^Entregues: 1\./ });
    await done.click();
    await expect(done).toHaveAttribute('aria-pressed', 'true');
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
    await expect(record(page, 'ANA PEREIRA')).toHaveCount(0);

    await done.click();
    await expect(done).toHaveAttribute('aria-pressed', 'false');
    await expect(record(page, 'ANA PEREIRA')).toBeVisible();
  });

  test('the overview has no list, and its cards open the list filtered', async ({
    page,
    sheet,
  }) => {
    void sheet;
    await page.goto('/home');
    await expect(page.getByRole('img', { name: /20% concluído/ })).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await expect(record(page, 'ANA PEREIRA')).toHaveCount(0);

    await page.getByRole('link', { name: /^Pendentes: 4\./ }).click();
    await expect(page).toHaveURL(/\/registros\?status=pendentes/);
    await expect(record(page, 'ANA PEREIRA')).toBeVisible();
    await expect(record(page, 'BRUNO COSTA')).toHaveCount(0);
  });

  test('the producer ranking opens all of a producer’s properties', async ({ page, sheet }) => {
    void sheet;
    await page.goto('/home');
    await page
      .getByRole('region', { name: 'Produtores com mais pendências' })
      .getByRole('link', { name: /^CARLA DIAS: 2 de 2 imóveis pendentes/ })
      .click();

    await expect(page).toHaveURL(/\/registros\?busca=390\.533\.447-05/);
    await expect(page.getByRole('region', { name: 'Produtor', exact: true })).toContainText(
      '0 de 2 imóveis entregues'
    );
  });

  test('the deliveries chart reads by keyboard and has a table view', async ({ page, sheet }) => {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    sheet.rows = sheet.rows.map((row) => (row.hasDone ? { ...row, deliveredAt: today } : row));
    await page.goto('/home');

    const chart = page.getByRole('region', { name: 'Entregas' });
    await expect(chart.getByRole('table')).toContainText('Entregas');
    await chart.getByRole('radio', { name: 'Dias' }).click();

    // The newest bucket (today) is the one in the tab order.
    await chart.getByRole('img', { name: /: 1 entrega \(período atual/ }).focus();
    await expect(chart.getByRole('tooltip')).toContainText('1 entrega');
    await page.keyboard.press('ArrowLeft');
    await expect(chart.getByRole('tooltip')).toContainText('0 entregas');
  });

  test('old /home links with a filter land on the list', async ({ page, sheet }) => {
    void sheet;
    await page.goto('/home?status=entregues');
    await expect(page).toHaveURL(/\/registros\?status=entregues/);
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
  });
});

test.describe('theme', () => {
  test('switches to dark, persists, and paints dark before hydration', async ({ page, sheet }) => {
    void sheet;
    await page.goto('/home');
    await page.getByRole('button', { name: 'Usar tema escuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // The inline script applies the saved theme on the server-rendered HTML.
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Usar tema claro' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('follows the system preference by default', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    const page = await context.newPage();
    await page.goto(`${E2E_BASE_URL}/login`);
    await expect(page.locator('html')).toHaveClass(/dark/);
    await context.close();
  });
});

test.describe('security', () => {
  test('pages send a strict Content-Security-Policy', async ({ page, sheet }) => {
    void sheet;
    const response = await page.goto('/home');
    const csp = response?.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('connect-src');
  });

  test('refuses a cross-site write to the API', async ({ request }) => {
    const response = await request.post(`${E2E_BASE_URL}/api/v1/auth/session`, {
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      data: { idToken: 'x' },
    });
    expect(response.status()).toBe(403);
  });

  test('signs out after 30 minutes without activity', async ({ page, sheet }) => {
    void sheet;
    await page.clock.install();
    await page.goto('/registros');
    await expect(record(page, 'ANA PEREIRA')).toBeVisible();
    // The list does not wait for the session bootstrap, so a visible row does
    // not mean the idle tracker is running. Jumping the clock before it starts
    // made it count from the jumped time, and the session never expired. The
    // tracker writes its first activity mark as it starts: wait for that.
    // Same key as ACTIVITY_STORAGE_KEY in src/contexts/useAuthContext.tsx.
    await page.waitForFunction(() => localStorage.getItem('ctr-last-activity') !== null);

    await page.clock.fastForward('31:00');
    await expect(page).toHaveURL(/\/login\?.*reason=expired/);
    await expect(page.getByText('Sua sessão expirou por inatividade.')).toBeVisible();
  });
});
