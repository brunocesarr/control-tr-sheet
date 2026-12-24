import { expect, test } from './fixtures';

const entry = (overrides: Record<string, unknown>) => ({
  at: '2026-12-22 09:30:00',
  user: 'Ana Teste',
  email: 'ana@e2e.test',
  action: 'Status',
  row: 3,
  cpf: '529.982.247-25',
  name: 'BRUNO COSTA',
  cib: '3.000.000-0',
  before: 'NÃO ENTREGUE',
  after: 'ENTREGUE',
  rowKey: '00000003',
  ...overrides,
});

test.describe('history page', () => {
  test.beforeEach(async ({ page, sheet }) => {
    sheet.history = [
      entry({
        at: '2026-12-22 11:00:00',
        action: 'Edição',
        name: 'DANIEL ROCHA',
        before: 'Nome: DANIEL',
        after: 'Nome: DANIEL ROCHA',
      }),
      entry({
        at: '2026-12-22 10:00:00',
        action: 'Inclusão',
        user: 'Bia Lima',
        email: 'bia@e2e.test',
        name: 'DIANA',
        before: '',
        after: 'NÃO ENTREGUE',
      }),
      entry({}),
    ];
    await page.goto('/history');
    await expect(page.getByText('3 alterações')).toBeVisible();
  });

  test('loads the last 30 days by default and lets the period change', async ({ page, sheet }) => {
    expect(sheet.calls.history[0]).toMatch(/from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/);
    await page.getByLabel('Período').selectOption('all');
    await expect.poll(() => sheet.calls.history.at(-1)).toBe('limit=1000');
  });

  test('filters by action and by person', async ({ page }) => {
    const main = page.getByRole('main');
    await page.getByRole('button', { name: /Inclusões/ }).click();
    await expect(page.getByText('1 alteração de 3 no período')).toBeVisible();
    await expect(main.getByText(/Bia Lima incluiu/)).toBeVisible();
    await expect(main.getByText(/corrigiu/)).toBeHidden();

    await page.getByRole('button', { name: 'Limpar filtros' }).first().click();
    await page.getByLabel('Pessoa').selectOption({ label: 'Ana Teste' });
    await expect(page.getByText('2 alterações de 3 no período')).toBeVisible();
    await expect(main.getByText(/Bia Lima/)).toBeHidden();
  });

  test('exports what is filtered as CSV', async ({ page }) => {
    await page.getByLabel('Ação', { exact: true }).selectOption('Edição');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^historico-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await (await file.createReadStream()).toArray();
    const csv = Buffer.concat(text).toString('utf8');
    expect(csv).toContain('DATA (BRASÍLIA);USUÁRIO');
    expect(csv).toContain('DANIEL ROCHA');
    expect(csv).not.toContain('DIANA');
  });
});
