'use strict';
/** Controles compartidos de modulos/ui.js. Sirve también de ejemplo para las pruebas de cada módulo. */
module.exports = async ({ abrir, assert, foto }) => {
  const t = await abrir({ rol: 'admin', movil: true });
  const p = t.page;
  // Se arma una pantalla de prueba con los controles
  await p.evaluate(() => {
    const root = U.vaciar(document.querySelector('main')), ctx = { root, admin: true, avisar() {}, recargar() {} };
    window.C = {
      pesos: UI.campoDinero('Pesos', { alCambiar: (n) => { window.ultimo = n; } }),
      usdt: UI.campoDinero('Dólares', { moneda: 'USDT' }),
      margen: UI.campoMargen('Margen', { tipo: 'pct', valor: 5, alCambiar: (m) => { window.margen = m; } }),
      cliente: UI.campoTercero(ctx, { alElegir: (c) => { window.cliente = c; } }),
      pagos: UI.campoPagos({ total: () => 1000000 }),
      periodo: UI.periodo({ tipo: 'mes', alCambiar: (r) => { window.rango = r; } })
    };
    window.elegidos = [];
    root.appendChild(UI.tarjeta('Prueba', C.pesos.nodo, C.usdt.nodo, C.margen.nodo, C.cliente.nodo, C.pagos.nodo, C.periodo.nodo));
    return UI.equipos().then((l) => {
      C.sel = UI.selectorEquipos({ equipos: l, elegido: (e) => elegidos.includes(e.id), alAgregar: (e) => window.lleno || elegidos.push(e.id), alQuitar: (e) => elegidos.splice(elegidos.indexOf(e.id), 1) });
      root.appendChild(UI.tarjeta('Equipos', C.sel.nodo));
      root.appendChild(UI.tarjeta('Pestañas', UI.pestanas([{ id: 'a', texto: 'Una', pintar: (c) => c.append('uno') }, { id: 'b', texto: 'Dos', pintar: (c) => c.append('dos') }]).nodo));
    });
  });
  // Con internet lento la tasa del día llega tarde: los pesos se pasan a USDT cuando llega (o cuando se escribe a mano), no quedan como la misma cifra
  await p.evaluate(() => {
    UI.olvidar();
    const real = API.llamar, puerta = new Promise((ok) => { window.abrirTasa = ok; });
    API.llamar = (a, d, o) => { const r = real.call(API, a, d, o); if (a !== 'getTasa') return r; window.pedida = r; return puerta.then(() => r); };
    window.lentos = [0, 1, 2].map(() => UI.campoPagos({ total: () => 3600000 }));
    lentos.forEach((c, i) => { document.querySelector('main').prepend(U.h('div', { id: 'lento' + i }, c.nodo)); if (i) c.llenar(3600000); });
    API.llamar = real;
  });
  const lento = (i, campo) => p.locator('#lento' + i).locator('label.campo', { hasText: campo }).locator('input');
  await lento(0, 'Valor').fill('3600000'); // escrito a mano; los otros dos los llena la app
  for (const i of [0, 1, 2]) { await p.locator('#lento' + i + ' select').selectOption({ label: 'Wallet USDT' }); assert.equal(await lento(i, 'Valor').inputValue(), '', 'sin tasa, 3.600.000 pesos no son 3.600.000 USDT'); }
  await p.locator('#lento2 select').selectOption({ label: 'Efectivo' });
  assert.equal(await lento(2, 'Valor').inputValue(), '3.600.000', 'al volver a pesos vuelve el valor');
  await lento(1, 'Tasa del día').pressSequentially('3600');
  assert.deepEqual(await p.evaluate(() => lentos[1].valor().map((x) => [x.monto, x.tasa])), [[1000, 3600]]);
  await p.evaluate(() => { abrirTasa(); return pedida.then(() => new Promise((ok) => setTimeout(ok, 60))); });
  const deHoy = (await t.api('getTasa')).valor;
  assert.deepEqual(await p.evaluate(() => lentos.slice(0, 2).map((c) => c.valor().map((x) => [x.monto, x.tasa]))), [[[Math.round(3600000 / deHoy * 100) / 100, deHoy]], [[1000, 3600]]]);
  await p.evaluate(() => [0, 1, 2].forEach((i) => document.querySelector('#lento' + i).remove()));
  const pesos = p.locator('label.campo', { hasText: 'Pesos' }).locator('input');
  await pesos.pressSequentially('3540000');
  assert.equal(await pesos.inputValue(), '3.540.000');
  await pesos.press('Backspace');
  assert.equal(await pesos.inputValue(), '354.000');
  assert.equal(await p.evaluate(() => window.ultimo), 354000);
  await p.evaluate(() => C.pesos.input.dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), { clipboardData: { getData: () => '$ 1.234.567,00' } })));
  assert.equal(await pesos.inputValue(), '1.234.567');
  // los centavos escritos a mano no multiplican el valor por cien; los miles separados con coma o con punto sí se entienden
  const escrito = async (txt) => { await pesos.fill(''); await pesos.pressSequentially(txt); const ve = await pesos.inputValue(), vale = await p.evaluate(() => C.pesos.valor()); await pesos.blur(); return [ve, vale, await pesos.inputValue()]; };
  assert.deepEqual(await escrito('11488000,37'), ['11.488.000,37', 11488000, '11.488.000']);
  assert.deepEqual(await escrito('11488000.5'), ['11.488.000.5', 11488000, '11.488.000']);
  assert.deepEqual(await escrito('1,500,000'), ['1.500.000', 1500000, '1.500.000']);
  assert.deepEqual(await escrito('1.500.000'), ['1.500.000', 1500000, '1.500.000']);
  assert.deepEqual(await escrito('2500,'), ['2.500,', 2500, '2.500']);
  await pesos.fill('1500000'); await pesos.press('End'); await pesos.press('Backspace');
  assert.equal(await p.evaluate(() => C.pesos.valor()), 150000, 'borrar un dígito no se confunde con centavos');
  await pesos.fill('11.488.000,37');
  assert.equal(await p.evaluate(() => C.pesos.valor()), 11488000, 'también cuando llega todo junto (dictado o autocompletar)');
  const usdt = p.locator('label.campo', { hasText: 'Dólares' }).locator('input');
  await usdt.fill('1.234,5');
  assert.equal(await p.evaluate(() => C.usdt.valor()), 1234.5);
  assert.deepEqual(await p.evaluate(() => ['800,25', '800.25', '3.500', '1,234.5', '', '1.234.567,8'].map((x) => UI.aNumero(x, 2))), [800.25, 800.25, 3500, 1234.5, null, 1234567.8]);
  // margen: cambiar a pesos vacía el valor y avisa
  await p.click('.margen .seg [data-id="cop"]');
  await p.locator('.margen input').fill('150000');
  assert.deepEqual(await p.evaluate(() => window.margen), { tipo: 'cop', valor: 150000 });
  // cliente: escribir filtra y elegir devuelve el tercero
  const cli = p.getByRole('combobox', { name: 'Cliente' });
  await cli.fill('alfa'); await p.getByRole('option', { name: /CLIENTE ALFA/ }).click();
  assert.equal(await p.evaluate(() => window.cliente.nombre + C.cliente.valor()), 'CLIENTE ALFATE-000002');
  // pagos: efectivo + USDT, con la equivalencia
  await p.locator('.pago-fila select').first().selectOption({ label: 'Efectivo' });
  await p.locator('.pago-fila input.num').first().fill('270000');
  assert.match(await p.locator('.pagos-resumen').innerText(), /Falta \$ 730\.000/);
  await p.getByRole('button', { name: /Agregar otro medio/ }).click();
  await p.locator('.pago-fila').nth(1).locator('select').selectOption({ label: 'Wallet USDT' });
  assert.equal(await p.locator('.pagos-resumen').innerText(), 'Pago completo.');
  assert.deepEqual(await p.evaluate(() => C.pagos.valor().map((x) => [x.monto, x.tasa || 0])), [[270000, 0], [200, 3650]]);
  // periodo
  await p.click('.periodo .seg [data-id="semana"]');
  assert.equal(await p.evaluate(() => new Date(window.rango.desde + 'T12:00:00Z').getUTCDay() + '-' + (Date.parse(window.rango.hasta) - Date.parse(window.rango.desde)) / 864e5), '1-6', 'lunes a domingo');
  assert.deepEqual(await p.evaluate(() => [UI.rango('mes', '2026-02-10').hasta, UI.rango('semana', '2026-12-20').desde, UI.rangoTxt(UI.rango('mes', '2026-12-20'))]), ['2026-02-28', '2026-12-14', 'diciembre de 2026']);
  // equipos: por IMEI exacto y por texto
  const imei = await p.evaluate(() => UI.equipos().then((l) => l.find((e) => e.estado === 'disponible').imei));
  await p.locator('.selector input').fill(imei); await p.locator('.selector input').press('Enter');
  assert.equal(await p.evaluate(() => window.elegidos.length), 1);
  await p.locator('.selector input').fill('macbook'); await p.waitForTimeout(200);
  await p.locator('.selec-eq').first().click();
  assert.equal(await p.evaluate(() => window.elegidos.length), 2);
  // pegar una lista: con renglones y comas, uno repetido, uno que ya estaba y uno que no existe
  const libres = await p.evaluate(() => UI.equipos().then((l) => l.filter((e) => e.estado === 'disponible' && /^\d{15}$/.test(e.imei) && !elegidos.includes(e.id)).slice(0, 5).map((e) => e.imei)));
  const pegar = (texto) => p.evaluate((x) => { const d = new DataTransfer(); d.setData('text', x); return document.querySelector('.selector input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, texto);
  assert.equal(await pegar(`${libres[0]}\n${libres[1]}, ${libres[2]}\n${libres[0]}\n${imei}\n350000000000099`), false, 'la lista no queda escrita en el buscador');
  assert.equal((await p.locator('.selector .mensajes').innerText()).trim(), 'Se agregaron 3 equipos. 1 ya estaba en la lista. No está para escoger: 350000000000099.');
  assert.equal(await p.evaluate(() => window.elegidos.length), 5);
  await p.locator('.selector input').fill(libres[3] + ' ' + libres[4]); // el teclado del celular pega sin avisar
  await p.getByText('Se agregaron 2 equipos.').waitFor();
  assert.deepEqual(await p.evaluate(() => [window.elegidos.length, document.querySelector('.selector input').value]), [7, '']);
  assert.equal(await pegar('iphone 17 pro'), true, 'lo que no es una lista de códigos se busca como siempre');
  // copiado de una hoja o de un chat, con el modelo al lado; y uno solo
  const otros = await p.evaluate(() => UI.equipos().then((l) => l.filter((e) => e.estado === 'disponible' && /^\d{15}$/.test(e.imei) && !elegidos.includes(e.id)).slice(0, 3).map((e) => e.imei)));
  assert.equal(await pegar(`iPhone 17 pm 256 naranja\t${otros[0]}\niPhone 15\tIMEI: ${otros[1]}\n`), false);
  assert.equal((await p.locator('.selector .mensajes').innerText()).trim(), 'Se agregaron 2 equipos.');
  assert.equal(await pegar('Este: ' + otros[2]), false); assert.match(await p.locator('.selector .mensajes').innerText(), new RegExp('^Agregado: .*' + otros[2]));
  assert.equal(await p.evaluate(() => window.elegidos.length), 10);
  // como los escribe el iPhone en Ajustes, varios en renglones; y si la pantalla no lo recibe (el pedido ya está completo) no dice "Agregado"
  const mas = await p.evaluate(() => UI.equipos().then((l) => l.filter((e) => e.estado === 'disponible' && /^\d{15}$/.test(e.imei) && !elegidos.includes(e.id)).slice(0, 3).map((e) => e.imei)));
  assert.equal(await pegar(mas.slice(0, 2).map((x) => 'IMEI ' + x.replace(/(\d{2})(\d{6})(\d{6})(\d)/, '$1 $2 $3 $4')).join('\n')), false);
  assert.equal((await p.locator('.selector .mensajes').innerText()).trim(), 'Se agregaron 2 equipos.');
  await p.evaluate(() => { window.lleno = true; }); await p.locator('.selector input').fill(mas[2]); await p.locator('.selector input').press('Enter');
  assert.equal((await p.locator('.selector .mensajes').innerText()).trim(), ''); assert.equal(await p.evaluate(() => window.elegidos.length), 12);
  await p.getByRole('tab', { name: 'Dos' }).click();
  assert.match(await p.locator('main').innerText(), /dos/);
  assert.equal(await t.desborda(), false, 'no se sale a lo ancho en el celular');
  await foto(t, 'todos');
  // guardar: se corta la red después de guardar, se cambia el valor y se guarda otra vez → el servidor no repite y hay que decir que el cambio no entró
  await p.evaluate(() => {
    const de = API.llamar, vistas = {}; let valor = 22000, cortes = 1;
    window.G = { ops: [], cambiar(v) { valor = v; }, cortar() { cortes = 1; }, fin() { API.llamar = de; } };
    API.llamar = (a, d, o) => { // como el servidor: lo de una misma clave se guarda una sola vez
      const ya = vistas[o.op]; G.ops.push(o.op); vistas[o.op] = ya || d;
      if (cortes-- > 0) return Promise.reject(new API.ApiError('RED', 'Sin conexión.'));
      if (ya) o.alRepetir();
      return Promise.resolve(vistas[o.op]);
    };
    const b = UI.botonGuardar('Guardar prueba', { accion: 'x', datos: () => ({ valor }), alGuardar: (d) => { G.quedo = d.valor; } });
    document.querySelector('main').append(b, b.mensajes);
  });
  const guardar = p.getByRole('button', { name: 'Guardar prueba' }), avisoViejo = p.locator('dialog', { hasText: 'Revise lo que quedó guardado' });
  await guardar.click(); await p.getByText('Sin conexión.').waitFor();
  await p.evaluate(() => G.cambiar(23000)); await guardar.click(); await avisoViejo.waitFor();
  assert.deepEqual(await p.evaluate(() => [G.quedo, G.ops[0] === G.ops[1]]), [22000, true]);
  await p.getByRole('button', { name: 'Entendido' }).click();
  // sin cambios de por medio no hay nada que avisar, y lo siguiente que se guarda va con otra clave
  await p.evaluate(() => { G.cortar(); G.cambiar(5000); }); await guardar.click(); await p.getByText('Sin conexión.').waitFor(); await guardar.click();
  await p.waitForFunction(() => G.quedo === 5000);
  assert.deepEqual([await avisoViejo.count(), await p.evaluate(() => new Set(G.ops).size)], [0, 2]);
  await p.evaluate(() => G.fin());
};
