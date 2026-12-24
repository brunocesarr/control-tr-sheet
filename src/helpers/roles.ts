/**
 * Session roles, shared by server and browser.
 *
 *   admin    — everything: records, import, seasons, backups, deadline,
 *              trash and people. Owners (OWNER_EMAILS) are admins.
 *   operator — the day-to-day work: sees the overview, the list and the
 *              history; marks deliveries (one at a time or a selection) and
 *              edits observations. Cannot add, correct, delete or import
 *              records, reset every status, or manage anything else.
 *   user     — profile only.
 *
 * `isAdmin` stays the source of truth for admin: tokens issued before roles
 * existed carry only that flag. The `role` claim only tells an operator from
 * a user, so an inconsistent token ('admin' role without the flag) grants
 * nothing beyond 'user'.
 */
export type SessionRole = 'admin' | 'operator' | 'user';

export const SESSION_ROLE_LABELS: Record<SessionRole, string> = {
  admin: 'Administrador',
  operator: 'Operador',
  user: 'Usuário',
};

/** The role a set of session claims (or a session API response) stands for. */
export function sessionRoleOfClaims(claims: { isAdmin?: unknown; role?: unknown }): SessionRole {
  if (claims.isAdmin === true) return 'admin';
  return claims.role === 'operator' ? 'operator' : 'user';
}

/** The session role for an access decision from the "Usuários" tab. */
export function sessionRoleFromAccess(access: {
  isAdmin: boolean;
  role: string | null;
}): SessionRole {
  if (access.isAdmin) return 'admin';
  return access.role === 'operator' ? 'operator' : 'user';
}

/** May use the overview, the list and the history. */
export function canOperate(role: SessionRole | null | undefined): boolean {
  return role === 'admin' || role === 'operator';
}
