// Keeps a copy of this page on the device, so it opens fast and also opens with no internet.
// publish.sh stamps a new version below on every publish, so devices pick up the new files after an update.
const CACHE = 'do-page-20261222134818';
// Fonts come from another site; they are saved the first time they are used.
const EXTRA = 'do-extra-v1';
const EXTRA_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];
const extra = (u) => { try { return EXTRA_HOSTS.includes(new URL(u).hostname); } catch (e) { return false; } };

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// Only this page's own old copies are removed: other pages on the same site keep theirs.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('do-page-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The page may name a style sheet from the font site: save it and the font files it lists.
self.addEventListener('message', (e) => {
  const href = e.data && e.data.warm;
  if (typeof href !== 'string' || !extra(href)) return;
  e.waitUntil(caches.open(EXTRA).then(async (c) => {
    try {
      const had = await c.match(href, { ignoreVary: true });
      if (had && had.type !== 'opaque') return;          // a readable copy is there already, and so are its files
      const res = await fetch(href);
      if (!res.ok) return;
      const css = await res.clone().text();
      const files = (css.match(/url\((https:[^)]+)\)/g) || []).map((s) => s.slice(4, -1)).filter(extra);
      await Promise.all(files.map(async (u) => {
        if (await c.match(u, { ignoreVary: true })) return;
        const f = await fetch(u);
        if (f.ok) await c.put(u, f);
      }));
      await c.put(href, res);
    } catch (err) { /* no internet just now: next time */ }
  }));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (EXTRA_HOSTS.includes(url.hostname)) {
    // Saved copy first; otherwise fetch it and keep it for next time.
    e.respondWith(caches.open(EXTRA).then(async (c) => {
      const cached = await c.match(req, { ignoreVary: true });
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const cached = await c.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if (req.mode === 'navigate') {
      // The page itself: the newest one when the internet answers within a few seconds, otherwise the saved copy.
      const quick = await Promise.race([fresh, new Promise((r) => setTimeout(() => r(null), cached ? 4000 : 20000))]);
      if (quick && quick.ok) return quick;
      e.waitUntil(fresh);
      return cached || (await c.match('./index.html')) || (await fresh) || Response.error();
    }
    // Everything else: the saved copy straight away, refreshed in the background.
    if (cached) { e.waitUntil(fresh); return cached; }
    return (await fresh) || Response.error();
  }));
});
