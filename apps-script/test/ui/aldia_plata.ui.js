'use strict';
/**
 * La plata cuando la app se pone al día sola o Google se demora: un pago no queda dos veces ni por otro valor, el valor que ya se puso no cambia solo, se factura el precio que se ve,
 * y lo que termina de guardarse tarde no se mete con lo que se está haciendo ahora.
 */
const { red } = require('../red');

module.exports = async ({ assert, foto }) => {
  const abiertas = [], plano = (s) => String(s).replace(/\s+/g, ' ').trim();
  async function escena(o) {
    const r = await red(), a = await r.persona(o), p = a.page, main = p.locator('main'), v = p.locator('dialog[open]').last(); abiertas.push(r);
    p.setDefaultTimeout(12000); await p.clock.install();
    return {
      r, a, p, main, v, hoy: r.env.ctx.hoyISO_(), filas: (t) => r.env.filas(t), saltar: (ruta) => p.evaluate((x) => { location.hash = '#' + x; }, ruta),
      /** Vuelve a una pantalla ya vista: se ve lo de antes, y lo de ahora no llega hasta r.soltar(). */
      async volver(ruta, que) { await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await a.ir(ruta); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla(que, 'antes', 1); await p.evaluate((x) => { location.hash = '#' + x; }, ruta); await main.locator('.al-dia:not(:empty)').waitFor(); },
      cerrar: async () => { for (let i = 0; i < 4 && await p.locator('dialog[open]').count(); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(80); } assert.equal(await p.locator('dialog[open]').count(), 0); },
      elige: async (n, x) => { const c = main.getByRole('combobox', { name: n }).first(); await c.click(); await c.fill(x); await p.getByRole('option').first().click(); }
    };
  }
  try {
    await Promise.all([perdido(), cambia(), deHaceUnMomento(), consignacion(), lento(), costos(), seguidos(), borradores()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  /**
   * Un abono quedó, pero se perdió la respuesta. Lo repite con «Factura más vieja»: como esa ya se pagó, el botón trae el valor de la que sigue y el servidor no puede saber que es el mismo.
   * Se le pregunta antes de guardarlo. Si lo repite por el mismo valor, no se le pregunta: el servidor lo reconoce y no queda dos veces.
   */
  async function perdido() {
    const { r, a, p, main, v, filas, cerrar } = await escena({ rol: 'admin', movil: true }), van = (t) => filas(t).filter((x) => !x.anulado), pregunta = v.getByText('no se supo si quedó. Mire primero si ya aparece. ¿Este es otro'), guarda = () => v.locator('.dlg-pie .btn-pri').last().click(), corte = () => v.getByText('Sin conexión con el servidor').first().waitFor();
    const abre = async () => { await a.quieto(); await main.locator('.cart-cobrar [data-id="TE-000002"], .cart-cobrar tr', { hasText: 'CLIENTE ALFA' }).getByRole('button', { name: /Abonar/ }).first().click(); await v.locator('select').first().selectOption('CU-000001'); }, valor = v.locator('.campo', { hasText: 'Valor' }).locator('input').first(), vieja = () => v.locator('[data-accion="vieja"]').click();
    let n = van('abonos').length; await a.ir('cartera/porcobrar'); await abre(); await vieja(); const uno = await valor.inputValue(); r.falla('registrarAbono', 'sinRespuesta', 2); await guarda(); await p.clock.fastForward(1600); await corte(); r.sinFallas(); assert.equal(van('abonos').length, n + 1, 'el primero sí quedó'); await cerrar();
    await abre(); await vieja(); const dos = await valor.inputValue(); assert.notEqual(dos, uno, 'ya es la factura que sigue'); await p.waitForTimeout(450); await guarda(); await pregunta.waitFor(); await foto(a, 'otro-parecido'); await v.getByRole('button', { name: 'Cancelar' }).click(); await a.quieto(); assert.equal(van('abonos').length, n + 1); await p.waitForTimeout(450);
    // sí era otro: queda, y ya no se le pregunta más
    await guarda(); await pregunta.waitFor(); await v.locator('[data-si]').click(); await p.getByText('Abono guardado.').first().waitFor(); assert.equal(van('abonos').length, n + 2); await cerrar();
    await abre(); await valor.fill('110000'); await guarda(); await p.getByText('Abono guardado.').first().waitFor(); assert.equal(van('abonos').length, n + 3); await cerrar();
    // el mismo valor: es el mismo abono
    await abre(); await valor.fill('120000'); r.falla('registrarAbono', 'sinRespuesta', 2); await guarda(); await p.clock.fastForward(1600); await corte(); r.sinFallas(); await cerrar(); await abre(); await valor.fill('120000'); await guarda(); await p.getByText('Este abono ya había quedado guardado; no se repitió.').first().waitFor(); assert.equal(van('abonos').length, n + 4); await cerrar();
    // se cortó, corrigió el valor en la misma ventana y ese sí quedó: ya se sabe qué pasó, y el que sigue no pregunta nada
    await abre(); await valor.fill('125000'); r.falla('registrarAbono', 'sinRespuesta', 2); await guarda(); await p.clock.fastForward(1600); await corte(); r.sinFallas(); await valor.fill('126000'); await p.waitForTimeout(450); await guarda(); await p.getByText('Este abono ya había quedado guardado; no se repitió.').first().waitFor(); assert.equal(van('abonos').length, n + 5); await cerrar();
    await abre(); await valor.fill('127000'); await guarda(); await p.getByText('Abono guardado.').first().waitFor(); assert.equal(van('abonos').length, n + 6); await cerrar();
    // el abono de otro cliente no tiene nada que ver
    await abre(); await valor.fill('130000'); r.falla('registrarAbono', 'sinRespuesta', 2); await guarda(); await p.clock.fastForward(1600); await corte(); r.sinFallas(); await cerrar(); const otro = (await a.aparte('getCartera')).find((c) => c.tercero_id !== 'TE-000002' && c.saldo > 0);
    await a.quieto(); await main.locator('.cart-cobrar tr', { hasText: otro.nombre }).getByRole('button', { name: /Abonar/ }).first().click(); await v.locator('select').first().selectOption('CU-000001'); await valor.fill('140000'); await guarda(); await p.getByText('Abono guardado.').first().waitFor(); assert.equal(van('abonos').length, n + 8); await cerrar();
    // el préstamo trae puesto lo del mes: con el pago de antes, trae otra cosa
    n = van('pagos_prestamo').length; await a.ir('finanzas/plan'); const pago = async () => { await a.quieto(); await main.getByRole('button', { name: 'Registrar pago' }).first().click(); await v.locator('select').first().selectOption('CU-000001'); for (const x of [/^Un mes/, /^Del plan/]) { const b = v.getByRole('button', { name: x }); if (await b.count()) await b.first().click(); } };
    await pago(); r.falla('registrarPagoPrestamo', 'sinRespuesta', 2); await guarda(); await p.clock.fastForward(1600); await corte(); r.sinFallas(); await cerrar(); assert.equal(van('pagos_prestamo').length, n + 1);
    await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await a.ir('finanzas/plan'); await pago(); await p.waitForTimeout(450); await guarda(); await pregunta.waitFor(); await v.getByRole('button', { name: 'Cancelar' }).click(); await a.quieto(); assert.equal(van('pagos_prestamo').length, n + 1);
  }

  /** Tocó «Todo lo que debe» y al momento llega que el cliente ya debe menos: el valor que él vio y dejó puesto no se cambia solo, y se le dice. */
  async function cambia() {
    const { r, a, p, main, v, hoy } = await escena({ rol: 'admin', movil: true }), valor = v.locator('.campo', { hasText: 'Valor' }).locator('input').first(), aviso = v.getByText('Acaba de cambiar: antes debía');
    const abre = async () => { r.falla('getCartera', 'antes', 1); await main.locator('.cart-cobrar tr', { hasText: 'CLIENTE ALFA' }).getByRole('button', { name: /Abonar/ }).first().click(); await v.locator('[data-accion="todo"]').waitFor(); }, abona = (monto) => a.aparte('registrarAbono', { cliente_id: 'TE-000002', medio_id: 'CU-000002', monto, fecha: hoy });
    await a.ir('cartera/porcobrar'); await p.clock.fastForward(130000); await abona(300000); await abre(); await v.locator('[data-accion="todo"]').click(); const puesto = await valor.inputValue(); r.soltar(); await aviso.waitFor(); await a.quieto();
    assert.equal(await valor.inputValue(), puesto); assert.match(plano(await aviso.innerText()), /Mire si este abono ya quedó registrado y revise el valor\.$/); await foto(a, 'cambio-lo-que-debe'); assert.equal(await a.desborda(), false);
    // lo vuelve a tocar: ya trae lo de ahora
    await v.locator('[data-accion="todo"]').click(); assert.notEqual(await valor.inputValue(), puesto); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); await a.quieto();
    // si no cambió nada, no se dice nada, y el valor sigue
    await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); await a.ir('cartera/porcobrar'); await a.quieto(); await p.clock.fastForward(130000); await abre(); await v.locator('[data-accion="vieja"]').click(); const dos = await valor.inputValue(); r.soltar(); await a.quieto(); await p.waitForTimeout(200); assert.deepEqual([await aviso.count(), await valor.inputValue()], [0, dos]);
    // con lo de hace un minuto abre de una, y también se le dice si otro le recibió plata mientras tanto. Si no cambió nada, lo que está tocando no se vuelve a pintar
    const sale = async () => { await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); await a.quieto(); await p.waitForTimeout(450); }, todo = v.locator('[data-accion="todo"]');
    await sale(); await p.clock.fastForward(50000); await abre(); await todo.evaluate((b) => { b.dataset.mismo = 1; }); r.soltar(); await a.quieto(); await p.waitForTimeout(200); assert.deepEqual([await aviso.count(), await v.locator('[data-mismo]').count()], [0, 1]);
    await sale(); await p.clock.fastForward(20000); await abona(250000); await abre(); assert.equal(await aviso.count(), 0); r.soltar(); await aviso.waitFor(); await a.quieto();
    // desde Abonos: el cliente se elige con lo de hace un minuto
    await sale(); await a.ir('cartera/abonos'); await p.clock.fastForward(30000); await abona(260000); r.falla('getCartera', 'antes', 1); await main.getByRole('button', { name: 'Nuevo abono' }).click(); await v.getByRole('combobox', { name: 'Cliente' }).fill('alfa'); await p.getByRole('option', { name: /CLIENTE ALFA/ }).first().click(); await todo.waitFor(); assert.equal(await aviso.count(), 0); r.soltar(); await aviso.waitFor();
  }

  /** Lo que el otro acaba de hacer y la app todavía no tenía en lo que leyó hace un minuto: no se dice que ya no está, ni se muestra algo más viejo que lo que ya se ve. */
  async function deHaceUnMomento() {
    const { r, a, p, main, v, hoy, filas, cerrar } = await escena({ rol: 'admin', movil: true }), aviso = v.getByText('Acaba de cambiar: antes debía'), quien = async () => plano(await v.locator('.cart-quien').innerText()), sale = async () => { await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); await a.quieto(); await p.waitForTimeout(650); };
    const debe = async () => 'Debe ' + plano(await p.evaluate((n) => U.cop(n), (await a.aparte('getCartera')).find((c) => c.tercero_id === 'TE-000002').saldo)), tarde = () => r.falla('getCartera', 'antes', 1);
    // Estado de cuenta se abrió hace un minuto; el otro le recibe un abono al cliente y él lo escoge: la ventana muestra lo mismo que la pantalla
    await a.ir('cartera/estado'); await p.clock.fastForward(60000); await a.aparte('registrarAbono', { cliente_id: 'TE-000002', medio_id: 'CU-000002', monto: 270000, fecha: hoy }); await main.locator('[data-f="TE-000002"]').click(); await a.quieto(); await p.waitForTimeout(650);
    tarde(); await main.locator('[data-accion="abonar"]').click(); await v.locator('[data-accion="todo"]').waitFor(); await p.waitForTimeout(300); const ya = await debe(); assert.match(await quien(), new RegExp(ya.replace(/[$.]/g, '\\$&') + ' en')); assert.equal(await aviso.count(), 0);
    r.soltar(); await a.quieto(); await p.waitForTimeout(200); assert.match(await quien(), new RegExp(ya.replace(/[$.]/g, '\\$&') + ' en')); assert.equal(await aviso.count(), 0); await sale();
    // lo de ahora llega cuando ya está guardando: lo que salió no le cambia debajo
    await a.aparte('registrarAbono', { cliente_id: 'TE-000002', medio_id: 'CU-000002', monto: 280000, fecha: hoy }); tarde(); await main.locator('[data-accion="abonar"]').click(); await v.locator('select').first().selectOption('CU-000001'); await v.locator('.campo', { hasText: 'Valor' }).locator('input').first().fill('310000'); await p.waitForTimeout(450);
    r.falla('registrarAbono', 'sinRespuesta', 1); await v.locator('.dlg-pie .btn-pri').last().click(); await v.getByText('Guardando…').waitFor(); r.soltar(); await p.waitForTimeout(400); assert.deepEqual([await aviso.count(), await v.getByText('Guardando…').count()], [0, 1]); await p.clock.fastForward(1600); await p.getByText('Abono guardado.').first().waitFor(); await cerrar(); await a.quieto(); await p.waitForTimeout(450);
    // le hace una venta a crédito: el abono es a esa factura, no a la más vieja
    const libre = filas('equipos').find((e) => e.estado === 'disponible' && e.costo_total).id, nueva = await a.aparte('crearVenta', { cliente_id: 'TE-000002', tipo: 'credito', lineas: [{ equipo_id: libre, precio_cop: 9000000 }], confirmar_bajo_minimo: true, confirmar_cupo: true });
    await a.ir('ventas/facturas'); await main.locator('tbody tr', { hasText: nueva.numero }).first().click(); await v.getByRole('button', { name: 'Abonar', exact: true }).waitFor(); await p.waitForTimeout(650); tarde(); await v.getByRole('button', { name: 'Abonar', exact: true }).click(); await v.getByText('Consultando lo que debe').waitFor(); r.soltar();
    await v.locator('.cart-ren.elegida', { hasText: nueva.numero }).waitFor(); assert.equal(await v.getByText('ya no debe nada').count(), 0); await foto(a, 'factura-de-hace-un-momento');
    await v.locator('select').first().selectOption('CU-000001'); await v.locator('.campo', { hasText: 'Valor' }).locator('input').first().fill('510000'); await v.locator('.dlg-pie .btn-pri').last().click(); await p.getByText('Abono guardado.').first().waitFor();
    assert.equal((await a.aparte('listarAbonos', { desde: hoy, hasta: hoy })).abonos.find((x) => x.monto_cop === 510000).aplicado[0].numero, nueva.numero);
    // y un gasto que dejó por pagar
    await cerrar(); await a.quieto(); await p.waitForTimeout(450); await a.ir('compras/flete'); await main.getByRole('button', { name: 'Registrar flete u otro costo' }).waitFor(); await p.clock.fastForward(60000); await a.aparte('guardarGasto', { fecha: hoy, descripcion: 'Aviso de la vitrina', categoria_id: 'CG-000001', monto: 410000, por_pagar: true, moneda: 'COP' });
    await a.ir('finanzas/gastos'); await p.waitForTimeout(650); await main.getByRole('button', { name: 'Pagar Aviso de la vitrina' }).click(); await v.getByText('Falta $ 410.000').waitFor(); await v.getByRole('button', { name: 'Guardar pago' }).waitFor(); assert.equal(await p.getByText('ya no aparece').count(), 0);
  }

  /** Consignación, con la lista abierta desde antes: se factura el precio que se ve, y al corregir una cosa no se devuelve otra que cambiaron en otro aparato. */
  async function consignacion() {
    const { r, a, p, main, v, filas, cerrar } = await escena({ rol: 'admin', movil: true }), una = (id) => filas('consignaciones').find((c) => c.id === id), mia = (id) => main.locator('[data-id="' + id + '"]'), ultimo = (accion) => r.llegaron.filter((q) => q.action === accion).pop().data;
    await a.ir('cartera/consignacion'); const [x, y] = filas('consignaciones').filter((c) => c.estado === 'en_consignacion' && c.tercero_id === filas('consignaciones').find((d) => d.id === 'CO-000006').tercero_id).map((c) => c.id), visto = una(x).precio_pactado;
    await mia(x).locator('input[type=checkbox]').check(); await main.locator('[data-accion="vendio"]').first().click(); await v.getByText('A crédito', { exact: true }).click(); await a.aparte('editarConsignacion', { id: x, precio_pactado: visto + 260000, confirmar_minimo: true });
    await v.getByRole('button', { name: 'Registrar venta' }).click(); for (let i = 0; i < 40 && una(x).estado !== 'vendida'; i++) { if (await v.locator('[data-si]').count()) { await v.locator('[data-si]').click(); } await p.waitForTimeout(100); }
    assert.deepEqual([una(x).estado, filas('ventas').pop().total_cop], ['vendida', visto], 'se factura lo que decía la ventana'); await a.quieto(); await cerrar();
    const id = y || filas('consignaciones').find((c) => c.estado === 'en_consignacion').id; await a.quieto(); await p.waitForTimeout(450); await mia(id).getByRole('button', { name: 'Corregir' }).click(); await v.getByLabel('Nota').fill('Lo recoge el lunes'); await a.aparte('editarConsignacion', { id, precio_pactado: 9900000 }); await v.locator('.dlg-pie .btn-pri').click(); await main.getByText('Corregido: queda en $').waitFor();
    assert.deepEqual(ultimo('editarConsignacion'), { id, nota: 'Lo recoge el lunes' }); assert.deepEqual([una(id).precio_pactado, una(id).nota], [9900000, 'Lo recoge el lunes']); await main.getByText('Corregido: queda en $ 9.900.000').waitFor();
  }

  /** Un abono que Google demora más de un minuto, y la persona ya está en otra pantalla: esa pantalla se pone al día y sus ventanas se abren sin esperar a que termine. */
  async function lento() {
    const { r, a, p, main, v, saltar } = await escena({ rol: 'admin' });
    await a.ir('compras/porpagar'); await a.ir('inicio/ayuda'); await p.clock.fastForward(130000); await a.aparte('guardarPorPagar', { concepto: 'Vitrina', moneda: 'COP', valor: 90000 });
    await a.ir('cartera/porcobrar'); await main.locator('.cart-cobrar tr', { hasText: 'CLIENTE ALFA' }).getByRole('button', { name: /Abonar/ }).first().click(); await v.locator('select').first().selectOption('CU-000001'); await a.quieto(); await v.locator('.campo', { hasText: 'Valor' }).locator('input').first().fill('500000');
    r.falla('registrarAbono', 'retenida', 1); await v.locator('.dlg-pie .btn-pri').last().click(); await v.getByText('Guardando…').first().waitFor(); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); await saltar('compras/porpagar'); await main.getByText('Saldo anterior').first().waitFor();
    await p.clock.runFor(3000); await main.getByText('Vitrina').first().waitFor(); assert.doesNotMatch(await main.locator('.al-dia').innerText(), /Actualizando/); await main.getByText('Saldo anterior').first().click(); await v.waitFor(); await p.clock.runFor(1500); assert.equal(await p.locator('dialog.tapada').count(), 0, 'la ventana se puede usar'); await v.getByRole('button', { name: 'Pagar', exact: true }).waitFor(); await p.keyboard.press('Escape');
    r.sinFallas(); r.soltar(); await main.getByText('CLIENTE ALFA abonó $ 500.000').waitFor(); await a.quieto();
  }

  /** Equipos sin costo: escribe el costo de dos y, antes de guardar, llegan otros iguales de otra compra. Ese costo es de los dos que veía. */
  async function costos() {
    const { r, a, p, main, v, cerrar, filas } = await escena({ rol: 'admin' }); let n = 0;
    const recibe = (cuantos) => a.aparte('recibirLote', { bodega_id: 'BO-000001', producto_texto: 'IPHONE 99 PRUEBA', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', unidades: Array.from({ length: cuantos }, () => ({ serie: 'PRUEBA' + (100000 + ++n) })) }), grupo = main.locator('.eqp-grupo', { hasText: 'IPHONE 99' }), ruta = 'inventario/productos?ver=sincosto';
    const campo = grupo.locator('input').first(), pestana = () => main.getByRole('tab', { name: 'Equipos sin costo (' + filas('equipos').filter((e) => e.costo_total === '' && !e.pedido_linea_id && e.estado !== 'anulado').length + ')' }), vuelve = async () => { await p.clock.fastForward(310000); await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }); };
    const llego = async () => { await pestana().waitFor(); await main.locator('.al-dia', { hasText: 'Actualizado con lo último' }).waitFor(); }, igual = async (costo) => { await grupo.getByText('2 equipos').first().waitFor(); assert.deepEqual([await campo.inputValue(), await main.getByText('2 equipos con costo escrito').count()], [costo, 1]); };
    await recibe(2); await a.ir(ruta); await a.ir('inicio/ayuda'); await p.clock.fastForward(12000); await recibe(1); r.falla(/^(listarSinCosto|listarProductos)$/, 'antes', 9); await p.evaluate((x) => { location.hash = '#' + x; }, ruta); await grupo.getByText('2 equipos').first().waitFor();
    // se detiene a mirar la factura con el número por la mitad: ahí llega el otro, y sigue escribiendo donde iba
    await campo.click(); await p.keyboard.type('40000'); r.sinFallas(); r.soltar(); await p.clock.fastForward(1200); await llego(); await igual('40.000'); await p.keyboard.type('00'); await igual('4.000.000');
    // y otra vez cuando ya salió del campo, y cuando está en otra pestaña
    await p.evaluate(() => document.activeElement.blur()); await recibe(1); await vuelve(); await llego(); await igual('4.000.000'); await foto(a, 'costo-de-dos');
    await main.getByRole('tab', { name: /^Productos/ }).click(); await recibe(1); await vuelve(); await llego(); await pestana().click(); await igual('4.000.000');
    await main.getByRole('button', { name: 'Guardar costos' }).click(); await p.waitForFunction(() => document.querySelector('dialog[open] [data-si]') || document.querySelector('main .aviso.ok')); if (await v.locator('[data-si]').count()) await v.locator('[data-si]').click(); await main.locator('.aviso.ok').first().waitFor(); await a.quieto();
    assert.deepEqual(filas('equipos').filter((e) => /^PRUEBA1000/.test(e.serie)).map((e) => Number(e.costo_cop) || 0), [4000000, 4000000, 0, 0, 0]); await grupo.getByText('3 equipos').first().waitFor(); assert.equal(await campo.inputValue(), '', 'los que llegaron quedan pendientes');
    // con el cursor puesto y nada escrito todavía, igual: lo que escriba es de los que veía
    await recibe(1); await vuelve(); await llego(); await grupo.getByText('4 equipos').first().waitFor(); await campo.click(); await recibe(1); await vuelve(); await llego(); await p.keyboard.type('5000000'); await main.getByText('4 equipos con costo escrito').waitFor();
    // a uno le pone el suyo en su ficha: sale de la tarjeta, y lo que escribió ahí no se lo cambia
    const pend = () => filas('equipos').filter((e) => /^PRUEBA1000/.test(e.serie) && !Number(e.costo_cop)), guarda = async () => { await main.getByRole('button', { name: 'Guardar costos' }).click(); await main.locator('.aviso.ok').first().waitFor(); assert.equal(await v.locator('[data-si]').count(), 0, 'ninguno de los que se guardan tenía costo'); await a.quieto(); }, costo = (serie) => Number(filas('equipos').find((e) => e.serie === serie).costo_cop);
    const van = pend().map((e) => e.serie); await p.waitForTimeout(700); await grupo.locator('summary').click(); await grupo.getByRole('button', { name: van[1] }).click(); await p.waitForTimeout(700); await v.getByRole('button', { name: 'Cargar costo' }).click(); await v.locator('.campo', { hasText: 'Costo de compra' }).locator('input').first().fill('4700000'); await v.locator('.dlg-pie .btn-pri').last().click();
    await v.getByText('el costo quedó guardado').first().waitFor(); await cerrar(); await main.getByText('3 equipos con costo escrito').waitFor(); await a.quieto(); await p.waitForTimeout(700); await grupo.getByText('3 equipos').first().waitFor(); assert.equal(await campo.inputValue(), '5.000.000'); await guarda(); assert.deepEqual(van.map(costo), [5000000, 4700000, 5000000, 5000000, 0], 'el que llegó mientras escribía queda pendiente');
    // se lo ponen desde otro aparato con el número por la mitad: sigue escribiendo donde iba, y es solo para el que falta
    await recibe(1); await vuelve(); await grupo.getByText('2 equipos').first().waitFor(); await a.quieto(); await p.waitForTimeout(700); const [uno, dos] = pend(), otro = (e) => a.aparte('guardarCosto', { ids: [e.id], costo_cop: 4100000 });
    await campo.click(); await p.keyboard.type('33'); await otro(uno); await vuelve(); await llego(); await p.keyboard.type('00000'); await main.getByText('1 equipo con costo escrito · $ 3.300.000').waitFor(); assert.deepEqual([await campo.inputValue(), plano(await grupo.locator('.eqp-grupo-tit small').innerText())], ['3.300.000', '1 equipo']);
    // al que faltaba también, y llega uno nuevo: ese sale sin nada escrito
    await otro(dos); await recibe(1); await vuelve(); await llego(); assert.deepEqual([await campo.inputValue(), await main.getByRole('button', { name: 'Guardar costos' }).isDisabled(), pend().length], ['', true, 1]); await campo.click(); await p.keyboard.type('3600000'); await guarda(); assert.deepEqual([costo(uno.serie), costo(dos.serie), pend().length], [4100000, 4100000, 0]);
  }

  /** Les cobra a varios seguidos, les anota lo que contestaron o marca el recibo: deben lo mismo, y la lista no se queda sin responder mientras Google contesta. Después de un abono sí, hasta ver lo de ahora. */
  async function seguidos() {
    const { r, a, p, main, v, cerrar } = await escena({ rol: 'admin' }), fila = (quien) => main.locator('.cart-cobrar tbody tr', { hasText: quien }), toca = (quien, que) => fila(quien).getByRole('button', { name: que }).click({ timeout: 2000 }), apagada = async () => await main.locator('.rs-viejo').count() > 0, sale = []; let n = 0;
    const viva = () => p.waitForFunction(() => !document.querySelector('main .rs-viejo')), cobrado = (quien) => fila(quien).getByText('Último cobro hoy'), saldo = () => fila('CLIENTE BETA').locator('.cart-saldo').innerText();
    await p.evaluate(() => { window.mandados = 0; window.open = () => { window.mandados++; return {}; }; }); await a.ir('cartera/porcobrar');
    await p.route('**/exec', async (x) => { if (!/"getCartera"/.test(x.request().postData())) { await x.continue(); return; } const i = n++, y = await x.fetch(); await new Promise((ok) => { sale[i] = ok; }); await x.fulfill({ response: y }); }); // cada cartera que pide se queda en camino hasta que se le diga
    const piden = async (k) => { for (let i = 0; i < 100 && !sale[k - 1]; i++) await p.waitForTimeout(30); assert.equal(n, k); };
    await toca('CLIENTE ALFA', /^Cobrar/); await piden(1); assert.equal(await apagada(), false); await toca('CLIENTE DELTA', /^Cobrar/); await piden(2); assert.equal(await p.evaluate(() => window.mandados), 2, 'con un toque a cada uno');
    sale[0](); await p.waitForTimeout(200); sale[1](); for (const quien of ['CLIENTE ALFA', 'CLIENTE DELTA']) await cobrado(quien).waitFor();
    // la llamada tampoco. El abono sí, y lo que se había pedido antes de guardarlo no cuenta como lo de ahora
    await toca('CLIENTE BETA', /^Anotar/); await v.getByLabel('Qué contestó').fill('Consigna mañana'); await v.getByRole('button', { name: 'Guardar' }).click(); await piden(3); assert.equal(await apagada(), false); const debia = await saldo();
    await toca('CLIENTE BETA', /^Abonar/); await v.locator('select').first().selectOption('CU-000001'); await v.locator('.campo', { hasText: 'Valor' }).locator('input').first().fill('100000'); await v.locator('.dlg-pie .btn-pri').last().click(); await p.getByText('Abono guardado.').first().waitFor(); await cerrar(); await piden(4); assert.equal(await apagada(), true);
    sale[2](); await p.waitForTimeout(300); assert.deepEqual([await apagada(), await saldo()], [true, debia]); sale[3](); await viva(); assert.notEqual(await saldo(), debia); await p.unroute('**/exec'); await a.quieto();
    // si no alcanza a traer la lista, lo que deben sigue a la vista
    r.falla('getCartera', 'noSale', 9); await toca('CLIENTE BETA', /^Cobrar/); await main.getByText('Quedó guardado, pero la lista no se pudo actualizar.').waitFor(); assert.deepEqual([await apagada(), await fila('CLIENTE BETA').count()], [false, 1]); r.sinFallas(); await a.quieto(); await p.waitForTimeout(450);
    r.falla('getCartera', 'interno', 9); await toca('CLIENTE BETA', /^Anotar/); await v.getByLabel('Qué contestó').fill('No contestó'); await v.getByRole('button', { name: 'Guardar' }).click(); await main.locator('[data-fallo]').waitFor(); assert.equal(await main.locator('.cart-cobrar').count(), 0, 'si no es por el internet, no se queda la de antes'); r.sinFallas(); await a.quieto();
    // en Abonos: marcar el recibo no la frena; anular, sí
    await a.ir('cartera/abonos'); const abre = () => main.locator('.cart-abonos tbody tr').first().click(), espera = async () => { for (let i = 0; i < 100 && !r.detenidas(); i++) await p.waitForTimeout(30); assert.equal(r.detenidas(), 1); };
    r.falla('listarAbonos', 'antes', 1); await abre(); await v.getByLabel('Soporte enviado al cliente').click(); await espera(); assert.equal(await apagada(), false); await cerrar(); r.soltar(); await main.locator('.cart-abonos tbody tr').first().getByText('Enviado').waitFor(); await a.quieto();
    r.falla('listarAbonos', 'noSale', 9); await abre(); await v.getByLabel('Soporte enviado al cliente').click(); await main.getByText('Quedó guardado, pero la lista no se pudo actualizar.').waitFor(); assert.ok(await main.locator('.cart-abonos tbody tr').count() > 1); await cerrar(); r.sinFallas(); await a.quieto(); await p.waitForTimeout(450);
    r.falla('listarAbonos', 'antes', 1); await abre(); await v.getByRole('button', { name: 'Anular', exact: true }).click(); await v.getByLabel('Motivo').fill('Prueba'); await v.getByRole('button', { name: 'Anular abono' }).click(); await espera(); assert.equal(await apagada(), true); await cerrar(); r.soltar(); await viva(); await a.quieto();
    // en el estado de cuenta, igual
    await a.ir('cartera/estado?t=TE-000002'); r.falla('getEstadoCuenta', 'antes', 1); await main.locator('[data-accion="anotar"]').click(); await v.getByLabel('Qué contestó').fill('No contestó'); await v.getByRole('button', { name: 'Guardar' }).click(); await espera(); assert.equal(await apagada(), false); r.soltar(); await main.getByText('No contestó').first().waitFor(); await a.quieto();
  }

  /** Una venta, una entrega, un pedido o un lote que termina de guardarse cuando ya se está armando el siguiente: lo que lleva del siguiente no se borra. */
  async function borradores() {
    const { r, a, p, main, v, filas, saltar, cerrar, elige } = await escena({ rol: 'admin' }), libres = filas('equipos').filter((e) => e.estado === 'disponible' && e.costo_total), guardado = (k) => p.evaluate((x) => U.store.get(x), k), equipo = async (e) => { await main.locator('.imei-input').fill(e.imei); await main.locator('.imei-input').press('Enter'); await main.locator('.vta-linea, .cs-elegido').first().waitFor(); await p.waitForTimeout(500); await a.quieto(); };
    const sale = async () => { await main.getByText('Guardando…').waitFor(); await saltar('inicio/ayuda'); await main.getByText('¿Qué necesita hacer?').or(main.getByRole('searchbox')).first().waitFor(); }, llega = async () => { r.sinFallas(); r.soltar(); await p.waitForTimeout(400); await a.quieto(); };
    for (const [ruta, accion, clave, boton, i] of [['ventas/nueva', 'crearVenta', 'venta_borrador', '[data-guardar-venta]', 0], ['cartera/consignacion?tab=entregar', 'entregarConsignacion', 'entrega_borrador', '.barra-total .btn-pri', 2]]) {
      await a.ir(ruta); await elige('Cliente', 'beta'); await equipo(libres[i]); r.falla(accion, 'retenida', 1); await main.locator(boton).last().click(); await sale(); await saltar(ruta); await main.getByRole('button', { name: /^Descartar/ }).first().click();
      await elige('Cliente', 'gama'); await equipo(libres[i + 1]); await llega(); await cerrar(); const b = await guardado(clave); assert.ok(b, clave + ': lo que lleva del siguiente no se borra'); assert.equal((b.lineas || b.items).length, 1); assert.match(JSON.stringify(b), new RegExp(libres[i + 1].id));
      await a.ir('inicio/ayuda'); await a.ir(ruta); await main.locator('[data-borrador]').getByText('CLIENTE GAMA').first().waitFor(); await main.getByRole('button', { name: /^Descartar/ }).first().click(); await p.waitForTimeout(200);
    }
    // si retoma la que se está guardando, al quedar se le dice, y no la puede hacer dos veces
    await a.ir('inicio/ayuda'); await a.ir('ventas/nueva'); await elige('Cliente', 'beta'); await equipo(libres[4]); r.falla('crearVenta', 'retenida', 1); await main.locator('[data-guardar-venta]').click(); await sale(); await saltar('ventas/nueva'); await main.getByRole('button', { name: 'Seguir con esa' }).click(); await main.locator('.vta-linea').first().waitFor(); await llega();
    await main.getByText(/^Quedó guardada la factura \d+ de CLIENTE BETA/).waitFor(); await main.getByText('Ya no está disponible. Quítelo de la lista.').waitFor(); const van = filas('ventas').length; await main.locator('[data-guardar-venta]').click(); await main.getByText('ya se vendió en la factura').waitFor(); assert.equal(filas('ventas').length, van);
    await a.ir('inicio/ayuda'); await a.ir('ventas/nueva'); await main.getByRole('button', { name: /^Descartar/ }).first().click();
    // un pedido
    const pedido = async (prod, cuantos) => { await elige('Proveedor', 'usa'); await elige('Producto', prod); await main.getByLabel('Cantidad').first().fill(cuantos); await main.getByLabel(/^Valor de cada uno/).first().fill('900'); await main.getByLabel(/^Tasa de ese día/).first().fill('3650'); await a.quieto(); };
    await a.ir('compras/pedidos?nuevo=1'); await pedido('iphone 17', '2'); r.falla('guardarPedido', 'retenida', 1); await main.getByRole('button', { name: 'Guardar pedido' }).click(); await sale(); await saltar('compras/pedidos?nuevo=1'); await main.getByRole('button', { name: 'Empezar de cero' }).click(); await main.getByRole('button', { name: 'Empezar de cero' }).waitFor({ state: 'detached' }); await pedido('iphone', '7'); await llega(); await main.getByText(/^Pedido P-\d+ guardado/).waitFor();
    assert.equal(((await guardado('compras_pedido') || { lineas: [{}] }).lineas[0]).cantidad, 7, 'el pedido que sigue no se borra'); await saltar('inicio/ayuda'); await a.quieto(); await a.ir('compras/pedidos?nuevo=1'); await main.getByText('Este es el pedido que estaba escribiendo.').waitFor(); assert.equal(await main.getByLabel('Cantidad').first().inputValue(), '7'); await main.getByRole('button', { name: 'Empezar de cero' }).click();
    // un lote: al quedar, sus cajas salen del que lleva ahora, y la que leyó al volver sigue, aunque esa revisión conteste después
    const cajas = ['351111000000919', '351111000000927', '351111000000935', '351111000000943'], leer = async (x) => { await main.getByLabel('IMEI 1', { exact: true }).fill(x); await main.locator('[data-agregar]').click(); await main.locator('td', { hasText: x }).waitFor(); };
    await a.ir('compras/lote'); await main.getByLabel('Producto (modelo)').fill('IPHONE 15'); await leer(cajas[0]); await a.quieto(); r.falla('recibirLote', 'retenida', 1); await main.locator('[data-registrar-lote]').click(); await v.locator('[data-si]').click(); await sale(); await saltar('compras/lote'); await main.locator('td', { hasText: cajas[0] }).waitFor(); r.falla('buscarImei', 'antes', 1); await leer(cajas[1]); await llega();
    await main.locator('td', { hasText: cajas[0] }).waitFor({ state: 'detached' }); await main.locator('tr', { hasText: cajas[1] }).getByText('Listo').waitFor();
    assert.equal(filas('equipos').filter((e) => String(e.imei) === cajas[0]).length, 1); assert.deepEqual((await guardado('lote')).unidades.map((u) => u.imei), [cajas[1]], 'la que ya quedó sale; la nueva sigue');
    // la revisión de una caja que contesta cuando ya salió y volvió a entrar no le quita la que leyó después
    r.falla('buscarImei', 'antes', 1); await leer(cajas[2]); await saltar('inicio/ayuda'); await main.getByText('¿Qué necesita hacer?').or(main.getByRole('searchbox')).first().waitFor(); await saltar('compras/lote'); await main.locator('td', { hasText: cajas[2] }).waitFor(); await leer(cajas[3]); await llega();
    assert.deepEqual((await guardado('lote')).unidades.map((u) => u.imei), cajas.slice(1));
  }
};
