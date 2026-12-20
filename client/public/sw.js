// TripMate service worker: offline vault for the active trip.
//  - App shell: cache-first (precached on install, refreshed on each build via VERSION).
//  - GET /api/trips/*: network-first, falling back to the last good copy. That means the
//    timeline, map links, packing list and expenses you last opened all work with no signal.
//  - Mutations are never cached; the UI shows an offline banner instead.
const VERSION = 'tripmate-v2';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'tripmate-api').map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/socket.io')) return;

  // Full-size album photos aren't kept offline (thumbnails and tickets are): they'd fill the phone.
  if (/^\/api\/trips\/[^/]+\/photos\/[^/]+\/full$/.test(url.pathname)) return;
  if (url.pathname.startsWith('/api/trips')) {
    e.respondWith(networkFirst(req));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;

  // SPA navigation: serve the shell so deep links open offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/index.html')));
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
      return res;
    })),
  );
});

// Cached API responses are keyed by URL only. The Authorization header is not part of the key,
// so the client clears this cache on logout (see lib/api.js) to avoid leaking between accounts.
async function networkFirst(req) {
  const cache = await caches.open('tripmate-api');
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req.url, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req.url);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set('x-from-cache', '1');
      return new Response(hit.body, { status: 200, headers });
    }
    return new Response(JSON.stringify({ error: 'offline and not cached yet' }), {
      status: 503, headers: { 'content-type': 'application/json' },
    });
  }
}
