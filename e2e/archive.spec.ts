import { expect, test } from './fixtures';

test.describe('seasons and backups', () => {
  test('closes a season only after typing FECHAR', async ({ page, sheet }) => {
    await page.goto('/registros');
    await page.getByRole('button', { name: 'Mais ações' }).click();
    await page.getByRole('menuitem', { name: /^Fechar temporada/ }).click();

    await expect(page).toHaveURL(/\/arquivo$/);
    const dialog = page.getByRole('dialog', { name: 'Fechar a temporada' });
    const confirm = dialog.getByRole('button', { name: 'Fechar temporada' });
    await dialog.getByLabel('Nome da temporada').fill('ITR 2026');
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/para confirmar/).fill('fechar');
    await confirm.click();

    await expect(page.getByText(/Temporada "ITR 2026" guardada; 2 registros/)).toBeVisible();
    expect(sheet.calls.archive).toContainEqual({
      call: 'POST /api/v1/archive/seasons',
      body: { label: 'ITR 2026' },
    });
  });

  test('compares a closed season with now and restores deleted records', async ({
    page,
    sheet,
  }) => {
    await page.goto('/arquivo');
    await page.getByRole('button', { name: /ITR 2025/ }).click();
    const dialog = page.getByRole('dialog', { name: 'ITR 2025' });
    await expect(dialog.getByText(/continuam pendentes agora/)).toBeVisible();

    await dialog.getByRole('button', { name: /Excluídos desde então/ }).click();
    await expect(dialog.getByText('ZECA ANTIGO')).toBeVisible();
    await expect(dialog.getByText('ANA PEREIRA')).toBeHidden();
    await dialog.getByRole('button', { name: 'Restaurar 1 excluído' }).click();

    await expect(page.getByText('1 registro restaurado no fim da planilha.')).toBeVisible();
    expect(sheet.calls.archive).toContainEqual({
      call: 'POST /api/v1/archive/seasons/2025-12-20-itr-2025',
      body: { rowKeys: ['0000000b'] },
    });
    await expect(dialog.getByRole('link', { name: 'Baixar CSV completo' })).toHaveAttribute(
      'href',
      '/api/v1/archive/seasons/2025-12-20-itr-2025?format=csv'
    );
  });

  test('makes a backup on demand', async ({ page, sheet }) => {
    await page.goto('/arquivo');
    await page.getByRole('tab', { name: 'Cópias diárias' }).click();
    await expect(page.getByText('Nenhuma cópia ainda')).toBeVisible();
    await page.getByRole('button', { name: 'Fazer cópia agora' }).click();
    await expect(page.getByText('Cópia da planilha guardada.')).toBeVisible();
    expect(sheet.calls.archive.map((item) => item.call)).toContain('POST /api/v1/archive/backups');
  });
});
