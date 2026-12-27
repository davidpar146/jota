'use strict';
/**
 * Ayuda para probar pantallas con Playwright en modo demostración.
 *   const { abrir } = require('./navegador');
 *   const t = await abrir({ rol: 'admin', movil: false });
 *   await t.ir('ventas/nueva'); await t.page.click('...'); await t.foto('/ruta.png'); await t.cerrar();
 * t.errores junta los errores de consola y de página: deben quedar vacíos.
 */
const { chromium } = require('playwright');
const { iniciar } = require('./servidor_demo');

async function abrir(opts) {
  opts = opts || {};
  const srv = await iniciar(0);
  const nav = await chromium.launch();
  const cx = await nav.newContext(opts.movil ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, locale: 'es-CO', timezoneId: 'America/Bogota', acceptDownloads: true }
    : { viewport: { width: 1280, height: 900 }, locale: 'es-CO', timezoneId: 'America/Bogota', acceptDownloads: true });
  await cx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await cx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('página: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.|ERR_FAILED|demo-data\.local|404|bad HTTP response code/.test(m.text() + m.location().url)) errores.push('consola: ' + m.text()); });
  const t = {
    page, errores, url: srv.url,
    async entrar(rol) {
      await page.goto(srv.url);
      await page.click('[data-entrar="' + rol + '"]');
      await page.waitForSelector('.btn-jota', { timeout: 12000 }).catch(async () => { throw new Error('No entró: ' + (await page.evaluate(() => document.querySelector('#app').innerText)).slice(0, 400) + ' | ' + errores.join(' | ')); });
      await t.quieto();
    },
    /** Abre una pantalla por su ruta de menú ("ventas/nueva?x=1") y espera a que cargue. */
    async ir(ruta) { await page.evaluate((r) => { location.hash = '#' + r; }, ruta); await t.quieto(); },
    /** Terminó de cargar y de ponerse al día (con una ventana abierta, la pantalla espera a que la cierren). */
    async quieto() { await page.waitForTimeout(150); await page.waitForFunction(() => !/Cargando…/.test(document.querySelector('#app').innerText) && (!document.querySelector('.actualizando') || document.querySelector('dialog[open]:not(.tapada)')), null, { timeout: 15000 }); await page.waitForTimeout(120); },
    /** Llama una acción del servidor con la sesión abierta. */
    api: (accion, data) => page.evaluate(([a, d]) => API.llamar(a, d), [accion, data || {}]),
    /** ¿La página se sale a lo ancho? (en celular no debe pasar) */
    desborda: () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
    foto: (ruta, completa) => page.screenshot({ path: ruta, fullPage: completa !== false }),
    async cerrar() { await nav.close(); srv.cerrar(); }
  };
  await t.entrar(opts.rol || 'admin');
  return t;
}

module.exports = { abrir };
