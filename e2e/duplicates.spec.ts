import { expect, test } from './fixtures';

test('points out duplicated rows for review, without deleting anything', async ({
  page,
  sheet,
}) => {
  // Same CPF and CIB as BRUNO COSTA (B3), with a different observation.
  const original = sheet.rows.find((row) => row.cellRange === 'B3')!;
  sheet.rows.push({
    ...original,
    cellRange: 'B9',
    cpf: '52998224725', // other formatting, same document
    observations: 'Copiado da planilha antiga',
  });

  await page.goto('/registros');
  const notice = page.getByRole('status').filter({ hasText: 'mais de uma vez na planilha' });
  await expect(notice).toContainText('1 registro aparece mais de uma vez na planilha');

  await notice.getByRole('button', { name: 'Revisar' }).click();
  await expect(page).toHaveURL(/status=duplicados/);

  const review = page.getByRole('region', { name: 'Registros duplicados' });
  const group = review.getByRole('listitem').filter({ hasText: 'BRUNO COSTA' });
  await expect(group).toContainText('Diferem em observação');
  await expect(group.getByText('Linha 3', { exact: true })).toBeVisible();
  await expect(group.getByText('Linha 9', { exact: true })).toBeVisible();
  await expect(notice).toBeHidden();

  // Back to the full list; nothing was written to the sheet.
  await review.getByRole('button', { name: 'Voltar' }).click();
  await expect(page).not.toHaveURL(/status=/);
  expect(sheet.calls.status).toEqual([]);
  expect(sheet.calls.bulk).toEqual([]);
});

test('says so when there are no duplicates', async ({ page, sheet }) => {
  void sheet;
  await page.goto('/registros?status=duplicados');
  await expect(page.getByText('Nenhum registro duplicado. Tudo certo.')).toBeVisible();
});
