'use strict';
/**
 * Consignación de punta a punta: el administrador en el celular entrega, corrige y registra que vendió; el asistente en el computador entrega, vende y recibe de vuelta.
 * Recibe sus propios equipos (IMEI que empiezan por 99) y solo comprueba esos registros y los de su demostración: los demás módulos pueden agregar lo suyo sin dañarla.
 */
const DELTA = 'TE-000005', BETA = 'TE-000003', ALFA = 'TE-000002';
const NADA_DE_COSTOS = /gana |pierde|costo|cuesta|margen|utilidad|mínimo protegido/i;

/** IMEI ficticio con su dígito de verificación. */
function imei(n) {
  const d = '9900000000' + String(n).padStart(4, '0');
  const s = d.split('').reduce((t, c, i) => { let x = Number(c); if (i % 2) { x *= 2; if (x > 9) x -= 9; } return t + x; }, 0);
  return d + (10 - s % 10) % 10;
}
const miles = (n) => n.toLocaleString('es-CO');

/** Recibe un equipo de prueba en una bodega propia. Con costo, solo el administrador. */
async function recibir(t, n, color, costo) {
  const bodega = (await t.api('listarBodegas')).find((b) => b.nombre === 'BODEGA NORTE');
  return t.api('recibirEquipo', Object.assign({ imei: imei(n), producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color, procedencia: 'nuevo', bodega_id: bodega.id }, costo ? { costo_cop: costo } : {}));
}
/** Documentos, facturas y WhatsApp son de otros módulos: aquí se anota qué se les pide abrir. */
async function espiar(p) {
  await p.evaluate(() => {
    window.pedidos = [];
    window.Docs = Object.assign({}, window.Docs, { abrir: (ctx, o) => { window.pedidos.push(['documento', o.tipo, o.id]); } });
    window.Facturas = Object.assign({}, window.Facturas, { abrir: (ctx, id) => { window.pedidos.push(['factura', id]); } });
    window.open = (u) => { window.pedidos.push(['whatsapp', decodeURIComponent(u), u.length]); return null; };
    const llamar = API.llamar; window.enviado = {}; window.demora = 0; // demora: lo que tarda en llegar un precio
    API.llamar = async (accion, datos, o) => {
      window.enviado[accion] = datos;
      if (accion === 'cotizar' && window.demora) await new Promise((r) => { setTimeout(r, window.demora); });
      return llamar(accion, datos, o);
    };
  });
}
/** Lo último que la pantalla le mandó al servidor en esa acción. */
const enviado = (p, accion) => p.evaluate((a) => window.enviado[a], accion);
const ultimo = (p) => p.evaluate(() => window.pedidos[window.pedidos.length - 1]);
const ventana = (p) => p.locator('dialog[open]').last();
const boton = (p, nombre) => ventana(p).getByRole('button', { name: nombre });
const mias = async (t, ids) => (await t.api('historialConsignaciones', {})).filter((c) => ids.includes(c.equipo_id) && c.estado !== 'devuelta');
/** Espera a que la lista termine de actualizarse después de guardar (se repinta en el mismo sitio, sin "Cargando…"). */
const alDia = async (t) => { await t.quieto(); await t.page.waitForFunction(() => !document.querySelector('.cs[aria-busy], .cs-hist[aria-busy]')); };

module.exports = async ({ abrir, assert, foto }) => {
  const [a, b] = await Promise.all([abrir({ rol: 'admin', movil: true }), abrir({ rol: 'asistente', movil: false })]);

  // ================= administrador, celular =================
  async function administrador(t) {
    const p = t.page;
    await espiar(p);
    const uno = await recibir(t, 1, 'AZUL', 4000000), dos = await recibir(t, 2, 'NARANJA', 3000000), otroUno = await recibir(t, 4, 'AZUL', 4000000);
    await t.ir('cartera/consignacion');
    await foto(t, 'admin-movil-calle');
    await p.getByRole('tab', { name: 'Entregar' }).click(); await t.quieto();
    const entregar = p.getByRole('button', { name: 'Entregar', exact: true });
    await entregar.click();
    assert.match(await p.locator('.barra-tras-pie .aviso').innerText(), /Elija el cliente/);
    await p.getByRole('combobox', { name: 'Cliente' }).fill('delta');
    await p.getByRole('option', { name: /CLIENTE DELTA/ }).click();
    await entregar.click();
    assert.match(await p.locator('.barra-tras-pie .aviso').innerText(), /Agregue al menos un equipo/);

    // uno leyendo el IMEI completo; el otro buscándolo y tocándolo en el inventario que está a la vista
    const buscador = p.locator('.selector input');
    await buscador.fill(imei(1)); await buscador.press('Enter');
    await buscador.fill('99000000000002');
    await p.locator('.selec-eq[data-eq="' + dos.id + '"]').click();
    const elegido = (id) => p.locator('.cs-elegido[data-eq="' + id + '"]'), precio = (id) => elegido(id).locator('input[aria-label^="Precio"]');
    const sugerido = {};
    (await t.api('cotizar', { cliente_id: DELTA, equipos: [uno.id, dos.id] })).equipos.forEach((q) => { sugerido[q.id] = q.sugerido; });
    await p.waitForFunction((id) => document.querySelector('.cs-elegido[data-eq="' + id + '"] input.num').value !== '', dos.id);
    assert.deepEqual([await precio(uno.id).inputValue(), await precio(dos.id).inputValue()], [miles(sugerido[uno.id]), miles(sugerido[dos.id])], 'el precio sugerido llega puesto');
    assert.match(await elegido(uno.id).innerText(), /Es el precio sugerido/);
    // el margen se escribe en % o en pesos, para toda la entrega o para un equipo, y el precio es el mismo que calcula el servidor
    const caja = p.locator('.cs-margen'), puestos = async () => [await precio(uno.id).inputValue(), await precio(dos.id).inputValue()];
    const con = async (tipo, valor) => (await t.api('cotizar', { cliente_id: DELTA, equipos: [uno.id, dos.id], margen_tipo: tipo, margen_valor: valor })).equipos.map((q) => miles(q.sugerido));
    assert.match(await caja.innerText(), /Margen de esta entrega[\s\S]*Es el margen/);
    await caja.locator('input').fill('12,5');
    assert.deepEqual(await puestos(), await con('pct', 12.5), 'margen en %');
    await caja.locator('[data-id="cop"]').click();
    assert.deepEqual(await puestos(), [miles(sugerido[uno.id]), miles(sugerido[dos.id])], 'mientras lo escribe, el precio normal');
    await caja.locator('input').fill('250000');
    assert.deepEqual(await puestos(), await con('cop', 250000), 'margen en pesos');
    assert.match(await caja.innerText(), /Solo para esta entrega\. Lo normal es/);
    await foto(t, 'admin-movil-margen');
    await elegido(dos.id).locator('input[aria-label^="Margen"]').fill('400000');
    assert.deepEqual(await puestos(), [(await con('cop', 250000))[0], (await con('cop', 400000))[1]], 'margen de un solo equipo');
    // se agrega otro igual al primero y su precio llega mientras se escribe el margen de un equipo: no borra lo que va escrito
    await p.evaluate(() => { window.demora = 500; });
    await buscador.fill(imei(4)); await buscador.press('Enter');
    const suMargen = elegido(dos.id).locator('input[aria-label^="Margen"]');
    await suMargen.click(); await p.keyboard.type('41');
    await p.waitForFunction((id) => (document.querySelector('.cs-elegido[data-eq="' + id + '"] input.num') || {}).value, otroUno.id);
    await p.keyboard.type('0000');
    assert.equal(await suMargen.inputValue(), '410.000');
    await p.evaluate(() => { window.demora = 0; });
    // el precio escrito a mano se le pasa a los iguales con un toque
    await precio(uno.id).fill('4600000');
    await elegido(uno.id).getByRole('button', { name: 'Cobrar lo mismo por el otro igual' }).click();
    assert.equal(await precio(otroUno.id).inputValue(), '4.600.000');
    await elegido(otroUno.id).getByRole('button', { name: /^Quitar/ }).click();
    // costos 4.000.000 y 3.000.000; a 4.500.000 y 3.300.000 gana 500.000 (12,5 %) y 300.000 (10 %): en total 800.000 de 7.000.000 = 11,43 %
    await precio(uno.id).fill('4500000'); await precio(dos.id).fill('3300000');
    assert.equal(await p.locator('.barra-tras-pie .aviso').count(), 0, 'el mensaje de lo que faltaba se quita solo');
    assert.match(await elegido(uno.id).innerText(), /Gana \$ 500\.000 · 12,5 %/);
    assert.match(await elegido(dos.id).innerText(), /Gana \$ 300\.000 · 10 %/);
    assert.match(await p.locator('.barra-total').innerText(), /2 equipos[\s\S]*\$ 7\.800\.000[\s\S]*Gana \$ 800\.000 · 11,43 %/);
    assert.equal(await t.desborda(), false, 'Entregar no se sale a lo ancho');
    await foto(t, 'admin-movil-entregar');
    // la entrega a medias no se pierde: ni al ir a otra pantalla ni al recargar la página (con el margen que se le había puesto)
    await t.ir('inicio'); await p.reload(); await t.quieto();
    await t.ir('cartera/consignacion?tab=entregar'); await t.quieto();
    const oferta = p.locator('[data-borrador]');
    assert.match(await oferta.innerText(), /Tiene una entrega sin terminar: CLIENTE DELTA, 2 equipos/);
    assert.equal(await p.locator('.cs-elegido').count(), 0, 'nada se pone solo: primero se pregunta');
    await foto(t, 'admin-movil-a-medias');
    await oferta.getByRole('button', { name: 'Seguir con esa' }).click(); await t.quieto();
    await p.waitForFunction(() => /Gana/.test(document.querySelector('.barra-total').textContent));
    assert.deepEqual(await puestos(), ['4.500.000', '3.300.000'], 'vuelven los precios escritos a mano');
    assert.match(await caja.innerText(), /Solo para esta entrega\. Lo normal es/, 'y el margen de la entrega');
    await espiar(p);
    await entregar.click();
    await ventana(p).waitFor();
    assert.deepEqual(await p.evaluate(() => [window.enviado.entregarConsignacion.margen_tipo, window.enviado.entregarConsignacion.margen_valor]), ['cop', 250000], 'el margen usado queda en el historial');
    const listo = await ventana(p).innerText(), lote = /Entrega (C-\d{4,}) registrada/.exec(listo)[1];
    assert.match(listo, /CLIENTE DELTA recibió 2 equipos en consignación por \$ 7\.800\.000/);
    await foto(t, 'admin-movil-entregado');
    await boton(p, 'Enviar remisión de consignación').click(); await t.quieto();
    assert.deepEqual(await ultimo(p), ['documento', 'consignacion', lote]);
    let c = await mias(t, [uno.id, dos.id]);
    assert.deepEqual(c.map((x) => [x.lote, x.cliente_id, x.estado]), [[lote, DELTA, 'en_consignacion'], [lote, DELTA, 'en_consignacion']]);

    // En la calle: aparece con su número, WhatsApp lleva la lista y el precio se puede corregir. Si la remisión ya se había enviado, hay que enviarla otra vez.
    await t.api('marcarSoporte', { tipo: 'consignacion', id: lote, enviado: true });
    await t.ir('cartera/consignacion?tab=historial'); await t.ir('cartera/consignacion');
    const co1 = c.find((x) => x.equipo_id === uno.id).id, co2 = c.find((x) => x.equipo_id === dos.id).id, tarjeta = p.locator('[data-cliente="' + DELTA + '"]'), fila = (id) => p.locator('.cs-fila[data-id="' + id + '"]');
    assert.ok((await tarjeta.innerText()).includes(lote));
    await tarjeta.locator('[data-accion="whatsapp"]').click();
    const mensaje = (await ultimo(p))[1];
    [imei(1), imei(2), '$ 4.500.000', 'hoy', '¿Cuáles ya vendió'].forEach((x) => assert.ok(mensaje.includes(x), 'el mensaje dice ' + x));
    const envio = p.locator('.cs-ent', { has: fila(co1) }).locator('[data-accion="remision"]');
    assert.equal(await envio.innerText(), 'Remisión enviada ✓');
    await fila(co2).locator('[data-accion="corregir"]').click();
    await ventana(p).locator('input.num').fill('3350000');
    await foto(t, 'admin-movil-corregir');
    await boton(p, 'Guardar').click(); await alDia(t);
    assert.match(await tarjeta.locator('.cs-ent .aviso').innerText(), /queda en \$ 3\.350\.000[\s\S]*ya se había enviado: envíela otra vez/);
    assert.equal(await envio.innerText(), 'Enviar remisión');
    assert.match(await fila(co2).innerText(), /\$ 3\.350\.000/);

    // Vendió: una sola factura con los dos, de contado, con el pago ya lleno
    await fila(co1).locator('input').check(); await fila(co2).locator('input').check();
    assert.match(await p.locator('.cs-barra').innerText(), /2 equipos de CLIENTE DELTA[\s\S]*\$ 7\.850\.000/);
    assert.equal(await t.desborda(), false, 'En la calle no se sale a lo ancho');
    await foto(t, 'admin-movil-marcados');
    await p.click('[data-accion="vendio"]');
    await boton(p, 'Registrar venta').click();
    assert.match(await ventana(p).locator('.aviso.error').innerText(), /Elija el medio de pago/);
    await ventana(p).locator('.pago-fila select').selectOption({ label: 'Efectivo' });
    await foto(t, 'admin-movil-vendio');
    await boton(p, 'Registrar venta').click();
    await ventana(p).getByText('Venta registrada').waitFor();
    const venta = await ventana(p).innerText(), numero = /factura (\d+)/.exec(venta)[1];
    assert.match(venta, /CLIENTE DELTA vendió 2 equipos por \$ 7\.850\.000\. La factura quedó pagada/);
    await foto(t, 'admin-movil-vendido');
    await boton(p, 'Ver la factura').click(); await alDia(t);
    c = await mias(t, [uno.id, dos.id]);
    assert.deepEqual(c.map((x) => [x.estado, x.venta_numero, x.venta_saldo]), [['vendida', numero, 0], ['vendida', numero, 0]]);
    assert.deepEqual(await ultimo(p), ['factura', c[0].venta_id]);
    assert.equal(await fila(co1).count(), 0, 'lo vendido sale de la calle');

    // Historial: se encuentra por IMEI, con su número de entrega y su factura
    await p.getByRole('tab', { name: 'Historial' }).click(); await t.quieto();
    await p.locator('.cs-hist tbody tr').first().waitFor();
    await foto(t, 'admin-movil-historial');
    await p.getByRole('searchbox').fill(imei(1)); await p.waitForTimeout(300);
    const filas = p.locator('.cs-hist tbody tr');
    assert.equal(await filas.count(), 1);
    assert.match(await filas.innerText(), new RegExp('CLIENTE DELTA[\\s\\S]*' + lote + '[\\s\\S]*Vendido[\\s\\S]*' + numero));
    assert.equal(await t.desborda(), false, 'Historial no se sale a lo ancho');
    const [archivo] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar="historial_consignacion"]')]);
    assert.match(archivo.suggestedFilename(), /^JOTA_historial_consignacion_.*\.xlsx$/);
    await filas.click();
    await foto(t, 'admin-movil-detalle');
    await boton(p, 'Ver la factura ' + numero).click();
    assert.deepEqual(await ultimo(p), ['factura', c[0].venta_id]);
  }

  // ================= asistente, computador =================
  async function asistente(t) {
    const p = t.page, pantalla = () => p.locator('#app').innerText();
    await espiar(p);
    const tres = await recibir(t, 3, 'AZUL');
    // desde otra pantalla: el cliente y el equipo llegan elegidos
    await t.ir('cartera/consignacion?tab=entregar&t=' + BETA + '&equipos=' + tres.id);
    const elegido = p.locator('.cs-elegido[data-eq="' + tres.id + '"]');
    await elegido.waitFor();
    assert.equal(await p.getByRole('combobox', { name: 'Cliente' }).inputValue(), 'CLIENTE BETA');
    await p.waitForFunction(() => !/Calculando/.test(document.querySelector('.cs-elegido').innerText));
    await elegido.locator('input[aria-label^="Precio"]').fill('5400000');
    await foto(t, 'asistente-pc-entregar');
    assert.doesNotMatch(await pantalla(), NADA_DE_COSTOS);
    await p.getByRole('button', { name: 'Entregar', exact: true }).click();
    await ventana(p).getByText(/Entrega C-\d+ registrada/).waitFor();
    assert.doesNotMatch(await ventana(p).innerText(), NADA_DE_COSTOS);
    await boton(p, 'Ver en la calle').click(); await t.quieto();
    const id3 = (await mias(t, [tres.id]))[0].id, abiertas = await t.api('historialConsignaciones', { estado: 'en_consignacion' });
    assert.equal(await p.getByRole('button', { name: /Corregir/ }).count(), 0, 'el asistente no corrige');
    assert.doesNotMatch(await pantalla(), NADA_DE_COSTOS);
    await foto(t, 'asistente-pc-calle');

    // un cliente a la vez: al marcar el de otro se suelta el anterior y se avisa
    const deAlfa = abiertas.find((x) => x.cliente_id === ALFA), abonada = abiertas.find((x) => x.cliente_id === BETA && x.abonado === 1000000), marca = (id) => p.locator('.cs-fila[data-id="' + id + '"] input');
    await marca(deAlfa.id).check(); await marca(id3).check();
    assert.equal(await marca(deAlfa.id).isChecked(), false);
    assert.match(await pantalla(), /se desmarcó lo de CLIENTE ALFA/);
    assert.match(await p.locator('.cs-barra').innerText(), /1 equipo de CLIENTE BETA/);

    // a crédito, con un abono inicial
    await p.click('[data-accion="vendio"]');
    await ventana(p).locator('[data-id="credito"]').click();
    const valor = ventana(p).getByRole('textbox', { name: 'Valor' });
    assert.equal(await valor.inputValue(), '', 'a crédito el pago no llega lleno');
    await ventana(p).locator('.pago-fila select').selectOption({ label: 'Efectivo' });
    await valor.fill('400000');
    assert.match(await ventana(p).locator('.cs-cuentas').innerText(), /Total\s+\$ 5\.400\.000[\s\S]*Paga hoy\s+−\$ 400\.000[\s\S]*Queda debiendo\s+\$ 5\.000\.000/);
    assert.doesNotMatch(await ventana(p).innerText(), NADA_DE_COSTOS);
    await foto(t, 'asistente-pc-vendio');
    await boton(p, 'Registrar venta').click();
    await ventana(p).getByText('Venta registrada').waitFor();
    assert.match(await ventana(p).innerText(), /CLIENTE BETA vendió 1 equipo por \$ 5\.400\.000/);
    assert.equal((await enviado(p, 'entregarConsignacion')).margen_tipo, undefined, 'el asistente no maneja márgenes');
    await boton(p, 'Enviar remisión').click(); await alDia(t);
    assert.deepEqual(await ultimo(p), ['documento', 'remision', (await mias(t, [tres.id]))[0].venta_id]);

    // Devolvió uno que ya había abonado: vuelve a la bodega elegida y la plata no se pierde
    await marca(abonada.id).check();
    await p.click('[data-accion="devolvio"]');
    assert.match(await ventana(p).innerText(), /Ya había abonado \$ 1\.000\.000[\s\S]*queda a su favor/);
    await ventana(p).locator('select').selectOption({ label: 'BODEGA CENTRO' });
    await foto(t, 'asistente-pc-devolvio');
    await boton(p, 'Registrar devolución').click();
    await ventana(p).getByText('Devolución registrada').waitFor();
    assert.match(await ventana(p).innerText(), /El equipo volvió a BODEGA CENTRO y quedó disponible[\s\S]*Los \$ 1\.000\.000 que había abonado (quedaron a su favor|se abonaron)/);
    await foto(t, 'asistente-pc-devuelto');
    const eq = (await t.api('listarEquipos')).find((e) => e.id === abonada.equipo_id);
    assert.deepEqual([eq.estado, eq.bodega], ['disponible', 'BODEGA CENTRO']);
    // y queda listo para entregárselo a otro
    await boton(p, 'Entregar a otro cliente').click(); await t.quieto();
    await p.locator('.cs-elegido[data-eq="' + abonada.equipo_id + '"]').waitFor();
    assert.equal(await p.getByRole('combobox', { name: 'Cliente' }).inputValue(), '');

    await p.getByRole('tab', { name: 'Historial' }).click(); await t.quieto();
    await p.locator('[data-chip="devuelta"]').click();
    await p.getByRole('searchbox').fill(eq.imei); await p.waitForTimeout(300);
    assert.match(await p.locator('.cs-hist tbody').innerText(), /CLIENTE BETA[\s\S]*Devuelto/);
    assert.doesNotMatch(await pantalla(), NADA_DE_COSTOS);
    await foto(t, 'asistente-pc-historial');

    // con el teclado: Enter en la fila abre el detalle y queda abierto; Enter en el número de factura abre la factura y no la fila
    await p.locator('.cs-hist tbody tr').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    assert.equal(await p.locator('dialog[open]').count(), 1, 'el detalle queda abierto');
    await p.keyboard.press('Escape');
    await p.locator('[data-chip="vendida"]').click();
    await p.getByRole('searchbox').fill(imei(3)); await p.waitForTimeout(300);
    await p.evaluate(() => { window.pedidos = []; });
    await p.locator('.cs-hist tbody .btn-enlace').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    assert.deepEqual([(await ultimo(p) || [])[0], await p.locator('dialog[open]').count()], ['factura', 0], 'solo se abre la factura');
  }

  await Promise.all([administrador(a), asistente(b)]);

  // ================= la otra mitad: administrador en computador y asistente en celular =================
  async function mirar(t, nombre, movil) {
    const p = t.page;
    for (const tab of ['calle', 'entregar', 'historial']) {
      await t.ir('cartera/consignacion?tab=' + tab); await t.quieto();
      assert.equal(await p.locator('[role=tab][data-tab="' + tab + '"]').getAttribute('aria-selected'), 'true');
      assert.equal(await t.desborda(), false, nombre + ' ' + tab + ' no se sale a lo ancho');
      if (movil) {
        const chicos = await p.evaluate(() => Array.from(document.querySelectorAll('.cs button')).filter((x) => x.offsetHeight && x.offsetHeight < 39.5 && !x.closest('.selector')).map((x) => x.textContent + ' ' + x.offsetHeight));
        assert.deepEqual(chicos, [], nombre + ' ' + tab + ': botones de al menos 40 px');
        assert.doesNotMatch(await p.locator('#app').innerText(), NADA_DE_COSTOS);
      }
      await foto(t, nombre + '-' + tab);
    }
  }
  /** Con saldo a favor y a crédito, lo que la ventana dice que queda debiendo es lo que de verdad queda. */
  async function saldoAFavor(t) {
    const p = t.page, previa = (await t.api('historialConsignaciones', { estado: 'en_consignacion' })).find((x) => x.abonado > 0);
    const favor = (await t.api('devolverConsignacion', { ids: [previa.id] })).a_favor, eq = await recibir(t, 5, 'AZUL', 4000000);
    const c = (await t.api('entregarConsignacion', { cliente_id: previa.cliente_id, equipos: [{ equipo_id: eq.id, precio_pactado: 5000000 }] })).consignaciones[0];
    await t.ir('cartera/consignacion?t=' + previa.cliente_id);
    await p.locator('.cs-fila[data-id="' + c.id + '"] input').check();
    await p.click('[data-accion="vendio"]');
    await ventana(p).locator('[data-id="credito"]').click();
    const debe = miles(5000000 - favor), queda = new RegExp('Queda debiendo\\s+\\$\\s' + debe.replace(/\./g, '\\.'));
    assert.match(await ventana(p).locator('.cs-cuentas').innerText(), queda);
    await boton(p, 'Registrar venta').click();
    await ventana(p).getByText('Venta registrada').waitFor();
    assert.match(await ventana(p).innerText(), queda);
    await boton(p, 'Listo').click(); await alDia(t);
  }
  /** Un cliente con muchos equipos: el mensaje de WhatsApp va resumido, porque un enlace demasiado largo no abre. */
  async function muchos(t) {
    const p = t.page, bodega = (await t.api('listarBodegas')).find((x) => x.nombre === 'BODEGA NORTE').id, unidades = Array.from({ length: 60 }, (_, i) => ({ imei: imei(100 + i) }));
    await t.api('recibirLote', { producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'AZUL', procedencia: 'nuevo', bodega_id: bodega, costo_cop: 4000000, unidades });
    const suyos = (await t.api('listarEquipos')).filter((e) => unidades.some((u) => u.imei === String(e.imei)));
    await t.api('entregarConsignacion', { cliente_id: ALFA, equipos: suyos.map((e) => ({ equipo_id: e.id, precio_pactado: 4500000 })) });
    await espiar(p);
    await t.ir('cartera/consignacion?tab=historial'); await t.ir('cartera/consignacion?t=' + ALFA);
    await p.locator('[data-cliente="' + ALFA + '"] [data-accion="whatsapp"]').click();
    const [, mensaje, largo] = await ultimo(p);
    assert.match(mensaje, /• \d\d IPHONE 17 PRO MAX 256GB AZUL \(terminan en \d{4}, /);
    unidades.forEach((u) => assert.ok(mensaje.includes(u.imei.slice(-4)), 'el mensaje nombra el terminado en ' + u.imei.slice(-4)));
    assert.ok(largo < 5200, 'el enlace mide ' + largo);
  }
  await Promise.all([abrir({ rol: 'admin', movil: false }).then(async (t) => { await mirar(t, 'admin-pc', false); await saldoAFavor(t); await muchos(t); }), abrir({ rol: 'asistente', movil: true }).then((t) => mirar(t, 'asistente-movil', true))]);
};
