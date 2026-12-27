'use strict';
/**
 * Por cobrar, Abonos y Estado de cuenta: administrador y asistente, en celular y en computador.
 * Lo que se espera se calcula con lo que haya en la demostración en ese momento (otros módulos le agregan ventas y abonos);
 * las ventanas de otros módulos (documentos, factura, cliente) y WhatsApp se reemplazan por un registro de lo que se les pidió.
 */
const ALFA = 'TE-000002', DELTA = 'TE-000005';
const plata = (n) => (n < 0 ? '−$ ' : '$ ') + Math.abs(Math.round(n)).toLocaleString('es-CO');
const miles = (n) => n.toLocaleString('es-CO', { maximumFractionDigits: 2 });
const junto = (s) => String(s).replace(/\s+/g, ' ').trim();
/** Repite la comprobación hasta que pase (máximo 6 s): así la prueba no depende de qué tan rápido sea el computador. */
async function cuando(fn) {
  const fin = Date.now() + 6000;
  for (;;) { try { return await fn(); } catch (e) { if (Date.now() > fin) throw e; await new Promise((r) => setTimeout(r, 40)); } }
}

module.exports = async ({ abrir, assert, foto }) => {
  /** filas: {pestaña: [objetos]} para agregar a los datos de la demostración antes de empezar. */
  async function entrar(rol, movil, filas) {
    const t = await abrir({ rol, movil }), p = t.page;
    if (filas) {
      await p.evaluate((f) => { // la demostración guarda sus hojas en la pestaña del navegador para sobrevivir a una recarga
        const e = JSON.parse(sessionStorage.getItem('jota_demo_estado'));
        Object.keys(f).forEach((n) => f[n].forEach((o) => e.hojas[n].push(e.hojas[n][0].map((c) => (o[c] === undefined ? '' : o[c])))));
        sessionStorage.setItem('jota_demo_estado', JSON.stringify(e));
      }, filas);
      await p.reload(); await p.waitForSelector('.btn-jota');
    }
    await p.evaluate(() => {
      window.pedidos = [];
      // De un documento queda qué se pidió y, si acaba de guardarse el abono, lo que dice al abrirse y su botón para seguir
      window.Docs = { precargar() {}, abrir: (ctx, o) => {
        const x = document.createElement('div');
        if (o.aviso) x.appendChild(U.h('p', null, o.aviso.texto));
        window.seguir = o.seguir; pedidos.push(['doc', o.tipo, o.id, o.filtros || null].concat(o.aviso ? [x.textContent] : []));
      } };
      window.Facturas = { abrir: (ctx, id) => { pedidos.push(['factura', id]); } };
      window.Clientes = Object.assign({}, window.Clientes, { editar: (ctx, c) => { pedidos.push(['cliente', c && c.id]); return Promise.resolve(Object.assign({}, c, { telefono_whatsapp: '573001112233' })); } });
      window.open = (url) => { pedidos.push(['whatsapp', url]); return {}; };
      // Se corta la red justo después de guardar: la app repite el envío y el servidor, que ya no tiene la respuesta, solo dice que ya estaba guardado.
      const real = JotaMock.handle, vistos = {};
      window.cortes = [];
      JotaMock.handle = (x) => {
        if (!cortes.includes(x.action)) return real(x);
        const red = { ok: false, code: 'RED', error: 'Sin conexión con el servidor.' };
        if (!x.op) return Promise.resolve(red);
        if (vistos[x.op]) return Promise.resolve({ ok: true, data: null, repetida: true });
        vistos[x.op] = true;
        return real(x).then((r) => (r.ok ? red : r));
      };
    });
    return Object.assign(t, {
      p, v: p.locator('dialog[open]').last(),
      ultimo: () => p.evaluate(() => pedidos[pedidos.length - 1]),
      cortar: (...acciones) => p.evaluate((l) => { window.cortes = l; }, acciones),
      debe: async (id) => (await t.api('getCartera')).find((c) => c.tercero_id === id) || { saldo: 0, a_favor: 0, facturas: [] },
      async lee(loc) { return junto(await loc.innerText()); },
      /** Espera a que en esa parte de la pantalla estén todos esos textos. */
      dice: (loc, ...textos) => cuando(async () => { const x = junto(await loc.innerText({ timeout: 1000 })); textos.forEach((y) => assert.ok(y instanceof RegExp ? y.test(x) : x.includes(y), `falta "${y}" en: ${x.slice(0, 700)}`)); return x; }),
      cuantos: (loc, n, que) => cuando(async () => assert.equal(await loc.count(), n, que)),
      medio: (nombre) => t.v.locator('select').selectOption({ label: nombre }),
      valor: (n) => t.v.locator('.num-caja input').first().fill(String(n)),
      guardar: () => t.v.getByRole('button', { name: 'Guardar abono' }).click(),
      casilla: () => t.v.getByRole('checkbox', { name: 'Enviar soporte por WhatsApp (imagen)' }),
      /** Con la casilla del soporte marcada: al guardar, esa ventana se cierra y se abre el recibo diciendo esos textos. → el abono como quedó en el servidor */
      async conRecibo(...textos) {
        const antes = await p.evaluate(() => pedidos.length);
        await t.guardar();
        const doc = await cuando(async () => { assert.ok(await p.evaluate(() => pedidos.length) > antes, 'todavía no se abre el recibo'); return t.ultimo(); });
        assert.deepEqual(doc.slice(0, 2), ['doc', 'recibo']);
        textos.forEach((y) => assert.ok(junto(doc[4]).includes(y), `falta "${y}" en: ${doc[4]}`));
        await t.cuantos(p.locator('dialog[open]'), 0, 'la ventana del abono se cierra');
        return t.api('getAbono', { id: doc[2] });
      },
      async sano(que) { assert.equal(await t.desborda(), false, que + ' no se sale a lo ancho'); },
      /** Botones que se tocan con el dedo: al menos 40 px de alto. */
      async dedos(zona) { for (const b of await p.locator(zona + ' button:visible').all()) { const c = await b.boundingBox(); assert.ok(c.height >= 40, `"${junto(await b.innerText())}" mide ${c.height} px`); } }
    });
  }

  // ---------- administrador en el celular: ver quién debe, cobrar y abonar ----------
  async function cobrarYAbonar() {
    const t = await entrar('admin', true), p = t.p, c = await t.debe(ALFA), fs = c.facturas, negocio = (await t.api('getEmpresa')).nombre;
    assert.ok(fs.length > 1 && !c.a_favor, 'la demostración trae dos facturas abiertas de CLIENTE ALFA');
    await t.ir('cartera/porcobrar');
    const fila = p.locator('.cart-cobrar tbody tr', { hasText: 'CLIENTE ALFA' });
    await t.dice(fila, plata(c.saldo), fs[0].numero, /Rojo|Amarillo|Al día/);
    await t.dedos('.cart-cobrar'); await t.sano('Por cobrar'); await foto(t, 'porcobrar-celular');
    await p.locator('[data-total="En rojo"]').click();
    await t.cuantos(fila, c.semaforo === 'rojo' ? 1 : 0, 'la tarjeta del total filtra');
    await p.locator('[data-total="En rojo"]').click();
    await p.getByPlaceholder('Buscar cliente o factura').fill('nadie se llama así');
    await t.dice(p.locator('.cart-cobrar'), 'Ningún cliente coincide');
    await p.getByPlaceholder('Buscar cliente o factura').fill('alfa ' + fs[1].numero);

    await p.getByRole('button', { name: 'Cobrar por WhatsApp a CLIENTE ALFA' }).click();
    const wa = decodeURIComponent((await t.ultimo())[1]);
    assert.ok(wa.includes(c.telefono) && wa.includes(negocio) && fs.every((f) => wa.includes('Factura ' + f.numero)) && wa.includes('*Total pendiente: ' + plata(c.saldo) + '*'), wa);

    // un abono que termina la más vieja y sigue con la siguiente: se ve antes de guardar
    await p.getByRole('button', { name: 'Abonar a CLIENTE ALFA' }).click();
    await t.guardar();
    await t.dice(t.v, 'Elija el medio de pago.');
    const extra = Math.min(500000, fs[1].saldo - 1), monto = fs[0].saldo + extra, queda = c.saldo - monto, ren = t.v.locator('.cart-a2 .cart-ren');
    await t.medio('Bancolombia'); await t.valor(monto);
    await t.dice(ren.nth(0), 'Factura ' + fs[0].numero, 'Queda pagada');
    await t.dice(ren.nth(1), 'Factura ' + fs[1].numero, 'Queda en ' + plata(fs[1].saldo - extra), 'se le abonan ' + plata(extra));
    assert.equal(await t.lee(t.v.locator('.cart-final')), 'Queda debiendo ' + plata(queda));
    await foto(t, 'nuevo-celular'); await t.dedos('.cart-abono');
    // en el celular, cómo queda y el envío van juntos y antes de las facturas: con varias quedaban escondidos
    const arriba = (s) => t.v.locator(s).evaluate((x) => x.getBoundingClientRect().top), orden = [await arriba('.cart-final'), await arriba('.envio'), await arriba('.cart-a2 .cart-lista'), await arriba('.cart-a3 .campos')];
    assert.deepEqual(orden, orden.slice().sort((a, b) => a - b), 'resultado, envío, facturas, fecha y nota: ' + orden);
    // el soporte va marcado y dice a qué número sale: al guardar se abre el recibo
    assert.equal(await t.casilla().isChecked(), true);
    assert.equal(await t.lee(t.v.locator('.envio-det')), 'Al guardar queda listo para enviar al 300 000 0002.');
    await t.casilla().scrollIntoViewIfNeeded(); await foto(t, 'soporte-celular');
    assert.equal((await t.conRecibo('Abono guardado. CLIENTE ALFA abonó ' + plata(monto) + ' en Bancolombia. Queda debiendo ' + plata(queda) + '.')).monto_cop, monto);
    assert.equal((await t.debe(ALFA)).saldo, queda, 'el servidor quedó igual a lo que mostró la pantalla');
    await t.dice(fila, plata(queda)); // la lista ya muestra el saldo nuevo
    // desde el recibo se sigue con otro abono: en blanco y con el soporte marcado
    assert.equal(await p.evaluate(() => window.seguir.texto), 'Registrar otro abono');
    await p.evaluate(() => window.seguir.clic());
    await t.dice(t.v, 'Nuevo abono');
    assert.deepEqual([await t.v.getByRole('combobox', { name: 'Cliente' }).inputValue(), await t.casilla().isChecked()], ['', true]);
    await t.v.getByRole('button', { name: 'Cancelar' }).click();

    // sin teléfono: ofrece agregarlo y queda listo para enviar
    await p.evaluate((id) => {
      const real = API.llamar;
      API.llamar = (a, d, o) => real(a, d, o).then((r) => (a === 'getCartera' ? r.map((x) => (x.tercero_id === id ? Object.assign({}, x, { telefono: '' }) : x)) : r));
      UI.olvidar();
    }, DELTA);
    await t.ir('inicio/resumen'); await t.ir('cartera/porcobrar');
    await p.getByRole('button', { name: 'Cobrar por WhatsApp a CLIENTE DELTA' }).click();
    await t.dice(t.v, 'CLIENTE DELTA no tiene un número de WhatsApp guardado');
    await foto(t, 'sin-telefono-celular');
    await t.v.getByRole('button', { name: 'Agregar teléfono' }).click();
    await t.v.getByRole('button', { name: 'Enviar el mensaje' }).click();
    assert.deepEqual(await p.evaluate(() => pedidos.slice(-2).map((x) => x[0] + ':' + x[1].replace(/\?.*/, ''))), ['cliente:' + DELTA, 'whatsapp:https://wa.me/573001112233']);

    // al abonar también lo dice, y se agrega ahí mismo
    await p.evaluate(() => UI.olvidar()); await t.ir('inicio/resumen'); await t.ir('cartera/porcobrar');
    await p.getByRole('button', { name: 'Abonar a CLIENTE DELTA' }).click();
    await t.dice(t.v.locator('.envio'), 'CLIENTE DELTA no tiene WhatsApp guardado.');
    await t.v.locator('.envio').scrollIntoViewIfNeeded(); await foto(t, 'soporte-sin-telefono-celular');
    // la ficha se demora o no llega: mientras tanto el botón espera, y si se cae la red lo dice y queda para tocarlo otra vez
    await p.evaluate(() => { const real = API.llamar; window.fichas = []; API.llamar = (a, d, o) => (a !== 'listarTerceros' ? real(a, d, o) : new Promise((ya, no) => { fichas.push((mal) => (mal ? no(Object.assign(new Error('Sin conexión con el servidor.'), { code: 'RED' })) : real(a, d, o).then((r) => { ya(r); }))); })); });
    const ficha = async (mal) => { await p.waitForFunction(() => fichas.length > 0); await p.evaluate((x) => fichas.shift()(x), mal); }, fichasAbiertas = () => p.evaluate(() => pedidos.filter((x) => x[0] === 'cliente').length), habia = await fichasAbiertas();
    const agregar = t.v.getByRole('button', { name: 'Agregar WhatsApp' }), abriendo = t.v.getByRole('button', { name: 'Abriendo…' });
    await agregar.click(); assert.equal(await abriendo.isDisabled(), true);
    await t.casilla().uncheck(); await t.casilla().check(); assert.equal(await abriendo.isDisabled(), true, 'desmarcar y marcar no deja pedirla dos veces');
    await ficha(true); await t.dice(t.v.locator('.envio-det'), 'Sin conexión con el servidor.'); await agregar.click(); await ficha();
    await t.dice(t.v.locator('.envio-det'), 'Al guardar queda listo para enviar al 300 111 2233.');
    assert.deepEqual([await t.ultimo(), await fichasAbiertas()], [['cliente', DELTA], habia + 1]);
    await t.casilla().uncheck(); await t.dice(t.v.locator('.envio-det'), 'No se envía ahora. Después lo envía desde el abono.');
    await t.v.getByRole('button', { name: 'Cancelar' }).click();

    // el número que se agregó se recuerda al cambiar de cliente y volver. Si la ficha llega tarde (ya eligió otro cliente o cerró la ventana) no se abre: quedaría encima de otra cosa
    await t.ir('inicio/resumen'); await t.ir('cartera/abonos'); await p.getByRole('button', { name: '＋ Nuevo abono' }).click();
    const elegir = async (nombre) => { await t.v.getByRole('combobox', { name: 'Cliente' }).fill(nombre); await t.v.getByRole('option', { name: new RegExp('CLIENTE ' + nombre, 'i') }).click(); };
    await p.evaluate(() => { while (fichas.length) fichas.shift()(); }); // la lista del buscador
    await elegir('gama'); await t.dice(t.v.locator('.envio'), 'CLIENTE GAMA no tiene WhatsApp guardado.');
    await p.evaluate(() => UI.olvidar()); await agregar.click(); await p.waitForFunction(() => fichas.length > 0); await elegir('alfa'); await ficha();
    await t.dice(t.v.locator('.envio-det'), 'Al guardar queda listo para enviar al 300 000 0002.');
    await elegir('gama'); await agregar.click(); await ficha(); await t.dice(t.v.locator('.envio-det'), '300 111 2233'); assert.equal(await fichasAbiertas(), habia + 2, 'la que llegó tarde no se abrió');
    await elegir('alfa'); await t.dice(t.v.locator('.envio-det'), '300 000 0002'); await elegir('gama'); await t.dice(t.v.locator('.envio-det'), '300 111 2233');
    await t.v.getByRole('button', { name: 'Cancelar' }).click();

    // cierra la ventana mientras se guarda: no se le abre el recibo encima de otra cosa, pero se le dice que falta enviarlo
    await p.evaluate(() => { const real = API.llamar; API.llamar = (a, d, o) => (a === 'registrarAbono' ? new Promise((ya) => { window.soltar = ya; }) : Promise.resolve()).then(() => real(a, d, o)); });
    await t.ir('cartera/porcobrar'); const antes = await p.evaluate(() => pedidos.length);
    await p.getByRole('button', { name: 'Abonar a CLIENTE ALFA' }).click(); await t.medio('Bancolombia'); await t.valor(10000);
    await t.guardar(); await p.waitForFunction(() => window.soltar); await p.keyboard.press('Escape'); await t.cuantos(p.locator('dialog[open]'), 0);
    await p.evaluate(() => soltar());
    await p.getByText('CLIENTE ALFA abonó $ 10.000 en Bancolombia. Falta enviarle el recibo: está en Cartera › Abonos.').waitFor();
    assert.deepEqual([await p.evaluate(() => pedidos.length), await p.locator('dialog[open]').count()], [antes, 0]);
  }

  // ---------- asistente en el celular: abono en USDT que sobra, repetido y soporte ----------
  async function abonoEnDolares() {
    const t = await entrar('asistente', true), p = t.p, c = await t.debe(DELTA), tasa = (await t.api('getTasa')).valor;
    const escrito = t.v.locator('.num-caja input').first(), final = t.v.locator('.cart-final');
    async function delta() { await t.v.getByRole('combobox', { name: 'Cliente' }).fill('delta'); await t.v.getByRole('option', { name: /CLIENTE DELTA/ }).click(); }
    assert.ok(c.saldo > 0, 'la demostración trae una factura abierta de CLIENTE DELTA');
    await t.ir('cartera/abonos');
    await p.getByRole('button', { name: '＋ Nuevo abono' }).click();
    await delta();
    await t.valor(730000); await t.medio('Wallet USDT');
    await cuando(async () => assert.equal(await escrito.inputValue(), miles(Math.round(730000 / tasa * 100) / 100), 'los pesos escritos pasan a USDT con la tasa del día'));
    await t.v.getByRole('button', { name: /Todo lo que debe/ }).click();
    assert.equal(await t.lee(final), 'No queda debiendo nada', 'los centavos de la tasa se cuadran');
    const usdt = Math.ceil(c.saldo / tasa) + 100.25, sobra = Math.round(usdt * tasa) + c.a_favor - c.saldo;
    await t.valor(miles(usdt));
    assert.equal(await t.lee(final), 'No queda debiendo nada Sobran y quedan a su favor ' + plata(sobra));
    await t.casilla().uncheck(); // sin enviar soporte: queda la ventana con lo que pasó
    await t.guardar();
    await t.dice(t.v, 'Queda saldo a favor');
    await t.v.locator('[data-si]').click();
    await t.dice(t.v, 'Abono guardado', 'en Wallet USDT.', 'A favor ' + plata(sobra));
    assert.equal(await p.evaluate(() => pedidos.length), 0, 'no se abre el recibo');
    await t.v.getByRole('button', { name: 'Enviar soporte (imagen)' }).waitFor();
    const e = await t.api('getEstadoCuenta', { cliente_id: DELTA });
    assert.deepEqual([e.saldo, e.a_favor], [0, sobra]);
    await foto(t, 'sobra-celular');

    // el mismo pago otra vez: el servidor pregunta antes de repetirlo
    await t.v.getByRole('button', { name: 'Otro abono' }).click();
    assert.equal(await t.casilla().isChecked(), true, 'en el siguiente vuelve a salir marcado');
    await delta();
    await t.medio('Wallet USDT'); await t.valor(miles(usdt));
    await t.dice(final, 'Queda a su favor'); // ya llegó la tasa
    await t.guardar(); await t.v.locator('[data-si]').click();
    await t.dice(t.v, /Ya hay un abono igual de CLIENTE DELTA: .* USDT en Wallet USDT .* registrado por Asistente/);
    await t.v.getByRole('button', { name: 'Cancelar' }).click();
    await t.v.getByRole('button', { name: 'Cancelar' }).click();
    await t.cuantos(p.locator('dialog[open]'), 0);
    assert.equal((await t.api('getEstadoCuenta', { cliente_id: DELTA })).a_favor, sobra, 'no se repitió');

    // en la lista: se marca el recibo como enviado; el asistente no ve cómo anular
    const mio = p.locator('.cart-abonos tbody tr', { hasText: miles(usdt) + ' USDT' });
    await t.dice(mio, 'Asistente', 'Sin enviar', plata(sobra) + ' a favor');
    await foto(t, 'abonos-celular'); await t.sano('Abonos');
    await mio.click();
    await t.dice(t.v, 'El administrador puede anularlo', 'CLIENTE DELTA no debe nada');
    assert.equal(await p.locator('[data-accion="anular"]').count(), 0);
    await t.v.getByRole('checkbox', { name: 'Soporte enviado al cliente' }).check();
    await t.dice(t.v, 'Enviado el ');
    await t.v.getByRole('button', { name: 'Cerrar' }).click();
    await t.dice(mio, /Enviado/);
    await p.locator('[data-accion="filtros"]').click();
    await p.locator('.cart-otros [data-id="pendiente"]').click();
    await t.cuantos(mio, 0);
    await t.dedos('.cart-abonos'); await t.dedos('.cart-filtros');
    await p.getByRole('button', { name: 'Estado de cuenta de CLIENTE DELTA' }).click();
    await t.dice(p.locator('main'), 'No debe', 'A favor ' + plata(sobra), 'CLIENTE DELTA no debe ninguna factura');
    await foto(t, 'estado-celular'); await t.sano('Estado de cuenta');
    for (const r of ['cartera/porcobrar', 'cartera/abonos', 'cartera/estado?t=' + ALFA]) {
      await t.ir(r);
      assert.doesNotMatch(await t.lee(p.locator('main')), /costo|ganancia|margen|utilidad|undefined|NaN/i, r);
    }
  }

  // ---------- administrador en el computador: estado de cuenta, abonar a una factura, anular y registrar de nuevo ----------
  async function estadoYAnular() {
    const t = await entrar('admin', false), p = t.p, c = await t.debe(ALFA), fs = c.facturas, otra = fs.slice(1).sort((a, b) => b.saldo - a.saldo)[0];
    assert.ok(otra && otra.saldo > 1200000, 'la demostración trae otra factura abierta de CLIENTE ALFA');
    await t.ir('cartera/estado');
    await p.getByRole('button', { name: 'Estado de cuenta de CLIENTE ALFA' }).click();
    await p.getByRole('button', { name: 'Abonar a la factura ' + otra.numero }).click();
    assert.match(p.url(), /cartera\/estado\?t=TE-000002/);
    await t.medio('Efectivo'); await t.valor(1000000);
    await t.dice(t.v.locator('.cart-a2'), 'Primero la factura ' + otra.numero, 'Queda en ' + plata(otra.saldo - 1000000));
    await foto(t, 'nuevo-pc');
    assert.equal(await t.v.evaluate((d) => d.scrollHeight <= d.clientHeight + 1), true, 'en el computador se ve todo, también el soporte, sin bajar');
    await t.conRecibo('CLIENTE ALFA abonó $ 1.000.000 en Efectivo.');
    await t.dice(p.locator('main'), 'Debe ' + plata(c.saldo - 1000000));
    await t.dice(p.locator('.cart-movs tbody tr').first(), /Abono .*− \$ 1\.000\.000/);

    // los movimientos de hoy: el saldo anterior es el mismo que calcula el servidor
    const hoy = await p.evaluate(() => U.hoyISO()), e = await t.api('getEstadoCuenta', { cliente_id: ALFA, desde: hoy, hasta: hoy }), desde = p.locator('.cart-periodo input[type=date]').first();
    await desde.fill(hoy); await desde.dispatchEvent('change');
    await t.dice(p.locator('.cart-saldos'), 'Saldo anterior ' + plata(e.saldo_anterior));
    await t.cuantos(p.locator('.cart-movs tbody tr'), e.movimientos.length);
    await p.getByRole('button', { name: 'Enviar estado de cuenta' }).click();
    assert.deepEqual(await t.ultimo(), ['doc', 'estado', ALFA, { desde: hoy, hasta: hoy }]);
    const [baja] = await Promise.all([p.waitForEvent('download'), p.locator('.cart-facturas [data-exportar]').click()]);
    assert.match(baja.suggestedFilename(), /^JOTA_estado_cuenta_cliente_alfa_/);
    await foto(t, 'estado-pc'); await t.sano('Estado de cuenta');

    // anular: explica qué pasa, la factura vuelve a deber y se puede registrar otra vez con lo mismo ya escrito
    await t.ir('cartera/abonos');
    const busca = p.getByPlaceholder(/Buscar cliente, factura/), mio = p.locator('.cart-abonos tbody tr', { hasText: 'Factura ' + otra.numero });
    await busca.fill('alfa efectivo 1.000.000');
    await t.cuantos(mio, 1);
    await mio.click();
    await t.v.getByRole('button', { name: 'Anular', exact: true }).click();
    await t.dice(t.v, new RegExp(`La factura ${otra.numero} vuelve a deber .* \\$ 1\\.000\\.000 salen de Efectivo`));
    await t.v.locator('textarea').fill('Se escribió mal el valor');
    await t.v.getByRole('button', { name: 'Anular abono' }).click();
    await t.dice(t.v, 'Anulado: Se escribió mal el valor.', otra.numero + ' debe ' + plata(otra.saldo));
    assert.equal((await t.debe(ALFA)).saldo, c.saldo);
    await foto(t, 'anulado-pc');
    await t.v.getByRole('button', { name: 'Registrarlo de nuevo' }).click();
    await cuando(async () => assert.equal(await t.v.locator('.num-caja input').first().inputValue(), '1.000.000'));
    assert.equal(await t.v.locator('select').evaluate((x) => x.options[x.selectedIndex].text), 'Efectivo');
    await t.dice(t.v.locator('.cart-a2'), 'Primero la factura ' + otra.numero); // conserva la factura que se había escogido
    await t.valor(1200000); await t.conRecibo('abonó $ 1.200.000 en Efectivo');
    assert.equal((await t.debe(ALFA)).saldo, c.saldo - 1200000);

    // se corta la red al anular: la ventana de todas formas muestra que quedó anulado
    await busca.fill('alfa efectivo 1.200.000');
    await t.cuantos(mio, 1); await mio.click();
    await t.v.getByRole('button', { name: 'Anular', exact: true }).click();
    await t.v.locator('textarea').fill('Era de otro cliente');
    await t.cortar('anularAbono'); await t.v.getByRole('button', { name: 'Anular abono' }).click();
    await t.dice(t.v, 'Anulado: Era de otro cliente.');
    await t.cortar(); await t.v.getByRole('button', { name: 'Cerrar' }).click();
    assert.equal((await t.debe(ALFA)).saldo, c.saldo);
    await busca.fill('');
    const anulado = p.locator('.cart-abonos tbody tr', { hasText: 'Se escribió mal el valor' });
    await t.cuantos(anulado, 0, 'el anulado no se muestra…');
    await p.getByLabel('Mostrar los anulados').check();
    await t.dice(anulado, 'Anulado'); // …hasta que se pide
    await t.dice(p.locator('.cart-abonos'), '$ 1.200.000');
    await foto(t, 'abonos-pc'); await t.sano('Abonos');
    await t.ir('cartera/porcobrar'); await foto(t, 'porcobrar-pc'); await t.sano('Por cobrar');
  }

  // ---------- asistente en el computador: cliente que viene de antes de la app, red cortada al guardar y pago atrasado en dólares ----------
  async function deAntes() {
    const VIEJO = 'TE-000900', dia = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    // la 801 vale 10.000.000 y debe 1.000.000, pero nadie cargó los 9.000.000 que ya había pagado; además tiene 2.500.000 a favor sin usar
    const t = await entrar('asistente', false, {
      terceros: [{ id: VIEJO, nombre: 'CLIENTE VIEJO', tipo: 'cliente', ciudad: 'Pereira', activo: true, telefono_whatsapp: '573000000900' }],
      ventas: [[801, 1e7, 1e6, 60], [802, 5e6, 5e6, 20]].map(([n, total, saldo, hace]) => ({ id: 'VE-900' + n, numero: String(n), fecha: dia(hace), cliente_id: VIEJO, tipo: 'credito', total_cop: total, saldo, estado: 'abierta' })),
      abonos: [{ id: 'AB-900001', fecha: dia(40), tercero_id: VIEJO, moneda: 'COP', monto_moneda: 2500000, monto_cop: 2500000, usuario: 'migracion' }]
    }), p = t.p, main = p.locator('main'), movs = p.locator('.cart-movs tbody tr');
    await t.ir('cartera/estado?t=' + VIEJO);
    await t.dice(main, 'Debe $ 6.000.000', 'A favor $ 2.500.000', 'Total a pagar $ 3.500.000');
    await t.dice(movs.first(), 'Factura 802', '$ 3.500.000'); // el último saldo es lo que de verdad debe
    await movs.filter({ hasText: 'Pagos anteriores · factura 801' }).click();
    assert.deepEqual(await t.ultimo(), ['factura', 'VE-900801'], 'lo pagado de antes, sin abono que abrir, abre su factura');

    await p.getByRole('button', { name: 'Usar el saldo a favor' }).click();
    await t.dice(t.v, /Factura 801 .* Queda pagada .* Factura 802 .* Queda en \$ 3\.500\.000 .* Queda debiendo \$ 3\.500\.000/);
    await foto(t, 'usar-a-favor-pc');
    await t.v.getByRole('button', { name: 'Usarlo' }).click();
    await t.dice(main, 'Se usó el saldo a favor de CLIENTE VIEJO.', 'Debe $ 3.500.000 1 factura');
    assert.equal(await p.locator('[data-accion="usar-favor"]').count(), 0);

    // se corta la red al guardar: se busca el abono y se muestra igual, sin repetirlo
    const suyos = async () => (await t.api('listarAbonos', { cliente_id: VIEJO, texto: '500.000 efectivo' })).abonos.length;
    await p.locator('main [data-accion="abonar"]').first().click();
    await t.medio('Efectivo'); await t.valor(500000);
    await t.cortar('registrarAbono');
    await t.conRecibo('Este abono ya había quedado guardado; no se repitió. CLIENTE VIEJO abonó $ 500.000 en Efectivo.', 'Queda debiendo $ 3.000.000');
    assert.equal(await suyos(), 1);
    await t.dice(main, 'Debe $ 3.000.000');

    // si sigue sin red, lo dice con claridad y no invita a registrarlo otra vez. De paso, un pago atrasado en dólares avisa que la tasa es la de hoy
    await p.locator('main [data-accion="abonar"]').first().click();
    await t.medio('Wallet USDT'); await t.valor(100);
    const tasa = t.v.locator('.campo', { hasText: 'Tasa del día' }), fecha = t.v.locator('input[type=date]');
    await cuando(async () => assert.notEqual(await tasa.locator('input').inputValue(), ''));
    assert.doesNotMatch(await t.lee(tasa), /Es la de hoy/);
    await fecha.fill(dia(9)); await fecha.dispatchEvent('change');
    await t.dice(tasa, 'Es la de hoy. Si el día del pago era otra, cámbiela.');
    await tasa.locator('input').fill('3500');
    assert.doesNotMatch(await t.lee(tasa), /Es la de hoy/);
    await t.dice(t.v.locator('.cart-final'), 'Queda debiendo $ 2.650.000');
    await t.cortar('registrarAbono', 'listarAbonos'); await t.guardar();
    await t.dice(t.v, 'El abono quedó guardado, pero se cortó la conexión antes de mostrarlo. Está en la lista de abonos: no lo registre otra vez.');
    await t.cortar(); await t.v.getByRole('button', { name: 'Listo' }).click();
    await t.dice(main, 'Debe $ 2.650.000');
    await foto(t, 'estado-asistente-pc'); await t.sano('Estado de cuenta');
    for (const r of ['cartera/porcobrar', 'cartera/abonos', 'cartera/estado?t=' + VIEJO]) {
      await t.ir(r);
      assert.doesNotMatch(await t.lee(main), /costo|ganancia|margen|utilidad|undefined|NaN/i, r);
    }
  }

  await cobrarYAbonar();
  await abonoEnDolares();
  await estadoYAnular();
  await deAntes();
};
