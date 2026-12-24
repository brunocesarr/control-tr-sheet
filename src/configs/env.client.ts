import { parseSheetDate } from '@/helpers/delivery-pace';

/**
 * Public environment access, safe for the browser bundle.
 * Next.js inlines NEXT_PUBLIC_* at build time, so these must be
 * referenced statically (no dynamic process.env[key] lookups).
 *
 * Everything here is PUBLIC by definition. Never add a value whose
 * confidentiality matters (NEXT_PUBLIC_STORAGE_OBFUSCATION_KEY was removed
 * for that reason; see localStorage.service.ts).
 */

function requiredPublic(value: string | undefined, name: string): string {
  if (!value || value.trim().length === 0) {
    throw new Error(`[env] Missing required public environment variable: ${name}`);
  }
  return value.trim();
}

export const clientEnv = {
  /**
   * Firebase web app config (Console → Project settings → Your apps). Public by
   * design: these identify the project, they do not grant access. Who may
   * enter is decided server-side by the "Usuários" tab (see user-access.ts).
   */
  get firebaseApiKey(): string {
    return requiredPublic(process.env.NEXT_PUBLIC_FIREBASE_API_KEY, 'NEXT_PUBLIC_FIREBASE_API_KEY');
  },

  get firebaseAuthDomain(): string {
    return requiredPublic(
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN'
    );
  },

  get firebaseProjectId(): string {
    return requiredPublic(
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      'NEXT_PUBLIC_FIREBASE_PROJECT_ID'
    );
  },

  baseUrl: process.env.NEXT_PUBLIC_URL_AMBIENTE_SERVER?.trim() || '',

  environmentSuffix: process.env.NEXT_PUBLIC_AMBIENTE_TR_MANAGER_WEB_APP?.trim() || '',

  /**
   * Season deadline as ISO 'YYYY-MM-DD' (accepts dd/mm/yyyy too); null when
   * unset or unreadable, which hides the countdown.
   */
  seasonDeadline: parseSheetDate(process.env.NEXT_PUBLIC_SEASON_DEADLINE),
} as const;
