'use strict';
/** Inicio: el buscador único (con teclado, lector USB, cámara y celular), "Puesta al día", las alertas nuevas y "Si vende todo lo que hay". Sobre los datos ficticios de la demostración. */

module.exports = async ({ abrir, assert, foto }) => {
  const t = await abrir({ rol: 'admin' }), p = t.page;
  const CAJA = '.ini-cuadro input', txt = (s, pag) => (pag || p).locator(s).first().innerText().then((x) => x.replace(/\s+/g, ' ').trim());
  const hash = (pag) => (pag || p).evaluate(() => decodeURIComponent(location.hash));
  const grupos = (pag) => (pag || p).locator('[data-grupo]').evaluateAll((l) => l.map((x) => x.getAttribute('data-grupo')));
  const listo = (pag) => (pag || p).waitForFunction(() => document.querySelector('.ini-resultados') && !document.querySelector('.ini-buscar .rs-viejo'));
  const buscar = async (texto, pag) => { await (pag || p).fill(CAJA, texto); await (pag || p).waitForTimeout(320); await listo(pag); };

  // ---------- Buscador: computador ----------
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Buscar IMEI, cliente o factura', 'el cursor queda listo para el lector');
  assert.equal(await p.locator('.ini-resultados').count(), 0, 'sin escribir no sale nada');
  const equipos = await t.api('listarEquipos'), [e1, e2] = equipos.filter((e) => e.estado === 'disponible'), cartera = await t.api('getCartera'), c = cartera[0];
  // Sale mientras escribe, con el estado y dónde está
  await buscar(e1.modelo.toLowerCase());
  assert.deepEqual((await grupos()).slice(0, 1), ['equipos']);
  assert.match(await txt('[data-grupo="equipos"] .rs-item'), /IMEI \d{15} · BODEGA .* Disponible/);
  // El lector escribe el IMEI y manda Enter de una vez: se abre su ficha. Al cerrarla, lo que se lea después reemplaza lo de antes.
  for (const e of [e1, e2]) {
    if (e === e1) await p.fill(CAJA, '');
    await p.keyboard.type(e.imei); await p.keyboard.press('Enter');
    await p.waitForSelector('dialog.eqp-ficha[open]'); await t.quieto();
    assert.match(await txt('dialog[open]'), new RegExp(e.imei));
    await p.keyboard.press('Escape');
    assert.equal(await p.inputValue(CAJA), e.imei);
  }
  assert.equal((await hash()).split('?')[1], 'q=' + e2.imei, 'la búsqueda queda en la dirección');
  // Lo mismo si cierra con el mouse, si antes hace clic en el cuadro o si abrió el resultado con el mouse
  const abierta = async (e) => { await p.waitForSelector('dialog.eqp-ficha[open]'); await t.quieto(); assert.match(await txt('dialog[open]'), new RegExp(e.imei)); await p.click('dialog[open] .dlg-cab .btn'); };
  const leer = async (e) => { await p.keyboard.type(e.imei); await p.keyboard.press('Enter'); await abierta(e); };
  await leer(e1); await leer(e2);
  await p.click(CAJA); await leer(e1);
  await p.click('[data-grupo="equipos"] .rs-item'); await abierta(e1); await leer(e2);
  // El serial de la caja de Apple trae una S adelante
  await t.api('editarEquipo', { id: e1.id, serie: 'F2LX9KQ4JCLP' });
  await p.keyboard.type('SF2LX9KQ4JCLP'); await p.keyboard.press('Enter');
  await p.waitForSelector('dialog.eqp-ficha[open]'); await t.quieto();
  assert.match(await txt('dialog[open]'), new RegExp(e1.imei));
  await p.keyboard.press('Escape');
  // La cámara hace lo mismo
  await p.evaluate((x) => { window.camara = Scanner.leerUno; Scanner.leerUno = () => Promise.resolve(x); }, e2.imei);
  await p.click('.ini-cuadro .btn'); await p.waitForSelector('dialog.eqp-ficha[open]'); await t.quieto();
  assert.match(await txt('dialog[open]'), new RegExp(e2.imei));
  await p.keyboard.press('Escape');
  await p.evaluate(() => { Scanner.leerUno = window.camara; });
  // Un cliente: lo que debe, y se abre su estado de cuenta. "Atrás" vuelve a la búsqueda.
  await buscar(c.nombre.toLowerCase());
  assert.match(await txt('[data-grupo="clientes"] [data-id="' + c.tercero_id + '"]'), new RegExp('Debe \\$ ' + c.saldo.toLocaleString('es-CO')));
  await p.click('[data-grupo="clientes"] [data-id="' + c.tercero_id + '"]'); await t.quieto();
  assert.equal(await hash(), '#cartera/estado?t=' + c.tercero_id);
  await p.goBack(); await t.quieto(); await listo();
  assert.deepEqual([await p.inputValue(CAJA), await p.locator('[data-grupo="clientes"] [data-id="' + c.tercero_id + '"]').count()], [c.nombre.toLowerCase(), 1]);
  await leer(e1); // y lo que se lea ahí también reemplaza lo de antes
  // Una factura por su número: esa va de primero, con lo que debe. Al anular o cobrar desde ahí se refresca (alCambiar).
  const v = (await t.api('listarVentas', {})).ventas.find((x) => /^\d{4}$/.test(x.numero) && x.saldo > 0);
  await buscar(String(Number(v.numero)));
  assert.equal((await grupos())[0], 'facturas');
  assert.match(await txt('[data-grupo="facturas"] .rs-item'), new RegExp('^Factura ' + v.numero + ' · ' + v.cliente + ' .*Debe \\$ ' + v.saldo.toLocaleString('es-CO')));
  await p.click('[data-grupo="facturas"] .rs-item'); await p.waitForSelector('dialog.vta-ficha[open]'); await t.quieto();
  assert.match(await txt('dialog[open]'), new RegExp(v.numero));
  await p.keyboard.press('Escape');
  // Pedidos y proveedores
  const [ped] = await t.api('listarPedidos');
  await buscar(ped.proveedor);
  assert.deepEqual(await grupos(), ['pedidos', 'proveedores']);
  await p.click('[data-grupo="pedidos"] [data-id="' + ped.id + '"]'); await t.quieto();
  assert.equal(await hash(), '#compras/pedidos?p=' + ped.id);
  await t.ir('inicio/resumen');
  // Si hay más de 8, "Ver todos" lleva a Inventario con la misma búsqueda y los mismos equipos
  await buscar('iphone');
  const n = (await t.api('buscarTodo', { texto: 'iphone' })).equipos;
  assert.ok(n.en_inventario > 8 && await p.locator('[data-grupo="equipos"] .rs-item').count() === 8, 'la demostración debe traer más de 8 iPhone');
  await foto(t, 'buscar-pc');
  await p.getByRole('button', { name: /^Ver todos: hay \d+ en inventario/ }).click(); await t.quieto();
  assert.equal(await hash(), '#inventario/general?q=IPHONE&resumen=0');
  assert.match(await txt('main'), new RegExp('Todas las ubicaciones · ' + n.en_inventario + ' equipos'));
  for (const x of ['17PRO', 'ROSADA', 'IPHONE 15']) { // el buscador y el inventario entienden lo mismo
    await t.ir('inventario/general?q=' + x);
    const k = (await t.api('buscarTodo', { texto: x })).equipos.en_inventario;
    assert.ok(k > 0, 'la demostración debe traer ' + x);
    assert.match(await txt('main'), new RegExp('Todas las ubicaciones · ' + k + ' equipo'), x);
  }
  // Nada, y vaciar el cuadro
  await t.ir('inicio/resumen');
  await buscar('zzz 99');
  assert.match(await txt('.ini-resultados'), /^No aparece nada con "zzz 99"\. Pruebe con los últimos 4 números del IMEI/);
  await p.press(CAJA, 'Escape');
  assert.deepEqual([await p.inputValue(CAJA), await p.locator('.ini-resultados').count()], ['', 0]);
  // Una respuesta lenta no tapa la búsqueda nueva; y si falla, lo dice
  await p.evaluate(() => { const buena = API.llamar; window.buena = buena; API.llamar = function (a, d) { return a === 'buscarTodo' && d.texto === 'lento' ? new Promise((ok) => setTimeout(() => buena.call(API, a, { texto: 'zzz' }).then(ok), 700)) : a === 'buscarTodo' && d.texto === 'falla' ? Promise.reject(new API.ApiError('RED', 'Sin conexión con el servidor.')) : buena.apply(API, arguments); }; });
  await p.fill(CAJA, 'lento'); await p.waitForTimeout(320);
  assert.match(await txt('.ini-buscar'), /Buscando…/);
  await buscar(c.nombre); await p.waitForTimeout(600);
  assert.ok((await grupos()).includes('clientes'), 'queda lo último que se escribió');
  await p.fill(CAJA, 'falla'); await p.waitForSelector('.ini-buscar .aviso');
  assert.match(await txt('.ini-buscar'), /Sin conexión con el servidor/);
  await p.evaluate(() => { API.llamar = window.buena; });
  await p.press(CAJA, 'Escape');
  // Con Enter y la red lenta: si mientras tanto se abre otra cosa, el resultado no se le pone encima
  await p.evaluate(() => { API.llamar = function (a) { const x = arguments; return a === 'buscarTodo' ? new Promise((ok) => setTimeout(ok, 600)).then(() => window.buena.apply(API, x)) : window.buena.apply(API, x); }; UI.olvidar(); });
  await p.fill(CAJA, e1.imei); await p.press(CAJA, 'Enter'); await p.click('[data-falta="sin_fecha"]'); await listo(); await t.quieto();
  assert.equal(await p.locator('dialog[open]').count(), 1);
  await p.keyboard.press('Escape');
  await p.evaluate(() => { API.llamar = window.buena; });

  // ---------- Puesta al día ----------
  // Si solo falta lo que dice la tarjeta, las alertas no dicen que todo está al día
  await p.evaluate(() => { API.llamar = (a, x) => window.buena(a, x).then((r) => { if (a === 'getInicio') r.alertas = r.alertas.filter((y) => y.pendiente); return r; }); });
  await t.ir('inicio/resumen?x=0');
  assert.equal(await txt('#alertas'), 'Alertas de hoy Sin alertas.');
  await p.evaluate(() => { API.llamar = window.buena; });
  await t.ir('inicio/resumen?x=1');
  const d = await t.api('getInicio'), nAlertas = () => txt('#alertas h2').then((x) => Number(x.match(/\((\d+)\)/)[1]));
  const ids = d.puesta.faltan.map((x) => x.id), repetidas = d.alertas.filter((a) => ids.includes(a.pendiente)).length;
  assert.ok(ids.length > 4 && repetidas > 1, 'la demostración debe tener cosas por completar: ' + ids);
  assert.match(await txt('[data-seccion="puesta"]'), new RegExp('^Puesta al día Ocultar por hoy Le faltan ' + ids.length + ' cosas para que las cuentas queden completas\\..*✓ Ya está: saldos iniciales'));
  assert.equal(await nAlertas(), d.alertas.length - repetidas, 'lo que dice la tarjeta no se repite en las alertas');
  await foto(t, 'pc');
  // Cada una lleva a donde se resuelve, y allá sale la misma cantidad
  const destinos = { sin_fecha: 'dialog', sin_costo: '#inventario/productos?ver=sincosto', servicio: '#inventario/servicio?ver=carga', sin_whatsapp: '#ventas/clientes?completar=1', negocio: '#control/empresa', gastos_revisar: '#finanzas/gastos?revisar=1', sin_precio: '#ventas/lista?revisar=1' };
  const alla = { sin_costo: (n) => 'Equipos sin costo (' + n + ')', servicio: (n) => 'Desde la carga inicial ' + n, sin_whatsapp: (n) => 'Sin WhatsApp ' + n, sin_precio: (n) => 'Por revisar ' + n };
  for (const { id, n: cuantos } of d.puesta.faltan) {
    await p.click('[data-falta="' + id + '"]'); await t.quieto();
    if (destinos[id] === 'dialog') { assert.match(await txt('dialog[open]'), /Facturas sin fecha/); await p.keyboard.press('Escape'); continue; }
    assert.equal(await hash(), destinos[id], id);
    if (alla[id]) assert.ok((await txt('main')).includes(alla[id](cuantos)), id + ' no dice ' + alla[id](cuantos));
    if (id === 'sin_precio' || id === 'servicio') assert.match(await txt('main [aria-pressed="true"]:text-matches("revisar|carga", "i")'), new RegExp('\\b' + cuantos + '$'), 'ya está filtrado');
    await t.ir('inicio/resumen');
  }
  await p.dblclick('[data-accion="ocultar"]'); // el segundo clic no abre lo que quedó en ese lugar
  assert.deepEqual([await p.locator('[data-seccion="puesta"]').count(), await hash()], [0, '#inicio/resumen']);
  assert.equal(await nAlertas(), d.alertas.length, 'escondida, esas vuelven a salir como alertas');
  await p.reload(); await p.waitForSelector('#alertas'); await t.quieto();
  assert.equal(await p.locator('[data-seccion="puesta"]').count(), 0, 'sigue escondida todo el día');
  await p.evaluate(() => localStorage.setItem('jota_puesta_oculta', '2026-01-01'));
  await t.ir('inicio/alertas');
  assert.equal(await p.locator('[data-seccion="puesta"]').count(), 1, 'al otro día vuelve');

  // ---------- Pedido con fecha estimada ----------
  const abierto = (await t.api('listarPedidos')).find((x) => x.estado === 'abierto'), pasado = await p.evaluate((f) => { const x = new Date(Date.parse(U.hoyISO()) - 864e5).toISOString().slice(0, 10); return x < f ? f : x; }, abierto.fecha);
  await t.ir('compras/pedidos?editar=' + abierto.id);
  await p.getByLabel('¿Cuándo llega?').fill(pasado);
  await foto(t, 'pedido');
  await p.getByRole('button', { name: 'Guardar cambios' }).click(); await p.waitForFunction(() => /#compras\/pedidos\?p=/.test(location.hash)); await t.quieto();
  assert.match(await txt('main'), new RegExp('(debía llegar|llega) el ' + await p.evaluate((f) => U.fecha(f), pasado)));
  await t.ir('inicio/alertas?y=1');
  await p.locator('.rs-alerta', { hasText: 'El pedido ' + abierto.numero }).click(); await t.quieto();
  assert.equal(await hash(), '#compras/pedidos?p=' + abierto.id);

  // ---------- Si vende todo lo que hay ----------
  await t.ir('finanzas/resumen');
  const s = (await t.api('getResumen', {})).hoy.si_vende, cifra = (id) => txt('[data-seccion="si-vende"] [data-id="' + id + '"] b').then((x) => Number(x.replace(/[^\d−-]/g, '').replace('−', '-')));
  assert.deepEqual([await cifra('recibe'), await cifra('costo'), await cifra('gana')], [s.recibe_cop, s.costo_cop, s.gana_cop]);
  assert.match(await txt('[data-seccion="si-vende"]'), new RegExp('Son ' + s.unidades + ' equipos del inventario, a los precios de hoy de la lista general\\. No entra' + (s.fuera === 1 ? '' : 'n') + ' ' + s.fuera + ' equipos? sin costo o sin precio, ni lo que está en consignación\\.'));

  // ---------- Celular ----------
  const m = await abrir({ rol: 'admin', movil: true }), mp = m.page;
  const chicos = (s) => mp.locator(s).evaluateAll((l) => l.filter((x) => x.offsetParent && x.getBoundingClientRect().height < 40).map((x) => x.innerText || x.outerHTML));
  assert.notEqual(await mp.evaluate(() => document.activeElement.tagName), 'INPUT', 'en el celular no se abre el teclado solo');
  assert.deepEqual([await m.desborda(), await chicos('.ini-cuadro input, .ini-cuadro button, .ini-puesta button')], [false, []]);
  assert.equal(await mp.locator('[data-falta]:visible').count(), 3);
  await foto(m, 'celular');
  await mp.getByRole('button', { name: /^Ver las otras \d+/ }).dblclick(); // el segundo toque no abre la que quedó en ese lugar
  assert.deepEqual([await mp.locator('[data-falta]:visible').count(), await hash(mp)], [ids.length, '#inicio/resumen']);
  // Con el teclado abierto (queda la mitad de la pantalla) el cuadro sube y los resultados se ven; con Enter se esconde el teclado
  await mp.setViewportSize({ width: 390, height: 440 });
  await mp.tap(CAJA); await mp.keyboard.type('iphone', { delay: 30 }); await mp.waitForTimeout(320); await listo(mp);
  const [arriba, tercero, alto] = await mp.evaluate(() => [document.querySelector('.ini-buscar').getBoundingClientRect().top, document.querySelectorAll('.ini-resultados .rs-item')[2].getBoundingClientRect().bottom, innerHeight]);
  assert.ok(arriba >= 0 && tercero < alto, 'se ven al menos 3 resultados encima del teclado: ' + [arriba, tercero, alto]);
  assert.deepEqual([await m.desborda(), await chicos('.ini-resultados button')], [false, []]);
  await mp.keyboard.press('Enter'); await mp.waitForTimeout(100);
  assert.notEqual(await mp.evaluate(() => document.activeElement.tagName), 'INPUT');
  await mp.setViewportSize({ width: 390, height: 844 });
  await foto(m, 'buscar-celular');
  await m.ir('finanzas/resumen');
  assert.equal(await m.desborda(), false);

  // ---------- Asistente: lo mismo, sin costos, pedidos ni proveedores ----------
  const a = await abrir({ rol: 'asistente', movil: true }), ap = a.page;
  assert.equal(await ap.locator('[data-seccion="puesta"]').count(), 0);
  for (const x of [ped.proveedor, 'pedido ' + ped.numero]) { await buscar(x, ap); assert.match(await txt('.ini-resultados', ap), /^No aparece nada/, x); }
  await buscar(c.nombre, ap);
  assert.deepEqual(await grupos(ap), ['clientes']);
  await buscar('iphone', ap);
  assert.doesNotMatch(await txt('main', ap), /costo|ganancia|margen|proveedor/i);
  await ap.fill(CAJA, e1.imei); await ap.press(CAJA, 'Enter'); await ap.waitForSelector('dialog.eqp-ficha[open]'); await a.quieto();
  assert.match(await txt('dialog[open]', ap), new RegExp(e1.imei));
  assert.equal(await a.desborda(), false);
};
