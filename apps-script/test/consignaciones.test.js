'use strict';
/**
 * Entregas en consignación. Datos ficticios de base.js: hoy 2026-12-20, tasa 3.700, margen general 5 %.
 * EQ-1 costó 1.000.000 (sugerido 1.050.000), EQ-2 2.000.000 (2.100.000) y EQ-3 3.000.000 (3.150.000), los tres en BODEGA UNO (BO-000001).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

const UNO = 'TE-000001', DOS = 'TE-000004';
/** Entrega: entregar(env, [['EQ-000001', 1100000]], {fecha…}, sesión) */
const entregar = (env, equipos, extra, sesion) => env.ok('entregarConsignacion', Object.assign({ cliente_id: UNO, equipos: equipos.map(([id, p]) => ({ equipo_id: id, precio_pactado: p })) }, extra || {}), sesion);
/** Consignación como quedó en la carga inicial: sin número de entrega ni bodega de origen, y con lo que el cliente ya había abonado. */
const migrada = (env, id, equipo, precio, abonado, extra) => {
  if (!env.fila('bodegas', 'BO-000009')) env.sembrar('bodegas', [{ id: 'BO-000009', nombre: 'CONSIGNACIÓN - CLIENTE UNO', tipo: 'consignacion', tercero_id: UNO, activa: true }]);
  env.sembrar('consignaciones', [Object.assign({ id, fecha_entrega: '2026-12-10', tercero_id: UNO, equipo_id: equipo, precio_pactado: precio, estado: 'en_consignacion', abonado_migrado: abonado, origen_migracion: 'hoja' }, extra || {})]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', equipo), { estado: 'consignado', bodega_id: 'BO-000009' }));
};
const efectivo = (env, monto) => ({ medio_id: env.cuenta('Efectivo'), monto });
const SECRETO = /costo|utilidad|margen|ganancia|minimo|mínimo|usdt/i;

test('entregar: número C-0001, bodega del cliente, movimiento y equipo en consignación', () => {
  const env = base();
  const r = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { nota: '  Los recoge el mensajero ' });
  assert.equal([r.lote, r.cliente_id, r.cliente, r.equipos, r.total_cop, r.fecha].join('|'), 'C-0001|TE-000001|CLIENTE UNO|2|3300000|2026-12-20');
  // las consignaciones llegan con la misma forma de getConsignaciones
  const abiertas = env.ok('getConsignaciones', {});
  assert.deepEqual(r.consignaciones, abiertas);
  assert.equal(abiertas.map((c) => [c.imei, c.lote, c.precio_pactado, c.saldo, c.dias, c.semaforo].join()).join(' '), '350000000000001,C-0001,1100000,1100000,0,verde 350000000000002,C-0001,2200000,2200000,0,verde');

  const b = env.filas('bodegas').find((x) => x.tercero_id === UNO);
  assert.equal([b.nombre, b.tipo, b.activa].join('|'), 'CONSIGNACIÓN - CLIENTE UNO|consignacion|true');
  assert.equal(['EQ-000001', 'EQ-000002'].map((id) => { const e = env.fila('equipos', id); return e.estado + ':' + e.bodega_id; }).join(), `consignado:${b.id},consignado:${b.id}`);
  const movs = env.filas('movimientos_inventario');
  assert.equal(movs.map((m) => [m.equipo_id, m.tipo, m.bodega_origen, m.bodega_destino].join()).join(' '), `EQ-000001,consigna,BO-000001,${b.id} EQ-000002,consigna,BO-000001,${b.id}`);
  assert.match(movs[0].nota, /C-0001 · CLIENTE UNO/);
  const f = env.filas('consignaciones')[0];
  assert.equal([f.estado, f.bodega_origen, f.usuario, f.nota, f.soporte_enviado].join('|'), 'en_consignacion|BO-000001|' + ADMIN.email + '|Los recoge el mensajero|false');
  assert.equal(env.filas('ventas').length + env.filas('abonos').length + env.filas('movimientos_caja').length, 0, 'entregar no es vender: no hay factura ni plata');
  assert.equal(env.filas('notificaciones').length, 0, 'lo del administrador no genera avisos');

  // la segunda entrega sigue el número y usa la misma bodega
  assert.equal(entregar(env, [['EQ-000003', 3300000]]).lote, 'C-0002');
  assert.equal(env.filas('bodegas').filter((x) => x.tipo === 'consignacion').length, 1);
  assert.equal(env.fila('equipos', 'EQ-000003').bodega_id, b.id);
  assert.equal(env.filas('parametros').find((p) => p.clave === 'consecutivo_consignacion').valor, 2);
  assert.ok(env.filas('bitacora').some((x) => x.accion === 'entregarConsignacion' && x.ref_id === 'C-0002'));
});

test('el número de entrega salta los que ya existen y un intento fallido no lo gasta', () => {
  const env = base();
  migrada(env, 'CO-000001', 'EQ-000003', 3300000, '', { lote: 'C-0001' });
  env.fijarParametro('contador_CO', 1);
  assert.equal(env.falla('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }, { equipo_id: 'EQ-000003', precio_pactado: 3300000 }] }), 'CONFLICT');
  assert.equal(env.fila('equipos', 'EQ-000001').estado, 'disponible', 'todo o nada');
  assert.equal(entregar(env, [['EQ-000001', 1100000]]).lote, 'C-0002');
  assert.equal(env.fila('equipos', 'EQ-000001').bodega_id, 'BO-000009', 'usa la bodega que el cliente ya tenía');
});

test('si la bodega de consignación del cliente se había eliminado, vuelve a quedar activa', () => {
  const env = base();
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'Consig vieja', tipo: 'consignación', tercero_id: UNO, activa: false }]);
  entregar(env, [['EQ-000001', 1100000]]);
  const b = env.filas('bodegas').filter((x) => x.tercero_id === UNO);
  assert.equal(b.map((x) => [x.id, x.nombre, x.activa].join()).join(' '), 'BO-000003,CONSIGNACIÓN - CLIENTE UNO,true');
});

test('un equipo en consignación no sale por otro lado: ni entregado otra vez, ni trasladado, ni vendido', () => {
  const env = base();
  entregar(env, [['EQ-000001', 1100000]]);
  const otra = env.api('entregarConsignacion', { cliente_id: DOS, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }] }, env.admin);
  assert.equal(otra.code, 'CONFLICT');
  assert.match(otra.error, /ya está en consignación con CLIENTE UNO desde el 20-dic-2026 \(entrega C-0001\)/);
  assert.equal(env.falla('trasladarEquipo', { imei: '350000000000001', bodega_destino: 'BO-000002' }), 'CONFLICT');
  env.venta(UNO, [['EQ-000002', 2100000]]);
  assert.match(env.api('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000002', precio_pactado: 2100000 }] }, env.admin).error, /ya se vendió/);
  assert.equal(env.filas('consignaciones').length, 1);
});

test('entregar valida cada dato con un mensaje claro', () => {
  const env = base();
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'CLIENTE INACTIVO', tipo: 'cliente', activo: false }]);
  const mal = (d, re) => { const r = env.api('entregarConsignacion', Object.assign({ cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }] }, d), env.admin); assert.equal(r.code, 'VALIDATION'); assert.match(r.error, re); };
  mal({ equipos: [] }, /Elija al menos un equipo/);
  mal({ cliente_id: '' }, /Falta indicar el cliente/);
  mal({ cliente_id: 'TE-000002' }, /no está marcado como cliente/);
  mal({ cliente_id: 'TE-000005' }, /está inactivo\. Actívelo en Ventas › Clientes/);
  assert.match(env.api('entregarConsignacion', { cliente_id: 'TE-000005', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }] }, env.asis).error, /está inactivo\. Pídale al administrador que lo active/, 'el asistente no lo puede activar');
  mal({ fecha: '2026-12-21' }, /no puede ser futura/);
  mal({ equipos: [{ equipo_id: 'EQ-000001', precio_pactado: '' }] }, /precio a cobrar de IPHONE 17 256GB NEGRO \(350000000000001\) \(mayor que cero\)/);
  mal({ equipos: [{ equipo_id: 'EQ-000099', precio_pactado: 1 }] }, /no existe/);
  mal({ equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }, { equipo_id: 'EQ-000001', precio_pactado: 1100000 }] }, /repetido/);
  assert.equal(env.filas('consignaciones').length, 0);
  // al socio también se le entrega: es cliente
  assert.equal(entregar(env, [['EQ-000001', 1030000]], { cliente_id: 'TE-000003' }).cliente, 'SOCIO UNO');
});

test('un id que no es de un equipo se rechaza con un mensaje claro y no deja nada a medias', () => {
  const env = base();
  ['EQ-999999', '', null, 'constructor', 'toString', '__proto__', 'hasOwnProperty', {}, ['x']].forEach((equipo_id) => {
    const r = env.api('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }, { equipo_id, precio_pactado: 5000000 }] }, env.asis);
    assert.equal([r.code, r.error].join(' '), 'VALIDATION Uno de los equipos elegidos no existe. Quítelo y elíjalo de nuevo.', String(equipo_id));
    ['venderConsignacion', 'devolverConsignacion'].forEach((a) => assert.match(env.falla(a, { ids: [equipo_id], tipo: 'credito', pagos: [] }, env.asis), /^(VALIDATION|CONFLICT)$/, a + ' ' + String(equipo_id)));
  });
  assert.equal(env.filas('consignaciones').length + env.filas('movimientos_inventario').length + env.filas('bodegas').filter((b) => b.tipo === 'consignacion').length, 0);
  assert.equal(entregar(env, [['EQ-000001', 1100000]]).lote, 'C-0001', 'los intentos no gastan número');
});

test('el margen con el que se calculó la entrega (en % o en pesos) queda en el historial, y solo lo puede poner el administrador', () => {
  const env = base();
  const hist = () => env.filas('margenes_hist').map((m) => [m.tercero_id, m.venta_id, m.tipo, m.valor, m.anterior_tipo, m.anterior_valor, m.usuario, m.nota].join('|'));
  entregar(env, [['EQ-000001', 1120000]], { margen_tipo: 'pct', margen_valor: 12 });
  assert.deepEqual(hist(), ['TE-000001||pct|12|pct|5|' + ADMIN.email + '|solo para la entrega en consignación C-0001']);
  assert.equal([env.fila('terceros', UNO).margen_tipo, env.fila('terceros', UNO).margen_valor].join(), ',', 'el margen del cliente sigue siendo el que era');
  assert.equal(JSON.parse(env.filas('bitacora').find((b) => b.ref_id === 'C-0001').despues_json).margen_valor, 12);
  entregar(env, [['EQ-000002', 2150000]], { cliente_id: DOS, margen_tipo: 'cop', margen_valor: 150000 });
  assert.equal(hist()[1], 'TE-000004||cop|150000|pct|5|' + ADMIN.email + '|solo para la entrega en consignación C-0002');
  // el precio es el que se escribió: el margen no lo cambia
  assert.deepEqual(env.filas('consignaciones').map((c) => c.precio_pactado), [1120000, 2150000]);
  assert.equal(env.falla('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000003', precio_pactado: 3300000 }], margen_tipo: 'pct', margen_valor: 150000 }), 'VALIDATION');
  // del asistente no se toma: ni se guarda ni le cambia el mensaje
  entregar(env, [['EQ-000003', 3300000]], { margen_tipo: 'pct', margen_valor: 150000 }, env.asis);
  assert.equal(hist().length, 2);
});

test('repetir el mismo guardado (sin señal, doble toque) no entrega dos veces', () => {
  const env = base();
  const d = { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }] };
  const a = env.api('entregarConsignacion', d, env.admin, 'op-1'), b = env.api('entregarConsignacion', d, env.admin, 'op-1');
  assert.equal([a.ok, b.ok, b.repetida, b.data.lote].join(), 'true,true,true,C-0001');
  assert.equal(env.filas('consignaciones').length, 1);
});

test('protección de ganancias al entregar: el asistente no puede bajar del mínimo y el administrador confirma', () => {
  const env = base();
  const d = { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 990000 }] }; // costó 1.000.000
  const as = env.api('entregarConsignacion', d, env.asis);
  assert.equal(as.code, 'VALIDATION');
  assert.match(as.error, /por debajo de lo permitido/);
  assert.doesNotMatch(as.error, /1\.000\.000|costo|mínimo/i);
  assert.ok(env.filas('notificaciones').some((n) => n.para === ADMIN.email && /intentó un precio/.test(n.mensaje)), 'el administrador se entera');
  assert.equal(env.filas('consignaciones').length, 0);
  const ad = env.api('entregarConsignacion', d, env.admin);
  assert.equal([ad.code, ad.campo].join(), 'CONFIRMAR,confirmar_minimo');
  assert.equal(env.ok('entregarConsignacion', Object.assign({ confirmar_minimo: true }, d)).lote, 'C-0001');
});

test('el asistente no puede dar con el mínimo (ni con el costo) probando precios sin que el administrador se entere', () => {
  const env = base(), avisos = () => env.filas('notificaciones').filter((n) => n.para === ADMIN.email && /intentó un precio/.test(n.mensaje)).length;
  const id = entregar(env, [['EQ-000001', 1100000]], {}, env.asis).consignaciones[0].id;
  // Ventas que fallan de todas maneras: se responde lo mismo con un precio permitido y con uno por debajo del mínimo (1.000.000).
  const fallan = {
    'de contado sin pagos': { tipo: 'contado', pagos: [] },
    'con un pago más grande que la factura': { tipo: 'credito', pagos: [efectivo(env, 99000000)] },
    'con un medio de pago que no existe': { tipo: 'credito', pagos: [{ medio_id: 'CU-999999', monto: 1000 }] },
    'con una fecha antes de la entrega': { tipo: 'credito', pagos: [], fecha: '2026-12-01' }
  };
  Object.keys(fallan).forEach((caso) => {
    const [bien, mal] = [1090000, 900000].map((p) => env.api('venderConsignacion', Object.assign({ ids: [id], precios: { [id]: p } }, fallan[caso]), env.asis));
    assert.equal([bien.ok, mal.ok, mal.code, mal.campo].join(), [false, false, bien.code, bien.campo].join(), caso);
    assert.doesNotMatch(bien.error + mal.error, /por debajo/, caso);
  });
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { estado: 'reparacion' }));
  [2100000, 1500000].forEach((p) => assert.equal(env.api('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000002', precio_pactado: p }] }, env.asis).campo, 'confirmar_reparacion', 'en servicio técnico, a ' + p));
  assert.equal(avisos(), 0);
  // cuando de verdad lo rechaza el precio, queda un aviso por cada intento y nada guardado
  [990000, 980000, 970000].forEach((p, i) => {
    const r = env.api('venderConsignacion', { ids: [id], precios: { [id]: p }, tipo: 'credito', pagos: [efectivo(env, 1000)] }, env.asis);
    assert.match(r.error, /por debajo de lo permitido/);
    assert.doesNotMatch(r.error, /1\.000\.000|costo|mínimo/i);
    assert.equal(avisos(), i + 1);
  });
  assert.equal(env.falla('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000002', precio_pactado: 1500000 }], confirmar_reparacion: true }, env.asis), 'VALIDATION');
  assert.equal(avisos(), 4);
  assert.equal(['ventas', 'venta_lineas', 'abonos', 'movimientos_caja'].map((t) => env.filas(t).length).join(), '0,0,0,0');
  assert.equal([env.fila('equipos', 'EQ-000001').estado, env.fila('equipos', 'EQ-000002').estado, env.fila('consignaciones', id).estado].join(), 'consignado,reparacion,en_consignacion');
});

test('un equipo en servicio técnico se entrega solo si se confirma', () => {
  const env = base();
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { estado: 'reparacion' }));
  const d = { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1100000 }] };
  const r = env.api('entregarConsignacion', d, env.asis);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_reparacion');
  assert.equal(env.ok('entregarConsignacion', Object.assign({ confirmar_reparacion: true }, d), env.asis).equipos, 1);
});

test('vendió de contado: una sola factura con todos los equipos, varios medios de pago y consignaciones cerradas', () => {
  const env = base();
  const l = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { fecha: '2026-12-18' }).consignaciones;
  // 1.100.000 + 2.200.000 = 3.300.000 = 1.300.000 en efectivo + 2.000.000 al banco
  const v = env.ok('venderConsignacion', { ids: l.map((c) => c.id), fecha: '2026-12-19', tipo: 'contado', pagos: [efectivo(env, 1300000), { medio_id: env.cuenta('Bancolombia'), monto: 2000000 }] });
  assert.equal([v.numero, v.cliente, v.fecha, v.tipo, v.total_cop, v.saldo, v.estado, v.equipos, v.origen].join('|'), '0001|CLIENTE UNO|2026-12-19|contado|3300000|0|pagada|2|consignacion');
  assert.equal(v.utilidad, 300000, '(1.100.000 − 1.000.000) + (2.200.000 − 2.000.000)');
  assert.equal(env.filas('venta_lineas').map((x) => [x.equipo_id, x.precio_cop, x.precio_sugerido, x.bajo_minimo, x.bodega_id].join()).join(' '), 'EQ-000001,1100000,1050000,false,BO-000001 EQ-000002,2200000,2100000,false,BO-000001');
  assert.deepEqual(env.filas('venta_lineas').map((x) => x.consignacion_id).sort(), l.map((c) => c.id).sort());
  assert.equal(env.filas('consignaciones').map((c) => [c.estado, c.venta_id === v.id, c.fecha_cierre].join()).join(' '), 'vendida,true,2026-12-19 vendida,true,2026-12-19');
  assert.equal(env.fila('equipos', 'EQ-000001').estado, 'vendido');
  assert.equal([env.saldo('Efectivo'), env.saldo('Bancolombia')].join(), '1300000,2000000');
  assert.equal(env.filas('abonos').every((a) => a.origen === 'consignacion' && a.venta_id === v.id), true);
  assert.equal(env.ok('getConsignaciones', {}).length, 0);
  // ya cerrada: no se vende ni se devuelve otra vez
  const otra = env.api('devolverConsignacion', { ids: [l[0].id] }, env.admin);
  assert.equal(otra.code, 'CONFLICT');
  assert.match(otra.error, /ya se registró como vendido en la factura 0001 el 19-dic-2026/);
  assert.equal(env.falla('venderConsignacion', { ids: [l[0].id], tipo: 'credito', pagos: [] }), 'CONFLICT');
});

test('de contado con plata de menos no guarda nada', () => {
  const env = base();
  const id = entregar(env, [['EQ-000001', 1100000]]).consignaciones[0].id;
  const r = env.api('venderConsignacion', { ids: [id], tipo: 'contado', pagos: [efectivo(env, 1000000)] }, env.admin);
  assert.match(r.error, /faltan \$100\.000 por pagar/);
  assert.equal([env.filas('ventas').length, env.filas('abonos').length, env.fila('consignaciones', id).estado, env.fila('equipos', 'EQ-000001').estado].join(), '0,0,en_consignacion,consignado');
});

test('vendió a crédito: lo que ya había abonado entra como pagado y la ganancia realizada es proporcional', () => {
  const env = base();
  migrada(env, 'CO-000001', 'EQ-000001', 1100000, 440000);
  const v = env.ok('venderConsignacion', { ids: ['CO-000001'], tipo: 'credito', pagos: [efectivo(env, 110000)] });
  // 1.100.000 − 440.000 − 110.000 = 550.000. Ganancia 100.000: 40 % (440.000) → 40.000 y 10 % (110.000) → 10.000
  assert.equal([v.total_cop, v.abonado, v.saldo, v.estado, v.vence].join('|'), '1100000|550000|550000|abierta|2027-01-04');
  assert.equal(v.abonos.map((a) => a.monto_cop + ':' + a.origen).join(), '440000:migracion,110000:consignacion');
  assert.equal(env.filas('aplicacion_abonos').map((a) => a.utilidad_realizada).join(), '40000,10000');
  assert.equal(env.saldo('Efectivo'), 110000, 'lo abonado antes de esta app no vuelve a entrar a la caja');
});

test('vendió con otro precio y otro plazo; los precios de equipos que no van en la venta no cuentan', () => {
  const env = base();
  const l = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]]).consignaciones, de = (n) => l.find((c) => c.equipo_id === 'EQ-00000' + n).id;
  const v = env.ok('venderConsignacion', { ids: [de(1)], precios: { [de(1)]: 1150000, [de(2)]: 1 }, tipo: 'credito', vence: '2026-12-30', pagos: [], observacion: 'Paga el 30' });
  assert.equal([v.total_cop, v.saldo, v.vence, v.observacion].join('|'), '1150000|1150000|2026-12-30|Paga el 30');
  assert.equal(env.fila('consignaciones', de(2)).estado, 'en_consignacion');
  assert.equal(env.fila('consignaciones', de(1)).precio_pactado, 1100000, 'lo pactado queda como se entregó');
});

test('al vender, la protección se revisa solo si el precio baja de lo pactado', () => {
  const env = base();
  // 1.200 USDT × 3.700 = 4.440.000 de reposición; con el dólar a 3.700 el mínimo es 4.440.000 aunque haya costado 4.200.000
  env.sembrar('equipos', [{ id: 'EQ-000004', imei: '350000000000004', producto_id: 'PR-000001', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 4200000, costo_usdt: 1200, costo_total: 4200000 }]);
  env.fijarParametro('tasa_usdt_hoy', 3500); // al entregar, reponerlo costaba 4.200.000
  const id = entregar(env, [['EQ-000004', 4410000]], {}, env.asis).consignaciones[0].id;
  env.fijarParametro('tasa_usdt_hoy', 3700); // subió el dólar: 4.410.000 ya queda bajo el mínimo, pero ese fue el trato
  const baja = env.api('venderConsignacion', { ids: [id], precios: { [id]: 4400000 }, tipo: 'credito', pagos: [] }, env.asis);
  assert.equal(baja.code, 'VALIDATION');
  assert.doesNotMatch(baja.error, SECRETO);
  const v = env.ok('venderConsignacion', { ids: [id], tipo: 'credito', pagos: [] }, env.asis);
  assert.equal(v.total_cop, 4410000);
  assert.equal(env.filas('venta_lineas')[0].bajo_minimo, true, 'queda marcado para el administrador');
});

test('el administrador puede vender por debajo de lo pactado y del mínimo si lo confirma', () => {
  const env = base();
  const id = entregar(env, [['EQ-000001', 1100000]]).consignaciones[0].id;
  const d = { ids: [id], precios: { [id]: 980000 }, tipo: 'credito', pagos: [] };
  const r = env.api('venderConsignacion', d, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_minimo');
  assert.equal(env.ok('venderConsignacion', Object.assign({ confirmar_minimo: true }, d)).utilidad, -20000);
});

test('si pagan de más, avisa; con el sobrante se paga la factura más vieja y el resto queda a favor', () => {
  const env = base();
  const vieja = env.venta(UNO, [['EQ-000002', 2100000]], { fecha: '2026-12-01' }).venta;
  const id = entregar(env, [['EQ-000001', 1100000]]).consignaciones[0].id;
  const d = { ids: [id], tipo: 'contado', pagos: [efectivo(env, 3500000)] };
  const r = env.api('venderConsignacion', d, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_excedente');
  assert.match(r.error, /sobran \$2\.400\.000.*factura más vieja que debe CLIENTE UNO/s);
  // 3.500.000 − 1.100.000 = 2.400.000 → 2.100.000 a la factura vieja y 300.000 a favor
  const v = env.ok('venderConsignacion', Object.assign({ confirmar_excedente: true }, d));
  assert.equal([v.saldo, env.fila('ventas', vieja.id).estado, env.ctx.saldosAFavor_()[UNO]].join(), '0,pagada,300000');
  assert.equal(env.saldo('Efectivo'), 3500000);
});

test('el redondeo de los USDT no se toma como sobrante', () => {
  const env = base();
  const id = entregar(env, [['EQ-000001', 1100000]]).consignaciones[0].id;
  // 297,45 × 3.700 = 1.100.565: sobran 565 pesos por redondeo → la factura queda en 1.100.000 exactos
  const v = env.ok('venderConsignacion', { ids: [id], tipo: 'contado', pagos: [{ medio_id: env.cuenta('Wallet USDT'), monto: 297.45, tasa: 3700 }] });
  assert.equal([v.saldo, v.abonado, env.filas('abonos')[0].monto_cop, env.saldo('Wallet USDT')].join(), '0,1100000,1100000,297.45');
  // con 298 USDT = 1.102.600 sí sobran 2.600
  const id2 = entregar(env, [['EQ-000002', 1100000]], { confirmar_minimo: true }).consignaciones[0].id;
  assert.match(env.api('venderConsignacion', { ids: [id2], tipo: 'contado', pagos: [{ medio_id: env.cuenta('Wallet USDT'), monto: 298, tasa: 3700 }] }, env.admin).error, /sobran \$2\.600.*a favor de CLIENTE UNO/s);
});

test('de contado se puede usar el saldo a favor del cliente', () => {
  const env = base();
  env.abono({ tercero_id: UNO, medio_id: env.cuenta('Efectivo'), monto: 700000 });
  const id = entregar(env, [['EQ-000001', 1100000]]).consignaciones[0].id;
  assert.equal(env.falla('venderConsignacion', { ids: [id], tipo: 'contado', pagos: [efectivo(env, 400000)] }), 'VALIDATION', 'sin marcarlo no se usa');
  const v = env.ok('venderConsignacion', { ids: [id], tipo: 'contado', usar_a_favor: true, pagos: [efectivo(env, 400000)] });
  assert.equal([v.saldo, env.ctx.saldosAFavor_()[UNO]].join(), '0,');
  // y el sobrante se calcula después de usar el saldo a favor
  env.abono({ tercero_id: UNO, medio_id: env.cuenta('Efectivo'), monto: 100000 });
  const id2 = entregar(env, [['EQ-000002', 2200000]]).consignaciones[0].id;
  assert.match(env.api('venderConsignacion', { ids: [id2], tipo: 'contado', usar_a_favor: true, pagos: [efectivo(env, 2200000)] }, env.admin).error, /sobran \$100\.000/);
});

test('vender y devolver: del mismo cliente, con fechas posibles y sin repetir', () => {
  const env = base();
  const a = entregar(env, [['EQ-000001', 1100000]], { fecha: '2026-12-15' }).consignaciones[0].id;
  const b = entregar(env, [['EQ-000002', 2200000]], { cliente_id: DOS }).consignaciones[0].id;
  const mal = (d, re) => { const r = env.api('venderConsignacion', Object.assign({ ids: [a], tipo: 'credito', pagos: [] }, d), env.admin); assert.equal(r.code, 'VALIDATION', JSON.stringify(r)); assert.match(r.error, re); };
  mal({ ids: [] }, /Marque al menos un equipo/);
  mal({ ids: [a, b] }, /clientes distintos/);
  mal({ tipo: 'regalo' }, /contado o a crédito/);
  mal({ fecha: '2026-12-14' }, /no puede ser antes de la entrega: .* se entregó el 15-dic-2026/);
  mal({ vence: '2026-12-10' }, /vencimiento no puede ser antes/);
  mal({ precios: { [a]: 0 } }, /Escriba el precio de IPHONE 17/);
  assert.equal(env.falla('devolverConsignacion', { ids: [a], fecha: '2026-12-14' }), 'VALIDATION');
  assert.equal(env.falla('devolverConsignacion', { ids: ['CO-000099'] }), 'CONFLICT');
  assert.equal(env.ok('devolverConsignacion', { ids: [a, a] }).equipos, 1, 'marcado dos veces cuenta una');
});

test('devolvió: vuelve a la bodega de donde salió, o a la que se elija', () => {
  const env = base();
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { bodega_id: 'BO-000002' }));
  const l = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000], ['EQ-000003', 3300000]], { fecha: '2026-12-17' }).consignaciones, de = (n) => l.find((c) => c.equipo_id === 'EQ-00000' + n).id;
  const r = env.ok('devolverConsignacion', { ids: [de(1), de(2)], fecha: '2026-12-19', nota: 'No lo vendió' });
  assert.equal([r.ok, r.equipos, r.bodega, r.abonado, r.a_favor].join('|'), 'true|2|BODEGA UNO y BODEGA DOS|0|0');
  assert.equal(['EQ-000001', 'EQ-000002'].map((id) => { const e = env.fila('equipos', id); return e.estado + ':' + e.bodega_id; }).join(), 'disponible:BO-000001,disponible:BO-000002');
  const c = env.fila('consignaciones', de(1));
  assert.equal([c.estado, c.fecha_cierre, c.venta_id].join('|'), 'devuelta|2026-12-19|');
  const m = env.filas('movimientos_inventario').filter((x) => x.tipo === 'devolución');
  assert.equal(m.map((x) => x.equipo_id + ':' + x.bodega_destino).sort().join(), 'EQ-000001:BO-000001,EQ-000002:BO-000002');
  assert.equal(m[0].nota, 'CLIENTE UNO lo devolvió de la consignación C-0001 · el 19-dic-2026 · No lo vendió');
  assert.equal(env.ok('devolverConsignacion', { ids: [de(3)], bodega_id: 'BO-000002' }).bodega, 'BODEGA DOS');
  assert.equal(env.filas('abonos').length, 0);
  // queda libre: se puede entregar otra vez, con otro número
  assert.equal(entregar(env, [['EQ-000001', 1150000]], { cliente_id: DOS }).lote, 'C-0002');
});

test('devolvió: no se recibe en una bodega de consignación ni en una inactiva; si la de origen ya no está, va a la primera propia', () => {
  const env = base();
  const l = entregar(env, [['EQ-000001', 1100000]]).consignaciones, dest = env.filas('bodegas').find((b) => b.tipo === 'consignacion').id;
  assert.equal(env.falla('devolverConsignacion', { ids: [l[0].id], bodega_id: dest }), 'VALIDATION');
  env.lock((c) => c.actualizar_('bodegas', c.buscar_('bodegas', 'id', 'BO-000001'), { activa: false }));
  assert.equal(env.falla('devolverConsignacion', { ids: [l[0].id], bodega_id: 'BO-000001' }), 'VALIDATION');
  const dos = (activa) => env.lock((c) => c.actualizar_('bodegas', c.buscar_('bodegas', 'id', 'BO-000002'), { activa }));
  dos(false);
  assert.match(env.api('devolverConsignacion', { ids: [l[0].id] }, env.asis).error, /^No hay una bodega propia activa .* El administrador la crea en Inventario › Bodegas\.$/, 'el asistente no puede crearla');
  dos(true);
  assert.equal(env.ok('devolverConsignacion', { ids: [l[0].id] }).bodega, 'BODEGA DOS');
});

test('devolvió con abonos: lo que había pagado queda a su favor y paga la factura más vieja', () => {
  const env = base();
  const v = env.venta(UNO, [['EQ-000002', 2100000]], { fecha: '2026-12-01' }).venta;
  migrada(env, 'CO-000001', 'EQ-000001', 1100000, 400000);
  migrada(env, 'CO-000002', 'EQ-000003', 3300000, 2000000);
  const r = env.ok('devolverConsignacion', { ids: ['CO-000001', 'CO-000002'] });
  // 400.000 + 2.000.000 = 2.400.000 → 2.100.000 a la factura 0001 y 300.000 a favor
  assert.equal(JSON.stringify([r.abonado, r.aplicado, r.a_favor]), JSON.stringify([2400000, [{ numero: '0001', monto_cop: 2100000 }], 300000]));
  assert.equal([env.fila('ventas', v.id).estado, env.filas('abonos').length, env.filas('abonos')[0].origen, env.filas('movimientos_caja').length].join(), 'pagada,1,migracion,0');
  assert.equal(env.ok('getConsignaciones', {}).length, 0);
});

test('corregir una consignación: solo el administrador y solo mientras siga en la calle', () => {
  const env = base();
  const l = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { nota: 'mal' }).consignaciones, de = (n) => l.find((c) => c.equipo_id === 'EQ-00000' + n).id;
  assert.equal(env.falla('editarConsignacion', { id: de(1), precio_pactado: 1200000 }, env.asis), 'FORBIDDEN');
  const r = env.ok('editarConsignacion', { id: de(1), precio_pactado: 1200000, fecha_entrega: '2026-12-18', nota: 'corregida' });
  assert.equal([r.precio_pactado, r.fecha_entrega, r.dias, r.semaforo, r.nota].join('|'), '1200000|2026-12-18|2|rojo|corregida');
  // la fecha y la nota son de toda la entrega (una sola remisión); el precio, solo de ese equipo
  const otro = env.fila('consignaciones', de(2));
  assert.equal([otro.precio_pactado, otro.fecha_entrega, otro.nota].join('|'), '2200000|2026-12-18|corregida');
  const b = env.filas('bitacora').filter((x) => x.accion === 'editarConsignacion');
  assert.equal(b.length, 1);
  assert.equal(JSON.parse(b[0].antes_json).precio_pactado, 1100000);
  // lo que no viene no se toca; guardar sin cambios no llena la bitácora; la nota sí se puede borrar
  env.ok('editarConsignacion', { id: de(1), precio_pactado: 1200000 });
  assert.equal(env.filas('bitacora').filter((x) => x.accion === 'editarConsignacion').length, 1);
  assert.equal(env.ok('editarConsignacion', { id: de(1), nota: '' }).nota, '');
  assert.equal(env.falla('editarConsignacion', { id: de(1), precio_pactado: 900000 }), 'CONFIRMAR');
  assert.equal(env.falla('editarConsignacion', { id: de(1), fecha_entrega: '2026-12-25' }), 'VALIDATION');
  env.ok('devolverConsignacion', { ids: [de(2)], fecha: '2026-12-19' });
  assert.match(env.api('editarConsignacion', { id: de(1), fecha_entrega: '2026-12-20' }, env.admin).error, /no puede ser después del 19-dic-2026/);
  assert.match(env.api('editarConsignacion', { id: de(2), precio_pactado: 1 }, env.admin).error, /ya se devolvió/);
  env.ok('venderConsignacion', { ids: [de(1)], tipo: 'credito', pagos: [] });
  assert.match(env.api('editarConsignacion', { id: de(1), precio_pactado: 1 }, env.admin).error, /se corrige en la factura 0001/);
});

test('si se corrige una entrega que ya se le había enviado al cliente, su remisión vuelve a quedar sin enviar', () => {
  const env = base();
  const l = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]]).consignaciones; entregar(env, [['EQ-000003', 3300000]]);
  const enviadas = () => env.ok('historialConsignaciones', {}).map((c) => c.imei.slice(-1) + (c.soporte_enviado ? 'sí' : 'no') + (c.soporte_fecha ? '*' : '')).sort().join();
  const enviar = () => ['C-0001', 'C-0002'].forEach((id) => env.ok('marcarSoporte', { tipo: 'consignacion', id, enviado: true }, env.asis));
  enviar(); assert.equal(enviadas(), '1sí*,2sí*,3sí*');
  env.ok('editarConsignacion', { id: l[0].id, precio_pactado: 1100000 });
  assert.equal(enviadas(), '1sí*,2sí*,3sí*', 'sin cambios sigue enviada');
  assert.equal(env.ok('editarConsignacion', { id: l[0].id, precio_pactado: 1150000 }).soporte_enviado, false);
  assert.equal(enviadas(), '1no,2no,3sí*', 'toda la entrega (es una sola remisión) y ninguna otra');
  assert.equal(JSON.parse(env.filas('bitacora').filter((x) => x.accion === 'editarConsignacion').pop().antes_json).soporte_enviado, true);
  enviar(); env.ok('editarConsignacion', { id: l[1].id, nota: 'con caja' });
  assert.equal(enviadas(), '1no,2no,3sí*');
});

test('si en Ventas corrigen la fecha de la factura, la fecha en que se vendió la sigue', () => {
  const env = base();
  const [a, b] = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { fecha: '2026-11-20' }).consignaciones.map((c) => c.id);
  const v = env.ok('venderConsignacion', { ids: [a], fecha: '2026-12-15', tipo: 'credito', pagos: [] });
  env.lock((c) => c.actualizar_('ventas', c.buscar_('ventas', 'id', v.id), { fecha: '2026-11-25' }));
  const de = (d) => env.ok('historialConsignaciones', d).filter((c) => c.id === a).map((c) => c.fecha_cierre).join();
  assert.equal(de({}), '2026-11-25');
  assert.equal([de({ desde: '2026-12-01' }), de({ desde: '2026-11-22', hasta: '2026-11-30' })].join('|'), '|2026-11-25', 'sale en el mes de la factura');
  assert.match(env.api('venderConsignacion', { ids: [a], tipo: 'credito', pagos: [] }, env.admin).error, /ya se registró como vendido en la factura 0001 el 25-nov-2026/);
  assert.match(env.api('editarConsignacion', { id: b, fecha_entrega: '2026-11-28' }, env.admin).error, /no puede ser después del 25-nov-2026: ese día ya se había vendido/);
});

test('historial: por periodo, cliente y estado, con la factura y el precio de venta', () => {
  const env = base();
  const nov = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { fecha: '2026-11-28' }).consignaciones, de = (n) => nov.find((c) => c.equipo_id === 'EQ-00000' + n).id;
  env.ok('venderConsignacion', { ids: [de(1)], fecha: '2026-12-05', precios: { [de(1)]: 1120000 }, tipo: 'credito', pagos: [efectivo(env, 20000)] });
  env.ok('devolverConsignacion', { ids: [de(2)], fecha: '2026-11-30' });
  entregar(env, [['EQ-000003', 3300000]], { cliente_id: DOS, fecha: '2026-12-19' }, env.asis);
  const ver = (d) => env.ok('historialConsignaciones', d).map((c) => c.imei.slice(-1) + ':' + c.estado).join();
  assert.equal(ver({}), '3:en_consignacion,1:vendida,2:devuelta', 'de la más nueva a la más vieja');
  assert.equal(ver({ desde: '2026-12-01', hasta: '2026-12-31' }), '3:en_consignacion,1:vendida', 'la de noviembre sale en diciembre porque se vendió en diciembre');
  assert.equal(ver({ desde: '2026-11-01', hasta: '2026-11-30' }), '1:vendida,2:devuelta');
  assert.equal(ver({ cliente_id: DOS }), '3:en_consignacion');
  assert.equal(ver({ estado: 'devuelta' }), '2:devuelta');
  assert.equal(env.falla('historialConsignaciones', { estado: 'perdida' }), 'VALIDATION');
  const [c, a, b] = env.ok('historialConsignaciones', {});
  assert.equal([a.lote, a.cliente, a.producto, a.fecha_entrega, a.fecha_cierre, a.precio_pactado, a.precio_venta, a.venta_numero, a.venta_estado, a.venta_saldo].join('|'), 'C-0001|CLIENTE UNO|IPHONE 17 256GB NEGRO|2026-11-28|2026-12-05|1100000|1120000|0001|abierta|1100000');
  assert.equal([b.fecha_cierre, b.venta_id, b.venta_numero, b.precio_venta, b.bodega_origen].join('|'), '2026-11-30||||BODEGA UNO');
  assert.equal([c.lote, c.usuario, c.dias, c.semaforo, c.saldo, c.soporte_enviado].join('|'), 'C-0002|Asistente|1|amarillo|3300000|false');
  // las tres traen las mismas llaves: lo que no aplica va vacío, nunca ausente
  assert.deepEqual([Object.keys(a), Object.keys(b)], [Object.keys(c), Object.keys(c)]);
  assert.deepEqual([a.dias, a.semaforo, a.saldo, a.abonado], [null, null, null, null]);
});

test('la remisión enviada se marca para toda la entrega y se ve en el historial', () => {
  const env = base();
  entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]]);
  env.ok('marcarSoporte', { tipo: 'consignacion', id: 'C-0001', enviado: true }, env.asis);
  assert.equal(env.ok('historialConsignaciones', {}).every((c) => c.soporte_enviado === true && c.soporte_fecha), true);
});

test('anular la factura: el equipo vuelve a su bodega y la consignación queda devuelta, no abierta', () => {
  const env = base();
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { bodega_id: 'BO-000002' }));
  const id = entregar(env, [['EQ-000001', 1100000]]).consignaciones[0].id;
  const v = env.ok('venderConsignacion', { ids: [id], tipo: 'contado', pagos: [efectivo(env, 1100000)] });
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', v.id), { motivo: 'error', anularPagos: true }, ADMIN));
  assert.equal([env.fila('equipos', 'EQ-000001').estado, env.fila('equipos', 'EQ-000001').bodega_id].join(), 'disponible,BO-000002', 'vuelve a la bodega de donde salió');
  const h = env.ok('historialConsignaciones', {})[0];
  assert.equal([h.estado, h.venta_numero, h.venta_estado].join('|'), 'devuelta|0001|anulada');
  assert.equal(env.saldo('Efectivo'), 0);
  assert.equal(env.ok('getConsignaciones', {}).length, 0);
});

test('anular la factura con sus pagos no borra lo que el cliente había pagado antes de esta app', () => {
  const env = base();
  migrada(env, 'CO-000001', 'EQ-000001', 1100000, 400000);
  const v = env.ok('venderConsignacion', { ids: ['CO-000001'], tipo: 'contado', pagos: [efectivo(env, 700000)] });
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', v.id), { motivo: 'error', anularPagos: true }, ADMIN));
  // los 700.000 se registraron por error con la factura y se anulan; los 400.000 los pagó de verdad y quedan a su favor
  assert.equal(env.ctx.saldosAFavor_()[UNO], 400000);
  assert.equal(env.saldo('Efectivo'), 0);
});

test('si en Ventas devuelven un equipo de la factura, su consignación sale como devuelta y el equipo se puede volver a entregar', () => {
  const env = base();
  const ids = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]]).consignaciones.map((c) => c.id);
  const v = env.ok('venderConsignacion', { ids, tipo: 'credito', pagos: [] });
  env.lock((c) => {
    const l = c.filas_('venta_lineas').find((x) => x.consignacion_id === ids[0]);
    c.reingresarEquipo_(l, '', 'llegó con la pantalla rota', ADMIN);
    c.actualizar_('venta_lineas', l, { devuelta: true });
    c.recalcularVenta_(c.buscar_('ventas', 'id', v.id));
  });
  const h = env.ok('historialConsignaciones', {}), una = (id) => { const c = h.find((x) => x.id === id); return [c.estado, c.fecha_cierre, c.precio_venta, c.venta_numero, c.venta_saldo].join('|'); };
  assert.equal(una(ids[0]), 'devuelta|||0001|2200000', 'la factura queda solo con el otro equipo');
  assert.equal(una(ids[1]), 'vendida|2026-12-20|2200000|0001|2200000');
  assert.deepEqual(['devuelta', 'vendida', 'en_consignacion'].map((estado) => env.ok('historialConsignaciones', { estado }).map((c) => c.id)), [[ids[0]], [ids[1]], []]);
  assert.equal(entregar(env, [['EQ-000001', 1150000]]).lote, 'C-0002');
});

test('asistente: hace todo menos corregir, y ni las respuestas ni los avisos traen costos o ganancia', () => {
  const env = base();
  const r = entregar(env, [['EQ-000001', 1100000], ['EQ-000002', 2200000]], {}, env.asis), ids = r.consignaciones.map((c) => c.id);
  const v = env.ok('venderConsignacion', { ids: [ids[0]], tipo: 'credito', pagos: [efectivo(env, 100000)] }, env.asis);
  const d = env.ok('devolverConsignacion', { ids: [ids[1]] }, env.asis);
  const h = env.ok('historialConsignaciones', {}, env.asis);
  assert.equal(h.length, 2);
  assert.doesNotMatch(JSON.stringify([r, v, d, h]), SECRETO);
  // el administrador recibe un aviso de cada cosa, con su número y su valor
  const avisos = env.filas('notificaciones').filter((n) => n.para === ADMIN.email).map((n) => n.mensaje);
  assert.equal(avisos.length, 3);
  assert.match(avisos[0], /^Asistente: entregó en consignación a CLIENTE UNO 2 equipos por \$3\.300\.000 \(C-0001\)/);
  assert.match(avisos[1], /^Asistente: registró que CLIENTE UNO vendió 1 equipo de la consignación por \$\d\.\d00\.000 \(factura 0001, a crédito\): .*\. Pagó \$100\.000 en Efectivo$/);
  assert.match(avisos[2], /^Asistente: recibió de vuelta 1 equipo de la consignación de CLIENTE UNO en BODEGA UNO/);
  assert.doesNotMatch(avisos.join(' '), SECRETO);
  assert.equal(env.falla('editarConsignacion', { id: ids[0], nota: 'x' }, env.asis), 'FORBIDDEN');
});

test('sin sesión no se puede hacer nada', () => {
  const env = base();
  ['entregarConsignacion', 'venderConsignacion', 'devolverConsignacion', 'editarConsignacion', 'historialConsignaciones'].forEach((a) => assert.equal(env.falla(a, {}, 'inventada'), 'AUTH', a));
});
