'use strict';
/** Reglas de dinero, costos, ventas y abonos (núcleo que usan todos los módulos). Datos ficticios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearEntorno } = require('./harness');
const { base, ADMIN, ASISTENTE } = require('./base');

test('caja: saldo desde la fecha inicial, 4x1000 solo en la cuenta que lo cobra y anulación completa', () => {
  const env = base();
  const banco = env.cuenta('Bancolombia'), efe = env.cuenta('Efectivo');
  env.lock((c) => {
    c.actualizar_('cuentas', c.buscar_('cuentas', 'id', banco), { saldo_inicial: 1000000, fecha_saldo: '2026-12-10' });
    c.registrarCaja_({ fecha: '2026-12-05', cuenta_id: banco, tipo: 'ingreso', monto: 500000 }, ADMIN); // antes del saldo inicial: no cuenta
    c.registrarCaja_({ fecha: '2026-12-11', cuenta_id: banco, tipo: 'retiro', monto: -250000, ref_tipo: 'prueba', ref_id: 'X1' }, ADMIN);
    c.registrarCaja_({ fecha: '2026-12-11', cuenta_id: efe, tipo: 'retiro', monto: -100000 }, ADMIN);
  });
  let s = env.ctx.saldosCuentas_();
  assert.equal(s[banco].saldo, 1000000 - 250000 - 1000, '4 por mil de 250.000 = 1.000');
  assert.equal(s[efe].saldo, -100000);
  const gmf = env.filas('gastos').filter((g) => g.origen === 'gmf');
  assert.equal(gmf.length, 1);
  assert.equal([gmf[0].valor, gmf[0].clase, gmf[0].subcategoria].join(), '1000,financiero,4x1000');
  env.lock((c) => c.anularCaja_('prueba', 'X1'));
  s = env.ctx.saldosCuentas_();
  assert.equal(s[banco].saldo, 1000000);
  assert.equal(env.filas('gastos').filter((g) => g.origen === 'gmf' && g.anulado !== true).length, 0, 'el gasto del 4x1000 también se anula');
});

test('wallet: costo promedio de los USDT y saldo con decimales', () => {
  const env = base();
  const w = env.cuenta('Wallet USDT');
  env.lock((c) => {
    c.registrarCaja_({ fecha: '2026-12-01', cuenta_id: w, tipo: 'compra_usdt', monto: 1000, tasa: 3500 }, ADMIN);
    c.registrarCaja_({ fecha: '2026-12-02', cuenta_id: w, tipo: 'compra_usdt', monto: 1000, tasa: 3700 }, ADMIN);
    c.registrarCaja_({ fecha: '2026-12-03', cuenta_id: w, tipo: 'pago_proveedor', monto: -500.55, tasa: 3700 }, ADMIN);
  });
  const s = env.ctx.saldosCuentas_()[w];
  assert.equal(s.saldo, 1499.45);
  assert.equal(s.costo_usdt_promedio, 3600);
  assert.equal(env.filas('gastos').length, 0, 'la wallet no cobra 4x1000');
});

/** Pedido de 2 equipos de 500 USDT, con su cuenta por pagar y pagos. */
function pedido(env, pagos) {
  env.sembrar('pedidos', [{ id: 'PE-000001', fecha: '2026-10-01', proveedor_id: 'TE-000002', total_usdt: 1000, estado: 'abierto', numero: 'P-1', moneda: 'USDT' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: 'PR-000001', cantidad: 2, valor_unit_usdt: 500, recibidos: 0 }]);
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000001', fecha: '2026-10-01', proveedor_id: 'TE-000002', pedido_id: 'PE-000001', concepto: 'mercancia', moneda: 'USDT', valor: 1000, tasa_registro: 3500, estado: 'abierta' }]);
  env.sembrar('pagos_proveedor', pagos.map(([usdt, tasa], i) => ({ id: 'PG-00000' + (i + 1), fecha: '2026-10-01', cxp_id: 'CP-000001', pedido_id: 'PE-000001', moneda: 'USDT', monto: usdt, tasa, monto_cop: usdt * tasa })));
}

test('pedido pagado a dos tasas: 800 a 3.500 y 200 a 3.700 = 3.540.000', () => {
  const env = base();
  pedido(env, [[800, 3500], [200, 3700]]);
  const c = env.ctx.costosPedido_('PE-000001', env.ctx.contextoCostos_());
  assert.equal(c.mercancia_cop, 3540000);
  assert.equal(c.tasa_efectiva, 3540);
  assert.equal(c.estimado, false);
});

test('lo que falta por pagar en USDT se estima con la tasa de hoy; el flete se divide por número de equipos', () => {
  const env = base();
  pedido(env, [[800, 3500]]);
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000002', fecha: '2026-10-05', pedido_id: 'PE-000001', concepto: 'flete', moneda: 'USDT', valor: 50, tasa_registro: 3500, estado: 'abierta' }]);
  const r = env.ok('recibirLote', { pedido_linea_id: 'LP-000001', procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '350000000000101' }, { imei: '350000000000102' }] });
  assert.equal(r.cantidad, 2);
  // 800×3.500 + 200×3.700 = 3.540.000 → 1.770.000 cada uno; flete 50×3.700 = 185.000 → 92.500 cada uno
  const eqs = env.filas('equipos').filter((e) => e.pedido_linea_id === 'LP-000001');
  assert.equal(eqs.map((e) => [e.costo_usdt, e.costo_cop, e.flete_asignado, e.costo_total, e.costo_estimado].join()).join(' '), '500,1770000,92500,1862500,true 500,1770000,92500,1862500,true');
  assert.equal(env.fila('pedidos', 'PE-000001').estado, 'recibido');
  assert.equal(env.fila('pedido_lineas', 'LP-000001').recibidos, 2);
  assert.equal(env.falla('recibirEquipo', { imei: '350000000000103', pedido_linea_id: 'LP-000001', procedencia: 'nuevo', bodega_id: 'BO-000001' }), 'VALIDATION', 'no cabe otro equipo en el pedido');
  // el asistente recibe contra el pedido sin ver costos
  assert.equal(JSON.stringify(env.ok('buscarImei', { imei: '350000000000101' }, env.asis)).match(/costo|usdt|flete/i), null);
});

test('cuando el pago final cambia el costo, cambia también la ganancia de lo ya vendido', () => {
  const env = base();
  pedido(env, [[800, 3500]]);
  env.ok('recibirLote', { pedido_linea_id: 'LP-000001', procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '350000000000101' }, { imei: '350000000000102' }] });
  const eq = env.filas('equipos').find((e) => e.imei === '350000000000101');
  const v = env.venta('TE-000001', [[eq.id, 2000000]]).venta;
  assert.equal(v.utilidad, 230000);
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1000000 });
  assert.equal(env.filas('aplicacion_abonos')[0].utilidad_realizada, 115000);
  env.sembrar('pagos_proveedor', [{ id: 'PG-000009', cxp_id: 'CP-000001', moneda: 'USDT', monto: 200, tasa: 3900, monto_cop: 780000 }]);
  env.lock((c) => c.recalcularPedido_('PE-000001', ADMIN, 'pago final'));
  // 2.800.000 + 780.000 = 3.580.000 → 1.790.000
  assert.equal(env.fila('equipos', eq.id).costo_total, 1790000);
  assert.equal(env.fila('equipos', eq.id).costo_estimado, false);
  assert.equal(env.fila('ventas', v.id).utilidad, 210000);
  assert.equal(env.filas('aplicacion_abonos')[0].utilidad_realizada, 105000);
});

test('ventas: numeración 0001 que salta las existentes, costo desconocido deja la ganancia vacía', () => {
  const env = base([1000000, 2000000, '']);
  env.sembrar('ventas', [{ id: 'VE-000001', fecha: '2026-11-01', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 100, saldo: 100, estado: 'abierta', numero: '0002' }]);
  const a = env.venta('TE-000001', [['EQ-000001', 1100000]]).venta;
  const b = env.venta('TE-000001', [['EQ-000002', 2100000], ['EQ-000003', 500000]]).venta;
  assert.equal([a.numero, b.numero].join(), '0001,0003');
  assert.equal(env.fila('ventas', a.id).numero, '0001', 'en la hoja queda como texto con ceros');
  assert.equal([a.utilidad, b.utilidad, b.costo_total].join('|'), '100000||2000000');
  assert.equal(a.vence, '2027-01-04');
  const eq = env.fila('equipos', 'EQ-000001');
  assert.equal([eq.estado, eq.venta_linea_id].join(), 'vendido,' + env.filas('venta_lineas')[0].id);
});

test('abonos FIFO: paga la más vieja, sigue con la otra y lo que sobra queda a favor y se usa en la siguiente venta', () => {
  const env = base();
  const v2 = env.venta('TE-000001', [['EQ-000002', 2200000]], { fecha: '2026-12-10' }).venta;
  const v1 = env.venta('TE-000001', [['EQ-000001', 1100000]], { fecha: '2026-12-05' }).venta;
  let r = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1500000 });
  assert.equal(r.aplicaciones.map((a) => a.venta_id + ':' + a.monto_cop).join(), `${v1.id}:1100000,${v2.id}:400000`);
  assert.equal([env.fila('ventas', v1.id).estado, env.fila('ventas', v2.id).saldo].join(), 'pagada,1800000');
  r = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 2000000 });
  assert.equal(r.a_favor, 200000);
  const v3 = env.venta('TE-000001', [['EQ-000003', 3300000]]).venta;
  assert.equal(env.fila('ventas', v3.id).saldo, 3100000);
  // la suma de la ganancia realizada de una factura pagada es exactamente su ganancia
  const u = env.filas('aplicacion_abonos').filter((a) => a.venta_id === v2.id).reduce((s, a) => s + a.utilidad_realizada, 0);
  assert.equal(u, 200000);
});

test('anular un abono devuelve la deuda y saca la plata de la caja', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]]).venta;
  const r = env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1100000 });
  env.lock((c) => c.anularAbono_(c.buscar_('abonos', 'id', r.abono.id), 'error'));
  assert.equal([env.fila('ventas', v.id).saldo, env.fila('ventas', v.id).estado].join(), '1100000,abierta');
  assert.equal(env.ctx.saldosCuentas_()[env.cuenta('Efectivo')].saldo, 0);
});

test('contado: pide el pago completo, acepta varios medios y cuadra el redondeo de los USDT', () => {
  const env = base();
  const antes = env.filas('ventas').length;
  assert.throws(() => env.venta('TE-000001', [['EQ-000001', 1100000]], { tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1000000 }] }), /faltan \$100\.000/);
  assert.equal(env.filas('ventas').length, antes, 'si falla no queda nada guardado');
  assert.equal(env.fila('equipos', 'EQ-000001').estado, 'disponible');
  assert.equal(env.filas('movimientos_caja').length, 0);
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]], { tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 100000 }, { medio_id: env.cuenta('Wallet USDT'), monto: 270.27, tasa: 3700 }] }).venta;
  assert.equal([env.fila('ventas', v.id).saldo, env.fila('ventas', v.id).estado].join(), '0,pagada');
  assert.equal(env.fila('ventas', v.id).numero, '0001', 'el intento fallido no gastó número');
});

test('contado pagado con el saldo a favor del cliente', () => {
  const env = base();
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 700000 });
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]], { tipo: 'contado', usar_a_favor: true, pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 400000 }] }).venta;
  assert.equal(env.fila('ventas', v.id).estado, 'pagada');
  assert.equal(env.ctx.saldosAFavor_()['TE-000001'], undefined);
});

test('anular una venta devuelve los equipos y deja la plata a favor (o la anula también)', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1100000], ['EQ-000002', 2200000]], { pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 500000 }] }).venta;
  assert.equal(env.fila('ventas', v.id).saldo, 2800000);
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', v.id), { motivo: 'error' }, ADMIN));
  assert.equal(env.filas('equipos').filter((e) => e.estado === 'disponible').length, 3);
  assert.equal(env.ctx.saldosAFavor_()['TE-000001'], 500000);
  const v2 = env.venta('TE-000001', [['EQ-000001', 1100000]], { pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 300000 }] }).venta;
  assert.equal(env.fila('ventas', v2.id).saldo, 300000, 'usó 300.000 de contado y 500.000 que tenía a favor');
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', v2.id), { anularPagos: true }, ADMIN));
  assert.equal(env.ctx.saldosAFavor_()['TE-000001'], 500000);
  assert.equal(env.ctx.saldosCuentas_()[env.cuenta('Efectivo')].saldo, 500000);
});

test('precio: % o pesos, por cliente, socio o general; redondeo a 10.000 hacia arriba; protege con la tasa de hoy', () => {
  const env = base();
  const p = (eq, cli, m) => env.ctx.precioPara_(env.ctx.buscar_('equipos', 'id', eq), env.ctx.buscar_('productos', 'id', 'PR-000001'), cli ? env.ctx.buscar_('terceros', 'id', cli) : null, m);
  assert.equal(p('EQ-000001').sugerido, 1050000, 'general 5 %');
  assert.equal(p('EQ-000001', 'TE-000003').sugerido, 1050000, 'el socio sin margen_socio configurado usa el general');
  assert.equal(p('EQ-000001', null, { tipo: 'cop', valor: 73000 }).sugerido, 1080000);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { costo_cop: '', costo_total: '' }));
  const q = p('EQ-000003', 'TE-000001');
  assert.equal([q.origen, q.sugerido, q.minimo].join('|'), 'lista|4000000|', 'sin costo: precio de la lista y sin mínimo');
});

test('precio con margen de socio, propio y de la factura', () => {
  const env = base();
  env.fijarParametro('margen_socio', 0.03);
  env.ctx.reiniciarCache_();
  const eq = (id) => env.ctx.buscar_('equipos', 'id', id), ter = (id) => env.ctx.buscar_('terceros', 'id', id);
  assert.equal(env.ctx.precioPara_(eq('EQ-000001'), null, ter('TE-000003')).sugerido, 1030000, '3 % de 1.000.000 = 1.030.000');
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000001'), { margen_tipo: 'cop', margen_valor: 150000 }));
  const r = env.ctx.precioPara_(eq('EQ-000001'), null, ter('TE-000001'));
  assert.equal([r.sugerido, r.margen_origen, r.minimo].join(), '1150000,cliente,1000000');
  assert.equal(env.ctx.precioPara_(eq('EQ-000001'), null, ter('TE-000001'), { tipo: 'pct', valor: 3 }).sugerido, 1030000);
  // protección: el equipo costó 500 USDT a 3.500; hoy el dólar está a 3.700
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { costo_usdt: 500, costo_cop: 1750000, costo_total: 1750000 }));
  const q = env.ctx.precioPara_(eq('EQ-000002'), null, null, { tipo: 'pct', valor: 10 });
  assert.equal([q.costo, q.costo_reposicion, q.costo_ref, q.sugerido].join(), '1750000,1850000,1850000,2040000');
  assert.equal(env.ctx.bajoMinimo_(1840000, q), true);
  assert.equal(env.ctx.redondearPrecio_(1050000), 1050000);
  assert.equal(env.ctx.redondearPrecio_(1050001), 1060000);
});

test('cotizar: el asistente recibe el precio sugerido sin costo, margen ni mínimo', () => {
  const env = base();
  const a = env.ok('cotizar', { cliente_id: 'TE-000001', equipos: ['EQ-000001', '350000000000002'] });
  assert.equal(a.equipos.map((e) => e.sugerido).join(), '1050000,2100000');
  assert.equal(a.equipos[0].costo_ref, 1000000);
  const s = env.ok('cotizar', { cliente_id: 'TE-000001', equipos: ['EQ-000001'], margen_tipo: 'pct', margen_valor: 0 }, env.asis);
  assert.equal(s.equipos[0].sugerido, 1050000, 'el asistente no puede cambiar el margen para averiguar el costo');
  assert.equal(JSON.stringify(s).match(/costo|margen|minimo|utilidad/i), null);
});

test('protección de ganancias: bloquea al asistente (con aviso al administrador), confirma el administrador', () => {
  const env = base();
  const linea = (c, precio) => { const eq = c.buscar_('equipos', 'id', 'EQ-000001'); return [{ equipo: eq, producto: 'IPHONE 17', precio_cop: precio, cotizado: c.precioPara_(eq, null, null) }]; };
  const probar = (usuario, precio, data) => { try { env.lock((c) => c.protegerPrecios_(linea(c, precio), usuario, data)); return 'pasa'; } catch (e) { return e.apiCode + ' ' + e.message; } };
  assert.equal(probar(ASISTENTE, 1000000), 'pasa', 'al costo exacto no está por debajo');
  const m = probar(ASISTENTE, 990000);
  assert.match(m, /^VALIDATION .*por debajo de lo permitido/);
  assert.equal(/costo|m[ií]nimo|1\.000\.000/.test(m), false, 'el mensaje al asistente no deja ver el costo');
  assert.equal(env.filas('notificaciones').filter((n) => n.visible === true && /por debajo del mínimo/.test(n.mensaje)).length, 2, 'aviso a los dos administradores');
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'precioBajoMinimo').length, 1);
  assert.match(probar(ADMIN, 990000), /^CONFIRMAR/);
  assert.equal(probar(ADMIN, 990000, { confirmar_minimo: true }), 'pasa');
  env.fijarParametro('proteccion_modo', 'bloquear');
  assert.match(probar(ADMIN, 990000, { confirmar_minimo: true }), /^VALIDATION/);
  env.fijarParametro('proteccion_modo', 'avisar');
  assert.match(probar(ASISTENTE, 990000), /^CONFIRMAR/);
});

test('factura completa, estado de cuenta y lista de precios', () => {
  const env = base([1000000, 2000000, '']);
  env.reloj('2026-12-01T10:00:00-05:00');
  const { venta } = env.venta('TE-000001', [['EQ-000001', 1100000], ['EQ-000002', 2300000]]);
  env.reloj('2026-12-20T10:00:00-05:00');
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Wallet USDT'), monto: 100, tasa: 3700, nota: 'primer abono' });
  const d = JSON.parse(JSON.stringify(env.ctx.detalleVenta_(env.ctx.buscar_('ventas', 'id', venta.id), 'admin')));
  assert.equal(d.numero, '0001'); assert.equal(d.saldo, 3400000 - 370000); assert.equal(d.dias, 19); assert.equal(d.semaforo, 'amarillo');
  assert.equal(d.utilidad, 400000); assert.equal(d.utilidad_pct, 13.33);
  assert.deepEqual(d.lineas.map((l) => [l.imei, l.precio_cop, l.utilidad]), [['350000000000001', 1100000, 100000], ['350000000000002', 2300000, 300000]]);
  assert.deepEqual(d.abonos.map((a) => [a.medio, a.monto_moneda, a.tasa, a.monto_cop]), [['Wallet USDT', 100, 3700, 370000]]);
  const e = JSON.parse(JSON.stringify(env.ctx.estadoDeCuenta_(env.ctx.buscar_('terceros', 'id', 'TE-000001'))));
  assert.equal(e.saldo, 3030000); assert.equal(e.total_a_pagar, 3030000);
  assert.deepEqual(e.movimientos.map((m) => [m.tipo, m.cargo, m.abono, m.saldo]), [['factura', 3400000, 0, 3400000], ['abono', 0, 370000, 3030000]]);
  assert.equal(env.ctx.estadoDeCuenta_(env.ctx.buscar_('terceros', 'id', 'TE-000001'), '2026-12-10').saldo_anterior, 3400000);
  assert.equal(e.facturas[0].detalle.length, 2);
  // lista de precios: solo lo disponible; sin costo usa el precio base; el fijo manda
  const l = () => { env.ctx.reiniciarCache_(); return JSON.parse(JSON.stringify(env.ctx.listaDePrecios_({}))); };
  assert.deepEqual(l().productos.map((p) => [p.unidades, p.precio, p.origen_precio]), [[1, 4000000, 'lista']]);
  env.lock((c) => c.actualizar_('productos', c.buscar_('productos', 'id', 'PR-000001'), { precio_lista: 4200000 }));
  assert.deepEqual(l().productos.map((p) => [p.precio, p.origen_precio]), [[4200000, 'fijo']]);
});

test('un reintento con el mismo op no guarda dos veces', () => {
  const env = base();
  const d = { imei: '350000000000777', producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000001' };
  const r1 = env.api('recibirEquipo', d, env.admin, 'abc-123');
  const r2 = env.api('recibirEquipo', d, env.admin, 'abc-123');
  assert.equal(r1.ok && r2.ok, true);
  assert.equal([r1.repetida, r2.repetida].join(), ',true', 'la segunda avisa que ya estaba guardada');
  assert.equal(r2.data.id, r1.data.id);
  assert.equal(env.filas('equipos').filter((e) => e.imei === '350000000000777').length, 1);
  assert.equal(env.api('recibirEquipo', d, env.admin, 'otro').code, 'CONFLICT');
});

test('hoja de una versión anterior: la primera petición la actualiza sola y conserva los datos', () => {
  const env = crearEntorno();
  env.ctx.setup();
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
  // simula la hoja vieja: sin columnas nuevas, sin formatos, con textos convertidos por Sheets
  const eq = env.hoja('equipos');
  eq.colTexto = new Set();
  eq.datos = [eq.datos[0].slice(0, 19), ['EQ-000001', 356000000000001, '', '', 'nuevo', '', '', '', new Date(Date.UTC(2026, 11, 17, 5)), 'BO-000001', 'disponible']];
  const g = env.hoja('gastos');
  g.datos = [g.datos[0].slice(0, 8), ['GA-000001', '2026-11-01', 'arriendo', 'operativo', 'arriendo_y_administracion', 100, '', 'migracion'], ['GA-000002', '2026-11-01', 'cuota', 'financiero', 'cuota_banco_x', 50, '', 'migracion']];
  env.libro.hojas = env.libro.hojas.filter((h) => !['pagos_proveedor', 'categorias_gasto', 'margenes_hist'].includes(h.nombre));
  env.fijarParametro('version_esquema', '');
  env.cache.clear();
  env.token('t1', 'admin@ejemplo.com');
  const s = env.api('login', { idToken: 't1' });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(env.fila('equipos', 'EQ-000001').imei, '356000000000001', 'el IMEI vuelve a ser texto');
  assert.equal(env.fila('equipos', 'EQ-000001').fecha_ingreso, '2026-12-17');
  assert.equal(eq.datos[0].slice(-3).join(), 'costo_estimado,color,nota_carga');
  assert.ok(env.hoja('pagos_proveedor'));
  const cat = Object.fromEntries(env.filas('categorias_gasto').map((c) => [c.id, c.nombre]));
  assert.equal(env.filas('gastos').map((x) => cat[x.categoria_id]).join(), 'Arriendo y administración,Cuota banco x');
  assert.equal(env.filas('parametros').find((p) => p.clave === 'version_esquema').valor, env.ctx.versionHoja_());
});

test('la hoja crece sola cuando pasa de 1.000 filas', () => {
  const env = base();
  env.lock((c) => c.insertarVarios_('movimientos_inventario', Array.from({ length: 1200 }, (_, i) => ({ id: 'MI-' + i, fecha: '2026-12-01', tipo: 'traslado' }))));
  assert.equal(env.filas('movimientos_inventario').length, 1200);
});
