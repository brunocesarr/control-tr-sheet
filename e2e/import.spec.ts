import { expect, record, test } from './fixtures';

test('imports pasted lines, leaving out the ones with problems', async ({ page, sheet }) => {
  await page.goto('/registros');
  await expect(record(page, 'ANA PEREIRA')).toBeVisible();

  await page.getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: /^Importar registros/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Importar registros' });

  await dialog
    .getByLabel('Linhas a importar')
    .fill(
      [
        'NOME\tCPF/CNPJ\tCIB\tSTATUS',
        'diana souza\t93541134780\t70000007\tentregue',
        'x\t111.111.111-11\t\t',
        'diana souza\t935.411.347-80\t7.000.000-7\t',
      ].join('\n')
    );
  // "Already in the sheet" is covered by the unit tests: the fake rows'
  // keys are not real identity hashes.
  await expect(dialog.getByText('1 prontos')).toBeVisible();
  await expect(dialog.getByText('2 com problema (ficam de fora)')).toBeVisible();
  await expect(dialog.getByText('Repetido: igual à linha 2 do arquivo.')).toBeVisible();

  await dialog.getByRole('button', { name: 'Importar 1 registro' }).click();
  await expect(page.getByRole('dialog', { name: 'Importação concluída' })).toContainText(
    '1 registro incluído no fim da planilha.'
  );
  expect(sheet.calls.imported[0]?.records).toEqual([
    {
      cpf: '935.411.347-80',
      name: 'DIANA SOUZA',
      cib: '7.000.000-7',
      imovelRural: '',
      observations: '',
      hasDone: true,
    },
  ]);

  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('searchbox').fill('diana');
  await expect(record(page, 'DIANA SOUZA')).toBeVisible();
});
