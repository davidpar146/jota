'use strict';
/**
 * Resumen del negocio (getResumen) e Inicio (getInicio). Datos ficticios. Hoy = domingo 2026-12-20, tasa de hoy = 3.700.
 * Los números están calculados a mano en los comentarios.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN, ASISTENTE } = require('./base');

const M = 1000000;
/** Los objetos del servidor vienen de otro contexto de node:vm: se pasan por JSON para poder compararlos. */
const plano = (x) => JSON.parse(JSON.stringify(x));
const parte = (o, llaves) => Object.fromEntries(llaves.map((k) => [k, o[k]]));

function cuenta(env, nombre, datos) { env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', nombre), datos)); }
function gasto(env, fecha, categoria, monto, medio, extra) {
  return env.lock((c) => c.registrarGasto_(Object.assign({
    fecha, descripcion: categoria, categoria: c.buscar_('categorias_gasto', 'nombre', categoria), monto, cuenta_id: medio ? c.buscar_('cuentas', 'nombre', medio).id : ''
  }, extra || {}), ADMIN));
}
function abonar(env, tercero, fecha, monto, medio, extra) { return env.abono(Object.assign({ tercero_id: tercero, fecha, monto, medio_id: env.cuenta(medio) }, extra || {})); }
const mes = (env, ini, fin) => env.ok('getResumen', { tipo: 'mes', desde: ini, hasta: fin });
const DIC = ['2026-12-01', '2026-12-31'], NOV = ['2026-11-01', '2026-11-30'];

/**
 * El caso completo. Saldos iniciales el 1 de noviembre: Bancolombia 10.000.000, efectivo 2.000.000 y 1.000 USDT.
 *
 * VENTAS                                              costo        precio     ganancia
 *   10-nov  0001 CLIENTE UNO  crédito  EQ1          1.000.000    1.200.000     200.000
 *   02-dic  0002 CLIENTE UNO  crédito  EQ2 + EQ3    5.000.000    5.800.000     800.000
 *   10-dic  0003 CLIENTE DOS  contado  EQ5        no se conoce   1.500.000        —
 *   15-dic  0004 CLIENTE DOS  contado  EQ4          4.000.000    4.400.000     400.000   (1.000 USDT a 3.700 + 700.000 en efectivo)
 *   18-dic  0005 anulada               EQ6
 * ABONOS
 *   20-nov  CLIENTE UNO   300.000 efectivo     → 0001: gana 200.000 × 300/1.200                             =  50.000
 *   05-dic  CLIENTE UNO 3.000.000 Bancolombia  → 0001: los 900.000 que faltaban                             = 150.000
 *                                              → 0002: 2.100.000 de 5.800.000 → 800.000 × 2,1/5,8           = 289.655
 *   12-dic  SOCIO UNO     250.000 efectivo     → no debe nada: queda a su favor
 * GASTOS
 *   05-nov  80.000 servicios (efectivo) · 25-nov 1.000.000 nómina (efectivo)
 *   03-dic  500.000 arriendo (Bancolombia, +2.000 de 4x1000) · 04-dic 10.000 comisión (Bancolombia, +40 de 4x1000)
 *   06-dic  100.000 personal · 07-dic 50.000 remodelación (efectivo) · 09-dic 20 USDT de publicidad a 3.700 = 74.000 · 08-dic 999.999 anulado
 * 13-dic  abono a capital de un préstamo por 1.000.000 desde Bancolombia: no es gasto.
 */
function casoCompleto() {
  const env = base([1 * M, 2 * M, 3 * M, 4 * M, '', 5 * M, 6 * M, 7 * M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-11-01');
  cuenta(env, 'Bancolombia', { saldo_inicial: 10 * M, fecha_saldo: '2026-11-01' });
  cuenta(env, 'Efectivo', { saldo_inicial: 2 * M, fecha_saldo: '2026-11-01' });
  cuenta(env, 'Wallet USDT', { saldo_inicial: 1000, fecha_saldo: '2026-11-01', tasa_inicial: 3600 });
  env.sembrar('productos', [
    { id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 16', capacidad: '128GB', color: 'AZUL' }, { id: 'PR-000003', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'AZUL' }
  ]);
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE UNO', tipo: 'consignacion', tercero_id: 'TE-000001', activa: true }]);
  env.lock((c) => {
    const eq = (n) => c.buscar_('equipos', 'id', 'EQ-00000' + n);
    c.actualizar_('equipos', eq(1), { fecha_ingreso: '2026-11-05' });
    c.actualizar_('equipos', eq(3), { producto_id: 'PR-000003' });
    c.actualizar_('equipos', eq(4), { producto_id: 'PR-000002', costo_usdt: 1100.5 });
    c.actualizar_('equipos', eq(7), { estado: 'consignado', bodega_id: 'BO-000003' });
    c.actualizar_('equipos', eq(8), { estado: 'reparacion' });
    c.insertar_('consignaciones', { id: 'CO-000001', fecha_entrega: '2026-12-19', tercero_id: 'TE-000001', equipo_id: 'EQ-000007', precio_pactado: 6500000, estado: 'en_consignacion' });
    c.insertar_('prestamos', { id: 'PS-000001', nombre: 'PRESTAMO UNO', capital: 8 * M, saldo_capital: 8 * M, tasa_mensual: 0, fecha_inicio: '2026-12-20', activo: true });
    c.registrarCaja_({ fecha: '2026-12-13', cuenta_id: env.cuenta('Bancolombia'), tipo: 'prestamo', monto: -1 * M, gmf: false }, ADMIN);
  });
  env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-11-10' });
  abonar(env, 'TE-000001', '2026-11-20', 300000, 'Efectivo');
  env.venta('TE-000001', [['EQ-000002', 2500000], ['EQ-000003', 3300000]], { fecha: '2026-12-02' });
  abonar(env, 'TE-000001', '2026-12-05', 3 * M, 'Bancolombia');
  env.venta('TE-000004', [['EQ-000005', 1500000]], { fecha: '2026-12-10', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1500000 }] });
  abonar(env, 'TE-000003', '2026-12-12', 250000, 'Efectivo');
  env.venta('TE-000004', [['EQ-000004', 4400000]], { fecha: '2026-12-15', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Wallet USDT'), monto: 1000, tasa: 3700 }, { medio_id: env.cuenta('Efectivo'), monto: 700000 }] });
  const mala = env.venta('TE-000004', [['EQ-000006', 6 * M]], { fecha: '2026-12-18' }).venta;
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', mala.id), { motivo: 'prueba' }, ADMIN));
  gasto(env, '2026-11-05', 'Servicios y aseo', 80000, 'Efectivo');
  gasto(env, '2026-11-25', 'Nómina y honorarios', 1 * M, 'Efectivo');
  gasto(env, '2026-12-03', 'Arriendo y administración', 500000, 'Bancolombia');
  gasto(env, '2026-12-04', 'Comisiones bancarias', 10000, 'Bancolombia');
  gasto(env, '2026-12-06', 'Gasto personal o familiar', 100000, 'Efectivo');
  gasto(env, '2026-12-07', 'Remodelación del local', 50000, 'Efectivo');
  gasto(env, '2026-12-09', 'Publicidad y ventas', 20, 'Wallet USDT', { tasa: 3700 });
  const g = gasto(env, '2026-12-08', 'Otros operativos', 999999, 'Efectivo');
  env.lock((c) => c.anularGasto_(c.buscar_('gastos', 'id', g.id)));
  // Pedido de 5 equipos a 100 USDT: llegaron 3. Se han pagado 200 de los 500 USDT a 3.500. El flete (150.000) se debe completo.
  env.sembrar('pedidos', [{ id: 'PE-000001', numero: '1', fecha: '2026-12-01', proveedor_id: 'TE-000002', moneda: 'USDT', estado: 'recibido parcial' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: 'PR-000001', cantidad: 5, valor_unit_usdt: 100, recibidos: 3 }]);
  env.sembrar('cuentas_por_pagar', [
    { id: 'CP-000001', fecha: '2026-12-01', proveedor_id: 'TE-000002', pedido_id: 'PE-000001', concepto: 'mercancia', moneda: 'USDT', valor: 500, estado: 'parcial', vence: '2026-12-19' },
    { id: 'CP-000002', fecha: '2026-12-01', proveedor_id: 'TE-000002', pedido_id: 'PE-000001', concepto: 'flete', moneda: 'COP', valor: 150000, estado: 'pendiente' },
    { id: 'CP-000003', fecha: '2026-12-01', proveedor_id: 'TE-000002', concepto: 'otro', moneda: 'COP', valor: 7777777, estado: 'anulada' }
  ]);
  env.sembrar('pagos_proveedor', [{ id: 'PG-000001', fecha: '2026-12-01', cxp_id: 'CP-000001', moneda: 'USDT', monto: 200, tasa: 3500, monto_cop: 700000 }]);
  return env;
}

test('resumen: caso completo hecho a mano (diciembre, va hasta hoy 20)', () => {
  const env = casoCompleto(), r = mes(env, ...DIC);
  assert.deepEqual(parte(r, ['desde', 'hasta', 'desde_real', 'aviso', 'tipo', 'en_curso']), { desde: DIC[0], hasta: DIC[1], desde_real: DIC[0], aviso: '', tipo: 'mes', en_curso: true });
  // ventas: 5.800.000 + 1.500.000 + 4.400.000 = 11.700.000 en 3 facturas y 4 equipos; contado 5.900.000
  assert.deepEqual(parte(r.ventas, ['facturas', 'equipos', 'total_cop', 'contado_cop', 'credito_cop', 'sin_costo', 'sin_fecha']),
    { facturas: 3, equipos: 4, total_cop: 11700000, contado_cop: 5900000, credito_cop: 5800000, sin_costo: 1, sin_fecha: 0 });
  assert.deepEqual(parte(r.sin_costo, ['facturas', 'vendido_cop', 'pagado_cop']), { facturas: 1, vendido_cop: 1500000, pagado_cop: 1500000 }, 'la 0003 se vendió y se pagó de contado');
  assert.equal(r.utilidad_facturada, 1200000, '800.000 + 400.000; la 0003 no se conoce');
  assert.equal(r.utilidad_realizada, 839655, '150.000 + 289.655 + 400.000');
  // recaudo: Wallet 1.000 USDT = 3.700.000 · Bancolombia 3.000.000 · Efectivo 1.500.000 + 250.000 + 700.000
  assert.equal(r.recaudo.total_cop, 9150000);
  assert.deepEqual(r.recaudo.por_medio.map((m) => [m.medio, m.moneda, m.monto_moneda, m.monto_cop, m.n]),
    [['Wallet USDT', 'USDT', 1000, 3700000, 1], ['Bancolombia', 'COP', 3000000, 3000000, 1], ['Efectivo', 'COP', 2450000, 2450000, 3]]);
  // gastos: operativo 500.000 + 74.000 · financiero 10.000 + 2.000 + 40 · personal 100.000 · inversión 50.000
  assert.deepEqual(parte(r.gastos, ['total_cop', 'operativo', 'financiero', 'personal_socio', 'inversion_local']), { total_cop: 736040, operativo: 574000, financiero: 12040, personal_socio: 100000, inversion_local: 50000 });
  assert.deepEqual(r.gastos.por_categoria.map((c) => [c.clase, c.nombre, c.valor, c.n]), [
    ['operativo', 'Arriendo y administración', 500000, 1], ['operativo', 'Publicidad y ventas', 74000, 1], ['financiero', 'Comisiones bancarias', 10000, 1], ['financiero', '4x1000', 2040, 2],
    ['personal_socio', 'Gasto personal o familiar', 100000, 1], ['inversion_local', 'Remodelación del local', 50000, 1]
  ]);
  assert.equal(r.utilidad_neta, 253615, '839.655 − 574.000 − 12.040');
  assert.equal(r.queda, 103615, '253.615 − 100.000 − 50.000');
  // compras: los 7 que entraron el 1 de diciembre (EQ1 entró en noviembre)
  assert.deepEqual(r.compras, { equipos: 7, usdt: 1100.5, cop: 27 * M, sin_costo: 1 });
});

test('resumen: cómo está el negocio hoy, sin contar dos veces lo consignado', () => {
  const env = casoCompleto(), h = mes(env, ...DIC).hoy;
  // Bancolombia 10.000.000 + 3.000.000 − 502.000 − 10.040 − 1.000.000 = 11.487.960
  // Efectivo 2.000.000 + 300.000 + 1.500.000 + 250.000 + 700.000 − 80.000 − 1.000.000 − 150.000 = 3.520.000 · Wallet 1.000 + 1.000 − 20 = 1.980 × 3.700 = 7.326.000
  assert.deepEqual(h.cuentas.map((c) => [c.nombre, c.saldo, c.saldo_cop]), [['Bancolombia', 11487960, 11487960], ['Efectivo', 3520000, 3520000], ['Wallet USDT', 1980, 7326000]]);
  assert.equal(h.caja_cop, 22333960);
  assert.equal(h.cartera_cop, 3700000, 'la 0002: 5.800.000 − 2.100.000');
  assert.deepEqual([h.consignacion_cop, h.consignacion_unidades], [6 * M, 1], 'al costo del equipo, no a los 6.500.000 pactados');
  assert.deepEqual([h.inventario_cop, h.inventario_unidades], [12 * M, 2], 'el de la factura anulada (5) y el de servicio técnico (7)');
  assert.equal(h.por_pagar_cop, 1260000, '300 USDT × 3.700 + 150.000');
  assert.equal(h.deuda_cop, 8 * M);
  assert.equal(h.a_favor_cop, 250000);
  assert.equal(h.patrimonio_cop, 22333960 + 3700000 + 6 * M + 12 * M - 1260000 - 8 * M - 250000);
  assert.equal(h.patrimonio_cop, 34523960);
  assert.equal(h.tiene_cop - h.debe_cop, h.patrimonio_cop);
  // Lo que falta por llegar: 2 × (100 USDT × 3.620 + 30.000 de flete). La tasa del pedido: (700.000 + 300 × 3.700) / 500 = 3.620
  assert.deepEqual([h.en_camino_unidades, h.en_camino_cop], [2, 784000], 'se informa aparte, no suma en el patrimonio');
});

test('resumen: un gasto que quedó por pagar cuenta en el mes de su fecha, se debe desde ese día y al pagarlo no cuenta otra vez', () => {
  const env = casoCompleto(), arriendo = env.filas('categorias_gasto').find((c) => c.nombre === 'Arriendo y administración').id;
  const ver = () => { const d = mes(env, ...DIC), n = mes(env, ...NOV); return [d.gastos.operativo, d.gastos.financiero, d.utilidad_neta, n.gastos.operativo, n.utilidad_neta, d.hoy.por_pagar_cop, d.hoy.debe_cop, d.hoy.patrimonio_cop].join(' '); };
  // diciembre: 574.000 operativos, 12.040 financieros y 253.615 de neta · noviembre: 1.080.000 operativos y 50.000 de ganancia realizada → −1.030.000
  assert.equal(ver(), '574000 12040 253615 1080000 -1030000 1260000 9510000 34523960');
  // el arriendo de noviembre se queda debiendo: 500.000 menos de ganancia en noviembre y de patrimonio, sin tocar diciembre
  const g = env.ok('guardarGasto', { fecha: '2026-11-28', descripcion: 'Arriendo de noviembre', categoria_id: arriendo, monto: 500000, por_pagar: true, vence: '2026-12-05' });
  assert.equal(ver(), '574000 12040 253615 1580000 -1530000 1760000 10010000 34023960');
  assert.equal(env.ok('getInicio', {}).alertas.find((a) => /por pagar vencida/.test(a.texto)).texto, '2 cuentas por pagar vencidas: $1.610.000', 'el que se pasó de la fecha sale entre las alertas');
  // se paga en diciembre por el banco: solo entra a diciembre el 4x1000 de ese pago (2.000)
  env.ok('pagarProveedor', { cxp_id: g.pago.cxp_id, monto: 500000, cuenta_id: env.cuenta('Bancolombia'), fecha: '2026-12-10' });
  assert.equal(ver(), '574000 14040 251615 1580000 -1530000 1260000 9510000 34021960');
  assert.equal(env.ok('getInicio', {}).alertas.find((a) => /por pagar vencida/.test(a.texto)).texto, '1 cuenta por pagar vencida: $1.110.000');
});

test('resumen: comparación a la misma altura del mes anterior', () => {
  const env = casoCompleto(), a = mes(env, ...DIC).anterior;
  // Del 1 al 20 de noviembre: la nómina del 25 no entra. Neta = 50.000 − 80.000
  assert.deepEqual(a, {
    desde: '2026-11-01', hasta: '2026-11-20', parcial: true, comparable: true, facturas: 1, equipos: 1, ventas_cop: 1200000,
    utilidad_facturada: 200000, utilidad_realizada: 50000, utilidad_neta: -30000, queda: -30000, recaudo_cop: 300000, gastos_cop: 80000, pagadas_sin_costo: 0
  });
  const nov = mes(env, ...NOV);
  assert.deepEqual([nov.en_curso, nov.gastos.total_cop, nov.utilidad_neta], [false, 1080000, -1030000], 'noviembre completo sí la cuenta');
  assert.deepEqual([nov.anterior.desde, nov.anterior.hasta, nov.anterior.parcial, nov.anterior.comparable], ['2026-10-01', '2026-10-31', false, false], 'octubre es de antes de los saldos iniciales');
});

test('resumen: la gráfica del mes va por semanas de lunes a domingo y suma lo mismo', () => {
  const env = casoCompleto(), r = mes(env, ...DIC);
  assert.deepEqual(r.serie.map((s) => [s.texto, s.ventas_cop, s.utilidad_realizada, s.recaudo_cop, s.gastos_cop, s.futuro]), [
    ['1–6', 5800000, 439655, 3000000, 612040, false],
    ['7–13', 1500000, 0, 1750000, 124000, false],
    ['14–20', 4400000, 400000, 4400000, 0, false],
    ['21–27', 0, 0, 0, 0, true],
    ['28–31', 0, 0, 0, 0, true]
  ]);
});

test('resumen: mejores clientes y productos (por modelo y capacidad, sin separar colores)', () => {
  const env = casoCompleto(), r = mes(env, ...DIC);
  assert.deepEqual(r.mejores_clientes, [
    { cliente_id: 'TE-000004', cliente: 'CLIENTE DOS', facturas: 2, equipos: 2, total_cop: 5900000, utilidad: 400000, sin_costo: 1 },
    { cliente_id: 'TE-000001', cliente: 'CLIENTE UNO', facturas: 1, equipos: 2, total_cop: 5800000, utilidad: 800000, sin_costo: 0 }
  ]);
  assert.deepEqual(r.mejores_productos, [
    { producto: 'IPHONE 17 256GB', unidades: 3, total_cop: 7300000, utilidad: 800000, sin_costo: 1 },
    { producto: 'IPHONE 16 128GB', unidades: 1, total_cop: 4400000, utilidad: 400000, sin_costo: 0 }
  ]);
});

test('resumen: la factura sin costo se puede ver, con el equipo al que le falta', () => {
  const env = casoCompleto();
  assert.deepEqual(mes(env, ...DIC).sin_costo.lista.map((f) => [f.numero, f.fecha, f.cliente, f.total_cop, f.equipos.map((e) => [e.id, e.producto])]),
    [['0003', '2026-12-10', 'CLIENTE DOS', 1500000, [['EQ-000005', 'IPHONE 17 256GB NEGRO']]]]);
  // en lo de la carga inicial el color está en el equipo y no en el producto: también se dice, para saber cuál es entre varios iguales
  env.lock((c) => { c.actualizar_('productos', c.buscar_('productos', 'id', 'PR-000001'), { color: '' }); c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000005'), { color: 'negra' }); });
  assert.equal(mes(env, ...DIC).sin_costo.lista[0].equipos[0].producto, 'IPHONE 17 256GB NEGRO');
  // al cargarle el costo, su ganancia entra completa: ya estaba pagada
  env.lock((c) => { const e = c.buscar_('equipos', 'id', 'EQ-000005'); c.actualizar_('equipos', e, { costo_cop: 1300000, costo_total: 1300000 }); c.propagarCosto_([e]); });
  const r = mes(env, ...DIC);
  assert.deepEqual([r.ventas.sin_costo, r.sin_costo.facturas, r.utilidad_facturada, r.utilidad_realizada], [0, 0, 1400000, 1039655]);
});

test('resumen: semana de lunes a domingo', () => {
  const env = base([M, M, M, M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-01-01');
  [['EQ-000001', '2026-12-13'], ['EQ-000002', '2026-12-14'], ['EQ-000003', '2026-12-20']].forEach(([eq, fecha], i) => env.venta('TE-000001', [[eq, 1100000 + i * 100000]], { fecha }));
  const r = env.ok('getResumen', { tipo: 'semana' });
  assert.deepEqual([r.desde, r.hasta, r.tipo], ['2026-12-14', '2026-12-20', 'semana'], 'sin fechas: la semana en que estamos, aunque hoy sea domingo');
  assert.equal(r.ventas.total_cop, 2500000, 'lunes 14 (1.200.000) y domingo 20 (1.300.000); el domingo 13 es de la anterior');
  assert.deepEqual(r.serie.map((s) => s.texto), ['lun 14', 'mar 15', 'mié 16', 'jue 17', 'vie 18', 'sáb 19', 'dom 20']);
  assert.deepEqual([r.anterior.desde, r.anterior.hasta, r.anterior.ventas_cop], ['2026-12-07', '2026-12-13', 1100000]);
});

test('resumen: cambio de mes y de año', () => {
  const env = base([M, M, M, M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-01-01');
  env.reloj('2027-01-03T10:00:00-05:00');
  [['EQ-000001', '2026-11-30', 1100000], ['EQ-000002', '2026-12-01', 1200000], ['EQ-000003', '2026-12-31', 1300000], ['EQ-000004', '2027-01-01', 1400000]].forEach(([eq, fecha, precio]) => env.venta('TE-000001', [[eq, precio]], { fecha }));
  assert.equal(mes(env, ...NOV).ventas.total_cop, 1100000);
  assert.equal(mes(env, ...DIC).ventas.total_cop, 2500000);
  const ene = env.ok('getResumen', { tipo: 'mes' });
  assert.deepEqual([ene.desde, ene.hasta, ene.ventas.total_cop], ['2027-01-01', '2027-01-31', 1400000]);
  assert.deepEqual([ene.anterior.desde, ene.anterior.hasta, ene.anterior.ventas_cop], ['2026-12-01', '2026-12-03', 1200000], 'del 1 al 3 de diciembre: la del 31 no entra en la comparación');
  const sem = env.ok('getResumen', { tipo: 'semana' });
  assert.deepEqual([sem.desde, sem.hasta, sem.ventas.total_cop], ['2026-12-28', '2027-01-03', 2700000], 'la semana cruza el año');
  const y26 = env.ok('getResumen', { tipo: 'anio', desde: '2026-01-01', hasta: '2026-12-31' }), y27 = env.ok('getResumen', { tipo: 'anio' });
  assert.deepEqual([y26.ventas.total_cop, y26.serie.length, y26.serie[10].ventas_cop, y26.serie[11].texto, y26.serie[11].ventas_cop], [3600000, 12, 1100000, 'dic', 2500000]);
  assert.deepEqual([y27.desde, y27.ventas.total_cop, y27.anterior.desde, y27.anterior.hasta], ['2027-01-01', 1400000, '2026-01-01', '2026-01-03']);
});

test('resumen: periodo anterior y tramos en los casos difíciles', () => {
  const { ctx } = base(), ant = (...a) => { const r = ctx.resumenAnterior_(...a); return [r.desde, r.hasta, r.parcial]; };
  assert.deepEqual(ant('mes', '2026-03-01', '2026-03-31', '2026-03-30'), ['2026-02-01', '2026-02-28', true], '30 de marzo contra un febrero de 28');
  assert.deepEqual(ant('mes', '2027-01-01', '2027-01-31', '2027-02-10'), ['2026-12-01', '2026-12-31', false]);
  assert.deepEqual(ant('anio', '2028-01-01', '2028-12-31', '2028-02-29'), ['2027-01-01', '2027-02-28', true], 'año bisiesto');
  assert.deepEqual(ant('semana', '2026-12-28', '2027-01-03', '2026-12-30'), ['2026-12-21', '2026-12-23', true]);
  assert.deepEqual(ant('periodo', '2026-12-05', '2026-12-14', '2026-12-20'), ['2026-11-25', '2026-12-04', false], 'los mismos 10 días de antes');
  assert.deepEqual(['2026-12-01|2026-12-31', '2026-12-01|2026-12-30', '2028-02-01|2028-02-29', '2026-01-01|2026-12-31', '2026-12-14|2026-12-20', '2026-12-15|2026-12-21'].map((x) => ctx.resumenTipo_(...x.split('|'))), ['mes', 'periodo', 'mes', 'anio', 'semana', 'periodo']);
  const cortes = (...a) => plano(ctx.resumenCortes_(...a));
  assert.deepEqual(cortes('periodo', '2026-12-30', '2027-01-02').map((c) => c.texto), ['30 dic', '31 dic', '1 ene', '2 ene']);
  assert.deepEqual(cortes('periodo', '2026-12-10', '2027-01-05').map((c) => [c.desde, c.hasta, c.texto]), [['2026-12-10', '2026-12-13', '10 dic'], ['2026-12-14', '2026-12-20', '14 dic'], ['2026-12-21', '2026-12-27', '21 dic'], ['2026-12-28', '2027-01-03', '28 dic'], ['2027-01-04', '2027-01-05', '4 ene']]);
  assert.deepEqual(cortes('periodo', '2026-10-15', '2027-02-10').map((c) => c.texto), ['oct 26', 'nov 26', 'dic 26', 'ene 27', 'feb 27']);
  assert.deepEqual(cortes('periodo', '2024-05-01', '2026-12-31').map((c) => c.texto), ['2024', '2025', '2026']);
});

test('resumen: no cuenta nada antes de los saldos iniciales y lo dice', () => {
  const env = base([M, M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-12-10');
  env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-12-05' });
  env.venta('TE-000004', [['EQ-000002', 1500000]], { fecha: '2026-12-12' });
  gasto(env, '2026-12-05', 'Otros operativos', 70000, null);
  gasto(env, '2026-12-10', 'Otros operativos', 30000, null);
  abonar(env, 'TE-000001', '2026-12-06', 300000, 'Efectivo');
  abonar(env, 'TE-000001', '2026-12-11', 600000, 'Efectivo'); // paga la mitad de la factura vieja: esa ganancia sí entró en el periodo
  const r = mes(env, ...DIC);
  assert.deepEqual([r.desde, r.desde_real, r.aviso], ['2026-12-01', '2026-12-10', 'Cuenta desde el 10 de diciembre de 2026, la fecha de los saldos iniciales. Lo anterior no entra.']);
  assert.deepEqual([r.ventas.total_cop, r.gastos.total_cop, r.recaudo.total_cop, r.utilidad_facturada, r.utilidad_realizada], [1500000, 30000, 600000, 500000, 100000]);
  assert.deepEqual(r.serie.map((s) => [s.texto, s.antes, s.ventas_cop, s.gastos_cop]).slice(0, 2), [['1–6', true, 0, 0], ['7–13', false, 1500000, 30000]]);
  assert.equal(r.anterior.comparable, false, 'noviembre no se registró: no hay con qué comparar');
  assert.equal(r.compras.equipos, 0, 'los equipos entraron el 1 de diciembre');

  const nov = mes(env, ...NOV);
  assert.match(nov.aviso, /es anterior a los saldos iniciales \(10 de diciembre de 2026\): no hay nada que contar/);
  assert.deepEqual([nov.ventas.facturas, nov.recaudo.total_cop, nov.utilidad_neta, nov.mejores_clientes.length], [0, 0, 0, 0]);
  assert.ok(nov.hoy.cartera_cop > 0, 'cómo está el negocio hoy no depende del periodo');

  env.fijarParametro('fecha_saldos_iniciales', '');
  const sin = mes(env, ...DIC);
  assert.match(sin.aviso, /Todavía no ha puesto los saldos iniciales/);
  assert.deepEqual([sin.fecha_saldos_iniciales, sin.desde_real, sin.ventas.total_cop], ['', '2026-12-01', 2700000], 'cuenta todo lo registrado');
});

test('resumen: pago adelantado, pago de antes de la app y equipo devuelto', () => {
  const env = base([M, M, M, M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-11-01');
  // Paga 1.200.000 en noviembre sin deber nada y compra en diciembre: la plata entró en noviembre y la ganancia (200.000) nace con la venta, en diciembre
  abonar(env, 'TE-000001', '2026-11-28', 1200000, 'Efectivo');
  env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-12-03' });
  // Lo que ya había pagado antes de usar la app no entró a ninguna cuenta, pero la ganancia es real
  env.venta('TE-000004', [['EQ-000002', 1400000]], { fecha: '2026-12-04', abonado_previo: 700000 });
  let nov = mes(env, ...NOV), dic = mes(env, ...DIC);
  assert.deepEqual([nov.recaudo.total_cop, nov.utilidad_realizada, dic.recaudo.total_cop, dic.utilidad_realizada], [1200000, 0, 0, 400000], 'en diciembre, los 200.000 de esa venta y la mitad de los 400.000 de la otra');
  assert.deepEqual([nov.recaudo.previo_cop, dic.recaudo.previo_cop], [0, 1900000], 'se dice aparte, porque hay ganancia sin recaudo: 1.200.000 de noviembre + 700.000 de antes de la app');
  assert.deepEqual([nov.ventas.total_cop, nov.utilidad_facturada, dic.utilidad_facturada], [0, 0, 600000], 'lo facturado sí va en la fecha de la factura');
  // Un anticipo de antes de los saldos iniciales no es recaudo de ningún periodo, pero la ganancia de lo que paga en diciembre sí cuenta
  abonar(env, 'TE-000003', '2026-10-15', 500000, 'Efectivo');
  // Vende dos y le devuelven uno: ese ya no es venta ni ganancia
  const v = env.venta('TE-000003', [['EQ-000003', 1100000], ['EQ-000004', 1150000]], { fecha: '2026-12-08' });
  assert.deepEqual([mes(env, ...DIC).ventas.equipos, mes(env, ...DIC).ventas.total_cop], [4, 4850000]);
  env.lock((c) => { const l = c.buscar_('venta_lineas', 'id', v.lineas[1].id); c.reingresarEquipo_(l, '', 'devuelto', ADMIN); c.actualizar_('venta_lineas', l, { devuelta: true }); c.recalcularVenta_(c.buscar_('ventas', 'id', v.venta.id)); });
  dic = mes(env, ...DIC);
  assert.deepEqual([dic.ventas.facturas, dic.ventas.equipos, dic.ventas.total_cop, dic.utilidad_facturada], [3, 3, 3700000, 200000 + 400000 + 100000]);
  // 400.000 de antes + lo que cubre el anticipo: 100.000 × 500.000 / 1.100.000 = 45.455
  const anio = env.ok('getResumen', { tipo: 'anio', desde: '2026-01-01', hasta: '2026-12-31' });
  assert.deepEqual([dic.utilidad_realizada, anio.utilidad_realizada], [445455, 445455]);
  assert.deepEqual([dic.recaudo.total_cop, anio.recaudo.total_cop], [0, 1200000], 'la plata de octubre no se cuenta: ya está en los saldos iniciales');
  assert.deepEqual([dic.recaudo.previo_cop, anio.recaudo.previo_cop], [2400000, 1200000], 'con el año entero, lo de noviembre sí está en el recaudo; quedan los 700.000 de antes de la app y los 500.000 de octubre');
  assert.equal(dic.mejores_productos[0].unidades, 3);
});

test('resumen: lo que pagaron de una factura vieja sin fecha no se pierde si se anula y esa plata queda en otra', () => {
  const env = base([M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-12-01');
  // De antes de la app: valía 900.000 y debe 300.000. Los otros 600.000 los pagó quién sabe cuándo
  env.sembrar('ventas', [{ id: 'VE-000001', numero: '77', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 900000, saldo: 300000, estado: 'abierta', usuario: 'migracion' }]);
  const nueva = env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-12-10' }).venta.id;
  env.ok('anularVenta', { id: 'VE-000001', motivo: 'estaba repetida', anular_pagos: false });
  assert.equal(env.filas('ventas').find((x) => x.id === nueva).saldo, 600000, 'esos 600.000 pagaron la mitad de la factura nueva');
  // La mitad de los 200.000 que gana con ella, el día de la venta. A las cuentas no entró nada, y se dice
  const dic = mes(env, ...DIC);
  assert.deepEqual([dic.recaudo.total_cop, dic.recaudo.previo_cop, dic.utilidad_realizada], [0, 600000, 100000]);
});

test('resumen: lo que se le pagó de más a un proveedor sigue siendo del negocio', () => {
  const env = base([]), wallet = env.cuenta('Wallet USDT'), PROV = 'TE-000002';
  env.fijarParametro('fecha_saldos_iniciales', '2026-10-01');
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'id', wallet), { saldo_inicial: 5000, tasa_inicial: 3500 }));
  const pedir = (cantidad, valor) => env.ok('guardarPedido', { proveedor_id: PROV, moneda: 'USDT', fecha: '2026-10-01', tasa: 3500, lineas: [{ producto_id: 'PR-000001', cantidad, valor_unit: valor }] });
  const llegan = (p, imeis) => env.ok('recibirLote', { pedido_linea_id: p.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: imeis.map((imei) => ({ imei })) });
  const hoy = () => { const h = env.ok('getResumen', { tipo: 'mes' }).hoy; assert.equal(h.tiene_cop - h.debe_cop, h.patrimonio_cop); return parte(h, ['caja_cop', 'inventario_cop', 'pagado_de_mas_cop', 'por_pagar_cop', 'patrimonio_cop']); };
  // Pide 3 a 500 USDT y paga 900 a 3.500 y 600 a 3.800: 1.500 USDT = 5.430.000, a 3.620 en promedio. Llega uno y el pedido se cierra:
  // el equipo costó 1.810.000 y el proveedor le debe 1.000 USDT = 3.620.000. En la wallet quedan 3.500 USDT a la tasa de hoy (3.700).
  const a = pedir(3, 500), deA = a.cuentas[0].id;
  env.ok('pagarProveedor', { cxp_id: deA, monto: 900, tasa: 3500, cuenta_id: wallet, fecha: '2026-10-01' });
  env.ok('pagarProveedor', { cxp_id: deA, monto: 600, tasa: 3800, cuenta_id: wallet, fecha: '2026-11-01' });
  llegan(a, ['351100000000001']);
  env.ok('cerrarPedido', { id: a.id, confirmar_cierre: true });
  assert.deepEqual(hoy(), { caja_cop: 12950000, inventario_cop: 1810000, pagado_de_mas_cop: 3620000, por_pagar_cop: 0, patrimonio_cop: 18380000 }, 'esa plata no se pierde por cerrar el pedido');
  // Otros 2 de 400 USDT, sin pagar. Los paga con 800 de lo que le deben: le salen a 3.620 y no a 3.700. El patrimonio no cambia
  const b = pedir(2, 400);
  llegan(b, ['351100000000002', '351100000000003']);
  assert.deepEqual(hoy(), { caja_cop: 12950000, inventario_cop: 1810000 + 2960000, pagado_de_mas_cop: 3620000, por_pagar_cop: 2960000, patrimonio_cop: 18380000 });
  env.ok('usarSobrante', { cxp_id: deA, a_cxp_id: b.cuentas[0].id });
  assert.deepEqual(hoy(), { caja_cop: 12950000, inventario_cop: 1810000 + 2896000, pagado_de_mas_cop: 724000, por_pagar_cop: 0, patrimonio_cop: 18380000 });
  // Los 200 que quedan se los devuelven en pesos, a 3.700: entran 740.000 y el primer equipo termina costando 16.000 menos
  env.ok('usarSobrante', { cxp_id: deA, cuenta_id: env.cuenta('Bancolombia'), tasa: 3700 });
  assert.deepEqual(hoy(), { caja_cop: 12950000 + 740000, inventario_cop: 1794000 + 2896000, pagado_de_mas_cop: 0, por_pagar_cop: 0, patrimonio_cop: 18380000 });
});

test('resumen: facturas de la carga inicial (sin equipos, sin fecha o de consignación)', () => {
  const env = base([M]);
  env.sembrar('ventas', [
    { id: 'VE-000901', fecha: '2026-12-02', cliente_id: 'TE-000001', tipo: 'crédito', total_cop: 3000000, saldo: 3000000, estado: 'abierta', numero: '901', origen_migracion: 'x' },
    { id: 'VE-000902', fecha: '', cliente_id: 'TE-000001', tipo: 'crédito', total_cop: 500000, saldo: 500000, estado: 'abierta', numero: '902', origen_migracion: 'x' },
    { id: 'VE-000903', fecha: '2026-12-03', cliente_id: 'TE-000001', tipo: 'consignación', total_cop: 9000000, saldo: 9000000, estado: 'abierta', numero: '903', origen_migracion: 'x' }
  ]);
  const r = mes(env, ...DIC);
  assert.deepEqual([r.ventas.facturas, r.ventas.total_cop, r.ventas.credito_cop, r.ventas.sin_costo, r.sin_costo.lista[0].equipos.length], [1, 3000000, 3000000, 1, 0]);
  assert.deepEqual([r.ventas.sin_fecha, r.ventas.facturas_sin_fecha[0].numero], [1, '902']);
  assert.equal(r.hoy.cartera_cop, 3500000, 'la de consignación tampoco va a cartera');
  assert.deepEqual(r.mejores_clientes[0], { cliente_id: 'TE-000001', cliente: 'CLIENTE UNO', facturas: 1, equipos: 0, total_cop: 3000000, utilidad: null, sin_costo: 1 }, 'ganancia desconocida = null, no cero');
});

test('resumen: con más de 100 no se pierde nada: van todos los clientes, y de lo que falta arreglar va la cuenta completa', () => {
  const env = base([M]), n = [];
  for (let i = 1; i <= 130; i++) n.push(i);
  env.sembrar('terceros', n.map((i) => ({ id: 'TE-0009' + (100 + i), nombre: 'CLIENTE ' + i, tipo: 'cliente', activo: true })));
  env.sembrar('ventas', n.map((i) => ({ id: 'VE-0009' + (100 + i), fecha: '2026-12-02', cliente_id: 'TE-0009' + (100 + i), tipo: 'crédito', total_cop: 1000 * i, saldo: 1000 * i, estado: 'abierta', numero: String(9000 + i), origen_migracion: 'x' })));
  env.sembrar('equipos', n.map((i) => ({ id: 'EQ-0009' + (100 + i), imei: '360000000000' + (100 + i), producto_id: 'PR-000001', fecha_ingreso: '2026-12-01', bodega_id: 'BO-000001', estado: 'disponible' })));
  const r = mes(env, ...DIC);
  assert.deepEqual([r.ventas.sin_costo, r.sin_costo.facturas, r.sin_costo.lista.length, r.mejores_clientes.length], [130, 130, 100, 130]);
  assert.equal(r.mejores_clientes.reduce((s, c) => s + c.total_cop, 0), r.ventas.total_cop, '1.000 × (1 + … + 130) = 8.515.000');
  assert.equal(r.ventas.total_cop, 8515000);
  const a = env.ok('getInicio', {}).alertas.find((x) => x.equipos);
  assert.deepEqual([a.total, a.equipos.length], [130, 100]);
});

test('resumen: lo que pagan de facturas sin costo se dice aparte: no baja la ganancia sin avisar', () => {
  const env = base(['', 1 * M, '']);
  env.fijarParametro('fecha_saldos_iniciales', '2026-11-01');
  // La 0001 se vendió en noviembre sin saber cuánto costó. En diciembre pagan 600.000 de ella; la 0002 (gana 300.000) la pagan completa.
  env.venta('TE-000001', [['EQ-000001', 2 * M]], { fecha: '2026-11-15' });
  env.venta('TE-000004', [['EQ-000002', 1300000]], { fecha: '2026-12-02' });
  abonar(env, 'TE-000001', '2026-12-05', 400000, 'Efectivo');
  abonar(env, 'TE-000001', '2026-12-06', 200000, 'Bancolombia');
  abonar(env, 'TE-000004', '2026-12-07', 1300000, 'Efectivo');
  // Una de la carga inicial, sin equipos: nunca se sabrá. Pagan 50.000
  env.sembrar('ventas', [{ id: 'VE-000901', fecha: '2026-11-02', cliente_id: 'TE-000005', tipo: 'crédito', total_cop: 500000, saldo: 500000, estado: 'abierta', numero: '901', origen_migracion: 'x' }]);
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'CLIENTE TRES', tipo: 'cliente', activo: true }]);
  abonar(env, 'TE-000005', '2026-12-08', 50000, 'Efectivo');
  let r = mes(env, ...DIC);
  assert.deepEqual([r.utilidad_realizada, r.recaudo.total_cop, r.ventas.sin_costo], [300000, 1950000, 0], 'ninguna de las de diciembre está sin costo');
  assert.deepEqual(parte(r.sin_costo, ['facturas', 'vendido_cop', 'pagadas', 'pagado_cop']), { facturas: 2, vendido_cop: 0, pagadas: 2, pagado_cop: 650000 }, '400.000 + 200.000 + 50.000');
  assert.deepEqual(plano(r.sin_costo.lista.map((f) => [f.numero, f.equipos.length])), [['0001', 1], ['901', 0]], 'primero la que se puede arreglar');
  const nov = mes(env, ...NOV);
  assert.deepEqual(parte(nov.sin_costo, ['facturas', 'vendido_cop', 'pagadas', 'pagado_cop']), { facturas: 2, vendido_cop: 2500000, pagadas: 0, pagado_cop: 0 });
  assert.equal(mes(env, '2027-01-01', '2027-01-31').anterior.pagadas_sin_costo, 2, 'al comparar contra diciembre también se dice');
  const n = env.ok('getInicio', {}).negocio;
  assert.deepEqual([n.mes.sin_costo, n.mes.pagadas_sin_costo, n.hoy.pagadas_sin_costo], [0, 2, 0]);
  // Costó 1.500.000: gana 500.000 y ya pagaron 600.000 de 2.000.000 → 150.000
  env.lock((c) => { const e = c.buscar_('equipos', 'id', 'EQ-000001'); c.actualizar_('equipos', e, { costo_cop: 1500000, costo_total: 1500000 }); c.propagarCosto_([e]); });
  r = mes(env, ...DIC);
  assert.deepEqual([r.utilidad_realizada, r.sin_costo.facturas, r.sin_costo.pagado_cop], [450000, 1, 50000]);
  // Pagó 500.000 por adelantado en noviembre y en diciembre se lleva un equipo sin costo: esa plata no suma ganancia hasta que se sepa cuánto costó
  abonar(env, 'TE-000004', '2026-11-20', 500000, 'Efectivo');
  env.venta('TE-000004', [['EQ-000003', 500000]], { fecha: '2026-12-09' });
  r = mes(env, ...DIC);
  assert.deepEqual([r.utilidad_realizada, r.recaudo.previo_cop, r.sin_costo.pagado_cop], [450000, 0, 550000], 'no se dice que lo pagado antes cuenta en la ganancia');
  env.lock((c) => { const e = c.buscar_('equipos', 'id', 'EQ-000003'); c.actualizar_('equipos', e, { costo_cop: 400000, costo_total: 400000 }); c.propagarCosto_([e]); });
  r = mes(env, ...DIC);
  assert.deepEqual([r.utilidad_realizada, r.recaudo.previo_cop, r.sin_costo.pagado_cop], [550000, 500000, 50000], 'con el costo puesto, sí cuenta');
});

test('resumen: lo abonado de un equipo en consignación se le debe al cliente hasta que se venda o se devuelva', () => {
  const env = base([1 * M, 2 * M]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-11-01');
  cuenta(env, 'Efectivo', { saldo_inicial: 500000, fecha_saldo: '2026-11-01' });
  const hoy = () => mes(env, ...DIC).hoy;
  assert.equal(hoy().patrimonio_cop, 3500000, '500.000 en efectivo y dos equipos');
  // Se entrega el primero en 1.300.000 con 500.000 ya abonados (esa plata es la que está en efectivo)
  env.lock((c) => {
    c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { estado: 'consignado' });
    c.insertar_('consignaciones', { id: 'CO-000001', fecha_entrega: '2026-12-19', tercero_id: 'TE-000001', equipo_id: 'EQ-000001', precio_pactado: 1300000, abonado_migrado: 500000, estado: 'en_consignacion' });
  });
  let h = hoy();
  assert.deepEqual([h.consignacion_cop, h.a_favor_cop, h.anticipos_consignacion_cop, h.patrimonio_cop], [1 * M, 0, 500000, 3 * M], 'el equipo sigue siendo del negocio y esos 500.000 se le deben al cliente');
  // Lo compra: debe 800.000 y la ganancia es de 300.000. El patrimonio sube justo eso
  env.lock((c) => {
    const v = c.registrarVenta_({ cliente: c.buscar_('terceros', 'id', 'TE-000001'), tipo: 'credito', lineas: [{ equipo: c.buscar_('equipos', 'id', 'EQ-000001'), precio_cop: 1300000 }], abonado_previo: 500000 }, ADMIN).venta;
    c.actualizar_('consignaciones', c.buscar_('consignaciones', 'id', 'CO-000001'), { estado: 'facturado', venta_id: v.id });
  });
  h = hoy();
  assert.deepEqual([h.cartera_cop, h.a_favor_cop, h.anticipos_consignacion_cop, h.patrimonio_cop], [800000, 0, 0, 3300000]);
});

test('resumen: los gastos sin fecha no entran en ningún periodo, y se dice cuántos son', () => {
  const env = base([M]);
  gasto(env, '2026-12-05', 'Otros operativos', 70000, null);
  const id = env.filas('gastos')[0].categoria_id;
  env.sembrar('gastos', [{ id: 'GA-000901', fecha: '', categoria_id: id, descripcion: 'de la hoja', valor: 45000 }, { id: 'GA-000902', fecha: '', categoria_id: id, descripcion: 'anulado', valor: 99, anulado: true }]);
  const g = mes(env, ...DIC).gastos;
  assert.deepEqual([g.total_cop, g.sin_fecha, g.sin_fecha_cop], [70000, 1, 45000]);
});

test('resumen: los intereses por pagar de un préstamo se informan; no son capital', () => {
  const env = base([M]);
  env.lock((c) => c.insertar_('prestamos', { id: 'PS-000001', nombre: 'PRESTAMO UNO', capital: 8 * M, saldo_capital: 8 * M, tasa_mensual: 0, fecha_inicio: '2026-12-20', activo: true }));
  env.ctx.accionGetPrestamos_ = () => ({ deuda_total: 7 * M, interes_pendiente_total: 140000 }); // el módulo de préstamos es el que sabe cuánto se ha abonado
  const h = mes(env, ...DIC).hoy;
  assert.deepEqual([h.deuda_cop, h.deuda_interes_cop, h.debe_cop, h.patrimonio_cop], [7 * M, 140000, 7 * M, -6 * M]);
});

test('resumen: ganancia que todavía puede moverse y cuenta quitada con plata', () => {
  const env = base([M, M]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { costo_estimado: true }));
  env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-12-05' });
  env.venta('TE-000001', [['EQ-000002', 1200000]], { fecha: '2026-12-06' });
  assert.equal(mes(env, ...DIC).ventas.costo_estimado, 1, 'falta pagar en USDT parte de ese pedido');
  cuenta(env, 'Efectivo', { saldo_inicial: 400000, activa: false });
  cuenta(env, 'Bancolombia', { activa: false });
  assert.deepEqual(mes(env, ...DIC).hoy.cuentas.map((c) => [c.nombre, c.saldo_cop, c.activa]), [['Efectivo', 400000, false], ['Wallet USDT', 0, true]], 'la que quedó en cero no aparece');
});

test('resumen: todo suma exacto con valores que no dan redondo', () => {
  const env = base([1000001, 1999999, 2333333, 777777, 1234567, 3141592, 2718281, '', 999983]);
  env.fijarParametro('fecha_saldos_iniciales', '2026-01-01');
  const medios = ['Bancolombia', 'Efectivo', 'Wallet USDT'], cats = ['Transporte y domicilios', 'Comisiones bancarias', 'Retiro del socio', 'Equipos y mobiliario'];
  let s = 7;
  const azar = (n) => { s = (s * 16807) % 2147483647; return s % n; };
  const fecha = () => new Date(Date.UTC(2026, 8, 20) + azar(92) * 864e5).toISOString().slice(0, 10); // del 20-sep al 20-dic
  for (let i = 1; i <= 9; i++) env.venta(i % 2 ? 'TE-000001' : 'TE-000004', [['EQ-00000' + i, 1000000 + azar(3000000)]], { fecha: fecha() });
  for (let i = 0; i < 25; i++) { const m = medios[azar(3)]; abonar(env, i % 2 ? 'TE-000001' : 'TE-000004', fecha(), m === 'Wallet USDT' ? 1 + azar(20000) / 100 : 1 + azar(400000), m, { tasa: 3333.33 }); }
  for (let i = 0; i < 15; i++) gasto(env, fecha(), cats[azar(4)], 1 + azar(90000), medios[azar(2)]);
  const cuadra = (r, que) => {
    const suma = (l, k) => l.reduce((a, x) => a + x[k], 0), g = r.gastos;
    assert.equal(r.ventas.contado_cop + r.ventas.credito_cop, r.ventas.total_cop, que);
    assert.equal(suma(r.recaudo.por_medio, 'monto_cop'), r.recaudo.total_cop, que);
    assert.equal(suma(g.por_categoria, 'valor'), g.total_cop, que);
    assert.equal(g.operativo + g.financiero + g.personal_socio + g.inversion_local, g.total_cop, que);
    assert.equal(r.utilidad_realizada - g.operativo - g.financiero - g.personal_socio - g.inversion_local, r.queda, que);
    [['ventas_cop', r.ventas.total_cop], ['utilidad_realizada', r.utilidad_realizada], ['recaudo_cop', r.recaudo.total_cop], ['gastos_cop', g.total_cop]].forEach(([k, total]) => assert.equal(suma(r.serie, k), total, que + ' ' + k));
    assert.equal(suma(r.mejores_clientes, 'total_cop'), r.ventas.total_cop, que);
    assert.equal(suma(r.mejores_clientes, 'utilidad'), r.utilidad_facturada, que);
    assert.equal(suma(r.mejores_productos, 'total_cop'), r.ventas.total_cop, que);
    [r.queda, r.utilidad_realizada, r.recaudo.total_cop, r.hoy.patrimonio_cop].forEach((n) => assert.ok(Number.isInteger(n), que + ': pesos enteros'));
  };
  const anio = env.ok('getResumen', { tipo: 'anio' });
  cuadra(anio, 'año');
  let ventas = 0, queda = 0, recaudo = 0;
  for (let m = 1; m <= 12; m++) {
    const r = mes(env, ...env.ctx.resumenRango_('mes', '2026-' + String(m).padStart(2, '0') + '-15'));
    cuadra(r, 'mes ' + m); ventas += r.ventas.total_cop; queda += r.queda; recaudo += r.recaudo.total_cop;
  }
  assert.deepEqual([ventas, queda, recaudo], [anio.ventas.total_cop, anio.queda, anio.recaudo.total_cop], 'los 12 meses dan el año');
  cuadra(env.ok('getResumen', { tipo: 'periodo', desde: '2026-10-05', hasta: '2026-12-17' }), 'fechas');
  // lo recaudado menos lo gastado es lo que se movió la caja
  const h = anio.hoy.cuentas.reduce((a, c) => a + (c.moneda === 'COP' ? c.saldo_cop : 0), 0), usdt = anio.recaudo.por_medio.find((x) => x.moneda === 'USDT');
  assert.equal(h, anio.recaudo.total_cop - usdt.monto_cop - anio.gastos.total_cop);
});

test('resumen: valida lo que llega y es solo del administrador', () => {
  const env = casoCompleto();
  const r = env.api('getResumen', { tipo: 'mes' }, env.asis);
  assert.deepEqual([r.ok, r.code, /\d{4}/.test(r.error)], [false, 'FORBIDDEN', false], 'sin cifras en el mensaje');
  assert.match(env.api('getResumen', { desde: '2026-12-31', hasta: '2026-12-01' }, env.admin).error, /no puede ser posterior/);
  assert.match(env.api('getResumen', { tipo: 'trimestre' }, env.admin).error, /Elija semana, mes, año o fechas/);
  assert.match(env.api('getResumen', { tipo: 'periodo', desde: '2026-12-01' }, env.admin).error, /desde qué fecha y hasta qué fecha/);
  assert.equal(env.falla('getResumen', { desde: 'ayer', hasta: '2026-12-01' }), 'VALIDATION');
  const antes = JSON.stringify(env.libro.getSheets().map((h) => h.datos.length));
  env.ok('getResumen', {}); env.ok('getInicio', {});
  assert.equal(JSON.stringify(env.libro.getSheets().map((h) => h.datos.length)), antes, 'consultar no escribe nada');
  const futuro = env.ok('getResumen', { tipo: 'mes', desde: '2027-02-01', hasta: '2027-02-28' });
  assert.deepEqual([futuro.futuro, futuro.en_curso, futuro.ventas.total_cop], [true, false, 0]);
});

// ---------- Inicio ----------

test('inicio: ventas y ganancia de hoy y del mes, iguales a las del resumen', () => {
  const env = casoCompleto();
  gasto(env, '2026-12-20', 'Otros operativos', 1000, 'Efectivo');
  abonar(env, 'TE-000001', '2026-12-20', 580000, 'Efectivo'); // el 10 % de la 0002 → 80.000 de ganancia
  const n = env.ok('getInicio', {}).negocio, r = mes(env, ...DIC);
  assert.deepEqual(n.hoy, { desde: '2026-12-20', facturas: 0, ventas_cop: 0, utilidad_facturada: 0, utilidad_realizada: 80000, recaudo_cop: 580000, sin_costo: 0, pagadas_sin_costo: 0 });
  assert.deepEqual(n.mes, { desde: '2026-12-01', facturas: 3, ventas_cop: 11700000, utilidad_facturada: 1200000, utilidad_realizada: 919655, recaudo_cop: 9730000, sin_costo: 1, pagadas_sin_costo: 1 });
  assert.deepEqual([n.mes.ventas_cop, n.mes.utilidad_facturada, n.mes.utilidad_realizada, n.mes.recaudo_cop], [r.ventas.total_cop, r.utilidad_facturada, r.utilidad_realizada, r.recaudo.total_cop]);
});

test('inicio: alertas que llevan a resolverlas, primero las rojas', () => {
  const env = casoCompleto();
  env.fijarParametro('fecha_saldos_iniciales', '');
  env.lock((c) => {
    c.insertar_('reparaciones', { id: 'RE-000001', equipo_id: 'EQ-000008', fecha: '2026-11-30', descripcion: 'pantalla', valor_cop: 0 });
    c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000006'), { costo_cop: '', costo_total: '' });
    c.actualizar_('consignaciones', c.buscar_('consignaciones', 'id', 'CO-000001'), { lote: 'C-0001' });
  });
  const al = env.ok('getInicio', {}).alertas, de = (re) => al.find((a) => re.test(a.texto));
  assert.deepEqual(plano(al.map((a) => ['rojo', 'amarillo', 'info'].indexOf(a.nivel))), al.map((a) => ['rojo', 'amarillo', 'info'].indexOf(a.nivel)).sort(), 'rojas, amarillas, informativas');
  assert.deepEqual(de(/por pagar vencida/), { nivel: 'rojo', texto: '1 cuenta por pagar vencida: $1.110.000', ruta: { sec: 'compras', op: 'porpagar', params: {} } });
  assert.equal(de(/^Por pagar/).texto, 'Por pagar: $1.260.000 en 2 cuentas, a la tasa de hoy');
  assert.deepEqual(de(/saldos iniciales/).ruta, { sec: 'finanzas', op: 'medios', params: { saldos: 1 } }, 'abre de una vez la ventana para ponerlos');
  assert.deepEqual(de(/sin costo cargado/).equipos.map((e) => e.id), ['EQ-000006']);
  assert.deepEqual([de(/servicio técnico/).texto, de(/servicio técnico/).ruta.op], ['IPHONE 17 256GB NEGRO IMEI 350000000000008 lleva 20 días en servicio técnico', 'servicio']);
  // soportes de los últimos 30 días: 0002, 0003 y 0004 (la 0001 es de hace 40 días y la 0005 está anulada); abonos sueltos: 5-dic, 12-dic y el del 20-nov (hace 30 días)
  assert.equal(de(/facturas sin soporte/).texto, '3 facturas sin soporte enviado al cliente');
  assert.equal(de(/recibo/).texto, '3 abonos sin recibo enviado al cliente');
  assert.equal(de(/entrega/).texto, '1 entrega en consignación sin soporte enviado');
  // cada una trae exactamente lo que cuenta, lo más nuevo primero, con lo que pide el documento para abrirse
  assert.deepEqual([de(/facturas sin soporte/).total, plano(de(/facturas sin soporte/).soportes)], [3, [
    { tipo: 'remision', id: 'VE-000004', titulo: 'Factura 0004', fecha: '2026-12-15', cliente: 'CLIENTE DOS' }, { tipo: 'remision', id: 'VE-000003', titulo: 'Factura 0003', fecha: '2026-12-10', cliente: 'CLIENTE DOS' },
    { tipo: 'remision', id: 'VE-000002', titulo: 'Factura 0002', fecha: '2026-12-02', cliente: 'CLIENTE UNO' }
  ]]);
  assert.deepEqual(plano(de(/recibo/).soportes.map((x) => [x.tipo, x.fecha, x.cliente])), [['recibo', '2026-12-12', 'SOCIO UNO'], ['recibo', '2026-12-05', 'CLIENTE UNO'], ['recibo', '2026-11-20', 'CLIENTE UNO']]);
  assert.deepEqual(plano(de(/entrega/).soportes), [{ tipo: 'consignacion', id: 'C-0001', titulo: 'Entrega C-0001', fecha: '2026-12-19', cliente: 'CLIENTE UNO' }]);
  env.ok('getInicio', {}).kpis.filter((k) => k.label !== 'Tasa USDT hoy').forEach((k) => assert.ok(k.ruta && k.ruta.sec, k.label));
  // al marcar los soportes y poner los saldos, esas alertas se van
  env.lock((c) => { c.filas_('ventas').forEach((v) => c.actualizar_('ventas', v, { soporte_enviado: true })); c.actualizar_('consignaciones', c.buscar_('consignaciones', 'id', 'CO-000001'), { soporte_enviado: true }); });
  env.fijarParametro('fecha_saldos_iniciales', '2026-11-01');
  const luego = env.ok('getInicio', {}).alertas.map((a) => a.texto).join('\n');
  assert.doesNotMatch(luego, /facturas? sin soporte|entrega en consignación|saldos iniciales/);
});

test('inicio: con muchos en rojo salen los que más deben y un renglón con los demás, para que se vean las otras alertas', () => {
  const env = base([M]), n = (i) => String(i).padStart(2, '0');
  const sembrar = (desde, hasta) => {
    for (let i = desde; i <= hasta; i++) {
      env.sembrar('terceros', [{ id: 'TE-0000' + n(i), nombre: 'CLIENTE ' + i, tipo: 'cliente', plazo_dias: 15, activo: true }]);
      env.sembrar('ventas', [{ id: 'VE-0000' + n(i), fecha: '2026-10-01', cliente_id: 'TE-0000' + n(i), tipo: 'crédito', total_cop: i * 1000, saldo: i * 1000, estado: 'abierta', numero: String(i), origen_migracion: 'x' }]);
    }
    return env.ok('getInicio', {}).alertas.filter((a) => a.nivel === 'rojo').map((a) => [a.texto.replace(/ \(.*/, ''), a.ruta.op]);
  };
  assert.deepEqual(plano(sembrar(11, 14)), [['CLIENTE 14 debe $14.000', 'estado'], ['CLIENTE 13 debe $13.000', 'estado'], ['CLIENTE 12 debe $12.000', 'estado'], ['CLIENTE 11 debe $11.000', 'estado']], 'cuatro caben');
  assert.deepEqual(plano(sembrar(15, 30)), [['CLIENTE 30 debe $30.000', 'estado'], ['CLIENTE 29 debe $29.000', 'estado'], ['CLIENTE 28 debe $28.000', 'estado'], ['Y 17 clientes más en rojo', 'porcobrar']]);
  assert.equal(env.ok('getInicio', {}).kpis.find((k) => k.label === 'Clientes en rojo').valor, 20);
});

test('inicio: los días en servicio técnico son los mismos que muestra Inventario › Servicio técnico', () => {
  const env = casoCompleto(), aviso = () => { const a = env.ok('getInicio', {}).alertas.find((x) => /servicio técnico/.test(x.texto)); return a ? a.texto : ''; };
  assert.equal(aviso(), '', 'sin saber desde cuándo está, no se alarma');
  // El módulo de equipos lo sabe por el movimiento de estado, aunque no se haya registrado ningún arreglo
  let dias = 16;
  env.ctx.accionListarReparaciones_ = (d, u) => { assert.equal(u.rol, 'admin'); return { en_servicio: [{ equipo_id: 'EQ-000008', imei: '350000000000008', producto: 'IPHONE 17 256GB NEGRO', dias_en_servicio: dias }] }; };
  assert.equal(aviso(), 'IPHONE 17 256GB NEGRO IMEI 350000000000008 lleva 16 días en servicio técnico');
  dias = 14; assert.equal(aviso(), '');
  dias = null; assert.equal(aviso(), '', 'desde la carga inicial: no se sabe');
});

test('inicio: el asistente ve lo suyo, sin plata, costos ni ganancia', () => {
  const env = casoCompleto();
  env.fijarParametro('fecha_saldos_iniciales', '');
  env.lock((c) => {
    c.insertar_('reparaciones', { id: 'RE-000001', equipo_id: 'EQ-000008', fecha: '2026-12-01', descripcion: 'pantalla', valor_cop: 123456 });
    c.registrarVenta_({ cliente: c.buscar_('terceros', 'id', 'TE-000004'), tipo: 'credito', lineas: [{ equipo: c.buscar_('equipos', 'id', 'EQ-000006'), precio_cop: 6 * M }] }, ASISTENTE);
    c.registrarAbono_({ tercero_id: 'TE-000004', fecha: '2026-12-20', monto: 100000, medio_id: env.cuenta('Efectivo') }, ASISTENTE);
  });
  const d = env.ok('getInicio', {}, env.asis), txt = JSON.stringify(d);
  assert.equal('negocio' in d, false);
  assert.doesNotMatch(txt, /costo|utilidad|ganancia|ganó|margen|proveedor|saldos iniciales|\$/i);
  assert.doesNotMatch(txt, /1110000|1260000|123456|6000000/, 'ni un valor suelto');
  assert.equal(d.kpis.some((k) => k.formato === 'cop'), false);
  assert.deepEqual(d.kpis.filter((k) => /^Sus/.test(k.label)).map((k) => [k.label, k.valor]), [['Sus ventas de hoy', 1], ['Sus abonos de hoy', 1]], 'solo lo que hizo él, y sin contar lo del administrador');
  assert.ok(d.alertas.some((a) => /lleva 19 días en servicio técnico/.test(a.texto)));
  const sin = d.alertas.find((a) => /4 facturas sin soporte enviado/.test(a.texto));
  assert.deepEqual(plano(sin.soportes.map((x) => Object.keys(x).join())), Array(4).fill('tipo,id,titulo,fecha,cliente'), 'de cada factura, solo lo que necesita para abrir la remisión');
  // ninguna alerta ni indicador lo manda a una pantalla que no puede abrir
  d.alertas.concat(d.kpis).filter((a) => a.ruta).forEach((a) => assert.ok(['finanzas', 'control', 'compras'].indexOf(a.ruta.sec) === -1 && a.ruta.op !== 'avisos', a.texto || a.label));
});
