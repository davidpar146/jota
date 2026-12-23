'use strict';
/**
 * Ficha del equipo, servicio técnico y productos, de punta a punta.
 * Solo usa los equipos de demo/40_equipos.js (18, 23, 32, 36, 37 y 38): lo que agreguen otros módulos no cambia el resultado.
 */

// Nombres 'modelo|capacidad|color' que son el mismo producto. El primero tiene más equipos; el * marca el que debe quedar.
const PARECIDOS = [
  ['IPHONE 17 PRO MAX|512GB|SIVER', '*IPHONE 17 PRO MAX|512GB|SILVER'], ['IPHONE 17 PRO|1TB|NARNAJA', '*IPHONE 17 PRO|1TB|NARANJA'], ['MACBOK PRO M4 14|512GB|SPACE BLACK', '*MACBOOK PRO M4 14|512GB|SPACE BLACK'],
  ['IPHONE 16|128 GB|NEGRO', '*IPHONE 16|128GB|NEGRO'], ['iphone  16 plus|128gb|blanco ', '*IPHONE 16 PLUS|128GB|BLANCO'], ['IPHONE13|128GB|MEDIANOCHE', '*IPHONE 13|128GB|MEDIANOCHE'],
  ['IPHONE 14|128GB|NEGRA', '*IPHONE 14|128GB|NEGRO'], ['IPHONE 14 PRO|128GB|PLATA', '*IPHONE 14 PRO|128GB|SILVER'],
  ['*IPHONE 15 PRO|256GB|TITANIO NATURAL', 'IPHONE 15 PRO|256GB|NATURAL TITANIO'], ['*IPAD PRO M4 11|256GB|SPACE BLACK', 'IPAD PRO 11 M4|256GB|SPACE BLACK'], ['*APPLE WATCH SERIES 10|42MM|NEGRO', 'WATCH SERIES 10|42MM|NEGRO']
];
// Estos se parecen, pero son productos distintos.
const DISTINTOS = [
  'IPHONE 13|128GB|AZUL', 'IPHONE 14|128GB|AZUL', 'IPHONE 13 PRO|128GB|AZUL', 'IPHONE 13 PRO MAX|128GB|AZUL', 'IPHONE 13|256GB|AZUL', 'IPHONE 12|64GB|MORADO', 'IPHONE 12|64GB|DORADO', 'IPHONE 12|64GB|ROSADO', 'IPHONE 12|64GB|ROJO',
  'IPHONE 16E|128GB|BLANCO', 'IPHONE 16|128GB|BLANCO', 'IPHONE 16 USADO|128GB|BLANCO', 'MACBOOK AIR M4 15|256GB|CIELO', 'MACBOOK AIR M3 15|256GB|CIELO', 'MACBOOK AIR M4 13|256GB|CIELO', 'AIRPODS PRO 2||', 'AIRPODS PRO 3||', 'AIRPODS 4||',
  'IPAD A16|128GB|AZUL', 'IPAD MINI A17|128GB|AZUL', 'IPAD AIR 11 M3|128GB|AZUL', 'IPAD AIR 13 M3|128GB|AZUL', 'APPLE WATCH SE 40MM||NEGRO', 'APPLE WATCH SE 44MM||NEGRO', 'CARGADOR 20W||', 'CARGADOR 35W||', 'CABLE USB C|1M|', 'CABLE USB C|2M|'
];

module.exports = async ({ abrir, assert, foto }) => {
  const id = (n) => 'EQ-' + String(n).padStart(6, '0');
  const ver = (t, n) => t.api('getEquipo', { id: id(n) });
  const fila = (t, imei) => t.page.locator('.eqp table tbody tr', { hasText: imei });
  const ventana = (t) => t.page.locator('dialog[open]').last();
  const espera = (t, texto) => t.page.getByText(texto).first().waitFor({ timeout: 8000 });
  const plano = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
  /** Botones y campos de la pantalla y de la ventana abierta más bajos que un dedo (40 px). */
  const chicos = (t) => t.page.evaluate(() => Array.from(document.querySelectorAll(['.eqp', 'dialog[open]'].map((x) => `${x} button, ${x} select, ${x} input:not([type=checkbox]):not([type=radio])`).join())).filter((b) => b.offsetParent && b.getBoundingClientRect().height < 39.5).map((b) => b.textContent || b.getAttribute('aria-label') || b.tagName));
  /** Encabezados del Excel de la pantalla, sin descargarlo. */
  const excel = async (t) => {
    await t.page.evaluate(() => { XLSX_JOTA.descargar = (nombre, hojas) => { window.excel = hojas.map((x) => x.encabezados.join()).join(' '); }; });
    await t.page.locator('.eqp [data-exportar]').first().click();
    return t.page.evaluate(() => window.excel);
  };
  /** Internet lento: la tasa del día no llega hasta llamar la función que devuelve. */
  const tasaLenta = async (p) => {
    await p.evaluate(() => { const real = UI.tasa; UI.tasa = () => { const r = real(); UI.tasa = real; return new Promise((ok) => { window.llegaTasa = () => r.then(ok); }).then(() => r); }; });
    return () => p.evaluate(() => window.llegaTasa().then(() => new Promise((ok) => setTimeout(ok, 50))));
  };
  /** Abre la ficha como cualquiera: buscando el IMEI en el inventario. */
  const abrirFicha = async (t, imei) => {
    await t.ir('inventario/general');
    await t.page.getByLabel('Buscar un equipo por IMEI o serie').fill(imei);
    await t.page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await t.page.waitForSelector('.eqp-ficha .eqp-cols');
  };

  // ---------- Administrador en el celular: servicio técnico ----------
  async function servicio() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    const a = await ver(t, 23), b = await ver(t, 36), c = await ver(t, 37), A = a.equipo.imei, B = b.equipo.imei, C = c.equipo.imei;
    const en = async (n) => { const e = (await ver(t, n)).equipo; return e.estado + ' ' + e.bodega; };
    await t.ir('inventario/servicio');
    assert.match(await plano(fila(t, A)), /Cambio de batería Lo tiene SERVICIO TÉCNICO DEMO 8 días o más .*Falta el valor/, 'venía de la carga inicial: lleva por lo menos desde que se anotó');
    assert.match(await plano(fila(t, B)), /Desde la carga inicial/);
    assert.equal(await t.desborda(), false);
    assert.deepEqual(await chicos(t), []);
    assert.match(await excel(t), /Días,Valor .*Valor,Pago,Cuenta,Pendiente/);
    await p.locator('[data-filtro=carga]').click();
    assert.equal([await fila(t, A).count(), await fila(t, B).count()].join(), '0,1', 'el filtro de la carga inicial');
    await p.locator('[data-filtro=todos]').click();

    // Dos toques seguidos: el segundo cae sobre "Poner disponible", que apareció debajo. No debe contar. Hay celulares que no dicen que es el segundo (detail)
    const listo = p.locator('.eqp-serv [data-accion=listo]').first();
    await listo.scrollIntoViewIfNeeded();
    const caja = await listo.boundingBox(), punto = [caja.x + caja.width / 2, caja.y + caja.height / 2];
    const dedo = () => p.touchscreen.tap(...punto), sinCuenta = () => p.evaluate(([x, y]) => {
      const o = { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 }, e = document.elementFromPoint(x, y);
      e.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerType: 'touch' })); e.dispatchEvent(new MouseEvent('click', o));
    }, punto);
    for (const dos of [() => dedo().then(dedo), () => sinCuenta().then(sinCuenta), () => listo.dblclick()]) {
      await dos(); await p.waitForTimeout(500);
      assert.equal(await p.locator('dialog[open]').count(), 1, 'la ventana sigue abierta, esperando la respuesta');
      assert.deepEqual([(await ver(t, 23)).equipo.estado, (await ver(t, 36)).equipo.estado], ['reparacion', 'reparacion']);
      await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    }

    // Varios de una vez: marcar los que se ven con el buscador, más uno de la lista
    await p.getByLabel('Buscar', { exact: true }).fill(B);
    await p.getByLabel('Marcar el que se ve').check();
    await p.getByLabel('Buscar', { exact: true }).fill('');
    await fila(t, A).locator('input[type=checkbox]').check();
    assert.match(await plano(p.locator('.eqp-barra')), /2 marcados/);
    await foto(t, 'marcados');
    await p.getByLabel('En qué bodega quedan').selectOption({ label: 'Pasan a BODEGA CENTRO' });
    await p.getByRole('button', { name: 'Ya están listos' }).click();
    assert.match(await plano(ventana(t)), /Los 2 equipos marcados quedan disponibles para vender\. Pasan a BODEGA CENTRO/);
    await ventana(t).getByRole('button', { name: 'Sí, ya están listos' }).click();
    await espera(t, 'Listo: 2 equipos quedaron disponibles.');
    assert.equal([await en(23), await en(36)].join(), 'disponible BODEGA CENTRO,disponible BODEGA CENTRO');
    // Fue un error: se devuelven y siguen como estaban
    await p.getByRole('button', { name: 'Devolverlos a servicio técnico' }).click();
    await espera(t, 'Listo: volvieron a servicio técnico, como estaban.');
    await fila(t, A).waitFor();
    assert.match(await plano(fila(t, A)), /Cambio de batería .* 8 días/);
    assert.match(await plano(fila(t, B)), /Desde la carga inicial/);
    assert.equal([await en(23), await en(36)].join(), ['reparacion ' + a.equipo.bodega, 'reparacion ' + b.equipo.bodega].join(), 'cada uno en la bodega donde estaba');

    // Uno que ya está listo, con lo que costó. Hay que decir cómo se pagó
    await p.getByRole('button', { name: 'Ya está listo ' + A }).click();
    await ventana(t).getByLabel('Cuánto costó el arreglo').fill('180000');
    await ventana(t).getByRole('button', { name: 'Poner disponible' }).click();
    await espera(t, 'Elija si el arreglo ya se pagó o queda por pagar.');
    await ventana(t).getByRole('button', { name: 'Ya se pagó' }).click();
    await ventana(t).getByLabel('De qué cuenta salió').selectOption({ label: 'Efectivo' });
    await foto(t, 'listo');
    assert.deepEqual(await chicos(t), []);
    await ventana(t).getByRole('button', { name: 'Poner disponible' }).click();
    await espera(t, 'Listo: el equipo quedó disponible en ' + a.equipo.bodega + '.');
    let d = await ver(t, 23);
    assert.deepEqual([d.equipo.estado, d.reparaciones.length, d.reparaciones[0].pago, d.reparaciones[0].cuenta, d.costos.reparaciones_cop, d.costos.costo_total - a.costos.costo_total], ['disponible', 1, 'pagado', 'Efectivo', 180000, 180000]);
    await p.getByRole('button', { name: 'Ver el equipo' }).click();
    await p.waitForSelector('.eqp-ficha .eqp-cols');
    assert.match(await plano(ventana(t)), new RegExp(A + '.* Disponible ' + a.equipo.bodega + ' .*Cambio de batería \\$ 180\\.000 Pagado .*pagado con Efectivo'));
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();

    // Corregir y anular desde el historial
    await p.getByRole('tab', { name: 'Historial' }).click();
    await p.getByLabel('Buscar equipo, IMEI o arreglo').fill(A);
    assert.match(await plano(fila(t, A)), /Cambio de batería SERVICIO TÉCNICO DEMO \$ 180\.000 Pagado/);
    await fila(t, A).getByRole('button', { name: 'Corregir' }).click();
    await ventana(t).getByRole('button', { name: 'Por pagar' }).click();
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: el arreglo quedó guardado.');
    d = await ver(t, 23);
    assert.deepEqual([d.reparaciones[0].pago, d.reparaciones[0].pendiente_cop, d.costos.reparaciones_cop], ['por_pagar', 180000, 180000], 'pasa a deuda y suma una sola vez');
    await fila(t, A).getByRole('button', { name: 'Anular' }).click();
    await ventana(t).getByLabel('Motivo').fill('Era de otro equipo');
    await ventana(t).getByRole('button', { name: 'Anular el arreglo' }).click();
    await espera(t, 'Listo: el arreglo quedó anulado.');
    assert.equal((await ver(t, 23)).costos.costo_total, a.costos.costo_total);

    // Enviar uno, darlo de baja y volver a ponerlo disponible
    await p.getByRole('tab', { name: /En servicio/ }).click();
    await p.locator('[data-accion=enviar]').click();
    await ventana(t).locator('.selector input').fill(C);
    await ventana(t).locator('.selec-eq', { hasText: C }).click();
    await ventana(t).getByRole('button', { name: 'Cambio de carcasa' }).click();
    assert.deepEqual(await chicos(t), []);
    await ventana(t).getByRole('button', { name: 'Enviar a servicio' }).click();
    await espera(t, 'Listo: el equipo quedó en servicio técnico.');
    await fila(t, C).waitFor();
    assert.match(await plano(fila(t, C)), /Cambio de carcasa Desde hoy/);
    await fila(t, C).locator('input[type=checkbox]').check();
    await p.locator('.eqp-barra [data-accion=baja]').click();
    await ventana(t).getByRole('button', { name: 'Dar de baja' }).click();
    await espera(t, 'Escriba por qué se da de baja.');
    await ventana(t).getByRole('button', { name: 'Pérdida' }).click();
    const cuando = ventana(t).getByLabel('Cuándo pasó'), ayer = await p.evaluate(() => { const d = new Date(U.hoyISO() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); });
    await cuando.fill('2020-01-01');
    await ventana(t).getByRole('button', { name: 'Dar de baja' }).click();
    await espera(t, 'después de la fecha que escribió');
    await cuando.fill(ayer);
    await foto(t, 'baja');
    assert.deepEqual(await chicos(t), []);
    await ventana(t).getByRole('button', { name: 'Dar de baja' }).click();
    await espera(t, 'Listo: el equipo quedó dado de baja.');
    await p.getByRole('tab', { name: 'Bajas' }).click();
    const enPesos = async (n) => p.evaluate((x) => U.cop(x).replace(/\s/g, ' '), (await ver(t, n)).costos.costo_total), costoC = await enPesos(37), dia = await p.evaluate((f) => U.fecha(f), ayer);
    await fila(t, C).waitFor();
    assert.match(await plano(p.locator('.eqp-bajas')), new RegExp('Robo en el transporte .*' + (await enPesos(38)).replace(/[$.]/g, '\\$&')), 'se ve por qué y cuánto se perdió');
    await foto(t, 'bajas');
    await p.getByLabel('Buscar equipo, IMEI o motivo').fill('perdida');
    await p.locator('.eqp-bajas tbody tr').nth(1).waitFor({ state: 'detached' });
    assert.equal((await plano(fila(t, C))).replace(/.* (?=Pérdida)/, ''), 'Pérdida ' + costoC);
    assert.ok((await plano(fila(t, C))).includes(dia), 'el día en que pasó');
    assert.ok((await plano(p.locator('.eqp-bajas tfoot'))).endsWith(costoC));
    assert.match(await excel(t), /Fecha,Producto,Color,IMEI \/ serie,Por qué,Lo que se perdió/);
    await fila(t, C).click();
    await p.waitForSelector('.eqp-ficha .eqp-cols');
    assert.match(await plano(ventana(t)), /Dado de baja el .*: Pérdida\./);
    await ventana(t).locator('[data-accion=reingreso]').click();
    await ventana(t).getByLabel('En qué bodega queda').selectOption({ label: 'BODEGA NORTE' });
    await ventana(t).getByRole('button', { name: 'Poner disponible' }).click();
    await espera(t, 'Listo: el equipo volvió al inventario.');
    assert.equal(await en(37), 'disponible BODEGA NORTE');
    // Registrado por error: con un arreglo encima no se puede; otro, sin nada, sale sin contar como pérdida
    const errado = async () => {
      await ventana(t).locator('[data-accion=baja]').click();
      await ventana(t).getByRole('button', { name: 'Se registró por error' }).click();
    };
    await errado();
    await ventana(t).getByRole('button', { name: 'No llegó' }).click();
    await ventana(t).getByRole('button', { name: 'Eliminar', exact: true }).click();
    await espera(t, 'tiene arreglos registrados. Anúlelos primero en su ficha');
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    const libre = (await t.api('listarEquipos', { estado: 'disponible' })).find((e) => e.bodega === 'BODEGA CENTRO' && !e.reparaciones_cop);
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();
    await abrirFicha(t, libre.imei);
    await errado();
    await ventana(t).getByRole('button', { name: 'Eliminar', exact: true }).click();
    await espera(t, 'Escriba qué pasó.');
    await ventana(t).getByRole('button', { name: 'Registrado dos veces' }).click();
    assert.deepEqual(await chicos(t), []);
    await foto(t, 'registrado-por-error');
    await ventana(t).getByRole('button', { name: 'Eliminar', exact: true }).click();
    await espera(t, 'Listo: el equipo se eliminó del inventario.');
    await espera(t, 'Se eliminó del inventario porque se había registrado por error'); // la ficha se vuelve a leer después del aviso
    assert.equal(await ventana(t).locator('[data-accion=baja], [data-accion=vender]').count(), 0, 'ya no se puede vender ni volver a sacar');
    assert.deepEqual(await chicos(t), []);
    await foto(t, 'ficha-celular');
    assert.equal(await t.desborda(), false);
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();

    await t.ir('inventario/servicio');
    // La garantía de uno que ya no está en el inventario se busca por su IMEI. Dos toques seguidos guardan una sola vez
    const D = (await ver(t, 38)).equipo.imei, cuantos = async () => (await t.api('listarReparaciones')).reparaciones.length, n = await cuantos();
    await p.locator('[data-accion=registrar]').click();
    const garantia = ventana(t).getByLabel('¿Es la garantía de uno ya vendido?');
    await garantia.fill('999999999999999');
    await ventana(t).getByRole('button', { name: 'Buscar', exact: true }).click();
    await espera(t, 'No hay un equipo con el IMEI o serial 999999999999999.');
    await garantia.fill(D);
    await ventana(t).getByRole('button', { name: 'Buscar', exact: true }).dblclick();
    await ventana(t).getByRole('button', { name: 'Revisión' }).click();
    await t.quieto();
    assert.equal(await p.locator('dialog[open]').count(), 1, 'una sola ventana');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).dblclick();
    await espera(t, 'Listo: el arreglo quedó guardado. Falta ponerle el valor.');
    assert.equal(await cuantos(), n + 1);

    // Se dejó de usar la cuenta con la que se pagó un arreglo: se puede corregir lo demás sin elegir otra
    await p.evaluate(() => {
      const s = JSON.parse(sessionStorage.getItem('jota_demo_estado')), h = s.hojas.cuentas, activa = h[0].indexOf('activa'), nombre = h[0].indexOf('nombre');
      h.forEach((f) => { if (f[nombre] === 'Bancolombia') f[activa] = false; });
      sessionStorage.setItem('jota_demo_estado', JSON.stringify(s));
    });
    await p.reload(); await p.waitForSelector('.eqp [data-tab=historial]'); await t.quieto();
    await p.getByRole('tab', { name: 'Historial' }).click();
    await p.getByLabel('Buscar equipo, IMEI o arreglo').fill(C);
    await fila(t, C).filter({ hasText: '650.000' }).getByRole('button', { name: 'Corregir' }).click();
    const cuenta = ventana(t).getByLabel('De qué cuenta salió');
    await cuenta.locator('option', { hasText: 'Efectivo' }).waitFor({ state: 'attached' });
    assert.equal(await cuenta.locator('option:checked').innerText(), 'Bancolombia (la que ya tenía)');
    await ventana(t).getByRole('textbox', { name: 'Qué se le hizo' }).fill('Cambio de pantalla original');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: el arreglo quedó guardado.');
    const pagado = (await ver(t, 37)).reparaciones.find((r) => r.valor_cop === 650000);
    assert.equal([pagado.descripcion, pagado.cuenta].join(), 'Cambio de pantalla original,Bancolombia');
  }

  // ---------- Administrador en el computador: ficha, costos y productos ----------
  async function productos() {
    const t = await abrir({ rol: 'admin', movil: false }), p = t.page;
    const e18 = (await ver(t, 18)).equipo, e32 = (await ver(t, 32)).equipo;
    await abrirFicha(t, e18.imei);
    // 930 USDT × 3.560 = 3.310.800, más 480.000 del arreglo por pagar
    assert.match(await plano(ventana(t)), /Compra 930 USDT a \$ 3\.560 \$ 3\.310\.800 Flete \$ 0 Arreglos \$ 480\.000 Costo total \$ 3\.790\.800/);
    assert.match(await plano(p.locator('[data-arreglo="Cambio de teclado"]')), /\$ 480\.000 Por pagar/);
    await foto(t, 'ficha-computador');
    await p.locator('.eqp-ficha [data-accion=editar]').click();
    await ventana(t).getByRole('button', { name: 'Guardar cambios' }).click();
    await espera(t, 'No ha cambiado ningún dato.');
    await ventana(t).getByLabel('Nota').fill('Caja con un golpe');
    await ventana(t).getByRole('button', { name: 'Guardar cambios' }).click();
    await espera(t, 'Listo: los datos quedaron corregidos.');
    assert.match(await plano(ventana(t)), /Nota Caja con un golpe/);
    await p.locator('.eqp-ficha [data-accion=vender]').click();
    await t.quieto();
    assert.equal(await p.evaluate(() => location.hash), '#ventas/nueva?equipos=EQ-000018');
    // Abierta desde una venta a medio hacer no ofrece empezar otra: se perdería lo escrito
    await p.evaluate((id) => { Equipos.ficha({ admin: true, sec: 'ventas', op: 'nueva', ir() {}, avisar() {}, recargar() {} }, { id }); }, e18.id);
    await p.waitForSelector('.eqp-ficha .eqp-cols');
    assert.equal([await ventana(t).locator('[data-accion=vender]').count(), await ventana(t).locator('[data-accion=trasladar]').count()].join(), '0,1');
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();

    // Qué nombres se propone unir y cuáles no: unir no se puede deshacer, dos productos distintos nunca deben salir juntos.
    // Queda el mejor escrito aunque el otro tenga más equipos; si están igual de bien, el que tiene más.
    const producto = (texto, i) => { const [modelo, capacidad, color] = texto.replace('*', '').split('|'); return { id: 'P' + i, modelo, capacidad, color, producto: texto, activo: true, unido_a: '', equipos: 9 - (i % 2), precio_lista: null }; };
    const hallados = await p.evaluate((l) => Equipos.repetidos(l).map((x) => x.map((y) => y.producto)), PARECIDOS.flat().concat(DISTINTOS).map(producto));
    assert.deepEqual(hallados, PARECIDOS.map((par) => par.slice().sort((x, y) => (y[0] === '*') - (x[0] === '*'))));

    // Repetidos: MEDINOCHE es MEDIANOCHE mal escrito
    await t.ir('inventario/productos');
    await p.getByRole('tab', { name: /Repetidos/ }).click();
    const grupo = p.locator('[data-repetido="MACBOOK AIR M4 13 256GB MEDIANOCHE"]');
    assert.match(await plano(grupo), /MEDIANOCHE .* Este queda .*MEDINOCHE 1 equipo, 1 en inventario Se une/);
    await foto(t, 'repetidos');
    await grupo.getByRole('button', { name: 'Unir en uno' }).click();
    await ventana(t).getByText('Pasa 1 equipo (1 en inventario)').waitFor();
    await ventana(t).getByRole('button', { name: 'Sí, continuar' }).click();
    await espera(t, 'Listo: todo quedó en MACBOOK AIR M4 13 256GB MEDIANOCHE.');
    assert.equal((await ver(t, 36)).equipo.producto, 'MACBOOK AIR M4 13 256GB MEDIANOCHE');

    // Costo que falta, en USDT. Lo escrito no se pierde al abrir la ficha y corregir algo
    await p.getByRole('tab', { name: /Equipos sin costo/ }).click();
    await p.getByLabel('Buscar por modelo, color, IMEI o cliente').fill(e32.imei); await p.waitForTimeout(250); // el buscador vuelve a poner la lista: escribir antes perdería el foco
    const g = p.locator(`[data-grupo="${e32.producto}"]`), costo = g.getByLabel('Costo de ' + e32.producto);
    // Con internet lento la tasa del día llega tarde: no se mezcla con lo que se está escribiendo, ni en la tasa ni en el costo
    const llega = await tasaLenta(p), tasa = g.getByLabel('Tasa a la que se compró');
    await g.getByRole('button', { name: 'USDT' }).click();
    await costo.fill('800'); await tasa.click(); await llega(); await p.keyboard.insertText('3500');
    assert.equal(await tasa.inputValue(), '3500');
    await tasa.fill('');
    await g.getByRole('button', { name: 'Pesos' }).click();
    const llega2 = await tasaLenta(p);
    await g.getByRole('button', { name: 'USDT' }).click(); // deja el cursor en el costo
    await p.keyboard.type('9'); await llega2(); await p.keyboard.type('00');
    assert.equal(await costo.inputValue(), '900');
    assert.notEqual(await tasa.inputValue(), '', 'y la del día quedó propuesta');
    await tasa.fill('3600');
    assert.match(await plano(g), /= \$ 3\.240\.000/);
    await g.getByText('Ver el equipo').click();
    await g.getByRole('button', { name: e32.imei }).click();
    await p.waitForSelector('.eqp-ficha .eqp-cols');
    await p.locator('.eqp-ficha [data-accion=editar]').click();
    await ventana(t).getByLabel('Batería').fill('91');
    await ventana(t).getByRole('button', { name: 'Guardar cambios' }).click();
    await espera(t, 'Listo: los datos quedaron corregidos.');
    // el costo desde la ficha: lo mismo con la tasa que llega tarde, y se puede borrar para escribir otra
    await p.locator('.eqp-ficha [data-accion=costo]').click();
    const otra = await tasaLenta(p), suya = ventana(t).getByLabel('Tasa a la que lo compró');
    await ventana(t).getByRole('button', { name: 'USDT' }).click();
    await suya.click(); await otra(); await p.keyboard.insertText('3600');
    assert.equal(await suya.inputValue(), '3600');
    await suya.fill(''); await p.waitForTimeout(100);
    assert.equal(await suya.inputValue(), '', 'la tasa que se borra no vuelve sola');
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();
    await t.quieto();
    assert.equal(await costo.inputValue(), '900', 'sigue lo que se había escrito');
    await foto(t, 'sin-costo');
    await p.getByRole('button', { name: 'Guardar costos' }).click();
    await espera(t, 'Listo: un equipo quedó con su costo.');
    const k = await ver(t, 32);
    assert.deepEqual([k.costos.costo_usdt, k.costos.costo_cop, k.costos.costo_total, k.equipo.bateria_pct], [900, 3240000, 3240000, 91]);

    // Producto: crear, no repetir, corregir y desactivar
    await p.getByRole('tab', { name: 'Productos', exact: true }).click();
    const crear = async (color) => {
      await p.getByRole('button', { name: 'Producto nuevo' }).click();
      await ventana(t).locator('select').selectOption({ label: 'iPhone' });
      await ventana(t).getByLabel('Modelo').fill('iphone 99 prueba'); await ventana(t).getByLabel('Capacidad').fill('128gb'); await ventana(t).getByLabel('Color').fill(color);
      await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    };
    await crear('rojo');
    await espera(t, 'Listo: se creó IPHONE 99 PRUEBA 128GB ROJO.');
    await crear('Rojo');
    await espera(t, 'Ya existe IPHONE 99 PRUEBA 128GB ROJO. Use ese producto.');
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    await p.getByLabel('Buscar por modelo, capacidad o color').fill('99 prueba');
    await p.getByRole('button', { name: 'Corregir IPHONE 99 PRUEBA 128GB ROJO' }).click();
    await ventana(t).getByLabel('Color').fill('azul');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: quedó como IPHONE 99 PRUEBA 128GB AZUL.');
    await t.quieto();
    await foto(t, 'productos');
    await fila(t, 'IPHONE 99 PRUEBA').click();
    await ventana(t).getByRole('button', { name: 'Desactivar' }).click();
    await espera(t, 'ya no sale al recibir ni al vender.');
    await t.quieto();
    assert.equal(await fila(t, 'IPHONE 99 PRUEBA').count(), 0);
    await p.locator('[data-filtro=__no]').click();
    assert.equal(await fila(t, 'IPHONE 99 PRUEBA').count(), 1, 'está en los desactivados');

    // En lo de la carga inicial el color es de cada equipo y no del producto: se ve, y corregirlo no toca la nota
    const sinColor = await t.api('guardarProducto', { categoria: 'iPhone', modelo: 'IPHONE 98 PRUEBA', capacidad: '128GB', color: '' });
    await t.api('editarEquipo', { id: e32.id, producto_id: sinColor.id });
    await t.api('editarEquipo', { id: e32.id, color: 'negra', nota: 'sin caja' });
    await abrirFicha(t, e32.imei);
    assert.match(await plano(ventana(t)), /Color Negro .*Nota sin caja/);
    await p.locator('.eqp-ficha [data-accion=editar]').click();
    await ventana(t).getByLabel('Color').fill('azul');
    await ventana(t).getByRole('button', { name: 'Guardar cambios' }).click();
    await espera(t, 'Listo: los datos quedaron corregidos.');
    assert.match(await plano(ventana(t)), /Color Azul .*Nota sin caja/);
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();
    await t.ir('inventario/servicio');
    await p.locator('[data-accion=enviar]').click();
    await ventana(t).locator('.selector input').fill(e32.imei);
    await ventana(t).locator('.selec-eq', { hasText: 'IPHONE 98 PRUEBA 128GB · Azul' }).waitFor();
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    // Ponerle color al producto cambia el de todos: avisa antes
    await t.ir('inventario/productos');
    await p.getByRole('button', { name: 'Corregir IPHONE 98 PRUEBA 128GB' }).click();
    await ventana(t).getByLabel('Color').fill('rojo');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await ventana(t).getByText('hay de otros: AZUL (1).').waitFor();
    await foto(t, 'color');
    await ventana(t).getByRole('button', { name: 'Sí, continuar' }).click();
    await espera(t, 'Listo: quedó como IPHONE 98 PRUEBA 128GB ROJO.');
    // Y la lista muestra cómo quedó, aunque con lo que se había buscado ya no saldría
    await t.quieto();
    await p.getByLabel('Buscar por modelo, capacidad o color').fill('98 PRUEBA 128GB');
    await p.getByText('1 producto', { exact: true }).waitFor(); // la búsqueda se aplica un instante después de escribir
    await p.getByRole('button', { name: 'Corregir IPHONE 98 PRUEBA 128GB ROJO' }).click();
    await ventana(t).getByLabel('Capacidad').fill('256GB');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: quedó como IPHONE 98 PRUEBA 256GB ROJO.');
    await fila(t, 'IPHONE 98 PRUEBA 256GB ROJO').waitFor();
    // El precio de lista se cambia ahí mismo, con la misma protección de la lista de precios
    await t.quieto();
    const precio = async (escrito) => {
      await fila(t, 'IPHONE 98 PRUEBA 256GB ROJO').click();
      await ventana(t).locator('[data-accion=lista]').click();
      await ventana(t).getByLabel('Precio de lista').fill(escrito);
      await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    }, fijo = async () => (await t.api('listarProductos')).find((x) => x.producto === 'IPHONE 98 PRUEBA 256GB ROJO').precio_lista;
    await precio('1000');
    await ventana(t).getByText('por debajo').waitFor();
    await foto(t, 'precio-bajo');
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await fijo(), null, 'sin confirmar no se guarda');
    await ventana(t).getByLabel('Precio de lista').fill('9.000.000');
    await foto(t, 'precio');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: el precio de lista de IPHONE 98 PRUEBA 256GB ROJO es $');
    assert.equal(await fijo(), 9000000);
    await t.quieto();
    assert.match(await plano(fila(t, 'IPHONE 98 PRUEBA 256GB ROJO')), /\$ 9\.000\.000/, 'y se ve en la lista');
    await precio('9.000.000');
    await espera(t, 'Es el precio que ya tenía.');
    await ventana(t).getByLabel('Precio de lista').fill('');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'se vuelve a calcular solo.');
    assert.equal(await fijo(), null);
  }

  // ---------- Asistente, en el celular y en el computador: trabaja sin ver plata ----------
  async function asistente() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    const a = await ver(t, 18), c = await ver(t, 37), C = c.equipo.imei;
    assert.doesNotMatch(JSON.stringify([a, c]), /costo|valor|usdt|margen|minimo|cuenta|pago|pendiente/i, 'el servidor no manda valores');
    await t.ir('inventario/servicio');
    const sinPlata = async (donde) => assert.doesNotMatch(await plano(donde), /\$|Valor|Costo|Por pagar|Pagado|Sacar del inventario|Dar de baja|Bajas/);
    await sinPlata(p.locator('main'));
    assert.doesNotMatch(await excel(t), /Valor|Pago|Cuenta|Costo/);
    assert.deepEqual(await chicos(t), []);

    // Registra un arreglo sin valor y el equipo queda en servicio
    await p.locator('[data-accion=registrar]').click();
    await ventana(t).locator('.selector input').fill(C);
    await ventana(t).locator('.selec-eq', { hasText: C }).click();
    await sinPlata(ventana(t));
    await ventana(t).getByRole('button', { name: 'Revisión' }).click();
    await ventana(t).getByRole('button', { name: 'Queda en servicio' }).click();
    await foto(t, 'asistente-arreglo');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: el arreglo quedó guardado.');
    await fila(t, C).waitFor();
    assert.match(await plano(fila(t, C)), /Revisión Desde hoy/);
    // Se equivocó al escribirlo: lo corrige mientras no tenga valor
    await p.getByRole('tab', { name: 'Historial' }).click();
    await p.getByLabel('Buscar equipo, IMEI o arreglo').fill('revision');
    await sinPlata(p.locator('main'));
    await fila(t, C).getByRole('button', { name: 'Corregir' }).click();
    await ventana(t).getByRole('textbox', { name: 'Qué se le hizo' }).fill('Cambio de parlante');
    await ventana(t).getByRole('button', { name: 'Ya está listo' }).click();
    assert.equal(await ventana(t).getByLabel('En qué bodega queda').locator('option:checked').innerText(), c.equipo.bodega, 'viene elegida la bodega donde está');
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await espera(t, 'Listo: el equipo quedó disponible');
    const d = await ver(t, 37);
    assert.equal([d.equipo.estado, d.reparaciones[0].descripcion].join(), 'disponible,Cambio de parlante');
    assert.equal(await t.desborda(), false);

    // La ficha: datos y arreglos, sin costos ni botones que no puede usar
    await abrirFicha(t, a.equipo.imei);
    await sinPlata(ventana(t));
    assert.equal(await p.locator('[data-arreglo="Cambio de teclado"] button').count(), 0, 'ya tiene valor: no lo corrige él');
    await foto(t, 'asistente-ficha');
    await p.locator('.eqp-ficha [data-accion=editar]').click();
    assert.doesNotMatch(await plano(ventana(t)), /Producto|Proveedor|Fecha de ingreso|número principal/);
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    await ventana(t).getByRole('button', { name: 'Cerrar' }).click();
    await t.ir('inventario/productos');
    assert.equal(await p.locator('.eqp').count(), 0, 'productos es solo del administrador');

    // Computador: tabla completa, también sin valores
    await p.setViewportSize({ width: 1280, height: 900 });
    await t.ir('inventario/servicio');
    assert.match(await plano(p.locator('.eqp-serv thead')), /Equipo Qué se le hace Hace cuánto Está en$/);
    await sinPlata(p.locator('main'));
    assert.equal(await t.desborda(), false);
    await foto(t, 'asistente-computador');
  }

  await Promise.all([servicio(), productos(), asistente()]);
};
