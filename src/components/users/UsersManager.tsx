'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import {
  MdBlock,
  MdCheckCircleOutline,
  MdDeleteOutline,
  MdErrorOutline,
  MdGroup,
  MdKey,
  MdLockOpen,
  MdPersonAdd,
  MdRefresh,
  MdVerifiedUser,
  MdWarningAmber,
} from 'react-icons/md';
import { toast } from 'react-toastify';

import { ConfirmModal } from '@/components/CustomModals';
import Skeleton from '@/components/Skeleton';
import ActionMenu, { type ActionMenuItem } from '@/components/ui/ActionMenu';
import Avatar from '@/components/ui/Avatar';
import NewUserModal from '@/components/users/NewUserModal';
import SetPasswordModal from '@/components/users/SetPasswordModal';
import { AuthContext } from '@/contexts/useAuthContext';
import { formatRelativeTime } from '@/helpers/relative-time';
import { useNow } from '@/hooks/useNow';
import type { CreateUserInput, ManagedUser, UpdateUserInput } from '@/interfaces/users';
import { createUser, fetchUsers, removeUser, updateUser } from '@/repositories/users.client';

const USERS_QUERY_KEY = ['users'] as const;

const ROLE_BADGE = {
  owner: { label: 'Dono', className: 'bg-violet-100 text-violet-700' },
  admin: { label: 'Administrador', className: 'bg-emerald-100 text-emerald-700' },
  user: { label: 'Usuário', className: 'bg-slate-100 text-slate-600' },
} as const;

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${className}`}>
      {children}
    </span>
  );
}

type Pending = { kind: 'block' | 'remove'; user: ManagedUser } | null;

/**
 * Who may sign in. Each row merges the "Usuários" tab (access, role) with the
 * Firebase account (password, last sign-in). Every action goes through
 * /api/v1/users, which also refuses to touch the owner or let an admin lock
 * themselves out; the menu just does not offer those.
 */
export default function UsersManager() {
  const now = useNow();
  const queryClient = useQueryClient();
  const { loggedInUser } = useContext(AuthContext);
  const me = loggedInUser?.email.toLowerCase() ?? '';

  const [newUserKey, setNewUserKey] = useState(0);
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [passwordFor, setPasswordFor] = useState<ManagedUser | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: USERS_QUERY_KEY,
    queryFn: fetchUsers,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY });

  const { mutateAsync: create } = useMutation({
    mutationFn: (input: CreateUserInput) => createUser(input),
    onSettled: refresh,
  });
  const { mutateAsync: update } = useMutation({
    mutationFn: (input: UpdateUserInput) => updateUser(input),
    onSettled: refresh,
  });
  const { mutateAsync: remove } = useMutation({
    mutationFn: (email: string) => removeUser(email),
    onSettled: refresh,
  });

  /** Quick actions from the menu: toast on both outcomes. */
  const run = async (task: Promise<unknown>, success: string) => {
    try {
      await task;
      toast.success(success);
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Não foi possível concluir.');
    }
  };

  const adminConfigured = data?.adminConfigured ?? true;
  const users = data?.users ?? [];
  const withAccess = users.filter((user) => user.active).length;

  const menuFor = (user: ManagedUser): ActionMenuItem[] => {
    const items: ActionMenuItem[] = [];
    if (!user.inSheet || !user.active) {
      items.push({
        key: 'grant',
        label: user.inSheet ? 'Desbloquear acesso' : 'Liberar acesso',
        icon: MdLockOpen,
        onSelect: () => void run(update({ email: user.email, active: true }), 'Acesso liberado.'),
      });
    }
    items.push(
      user.role === 'admin'
        ? {
            key: 'role',
            label: 'Tornar usuário',
            description: 'Perde o acesso ao painel',
            icon: MdVerifiedUser,
            onSelect: () =>
              void run(update({ email: user.email, role: 'user' }), 'Agora é usuário.'),
          }
        : {
            key: 'role',
            label: 'Tornar administrador',
            description: 'Vê o painel e gerencia usuários',
            icon: MdVerifiedUser,
            onSelect: () =>
              void run(update({ email: user.email, role: 'admin' }), 'Agora é administrador.'),
          },
      {
        key: 'password',
        label: user.hasAccount ? 'Definir nova senha' : 'Criar login',
        icon: MdKey,
        disabled: !adminConfigured,
        onSelect: () => setPasswordFor(user),
      }
    );
    if (user.inSheet && user.active) {
      items.push({
        key: 'block',
        label: 'Bloquear acesso',
        icon: MdBlock,
        tone: 'danger',
        onSelect: () => setPending({ kind: 'block', user }),
      });
    }
    items.push({
      key: 'remove',
      label: 'Remover',
      description: 'Apaga o login e a linha da planilha',
      icon: MdDeleteOutline,
      tone: 'danger',
      onSelect: () => setPending({ kind: 'remove', user }),
    });
    return items;
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-slate-600">
          {data ? (
            <>
              <strong className="font-semibold text-slate-900">{withAccess}</strong>{' '}
              {withAccess === 1 ? 'pessoa com acesso' : 'pessoas com acesso'}
            </>
          ) : (
            'Quem pode entrar no painel'
          )}
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label="Atualizar lista"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-surface text-slate-600 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-60">
          <MdRefresh aria-hidden className={`text-lg ${isFetching ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => {
            setNewUserKey((key) => key + 1);
            setNewUserOpen(true);
          }}
          disabled={!adminConfigured}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
          <MdPersonAdd aria-hidden className="text-lg" /> Novo usuário
        </button>
      </div>

      {!adminConfigured && (
        <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <MdWarningAmber aria-hidden className="mt-0.5 shrink-0 text-lg" />
          <p>
            A criação de logins e a troca de senhas não estão configuradas neste ambiente
            (FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY). Papel e bloqueio continuam funcionando.
          </p>
        </div>
      )}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
          <MdErrorOutline aria-hidden className="mx-auto mb-2 text-2xl" />
          {(error as Error).message || 'Não foi possível carregar os usuários.'}
        </div>
      ) : isLoading ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-surface px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
            <MdGroup aria-hidden className="text-2xl" />
          </span>
          <p className="text-sm font-semibold text-slate-900">Ninguém cadastrado ainda</p>
          <p className="max-w-sm text-xs text-slate-500">
            Use “Novo usuário” para criar o login e liberar o acesso de alguém.
          </p>
        </div>
      ) : (
        // No overflow-hidden here: it would clip the action menu of the last rows.
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-surface shadow-card">
          {users.map((user) => {
            const isMe = user.email === me;
            const role = ROLE_BADGE[user.role];
            const lastLogin = user.lastLoginAt ? Date.parse(user.lastLoginAt) : 0;
            const manageable = user.role !== 'owner' && !isMe;
            return (
              <li key={user.email} className="flex items-center gap-3 p-4">
                <Avatar name={user.name} email={user.email} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {user.name || user.email}
                    </span>
                    <Badge className={role.className}>{role.label}</Badge>
                    {isMe && <Badge className="bg-sky-100 text-sky-700">Você</Badge>}
                    {user.role !== 'owner' && !user.inSheet && (
                      <Badge className="bg-amber-100 text-amber-800">Sem acesso</Badge>
                    )}
                    {user.inSheet && !user.active && (
                      <Badge className="bg-red-100 text-red-700">Bloqueado</Badge>
                    )}
                    {adminConfigured && !user.hasAccount && (
                      <Badge className="bg-amber-100 text-amber-800">Sem login</Badge>
                    )}
                  </div>
                  {user.name && <p className="truncate text-xs text-slate-600">{user.email}</p>}
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                    {user.active ? (
                      <MdCheckCircleOutline aria-hidden className="text-emerald-600" />
                    ) : (
                      <MdBlock aria-hidden className="text-slate-400" />
                    )}
                    {lastLogin > 0 && now > 0
                      ? `Último acesso ${formatRelativeTime(lastLogin, now)}`
                      : user.hasAccount
                        ? 'Ainda não entrou'
                        : 'Sem login criado'}
                  </p>
                </div>
                {manageable && (
                  <ActionMenu items={menuFor(user)} label={`Ações para ${user.email}`} />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="px-1 text-xs text-slate-500">
        O acesso fica na aba <strong>Usuários</strong> da planilha e as mudanças valem em até 1
        minuto, inclusive para quem já está com o app aberto. O dono do sistema não aparece com
        ações porque é definido nas configurações do servidor.
      </p>

      <NewUserModal
        key={newUserKey}
        open={newUserOpen}
        onClose={() => setNewUserOpen(false)}
        onCreate={async (input) => {
          await create(input);
        }}
      />

      <SetPasswordModal
        key={passwordFor?.email ?? 'none'}
        user={passwordFor}
        onClose={() => setPasswordFor(null)}
        onConfirm={async (email, password) => {
          await update({ email, password });
        }}
      />

      <ConfirmModal
        open={pending?.kind === 'block'}
        setOpen={(open) => !open && setPending(null)}
        title="Bloquear acesso"
        message={`${pending?.user.email ?? ''} sai do painel em até 1 minuto, mesmo com o app aberto. Dá para desbloquear depois.`}
        confirmLabel="Bloquear"
        confirmAction={async () => {
          if (!pending) return;
          await update({ email: pending.user.email, active: false });
          toast.success('Acesso bloqueado.');
          setPending(null);
        }}
      />

      <ConfirmModal
        open={pending?.kind === 'remove'}
        setOpen={(open) => !open && setPending(null)}
        title="Remover usuário"
        message={`Apaga o login de ${pending?.user.email ?? ''} e a linha na planilha. Para só impedir a entrada, prefira bloquear.`}
        confirmLabel="Remover"
        requireTyping="REMOVER"
        confirmAction={async () => {
          if (!pending) return;
          await remove(pending.user.email);
          toast.success('Usuário removido.');
          setPending(null);
        }}
      />
    </>
  );
}
