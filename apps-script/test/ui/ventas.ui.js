'use strict';
/**
 * Nueva venta, facturas y detalle de una factura, de punta a punta, en cuatro sesiones a la vez (cada una con sus propios datos).
 * Usa los equipos 2 y 11 (dos iguales): vuelven al inventario con la factura anulada de demo/50_ventas.js.
 * Lo esperado sale de lo que responde el servidor (costo, margen, lo que debe cada cliente), no de números fijos:
 * los datos de los demás módulos también mueven la demostración.
 */
const A = 'EQ-000002', B = 'EQ-000011', BETA = 'TE-000003', GAMA = 'TE-000004', DELTA = 'TE-000005';
const pesos = (n) => Math.round(n).toLocaleString('es-CO');
const texto = (s) => new RegExp(s.replace(/[.$]/g, '\\$&'));
const BORRADOR = () => U.store.get('venta_borrador');

function manejar(t) {
  const p = t.page, linea = (id) => p.locator('[data-linea="' + id + '"]');
  p.setDefaultTimeout(12000);
  const m = {
    linea, ventana: () => p.locator('dialog[open]').last(), msg: () => p.locator('.vta-msg').innerText(), si: () => p.locator('dialog[open] [data-si]'),
    equipo: async (id) => (await t.api('listarEquipos', { estado: 'todos' })).find((e) => e.id === id),
    /** Cómo está un cliente según el servidor: {saldo, a_favor, plazo_dias…} */
    comoEsta: async (id) => (await t.api('listarVentas', { cliente_id: id, estado: 'abierta' })).cliente,
    async cliente(nombre) { await p.getByRole('combobox', { name: 'Cliente' }).fill(nombre); await p.getByRole('option', { name: new RegExp('CLIENTE ' + nombre, 'i') }).click(); },
    /** Como una pistola lectora: un código tras otro, sin esperar entre ellos. Termina cuando llegan los precios. */
    async leer(ids) {
      const codigos = [];
      for (const id of ids) codigos.push((await m.equipo(id)).imei);
      await p.evaluate((l) => { const i = document.querySelector('.imei-input'); l.forEach((c) => { i.value = c; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }); }, codigos);
      await m.conPrecio(ids);
    },
    conPrecio: (ids) => p.waitForFunction((l) => l.every((id) => { const n = document.querySelector('[data-linea="' + id + '"]'); return n && n.querySelector('input').value && !/Calculando/.test(n.innerText); }), ids),
    precio: (id) => linea(id).getByRole('textbox', { name: /^Precio de/ }),
    margen: (id) => linea(id).getByRole('textbox', { name: /^Margen de/ }),
    guardar: () => p.click('[data-guardar-venta]'),
    /** Guarda aceptando lo que pregunte el servidor. → las preguntas */
    async guardarAceptando() {
      const preguntas = [];
      await m.guardar();
      for (;;) {
        await p.locator('[data-venta-guardada], dialog[open] [data-si], .vta-msg .error').first().waitFor();
        if (!await m.si().count()) return preguntas;
        preguntas.push(await m.ventana().innerText());
        await m.si().click();
      }
    },
    /** Espera la pantalla de "Venta guardada", cierra la remisión que se abre sola para enviarla y devuelve la factura como quedó en el servidor. */
    async guardada() {
      const n = p.locator('[data-venta-guardada]'), doc = p.locator('dialog.doc-dlg');
      await n.waitFor(); await doc.locator('.doc-cab').waitFor();
      const v = await t.api('getVenta', { id: await n.getAttribute('data-venta-guardada') });
      if (await doc.locator('.doc-num strong').innerText() !== 'N.º ' + v.numero) throw new Error('se abrió la remisión de otra venta');
      await doc.getByRole('button', { name: 'Cerrar' }).click();
      return v;
    },
    async pagar(i, medio, valor) { const f = p.locator('.pago-fila').nth(i); await f.locator('select').selectOption({ label: medio }); if (valor) await f.locator('input.num').first().fill(String(valor)); },
    async abrirFactura(numero) { await p.locator('.vta-lista tbody tr', { has: p.locator('.vta-c-num', { hasText: new RegExp('^' + numero + '$') }) }).click(); await m.detalle(); },
    detalle: () => p.locator('.vta-ficha .vta-f-plata').waitFor(),
    quedo: (aviso) => p.locator('.vta-ficha .aviso.ok', { hasText: aviso }).waitFor(),
    cerrar: () => m.ventana().getByRole('button', { name: 'Cerrar' }).click()
  };
  return m;
}

module.exports = async ({ abrir, assert, foto }) => {
  // ================================================ administrador en computador: vender, devolver, anular y corregir
  async function computador() {
    const t = await abrir({ rol: 'admin' }), p = t.page, m = manejar(t);
    const q = await t.api('cotizar', { cliente_id: BETA, equipos: [A, B] }), [a, b] = q.equipos, arriba = (n) => Math.ceil((n - 0.5) / q.redondeo) * q.redondeo;
    const seguro = Math.max(a.minimo, b.minimo, a.costo_ref + 200000); // un precio que nunca queda por debajo de la ganancia protegida
    await t.ir('ventas/nueva');
    // se cuentan las consultas y se puede demorar la respuesta de los precios, como con mala señal
    await p.evaluate(() => {
      const real = API.llamar;
      window.llamadas = []; window.demora = null; window.sinSenal = null;
      API.llamar = function (accion) { window.llamadas.push(accion); if (accion === window.sinSenal) return Promise.reject(Object.assign(new Error('No hay conexión.'), { code: 'RED' })); const r = real.apply(API, arguments), d = window.demora; return accion === 'cotizar' && d ? d.then(() => r) : r; };
      window.demorar = () => { window.demora = new Promise((ok) => { window.soltar = () => { window.demora = null; ok(); return new Promise((x) => setTimeout(x, 60)); }; }); };
    });
    const cotizadas = () => p.evaluate(() => window.llamadas.filter((x) => x === 'cotizar').length);

    // ---- cliente y equipos
    await m.cliente('beta');
    const debe = await m.comoEsta(BETA);
    await p.locator('.vta-cliente', { hasText: debe.saldo > 0 ? 'Debe $ ' + pesos(debe.saldo) : 'No debe nada' }).waitFor();
    await m.leer([A, B]);
    assert.equal(await cotizadas(), 1, 'los agregados seguidos van en una sola consulta de precios');
    assert.deepEqual([await m.precio(A).inputValue(), await m.precio(B).inputValue()], [pesos(a.sugerido), pesos(b.sugerido)]);

    // ---- margen de esta factura en pesos: todos los precios cambian al instante, sin preguntarle al servidor
    await p.locator('.vta-margen .seg [data-id="cop"]').click();
    await p.getByRole('textbox', { name: 'Margen de esta factura' }).fill('300000');
    assert.deepEqual([await m.precio(A).inputValue(), await m.precio(B).inputValue()], [pesos(arriba(a.costo_ref + 300000)), pesos(arriba(b.costo_ref + 300000))]);
    // por equipo: se mueve el precio y se ajusta el margen, y al revés
    await m.precio(A).fill(String(a.costo_ref + 500000));
    assert.deepEqual(await m.precio(A).evaluate((x) => [getComputedStyle(x).outlineStyle, getComputedStyle(x.closest('.num-caja')).outlineStyle]), ['none', 'solid'], 'el aro de foco rodea la caja');
    assert.equal(await m.margen(A).inputValue(), '500.000');
    await m.margen(A).fill('410000');
    assert.equal(await m.precio(A).inputValue(), pesos(arriba(a.costo_ref + 410000)));
    await m.precio(A).fill(String(a.costo_ref - 90000));
    assert.match(await m.linea(A).innerText(), texto('por debajo de la ganancia protegida: lo mínimo es $ ' + pesos(a.minimo)));
    // un solo precio para los dos iguales
    await p.getByRole('textbox', { name: /^Mismo precio para los 2/ }).fill(String(seguro));
    assert.deepEqual([await m.precio(A).inputValue(), await m.precio(B).inputValue()], [pesos(seguro), pesos(seguro)]);
    const total = 2 * seguro;
    assert.equal(await p.locator('.vta-barra .total').innerText(), '$ ' + pesos(total));
    assert.equal(await cotizadas(), 1);
    await foto(t, 'nueva-pc');

    // ---- si se sale con la venta a medias, no se pierde
    await t.ir('ventas/facturas'); await t.ir('ventas/nueva');
    await p.evaluate(() => window.demorar());
    await p.locator('[data-borrador]').getByRole('button', { name: 'Seguir con esa' }).click();
    await m.linea(B).waitFor();
    assert.equal(await p.getByRole('combobox', { name: 'Cliente' }).inputValue(), 'CLIENTE BETA');
    assert.equal(await p.locator('.vta-barra .total').innerText(), '$ ' + pesos(total), 'los precios escritos a mano se conservan');

    // ---- de contado, en efectivo y USDT
    await p.locator('.vta-pago-cab [data-id="contado"]').click();
    assert.equal(await p.locator('.pago-fila input.num').first().inputValue(), pesos(total), 'el pago arranca con el total');
    await m.pagar(0, 'Efectivo', 1000000);
    await m.guardar();
    assert.match(await m.msg(), texto('Faltan $ ' + pesos(total - 1000000) + ' por pagar'));
    await p.getByRole('button', { name: /Agregar otro medio/ }).click();
    await m.pagar(1, 'Wallet USDT');
    assert.equal(await p.locator('.vta-msg .error').count(), 0, 'al corregir, el error se quita');
    await p.waitForFunction(() => window.llamadas.filter((x) => x === 'cotizar').length === 2);
    await foto(t, 'contado-pc');
    // si se sale ahora, los pagos que ya escribió tampoco se pierden; y si al volver no hay señal, la venta sigue guardada y se vuelve a ofrecer
    const pagos = () => p.locator('.pago-fila').evaluateAll((l) => l.map((f) => [f.querySelector('select').selectedOptions[0].textContent].concat(Array.from(f.querySelectorAll('input.num')).map((i) => i.value)).join('|')));
    const escritos = await pagos(), seguir = p.locator('[data-borrador]').getByRole('button', { name: 'Seguir con esa' });
    await t.ir('ventas/facturas');
    await p.evaluate(() => { UI.olvidar(); window.sinSenal = 'listarEquipos'; });
    await t.ir('ventas/nueva');
    await seguir.click(); await seguir.waitFor();
    assert.deepEqual(await p.evaluate(() => { const b = U.store.get('venta_borrador'); return [b.cliente, b.lineas.length, b.pagos.length]; }), ['CLIENTE BETA', 2, 2]);
    await p.evaluate(() => { window.sinSenal = null; });
    await seguir.click();
    await p.locator('.vta-barra', { hasText: 'pago completo' }).waitFor();
    assert.deepEqual([escritos.length, await pagos()], [2, escritos]);
    // tres toques seguidos en guardar hacen una sola factura
    const cuantas = async () => (await t.api('listarVentas', {})).ventas.length, antes = await cuantas();
    await p.evaluate(() => { const b = document.querySelector('[data-guardar-venta]'); b.click(); b.click(); b.click(); });
    const v = await m.guardada();
    assert.equal(await cuantas(), antes + 1);
    assert.deepEqual([v.total_cop, v.saldo, v.estado, v.tipo, v.abonos.length], [total, 0, 'pagada', 'contado', 2]);
    assert.equal(v.abonos.reduce((s, x) => s + x.monto_cop, 0), total, 'los pagos suman exacto aunque uno sea en USDT');
    assert.equal(await p.locator('.vta-listo-num b').innerText(), v.numero);
    await p.evaluate(() => window.soltar());
    assert.equal(await p.evaluate(BORRADOR), null, 'unos precios que llegan tarde no vuelven a crear el borrador de una venta ya guardada');
    await foto(t, 'guardada-pc');

    // ---- devolver un equipo: baja el total y lo que pagó de más queda a favor
    await p.getByRole('button', { name: 'Ver factura' }).click();
    await p.locator('.vta-ficha [data-equipo="' + B + '"]').getByRole('button', { name: /^Devolver/ }).click();
    // lo que pagó de más va primero a lo que deba de otras facturas: lo que dice la ventana es lo que hace el servidor
    const sobra = seguro, queda = Math.max(sobra - debe.saldo, 0);
    assert.match(await m.ventana().innerText(), texto(!debe.saldo ? 'quedan a favor de CLIENTE BETA' : !queda ? 'debe de otras facturas' : 'debe de otras facturas y le quedan $ ' + pesos(queda) + ' a favor'));
    await m.ventana().getByRole('button', { name: 'Devolver equipo' }).click();
    assert.match(await m.ventana().innerText(), /Escriba el motivo/);
    await m.ventana().locator('textarea').fill('Venía con la pantalla rayada');
    await m.ventana().getByRole('button', { name: 'Devolver equipo' }).click();
    await m.quedo('Equipo devuelto al inventario');
    const d = await t.api('getVenta', { id: v.id });
    assert.deepEqual([d.total_cop, d.equipos, d.saldo], [seguro, 1, 0]);
    assert.equal((await m.equipo(B)).estado, 'disponible');
    const luego = await m.comoEsta(BETA);
    assert.deepEqual([luego.saldo, luego.a_favor], [Math.max(debe.saldo - sobra, 0), debe.a_favor + queda]);
    // ---- anular: se le devolvió la plata
    await m.ventana().getByRole('button', { name: 'Anular' }).click();
    assert.match(await m.ventana().innerText(), texto('Los $ ' + pesos(seguro) + ' que ya pagó quedan a favor de CLIENTE BETA'));
    await m.ventana().locator('[data-id="anular"]').click();
    assert.match(await m.ventana().innerText(), texto('Los $ ' + pesos(total) + ' que pagó con esta factura se anulan'), 'se habla de todo lo que se pagó, no solo de lo que quedó aplicado');
    await foto(t, 'anular-pc');
    await m.ventana().locator('textarea').fill('El cliente se arrepintió');
    await m.ventana().getByRole('button', { name: 'Anular factura' }).click();
    if (debe.saldo > 0) { // lo que sobró de esta factura había abonado otra: se dice cuál antes de anular
      await m.si().waitFor();
      assert.match(await m.ventana().innerText(), texto('Los pagos de la factura ' + v.numero + ' también abonaron'));
      await foto(t, 'anular-reabre-pc');
      await m.si().click();
    }
    await m.quedo('Factura anulada');
    assert.equal((await m.equipo(A)).estado, 'disponible');
    const alFinal = await m.comoEsta(BETA);
    assert.deepEqual([alFinal.saldo, alFinal.a_favor], [debe.saldo, debe.a_favor], 'el cliente queda como estaba antes de la venta');
    assert.equal(await m.ventana().getByRole('button', { name: /Editar|Anular|Devolver|Abonar/ }).count(), 0, 'una anulada ya no se cambia');
    assert.doesNotMatch(await m.ventana().innerText(), /Gana|Costó/);
    await m.cerrar();

    // ---- otra persona vende el equipo mientras se arma la factura
    await p.getByRole('button', { name: 'Otra venta' }).click();
    assert.equal(await p.locator('[data-borrador]').count(), 0);
    await m.cliente('delta'); await m.leer([A, B]);
    await t.api('crearVenta', { cliente_id: BETA, tipo: 'credito', confirmar_minimo: true, lineas: [{ equipo_id: A, precio_cop: seguro }], pagos: [] });
    await m.guardar();
    await m.linea(A).getByText('Ya no está disponible').waitFor();
    assert.match(await m.msg(), /ya se vendió en la factura \d+ a CLIENTE BETA/);
    await m.linea(A).getByRole('button', { name: /^Quitar/ }).click();
    await m.guardarAceptando();
    const w = await m.guardada();
    assert.deepEqual(w.lineas.map((l) => l.equipo_id), [B]);

    // ---- saldo a favor: con lo que un cliente pagó de más se paga otra factura, sin pedir otro pago
    await t.api('anularVenta', { id: w.id, motivo: 'prueba' });
    const efectivo = (await t.api('mediosPago')).find((x) => x.nombre === 'Efectivo').medio_id;
    await t.api('crearVenta', { cliente_id: GAMA, tipo: 'contado', confirmar_minimo: true, confirmar_excedente: true, lineas: [{ equipo_id: B, precio_cop: seguro }], pagos: [{ medio_id: efectivo, monto: seguro + 90000000 }] });
    const libres = (await t.api('listarEquipos', { estado: 'disponible' })).filter((e) => e.costo_total > 0).map((e) => e.id);
    await p.getByRole('button', { name: 'Otra venta' }).click();
    await m.leer([libres[0]]);
    // el precio es de cada cliente: mientras llega el suyo no se guarda con el de antes
    await p.evaluate(() => window.demorar());
    await m.cliente('gama');
    await p.locator('.vta-pago-cab [data-id="contado"]').click();
    await p.getByLabel(/Usar su saldo a favor/).check();
    assert.equal(await p.locator('.pago-fila').first().isVisible(), false, 'con el saldo a favor alcanza: no pide medio de pago');
    await m.guardar();
    assert.match(await m.msg(), /Espere un segundo: se están calculando los precios/);
    await p.waitForFunction(() => window.llamadas[window.llamadas.length - 1] === 'cotizar');
    await p.evaluate(() => window.soltar());
    await m.conPrecio([libres[0]]);
    assert.equal(await m.msg(), 'Ya llegaron los precios. Revíselos y toque "Guardar venta".', 'el aviso no se borra solo: parecería que ya guardó');
    await m.guardarAceptando();
    const f = await m.guardada();
    assert.deepEqual([f.saldo, f.abonado, f.estado], [0, f.total_cop, 'pagada']);
    assert.match(await p.locator('.vta-listo').innerText(), /Le quedan \$ [\d.]+ a favor/);

    // ---- margen que se queda para el cliente, equipo en servicio técnico y abono mayor al total: cada cosa se pregunta una vez
    const taller = (await t.api('listarEquipos', { estado: 'todos' })).find((e) => e.estado === 'reparacion' && e.costo_total > 0), eq = taller ? taller.id : libres[1];
    await p.getByRole('button', { name: 'Otra venta' }).click();
    await m.cliente('beta'); await m.leer([eq]);
    if (taller) assert.match(await m.linea(eq).innerText(), /Está en servicio técnico/);
    await p.locator('.vta-margen .seg [data-id="cop"]').click();
    await p.getByRole('textbox', { name: 'Margen de esta factura' }).fill('353000');
    await p.getByLabel('Dejar este margen para CLIENTE BETA').check();
    const precio = Number((await m.precio(eq).inputValue()).replace(/\./g, ''));
    await p.getByLabel('Deja un abono ahora').check();
    await m.pagar(0, 'Efectivo', precio + 500000);
    const preguntas = (await m.guardarAceptando()).join('\n');
    if (taller) assert.match(preguntas, /servicio técnico/);
    assert.match(preguntas, /Los \$ ?500\.000 que sobran/);
    const g = await m.guardada();
    assert.deepEqual([g.total_cop, g.saldo, g.margen_tipo, g.margen_valor], [precio, 0, 'cop', 353000]);
    const suyo = (await t.api('cotizar', { cliente_id: BETA, equipos: [libres[1]] })).equipos[0];
    assert.deepEqual([suyo.margen_origen, suyo.margen_tipo, suyo.margen_valor], ['cliente', 'cop', 353000], 'quedó como margen del cliente');

    // ---- corregir un precio por debajo de lo protegido: avisa y pregunta
    await p.getByRole('button', { name: 'Ver factura' }).click(); await m.detalle();
    await m.ventana().getByRole('button', { name: 'Editar' }).click();
    await m.ventana().getByLabel(g.lineas[0].producto).fill(String(precio - 700000));
    assert.match(await m.ventana().innerText(), texto('pasa de $ ' + pesos(precio) + ' a $ ' + pesos(precio - 700000)));
    await foto(t, 'editar-pc');
    await m.ventana().getByRole('button', { name: 'Guardar cambios' }).click();
    await m.si().click();
    await m.quedo('Factura corregida');
    const c = await t.api('getVenta', { id: g.id });
    assert.deepEqual([c.total_cop, c.saldo, c.lineas[0].bajo_minimo], [precio - 700000, 0, true]);
    await m.cerrar();

    // ---- anular una que salió de consignación: el equipo no vuelve a la bodega del cliente, y la ventana dice a cuál va
    const k = await t.api('venderConsignacion', { ids: ['CO-000002'], tipo: 'credito', pagos: [] });
    await t.ir('ventas/facturas?v=' + k.id); await m.detalle();
    await m.ventana().getByRole('button', { name: 'Anular' }).click();
    const vuelve = await m.ventana().locator('select option').first().innerText();
    await m.ventana().locator('textarea').fill('El cliente no lo vendió');
    await m.ventana().getByRole('button', { name: 'Anular factura' }).click();
    await m.quedo('Factura anulada');
    assert.equal((await m.equipo((await t.api('getVenta', { id: k.id })).lineas[0].equipo_id)).bodega, vuelve);
    await m.cerrar();

    // ---- pagada antes del saldo inicial de la cuenta: se explica por qué ese saldo no cambió
    const deAntes = await t.api('crearVenta', { cliente_id: GAMA, tipo: 'contado', fecha: await p.evaluate(() => UI.masDias(U.hoyISO(), -60)), confirmar_minimo: true, lineas: [{ equipo_id: libres[1], precio_cop: seguro }], pagos: [{ medio_id: efectivo, monto: seguro }] });
    await t.ir('ventas/facturas?v=' + deAntes.id); await m.detalle();
    assert.match(await m.ventana().innerText(), /El pago es anterior al saldo inicial de Efectivo \(.+\): paga la factura, pero no cambia ese saldo/);
  }

  // ================================================ administrador en celular: facturas viejas, soporte, buscar, exportar y vender
  async function celular() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page, m = manejar(t);
    const vieja = (await t.api('listarVentas', {})).ventas.find((v) => !v.fecha && !v.detalle.length && v.estado === 'abierta');
    assert.ok(vieja, 'la demostración debe traer una factura vieja sin fecha ni equipos');
    await t.ir('ventas/facturas?v=' + vieja.id); // abierta desde un enlace
    await m.detalle();
    assert.match(await m.ventana().innerText(), /no tiene el detalle de los equipos/);
    await m.cerrar();
    assert.equal(await t.desborda(), false, 'facturas no se sale a lo ancho');
    // ---- ponerle la fecha y el valor
    await p.click('[data-filtro="sin-fecha"]');
    await m.abrirFactura(vieja.numero);
    await m.ventana().getByRole('button', { name: 'Editar' }).click();
    const hoy = await p.evaluate(() => U.hoyISO()), hace5 = await p.evaluate(() => UI.masDias(U.hoyISO(), -5)), valor = vieja.total_cop + 200000;
    await m.ventana().locator('.combo-caja input.elegido').waitFor(); // ya llegó la lista de clientes
    await m.ventana().getByRole('combobox', { name: 'Cliente' }).fill('gama'); await p.getByRole('option', { name: /CLIENTE GAMA/ }).click();
    assert.match(await m.ventana().innerText(), /La factura pasa a nombre de CLIENTE GAMA/);
    await m.ventana().getByRole('combobox', { name: 'Cliente' }).fill(vieja.cliente); await p.getByRole('option', { name: vieja.cliente }).click();
    await m.ventana().getByLabel('Fecha').fill(hace5);
    await m.ventana().getByLabel('Valor de la factura').fill(String(valor));
    assert.match(await m.ventana().innerText(), texto('pasa de $ ' + pesos(vieja.total_cop) + ' a $ ' + pesos(valor)));
    await foto(t, 'corregir-cel');
    await m.ventana().getByRole('button', { name: 'Guardar cambios' }).click();
    await m.quedo('Factura corregida');
    const v = await t.api('getVenta', { id: vieja.id });
    assert.deepEqual([v.fecha, v.total_cop, v.saldo + v.abonado], [hace5, valor, valor]);
    // ---- soporte enviado
    await m.ventana().getByLabel('Soporte enviado al cliente').check();
    await m.ventana().getByText('Enviado el').waitFor();
    assert.equal((await t.api('getVenta', { id: vieja.id })).soporte_enviado, true);
    await foto(t, 'detalle-cel');
    await m.cerrar(); await t.quieto();

    // ---- buscar por IMEI en todas las fechas, filtrar y exportar
    const e1 = await m.equipo('EQ-000001');
    await p.click('[data-filtro="todas-las-fechas"]'); await t.quieto();
    await p.locator('.vta-buscar input').fill(e1.imei);
    await p.waitForFunction(() => document.querySelectorAll('.vta-lista tbody tr').length === 1);
    assert.match(await p.locator('.vta-lista tbody tr').innerText(), /CLIENTE SOCIO DEMO/);
    await p.locator('.vta-buscar input').fill('');
    await p.waitForFunction(() => document.querySelectorAll('.vta-lista tbody tr').length > 5);
    await foto(t, 'facturas-cel');
    await p.evaluate(() => { const real = XLSX_JOTA.descargar; XLSX_JOTA.descargar = function (n, hojas) { window.exportado = hojas; return real.apply(XLSX_JOTA, arguments); }; });
    const [bajada] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar="facturas"]')]);
    assert.match(bajada.suggestedFilename(), /^JOTA_facturas_.*\.xlsx$/);
    const xl = await p.evaluate(() => {
      const [f, e] = window.exportado, col = (h, c) => h.filas.map((x) => x[h.encabezados.indexOf(c)]), suma = (l) => l.reduce((s, x) => s + (Number(x) || 0), 0);
      return {
        columnas: ['Total', 'Debe', 'Equipos', 'Ganancia'].map((c) => suma(col(f, c))), pantalla: Array.from(document.querySelectorAll('.vta-kpis .kpi .v')).map((x) => Number(x.innerText.replace(/[^\d-]/g, ''))),
        conDetalle: suma(col(f, 'Total').filter((x, i) => col(f, 'Equipos')[i] > 0)), equipos: suma(col(e, 'Precio')), anulada: f.filas.filter((x) => x[0] === '0004').map((x) => [x[6], x[x.length - 1]])
      };
    });
    assert.deepEqual(xl.columnas, xl.pantalla, 'al sumar las columnas del Excel da lo mismo que en la pantalla');
    assert.equal(xl.equipos, xl.conDetalle);
    assert.deepEqual(xl.anulada, [['', 10000000]], 'lo anulado va en su propia columna');
    await p.click('[data-filtro="soporte-pendiente"]');
    const deAntes = (await t.api('listarVentas', {})).ventas.filter((x) => x.usuario === 'Carga inicial').map((x) => x.numero), porEnviar = await p.locator('.vta-lista tbody .vta-c-num').allInnerTexts();
    assert.ok(deAntes.length && porEnviar.length);
    assert.deepEqual(porEnviar.filter((x) => deAntes.includes(x)), [], 'a las de antes de la app no les falta ningún soporte');
    await p.click('[data-filtro="soporte-pendiente"]');
    await p.click('[data-filtro="anulada"]');
    assert.deepEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.vta-lista tbody .vta-c-est')).map((x) => x.innerText).filter((x) => x !== 'Anulada')), []);
    assert.equal(await t.desborda(), false);

    // ---- nueva venta desde un enlace: los renglones del inventario no se montan y los botones se pueden tocar
    const q = (await t.api('cotizar', { cliente_id: DELTA, equipos: [A, B] })).equipos, puesto = q[0].sugerido + 70000;
    await t.ir('ventas/nueva?cliente=' + DELTA + '&equipos=' + A + ',' + B + '&precios=' + puesto + ',');
    await m.conPrecio([A, B]);
    assert.deepEqual([await m.precio(A).inputValue(), await m.precio(B).inputValue()], [pesos(puesto), pesos(q[1].sugerido)], 'el precio que ya traía se respeta; el que venía vacío es el sugerido');
    assert.equal(await p.evaluate(() => Array.from(document.querySelectorAll('.selec-eq')).filter((x) => x.scrollHeight > x.clientHeight + 1).length), 0, 'renglones del inventario montados');
    assert.deepEqual(await p.evaluate(() => Array.from(document.querySelectorAll('main .pila .btn, main .vta-x, main .chip')).filter((x) => x.offsetParent && x.offsetHeight < 40).map((x) => x.innerText)), [], 'botones de menos de 40 px');
    assert.equal(await t.desborda(), false, 'nueva venta no se sale a lo ancho');
    await foto(t, 'nueva-cel');
    // si falta algo, se dice y se lleva a la persona hasta ese campo
    const foco = () => p.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.type), fecha = p.getByLabel('Fecha de la venta');
    await fecha.fill(''); await m.guardar();
    assert.match(await m.msg(), /Escriba la fecha de la venta completa/);
    assert.equal(await foco(), 'date');
    await fecha.fill(hoy);
    await m.precio(B).fill(''); await m.guardar();
    assert.match(await m.msg(), /Escriba el precio de/);
    assert.match(await foco(), /^Precio de/);
    await m.precio(B).fill(String(q[1].sugerido * 10));
    assert.match(await m.linea(B).innerText(), /le sobra un cero/);
    await m.precio(B).fill(String(q[1].sugerido));
    assert.doesNotMatch(await m.linea(B).innerText(), /le sobra un cero/);
    // a crédito: vence con el plazo del cliente
    const plazo = (await m.comoEsta(DELTA)).plazo_dias;
    await m.guardarAceptando();
    const n = await m.guardada();
    assert.deepEqual([n.cliente, n.tipo, n.fecha, n.vence, n.equipos], ['CLIENTE DELTA', 'credito', hoy, await p.evaluate((x) => UI.masDias(U.hoyISO(), x), plazo), 2]);
    await foto(t, 'guardada-cel');

    // ---- una venta a medias también se puede descartar
    await p.getByRole('button', { name: 'Otra venta' }).click(); await t.quieto();
    await m.cliente('alfa');
    await t.ir('ventas/facturas'); await t.ir('ventas/nueva');
    await p.locator('[data-borrador]').getByRole('button', { name: 'Descartarla' }).click();
    assert.deepEqual([await p.locator('[data-borrador]').count(), await p.evaluate(BORRADOR)], [0, null]);
  }

  // ================================================ asistente en celular: vende a crédito con abono y nunca ve costos
  async function asistente() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page, m = manejar(t);
    const sinCostos = async (donde) => assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /cost[oó]|margen|ganancia|\bgana\b|utilidad/i, 'el asistente ve costos en ' + donde);
    // una venta a medias del administrador en este mismo navegador (con su margen) no se le muestra
    await p.evaluate(() => U.store.set('venta_borrador', { usuario: 'otra@persona', cuando: U.ahoraISO(), cliente: 'CLIENTE ALFA', lineas: [], margen: { tipo: 'pct', valor: 9 } }));
    await t.ir('ventas/nueva');
    assert.deepEqual([await p.locator('[data-borrador]').count(), await p.evaluate(BORRADOR)], [0, null]);

    const favor = (await m.comoEsta(DELTA)).a_favor;
    await m.cliente('delta');
    await p.locator('.imei-input').fill((await m.equipo(A)).imei); await p.locator('.imei-input').press('Enter');
    await m.conPrecio([A]);
    const sugerido = Number((await m.precio(A).inputValue()).replace(/\./g, '')), queda = Math.max(sugerido - favor - 700000, 0);
    assert.ok(sugerido > 1000000);
    await sinCostos('nueva venta');
    assert.equal(await p.getByRole('textbox', { name: /Margen/ }).count(), 0);
    // un precio muy bajo no pasa, y el mensaje no deja calcular el costo
    await m.precio(A).fill('1500000');
    assert.match(await m.linea(A).innerText(), /por debajo del precio sugerido/);
    await m.guardar();
    await p.locator('.vta-msg .error').waitFor();
    await sinCostos('el mensaje de precio bajo');
    assert.deepEqual((await m.msg()).match(/\d{1,3}(\.\d{3}){2}/g), ['1.500.000'], 'el único valor del mensaje es el que él mismo escribió');
    await foto(t, 'precio-bajo-asistente');
    await m.linea(A).getByRole('button', { name: /Volver al sugerido/ }).click();
    await p.getByLabel('Deja un abono ahora').check();
    await m.pagar(0, 'Efectivo', 700000);
    assert.match(await p.locator('.vta-barra').innerText(), texto('queda debiendo $ ' + pesos(queda)));
    await foto(t, 'nueva-asistente');
    await m.guardar();
    const v = await m.guardada();
    assert.deepEqual([v.total_cop, v.saldo, v.usuario, v.utilidad, v.costo_total], [sugerido, queda, 'Asistente', undefined, undefined]);
    await sinCostos('venta guardada');
    // la remisión, abonar y ver un pago los abren otros módulos: aquí se comprueba qué se les pide y que el detalle se vuelve a leer
    await p.evaluate(() => {
      window.pedidos = []; window.abono = { id: 'AB-1' };
      const anota = (que) => function (ctx, a, b) { window.pedidos.push([que, JSON.parse(JSON.stringify(a))]); const o = b || a; (o.alGuardar || o.alCambiar)(que === 'Abonos.nuevo' ? window.abono : { soporte_enviado: true, soporte_fecha: U.hoyISO() }); };
      Docs.abrir = anota('Docs.abrir'); Abonos.nuevo = anota('Abonos.nuevo'); Abonos.abrir = anota('Abonos.abrir');
    });
    await p.getByRole('button', { name: 'Enviar soporte por WhatsApp' }).click(); await p.getByRole('button', { name: 'Soporte enviado ✓' }).waitFor();
    await p.getByRole('button', { name: 'Ver factura' }).click(); await m.detalle();
    await sinCostos('el detalle');
    assert.deepEqual([await m.ventana().getByRole('button', { name: /Editar|Anular|Devolver/ }).count(), await m.ventana().getByRole('button', { name: 'Abonar' }).count()], [0, queda ? 1 : 0]);
    await foto(t, 'detalle-asistente');
    if (queda) {
      await m.ventana().getByRole('button', { name: 'Abonar' }).click(); await m.quedo('Abono guardado');
      // sin un abono de vuelta (solo usó el saldo a favor, o se cortó la red): no se dice que hubo un abono
      await p.evaluate(() => { window.abono = null; });
      await m.ventana().getByRole('button', { name: 'Abonar' }).click(); await m.quedo('Quedó guardado');
    }
    await m.ventana().getByRole('button', { name: 'Ver el pago de $ 700.000' }).click(); await t.quieto();
    await m.ventana().getByRole('button', { name: 'Remisión' }).click(); await t.quieto();
    const doc = ['Docs.abrir', { tipo: 'remision', id: v.id }], pago = v.abonos.find((a) => a.con_factura).abono_id;
    assert.deepEqual(await p.evaluate(() => window.pedidos), [doc].concat(queda ? Array(2).fill(['Abonos.nuevo', { cliente_id: DELTA, venta_id: v.id }]) : [], [['Abonos.abrir', pago], doc]));
    await m.ventana().getByRole('button', { name: 'Estado de cuenta' }).click();
    assert.match(await p.evaluate(() => location.hash), new RegExp('cartera/estado\\?t=' + DELTA + '$'));
    assert.equal(await p.locator('dialog[open]').count(), 0);
    await t.ir('ventas/facturas');
    await m.abrirFactura(v.numero); await m.cerrar();
    await sinCostos('facturas');
    assert.equal(await t.desborda(), false);
  }

  // ================================================ soporte por WhatsApp desde la venta: la casilla, el teléfono que falta y la remisión que se abre sola
  async function soporte() {
    const t = await abrir({ rol: 'admin' }), p = t.page, m = manejar(t), envio = p.locator('.envio'), si = p.getByRole('checkbox', { name: 'Enviar soporte por WhatsApp (PDF)' }), doc = p.locator('dialog.doc-dlg'), lista = p.locator('.vta-listo');
    const libres = (await t.api('listarEquipos', { estado: 'disponible' })).filter((e) => e.costo_total > 0).map((e) => e.id), dice = (x) => envio.locator('.envio-det', { hasText: x }).waitFor();
    await p.evaluate(() => { window.abiertos = []; window.open = (u) => { window.abiertos.push(u); return {}; }; });
    await t.ir('ventas/nueva');
    // en el computador se ve sin bajar, al lado de "Guardar venta", y viene marcada
    const cerca = await p.evaluate(() => { const a = document.querySelector('.envio').getBoundingClientRect(), b = document.querySelector('[data-guardar-venta]').getBoundingClientRect(); return a.bottom <= innerHeight && a.right <= b.left && b.left - a.right < 40; });
    assert.deepEqual([cerca, await si.isChecked()], [true, true]);
    await dice('Al guardar queda listo para enviar.');
    // el cliente no tiene WhatsApp: lo dice y se agrega ahí mismo
    await m.cliente('gama'); await dice('CLIENTE GAMA no tiene WhatsApp guardado.');
    await foto(t, 'soporte-sin-telefono-pc');
    await envio.getByRole('button', { name: 'Agregar WhatsApp' }).click();
    await m.ventana().getByLabel('WhatsApp').fill('300 000 0044');
    await m.ventana().getByRole('button', { name: /^Guardar/ }).click();
    await dice('Al guardar queda listo para enviar al 300 000 0044.');
    // angosta la ventana: pasa al final del formulario; al ensancharla vuelve a la barra
    const donde = () => p.evaluate(() => !!document.querySelector('.envio').closest('.vta-barra'));
    await p.setViewportSize({ width: 900, height: 900 }); await p.locator('.vta-col .envio').waitFor(); assert.equal(await donde(), false);
    await p.setViewportSize({ width: 1280, height: 900 }); await p.locator('.vta-barra .envio').waitFor();
    // sin marcar queda recordado con la venta a medias
    await si.uncheck(); await dice('No se envía ahora. Después lo envía desde la factura.');
    await t.ir('ventas/facturas'); await t.ir('ventas/nueva');
    assert.equal(await si.isChecked(), true);
    await p.getByRole('button', { name: 'Seguir con esa' }).click(); await dice('No se envía ahora'); assert.equal(await si.isChecked(), false);
    await si.check(); await dice('300 000 0044');
    // al guardar se abre la remisión, dice que la venta quedó y se envía de una vez
    await m.leer([libres[0]]); await m.guardar();
    await doc.getByText('Venta guardada. Falta enviarle el soporte al cliente.').waitFor(); await doc.locator('.doc-cab').waitFor();
    await foto(t, 'soporte-remision-pc');
    const [pdf] = await Promise.all([p.waitForEvent('download'), doc.getByRole('button', { name: 'Enviar por WhatsApp' }).click()]);
    assert.match(pdf.suggestedFilename(), /^Remision \d+ CLIENTE GAMA\.pdf$/);
    assert.match(await p.evaluate(() => window.abiertos.join()), /^https:\/\/wa\.me\/573000000044\?text=/);
    await doc.getByRole('button', { name: 'Sí, ya lo envié' }).click(); await doc.getByText('quedó marcado como enviado').waitFor();
    await doc.getByRole('button', { name: 'Cerrar' }).click();
    await lista.getByRole('button', { name: 'Soporte enviado ✓' }).waitFor();
    assert.equal((await t.api('getVenta', { id: await p.locator('[data-venta-guardada]').getAttribute('data-venta-guardada') })).soporte_enviado, true);
    // en la siguiente vuelve a salir marcada; sin marcar no se abre nada y se puede enviar después
    await lista.getByRole('button', { name: 'Otra venta' }).click();
    assert.equal(await si.isChecked(), true);
    // agregarle el WhatsApp y de paso cambiarle el plazo no desmarca "Usar su saldo a favor" ni toca lo que ya se decidió en esta venta
    await t.api('guardarTercero', { id: GAMA, telefono_whatsapp: '' }); await t.api('registrarAbono', { cliente_id: GAMA, medio_id: 'CU-000001', fecha: await p.evaluate(() => U.hoyISO()), monto: 3000000, confirmar_excedente: true }); await p.evaluate(() => UI.olvidar()); await t.ir('ventas/facturas'); await t.ir('ventas/nueva');
    await m.cliente('gama'); await m.leer([libres[1]]); await p.locator('.vta-pago-cab [data-id="contado"]').click();
    const favor = p.getByLabel(/Usar su saldo a favor/), pago = async () => [await favor.isChecked(), await p.locator('.pago-fila input.num').first().inputValue()]; await favor.check(); await p.locator('.pago-fila select').first().selectOption({ label: 'Efectivo' }); await dice('no tiene WhatsApp guardado');
    await p.waitForFunction(() => document.querySelector('.pago-fila input.num').value); const antesDe = await pago(); assert.equal(antesDe[0], true);
    await envio.getByRole('button', { name: 'Agregar WhatsApp' }).click(); await m.ventana().getByLabel('WhatsApp').fill('300 000 0044'); await m.ventana().getByLabel('Plazo de crédito').fill('21');
    await m.ventana().getByRole('button', { name: /^Guardar/ }).click(); await dice('Al guardar queda listo para enviar al 300 000 0044.'); await t.quieto(); await m.conPrecio([libres[1]]);
    assert.deepEqual(await pago(), antesDe);
    await t.ir('ventas/facturas'); await t.ir('ventas/nueva'); await p.getByRole('button', { name: 'Descartarla' }).click();
    await si.uncheck(); await m.cliente('beta'); await m.leer([libres[1]]); await m.guardar();
    await lista.getByRole('button', { name: 'Enviar soporte por WhatsApp' }).waitFor(); await t.quieto();
    assert.equal(await doc.count(), 0);
    // si se va a otra pantalla mientras guarda, allá se le dice que quedó, pero no se le abre nada encima
    await lista.getByRole('button', { name: 'Otra venta' }).click(); await m.cliente('beta'); await m.leer([libres[2]]);
    await p.evaluate(() => { const real = API.llamar; API.llamar = (a, d, o) => (a === 'crearVenta' ? new Promise((ya) => { window.soltar = ya; }) : Promise.resolve()).then(() => real(a, d, o)); });
    await m.guardar(); await t.ir('ventas/facturas'); await p.evaluate(() => window.soltar());
    await p.getByText(/^Quedó guardada la factura \d+ de CLIENTE BETA\. Falta enviarle el soporte: está en Ventas › Facturas\.$/).waitFor(); await t.quieto();
    assert.equal(await doc.count(), 0);
  }

  await Promise.all([computador(), celular(), asistente(), soporte()]);
};
