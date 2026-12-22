import { probeAppwrite, type AppwriteProbe } from '@/helpers/appwrite-health';
import { serverEnv } from '@/configs/env.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * GET /api/v1/cron/keep-alive
 *
 * Scheduled heartbeat that keeps the Appwrite Cloud project out of the 7-day
 * inactivity pause. Called daily at 05:00 UTC by Vercel Cron (vercel.json).
 *
 * The GitHub Actions workflow (.github/workflows/keep-alive.yml) is the second,
 * independent heartbeat, 12 hours later. It calls the public /api/v1/health
 * instead, which runs the same probe, so GitHub needs no copy of CRON_SECRET.
 *
 * Requires `Authorization: Bearer <CRON_SECRET>`. Vercel Cron sends this
 * automatically once CRON_SECRET is set as a project env var.
 */

/** Constant-time comparison — a plain !== on secrets leaks timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function isAuthorised(request: Request): boolean {
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
  return provided.length > 0 && safeEqual(provided, serverEnv.cronSecret);
}

/** Tells the operator what to fix, based on how the probe failed. */
function describeFailure(appwrite: AppwriteProbe): string {
  if (appwrite.outcome !== 'up') {
    return 'Appwrite is unreachable. Check https://status.appwrite.io and whether the project is paused.';
  }
  if (!serverEnv.appwriteApiKey) {
    return 'Appwrite is reachable but the ping was not authenticated. Set APPWRITE_API_KEY (scope: health.read).';
  }
  // A key was sent and Appwrite still refused: wrong/expired key, missing
  // scope, or a paused project. Telling the operator to "set the key" here
  // would send them after the wrong problem.
  return `Appwrite rejected the authenticated call (HTTP ${appwrite.status}). Check that APPWRITE_API_KEY is valid with scope health.read, and open the project in the Appwrite Console in case it is paused.`;
}

export async function GET(request: Request) {
  if (!isAuthorised(request)) {
    // No detail — never hint at how close the supplied secret was.
    return Response.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const appwrite = await probeAppwrite(10_000);

  /**
   * Fail the run when Appwrite is unreachable OR when the heartbeat cannot be
   * confirmed as activity. The second case is the important one: a 401 means
   * the ping happened but may not have reset the inactivity timer, so a silent
   * "success" would give false confidence for weeks.
   */
  const succeeded = appwrite.outcome === 'up' && appwrite.countsAsActivity;

  // Structured single-line log so Vercel logs and Action output stay greppable.
  console.info(`[cron/keep-alive] ${succeeded ? 'ok' : 'FAILED'} —`, JSON.stringify(appwrite));

  return Response.json(
    {
      status: succeeded ? 'ok' : 'failed',
      timestamp: new Date().toISOString(),
      appwrite,
      ...(succeeded
        ? {}
        : {
            action: describeFailure(appwrite),
          }),
    },
    {
      // Non-2xx makes the GitHub Action step fail, which opens the notification
      // issue. Silence would defeat the entire purpose.
      status: succeeded ? 200 : 503,
      headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' },
    }
  );
}
