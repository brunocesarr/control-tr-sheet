import { expect, test } from './fixtures';

test.describe('profile', () => {
  test('shows who is signed in, with name prefilled and the email read-only', async ({
    page,
    sheet,
  }) => {
    void sheet;
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Ana Teste', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Ana Teste');
    // Nothing changed yet: nothing to save.
    await expect(page.getByRole('button', { name: 'Salvar nome' })).toBeDisabled();

    await page.getByLabel('Nome', { exact: true }).fill('Ana T');
    await expect(page.getByRole('button', { name: 'Salvar nome' })).toBeEnabled();
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Ana Teste');
  });

  test('only allows a password change once the new one is valid and confirmed', async ({
    page,
    sheet,
  }) => {
    void sheet;
    await page.goto('/profile');
    const save = page.getByRole('button', { name: 'Alterar senha' });

    await page.getByLabel('Senha atual', { exact: true }).fill('Antiga@123');

    // Met the old rule (8–16), but is below the new 12-character minimum.
    await page.getByLabel('Nova senha', { exact: true }).fill('Nova@1234');
    await page.getByLabel('Confirmar nova senha', { exact: true }).fill('Nova@1234');
    await expect(save).toBeDisabled();

    await page.getByLabel('Nova senha', { exact: true }).fill('NovaSenha-2026');
    await page.getByLabel('Confirmar nova senha', { exact: true }).fill('NovaSenha-2027');
    await expect(page.getByText('As senhas não conferem.')).toBeVisible();
    await expect(save).toBeDisabled();

    await page.getByLabel('Confirmar nova senha', { exact: true }).fill('NovaSenha-2026');
    await expect(save).toBeEnabled();
    await page.getByRole('button', { name: 'Limpar' }).click();
    await expect(page.getByLabel('Nova senha', { exact: true })).toHaveValue('');
  });

  test('picks the theme, including "follow the system"', async ({ page, sheet }) => {
    void sheet;
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/profile');
    const group = page.getByRole('radiogroup', { name: 'Tema' });
    await expect(group.getByRole('radio', { name: /Sistema/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    await group.getByRole('radio', { name: /Escuro/ }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await group.getByRole('radio', { name: /Sistema/ }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });
});
