import { serverEnv } from '@/configs/env.server';
import { jsonError, requireAdmin } from '@/helpers/auth.server';
import {
  FirebaseAdminError,
  FirebaseAdminNotConfiguredError,
  createAccount,
  deleteAccount,
  findAccountByEmail,
  isFirebaseAdminConfigured,
  listAccounts,
  updateAccount,
} from '@/helpers/firebase-admin';
import { logEvent } from '@/helpers/server-log';
import { revokeUserSessions } from '@/helpers/session-revocation';
import { clearUserAccessCache } from '@/helpers/user-access';
import { describeFirebaseAdminError, mergeDirectory, refuseChange } from '@/helpers/user-directory';
import {
  PASSWORD_RULES_MESSAGE,
  validateEmail,
  validateName,
  validatePassword,
} from '@/helpers/validators';
import type {
  AssignableRole,
  CreateUserInput,
  UpdateUserInput,
  UsersResponse,
} from '@/interfaces/users';
import {
  deleteUserRecords,
  readUserRecords,
  upsertUserRecord,
} from '@/repositories/users.repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * /api/v1/users — the "Usuários" screen. Admin only.
 *
 * Two stores, written in the order that fails safe:
 *   • Access lives in the "Usuários" tab. Granting writes the account first
 *     and the row last; revoking writes the row first. A half-done operation
 *     therefore never leaves someone with more access than intended.
 *   • Passwords live in Firebase (helpers/firebase-admin.ts).
 *
 * Blocking, removing or resetting someone's password also revokes their open
 * sessions at once (helpers/session-revocation.ts), instead of within the
 * minute the users tab takes to be read again.
 *
 * Owners (OWNER_EMAILS) are read-only here, and nobody can block, remove or
 * demote themselves (helpers/user-directory.ts → refuseChange).
 *
 * Password rules come from helpers/validators.ts, the same source the forms
 * use, so the message can never drift from the check.
 */

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const ROLES: readonly AssignableRole[] = ['admin', 'operator', 'user'];
const isRole = (value: unknown): value is AssignableRole =>
  typeof value === 'string' && (ROLES as readonly string[]).includes(value);

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const body = (await request.json().catch(() => null)) as unknown;
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
}

function failure(error: unknown, action: string): Response {
  if (error instanceof FirebaseAdminNotConfiguredError) {
    return jsonError(
      'A gestão de contas não está configurada (FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY).',
      503
    );
  }
  if (error instanceof FirebaseAdminError) {
    console.error(`[api/v1/users] ${action}: Firebase refused`, error.code);
    const status = error.status >= 500 ? 502 : error.code === 'EMAIL_EXISTS' ? 409 : 400;
    return jsonError(describeFirebaseAdminError(error.code), status);
  }
  console.error(`[api/v1/users] ${action} failed`, error);
  return jsonError('Não foi possível concluir a operação. Tente novamente.', 500);
}

/**
 * What was done, searchable in the logs as "user-admin". The actor is the
 * Firebase uid; no e-mail or password is logged (same rule as error reports).
 */
function audit(actorUid: string, action: string, details: Record<string, unknown> = {}) {
  logEvent('info', 'user-admin', { actor: actorUid, action, ...details });
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  try {
    const adminConfigured = isFirebaseAdminConfigured();
    const [records, accounts] = await Promise.all([
      readUserRecords(),
      adminConfigured ? listAccounts() : Promise.resolve([]),
    ]);
    const body: UsersResponse = {
      users: mergeDirectory(records, accounts, serverEnv.ownerEmails),
      adminConfigured,
    };
    return Response.json(body, { headers: NO_STORE });
  } catch (error) {
    return failure(error, 'GET');
  }
}

/**
 * POST { email, name, role, password } — gives someone access.
 * An e-mail that already has a Firebase account (created in the Console, or
 * left behind by a half-done attempt) is adopted: its password is reset to
 * the one given, so the admin always knows the password they hand over.
 */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = await readBody(request);
  const input: CreateUserInput = {
    email: String(body?.email ?? '')
      .trim()
      .toLowerCase(),
    name: String(body?.name ?? '').trim(),
    role: isRole(body?.role) ? body.role : 'user',
    password: String(body?.password ?? ''),
  };

  if (!validateEmail(input.email)) return jsonError('Informe um e-mail válido.', 400);
  if (input.name && !validateName(input.name)) {
    return jsonError('Use de 2 a 60 letras no nome.', 400);
  }
  if (!validatePassword(input.password)) return jsonError(PASSWORD_RULES_MESSAGE, 400);

  const refusal = refuseChange(guard.email ?? '', input.email, serverEnv.ownerEmails, {
    role: input.role,
  });
  if (refusal) return jsonError(refusal, 403);

  try {
    const existing = await findAccountByEmail(input.email);
    if (existing) {
      await updateAccount(existing.uid, {
        password: input.password,
        name: input.name || undefined,
        disabled: false,
      });
      // The password changed: sessions opened with the old one end.
      await revokeUserSessions(input.email);
    } else {
      await createAccount(input);
    }
    await upsertUserRecord(input.email, { name: input.name, role: input.role, active: true });
    clearUserAccessCache();

    audit(guard.sub, existing ? 'grant-existing' : 'create', { role: input.role });
    return Response.json({ created: !existing }, { status: existing ? 200 : 201 });
  } catch (error) {
    return failure(error, 'POST');
  }
}

/**
 * PATCH { email, name?, role?, active?, password? }
 * A password for someone without a Firebase account (a row typed straight
 * into the tab) creates the account.
 */
export async function PATCH(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = await readBody(request);
  const input: UpdateUserInput = {
    email: String(body?.email ?? '')
      .trim()
      .toLowerCase(),
  };
  if (typeof body?.name === 'string') input.name = body.name.trim();
  if (isRole(body?.role)) input.role = body.role;
  if (typeof body?.active === 'boolean') input.active = body.active;
  if (typeof body?.password === 'string') input.password = body.password;

  if (!validateEmail(input.email)) return jsonError('Informe um e-mail válido.', 400);
  if (input.name && !validateName(input.name)) {
    return jsonError('Use de 2 a 60 letras no nome.', 400);
  }
  if (input.password !== undefined && !validatePassword(input.password)) {
    return jsonError(PASSWORD_RULES_MESSAGE, 400);
  }
  const { email, ...change } = input;
  if (Object.keys(change).length === 0) return jsonError('Nada para alterar.', 400);

  const refusal = refuseChange(guard.email ?? '', email, serverEnv.ownerEmails, change);
  if (refusal) return jsonError(refusal, 403);

  try {
    const sheetPatch = { name: change.name, role: change.role, active: change.active };
    const revoking = change.active === false;

    // Revoke in the sheet first: from then on the person is out, whatever
    // happens to the Firebase call. Open sessions end now, not in a minute.
    if (revoking) {
      await upsertUserRecord(email, sheetPatch);
      clearUserAccessCache();
      await revokeUserSessions(email);
    }

    const touchesAccount =
      change.password !== undefined || change.name !== undefined || change.active !== undefined;
    if (touchesAccount && isFirebaseAdminConfigured()) {
      const account = await findAccountByEmail(email);
      if (account) {
        await updateAccount(account.uid, {
          password: change.password,
          name: change.name,
          disabled: change.active === undefined ? undefined : !change.active,
        });
        // A new password set by an admin ends the sessions opened with the old one.
        if (change.password !== undefined && !revoking) await revokeUserSessions(email);
      } else if (change.password !== undefined) {
        await createAccount({ email, password: change.password, name: change.name });
      }
    } else if (change.password !== undefined) {
      throw new FirebaseAdminNotConfiguredError();
    }

    if (!revoking) {
      await upsertUserRecord(email, sheetPatch);
      clearUserAccessCache();
    }

    audit(guard.sub, 'update', {
      role: change.role,
      active: change.active,
      name: change.name !== undefined,
      password: change.password !== undefined,
    });
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error, 'PATCH');
  }
}

/** DELETE { email } — removes the row (access) first, then the account. */
export async function DELETE(request: Request) {
  const guard = await requireAdmin();
  if (guard instanceof Response) return guard;

  const body = await readBody(request);
  const email = String(body?.email ?? '')
    .trim()
    .toLowerCase();
  if (!validateEmail(email)) return jsonError('Informe um e-mail válido.', 400);

  const refusal = refuseChange(guard.email ?? '', email, serverEnv.ownerEmails, 'delete');
  if (refusal) return jsonError(refusal, 403);

  try {
    await deleteUserRecords(email);
    clearUserAccessCache();
    await revokeUserSessions(email);

    if (isFirebaseAdminConfigured()) {
      const account = await findAccountByEmail(email);
      if (account) await deleteAccount(account.uid);
    }

    audit(guard.sub, 'delete');
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error, 'DELETE');
  }
}
