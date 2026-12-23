'use strict';
/** Moverse por la app sin perder lo escrito: "Atrás", menú, ventanas abiertas, sesión vencida; la bitácora en palabras; y los avisos, las bodegas y el inventario en el celular. */
module.exports = async ({ abrir, assert, foto }) => {
  const ventana = (p) => p.locator('dialog[open]');
  const hash = (p) => p.evaluate(() => location.hash);
  await Promise.all([celular(), computador(), listas(), servidor()]);

  async function celular() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    await t.ir('ventas/margenes'); await t.ir('control/parametros');
    const plazo = p.locator('main input').first(), antes = await plazo.inputValue();
    await plazo.fill('77'); await plazo.blur();
    // "Atrás" del celular con algo sin guardar: pregunta y no se mueve
    await p.goBack();
    await ventana(p).getByText('Hay cambios sin guardar').waitFor();
    assert.match(await hash(p), /control\/parametros/);
    await foto(t, 'sin-guardar');
    await ventana(p).getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await plazo.inputValue(), '77', 'lo escrito sigue ahí');
    // con una ventana abierta, "Atrás" solo cierra la ventana
    await p.evaluate(() => { U.modal('Ventana de prueba'); });
    await p.goBack();
    await ventana(p).waitFor({ state: 'detached' });
    assert.match(await hash(p), /control\/parametros/);
    assert.equal(await plazo.inputValue(), '77');
    // si acepta, sale y llega a donde iba
    await p.goBack();
    await ventana(p).getByRole('button', { name: 'Salir sin guardar' }).click(); await t.quieto();
    assert.match(await hash(p), /ventas\/margenes/);
    await t.ir('control/parametros');
    assert.equal(await p.locator('main input').first().inputValue(), antes, 'no se guardó nada');
    // sin cambios no pregunta
    await p.goBack(); await t.quieto();
    assert.equal(await ventana(p).count(), 0);
    assert.match(await hash(p), /ventas\/margenes/);
    // la sesión vence con una ventana abierta: el ingreso queda a la vista
    await p.evaluate(() => { U.modal('Ventana de prueba'); API.guardarSesion(Object.assign({}, API.sesion(), { session: 'vencida' })); });
    await p.evaluate(() => API.llamar('getInicio').then(() => null, () => null));
    await p.locator('[data-entrar="admin"]').waitFor({ timeout: 4000 }).catch(() => { throw new Error('no se mostró el ingreso'); });
    assert.equal(await ventana(p).count(), 0);
  }

  // La app ya se actualizó y falta publicar el servidor en Google: los pasos, con el código listo para copiar
  async function servidor() {
    const viejo = (p) => p.evaluate(() => { window.viejo = true; API.servidorViejo = () => window.viejo; UI.copiar = (x) => { window.copiado = x; return Promise.resolve(true); }; });
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    await viejo(p);
    await t.ir('inventario/general');
    await p.getByText('Falta actualizar el servidor de Google').waitFor();
    await p.locator('[data-actualizar]').click(); await ventana(p).getByText('Ctrl + A').waitFor(); await ventana(p).locator('.dlg-cab button').click(); await p.waitForTimeout(450);
    await p.evaluate(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })); // en un Mac las teclas son otras
    await p.locator('[data-actualizar]').click(); assert.match(await ventana(p).innerText(), /Cmd \+ A[\s\S]+Cmd \+ V[\s\S]+Cmd \+ S/);
    await ventana(p).getByRole('button', { name: 'Copiar el código nuevo' }).click();
    await ventana(p).getByText('Copiado: ya lo puede pegar.').waitFor();
    assert.match(await p.evaluate(() => window.copiado), /function doPost\([\s\S]+VERSION_API = |VERSION_API = [\s\S]+function doPost\(/, 'es el archivo completo');
    await ventana(p).getByRole('button', { name: 'Ya lo publiqué' }).click();
    await ventana(p).getByText('hay que elegir "Nueva versión"').waitFor();
    await foto(t, 'servidor');
    await p.evaluate(() => { window.viejo = false; });
    await Promise.all([p.waitForEvent('load'), ventana(p).getByRole('button', { name: 'Ya lo publiqué' }).click()]);
    await t.quieto();
    assert.equal(await p.locator('[data-actualizar]').count(), 0);
    const x = await abrir({ rol: 'asistente' });
    await viejo(x.page);
    await x.ir('inventario/general');
    await x.page.getByText('El administrador está actualizando el sistema.').waitFor();
    assert.equal(await x.page.locator('[data-actualizar]').count(), 0, 'publicarlo es cosa del dueño');
  }

  async function computador() {
    const t = await abrir({ rol: 'admin' }), p = t.page;
    // desde el menú también pregunta; y tras guardar ya no
    await t.ir('inventario/trasladar');
    const casillas = p.locator('main tbody input[type="checkbox"]');
    await casillas.nth(0).check(); await casillas.nth(1).check();
    await p.locator('.btn-campana').click();
    await ventana(p).getByText('Hay cambios sin guardar').waitFor();
    await ventana(p).getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await casillas.nth(1).isChecked(), true);
    await p.locator('main').getByRole('button', { name: 'Desmarcar todo' }).click();
    await p.locator('.btn-campana').click(); await t.quieto();
    assert.match(await hash(p), /inicio\/avisos/);

    // un guardado que quedó pero cuya respuesta se perdió: la pantalla se vuelve a cargar y lo dice
    await t.ir('control/bitacora');
    await p.evaluate(() => {
      const b = UI.botonGuardar('Probar', { accion: 'ping', msg: document.querySelector('main .mensajes'), datos: () => ({}), alGuardar: (d) => { window.vio = d; return d.x.y; } });
      const buena = API.llamar; API.llamar = (a, d, o) => (a === 'ping' ? Promise.resolve(null) : buena.call(API, a, d, o));
      document.querySelector('main').appendChild(b); b.click();
    });
    await p.getByText('Quedó guardado. La respuesta tardó en llegar').waitFor();
    assert.equal(await p.evaluate(() => window.vio), null);

    // bitácora: en palabras, sin códigos internos, y se puede buscar
    await t.ir('control/bitacora');
    const cuerpo = () => p.locator('main tbody').innerText();
    const todo = await cuerpo();
    assert.doesNotMatch(todo, /[a-z]+_[a-z]+|\b[A-Z]{2}-\d{6}\b|[{}[\]"]|undefined|null|NaN|\(vacío\) →/, 'nada técnico a la vista');
    assert.match(todo, /Hizo una venta/); assert.match(todo, /Factura 0\d{3}/);
    await p.getByPlaceholder('Factura, cliente, IMEI, acción…').fill('pedido usdt');
    await p.waitForTimeout(300);
    const filas = await p.locator('main tbody tr').allInnerTexts();
    assert.ok(filas.length > 0 && filas.every((x) => /pedido/i.test(x) && /usdt/i.test(x)), filas.join(' | '));
    await foto(t, 'bitacora');
    await p.getByPlaceholder('Factura, cliente, IMEI, acción…').fill('zzzz');
    await p.getByText('Ningún cambio coincide con lo que escribió').waitFor();
  }

  async function listas() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    const campana = async () => Number((await p.locator('.btn-campana').innerText()).replace(/\D/g, ''));
    const cerrar = async () => { await p.keyboard.press('Escape'); await ventana(p).waitFor({ state: 'detached' }); };
    // tocar un aviso abre lo que cuenta, y queda leído; "marcar todos" limpia la campana
    const antes = await campana(); assert.ok(antes > 0);
    // al pasar a otra pantalla sigue diciendo cuántos hay (no vuelve a 0 mientras el servidor contesta) y no los pide otra vez enseguida
    await p.evaluate(() => { const l = API.llamar; window.pedidas = 0; window.normal = () => { API.llamar = l; }; API.llamar = function (a) { if (a !== 'getNotificaciones') return l.apply(API, arguments); window.pedidas++; return new Promise(() => {}); }; });
    await t.ir('ventas/facturas'); assert.deepEqual([await campana(), await p.locator('.btn-campana').getAttribute('aria-label'), await p.evaluate(() => window.pedidas)], [antes, 'Avisos: ' + antes + ' sin leer', 0]);
    await p.evaluate(() => window.normal());
    await p.locator('.btn-campana').click(); await t.quieto();
    assert.equal(await p.locator('.avi.nuevo').count(), antes);
    await p.locator('.avi.nuevo', { hasText: 'registró un abono' }).first().click();
    await ventana(p).getByText('Se aplicó a:').waitFor();
    assert.match(await ventana(p).innerText(), /Abono de CLIENTE DELTA/);
    await cerrar();
    assert.equal(await p.locator('.avi.nuevo').count(), antes - 1);
    await p.waitForFunction((n) => document.querySelector('.btn-campana').innerText.replace(/\D/g, '') === String(n), antes - 1); // la campana espera la respuesta del servidor
    await p.locator('.avi', { hasText: 'creó el cliente' }).first().click(); await t.quieto();
    assert.match(await hash(p), /^#ventas\/clientes\?t=TE-/);
    await p.goBack(); await t.quieto();
    await p.locator('[data-accion="leidas"]').click(); await p.getByText('Ya leyó todos los avisos').waitFor();
    await p.waitForFunction(() => /^\D*0\D*$/.test(document.querySelector('.btn-campana').innerText));
    assert.equal((await t.api('getNotificaciones')).filter((n) => !n.leida).length, 0);

    // bodegas: solo se crean las propias, y solo se elimina la que está vacía
    await t.ir('inventario/bodegas');
    const bodega = (nombre) => p.locator('main tbody tr', { hasText: nombre });
    assert.equal(await p.locator('main select').count(), 0, 'la de consignación no se crea a mano');
    await p.locator('main').getByRole('textbox', { name: 'Nombre' }).fill('bodega de prueba'); await p.getByRole('button', { name: 'Crear bodega' }).click();
    await p.getByText('BODEGA DE PRUEBA quedó creada').first().waitFor();
    assert.equal(await bodega('BODEGA CENTRO').locator('[data-eliminar]').count(), 0, 'con equipos no se ofrece eliminar');
    await bodega('BODEGA DE PRUEBA').locator('[data-renombrar]').click(); await t.quieto();
    assert.equal(await p.locator('dialog').getByRole('textbox', { name: 'Nombre' }).inputValue(), 'bodega de prueba');
    await p.locator('dialog').getByRole('textbox', { name: 'Nombre' }).fill('bodega sur'); await p.locator('dialog').getByRole('button', { name: 'Guardar' }).click();
    await p.getByText('BODEGA DE PRUEBA ahora se llama BODEGA SUR').first().waitFor();
    assert.equal(await p.locator('main tbody tr', { hasText: 'En consignación' }).first().locator('[data-renombrar]').count(), 0, 'la de consignación lleva el nombre del cliente');
    await bodega('BODEGA SUR').locator('[data-eliminar]').click(); await p.locator('[data-si]').click();
    await p.getByText('BODEGA SUR quedó eliminada').first().waitFor();
    assert.equal(await bodega('BODEGA SUR').count(), 0);
    await bodega('BODEGA CENTRO').locator('[data-ver-bodega]').click(); await t.quieto();
    assert.equal(await p.locator('[data-bodega][aria-pressed="true"]').innerText().then((x) => x.replace(/\s+\d+$/, '')), 'BODEGA CENTRO');

    // inventario: se busca por palabras sueltas, y al volver de otra pantalla la lista sigue igual
    await t.ir('inventario/general');
    const busca = p.getByLabel('Filtrar por modelo, color o IMEI'), filas = p.locator('main .tabla tbody tr');
    await busca.fill('negro iphone 256'); await busca.blur();
    const cuantas = await filas.count(), textos = await filas.allInnerTexts();
    assert.ok(cuantas > 0 && textos.every((x) => /iphone/i.test(x) && /negro/i.test(x) && /256/.test(x)), 'encuentra por palabras sueltas: ' + cuantas);
    assert.ok((await p.locator('.tm-flecha').first().boundingBox()).height >= 40, 'la flecha que abre los equipos de un modelo se puede tocar con el dedo');
    await p.evaluate(() => scrollTo(0, 0));
    assert.ok(await p.locator('.ruta button').last().evaluate((b) => { const r = b.getBoundingClientRect(); return [-19, 19].every((d) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + d) === b); }), 'la ruta de arriba (JOTA › Inventario) se puede tocar con el dedo');
    await p.locator('[data-ver-resumen]').click();
    await t.ir('inventario/bodegas'); await p.goBack(); await t.quieto();
    assert.deepEqual([await busca.inputValue(), await filas.count(), await p.locator('[data-ver-resumen]').getAttribute('aria-pressed')], ['NEGRO IPHONE 256', cuantas, 'false']);

    // en el celular, un dato que no existe no ocupa renglón
    await t.ir('compras/porpagar');
    const vacias = p.locator('main table.resp td').filter({ hasText: /^—$/ });
    assert.ok(await vacias.count() > 0);
    assert.equal(await vacias.locator('visible=true').count(), 0, 'sin renglones vacíos');
  }
};
