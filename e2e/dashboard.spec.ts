import { ROW_MISMATCH_MESSAGE } from '../src/helpers/row-identity';
import { expect, record, test } from './fixtures';

test.describe('dashboard', () => {
  test.beforeEach(async ({ page, sheet }) => {
    void sheet; // installs the fakes before navigating
    await page.goto('/registros');
    await expect(record(page, 'ANA PEREIRA')).toBeVisible();
  });

  test('shows the season summary and fits the screen', async ({ page }) => {
    await expect(page.getByRole('button', { name: /^Entregues: 1\./ })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('marks a record as delivered, then undoes it', async ({ page, sheet }) => {
    const toggle = page.getByRole('switch', { name: 'Marcar entrega de ANA PEREIRA' });
    await toggle.click();

    await expect(
      page.getByRole('switch', { name: 'Desmarcar entrega de ANA PEREIRA' })
    ).toBeVisible();
    expect(sheet.calls.status).toEqual([{ cellRange: 'B2', rowKey: '00000002', hasDone: true }]);

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByText('Alteração desfeita.')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Marcar entrega de ANA PEREIRA' })).toBeVisible();
    expect(sheet.calls.status.at(-1)).toEqual({
      cellRange: 'B2',
      rowKey: '00000002',
      hasDone: false,
    });
  });

  test('reports a moved row and keeps the record unchanged', async ({ page, sheet }) => {
    sheet.failNextWriteWithMismatch();
    await page.getByRole('switch', { name: 'Marcar entrega de ANA PEREIRA' }).click();

    await expect(page.getByText(ROW_MISMATCH_MESSAGE)).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Marcar entrega de ANA PEREIRA' })).toBeVisible();
    expect(sheet.rows.find((row) => row.name === 'ANA PEREIRA')?.hasDone).toBe(false);
  });

  test('adds an observation, and asks before removing one', async ({ page, sheet }) => {
    await page.getByRole('button', { name: 'Adicionar observação de ANA PEREIRA' }).click();
    const dialog = page.getByRole('dialog', { name: 'Adicionar observação' });
    await dialog.getByRole('textbox').fill('Ligar na segunda');
    await dialog.getByRole('button', { name: 'Salvar' }).click();

    await expect(dialog).toBeHidden();
    expect(sheet.calls.observations.at(-1)).toMatchObject({
      cellRange: 'B2',
      observations: 'Ligar na segunda',
    });

    await page.getByRole('button', { name: 'Editar observação de DANIEL ROCHA' }).click();
    await page
      .getByRole('dialog', { name: 'Editar observação' })
      .getByRole('button', { name: 'Remover' })
      .click();
    const confirm = page.getByRole('dialog', { name: 'Remover observação?' });
    await expect(confirm).toBeVisible();

    // Escape closes only the confirmation, the editor stays open.
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Editar observação' })).toBeVisible();
    expect(sheet.calls.observations).toHaveLength(1);
  });

  test('groups a producer and marks all their properties at once', async ({ page, sheet }) => {
    await record(page, 'CARLA DIAS')
      .getByRole('button', { name: /Ver os 2 imóveis de CARLA DIAS/ })
      .click();

    const banner = page.getByRole('region', { name: 'Produtor', exact: true });
    await expect(banner).toContainText('0 de 2 imóveis entregues');
    await expect(page).toHaveURL(/busca=390\.533\.447-05/);

    await banner.getByRole('button', { name: 'Selecionar os 2' }).click();
    await page
      .getByRole('region', { name: 'Ações da seleção' })
      .getByRole('button', { name: /entregue/i })
      .click();
    await page
      .getByRole('dialog', { name: 'Confirmar alteração' })
      .getByRole('button', { name: 'Confirmar' })
      .click();

    await expect(banner).toContainText('2 de 2 imóveis entregues');
    expect(sheet.calls.bulk.at(-1)).toEqual({
      hasDone: true,
      targets: [
        { cellRange: 'B4', rowKey: '00000004' },
        { cellRange: 'B5', rowKey: '00000005' },
      ],
    });
  });

  test('keeps the filter in the URL and honours the back button', async ({ page }) => {
    await page
      .getByRole('button', { name: /Pendentes/ })
      .first()
      .click();
    await expect(page).toHaveURL(/status=pendentes/);
    await expect(record(page, 'BRUNO COSTA')).toHaveCount(0);

    await page.getByRole('searchbox').fill('daniel');
    await expect(page).toHaveURL(/busca=daniel/);
    await expect(record(page, 'ANA PEREIRA')).toHaveCount(0);

    await page.goBack();
    await expect(page).not.toHaveURL(/status=/);
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
  });

  test('opens a shared link already filtered', async ({ page }) => {
    await page.goto('/registros?status=entregues');
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
    await expect(record(page, 'ANA PEREIRA')).toHaveCount(0);
  });
});
