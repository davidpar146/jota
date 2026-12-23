'use strict';
/**
 * Bancos, medios de pago y conciliación, con números calculados a mano (en los comentarios).
 * Hoy = 2026-12-20, tasa de hoy = 3.700. Bancolombia cobra 4x1000; Efectivo no; Wallet USDT en dólares digitales.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

const vivos = (env, t) => env.filas(t).filter((f) => f.anulado !== true && f.anulada !== true);

/** Entorno con saldos al 1-dic: banco 10.000.000, efectivo 1.000.000, wallet 1.000 USDT comprados a 3.500. */
function conSaldos() {
  const env = base();
  env.b = env.cuenta('Bancolombia'); env.e = env.cuenta('Efectivo'); env.w = env.cuenta('Wallet USDT');
  env.ok('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: env.b, saldo: 10000000 }, { cuenta_id: env.e, saldo: 1000000 }, { cuenta_id: env.w, saldo: 1000, tasa: 3500 }] });
  env.una = (n) => env.ok('listarCuentas', { incluir_inactivas: true }).cuentas.find((c) => c.nombre === n);
  env.pide = (accion, datos, campo) => { const r = env.api(accion, datos, env.admin); assert.equal(r.code, 'CONFIRMAR', JSON.stringify(r)); assert.equal(r.campo, campo); return r.error; };
  return env;
}

test('medios de pago: crear, cambiar solo lo que llega, nombres repetidos y moneda', () => {
  const env = conSaldos();
  const n = env.ok('guardarCuenta', { nombre: '  Nequi   negocio ', moneda: 'COP', tipo: 'banco', gmf: true, nota: 'celular del local' });
  assert.equal(n.nombre, 'Nequi negocio');
  assert.deepEqual([n.moneda, n.tipo, n.gmf, n.activa, n.saldo, n.fecha_saldo, n.ultima_conciliacion, n.costo_usdt_promedio], ['COP', 'banco', true, true, 0, '', null, null]);
  assert.ok(env.ok('mediosPago', {}, env.asis).some((m) => m.medio_id === n.id), 'aparece al vender');
  // al apagar el 4x1000 no se toca nada más
  const m = env.ok('guardarCuenta', { id: n.id, gmf: false });
  assert.deepEqual([m.nombre, m.gmf, m.nota], ['Nequi negocio', false, 'celular del local']);
  assert.equal(env.falla('guardarCuenta', { nombre: 'BANCOLOMBIA', moneda: 'COP', tipo: 'banco' }), 'CONFLICT');
  assert.equal(env.falla('guardarCuenta', { nombre: '', moneda: 'COP', tipo: 'banco' }), 'VALIDATION');
  assert.equal(env.falla('guardarCuenta', { nombre: 'X', moneda: 'EUR', tipo: 'banco' }), 'VALIDATION');
  assert.equal(env.falla('guardarCuenta', { nombre: 'X', moneda: 'COP', tipo: 'tarjeta' }), 'VALIDATION');
  assert.equal(env.falla('guardarCuenta', { nombre: 'X', moneda: 'COP', tipo: 'wallet' }), 'VALIDATION', 'una wallet es de USDT');
  // los USDT nunca pagan 4x1000 y el saldo sin fecha es el de hoy, a la tasa de hoy
  const w = env.ok('guardarCuenta', { nombre: 'Binance', moneda: 'USDT', tipo: 'wallet', gmf: true, saldo_inicial: 250.5 });
  assert.deepEqual([w.gmf, w.saldo, w.fecha_saldo, w.tasa_inicial, w.saldo_cop], [false, 250.5, '2026-12-20', 3700, 926850]); // 250,5 × 3.700
  // sin movimientos se puede corregir la moneda; con movimientos no
  env.ok('guardarCuenta', { id: n.id, moneda: 'USDT', tipo: 'wallet' });
  env.ok('guardarCuenta', { id: n.id, moneda: 'COP', tipo: 'otro' });
  env.ok('registrarMovimiento', { cuenta_id: n.id, tipo: 'ingreso', monto: 5000, nota: 'prueba' });
  assert.equal(env.falla('guardarCuenta', { id: n.id, moneda: 'USDT', tipo: 'wallet' }), 'CONFLICT');
});

test('quitar un medio de pago: avisa si tiene saldo, queda al menos uno y se puede reactivar', () => {
  const env = conSaldos();
  const texto = env.pide('eliminarCuenta', { id: env.e }, 'confirmar_saldo');
  assert.match(texto, /Efectivo tiene \$1\.000\.000/);
  assert.equal(env.una('Efectivo').activa, true);
  assert.deepEqual(env.ok('eliminarCuenta', { id: env.e, confirmar_saldo: true }), { ok: true });
  assert.equal(env.falla('eliminarCuenta', { id: env.e, confirmar_saldo: true }), 'VALIDATION', 'ya estaba desactivado');
  const l = env.ok('listarCuentas', {});
  assert.deepEqual(l.cuentas.map((c) => c.nombre), ['Bancolombia', 'Wallet USDT']);
  assert.equal(l.total_cop, 14700000); // 10.000.000 + 1.000 × 3.700 + 1.000.000 que quedó en la que se quitó: esa plata existe
  assert.equal(env.ok('getResumen', { desde: '2026-12-01', hasta: '2026-12-31' }).hoy.caja_cop, l.total_cop, 'la misma caja del resumen');
  assert.equal(env.ok('listarCuentas', { incluir_inactivas: true }).cuentas.length, 3);
  assert.ok(!env.ok('mediosPago', {}, env.asis).some((m) => m.nombre === 'Efectivo'));
  assert.equal(env.falla('registrarMovimiento', { cuenta_id: env.e, tipo: 'ingreso', monto: 1000, nota: 'x' }), 'VALIDATION');
  assert.match(env.api('guardarCuenta', { nombre: 'efectivo', moneda: 'COP', tipo: 'efectivo' }, env.admin).error, /Reactívelo/);
  assert.equal(env.ok('guardarCuenta', { id: env.e, activa: true }).saldo, 1000000, 'conserva su historia');
  env.ok('eliminarCuenta', { id: env.e, confirmar_saldo: true });
  env.ok('eliminarCuenta', { id: env.w, confirmar_saldo: true });
  assert.equal(env.falla('eliminarCuenta', { id: env.b, confirmar_saldo: true }), 'CONFLICT', 'no se queda sin medios de pago');
  assert.equal(env.falla('guardarCuenta', { id: env.b, activa: false, confirmar_saldo: true }), 'CONFLICT', 'tampoco por la otra puerta');
  assert.equal(env.ok('guardarCuenta', { id: env.b, nota: 'la del local', activa: '' }).activa, true, 'un dato vacío no la desactiva');
});

test('saldos iniciales: una fecha para todas; lo anterior queda anotado pero no mueve el saldo', () => {
  const env = conSaldos();
  const l = env.ok('listarCuentas', {});
  assert.deepEqual([l.fecha_saldos_iniciales, l.tasa, l.total_cop], ['2026-12-01', 3700, 14700000]); // 10.000.000 + 1.000.000 + 1.000 × 3.700
  assert.deepEqual([env.una('Wallet USDT').saldo_cop, env.una('Wallet USDT').costo_usdt_promedio], [3700000, 3500]);
  const viejo = env.ok('registrarMovimiento', { cuenta_id: env.e, fecha: '2026-11-30', tipo: 'ingreso', monto: 500000, nota: 'aporte viejo' });
  assert.match(viejo.aviso, /anterior al saldo inicial de Efectivo \(1-dic-2026\)/);
  assert.equal(viejo.antes_del_saldo, true);
  assert.equal(env.saldo('Efectivo'), 1000000);
  env.ok('registrarMovimiento', { cuenta_id: env.e, fecha: '2026-12-01', tipo: 'ingreso', monto: 70000, nota: 'mismo día: sí cuenta' });
  assert.equal(env.saldo('Efectivo'), 1070000);
  // errores: sin cuentas, repetida, vacío, letras, fecha futura
  for (const saldos of [[], [{ cuenta_id: env.b, saldo: 1 }, { cuenta_id: env.b, saldo: 2 }], [{ cuenta_id: env.b, saldo: '' }], [{ cuenta_id: env.b, saldo: 'nada' }], [{ cuenta_id: 'CU-999999', saldo: 1 }]]) {
    assert.equal(env.falla('guardarSaldosIniciales', { fecha: '2026-12-02', saldos }), 'VALIDATION', JSON.stringify(saldos));
  }
  assert.equal(env.falla('guardarSaldosIniciales', { fecha: '2026-12-21', saldos: [{ cuenta_id: env.b, saldo: 1 }] }), 'VALIDATION');
  assert.match(env.api('guardarSaldosIniciales', { saldos: [{ cuenta_id: env.b, saldo: 1 }] }, env.admin).error, /qué día/, 'sin fecha no se da por hecho que es hoy');
  assert.equal(env.una('Bancolombia').fecha_saldo, '2026-12-01', 'nada cambió con los errores');
  // cero y negativo (sobregiro) sí valen
  const r = env.ok('guardarSaldosIniciales', { fecha: '2026-12-02', saldos: [{ cuenta_id: env.b, saldo: -150000 }, { cuenta_id: env.e, saldo: 0 }] });
  assert.deepEqual(r.cuentas.map((c) => c.saldo), [-150000, 0, 1000], 'los 70.000 del 1-dic quedan antes del nuevo saldo');
  assert.equal(r.fecha_saldos_iniciales, '2026-12-02');
});

test('cambiar el saldo inicial de una cuenta ya conciliada pide confirmar', () => {
  const env = conSaldos();
  env.ok('conciliar', { cuenta_id: env.b, fecha: '2026-12-05', saldo_banco: 10000000, movimientos: [] });
  assert.match(env.pide('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: env.b, saldo: 9000000 }] }, 'confirmar_conciliado'), /Bancolombia ya tiene conciliaciones/);
  env.pide('guardarCuenta', { id: env.b, saldo_inicial: 9000000 }, 'confirmar_conciliado');
  env.ok('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: env.b, saldo: 10000000 }, { cuenta_id: env.e, saldo: 2000000 }] }); // el banco no cambia: no pregunta
  env.ok('guardarCuenta', { id: env.b, saldo_inicial: 9000000, confirmar_conciliado: true });
  assert.equal(env.saldo('Bancolombia'), 9000000);
  assert.equal(env.una('Bancolombia').fecha_saldo, '2026-12-01');
});

test('entró y salió plata: el 4x1000 lo decide la cuenta o quien registra', () => {
  const env = conSaldos();
  const a = env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-03', tipo: 'ingreso', monto: '2.000.000', nota: 'Aporte del socio' });
  assert.deepEqual([a.monto, a.detalle, a.tipo_texto, a.anulable, a.aviso, a.moneda, a.tasa], [2000000, 'Aporte del socio', 'Entrada', true, '', 'COP', null]);
  const r = env.ok('registrarMovimiento', { cuenta_id: env.b, tipo: 'retiro', monto: 1000000, nota: 'Retiro del socio' });
  assert.equal(env.saldo('Bancolombia'), 10996000); // 10.000.000 + 2.000.000 − 1.000.000 − 4.000
  assert.deepEqual(vivos(env, 'gastos').map((g) => [g.descripcion, g.valor, g.clase]), [['4x1000', 4000, 'financiero']]);
  env.ok('registrarMovimiento', { cuenta_id: env.b, tipo: 'retiro', monto: 1000000, nota: 'sin impuesto', gmf: false });
  env.ok('registrarMovimiento', { cuenta_id: env.e, tipo: 'retiro', monto: 100000, nota: 'con impuesto', gmf: true });
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo')], [9996000, 899600]); // efectivo: 1.000.000 − 100.000 − 400
  // anular el retiro se lleva su 4x1000 y su gasto, y nada más
  assert.equal(env.falla('anularMovimiento', { id: r.id }), 'VALIDATION', 'falta el motivo');
  assert.deepEqual(env.ok('anularMovimiento', { id: r.id, motivo: 'no salió' }), { ok: true, aviso: '', datos: { tipo: 'retiro', cuenta_id: env.b, fecha: '2026-12-20', monto: 1000000, nota: 'Retiro del socio', tasa: null, gmf: true } });
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo')], [11000000, 899600]);
  assert.deepEqual(vivos(env, 'gastos').map((g) => g.valor), [400]);
  assert.equal(env.falla('anularMovimiento', { id: r.id, motivo: 'otra vez' }), 'VALIDATION');
  for (const malo of [{ tipo: 'ingreso', monto: 0, nota: 'x' }, { tipo: 'ingreso', monto: -5, nota: 'x' }, { tipo: 'ingreso', monto: 5000, nota: '' }, { tipo: 'regalo', monto: 5000, nota: 'x' }, { tipo: 'ingreso', monto: 5000, nota: 'x', fecha: '2026-12-21' }]) {
    assert.equal(env.falla('registrarMovimiento', Object.assign({ cuenta_id: env.b }, malo)), 'VALIDATION', JSON.stringify(malo));
  }
  // USDT: decimales y su valor en pesos; un saldo negativo solo avisa
  const u = env.ok('registrarMovimiento', { cuenta_id: env.w, tipo: 'retiro', monto: 1200.25, tasa: 3600, nota: 'Retiro en USDT' });
  assert.deepEqual([u.monto, u.tasa, u.monto_cop], [-1200.25, 3600, -4320900]); // 1.200,25 × 3.600
  assert.match(u.aviso, /Wallet USDT queda en negativo \(-200,25 USDT\)/);
});

test('pasar entre cuentas: las dos patas o ninguna, sin 4x1000 salvo que se pida', () => {
  const env = conSaldos();
  const t = env.ok('trasladarDinero', { origen_id: env.b, destino_id: env.e, monto: 2000000, nota: 'para la caja' });
  assert.equal(t.ok, true);
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo')], [8000000, 3000000]);
  env.ok('trasladarDinero', { origen_id: env.b, destino_id: env.e, monto: 1000000, gmf: true });
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo')], [6996000, 4000000]);
  const patas = env.filas('movimientos_caja').filter((m) => m.ref_id === t.ref && m.ref_tipo === 'traslado');
  assert.deepEqual(patas.map((m) => m.monto), [-2000000, 2000000]);
  assert.deepEqual(env.ok('getMovimientos', { cuenta_id: env.b }).movimientos.map((m) => m.detalle), ['4x1000 de: Pasó a Efectivo', 'Pasó a Efectivo', 'Pasó a Efectivo · para la caja']);
  assert.equal(env.ok('getMovimientos', { cuenta_id: env.e }).movimientos[1].detalle, 'Vino de Bancolombia · para la caja');
  // se anula completo desde cualquiera de las dos patas
  env.ok('anularMovimiento', { id: patas[1].id, motivo: 'valor equivocado' });
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo')], [8996000, 2000000]);
  assert.equal(env.falla('trasladarDinero', { origen_id: env.b, destino_id: env.b, monto: 1000 }), 'VALIDATION');
  assert.equal(env.falla('trasladarDinero', { origen_id: env.b, destino_id: env.w, monto: 1000 }), 'VALIDATION', 'pesos a USDT es una compra');
  assert.equal(env.falla('trasladarDinero', { origen_id: env.b, destino_id: env.e, monto: '' }), 'VALIDATION');
  // si la segunda pata falla no queda la primera
  const real = env.ctx.registrarCaja_; let n = 0;
  env.ctx.registrarCaja_ = function () { if (++n === 2) throw new Error('se cayó a mitad de camino'); return real.apply(null, arguments); };
  assert.equal(env.falla('trasladarDinero', { origen_id: env.b, destino_id: env.e, monto: 50000 }), 'INTERNAL');
  assert.equal(n, 2);
  n = 0;
  assert.equal(env.falla('registrarCompraUsdt', { cuenta_id: env.b, wallet_id: env.w, usdt: 10, tasa: 3600 }), 'INTERNAL');
  env.ctx.registrarCaja_ = real;
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo'), env.saldo('Wallet USDT')], [8996000, 2000000, 1000]);
  assert.equal(env.filas('compras_usdt').length, 0);
});

test('pasar USDT entre wallets lleva su costo', () => {
  const env = conSaldos();
  const b = env.ok('guardarCuenta', { nombre: 'Binance', moneda: 'USDT', tipo: 'wallet' });
  env.ok('trasladarDinero', { origen_id: env.w, destino_id: b.id, monto: 400.5 });
  assert.deepEqual([env.una('Wallet USDT').saldo, env.una('Binance').saldo, env.una('Binance').costo_usdt_promedio], [599.5, 400.5, 3500], 'costaron 3.500, no la tasa de hoy');
});

test('comprar USDT: con la tasa o con los pesos, costo promedio y promedio del periodo', () => {
  const env = conSaldos();
  const a = env.ok('registrarCompraUsdt', { tipo: 'compra', fecha: '2026-12-05', cuenta_id: env.b, wallet_id: env.w, usdt: 2000, tasa: 3600, tercero: 'VENDEDOR P2P' });
  assert.deepEqual([a.cop, a.tasa, a.cuenta, a.wallet, a.tercero, a.saldo_wallet], [7200000, 3600, 'Bancolombia', 'Wallet USDT', 'VENDEDOR P2P', 3000]);
  assert.equal(a.costo_usdt_promedio, 3566.67); // (1.000 × 3.500 + 2.000 × 3.600) / 3.000
  assert.equal(env.saldo('Bancolombia'), 2771200); // 10.000.000 − 7.200.000 − 28.800 de 4x1000
  // con los pesos exactos: la tasa sale sola y las dos patas valen lo mismo en pesos
  const b = env.ok('registrarCompraUsdt', { fecha: '2026-12-10', cuenta_id: env.e, wallet_id: env.w, usdt: 1234.56, cop: 4500000 });
  assert.deepEqual([b.tipo, b.cop, b.tasa], ['compra', 4500000, 3645.02]); // 4.500.000 / 1.234,56 = 3.645,0233
  assert.match(b.aviso, /Efectivo queda en negativo \(-\$3\.500\.000\)/);
  assert.deepEqual(env.filas('movimientos_caja').filter((m) => m.ref_id === b.id).map((m) => [m.monto, m.monto_cop]), [[-4500000, -4500000], [1234.56, 4500000]]);
  assert.equal(b.costo_usdt_promedio, 3589.51); // (1.000 × 3.500 + 7.200.000 + 4.500.000) / 4.234,56
  const l = env.ok('listarComprasUsdt', { desde: '2026-12-01', hasta: '2026-12-31' });
  assert.deepEqual([l.operaciones.map((o) => o.id), l.usdt_comprado, l.tasa_promedio], [[b.id, a.id], 3234.56, 3617.18]); // 11.700.000 / 3.234,56
  assert.deepEqual(env.ok('listarComprasUsdt', { desde: '2026-12-06' }).operaciones.map((o) => o.id), [b.id]);
  assert.equal(env.ok('listarComprasUsdt', { desde: '2026-12-11' }).tasa_promedio, null);
  const deEfectivo = env.ok('listarComprasUsdt', { cuenta_id: env.e }); // las de una sola cuenta, con su propio promedio
  assert.deepEqual([deEfectivo.operaciones.map((o) => o.id), deEfectivo.usdt_comprado, deEfectivo.cop_comprado], [[b.id], 1234.56, 4500000]);
  assert.equal(env.ok('listarComprasUsdt', { cuenta_id: env.w }).operaciones.length, 2, 'por la wallet pasan las dos');
  assert.equal(env.falla('listarComprasUsdt', { cuenta_id: 'CU-999999' }), 'VALIDATION');
  // vender: el costo promedio no cambia y se ve cuánto se ganó
  const v = env.ok('registrarCompraUsdt', { tipo: 'venta', cuenta_id: env.b, wallet_id: env.w, usdt: 1000, tasa: 3700 });
  assert.deepEqual([v.cop, v.saldo_wallet, v.costo_usdt_promedio, v.diferencia_cop], [3700000, 3234.56, 3589.51, 110490]); // 1.000 × (3.700 − 3.589,51)
  assert.equal(env.saldo('Bancolombia'), 6471200, 'lo que entra no paga 4x1000');
  assert.deepEqual([env.ok('listarComprasUsdt', {}).usdt_comprado, env.ok('listarComprasUsdt', {}).usdt_vendido], [3234.56, 1000]);
  // textos y anulación de las dos patas desde la wallet
  const m = env.ok('getMovimientos', { cuenta_id: env.w, tipo: 'compra_usdt' }).movimientos;
  assert.deepEqual(m.map((x) => x.detalle), ['Compra de 1.234,56 USDT a $3.645,02', 'Compra de 2.000 USDT a $3.600 · VENDEDOR P2P']);
  env.ok('anularMovimiento', { id: m[1].id, motivo: 'se devolvió' });
  assert.equal(env.saldo('Bancolombia'), 13700000); // 6.471.200 + 7.228.800
  assert.equal(env.saldo('Wallet USDT'), 1234.56);
  assert.equal(env.ok('listarComprasUsdt', {}).operaciones.length, 2);
  assert.equal(env.fila('compras_usdt', a.id).anulado, true);
  // desde la lista de compras llega el id de la operación: se anulan sus dos patas
  env.ok('anularMovimiento', { id: v.id, motivo: 'no se hizo' });
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Wallet USDT')], [10000000, 2234.56]); // 13.700.000 − 3.700.000; 1.234,56 + 1.000
  assert.match(env.api('anularMovimiento', { id: v.id, motivo: 'otra vez' }, env.admin).error, /venta de USDT ya estaba anulada/);
  // una compra cargada como historia (sin movimientos de caja) solo sale de la lista
  env.sembrar('compras_usdt', [{ id: 'CD-000900', fecha: '2026-06-01', cuenta_origen: env.b, wallet_id: env.w, usdt: 500, tasa: 4000, cop: 2000000, tipo: 'compra', anulado: false }]);
  env.ok('anularMovimiento', { id: 'CD-000900', motivo: 'repetida' });
  assert.deepEqual(env.ok('listarComprasUsdt', {}).operaciones.map((o) => o.id), [b.id]);
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Wallet USDT')], [10000000, 2234.56]);
});

test('comprar USDT: lo que no se acepta', () => {
  const env = conSaldos(), d = { cuenta_id: env.b, wallet_id: env.w, usdt: 100, tasa: 3600 };
  assert.equal(env.falla('registrarCompraUsdt', { ...d, tasa: '' }), 'VALIDATION', 'sin tasa ni pesos');
  assert.equal(env.falla('registrarCompraUsdt', { ...d, tasa: 36 }), 'VALIDATION');
  assert.match(env.api('registrarCompraUsdt', { ...d, tasa: '', cop: 36000 }, env.admin).error, /cada USDT queda en \$360/);
  assert.equal(env.falla('registrarCompraUsdt', { ...d, cuenta_id: env.w }), 'VALIDATION', 'los pesos salen de una cuenta en pesos');
  assert.equal(env.falla('registrarCompraUsdt', { ...d, wallet_id: env.e }), 'VALIDATION');
  assert.equal(env.falla('registrarCompraUsdt', { ...d, usdt: 0 }), 'VALIDATION');
  assert.equal(env.falla('registrarCompraUsdt', { ...d, tipo: 'cambio' }), 'VALIDATION');
  assert.equal(env.filas('movimientos_caja').length, 0);
});

test('movimientos: saldo corrido por periodo, filtros y todas las cuentas', () => {
  const env = conSaldos();
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-11-15', tipo: 'ingreso', monto: 999999, nota: 'antes del saldo inicial' });
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-03', tipo: 'ingreso', monto: 2000000, nota: 'Aporte del socio' });
  env.ok('trasladarDinero', { origen_id: env.b, destino_id: env.e, fecha: '2026-12-08', monto: 500000 });
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-10', tipo: 'retiro', monto: 1000000, nota: 'Retiro del socio' });
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-15', tipo: 'ingreso', monto: 300000, nota: 'Devolución de un anticipo' });
  // del 5 al 12: empieza en 12.000.000; salen 500.000 y 1.004.000
  const p = env.ok('getMovimientos', { cuenta_id: env.b, desde: '2026-12-05', hasta: '2026-12-12' });
  assert.deepEqual([p.saldo_anterior, p.entradas, p.salidas, p.saldo_final], [12000000, 0, 1504000, 10496000]);
  assert.deepEqual(p.movimientos.map((m) => [m.fecha, m.monto, m.saldo]), [['2026-12-10', -4000, 10496000], ['2026-12-10', -1000000, 10500000], ['2026-12-08', -500000, 11500000]]);
  assert.equal(p.movimientos[0].detalle, '4x1000 de: Retiro del socio');
  // desde siempre: lo anterior al saldo inicial se ve sin saldo y no suma
  const t = env.ok('getMovimientos', { cuenta_id: env.b });
  assert.deepEqual([t.saldo_anterior, t.entradas, t.salidas, t.saldo_final], [10000000, 2300000, 1504000, 10796000]);
  assert.equal(t.saldo_final, env.saldo('Bancolombia'));
  assert.deepEqual([t.movimientos.slice(-1)[0].saldo, t.movimientos.slice(-1)[0].antes_del_saldo], [null, true]);
  const nov = env.ok('getMovimientos', { cuenta_id: env.b, desde: '2026-11-01', hasta: '2026-11-30' });
  assert.deepEqual([nov.movimientos.length, nov.saldo_anterior, nov.entradas, nov.saldo_final], [1, null, 0, null], 'antes del saldo inicial no se sabe cuánto había');
  assert.equal(env.ok('getMovimientos', { cuenta_id: env.b, desde: '2026-11-01', hasta: '2026-12-01' }).saldo_final, 10000000, 'desde ese día sí');
  // un filtro no cambia el saldo de cada línea; entradas y salidas son las de lo filtrado
  const f = env.ok('getMovimientos', { cuenta_id: env.b, texto: 'SOCIO retiro' });
  assert.deepEqual(f.movimientos.map((m) => [m.tipo, m.saldo]), [['gmf', 10496000], ['retiro', 10500000]]);
  assert.equal(f.salidas, 1004000);
  assert.deepEqual(env.ok('getMovimientos', { cuenta_id: env.b, texto: '300.000' }).movimientos.map((m) => m.monto), [300000]);
  assert.equal(env.ok('getMovimientos', { tipo: 'traslado' }).movimientos.length, 2);
  // todas las cuentas: en pesos, sin saldos, y lo que pasó entre cuentas propias no es entrada ni salida
  const todas = env.ok('getMovimientos', { desde: '2026-12-01', hasta: '2026-12-31' });
  assert.deepEqual([todas.movimientos.length, todas.entradas, todas.salidas, todas.saldo_anterior, todas.saldo_final], [6, 2300000, 1004000, null, null]);
  assert.equal(env.falla('getMovimientos', { desde: '2026-12-10', hasta: '2026-12-01' }), 'VALIDATION');
  assert.equal(env.falla('getMovimientos', { cuenta_id: 'CU-999999' }), 'VALIDATION');
});

test('de qué es cada movimiento y dónde se anula lo que nace en otra parte', () => {
  const env = conSaldos();
  env.abono({ tercero_id: 'TE-000001', medio_id: env.b, monto: 100000 });
  env.venta('TE-000004', [['EQ-000001', 1200000]], { tipo: 'contado', pagos: [{ medio_id: env.b, monto: 1200000 }] });
  env.sembrar('pedidos', [{ id: 'PE-000001', numero: '12', proveedor_id: 'TE-000002' }]);
  env.sembrar('pagos_proveedor', [{ id: 'PG-000001', proveedor_id: 'TE-000002', pedido_id: 'PE-000001' }, { id: 'PG-000002', cxp_id: 'CP-000001' }]);
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000001', concepto: 'flete' }]);
  env.sembrar('reparaciones', [{ id: 'RE-000001', equipo_id: 'EQ-000002', descripcion: 'Cambio de pantalla' }]);
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRESTAMO UNO' }]);
  env.sembrar('pagos_prestamo', [{ id: 'PP-000001', prestamo_id: 'PS-000001' }, { id: 'PP-000002', prestamo_id: 'PS-000001' }]);
  env.lock((c) => {
    c.registrarGasto_({ descripcion: 'Arriendo de diciembre', categoria: c.categoriaSistema_('comision'), monto: 50000, cuenta_id: env.b }, ADMIN);
    const caja = (tipo, monto, ref_tipo, ref_id, nota) => c.registrarCaja_({ cuenta_id: env.b, tipo, monto, ref_tipo, ref_id, nota, gmf: false }, ADMIN);
    caja('pago_proveedor', -10000, 'pagos_proveedor', 'PG-000001'); caja('pago_proveedor', -20000, 'pagos_proveedor', 'PG-000002');
    caja('reparacion', -30000, 'reparaciones', 'RE-000001'); caja('prestamo', 40000, 'prestamos', 'PS-000001'); caja('prestamo', -45000, 'pagos_prestamo', 'PP-000001');
    caja('prestamo', -1000, 'otra_tabla', 'X-1', 'nota de otra parte'); caja('retiro', -2000, 'gastos', 'GA-999999');
    caja('prestamo', 60000, 'pagos_prestamo', 'PP-000002'); // más dinero prestado: es una entrada, no una cuota
  });
  const l = env.ok('getMovimientos', { cuenta_id: env.b }).movimientos.reverse();
  assert.deepEqual(l.map((m) => m.detalle), [
    'Abono de CLIENTE UNO', 'Pago de CLIENTE DOS · factura 0001', 'Gasto: Arriendo de diciembre', '4x1000 de: Gasto: Arriendo de diciembre',
    'Pago a PROVEEDOR UNO · pedido 12', 'Pago de flete', 'Servicio técnico · Cambio de pantalla · IPHONE 17 256GB NEGRO (350000000000002)', 'Entró un préstamo · PRESTAMO UNO', 'Abono a capital · PRESTAMO UNO',
    'nota de otra parte', 'Salida', 'Entró un préstamo · PRESTAMO UNO'
  ]);
  assert.deepEqual(l.map((m) => m.anulable), [false, false, false, true, false, false, false, false, false, false, false, false]);
  assert.deepEqual(l.filter((m) => m.equipo_id).map((m) => [m.ref_tipo, m.equipo_id]), [['reparaciones', 'EQ-000002']], 'desde un arreglo se abre la ficha de su equipo');
  const donde = (i) => { const r = env.api('anularMovimiento', { id: l[i].id, motivo: 'x' }, env.admin); assert.equal(r.code, 'VALIDATION'); return r.error; };
  assert.match(donde(0), /viene de un abono\. Anúlelo en Cartera › Abonos/);
  assert.match(donde(2), /Finanzas › Gastos/);
  assert.match(donde(4), /Compras › Por pagar/);
  assert.match(donde(6), /Inventario › Servicio técnico/);
  assert.match(donde(8), /Finanzas › Plan de capital/);
  assert.equal(vivos(env, 'movimientos_caja').length, l.length, 'nada se anuló');
  // un 4x1000 que el banco no cobró se quita solo, con su gasto
  const antes = env.saldo('Bancolombia');
  env.ok('anularMovimiento', { id: l[3].id, motivo: 'el banco no lo cobró' });
  assert.equal(env.saldo('Bancolombia'), antes + 200); // 50.000 × 0,004
  assert.deepEqual(vivos(env, 'gastos').map((g) => g.descripcion), ['Arriendo de diciembre']);
});

test('un movimiento viejo sin referencia se anula solo, sin llevarse a los demás', () => {
  const env = conSaldos();
  env.sembrar('movimientos_caja', [1, 2, 3].map((n) => ({ id: 'MC-00900' + n, fecha: '2026-12-02', cuenta_id: env.e, tipo: 'ingreso', monto: n * 1000, monto_cop: n * 1000, nota: 'migrado ' + n })));
  assert.equal(env.saldo('Efectivo'), 1006000);
  env.ok('anularMovimiento', { id: 'MC-009002', motivo: 'repetido' });
  assert.equal(env.saldo('Efectivo'), 1004000);
});

/** Banco con una entrada de 2.000.000 (5-dic), un retiro de 500.000 con su 4x1000 (10-dic) y una entrada de 300.000 (18-dic). */
function paraConciliar() {
  const env = conSaldos();
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-05', tipo: 'ingreso', monto: 2000000, nota: 'Aporte' });
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-10', tipo: 'retiro', monto: 500000, nota: 'Retiro' });
  env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-18', tipo: 'ingreso', monto: 300000, nota: 'Devolución' });
  return env;
}

test('conciliar: diferencia, lo que falta registrar, ajuste y deshacer la última', () => {
  const env = paraConciliar();
  const g = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-15' });
  assert.deepEqual([g.cuenta.nombre, g.saldo_sistema, g.saldo_conciliado, g.ultima], ['Bancolombia', 11498000, 10000000, null]); // 10.000.000 + 2.000.000 − 502.000
  assert.deepEqual(g.pendientes.map((m) => m.monto), [-2000, -500000, 2000000], 'la del 18 no entra en este corte');
  const ids = g.pendientes.map((m) => m.id);
  // el banco cobró una comisión de 10.000 que no está en la app
  const d = { cuenta_id: env.b, fecha: '2026-12-15', saldo_banco: 11488000, movimientos: ids };
  assert.match(env.pide('conciliar', d, 'confirmar_diferencia'), /El banco tiene \$10\.000 menos que lo marcado/);
  assert.equal(env.una('Bancolombia').sin_conciliar, 4, 'sin confirmar no se guarda nada');
  const com = env.ok('registrarMovimiento', { cuenta_id: env.b, fecha: '2026-12-15', concepto: 'comision', monto: 10000 });
  assert.deepEqual([com.monto, com.detalle, com.anulable], [-10000, 'Gasto: Comisión bancaria', false]);
  assert.ok(vivos(env, 'gastos').some((x) => x.subcategoria === 'Comisiones bancarias' && x.valor === 10000 && x.clase === 'financiero' && x.origen === 'manual'));
  const c1 = env.ok('conciliar', { ...d, movimientos: ids.concat(com.id), nota: 'extracto de diciembre' });
  assert.deepEqual([c1.diferencia, c1.conciliados, c1.saldo_conciliado, c1.sin_marcar, c1.ajuste], [0, 4, 11488000, 0, null]);
  let b = env.una('Bancolombia');
  assert.deepEqual([b.sin_conciliar, b.ultima_conciliacion.fecha, b.ultima_conciliacion.saldo_banco, b.ultima_conciliacion.diferencia], [1, '2026-12-15', 11488000, 0]);

  // segundo corte: el banco tiene 2.000 de más y se ajusta
  const p2 = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-20' });
  assert.deepEqual([p2.saldo_conciliado, p2.pendientes.length, p2.ultima.id, p2.ultima.conciliados], [11488000, 1, c1.id, 4]);
  const e = { cuenta_id: env.b, fecha: '2026-12-20', saldo_banco: 11790000, movimientos: [p2.pendientes[0].id], ajustar: true };
  assert.match(env.pide('conciliar', e, 'confirmar_diferencia'), /ajuste de \$2\.000 como entrada de plata/);
  const c2 = env.ok('conciliar', { ...e, confirmar_diferencia: true });
  assert.deepEqual([c2.diferencia, c2.conciliados, c2.saldo_conciliado, c2.ajuste], [0, 1, 11790000, 2000]); // 11.488.000 + 300.000 + 2.000
  assert.equal(env.saldo('Bancolombia'), 11790000);
  assert.ok(!vivos(env, 'gastos').some((x) => x.origen === 'ajuste'), 'un ajuste a favor no es gasto');
  const h = env.ok('listarConciliaciones', { cuenta_id: env.b });
  assert.deepEqual(h.map((x) => [x.id, x.fecha, x.saldo_banco, x.saldo_sistema, x.diferencia, x.conciliados, x.ajuste, x.ultima]),
    [[c2.id, '2026-12-20', 11790000, 11790000, 0, 1, 2000, true], [c1.id, '2026-12-15', 11488000, 11488000, 0, 4, null, false]]);
  assert.deepEqual([h[1].cuenta, h[1].usuario, h[1].nota], ['Bancolombia', 'Administrador', 'extracto de diciembre']);

  // solo se deshace la última: vuelve a quedar pendiente lo suyo y se va su ajuste
  assert.equal(env.falla('anularConciliacion', { id: c1.id }), 'CONFLICT');
  assert.deepEqual(env.ok('anularConciliacion', { id: c2.id }), { ok: true });
  assert.equal(env.falla('anularConciliacion', { id: c2.id }), 'VALIDATION');
  assert.equal(env.saldo('Bancolombia'), 11788000);
  b = env.una('Bancolombia');
  assert.deepEqual([b.sin_conciliar, b.ultima_conciliacion.id], [1, c1.id]);
  env.ok('anularConciliacion', { id: c1.id });
  assert.equal(env.una('Bancolombia').sin_conciliar, 5);
  assert.deepEqual(env.ok('listarConciliaciones', {}), []);
  assert.equal(env.filas('conciliaciones').length, 2, 'quedan en la hoja, marcadas');
});

test('ajuste en contra: queda como gasto y se anula completo', () => {
  const env = paraConciliar();
  const p = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-20' });
  const d = { cuenta_id: env.b, fecha: '2026-12-20', saldo_banco: 11790000, movimientos: p.pendientes.map((m) => m.id), ajustar: true, confirmar_diferencia: true };
  const c = env.ok('conciliar', d); // en la app hay 11.798.000: faltan 8.000 en el banco
  assert.equal(c.ajuste, -8000);
  assert.equal(env.saldo('Bancolombia'), 11790000);
  const g = vivos(env, 'gastos').find((x) => x.origen === 'ajuste');
  assert.deepEqual([g.valor, g.subcategoria, g.cuenta_id], [8000, 'Ajustes de caja', env.b]);
  const m = env.ok('getMovimientos', { cuenta_id: env.b, tipo: 'ajuste' }).movimientos;
  assert.deepEqual(m.map((x) => [x.monto, x.detalle, x.conciliado, x.anulable]), [[-8000, 'Ajuste de conciliación', true, true]]);
  assert.match(env.pide('anularMovimiento', { id: m[0].id, motivo: 'apareció el recibo' }, 'confirmar_conciliado'), /ya está conciliado/);
  env.ok('anularMovimiento', { id: m[0].id, motivo: 'apareció el recibo', confirmar_conciliado: true });
  assert.equal(env.saldo('Bancolombia'), 11798000);
  assert.ok(!vivos(env, 'gastos').some((x) => x.origen === 'ajuste'));
  env.ok('anularConciliacion', { id: c.id });
  assert.equal(env.una('Bancolombia').sin_conciliar, 4);
});

test('conciliar una wallet: centavos de USDT', () => {
  const env = conSaldos();
  env.ok('registrarCompraUsdt', { cuenta_id: env.b, wallet_id: env.w, usdt: 100.1, tasa: 3600 });
  env.ok('registrarCompraUsdt', { cuenta_id: env.b, wallet_id: env.w, usdt: 200.2, tasa: 3600 });
  const p = env.ok('getConciliacion', { cuenta_id: env.w, fecha: '2026-12-20' });
  assert.equal(p.saldo_sistema, 1300.3);
  assert.equal(env.falla('conciliar', { cuenta_id: env.w, fecha: '2026-12-20', saldo_banco: '13OO,30', movimientos: [] }), 'VALIDATION', 'un número que no se entiende nunca pasa por cero');
  const c = env.ok('conciliar', { cuenta_id: env.w, fecha: '2026-12-20', saldo_banco: 1300.3, movimientos: p.pendientes.map((m) => m.id) });
  assert.deepEqual([c.diferencia, c.conciliados], [0, 2], '100,1 + 200,2 no deja una diferencia de redondeo');
  const costo = env.una('Wallet USDT').costo_usdt_promedio;
  env.ok('conciliar', { cuenta_id: env.w, fecha: '2026-12-20', saldo_banco: 1299.05, movimientos: [], ajustar: true, confirmar_diferencia: true });
  assert.deepEqual([env.saldo('Wallet USDT'), env.una('Wallet USDT').costo_usdt_promedio], [1299.05, costo]);
  assert.equal(vivos(env, 'gastos').find((x) => x.origen === 'ajuste').valor, Math.round(1.25 * costo), 'el gasto va en pesos, a lo que costaron');
});

test('conciliar: fechas y listas que ya cambiaron', () => {
  const env = paraConciliar(), pend = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-20' }).pendientes, d = { cuenta_id: env.b, fecha: '2026-12-20', saldo_banco: 1, confirmar_diferencia: true };
  assert.equal(env.falla('conciliar', { ...d, saldo_banco: '' }), 'VALIDATION');
  assert.equal(env.falla('conciliar', { ...d, fecha: '2026-11-30' }), 'VALIDATION', 'antes del saldo inicial');
  assert.equal(env.falla('conciliar', { ...d, fecha: '2026-12-21' }), 'VALIDATION', 'futura');
  assert.equal(env.falla('conciliar', { ...d, movimientos: ['MC-999999'] }), 'CONFLICT');
  assert.equal(env.falla('conciliar', { ...d, fecha: '2026-12-15', movimientos: [pend[0].id] }), 'CONFLICT', 'es del 18: no puede estar en un extracto del 15');
  env.ok('trasladarDinero', { origen_id: env.e, destino_id: env.b, monto: 1000 });
  const deEfectivo = env.ok('getMovimientos', { cuenta_id: env.e }).movimientos[0].id;
  assert.equal(env.falla('conciliar', { ...d, movimientos: [deEfectivo] }), 'CONFLICT', 'es de otra cuenta');
  env.ok('conciliar', { ...d, movimientos: [pend[0].id] });
  assert.match(env.api('conciliar', { ...d, movimientos: [pend[0].id] }, env.admin).error, /ya no está pendiente/);
  assert.match(env.api('conciliar', { ...d, fecha: '2026-12-19' }, env.admin).error, /Ya concilió Bancolombia hasta el 20-dic-2026/);
  assert.equal(env.una('Bancolombia').ultima_conciliacion.diferencia, 1 - 10300000, 'la diferencia aceptada queda anotada');
});

test('anular algo ya conciliado pide confirmar y no toca lo demás', () => {
  const env = paraConciliar(), pend = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-20' }).pendientes;
  // solo se concilió el 4x1000 del retiro: igual pregunta, porque se anulan juntos
  const gmf = pend.find((m) => m.tipo === 'gmf'), retiro = pend.find((m) => m.tipo === 'retiro');
  env.ok('conciliar', { cuenta_id: env.b, fecha: '2026-12-20', saldo_banco: 9998000, movimientos: [gmf.id] });
  env.pide('anularMovimiento', { id: retiro.id, motivo: 'x' }, 'confirmar_conciliado');
  assert.equal(env.saldo('Bancolombia'), 11798000);
  env.ok('anularMovimiento', { id: retiro.id, motivo: 'x', confirmar_conciliado: true });
  assert.equal(env.saldo('Bancolombia'), 12300000);
});

test('si después se anula algo ya conciliado, la conciliación deja de decir que cuadra', () => {
  const env = paraConciliar(), pend = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-15' }).pendientes;
  const c1 = env.ok('conciliar', { cuenta_id: env.b, fecha: '2026-12-15', saldo_banco: 11498000, movimientos: pend.map((m) => m.id) });
  const p2 = env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-20' }).pendientes;
  const c2 = env.ok('conciliar', { cuenta_id: env.b, fecha: '2026-12-20', saldo_banco: 11790000, movimientos: p2.map((m) => m.id), ajustar: true, confirmar_diferencia: true });
  const estado = () => env.ok('listarConciliaciones', { cuenta_id: env.b }).map((x) => [x.id, x.diferencia, x.diferencia_guardada, x.anulados, x.ajuste, x.ajuste_anulado]);
  assert.deepEqual(estado(), [[c2.id, 0, 0, 0, -8000, false], [c1.id, 0, 0, 0, null, false]]);

  // se anula el retiro del 10-dic (500.000 + 2.000 de 4x1000): el banco sí lo tiene, así que a los dos cortes les sobran 502.000 en la app
  env.ok('anularMovimiento', { id: pend.find((m) => m.tipo === 'retiro').id, motivo: 'x', confirmar_conciliado: true });
  assert.deepEqual(estado(), [[c2.id, -502000, 0, 0, -8000, false], [c1.id, -502000, 0, 2, null, false]]);
  assert.equal(env.una('Bancolombia').ultima_conciliacion.diferencia, -502000);
  assert.equal(env.ok('getConciliacion', { cuenta_id: env.b, fecha: '2026-12-20' }).ultima.diferencia, -502000);
  // también si se anula solo el ajuste: 502.000 + 8.000
  env.ok('anularMovimiento', { id: env.ok('getMovimientos', { cuenta_id: env.b, tipo: 'ajuste' }).movimientos[0].id, motivo: 'x', confirmar_conciliado: true });
  assert.deepEqual(estado()[0], [c2.id, -510000, 0, 0, null, true]);
  // o si cambia el saldo inicial: 510.000 menos al empezar y vuelve a cuadrar la última
  env.ok('guardarCuenta', { id: env.b, saldo_inicial: 9490000, confirmar_conciliado: true });
  assert.deepEqual(estado().map((x) => x[1]), [0, 8000]); // la primera: 11.498.000 − (9.490.000 + 2.000.000)
  // un saldo inicial posterior a las dos ya no permite recalcularlas: queda lo que se anotó ese día
  env.ok('guardarSaldosIniciales', { fecha: '2026-12-20', saldos: [{ cuenta_id: env.b, saldo: 11790000 }], confirmar_conciliado: true });
  assert.deepEqual(estado()[1].slice(0, 3), [c1.id, 0, 0]);
});

test('una diferencia aceptada se borra sola cuando se corrige lo que la causaba', () => {
  const env = conSaldos(), entra = () => env.ok('registrarMovimiento', { cuenta_id: env.w, tipo: 'ingreso', monto: 100.1, tasa: 3600, nota: 'Aporte' }).id;
  const ids = [entra(), entra()]; // el segundo está repetido: la wallet dice 1.100,1
  env.ok('conciliar', { cuenta_id: env.w, fecha: '2026-12-20', saldo_banco: 1100.1, movimientos: ids, confirmar_diferencia: true });
  assert.equal(env.una('Wallet USDT').ultima_conciliacion.diferencia, -100.1);
  env.ok('anularMovimiento', { id: ids[1], motivo: 'repetido', confirmar_conciliado: true });
  const x = env.ok('listarConciliaciones', {})[0];
  assert.deepEqual([x.diferencia, x.diferencia_guardada, x.anulados, x.conciliados], [0, -100.1, 1, 2]);
});

test('al anular llegan los datos completos para registrarlo otra vez, corregido', () => {
  const env = conSaldos(), saldos = () => [env.saldo('Bancolombia'), env.saldo('Efectivo'), env.saldo('Wallet USDT')];
  const nequi = env.ok('guardarCuenta', { nombre: 'Nequi', moneda: 'COP', tipo: 'banco' }).id;
  const repetir = (accion, datos, id) => { // se anula por la pata que entra: ahí se perdía de dónde había salido
    env.ok(accion, datos); const con = saldos(), m = id(env.filas('movimientos_caja'));
    const r = env.ok('anularMovimiento', { id: m, motivo: 'corregir' });
    assert.deepEqual(saldos(), [10000000, 1000000, 1000], accion + ' se anula completo');
    env.ok(accion, r.datos); assert.deepEqual(saldos(), con, accion + ' repetido queda igual');
    env.ok('anularMovimiento', { id: id(env.filas('movimientos_caja')), motivo: 'limpiar' });
    return r.datos;
  };
  const ultimo = (cuenta) => (l) => l.filter((m) => m.cuenta_id === cuenta && m.anulado !== true && m.tipo !== 'gmf').pop().id;
  const t = repetir('trasladarDinero', { origen_id: env.b, destino_id: nequi, fecha: '2026-12-10', monto: 700000, nota: 'para la luz', gmf: true }, ultimo(nequi));
  assert.deepEqual(t, { fecha: '2026-12-10', monto: 700000, nota: 'para la luz', gmf: true, origen_id: env.b, destino_id: nequi });
  const c = repetir('registrarCompraUsdt', { tipo: 'compra', fecha: '2026-12-12', cuenta_id: env.e, wallet_id: env.w, usdt: 33.33, cop: 120001, tercero: 'VENDEDOR', nota: 'n' }, ultimo(env.w));
  assert.deepEqual([c.tipo, c.fecha, c.cuenta_id, c.wallet_id, c.usdt, c.cop, c.tercero, c.nota, c.gmf], ['compra', '2026-12-12', env.e, env.w, 33.33, 120001, 'VENDEDOR', 'n', false]);
  const s = repetir('registrarMovimiento', { cuenta_id: env.b, tipo: 'retiro', fecha: '2026-12-11', monto: 90000, nota: 'Presté plata', gmf: false }, ultimo(env.b));
  assert.equal(s.gmf, false, 'si no pagó 4x1000, corregido tampoco');
  const cien = env.ok('registrarMovimiento', { cuenta_id: env.b, tipo: 'retiro', monto: 100, nota: 'Eran 100.000' }).id;
  assert.equal(env.ok('anularMovimiento', { id: cien, motivo: 'x' }).datos.gmf, null, '100 pesos no alcanzan a pagarlo: al corregir lo decide la cuenta');
  // un 4x1000 que se quita no se vuelve a registrar a mano
  env.ok('registrarMovimiento', { cuenta_id: env.b, tipo: 'retiro', monto: 1000000, nota: 'x' });
  assert.equal(env.ok('anularMovimiento', { id: env.ok('getMovimientos', { tipo: 'gmf' }).movimientos[0].id, motivo: 'no lo cobraron' }).datos, null);
});

test('la tarifa del 4x1000 es la de los parámetros', () => {
  const env = conSaldos();
  assert.equal(env.ok('listarCuentas', {}).gmf_4x1000, 0.004);
  env.fijarParametro('gmf_4x1000', 0.002);
  assert.equal(env.ok('listarCuentas', {}).gmf_4x1000, 0.002);
  env.ok('registrarMovimiento', { cuenta_id: env.b, tipo: 'retiro', monto: 1000000, nota: 'x' });
  assert.equal(env.saldo('Bancolombia'), 8998000); // 10.000.000 − 1.000.000 − 2.000
});

test('conciliar una cuenta sin saldo inicial: el ajuste advierte que lo que falta es ese saldo', () => {
  const env = base(), b = env.cuenta('Bancolombia'), d = { cuenta_id: b, fecha: '2026-12-20', saldo_banco: 8500000, movimientos: [], ajustar: true };
  const r = env.api('conciliar', d, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_diferencia']);
  assert.match(r.error, /Bancolombia no tiene saldo inicial\. Lo normal es ponerlo primero en Medios de pago/);
  assert.equal(env.filas('conciliaciones').length, 0);
});

test('permisos: el asistente no entra a nada de Bancos y en los medios de pago no ve saldos', () => {
  const env = conSaldos();
  const acciones = Object.keys(env.ctx.accionesBancos_());
  assert.equal(acciones.length, 14);
  for (const a of acciones) {
    const r = env.api(a, { cuenta_id: env.b, id: env.b, tipo: 'ingreso', monto: 1000, nota: 'x', fecha: '2026-12-20', saldo_banco: 0 }, env.asis);
    assert.equal(r.code, 'FORBIDDEN', a);
    assert.doesNotMatch(r.error, /\d/, a);
  }
  assert.deepEqual(Object.keys(env.ok('mediosPago', {}, env.asis)[0]).sort(), ['medio_id', 'moneda', 'nombre', 'tipo']);
  assert.equal(env.filas('movimientos_caja').length, 0);
});

test('un guardado repetido no se duplica y todo queda en la bitácora', () => {
  const env = conSaldos(), d = { cuenta_id: env.b, tipo: 'ingreso', monto: 1000, nota: 'aporte' };
  const a = env.api('registrarMovimiento', d, env.admin, 'op-1'), b = env.api('registrarMovimiento', d, env.admin, 'op-1');
  assert.deepEqual([a.ok, b.repetida, b.data.id], [true, true, a.data.id]);
  assert.equal(env.saldo('Bancolombia'), 10001000);
  env.ok('anularMovimiento', { id: a.data.id, motivo: 'era una prueba' });
  const bit = env.filas('bitacora').filter((x) => x.ref_id === a.data.id);
  assert.deepEqual(bit.map((x) => x.accion), ['registrarMovimiento', 'anularMovimiento']);
  assert.match(bit[1].despues_json, /era una prueba/);
});

test('una hoja que ya tenía conciliaciones recibe la columna "anulada" sin perder nada', () => {
  const env = conSaldos(), h = env.hoja('conciliaciones');
  h.datos = [h.datos[0].filter((c) => c !== 'anulada'), ['CL-000001', '2026-12-04', env.b, 10000000, 10000000, 0, '', '', 'admin@ejemplo.com', '', '2026-12-04 10:00']];
  env.fijarParametro('version_esquema', '');
  env.cache.delete('esquema');
  assert.equal(env.una('Bancolombia').ultima_conciliacion.fecha, '2026-12-04');
  assert.equal(h.datos[0].slice(-1)[0], 'anulada');
  env.ok('anularConciliacion', { id: 'CL-000001' });
  assert.equal(env.una('Bancolombia').ultima_conciliacion, null);
});
