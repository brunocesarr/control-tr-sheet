'use client';

import { useEffect } from 'react';

/**
 * Registers public/sw.js (offline page only, see that file). Production only:
 * in development a service worker would keep serving stale pages.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Not fatal: the app works the same without it.
    });
  }, []);
  return null;
}
