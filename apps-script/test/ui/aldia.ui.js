'use strict';
/**
 * Al volver a una pantalla se ve de una vez lo último que contestó Google, y lo de ahora llega por detrás (ver "lo de antes, mientras llega lo de ahora" en app.js).
 * Aquí se mira justo ese momento: que lo diga, que se ponga al día sola y quede como recién cargada, que nada se corra debajo del dedo y que con lo de antes no se pueda guardar nada.
 */
const { red } = require('../red');
const RATO = 130000;

module.exports = async ({ assert, foto }) => {
  const abiertas = [];
  /** Una persona con el reloj en la mano: lo visto hace más de 10 segundos ya cuenta como de antes. */
  async function escena(o) {
    const r = await red(), a = await r.persona(o), p = a.page, main = p.locator('main'), letrero = main.locator('.al-dia'), fijo = main.locator('[data-al-dia]'); abiertas.push(r);
    p.setDefaultTimeout(12000); await p.clock.install();
    const saltar = (ruta) => p.evaluate((x) => { location.hash = '#' + x; }, ruta); // sin esperar nada
    return {
      r, a, p, main, letrero, fijo, saltar, v: p.locator('dialog[open]').last(),
      /** Vuelve a una pantalla que ya había visto. Lo de ahora no llega hasta r.soltar(); o falla, si dice cómo. rato: hace cuánto la vio (ms). */
      async volver(ruta, que, falla, rato) {
        await a.ir(ruta); await a.ir('inicio/ayuda'); await p.clock.fastForward(rato || 11000);
        r.falla(que, falla || 'antes', falla ? 2 : 1); await saltar(ruta); // una lectura se repite sola una vez
        await (falla ? fijo : main.locator('.al-dia:not(:empty)')).waitFor(); if (!falla) assert.equal(await letrero.textContent(), 'Actualizando…');
      },
      alDia: () => p.waitForFunction(() => /con lo último/.test(document.querySelector('.al-dia').textContent)),
      texto: () => main.locator('> .pila').last().innerText(),
      /** Lo que se ve al cargarla sin nada en la memoria. */
      async deCero(ruta) { await a.ir('inicio/ayuda'); await p.evaluate(() => API.olvidar()); await a.ir(ruta); return main.locator('> .pila').last().innerText(); },
      /** La misma persona vende algo desde otro aparato. id: cuál equipo. */
      vender: (id) => a.aparte('crearVenta', { cliente_id: 'TE-000003', tipo: 'credito', lineas: [{ equipo_id: id || r.env.filas('equipos').find((e) => e.estado === 'disponible').id, precio_cop: 9000000 }], confirmar_bajo_minimo: true, confirmar_cupo: true })
    };
  }
  try {
    await Promise.all([seVeYSePoneAlDia(), ventanas(), nadaSeCorre()]);
    await Promise.all([alEntrar(), horasDespues(), porAdelantado(), elLetrero(), guardarYSalir(), malInternet()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  async function seVeYSePoneAlDia() {
    const { r, a, p, main, letrero, fijo, saltar, volver, alDia, texto, deCero, vender } = await escena({ rol: 'admin' }), filas = main.locator('.vta-lista tbody tr'), buscar = main.locator('input[type=search]').first();
    await volver('ventas/facturas', 'listarVentas'); const van = await filas.count(); assert.ok(van > 5 && r.detenidas() === 1, 'se ve antes de que Google conteste');
    // no cambió nada: no se vuelve a pintar
    await p.evaluate(() => { window.movio = 0; window.ojo = new MutationObserver((l) => { window.movio += l.length; }); window.ojo.observe(document.querySelector('main > .pila:last-child'), { childList: true, subtree: true, characterData: true, attributes: true }); });
    r.soltar(); await main.locator('.al-dia:empty').waitFor({ state: 'attached' }); assert.equal(await p.evaluate(() => window.movio + window.ojo.takeRecords().length), 0); assert.equal(await p.locator('.actualizando').count(), 0);
    // alguien vendió: se pone al día sola, y queda como recién cargada
    await vender(); await volver('ventas/facturas', 'listarVentas'); r.soltar(); await alDia(); assert.equal(await filas.count(), van + 1);
    const sola = await texto(); assert.equal(sola, await deCero('ventas/facturas'));
    // mientras escribe, espera; y no le quita lo que escribió. Y un Excel de lo de antes lo dice en el nombre
    await volver('ventas/facturas', 'listarVentas'); await vender(); const [excel] = await Promise.all([p.waitForEvent('download'), main.locator('[data-exportar]').first().click()]); assert.match(excel.suggestedFilename(), /^JOTA_facturas_[\d-]+_de_las_\d\d_\d\d\.xlsx$/); await buscar.click(); r.soltar(); await buscar.pressSequentially('CLIENTE', { delay: 150 }); assert.equal(await letrero.textContent(), 'Actualizando…');
    await alDia(); assert.equal(await buscar.inputValue(), 'CLIENTE'); assert.equal(await buscar.evaluate((n) => n === document.activeElement), true); await buscar.fill('');
    // sin internet: dice de qué hora es lo que ve, y se vuelve a intentar ahí mismo
    await vender(); await volver('ventas/facturas', 'listarVentas', 'noSale'); assert.match(await fijo.innerText(), /^No se pudo actualizar: esto es de las \d\d:\d\d\.\s*Intentar de nuevo$/); assert.equal(await letrero.textContent(), ''); assert.equal(await filas.count(), van + 2);
    await fijo.getByRole('button').click(); await alDia(); assert.equal(await filas.count(), van + 3); assert.equal(await fijo.count(), 0);
    // después de guardar algo nunca se ve lo de antes de guardar; y donde se cuenta o se compara, nunca
    await a.ir('inicio/ayuda'); await a.api('guardarTercero', { nombre: 'CLIENTE NUEVO', tipo: 'cliente' }); r.falla('listarVentas', 'antes', 1); await saltar('ventas/facturas'); await main.getByText('Cargando…').first().waitFor(); assert.equal(await filas.count(), 0); assert.equal(await letrero.textContent(), ''); r.soltar(); await a.quieto();
    await a.ir('inventario/contar'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla(/^listar/, 'antes', 9); await saltar('inventario/contar'); await p.waitForTimeout(250); assert.match(await texto(), /Cargando…/); assert.equal(await letrero.textContent(), ''); r.sinFallas(); r.soltar(); await a.quieto();
    // al otro día tampoco sirve lo de ayer
    await a.ir('ventas/facturas'); await a.ir('inicio/ayuda'); await p.clock.fastForward(await p.evaluate(() => new Date().setHours(24, 0, 30, 0) - Date.now())); r.falla('listarVentas', 'antes', 1); await saltar('ventas/facturas'); await main.getByText('Cargando…').first().waitFor(); assert.equal(await letrero.textContent(), ''); r.soltar(); await a.quieto();
  }

  /** Lo que se abre desde una lista usa los datos de esa lista: si son de hace rato, espera tapado. */
  async function ventanas() {
    const { r, a, p, main, letrero, fijo, saltar, volver, alDia, vender, v } = await escena({ rol: 'admin', movil: true }), abonar = (quien) => main.getByRole('button', { name: 'Abonar a CLIENTE ' + quien }), guardar = v.locator('.dlg-pie button').last(), espere = v.getByText('Trayendo lo último…');
    await volver('cartera/porcobrar', 'getCartera'); await abonar('ALFA').click(); await espere.waitFor(); assert.equal(await guardar.isVisible(), false, 'ni con lo de hace un momento'); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' });
    await main.getByRole('button', { name: 'Cobrar por WhatsApp a CLIENTE ALFA' }).click(); await espere.waitFor(); r.soltar(); await v.getByRole('button', { name: 'Enviar el mensaje' }).waitFor(); assert.equal(await espere.count(), 0); await p.keyboard.press('Escape'); await a.quieto();
    // y si llegó algo distinto, no se manda ni queda anotado sin que la persona lo toque
    await p.evaluate(() => { window.mandados = 0; window.open = () => { window.mandados++; }; }); await volver('cartera/porcobrar', 'getCartera'); await main.getByRole('button', { name: 'Cobrar por WhatsApp a CLIENTE ALFA' }).click(); await espere.waitFor(); await vender(); r.soltar(); await main.getByText('Llegaron cambios').waitFor(); await p.waitForTimeout(200); assert.deepEqual([await p.evaluate(() => window.mandados), r.veces('anotarCobro'), await p.locator('dialog[open]').count()], [0, 0, 0], 'no se manda solo'); await a.quieto();
    await volver('cartera/porcobrar', 'getCartera', '', RATO); await abonar('ALFA').click(); await espere.waitFor(); assert.equal(await guardar.isVisible(), false, 'tapada no se puede guardar'); assert.equal(await v.getByRole('button', { name: 'Cerrar' }).isVisible(), true); await foto(a, 'cortina');
    r.soltar(); await guardar.waitFor(); assert.equal(await espere.count(), 0, 'sin cambios se destapa'); await p.keyboard.press('Escape');
    await volver('cartera/porcobrar', 'getCartera', '', RATO); await abonar('ALFA').evaluate((b) => { b.click(); b.click(); }); await espere.waitFor(); assert.deepEqual(await p.locator('dialog[open]').evaluateAll((l) => l.map((d) => d.classList.contains('tapada'))), [true, true], 'dos a la vez: tapadas las dos'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); r.soltar(); await a.quieto();
    // le vendieron a otro: ese renglón quedó igual, y se vuelve a abrir sola con lo de ahora. Si fue a ese mismo, se cierra y lo dice
    await volver('cartera/porcobrar', 'getCartera', '', RATO); await abonar('ALFA').click(); await espere.waitFor(); await vender(); r.soltar(); await guardar.waitFor(); assert.equal(await espere.count(), 0); assert.match(await v.innerText(), /CLIENTE ALFA/); assert.equal(await letrero.textContent(), 'Actualizado con lo último'); await p.keyboard.press('Escape'); assert.equal(await fijo.count(), 0);
    await volver('cartera/porcobrar', 'getCartera', '', RATO); await abonar('BETA').click(); await espere.waitFor(); await vender(); r.soltar(); await main.getByText('Llegaron cambios: mire cómo quedó y, si hace falta, ábralo otra vez.').waitFor(); assert.equal(await p.locator('dialog[open]').count(), 0);
    await a.quieto(); await abonar('BETA').click(); await guardar.waitFor(); assert.equal(await espere.count(), 0, 'ya es de ahora'); await p.keyboard.press('Escape'); assert.equal(await fijo.count(), 0);
    // lo que llega de últimas no se lleva el aviso de por qué se cerró
    let llega; const tarde = new Promise((ok) => { llega = ok; }), cuenta = 'cartera/estado?t=TE-000003'; await a.ir(cuenta); await a.ir('inicio/ayuda'); await p.clock.fastForward(RATO); await p.route('**/exec', async (x) => { if (/"getCartera"/.test(x.request().postData())) await tarde; await x.continue(); }); r.falla('getEstadoCuenta', 'antes', 1); await saltar(cuenta);
    await main.getByRole('button', { name: /^Abonar a la factura/ }).first().click(); await espere.waitFor(); await a.aparte('registrarAbono', { cliente_id: 'TE-000003', medio_id: 'CU-000001', monto: 1001 }); r.soltar(); await main.getByText('Llegaron cambios').waitFor(); llega(); await alDia(); assert.equal(await main.getByText('Llegaron cambios').count(), 1); await p.unroute('**/exec'); await main.locator('.cart-cliente').click(); assert.equal(await fijo.count(), 0);
    await volver('cartera/porcobrar', 'getCartera', '', RATO); await abonar('ALFA').click(); await espere.waitFor(); r.falla('getCartera', 'noSale', 1); r.soltar(true); await p.clock.runFor(1500);
    await main.getByText('Se cerró "Nuevo abono" para no guardar con datos de antes.').waitFor(); assert.equal(await p.locator('dialog[open]').count(), 0);
    // la app vuelve a tocar el botón sola: si con lo de ahora ese botón ya no abre una ventana, sino que guarda o manda, no hace nada hasta que lo toque la persona
    await volver('ventas/facturas', 'listarVentas', '', RATO); await p.evaluate(() => { let veces = 0; window.mandados = 0; document.querySelector('main > .pila:last-child').prepend(U.h('button', { type: 'button', onClick: () => { if (!veces++) { U.modal('Prueba'); return; } UI.whatsapp('3001112233', 'Hola'); API.llamar('guardarTercero', { nombre: 'LO TOCA LA PERSONA', tipo: 'cliente' }).then(() => { window.quedo = 'sí'; }, (e) => { window.quedo = e.message; }); } }, 'Tocar')); });
    const tocar = main.getByRole('button', { name: 'Tocar' }), queda = () => p.waitForFunction(() => window.quedo).then(() => p.evaluate(() => { const x = [window.quedo, window.mandados]; window.quedo = ''; return x; })); await tocar.click(); await espere.waitFor(); await vender(); r.soltar();
    assert.deepEqual([await queda(), r.veces('guardarTercero')], [['Esto acaba de cambiar: mire cómo quedó y tóquelo otra vez.', 0], 0]); await main.getByText('Llegaron cambios').waitFor(); await tocar.click(); assert.deepEqual([await queda(), r.veces('guardarTercero')], [['sí', 1], 1]); await a.quieto();
    // con el teclado: lo que se teclea mientras está tapada no la cierra, y al destaparse el cursor está donde iba
    await volver('inicio/resumen', 'getInicio', '', RATO); await main.getByRole('button', { name: 'Fijar a mano' }).click(); await espere.waitFor(); await p.keyboard.press('Space'); await p.keyboard.press('Enter'); assert.equal(await espere.isVisible(), true, 'sigue abierta'); r.soltar(); await guardar.waitFor(); await p.keyboard.type('3900'); assert.equal(await v.getByRole('textbox').inputValue(), '3900'); await p.keyboard.press('Escape');
    // la que no usa nada de la lista abre de una, y ya se puede ir escribiendo
    await volver('finanzas/categorias', 'listarCategorias', '', RATO); await main.getByRole('button', { name: '＋ Nueva categoría' }).click(); await p.keyboard.type('VARIOS'); assert.equal(await v.getByRole('textbox').first().inputValue(), 'VARIOS'); await p.keyboard.press('Escape'); r.soltar(); await a.quieto();
    // la factura trae lo suyo: no espera, y la lista de atrás no se mueve hasta que la cierre
    await volver('ventas/facturas', 'listarVentas'); await vender(); const filas = main.locator('.vta-lista tbody tr'), van = await filas.count(); await filas.first().click(); await v.locator('.soporte').first().waitFor(); assert.equal(await espere.count(), 0);
    r.soltar(); await p.waitForTimeout(700); assert.equal(await filas.count(), van); assert.equal(await letrero.textContent(), 'Actualizando…');
    // se quedó diez minutos mirándola: lo que llegó tampoco es ya lo de ahora
    await vender(); await p.clock.fastForward(600000); await v.getByRole('button', { name: 'Cerrar' }).first().click(); await filas.nth(van + 1).waitFor(); await a.quieto(); assert.equal(await filas.count(), van + 2);
  }

  /** Cuando llega algo, lo que se está mirando se queda donde estaba; y si no se puede, el toque que ya venía en camino no cae en otra cosa. */
  async function nadaSeCorre() {
    const { r, a, p, main, fijo, saltar, volver, alDia, vender, v } = await escena({ rol: 'admin' }), alto = (sel, dice) => p.evaluate(([s, t]) => Math.round([...document.querySelectorAll(s)].find((x) => x.textContent.includes(t)).getBoundingClientRect().top), [sel, dice]);
    const filas = main.locator('.vta-lista tbody tr'), numero = (i) => filas.nth(i).locator('td').first().innerText();
    // sin haber bajado la página se queda arriba, donde llega lo más nuevo
    await volver('ventas/facturas', 'listarVentas'); const van = await filas.count(), primera = await numero(0), y = () => p.evaluate(() => window.scrollY); await vender(); r.soltar(); await alDia(); assert.equal(await filas.count(), van + 1); assert.equal(await numero(1), primera); assert.equal(await y(), 0, 'la página se corrió'); await a.quieto();
    // si ya había bajado, lo que miraba se queda en su sitio
    await volver('ventas/facturas', 'listarVentas'); await p.evaluate(() => window.scrollTo(0, 150)); await p.waitForTimeout(80); assert.equal(await y(), 150); const una = await numero(5), estaba = await alto('.vta-lista tbody tr', una); await vender(); r.soltar(); await alDia(); assert.equal(await filas.count(), van + 2); assert.equal(await numero(6), una); assert.ok(Math.abs(await alto('.vta-lista tbody tr', una) - estaba) <= 1, 'la fila se corrió');
    // las listas que se corren por dentro, y el cliente que tenía señalado con las flechas
    await a.ir('ventas/nueva'); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); r.falla(/^listar/, 'antes', 9); await saltar('ventas/nueva'); await main.locator('.al-dia:not(:empty)').waitFor();
    await main.locator('.selec-lista').evaluate((n) => { n.scrollTop = 120; }); const eq = main.locator('.selec-lista [data-eq]').nth(4), imei = (await eq.locator('small').innerText()).match(/\d{15}/)[0], ahi = await alto('.selec-lista [data-eq]', imei);
    const vendido = await main.locator('.selec-lista [data-eq]').first().getAttribute('data-eq'); await vender(vendido); await a.aparte('guardarTercero', { nombre: 'AAA PRIMERO', tipo: 'cliente' });
    const cliente = main.getByRole('combobox', { name: 'Cliente' }); await cliente.click(); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowDown'); const senalado = await main.locator('.combo-lista .foco span').innerText(); r.sinFallas(); r.soltar(); await alDia();
    assert.equal(await main.locator('[data-eq="' + vendido + '"]').count(), 0); assert.ok(Math.abs(await alto('.selec-lista [data-eq]', imei) - ahi) <= 1, 'el equipo se corrió'); assert.match(await main.locator('.combo-lista').first().innerText(), /AAA PRIMERO/); assert.equal(await main.locator('.combo-lista .foco span').innerText(), senalado); await p.keyboard.press('Enter'); assert.equal(await cliente.inputValue(), senalado); await p.evaluate(() => U.store.del('venta_borrador'));
    // una tabla corrida de lado se queda corrida
    await p.setViewportSize({ width: 320, height: 900 }); await volver('inicio/resumen', 'getInicio'); const negocio = main.locator('.rs-negocio'), corrida = await negocio.evaluate((n) => { n.style.width = '180px'; n.scrollLeft = 30; return n.scrollLeft; }); assert.ok(corrida > 0); await p.addStyleTag({ content: '.rs-negocio { width: 180px }' }); await vender(); r.soltar(); await alDia(); assert.equal(await negocio.evaluate((n) => n.scrollLeft), corrida);
    // aquí cabe todo y no hay para dónde correr la página: la factura nueva empuja a las demás
    await p.setViewportSize({ width: 1280, height: 2600 }); await volver('ventas/facturas', 'listarVentas'); const caja = await filas.nth(3).boundingBox(), quiere = await numero(3); await vender();
    await p.evaluate(([x, y]) => { window.toque = new Promise((listo) => { const l = document.querySelector('.al-dia'), ojo = new MutationObserver(() => { if (!/con lo último/.test(l.textContent)) return; ojo.disconnect(); setTimeout(() => { const n = document.elementFromPoint(x, y); n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y })); listo([n.closest('tr').innerText, document.querySelectorAll('dialog[open]').length]); }, 60); }); ojo.observe(l, { childList: true }); }); }, [caja.x + 200, caja.y + 12]);
    r.soltar(); const [cayo, abrio] = await p.evaluate(() => window.toque); assert.ok(!cayo.includes(quiere), 'debajo del dedo quedó otra'); assert.equal(abrio, 0, 'ese toque no cuenta'); await a.quieto(); await filas.nth(4).click(); await v.getByText(quiere).first().waitFor(); await p.keyboard.press('Escape');
    // el aviso de arriba tampoco empuja, ni al salir ni al irse. Y se va solo apenas vuelve el internet
    await p.setViewportSize({ width: 390, height: 700 }); await volver('ventas/facturas', 'listarVentas'); const otra = await numero(2), estuvo = await alto('.vta-lista tbody tr', otra), quieta = async (que) => assert.ok(Math.abs(await alto('.vta-lista tbody tr', otra) - estuvo) <= 1, que);
    r.falla('listarVentas', 'noSale', 1); r.soltar(true); await p.clock.runFor(1500); await fijo.waitFor(); await quieta('al salir el aviso'); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await fijo.waitFor({ state: 'detached' }); await quieta('al irse el aviso'); await a.quieto();
  }

  /** Paga una deuda, cierra la ventana sin esperar y se va: cuando el pago termina ya está en otra pantalla, que se había armado con lo de antes de pagar. */
  async function guardarYSalir() {
    const { r, a, p, main, letrero, fijo, saltar, alDia, deCero, v } = await escena({ rol: 'admin' }), debe = () => main.locator('.kpi').first().innerText(), pagar = main.getByRole('button', { name: /^Pagar/ }).first(), apagado = () => main.locator('> .pila').last().evaluate((n) => getComputedStyle(n).opacity < 1), hecho = main.locator('> .mensajes .aviso.ok');
    const paga = async () => {
      await a.ir('compras/porpagar'); await pagar.click(); await v.locator('select').first().selectOption({ index: 1 }); await v.locator('.num-caja input').first().fill('100'); r.falla('pagarProveedor', 'antes', 1); await v.locator('.dlg-pie .btn-pri').click(); await v.getByText('Guardando…').waitFor(); await v.getByRole('button', { name: 'Cerrar' }).click();
    }, pagaYSale = async () => { await paga(); await a.ir('compras/proveedores'); await a.ir('compras/porpagar'); };
    await pagaYSale(); const antes = await debe(); r.soltar(); r.falla(/^listar/, 'antes', 9); await hecho.waitFor(); assert.match(await hecho.innerText(), /^Pagó 100/); assert.equal(await debe(), antes); assert.equal(await letrero.textContent(), 'Actualizando…', 'lo dice'); assert.equal(await apagado(), true, 'y se ve apagado');
    await pagar.click(); await v.getByText('Trayendo lo último…').waitFor(); assert.equal(await v.locator('.dlg-pie .btn-pri').isVisible(), false, 'no deja pagar otra vez con lo de antes'); await foto(a, 'despues_de_pagar');
    r.sinFallas(); r.soltar(); await v.waitFor({ state: 'detached' }); await main.getByText('Llegaron cambios').waitFor(); assert.notEqual(await debe(), antes); assert.equal(await apagado(), false); assert.match(await hecho.innerText(), /^Pagó 100/);
    // y si justo ahí se va el internet: ni se borra que ya pagó, ni la deuda se queda como si nada
    await a.quieto(); await pagaYSale(); const deuda = await debe(); r.falla(/^listar/, 'noSale', 999); r.soltar(); await hecho.waitFor(); for (let i = 0; i < 40 && !await fijo.count(); i++) { await p.clock.fastForward(1500); await p.waitForTimeout(30); }
    assert.match(await fijo.innerText(), /^No se pudo actualizar: esto es de las/); assert.match(await hecho.innerText(), /^Pagó 100/); assert.equal(await main.getByText('Intente de nuevo').count(), 0); assert.equal(await debe(), deuda); assert.equal(await apagado(), true);
    r.sinFallas(); await fijo.getByRole('button').click(); await alDia(); assert.notEqual(await debe(), deuda); assert.equal(await apagado(), false);
    // termina cuando la otra pantalla va por la mitad: ya le llegaron los saldos, y los movimientos no. Los saldos son de antes de pagar
    await paga(); r.falla('getMovimientos', 'noSale', 1); await saltar('finanzas/bancos'); await p.waitForTimeout(300); r.soltar(); await hecho.waitFor(); await a.quieto();
    const saldos = await main.locator('.bco-cuentas').innerText(); await deCero('finanzas/bancos'); assert.equal(saldos, await main.locator('.bco-cuentas').innerText(), 'los saldos, con lo que se acaba de pagar');
    // o cuando todavía no le ha llegado nada: lo que viene en camino puede ser de antes. Se pide otra vez de una, sin aguardar a que llegue eso
    r.falla('getResumen', 'antes', 1); await saltar('finanzas/resumen'); for (let i = 0; i < 100 && !r.detenidas(); i++) await p.waitForTimeout(30); const cifras = main.locator('.rs-portada').first(); assert.equal(await cifras.count(), 0);
    await p.evaluate(() => API.llamar('anotarCobro', { cliente_id: 'TE-000003', como: 'llamada', nota: 'Llamar mañana' }, { op: API.nuevaOp() })); await cifras.waitFor({ timeout: 5000 }); assert.equal(r.detenidas(), 1); assert.equal(await letrero.textContent(), ''); r.soltar(); await a.quieto();
  }

  /** Google lento, una consulta que se queda pegada, el internet que se va y vuelve, y a quien le quitan el permiso con la app abierta. */
  async function malInternet() {
    const { r, a, p, main, letrero, fijo, saltar, volver, v } = await escena({ rol: 'admin' }), plata = /\$\s*[\d.]{5,}/;
    // a los 12 segundos lo dice, también en la ventana que espera; y al volver a entrar no se sigue esperando la que quedó pegada
    await volver('cartera/porcobrar', 'getCartera', '', RATO); await main.getByRole('button', { name: /^Abonar a/ }).first().click(); await v.getByText('Trayendo lo último…').waitFor(); await p.clock.fastForward(12000); await v.getByText('Google se está demorando').waitFor(); assert.match(await fijo.innerText(), /Google se está demorando/); await p.keyboard.press('Escape');
    const n = r.veces('getCartera'); await saltar('inicio/ayuda'); await saltar('cartera/porcobrar'); await main.locator('.cart-cobrar').waitFor(); await a.quieto(); assert.equal(r.veces('getCartera'), n + 1); assert.equal(await letrero.textContent(), ''); assert.equal(r.soltar(), 1, 'la pegada todavía no contestaba');
    // después de guardar también: la lista apagada no se queda sin decir por qué
    await main.getByRole('button', { name: /^Anotar/ }).first().click(); await v.locator('.dlg-pie .btn-pri').waitFor(); await v.getByRole('button').filter({ hasText: /^(No contestó|Llamada)/ }).first().click(); r.falla('getCartera', 'antes', 1); await v.locator('.dlg-pie .btn-pri').click(); await v.waitFor({ state: 'detached' }); await p.clock.fastForward(12000); await fijo.getByText('Google se está demorando').waitFor(); r.soltar(); await fijo.waitFor({ state: 'detached' });
    // creó una categoría mientras llegaba lo de ahora, y ahí se fue el internet: lo dice una sola vez
    await volver('finanzas/categorias', 'listarCategorias'); await main.getByRole('button', { name: '＋ Nueva categoría' }).click(); await v.getByRole('textbox').first().fill('VARIOS'); await v.getByText('Operativo', { exact: true }).click(); r.falla(/^(get|lista)/, 'noSale', 999); await v.locator('.dlg-pie .btn-pri').click();
    const otraVez = main.getByRole('button', { name: 'Intentar de nuevo' }); await otraVez.waitFor(); r.soltar(true); await main.locator('.al-dia:empty').waitFor({ state: 'attached' }); assert.equal(await otraVez.count(), 1); r.sinFallas(); await otraVez.click(); await main.getByText('VARIOS', { exact: true }).waitFor(); await a.quieto();
    // volvió el internet y pidió otras fechas: lo que se ve ya es de ahora, y el aviso no se queda
    await volver('ventas/facturas', 'listarVentas', 'noSale'); assert.match(await p.evaluate(() => U.deAntes()), /^_de_las_/); await main.getByRole('button', { name: 'Año', exact: true }).click(); await fijo.waitFor({ state: 'detached' }); await a.quieto(); assert.equal(await p.evaluate(() => U.deAntes()), '');
    // con el estado de cuenta a la vista y la lista de clientes en camino, buscar otro no dice que no existe
    await volver('cartera/estado?t=TE-000002', /^(getEstadoCuenta|getCartera|listarTerceros)$/); r.falla(/^(get|listar)/, 'antes', 9); await saltar('inicio/ayuda'); await p.evaluate(() => API.olvidar()); r.sinFallas(); r.soltar(); r.falla('listarTerceros', 'antes', 1); await saltar('cartera/estado?t=TE-000002'); await main.locator('.cart-cliente').waitFor(); await main.getByRole('combobox', { name: 'Cliente' }).fill('beta'); await main.locator('.combo-lista').getByText('Cargando la lista…').waitFor(); r.soltar(); await main.getByRole('option', { name: /CLIENTE BETA/ }).waitFor(); await p.keyboard.press('Escape');
    // ya no es administrador: nada de lo que había visto sigue a la vista, y le dice por qué
    await a.ir('finanzas/resumen'); await a.ir('finanzas/bancos'); assert.match(await main.innerText(), plata); await a.ir('inicio/ayuda'); await p.clock.fastForward(11000); const [titulos, ...usuarios] = r.env.libro.getSheets().find((h) => /usuarios/i.test(h.getName())).datos; usuarios.find((f) => f[titulos.indexOf('email')] === 'admin@ejemplo.com')[titulos.indexOf('rol')] = 'asistente'; r.env.ctx.reiniciarCache_();
    await saltar('finanzas/bancos'); await main.getByText('Su usuario no tiene permiso para esta acción.').first().waitFor(); assert.doesNotMatch(await main.innerText(), plata); assert.equal(await fijo.count(), 0);
    await saltar('finanzas/resumen'); await main.getByText('Su usuario no tiene permiso para esta acción.').first().waitFor(); r.falla('getResumen', 'antes', 1); await p.evaluate(() => window.dispatchEvent(new CustomEvent('jota:viejo'))); await p.waitForTimeout(300); assert.doesNotMatch(await main.innerText(), plata, 'ni al ponerse al día'); r.soltar();
  }

  /** Al recargar no se espera a que Google confirme la sesión; si venció, o entra otra persona, no queda nada de lo que se veía. */
  async function alEntrar() {
    const { r, a, p, main, letrero, volver } = await escena({ rol: 'admin' });
    await a.ir('ventas/facturas'); r.falla('ping', 'antes', 1); await p.addInitScript(() => { window.vio = 0; new MutationObserver(() => { if (document.querySelector('[data-servidor]')) window.vio++; }).observe(document, { childList: true, subtree: true }); });
    await p.reload(); await main.locator('.vta-lista tbody tr').first().waitFor(); assert.equal(r.detenidas(), 1); r.soltar(); await a.quieto(); await p.evaluate(() => sessionStorage.removeItem('jota_servidor')); await p.reload(); await a.quieto(); assert.equal(await p.evaluate(() => window.vio), 0, 'no parpadea "Falta actualizar el servidor"');
    await volver('ventas/facturas', 'listarVentas'); await a.vencer(); r.soltar(); await p.locator('[data-google]').waitFor(); assert.equal(await p.locator('main').count(), 0); await a.entrar('admin'); assert.equal(await letrero.textContent(), '');
    // sale el administrador y entra el asistente en la misma pestaña
    const rutas = ['inicio/resumen', 'inventario/general', 'ventas/facturas', 'cartera/porcobrar', 'ventas/clientes']; for (const x of rutas) await a.ir(x);
    await p.getByRole('button', { name: 'Salir', exact: true }).click(); await p.locator('[data-google]').waitFor();
    await p.evaluate(() => { window.vio = []; new MutationObserver(() => { const t = (document.querySelector('#app').innerText.match(/ganancia|utilidad|costo|Actualizando/i) || [])[0]; if (t) window.vio.push(location.hash + ' ' + t); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    const n = r.llegaron.length; await a.entrar('asistente'); for (const x of rutas) await a.ir(x);
    assert.deepEqual(await p.evaluate(() => window.vio), [], 'ni un instante'); const pidio = r.llegaron.slice(n).map((q) => q.action); ['getInicio', 'listarEquipos', 'listarVentas', 'getCartera', 'listarTerceros'].forEach((x) => assert.ok(pidio.includes(x), x));
  }

  /** Dejó la app abierta y volvió más tarde. Hasta que la sesión se pueda haber vencido se ve lo de antes; después no, porque quien abre el computador puede ser otra persona. */
  async function horasDespues() {
    const r = await red(); abiertas.push(r); const a = await r.persona({ rol: 'admin', sinEntrar: true }), p = a.page, main = p.locator('main'), letrero = main.locator('.al-dia'), dia = r.env.ctx.hoyISO_(), plata = /\$\s*[\d.]{5,}|[1-9][\d.]* USDT/;
    const salta = (ruta) => p.evaluate((x) => { location.hash = '#' + x; }, ruta), alas = (h) => p.clock.setSystemTime(new Date(dia + 'T' + h + ':00-05:00')), nada = async (que) => assert.doesNotMatch(await p.locator('#app').innerText(), plata, que); // el computador dormido: ningún reloj de la app corre
    p.setDefaultTimeout(12000); await p.clock.install({ time: new Date(dia + 'T06:00:00-05:00') }); await p.goto(r.url); await a.entrar('admin');
    await a.ir('finanzas/bancos'); assert.match(await main.innerText(), plata); await a.ir('inicio/ayuda'); await alas('11:00'); r.falla(/^(get|listar)/, 'antes', 9); await salta('finanzas/bancos'); await main.locator('.al-dia:text-is("De las 06:00 · actualizando…")').waitFor(); assert.match(await main.innerText(), plata); r.sinFallas(); r.soltar(); await a.quieto();
    // un pedido a medio escribir lleva valores en USDT, y se arma sin pedirle nada a Google
    await a.ir('compras/pedidos?nuevo=1'); await main.getByLabel('Cantidad').first().fill('12'); await main.getByLabel('Valor de cada uno').first().fill('873'); await main.getByText('10.476').first().waitFor(); await p.waitForTimeout(400);
    // seis horas después, sin haber cerrado la pestaña: ni con Google lento, ni sin internet
    await a.vencer(); await alas('17:00'); r.falla(/./, 'noSale', 999); await p.reload(); await p.getByText('Verificando la sesión…').waitFor(); await nada('al recargar'); await p.clock.runFor(1600); await p.getByRole('button', { name: 'Intentar de nuevo' }).waitFor(); await nada('sin internet'); assert.equal(await p.locator('main').count(), 0);
    r.sinFallas(); await p.getByRole('button', { name: 'Intentar de nuevo' }).click(); await p.getByText('Su sesión venció. Ingrese de nuevo.').waitFor(); await a.entrar('admin'); await a.quieto(); assert.equal(await main.getByLabel('Valor de cada uno').first().inputValue(), '873', 'lo que escribía no se perdió');
    await p.evaluate(() => { U.store.del('compras_pedido'); }); await p.goto(r.url + '#inicio/ayuda'); await p.reload(); await a.quieto(); await a.ir('finanzas/bancos'); await a.ir('inicio/ayuda'); await a.vencer(); await alas('23:00'); r.falla(/./, 'antes', 99); await salta('finanzas/bancos'); await main.getByText('Cargando…').first().waitFor(); await nada('al cambiar de pantalla'); assert.equal(await letrero.textContent(), '');
    r.sinFallas(); r.soltar(); await p.locator('[data-google]').waitFor(); await a.entrar('admin'); assert.match(await main.innerText(), plata);
    // la sesión se venció mientras abría y alcanzó a escribir algo: al volver a entrar, los equipos salen sin tener que pedirlos otra vez
    await a.ir('inicio/ayuda'); await p.evaluate(() => API.olvidar()); r.falla(/^(get|listar)/, 'antes', 9); await salta('ventas/nueva'); await main.getByLabel(/^Observación/).fill('Con caja'); await a.vencer(); r.sinFallas(); r.soltar(); await p.locator('[data-google]').waitFor(); await a.entrar('admin'); await main.locator('[data-eq]').first().waitFor(); assert.equal(await main.getByLabel(/^Observación/).inputValue(), 'Con caja'); assert.equal(await main.getByText('Ingrese de nuevo').count(), 0);
  }

  /** Lo que casi todas las pantallas usan se trae sin afán, de a dos: así abren de una también la primera vez. */
  async function porAdelantado() {
    const r = await red(); abiertas.push(r); r.falla('getInicio', 'antes', 1); const a = await r.persona({ rol: 'asistente', adelantar: true, sinEntrar: true }), p = a.page, main = p.locator('main');
    await p.goto(r.url); await p.evaluate(() => { window.credencial = 'tok-asistente'; }); await p.locator('[data-google]').click(); await main.getByText('Cargando…').first().waitFor(); await p.waitForTimeout(2600); assert.deepEqual(r.llegaron.filter((q) => /^(listar|getCartera)/.test(q.action)), [], 'primero lo que la persona está esperando');
    const hasta = async (listo) => { for (let i = 0; i < 80 && !listo(); i++) await p.waitForTimeout(100); await p.waitForTimeout(300); };
    r.soltar(); r.falla(/^listar/, 'antes', 9); await hasta(() => r.detenidas() > 1); assert.equal(r.detenidas(), 2, 'de a dos'); r.sinFallas(); r.soltar(); await hasta(() => r.veces('listarVentas'));
    const n = r.llegaron.length; for (const x of ['inventario/general', 'ventas/facturas', 'cartera/porcobrar']) { await p.evaluate((h) => { location.hash = '#' + h; }, x); await p.waitForTimeout(150); assert.doesNotMatch(await main.innerText(), /Cargando…/, x); }
    assert.deepEqual(r.llegaron.slice(n).map((q) => q.action).filter((x) => x !== 'getEmpresa'), [], 'con los mismos datos que piden las pantallas'); // el nombre del negocio es para los mensajes: ninguna lo espera
  }

  /** El letrero no mueve nada ni se corta, tampoco en un celular angosto. */
  async function elLetrero() {
    const { r, a, p, letrero, volver, main } = await escena({ rol: 'admin', movil: true });
    for (const ancho of [360, 390, 700, 900, 1280]) {
      const cajas = () => main.locator('.top > *, .top-der > .btn, > .pila').evaluateAll((l) => l.map((n) => { const c = n.getBoundingClientRect(); return [c.left, c.top, c.width].map(Math.round).join(' '); }));
      await p.setViewportSize({ width: ancho, height: 800 }); await a.ir('ventas/facturas'); await p.clock.fastForward(5000); const sin = await cajas();
      await a.ir('inicio/ayuda'); await p.clock.fastForward(360000); r.falla('listarVentas', 'antes', 1); await p.evaluate(() => { location.hash = '#ventas/facturas'; }); await main.locator('.al-dia:not(:empty)').waitFor();
      assert.match(await letrero.textContent(), /^De las \d\d:\d\d · actualizando…$/, 'de hace más de 5 minutos: dice la hora'); assert.deepEqual(await cajas(), sin, ancho + ' px'); if (ancho < 641 || ancho > 1100) assert.equal(await letrero.evaluate((n) => n.scrollWidth > n.clientWidth + 1), false, 'se corta a ' + ancho); assert.equal(await a.desborda(), false);
      assert.equal(await letrero.evaluate((n) => { const c = n.getBoundingClientRect(), t = document.querySelector('.top-izq').getBoundingClientRect(), u = n.parentNode.getBoundingClientRect(); return c.left >= 0 && (innerWidth > 1100 || c.left >= u.left - 1) && (c.top >= t.bottom || c.left >= t.right); }), true, 'pisa el título o se sale a ' + ancho);
      await foto(a, 'letrero_' + ancho); r.soltar(); await a.quieto();
    }
  }
};
