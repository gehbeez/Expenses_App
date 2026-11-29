/* global self, caches, fetch, URL, __FILES__ */
// Service worker (EP-031). scripts/build-sw.mjs writes it to out/sw.js after `next build`,
// replacing the two placeholders with the build's file list and version. No dependency.
//
// - Install: caches every file of the static export under a cache named after this build.
// - Fetch: answers same-origin GETs from that cache (query ignored, as route data and screens
//   such as /wallets/detail/?id= use one file per path), else from the network. Nothing else
//   is cached, so the app never mixes files of two builds.
// - Update: a new build waits until the user accepts "Reload" (pwa.ts posts SKIP_WAITING); the
//   page then reloads every tab, so no old tab keeps writing to a database a newer app opened.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `ep-app-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('ep-app-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// EP-033 (ADR-043): opening a reminder focuses an open tab of the app at its record, or opens
// one. The reminder itself is shown by the page while a tab is open; this worker never schedules.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || '/';
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w && 'navigate' in w ? w.navigate(target) : w));
      return self.clients.openWindow(target);
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const key = url.pathname.endsWith('/index.html') ? url.pathname.slice(0, -10) : url.pathname;
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(request);
      } catch (error) {
        // Offline and not cached: a page request gets the app's not-found page.
        if (request.mode === 'navigate') {
          const fallback = await cache.match('/404.html');
          if (fallback) return fallback;
        }
        throw error;
      }
    }),
  );
});
