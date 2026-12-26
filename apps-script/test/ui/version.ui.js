'use strict';
/**
 * La página abierta ya no es la versión publicada: lo dice, se actualiza aunque el internet esté lento y no se pierde lo que se estaba haciendo.
 * La app le habla al servidor por la red (../red.js) y, donde hace falta, con el sw.js de verdad.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { red } = require('../red');

const RAIZ = path.join(__dirname, '..', '..', '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const ESTA = +leer('app.js').match(/VERSION_APP = (\d+)/)[1];
const AYUDA = 'Cómo se hace cada cosa, en pocos pasos';
const lento = (x) => (x === '/menu.js' ? 4600 : 0); // uno solo que se demore más de lo que espera sw.js: sale la copia de la vez pasada

/** Va en la página en lugar de app.js. Con sessionStorage.esperar lo pide apenas la única copia guardada es la de la versión n: justo cuando terminó de bajar. */
function enMedio(n) {
  function pedir() { document.body.appendChild(document.createElement('script')).src = 'app.js'; }
  if (!sessionStorage.esperar) { pedir(); return; }
  var reloj = setInterval(function () { caches.keys().then(function (l) { if (reloj && l.join() === 'jota_static_v' + n) { clearInterval(reloj); reloj = 0; pedir(); } }); }, 100);
}

module.exports = async ({ assert, foto }) => {
  const abiertas = [], carpetas = [];
  const nueva = async (o) => { const r = await red(o); abiertas.push(r); return r; };
  try {
    await Promise.all([avisa(), copiaVieja(), bajoSola(), mezclada(), sigueMezclada(), enlace()]);
    await soloLaSuya();
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); carpetas.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); }

  /** Con el sw.js de verdad y la versión de hoy ya guardada en el navegador. publicar(n): deja en el sitio la versión n, que en Ayuda dice cuál es. Con lenta, su página puede esperar a que baje la que sigue (ver enMedio). */
  async function conCopia(o) {
    const r = await nueva({ sw: true }), a = await r.persona(o), p = a.page, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jota-')); carpetas.push(dir); p.setDefaultTimeout(20000);
    fs.cpSync(RAIZ, dir, { recursive: true, filter: (f) => !/[\\/](\.git|test|docs|vendor)$/.test(f) });
    const escribir = (f, cambios) => fs.writeFileSync(path.join(dir, f), cambios.reduce((t, [x, y]) => { assert.equal(t.split(x).length, 2, f + ': ' + x); return t.replace(x, y); }, leer(f)));
    const t = {
      r, a, p, aviso: p.locator('[data-version]'), ventana: p.locator('dialog[open]'), actualizar: () => t.aviso.getByRole('button', { name: 'Actualizar' }).click(),
      publicar: (n, lenta) => { escribir('index.html', [['data-app-version="' + ESTA + '"', 'data-app-version="' + n + '"'], ['<script src="app.js"></script>', lenta ? '<script>(' + enMedio + ')(' + (n + 1) + ');</script>' : '<script src="app.js"></script>']]); escribir('sw.js', [['jota_static_v' + ESTA, 'jota_static_v' + n]]); escribir('app.js', [['VERSION_APP = ' + ESTA, 'VERSION_APP = ' + n], [AYUDA, 'Esta es la versión ' + n]]); r.publicar(dir); },
      /** Está en Ayuda y es la versión n. */
      es: (n) => p.locator('.subtitulo', { hasText: n === ESTA ? AYUDA : 'Esta es la versión ' + n }).waitFor(),
      /** Espera a que la única copia guardada sea la de la versión n, completa. */
      async guardada(n) {
        for (let i = 0; i < 80; i++) {
          const x = await p.evaluate(async () => { const l = await caches.keys(); return [l.join(), l.length ? (await (await caches.open(l[0])).keys()).length : 0]; });
          if (x[0] === 'jota_static_v' + n && x[1] > 30) return p.waitForTimeout(300);
          await p.waitForTimeout(250);
        }
        throw new Error('no quedó guardada la ' + n);
      }
    };
    await t.guardada(ESTA); await a.ir('inicio/ayuda'); await t.es(ESTA); assert.equal(await t.aviso.count(), 0);
    return t;
  }

  /** Si junto a la copia de hoy quedó guardada la de otra versión, JOTA abre la de hoy: el navegador, si no se le dice en cuál buscar, entrega la primera que se guardó. */
  async function soloLaSuya() {
    const r = await nueva({ sw: true }), a = await r.persona({ rol: 'asistente' }), p = a.page; await p.waitForFunction(() => navigator.serviceWorker.controller);
    await p.evaluate(async (n) => { for (const k of await caches.keys()) await caches.delete(k); await (await caches.open('jota_static_v' + n)).put('./', new Response('la de antes', { headers: { 'Content-Type': 'text/html' } })); }, ESTA - 1);
    await p.reload(); await p.locator('.btn-jota').waitFor({ timeout: 15000 });
  }

  /** Lo dice apenas abre o al rato de publicada, en cualquier pantalla; antes de abrir la nueva pregunta si hay algo a medio hacer, y con la vieja no lee un Excel. */
  async function avisa() {
    const r = await nueva(), a = await r.persona({ sinEntrar: true, movil: true }), p = a.page, aviso = p.locator('[data-version]'), v = p.locator('dialog[open]'), pasan = async (min) => { await p.clock.fastForward(min * 60000 + 1000); await p.waitForTimeout(250); }; let publicada = ESTA;
    const sitio = (cx) => cx.route(/\/sw\.js\?publicado$/, (x) => (publicada ? x.fulfill({ contentType: 'text/javascript', body: "var CACHE = 'jota_static_v" + publicada + "';" }) : x.abort()));
    p.setDefaultTimeout(12000); await sitio(a.cx); await p.clock.install(); await p.goto(r.url); await a.entrar('asistente');
    assert.equal(await aviso.count(), 0, 'es la misma'); publicada = ESTA - 1; await pasan(6); assert.equal(await aviso.count(), 0, 'recién publicada, el sitio puede contestar un rato con la de antes');
    publicada = 0; await pasan(6); assert.equal(await aviso.count(), 0, 'sin internet no dice nada');
    publicada = ESTA + 1; await pasan(1); await aviso.waitFor(); await a.ir('ventas/nueva'); assert.equal(await aviso.count(), 1); assert.equal(await a.desborda(), false); await foto(a, 'aviso');
    // con algo a medio hacer pregunta antes de abrirla; si dice que no, sigue ahí y protegido
    const caja = p.locator('main tbody input[type=checkbox]'), marcados = () => p.locator('main tbody input[type=checkbox]:checked').count(), actualizar = () => aviso.getByRole('button', { name: 'Actualizar' }).click();
    await p.evaluate(() => { window.vieja = true; }); await a.ir('inventario/trasladar'); await caja.nth(0).check(); await caja.nth(1).check();
    for (let i = 0; i < 2; i++) { await actualizar(); await v.getByText('Hay cambios sin guardar').waitFor(); await v.getByRole('button', { name: 'Cancelar' }).click(); assert.deepEqual([await v.count(), await marcados(), await p.evaluate(() => window.vieja)], [0, 2, true]); await p.waitForTimeout(450); }
    // el navegador se queda esperando al sitio: al minuto dice qué más hacer, y si la cierra sigue donde iba
    await p.evaluate(() => { const s = navigator.serviceWorker; s.antes = s.getRegistration; s.getRegistration = () => Promise.resolve({ update: () => new Promise(() => {}) }); });
    await actualizar(); await v.getByText('Bajando la versión nueva').waitFor(); await pasan(1); await v.getByText('Todavía no termina de bajar').waitFor(); assert.equal(await a.desborda(), false); await foto(a, 'demorada');
    await v.getByRole('button', { name: 'Seguir con la anterior' }).click(); assert.deepEqual([await v.count(), await marcados()], [0, 2]); await p.evaluate(() => { navigator.serviceWorker.getRegistration = navigator.serviceWorker.antes; }); await p.waitForTimeout(450);
    // si se supo con la sesión vencida, también está al volver a lo que estaba haciendo
    await p.evaluate(() => { document.querySelector('[data-version]').remove(); }); await a.vencer(); await a.api('listarBodegas').catch(() => {}); await p.locator('[data-google]').waitFor(); await a.entrar('asistente'); assert.equal(await marcados(), 2); await aviso.waitFor();
    await actualizar(); await v.getByRole('button', { name: 'Salir sin guardar' }).click(); await p.waitForFunction(() => !window.vieja);
    await aviso.waitFor(); await a.quieto(); // el sitio sigue diciendo que hay otra: se sabe apenas abre, sin esperar

    // no lee un Excel con la página de antes: no conoce las hojas nuevas y diría que el archivo está malo
    const b = await r.persona({ sinEntrar: true }), q = b.page, subir = () => q.setInputFiles('input[type=file]', { name: 'datos.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('no es un Excel') });
    publicada = ESTA; q.setDefaultTimeout(12000); await sitio(b.cx); await q.goto(r.url); await b.entrar('admin'); await b.ir('control/cargar');
    await subir(); await q.locator('main .aviso.error').waitFor(); assert.doesNotMatch(await q.locator('main .aviso.error').innerText(), /versión anterior/); assert.equal(await q.locator('[data-version]').count(), 0);
    publicada = ESTA + 1; await q.setViewportSize({ width: 375, height: 553 }); await subir(); await q.getByText('Esta página es de la versión anterior de JOTA').waitFor(); await q.waitForTimeout(200); assert.deepEqual([await q.locator('[data-version]').count(), r.veces('cargarDatos')], [1, 0]);
    assert.ok(await q.evaluate(() => ['[data-version] button', 'main .aviso.error'].every((x) => { const c = document.querySelector(x).getBoundingClientRect(); return c.top >= 0 && c.bottom <= innerHeight; })), 'en un celular pequeño se ven los dos: qué pasa y el botón'); await foto(b, 'excel'); await q.setViewportSize({ width: 1280, height: 900 });

    // cerró la ventana sin esperar a que guardara y tocó Actualizar: primero termina. Si no quedó, vuelve la ventana con lo escrito, y nada la tapa ni la borra
    const w = q.locator('dialog[open]').last(), guardando = async (falla) => {
      await b.ir('finanzas/bancos'); await q.locator('[data-accion="entro"]').first().click(); await w.locator('.num-caja input').first().fill('361000'); await w.getByRole('button', { name: 'Aporte del socio' }).click();
      r.falla('registrarMovimiento', 'antes'); if (falla) r.falla('registrarMovimiento', 'noSale'); await w.getByRole('button', { name: 'Guardar entrada' }).click(); await w.getByText('Guardando…').waitFor(); await w.locator('.dlg-cab button').click();
      await q.evaluate(() => { window.vieja = true; }); await q.locator('[data-version]').getByRole('button', { name: 'Actualizar' }).click(); await q.getByText('Todavía se está guardando lo que estaba haciendo').waitFor(); assert.equal(await q.locator('dialog[open]').count(), 0); r.soltar(falla);
    }, entraron = () => r.env.filas('movimientos_caja').filter((m) => Number(m.monto) === 361000).length;
    await guardando(true); await w.locator('.aviso.error').waitFor(); await q.waitForTimeout(300);
    assert.deepEqual([await q.locator('dialog[open]').count(), await w.locator('.num-caja input').first().inputValue(), await q.evaluate(() => window.vieja), entraron()], [1, '361.000', true, 0]); await foto(b, 'no-quedo'); await w.locator('.dlg-cab button').click(); await q.waitForTimeout(450);
    await guardando(false); await q.getByText('Entraron $ 361.000').waitFor(); assert.deepEqual([entraron(), await q.evaluate(() => window.vieja)], [1, true]);
    await q.locator('[data-version]').getByRole('button', { name: 'Actualizar' }).click(); await q.waitForFunction(() => !window.vieja); await q.locator('[data-version]').waitFor();
  }

  /** Con el internet lento la app abre con la copia de la vez pasada: lo dice apenas abre, y Actualizar espera a que la nueva baje completa, por lenta que esté. */
  async function copiaVieja() {
    const t = await conCopia({ rol: 'asistente', movil: true }), { r, a, ventana } = t;
    t.publicar(ESTA + 1); r.demora = lento; await t.p.reload(); await t.es(ESTA); await t.aviso.waitFor(); await foto(a, 'copia-vieja');
    r.sinSitio = (x) => x === '/menu.js'; await t.actualizar(); await ventana.getByText('No se pudo bajar la versión nueva').waitFor(); await ventana.getByText('oprima Ctrl + F5.').waitFor(); await foto(a, 'no-bajo');
    for (const [nav, teclas] of [['Chrome/143.0 Safari/537.36', 'Cmd + Shift + R'], ['Version/26.0 Safari/605.1.15', 'Cmd + Option + R']]) { // en un Mac las teclas son otras
      await ventana.getByRole('button', { name: 'Seguir con la anterior' }).click(); assert.equal(await ventana.count(), 0); await t.es(ESTA); await t.p.evaluate((n) => Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' + n }), nav);
      await t.actualizar(); await ventana.getByText('oprima ' + teclas + '.').waitFor();
    }
    r.sinSitio = null; await ventana.getByRole('button', { name: 'Intentar de nuevo' }).click(); await ventana.getByText('Bajando la versión nueva').waitFor(); await foto(a, 'bajando');
    await t.es(ESTA + 1); await a.quieto(); assert.deepEqual([await t.aviso.count(), await t.p.evaluate(() => caches.keys())], [0, ['jota_static_v' + (ESTA + 1)]]);
  }

  /** Recargó, y la nueva terminó de bajar mientras la página abría: la página es la de antes, y de la mitad en adelante los programas son los nuevos. Se abre otra vez, completa. */
  async function mezclada() {
    const t = await conCopia({ rol: 'asistente' }), { r, p } = t, van = [], app = () => p.evaluate(() => document.documentElement.getAttribute('data-app-version'));
    const baja = () => p.evaluate(async () => { const g = await navigator.serviceWorker.getRegistration(); await g.update(); return !!g.installing; });
    t.publicar(ESTA + 1, true); await p.reload(); await baja(); await t.guardada(ESTA + 1); await t.es(ESTA + 1); await p.evaluate(() => { sessionStorage.esperar = 1; });
    t.publicar(ESTA + 2); r.demora = lento; assert.equal(await baja(), true); p.on('framenavigated', () => van.push(1)); await p.reload(); await t.es(ESTA + 2);
    assert.deepEqual([van.length, await app(), await t.aviso.count()], [2, String(ESTA + 2), 0]);
  }
  /** Si aun así sigue saliendo mezclada, no se queda recargando; y cuando ya sale bien, queda lista para la próxima. */
  async function sigueMezclada() {
    const r = await nueva(), a = await r.persona({ sinEntrar: true, rol: 'asistente' }), p = a.page; let van = 0, malas = 1; p.setDefaultTimeout(12000);
    await p.route(r.url, async (x) => { const y = await x.fetch(); await x.fulfill({ response: y, body: (await y.text()).replace(/ data-app-version="\d+"/, van++ < malas ? '' : '$&') }); });
    const abrir = async (n) => { malas = n; van = 0; await p.goto('about:blank'); await p.goto(r.url).catch(() => {}); await p.locator('[data-google], .btn-jota').first().waitFor(); await p.waitForTimeout(200); return van; }, anotado = () => p.evaluate(() => sessionStorage.getItem('jota_mezclada'));
    assert.deepEqual([await abrir(1), await anotado()], [2, null]); await a.entrar('asistente'); await a.ir('inventario/general');
    assert.deepEqual([await abrir(99), await abrir(99), await anotado()], [2, 1, '1'], 'si el sitio sigue así no se queda recargando'); await a.quieto(); assert.ok(await p.locator('.btn-jota').count());
    assert.deepEqual([await abrir(0), await anotado(), await abrir(1)], [1, null, 2]);
  }

  /** La nueva bajó sola mientras la página seguía abierta: se abre aunque en ese momento no haya internet. Y si la sesión vence mientras baja, no recarga: se perdería lo que tenía a medio hacer. */
  async function bajoSola() {
    const t = await conCopia({ rol: 'asistente' }), { r, a, p, ventana } = t, marcados = () => p.locator('main tbody input[type=checkbox]:checked').count(), caja = p.locator('main tbody input[type=checkbox]');
    t.publicar(ESTA + 1); r.demora = lento; await p.reload(); await t.es(ESTA); await t.aviso.waitFor(); await t.guardada(ESTA + 1);
    r.sinSitio = () => true; await t.actualizar(); await t.es(ESTA + 1);
    r.sinSitio = null; t.publicar(ESTA + 2); await p.reload(); await t.es(ESTA + 1); await t.aviso.waitFor(); await a.ir('inventario/trasladar'); await caja.nth(0).check(); await caja.nth(1).check();
    await t.actualizar(); await a.vencer(); await a.api('listarBodegas').catch(() => {}); await p.locator('[data-google]').waitFor(); assert.equal(await ventana.count(), 0);
    await t.guardada(ESTA + 2); await a.entrar('asistente'); assert.deepEqual([await marcados(), await ventana.count(), await t.aviso.count()], [2, 0, 1]);
    await t.actualizar(); await ventana.getByRole('button', { name: 'Salir sin guardar' }).click(); await p.waitForFunction(() => !document.querySelector('main input:checked')); await a.ir('inicio/ayuda'); await t.es(ESTA + 2);
  }

  /** actualizar.html, el enlace para un equipo que sigue abriendo una versión que no sabe avisar: pone la nueva y abre la pantalla que diga el enlace, sin tocar la sesión ni lo de las otras apps del dominio. */
  async function enlace() {
    const t = await conCopia({ rol: 'asistente' }), { r, a, p } = t, abrir = () => p.goto(r.url + 'actualizar.html#inicio/ayuda'), copias = () => p.evaluate(async () => (await caches.keys()).sort());
    await p.evaluate(async () => { await (await caches.open('ajena_static_v1')).put('./x', new Response('x')); localStorage.setItem('ajena_dato', 'x'); });
    // el sitio no entrega completa la nueva: lo dice, y la de antes sigue ahí para abrirla
    t.publicar(ESTA + 1); r.demora = lento; r.sinSitio = (x) => x === '/menu.js'; await abrir(); await p.getByText('Poniendo al día JOTA').waitFor(); assert.equal(await p.locator('#acciones').isVisible(), false); await foto(a, 'enlace-bajando');
    await p.getByText('No se pudo poner al día').waitFor(); assert.deepEqual([await copias(), await p.locator('#asi').getAttribute('href'), await a.desborda()], [['ajena_static_v1', 'jota_static_v' + ESTA], './#inicio/ayuda', false]); await p.setViewportSize({ width: 390, height: 844 }); await foto(a, 'enlace-no-pudo');
    // ya con internet, aunque lento: abre la nueva en esa pantalla, con la sesión que tenía
    r.sinSitio = null; await p.getByRole('button', { name: 'Intentar de nuevo' }).click(); await t.es(ESTA + 1); await a.quieto();
    assert.deepEqual([await copias(), await p.evaluate(() => localStorage.getItem('ajena_dato')), new URL(p.url()).pathname + new URL(p.url()).hash, await p.locator('[data-google]').count(), await t.aviso.count()], [['ajena_static_v1', 'jota_static_v' + (ESTA + 1)], 'x', '/#inicio/ayuda', 0, 0]);
    // en un equipo que ya está al día pasa derecho; y en uno donde nunca se ha abierto llega al ingreso, y de ahí a esa pantalla
    r.demora = null; await abrir(); await t.es(ESTA + 1); await p.waitForTimeout(300);
    // si la copia de antes quedó guardada junto a la nueva, al abrir JOTA saldría ella: el enlace la borra
    await p.evaluate(async (v) => { const x = await caches.open('jota_static_v' + v[1]), l = await Promise.all((await x.keys()).map(async (k) => [k.url, await (await x.match(k)).blob()])); await caches.delete('jota_static_v' + v[1]); for (const n of v) { const c = await caches.open('jota_static_v' + n); for (const [u, b] of l) await c.put(u, new Response(b, { headers: { 'Content-Type': b.type } })); } }, [ESTA, ESTA + 1]);
    assert.equal((await copias()).length, 3); await abrir(); await t.es(ESTA + 1); assert.deepEqual(await copias(), ['ajena_static_v1', 'jota_static_v' + (ESTA + 1)]);
    const b = await (await nueva()).persona({ sinEntrar: true, movil: true }), q = b.page; await q.goto(b.url + 'actualizar.html#inicio/ayuda'); await b.entrar('asistente'); await q.locator('.subtitulo', { hasText: AYUDA }).waitFor();
  }
};
