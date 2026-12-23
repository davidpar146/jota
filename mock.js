/* Modo demostración (API_URL vacío): ejecuta en el navegador el MISMO código del servidor
 * (apps-script/dist/JOTA_servidor.gs) sobre hojas en memoria con datos ficticios (demo-data.json).
 * Así la demostración se comporta igual que el sistema real y no hay que repetir la lógica.
 * El estado queda en sessionStorage ("jota_demo_estado") para sobrevivir a una recarga. */
(function () {
  'use strict';

  var CORREOS = { admin: 'admin@ejemplo.com', asistente: 'asistente@ejemplo.com' };
  var CLAVE = 'jota_demo_estado';
  var SESIONES = 'jota_demo_sesiones';
  var CLIENTE_DEMO = '000-demostracion.apps.googleusercontent.com'; // ficticio: solo para que el ingreso simulado pase la misma revisión
  var servidor = null, sim = null, origen = '', cargaPromesa = null, escriturasGuardadas = 0;

  function traer(url, tipo) {
    return fetch(url, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(url); return r[tipo](); });
  }
  function cargarScript(src) {
    return new Promise(function (resolve, reject) {
      if (window.JotaSimulador) { resolve(); return; }
      var s = document.createElement('script');
      s.src = src; s.onload = function () { resolve(); }; s.onerror = function () { reject(new Error('No se pudo cargar ' + src)); };
      document.head.appendChild(s);
    });
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'demo-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  /** Ingreso de demostración: el token "demo:admin" o "demo:asistente" equivale al de Google. */
  function lector(url) {
    var m = String(url).match(/id_token=demo%3A(\w+)|id_token=demo:(\w+)/), rol = m && (m[1] || m[2]);
    if (rol && CORREOS[rol]) return { code: 200, body: { aud: CLIENTE_DEMO, iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 3600), email: CORREOS[rol], email_verified: 'true' } };
    return { code: 503, body: '' };
  }

  function guardarCelda(v) { return Object.prototype.toString.call(v) === '[object Date]' ? { $f: v.getTime() } : v; }
  function leerCelda(v) { return v && typeof v === 'object' && v.$f !== undefined ? new Date(v.$f) : v; }

  function montar(hojas, textos) {
    Object.keys(hojas).forEach(function (n) {
      var h = sim.libro.insertSheet(n);
      h.datos = hojas[n].map(function (f) { return f.map(leerCelda); });
      (h.datos[0] || []).forEach(function (enc, j) { if (textos(enc)) h.colTexto.add(j + 1); });
    });
  }
  function totalEscrituras() { return sim.libro.getSheets().reduce(function (a, h) { return a + h.escrituras; }, 0); }
  function guardar() {
    var e = totalEscrituras();
    try {
      sessionStorage.setItem(SESIONES, JSON.stringify(Array.from(sim.cache.entries()).filter(function (x) { return x[0].indexOf('op_') !== 0; })));
      if (e === escriturasGuardadas) return;
      var hojas = {};
      sim.libro.getSheets().forEach(function (h) { hojas[h.nombre] = h.datos.map(function (f) { return Array.from(f, function (v) { return guardarCelda(v === undefined ? '' : v); }); }); });
      sessionStorage.setItem(CLAVE, JSON.stringify({ origen: origen, hojas: hojas }));
      escriturasGuardadas = e;
    } catch (x) { /* sin espacio: la demostración sigue en memoria */ }
  }

  /** Corre todas las fechas para que los datos de ejemplo siempre parezcan de estos días. */
  function correrFechas(hojas, generado) {
    var hoy = U.hoyISO().split('-'), g = String(generado || '').split('-');
    if (g.length !== 3) return hojas;
    var dias = Math.round((Date.UTC(+hoy[0], +hoy[1] - 1, +hoy[2]) - Date.UTC(+g[0], +g[1] - 1, +g[2])) / 86400000);
    if (!dias) return hojas;
    var meses = (hoy[0] - g[0]) * 12 + (hoy[1] - g[1]); // los meses sueltos (columna "periodo", '2026-12') se corren de mes en mes
    Object.keys(hojas).forEach(function (n) {
      hojas[n].forEach(function (f, i) {
        if (!i) return;
        f.forEach(function (v, j) {
          var m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})-(\d{2})(?=$|[ T])/);
          if (m) f[j] = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) + dias * 86400000).toISOString().slice(0, 10) + v.slice(10);
          else if (hojas[n][0][j] === 'periodo' && /^\d{4}-\d{2}$/.test(v)) f[j] = new Date(Date.UTC(+v.slice(0, 4), +v.slice(5) - 1 + meses, 1)).toISOString().slice(0, 7);
        });
      });
    });
    return hojas;
  }

  function cargar() {
    if (cargaPromesa) return cargaPromesa;
    // demo-data.local.json (datos propios, nunca se publica) solo se intenta en el propio computador.
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    var previo = null;
    try { previo = JSON.parse(sessionStorage.getItem(CLAVE) || 'null'); } catch (e) { previo = null; }
    cargaPromesa = Promise.all([
      cargarScript('simulador.js'),
      traer('apps-script/dist/JOTA_servidor.gs', 'text'),
      previo ? null : (local ? traer('demo-data.local.json', 'json').then(function (d) { if (!d.hojas) throw new Error('formato viejo'); return d; }) : Promise.reject()).catch(function () { return traer('demo-data.json', 'json'); })
    ]).then(function (r) {
      sim = JotaSimulador.crearServicios({ uuid: uuid, lector: lector, alError: function (e) { console.error(e); } });
      var nombres = Object.keys(sim.servicios);
      var fabrica = new Function(nombres.join(','), r[1] + '\n;return { doPost: doPost, setup: setup, esColumnaTexto_: esColumnaTexto_, fijarParametro_: fijarParametro_, conLock_: conLock_, ahoraISO_: ahoraISO_, parametros_: parametros_ };');
      servidor = fabrica.apply(null, nombres.map(function (n) { return sim.servicios[n]; }));
      if (previo) {
        origen = previo.origen || '';
        montar(previo.hojas, servidor.esColumnaTexto_);
        try { JSON.parse(sessionStorage.getItem(SESIONES) || '[]').forEach(function (x) { sim.cache.set(x[0], x[1]); }); } catch (e) { /* vuelve a entrar */ }
      } else {
        origen = r[2]._nota || '';
        montar(correrFechas(r[2].hojas || {}, r[2].generado), servidor.esColumnaTexto_);
        servidor.setup();
        servidor.conLock_(function () {
          servidor.fijarParametro_('oauth_client_id', CLIENTE_DEMO);
          if (!servidor.parametros_().tasa_auto) servidor.fijarParametro_('tasa_auto', 3650);
          servidor.fijarParametro_('tasa_auto_fuente', 'Tasa de ejemplo');
        });
      }
      servidor.conLock_(function () { servidor.fijarParametro_('tasa_auto_fecha', servidor.ahoraISO_()); });
      guardar();
    });
    cargaPromesa.catch(function () { cargaPromesa = null; });
    return cargaPromesa;
  }

  function reiniciar() {
    try { sessionStorage.removeItem(CLAVE); sessionStorage.removeItem(SESIONES); } catch (e) { /* nada */ }
    servidor = null; sim = null; origen = ''; cargaPromesa = null; escriturasGuardadas = 0;
    return cargar();
  }

  /** Mismo contrato que el servidor: recibe {action, session, data, op} y resuelve {ok, data|error, code}. */
  function handle(cuerpo) {
    return cargar().then(function () {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var res;
          sim.cache.delete('ingresos_dudosos'); // aquí nadie viene de afuera, y esta caché no se vence
          try { res = JSON.parse(servidor.doPost({ postData: { contents: JSON.stringify(cuerpo) } }).getContent()); }
          catch (e) { console.error(e); res = { ok: false, code: 'INTERNAL', error: 'Error en la demostración: ' + e.message }; }
          guardar();
          resolve(res);
        }, 40);
      });
    }, function (e) { return { ok: false, code: 'INTERNAL', error: 'No se pudieron cargar los datos de demostración: ' + e.message }; });
  }

  window.JotaMock = { handle: handle, cargar: cargar, reiniciar: reiniciar, origen: function () { return origen; } };
})();
