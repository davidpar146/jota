'use strict';
/**
 * Cobros con memoria y cupo de crédito, de punta a punta. Con los datos de demo/62_cobros.js:
 * CLIENTE ALFA no cumplió, CLIENTE DELTA prometió para hoy y CLIENTE BETA no tiene nada anotado ni cupo.
 * WhatsApp no se abre: queda un registro de lo que se iba a mandar.
 */
const ALFA = 'TE-000002', BETA = 'TE-000003', DELTA = 'TE-000005', LIBRE = 'EQ-000002';
const plata = (n) => '$ ' + Math.round(n).toLocaleString('es-CO');
const junto = (s) => String(s).replace(/\s+/g, ' ').trim();
/** Repite la comprobación hasta que pase (máximo 6 s). */
async function cuando(fn) { const fin = Date.now() + 6000; for (;;) { try { return await fn(); } catch (e) { if (Date.now() > fin) throw e; await new Promise((r) => setTimeout(r, 40)); } } }

module.exports = async ({ abrir, assert, foto }) => {
  async function entrar(rol, movil) {
    const t = await abrir({ rol, movil }), p = t.page;
    p.setDefaultTimeout(10000);
    await p.evaluate(() => { window.abiertos = []; window.open = (u) => { abiertos.push(decodeURIComponent(u)); return null; }; });
    return Object.assign(t, {
      p, v: p.locator('dialog[open]').last(), fila: (nombre) => p.locator('.cart-cobrar tbody tr', { hasText: nombre }),
      lee: async (loc) => junto(await loc.innerText()),
      dice: (loc, ...textos) => cuando(async () => { const x = junto(await loc.innerText({ timeout: 1000 })); textos.forEach((y) => assert.ok(y instanceof RegExp ? y.test(x) : x.includes(y), `falta "${y}" en: ${x.slice(0, 600)}`)); return x; }),
      cuantos: (loc, n, que) => cuando(async () => assert.equal(await loc.count(), n, que)),
      cobros: async (id) => (await t.api('getEstadoCuenta', { cliente_id: id })).cobros,
      hoy: () => p.evaluate(() => U.hoyISO()), masDias: (n) => p.evaluate((d) => UI.masDias(U.hoyISO(), d), n),
      async sano(zona) {
        assert.equal(await t.desborda(), false, 'se sale a lo ancho');
        for (const b of await p.locator(zona + ' button:visible').all()) { const c = await b.boundingBox(); assert.ok(c.height >= 40, `"${junto(await b.innerText())}" mide ${c.height} px`); }
      },
      async elegir(nombre) { await p.getByRole('combobox', { name: 'Cliente' }).fill(nombre); await p.getByRole('option', { name: new RegExp(nombre) }).click(); }
    });
  }

  // ---------- el asistente en el celular: Inicio → a quién cobrarle → cobrar → anotar → abono ----------
  async function cobrar() {
    const t = await entrar('asistente', true), p = t.p;
    await t.ir('inicio');
    await t.dice(p.locator('#app'), 'CLIENTE ALFA no cumplió lo que prometió pagar', 'CLIENTE DELTA prometió pagar hoy');
    await p.getByText('CLIENTE DELTA prometió pagar hoy').click(); await t.quieto();
    assert.match(p.url(), /cartera\/porcobrar\?cobro=hoy$/, 'la alerta lleva a la lista ya filtrada');
    await t.cuantos(p.locator('.cart-cobrar tbody tr'), 1);
    await t.dice(t.fila('CLIENTE DELTA'), 'Último cobro hace 2 días', 'Prometió pagar hoy ($ 2.000.000)');
    await p.locator('[data-cobro="incumplidas"]').click();
    const promesa = (await t.cobros(ALFA)).find((c) => c.promesa_fecha).promesa_fecha, dia = Number(promesa.slice(8));
    await t.dice(t.fila('CLIENTE ALFA'), 'Último cobro ayer', new RegExp(`No cumplió lo del ${dia} [a-z]{3} \\(\\$ 5\\.000\\.000\\)`));
    assert.match(p.url(), /cobro=incumplidas$/, 'al volver atrás sigue el mismo filtro');
    await p.locator('[data-cobro="incumplidas"]').click(); await t.cuantos(p.locator('.cart-cobrar tbody tr'), 3, 'otro toque quita el filtro');
    await t.sano('.cart-cobrar'); await foto(t, 'lista-cel');

    // lo que se manda por WhatsApp queda anotado solo, una vez al día
    const beta = t.fila('CLIENTE BETA');
    assert.doesNotMatch(await t.lee(beta), /cobro ayer|Último cobro/);
    // (sin red, WhatsApp se abre igual y se dice que no quedó anotado; al mandarlo otra vez queda, y ese aviso se quita)
    await p.evaluate(() => { const real = JotaMock.handle; let n = 0; JotaMock.handle = (c) => (c.action === 'anotarCobro' && n++ < 2 ? Promise.resolve({ ok: false, code: 'RED', error: 'Sin conexión con el servidor.' }) : real.call(JotaMock, c)); });
    await beta.getByRole('button', { name: 'Cobrar por WhatsApp' }).click();
    await t.dice(p.locator('#app'), 'No quedó anotado que hoy le cobró por WhatsApp. Sin conexión');
    await beta.getByRole('button', { name: 'Cobrar por WhatsApp' }).click();
    await t.dice(beta, 'Último cobro hoy');
    assert.equal(await p.getByText('No quedó anotado').count(), 0, 'ya quedó: ese aviso no se queda arriba');
    await beta.getByRole('button', { name: 'Cobrar por WhatsApp' }).click(); await t.quieto();
    assert.equal(await p.evaluate(() => abiertos.length), 3, 'WhatsApp se abre todas las veces');
    assert.deepEqual((await t.cobros(BETA)).map((c) => [c.como, c.usuario]), [['whatsapp', 'Asistente']]);

    // lo que contestó: primero sin la fecha, que se reclama, y después bien
    await beta.getByRole('button', { name: /^Anotar/ }).click();
    await t.v.getByLabel('Qué contestó').fill('Consigna mañana en la tarde');
    await t.v.locator('.num-caja input').fill('1000000');
    await t.v.getByRole('button', { name: 'Guardar' }).click();
    await t.dice(t.v, 'Diga para qué día prometió pagar.');
    await foto(t, 'anotar-cel');
    const manana = await t.masDias(1);
    await t.v.getByLabel('Prometió pagar el').fill(manana);
    await t.v.getByRole('button', { name: 'Guardar' }).click();
    await t.cuantos(p.locator('dialog[open]'), 0);
    await t.dice(beta, 'Último cobro hoy', new RegExp(`Prometió pagar el ${Number(manana.slice(8))} [a-z]{3}`), '($ 1.000.000)');
    await beta.getByRole('button', { name: 'Cobrar por WhatsApp' }).click();
    const msg = await p.evaluate(() => abiertos.pop());
    assert.doesNotMatch(msg, /prometi|Consigna mañana|Último cobro/i, 'al cliente no le llega lo que se anotó');

    // con lo que abona, cumple sola
    await t.api('registrarAbono', { cliente_id: BETA, medio_id: (await t.api('mediosPago')).find((m) => m.nombre === 'Efectivo').medio_id, monto: 1000000 });
    await t.ir('cartera/estado?t=' + BETA);
    await t.dice(p.locator('.cobro-lista'), 'Llamada · Asistente', 'Consigna mañana en la tarde', 'Prometió $ 1.000.000 para el', 'Cumplió');
    assert.doesNotMatch(await t.lee(p.locator('.cart-cliente')), /Prometió|No cumplió/);

    // en el estado de cuenta: cada quien corrige lo suyo
    await t.ir('cartera/estado?t=' + ALFA);
    await t.dice(p.locator('.cart-cliente'), 'Último cobro ayer', 'No cumplió lo del');
    const ren = p.locator('.cobro-ren');
    await t.cuantos(ren, 3); assert.equal(await ren.first().getByRole('button').count(), 0, 'lo que anotó el administrador no lo cambia el asistente');
    await ren.last().getByRole('button', { name: /^Corregir/ }).click();
    await t.v.getByLabel('Prometió pagar el').fill(await t.hoy()); await t.v.locator('.num-caja input').fill('4000000');
    await t.v.getByRole('button', { name: 'Guardar' }).click();
    await t.dice(p.locator('.cart-cliente'), 'Prometió pagar hoy ($ 4.000.000)');
    await t.sano('.cobro-lista'); await t.sano('.cart-cliente'); await foto(t, 'estado-cel');
    await ren.last().getByRole('button', { name: /^Anular/ }).click();
    await t.v.getByRole('button', { name: 'Anular', exact: true }).click();
    await t.cuantos(ren, 2); assert.doesNotMatch(await t.lee(p.locator('.cart-cliente')), /Prometió/);
  }

  // ---------- el administrador en el computador: el cupo, la ficha, el documento y la venta ----------
  async function cupo() {
    const t = await entrar('admin', false), p = t.p, c = (await t.api('getCartera')).find((x) => x.tercero_id === DELTA);
    // el estado de cuenta que se envía queda anotado, pero no lleva nada de los cobros
    await t.ir('cartera/estado?t=' + DELTA);
    await p.locator('.cart-cliente [data-accion="enviar"]').click();
    await t.v.getByRole('button', { name: /Enviar por WhatsApp/ }).click();
    await cuando(async () => assert.equal(await p.evaluate(() => abiertos.length), 1));
    const doc = await t.lee(t.v) + (await p.evaluate(() => abiertos[0]));
    assert.doesNotMatch(doc.replace(/estado de cuenta/gi, ''), /prometi|abra el banco|cupo|último cobro/i);
    await t.v.getByRole('button', { name: 'Cerrar' }).first().click();
    await t.dice(p.locator('.cart-cliente'), 'Último cobro hoy', 'Prometió pagar hoy ($ 2.000.000)');
    assert.equal((await t.cobros(DELTA)).length, 3);
    await foto(t, 'estado');

    // la ficha dice cuánto lleva usado y cuánto le queda; al cambiarlo, cambia
    const ficha = p.locator('.cli-kpis .kpi', { hasText: 'Cupo de crédito' });
    await t.ir('ventas/clientes?t=' + DELTA);
    await t.dice(ficha, '$ 15.000.000', 'Lleva usado ' + plata(c.saldo), 'le quedan ' + plata(15000000 - c.saldo));
    await t.dice(p.locator('.cli-kpis .kpi', { hasText: 'En consignación' }), 'No cuenta en el cupo.');
    await p.locator('[data-accion="editar"]').click();
    const campo = t.v.locator('.campo', { hasText: 'Cupo de crédito' }).locator('input');
    assert.equal(await campo.inputValue(), '15.000.000');
    await campo.fill(''); await campo.pressSequentially('11000000'); await t.v.getByRole('button', { name: 'Guardar' }).click();
    await t.dice(ficha, '$ 11.000.000', 'le quedan ' + plata(11000000 - c.saldo)); await foto(t, 'ficha');

    // al venderle a crédito se ve el cupo y, si se pasa, pregunta con las cifras
    await t.ir('ventas/nueva'); await t.elegir('CLIENTE DELTA');
    await t.dice(p.locator('.vta-cliente'), 'Debe ' + plata(c.saldo), 'Cupo $ 11.000.000 · le quedan ' + plata(11000000 - c.saldo));
    const antes = (await t.api('listarVentas', { cliente_id: DELTA })).ventas.length, q = (await t.api('cotizar', { cliente_id: DELTA, equipos: [LIBRE] })).equipos[0], precio = Math.ceil(q.sugerido / 10000) * 10000 + 200000;
    let r = await p.evaluate(([cli, eq, pr]) => API.llamar('crearVenta', { cliente_id: cli, tipo: 'credito', lineas: [{ equipo_id: eq, precio_cop: pr }], pagos: [] }).then(() => 'guardó', (e) => [e.code, e.campo, e.message]), [DELTA, LIBRE, precio]);
    assert.deepEqual(r.slice(0, 2), ['CONFIRMAR', 'confirmar_cupo']); assert.match(r[2], /quedaría debiendo \$[\d.]+ y su cupo es de \$11\.000\.000: se pasa en \$/);
    assert.equal((await t.api('listarVentas', { cliente_id: DELTA })).ventas.length, antes, 'sin confirmar no se guarda');
    // la regla para el asistente está en Control
    await t.ir('control/parametros');
    await t.dice(p.locator('#app'), 'El asistente puede vender por encima del cupo');
  }

  // ---------- el asistente vende por encima del cupo desde la pantalla ----------
  async function vender() {
    const t = await entrar('asistente', true), p = t.p, debe = (await t.api('getCartera')).find((x) => x.tercero_id === ALFA).saldo;
    await t.ir('ventas/clientes?t=' + ALFA);
    await t.dice(p.locator('.cli-kpis'), 'Cupo de crédito', '$ 30.000.000', 'le quedan ' + plata(30000000 - debe)); await foto(t, 'ficha-cel');
    await p.locator('[data-accion="editar"]').click(); await t.dice(t.v, 'WhatsApp');
    assert.equal(await t.v.getByText('Cupo de crédito').count(), 0, 'el cupo solo lo pone el administrador');
    await t.v.getByRole('button', { name: 'Cancelar' }).click();
    await t.ir('ventas/nueva'); await t.elegir('CLIENTE ALFA');
    await t.dice(p.locator('.vta-cliente'), 'Rojo', 'Debe ' + plata(debe), 'Cupo $ 30.000.000 · le quedan ' + plata(30000000 - debe));
    assert.equal(await t.desborda(), false); await foto(t, 'venta-cel');
    const e = (await t.api('listarEquipos', { estado: 'todos' })).find((x) => x.id === LIBRE);
    await p.evaluate((c) => { const i = document.querySelector('.imei-input'); i.value = c; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }, e.imei);
    await p.waitForFunction((id) => { const n = document.querySelector('[data-linea="' + id + '"]'); return n && n.querySelector('input').value && !/Calculando/.test(n.innerText); }, LIBRE);
    const credito = p.getByRole('button', { name: 'Crédito', exact: true });
    if (await credito.count()) await credito.click();
    const preguntas = [];
    await p.click('[data-guardar-venta]');
    for (;;) {
      await p.locator('[data-venta-guardada], dialog[open] [data-si], .vta-msg .error').first().waitFor();
      if (!await p.locator('dialog[open] [data-si]').count()) break;
      preguntas.push(await t.lee(t.v));
      if (/cupo/.test(preguntas[preguntas.length - 1])) await foto(t, 'pregunta-cel');
      await p.locator('dialog[open] [data-si]').click();
    }
    assert.ok(preguntas.some((x) => /CLIENTE ALFA está en rojo: ya debe \$[\d.]+, desde hace 49 días\. Con esta factura quedaría debiendo \$[\d.]+ y su cupo es de \$30\.000\.000: se pasa en \$[\d.]+\. ¿Dejar esta factura a crédito\? Le llega un aviso al administrador\./.test(x)), preguntas.join(' | '));
    await p.locator('[data-venta-guardada]').waitFor();
    assert.ok((await t.api('getCartera')).find((x) => x.tercero_id === ALFA).saldo > 30000000);
  }

  await Promise.all([cobrar(), cupo(), vender()]);
};
