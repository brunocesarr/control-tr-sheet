import { describe, expect, it } from 'vitest';

import type { FirebaseAccount } from '@/helpers/firebase-admin';
import { mergeDirectory, refuseChange } from '@/helpers/user-directory';
import type { UserRecord } from '@/repositories/users.repository';

const row = (email: string, role = '', active = '', name = ''): UserRecord => ({
  email,
  name,
  role,
  active,
});
const account = (email: string, extra: Partial<FirebaseAccount> = {}): FirebaseAccount => ({
  uid: `uid-${email}`,
  email,
  name: '',
  disabled: false,
  ...extra,
});

const OWNERS = ['dono@dev.com'];

describe('mergeDirectory', () => {
  const users = mergeDirectory(
    [
      row('adm@x.com', 'Administrador', 'Sim', 'Ana'),
      row('bloq@x.com', 'Administrador', 'Não'),
      row('semlogin@x.com', 'Usuário'),
    ],
    [
      account('adm@x.com', { lastLoginAt: '2026-12-01T10:00:00.000Z' }),
      account('bloq@x.com'),
      account('solto@x.com', { name: 'Solto' }),
      account('dono@dev.com'),
    ],
    OWNERS
  );
  const find = (email: string) => users.find((user) => user.email === email);

  it('lists every e-mail once, from the tab, Firebase and the owners', () => {
    expect(users.map((user) => user.email).sort()).toEqual(
      ['adm@x.com', 'bloq@x.com', 'dono@dev.com', 'semlogin@x.com', 'solto@x.com'].sort()
    );
  });

  it('decides access exactly as the login does', () => {
    expect(find('dono@dev.com')).toMatchObject({ role: 'owner', active: true, inSheet: false });
    expect(find('adm@x.com')).toMatchObject({ role: 'admin', active: true, name: 'Ana' });
    expect(find('solto@x.com')).toMatchObject({ active: false, inSheet: false, name: 'Solto' });
    expect(find('semlogin@x.com')).toMatchObject({ active: true, hasAccount: false });
  });

  it('keeps the role of a blocked admin visible', () => {
    expect(find('bloq@x.com')).toMatchObject({ role: 'admin', active: false, inSheet: true });
  });

  it('puts people with access first, owner before admins', () => {
    expect(users[0]?.email).toBe('dono@dev.com');
    expect(users.at(-1)?.active).toBe(false);
  });
});

describe('refuseChange', () => {
  it('never touches an owner', () => {
    expect(refuseChange('adm@x.com', 'dono@dev.com', OWNERS, { role: 'user' })).toMatch(/dono/);
    expect(refuseChange('adm@x.com', 'DONO@dev.com', OWNERS, 'delete')).toMatch(/dono/);
  });

  it('does not let an admin lock themselves out', () => {
    expect(refuseChange('adm@x.com', 'adm@x.com', OWNERS, 'delete')).not.toBeNull();
    expect(refuseChange('adm@x.com', 'adm@x.com', OWNERS, { active: false })).not.toBeNull();
    expect(refuseChange('adm@x.com', 'adm@x.com', OWNERS, { role: 'user' })).not.toBeNull();
    expect(refuseChange('adm@x.com', 'adm@x.com', OWNERS, { password: 'x' })).toMatch(/Perfil/);
  });

  it('allows harmless changes to oneself and anything on others', () => {
    expect(refuseChange('adm@x.com', 'adm@x.com', OWNERS, { name: 'Ana' })).toBeNull();
    expect(refuseChange('adm@x.com', 'u@x.com', OWNERS, 'delete')).toBeNull();
    expect(refuseChange('adm@x.com', 'u@x.com', OWNERS, { active: false })).toBeNull();
  });
});
