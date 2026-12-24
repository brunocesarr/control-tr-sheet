import type { FirebaseAccount } from '@/helpers/firebase-admin';
import { isAdminCell, isOperatorCell, resolveAccess } from '@/helpers/user-access';
import type { ManagedRole, ManagedUser, UpdateUserInput } from '@/interfaces/users';
import type { UserRecord } from '@/repositories/users.repository';

/**
 * Pure rules behind the "Usuários" screen, kept apart from the route so they
 * can be tested without Firebase or a spreadsheet.
 */

const ROLE_ORDER: Record<ManagedRole, number> = { owner: 0, admin: 1, operator: 2, user: 3 };

/**
 * One entry per e-mail found in the tab, in Firebase or in OWNER_EMAILS.
 * Access is decided exactly as at sign-in (resolveAccess), so the screen can
 * never show "active" for someone the login would refuse.
 */
export function mergeDirectory(
  records: readonly UserRecord[],
  accounts: readonly FirebaseAccount[],
  owners: readonly string[]
): ManagedUser[] {
  const emails = new Set<string>([
    ...owners,
    ...records.map((record) => record.email),
    ...accounts.map((account) => account.email),
  ]);

  const users = [...emails]
    .filter((email) => email.length > 0)
    .map((email): ManagedUser => {
      const rows = records.filter((record) => record.email === email);
      const account = accounts.find((candidate) => candidate.email === email);
      const access = resolveAccess(email, records, owners);
      // From the rows, not from access: a blocked admin still shows as admin.
      const role: ManagedRole = owners.includes(email)
        ? 'owner'
        : rows.some((row) => isAdminCell(row.role))
          ? 'admin'
          : rows.some((row) => isOperatorCell(row.role))
            ? 'operator'
            : 'user';
      return {
        email,
        name: rows.find((row) => row.name)?.name || account?.name || '',
        role,
        active: access.active,
        inSheet: rows.length > 0,
        hasAccount: account !== undefined,
        createdAt: account?.createdAt,
        lastLoginAt: account?.lastLoginAt,
      };
    });

  return users.sort(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR')
  );
}

/**
 * Why `actor` may not make `change` to `target`, or null when allowed.
 *
 *   • Owners are managed through OWNER_EMAILS only.
 *   • Nobody blocks, removes or demotes themselves here (to operator or
 *     user): a slip would lock the only admin out. Their own name and
 *     password live in the profile.
 */
export function refuseChange(
  actorEmail: string,
  targetEmail: string,
  owners: readonly string[],
  change: Omit<UpdateUserInput, 'email'> | 'delete'
): string | null {
  const actor = actorEmail.trim().toLowerCase();
  const target = targetEmail.trim().toLowerCase();

  if (owners.includes(target)) {
    return 'O dono do sistema não pode ser alterado por esta tela.';
  }
  if (actor === target) {
    if (change === 'delete') return 'Você não pode remover a si mesmo.';
    if (change.active === false) return 'Você não pode bloquear a si mesmo.';
    if (change.role !== undefined && change.role !== 'admin') {
      return 'Você não pode tirar o seu próprio papel de administrador.';
    }
    if (change.password !== undefined) return 'Troque a sua senha em Perfil → Segurança.';
  }
  return null;
}

/** Identity Toolkit refusals, in words the admin can act on. */
export function describeFirebaseAdminError(code: string): string {
  switch (code) {
    case 'EMAIL_EXISTS':
      return 'Já existe uma conta com este e-mail.';
    case 'INVALID_EMAIL':
      return 'E-mail inválido.';
    case 'WEAK_PASSWORD':
      return 'Senha fraca demais.';
    case 'USER_NOT_FOUND':
      return 'Esta conta não existe mais no Firebase. Atualize a lista.';
    case 'TOO_MANY_ATTEMPTS_TRY_LATER':
      return 'Muitas tentativas. Aguarde alguns minutos.';
    case 'PERMISSION_DENIED':
    case 'INSUFFICIENT_PERMISSION':
      return 'A credencial do Firebase não tem permissão para gerenciar contas.';
    default:
      return 'O Firebase recusou a operação. Tente novamente.';
  }
}
