// Service worker: lets the portal be installed like an app and keeps the page shell available.
// Bookings and other API data are NEVER cached - they always come live from the server.
const CACHE = 'hsl-shell-v2';
const SHELL = [
  '/', '/css/styles.css', '/js/api.js', '/js/views.js', '/js/app.js', '/manifest.webmanifest',
  '/fonts/bricolage-grotesque-latin-wght-normal.woff2', '/fonts/hanken-grotesk-latin-wght-normal.woff2',
  '/assets/icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Network first (so updates show up straight away), cache as the offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/') : Response.error()))),
  );
});
