'use strict';
/** Ficha del equipo, servicio técnico, costos que faltan y productos. Datos ficticios. Hoy = 2026-12-20 10:00, tasa de hoy = 3.700. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

const eqDe = (env, id) => env.fila('equipos', id || 'EQ-000001');
const vivos = (env, tabla) => env.filas(tabla).filter((x) => x.anulado !== true && x.anulada !== true);
const arreglo = (env, d, sesion) => env.ok('guardarReparacion', Object.assign({ equipo_id: 'EQ-000001', descripcion: 'cambio de pantalla' }, d), sesion);
/** Cambia columnas de un equipo directamente en la hoja. */
const poner = (env, tabla, id, cambios) => env.lock((c) => c.actualizar_(tabla, c.buscar_(tabla, 'id', id), cambios));

test('ficha: costo desglosado, reposición, mínimo y lo que cuesta tenerlo quieto', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000001', { costo_usdt: 500, costo_cop: 1800000, flete_asignado: 50000, reparaciones_cop: 100000, costo_total: 1950000, proveedor_id: 'TE-000002' });
  const r = env.ok('getEquipo', { id: 'EQ-000001' });
  assert.equal([r.equipo.producto, r.equipo.proveedor, r.equipo.bodega, r.equipo.estado].join('|'), 'IPHONE 17 256GB NEGRO|PROVEEDOR UNO|BODEGA UNO|disponible');
  assert.equal(r.dias, 19, 'del 1 al 20 de diciembre');
  // reposición: 500 × 3.700 + 50.000 + 100.000 = 2.000.000 (más que lo que costó: ese es el mínimo)
  // quieto: 1.950.000 × 3 % × 19 / 30 = 37.050
  assert.deepEqual(r.costos, {
    costo_usdt: 500, costo_cop: 1800000, flete_asignado: 50000, reparaciones_cop: 100000, costo_total: 1950000, costo_estimado: false,
    costo_reposicion: 2000000, minimo: 2000000, tasa: 3700, costo_dinero: 37050, ligado_a_pedido: false
  });
  assert.deepEqual([r.venta, r.consignacion, r.pedido, r.baja, r.servicio], [null, null, null, null, null]);
  assert.equal(env.ok('getEquipo', { imei: '3500 0000 0000 001' }).equipo.id, 'EQ-000001', 'por IMEI, con espacios');
  assert.equal(env.falla('getEquipo', { imei: '999999999999999' }), 'VALIDATION');
  assert.equal(env.falla('getEquipo', {}), 'VALIDATION');
  const sin = base(['']).ok('getEquipo', { id: 'EQ-000001' }).costos;
  assert.deepEqual([sin.costo_cop, sin.costo_total, sin.minimo, sin.costo_dinero], [null, null, null, null], 'sin costo no se inventa un cero');
});

test('ficha: factura, consignación y días que se detienen al vender', () => {
  const env = base();
  env.reloj('2026-12-11T10:00:00-05:00');
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]]).venta;
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-08', tercero_id: 'TE-000004', equipo_id: 'EQ-000002', precio_pactado: 2300000, estado: 'en_consignacion', lote: 'C-0001' }]);
  poner(env, 'equipos', 'EQ-000002', { estado: 'consignado' });
  env.reloj('2026-12-20T10:00:00-05:00');
  const r = env.ok('getEquipo', { id: 'EQ-000001' });
  assert.deepEqual(r.venta, { id: v.id, numero: '0001', fecha: '2026-12-11', cliente_id: 'TE-000001', cliente: 'CLIENTE UNO', precio_cop: 1100000 });
  assert.equal(r.dias, 10, 'del 1 al 11: después de vendido no sigue contando');
  assert.equal(r.costos.costo_dinero, 10000, '1.000.000 × 3 % × 10 / 30');
  const c = env.ok('getEquipo', { id: 'EQ-000002' }, env.asis).consignacion;
  assert.deepEqual(c, { id: 'CO-000001', lote: 'C-0001', cliente_id: 'TE-000004', cliente: 'CLIENTE DOS', fecha_entrega: '2026-12-08', dias: 12, precio_pactado: 2300000 });
});

test('ficha: con solo un arreglo o un flete no se sabe cuánto costó el equipo', () => {
  const env = base(['', 2000000]);
  const r = arreglo(env, { valor_cop: 150000 });
  assert.deepEqual([r.costos.costo_total, r.costos.reparaciones_cop, r.costos.minimo, r.costos.costo_dinero, r.equipo.costo_total], [null, 150000, null, null, null]);
  assert.deepEqual(env.ok('listarEquipos').map((e) => e.costo_total), [null, 2000000], 'en el inventario tampoco sale un costo de mentira');
  assert.deepEqual(env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'baja', motivo: 'robo' }), { cambiados: 1, sin_cambio: 0, sin_costo: 1 });
  assert.equal([env.filas('gastos').length, env.ok('listarBajas')[0].costo_total].join('|'), '0|', 'la pérdida no son los 150.000 del arreglo');
  env.ok('guardarCosto', { ids: ['EQ-000001'], costo_cop: 1000000 });
  assert.equal([vivos(env, 'gastos')[0].valor, env.ok('listarBajas')[0].costo_total].join(), '1150000,1150000');
});

test('ficha: lo que salió antes de esta app no sigue contando días, y un margen dañado en la hoja no la deja sin abrir', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000001', { estado: 'vendido' }); poner(env, 'equipos', 'EQ-000002', { estado: 'baja' }); // de la carga inicial: sin factura ni movimiento
  for (const id of ['EQ-000001', 'EQ-000002']) {
    const r = env.ok('getEquipo', { id });
    assert.deepEqual([r.dias, r.costos.costo_dinero, r.costos.costo_total > 0], [null, null, true], id);
  }
  env.fijarParametro('proteccion_valor', 5000);
  const c = env.ok('getEquipo', { id: 'EQ-000003' }).costos;
  assert.deepEqual([c.costo_total, c.minimo], [3000000, null], 'solo falta el mínimo');
});

test('arreglo pagado de una vez: suma al costo, sale de la cuenta con su 4x1000, y corregirlo o anularlo lo deja como estaba', () => {
  const env = base();
  let r = arreglo(env, { valor_cop: 200000, cuenta_id: env.cuenta('Bancolombia'), proveedor_id: 'TE-000002', fecha: '2026-12-18' });
  assert.equal(env.saldo('Bancolombia'), -200800, '200.000 + 4 por mil (800)');
  assert.equal([eqDe(env).reparaciones_cop, eqDe(env).costo_total].join(), '200000,1200000');
  assert.deepEqual([r.reparaciones[0].valor_cop, r.reparaciones[0].cuenta, r.reparaciones[0].pago, r.reparaciones[0].proveedor, r.costos.costo_total], [200000, 'Bancolombia', 'pagado', 'PROVEEDOR UNO', 1200000]);
  const id = r.reparaciones[0].id, mov = vivos(env, 'movimientos_caja').find((m) => m.ref_tipo === 'reparaciones');
  assert.equal([mov.tipo, mov.ref_id, mov.fecha, mov.monto].join(), `reparacion,${id},2026-12-18,-200000`);

  // solo se corrige la descripción: el pago no se toca
  r = env.ok('guardarReparacion', { id, descripcion: 'cambio de pantalla y batería' });
  assert.equal(r.reparaciones[0].descripcion, 'cambio de pantalla y batería');
  assert.equal(env.fila('movimientos_caja', mov.id).anulado, false);
  assert.equal(env.filas('movimientos_caja').length, 2, 'el pago y su 4x1000');

  // eran 150.000 y en efectivo
  env.ok('guardarReparacion', { id, valor_cop: 150000, cuenta_id: env.cuenta('Efectivo') });
  assert.deepEqual([env.saldo('Bancolombia'), env.saldo('Efectivo')], [0, -150000]);
  assert.equal([eqDe(env).reparaciones_cop, eqDe(env).costo_total].join(), '150000,1150000');
  assert.equal(vivos(env, 'gastos').length, 0, 'el gasto del 4x1000 también se anuló');

  assert.equal(env.falla('anularReparacion', { id }), 'VALIDATION', 'pide el motivo');
  r = env.ok('anularReparacion', { id, motivo: 'quedó en garantía' });
  assert.deepEqual([env.saldo('Efectivo'), r.costos.costo_total, r.costos.reparaciones_cop, r.reparaciones[0].anulada, r.reparaciones[0].pago], [0, 1000000, 0, true, '']);
  assert.equal(env.falla('anularReparacion', { id, motivo: 'otra vez' }), 'VALIDATION');
  assert.equal(env.falla('guardarReparacion', { id, descripcion: 'x' }), 'VALIDATION', 'lo anulado no se corrige');
  assert.match(env.filas('bitacora').find((b) => b.accion === 'anularReparacion').despues_json, /quedó en garantía/);
});

test('arreglo: lo que el equipo ya traía de la carga inicial se respeta', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000001', { reparaciones_cop: 80000, costo_total: 1080000 }); // sin fila en reparaciones
  const id = arreglo(env, { valor_cop: 120000 }).reparaciones[0].id;
  assert.equal([eqDe(env).reparaciones_cop, eqDe(env).costo_total].join(), '200000,1200000');
  assert.equal(env.ok('getEquipo', { id: 'EQ-000001' }).reparaciones[0].pago, 'sin_caja', 'sin cuenta ni por pagar: ya estaba pagado antes');
  assert.equal(env.filas('movimientos_caja').length, 0);
  env.ok('anularReparacion', { id, motivo: 'repetido' });
  assert.equal([eqDe(env).reparaciones_cop, eqDe(env).costo_total].join(), '80000,1080000');
});

test('arreglo por pagar: crea la deuda sin sumarse dos veces al costo, y respeta lo que ya se pagó de ella', () => {
  const env = base();
  assert.equal(env.falla('guardarReparacion', { equipo_id: 'EQ-000001', descripcion: 'placa', valor_cop: 300000, por_pagar: true }), 'VALIDATION', 'falta a quién se le debe');
  assert.equal(env.falla('guardarReparacion', { equipo_id: 'EQ-000001', descripcion: 'placa', por_pagar: true, proveedor_id: 'TE-000002' }), 'VALIDATION', 'falta el valor');
  assert.equal(env.falla('guardarReparacion', { equipo_id: 'EQ-000001', descripcion: 'placa', valor_cop: 1, por_pagar: true, cuenta_id: env.cuenta('Efectivo'), proveedor_id: 'TE-000002' }), 'VALIDATION', 'pagado o por pagar, no las dos');
  assert.equal(env.filas('reparaciones').length + env.filas('cuentas_por_pagar').length, 0, 'si falla no queda nada');

  let r = arreglo(env, { valor_cop: 300000, por_pagar: true, proveedor_id: 'TE-000002' });
  const id = r.reparaciones[0].id, cxp = env.filas('cuentas_por_pagar')[0];
  assert.equal([cxp.concepto, cxp.moneda, cxp.valor, cxp.valor_cop, cxp.saldo, cxp.estado, cxp.proveedor_id, cxp.equipos_ids, cxp.pedido_id].join('|'), 'servicio técnico|COP|300000|300000|300000|pendiente|TE-000002||');
  assert.equal([r.reparaciones[0].pago, r.reparaciones[0].pendiente_cop, eqDe(env).costo_total].join(), 'por_pagar,300000,1300000');
  assert.equal(env.lock((c) => c.recalcularEquipos_(c.filas_('equipos'), ADMIN, 'prueba')), 0, 'el núcleo no la vuelve a sumar como flete');
  assert.equal(env.filas('movimientos_caja').length, 0, 'por pagar no mueve la caja');

  // ya se pagaron 100.000 desde Compras
  env.sembrar('pagos_proveedor', [{ id: 'PG-000001', fecha: '2026-12-19', cxp_id: cxp.id, proveedor_id: 'TE-000002', moneda: 'COP', monto: 100000, monto_cop: 100000 }]);
  r = env.ok('getEquipo', { id: 'EQ-000001' });
  assert.equal([r.reparaciones[0].pago, r.reparaciones[0].pendiente_cop].join(), 'parcial,200000');
  for (const d of [{ valor_cop: 90000 }, { cuenta_id: env.cuenta('Efectivo') }, { valor_cop: '' }, { proveedor_id: 'TE-000001' }]) {
    assert.equal(env.falla('guardarReparacion', Object.assign({ id }, d)), 'VALIDATION', JSON.stringify(d));
  }
  assert.equal(env.falla('anularReparacion', { id, motivo: 'x' }), 'VALIDATION', 'primero se anula el pago');
  env.ok('guardarReparacion', { id, valor_cop: 350000 });
  let c = env.fila('cuentas_por_pagar', cxp.id);
  assert.equal([c.valor, c.saldo, c.estado, eqDe(env).costo_total].join(), '350000,250000,parcial,1350000');
  env.ok('guardarReparacion', { id, valor_cop: 100000 });
  assert.equal(env.fila('cuentas_por_pagar', cxp.id).estado, 'pagada', 'bajó justo a lo pagado');

  // sin pagos vivos se puede pasar a "ya se pagó en efectivo": la deuda se anula
  poner(env, 'pagos_proveedor', 'PG-000001', { anulado: true });
  env.ok('guardarReparacion', { id, valor_cop: 100000, por_pagar: false, cuenta_id: env.cuenta('Efectivo') });
  assert.equal([env.fila('cuentas_por_pagar', cxp.id).estado, env.saldo('Efectivo'), env.fila('reparaciones', id).cxp_id, eqDe(env).costo_total].join('|'), 'anulada|-100000||1100000');
  // y de vuelta a por pagar: una deuda nueva y la plata vuelve a la caja
  env.ok('guardarReparacion', { id, por_pagar: true, cuenta_id: '' });
  assert.equal([env.saldo('Efectivo'), env.filas('cuentas_por_pagar').length, env.filas('cuentas_por_pagar')[1].saldo].join(), '0,2,100000');
  env.ok('anularReparacion', { id, motivo: 'no se hizo' });
  assert.equal(env.filas('cuentas_por_pagar').every((x) => x.estado === 'anulada'), true);
  assert.equal(eqDe(env).costo_total, 1000000);
});

test('arreglo pagado con USDT y pago ya conciliado', () => {
  const env = base();
  const id = arreglo(env, { valor_cop: 200000, cuenta_id: env.cuenta('Wallet USDT'), tasa: 3650 }).reparaciones[0].id;
  assert.equal(env.saldo('Wallet USDT'), -54.79, '200.000 ÷ 3.650');
  assert.equal(eqDe(env).costo_total, 1200000, 'el costo es el valor en pesos');
  env.ok('guardarReparacion', { id, descripcion: 'otra cosa' });
  assert.equal(vivos(env, 'movimientos_caja').length, 1);
  assert.equal(env.filas('movimientos_caja').length, 1, 'con la misma tasa el pago no se rehace');
  env.ok('guardarReparacion', { id, tasa: 4000 });
  assert.equal(env.saldo('Wallet USDT'), -50);

  const mov = vivos(env, 'movimientos_caja')[0];
  poner(env, 'movimientos_caja', mov.id, { conciliado: true });
  for (const [accion, d] of [['guardarReparacion', { id, valor_cop: 100000 }], ['anularReparacion', { id, motivo: 'error' }]]) {
    const r = env.api(accion, d, env.admin);
    assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_conciliado', accion);
  }
  env.ok('guardarReparacion', { id, descripcion: 'solo el texto' }); // no toca el pago: no pregunta
  env.ok('anularReparacion', { id, motivo: 'error', confirmar_conciliado: true });
  assert.equal(env.saldo('Wallet USDT'), 0);
});

test('la plata de un arreglo sale el día que se paga, no el día del arreglo', () => {
  const env = base();
  const id = arreglo(env, { fecha: '2026-12-12' }).reparaciones[0].id, banco = env.cuenta('Bancolombia');
  // Se envió el 12, se pagó el 18: 100.000 + 4x1000 (400), los dos con fecha del 18
  let r = env.ok('guardarReparacion', { id, valor_cop: 100000, cuenta_id: banco, fecha_pago: '2026-12-18' });
  const caja = () => vivos(env, 'movimientos_caja').map((m) => [m.tipo, m.fecha, m.monto].join()).join(' ');
  assert.equal(caja(), 'reparacion,2026-12-18,-100000 gmf,2026-12-18,-400');
  assert.equal([r.reparaciones[0].fecha, vivos(env, 'gastos').find((g) => g.origen === 'gmf').fecha].join(), '2026-12-12,2026-12-18', 'el arreglo conserva su fecha');
  // Corregir el arreglo (texto y fecha) no mueve el pago
  const mov = vivos(env, 'movimientos_caja')[0].id;
  env.ok('guardarReparacion', { id, descripcion: 'cambio de pantalla', fecha: '2026-12-13', cuenta_id: banco });
  assert.equal([caja(), vivos(env, 'movimientos_caja')[0].id === mov, env.fila('reparaciones', id).fecha].join('|'), 'reparacion,2026-12-18,-100000 gmf,2026-12-18,-400|true|2026-12-13');
  // Cambiar el valor conserva el día del pago; cambiar el día del pago lo pasa a ese día
  env.ok('guardarReparacion', { id, valor_cop: 50000 });
  assert.equal(caja(), 'reparacion,2026-12-18,-50000 gmf,2026-12-18,-200');
  env.ok('guardarReparacion', { id, cuenta_id: banco, fecha_pago: '2026-12-19' });
  assert.equal(caja(), 'reparacion,2026-12-19,-50000 gmf,2026-12-19,-200');
  assert.equal(env.falla('guardarReparacion', { id, cuenta_id: banco, fecha_pago: '2026-12-25' }), 'VALIDATION', 'todavía no llega ese día');
  env.ok('guardarReparacion', { id, descripcion: 'cambio de pantalla', fecha: '' });
  assert.equal(env.fila('reparaciones', id).fecha, '2026-12-13', 'si al corregir borran la fecha, queda la que tenía');
  assert.equal(env.saldo('Bancolombia'), -50200, 'lo anulado no resta');
});

test('corregir solo lo que se le hizo no rehace el pago, aunque la cuenta ya no se use, se haya pagado de más o manden una tasa', () => {
  const env = base(), banco = env.cuenta('Bancolombia');
  const id = arreglo(env, { valor_cop: 100000, cuenta_id: banco, fecha: '2026-12-18' }).reparaciones[0].id;
  const caja = () => env.filas('movimientos_caja').map((m) => [m.id, m.monto, m.anulado].join()).join(' '), antes = caja();
  env.ok('guardarReparacion', { id, descripcion: 'cambio de tapa', cuenta_id: banco, tasa: 3900 });
  assert.equal(caja(), antes, 'una tasa no importa en una cuenta en pesos');
  assert.equal(vivos(env, 'movimientos_caja').find((m) => m.ref_tipo === 'reparaciones').nota, 'Arreglo de IPHONE 17 256GB NEGRO (350000000000001): cambio de tapa', 'en el banco se lee lo corregido');

  poner(env, 'cuentas', banco, { activa: false });
  const r = env.ok('guardarReparacion', { id, descripcion: 'cambio de tapa y vidrio', valor_cop: 100000, cuenta_id: banco });
  assert.equal([caja(), r.reparaciones[0].cuenta, r.reparaciones[0].descripcion].join('|'), antes + '|Bancolombia|cambio de tapa y vidrio');
  assert.equal(env.falla('guardarReparacion', { id, valor_cop: 90000 }), 'VALIDATION', 'para sacar plata de ella sí debe estar activa');
  assert.equal(caja(), antes, 'y no se guardó a medias');

  // Se debían 200.000 y en Compras se pagaron 250.000
  const deuda = arreglo(env, { equipo_id: 'EQ-000002', valor_cop: 200000, por_pagar: true, proveedor_id: 'TE-000002' }).reparaciones[0];
  env.sembrar('pagos_proveedor', [{ id: 'PG-000001', fecha: '2026-12-19', cxp_id: deuda.cxp_id, proveedor_id: 'TE-000002', moneda: 'COP', monto: 250000, monto_cop: 250000 }]);
  const x = env.ok('guardarReparacion', { id: deuda.id, descripcion: 'placa', valor_cop: 200000, por_pagar: true, proveedor_id: 'TE-000002' }).reparaciones[0];
  assert.deepEqual([x.descripcion, x.pago, x.pendiente_cop, env.fila('cuentas_por_pagar', deuda.cxp_id).saldo], ['placa', 'pagado', 0, 0]);
  assert.equal(env.falla('guardarReparacion', { id: deuda.id, valor_cop: 240000 }), 'VALIDATION', 'el valor no baja de lo que ya se pagó');
});

test('arreglo: "cero" es que no costó; algo que no es un número no se guarda como cero', () => {
  const env = base();
  for (const v of ['abc', '-', 'gratis', '$', -5, '1e999']) assert.equal(env.falla('guardarReparacion', { equipo_id: 'EQ-000001', descripcion: 'placa', valor_cop: v }), 'VALIDATION', String(v));
  assert.equal(env.filas('reparaciones').length, 0);
  for (const v of [0, '0', '$ 0', '0,00', '0.0']) assert.equal(arreglo(env, { valor_cop: v }).reparaciones.length > 0, true, String(v));
  assert.equal(env.ok('getEquipo', { id: 'EQ-000001' }).reparaciones.every((r) => r.pago === 'no_costo' && r.valor_cop === 0), true);
  assert.equal(env.falla('guardarCosto', { ids: ['EQ-000002'], flete_cop: 'abc' }), 'VALIDATION');
});

test('arreglo anulado: ya no dice con qué se pagó sino por qué se anuló, y eso solo lo ve el administrador', () => {
  const env = base();
  const id = arreglo(env, { valor_cop: 80000, cuenta_id: env.cuenta('Efectivo') }).reparaciones[0].id;
  let r = env.ok('anularReparacion', { id, motivo: 'eran 777.777' }).reparaciones[0];
  assert.deepEqual([r.anulada, r.anulada_motivo, r.cuenta, r.cuenta_id, r.pago, r.pendiente_cop, r.falta_valor], [true, 'eran 777.777', '', '', '', 0, false]);
  r = env.ok('getEquipo', { id: 'EQ-000001' }, env.asis).reparaciones[0];
  assert.deepEqual([r.anulada, r.editable, 'anulada_motivo' in r], [true, false, false]);
});

test('el asistente registra el arreglo sin valor; el administrador recibe el aviso y lo completa', () => {
  const env = base();
  const r = arreglo(env, { valor_cop: 999999, cuenta_id: env.cuenta('Efectivo'), por_pagar: true, proveedor_id: 'TE-000002', estado: 'reparacion' }, env.asis);
  const fila = env.filas('reparaciones')[0];
  assert.equal([fila.valor_cop, fila.cuenta_id, fila.cxp_id, env.filas('movimientos_caja').length, env.filas('cuentas_por_pagar').length, eqDe(env).costo_total].join('|'), '|||0|0|1000000', 'los valores que mande se ignoran');
  assert.equal([eqDe(env).estado, r.reparaciones[0].editable, JSON.stringify(r).match(/costo|valor|cuenta/)].join(), 'reparacion,true,');
  const aviso = env.ok('getNotificaciones')[0];
  assert.match(aviso.mensaje, /^Asistente: registró un arreglo de IPHONE 17 256GB NEGRO \(350000000000001\): cambio de pantalla\. Quedó en servicio técnico con PROVEEDOR UNO\. Falta el valor\.$/);
  assert.equal([aviso.ref_tipo, aviso.ref_id].join(), 'equipos,EQ-000001');

  env.ok('guardarReparacion', { id: fila.id, descripcion: 'cambio de pantalla y tapa' }, env.asis);
  assert.match(env.ok('getNotificaciones')[0].mensaje, /^Asistente: corrigió el arreglo de IPHONE 17 256GB NEGRO \(350000000000001\): cambio de pantalla y tapa\. Sigue en servicio técnico con PROVEEDOR UNO\. Falta el valor\.$/);
  assert.equal(env.ok('getEquipo', { id: 'EQ-000001' }).reparaciones[0].falta_valor, true);
  const lista = env.ok('listarReparaciones').reparaciones[0];
  assert.deepEqual([lista.falta_valor, lista.valor_cop, lista.pago, lista.usuario], [true, null, 'falta_valor', 'Asistente']);

  env.ok('guardarReparacion', { id: fila.id, valor_cop: 0, estado: 'disponible', bodega_id: 'BO-000002' }); // garantía: no costó nada
  const listo = env.ok('getEquipo', { id: 'EQ-000001' });
  assert.deepEqual([listo.reparaciones[0].falta_valor, listo.reparaciones[0].pago, listo.equipo.estado, listo.equipo.bodega], [false, 'no_costo', 'disponible', 'BODEGA DOS']);
  assert.equal(env.falla('guardarReparacion', { id: fila.id, descripcion: 'otra' }, env.asis), 'FORBIDDEN', 'ya lo revisó el administrador');
  assert.equal(env.falla('guardarReparacion', { id: fila.id, equipo_id: 'EQ-000002', descripcion: 'x' }), 'VALIDATION', 'el arreglo es de otro equipo');
});

test('cuando el asistente dice que ya está listo, el aviso dice dónde quedó disponible, no que corrigió el arreglo', () => {
  const env = base(), dice = () => env.ok('getNotificaciones')[0].mensaje;
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'reparacion', motivo: 'no carga' }, env.asis);
  env.ok('guardarReparacion', { id: env.filas('reparaciones')[0].id, descripcion: 'cambio de batería', estado: 'disponible', bodega_id: 'BO-000002' }, env.asis);
  assert.equal(dice(), 'Asistente: puso disponible en BODEGA DOS IPHONE 17 256GB NEGRO (350000000000001): cambio de batería. Falta el valor.');
  env.ok('guardarReparacion', { id: env.filas('reparaciones')[0].id, descripcion: 'cambio de batería y tapa' }, env.asis);
  assert.equal(dice(), 'Asistente: corrigió el arreglo de IPHONE 17 256GB NEGRO (350000000000001): cambio de batería y tapa. Falta el valor.');
});

test('arreglo de un equipo ya vendido (garantía): baja la ganancia de su factura', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]]).venta;
  const id = arreglo(env, { valor_cop: 30000, cuenta_id: env.cuenta('Efectivo') }).reparaciones[0].id;
  assert.equal([env.fila('ventas', v.id).costo_total, env.fila('ventas', v.id).utilidad].join(), '1030000,70000');
  assert.equal(eqDe(env).estado, 'vendido');
  assert.equal(env.falla('guardarReparacion', { id, estado: 'disponible' }), 'VALIDATION', 'vendido no vuelve al inventario por aquí');
  env.ok('anularReparacion', { id, motivo: 'lo pagó el cliente' });
  assert.equal(env.fila('ventas', v.id).utilidad, 100000);
});

test('estado en grupo: enviar a servicio, volver a una bodega, y todo o nada', () => {
  const env = base();
  assert.deepEqual(env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000002', 'EQ-000001'], estado: 'reparacion', motivo: 'no carga', proveedor_id: 'TE-000002' }, env.asis), { cambiados: 2, sin_cambio: 0, sin_costo: 0 });
  assert.equal(env.filas('reparaciones').map((r) => [r.equipo_id, r.descripcion, r.proveedor_id, r.valor_cop].join(':')).join(' '), 'EQ-000001:no carga:TE-000002: EQ-000002:no carga:TE-000002:', 'cada uno queda con su arreglo pendiente');
  assert.match(env.ok('getNotificaciones')[0].mensaje, /^Asistente: envió a servicio técnico 2 equipos: IPHONE 17 256GB NEGRO \(350000000000001\), IPHONE 17 .*\. no carga\. Los tiene PROVEEDOR UNO$/);
  assert.equal(env.ok('getInicio').kpis.length > 0, true);

  assert.deepEqual(env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000003'], estado: 'disponible', bodega_id: 'BO-000002' }), { cambiados: 1, sin_cambio: 1, sin_costo: 0 }, 'el que ya estaba disponible se deja quieto');
  assert.equal([eqDe(env).estado, eqDe(env).bodega_id, eqDe(env, 'EQ-000003').bodega_id].join(), 'disponible,BO-000002,BO-000001');
  const m = env.filas('movimientos_inventario').filter((x) => x.equipo_id === 'EQ-000001');
  assert.equal(m.map((x) => [x.tipo, x.bodega_origen, x.bodega_destino].join(':')).join(' '), 'reparacion:BO-000001:BO-000001 listo:BO-000001:BO-000002');
  assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'disponible' }), 'VALIDATION', 'ya está disponible');

  poner(env, 'equipos', 'EQ-000003', { estado: 'consignado' });
  const r = env.api('cambiarEstadoEquipos', { ids: ['EQ-000002', 'EQ-000003'], estado: 'disponible' }, env.asis);
  assert.match(r.error, /No se cambió nada.*350000000000003.*consignación/);
  assert.equal(eqDe(env, 'EQ-000002').estado, 'reparacion', 'todos o ninguno');
  env.sembrar('bodegas', [{ id: 'BO-000009', nombre: 'CONSIGNACIÓN - X', tipo: 'consignacion', activa: true }]);
  for (const d of [{ ids: ['EQ-000002'], estado: 'disponible', bodega_id: 'BO-000009' }, { ids: ['EQ-000002'], estado: 'disponible', bodega_id: 'NO' }, { ids: [], estado: 'disponible' }, { ids: ['EQ-999999'], estado: 'disponible' }, { ids: ['EQ-000002'], estado: 'vendido' }]) {
    assert.equal(env.falla('cambiarEstadoEquipos', d), 'VALIDATION', JSON.stringify(d));
  }
});

test('baja: el costo queda como pérdida sin salir de la caja, sigue al costo y se anula si el equipo vuelve', () => {
  const env = base([1000000, 2000000, '']);
  assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'baja', motivo: 'robo' }, env.asis), 'FORBIDDEN');
  assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'baja' }), 'VALIDATION', 'pide el motivo');
  assert.deepEqual(env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002', 'EQ-000003'], estado: 'baja', motivo: 'robo en la calle' }), { cambiados: 2, sin_cambio: 0, sin_costo: 1 });
  let g = env.filas('gastos');
  assert.equal(g.length, 1, 'el que no tiene costo no suma pérdida todavía');
  assert.equal([g[0].valor, g[0].clase, g[0].subcategoria, g[0].origen, g[0].ref_id, g[0].cuenta_id].join('|'), '2000000|operativo|Pérdidas y siniestros|baja|EQ-000002|');
  assert.equal(env.filas('movimientos_caja').length, 0);
  assert.equal(env.ok('listarEquipos').map((e) => e.id).join(), 'EQ-000001', 'sale del inventario');
  const ficha = env.ok('getEquipo', { id: 'EQ-000002' });
  assert.deepEqual(ficha.baja, { fecha: '2026-12-20', motivo: 'robo en la calle', usuario: 'Administrador' });

  arreglo(env, { equipo_id: 'EQ-000002', valor_cop: 50000 });
  assert.equal(env.fila('gastos', g[0].id).valor, 2050000, 'un arreglo que faltaba anotar también se perdió');
  env.reloj('2026-12-22T10:00:00-05:00');
  env.ok('guardarCosto', { ids: ['EQ-000003'], costo_cop: 900000 });
  g = vivos(env, 'gastos').find((x) => x.ref_id === 'EQ-000003');
  assert.equal([g.valor, g.fecha].join(), '900000,2026-12-20', 'al cargar el costo aparece la pérdida, con la fecha de la baja');

  assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'disponible' }, env.asis), 'VALIDATION', 'el asistente no revierte una baja');
  assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'reparacion' }), 'VALIDATION');
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'disponible', motivo: 'apareció' });
  assert.equal(vivos(env, 'gastos').map((x) => x.ref_id).join(), 'EQ-000003');
  assert.equal([eqDe(env, 'EQ-000002').estado, eqDe(env, 'EQ-000002').costo_total].join(), 'disponible,2050000');
});

test('registrado por error: sale del inventario sin pérdida, vuelve a faltar en su pedido y el IMEI queda libre', () => {
  const env = base();
  env.sembrar('pedidos', [{ id: 'PE-000001', fecha: '2026-12-01', proveedor_id: 'TE-000002', estado: 'recibido', numero: '1', moneda: 'COP' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: 'PR-000001', cantidad: 2, valor_unit_usdt: 1000000, recibidos: 2 }]);
  poner(env, 'equipos', 'EQ-000001', { pedido_linea_id: 'LP-000001' });
  poner(env, 'equipos', 'EQ-000002', { pedido_linea_id: 'LP-000001' });
  const imei = String(eqDe(env).imei), quitar = (ids, motivo) => ({ ids, estado: 'anulado', motivo });
  assert.equal(env.falla('cambiarEstadoEquipos', quitar(['EQ-000001'], 'IMEI equivocado'), env.asis), 'FORBIDDEN');
  assert.equal(env.falla('cambiarEstadoEquipos', quitar(['EQ-000001'])), 'VALIDATION', 'pide qué pasó');
  // con arreglos o costos repartidos primero se anulan allá: si no, esa plata quedaría sumando a un equipo que no existe
  const r = arreglo(env, { equipo_id: 'EQ-000001', valor_cop: 50000 });
  assert.equal(env.falla('cambiarEstadoEquipos', quitar(['EQ-000001', 'EQ-000002'], 'IMEI equivocado')), 'VALIDATION');
  assert.equal(eqDe(env, 'EQ-000002').estado, 'disponible', 'si uno no se puede, no se toca ninguno');
  env.ok('anularReparacion', { id: r.reparaciones[0].id, motivo: 'era de otro' });

  assert.deepEqual(env.ok('cambiarEstadoEquipos', quitar(['EQ-000001'], 'IMEI equivocado')), { cambiados: 1, sin_cambio: 0, sin_costo: 0 });
  assert.equal([eqDe(env).estado, eqDe(env).pedido_linea_id].join(), 'anulado,');
  assert.deepEqual([env.fila('pedido_lineas', 'LP-000001').recibidos, env.fila('pedidos', 'PE-000001').estado], [1, 'recibido parcial'], 'vuelve a faltar por llegar');
  assert.equal(env.filas('gastos').length, 0, 'no es una pérdida');
  assert.equal(env.ok('listarEquipos').some((e) => e.id === 'EQ-000001'), false);
  assert.equal(env.ok('getEquipo', { id: 'EQ-000001' }).equipo.estado, 'anulado', 'queda el rastro');
  env.ok('recibirEquipo', { imei, pedido_linea_id: 'LP-000001', procedencia: 'nuevo', bodega_id: 'BO-000001' });
  assert.equal(env.fila('pedido_lineas', 'LP-000001').recibidos, 2, 'el mismo IMEI se recibe otra vez');
  for (const estado of ['disponible', 'baja', 'reparacion']) assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado, motivo: 'x' }), 'VALIDATION', estado);
});

test('baja: con el día en que pasó, y la lista dice cuándo, por qué y cuánto se perdió', () => {
  const env = base([1000000, 2000000, '', 4000000]);
  poner(env, 'equipos', 'EQ-000004', { estado: 'baja' }); // ya estaba de baja en la carga inicial
  const r = env.api('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000002'], estado: 'baja', motivo: 'robo', fecha: '2026-11-30' }, env.admin);
  assert.match(r.error, /No se cambió nada.*ingresó el 1-dic-2026, después de la fecha que escribió/);
  assert.equal(env.falla('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'baja', motivo: 'robo', fecha: '2026-12-21' }), 'VALIDATION', 'todavía no llega ese día');
  assert.equal([env.filas('gastos').length, eqDe(env).estado].join(), '0,disponible');

  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000003'], estado: 'baja', motivo: 'se lo robaron en el envío', fecha: '2026-12-15' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'baja', motivo: 'daño sin arreglo' });
  assert.equal(env.filas('gastos').map((g) => [g.ref_id, g.fecha, g.valor].join()).join(' '), 'EQ-000001,2026-12-15,1000000 EQ-000002,2026-12-20,2000000', 'la pérdida cae en el mes en que pasó');
  const f = env.ok('getEquipo', { id: 'EQ-000001' });
  assert.deepEqual([f.baja, f.dias], [{ fecha: '2026-12-15', motivo: 'se lo robaron en el envío', usuario: 'Administrador' }, 14], 'del 1 al 15');
  env.ok('guardarCosto', { ids: ['EQ-000003'], costo_cop: 700000 });
  assert.equal(vivos(env, 'gastos').find((g) => g.ref_id === 'EQ-000003').fecha, '2026-12-15', 'al cargarle el costo después, también');

  const l = env.ok('listarBajas');
  assert.deepEqual(l.map((e) => [e.id, e.baja_fecha, e.baja_motivo, e.costo_total].join('|')),
    ['EQ-000002|2026-12-20|daño sin arreglo|2000000', 'EQ-000001|2026-12-15|se lo robaron en el envío|1000000', 'EQ-000003|2026-12-15|se lo robaron en el envío|700000', 'EQ-000004|||4000000']);
  assert.equal(env.falla('listarBajas', {}, env.asis), 'FORBIDDEN');
  // Volvió y se volvió a perder con una fecha anterior: vale lo último que se registró
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'disponible' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'baja', motivo: 'pérdida', fecha: '2026-12-10' });
  assert.equal([env.ok('getEquipo', { id: 'EQ-000002' }).baja.motivo, env.ok('listarBajas').find((e) => e.id === 'EQ-000002').baja_fecha, vivos(env, 'gastos').filter((g) => g.ref_id === 'EQ-000002').map((g) => g.fecha).join()].join('|'), 'pérdida|2026-12-10|2026-12-10');
});

test('baja: usa la categoría aunque el dueño le cambie el nombre', () => {
  const env = base();
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'baja', motivo: 'daño' });
  const cat = env.filas('gastos')[0].categoria_id;
  poner(env, 'categorias_gasto', cat, { nombre: 'Pérdidas del negocio' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'baja', motivo: 'daño' });
  assert.equal([env.filas('gastos')[1].categoria_id, env.filas('gastos')[1].subcategoria].join(), cat + ',Pérdidas del negocio');
});

test('baja de un equipo de un pedido sin pagar del todo: el pago final corrige la pérdida', () => {
  const env = base();
  env.sembrar('pedidos', [{ id: 'PE-000001', fecha: '2026-10-01', proveedor_id: 'TE-000002', estado: 'recibido', numero: 'P-1', moneda: 'USDT' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: 'PR-000001', cantidad: 1, valor_unit_usdt: 1000, recibidos: 1 }]);
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000001', fecha: '2026-10-01', pedido_id: 'PE-000001', concepto: 'mercancia', moneda: 'USDT', valor: 1000, estado: 'parcial' }]);
  env.sembrar('pagos_proveedor', [{ id: 'PG-000001', cxp_id: 'CP-000001', moneda: 'USDT', monto: 800, tasa: 3500, monto_cop: 2800000 }]);
  poner(env, 'equipos', 'EQ-000001', { pedido_linea_id: 'LP-000001' });
  env.lock((c) => c.recalcularPedido_('PE-000001', ADMIN, 'prueba'));
  // 800 × 3.500 + 200 × 3.700 (hoy) = 3.540.000
  const f = env.ok('getEquipo', { id: 'EQ-000001' });
  assert.deepEqual([f.costos.costo_total, f.costos.costo_estimado, f.costos.ligado_a_pedido, f.pedido], [3540000, true, true, { id: 'PE-000001', numero: 'P-1' }]);
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'baja', motivo: 'llegó dañado' });
  assert.equal(env.filas('gastos')[0].valor, 3540000);
  env.sembrar('pagos_proveedor', [{ id: 'PG-000002', cxp_id: 'CP-000001', moneda: 'USDT', monto: 200, tasa: 3900, monto_cop: 780000 }]);
  env.lock((c) => c.recalcularPedido_('PE-000001', ADMIN, 'pago final'));
  assert.equal(env.filas('gastos')[0].valor, 3580000, '2.800.000 + 780.000');
});

test('cargar costos: en pesos, en USDT con su tasa, por grupos, y los de un pedido se omiten', () => {
  const env = base(['', '', '', 4000000, '']);
  poner(env, 'equipos', 'EQ-000005', { pedido_linea_id: 'LP-000001' });
  poner(env, 'equipos', 'EQ-000002', { reparaciones_cop: 60000, costo_total: 60000 }); // un arreglo no es el costo de compra
  const v = env.venta('TE-000001', [['EQ-000003', 1000000]]).venta;
  assert.equal(env.fila('ventas', v.id).utilidad, '', 'sin costo no se sabe la ganancia');
  const faltan = env.ok('listarSinCosto');
  assert.deepEqual(faltan.map((e) => [e.id, e.estado, e.reparaciones_cop, e.venta_numero].join()), ['EQ-000001,disponible,0,', 'EQ-000002,disponible,60000,', 'EQ-000003,vendido,0,0001']);

  const r = env.ok('guardarCosto', { lotes: [{ ids: ['EQ-000001', 'EQ-000005'], costo_cop: 850000 }, { ids: ['EQ-000002', 'EQ-000003'], costo_usdt: 250.5, tasa: 3600, flete_cop: 20000 }] });
  assert.deepEqual([r.guardados, r.vendidos, r.omitidos.map((o) => o.id + ': ' + o.motivo)], [3, 1, ['EQ-000005: su costo sale del pedido: cámbielo en Compras › Pedidos']]);
  // 250,50 × 3.600 = 901.800; + flete 20.000 = 921.800; el segundo además tiene 60.000 de arreglos
  assert.deepEqual(['EQ-000001', 'EQ-000002', 'EQ-000003'].map((id) => { const e = eqDe(env, id); return [e.costo_usdt, e.costo_cop, e.flete_asignado, e.costo_total].join('|'); }),
    ['|850000||850000', '250.5|901800|20000|981800', '250.5|901800|20000|921800']);
  assert.equal(env.fila('ventas', v.id).utilidad, 78200, '1.000.000 − 921.800');
  assert.equal(env.ok('listarSinCosto').length, 0);

  // cambiar un costo que ya estaba pide permiso; el mismo valor, no
  let c = env.api('guardarCosto', { ids: ['EQ-000004'], costo_cop: 4100000 }, env.admin);
  assert.equal([c.code, c.campo].join(), 'CONFIRMAR,confirmar_costo');
  assert.equal(eqDe(env, 'EQ-000004').costo_cop, 4000000);
  env.ok('guardarCosto', { ids: ['EQ-000004'], costo_cop: 4100000, confirmar_costo: true });
  env.ok('guardarCosto', { ids: ['EQ-000004'], costo_cop: 4100000 });
  env.ok('guardarCosto', { ids: ['EQ-000004'], flete_cop: 15000 });
  assert.equal([eqDe(env, 'EQ-000004').costo_cop, eqDe(env, 'EQ-000004').costo_total].join(), '4100000,4115000', 'solo el flete');
  for (const d of [{ ids: ['EQ-000001'] }, { ids: ['EQ-000001'], costo_cop: 0 }, { ids: ['EQ-000001'], costo_usdt: 100, tasa: 5 }, { ids: ['EQ-000001', 'EQ-999999'], costo_cop: 5 }, { lotes: [] }, { lotes: [{ ids: ['EQ-000001'], costo_cop: 5 }, { ids: ['EQ-000001'], costo_cop: 6 }] }]) {
    assert.equal(env.falla('guardarCosto', Object.assign({ confirmar_costo: true }, d)), 'VALIDATION', JSON.stringify(d));
  }
  assert.equal(eqDe(env).costo_cop, 850000);
});

test('cargar costos: el flete que se repartió desde Compras no se pisa', () => {
  const env = base(['', '']);
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000001', fecha: '2026-12-10', concepto: 'flete', moneda: 'COP', valor: 100000, estado: 'pendiente', equipos_ids: 'EQ-000001,EQ-000002' }]);
  env.lock((c) => c.recalcularEquipos_(c.filas_('equipos'), ADMIN, 'flete'));
  assert.equal(eqDe(env).flete_asignado, 50000);
  const r = env.ok('guardarCosto', { ids: ['EQ-000001'], costo_cop: 700000, flete_cop: 10000 });
  assert.equal([r.guardados, r.omitidos.length, eqDe(env).flete_asignado, eqDe(env).costo_total].join(), '1,1,50000,750000');
  assert.equal(env.ok('guardarCosto', { ids: ['EQ-000002'], flete_cop: 10000 }).guardados, 0);
});

test('cargar costos: si el flete en USDT no se ha pagado, el costo sigue siendo estimado y se mueve con la tasa', () => {
  const env = base(['', '']);
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000001', fecha: '2026-12-10', concepto: 'flete', moneda: 'USDT', valor: 100, estado: 'pendiente', equipos_ids: 'EQ-000001,EQ-000002' }]);
  env.lock((c) => c.recalcularEquipos_(c.filas_('equipos'), ADMIN, 'flete'));
  assert.equal(eqDe(env).flete_asignado, 185000, '100 USDT entre 2 equipos × 3.700');
  env.ok('guardarCosto', { ids: ['EQ-000001'], costo_cop: 700000 });
  assert.deepEqual([eqDe(env).costo_total, eqDe(env).costo_estimado], [885000, true]);
  assert.equal(env.ok('getEquipo', { id: 'EQ-000001' }).costos.costo_estimado, true, 'la ficha avisa que falta pagar una parte');
  env.fijarParametro('tasa_usdt_hoy', 4000);
  env.ctx.recalcularEstimados_(); // lo que corre cada madrugada
  assert.equal([eqDe(env).flete_asignado, eqDe(env).costo_total].join(), '200000,900000');
});

test('editar datos: números de la caja sin repetir, solo lo que cambia y con historial', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000001', { serie: 'ABC1', nota: 'caja abierta' }); // serial incompleto de la carga inicial
  poner(env, 'equipos', 'EQ-000002', { imei: 'C02SERIE0001', serie: 'C02SERIE0001' }); // un Mac: su número es el serial
  let r = env.ok('editarEquipo', { id: 'EQ-000001', bateria_pct: 88, procedencia: 'usado', nota: 'rayón en la tapa' }, env.asis);
  assert.deepEqual([r.equipo.bateria_pct, r.equipo.procedencia, r.equipo.nota], [88, 'usado', 'rayón en la tapa'], 'un dato viejo mal escrito no impide corregir los demás');
  const m = r.movimientos[r.movimientos.length - 1];
  assert.equal([m.tipo, m.usuario, m.nota].join('|'), 'edicion|Asistente|procedencia nuevo → usado; batería (vacío) → 88; nota');
  assert.match(env.ok('getNotificaciones')[0].mensaje, /corrigió IPHONE 17 256GB NEGRO \(350000000000001\): procedencia nuevo → usado/);
  const n = env.filas('movimientos_inventario').length;
  env.ok('editarEquipo', { id: 'EQ-000001', bateria_pct: 88, nota: 'rayón en la tapa', imei: '350000000000001', producto_id: 'PR-000001' }, env.asis);
  assert.equal(env.filas('movimientos_inventario').length, n, 'sin cambios no deja rastro, aunque mande los campos del administrador iguales');

  for (const d of [{ imei: '350000000000009' }, { producto_id: 'PR-000002' }, { proveedor_id: 'TE-000002' }, { fecha_ingreso: '2026-12-02' }]) {
    env.sembrar('productos', env.fila('productos', 'PR-000002') ? [] : [{ id: 'PR-000002', categoria: 'Mac', modelo: 'MACBOOK AIR', activo: true }]);
    assert.equal(env.falla('editarEquipo', Object.assign({ id: 'EQ-000001' }, d), env.asis), 'FORBIDDEN', JSON.stringify(d));
    env.ok('editarEquipo', Object.assign({ id: 'EQ-000001' }, d));
  }
  const e = eqDe(env);
  assert.equal([e.imei, e.producto_id, e.proveedor_id, e.fecha_ingreso, e.costo_total].join(), '350000000000009,PR-000002,TE-000002,2026-12-02,1000000');

  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', imei: '350000000000003' }), 'CONFLICT', 'IMEI de otro equipo');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', serie: 'C02SERIE0001' }), 'CONFLICT');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', serie: 'XY' }), 'VALIDATION', 'si se cambia, sí se valida');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', imei2: '350000000000009' }), 'VALIDATION', 'igual al IMEI 1');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', bateria_pct: 130 }), 'VALIDATION');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', procedencia: 'robado' }), 'VALIDATION');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', fecha_ingreso: '2027-01-01' }), 'VALIDATION');
  assert.equal(env.falla('editarEquipo', { id: 'EQ-000002', serie: 'C02SERIE0002' }, env.asis), 'FORBIDDEN', 'en un Mac el serial es su número principal');
  env.ok('editarEquipo', { id: 'EQ-000002', serie: 'C02SERIE0002' });
  assert.equal([eqDe(env, 'EQ-000002').imei, eqDe(env, 'EQ-000002').serie].join(), 'C02SERIE0002,C02SERIE0002');
});

test('editar datos: la fecha de ingreso no se borra y un producto desactivado vuelve a la lista', () => {
  const env = base();
  let r = env.api('editarEquipo', { id: 'EQ-000001', fecha_ingreso: '' }, env.admin);
  assert.equal([r.code, r.error, eqDe(env).fecha_ingreso].join('|'), 'VALIDATION|Escriba la fecha de ingreso.|2026-12-01', 'no se cambia por la de hoy');
  r = env.ok('editarEquipo', { id: 'EQ-000001', fecha_ingreso: '2026-12-05' });
  assert.equal(r.movimientos[r.movimientos.length - 1].nota, 'fecha de ingreso 1-dic-2026 → 5-dic-2026');
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'Mac', modelo: 'MACBOOK AIR', activo: false }]);
  env.ok('editarEquipo', { id: 'EQ-000001', producto_id: 'PR-000002' });
  assert.equal(env.fila('productos', 'PR-000002').activo, true, 'si no, el equipo no saldría al vender');
});

test('color de la carga inicial: es de cada equipo; se corrige en su columna y cambiar la nota no lo toca', () => {
  const env = base();
  poner(env, 'productos', 'PR-000001', { color: '' });
  poner(env, 'equipos', 'EQ-000001', { color: 'NEGRA', nota: 'sin caja', nota_carga: 'color NEGRA; sin caja' });
  poner(env, 'equipos', 'EQ-000002', { nota: 'color BLANCA; sin caja' }); // como venía antes de pasar a su columna
  const e = (id) => { const x = env.ok('getEquipo', { id: id || 'EQ-000001' }).equipo; return [x.producto, x.color, x.color_propio, x.nota].join('|'); };
  assert.deepEqual([e(), e('EQ-000002')], ['IPHONE 17 256GB|NEGRA|true|sin caja', 'IPHONE 17 256GB|BLANCA|true|sin caja'], 'la nota se ve sin el color');
  // El formulario manda los dos: solo cambia lo que cambió
  let r = env.ok('editarEquipo', { id: 'EQ-000001', color: 'NEGRA', nota: 'rayón en la tapa' }, env.asis);
  assert.deepEqual([eqDe(env).color, eqDe(env).nota, r.equipo.color, r.movimientos[0].nota], ['NEGRA', 'rayón en la tapa', 'NEGRA', 'nota']);
  r = env.ok('editarEquipo', { id: 'EQ-000001', color: 'azul', nota: 'rayón en la tapa' });
  assert.deepEqual([eqDe(env).color, eqDe(env).nota, r.equipo.color, r.movimientos[1].nota], ['AZUL', 'rayón en la tapa', 'AZUL', 'color NEGRA → AZUL']);
  assert.equal(env.ok('listarEquipos').find((x) => x.id === 'EQ-000001').color, 'AZUL', 'y así se ve en todas partes');
  const n = env.filas('movimientos_inventario').length;
  env.ok('editarEquipo', { id: 'EQ-000001', color: 'Azul', nota: 'rayón en la tapa' });
  assert.equal(env.filas('movimientos_inventario').length, n, 'lo mismo no deja rastro');
  env.ok('editarEquipo', { id: 'EQ-000001', color: null, nota: '' });
  assert.equal([eqDe(env).color, eqDe(env).nota, e()].join('/'), '//IPHONE 17 256GB||true|');
  env.ok('editarEquipo', { id: 'EQ-000001', nota: 'le cambiaron el color original' });
  assert.equal(e(), 'IPHONE 17 256GB||true|le cambiaron el color original', 'una nota que habla de color no le pone uno');
  env.ok('editarEquipo', { id: 'EQ-000001', color: 'rosa' });
  assert.equal(e(), 'IPHONE 17 256GB|ROSA|true|le cambiaron el color original');
  for (const color of ['ROSA 790 USDT', '$790']) assert.equal(env.falla('editarEquipo', { id: 'EQ-000001', color }, env.asis), 'VALIDATION', 'sale en la lista de precios del cliente');
  env.ok('editarEquipo', { id: 'EQ-000002', nota: 'con caja' });
  assert.equal([eqDe(env, 'EQ-000002').color, eqDe(env, 'EQ-000002').nota].join(), 'BLANCA,con caja', 'el que lo tenía en la nota pasa a su columna');
  poner(env, 'equipos', 'EQ-000003', { estado: 'reparacion', nota: 'color VERDE; Arreglo: pantalla' });
  assert.deepEqual(env.ok('listarReparaciones').en_servicio.map((x) => [x.color, x.nota].join('|')), ['VERDE|Arreglo: pantalla'], 'en "Qué se le hace" no sale el color');
  poner(env, 'equipos', 'EQ-000003', { estado: 'disponible', nota: '' });

  // Ponerle color al producto pinta todos sus equipos: se avisa si hay de otros
  const c = env.api('guardarProducto', { id: 'PR-000001', color: 'BLANCO' }, env.admin);
  assert.equal([c.code, c.campo].join(), 'CONFIRMAR,confirmar_color');
  assert.match(c.error, /hay de otros: ROSA \(1\)\.\nSi le pone BLANCO/, 'BLANCA y BLANCO son el mismo');
  assert.equal(env.fila('productos', 'PR-000001').color, '');
  env.ok('guardarProducto', { id: 'PR-000001', color: 'BLANCO', confirmar_color: true });
  assert.equal(e('EQ-000002'), 'IPHONE 17 256GB BLANCO|BLANCO|false|con caja', 'manda el del producto');
  env.ok('editarEquipo', { id: 'EQ-000002', color: 'VERDE' });
  assert.equal(eqDe(env, 'EQ-000002').color, 'BLANCA', 'y se cambia en el producto');
});

test('servicio técnico: hace cuántos días, qué se le hace, quién lo tiene, e historial con buscador', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000003', { estado: 'reparacion' }); // puesto así en la carga inicial: sin movimiento
  env.reloj('2026-11-10T10:00:00-05:00');
  const viejo = arreglo(env, { descripcion: 'cambio de batería', valor_cop: 90000, fecha: '2026-11-09', estado: 'reparacion' }).reparaciones[0].id;
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'disponible' });
  env.reloj('2026-12-15T10:00:00-05:00');
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'reparacion' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'reparacion', motivo: 'no enciende', proveedor_id: 'TE-000002', fecha: '2026-12-12' });
  env.reloj('2026-12-20T10:00:00-05:00');
  let r = env.ok('listarReparaciones');
  assert.deepEqual(r.en_servicio.map((e) => [e.id, e.dias_en_servicio, e.desde_servicio, e.ultima ? e.ultima.descripcion + '/' + e.ultima.proveedor : null]), [
    ['EQ-000002', 8, '2026-12-12', 'no enciende/PROVEEDOR UNO'], // lo tenían desde el 12 aunque se anotó el 15
    ['EQ-000001', 5, '2026-12-15', null], // el arreglo de noviembre es de otra estadía
    ['EQ-000003', null, '', null]
  ]);
  assert.deepEqual(r.reparaciones.map((x) => [x.fecha, x.imei, x.valor_cop, x.falta_valor].join()), ['2026-12-12,350000000000002,,true', '2026-11-09,350000000000001,90000,false']);
  assert.equal(r.hay_mas, false);
  r = env.ok('listarReparaciones', { texto: 'BATERÍA' });
  assert.equal([r.reparaciones.map((x) => x.id).join(), r.en_servicio.length].join(), viejo + ',3', 'el buscador es para el historial');
  assert.equal(env.ok('listarReparaciones', { desde: '2026-12-01' }).reparaciones.length, 1);
  assert.equal(env.ok('listarReparaciones', { hasta: '2026-11-30' }).reparaciones.length, 1);
  env.ok('anularReparacion', { id: viejo, motivo: 'prueba' });
  assert.equal(env.ok('listarReparaciones').reparaciones.length, 1);
  assert.deepEqual(env.ok('getEquipo', { id: 'EQ-000001' }).servicio, { desde: '2026-12-15', dias: 5, desde_antes: false, arreglo_id: '' });
});

test('marcar listo por error y devolverlo el mismo día no reinicia la cuenta de los días', () => {
  const env = base(), cambiar = (estado) => env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000003'], estado });
  const como = () => env.ok('listarReparaciones').en_servicio.map((e) => [e.id, e.dias_en_servicio, e.ultima ? e.ultima.descripcion : ''].join()).join(' ');
  poner(env, 'equipos', 'EQ-000003', { estado: 'reparacion' }); // así desde la carga inicial
  env.reloj('2026-12-12T10:00:00-05:00');
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'reparacion', motivo: 'no enciende', proveedor_id: 'TE-000002' });
  env.reloj('2026-12-20T10:00:00-05:00');
  assert.equal(como(), 'EQ-000001,8,no enciende EQ-000003,,'); // del 12 al 20
  cambiar('disponible');
  env.reloj('2026-12-20T18:00:00-05:00');
  cambiar('reparacion');
  assert.equal(como(), 'EQ-000001,8,no enciende EQ-000003,,', 'siguen como estaban, también el de la carga inicial');
  assert.deepEqual(env.ok('getEquipo', { id: 'EQ-000001' }).servicio, { desde: '2026-12-12', dias: 8, desde_antes: false, arreglo_id: 'RE-000001' });
  // Si vuelve otro día sí es una estadía nueva
  cambiar('disponible');
  env.reloj('2026-12-21T09:00:00-05:00');
  cambiar('reparacion');
  assert.equal(como(), 'EQ-000001,0, EQ-000003,0,');
});

test('servicio técnico: anotarle hoy un arreglo a uno de la carga inicial no lo vuelve "de hoy"', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000001', { estado: 'reparacion', bodega_id: 'BO-000002' }); // sin movimiento: así venía
  const s = () => { const x = env.ok('getEquipo', { id: 'EQ-000001' }).servicio, l = env.ok('listarReparaciones').en_servicio[0]; assert.deepEqual([l.dias_en_servicio, l.desde_servicio, l.desde_antes], [x.dias, x.desde, x.desde_antes]); return x; };
  assert.deepEqual(s(), { desde: '', dias: null, desde_antes: false, arreglo_id: '' });
  arreglo(env, { descripcion: 'batería' }, env.asis);
  assert.deepEqual(s(), { desde: '2026-12-20', dias: 0, desde_antes: true, arreglo_id: 'RE-000001' }, 'hoy o antes: no se sabe desde cuándo');
  env.ok('guardarReparacion', { id: 'RE-000001', fecha: '2026-12-12' });
  assert.deepEqual(s(), { desde: '2026-12-12', dias: 8, desde_antes: true, arreglo_id: 'RE-000001' });
  assert.equal(env.ok('listarReparaciones').reparaciones[0].bodega_id, 'BO-000002', 'el historial dice dónde está, para proponer esa bodega al recibirlo');
});

test('marcar listos por error y deshacerlo devuelve cada uno a la bodega donde estaba', () => {
  const env = base();
  poner(env, 'equipos', 'EQ-000002', { bodega_id: 'BO-000002' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000002'], estado: 'reparacion' });
  const donde = () => ['EQ-000001', 'EQ-000002'].map((id) => eqDe(env, id).estado + ':' + eqDe(env, id).bodega_id).join(' ');
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000002'], estado: 'disponible', bodega_id: 'BO-000001' });
  assert.equal(donde(), 'disponible:BO-000001 disponible:BO-000001');
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000002'], estado: 'reparacion', deshacer: true });
  assert.equal(donde(), 'reparacion:BO-000001 reparacion:BO-000002');
  assert.equal(env.filas('reparaciones').length, 0, 'deshacer no inventa un arreglo');
  // Si esa bodega ya no existe, se queda donde está
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'disponible', bodega_id: 'BO-000001' });
  poner(env, 'bodegas', 'BO-000002', { activa: false });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000002'], estado: 'reparacion', deshacer: true });
  assert.equal(eqDe(env, 'EQ-000002').bodega_id, 'BO-000001');
});

test('productos: crear, corregir y desactivar sin repetidos ni equipos escondidos', () => {
  const env = base();
  const p = env.ok('guardarProducto', { categoria: 'iphone', modelo: ' iphone  17 ', capacidad: '256gb', color: 'silver' });
  assert.deepEqual(p, { id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'SILVER', producto: 'IPHONE 17 256GB SILVER', activo: true, disponibles: 0, unidades: 0, precio_lista: null, equipos: 0, sin_costo: 0, unido_a: '' });
  let r = env.api('guardarProducto', { categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256 GB', color: 'Negro' }, env.admin);
  assert.equal(r.code, 'CONFLICT', '"256 GB" es "256GB"');
  assert.match(r.error, /Ya existe IPHONE 17 256GB NEGRO/);
  assert.equal(env.falla('guardarProducto', { id: p.id, color: 'NEGRO' }), 'CONFLICT');
  assert.equal(env.falla('guardarProducto', { modelo: '  ' }), 'VALIDATION');
  assert.equal(env.ok('guardarProducto', { modelo: 'MACBOOK AIR', categoria: '' }).categoria, 'Mac', 'sin categoría se saca del modelo');
  assert.match(env.api('guardarProducto', { id: p.id, categoria: 'LOTE 790 USDT' }, env.admin).error, /La categoría sale en las listas y la ve el asistente/, 'lo que costó tampoco puede ir en la categoría');
  assert.equal(env.ok('guardarProducto', { id: p.id, color: 'AZUL' }).producto, 'IPHONE 17 256GB AZUL');
  assert.equal(env.falla('guardarProducto', { id: 'PR-000001', activo: false }), 'VALIDATION', 'tiene 3 equipos en inventario');
  env.sembrar('pedidos', [{ id: 'PE-000001', estado: 'abierto', moneda: 'USDT' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: p.id, cantidad: 2, recibidos: 0 }]);
  assert.equal(env.falla('guardarProducto', { id: p.id, activo: false }), 'VALIDATION', 'viene en un pedido');
  poner(env, 'pedidos', 'PE-000001', { estado: 'anulado' });
  env.ok('guardarProducto', { id: p.id, activo: false });
  assert.equal(env.ok('listarProductos').some((x) => x.id === p.id), false);
  assert.equal(env.ok('listarProductos', { incluir_inactivos: true }).find((x) => x.id === p.id).activo, false);
  r = env.api('guardarProducto', { modelo: 'IPHONE 17', capacidad: '256GB', color: 'AZUL' }, env.admin);
  assert.match(r.error, /desactivado/);
  env.ok('recibirEquipo', { imei: '350000000000201', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'AZUL', procedencia: 'nuevo', bodega_id: 'BO-000001' });
  assert.equal(env.fila('productos', p.id).activo, true, 'si vuelve a llegar, vuelve a la lista');
  const n = env.ok('listarProductos').find((x) => x.id === 'PR-000001');
  assert.deepEqual([n.disponibles, n.unidades, n.equipos], [3, 3, 3]);
});

test('unir productos repetidos: pasan los equipos y los pedidos, y el nombre viejo sigue llevando al correcto', () => {
  const env = base(['', 2000000, 3000000]);
  env.sembrar('productos', [
    { id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'SILVER', activo: true }, { id: 'PR-000003', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'SIVER', precio_lista: 4500000 },
    { id: 'PR-000004', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'PLATA', activo: true }
  ]);
  env.fijarParametro('contador_PR', 4);
  poner(env, 'equipos', 'EQ-000001', { producto_id: 'PR-000003' }); poner(env, 'equipos', 'EQ-000002', { producto_id: 'PR-000003' });
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: 'PR-000003', cantidad: 2, recibidos: 0 }]);
  const v = env.venta('TE-000001', [['EQ-000002', 2300000]]).venta;

  const r = env.api('unirProductos', { id: 'PR-000002', repetidos: ['PR-000003'] }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_unir');
  assert.match(r.error, /Queda IPHONE 17 256GB SILVER\.\nDesaparece IPHONE 17 256GB SIVER\.\nPasan 2 equipos \(1 en inventario\)/);
  assert.equal(eqDe(env).producto_id, 'PR-000003', 'sin confirmar no cambia nada');
  const p = env.ok('unirProductos', { id: 'PR-000002', repetidos: ['PR-000003', 'PR-000002', 'PR-000003'], confirmar_unir: true });
  assert.deepEqual([p.id, p.equipos, p.unidades, p.sin_costo, p.precio_lista], ['PR-000002', 2, 1, 1, 4500000], 'y toma el precio fijo que tenía el repetido');
  assert.equal(env.fila('pedido_lineas', 'LP-000001').producto_id, 'PR-000002');
  assert.equal(env.ctx.detalleVenta_(env.ctx.buscar_('ventas', 'id', v.id), 'admin').lineas[0].producto, 'IPHONE 17 256GB SILVER');
  assert.equal(env.ok('listarProductos').map((x) => x.id).sort().join(), 'PR-000001,PR-000002,PR-000004');

  // después se une SILVER con PLATA: todo termina en PLATA, también lo que alguien escriba como SIVER
  env.ok('unirProductos', { id: 'PR-000004', repetidos: ['PR-000002'], confirmar_unir: true });
  assert.equal(env.fila('productos', 'PR-000003').unido_a, 'PR-000004');
  env.ok('recibirEquipo', { imei: '350000000000202', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'SIVER', procedencia: 'nuevo', bodega_id: 'BO-000001' }, env.asis);
  assert.equal(env.filas('equipos').find((e) => e.imei === '350000000000202').producto_id, 'PR-000004');
  assert.equal(env.fila('productos', 'PR-000003').activo, false);

  assert.equal(env.ok('guardarProducto', { id: 'PR-000004', color: 'SILVER' }).producto, 'IPHONE 17 256GB SILVER', 'el que queda puede tomar el nombre de uno que se le unió');
  assert.equal(env.falla('guardarProducto', { id: 'PR-000001', color: 'SIVER' }), 'CONFLICT', 'otro no');
  assert.equal(env.falla('guardarProducto', { id: 'PR-000003', color: 'X' }), 'VALIDATION');
  for (const d of [{ id: 'PR-000004', repetidos: [] }, { id: 'PR-000004', repetidos: ['PR-000004'] }, { id: 'PR-000004', repetidos: ['PR-000003'] }, { id: 'PR-000003', repetidos: ['PR-000001'] }, { id: 'PR-000004', repetidos: ['NO'] }]) {
    assert.equal(env.falla('unirProductos', Object.assign({ confirmar_unir: true }, d)), 'VALIDATION', JSON.stringify(d));
  }
});

test('productos: uno que ya venía repetido se puede desactivar o cambiar de categoría, pero no volver a repetirse', () => {
  const env = base();
  env.sembrar('productos', [{ id: 'PR-000002', categoria: '', modelo: 'IPHONE 17', capacidad: '256 GB', color: 'NEGRO', activo: true }]);
  assert.equal(env.ok('guardarProducto', { id: 'PR-000002', categoria: 'iphone' }).categoria, 'iPhone');
  assert.equal(env.ok('guardarProducto', { id: 'PR-000002', activo: false }).activo, false);
  assert.equal(env.falla('guardarProducto', { id: 'PR-000002', activo: true }), 'CONFLICT', 'activarlo otra vez lo repetiría');
  assert.equal(env.ok('guardarProducto', { id: 'PR-000002', color: 'AZUL', activo: true }).producto, 'IPHONE 17 256 GB AZUL');
  // El nombre lo ven los dos: no puede llevar lo que costó
  for (const d of [{ modelo: 'IPHONE 17 860 USDT' }, { modelo: 'IPHONE 17', color: 'NEGRO $860' }, { modelo: 'IPHONE 17', capacidad: '860 usd' }]) assert.match(env.api('guardarProducto', d, env.admin).error, /no puede llevar valores en USDT ni en pesos/, JSON.stringify(d));
});

test('recibir: el mismo producto escrito casi igual no crea uno repetido', () => {
  const env = base();
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE-17', capacidad: '256GB', color: 'NEGRO', activo: false }]);
  env.fijarParametro('contador_PR', 2);
  env.ok('recibirEquipo', { imei: '350000000000301', producto_texto: 'iPhone 17', capacidad: '256 GB', color: 'negro', procedencia: 'nuevo', bodega_id: 'BO-000001' }, env.asis);
  assert.equal([env.filas('productos').length, env.filas('equipos').find((e) => e.imei === '350000000000301').producto_id].join(), '2,PR-000001', 'y va al que está activo');
  env.ok('recibirEquipo', { imei: '350000000000302', producto_texto: 'iPhone 17', capacidad: '512GB', color: 'negro', procedencia: 'nuevo', bodega_id: 'BO-000001' });
  assert.equal(env.filas('productos').length, 3, 'otra capacidad sí es otro producto');
});

test('unir productos: la confirmación dice en cuánto queda el precio de lista y si hay equipos de otro color', () => {
  const env = base();
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: '', activo: true, precio_lista: 4100000 }, { id: 'PR-000003', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'NEGRA', activo: true, precio_lista: 4300000 }]);
  poner(env, 'equipos', 'EQ-000001', { producto_id: 'PR-000002', nota: 'color BLANCA' }); poner(env, 'equipos', 'EQ-000002', { producto_id: 'PR-000002', nota: 'color NEGRA' });
  let r = env.api('unirProductos', { id: 'PR-000001', repetidos: ['PR-000002'] }, env.admin);
  assert.match(r.error, /Pasan 2 equipos \(2 en inventario\).*\nEl precio de lista fijo queda en \$4\.100\.000\.\nOjo: van a salir como NEGRO unos que tienen anotado otro color: BLANCA \(1\)\.\n¿Unirlos\?$/);
  assert.equal(env.ok('unirProductos', { id: 'PR-000001', repetidos: ['PR-000002'], confirmar_unir: true }).precio_lista, 4100000);
  r = env.api('unirProductos', { id: 'PR-000001', repetidos: ['PR-000003'] }, env.admin);
  assert.match(r.error, /No hay equipos para pasar\.\nEl precio de lista fijo queda en \$4\.100\.000\.\n¿Unirlos/, 'el otro tenía 4.300.000: se dice cuál manda');
  env.sembrar('productos', [{ id: 'PR-000004', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '512GB', color: 'NEGRO', activo: true }, { id: 'PR-000005', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256 gb', color: 'NEGRO', activo: true }]);
  assert.match(env.api('unirProductos', { id: 'PR-000001', repetidos: ['PR-000004'] }, env.admin).error, /\nOjo: no tienen la misma capacidad\.\n¿Unirlos/, 'unir no se puede deshacer');
  assert.doesNotMatch(env.api('unirProductos', { id: 'PR-000001', repetidos: ['PR-000005'] }, env.admin).error, /Ojo/);
});

test('permisos: el asistente no recibe valores ni puede lo del administrador', () => {
  const env = base([1000000, 2000000, '']);
  arreglo(env, { valor_cop: 777777, cuenta_id: env.cuenta('Efectivo'), proveedor_id: 'TE-000002', estado: 'reparacion' });
  arreglo(env, { equipo_id: 'EQ-000002', descripcion: 'tapa', valor_cop: 777777, por_pagar: true, proveedor_id: 'TE-000002' });
  poner(env, 'productos', 'PR-000001', { precio_lista: 777777 });
  const vistos = [
    env.ok('getEquipo', { id: 'EQ-000001' }, env.asis), env.ok('getEquipo', { id: 'EQ-000002' }, env.asis), env.ok('listarReparaciones', {}, env.asis), env.ok('listarProductos', { incluir_inactivos: true }, env.asis),
    env.api('guardarReparacion', { id: 'RE-000001', descripcion: 'x' }, env.asis), env.api('guardarReparacion', { id: 'RE-000002', valor_cop: 1 }, env.asis)
  ];
  const texto = JSON.stringify(vistos);
  assert.equal(texto.match(/777|costo|valor_cop|cuenta|margen|utilidad|minimo|pago"|pendiente|falta_valor|precio_lista|1000000|2000000/), null);
  assert.equal(vistos[2].en_servicio[0].ultima.descripcion, 'cambio de pantalla');
  for (const [accion, d] of [
    ['guardarCosto', { ids: ['EQ-000003'], costo_cop: 1 }], ['listarSinCosto', {}], ['listarBajas', {}], ['anularReparacion', { id: 'RE-000001', motivo: 'x' }], ['guardarProducto', { modelo: 'X' }],
    ['unirProductos', { id: 'PR-000001', repetidos: ['PR-000002'] }], ['cambiarEstadoEquipos', { ids: ['EQ-000003'], estado: 'baja', motivo: 'x' }]
  ]) assert.equal(env.falla(accion, d, env.asis), 'FORBIDDEN', accion);
  // y ningún aviso ni movimiento que él ve lleva valores
  assert.equal(JSON.stringify(env.filas('movimientos_inventario')).includes('777'), false);
});

test('una hoja que ya estaba instalada recibe las columnas nuevas al final, sin tocar los datos', () => {
  const env = base();
  const p = env.hoja('productos'), r = env.hoja('reparaciones');
  p.datos = p.datos.map((f) => f.slice(0, 12)); r.datos = r.datos.map((f) => f.slice(0, 10));
  env.ctx.setup();
  assert.equal([p.datos[0].slice(12), r.datos[0].slice(10), p.datos[1][2]].join(' '), 'unido_a cxp_id,anulada_motivo IPHONE 17');
});
