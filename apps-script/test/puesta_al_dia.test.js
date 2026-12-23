'use strict';
/** Inicio: la tarjeta "Puesta al día", las alertas de pedidos, intereses y gastos, y "Si vende todo lo que hay" (Finanzas › Resumen). Datos ficticios; hoy es 20-dic-2026. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const puesta = (env) => env.ok('getInicio').puesta;
const falta = (env, id) => puesta(env).faltan.find((x) => x.id === id);
const alertas = (env, sec, ses) => env.ok('getInicio', {}, ses).alertas.filter((a) => !sec || (a.ruta && a.ruta.sec + '/' + a.ruta.op === sec));
const textos = (l) => Array.from(l, (a) => a.nivel + ': ' + a.texto);
const ruta = (x) => x.ruta.sec + '/' + x.ruta.op + '?' + new URLSearchParams(x.ruta.params);
const cambiar = (env, tabla, id, x) => env.lock((c) => c.actualizar_(tabla, c.buscar_(tabla, 'id', id), x));

test('puesta al día: cada cosa sale con cuántas son y a dónde ir, y al resolverla pasa a "ya está"', () => {
  const env = base([1000000, '', 3000000]);
  // Recién instalada: ni saldos, ni datos del negocio, ni el costo de un equipo, ni el WhatsApp de dos clientes. De facturas, gastos y préstamos todavía no hay nada que decir.
  let p = puesta(env);
  assert.deepEqual(Array.from(p.faltan, (x) => x.id + ' ' + x.n + ' ' + ruta(x)), ['saldos 1 finanzas/medios?saldos=1', 'sin_costo 1 inventario/productos?ver=sincosto', 'sin_whatsapp 2 ventas/clientes?completar=1', 'negocio 4 control/empresa?']);
  assert.deepEqual(Array.from(p.listo), ['precios']);
  assert.equal(falta(env, 'negocio').nota, 'Faltan el NIT, la dirección, el teléfono y el logo. Salen en la remisión y los recibos.');
  assert.equal(falta(env, 'sin_costo').nota, 'Al venderlo no se sabrá cuánto ganó.');

  env.ok('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: env.cuenta('Efectivo'), saldo: 0 }] });
  env.ok('guardarContactos', { contactos: [{ id: 'TE-000004', telefono_whatsapp: '3000000004' }] });
  ['documento', 'direccion', 'telefono'].forEach((k) => env.fijarParametro('empresa_' + k, 'DATO DE PRUEBA'));
  env.venta('TE-000001', [['EQ-000002', 1500000]], { fecha: '2026-12-10' });
  p = puesta(env);
  assert.ok(!falta(env, 'saldos') && p.listo.includes('saldos iniciales') && p.listo.includes('fechas de las facturas'));
  assert.deepEqual([falta(env, 'sin_whatsapp').texto, falta(env, 'sin_whatsapp').nota], ['1 cliente sin WhatsApp', 'Para enviarle la remisión, los recibos y lo que debe.'], 'el socio también compra; el proveedor no cuenta');
  assert.equal(falta(env, 'negocio').nota, 'Falta el logo. Sale en la remisión y los recibos.');
  assert.equal(falta(env, 'sin_costo').nota, 'Ya se vendió: no se sabe cuánto ganó.', 'el vendido sin costo también falta');

  env.ok('guardarCosto', { lotes: [{ ids: ['EQ-000002'], costo_cop: 1200000 }] });
  env.ok('guardarContactos', { contactos: [{ id: 'TE-000003', telefono_whatsapp: '3000000003' }] });
  env.fijarParametro('empresa_logo', 'data:image/png;base64,AAAA');
  assert.deepEqual([Array.from(puesta(env).faltan), Array.from(puesta(env).listo)], [[], ['saldos iniciales', 'fechas de las facturas', 'costos de los equipos', 'WhatsApp de los clientes', 'datos del negocio y logo', 'precios']]);
  assert.equal(env.ok('getInicio', {}, env.asis).puesta, undefined, 'al asistente no le llega');
});

test('puesta al día: facturas sin fecha, productos sin precio, gastos por revisar y préstamo sin fecha de inicio', () => {
  const env = base([1000000]);
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 12', capacidad: '64GB', color: '' }]); // sin costo ni precio base
  env.sembrar('equipos', ['nuevo', 'nuevo', 'usado'].map((procedencia, i) => ({ id: 'EQ-00001' + i, imei: '35000000000010' + i, producto_id: 'PR-000002', procedencia, color: i ? 'ROJO' : 'AZUL', bodega_id: 'BO-000001', estado: 'disponible' })));
  assert.equal(falta(env, 'sin_precio').texto, '2 productos sin precio', 'nuevo y usado; el color no cambia el precio');
  assert.equal(ruta(falta(env, 'sin_precio')), 'ventas/lista?revisar=1');

  env.sembrar('ventas', [{ id: 'VE-000900', numero: 'R-900', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 700000, saldo: 700000, estado: 'abierta' }, { id: 'VE-000901', numero: 'R-901', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 1, saldo: 0, estado: 'anulada' }]);
  const f = falta(env, 'sin_fecha');
  assert.deepEqual([f.n, f.total, Array.from(f.facturas, (x) => x.numero)], [1, 1, ['R-900']], 'la anulada no cuenta');

  env.sembrar('gastos', [{ id: 'GA-000901', fecha: '', descripcion: 'ARRIENDO', categoria_id: env.filas('categorias_gasto').find((c) => c.clase === 'operativo').id, valor: 100000 }]);
  assert.equal(falta(env, 'gastos_revisar').n, env.ok('listarGastos').por_revisar.n);

  env.sembrar('prestamos', [{ id: 'PT-000001', nombre: 'PRÉSTAMO DE PRUEBA', capital: 10000000, saldo_capital: 10000000, tasa_mensual: 0.03, activo: true }]);
  const pr = falta(env, 'prestamo_inicio');
  assert.deepEqual([pr.texto, ruta(pr)], ['La fecha de inicio del préstamo DE PRUEBA', 'finanzas/plan?prestamo=PT-000001']);
  cambiar(env, 'prestamos', 'PT-000001', { fecha_inicio: '2026-12-01' });
  assert.ok(!falta(env, 'prestamo_inicio') && puesta(env).listo.includes('fecha del préstamo'));
});

test('puesta al día: los que la carga dejó en servicio técnico, hasta que se diga qué pasó con cada uno', () => {
  const env = base();
  ['EQ-000001', 'EQ-000002', 'EQ-000003'].forEach((id) => cambiar(env, 'equipos', id, { estado: 'reparacion' }));
  const x = falta(env, 'servicio');
  assert.deepEqual([x.texto, ruta(x)], ['3 equipos en servicio técnico desde la carga', 'inventario/servicio?ver=carga']);
  assert.equal(x.n, env.ok('listarReparaciones').en_servicio.filter((e) => e.dias_en_servicio === null).length, 'los mismos que marca la pantalla');
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'disponible' }); // ya volvió
  env.ok('guardarReparacion', { equipo_id: 'EQ-000002', descripcion: 'cambio de batería', estado: 'reparacion' }); // sigue allá, y se sabe por qué
  assert.equal(falta(env, 'servicio').n, 1);
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000003'], estado: 'disponible' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000003'], estado: 'reparacion', motivo: 'no carga' }); // el que se envía desde la app no es provisional
  assert.equal(falta(env, 'servicio'), undefined);
});

test('lo que está en la tarjeta y también es alerta va marcado con el mismo id: la app muestra una sola', () => {
  const env = base([1000000, '']);
  env.sembrar('ventas', [{ id: 'VE-000900', numero: 'R-900', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 700000, saldo: 700000, estado: 'abierta' }]);
  env.sembrar('gastos', [{ id: 'GA-000901', fecha: '', descripcion: 'ARRIENDO', categoria_id: env.filas('categorias_gasto').find((c) => c.clase === 'operativo').id, valor: 100000 }]);
  const marcadas = Array.from(alertas(env), (a) => a.pendiente).filter(Boolean).sort();
  assert.deepEqual(marcadas, ['gastos_revisar', 'saldos', 'sin_costo', 'sin_fecha']);
  marcadas.forEach((id) => assert.ok(falta(env, id), id));
  const a = alertas(env, null, env.asis);
  assert.ok(!a.some((x) => /gasto|pedido|pr[eé]stamo|inter[eé]s/i.test(x.texto)), textos(a).join(' | '));
});

test('pedidos con fecha estimada: avisa los atrasados y los que llegan en estos días, y deja de avisar cuando llegan', () => {
  const env = base(), pedir = (fecha_estimada, mas) => env.ok('guardarPedido', Object.assign({ proveedor_id: 'TE-000002', moneda: 'USDT', fecha: '2026-12-01', tasa: 3700, fecha_estimada, lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 500 }] }, mas || {}));
  const dice = () => textos(alertas(env, 'compras/pedidos'));
  const a = pedir('2026-12-18'), b = pedir('2026-12-20'), c = pedir('2026-12-23');
  pedir('2026-12-24'); pedir(''); pedir(undefined);
  assert.deepEqual(dice(), ['amarillo: El pedido P-0001 de PROVEEDOR UNO debía llegar el 18-dic-2026', 'info: El pedido P-0002 de PROVEEDOR UNO llega hoy', 'info: El pedido P-0003 de PROVEEDOR UNO llega el 23-dic-2026']);
  assert.equal(ruta(alertas(env, 'compras/pedidos')[0]), 'compras/pedidos?p=' + a.id);
  assert.equal(env.ok('getPedido', { id: a.id }).fecha_estimada, '2026-12-18');

  env.ok('recibirEquipo', { imei: '350000000000201', pedido_linea_id: env.ok('getPedido', { id: a.id }).lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001' });
  assert.equal(dice()[0], 'amarillo: El pedido P-0001 de PROVEEDOR UNO debía llegar el 18-dic-2026; ya llegó una parte');
  env.ok('cerrarPedido', { id: a.id, motivo: 'no llega más', confirmar_cierre: true });
  env.ok('anularPedido', { id: b.id, motivo: 'se canceló' });
  assert.deepEqual(dice(), ['info: El pedido P-0003 de PROVEEDOR UNO llega el 23-dic-2026']);

  env.ok('guardarPedido', { id: c.id, nota: 'viene por aire' });
  assert.equal(env.ok('getPedido', { id: c.id }).fecha_estimada, '2026-12-23', 'corregir otra cosa no la borra');
  assert.equal(env.falla('guardarPedido', { id: c.id, fecha_estimada: '2026-11-30' }), 'VALIDATION');
  env.ok('guardarPedido', { id: c.id, fecha_estimada: '2026-12-19' });
  assert.deepEqual(dice(), ['amarillo: El pedido P-0003 de PROVEEDOR UNO debía llegar el 19-dic-2026']);
  assert.match(JSON.stringify(env.ok('getBitacora', {})), /Llega \(estimado\)[^}]*19-dic-2026/, 'el cambio queda en la bitácora, en palabras');
  env.ok('guardarPedido', { id: c.id, fecha_estimada: '' });
  assert.deepEqual(dice(), []);

  ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'].forEach((f) => pedir(f));
  assert.deepEqual(dice(), ['amarillo: 4 pedidos ya debían haber llegado'], 'muchos, en un solo renglón');
});

test('interés del préstamo: el que viene, el que toca pagar y el atrasado, con la misma cuenta de Préstamos', () => {
  const env = base();
  env.sembrar('prestamos', [{ id: 'PT-000001', nombre: 'BANCO UNO', capital: 10000000, saldo_capital: 10000000, tasa_mensual: 0.03, activo: true }]);
  const con = (x) => { cambiar(env, 'prestamos', 'PT-000001', Object.assign({ fecha_inicio: '', interes_pendiente: '' }, x)); return textos(alertas(env, 'finanzas/plan')); };
  const vencido = () => env.ok('getPrestamos').prestamos[0].interes_vencido;
  assert.deepEqual(con({ fecha_inicio: '2026-12-01' }), [], 'faltan 12 días');
  assert.deepEqual(con({ fecha_inicio: '2026-11-23' }), ['info: El 23-dic-2026 se paga el interés del préstamo BANCO UNO: $300.000']);
  assert.deepEqual(con({ fecha_inicio: '2026-11-18' }), ['amarillo: Interés por pagar del préstamo BANCO UNO: $300.000, del mes que se cumplió el 18-dic-2026']);
  assert.equal(vencido(), 300000);
  assert.deepEqual(con({ fecha_inicio: '2026-11-10' }), ['rojo: Interés atrasado del préstamo BANCO UNO: $300.000'], 'ya pasaron 10 días');
  assert.deepEqual(con({ fecha_inicio: '2026-10-18' }), ['rojo: Interés atrasado del préstamo BANCO UNO: $600.000'], 'se cumplió hace dos días, pero debe dos meses');
  assert.equal(vencido(), 600000);
  assert.deepEqual(con({ interes_pendiente: 250000 }), ['amarillo: Interés por pagar del préstamo BANCO UNO: $250.000'], 'sin fecha de inicio solo se sabe que lo debe');
  con({ fecha_inicio: '2026-11-18' });
  const pago = env.ok('registrarPagoPrestamo', { prestamo_id: 'PT-000001', fecha: '2026-12-19', cuenta_id: env.cuenta('Efectivo'), interes: 300000, capital: 0, confirmar_saldo: true, confirmar_interes: true });
  assert.deepEqual(textos(alertas(env, 'finanzas/plan')), [], 'al día');
  env.ok('anularPagoPrestamo', { id: env.filas('pagos_prestamo')[0].id, motivo: 'era otro' });
  assert.equal(alertas(env, 'finanzas/plan').length, 1, 'al anular el pago vuelve el aviso');
  assert.ok(pago);
  cambiar(env, 'prestamos', 'PT-000001', { activo: false });
  assert.deepEqual(textos(alertas(env, 'finanzas/plan')), []);
});

test('un solo equipo en amarillo en consignación: dice cuál es y quién lo tiene; con varios, cuántos', () => {
  const env = base();
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  const consignar = (n) => { env.sembrar('consignaciones', [{ id: 'CO-00000' + n, fecha_entrega: '2026-12-19', tercero_id: 'TE-000004', equipo_id: 'EQ-00000' + n, precio_pactado: 1200000, estado: 'en_consignacion' }]); cambiar(env, 'equipos', 'EQ-00000' + n, { estado: 'consignado', bodega_id: 'BO-000003' }); };
  const amarillas = () => alertas(env, 'cartera/consignacion').filter((a) => a.nivel === 'amarillo');
  consignar(1);
  assert.equal(env.ok('getConsignaciones')[0].semaforo, 'amarillo', 'la prueba necesita uno en amarillo');
  assert.match(amarillas()[0].texto, /^En consignación: IPHONE 17 256GB NEGRO IMEI 350000000000001 con CLIENTE DOS \(1 día\)$/);
  assert.equal(amarillas()[0].ruta.params.t, 'TE-000004');
  consignar(2);
  assert.deepEqual(textos(amarillas()), ['amarillo: 2 equipos en consignación en amarillo']);
});

test('si vende todo lo que hay: a los precios de la lista general, lo que costó y lo que ganaría', () => {
  const env = base([1000000, 2000000, 3000000, '', 2500000]), v = () => { const x = env.ok('getResumen', {}).hoy.si_vende; return [x.unidades, x.recibe_cop, x.costo_cop, x.gana_cop, x.fuera]; };
  // El mismo producto: el precio sale del que más costó, 3.000.000 + 5 % = 3.150.000 cada uno. El que no tiene costo queda por fuera.
  assert.deepEqual(v(), [4, 12600000, 8500000, 4100000, 1]);
  env.fijarParametro('contador_BO', 3);
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  cambiar(env, 'equipos', 'EQ-000005', { estado: 'consignado', bodega_id: 'BO-000003' });
  assert.deepEqual(v(), [3, 9450000, 6000000, 3450000, 1], 'lo consignado ya tiene su precio acordado: no entra');
  cambiar(env, 'equipos', 'EQ-000001', { estado: 'reparacion' });
  assert.deepEqual(v(), [3, 9450000, 6000000, 3450000, 1], 'lo que está en servicio técnico también es suyo');
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPad', modelo: 'IPAD AIR', capacidad: '128GB', color: '' }]);
  cambiar(env, 'equipos', 'EQ-000001', { producto_id: 'PR-000002' }); // el único de su producto está en servicio técnico: 1.000.000 + 5 %
  assert.deepEqual(v(), [3, 7350000, 6000000, 1350000, 1]);
  env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 2900000, confirmar_minimo: true }); // un precio fijo por debajo de lo que costó el más caro
  assert.deepEqual(v(), [3, 6850000, 6000000, 850000, 1]);
  env.venta('TE-000001', [['EQ-000003', 3000000]], { fecha: '2026-12-10' });
  assert.deepEqual(v(), [2, 3950000, 3000000, 950000, 1], 'lo vendido ya no está');
  const h = env.ok('getResumen', {}).hoy;
  assert.equal(h.si_vende.unidades + h.si_vende.fuera, h.inventario_unidades);
});

test('un margen mal escrito en la hoja: Inicio y el Resumen abren igual, y la tarjeta manda a corregirlo', () => {
  const env = base([1000000]), claves = { lista_margen_valor: 'abc', lista_margen_tipo: 'xx', proteccion_valor: '1e9', proteccion_tipo: 'xx' };
  Object.keys(claves).forEach((k) => {
    const bueno = env.filas('parametros').find((x) => x.clave === k).valor;
    env.fijarParametro(k, claves[k]);
    const p = puesta(env), x = p.faltan.find((y) => y.id === 'sin_precio');
    assert.deepEqual([x.n, x.texto, ruta(x), p.listo.includes('precios')], [1, 'Un margen quedó mal escrito', 'ventas/margenes?tab=general', false], k);
    assert.equal(env.ok('getResumen').hoy.si_vende, null, k + ': sin precios no hay cuenta que mostrar');
    env.fijarParametro(k, bueno);
    assert.ok(puesta(env).listo.includes('precios') && env.ok('getResumen').hoy.si_vende.unidades === 1, k + ' corregido');
  });
});

test('interés del préstamo: un abono a capital, otra tasa o más dinero después del corte no cambian si está atrasado', () => {
  const env = base(), cuenta_id = env.cuenta('Efectivo'), dice = () => textos(alertas(env, 'finanzas/plan'));
  const pagar = (x) => env.ok('registrarPagoPrestamo', Object.assign({ prestamo_id: id, cuenta_id, interes: 0, capital: 0, confirmar_interes: true }, x));
  env.ok('guardarSaldosIniciales', { fecha: '2026-10-01', saldos: [{ cuenta_id, saldo: 50000000 }] });
  const { id } = env.ok('guardarPrestamo', { nombre: 'BANCO UNO', capital: 10000000, tasa_mensual: 0.03, fecha_inicio: '2026-10-18' }); // 300.000 cada mes; hoy, 20-dic, se cumplieron dos
  assert.deepEqual(dice(), ['rojo: Interés atrasado del préstamo BANCO UNO: $600.000']);
  env.ok('guardarPrestamo', { id, entrada: { fecha: '2026-12-19', cuenta_id, monto: 20000000 } });
  assert.deepEqual(dice(), ['rojo: Interés atrasado del préstamo BANCO UNO: $600.000'], 'aunque un mes de ahora valga 900.000, debe dos');

  const uno = ['amarillo: Interés por pagar del préstamo BANCO UNO: $300.000, del mes que se cumplió el 18-dic-2026'];
  pagar({ fecha: '2026-12-19', interes: 300000 }); // noviembre, tarde: ya solo debe diciembre
  assert.deepEqual(dice(), uno);
  pagar({ fecha: '2026-12-19', capital: 25000000 });
  assert.deepEqual(dice(), uno, 'aunque un mes de ahora valga 150.000, debe solo el último');
  env.ok('guardarPrestamo', { id, tasa_mensual: 0.02, tasa_desde: '2026-12-19' });
  assert.deepEqual(dice(), uno, 'con otra tasa, igual');
});

test('puesta al día: con un equipo de un pedido sin valor no dice que los costos ya están', () => {
  const env = base([1000000]);
  assert.ok(puesta(env).listo.includes('costos de los equipos'));
  env.sembrar('pedidos', [{ id: 'PE-000900', numero: 'P-0900', fecha: '2026-11-01', proveedor_id: 'TE-000002', moneda: 'USDT', estado: 'recibido' }]);
  env.sembrar('pedido_lineas', [{ id: 'PL-000900', pedido_id: 'PE-000900', producto_id: 'PR-000001', cantidad: 1, valor_unit_usdt: '', recibidos: 1 }]);
  env.sembrar('equipos', [{ id: 'EQ-000900', imei: '350000000009001', producto_id: 'PR-000001', procedencia: 'nuevo', pedido_linea_id: 'PL-000900', bodega_id: 'BO-000001', estado: 'disponible' }]);
  assert.ok(alertas(env).some((a) => /^1 equipo sin costo/.test(a.texto)), 'Inicio avisa que no tiene costo');
  assert.ok(!puesta(env).listo.includes('costos de los equipos'));
});

test('puesta al día: a quien debe también le hace falta el WhatsApp, aunque esté marcado solo como proveedor (así sale en Clientes)', () => {
  const env = base([1000000]);
  assert.equal(falta(env, 'sin_whatsapp').n, 2, 'el socio y el otro cliente');
  env.venta('TE-000002', [['EQ-000001', 1500000]], { fecha: '2026-12-10' });
  assert.equal(falta(env, 'sin_whatsapp').n, 3);
});
