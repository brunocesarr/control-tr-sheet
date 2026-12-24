import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/configs/local-storage-keys';
import { sessionCookieOptions, verifySessionToken } from '@/helpers/jwt';
import { isCrossSiteWrite } from '@/helpers/request-origin';
import { reconcileSession } from '@/helpers/session-access';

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

const PUBLIC_API_ROUTES = ['/api/v1/auth/session', '/api/v1/health'] as const;

/**
 * Writes that must keep working while the "Usuários" tab is unreadable.
 * Error reports are exactly what an outage produces; refusing them would
 * blind the monitoring when it matters most. They change no data.
 */
const FAIL_OPEN_WRITE_ROUTES = ['/api/v1/client-errors'] as const;

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Seconds; the users-tab failure cache in user-access.ts lasts 15 s. */
const ACCESS_RETRY_AFTER_SECONDS = '15';

const matches = (pathname: string, routes: readonly string[]) =>
  routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));

function redirectToLogin(request: NextRequest, token: string | undefined): NextResponse {
  const { pathname, search } = request.nextUrl;
  const loginUrl = new URL('/login', request.url);
  loginUrl.searchParams.set('redirectTo', `${pathname}${search}`);
  if (token) loginUrl.searchParams.set('reason', 'expired');

  const response = NextResponse.redirect(loginUrl);
  if (token) response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}

/**
 * State-changing API calls re-check access against the sheet BEFORE reaching
 * the route handler, and fail closed:
 *
 *   revoked    → 401 and the cookie is cleared (the client's session-expired
 *                listener sends the user to /login).
 *   unverified → 503. A blocked user must not keep writing just because the
 *                sheet is briefly unreadable; refusing a write is recoverable,
 *                a write by someone who lost access is not.
 *
 * Reads are left to the route handlers (requireAdmin → getAuthorisedClaims),
 * which still fall back to the signed claims, so an outage of the users tab
 * does not take the dashboard down.
 */
async function guardApiWrite(
  request: NextRequest,
  claims: NonNullable<Awaited<ReturnType<typeof verifySessionToken>>>
): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;
  if (READ_METHODS.has(request.method.toUpperCase())) return null;
  if (matches(pathname, FAIL_OPEN_WRITE_ROUTES)) return null;

  const session = await reconcileSession(claims);

  if (session.state === 'revoked') {
    const response = NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  }

  if (session.state === 'unverified') {
    return NextResponse.json(
      { message: 'Não foi possível confirmar seu acesso agora. Tente novamente em instantes.' },
      { status: 503, headers: { 'Retry-After': ACCESS_RETRY_AFTER_SECONDS } }
    );
  }

  return null;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/api/') && isCrossSiteWrite(request.method, request.headers)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  if (matches(pathname, PUBLIC_API_ROUTES)) {
    return NextResponse.next();
  }

  if (pathname === '/') {
    return NextResponse.redirect(new URL('/home', request.url));
  }

  if (pathname === '/home' && /(?:^|[?&])(?:busca|status|pagina)=/.test(request.nextUrl.search)) {
    const target = request.nextUrl.clone();
    target.pathname = '/registros';
    return NextResponse.redirect(target);
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const claims = await verifySessionToken(token);

  if (pathname.startsWith('/api/v1')) {
    if (!claims) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    const refusal = await guardApiWrite(request, claims);
    return refusal ?? NextResponse.next();
  }

  if (claims && matches(pathname, GUEST_ONLY_ROUTES)) {
    return NextResponse.redirect(new URL(claims.isAdmin ? '/home' : '/profile', request.url));
  }

  if (matches(pathname, AUTHENTICATED_ROUTES)) {
    if (!claims) return redirectToLogin(request, token);

    // Pages fail OPEN on 'unverified' (signed claims are used): reading the
    // dashboard during a sheet outage is fine, and every write it triggers
    // goes through guardApiWrite above.
    const session = await reconcileSession(claims);
    if (session.state === 'revoked') return redirectToLogin(request, token);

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
