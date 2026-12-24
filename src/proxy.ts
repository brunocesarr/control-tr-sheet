import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/configs/local-storage-keys';
import { buildContentSecurityPolicy, createNonce, NONCE_HEADER } from '@/helpers/csp';
import { sessionCookieOptions, verifySessionToken } from '@/helpers/jwt';
import { consumeRateLimit, type RateLimitResult, type RateLimitRule } from '@/helpers/rate-limit';
import { isCrossSiteWrite } from '@/helpers/request-origin';
import { canOperate, sessionRoleOfClaims } from '@/helpers/roles';
import { reconcileSession } from '@/helpers/session-access';

/** Require a valid session. */
const AUTHENTICATED_ROUTES = [
  '/home',
  '/registros',
  '/produtores',
  '/history',
  '/users',
  '/arquivo',
  '/profile',
] as const;

/** Require a valid session AND the operator or admin role. */
const OPERATOR_ROUTES = ['/home', '/registros', '/produtores', '/history'] as const;

/** Require a valid session AND the admin role. */
const ADMIN_ONLY_ROUTES = ['/users', '/arquivo'] as const;

/** Redirect away if already signed in. */
const GUEST_ONLY_ROUTES = ['/login'] as const;

const PUBLIC_API_ROUTES = ['/api/v1/auth/session', '/api/v1/health'] as const;

/**
 * Writes that must keep working while the "Usuários" tab is unreadable.
 * Error reports are exactly what an outage produces; refusing them would
 * blind the monitoring when it matters most. They change no data, and the
 * route has its own limiter.
 */
const FAIL_OPEN_WRITE_ROUTES = ['/api/v1/client-errors'] as const;

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Seconds; the users-tab failure cache in user-access.ts lasts 15 s. */
const ACCESS_RETRY_AFTER_SECONDS = '15';

const IS_DEV = process.env.NODE_ENV !== 'production';

/**
 * Abuse limits. Sized well above a person working fast (bulk actions are a
 * single request) and well below a script.
 *
 *   login   → per IP: every attempt verifies a token and reads the users tab.
 *   import  → per user: up to 500 rows per request.
 *   archive → per user: closing a season snapshots and rewrites the sheet.
 *   users   → per user: each call reaches Firebase and the sheet.
 *   write   → per user: everything else that changes data.
 */
const RATE_LIMITS = {
  login: { name: 'login', limit: 10, windowSeconds: 60 },
  import: { name: 'import', limit: 10, windowSeconds: 600 },
  archive: { name: 'archive', limit: 10, windowSeconds: 600 },
  users: { name: 'users', limit: 30, windowSeconds: 600 },
  write: { name: 'write', limit: 120, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitRule>;

const matches = (pathname: string, routes: readonly string[]) =>
  routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));

/** Where a signed-in person lands: the overview if they may see it, else the profile. */
const homeFor = (claims: Parameters<typeof sessionRoleOfClaims>[0]) =>
  canOperate(sessionRoleOfClaims(claims)) ? '/home' : '/profile';

function writeRuleFor(pathname: string): RateLimitRule {
  if (matches(pathname, ['/api/v1/sheet/import'])) return RATE_LIMITS.import;
  if (matches(pathname, ['/api/v1/archive'])) return RATE_LIMITS.archive;
  if (matches(pathname, ['/api/v1/users'])) return RATE_LIMITS.users;
  return RATE_LIMITS.write;
}

/** On Vercel `x-real-ip` is set by the platform; elsewhere the first forwarded hop. */
function clientIp(request: NextRequest): string {
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || 'unknown';
}

function tooManyRequests(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    {
      message: `Muitas tentativas seguidas. Aguarde ${result.retryAfterSeconds} s e tente de novo.`,
    },
    { status: 429, headers: { 'Retry-After': String(result.retryAfterSeconds) } }
  );
}

/**
 * Lets a page render with a fresh nonce (helpers/csp.ts). The policy goes on
 * the request, where Next reads the nonce to stamp its scripts, and on the
 * response, where the browser enforces it. A client-sent x-nonce is replaced.
 */
function pageResponse(request: NextRequest): NextResponse {
  const nonce = createNonce();
  const policy = buildContentSecurityPolicy(nonce, { isDev: IS_DEV });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(NONCE_HEADER, nonce);
  requestHeaders.set('Content-Security-Policy', policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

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
 * State-changing API calls are rate limited per user, then re-check access
 * (the "Usuários" tab and the revocation list) BEFORE reaching the route
 * handler, failing closed:
 *
 *   revoked    → 401 and the cookie is cleared (the client's session-expired
 *                listener sends the user to /login).
 *   unverified → 503. A blocked user must not keep writing just because the
 *                sheet is briefly unreadable; refusing a write is recoverable,
 *                a write by someone who lost access is not.
 *
 * Role checks stay in the route handlers (requireAdmin / requireOperator).
 */
async function guardApiWrite(
  request: NextRequest,
  claims: NonNullable<Awaited<ReturnType<typeof verifySessionToken>>>
): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;
  if (READ_METHODS.has(request.method.toUpperCase())) return null;
  if (matches(pathname, FAIL_OPEN_WRITE_ROUTES)) return null;

  const limited = await consumeRateLimit(writeRuleFor(pathname), claims.sub);
  if (!limited.allowed) return tooManyRequests(limited);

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
  const isApi = pathname.startsWith('/api/');

  if (isApi && isCrossSiteWrite(request.method, request.headers)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  // Before the public-route shortcut: login is public, and that is the point.
  if (pathname === '/api/v1/auth/session' && request.method.toUpperCase() === 'POST') {
    const limited = await consumeRateLimit(RATE_LIMITS.login, clientIp(request));
    if (!limited.allowed) return tooManyRequests(limited);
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
    return NextResponse.redirect(new URL(homeFor(claims), request.url));
  }

  if (matches(pathname, AUTHENTICATED_ROUTES)) {
    if (!claims) return redirectToLogin(request, token);

    // Pages fail OPEN on 'unverified' (signed claims are used): reading the
    // dashboard during a sheet outage is fine, and every write it triggers
    // goes through guardApiWrite above.
    const session = await reconcileSession(claims);
    if (session.state === 'revoked') return redirectToLogin(request, token);

    const role = sessionRoleOfClaims(session.claims);
    const refused =
      (matches(pathname, ADMIN_ONLY_ROUTES) && role !== 'admin') ||
      (matches(pathname, OPERATOR_ROUTES) && !canOperate(role));

    const response = refused
      ? NextResponse.redirect(new URL(homeFor(session.claims), request.url))
      : pageResponse(request);

    if (session.state === 'updated') {
      response.cookies.set(
        SESSION_COOKIE_NAME,
        session.token,
        sessionCookieOptions(session.expiresAt)
      );
    }
    return response;
  }

  // Any other page (login, 404…) still gets the nonce policy.
  return isApi ? NextResponse.next() : pageResponse(request);
}

/**
 * Every request except build assets and public files, so every page gets the
 * nonce policy. Those files need none: CSP only governs documents and
 * workers (sw.js and offline.html get a static policy in next.config.ts).
 */
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|apple-icon\\.png|sw\\.js|offline\\.html|icons/|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|txt|xml|woff2?)$).*)',
  ],
};
