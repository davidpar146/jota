'use strict';
/**
 * La app en manos del asistente: todas sus pantallas, lo que descarga, los enlaces del administrador, los avisos de lo que hace
 * (y a dónde llevan) y el cambio de persona en el mismo navegador.
 * Usa sus propios clientes y equipos (IMEI que empiezan por 97), para no depender de lo que haya en la demostración.
 */
function imei(n) {
  const d = '9700000000' + String(n).padStart(4, '0');
  const s = d.split('').reduce((t, c, i) => { let x = Number(c); if (i % 2) { x *= 2; if (x > 9) x -= 9; } return t + x; }, 0);
  return d + (10 - s % 10) % 10;
}
const ventana = (p) => p.locator('dialog[open]').last();
const hash = (p) => p.evaluate(() => location.hash);
const entrar = async (t, rol) => { await t.page.locator('[data-entrar="' + rol + '"]').click(); await t.page.waitForSelector('.btn-jota'); await t.quieto(); };
const salir = async (t) => { await t.page.getByRole('button', { name: 'Salir' }).click(); await t.page.waitForSelector('[data-entrar]'); };

module.exports = async ({ abrir, assert, foto }) => {
  await Promise.all([pantallas(), avisos(), persona()]);

  // ---------- Sus pantallas, su Excel y los enlaces que no son para él ----------
  async function pantallas() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    await p.evaluate(() => {
      const h = JotaMock.handle; window.malas = []; window.hojas = [];
      JotaMock.handle = (c) => h(c).then((r) => { if (!r.ok) window.malas.push(c.action + ': ' + r.error); return r; });
      XLSX_JOTA.descargar = (n, hojas) => { window.hojas = window.hojas.concat(hojas); };
    });
    const suyas = await p.evaluate(() => [].concat(...Menu.menuPara(false).map((s) => s.ops.map((o) => s.id + '/' + o.id))));
    const NO = /costo|m[aá]rgen|ganancia|utilidad|pr[ée]stam|inversi[oó]n|conciliaci|4x1000|saldo inicial|nivel|undefined|NaN/i; // «Prestamista» y las cuentas tampoco
    for (const r of suyas) {
      await t.ir(r);
      assert.equal((await hash(p)).split('?')[0], '#' + r, 'se queda en ' + r);
      assert.equal(await p.locator('.mensajes .error').count(), 0, r);
      const boton = p.getByRole('button', { name: /Exportar a Excel/ });
      for (let i = 0; i < await boton.count(); i++) if (await boton.nth(i).isEnabled()) await boton.nth(i).click();
      assert.doesNotMatch(await p.locator('main').innerText(), NO, r);
    }
    assert.deepEqual(await p.evaluate(() => window.malas), [], 'ninguna pantalla pide algo que no es para él');
    const hojas = await p.evaluate(() => window.hojas);
    assert.ok(hojas.length >= 6, 'descargó ' + hojas.map((x) => x.nombre));
    hojas.forEach((x) => assert.doesNotMatch([x.encabezados].concat(x.filas).map((f) => f.join(' | ')).join('\n'), NO, 'Excel: ' + x.nombre));

    // un enlace del administrador: vuelve al inicio y le dice por qué
    for (const r of ['finanzas/bancos', 'finanzas']) {
      await t.ir('ventas/nueva'); await t.ir(r);
      assert.equal(await hash(p), '#inicio/resumen');
      await p.getByText('Ese enlace es de una pantalla del administrador. Si necesita algo de ahí, pídaselo.').waitFor();
      assert.doesNotMatch(await p.locator('#app').innerText(), /finanzas|bancos/i, 'sin nombrarle lo que hay ahí');
    }
    await foto(t, 'enlace');
    for (const r of ['inventada/nada', 'inventada', 'finanzas/nada']) {
      await t.ir('ventas/nueva'); await t.ir(r);
      assert.equal(await p.getByText('Ese enlace es de una pantalla').count(), 0, 'una dirección que no existe no es de nadie');
    }
  }

  // ---------- El administrador toca los avisos y cada uno abre lo suyo ----------
  async function avisos() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    const bodegas = await t.api('listarBodegas'), eqs = [], cs = [];
    for (const n of [901, 902]) { const e = await t.api('recibirEquipo', { imei: imei(n), producto_texto: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'AZUL', procedencia: 'nuevo', bodega_id: bodegas[0].id }); eqs.push(e.equipo || e); }
    for (const n of ['Uno', 'Dos']) cs.push(await t.api('guardarTercero', { nombre: 'Asistente ' + n + ' Prueba', tipo: 'cliente' }));
    await t.api('guardarContactos', { contactos: cs.map((c, i) => ({ id: c.id, telefono_whatsapp: '300970000' + i })) });
    await t.api('trasladarEquipos', { imeis: eqs.map((e) => e.imei), bodega_destino: bodegas[1].id });
    await t.api('entregarConsignacion', { cliente_id: cs[0].id, equipos: eqs.map((e) => ({ equipo_id: e.id, precio_pactado: 5000000 })) });
    await t.api('devolverConsignacion', { ids: [(await t.api('historialConsignaciones', {})).find((x) => x.equipo_id === eqs[0].id).id], bodega_id: bodegas[0].id });
    await p.evaluate(() => API.llamar('guardarGasto', {}).then(() => { throw new Error('no debía poder'); }, () => null));

    await salir(t); await entrar(t, 'admin');
    const tocar = async (texto) => { await t.ir('inicio/avisos'); await p.locator('.avi', { hasText: texto }).first().click(); await t.quieto(); };
    // la entrega y la devolución abren esa entrega, con lo que ya volvió
    for (const que of ['entregó en consignación a ASISTENTE UNO PRUEBA', 'recibió de vuelta 1 equipo de la consignación de ASISTENTE UNO PRUEBA']) {
      await tocar(que);
      const dice = await ventana(p).innerText();
      assert.match(dice, /ENTREGA EN CONSIGNACIÓN\s+C-\d{4}[\s\S]+ASISTENTE UNO PRUEBA/i, que);
      assert.match(dice, /Devuelto/); assert.match(dice, /En consignación/i);
      await p.keyboard.press('Escape'); await ventana(p).waitFor({ state: 'detached' });
    }
    // varios clientes a la vez: la lista, no una ficha que no existe
    await tocar('completó los datos de contacto de ASISTENTE UNO PRUEBA, ASISTENTE DOS PRUEBA');
    assert.match(await hash(p), /^#ventas\/clientes(\?t=)?$/);
    await p.locator('main').getByText('ASISTENTE DOS PRUEBA').first().waitFor();
    assert.equal(await p.locator('main .error').count(), 0);
    // lo que se le negó: qué fue, en la bitácora de ese día
    await tocar('intentó un cambio que es solo del administrador');
    assert.match(await hash(p), /^#control\/bitacora\?/);
    assert.match(await p.locator('main tbody').innerText(), /^[^\n]*\s+Asistente\s+Intentó algo sin permiso\s+Qué quiso hacer: Guardar gasto/);
    await foto(t, 'permiso');
  }

  // ---------- Cambio de persona en el mismo navegador ----------
  async function persona() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    const vencer = () => p.evaluate(() => { API.guardarSesion(Object.assign({}, API.sesion(), { session: 'vencida' })); return API.llamar('getInicio').then(() => null, () => null); });
    await t.ir('ventas/clientes');
    await p.locator('main input[type="search"]').first().fill('omega'); await p.waitForTimeout(250);
    await p.locator('main').getByText(/OMEGA/).first().click(); await t.quieto(); // con la ficha abierta, la lista recuerda la búsqueda para cuando vuelva
    const ficha = await hash(p);
    assert.match(ficha, /^#ventas\/clientes\?t=TE-/);
    await t.ir('finanzas/bancos');
    await vencer(); await p.waitForSelector('[data-entrar]');
    // otra respuesta que llega tarde no cambia lo que dice el ingreso
    await p.evaluate(() => API.llamar('listarEquipos').then(() => null, () => null));
    await p.getByText('Su sesión venció. Ingrese de nuevo.').waitFor();
    // la misma persona sigue donde iba
    await entrar(t, 'admin');
    assert.equal(await hash(p), '#finanzas/bancos');
    // otra no: ni la pantalla, ni su nombre, ni lo que buscaba; tampoco si en el ingreso tocaron "atrás" y quedó en el cliente que él había visto antes
    await vencer(); await p.waitForSelector('[data-entrar]');
    await p.evaluate(() => history.back()); await p.waitForFunction((x) => location.hash === x, ficha);
    await p.evaluate(() => { const h = JotaMock.handle; window.orden = []; JotaMock.handle = (c) => { window.orden.push(c.action); return h(c); }; });
    await entrar(t, 'asistente');
    assert.equal(await hash(p), '#inicio/resumen');
    assert.equal(await p.locator('.mensajes .aviso').count(), 0, 'no le nombra la pantalla que tenía abierta el administrador');
    assert.deepEqual((await p.evaluate(() => window.orden)).filter((a) => a === 'getInicio'), ['getInicio'], 'la primera pantalla se carga una sola vez');
    await t.ir('ventas/clientes');
    assert.equal(await p.locator('main input[type="search"]').first().inputValue(), '');

    // el enlace que abre quien va a entrar sí se respeta, aunque antes hubiera otra persona
    await salir(t); await p.evaluate(() => { location.hash = '#ventas/facturas'; }); await entrar(t, 'admin');
    assert.equal(await hash(p), '#ventas/facturas');

    // alguien pide algo y sale antes de que responda el servidor: no se abre en la pantalla de quien entró después ni encima del ingreso
    await p.evaluate(() => {
      const h = JotaMock.handle; window.vista = 0;
      JotaMock.handle = (c) => (/^(buscarImei|crearVenta)$/.test(c.action) ? new Promise((ok) => { window.soltar = ok; }) : Promise.resolve()).then(() => h(c));
      const mirar = () => { if (document.querySelector('dialog[open]')) window.vista++; requestAnimationFrame(mirar); }; mirar();
    });
    const llega = async (dice) => { await p.evaluate(() => { window.soltar(); window.soltar = null; }); await p.waitForTimeout(900); assert.equal(await p.evaluate(() => window.vista), 0, dice); };
    const libre = (await t.api('listarEquipos')).find((e) => e.estado === 'disponible' && Number(e.costo_total) > 0), cliente = (await t.api('listarTerceros', { tipo: 'cliente' }))[0].id;
    // el administrador guarda una venta con un precio bajo: la pregunta trae el costo
    await t.ir('ventas/nueva?cliente=' + cliente + '&equipos=' + libre.id + '&precios=1000');
    await p.locator('[data-guardar-venta]').click(); await p.waitForFunction(() => window.soltar);
    await p.getByRole('button', { name: 'Salir' }).click(); await ventana(p).getByText('Espere a que termine.').waitFor(); await ventana(p).locator('[data-si]').click(); // con un guardado en camino se le advierte
    await p.waitForSelector('[data-entrar]'); await p.evaluate(() => { window.vista = 0; });
    await p.evaluate(() => history.back()); await p.waitForFunction(() => location.hash === '#ventas/facturas'); // y si tocan "atrás" vuelve la pantalla que él había visto
    await entrar(t, 'asistente');
    assert.equal(await hash(p), '#inicio/resumen');
    await llega('lo que pidió el administrador no se le abre al asistente');
    // el asistente busca un equipo
    await t.ir('inventario/general');
    const lector = p.locator('.imei-input').first(); await lector.fill(libre.imei); await lector.press('Enter'); await p.waitForFunction(() => window.soltar);
    await salir(t); await llega('nunca se ve una ventana encima del ingreso');
    await p.getByText('Sesión cerrada.').waitFor();
  }
};
