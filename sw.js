/* Service worker de JOTA: solo guarda los archivos estáticos de la app para poder instalarla.
 * Nunca guarda respuestas de la API (son POST a otro dominio) ni los datos de demostración.
 * Estrategia: la app es una sola pieza. Al abrirla se le pregunta al sitio por todos los archivos a la vez; si llegan todos, se cambia la copia completa,
 * y si falta uno o el internet está muy lento, se abre la copia anterior completa (y app.js avisa que ya hay otra). Así nunca quedan la página nueva y los programas viejos.
 * Siempre se le pregunta al sitio si cada archivo cambió: GitHub deja que el navegador los guarde 10 minutos. */
var CACHE = 'jota_static_v29'; // el mismo número de VERSION_APP en app.js y de data-app-version en index.html
var ARCHIVOS = ['./', './index.html', './styles.css', './config.js', './util.js', './xlsx.js', './mock.js', './api.js', './scanner.js', './menu.js', './screens.js', './app.js',
  './modulos/ui.js', './modulos/cobros.js', './modulos/documentos.js', './modulos/clientes.js', './modulos/precios.js', './modulos/ventas.js', './modulos/cartera.js', './modulos/consignacion.js', './modulos/equipos.js', './modulos/conteo.js', './modulos/compras.js', './modulos/bancos.js', './modulos/gastos.js', './modulos/plan.js', './modulos/resumen.js', './modulos/inicio.js', './modulos/control.js', './modulos/cargar.js', './modulos/revisar.js', './modulos/ayuda.js',
  './sw.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'];
// Pesados: no se bajan al instalar, se guardan la primera vez que se usan
var AL_USAR = ['./vendor/zxing/zxing-reader.js', './vendor/zxing/zxing_reader.wasm', './vendor/jspdf/jspdf.umd.min.js', './vendor/jspdf/jspdf.plugin.autotable.min.js'];
/** Con internet malo no se deja esperando a la persona: pasado este tiempo se usa la copia que ya está en el celular. */
var ESPERA_MS = 4000;

/** Del sitio, siempre preguntando si cambió. Completo: si se corta a la mitad, falla. */
function traer(direccion, modo) {
  return fetch(direccion, { cache: modo || 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error(direccion);
    return r.blob().then(function (b) { // con "no-cache" la pestaña tampoco reutiliza lo que tiene en memoria
      var enc = new Headers(r.headers);
      enc.set('Cache-Control', 'no-cache');
      return new Response(b, { status: r.status, statusText: r.statusText, headers: enc });
    });
  });
}
/** La versión que dice un archivo por dentro. 0: no la dice, porque es de antes o porque contestó otra cosa (una red wifi que pide ingresar). */
function versionDe(r, donde) { return r.clone().text().then(function (t) { return +(t.match(donde) || [0, 0])[1]; }); }
/**
 * Todos los archivos o ninguno. Recién publicada otra versión, el sitio puede contestar un rato con archivos de la anterior, o de las dos: esos no se guardan.
 * La página quedaría mezclada, o siendo la vieja, y "Actualizar" (app.js) no encontraría nada nuevo que bajar.
 */
function traerTodo(modo) {
  return Promise.all(ARCHIVOS.map(function (a) { return traer(a, modo); })).then(function (l) {
    return Promise.all([versionDe(l[ARCHIVOS.indexOf('./')], /data-app-version="(\d+)"/), versionDe(l[ARCHIVOS.indexOf('./app.js')], /VERSION_APP = (\d+)/)]).then(function (v) {
      if (v[0] !== v[1] || v[1] < +CACHE.match(/\d+$/)[0]) throw new Error('El sitio contestó con la versión ' + v.join(' y la '));
      return l;
    });
  });
}
function guardar(l) { return caches.open(CACHE).then(function (c) { return Promise.all(l.map(function (r, i) { return c.put(ARCHIVOS[i], r); })); }); }

self.addEventListener('install', function (e) {
  e.waitUntil(traerTodo('reload').then(guardar).then(function () { return self.skipWaiting(); }));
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
  if (url.origin !== self.location.origin || url.search === '?publicado') return; // así pregunta la app abierta si ya hay otra versión
  var ruta = './' + url.pathname.slice(new URL(self.registration.scope).pathname.length);
  function copia() { return caches.match(ruta, { cacheName: CACHE }); } // solo en la suya: si quedara una de otra versión, saldría ella
  function espera() { return new Promise(function (listo) { setTimeout(listo, ESPERA_MS); }); }
  if (AL_USAR.indexOf(ruta) >= 0) {
    // Sin internet o con el sitio pegado sirve la copia de la última vez que se usó; si nunca se ha usado, toca esperar a que baje
    var baja = traer(req.url).then(function (r) { var otra = r.clone(); return caches.open(CACHE).then(function (c) { return c.put(ruta, otra); }).then(function () { return r; }); });
    e.respondWith(Promise.race([baja, espera()]).catch(function () { /* no llegó: la copia */ }).then(function (r) { return r || copia(); }).then(function (r) { return r || baja; }));
    return;
  }
  if (ARCHIVOS.indexOf(ruta) < 0) return; // demo-data*.json y todo lo demás: directo a la red
  // Al abrir la página se pone al día la copia (si se puede, y antes de contestar); los demás archivos salen todos de esa misma copia.
  var alDia = req.mode !== 'navigate' ? Promise.resolve() : Promise.race([traerTodo(), espera()])
    .then(function (l) { return l && guardar(l); }).catch(function () { /* sin internet, o faltó alguno: queda la copia de antes, completa */ });
  e.respondWith(alDia.then(copia).then(function (r) { return r || fetch(req.url, { cache: 'no-cache' }); }));
});
