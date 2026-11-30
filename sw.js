const MODEL_CACHE = 'conversor-partitura-modelos-v1';

function isModelRequest(request) {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  return /\.(onnx|ort|bin)$/i.test(url.pathname) || /vocabulary\.json$/i.test(url.pathname);
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (!isModelRequest(event.request)) return;
  event.respondWith((async () => {
    const cache = await caches.open(MODEL_CACHE);
    const saved = await cache.match(event.request);
    if (saved) return saved;
    const response = await fetch(event.request);
    if (response.ok || response.type === 'opaque') {
      event.waitUntil(cache.put(event.request, response.clone()));
    }
    return response;
  })());
});
