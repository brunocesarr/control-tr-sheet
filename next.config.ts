import type { NextConfig } from 'next';

/**
 * ⚠️ SECURITY — DO NOT REINTRODUCE THE `env` KEY.
 *
 * This file previously contained:
 *
 *   const { JWT_SECRET } = process.env;
 *   const nextConfig: NextConfig = { env: { JWT_SECRET } };
 *
 * `env` inlines values into the CLIENT bundle at build time, so the signing
 * secret was shipped to every browser. Token minting now happens server-side
 * in POST /api/v1/auth/session, which reads process.env at runtime.
 *
 * Server secrets are reachable only from modules that `import 'server-only'`
 * (src/configs/env.server.ts). Anything the browser needs must be prefixed
 * NEXT_PUBLIC_. CI greps .next/static to enforce this — see ci.yml.
 */
const isDev = process.env.NODE_ENV !== 'production';

/**
 * Pages get their Content-Security-Policy from src/proxy.ts, with a fresh
 * nonce per request (src/helpers/csp.ts): no 'unsafe-inline' for scripts.
 * It cannot be set here, where headers are static.
 *
 * The two public documents the proxy does not see get static policies below:
 * the service worker, and the offline page (inline <style>, no script).
 */
const OFFLINE_PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // The end-to-end build (playwright.config.ts) goes to its own folder, so it
  // never replaces a regular build (it is compiled with fake endpoints).
  distDir: process.env.NEXT_DIST_DIR || '.next',

  images: {
    // Only local assets are served (public/img/login-img.jpg), so no
    // remotePatterns are needed. `images.domains` is deprecated in 16 anyway.
    formats: ['image/avif', 'image/webp'],
    // Next 16 only allows quality 75 by default. 50 is used by the dimmed
    // login background, where the difference is invisible.
    qualities: [50, 75],
  },

  // Internal tool — no need to advertise the framework.
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
          // Opened windows (e.g. a link to a sheet) cannot reach back into the app.
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          ...(isDev
            ? []
            : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
        ],
      },
      {
        // The service worker must always be fresh (a stale one would keep old
        // behaviour alive) and may only load same-origin code.
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        ],
      },
      {
        source: '/offline.html',
        headers: [{ key: 'Content-Security-Policy', value: OFFLINE_PAGE_POLICY }],
      },
      {
        // Belt and braces: sheet data must never sit in a shared proxy cache.
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
    ];
  },
};

export default nextConfig;
