'use strict';
/** Control › Revisar datos: "Todo cuadra", lo que alguien dañó en la hoja con su botón para abrirlo o arreglarlo, la alerta de Inicio y el Excel. */
module.exports = async ({ abrir, assert, foto }) => {
  /** Cambia celdas de la hoja a mano, como en Google, y vuelve a abrir la app. cambios: [[hoja, id, columna, valor]]; con valor null se borra la fila. */
  async function danar(t, cambios) {
    await t.page.evaluate((l) => {
      const e = JSON.parse(sessionStorage.getItem('jota_demo_estado'));
      l.forEach(([hoja, id, columna, valor]) => { const d = e.hojas[hoja], i = d.findIndex((f) => f[0] === id); if (i < 1) throw new Error('no está ' + id); if (valor === null) d.splice(i, 1); else d[i][d[0].indexOf(columna)] = valor; });
      sessionStorage.setItem('jota_demo_estado', JSON.stringify(e));
    }, cambios);
    await t.page.reload();
    await t.page.waitForSelector('.btn-jota');
    await t.quieto();
  }
  const listo = (t) => t.page.waitForSelector('main .rev-res.bien, main .rev-res.mal');
  /** Espera el resultado de una revisión nueva (la anterior sigue en pantalla mientras llega). */
  const dice = (t, texto) => t.page.waitForFunction((x) => { const r = document.querySelector('main .rev-res h2'); return !!r && r.textContent === x && !document.querySelector('.rev-espera'); }, texto);
  const item = (t, texto) => t.page.locator('main .rev-lista li', { hasText: texto });
  /** Toca Arreglar y devuelve lo que pregunta antes de guardar; confirma. */
  async function confirmar(t) {
    const d = t.page.locator('dialog[open]', { hasText: '¿Arreglar' }).last();
    await d.waitFor();
    const texto = await d.innerText();
    await d.getByRole('button', { name: 'Sí, continuar' }).click();
    return texto;
  }

  await Promise.all([celular(), computador()]);

  async function celular() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    await t.ir('control/revisar');
    assert.equal(await p.locator('main .rev-res').count(), 0, 'no revisa hasta que se lo piden');
    // mientras trabaja se nota, y el botón no se puede tocar dos veces
    await p.evaluate(() => { const real = API.llamar; API.llamar = function (a) { const x = arguments, y = this; return a === 'revisarDatos' ? new Promise((ok) => setTimeout(ok, 400)).then(() => real.apply(y, x)) : real.apply(y, x); }; });
    await p.locator('[data-revisar]').click();
    assert.match(await p.locator('main .rev-res').innerText(), /Revisando…\s+Tarda unos segundos\./);
    assert.ok(await p.locator('[data-revisar]').isDisabled());
    await listo(t);
    assert.match(await p.locator('main .rev-res').innerText(), /Todo cuadra\s+Se revisaron \d+ equipos, \d+ facturas, .* y \d+ movimientos de caja\.\s+\d+-\w{3}-\d{4} \d\d:\d\d$/);
    assert.equal(await p.locator('[data-revisar]').innerText(), 'Revisar ahora');
    assert.equal(await t.desborda(), false);
    await foto(t, 'cel-cuadra');

    // lo que alguien daña en la hoja
    const equipo = (await t.api('listarEquipos', {})).find((e) => e.estado === 'disponible'), factura = (await t.api('listarVentas', { estado: 'abierta' })).ventas.find((v) => v.origen !== 'migracion' && v.detalle.length && v.total_cop > v.saldo);
    await danar(t, [['equipos', equipo.id, 'estado', 'consignado'], ['ventas', factura.id, 'saldo', 12345]]);
    await t.ir('control/revisar');
    await p.locator('[data-revisar]').click();
    await dice(t, 'Hay 2 cosas por revisar');
    assert.deepEqual(await p.locator('main [data-grupo]').evaluateAll((l) => l.map((x) => x.querySelector('h2').textContent)), ['Facturas y abonos (1)', 'Equipos (1)']);
    assert.equal(await t.desborda(), false);
    for (const b of await p.locator('main .rev-lista button').all()) { const c = await b.boundingBox(); assert.ok(c.height >= 40 && c.width >= 40, 'botones para el dedo'); }
    await foto(t, 'cel-lista');

    // sale en Inicio, y desde allí se llega revisando de una vez
    await t.ir('inicio/tablero');
    const alerta = p.locator('main button, main a').filter({ hasText: 'Hay 2 datos que no cuadran' }).first();
    await alerta.waitFor();
    await foto(t, 'cel-inicio');
    await alerta.click();
    await dice(t, 'Hay 2 cosas por revisar');

    // Abrir: la factura en su ventana
    await item(t, factura.numero).getByRole('button', { name: /^Abrir/ }).click();
    await p.locator('dialog[open]', { hasText: factura.numero }).waitFor();
    await p.locator('dialog[open]').getByRole('button', { name: /Cerrar/ }).first().click();

    // Arreglar la factura: dice exactamente qué cambia; si no se confirma no se guarda nada
    await item(t, factura.numero).getByRole('button', { name: /^Arreglar/ }).click();
    const d = p.locator('dialog[open]', { hasText: '¿Arreglarla?' });
    await d.waitFor();
    assert.match(await d.innerText(), /va a quedar así: faltan por pagar \$[\d.]+ \(hoy dice \$12\.345\)/);
    await foto(t, 'cel-confirmar');
    await d.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal((await t.api('getVenta', { id: factura.id })).saldo, 12345);
    await item(t, factura.numero).getByRole('button', { name: /^Arreglar/ }).click();
    await confirmar(t);
    await dice(t, 'Hay 1 cosa por revisar');
    assert.equal((await t.api('getVenta', { id: factura.id })).saldo, factura.saldo);

    // El equipo pide en qué bodega está; sugiere donde aparecía
    await item(t, 'aparece en consignación').getByRole('button', { name: /^Arreglar/ }).click();
    const f = p.locator('dialog[open]');
    await p.waitForFunction(() => { const s = document.querySelector('dialog[open] select'); return s && s.options.length > 1; });
    assert.equal(await f.locator('select').evaluate((s) => s.selectedOptions[0].textContent), equipo.bodega);
    assert.ok(!(await f.locator('select').innerText()).includes('CONSIGNACI'), 'solo bodegas propias');
    await foto(t, 'cel-bodega');
    await f.locator('select').selectOption('');
    await f.getByRole('button', { name: 'Arreglar', exact: true }).click();
    assert.match(await f.locator('.mensajes').innerText(), /Elija en qué bodega está el equipo\./);
    await f.locator('select').selectOption({ label: equipo.bodega });
    await f.getByRole('button', { name: 'Arreglar', exact: true }).click();
    assert.match(await confirmar(t), /hoy aparece en consignación y va a quedar disponible en /);
    await dice(t, 'Todo cuadra');
    assert.equal((await t.api('getEquipo', { id: equipo.id })).equipo.estado, 'disponible');
    await t.ir('inicio/tablero');
    assert.equal(await p.locator('main').getByText('no cuadra').count(), 0, 'la alerta se quita sola');
  }

  async function computador() {
    const t = await abrir({ rol: 'admin' }), p = t.page;
    await t.ir('control/revisar');
    const hojas = await p.evaluate(() => { const e = JSON.parse(sessionStorage.getItem('jota_demo_estado')).hojas, o = {}; for (const k in e) o[k] = e[k].slice(1).map((f) => Object.fromEntries(e[k][0].map((c, i) => [c, f[i]]))); return o; });
    const abono = hojas.abonos.find((a) => a.creado && a.cuenta_id && !a.anulado), mov = hojas.movimientos_caja.find((m) => m.ref_tipo === 'abonos' && m.ref_id === abono.id && m.tipo === 'abono');
    const gasto = hojas.gastos.find((g) => g.creado && g.cuenta_id && !g.anulado && g.origen !== 'gmf'), libres = hojas.equipos.filter((e) => e.estado === 'disponible' && e.imei), entrega = hojas.consignaciones.find((c) => c.estado === 'en_consignacion');
    await danar(t, [['movimientos_caja', mov.id, '', null], ['gastos', gasto.id, 'valor', '1.2 millones'], ['equipos', libres[1].id, 'imei', libres[0].imei], ['consignaciones', entrega.id, 'estado', 'en la calle']]);
    // con la dirección de la alerta revisa sin tocar nada
    await t.ir('control/revisar?ya=1');
    await listo(t);
    const texto = await p.locator('main').innerText();
    for (const x of [/no quedó en la caja: .+ sale con .+ de menos\./, /tiene un número escrito como texto: "1\.2 millones"/, /tiene el mismo IMEI que/, /tiene un estado que la app no conoce: "en la calle"/, /En la hoja, pestaña "gastos", fila \d+, columna "valor": escriba solo el número/]) assert.match(texto, x);
    assert.doesNotMatch(texto, /undefined|null|NaN|\b[A-Z]{2}-\d{6}\b/);
    assert.equal(await t.desborda(), false);
    await foto(t, 'pc-lista');

    // el Excel trae lo mismo que la pantalla
    const n = await p.locator('main .rev-lista li').count();
    const [bajado] = await Promise.all([p.waitForEvent('download'), p.locator('main [data-exportar]').click()]);
    assert.match(bajado.suggestedFilename(), /^JOTA_revision_\d{4}-\d\d-\d\d\.xlsx$/);
    const b = require('node:fs').readFileSync(await bajado.path(), 'utf8');
    assert.equal((b.match(/<row /g) || []).length, n + 1, 'una fila por cada cosa, y los títulos');

    // Abrir lleva a cada sitio
    await item(t, 'tiene el mismo IMEI').getByRole('button', { name: /^Abrir/ }).click();
    await p.locator('dialog[open].eqp-ficha').waitFor();
    await p.keyboard.press('Escape');
    await item(t, 'en la calle').getByRole('button', { name: /^Abrir/ }).click();
    await t.quieto();
    assert.match(await p.evaluate(() => location.hash), /^#cartera\/consignacion\?t=TE-/);
    await p.goBack();
    await listo(t);

    // el abono vuelve a quedar en la caja
    const caja = async () => (await t.api('listarCuentas', {})).cuentas.find((c) => c.id === mov.cuenta_id).saldo, antes = await caja();
    await item(t, 'no quedó en la caja').getByRole('button', { name: /^Arreglar/ }).click();
    assert.match(await confirmar(t), /queda en la caja con fecha .+: entran .+\. ¿Arreglarlo\?/);
    await p.waitForFunction(() => !/no quedó en la caja/.test(document.querySelector('main').innerText));
    assert.equal(await caja(), antes + mov.monto);
    assert.match(await p.locator('main .mensajes').first().innerText(), /Arreglado/);
    // si se cae el internet lo dice y no borra lo que ya había
    await p.evaluate(() => { API.llamar = () => Promise.reject(new Error('No hay conexión.')); });
    await p.locator('[data-revisar]').click();
    await p.locator('main .aviso.error', { hasText: 'No hay conexión.' }).waitFor();
    assert.ok(await p.locator('main .rev-lista li').count() > 0);
    assert.ok(await p.locator('[data-revisar]').isEnabled());

    // el asistente no la ve ni con la dirección
    const a = await abrir({ rol: 'asistente' });
    await a.ir('control/revisar?ya=1');
    assert.doesNotMatch(await a.page.locator('main').innerText(), /Revisar datos|Revisar ahora/);
  }
};
