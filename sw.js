// Offline copy for Field Reports. Registered by field.html only, with the
// scope "./field", so it controls that page and nothing else; the files that
// page loads (scripts, styles, icons) go through here too.
//
// Network first: when online, every request goes to the network and the
// fresh copy replaces the saved one, so the page never runs old code while
// connected. Only when the network fails is the saved copy used. Requests to
// other sites (map tiles, fonts, weather) are left alone.
const CACHE = 'emt-field-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('emt-field-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') { const c = await caches.open(CACHE); c.put(req, res.clone()).catch(() => {}); }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
