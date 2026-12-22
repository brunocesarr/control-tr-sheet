/**
 * Service worker: an offline page, nothing more.
 *
 * The sheet holds CPF/CNPJ and names, so neither pages nor API responses are
 * cached: every request goes to the network as before. Only when a page
 * navigation fails (no signal in the field) does this answer with
 * /offline.html instead of the browser's error screen.
 */
const CACHE = 'itr-offline-v1';
const OFFLINE_ASSETS = ['/offline.html', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(OFFLINE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match('/offline.html').then((page) => page ?? Response.error())
      )
    );
    return;
  }
  // The offline page's own icon, when offline. Everything else: untouched.
  if (new URL(request.url).pathname === '/icons/icon-192.png') {
    event.respondWith(
      fetch(request).catch(() => caches.match(request).then((hit) => hit ?? Response.error()))
    );
  }
});
