import { describe, expect, it } from 'vitest';

import { FriendlyAuthError, translateAuthError } from '@/helpers/firebase-errors';

describe('translateAuthError', () => {
  it('maps wrong credentials to one message, whatever the code', () => {
    for (const code of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found']) {
      expect(translateAuthError({ code })).toBe('E-mail ou senha incorretos.');
    }
  });

  it('passes messages already written for the user through', () => {
    expect(translateAuthError(new FriendlyAuthError('Seu acesso não está liberado.'))).toBe(
      'Seu acesso não está liberado.'
    );
  });

  it('reports network failures', () => {
    expect(translateAuthError(new TypeError('Failed to fetch'))).toMatch(/Sem conexão/);
  });

  it('falls back for anything unknown, never leaking SDK text', () => {
    expect(translateAuthError(new Error('Firebase: Error (auth/xyz).'), 'Falhou.')).toBe('Falhou.');
    expect(translateAuthError(null, 'Falhou.')).toBe('Falhou.');
  });
});
