/**
 * Content-Security-Policy for pages, with a per-request nonce.
 *
 * proxy.ts mints the nonce and sends this policy both on the request (Next
 * reads it there and stamps the nonce on every script it renders) and on the
 * response (what the browser enforces). The root layout reads the nonce from
 * NONCE_HEADER for the pre-paint theme script.
 *
 * script-src: only scripts carrying this request's nonce, plus whatever those
 * load ('strict-dynamic': Next's chunk loader, the Firebase SDK chunk). No
 * 'unsafe-inline': an injected <script> or onclick= does not run.
 *
 * style-src keeps 'unsafe-inline': motion animates through style attributes,
 * and inline styles cannot execute code.
 *
 * Pure (Web APIs only), so it runs in the proxy and in tests alike.
 */

export const NONCE_HEADER = 'x-nonce';

export function createNonce(): string {
  return btoa(crypto.randomUUID());
}

export function buildContentSecurityPolicy(nonce: string, { isDev = false } = {}): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com${
      isDev ? ' ws: wss:' : ''
    }`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
