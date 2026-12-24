import { describe, expect, it } from 'vitest';

import { isActiveCell, isAdminCell, resolveAccess } from '@/helpers/user-access';
import type { UserRecord } from '@/repositories/users.repository';

const row = (email: string, role = '', active = ''): UserRecord => ({
  email,
  name: '',
  role,
  active,
});

const OWNERS = ['dono@dev.com'];

describe('resolveAccess', () => {
  it('lets owners in as admin without any row', () => {
    expect(resolveAccess('Dono@Dev.com ', [], OWNERS)).toEqual({
      active: true,
      isAdmin: true,
      role: 'owner',
    });
  });

  it('keeps owners in even when the sheet blocks them', () => {
    const records = [row('dono@dev.com', 'Usuário', 'Não')];
    expect(resolveAccess('dono@dev.com', records, OWNERS).active).toBe(true);
  });

  it('refuses e-mails that are not listed', () => {
    expect(resolveAccess('x@y.com', [row('a@b.com')], OWNERS)).toEqual({
      active: false,
      isAdmin: false,
      role: null,
    });
  });

  it('refuses an empty e-mail', () => {
    expect(resolveAccess('', [row('')], OWNERS).active).toBe(false);
  });

  it('lets listed users in, with their role', () => {
    const records = [row('user@x.com', 'Usuário', 'Sim'), row('adm@x.com', 'Administrador')];
    expect(resolveAccess('user@x.com', records, OWNERS)).toMatchObject({
      active: true,
      isAdmin: false,
      role: 'user',
    });
    expect(resolveAccess('ADM@x.com', records, OWNERS)).toMatchObject({
      active: true,
      isAdmin: true,
      role: 'admin',
    });
  });

  it('refuses a blocked user, even if a duplicate row says active', () => {
    const records = [row('u@x.com', 'Administrador', 'Sim'), row('u@x.com', '', 'Não')];
    expect(resolveAccess('u@x.com', records, OWNERS).active).toBe(false);
  });
});

describe('cell parsing', () => {
  it.each(['', 'Sim', 'sim', 'S', 'TRUE', 'x', 'ativo'])('"%s" is active', (value) => {
    expect(isActiveCell(value)).toBe(true);
  });

  it.each(['Não', 'nao', 'N', 'FALSE', 'falso', '0', 'Inativo', 'Bloqueado'])(
    '"%s" is inactive',
    (value) => {
      expect(isActiveCell(value)).toBe(false);
    }
  );

  it.each(['Administrador', 'admin', 'ADMIN'])('"%s" is admin', (value) => {
    expect(isAdminCell(value)).toBe(true);
  });

  it.each(['', 'Usuário', 'user'])('"%s" is not admin', (value) => {
    expect(isAdminCell(value)).toBe(false);
  });
});
