import 'server-only';

import { serverEnv } from '@/configs/env.server';
import { normaliseText } from '@/helpers/utils';
import { readUserRecords, type UserRecord } from '@/repositories/users.repository';

/**
 * Who may use the app, and as what. Four roles:
 *
 *   owner    — e-mails in OWNER_EMAILS (the developer). Always allowed, always
 *              admin, never affected by the sheet, so nobody can lock them out.
 *   admin    — "Papel" = Administrador in the "Usuários" tab. Sees everything
 *              and decides who else gets in.
 *   operator — "Papel" = Operador. Works the list: marks deliveries and edits
 *              observations (helpers/roles.ts).
 *   user     — any other listed e-mail. Profile only.
 *
 * Anyone else is refused, even with a valid Firebase account: an account
 * alone grants nothing. That also covers accounts created straight through
 * Firebase's public API.
 *
 * The tab is read at most once per CACHE_TTL_MS per instance, so blocking
 * someone takes effect within about a minute. When the sheet cannot be read
 * the answer is 'unknown': callers keep existing sessions on their signed
 * claims for reads (an outage must not log the team out mid-season), refuse
 * writes (proxy.ts) and refuse to open new sessions.
 */

export type UserRole = 'owner' | 'admin' | 'operator' | 'user';

export interface UserAccess {
  /** false when the e-mail is not listed, or is marked inactive. */
  active: boolean;
  isAdmin: boolean;
  role: UserRole | null;
}

export type UserAccessResult = UserAccess | 'unknown';

const DENIED: UserAccess = { active: false, isAdmin: false, role: null };

const INACTIVE_VALUES = new Set([
  'nao',
  'n',
  'false',
  'falso',
  '0',
  'inativo',
  'bloqueado',
  'desativado',
]);

/** Empty counts as active: listing someone is the grant, "Ativo" is the block. */
export function isActiveCell(value: string): boolean {
  return !INACTIVE_VALUES.has(normaliseText(value));
}

export function isAdminCell(value: string): boolean {
  return normaliseText(value).startsWith('admin');
}

/** "Operador", "Operadora" or "Operator", in any case or accent. */
export function isOperatorCell(value: string): boolean {
  const text = normaliseText(value);
  return text.startsWith('operador') || text.startsWith('operator');
}

/** Pure decision, so it can be tested without a spreadsheet. */
export function resolveAccess(
  email: string,
  records: readonly UserRecord[],
  owners: readonly string[]
): UserAccess {
  const key = email.trim().toLowerCase();
  if (!key) return DENIED;
  if (owners.includes(key)) return { active: true, isAdmin: true, role: 'owner' };

  const rows = records.filter((record) => record.email === key);
  if (rows.length === 0) return DENIED;

  // A duplicated e-mail must not become a way around a block: any inactive
  // row wins.
  if (rows.some((record) => !isActiveCell(record.active))) return DENIED;

  // Duplicated rows with different roles: the highest one wins, as before
  // for admin.
  if (rows.some((record) => isAdminCell(record.role))) {
    return { active: true, isAdmin: true, role: 'admin' };
  }
  const isOperator = rows.some((record) => isOperatorCell(record.role));
  return { active: true, isAdmin: false, role: isOperator ? 'operator' : 'user' };
}

const CACHE_TTL_MS = 60_000;
/** After a failed read, wait this long before trying the sheet again. */
const FAILURE_TTL_MS = 15_000;

let directory: { value: Promise<UserRecord[] | null>; expiresAt: number } | null = null;

/** The tab's rows, or null when they could not be read. Never throws. */
function loadDirectory(now: number): Promise<UserRecord[] | null> {
  if (directory && directory.expiresAt > now) return directory.value;

  // Cache the promise, so concurrent requests share one read.
  const entry = {
    value: readUserRecords().catch((error: unknown) => {
      console.error('[user-access] could not read the users tab', error);
      entry.expiresAt = Date.now() + FAILURE_TTL_MS;
      return null;
    }),
    expiresAt: now + CACHE_TTL_MS,
  };
  directory = entry;
  return entry.value;
}

export async function fetchUserAccess(email: string | undefined): Promise<UserAccessResult> {
  const key = email?.trim().toLowerCase() ?? '';
  if (!key) return DENIED;

  const owners = serverEnv.ownerEmails;
  // Owners never wait on, or depend on, the spreadsheet.
  if (owners.includes(key)) return resolveAccess(key, [], owners);

  const records = await loadDirectory(Date.now());
  if (!records) return 'unknown';
  return resolveAccess(key, records, owners);
}

/** Forget the cached tab, e.g. right after the admin screen changes it. */
export function clearUserAccessCache(): void {
  directory = null;
}
