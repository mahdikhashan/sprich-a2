// Network first, cached copy when offline. Only the app's own files are cached.
const CACHE = 'sprich-a2-v41';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'audio.js', 'voices.js', 'piper.js', 'piper-worker.js', 'vendor/piper/ort.wasm.min.js', 'vendor/piper/phonemize.js', 'usage.js', 'install.js', 'script.js', 'analytics.js', 'prompt.js', 'samples.json',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icons.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('sprich-a2-') && k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request)),
  );
});
