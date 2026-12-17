// Service worker: app shell em cache, dados sempre tentando a rede primeiro.
const VERSION = 'instafood-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'assets/css/app.css', 'assets/js/app.js', 'assets/js/store.js', 'assets/js/parser.js', 'assets/js/smart.js',
  'assets/js/art.js', 'assets/js/icons.js', 'assets/js/md.js',
  'assets/fonts/jost.woff2', 'assets/fonts/jost-italic.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'data/recipes.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isData = url.pathname.includes('/data/');
  if (isData || e.request.mode === 'navigate' || /\.(js|css)$/.test(url.pathname)) {
    // rede primeiro (dados e código atualizados), cache como reserva offline
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
    return res;
  })));
});
