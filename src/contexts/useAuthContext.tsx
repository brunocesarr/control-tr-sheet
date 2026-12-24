'use client';

import type { User } from 'firebase/auth';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { FriendlyAuthError, rethrowTranslated } from '@/helpers/firebase-errors';
import {
  canOperate as roleCanOperate,
  sessionRoleOfClaims,
  type SessionRole,
} from '@/helpers/roles';
import { readSearchParam } from '@/hooks/useSearchParam';

/**
 * Auth is a two-step handshake:
 *   1. Firebase checks the e-mail and password (browser SDK).
 *   2. POST /api/v1/auth/session verifies Firebase's ID token, checks the
 *      e-mail against the "Usuários" tab and sets our httpOnly cookie.
 *
 * After that the cookie is the session. Page loads read it through
 * GET /api/v1/auth/session and never touch Firebase, whose SDK is only
 * downloaded to sign in, renew the cookie or change the profile.
 *
 * Every method translates Firebase errors before re-throwing, so consumers
 * can render `error.message` directly.
 *
 * The role here drives what the UI offers. It is a convenience, not a
 * permission: every route checks the role again on the server.
 */

const SESSION_ENDPOINT = '/api/v1/auth/session';
/** Our cookie lives 1h; refresh comfortably before that. */
const REFRESH_INTERVAL_MS = 45 * 60 * 1000;
/**
 * On page load, reuse the existing cookie when it still has at least this long
 * to live. Below it, mint a fresh one so the 45-minute refresh timer (which
 * restarts on every load) always fires before the cookie expires.
 */
const MIN_REMAINING_SESSION_MS = 15 * 60 * 1000;
/**
 * Without a click, key press or scroll for this long (in any tab), the
 * session ends: the cookie is no longer renewed, Firebase signs out, and the
 * login page explains it expired from inactivity. The sheet holds CPFs and
 * names, so an unattended open tab must not stay signed in forever.
 */
const IDLE_LIMIT_MS = 30 * 60 * 1000;
const IDLE_CHECK_MS = 60 * 1000;
/** Last activity, shared between tabs (epoch ms as text). */
const ACTIVITY_STORAGE_KEY = 'ctr-last-activity';
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/** The signed-in person, as the server's session cookie describes them. */
export interface AppUser {
  id: string;
  name: string;
  email: string;
}

interface ServerSessionState {
  authenticated: boolean;
  userId?: string;
  email?: string;
  name?: string;
  isAdmin?: boolean;
  role?: string;
  expiresAt?: string;
}

interface SignedIn {
  user: AppUser;
  isAdmin: boolean;
  role: SessionRole;
}

/** Reads the httpOnly cookie's claims through the server. Never throws. */
async function readServerSession(): Promise<ServerSessionState> {
  try {
    const response = await fetch(SESSION_ENDPOINT, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return { authenticated: false };
    return (await response.json()) as ServerSessionState;
  } catch {
    return { authenticated: false };
  }
}

function fromServerSession(session: ServerSessionState): SignedIn | null {
  if (!session.authenticated || !session.userId) return null;
  return {
    user: { id: session.userId, name: session.name ?? '', email: session.email ?? '' },
    isAdmin: session.isAdmin === true,
    role: sessionRoleOfClaims(session),
  };
}

function hasTimeLeft(session: ServerSessionState): boolean {
  if (!session.authenticated || !session.expiresAt) return false;
  return new Date(session.expiresAt).getTime() - Date.now() > MIN_REMAINING_SESSION_MS;
}

/** The SDK, loaded on first use only. */
async function loadFirebase() {
  const [{ firebaseAuth }, sdk] = await Promise.all([
    import('@/configs/firebase'),
    import('firebase/auth'),
  ]);
  const auth = firebaseAuth();
  await auth.authStateReady();
  return { auth, sdk };
}

/**
 * Exchanges the Firebase user's ID token for our cookie. `forceRefresh` gets a
 * token that reflects a profile change made a moment ago (the name).
 */
async function exchangeToken(firebaseUser: User, forceRefresh = false): Promise<SignedIn> {
  const idToken = await firebaseUser.getIdToken(forceRefresh);
  const response = await fetch(SESSION_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
    credentials: 'same-origin',
  });

  const payload = (await response.json().catch(() => ({}))) as {
    message?: string;
    isAdmin?: boolean;
    role?: string;
    user?: AppUser;
  };
  if (!response.ok || !payload.user) {
    // 403 (no access), 429 (too many attempts) and 503 (sheet unreadable)
    // carry a message written for the user; anything else is an internal
    // failure.
    const readable =
      (response.status === 403 || response.status === 429 || response.status === 503) &&
      payload.message;
    throw new FriendlyAuthError(readable || 'Não foi possível iniciar a sessão.');
  }
  return {
    user: payload.user,
    isAdmin: payload.isAdmin === true,
    role: sessionRoleOfClaims(payload),
  };
}

export interface AuthContextValue {
  isLoading: boolean;
  loggedInUser: AppUser | null;
  isAdmin: boolean;
  /** 'admin' | 'operator' | 'user', or null when signed out. */
  role: SessionRole | null;
  /** May use the overview, the list and the history (admin or operator). */
  canOperate: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateName: (name: string) => Promise<void>;
  updatePassword: (newPassword: string, oldPassword: string) => Promise<void>;
  refreshSession: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue>({} as AuthContextValue);

export default function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();

  const [isLoading, setIsLoading] = useState(true);
  const [signedIn, setSignedIn] = useState<SignedIn | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loggedInUser = signedIn?.user ?? null;
  const isAdmin = signedIn?.isAdmin ?? false;
  const role = signedIn?.role ?? null;
  const canOperate = roleCanOperate(role);

  const clearServerSession = useCallback(async () => {
    await fetch(SESSION_ENDPOINT, { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
  }, []);

  /** Ends both halves: Firebase's persisted user and our cookie. */
  const signOutEverywhere = useCallback(async () => {
    await loadFirebase()
      .then(({ auth, sdk }) => sdk.signOut(auth))
      .catch(() => {});
    await clearServerSession();
    setSignedIn(null);
  }, [clearServerSession]);

  /** Renews the cookie from Firebase's persisted user. */
  const refreshSession = useCallback(async () => {
    try {
      const { auth } = await loadFirebase();
      if (!auth.currentUser) throw new Error('No Firebase user.');
      setSignedIn(await exchangeToken(auth.currentUser));
    } catch {
      await signOutEverywhere();
    }
  }, [signOutEverywhere]);

  /**
   * Bootstrap on mount. A cookie with time left is used as is, with no
   * Firebase call. Otherwise the cookie is renewed from Firebase's persisted
   * user, if there is one.
   */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const session = await readServerSession();
        if (hasTimeLeft(session)) {
          if (!cancelled) setSignedIn(fromServerSession(session));
          return;
        }

        const { auth } = await loadFirebase();
        if (auth.currentUser) {
          const renewed = await exchangeToken(auth.currentUser);
          if (!cancelled) setSignedIn(renewed);
        } else if (!cancelled) {
          // No Firebase user to renew with: keep a still-valid cookie until it
          // expires, as before.
          setSignedIn(fromServerSession(session));
        }
      } catch {
        if (!cancelled) setSignedIn(null);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  /** Keep the cookie alive while the tab is open. */
  useEffect(() => {
    if (!loggedInUser) {
      if (refreshTimer.current) clearInterval(refreshTimer.current);
      refreshTimer.current = null;
      return;
    }

    refreshTimer.current = setInterval(() => {
      void refreshSession();
    }, REFRESH_INTERVAL_MS);

    return () => {
      if (refreshTimer.current) clearInterval(refreshTimer.current);
    };
  }, [loggedInUser, refreshSession]);

  /** Ends the session after IDLE_LIMIT_MS without activity in any tab. */
  useEffect(() => {
    if (!loggedInUser) return;

    let lastActivity = Date.now();
    let lastStored = 0;
    const markActive = () => {
      lastActivity = Date.now();
      // Throttled: other tabs only need to know roughly when we were used.
      if (lastActivity - lastStored > 15_000) {
        lastStored = lastActivity;
        try {
          window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(lastActivity));
        } catch {
          // Storage unavailable: this tab still tracks its own activity.
        }
      }
    };
    markActive();

    const lastSeenAnywhere = () => {
      let shared = 0;
      try {
        shared = Number(window.localStorage.getItem(ACTIVITY_STORAGE_KEY)) || 0;
      } catch {
        shared = 0;
      }
      return Math.max(lastActivity, shared);
    };

    const check = () => {
      if (Date.now() - lastSeenAnywhere() < IDLE_LIMIT_MS) return;
      void signOutEverywhere().then(() => {
        const params = new URLSearchParams({
          reason: 'expired',
          redirectTo: `${window.location.pathname}${window.location.search}`,
        });
        router.replace(`/login?${params.toString()}`);
      });
    };

    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, markActive, { passive: true });
    }
    // A laptop waking from sleep fires no timer for the time it slept.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, IDLE_CHECK_MS);

    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, markActive);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [loggedInUser, signOutEverywhere, router]);

  /** Only same-origin absolute paths are honoured — blocks open redirects. */
  const resolveRedirect = useCallback((operates: boolean): string => {
    // Read at call time instead of via useSearchParams(), which would force
    // every page under this provider to bail out of prerendering.
    const requested = readSearchParam('redirectTo');
    if (requested?.startsWith('/') && !requested.startsWith('//')) return requested;
    return operates ? '/home' : '/profile';
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      try {
        const { auth, sdk } = await loadFirebase();
        const credential = await sdk.signInWithEmailAndPassword(auth, email, password);
        let next: SignedIn;
        try {
          next = await exchangeToken(credential.user);
        } catch (error) {
          // Valid password, but no access (or no answer): do not leave a
          // Firebase user behind that would retry on every page load.
          await sdk.signOut(auth).catch(() => {});
          throw error;
        }

        setSignedIn(next);
        router.replace(resolveRedirect(roleCanOperate(next.role)));
      } catch (error) {
        rethrowTranslated(error, 'Não foi possível entrar. Tente novamente.');
      }
    },
    [router, resolveRedirect]
  );

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      await signOutEverywhere();
      router.replace('/login');
    } finally {
      setIsLoading(false);
    }
  }, [router, signOutEverywhere]);

  /** The Firebase user, required to change the profile. */
  const requireFirebaseUser = useCallback(async () => {
    const firebase = await loadFirebase();
    if (!firebase.auth.currentUser) {
      throw new FriendlyAuthError('Por segurança, saia e entre novamente antes desta alteração.');
    }
    return { ...firebase, user: firebase.auth.currentUser };
  }, []);

  const updateName = useCallback(
    async (name: string) => {
      try {
        const { sdk, user } = await requireFirebaseUser();
        await sdk.updateProfile(user, { displayName: name });
        // The name is embedded in our cookie: re-issue it from a fresh token.
        setSignedIn(await exchangeToken(user, true));
      } catch (error) {
        rethrowTranslated(error, 'Não foi possível alterar o nome.');
      }
    },
    [requireFirebaseUser]
  );

  const updatePassword = useCallback(
    async (newPassword: string, oldPassword: string) => {
      try {
        const { sdk, user } = await requireFirebaseUser();
        if (!user.email) throw new FriendlyAuthError('Esta conta não tem e-mail.');
        const credential = sdk.EmailAuthProvider.credential(user.email, oldPassword);
        await sdk.reauthenticateWithCredential(user, credential).catch((error: unknown) => {
          // Here "invalid credential" can only mean the current password.
          const code = (error as { code?: unknown }).code;
          if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
            throw new FriendlyAuthError('A senha atual informada está incorreta.');
          }
          throw error;
        });
        await sdk.updatePassword(user, newPassword);
        setSignedIn(await exchangeToken(user, true));
      } catch (error) {
        rethrowTranslated(error, 'Não foi possível alterar a senha.');
      }
    },
    [requireFirebaseUser]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      loggedInUser,
      isAdmin,
      role,
      canOperate,
      login,
      logout,
      updateName,
      updatePassword,
      refreshSession,
    }),
    [
      isLoading,
      loggedInUser,
      isAdmin,
      role,
      canOperate,
      login,
      logout,
      updateName,
      updatePassword,
      refreshSession,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
