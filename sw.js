/* Service worker de JOTA: solo guarda los archivos estáticos de la app para poder instalarla.
 * Nunca guarda respuestas de la API (son POST a otro dominio) ni los datos de demostración.
 * Estrategia: primero la red (internet es obligatorio); la caché solo cubre un corte breve. */
var CACHE = 'jota_static_v10';
var ARCHIVOS = ['./', './index.html', './styles.css', './config.js', './util.js', './xlsx.js', './mock.js', './api.js', './scanner.js', './menu.js', './screens.js', './app.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  // Solo borra cachés propias (prefijo jota_): el dominio lo comparten otras apps.
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('jota_') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var ruta = './' + url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (ruta === './') ruta = './';
  if (ARCHIVOS.indexOf(ruta) < 0) return; // demo-data*.json y todo lo demás: directo a la red
  e.respondWith(fetch(req).then(function (r) {
    if (r.ok) { var copia = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, copia); }); }
    return r;
  }).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
});
