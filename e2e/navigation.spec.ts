import { expect, test } from './fixtures';
import { test as anonymous } from '@playwright/test';

anonymous('sends a signed-out visitor to login, keeping the link', async ({ page }) => {
  await page.goto('/registros?status=pendentes');
  await expect(page).toHaveURL(/\/login\?redirectTo=%2Fregistros%3Fstatus%3Dpendentes/);
  await expect(page.getByRole('button', { name: /Entrar/ })).toBeVisible();
});

test('shows who changed what in the history page', async ({ page, sheet }) => {
  void sheet;
  await page.goto('/history');
  const main = page.getByRole('main');
  await expect(main.getByText('BRUNO COSTA')).toBeVisible();
  await expect(main.getByText(/Ana Teste marcou/)).toBeVisible();
});

anonymous('serves an installable manifest', async ({ request }) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ start_url: '/home', display: 'standalone' });
  expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(
    true
  );
});
