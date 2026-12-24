'use client';

import { MdCheck, MdCheckCircle, MdContentCopy } from 'react-icons/md';

import { useCopyToClipboard } from '@/hooks/useCopyToClipboard';

interface AccessDetailsProps {
  email: string;
  password: string;
  onDone: () => void;
}

/**
 * Shown once a password is set: the text to send to the person. The password
 * exists only in this dialog; after "Concluir" nobody can read it again, only
 * set a new one.
 */
export default function AccessDetails({ email, password, onDone }: AccessDetailsProps) {
  const { copy, copiedKey } = useCopyToClipboard(2500);
  const loginUrl = typeof window === 'undefined' ? '/login' : `${window.location.origin}/login`;
  const message = `Acesso ao Controle de ITR\nEndereço: ${loginUrl}\nE-mail: ${email}\nSenha: ${password}\n\nTroque a senha em Perfil → Segurança depois de entrar.`;

  return (
    <div className="flex flex-col gap-4 text-left">
      <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
        <MdCheckCircle aria-hidden className="text-lg" /> Pronto. Envie estes dados para a pessoa:
      </p>
      <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-800">
        {message}
      </pre>
      <p className="text-xs text-slate-500">
        A senha não fica salva em lugar nenhum que você possa consultar depois. Se ela se perder,
        defina uma nova.
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => void copy(message, 'access')}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 focus-ring transition-colors hover:bg-slate-50">
          {copiedKey === 'access' ? (
            <>
              <MdCheck aria-hidden className="text-emerald-600" /> Copiado
            </>
          ) : (
            <>
              <MdContentCopy aria-hidden /> Copiar dados
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="flex-1 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-50 focus-ring transition-colors hover:bg-slate-800">
          Concluir
        </button>
      </div>
    </div>
  );
}
