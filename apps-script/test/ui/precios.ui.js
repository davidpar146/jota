'use strict';
/**
 * Precio sugerido, lista de precios y márgenes. Cada parte crea sus propios equipos (IPHONE 99 PRUEBA, costo 4.000.000)
 * y pone los márgenes que necesita, así no depende de lo que traiga la demostración. Cuentas a mano:
 *   general 5 % → 4.200.000 · mínimo con 3 % → 4.120.000 · cliente con $ 150.000 → 4.150.000
 */
const COSTO = 4000000;

/** IMEI ficticio de 15 dígitos con verificador correcto. */
function imei(n) {
  const b = '99000000' + String(n).padStart(6, '0');
  let s = 0;
  for (let i = 0; i < 14; i++) { let x = +b[13 - i]; if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } s += x; }
  return b + ((10 - (s % 10)) % 10);
}
const limpio = (s) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
const texto = async (loc) => limpio(await loc.innerText());

/** Negro y azul con costo; verde sin costo. El asistente no puede registrar costos: los suyos quedan todos sin costo. */
async function crearEquipos(t, sinCosto) {
  const bodega = (await t.api('listarBodegas')).find((b) => b.tipo === 'propia').id, eqs = [];
  for (const [n, color] of [[1, 'NEGRO'], [2, 'AZUL'], [3, 'VERDE']]) {
    eqs.push(await t.api('recibirEquipo', { imei: imei(n), producto_texto: 'IPHONE 99 PRUEBA', capacidad: '256GB', color, procedencia: 'nuevo', bodega_id: bodega, costo_cop: sinCosto || color === 'VERDE' ? '' : COSTO }));
  }
  return eqs;
}
const reglas = { general: { tipo: 'pct', valor: 5 }, lista: { tipo: 'pct', valor: 5 }, proteccion: { tipo: 'pct', valor: 3, modo: 'bloquear_asistente' }, redondeo: 10000 };
const BETA = 'TE-000003', ALFA = 'TE-000002';

module.exports = async ({ abrir, assert, foto }) => {
  await Promise.all([adminPrecio(), adminLista(), adminMargenes(), asistente()]);

  // ---------- administrador, computador: precio sugerido y calculadora ----------
  async function adminPrecio() {
    const t = await abrir({ rol: 'admin' }), p = t.page;
    const eqs = await crearEquipos(t);
    await t.api('guardarMargenes', Object.assign({ clientes: [{ id: BETA, margen_tipo: '', margen_valor: '' }, { id: ALFA, margen_tipo: 'cop', margen_valor: 150000 }] }, reglas));
    await p.evaluate(() => { window.abiertos = []; window.open = (u) => { window.abiertos.push(decodeURIComponent(u)); return null; }; UI.copiar = (x) => { window.copiado = x; return Promise.resolve(true); }; });
    await t.ir('ventas/precio');
    await p.getByRole('combobox', { name: 'Cliente' }).fill('beta');
    await p.getByRole('option', { name: /CLIENTE BETA/ }).click();
    const buscar = p.getByRole('textbox', { name: 'Buscar equipo' });
    await buscar.fill(eqs[0].imei); await buscar.press('Enter');
    const uno = p.locator(`[data-equipo="${eqs[0].id}"]`), dos = p.locator(`[data-equipo="${eqs[1].id}"]`);
    await uno.locator('.prc-precio', { hasText: '4.200.000' }).waitFor();
    assert.match(await texto(uno), /Ganancia protegida.*Gana \$ 200\.000 \(5 %\).*Costó \$ 4\.000\.000.*Margen 5 % \(el general\).*Precio mínimo \$ 4\.120\.000/);
    await foto(t, 'precio-uno-admin');
    // ¿y si cobro…? por debajo del mínimo y por debajo del costo
    await uno.getByLabel('¿Y si cobro…?').fill('4100000');
    assert.match(await texto(uno), /El sugerido es \$ 4\.200\.000.*Por debajo del mínimo: le faltan \$ 20\.000.*Gana \$ 100\.000 \(2,5 %\)/);
    await uno.getByLabel('¿Y si cobro…?').fill('3900000');
    assert.match(await texto(uno), /Pierde \$ 100\.000/);
    // al revés: el margen en pesos da el precio de todos (4.000.000 + 230.000)
    await buscar.fill(eqs[1].imei); await buscar.press('Enter');
    await dos.locator('.prc-precio', { hasText: '4.200.000' }).waitFor();
    const margen = p.locator('.prc-margen');
    await margen.locator('[data-id="cop"]').click(); await margen.locator('input').fill('230000');
    assert.equal(await texto(p.locator('.prc-total')), '2 equipos para CLIENTE BETA $ 8.460.000 Gana $ 460.000 (5,75 %)');
    assert.match(await texto(margen), /Cambiado solo aquí\. Le toca 5 % \(el general\)/);
    await foto(t, 'precio-dos-admin');
    await margen.getByRole('button', { name: 'Volver al que le toca' }).click();
    assert.match(await texto(p.locator('.prc-total')), /\$ 8\.400\.000/);
    // cambiar de cliente vuelve a calcular con su margen
    await p.getByRole('button', { name: /Quitar cliente/ }).click();
    await p.getByRole('combobox', { name: 'Cliente' }).fill('alfa'); await p.getByRole('option', { name: /CLIENTE ALFA/ }).click();
    await uno.locator('.prc-precio', { hasText: '4.150.000' }).waitFor();
    // dejarle a CLIENTE ALFA el margen que se probó
    await margen.locator('input').fill('170000');
    await margen.getByRole('button', { name: 'Dejar este margen a CLIENTE ALFA' }).click();
    await p.getByText('Guardado: el margen de CLIENTE ALFA ahora es').waitFor();
    await uno.locator('.prc-precio', { hasText: '4.170.000' }).waitFor();
    assert.equal((await t.api('getMargenes')).clientes.find((c) => c.id === ALFA).margen_valor, 170000);
    // mensaje para el cliente: agrupado y sin IMEI
    await uno.getByLabel('¿Y si cobro…?').fill('4160000');
    await p.getByRole('button', { name: 'Copiar' }).click();
    const copiado = limpio(await p.evaluate(() => window.copiado));
    assert.match(copiado, /iPhone 99 Prueba 256 GB Negro: \$ 4\.160\.000 • iPhone 99 Prueba 256 GB Azul: \$ 4\.170\.000 Total: \$ 8\.330\.000/);
    assert.ok(!copiado.includes(eqs[0].imei));
    await p.getByRole('button', { name: 'WhatsApp' }).click();
    assert.match(await p.evaluate(() => window.abiertos[0]), /^https:\/\/wa\.me\/57\d{10}\?text=Precios de hoy/);
    // un equipo sin costo no inventa ganancia
    await buscar.fill(eqs[2].imei); await buscar.press('Enter');
    const tres = p.locator(`[data-equipo="${eqs[2].id}"]`);
    await tres.locator('.prc-precio', { hasText: 'Sin precio' }).waitFor();
    assert.match(await texto(tres), /No se conoce el costo/);
    // el total que se le manda al cliente no se confunde con el de todos los equipos
    await p.getByRole('button', { name: 'Copiar' }).click();
    assert.match(limpio(await p.evaluate(() => window.copiado)), /Verde: precio por confirmar Total sin lo que falta por confirmar: \$ 8\.330\.000$/);
    // con precio pero sin costo: suma al total, y la ganancia dice que no lo cuenta (8.330.000 − 8.000.000)
    await tres.getByLabel('¿Y si cobro…?').fill('4300000');
    assert.equal(await texto(p.locator('.prc-total')), '3 equipos para CLIENTE ALFA $ 12.630.000 Gana $ 330.000 (4,13 %) · sin contar 1 sin costo');
    await tres.getByRole('button', { name: /^Quitar/ }).click();
    // si el servidor no puede calcular, lo dice y deja volver a intentar; no se queda en "Calculando…"
    await p.evaluate(() => { const real = API.llamar; API.llamar = (a, d, o) => (a === 'cotizar' ? Promise.reject(new Error('Prueba: no se pudo')) : real(a, d, o)); window.arreglar = () => { API.llamar = real; }; });
    await uno.getByLabel('¿Y si cobro…?').fill('');
    await p.getByRole('button', { name: /Quitar cliente/ }).click();
    await p.getByText('Prueba: no se pudo').waitFor();
    assert.equal(await texto(uno.locator('.prc-precio')), 'Falta calcularlo');
    assert.match(await texto(p.locator('.prc-total')), /2 equipos Falta calcular$/);
    await p.evaluate(() => { window.copiado = ''; window.arreglar(); });
    await p.getByRole('button', { name: 'Copiar' }).click();
    await p.getByText('Todavía no hay un precio para mandar.').waitFor();
    assert.equal(await p.evaluate(() => window.copiado), '');
    await p.getByRole('button', { name: 'Intentar de nuevo' }).click();
    await uno.locator('.prc-precio', { hasText: '4.200.000' }).waitFor();
    // un margen que se come todo el costo no da un precio negativo
    await margen.locator('[data-id="cop"]').click(); await margen.locator('input').fill('-5000000');
    assert.match(await texto(uno), /Sin precio Con ese margen el precio daría cero o menos/);
    await margen.getByRole('button', { name: 'Volver al que le toca' }).click();
    await p.getByRole('combobox', { name: 'Cliente' }).fill('alfa'); await p.getByRole('option', { name: /CLIENTE ALFA/ }).click();
    await uno.locator('.prc-precio', { hasText: '4.170.000' }).waitFor();
    await uno.getByLabel('¿Y si cobro…?').fill('4160000');
    await p.evaluate(() => { window.rutas = []; window.addEventListener('hashchange', (e) => window.rutas.push(decodeURIComponent(new URL(e.newURL).hash))); });
    await p.getByRole('button', { name: 'Vender' }).click();
    await p.waitForFunction(() => window.rutas.length > 0);
    assert.equal(await p.evaluate(() => window.rutas[0]), `#ventas/nueva?cliente=${ALFA}&equipos=${eqs[0].id},${eqs[1].id}&precios=4160000,`, 'viaja el precio cambiado; el otro va vacío: es el sugerido');
    await p.waitForFunction(() => document.querySelectorAll('.vta-linea').length === 2 && [...document.querySelectorAll('.vta-linea')].every((l) => l.querySelector('input').value)); // ya llegó la consulta de la venta: no se cuenta con la que sigue
    // al volver, lo elegido sigue ahí. Los clientes llegan tarde: mientras tanto no se muestra el precio general como si fuera el suyo
    await t.api('guardarMargenes', { clientes: [{ id: ALFA, margen_tipo: 'cop', margen_valor: 180000 }] });
    await p.evaluate(() => {
      const real = API.llamar; window.cotizados = [];
      API.llamar = (a, d, o) => { if (a === 'cotizar') window.cotizados.push(d.cliente_id); const r = real(a, d, o); return a === 'listarTerceros' ? new Promise((ok) => setTimeout(ok, 900)).then(() => r) : r; };
    });
    await t.ir(`ventas/precio?cliente=${ALFA}&equipos=${eqs[0].id},${eqs[1].id},EQ-999999`);
    await uno.locator('.prc-precio', { hasText: '4.180.000' }).waitFor();
    assert.deepEqual(await p.evaluate(() => window.cotizados), [ALFA], 'una sola consulta, y con el cliente del enlace');
    assert.equal(await p.locator('.prc-eq').count(), 2);
    await p.getByText('Uno de los equipos ya no está disponible.').waitFor();

    // calculadora: 10 equipos de 860 USDT, flete 200 USDT, tasa 3.650 → (860 + 20) × 3.650 = 3.212.000; × 1,05 = 3.372.600 → 3.380.000
    await p.getByRole('tab', { name: 'Equipos que no tengo' }).click();
    const campo = (n) => p.locator('label.campo', { hasText: n }).locator('input');
    await campo('Costo de cada uno').fill('860'); await campo('Tasa').fill('3650'); await campo('Cuántos equipos').fill('10'); await campo('Flete de todo el pedido').fill('200');
    const res = p.locator('.card', { hasText: 'A cuánto venderlo' });
    assert.match(await texto(res), /Precio sugerido \$ 3\.380\.000 ● Ganancia protegida Gana \$ 168\.000 \(5,23 %\) en cada uno, \$ 1\.680\.000 en los 10\. Cada uno le queda en \$ 3\.212\.000.*20 USDT.*Precio mínimo \$ 3\.308\.360.*8\.800 USDT · \$ 32\.120\.000/);
    // 3.300.000 / 1,05 / 3.650 − 20 = 841,05 USDT
    await campo('¿Y si lo vendo a…?').fill('3300000');
    assert.match(await texto(res), /le faltan \$ 8\.360.*no pague más de 841,05 USDT por cada uno/);
    // con el margen de un cliente: 860 × 3.650 = 3.139.000 + 180.000 = 3.319.000 → 3.320.000; y a la inversa, exactamente 860
    await campo('Cuántos equipos').fill('1'); await campo('Flete de todo el pedido').fill(''); await campo('¿Y si lo vendo a…?').fill('');
    await res.getByRole('combobox', { name: 'Cliente' }).fill('alfa'); await res.getByRole('option', { name: /CLIENTE ALFA/ }).click();
    assert.match(await texto(res), /Es el margen de CLIENTE ALFA\. Puede poner otro\..*Precio sugerido \$ 3\.320\.000/);
    await campo('¿Y si lo vendo a…?').fill('3319000');
    assert.match(await texto(res), /Para ganar \$ 180\.000 por equipo vendiéndolo a \$ 3\.319\.000, no pague más de 860 USDT por cada uno/);
    await foto(t, 'calculadora');
  }

  // ---------- administrador, computador: lista de precios ----------
  async function adminLista() {
    const t = await abrir({ rol: 'admin' }), p = t.page;
    const eqs = await crearEquipos(t);
    await t.api('guardarMargenes', Object.assign({ clientes: [{ id: ALFA, margen_tipo: 'cop', margen_valor: 150000 }] }, reglas));
    await p.evaluate(() => { window.pedidos = []; window.Docs = { abrir: (ctx, o) => window.pedidos.push(o) }; });
    await t.ir('ventas/lista');
    const mio = p.locator('[data-modelo="iPhone 99 Prueba 256GB"]'), item = (i) => mio.locator(`[data-producto="${eqs[i].producto_id}"]`);
    assert.match(await texto(item(0)), /Negro 1 \$ 4\.200\.000 Costo promedio \$ 4\.000\.000 · gana al menos \$ 200\.000 \(5 %\)/);
    assert.match(await texto(item(2)), /Verde 1 Sin precio No se conoce el costo ● Sin precio: falta el costo o un precio fijo/);
    await foto(t, 'lista-admin');
    // buscar y filtrar
    await p.getByRole('searchbox', { name: 'Buscar modelo o color' }).fill('99 azul');
    await p.waitForFunction(() => document.querySelectorAll('.prc-modelo').length === 1);
    assert.equal(await mio.locator('.prc-item').count(), 1);
    await p.getByRole('searchbox', { name: 'Buscar modelo o color' }).fill('99 prueba');
    await p.waitForFunction(() => document.querySelectorAll('.prc-item').length === 3);
    await p.locator('[data-categoria="revisar"]').click();
    assert.equal(await mio.locator('.prc-item').count(), 1, 'por revisar: solo el que no tiene precio');
    await p.locator('[data-categoria="todas"]').click();
    // editar: uno bajo el mínimo pide confirmar, y el que no tenía precio queda con uno fijo
    await p.getByRole('button', { name: 'Editar precios' }).click();
    await item(0).locator('input').fill('4050000');
    assert.match(await texto(item(0)), /Bajo el mínimo \(\$ 4\.120\.000\).*Precio fijo.*Sin guardar/);
    await item(2).locator('input').fill('4300000');
    assert.equal(await texto(p.locator('.prc-cuantos')), '2 precios cambiados');
    await foto(t, 'lista-editar');
    await p.getByRole('button', { name: 'Guardar precios' }).click();
    assert.match(await texto(p.locator('dialog[open]')), /por debajo de la ganancia protegida.*\$4\.050\.000, mínimo \$4\.120\.000/);
    await p.getByRole('button', { name: 'Sí, continuar' }).click();
    await p.getByText('Guardado: 2 precios cambiados').waitFor();
    assert.match(await texto(item(0)), /\$ 4\.050\.000 Costo promedio \$ 4\.000\.000 · gana al menos \$ 50\.000 \(1,25 %\) ● Bajo el mínimo.*Precio fijo/);
    assert.match(await texto(item(2)), /\$ 4\.300\.000/);
    // un solo precio para todos los colores, y vaciarlo vuelve al calculado
    await p.getByRole('button', { name: 'Editar precios' }).click();
    await mio.getByLabel('Precio para todos los colores').fill('4250000');
    await item(1).locator('input').fill('');
    await p.getByRole('button', { name: 'Guardar precios' }).click();
    await p.getByText('Guardado: 2 precios cambiados').waitFor();
    const l = (await t.api('listaPrecios')).productos.filter((x) => /PRUEBA/.test(x.producto)).map((x) => [x.color, x.precio, x.origen_precio].join());
    assert.deepEqual(l.sort(), ['AZUL,4200000,calculado', 'NEGRO,4250000,fijo', 'VERDE,4250000,fijo']);
    // usado, semi nuevo y retoma del mismo color tienen precios distintos: se dice cuál es cuál
    // 3.500.000 × 1,05 = 3.675.000 · 3.300.000 × 1,05 = 3.465.000 · 3.000.000 × 1,05 = 3.150.000
    for (const [n, procedencia, costo] of [[4, 'usado', 3500000], [5, 'semi', 3300000], [6, 'retoma', 3000000]]) {
      await t.api('recibirEquipo', { imei: imei(n), producto_texto: 'IPHONE 99 PRUEBA', capacidad: '256GB', color: 'AZUL', procedencia, bateria_pct: 90, bodega_id: eqs[0].bodega_id, costo_cop: costo });
    }
    await t.ir('ventas/precio'); await t.ir('ventas/lista');
    await p.getByRole('searchbox', { name: 'Buscar modelo o color' }).fill('99 azul');
    await p.waitForFunction(() => document.querySelectorAll('.prc-item').length === 4);
    assert.deepEqual((await p.locator('[data-modelo="iPhone 99 Prueba 256GB usado"] .prc-item-fila').allInnerTexts()).map(limpio).sort(), ['Azul 1 Retoma $ 3.150.000', 'Azul 1 Semi nuevo $ 3.470.000', 'Azul 1 Usado $ 3.680.000']);
    // y el mismo producto tiene un solo precio fijo: se avisa y todos los renglones cambian juntos
    await p.getByRole('button', { name: 'Editar precios' }).click();
    assert.equal(await p.getByRole('button', { name: 'Compartir lista' }).isVisible(), false, 'mientras edita no se comparte con los precios de antes');
    assert.equal(await p.getByRole('combobox', { name: 'Para quién' }).isVisible(), false);
    const azules = p.locator(`[data-producto="${eqs[1].producto_id}"]`);
    await azules.first().locator('input').fill('4260000');
    assert.equal(await azules.last().locator('input').inputValue(), '4.260.000');
    assert.match(await texto(azules.last()), /El mismo precio fijo queda para nuevo, usado, semi nuevo y retoma/);
    assert.equal(await texto(p.locator('.prc-cuantos')), '1 precio cambiado');
    await foto(t, 'lista-nuevo-y-usado');
    await p.getByRole('button', { name: 'Cancelar' }).click();
    // en lo de la carga inicial el color no está en el producto sino en cada equipo: un renglón con sus colores y un solo precio
    const viejos = [];
    for (const [n, color] of [[7, 'NEGRA'], [8, 'AZUL'], [9, 'NEGRO'], [10, 'azul, con un rayón en la tapa']]) { // lo último es una nota, no un color: no le puede llegar al cliente
      viejos.push((await t.api('recibirEquipo', { imei: imei(n), producto_texto: 'IPHONE 98 PRUEBA', capacidad: '128GB', procedencia: 'nuevo', bodega_id: eqs[0].bodega_id, costo_cop: COSTO, nota: 'color ' + color })).id);
    }
    await p.evaluate(() => { UI.copiar = (x) => { window.copiado = x; return Promise.resolve(true); }; });
    await t.ir('ventas/precio?equipos=' + viejos.join(','));
    await p.locator('.prc-total', { hasText: '$ 16.800.000' }).waitFor();
    await p.getByRole('button', { name: 'Copiar' }).click();
    assert.match(limpio(await p.evaluate(() => window.copiado)), /• 2 × iPhone 98 Prueba 128 GB Negro: \$ 4\.200\.000 c\/u • iPhone 98 Prueba 128 GB Azul: \$ 4\.200\.000 • iPhone 98 Prueba 128 GB: \$ 4\.200\.000 Total: \$ 16\.800\.000/);
    await t.ir('ventas/lista');
    const sinColor = p.locator('[data-modelo="iPhone 98 Prueba 128GB"]');
    assert.match(await texto(sinColor), /4 unidades \$ 4\.200\.000 Azul 1 Negro 2 Sin color 1 Costo promedio \$ 4\.000\.000/);
    assert.equal(await sinColor.locator('.prc-item').count(), 1);
    await foto(t, 'lista-sin-color');
    await p.getByRole('searchbox', { name: 'Buscar modelo o color' }).fill('98 azul');
    await p.waitForFunction(() => document.querySelectorAll('.prc-modelo').length === 1);
    assert.match(await texto(sinColor), /1 unidad \$ 4\.200\.000 Azul 1 Costo promedio/);
    await p.getByRole('button', { name: 'Compartir lista' }).click();
    assert.match((await p.evaluate(() => window.pedidos.pop().filtros.solo)).join(' y '), /^PR-\d+\|nuevo\|Azul$/, 'al buscar un color se comparte solo ese color');
    await p.getByRole('searchbox', { name: 'Buscar modelo o color' }).fill('99 prueba');
    await p.waitForFunction(() => document.querySelectorAll('.prc-item').length === 6);
    // compartir y exportar lo que se ve
    await p.locator('[data-categoria="iPhone"]').click();
    await p.getByRole('button', { name: 'Compartir lista' }).click();
    const pedido = await p.evaluate(() => window.pedidos[0]), solo = pedido.filtros.solo.sort();
    delete pedido.filtros.solo;
    assert.deepEqual(pedido, { tipo: 'lista', filtros: { cliente_id: '', categoria: 'iPhone', incluir_reparacion: false } });
    assert.deepEqual(solo, [[0, 'nuevo'], [1, 'nuevo'], [1, 'usado'], [1, 'semi'], [1, 'retoma'], [2, 'nuevo']].map(([n, p]) => [eqs[n].producto_id, p, ['Negro', 'Azul', 'Verde'][n]].join('|')).sort(), 'se comparte lo que se ve, no toda la lista');
    const [archivo] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Exportar a Excel/ }).click()]);
    assert.match(archivo.suggestedFilename(), /^JOTA_Lista_de_precios_.*\.xlsx$/);
    // para un cliente: su margen, sin precios fijos y sin editar
    await p.getByRole('combobox', { name: 'Para quién' }).fill('alfa'); await p.getByRole('option', { name: /CLIENTE ALFA/ }).click();
    await p.getByRole('heading', { name: 'Lista para CLIENTE ALFA' }).waitFor(); await t.quieto();
    assert.match(await texto(item(0)), /\$ 4\.150\.000/);
    assert.equal(await p.getByRole('button', { name: 'Editar precios' }).isVisible(), false);
    assert.match(await texto(p.locator('.prc-filtros')), /Con el margen de este cliente: \$ 150\.000 por equipo/);
    await p.getByRole('button', { name: 'Cambiar márgenes' }).click();
    await p.locator(`[data-cliente="${ALFA}"]`).waitFor();
    assert.equal(await p.getByRole('searchbox', { name: 'Buscar cliente' }).inputValue(), 'CLIENTE ALFA', 'llega con ese cliente ya buscado');
  }

  // ---------- administrador, celular: márgenes ----------
  async function adminMargenes() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    await t.api('guardarMargenes', Object.assign({ clientes: [{ id: BETA, margen_tipo: '', margen_valor: '' }] }, reglas));
    await t.ir('ventas/margenes');
    await p.getByRole('searchbox', { name: 'Buscar cliente' }).fill('beta');
    const fila = p.locator('.prc-clientes tbody tr', { has: p.locator(`[data-cliente="${BETA}"]`) });
    await p.waitForFunction(() => document.querySelectorAll('.prc-clientes tbody tr').length === 1); // la búsqueda ya se aplicó
    assert.match(await texto(fila), /CLIENTE BETA.*5 % \(el general\).*\$ 4\.200\.000/);
    await fila.locator('[data-id="cop"]').click(); await fila.locator('input').fill('100000');
    assert.match(await texto(fila), /Sin guardar.*\$ 100\.000 por equipo.*\$ 4\.100\.000/);
    await p.getByPlaceholder('Por qué cambió').fill('Compra cada semana');
    assert.equal(await t.desborda(), false);
    await foto(t, 'margenes-celular');
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    await p.getByText('Guardado: 1 cliente con margen nuevo').waitFor();
    // menos que la ganancia mínima: se dice en palabras (2 % contra 3 %)
    await fila.locator('[data-id="pct"]').click(); await fila.locator('input').fill('2');
    assert.match(await texto(fila), /Menos que la ganancia mínima \(3 %\)/);
    await p.getByRole('button', { name: 'Descartar' }).click();
    assert.match(await texto(fila), /\$ 100\.000 por equipo/);
    // si la red se corta y el envío se repite, el servidor puede confirmar sin traer los datos: la pantalla los vuelve a leer
    await p.evaluate(() => { const real = API.llamar; API.llamar = (a, d, o) => (a === 'guardarMargenes' ? real(a, d, o).then(() => { API.llamar = real; return null; }) : real(a, d, o)); });
    await fila.locator('input').fill('120000');
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    await fila.getByText('Sin guardar').waitFor({ state: 'detached' });
    assert.match(await texto(fila), /\$ 120\.000 por equipo/);
    assert.equal((await t.api('getMargenes')).clientes.find((c) => c.id === BETA).margen_valor, 120000);
    const [archivo] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Exportar a Excel/ }).click()]);
    assert.match(archivo.suggestedFilename(), /^JOTA_Margenes_clientes_.*\.xlsx$/);
    // historial
    await p.getByRole('tab', { name: 'Historial' }).click();
    assert.equal(await p.getByText('Guardado: 1 cliente con margen nuevo').count(), 0, 'el aviso de lo guardado se quita al cambiar de pestaña');
    await p.getByRole('searchbox').fill('compra cada semana');
    await p.waitForFunction(() => document.querySelectorAll('.card.tabla tbody tr').length === 1);
    assert.match(await texto(p.locator('.card.tabla tbody tr').first()), /CLIENTE BETA .*El general \$ 100\.000 por equipo .+ Compra cada semana/);
    // reglas con ejemplo en vivo
    await p.getByRole('tab', { name: 'General y protección' }).click();
    const ejemplo = p.locator('.prc-pegada');
    assert.match(await texto(ejemplo), /Un equipo que cuesta \$ 4\.000\.000 se sugiere a \$ 4\.200\.000 y no se deja vender por menos de \$ 4\.120\.000\./);
    const minimo = p.locator('.campo.margen', { hasText: 'Ganancia mínima protegida' });
    await minimo.locator('input').fill('6');
    assert.match(await texto(ejemplo), /por menos de \$ 4\.240\.000.*Ojo: con este margen el precio sugerido queda por debajo del mínimo/);
    await minimo.locator('input').fill('4');
    await p.getByRole('radio', { name: /Bloquear a todos/ }).check();
    // lo escrito sigue ahí aunque mire otra pestaña antes de guardar, y se puede descartar
    await p.getByRole('tab', { name: 'Historial' }).click(); await p.getByRole('tab', { name: 'General y protección' }).click();
    assert.deepEqual([await minimo.locator('input').inputValue(), await p.getByRole('radio', { name: /Bloquear a todos/ }).isChecked(), await p.getByText('Cambios sin guardar').isVisible()], ['4', true, true]);
    await p.getByRole('button', { name: 'Descartar' }).click();
    assert.deepEqual([await minimo.locator('input').inputValue(), await p.getByText('Cambios sin guardar').isVisible()], ['3', false]);
    await minimo.locator('input').fill('4'); await p.getByRole('radio', { name: /Bloquear a todos/ }).check();
    assert.equal(await t.desborda(), false);
    await foto(t, 'reglas-celular');
    await p.getByRole('button', { name: 'Guardar reglas' }).click();
    await p.getByText('Los precios sugeridos y la lista ya usan estas reglas').waitFor();
    assert.deepEqual((await t.api('getMargenes')).proteccion, { tipo: 'pct', valor: 4, modo: 'bloquear' });
    await p.getByRole('button', { name: 'Guardar reglas' }).click();
    await p.getByText('No ha cambiado nada.').waitFor();
    // una regla dañada en la hoja: la pantalla abre, dice cuál es y se puede guardar aunque el valor que muestra sea el mismo
    await p.evaluate(() => { const real = API.llamar; UI.olvidar(); API.llamar = (a, d, o) => (a === 'getMargenes' ? real(a, d, o).then((m) => { API.llamar = real; m.general.revisar = true; m.proteccion.revisar = true; return m; }) : real(a, d, o)); });
    await t.ir('ventas/margenes');
    await p.getByText('hay algo mal escrito: el margen general y la ganancia mínima.').waitFor();
    await p.getByRole('tab', { name: 'General y protección' }).click();
    await foto(t, 'reglas-mal-celular');
    await p.getByRole('button', { name: 'Guardar reglas' }).click();
    await p.getByText('Los precios sugeridos y la lista ya usan estas reglas').waitFor();
    assert.equal(await p.getByText('hay algo mal escrito').count(), 0);
    await p.getByRole('tab', { name: 'Historial' }).click();
    await p.getByRole('searchbox').fill('queda por debajo');
    await p.getByText('Bloquear a todos').first().waitFor();
    await foto(t, 'historial-celular');
    // la lista y el precio tampoco se salen a lo ancho en el celular
    await t.ir('ventas/lista'); assert.equal(await t.desborda(), false);
    await p.getByRole('button', { name: 'Editar precios' }).click(); assert.equal(await t.desborda(), false);
    await foto(t, 'lista-editar-celular');
    // el botón para devolver el margen solo sale cuando se cambió
    const eq = (await t.api('listarEquipos')).find((e) => e.estado === 'disponible' && e.costo_total), volver = p.getByRole('button', { name: 'Volver al que le toca' });
    await t.ir('ventas/precio?equipos=' + eq.id); await p.locator('.prc-total', { hasText: '$' }).waitFor();
    assert.deepEqual([await volver.isVisible(), await t.desborda()], [false, false]);
    await p.locator('.prc-margen input').fill('7'); assert.equal(await volver.isVisible(), true);
    await volver.click(); assert.deepEqual([await volver.isVisible(), await p.locator('.prc-margen input').inputValue()], [false, '5']);
  }

  // ---------- asistente, celular: solo ve precios ----------
  async function asistente() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    const prohibido = /costo|margen|m[ií]nim|ganancia|gana |utilidad|pierde|repone|usdt/i;
    const eq = (await t.api('listarEquipos')).filter((e) => e.estado === 'disponible');
    const cot = (await t.api('cotizar', { cliente_id: BETA, equipos: eq.map((e) => e.id) })).equipos.filter((e) => e.sugerido)[0];
    await t.ir('ventas/precio?cliente=' + BETA);
    const buscar = p.getByRole('textbox', { name: 'Buscar equipo' });
    await buscar.fill(cot.imei); await buscar.press('Enter');
    await p.locator(`[data-equipo="${cot.id}"] .prc-precio`, { hasText: cot.sugerido.toLocaleString('es-CO') }).waitFor();
    assert.match(await texto(p.locator('.prc-total')), /1 equipo para CLIENTE BETA/);
    assert.ok(!prohibido.test(await texto(p.locator('main'))), 'no ve costos ni ganancia en Precio sugerido');
    assert.equal(await p.getByRole('tab').count(), 0);
    assert.equal(await t.desborda(), false);
    assert.equal(await p.evaluate(() => [...document.querySelectorAll('.selec-eq')].filter((b) => b.scrollHeight > b.clientHeight + 1).length), 0, 'los renglones del inventario no se montan unos sobre otros');
    await foto(t, 'precio-asistente');
    // sin costo ni precio fijo: se le dice qué hacer
    const [nuevo] = await crearEquipos(t, true);
    await t.ir('ventas/precio?equipos=' + nuevo.id);
    await p.getByText('Pregúntele el precio al administrador.').waitFor();
    await t.ir('ventas/lista');
    const mio = p.locator('[data-modelo="iPhone 99 Prueba 256GB"]');
    assert.match(await texto(mio), /3 unidades Sin precio Pregúntele el precio al administrador\. Azul 1 ?Negro 1 ?Verde 1/);
    assert.ok(!prohibido.test(await texto(p.locator('main'))), 'no ve costos ni ganancia en la lista');
    assert.equal(await p.getByRole('button', { name: /Editar precios/ }).count(), 0);
    assert.equal(await p.locator('[data-categoria="revisar"]').count(), 0);
    assert.equal(await t.desborda(), false);
    await foto(t, 'lista-asistente');
    await t.ir('ventas/margenes');
    assert.notEqual(await p.evaluate(() => location.hash), '#ventas/margenes', 'Márgenes no está en su menú');
    assert.ok(!/Ganancia mínima|Margen general/.test(await texto(p.locator('main'))));
    // en el computador
    const c = await abrir({ rol: 'asistente' });
    await c.ir('ventas/precio?cliente=' + BETA);
    await c.page.getByRole('textbox', { name: 'Buscar equipo' }).fill(cot.producto);
    await c.page.waitForFunction((x) => [...document.querySelectorAll('.selec-eq b')].every((b) => b.textContent === x), cot.producto);
    await c.page.locator('.selec-eq').first().click();
    await c.page.locator('.prc-eq .prc-precio', { hasText: '$' }).waitFor();
    assert.ok(!prohibido.test(await texto(c.page.locator('main'))), 'tampoco los ve en el computador');
    await foto(c, 'precio-asistente-computador');
    await c.ir('ventas/lista');
    assert.ok(!prohibido.test(await texto(c.page.locator('main'))));
    await foto(c, 'lista-asistente-computador');
  }
};
