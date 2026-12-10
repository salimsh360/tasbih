/* Tasbih — service worker generated at build time (see vite.config.ts). */
/* Everything the app needs is kept on the device: it opens without network. */
const VERSION = '__VERSION__';
/** The app's version number, as shown in its settings (1.<number of commits>). */
const APP_VERSION = '__APP_VERSION__';
const CACHE = `tasbih-${VERSION}`;
const ASSETS = __ASSETS__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('tasbih-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'version' && event.source) event.source.postMessage({ type: 'version', version: VERSION, app: APP_VERSION });
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Other sites (e.g. the GitHub API used for the optional sync) always go to the network.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // A file opened directly (a calendar file…) is not the app: the network serves it as it is.
    if (/\.[a-z0-9]+$/i.test(url.pathname) && !/\.html?$/i.test(url.pathname)) return;
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        // ignoreVary: some hosts answer "Vary: Origin", which would otherwise hide the cached copy.
        const shell = (await cache.match('./index.html', { ignoreVary: true })) || (await cache.match('./', { ignoreVary: true }));
        if (shell) return shell;
        return fetch(request);
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
      return fetch(request);
    })(),
  );
});
