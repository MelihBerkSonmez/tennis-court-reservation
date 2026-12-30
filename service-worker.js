// Bump the cache release when shipping a new shell, never for a booking.
const prefix = 'tennis-court-reservation:shell:';
const release = prefix + '4';
const scope = self.registration.scope;
const assets = [
  'index.html', 'style.css?v=3', 'app.js?v=4', 'labels.js?v=3', 'pwa.js',
  'schedule.js', 'storage.js', 'manifest.webmanifest', 'icons/icon-192.png',
  'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'
].map(path => new URL(path, scope).href);
const entry = assets[0];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(release).then(cache =>
    cache.addAll(assets.map(url => new Request(url, {cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== release);
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
// The app offers an update only after the new shell is completely cached.
self.addEventListener('message', event => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope) ||
      request.headers.has('Authorization')) return;
  const url = new URL(request.url);
  const path = url.origin + url.pathname;
  const home = request.mode === 'navigate' && (path === scope || path === entry);
  if (!home && !assets.includes(request.url)) return;
  // Only known UI files. Never intercept the API, reservation JSON or other projects.
  event.respondWith((async () => {
    const cache = await caches.open(release);
    return await cache.match(home ? entry : request.url) || fetch(request);
  })());
});
