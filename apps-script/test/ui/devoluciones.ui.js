'use strict';
/**
 * Devolverle a un cliente la plata que tiene a favor: desde su estado de cuenta, desde Abonos y Bancos, después de devolver un equipo y desde su ficha.
 * También lo que ve el asistente, qué pasa si se corta la red y cómo salen los documentos. Las ventanas de los demás módulos son las de verdad.
 */
const GAMA = 'TE-000004'; // no debe nada y no tiene nada a favor
const plata = (n) => (n < 0 ? '−$ ' : '$ ') + Math.abs(Math.round(n)).toLocaleString('es-CO');
const miles = (n) => n.toLocaleString('es-CO', { maximumFractionDigits: 2 });
const junto = (s) => String(s).replace(/\u2060/g, '').replace(/\s+/g, ' ').trim();
/** Repite la comprobación hasta que pase (máximo 6 s): así la prueba no depende de qué tan rápido sea el computador. */
async function cuando(fn) {
  const fin = Date.now() + 6000;
  for (;;) { try { return await fn(); } catch (e) { if (Date.now() > fin) throw e; await new Promise((r) => setTimeout(r, 40)); } }
}

module.exports = async ({ abrir, assert, foto }) => {
  async function entrar(rol, movil) {
    const t = await abrir({ rol, movil }), p = t.page, v = p.locator('dialog[open]').last(), main = p.locator('main');
    await p.evaluate(() => { // se corta la red justo después de guardar: la app repite el envío y el servidor solo dice que ya estaba guardado
      const real = JotaMock.handle, vistos = {};
      window.cortes = [];
      JotaMock.handle = (x) => {
        if (!cortes.includes(x.action)) return real(x);
        if (vistos[x.op]) return Promise.resolve({ ok: true, data: null, repetida: true });
        vistos[x.op] = true;
        return real(x).then((r) => (r.ok ? { ok: false, code: 'RED', error: 'Sin conexión con el servidor.' } : r));
      };
    });
    return Object.assign(t, {
      p, v, main,
      cortar: (...acciones) => p.evaluate((l) => { window.cortes = l; }, acciones),
      cuenta: async (nombre) => (await t.api('listarCuentas')).cuentas.find((c) => c.nombre === nombre),
      favor: async (id) => (await t.api('getTercero', { id: id || GAMA })).a_favor,
      /** Un abono que le queda a favor (no debe nada). La pantalla que se abra después ya lo muestra. */
      async abona(medio, monto) { const c = await t.cuenta(medio); await t.api('registrarAbono', { cliente_id: GAMA, medio_id: c.id, monto, confirmar_excedente: true }); await p.evaluate(() => UI.olvidar()); },
      /** Espera a que en esa parte de la pantalla estén todos esos textos. */
      dice: (loc, ...textos) => cuando(async () => { const x = junto(await loc.innerText({ timeout: 1000 })); textos.forEach((y) => assert.ok(y instanceof RegExp ? y.test(x) : x.includes(y), `falta "${y}" en: ${x.slice(0, 900)}`)); return x; }),
      cuantos: (loc, n, que) => cuando(async () => assert.equal(await loc.count(), n, que)),
      /** De qué cuenta sale: la opción dice el nombre y cuánto tiene. */
      async sale(nombre) { await cuando(async () => { const o = (await v.locator('select option').allInnerTexts()).find((x) => x.startsWith(nombre + ' · tiene ')); assert.ok(o, 'falta ' + nombre); await v.locator('select').selectOption({ label: o }); }); },
      monto: v.locator('.num-caja input').first(),
      guardar: () => v.getByRole('button', { name: 'Guardar devolución' }).click(),
      async cerrarTodo() { while (await p.locator('dialog[open]').count()) { const n = await p.locator('dialog[open]').count(); await v.getByRole('button', { name: 'Cerrar' }).click(); await t.cuantos(p.locator('dialog[open]'), n - 1); } },
      async sano(que) { assert.equal(await t.desborda(), false, que + ' no se sale a lo ancho'); assert.doesNotMatch(await p.evaluate(() => (Array.from(document.querySelectorAll('dialog[open]')).pop() || document.querySelector('main')).innerText), /undefined|NaN|\[object|\b(DV|AB|TE|VE|CU)-\d{6}\b/, que); },
      /** Botones que se tocan con el dedo: al menos 40 px de alto. */
      async dedos(zona) { for (const b of await zona.locator('button:visible').all()) { const c = await b.boundingBox(); assert.ok(c.height >= 40, `"${junto(await b.innerText())}" mide ${c.height} px`); } }
    });
  }

  // ---------- administrador en el celular: desde el estado de cuenta, una parte; se ve en todo lado y se anula ----------
  async function desdeSuCuenta() {
    const t = await entrar('admin', true), { p, v, main } = t, antes = (await t.cuenta('Bancolombia')).saldo;
    await t.abona('Efectivo', 800000);
    await t.ir('cartera/estado?t=' + GAMA);
    await t.dice(main, 'No debe', 'A favor $ 800.000');
    await p.locator('[data-accion="devolver"]').click();
    await t.dice(v, 'Devolverle la plata', 'CLIENTE GAMA tiene $ 800.000 a favor.', 'No le queda nada a favor');
    assert.equal(await t.monto.inputValue(), '800.000', 'propone todo lo que tiene');
    await t.guardar(); await t.dice(v, 'Elija de qué cuenta sale la plata.');
    await t.sale('Bancolombia'); // dice cómo queda la cuenta, con lo que cobra el banco
    await t.dice(v, `Bancolombia queda en ${plata(antes - 803200)} (con $ 3.200 del 4x1000)`);
    await t.monto.fill('900000'); await t.dice(v, 'Solo tiene $ 800.000 a favor.');
    await t.guardar(); await t.dice(v, 'CLIENTE GAMA solo tiene $ 800.000 a favor.');
    await t.monto.fill('300000'); await v.getByLabel('Nota (opcional)').fill('Se la llevó en el local');
    await t.dice(v, 'Le quedan a favor $ 500.000', 'Bancolombia queda en ' + plata(antes - 301200));
    assert.equal(await v.locator('.aviso.error').count(), 0, 'al corregirlo se quita el error');
    await foto(t, 'ventana-celular'); await t.dedos(v); await t.sano('La ventana');
    await t.guardar();
    await t.dice(main, 'Se le devolvieron $ 300.000 a CLIENTE GAMA, de Bancolombia. Le quedan $ 500.000 a favor.', 'A favor $ 500.000');
    assert.deepEqual([await t.favor(), (await t.cuenta('Bancolombia')).saldo], [500000, antes - 301200], 'el servidor quedó igual a lo que mostró la pantalla');
    const mov = p.locator('.cart-movs tbody tr').first();
    await t.dice(mov, /Devolución .*Bancolombia.*− \$ 300\.000 de lo que tenía a favor.*\$ 500\.000 a favor/);
    await foto(t, 'estado-celular'); await t.sano('Estado de cuenta');

    // lo que recibe el cliente también lo dice, con un solo signo menos
    await p.getByRole('button', { name: 'Enviar estado de cuenta' }).click();
    const hoja = await t.dice(v, 'Devolución de lo que tenía a favor · Bancolombia');
    assert.match(hoja, /[^−\s-] [−-]\$ 300\.000/); assert.doesNotMatch(hoja, /[−-] ?[−-]\$/);
    await t.sano('El estado de cuenta para enviar'); await foto(t, 'documento-celular'); await t.cerrarTodo();

    // la devolución dice de qué abono salió; ese abono dice que se devolvió y no se puede anular antes que ella
    await mov.click();
    await t.dice(v, 'Devolución a CLIENTE GAMA', '$ 300.000', 'Salió de Bancolombia', 'Se la llevó en el local', 'Es plata que había pagado así:', /Abono del .* Efectivo \$ 300\.000/, 'CLIENTE GAMA no debe nada A favor $ 500.000');
    await foto(t, 'detalle-celular'); await t.dedos(v); await t.sano('El detalle');
    await v.getByRole('button', { name: /^Ver el abono/ }).click();
    await t.dice(v, 'Abono de CLIENTE GAMA', 'Se le devolvió al cliente', 'Para anular este abono, primero anule la devolución: tóquela arriba.');
    assert.equal(await v.locator('[data-accion="anular"]').count(), 0);
    await foto(t, 'abono-celular'); await t.sano('El abono');
    await v.getByRole('button', { name: 'Ver o enviar recibo' }).click();
    await v.getByRole('img', { name: /De este abono se le devolvieron \$ 300\.000 el \d+-\w+-\d{4}/ }).waitFor(); await t.sano('El recibo'); await foto(t, 'recibo-celular');
    await v.getByRole('button', { name: 'Cerrar' }).click();
    await v.getByRole('button', { name: /^Ver el abono/ }).click(); await v.getByRole('button', { name: /^Ver la devolución/ }).click();
    await v.locator('[data-accion="anular"]').click();
    await t.dice(v, 'Anular devolución de $ 300.000', '$ 300.000 vuelven a Bancolombia y a CLIENTE GAMA le queda otra vez esa plata a favor.');
    await v.locator('textarea').fill('Al fin no se la llevó'); await v.getByRole('button', { name: 'Anular devolución' }).click();
    await t.dice(v, 'Anulada: Al fin no se la llevó.', 'A favor $ 800.000');
    await v.getByRole('button', { name: 'Cerrar' }).click();
    await t.dice(v, 'Abono de CLIENTE GAMA', 'Todavía no se ha aplicado a ninguna factura.'); // el abono de atrás se puso al día y ya se deja anular
    await t.cuantos(v.locator('[data-accion="anular"]'), 1);
    await t.cerrarTodo();
    await t.dice(main, 'A favor $ 800.000');
    assert.equal((await t.cuenta('Bancolombia')).saldo, antes);
  }

  // ---------- administrador en el computador: desde Bancos y Abonos, en USDT y con la red cortada; lista, resumen y movimiento del banco ----------
  async function desdeAbonos() {
    const t = await entrar('admin', false), { p, v, main } = t, tasa = (await t.api('getTasa')).valor, usdt = Math.round(1000000 / tasa * 100) / 100, r0 = (await t.api('getResumen', { tipo: 'mes' })).recaudo;
    await t.abona('Bancolombia', 1000000);
    await t.ir('finanzas/bancos'); await p.locator('[data-accion="salio"]').click(); await v.locator('[data-accion="es-devolucion"]').click();
    await t.dice(p.locator('.cart-favor'), 'CLIENTE GAMA', '$ 1.000.000');
    await p.getByRole('button', { name: 'Devolverle la plata a CLIENTE GAMA' }).click();
    await t.sale('Wallet USDT');
    await cuando(async () => assert.equal(await t.monto.inputValue(), miles(usdt), 'los pesos pasan a USDT con la tasa del día'));
    await t.dice(v, 'Tasa del día', '= $ 1.000.000', 'No le queda nada a favor');
    await foto(t, 'ventana-usdt-pc');
    await t.cortar('devolverAFavor'); await t.guardar();
    await t.dice(main, 'La devolución quedó guardada.'); await t.cortar();
    const l = await t.api('listarAbonos', { cliente_id: GAMA });
    assert.deepEqual(l.devoluciones.map((d) => [d.monto_moneda, d.tasa, d.monto_cop].join(' ')), [[usdt, tasa, 1000000].join(' ')], 'quedó una sola vez, y los centavos se cuadraron');

    // lo recibido no cambia; lo devuelto va en su tarjeta y en su lista
    const tarjeta = p.locator('[data-total="Devuelto a clientes"]'), lista = p.locator('.cart-devueltos');
    await t.dice(tarjeta, '$ 1.000.000', '1 devolución'); await t.dice(p.locator('.cart-abonos'), 'Devueltos $ 1.000.000');
    await t.dice(lista, 'CLIENTE GAMA', 'Wallet USDT', miles(usdt) + ' USDT a ' + plata(tasa), 'En lo recibido no está restada.');
    await t.cuantos(p.locator('[data-accion="devolver"]'), 0, 'sin nada a favor no hay botón');
    await foto(t, 'abonos-pc'); await t.sano('Abonos');
    await p.waitForTimeout(650); // la tarjeta acaba de aparecer y corrió la lista: el toque que ya venía para lo que estaba ahí no cuenta
    await tarjeta.click(); await t.cuantos(p.locator('.cart-abonos:visible'), 0, 'la tarjeta deja solo las devoluciones');
    const [baja] = await Promise.all([p.waitForEvent('download'), lista.locator('[data-exportar]').click()]);
    assert.match(baja.suggestedFilename(), /^JOTA_devoluciones/);
    await tarjeta.click(); await t.cuantos(p.locator('.cart-abonos:visible'), 1);
    await t.ir('inicio/resumen'); await t.ir('cartera/abonos?favor=1'); await t.dice(main, 'Ningún cliente tiene plata a favor.');

    // el banco dice a quién y abre la devolución; el resumen la resta de lo cobrado y lo explica
    await t.ir('finanzas/bancos?c=' + (await t.cuenta('Wallet USDT')).id);
    await p.locator('.bco-movs tr.clic', { hasText: 'Devolución a CLIENTE GAMA' }).first().click();
    await v.locator('[data-accion="ir-origen"]').click();
    await t.dice(v, 'Devolución a CLIENTE GAMA', miles(usdt) + ' USDT'); await t.cerrarTodo();
    await t.ir('finanzas/resumen');
    const recaudo = p.locator('[data-seccion="recaudo"]');
    await t.dice(recaudo, 'Recaudo ' + plata(r0.total_cop), 'menos lo que se les devolvió', /Menos lo devuelto a clientes .*no es un gasto ni baja la ganancia −\$ 1\.000\.000/);
    await recaudo.scrollIntoViewIfNeeded(); await foto(t, 'resumen-pc'); await t.sano('El resumen');
  }

  // ---------- administrador en el celular: devuelve un equipo ya pagado y ahí mismo le devuelve la plata ----------
  async function despuesDelEquipo() {
    const t = await entrar('admin', true), { p, v } = t;
    await t.abona('Efectivo', 50000); // esto ya lo tenía a favor: no es de este equipo
    const [a, b] = (await t.api('listarEquipos', { estado: 'disponible' })).filter((e) => e.costo_total > 0).sort((x, y) => x.costo_total - y.costo_total), precio = (e) => Math.ceil(e.costo_total * 1.3 / 10000) * 10000, pa = precio(a), pb = precio(b);
    const f = await t.api('crearVenta', { cliente_id: GAMA, tipo: 'contado', confirmar_minimo: true, lineas: [{ equipo_id: a.id, precio_cop: pa }, { equipo_id: b.id, precio_cop: pb }], pagos: [{ medio_id: (await t.cuenta('Bancolombia')).id, monto: pa + pb }] });
    await p.evaluate(() => UI.olvidar());
    await t.ir('ventas/facturas');
    await p.locator('.vta-lista tbody tr', { has: p.locator('.vta-c-num', { hasText: new RegExp('^' + f.numero + '$') }) }).click();
    await p.locator('.vta-ficha [data-equipo="' + b.id + '"]').getByRole('button', { name: /^Devolver/ }).click();
    const dice = await t.dice(v, `Los ${plata(pb)} que`, 'quedan a favor de CLIENTE GAMA', 'Si le va a devolver la plata, primero guarde esto: ahí mismo le sale el botón para devolvérsela.');
    assert.doesNotMatch(dice, /use Anular|haga la factura de nuevo/, 'ya no hay que anular y volver a hacer la factura');
    await v.locator('textarea').fill('No le gustó el color'); await v.getByRole('button', { name: 'Devolver equipo' }).click();
    const boton = p.locator('.vta-ficha [data-accion="devolver-plata"]');
    await t.dice(v, 'Equipo devuelto al inventario. CLIENTE GAMA tiene ' + plata(pb + 50000) + ' a favor.', 'Devolverle la plata');
    await foto(t, 'despues-del-equipo-celular'); assert.ok((await boton.boundingBox()).height >= 40); await t.sano('La factura');
    await boton.click();
    await t.dice(v, 'CLIENTE GAMA tiene ' + plata(pb + 50000) + ' a favor.', 'Le quedan a favor $ 50.000');
    assert.equal(await t.monto.inputValue(), miles(pb), 'propone lo de ese equipo, no todo lo que tiene');
    await t.sale('Efectivo'); await t.guardar();
    await t.dice(v, 'Se le devolvieron ' + plata(pb) + ' a CLIENTE GAMA, de Efectivo. Le quedan $ 50.000 a favor.', 'Factura ' + f.numero);
    await t.cuantos(boton, 0, 'ya se devolvió: no se ofrece otra vez');
    assert.equal(await t.favor(), 50000);

    // anular lo que queda de la factura: quitar los pagos ya no se ofrece, porque una parte se devolvió; se ofrece devolver el resto
    await v.getByRole('button', { name: 'Anular' }).click();
    const anular = await t.dice(v, `Los ${plata(pa)} que ya pagó quedan a favor de CLIENTE GAMA`, 'Si le va a devolver la plata, al guardar le sale el botón para hacerlo.');
    assert.doesNotMatch(anular, /Se le devolvió/);
    await v.locator('textarea').fill('Devolvió también el otro'); await v.getByRole('button', { name: 'Anular factura' }).click();
    await t.dice(v, 'Factura anulada. CLIENTE GAMA tiene ' + plata(pa + 50000) + ' a favor.');
    await boton.click(); await cuando(async () => assert.equal(await t.monto.inputValue(), miles(pa)));
    await v.getByRole('button', { name: 'Cancelar' }).click(); await t.cerrarTodo();
    assert.equal(await t.favor(), pa + 50000, 'cancelar no devuelve nada');
  }

  // ---------- la salida que falta en una conciliación, y el equipo en consignación que vuelve con plata abonada ----------
  async function desdeConciliarYConsignacion() {
    const t = await entrar('admin', true), { p, v, main } = t, total = p.locator('.bco-barra .total'), banco = await t.cuenta('Bancolombia');
    // sin nadie con plata a favor, dice qué hacer primero
    await t.ir('finanzas/conciliar?c=' + banco.id);
    await p.locator('[data-accion="marcar-todos"]').click();
    await p.locator('[data-campo="saldo-banco"]').fill(String(banco.saldo - 120480)); await t.dice(total, /^Sobran \$ 120\.480 en la app$/); // 120.000 y su 4x1000
    await p.locator('[data-accion="buscar-dif"]').click(); await v.locator('[data-falta="devolucion"]').click();
    await t.dice(v, '¿A qué cliente se la devolvió?', 'Ningún cliente tiene plata a favor. Si le devolvió porque trajo un equipo, primero abra esa factura y toque "Devolver".', 'Ir a Facturas');
    await t.cerrarTodo();

    await t.abona('Efectivo', 500000);
    await p.locator('[data-accion="buscar-dif"]').click(); await v.locator('[data-falta="devolucion"]').click();
    await v.getByRole('button', { name: 'CLIENTE GAMA · tiene $ 500.000 a favor' }).waitFor();
    await foto(t, 'conciliar-a-quien'); await t.dedos(v.locator('.bco-faltas')); await t.sano('A quién se la devolvió');
    await v.getByRole('button', { name: 'CLIENTE GAMA · tiene $ 500.000 a favor' }).click();
    await t.dice(v, 'Devolverle la plata', 'Le quedan a favor $ 380.000', 'Bancolombia queda en'); // la cuenta y el valor ya vienen puestos
    assert.equal(await t.monto.inputValue(), '120.000');
    await t.guardar();
    await t.dice(main, 'Se le devolvieron $ 120.000 a CLIENTE GAMA, de Bancolombia. Le quedan $ 380.000 a favor.');
    await t.dice(total, /^Cuadra$/); // la devolución y su 4x1000 quedan marcados
    await t.cuantos(p.locator('.bco-lineas .selec-eq.marcada', { hasText: 'Devolución a CLIENTE GAMA' }), 2, 'la devolución y lo que cobró el banco');
    assert.equal(await t.favor(), 380000);

    // el equipo que vuelve de consignación: si no debe nada más, lo que ya había abonado se le puede devolver ahí mismo
    const calle = (await t.api('historialConsignaciones', { estado: 'en_consignacion' })).find((x) => x.abonado > 0), id = calle.cliente_id, debe = (await t.api('getEstadoCuenta', { cliente_id: id })).saldo;
    if (debe > 0) await t.api('registrarAbono', { cliente_id: id, medio_id: (await t.cuenta('Efectivo')).id, monto: debe });
    await p.evaluate(() => UI.olvidar());
    const antes = await t.favor(id);
    await t.ir('cartera/consignacion');
    await p.locator('.cs-fila[data-id="' + calle.id + '"] input').check();
    await p.locator('[data-accion="devolvio"]').click(); await v.getByRole('button', { name: 'Registrar devolución' }).click();
    await t.dice(v, 'Devolución registrada', `Los ${plata(calle.abonado)} que había abonado quedaron a su favor.`);
    await foto(t, 'consignacion-devuelta'); await t.dedos(v); await t.sano('La devolución');
    await v.locator('[data-paso="devolver-plata"]').click();
    await t.dice(v, calle.cliente + ' tiene ' + plata(antes + calle.abonado) + ' a favor.');
    assert.equal(await t.monto.inputValue(), miles(calle.abonado), 'propone lo que pagó por ese equipo');
    await t.sale('Efectivo'); await t.guardar();
    await t.dice(main, 'Se le devolvieron ' + plata(calle.abonado) + ' a ' + calle.cliente + ', de Efectivo.');
    assert.equal(await t.favor(id), antes);
    await t.sano('Consignación');
  }

  // ---------- la ficha del cliente y lo que ve el asistente ----------
  async function fichaYAsistente() {
    const t = await entrar('admin', false), { p, v, main } = t;
    await t.abona('Efectivo', 400000);
    await t.ir('ventas/clientes?t=' + GAMA + '&tab=abonos');
    await p.locator('.cli-accesos [data-accion="devolver"]').click();
    await t.sale('Efectivo'); await t.monto.fill('150000'); await t.guardar();
    await t.dice(main, 'Se le devolvieron $ 150.000 a CLIENTE GAMA, de Efectivo. Le quedan $ 250.000 a favor.', 'A favor $ 250.000', /Plata que se le devolvió .* Efectivo \$ 150\.000/);
    await foto(t, 'ficha-pc'); await t.sano('La ficha');
    await p.locator('main section', { hasText: 'Plata que se le devolvió' }).last().locator('tbody tr').first().click();
    await t.dice(v, 'Devolución a CLIENTE GAMA', '$ 150.000'); await t.cerrarTodo();

    // el asistente ve la cuenta del cliente completa, pero ni el botón ni cómo anularla
    await p.getByRole('button', { name: 'Salir' }).click(); await t.entrar('asistente');
    for (const r of ['cartera/estado?t=' + GAMA, 'cartera/abonos', 'ventas/clientes?t=' + GAMA + '&tab=abonos']) {
      await t.ir(r);
      await t.dice(main, '$ 250.000', '$ 150.000');
      assert.equal(await p.getByRole('button', { name: /Devolverle la plata/ }).count(), 0, r);
      assert.doesNotMatch(await main.innerText(), /costo|ganancia|margen|utilidad|4x1000|undefined|NaN/i, r);
    }
    await t.ir('cartera/estado?t=' + GAMA);
    await p.locator('.cart-movs tbody tr', { hasText: 'Devolución' }).click();
    await t.dice(v, 'Devolución a CLIENTE GAMA', 'Salió de Efectivo', '¿Quedó mal? El administrador puede anularla.');
    assert.equal(await v.locator('[data-accion="anular"]').count(), 0);
    await foto(t, 'asistente-pc');
    assert.match(await p.evaluate((id) => API.llamar('devolverAFavor', { cliente_id: id, cuenta_id: 'CU-000002', monto: 1000 }).then(() => 'se devolvió', (e) => e.message), GAMA), /permiso/, 'tampoco si lo pide sin botón');
  }

  await desdeSuCuenta();
  await desdeAbonos();
  await despuesDelEquipo();
  await desdeConciliarYConsignacion();
  await fichaYAsistente();
};
