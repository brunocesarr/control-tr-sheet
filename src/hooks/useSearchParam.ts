'use client';

import { useSyncExternalStore } from 'react';

/**
 * Reads one query-string value without `useSearchParams()`.
 *
 * `useSearchParams()` makes a statically prerendered page bail out to
 * client-side rendering up to the nearest <Suspense>, so the HTML shipped for
 * /login used to be a spinner instead of the form. This hook returns `null`
 * during prerender and hydration (getServerSnapshot), then the real value, so
 * the page is fully prerendered and only the param-driven bits (banners,
 * redirect target) appear after hydration.
 *
 * Use it only for params that are optional decorations. A page that cannot
 * render anything meaningful without its params (e.g. /recover/confirm) should
 * keep `useSearchParams()` inside its own <Suspense>.
 */
const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
};

export function useSearchParam(name: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null
  );
}

/** Same as useSearchParam, for code that runs outside render (event handlers). */
export function readSearchParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}
