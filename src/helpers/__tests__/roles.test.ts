import { describe, expect, it, vi } from 'vitest';

vi.mock('@/configs/env.server', () => ({ serverEnv: { ownerEmails: [] } }));
vi.mock('@/repositories/users.repository', () => ({ readUserRecords: vi.fn() }));

import { canOperate, sessionRoleFromAccess, sessionRoleOfClaims } from '@/helpers/roles';
import { isOperatorCell, resolveAccess } from '@/helpers/user-access';

const row = (email: string, role: string, active = 'Sim') => ({ email, name: '', role, active });

describe('isOperatorCell', () => {
  it.each(['Operador', 'operadora', 'OPERATOR', ' Operador '])('recognises %s', (value) => {
    expect(isOperatorCell(value)).toBe(true);
  });

  it.each(['Usuário', 'Administrador', '', 'op'])('does not take %s for an operator', (value) => {
    expect(isOperatorCell(value)).toBe(false);
  });
});

describe('resolveAccess with operators', () => {
  it('lets an operator in, without admin', () => {
    expect(resolveAccess('op@x.com', [row('op@x.com', 'Operador')], [])).toEqual({
      active: true,
      isAdmin: false,
      role: 'operator',
    });
  });

  it('keeps the highest role across duplicated rows', () => {
    const records = [row('a@x.com', 'Operador'), row('a@x.com', 'Administrador')];
    expect(resolveAccess('a@x.com', records, [])).toMatchObject({ isAdmin: true, role: 'admin' });
  });

  it('still lets any inactive row block an operator', () => {
    const records = [row('op@x.com', 'Operador'), row('op@x.com', 'Operador', 'Não')];
    expect(resolveAccess('op@x.com', records, [])).toMatchObject({ active: false });
  });
});

describe('session roles', () => {
  it('derives the role from the claims, with isAdmin as the source of truth', () => {
    expect(sessionRoleOfClaims({ isAdmin: true })).toBe('admin');
    expect(sessionRoleOfClaims({ isAdmin: false, role: 'operator' })).toBe('operator');
    expect(sessionRoleOfClaims({ isAdmin: false, role: 'admin' })).toBe('user');
    expect(sessionRoleOfClaims({})).toBe('user');
  });

  it('maps an access decision to a session role', () => {
    expect(sessionRoleFromAccess({ isAdmin: true, role: 'owner' })).toBe('admin');
    expect(sessionRoleFromAccess({ isAdmin: false, role: 'operator' })).toBe('operator');
    expect(sessionRoleFromAccess({ isAdmin: false, role: 'user' })).toBe('user');
  });

  it('lets admins and operators work the list', () => {
    expect(canOperate('admin')).toBe(true);
    expect(canOperate('operator')).toBe(true);
    expect(canOperate('user')).toBe(false);
    expect(canOperate(null)).toBe(false);
  });
});
