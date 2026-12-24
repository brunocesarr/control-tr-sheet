'use client';

import { useState } from 'react';
import { MdKey } from 'react-icons/md';

import Modal from '@/components/Modal';
import AccessDetails from '@/components/users/AccessDetails';
import PasswordField from '@/components/users/PasswordField';
import { generatePassword } from '@/helpers/password';
import { validatePassword } from '@/helpers/validators';
import type { ManagedUser } from '@/interfaces/users';

interface SetPasswordModalProps {
  user: ManagedUser | null;
  onClose: () => void;
  onConfirm: (email: string, password: string) => Promise<void>;
}

/**
 * Replaces "esqueci minha senha": the admin sets a new one and sends it.
 * For someone without a login yet (a row typed into the tab), this creates it.
 * Mount with a new `key` per user so the generated password starts fresh.
 */
export default function SetPasswordModal({ user, onClose, onConfirm }: SetPasswordModalProps) {
  const [password, setPassword] = useState(() => generatePassword());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failure, setFailure] = useState('');
  const [done, setDone] = useState(false);

  const creating = user !== null && !user.hasAccount;

  const handleConfirm = async () => {
    if (!user || !validatePassword(password)) return;
    setIsSubmitting(true);
    setFailure('');
    try {
      await onConfirm(user.email, password);
      setDone(true);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Não foi possível definir a senha.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={user !== null}
      onClose={onClose}
      size="md"
      dismissible={!isSubmitting}
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-600">
          <MdKey aria-hidden className="text-xl" />
        </span>
      }
      title={done ? 'Senha definida' : creating ? 'Criar login' : 'Definir nova senha'}
      description={
        done
          ? undefined
          : creating
            ? `${user?.email} ainda não tem login. Defina a senha inicial.`
            : `A senha atual de ${user?.email ?? ''} deixa de funcionar.`
      }>
      {done && user ? (
        <AccessDetails email={user.email} password={password} onDone={onClose} />
      ) : (
        <div className="flex flex-col gap-4 text-left">
          <PasswordField
            label={creating ? 'Senha inicial' : 'Nova senha'}
            value={password}
            onChange={setPassword}
            disabled={isSubmitting}
          />
          {failure && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {failure}
            </p>
          )}
          <div className="modal-actions flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-50">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={isSubmitting || !validatePassword(password)}
              className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
              {isSubmitting ? 'Salvando…' : creating ? 'Criar login' : 'Definir senha'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
