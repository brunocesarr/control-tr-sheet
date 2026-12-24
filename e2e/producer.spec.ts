import { producerSlug } from '../src/helpers/producer-slug';
import { expect, test } from './fixtures';

/** CARLA DIAS has two properties in seedRows (B4 and B5), both pending. */
const CARLA = `/produtores/${producerSlug('390.533.447-05')}`;

test.describe('producer page', () => {
  test('shows every property of a producer and marks one as delivered', async ({ page, sheet }) => {
    await page.goto(CARLA);
    await expect(page.getByRole('heading', { name: 'CARLA DIAS' })).toBeVisible();
    await expect(page.getByText('0 de 2 imóveis entregues')).toBeVisible();
    await expect(page.getByText('FAZENDA BOA VISTA', { exact: true })).toBeVisible();
    await expect(page.getByText('SITIO SANTA LUZIA', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Marcar FAZENDA BOA VISTA como entregue' }).click();
    await expect.poll(() => sheet.calls.status.length).toBe(1);
    expect(sheet.calls.status[0]).toMatchObject({ cellRange: 'B4', hasDone: true });
    await expect(page.getByText('1 de 2 imóveis entregues')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Marcar FAZENDA BOA VISTA como pendente' })
    ).toBeVisible();
  });

  test('marks every pending property at once', async ({ page, sheet }) => {
    await page.goto(CARLA);
    await page.getByRole('button', { name: 'Marcar todos como entregues' }).click();
    await expect.poll(() => sheet.calls.bulk.length).toBe(1);
    expect(sheet.calls.bulk[0]?.targets).toHaveLength(2);
    await expect(page.getByText('2 de 2 imóveis entregues')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Marcar todos como entregues' })).toBeHidden();
  });

  test('says so when the producer is not in the sheet', async ({ page, sheet }) => {
    void sheet;
    await page.goto('/produtores/00000000');
    await expect(page.getByText('Produtor não encontrado')).toBeVisible();
  });
});
