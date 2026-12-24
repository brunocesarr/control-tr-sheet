'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useContext, useId, useMemo, useState, type FormEvent } from 'react';
import {
  MdErrorOutline,
  MdLockOutline,
  MdPalette,
  MdPersonOutline,
  MdVisibility,
  MdVisibilityOff,
} from 'react-icons/md';
import { toast } from 'react-toastify';

import Container from '@/components/Container';
import { AlertModal, ConfirmModal } from '@/components/CustomModals';
import Loader from '@/components/Loader';
import Navbar from '@/components/Navbar';
import AppearanceSettings from '@/components/profile/AppearanceSettings';
import PasswordStrength from '@/components/profile/PasswordStrength';
import ProfileSummary from '@/components/profile/ProfileSummary';
import SettingsCard from '@/components/profile/SettingsCard';
import { listContainer } from '@/configs/motion';
import { AuthContext } from '@/contexts/useAuthContext';
import { describePasswordRules, validateName, validatePassword } from '@/helpers/validators';

/** Narrows unknown catch values into a user-facing string. */
function resolveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

// Split into base / idle / error so the invalid branch swaps only the colour
// half and can never drop a layout class by accident.
const FIELD_BASE =
  'w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400';
const FIELD_IDLE =
  'border-slate-300 hover:border-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20';
const FIELD_ERROR =
  'border-red-400 hover:border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500/20';
const fieldClass = (isValid: boolean) => `${FIELD_BASE} ${isValid ? FIELD_IDLE : FIELD_ERROR}`;

const LABEL = 'mb-1.5 block text-xs font-semibold text-slate-700';

/**
 * Explicit disabled colours instead of `disabled:opacity-50`. A 50%-opacity
 * emerald still reads as a live primary button; slate-200/slate-400 reads inert.
 */
const PRIMARY =
  'inline-flex shrink-0 items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white focus-ring transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:hover:bg-slate-200';

const SECONDARY =
  'inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-900';

/** Inline, announced error under a form (replaces the old alert modal). */
function FormError({ message }: { message: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <m.p
          role="alert"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="flex items-start gap-2 overflow-hidden rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <MdErrorOutline aria-hidden className="mt-0.5 shrink-0" />
          {message}
        </m.p>
      )}
    </AnimatePresence>
  );
}

interface SecretInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  invalid?: boolean;
  describedBy?: string;
}

function SecretInput({
  id,
  label,
  value,
  onChange,
  autoComplete,
  invalid = false,
  describedBy,
}: SecretInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={`${fieldClass(!invalid)} pr-11`}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900">
          {visible ? <MdVisibilityOff aria-hidden /> : <MdVisibility aria-hidden />}
        </button>
      </div>
    </div>
  );
}

/**
 * The signed-in person's own settings: name, password and theme, next to a
 * summary card (identity, role, session, sign-out). One page, no tabs: there
 * are only three short sections, and tabs hid the password form.
 */
export default function ProfilePage() {
  const { isLoading, loggedInUser, isAdmin, logout, updateName, updatePassword } =
    useContext(AuthContext);
  const nameId = useId();

  // Name: the draft starts as the current name (null = untouched).
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordFormKey, setPasswordFormKey] = useState(0);

  const [pendingAction, setPendingAction] = useState<'name' | 'password' | null>(null);
  const [openLogoutModal, setOpenLogoutModal] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  const passwordRules = useMemo(() => describePasswordRules(newPassword), [newPassword]);

  if (isLoading) return <Loader label="Carregando perfil…" />;
  if (!loggedInUser) return <Loader label="Redirecionando…" />;

  const currentName = loggedInUser.name ?? '';
  const name = nameDraft ?? currentName;
  const isNameValid = name.trim().length === 0 || validateName(name);
  const nameChanged = name.trim() !== currentName;

  const isNewPasswordValid = newPassword.length === 0 || validatePassword(newPassword);
  const confirmMismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const canSavePassword =
    pendingAction === null &&
    oldPassword.length > 0 &&
    validatePassword(newPassword) &&
    confirmPassword === newPassword;

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleName = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!validateName(trimmed)) return setNameError('Use de 2 a 60 letras.');
    if (trimmed === currentName) return setNameError('O novo nome é igual ao atual.');

    setNameError(null);
    setPendingAction('name');
    try {
      await updateName(trimmed);
      toast.success('Nome atualizado.');
      setNameDraft(null);
    } catch (error) {
      setNameError(resolveErrorMessage(error, 'Não foi possível alterar o nome.'));
    } finally {
      setPendingAction(null);
    }
  };

  const resetPasswordForm = () => {
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError(null);
    // Remounts the fields so their show/hide toggles go back to hidden.
    setPasswordFormKey((key) => key + 1);
  };

  const handlePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!oldPassword) return setPasswordError('Informe sua senha atual.');
    if (!validatePassword(newPassword)) {
      return setPasswordError('A nova senha não atende aos requisitos.');
    }
    if (newPassword !== confirmPassword) return setPasswordError('As senhas novas não conferem.');
    if (newPassword === oldPassword) {
      return setPasswordError('A nova senha deve ser diferente da atual.');
    }

    setPasswordError(null);
    setPendingAction('password');
    try {
      await updatePassword(newPassword, oldPassword);
      toast.success('Senha alterada.');
      resetPasswordForm();
    } catch (error) {
      setPasswordError(resolveErrorMessage(error, 'Não foi possível alterar a senha.'));
    } finally {
      setPendingAction(null);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      setOpenLogoutModal(false);
    } catch (error) {
      setOpenLogoutModal(false);
      setLogoutError(resolveErrorMessage(error, 'Não foi possível sair da conta.'));
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <main className="flex min-h-full flex-col bg-slate-50">
      <Navbar eyebrow="Conta">Meu perfil</Navbar>

      <Container className="grid items-start gap-5 py-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <ProfileSummary
          user={loggedInUser}
          isAdmin={isAdmin}
          onLogout={() => setOpenLogoutModal(true)}
        />

        <m.div
          variants={listContainer}
          initial="hidden"
          animate="visible"
          className="flex min-w-0 flex-col gap-5">
          {/* ── Dados pessoais ───────────────────────────────────────────── */}
          <form onSubmit={handleName} noValidate>
            <SettingsCard
              id="profile-personal"
              title="Dados pessoais"
              description="O nome aparece no menu lateral e no histórico de alterações."
              icon={MdPersonOutline}
              footer={
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {nameChanged && (
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(null);
                        setNameError(null);
                      }}
                      className={SECONDARY}>
                      Desfazer
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={
                      pendingAction !== null || !name.trim() || !isNameValid || !nameChanged
                    }
                    className={PRIMARY}>
                    {pendingAction === 'name' ? 'Salvando…' : 'Salvar nome'}
                  </button>
                </div>
              }>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor={nameId} className={LABEL}>
                    Nome
                  </label>
                  <input
                    id={nameId}
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setNameDraft(event.target.value)}
                    aria-invalid={!isNameValid}
                    aria-describedby={`${nameId}-hint`}
                    className={fieldClass(isNameValid)}
                  />
                  <p
                    id={`${nameId}-hint`}
                    className={`mt-1.5 text-xs ${isNameValid ? 'text-slate-500' : 'font-medium text-red-600'}`}>
                    {isNameValid
                      ? '2 a 60 letras. Acentos, apóstrofos e hífens são permitidos.'
                      : 'Use de 2 a 60 letras. Acentos, apóstrofos e hífens são permitidos.'}
                  </p>
                </div>

                <div>
                  <span className={LABEL} id="profile-email-label">
                    E-mail
                  </span>
                  <p
                    aria-labelledby="profile-email-label"
                    className="flex items-center gap-2 truncate rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
                    <MdLockOutline aria-hidden className="shrink-0 text-base text-slate-400" />
                    <span className="truncate">{loggedInUser.email}</span>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500">
                    É com ele que você entra. Para trocar, fale com o administrador.
                  </p>
                </div>
              </div>
              <div className="mt-4 empty:hidden">
                <FormError message={nameError} />
              </div>
            </SettingsCard>
          </form>

          {/* ── Senha ────────────────────────────────────────────────────── */}
          <form onSubmit={handlePassword} noValidate>
            <SettingsCard
              id="profile-password"
              title="Senha"
              description="Use uma senha forte, que você não usa em outros serviços. Esqueceu a atual? Fale com o administrador."
              icon={MdLockOutline}
              footer={
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {(oldPassword || newPassword || confirmPassword) && (
                    <button type="button" onClick={resetPasswordForm} className={SECONDARY}>
                      Limpar
                    </button>
                  )}
                  <button type="submit" disabled={!canSavePassword} className={PRIMARY}>
                    {pendingAction === 'password' ? 'Salvando…' : 'Alterar senha'}
                  </button>
                </div>
              }>
              <div key={passwordFormKey} className="flex flex-col gap-4">
                <div className="sm:max-w-[calc(50%-0.5rem)]">
                  <SecretInput
                    id="old-password"
                    label="Senha atual"
                    value={oldPassword}
                    onChange={setOldPassword}
                    autoComplete="current-password"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <SecretInput
                    id="new-password"
                    label="Nova senha"
                    value={newPassword}
                    onChange={setNewPassword}
                    autoComplete="new-password"
                    invalid={!isNewPasswordValid}
                  />
                  <div>
                    <SecretInput
                      id="confirm-password"
                      label="Confirmar nova senha"
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      autoComplete="new-password"
                      invalid={confirmMismatch}
                      describedBy="confirm-password-hint"
                    />
                    <p
                      id="confirm-password-hint"
                      aria-live="polite"
                      className="mt-1.5 min-h-4 text-xs font-medium text-red-600">
                      {confirmMismatch ? 'As senhas não conferem.' : ''}
                    </p>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {newPassword.length > 0 && (
                    <m.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden">
                      <PasswordStrength rules={passwordRules} />
                    </m.div>
                  )}
                </AnimatePresence>

                <FormError message={passwordError} />
              </div>
            </SettingsCard>
          </form>

          {/* ── Aparência ────────────────────────────────────────────────── */}
          <SettingsCard
            id="profile-appearance"
            title="Aparência"
            description="Vale para este navegador. O botão no topo da página alterna entre claro e escuro."
            icon={MdPalette}>
            <AppearanceSettings />
          </SettingsCard>
        </m.div>
      </Container>

      <ConfirmModal
        open={openLogoutModal}
        setOpen={setOpenLogoutModal}
        variant="warning"
        title="Sair da conta"
        message="Deseja encerrar sua sessão?"
        confirmLabel="Sair"
        destructive={false}
        confirmAction={handleLogout}
      />

      <AlertModal
        open={logoutError.length > 0}
        setOpen={(open) => !open && setLogoutError('')}
        errorMessage={logoutError}
      />
    </main>
  );
}
