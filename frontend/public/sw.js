const CACHE_NAME = 'laketana-public-v3';
const APP_SHELL_URLS = [
  '/',
  '/manifest.json',
  '/fonts/noto-sans-ethiopic-400.woff2',
  '/fonts/noto-sans-ethiopic-700.woff2',
  '/services',
  '/destinations',
  '/vendors',
  '/about',
  '/contact'
];

function isCacheablePublicPath(pathname) {
  if (
    pathname.startsWith('/api/') ||
    pathname.includes('/documents/') ||
    pathname.includes('/vendors/me') ||
    pathname.startsWith('/admin')
  ) {
    return false;
  }
  return (
    pathname === '/' ||
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/fonts/') ||
    pathname.startsWith('/icons/') ||
    pathname === '/manifest.json' ||
    pathname === '/services' ||
    pathname === '/destinations' ||
    pathname === '/vendors' ||
    pathname === '/about' ||
    pathname === '/contact'
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('authorization')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!isCacheablePublicPath(url.pathname)) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        return response;
      });
    })
  );
});
