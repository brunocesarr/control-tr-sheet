import type { Instrumentation } from 'next';

import { pathnameOnly, scrubSensitive } from '@/helpers/error-report';
import { logEvent } from '@/helpers/server-log';

/**
 * Runs once when the Next.js server boots (Node runtime only).
 * Fails the deploy immediately if required secrets are absent.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { assertServerEnv } = await import('@/configs/env.server');
  try {
    assertServerEnv();
    console.info('[env] ✅ All required server environment variables are present.');
  } catch (error) {
    console.error('[env] ❌ Startup aborted.', error);
    throw error;
  }
}

/**
 * Every error Next.js catches on the server (page renders, route handlers,
 * the proxy) as one searchable JSON line: {"event":"server-error", …}.
 * Path without query string and scrubbed message, as for browser reports.
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const raw = error instanceof Error ? error.message : String(error);
  const digest =
    typeof error === 'object' && error !== null && 'digest' in error
      ? String((error as { digest: unknown }).digest)
      : undefined;
  logEvent('error', 'server-error', {
    message: scrubSensitive(raw).slice(0, 500),
    digest,
    method: request.method,
    path: pathnameOnly(request.path),
    route: context.routePath,
    routeType: context.routeType,
  });
};
