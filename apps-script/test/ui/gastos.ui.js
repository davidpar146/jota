'use strict';
/** Gastos y categorías en el navegador. Solo comprueba lo que crea esta prueba: los demás módulos agregan sus propios gastos a la demostración. */
const plano = async (l) => (await l.innerText()).replace(/\s+/g, ' ');

module.exports = async ({ abrir, assert, foto }) => {
  const [uno, dos, tres, cuatro] = await Promise.all([abrir({ rol: 'admin' }), abrir({ rol: 'admin', movil: true }), abrir({ rol: 'asistente', movil: true }), abrir({ rol: 'admin', movil: true })]);
  await Promise.all([computador(uno), celular(dos).then(() => desdeOtra(dos)).then(() => imprevistos(dos)), asistente(tres), porPagar(cuatro)]);

  /** Atajos: la ventana de arriba, sus botones y cuentas, la fila de un gasto en la lista y el mensaje de la pantalla. */
  function de(t) {
    const p = t.page, dlg = () => p.locator('dialog[open]').last();
    return {
      dlg, valor: () => dlg().locator('.gas-valor input'), desc: () => dlg().getByRole('textbox', { name: '¿En qué se gastó?' }), categoria: () => dlg().getByRole('combobox', { name: 'Categoría' }),
      boton: (texto) => dlg().getByRole('button', { name: texto, exact: true }).click(), cuenta: (nombre) => dlg().locator('[data-cuenta]', { hasText: nombre }).click(),
      elegirCategoria: async (nombre) => { await dlg().getByRole('combobox', { name: 'Categoría' }).fill(nombre); await dlg().locator('.combo-lista').getByRole('option', { name: nombre }).click(); },
      fila: (texto) => p.locator('.gas-lista tr.clic', { hasText: texto }), mensaje: () => p.locator('.gas-msg'), cerradas: () => p.waitForFunction(() => !document.querySelector('dialog[open]')),
      listo: () => p.waitForFunction(() => !document.querySelector('.gas-cargando')), buscar: async (texto) => { await p.locator('.gas-filtros input').fill(texto); await p.waitForTimeout(260); },
      gasto: async (texto) => (await t.api('listarGastos', { texto })).gastos
    };
  }

  async function computador(t) {
    const p = t.page, v = de(t);
    // --- registrar dos seguidos desde el enlace directo ---
    await t.ir('finanzas/gastos?nuevo=1');
    assert.equal(await p.evaluate(() => location.hash), '#finanzas/gastos', 'al recargar no se abre otra vez la ventana');
    assert.equal(await v.valor().evaluate((x) => x === document.activeElement), true, 'se puede escribir el valor de una vez');
    await v.boton('Guardar');
    assert.match(await plano(v.dlg()), /Escriba el valor del gasto\./);
    await v.valor().fill('2500000');
    assert.doesNotMatch(await plano(v.dlg()), /Escriba el valor/, 'el error se quita al corregirlo');
    await v.desc().fill('Arriendo bodega de prueba');
    await v.categoria().fill('Bodega de prueba');
    await v.boton('Guardar');
    assert.match(await plano(v.dlg()), /La categoría "Bodega de prueba" no existe todavía/);
    await v.categoria().click(); await p.locator('.combo-crear').click();
    assert.equal(await v.dlg().getByRole('textbox', { name: 'Nombre' }).inputValue(), 'Bodega de prueba', 'crea ahí mismo con lo que se escribió');
    await v.boton('Crear categoría');
    await p.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
    assert.equal(await v.categoria().inputValue(), 'Bodega de prueba');
    await v.boton('Guardar');
    assert.match(await plano(v.dlg()), /Elija de qué cuenta salió la plata/);
    await v.cuenta('Bancolombia');
    assert.match(await plano(v.dlg()), /El banco cobra 4x1000: \$ 10\.000 Salen \$ 2\.510\.000 de Bancolombia: el gasto y el 4x1000\./);
    await foto(t, 'nuevo-computador');
    await v.boton('Guardar y registrar otro');
    await v.dlg().getByText('Guardado: Arriendo bodega de prueba por $ 2.500.000 de Bancolombia.').waitFor();
    assert.equal(await v.valor().inputValue(), '', 'queda lista para el siguiente');
    // el siguiente es en USDT: el valor en pesos ya escrito no se toma como USDT
    await v.valor().fill('90000'); await v.cuenta('Wallet USDT');
    assert.equal(await v.valor().inputValue(), '');
    assert.match(await plano(v.dlg()), /Escriba cuántos USDT fueron\. Poner 24,66 USDT/);
    await v.valor().fill('25,5');
    await v.dlg().locator('label.campo', { hasText: 'Tasa de ese día' }).locator('input').fill('3601');
    assert.match(await plano(v.dlg()), /Salen 25,5 USDT de Wallet USDT, que son \$ 91\.826\./);
    await v.desc().fill('Pauta de prueba'); await v.elegirCategoria('Publicidad y ventas');
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.match(await plano(v.mensaje()), /2 gastos guardados por \$ 2\.591\.826\./);

    // --- lista: 4x1000 dentro de su gasto, USDT con su tasa ---
    await v.buscar('de prueba');
    assert.match(await plano(v.fila('Arriendo bodega de prueba')), /Bodega de prueba Operativo Bancolombia \$ 2\.500\.000 \+ \$ 10\.000 de 4x1000/);
    assert.match(await plano(v.fila('Pauta de prueba')), /Wallet USDT \$ 91\.826 25,5 USDT a \$ 3\.601/);
    assert.match(await plano(p.locator('.gas-cuantos')), /2 gastos · \$ 2\.601\.826 con este filtro/); // 2.500.000 + 10.000 de su 4x1000 + 91.826
    const [descarga] = await Promise.all([p.waitForEvent('download'), p.locator('[data-exportar="gastos"]').click()]);
    assert.match(descarga.suggestedFilename(), /^JOTA_gastos_.*\.xlsx$/);

    // --- corregir: cambia de cuenta y de valor, y el 4x1000 se va ---
    await v.fila('Arriendo bodega de prueba').click();
    assert.equal(await v.valor().inputValue(), '2.500.000');
    await v.valor().fill('2400000'); await v.cuenta('Efectivo');
    assert.match(await plano(v.dlg()), /Salen \$ 2\.400\.000 de Efectivo\./);
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.match(await plano(v.mensaje()), /Corregido: Arriendo bodega de prueba por \$ 2\.400\.000 de Efectivo\./);
    assert.deepEqual((await v.gasto('Arriendo bodega de prueba')).map((g) => [g.valor, g.cuenta, g.gmf_cop]), [[2400000, 'Efectivo', 0]]);

    // --- repetir: uno idéntico el mismo día se pregunta ---
    await v.fila('Arriendo bodega de prueba').getByRole('button', { name: /^Repetir/ }).press('Enter');
    assert.equal(await p.locator('dialog[open]').count(), 1, 'con el teclado abre solo esa ventana, no también la fila');
    assert.match(await plano(v.dlg()), /^Repetir gasto/);
    await v.boton('Guardar');
    await v.dlg().getByText('Ya hay un gasto igual con esa fecha: Arriendo bodega de prueba por $2.400.000 de Efectivo.').waitFor();
    await v.boton('Sí, continuar'); await v.cerradas(); await v.listo();
    assert.equal(await v.fila('Arriendo bodega de prueba').count(), 2);

    // --- eliminar y deshacer: vuelve el mismo gasto ---
    const [pauta] = await v.gasto('Pauta de prueba');
    await v.fila('Pauta de prueba').click(); await v.boton('Eliminar');
    assert.match(await plano(v.dlg()), /Pauta de prueba por 25,5 USDT de Wallet USDT.*La plata vuelve a Wallet USDT\./);
    await v.boton('Eliminar'); await v.cerradas(); await v.listo();
    assert.equal(await v.fila('Pauta de prueba').count(), 0);
    await v.mensaje().getByRole('button', { name: 'Deshacer' }).click();
    await v.fila('Pauta de prueba').waitFor(); await v.listo();
    assert.deepEqual(await v.gasto('Pauta de prueba'), [pauta]);

    // --- una palabra larguísima no saca de la vista el valor ---
    await t.api('guardarGasto', { descripcion: 'x'.repeat(190), monto: 5000, categoria_id: pauta.categoria_id, cuenta_id: '' });
    await p.evaluate(() => UI.olvidar()); await t.ir('finanzas/gastos?tipo=mes');
    assert.equal(await p.locator('.gas-lista').evaluate((n) => n.scrollWidth - n.clientWidth), 0);

    // --- filtrar por categoría; "atrás" vuelve a lo mismo ---
    await v.buscar('');
    await p.getByRole('combobox', { name: 'Filtrar por categoría' }).selectOption({ label: 'Bodega de prueba' });
    assert.match(await plano(p.locator('.gas-cuantos')), /2 gastos · \$ 4\.800\.000 con este filtro/);
    await foto(t, 'lista-computador');
    await t.ir('finanzas/categorias');
    assert.match(await plano(p.locator('[data-categoria="Bodega de prueba"]')), /2 gastos · el último, .* \$ 4\.800\.000/);
    await p.goBack(); await t.quieto();
    assert.match(await plano(p.locator('.gas-cuantos')), /2 gastos · \$ 4\.800\.000 con este filtro/);

    // con fechas a mano no salen las flechas del periodo (llevaban a otro mes)
    assert.equal(await p.getByRole('button', { name: 'Anterior', exact: true }).isVisible(), true);
    await p.click('.periodo .seg [data-id="periodo"]'); await v.listo();
    assert.equal(await p.getByRole('button', { name: 'Anterior', exact: true }).isVisible(), false);

    // --- categorías: cambiar nombre y clase, desactivar, activar y eliminar pasando sus gastos ---
    await t.ir('finanzas/categorias');
    await p.locator('[data-categoria="Bodega de prueba"]').click();
    await v.dlg().getByRole('textbox', { name: 'Nombre' }).fill('Depósito de prueba'); await v.dlg().getByRole('radio', { name: /^Inversión en el local/ }).check();
    await v.boton('Guardar'); await v.cerradas();
    await p.locator('section', { has: p.getByRole('heading', { name: 'Inversión en el local' }) }).locator('[data-categoria="Depósito de prueba"]').waitFor();
    assert.match(await plano(v.mensaje()), /Guardado: Depósito de prueba \(inversión en el local\), con sus 2 gastos\./);
    assert.deepEqual((await v.gasto('Arriendo bodega de prueba')).map((g) => [g.categoria, g.clase]), [['Depósito de prueba', 'inversion_local'], ['Depósito de prueba', 'inversion_local']]);
    await p.locator('[data-categoria="Depósito de prueba"]').click(); await v.boton('Desactivar'); await v.cerradas();
    const fuera = p.locator('section', { has: p.getByRole('heading', { name: 'Desactivadas' }) }).locator('[data-categoria="Depósito de prueba"]');
    await fuera.click(); await v.boton('Activar'); await v.cerradas();
    await fuera.waitFor({ state: 'detached' });
    await p.locator('[data-categoria="Depósito de prueba"]').click(); await v.boton('Eliminar');
    await v.boton('Pasar y eliminar');
    assert.match(await plano(v.dlg()), /Elija a cuál categoría pasan sus gastos\./);
    await v.dlg().locator('select').selectOption({ label: 'Arriendo y administración' }); await v.boton('Pasar y eliminar'); await v.cerradas();
    await p.locator('[data-categoria="Depósito de prueba"]').waitFor({ state: 'detached' });
    assert.match(await plano(v.mensaje()), /Se eliminó Depósito de prueba\. Sus 2 gastos pasaron a Arriendo y administración\./);
    // si se busca una que no existe, se puede crear con ese nombre
    await p.getByRole('searchbox', { name: 'Buscar categoría' }).fill('Mensajería de prueba');
    await p.getByRole('button', { name: 'Crear "Mensajería de prueba"' }).click();
    assert.equal(await v.dlg().getByRole('textbox', { name: 'Nombre' }).inputValue(), 'Mensajería de prueba');
    await v.boton('Crear categoría');
    assert.match(await plano(v.dlg()), /Elija la clase\./);
    await v.dlg().getByRole('radio', { name: /^Operativo/ }).check(); await v.boton('Crear categoría'); await v.cerradas();
    await p.locator('[data-categoria="Mensajería de prueba"]').waitFor();
    await p.getByRole('searchbox', { name: 'Buscar categoría' }).fill('');
    // las que usa la app se renombran, pero no se eliminan
    await p.locator('[data-categoria="4x1000"]').click();
    assert.equal(await v.dlg().getByRole('button', { name: 'Eliminar' }).count(), 0);
    assert.match(await plano(v.dlg()), /La usa la app para/);
    assert.equal(await t.desborda(), false);
  }

  async function celular(t) {
    const p = t.page, v = de(t);
    const cats = {};
    (await t.api('listarCategorias')).categorias.forEach((c) => { cats[c.nombre] = c.id; });
    const { cuentas } = await t.api('listarCategorias'), banco = cuentas.find((c) => c.gmf).cuenta_id;
    for (const [descripcion, monto] of [['Recibo perdido uno', 41000], ['Recibo perdido dos', 59000]]) await t.api('guardarGasto', { descripcion, monto, categoria_id: cats['Sin soporte (revisar)'], cuenta_id: '' });
    await t.api('guardarGasto', { descripcion: 'Aseo de celular', monto: 500000, categoria_id: cats['Servicios y aseo'], cuenta_id: banco });
    await p.evaluate(() => UI.olvidar());

    // --- por revisar: buscar, marcar varios, cambiarles la categoría y deshacer ---
    await t.ir('finanzas/gastos');
    assert.equal(await t.desborda(), false, 'gastos no se sale a lo ancho');
    await foto(t, 'lista-celular');
    await p.locator('[data-revisar]').click(); await p.locator('h2', { hasText: 'Gastos por revisar' }).waitFor();
    await v.buscar('recibo perdido');
    await p.locator('[data-marcar-todos]').check();
    assert.match(await plano(p.locator('.gas-barra-m')), /2 gastos marcados · \$ 100\.000/);
    await v.fila('Recibo perdido uno').click(); // tocar la fila también desmarca
    assert.match(await plano(p.locator('.gas-barra-m')), /1 gasto marcado · \$ 59\.000/);
    await v.fila('Recibo perdido uno').click();
    await p.getByRole('combobox', { name: 'Categoría nueva' }).selectOption({ label: 'Transporte y domicilios' });
    await foto(t, 'revisar-celular');
    assert.equal(await t.desborda(), false, 'por revisar no se sale a lo ancho');
    await p.locator('[data-cambiar-categoria]').click();
    await v.mensaje().getByText('2 gastos pasaron a Transporte y domicilios.').waitFor(); await v.listo();
    assert.equal(await v.fila('Recibo perdido').count(), 0, 'ya no están por revisar');
    await v.mensaje().getByRole('button', { name: 'Deshacer' }).click();
    await v.fila('Recibo perdido uno').waitFor();
    // corregir uno solo desde ahí
    await v.listo(); await v.fila('Recibo perdido uno').getByRole('button', { name: /^Corregir/ }).click();
    await v.elegirCategoria('Empaques e insumos'); await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.equal(await v.fila('Recibo perdido uno').count(), 0);
    await p.goBack(); await t.quieto();
    assert.equal(await p.locator('h2', { hasText: 'Lista de gastos' }).count(), 1, '"atrás" vuelve a los gastos');

    // --- lo automático dice de dónde viene y lleva allá ---
    await p.getByRole('combobox', { name: 'Filtrar por categoría' }).selectOption({ label: '4x1000' });
    await v.fila('Aseo de celular').click();
    assert.match(await plano(v.dlg()), /Del gasto "Aseo de celular".*Este gasto lo creó la app, por eso no se cambia aquí\./);
    assert.equal(await v.dlg().getByRole('button', { name: 'Guardar' }).count(), 0);
    await v.boton('Abrir ese gasto');
    await p.waitForFunction(() => { const i = document.querySelector('dialog[open] .gas-valor input'); return i && i.value === '500.000'; });
    // los botones se alcanzan con el dedo y la ventana cabe
    const chicos = await v.dlg().locator('button:visible').evaluateAll((l) => l.filter((b) => b.getBoundingClientRect().height < 36).map((b) => b.textContent));
    assert.deepEqual(chicos, []);
    await foto(t, 'corregir-celular');
    await v.boton('Cerrar');

    // --- registrar con lo que ya se ha usado: la descripción trae su categoría ---
    await p.locator('[data-nuevo-gasto]').click();
    await v.valor().fill('38000'); await v.desc().fill('aseo de cel');
    await v.dlg().locator('.gas-sug .chip', { hasText: 'Aseo de celular' }).click();
    assert.equal(await v.categoria().inputValue(), 'Servicios y aseo');
    await v.cuenta('Sin cuenta');
    assert.match(await plano(v.dlg()), /no baja el saldo de ninguna cuenta/);
    // con fecha de otro mes no sale en la lista: se dice y se ofrece verlo
    await v.dlg().locator('input[type=date]').fill(await p.evaluate(() => UI.masDias(UI.rango('mes', U.hoyISO()).desde, -3)));
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.match(await plano(v.mensaje()), /Guardado: Aseo de celular por \$ 38\.000 \(sin cuenta\)\..*por eso no sale en esta lista/);
    await v.mensaje().getByRole('button', { name: /^Ver / }).click(); await t.quieto();
    assert.match(await plano(v.fila('Aseo de celular')), /\$ 38\.000/);
    // repetir uno que dice el mes: queda con la fecha y el mes de hoy
    const [fecha, antes, ahora] = await p.evaluate(() => { const f = UI.masDias(UI.rango('mes', U.hoyISO()).desde, -3), m = (x) => UI.rangoTxt(UI.rango('mes', x)).split(' ')[0]; return [f, m(f), m(U.hoyISO())]; });
    await t.api('guardarGasto', { descripcion: 'CUOTA DE ' + antes.toUpperCase() + ' DEL LOCAL', monto: 70000, categoria_id: cats['Servicios y aseo'], cuenta_id: '', fecha });
    await p.evaluate(() => { UI.olvidar(); location.hash += '&cuenta=-'; }); await t.quieto(); // "-": los que no salieron de ninguna cuenta
    await v.fila('CUOTA DE').click(); await v.boton('Repetir');
    assert.equal(await v.desc().inputValue(), 'CUOTA DE ' + ahora.toUpperCase() + ' DEL LOCAL');
    assert.equal(await v.dlg().locator('input[type=date]').inputValue(), await p.evaluate(() => U.hoyISO()));
    await v.boton('Cerrar');
    await t.ir('finanzas/categorias');
    assert.equal(await t.desborda(), false, 'categorías no se sale a lo ancho');
    await foto(t, 'categorias-celular');
  }

  /** Las ventanas que llaman otras pantallas: Gastos.nuevo y Gastos.abrir. */
  async function desdeOtra(t) {
    const p = t.page, v = de(t), l = await t.api('listarCategorias');
    const datos = { cuenta_id: l.cuentas.find((c) => c.tipo === 'efectivo').cuenta_id, categoria_id: l.categorias.find((c) => c.nombre === 'Empaques e insumos').id };
    // desde el inicio, que se vuelve a cargar al guardar: igual dice qué quedó guardado
    await t.ir('inicio/resumen'); await p.locator('[data-acceso="gasto"]').click();
    await v.valor().fill('12000'); await v.desc().fill('Desde el inicio'); await v.elegirCategoria('Empaques e insumos'); await v.cuenta('Efectivo');
    await v.boton('Guardar'); await v.cerradas();
    await p.locator('main').getByText('Gasto guardado: Desde el inicio por $ 12.000 de Efectivo.').first().waitFor();
    // un gasto que puso la app abre lo que lo causó, no una lista: los intereses, su pago; el pago queda señalado
    const prestamo = (await t.api('getPrestamos')).prestamos[0], hoy = await p.evaluate(() => U.hoyISO());
    const pago = (await t.api('registrarPagoPrestamo', { prestamo_id: prestamo.id, fecha: hoy, cuenta_id: datos.cuenta_id, interes: 123000, capital: 0 })).pagos.find((x) => x.interes === 123000).id;
    await p.evaluate(() => UI.olvidar());
    await t.ir('finanzas/gastos'); await v.fila('Intereses ' + prestamo.nombre).filter({ hasText: '123.000' }).click();
    await v.dlg().locator('[data-accion="ver-causa"]').click(); await t.quieto();
    assert.equal(await p.evaluate(() => location.hash), '#finanzas/plan?pago=' + pago);
    assert.match(await plano(p.locator('.plan-pagos tr.marcada')), /\$ 123\.000/);
    await p.evaluate(() => { Pantallas.S.bancos = (ctx) => { window.otra = ctx; window.avisos = []; ctx.root.textContent = 'Otra pantalla'; }; });
    await t.ir('finanzas/bancos');
    await p.evaluate((d) => { Gastos.nuevo(otra, Object.assign({ alGuardar: (g, eliminado) => avisos.push([g.descripcion, g.valor, !!eliminado].join(' ')) }, d)); }, datos);
    await v.dlg().locator('[data-cuenta][aria-pressed="true"]', { hasText: 'Efectivo' }).waitFor();
    assert.equal(await v.categoria().inputValue(), 'Empaques e insumos', 'llega con la cuenta y la categoría elegidas');
    assert.equal(await v.dlg().locator('[data-cuenta="debe"]').count(), 0, 'la plata ya salió de esa cuenta: no se ofrece dejarlo por pagar');
    await v.valor().fill('15000'); await v.desc().fill('Desde otra'); await v.boton('Guardar y registrar otro');
    await v.boton('Corregirlo'); await v.valor().fill('16000'); await v.boton('Guardar');
    await v.dlg().getByText('Corregido: Desde otra por $ 16.000 de Efectivo.').waitFor();
    await v.boton('Corregirlo'); await v.boton('Eliminar'); await v.boton('Eliminar');
    await v.dlg().getByText('Eliminado: Desde otra').waitFor();
    assert.deepEqual(await p.evaluate(() => avisos), ['Desde otra 15000 false', 'Desde otra 16000 false', 'Desde otra 16000 true'], 'avisa de cada cambio a quien la abrió');
    await v.valor().fill('17000'); await v.desc().fill('Desde otra'); await v.elegirCategoria('Empaques e insumos'); await v.boton('Guardar'); await v.cerradas();
    const [g] = await v.gasto('Desde otra');
    await p.evaluate((id) => { avisos = []; Gastos.abrir(otra, id, { alCambiar: () => avisos.push('cambió') }); }, g.id);
    await v.dlg().getByText('Corregir gasto').waitFor(); await v.valor().fill('18000'); await v.boton('Guardar'); await v.cerradas();
    assert.deepEqual([await p.evaluate(() => avisos), (await v.gasto('Desde otra')).map((x) => x.valor)], [['cambió'], [18000]]);
    // sin alGuardar lo dice la pantalla; y al irse a otra, la ventana se cierra
    await p.evaluate((d) => { Gastos.nuevo(otra, d); }, datos);
    await v.valor().fill('19000'); await v.boton('Guardar').then(v.cerradas);
    assert.match(await plano(p.locator('main > .mensajes')), /Gasto guardado: Empaques e insumos por \$ 19\.000 de Efectivo\./);
    await p.evaluate((d) => { Gastos.nuevo(otra, d); }, datos); await v.valor().waitFor();
    await t.ir('inicio/resumen');
    assert.equal(await p.locator('dialog[open]').count(), 0);
  }

  /** Internet lento o cortado, y el 4x1000 al corregir y al repetir. */
  async function imprevistos(t) {
    const p = t.page, v = de(t), l = await t.api('listarCategorias'), suyos = async (texto) => (await v.gasto(texto)).filter((g) => g.editable).map((g) => [g.valor, g.gmf_cop]);
    const base = { cuenta_id: l.cuentas.find((c) => c.gmf).cuenta_id, categoria_id: l.categorias.find((c) => c.nombre === 'Servicios y aseo').id };
    const abrir = () => p.evaluate((d) => { Gastos.nuevo(otra, d); }, base);
    /** El servidor guarda, pero su respuesta no llega: ni la primera vez ni en el reintento que la app hace sola. */
    const cortar = (accion) => p.evaluate((a) => { const de = JotaMock.handle; let n = 0; JotaMock.handle = (c) => Promise.resolve(de.call(JotaMock, c)).then((r) => { if (c.action !== a) return r; if (++n < 3) return { ok: false, code: 'RED', error: 'Se cortó la red' }; JotaMock.handle = de; return r; }); }, accion);
    await t.ir('finanzas/bancos');
    // se toca Guardar antes de que lleguen las listas: se guarda apenas llegan, sin volver a tocar
    await p.evaluate(() => {
      const de = JotaMock.handle, espera = new Promise((r) => { window.llegan = () => { JotaMock.handle = de; r(); }; });
      JotaMock.handle = (c) => (c.action === 'listarCategorias' ? espera : Promise.resolve()).then(() => de.call(JotaMock, c));
      UI.olvidar();
    });
    await abrir(); await v.valor().fill('21000'); await v.desc().fill('Con internet lento'); await v.boton('Guardar');
    assert.match(await plano(v.dlg()), /Apenas lleguen se guarda\./);
    await p.evaluate(() => { llegan(); }); await v.cerradas();
    assert.deepEqual(await suyos('Con internet lento'), [[21000, 84]]);
    // no llegaron: se pueden volver a pedir
    await p.evaluate(() => { const de = JotaMock.handle; JotaMock.handle = (c) => { if (c.action !== 'listarCategorias') return de.call(JotaMock, c); JotaMock.handle = de; return Promise.resolve({ ok: false, code: 'INTERNAL', error: 'No llegaron' }); }; UI.olvidar(); });
    await abrir(); await v.dlg().getByText('No llegaron').waitFor();
    await v.boton('Cargar las cuentas y las categorías'); await v.dlg().locator('[data-cuenta][aria-pressed="true"]').waitFor(); await v.boton('Cerrar');
    // se corta la red después de que el servidor guardó, y se toca el otro botón: queda uno solo. Si además cambió el valor, queda con el último
    for (const [texto, valor, cambiado, gmf] of [['Con la red cortada', 22000, 0, 88], ['Cambiado sin red', 23000, 24000, 96]]) {
      await cortar('guardarGasto'); await abrir(); await v.valor().fill(String(valor)); await v.desc().fill(texto); await v.boton('Guardar');
      await v.dlg().getByText('Se cortó la red').waitFor(); if (cambiado) await v.valor().fill(String(cambiado));
      await v.boton('Guardar y registrar otro'); await v.dlg().getByText('Guardado: ' + texto + ' por').waitFor(); await v.boton('Cerrar');
      assert.deepEqual(await suyos(texto), [[cambiado || valor, gmf]]);
    }
    // le faltaron ceros: al corregirlo paga el 4x1000 como si se hubiera registrado bien
    const g = await t.api('guardarGasto', Object.assign({ descripcion: 'Faltaron ceros', monto: 100 }, base));
    await p.evaluate((id) => { Gastos.abrir(otra, id, { alCambiar: () => {} }); }, g.id);
    await v.dlg().locator('[data-cuenta][aria-pressed="true"]').waitFor(); await v.valor().fill('100000');
    assert.match(await plano(v.dlg()), /Salen \$ 100\.400 de Bancolombia: el gasto y el 4x1000\./);
    await v.boton('Guardar'); await v.cerradas();
    assert.deepEqual(await suyos('Faltaron ceros'), [[100000, 400]]);
    // uno de cuando no se cobraba 4x1000: al corregirlo sigue sin él, pero al repetirlo manda la cuenta
    await t.api('guardarGasto', Object.assign({ descripcion: 'Sin 4x1000', monto: 50000, gmf: false }, base));
    await t.ir('finanzas/gastos'); await v.fila('Sin 4x1000').click();
    await v.dlg().getByText('Salen $ 50.000 de Bancolombia.').waitFor(); await v.boton('Repetir');
    await v.dlg().getByText('Salen $ 50.200 de Bancolombia: el gasto y el 4x1000.').waitFor(); await v.boton('Cerrar');
    // varios a la vez: tras un corte quedan en la última categoría que se eligió, y si se desmarcan mientras guarda igual avisa cuáles pasaron
    for (const descripcion of ['Grupo uno', 'Grupo dos']) await t.api('guardarGasto', Object.assign({}, base, { descripcion, monto: 1000, cuenta_id: '' }));
    await p.evaluate(() => UI.olvidar()); await t.ir('finanzas/gastos?tipo=mes'); await v.buscar('grupo'); await p.locator('[data-marcar-varios]').click();
    const pasar = async (a) => { await p.getByRole('combobox', { name: 'Categoría nueva' }).selectOption({ label: a }); await p.locator('[data-cambiar-categoria]').click(); };
    const pasaron = async (a) => { await v.mensaje().getByText('2 gastos pasaron a ' + a + '.').waitFor(); await v.listo(); assert.deepEqual((await v.gasto('Grupo')).map((x) => x.categoria), [a, a]); };
    await cortar('reclasificarGastos'); await p.locator('[data-marcar-todos]').check(); await pasar('Parqueadero'); await p.getByText('Se cortó la red').waitFor();
    await pasar('Transporte y domicilios'); await pasaron('Transporte y domicilios');
    await p.evaluate(() => { const de = JotaMock.handle; JotaMock.handle = (c) => { if (c.action !== 'reclasificarGastos') return de.call(JotaMock, c); JotaMock.handle = de; return new Promise((r) => { window.responder = r; }).then(() => de.call(JotaMock, c)); }; });
    await p.locator('[data-marcar-todos]').check(); await pasar('Parqueadero'); await p.getByRole('button', { name: 'Desmarcar', exact: true }).click();
    await p.evaluate(() => { responder(); }); await pasaron('Parqueadero');
    // en el celular más angosto nada se sale de la pantalla
    await p.setViewportSize({ width: 320, height: 640 });
    for (const r of ['finanzas/gastos?tipo=mes', 'finanzas/gastos?revisar=1', 'finanzas/categorias']) { await t.ir(r); assert.equal(await t.desborda(), false, r); }
  }

  /** Lo que todavía no se ha pagado: se anota con su deuda, y se ve, se paga y se corrige sin salir de Gastos. */
  async function porPagar(t) {
    const p = t.page, v = de(t), dia = (n) => p.evaluate((x) => UI.masDias(U.hoyISO(), x), n), hace40 = await dia(-40), todo = 'finanzas/gastos?tipo=periodo&desde=' + hace40 + '&hasta=' + await dia(0);
    const cats = {}, listas = await t.api('listarCategorias'); listas.categorias.forEach((c) => { cats[c.nombre] = c.id; });
    const debe = () => v.dlg().locator('[data-cuenta="debe"]').click(), quien = () => v.dlg().getByRole('combobox', { name: /^¿A quién se le debe/ });
    const campo = (etiqueta) => v.dlg().locator('.campo', { hasText: etiqueta }).locator('input, select').first(), elegido = () => v.dlg().locator('[data-cuenta][aria-pressed="true"]').innerText();
    const suyo = async (texto) => (await v.gasto(texto)).map((g) => [g.valor, g.categoria, g.pago && g.pago.texto]), deudas = async (texto) => (await t.api('listarPorPagar', { estado: 'todas' })).cuentas.filter((c) => c.concepto === texto && c.estado !== 'anulada');
    const chicos = () => v.dlg().locator('button:visible').evaluateAll((l) => l.filter((b) => b.getBoundingClientRect().height < 40 && !b.closest('.combo')).map((b) => b.textContent));
    const pagar = async (valor) => { await campo('¿De qué cuenta sale?').selectOption(listas.cuentas.find((c) => c.tipo === 'efectivo').cuenta_id); if (valor) await campo('¿Cuánto paga?').fill(valor); await v.boton('Guardar pago'); await v.cerradas(); await v.listo(); };

    // --- registrarlo: a quién y para cuándo son opcionales, pero un nombre a medio escribir no se pierde callado ---
    await t.ir('finanzas/gastos?nuevo=1');
    await v.valor().fill('1850000'); await v.desc().fill('Arriendo de prueba'); await v.elegirCategoria('Arriendo y administración'); await debe();
    assert.match(await plano(v.dlg()), /Cuenta como gasto desde esa fecha y queda en Compras › Por pagar\. La plata sale cuando lo pague\./);
    await quien().fill('Nadie con ese nombre'); await v.boton('Guardar');
    assert.match(await plano(v.dlg()), /"Nadie con ese nombre" no está en la lista: elíjalo, créelo ahí mismo o deje ese dato vacío\./);
    await quien().fill('usa demo'); await v.dlg().getByRole('option', { name: /PROVEEDOR USA DEMO/ }).click();
    await campo(/^Fecha/).fill(await dia(-5)); await campo('¿Para cuándo?').fill(await dia(-2));
    assert.deepEqual(await chicos(), []); assert.equal(await t.desborda(), false, 'la ventana no se sale a lo ancho');
    await foto(t, 'por-pagar-nuevo');
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.match(await plano(v.mensaje()), /Guardado: Arriendo de prueba por \$ 1\.850\.000, por pagar a PROVEEDOR USA DEMO\./);

    // --- los que faltan por pagar, de cualquier fecha; se paga ahí mismo, una parte y después el resto ---
    const { por_pagar: faltan } = await t.api('listarGastos');
    await t.ir(todo);
    assert.match(await plano(p.locator('.gas-aviso', { has: p.locator('[data-falta]') })), new RegExp((faltan.n === 1 ? 'Falta por pagar 1 gasto: ' : 'Faltan por pagar ' + faltan.n + ' gastos: ') + faltan.total.toLocaleString('es-CO').replace(/^/, '\\$ ').replace(/\./g, '\\.')));
    await p.locator('[data-falta]').click(); await p.locator('h2', { hasText: 'Gastos sin pagar' }).waitFor(); await v.listo();
    assert.equal(await p.locator('.gas-lista tr.clic').count(), faltan.n);
    const arriendo = v.fila('Arriendo de prueba');
    assert.match(await plano(arriendo), /^\S+ Arriendo de prueba Por pagar A PROVEEDOR USA DEMO · venció el \S+ Arriendo y administración/);
    assert.ok((await arriendo.getByRole('button', { name: 'Pagar Arriendo de prueba' }).boundingBox()).height >= 40, 'en el celular "Pagar" se ve y se alcanza con el dedo');
    assert.equal(await t.desborda(), false, 'sin pagar no se sale a lo ancho'); await foto(t, 'sin-pagar-celular');
    await arriendo.getByRole('button', { name: /^Pagar/ }).click(); await pagar('850000');
    assert.match(await plano(v.mensaje()), /Pagó \$ 850\.000 desde Efectivo\. Arriendo de prueba: faltan \$ 1\.000\.000\./);
    assert.match(await plano(arriendo), /Arriendo de prueba Pagado en parte A PROVEEDOR USA DEMO · faltan \$ 1\.000\.000 · venció el .* \$ 1\.850\.000/);
    // se corrige en la ventana de su deuda, con los pagos a la vista
    await arriendo.click(); await v.dlg().getByText('Es un gasto: Arriendo y administración.').waitFor();
    assert.match(await plano(v.dlg()), /Pagó \$ 850\.000 .*Falta \$ 1\.000\.000/);
    await v.boton('Corregir'); assert.match(await plano(v.dlg()), /^Corregir · Arriendo de prueba /, 'con el nombre como lo escribió');
    await campo(/^Valor/).fill('1900000'); await v.dlg().getByRole('combobox', { name: 'Categoría del gasto' }).click(); await v.dlg().getByRole('option', { name: /Servicios y aseo/ }).click();
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.match(await plano(v.mensaje()), /Corregido: Arriendo de prueba por \$ 1\.900\.000 a PROVEEDOR USA DEMO\. Cuenta como gasto en Servicios y aseo\./);
    assert.deepEqual(await suyo('Arriendo de prueba'), [[1900000, 'Servicios y aseo', 'Pagado en parte']]);
    await arriendo.getByRole('button', { name: /^Pagar/ }).click(); await pagar();
    assert.equal(await arriendo.count(), 0, 'ya no falta');
    await p.getByRole('button', { name: '‹ Volver a los gastos' }).click(); await t.quieto(); await t.ir(todo);
    assert.match(await plano(arriendo), /Arriendo de prueba Pagado A PROVEEDOR USA DEMO/);
    assert.equal(await arriendo.getByRole('button').count(), await arriendo.getByRole('button', { name: /^Repetir/ }).count(), 'pagado ya no ofrece pagarlo');

    // --- repetirlo: otra vez queda por pagar, al mismo; el siguiente del cuaderno empieza sin a quién ni para cuándo ---
    await arriendo.click(); await v.boton('Repetir'); await v.dlg().locator('[data-cuenta="debe"][aria-pressed="true"]').waitFor();
    await p.waitForFunction(() => /USA DEMO/.test(document.querySelector('dialog[open] .gas-debe .combo input').value));
    await campo('¿Para cuándo?').fill(await dia(20)); await v.boton('Guardar y registrar otro');
    await v.dlg().getByText('Guardado: Arriendo de prueba por $ 1.900.000, por pagar a PROVEEDOR USA DEMO.').waitFor();
    assert.deepEqual([await elegido(), await quien().inputValue(), await campo('¿Para cuándo?').inputValue()], ['Todavía no lo he pagado', '', '']);
    await v.boton('Corregirlo'); await v.boton('Anular'); await v.dlg().locator('textarea').fill('Era de prueba'); await v.boton('Anular');
    await v.dlg().getByText('Eliminado: Arriendo de prueba').waitFor();
    assert.deepEqual([(await suyo('Arriendo de prueba')).length, (await deudas('Arriendo de prueba')).length], [1, 1], 'se anulan la deuda y su gasto');

    // --- en USDT: vale a la tasa de hoy mientras se deba, y la de un día sin registro se pide ---
    await v.valor().fill('420000'); await v.desc().fill('Pauta de prueba'); await v.elegirCategoria('Publicidad y ventas');
    await v.dlg().locator('.gas-debe').getByRole('button', { name: 'USDT', exact: true }).click();
    assert.match(await plano(v.dlg()), /Escriba cuántos USDT fueron\. Poner [\d,]+ USDT/);
    await v.valor().fill('100');
    const tasa = (await t.api('getTasa')).valor, pesos = '$ ' + Math.round(100 * tasa).toLocaleString('es-CO');
    assert.ok((await plano(v.dlg())).includes('La plata sale cuando lo pague. Hoy son ' + pesos + ': lo que falte cambia con la tasa.'));
    await campo(/^Fecha/).fill(await dia(-80)); await v.boton('Guardar');
    await v.dlg().locator('.aviso.error').waitFor();
    await campo('Tasa de ese día (opcional)').fill('3500'); assert.deepEqual(await chicos(), []); await foto(t, 'por-pagar-usdt');
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    const [pauta] = await deudas('Pauta de prueba');
    assert.deepEqual([pauta.valor, pauta.moneda, pauta.tasa_registro, pauta.costo_cop, await suyo('Pauta de prueba')], [100, 'USDT', 3500, Math.round(100 * tasa), [[Math.round(100 * tasa), 'Publicidad y ventas', 'Por pagar']]]);

    // --- uno que se había anotado como pagado: la plata vuelve a su cuenta y queda por pagar. Y pagarlo registrándolo otra vez se pregunta ---
    const efectivo = listas.cuentas.find((c) => c.tipo === 'efectivo').cuenta_id;
    await t.api('guardarGasto', { descripcion: 'Contador de prueba', monto: 600000, categoria_id: cats['Nómina y honorarios'], cuenta_id: efectivo }); await p.evaluate(() => UI.olvidar()); await t.ir('finanzas/gastos');
    await v.fila('Contador de prueba').click(); await debe();
    assert.match(await plano(v.dlg()), /La plata vuelve a Efectivo\. Cuenta como gasto desde esa fecha/);
    await v.boton('Guardar'); await v.cerradas(); await v.listo();
    assert.match(await plano(v.mensaje()), /Corregido: Contador de prueba por \$ 600\.000, por pagar\./);
    assert.deepEqual(await suyo('Contador de prueba'), [[600000, 'Nómina y honorarios', 'Por pagar']]);
    await p.locator('[data-nuevo-gasto]').click(); await v.valor().fill('600000'); await v.desc().fill('Contador de prueba'); await v.cuenta('Efectivo'); await v.boton('Guardar');
    await v.dlg().getByText(/Ese gasto parece uno que ya anotó y falta pagar: Contador de prueba, .*toque "Pagar"/).waitFor();
    await v.boton('Cancelar'); await v.boton('Cerrar');

    // --- se cortó la red cuando ya había quedado con su deuda y se cambió el valor: se avisa, y no queda dos veces ---
    await p.evaluate(() => { const de = JotaMock.handle; let n = 0; JotaMock.handle = (c) => Promise.resolve(de.call(JotaMock, c)).then((r) => { if (c.action !== 'guardarGasto') return r; if (++n < 3) return { ok: false, code: 'RED', error: 'Se cortó la red' }; JotaMock.handle = de; return r; }); });
    await p.locator('[data-nuevo-gasto]').click(); await v.valor().fill('70000'); await v.desc().fill('Internet de prueba'); await v.elegirCategoria('Servicios y aseo'); await debe(); await v.boton('Guardar');
    await v.dlg().getByText('Se cortó la red').waitFor(); await v.valor().fill('75000'); await v.boton('Guardar');
    await v.dlg().getByText(/el primer intento sí se había guardado/).waitFor(); await v.boton('Entendido'); await v.cerradas(); await v.listo();
    assert.deepEqual([await suyo('Internet de prueba'), (await deudas('Internet de prueba')).map((c) => c.valor)], [[[70000, 'Servicios y aseo', 'Por pagar']], [70000]]);

    // lo que falta en USDT se suma a la tasa de este momento, que ya puede no ser la del valor de su fila
    await t.ir('finanzas/gastos?falta=1');
    assert.match(await plano(p.locator('.gas-cuantos')), /^\d+ gastos · faltan \$ [\d.]+ a la tasa de hoy/);
    await v.buscar('internet de prueba');
    assert.match(await plano(p.locator('.gas-cuantos')), /^1 gasto · faltan \$ 70\.000 con este filtro/, 'en pesos no hay tasa que decir');

    // en el celular más angosto nada se sale, ni en la lista ni en la ventana
    await p.setViewportSize({ width: 320, height: 640 });
    for (const r of [todo, 'finanzas/gastos?falta=1']) { await t.ir(r); assert.equal(await t.desborda(), false, r); }
    await t.ir('finanzas/gastos?nuevo=1'); await debe(); assert.equal(await v.dlg().evaluate((d) => d.scrollWidth > d.clientWidth + 1), false, 'la ventana cabe en 320');
    await v.boton('Cerrar');
    // mientras el servidor publicado sea el anterior, la lista se sigue viendo
    await p.evaluate(() => { const de = JotaMock.handle; JotaMock.handle = (c) => Promise.resolve(de.call(JotaMock, c)).then((r) => { if (c.action === 'listarGastos') { delete r.data.por_pagar; JotaMock.handle = de; } return r; }); UI.olvidar(); });
    await t.ir(todo); await v.fila('Arriendo de prueba').waitFor(); assert.equal(await p.locator('[data-falta]').count(), 0);
  }

  async function asistente(t) {
    const p = t.page;
    for (const ruta of ['finanzas/gastos?nuevo=1', 'finanzas/categorias']) {
      await t.ir(ruta);
      assert.equal(await p.evaluate(() => location.hash), '#inicio/resumen', 'el asistente no llega a ' + ruta);
      assert.equal(await p.locator('dialog[open]').count(), 0);
    }
    assert.equal(await p.evaluate(() => Gastos.nuevo({ admin: false }) || Compras.pagar({ admin: false }, 'CP-000001', {}) || Compras.deuda({ admin: false }, 'CP-000001', {}) || document.querySelector('dialog[open]')), null, 'ni con la ventana que usan otras pantallas');
    for (const [accion, data] of [['listarGastos', {}], ['guardarGasto', { descripcion: 'x', monto: 1 }], ['eliminarGasto', { id: 'GA-000001' }], ['reclasificarGastos', { ids: ['GA-000001'], categoria_id: 'CG-000001' }], ['listarCategorias', {}], ['guardarCategoria', { nombre: 'x', clase: 'operativo' }], ['eliminarCategoria', { id: 'CG-000001' }]]) {
      const r = await p.evaluate(([a, d]) => API.llamar(a, d).then(() => 'pasó', (e) => e.code), [accion, data]);
      assert.equal(r, 'FORBIDDEN', accion);
    }
  }
};
