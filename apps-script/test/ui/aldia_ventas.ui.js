'use strict';
/**
 * Lo que la persona está armando no se pierde ni cambia cuando la pantalla se pone al día sola: la venta a medias, lo elegido en Precio sugerido,
 * los precios que está escribiendo, y lo filtrado o marcado en compras y gastos. (Cómo se ve lo de antes y cuándo se actualiza lo mira aldia.ui.js.)
 */
const { red } = require('../red');
const BETA = 'TE-000003', A = 'EQ-000002', B = 'EQ-000030', C = 'EQ-000040', D = 'EQ-000044'; // de la demostración, disponibles y con costo

module.exports = async ({ assert, foto }) => {
  const abiertas = [];
  async function escena(o) {
    const r = await red(), a = await r.persona(o), p = a.page, main = p.locator('main'); abiertas.push(r);
    p.setDefaultTimeout(12000); await p.clock.install();
    return {
      r, a, p, main, v: p.locator('dialog[open]').last(),
      /** Vuelve a una pantalla que ya había visto (antes: con qué dirección). mientras(): lo que pasó desde otro aparato; si ruta es una función, recibe lo que devuelva. Lo de ahora no llega hasta llega(). */
      async volver(ruta, mientras, antes) {
        await a.ir(antes || ruta); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); const x = await mientras();
        r.falla(/^(listar|mediosPago|getTasa)/, 'antes', 20); await p.evaluate((h) => { location.hash = '#' + h; }, typeof ruta === 'function' ? ruta(x) : ruta); await p.locator('.actualizando').waitFor();
      },
      /** detener: una acción que se pide después y que se queda esperando otro r.soltar(). */
      async llega(detener) { r.soltar(); if (detener) r.falla(detener, 'antes', 1); for (let van = 0, i = 0; van < 3; i++) { assert.ok(i < 80, 'se quedó actualizando'); van = await p.locator('.actualizando').count() ? 0 : van + 1; await p.waitForTimeout(150); } r.sinFallas(); },
      /** A qué altura se ve algo: la página se corre lo que haga falta para que siga ahí. */
      altura: (n) => n.evaluate((x) => Math.round(x.getBoundingClientRect().top)),
      /** Lo escrito, lo puesto y lo marcado. */
      puesto: () => p.evaluate(() => { const n = document.querySelector('main > .pila:last-child'), l = (s, f) => [...n.querySelectorAll(s)].map(f); return { escrito: l('input:not([type=checkbox]), select, textarea', (x) => x.value), marcado: l(':checked:not(option), [aria-pressed="true"]:not([data-eq])', (x) => x.getAttribute('aria-label') || x.dataset.id || x.innerText) }; }),
      soltarCampo: () => p.evaluate(() => { document.activeElement.blur(); }),
      vender: (equipo, cliente) => a.aparte('crearVenta', { cliente_id: cliente, tipo: 'credito', lineas: [{ equipo_id: equipo, precio_cop: 9000000 }], confirmar_bajo_minimo: true, confirmar_cupo: true })
    };
  }
  try {
    await Promise.all([ventaYPrecio(), comprasYGastos()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  async function ventaYPrecio() {
    const { r, a, p, main, volver, llega, puesto, altura, soltarCampo, vender } = await escena({ rol: 'admin' }), linea = (id) => p.locator('[data-linea="' + id + '"]'), campo = (id, cual) => linea(id).getByRole('textbox', { name: new RegExp('^' + cual + ' de') });
    const van = () => p.locator('[data-linea]').evaluateAll((l) => l.map((x) => x.dataset.linea)), cotizado = () => p.waitForFunction(() => { const m = document.querySelector('main'); return !/Calculando/.test(m.innerText) && !m.querySelector('[placeholder^="Calculando"]'); });
    let nuevo; const recibir = async (imei) => { nuevo = (await a.aparte('recibirEquipo', { imei, producto_texto: 'IPHONE 98 PRUEBA', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: 'BO-000001', costo_cop: 4000000 })).id; };
    // desde Precio sugerido llega con tres equipos. Uno lo acaban de recibir, otro lo acaban de vender, y al cliente le hicieron otra factura
    await a.ir('ventas/nueva'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await recibir('990000000000010'); await vender(A, 'TE-000004'); await vender('EQ-000041', BETA);
    r.falla(/^(listar|mediosPago|getTasa)/, 'antes', 20); await p.evaluate((x) => { location.hash = '#' + x; }, 'ventas/nueva?equipos=' + [nuevo, A, B, C] + '&precios=5555000,,,7777000&cliente=' + BETA);
    await linea(C).waitFor(); await cotizado(); assert.deepEqual(await van(), [A, B, C], 'primero, los que conocía'); assert.doesNotMatch(await main.innerText(), /Ya no está disponible/);
    await campo(A, 'Precio').fill('8765000'); await campo(B, 'Precio').fill('4620000'); await main.getByLabel(/^Observación/).fill('Con caja'); await linea(C).getByRole('button', { name: /^Quitar/ }).click(); await p.locator('.imei-input').fill('iphone'); await soltarCampo(); await p.waitForTimeout(300);
    const antes = await puesto(), borrador = await p.evaluate(() => JSON.stringify(U.store.get('venta_borrador').lineas)); await llega(); await cotizado();
    assert.deepEqual(await van(), [A, B, nuevo], 'entra el que faltaba, y el que quitó no vuelve'); assert.equal(await campo(nuevo, 'Precio').inputValue(), '5.555.000', 'con el precio que se le dijo al cliente');
    const luego = await puesto(); antes.escrito.forEach((x) => assert.ok(luego.escrito.includes(x), 'se perdió ' + x)); assert.deepEqual([await campo(A, 'Precio').inputValue(), await campo(B, 'Precio').inputValue()], ['8.765.000', '4.620.000']); assert.ok((await p.evaluate(() => JSON.stringify(U.store.get('venta_borrador').lineas))).startsWith(borrador.slice(0, -1)));
    assert.match(await linea(A).innerText(), /Ya no está disponible\. Quítelo de la lista\./); assert.doesNotMatch(await linea(B).innerText(), /Ya no está disponible/);
    const debe = (await a.aparte('listarVentas', { cliente_id: BETA, estado: 'abierta' })).cliente.saldo; assert.ok((await p.locator('.vta-cliente').innerText()).includes('$ ' + debe.toLocaleString('es-CO')), 'lo que debe, al día'); await foto(a, 'venta');
    // lo que está escribiendo justo cuando llega lo sigue escribiendo, aunque entre otro equipo del enlace y después su precio; y después de guardar no vuelve a armarse nada
    await p.evaluate(() => U.store.del('venta_borrador')); await volver((id) => 'ventas/nueva?equipos=' + [id, B, D], async () => { await vender('EQ-000042', 'TE-000004'); await recibir('990000000000036'); return nuevo; }, 'ventas/nueva'); await linea(D).waitFor(); await main.getByRole('combobox', { name: 'Cliente' }).fill('beta'); await p.getByRole('option', { name: /BETA/ }).click(); await cotizado();
    await campo(D, 'Margen').fill('10,5'); const precio = await campo(D, 'Precio').inputValue(); await campo(B, 'Precio').fill(''); await campo(B, 'Precio').pressSequentially('78'); await llega('cotizar'); await linea(nuevo).waitFor(); assert.equal(await campo(D, 'Margen').inputValue(), '10,5'); await p.keyboard.type('90');
    r.soltar(); await cotizado(); await p.keyboard.type('000'); const otro = await campo(nuevo, 'Precio').inputValue(); assert.deepEqual([await campo(B, 'Precio').inputValue(), await campo(D, 'Precio').inputValue()], ['7.890.000', precio]);
    await p.clock.fastForward(11000); await volver('ventas/nueva', () => vender('EQ-000043', 'TE-000004')); await p.getByRole('button', { name: 'Seguir con esa' }).click(); await linea(B).waitFor(); await cotizado(); await p.click('[data-guardar-venta]'); await p.locator('[data-venta-guardada], dialog[open] [data-si]').first().waitFor(); if (await p.locator('dialog[open] [data-si]').count()) await p.locator('dialog[open] [data-si]').click();
    await p.locator('[data-venta-guardada]').waitFor(); await p.waitForTimeout(300); if (await p.locator('dialog[open]').count()) await p.keyboard.press('Escape'); await llega(); assert.equal(await p.locator('[data-venta-guardada]').count(), 1); assert.equal((await a.aparte('getVenta', { id: await p.locator('[data-venta-guardada]').getAttribute('data-venta-guardada') })).total_cop, 7890000 + [precio, otro].reduce((t, x) => t + Number(x.replace(/\D/g, '')), 0));
    // Precio sugerido: lo elegido se queda, y dice cuál ya no está
    await volver('ventas/precio', () => vender(C, 'TE-000004')); await main.getByRole('combobox', { name: /^Cliente/ }).fill('beta'); await p.getByRole('option', { name: /BETA/ }).click(); const eq = p.locator('[data-equipo="' + C + '"]'); await p.locator('.imei-input').fill('352685691316766'); await p.locator('.selec-lista [data-eq="' + C + '"]').click(); await cotizado();
    await p.locator('.prc-margen input').first().fill('7,5'); await eq.getByRole('textbox').fill('4100000'); await soltarCampo(); const elegido = await puesto(), ahi = await altura(eq); await llega(); assert.deepEqual(await puesto(), elegido); assert.ok(Math.abs(await altura(eq) - ahi) <= 1, 'se corrió'); assert.match(await eq.innerText(), /\$ 4\.100\.000[\s\S]*Ya no está disponible/);
  }

  async function comprasYGastos() {
    const { r, a, p, main, v, volver, llega, puesto, altura, soltarCampo } = await escena({ rol: 'admin', movil: true }), buscar = main.locator('input[type=search]'), prov = 'TE-000006';
    // los filtros, lo buscado y hasta dónde bajó siguen ahí
    const deuda = (i) => a.aparte('guardarPorPagar', { concepto: 'Deuda ' + i, proveedor_id: prov, moneda: 'COP', valor: 250000 + i }); for (let i = 1; i < 9; i++) await deuda(i); let d;
    await volver('compras/porpagar?estado=todas', async () => { d = await deuda(9); }); await main.locator('.chip[data-id="' + prov + '"]').click(); await buscar.fill('deuda'); await p.waitForTimeout(250); await soltarCampo(); await p.evaluate(() => window.scrollTo(0, 700)); const filas = main.locator('tbody tr'), van = await filas.count(), filtros = await puesto(), mira = filas.filter({ hasText: 'Deuda 5' }), ahi = await altura(mira); assert.ok(await p.evaluate(() => window.scrollY) > 600 && van >= 8);
    await llega(); assert.equal(await filas.count(), van + 1); assert.deepEqual(await puesto(), filtros); assert.ok(Math.abs(await altura(mira) - ahi) <= 1, 'se corrió');
    // un enlace que abre una ventana ya llena espera lo de ahora, y al ponerse al día no se vuelve a abrir
    await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await a.aparte('pagarProveedor', { cxp_id: d.id, cuenta_id: 'CU-000001', monto: 100000 }); r.falla(/^listar/, 'antes', 9); await p.evaluate((x) => { location.hash = '#compras/porpagar?d=' + x; }, d.id); await main.getByText('Cargando…').first().waitFor(); assert.equal(await main.locator('.al-dia').textContent(), '');
    r.soltar(); await v.getByText('150.009').first().waitFor(); assert.equal(await v.evaluate((n) => n.classList.contains('tapada')), false); r.sinFallas(); await p.keyboard.press('Escape'); await p.evaluate(() => window.dispatchEvent(new CustomEvent('jota:viejo'))); await p.waitForTimeout(500); assert.equal(await p.locator('dialog[open]').count(), 0);
    // lo marcado para cambiarle la categoría queda con lo de ahora: uno lo quitaron y a otro le cambiaron el valor
    const gasto = (mas) => a.aparte('guardarGasto', Object.assign({ categoria_id: 'CG-000001', cuenta_id: 'CU-000001', gmf: false, confirmar_repetido: true }, mas)), id = (t) => r.env.filas('gastos').find((g) => g.descripcion === t).id; for (const i of [1, 2, 3]) await gasto({ descripcion: 'Gasto ficticio ' + i, monto: 20000 + i });
    await volver('finanzas/gastos', async () => { await a.aparte('eliminarGasto', { id: id('Gasto ficticio 1') }); await gasto({ id: id('Gasto ficticio 2'), descripcion: 'Gasto ficticio 2', monto: 99000 }); }); await buscar.fill('ficticio'); await p.waitForTimeout(250); await main.locator('[data-marcar-varios]').click(); for (const i of [1, 2, 3]) await main.getByLabel('Marcar Gasto ficticio ' + i, { exact: true }).check();
    const barra = async () => (await main.locator('.gas-barra-m .barra-txt').innerText()).replace(/\s/g, ' '); assert.equal(await barra(), '3 gastos marcados · $ 60.006'); await llega(); assert.equal(await barra(), '2 gastos marcados · $ 119.003'); assert.equal(await buscar.inputValue(), 'ficticio');
    // "Nuevo gasto" desde un enlace se abre de una; la lista que queda atrás dice que es de antes, y se pone al día al cerrarla
    await volver('finanzas/gastos?nuevo=1', () => gasto({ descripcion: 'Gasto ficticio 4', monto: 20004 }), 'finanzas/gastos'); await v.getByText('Nuevo gasto').first().waitFor(); assert.equal(await v.evaluate((n) => n.classList.contains('tapada')), false); await p.keyboard.press('Escape'); await llega(); assert.match(await main.locator('tbody').first().innerText(), /Gasto ficticio 4/);
    // el filtro de un enlace queda puesto aunque lo de antes no tuviera nada de eso: un proveedor y una categoría recién creados
    await volver((t) => 'compras/porpagar?t=' + t, async () => { const t = (await a.aparte('guardarTercero', { nombre: 'PROVEEDOR RECIEN', tipo: 'proveedor' })).id; await a.aparte('guardarPorPagar', { concepto: 'Primera', proveedor_id: t, moneda: 'COP', valor: 270000 }); return t; }, 'compras/porpagar'); assert.ok(await filas.count() > 1); await llega(); assert.equal(await filas.count(), 1);
    await volver((c) => 'finanzas/gastos?categoria=' + c, async () => { const c = (await a.aparte('guardarCategoria', { nombre: 'Categoria recien', clase: 'operativo' })).id; await gasto({ descripcion: 'Gasto ficticio 5', monto: 20005, categoria_id: c }); return c; }, 'finanzas/gastos'); assert.ok(await filas.count() > 1); await llega(); assert.equal(await filas.count(), 1);
    // escribiendo precios no se toca nada: avisa, y ver lo nuevo pregunta primero
    await a.ir('ventas/lista'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await a.aparte('recibirEquipo', { imei: '990000000000028', producto_texto: 'IPHONE 98 PRUEBA', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: 'BO-000001', costo_cop: 4000000 }); r.falla(/^lista/, 'antes', 9); await p.evaluate(() => { location.hash = '#ventas/lista'; }); await p.locator('.actualizando').waitFor();
    await main.getByRole('button', { name: 'Editar precios' }).click(); const precio = main.locator('.prc-campo input').first(); await precio.fill('5123000'); await soltarCampo(); r.soltar(); await main.getByText('Hay datos nuevos.').waitFor(); r.sinFallas(); assert.equal(await precio.inputValue(), '5.123.000');
    await main.getByRole('button', { name: 'Ver lo nuevo' }).click(); await v.getByRole('button', { name: 'Cancelar' }).click(); assert.equal(await precio.inputValue(), '5.123.000'); assert.equal(await a.desborda(), false); await foto(a, 'precios');
    // al guardarlos ya no hay nada que cuidar: se pone al día sola, sin dejar el aviso
    await main.getByRole('button', { name: 'Guardar precios' }).click(); await main.getByText('Guardado: 1 precio cambiado').waitFor(); await main.getByText('Hay datos nuevos.').waitFor({ state: 'detached' }); await main.getByText('IPHONE 98 PRUEBA').first().waitFor();
  }
};
