'use strict';
/**
 * La puesta al día cuando algo no va como siempre: Google lento, una de las listas que no llega, y la persona que vuelve después de un rato (el celular guardado, el computador
 * quieto desde ayer) o que se va antes de que termine. (Cómo se ve lo de antes y cuándo se actualiza lo mira aldia.ui.js.)
 */
const { red } = require('../red');
const DELTA = 'TE-000005';

module.exports = async ({ assert, foto }) => {
  const abiertas = [];
  async function escena(o) {
    const r = await red(), a = await r.persona(o), p = a.page, main = p.locator('main'), letrero = main.locator('.al-dia'), fijo = main.locator('[data-al-dia]'); abiertas.push(r);
    p.setDefaultTimeout(12000); await p.clock.install();
    const saltar = (ruta) => p.evaluate((x) => { location.hash = '#' + x; }, ruta), debe = () => main.locator('.cart-totales').innerText();
    return {
      r, a, p, main, letrero, fijo, saltar, debe, v: p.locator('dialog[open]').last(),
      esperando: () => main.locator('.al-dia:not(:empty)').waitFor(),
      alDia: () => p.waitForFunction(() => /con lo último/.test(document.querySelector('.al-dia').textContent)),
      /** Pasa el tiempo de a poco: corren los relojes de la app, y lo que mande alcanza a salir. */
      pasar: async (ms) => { for (let van = 0; van < ms; van += 1000) { await p.clock.runFor(1000); await p.waitForTimeout(15); } },
      /** Vuelve a mirar la app: prendió el celular, o regresó a esta pestaña. */
      mirar: () => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }),
      abonar: (quien, monto) => a.aparte('registrarAbono', { cliente_id: quien, medio_id: 'CU-000001', monto, confirmar_excedente: true })
    };
  }
  try {
    await Promise.all([lento(), volvio(), trasladoAMedias(), pegados(), aFavor(), deLaVisita()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  async function lento() {
    const { r, a, p, main, letrero, fijo, saltar, debe, v, esperando, alDia, pasar, abonar } = await escena({ rol: 'admin' }), filas = main.locator('.vta-lista tbody tr'), demora = fijo.getByText('Google se está demorando');
    // va y vuelve mientras Google se demora: sale otra consulta por si la primera se perdió, pero no se vuelve a esperar desde cero. Vale la primera que conteste, y queda la última
    await a.ir('cartera/porcobrar'); const antes = await debe(); await a.ir('inicio/ayuda'); await p.evaluate(() => API.olvidar()); await abonar(DELTA, 1000);
    let suelta; const primera = new Promise((ok) => { suelta = ok; }); let n = 0; await p.route('**/exec', async (x) => { if (!/"getCartera"/.test(x.request().postData())) { await x.continue(); return; } n++; if (n > 1) return; const y = await x.fetch(); await primera; await x.fulfill({ response: y }); });
    await saltar('cartera/porcobrar'); await main.getByText('Cargando…').first().waitFor(); await pasar(4000); await saltar('inicio/ayuda'); await pasar(9000); await saltar('cartera/porcobrar'); for (let i = 0; i < 40 && n < 2; i++) await p.waitForTimeout(50); assert.equal(n, 2, 'por si la primera se perdió');
    suelta(); await main.locator('.cart-cobrar').waitFor(); assert.notEqual(await debe(), antes); await p.unroute('**/exec'); await a.quieto();
    // si la segunda es la que falla, se sigue esperando la primera
    await a.ir('inicio/ayuda'); await p.evaluate(() => API.olvidar()); r.falla('getCartera', 'antes', 1); await saltar('cartera/porcobrar'); await main.getByText('Cargando…').first().waitFor(); await pasar(4000); await saltar('inicio/ayuda'); await pasar(9000); r.falla('getCartera', 'noSale', 9); await saltar('cartera/porcobrar'); await pasar(3000); assert.equal(await main.getByText('Intentar de nuevo').count(), 0); assert.ok(await main.getByText('Cargando…').count()); r.sinFallas(); r.soltar(); await main.locator('.cart-cobrar').waitFor(); await a.quieto();
    // pidió el año y se devolvió al mes, o cerró la ventana que estaba esperando algo: con todo a la vista no se le dice que el internet está lento
    await a.ir('ventas/facturas'); await a.quieto(); r.falla('listarVentas', 'antes', 1); await main.getByRole('button', { name: 'Año', exact: true }).click(); await main.getByText('Cargando…').first().waitFor(); await pasar(2000); await main.getByRole('button', { name: 'Mes', exact: true }).click(); await filas.first().waitFor(); await pasar(14000); assert.equal(await demora.count(), 0, 'ya nadie espera el año'); r.soltar(); await a.quieto();
    await a.ir('inicio/resumen'); await p.evaluate(() => API.olvidar()); r.falla(/^(get|listar|medios)/, 'antes', 9); await main.getByRole('button', { name: /^Registrar abono/ }).first().click(); await v.waitFor(); await pasar(2000); assert.ok(r.detenidas() > 0); await p.keyboard.press('Escape'); await pasar(14000); assert.equal(await demora.count(), 0, 'ya nadie espera lo de la ventana'); r.sinFallas(); r.soltar(); await a.quieto();
    // y si la sigue esperando, sí se le dice
    await a.ir('ventas/facturas'); await p.evaluate(() => API.olvidar()); r.falla('listarVentas', 'antes', 1); await main.getByRole('button', { name: 'Año', exact: true }).click(); await pasar(13000); await demora.waitFor(); r.soltar(); await demora.waitFor({ state: 'detached' }); await a.quieto();
    // falló una lista que no es la que se está mirando: lo que sí llegó se ve, y lo otro se pide otra vez
    await a.ir('cartera/porcobrar'); const tenia = await debe(); await a.ir('inicio/ayuda'); await abonar(DELTA, 1000); await p.clock.fastForward(130000); r.falla('getCartera', 'antes', 1); r.falla('mediosPago', 'interno', 1); await saltar('cartera/porcobrar'); await esperando(); assert.equal(await debe(), tenia); r.soltar(); await alDia(); assert.notEqual(await debe(), tenia); assert.equal(await fijo.count(), 0);
    // si vuelve a fallar también se ve, y dice que algo no llegó. La ventana que estaba esperando se cierra, y dice por qué
    const movs = main.locator('.bco-tabla, table').first(); await a.ir('finanzas/bancos'); const habia = await movs.innerText(); await a.ir('inicio/ayuda'); await abonar(DELTA, 1234); await p.clock.fastForward(130000); r.falla('getMovimientos', 'antes', 1); r.falla('listarCuentas', 'interno', 9); await saltar('finanzas/bancos'); await esperando();
    await main.getByRole('button', { name: /Pasar entre cuentas/ }).click(); await v.getByText('Trayendo lo último…').waitFor(); r.soltar(); await fijo.getByText('No se pudo actualizar').waitFor(); assert.match(await fijo.innerText(), /Se cerró "Pasar entre cuentas" para no guardar con datos de antes\./); assert.equal(await p.locator('dialog[open]').count(), 0); assert.doesNotMatch(habia, /1\.234/); assert.match(await movs.innerText(), /1\.234/);
    r.sinFallas(); await fijo.getByRole('button').click(); await alDia(); assert.equal(await letrero.textContent(), 'Actualizado con lo último');
  }

  /** El celular guardado, otra pestaña, o el computador quieto desde ayer: apenas vuelve, la pantalla se pone al día sola. */
  async function volvio() {
    const { r, a, p, main, letrero, fijo, saltar, debe, v, alDia, mirar, abonar } = await escena({ rol: 'admin', movil: true }), n = () => r.veces('getCartera');
    await a.ir('cartera/porcobrar'); let antes = await debe(), van = n(); const cambio = async (que) => { await alDia(); assert.notEqual(await debe(), antes, que); antes = await debe(); van = n(); };
    await p.clock.fastForward(200000); await mirar(); await p.waitForTimeout(150); assert.equal(n(), van, 'hace un momento la vio: no se vuelve a pedir'); assert.equal(await letrero.textContent(), '');
    await abonar(DELTA, 1000); await p.clock.fastForward(200000); r.falla('getCartera', 'antes', 1); await mirar(); await main.locator('.al-dia:not(:empty)').waitFor(); assert.match(await letrero.textContent(), /^De las \d\d:\d\d · actualizando…$/); assert.equal(await debe(), antes, 'mientras tanto sigue a la vista'); r.soltar(); await cambio('al volver a la app');
    // con una ventana abierta no se mueve nada; apenas la cierra, sí
    await main.getByRole('button', { name: /^Abonar a/ }).first().click(); await v.locator('.dlg-pie button').last().waitFor(); await a.quieto(); van = n(); await abonar(DELTA, 1000); await p.clock.fastForward(400000); await mirar(); await p.waitForTimeout(150); assert.equal(await debe(), antes); await p.keyboard.press('Escape'); await cambio('al cerrar la ventana');
    // en el computador la pestaña no se ocultó: basta con que mueva el ratón. Mientras trabaja, no
    await p.mouse.move(5, 5); await a.quieto(); van = n(); await abonar(DELTA, 1000); await p.clock.fastForward(200000); await p.mouse.move(8, 8); await p.clock.fastForward(200000); await p.mouse.move(12, 12); await p.waitForTimeout(150); assert.equal(n(), van); await p.clock.fastForward(400000); await p.mouse.move(20, 20); await cambio('al mover el ratón');
    // lo que estaba escribiendo sigue ahí
    await a.ir('ventas/nueva'); await main.getByLabel(/^Observación/).fill('Con caja'); await main.locator('.selec-lista [data-eq]').first().click(); await a.quieto(); const linea = await main.locator('[data-linea]').count(); assert.equal(linea, 1); await p.clock.fastForward(400000); await mirar(); await a.quieto(); assert.equal(await main.getByLabel(/^Observación/).inputValue(), 'Con caja'); assert.equal(await main.locator('[data-linea]').count(), 1); assert.equal(await p.locator('dialog[open]').count(), 0); await p.evaluate(() => { U.store.del('venta_borrador'); });
    // se durmió esperando a Google y despertó al otro día sin internet: dice de qué día es lo que se ve, y con esas cuentas no se le cobra a nadie
    await a.ir('cartera/porcobrar'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await p.evaluate(() => { window.mandados = 0; window.open = () => { window.mandados++; return {}; }; }); const [dia, mes] = await p.evaluate(() => [new Date().getDate(), new Date().getMonth() + 1]), manana = () => p.evaluate(() => new Date().setHours(26, 0, 0, 0)).then((x) => p.clock.setSystemTime(x));
    r.falla('getCartera', 'antes', 1); await saltar('cartera/porcobrar'); await main.locator('.al-dia:not(:empty)').waitFor(); await manana(); r.falla(/^(get|listar|medios)/, 'noSale', 999); r.soltar(true); for (let i = 0; i < 40 && !await fijo.count(); i++) { await p.clock.runFor(500); await p.waitForTimeout(30); }
    assert.match(await fijo.innerText(), new RegExp('^No se pudo actualizar: esto es de las \\d\\d:\\d\\d del ' + dia + '/' + mes + '\\.')); assert.match(await p.evaluate(() => U.deAntes()), new RegExp('^_de_las_\\d\\d_\\d\\d_del_' + dia + '_' + mes + '$'), 'sirve para el nombre del Excel'); await foto(a, 'de_ayer');
    for (const ancho of [360, 390]) { await p.setViewportSize({ width: ancho, height: 800 }); assert.equal(await a.desborda(), false); } await main.getByRole('button', { name: /^Cobrar por WhatsApp a/ }).first().click(); await p.waitForTimeout(200); assert.equal(await p.evaluate(() => window.mandados), 0); await p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.dispatchEvent(new Event('cancel', { cancelable: true }))); });
    // la dejó abierta y ya estaba al día: al otro día sin internet no se queda mostrando las cuentas de ayer
    r.sinFallas(); r.soltar(); await a.ir('inicio/ayuda'); await a.ir('cartera/porcobrar'); assert.match(await main.innerText(), /\$\s*[\d.]{5,}/); await manana(); r.falla(/^(get|listar|medios)/, 'noSale', 999); await mirar(); for (let i = 0; i < 40 && !await main.getByText('Intentar de nuevo').count(); i++) { await p.clock.runFor(500); await p.waitForTimeout(30); }
    assert.equal(await main.getByText('Intentar de nuevo').count(), 1); assert.doesNotMatch(await main.innerText(), /\$\s*[\d.]{5,}/);
  }

  /** Tocó Trasladar con la lista de antes y se fue sin esperar: o se queda, o se va sabiendo que no quedó. Nada le sale encima de la otra pantalla. */
  async function trasladoAMedias() {
    const { r, a, p, main, saltar, v, esperando } = await escena({ rol: 'admin' }), donde = (imei) => r.env.filas('equipos').find((e) => String(e.imei) === imei).bodega_id;
    for (const cuantos of [1, 2]) {
      await a.ir('inventario/trasladar'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla('listarEquipos', 'antes', 1); await saltar('inventario/trasladar'); await esperando();
      const filas = main.locator('.tras-inv tbody tr'), imeis = []; for (let i = 0; i < cuantos; i++) { await filas.nth(i).locator('input[type=checkbox]').click(); imeis.push((await filas.nth(i).innerText()).match(/\d{12,}/)[0]); }
      const estaban = imeis.map(donde), destino = main.getByRole('combobox', { name: 'Bodega de destino' }), otras = (await destino.locator('option').evaluateAll((l) => l.map((x) => x.value).filter(Boolean))).filter((x) => !estaban.includes(x)); await destino.selectOption(otras[0]);
      await main.locator('[data-trasladar]').click(); await main.locator('[data-trasladar]:has-text("Trayendo lo último…")').waitFor(); await saltar('ventas/facturas'); await v.getByText('Hay cambios sin guardar').waitFor(); assert.match(await p.evaluate(() => location.hash), /trasladar/);
      await v.getByRole('button', { name: 'Salir sin guardar' }).click(); await main.locator('.vta-lista').waitFor(); r.soltar(); await a.quieto(); await p.waitForTimeout(300); assert.equal(await p.locator('dialog[open]').count(), 0, 'no pregunta encima de otra pantalla'); assert.equal(r.llegaron.filter((q) => /^trasladar/.test(q.action)).length, 0); assert.deepEqual(imeis.map(donde), estaban);
    }
  }

  /** Para trasladar pegó varios y unos están en consignación. Con la lista de ahora se dice de una vez; con la de antes se trae una vez para todos, y no se le pregunta a Google de a uno. */
  async function pegados() {
    const { r, a, p, main, saltar, esperando } = await escena({ rol: 'admin' }), de = (estado) => r.env.filas('equipos').filter((e) => e.estado === estado).map((e) => String(e.imei)), msg = main.locator('.barra-tras-pie .mensajes');
    const afuera = de('consignado').slice(0, 3), libres = de('disponible').slice(0, 2), pegar = async (l) => { await main.locator('.pegar-varios').evaluate((n) => { n.open = true; }); await main.getByLabel('Pegar varios IMEI').fill(l.join('\n')); await main.getByRole('button', { name: 'Marcar los pegados' }).click(); }; assert.equal(afuera.length, 3);
    const noSon = async (l) => { const t = await msg.innerText(); assert.deepEqual(t.match(/\d{12,}(?=: está en consignación; no se puede trasladar aquí)/g), l); };
    await a.ir('inventario/trasladar'); await pegar(afuera.concat(libres)); await msg.getByText('Marcados 2 equipos.').waitFor(); await noSon(afuera); assert.equal(r.veces('buscarImei'), 0); await main.getByRole('button', { name: 'Desmarcar todo' }).click();
    // en otro aparato devolvieron el primero, y la pantalla todavía no lo sabe
    const deAntes = async () => { await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla('listarEquipos', 'antes', 1); await saltar('inventario/trasladar'); await esperando(); };
    const id = r.env.filas('equipos').find((e) => String(e.imei) === afuera[0]).id, co = r.env.filas('consignaciones').find((c) => c.equipo_id === id && c.estado === 'en_consignacion').id, bodega = r.env.filas('bodegas').find((b) => b.tipo !== 'consignacion').id;
    await deAntes(); await a.aparte('devolverConsignacion', { ids: [co], bodega_id: bodega }); await pegar(afuera); await msg.getByText('Trayendo lo último…').waitFor(); r.soltar(); await msg.getByText('Marcados 1 equipo.').waitFor(); await noSon(afuera.slice(1)); assert.equal(r.veces('buscarImei'), 0); assert.equal(await msg.getByText('Trayendo lo último…').count(), 0);
    // uno solo, con el lector: se le pregunta a Google, y mientras tanto lo dice
    await a.quieto(); await deAntes(); r.falla('buscarImei', 'antes', 1); await main.getByLabel('Escanee o escriba un IMEI para marcarlo').fill(afuera[1]); await p.keyboard.press('Enter'); await msg.getByText('Buscando ').waitFor(); r.soltar(); await msg.getByText('está en consignación').waitFor(); assert.equal(await msg.getByText('Buscando ').count(), 0); assert.equal(r.veces('buscarImei'), 1); await a.quieto();
  }

  /** Lleva un buen rato en la pantalla: cambiar de pestaña no vuelve a esperar lo que ya se leyó en esta visita. Y el plan que dejó a medias no se guarda hasta ver el de ahora, pero se le dice cuándo. */
  async function deLaVisita() {
    const { r, a, p, main, saltar, esperando, alDia, mirar } = await escena({ rol: 'admin' }), pestana = (t) => main.getByRole('tab', { name: t });
    await a.ir('cartera/consignacion'); await p.clock.fastForward(130000); await pestana('Entregar').click(); await a.quieto(); await p.clock.fastForward(130000); r.falla(/^(get|listar|historial|medios)/, 'antes', 9); await pestana('En la calle').click(); await main.locator('.cs-kpis').waitFor({ timeout: 3000 }); assert.equal(r.detenidas(), 0, 'no pide nada'); r.sinFallas();
    // se fue un rato y en otro aparato recibieron uno de vuelta: al volver, lo que leyó antes de irse no sirve en ninguna de las pestañas
    const uno = r.env.filas('consignaciones').find((c) => c.estado === 'en_consignacion'), suyo = main.getByText(String(r.env.filas('equipos').find((e) => e.id === uno.equipo_id).imei)); assert.ok(await suyo.count()); const pasa = async (t) => { await p.waitForTimeout(450); await pestana(t).click(); await a.quieto(); };
    await pasa('Entregar'); await p.evaluate(() => API.olvidar()); await pasa('En la calle'); await pasa('Entregar');
    await a.aparte('devolverConsignacion', { ids: [uno.id], bodega_id: r.env.filas('bodegas').find((b) => b.tipo !== 'consignacion').id }); await p.clock.fastForward(60000); await mirar(); await alDia(); await pasa('En la calle'); assert.equal(await suyo.count(), 0);
    // si no se ha ido pero lleva rato ahí, tampoco: se factura el precio que se ve
    const van2 = r.veces('historialConsignaciones'); await pasa('Entregar'); for (const x of [5, 9]) { await p.clock.fastForward(200000); await p.mouse.move(x, x); } await a.quieto(); assert.equal(r.veces('historialConsignaciones'), van2); await pasa('En la calle'); assert.equal(r.veces('historialConsignaciones'), van2 + 1);
    await a.ir('finanzas/plan'); const abono = main.locator('.plan-meses input').first(), guardar = main.locator('[data-accion="guardar-plan"]'), dice = main.locator('.barra-total .mensajes, .barra-total + .mensajes'), van = () => r.veces('guardarPlan');
    if (!await abono.count()) { await main.getByLabel('¿Cuánto cada mes?').fill('5000000'); await main.locator('[data-accion="aplicar"]').click(); } await abono.fill('7000000'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla('getPrestamos', 'antes', 1); await saltar('finanzas/plan'); await esperando();
    await guardar.click(); await dice.getByText('Espere un momento: todavía se ve el plan de antes.').waitFor(); assert.equal(van(), 0); r.soltar(); await dice.getByText('Ya se ve el plan de ahora. Revíselo y toque Guardar plan.').waitFor(); assert.equal(await abono.inputValue(), '7.000.000'); await p.waitForTimeout(450); await guardar.click(); await main.getByText('Plan guardado.').waitFor(); assert.equal(van(), 1); await a.quieto();
  }

  /** «Se la devolví a un cliente» llega a Abonos a mostrar quién tiene plata a favor: espera lo de ahora, porque con lo de antes no diría nada, o lo dejaría más abajo. */
  async function aFavor() {
    const { r, a, p, main, saltar } = await escena({ rol: 'admin', movil: true }), llega = async () => { await a.ir('cartera/abonos'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); }, va = async () => { await saltar('cartera/abonos?favor=1'); await a.quieto(); };
    await llega(); await va(); await main.getByText('Ningún cliente tiene plata a favor.').waitFor();
    await llega(); await a.aparte('registrarAbono', { cliente_id: 'TE-000003', medio_id: 'CU-000001', monto: 9000000, confirmar_excedente: true }); await va(); const seVe = await main.getByRole('heading', { name: 'Clientes con saldo a favor' }).evaluate((n) => { const c = n.getBoundingClientRect(); return c.top >= 0 && c.bottom < innerHeight; }); assert.equal(seVe, true, 'queda a la vista');
  }
};
