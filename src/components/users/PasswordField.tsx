'use client';

import { useId } from 'react';
import { MdCheck, MdContentCopy, MdRefresh } from 'react-icons/md';

import { generatePassword } from '@/helpers/password';
import { validatePassword } from '@/helpers/validators';
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard';

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * The password the admin will hand over. Shown in clear text on purpose (the
 * admin has to read or copy it), pre-filled with a generated one, with
 * buttons to generate another and to copy it.
 */
export default function PasswordField({ label, value, onChange, disabled }: PasswordFieldProps) {
  const id = useId();
  const { copy, copiedKey } = useCopyToClipboard();
  const invalid = value.length > 0 && !validatePassword(value);

  return (
    <div className="flex flex-col gap-1.5 text-left">
      <label htmlFor={id} className="text-xs font-semibold text-slate-700">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={`${id}-hint`}
          className={`min-w-0 flex-1 rounded-xl border bg-surface px-3.5 py-2.5 font-mono text-sm text-slate-900 transition-colors outline-none ${
            invalid
              ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20'
              : 'border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
          }`}
        />
        <button
          type="button"
          onClick={() => onChange(generatePassword())}
          disabled={disabled}
          aria-label="Gerar outra senha"
          title="Gerar outra senha"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-300 text-slate-600 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-50">
          <MdRefresh aria-hidden className="text-lg" />
        </button>
        <button
          type="button"
          onClick={() => void copy(value, 'password')}
          disabled={disabled || !value}
          aria-label="Copiar senha"
          title="Copiar senha"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-300 text-slate-600 focus-ring transition-colors hover:bg-slate-50 disabled:opacity-50">
          {copiedKey === 'password' ? (
            <MdCheck aria-hidden className="text-lg text-emerald-600" />
          ) : (
            <MdContentCopy aria-hidden className="text-lg" />
          )}
        </button>
      </div>
      <p id={`${id}-hint`} className={`text-xs ${invalid ? 'text-red-600' : 'text-slate-500'}`}>
        8 a 16 caracteres, com maiúscula, minúscula, número e um destes: @ . # $ ! % * ? &
      </p>
    </div>
  );
}
