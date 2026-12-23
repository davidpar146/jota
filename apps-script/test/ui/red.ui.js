'use strict';
/**
 * Con mal internet, dos personas a la vez y dedos rápidos. Aquí la app le habla al servidor por la red (../red.js), como en la vida real, y no en la demostración:
 * se pierde la respuesta, se cierra la ventana o la pantalla mientras guarda, vence la sesión, otro acaba de vender ese equipo, o se toca dos veces.
 */
const { red } = require('../red');

const luhn = (b) => { let s = 0; for (let i = 0; i < 14; i++) { let d = +b[13 - i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } s += d; } return b + ((10 - (s % 10)) % 10); };
const imei = (n) => luhn('3599' + String(7000000000 + n * 37));
const plano = (s) => String(s).replace(/[\u00a0\u2060]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Un lector de pistola escribe todo el código en milésimas. Con la máquina ocupada, el navegador de la prueba se demora más en cada tecla y la app creería que lo están escribiendo a mano:
 * la hora de esas teclas la pone la prueba.
 */
async function lector(p, x) {
  await p.evaluate(() => {
    if (!window.jotaTeclas) {
      const real = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp').get, horas = new WeakMap(); let antes = 0; window.jotaTeclas = { van: -1 };
      Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get() {
        if (!horas.has(this) && (this.type === 'input' || this.type === 'keydown') && window.jotaTeclas.van >= 0) { antes = window.jotaTeclas.van++ ? antes + 8 : real.call(this); horas.set(this, antes); }
        return horas.has(this) ? horas.get(this) : real.call(this);
      } });
    }
    window.jotaTeclas.van = 0;
  });
  await p.keyboard.type(x);
  await p.evaluate(() => { window.jotaTeclas.van = -1; });
}

module.exports = async ({ assert, foto }) => {
  const abiertas = [];
  const nueva = async (o) => { const r = await red(o); abiertas.push(r); return r; };
  try {
    await Promise.all([guardados(), mientrasGuarda(), pistola(), pistolaEnListas(), dosPersonas(), yaCambio(), dedos(), versionNueva(), otroMes(), otroCliente(), espere(), sinInternet(), loPesado()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  /** Google se demora y la persona sigue: lo que ya no alcanza a ir no se deja tocar (antes se borraba, y a veces decía que había quedado); donde se puede seguir leyendo equipos, no se pierde ninguno. */
  async function mientrasGuarda() {
    const r = await nueva(), a = await r.persona({ rol: 'admin', movil: true }), p = a.page, main = p.locator('main'), v = p.locator('dialog[open]').last(); p.setDefaultTimeout(12000);
    /** Toca el campo con el dedo y escribe, como una persona. → lo que quedó escrito */
    const escribir = async (campo, t) => { await campo.scrollIntoViewIfNeeded(); const q = await campo.boundingBox(); await p.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2); await p.keyboard.press('Control+A'); await p.keyboard.type(t); return (await campo.inputValue()).replace(/\./g, ''); };
    const llega = async () => { r.soltar(); r.sinFallas(); await a.quieto(); };

    // una pantalla: el margen del segundo cliente no entra mientras se guarda el del primero, y al terminar se cuenta solo lo que quedó
    await a.ir('ventas/margenes'); const cli = (i) => main.locator('.prc-clientes tbody tr').nth(i), margen = (i) => cli(i).locator('input'), quedo = (n) => r.env.filas('terceros').filter((t) => t.margen_valor === n).length;
    await cli(0).locator('[data-id="pct"]').click(); assert.equal(await escribir(margen(0), '11'), '11'); r.falla('guardarMargenes', 'noSale', 2); await main.getByRole('button', { name: 'Guardar cambios' }).click();
    await main.getByText('Sin conexión con el servidor').waitFor(); assert.equal(await escribir(margen(0), '12'), '12', 'si no quedó, se puede seguir escribiendo');
    r.falla('guardarMargenes', 'retenida', 1); await main.getByRole('button', { name: 'Guardar cambios' }).click(); await main.getByText('Guardando…').waitFor();
    assert.equal(await escribir(margen(1), '13'), ''); assert.equal(await cli(1).evaluate((x) => !!x.closest('[inert]')), true); await llega();
    await main.getByText('Guardado: 1 cliente con margen nuevo.').waitFor(); assert.deepEqual([quedo(12), quedo(13)], [1, 0]); assert.equal(await escribir(margen(1), '13'), '13'); await main.getByRole('button', { name: 'Descartar' }).click();
    // una venta: el equipo que se lee mientras se guarda no aparece como si fuera en la factura
    const libres = r.env.filas('equipos').filter((e) => e.estado === 'disponible' && e.costo_total);
    await a.ir('ventas/nueva'); await main.getByRole('combobox', { name: 'Cliente' }).fill('beta'); await p.getByRole('option', { name: /BETA/ }).first().click();
    await main.locator('.imei-input').fill(libres[0].imei); await main.locator('.imei-input').press('Enter'); await main.locator('[data-linea]').waitFor(); await p.waitForTimeout(400); await a.quieto();
    r.falla('crearVenta', 'retenida', 1); await main.locator('[data-guardar-venta]').click(); await main.getByText('Guardando…').waitFor(); await escribir(main.locator('.imei-input'), libres[1].imei); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    assert.equal(await main.locator('[data-linea]').count(), 1); await foto(a, 'guardando-venta'); await llega(); await main.locator('[data-venta-guardada]').getByText('1 equipo').first().waitFor();
    // una ventana: igual, pero se puede cerrar
    await a.ir('finanzas/bancos'); await main.locator('[data-accion="entro"]').first().click(); const valor = v.locator('.num-caja input').first(); await valor.fill('360000'); await v.getByRole('button', { name: 'Aporte del socio' }).click();
    r.falla('registrarMovimiento', 'retenida', 1); await v.getByRole('button', { name: 'Guardar entrada' }).click(); await v.getByText('Guardando…').waitFor(); assert.equal(await escribir(valor, '999000'), '360000'); assert.equal(await v.getByRole('button', { name: 'Cancelar' }).isEnabled(), true);
    await llega(); await p.getByText('Entraron $ 360.000').waitFor();

    // un pedido: si termina de guardarse cuando ya está haciendo una venta, se le dice ahí y no lo saca de ella
    const elige = async (n, x) => { const c = main.getByRole('combobox', { name: n }).first(); await c.click(); await c.fill(x); await p.getByRole('option').first().click(); };
    await a.ir('compras/pedidos?nuevo=1'); await elige('Proveedor', 'usa'); await elige('Producto', 'iphone 17'); await main.getByLabel('Cantidad').first().fill('2'); await main.getByLabel(/^Valor de cada uno/).first().fill('900'); await main.getByLabel(/^Tasa de ese día/).first().fill('3650');
    r.falla('guardarPedido', 'retenida', 1); await main.getByRole('button', { name: 'Guardar pedido' }).click(); await main.getByText('Guardando…').waitFor(); await a.ir('ventas/nueva'); await elige('Cliente', 'gama'); await llega();
    await main.getByText(/^Pedido P-\d+ guardado: 2 equipos/).waitFor(); assert.equal(await p.evaluate(() => location.hash), '#ventas/nueva'); assert.equal(await main.getByRole('combobox', { name: 'Cliente' }).first().inputValue(), 'CLIENTE GAMA');

    // el lote: mientras se registra se siguen leyendo cajas. Las nuevas quedan para el siguiente
    const cajas = [901, 902, 903, 904, 991, 992].map(imei), hay = (l) => l.map((x) => r.env.filas('equipos').filter((e) => String(e.imei) === x).length), titulo = async () => plano(await main.locator('h2', { hasText: 'Lote ·' }).innerText());
    const leer = async (x) => { await main.getByLabel('IMEI 1', { exact: true }).fill(x); await main.locator('[data-agregar]').click(); await main.locator('td', { hasText: x }).waitFor(); }, registrar = async () => { await main.locator('[data-registrar-lote]').click(); await v.locator('[data-si]').click(); };
    await a.ir('compras/lote'); await main.getByLabel('Producto (modelo)').fill('IPHONE 15'); await leer(cajas[0]); await leer(cajas[1]); await a.quieto();
    r.falla('recibirLote', 'retenida', 1); await registrar(); await main.getByText('Guardando…').waitFor(); await leer(cajas[2]); await llega();
    await main.getByText('El que agregó después queda en el lote, sin registrar todavía.').waitFor(); assert.deepEqual([hay(cajas), await titulo()], [[1, 1, 0, 0, 0, 0], 'Lote · 1 equipo']); await foto(a, 'lote-sigue');
    // y si se pierde la respuesta, se agrega otra y se vuelve a tocar Registrar: la que no había ido tampoco se pierde
    r.falla('recibirLote', 'sinRespuesta', 2); await registrar(); await main.getByText('Sin conexión con el servidor').waitFor(); await leer(cajas[3]); await registrar();
    await v.getByText('el primer intento sí se había guardado').waitFor(); await v.getByRole('button', { name: 'Entendido' }).click(); assert.deepEqual([hay(cajas), await titulo()], [[1, 1, 1, 0, 0, 0], 'Lote · 1 equipo']);
    await registrar(); await main.getByText('Listo: IPHONE 15 quedó registrado').waitFor(); assert.deepEqual([hay(cajas), await titulo()], [[1, 1, 1, 1, 0, 0], 'Lote · 0 equipos']);
    // ni aunque el servidor solo alcance a contestar que lo primero ya había quedado
    await leer(cajas[4]); r.falla('recibirLote', 'sinRespuesta', 2); await registrar(); await main.getByText('Sin conexión con el servidor').waitFor(); await leer(cajas[5]); r.falla('recibirLote', 'nula'); await registrar();
    await main.getByText('Quedó guardado. La respuesta tardó en llegar').waitFor(); await v.getByRole('button', { name: 'Entendido' }).click(); await a.quieto(); assert.deepEqual([hay(cajas), await titulo()], [[1, 1, 1, 1, 1, 0], 'Lote · 1 equipo']);

    // recepción de a uno, con el lector de pistola: el anterior termina de registrarse a mitad de la lectura del que sigue
    const uno = imei(905), dos = imei(906), campo = main.getByLabel('IMEI leído'); await a.ir('compras/recepcion'); await main.getByLabel('Producto (modelo)').fill('IPHONE 15'); await a.quieto();
    r.falla('recibirEquipo', 'retenida', 1); await campo.click(); await lector(p, uno); await p.keyboard.press('Enter'); await main.getByText('Guardando…').waitFor(); assert.equal(await escribir(main.getByLabel('Batería %'), '88'), '', 'la batería del que sigue todavía no: se borraría');
    await campo.click(); await p.keyboard.press('End'); await lector(p, dos.slice(0, 6)); await llega(); await main.getByText('Registrado: IPHONE 15').waitFor(); assert.equal(await campo.inputValue(), dos.slice(0, 6), 'lo que iba leyendo no se borra');
    await lector(p, dos.slice(6)); await p.keyboard.press('Enter'); await main.getByText('(' + dos + ')').waitFor(); await a.quieto(); assert.deepEqual(hay([uno, dos]), [1, 1]);
  }

  /** Con el lector de pistola se lee uno tras otro sin mirar la pantalla: aunque el internet se corte o se demore, todos quedan, una sola vez y con sus datos. */
  async function pistola() {
    const r = await nueva(), a = await r.persona({ rol: 'admin' }), p = a.page, main = p.locator('main'), campo = main.getByLabel('IMEI leído'), falta = main.locator('[data-fila]'), prod = main.getByLabel('Producto (modelo)'), registrar = main.getByRole('button', { name: 'Registrar equipo' }), bateria = main.getByLabel('Batería %'); p.setDefaultTimeout(12000); let k = 950;
    const nuevos = (n) => Array.from({ length: n }, () => imei(k++)), equipos = (x) => r.env.filas('equipos').filter((e) => String(e.imei) === x), leer = async (x) => { await lector(p, x); await p.keyboard.press('Enter'); };
    const aMano = async (x) => { await campo.click(); await campo.press('Control+A'); await p.keyboard.type(x, { delay: 90 }); await p.keyboard.press('Enter'); }, corte = () => main.getByText('Sin conexión con el servidor').waitFor(), listo = (x) => main.getByText('(' + x + ') en ').waitFor();
    const una = async (l) => { await a.quieto(); assert.deepEqual(l.map((x) => equipos(x).length), l.map(() => 1)); assert.equal(await campo.inputValue(), ''); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await falta.innerText(), ''); };
    // llega desde un pedido y empieza a leer antes de que baje la lista: esperan y quedan en el pedido
    const o = await a.api('guardarPedido', { proveedor_id: r.env.filas('pedidos')[0].proveedor_id, moneda: 'USDT', fecha: '2026-10-01', tasa: 3500, lineas: [{ producto_id: r.env.filas('productos')[0].id, cantidad: 2, valor_unit: 500 }] });
    let l = nuevos(2); r.falla('pedidosAbiertos', 'antes'); await p.evaluate((x) => { location.hash = '#compras/recepcion?p=' + x; }, o.id); await campo.click(); await leer(l[0]); await main.getByText('Buscando el pedido…').waitFor(); await leer(l[1]); await falta.getByText(l[1]).waitFor(); r.soltar(); await listo(l[1]); await una(l);
    assert.deepEqual(l.map((x) => equipos(x)[0].pedido_linea_id), [o.lineas[0].id, o.lineas[0].id]);
    await p.getByLabel('¿De qué pedido es').selectOption(''); await prod.fill('IPHONE 15');
    // el primero quedó pero se perdió la respuesta, y lee el siguiente: la batería escrita era solo del primero
    l = nuevos(2); await bateria.fill('88'); await campo.click(); r.falla('recibirEquipo', 'sinRespuesta', 2); await leer(l[0]); await corte(); await leer(l[1]); await listo(l[1]); await una(l);
    assert.deepEqual(l.map((x) => equipos(x)[0].bateria_pct), [88, '']);
    // el primero no salió; la batería que ya escribió es del siguiente
    l = nuevos(2); r.falla('recibirEquipo', 'noSale', 2); await leer(l[0]); await corte(); await bateria.fill('91'); await campo.click(); await campo.press('Control+A'); await leer(l[1]); await listo(l[1]); await una(l);
    assert.deepEqual(l.map((x) => equipos(x)[0].bateria_pct), ['', 91]); assert.equal(await bateria.inputValue(), '');
    // sin internet del todo: se le dice cuáles faltan, no sale sin preguntar, y con un botón entran todos
    l = nuevos(3); r.falla(/recibirEquipo|buscarImei/, 'noSale', 999); await leer(l[0]); await corte(); for (const x of l.slice(1)) { await leer(x); await falta.getByText(x).waitFor(); await falta.getByRole('button').waitFor(); }
    assert.equal(plano(await falta.innerText()), 'Faltan por registrar: ' + [l[2], l[0], l[1]].join(', ') + '. Registrar los 3 que faltan'); await foto(a, 'faltan-por-registrar');
    await p.evaluate(() => { location.hash = '#inicio/resumen'; }); await p.locator('dialog[open]').getByRole('button', { name: 'Cancelar' }).click(); r.sinFallas(); await falta.getByRole('button', { name: 'Registrar los 3 que faltan' }).click(); await listo(l[1]); await una(l);
    // cada uno con el producto que decía cuando lo leyó; al que le falló Google también le toca
    l = nuevos(3); r.falla('recibirEquipo', 'retenida', 1); await leer(l[0]); await main.getByText('Guardando…').waitFor(); for (const x of [1, 2]) { await prod.fill('IPHONE 1' + (5 + x)); await campo.click(); await leer(l[x]); } r.soltar(); await listo(l[2]); await una(l);
    assert.deepEqual(l.map((x) => r.env.fila('productos', equipos(x)[0].producto_id).modelo), ['IPHONE 15', 'IPHONE 16', 'IPHONE 17']);
    l = nuevos(2); r.falla('recibirEquipo', 'interno'); await leer(l[0]); await main.getByText('Error interno del servidor').waitFor(); await leer(l[1]); await listo(l[0]); await una(l);
    // el que apenas se está buscando también va con lo que decía al leerlo; y si el producto apenas lo está escribiendo, no se registra con media palabra
    const modelo = (x) => r.env.fila('productos', equipos(x)[0].producto_id).modelo, carga = (x) => equipos(x)[0].bateria_pct, guardando = () => main.getByText('Guardando…').waitFor();
    l = nuevos(2); await prod.fill('IPHONE 15'); await campo.click(); r.falla('buscarImei', 'retenida'); await leer(l[0]); await prod.fill('IPHONE 16'); r.soltar(); await listo(l[0]);
    await prod.fill(''); await campo.click(); r.falla('buscarImei', 'retenida'); await leer(l[1]); await prod.click(); await p.keyboard.type('IPHO'); r.soltar(); await a.quieto(); assert.equal(equipos(l[1]).length, 0); await p.keyboard.type('NE 17'); await registrar.click(); await listo(l[1]); await una(l); assert.deepEqual(l.map(modelo), ['IPHONE 15', 'IPHONE 17']);
    // la batería que llena para el que esperaba el producto es de ese: no pasa al siguiente ni la hereda el tercero
    l = nuevos(3); await prod.fill(''); await campo.click(); await leer(l[0]); await a.quieto(); await prod.fill('IPHONE 15'); await bateria.fill('87'); await campo.click(); r.falla('recibirEquipo', 'retenida'); await leer(l[1]); await guardando(); await leer(l[2]); r.soltar(); await listo(l[2]); await una(l); assert.deepEqual(l.map(carga), [87, '', '']);
    // y la que alcanza a escribir para el segundo mientras se busca el primero es del segundo
    l = nuevos(2); r.falla('buscarImei', 'retenida'); await leer(l[0]); await bateria.fill('92'); await campo.click(); await leer(l[1]); r.soltar(); await listo(l[1]); await una(l); assert.deepEqual(l.map(carga), ['', 92]);
    // el primero queda a mitad de la lectura del tercero, con otro en la fila: lo que iba entrando no se borra
    l = nuevos(3); r.falla('recibirEquipo', 'retenida'); await leer(l[0]); await guardando(); await leer(l[1]); await lector(p, l[2].slice(0, 6)); r.soltar(); await main.locator('td', { hasText: l[0] }).waitFor(); await a.quieto(); assert.equal(await campo.inputValue(), l[1] + l[2].slice(0, 6)); await lector(p, l[2].slice(6)); await p.keyboard.press('Enter'); await listo(l[1]); await una(l);
    // sin internet vuelve a pasar una caja, ya con otro producto escrito: sigue con el suyo
    l = nuevos(2); r.falla(/recibirEquipo|buscarImei/, 'noSale', 999); await leer(l[0]); await corte(); for (const x of [l[1], l[0]]) { await leer(x); await falta.getByText('En fila').waitFor(); await falta.getByRole('button').waitFor(); await prod.fill('IPHONE 16'); await campo.click(); } r.sinFallas(); await falta.getByRole('button', { name: 'Registrar los 2 que faltan' }).click(); await listo(l[1]); await una(l); assert.deepEqual(l.map(modelo), ['IPHONE 15', 'IPHONE 15']);
    // uno que no pasa la verificación de dígitos, en medio de la fila: con el botón entran él y los demás
    l = nuevos(3); l[1] = l[1].slice(0, 14) + (Number(l[1][14]) + 1) % 10; r.falla('recibirEquipo', 'retenida'); await leer(l[0]); await guardando(); await leer(l[1]); await leer(l[2]); r.soltar(); await main.getByText('no pasa la verificación').waitFor(); await falta.getByRole('button', { name: 'Registrar los 2 que faltan' }).click(); await listo(l[2]); await una(l);
    // lee otro código de la caja y enseguida el bueno
    l = nuevos(1); await leer('194253397168'); await main.getByText('este tiene 12').waitFor(); await leer(l[0]); await listo(l[0]); await una(l);
    // se cortó, y lo que hace es corregir a mano el que escribió mal: el malo no puede quedar por su cuenta; y si ya había quedado, se le dice y el bueno sigue ahí
    r.falla('recibirEquipo', 'noSale', 2); await aMano('DMPMALA1'); await corte(); await aMano('DMPBUENA1'); await listo('DMPBUENA1'); await una(['DMPBUENA1']); assert.equal(equipos('DMPMALA1').length, 0);
    r.falla('recibirEquipo', 'sinRespuesta', 2); await aMano('DMPMALA2'); await corte(); await aMano('DMPBUENA2'); await p.getByText('el primer intento sí se había guardado').waitFor(); await p.getByRole('button', { name: 'Entendido' }).click();
    assert.deepEqual([await campo.inputValue(), equipos('DMPMALA2').length, equipos('DMPBUENA2').length], ['DMPBUENA2', 1, 0]); await registrar.click(); await listo('DMPBUENA2'); await una(['DMPBUENA2']);
    // con la cámara, seguir apuntando a la caja que acaba de quedar no es un error
    await p.evaluate(() => { Scanner.iniciar = (caja, leyo) => { window.camara = leyo; return Promise.resolve({ detener() {} }); }; }); await main.getByRole('button', { name: 'Encender cámara' }).click(); await main.getByRole('button', { name: 'Apagar cámara' }).waitFor();
    l = nuevos(1); await p.evaluate((x) => window.camara(x), l[0]); await listo(l[0]); await p.evaluate((x) => window.camara(x), l[0]); await a.quieto(); assert.doesNotMatch(await main.innerText(), /No se registra otra vez/); await una(l);
    // y mientras la persona escribe el producto, la cámara que sigue viendo la caja no registra nada
    const otra = main.getByRole('button', { name: 'Escanear la siguiente caja' }), ve = (x) => p.evaluate((y) => window.camara(y), x);
    l = nuevos(2); await prod.fill(''); await p.waitForTimeout(1600); await otra.click(); await ve(l[0]); await a.quieto(); assert.equal(await campo.inputValue(), l[0]); await otra.click(); await prod.click(); await p.keyboard.type('IPHO'); for (const x of l) await ve(x); await a.quieto();
    assert.deepEqual(l.map((x) => equipos(x).length), [0, 0]); await p.keyboard.type('NE 15'); await registrar.click(); await listo(l[0]); await una([l[0]]); assert.equal(modelo(l[0]), 'IPHONE 15');
    // sin haber escrito el producto lee dos cajas seguidas: esperan las dos, y con el producto escrito quedan
    l = nuevos(2); await prod.fill(''); await p.waitForTimeout(1600); for (const x of l) { if (await otra.isVisible()) await otra.click(); await ve(x); await a.quieto(); assert.equal(await campo.inputValue(), x); }
    await falta.getByText('Faltan por registrar: ' + l[1] + ', ' + l[0]).waitFor(); await prod.fill('IPHONE 16'); await falta.getByRole('button', { name: 'Registrar los 2 que faltan' }).click(); await listo(l[0]); await una(l); assert.deepEqual(l.map(modelo), ['IPHONE 16', 'IPHONE 16']);
  }

  /** Marcando con el lector: uno que no está en la lista no daña los que se leen después (antes quedaban pegados a ese y no se marcaba ninguno). */
  async function pistolaEnListas() {
    const r = await nueva(), a = await r.persona({ rol: 'asistente' }), p = a.page, main = p.locator('main'); p.setDefaultTimeout(12000); let k = 990;
    const leer = async (x) => { await p.keyboard.type(x); await p.keyboard.press('Enter'); }, libres = r.env.filas('equipos').filter((e) => e.estado === 'disponible' && e.bodega_id === 'BO-000001').map((e) => e.imei), taller = r.env.filas('equipos').filter((e) => e.estado === 'reparacion').map((e) => e.imei);
    const calle = Object.values((await a.api('historialConsignaciones', { estado: 'en_consignacion' })).reduce((m, c) => { (m[c.cliente_id] = m[c.cliente_id] || []).push(c.imei); return m; }, {})).find((l) => l.length > 1);
    // trasladar: el que no está en la lista se busca en el servidor, y mientras tanto se lee el siguiente
    await a.ir('inventario/trasladar'); await main.getByLabel('Escanee o escriba un IMEI para marcarlo').click(); r.falla('buscarImei', 'retenida');
    const raro = imei(k++); await leer(raro); await leer(libres[0]); await main.getByText('1 equipo marcado').waitFor(); await p.keyboard.type(libres[1].slice(0, 7)); r.soltar(); await main.getByText(raro + ': no existe.').waitFor(); await leer(libres[1].slice(7)); await main.getByText('2 equipos marcados').waitFor(); await main.locator('[data-desmarcar]').click();
    for (const [ruta, zona, l, cuenta] of [['ventas/nueva', '.imei-input', libres, '[data-linea]'], ['cartera/consignacion?tab=entregar', '.imei-input', libres, '.cs-elegido'], ['cartera/consignacion', 'input[aria-label="Buscar cliente, modelo o IMEI"]', calle, '.cs-fila.marcada'], ['inventario/servicio', 'input[aria-label=Buscar]', taller, 'td input:checked, .eqp-marca input:checked']]) {
      await p.evaluate((x) => { location.hash = '#' + x; }, ruta); await p.waitForTimeout(150); const sale = p.locator('dialog[open] .btn-peligro, dialog[open] .btn-pri'); if (await sale.count()) await sale.first().click(); await a.quieto();
      await main.locator(zona).first().click(); await leer(imei(k++)); await main.getByText(/no está en (el inventario|consignación|servicio técnico)/).waitFor(); await leer(l[0]); await leer(l[1]); await p.waitForTimeout(150);
      assert.equal(await main.locator(cuenta).count(), 2, ruta); assert.equal(await main.locator(zona).first().inputValue(), '', ruta);
    }
    // consultar varios seguidos desde Inicio: con la ficha de uno abierta, el siguiente abre la suya
    const v = p.locator('dialog[open]'); await p.evaluate(() => { location.hash = '#inicio/resumen'; }); await p.waitForTimeout(150); if (await v.count()) await v.locator('.btn-peligro, .btn-pri').first().click(); await a.quieto(); await main.getByRole('searchbox').first().click();
    for (const x of libres.slice(0, 3).concat(raro)) { await lector(p, x + '\n'); await v.getByText(x).first().waitFor(); assert.equal(await v.count(), 1); }
    await v.getByText('No hay un equipo con el IMEI o serial ' + raro).waitFor(); await v.getByRole('button', { name: 'Cerrar' }).first().click(); assert.equal(await v.count(), 0);
    // buscar un equipo: uno tras otro, abriendo y cerrando cada ficha. Y la garantía de uno ya vendido, después de leer uno que no es de aquí
    const ventana = p.locator('dialog[open]').last(); await a.ir('inventario/general'); await main.getByLabel('Buscar un equipo por IMEI o serie').click();
    for (const x of libres.slice(0, 2)) { await leer(x); await ventana.getByText(x).first().waitFor(); await p.keyboard.press('Escape'); await ventana.waitFor({ state: 'hidden' }); }
    await a.ir('ventas/facturas'); await main.locator('[data-filtro="todas-las-fechas"]').click(); await a.quieto(); const filtro = main.locator('.buscador input').first(); await filtro.click();
    for (const x of r.env.filas('equipos').filter((e) => e.estado === 'vendido').slice(0, 2)) { await leer(x.imei); await p.waitForTimeout(300); assert.deepEqual([await filtro.inputValue(), await main.locator('.vta-lista tbody tr').count()], [x.imei, 1]); }
    await a.ir('inventario/servicio'); await main.locator('[data-accion=registrar]').click(); await ventana.getByLabel(/^¿Es la garantía de uno ya vendido/).click();
    const nada = imei(k++), vendido = r.env.filas('equipos').find((e) => e.estado === 'vendido').imei; await leer(nada); await ventana.getByText('No hay un equipo con el IMEI o serial ' + nada).waitFor(); await leer(vendido); await ventana.getByText(vendido).first().waitFor(); await ventana.getByRole('button', { name: 'Cancelar' }).waitFor();
  }

  /** Una sola vez, pase lo que pase con la respuesta; y siempre se le dice qué pasó. */
  async function guardados() {
    const r = await nueva(), a = await r.persona({ rol: 'admin', movil: true }), p = a.page, v = p.locator('dialog[open]').last();
    p.setDefaultTimeout(12000);
    const hay = (monto) => r.env.filas('movimientos_caja').filter((m) => Number(m.monto) === monto && m.tipo === 'ingreso').length;
    const guardar = v.getByRole('button', { name: 'Guardar entrada' }), valor = v.locator('.num-caja input').first(), cerrar = v.locator('.dlg-cab button');
    const entrada = async (monto) => { await a.ir('finanzas/bancos'); await p.locator('[data-accion="entro"]').first().click(); await valor.fill(String(monto)); await v.getByRole('button', { name: 'Aporte del socio' }).click(); };

    // se guardó, se perdió la respuesta, cerró la ventana y lo volvió a registrar desde cero
    await entrada(310000); r.falla('registrarMovimiento', 'sinRespuesta', 2); await guardar.click();
    await v.getByText('Intente de nuevo: si ya había quedado guardado, no se repite.').waitFor();
    assert.equal(await valor.inputValue(), '310.000', 'lo escrito sigue ahí');
    await cerrar.click(); await p.getByText('No se supo si lo último quedó guardado').waitFor();
    await foto(a, 'en-duda');
    await entrada(310000); await guardar.click(); await p.getByText('Entraron $ 310.000').waitFor();
    assert.equal(hay(310000), 1, 'cerró la ventana y lo repitió: queda una vez');
    // lo mismo, recargando la página; y volviendo a entrar porque venció la sesión
    await entrada(320000); r.falla('registrarMovimiento', 'htmlGuardado', 2); await guardar.click(); await v.getByText('El servidor de Google no respondió bien').waitFor();
    p.once('dialog', (d) => d.accept()); await p.reload(); await p.locator('.btn-jota').waitFor(); await a.quieto();
    await entrada(320000); await a.vencer(); await guardar.click(); await a.entrar('admin');
    assert.equal(await valor.inputValue(), '320.000', 'al volver a entrar, la ventana sigue como la dejó');
    await guardar.click(); await p.getByText('Entraron $ 320.000').waitFor();
    assert.equal(hay(320000), 1, 'recargó y volvió a entrar: queda una vez');
    // registrar otra igual a propósito, sin nada en duda, sí cuenta
    await entrada(320000); await guardar.click(); await p.getByText('Entraron $ 320.000').waitFor(); await a.quieto();
    assert.equal(hay(320000), 2, 'dos aportes iguales de verdad son dos');

    // cierra la ventana mientras guarda: si queda, se le dice; si no queda, vuelve con lo que había escrito
    r.falla('registrarMovimiento', 'retenida', 1); await entrada(330000); await guardar.click(); await v.getByText('Guardando…').waitFor(); await cerrar.click();
    await a.ir('inicio/resumen'); r.soltar(); await p.getByText('Ya quedó guardado lo que hizo en "Entró plata".').waitFor();
    await entrada(340000); r.falla('registrarMovimiento', 'noSale', 2); await guardar.click(); await cerrar.click();
    await v.getByText('Sin conexión con el servidor').waitFor();
    assert.deepEqual([await valor.inputValue(), hay(340000)], ['340.000', 0], 'vuelve la ventana con lo escrito');
    await guardar.click(); await p.getByText('Entraron $ 340.000').waitFor();
    assert.deepEqual([hay(330000), hay(340000)], [1, 1]);

    // si entra otra persona, de lo anterior no queda nada
    await entrada(350000); await a.vencer(); await guardar.click(); await a.entrar('asistente');
    assert.deepEqual([await p.locator('dialog').count(), hay(350000)], [0, 0]);
    assert.doesNotMatch(await p.evaluate(() => document.body.innerText + JSON.stringify(sessionStorage)), /350\.?000|Entró plata/);
    await a.vencer(); await p.reload(); await p.locator('[data-google]').waitFor(); await a.entrar('admin');
    // sale con un guardado en camino (se le advierte) y entra otra persona: falle o quede, a ella no le aparece la ventana, que tiene saldos
    for (const falla of [true, false]) {
      await entrada(351000); r.falla('registrarMovimiento', falla ? 'antes' : 'retenida'); if (falla) r.falla('registrarMovimiento', 'noSale'); const van = r.veces('registrarMovimiento'); await guardar.click(); await v.getByText('Guardando…').waitFor(); await cerrar.click();
      await p.getByRole('button', { name: 'Salir', exact: true }).click(); await v.getByText('Espere a que termine').waitFor(); await v.locator('[data-si]').click(); await a.entrar('asistente'); r.soltar(true);
      while (r.veces('registrarMovimiento') < van + (falla ? 2 : 1)) await p.waitForTimeout(50);
      await p.waitForTimeout(250); assert.equal(await p.locator('dialog').count(), 0); assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /351\.?000|Entró plata|Bancolombia/);
      await p.getByRole('button', { name: 'Salir', exact: true }).click(); await a.entrar('admin');
    }
    const vence = async () => { await a.vencer(); await p.evaluate(() => { API.llamar('getNotificaciones').catch(() => {}); }); await p.locator('[data-google]').waitFor(); };
    // venció con el guardado en camino, y quedó: al volver se le dice, y la ventana no reaparece como si faltara guardarla
    r.falla('registrarMovimiento', 'retenida'); await entrada(352000); await guardar.click(); await v.getByText('Guardando…').waitFor(); await vence(); r.soltar(); await p.waitForTimeout(200); assert.equal(await p.locator('dialog').count(), 0);
    await a.entrar('admin'); await p.getByText('Entraron $ 352.000').waitFor(); assert.deepEqual([await p.locator('dialog').count(), hay(352000)], [0, 1]);
    // ya estaba vencida y cerró la ventana mientras guardaba: al volver a entrar, vuelve con lo que había escrito. Y si en el ingreso toca Atrás, también
    r.falla('registrarMovimiento', 'antes'); await entrada(353000); await guardar.click(); await v.getByText('Guardando…').waitFor(); await cerrar.click(); await a.vencer(); r.soltar(); await p.locator('[data-google]').waitFor(); await a.entrar('admin'); await v.getByText('Su sesión se venció mientras guardaba').waitFor(); assert.equal(await valor.inputValue(), '353.000');
    await vence(); await p.goBack(); await a.entrar('admin'); assert.equal(await valor.inputValue(), '353.000'); await guardar.click();
    // la ventana volvió encima de otra pantalla: igual se le dice que quedó, y lo de atrás se pone al día
    await p.getByText('Ya quedó guardado lo que hizo en "Entró plata".').waitFor(); await p.locator('main').getByText('353.000').first().waitFor(); assert.equal(hay(353000), 1);

    // corregir un equipo cuando la lista de proveedores no llega: no le borra el que tenía
    const e = r.env.filas('equipos').find((x) => x.proveedor_id && !x.pedido_linea_id && x.estado === 'disponible');
    await a.ir('inventario/general'); r.falla('listarTerceros', 'noSale', 50); await p.evaluate(() => UI.olvidar());
    await p.getByLabel('Buscar un equipo por IMEI o serie').fill(e.imei); await p.getByRole('button', { name: 'Buscar', exact: true }).click();
    await p.locator('.eqp-ficha [data-accion=editar]').click(); await v.getByLabel('Nota').fill('Caja con un golpe');
    await v.getByRole('button', { name: 'Guardar cambios' }).click(); await p.getByText('Listo: los datos quedaron corregidos.').waitFor();
    const f = r.env.fila('equipos', e.id);
    assert.deepEqual([f.nota, f.proveedor_id], ['Caja con un golpe', e.proveedor_id]);
    r.sinFallas();
  }

  /** El segundo en llegar recibe un mensaje claro y no pierde lo demás. */
  async function dosPersonas() {
    const r = await nueva(), [a, b] = await Promise.all([r.persona({ rol: 'admin' }), r.persona({ rol: 'asistente', movil: true })]), p = b.page;
    [a, b].forEach((t) => t.page.setDefaultTimeout(12000));
    const eqs = r.env.filas('equipos').filter((e) => e.estado === 'disponible' && e.bodega_id === 'BO-000001').slice(0, 4), vende = (l) => a.api('crearVenta', { cliente_id: 'TE-000003', tipo: 'credito', lineas: l.map((e) => ({ equipo_id: e.id, precio_cop: 9000000 })) });
    assert.equal(eqs.length, 4);

    // los dos venden el mismo equipo
    await b.ir('ventas/nueva'); await p.getByRole('combobox', { name: 'Cliente' }).fill('gama'); await p.getByRole('option', { name: /CLIENTE GAMA/ }).click();
    for (const e of eqs.slice(0, 2)) { await p.fill('.imei-input', e.imei); await p.press('.imei-input', 'Enter'); }
    const precio = (e) => p.locator('[data-linea="' + e.id + '"]').getByRole('textbox', { name: /^Precio de/ });
    await p.waitForFunction((ids) => ids.every((id) => { const n = document.querySelector('[data-linea="' + id + '"] input'); return n && n.value; }), eqs.slice(0, 2).map((e) => e.id));
    await precio(eqs[1]).fill('8765000');
    await vende([eqs[0]]);
    await p.click('[data-guardar-venta]');
    const mal = plano(await p.locator('.vta-msg .error').innerText());
    assert.match(mal, new RegExp(eqs[0].imei)); assert.doesNotMatch(mal, /[A-Z]{2}-\d{6}/, 'sin ids internos');
    assert.deepEqual([await p.getByRole('combobox', { name: 'Cliente' }).inputValue(), await precio(eqs[1]).inputValue()], ['CLIENTE GAMA', '8.765.000'], 'lo demás sigue escrito');
    await foto(b, 'mismo-equipo');
    await p.locator('[data-linea="' + eqs[0].id + '"]').getByRole('button', { name: /^Quitar/ }).click(); await p.click('[data-guardar-venta]'); await p.locator('[data-venta-guardada]').waitFor();

    // traslada dos, y uno se acaba de vender: la lista se pone al día y el otro sigue marcado
    await b.ir('inventario/trasladar'); const marca = (e) => p.locator('input[aria-label="Marcar ' + e.imei + '"]');
    await marca(eqs[2]).check(); await marca(eqs[3]).check(); await p.selectOption('select[aria-label="Bodega de destino"]', 'BO-000002');
    await vende([eqs[2]]);
    await p.click('[data-trasladar]'); await p.locator('dialog[open] [data-si]').click(); await p.locator('.barra-tras-pie .mensajes .error').waitFor(); await marca(eqs[2]).waitFor({ state: 'detached' });
    assert.equal(await marca(eqs[3]).isChecked(), true);
    await foto(b, 'traslado-vendido');
    await p.click('[data-trasladar]'); if (await p.locator('dialog[open] [data-si]').count()) await p.locator('dialog[open] [data-si]').click();
    await p.getByText(/^Listo/).waitFor(); assert.equal(r.env.fila('equipos', eqs[3].id).bodega_id, 'BO-000002');

    // recibe leyendo de corrido con internet lento: no se pierde ninguno, y el que no entró se puede reintentar
    const n = (i) => r.env.filas('equipos').filter((e) => e.imei === imei(i)).length, campo = p.locator('.imei-input');
    const lee = async (i) => { await campo.focus(); await p.keyboard.type(imei(i)); await p.keyboard.press('Enter'); await p.waitForTimeout(120); };
    await b.ir('compras/recepcion'); await p.locator('main').getByLabel('Producto (modelo)').fill('IPHONE 17 256GB NEGRO');
    r.falla('recibirEquipo', 'antes', 1); await lee(1); await lee(2); await lee(3); r.soltar();
    await p.waitForFunction((x) => x.every((i) => document.querySelector('main').innerText.includes(i)), [1, 2, 3].map(imei)); await b.quieto();
    for (let i = 0; i < 40 && n(1) + n(2) + n(3) < 3; i++) await p.waitForTimeout(100);
    assert.deepEqual([n(1), n(2), n(3)], [1, 1, 1], 'los tres quedaron, una vez cada uno');
  }

  /** Otra persona ya lo cambió y aquí se seguía viendo como antes: además de decirlo, lo que queda a la vista se pone al día, sin perder lo que se estaba haciendo. */
  async function yaCambio() {
    const r = await nueva(), [a, b] = await Promise.all([r.persona({ rol: 'admin', movil: true }), r.persona({ rol: 'asistente', movil: true })]), p = b.page, v = p.locator('dialog[open]').last(), error = v.locator('.aviso.error');
    [a, b].forEach((t) => t.page.setDefaultTimeout(12000));
    const cerrar = async (t) => { await t.page.locator('dialog[open]').last().locator('.dlg-cab button').click(); await t.page.waitForTimeout(150); await t.quieto(); };

    // en la calle: marcó dos y uno ya lo habían devuelto. Al cerrar la ventana, ese sale de la lista y el otro sigue marcado
    await b.ir('cartera/consignacion');
    const [uno, otro] = await p.locator('.cs-cliente').evaluateAll((l) => l.map((c) => [...c.querySelectorAll('.cs-fila')].map((f) => f.getAttribute('data-id'))).filter((x) => x.length > 1)[0]), fila = (id) => p.locator('.cs-fila[data-id="' + id + '"]');
    await fila(uno).locator('input').check(); await fila(otro).locator('input').check();
    await a.aparte('devolverConsignacion', { ids: [uno], bodega_id: 'BO-000001' });
    await p.click('[data-accion=vendio]'); await v.getByRole('button', { name: 'A crédito' }).click(); await v.getByRole('button', { name: 'Registrar venta' }).click();
    await error.waitFor(); assert.match(plano(await error.innerText()), /ya se había devuelto/);
    await cerrar(b); assert.deepEqual([await fila(uno).count(), await fila(otro).locator('input').isChecked()], [0, true]);

    // el cliente que el otro acaba de crear: el botón para usarlo sí aparece, y la venta que estaba armando (con puros toques) no se borra
    await b.ir('ventas/nueva'); const cliente = p.locator('main').getByRole('combobox', { name: 'Cliente' }), suyo = v.locator('[data-usar]');
    const crear = async (n) => { await cliente.click(); await p.locator('.combo-crear').click(); await b.quieto(); await v.getByLabel('Nombre', { exact: true }).fill(n); await p.waitForTimeout(350); };
    for (const i of [0, 1]) await p.locator('.selec-eq').nth(i).click();
    await crear('otro'); await cerrar(b); // la lista de clientes ya quedó leída
    await a.aparte('guardarTercero', { nombre: 'COMERCIAL EJEMPLO', tipo: 'cliente' });
    await crear('comercial ejemplo'); assert.equal(await suyo.count(), 0); await v.locator('.dlg-pie .btn-pri').click(); await error.waitFor(); await suyo.waitFor();
    await cerrar(b); assert.deepEqual([await p.locator('[data-linea]').count(), await p.locator('main').getByRole('button', { name: 'Seguir con esa' }).count()], [2, 0]);
    await crear('comercial ejemplo'); await suyo.click(); assert.deepEqual([await cliente.inputValue(), await p.locator('dialog[open]').count(), await p.locator('[data-linea]').count()], ['COMERCIAL EJEMPLO', 0, 2]);

    // con otro nombre pero el mismo WhatsApp: el servidor pregunta, y al cancelar queda a la mano la ficha que ya existe
    await a.aparte('guardarTercero', { nombre: 'CLIENTE EJEMPLO TRES', tipo: 'cliente', telefono_whatsapp: '3001112233' });
    await crear('tienda de prueba'); await v.getByLabel('WhatsApp').fill('3001112233'); await v.locator('.dlg-pie .btn-pri').click(); await v.getByText('ya está en la ficha de CLIENTE EJEMPLO TRES').waitFor();
    await v.locator('.dlg-pie').getByRole('button', { name: 'Cancelar' }).click(); await suyo.click(); assert.deepEqual([await cliente.inputValue(), await p.locator('dialog[open]').count()], ['CLIENTE EJEMPLO TRES', 0]);

    // el otro ya había registrado ese mismo abono: dice que no es otro y, al cerrar, el estado de cuenta ya lo muestra
    const debe = (await a.aparte('listarVentas', {})).ventas.find((x) => x.saldo > 400000 && x.estado !== 'anulada');
    await b.ir('cartera/estado?t=' + debe.cliente_id); await p.locator('main [data-accion=abonar]').first().click(); await b.quieto(); await v.getByLabel('Medio de pago').selectOption({ label: 'Efectivo' }); await v.locator('.cart-a1 .num-caja input').first().fill('317000');
    await a.aparte('registrarAbono', { cliente_id: debe.cliente_id, medio_id: await v.getByLabel('Medio de pago').inputValue(), monto: 317000 });
    await v.getByRole('button', { name: 'Guardar abono' }).click(); await v.getByText('Ya hay un abono igual').waitFor(); await v.locator('.dlg-pie').getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await v.locator('.cart-a1 .num-caja input').first().inputValue(), '317.000'); await cerrar(b); await p.locator('main').getByText('317.000').first().waitFor();

    // iba a pagar una factura que acaban de anular: se le dice, sigue lo escrito, y al guardar otra vez queda uno solo, en las que sí debe
    const f = (await a.aparte('listarVentas', {})).ventas.find((x) => x.saldo > 0 && x.numero && x.estado !== 'anulada');
    await b.ir('cartera/estado?t=' + f.cliente_id); await p.locator('main [data-accion=abonar]').first().click(); await b.quieto();
    await v.locator('[data-f="' + f.id + '"]').click(); await v.getByLabel('Medio de pago').selectOption({ label: 'Efectivo' }); await v.locator('.cart-a1 .num-caja input').first().fill('123000');
    // el dueño, en otro equipo, la tiene abierta y también la va a anular
    await a.ir('ventas/facturas'); await a.page.click('[data-filtro="todas-las-fechas"]'); await a.quieto(); await a.page.locator('main .buscador input').fill(f.numero);
    const renglon = a.page.locator('.vta-lista tbody tr').filter({ hasText: f.numero }).first(); await a.page.waitForTimeout(300); await renglon.click(); await a.quieto();
    const ficha = a.page.locator('dialog.vta-ficha'), motivo = a.page.locator('dialog[open]').last(); await ficha.getByRole('button', { name: 'Anular', exact: true }).click(); await motivo.getByLabel('Motivo').fill('Se equivocó de cliente');
    await a.aparte('anularVenta', { id: f.id, motivo: 'Era de otro cliente' });
    await motivo.locator('.dlg-pie .btn-peligro').click(); await motivo.locator('.aviso.error').waitFor(); await cerrar(a);
    await ficha.getByText('Anulada', { exact: true }).waitFor(); assert.equal(await ficha.getByRole('button', { name: 'Anular', exact: true }).count(), 0, 'la factura abierta ya se ve anulada');
    await cerrar(a); assert.match(plano(await renglon.innerText()), /Anulada/); assert.equal(await a.page.locator('main .buscador input').inputValue(), f.numero, 'y la lista también, sin perder la búsqueda');
    await v.getByRole('button', { name: 'Guardar abono' }).click(); await error.waitFor(); await v.getByText('Este abono paga las otras facturas del cliente.').waitFor();
    assert.deepEqual([await v.locator('[data-f="' + f.id + '"]').count(), await v.locator('.cart-a1 .num-caja input').first().inputValue()], [0, '123.000']);
    await foto(b, 'abono-factura-anulada');
    await v.getByRole('button', { name: 'Guardar abono' }).click(); await v.getByText('Abono guardado').waitFor(); assert.equal(r.env.filas('abonos').filter((x) => Number(x.monto_cop) === 123000).length, 1);
    await cerrar(b);

    // el dueño va a pagar una deuda que ya pagó desde otro aparato: esa ficha no se vuelve a leer sola, pero al cerrarla la lista sí queda al día
    const d = (await a.aparte('listarPorPagar', {})).cuentas.find((x) => x.pendiente > 0 && x.moneda === 'COP'), w = a.page.locator('dialog[open]').last(), pesos = r.env.filas('cuentas').find((x) => (x.moneda || 'COP') === 'COP').id;
    await a.ir('compras/porpagar'); const deudas = () => a.page.locator('main tbody tr').filter({ hasText: d.proveedor }).filter({ hasText: 'Sin pagar' }).count(), hay = await deudas(); assert.ok(hay > 0);
    await a.page.locator('main tbody tr').filter({ hasText: d.proveedor }).filter({ hasText: 'Sin pagar' }).first().click(); await a.aparte('pagarProveedor', { cxp_id: d.id, cuenta_id: pesos, monto: d.pendiente, fecha: d.fecha, confirmar_saldo: true });
    await w.locator('[data-accion=pagar]').click(); await w.locator('select').first().selectOption({ index: 1 }); await w.getByRole('button', { name: 'Guardar pago' }).click(); await w.getByText('ya está pagada').waitFor();
    await cerrar(a); assert.equal(await deudas(), hay); await cerrar(a); assert.equal(await deudas(), hay - 1);

    // una entrega de dos, y uno se acaba de vender: queda señalado, y el resto como estaba
    const eqs = r.env.filas('equipos').filter((e) => e.estado === 'disponible' && e.bodega_id === 'BO-000001').slice(0, 2), sel = (e) => p.locator('.cs-elegido[data-eq="' + e.id + '"]');
    await b.ir('cartera/consignacion?tab=entregar'); await cliente.click(); await cliente.fill('gama'); await p.getByRole('option').first().click();
    for (const e of eqs) { await p.fill('.imei-input', e.imei); await p.press('.imei-input', 'Enter'); }
    await b.quieto(); await p.waitForTimeout(300); await b.quieto(); await sel(eqs[1]).locator('.num-caja input').first().fill('7654000');
    await a.aparte('crearVenta', { cliente_id: 'TE-000003', tipo: 'credito', lineas: [{ equipo_id: eqs[0].id, precio_cop: 9000000 }], confirmar_bajo_minimo: true });
    const entregar = p.locator('main .barra-total').getByRole('button', { name: 'Entregar' }); await entregar.click(); await sel(eqs[0]).getByText('Ya no está disponible. Quítelo de la lista.').waitFor();
    await p.fill('.imei-input', eqs[0].imei); await p.locator('.selec-lista').getByText('Ningún equipo coincide.').waitFor(); await p.fill('.imei-input', ''); // tampoco queda para elegirlo otra vez
    assert.doesNotMatch(plano(await sel(eqs[1]).innerText()), /Ya no está disponible/);
    await foto(b, 'entrega-uno-vendido');
    await sel(eqs[0]).getByRole('button', { name: /^Quitar/ }).click(); await entregar.click(); await v.getByText(/recibió 1 equipo/).waitFor();
    assert.deepEqual(r.env.filas('consignaciones').slice(-1).map((x) => [x.equipo_id, Number(x.precio_pactado)]), [[eqs[1].id, 7654000]]); await cerrar(b);

    // recibe un pedido que acaban de anular: el pedido sale de la lista, se le dice, y lo leído sigue en el lote
    const ped = await a.aparte('guardarPedido', { proveedor_id: 'TE-000006', moneda: 'USDT', tasa: 3600, lineas: [{ producto_id: r.env.filas('productos')[0].id, cantidad: 2, valor_unit: 500 }] });
    await b.ir('compras/lote?p=' + ped.id); const cual = p.locator('[data-pedido] select'), esta = () => cual.evaluate((s, n) => [...s.options].some((x) => x.text.includes(n)), ped.numero); assert.equal(await esta(), true);
    await p.getByLabel('IMEI 1', { exact: true }).fill(imei(9)); await p.click('[data-agregar]'); await b.quieto(); await a.aparte('anularPedido', { id: ped.id, motivo: 'No llegó' });
    await p.click('[data-registrar-lote]'); await v.locator('[data-si]').click(); await p.getByText('Ese pedido ya no tiene equipos por llegar. Puede elegir otro o recibir sin pedido.').waitFor();
    assert.deepEqual([await esta(), await cual.inputValue(), plano(await p.getByRole('heading', { name: /^Lote/ }).innerText())], [false, '', 'Lote · 1 equipo']);
  }

  /** Pasa a otro mes y ese no llega (o se demora): las cifras del anterior no se quedan bajo el título de este, ni vuelven al tocar un filtro. */
  async function otroMes() {
    const r = await nueva(), a = await r.persona({ rol: 'admin', movil: true }), p = a.page, main = p.locator('main');
    p.setDefaultTimeout(12000);
    const cifras = async () => plano(await main.innerText()).match(/\$ [\d.]{7,}|\b\d+ (?:facturas?|abonos?|gastos?)\b|(?:Todas|Todos) \d+/g) || [];
    for (const [ruta, accion, buscar, fijas] of [['ventas/facturas', 'listarVentas', 'Número, cliente'], ['cartera/abonos', 'listarAbonos', 'Buscar cliente, factura'], ['finanzas/gastos', 'listarGastos', 'Buscar por descripción', /por revisar|por pagar/],
      ['cartera/consignacion?tab=historial', 'historialConsignaciones', 'Buscar modelo'], ['finanzas/bancos', 'getMovimientos', 'Buscar movimientos', /./], ['finanzas/resumen', 'getResumen', 'no tiene buscador']]) {
      await a.ir('inicio/resumen'); await a.ir(ruta);
      const caja = main.locator('input[aria-label^="' + buscar + '"], input[placeholder^="' + buscar + '"]').first(), mes = async () => (await main.locator('.periodo-txt').innerText()).toLowerCase();
      const antes = await cifras(), avisos = fijas ? plano((await main.locator('.aviso').allInnerTexts()).filter((x) => fijas.test(x)).join(' ')) : '', quietas = fijas ? antes.filter((x) => ruta === 'finanzas/bancos' || avisos.includes(x)) : [], suyas = antes.filter((x) => !quietas.includes(x)); // las tarjetas de las cuentas, "por revisar" y "por pagar" no son del mes
      const lista = ruta === 'finanzas/bancos' ? main.locator('.bco-panel') : main, viejo = ruta === 'finanzas/bancos' ? plano(await lista.locator('.bco-kpis').innerText()) : null;
      const limpia = async (cuando) => { const t = plano(await lista.innerText()); suyas.forEach((x) => assert.ok(!t.includes(x), ruta + ' ' + cuando + ' sigue mostrando ' + x)); if (viejo) assert.ok(!t.includes(viejo), ruta + ' ' + cuando + ': ' + viejo); };
      assert.ok(suyas.length || viejo, ruta + ' tiene cifras');
      r.falla(accion, 'noSale', 2); const estaba = await mes(); await main.getByRole('button', { name: 'Anterior', exact: true }).click();
      assert.notEqual(await mes(), estaba); await limpia('mientras carga');
      await main.getByText('Sin conexión con el servidor').waitFor(); await limpia('sin conexión');
      if (await caja.isVisible()) { await caja.fill('a'); await p.waitForTimeout(350); await limpia('al buscar'); await caja.fill(''); await p.waitForTimeout(350); }
      await limpia('al borrar la búsqueda'); assert.equal(await main.getByText('Sin conexión con el servidor').count(), 1, ruta + ': el aviso no se borra solo');
      if (ruta === 'ventas/facturas') await foto(a, 'otro-mes-no-llega');
      await main.getByRole('button', { name: 'Intentar de nuevo' }).click(); await a.quieto();
      assert.equal(await main.getByText('Sin conexión con el servidor').count(), 0); assert.notDeepEqual(await cifras(), antes, ruta + ' ya muestra el otro mes');
      // de vuelta al mes en curso: otra vez lo de antes, y nada se quedó pegado
      await main.getByRole('button', { name: 'Siguiente', exact: true }).click(); await a.quieto(); assert.deepEqual(await cifras(), antes);
    }
  }

  /** Tocan Guardar antes de que llegue algo que hace falta: se le dice que espere, y cuando llega (o no llega) el aviso cambia por lo que sigue. Antes se borraba solo, como si hubiera guardado, o se quedaba en "espere" para siempre. */
  async function espere() {
    const r = await nueva(), a = await r.persona({ movil: true }), p = a.page, main = p.locator('main'), v = p.locator('dialog[open]').last(), libre = r.env.filas('equipos').find((e) => e.estado === 'disponible' && e.bodega_id === 'BO-000001'); p.setDefaultTimeout(12000);
    const toca = (n) => p.getByRole('button', { name: n, exact: true }).last().click(), elige = async (campo, texto) => { const c = main.getByRole('combobox', { name: campo }).first(); await c.click(); await c.fill(texto); await p.getByRole('option').first().click(); };
    // los precios, y tocando en el mismo instante en que se agregó el equipo
    for (const [ruta, boton] of [['ventas/nueva', 'Guardar venta'], ['cartera/consignacion?tab=entregar', 'Entregar']]) {
      await a.ir(ruta); await elige('Cliente', 'beta'); await a.quieto(); r.falla('cotizar', 'retenida', 1);
      await p.evaluate(([i, b]) => { const c = document.querySelector('main .imei-input'); c.value = i; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); [...document.querySelectorAll('main button')].filter((x) => x.textContent === b).pop().click(); }, [libre.imei, boton]);
      await main.getByText(/^(Espere un segundo: se están|Un momento: se está) calculando/).waitFor(); await p.waitForTimeout(500); r.soltar(); await main.getByText('Ya llegaron los precios. Revíselos y toque "' + boton + '".').waitFor(); await main.getByRole('button', { name: /^Quitar / }).last().click(); await a.ir('inicio/resumen');
    }
    // no llegan los precios, y al volver a pedirlos ya no dice que falta escribirlos
    await a.ir('ventas/nueva'); if (await main.getByRole('button', { name: 'Descartarla' }).count()) await main.getByRole('button', { name: 'Descartarla' }).click(); await elige('Cliente', 'beta'); await a.quieto(); r.falla('cotizar', 'antes', 1); r.falla('cotizar', 'noSale', 2); await main.locator('.imei-input').first().fill(libre.imei); await p.keyboard.press('Enter'); await p.waitForTimeout(400); await toca('Guardar venta'); await main.getByText('Espere un segundo').waitFor();
    r.soltar(true); await main.getByText('No llegaron los precios. En cada equipo puede escribirlo o volver a pedirlo.').waitFor();
    await toca('Guardar venta'); await main.getByText('Escriba el precio de ').waitFor(); r.sinFallas(); await main.getByRole('button', { name: 'inténtelo otra vez.' }).click(); await main.getByText('Ya llegaron los precios.').waitFor(); await main.locator('.vta-x').first().click();
    // abono desde una factura: lo que debe
    const f = (await a.api('getCartera')).find((x) => x.facturas.length).facturas[0]; await a.ir('ventas/facturas?v=' + f.id); await v.getByRole('button', { name: 'Abonar' }).waitFor(); await p.evaluate(() => UI.olvidar()); r.falla('getCartera', 'retenida', 1); await toca('Abonar');
    await toca('Guardar abono'); await v.getByText('Espere un momento: se está consultando lo que debe.').waitFor(); r.soltar(); await v.getByText('Ya se ve lo que debe. Complete el abono y toque "Guardar abono".').waitFor(); assert.equal(await v.getByText('Espere un momento').count(), 0); await toca('Cancelar');
    await p.evaluate(() => UI.olvidar()); r.falla('getCartera', 'noSale', 4); await toca('Abonar'); await v.getByText('Sin conexión con el servidor').waitFor(); assert.equal(await v.getByText('Consultando lo que debe').count(), 0, 'no dice que está consultando si ya no está');
    await toca('Guardar abono'); await v.getByText('Espere un momento').waitFor(); await v.getByText('Sin conexión con el servidor').waitFor(); await toca('Consultar otra vez lo que debe'); await v.getByText(/en \d+ facturas?\./).waitFor(); await toca('Cancelar'); await v.getByRole('button', { name: 'Cerrar' }).first().click();
    // pedido: sin la lista de productos no se ofrece crear uno que tal vez ya está, y las cuentas se pueden volver a pedir
    const deja = async (n) => { await p.evaluate(() => { UI.olvidar(); location.hash = '#inicio/resumen'; }); await a.quieto(); for (const x of n) r.falla(x, 'noSale', 2); await p.evaluate(() => { location.hash = '#compras/pedidos?nuevo=1'; }); await main.getByText('No se pud').waitFor(); };
    await deja(['listarProductos', 'listarEquipos']); const prod = main.getByRole('combobox', { name: 'Producto' }).first(); await prod.fill('iphone 17 pro'); await main.getByText('No llegó la lista. Toque para intentar de nuevo').waitFor(); assert.equal(await main.getByText('Es nuevo').count(), 0);
    r.falla('listarProductos', 'retenida', 1); await main.getByText('No llegó la lista. Toque para intentar de nuevo').click(); await main.getByText('Cargando la lista…').waitFor(); assert.equal(await main.getByText('Es nuevo').count(), 0); r.soltar(); await p.getByRole('option').first().click(); assert.equal(await main.locator('.aviso.error').count(), 0, 'el error de antes se quita');
    await elige('Proveedor', 'a'); await main.getByLabel('Cantidad').first().fill('1'); await main.getByLabel('Valor de cada uno').first().fill('500'); await main.getByLabel('Tasa de ese día').first().fill('3500');
    await deja(['listarPorPagar']); await main.getByText('Pagó algo al hacer el pedido').click(); r.falla('listarPorPagar', 'retenida', 1); await toca('Guardar pedido'); await main.getByText('Espere un momento: se están cargando las cuentas.').waitFor(); r.soltar(); await main.getByText('Ya cargaron las cuentas. Elija con cuál se pagó y toque "Guardar pedido".').waitFor(); assert.equal(await main.locator('.aviso.error').count(), 0);
    // corregir un equipo: lo mismo con su producto
    await p.evaluate(() => { UI.olvidar(); location.hash = '#inicio/resumen'; }); await a.quieto(); if (await p.locator('dialog[open]').count()) await p.locator('dialog[open] .dlg-pie button').last().click(); await a.ir('inventario/general'); await main.getByText(libre.imei).first().click(); r.falla('listarProductos', 'retenida', 1); await v.locator('[data-accion=editar]').click(); const suyo = v.getByRole('combobox', { name: 'Producto' }); await suyo.click(); await v.getByText('Cargando la lista…').waitFor(); assert.equal(await v.getByText(/Crear producto/).count(), 0); r.soltar(); await v.getByText(/Crear producto/).waitFor(); assert.match(await suyo.inputValue(), /\w/, 'sigue el que ya tenía');
    // corregir una factura: escribió otro cliente y la lista no ha llegado. No dice que quedó corregida con el de antes
    while (await p.locator('dialog[open]').count()) { await v.locator('.dlg-cab button').click(); await p.waitForTimeout(200); if (await v.locator('[data-si]').count()) await v.locator('[data-si]').click(); }
    await a.ir('ventas/facturas?v=' + f.id); await v.getByRole('button', { name: 'Editar', exact: true }).waitFor(); await p.evaluate(() => UI.olvidar()); r.falla('listarTerceros', 'retenida', 1); await toca('Editar'); const otro = v.getByRole('combobox', { name: 'Cliente' });
    await otro.fill('delta'); await v.getByLabel('Observación').fill('Se corrigió el cliente'); await toca('Guardar cambios'); await v.getByText('Elija a "delta" en la lista').waitFor(); r.soltar(); await otro.click(); await p.getByRole('option').first().click(); await toca('Guardar cambios');
    await p.getByText('Factura corregida.').waitFor(); assert.equal(r.env.fila('terceros', r.env.fila('ventas', f.id).cliente_id).nombre, 'CLIENTE DELTA'); assert.equal(r.env.fila('ventas', f.id).observacion || r.env.fila('ventas', f.id).nota, 'Se corrigió el cliente');
  }

  /** Cambia de cliente y el precio de este no ha llegado, o no llega: el del cliente anterior no se guarda ni se muestra como si fuera el suyo. */
  async function otroCliente() {
    const r = await nueva(), jefe = await r.persona({ rol: 'admin' }), a = await r.persona({ movil: true }), p = a.page, main = p.locator('main');
    p.setDefaultTimeout(12000);
    const beta = r.env.filas('terceros').find((t) => t.nombre === 'CLIENTE BETA').id; await jefe.api('guardarTercero', { id: beta, margen_tipo: 'pct', margen_valor: 9 });
    const elegir = async (n, campo) => { const c = main.getByRole('combobox', { name: campo || 'Cliente' }).first(); await c.click(); await c.fill(n); await p.getByRole('option').first().click(); };
    const precio = async () => (await main.locator('.vta-linea .num-caja input, .cs-elegido .num-caja input').first().inputValue());
    for (const [ruta, boton, hoja, espere] of [['cartera/consignacion?tab=entregar', 'Entregar', 'consignaciones', 'Un momento: se está calculando el precio'], ['ventas/nueva', 'Guardar venta', 'ventas', 'Espere un segundo: se están calculando los precios']]) {
      await a.ir('inicio/resumen'); await a.ir(ruta); await elegir('gama'); await main.locator('.selec-eq').nth(2).click();
      await p.waitForFunction(() => { const i = document.querySelector('.vta-linea .num-caja input, .cs-elegido .num-caja input'); return i && i.value; }); await a.quieto(); const suyo = await precio(), n = r.env.filas(hoja).length;
      // no ha llegado: no deja guardar con el precio del otro
      r.falla('cotizar', 'retenida', 1); await elegir('beta'); await p.waitForTimeout(400); await main.getByRole('button', { name: boton, exact: true }).last().click();
      await main.getByText(espere).waitFor(); assert.equal(r.env.filas(hoja).length, n, ruta + ': no se guarda con el precio del cliente anterior');
      r.soltar(); r.sinFallas(); await p.waitForFunction((s) => { const v = document.querySelector('.vta-linea .num-caja input, .cs-elegido .num-caja input').value; return v && v !== s; }, suyo); const bueno = await precio(); await main.getByText('Ya llegaron los precios.').waitFor();
      // no llega: la casilla queda vacía y se puede volver a pedir
      await elegir('gama'); await p.waitForFunction((s) => document.querySelector('.vta-linea .num-caja input, .cs-elegido .num-caja input').value === s, suyo); await a.quieto();
      r.falla('cotizar', 'noSale', 2); await elegir('beta'); await main.getByText(/No se pudo (traer|calcular) el precio sugerido/).waitFor(); assert.equal(await precio(), '', ruta + ': no queda el precio del cliente anterior');
      const otra = main.getByRole('button', { name: 'inténtelo otra vez.' }); assert.ok((await otra.boundingBox()).height >= 40, ruta + ': se puede tocar con el dedo');
      r.sinFallas(); await otra.click(); await p.waitForFunction((s) => document.querySelector('.vta-linea .num-caja input, .cs-elegido .num-caja input').value === s, bueno);
      // el que se escribió a mano sí se queda
      await main.locator('.vta-linea .num-caja input, .cs-elegido .num-caja input').first().fill('2100000'); await elegir('gama'); await p.waitForTimeout(500); await a.quieto(); assert.equal((await precio()).replace(/\D/g, ''), '2100000');
      assert.equal(r.env.filas(hoja).length, n); await main.getByRole('button', { name: /^Quitar / }).first().click();
    }
    // la lista de precios: los generales no se vuelven a pintar bajo el nombre del cliente
    await a.ir('ventas/lista'); const lista = main.locator('.familias'), generales = plano(await lista.innerText()); assert.match(generales, /\$ [\d.]{7,}/);
    r.falla('listaPrecios', 'noSale', 2); await elegir('beta', 'Para quién'); await main.getByText('Sin conexión con el servidor').waitFor();
    await main.locator('.chip[data-categoria="iPhone"]').click(); await p.waitForTimeout(200); assert.doesNotMatch(await lista.innerText(), /\$ [\d.]{7,}/, 'al tocar un filtro no vuelven los precios generales');
    let dijo = '', bajo = 0; p.once('dialog', (x) => { dijo = x.message(); x.dismiss(); }); const baja = () => { bajo++; }; p.on('download', baja); await main.locator('[data-exportar]').click(); await p.waitForTimeout(400); p.off('download', baja);
    assert.deepEqual([dijo, bajo], ['No se pudo exportar: espere a que termine de cargar.', 0], 'no baja un Excel vacío');
    r.sinFallas(); await main.getByRole('button', { name: 'Intentar de nuevo' }).click(); await a.quieto(); await main.getByRole('heading', { name: 'Lista para CLIENTE BETA' }).waitFor(); await main.locator('.chip[data-categoria="todas"]').click();
    await p.waitForTimeout(200); assert.match(await lista.innerText(), /\$ [\d.]{7,}/); assert.notEqual(plano(await lista.innerText()), generales);
    // el estado de cuenta: quita el cliente mientras el abono se está guardando; cuando termina quedan los que deben, al día, y no un error
    const alfa = r.env.filas('terceros').find((t) => t.nombre === 'CLIENTE ALFA').id, d = p.locator('dialog[open]').last(), antes = r.env.filas('abonos').length, debe = () => main.locator('[data-f="' + alfa + '"]').innerText();
    await a.ir('cartera/estado'); await a.quieto(); const debia = plano(await debe());
    await a.ir('cartera/estado?t=' + alfa); await main.locator('[data-accion=abonar]').first().click(); await d.locator('.cart-a1 .num-caja input').first().fill('52000'); await d.locator('select').first().selectOption({ index: 1 });
    r.falla('registrarAbono', 'retenida', 1); await d.locator('.dlg-pie .btn-pri').last().click(); await p.waitForTimeout(200); await d.getByRole('button', { name: 'Cerrar' }).first().click(); await main.locator('.combo-x').first().click(); await main.getByText('Clientes que deben').waitFor();
    r.soltar(); r.sinFallas(); await main.getByText('Ya quedó guardado lo que hizo en "Nuevo abono".').waitFor(); await a.quieto(); await p.waitForTimeout(200);
    assert.equal(r.env.filas('abonos').length, antes + 1); assert.equal(await main.getByText('Falta indicar el cliente').count(), 0); assert.notEqual(plano(await debe()), debia, 'lo que debe ya viene con el abono');
  }

  /** Abre una pantalla sin internet: lo dice, ofrece volver a pedirla y, cuando vuelve la señal, no queda el error viejo encima. */
  async function sinInternet() {
    const r = await nueva(), a = await r.persona({ rol: 'admin', movil: true }), p = a.page, main = p.locator('main'), errores = main.locator('.aviso.error:visible'), otraVez = main.getByRole('button', { name: 'Intentar de nuevo' });
    p.setDefaultTimeout(12000);
    for (const ruta of ['ventas/nueva', 'ventas/lista', 'ventas/precio', 'control/bitacora', 'inventario/servicio?tab=bajas', 'inventario/productos?ver=sincosto']) {
      await a.ir('inicio/resumen'); await p.evaluate(() => UI.olvidar()); r.falla(/^(?!getNotificaciones$|ping$)/, 'noSale', 99);
      if (/bajas|sincosto/.test(ruta)) { // la pantalla sí llegó; la pestaña no
        r.sinFallas(); await a.ir(ruta.split('?')[0]); r.falla(/^(?!getNotificaciones$|ping$)/, 'noSale', 99); await main.getByRole('tab', { name: /Bajas|sin costo/ }).click();
      } else await p.evaluate((h) => { location.hash = '#' + h; }, ruta);
      await otraVez.first().waitFor(); assert.ok(await errores.count(), ruta + ' dice qué pasó'); r.sinFallas();
      await otraVez.first().click(); await a.quieto(); await p.waitForTimeout(150); assert.deepEqual(await errores.allInnerTexts(), [], ruta + ': el error se quita solo');
    }
    // la bitácora: una respuesta atrasada no tapa la del filtro de ahora, y lo del filtro anterior no vuelve al escribir en el buscador
    await a.ir('control/bitacora'); const filas = () => main.locator('tbody tr').count(), todas = await filas(), usuario = main.getByRole('combobox').first(); assert.ok(todas > 1);
    r.falla('getBitacora', 'retenida', 1); await usuario.selectOption({ index: 1 }); await p.waitForTimeout(150); await usuario.selectOption({ index: 0 }); await p.waitForTimeout(300); r.soltar(); await a.quieto(); assert.equal(await filas(), todas);
    r.falla('getBitacora', 'noSale', 2); await usuario.selectOption({ index: 1 }); await otraVez.waitFor(); await main.getByRole('searchbox').fill('e'); await p.waitForTimeout(400); assert.equal(await filas(), 0); assert.equal(await otraVez.count(), 1);
    r.sinFallas();
    // volver a la tasa automática: si al primer intento no hubo señal, al segundo se quita ese error
    await a.api('fijarTasaManual', { valor: 3777 }); await a.ir('inicio/resumen'); await p.reload(); await a.quieto();
    const quitar = async () => { await main.locator('[data-tasa="quitar"]').click(); await p.locator('dialog[open] [data-si]').click(); };
    r.falla('quitarTasaManual', 'noSale', 2); await quitar(); await main.getByText('Sin conexión con el servidor').waitFor(); r.sinFallas(); await quitar(); await main.getByText('Volvió la tasa automática').waitFor(); assert.equal(await errores.count(), 0);
  }

  /** Hacer el PDF y leer fotos se baja la primera vez que se usa: con internet lento se dice, y una foto que se termina de leer tarde no borra lo que se está escribiendo. */
  async function loPesado() {
    const r = await nueva(), a = await r.persona({ rol: 'admin', movil: true }), p = a.page, main = p.locator('main'), pdf = p.locator('dialog[open] [data-doc="pdf"]:enabled');
    p.setDefaultTimeout(12000);
    await a.ir('ventas/lista'); r.demora = (x) => (/vendor/.test(x) ? 1500 : 0); await p.clock.install();
    await main.locator('.btn-pri').first().click(); const baja = p.waitForEvent('download'); await pdf.click();
    await p.clock.fastForward(12000); const lento = p.getByText('todavía no baja lo que hace el PDF'); await lento.waitFor(); await foto(a, 'pdf-lento');
    await baja; await p.getByText('PDF descargado').waitFor(); assert.equal(await lento.count(), 0);
    await p.locator('dialog[open] .dlg-cab button').click();

    await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 200; c.getContext('2d').fillRect(0, 0, 9, 9); c.toBlob((b) => { Scanner.tomarFotos = (v) => Promise.resolve(v ? [1, 2].map((n) => new File([b], n + '.png')) : [new File([b], '1.png')]); }); });
    await a.ir('compras/lote'); const tomar = main.locator('[data-foto]'), imei = main.getByLabel('IMEI 1', { exact: true }), lote = () => p.evaluate(() => (U.store.get('lote') || { unidades: [] }).unidades.map((u) => u.imei + ' ' + u.serie));
    await tomar.click(); await main.getByText('Leyendo los códigos de la foto…').waitFor(); await p.clock.fastForward(12000); await main.getByText('Puede esperar o escribir los datos').waitFor();
    await main.getByText('No se leyó ningún IMEI ni serial').waitFor(); assert.equal(await main.getByText('Se está demorando').count(), 0);
    // mientras se lee la foto de una caja, escribe a mano la siguiente
    await p.evaluate(() => { let n = 0; window.llega = []; const cajas = [['356938035643809', 'SERIEAAA01'], ['490154203237518', 'SERIEAAA02'], ['356938035643817', 'SERIEAAA03'], ['490154203237526', 'SERIEAAA04']];
      Scanner.leerFoto = () => { const c = cajas[n++]; return new Promise((ok) => llega.push(() => ok({ codigos: c.map((t) => ({ formato: 'Code128', texto: t, p: { x: 0, y: 0 }, q: { x: 1, y: 0 } })), ancho: 9, alto: 9, ms: 1 }))); }; });
    const llega = async () => { await p.waitForFunction(() => window.llega.length); await p.evaluate(() => window.llega.shift()()); await p.waitForTimeout(150); }, sola = main.getByRole('checkbox', { name: /Agregar solo/ });
    await tomar.click(); await imei.fill('353322110099887'); await llega();
    assert.deepEqual([await imei.inputValue(), await lote()], ['353322110099887', ['356938035643809 SERIEAAA01']], 'la de la foto se agrega y lo escrito sigue ahí');
    await sola.uncheck(); await tomar.click(); await imei.fill('353322110099888'); await llega(); await main.getByText('no se usó, para no borrarle lo escrito').waitFor();
    assert.deepEqual([await imei.inputValue(), (await lote()).length], ['353322110099888', 1]);
    await main.locator('[data-galeria]').click(); await llega(); await llega(); await main.getByText('Agregadas al lote: 2').waitFor();
    assert.deepEqual([await imei.inputValue(), (await lote()).length], ['353322110099888', 3], 'varias fotos tampoco lo borran');
    await main.getByRole('button', { name: 'Limpiar', exact: true }).click(); await p.evaluate(() => { Scanner.leerFoto = () => Promise.resolve({ codigos: [{ formato: '', texto: '356938035643825' }], ancho: 9, alto: 9, ms: 1 }); });
    await tomar.click(); await main.getByText('No se leyó: IMEI 2, Serial').waitFor(); assert.equal(await imei.inputValue(), '356938035643825', 'si nadie está escribiendo, la foto llena los campos');
    await p.clock.fastForward(12000); await p.waitForTimeout(100); assert.deepEqual([await main.getByText('Se está demorando').count(), await main.getByText('No se leyó: IMEI 2, Serial').count()], [0, 1], 'si ya se leyó, no dice que se demora');
    await p.evaluate(() => { Scanner.leerFoto = () => Promise.reject(new Error('Aborted(both async and sync fetching of the wasm failed)')); }); // se cortó la bajada del lector
    await tomar.click(); await main.getByText('No se pudo leer la foto. Revise el internet').waitFor(); await main.locator('[data-galeria]').click(); await main.getByText('1.png (no se pudo leer: revise el internet)').waitFor();
    assert.doesNotMatch(await main.innerText(), /Aborted|wasm/); assert.equal(await tomar.isEnabled(), true);
    await p.evaluate(() => UI.olvidar());

    // al abrir la app con internet lento, lo dice; y apenas contestan abre sola
    r.demora = null; r.falla('ping', 'retenida', 1); await p.reload(); await p.getByText('Verificando la sesión…').waitFor(); await p.clock.fastForward(12000);
    await p.getByText('Apenas conteste, la app abre sola').waitFor(); await p.waitForTimeout(100); assert.equal(r.soltar(), 1); await p.locator('.btn-jota').waitFor(); await a.quieto();
    // venció la sesión con algo a medio escribir y el botón de Google no baja: se vuelve a pedir ahí mismo, porque recargar la página lo borraría
    let google = 'corta'; const pegadas = [], v = p.locator('dialog[open]').last(), otraVez = p.getByRole('button', { name: 'Intentar de nuevo' }), entrar = p.locator('[data-google]');
    await a.cx.route(/accounts\.google\.com/, async (x) => { if (google === 'corta') return x.abort(); if (google === 'pegado') await new Promise((ok) => pegadas.push(ok)); return x.fallback(); });
    await a.ir('finanzas/bancos'); await p.locator('[data-accion="entro"]').first().click(); await v.locator('.num-caja input').first().fill('310000'); await v.getByRole('button', { name: 'Aporte del socio' }).click();
    await a.vencer(); await v.getByRole('button', { name: 'Guardar entrada' }).click(); await p.getByText('No se pudo cargar el ingreso de Google').waitFor(); await p.getByText('Lo que estaba escribiendo no se perdió').waitFor();
    let pregunta = ''; p.once('dialog', (d) => { pregunta = d.type(); d.dismiss(); }); await p.evaluate(() => { location.reload(); }); await p.waitForTimeout(300); assert.equal(pregunta, 'beforeunload', 'si recarga, el navegador pregunta antes');
    google = 'pegado'; await otraVez.click(); await p.getByText('Cargando el botón de Google…').waitFor(); await p.clock.fastForward(12000); await p.getByText('se está demorando').waitFor();
    google = 'bien'; await otraVez.click(); await entrar.waitFor(); pegadas.forEach((f) => f()); await p.waitForTimeout(200); await p.clock.fastForward(12000); await p.waitForTimeout(100);
    assert.deepEqual([await entrar.count(), await otraVez.count()], [1, 0]);
    await a.entrar('admin'); assert.equal(await v.locator('.num-caja input').first().inputValue(), '310.000'); await v.getByRole('button', { name: 'Guardar entrada' }).click(); await p.getByText('Entraron $ 310.000').waitFor();
  }

  /** Con la app abierta desde ayer: cuando se publica otra versión lo dice en cualquier pantalla, y al tocar Actualizar la abre. */
  async function versionNueva() {
    const r = await nueva(), a = await r.persona({ sinEntrar: true, movil: true }), p = a.page, aviso = p.locator('[data-version]'), pasaMediaHora = async () => { await p.clock.fastForward(1860000); await p.waitForTimeout(250); }; let publicada = 'v1';
    p.setDefaultTimeout(12000);
    await a.cx.route(/\/sw\.js(\?publicado)?$/, (x) => (publicada ? x.fulfill({ contentType: 'text/javascript', body: "var CACHE = 'jota_static_" + (/publicado/.test(x.request().url()) ? publicada : 'v1') + "';" }) : x.abort()));
    await p.clock.install(); await p.goto(r.url); await a.entrar('asistente');
    await pasaMediaHora(); assert.equal(await aviso.count(), 0, 'es la misma'); publicada = ''; await pasaMediaHora(); assert.equal(await aviso.count(), 0, 'sin internet no dice nada');
    publicada = 'v2'; await pasaMediaHora(); await aviso.waitFor(); await a.ir('ventas/nueva'); assert.equal(await aviso.count(), 1); await foto(a, 'version-nueva');
    await p.evaluate(() => { window.vieja = true; }); await aviso.getByRole('button', { name: 'Actualizar' }).click(); await p.waitForFunction(() => !window.vieja); await p.locator('.btn-jota').waitFor(); await a.quieto();
  }

  /** Dos toques seguidos en el mismo punto: cuenta el primero, y el segundo no oprime lo que apareció debajo. */
  async function dedos() {
    const r = await nueva(), a = await r.persona({ rol: 'admin', movil: true }), p = a.page, ventanas = p.locator('dialog[open]');
    p.setDefaultTimeout(12000);
    const dos = async (sel) => { const n = typeof sel === 'string' ? p.locator(sel).first() : sel; await n.scrollIntoViewIfNeeded(); const c = await n.boundingBox(), x = c.x + c.width / 2, y = c.y + c.height / 2; await p.touchscreen.tap(x, y); await p.waitForTimeout(80); await p.touchscreen.tap(x, y); await p.waitForTimeout(500); };
    // la búsqueda pide el equipo antes de abrir la ventana: con internet lento se veían dos ventanas
    const e = r.env.filas('equipos').find((x) => x.estado === 'disponible');
    await a.ir('inventario/general'); await p.getByLabel('Buscar un equipo por IMEI o serie').fill(e.imei);
    r.falla('buscarImei', 'retenida', 2); const buscar = p.getByRole('button', { name: 'Buscar', exact: true });
    await buscar.click(); await p.getByText('Buscando…').waitFor(); await buscar.click(); r.soltar(); await p.locator('.eqp-ficha .eqp-cols').waitFor(); await p.waitForTimeout(300);
    assert.equal(await ventanas.count(), 1, 'una sola ficha');
    // "Cerrar" queda encima de lo que hay arriba de la pantalla: el segundo toque no lo oprime
    await p.evaluate(() => { window.toques = []; document.addEventListener('click', (x) => { window.toques.push(x.target.textContent.trim().slice(0, 20)); }); });
    await dos(ventanas.locator('.dlg-cab button'));
    assert.deepEqual([await ventanas.count(), await p.evaluate(() => window.toques)], [0, ['Cerrar']]);
    // y si la respuesta llega cuando ya está en otra pantalla, no se abre encima
    r.sinFallas(); r.falla('buscarImei', 'retenida', 1); await buscar.click(); await p.getByText('Buscando…').waitFor(); await a.ir('ventas/nueva'); r.soltar(); await p.waitForTimeout(500);
    assert.equal(await ventanas.count(), 0);

    // quitar un equipo de la venta: el siguiente sube y queda bajo el dedo
    const eqs = r.env.filas('equipos').filter((x) => x.estado === 'disponible').slice(0, 3);
    for (const x of eqs) { await p.fill('.imei-input', x.imei); await p.press('.imei-input', 'Enter'); }
    await p.waitForFunction(() => document.querySelectorAll('[data-linea]').length === 3);
    await dos(p.locator('[data-linea]').first().getByRole('button', { name: /^Quitar/ }));
    assert.equal(await p.locator('[data-linea]').count(), 2, 'se quita uno solo');
    // exportar baja un archivo, no dos
    let bajados = 0; p.on('download', () => { bajados++; });
    await a.ir('inicio/resumen'); if (await ventanas.count()) await ventanas.last().locator('.btn').last().click();
    await a.ir('inventario/general'); await dos('[data-exportar]'); await p.waitForTimeout(300); assert.equal(bajados, 1);
    // los campos y el teclado siguen contando todas las veces
    await a.ir('inventario/trasladar'); const c = p.locator('main tbody input[type=checkbox]').first();
    await dos(c); assert.equal(await c.isChecked(), false, 'marcar y desmarcar de una');
    await p.evaluate(() => { window.n = 0; const b = document.createElement('button'); b.id = 'tecla'; b.textContent = 'x'; b.onclick = () => { window.n++; }; document.querySelector('main').append(b); b.focus(); });
    await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); assert.equal(await p.evaluate(() => window.n), 2);
    // tocar el texto de una casilla la marca, aunque el navegador le mande el toque al campo con otra hora
    await a.ir('ventas/lista'); const et = p.locator('main label', { hasText: 'Incluir los que están en servicio técnico' });
    assert.deepEqual(await et.evaluate((l) => {
      const caja = l.control, solo = (x) => { if (x.target !== caja) x.preventDefault(); }, toca = (n) => n.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, detail: 1, pointerType: 'touch', clientX: 90, clientY: 90 }));
      document.addEventListener('click', solo); toca(l); const t = Date.now(); while (Date.now() - t < 4); toca(caja); document.removeEventListener('click', solo); return caja.checked;
    }), true);
    // "mes anterior" sí se toca varias veces de corrido, aunque la pantalla se vuelva a dibujar en cada toque
    for (const ruta of ['ventas/facturas', 'finanzas/resumen']) {
      await a.ir(ruta); const t = p.locator('.periodo-txt'), hoy = await p.evaluate(() => UI.rangoTxt(UI.rango('mes', UI.masDias(UI.rango('mes', UI.masDias(UI.rango('mes', U.hoyISO()).desde, -1)).desde, -1))));
      await dos(p.getByRole('button', { name: 'Anterior', exact: true }).first()); assert.equal((await t.innerText()).toLowerCase(), hoy, ruta + ': dos toques, dos meses'); await a.quieto();
    }
  }
};
