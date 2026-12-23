'use strict';
/** Pedidos en USDT, flete y cuentas por pagar. Datos ficticios; las cuentas están hechas a mano en los comentarios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

const PROV = 'TE-000002', IPHONE = 'PR-000001';
let serie = 0;
const imei = () => '3511' + String(++serie).padStart(11, '0');

/** Entorno con saldos: Bancolombia 20.000.000, Efectivo 5.000.000 y 5.000 USDT comprados a 3.500. Tasa de hoy 3.700. */
function compras(costos) {
  const env = base(costos);
  env.lock((c) => {
    c.actualizar_('cuentas', c.buscar_('cuentas', 'id', env.cuenta('Bancolombia')), { saldo_inicial: 20000000 });
    c.actualizar_('cuentas', c.buscar_('cuentas', 'id', env.cuenta('Efectivo')), { saldo_inicial: 5000000 });
    c.actualizar_('cuentas', c.buscar_('cuentas', 'id', env.cuenta('Wallet USDT')), { saldo_inicial: 5000, tasa_inicial: 3500 });
  });
  env.pedido = (extra) => env.ok('guardarPedido', Object.assign({ proveedor_id: PROV, moneda: 'USDT', fecha: '2026-10-01', tasa: 3500, lineas: [{ producto_id: IPHONE, cantidad: 2, valor_unit: 500 }] }, extra || {}));
  env.recibir = (linea, n, sesion) => env.ok('recibirLote', { pedido_linea_id: linea, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: Array.from({ length: n }, () => ({ imei: imei() })) }, sesion);
  env.delPedido = (id) => env.ok('getPedido', { id }).equipos.map((e) => env.fila('equipos', e.id));
  env.pagar = (cxp, monto, tasa, cuenta, extra) => env.ok('pagarProveedor', Object.assign({ cxp_id: cxp, monto, tasa, cuenta_id: env.cuenta(cuenta || 'Wallet USDT') }, extra || {}));
  return env;
}

/** Mensaje y código de una acción que debe fallar. */
function error(env, accion, datos, sesion) {
  const r = env.api(accion, datos, sesion || env.admin);
  assert.equal(r.ok, false, accion + ' debía fallar');
  return r;
}

test('el ejemplo del dueño: 1.000 USDT, 800 a 3.500 al pedir y 200 a 3.700 al llegar, más un flete en USDT que se paga después', () => {
  const env = compras();
  let p = env.pedido({ pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 800, tasa: 3500 } });
  assert.equal([p.numero, p.estado, p.total, p.pagado, p.pendiente, p.unidades].join(), 'P-0001,abierto,1000,800,200,2');
  const merc = p.cuentas[0];
  // El día que ocurrió valía 1.000 × 3.500 = 3.500.000. Hoy: 800 × 3.500 + 200 × 3.700 = 3.540.000 (40.000 más caro)
  assert.equal([merc.concepto, merc.valor_registro_cop, merc.pagado_cop, merc.pendiente_cop, merc.costo_cop, merc.diferencia_cop, merc.estado].join(), 'mercancia,3500000,2800000,740000,3540000,40000,parcial');

  env.recibir(p.lineas[0].id, 2);
  // El flete ocurre el 15 de octubre (60 USDT a 3.600 = 216.000) y queda por pagar; hoy valdría 60 × 3.700 = 222.000 → 111.000 por equipo
  const f = env.ok('registrarFlete', { pedido_id: p.id, fecha: '2026-10-15', valor: 60, moneda: 'USDT', tasa: 3600 });
  assert.equal([f.concepto, f.pedido_numero, f.equipos, f.valor_registro_cop, f.costo_cop, f.por_equipo_cop, f.diferencia_cop, f.estado].join(), 'flete,P-0001,2,216000,222000,111000,6000,pendiente');
  assert.equal(env.delPedido(p.id).map((e) => [e.costo_usdt, e.costo_cop, e.flete_asignado, e.costo_total, e.costo_estimado].join()).join(' '), '500,1770000,111000,1881000,true 500,1770000,111000,1881000,true');

  // Llega y paga los otros 200 a 3.700: la mercancía queda en 3.540.000 (tasa efectiva 3.540); sigue estimado porque falta el flete
  assert.equal(env.pagar(merc.id, 200, 3700).estado, 'pagada');
  p = env.ok('getPedido', { id: p.id });
  assert.equal([p.pagado, p.pendiente, p.costos.mercancia_cop, p.costos.tasa_efectiva, p.costos.estimado].join(), '1000,0,3540000,3540,true');

  // Paga el flete a 3.800: 60 × 3.800 = 228.000 → 114.000 por equipo. Costo de cada uno: 1.770.000 + 114.000 = 1.884.000
  const g = env.pagar(f.id, 60, 3800);
  assert.equal([g.estado, g.costo_cop, g.diferencia_cop].join(), 'pagada,228000,12000');
  assert.equal(env.delPedido(p.id).map((e) => [e.costo_cop, e.flete_asignado, e.costo_total, e.costo_estimado].join()).join(' '), '1770000,114000,1884000,false 1770000,114000,1884000,false');
  p = env.ok('getPedido', { id: p.id });
  assert.equal([p.estado, p.flete_cop, p.costo_cop, p.costos.flete_por_equipo, p.estimado, p.lineas[0].costo_equipo_cop].join(), 'recibido,228000,3768000,114000,false,1884000');
  assert.equal(env.saldo('Wallet USDT'), 5000 - 800 - 200 - 60);
  // La línea de tiempo del dinero: cada pago con su fecha y su tasa
  assert.equal(p.cuentas[0].pagos.map((x) => [x.fecha, x.monto, x.tasa, x.monto_cop, x.cuenta, x.salio, x.moneda_cuenta].join()).join(' '), '2026-10-01,800,3500,2800000,Wallet USDT,800,USDT 2026-12-20,200,3700,740000,Wallet USDT,200,USDT');
});

test('deuda en USDT pagada desde una cuenta en pesos: salen monto × tasa y el 4x1000 es un gasto aparte, no sube el costo', () => {
  const env = compras();
  const p = env.pedido(), merc = p.cuentas[0];
  env.recibir(p.lineas[0].id, 2);
  // 300 × 3.710 = 1.113.000; 4x1000 = 4.452
  let c = env.pagar(merc.id, 300, 3710, 'Bancolombia');
  assert.equal([c.pagado, c.pendiente, c.pagado_cop, c.pagos[0].cuenta, c.pagos[0].salio, c.pagos[0].moneda_cuenta].join(), '300,700,1113000,Bancolombia,1113000,COP');
  assert.equal(env.saldo('Bancolombia'), 20000000 - 1113000 - 4452);
  assert.equal(env.filas('gastos').map((g) => [g.origen, g.valor, g.anulado].join()).join(), 'gmf,4452,false');
  // Costo: 1.113.000 + 700 × 3.700 = 3.703.000 → 1.851.500 cada uno (sin el 4x1000)
  assert.equal(env.delPedido(p.id).map((e) => e.costo_total).join(), '1851500,1851500');
  // Con el 4x1000 apagado a mano no se cobra; desde Efectivo tampoco
  c = env.pagar(merc.id, 100, 3700, 'Bancolombia', { gmf: false });
  c = env.pagar(merc.id, 100, 3700, 'Efectivo');
  assert.equal([env.saldo('Bancolombia'), env.saldo('Efectivo')].join(), [20000000 - 1113000 - 4452 - 370000, 5000000 - 370000].join());
  // Pagar más de lo que falta no se puede: 1.000 − 500 = 500
  const r = error(env, 'pagarProveedor', { cxp_id: merc.id, monto: 500.01, tasa: 3700, cuenta_id: env.cuenta('Efectivo') });
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /solo falta 500 USDT y está pagando 500,01 USDT/);

  // Anular el primer pago devuelve la plata (con su 4x1000), la deuda y el costo: 200 × 3.700 + 800 × 3.700 = 3.700.000
  c = env.ok('anularPagoProveedor', { id: c.pagos[0].id, motivo: 'cuenta equivocada' });
  assert.equal([c.pagado, c.pendiente, c.estado, c.pagos.length, c.pagos_anulados.length].join(), '200,800,parcial,2,1');
  assert.match(c.pagos_anulados[0].nota, /Anulado: cuenta equivocada/);
  assert.equal(env.saldo('Bancolombia'), 20000000 - 370000);
  assert.equal(env.filas('gastos')[0].anulado, true);
  assert.equal(env.delPedido(p.id).map((e) => e.costo_total).join(), '1850000,1850000');
  assert.equal(env.falla('anularPagoProveedor', { id: c.pagos_anulados[0].id, motivo: 'x' }), 'VALIDATION', 'no se anula dos veces');
});

test('un equipo vendido antes de terminar de pagar: su ganancia cambia con el pago y vuelve si se anula', () => {
  const env = compras();
  let p = env.pedido({ pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 800, tasa: 3500 } });
  env.recibir(p.lineas[0].id, 2);
  const eq = env.delPedido(p.id)[0];
  // Costo estimado 1.770.000; se vende en 2.000.000 → gana 230.000
  const v = env.venta('TE-000001', [[eq.id, 2000000]]).venta;
  assert.equal(env.fila('ventas', v.id).utilidad, 230000);
  // El saldo se paga a 3.900: 2.800.000 + 780.000 = 3.580.000 → 1.790.000 cada uno → gana 210.000
  const c = env.pagar(p.cuentas[0].id, 200, 3900);
  assert.equal([env.fila('equipos', eq.id).costo_total, env.fila('ventas', v.id).utilidad].join(), '1790000,210000');
  env.ok('anularPagoProveedor', { id: c.pagos[1].id, motivo: 'no salió' });
  assert.equal([env.fila('equipos', eq.id).costo_total, env.fila('ventas', v.id).utilidad].join(), '1770000,230000');
  // Un flete que aparece después de vender también cuenta: 50.000 / 2 = 25.000 menos de ganancia
  env.ok('registrarFlete', { pedido_id: p.id, valor: 50000, moneda: 'COP' });
  assert.equal(env.fila('ventas', v.id).utilidad, 205000);
  p = env.ok('getPedido', { id: p.id });
  assert.equal(p.equipos.map((e) => e.estado).join(), 'vendido,disponible');
});

test('pedido y flete pagados de una vez al guardar; en pesos no hay tasa que valga', () => {
  const env = compras();
  const p = env.ok('guardarPedido', {
    proveedor_id: PROV, moneda: 'COP', fecha: '2026-12-10', nota: 'mayorista local', lineas: [{ producto_id: IPHONE, cantidad: 3, valor_unit: 3200000.4 }],
    pago: { cuenta_id: env.cuenta('Bancolombia'), monto: 5000000 }, flete: { valor: 90000, moneda: 'COP', pago: { cuenta_id: env.cuenta('Efectivo') } }
  });
  assert.equal([p.moneda, p.total, p.pagado, p.pendiente, p.flete_cop, p.costo_cop, p.tasa_efectiva, p.estimado].join(), 'COP,9600000,5000000,4600000,90000,9690000,1,false');
  assert.equal([p.cuentas[0].tasa_registro, p.cuentas[0].valor_registro_cop, p.cuentas[0].diferencia_cop, p.cuentas[0].pagos[0].tasa].map(String).join(), 'null,9600000,0,null');
  assert.equal([p.cuentas[1].concepto, p.cuentas[1].estado, p.cuentas[1].por_equipo_cop, p.cuentas[1].pagos[0].fecha].join(), 'flete,pagada,30000,2026-12-10');
  assert.equal([env.saldo('Bancolombia'), env.saldo('Efectivo')].join(), [20000000 - 5000000 - 20000, 5000000 - 90000].join());
  // Se paga lo que falta desde la wallet: 4.600.000 ÷ 3.700 = 1.243,24 USDT; en la caja queda por los mismos 4.600.000
  const c = env.pagar(p.cuentas[0].id, 4600000, 3700, 'Wallet USDT');
  assert.equal([c.estado, c.pagado_cop, c.pagos[1].salio, c.pagos[1].moneda_cuenta].join(), 'pagada,9600000,1243.24,USDT');
  const m = env.filas('movimientos_caja').find((x) => x.ref_id === c.pagos[1].id);
  assert.equal([m.tipo, m.monto, m.monto_cop, m.nota].join(), 'pago_proveedor,-1243.24,-4600000,Mercancía del pedido P-0001 · PROVEEDOR UNO');
  // Los equipos en pesos salen a 3.200.000 + 30.000
  env.recibir(p.lineas[0].id, 3);
  assert.equal(env.delPedido(p.id).map((e) => [e.costo_usdt, e.costo_total, e.costo_estimado].join()).join(' '), ',3230000,false ,3230000,false ,3230000,false');
});

test('editar el pedido después de pagar: ajusta la deuda, no baja de lo recibido y avisa si queda pagado de más', () => {
  const env = compras();
  let p = env.pedido({ lineas: [{ producto_id: IPHONE, cantidad: 3, valor_unit: 500 }, { categoria: 'iPad', modelo: 'ipad air m3', capacidad: '128', color: 'gris', cantidad: 1, valor_unit: 560 }], pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 1000, tasa: 3500 } });
  assert.equal([p.total, p.pendiente].join(), '2060,1060');
  assert.equal([p.lineas[1].producto, p.lineas[1].categoria].join(), 'IPAD AIR M3 128GB GRIS,iPad');
  const [a, b] = p.lineas;
  env.recibir(a.id, 2);
  assert.equal(env.ok('getPedido', { id: p.id }).estado, 'recibido parcial');

  // Lo que ya llegó manda
  const editar = (datos) => Object.assign({ id: p.id }, datos);
  assert.match(error(env, 'guardarPedido', editar({ lineas: [{ id: a.id, cantidad: 1, valor_unit: 500 }, { id: b.id, cantidad: 1, valor_unit: 560 }] })).error, /ya llegaron 2: la cantidad no puede ser menor/);
  assert.match(error(env, 'guardarPedido', editar({ lineas: [{ id: b.id, cantidad: 1, valor_unit: 560 }] })).error, / ya llegaron 2: ese renglón no se puede quitar/);
  assert.match(error(env, 'guardarPedido', editar({ lineas: [{ id: a.id, producto_id: b.producto_id, cantidad: 3, valor_unit: 500 }] })).error, /no se puede cambiar por otro producto/);
  assert.match(error(env, 'guardarPedido', editar({ moneda: 'COP', lineas: [{ id: a.id, cantidad: 3, valor_unit: 500 }] })).error, /ya tiene pagos en USDT/);
  assert.equal(env.falla('guardarPedido', editar({ pago: { cuenta_id: env.cuenta('Efectivo'), monto: 1 } })), 'VALIDATION', 'los pagos de un pedido que ya existe van por Pagar');
  assert.equal(env.falla('guardarPedido', editar({ lineas: [{ id: 'LP-000099', cantidad: 1, valor_unit: 1 }] })), 'VALIDATION', 'renglón de otro pedido');

  // Baja el precio a 480 y quita el iPad: 3 × 480 = 1.440; pagado 1.000 → faltan 440
  p = env.ok('guardarPedido', editar({ lineas: [{ id: a.id, cantidad: 3, valor_unit: 480 }] }));
  assert.equal([p.total, p.pagado, p.pendiente, p.unidades, p.lineas.length, p.lineas[1].anulada].join(), '1440,1000,440,3,2,true');
  // Costo: 1.000 × 3.500 + 440 × 3.700 = 5.128.000 → × 480 / 1.440 = 1.709.333 cada uno
  assert.equal(env.delPedido(p.id).map((e) => e.costo_total).join(), '1709333,1709333');
  assert.equal(p.cuentas[0].valor_registro_cop, 1440 * 3500, 'conserva la tasa del día del pedido');

  // Quedan solo los 2 que llegaron: 960 < 1.000 pagados → pide permiso y muestra 40 a favor
  const r = error(env, 'guardarPedido', editar({ lineas: [{ id: a.id, cantidad: 2, valor_unit: 480 }] }));
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_exceso');
  assert.match(r.error, /queda en 960 USDT y ya pagó 1\.000 USDT: quedan 40 USDT pagados de más/);
  p = env.ok('guardarPedido', editar({ confirmar_exceso: true, lineas: [{ id: a.id, cantidad: 2, valor_unit: 480 }] }));
  assert.equal([p.estado, p.cuentas[0].estado, p.cuentas[0].a_favor, p.cuentas[0].pendiente, p.cuentas[0].costo_cop].join(), 'recibido,pagada,40,0,3360000');
  assert.equal(env.delPedido(p.id).map((e) => e.costo_total).join(), '1680000,1680000', '480 × 3.500');

  // Cambiar solo la nota o el proveedor no toca lo demás; el proveedor pasa a la deuda, los pagos y los equipos
  env.sembrar('terceros', [{ id: 'TE-000009', nombre: 'PROVEEDOR DOS', tipo: 'proveedor', activo: true }]);
  p = env.ok('guardarPedido', editar({ nota: 'corregido', proveedor_id: 'TE-000009' }));
  assert.equal([p.nota, p.proveedor, p.total, p.numero, p.fecha, p.cuentas[0].proveedor].join(), 'corregido,PROVEEDOR DOS,960,P-0001,2026-10-01,PROVEEDOR DOS');
  assert.equal([env.filas('pagos_proveedor')[0].proveedor_id, env.delPedido(p.id)[0].proveedor_id].join(), 'TE-000009,TE-000009');
});

test('cerrar un pedido con faltantes: lo que no llegó sale del pedido y de la deuda, y el flete es de los que llegaron', () => {
  const env = compras();
  let p = env.pedido({ lineas: [{ producto_id: IPHONE, cantidad: 3, valor_unit: 560 }], pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 900, tasa: 3600 }, flete: { valor: 45, moneda: 'USDT' } });
  assert.match(error(env, 'cerrarPedido', { id: p.id }).error, /no ha llegado nada/);
  env.recibir(p.lineas[0].id, 1);
  const r = error(env, 'cerrarPedido', { id: p.id });
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_cierre');
  assert.match(r.error, /no llegó: 2 IPHONE 17 256GB NEGRO\. .*baja de 1\.680 USDT a 560 USDT\. Como ya pagó 900 USDT, quedan 340 USDT pagados de más/);
  p = env.ok('cerrarPedido', { id: p.id, motivo: 'agotado', confirmar_cierre: true });
  assert.equal([p.estado, p.total, p.unidades, p.recibidas, p.pendiente, p.cuentas[0].a_favor].join(), 'cerrado,560,1,1,0,340');
  assert.match(p.nota, /No llegó: 2 IPHONE 17 256GB NEGRO \(agotado\)/);
  // Costo del que llegó: 560 × 3.600 = 2.016.000 + todo el flete 45 × 3.700 = 166.500 → 2.182.500
  assert.equal(env.delPedido(p.id).map((e) => [e.costo_cop, e.flete_asignado, e.costo_total].join()).join(), '2016000,166500,2182500');
  assert.equal(env.ok('pedidosAbiertos').length, 0);
  assert.equal(env.falla('recibirLote', { pedido_linea_id: p.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: imei() }] }), 'VALIDATION', 'cerrado no recibe más');
  assert.match(error(env, 'cerrarPedido', { id: p.id, confirmar_cierre: true }).error, /ya llegó todo/);
  // Si después sí aparece, se sube la cantidad y vuelve a quedar abierto
  p = env.ok('guardarPedido', { id: p.id, lineas: [{ id: p.lineas[0].id, cantidad: 2, valor_unit: 560 }] });
  assert.equal([p.estado, p.total, p.pendiente].join(), 'recibido parcial,1120,220');
});

test('anular un pedido: pide permiso para anular sus pagos, devuelve la plata y no deja si ya llegó algo', () => {
  const env = compras();
  let p = env.pedido({ pago: { cuenta_id: env.cuenta('Bancolombia'), monto: 500, tasa: 3500 }, flete: { valor: 40, moneda: 'USDT', pago: { cuenta_id: env.cuenta('Wallet USDT'), tasa: 3500 } } });
  assert.equal(env.falla('anularPedido', { id: p.id }), 'VALIDATION', 'el motivo es obligatorio');
  let r = error(env, 'anularPedido', { id: p.id, motivo: 'no despacharon' });
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,anular_pagos');
  assert.match(r.error, /tiene 2 pagos por \$1\.890\.000/); // 500 × 3.500 + 40 × 3.500
  // Si uno ya está conciliado con el banco, además pide ese permiso
  env.lock((c) => { const m = c.filas_('movimientos_caja').filter((x) => x.tipo === 'pago_proveedor')[0]; c.actualizar_('movimientos_caja', m, { conciliado: true }); });
  r = error(env, 'anularPedido', { id: p.id, motivo: 'no despacharon', anular_pagos: true });
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  assert.equal(env.saldo('Bancolombia'), 20000000 - 1750000 - 7000, 'sin permiso no cambia nada');
  assert.equal(env.ok('anularPedido', { id: p.id, motivo: 'no despacharon', anular_pagos: true, confirmar_conciliado: true }).ok, true);
  assert.equal([env.saldo('Bancolombia'), env.saldo('Wallet USDT')].join(), '20000000,5000');
  p = env.ok('getPedido', { id: p.id });
  assert.equal([p.estado, p.pagado, p.pendiente, p.costo_cop, p.cuentas.map((c) => c.estado).join('+')].join(), 'anulado,0,0,0,anulada+anulada');
  assert.equal(env.ok('listarPorPagar').cuentas.length, 0);
  assert.equal(env.ok('listarPedidos').length + ',' + env.ok('listarPedidos', { estado: 'todos' }).length, '0,1');
  assert.equal(env.falla('guardarPedido', { id: p.id, nota: 'x' }), 'VALIDATION');
  assert.equal(env.falla('registrarFlete', { pedido_id: p.id, valor: 1, moneda: 'USDT' }), 'VALIDATION');

  const q = env.pedido();
  assert.equal(q.numero, 'P-0002', 'el número del anulado no se reutiliza');
  env.recibir(q.lineas[0].id, 1);
  assert.match(error(env, 'anularPedido', { id: q.id, motivo: 'x' }).error, /ya llegó 1 equipo: no se puede anular/);
  assert.match(error(env, 'guardarPedido', { id: q.id, lineas: [{ producto_id: IPHONE, cantidad: 1, valor_unit: 500 }] }).error, / ya llegó 1: ese renglón no se puede quitar/);
});

test('flete para equipos escogidos: partes iguales, conserva el flete puesto a mano y al anularlo todo vuelve a como estaba', () => {
  const env = compras([1000000, 2000000, '']);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { flete_asignado: 40000, costo_total: 1040000 }));
  // 75.001 pesos entre 2: 37.501 cada uno (la fracción se redondea)
  let f = env.ok('registrarFlete', { equipos_ids: ['EQ-000001', 'EQ-000002', 'EQ-000001'], concepto: 'Aduana', valor: 75001, moneda: 'COP', fecha: '2026-12-10', proveedor_id: PROV, pago: { cuenta_id: env.cuenta('Efectivo') } });
  assert.equal([f.concepto, f.equipos, f.por_equipo_cop, f.estado, f.pedido_id, f.equipos_texto, f.pagos[0].fecha].join('|'), 'Aduana|2|37501|pagada||2 IPHONE 17 256GB NEGRO|2026-12-10');
  assert.equal([1, 2, 3].map((n) => env.fila('equipos', 'EQ-00000' + n).costo_total).join(), '1077501,2037501,');
  // Un segundo costo, en USDT y sin pagar, se suma: 20 × 3.700 = 74.000 → 37.000 cada uno
  const s = env.ok('registrarFlete', { equipos_ids: 'EQ-000001,EQ-000002', concepto: 'Seguro', valor: 20, moneda: 'USDT' });
  assert.equal([env.fila('equipos', 'EQ-000001').costo_total, env.fila('equipos', 'EQ-000001').costo_estimado].join(), '1114501,true');
  // Se corrige el valor a 10 USDT → 18.500 cada uno; luego se anula
  env.ok('guardarPorPagar', { id: s.id, valor: 10 });
  assert.equal(env.fila('equipos', 'EQ-000002').costo_total, 2000000 + 37501 + 18500);
  env.ok('anularPorPagar', { id: s.id, motivo: 'repetido' });
  assert.equal([1, 2].map((n) => env.fila('equipos', 'EQ-00000' + n).costo_total).join(), '1077501,2037501');
  assert.match(error(env, 'anularPorPagar', { id: f.id, motivo: 'x' }).error, /tiene 1 pago\. Primero anule el pago/);
  f = env.ok('anularPagoProveedor', { id: f.pagos[0].id, motivo: 'x' });
  env.ok('anularPorPagar', { id: f.id, motivo: 'x' });
  assert.equal([1, 2].map((n) => env.fila('equipos', 'EQ-00000' + n).costo_total).join(), '1040000,2000000', 'el flete puesto a mano no se pierde');
  assert.equal(env.fila('equipos', 'EQ-000001').costo_estimado, false);
  // Datos que no se aceptan
  assert.equal(env.falla('registrarFlete', { valor: 10, moneda: 'USDT' }), 'VALIDATION', 'sin pedido ni equipos');
  assert.equal(env.falla('registrarFlete', { equipos_ids: ['EQ-000099'], valor: 10, moneda: 'USDT' }), 'VALIDATION');
  assert.equal(env.falla('registrarFlete', { equipos_ids: ['EQ-000001'], concepto: 'Mercancía', valor: 10, moneda: 'USDT' }), 'VALIDATION');
});

test('la deuda de un arreglo se paga aquí, pero se corrige y se anula desde la ficha del equipo', () => {
  const env = compras();
  const enc = env.hoja('reparaciones').datos[0]; // esta columna la agrega y la llena el módulo de equipos
  if (!enc.includes('cxp_id')) enc.push('cxp_id');
  const d = env.ok('guardarPorPagar', { concepto: 'servicio técnico', proveedor_id: PROV, moneda: 'COP', valor: 480000 });
  assert.equal(d.arreglo_equipo_id, '', 'suelta: se corrige aquí');
  env.sembrar('reparaciones', [{ id: 'RE-000001', equipo_id: 'EQ-000001', fecha: '2026-12-19', descripcion: 'Teclado', valor_cop: 480000, cxp_id: d.id, anulada: false }]);
  env.ctx.reiniciarCache_();
  assert.equal(env.ok('listarPorPagar').cuentas[0].arreglo_equipo_id, 'EQ-000001');
  assert.match(error(env, 'guardarPorPagar', { id: d.id, valor: 100000 }).error, /es del arreglo del equipo/);
  assert.match(error(env, 'anularPorPagar', { id: d.id, motivo: 'x' }).error, /es del arreglo del equipo/);
  assert.equal(env.pagar(d.id, 480000, undefined, 'Efectivo').estado, 'pagada');
});

test('deudas sueltas y totales de lo que se debe: cada una en su moneda y todo a la tasa de hoy', () => {
  const env = compras();
  const p = env.pedido({ pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 800, tasa: 3500 } }); // faltan 200 USDT
  let d = env.ok('guardarPorPagar', { concepto: 'Servicio técnico', proveedor_id: PROV, moneda: 'COP', valor: 350000, vence: '2027-01-05', nota: '3 pantallas' });
  assert.equal([d.concepto, d.vence, d.equipos, d.valor_registro_cop, d.pendiente_cop, d.estado, d.por_equipo_cop].map(String).join(), 'Servicio técnico,2027-01-05,0,350000,350000,pendiente,null');
  // Pesos pagados desde la wallet: 100.000 ÷ 3.700 = 27,03 USDT
  d = env.pagar(d.id, 100000, 3700);
  assert.equal([d.pendiente, d.estado, d.pagos[0].salio].join(), '250000,parcial,27.03');
  assert.equal(env.filas('movimientos_caja').find((m) => m.ref_id === d.pagos[0].id).monto_cop, -100000, 'la caja cuadra con el pago');
  let r = env.ok('listarPorPagar');
  // 200 USDT × 3.700 = 740.000, más 250.000
  assert.equal([r.cuentas.length, r.pendiente_usdt, r.pendiente_cop, r.total_cop, r.tasa].join(), '2,200,250000,990000,3700');
  assert.equal(env.ok('listarPorPagar', { proveedor_id: 'TE-000001' }).cuentas.length, 0);

  assert.match(error(env, 'guardarPorPagar', { id: d.id, valor: 90000 }).error, /Ya pagó \$100\.000/);
  assert.match(error(env, 'guardarPorPagar', { id: d.id, moneda: 'USDT', valor: 100 }).error, /primero anúlelos/);
  assert.match(error(env, 'guardarPorPagar', { id: p.cuentas[0].id, valor: 1 }).error, /edite el pedido/);
  assert.match(error(env, 'anularPorPagar', { id: p.cuentas[0].id, motivo: 'x' }).error, /anule el pedido/);
  assert.equal(env.falla('guardarPorPagar', { concepto: '', moneda: 'COP', valor: 1 }), 'VALIDATION');
  assert.equal(env.falla('guardarPorPagar', { concepto: 'x', moneda: 'COP', valor: 1, fecha: '2026-12-10', vence: '2026-12-01' }), 'VALIDATION');
  d = env.ok('guardarPorPagar', { id: d.id, valor: 100000, concepto: 'Pantallas' });
  assert.equal([d.concepto, d.valor, d.estado, d.vence, d.nota].join(), 'Pantallas,100000,pagada,2027-01-05,3 pantallas', 'solo cambia lo que se manda');
  assert.equal(error(env, 'pagarProveedor', { cxp_id: d.id, monto: 1, cuenta_id: env.cuenta('Efectivo') }).error, 'Pantallas ya está pagada.');
  assert.equal([env.ok('listarPorPagar', { estado: 'pagada' }).cuentas.length, env.ok('listarPorPagar', { estado: 'todas' }).cuentas.length].join(), '1,2');
  const e = env.ok('guardarPorPagar', { concepto: 'Prueba', moneda: 'USDT', valor: 10 });
  env.ok('anularPorPagar', { id: e.id, motivo: 'era de prueba' });
  assert.equal(env.falla('pagarProveedor', { cxp_id: e.id, monto: 1, cuenta_id: env.cuenta('Efectivo') }), 'VALIDATION');
  r = env.ok('listarPorPagar', { estado: 'todas' });
  assert.equal(r.cuentas.filter((c) => c.estado === 'anulada').map((c) => [c.pendiente, c.costo_cop, c.diferencia_cop].join()).join(), '0,0,0');
  assert.equal([r.pendiente_usdt, r.total_cop].join(), '200,740000', 'lo pagado y lo anulado no suman');
});

test('una deuda suelta puede ser un gasto; la de un pedido, un flete, unos equipos o un arreglo no: esa va al costo', () => {
  const env = compras([1000000, 2000000]), cat = env.filas('categorias_gasto').find((c) => c.nombre === 'Publicidad y ventas').id, si = { es_gasto: true, categoria_id: cat };
  const gasto = () => env.filas('gastos').filter((g) => g.anulado !== true && g.origen === 'por_pagar').map((g) => [g.ref_id, g.fecha, g.descripcion, g.valor].join(' ')).join(' · ');
  const d = env.ok('guardarPorPagar', { concepto: 'Pauta de noviembre', proveedor_id: PROV, moneda: 'COP', valor: 200000, fecha: '2026-11-30' });
  assert.equal([d.gasto, gasto()].join('|'), '|', 'si no lo dicen, no es un gasto');
  assert.equal(env.ok('guardarPorPagar', Object.assign({ id: d.id }, si)).gasto.categoria, 'Publicidad y ventas');
  assert.equal(gasto(), d.id + ' 2026-11-30 Pauta de noviembre 200000');
  assert.equal(env.ok('listarPorPagar').cuentas[0].gasto.categoria_id, cat);

  const p = env.pedido(), flete = env.ok('registrarFlete', { pedido_id: p.id, valor: 10, moneda: 'USDT' }), equipos = env.ok('registrarFlete', { equipos_ids: ['EQ-000001'], concepto: 'Aduana', valor: 5000, moneda: 'COP' });
  [flete, equipos].forEach((c) => {
    assert.match(error(env, 'guardarPorPagar', Object.assign({ id: c.id }, si)).error, /suma al costo de los equipos: no se puede marcar como gasto/);
    assert.equal(env.ok('guardarPorPagar', { id: c.id, nota: 'guía 1', es_gasto: false }).gasto, null, 'decir que no lo es no estorba');
  });
  assert.match(error(env, 'guardarPorPagar', Object.assign({ id: p.cuentas[0].id }, si)).error, /edite el pedido/);
  const arreglo = env.ok('guardarReparacion', { equipo_id: 'EQ-000002', descripcion: 'Pantalla', valor_cop: 90000, por_pagar: true, proveedor_id: PROV }), suya = env.filas('cuentas_por_pagar').slice(-1)[0];
  assert.equal([!!arreglo, suya.valor].join(), 'true,90000');
  assert.match(error(env, 'guardarPorPagar', Object.assign({ id: suya.id }, si)).error, /es del arreglo del equipo/);
  assert.equal(gasto(), d.id + ' 2026-11-30 Pauta de noviembre 200000', 'sigue siendo el único');
  assert.equal([env.fila('equipos', 'EQ-000001').costo_total, env.fila('equipos', 'EQ-000002').costo_total].join(), '1005000,2090000', 'el flete y el arreglo van al costo, como siempre');
});

test('un gasto que se paga con lo que sobró de un pedido vale lo que de verdad se pagó', () => {
  const env = compras(), a = conSobrante(env), deA = a.cuentas[0]; // sobran 1.000 USDT, pagados en promedio a 3.620
  const cat = env.filas('categorias_gasto').find((c) => c.nombre === 'Publicidad y ventas').id;
  const d = env.ok('guardarPorPagar', { concepto: 'Comisión', proveedor_id: PROV, moneda: 'USDT', valor: 300, es_gasto: true, categoria_id: cat }), vale = () => env.fila('gastos', d.gasto.id).valor;
  assert.equal(vale(), 1110000, '300 × 3.700');
  const r = env.ok('usarSobrante', { cxp_id: deA.id, a_cxp_id: d.id });
  assert.equal([vale(), env.ok('listarGastos', { id: d.gasto.id }).gastos[0].pago.texto].join(), '1086000,Pagado', '300 × 3.620');
  env.ok('anularPagoProveedor', { id: r.pagos[2].id, motivo: 'era para otro' });
  assert.equal([vale(), env.ok('listarGastos', { id: d.gasto.id }).gastos[0].pago.texto].join(), '1110000,Por pagar');
});

test('la tasa de cada día: la deuda queda con la del día en que ocurrió y el pago sin tasa toma la de su fecha', () => {
  const env = compras();
  env.sembrar('tasas_dia', [{ fecha: '2026-10-01 08:00', tasa_usdt_hoy: 3480 }, { fecha: '2026-10-01 17:00', tasa_usdt_hoy: 3510 }, { fecha: '2026-11-20 09:00', tasa_usdt_hoy: 3620 }]);
  const p = env.pedido({ tasa: '' });
  assert.equal([p.cuentas[0].tasa_registro, p.cuentas[0].valor_registro_cop].join(), '3510,3510000', 'la última de ese día');
  assert.equal(JSON.stringify(p.tasas), '{"2026-10-01":3510,"2026-11-20":3620}');
  let c = env.ok('pagarProveedor', { cxp_id: p.cuentas[0].id, monto: 100, fecha: '2026-11-22', cuenta_id: env.cuenta('Wallet USDT') });
  assert.equal(c.pagos[0].tasa, 3620, 'dos días antes hubo registro');
  // Un día viejo del que no quedó registro: se pide la tasa. Con la de hoy (3.700) el costo quedaría mal sin que nadie lo notara
  const sinTasa = error(env, 'pagarProveedor', { cxp_id: p.cuentas[0].id, monto: 100, fecha: '2026-11-28', cuenta_id: env.cuenta('Wallet USDT') });
  assert.equal(sinTasa.code + ': ' + sinTasa.error, 'VALIDATION: No quedó guardada la tasa del 28-nov-2026: escriba a cuánto estaba el USDT ese día.');
  assert.equal(env.filas('pagos_proveedor').length, 1, 'no quedó nada a medias');
  c = env.pagar(p.cuentas[0].id, 100, 3655, 'Wallet USDT', { fecha: '2026-11-28' });
  assert.equal(c.pagos[1].monto_cop, 365500);
  assert.equal(env.falla('pagarProveedor', { cxp_id: p.cuentas[0].id, monto: 100, tasa: 37, cuenta_id: env.cuenta('Wallet USDT') }), 'VALIDATION');
  assert.equal(env.falla('pagarProveedor', { cxp_id: p.cuentas[0].id, monto: 100, fecha: '2026-12-21', cuenta_id: env.cuenta('Wallet USDT') }), 'VALIDATION', 'fecha futura');
  // Al cambiar la fecha del pedido la deuda toma la tasa del nuevo día; al cambiar otra cosa, la conserva
  assert.equal(env.ok('guardarPedido', { id: p.id, fecha: '2026-11-20' }).cuentas[0].tasa_registro, 3620);
  assert.equal(env.ok('guardarPedido', { id: p.id, nota: 'x' }).cuentas[0].tasa_registro, 3620);
  assert.equal(env.ok('guardarPedido', { id: p.id, fecha: '2026-08-15' }).cuentas[0].tasa_registro, 3620, 'de ese día no se sabe: queda la que tenía');
  const cta = p.cuentas_pago.find((x) => x.cuenta === 'Wallet USDT');
  assert.equal([cta.saldo, cta.costo_usdt_promedio, cta.gmf].join(), '5000,3500,false');
});

test('anotar algo de un día viejo sin escribir la tasa: la pide en el pedido, el flete y la deuda, y no deja nada a medias', () => {
  const env = compras(), viejo = { fecha: '2026-08-15', moneda: 'USDT' }, wallet = env.cuenta('Wallet USDT');
  const pedido = Object.assign({ proveedor_id: PROV, lineas: [{ producto_id: IPHONE, cantidad: 2, valor_unit: 500 }] }, viejo);
  const pide = (accion, datos) => assert.match(error(env, accion, datos).error, /No quedó guardada la tasa del 15-ago-2026/, accion);
  pide('guardarPedido', pedido);
  pide('guardarPorPagar', Object.assign({ concepto: 'Saldo anterior', valor: 300 }, viejo));
  pide('registrarFlete', Object.assign({ equipos_ids: ['EQ-000001'], valor: 10 }, viejo));
  pide('guardarPedido', { proveedor_id: PROV, fecha: '2026-08-15', moneda: 'COP', lineas: pedido.lineas, flete: { valor: 20, moneda: 'USDT' } });
  assert.equal(['pedidos', 'pedido_lineas', 'cuentas_por_pagar', 'pagos_proveedor', 'movimientos_caja'].map((h) => env.filas(h).length).join(), '0,0,0,0,0');
  // Con la tasa escrita una sola vez basta: vale para la deuda, para el pago de ese mismo día y para el flete
  let p = env.ok('guardarPedido', Object.assign({ tasa: 4100, pago: { cuenta_id: wallet, monto: 400 }, flete: { valor: 20, moneda: 'USDT', pago: { cuenta_id: wallet } } }, pedido));
  assert.equal([p.cuentas[0].tasa_registro, p.cuentas[0].pagos[0].tasa, p.cuentas[1].tasa_registro, p.cuentas[1].pagos[0].tasa].join(), '4100,4100,4100,4100');
  p = env.ok('guardarPedido', Object.assign({ pago: { cuenta_id: wallet, monto: 400, tasa: 4050 } }, pedido));
  assert.equal([p.cuentas[0].tasa_registro, p.cuentas[0].pagos[0].monto_cop].join(), '4050,1620000');
  // La del pago no sirve para el flete si se pagó otro día
  pide('registrarFlete', Object.assign({ pedido_id: p.id, valor: 10, pago: { cuenta_id: wallet, tasa: 3700, fecha: '2026-12-01' } }, viejo));
  assert.match(error(env, 'registrarFlete', { pedido_id: p.id, valor: 10, moneda: 'USDT', fecha: '2026-12-10', vence: '2026-12-01', tasa: 3700 }).error, /vencimiento no puede ser anterior/);
});

test('el pago y su salida de la caja valen lo mismo, también cuando la cuenta da medio peso', () => {
  const env = compras();
  const p = env.pedido();
  // 370,01 × 3.850 = 1.424.538,5 → 1.424.539 en los dos lados; en 10,03 × 3.750 = 37.612,5 → 37.613
  [[370.01, 3850, 1424539], [10.03, 3750, 37613]].forEach(([usdt, tasa, cop]) => {
    const pago = env.pagar(p.cuentas[0].id, usdt, tasa).pagos.pop();
    assert.equal([pago.monto_cop, env.filas('movimientos_caja').find((m) => m.ref_id === pago.id).monto_cop].join(), [cop, -cop].join());
  });
});

test('vincular equipos que ya estaban: su costo pasa a salir del pedido; al sacarlos vuelven a faltar y recuperan el costo que tenían', () => {
  const env = compras();
  const v = env.venta('TE-000001', [['EQ-000001', 2000000]]).venta; // costo 1.000.000 → gana 1.000.000
  let p = env.pedido({ pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 1000, tasa: 3500 } }); // 500 × 3.500 = 1.750.000 cada uno
  const linea = p.lineas[0].id;
  assert.equal(p.candidatos, undefined);
  assert.equal(env.ok('getPedido', { id: p.id, candidatos: true }).candidatos.map((e) => e.id + ':' + e.estado).join(), 'EQ-000001:vendido,EQ-000002:disponible,EQ-000003:disponible');
  assert.match(error(env, 'vincularEquipos', { pedido_linea_id: linea, equipos_ids: ['EQ-000001', 'EQ-000002', 'EQ-000003'] }).error, /solo faltan 2/);
  p = env.ok('vincularEquipos', { pedido_linea_id: linea, equipos_ids: ['EQ-000001'] });
  assert.equal(env.ok('getPedido', { id: p.id, candidatos: true }).candidatos.length, 2, 'el vinculado ya no sale');
  assert.equal([p.estado, p.recibidas, p.equipos[0].imei, p.equipos[0].costo_total].join(), 'recibido parcial,1,350000000000001,1750000');
  assert.equal([env.fila('ventas', v.id).utilidad, env.fila('equipos', 'EQ-000001').proveedor_id].join(), '250000,TE-000002');
  assert.match(error(env, 'vincularEquipos', { pedido_linea_id: linea, equipos_ids: ['EQ-000001'] }).error, /ya es de un pedido: 350000000000001/);
  // Otro producto: pregunta antes
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPad', modelo: 'IPAD AIR', capacidad: '128GB', color: 'GRIS' }]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { producto_id: 'PR-000002' }));
  assert.equal(error(env, 'vincularEquipos', { pedido_linea_id: linea, equipos_ids: ['EQ-000002'] }).campo, 'confirmar_producto');
  p = env.ok('vincularEquipos', { pedido_linea_id: linea, equipos_ids: ['EQ-000002'], confirmar_producto: true });
  assert.equal([p.estado, env.fila('equipos', 'EQ-000002').costo_total].join(), 'recibido,1750000');
  // Se sacan los dos: el pedido vuelve a estar por llegar, y cada uno recupera su costo, su proveedor y la ganancia de su venta
  p = env.ok('desvincularEquipos', { equipos_ids: ['EQ-000001', 'EQ-000002'] });
  assert.equal([p.estado, p.recibidas, p.equipos.length].join(), 'abierto,0,0');
  assert.equal(p.desvinculados.map((e) => e.imei + ':' + e.costo_total).join(), '350000000000001:1000000,350000000000002:2000000');
  assert.equal(['EQ-000001', 'EQ-000002'].map((id) => { const e = env.fila('equipos', id); return [e.costo_cop, e.costo_usdt, e.costo_total, e.proveedor_id, e.costo_estimado].join('/'); }).join(), '1000000//1000000//false,2000000//2000000//false');
  assert.equal(env.fila('ventas', v.id).utilidad, 1000000);
  assert.equal(env.falla('desvincularEquipos', { equipos_ids: ['EQ-000003'] }), 'VALIDATION');
  // Uno que tenía el flete puesto a mano lo recupera; uno que entró con el pedido se queda sin costo, y su venta sin ganancia calculada
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { flete_asignado: 50000, costo_total: 3050000 }));
  env.ok('vincularEquipos', { pedido_linea_id: linea, equipos_ids: ['EQ-000003'] });
  env.recibir(linea, 1);
  const nuevo = env.delPedido(p.id).find((e) => e.id !== 'EQ-000003'), w = env.venta('TE-000001', [[nuevo.id, 2000000]]).venta;
  assert.equal([env.fila('equipos', 'EQ-000003').costo_total, env.fila('ventas', w.id).utilidad].join(), '1750000,250000');
  env.ok('desvincularEquipos', { equipos_ids: ['EQ-000003', nuevo.id] });
  const e3 = env.fila('equipos', 'EQ-000003');
  assert.equal([e3.costo_cop, e3.flete_asignado, e3.costo_total].join(), '3000000,50000,3050000');
  assert.equal([env.fila('equipos', nuevo.id).costo_total, env.fila('ventas', w.id).utilidad].join(), ',');
  // Si mientras estuvo en el pedido se le registró otro flete (30.000), al salir queda con los dos: 3.000.000 + 50.000 + 30.000
  const total = () => env.fila('equipos', 'EQ-000003').costo_total, otra = env.pedido({ lineas: [{ producto_id: IPHONE, cantidad: 1, valor_unit: 500 }] }).lineas[0].id;
  env.ok('vincularEquipos', { pedido_linea_id: otra, equipos_ids: ['EQ-000003'] });
  env.ok('registrarFlete', { equipos_ids: ['EQ-000003'], valor: 30000, moneda: 'COP' });
  env.ok('desvincularEquipos', { equipos_ids: ['EQ-000003'] });
  assert.equal(total(), 3080000);
  // y otra ida y vuelta no lo suma dos veces
  env.ok('vincularEquipos', { pedido_linea_id: otra, equipos_ids: ['EQ-000003'] });
  env.ok('desvincularEquipos', { equipos_ids: ['EQ-000003'] });
  assert.equal(total(), 3080000);
});

/** Pedido P-0001: 3 a 500 USDT, pagados 900 a 3.500 (3.150.000) y 600 a 3.800 (2.280.000): 1.500 USDT = 5.430.000, promedio 3.620. Llega 1 y se cierra: sobran 1.000. */
function conSobrante(env) {
  const p = env.pedido({ lineas: [{ producto_id: IPHONE, cantidad: 3, valor_unit: 500 }] }), merc = p.cuentas[0];
  env.pagar(merc.id, 900, 3500, 'Wallet USDT', { fecha: '2026-10-01' });
  env.pagar(merc.id, 600, 3800, 'Wallet USDT', { fecha: '2026-11-01' });
  env.recibir(p.lineas[0].id, 1);
  return env.ok('cerrarPedido', { id: p.id, confirmar_cierre: true });
}

test('lo pagado de más se usa en otro pedido del mismo proveedor: sin mover plata y a la tasa a la que de verdad se pagó', () => {
  const env = compras(), a = conSobrante(env), deA = a.cuentas[0];
  assert.equal([deA.valor, deA.pagado, deA.a_favor, deA.pagado_cop, deA.costo_cop, env.delPedido(a.id)[0].costo_total].join(), '500,1500,1000,5430000,1810000,1810000');
  assert.equal(JSON.stringify(a.a_favor), JSON.stringify([{ cxp_id: deA.id, deuda: 'Mercancía del pedido P-0001', pedido_id: a.id, valor: 1000, proveedor_id: PROV, proveedor: 'PROVEEDOR UNO', moneda: 'USDT', deudas: [] }]));
  // Otro pedido de 2 × 400 = 800 USDT, sin pagar: cada uno cuesta 400 × 3.700 = 1.480.000 estimado. Uno se vende en 1.700.000 → gana 220.000
  const b = env.pedido({ fecha: '2026-12-10', tasa: 3650, lineas: [{ producto_id: IPHONE, cantidad: 2, valor_unit: 400 }] }), deB = b.cuentas[0];
  env.recibir(b.lineas[0].id, 2);
  const v = env.venta('TE-000001', [[env.delPedido(b.id)[0].id, 1700000]]).venta, wallet = env.saldo('Wallet USDT'), movs = env.filas('movimientos_caja').length;
  assert.equal(env.fila('ventas', v.id).utilidad, 220000);

  // Lo que no se puede
  const usar = (d) => error(env, 'usarSobrante', Object.assign({ cxp_id: deA.id }, d));
  env.sembrar('terceros', [{ id: 'TE-000009', nombre: 'PROVEEDOR DOS', tipo: 'proveedor', activo: true }]);
  const deOtro = env.pedido({ proveedor_id: 'TE-000009' }).cuentas[0], enPesos = env.ok('guardarPorPagar', { concepto: 'Accesorios', proveedor_id: PROV, moneda: 'COP', valor: 500000 });
  assert.equal(JSON.stringify(env.ok('listarPorPagar').a_favor[0].deudas), JSON.stringify([{ cxp_id: deB.id, deuda: 'Mercancía del pedido P-0002', pedido_id: b.id, valor: 800 }]), 'ofrece las del mismo proveedor en la misma moneda');
  assert.match(usar({}).error, /Elija en qué deuda lo va a usar o a qué cuenta/);
  assert.match(usar({ a_cxp_id: deB.id, cuenta_id: env.cuenta('Efectivo') }).error, /Elija en qué deuda/);
  assert.match(usar({ a_cxp_id: deOtro.id }).error, /solo se puede usar en otra deuda del mismo proveedor/);
  assert.match(usar({ a_cxp_id: enPesos.id }).error, /está en USDT: solo se puede usar en otra deuda en USDT/);
  assert.match(usar({ a_cxp_id: deA.id }).error, /no tiene nada por pagar/);
  assert.match(usar({ a_cxp_id: deB.id, monto: 1000.01 }).error, /solo hay 1\.000 USDT pagados de más/);
  assert.match(usar({ a_cxp_id: deB.id, monto: 900 }).error, /De Mercancía del pedido P-0002 solo falta 800 USDT/);
  assert.equal([usar({ a_cxp_id: 'CP-999999' }).code, usar({ a_cxp_id: deB.id, monto: -5 }).code, usar({ a_cxp_id: deB.id, monto: 'mil' }).code, usar({ a_cxp_id: deB.id, fecha: '2027-01-01' }).code].join(), 'VALIDATION,VALIDATION,VALIDATION,VALIDATION');
  assert.match(error(env, 'usarSobrante', { cxp_id: deB.id, a_cxp_id: deA.id }).error, /En Mercancía del pedido P-0002 no hay nada pagado de más/);
  assert.equal(env.filas('pagos_proveedor').length, 2, 'nada quedó a medias');

  // Se usa: 800 a 3.620 = 2.896.000 → los de P-0002 cuestan 400 × 3.620 = 1.448.000 y el de P-0001 sigue en 1.810.000
  const r = env.ok('usarSobrante', { cxp_id: deA.id, a_cxp_id: deB.id });
  assert.equal([r.pagado, r.a_favor, r.pagado_cop, r.costo_cop, r.estado].join(), '700,200,2534000,1810000,pagada');
  const sale = r.pagos[2], b2 = env.ok('getPedido', { id: b.id }), entra = b2.cuentas[0].pagos[0];
  assert.equal([sale.tipo, sale.monto, sale.tasa, sale.monto_cop, sale.cuenta, sale.salio, sale.cruce.deuda, sale.cruce.pedido_id].map(String).join(), ['usado', -800, 3620, -2896000, '', null, 'Mercancía del pedido P-0002', b.id].map(String).join());
  assert.equal([entra.tipo, entra.monto, entra.tasa, entra.monto_cop, entra.cruce.deuda].join(), 'cruce,800,3620,2896000,Mercancía del pedido P-0001');
  assert.equal([b2.pendiente, b2.costo_cop, b2.estimado, b2.tasa_efectiva].join(), '0,2896000,false,3620');
  assert.equal(env.delPedido(b.id).map((e) => e.costo_total + '/' + e.costo_estimado).join(), '1448000/false,1448000/false');
  assert.equal([env.delPedido(a.id)[0].costo_total, env.fila('ventas', v.id).utilidad].join(), '1810000,252000');
  // No salió plata de ninguna cuenta y entre los dos pedidos sigue estando todo lo pagado
  assert.equal([env.saldo('Wallet USDT'), env.filas('movimientos_caja').length].join(), [wallet, movs].join());
  assert.equal(r.pagado_cop + b2.cuentas[0].pagado_cop, 5430000);

  // Mientras exista el cruce no se tocan los pagos de donde salió ni se cambia de proveedor
  assert.match(error(env, 'anularPagoProveedor', { id: r.pagos[0].id, motivo: 'x' }).error, /Lo que pagó de más en Mercancía del pedido P-0001 ya se usó en Mercancía del pedido P-0002\. Primero anule ese cruce/);
  assert.match(error(env, 'guardarPedido', { id: b.id, proveedor_id: 'TE-000009' }).error, /tiene un cruce con otra deuda de ese proveedor/);
  assert.match(error(env, 'guardarPedido', { id: a.id, proveedor_id: 'TE-000009' }).error, /tiene un cruce/);
  // Se anula desde cualquiera de los dos lados y todo vuelve a como estaba
  env.ok('anularPagoProveedor', { id: entra.id, motivo: 'era para otro' });
  const otra = env.ok('getPedido', { id: a.id }).cuentas[0];
  assert.equal([otra.pagado, otra.a_favor, otra.pagos.length, otra.pagos_anulados[0].tipo].join(), '1500,1000,2,usado');
  assert.equal([env.ok('getPedido', { id: b.id }).pendiente, env.delPedido(b.id)[0].costo_total, env.fila('ventas', v.id).utilidad, env.delPedido(a.id)[0].costo_total].join(), '800,1480000,220000,1810000');
  assert.equal(env.falla('anularPagoProveedor', { id: sale.id, motivo: 'x' }), 'VALIDATION', 'la otra mitad ya quedó anulada');

  // Un pedido que se anula devuelve lo que venía de otro
  const c = env.pedido({ fecha: '2026-12-12', tasa: 3650 }); // P-0004, de 1.000 USDT
  env.ok('usarSobrante', { cxp_id: deA.id, a_cxp_id: c.cuentas[0].id, monto: 250.5 });
  assert.equal(env.ok('listarPorPagar').a_favor.map((x) => x.valor).join(), '749.5');
  assert.match(error(env, 'anularPedido', { id: c.id, motivo: 'no hubo' }).error, /vuelve a aparecer en la cuenta o en el pedido de donde salió/);
  env.ok('anularPedido', { id: c.id, motivo: 'no hubo', anular_pagos: true });
  assert.equal(env.ok('listarPorPagar').a_favor.map((x) => x.valor).join(), '1000');
});

test('lo pagado de más que devuelve el proveedor: entra a la cuenta y deja de contar como pagado', () => {
  const env = compras(), a = conSobrante(env), deA = a.cuentas[0], costo = () => env.delPedido(a.id)[0].costo_total;
  const devuelto = (d) => env.ok('usarSobrante', Object.assign({ cxp_id: deA.id, fecha: '2026-12-15' }, d));
  assert.equal(env.saldo('Wallet USDT'), 5000 - 1500);
  // A la wallet vuelve a la tasa a la que se pagó: 600 a 3.620 = 2.172.000. El equipo cuesta lo mismo
  let r = devuelto({ cuenta_id: env.cuenta('Wallet USDT'), monto: 600, nota: 'TX 1' });
  assert.equal([r.pagado, r.a_favor, r.pagado_cop, costo(), env.saldo('Wallet USDT')].join(), '900,400,3258000,1810000,4100');
  const m = env.filas('movimientos_caja').pop(), d = r.pagos[2];
  assert.equal([m.tipo, m.monto, m.tasa, m.monto_cop, m.nota].join(), 'pago_proveedor,600,3620,2172000,Devolución · Mercancía del pedido P-0001 · PROVEEDOR UNO');
  assert.equal([d.tipo, d.monto, d.monto_cop, d.cuenta, d.salio, d.nota].join(), 'devolucion,-600,-2172000,Wallet USDT,-600,TX 1');
  assert.match(error(env, 'anularPagoProveedor', { id: r.pagos[0].id, motivo: 'x' }).error, /ya se lo devolvieron\. Primero anule esa devolución/);
  const conciliado = (si) => env.lock((c) => c.actualizar_('movimientos_caja', c.buscar_('movimientos_caja', 'id', m.id), { conciliado: si }));
  conciliado(true);
  assert.match(error(env, 'anularPagoProveedor', { id: d.id, motivo: 'x' }).error, /^La devolución del 15-dic-2026 por 600 USDT ya está en una conciliación del banco\..* ¿Anularla de todas formas\?$/);
  conciliado(false);
  // A una cuenta en pesos, por lo que llegó: 400 a 3.700 = 1.480.000 (sin 4x1000, porque entra). Costó 3.258.000 − 1.480.000 = 1.778.000
  assert.match(error(env, 'usarSobrante', { cxp_id: deA.id, cuenta_id: env.cuenta('Bancolombia'), fecha: '2026-12-15' }).error, /No quedó guardada la tasa del 15-dic-2026/);
  assert.match(error(env, 'usarSobrante', { cxp_id: deA.id, cuenta_id: env.cuenta('Bancolombia'), tasa: 9000 }).error, /Le devolvieron \$3\.600\.000 y en total había pagado \$3\.258\.000/);
  r = devuelto({ cuenta_id: env.cuenta('Bancolombia'), tasa: 3700 });
  assert.equal([r.pagado, r.a_favor, r.pagado_cop, r.costo_cop, costo(), env.saldo('Bancolombia')].join(), '500,0,1778000,1778000,1778000,21480000');
  // Un pago que se hace después de la devolución sí se puede anular: no era parte de lo devuelto
  const sube = (n) => env.ok('guardarPedido', { id: a.id, lineas: [{ id: a.lineas[0].id, cantidad: 1, valor_unit: n }] });
  sube(600);
  const otro = env.pagar(deA.id, 100, 3700).pagos.pop();
  assert.equal([otro.tipo, env.ok('anularPagoProveedor', { id: otro.id, motivo: 'no era' }).pendiente].join(), 'pago,100');
  assert.match(error(env, 'anularPagoProveedor', { id: r.pagos[0].id, motivo: 'x' }).error, /Primero anule esa devolución/);
  sube(500);
  assert.equal([env.ok('listarPorPagar').a_favor.length, env.falla('usarSobrante', { cxp_id: deA.id, cuenta_id: env.cuenta('Efectivo') })].join(), '0,VALIDATION');
  // Anular las dos devoluciones deja todo como estaba
  r.pagos.filter((x) => x.tipo === 'devolucion').forEach((x) => env.ok('anularPagoProveedor', { id: x.id, motivo: 'no llegó' }));
  assert.equal([costo(), env.saldo('Bancolombia'), env.saldo('Wallet USDT'), env.ok('getPedido', { id: a.id }).cuentas[0].a_favor].join(), '1810000,20000000,3500,1000');

  // En pesos: 2 × 3.000.000 pagados, llega 1. De los 3.000.000 que sobran, 1.000.000 paga otra deuda y el resto vuelve en USDT a 3.700 (540,54)
  const p = env.pedido({ moneda: 'COP', lineas: [{ producto_id: IPHONE, cantidad: 2, valor_unit: 3000000 }], pago: { cuenta_id: env.cuenta('Bancolombia'), monto: 6000000, gmf: false } }), cxp = p.cuentas[0].id;
  env.recibir(p.lineas[0].id, 1);
  env.ok('cerrarPedido', { id: p.id, confirmar_cierre: true });
  const fundas = env.ok('guardarPorPagar', { concepto: 'Fundas', proveedor_id: PROV, moneda: 'COP', valor: 1000000 });
  assert.equal(env.ok('usarSobrante', { cxp_id: cxp, a_cxp_id: fundas.id }).a_favor, 2000000);
  assert.equal(env.ok('listarPorPagar', { estado: 'pagada' }).cuentas.find((x) => x.id === fundas.id).pagos[0].cruce.deuda, 'Mercancía del pedido P-0002');
  assert.match(error(env, 'anularPorPagar', { id: fundas.id, motivo: 'x' }).error, /tiene 1 pago/);
  r = env.ok('usarSobrante', { cxp_id: cxp, cuenta_id: env.cuenta('Wallet USDT'), tasa: 3700 });
  assert.equal([r.a_favor, r.pagado, r.pagos[2].salio, env.filas('movimientos_caja').pop().monto_cop, env.delPedido(p.id)[0].costo_total].join(), '0,3000000,-540.54,2000000,3000000');
});

test('lo que devuelve el proveedor y lo que se cruza se entiende también en bancos, en el historial y en la copia de Excel', () => {
  const env = compras(), a = conSobrante(env), deA = a.cuentas[0], b = env.pedido();
  env.ok('usarSobrante', { cxp_id: deA.id, a_cxp_id: b.cuentas[0].id, monto: 700 });
  env.ok('usarSobrante', { cxp_id: deA.id, cuenta_id: env.cuenta('Bancolombia'), tasa: 3700 });
  const visto = (m) => [m.tipo_texto, m.detalle, m.monto].join();
  assert.equal(visto(env.ok('getMovimientos', { cuenta_id: env.cuenta('Bancolombia') }).movimientos[0]), 'Devolución de proveedor,Devolución de PROVEEDOR UNO · pedido P-0001,1110000');
  assert.equal(visto(env.ok('getMovimientos', { cuenta_id: env.cuenta('Wallet USDT') }).movimientos[0]), 'Pago a proveedor,Pago a PROVEEDOR UNO · pedido P-0001,-600');
  const h = env.ok('getBitacora').filter((x) => x.accion === 'usarSobrante');
  assert.equal(h.map((x) => x.accion_texto).join(), 'Usó lo pagado de más,Usó lo pagado de más');
  assert.match(h[0].detalle, /Devuelto a: Bancolombia;.*Valor: 300 USDT; Tasa: \$3\.700; Valor \(pesos\): \$1\.110\.000$/);
  assert.match(h[1].detalle, /^Deuda: Mercancía del pedido P-0001; Usado en: Mercancía del pedido P-0002;.*Valor: 700 USDT/);
  const hoja = env.ok('exportarTodo').hojas.filter((x) => x.nombre === 'Pagos a proveedores')[0], i = hoja.encabezados.indexOf('Se cruza con (código)');
  assert.equal(hoja.filas.map((f) => f[i]).filter(Boolean).join(), 'PG-000004,PG-000003');
});

test('numeración: P-0001 automático, el que se escribe a mano no se repite', () => {
  const env = compras();
  assert.equal([env.pedido().numero, env.pedido({ numero: 'FAC 88' }).numero, env.pedido().numero].join(), 'P-0001,FAC 88,P-0002');
  assert.equal(env.falla('guardarPedido', { numero: 'fac 88', proveedor_id: PROV, moneda: 'USDT', lineas: [{ producto_id: IPHONE, cantidad: 1, valor_unit: 1 }] }), 'CONFLICT');
  const p = env.ok('listarPedidos', { texto: 'fac 88' })[0];
  env.ok('anularPedido', { id: p.id, motivo: 'x' });
  assert.equal(env.pedido({ numero: 'FAC 88' }).numero, 'FAC 88', 'el de un anulado sí se puede volver a escribir');
  assert.equal(env.ok('listarPedidos', { desde: '2026-10-02' }).length, 0);
  assert.equal(env.ok('listarPedidos', { texto: 'iphone 17' }).length, 3);
});

test('productos nuevos en el pedido: no crea dos veces el mismo y no acepta datos incompletos', () => {
  const env = compras();
  const p = env.pedido({ lineas: [{ modelo: ' iphone 17 ', capacidad: '256 gb', color: 'negro', cantidad: 1, valor_unit: 10.005 }, { categoria: 'Watch', modelo: 'Apple Watch Series 11', capacidad: '46 mm', color: 'Negro', cantidad: 2, valor_unit: 390 }] });
  assert.equal([p.lineas[0].producto_id, p.lineas[1].producto, p.lineas[1].categoria, p.total].join(), 'PR-000001,APPLE WATCH SERIES 11 46MM NEGRO,Watch,790.01');
  const falla = (lineas) => env.falla('guardarPedido', { proveedor_id: PROV, moneda: 'USDT', lineas });
  assert.equal([falla([]), falla(undefined), falla([{ cantidad: 1, valor_unit: 1 }]), falla([{ producto_id: IPHONE, cantidad: 1.5, valor_unit: 1 }]), falla([{ producto_id: IPHONE, cantidad: 1 }]), falla([{ producto_id: 'PR-9', cantidad: 1, valor_unit: 1 }])].join(), Array(6).fill('VALIDATION').join());
  assert.equal(env.falla('guardarPedido', { moneda: 'USDT', lineas: [{ producto_id: IPHONE, cantidad: 1, valor_unit: 1 }] }), 'VALIDATION', 'sin proveedor');
  assert.equal(env.falla('guardarPedido', { proveedor_id: PROV, moneda: 'EUR', lineas: [{ producto_id: IPHONE, cantidad: 1, valor_unit: 1 }] }), 'VALIDATION');
  const antes = env.filas('pedidos').length;
  assert.equal(env.falla('guardarPedido', { proveedor_id: PROV, moneda: 'USDT', lineas: [{ modelo: 'NUEVO', cantidad: 1, valor_unit: 100 }], pago: { cuenta_id: env.cuenta('Efectivo'), monto: 200 } }), 'VALIDATION', 'paga más de lo que vale');
  assert.equal([env.filas('pedidos').length - antes, env.filas('productos').some((x) => x.modelo === 'NUEVO')].join(), '0,false', 'si el pago no sirve, no queda ni el pedido ni el producto');
});

test('un pago conciliado con el banco pide permiso antes de anularse, y un reintento no paga dos veces', () => {
  const env = compras();
  const p = env.pedido(), datos = { cxp_id: p.cuentas[0].id, monto: 100, tasa: 3700, cuenta_id: env.cuenta('Bancolombia') };
  const a = env.api('pagarProveedor', datos, env.admin, 'op-1'), b = env.api('pagarProveedor', datos, env.admin, 'op-1');
  assert.equal([a.ok, b.ok, b.repetida, env.filas('pagos_proveedor').length].join(), 'true,true,true,1');
  env.lock((c) => c.actualizar_('movimientos_caja', c.filas_('movimientos_caja')[0], { conciliado: true }));
  const pago = a.data.pagos[0].id, r = error(env, 'anularPagoProveedor', { id: pago, motivo: 'x' });
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  assert.match(r.error, /^El pago del .* ya está en una conciliación del banco\..* ¿Anularlo de todas formas\?$/);
  assert.equal(env.ok('anularPagoProveedor', { id: pago, motivo: 'x', confirmar_conciliado: true }).pagado, 0);
});

test('la madrugada valora lo que falta por pagar con la tasa del día; lo pagado no cambia', () => {
  const env = compras();
  const p = env.pedido({ pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 800, tasa: 3500 } });
  env.recibir(p.lineas[0].id, 2);
  env.fijarParametro('tasa_usdt_hoy', 4000);
  env.ctx.recalcularEstimados_();
  // 2.800.000 + 200 × 4.000 = 3.600.000 → 1.800.000 cada uno
  assert.equal(env.delPedido(p.id).map((e) => e.costo_total).join(), '1800000,1800000');
});

test('el asistente: solo ve qué falta por llegar y recibe contra el pedido, sin un solo valor', () => {
  const env = compras();
  const p = env.pedido({ nota: 'nota privada', lineas: [{ producto_id: IPHONE, cantidad: 2, valor_unit: 517.33 }], pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 100, tasa: 3517 } });
  const crudo = env.api('pedidosAbiertos', {}, env.asis);
  assert.equal(crudo.ok, true);
  const a = crudo.data[0];
  assert.equal([a.numero, a.proveedor, a.lineas[0].producto, a.lineas[0].cantidad, a.lineas[0].recibidos, a.lineas[0].faltan].join(), 'P-0001,PROVEEDOR UNO,IPHONE 17 256GB NEGRO,2,0,2');
  assert.equal(JSON.stringify(crudo).match(/517|usdt|cop|valor|costo|moneda|tasa|total|privada/i), null);
  assert.deepEqual(Object.keys(a), ['id', 'numero', 'fecha', 'proveedor_id', 'proveedor', 'lineas']);

  const r = env.recibir(a.lineas[0].id, 1, env.asis);
  assert.equal(JSON.stringify(r).match(/costo|usdt|flete|517/i), null);
  assert.equal([env.delPedido(p.id)[0].costo_usdt, env.ok('pedidosAbiertos', {}, env.asis)[0].lineas[0].faltan].join(), '517.33,1');
  assert.match(env.ok('getNotificaciones').map((n) => n.mensaje).join('|'), /Asistente: recibió un lote de 1 IPHONE 17/);
  // Se pasa de lo que falta: el mensaje no deja ver valores
  const e = error(env, 'recibirLote', { pedido_linea_id: a.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: imei() }, { imei: imei() }] }, env.asis);
  assert.match(e.error, /solo falta 1 por recibir y está registrando 2/);
  assert.equal(/\$|USDT|517/.test(e.error), false);
  // Dos personas recibiendo a la vez: el que llega de último
  env.recibir(a.lineas[0].id, 1, env.asis);
  assert.match(error(env, 'recibirLote', { pedido_linea_id: a.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: imei() }] }, env.asis).error, /P-0001 ya llegó todo: no falta ninguno por recibir/);

  // Lo demás del módulo no lo puede usar, ni mandando datos completos
  const cxp = p.cuentas[0].id;
  const intentos = {
    guardarPedido: { proveedor_id: PROV, moneda: 'USDT', lineas: [{ producto_id: IPHONE, cantidad: 1, valor_unit: 1 }] }, listarPedidos: {}, getPedido: { id: p.id }, cerrarPedido: { id: p.id }, anularPedido: { id: p.id, motivo: 'x' },
    registrarFlete: { pedido_id: p.id, valor: 1, moneda: 'USDT' }, listarPorPagar: {}, guardarPorPagar: { concepto: 'x', moneda: 'COP', valor: 1 }, anularPorPagar: { id: cxp, motivo: 'x' },
    pagarProveedor: { cxp_id: cxp, monto: 1, cuenta_id: env.cuenta('Efectivo') }, anularPagoProveedor: { id: p.cuentas[0].pagos[0].id, motivo: 'x' },
    vincularEquipos: { pedido_linea_id: a.lineas[0].id, equipos_ids: ['EQ-000001'] }, desvincularEquipos: { equipos_ids: ['EQ-000004'] },
    usarSobrante: { cxp_id: cxp, cuenta_id: env.cuenta('Efectivo') }
  };
  Object.keys(intentos).forEach((k) => {
    const x = env.api(k, intentos[k], env.asis);
    assert.equal([x.ok, x.code].join(), 'false,FORBIDDEN', k);
    assert.equal(/\$|USDT|517/.test(x.error), false, k);
  });
  // Tampoco puede escribir el costo al recibir
  assert.equal(env.falla('recibirEquipo', { imei: imei(), producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000001', costo_usdt: 500 }, env.asis), 'FORBIDDEN');
  assert.equal(env.filas('cuentas_por_pagar').length, 1);
});
