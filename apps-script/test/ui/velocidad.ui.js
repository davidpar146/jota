'use strict';
/**
 * TODAS las pantallas del menú, una por una, para administrador y asistente. En cada una: al volver se ve de una vez lo de antes y lo dice; se pone al día sola sin perder lo que se
 * está escribiendo y queda como cargada de cero, también en sus otras pestañas y fechas; sin internet lo dice; lo que se abre sobre lo de hace rato espera tapado; y después de guardar
 * (ahí o en otra pantalla) no se ve nada de antes, aunque ahí mismo se vaya el internet. Las rutas salen del menú: una pantalla nueva queda cubierta sola, y si no sabe ponerse al día (ctx.releer o ctx.ponerAlDia) aquí se nota.
 * El detalle de cada momento está en aldia.ui.js y el de los formularios en aldia_ventas.ui.js.
 */
const fs = require('node:fs');
const path = require('node:path');
const { red } = require('../red');

/** Siempre esperan lo de ahora (ver ESPERAN en app.js; los avisos no son una lista de api.js). */
const ESPERAN = /^(inicio\/avisos|inventario\/contar|ventas\/margenes|finanzas\/conciliar|control\/(empresa|parametros))$/;
/** Al abrir no piden nada. */
const QUIETAS = /^(inicio\/ayuda|control\/(cargar|revisar|exportar))$/;
/** Lo que la persona está armando ahí no se apaga ni se vuelve a pintar (ctx.ponerAlDia). */
const FORMULARIOS = /^(ventas\/(nueva|precio)|compras\/(recepcion|lote))$/;
/** Las fichas: no están en el menú, pero también se vuelve a ellas. */
const FICHAS = { 'ventas/clientes': '?t=TE-000003', 'cartera/estado': '?t=TE-000003', 'compras/pedidos': '?p=PE-000001', 'compras/proveedores': '?t=TE-000006' };
/**
 * [botón, ventana que abre, lo que se escribe]. Con '+', las que traen lo suyo y no esperan; las demás usan lo que está en la pantalla: con lo de antes quedan tapadas.
 * Si dice qué escribir (aunque sea nada: {}), se guarda: hasta que llegue lo de ahora, lo que se veía queda apagado o no se ve.
 */
const VENTANAS = {
  'inicio/resumen': [['Registrar abono', '+Nuevo abono'], ['Fijar a mano', 'Fijar la tasa a mano', { 'Pesos por 1 USDT': '3777' }]],
  'inventario/servicio': [['Enviar a servicio', 'Enviar a servicio técnico'], ['Registrar arreglo', '¿A qué equipo se le hizo el arreglo?'], [/^Ya está listo/, 'Ya está listo', {}]],
  'inventario/bodegas': [['Cambiar el nombre de BODEGA NORTE', 'Cambiar el nombre', { Nombre: 'BODEGA NUEVA' }]],
  'compras/flete': [['Registrar flete u otro costo', 'Registrar flete u otro costo']],
  'compras/porpagar': [['Anotar una deuda', 'Nueva deuda', { '¿Qué se debe?': 'Vitrina', Valor: '300000' }]],
  'compras/proveedores': [['Nuevo proveedor', '+Nuevo proveedor', { Nombre: 'MAYORISTA NUEVO' }]],
  'compras/proveedores?t=TE-000006': [['Unir con un repetido', 'Unir con un repetido']],
  'ventas/lista': [['Compartir lista', '+Lista de precios']],
  'ventas/clientes': [['Nuevo cliente', '+Nuevo cliente', { Nombre: 'COMPRADOR NUEVO' }]],
  'cartera/porcobrar': [['＋ Nuevo abono', '+Nuevo abono'], [/^Anotar una llamada/, '+Anotar cobro a CLIENTE ALFA']],
  'finanzas/gastos': [['＋ Nuevo gasto', '+Nuevo gasto', { Valor: '5000', '¿En qué se gastó?': 'Papelería', Categoría: 'Nómina', 'Nómina y honorarios': true, Efectivo: true }]],
  'finanzas/categorias': [['＋ Nueva categoría', '+Nueva categoría', { Nombre: 'Volantes', Operativo: true }]],
  'finanzas/bancos': [['Pasar entre cuentas', 'Pasar entre cuentas'], ['Entró plata', 'Entró plata', { '¿Cuánto?': '5000', '¿De qué es?': 'Aporte' }]],
  'finanzas/medios': [['＋ Agregar medio de pago', 'Agregar medio de pago', { Nombre: 'CAJA DEL LOCAL' }]],
  'finanzas/plan': [['Registrar pago', 'Registrar pago · PRÉSTAMO DE CAPITAL DEMO']],
  'control/usuarios': [['＋ Agregar usuario', 'Agregar usuario']]
};
const SOLO_ADMIN = /Fijar a mano|Enviar a servicio/;
const RATO = 130000; // para una ventana sirve lo de hace menos de 2 minutos
const LEE = /^(get|lista|medios|pedidosAbiertos|historial|cotizar|buscar)/;
/** Algo de lo que contesta Google: un valor, un IMEI, un correo o el nombre de un cliente, un proveedor o una bodega. */
const DATOS = /\$\s*-?[\d.]{5,}|\d{15}|@ejemplo|CLIENTE [A-Z]{4}|PROVEEDOR USA|BODEGA (NORTE|CENTRO)/;

module.exports = async ({ assert }) => {
  const abiertas = [];
  try {
    await Promise.all([recorrer(0), recorrer(1, true), recorrer(2), aMedias()]);
    abiertas.forEach((r) => assert.deepEqual(r.errores(), [], 'errores en el navegador'));
  } finally { for (const r of abiertas) await r.cerrar().catch(() => {}); }

  /** Una persona con el reloj en la mano, desde las 10 de la mañana: lo visto hace más de 10 segundos ya cuenta como de antes. */
  async function escena(o) {
    const r = await red(); abiertas.push(r);
    const a = await r.persona(Object.assign({ sinEntrar: true }, o)), p = a.page, main = p.locator('main'), pedidos = new Set(); let salieron = 0;
    p.setDefaultTimeout(12000); await p.clock.install({ time: new Date(r.env.ctx.hoyISO_() + 'T10:00:00-05:00') }); await p.goto(r.url);
    p.on('request', (q) => { if (!q.url().endsWith('/exec')) return; pedidos.add(q); if (!/getNotificaciones/.test(q.postData())) salieron++; }); ['requestfinished', 'requestfailed'].forEach((x) => p.on(x, (q) => pedidos.delete(q)));
    const servidor = (action, data, session) => { const x = JSON.parse(r.env.ctx.doPost({ postData: { contents: JSON.stringify({ action, session, op: 'otra-persona-' + Math.random(), data }) } }).getContent()); assert.ok(x.ok, action + ': ' + x.error); return x.data; };
    return { r, a, p, main, servidor, letrero: main.locator('.al-dia'), salieron: () => salieron, contenido: () => p.evaluate(leer),
      /** Va a otra pantalla, sin esperar a que conteste Google: solo a que la app empiece a pintarla. */
      saltar: (ruta) => p.evaluate((x) => (location.hash === '#' + x ? null : new Promise((listo) => { addEventListener('hashchange', () => setTimeout(listo, 0), { once: true }); location.hash = '#' + x; })), ruta),
      /** Lo que se veía ya no está, o quedó apagado (se desvanece en 0,15 s). */
      async apagado(que, datos) { let ve = ['']; for (let i = 0; i < 20 && ve.length; i++) { ve = await p.evaluate(prendido, (datos || DATOS).source); await p.waitForTimeout(20); } assert.deepEqual(ve, [], que); },
      /** Hasta que la app dice que no llegó: cada lectura se repite sola una vez. Recién corrida la página, un toque no cuenta (ver `cambio` en app.js): se deja pasar ese momento. */
      async seRinde(dice) { for (let i = 0; i < 100 && !await dice.count(); i++) { await p.clock.fastForward(1500); await p.waitForTimeout(30); } assert.ok(await dice.count(), 'no dice que no hay internet: ' + await p.evaluate(() => location.hash)); await p.clock.fastForward(700); },
      /** Lo que se ve cuando ya no espera nada de Google ni se está moviendo. */
      async quieta() { for (let ya = null, i = 0; i < 500; i++) { const x = pedidos.size ? null : await p.evaluate(leer, true); if (x !== null && x === ya) return x; ya = x; await p.waitForTimeout(25); } return assert.fail('no termina de cargar: ' + await p.evaluate(() => location.hash)); } };
  }
  /** (En la página) lo que hay en la pantalla, sin lo que cambia solo. quieta: null si todavía está cargando. "¿De qué pedido es?" siempre espera lo suyo: lo prueba recepcion.ui.js. */
  function leer(quieta) {
    const deVerdad = document.querySelector('main > .pila:last-child'), n = deVerdad.cloneNode(true), campos = [...deVerdad.querySelectorAll('input, select, textarea')].map((x) => (/checkbox|radio/.test(x.type) ? x.checked : x.value));
    if (quieta && (/Cargando…|Buscando…/.test(document.querySelector('main').innerText) || document.querySelector('.actualizando, [aria-busy=true], .rs-viejo, .gas-cargando, .eqp-espera, .vta-espera'))) return null;
    n.querySelectorAll('[data-pedido]').forEach((x) => x.remove()); n.querySelectorAll('[hidden]').forEach((x) => x.replaceChildren());
    n.querySelectorAll('*').forEach((x) => ['id', 'list', 'for', 'aria-controls', 'aria-labelledby'].concat(x.getAttribute('class') ? [] : 'class', x.getAttribute('style') ? [] : 'style').forEach((k) => x.removeAttribute(k)));
    return n.innerHTML + ' campos: ' + campos.join(' | ');
  }
  /** (En la página) los datos que se ven sin apagar, menos lo que dice qué se acaba de guardar o por qué no llegó. */
  function prendido(datos) {
    const apagado = (x) => x && (getComputedStyle(x).opacity < 1 || apagado(x.parentElement));
    return [...document.querySelectorAll('main > .pila:last-child *')].filter((x) => !x.children.length && x.offsetParent && new RegExp(datos).test(x.textContent) && !x.closest('.aviso.ok, .aviso.error') && !apagado(x)).map((x) => x.textContent);
  }
  /** Para el mensaje: el primer pedazo que no es igual. */
  function distinto(x, y) { let i = 0; while (i < x.length && x[i] === y[i]) i++; return '\n  se ve    …' + x.slice(Math.max(0, i - 60), i + 140) + '\n  esperaba …' + y.slice(Math.max(0, i - 60), i + 140); }

  /** Con algo a medias: una factura que se anula y la lista no llega, el equipo que todavía no sale en la lista de antes, y la sesión que se vence justo mientras llega lo de ahora. */
  async function aMedias() {
    const { r, a, p, main, letrero, saltar, quieta, apagado, seRinde } = await escena({ rol: 'admin' }), v = p.locator('dialog[open]').last(), alDia = main.locator('.al-dia:text-is("Actualizado con lo último")'), imei = '990000000000010', codigo = main.locator('.imei-input'), nota = main.getByLabel(/^Observación/);
    const volver = async (ruta, rato) => { await saltar(ruta); await quieta(); await saltar('inicio/ayuda'); await p.clock.fastForward(rato || 11000); r.falla(LEE, 'antes', 999); await saltar(ruta); await main.locator('.al-dia:text-is("Actualizando…")').waitFor(); };
    const vence = async () => { await a.vencer(); r.sinFallas(); r.soltar(); await p.locator('[data-google]').waitFor(); assert.equal(await p.locator('main, dialog').count(), 0); await a.entrar('admin'); };
    // los totales de arriba y cuántas facturas hay de cada una salen de la misma lista: también son de antes
    await a.entrar('admin'); await saltar('ventas/facturas'); await quieta(); await main.locator('tr.clic').first().click(); await v.getByRole('button', { name: 'Anular' }).click(); await v.locator('textarea').fill('Se arrepintió'); r.falla(LEE, 'antes', 999);
    await v.getByRole('button', { name: 'Anular factura' }).click(); await v.getByText('Factura anulada.').waitFor(); await apagado('totales, mientras llegan', /\$|^\d+$/); r.sinFallas(); r.falla(LEE, 'noSale', 999); r.soltar(true);
    await seRinde(main.getByText('Sin conexión con el servidor')); await apagado('totales, si no llegan', /\$|^\d+$/); r.sinFallas(); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' });
    await saltar('ventas/nueva'); await quieta(); await a.aparte('recibirEquipo', { imei, producto_texto: 'IPHONE 98 PRUEBA', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: 'BO-000001', costo_cop: 4000000 });
    await volver('ventas/nueva'); await codigo.fill(imei); await codigo.press('Enter'); await main.getByText('Esta lista es de hace un rato: busque otra vez cuando se actualice.').waitFor(); await nota.fill('Con caja');
    await vence(); await main.getByText('Aquí sigue lo que estaba haciendo.').waitFor(); await alDia.waitFor(); assert.equal(await nota.inputValue(), 'Con caja'); assert.equal(await main.getByText('Esta lista es de hace un rato').count(), 0);
    await codigo.fill(imei); await codigo.press('Enter'); await main.locator('[data-linea]').waitFor(); await p.evaluate(() => U.store.del('venta_borrador'));
    // la ventana que esperaba tapada no vuelve, y la lista se carga de cero
    await volver('cartera/porcobrar', RATO); await main.getByRole('button', { name: '＋ Nuevo abono' }).waitFor(); await main.locator('.cart-cobrar tbody tr').first().getByRole('button', { name: /Abonar/ }).click(); await p.locator('dialog.tapada').waitFor(); await vence(); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await letrero.textContent(), '');
  }

  /** Una de cada tres pantallas: primero el administrador y, cuando sale, el asistente en esa misma pestaña. */
  async function recorrer(parte, movil) {
    const { r, a, p, main, servidor, letrero, saltar, salieron, contenido, quieta, apagado, seRinde } = await escena({ movil }), visto = {}, menu = (si) => p.evaluate((x) => Menu.menuPara(x).flatMap((s) => s.ops.map((o) => s.id + '/' + o.id)), si); let admin = true, jefe = '', dia = 0, hechos = 0;
    await a.entrar('admin'); const todas = await menu(true), suyas = await menu(false); assert.deepEqual(suyas.filter((x) => !todas.includes(x)), [], 'solo del asistente: aquí no se probaría');
    let rutas = todas.flatMap((x) => (FICHAS[x] ? [x, x + FICHAS[x]] : [x])).filter((x, i) => i % 3 === parte);
    for (const ruta of rutas) await probar(ruta);
    await guardar(); const n = r.llegaron.length;

    await p.getByRole('button', { name: 'Salir', exact: true }).click(); await p.locator('[data-google]').waitFor();
    await p.evaluate(() => { window.vio = []; new MutationObserver(() => { const t = document.querySelector('#app').innerText.match(/.{0,30}(ganancia|utilidad|costo).{0,30}/i); if (t) window.vio.push(location.hash + ' ' + t[0]); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    admin = false; rutas = rutas.filter((x) => suyas.includes(x.split('?')[0])); r.falla(LEE, 'antes', 999); await p.evaluate(() => { window.credencial = 'tok-asistente'; }); await p.locator('[data-google]').click(); await p.locator('.btn-jota').waitFor(); await nadaDeAntes('del administrador');
    for (const ruta of rutas) await probar(ruta);
    await guardar(); assert.deepEqual(await p.evaluate(() => window.vio), [], 'ni un instante');
    alPasarUnMinuto('admin', r.llegaron.slice(0, n)); alPasarUnMinuto('asistente', r.llegaron.slice(n));

    async function guardar() { await saltar('inicio/ayuda'); await a.api('guardarTercero', { nombre: 'CLIENTE DE ' + (admin ? 'ADMIN' : 'ASISTENTE'), tipo: 'cliente' }); await nadaDeAntes('de antes de guardar'); }
    /** Con todo detenido, ninguna pantalla puede mostrar ni un dato. */
    async function nadaDeAntes(deQue) {
      r.falla(LEE, 'antes', 999);
      for (const ruta of rutas.filter((x) => !QUIETAS.test(x))) {
        await saltar(ruta); assert.equal(await letrero.textContent(), '', ruta + ': nada ' + deQue); assert.notEqual(await contenido(), visto[ruta], ruta); assert.doesNotMatch(await main.locator('> .pila').last().innerText(), DATOS, ruta + ': nada ' + deQue);
      }
      r.sinFallas(); r.soltar(); await saltar('inicio/ayuda'); await quieta();
    }

    async function probar(ruta) {
      const espera = ESPERAN.test(ruta), fijo = main.locator('[data-al-dia]'), otra = main.getByRole('button', { name: 'Intentar de nuevo' }).first(), otras = main.locator('> .pila').last().locator('[role=tab], .periodo button:text-is("Año"), [data-filtro=todas-las-fechas]');
      const muestra = async (html, que) => { let x; for (let i = 0; i < 200; i++) { x = await contenido(); if (x === html) return; await p.waitForTimeout(25); } assert.fail(ruta + ': ' + que + distinto(x, html)); };
      /** Sale, pasa un rato y vuelve; mientras: lo que ocurre entre las dos. */
      const volver = async (mientras, rato) => { await saltar('inicio/ayuda'); await p.clock.fastForward(rato || 11000); mientras(); await saltar(ruta); };
      /** Volvió a prenderse (se aclara en 0,15 s). */
      const prende = async () => { for (let i = 0; i < 40; i++) { if ((await p.evaluate(prendido, DATOS.source)).length) return true; await p.waitForTimeout(25); } return false; };
      /** Una por una, sus otras pestañas y fechas. De la última a la primera: queda como abre. */
      const mirarOtras = async (fn) => { const n = await otras.count(); for (let i = n - 1; i >= 0; i--) { await otras.nth(i).click(); await fn(i); } };
      await saltar(ruta); let antes = await quieta(); const suyas = [];
      if (QUIETAS.test(ruta)) { await volver(() => {}); await muestra(antes, 'igual que siempre'); assert.equal(await letrero.textContent(), '', ruta); return; }
      if (await otras.count()) { await mirarOtras(quieta); await saltar('inicio/ayuda'); await saltar(ruta); antes = await quieta(); } // algunas recuerdan lo último que se miró

      // 1. Otra persona hizo de todo, y vuelve: se ve al instante lo de antes, y lo dice. O, si es de las que esperan, no se ve nada
      await volver(() => { jornada(); r.falla(LEE, 'antes', 999); });
      if (espera) { await main.getByText('Cargando…').first().waitFor(); assert.equal(await letrero.textContent(), '', ruta); assert.notEqual(await contenido(), antes, ruta); }
      else { await main.locator('.al-dia:text-is("Actualizando…")').waitFor(); await muestra(antes, 'al volver se ve lo de antes'); }
      const pidio = salieron(); // las que esperan: todo de una vez, y no una cosa después de la otra, que sería esperar el doble
      // 2. Lo que está escribiendo mientras llega sigue ahí, con el cursor
      const campo = espera ? null : (await p.evaluateHandle(() => [...document.querySelectorAll('main > .pila:last-child input')].find((x) => x.offsetParent && !x.disabled && !x.value && /^(text|search)$/.test(x.type)))).asElement();
      if (campo) { await campo.click(); await p.keyboard.type('12'); await p.clock.fastForward(1000); }
      r.sinFallas(); r.soltar(); if (!espera) await main.locator('.al-dia:text-is("Actualizado con lo último")').waitFor();
      if (campo) { assert.deepEqual(await campo.evaluate((x) => [x.value, x === document.activeElement]), ['12', true], ruta + ': lo escrito'); await campo.fill(''); await campo.evaluate((x) => x.blur()); await p.clock.fastForward(1000); }
      const quedo = await quieta(); if (espera) assert.equal(salieron(), pidio, ruta + ': la pide en dos vueltas'); if (!/avisos|empresa/.test(ruta)) assert.notEqual(quedo, antes, ruta + ': se nota lo que cambió');
      // 3. Quedó como cargada de cero, y ninguna pestaña sale con lo de la visita anterior
      await mirarOtras(async (i) => { suyas[i] = await quieta(); });
      await saltar('inicio/ayuda'); await p.evaluate(() => API.olvidar()); await saltar(ruta); await muestra(quedo, 'cargada de cero'); await mirarOtras((i) => muestra(suyas[i], 'la pestaña ' + i + ', cargada de cero')); visto[ruta] = quedo;
      // 4. Sin internet: sigue a la vista y dice de qué hora es; las que esperan, dicen por qué no hay nada
      await quieta(); await volver(() => r.falla(/./, 'noSale', 999)); await seRinde(espera ? main.locator('[data-fallo]') : fijo);
      if (!espera) { assert.match(await fijo.innerText(), /^No se pudo actualizar: esto es de las 10:\d\d\./, ruta); assert.equal(await letrero.textContent(), ''); await muestra(quedo, 'sin internet, lo de antes'); }
      assert.equal(await a.desborda(), false, ruta + ' se sale de ancho'); r.sinFallas();
      // 5. Lo que se abre ahí usa lo de antes: espera tapado hasta que llegue lo de ahora. La primera, desde "No se pudo actualizar": vuelve a preguntar
      const l = (VENTANAS[ruta] || []).filter((x) => admin || !SOLO_ADMIN.test(x[0])), v = p.locator('dialog[open]').last();
      for (let i = 0; i < l.length; i++) {
        const [boton, titulo, campos] = l[i], propia = titulo[0] === '+'; if (i) await volver(() => r.falla(LEE, 'antes', 999), RATO); else r.falla(LEE, 'antes', 999);
        await main.getByRole('button', { name: boton, exact: true }).first().click(); await v.waitFor();
        assert.deepEqual(await v.evaluate((n) => [n.getAttribute('aria-label'), n.classList.contains('tapada')]), [propia ? titulo.slice(1) : titulo, !propia], ruta + ': ' + boton);
        if (propia) assert.doesNotMatch((await v.innerText()).replace(titulo.slice(1), ''), DATOS, ruta + ': ' + titulo + ' espera lo suyo');
        r.sinFallas(); r.soltar(); await p.locator('dialog[open]:not(.tapada)').waitFor(); assert.equal(await p.getByText('Trayendo lo último…').count(), 0);
        if (!campos) { await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); continue; }
        // 6. Guarda y ahí mismo se va el internet: lo que se veía no se queda como si fuera lo de ahora, ni mientras llega ni cuando ya se sabe que no llegó; y se sigue diciendo que quedó
        for (const c of Object.keys(campos)) await (campos[c] === true ? v.getByText(c, { exact: true }).click() : v.locator('.campo', { hasText: c }).locator('input').first().fill(campos[c].replace('NUEVO', admin ? 'NUEVO' : 'DOS'))); // con el mismo nombre avisaría del repetido
        r.falla(LEE, 'noSale', 999); await v.locator('.dlg-pie .btn-pri').last().click(); await v.waitFor({ state: 'detached' }); await apagado(ruta + ': de antes de guardar, mientras llega');
        await seRinde(otra); await apagado(ruta + ': de antes de guardar, si no llega'); assert.equal(await main.locator('.aviso.ok').count(), /clientes|proveedores/.test(ruta) ? 0 : 1, ruta + ': quedó guardado'); // ahí pasa a la ficha del nuevo, sin aviso
        assert.equal(await main.getByRole('button', { name: 'Intentar de nuevo' }).count(), 1, ruta + ': un solo botón'); r.sinFallas(); await otra.click(); await quieta(); assert.ok(/clientes|proveedores/.test(ruta) || await prende(), ruta + ': vuelve al pedirlo otra vez');
      }
      // 7. Algo que guardó en otra pantalla termina cuando ya está en esta: lo que ve es de antes de eso. Se apaga, lo dice y no deja abrir nada con esos datos; y si ahí mismo se va el internet, no borra lo que ya le dijo
      await saltar('inicio/ayuda'); await saltar(ruta); await quieta(); r.falla(LEE, 'antes', 999); await a.api('guardarTercero', { nombre: 'GUARDADO EN OTRA ' + (++hechos), tipo: 'cliente' }); await p.evaluate(() => ['jota:listo', 'jota:viejo'].forEach((x) => window.dispatchEvent(new CustomEvent(x, { detail: 'Nuevo cliente' }))));
      if (espera) await main.getByText('Cargando…').first().waitFor(); else { await main.locator('.al-dia:text-is("Actualizando…")').waitFor(); const usa = l.filter((x) => x[1][0] !== '+').map((x) => main.getByRole('button', { name: x[0], exact: true }).first())[0]; if (usa && await usa.count()) { await usa.click(); await p.locator('dialog.tapada').waitFor(); await p.keyboard.press('Escape'); await v.waitFor({ state: 'detached' }); } }
      if (!FORMULARIOS.test(ruta)) await apagado(ruta + ': de antes de lo que guardó en otra, mientras llega'); r.sinFallas(); r.falla(/./, 'noSale', 999); r.soltar(true); await seRinde(espera ? main.locator('[data-fallo]') : fijo);
      if (!FORMULARIOS.test(ruta)) await apagado(ruta + ': de antes de lo que guardó en otra, si no llega'); assert.match(await main.locator('> .mensajes').innerText(), /^Ya quedó guardado/, ruta); r.sinFallas(); await otra.click(); await quieta(); assert.equal(await p.locator('.previa, .actualizando, [data-al-dia], [data-fallo]').count(), 0, ruta + ': quedó al día');
    }

    /** Lo que otra persona hace desde otro aparato: algo que se nota en cada pantalla. */
    function jornada() {
      jefe = jefe || servidor('login', { idToken: 'tok-admin' }).session; const n = ++dia, otro = (x, d) => servidor(x, d, jefe), libre = () => r.env.filas('equipos').find((e) => e.estado === 'disponible').id;
      otro('recibirLote', { bodega_id: 'BO-000001', producto_texto: 'IPHONE ' + (80 + n) + ' PRUEBA', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', unidades: [1, 2, 3, 4].map((k) => ({ serie: 'PRUEBA' + (100000 + n * 10 + k) })) });
      otro('crearVenta', { cliente_id: 'TE-000003', tipo: 'credito', lineas: [{ equipo_id: libre(), precio_cop: 9000000 }], confirmar_bajo_minimo: true, confirmar_cupo: true, confirmar_repetido: true });
      otro('registrarAbono', { cliente_id: 'TE-000003', medio_id: 'CU-000001', monto: 50000 + n });
      otro('entregarConsignacion', { cliente_id: 'TE-000005', equipos: [{ equipo_id: libre(), precio_pactado: 7000000 }], confirmar_bajo_minimo: true, confirmar_cupo: true });
      otro('cambiarEstadoEquipos', { ids: [libre()], estado: 'reparacion', motivo: 'Pantalla ' + n }); otro('cambiarEstadoEquipos', { ids: [libre()], estado: 'baja', motivo: 'Se perdió ' + n });
      otro('guardarGasto', { descripcion: 'Gasto ' + n, monto: 50000 + n, categoria_id: 'CG-000001', cuenta_id: 'CU-000001', gmf: false }); otro('guardarCategoria', { nombre: 'Categoría ' + n, clase: 'operativo' });
      otro('guardarCuenta', { nombre: 'CAJA ' + n, tipo: 'efectivo', moneda: 'COP', gmf: false, saldo_inicial: 0 }); otro('registrarCompraUsdt', { tipo: 'compra', cuenta_id: 'CU-000001', wallet_id: r.env.filas('cuentas').find((c) => c.moneda === 'USDT').id, usdt: 100 + n, tasa: 3900, tercero: 'VENDEDOR' });
      otro('guardarPedido', { proveedor_id: 'TE-000006', moneda: 'USDT', tasa: 3500, lineas: [{ producto_id: 'PR-000001', cantidad: 1, valor_unit: 500 + n }] }); otro('registrarFlete', { pedido_id: 'PE-000001', concepto: 'flete', moneda: 'COP', valor: 20000 + n });
      otro('guardarPorPagar', { concepto: 'Deuda ' + n, proveedor_id: 'TE-000006', moneda: 'COP', valor: 260000 + n }); otro('registrarPagoPrestamo', { prestamo_id: 'PS-000001', fecha: r.env.ctx.hoyISO_(), cuenta_id: 'CU-000001', interes: 0, capital: 200000 + n });
      otro('guardarTercero', { nombre: 'COMPRADOR ' + n, tipo: 'cliente' }); otro('guardarTercero', { nombre: 'MAYORISTA ' + n, tipo: 'proveedor' }); otro('crearBodega', { nombre: 'LOCAL ' + n, tipo: 'propia' });
      otro('guardarUsuario', { nombre: 'PERSONA ' + n, email: 'persona' + n + '@ejemplo.com', rol: 'asistente', activo: true }); otro('fijarTasaManual', { valor: 3700 + n }); otro('guardarMargenes', { clientes: [{ id: 'TE-000003', margen_tipo: 'cop', margen_valor: 175000 + n }] });
    }

    /** Todo lo que se pidió y puede salir "de antes" contesta lo mismo un minuto y una hora después: si no, siempre parecería que algo cambió. */
    function alPasarUnMinuto(quien, pidio) {
      const [, LISTAS, CON_HORA] = fs.readFileSync(path.join(__dirname, '../../../api.js'), 'utf8').match(/var LISTAS = \/(.+?)\/, CON_HORA = \/(.+?)\/;/), hoy = r.env.ctx.hoyISO_();
      const pedido = [...new Set(pidio.filter((q) => new RegExp(LISTAS).test(q.action)).map((q) => JSON.stringify([q.action, q.data])))].map((x) => JSON.parse(x)); assert.ok(pedido.length > 5);
      r.env.reloj(hoy + 'T22:50:00-05:00'); const s = servidor('login', { idToken: 'tok-' + quien }).session;
      const todo = (hora) => { r.env.reloj(hoy + 'T' + hora + ':00-05:00'); return pedido.map(([accion, data]) => { const d = servidor(accion, data, s); if (d && new RegExp(CON_HORA).test(accion)) delete d.fecha; return accion + ' ' + JSON.stringify(d); }); };
      const uno = todo('22:50'); assert.deepEqual(todo('22:51'), uno); assert.deepEqual(todo('23:55'), uno); r.env.reloj('');
    }
  }
};
