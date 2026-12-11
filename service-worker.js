// Karupparayan Chit Ledger — service worker.
// Caches only the app files and the pinned Firebase SDK. It never stores API, login or database traffic.
const VERSION = 'chit-ledger-v27';
const SHELL = ['./', 'index.html', 'manifest.json'];
const SDK_PREFIX = 'https://www.gstatic.com/firebasejs/12.8.0/';

self.addEventListener('install', (event) => {
  // No skipWaiting here: the page shows "A new version is ready" and the user chooses when to switch.
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chit-ledger-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'CLEAR_CACHES') event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
});

function cacheable(res, isSdk) {
  return res && res.ok && (res.type === 'basic' || (isSdk && res.type === 'cors'));
}

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (cacheable(res, false)) cache.put(req, res.clone());
    return res;
  } catch (e) {
    return (await cache.match(req)) || (await cache.match('index.html')) || (await cache.match('./')) || Response.error();
  }
}

async function staleWhileRevalidate(req, isSdk) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(req);
  if (cached && isSdk) return cached;                  // the SDK files are version-pinned: never change
  const network = fetch(req).then((res) => { if (cacheable(res, isSdk)) cache.put(req, res.clone()); return res; }).catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isSdk = url.href.startsWith(SDK_PREFIX);
  if (!sameOrigin && !isSdk) return;                   // Firestore, login, fonts, everything else: untouched
  if (req.mode === 'navigate') { event.respondWith(networkFirst(req)); return; }
  event.respondWith(staleWhileRevalidate(req, isSdk));
});

// ---- Push reminders (Firebase Cloud Messaging data messages: {title, body}) ----
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (e) { try { payload = { data: { body: event.data.text() } }; } catch (_) {} }
  const n = payload.notification || payload.data || {};
  event.waitUntil(self.registration.showNotification(n.title || 'Chit reminder', {
    body: n.body || '',
    tag: n.tag || 'chit-reminder',
    data: { url: './' }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      if (clients.openWindow) return clients.openWindow('./');
    })
  );
});
