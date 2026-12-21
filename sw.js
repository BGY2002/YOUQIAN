const CACHE_NAME = 'daily-ledger-v2.5.0';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './core.js',
  './exporter.js',
  './app.js',
  './manifest.webmanifest',
  './pdf-runtime.js',
  './pdf-lib.esm.js',
  './fontkit.es.js',
  './xlsx.mjs',
  './NotoSansSC-Regular.ttf',
  './app-icon-v2-1024.png',
  './icon-512-v2.png',
  './maskable-512-v2.png',
  './icon-192-v2.png',
  './apple-touch-icon-180-v2.png',
];
const SCOPE_URL = new URL('./', self.location.href);
const NETWORK_FIRST = new Set(['', 'index.html', 'styles.css', 'core.js', 'exporter.js', 'app.js', 'manifest.webmanifest']
  .map((file) => new URL(file, SCOPE_URL).pathname));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('daily-ledger-') && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response?.ok) {
      await cache.put(request, response.clone());
      if (request.mode === 'navigate') await cache.put(new URL('./index.html', self.location.href), response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return new Response('离线资源不可用', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response?.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const networkFirstRequest = event.request.mode === 'navigate' || NETWORK_FIRST.has(url.pathname);
  event.respondWith(networkFirstRequest ? networkFirst(event.request) : cacheFirst(event.request));
});