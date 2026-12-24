'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as m from 'motion/react-m';
import { useContext, useDeferredValue, useMemo, useState } from 'react';
import type { IconType } from 'react-icons';
import {
  MdAdminPanelSettings,
  MdBlock,
  MdCheckCircle,
  MdClose,
  MdDeleteOutline,
  MdErrorOutline,
  MdGroup,
  MdInfoOutline,
  MdKey,
  MdKeyOff,
  MdLockOpen,
  MdPersonAdd,
  MdRefresh,
  MdRemoveCircleOutline,
  MdSearch,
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
import { fadeUp, springPanel } from '@/helpers/motion';
import { formatRelativeTime } from '@/helpers/relative-time';
import { useNow } from '@/hooks/useNow';
import type {
  AssignableRole,
  CreateUserInput,
  ManagedUser,
  UpdateUserInput,
} from '@/interfaces/users';
import { createUser, fetchUsers, removeUser, updateUser } from '@/repositories/users.client';

const USERS_QUERY_KEY = ['users'] as const;

const ROLE_BADGE = {
  owner: { label: 'Dono', className: 'bg-violet-100 text-violet-700' },
  admin: { label: 'Administrador', className: 'bg-emerald-100 text-emerald-700' },
  operator: { label: 'Operador', className: 'bg-teal-100 text-teal-700' },
  user: { label: 'Usuário', className: 'bg-slate-100 text-slate-700' },
} as const;

/** The role changes the menu offers: every role but the current one. */
const ROLE_CHANGES: {
  role: AssignableRole;
  label: string;
  description: string;
  done: string;
}[] = [
  {
    role: 'admin',
    label: 'Tornar administrador',
    description: 'Vê tudo e gerencia usuários',
    done: 'Agora é administrador.',
  },
  {
    role: 'operator',
    label: 'Tornar operador',
    description: 'Marca entregas e edita observações',
    done: 'Agora é operador.',
  },
  {
    role: 'user',
    label: 'Tornar usuário',
    description: 'Perde o acesso ao painel',
    done: 'Agora é usuário.',
  },
];

type Access = 'active' | 'blocked' | 'none';

/** Where someone stands, as one word with an icon (never colour alone). */
const ACCESS: Record<Access, { label: string; icon: IconType; className: string }> = {
  active: { label: 'Ativo', icon: MdCheckCircle, className: 'text-emerald-700' },
  blocked: { label: 'Bloqueado', icon: MdBlock, className: 'text-red-700' },
  none: { label: 'Sem acesso', icon: MdRemoveCircleOutline, className: 'text-amber-800' },
};

function accessOf(user: ManagedUser): Access {
  if (user.role === 'owner') return 'active';
  if (!user.inSheet) return 'none';
  return user.active ? 'active' : 'blocked';
}

type Filter = 'all' | 'active' | 'inactive';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'active', label: 'Com acesso' },
  { key: 'inactive', label: 'Sem acesso' },
];

const normalise = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${className}`}>
      {children}
    </span>
  );
}

interface Stat {
  label: string;
  value: number;
  icon: IconType;
  iconClass: string;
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
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<Filter>('all');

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
  const users = useMemo(() => data?.users ?? [], [data]);

  const stats: Stat[] = [
    {
      label: 'Com acesso',
      value: users.filter((user) => accessOf(user) === 'active').length,
      icon: MdVerifiedUser,
      iconClass: 'bg-emerald-100 text-emerald-700',
    },
    {
      label: 'Administradores',
      value: users.filter(
        (user) => (user.role === 'owner' || user.role === 'admin') && accessOf(user) === 'active'
      ).length,
      icon: MdAdminPanelSettings,
      iconClass: 'bg-violet-100 text-violet-700',
    },
    {
      label: 'Sem acesso',
      value: users.filter((user) => accessOf(user) !== 'active').length,
      icon: MdBlock,
      iconClass: 'bg-red-100 text-red-700',
    },
    {
      label: 'Sem login',
      value: adminConfigured ? users.filter((user) => !user.hasAccount).length : 0,
      icon: MdKeyOff,
      iconClass: 'bg-amber-100 text-amber-800',
    },
  ];

  const visible = useMemo(() => {
    const needle = normalise(deferredQuery.trim());
    return users.filter((user) => {
      const access = accessOf(user);
      if (filter === 'active' && access !== 'active') return false;
      if (filter === 'inactive' && access === 'active') return false;
      return !needle || normalise(`${user.name} ${user.email}`).includes(needle);
    });
  }, [users, deferredQuery, filter]);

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
    for (const change of ROLE_CHANGES) {
      if (change.role === user.role) continue;
      items.push({
        key: `role-${change.role}`,
        label: change.label,
        description: change.description,
        icon: MdVerifiedUser,
        onSelect: () => void run(update({ email: user.email, role: change.role }), change.done),
      });
    }
    items.push({
      key: 'password',
      label: user.hasAccount ? 'Definir nova senha' : 'Criar login',
      icon: MdKey,
      disabled: !adminConfigured,
      onSelect: () => setPasswordFor(user),
    });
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

  const lastAccess = (user: ManagedUser) => {
    const lastLogin = user.lastLoginAt ? Date.parse(user.lastLoginAt) : 0;
    if (lastLogin > 0 && now > 0) return formatRelativeTime(lastLogin, now);
    return user.hasAccount ? 'Ainda não entrou' : 'Sem login criado';
  };

  return (
    <>
      {/* ── Summary ──────────────────────────────────────────────────────── */}
      <m.dl
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-surface p-3.5 shadow-card sm:p-4">
              <span
                aria-hidden
                className={`grid size-10 shrink-0 place-items-center rounded-xl text-xl ${stat.iconClass}`}>
                <Icon />
              </span>
              <div className="min-w-0">
                <dt className="truncate text-xs font-medium text-slate-600">{stat.label}</dt>
                <dd className="text-2xl leading-tight font-semibold text-slate-900">
                  {isLoading ? '–' : stat.value}
                </dd>
              </div>
            </div>
          );
        })}
      </m.dl>

      {!adminConfigured && (
        <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <MdWarningAmber aria-hidden className="mt-0.5 shrink-0 text-lg" />
          <p>
            A criação de logins e a troca de senhas não estão configuradas neste ambiente
            (FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY). Papel e bloqueio continuam funcionando.
          </p>
        </div>
      )}

      {/* ── List ─────────────────────────────────────────────────────────── */}
      {/* No overflow-hidden: it would clip the action menu of the last rows. */}
      <section
        aria-labelledby="users-list-title"
        className="rounded-2xl border border-slate-200 bg-surface shadow-card">
        <header className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <h2 id="users-list-title" className="text-sm font-semibold text-slate-900">
                Pessoas
              </h2>
              <p className="text-xs text-slate-500">Quem pode entrar no painel e com qual papel</p>
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              aria-label="Atualizar lista"
              title="Atualizar lista"
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-surface text-slate-600 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-60">
              <MdRefresh aria-hidden className={`text-lg ${isFetching ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                setNewUserKey((key) => key + 1);
                setNewUserOpen(true);
              }}
              disabled={!adminConfigured}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
              <MdPersonAdd aria-hidden className="text-lg" /> Novo usuário
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <MdSearch
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-lg text-slate-400"
              />
              <label htmlFor="users-search" className="sr-only">
                Buscar por nome ou e-mail
              </label>
              <input
                id="users-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por nome ou e-mail"
                autoComplete="off"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-9 text-sm text-slate-900 transition-colors outline-none placeholder:text-slate-400 hover:border-slate-300 focus:border-emerald-500 focus:bg-surface focus:ring-2 focus:ring-emerald-500/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Limpar busca"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                  <MdClose aria-hidden />
                </button>
              )}
            </div>
            <div
              role="radiogroup"
              aria-label="Filtrar por acesso"
              className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              {FILTERS.map((item) => {
                const checked = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => setFilter(item.key)}
                    className={`relative flex-1 rounded-[0.6rem] px-3 py-1.5 text-xs font-medium whitespace-nowrap focus-ring transition-colors sm:flex-none ${
                      checked ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
                    }`}>
                    {checked && (
                      <m.span
                        layoutId="users-filter"
                        transition={springPanel}
                        className="absolute inset-0 rounded-[0.6rem] bg-surface shadow-sm ring-1 ring-slate-200"
                      />
                    )}
                    <span className="relative">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {error ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-red-700">
            <MdErrorOutline aria-hidden className="text-2xl" />
            {(error as Error).message || 'Não foi possível carregar os usuários.'}
          </div>
        ) : isLoading ? (
          <div className="flex flex-col gap-3 p-4" aria-hidden>
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-14 rounded-lg" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
              <MdGroup aria-hidden className="text-2xl" />
            </span>
            <p className="text-sm font-semibold text-slate-900">Ninguém cadastrado ainda</p>
            <p className="max-w-sm text-xs text-slate-500">
              Use “Novo usuário” para criar o login e liberar o acesso de alguém.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-slate-500">
            Ninguém encontrado com esse filtro.
          </p>
        ) : (
          <>
            {/* Column titles, from md (rows are cards on phones). */}
            <div
              aria-hidden
              className="hidden grid-cols-[minmax(0,1fr)_8.5rem_7.5rem_9rem_2.75rem] gap-4 border-b border-slate-100 px-5 py-2.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase md:grid">
              <span>Usuário</span>
              <span>Papel</span>
              <span>Acesso</span>
              <span>Último acesso</span>
              <span />
            </div>
            <ul className="divide-y divide-slate-100">
              {visible.map((user) => {
                const isMe = user.email === me;
                const role = ROLE_BADGE[user.role];
                const access = ACCESS[accessOf(user)];
                const AccessIcon = access.icon;
                const manageable = user.role !== 'owner' && !isMe;
                return (
                  <li
                    key={user.email}
                    className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:px-5 md:grid-cols-[minmax(0,1fr)_8.5rem_7.5rem_9rem_2.75rem] md:gap-x-4">
                    {/* Identity */}
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={user.name} email={user.email} size="md" />
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {user.name || user.email}
                          </span>
                          {isMe && <Badge className="bg-sky-100 text-sky-700">Você</Badge>}
                        </p>
                        {user.name && (
                          <p className="truncate text-xs text-slate-500">{user.email}</p>
                        )}
                      </div>
                    </div>

                    {/* Actions: right column on every size. */}
                    <div className="row-span-2 flex justify-end md:order-last md:row-span-1">
                      {manageable && (
                        <ActionMenu items={menuFor(user)} label={`Ações para ${user.email}`} />
                      )}
                    </div>

                    {/* Role, access, last access: one wrapped line on phones,
                        three columns from md. */}
                    <div className="col-start-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-[3.25rem] md:contents md:pl-0">
                      <span>
                        <Badge className={role.className}>{role.label}</Badge>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium ${access.className}`}>
                        <AccessIcon aria-hidden className="text-sm" />
                        {access.label}
                      </span>
                      <span className="text-xs text-slate-500">
                        {user.lastLoginAt && <span className="md:hidden">Último acesso: </span>}
                        {lastAccess(user)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {/* ── How it works ─────────────────────────────────────────────────── */}
      <aside className="flex gap-3 rounded-2xl border border-slate-200 bg-slate-100/60 p-4 text-xs leading-relaxed text-slate-600">
        <MdInfoOutline aria-hidden className="mt-0.5 shrink-0 text-base text-slate-500" />
        <p>
          O acesso fica na aba <strong className="text-slate-800">Usuários</strong> da planilha e as
          mudanças valem em até 1 minuto, inclusive para quem já está com o app aberto.{' '}
          <strong className="text-slate-800">Operadores</strong> marcam entregas e editam
          observações; incluir, corrigir, excluir e importar registros fica com os administradores.
          O dono do sistema não tem ações porque é definido nas configurações do servidor, e ninguém
          consegue bloquear, remover ou rebaixar a própria conta.
        </p>
      </aside>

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
