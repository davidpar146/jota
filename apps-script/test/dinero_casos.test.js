'use strict';
/**
 * El dinero, a mano: casos completos con las cuentas hechas en los comentarios, desde el pedido hasta la ganancia del resumen,
 * y los cruces entre módulos donde la plata llegó a descuadrarse. Los recorridos al azar están en invariantes.test.js.
 * Datos ficticios.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const UNO = 'TE-000001', PROV = 'TE-000002', SOCIO = 'TE-000003', DOS = 'TE-000004', PR = 'PR-000001', M = 1000000;
const plano = (x) => JSON.parse(JSON.stringify(x));
const suma = (l, k) => l.reduce((s, x) => s + (Number(x[k]) || 0), 0);

/** base() con los saldos iniciales puestos el 1 de diciembre. */
function con(costos, saldos) {
  const env = base(costos);
  env.b = env.cuenta('Bancolombia'); env.e = env.cuenta('Efectivo'); env.w = env.cuenta('Wallet USDT');
  env.ok('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: env.b, saldo: (saldos || {}).b || 0 }, { cuenta_id: env.e, saldo: (saldos || {}).e || 0 }, { cuenta_id: env.w, saldo: (saldos || {}).w || 0, tasa: 3500 }] });
  /** Pasa a otro día y el dueño pone la tasa: lo que no se ha pagado en USDT se valora con ella. */
  env.dia = (fecha, tasa) => { env.reloj(fecha + 'T15:00:00Z'); env.ok('fijarTasaManual', { valor: tasa }); };
  env.costos = () => env.filas('equipos').map((x) => Number(x.costo_total));
  env.resumen = (desde, hasta) => env.ok('getResumen', { tipo: 'periodo', desde, hasta });
  env.debe = (id) => { const e = env.ok('getEstadoCuenta', { cliente_id: id }); return e.saldo - e.a_favor; };
  env.confirma = (accion, datos, campo) => { const r = env.api(accion, datos, env.admin); assert.deepEqual([r.ok, r.code, r.campo], [false, 'CONFIRMAR', campo], accion + ': ' + r.error); return r.error; };
  return env;
}
/** Pedido de dos equipos de 500 USDT. */
const pedido = (env, mas) => env.ok('guardarPedido', Object.assign({ proveedor_id: PROV, moneda: 'USDT', lineas: [{ producto_id: PR, cantidad: 2, valor_unit: 500 }] }, mas));
const llegan = (env, p) => env.ok('recibirLote', { pedido_linea_id: p.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '360000000000001' }, { imei: '360000000000002' }] }).equipos.map((x) => x.id);
const mercancia = (env) => env.filas('cuentas_por_pagar').find((c) => c.concepto === 'mercancia').id;

// ---------- Casos completos ----------

test('el ejemplo del dueño: 1.000 USDT (800 a 3.500 y 200 a 3.700) y el flete en USDT pagado después, desde el pedido hasta la ganancia del resumen', () => {
  const env = con([], { b: 10 * M });
  // 5 dic, tasa 3.500: pide 2 equipos de 500 USDT y paga 800 USDT × 3.500 = 2.800.000 desde Bancolombia. 4x1000 = 11.200. Debe 200 USDT.
  env.dia('2026-12-05', 3500);
  const p = pedido(env, { pago: { cuenta_id: env.b, monto: 800, tasa: 3500 } });
  assert.equal(env.saldo('Bancolombia'), 7188800, '10.000.000 − 2.800.000 − 11.200');
  assert.deepEqual([env.ok('listarPorPagar', {}).pendiente_usdt, env.ok('listarPorPagar', {}).total_cop], [200, 700000]);

  // 12 dic, tasa 3.600: llegan los dos. Mercancía: 2.800.000 + 200 × 3.600 = 3.520.000 → 1.760.000 cada uno, estimado.
  env.dia('2026-12-12', 3600);
  const [e1, e2] = llegan(env, p);
  assert.deepEqual([env.costos().join(), env.filas('equipos').every((x) => x.costo_estimado === true)], ['1760000,1760000', true]);
  // El flete, 50 USDT, se anota el día en que ocurre: 50 × 3.600 = 180.000 → 90.000 a cada equipo.
  const flete = env.ok('registrarFlete', { pedido_id: p.id, valor: 50, moneda: 'USDT' });
  assert.equal(env.costos().join(), '1850000,1850000');
  assert.equal(env.ok('listarPorPagar', {}).total_cop, 900000, '(200 + 50) × 3.600');

  // 20 ene, tasa 3.700: paga los 200 USDT a 3.700 = 740.000; 4x1000 = 2.960. Mercancía: 3.540.000 → 1.770.000 cada uno.
  // El flete sigue sin pagar: 50 × 3.700 = 185.000 → 92.500 cada uno.
  env.dia('2027-01-20', 3700);
  env.ok('pagarProveedor', { cxp_id: mercancia(env), cuenta_id: env.b, monto: 200, tasa: 3700 });
  assert.equal(env.ok('getPedido', { id: p.id }).costos.mercancia_cop, 3540000);
  assert.deepEqual(env.filas('equipos').map((x) => [x.costo_cop, x.flete_asignado, x.costo_total]), [[1770000, 92500, 1862500], [1770000, 92500, 1862500]]);

  // 25 ene: vende los dos de contado a 2.100.000. Por ahora gana 4.200.000 − 3.725.000 = 475.000.
  env.dia('2027-01-25', 3700);
  const v = env.ok('crearVenta', { cliente_id: UNO, tipo: 'contado', lineas: [e1, e2].map((id) => ({ equipo_id: id, precio_cop: 2100000 })), pagos: [{ medio_id: env.b, monto: 4200000 }], confirmar_minimo: true });
  assert.deepEqual([v.utilidad, v.saldo], [475000, 0]);

  // 10 feb, tasa 3.800: paga el flete: 50 × 3.800 = 190.000; 4x1000 = 760. → 95.000 cada uno. Costo final: 1.865.000 cada uno.
  env.dia('2027-02-10', 3800);
  env.ok('pagarProveedor', { cxp_id: flete.id, cuenta_id: env.b, monto: 50, tasa: 3800 });
  assert.deepEqual([env.costos().join(), env.filas('equipos').some((x) => x.costo_estimado === true)], ['1865000,1865000', false]);

  // Ganancia: 4.200.000 − 3.730.000 = 470.000, toda cobrada. 4x1000: 11.200 + 2.960 + 760 = 14.920. Neta: 455.080.
  const r = env.resumen('2026-12-01', '2027-02-10');
  assert.deepEqual([r.ventas.total_cop, r.utilidad_facturada, r.utilidad_realizada, r.gastos.financiero, r.gastos.total_cop, r.utilidad_neta], [4200000, 470000, 470000, 14920, 14920, 455080]);
  // Y la prueba del contador: sin mercancía ni deudas, lo que hay es lo que había más la ganancia. 10.000.000 + 455.080 = 10.455.080.
  assert.deepEqual([r.hoy.caja_cop, r.hoy.patrimonio_cop, r.hoy.inventario_cop, r.hoy.por_pagar_cop, r.hoy.cartera_cop], [10455080, 10455080, 0, 0, 0]);
  assert.equal(env.saldo('Bancolombia'), 10455080, '7.188.800 − 742.960 + 4.200.000 − 190.760');
  assert.equal(env.ok('listarCuentas', {}).total_cop, 10455080);
  // Por meses: la venta y su ganancia son de enero, con el costo final; cada 4x1000 es del día en que salió la plata.
  assert.deepEqual([env.resumen('2026-12-01', '2026-12-31'), env.resumen('2027-01-01', '2027-01-31'), env.resumen('2027-02-01', '2027-02-10')].map((x) => [x.ventas.total_cop, x.utilidad_realizada, x.gastos.total_cop]),
    [[0, 0, 11200], [4200000, 470000, 2960], [0, 0, 760]]);
});

test('vender antes de pagar todo el pedido: la ganancia de la factura, lo que ya se cobró de ella y el resumen se corrigen solos con cada pago', () => {
  const env = con([], { e: 20 * M });
  const ver = () => { const v = env.filas('ventas')[0], a = env.filas('aplicacion_abonos').filter((x) => x.anulada !== true); return [v.utilidad, suma(a, 'utilidad_realizada')].join(); };
  env.dia('2026-12-05', 3500);
  const p = pedido(env, { pago: { cuenta_id: env.e, monto: 800, tasa: 3500 } });
  // 12 dic, tasa 3.600: 2.800.000 + 200 × 3.600 = 3.520.000 → 1.760.000 cada uno. Vende uno a crédito en 2.100.000: gana 340.000.
  env.dia('2026-12-12', 3600);
  const [e1, e2] = llegan(env, p);
  const v = env.ok('crearVenta', { cliente_id: UNO, tipo: 'credito', lineas: [{ equipo_id: e1, precio_cop: 2100000 }], pagos: [], confirmar_minimo: true });
  // Le abonan la mitad (1.050.000): ya se cobró la mitad de la ganancia, 170.000.
  env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.e, monto: 1050000 });
  assert.equal(ver(), '340000,170000');
  // 20 dic, tasa 3.650: 2.800.000 + 730.000 = 3.530.000 → 1.765.000. Gana 335.000, cobrada 167.500.
  env.dia('2026-12-20', 3650);
  assert.equal(ver(), '335000,167500');
  // 10 ene: paga los 200 a 3.900 = 780.000 → 3.580.000 → 1.790.000. Gana 310.000, cobrada 155.000.
  env.dia('2027-01-10', 3900);
  env.ok('pagarProveedor', { cxp_id: mercancia(env), cuenta_id: env.e, monto: 200, tasa: 3900 });
  assert.equal(ver(), '310000,155000');
  // 15 ene: llega la cuenta del flete, 40 USDT, y la paga a 4.000 = 160.000 → 80.000 cada uno → 1.870.000. Gana 230.000, cobrada 115.000.
  env.dia('2027-01-15', 4000);
  env.ok('registrarFlete', { pedido_id: p.id, valor: 40, moneda: 'USDT', pago: { cuenta_id: env.e, monto: 40, tasa: 4000 } });
  assert.equal(ver(), '230000,115000');
  // 1 feb: pagan el resto. Diciembre queda con la venta y la mitad de la ganancia; febrero con la otra mitad.
  env.dia('2027-02-01', 4000);
  env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.e, monto: 1050000 });
  assert.equal(ver(), '230000,230000');
  const dic = env.resumen('2026-12-01', '2026-12-31'), feb = env.resumen('2027-02-01', '2027-02-01');
  assert.deepEqual([dic.utilidad_facturada, dic.utilidad_realizada, dic.recaudo.total_cop, feb.utilidad_facturada, feb.utilidad_realizada, feb.recaudo.total_cop], [230000, 115000, 1050000, 0, 115000, 1050000]);
  // Queda un equipo de 1.870.000. Caja: 20.000.000 − 2.800.000 − 780.000 − 160.000 + 2.100.000 = 18.360.000. Suman 20.230.000: lo de antes más lo ganado.
  assert.deepEqual([feb.hoy.inventario_cop, feb.hoy.caja_cop, feb.hoy.patrimonio_cop], [1870000, 18360000, 20230000]);
  assert.equal(env.ok('getVenta', { id: v.id }).lineas[0].costo, 1870000);
  assert.equal(env.ok('getEquipo', { id: e2 }).costos.costo_total, 1870000);
});

test('anular un pago que ya estaba conciliado: pide permiso, la plata y el 4x1000 vuelven, la deuda también, y la conciliación siguiente lo muestra', () => {
  const env = con([], { b: 10 * M });
  env.dia('2026-12-05', 3500);
  const p = pedido(env, { pago: { cuenta_id: env.b, monto: 800, tasa: 3500 } }), pago = env.filas('pagos_proveedor')[0];
  // El extracto del 10 dice 7.188.800 = 10.000.000 − 2.800.000 − 11.200. Se marcan los dos movimientos y cuadra.
  env.dia('2026-12-10', 3500);
  const g = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-10' });
  assert.deepEqual([g.pendientes.map((x) => x.monto).sort().join(), g.saldo_sistema, g.saldo_conciliado], ['-11200,-2800000', 7188800, 10 * M]);
  const c = env.ok('conciliar', { cuenta_id: env.b, fecha: '2026-12-10', saldo_banco: 7188800, movimientos: g.pendientes.map((x) => x.id) });
  assert.deepEqual([c.diferencia, c.conciliados, c.sin_marcar], [0, 2, 0]);

  const antes = JSON.stringify([env.filas('movimientos_caja'), env.filas('pagos_proveedor'), env.filas('gastos')]);
  assert.match(env.confirma('anularPagoProveedor', { id: pago.id, motivo: 'se pagó dos veces' }, 'confirmar_conciliado'), /ya está en una conciliación del banco/);
  assert.equal(JSON.stringify([env.filas('movimientos_caja'), env.filas('pagos_proveedor'), env.filas('gastos')]), antes, 'mientras no confirme no cambia nada');
  env.ok('anularPagoProveedor', { id: pago.id, motivo: 'se pagó dos veces', confirmar_conciliado: true });

  assert.equal(env.saldo('Bancolombia'), 10 * M, 'vuelven 2.800.000 y 11.200');
  assert.equal(env.resumen('2026-12-01', '2026-12-10').gastos.total_cop, 0, 'el 4x1000 ya no es gasto');
  assert.deepEqual([env.ok('getPedido', { id: p.id }).pagado, env.ok('listarPorPagar', {}).pendiente_usdt], [0, 1000]);
  // El banco sigue diciendo 7.188.800: la conciliación siguiente no puede callarlo. 7.188.800 − 10.000.000 = −2.811.200.
  const despues = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-10' });
  assert.deepEqual([despues.saldo_sistema, despues.saldo_conciliado, despues.pendientes.length], [10 * M, 10 * M, 0]);
  assert.match(env.confirma('conciliar', { cuenta_id: env.b, fecha: '2026-12-10', saldo_banco: 7188800, movimientos: [] }, 'confirmar_diferencia'), /2\.811\.200 menos/);
  // Deshacer la conciliación vieja no revive el pago anulado.
  env.ok('anularConciliacion', { id: c.id });
  assert.deepEqual([env.saldo('Bancolombia'), env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-10' }).pendientes.length], [10 * M, 0]);
});

test('un cliente con tres facturas, una anulada, y un abono que sobra', () => {
  const env = con([900000, 1800000, 2700000, 700000]);
  const vende = (eq, precio, fecha) => env.ok('crearVenta', { cliente_id: UNO, tipo: 'credito', fecha, lineas: [{ equipo_id: eq, precio_cop: precio }], pagos: [], confirmar_minimo: true });
  const a = vende('EQ-000001', M, '2026-12-05'), b = vende('EQ-000002', 2 * M, '2026-12-08'), c = vende('EQ-000003', 3 * M, '2026-12-11');
  const saldos = () => env.filas('ventas').map((v) => v.saldo).join(), favor = () => env.ok('getEstadoCuenta', { cliente_id: UNO }).a_favor;
  // Debe 6.000.000. Abona 2.500.000: paga A (1.000.000) y 1.500.000 de B. Debe 500.000 de B y C completa.
  const uno = env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.e, monto: 2500000, fecha: '2026-12-12' });
  assert.equal(saldos(), '0,500000,3000000');
  // Se anula B: sus 1.500.000 quedan libres y pagan C. Debe 1.500.000.
  env.ok('anularVenta', { id: b.id, motivo: 'devolvió el equipo' });
  assert.deepEqual([saldos(), favor()], ['0,0,1500000', 0]);
  // Abona 2.000.000: paga C y sobran 500.000 a favor.
  env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.b, monto: 2 * M, fecha: '2026-12-15' });
  assert.deepEqual([saldos(), favor()], ['0,0,0', 500000]);
  assert.deepEqual([env.ok('getCartera', {}).length, env.resumen('2026-12-01', '2026-12-20').hoy.a_favor_cop], [0, 500000]);
  // Compra otro de 800.000 a crédito: usa los 500.000 y debe 300.000.
  vende('EQ-000004', 800000, '2026-12-18');
  assert.deepEqual([saldos(), favor()], ['0,0,0,300000', 0]);
  // Compró 1.000.000 + 3.000.000 + 800.000 = 4.800.000 y abonó 4.500.000: debe 300.000. Todas las pantallas dicen lo mismo.
  const e = env.ok('getEstadoCuenta', { cliente_id: UNO }), doc = env.ok('datosEstadoCuenta', { cliente_id: UNO }), r = env.resumen('2026-12-01', '2026-12-20');
  assert.deepEqual([e.saldo, e.movimientos.slice(-1)[0].saldo, doc.saldo, doc.movimientos.slice(-1)[0].saldo, env.ok('getCartera', {})[0].saldo, r.hoy.cartera_cop, env.ok('getTercero', { id: UNO }).saldo], Array(7).fill(300000));
  assert.deepEqual([r.ventas.total_cop, r.recaudo.total_cop], [4800000, 4500000]);
  // Ganancia: A 100.000 y C 300.000, pagadas; D 100.000 × 500/800 = 62.500. Facturada 500.000, cobrada 462.500.
  assert.deepEqual([r.utilidad_facturada, r.utilidad_realizada], [500000, 462500]);
  const rem = env.ok('datosRemision', { venta_id: c.id });
  assert.deepEqual([rem.total_cop, rem.abonado, rem.saldo, suma(rem.pagos, 'monto_cop')], [3 * M, 3 * M, 0, 3 * M]);
  // Se anula el primer abono (2.500.000: 1.000.000 de A y 1.500.000 de C): vuelven a deberse. 4.800.000 − 2.000.000 = 2.800.000.
  env.ok('anularAbono', { id: uno.id, motivo: 'el cheque no pasó' });
  assert.deepEqual([saldos(), favor(), env.saldo('Efectivo')], ['1000000,0,1500000,300000', 0, 0]);
  assert.equal(env.ok('getVenta', { id: a.id }).utilidad, 100000);
  assert.equal(env.resumen('2026-12-01', '2026-12-20').utilidad_realizada, 212500, 'A nada; C 300.000 × 1.500/3.000 = 150.000; D 62.500');
});

// ---------- Facturas de antes de esta app: valor original y lo que deben hoy, sin los pagos que lo explican ----------

/** Factura del cuaderno: valía 10.000.000 y hoy deben 4.000.000. */
function cuaderno(mas) {
  const env = con([M, 2 * M]);
  env.sembrar('ventas', [Object.assign({ id: 'VE-000001', numero: '501', fecha: '', cliente_id: UNO, tipo: 'credito', total_cop: 10 * M, saldo: 4 * M, estado: 'abierta', usuario: 'migracion' }, mas)]);
  env.fijarParametro('contador_VE', 1);
  env.vieja = () => { const v = env.fila('ventas', 'VE-000001'); return [v.total_cop, v.saldo, v.estado].join(); };
  return env;
}

test('factura del cuaderno: ninguna operación le cambia la deuda al cliente por el camino', () => {
  // Antes, al tocarla, el saldo volvía a ser total − lo aplicado y el cliente pasaba de deber 4.000.000 a deber 10.000.000.
  const casos = {
    'ponerle la fecha': (env) => env.ok('editarVenta', { id: 'VE-000001', fecha: '2026-11-02' }),
    'escribirle una nota': (env) => env.ok('editarVenta', { id: 'VE-000001', observacion: 'llamar el lunes' }),
    'pasarla a otro cliente y devolverla': (env) => { env.ok('editarVenta', { id: 'VE-000001', cliente_id: DOS }); assert.equal(env.debe(DOS), 4 * M); env.ok('editarVenta', { id: 'VE-000001', cliente_id: UNO }); },
    'una venta con pago que después se anula': (env) => { const v = env.venta(UNO, [['EQ-000001', 1200000]], { pagos: [{ medio_id: env.e, monto: 1200000 }] }).venta; env.ok('anularVenta', { id: v.id, motivo: 'prueba', anular_pagos: true }); },
    'una venta pagada de contado': (env) => env.venta(UNO, [['EQ-000001', 1200000]], { tipo: 'contado', pagos: [{ medio_id: env.e, monto: 1200000 }] }),
    'un abono que después se anula': (env) => { const a = env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.e, monto: 500000 }); assert.equal(env.debe(UNO), 3500000); env.ok('anularAbono', { id: a.id, motivo: 'prueba' }); }
  };
  Object.keys(casos).forEach((k) => { const env = cuaderno(); casos[k](env); assert.deepEqual([env.debe(UNO), env.vieja().split(',')[1]], [4 * M, '4000000'], k); });
});

test('factura del cuaderno: lo que se suelta en otra factura la paga desde lo que de verdad debe', () => {
  // Devuelve un equipo de 1.200.000 que ya había pagado: debe 4.000.000 − 1.200.000 = 2.800.000 (antes quedaba en 8.800.000).
  let env = cuaderno();
  const v = env.venta(UNO, [['EQ-000001', 1200000]], { tipo: 'contado', pagos: [{ medio_id: env.e, monto: 1200000 }] }).venta;
  env.ok('devolverEquipoVenta', { venta_id: v.id, linea_id: env.filas('venta_lineas')[0].id, motivo: 'no le gustó' });
  assert.deepEqual([env.debe(UNO), env.vieja()], [2800000, '10000000,2800000,abierta']);
  // Se une con otra ficha que tenía 300.000 a favor: debe 3.700.000.
  env = cuaderno();
  env.ok('registrarAbono', { cliente_id: DOS, medio_id: env.e, monto: 300000 });
  env.ok('unirTerceros', { id: UNO, repetidos: [DOS], confirmar_unir: true });
  assert.equal(env.debe(UNO), 3700000);
  // Una que ya estaba pagada sigue pagada aunque se le corrija algo.
  env = cuaderno({ saldo: 0, estado: 'pagada' });
  env.ok('editarVenta', { id: 'VE-000001', fecha: '2026-11-02' });
  assert.deepEqual([env.debe(UNO), env.vieja()], [0, '10000000,0,pagada']);
});

test('factura del cuaderno: al anularla, lo que ya había pagado queda a su favor; al corregir su valor, también cuenta', () => {
  let env = cuaderno();
  env.ok('anularVenta', { id: 'VE-000001', motivo: 'devolvió todo' });
  assert.deepEqual([env.debe(UNO), env.saldo('Efectivo')], [-6 * M, 0], 'había pagado 6.000.000; no entra a la caja de ahora');
  // Valía 9.000.000 y no 10.000.000: pagó 6.000.000, debe 3.000.000.
  env = cuaderno();
  env.ok('editarVenta', { id: 'VE-000001', total_cop: 9 * M });
  assert.deepEqual([env.debe(UNO), env.vieja()], [3 * M, '9000000,3000000,abierta']);
  // Si debía más de lo que decía su valor, el que se corrige es el valor.
  env = cuaderno({ total_cop: M, saldo: 1200000 });
  env.ok('editarVenta', { id: 'VE-000001', observacion: 'con intereses' });
  assert.deepEqual([env.debe(UNO), env.vieja()], [1200000, '1200000,1200000,abierta']);
});

test('factura del cuaderno: la carga del Excel deja el saldo de hoy que se escribió, para arriba o para abajo', () => {
  const cargar = (env, f) => env.ok('cargarDatos', { aplicar: true, hojas: { facturas: [Object.assign({ fila: 5, id: 'VE-000001', que: '501' }, f)] } }).hojas[0];
  [[{}, { fecha: '2026-11-02' }, 4 * M], [{}, { fecha: '2026-11-02', saldo: 3 * M }, 3 * M], [{}, { saldo: 3 * M }, 3 * M], [{}, { saldo: 5 * M }, 5 * M], [{}, { saldo: 0 }, 0],
    [{ total_cop: M, saldo: 1200000 }, { saldo: 1500000 }, 1500000], [{ total_cop: M, saldo: 1200000 }, { saldo: 900000 }, 900000]].forEach(([era, escribe, debe]) => {
    const env = cuaderno(era), inf = cargar(env, escribe), que = JSON.stringify([era, escribe]);
    assert.deepEqual([inf.problemas.length, inf.cambios.length, env.debe(UNO)], [0, 1, debe], que);
    assert.deepEqual([cargar(env, escribe).cambios.length, env.debe(UNO), env.resumen('2026-12-01', '2026-12-20').hoy.caja_cop], [0, debe, 0], que + ': subirlo otra vez no cambia nada ni mueve la caja');
  });
});

test('el mismo Excel, subido otra vez después de usar la app, no le devuelve la deuda a quien ya pagó', () => {
  const carga = (env, debe, saldo) => { const r = env.ok('cargarDatos', { aplicar: true, hojas: { facturas: [{ fila: 5, id: 'VE-000001', que: '501', debe, saldo }] } }).hojas[0]; return [r.cambios.length, r.problemas.length, r.iguales, env.debe(UNO)].join(); };
  const abona = (env, monto) => env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.e, monto });
  // La plantilla decía 4.000.000 y él escribió 3.000.000. Después el cliente paga 1.000.000 en la app: debe 2.000.000, no 3.000.000.
  let env = cuaderno();
  assert.equal(carga(env, 4 * M, 3 * M), [1, 0, 0, 3 * M].join());
  abona(env, M);
  assert.equal(carga(env, 4 * M, 3 * M), [0, 0, 1, 2 * M].join(), 'ya estaba cargado');
  assert.equal(carga(env, 4 * M, 2500000), [0, 1, 0, 2 * M].join(), 'con otro saldo y un archivo de antes del abono no se adivina: se avisa');
  assert.equal(carga(env, 2 * M, 1500000), [1, 0, 0, 1500000].join(), 'con una plantilla de hoy sí manda lo que escribió');
  // Si el abono fue antes de la primera carga tampoco se adivina si ya lo tuvo en cuenta.
  env = cuaderno();
  abona(env, 500000);
  assert.equal(carga(env, 4 * M, 3 * M), [0, 1, 0, 3500000].join());
  // No debía nada y tenía 500.000 a favor; el archivo dice que debe 300.000: los paga lo que tenía a favor y le quedan 200.000. Repetirlo no los vuelve a cobrar.
  env = cuaderno({ saldo: 0, estado: 'pagada' });
  abona(env, 500000);
  assert.deepEqual([carga(env, 0, 300000), carga(env, 0, 300000)], [[1, 0, 0, -200000].join(), [0, 0, 1, -200000].join()]);
  // Se equivocó, lo corrige en el mismo archivo y se arrepiente: vale lo último que escribió.
  env = cuaderno();
  assert.deepEqual([3, 4, 3].map((x) => carga(env, 4 * M, x * M)), [3, 4, 3].map((x) => [1, 0, 0, x * M].join()));
});

test('el dueño llena el Excel por partes y lo sube varias veces: no revive lo que anuló en la app ni deshace lo que corrigió', () => {
  const env = con([M, M], { b: 5 * M }), margen = () => env.filas('parametros').find((p) => p.clave === 'margen_general_valor').valor;
  env.ok('guardarPedido', { proveedor_id: PROV, moneda: 'USDT', numero: 'DIC-1', lineas: [{ producto_id: PR, cantidad: 2, valor_unit: 500 }] });
  const cuentas = [{ nombre: 'Bancolombia', tipo: 'Banco', moneda: 'Pesos', gmf: 'Sí', saldo: 10 * M, fecha: '2026-12-01' }], negocio = [{ clave: 'margen', valor: '6%' }, { clave: 'telefono', valor: '3000000000' }];
  const pago = { pedido: 'DIC-1', que: 'Mercancía', pagado: 'Sí', fecha: '2026-12-18', usdt: 400, tasa: 3500, desde: 'Bancolombia' }, venta = { fecha: '2026-12-10', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 1200000, forma: 'Crédito' };
  const equipos = [{ id: 'EQ-000002', donde: 'En servicio técnico' }], conFila = (l) => l.map((f, i) => Object.assign({ fila: i + 5 }, f));
  const sube = (hojas) => Object.fromEntries(env.ok('cargarDatos', { aplicar: true, hojas: Object.fromEntries(Object.keys(hojas).map((k) => [k, conFila(hojas[k])])) }).hojas.map((h) => { assert.deepEqual(h.problemas, []); return [h.id, [h.cambios.length, h.iguales]]; }));
  assert.deepEqual(plano(sube({ cuentas, negocio, pagos: [pago], equipos, ventas: [venta] })), { cuentas: [1, 0], negocio: [2, 0], pagos: [1, 0], equipos: [1, 0], ventas: [1, 0] });
  assert.deepEqual([env.saldo('Bancolombia'), env.debe(UNO)], [8594400, 1200000], '10.000.000 − 400 × 3.500 − 5.600 de 4x1000');
  // En la app: el pago y la venta no eran, el saldo era de 12.000.000, el equipo ya volvió y el margen general sube a 8 %.
  env.ok('anularPagoProveedor', { id: env.filas('pagos_proveedor')[0].id, motivo: 'no era' });
  env.ok('anularVenta', { id: env.filas('ventas')[0].id, motivo: 'no era' });
  env.ok('guardarCuenta', { id: env.b, saldo_inicial: 12 * M, fecha_saldo: '2026-12-01' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'disponible' });
  env.ok('guardarMargenes', { general: { tipo: 'pct', valor: 8 } });
  // Sube otra vez el mismo archivo, ahora con el teléfono corregido, otro pago igual al primero y la dirección de un cliente: solo entra lo nuevo.
  negocio[1].valor = '3000000001';
  const otra = { cuentas, negocio, clientes: [{ nombre: 'CLIENTE DOS', direccion: 'CALLE 1' }], pagos: [pago, pago], equipos, ventas: [venta] };
  assert.deepEqual(plano(sube(otra)), { cuentas: [0, 1], negocio: [1, 1], clientes: [1, 0], pagos: [1, 1], equipos: [0, 1], ventas: [0, 1] });
  assert.deepEqual([env.saldo('Bancolombia'), env.debe(UNO), margen(), env.filas('equipos')[1].estado], [10594400, 0, 8, 'disponible'], '12.000.000 − 1.405.600: un solo pago');
  assert.deepEqual(plano(sube(otra)), { cuentas: [0, 1], negocio: [0, 2], clientes: [0, 1], pagos: [0, 2], equipos: [0, 1], ventas: [0, 1] });
  // La venta sí era, pero por otro precio: se corrige en el archivo y entra.
  assert.deepEqual(plano(sube({ ventas: [Object.assign({}, venta, { precio: 1300000 })] })), { ventas: [1, 0] });
  assert.equal(env.debe(UNO), 1300000);
});

test('el Excel de compras: el flete que faltaba y ya se pagó sale de la cuenta, y un pago en USDT no entra a un pedido en pesos', () => {
  const env = con([], { b: 10 * M, w: 1000 });
  pedido(env, { numero: 'DIC-1' });
  const carga = (f) => { const r = env.ok('cargarDatos', { aplicar: true, hojas: { pagos: [Object.assign({ fila: 5, pedido: 'DIC-1', que: 'Flete', usdt: 50, fecha: '2026-12-18' }, f)] } }).hojas[0]; return [r.cambios.length, r.problemas.length, r.iguales, env.saldo('Wallet USDT'), env.ok('listarPorPagar', {}).pendiente_usdt].join(); };
  assert.equal(carga({ pagado: 'Falta por pagar' }), '1,0,0,1000,1050');
  assert.equal(carga({ pagado: 'Falta por pagar' }), '0,0,1,1000,1050');
  assert.equal(carga({ pagado: 'Sí', tasa: 3700, desde: 'Wallet USDT' }), '1,0,0,950,1000', 'antes decía que ya estaba igual y el flete seguía por pagar');
  assert.equal(carga({ pagado: 'Sí', tasa: 3700, desde: 'Wallet USDT' }), '0,0,1,950,1000');
  // Antes, 1.000 USDT pagados a un pedido en pesos entraban como $1.000.
  env.ok('guardarPedido', { proveedor_id: PROV, moneda: 'COP', numero: 'PESOS-1', lineas: [{ producto_id: PR, cantidad: 1, valor_unit: 3700000 }] });
  assert.equal(carga({ pedido: 'PESOS-1', que: 'Mercancía', pagado: 'Sí', usdt: 1000, tasa: 3700, desde: 'Bancolombia' }), '0,1,0,950,1000');
  assert.equal(env.saldo('Bancolombia'), 10 * M);
});

test('el Excel con un valor corregido de algo que ya se había cargado: se avisa, no se responde que ya estaba igual', () => {
  const env = con([M]), venta = { fila: 5, fecha: '2026-12-10', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 1200000, forma: 'Crédito' };
  const ped = { fila: 5, pedido: 'DIC-1', proveedor: 'PROVEEDOR UNO', fecha: '2026-12-05', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 500 };
  const nuevo = { fila: 5, imei: '360000000000009', que: 'IPHONE 17 256GB NEGRO', bodega: env.filas('bodegas')[0].nombre, costo_cop: 1500000 };
  const carga = (hoja, f) => { const r = env.ok('cargarDatos', { aplicar: true, hojas: { [hoja]: [f] } }).hojas[0]; return [r.cambios.length, r.problemas.length, r.iguales].join(); };
  // Una venta y un pedido se corrigen en la app; el costo de un equipo sin pedido sí se cambia (la vista previa muestra el anterior y el nuevo).
  [['ventas', venta, { precio: 1300000 }, '0,1,0'], ['pedidos', ped, { cantidad: 3 }, '0,1,0'], ['nuevos', nuevo, { costo_cop: 1800000 }, '1,0,0']].forEach(([hoja, f, otro, esperado]) => assert.deepEqual([carga(hoja, f), carga(hoja, f), carga(hoja, Object.assign({}, f, otro))], ['1,0,0', '0,0,1', esperado], hoja));
  assert.deepEqual([env.debe(UNO), env.ok('listarPorPagar', {}).pendiente_usdt], [1200000, 1000]);
});

test('corregir varias celdas de un pago o un flete que ya se había cargado: parece otro y quedaría dos veces; la vista previa lo avisa', () => {
  const env = con([], { b: 10 * M });
  pedido(env, { numero: 'DIC-1' });
  const giro = { pedido: 'DIC-1', que: 'Mercancía', pagado: 'Sí', fecha: '2026-12-18', usdt: 400, tasa: 3500, desde: 'Bancolombia' }, flete = Object.assign({}, giro, { que: 'Flete', usdt: 50 });
  const carga = (aplicar, ...filas) => { const r = env.ok('cargarDatos', { aplicar, hojas: { pagos: filas.map((f, i) => Object.assign({ fila: i + 5 }, f)) } }).hojas[0]; assert.deepEqual(plano(r.problemas), []); return r.cambios.map((c) => c.detalle.replace(/\$\s/g, '$')); };
  const debe = () => env.ok('listarPorPagar', {}).pendiente_usdt, otro = (x) => ' · revise: el pedido ya tenía otro de ' + x + ' del 18-dic-2026, que este archivo no trae. Si es el mismo corregido, primero anule el anterior en Compras';
  // Un giro más, con los anteriores a la vista, no tiene nada que avisar.
  assert.deepEqual(carga(true, giro, flete), ['pago de 400 USDT a $3.500', 'flete de 50 USDT, pagado a $3.500']);
  const bien = Object.assign({}, giro, { fecha: '2026-12-17', tasa: 3550 });
  assert.deepEqual([carga(false, giro, flete, giro), carga(false, giro, flete, bien)], [['pago de 400 USDT a $3.500'], ['pago de 400 USDT a $3.550']]);
  // Al giro le corrigen la fecha y la tasa de ese día, y al flete el valor y la tasa: lo que decían antes ya no está en el archivo.
  assert.deepEqual(carga(false, bien, Object.assign({}, flete, { usdt: 60, tasa: 3550 })), ['pago de 400 USDT a $3.550' + otro('400 USDT'), 'flete de 60 USDT, pagado a $3.550' + otro('50 USDT')]);
  assert.equal(debe(), 600, 'la vista previa no guarda');
  // Se hace lo que dice: queda un solo pago, el corregido.
  env.ok('anularPagoProveedor', { id: env.filas('pagos_proveedor').find((p) => p.monto === 400).id, motivo: 'la tasa era otra' });
  assert.deepEqual(carga(true, bien, flete), ['pago de 400 USDT a $3.550']);
  assert.deepEqual([debe(), env.saldo('Bancolombia')], [600, 10 * M - 1420000 - 5680 - 175000 - 700]);
});

test('estado de cuenta de una factura del cuaderno: en pantalla y en el documento, el último saldo es lo que debe', () => {
  // 10.000.000 − 6.000.000 de antes = 4.000.000. Antes la pantalla terminaba en 10.000.000 y el documento en 4.000.000.
  const env = cuaderno({ fecha: '2026-11-02' });
  env.venta(UNO, [['EQ-000001', 1200000]], { fecha: '2026-12-10' });
  const ver = (accion, mas) => plano(env.ok(accion, Object.assign({ cliente_id: UNO }, mas)));
  ['getEstadoCuenta', 'datosEstadoCuenta'].forEach((accion) => {
    const e = ver(accion), p = ver(accion, { desde: '2026-12-01' });
    assert.deepEqual(e.movimientos.map((x) => [x.tipo, x.numero, x.cargo, x.abono, x.saldo]), [['factura', '501', 10 * M, 0, 10 * M], ['abono', '501', 0, 6 * M, 4 * M], ['factura', '0001', 1200000, 0, 5200000]], accion);
    assert.deepEqual([e.saldo, e.movimientos[1].detalle, p.saldo_anterior, p.movimientos.length, p.movimientos[0].saldo], [5200000, 'Pagos anteriores', 4 * M, 1, 5200000], accion);
  });
  // Cuando la factura se toca, ese pago pasa a ser un abono de verdad y las cifras no cambian.
  env.ok('editarVenta', { id: 'VE-000001', observacion: 'revisada' });
  ['getEstadoCuenta', 'datosEstadoCuenta'].forEach((accion) => assert.deepEqual([ver(accion).movimientos.length, ver(accion).movimientos.slice(-1)[0].saldo], [3, 5200000], accion));
});

// ---------- Cruces entre módulos ----------

test('la deuda de un arreglo se corrige en el arreglo: desde Por pagar no se le cambia el valor ni se anula', () => {
  // Antes quedaban distintos: el arreglo (y el costo del equipo) en 200.000 y la deuda en 500.000, o sin deuda.
  const env = con([M]);
  env.ok('guardarReparacion', { equipo_id: 'EQ-000001', descripcion: 'pantalla', valor_cop: 200000, por_pagar: true, proveedor_id: PROV });
  const c = env.filas('cuentas_por_pagar')[0], ver = () => [env.filas('cuentas_por_pagar')[0].valor, env.filas('reparaciones')[0].valor_cop, env.costos()[0], env.ok('listarPorPagar', {}).total_cop].join();
  [['guardarPorPagar', { id: c.id, valor: 500000 }], ['guardarPorPagar', { id: c.id, moneda: 'USDT', valor: 50 }], ['guardarPorPagar', { id: c.id, concepto: 'flete' }], ['anularPorPagar', { id: c.id, motivo: 'prueba' }]].forEach(([accion, d]) => {
    const r = env.api(accion, d, env.admin);
    assert.deepEqual([r.code, /corrija el arreglo en la ficha del equipo/.test(r.error)], ['VALIDATION', true], accion + ': ' + r.error);
  });
  assert.equal(ver(), '200000,200000,1200000,200000');
  assert.equal(env.ok('guardarPorPagar', { id: c.id, vence: '2027-01-15', nota: 'paga el 15' }).vence, '2027-01-15', 'el vencimiento y la nota sí');
  env.ok('guardarReparacion', { id: env.filas('reparaciones')[0].id, valor_cop: 500000 });
  assert.equal(ver(), '500000,500000,1500000,500000', 'en el arreglo cambian las tres cosas');
  env.ok('pagarProveedor', { cxp_id: c.id, cuenta_id: env.e, monto: 500000 });
  assert.deepEqual([env.saldo('Efectivo'), env.ok('listarPorPagar', {}).total_cop], [-500000, 0], 'y se paga desde Por pagar');
});

test('un costo puesto a mano a un equipo que debe flete en USDT sigue siendo estimado y cambia con la tasa', () => {
  // Flete directo: 20 USDT para 2 equipos, sin pagar. A 3.700 = 74.000 → 37.000 cada uno; a 4.000 = 80.000 → 40.000.
  const env = con([M, 2 * M]);
  env.dia('2026-12-20', 3700);
  env.ok('registrarFlete', { equipos_ids: ['EQ-000001', 'EQ-000002'], valor: 20, moneda: 'USDT' });
  env.ok('guardarCosto', { ids: ['EQ-000001'], costo_cop: 1500000, confirmar_costo: true });
  assert.deepEqual([env.costos().join(), env.fila('equipos', 'EQ-000001').costo_estimado], ['1537000,2037000', true]);
  env.dia('2026-12-21', 4000);
  assert.equal(env.costos().join(), '1540000,2040000', 'antes el primero se quedaba en 1.537.000 y las partes no sumaban la deuda');
});

test('la tasa que pone el dueño vale igual para la deuda y para los equipos; de madrugada vuelve la automática', () => {
  // 2 equipos de 500 USDT sin pagar. Automática 3.570; el dueño pone 3.700 y vende uno a crédito en 2.500.000.
  const env = con([], { b: 10 * M }), hoy = () => { const h = env.ok('getResumen', { tipo: 'mes' }).hoy; return [h.inventario_cop, h.por_pagar_cop, h.patrimonio_cop]; };
  env.fijarParametro('tasa_auto', 3570); env.fijarParametro('tasa_auto_fecha', '2026-12-05 09:50:00');
  env.dia('2026-12-05', 3700);
  const [e1] = llegan(env, pedido(env));
  assert.deepEqual(hoy(), [3700000, 3700000, 10 * M]);
  const v = env.venta(UNO, [[e1, 2500000]]).venta, ganancia = () => Number(env.filas('ventas').find((x) => x.id === v.id).utilidad);
  assert.deepEqual([ganancia(), hoy()], [650000, [1850000, 3700000, 10650000]], 'patrimonio: 10.000.000 + 2.500.000 que le deben + 1.850.000 − 3.700.000');
  // 3 a. m. del 6: la de 3.700 venció a medianoche. 500 × 3.570 = 1.785.000 cada uno.
  env.reloj('2026-12-06T08:00:00Z'); env.ctx.respaldoDiario();
  assert.deepEqual([ganancia(), hoy()], [715000, [1785000, 3570000, 10715000]]);
  // En la mañana pone 3.800: debe 3.800.000 y cada equipo vale 1.900.000, no los 1.785.000 de la madrugada.
  env.dia('2026-12-06', 3800);
  assert.deepEqual([ganancia(), hoy()], [600000, [1900000, 3800000, 10600000]]);
  env.ok('quitarTasaManual', {});
  assert.deepEqual([ganancia(), hoy()], [715000, [1785000, 3570000, 10715000]]);
});

test('un movimiento está conciliado aunque solo se haya marcado su 4x1000', () => {
  const env = con([], { b: 10 * M });
  env.dia('2026-12-05', 3500);
  pedido(env, { pago: { cuenta_id: env.b, monto: 800, tasa: 3500 } });
  const g = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-05' });
  env.ok('conciliar', { cuenta_id: env.b, fecha: '2026-12-05', saldo_banco: 10 * M - 11200, movimientos: g.pendientes.filter((x) => x.monto === -11200).map((x) => x.id) });
  env.confirma('anularPagoProveedor', { id: env.filas('pagos_proveedor')[0].id, motivo: 'prueba' }, 'confirmar_conciliado');
});

test('en la caja, los pesos de un pago en USDT son los mismos del abono, del recaudo y del arreglo', () => {
  // 297,3 USDT × 3.700 = 1.100.010, que se cuadra a la factura de 1.100.000: Bancos decía 1.100.010 y el recaudo 1.100.000.
  const env = con([M, M], { w: 1000 });
  env.venta(UNO, [['EQ-000001', 1100000]]);
  env.ok('registrarAbono', { cliente_id: UNO, medio_id: env.w, monto: 297.3, tasa: 3700 });
  assert.deepEqual([env.ok('getMovimientos', { tipo: 'abono' }).entradas, env.resumen('2026-12-01', '2026-12-20').recaudo.total_cop, env.debe(UNO), env.saldo('Wallet USDT')], [1100000, 1100000, 0, 1297.3]);
  // Arreglo de 100.000 pagado con la wallet a 3.700: salen 27,03 USDT (100.011) y son los 100.000 que suma el equipo.
  env.ok('guardarReparacion', { equipo_id: 'EQ-000002', descripcion: 'batería', valor_cop: 100000, cuenta_id: env.w, tasa: 3700 });
  assert.deepEqual([env.ok('getMovimientos', { tipo: 'reparacion' }).salidas, env.costos()[1], env.saldo('Wallet USDT')], [100000, 1100000, 1270.27]);
});

test('vender una consignación con el pago en USDT escrito de primero: se cuadra igual que una venta', () => {
  // 135,13 USDT × 3.700 = 499.981 + 600.000 en efectivo: faltan $19 del redondeo. Antes decía que faltaba plata, o que sobraba si eran 135,14.
  [135.13, 135.14].forEach((usdt) => {
    const env = con([M]);
    env.ok('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }] });
    const v = env.ok('venderConsignacion', { ids: [env.filas('consignaciones')[0].id], tipo: 'contado', pagos: [{ medio_id: env.w, monto: usdt, tasa: 3700 }, { medio_id: env.e, monto: 600000 }] });
    assert.deepEqual([v.saldo, v.abonado, env.debe(UNO), env.saldo('Efectivo'), env.saldo('Wallet USDT')], [0, 1100000, 0, 600000, usdt]);
  });
});

test('un equipo de baja que sale de su pedido ya no tiene costo conocido: su pérdida tampoco, hasta que se le ponga', () => {
  const env = con([]);
  env.dia('2026-12-12', 3600);
  const [e1] = llegan(env, pedido(env)), perdida = () => env.resumen('2026-12-01', '2026-12-12').gastos.operativo; // sin pagar: 500 × 3.600 = 1.800.000
  env.ok('cambiarEstadoEquipos', { ids: [e1], estado: 'baja', motivo: 'se perdió' });
  assert.equal(perdida(), 1800000);
  env.ok('desvincularEquipos', { equipos_ids: [e1] });
  assert.equal(perdida(), 0);
  env.ok('guardarCosto', { ids: [e1], costo_cop: 1700000 });
  assert.equal(perdida(), 1700000);
});

test('pasar una factura a otro cliente no se lleva la plata que el primero había pagado por otras cosas', () => {
  // UNO había pagado 300.000 por una consignación que devolvió: con eso se abonó su factura de 1.000.000, que resultó ser de DOS.
  let env = con([M, M]);
  env.ok('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1200000 }] });
  env.lock((c) => c.actualizar_('consignaciones', c.filas_('consignaciones')[0], { abonado_migrado: 300000 }));
  env.ok('devolverConsignacion', { ids: [env.filas('consignaciones')[0].id] });
  const v = env.venta(UNO, [['EQ-000002', M]]).venta;
  assert.equal(env.debe(UNO), 700000);
  env.ok('editarVenta', { id: v.id, cliente_id: DOS });
  assert.deepEqual([env.debe(UNO), env.debe(DOS)], [-300000, M], 'los 300.000 son de UNO');
  // Un abono que se cargó del cuaderno para la 501 y, al anularla, pasó a pagar otra: tampoco se va con esa otra.
  env = cuaderno({ total_cop: M, saldo: 600000 });
  env.sembrar('abonos', [{ id: 'AB-000001', fecha: '2026-11-20', tercero_id: UNO, moneda: 'COP', monto_moneda: 400000, monto_cop: 400000, usuario: 'migracion' }]);
  env.sembrar('aplicacion_abonos', [{ id: 'AP-000001', abono_id: 'AB-000001', venta_id: 'VE-000001', monto_cop: 400000 }]);
  env.fijarParametro('contador_AB', 1); env.fijarParametro('contador_AP', 1);
  env.ok('anularVenta', { id: 'VE-000001', motivo: 'prueba' });
  const w = env.venta(UNO, [['EQ-000001', 1200000]]).venta;
  assert.equal(env.debe(UNO), 800000);
  env.ok('editarVenta', { id: w.id, cliente_id: SOCIO });
  assert.deepEqual([env.debe(UNO), env.debe(SOCIO)], [-400000, 1200000]);
});
