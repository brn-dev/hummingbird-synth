// Resolve assets against the installed scope so a project site can live below the origin root.
const SCOPE = self.registration.scope;
const CACHE_PREFIX = `hummingbird:${SCOPE}:`;
const CACHE = `${CACHE_PREFIX}__RELEASE__`;
const FILES = (/* __FILES__ */ []).map((file) => new URL(file, SCOPE).href);
const INDEX = new URL('index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

// The browser waits for all clients of the previous release to close before
// activating this one. Reloading an active synth never occurs here.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE)
    .map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

const paths = new Set(FILES);
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const reload = url.searchParams.get('hummingbird-reload') === '1';
  url.search = '';
  const path = request.mode === 'navigate' && url.href === SCOPE ? INDEX : url.href;
  if (!paths.has(path)) return;
  if (reload && request.mode === 'navigate' && path === INDEX) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request, { cache: 'reload' });
        if (fresh.ok) return fresh;
      } catch {
        // The installed build is still available offline.
      }
      return (await caches.match(INDEX, { cacheName: CACHE })) ?? Response.error();
    })());
    return;
  }
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(path)) ?? fetch(request)));
});
