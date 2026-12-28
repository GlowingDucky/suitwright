// Keeps the app usable in a workshop or convention hall without signal. Pages come from the network first, hashed files from the cache first.
const CACHE = 'suitwright-1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.add('./'))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/ai/')) return; // answers and sculpts are never kept
  const keep = (r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((k) => k.put(e.request, c)); } return r; };
  if (/\/(assets|pose)\//.test(u.pathname)) e.respondWith(caches.match(e.request).then((h) => h ?? fetch(e.request).then(keep)));
  else e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request).then((h) => h ?? caches.match('./'))));
});
