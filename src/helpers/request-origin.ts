/**
 * Cross-site request check for state-changing API calls (CSRF defence in
 * depth; the session cookie is already SameSite=Lax).
 *
 * Browsers attach `Origin` to every POST/PUT/PATCH/DELETE and, in all
 * current engines, `Sec-Fetch-Site`. A write is refused when either says the
 * request came from another site. Requests with neither header are not from
 * a browser page, so they cannot ride a victim's cookie, and are let through.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

interface HeaderReader {
  get(name: string): string | null;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

export function isCrossSiteWrite(method: string, headers: HeaderReader): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;

  const fetchSite = headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return true;

  const origin = headers.get('origin');
  if (!origin) return false;
  // 'null' is what sandboxed frames and some redirects send: never ours.
  const originHost = origin === 'null' ? null : hostOf(origin);
  if (!originHost) return true;

  // Behind Vercel's proxy the public host arrives in x-forwarded-host.
  const hosts = [headers.get('x-forwarded-host'), headers.get('host')]
    .flatMap((value) => (value ?? '').split(','))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return !hosts.includes(originHost);
}
