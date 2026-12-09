'use strict';
const CACHE_PREFIX = 'homeplan-os-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v1.3`;
const SHELL_FILES = [
  './', './index.html', './manifest.webmanifest',
  './icons/homeplan.svg', './icons/favicon.svg', './icons/favicon-32.png',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_FILES)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  const indexUrl = new URL('index.html', scope).href;
  const shellUrls = new Set(SHELL_FILES.map(path => new URL(path, scope).href));
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      // Keep the HTML paired with the active worker's versioned shell until the user accepts an update.
      return (await cache.match(indexUrl)) || (await cache.match(new URL('./', scope).href)) || fetch(request);
    })());
    return;
  }
  if (!shellUrls.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  })());
});
