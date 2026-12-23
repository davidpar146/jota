'use strict';
/**
 * Resumen del negocio e Inicio.
 * Las cifras se comprueban en febrero y marzo de 2025, meses en los que solo hay registros de esta prueba:
 * así sigue pasando aunque cambien los datos de la demostración. A mano:
 *   10-feb  factura a crédito 5.000.000, costó 4.400.000 → ganancia 600.000
 *   20-feb  le abonan 2.500.000 en efectivo (la mitad) → gana de verdad 300.000        25-feb gasto operativo 100.000
 *   Febrero: 300.000 − 100.000 = 200.000
 *    5-mar  venta de contado 3.600.000 en efectivo, costó 3.000.000 → gana 600.000
 *   12-mar  factura a crédito 2.000.000 de un equipo sin costo → su ganancia no se sabe
 *   18-mar  abono de 2.500.000 a Bancolombia: termina de pagar la factura de febrero → gana 300.000
 *   Gastos de marzo: operativo 150.000, financiero 10.000, personal 200.000, inversión 40.000
 *   Marzo: realizada 900.000 − 150.000 − 10.000 = neta 740.000; − 200.000 − 40.000 = le quedan 500.000
 *    8-abr  abono de 500.000 en efectivo a la de 2.000.000 sin costo → no se sabe cuánto ganó en ellos
 *   20-jun  otro cliente deja 600.000 en efectivo sin deber nada; el 3-jul compra a crédito por 1.200.000 lo que costó 1.000.000
 *           → la plata entró en junio y la ganancia de la mitad (100.000) es de julio
 */

/** Se agrega al servidor de la demostración solo en esta prueba: dos acciones que escriben con las funciones del núcleo. */
function siembra() {
  var acciones = accionesResumen_;
  accionesResumen_ = function () {
    var t = acciones();
    t.sembrarPruebaResumen = { fn: function (d, u) { return conLock_(function () { return sembrar(u); }); }, roles: SOLO_ADMIN };
    t.costearPruebaResumen = { fn: function () { return conLock_(function () { var e = buscar_('equipos', 'imei', '359900000000003'); actualizar_('equipos', e, { costo_cop: 1700000, costo_total: 1700000 }); propagarCosto_([e]); }); }, roles: SOLO_ADMIN };
    return t;
  };
  function sembrar(u) {
    fijarParametro_('fecha_saldos_iniciales', '2025-01-20');
    var cli = insertar_('terceros', { id: siguienteId_('TE'), nombre: 'CLIENTE PRUEBA RESUMEN', tipo: 'cliente', nivel_precio: 'B', plazo_dias: 15, activo: true });
    var pro = insertar_('productos', { id: siguienteId_('PR'), categoria: 'iPhone', modelo: 'MODELO PRUEBA RESUMEN', capacidad: '128GB', color: 'AZUL', activo: true });
    function equipo(imei, ingreso, costo) { return insertar_('equipos', { id: siguienteId_('EQ'), imei: imei, producto_id: pro.id, procedencia: 'nuevo', fecha_ingreso: ingreso, bodega_id: filas_('bodegas')[0].id, estado: 'disponible', costo_cop: costo, costo_total: costo }); }
    function medio(tipo) { return filas_('cuentas').filter(function (c) { return c.tipo === tipo; })[0].id; }
    function venta(fecha, e, precio, extra) { return registrarVenta_(Object.assign({ cliente: cli, fecha: fecha, tipo: 'credito', lineas: [{ equipo: e, precio_cop: precio }] }, extra || {}), u); }
    function abono(fecha, tipo, monto) { registrarAbono_({ tercero_id: cli.id, fecha: fecha, medio_id: medio(tipo), monto: monto }, u); }
    function gasto(fecha, clase, monto) { registrarGasto_({ fecha: fecha, descripcion: 'prueba', categoria: filas_('categorias_gasto').filter(function (c) { return c.clase === clase; })[0], monto: monto, cuenta_id: medio('efectivo') }, u); }
    venta('2025-02-10', equipo('359900000000001', '2025-02-05', 4400000), 5000000);
    abono('2025-02-20', 'efectivo', 2500000);
    gasto('2025-02-25', 'operativo', 100000);
    venta('2025-03-05', equipo('359900000000002', '2025-03-03', 3000000), 3600000, { tipo: 'contado', pagos: [{ medio_id: medio('efectivo'), monto: 3600000 }] });
    venta('2025-03-12', equipo('359900000000003', '2025-03-03', ''), 2000000);
    abono('2025-03-18', 'banco', 2500000);
    gasto('2025-03-20', 'operativo', 150000); gasto('2025-03-21', 'financiero', 10000); gasto('2025-03-22', 'personal_socio', 200000); gasto('2025-03-23', 'inversion_local', 40000);
    abono('2025-04-08', 'efectivo', 500000);
    var otro = insertar_('terceros', { id: siguienteId_('TE'), nombre: 'CLIENTE ADELANTO RESUMEN', tipo: 'cliente', nivel_precio: 'B', plazo_dias: 15, activo: true });
    registrarAbono_({ tercero_id: otro.id, fecha: '2025-06-20', medio_id: medio('efectivo'), monto: 600000 }, u);
    venta('2025-07-03', equipo('359900000000005', '2025-02-06', 1000000), 1200000, { cliente: otro });
    // Para las alertas de inicio: un equipo sin costo por vender y una factura sin fecha
    equipo('359900000000004', '2025-02-05', '');
    insertar_('ventas', { id: siguienteId_('VE'), fecha: '', cliente_id: cli.id, tipo: 'credito', total_cop: 700000, saldo: 700000, estado: 'abierta', numero: 'R-900', usuario: 'migracion' });
    // Y una de hace 6 días con plazo de 5: por los días de la factura estaría en verde, pero ya se venció
    var corto = insertar_('terceros', { id: siguienteId_('TE'), nombre: 'CLIENTE PLAZO RESUMEN', tipo: 'cliente', nivel_precio: 'B', plazo_dias: 5, activo: true });
    insertar_('ventas', { id: siguienteId_('VE'), fecha: sumarDias_(hoyISO_(), -6), vence: sumarDias_(hoyISO_(), -1), cliente_id: corto.id, tipo: 'credito', total_cop: 800000, saldo: 800000, estado: 'abierta', numero: 'R-901', usuario: 'migracion' });
  }
}

/** Vuelve a cargar la demostración con la siembra incluida. */
async function conSiembra(t) {
  await t.page.route('**/JOTA_servidor.gs', async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()) + '\n;(' + siembra + ')();' }); });
  await t.page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await t.entrar('admin');
  await t.api('sembrarPruebaResumen');
}

const MARZO = 'finanzas/resumen?tipo=mes&desde=2025-03-01&hasta=2025-03-31', ABRIL = 'finanzas/resumen?tipo=mes&desde=2025-04-01&hasta=2025-04-30';

module.exports = async ({ abrir, assert, foto }) => {
  // ---------- Administrador en computador: el resumen ----------
  const t = await abrir({ rol: 'admin' }), p = t.page;
  await conSiembra(t);
  /** Texto de un elemento, en un solo renglón y con espacios normales. */
  const txt = async (sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  /** Número en pesos que se lee en pantalla: "−$ 1.200" → -1200 */
  const pesos = async (sel) => { const m = (await txt(sel)).match(/(−?)\$ ([\d.]+)/); return (m[1] ? -1 : 1) * Number(m[2].replace(/\./g, '')); };
  const valor = (id) => pesos('[data-id="' + id + '"] .rs-v');
  const neta = () => p.locator('[data-neta]').getAttribute('data-neta').then(Number);

  await t.ir('finanzas/resumen');
  assert.equal(await p.locator('.periodo [data-id="mes"]').getAttribute('aria-pressed'), 'true', 'abre en el mes en curso');
  assert.equal(await p.locator('.periodo-txt').innerText(), await p.evaluate(() => { const x = UI.rangoTxt(UI.rango('mes', U.hoyISO())); return x[0].toUpperCase() + x.slice(1); }));

  await t.ir(MARZO);
  assert.equal(await neta(), 740000);
  assert.match(await txt('[data-portada]'), /En marzo de 2025 ganó \$ 740\.000 ▲ \$ 540\.000 más que en febrero, cuando ganó \$ 200\.000\./);
  assert.match(await txt('[data-cifra="ventas"]'), /\$ 5\.600\.000 2 facturas y 2 equipos\. De contado \$ 3\.600\.000 y a crédito \$ 2\.000\.000\./);
  assert.equal(await pesos('[data-cifra="facturada"]'), 600000);
  assert.equal(await pesos('[data-cifra="realizada"]'), 900000);
  assert.match(await txt('.rs-compras'), /llegaron 2 equipos comprados por \$ 3\.000\.000\. A 1 le falta el costo\./);
  assert.match(await txt('[data-seccion="recaudo"]'), /\$ 6\.100\.000/);
  assert.deepEqual([await pesos('[data-medio="Efectivo"]'), await pesos('[data-medio="Bancolombia"]')], [3600000, 2500000]);
  // La cuenta, leída de la pantalla de arriba a abajo, suma exacto
  assert.deepEqual([await valor('realizada'), await valor('g-operativo'), await valor('g-financiero'), await valor('neta')], [900000, -150000, -10000, 740000]);
  assert.deepEqual([await valor('g-personal_socio'), await valor('g-inversion_local'), await valor('queda')], [-200000, -40000, 500000]);
  await p.click('[data-id="g-operativo"] summary');
  assert.match(await txt('[data-id="g-operativo"] .rs-sub'), /1 gasto \$ 150\.000/);
  // Lo que tiene menos lo que debe da el patrimonio. Lo pagado de más a un proveedor sale aparte, solo si hay
  const demas = (await p.locator('[data-id="demas"]').count()) ? await valor('demas') : 0;
  assert.equal(demas > 0, (await t.api('listarPorPagar')).a_favor.length > 0);
  const tiene = (await valor('caja')) + (await valor('cartera')) + (await valor('consignacion')) + (await valor('inventario')) + demas;
  // Lo abonado de equipos en consignación también se le debe al cliente: sale aparte y es lo mismo que dice Consignaciones
  const adelantos = (await p.locator('[data-id="anticipos"]').count()) ? await valor('anticipos') : 0;
  assert.equal(adelantos, (await t.api('getConsignaciones')).reduce((s, x) => s + x.abonado, 0));
  const debe = (await valor('porpagar')) + (await valor('deuda')) + (await valor('afavor')) + adelantos;
  assert.deepEqual([await valor('tiene'), await valor('debe'), await pesos('[data-id="patrimonio"] .rs-cifra-v')], [tiene, debe, tiene - debe]);
  // Lo que viene en camino se explica: la parte pagada ya salió de las cuentas y la que falta está en lo que debe
  assert.match(await txt('[data-seccion="hoy"]'), /Vienen en camino \d+ equipos? por \$ [\d.]+\. No están sumados en lo que tiene\. Lo que ya pagó de ellos salió de sus cuentas y lo que falta por pagar está en lo que debe\./);

  // Lo que pagaron de una factura sin costo no baja la ganancia sin avisar, aunque la factura sea de otro mes
  await t.ir(ABRIL);
  assert.match(await txt('[data-portada]'), /En abril de 2025 ganó \$ 0 Sin contar lo que ganó en \$ 500\.000 que le pagaron de facturas sin costo\. ▼ \$ 740\.000 menos que en marzo, cuando ganó \$ 740\.000\./);
  await t.ir('finanzas/resumen?tipo=mes&desde=2025-05-01&hasta=2025-05-31');
  assert.match(await txt('[data-portada]'), /En mayo de 2025 no hay ventas, abonos ni gastos/);
  await t.ir(ABRIL);
  assert.match(await txt('.rs-aviso:has-text("costo")'), /No se sabe cuánto ganó en 1 factura porque le falta el costo: son \$ 500\.000 de lo que le pagaron en estas fechas\./);
  assert.deepEqual([/Sin contar/.test(await txt('[data-cifra="facturada"]')), /Sin contar 1 factura sin costo\./.test(await txt('[data-cifra="realizada"]'))], [false, true]);
  await foto(t, 'pagado-sin-costo-pc');
  // Pagó en un mes y compró en el siguiente: la ganancia es del mes de la venta, y se dice por qué hay ganancia sin recaudo
  await t.ir('finanzas/resumen?tipo=mes&desde=2025-06-01&hasta=2025-06-30');
  assert.deepEqual([await neta(), /\$ 600\.000/.test(await txt('[data-seccion="recaudo"]')), /habían pagado antes/.test(await txt('[data-seccion="recaudo"]'))], [0, true, false]);
  await t.ir('finanzas/resumen?tipo=mes&desde=2025-07-01&hasta=2025-07-31');
  assert.equal(await neta(), 100000);
  assert.match(await txt('[data-seccion="recaudo"]'), /No entraron abonos ni ventas de contado\. Aparte hay \$ 600\.000 que los clientes habían pagado antes: cuentan en la ganancia, pero no entraron a las cuentas en estas fechas\./);
  await foto(t, 'pagado-antes-pc');
  await t.ir(MARZO);
  await p.click('[data-id="g-operativo"] summary');

  // Facturas sin costo: se ven, con el equipo al que le falta
  assert.match(await txt('.rs-aviso:has-text("costo")'), /No se sabe cuánto ganó en 1 factura porque le falta el costo: son \$ 2\.000\.000 de lo que vendió en estas fechas\. Esa ganancia no está sumada aquí\./);
  assert.equal(await p.locator('.rs-sin').count(), 0, 'en marzo no pagaron nada de ella: la ganancia de arriba está completa');
  assert.deepEqual([/Sin contar 1 factura sin costo\./.test(await txt('[data-cifra="facturada"]')), /Sin contar/.test(await txt('[data-cifra="realizada"]'))], [true, false], 'cada ganancia dice si le falta algo');
  await p.locator('.rs-aviso:has-text("costo") button').click();
  assert.match(await txt('dialog[open]'), /CLIENTE PRUEBA RESUMEN 12-mar-2025 · \$ 2\.000\.000.*MODELO PRUEBA RESUMEN 128GB AZUL IMEI 359900000000003/);
  await foto(t, 'sin-costo-pc');
  await p.keyboard.press('Escape');
  await p.waitForSelector('dialog[open]', { state: 'detached' });

  // Gráfica: con el teclado y con el ratón salen los valores de cada semana
  const lienzo = p.locator('[data-grafica="ventas"] .rs-lienzo'), globo = '[data-grafica="ventas"] .rs-globo';
  await lienzo.focus(); await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight');
  assert.equal(await txt(globo), 'Del 3 mar al 9 mar 2025 $ 3.600.000 Ventas $ 3.600.000 Recaudo');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator(globo).isVisible(), false);
  const caja = await lienzo.boundingBox();
  await p.mouse.move(caja.x + caja.width - 5, caja.y + 80);
  assert.match(await txt(globo), /^31-mar-2025 \$ 0 Ventas \$ 0 Recaudo$/);
  await p.mouse.move(5, 5);
  // Clientes y equipos, por ventas y por ganancia
  const mio = '[data-mejores="clientes"] [data-nombre="CLIENTE PRUEBA RESUMEN"]';
  assert.match(await txt(mio), /\$ 5\.600\.000 2 facturas · 2 equipos/);
  await p.click('[data-seccion="mejores"] .seg [data-id="utilidad"]');
  assert.match(await txt(mio), /\$ 600\.000 2 facturas · 2 equipos · 1 sin costo/);
  assert.match(await txt('[data-mejores="productos"] [data-nombre="MODELO PRUEBA RESUMEN 128GB"]'), /\$ 600\.000 2 unidades · 1 sin costo/);
  await foto(t, 'mes-pc');

  // Exportar: el libro lleva las mismas cifras, como números
  const [archivo] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar="resumen_negocio"]')]);
  assert.match(archivo.suggestedFilename(), /^JOTA_resumen_negocio_.*\.xlsx$/);
  const libro = require('node:fs').readFileSync(await archivo.path(), 'utf8');
  assert.match(libro, /Ganancia neta<\/t><\/is><\/c><c [^>]*><v>740000<\/v>|Ganancia neta[\s\S]{0,200}?<v>740000<\/v>/);

  // Al ponerle el costo desde la ventana y cerrarla, la ganancia queda sumada (2.000.000 − 1.700.000) y el aviso se va
  await p.locator('.rs-aviso:has-text("costo") button').click();
  await t.api('costearPruebaResumen');
  await p.locator('dialog[open]').getByRole('button', { name: 'Cerrar' }).click(); await t.quieto();
  assert.equal(await pesos('[data-cifra="facturada"]'), 900000);
  assert.equal(await p.locator('.rs-aviso:has-text("costo")').count(), 0);
  assert.equal(await neta(), 740000, 'lo realizado no cambia: esa factura no la han pagado');
  assert.equal(await p.locator('[data-id="g-operativo"]').getAttribute('open'), '', 'lo que estaba abierto sigue abierto');
  // Pagaron 500.000 de 2.000.000 en abril: con el costo puesto son 300.000 × 500/2.000 = 75.000. Antes se decía que faltaban (más abajo)
  await t.ir(ABRIL);
  assert.equal(await neta(), 75000);
  assert.equal(await p.locator('.rs-sin').count(), 0);
  await t.ir(MARZO); await p.locator('[data-id="g-operativo"] summary').click();

  // Tocar una semana de la tabla lleva a esas fechas; al salir y volver se conserva
  await p.click('[data-id="numeros"] summary');
  await p.locator('[data-id="numeros"] tbody tr', { hasText: 'Del 3 mar al 9 mar 2025' }).click();
  await t.quieto();
  assert.equal(await neta(), 600000);
  assert.match(await txt('[data-portada]'), /En la semana del 3 mar al 9 mar 2025 ganó \$ 600\.000/);
  assert.equal(await p.evaluate(() => location.hash), '#finanzas/resumen?tipo=semana&desde=2025-03-03&hasta=2025-03-09');
  await p.click('[data-id="cartera"]');
  await t.quieto();
  assert.match(await p.evaluate(() => location.hash), /^#cartera\/porcobrar/);
  await p.goBack(); await t.quieto();
  assert.equal(await neta(), 600000);

  // Tocar una cifra lleva a su detalle: esa pantalla abre en las mismas fechas y dice el mismo total que se tocó aquí
  const lleva = async (tocar, total) => {
    await t.ir(MARZO); await p.evaluate(() => document.querySelectorAll('.rs details').forEach((d) => { d.open = true; }));
    assert.ok((await txt('main')).includes(total), 'el resumen dice ' + total);
    await p.locator(tocar).first().click(); await t.quieto();
    assert.equal(await txt('.periodo-txt'), 'Marzo de 2025', tocar + ': no el mes en curso');
    assert.ok((await txt('main')).includes(total), tocar + ': el total de marzo es ' + total);
    return p.evaluate(() => { const [r, q] = location.hash.slice(1).split('?'); return [r, Object.fromEntries(new URLSearchParams(q))]; });
  };
  const fechas = { tipo: 'mes', desde: '2025-03-01', hasta: '2025-03-31' };
  assert.deepEqual(await lleva('[data-cifra="ventas"]', '$ 5.600.000'), ['ventas/facturas', fechas]);
  assert.deepEqual(await lleva('[data-cifra="realizada"]', '$ 6.100.000'), ['cartera/abonos', fechas]);
  assert.deepEqual(await lleva('[data-id="g-personal_socio"] .rs-enlace', '$ 200.000'), ['finanzas/gastos', Object.assign({ clase: 'personal_socio' }, fechas)]);
  assert.equal(await p.locator('main tbody tr').count(), 1);
  const banco = await lleva('[data-medio="Bancolombia"]', '$ 2.500.000');
  assert.deepEqual([banco[0], /^CU-\d+$/.test(banco[1].c), banco[1].tipo, banco[1].desde, banco[1].hasta], ['finanzas/bancos', true, fechas.tipo, fechas.desde, fechas.hasta]);
  assert.equal(await p.locator('main tbody tr').count(), 1);
  assert.match(await txt('main tbody tr'), /18-mar-2025 Abono de CLIENTE PRUEBA RESUMEN.*2\.500\.000/);
  // Fechas de la dirección: solo si existen y están en orden. Un solo día se dice como un día.
  const conDireccion = (q) => p.evaluate((x) => { const antes = location.hash; history.replaceState(null, '', '#finanzas/resumen?' + x); const v = UI.periodo({ tipo: 'mes' }).valor(); history.replaceState(null, '', antes); return [v.tipo, v.desde, v.hasta, v.texto]; }, q);
  assert.deepEqual(await conDireccion('desde=2025-03-03&hasta=2025-03-09'), ['semana', '2025-03-03', '2025-03-09', 'semana del 3 mar al 9 mar 2025']);
  assert.deepEqual(await conDireccion('desde=2025-03-05&hasta=2025-03-05'), ['periodo', '2025-03-05', '2025-03-05', 'el 5 mar 2025']);
  const enCurso = await p.evaluate(() => { const x = UI.rango('mes', U.hoyISO()); return ['mes', x.desde, x.hasta, UI.rangoTxt(x)]; });
  for (const q of ['', 'desde=2025-02-31&hasta=2025-03-31', 'desde=2025-03-31&hasta=2025-03-01', 'desde=2025-03-01', 'desde=<b>&hasta=x']) assert.deepEqual(await conDireccion(q), enCurso, q);

  // Con muchos clientes hay buscador, y lo escrito se conserva al pasar de ventas a ganancia
  await p.evaluate(() => {
    UI.olvidar();
    const buena = API.llamar;
    API.llamar = (x, d) => { API.llamar = buena; return buena.call(API, x, d).then((r) => { for (let i = 1; i <= 12; i++) r.mejores_clientes.push({ cliente_id: 'TE-X' + i, cliente: 'ÓTRO ' + i, facturas: 1, equipos: 1, total_cop: 1000 * i, utilidad: i === 12 ? null : 100 * (20 - i), sin_costo: 0 }); return r; }); };
  });
  await t.ir(MARZO);
  const nombres = () => p.locator('[data-mejores="clientes"] [data-nombre]').evaluateAll((l) => l.map((x) => x.getAttribute('data-nombre')));
  assert.equal((await nombres()).length, 5, 'los primeros 5 y "Ver más"');
  await p.getByPlaceholder('Buscar cliente…').fill('otro 1');
  await p.waitForFunction(() => document.querySelectorAll('[data-mejores="clientes"] [data-nombre]').length === 4);
  assert.deepEqual(await nombres(), ['ÓTRO 12', 'ÓTRO 11', 'ÓTRO 10', 'ÓTRO 1']);
  await p.click('[data-seccion="mejores"] .seg [data-id="utilidad"]');
  assert.deepEqual(await nombres(), ['ÓTRO 1', 'ÓTRO 10', 'ÓTRO 11', 'ÓTRO 12'], 'el que no tiene ganancia conocida va de último');
  await p.evaluate(() => UI.olvidar());

  // Año: dice desde cuándo cuenta. Anterior y siguiente mueven el periodo. Fechas a mano.
  await t.ir(MARZO);
  await p.click('.periodo [data-id="anio"]'); await t.quieto();
  assert.equal(await neta(), 1115000, 'febrero 200.000, marzo 740.000, abril 75.000 y julio 100.000');
  assert.doesNotMatch(await txt('[data-seccion="recaudo"]'), /habían pagado antes/, 'en el año entero, lo de junio sí está en el recaudo');
  assert.match(await txt('.rs-avisos'), /Cuenta desde el 20 de enero de 2025, la fecha de los saldos iniciales/);
  await foto(t, 'anio-pc');
  await t.ir(MARZO);
  await p.getByRole('button', { name: 'Anterior', exact: true }).click(); await t.quieto();
  assert.equal(await neta(), 200000);
  await p.getByRole('button', { name: 'Anterior', exact: true }).click(); await t.quieto();
  assert.match(await txt('[data-portada]'), /En enero de 2025 no hay ventas, abonos ni gastos/);
  await p.click('.periodo [data-id="periodo"]');
  await p.getByLabel('Hasta').fill('2025-03-18'); await p.getByLabel('Desde').fill('2025-03-12'); await t.quieto();
  assert.match(await txt('[data-portada]'), /Del 12 mar al 18 mar 2025 ganó \$ 300\.000 ▼ \$ 300\.000 menos que en los 7 días anteriores, cuando ganó \$ 600\.000/);
  assert.equal(await p.getByRole('button', { name: 'Anterior', exact: true }).count(), 0, 'con fechas a mano no hay anterior ni siguiente');
  // Escrita con el teclado: una sola consulta y sin dañar la otra fecha (3 de marzo se escribe igual con el día o el mes primero)
  await p.evaluate(() => { window.pedidos = 0; window.buena = API.llamar; API.llamar = function (a) { if (a === 'getResumen') window.pedidos++; return window.buena.apply(API, arguments); }; });
  await p.getByLabel('Hasta').fill('2025-03-31'); await p.getByLabel('Desde').fill('2025-03-01'); await t.quieto();
  await p.getByLabel('Hasta').focus(); await p.keyboard.type('03032025', { delay: 40 });
  await p.waitForFunction(() => document.querySelector('.periodo-txt').textContent === 'Del 1 mar al 3 mar 2025'); await t.quieto();
  assert.deepEqual([await p.getByLabel('Desde').inputValue(), await p.getByLabel('Hasta').inputValue(), await p.evaluate(() => { API.llamar = window.buena; return window.pedidos; })], ['2025-03-01', '2025-03-03', 3]);
  // Al revés: la otra fecha sigue a la que se cambió
  await p.getByLabel('Desde').fill('2025-03-12'); await p.getByLabel('Hasta').fill('2025-03-18'); await t.quieto();
  assert.equal(await p.locator('.periodo-txt').innerText(), 'Del 12 mar al 18 mar 2025');
  // Si falla la red, se dice y se puede repetir
  await p.evaluate(() => { const buena = API.llamar; API.llamar = () => { API.llamar = buena; return Promise.reject(new API.ApiError('RED', 'Sin conexión con el servidor. Revise el internet e intente de nuevo.')); }; });
  await p.getByLabel('Hasta').fill('2025-03-19'); await t.quieto();
  assert.match(await txt('[data-resumen-negocio]'), /Sin conexión con el servidor/);
  await p.getByRole('button', { name: 'Intentar de nuevo' }).click(); await t.quieto();
  assert.equal(await neta(), 300000);

  // ---------- Administrador: inicio ----------
  await t.ir('inicio/resumen');
  const ini = await t.api('getInicio'), mes = await t.api('getResumen', { tipo: 'mes' });
  const filaMes = (texto) => p.locator('[data-seccion="negocio"] tbody tr', { hasText: texto }).locator('td').nth(2).innerText().then((x) => Number(x.match(/\$ ([\d.]+)/)[1].replace(/\./g, '')) * (/−/.test(x) ? -1 : 1));
  assert.deepEqual([await filaMes('Ventas'), await filaMes('Ganancia realizada'), await filaMes('Recaudo')], [ini.negocio.mes.ventas_cop, mes.utilidad_realizada, mes.recaudo.total_cop], 'inicio y resumen dicen lo mismo del mes');
  // Inicio cuenta en amarillo a los mismos clientes que Cartera
  const amarillos = await p.evaluate(() => API.llamar('getCartera', {}).then((l) => l.filter((c) => UI.semaforo(c.semaforo, UI.atraso(c.facturas)).color === 'amarillo').map((c) => c.nombre)));
  assert.ok(amarillos.includes('CLIENTE PLAZO RESUMEN') && amarillos.length > 1, 'el del plazo vencido también: ' + amarillos);
  assert.ok(ini.alertas.some((x) => x.texto === amarillos.length + ' clientes en amarillo'), 'inicio dice los mismos ' + amarillos.length);
  for (const [fila, llave] of [['Ganancia facturada', 'sin_costo'], ['Ganancia realizada', 'pagadas_sin_costo']]) {
    assert.equal(/sin contar \d+ facturas? sin costo/.test(await txt('[data-seccion="negocio"] tbody tr:has-text("' + fila + '")')), ini.negocio.mes[llave] + ini.negocio.hoy[llave] > 0, 'avisa si la ganancia no incluye todas las facturas: ' + fila);
  }
  assert.deepEqual(await p.locator('[data-acceso]').evaluateAll((l) => l.map((x) => x.getAttribute('data-acceso')).filter((x) => ['abono', 'recibir', 'trasladar', 'entregar', 'gasto'].includes(x))), ['abono', 'recibir', 'trasladar', 'entregar', 'gasto']);
  assert.equal(await p.locator('[data-seccion="tasa"]').count(), 1);
  await foto(t, 'inicio-pc');
  // La tarjeta de la tasa sigue ahí; al fijarla, la pantalla se refresca en su sitio
  await p.click('[data-tasa="manual"]');
  await p.getByLabel('Pesos por 1 USDT').fill('3.700'); // con el punto de los miles, como se escribe
  await p.getByRole('button', { name: 'Guardar tasa' }).click();
  await p.waitForFunction(() => /\$ 3\.700/.test(document.querySelector('[data-seccion="tasa"]').innerText));
  assert.equal((await t.api('getTasa')).valor, 3700);
  // Las alertas llevan a resolverlas
  await t.ir('inicio/alertas');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'alertas');
  await p.click('[data-accion="ocultar"]'); // lo que ya dice la tarjeta "Puesta al día" no se repite en las alertas; escondida, vuelve a salir
  await p.locator('.rs-alerta', { hasText: 'sin costo cargado' }).click();
  assert.match(await txt('dialog[open]'), /MODELO PRUEBA RESUMEN 128GB AZUL IMEI 359900000000004/);
  await p.click('dialog[open] [data-accion="costos"]'); await t.quieto(); // a varios de una vez, sin abrir ficha por ficha
  assert.equal(await p.evaluate(() => location.hash), '#inventario/productos?ver=sincosto');
  assert.match(await txt('main'), /MODELO PRUEBA RESUMEN 128GB AZUL.*Costo/);
  // Si hay más de los que caben, lo dice (el servidor manda los primeros 100)
  await p.evaluate(() => { const buena = API.llamar; API.llamar = (a, d) => { API.llamar = buena; return buena.call(API, a, d).then((r) => { r.alertas.forEach((x) => { if (x.equipos) x.total = 1240; }); return r; }); }; });
  await t.ir('inicio/alertas?otra=1'); // aquí salen todas; en Inicio, solo las primeras
  await p.locator('.rs-alerta', { hasText: 'sin costo cargado' }).click();
  assert.match(await txt('dialog[open]'), /Aquí salen \d+ de 1\.240\. Al resolver estos casos aparecen los que faltan\./);
  await p.keyboard.press('Escape');
  await p.locator('.rs-alerta', { hasText: 'con fecha por confirmar' }).click();
  assert.match(await txt('dialog[open]'), /Factura R-900 · CLIENTE PRUEBA RESUMEN Sin fecha/);
  // Lo que se arregla se ve en la lista sin cerrarla: con muchas facturas, si no, no se sabe por cuál va
  const arriba = p.locator('dialog[open]').last(), la900 = p.locator('dialog[open] [data-factura="R-900"]');
  await la900.click();
  await arriba.getByRole('button', { name: 'Editar' }).click();
  await arriba.locator('input[type=date]').first().fill('2026-12-01');
  await arriba.getByRole('button', { name: 'Guardar' }).click();
  await p.waitForFunction(() => /1-dic-2026/.test(document.querySelector('dialog[open] [data-factura="R-900"]').innerText));
  assert.match((await la900.innerText()).replace(/\s+/g, ' '), /Factura R-900 · CLIENTE PRUEBA RESUMEN 1-dic-2026 · \$ [\d.]+ .*Listo/);
  await arriba.getByRole('button', { name: 'Cerrar' }).click();
  await p.keyboard.press('Escape'); await t.quieto();
  await p.locator('.rs-alerta', { hasText: 'con fecha por confirmar' }).click();
  assert.doesNotMatch(await txt('dialog[open]'), /R-900/, 'al volver a abrir ya no está');
  await p.keyboard.press('Escape');
  // Soportes sin enviar: se abre cada documento para enviarlo y marcarlo; si es uno solo, de una vez. Los documentos son los de verdad.
  const deMarzo = () => t.api('listarVentas', { desde: '2025-03-01', hasta: '2025-03-31' }).then((r) => r.ventas);
  const [v1, v2] = await deMarzo(), [ab] = (await t.api('listarAbonos', { desde: '2025-04-01', hasta: '2025-04-30' })).abonos;
  await p.evaluate((l) => {
    window.buena = API.llamar;
    API.llamar = (x, d) => window.buena.call(API, x, d).then((r) => { if (x === 'getInicio') r.alertas = l; return r; });
  }, [
    { nivel: 'info', texto: '2 facturas sin soporte enviado al cliente', total: 2, soportes: [v1, v2].map((v) => ({ tipo: 'remision', id: v.id, titulo: 'Factura ' + v.numero, fecha: v.fecha, cliente: v.cliente })) },
    { nivel: 'info', texto: '1 abono sin recibo enviado al cliente', total: 1, soportes: [{ tipo: 'recibo', id: ab.id, titulo: 'Abono', fecha: ab.fecha, cliente: ab.cliente }] }
  ]);
  await t.ir('inicio/alertas?soportes=1');
  await p.locator('.rs-alerta', { hasText: '2 facturas' }).click();
  assert.match(await txt('dialog[open]'), /^Facturas sin soporte enviado al cliente .*CLIENTE PRUEBA RESUMEN \d+-mar-2025 › Factura .*CLIENTE PRUEBA RESUMEN \d+-mar-2025 ›$/);
  await p.click('[data-soporte="' + v2.id + '"]'); await t.quieto();
  const doc = p.locator('dialog[open]').last();
  assert.match(await doc.innerText(), new RegExp('Remisión N\\.º ' + v2.numero));
  await doc.getByRole('checkbox').first().click(); await t.quieto();
  await p.keyboard.press('Escape');
  assert.deepEqual([/✓ Enviado/.test(await txt('[data-soporte="' + v2.id + '"]')), /✓ Enviado/.test(await txt('[data-soporte="' + v1.id + '"]'))], [true, false]);
  assert.deepEqual((await deMarzo()).map((v) => [v.id, v.soporte_enviado]), [[v1.id, false], [v2.id, true]]);
  await p.keyboard.press('Escape'); await t.quieto();
  await p.locator('.rs-alerta', { hasText: '1 abono' }).click(); await t.quieto();
  assert.equal(await p.locator('dialog[open]').count(), 1, 'si es uno solo se abre de una vez');
  assert.match(await txt('dialog[open]'), /RECIBO/i);
  await p.keyboard.press('Escape');
  await p.evaluate(() => { API.llamar = window.buena; });
  await t.ir('inicio/resumen');
  await p.locator('.rs-kpi', { hasText: 'Cartera por cobrar' }).click(); await t.quieto();
  assert.match(await p.evaluate(() => location.hash), /^#cartera\/porcobrar/);

  // ---------- Administrador en celular ----------
  const m = await abrir({ rol: 'admin', movil: true });
  /** Lo que se toca y mide menos de 40 px de alto. */
  const chicos = () => m.page.locator('.rs button:visible, .rs summary:visible, .rs-filtro button:visible, .rs-accesos button:visible').evaluateAll((l) => l.filter((x) => x.getBoundingClientRect().height < 40).map((x) => x.innerText));
  assert.deepEqual(await chicos(), [], 'en inicio, todo lo que se toca mide 40 px o más');
  await foto(m, 'inicio-movil');
  /** De arriba a abajo, en qué orden quedan las partes del inicio. */
  const orden = (pag, partes) => pag.evaluate((l) => l.map((s) => [s, document.querySelector(s).getBoundingClientRect().top]).sort((a, b) => a[1] - b[1]).map((x) => x[0]), partes);
  assert.deepEqual(await orden(m.page, ['[data-seccion="tasa"]', '.rs-kpi', '[data-seccion="negocio"]', '#alertas', '.rs-accesos']), ['.rs-accesos', '#alertas', '[data-seccion="negocio"]', '.rs-kpi', '[data-seccion="tasa"]'], 'lo que hay que hacer hoy, antes que las cifras');
  assert.equal(await m.desborda(), false, 'inicio no se sale a lo ancho');
  const [hoy, antes] = await m.page.evaluate(() => [U.hoyISO(), UI.masDias(U.hoyISO(), -29)]);
  await m.ir('finanzas/resumen?tipo=periodo&desde=' + antes + '&hasta=' + hoy); // aquí siempre hay ventas de la demostración
  const g = m.page.locator('[data-grafica="ventas"] .rs-lienzo');
  await g.scrollIntoViewIfNeeded();
  const b = await g.boundingBox();
  await m.page.touchscreen.tap(b.x + b.width * 0.6, b.y + 90);
  const globoM = m.page.locator('[data-grafica="ventas"] .rs-globo');
  assert.match(await globoM.innerText(), /\$ [\d.]+\s*Ventas/);
  await foto(m, 'fechas-movil');
  assert.equal(await globoM.isVisible(), true, 'sigue abierto mientras no se toque otra cosa');
  await m.page.locator('[data-seccion="serie"] h2').tap();
  assert.equal(await globoM.isVisible(), false, 'se cierra al tocar en otra parte');
  await m.page.evaluate(() => document.querySelectorAll('.rs details').forEach((d) => { d.open = true; }));
  assert.equal(await m.desborda(), false, 'el resumen no se sale a lo ancho, tampoco con todo abierto');
  assert.deepEqual(await chicos(), [], 'en el resumen, todo lo que se toca mide 40 px o más');

  // Al girar el celular la gráfica se vuelve a dibujar al ancho nuevo
  await m.page.setViewportSize({ width: 740, height: 390 });
  await m.page.waitForFunction(() => { const l = document.querySelector('[data-grafica="ventas"] .rs-lienzo'); return Math.abs(l.querySelector('svg').getAttribute('width') - l.clientWidth) < 2; });
  assert.equal(await m.desborda(), false);

  // ---------- Asistente, en celular y en computador ----------
  const a = await abrir({ rol: 'asistente', movil: true });
  for (const ancho of [390, 1280]) {
    await a.page.setViewportSize({ width: ancho, height: 860 });
    await a.ir('inicio/' + (ancho === 390 ? 'alertas' : 'resumen'));
    const accesos = await a.page.locator('[data-acceso]').evaluateAll((l) => l.map((x) => x.getAttribute('data-acceso')));
    assert.ok(accesos.includes('abono') && accesos.includes('entregar') && !accesos.includes('gasto'), 'sin botones que no puede usar');
    const visto = await a.page.locator('main').innerText();
    assert.doesNotMatch(visto, /Ganancia|Costo|a costo|sin costo|Por pagar|proveedor|saldos iniciales|Cómo va el negocio/i);
    assert.deepEqual((visto.match(/\$\s?[\d.,]+/g) || []).length, 1, 'lo único en pesos es la tasa del día');
    assert.match(visto, /Sus ventas de hoy/);
    if (ancho === 390) assert.deepEqual(await orden(a.page, ['.rs-kpi', '#alertas', '[data-seccion="tasa"]']), ['#alertas', '[data-seccion="tasa"]', '.rs-kpi'], 'al asistente también le sale primero lo de hoy');
    assert.equal(await a.desborda(), false);
    await foto(a, 'inicio-asistente-' + (ancho === 390 ? 'movil' : 'pc'));
  }
  await a.ir('finanzas/resumen');
  assert.match(await a.page.evaluate(() => location.hash), /^#inicio/, 'no puede abrir el resumen');
  assert.equal(await a.page.evaluate(() => API.llamar('getResumen', { tipo: 'mes' }).then(() => 'entró', (e) => e.code)), 'FORBIDDEN');
};
