import { defineConfig, devices } from '@playwright/test';

import { E2E_BASE_URL, E2E_PORT, E2E_SERVER_ENV } from './e2e/env';

/**
 * End-to-end tests: the real production build in a real browser, with the
 * spreadsheet and Firebase Auth replaced by in-browser fakes (e2e/fixtures.ts).
 *
 *   pnpm test:e2e          builds into .next-e2e, starts it on :3200, runs
 *   pnpm test:e2e --ui     same, with Playwright's UI
 *
 * Locally it drives the installed Google Chrome (no browser download); CI
 * installs Playwright's Chromium.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 7_000 },

  use: {
    baseURL: E2E_BASE_URL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.CI ? {} : { channel: 'chrome' }),
  },

  // Mobile first: the field team mostly uses phones.
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],

  webServer: {
    command: `pnpm exec next build && pnpm exec next start --port ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/login`,
    env: E2E_SERVER_ENV,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
