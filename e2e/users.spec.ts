import type { Route } from '@playwright/test';

import type { ManagedUser, UsersResponse } from '../src/interfaces/users';
import { expect, test } from './fixtures';

/** The /api/v1/users fake: an in-memory directory, and every write recorded. */
async function fakeUsers(page: import('@playwright/test').Page) {
  const users: ManagedUser[] = [
    {
      email: 'ana@e2e.test',
      name: 'Ana Teste',
      role: 'owner',
      active: true,
      inSheet: false,
      hasAccount: true,
    },
    {
      email: 'bia@e2e.test',
      name: 'Bia',
      role: 'user',
      active: true,
      inSheet: true,
      hasAccount: true,
    },
  ];
  const writes: { method: string; body: Record<string, unknown> }[] = [];

  await page.route('**/api/v1/users', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      const body: UsersResponse = { users, adminConfigured: true };
      return route.fulfill({ json: body });
    }
    const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
    writes.push({ method: request.method(), body });
    if (request.method() === 'POST') {
      users.push({
        email: String(body.email),
        name: String(body.name ?? ''),
        role: body.role === 'admin' ? 'admin' : 'user',
        active: true,
        inSheet: true,
        hasAccount: true,
      });
      return route.fulfill({ status: 201, json: { created: true } });
    }
    if (request.method() === 'PATCH') {
      const user = users.find((candidate) => candidate.email === body.email);
      if (user && typeof body.active === 'boolean') user.active = body.active;
      return route.fulfill({ json: { ok: true } });
    }
    return route.abort();
  });
  return writes;
}

test.describe('users', () => {
  test('creates a login and shows the details to send', async ({ page, sheet }) => {
    void sheet;
    const writes = await fakeUsers(page);
    await page.goto('/users');
    const main = page.getByRole('main');
    await expect(main.getByText('Bia', { exact: true })).toBeVisible();

    // The owner (the signed-in user here) has no action menu.
    await expect(page.getByRole('button', { name: 'Ações para ana@e2e.test' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Novo usuário' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('E-mail').fill('caio@e2e.test');
    await dialog.getByLabel('Nome (opcional)').fill('Caio');
    await dialog.getByText('Administrador').click();
    const password = await dialog.getByLabel('Senha inicial').inputValue();
    expect(password).toMatch(/^.{12}$/);
    await dialog.getByRole('button', { name: 'Criar acesso' }).click();

    await expect(dialog.getByText('Acesso criado')).toBeVisible();
    await expect(dialog.getByText(`Senha: ${password}`)).toBeVisible();
    expect(writes).toEqual([
      {
        method: 'POST',
        body: { email: 'caio@e2e.test', name: 'Caio', role: 'admin', password },
      },
    ]);
    await dialog.getByRole('button', { name: 'Concluir' }).click();
    await expect(main.getByText('Caio', { exact: true })).toBeVisible();
  });

  test('blocks someone after confirmation', async ({ page, sheet }) => {
    void sheet;
    const writes = await fakeUsers(page);
    await page.goto('/users');

    await page.getByRole('button', { name: 'Ações para bia@e2e.test' }).click();
    await page.getByRole('menuitem', { name: /Bloquear acesso/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Bloquear' }).click();

    await expect(page.getByText('Acesso bloqueado.')).toBeVisible();
    expect(writes).toEqual([{ method: 'PATCH', body: { email: 'bia@e2e.test', active: false } }]);
    await expect(page.getByRole('main').getByText('Bloqueado', { exact: true })).toBeVisible();
  });

  test('summarises access and filters the list', async ({ page, sheet }) => {
    void sheet;
    await fakeUsers(page);
    await page.goto('/users');
    const main = page.getByRole('main');
    await expect(main.getByText('Bia', { exact: true })).toBeVisible();

    await main.getByRole('searchbox', { name: 'Buscar por nome ou e-mail' }).fill('bia');
    await expect(main.getByText('Ana Teste', { exact: true })).toHaveCount(0);
    await main.getByRole('button', { name: 'Limpar busca' }).click();

    await main.getByRole('radio', { name: 'Sem acesso' }).click();
    await expect(main.getByText('Ninguém encontrado com esse filtro.')).toBeVisible();
  });
});
