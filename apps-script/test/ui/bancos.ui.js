'use strict';
/**
 * Bancos: medios de pago, registrar, anular y corregir, comprar USDT, saldos iniciales y conciliar.
 * Trabaja en una cuenta propia ("BANCO DE PRUEBA"): así no depende de lo que agreguen los demás a la demostración.
 */
const HECHO = '.bco-aviso.ok';

/** Lo que se repite en la prueba: buscar un campo de la ventana abierta, guardar y esperar lo que dice la pantalla. */
function manos(t) {
  const p = t.page, dlg = () => p.locator('dialog[open]').last();
  const cuentas = async () => (await t.api('listarCuentas', { incluir_inactivas: true })).cuentas;
  return {
    dlg,
    campo: (etiqueta) => dlg().locator('label.campo', { hasText: etiqueta }).locator('input,textarea').first(),
    /** Espera a que ese texto aparezca (los valores van con espacios que no se parten: aquí se leen como normales). */
    async dice(sel, texto) {
      await p.waitForFunction(([s, r]) => { const n = Array.from(document.querySelectorAll(s)).pop(); return !!n && new RegExp(r).test(n.innerText.replace(/\u00a0/g, ' ').replace(/\u2060/g, '')); }, [sel, texto.source], { timeout: 8000 })
        .catch(async () => { throw new Error('"' + sel + '" no dice ' + texto + ', dice: ' + await p.locator(sel).last().innerText({ timeout: 500 }).catch(() => '(no está)')); });
    },
    /** Botones si hay pocas cuentas; lista si hay muchas. */
    async cuenta(etiqueta, id) {
      const c = dlg().locator('.campo', { hasText: etiqueta }).first(), lista = c.locator('select');
      if (await lista.count()) await lista.selectOption(id); else await c.locator('[data-id="' + id + '"]').click();
    },
    async hecho(texto) { await p.waitForSelector('dialog[open]', { state: 'detached' }); await this.dice(HECHO, texto); await t.quieto(); },
    async guardar(boton, texto) { await dlg().getByRole('button', { name: boton, exact: true }).click(); await this.hecho(texto); },
    fila: (texto) => p.locator('.bco-movs tr.clic', { hasText: texto }).filter({ hasNotText: '4x1000 de' }).first(),
    id: async (nombre) => (await cuentas()).find((c) => c.nombre === nombre).id,
    saldo: async (id) => (await cuentas()).find((c) => c.id === id).saldo
  };
}

/** Se agrega al servidor de la demostración solo en esta prueba: deja el negocio como el primer día, sin saldos iniciales. */
function primerDia() {
  var acciones = accionesBancos_;
  accionesBancos_ = function () {
    var t = acciones();
    t.primerDiaPrueba = { fn: function () { return conLock_(function () { fijarParametro_('fecha_saldos_iniciales', ''); filas_('conciliaciones').forEach(function (r) { actualizar_('conciliaciones', r, { anulada: true }); });
      filas_('cuentas').forEach(function (c) { actualizar_('cuentas', c, { saldo_inicial: '', fecha_saldo: '' }); }); }); }, roles: SOLO_ADMIN };
    return t;
  };
}

/** El primer día: los saldos se pueden poner cuenta por cuenta, y al final solo falta confirmar desde qué día cuentan. */
async function empezar({ abrir, assert, foto }) {
  const t = await abrir({ rol: 'admin', movil: true }), m = manos(t), p = t.page;
  await p.route('**/JOTA_servidor.gs', async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()) + '\n;(' + primerDia + ')();' }); });
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await t.entrar('admin'); await t.api('primerDiaPrueba');
  await t.ir('finanzas/medios');
  await m.dice('main', /Falta decir cuánta plata había en cada cuenta al empezar/);
  const [hoy, antes] = await p.evaluate(() => { const d = new Date(U.hoyISO() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 10); return [U.hoyISO(), d.toISOString().slice(0, 10)]; }), cuentas = (await t.api('listarCuentas')).cuentas;
  const puestas = async () => (await t.api('listarCuentas')).cuentas.map((c) => [c.nombre, c.saldo_inicial, c.fecha_saldo, c.saldo]), otra = cuentas[1]; // la que no es la primera lleva el día más viejo
  for (const c of cuentas) {
    await p.locator('.bco-medio[data-cuenta="' + c.id + '"] [data-accion="editar"]').click();
    const dia = m.dlg().locator('input[type=date]');
    await m.campo('Saldo inicial').fill('1000'); assert.equal(await dia.inputValue(), hoy, 'propone el día');
    await m.campo('Saldo inicial').fill(''); assert.equal(await dia.inputValue(), '', 'y lo quita si se borra el saldo');
    if (c === otra) { await dia.fill(antes); await m.campo('Saldo inicial').fill('5'); await m.campo('Saldo inicial').fill(''); assert.equal(await dia.inputValue(), antes, 'el día que se eligió no se pierde al corregir el saldo'); }
    await m.campo('Saldo inicial').fill('1000');
    await m.guardar('Guardar', new RegExp(c.nombre));
  }
  const previas = await puestas(); assert.deepEqual(previas.map((x) => x[2]), cuentas.map((c) => c === otra ? antes : hoy));
  await m.dice('main', /Todas las cuentas ya tienen su saldo\. Falta confirmar desde qué día cuenta el resumen del negocio\./); await foto(t, 'primer-dia');
  await p.click('[data-accion="saldos"]'); assert.equal(await m.dlg().locator('input[type=date]').first().inputValue(), antes, 'propone el día más viejo'); await m.guardar('Guardar saldos iniciales', /Saldos iniciales guardados desde el/);
  await m.dice('main', /Los saldos y el resumen del negocio cuentan desde el/);
  assert.deepEqual(await puestas(), previas, 'confirmar el día no cambia los saldos ni el día de cada cuenta'); assert.equal((await t.api('listarCuentas')).fecha_saldos_iniciales, antes);
  // al mover la fecha de arriba se dice cuáles saldos eran de otro día; al escribir el nuevo, ya no
  const ayer = await p.evaluate((d) => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10), hoy), nota = (c) => m.dlg().locator('label.campo', { hasText: c.nombre }).first().locator('.campo-nota').innerText();
  await p.click('[data-accion="saldos"]'); assert.equal(await nota(otra), ''); assert.match(await nota(cuentas[0]), /^Es su saldo del .* y sigue contando desde ese día\./);
  await m.dlg().locator('input[type=date]').first().fill(ayer); assert.match(await nota(otra), /^Es su saldo del .*\. Escriba cuánto había al empezar el día de arriba\.$/);
  await m.campo(otra.nombre).fill('1500'); assert.equal(await nota(otra), '');
}

/** Lo que viene de otra pantalla abre ese registro exacto, y el 4x1000 que se anuncia es el de los parámetros. */
async function enlaces({ abrir, assert }) {
  const t = await abrir({ rol: 'admin' }), m = manos(t), p = t.page, hash = () => p.evaluate(() => location.hash);
  const mov = async (cuenta, texto) => { await t.ir('finanzas/bancos?tipo=anio&c=' + cuenta); await m.fila(texto).click(); await m.dlg().locator('[data-accion="ir-origen"]').click(); await t.quieto(); };
  await mov(await m.id('Wallet USDT'), 'pedido P-0002');
  await m.dice('dialog[open]', /Mercancía del pedido P-0002[^]*Pagó 400 USDT a 3\.600/);
  await p.keyboard.press('Escape'); await p.waitForSelector('dialog[open]', { state: 'detached' });
  const banco = await m.id('Bancolombia'), pr = (await t.api('getPrestamos')).prestamos[0];
  await t.api('registrarPagoPrestamo', { prestamo_id: pr.id, fecha: await p.evaluate(() => U.hoyISO()), cuenta_id: banco, interes: 0, capital: 321000 }); await p.evaluate(() => UI.olvidar());
  await mov(banco, 'Abono a capital');
  assert.match(await hash(), /^#finanzas\/plan\?pago=PP-\d+$/); await m.dice('.plan-pagos tr.marcada', /321\.000/);
  await mov(await m.id('Wallet USDT'), 'Gasto: Pauta en redes');
  assert.match(await hash(), /^#finanzas\/bancos/); await m.dice('dialog[open]', /^Corregir gasto/);
  await m.campo('¿En qué se gastó?').fill('Pauta corregida'); await m.dlg().getByRole('button', { name: 'Guardar', exact: true }).click(); await p.waitForSelector('dialog[open]', { state: 'detached' });
  await m.dice('main > .mensajes', /Gasto corregido: Pauta corregida por/); await m.fila('Gasto: Pauta corregida').waitFor();
  // 3 por mil en los parámetros: 200.000 → 600
  await t.api('guardarParametros', { valores: { gmf_4x1000: 3 } }); await p.evaluate(() => UI.olvidar());
  await t.ir('finanzas/bancos?c=' + banco); await p.click('[data-accion="salio"]'); await m.campo('¿Cuánto?').fill('200000');
  await m.dice('dialog[open]', /El banco cobra 4x1000 \(\$ 600\)/);
}

module.exports = async (h) => { await Promise.all([dePuntaAPunta(h), empezar(h), enlaces(h)]); };

async function dePuntaAPunta({ abrir, assert, foto }) {
  // ---------- administrador, celular: del medio de pago nuevo a sus movimientos ----------
  let t = await abrir({ rol: 'admin', movil: true }), m = manos(t), p = t.page;
  const cabe = async (donde) => assert.equal(await t.desborda(), false, donde + ' no se sale a lo ancho');

  await t.ir('finanzas/medios'); await cabe('Medios de pago'); await foto(t, 'medios-celular');
  await p.click('[data-accion="nuevo-medio"]');
  await m.campo('Nombre').fill('BANCO DE PRUEBA'); await m.campo('¿Cuánto tiene?').fill('1000000'); await foto(t, 'medio-nuevo-celular');
  await m.guardar('Guardar', /BANCO DE PRUEBA quedó listo/);
  const banco = await m.id('BANCO DE PRUEBA'), efectivo = await m.id('Efectivo'), sw = '.bco-medio[data-cuenta="' + banco + '"] .bco-switch';
  await m.dice(sw, /Cobra 4x1000: sí/); // un banco nuevo lo cobra, salvo que se diga que no
  await p.click(sw); await m.dice(sw, /Cobra 4x1000: no/); await p.click(sw); await m.dice(sw, /Cobra 4x1000: sí/);

  await t.ir('finanzas/bancos?c=' + banco); await cabe('Bancos y caja');
  const tarjeta = '.bco-cuenta[data-cuenta="' + banco + '"]';
  assert.equal(await p.locator(tarjeta).getAttribute('aria-pressed'), 'true');
  // Entró plata: 1.000.000 + 500.000
  await p.click('[data-accion="entro"]'); await m.campo('¿Cuánto?').fill('500000');
  await m.dlg().getByRole('button', { name: 'Guardar entrada' }).click(); await m.dice('dialog[open] .mensajes', /Escriba de qué es/);
  await m.dlg().getByRole('button', { name: 'Aporte del socio' }).click(); await foto(t, 'entro-celular');
  await m.guardar('Guardar entrada', /Entraron \$ 500\.000 a BANCO DE PRUEBA: Aporte del socio/); await m.dice(tarjeta, /\$ 1\.500\.000/);
  // Si era un gasto, lo que ya escribió llega a Gastos
  await p.evaluate(() => { window.gastoReal = Gastos.nuevo; Gastos.nuevo = (ctx, o) => { window.paraGastos = o; }; });
  await p.click('[data-accion="salio"]'); await m.campo('¿Cuánto?').fill('45000'); await m.campo('¿De qué es?').fill('Papelería'); await m.dlg().locator('[data-accion="es-gasto"]').click();
  assert.deepEqual(await p.evaluate(() => { const o = window.paraGastos; return [o.cuenta_id, o.moneda, o.monto, o.fecha === U.hoyISO(), o.descripcion]; }), [banco, 'COP', 45000, true, 'Papelería']);
  await p.evaluate(() => { Gastos.nuevo = window.gastoReal; });
  // Salió plata: −200.000 − 800 de 4x1000 = 1.299.200
  await p.click('[data-accion="salio"]'); await m.campo('¿Cuánto?').fill('200000'); await m.campo('¿De qué es?').fill('Retiro de prueba');
  await m.dice('dialog[open]', /El banco cobra 4x1000 \(\$ 800\)[^]*\$ 1\.500\.000 → \$ 1\.299\.200/); await foto(t, 'salio-celular');
  await m.guardar('Guardar salida', /Salieron \$ 200\.000/); await m.dice(tarjeta, /\$ 1\.299\.200/); await foto(t, 'cuenta-celular');
  // Se anula y se registra corregido: 1.500.000 − 250.000 − 1.000 = 1.249.000
  await m.fila('Retiro de prueba').click(); await foto(t, 'detalle-celular');
  await m.dlg().locator('[data-accion="anular"]').click(); await m.campo('Motivo').fill('Era otro valor'); await m.guardar('Anular', /Anulado: Retiro de prueba/);
  await p.click('[data-accion="corregir"]');
  assert.deepEqual([await m.campo('¿Cuánto?').inputValue(), await m.campo('¿De qué es?').inputValue()], ['200.000', 'Retiro de prueba']);
  await m.campo('¿Cuánto?').fill('250000'); await m.guardar('Guardar salida', /Salieron \$ 250\.000/);
  assert.equal(await m.saldo(banco), 1249000);
  // Al efectivo: −100.000 − 400 = 1.148.600
  await p.click('[data-accion="pasar"]'); await m.cuenta('Entra a', efectivo); await m.campo('¿Cuánto?').fill('100000'); await m.campo('Nota').fill('Para la caja de prueba'); await foto(t, 'pasar-celular');
  await m.guardar('Pasar la plata', /Pasaron \$ 100\.000 de BANCO DE PRUEBA a Efectivo/);
  assert.equal(await m.saldo(banco), 1148600);
  // Se anula desde el efectivo: al corregirlo vuelven las dos cuentas, la nota y su 4x1000
  await p.click('.bco-cuenta[data-cuenta="' + efectivo + '"]'); await t.quieto(); await m.fila('Vino de BANCO DE PRUEBA').click();
  await m.dlg().locator('[data-accion="anular"]').click(); await m.campo('Motivo').fill('Eran 90.000'); await m.guardar('Anular', /Anulado: Vino de BANCO DE PRUEBA/);
  assert.equal(await m.saldo(banco), 1249000);
  await p.click('[data-accion="corregir"]'); assert.equal(await m.campo('Nota').inputValue(), 'Para la caja de prueba');
  await m.campo('¿Cuánto?').fill('90000'); await m.dice('dialog[open]', /El banco cobra 4x1000 \(\$ 360\)[^]*BANCO DE PRUEBA\s+\$ 1\.249\.000 → \$ 1\.158\.640/);
  await m.guardar('Pasar la plata', /Pasaron \$ 90\.000 de BANCO DE PRUEBA a Efectivo/);
  // Entre dos cajas no se pregunta por el 4x1000, y entonces tampoco se cobra (aunque la caja lo tenga encendido)
  const caja = (await t.api('guardarCuenta', { nombre: 'CAJA DE PRUEBA', tipo: 'efectivo', moneda: 'COP', gmf: true, saldo_inicial: 500000 })).id;
  await t.ir('finanzas/bancos?c=' + caja); await p.click('[data-accion="pasar"]'); await m.cuenta('Entra a', efectivo); await m.campo('¿Cuánto?').fill('100000');
  assert.equal(await m.dlg().getByText('El banco cobra 4x1000').isVisible(), false);
  await m.guardar('Pasar la plata', /Pasaron \$ 100\.000 de CAJA DE PRUEBA a Efectivo/);
  assert.equal(await m.saldo(caja), 400000);
  await t.api('trasladarDinero', { origen_id: efectivo, destino_id: banco, monto: 9960, nota: 'Para seguir la prueba' }); // 1.158.640 + 9.960 = 1.168.600
  await t.api('registrarMovimiento', { cuenta_id: banco, tipo: 'retiro', monto: 20000, nota: 'Para seguir la prueba', gmf: false });
  assert.equal(await m.saldo(banco), 1148600); await t.ir('finanzas/bancos?c=' + banco);
  // USDT: con los USDT y los pesos se calcula la tasa. −370.000 − 1.480 = 777.120
  await p.click('[data-accion="usdt"]'); await m.campo('USDT').fill('100'); await m.campo('Pesos que pagó').fill('370000'); await m.campo('¿A quién le compró?').fill('VENDEDOR DE PRUEBA');
  assert.equal(await m.campo('Tasa').inputValue(), '3.700'); await foto(t, 'usdt-celular');
  await m.guardar('Guardar', /Compra guardada: 100 USDT a \$ 3\.700 \(\$ 370\.000\)/);
  assert.equal(await m.saldo(banco), 777120);
  await p.click('[data-tab="usdt"]'); await t.quieto(); await cabe('Compras de USDT'); await foto(t, 'compras-usdt-celular');
  await m.dice('.bco-panel h2', /^Compras y ventas de BANCO DE PRUEBA$/); await m.dice('.bco-kpis', /Compró\s+100 USDT\s+1 compra/); // las de esa cuenta, no las de todas
  await m.fila('VENDEDOR DE PRUEBA').click(); await m.dlg().locator('[data-accion="anular"]').click(); await m.campo('Motivo').fill('No se hizo');
  await m.guardar('Anular', /Anulado: Compra de 100 USDT/);
  assert.equal(await m.saldo(banco), 1148600, 'vuelven los pesos y su 4x1000');
  // Buscar: el retiro corregido y su 4x1000
  await p.click('[data-tab="movs"]'); await t.quieto();
  await p.locator('.bco-filtros input').first().fill('retiro prueba'); await m.dice('.bco-kpis', /Salió\s+\$ 251\.000/);
  // Conciliar en el celular
  await t.ir('finanzas/conciliar?c=' + banco); await cabe('Conciliar'); await p.fill('[data-campo="saldo-banco"]', '1148600');
  await p.click('[data-accion="todo-igual"]'); await m.dice('.bco-barra .total', /^Cuadra$/); await foto(t, 'conciliar-celular');
  await p.getByRole('button', { name: 'Guardar conciliación' }).click(); await m.hecho(/BANCO DE PRUEBA quedó conciliada[^]*Cuadra/);
  // Lo conciliado pregunta antes de anularse
  await t.ir('finanzas/bancos?c=' + banco); await m.fila('Aporte del socio').click();
  await m.dlg().locator('[data-accion="anular"]').click(); await m.campo('Motivo').fill('Prueba');
  await m.dlg().getByRole('button', { name: 'Anular', exact: true }).click(); await p.click('[data-si]'); await m.hecho(/Anulado: Aporte del socio/);
  assert.equal(await m.saldo(banco), 648600);
  // … y después el historial ya no dice que cuadró: el banco sí tiene esos 500.000
  await t.ir('finanzas/conciliar?c=' + banco + '&tab=historial'); await cabe('Historial'); await foto(t, 'historial-celular');
  await m.dice('.bco-tabla', /BANCO DE PRUEBA[^]*Ya no cuadra: faltan \$ 500\.000 en la app\s+Después se anuló 1 movimiento\./);
  await t.ir('finanzas/conciliar?c=' + banco); await m.dice('.bco-lado', /pero ya no cuadra \(faltan \$ 500\.000 en la app\)/);
  // Un enlace con fechas abre ese periodo; antes del saldo inicial no se inventa un saldo
  const antes = await p.evaluate(() => { const r = UI.rango('mes', U.hoyISO()), d = new Date(Date.parse(r.desde) - 864e5).toISOString().slice(0, 10); return UI.rango('mes', d); });
  await t.ir('finanzas/bancos?c=' + banco + '&desde=' + antes.desde + '&hasta=' + antes.hasta);
  assert.equal((await p.locator('.periodo-txt').innerText()).toLowerCase(), await p.evaluate((r) => UI.rangoTxt(r).toLowerCase(), antes));
  await m.dice('.bco-panel .aviso.info', /Este periodo es anterior al saldo inicial de BANCO DE PRUEBA/); assert.equal(await p.locator('.bco-kpis').count(), 0);
  assert.equal(await p.locator('.periodo .seg [aria-pressed="true"]').innerText(), 'Mes');

  // ---------- administrador, computador: conciliar con diferencia, deshacer, quitar y saldos iniciales ----------
  t = await abrir({ rol: 'admin' }); m = manos(t); p = t.page;
  const c = await t.api('guardarCuenta', { nombre: 'BANCO DE PRUEBA', tipo: 'banco', moneda: 'COP', gmf: true, saldo_inicial: 2000000 });
  await t.api('registrarMovimiento', { cuenta_id: c.id, tipo: 'ingreso', monto: 300000, nota: 'Aporte de prueba' });
  await t.api('registrarMovimiento', { cuenta_id: c.id, tipo: 'retiro', monto: 150000, nota: 'Retiro de prueba', gmf: false });
  await t.ir('finanzas/bancos'); await foto(t, 'bancos'); await t.ir('finanzas/bancos?c=' + c.id); await foto(t, 'cuenta');
  const [excel] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar="movimientos"]')]);
  assert.match(excel.suggestedFilename(), /^JOTA_movimientos_.*\.xlsx$/);
  // El banco dice 2.141.000; en la app hay 2.150.000: falta registrar una comisión de 9.000
  await t.ir('finanzas/conciliar?c=' + c.id);
  const total = '.bco-barra .total', fila = (texto) => p.locator('.bco-lineas .selec-eq', { hasText: texto });
  await m.dice(total, /^Escriba el saldo$/);
  // de dónde sale el número con el que se compara
  await m.dice('.bco-lado', /Se empieza en \$ 2\.000\.000, el saldo inicial, y se suma lo que vaya marcando\.[^]*Con lo marcado debería haber \$ 2\.000\.000\. 2 movimientos sin marcar\./);
  await p.fill('[data-campo="saldo-banco"]', '2141000'); await m.dice(total, /^Faltan \$ 141\.000 en la app$/);
  await fila('Aporte de prueba').click(); await m.dice(total, /^Sobran \$ 159\.000 en la app$/);
  await fila('Retiro de prueba').click(); await m.dice(total, /^Sobran \$ 9\.000 en la app$/); await foto(t, 'conciliar-diferencia');
  await p.click('[data-accion="buscar-dif"]'); await foto(t, 'conciliar-ayuda'); await m.dlg().locator('[data-falta="comision"]').click();
  assert.equal(await m.campo('Valor').inputValue(), '9.000');
  await m.guardar('Registrar y marcar', /Registrado y marcado/);
  await m.dice(total, /^Cuadra$/); await foto(t, 'conciliar-cuadra'); // lo registrado queda marcado, sin perder lo que ya estaba
  await p.getByRole('button', { name: 'Guardar conciliación' }).click(); await m.hecho(/quedó conciliada/);
  // Dos gastos seguidos desde la diferencia: vuelven los dos marcados (Gastos avisa por cada uno)
  await p.evaluate(() => {
    window.gastoReal = Gastos.nuevo;
    Gastos.nuevo = async (ctx, o) => {
      const ids = []; window.paraGastos = o;
      for (const monto of [2000, 3000]) ids.push((await API.llamar('registrarMovimiento', { concepto: 'comision', cuenta_id: o.cuenta_id, monto, fecha: o.fecha, nota: 'Gasto de ' + monto })).ref_id);
      ids.forEach((id) => o.alGuardar({ id })); // el segundo aviso llega antes de que se vuelva a leer la lista
    };
  });
  await p.fill('[data-campo="saldo-banco"]', '2136000'); await m.dice(total, /^Sobran \$ 5\.000 en la app$/);
  await p.click('[data-accion="buscar-dif"]'); await m.dlg().locator('[data-falta="gasto"]').click(); await m.dice(total, /^Cuadra$/);
  assert.deepEqual(await p.evaluate(() => { const o = window.paraGastos; return [o.cuenta_id, o.monto, o.fecha === U.hoyISO()]; }), [c.id, 5000, true]);
  assert.equal(await p.locator('.bco-lineas .selec-eq.marcada').count(), 2);
  await p.evaluate(() => { Gastos.nuevo = window.gastoReal; });
  await p.getByRole('button', { name: 'Guardar conciliación' }).click(); await m.hecho(/quedó conciliada[^]*Cuadra/);
  await t.api('registrarMovimiento', { cuenta_id: c.id, tipo: 'ingreso', monto: 5000, nota: 'Me devolvieron esos gastos' });
  await t.ir('finanzas/conciliar'); await t.ir('finanzas/conciliar?c=' + c.id); await p.click('[data-accion="marcar-todos"]');
  // Una diferencia que no aparece: se guarda con ajuste, después de confirmar
  await p.fill('[data-campo="saldo-banco"]', '2141500'); await m.dice(total, /^Faltan \$ 500 en la app$/);
  await p.click('[data-accion="buscar-dif"]'); await m.dlg().getByRole('button', { name: 'Crear ajuste y guardar' }).click(); await p.click('[data-si]');
  await m.hecho(/con un ajuste de \+\$ 500/);
  // Deshacer la última quita también el ajuste
  await p.click('[data-tab="historial"]'); await t.quieto(); await foto(t, 'historial');
  await p.locator('tr', { hasText: 'BANCO DE PRUEBA' }).getByRole('button', { name: 'Deshacer' }).click(); await p.click('[data-si]');
  await m.hecho(/Se deshizo la conciliación de BANCO DE PRUEBA/);
  assert.equal(await m.saldo(c.id), 2141000);
  // Una cuenta sin saldo inicial: lo que falta no es un movimiento, es ese saldo. Se pone ahí mismo, sin perder lo escrito
  const d = await t.api('guardarCuenta', { nombre: 'OTRA DE PRUEBA', tipo: 'banco', moneda: 'COP', gmf: false });
  await t.ir('finanzas/conciliar?c=' + d.id); await p.fill('[data-campo="saldo-banco"]', '350000'); await m.dice(total, /^Faltan \$ 350\.000 en la app$/);
  await m.dice('.bco-lado .aviso.adv', /OTRA DE PRUEBA no tiene saldo inicial/); await foto(t, 'conciliar-sin-saldo-inicial');
  await p.click('.bco-lado [data-accion="saldo-inicial"]'); await m.campo('Saldo inicial').fill('350000'); await m.guardar('Guardar', /Quedó el saldo inicial de OTRA DE PRUEBA/);
  await m.dice(total, /^Cuadra$/); assert.equal(await p.locator('[data-accion="saldo-inicial"]').count(), 0);
  // Saldos iniciales: una fecha para todas. La cuenta de prueba se agregó después, con su propio día: si no se toca, sigue igual
  const medios = async () => (await t.api('listarCuentas', {})), propio = (await medios()).cuentas.find((x) => x.id === c.id).fecha_saldo;
  await t.ir('finanzas/medios?saldos=1'); await m.dice('dialog[open]', /BANCO DE PRUEBA[^]*Es su saldo del .* y sigue contando desde ese día/);
  await m.dlg().getByRole('button', { name: 'Guardar saldos iniciales' }).click(); await m.hecho(/Saldos iniciales guardados desde el/);
  let l = await medios(); assert.notEqual(l.fecha_saldos_iniciales, propio); assert.equal(l.cuentas.find((x) => x.id === c.id).fecha_saldo, propio);
  // Un sobregiro se escribe con el signo menos, tecla por tecla
  await p.click('[data-accion="saldos"]'); await m.campo('OTRA DE PRUEBA').fill(''); await m.campo('OTRA DE PRUEBA').pressSequentially('-150000');
  assert.equal((await m.campo('OTRA DE PRUEBA').inputValue()).replace('−', '-'), '-150.000');
  // La cuenta de prueba pasa de 2.000.000 a 2.500.000, ahora con la fecha de todas
  await m.campo('BANCO DE PRUEBA').fill('2500000'); await foto(t, 'saldos-iniciales');
  await m.dlg().getByRole('button', { name: 'Guardar saldos iniciales' }).click();
  await p.click('[data-si]'); await m.hecho(/Saldos iniciales guardados desde el/); // pregunta: esa cuenta ya tenía una conciliación
  assert.equal(await m.saldo(c.id), 2641000); assert.equal(await m.saldo(d.id), -150000); await foto(t, 'medios');
  l = await medios(); assert.equal(l.cuentas.find((x) => x.id === c.id).fecha_saldo, l.fecha_saldos_iniciales);
  // Quitar y volver a activar
  const medio = '.bco-medio[data-cuenta="' + c.id + '"]';
  await p.locator(medio).getByRole('button', { name: 'Quitar' }).click(); await p.click('[data-si]');
  await m.hecho(/BANCO DE PRUEBA quedó desactivado/); await p.waitForSelector(medio, { state: 'detached' });
  await p.click('.bco-inactivas > summary'); await foto(t, 'medios-desactivado');
  await p.locator('.bco-inactiva[data-cuenta="' + c.id + '"]').getByRole('button', { name: 'Reactivar' }).click(); await p.waitForSelector(medio);

  // ---------- asistente: nada de esto existe para él ----------
  t = await abrir({ rol: 'asistente', movil: true }); p = t.page;
  for (const r of ['bancos', 'medios', 'conciliar']) {
    await t.ir('finanzas/' + r);
    assert.equal(await p.locator('h1').first().innerText(), 'Inicio', r + ': lo devuelve al inicio');
    assert.equal(await p.locator('.bco, .bco-cuenta, .bco-medio').count(), 0, r);
  }
  await foto(t, 'asistente-celular');
  await p.click('.btn-jota'); await p.waitForSelector('.radial');
  assert.doesNotMatch(await p.locator('.radial-capa').innerText(), /Finanzas/);
  const negadas = await p.evaluate(() => Promise.all(['listarCuentas', 'guardarCuenta', 'eliminarCuenta', 'guardarSaldosIniciales', 'getMovimientos', 'registrarMovimiento', 'trasladarDinero', 'registrarCompraUsdt', 'listarComprasUsdt', 'anularMovimiento', 'getConciliacion', 'conciliar', 'listarConciliaciones', 'anularConciliacion']
    .map((a) => API.llamar(a, {}).then(() => a + ' respondió', (e) => e.code))));
  assert.deepEqual([...new Set(negadas)], ['FORBIDDEN']);
}
