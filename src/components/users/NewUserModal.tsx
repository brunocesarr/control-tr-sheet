'use client';

import { useState } from 'react';
import { MdPersonAdd } from 'react-icons/md';

import TextField from '@/components/auth/TextField';
import Modal from '@/components/Modal';
import AccessDetails from '@/components/users/AccessDetails';
import PasswordField from '@/components/users/PasswordField';
import { generatePassword } from '@/helpers/password';
import { validateEmail, validateName, validatePassword } from '@/helpers/validators';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { AssignableRole, CreateUserInput } from '@/interfaces/users';

interface NewUserModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: CreateUserInput) => Promise<void>;
}

const ROLE_OPTIONS = [
  { value: 'user', label: 'Usuário', hint: 'Só o próprio perfil' },
  { value: 'operator', label: 'Operador', hint: 'Marca entregas e observações' },
  { value: 'admin', label: 'Administrador', hint: 'Tudo, inclusive usuários' },
] as const satisfies readonly { value: AssignableRole; label: string; hint: string }[];

/**
 * Creates the Firebase account and the row in "Usuários" in one go, then
 * shows the details to send. Mount it with a new `key` per opening so the
 * form and the generated password start fresh.
 */
export default function NewUserModal({ open, onClose, onCreate }: NewUserModalProps) {
  /** Phones: no autofocus, or the keyboard covers the sheet as it opens. */
  const finePointer = useMediaQuery('(pointer: fine)');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<AssignableRole>('user');
  const [password, setPassword] = useState(() => generatePassword());
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failure, setFailure] = useState('');
  const [done, setDone] = useState(false);

  // Blur alone does not count while the field is empty: the dialog's focus
  // handling can blur it before the admin types anything.
  const emailError =
    (submitted || (touched && email.trim().length > 0)) && !validateEmail(email)
      ? 'Informe um e-mail válido.'
      : '';
  const nameError = name.trim() && !validateName(name) ? 'Use de 2 a 60 letras.' : '';
  const canSubmit =
    validateEmail(email) && (!name.trim() || validateName(name)) && validatePassword(password);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setFailure('');
    if (!canSubmit) return;

    setIsSubmitting(true);
    try {
      await onCreate({ email: email.trim().toLowerCase(), name: name.trim(), role, password });
      setDone(true);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Não foi possível criar o acesso.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      dismissible={!isSubmitting}
      icon={
        <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <MdPersonAdd aria-hidden className="text-xl" />
        </span>
      }
      title={done ? 'Acesso criado' : 'Novo usuário'}
      description={
        done ? undefined : 'Cria o login e libera o acesso. Você define a senha inicial.'
      }>
      {done ? (
        <AccessDetails email={email.trim().toLowerCase()} password={password} onDone={onClose} />
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 text-left">
          <TextField
            label="E-mail"
            type="email"
            autoComplete="off"
            placeholder="pessoa@exemplo.com"
            value={email}
            onChange={setEmail}
            onBlur={() => setTouched(true)}
            error={emailError}
            disabled={isSubmitting}
            autoFocus={finePointer}
          />
          <TextField
            label="Nome (opcional)"
            autoComplete="off"
            placeholder="Como aparece no histórico"
            value={name}
            onChange={setName}
            error={nameError}
            disabled={isSubmitting}
          />

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-semibold text-slate-700">Papel</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {ROLE_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`flex cursor-pointer flex-col rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500/40 ${
                    role === option.value
                      ? 'border-emerald-500 bg-emerald-50'
                      : 'border-slate-300 hover:bg-slate-50'
                  }`}>
                  <input
                    type="radio"
                    name="role"
                    value={option.value}
                    checked={role === option.value}
                    onChange={() => setRole(option.value)}
                    disabled={isSubmitting}
                    className="sr-only"
                  />
                  <span className="text-sm font-semibold text-slate-900">{option.label}</span>
                  <span className="text-xs text-slate-500">{option.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <PasswordField
            label="Senha inicial"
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
              type="submit"
              disabled={isSubmitting || !canSubmit}
              className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
              {isSubmitting ? 'Criando…' : 'Criar acesso'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
