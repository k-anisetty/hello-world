// Offline support: event venues often have poor signal.
const CACHE = 'tbz-portal-v52';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'render.js', 'cert.js', 'submit.html', 'sample-pack.json', 'calendar-2026-27.json', 'manifest.webmanifest',
  'assets/logo-disc.png', 'assets/logo-disc-whitetext.png', 'assets/logo-white.png', 'assets/logo-color.png',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'assets/brand-element.svg', 'assets/qf-logo.png', 'vendor/xlsx.mini.min.js', 'vendor/pdf-lib.min.js', 'vendor/mp4-muxer.mjs', 'hq.js', 'reel.js',
];
const FONTS = ['fonts/QF-Regular.woff2', 'fonts/QF-Medium.woff2', 'fonts/QF-Bold.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    await c.addAll(SHELL);
    await Promise.all(FONTS.map((f) => c.add(f).catch(() => {}))); // fonts are optional
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (so updates arrive), cache as fallback.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Ask the server every time (no stale browser copy); the cache is only for offline.
  const req = e.request.mode === 'navigate' ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

// “Video ready” notification: open the app on that story.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs[0]; if (c) { c.navigate ? c.navigate(url).catch(() => {}) : null; return c.focus(); } return self.clients.openWindow(url);
  }));
});
