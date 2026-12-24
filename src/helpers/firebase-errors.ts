/**
 * Maps Firebase Auth error codes to messages the accounting team can act on.
 * Raw SDK text is English and leaks internals ("Firebase: Error
 * (auth/invalid-credential).").
 */

/**
 * An error whose message is already written for the user (e.g. the server's
 * "Seu acesso não está liberado"), passed through untouched.
 */
export class FriendlyAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FriendlyAuthError';
  }
}

const WRONG_CREDENTIALS = 'E-mail ou senha incorretos.';

const BY_CODE: Record<string, string> = {
  'auth/invalid-credential': WRONG_CREDENTIALS,
  'auth/invalid-login-credentials': WRONG_CREDENTIALS,
  'auth/wrong-password': WRONG_CREDENTIALS,
  'auth/user-not-found': WRONG_CREDENTIALS,
  'auth/invalid-email': 'Informe um e-mail válido.',
  'auth/user-disabled': 'Esta conta está desativada. Fale com o administrador.',
  'auth/too-many-requests':
    'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.',
  'auth/network-request-failed': 'Sem conexão com o servidor. Verifique sua internet.',
  'auth/weak-password': 'A nova senha é fraca demais. Use pelo menos 8 caracteres.',
  'auth/password-does-not-meet-requirements': 'A nova senha não atende aos requisitos.',
  'auth/requires-recent-login': 'Por segurança, saia e entre novamente antes desta alteração.',
  'auth/user-token-expired': 'Sua sessão expirou. Faça login novamente.',
  'auth/user-mismatch': 'A senha atual informada está incorreta.',
  // Setup problems: the person can do nothing about these but report them.
  'auth/operation-not-allowed':
    'O login por e-mail e senha não está ativado. Avise o administrador do sistema.',
  'auth/configuration-not-found': 'O login não está configurado. Avise o administrador do sistema.',
  'auth/invalid-api-key': 'O login não está configurado. Avise o administrador do sistema.',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    'O login não está configurado. Avise o administrador do sistema.',
  'auth/unauthorized-domain':
    'Este endereço não está autorizado no login. Avise o administrador do sistema.',
};

export function translateAuthError(
  error: unknown,
  fallback = 'Não foi possível concluir a ação.'
): string {
  if (error instanceof FriendlyAuthError) return error.message;
  if (!error || typeof error !== 'object') return fallback;

  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string') {
    const byCode = BY_CODE[code];
    if (byCode) return byCode;
  }

  // Network failure surfaces as a plain TypeError from fetch.
  if (error instanceof TypeError) {
    return 'Sem conexão com o servidor. Verifique sua internet.';
  }

  return fallback;
}

/** Re-throws with a translated message so every caller gets friendly text. */
export function rethrowTranslated(error: unknown, fallback?: string): never {
  throw new FriendlyAuthError(translateAuthError(error, fallback));
}
