'use strict';
/**
 * La app hablando con el servidor por la red (fetch a …/exec), como en la vida real: para probar cortes, demoras y dos personas a la vez.
 * En la demostración no hay red de por medio; aquí la app corre con API_URL puesta y el servidor (los .gs) vive en este proceso.
 *   const { red } = require('./red');
 *   const r = await red();                                    // datos de la demostración, corridos para que hoy sea hoy
 *   const a = await r.persona({ rol: 'admin', movil: true }); // cada persona es un navegador aparte, contra el mismo servidor (adelantar: true deja que la app traiga listas por adelantado)
 *   r.falla('crearVenta', 'sinRespuesta', 2);                 // las próximas 2 veces guarda, pero la respuesta se pierde
 *   await r.cerrar();
 * Fallas: 'noSale' (se corta antes de llegar) · 'sinRespuesta' (guarda y se pierde la respuesta) · 'html' (página de error de Google, sin guardar) ·
 * 'interno' (el servidor falla: no guarda y lo dice) · 'htmlGuardado' (guarda y contesta la página de error) · 'retenida' (guarda y no contesta hasta r.soltar()) · 'antes' (espera r.soltar() y ahí sí guarda) · 'nula' (guarda y contesta que ya
 * estaba guardado, sin los datos: así responde el servidor si el primer intento quedó y su respuesta no alcanzó a quedar en memoria).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { generar } = require('./generar_demo');

const RAIZ = path.join(__dirname, '..', '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.gs': 'text/plain; charset=utf-8' };
const CORREOS = { admin: ['admin@ejemplo.com', 'Administrador'], asistente: ['asistente@ejemplo.com', 'Asistente'] };
const GOOGLE_CAIDO = '<!DOCTYPE html><html><head><title>Error</title></head><body><p>Lo sentimos, no es posible abrir el archivo en este momento.</p></body></html>';
/** El botón de Google, de mentira: al tocarlo entra window.credencial (la de quien abrió la página). */
const GSI = `(function () { var o; window.google = { accounts: { id: { initialize: function (x) { o = x; }, prompt: function () {}, disableAutoSelect: function () {},
  renderButton: function (n) { var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-google', '1'); b.textContent = 'Acceder con Google'; b.onclick = function () { o.callback({ credential: window.credencial }); }; n.appendChild(b); } } } }; })();`;

/** Corre las fechas de los datos de ejemplo para que el día en que se generaron sea hoy. */
function alDia(env) {
  const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10), dias = Math.round((Date.parse(hoy) - Date.parse('2026-12-20')) / 86400000);
  env.libro.getSheets().forEach((h) => h.datos.forEach((f, i) => { if (i) f.forEach((v, j) => { const m = typeof v === 'string' && v.match(/^(\d{4}-\d{2}-\d{2})(?=$|[ T])/); if (m) f[j] = new Date(Date.parse(m[1]) + dias * 86400000).toISOString().slice(0, 10) + v.slice(10); }); }));
  env.reloj('');
  env.ctx.reiniciarCache_();
}

/** o: {env (otro servidor ya armado), carpeta (otra copia de la app), sw: true (deja instalar la app)} */
async function red(o) {
  o = o || {};
  const env = o.env || generar(), llegaron = [], fallas = [], abiertas = [];
  if (!o.env) alDia(env);
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
  const exp = String(Math.floor(Date.now() / 1000) + 86400);
  Object.keys(CORREOS).forEach((rol) => env.token('tok-' + rol, CORREOS[rol][0], { exp }));
  let detenidas = [], carpeta = o.carpeta || RAIZ, aparatos = 0;

  const servidor = http.createServer(async (req, res) => {
    const ruta = decodeURIComponent(req.url.split('?')[0]);
    // Connection: close → una conexión nueva cada vez: en las que ya venían abiertas, el navegador repite solo la petición que se corta y la falla no se vería.
    const enviar = (tipo, cuerpo, codigo) => { res.writeHead(codigo || 200, { 'Content-Type': tipo, 'Cache-Control': r.cache || 'no-store', Connection: 'close' }); res.end(cuerpo); };
    if (ruta !== '/exec') {
      if (r.sinSitio && r.sinSitio(ruta)) { req.socket.destroy(); return; }
      if (r.demora) await new Promise((ok) => { setTimeout(ok, r.demora(ruta) || 0); });
      if (ruta === '/config.js') return enviar(TIPOS['.js'], "window.JOTA_CONFIG = { API_URL: '" + url + "exec', OAUTH_CLIENT_ID: '123-clientetest.apps.googleusercontent.com' };");
      if (ruta === '/demo-data.local.json' || (ruta === '/sw.js' && !o.sw)) return enviar('text/plain', '', 404);
      const archivo = path.join(carpeta, ruta === '/' ? 'index.html' : ruta);
      if (!archivo.startsWith(carpeta) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) return enviar('text/plain', 'no existe', 404);
      return enviar(TIPOS[path.extname(archivo)] || 'application/octet-stream', fs.readFileSync(archivo));
    }
    let txt = '';
    req.on('data', (x) => { txt += x; }).on('end', async () => {
      const q = JSON.parse(txt), f = fallas.find((x) => x.veces > 0 && x.accion.test(q.action));
      llegaron.push(q);
      if (f) f.veces--;
      const modo = f ? f.modo : '', atender = () => env.ctx.doPost({ postData: { contents: txt } }).getContent();
      if (modo === 'noSale') { req.socket.destroy(); return; }
      if (modo === 'html') return enviar(TIPOS['.html'], GOOGLE_CAIDO);
      if (modo === 'interno') return enviar(TIPOS['.json'], JSON.stringify({ ok: false, code: 'INTERNAL', error: 'Error interno del servidor: se agotó el tiempo.' }));
      const detener = () => (f.libre ? f.libre.corte : new Promise((ok) => { detenidas.push(ok); }));
      if (modo === 'antes' && await detener()) { req.socket.destroy(); return; }
      const sale = atender();
      if (modo === 'sinRespuesta') { req.socket.destroy(); return; }
      if (modo === 'htmlGuardado') return enviar(TIPOS['.html'], GOOGLE_CAIDO);
      if (modo === 'nula') return enviar(TIPOS['.json'], JSON.stringify({ ok: true, data: null, repetida: true }));
      if (modo === 'retenida') await detener();
      enviar(TIPOS['.json'], sale);
    });
  });
  await new Promise((ok) => { servidor.listen(0, '127.0.0.1', ok); });
  const url = 'http://127.0.0.1:' + servidor.address().port + '/', nav = await chromium.launch();

  const r = {
    env, url, llegaron, nav,
    /** Las próximas `veces` que llegue esa acción (texto exacto o expresión regular) falla así. */
    falla: (accion, modo, veces) => { fallas.push({ accion: accion instanceof RegExp ? accion : new RegExp('^' + accion + '$'), modo, veces: veces === undefined ? 1 : veces }); },
    sinFallas: () => { fallas.length = 0; },
    /** Contesta lo que estaba retenido, y lo que se iba a retener y no ha alcanzado a llegar (con la máquina ocupada se demora). soltar(true): lo que esperaba con 'antes' se corta sin guardar. */
    soltar: (corte) => { const l = detenidas; detenidas = []; l.forEach((f) => f(corte)); fallas.forEach((f) => { if (f.veces > 0 && /^(retenida|antes)$/.test(f.modo)) f.libre = { corte }; }); return l.length; },
    detenidas: () => detenidas.length,
    /** Publica otra versión de la app en la misma dirección. Con r.sinSitio(ruta) → bool y r.demora(ruta) → ms los archivos de la app no llegan o tardan. */
    publicar: (dir) => { carpeta = dir; },
    /** Guardados que llegaron de esa acción. */
    veces: (accion) => llegaron.filter((q) => q.action === accion).length,
    async persona(p) {
      p = p || {};
      const cx = await nav.newContext(Object.assign({ locale: 'es-CO', timezoneId: 'America/Bogota', acceptDownloads: true, serviceWorkers: o.sw ? 'allow' : 'block' },
        p.movil ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 1280, height: 900 } }));
      await cx.route(/fonts\.(googleapis|gstatic)\.com/, (x) => x.abort());
      // Lo que la app trae por adelantado gastaría las fallas y las cuentas de cada prueba: solo con adelantar: true
      if (!p.adelantar) await cx.addInitScript(() => { let api; Object.defineProperty(window, 'API', { get: () => api, set: (x) => { x.adelantar = () => {}; api = x; } }); });
      await cx.route(/accounts\.google\.com/, (x) => x.fulfill({ contentType: 'text/javascript', body: GSI }));
      const page = await cx.newPage(), errores = [];
      page.on('pageerror', (e) => errores.push('página: ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.|Failed to load resource|bad HTTP response code/.test(m.text() + m.location().url)) errores.push('consola: ' + m.text()); });
      const t = {
        page, errores, cx, url,
        /** Entra por la pantalla de ingreso, como cualquiera. */
        async entrar(rol) {
          await page.evaluate((c) => { window.credencial = c; }, 'tok-' + (rol || p.rol || 'admin'));
          await page.locator('[data-google]').click();
          await page.locator('.btn-jota').waitFor({ timeout: 12000 });
          await t.quieto();
        },
        async ir(ruta) { await page.evaluate((x) => { location.hash = '#' + x; }, ruta); await t.quieto(); },
        /** Terminó de cargar y de ponerse al día. Para mirar justo lo de antes, no lo use. Con una ventana abierta, la pantalla espera a que la cierren: ahí no se espera. Recién puesta al día, un toque en algo que se corrió no cuenta (ver `cambio` en app.js). */
        async quieto() { await page.waitForTimeout(120); await page.waitForFunction(() => !/Cargando…/.test(document.querySelector('#app').innerText) && (!document.querySelector('.actualizando') || document.querySelector('dialog[open]:not(.tapada)')), null, { timeout: 15000 }); await page.waitForTimeout(await page.evaluate(() => (/con lo último/.test((document.querySelector('.al-dia') || {}).textContent) ? 650 : 80))); },
        api: (accion, data) => page.evaluate(([a, d]) => API.llamar(a, d), [accion, data || {}]),
        /** Lo mismo desde otro aparato de esa persona: la pantalla que tiene abierta no se entera. */
        async aparte(accion, data) {
          const q = { action: accion, session: await page.evaluate(() => API.sesion().session), op: 'otro-aparato-' + (++aparatos), data: data || {} };
          const x = JSON.parse(env.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).getContent());
          if (!x.ok) throw new Error(accion + ': ' + x.error);
          return x.data;
        },
        desborda: () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
        foto: (ruta, completa) => page.screenshot({ path: ruta, fullPage: completa !== false }),
        /** Se vence su sesión en el servidor (como a las 6 horas sin usarla): lo sabe en la próxima petición. */
        async vencer() { env.ctx.CacheService.getScriptCache().remove('ses_' + await page.evaluate(() => API.sesion().session)); },
        cerrar: () => cx.close()
      };
      abiertas.push(t);
      if (p.sinEntrar) return t;
      await page.goto(url);
      await t.entrar(p.rol || 'admin');
      return t;
    },
    errores: () => abiertas.reduce((l, t) => l.concat(t.errores), []),
    async cerrar() { await nav.close(); servidor.closeAllConnections(); servidor.close(); }
  };
  return r;
}

module.exports = { red, alDia, GOOGLE_CAIDO };
