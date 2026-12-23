'use strict';
/** Abonos, su reparto entre facturas y estado de cuenta. Datos ficticios; hoy = 2026-12-20, tasa de hoy = 3.700. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { base, ADMIN, ASISTENTE } = require('./base');

const T = 'TE-000001', DOS = 'TE-000004';

/** Cliente UNO con tres facturas a crédito: 1.100.000 (1-dic), 2.200.000 (5-dic) y 3.300.000 (10-dic) = 6.600.000. */
function tres() {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-01' });
  env.venta(T, [['EQ-000002', 2200000]], { fecha: '2026-12-05' });
  env.venta(T, [['EQ-000003', 3300000]], { fecha: '2026-12-10' });
  return env;
}
/** Lo que debe cada factura, en orden: '0001:1100000 0002:2200000' */
const debe = (env) => env.filas('ventas').map((v) => `${v.numero}:${v.saldo}`).join(' ');
/** A qué se aplicó: '0001:1100000 0002:400000' */
const reparto = (a) => a.aplicado.map((x) => `${x.numero}:${x.monto_cop}`).join(' ');
const pagar = (env, d, sesion) => env.ok('registrarAbono', Object.assign({ cliente_id: T, medio_id: env.cuenta('Efectivo') }, d), sesion);
const claves = (x, out = new Set()) => {
  if (Array.isArray(x)) x.forEach((y) => claves(y, out));
  else if (x && typeof x === 'object') Object.keys(x).forEach((k) => { out.add(k); claves(x[k], out); });
  return out;
};
/** Facturas de antes de la app, sin equipos: [numero, total, saldo, fecha?] → VE-000001… Abonos cargados de antes, sin cuenta: [monto, [factura, aplicado]?] → AB-000001… */
function viejas(env, facturas, abonos) {
  env.sembrar('ventas', facturas.map(([numero, total_cop, saldo, fecha], i) => ({ id: 'VE-00000' + (i + 1), numero, fecha: fecha === undefined ? '2026-10-01' : fecha, cliente_id: T, tipo: 'credito', total_cop, saldo, estado: saldo ? 'abierta' : 'pagada' })));
  (abonos || []).forEach(([monto, ap], i) => {
    env.sembrar('abonos', [{ id: 'AB-00000' + (i + 1), fecha: '2026-10-10', tercero_id: T, moneda: 'COP', monto_moneda: monto, monto_cop: monto, usuario: 'migracion', anulado: false }]);
    if (ap) env.sembrar('aplicacion_abonos', [{ id: 'AP-00000' + (i + 1), abono_id: 'AB-00000' + (i + 1), venta_id: 'VE-00000' + ap[0], monto_cop: ap[1], anulada: false }]);
  });
  env.fijarParametro('contador_VE', facturas.length); env.fijarParametro('contador_AB', (abonos || []).length); env.fijarParametro('contador_AP', (abonos || []).length);
  env.ctx.reiniciarCache_();
  return env;
}
/** El estado de cuenta siempre cierra: el último saldo de los movimientos (o el anterior, si no hay) es lo que debe menos lo que tiene a favor. */
function cierra(env, d, que) {
  const e = env.ok('getEstadoCuenta', Object.assign({ cliente_id: T }, d)), u = e.movimientos[e.movimientos.length - 1];
  assert.equal(u ? u.saldo : e.saldo_anterior, e.saldo - e.a_favor, que || 'el último saldo es lo que debe');
  return e;
}
const SENSIBLE = /^(costo|margen|utilidad|ganancia|perdida|minimo|diferencial|cuenta_id|valor_cop|saldo_inicial|caja_desde)/;
const sinSensibles = (x) => assert.deepEqual([...claves(x)].filter((k) => SENSIBLE.test(k)), []);

test('abono exacto: paga la factura, entra al banco y responde todo lo que promete el contrato', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05' });
  const a = env.ok('registrarAbono', { cliente_id: T, medio_id: env.cuenta('Bancolombia'), monto: 1100000, nota: '  consignó   en la sucursal ' });
  assert.deepEqual(a, {
    id: 'AB-000001', fecha: '2026-12-20', cliente_id: T, cliente: 'CLIENTE UNO', telefono: '573000000001', medio_id: env.cuenta('Bancolombia'), medio: 'Bancolombia',
    moneda: 'COP', monto_moneda: 1100000, tasa: '', monto_cop: 1100000, nota: 'consignó en la sucursal', usuario: 'Administrador', origen: 'abono',
    anulado: false, anulado_motivo: '', soporte_enviado: false, soporte_fecha: '', soporte_remision: false, venta_id: '', creado: '2026-12-20 10:00',
    aplicado: [{ venta_id: 'VE-000001', numero: '0001', fecha: '2026-12-05', monto_cop: 1100000, saldo: 0, total_cop: 1100000 }],
    sin_aplicar: 0, saldo_cliente: 0, a_favor_cliente: 0
  });
  assert.equal(env.fila('ventas', 'VE-000001').estado, 'pagada');
  assert.equal(env.saldo('Bancolombia'), 1100000, 'una entrada no paga 4x1000');
  assert.deepEqual(env.ok('getAbono', { id: a.id }), a, 'consultarlo da lo mismo');
  const b = env.filas('bitacora').find((x) => x.accion === 'registrarAbono');
  assert.match(b.despues_json, /factura 0001: \$1\.100\.000/);
  assert.equal(env.filas('notificaciones').length, 0, 'si lo hace el administrador no hay aviso');
});

test('parcial con fecha atrasada y luego el resto; no acepta fechas futuras ni valores raros', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05' });
  const a = pagar(env, { monto: 400000, fecha: '2026-12-08' });
  assert.equal([a.fecha, a.aplicado[0].saldo, a.saldo_cliente].join(), '2026-12-08,700000,700000');
  assert.equal(env.filas('movimientos_caja')[0].fecha, '2026-12-08', 'la caja lleva la fecha en que entró la plata');
  assert.equal(pagar(env, { monto: 700000 }).saldo_cliente, 0);
  const mal = (d) => env.api('registrarAbono', Object.assign({ cliente_id: T, medio_id: env.cuenta('Efectivo'), monto: 1000 }, d), env.admin);
  assert.match(mal({ fecha: '2026-12-21' }).error, /no puede ser futura/);
  assert.equal(mal({ fecha: 'ayer' }).code, 'VALIDATION');
  for (const monto of ['', 0, -5000, 'mil', null]) assert.match(mal({ monto }).error, /Escriba el valor del abono/, String(monto));
  assert.equal(mal({ medio_id: '' }).error, 'Falta indicar el medio de pago.');
  assert.equal(mal({ cliente_id: '' }).error, 'Falta indicar el cliente.');
  assert.equal(env.filas('abonos').length, 2, 'lo rechazado no deja nada');
});

test('un abono cruza tres facturas, de la más vieja a la más nueva', () => {
  const env = tres();
  // 4.000.000 = 1.100.000 + 2.200.000 + 700.000; a la tercera le quedan 3.300.000 − 700.000 = 2.600.000
  const a = pagar(env, { monto: 4000000 });
  assert.equal(reparto(a), '0001:1100000 0002:2200000 0003:700000');
  assert.equal(a.aplicado.map((x) => x.saldo).join(), '0,0,2600000');
  assert.equal([a.saldo_cliente, a.sin_aplicar, a.a_favor_cliente].join(), '2600000,0,0');
  const cartera = env.ok('getCartera', {}).find((c) => c.tercero_id === T);
  assert.equal([cartera.saldo, cartera.facturas.length].join(), '2600000,1');
});

test('una factura sin fecha es de antes de la app: se paga después de las viejas con fecha y antes que las de la app', () => {
  const env = base(), vieja = (id, numero, fecha, saldo) => ({ id, fecha, cliente_id: T, tipo: 'credito', total_cop: saldo, saldo, estado: 'abierta', numero });
  env.sembrar('ventas', [vieja('VE-000001', '90', '', 500000), vieja('VE-000002', '91', '2026-12-08', 300000), vieja('VE-000003', '92', '2026-11-20', 200000), { ...vieja('VE-000004', '93', '2026-12-09', 100000), cliente_id: 'TE-000002' }]);
  env.fijarParametro('contador_VE', 4);
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-10' });
  assert.equal(env.ok('getCartera', {}).find((c) => c.tercero_id === T).facturas.map((f) => f.numero).join(), '92,91,90,0001', 'cartera las trae en el orden en que se pagan');
  assert.equal(reparto(pagar(env, { monto: 1300000 })), '92:200000 91:300000 90:500000 0001:300000');
  // al ponerle la fecha toma su lugar
  env.ok('editarVenta', { id: 'VE-000001', fecha: '2026-11-01' });
  assert.equal(env.ok('getEstadoCuenta', { cliente_id: T }).facturas.map((f) => f.numero).join(), '0001');
});

test('lo que sobra queda a favor (la app pregunta antes) y se usa solo en la siguiente factura a crédito', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05' });
  const d = { cliente_id: T, medio_id: env.cuenta('Efectivo'), monto: 1500000, revisar: true };
  const r = env.api('registrarAbono', d, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_excedente');
  assert.match(r.error, /CLIENTE UNO debe \$1\.100\.000 y este abono es de \$1\.500\.000\. Los \$400\.000 que sobran quedan a su favor/);
  assert.equal(env.filas('abonos').length + env.filas('movimientos_caja').length, 0, 'mientras no confirme no se guarda nada');
  const a = env.ok('registrarAbono', Object.assign({ confirmar_excedente: true }, d));
  assert.equal([reparto(a), a.sin_aplicar, a.a_favor_cliente, a.saldo_cliente].join(), '0001:1100000,400000,400000,0');
  // factura nueva de 2.200.000 a crédito: usa los 400.000 y queda debiendo 1.800.000
  env.venta(T, [['EQ-000002', 2200000]], { fecha: '2026-12-20' });
  const b = env.ok('getAbono', { id: a.id });
  assert.equal([reparto(b), b.sin_aplicar, b.a_favor_cliente, b.saldo_cliente].join(), '0001:1100000 0002:400000,0,0,1800000');
});

test('cliente sin deuda: el abono queda a favor, aparece en la lista de saldos a favor y baja su próximo crédito', () => {
  const env = base();
  const d = { cliente_id: DOS, medio_id: env.cuenta('Bancolombia'), monto: 500000, revisar: true };
  assert.match(env.api('registrarAbono', d, env.admin).error, /CLIENTE DOS no debe nada\. Los \$500\.000 de este abono quedan a su favor/);
  const a = env.ok('registrarAbono', Object.assign({ confirmar_excedente: true }, d));
  assert.equal([a.aplicado.length, a.sin_aplicar, a.a_favor_cliente].join(), '0,500000,500000');
  assert.deepEqual(env.ok('listarAbonos', {}).a_favor, [{ cliente_id: DOS, cliente: 'CLIENTE DOS', telefono: '', a_favor: 500000 }]);
  assert.equal(env.ok('getEstadoCuenta', { cliente_id: DOS }).a_favor, 500000);
  env.venta(DOS, [['EQ-000001', 1100000]]); // 1.100.000 − 500.000 = 600.000
  assert.equal(debe(env), '0001:600000');
  assert.deepEqual(env.ok('listarAbonos', {}).a_favor, []);
});

test('USDT con decimales: la diferencia de redondeo de la tasa no deja una factura debiendo $360 ni $10 a favor', () => {
  const probar = (usdt, facturas) => {
    const env = base([1000000, 2000000]);
    facturas.forEach((f, i) => env.venta(T, [['EQ-00000' + (i + 1), f]], { fecha: '2026-12-0' + (i + 1) }));
    const a = pagar(env, { medio_id: env.cuenta('Wallet USDT'), monto: usdt });
    return { env, a, txt: [a.monto_cop, a.saldo_cliente, a.a_favor_cliente].join() };
  };
  const x = probar(297.3, [1100000]); // 297,30 × 3.700 = 1.100.010: sobran $10
  assert.equal(x.txt, '1100000,0,0');
  assert.equal([x.a.moneda, x.a.monto_moneda, x.a.tasa, x.env.saldo('Wallet USDT')].join(), 'USDT,297.3,3700,297.3', 'a la wallet entran los USDT exactos');
  assert.equal(probar(297.2, [1100000]).txt, '1100000,0,0', '297,20 × 3.700 = 1.099.640: faltan $360');
  assert.equal(probar(297, [1100000]).txt, '1098900,1100,0', 'faltan $1.100: eso ya no es redondeo, queda debiendo');
  assert.equal(probar(297.6, [1100000]).txt, '1101120,0,1120', 'sobran $1.120: quedan a favor');
  const y = probar(891.9, [1100000, 2200000]); // 891,90 × 3.700 = 3.300.030: las dos facturas exactas
  assert.equal(y.txt + ' ' + reparto(y.a), '3300000,0,0 0001:1100000 0002:2200000');
  const z = probar(100.26, [1100000]); // 100,26 × 3.700 = 370.962
  assert.equal(z.txt, '370962,729038,0', 'un abono parcial no se redondea');
});

test('USDT: usa la tasa que se escribe, rechaza una imposible y dos decimales como máximo', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05' });
  const w = env.cuenta('Wallet USDT');
  assert.match(env.api('registrarAbono', { cliente_id: T, medio_id: w, monto: 100, tasa: 300 }, env.admin).error, /La tasa debe estar entre/);
  const a = pagar(env, { medio_id: w, monto: 100.256, tasa: 3650 }); // 100,26 × 3.650 = 365.949
  assert.equal([a.monto_moneda, a.tasa, a.monto_cop, a.saldo_cliente].join(), '100.26,3650,365949,734051');
});

test('pagar primero una factura escogida y el resto en orden; valida que sea del cliente y que deba', () => {
  const env = tres();
  const otra = env.lock((c) => c.registrarVenta_({ cliente: c.buscar_('terceros', 'id', DOS), tipo: 'credito', fecha: '2026-12-11', lineas: [] }, ASISTENTE)).venta.id;
  // 3.500.000: 3.300.000 para la tercera y 200.000 para la más vieja, que queda en 900.000
  const a = pagar(env, { monto: 3500000, venta_id: 'VE-000003' });
  assert.equal(reparto(a), '0003:3300000 0001:200000');
  assert.equal([debe(env).split(' ').slice(0, 3).join(' '), a.saldo_cliente].join(), '0001:900000 0002:2200000 0003:0,3100000');
  const mal = (venta_id) => env.api('registrarAbono', { cliente_id: T, medio_id: env.cuenta('Efectivo'), monto: 1000, venta_id }, env.admin).error;
  assert.equal(mal('VE-000003'), 'La factura 0003 ya está pagada. Elija otra factura o deje que el abono pague la más vieja.');
  assert.equal(mal(otra), 'La factura 0004 no es de CLIENTE UNO.');
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', 'VE-000002'), { motivo: 'prueba' }, ASISTENTE));
  assert.match(mal('VE-000002'), /^La factura 0002 está anulada/);
  assert.match(mal('VE-000999'), /^No existe la factura/);
  assert.equal(env.filas('abonos').length, 1);
});

test('con saldo a favor sin usar: el abono en USDT paga exacta la escogida y lo que estaba a favor va a la más vieja', () => {
  const conFavor = () => { // 1.500.000 solo para la 0001: sobran 400.000 a favor y siguen debiendo la 0002 y la 0003
    const env = tres();
    env.abono({ tercero_id: T, medio_id: env.cuenta('Efectivo'), monto: 1500000, venta_id: 'VE-000001', solo_esa: true });
    assert.equal(debe(env), '0001:0 0002:2200000 0003:3300000');
    return env;
  };
  const env = conFavor(), w = env.cuenta('Wallet USDT');
  // 891,90 × 3.700 = 3.300.030: se cuadra a los 3.300.000 de la 0003; los 400.000 bajan la 0002 a 1.800.000
  const a = pagar(env, { medio_id: w, monto: 891.9, venta_id: 'VE-000003' });
  assert.equal([a.monto_cop, reparto(a), debe(env), a.a_favor_cliente].join(), '3300000,0003:3300000,0001:0 0002:1800000 0003:0,0');
  const otro = conFavor();
  // debe 5.500.000 − 400.000 a favor = 5.100.000; 1.378,38 × 3.700 = 5.100.006
  const b = pagar(otro, { medio_id: w, monto: 1378.38 });
  assert.equal([b.monto_cop, b.saldo_cliente, b.a_favor_cliente, debe(otro)].join(), '5100000,0,0,0001:0 0002:0 0003:0');
});

test('anular un abono viejo cuando hay otros después: las facturas vuelven a deber y lo disponible se reparte otra vez', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05' });
  env.venta(T, [['EQ-000002', 2200000]], { fecha: '2026-12-08' });
  const a1 = pagar(env, { monto: 1500000, fecha: '2026-12-10' }); // 1.100.000 a la 0001 y 400.000 a la 0002
  const a2 = pagar(env, { monto: 2000000, fecha: '2026-12-12' }); // 1.800.000 a la 0002 y 200.000 a favor
  assert.equal([reparto(a1), reparto(a2), a2.sin_aplicar].join(), '0001:1100000 0002:400000,0002:1800000,200000');
  assert.equal(env.falla('anularAbono', { id: a1.id }), 'VALIDATION', 'el motivo es obligatorio');
  const r = env.ok('anularAbono', { id: a1.id, motivo: 'se registró dos veces' });
  // debe en total 3.300.000 − 2.000.000 = 1.300.000: los 200.000 a favor pasan a la 0001 (queda en 900.000) y la 0002 queda en 400.000
  assert.equal(debe(env), '0001:900000 0002:400000');
  assert.equal([r.anulado, r.anulado_motivo, r.aplicado.length, r.sin_aplicar, r.saldo_cliente, r.a_favor_cliente].join(), 'true,se registró dos veces,0,0,1300000,0');
  assert.deepEqual(r.facturas_liberadas, [
    { venta_id: 'VE-000001', numero: '0001', fecha: '2026-12-05', monto_cop: 1100000, saldo: 900000 },
    { venta_id: 'VE-000002', numero: '0002', fecha: '2026-12-08', monto_cop: 400000, saldo: 400000 }
  ]);
  assert.equal(env.saldo('Efectivo'), 2000000, 'la plata del anulado sale de la cuenta');
  assert.equal(reparto(env.ok('getAbono', { id: a2.id })), '0002:1800000 0001:200000');
  assert.match(env.api('anularAbono', { id: a1.id, motivo: 'x' }, env.admin).error, /ya estaba anulado \(se registró dos veces\)/);
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'anularAbono').length, 1);
});

test('anular un abono ya conciliado con el banco pide confirmación', () => {
  const env = base();
  const a = pagar(env, { medio_id: env.cuenta('Bancolombia'), monto: 300000 });
  env.lock((c) => c.actualizar_('movimientos_caja', c.buscar_('movimientos_caja', 'ref_id', a.id), { conciliado: true }));
  const r = env.api('anularAbono', { id: a.id, motivo: 'prueba' }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  assert.equal(env.fila('abonos', a.id).anulado, false);
  assert.equal(env.ok('anularAbono', { id: a.id, motivo: 'prueba', confirmar_conciliado: true }).anulado, true);
  assert.equal(env.saldo('Bancolombia'), 0);
});

test('no se registra dos veces: el mismo envío se reconoce y un abono igual el mismo día pide confirmación', () => {
  const env = tres();
  const d = { cliente_id: T, medio_id: env.cuenta('Efectivo'), monto: 500000, revisar: true };
  const una = env.api('registrarAbono', d, env.asis, 'op-1'), dos = env.api('registrarAbono', d, env.asis, 'op-1');
  assert.equal([una.data.id, dos.data.id, dos.repetida].join(), 'AB-000001,AB-000001,true');
  const r = env.api('registrarAbono', d, env.admin, 'op-2');
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_repetido');
  assert.match(r.error, /Ya hay un abono igual de CLIENTE UNO: \$500\.000 en Efectivo con fecha 20-dic-2026, registrado por Asistente\./);
  assert.equal(env.filas('abonos').length, 1);
  env.ok('registrarAbono', Object.assign({}, d, { fecha: '2026-12-19' })); // otro día: no pregunta
  env.ok('registrarAbono', Object.assign({}, d, { confirmar_repetido: true }));
  env.ok('registrarAbono', Object.assign({}, d, { revisar: false })); // sin revisar (otros módulos) no pregunta
  assert.equal(env.filas('abonos').length, 4);
  const w = { cliente_id: T, medio_id: env.cuenta('Wallet USDT'), monto: 100.5, tasa: 3700, revisar: true };
  env.ok('registrarAbono', w);
  assert.match(env.api('registrarAbono', w, env.admin).error, /100,50 USDT en Wallet USDT/);
});

test('a quién se le puede abonar: clientes; a uno inactivo solo si todavía debe; medio de pago activo', () => {
  const env = base();
  const mal = (d) => env.api('registrarAbono', Object.assign({ cliente_id: DOS, medio_id: env.cuenta('Efectivo'), monto: 1000 }, d), env.admin).error;
  assert.equal(mal({ cliente_id: 'TE-000002' }), 'PROVEEDOR UNO no está registrado como cliente.');
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05' });
  env.lock((c) => { [T, DOS].forEach((id) => c.actualizar_('terceros', c.buscar_('terceros', 'id', id), { activo: false })); });
  assert.equal(mal({}), 'CLIENTE DOS está inactivo y no debe nada. Elija otro cliente.');
  assert.equal(pagar(env, { monto: 100000 }).saldo_cliente, 1000000, 'inactivo pero debe: se le recibe la plata');
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'id', env.cuenta('Efectivo')), { activa: false }));
  assert.equal(mal({ cliente_id: T }), 'El medio de pago Efectivo está inactivo.');
});

test('factura de antes de la app cuyo saldo no coincide con sus pagos: vale el saldo que se está viendo', () => {
  // a la 501 le faltó cargar un pago de 4.000.000; la 502 debe más que su valor
  const env = viejas(base(), [['501', 10000000, 6000000, '2026-11-01'], ['502', 2000000, 2500000, '2026-11-05']]);
  const a = pagar(env, { monto: 1000000 });
  assert.equal([debe(env), a.saldo_cliente].join(), '501:5000000 502:2500000,7500000');
  assert.equal(env.saldo('Efectivo'), 1000000, 'la diferencia no entra a la caja');
  const falta = env.ok('listarAbonos', { hasta: '2026-11-30' }).abonos[0]; // el pago que faltaba queda como de antes, a nombre de nadie
  assert.equal([falta.monto_cop, falta.fecha, falta.origen, falta.usuario].join(), '4000000,2026-11-01,migracion,Automático');
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'cuadrarFactura').length, 1, 'queda constancia, y solo se toca la factura que se paga');
  assert.equal(env.ok('anularAbono', { id: a.id, motivo: 'prueba' }).saldo_cliente, 8500000, 'anular lo devuelve a como estaba');
  assert.equal(pagar(env, { monto: 6500000 }).saldo_cliente, 2000000, '6.000.000 a la 501 y 500.000 a la 502: 2.500.000 − 500.000');
  assert.equal(debe(env), '501:0 502:2000000');
});

test('anular un abono de una factura vieja ya pagada: solo vuelve a deber lo de ese abono', () => {
  // vale 10.000.000 y está pagada, pero solo se cargó un abono de 6.000.000
  const env = viejas(base(), [['801', 10000000, 0]], [[6000000, [1, 6000000]]]);
  const r = env.ok('anularAbono', { id: 'AB-000001', motivo: 'era de otro cliente' });
  assert.equal([r.saldo_cliente, r.facturas_liberadas[0].saldo, debe(env)].join(), '6000000,6000000,801:6000000');
  cierra(env);
});

test('usar el saldo a favor al vender o al anular una venta tampoco cambia lo que debe una factura vieja', () => {
  const vieja = [['801', 10000000, 1000000]]; // debe 1.000.000 y nadie cargó los 9.000.000 que ya había pagado
  const vende = viejas(base(), vieja, [[400000]]); // tiene 400.000 a favor
  vende.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-01' });
  assert.equal(debe(vende), '801:600000 0001:1100000');
  const anula = viejas(base(), vieja), v = anula.venta(T, [['EQ-000001', 1100000]], { tipo: 'contado', pagos: [{ medio_id: anula.cuenta('Efectivo'), monto: 1100000 }] }).venta;
  anula.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', v.id), { motivo: 'prueba' }, ADMIN));
  assert.equal(anula.fila('ventas', 'VE-000001').saldo, 0, 'los 1.100.000 pagan el 1.000.000 que debía');
  assert.equal(cierra(anula).a_favor, 100000);
});

test('usar el saldo a favor que se cargó de antes: paga lo más viejo sin registrar otro abono', () => {
  const env = viejas(base(), [['802', 5000000, 5000000, '2026-10-05'], ['801', 1000000, 1000000, '2026-10-01']], [[1500000], [1000000]]);
  const antes = env.saldo('Efectivo'), r = env.ok('aplicarAFavor', { cliente_id: T }, env.asis);
  // 2.500.000 a favor: 1.000.000 a la 801 y 1.500.000 a la 802, que queda en 3.500.000
  assert.deepEqual(r, {
    cliente_id: T, cliente: 'CLIENTE UNO', saldo_cliente: 3500000, a_favor_cliente: 0,
    aplicado: [{ venta_id: 'VE-000002', numero: '801', fecha: '2026-10-01', monto_cop: 1000000, saldo: 0 }, { venta_id: 'VE-000001', numero: '802', fecha: '2026-10-05', monto_cop: 1500000, saldo: 3500000 }]
  });
  assert.equal([env.filas('abonos').length, env.saldo('Efectivo') - antes].join(), '2,0', 'no entra plata');
  assert.match(env.filas('notificaciones').find((n) => n.visible === true).mensaje, /^Asistente: usó el saldo a favor de CLIENTE UNO \(factura 801: \$1\.000\.000; factura 802: \$1\.500\.000\)\. Queda debiendo \$3\.500\.000\.$/);
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'aplicarAFavor').length, 1);
  cierra(env);
  const mal = (cliente_id) => env.api('aplicarAFavor', { cliente_id }, env.admin).error;
  assert.equal(mal(T), 'CLIENTE UNO no tiene saldo a favor.');
  assert.equal(mal(DOS), 'CLIENTE DOS no debe ninguna factura.');
  assert.equal(mal(''), 'Falta indicar el cliente.');
  assert.match(mal('TE-000999'), /^No existe el cliente/);
  const sobra = viejas(base(), [['801', 1000000, 1000000]], [[2500000]]); // lo que tiene a favor paga todo
  assert.equal([sobra.ok('aplicarAFavor', { cliente_id: T }).a_favor_cliente, debe(sobra)].join(), '1500000,801:0');
});

test('un abono anterior al saldo inicial de la cuenta baja la deuda y le avisa solo al administrador que el saldo no cambia', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-11-20' });
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'id', env.cuenta('Bancolombia')), { saldo_inicial: 5000000, fecha_saldo: '2026-12-01' }));
  const a = pagar(env, { medio_id: env.cuenta('Bancolombia'), monto: 100000, fecha: '2026-11-28' });
  assert.equal([a.caja_desde, a.saldo_cliente, env.saldo('Bancolombia')].join(), '2026-12-01,1000000,5000000');
  assert.equal('caja_desde' in env.ok('getAbono', { id: a.id }, env.asis), false);
});

test('lista: filtros por fecha, cliente, medio, texto y soporte; los anulados no suman', () => {
  const env = tres();
  env.venta(DOS, [], { fecha: '2026-12-02' });
  const banco = env.cuenta('Bancolombia'), efe = env.cuenta('Efectivo'), w = env.cuenta('Wallet USDT');
  const a1 = pagar(env, { medio_id: banco, monto: 1100000, fecha: '2026-12-06', nota: 'transferencia de la tarde' }); // 0001
  const a2 = pagar(env, { medio_id: w, monto: 100.26, tasa: 3650, fecha: '2026-12-12' }); // 365.949 a la 0002
  const a3 = pagar(env, { cliente_id: DOS, medio_id: efe, monto: 50000, fecha: '2026-12-12' }, env.asis); // a favor
  const a4 = pagar(env, { medio_id: efe, monto: 70000, fecha: '2026-12-15' });
  env.ok('anularAbono', { id: a4.id, motivo: 'era de otro cliente' });
  env.ok('marcarSoporte', { tipo: 'abono', id: a1.id, enviado: true });
  const ids = (d) => env.ok('listarAbonos', d).abonos.map((a) => a.id).join();
  const todo = env.ok('listarAbonos', {});
  assert.equal(todo.abonos.map((a) => a.id).join(), [a3.id, a2.id, a1.id].join(), 'el más nuevo primero');
  assert.equal(todo.total_cop, 1515949, '1.100.000 + 365.949 + 50.000');
  assert.deepEqual(todo.por_medio, [
    { medio_id: banco, medio: 'Bancolombia', moneda: 'COP', monto_moneda: 1100000, monto_cop: 1100000, n: 1 },
    { medio_id: w, medio: 'Wallet USDT', moneda: 'USDT', monto_moneda: 100.26, monto_cop: 365949, n: 1 },
    { medio_id: efe, medio: 'Efectivo', moneda: 'COP', monto_moneda: 50000, monto_cop: 50000, n: 1 }
  ]);
  assert.equal('saldo_cliente' in todo.abonos[0], false);
  const con = env.ok('listarAbonos', { incluir_anulados: true });
  assert.equal([con.abonos.length, con.total_cop].join(), '4,1515949');
  assert.equal(ids({ desde: '2026-12-07', hasta: '2026-12-12' }), [a3.id, a2.id].join());
  assert.equal(ids({ cliente_id: DOS }), a3.id);
  assert.equal(ids({ medio_id: banco }), a1.id);
  assert.equal(ids({ soporte: 'enviado' }), a1.id);
  assert.equal(ids({ soporte: 'pendiente' }), [a3.id, a2.id].join());
  assert.equal(ids({ texto: '0002' }), a2.id, 'por número de factura');
  assert.equal(ids({ texto: 'TARDE transferencia' }), a1.id, 'por palabras de la nota');
  assert.equal(ids({ texto: '365.949' }), a2.id, 'por valor');
  assert.equal(ids({ texto: '100,26' }), a2.id, 'por valor en USDT');
  assert.equal(env.falla('listarAbonos', { soporte: 'quizás' }), 'VALIDATION');
  assert.equal(env.falla('listarAbonos', { desde: '12/12/2026' }), 'VALIDATION');
  assert.match(env.api('listarAbonos', { desde: '2026-12-12', hasta: '2026-12-07' }, env.admin).error, /inicial debe ser anterior a la final/);
});

test('pagos hechos con la factura: aparecen en la lista y no piden recibo si la remisión ya se envió', () => {
  const env = base();
  const v = env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-05', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1100000 }] }).venta;
  const uno = () => env.ok('listarAbonos', { soporte: 'pendiente' }).abonos;
  assert.equal([uno().length, uno()[0].origen, uno()[0].venta_id].join(), '1,venta,' + v.id);
  env.ok('marcarSoporte', { tipo: 'venta', id: v.id, enviado: true });
  assert.equal(uno().length, 0);
  assert.equal(env.ok('listarAbonos', { soporte: 'enviado' }).abonos[0].soporte_remision, true);
  // sin cuenta = pagado antes de la app: no pasó por la caja ni pide recibo, diga lo que diga su origen
  env.sembrar('abonos', [{ id: 'AB-000090', fecha: '2026-12-06', tercero_id: T, cuenta_id: '', moneda: 'COP', monto_moneda: 50000, monto_cop: 50000, usuario: 'migracion', anulado: false, origen: 'consignacion' }]);
  assert.equal(uno().length, 0);
  const viejo = env.ok('getAbono', { id: 'AB-000090' });
  assert.equal([viejo.origen, viejo.medio, viejo.monto_cop, viejo.sin_aplicar].join(), 'migracion,Antes de esta app,50000,50000');
});

test('estado de cuenta: vencidas, a favor y movimientos del periodo con saldo corrido', () => {
  const env = base();
  env.venta(T, [['EQ-000001', 1100000]], { fecha: '2026-12-01' }); // plazo 15 días: venció el 16-dic
  env.venta(T, [['EQ-000002', 2200000]], { fecha: '2026-12-10' }); // vence el 25-dic
  env.sembrar('ventas', [ // de antes de la app, sin fecha de vencimiento: cuenta el plazo del cliente
    { id: 'VE-000003', fecha: '2026-10-10', cliente_id: T, tipo: 'credito', total_cop: 500000, saldo: 500000, estado: 'abierta', numero: '88' },
    { id: 'VE-000004', fecha: '', cliente_id: T, tipo: 'credito', total_cop: 300000, saldo: 300000, estado: 'abierta', numero: '89' }
  ]);
  env.fijarParametro('contador_VE', 4);
  pagar(env, { monto: 700000, fecha: '2026-12-12' }); // 500.000 a la 88 y 200.000 a la 89, que por no tener fecha es de antes de la app
  const e = env.ok('getEstadoCuenta', { cliente_id: T });
  assert.equal(e.facturas.map((f) => [f.numero, f.saldo, f.vencida].join(':')).join(' '), '89:100000:false 0001:1100000:true 0002:2200000:false');
  assert.equal([e.saldo, e.vencidas, e.vencido_cop, e.a_favor].join(), '3400000,1,1100000,0');
  // 300.000 sin fecha + 500.000 + 1.100.000 + 2.200.000 − 700.000 = 3.400.000
  assert.equal(e.movimientos.map((m) => m.saldo).join(), '300000,800000,1900000,4100000,3400000');
  const p = env.ok('getEstadoCuenta', { cliente_id: T, desde: '2026-12-05', hasta: '2026-12-10' });
  assert.equal([p.saldo_anterior, p.movimientos.length, p.movimientos[0].saldo].join(), '1900000,1,4100000');
  assert.equal(env.falla('getEstadoCuenta', { cliente_id: T, desde: '2026-12-10', hasta: '2026-12-01' }), 'VALIDATION');
  assert.equal(env.falla('getEstadoCuenta', {}), 'VALIDATION');
});

test('estado de cuenta: el saldo corrido termina en lo que debe aunque falten por cargar pagos de antes', () => {
  // 801: faltan 9.000.000 pagados · 802: pagada y sin ningún abono cargado · 803: debe 200.000 más que su valor · 804: sin fecha, faltan 100.000
  const env = viejas(base(), [['801', 10000000, 1000000, '2026-10-01'], ['802', 5000000, 0, '2026-10-20'], ['803', 1000000, 1200000, '2026-11-10'], ['804', 300000, 200000, '']]);
  const e = cierra(env), ver = (l) => l.map((m) => [m.tipo[0], m.numero, m.cargo - m.abono, m.saldo].join(':')).join(' ');
  assert.equal(e.saldo, 2400000);
  assert.equal(ver(e.movimientos), 'f:804:300000:300000 a:804:-100000:200000 f:801:10000000:10200000 a:801:-9000000:1200000 f:802:5000000:6200000 a:802:-5000000:1200000 f:803:1200000:2400000');
  assert.deepEqual(e.movimientos[3], { fecha: '2026-10-01', tipo: 'abono', ref_id: '', venta_id: 'VE-000001', numero: '801', detalle: 'Pagos anteriores', cargo: 0, abono: 9000000, saldo: 1200000 });
  const p = cierra(env, { desde: '2026-10-10' });
  assert.equal([p.saldo_anterior, p.movimientos.length].join(), '1200000,3', '200.000 de la 804 y 1.000.000 de la 801');
  assert.equal(cierra(env, { desde: '2026-12-01' }).movimientos.length, 0);
  const viejo = env.ok('getEstadoCuenta', { cliente_id: T, desde: '2026-10-10', hasta: '2026-10-31' });
  assert.equal(ver(viejo.movimientos), 'f:802:5000000:6200000 a:802:-5000000:1200000');
  assert.equal(env.filas('abonos').length, 0, 'consultar no escribe nada');
});

test('pase lo que pase, lo que debe el cliente es lo que debía + lo que compró − lo que pagó (facturas viejas descuadradas, 12 historias al azar)', () => {
  let semilla = 20261220, hechas = {};
  const azar = (n) => (semilla = (semilla * 16807) % 2147483647) % n;
  for (let h = 1; h <= 12; h++) {
    const env = base(Array(8).fill(900000)), vivos = [], ventas = [], facturas = [], abonos = [];
    let neto = 0, equipo = 0;
    for (let i = 1; i <= 6; i++) { // el valor, lo que deben y lo aplicado no tienen relación entre ellos
      const total = 500000 + azar(9) * 111111, saldo = azar(4) ? 100000 + azar(12) * 77777 : 0, aplicado = 90000 * (1 + azar(4)), sobra = azar(3) ? 0 : 50000;
      facturas.push([String(800 + i), total, saldo, azar(5) ? `2026-0${1 + azar(9)}-1${azar(9)}` : '']); abonos.push([aplicado + sobra, [i, aplicado]]);
      vivos.push(['AB-00000' + i, aplicado + sobra]); neto += saldo - sobra;
    }
    viejas(env, facturas, abonos);
    for (let k = 0; k < 14; k++) {
      const que = ['abono', 'abono', 'elegida', 'venta', 'anularVenta', 'anularAbono', 'anularAbono'][azar(7)], valor = 20000 + azar(40) * 33333;
      if (que === 'abono' || que === 'elegida') {
        const c = env.ok('getCartera').find((x) => x.tercero_id === T);
        vivos.push([pagar(env, { monto: valor, venta_id: que === 'elegida' && c ? c.facturas[azar(c.facturas.length)].id : '' }).id, valor]); neto -= valor;
      } else if (que === 'venta' && equipo < 8) { ventas.push([env.venta(T, [['EQ-00000' + ++equipo, 1000000 + valor]], { fecha: '2026-12-1' + azar(9) }).venta.id, 1000000 + valor]); neto += 1000000 + valor; }
      else if (que === 'anularVenta' && ventas.length) { const [id, x] = ventas.splice(azar(ventas.length), 1)[0]; env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', id), { motivo: 'prueba' }, ADMIN)); neto -= x; }
      else if (que === 'anularAbono') { const [id, x] = vivos.splice(azar(vivos.length), 1)[0]; env.ok('anularAbono', { id, motivo: 'prueba' }); neto += x; }
      else continue;
      hechas[que] = (hechas[que] || 0) + 1;
      const caso = `historia ${h}, paso ${k + 1}: ${que}`, e = cierra(env, {}, caso);
      cierra(env, { desde: '2026-06-01' }, caso + ' (por periodo)');
      assert.equal(e.saldo - e.a_favor, neto, caso);
      assert.ok(!(e.saldo && e.a_favor), caso + ': no queda plata a favor habiendo facturas por pagar');
    }
  }
  assert.ok(Object.keys(hechas).length === 5 && Object.values(hechas).every((n) => n >= 5), 'de todo un poco: ' + JSON.stringify(hechas));
});

test('el asistente registra y consulta, no anula, y nunca recibe costos ni ganancia; al administrador le llega el aviso', () => {
  const env = tres();
  const a = pagar(env, { monto: 1300000, medio_id: env.cuenta('Bancolombia'), fecha: '2026-12-18' }, env.asis);
  assert.equal([a.usuario, a.saldo_cliente].join(), 'Asistente,5300000');
  const lista = env.ok('listarAbonos', {}, env.asis), e = env.ok('getEstadoCuenta', { cliente_id: T }, env.asis);
  [a, lista, env.ok('getAbono', { id: a.id }, env.asis), e, env.ok('getCartera', {}, env.asis)].forEach(sinSensibles);
  assert.equal(e.facturas[0].detalle[0].precio_cop, 2200000, 'el precio de venta sí');
  assert.equal(env.falla('anularAbono', { id: a.id, motivo: 'x' }, env.asis), 'FORBIDDEN');
  assert.equal(env.ok('getEstadoCuenta', { cliente_id: T }).facturas[0].costo_total, 2000000, 'el administrador sí ve el costo');
  const avisos = env.filas('notificaciones').filter((n) => n.visible === true && n.tipo === 'abono');
  assert.ok(avisos.length && avisos.every((n) => n.mensaje === avisos[0].mensaje), 'el mismo aviso para cada administrador');
  assert.equal(avisos[0].mensaje, 'Asistente: registró un abono de $1.300.000 de CLIENTE UNO en Bancolombia (factura 0001: $1.100.000; factura 0002: $200.000), con fecha 18-dic-2026. Queda debiendo $5.300.000.');
  assert.equal([avisos[0].ref_tipo, avisos[0].ref_id].join(), 'abonos,' + a.id);
  // los mensajes de error que le llegan tampoco dicen nada de costos ni saldos de cuentas
  const r = env.api('registrarAbono', { cliente_id: T, medio_id: env.cuenta('Bancolombia'), monto: 9000000, revisar: true }, env.asis);
  assert.equal(r.campo, 'confirmar_excedente');
  assert.doesNotMatch(r.error, /costo|ganancia|utilidad|margen/i);
});

/** window.Abonos de la app (modulos/cartera.js), sin navegador: solo se usa la cuenta que hace mientras se escribe el valor. */
function pantalla() {
  const ctx = vm.createContext({ document: { addEventListener() {} }, navigator: {}, Pantallas: { ui: {}, S: {} }, UI: {} });
  ctx.window = ctx;
  for (const f of ['util.js', 'modulos/cartera.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8'), ctx, { filename: f });
  return ctx.Abonos;
}

test('lo que muestra la pantalla mientras se escribe es lo mismo que hace el servidor (120 abonos variados)', () => {
  const env = base(), app = pantalla();
  let n = 0, semilla = 20261220, usados = { cuadrado: 0, elegida: 0, sobra: 0, aFavor: 0 };
  const azar = (max) => (semilla = (semilla * 16807) % 2147483647) % max;
  /** Facturas con y sin fecha, varias del mismo día y con valores que no dan exactos en USDT. */
  const facturas = (cuantas) => env.sembrar('ventas', Array.from({ length: cuantas }, () => {
    const v = 150000 + azar(4000) * 1237; n++;
    return { id: 'VE-' + String(n).padStart(6, '0'), fecha: ['', '2026-10-05', '2026-11-20', '2026-11-20', '2026-12-19'][azar(5)], cliente_id: T, tipo: 'credito', total_cop: v, saldo: v, estado: 'abierta', numero: String(900 - n) };
  }));
  for (let i = 0; i < 120; i++) {
    let c = env.ok('getCartera').find((x) => x.tercero_id === T);
    if (!c || c.facturas.length < 2) { facturas(1 + azar(4)); c = env.ok('getCartera').find((x) => x.tercero_id === T); }
    const abiertas = c.facturas, elegida = azar(3) ? '' : abiertas[azar(abiertas.length)].id, usdt = azar(2) === 1, tasa = 3500 + azar(400) / 2;
    // casi siempre paga exacto una o varias facturas (en USDT nunca da exacto en pesos); si no, cualquier valor
    const exacto = abiertas.slice(0, 1 + azar(abiertas.length)).reduce((s, f) => s + f.saldo, 0) - (azar(2) ? c.a_favor : 0), pesos = azar(4) && exacto > 0 ? exacto : 1000 + azar(9000) * 911;
    const corrido = [0, -0.2, 0.26, -0.27, 0.28, -0.29][azar(6)]; // unos centavos de dólar de más o de menos: por debajo y por encima de los $1.000 que se cuadran
    const monto = usdt ? Math.round((pesos / tasa + corrido) * 100) / 100 : pesos, bruto = usdt ? Math.round(monto * tasa) : monto;
    const cuadrado = usdt ? app.cuadre(bruto, abiertas, elegida, c.a_favor) : 0, espero = app.simular(cuadrado || bruto, abiertas, elegida, c.a_favor);
    const a = pagar(env, Object.assign({ monto, medio_id: env.cuenta(usdt ? 'Wallet USDT' : 'Efectivo') }, usdt ? { tasa } : {}, elegida ? { venta_id: elegida } : {}));
    const caso = `abono ${i + 1}: ${monto} ${usdt ? 'USDT a ' + tasa : 'COP'}${elegida ? ' primero ' + elegida : ''}`;
    assert.equal(a.monto_cop, cuadrado || bruto, caso);
    assert.equal(espero.filas.map((x) => x.f.id + ':' + x.queda).sort().join(' '), abiertas.map((f) => f.id + ':' + env.fila('ventas', f.id).saldo).sort().join(' '), caso);
    assert.equal([espero.debe, espero.sobra].join(), [a.saldo_cliente, a.a_favor_cliente].join(), caso);
    if (cuadrado && cuadrado !== bruto) usados.cuadrado++;
    if (elegida) usados.elegida++;
    if (espero.sobra) usados.sobra++;
    if (c.a_favor) usados.aFavor++;
  }
  assert.ok(Object.values(usados).every((x) => x >= 5), 'los casos raros sí se probaron: ' + JSON.stringify(usados));
});
