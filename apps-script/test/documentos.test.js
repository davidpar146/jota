'use strict';
/** Documentos para el cliente: remisión, recibo, consignación, estado de cuenta y lista de precios. Datos ficticios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { base, ADMIN } = require('./base');

const suma = (filas, k) => filas.reduce((s, x) => s + x[k], 0);

/** Todas las llaves de una respuesta, a cualquier profundidad. */
function llaves(x, r = new Set()) {
  if (Array.isArray(x)) x.forEach((y) => llaves(y, r));
  else if (x && typeof x === 'object') Object.keys(x).forEach((k) => { r.add(k); llaves(x[k], r); });
  return r;
}

test('valor en letras: ciento un, veintiún mil, un millón, mil millones…', () => {
  const { ctx } = base();
  const casos = {
    0: 'Cero pesos', 1: 'Un peso', 16: 'Dieciséis pesos', 21: 'Veintiún pesos', 22: 'Veintidós pesos', 31: 'Treinta y un pesos', 100: 'Cien pesos', 101: 'Ciento un pesos',
    115: 'Ciento quince pesos', 500: 'Quinientos pesos', 999: 'Novecientos noventa y nueve pesos', 1000: 'Mil pesos', 1001: 'Mil un pesos', 2000: 'Dos mil pesos',
    21000: 'Veintiún mil pesos', 31500: 'Treinta y un mil quinientos pesos', 100000: 'Cien mil pesos', 101000: 'Ciento un mil pesos', 730000: 'Setecientos treinta mil pesos',
    999999: 'Novecientos noventa y nueve mil novecientos noventa y nueve pesos',
    1000000: 'Un millón de pesos', 1000001: 'Un millón un pesos', 1100000: 'Un millón cien mil pesos', 2000000: 'Dos millones de pesos',
    3540000: 'Tres millones quinientos cuarenta mil pesos', 21000000: 'Veintiún millones de pesos', 101000000: 'Ciento un millones de pesos',
    1000000000: 'Mil millones de pesos', 1001000000: 'Mil un millones de pesos', 2500300040: 'Dos mil quinientos millones trescientos mil cuarenta pesos', 1000000000000: 'Un billón de pesos'
  };
  Object.keys(casos).forEach((n) => assert.equal(ctx.docsEnLetras_(Number(n)), casos[n] + ' M/CTE', n));
});

test('remisión a crédito: los precios suman el total y los pagos suman lo abonado', () => {
  const env = base();
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000001'), { documento: '900000001-1', direccion: 'Calle 1 # 2-03', ciudad: 'Bogotá', nota: 'cliente difícil' }));
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { procedencia: 'usado', bateria_pct: 87, serie: 'SERIE0002' }));
  const v = env.venta('TE-000001', [['EQ-000001', 1100000], ['EQ-000002', 2150000]], { fecha: '2026-12-10', observacion: 'Entregado en el local' }).venta;
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 500000, fecha: '2026-12-12' });
  const r = env.ok('datosRemision', { venta_id: v.id });
  // 1.100.000 + 2.150.000 = 3.250.000; menos 500.000 = 2.750.000. Plazo del cliente: 15 días → 25-dic
  assert.deepEqual([r.numero, r.fecha, r.forma_pago, r.vence, r.total_cop, r.abonado, r.saldo, r.anulada, r.hoy], ['0001', '2026-12-10', 'Crédito', '2026-12-25', 3250000, 500000, 2750000, false, '2026-12-20']);
  assert.equal(suma(r.equipos, 'precio_cop'), r.total_cop);
  assert.equal(suma(r.pagos, 'monto_cop'), r.abonado);
  assert.deepEqual(JSON.parse(JSON.stringify(r.cliente)), { id: 'TE-000001', nombre: 'CLIENTE UNO', documento: '900000001-1', direccion: 'Calle 1 # 2-03', ciudad: 'Bogotá', telefono: '573000000001', correo: '' });
  assert.deepEqual(JSON.parse(JSON.stringify(r.equipos)), [
    { producto: 'IPHONE 17 256GB NEGRO', imei: '350000000000001', serie: '', procedencia: 'nuevo', bateria_pct: null, precio_cop: 1100000 },
    { producto: 'IPHONE 17 256GB NEGRO', imei: '350000000000002', serie: 'SERIE0002', procedencia: 'usado', bateria_pct: 87, precio_cop: 2150000 }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.pagos)), [{ fecha: '2026-12-12', medio: 'Efectivo', detalle: '', monto_cop: 500000 }]);
  assert.deepEqual([r.observacion, r.usuario, r.soporte_enviado, r.soporte_fecha, r.devueltos.length], ['Entregado en el local', 'Administrador', false, '', 0]);
  // la casilla del núcleo se refleja en el documento
  env.ok('marcarSoporte', { tipo: 'venta', id: v.id, enviado: true }, env.asis);
  assert.deepEqual([env.ok('datosRemision', { venta_id: v.id }).soporte_enviado, env.ok('datosRemision', { venta_id: v.id }).soporte_fecha], [true, '2026-12-20 10:00']);
  // marcarla otra vez (dos toques, u otra persona) no repite el aviso ni la bitácora, ni cambia cuándo se envió
  const n = () => [env.filas('notificaciones').length, env.filas('bitacora').length], antes = n();
  env.reloj('2026-12-21T09:30:00-05:00');
  assert.deepEqual([env.ok('marcarSoporte', { tipo: 'venta', id: v.id, enviado: true }, env.asis).fecha, n()], ['2026-12-20 10:00', antes]);
  assert.equal(env.ok('marcarSoporte', { tipo: 'venta', id: v.id, enviado: false }, env.asis).enviado, false);
  assert.ok(n()[0] > antes[0], 'quitar la marca sí avisa');
});

test('remisión de contado en pesos y USDT: la tasa sale con sus decimales', () => {
  const env = base();
  const v = env.venta('TE-000004', [['EQ-000001', 1100000], ['EQ-000002', 2200000]], {
    tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1839000 }, { medio_id: env.cuenta('Wallet USDT'), monto: 400, tasa: 3652.5 }]
  }).venta;
  const r = env.ok('datosRemision', { venta_id: v.id });
  // 400 USDT × 3.652,50 = 1.461.000; 1.839.000 + 1.461.000 = 3.300.000
  assert.deepEqual([r.forma_pago, r.vence, r.total_cop, r.abonado, r.saldo], ['Contado', '', 3300000, 3300000, 0]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.pagos.map((p) => [p.medio, p.detalle, p.monto_cop]))), [['Efectivo', '', 1839000], ['Wallet USDT', '400 USDT a $ 3.652,50', 1461000]]);
  assert.equal(r.cliente.telefono, '', 'sin teléfono: la app ofrece agregarlo');
});

test('un abono que paga dos facturas: cada remisión muestra su parte y el recibo cómo quedaron', () => {
  const env = base();
  const v1 = env.venta('TE-000001', [['EQ-000001', 1100000]], { fecha: '2026-12-01' }).venta;
  const v2 = env.venta('TE-000001', [['EQ-000002', 2200000]], { fecha: '2026-12-05' }).venta;
  const a = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Bancolombia'), monto: 1500000, fecha: '2026-12-15', nota: 'consignó en la sucursal' }).abono;
  // La más vieja primero: 1.100.000 a la 0001 (queda en 0) y 400.000 a la 0002 (queda en 1.800.000)
  const r1 = env.ok('datosRemision', { venta_id: v1.id }), r2 = env.ok('datosRemision', { venta_id: v2.id });
  assert.deepEqual([r1.saldo, r1.pagos[0].monto_cop, r1.pagos[0].detalle], [0, 1100000, 'parte de un pago de $ 1.500.000']);
  assert.deepEqual([r2.saldo, r2.pagos[0].monto_cop, r2.pagos[0].detalle], [1800000, 400000, 'parte de un pago de $ 1.500.000']);
  const r = env.ok('datosRecibo', { abono_id: a.id });
  assert.deepEqual([r.numero, r.fecha, r.monto_cop, r.en_letras, r.medio, r.detalle], ['R-0001', '2026-12-15', 1500000, 'Un millón quinientos mil pesos M/CTE', 'Bancolombia', '']);
  assert.deepEqual(JSON.parse(JSON.stringify(r.aplicado)), [{ numero: '0001', fecha: '2026-12-01', monto_cop: 1100000, saldo: 0 }, { numero: '0002', fecha: '2026-12-05', monto_cop: 400000, saldo: 1800000 }]);
  assert.deepEqual([r.sin_aplicar, r.saldo_cliente, r.a_favor, r.nota, r.usuario, r.anulado], [0, 1800000, 0, 'consignó en la sucursal', 'Administrador', false]);
});

test('si se corrige el precio dos veces, el mismo pago sale en un solo renglón', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1000000]], { fecha: '2026-12-01' }).venta;
  const a = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1000000, fecha: '2026-12-05' }).abono;
  const precio = (p) => env.lock((c) => {
    const f = c.buscar_('ventas', 'id', v.id);
    c.actualizar_('venta_lineas', c.lineasDeVenta_(v.id)[0], { precio_cop: p });
    c.recalcularVenta_(f); c.liberarExceso_(f); c.recalcularVenta_(f); c.aplicarFifo_('TE-000001');
  });
  // Pagó 1.000.000. Baja a 800.000 (sobran 200.000) y sube a 900.000 (se vuelven a aplicar 100.000 del mismo pago)
  precio(800000); precio(900000);
  assert.equal(env.filas('aplicacion_abonos').filter((x) => x.venta_id === v.id && !x.anulada).length, 2, 'el pago tocó dos veces la factura');
  const r = env.ok('datosRemision', { venta_id: v.id });
  assert.deepEqual([r.total_cop, r.abonado, r.saldo], [900000, 900000, 0]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.pagos)), [{ fecha: '2026-12-05', medio: 'Efectivo', detalle: 'parte de un pago de $ 1.000.000', monto_cop: 900000 }]);
  const q = env.ok('datosRecibo', { abono_id: a.id });
  assert.deepEqual([q.aplicado.length, q.aplicado[0].monto_cop, q.sin_aplicar, q.a_favor], [1, 900000, 100000, 100000]);
});

test('recibo en USDT con sobrante: lo aplicado más lo que queda a favor da el valor recibido', () => {
  const env = base();
  env.venta('TE-000001', [['EQ-000001', 1100000]]);
  const a = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Wallet USDT'), monto: 1270.5, tasa: 3700 }).abono;
  const r = env.ok('datosRecibo', { abono_id: a.id }, env.asis);
  // 1.270,50 × 3.700 = 4.700.850; menos 1.100.000 = 3.600.850 a favor
  assert.deepEqual([r.monto_cop, r.detalle, r.medio], [4700850, '1.270,50 USDT a $ 3.700', 'Wallet USDT']);
  assert.equal(r.en_letras, 'Cuatro millones setecientos mil ochocientos cincuenta pesos M/CTE');
  assert.deepEqual([r.aplicado[0].monto_cop, r.sin_aplicar, r.a_favor, r.saldo_cliente], [1100000, 3600850, 3600850, 0]);
  assert.equal(suma(r.aplicado, 'monto_cop') + r.sin_aplicar, r.monto_cop);
  // anulado: no paga nada y no deja saldo a favor
  env.lock((c) => c.anularAbono_(c.buscar_('abonos', 'id', a.id), 'repetido'));
  const n = env.ok('datosRecibo', { abono_id: a.id });
  assert.deepEqual([n.anulado, n.aplicado.length, n.sin_aplicar, n.a_favor, n.saldo_cliente], [true, 0, 0, 0, 1100000]);
});

test('USDT que se redondeó para pagar justo la factura: el documento lo dice', () => {
  const env = base();
  env.venta('TE-000001', [['EQ-000001', 1000000]]);
  const a = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Wallet USDT'), monto: 270.27, tasa: 3700 }).abono;
  // 270,27 × 3.700 = 999.999. Las pantallas de venta y de abonos lo cuadran a 1.000.000, el valor de la factura
  assert.equal(env.ok('datosRecibo', { abono_id: a.id }).detalle, '270,27 USDT a $ 3.700');
  env.lock((c) => c.actualizar_('abonos', c.buscar_('abonos', 'id', a.id), { monto_cop: 1000000 }));
  const r = env.ok('datosRecibo', { abono_id: a.id });
  assert.deepEqual([r.monto_cop, r.detalle], [1000000, '270,27 USDT a $ 3.700, redondeado']);
  assert.equal(env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' }).movimientos[1].detalle, 'Wallet USDT · 270,27 USDT a $ 3.700, redondeado');
  // 2.500,50 × 3.652,50 = 9.133.076,25: los centavos de siempre no son un redondeo
  const b = env.abono({ tercero_id: 'TE-000004', medio_id: env.cuenta('Wallet USDT'), monto: 2500.5, tasa: 3652.5 }).abono;
  assert.equal(env.ok('datosRecibo', { abono_id: b.id }).detalle, '2.500,50 USDT a $ 3.652,50');
});

test('un usuario sin nombre no deja ver su correo en el documento', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]]).venta;
  env.lock((c) => c.filas_('usuarios').forEach((u) => c.actualizar_('usuarios', u, { nombre: '' })));
  const r = env.ok('datosRemision', { venta_id: v.id });
  assert.equal(r.usuario, '');
  assert.ok(!JSON.stringify(r).includes('@'), 'sale un correo');
});

test('remisión anulada y con equipo devuelto', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1100000], ['EQ-000002', 2200000]]).venta;
  // vuelve el EQ-000002: quedan 1.100.000 y el devuelto va aparte, sin sumar
  env.lock((c) => {
    const f = c.buscar_('ventas', 'id', v.id), l = c.lineasDeVenta_(v.id)[1];
    c.actualizar_('venta_lineas', l, { devuelta: true, devuelta_motivo: 'pantalla' });
    c.reingresarEquipo_(l, '', '', ADMIN); c.recalcularVenta_(f);
  });
  let r = env.ok('datosRemision', { venta_id: v.id });
  assert.deepEqual([r.total_cop, r.equipos.length, r.devueltos.length, r.devueltos[0].imei], [1100000, 1, 1, '350000000000002']);
  assert.ok(!JSON.stringify(r).includes('pantalla'), 'el motivo interno no sale');
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', v.id), { motivo: 'error de digitación' }, ADMIN));
  r = env.ok('datosRemision', { venta_id: v.id });
  assert.deepEqual([r.anulada, r.anulada_fecha, r.saldo, r.abonado, r.pagos.length, r.equipos.length], [true, '2026-12-20', 0, 0, 0, 1]);
  assert.ok(!JSON.stringify(r).includes('digitación'), 'el motivo interno no sale');
});

/** Factura y abono como los de la carga inicial: sin equipos, sin cuenta y con notas internas. La 502 dice que ya le pagaron 1.000.000, pero sin abono que lo explique. */
function conCargaInicial(env) {
  env.sembrar('ventas', [
    { id: 'VE-000001', fecha: '2026-11-01', cliente_id: 'TE-000004', tipo: 'credito', total_cop: 5000000, saldo: 3000000, estado: 'abierta', numero: '501', usuario: 'migracion', observacion: 'revisar con el cuaderno' },
    { id: 'VE-000002', fecha: '2026-11-10', cliente_id: 'TE-000004', tipo: 'credito', total_cop: 4000000, saldo: 3000000, estado: 'abierta', numero: '502', usuario: 'migracion' }
  ]);
  env.sembrar('abonos', [{ id: 'AB-000001', fecha: '2026-11-05', tercero_id: 'TE-000004', moneda: 'COP', monto_moneda: 2000000, monto_cop: 2000000, usuario: 'migracion', nota: 'abono migrado' }]);
  env.sembrar('aplicacion_abonos', [{ id: 'AP-000001', abono_id: 'AB-000001', venta_id: 'VE-000001', monto_cop: 2000000 }]);
  ['VE', 'AB', 'AP'].forEach((p, i) => env.fijarParametro('contador_' + p, [2, 1, 1][i]));
  return env;
}

test('facturas que venían de antes: sin equipos, sin notas internas y con lo pagado completo', () => {
  const env = conCargaInicial(base());
  const r1 = env.ok('datosRemision', { venta_id: 'VE-000001' }), r2 = env.ok('datosRemision', { venta_id: 'VE-000002' });
  assert.deepEqual([r1.numero, r1.equipos.length, r1.total_cop, r1.abonado, r1.saldo, r1.observacion, r1.usuario], ['501', 0, 5000000, 2000000, 3000000, '', '']);
  assert.deepEqual(JSON.parse(JSON.stringify(r1.pagos)), [{ fecha: '2026-11-05', medio: 'Pago anterior', detalle: '', monto_cop: 2000000 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(r2.pagos)), [{ fecha: '', medio: 'Pagos anteriores', detalle: '', monto_cop: 1000000 }]);
  const a = env.ok('datosRecibo', { abono_id: 'AB-000001' });
  assert.deepEqual([a.numero, a.medio, a.nota, a.usuario, a.aplicado[0].saldo, a.saldo_cliente], ['R-0001', 'Pago anterior', '', '', 3000000, 6000000]);
});

test('entrega en consignación: por lote o por id, con lo entregado, lo vendido y lo devuelto', () => {
  const env = base();
  env.sembrar('consignaciones', [
    { id: 'CO-000001', fecha_entrega: '2026-12-18', tercero_id: 'TE-000001', equipo_id: 'EQ-000001', precio_pactado: 1300000, estado: 'en_consignacion', lote: 'C-0001', nota: 'Con caja', usuario: ADMIN.email },
    { id: 'CO-000002', fecha_entrega: '2026-12-18', tercero_id: 'TE-000001', equipo_id: 'EQ-000002', precio_pactado: 2400000, estado: 'vendida', lote: 'C-0001', nota: 'Con caja', usuario: ADMIN.email },
    { id: 'CO-000003', fecha_entrega: '2026-12-18', tercero_id: 'TE-000001', equipo_id: 'EQ-000003', precio_pactado: 3500000, estado: 'devuelta', lote: 'C-0001', usuario: ADMIN.email },
    { id: 'CO-000004', fecha_entrega: '2026-11-18', tercero_id: 'TE-000004', equipo_id: 'EQ-000003', precio_pactado: 3400000, estado: '', origen_migracion: 'CUADERNO fila 3', nota: 'no contesta' }
  ]);
  const r = env.ok('datosConsignacion', { lote: 'c-0001' }, env.asis);
  // 1.300.000 + 2.400.000 + 3.500.000 = 7.200.000 entregado; sigue en consignación solo el primero
  assert.deepEqual([r.numero, r.fecha, r.cliente.nombre, r.total_cop, r.pendiente_cop, r.nota, r.usuario], ['C-0001', '2026-12-18', 'CLIENTE UNO', 7200000, 1300000, 'Con caja', 'Administrador']);
  assert.deepEqual(JSON.parse(JSON.stringify(r.equipos.map((e) => [e.imei, e.precio_cop, e.estado]))), [['350000000000001', 1300000, 'en_consignacion'], ['350000000000002', 2400000, 'vendida'], ['350000000000003', 3500000, 'devuelta']]);
  assert.equal(env.ok('datosConsignacion', { lote: 'CO-000002' }).numero, 'C-0001', 'el id de un equipo trae todo el lote');
  // las que venían de antes no tienen lote: solo ese equipo, y sin la nota interna
  const v = env.ok('datosConsignacion', { lote: 'CO-000004' });
  assert.deepEqual([v.numero, v.equipos.length, v.total_cop, v.pendiente_cop, v.nota, v.usuario, v.equipos[0].estado], ['', 1, 3400000, 3400000, '', '', 'en_consignacion']);
  assert.equal(v.soporte_enviado, false);
  env.ok('marcarSoporte', { tipo: 'consignacion', id: 'C-0001', enviado: true });
  assert.equal(env.ok('datosConsignacion', { lote: 'C-0001' }).soporte_enviado, true);
  assert.equal(env.falla('datosConsignacion', { lote: 'C-9999' }), 'VALIDATION');
  assert.equal(env.falla('datosConsignacion', { lote: ' ' }), 'VALIDATION');
  assert.equal(env.falla('datosConsignacion', undefined), 'VALIDATION');
});

test('consignaciones de antes: lote en minúscula, estados viejos y lo que ya abonó', () => {
  const env = base();
  const fila = (id, equipo, precio, estado, abonado) => ({ id, fecha_entrega: '2026-11-18', tercero_id: 'TE-000001', equipo_id: equipo, precio_pactado: precio, estado, abonado_migrado: abonado, lote: 'c-0007', origen_migracion: 'CUADERNO' });
  env.sembrar('consignaciones', [fila('CO-000001', 'EQ-000001', 1300000, 'En consignación', 400000), fila('CO-000002', 'EQ-000002', 2400000, 'Vendido', 900000), fila('CO-000003', 'EQ-000003', 3500000, 'DEVUELTO', 0)]);
  ['c-0007', 'C-0007', 'CO-000001'].forEach((lote) => {
    const r = env.ok('datosConsignacion', { lote });
    // Entregado 7.200.000; siguen 1.300.000, de los que ya abonó 400.000. Los 900.000 del vendido están en su factura
    assert.deepEqual([r.numero, r.equipos.length, r.total_cop, r.pendiente_cop, r.abonado_cop], ['c-0007', 3, 7200000, 1300000, 400000], lote);
    assert.deepEqual([...r.equipos.map((e) => e.estado)], ['en_consignacion', 'vendida', 'devuelta']);
  });
  // lo mismo que dice el estado de cuenta
  const c = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' }).consignaciones;
  assert.deepEqual([c.length, c[0].precio_pactado, c[0].abonado], [1, 1300000, 400000]);
  // si quedó amarrada a una factura, cuenta también lo que le pagó a esa factura (total − saldo), sin pasarse del precio del equipo
  const amarrar = (total, saldo) => env.lock((x) => {
    x.actualizar_('consignaciones', x.buscar_('consignaciones', 'id', 'CO-000001'), { venta_id: 'VE-000900' });
    const v = x.buscar_('ventas', 'id', 'VE-000900'), d = { id: 'VE-000900', fecha: '2026-11-18', cliente_id: 'TE-000001', tipo: 'credito', numero: '900', estado: 'abierta', total_cop: total, saldo };
    if (v) x.actualizar_('ventas', v, d); else x.insertar_('ventas', d);
  });
  amarrar(1300000, 800000); // 400.000 + 500.000 = 900.000
  assert.equal(env.ok('datosConsignacion', { lote: 'C-0007' }).abonado_cop, 900000);
  assert.equal(env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' }).consignaciones[0].abonado, 900000);
  amarrar(5000000, 0);
  assert.deepEqual([env.ok('datosConsignacion', { lote: 'C-0007' }).abonado_cop, env.ok('datosConsignacion', { lote: 'C-0007' }).pendiente_cop], [1300000, 1300000]);
  // el número que devuelve sirve para marcar la casilla
  env.ok('marcarSoporte', { tipo: 'consignacion', id: env.ok('datosConsignacion', { lote: 'C-0007' }).numero, enviado: true });
  assert.equal(env.ok('datosConsignacion', { lote: 'C-0007' }).soporte_enviado, true);
});

test('estado de cuenta: los movimientos cierran en lo que debe hoy, también con pagos viejos sin detalle', () => {
  const env = conCargaInicial(base());
  env.venta('TE-000004', [['EQ-000001', 1100000]], { fecha: '2026-12-10' });
  env.abono({ tercero_id: 'TE-000004', medio_id: env.cuenta('Wallet USDT'), monto: 100, tasa: 3700, fecha: '2026-12-15' });
  const r = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000004' });
  // 501: +5.000.000 · abono −2.000.000 · 502: +4.000.000 y pagos anteriores −1.000.000 · 0001: +1.100.000 · 100 USDT × 3.700 = −370.000 → 6.730.000
  assert.deepEqual(JSON.parse(JSON.stringify(r.movimientos.map((m) => [m.fecha, m.numero, m.detalle, m.cargo, m.abono, m.saldo]))), [
    ['2026-11-01', '501', '', 5000000, 0, 5000000],
    ['2026-11-05', '', 'Pago anterior', 0, 2000000, 3000000],
    ['2026-11-10', '502', '', 4000000, 0, 7000000],
    ['2026-11-10', '502', 'Pagos anteriores', 0, 1000000, 6000000],
    ['2026-12-10', '0001', 'IPHONE 17 256GB NEGRO', 1100000, 0, 7100000],
    ['2026-12-15', '', 'Wallet USDT · 100 USDT a $ 3.700', 0, 370000, 6730000]
  ]);
  assert.deepEqual([r.saldo, r.a_favor, r.total_a_pagar, r.saldo_anterior], [6730000, 0, 6730000, 0]);
  assert.equal(suma(r.facturas, 'saldo'), r.saldo);
  assert.deepEqual(JSON.parse(JSON.stringify(r.facturas[2].detalle)), [{ producto: 'IPHONE 17 256GB NEGRO', imei: '350000000000001', precio_cop: 1100000 }]);
  // solo diciembre: lo de noviembre queda como saldo anterior (5 − 2 + 4 − 1 = 6 millones) y cierra igual
  const d = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000004', desde: '2026-12-01', hasta: '2026-12-31' });
  assert.deepEqual([d.saldo_anterior, d.movimientos.length, d.movimientos[1].saldo], [6000000, 2, 6730000]);
  // hasta noviembre: cierra en lo que se debía ese día
  const n = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000004', hasta: '2026-11-30' });
  assert.equal(n.movimientos[n.movimientos.length - 1].saldo, 6000000);
  assert.equal(env.falla('datosEstadoCuenta', { cliente_id: 'TE-000004', desde: '2026-12-31', hasta: '2026-12-01' }), 'VALIDATION');
  assert.equal(env.falla('datosEstadoCuenta', { cliente_id: 'TE-000004', desde: 'ayer' }), 'VALIDATION');
});

test('estado de cuenta: una factura con todos los equipos devueltos no muestra la observación', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]], { observacion: 'fecha por confirmar en el cuaderno' }).venta;
  env.lock((c) => {
    c.actualizar_('ventas', c.buscar_('ventas', 'id', v.id), { usuario: 'migracion' });
    c.actualizar_('venta_lineas', c.lineasDeVenta_(v.id)[0], { devuelta: true });
  });
  const r = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' });
  assert.equal(r.movimientos[0].detalle, '');
  assert.ok(!JSON.stringify(r).includes('por confirmar'));
});

test('estado de cuenta con saldo a favor: no pide pagar', () => {
  const env = base();
  env.venta('TE-000001', [['EQ-000001', 1100000]], { fecha: '2026-12-10' });
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1500000 });
  const r = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' });
  assert.deepEqual([r.facturas.length, r.saldo, r.a_favor, r.total_a_pagar, r.movimientos[1].saldo], [0, 0, 400000, 0, -400000]);
});

test('lista de precios: general y de un cliente, sin costos, márgenes ni tasa', () => {
  const env = base();
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'Watch', modelo: 'APPLE WATCH SE', capacidad: '', color: 'BLANCO' }]);
  env.sembrar('equipos', [{ id: 'EQ-000004', imei: 'SERIEWATCH1', producto_id: 'PR-000002', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', fecha_ingreso: '2026-12-01' }]);
  const r = env.ok('datosListaPrecios', {});
  // El más costoso vale 3.000.000 + 5 % = 3.150.000. El reloj no tiene costo ni precio: va sin precio, no en cero.
  assert.deepEqual(JSON.parse(JSON.stringify(r.productos)), [
    { producto_id: 'PR-000001', producto: 'IPHONE 17 256GB NEGRO', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', unidades: 3, precio: 3150000 },
    { producto_id: 'PR-000002', producto: 'APPLE WATCH SE BLANCO', categoria: 'Watch', modelo: 'APPLE WATCH SE', capacidad: '', color: 'BLANCO', procedencia: 'nuevo', unidades: 1, precio: null }
  ]);
  assert.deepEqual(Object.keys(r).sort(), ['cliente', 'cliente_id', 'empresa', 'fecha', 'productos', 'telefono']);
  // para el socio: 3.000.000 + 3 % = 3.090.000
  env.fijarParametro('margen_socio', 0.03);
  const s = env.ok('datosListaPrecios', { cliente_id: 'TE-000003', categoria: 'iPhone' }, env.asis);
  assert.deepEqual([s.cliente, s.productos.length, s.productos[0].precio], ['SOCIO UNO', 1, 3090000]);
  assert.equal(env.ok('datosListaPrecios', { cliente_id: 'TE-000001' }).telefono, '573000000001');
});

test('el color de lo que vino en la carga inicial está en el equipo y no en el producto: sale en todos los documentos', () => {
  const env = base([1000000, 1000000, 1000000, 1000000]);
  env.lock((c) => {
    c.actualizar_('productos', c.buscar_('productos', 'id', 'PR-000001'), { color: '' });
    [{ color: 'NEGRA' }, { nota: 'color AZUL; revisar con el proveedor' }, { color: 'el que dijo el proveedor en diciembre' }, { color: 'azul' }]
      .forEach((d, i) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-00000' + (i + 1)), d));
  });
  const v = env.venta('TE-000001', [['EQ-000001', 1100000], ['EQ-000002', 1200000], ['EQ-000003', 1300000]]).venta;
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-18', tercero_id: 'TE-000001', equipo_id: 'EQ-000004', precio_pactado: 1400000, estado: 'en_consignacion', lote: 'C-0001' }]);
  // lo del tercero es una nota y no un color: no le sale al cliente
  const nombres = ['IPHONE 17 256GB NEGRO', 'IPHONE 17 256GB AZUL', 'IPHONE 17 256GB'], de = (l) => [...l.map((x) => x.producto)];
  assert.deepEqual(de(env.ok('datosRemision', { venta_id: v.id }).equipos), nombres);
  assert.deepEqual(de(env.ok('datosConsignacion', { lote: 'C-0001' }).equipos), ['IPHONE 17 256GB AZUL']);
  const e = env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' });
  assert.deepEqual(de(e.facturas[0].detalle), nombres);
  assert.equal(e.movimientos[0].detalle, 'IPHONE 17 256GB NEGRO, IPHONE 17 256GB AZUL y 1 más');
  assert.deepEqual(de(e.consignaciones), ['IPHONE 17 256GB AZUL']);
  assert.ok(!JSON.stringify([e, env.ok('datosRemision', { venta_id: v.id })]).includes('PROVEEDOR'));
  // si el producto ya trae el color, manda el del producto y no se repite
  const n = (p, eq) => env.ctx.nombreEquipo_(eq, p);
  assert.equal(n({ modelo: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO' }, { color: 'AZUL' }), 'IPHONE 17 256GB NEGRO');
  assert.equal(n({ sku_texto: 'IPHONE 17 256GB NEGRA' }, { color: 'NEGRA' }), 'IPHONE 17 256GB NEGRA');
  assert.equal(n({ modelo: 'IPHONE 16 PRO' }, { color: 'Titanio Natural' }), 'IPHONE 16 PRO TITANIO NATURAL');
  assert.equal(n(undefined, { color: 'AZUL' }), '');
  assert.equal(n({ modelo: 'IPHONE 16' }, { color: 'rosada' }), 'IPHONE 16 ROSADO');
  assert.equal(n({ modelo: 'IPHONE 18' }, { color: 'BORGONA' }), 'IPHONE 18 BORGOÑA');
  // el servidor y la app llaman igual a cada color: si no, la lista de precios y la remisión dirían cosas distintas
  const app = fs.readFileSync(path.join(__dirname, '..', '..', 'screens.js'), 'utf8').match(/COLOR_NORM = (\{.*?\});/)[1];
  assert.deepEqual(Object.assign({}, env.ctx.COLOR_IGUAL), new Function('return ' + app)());
});

test('ningún documento lleva costos, ganancia, margen ni notas internas, tampoco para el administrador', () => {
  // costos reconocibles: si alguno sale en una respuesta, se nota
  const env = base([1234567, 2345678, 3456789]);
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000001'), { nota: 'NOTA INTERNA', margen_tipo: 'pct', margen_valor: 7.77 }));
  const v = env.venta('TE-000001', [['EQ-000001', 1500000], ['EQ-000002', 2600000]], { margen_tipo: 'pct', margen_valor: 7.77 }).venta;
  const a = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 5000000 }).abono;
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-18', tercero_id: 'TE-000001', equipo_id: 'EQ-000003', precio_pactado: 3700000, estado: 'en_consignacion', lote: 'C-0001' }]);
  const pedidos = {
    datosRemision: { venta_id: v.id }, datosRecibo: { abono_id: a.id }, datosConsignacion: { lote: 'C-0001' }, datosEstadoCuenta: { cliente_id: 'TE-000001' }, datosListaPrecios: { cliente_id: 'TE-000001' }
  };
  Object.keys(pedidos).forEach((accion) => {
    const admin = env.ok(accion, pedidos[accion]), asis = env.ok(accion, pedidos[accion], env.asis);
    assert.deepEqual(JSON.stringify(asis), JSON.stringify(admin), accion + ': los dos roles ven lo mismo');
    const malas = [...llaves(admin)].filter((k) => env.ctx.CLAVES_SENSIBLES.includes(k) || env.ctx.PREFIJO_SENSIBLE.test(k) || ['tasa', 'nivel_precio', 'plazo_dias', 'origen_precio', 'precio_lista', 'precio_sugerido', 'bajo_minimo'].includes(k));
    assert.deepEqual(malas, [], accion);
    const txt = JSON.stringify(admin);
    // 1.500.000 + 2.600.000 − 1.234.567 − 2.345.678 = 519.755 de ganancia
    ['1234567', '2345678', '3456789', '3580245', '519755', '7.77', 'NOTA INTERNA'].forEach((x) => assert.ok(!txt.includes(x), accion + ' muestra ' + x));
    assert.ok(!txt.includes('undefined'));
    assert.equal(env.api(accion, pedidos[accion], 'otra').ok, false, 'sin sesión no se entrega nada');
  });
  assert.equal(env.falla('datosRemision', { venta_id: 'VE-999999' }, env.asis), 'VALIDATION');
  assert.equal(env.falla('datosRecibo', {}, env.asis), 'VALIDATION');
  assert.equal(env.falla('datosEstadoCuenta', {}, env.asis), 'VALIDATION');
});

test('los datos del negocio y las condiciones van en el documento', () => {
  const env = base();
  env.fijarParametro('empresa_nombre', 'NEGOCIO DEMO'); env.fijarParametro('remision_condiciones', 'Garantía de 30 días.');
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]]).venta;
  const e = env.ok('datosRemision', { venta_id: v.id }, env.asis).empresa;
  assert.deepEqual([e.nombre, e.condiciones, e.logo], ['NEGOCIO DEMO', 'Garantía de 30 días.', '']);
});

test('40 equipos y miles de filas: sale rápido y la suma es exacta', () => {
  const env = base(Array.from({ length: 40 }, () => 1000000));
  const ids = env.filas('equipos').map((e) => e.id);
  const v = env.venta('TE-000001', ids.map((id, i) => [id, 1100000 + i * 10000])).venta;
  env.sembrar('ventas', Array.from({ length: 3000 }, (_, i) => ({ id: 'VX-' + i, fecha: '2026-01-01', cliente_id: 'TE-000004', tipo: 'credito', total_cop: 1000000, saldo: 0, estado: 'pagada', numero: 'X' + i })));
  const t0 = Date.now(), r = env.ok('datosRemision', { venta_id: v.id });
  // 40 × 1.100.000 + 10.000 × (0 + 1 + … + 39 = 780) = 44.000.000 + 7.800.000
  assert.deepEqual([r.equipos.length, r.total_cop, suma(r.equipos, 'precio_cop')], [40, 51800000, 51800000]);
  assert.ok(env.ok('datosEstadoCuenta', { cliente_id: 'TE-000004' }).movimientos.length === 6000 && Date.now() - t0 < 4000);
});

test('el código provisional de un equipo sin IMEI no le llega al cliente', () => {
  const env = base();
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { imei: 'SIN-IMEI-PRUEBA-1' }));
  const v = env.venta('TE-000001', [['EQ-000001', 1100000], ['EQ-000002', 2200000]]).venta;
  assert.deepEqual(env.ok('datosRemision', { venta_id: v.id }).equipos.map((e) => e.imei), ['', '350000000000002']);
  assert.deepEqual(env.ok('datosEstadoCuenta', { cliente_id: 'TE-000001' }).facturas[0].detalle.map((e) => e.imei), ['', '350000000000002']);
  assert.equal(env.ok('getVenta', { id: v.id }).lineas[0].imei, 'SIN-IMEI-PRUEBA-1', 'en la app sí se ve, para poder buscarlo');
});
