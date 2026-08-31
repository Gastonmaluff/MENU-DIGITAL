const IMAGE_LOAD_TIMEOUT_MS = 12000;
const CACHE_WRITE_TIMEOUT_MS = 30000;
const MENU_RUNTIME_CACHE = 'nirvana-runtime-v5';

const decodedImageUrls = new Set();
const imageLoadsInFlight = new Map();
const retainedImages = new Set();

const withTimeout = (promise, timeoutMs) =>
  new Promise((resolve) => {
    const settle = () => {
      window.clearTimeout(timeoutId);
      resolve();
    };
    const timeoutId = window.setTimeout(settle, timeoutMs);
    promise.then(settle, settle);
  });

const storeAssetForOfflineUse = async (url) => {
  if (!('caches' in window) || !window.isSecureContext) return;

  const cache = await window.caches.open(MENU_RUNTIME_CACHE);
  const assetUrl = new URL(url, window.location.href);
  const isSameOrigin = assetUrl.origin === window.location.origin;
  const request = new Request(assetUrl, {
    cache: 'force-cache',
    credentials: isSameOrigin ? 'same-origin' : 'omit',
    mode: isSameOrigin ? 'same-origin' : 'no-cors',
  });
  const cachedResponse = await cache.match(request);
  if (cachedResponse) return;

  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    await cache.put(request, response.clone());
  }
};

const loadAndDecodeImage = (url) =>
  new Promise((resolve) => {
    const image = new Image();
    let settled = false;

    const settle = async () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      image.onload = null;
      image.onerror = null;

      if (image.complete && image.naturalWidth > 0 && typeof image.decode === 'function') {
        await image.decode().catch(() => undefined);
      }

      retainedImages.delete(image);
      resolve();
    };

    const timeoutId = window.setTimeout(settle, IMAGE_LOAD_TIMEOUT_MS);
    retainedImages.add(image);
    image.decoding = 'async';
    image.onload = settle;
    image.onerror = settle;
    image.src = url;
  });

const preloadImage = (url) => {
  if (decodedImageUrls.has(url)) return Promise.resolve();
  if (imageLoadsInFlight.has(url)) return imageLoadsInFlight.get(url);

  const preload = Promise.all([
    loadAndDecodeImage(url),
    withTimeout(storeAssetForOfflineUse(url), CACHE_WRITE_TIMEOUT_MS),
  ])
    .catch(() => undefined)
    .finally(() => {
      decodedImageUrls.add(url);
      imageLoadsInFlight.delete(url);
    });

  imageLoadsInFlight.set(url, preload);
  return preload;
};

export const preloadMenuImages = async (urls, onProgress) => {
  const uniqueUrls = [...new Set(urls.filter(Boolean))];
  const total = uniqueUrls.length;
  let completed = 0;

  onProgress?.({ completed, total });
  if (total === 0) return;

  await Promise.all(
    uniqueUrls.map((url) =>
      preloadImage(url).finally(() => {
        completed += 1;
        onProgress?.({ completed, total });
      }),
    ),
  );
};
