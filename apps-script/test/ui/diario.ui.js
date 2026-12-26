'use strict';
/**
 * El día a día de corrido en el celular: lo que se pierde o estorba al pasar de una pantalla a otra.
 * Precio cotizado → venta, venta y entrega a medias, lista filtrada → documento, corte de red, teclado abierto, varias cajas seguidas con la cámara.
 * Usa sus propios clientes y equipos (IMEI que empiezan por 98), para no depender de lo que haya en la demostración.
 */
function imei(n) {
  const d = '9800000000' + String(n).padStart(4, '0');
  const s = d.split('').reduce((t, c, i) => { let x = Number(c); if (i % 2) { x *= 2; if (x > 9) x -= 9; } return t + x; }, 0);
  return d + (10 - s % 10) % 10;
}
const limpio = (s) => s.replace(/\s+/g, ' ').trim();
const texto = async (l) => limpio(await l.first().innerText());
const ventana = (p) => p.locator('dialog[open]').last();
const boton = (l, nombre) => l.getByRole('button', { name: nombre });
const cliente = (p) => p.getByRole('combobox', { name: /^Cliente/ }).first();
/** Quedó guardada la venta: cierra la remisión, que se abre sola para enviarla. */
const vendido = async (p) => { await p.locator('[data-venta-guardada]').waitFor(); await boton(ventana(p), 'Cerrar').click(); };

/** Un cliente y varios equipos iguales con costo. Los crea el administrador. */
async function preparar(t, nombre, telefono, ns, mas) {
  const c = await t.api('guardarTercero', Object.assign({ nombre, tipo: 'cliente', telefono_whatsapp: telefono }, mas)), bodega = (await t.api('listarBodegas'))[0], eqs = [];
  for (const n of ns) eqs.push(await t.api('recibirEquipo', { imei: imei(n), producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'ROJO', procedencia: 'nuevo', bodega_id: bodega.id, costo_cop: 4000000 }));
  return { cliente: c, eqs: eqs.map((e) => e.equipo || e) };
}

module.exports = async ({ abrir, assert, foto }) => {
  await Promise.all([ventaDeCorrido(), entregaAMedias(), otroCliente(), sinRed(), plazoVencido(), conCamara()]);

  // ---------- Administrador: cotiza, vende, sale a mitad de la venta, corrige y busca ----------
  async function ventaDeCorrido() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    const { cliente: c, eqs } = await preparar(t, 'Diario Uno Prueba', '3000000091', [1, 2, 3]);
    const precios = () => p.locator('.vta-linea').evaluateAll((l) => l.map((x) => x.querySelector('input').value));
    const pagos = () => p.locator('.pago-fila').evaluateAll((l) => l.map((f) => { const s = f.querySelector('select'), i = [...f.querySelectorAll('input')].filter((x) => x.offsetParent); return [s.options[s.selectedIndex].text].concat(i.map((x) => x.value)).join(' '); }));

    // el precio que se le dijo al cliente es el que llega a la venta
    await t.ir('ventas/precio?cliente=' + c.id + '&equipos=' + eqs[0].id + ',' + eqs[1].id);
    const y = p.getByLabel('¿Y si cobro…?').first(); await p.getByLabel('¿Y si cobro…?').nth(1).waitFor(); await y.fill('4650000'); await y.blur(); await t.quieto();
    await boton(p, 'Vender').click(); await t.quieto();
    await p.waitForFunction(() => document.querySelectorAll('.vta-linea').length === 2 && [...document.querySelectorAll('.vta-linea')].every((l) => l.querySelector('input').value));
    const dichos = await precios();
    assert.ok(dichos.includes('4.650.000'), 'el precio dicho al cliente llega a la venta: ' + dichos);
    assert.equal(await cliente(p).inputValue(), 'DIARIO UNO PRUEBA');

    // de contado: sin medio de pago no dice que está completo; si cambia la tasa, los USDT cubren lo mismo; lo escrito a mano no se toca
    await p.locator('.seg [data-id=contado]').click(); await t.quieto();
    assert.equal(await texto(p.locator('.pagos-resumen')), 'Falta elegir el medio de pago.');
    assert.match(await texto(p.locator('.vta-barra-det')), /falta el medio de pago/);
    const medio = p.locator('.pago-fila select').first(); await medio.selectOption({ label: 'Wallet USDT' }); await t.quieto();
    await medio.selectOption({ label: 'Efectivo' }); await t.quieto(); assert.equal(await texto(p.locator('.pagos-resumen')), 'Pago completo.', 'USDT por error y de vuelta a pesos: no faltan ni sobran unos pesos');
    await medio.selectOption({ label: 'Wallet USDT' }); await t.quieto();
    const tasa = p.getByLabel('Tasa del día').first(), monto = p.locator('.pago-fila input').first(), antes = await monto.inputValue();
    await tasa.fill('3500'); await tasa.blur(); await t.quieto();
    assert.notEqual(await monto.inputValue(), antes); assert.equal(await texto(p.locator('.pagos-resumen')), 'Pago completo.');
    await boton(p, /Agregar otro medio/).click(); await monto.fill('300'); await monto.blur(); await tasa.fill('3600'); await tasa.blur(); await t.quieto();
    assert.equal(await monto.inputValue(), '300');
    await p.locator('.pago-fila select').nth(1).selectOption({ label: 'Efectivo' }); await p.locator('.pago-fila').nth(1).locator('input').first().fill('1000000'); await t.quieto();
    const quedo = { precios: await precios(), pagos: await pagos() };

    // sale a mirar otra cosa y vuelve por un enlace con otro equipo: sigue la venta de antes, completa y sin mezclarse
    await t.ir('cartera/porcobrar'); assert.equal(await p.locator('dialog[open]').count(), 0, 'la venta queda guardada: no hay que preguntar nada');
    await t.ir('ventas/nueva?equipos=' + eqs[2].id); await p.locator('.vta-linea').first().waitFor();
    assert.match(await texto(p.locator('[data-borrador]')), /Tiene una venta sin terminar: DIARIO UNO PRUEBA, 2 equipos/);
    await boton(p, 'Seguir con esa').click(); await t.quieto(); await p.waitForFunction(() => document.querySelectorAll('.pago-fila').length === 2);
    await p.waitForFunction((n) => document.querySelectorAll('.pago-fila input')[0].value === n, quedo.pagos[0].split(' ')[2]).catch(() => {});
    assert.deepEqual({ precios: await precios(), pagos: await pagos() }, quedo);
    await foto(t, 'venta-retomada');
    await p.waitForFunction(() => !/Calculando/.test(document.querySelector('main').innerText)); // con los precios en camino pide esperar
    await p.locator('.seg [data-id=credito]').click(); await boton(p, 'Guardar venta').click(); await vendido(p);
    const v = (await t.api('listarVentas', { cliente_id: c.id })).ventas[0];
    assert.equal(v.equipos, 2);

    // con el soporte ya enviado, al cambiar un precio se recuerda enviar la remisión otra vez; y con el teclado abierto el botón de guardar se ve
    await t.api('marcarSoporte', { tipo: 'venta', id: v.id, enviado: true });
    await t.ir('ventas/facturas?v=' + v.id); await boton(ventana(p), 'Editar').click(); await t.quieto();
    await p.setViewportSize({ width: 390, height: 430 }); // así queda la pantalla con el teclado abierto
    const precio = ventana(p).locator('.dlg-cuerpo input.num').first(); await precio.scrollIntoViewIfNeeded(); await precio.fill('4700000');
    const alaVista = (l) => l.evaluate((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.bottom <= innerHeight && !!e && b.contains(e); });
    assert.equal(await alaVista(boton(ventana(p), 'Guardar cambios')), true, 'el botón de guardar se ve sin bajar');
    assert.equal(await alaVista(precio), true, 'el campo que se escribe tampoco queda tapado');
    await foto(t, 'teclado');
    await boton(ventana(p), 'Guardar cambios').click(); await p.getByText('Factura corregida. La remisión ya se había enviado: envíela otra vez.').waitFor();
    await ventana(p).getByText('Todavía no se ha enviado').waitFor(); assert.equal((await t.api('listarVentas', { cliente_id: c.id })).ventas[0].soporte_enviado, false, 'y vuelve a la lista de las que falta enviar');
    await p.setViewportSize({ width: 390, height: 844 });

    // un IMEI completo se encuentra aunque se haya vendido en otro mes
    const vieja = (await t.api('listarVentas', {})).ventas.filter((x) => x.fecha && x.detalle.some((d) => /^\d{15}$/.test(d.imei))).sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0];
    const hoy = await p.evaluate(() => U.hoyISO());
    assert.notEqual(vieja.fecha.slice(0, 7), hoy.slice(0, 7), 'la demostración trae ventas de otro mes');
    await t.ir('ventas/lista'); await t.ir('ventas/facturas');
    const im = vieja.detalle.find((d) => /^\d{15}$/.test(d.imei)).imei;
    await p.getByPlaceholder('Número, cliente, IMEI o equipo').fill(im.slice(0, 6) + ' ' + im.slice(6));
    await p.locator('.vta-lista tbody tr', { hasText: vieja.numero }).waitFor();
    assert.equal(await p.locator('.vta-lista tbody tr').count(), 1);
    // y también el serial que lee un lector USB en la caja de Apple, que trae una S adelante
    await t.api('editarEquipo', { id: (await t.api('buscarTodo', { texto: im })).equipos.lista[0].id, serie: 'K7Q2XW9LMT4P' });
    await t.ir('ventas/lista'); await t.ir('ventas/facturas');
    await p.getByPlaceholder('Número, cliente, IMEI o equipo').fill('SK7Q2XW9LMT4P');
    await p.locator('.vta-lista tbody tr', { hasText: vieja.numero }).waitFor();

    // la lista filtrada en la pantalla es la que se envía, y el documento lo dice
    await t.ir('ventas/lista'); await boton(p.locator('main'), 'Usados').click(); await p.waitForTimeout(200);
    await boton(p, 'Compartir lista').click(); await ventana(p).getByText('Sale solo lo que tenía filtrado en la pantalla').waitFor(); await t.quieto();
    const doc = await texto(ventana(p).locator('.doc-hoja, .doc-papel, .dlg-cuerpo'));
    assert.match(doc, /\(usado\)/); assert.doesNotMatch(doc, /17 Pro Max/, 'los nuevos no salen');
    // sin filtros: si un modelo tiene colores con otro precio, cada color queda en el renglón de su precio
    await boton(ventana(p), 'Cerrar').click(); await boton(p.locator('main'), 'Todos').click(); await p.waitForTimeout(200); await boton(p, 'Compartir lista').click();
    const otro = ventana(p).locator('tr.sigue').first(); await otro.waitFor();
    assert.ok(await otro.evaluate((f) => { const y = [...f.cells].filter((c) => /\w/.test(c.textContent)).map((c) => c.getBoundingClientRect().top); return y.length === 2 && Math.abs(y[0] - y[1]) < 5; }), 'color y precio a la misma altura');
    assert.equal(await t.desborda(), false);
  }

  // ---------- Asistente: entrega a medias, cliente sin teléfono ----------
  async function entregaAMedias() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    const con = await t.api('guardarTercero', { nombre: 'Diario Dos Prueba', tipo: 'cliente', telefono_whatsapp: '3000000092', documento: '901.234.567-8' });
    await t.api('guardarTercero', { nombre: 'Diario Tres Prueba', tipo: 'cliente' });
    const bodega = (await t.api('listarBodegas'))[0], ids = [];
    for (const n of [11, 12]) ids.push((await t.api('recibirEquipo', { imei: imei(n), producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'ROJO', procedencia: 'nuevo', bodega_id: bodega.id })).id);
    const precios = () => p.locator('.cs-elegido').evaluateAll((l) => l.map((x) => x.querySelector('input').value));
    // el cliente también se encuentra por el teléfono, escrito como sea
    await t.ir('cartera/consignacion?tab=entregar'); await cliente(p).fill('300 000 0092');
    assert.match(await texto(p.getByRole('option')), /^DIARIO DOS PRUEBA .*300 000 0092/);
    for (const x of ['3000000092', '+57 300 0000092', '300-000-0092', '(300) 0000092', '901234567', '901.234.567-8']) { await cliente(p).fill(x); assert.equal(await p.getByRole('option').count(), 1, x); } // el segundo, como se copia de WhatsApp; los demás, como cada quien los escribe
    await cliente(p).fill('diario tres'); await p.getByRole('option', { name: /DIARIO TRES/ }).click();
    const cod = p.getByRole('textbox', { name: 'Buscar equipo' }); for (const n of [11, 12]) { await cod.fill(imei(n)); await cod.press('Enter'); }
    await t.quieto();
    await p.locator('.cs-elegido input').first().fill('4800000'); await p.locator('.cs-elegido input').nth(1).fill('4750000');
    await p.getByLabel('Nota (opcional)').fill('Lo recoge el mensajero'); await t.quieto();
    assert.deepEqual(await precios(), ['4.800.000', '4.750.000']);
    // sale por el menú sin preguntas, y al volver sigue donde iba
    await t.ir('ventas/facturas'); assert.equal(await p.locator('dialog[open]').count(), 0); assert.match(await p.evaluate(() => location.hash), /ventas\/facturas/);
    await p.reload(); await t.quieto();
    await t.ir('cartera/consignacion?tab=entregar');
    assert.match(await texto(p.locator('[data-borrador]')), /Tiene una entrega sin terminar: DIARIO TRES PRUEBA, 2 equipos/);
    await foto(t, 'entrega-sin-terminar');
    await boton(p, 'Seguir con esa').click(); await t.quieto();
    assert.deepEqual([await precios(), await cliente(p).inputValue(), await p.getByLabel('Nota (opcional)').inputValue()], [['4.800.000', '4.750.000'], 'DIARIO TRES PRUEBA', 'Lo recoge el mensajero']);
    await boton(p.locator('main'), 'Entregar').last().click(); await ventana(p).getByText('registrada').first().waitFor();
    await boton(ventana(p), 'Nueva entrega').click(); await t.quieto(); assert.equal(await p.locator('[data-borrador]').count(), 0, 'lo que ya se guardó no se vuelve a ofrecer');
    // en la calle: al que no tiene teléfono se le puede poner ahí mismo
    await t.ir('cartera/consignacion'); await p.getByRole('searchbox').first().fill('diario tres'); await p.waitForTimeout(300);
    await boton(p.locator('main'), 'Agregar teléfono').click(); await ventana(p).getByLabel('WhatsApp', { exact: true }).waitFor();
    assert.equal(await p.evaluate(() => document.activeElement.type), 'tel', 'el cursor ya está en el teléfono');
    await p.keyboard.type('3000000093'); await boton(ventana(p), 'Guardar').click(); await p.locator('dialog[open]').waitFor({ state: 'detached' }); await t.quieto();
    assert.equal(await boton(p.locator('main'), 'Agregar teléfono').count(), 0);
    await p.evaluate(() => { window.open = (u) => { window.wa = u; return {}; }; }); await p.locator('[data-accion=whatsapp]').first().click();
    assert.match(await p.evaluate(() => window.wa), /^https:\/\/wa\.me\/573000000093\?text=Hola/);
    assert.ok(con.id); assert.equal(await t.desborda(), false);
  }

  // ---------- Administrador: con una venta o una entrega a medias atiende a otro cliente, y la que dejó no se pierde. Después recibe un abono ----------
  async function otroCliente() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page, oferta = p.locator('[data-borrador]');
    const { cliente: a, eqs } = await preparar(t, 'Diario Seis Prueba', '3000000096', [41, 42, 43, 44]), b = await t.api('guardarTercero', { nombre: 'Diario Ocho Prueba', tipo: 'cliente' });
    for (const x of [
      { ruta: 'ventas/nueva?', de: 'cliente', eqs: eqs.slice(0, 2), fila: '.vta-linea', que: 'venta', guardar: async () => { await boton(p, 'Guardar venta').click(); await vendido(p); } },
      { ruta: 'cartera/consignacion?tab=entregar&', de: 't', eqs: eqs.slice(2), fila: '.cs-elegido', que: 'entrega', guardar: async () => { await boton(p.locator('main'), 'Entregar').last().click(); await p.getByText(/Entrega C-\d+ registrada/).waitFor(); await p.keyboard.press('Escape'); } }
    ]) {
      const sigue = new RegExp('Tiene una ' + x.que + ' sin terminar: DIARIO SEIS PRUEBA, 1 equipo'), abrirCon = async (q) => { await t.ir('inicio/resumen'); await t.ir(x.ruta + q); };
      await abrirCon(x.de + '=' + a.id + '&equipos=' + x.eqs[0].id); await p.locator(x.fila + ' input').first().waitFor(); await p.locator(x.fila + ' input').first().fill('4777000'); await t.quieto();
      // vuelve a entrar, elige a otro y se arrepiente
      await abrirCon(''); assert.match(await texto(oferta), sigue); await cliente(p).fill('diario ocho'); await p.getByRole('option', { name: /DIARIO OCHO/ }).click(); await t.quieto();
      await abrirCon(''); assert.match(await texto(oferta), sigue, x.que + ': escoger a otro no la borra');
      // o llega con otro cliente y otro equipo ya puestos, y guarda
      await abrirCon(x.de + '=' + b.id + '&equipos=' + x.eqs[1].id); await p.waitForFunction((f) => { const i = document.querySelector(f + ' input'); return !!i && !!i.value; }, x.fila); await t.quieto(); await x.guardar(); await t.quieto();
      await abrirCon(''); assert.match(await texto(oferta), sigue, x.que + ': guardar la de otro tampoco');
      await boton(p, 'Seguir con esa').click(); await t.quieto(); assert.deepEqual([await cliente(p).inputValue(), await p.locator(x.fila + ' input').first().inputValue()], ['DIARIO SEIS PRUEBA', '4.777.000']);
    }
    // va a crear un cliente que ya estaba y escoge ese: sale una sola vez, con lo que debe
    await t.ir('cartera/abonos'); await boton(p.locator('main'), 'Nuevo abono').first().click(); await cliente(ventana(p)).fill('diario ochho prueba'); await p.locator('.combo-crear:visible').click();
    await ventana(p).locator('[data-usar="' + b.id + '"]').click(); await t.quieto(); await cliente(ventana(p)).fill('diario ocho');
    assert.equal(await p.getByRole('option', { name: /DIARIO OCHO/ }).count(), 1); await p.getByRole('option', { name: /^DIARIO OCHO PRUEBA Debe \$/ }).click();
    // escribe los pesos, toca USDT por error y vuelve: siguen siendo los mismos pesos
    const medio = ventana(p).locator('select').first(), valor = ventana(p).getByRole('textbox', { name: /^Valor/ });
    await medio.selectOption({ label: 'Efectivo' }); await valor.fill('1000000'); await valor.blur(); await medio.selectOption({ label: 'Wallet USDT' }); await t.quieto(); assert.notEqual(await valor.inputValue(), '1.000.000');
    await medio.selectOption({ label: 'Efectivo' }); await t.quieto(); assert.equal(await valor.inputValue(), '1.000.000');
  }

  // ---------- Con la red lenta o caída no se duplica un cliente ni queda un aviso viejo ----------
  async function sinRed() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    await t.api('guardarTercero', { nombre: 'Diario Cuatro Prueba', tipo: 'cliente' });
    await p.evaluate(() => {
      const servidor = JotaMock.handle; window.red = 'lenta';
      JotaMock.handle = (c) => (!/^listarTerceros$/.test(c.action) || window.red === 'bien' ? servidor.call(JotaMock, c)
        : window.red === 'lenta' ? new Promise((ok) => { window.soltar = () => ok(servidor.call(JotaMock, c)); }) : Promise.resolve({ ok: false, code: 'RED', error: 'Sin conexión con el servidor.' }));
    });
    const lista = p.locator('.combo-lista:visible');
    // mientras llega la lista no se ofrece crear a quien quizás ya existe
    await p.evaluate(() => { location.hash = '#ventas/nueva'; }); await cliente(p).fill('diario cuatro');
    assert.equal(await texto(lista), 'Cargando la lista…');
    await p.evaluate(() => window.soltar()); await p.getByRole('option', { name: /DIARIO CUATRO/ }).waitFor();
    // si no llegó, se pide otra vez ahí mismo; y el aviso de que falló se quita al elegir
    await t.ir('ventas/facturas'); await p.evaluate(() => { window.red = 'caida'; UI.olvidar(); }); await p.evaluate(() => { location.hash = '#ventas/nueva'; });
    await p.getByText('No se pudo traer la lista de clientes').waitFor();
    await cliente(p).fill('diario cuatro'); assert.equal(await texto(lista), 'No llegó la lista. Toque para intentar de nuevo');
    await foto(t, 'sin-lista');
    await p.evaluate(() => { window.red = 'bien'; }); await lista.getByRole('button').click(); await p.getByRole('option', { name: /DIARIO CUATRO/ }).click();
    assert.equal(await p.getByText('No se pudo traer la lista de clientes').count(), 0);
    assert.equal(await cliente(p).inputValue(), 'DIARIO CUATRO PRUEBA');
  }

  // ---------- Al que ya se le venció la factura no se le dice "Al día" en ninguna pantalla, aunque sean pocos días ----------
  async function plazoVencido() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    const { cliente: c, eqs } = await preparar(t, 'Diario Cinco Prueba', '3000000095', [21, 22], { plazo_dias: 8 });
    await t.api('crearVenta', { cliente_id: c.id, tipo: 'credito', fecha: await p.evaluate(() => UI.masDias(U.hoyISO(), -10)), lineas: [{ equipo_id: eqs[0].id, precio_cop: 4700000 }], pagos: [] });
    await t.ir('cartera/porcobrar'); await p.locator('.cart-cuadros button', { hasText: 'En amarillo' }).click();
    assert.match(await texto(p.locator('.cart-cobrar tbody tr', { hasText: 'DIARIO CINCO' })), /Vencida hace 2 días/, 'Por cobrar');
    await p.locator('.cart-cuadros button', { hasText: 'Al día' }).click(); assert.equal(await p.locator('.cart-cobrar tbody tr', { hasText: 'DIARIO CINCO' }).count(), 0);
    for (const r of ['cartera/estado?t=', 'ventas/clientes?t=']) { await t.ir(r + c.id); const x = await texto(p.locator('main')); assert.match(x, /Vencida hace 2 días/, r); assert.doesNotMatch(x, /Al día/, r); }
    await t.ir('ventas/nueva?cliente=' + c.id); await p.getByText('en 1 factura de hace 10 días y venció hace 2 días.').waitFor();
    assert.equal(await p.getByText('Al día').count(), 0, 'al ir a venderle otra vez');
    assert.deepEqual(await partidas('cartera/estado?t=' + c.id), [], 'la fecha en que venció no queda partida en dos renglones');
    // lo que vence es la factura y no el plazo del cliente: con plazo de 30 días también puede estar vencida, y con plazo de 8 no estarlo
    for (const [n, plazo, vence, dice, no] of [[23, 30, -2, /● Vencida .* y venció hace 2 días\./, /Al día/], [24, 8, 20, /● Al día .* de hace 10 días\./, /[Vv]enci/]]) {
      const x = await preparar(t, 'Diario Plazo ' + plazo + ' Prueba', '30000001' + n, [n], { plazo_dias: plazo }), dia = (d) => p.evaluate((y) => UI.masDias(U.hoyISO(), y), d);
      await t.api('crearVenta', { cliente_id: x.cliente.id, tipo: 'credito', fecha: await dia(-10), vence: await dia(vence), lineas: [{ equipo_id: x.eqs[0].id, precio_cop: 4700000 }], pagos: [] });
      await t.ir('inicio/resumen'); await t.ir('ventas/nueva?cliente=' + x.cliente.id); const l = p.locator('.vta-cliente'); await l.getByText(/en 1 factura/).waitFor(); assert.match(await texto(l), dice); assert.doesNotMatch(await texto(l), no);
      await t.ir('cartera/estado?t=' + x.cliente.id); assert.equal(/Vencida hace/.test(await texto(p.locator('main'))), vence < 0, 'lo mismo que el estado de cuenta');
    }
    async function partidas(ruta) { await t.ir(ruta); return p.locator('.cart-facturas .vta-junto').evaluateAll((l) => l.filter((x) => x.getClientRects().length !== 1).map((x) => x.textContent)); }
    // si el producto tiene precio fijo en la lista que se comparte, al vender y al entregar se puede cobrar ese con un toque
    await t.api('guardarPrecioLista', { producto_id: eqs[1].producto_id, precio_lista: 4900000 });
    for (const [r, fila] of [['ventas/nueva?cliente=', '.vta-linea'], ['cartera/consignacion?tab=entregar&t=', '.cs-elegido']]) {
      await t.ir('inicio/resumen'); await t.ir(r + c.id + '&equipos=' + eqs[1].id); const precio = p.locator(fila + ' input').first();
      await boton(p, 'Cobrar el de la lista: $ 4.900.000').click(); assert.equal(await precio.inputValue(), '4.900.000', r);
      await boton(p, /^(Volver al|Usar el) sugerido: \$ [\d.]+$/).click(); assert.notEqual(await precio.inputValue(), '4.900.000', r);
    }
  }

  // ---------- Con la cámara: varias cajas seguidas sin volver a abrirla, seriales de Apple y la factura de una caja vendida otro mes ----------
  async function conCamara() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page, bodega = (await t.api('listarBodegas'))[0];
    await t.api('recibirEquipo', { imei: imei(31), producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'ROJO', procedencia: 'nuevo', bodega_id: bodega.id });
    // un computador no tiene IMEI: queda con el serial que leyó la foto de la caja, sin la S del código de barras
    await t.api('recibirLote', { bodega_id: bodega.id, producto_texto: 'MACBOOK AIR M4 13', capacidad: '256GB', color: 'PLATA', procedencia: 'nuevo', unidades: [{ serie: 'C98DIARIO001' }, { serie: 'C98DIARIO002' }] });
    // Cámara y lector de mentira: en cada cuadro ven otro de los códigos que haya en window.caja
    await p.evaluate(() => {
      let n = 0; window.caja = [];
      navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.getContext('2d').fillRect(0, 0, 9, 9); window.camara = c.captureStream(5); return window.camara; };
      window.BarcodeDetector = class { static async getSupportedFormats() { return ['code_128']; } async detect() { return window.caja.length ? [{ rawValue: window.caja[n++ % window.caja.length] }] : []; } };
    });
    const ver = (...codigos) => p.evaluate((l) => { window.caja = l; }, codigos), camara = () => boton(p.locator('main'), 'Escanear con la cámara').click();
    await t.ir('ventas/nueva'); await camara();
    await ver('1PMXYZ3LLA', imei(31), imei(38), 'SF98DIARIO31'); await ventana(p).getByText('Agregado: IPHONE 17 PRO MAX 256GB ROJO · ' + imei(31)).waitFor();
    await p.waitForTimeout(900); assert.match(await texto(ventana(p).locator('.dlg-cuerpo')), /^Agregado: .* Va 1 equipo\./, 'los demás códigos de la misma caja no son equipos que falten');
    await foto(t, 'camara-seguida');
    await ver('SC98DIARIO001'); await ventana(p).getByText(/Agregado: MACBOOK AIR .* C98DIARIO001/).waitFor(); assert.match(await texto(ventana(p).locator('.dlg-cuerpo')), /Van 2 equipos\./);
    await ver(); await boton(ventana(p), 'Listo').click(); assert.equal(await p.locator('.vta-linea').count(), 2);
    assert.equal(await p.evaluate(() => window.camara.getTracks().some((x) => x.readyState === 'live')), false, 'la cámara queda apagada');
    const campo = p.getByRole('textbox', { name: 'Buscar equipo' }); await campo.fill('SC98DIARIO002'); await campo.press('Enter'); // lector USB
    assert.equal(await p.locator('.vta-linea').count(), 3);
    // los dos IMEI de una misma caja, pegados, son un solo equipo
    await t.api('recibirLote', { bodega_id: bodega.id, producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'ROJO', procedencia: 'nuevo', unidades: [{ imei: imei(45), imei2: imei(46) }] }); await p.evaluate(() => UI.olvidar()); await t.ir('inicio/resumen'); await t.ir('ventas/nueva');
    await campo.evaluate((el, x) => { const d = new DataTransfer(); d.setData('text', x); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, 'IMEI: ' + imei(45) + '\nIMEI 2: ' + imei(46));
    await p.locator('.selector .mensajes').getByText('Se agregó 1 equipo.', { exact: true }).waitFor(); assert.equal(await p.locator('.vta-linea').count(), 1);
    // en la calle: se marcan los de un cliente uno tras otro
    const calle = await t.api('historialConsignaciones', { estado: 'en_consignacion' }), dos = calle.filter((x) => calle.filter((y) => y.cliente_id === x.cliente_id).length > 1).filter((x, i, l) => x.cliente_id === l[0].cliente_id);
    await t.ir('cartera/consignacion'); await boton(p, 'Escanear un equipo para marcarlo').click();
    for (const x of dos.slice(0, 2)) { await ver(x.imei); await ventana(p).getByText('Marcado: ' + x.producto).filter({ hasText: x.imei }).waitFor(); }
    await ver(); await boton(ventana(p), 'Listo').click(); assert.match(await texto(p.locator('.cs-barra')), new RegExp('^2 equipos de ' + dos[0].cliente));
    // o se pega lo que el cliente mandó por WhatsApp
    await boton(p.locator('.cs-barra'), 'Desmarcar').click();
    await p.locator('.cs-buscar input').evaluate((el, x) => { const d = new DataTransfer(); d.setData('text', x); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, `Hola, vendí estos:\n- el naranja ${dos[0].imei}\n- ${dos[1].imei}\n- ${imei(99)}`);
    assert.match(await texto(p.locator('.cs-barra')), new RegExp('^2 equipos de ' + dos[0].cliente)); await p.getByText(`Marcados 2 equipos de ${dos[0].cliente}. No está en consignación: ${imei(99)}.`).waitFor();
    await boton(p.locator('.cs-barra'), 'Desmarcar').click(); await p.locator('.cs-buscar input').fill(`Vendí ${dos[1].imei} y ${dos[0].imei}`); // el teclado del celular pega sin avisar
    await p.getByText(`Marcados 2 equipos de ${dos[0].cliente}.`, { exact: true }).waitFor(); assert.equal(await p.locator('.cs-buscar input').inputValue(), '');
    // la factura de esa caja, aunque sea de otro mes
    const mes = (await p.evaluate(() => U.hoyISO())).slice(0, 7), vieja = (await t.api('listarVentas', {})).ventas.find((x) => x.fecha && x.fecha.slice(0, 7) !== mes && x.detalle.some((d) => /^\d{15}$/.test(d.imei)));
    await t.ir('ventas/facturas'); await ver(vieja.detalle.find((d) => /^\d{15}$/.test(d.imei)).imei); await camara();
    await p.locator('.vta-lista tbody tr', { hasText: vieja.numero }).waitFor(); assert.equal(await p.locator('.vta-lista tbody tr').count(), 1);
    assert.equal(await t.desborda(), false);
  }
};
