const APP_CACHE = 'nirvana-app-v5';
const RUNTIME_CACHE = 'nirvana-runtime-v5';
const CACHE_PREFIXES = ['nirvana-app-', 'nirvana-runtime-'];
const SCOPE_URL = new URL('./', self.location.href);
const INDEX_URL = new URL('index.html', SCOPE_URL);

const cacheResponse = async (cache, request, response) => {
  if (response.ok || response.type === 'opaque') {
    await cache.put(request, response.clone());
  }
  return response;
};

const cacheAppShell = async () => {
  const cache = await caches.open(APP_CACHE);
  const response = await fetch(SCOPE_URL, { cache: 'reload' });
  if (!response.ok) return;

  await Promise.all([
    cache.put(SCOPE_URL, response.clone()),
    cache.put(INDEX_URL, response.clone()),
  ]);

  const html = await response.text();
  const assetPaths = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => new URL(match[1], SCOPE_URL))
    .filter((url) => url.origin === self.location.origin);

  await Promise.allSettled(
    assetPaths.map(async (url) => {
      const assetResponse = await fetch(url, { cache: 'reload' });
      await cacheResponse(cache, url, assetResponse);
    }),
  );
};

self.addEventListener('install', (event) => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter(
              (cacheName) =>
                CACHE_PREFIXES.some((prefix) => cacheName.startsWith(prefix)) &&
                ![APP_CACHE, RUNTIME_CACHE].includes(cacheName),
            )
            .map((cacheName) => caches.delete(cacheName)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const networkFirstNavigation = async (request) => {
  const cache = await caches.open(APP_CACHE);
  try {
    const response = await fetch(request);
    await cacheResponse(cache, SCOPE_URL, response).catch(() => undefined);
    return response;
  } catch {
    return (
      (await cache.match(request, { ignoreSearch: true })) ||
      (await cache.match(SCOPE_URL)) ||
      (await cache.match(INDEX_URL))
    );
  }
};

const cacheFirstResource = async (request) => {
  const cache = await caches.open(RUNTIME_CACHE);
  const cachedResponse = await caches.match(request.url, { ignoreVary: true });
  if (cachedResponse) return cachedResponse;

  const response = await fetch(request);
  await cacheResponse(cache, request, response).catch(() => undefined);
  return response;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  const url = new URL(request.url);
  const isImage = request.destination === 'image';
  const isLocalMenuResource =
    url.origin === self.location.origin && url.pathname.startsWith(SCOPE_URL.pathname);

  if (isImage || isLocalMenuResource) {
    event.respondWith(cacheFirstResource(request));
  }
});
