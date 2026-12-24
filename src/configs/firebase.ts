import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';

import { clientEnv } from '@/configs/env.client';

/**
 * Browser-side Firebase Auth. Imported lazily (await import(...)) by
 * AuthProvider, so the SDK is only downloaded when someone signs in, renews a
 * session or changes their profile, never on an ordinary page load.
 *
 * Only Auth is initialised. Analytics is deliberately left out: the app sends
 * no personal data to third parties (see helpers/error-report.ts).
 */
function firebaseApp(): FirebaseApp {
  if (getApps().length > 0) return getApp();
  return initializeApp({
    apiKey: clientEnv.firebaseApiKey,
    authDomain: clientEnv.firebaseAuthDomain,
    projectId: clientEnv.firebaseProjectId,
  });
}

/** getAuth persists the signed-in user in IndexedDB, across reloads and restarts. */
export function firebaseAuth(): Auth {
  return getAuth(firebaseApp());
}
