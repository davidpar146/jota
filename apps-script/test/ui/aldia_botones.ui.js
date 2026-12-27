'use strict';
/**
 * En muchas pantallas todos los botones dicen lo mismo: «Pagar» en cada deuda, «Cobrar» en cada cliente. Cuando la pantalla se pone al día sola, la app no puede confundir uno con otro: ni al
 * abrir otra vez la ventana que cerró, ni con el toque que ya venía en camino. (Cómo se pone al día lo miran aldia.ui.js y aldia_lento.ui.js.)
 */
const { red } = require('../red');
const RATO = 130000;

module.exports = async ({ assert, foto }) => {
  const abiertas = [];
  async function escena(o) {
    const r = await red(), a = await r.persona(o), p = a.page, main = p.locator('main'), v = p.locator('dialog[open]').last(); abiertas.push(r);
    p.setDefaultTimeout(12000); await p.clock.install();
    return {
      r, a, p, main, v, hoy: r.env.ctx.hoyISO_(), cambio: main.getByText('Llegaron cambios: mire cómo quedó y, si hace falta, ábralo otra vez.'),
      /** Vuelve a una pantalla ya vista: se ve lo de antes, y lo de ahora no llega hasta r.soltar(). */
      async volver(ruta, que, rato) { await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await a.ir(ruta); await a.ir('inicio/ayuda'); await p.clock.fastForward(rato || RATO); r.falla(que, 'antes', 1); await p.evaluate((x) => { location.hash = '#' + x; }, ruta); await main.locator('.al-dia:not(:empty)').waitFor(); },
      tapada: async (titulo) => { await v.getByText('Trayendo lo último…').waitFor(); assert.match(await v.getAttribute('aria-label'), titulo); },
      /** Se destapó o se volvió a abrir, ya con lo de ahora: la misma ventana. */
      sigue: async (titulo) => { await v.locator('.dlg-pie button').last().waitFor(); assert.equal(await p.locator('dialog.tapada').count(), 0); assert.match(await v.getAttribute('aria-label'), titulo); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); },
      sinVentana: async (que) => { await p.waitForTimeout(150); assert.equal(await p.locator('dialog[open]').count(), 0, que); }
    };
  }
  try {
    await Promise.all([deudas(), gemelos(), enCamino(), deAUno(true), deAUno(false), corregir(), servicio()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  /** Un pedido con el flete y la aduana sin pagar, dos cuentas de plata y dos préstamos: pagaron uno en otro aparato, y no se abre el otro. */
  async function deudas() {
    const { r, a, p, main, v, hoy, cambio, volver, tapada, sigue, sinVentana } = await escena({ rol: 'admin', movil: true }), ped = 'compras/pedidos?p=PE-000001', suya = (texto) => main.locator('.cmp-deuda', { hasText: texto }).getByRole('button', { name: /^Pagar/ }), arriba = main.locator('.cmp-acciones').getByRole('button', { name: /^Pagar/ });
    const debe = (concepto, valor, nota) => a.aparte('registrarFlete', { concepto, moneda: 'USDT', valor, fecha: hoy, tasa: 4000, pedido_id: 'PE-000001', nota, confirmar_repetido: true }), pedido = () => a.aparte('getPedido', { id: 'PE-000001' });
    const cuenta = (await pedido()).cuentas_pago.find((c) => c.moneda === 'USDT').cuenta_id, pagar = async (nota) => { const c = (await pedido()).cuentas.find((x) => x.nota === nota); await a.aparte('pagarProveedor', { cxp_id: c.id, cuenta_id: cuenta, monto: c.pendiente, fecha: hoy, tasa: 4000 }); };
    await debe('flete', 60, 'guía 1'); await debe('aduana', 900, 'guía 2');
    await volver(ped, 'getPedido'); await suya('guía 1').click(); await tapada(/Flete/); await pagar('guía 1'); r.soltar(); await cambio.waitFor(); await sinVentana('no abre la otra deuda'); await a.quieto();
    // el de arriba dice lo mismo, pero ya es de la deuda que sigue
    await debe('flete', 70, 'guía 3'); await debe('flete', 800, 'guía 4'); await pagar('guía 2'); await volver(ped, 'getPedido'); assert.equal(await arriba.innerText(), 'Pagar flete'); await arriba.click(); await tapada(/Flete/); await pagar('guía 3'); r.soltar(); await cambio.waitFor(); assert.equal(await arriba.innerText(), 'Pagar flete'); await sinVentana('es otra deuda'); await a.quieto();
    // esa quedó igual y lo que cambió fue otra cosa del pedido: se vuelve a abrir la misma, aunque otra diga lo mismo
    await debe('flete', 800, 'guía 5'); await volver(ped, 'getPedido'); await suya('guía 4').click(); await tapada(/Flete/); await debe('aduana', 10, 'guía 6'); r.soltar(); await v.locator('.tapada').waitFor({ state: 'detached' }); await sigue(/Flete/); await a.quieto();
    // las tarjetas de las cuentas y de los préstamos
    await volver('finanzas/medios', 'listarCuentas'); await main.locator('[data-cuenta="CU-000002"]').getByRole('button', { name: 'Modificar' }).click(); await v.getByText('Trayendo lo último…').waitFor(); const titulo = new RegExp('^' + await v.getAttribute('aria-label') + '$'); await a.aparte('guardarGasto', { fecha: hoy, descripcion: 'De otro aparato', categoria_id: 'CG-000001', monto: 11000, cuenta_id: 'CU-000001' }); r.soltar(); await v.locator('.tapada').waitFor({ state: 'detached' }); await sigue(titulo); await a.quieto();
    const base = { capital: 10000000, saldo_capital: 10000000, tasa_mensual: 0.02, fecha_inicio: hoy, interes_inicial: 0 }, uno = await a.aparte('guardarPrestamo', Object.assign({ nombre: 'PRUEBA UNO' }, base)); await a.aparte('guardarPrestamo', Object.assign({ nombre: 'PRUEBA DOS' }, base)); for (const x of (await a.aparte('getPrestamos')).prestamos) if (!/PRUEBA/.test(x.nombre)) await a.aparte('guardarPrestamo', { id: x.id, activo: false, confirmar_archivar: true });
    await volver('finanzas/plan', 'getPrestamos'); await main.locator('[data-prestamo="' + uno.id + '"]').getByRole('button', { name: 'Registrar pago' }).click(); await tapada(/PRUEBA UNO/); await a.aparte('guardarPrestamo', { id: uno.id, activo: false, confirmar_archivar: true }); r.soltar(); await cambio.waitFor(); await sinVentana('no abre el otro préstamo'); await a.quieto();
    // «Poner los saldos iniciales» llega con la ventana abierta: espera los saldos de ahora
    await a.ir('finanzas/medios'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla('listarCuentas', 'antes', 1); await p.evaluate(() => { location.hash = '#finanzas/medios?saldos=1'; }); await main.getByText('Cargando…').first().waitFor(); await sinVentana('todavía no'); r.soltar(); await v.getByText('Saldos iniciales').first().waitFor(); await p.keyboard.press('Escape'); await a.quieto();
  }

  /** Un gasto quedó dos veces. En otro aparato ya quitaron el que está tocando: no puede quedar abierto el bueno. */
  async function gemelos() {
    const { r, a, p, main, v, hoy, cambio, volver, tapada, sinVentana } = await escena({ rol: 'admin' }), g = { fecha: hoy, descripcion: 'Bolsas de regalo', categoria_id: 'CG-000001', monto: 15000, cuenta_id: 'CU-000001', confirmar_repetido: true }, filas = main.locator('.gas-lista tbody tr', { hasText: 'Bolsas de regalo' });
    await a.aparte('guardarGasto', g); await a.aparte('guardarGasto', g); await volver('finanzas/gastos', 'listarGastos'); assert.equal(await filas.count(), 2); assert.equal(await filas.first().innerText(), await filas.last().innerText(), 'se ven iguales');
    await filas.first().locator('td').first().click(); await tapada(/Corregir gasto/); await a.aparte('eliminarGasto', { id: await filas.first().getAttribute('data-fila'), motivo: 'repetido' }); r.soltar(); await cambio.waitFor(); await sinVentana('es el otro'); assert.equal(await filas.count(), 1); await a.quieto();
    // la deuda de un gasto se trae al tocarla: se abre sin esperar la lista, con lo que falta ahora, y no se cierra cuando la lista llega
    const debe = await a.aparte('guardarGasto', { fecha: hoy, descripcion: 'Letrero de la entrada', categoria_id: 'CG-000001', monto: 400000, por_pagar: true, moneda: 'COP' }); await volver('finanzas/gastos', 'listarGastos'); await a.aparte('pagarProveedor', { cxp_id: debe.pago.cxp_id, cuenta_id: 'CU-000001', monto: 150000, fecha: hoy });
    await main.getByRole('button', { name: 'Pagar Letrero de la entrada' }).click(); await v.getByRole('button', { name: 'Guardar pago' }).waitFor(); await v.getByText('Falta $ 250.000').waitFor(); r.soltar(); await a.quieto(); await p.waitForTimeout(400); assert.equal(await v.getByRole('button', { name: 'Guardar pago' }).isVisible(), true); await p.keyboard.press('Escape'); await main.getByText('$ 250.000').first().waitFor(); await a.quieto();
    // si no dicen de quién son, el que queda puede ser el otro: tampoco se abre
    await volver('finanzas/gastos', 'listarGastos'); await p.evaluate(() => { const zona = document.querySelector('main > .pila:last-child'), boton = (cual) => U.h('button', { type: 'button', class: 'gemelo', onClick: () => { U.modal('Es ' + cual); } }, 'Gemelo'); zona.prepend(boton('el primero'), boton('el segundo')); new MutationObserver((l, ojo) => { ojo.disconnect(); document.querySelector('.gemelo').remove(); }).observe(document.querySelector('.gas-lista'), { childList: true, subtree: true }); });
    await main.locator('.gemelo').first().click(); await tapada(/Es el primero/); await a.aparte('guardarGasto', Object.assign({}, g, { monto: 16000 })); r.soltar(); await cambio.waitFor(); assert.equal(await main.locator('.gemelo').count(), 1); await sinVentana('puede ser el segundo');
  }

  /** Va a cobrarle a un cliente, y justo antes de que baje el dedo la lista cambia y queda otro cliente en ese lugar: no se le escribe a ninguno. */
  async function enCamino() {
    const { r, a, p, main, volver } = await escena({ rol: 'admin', movil: true }), calle = () => r.env.filas('consignaciones').filter((c) => c.estado === 'en_consignacion'), tarjetas = main.locator('[data-cliente]'), cobrar = tarjetas.first().getByRole('button', { name: /WhatsApp/ });
    for (const t of new Set(calle().map((c) => c.tercero_id))) await a.aparte('devolverConsignacion', { ids: calle().filter((c) => c.tercero_id === t).map((c) => c.id), bodega_id: 'BO-000001' });
    const libres = r.env.filas('equipos').filter((e) => e.estado === 'disponible'); for (const [i, t] of ['TE-000002', 'TE-000003', 'TE-000004', 'TE-000005'].entries()) await a.aparte('entregarConsignacion', { cliente_id: t, equipos: [{ equipo_id: libres[i].id, precio_pactado: 9000000 + i }] });
    await p.evaluate(() => { window.mandados = 0; window.open = () => { window.mandados++; return {}; }; }); let x, y;
    for (const cambia of [false, true]) { // la segunda vez, lo del cliente que sube también cambió: no se parece a nada de lo que había
      await volver('cartera/consignacion', 'historialConsignaciones'); await cobrar.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
      const quien = await tarjetas.first().getAttribute('data-cliente'), sube = await tarjetas.nth(1).getAttribute('data-cliente'), c = await cobrar.boundingBox(), suyas = (id) => calle().filter((e) => e.tercero_id === id).map((e) => e.id); x = c.x + c.width / 2; y = c.y + c.height / 2;
      await a.aparte('devolverConsignacion', { ids: suyas(quien), bodega_id: 'BO-000001' }); if (cambia) await a.aparte('editarConsignacion', { id: suyas(sube)[0], precio_pactado: 9500000 }); r.soltar();
      await p.waitForFunction(() => /Actualizado/.test(document.querySelector('.al-dia').textContent), null, { polling: 5 }); await p.waitForTimeout(100); const debajo = await p.evaluate(([i, j]) => { const n = document.elementFromPoint(i, j); return [n.closest('button') && n.closest('button').textContent, n.closest('[data-cliente]') && n.closest('[data-cliente]').dataset.cliente]; }, [x, y]); assert.match(debajo[0], /WhatsApp/); assert.equal(debajo[1], sube, 'ahí quedó el de otro cliente');
      await p.touchscreen.tap(x, y); await p.waitForTimeout(300); assert.deepEqual([await p.evaluate(() => window.mandados), await p.locator('dialog[open]').count(), r.veces('anotarCobro')], [0, 0, 0]); await a.quieto();
    }
    await p.waitForTimeout(500); await p.touchscreen.tap(x, y); await p.waitForFunction(() => window.mandados || document.querySelector('dialog[open]')); // el siguiente toque ya es viendo lo nuevo
  }

  /**
   * Los va atendiendo de a uno, y el que ya atendió sale de la lista cuando Google contesta, justo cuando el dedo va hacia el segundo. En el celular la lista se queda donde estaba, y el toque le sirve al que era.
   * En el computador la página no tiene a dónde correrse: debajo queda el tercero, y ese toque no cuenta. El siguiente ya es viendo lo nuevo.
   */
  async function deAUno(movil) {
    const { r, a, p, main, v, hoy } = await escena({ rol: 'admin', movil }), plano = async (n) => (await n.innerText()).replace(/\s+/g, ' '), quieta = (hash) => p.evaluate((x) => location.hash === x && !document.querySelector('dialog[open]'), hash);
    for (const [i, id] of ['TE-000002', 'TE-000003', 'TE-000005'].entries()) { await a.aparte('anotarCobro', { cliente_id: id, como: 'llamada', promesa_fecha: hoy, promesa_cop: 1000000 }); for (const k of [1, 2]) await a.aparte('registrarAbono', { cliente_id: id, fecha: hoy, medio_id: 'CU-000002', monto: 100000 * k + 10000 * i }); }
    const sigue = async (tabla, donde, dice) => {
      const filas = main.locator(tabla), n = await filas.count(), [era, otro] = [await dice(filas.nth(1)), await dice(filas.nth(2))], hash = await p.evaluate(() => location.hash), b = donde(filas.nth(1)); assert.notEqual(era, otro);
      await b.scrollIntoViewIfNeeded(); await p.waitForTimeout(500); const c = await b.boundingBox(), toca = () => p[movil ? 'touchscreen' : 'mouse'][movil ? 'tap' : 'click'](c.x + c.width / 2, c.y + c.height / 2), sale = p.waitForFunction(([s, k]) => document.querySelectorAll(s).length === k, [tabla, n - 1], { polling: 5 });
      r.soltar(); await sale; await toca(); await p.waitForTimeout(300);
      if (!movil) { assert.equal(await quieta(hash), true, 'debajo quedó ' + otro); await p.waitForTimeout(700); await toca(); await p.waitForFunction((x) => location.hash !== x || document.querySelector('dialog[open]'), hash); await a.quieto(); }
      assert.ok(((await v.count() ? await plano(v) : '') + await plano(main)).includes(movil ? era : otro)); if (await v.count()) assert.ok((await plano(v)).includes(movil ? era : otro), 'abrió el de otro'); await p.keyboard.press('Escape'); await a.quieto();
    };
    // los que prometieron para hoy: el primero pidió plazo
    await a.ir('cartera/porcobrar?cobro=hoy'); const anotar = (f) => f.getByRole('button', { name: /^Anotar/ });
    r.falla('getCartera', 'antes', 1); await anotar(main.locator('.cart-cobrar tbody tr').first()).click(); await v.getByLabel('Prometió pagar el').fill(await p.evaluate(() => UI.masDias(U.hoyISO(), 3))); await v.getByRole('button', { name: 'Guardar' }).click(); await v.waitFor({ state: 'detached' });
    await sigue('.cart-cobrar tbody tr', movil ? anotar : (f) => f.locator('b').first(), async (f) => (await plano(f)).match(/CLIENTE [A-ZÑ]+/)[0]);
    // los recibos sin enviar: marca el primero
    await a.ir('cartera/abonos'); if (movil) await main.getByRole('button', { name: /^Filtros/ }).click(); await main.getByRole('button', { name: 'Sin enviar' }).click(); r.falla('listarAbonos', 'antes', 1); await main.locator('.cart-abonos tbody tr').first().click(); await v.getByLabel('Soporte enviado al cliente').click(); for (let i = 0; i < 100 && !r.detenidas(); i++) await p.waitForTimeout(30); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' });
    await sigue('.cart-abonos tbody tr', (f) => f.locator('td').first(), async (f) => (await plano(f)).match(/\$ [\d.]+/)[0]);
  }

  /** Corrige la nota de un equipo en consignación con la lista de hace un minuto. Entre tanto le bajaron el precio en otro aparato: no se lo puede devolver. */
  async function corregir() {
    const { r, a, p, main, v, cambio, volver, tapada, sinVentana } = await escena({ rol: 'admin', movil: true }), id = 'CO-000005', fila = () => r.env.filas('consignaciones').find((c) => c.id === id), boton = main.locator('[data-id="' + id + '"]').getByRole('button', { name: 'Corregir' }), nota = v.getByLabel('Nota'), listo = main.getByText('Corregido: queda en $');
    await volver('cartera/consignacion', 'historialConsignaciones', 60000); await boton.click(); await tapada(/Corregir consignación/); assert.equal(await nota.isVisible(), false); await a.aparte('editarConsignacion', { id, precio_pactado: 4300000 }); r.soltar(); await cambio.waitFor(); await sinVentana(); await a.quieto();
    await boton.click(); await nota.fill('Lo recoge el lunes'); await p.waitForTimeout(450); await v.locator('.dlg-pie .btn-pri').click(); await listo.waitFor(); assert.deepEqual([fila().precio_pactado, fila().nota], [4300000, 'Lo recoge el lunes']);
    // el aviso de que quedó corregido alcanza a leerse, aunque la lista se pinte otra vez por detrás: la ventana llevaba rato abierta, y al volver a la app la pantalla esperaba a que la cerrara
    await a.quieto(); assert.equal(await listo.count(), 1); await boton.click(); await nota.fill('Lo recoge el martes'); await p.clock.fastForward(400000); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(450); const van = r.veces('historialConsignaciones'); await v.locator('.dlg-pie .btn-pri').click(); await listo.waitFor();
    await a.quieto(); assert.ok(r.veces('historialConsignaciones') > van); await p.waitForFunction(() => !/ctualizando/.test(document.querySelector('.al-dia').textContent)); assert.deepEqual([await listo.count(), fila().nota], [1, 'Lo recoge el martes']); await a.ir('inicio/ayuda'); const otra = r.env.filas('consignaciones').find((c) => c.estado === 'en_consignacion' && c.id !== id).id;
    await volver('cartera/consignacion', 'historialConsignaciones', 60000); await a.aparte('editarConsignacion', { id: otra, precio_pactado: 4321000 }); await boton.click(); await tapada(/Corregir consignación/); r.soltar(); await v.locator('.tapada').waitFor({ state: 'detached' }); await nota.fill('Mejor el martes'); await p.waitForTimeout(450); await v.locator('.dlg-pie .btn-pri').click(); await listo.waitFor(); await a.quieto(); await p.waitForTimeout(900); assert.equal(await listo.count(), 1); assert.equal(fila().nota, 'Mejor el martes');
    await p.clock.fastForward(11000); await a.ir('inicio/ayuda'); await a.ir('cartera/consignacion'); assert.equal(await listo.count(), 0, 'no se queda para siempre');
  }

  /** Marcó un equipo para sacarlo del inventario y en otro aparato ya quedó disponible: no se abre «Sacar 0 equipos». */
  async function servicio() {
    const { r, a, main, cambio, volver, tapada, sinVentana } = await escena({ rol: 'admin' });
    await volver('inventario/servicio', 'listarReparaciones'); await main.locator('.eqp-marca').first().click(); const imei = (await main.locator('tr.marcada').innerText()).match(/\d{12,}/)[0], eq = () => r.env.filas('equipos').find((e) => String(e.imei) === imei); await main.locator('[data-accion="baja"]').click(); await tapada(/Sacar/);
    await a.aparte('cambiarEstadoEquipos', { ids: [eq().id], estado: 'disponible' }); r.soltar(); await cambio.waitFor(); await sinVentana(); assert.equal(await main.locator('.barra-txt').isVisible(), false); assert.equal(eq().estado, 'disponible');
  }
};
