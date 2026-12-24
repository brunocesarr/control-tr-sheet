import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/configs/local-storage-keys';
import { sessionCookieOptions, verifySessionToken } from '@/helpers/jwt';
import { isCrossSiteWrite } from '@/helpers/request-origin';
import { reconcileSession } from '@/helpers/session-access';

/**
 * Next.js 16 renamed `middleware.ts` → `proxy.ts` to signal that this is a
 * network boundary, not an Express-style pipeline. What that changed for us:
 *
 *   • The export MUST be named `proxy` (or be the default export).
 *   • It runs on the NODE.JS runtime. Edge is unavailable here, and setting
 *     `runtime` in this file throws.
 *   • Node runtime means `jose` uses native crypto — no WebCrypto-only
 *     constraint and no Edge polyfills.
 *
 * Keep this thin: signature verification, a fresh role check and redirects.
 * Route handlers still call requireAdmin() independently (defence in depth).
 */

/** Require a valid session. */
const AUTHENTICATED_ROUTES = [
  '/home',
  '/registros',
  '/history',
  '/users',
  '/arquivo',
  '/profile',
] as const;

/** Require a valid session AND the admin role. */
const ADMIN_ONLY_ROUTES = ['/home', '/registros', '/history', '/users', '/arquivo'] as const;

/** Redirect away if already signed in. */
const GUEST_ONLY_ROUTES = ['/login'] as const;

/**
 * API routes that must bypass session verification entirely.
 *
 *   • /api/v1/auth/session — this is HOW a session is obtained. Gating it
 *     behind a session would be circular.
 *
 *   • /api/v1/health — must answer even when the auth layer is degraded,
 *     otherwise the probe cannot report the outage it exists to detect.
 *     Returns only liveness booleans, no data.
 *
 * These are checked BEFORE token verification: it is wasted crypto on traffic
 * that will never use a session, and health polling is the most frequent
 * request this app serves.
 */
const PUBLIC_API_ROUTES = ['/api/v1/auth/session', '/api/v1/health'] as const;

/** Exact match, or a path segment beneath the route (never a bare prefix). */
const matches = (pathname: string, routes: readonly string[]) =>
  routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));

/**
 * Sends the user to /login, remembering where they were going. A token that
 * was present means the session ended mid-use (expired, forged or revoked),
 * which the login page surfaces as a banner; the stale cookie is cleared so
 * the redirect cannot loop.
 */
function redirectToLogin(request: NextRequest, token: string | undefined): NextResponse {
  const { pathname, search } = request.nextUrl;
  const loginUrl = new URL('/login', request.url);
  loginUrl.searchParams.set('redirectTo', `${pathname}${search}`);
  if (token) loginUrl.searchParams.set('reason', 'expired');

  const response = NextResponse.redirect(loginUrl);
  if (token) response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── 0. Cross-site writes — refused before anything else ────────────────
  // Covers the public session route too: a forged POST must not be able to
  // log someone into another account, nor a forged DELETE log them out.
  if (pathname.startsWith('/api/') && isCrossSiteWrite(request.method, request.headers)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  // ── 1. Public API routes — short-circuit before any token work ──────────
  if (matches(pathname, PUBLIC_API_ROUTES)) {
    return NextResponse.next();
  }

  // ── 2. Root redirect ────────────────────────────────────────────────────
  // Non-admins are bounced onward to /profile by the admin gate below.
  if (pathname === '/') {
    return NextResponse.redirect(new URL('/home', request.url));
  }

  // ── 2b. Old list links ──────────────────────────────────────────────────
  // The list used to live at /home (/home?busca=…&status=…). Shared and
  // bookmarked links keep working: a filtered /home goes to /registros.
  if (pathname === '/home' && /(?:^|[?&])(?:busca|status|pagina)=/.test(request.nextUrl.search)) {
    const target = request.nextUrl.clone();
    target.pathname = '/registros';
    return NextResponse.redirect(target);
  }

  // ── 3. Verify the session cookie ────────────────────────────────────────
  // verifySessionToken checks the HS256 signature, issuer, audience and expiry,
  // and pins the algorithm. It returns null on ANY failure, so a tampered or
  // unsigned token is indistinguishable from no token at all. This is the fix
  // for the original jwt-decode implementation, which only base64-decoded and
  // therefore trusted a forgeable `isAdmin` claim.
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const claims = await verifySessionToken(token);

  // ── 4. Protected API routes ─────────────────────────────────────────────
  if (pathname.startsWith('/api/v1')) {
    if (!claims) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    // Authorisation (the admin check, with a fresh role from the sheet) stays
    // in the route handlers via requireAdmin(), so a proxy misconfiguration
    // alone cannot expose data.
    return NextResponse.next();
  }

  // ── 5. Guest-only pages ─────────────────────────────────────────────────
  // Using the signed role here is fine: if it is stale, /home reconciles below.
  if (claims && matches(pathname, GUEST_ONLY_ROUTES)) {
    return NextResponse.redirect(new URL(claims.isAdmin ? '/home' : '/profile', request.url));
  }

  // ── 6. Authenticated pages ──────────────────────────────────────────────
  if (matches(pathname, AUTHENTICATED_ROUTES)) {
    if (!claims) return redirectToLogin(request, token);

    // The signed role can be up to a session old. Reconcile it with the
    // "Usuários" tab (cached ~60 s, falls back to the claims if the sheet
    // cannot be read), so changing a role or blocking a user takes effect in
    // about a minute instead of at the next renewal.
    const session = await reconcileSession(claims);
    if (session.state === 'revoked') return redirectToLogin(request, token);

    // Admin gating happens here rather than in a useEffect on the page, which
    // is what removed the flash of dashboard content non-admins used to see.
    const response =
      matches(pathname, ADMIN_ONLY_ROUTES) && !session.claims.isAdmin
        ? NextResponse.redirect(new URL('/profile', request.url))
        : NextResponse.next();

    if (session.state === 'updated') {
      response.cookies.set(
        SESSION_COOKIE_NAME,
        session.token,
        sessionCookieOptions(session.expiresAt)
      );
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  /**
   * Only these paths invoke the proxy. Everything else — static assets,
   * _next/*, favicon — skips it entirely.
   *
   * /api/v1/:path* is matched broadly and the public routes are filtered inside
   * the function. A negative-lookahead matcher could exclude them here, but the
   * regex becomes unreadable and easy to break silently; an explicit allowlist
   * in code is far easier to audit.
   */
  matcher: [
    '/',
    '/login',
    '/home/:path*',
    '/registros/:path*',
    '/history/:path*',
    '/users/:path*',
    '/arquivo/:path*',
    '/profile/:path*',
    '/api/v1/:path*',
  ],
};
