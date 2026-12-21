const CACHE = 'pesajes-v5';
const SHELL = [
  './',
  'index.html',
  'app.js',
  'styles.css',
  'config.js',
  'parser.js',
  'manifest.webmanifest',
  'camion.png',
  'flota.js',
  'icon-192.png',
  'icon-512.png',
  'dashboard.html',
  'dashboard.js',
];
// Librerías externas que la app necesita sin señal (se guardan la primera vez).
const LIBRERIAS = ['www.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Librerías: primero caché (no cambian).
  if (LIBRERIAS.includes(url.hostname)) {
    e.respondWith(
      caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
        caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      }))
    );
    return;
  }

  // Archivos de la app: primero la red; si no hay señal, la copia guardada.
  // Firestore y Auth no pasan por aquí: Firebase maneja su propio modo sin señal.
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copia = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
