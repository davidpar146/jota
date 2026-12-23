'use strict';
/** Devolverle a un cliente la plata que tiene a favor, anular esa devolución y cómo se ve en cada pantalla. Datos ficticios; hoy = 2026-12-20, tasa de hoy = 3.700. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const T = 'TE-000001', DOS = 'TE-000004';
const pagar = (env, d) => env.ok('registrarAbono', Object.assign({ cliente_id: T, medio_id: env.cuenta('Efectivo'), confirmar_excedente: true }, d));
const devolver = (env, d, sesion) => env.ok('devolverAFavor', Object.assign({ cliente_id: T, cuenta_id: env.cuenta('Efectivo') }, d), sesion);
/** Lo que respondió un error: 'CODIGO: texto'. */
const error = (env, accion, d, sesion) => { const r = env.api(accion, d, sesion || env.admin); assert.equal(r.ok, false, accion + ' debía fallar'); return r.code + ': ' + r.error; };
const noDevuelve = (env, d) => error(env, 'devolverAFavor', Object.assign({ cliente_id: T, cuenta_id: env.cuenta('Efectivo') }, d));
const aFavor = (env, id) => env.ok('getTercero', { id: id || T }).a_favor;
/** De qué abonos salió: 'AB-000001:600000 AB-000002:100000' */
const partes = (d) => d.abonos.map((a) => `${a.abono_id}:${a.monto_cop}`).join(' ');
/** Todo lo guardado que tiene que ver con plata, para comprobar que un rechazo no deja nada. */
const huella = (env) => JSON.stringify(['abonos', 'aplicacion_abonos', 'devoluciones', 'movimientos_caja', 'gastos', 'ventas', 'bitacora'].map((t) => env.filas(t)));

/** Compró y pagó dos equipos de contado el 5-dic (3.300.000 en Bancolombia); el 20 devolvió uno: le quedan 1.100.000 a favor. */
function devolvioEquipo() {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { fecha: '2026-12-05', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 3300000 }] });
  env.v = env.ok('devolverEquipoVenta', { venta_id: 'VE-000001', linea_id: env.filas('venta_lineas')[0].id, motivo: 'no le gustó' });
  assert.equal(env.v.a_favor_cliente, 1100000);
  return env;
}

test('devolver lo de un equipo que ya había pagado: sale de la cuenta con su 4x1000 y queda dicho de qué abono salió', () => {
  const env = devolvioEquipo(), banco = env.cuenta('Bancolombia');
  const d = devolver(env, { cuenta_id: banco, monto: 1100000, nota: '  transferencia  ' });
  assert.deepEqual(d, {
    id: 'DV-000001', fecha: '2026-12-20', cliente_id: T, cliente: 'CLIENTE UNO', medio_id: banco, medio: 'Bancolombia', moneda: 'COP', monto_moneda: 1100000, tasa: '', monto_cop: 1100000,
    nota: 'transferencia', usuario: 'Administrador', anulada: false, anulada_motivo: '', creado: '2026-12-20 10:00',
    abonos: [{ abono_id: 'AB-000001', fecha: '2026-12-05', medio: 'Bancolombia', monto_cop: 1100000 }], saldo_cliente: 0, a_favor_cliente: 0, aviso: ''
  });
  assert.equal(env.saldo('Bancolombia'), 3300000 - 1100000 - 4400, 'sale lo devuelto y su 4x1000');
  delete d.aviso;
  assert.deepEqual(env.ok('getDevolucion', { id: d.id }), d, 'consultarla da lo mismo');
  // en la hoja: una fila sin factura, con la devolución, sin ganancia cobrada; la factura sigue pagada por lo suyo
  const fila = env.filas('aplicacion_abonos').find((a) => a.devolucion_id === d.id);
  assert.deepEqual([fila.abono_id, fila.venta_id, fila.monto_cop, fila.utilidad_realizada], ['AB-000001', '', 1100000, '']);
  assert.deepEqual([env.fila('ventas', 'VE-000001').estado, env.fila('ventas', 'VE-000001').total_cop, env.fila('ventas', 'VE-000001').saldo], ['pagada', 2200000, 0]);
  const b = env.ok('getBitacora', {})[0];
  assert.equal(b.accion_texto + ' · ' + b.sobre, 'Le devolvió plata a un cliente · CLIENTE UNO');
  assert.match(JSON.stringify(b.detalle), /Salió de.*Bancolombia.*De lo que pagó.*abono del 5-dic-2026: \$1\.100\.000/);
  assert.equal(env.filas('notificaciones').length, 0, 'si lo hace el administrador no hay aviso');
});

test('todo o por partes, gastando primero el abono más viejo, y nunca más de lo que tiene', () => {
  const env = base();
  assert.equal(noDevuelve(env, { monto: 1000 }), 'VALIDATION: CLIENTE UNO no tiene plata a favor para devolverle.');
  pagar(env, { monto: 300000, fecha: '2026-12-10' }); pagar(env, { monto: 500000, fecha: '2026-12-03' });
  const antes = huella(env);
  assert.equal(noDevuelve(env, { monto: 800001 }), 'VALIDATION: CLIENTE UNO tiene $800.000 a favor y usted escribió $800.001. No se le puede devolver más de lo que tiene.');
  [0, -5, 'abc', '', undefined, 1e13].forEach((monto) => assert.match(noDevuelve(env, { monto }), /^VALIDATION: /, String(monto)));
  assert.match(noDevuelve(env, { monto: 1000, cuenta_id: 'CU-999999' }), /^(VALIDATION|NOT_FOUND): /);
  assert.match(noDevuelve(env, { monto: 1000, cliente_id: 'TE-999999' }), /^(VALIDATION|NOT_FOUND): /);
  assert.equal(huella(env), antes, 'lo que no se pudo no dejó nada');

  const a = devolver(env, { monto: 600000 });
  assert.equal(partes(a), 'AB-000002:500000 AB-000001:100000', 'primero el del 3-dic, aunque se registró después');
  assert.equal(a.a_favor_cliente, 200000);
  assert.equal(noDevuelve(env, { monto: 200001 }).includes('tiene $200.000 a favor'), true);
  assert.equal(partes(devolver(env, { monto: 200000 })), 'AB-000001:200000');
  assert.equal(noDevuelve(env, { monto: 1 }), 'VALIDATION: CLIENTE UNO no tiene plata a favor para devolverle.');
  assert.equal(env.saldo('Efectivo'), 0, 'entraron 800.000 y salieron 800.000; el efectivo no paga 4x1000');
  // lo devuelto ya no paga facturas
  env.ok('crearVenta', { cliente_id: T, tipo: 'credito', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 1100000 }], pagos: [] });
  assert.equal(env.fila('ventas', 'VE-000001').saldo, 1100000);
});

test('en USDT: con diferencias de la tasa de menos de $1.000 se cuadra; si es más, no deja', () => {
  const env = base(), wallet = env.cuenta('Wallet USDT'), usdt = (monto, tasa) => ({ cuenta_id: wallet, monto, tasa });
  pagar(env, { monto: 1000000 });
  assert.equal(noDevuelve(env, usdt(271, 3700)), 'VALIDATION: CLIENTE UNO tiene $1.000.000 a favor y 271 USDT a $3.700 son $1.002.700. No se le puede devolver más de lo que tiene.');
  assert.match(noDevuelve(env, usdt(270.27, 3)), /^VALIDATION: .*tasa/i);

  for (const [monto, son] of [[270.27, 999999], [270.28, 1000036], [270.1, 999370]]) { // falta $1, sobran $36, faltan $630
    assert.equal(Math.round(monto * 3700), son);
    const d = devolver(env, usdt(monto, 3700));
    assert.deepEqual([d.moneda, d.monto_moneda, d.tasa, d.monto_cop, d.a_favor_cliente], ['USDT', monto, 3700, 1000000, 0], monto + ' USDT');
    assert.equal(env.saldo('Wallet USDT'), -monto, 'de la cuenta sale lo que se escribió');
    env.ok('anularDevolucion', { id: d.id, motivo: 'prueba' });
    assert.equal(env.saldo('Wallet USDT'), 0);
  }
  assert.match(noDevuelve(env, usdt(286, 3500)), /286 USDT a \$3\.500 son \$1\.001\.000\. No se le puede devolver más/, 'sobran $1.000 justos: ya no se cuadra');
  const parte = devolver(env, usdt(270, 3700));
  assert.deepEqual([parte.monto_cop, parte.a_favor_cliente], [999000, 1000], 'si queda a favor $1.000 o más, no se cuadra');
  assert.equal(env.filas('gastos').length, 0, 'en USDT no hay 4x1000');
});

test('fechas: ni en el futuro ni antes de que el cliente pagara esa plata; antes del saldo inicial avisa que la caja no cambia', () => {
  const env = base(), ef = env.cuenta('Efectivo');
  pagar(env, { monto: 300000, fecha: '2026-12-03' }); pagar(env, { monto: 500000, fecha: '2026-12-10' });
  assert.match(noDevuelve(env, { monto: 100000, fecha: '2026-12-21' }), /^VALIDATION: /);
  assert.equal(noDevuelve(env, { monto: 100000, fecha: '2026-12-02' }), 'VALIDATION: La fecha de la devolución no puede ser anterior al 3-dic-2026: ese día pagó CLIENTE UNO la plata que se le devuelve.');
  assert.equal(noDevuelve(env, { monto: 300001, fecha: '2026-12-09' }), 'VALIDATION: La fecha de la devolución no puede ser anterior al 10-dic-2026: ese día pagó CLIENTE UNO la plata que se le devuelve.');
  assert.equal(devolver(env, { monto: 100000, fecha: '2026-12-04' }).fecha, '2026-12-04');
  assert.equal(env.filas('movimientos_caja').find((m) => m.tipo === 'devolucion_cliente').fecha, '2026-12-04');

  env.ok('guardarSaldosIniciales', { fecha: '2026-12-08', saldos: [{ cuenta_id: ef, saldo: 1000000 }] });
  const d = devolver(env, { monto: 200000, fecha: '2026-12-05' });
  assert.equal(d.caja_desde, '2026-12-08');
  assert.match(d.aviso, /8-dic-2026/);
  assert.equal(env.saldo('Efectivo'), 1000000 + 500000, 'esa salida es de antes: no se resta otra vez');
  assert.match(devolver(env, { cuenta_id: env.cuenta('Bancolombia'), monto: 100000 }).aviso, /Bancolombia.*negativo|negativo.*Bancolombia/i, 'si la cuenta no tiene con qué, avisa');
});

test('si el cliente también debe, pregunta antes de sacar la plata', () => {
  const env = base(); // cargado de antes: debe 900.000 y tiene un pago sin aplicar
  env.sembrar('ventas', [{ id: 'VE-000001', numero: '501', fecha: '2026-11-05', cliente_id: T, tipo: 'credito', total_cop: 900000, saldo: 900000, estado: 'abierta' }]);
  env.sembrar('abonos', [{ id: 'AB-000001', fecha: '2026-11-10', tercero_id: T, moneda: 'COP', monto_moneda: 400000, monto_cop: 400000, usuario: 'migracion', anulado: false }]);
  env.fijarParametro('contador_VE', 1); env.fijarParametro('contador_AB', 1); env.ctx.reiniciarCache_();
  const datos = { cliente_id: T, cuenta_id: env.cuenta('Efectivo'), monto: 400000 }, r = env.api('devolverAFavor', datos, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_debe']);
  assert.match(r.error, /^CLIENTE UNO también debe \$900\.000\. Lo que tiene a favor sirve para pagar eso, sin sacar plata\.\n¿Devolverle la plata de todas formas\?$/);
  assert.equal(env.filas('devoluciones').length, 0);
  const d = env.ok('devolverAFavor', Object.assign({ confirmar_debe: true }, datos));
  assert.deepEqual([d.saldo_cliente, d.a_favor_cliente, d.abonos[0].medio], [900000, 0, 'Antes de esta app']);
});

test('anular la devolución: vuelve la plata con su 4x1000 y el cliente la tiene otra vez a favor', () => {
  const env = devolvioEquipo(), banco = env.cuenta('Bancolombia'), d = devolver(env, { cuenta_id: banco, monto: 600000 });
  assert.equal(aFavor(env), 500000);
  assert.equal(error(env, 'anularDevolucion', { id: d.id, motivo: '  ' }), 'VALIDATION: Escriba el motivo de la anulación.');
  assert.match(error(env, 'anularDevolucion', { id: 'DV-999999', motivo: 'x' }), /No existe la devolución/);
  const x = env.ok('anularDevolucion', { id: d.id, motivo: 'era de otra cuenta' });
  assert.deepEqual([x.anulada, x.anulada_motivo, x.abonos, x.aplicado, x.a_favor_cliente], [true, 'era de otra cuenta', [], [], 1100000]);
  assert.equal(env.saldo('Bancolombia'), 3300000);
  assert.equal(env.filas('gastos').filter((g) => g.anulado !== true).length, 0, 'el 4x1000 también se va de los gastos');
  assert.equal(env.fila('devoluciones', d.id).anulada, true, 'nada se borra');
  assert.equal(error(env, 'anularDevolucion', { id: d.id, motivo: 'otra vez' }), 'VALIDATION: Esa devolución ya estaba anulada (era de otra cuenta).');
  assert.deepEqual(env.ok('getAbono', { id: 'AB-000001' }).devuelto, undefined, 'el abono ya no dice que se devolvió');
  assert.equal(env.ok('getBitacora', {})[0].accion_texto, 'Anuló una devolución de plata');
});

test('si después de devolverle quedó debiendo, al anular la devolución esa plata paga lo más viejo', () => {
  const env = devolvioEquipo(), d = devolver(env, { monto: 1100000 });
  env.ok('crearVenta', { cliente_id: T, tipo: 'credito', lineas: [{ equipo_id: 'EQ-000003', precio_cop: 3300000 }], pagos: [] });
  const x = env.ok('anularDevolucion', { id: d.id, motivo: 'no se la llevó' });
  assert.deepEqual(x.aplicado, [{ venta_id: 'VE-000002', numero: '0002', fecha: '2026-12-20', monto_cop: 1100000, saldo: 2200000 }]);
  assert.deepEqual([x.saldo_cliente, x.a_favor_cliente], [2200000, 0]);
  assert.match(JSON.stringify(env.ok('getBitacora', {})[0].detalle), /factura 0002: \$1\.100\.000/);
});

test('ya conciliada con el banco: pregunta antes de anularla', () => {
  const env = devolvioEquipo(), banco = env.cuenta('Bancolombia');
  env.ok('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: banco, saldo: 0 }] });
  const d = devolver(env, { cuenta_id: banco, monto: 1100000 }), l = env.ok('getConciliacion', { cuenta_id: banco, fecha: '2026-12-20' });
  env.ok('conciliar', { cuenta_id: banco, fecha: '2026-12-20', saldo_banco: l.saldo_sistema, movimientos: l.pendientes.map((m) => m.id) });
  const r = env.api('anularDevolucion', { id: d.id, motivo: 'x' }, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_conciliado']);
  assert.match(r.error, /^Esta devolución ya está conciliada con el extracto del banco\./);
  assert.equal(env.ok('anularDevolucion', { id: d.id, motivo: 'x', confirmar_conciliado: true }).anulada, true);
});

test('el pago del que ya se devolvió plata no se anula ni pasa a otro cliente sin anular antes la devolución', () => {
  const env = devolvioEquipo(), d = devolver(env, { monto: 600000 });
  const texto = 'VALIDATION: Del abono de $3.300.000 del 5-dic-2026 ya se le devolvieron $600.000 a CLIENTE UNO (el 20-dic-2026). Primero anule esa devolución, en Cartera › Abonos, y después vuelva a intentarlo.', antes = huella(env);
  assert.equal(error(env, 'anularAbono', { id: 'AB-000001', motivo: 'x' }), texto);
  assert.equal(error(env, 'anularVenta', { id: 'VE-000001', motivo: 'x', anular_pagos: true }), texto, 'anular la factura con sus pagos');
  assert.equal(error(env, 'editarVenta', { id: 'VE-000001', cliente_id: DOS }), texto, 'cambiarle el cliente a la factura');
  assert.equal(huella(env), antes);
  // lo que no mueve ese pago sí se puede
  assert.equal(env.ok('editarVenta', { id: 'VE-000001', observacion: 'con estuche' }).observacion, 'con estuche');
  env.ok('anularDevolucion', { id: d.id, motivo: 'prueba' });
  assert.equal(env.ok('editarVenta', { id: 'VE-000001', cliente_id: DOS }).cliente_id, DOS, 'anulada la devolución, el pago pasa con la factura');
  assert.deepEqual([aFavor(env), aFavor(env, DOS)], [0, 1100000]);
  assert.equal(env.ok('anularVenta', { id: 'VE-000001', motivo: 'x', anular_pagos: true }).estado, 'anulada');
});

test('corregir la fecha de la factura no deja el pago después de lo que ya se devolvió de él', () => {
  const env = devolvioEquipo(), d = devolver(env, { monto: 600000, fecha: '2026-12-10' }), antes = huella(env);
  const texto = 'VALIDATION: El 10-dic-2026 ya se le devolvió al cliente plata de lo que pagó con esta factura: no puede quedar con una fecha posterior. Si esa es la fecha correcta, primero anule la devolución, en Cartera › Abonos.';
  assert.equal(error(env, 'editarVenta', { id: 'VE-000001', fecha: '2026-12-15' }), texto);
  assert.equal(huella(env), antes);
  // hasta ese mismo día sí, y el pago se va con ella
  assert.equal(env.ok('editarVenta', { id: 'VE-000001', fecha: '2026-12-10' }).fecha, '2026-12-10');
  assert.equal(env.fila('abonos', 'AB-000001').fecha, '2026-12-10');
  assert.deepEqual(env.ok('getEstadoCuenta', { cliente_id: T }).movimientos.map((m) => m.tipo + ' ' + m.saldo), ['factura 2200000', 'abono -1100000', 'devolucion -500000']);
  env.ok('anularDevolucion', { id: d.id, motivo: 'prueba' });
  assert.equal(env.ok('editarVenta', { id: 'VE-000001', fecha: '2026-12-15' }).fecha, '2026-12-15');
});

test('lo que pagó antes de esta app puede no tener fecha: se devuelve igual y los textos lo dicen bien', () => {
  const env = base();
  env.sembrar('abonos', [{ id: 'AB-000001', fecha: '', tercero_id: T, moneda: 'COP', monto_moneda: 400000, monto_cop: 400000, usuario: 'migracion', anulado: false }]);
  env.fijarParametro('contador_AB', 1); env.ctx.reiniciarCache_();
  assert.deepEqual(devolver(env, { monto: 400000 }).abonos, [{ abono_id: 'AB-000001', fecha: '', medio: 'Antes de esta app', monto_cop: 400000 }]);
  assert.match(env.ok('getBitacora', {})[0].detalle, /De lo que pagó: abono sin fecha: \$400\.000/);
  assert.match(error(env, 'anularAbono', { id: 'AB-000001', motivo: 'x' }), /^VALIDATION: Del abono de \$400\.000 \(sin fecha\) ya se le devolvieron \$400\.000 a CLIENTE UNO \(el 20-dic-2026\)\./);
});

test('anular una factura dejando el pago a favor sí se puede aunque ya se haya devuelto una parte', () => {
  const env = devolvioEquipo();
  devolver(env, { monto: 600000 });
  assert.equal(env.ok('getVenta', { id: 'VE-000001' }).pagos_devueltos, 600000);
  env.ok('anularVenta', { id: 'VE-000001', motivo: 'devolvió también el otro', anular_pagos: false });
  assert.equal(aFavor(env), 500000 + 2200000);
  assert.equal(partes(devolver(env, { monto: 2700000 })), 'AB-000001:2700000');
});

test('el mismo envío repetido (se cortó la red) no devuelve dos veces', () => {
  const env = devolvioEquipo(), datos = { cliente_id: T, cuenta_id: env.cuenta('Efectivo'), monto: 500000 };
  const a = env.api('devolverAFavor', datos, env.admin, 'op-1'), b = env.api('devolverAFavor', datos, env.admin, 'op-1');
  assert.deepEqual([a.ok, b.ok, b.repetida], [true, true, true]);
  assert.deepEqual([env.filas('devoluciones').length, aFavor(env)], [1, 600000]);
});

test('estado de cuenta: la devolución resta de lo que tenía a favor y el último saldo cuadra, en la pantalla y en el documento', () => {
  const env = devolvioEquipo();
  pagar(env, { medio_id: env.cuenta('Wallet USDT'), monto: 100, tasa: 3700, fecha: '2026-12-20' });
  devolver(env, { cuenta_id: env.cuenta('Wallet USDT'), monto: 200, tasa: 3700 });
  for (const accion of ['getEstadoCuenta', 'datosEstadoCuenta']) {
    const e = env.ok(accion, { cliente_id: T }), m = e.movimientos, u = m[m.length - 1];
    assert.deepEqual(m.map((x) => x.tipo), ['factura', 'abono', 'abono', 'devolucion'], accion + ': lo devuelto va después de lo que pagó ese día');
    assert.deepEqual([u.cargo, u.abono, u.saldo], [0, -740000, -730000], accion);
    assert.match(u.detalle, /Wallet USDT.*200 USDT a \$ ?3\.700/, accion);
    assert.equal(u.saldo, e.saldo - e.a_favor, accion);
  }
  assert.equal(env.ok('getEstadoCuenta', { cliente_id: T }).movimientos[3].ref_id, 'DV-000001');
  const d = env.ok('getEstadoCuenta', { cliente_id: T, desde: '2026-12-21', hasta: '2026-12-31' });
  assert.equal(d.saldo_anterior, -730000, 'también cuenta en el saldo anterior');
});

test('el abono y su recibo dicen cuánto se devolvió, y todo suma lo que pagó', () => {
  const env = devolvioEquipo();
  assert.deepEqual(env.ok('datosRecibo', { abono_id: 'AB-000001' }).devuelto, []);
  devolver(env, { monto: 400000 }); env.reloj('2026-12-22T10:00:00-05:00'); devolver(env, { cuenta_id: env.cuenta('Bancolombia'), monto: 500000 });
  const a = env.ok('getAbono', { id: 'AB-000001' }), r = env.ok('datosRecibo', { abono_id: 'AB-000001' });
  assert.deepEqual(a.devuelto, [{ devolucion_id: 'DV-000001', fecha: '2026-12-20', medio: 'Efectivo', monto_cop: 400000 }, { devolucion_id: 'DV-000002', fecha: '2026-12-22', medio: 'Bancolombia', monto_cop: 500000 }]);
  assert.deepEqual([a.monto_cop, a.aplicado[0].monto_cop, a.sin_aplicar], [3300000, 2200000, 200000]);
  assert.deepEqual(r.devuelto, [{ fecha: '2026-12-20', monto_cop: 400000 }, { fecha: '2026-12-22', monto_cop: 500000 }]);
  assert.deepEqual([r.sin_aplicar, r.a_favor], [200000, 200000]);
  assert.match(error(env, 'anularAbono', { id: 'AB-000001', motivo: 'x' }), /ya se le devolvieron \$900\.000 a CLIENTE UNO/);
});

test('lista de abonos: lo recibido no cambia, lo devuelto va aparte y sigue los mismos filtros', () => {
  const env = devolvioEquipo();
  pagar(env, { cliente_id: DOS, monto: 250000, fecha: '2026-12-08' });
  const uno = devolver(env, { cuenta_id: env.cuenta('Bancolombia'), monto: 600000, nota: 'por transferencia' }), dos = devolver(env, { cliente_id: DOS, monto: 250000, fecha: '2026-12-09' });
  const lista = (d) => { const l = env.ok('listarAbonos', d || {}); return [l.devoluciones.map((x) => x.id).join(), l.devuelto_cop, l.total_cop].join(' '); };
  assert.equal(lista(), 'DV-000001,DV-000002 850000 3550000');
  assert.equal(lista({ cliente_id: DOS }), 'DV-000002 250000 250000');
  assert.equal(lista({ medio_id: env.cuenta('Bancolombia') }), 'DV-000001 600000 3300000');
  assert.equal(lista({ desde: '2026-12-20', hasta: '2026-12-20' }), 'DV-000001 600000 0');
  assert.equal(lista({ texto: 'transferencia' }), 'DV-000001 600000 0'); assert.equal(lista({ texto: 'devolucion' }), 'DV-000001,DV-000002 850000 0');
  assert.equal(lista({ soporte: 'pendiente' }), ' 0 3550000', 'una devolución no lleva soporte');
  assert.equal(env.ok('listarAbonos', {}).a_favor.map((x) => x.cliente + ' ' + x.a_favor).join(), 'CLIENTE UNO 500000');
  env.ok('anularDevolucion', { id: uno.id, motivo: 'x' });
  assert.equal(lista(), 'DV-000002 250000 3550000'); assert.equal(lista({ incluir_anulados: true }), 'DV-000001,DV-000002 250000 3550000', 'la anulada se ve si se pide, y no suma');
  assert.equal(dos.a_favor_cliente, 0);
});

test('ficha del cliente: últimas devoluciones; al unir dos clientes repetidos también pasan', () => {
  const env = devolvioEquipo(), d = devolver(env, { monto: 600000, nota: 'en el local' });
  assert.deepEqual(env.ok('getTercero', { id: T }).ultimas_devoluciones, [{ id: d.id, fecha: '2026-12-20', medio: 'Efectivo', moneda: 'COP', monto_moneda: 600000, tasa: '', monto_cop: 600000, nota: 'en el local' }]);
  assert.deepEqual(env.ok('getTercero', { id: DOS }).ultimas_devoluciones, []);
  env.ok('unirTerceros', { id: DOS, repetidos: [T], confirmar_unir: true });
  assert.equal(env.fila('devoluciones', d.id).tercero_id, DOS);
  const f = env.ok('getTercero', { id: DOS });
  assert.deepEqual([f.ultimas_devoluciones.length, f.a_favor], [1, 500000]);
  assert.equal(env.ok('getDevolucion', { id: d.id }).cliente, 'CLIENTE DOS');
  const e = env.ok('getEstadoCuenta', { cliente_id: DOS }), m = e.movimientos;
  assert.equal(m[m.length - 1].saldo, -500000);
});

test('bancos: dice a quién se le devolvió, se busca por su tipo y desde ahí no se anula; el 4x1000 dice de dónde viene', () => {
  const env = devolvioEquipo(), d = devolver(env, { cuenta_id: env.cuenta('Bancolombia'), monto: 600000 }), l = env.ok('getMovimientos', { tipo: 'devolucion_cliente' }).movimientos;
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].tipo_texto, l[0].detalle, l[0].monto, l[0].ref_tipo, l[0].ref_id, l[0].anulable], ['Devolución a cliente', 'Devolución a CLIENTE UNO', -600000, 'devoluciones', d.id, false]);
  assert.match(error(env, 'anularMovimiento', { id: l[0].id, motivo: 'x' }), /^VALIDATION: .*una devolución a un cliente.*Cartera › Abonos/);
  const g = env.ok('listarGastos', {}).gastos;
  assert.deepEqual(g.map((x) => [x.valor, x.viene_de].join(' ')), ['2400 De una devolución a un cliente "CLIENTE UNO" por $600.000'], 'lo devuelto no es un gasto; el 4x1000 sí');
});

test('resumen: no es gasto ni ingreso y la ganancia no cambia; el recaudo descuenta lo devuelto en la fecha en que salió', () => {
  const env = devolvioEquipo(), antes = env.ok('getResumen', { tipo: 'mes' });
  assert.deepEqual(antes.recaudo.devuelto_cop + ' ' + antes.recaudo.devoluciones, '0 0');
  devolver(env, { cuenta_id: env.cuenta('Bancolombia'), monto: 600000 }); devolver(env, { monto: 100000, fecha: '2026-12-10' });
  const r = env.ok('getResumen', { tipo: 'mes' }), x = r.recaudo;
  assert.deepEqual([x.total_cop, x.entro_cop, x.devuelto_cop, x.devoluciones], [2600000, 3300000, 700000, 2]);
  assert.deepEqual(x.por_medio.map((m) => m.medio + ' ' + m.monto_cop), ['Bancolombia 3300000'], 'por medio va lo que entró');
  assert.deepEqual([r.utilidad_realizada, r.utilidad_facturada, r.ventas.total_cop], [antes.utilidad_realizada, antes.utilidad_facturada, antes.ventas.total_cop]);
  assert.equal(r.gastos.total_cop, antes.gastos.total_cop + 2400, 'solo el 4x1000 es gasto');
  assert.equal(r.serie.reduce((s, t) => s + t.recaudo_cop, 0), 2600000, 'la gráfica suma lo mismo');
  const dia = env.ok('getResumen', { tipo: 'periodo', desde: '2026-12-20', hasta: '2026-12-20' }).recaudo;
  assert.deepEqual([dia.total_cop, dia.entro_cop, dia.devuelto_cop], [-600000, 0, 600000], 'un día en que solo se devolvió');
  assert.equal(r.hoy.patrimonio_cop, antes.hoy.patrimonio_cop - 2400, 'sale plata de la caja, pero se debe eso menos al cliente');
  const n = env.ok('getInicio', {}).negocio;
  assert.deepEqual([n.mes.recaudo_cop, n.mes.devuelto_cop, n.hoy.recaudo_cop, n.hoy.devuelto_cop], [2600000, 700000, -600000, 600000]);
});

test('copia completa: las devoluciones tienen su hoja y los abonos dicen cuánto se devolvió de cada uno', () => {
  const env = devolvioEquipo();
  devolver(env, { monto: 600000, nota: 'en el local' });
  const hojas = env.ok('exportarTodo', {}).hojas, hoja = (n) => { const h = hojas.find((x) => x.nombre === n); return h.filas.map((f) => Object.fromEntries(h.encabezados.map((e, i) => [e, f[i]]))); };
  const d = hoja('Devoluciones a clientes');
  assert.equal(d.length, 1);
  assert.deepEqual(['Fecha', 'Cliente', 'Cuenta', 'Valor (pesos)', 'Nota', 'Anulada'].map((k) => d[0][k]), ['2026-12-20', 'CLIENTE UNO', 'Efectivo', 600000, 'en el local', 'No']);
  assert.deepEqual(hoja('Abonos por factura').filter((f) => !f.Factura).map((f) => [f['Valor (pesos)'], f['Devolución al cliente']]), [[600000, '2026-12-20']], 'la fila que no es de una factura dice qué fue');
  assert.equal(hoja('Bancos y caja').filter((f) => f.Tipo === 'Devolución a cliente').length, 1);
});

test('una hoja que ya estaba instalada recibe sola la pestaña y la columna nuevas, sin perder nada', () => {
  const env = devolvioEquipo(), ap = env.hoja('aplicacion_abonos'), n = ap.datos[0].length - 1;
  assert.equal(ap.datos[0][n], 'devolucion_id', 'la columna nueva va al final');
  ap.datos = ap.datos.map((f) => f.slice(0, n));
  env.libro.hojas = env.libro.hojas.filter((h) => h.nombre !== 'devoluciones');
  env.fijarParametro('version_esquema', 'la de antes'); env.cache.delete('esquema');
  assert.equal(aFavor(env), 1100000);
  assert.equal(partes(devolver(env, { monto: 600000 })), 'AB-000001:600000');
  assert.deepEqual([env.filas('devoluciones').length, env.filas('aplicacion_abonos').filter((a) => a.devolucion_id === 'DV-000001').length, aFavor(env)], [1, 1, 500000]);
});

test('el asistente la ve en la cuenta del cliente, pero no puede hacerla ni anularla', () => {
  const env = devolvioEquipo(), d = devolver(env, { cuenta_id: env.cuenta('Bancolombia'), monto: 600000 }), NO = 'FORBIDDEN: Su usuario no tiene permiso para esta acción.';
  assert.equal(error(env, 'devolverAFavor', { cliente_id: T, cuenta_id: env.cuenta('Efectivo'), monto: 1000 }, env.asis), NO);
  assert.equal(error(env, 'anularDevolucion', { id: d.id, motivo: 'x' }, env.asis), NO);
  const x = env.ok('getDevolucion', { id: d.id }, env.asis);
  assert.deepEqual([x.medio, x.monto_cop, x.abonos[0].monto_cop, x.a_favor_cliente], ['Bancolombia', 600000, 600000, 500000]);
  assert.equal(/cuenta_id|caja_desde|aviso|gmf|2400|2\.400/.test(JSON.stringify([x, env.ok('listarAbonos', {}, env.asis), env.ok('getEstadoCuenta', { cliente_id: T }, env.asis), env.ok('getTercero', { id: T }, env.asis)])), false);
});
