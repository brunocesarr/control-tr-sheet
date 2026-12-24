import { expect, record, test } from './fixtures';

test.describe('new record', () => {
  test.beforeEach(async ({ page, sheet }) => {
    void sheet;
    await page.goto('/registros');
    await expect(record(page, 'ANA PEREIRA')).toBeVisible();
  });

  test('adds a record in the sheet format and shows it in the list', async ({ page, sheet }) => {
    await page.getByRole('button', { name: 'Novo registro' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo registro' });

    await dialog.getByLabel('CPF ou CNPJ *').fill('93541134780');
    await dialog.getByLabel('CIB').fill('70000007');
    await dialog.getByLabel('Nome do contribuinte *').fill('diana souza');
    await dialog.getByLabel('Imóvel rural').fill('fazenda nova');
    // Leaving a field shows the stored format.
    await expect(dialog.getByLabel('CPF ou CNPJ *')).toHaveValue('935.411.347-80');
    await expect(dialog.getByLabel('CIB')).toHaveValue('7.000.000-7');

    await dialog.getByText('Entregue', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Incluir registro' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText('DIANA SOUZA incluído na linha 7.')).toBeVisible();
    expect(sheet.calls.created).toEqual([
      {
        cpf: '935.411.347-80',
        name: 'DIANA SOUZA',
        cib: '7.000.000-7',
        imovelRural: 'FAZENDA NOVA',
        observations: '',
        hasDone: true,
      },
    ]);
    // The list narrows to the new producer.
    await expect(record(page, 'DIANA SOUZA')).toBeVisible();
    await expect(record(page, 'ANA PEREIRA')).toBeHidden();
  });

  test('checks the fields before sending', async ({ page, sheet }) => {
    await page.getByRole('button', { name: 'Novo registro' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo registro' });

    await dialog.getByRole('button', { name: 'Incluir registro' }).click();
    await expect(dialog.getByText('Informe o CPF ou CNPJ.')).toBeVisible();
    await expect(dialog.getByText('Informe o nome do contribuinte.')).toBeVisible();

    await dialog.getByLabel('CPF ou CNPJ *').fill('111.111.111-11');
    await expect(dialog.getByText('CPF ou CNPJ inválido. Confira os números.')).toBeVisible();
    await dialog.getByLabel('Nome do contribuinte *').fill('=HYPERLINK("x")');
    await expect(dialog.getByText('Não pode começar com "=".')).toBeVisible();

    expect(sheet.calls.created).toEqual([]);
  });

  test('offers the known name and reports a duplicate', async ({ page }) => {
    await page.getByRole('button', { name: 'Novo registro' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo registro' });

    await dialog.getByLabel('CPF ou CNPJ *').fill('390.533.447-05');
    await expect(dialog.getByText(/já tem 2 imóveis na planilha/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Usar o nome CARLA DIAS' }).click();
    await expect(dialog.getByLabel('Nome do contribuinte *')).toHaveValue('CARLA DIAS');

    // Same CPF and CIB as row 4: the server refuses it, and the form stays open.
    await dialog.getByLabel('CIB').fill('4.000.000-0');
    await dialog.getByRole('button', { name: 'Incluir registro' }).click();
    await expect(
      dialog.getByText('Já existe um registro com este CPF/CNPJ e CIB (linha 4 da planilha).')
    ).toBeVisible();
    await expect(dialog.getByLabel('Nome do contribuinte *')).toHaveValue('CARLA DIAS');
  });
});

test.describe('delete record', () => {
  test.beforeEach(async ({ page, sheet }) => {
    void sheet;
    await page.goto('/registros');
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
  });

  test('asks first, deletes, and can put the record back', async ({ page, sheet }) => {
    await page.getByRole('button', { name: 'Excluir BRUNO COSTA' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir registro' });
    await expect(dialog).toContainText('A linha 3 de BRUNO COSTA (CIB 3.000.000-0)');

    await dialog.getByRole('button', { name: 'Excluir' }).click();
    await expect(dialog).toBeHidden();
    await expect(record(page, 'BRUNO COSTA')).toBeHidden();
    expect(sheet.calls.deleted).toEqual([{ cellRange: 'B3', rowKey: '00000003' }]);

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByText(/Registro restaurado no fim da planilha/)).toBeVisible();
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
    expect(sheet.calls.created.at(-1)).toMatchObject({
      cpf: '529.982.247-25',
      name: 'BRUNO COSTA',
      cib: '3.000.000-0',
      hasDone: true,
    });
  });

  test('cancelling deletes nothing', async ({ page, sheet }) => {
    await page.getByRole('button', { name: 'Excluir BRUNO COSTA' }).click();
    await page
      .getByRole('dialog', { name: 'Excluir registro' })
      .getByRole('button', { name: 'Cancelar' })
      .click();
    await expect(record(page, 'BRUNO COSTA')).toBeVisible();
    expect(sheet.calls.deleted).toEqual([]);
  });
});
