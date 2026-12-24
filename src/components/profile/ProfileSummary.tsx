'use client';

import * as m from 'motion/react-m';
import { useContext } from 'react';
import { MdCheck, MdContentCopy, MdLogout, MdTimer, MdVerifiedUser } from 'react-icons/md';

import Avatar from '@/components/ui/Avatar';
import { AuthContext, type AppUser } from '@/contexts/useAuthContext';
import { fadeInUp, springSnappy } from '@/configs/motion';
import { SESSION_ROLE_LABELS, type SessionRole } from '@/helpers/roles';
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard';

interface ProfileSummaryProps {
  user: AppUser;
  /** Fallback only: the role comes from AuthContext. */
  isAdmin: boolean;
  onLogout: () => void;
}

const ROLE_BADGE: Record<SessionRole, string> = {
  admin: 'bg-emerald-100 text-emerald-700',
  operator: 'bg-teal-100 text-teal-700',
  user: 'bg-slate-100 text-slate-700',
};

const PANEL_ACCESS: Record<SessionRole, string> = {
  admin: 'Liberado',
  operator: 'Marcar entregas',
  user: 'Sem acesso',
};

/** "This is you": identity, role, how the session behaves, and sign-out. */
export default function ProfileSummary({ user, isAdmin, onLogout }: ProfileSummaryProps) {
  const { copy, copiedKey } = useCopyToClipboard();
  const { role: contextRole } = useContext(AuthContext);
  const role: SessionRole = contextRole ?? (isAdmin ? 'admin' : 'user');

  return (
    <m.section
      aria-labelledby="profile-name"
      variants={fadeInUp}
      initial="hidden"
      animate="visible"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-card lg:sticky lg:top-24">
      {/* Decorative banner, dark in both themes. */}
      <div className="theme-static relative h-20 bg-gradient-to-br from-rail-900 via-slate-800 to-emerald-800">
        <span
          aria-hidden
          className="absolute inset-0 [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:16px_16px] opacity-15"
        />
      </div>

      <div className="flex flex-col items-center px-5 pb-5 text-center">
        <m.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...springSnappy, delay: 0.05 }}
          className="relative z-10 -mt-10">
          <Avatar name={user.name} email={user.email} size="xl" className="ring-4 ring-surface" />
        </m.div>

        <h1
          id="profile-name"
          className="mt-3 max-w-full truncate text-lg font-semibold text-slate-900">
          {user.name || 'Usuário sem nome'}
        </h1>

        <div className="mt-0.5 flex max-w-full items-center gap-1">
          <p id="profile-email" className="truncate text-sm text-slate-600">
            {user.email}
          </p>
          <button
            type="button"
            onClick={() => void copy(user.email, 'profile-email')}
            aria-label="Copiar e-mail"
            title="Copiar e-mail"
            className="shrink-0 rounded-md p-1 text-slate-400 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-700">
            {copiedKey === 'profile-email' ? (
              <MdCheck aria-hidden className="text-emerald-600" />
            ) : (
              <MdContentCopy aria-hidden />
            )}
          </button>
        </div>

        <span
          className={`mt-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${ROLE_BADGE[role]}`}>
          <MdVerifiedUser aria-hidden />
          {SESSION_ROLE_LABELS[role]}
        </span>
      </div>

      <dl className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
        <div className="flex items-center justify-between gap-3 px-5 py-3">
          <dt className="text-slate-500">Painel e registros</dt>
          <dd className="font-medium text-slate-900">{PANEL_ACCESS[role]}</dd>
        </div>
        <div className="flex items-start gap-3 px-5 py-3">
          <MdTimer aria-hidden className="mt-0.5 shrink-0 text-base text-slate-400" />
          <div className="min-w-0">
            <dt className="text-slate-500">Sessão</dt>
            <dd className="text-xs text-slate-600">
              Encerra sozinha após 30 minutos sem uso, em todas as abas.
            </dd>
          </div>
        </div>
      </dl>

      <div className="border-t border-slate-100 p-4">
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 focus-ring transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700">
          <MdLogout aria-hidden /> Sair da conta
        </button>
      </div>
    </m.section>
  );
}
