'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

/** Carga por hojas: devuelve el informe por id de hoja. */
const cargar = (env, hojas, aplicar) => Object.fromEntries(env.ok('cargarDatos', { hojas, aplicar: aplicar !== false }).hojas.map((h) => [h.id, h]));
const ter = (env, id) => env.filas('terceros').find((t) => t.id === id);

test('la vista previa muestra lo mismo que se guarda y no escribe nada', () => {
  const env = base();
  const hojas = {
    cuentas: [{ fila: 6, nombre: 'Bancolombia', gmf: 'Sí', saldo: 5000000, fecha: '2026-12-18' }, { fila: 7, nombre: 'Nequi', tipo: 'Banco', moneda: 'Pesos', gmf: 'No', saldo: '1.250.000', fecha: '18/12/2026' }],
    clientes: [{ fila: 5, id: 'TE-000001', nombre: 'CLIENTE UNO', telefono: '300 111 2233', margen_pct: 7 }, { fila: 6, nombre: 'Cliente Nuevo', telefono: 3001112244 }]
  };
  const antes = JSON.stringify(['cuentas', 'terceros', 'parametros', 'bitacora', 'margenes_hist'].map((t) => env.filas(t)));
  const vista = cargar(env, hojas, false);
  assert.equal(JSON.stringify(['cuentas', 'terceros', 'parametros', 'bitacora', 'margenes_hist'].map((t) => env.filas(t))), antes, 'la vista previa no guarda');
  const hecho = cargar(env, hojas);
  assert.deepEqual(hecho, vista);
  assert.equal(env.saldo('Bancolombia'), 5000000);
  assert.equal(env.saldo('Nequi'), 1250000);
  assert.equal(env.filas('parametros').find((p) => p.clave === 'fecha_saldos_iniciales').valor.toString().slice(0, 10), '2026-12-18');
  assert.equal(String(ter(env, 'TE-000001').telefono_whatsapp), '573001112233');
  assert.equal(ter(env, 'TE-000001').margen_tipo + ter(env, 'TE-000001').margen_valor, 'pct7');
  assert.ok(env.filas('terceros').some((t) => t.nombre === 'CLIENTE NUEVO'));
  // el mismo archivo otra vez: nada que hacer
  const otra = cargar(env, hojas);
  assert.deepEqual([otra.cuentas.cambios, otra.clientes.cambios, otra.cuentas.problemas, otra.clientes.problemas], [[], [], [], []]);
  assert.equal(env.filas('terceros').filter((t) => t.nombre === 'CLIENTE NUEVO').length, 1);
});

test('una fila mala no detiene a las demás ni deja nada a medias', () => {
  const env = base();
  const r = cargar(env, {
    cuentas: [{ fila: 6, nombre: 'Bancolombia', saldo: 100 }, { fila: 7, nombre: 'Efectivo', saldo: 300000, fecha: '2026-12-19' }, { fila: 8, nombre: 'Wallet USDT', moneda: 'Pesos' }],
    clientes: [{ fila: 5, id: 'TE-000001', margen_pct: 5, margen_cop: 50000 }, { fila: 6, id: 'TE-000004', ciudad: 'Cali' }]
  });
  assert.deepEqual(r.cuentas.problemas.map((p) => p.fila), [6, 8]);
  assert.match(r.cuentas.problemas[0].motivo, /fecha/);
  assert.equal(env.saldo('Efectivo'), 300000);
  assert.equal(env.saldo('Bancolombia'), 0);
  assert.match(r.clientes.problemas[0].motivo, /deje solo uno y borre el otro/);
  assert.equal(ter(env, 'TE-000004').ciudad, 'Cali');
});

test('costos y ubicación de equipos', () => {
  const env = base([0, 0, 3000000]);
  const r = cargar(env, {
    equipos: [
      { fila: 5, id: 'EQ-000001', costo_usdt: 500, tasa: 3600, donde: 'En servicio técnico' },
      { fila: 6, id: 'EQ-000002', costo_cop: 1500000, donde: 'Ya se vendió' },
      { fila: 7, id: 'EQ-000003', donde: 'En consignación' }
    ]
  });
  const eq = (id) => env.filas('equipos').find((e) => e.id === id);
  assert.deepEqual([eq('EQ-000001').costo_usdt, eq('EQ-000001').costo_total, eq('EQ-000001').estado], [500, 1800000, 'reparacion']);
  assert.match(r.equipos.problemas[0].motivo, /Facturas nuevas/);
  assert.notEqual(Number(eq('EQ-000002').costo_total), 1500000, 'la fila con problema no se carga a medias');
  assert.match(r.equipos.problemas[1].motivo, /Consignación › Entregar/);
});

test('números como los escribe la gente y costos que ya estaban', () => {
  const env = base([1000000, 0, 0]), n = env.ctx.num_;
  assert.deepEqual(['0,045', '0.045', '1.234.567', '1,234,567', '$ 1.234,50', '1,234.50', '3.500', '3500,5', '-1.200'].map((x) => n(x)), [0.045, 0.045, 1234567, 1234567, 1234.5, 1234.5, 3500, 3500.5, -1200]);
  assert.deepEqual(['0.045', 0.045, '4,5 %', 4.5, '$ 80.000', 80000].map((x) => { const m = env.ctx.cargaMargen_(x); return m.tipo + ' ' + m.valor; }), ['pct 4.5', 'pct 4.5', 'pct 4.5', 'pct 4.5', 'cop 80000', 'cop 80000']);
  const uno = [{ fila: 5, id: 'EQ-000001', costo_usdt: 300, tasa: 3500 }];
  assert.equal(cargar(env, { equipos: uno }).equipos.cambios[0].detalle, 'costo 300 USDT a $3.500 (antes $1.000.000)');
  // la plantilla trae el costo y su tasa: subirla igual, o sin la tasa, no cambia nada
  assert.deepEqual(cargar(env, { equipos: uno }).equipos.cambios, []);
  assert.deepEqual(cargar(env, { equipos: [{ fila: 5, id: 'EQ-000001', costo_usdt: 300 }] }).equipos, { id: 'equipos', nombre: 'Equipos por revisar', cambios: [], problemas: [], avisos: [], iguales: 1 });
});

test('equipos que llegaron: con su costo o de un pedido, y se pueden vender en el mismo archivo', () => {
  const env = base();
  const hojas = {
    pedidos: [{ fila: 6, pedido: 'P-7', proveedor: 'Proveedor Uno', fecha: '2026-12-10', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 1, valor_usdt: 600 }],
    nuevos: [
      { fila: 6, imei: 356789012345678, que: 'iphone 17 256gb negro', bodega: 'uno', fecha: '18/12/2026', costo_usdt: 600, tasa: 3600, proveedor: 'proveedor uno' },
      { fila: 7, imei: 'C02XK0AAJG5H', que: 'MACBOOK AIR 13', procedencia: 'Usado', bateria: '92%', bodega: 'BODEGA DOS', costo_cop: '2.500.000' },
      { fila: 8, imei: '356789012345680', que: 'IPHONE 17 256GB NEGRO', bodega: 'Bodega Uno', pedido: 'p-7' },
      { fila: 9, imei: '356789012345681', que: 'IPHONE 17 256GB NEGRO', bodega: 'Bodega Uno', pedido: 'p-7' },
      { fila: 10, imei: '356789012345682', que: 'IPHONE 17 256GB NEGRO', bodega: 'bodega' }
    ],
    ventas: [{ fila: 6, fecha: '2026-12-19', cliente: 'Cliente Uno', imei: '356789012345678', precio: 2400000 }]
  };
  const r = cargar(env, hojas), eq = (i) => env.filas('equipos').find((e) => String(e.imei) === i || e.serie === i);
  assert.deepEqual(r.nuevos.problemas.map((p) => p.fila), [9, 10]);
  assert.match(r.nuevos.problemas[0].motivo, /no tiene pendiente ningún IPHONE 17 256GB NEGRO/);
  assert.match(r.nuevos.problemas[1].motivo, /BODEGA UNO o BODEGA DOS/);
  assert.deepEqual([eq('356789012345678').costo_total, eq('356789012345678').producto_id, eq('356789012345678').estado, String(eq('356789012345678').fecha_ingreso).slice(0, 10)], [2160000, 'PR-000001', 'vendido', '2026-12-18']);
  assert.deepEqual([eq('C02XK0AAJG5H').costo_total, eq('C02XK0AAJG5H').procedencia, eq('C02XK0AAJG5H').bateria_pct], [2500000, 'usado', 92]);
  assert.equal(eq('356789012345680').costo_total, 2220000, '600 USDT sin pagar: a la tasa de hoy (3.700)');
  assert.equal(env.filas('ventas')[0].utilidad, 240000);
  const n = env.filas('equipos').length, otra = cargar(env, hojas);
  assert.deepEqual([otra.nuevos.cambios, otra.ventas.cambios, env.filas('equipos').length], [[], [], n]);
  // Le cambiaron el nombre a la bodega después de hacer el Excel: con el de antes sigue siendo la misma
  env.ok('renombrarBodega', { id: 'BO-000001', nombre: 'LOCAL CENTRO' });
  const con = (fila, imei, bodega) => cargar(env, { nuevos: [{ fila, imei, que: 'IPHONE 17 256GB NEGRO', bodega, costo_cop: 2000000 }] }).nuevos;
  assert.deepEqual([con(11, '356789012345683', 'bodega uno').problemas, con(12, '356789012345684', 'Local Centro').problemas], [[], []]);
  assert.deepEqual([eq('356789012345683').bodega_id, eq('356789012345684').bodega_id], ['BO-000001', 'BO-000001']);
});

test('ventas nuevas: una factura por grupo, con su abono, y sin repetirse', () => {
  const env = base([1000000, 2000000, 3000000]);
  const hojas = {
    equipos: [{ fila: 5, id: 'EQ-000002', donde: 'Ya se vendió' }],
    ventas: [
      { fila: 6, fecha: '2026-12-18', cliente: 'Cliente Uno', imei: '350000000000001', precio: 1200000, forma: 'Crédito', abono: 200000, medio: 'Efectivo' },
      { fila: 7, fecha: '2026-12-18', cliente: 'cliente uno', imei: 350000000000002, precio: 2300000, forma: 'Crédito' },
      { fila: 8, fecha: '2026-12-19', cliente: 'CLIENTE DOS', imei: '350000000000003', precio: 3100000, forma: 'Contado', medio: 'Bancolombia' },
      { fila: 9, fecha: '2026-12-19', cliente: 'NADIE', imei: '350000000000009', precio: 1 }
    ]
  };
  const r = cargar(env, hojas);
  assert.equal(r.equipos.problemas.length, 0, 'la venta está en la otra hoja');
  assert.equal(r.ventas.cambios.length, 2);
  assert.equal(r.ventas.cambios[0].fila, '6, 7');
  assert.match(r.ventas.problemas[0].motivo, /No encuentro el cliente "NADIE"/);
  const v = env.filas('ventas');
  assert.deepEqual(v.map((x) => [x.total_cop, x.saldo, x.tipo]), [[3500000, 3300000, 'credito'], [3100000, 0, 'contado']]);
  assert.equal(env.saldo('Efectivo'), 200000);
  const otra = cargar(env, hojas);
  assert.equal(otra.ventas.cambios.length, 0);
  assert.equal(env.filas('ventas').length, 2);
});

test('varias filas que son una sola factura o un solo pedido: no se pierde la nota de ninguna ni se repite', () => {
  const env = base();
  const v = (fila, n, nota) => ({ fila, fecha: '2026-12-18', cliente: 'Cliente Uno', imei: '35000000000000' + n, precio: 5000000, forma: 'Crédito', nota });
  const p = (fila, nota) => ({ fila, pedido: 'P-7', proveedor: 'Proveedor Uno', fecha: '2026-12-18', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 1, valor_usdt: 500 + fila, nota });
  const r = cargar(env, { ventas: [v(6, 1, ''), v(7, 2, 'sin caja'), v(8, 3, 'Sin caja')], pedidos: [p(6, 'llega por partes'), p(7, 'falta un cargador')] });
  assert.equal(env.filas('ventas').map((x) => x.observacion).join('/'), 'sin caja');
  assert.match(r.ventas.cambios[0].detalle, /la nota sale en la remisión del cliente: "sin caja"$/);
  assert.equal(env.filas('pedidos')[0].nota, 'llega por partes · falta un cargador');
});

test('facturas que ya estaban: fecha y saldo de hoy, sin mover la caja', () => {
  const env = base();
  env.sembrar('ventas', [{ id: 'VE-000001', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 5000000, saldo: 5000000, estado: 'abierta', numero: '903', origen_migracion: 'x' }]);
  env.fijarParametro('contador_VE', 1);
  const hojas = { facturas: [{ fila: 5, id: 'VE-000001', que: '903', fecha: '2026-11-02', saldo: 3500000 }] };
  assert.match(cargar(env, hojas).facturas.cambios[0].detalle, /fecha 2-nov-2026 · debe \$ ?3\.500\.000 \(antes \$ ?5\.000\.000\)/);
  let v = env.filas('ventas')[0];
  assert.deepEqual([String(v.fecha).slice(0, 10), v.saldo, v.total_cop], ['2026-11-02', 3500000, 5000000]);
  assert.equal(env.filas('movimientos_caja').length, 0);
  assert.deepEqual(cargar(env, hojas).facturas.cambios, []);
  const res = env.ok('getResumen', { tipo: 'mes' });
  assert.deepEqual([res.recaudo.total_cop, res.sin_costo.pagadas, res.sin_costo.pagado_cop], [0, 0, 0], 'poner al día un saldo no es un pago de estas fechas');
  cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', saldo: 4000000 }] });
  v = env.filas('ventas')[0];
  assert.deepEqual([v.saldo, v.total_cop], [4000000, 5000000], 'si debe más, se corrige lo que se había bajado con el otro Excel, no el valor de la factura');
  assert.deepEqual(env.filas('abonos').map((a) => [a.monto_cop, a.anulado]), [[1500000, true], [1000000, false]]);
  cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', saldo: 5400000 }] });
  v = env.filas('ventas')[0];
  assert.deepEqual([v.saldo, v.total_cop], [5400000, 5400000], 'si debe más de lo que valía, sube el valor');
  cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', saldo: 0 }] });
  assert.deepEqual([env.filas('ventas')[0].saldo, env.filas('ventas')[0].estado], [0, 'pagada']);
});

test('consignación: lo que pagó, lo que vendió y lo que devolvió', () => {
  const env = base();
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  env.fijarParametro('contador_BO', 3);
  env.sembrar('consignaciones', [1, 2].map((n) => ({ id: 'CO-00000' + n, fecha_entrega: '2026-12-01', tercero_id: 'TE-000004', equipo_id: 'EQ-00000' + n, precio_pactado: n * 1000000 + 200000, estado: 'en_consignacion', abonado_migrado: 0 })));
  env.fijarParametro('contador_CO', 2);
  env.lock((c) => ['EQ-000001', 'EQ-000002'].forEach((id) => c.actualizar_('equipos', c.buscar_('equipos', 'id', id), { estado: 'consignado', bodega_id: 'BO-000003' })));
  const hojas = { consignaciones: [{ fila: 5, id: 'CO-000001', paso: 'Lo vendió', pagado: 1000000, fecha: '2026-12-15' }, { fila: 6, id: 'CO-000002', paso: 'Lo devolvió' }] };
  const r = cargar(env, hojas);
  assert.deepEqual(r.consignaciones.problemas, []);
  assert.deepEqual([env.filas('ventas')[0].total_cop, env.filas('ventas')[0].saldo], [1200000, 200000]);
  assert.equal(env.filas('movimientos_caja').length, 0);
  assert.equal(env.filas('equipos').find((e) => e.id === 'EQ-000002').estado, 'disponible');
  assert.deepEqual(cargar(env, hojas).consignaciones.cambios, []);
});

test('pedido de 1.000 USDT pagado a dos tasas y con flete: costo por equipo del ejemplo del dueño', () => {
  const env = base();
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', 'Wallet USDT'), { saldo_inicial: 5000, fecha_saldo: '2026-10-01', tasa_inicial: 3500 }));
  const hojas = {
    pedidos: [{ fila: 6, pedido: 'P-1', proveedor: 'Proveedor Uno', fecha: '2026-11-01', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 500, llegaron: 0 }],
    pagos: [
      { fila: 6, pedido: 'P-1', que: 'Mercancía', pagado: 'Pagado', fecha: '2026-11-01', usdt: 800, tasa: 3500, desde: 'Wallet USDT' },
      { fila: 7, pedido: 'p-1', que: 'Mercancía', pagado: 'Pagado', fecha: '2026-12-15', usdt: 200, tasa: 3700, desde: 'Wallet USDT' },
      { fila: 8, pedido: 'P-1', que: 'Flete', pagado: 'Falta por pagar', fecha: '2026-12-15', usdt: 40, tasa: 3700 },
      { fila: 9, pedido: 'P-9', que: 'Flete', usdt: 40 }
    ]
  };
  const r = cargar(env, hojas);
  assert.deepEqual([r.pedidos.cambios.length, r.pagos.cambios.length], [1, 3]);
  assert.match(r.pagos.problemas[0].motivo, /No encuentro el pedido "P-9"/);
  const p = env.ok('getPedido', { id: env.filas('pedidos')[0].id }), registro = () => env.filas('cuentas_por_pagar').map((c) => c.tasa_registro);
  assert.deepEqual([registro(), r.pedidos.cambios[0].detalle], [[3500, 3700], '2 equipos por 1.000 USDT'], 'el pedido vale lo del pago de ese día y el flete lo escrito');
  assert.equal(p.costos.mercancia_cop, 3540000);
  assert.equal(p.costos.flete_por_equipo, 74000);
  const otra = cargar(env, hojas);
  assert.deepEqual([otra.pedidos.cambios, otra.pagos.cambios], [[], []]);
  assert.equal(env.filas('pagos_proveedor').length, 2);
  // Un pedido de un día sin tasa guardada no se queda por fuera: va con la de hoy y la vista previa lo dice.
  const viejo = cargar(env, { pedidos: [{ fila: 7, pedido: 'P-2', proveedor: 'Proveedor Uno', fecha: '2026-10-05', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 1, valor_usdt: 600 }] }).pedidos, hoy = env.ok('getTasa', {}).valor;
  assert.match(viejo.cambios[0].detalle, /^1 equipo por 600 USDT · no quedó guardada la tasa del 5-oct-2026: se anota con la de hoy, \$/);
  assert.deepEqual([viejo.problemas, registro()[2]], [[], hoy]);
});

test('negocio, márgenes, protección, plazo y préstamo', () => {
  const env = base();
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO UNO', acreedor_id: 'TE-000002', capital: 100000000, tasa_mensual: 0.04, saldo_capital: 100000000 }]);
  env.fijarParametro('contador_PS', 1);
  const n = (o) => Object.entries(o).map(([clave, valor], i) => ({ fila: 6 + i, clave, valor }));
  const r = cargar(env, { negocio: n({ nombre: 'JOTA MAYORISTA', documento: '900.000.000-1', condiciones: 'Garantía de 30 días.', margen: '6%', ganancia_minima: '$50.000', plazo: '20 días', prestamo_mes: 'noviembre 2026', prestamo_capital: 90000000, prestamo_tasa: '3,5 %' }) });
  assert.deepEqual(r.negocio.problemas, []);
  assert.equal(env.ok('getEmpresa', {}).nombre, 'JOTA MAYORISTA');
  const m = env.ok('getMargenes', {});
  assert.deepEqual([m.general, m.proteccion.tipo, m.proteccion.valor, m.proteccion.modo], [{ tipo: 'pct', valor: 6 }, 'cop', 50000, 'bloquear_asistente']);
  const p = env.filas('prestamos')[0];
  assert.deepEqual([String(p.fecha_inicio).slice(0, 10), p.saldo_capital, p.tasa_mensual], ['2026-12-01', 90000000, 0.035]);
  const s = cargar(env, { negocio: n({ prestamo_fecha: '2025-06-01' }) });
  assert.match(s.negocio.problemas[0].motivo, /hasta qué mes pagó/);
  const i = cargar(env, { negocio: n({ prestamo_fecha: '2025-06-01', prestamo_mes: 'octubre 2026', prestamo_interes: 6000000 }) });
  assert.deepEqual(i.negocio.problemas, []);
  assert.deepEqual([String(env.filas('prestamos')[0].fecha_inicio).slice(0, 10), env.filas('prestamos')[0].interes_pendiente], ['2026-12-20', 6000000], 'lo que debe hoy no se cuenta dos veces');
});

test('préstamo: lo que debe según el Excel es después de los pagos que ya están en la app', () => {
  const env = base();
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO UNO', acreedor_id: 'TE-000002', capital: 100000000, tasa_mensual: 0.04, saldo_capital: 100000000 }]);
  const n = (o) => Object.keys(o).map((k, i) => ({ fila: i + 5, clave: k, valor: o[k] }));
  const pagar = (fecha) => env.ok('registrarPagoPrestamo', { prestamo_id: 'PS-000001', fecha, cuenta_id: env.cuenta('Efectivo'), interes: 4000000 });
  const debe = () => env.ok('getPrestamos', {}).prestamos[0].interes_pendiente;
  // el interés de noviembre lo pagó el 1 de diciembre: desde ese día van 19 días = 4.000.000 × 19/30
  pagar('2026-12-01');
  cargar(env, { negocio: n({ prestamo_mes: 'noviembre 2026' }) });
  assert.equal(debe(), 2533333, 'ese pago no queda como un adelanto');
  // paga hoy y anota cuánto debe hoy: tampoco se vuelve a restar
  pagar('2026-12-20');
  env.ok('cargarDatos', { hojas: { negocio: n({ prestamo_interes: 1000000 }) }, originales: { fecha: '2026-12-20 23:00', hojas: {} }, aplicar: true }); // la plantilla es de después de ese pago
  assert.equal(debe(), 1000000);
  // otro pago hoy deja 3.000.000 por adelantado: cargar otro dato no los borra
  pagar('2026-12-20');
  cargar(env, { negocio: n({ prestamo_tasa: '4,5 %' }) });
  assert.deepEqual([debe(), env.ok('getPrestamos', {}).prestamos[0].interes_adelantado], [0, 3000000]);

  // en la hoja la tasa puede venir como "4 %" y el saldo vacío (se debe todo): cargar otro dato no lo deja en cero
  const otro = base();
  otro.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO UNO', acreedor_id: '', capital: 100000000, tasa_mensual: '4 %', saldo_capital: '' }]);
  assert.deepEqual(cargar(otro, { negocio: n({ prestamo_mes: 'noviembre 2026' }) }).negocio.problemas, []);
  const p = otro.ok('getPrestamos', {}).prestamos[0];
  assert.deepEqual([p.saldo_capital, p.tasa_mensual, p.interes_pendiente], [100000000, 0.04, 2533333]);
});

test('gastos a su categoría y clientes repetidos', () => {
  const env = base();
  env.lock((c) => c.registrarGasto_({ fecha: '2026-12-10', descripcion: 'POR REVISAR', categoria: c.filas_('categorias_gasto').find((x) => /revisar/i.test(x.nombre)), monto: 100000, cuenta: c.buscar_('cuentas', 'nombre', 'Efectivo') }, ADMIN));
  const g = env.filas('gastos')[0];
  const r = cargar(env, { gastos: [{ fila: 5, id: g.id, categoria: 'transporte y domicilios' }, { fila: 6, id: g.id, categoria: 'inventada' }], clientes: [{ fila: 9, id: 'TE-000004', igual_a: 'CLIENTE UNO' }] });
  assert.match(r.gastos.cambios[0].detalle, /Transporte y domicilios/);
  assert.match(r.gastos.problemas[0].motivo, /No existe la categoría "inventada"/);
  assert.deepEqual(r.clientes.problemas, []);
  assert.equal(String(ter(env, 'TE-000004').activo).toLowerCase(), 'false');
  assert.deepEqual(cargar(env, { clientes: [{ fila: 9, id: 'TE-000004', igual_a: 'CLIENTE UNO' }] }).clientes.cambios, [], 'ya se había unido');
});

test('un gasto del archivo que mientras tanto quedó por pagar no se cambia desde el Excel: dice dónde se corrige', () => {
  const env = base(), cat = (n) => env.filas('categorias_gasto').find((x) => x.nombre === n).id;
  const g = env.ok('guardarGasto', { fecha: '2026-12-10', descripcion: 'Por revisar', categoria_id: cat('Sin soporte (revisar)'), monto: 100000 });
  assert.equal(env.ok('datosPlantilla', {}).hojas.gastos[0].id, g.id);
  env.ok('guardarGasto', { id: g.id, por_pagar: true });
  const r = cargar(env, { gastos: [{ fila: 5, id: g.id, categoria: 'Transporte y domicilios' }] });
  assert.deepEqual([r.gastos.cambios.length, r.gastos.problemas.length], [0, 1]);
  assert.match(r.gastos.problemas[0].motivo, /es de una deuda: aquí no se cambia\. Corríjalo en Compras › Por pagar/);
  assert.equal(env.fila('gastos', g.id).categoria_id, cat('Sin soporte (revisar)'));
});

test('solo el administrador; archivo vacío', () => {
  const env = base();
  assert.equal(env.falla('cargarDatos', { hojas: { cuentas: [{ nombre: 'X' }] } }, env.asis), 'FORBIDDEN');
  assert.equal(env.falla('datosPlantilla', {}, env.asis), 'FORBIDDEN');
  assert.equal(env.falla('cargarDatos', { hojas: {} }), 'VALIDATION');
});

test('la plantilla con los datos de hoy se puede subir sin que cambie nada', () => {
  const env = base([0, 2000000, 3000000]);
  env.venta('TE-000001', [['EQ-000002', 2300000]]);
  const d = env.ok('datosPlantilla', {}), hojas = {};
  Object.keys(d.hojas).forEach((k) => { hojas[k] = Array.isArray(d.hojas[k]) ? d.hojas[k].map((f, i) => ({ fila: i + 2, ...f })) : Object.entries(d.hojas[k]).map(([clave, valor], i) => ({ fila: i + 2, clave, valor })); });
  assert.equal(hojas.equipos.length, 1);
  assert.equal(hojas.facturas[0].debe, 2300000);
  const r = cargar(env, hojas);
  Object.values(r).forEach((h) => assert.deepEqual([h.id, h.cambios, h.problemas], [h.id, [], []]));
});

test('subir otra vez el mismo archivo no devuelve lo que cambió después en la app', () => {
  const env = base([1000000]);
  env.sembrar('ventas', [{ id: 'VE-000001', fecha: '2026-11-02', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 5000000, saldo: 5000000, estado: 'abierta', numero: '903', origen_migracion: 'x' }]);
  env.fijarParametro('contador_VE', 1);
  const cta = env.filas('cuentas').find((x) => x.nombre === 'Efectivo').id;
  const hojas = {
    cuentas: [{ fila: 6, nombre: 'Efectivo', saldo: 900000, fecha: '2026-12-18' }],
    negocio: [{ fila: 9, clave: 'margen', valor: '6%' }],
    clientes: [{ fila: 5, id: 'TE-000001', nombre: 'CLIENTE UNO', telefono: '3001112233', margen_pct: 7 }],
    equipos: [{ fila: 5, id: 'EQ-000001', donde: 'Disponible', costo_cop: 1100000 }],
    facturas: [{ fila: 5, id: 'VE-000001', que: '903', saldo: 3500000 }]
  };
  cargar(env, hojas);
  assert.equal(env.filas('ventas')[0].saldo, 3500000);
  // la vida sigue en la app: un abono, otro margen, otro costo y otro saldo inicial
  env.ok('registrarAbono', { cliente_id: 'TE-000001', monto: 1000000, medio_id: cta });
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 9 });
  env.ok('guardarCosto', { ids: ['EQ-000001'], costo_cop: 1200000, confirmar_costo: true });
  env.ok('guardarCuenta', { id: cta, saldo_inicial: 950000, fecha_saldo: '2026-12-18' });
  env.ok('guardarMargenes', { general: { tipo: 'pct', valor: 8 } });
  const r = cargar(env, hojas);
  Object.values(r).forEach((h) => assert.deepEqual([h.id, h.cambios, h.problemas, h.iguales], [h.id, [], [], 1]));
  // y al llenar otra celda de la misma fila, solo entra esa celda
  hojas.clientes[0].ciudad = 'Bogotá'; hojas.facturas[0].fecha = '2026-11-05'; hojas.equipos[0].donde = 'En servicio técnico'; hojas.cuentas[0].gmf = 'Sí';
  const s = cargar(env, hojas);
  assert.deepEqual([s.clientes, s.facturas, s.equipos, s.cuentas].map((h) => h.cambios.map((x) => x.que + ': ' + x.detalle).join()), ['CLIENTE UNO: ciudad Bogotá', 'Factura 903: fecha 5-nov-2026 (antes 2-nov-2026)', 'EQ-000001: pasa a servicio técnico', 'Efectivo: cobra 4x1000']);
  const v = env.filas('ventas')[0], t = ter(env, 'TE-000001'), e = env.filas('equipos')[0];
  assert.deepEqual([v.saldo, v.total_cop, t.margen_valor, e.costo_cop, env.filas('cuentas').find((x) => x.id === cta).saldo_inicial], [2500000, 5000000, 9, 1200000, 950000]);
  // volver a un valor anterior sí es un cambio: lo escribió la persona
  hojas.clientes[0].margen_pct = 5; cargar(env, hojas); hojas.clientes[0].margen_pct = 7; cargar(env, hojas);
  assert.equal(ter(env, 'TE-000001').margen_valor, 7);
});

test('una plantilla descargada hace días: solo cuenta lo que la persona escribió', () => {
  const env = base([1000000]);
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 5 });
  const d = env.ok('datosPlantilla', {});
  assert.match(d.fecha, /^2026-12-20 \d\d:\d\d$/);
  const originales = { fecha: d.fecha, hojas: { clientes: { 'TE-000001': { nombre: 'CLIENTE UNO', margen_pct: 5 } } } };
  env.reloj('2026-12-22T09:00:00-05:00');
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 9 });
  const subir = (f, o) => env.ok('cargarDatos', { hojas: { clientes: [{ fila: 5, id: 'TE-000001', nombre: 'CLIENTE UNO', ...f }] }, originales: o || originales, aplicar: true }).hojas[0];
  assert.deepEqual(subir({ margen_pct: 5 }).iguales, 1, 'nadie tocó esa celda');
  assert.equal(subir({ margen_pct: 5, ciudad: 'Cali' }).cambios[0].detalle, 'ciudad Cali');
  assert.equal(ter(env, 'TE-000001').margen_valor, 9);
  assert.equal(subir({ margen_pct: 6, ciudad: 'Cali' }).cambios[0].detalle, 'margen 6 %');
  // una cuenta que venía escrita en el archivo pero la app no tiene, se crea
  const cuenta = env.ok('cargarDatos', { hojas: { cuentas: [{ fila: 6, nombre: 'Nequi', tipo: 'Banco', moneda: 'Pesos', gmf: 'No' }] }, originales: { fecha: d.fecha, hojas: { cuentas: { Nequi: { nombre: 'Nequi', tipo: 'Banco', moneda: 'Pesos', gmf: 'No' } } } }, aplicar: true });
  assert.equal(cuenta.hojas[0].cambios[0].detalle, 'cuenta nueva en pesos');
  // con una plantilla más nueva manda lo que ella traía, no lo que se cargó antes
  env.reloj('2026-12-24T09:00:00-05:00');
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 10 });
  assert.equal(subir({ margen_pct: 8 }, { fecha: '2026-12-23 10:00', hojas: { clientes: { 'TE-000001': { margen_pct: 8 } } } }).iguales, 1);
  assert.equal(ter(env, 'TE-000001').margen_valor, 10);
});

test('lo que se agrega o cambia en una fila que ya se había cargado nunca se calla', () => {
  const env = base([1000000, 2000000, 0]);
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', 'Wallet USDT'), { saldo_inicial: 5000, fecha_saldo: '2026-10-01', tasa_inicial: 3500 }));
  const venta = (n, x) => ({ fila: 5 + n, fecha: '2026-12-18', cliente: 'Cliente Uno', imei: '35000000000000' + n, precio: 1500000 * n, forma: 'Crédito', ...x });
  const hojas = {
    pedidos: [{ fila: 6, pedido: 'P-1', proveedor: 'Proveedor Uno', fecha: '2026-11-01', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 500 }],
    pagos: [{ fila: 6, pedido: 'P-1', que: 'Mercancía', pagado: 'Pagado', fecha: '2026-11-01', usdt: 300, tasa: 3500, desde: 'Wallet USDT' }, { fila: 7, pedido: 'P-1', que: 'Flete', pagado: 'Falta', usdt: 40 }],
    nuevos: [{ fila: 6, imei: '356789012345678', que: 'IPHONE 17 256GB NEGRO', bodega: 'Bodega Uno', fecha: '2026-12-18' }],
    ventas: [venta(1)]
  };
  hojas.nuevos[0].bodega = env.filas('bodegas')[0].nombre;
  Object.values(cargar(env, hojas)).forEach((h) => assert.deepEqual([h.id, h.problemas], [h.id, []]));
  // una venta más del mismo día va en su propia factura; el flete se pagó; hubo otro pago igual; el equipo ya tiene costo
  hojas.ventas.push(venta(2));
  hojas.pagos[1] = { fila: 7, pedido: 'P-1', que: 'Flete', pagado: 'Pagado', fecha: '2026-12-19', usdt: 40, tasa: 3700, desde: 'Wallet USDT' };
  hojas.pagos.push({ ...hojas.pagos[0], fila: 8 });
  hojas.nuevos[0].costo_cop = 3000000;
  const r = cargar(env, hojas);
  Object.values(r).forEach((h) => assert.deepEqual([h.id, h.problemas], [h.id, []]));
  assert.deepEqual(r.pagos.cambios.map((x) => x.detalle.replace(/\$ /g, '$')), ['pago del flete: 40 USDT a $3.700', 'pago de 300 USDT a $3.500']);
  assert.match(r.nuevos.cambios[0].detalle, /costo \$ ?3\.000\.000/);
  assert.deepEqual(env.filas('ventas').map((v) => v.total_cop), [1500000, 3000000]);
  assert.deepEqual([env.filas('pagos_proveedor').length, env.filas('cuentas_por_pagar').filter((x) => x.concepto === 'flete').length], [3, 1]);
  // abono o precio distintos de la app, y un pedido que cambió: se dice
  hojas.ventas[0].abono = 200000; hojas.ventas[0].medio = 'Efectivo'; hojas.ventas[1].precio = 2900000; hojas.pedidos[0].cantidad = 3;
  const s = cargar(env, hojas);
  assert.match(s.ventas.problemas.map((x) => x.motivo).join(' '), /ya está en la factura \S+ a \$ ?3\.000\.000/);
  assert.match(s.pedidos.problemas[0].motivo, /no dice lo mismo que la fila 6/);
  hojas.ventas[1].precio = 3000000;
  assert.match(cargar(env, hojas).ventas.problemas[0].motivo, /lleva pagado \$ ?0\. El abono que falta/);
  // lo que se anula en la app no vuelve por subir el mismo archivo
  const n = env.filas('ventas').length;
  env.ok('anularVenta', { id: env.filas('ventas')[1].id, motivo: 'se devolvió' });
  cargar(env, { ventas: [venta(2)] });
  assert.equal(env.filas('ventas').length, n);
});

// ---------- Como lo llena una persona con prisa ----------

/** Dos facturas viejas y una entrega en consignación, con el saldo y el abono que ya traen. */
function conDeuda(env) {
  env.sembrar('ventas', [1, 2].map((n) => ({ id: 'VE-00000' + n, fecha: '2026-11-02', cliente_id: 'TE-000001', tipo: 'credito', total_cop: n * 5000000, saldo: n * 5000000, estado: 'abierta', numero: '90' + n, origen_migracion: 'x' })));
  env.fijarParametro('contador_VE', 2);
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  env.fijarParametro('contador_BO', 3);
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-01', tercero_id: 'TE-000004', equipo_id: 'EQ-000003', precio_pactado: 3200000, estado: 'en_consignacion', abonado_migrado: 1000000 }]);
  env.fijarParametro('contador_CO', 1);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { estado: 'consignado', bodega_id: 'BO-000003' }));
  return env;
}
const motivos = (h) => h.problemas.map((p) => p.motivo).join('\n');

test('números, fechas y meses como los escribe la gente; lo que no se entiende no es cero', () => {
  const c = base().ctx;
  [[3500000, 3500000], ['$ 3.500.000', 3500000], ["3'500.000", 3500000], ['3’500,000', 3500000], ["1'234.567,50", 1234567.5], ['3500.000', 3500000], [1234.567, 1234.567], ['3,500,000', 3500000], [' 3.500.000 pesos ', 3500000], ['COP 3.500.000', 3500000], ['600 usdt', 600], ['30 días', 30], ['5 %', 5], ['2 und', 2], ['0', 0], ['12.500,50', 12500.5]]
    .forEach(([v, n]) => assert.equal(c.cargaNumero_(v, 'x'), n, String(v)));
  ['igual', 'ok', '3,5 millones', 'debe 2.000.000', 'no debe', '1/2', '-', 'x'].forEach((v) => assert.throws(() => c.cargaNumero_(v, 'el saldo'), (e) => e.message.includes('No entiendo el saldo: dice "' + v + '"'), v));
  [['2026-12-15', '2026-12-15'], ['15/12/2026', '2026-12-15'], ['15-12-26', '2026-12-15'], ['15.12.2026', '2026-12-15'], ['15 de diciembre de 2026', '2026-12-15'], ['15-dic-2026', '2026-12-15'], ['15 dic', '2026-12-15'], ['28 dic', '2025-12-28'], ['5 de noviembre', '2026-11-05'], ['', '']]
    .forEach(([v, f]) => assert.equal(c.cargaFecha_(v), f, v));
  ['31/02/2026', '12/15/2026', '15/12', 'ayer', 46371, '2026-02-31', '0/12/2026'].forEach((v) => assert.throws(() => c.cargaFecha_(v, 'de la factura'), /No entiendo la fecha de la factura: dice ".+"\. Escríbala con el día primero, así: 15\/12\/2026\./, String(v)));
  [['noviembre 2026', '2026-11'], ['nov-26', '2026-11'], ['11/26', '2026-11'], ['11/2026', '2026-11'], ['noviembre', '2026-11'], ['30 de noviembre', '2026-11'], ['noviembre 25', '2025-11'], ['2026-11-30', '2026-11']]
    .forEach(([v, m]) => assert.equal(c.cargaMes_(v), m, v));
  assert.throws(() => c.cargaMes_('ninguno'), /noviembre 2026/);
});

test('un texto donde va un número no deja la deuda en cero, y se dice en qué fila', () => {
  const env = conDeuda(base());
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO UNO', acreedor_id: 'TE-000002', capital: 100000000, tasa_mensual: 0.04, saldo_capital: 100000000 }]);
  env.fijarParametro('contador_PS', 1);
  const r = cargar(env, {
    facturas: [{ fila: 5, id: 'VE-000001', que: '901', saldo: 'igual' }, { fila: 6, id: 'VE-000002', que: '902', saldo: '3,5 millones' }],
    consignaciones: [{ fila: 5, id: 'CO-000001', pagado: 'ok' }],
    ventas: [{ fila: 6, fecha: '2026-12-18', cliente: 'Cliente Uno', imei: '350000000000001', precio: 1200000, forma: 'Crédito', abono: 'la mitad', medio: 'Efectivo' }],
    negocio: [{ fila: 22, clave: 'prestamo_capital', valor: 'todo' }]
  });
  assert.deepEqual(Object.values(r).map((h) => [h.id, h.cambios.length, h.problemas.map((p) => p.fila)]), [['negocio', 0, ['22']], ['consignaciones', 0, [5]], ['facturas', 0, [5, 6]], ['ventas', 0, ['6']]].map(([i, n, f]) => [i, n, i === 'negocio' ? r.negocio.problemas.map((p) => p.fila) : f]));
  assert.match(motivos(r.facturas), /No entiendo el saldo de hoy: dice "igual"\. Escriba solo el número \(0 si ya la pagó\) o deje la celda vacía si no cambió\./);
  assert.match(motivos(r.ventas), /No entiendo el abono de la fila 6: dice "la mitad"/);
  assert.deepEqual([env.filas('ventas').map((v) => v.saldo), env.filas('consignaciones')[0].abonado_migrado, env.filas('prestamos')[0].saldo_capital, env.filas('abonos').length], [[5000000, 10000000], 1000000, 100000000, 0]);
});

test('sin los ceros o en la otra moneda: se pide el valor completo', () => {
  const env = conDeuda(base([1000000, 0, 3000000]));
  const r = cargar(env, {
    cuentas: [{ fila: 6, nombre: 'Bancolombia', saldo: '18,5', fecha: '2026-12-16' }],
    clientes: [{ fila: 5, id: 'TE-000001', margen_cop: 80 }],
    pedidos: [{ fila: 6, pedido: 'P-1', proveedor: 'Proveedor Uno', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 1, valor_usdt: '1.950.000' }],
    equipos: [{ fila: 5, id: 'EQ-000001', costo_cop: '1.8' }, { fila: 6, id: 'EQ-000002', costo_usdt: 1800000, tasa: 3600 }],
    facturas: [{ fila: 5, id: 'VE-000001', saldo: 3.5 }, { fila: 6, id: 'VE-000002', saldo: '4.350' }],
    ventas: [{ fila: 6, fecha: '2026-12-18', cliente: 'Cliente Uno', imei: '350000000000001', precio: 3.2, forma: 'Crédito' }]
  });
  Object.values(r).forEach((h) => assert.equal(h.cambios.length, 0, h.id));
  assert.match(motivos(r.facturas), /Revise el saldo de hoy: \$ ?4 es muy poco\. Escríbalo completo, con todos los ceros\. Si de verdad es ese, hágalo en la app\.\nRevise el saldo de hoy: \$ ?4\.350 es muy poco/);
  assert.match(motivos(r.equipos), /Revise el costo: \$ ?2 es muy poco[\s\S]*1\.800\.000 USDT es demasiado\. ¿Lo escribió en pesos\? Aquí va en USDT\./);
  assert.match(motivos(r.pedidos), /Revise el valor de cada uno: 1\.950\.000 USDT es demasiado/);
  assert.match(motivos(r.ventas), /Revise el precio de la fila 6: \$ ?3 es muy poco/);
  assert.match(motivos(r.clientes), /\$ ?80 por equipo es muy poco/);
  assert.match(motivos(r.cuentas), /Revise el saldo: \$ ?19 es muy poco/);
});

test('las respuestas de lista escritas con otras palabras: se entienden o se dice que no', () => {
  const env = conDeuda(base([1000000, 2000000, 3000000]));
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { estado: 'reparacion' }));
  const est = (id) => env.filas('equipos').find((e) => e.id === id).estado, donde = (id, v) => cargar(env, { equipos: [{ fila: 5, id, donde: v }] }).equipos;
  donde('EQ-000001', 'en la bodega'); assert.equal(est('EQ-000001'), 'disponible');
  donde('EQ-000001', 'servicio tecnico'); assert.equal(est('EQ-000001'), 'reparacion');
  donde('EQ-000001', 'Disponible para vender'); assert.equal(est('EQ-000001'), 'disponible');
  ['Norte', 'no está disponible', 'en bodega o en servicio'].forEach((v) => assert.match(motivos(donde('EQ-000002', v)), /No entiendo dónde está hoy/, v));
  const paso = (v, x) => cargar(env, { consignaciones: [{ fila: 5, id: 'CO-000001', paso: v, ...x }] }).consignaciones;
  assert.match(motivos(paso('no lo ha vendido')), /No entiendo qué pasó: dice "no lo ha vendido"\. Escriba "Sigue con él", "Lo vendió" o "Lo devolvió"\./);
  assert.equal(paso('lo tiene', { pagado: 1500000 }).cambios[0].detalle.replace(/\$ /g, '$'), 'ha pagado $1.500.000 · sigue en consignación');
  assert.match(motivos(paso('lo tiene', { pagado: 5000000 })), /es más que el precio del equipo/);
  assert.match(paso('vendido', { fecha: '15/12/2026' }).cambios[0].detalle, /vendido el 15-dic-2026 en la factura \S+, debe \$ ?1\.700\.000/);
  // ¿ya se pagó?
  cargar(env, { pedidos: [{ fila: 5, pedido: 'P-1', proveedor: 'PROVEEDOR UNO', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 700 }] });
  const pago = (pagado, usdt) => cargar(env, { pagos: [{ fila: 5, pedido: 'P-1', que: 'flete', pagado, usdt, tasa: 3700, desde: 'Efectivo' }] }, false).pagos;
  ['Pagado', 'sí', 'ya lo pagué', 'Pagado en noviembre', 'x', ''].forEach((v, i) => assert.match(pago(v, 10 + i).cambios[0].detalle, /, pagado a/, v));
  ['Falta por pagar', 'por pagar', 'todavía no', 'pendiente', 'lo debo'].forEach((v, i) => assert.match(pago(v, 10 + i).cambios[0].detalle, /, por pagar$/, v));
  ['la mitad', '?', 'mañana'].forEach((v) => assert.match(motivos(pago(v, 10)), /No entiendo si ya se pagó: dice ".+"\. Escriba "Pagado" o "Falta por pagar"\./, v));
});

test('una entrega que ya se cerró en la app: si el archivo dice otra cosa, se dice', () => {
  const env = conDeuda(base()), una = (x) => cargar(env, { consignaciones: [{ fila: 5, id: 'CO-000001', ...x }] }).consignaciones;
  env.ok('venderConsignacion', { ids: ['CO-000001'], tipo: 'credito', pagos: [] });
  assert.match(motivos(una({ paso: 'Lo devolvió' })), /ya está vendido, en la factura \S+\. Si lo devolvió/);
  assert.match(motivos(una({ paso: 'Lo vendió', pagado: 2000000 })), /lleva pagado \$ ?1\.000\.000\. El abono que falta regístrelo en Cartera/);
  assert.deepEqual(una({ paso: 'Lo vendió', pagado: 1000000 }).problemas, []);
  assert.equal(env.filas('ventas').length, 3);
  // la que volvió: si el archivo dice que pagó más, esa plata no está en ninguna parte
  const otro = conDeuda(base()), volvio = (x) => cargar(otro, { consignaciones: [{ fila: 5, id: 'CO-000001', ...x }] }).consignaciones;
  otro.ok('devolverConsignacion', { ids: ['CO-000001'] });
  assert.match(motivos(volvio({ paso: 'Lo devolvió', pagado: 2000000 })), /ya volvió al inventario, con \$1\.000\.000 que había pagado\. Lo que falta regístrelo en Cartera/);
  assert.deepEqual(volvio({ paso: 'Lo devolvió', pagado: 1000000 }).problemas, []);
  // una entrega vieja sin estado está abierta, como en el resto de la app
  const vieja = conDeuda(base()); vieja.lock((c) => c.actualizar_('consignaciones', c.buscar_('consignaciones', 'id', 'CO-000001'), { estado: '' }));
  assert.deepEqual(vieja.ok('datosPlantilla', {}).hojas.consignaciones.map((c) => c.id), ['CO-000001']);
  assert.match(cargar(vieja, { consignaciones: [{ fila: 5, id: 'CO-000001', paso: 'Lo vendió' }] }).consignaciones.cambios[0].detalle, /^vendido el .*, debe \$2\.200\.000$/);
  // la cerró este archivo y después lo corrigen aquí: en la app sigue como entró
  const fila = { fila: 5, id: 'CO-000001', paso: 'Lo vendió', pagado: 1500000, fecha: '15/12/2026' };
  const cambia = (x, y) => { const e = conDeuda(base()), h = (z) => cargar(e, { consignaciones: [{ ...fila, ...z }] }).consignaciones; assert.deepEqual(h(x).problemas, []); assert.equal(h(x).iguales, 1); return motivos(h({ ...x, ...y })); };
  assert.match(cambia({}, { paso: 'Sigue con él' }), /ya está vendido, en la factura 0001\. Si sigue con él, abra esa factura, toque "Devolver" y entrégueselo otra vez/);
  assert.match(cambia({}, { pagado: 1200000 }), /con \$1\.500\.000 pagados\. Si pagó menos, corrija ese abono en la app/);
  assert.match(cambia({}, { fecha: '16/12/2026' }), /en la factura 0001, del 15-dic-2026\. Si la fecha es otra, corríjala en esa factura/);
  assert.match(cambia({ paso: 'Lo devolvió' }, { paso: 'Sigue con él' }), /ya volvió al inventario\. Si sigue con él, entrégueselo otra vez en Cartera/);
  assert.equal(cambia({}, { pagado: '1.500.000', fecha: '2026-12-15' }), '', 'lo mismo escrito de otra manera');
  const antes = conDeuda(base()); antes.ok('venderConsignacion', { ids: ['CO-000001'], tipo: 'credito', pagos: [] });
  assert.deepEqual(cargar(antes, { consignaciones: [{ ...fila, paso: 'Sigue con él', pagado: 500000 }] }).consignaciones.problemas, [], 'un archivo hecho antes de que la app la cerrara no es una corrección');
});

test('dos filas de lo mismo no impiden guardar, y dos clientes que se señalan entre sí se unen una vez', () => {
  const env = base([0, 2000000, 3000000]);
  const hojas = {
    cuentas: [{ fila: 6, nombre: 'Nequi', saldo: 100000, fecha: '2026-12-18' }, { fila: 7, nombre: 'nequi ', gmf: 'Sí' }],
    clientes: [
      { fila: 5, id: 'TE-000001', telefono: '300 111 2233', igual_a: 'cliente dos' }, { fila: 6, id: 'TE-000004', telefono: '3001112233', igual_a: 'CLIENTE UNO' },
      { fila: 9, nombre: 'Cliente Nuevo', telefono: '3001112244' }, { fila: 10, nombre: 'CLIENTE  NUEVO', ciudad: 'Cali' }
    ],
    equipos: [{ fila: 5, id: 'EQ-000001', costo_cop: 1500000 }, { fila: 6, id: 'EQ-000001', costo_cop: 1600000 }]
  };
  const vista = cargar(env, hojas, false), hecho = cargar(env, hojas);
  assert.deepEqual(hecho, vista, 'lo que se vio es lo que se guardó');
  Object.values(hecho).forEach((h) => assert.deepEqual([h.id, h.problemas], [h.id, []]));
  const nuevos = env.filas('terceros').filter((t) => t.nombre === 'CLIENTE NUEVO');
  assert.deepEqual(nuevos.map((t) => [t.telefono_whatsapp, t.ciudad].map(String)), [['573001112244', 'Cali']]);
  assert.deepEqual(['TE-000001', 'TE-000004'].filter((id) => String(ter(env, id).activo).toLowerCase() === 'true').length, 1);
  assert.equal(env.filas('cuentas').filter((c) => /nequi/i.test(c.nombre)).length, 1);
  assert.equal(env.filas('equipos')[0].costo_total, 1600000);
  Object.values(cargar(env, hojas)).forEach((h) => assert.deepEqual([h.id, h.cambios, h.problemas], [h.id, [], []], 'el archivo otra vez'));
  const porCodigo = cargar(base(), { clientes: [{ fila: 5, id: 'TE-000001', igual_a: 'TE-000004' }, { fila: 6, id: 'TE-000004', igual_a: 'te-000001' }] }).clientes;
  assert.deepEqual([porCodigo.cambios.map((c) => c.detalle), porCodigo.problemas, porCodigo.iguales], [['se une con CLIENTE DOS'], [], 1], 'también si escriben el código');
});

test('un anticipo es plata de la mercancía, no otro costo del pedido', () => {
  const env = base();
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', 'Wallet USDT'), { saldo_inicial: 5000, fecha_saldo: '2026-10-01', tasa_inicial: 3500 }));
  const pago = (fila, que, usdt) => ({ fila, pedido: 'P-1', que, pagado: 'Pagado', fecha: '2026-12-15', usdt, tasa: 3500, desde: 'wallet usdt' });
  const r = cargar(env, {
    pedidos: [{ fila: 6, pedido: 'P-1', proveedor: 'Proveedor Uno', fecha: '2026-12-01', equipo: 'IPHONE 17 256GB NEGRO', cantidad: '2 und', valor_usdt: '500 usdt' }],
    pagos: [pago(6, 'Anticipo', 300), pago(7, 'abono', 200), pago(8, 'Segundo pago', 100), pago(9, 'Aduana', 50)]
  });
  assert.deepEqual(r.pagos.problemas, []);
  assert.deepEqual(env.filas('cuentas_por_pagar').map((d) => [d.concepto, d.valor, d.saldo]), [['mercancia', 1000, 400], ['aduana', 50, 0]]);
  assert.match(motivos(cargar(env, { pagos: [{ fila: 10, pedido: 'P-1', que: 'Flete', usdt: 40 }] }).pagos), /¿Ya se pagó\?.*"Pagado" o "Falta por pagar"/);
  // al revés: un costo del pedido que nombra los equipos o el pago no baja lo que se le debe al proveedor
  const que = (v) => { const h = cargar(env, { pagos: [pago(20, v, 10)] }, false).pagos; return motivos(h) || h.cambios[0].detalle; };
  ['Seguro del pedido', 'Pago de comisión', 'empaque de los equipos', 'gestión de compra', '50%'].forEach((v) => assert.match(que(v), /No entiendo qué es: dice ".+"\. Si es plata de los equipos, escriba "Mercancía"; si es otro costo del pedido, escriba solo su nombre/, v));
  ['cuota 1', 'anticipo 50%', 'Saldo del pedido P-1', '2do pago al proveedor', ''].forEach((v) => assert.match(que(v), /^pago de 10 USDT/, v));
  assert.deepEqual(['Seguro', 'Otro', 'comisión', 'pago del flete'].map((v) => que(v).split(' de ')[0]), ['seguro', 'otro', 'comision', 'flete']);
  cargar(env, { pedidos: [{ fila: 7, pedido: 'A', proveedor: 'Proveedor Uno', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 500 }] });
  assert.match(cargar(env, { pagos: [{ ...pago(21, 'anticipo a', 10), pedido: 'A' }] }, false).pagos.cambios[0].detalle, /^pago de 10 USDT/, 'un pedido con nombre de una letra');
});

test('una fila con el código de otra no cambia la factura ni el equipo equivocado', () => {
  const env = conDeuda(base());
  const r = cargar(env, {
    facturas: [{ fila: 5, id: 'VE-000001', que: '902', saldo: 0 }, { fila: 6, id: 'VE-000002', que: 902, saldo: 9000000 }],
    equipos: [{ fila: 5, id: 'EQ-000001', imei: '350000000000002', costo_cop: 1500000 }, { fila: 6, id: 'EQ-000002', imei: 350000000000002, costo_cop: 1700000 }],
    consignaciones: [{ fila: 5, id: 'CO-000001', imei: '350000000000001', paso: 'Lo devolvió' }]
  });
  assert.deepEqual([r.facturas, r.equipos, r.consignaciones].map((h) => [h.problemas.map((p) => p.fila), h.cambios.map((c) => c.fila)]), [[[5], [6]], [[5], [6]], [[5], []]]);
  assert.match(motivos(r.facturas), /Esta fila quedó cruzada: dice factura 902, pero su código es de 901\./);
  assert.deepEqual([env.filas('ventas').map((v) => v.saldo), env.filas('equipos').map((e) => [e.costo_total, e.estado])], [[5000000, 9000000], [[1000000, 'disponible'], [1700000, 'disponible'], [3000000, 'consignado']]]);
});

test('ventas: el mismo día escrito de dos formas es una factura, y se dice lo que falta', () => {
  const env = base();
  const v = (fila, n, x) => ({ fila, fecha: '18/12/2026', cliente: 'Cliente Uno', imei: '35000000000000' + n, precio: 1500000, forma: 'crédito', ...x });
  const r = cargar(env, { ventas: [v(6, 1, { abono: 4000000, medio: 'efectivo' }), v(7, 2, { fecha: '2026-12-18', forma: 'Credito' }), v(8, 3, { cliente: '' }), v(9, 3, { forma: 'Efectivo' }), v(10, 3, { forma: 'Contado' }), v(11, 3, { fecha: '' })] }).ventas;
  assert.equal(env.filas('ventas').length, 1);
  assert.equal(r.cambios[0].detalle.replace(/\$ /g, '$').replace(/factura \S+/, 'factura N'), 'factura N del 18-dic-2026 por $3.000.000, pagada; $1.000.000 quedan para sus otras facturas o a favor · revise el precio de la fila 7: queda por debajo de la ganancia protegida', 'el equipo de la fila 7 costó más');
  assert.deepEqual(r.problemas.map((p) => p.motivo.slice(0, 48)), ['Falta el cliente. Escríbalo en todas las filas, ', 'No entiendo la forma de pago: dice "Efectivo". E', 'Diga en "Medio de pago" por dónde pagó la fila 1', 'Falta la fecha de la venta. Escríbala en todas l']);
});

test('equipos nuevos: batería en %, IMEI corto, producto y proveedor que la app no tenía', () => {
  const env = base();
  const n = (fila, imei, x) => ({ fila, imei, que: 'iPhone 17 256 GB negro', bodega: 'uno', procedencia: 'Usado', costo_cop: 2000000, ...x });
  const r = cargar(env, {
    clientes: [{ fila: 8, nombre: 'Proveedor Dos' }],
    nuevos: [n(6, '356789012345672', { bateria: 0.85, proveedor: 'proveedor dos' }), n(7, '35678901234567'), n(8, 'C02XK0AAJG5H', { que: 'iPhone 19 256 GB azul' }), n(9, '356789012345679', { bateria: 'buena' }), n(10, '356789012345679', { que: '' }),
      n(11, '356789012345671', { que: 'iPhone 19 Pro 512 GB' })]
  });
  const eq = (i) => env.filas('equipos').find((e) => String(e.imei) === i || e.serie === i), det = r.nuevos.cambios.map((c) => c.detalle);
  assert.deepEqual([eq('356789012345672').bateria_pct, eq('356789012345672').producto_id], [85, 'PR-000001'], '"256 GB" es el mismo "256GB"');
  assert.doesNotMatch(det[0], /producto nuevo|revise/);
  assert.match(det[1], /revise el IMEI \d{14}: tiene 14 números y lo normal son 15/);
  assert.match(det[2], /producto nuevo en el catálogo: IPHONE 19 256GB AZUL/);
  assert.match(det[3], /revise el IMEI \d{15}: parece tener un número mal copiado · producto nuevo en el catálogo: IPHONE 19 PRO 512GB/);
  const p = env.filas('productos').find((x) => x.id === eq('356789012345671').producto_id);
  assert.deepEqual([p.modelo, p.capacidad, p.categoria], ['IPHONE 19 PRO', '512GB', 'iPhone'], 'la capacidad va aparte, para que se agrupe con los de su modelo');
  assert.deepEqual(r.nuevos.problemas.map((p) => p.motivo), ['No entiendo la batería: dice "buena". Escriba solo el número.', 'Diga qué equipo es.']);
  assert.equal(env.filas('terceros').find((t) => t.nombre === 'PROVEEDOR DOS').tipo, 'cliente,proveedor');
});

test('filas a medias: lo que falta se pide, no se calla', () => {
  const env = conDeuda(base([0, 2000000, 3000000]));
  const pedido = { fila: 6, pedido: 'P-1', proveedor: 'Proveedor Uno', fecha: '2026-12-01', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 500, llegaron: 0 };
  cargar(env, { pedidos: [pedido] });
  const r = cargar(env, {
    cuentas: [{ fila: 6, nombre: 'Bancolombia', fecha: '2026-12-16' }, { fila: 8, nombre: 'Wallet USDT', tasa: 3500 }],
    equipos: [{ fila: 5, id: 'EQ-000001', tasa: 3500 }],
    consignaciones: [{ fila: 5, id: 'CO-000001', fecha: '2026-12-16' }],
    pedidos: [{ ...pedido, llegaron: 2 }],
    pagos: [{ fila: 6, pedido: 'P-1', que: 'Mercancía', pagado: 'Pagado', fecha: '2026-12-16', usdt: 100, tasa: 3500 }]
  });
  Object.values(r).forEach((h) => assert.equal(h.cambios.length, 0, h.id));
  assert.match(motivos(r.cuentas), /^Falta el saldo[^\n]*\nFalta el saldo/);
  assert.match(motivos(r.equipos), /falta el costo en USDT/);
  assert.match(motivos(r.consignaciones), /falta decir en "¿Qué pasó\?"/);
  assert.match(motivos(r.pedidos), /Dice que llegaron 2 y en la app hay 0 recibidos/);
  assert.match(motivos(r.pagos), /desde qué cuenta/);
  // si los que llegaron van en la otra hoja, no hay nada que decir
  const nuevo = (fila, imei) => ({ fila, imei, que: 'IPHONE 17 256GB NEGRO', bodega: 'uno', pedido: 'P-1' });
  const s = cargar(env, { pedidos: [{ ...pedido, llegaron: 2 }], nuevos: [nuevo(6, '356789012345678'), nuevo(7, '356789012345679')] });
  assert.deepEqual([s.pedidos.problemas, s.nuevos.cambios.length], [[], 2]);
});

test('clientes: plazo y márgenes con texto, y el préstamo de un mes que no ha terminado', () => {
  const env = base();
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO UNO', acreedor_id: 'TE-000002', capital: 100000000, tasa_mensual: 0.04, saldo_capital: 100000000 }]);
  env.fijarParametro('contador_PS', 1);
  const r = cargar(env, {
    clientes: [{ fila: 5, id: 'TE-000001', plazo: '30 días', margen_pct: '7,5%' }, { fila: 6, id: 'TE-000004', plazo: 'un mes' }, { fila: 7, id: 'TE-000003', margen_cop: '5%' }, { fila: 8, id: 'TE-000002', plazo: 0 }],
    negocio: [{ fila: 21, clave: 'prestamo_mes', valor: 'diciembre 2026' }]
  });
  assert.deepEqual([ter(env, 'TE-000001').plazo_dias, ter(env, 'TE-000001').margen_tipo, ter(env, 'TE-000001').margen_valor], [30, 'pct', 7.5]);
  assert.deepEqual(r.clientes.problemas.map((p) => [p.fila, p.motivo.split('.')[0]]), [[6, 'No entiendo el plazo: dice "un mes"'], [7, 'Ese margen está en %: escríbalo en la columna "Margen %"'], [8, 'El plazo debe ser de 1 día o más']]);
  assert.match(motivos(r.negocio), /Ese mes todavía no ha terminado\. Escriba el último mes que ya terminó/);
  assert.equal(env.filas('prestamos')[0].fecha_inicio, '');
});

test('si el saldo se corrigió a mano en la hoja, ponerle fecha a la factura no lo devuelve', () => {
  const env = conDeuda(base());
  const h = env.hoja('ventas'), fila = h.datos.findIndex((r) => r && r[0] === 'VE-000001');
  h.datos[fila][h.datos[0].indexOf('saldo')] = 2000000;
  assert.deepEqual(cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', fecha: '5/11/2026' }] }).facturas.problemas, []);
  assert.deepEqual([env.filas('ventas')[0].saldo, String(env.filas('ventas')[0].fecha).slice(0, 10)], [2000000, '2026-11-05']);
  assert.match(cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', saldo: 1500000 }] }).facturas.cambios[0].detalle, /debe \$ ?1\.500\.000 \(antes \$ ?2\.000\.000\)/);
});

test('filas sin código (la suma de abajo o una que agregaron): dicen qué son y dónde va lo nuevo, sin textos raros', () => {
  const env = base();
  const r = cargar(env, {
    facturas: [{ fila: 70, saldo: 5000000 }, { fila: 71, que: 'TOTAL', saldo: 5000000 }], equipos: [{ fila: 80, costo_usdt: 900 }], consignaciones: [{ fila: 30, pagado: 400000 }],
    gastos: [{ fila: 40, categoria: 'Otros operativos' }], ventas: [{ fila: 12, precio: 9000000 }], pagos: [{ fila: 9, usdt: 1000 }]
  });
  assert.deepEqual(r.facturas.problemas.map((p) => [p.fila, p.que]), [[70, ''], [71, 'Factura TOTAL']]);
  assert.match(motivos(r.facturas), /Si es una suma, no pasa nada\. Una factura nueva va en la hoja "Facturas nuevas"\./);
  assert.match(motivos(r.equipos), /va en la hoja "Equipos nuevos"/);
  assert.match(motivos(r.consignaciones), /Una entrega nueva va en la hoja "Consignación nueva"\./);
  assert.match(motivos(r.gastos), /Un gasto nuevo va en la hoja "Gastos nuevos"\./);
  assert.deepEqual([r.ventas.problemas[0].que, r.pagos.problemas[0].que], ['1 equipo', 'Pedido (sin nombre) · pago']);
  assert.match(motivos(r.pagos), /^Falta el nombre del pedido\./);
  assert.doesNotMatch(JSON.stringify(r), /undefined|null/);
});

test('un equipo en consignación sale en dos hojas: lo que pasó se dice en una, la otra no choca y su costo no se pierde', () => {
  const dos = (donde, paso) => {
    const env = conDeuda(base([1000000, 2000000, '']));
    const r = cargar(env, { equipos: [{ fila: 9, id: 'EQ-000003', que: 'IPHONE 17', donde, costo_cop: 2500000 }], consignaciones: paso ? [{ fila: 5, id: 'CO-000001', que: 'IPHONE 17', paso, fecha: '15/12/2026' }] : [] });
    const e = env.filas('equipos').find((x) => x.id === 'EQ-000003'), v = env.filas('ventas').find((x) => x.id === 'VE-000003');
    return [e.estado, Number(e.costo_cop) || 0, v ? v.utilidad : '', motivos(r.equipos)];
  };
  assert.deepEqual(dos('Ya se vendió', 'Lo vendió'), ['vendido', 2500000, 700000, '']);
  assert.deepEqual(dos('En consignación', 'Lo vendió'), ['vendido', 2500000, 700000, '']);
  assert.deepEqual(dos('Disponible en bodega', 'Lo devolvió'), ['disponible', 2500000, '', '']);
  assert.deepEqual(dos('En servicio técnico', 'Lo devolvió'), ['reparacion', 2500000, '', '']);
  assert.deepEqual(dos('En consignación', 'Sigue con él'), ['consignado', 2500000, '', '']);
  assert.match(dos('Ya se vendió', '')[3], /entregado en consignación\. Dígalo en la hoja Consignación \("Lo vendió"\)/);
  assert.match(dos('En servicio técnico', 'Sigue con él')[3], /Dígalo en la hoja Consignación \("Lo devolvió"\)/);
  assert.match(dos('Disponible en bodega', 'Lo vendió')[3], /escriba lo mismo en las dos hojas/);
});

test('lo que en la app cambió de nombre o se unió no entra otra vez como nuevo', () => {
  const env = base(), cu = { cuentas: [{ fila: 5, nombre: 'Daviplata', tipo: 'Banco', moneda: 'Pesos', saldo: 750000, fecha: '1/12/2026' }] };
  cargar(env, cu);
  env.ok('guardarCuenta', { id: env.cuenta('Daviplata'), nombre: 'Daviplata ahorros' });
  const n = env.filas('cuentas').length, igual = cargar(env, cu).cuentas;
  assert.deepEqual([igual.cambios, igual.problemas, igual.iguales, env.filas('cuentas').length], [[], [], 1, n], 'el mismo archivo no crea otra cuenta con su saldo');
  const r = cargar(env, { cuentas: [{ ...cu.cuentas[0], saldo: 800000 }] }).cuentas;
  assert.match(r.cambios[0].detalle, /en la app se llama Daviplata ahorros · saldo \$800\.000 al empezar el 1-dic-2026 \(antes \$750\.000 al empezar el 1-dic-2026\)/);
  assert.deepEqual([env.saldo('Daviplata ahorros'), env.filas('cuentas').length], [800000, n]);
  // si el archivo trae también el nombre de hoy, el de antes es otra cuenta
  assert.match(cargar(env, { cuentas: [{ fila: 5, nombre: 'Daviplata ahorros' }, { fila: 6, nombre: 'Daviplata', tipo: 'Banco', moneda: 'Pesos' }] }).cuentas.cambios[0].detalle, /nueva/);

  // un cliente nuevo que se completa en otra subida, y que en la app ya tiene otro nombre
  const cl = { fila: 70, nombre: 'CLIENTE NUEVO', ciudad: 'Cali' }; cargar(env, { clientes: [cl] });
  assert.deepEqual(cargar(env, { clientes: [{ ...cl, telefono: '3001112233' }] }).clientes.problemas, []);
  const id = env.filas('terceros').find((t) => t.nombre === 'CLIENTE NUEVO').id;
  env.ok('guardarTercero', { id, nombre: 'CLIENTE NUEVO SAS' });
  assert.deepEqual(cargar(env, { clientes: [{ ...cl, telefono: '3001112233', plazo: 20 }] }).clientes.problemas, []);
  assert.deepEqual([ter(env, id).nombre, String(ter(env, id).telefono_whatsapp), Number(ter(env, id).plazo_dias)], ['CLIENTE NUEVO SAS', '573001112233', 20]);
  assert.match(cargar(env, { ventas: [{ fila: 9, fecha: '15/12/2026', cliente: 'CLIENTE NUEVO', imei: '350000000000001', precio: 1500000, forma: 'Crédito' }] }).ventas.cambios[0].detalle, /^a nombre de CLIENTE NUEVO SAS · factura/);
  env.ok('unirTerceros', { id: 'TE-000001', repetidos: ['TE-000004'], confirmar_unir: true });
  const u = cargar(env, { ventas: [{ fila: 10, fecha: '15/12/2026', cliente: 'CLIENTE DOS', imei: '350000000000002', precio: 1600000, forma: 'Crédito' }] }).ventas;
  assert.deepEqual([u.problemas, env.filas('ventas').slice(-1)[0].cliente_id], [[], 'TE-000001'], 'el que se unió con otro');
  assert.match(motivos(cargar(env, { ventas: [{ fila: 11, fecha: '15/12/2026', cliente: 'NADIE', imei: '350000000000003', precio: 1, forma: 'Crédito' }] }).ventas), /No encuentro el cliente "NADIE"/);

  // pedido y categoría
  const h = { pedidos: [{ fila: 5, pedido: 'P-101', proveedor: 'PROVEEDOR UNO', fecha: '1/12/2026', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 700 }], pagos: [{ fila: 5, pedido: 'P-101', que: 'flete', pagado: 'Falta por pagar', usdt: 50 }] };
  cargar(env, h); env.ok('guardarPedido', { id: env.filas('pedidos')[0].id, numero: 'P-101 A' });
  h.pagos.push({ fila: 6, pedido: 'P-101', que: 'aduana', pagado: 'Falta por pagar', usdt: 30 }); h.pedidos.push({ ...h.pedidos[0], fila: 6, cantidad: 3 });
  const p = cargar(env, h);
  assert.deepEqual([p.pagos.problemas, p.pagos.cambios.length, env.filas('pedidos').length], [[], 1, 1]);
  assert.match(motivos(p.pedidos), /El pedido P-101 A ya está en la app y no dice lo mismo que la fila 6/);
  const cat = env.ok('guardarCategoria', { nombre: 'Papelería', clase: 'operativo' }).id;
  env.sembrar('gastos', [{ id: 'GA-000001', fecha: '2026-12-01', categoria_id: '', descripcion: 'algo', valor: 50000 }]);
  env.ok('guardarCategoria', { id: cat, nombre: 'Papelería y aseo' });
  assert.deepEqual(cargar(env, { gastos: [{ fila: 5, id: 'GA-000001', categoria: 'papelería' }] }).gastos.problemas, []);
  assert.equal(env.filas('gastos')[0].categoria_id, cat);
});

test('el primer Excel no trae escondido lo que decía: lo que ya venía escrito no devuelve lo que se corrigió en la app', () => {
  const env = base(), de = (t) => ({ id: t.id, nombre: t.nombre, ciudad: t.ciudad, plazo: t.plazo_dias });
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000004'), { ciudad: 'Cali' }));
  const h = { clientes: env.filas('terceros').map((t, i) => ({ fila: i + 5, ...de(t) })), cuentas: env.filas('cuentas').map((c, i) => ({ fila: i + 5, nombre: c.nombre, tipo: c.tipo, moneda: c.moneda, gmf: String(c.gmf).toUpperCase() === 'TRUE' ? 'Sí' : 'No' })) };
  env.ok('guardarTercero', { id: 'TE-000001', nombre: 'CLIENTE UNO SAS', ciudad: 'Cali' });
  env.ok('guardarTercero', { id: 'TE-000001', plazo_dias: 21 });
  env.ok('guardarContactos', { contactos: [{ id: 'TE-000001', documento: '900123456' }, { id: 'TE-000004', ciudad: 'Neiva' }] });
  env.ok('guardarCuenta', { id: env.cuenta('Bancolombia'), nombre: 'Bancolombia ahorros' });
  env.ok('guardarCuenta', { id: env.cuenta('Efectivo'), gmf: true });
  const foto = () => JSON.stringify([env.filas('terceros'), env.filas('cuentas')]), antes = foto(), r = cargar(env, h);
  assert.deepEqual([r.clientes.cambios, r.clientes.problemas, r.cuentas.cambios, r.cuentas.problemas], [[], [], [], []]);
  assert.equal(foto(), antes);
  // lo que la persona sí escribió entra, y solo eso
  h.clientes[0].telefono = '3001112233';
  assert.equal(cargar(env, h).clientes.cambios.length, 1);
  assert.deepEqual([ter(env, 'TE-000001').nombre, Number(ter(env, 'TE-000001').plazo_dias), String(ter(env, 'TE-000001').telefono_whatsapp)], ['CLIENTE UNO SAS', 21, '573001112233']);
});

test('una fila que ya se cargó y luego corrigen no hace otra venta, otro equipo, otro pedido ni otro pago; el aviso se quita cuando la app dice lo mismo', () => {
  const pedido = { fila: 5, pedido: 'P-1', proveedor: 'PROVEEDOR UNO', fecha: '1/12/2026', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 700 };
  const filas = {
    ventas: { fila: 9, fecha: '5/12/2026', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 1500000, forma: 'Crédito' },
    nuevos: { fila: 7, imei: '356000000000099', que: 'IPHONE 17 256GB NEGRO', procedencia: 'Nuevo', bodega: 'BODEGA UNO', fecha: '1/12/2026', costo_cop: 2000000, bateria: 100, proveedor: 'PROVEEDOR UNO' },
    pedidos: pedido, pagos: { fila: 6, pedido: 'P-1', que: 'Mercancía', pagado: 'Pagado', fecha: '3/12/2026', usdt: 400, tasa: 3700, desde: 'Wallet USDT' }
  };
  const vivos = (env) => ['ventas', 'equipos', 'pedidos', 'pagos_proveedor', 'cuentas_por_pagar'].map((t) => env.filas(t).length).join(), ult = (env, t) => env.filas(t).slice(-1)[0];
  const repago = (env, x) => { const p = ult(env, 'pagos_proveedor'); env.ok('anularPagoProveedor', { id: p.id, motivo: 'mal escrito' }); env.ok('pagarProveedor', { cxp_id: p.cxp_id, cuenta_id: p.cuenta_id, monto: 400, tasa: 3700, fecha: '2026-12-03', ...x }); };
  const editar = (x) => (env) => env.ok('editarEquipo', { id: ult(env, 'equipos').id, ...x });
  [
    ['ventas', { fecha: '15/12/2026' }, /del 5-dic-2026\. Si la fecha es otra/, (env) => env.ok('editarVenta', { id: ult(env, 'ventas').id, fecha: '2026-12-15' })],
    ['ventas', { cliente: 'CLIENTE DOS' }, /ya aparece vendido en la factura 0001, a nombre de CLIENTE UNO/, (env) => env.ok('editarVenta', { id: ult(env, 'ventas').id, cliente_id: 'TE-000004' })],
    ['ventas', { imei: '350000000000002' }, /le cambió el IMEI \(antes: 350000000000001\)/, null],
    ['nuevos', { imei: '356000000000098' }, /le cambió el IMEI/, editar({ imei: '356000000000098' })],
    ['nuevos', { fecha: '3/12/2026' }, /le cambió la fecha \(antes: 1\/12\/2026\)/, editar({ fecha_ingreso: '2026-12-03' })],
    ['nuevos', { bodega: 'BODEGA DOS' }, /le cambió la bodega/, null], ['nuevos', { proveedor: 'SOCIO UNO' }, /le cambió el proveedor/, null], ['nuevos', { procedencia: 'Usado' }, /si es nuevo o usado/, null],
    ['pedidos', { pedido: 'P-01' }, /le cambió el pedido \(antes: P-1\)/, (env) => env.ok('guardarPedido', { id: ult(env, 'pedidos').id, numero: 'P-01' })],
    ['pedidos', { fecha: '2/12/2026' }, /ya está en la app, del 1-dic-2026/, (env) => env.ok('guardarPedido', { id: ult(env, 'pedidos').id, fecha: '2026-12-02' })],
    ['pedidos', { proveedor: 'SOCIO UNO' }, /a nombre de PROVEEDOR UNO/, null],
    ['pagos', { fecha: '4/12/2026' }, /le cambió la fecha/, (env) => repago(env, { fecha: '2026-12-04' })],
    ['pagos', { usdt: 500 }, /le cambió los USDT \(antes: 400\)/, (env) => repago(env, { monto: 500 })],
    ['pagos', { tasa: 3750 }, /le cambió la tasa/, (env) => repago(env, { tasa: 3750 })],
    ['pagos', { desde: 'Efectivo' }, /de dónde salió la plata/, null], ['pagos', { que: 'Flete' }, /le cambió qué es/, null],
    ['pagos', { pagado: 'Falta por pagar' }, /si ya se pagó/, (env) => env.ok('anularPagoProveedor', { id: ult(env, 'pagos_proveedor').id, motivo: 'no era' })]
  ].forEach(([hoja, cambio, dice, enLaApp]) => {
    const env = base(), que = hoja + ' ' + JSON.stringify(cambio); if (hoja === 'pagos') cargar(env, { pedidos: [pedido] });
    assert.deepEqual(cargar(env, { [hoja]: [filas[hoja]] })[hoja].problemas, [], que);
    const antes = vivos(env), fila = { ...filas[hoja], ...cambio }, r = cargar(env, { [hoja]: [fila] })[hoja];
    assert.match(motivos(r), dice, que);
    assert.deepEqual([r.cambios, vivos(env)], [[], antes], que + ': no hace nada más');
    if (enLaApp) { enLaApp(env); const o = cargar(env, { [hoja]: [fila] })[hoja]; assert.deepEqual([o.cambios, o.problemas, o.iguales], [[], [], 1], que + ': ya corregido en la app'); }
    // lo mismo escrito de otra manera, o con una nota, es la misma fila
    const otra = cargar(env, { [hoja]: [{ ...filas[hoja], fecha: filas[hoja].fecha.replace(/(\d+)\/12\/2026/, (x, d) => '2026-12-0' + d), nota: 'x' }] })[hoja];
    assert.deepEqual([otra.cambios, otra.problemas], [[], []], que + ': escrita de otra manera');
  });
  // si la venta se anuló en la app, la fila corregida sí entra; y en una plantilla descargada después, la misma fila es otra
  const env = base(); cargar(env, { ventas: [filas.ventas] }); env.ok('anularVenta', { id: ult(env, 'ventas').id, motivo: 'era otro' });
  assert.equal(cargar(env, { ventas: [{ ...filas.ventas, imei: '350000000000002' }] }).ventas.cambios.length, 1);
  env.reloj('2026-12-21T10:00:00-05:00');
  const nueva = env.ok('cargarDatos', { hojas: { ventas: [{ ...filas.ventas, imei: '350000000000003' }] }, originales: { fecha: '2026-12-21T09:00:00', hojas: {} }, aplicar: true }).hojas[0];
  assert.deepEqual([nueva.cambios.length, nueva.problemas], [1, []]);
});

test('un IMEI que es de otro equipo y un nombre de pedido repetido se dicen', () => {
  const env = base(), v = (equipo) => motivos(cargar(env, { ventas: [{ fila: 9, fecha: '5/12/2026', cliente: 'CLIENTE UNO', imei: '350000000000001', equipo, precio: 1500000, forma: 'Crédito' }] }, false).ventas);
  assert.match(v('iPhone 15 pro 128'), /el IMEI 350000000000001 es de un IPHONE 17 256GB NEGRO y la fila dice "iPhone 15 pro 128"/);
  assert.match(v('IPHONE 17 512GB'), /Revise el IMEI/);
  ['IPHONE 17 256GB NEGRO', 'iphone 17', '17 256', 'Iphone 17 256 gb azul 87%', 'el negro', ''].forEach((x) => assert.equal(v(x), '', x));
  assert.match(motivos(cargar(env, { nuevos: [{ fila: 7, imei: '350000000000001', que: 'IPHONE 16 PRO 256GB', costo_cop: 2000000 }] }).nuevos), /Revise el IMEI/);
  const p = { fila: 5, pedido: '1', proveedor: 'PROVEEDOR UNO', fecha: '1/12/2026', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 700 };
  assert.match(motivos(cargar(env, { pedidos: [p, { ...p, fila: 6, proveedor: 'SOCIO UNO' }] }).pedidos), /Las filas 5 y 6 tienen el mismo nombre de pedido, pero proveedores distintos/);
  assert.match(motivos(cargar(env, { pedidos: [p, { ...p, fila: 6, fecha: '2/12/2026' }] }).pedidos), /fechas distintas/);
  assert.equal(motivos(cargar(env, { pedidos: [p, { ...p, fila: 6, fecha: '2026-12-01', proveedor: '' }] }).pedidos), '');
  assert.match(motivos(cargar(env, { nuevos: [{ fila: 7, imei: '356000000000099', que: 'IPHONE 17 256GB NEGRO', bodega: 'BODEGA UNO', pedido: '1', proveedor: 'SOCIO UNO' }] }).nuevos), /El pedido 1 es de PROVEEDOR UNO y la fila dice SOCIO UNO/);
  // el costo de un equipo de un pedido sale del pedido: uno distinto no se calla
  const suyo = { fila: 7, imei: '356000000000099', que: 'IPHONE 17 256GB NEGRO', bodega: 'BODEGA UNO', pedido: '1' };
  cargar(env, { nuevos: [suyo] });
  assert.match(motivos(cargar(env, { nuevos: [{ ...suyo, costo_usdt: 750 }] }).nuevos), /El costo de ese equipo sale del pedido 1\. Si es otro, cámbielo en Compras/);
  assert.deepEqual(cargar(env, { nuevos: [{ ...suyo, costo_usdt: '700' }] }).nuevos.problemas, []);
});

test('el mismo IMEI en dos filas se dice: callarlo sería un equipo o una venta menos', () => {
  const env = base(), n = (fila, x) => ({ fila, imei: '356000000000099', que: 'IPHONE 17 256GB NEGRO', procedencia: 'Nuevo', bodega: 'BODEGA UNO', costo_cop: 2000000, ...x });
  const r = cargar(env, { nuevos: [n(5), n(6, { imei: '356 000 000 000 099', costo_cop: 2500000, bateria: 87 })] }).nuevos;
  assert.deepEqual([r.cambios.length, r.problemas.map((p) => p.fila), env.filas('equipos')[3].costo_total], [1, [6], 2000000], 'el segundo no le cambia el costo al primero');
  assert.match(motivos(r), /ya está en la fila 5\. Si es otro equipo, corrija el IMEI; si es el mismo, deje una sola fila\./);
  const v = (fila, x) => ({ fila, fecha: '5/12/2026', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 1500000, forma: 'Crédito', ...x });
  const s = cargar(env, { ventas: [v(5), v(6, { cliente: 'CLIENTE DOS', imei: '350000000000002', precio: 2500000 }), v(7)] }).ventas;
  assert.deepEqual([s.cambios.length, s.problemas.map((p) => p.fila)], [2, ['7']]);
  assert.match(motivos(s), /ya está en la fila 5/);
});

test('un saldo escrito antes de un abono o de un pago que se registró en la app no lo deshace', () => {
  const env = conDeuda(base()), v = () => env.filas('ventas')[0], carga = (x, originales) => env.ok('cargarDatos', { hojas: { facturas: [{ fila: 5, id: 'VE-000001', que: '901', debe: 5000000, ...x }] }, originales, aplicar: true }).hojas[0];
  const abona = (monto) => env.ok('registrarAbono', { cliente_id: 'TE-000001', monto, medio_id: env.cuenta('Efectivo'), venta_id: 'VE-000001' });
  abona(1000000);
  for (const saldo of [4500000, 3000000]) { // más y menos de lo que hoy dice la app
    assert.match(motivos(carga({ saldo })), /cambió en la app después de hacer este archivo: aquí dice que debía \$5\.000\.000 y en la app ya debe \$4\.000\.000/);
    assert.deepEqual([v().saldo, v().total_cop], [4000000, 5000000]);
  }
  assert.deepEqual([carga({ saldo: '4.000.000' }).problemas, carga({ fecha: '2/10/2026' }).cambios.length], [[], 1], 'si dice lo mismo que la app, o solo trae la fecha, no hay duda');
  // con una plantilla nueva sí, y el mismo archivo se puede volver a subir con otro saldo mientras en la app no se mueva
  assert.equal(carga({ debe: 4000000, saldo: 3500000 }, { fecha: '2026-12-20 09:00', hojas: {} }).cambios.length, 1);
  assert.equal(carga({ debe: 4000000, saldo: 3200000 }, { fecha: '2026-12-20 09:00', hojas: {} }).cambios.length, 1);
  abona(200000);
  assert.deepEqual([carga({ debe: 4000000, saldo: 3200000 }).iguales, v().saldo], [1, 3000000], 'el mismo archivo no lo toca');
  assert.match(motivos(carga({ debe: 4000000, saldo: 2000000 })), /después de la última carga: quedó debiendo \$3\.200\.000 y en la app ya debe \$3\.000\.000/);
  env.reloj('2026-12-21T10:00:00-05:00');
  assert.deepEqual([carga({ debe: 3000000, saldo: 2000000 }, { fecha: '2026-12-21 09:00', hojas: {} }).problemas, v().saldo], [[], 2000000]);
  for (const saldo of ["1'500.000", '1.200.000 pesos', 1000000]) assert.deepEqual(carga({ debe: 3000000, saldo }, { fecha: '2026-12-21 09:00', hojas: {} }).problemas, [], 'la vez pasada lo escribió de otra manera: ' + saldo);
  assert.equal(v().saldo, 1000000);
  env.sembrar('ventas', [{ id: 'VE-000009', fecha: '', numero: '903', total_cop: 900000, saldo: 900000, estado: 'abierta', origen_migracion: 'x' }]);
  assert.deepEqual(cargar(env, { facturas: [{ fila: 9, id: 'VE-000009', que: '903', fecha: '1/10/2026' }] }).facturas.problemas, [], 'a una vieja sin cliente se le puede poner la fecha');

  // el préstamo: el capital y el interés que debía antes de un pago
  const p = base(), prestamo = (x, originales) => p.ok('cargarDatos', { hojas: { negocio: Object.keys(x).map((k, i) => ({ fila: 20 + i, clave: k, valor: x[k] })) }, originales, aplicar: true }).hojas[0], debe = () => Number(p.filas('prestamos')[0].saldo_capital);
  p.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO UNO', capital: 100000000, saldo_capital: 100000000, tasa_mensual: 0.04, fecha_inicio: '', interes_pendiente: 0, activo: true }]);
  p.ok('registrarPagoPrestamo', { prestamo_id: 'PS-000001', cuenta_id: p.cuenta('Bancolombia'), interes: 4000000, capital: 5000000, fecha: '2026-12-18' });
  for (const x of [{ prestamo_capital: 100000000 }, { prestamo_interes: 4000000 }]) { assert.match(motivos(prestamo(x)), /se registraron pagos de ese préstamo en la app, donde hoy debe \$95\.000\.000 de capital/); assert.equal(debe(), 95000000); }
  assert.deepEqual([prestamo({ prestamo_capital: 95000000 }).problemas, prestamo({ prestamo_mes: 'octubre 2026' }).cambios.length], [[], 1]);
  p.reloj('2026-12-21T10:00:00-05:00');
  assert.deepEqual([prestamo({ prestamo_capital: 92000000 }, { fecha: '2026-12-21 09:00', hojas: {} }).problemas, debe()], [[], 92000000], 'en una plantilla de después del pago sí');
});

test('celdas llenas al azar (repetidas, a medias, con basura): la vista previa dice lo que pasa, guardar nunca se cae, los saldos cuadran y subirlo otra vez no hace nada', () => {
  let s = 20261220; const azar = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648, uno = (l) => l[Math.floor(azar() * l.length)];
  const basura = ['x', 'no sé', '?', 'igual', '#REF!', '0', 0, -5, 1e13, '3,5 millones', '=1+1', '2026', true, 'pendiente'];
  const cop = [3500000, '3.500.000', '$ 3.500.000', "3'500.000", '3500000', '$2.100.000,00', 180000, '3.5', 0], usdt = [500, 512.5, '512,5', '1.200', 'USDT 900', 950, 3500000], tasa = [3700, '3.700', '3712,35', 3650, 3600, 37];
  const fecha = ['2026-12-02', '15/12/2026', '3/12/26', '15-dic-2026', '20 de diciembre de 2026', '2026-12-10', '31/02/2026', '2027-03-01', 'ayer'], si = ['Sí', 'no', 'x'];
  const terceros = ['CLIENTE UNO', 'cliente dos ', 'SOCIO UNO', 'PROVEEDOR UNO', 'CLIENTE NUEVO'], bodegas = ['BODEGA UNO', 'dos', 'local'], cuentas = ['Bancolombia', 'efectivo', 'Wallet USDT', 'Nequi'], equipos = ['IPHONE 17 256GB NEGRO', 'IPHONE 17 256 GB', 'IPHONE 18 512GB AZUL'];
  const imeis = ['350000000000001', '350000000000002', '350000000000003', '356000000000011', '356000000000022'], ids = (p, n) => Array.from({ length: n }, (_, i) => p + '-00000' + (i + 1)), pedidos = ['P-1', 'p-1 ', 'P-2'];
  const hojas = {
    cuentas: [4, { nombre: cuentas, tipo: ['Banco', 'caja'], moneda: ['COP', 'USDT'], gmf: si, saldo: cop.concat(usdt), fecha, tasa }],
    clientes: [6, { id: ids('TE', 4), nombre: terceros, telefono: ['3001234567', '300 123 4568', 3151112233], documento: ['900.123.456-7'], plazo: [15, '30 días', 0.5], margen_pct: ['5%', 0.05], margen_cop: ['$ 50.000', 50], igual_a: terceros }],
    pedidos: [3, { pedido: pedidos, proveedor: terceros, fecha, equipo: equipos, cantidad: [1, '2', 2.5], valor_usdt: usdt, llegaron: [1, '0'] }],
    pagos: [3, { pedido: pedidos, que: ['Mercancía', 'flete', 'anticipo'], pagado: ['Pagado', 'Falta por pagar'], fecha, usdt, tasa, desde: cuentas }],
    nuevos: [4, { imei: imeis, que: equipos, procedencia: ['Nuevo', 'usado'], bateria: [85, 0.9, 120], bodega: bodegas, fecha, proveedor: terceros, pedido: pedidos, costo_usdt: usdt, tasa, costo_cop: cop, color: ['negro', 'AZUL'] }],
    equipos: [6, { id: ids('EQ', 3), imei: imeis, donde: ['Disponible en bodega', 'En servicio técnico', 'Ya se vendió', 'Se vendió antes de la app', 'Perdido o dañado', 'En consignación'], costo_usdt: usdt, tasa, costo_cop: cop, imei_nuevo: imeis, color: ['negro', 'AZUL'], bateria: [85, 0.9, 120] }],
    consignaciones: [3, { id: ids('CO', 1), paso: ['Sigue con él', 'Lo vendió', 'Lo devolvió', 'devuelto'], pagado: cop, fecha }],
    facturas: [5, { id: ids('VE', 2), que: ['901', '902'], saldo: cop, fecha, valor_nuevo: cop }],
    deudas: [4, { fecha, cliente: terceros, numero: ['558', '#0558', 'A-7'], que: ['Lo del local', 'préstamo'], valor: cop, debe: cop }],
    ventas: [4, { fecha, cliente: terceros, imei: imeis, precio: cop, forma: ['Contado', 'Crédito', 'fiado'], abono: cop, medio: cuentas, numero: ['558', '559', '901'] }],
    abonos: [5, { fecha, cliente: terceros, valor: cop, medio: cuentas, factura: ['901', '#558', 'A-7'] }],
    entregas: [3, { fecha, cliente: terceros, imei: imeis, precio: cop, abonado: cop }],
    gastos_nuevos: [4, { fecha, que: ['Arriendo', 'arriendo ', 'Domicilios'], valor: cop, categoria: ['Otros operativos', 'Otra cosa'], desde: cuentas }]
  };
  let cambios = 0, problemas = 0;
  for (let vuelta = 0; vuelta < 40; vuelta++) {
    const env = conDeuda(base()), h = {}, sano = env.ok('revisarDatos').problemas.map((x) => x.texto);
    Object.keys(hojas).forEach((k) => {
      h[k] = Array.from({ length: Math.floor(azar() * (hojas[k][0] + 1)) }, (_, i) => {
        const f = { fila: i + 5 }; Object.keys(hojas[k][1]).forEach((c) => { if (azar() < (/^(imei_nuevo|valor_nuevo|numero|factura|medio|desde|color)$/.test(c) && k !== 'pagos' ? 0.3 : k !== 'equipos' && !/^(margen|igual|costo|tasa|abono|bateria)/.test(c) ? 0.93 : 0.45)) f[c] = azar() < 0.04 ? uno(basura) : uno(hojas[k][1][c]); }); return f;
      });
    });
    const previa = env.ok('cargarDatos', { hojas: h }).hojas, hecho = env.ok('cargarDatos', { hojas: h, aplicar: true }).hojas, texto = JSON.stringify(hecho);
    assert.deepEqual(JSON.parse(texto), JSON.parse(JSON.stringify(previa)), 'vuelta ' + vuelta);
    assert.doesNotMatch(texto, /undefined|NaN|No se pudo cargar esta fila/, 'vuelta ' + vuelta);
    hecho.forEach((x) => { cambios += x.cambios.length; problemas += x.problemas.length; });
    const pagado = {}; env.filas('aplicacion_abonos').forEach((a) => { if (String(a.anulada).toUpperCase() !== 'TRUE') pagado[a.venta_id] = (pagado[a.venta_id] || 0) + Number(a.monto_cop); });
    env.filas('ventas').forEach((v) => {
      const falta = Number(v.total_cop) - (pagado[v.id] || 0), deAntes = !pagado[v.id] && /^Excel cargado/.test(v.origen_migracion) && Number(v.saldo) < falta; // una deuda de antes puede entrar con una parte ya pagada
      if (v.estado !== 'anulada' && !deAntes) assert.equal(Number(v.saldo), falta, 'vuelta ' + vuelta + ' ' + v.id);
    });
    assert.deepEqual(env.ok('revisarDatos').problemas.map((x) => x.texto), sano, 'vuelta ' + vuelta + ': Revisar datos no encuentra nada nuevo');
    // lo que ya entró no entra otra vez; una fila que tuvo un problema sí se vuelve a intentar
    env.ok('cargarDatos', { hojas: h, aplicar: true }).hojas.forEach((x, i) => { const conProblema = hecho[i].problemas.map((p) => String(p.fila)); assert.deepEqual(x.cambios.filter((c) => !conProblema.includes(String(c.fila))), [], 'otra vez, vuelta ' + vuelta + ' ' + x.id); });
  }
  assert.ok(cambios > 100 && problemas > 100, cambios + ' cambios y ' + problemas + ' problemas');
});

test('una fila ya cargada con varias celdas distintas: el equipo se corrige en la app, y otro pago u otra venta avisan que lo de antes sigue ahí', () => {
  const pedido = { fila: 5, pedido: 'P-1', proveedor: 'PROVEEDOR UNO', fecha: '1/12/2026', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 5, valor_usdt: 700 }, detalle = (h) => h.cambios.map((c) => c.detalle).join('\n');
  const sigue = /^pago de 500 USDT a \$3\.700 · revise: el pedido ya tenía otro de 400 USDT del 0?3-dic-2026, que este archivo no trae\. Si es el mismo corregido, primero anule el anterior en Compras$/;
  const pago = { fila: 6, pedido: 'P-1', que: 'Mercancía', pagado: 'Pagado', fecha: '3/12/2026', usdt: 400, tasa: 3700, desde: 'Wallet USDT' }, flete = { fila: 7, pedido: 'P-1', que: 'Flete', pagado: 'Falta por pagar', usdt: 50 };
  const env = base(); cargar(env, { pedidos: [pedido], pagos: [pago, flete] });
  const pagos = (...l) => cargar(env, { pagos: l }, false).pagos;
  assert.match(detalle(pagos({ ...pago, fecha: '4/12/2026', usdt: 500 }, flete)), sigue);
  assert.equal(detalle(pagos(pago, flete, { ...pago, fila: 8, fecha: '4/12/2026', usdt: 500 })), 'pago de 500 USDT a $3.700', 'en otra fila es otro pago');
  // lo pasaron a otro pedido: el pedido nuevo no tenía ninguno, pero el de antes sigue pagado
  const dosPedidos = cargar(env, { pedidos: [pedido, { ...pedido, fila: 8, pedido: 'P-2' }], pagos: [{ ...pago, pedido: 'P-2', usdt: 500 }, flete] }, false).pagos;
  assert.match(detalle(dosPedidos), /^pago de 500 USDT a \$3\.700 · revise: la fila 6 ya se había cargado y le cambió .*los USDT.*: lo de antes sigue en la app; si era una corrección, anúlelo allá$/);
  // el flete que se debía por un valor y se pagó por otro
  assert.match(detalle(pagos(pago, { ...flete, pagado: 'Pagado', usdt: 60, tasa: 3700, desde: 'Efectivo', fecha: '5/12/2026' })), /^flete de 60 USDT, pagado a \$3\.700 · revise: el pedido ya tenía otro de 50 USDT del .+, que este archivo no trae\. Si es el mismo corregido, primero anule el anterior en Compras$/);
  assert.equal(detalle(pagos(pago, { ...flete, pagado: 'Pagado', tasa: 3700, desde: 'Efectivo' })), 'pago del flete: 50 USDT a $3.700', 'el mismo valor es ese mismo');
  assert.match(motivos(pagos(pago, { ...flete, que: 'Mercancía' })), /le cambió qué es \(antes: Flete\)\. Lo que ya entró se corrige en la app, en Compras › Por pagar/, 'el flete se sigue debiendo');
  assert.match(motivos(pagos({ ...pago, pagado: 'Falta por pagar', usdt: 500 }, flete)), /le cambió si ya se pagó y los USDT \(antes: Pagado, 400\)/);
  env.ok('anularPagoProveedor', { id: env.filas('pagos_proveedor')[0].id, motivo: 'mal escrito' });
  assert.equal(detalle(pagos({ ...pago, fecha: '4/12/2026', usdt: 500 }, flete)), 'pago de 500 USDT a $3.700', 'si lo de antes ya se anuló, no hay nada que avisar');
  assert.deepEqual(pagos({ ...pago, pagado: 'Falta por pagar', usdt: 500 }, flete).problemas, []);
  // un pago de un pedido que después se anuló en la app: el mismo archivo no reclama
  const otro = base(); cargar(otro, { pedidos: [pedido], pagos: [flete] }); otro.ok('anularPedido', { id: otro.filas('pedidos')[0].id, motivo: 'no llegó' });
  assert.deepEqual(cargar(otro, { pedidos: [pedido], pagos: [flete] }).pagos.problemas, []);

  const nuevo = { fila: 7, imei: '356000000000099', que: 'IPHONE 17 256GB NEGRO', procedencia: 'Nuevo', bodega: 'BODEGA UNO', bateria: 100 }, eq = base(); cargar(eq, { nuevos: [nuevo] });
  const nuevos = (x) => cargar(eq, { nuevos: [{ ...nuevo, ...x }] }).nuevos;
  assert.match(motivos(nuevos({ bodega: 'BODEGA DOS', bateria: '87%' })), /le cambió la bodega \(antes: BODEGA UNO\)\. Lo que ya entró se corrige en la app, en Inventario/);
  assert.match(motivos(nuevos({ fila: 20, bodega: 'BODEGA DOS' })), /le cambió la bodega/, 'el mismo IMEI, aunque la fila se haya movido');
  eq.ok('editarEquipo', { id: eq.filas('equipos')[3].id, bateria_pct: 87 });
  assert.deepEqual([nuevos({ bateria: '87%', costo_cop: 2000000 }).problemas, eq.filas('equipos')[3].costo_total], [[], 2000000]);
  // el IMEI y otra celda: entra como otro equipo, y se dice que el de antes sigue
  assert.match(detalle(cargar(eq, { nuevos: [{ ...nuevo, imei: '356000000000088', bateria: 90 }] }, false).nuevos), /le cambió la batería y el IMEI: lo de antes sigue en la app/);
  const venta = { fila: 9, fecha: '5/12/2026', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 1500000, forma: 'Crédito' }; cargar(eq, { ventas: [venta] });
  assert.match(detalle(cargar(eq, { ventas: [{ ...venta, imei: '350000000000002', precio: 2500000 }] }).ventas), /^factura 0002 .*le cambió el IMEI y el precio: lo de antes sigue en la app/);
});

test('un IMEI que se corrigió en la app: el Excel con el de antes sigue siendo de ese equipo', () => {
  const env = conDeuda(base([0, 0, 0])), eq = (id) => env.filas('equipos').find((e) => e.id === id);
  cargar(env, { nuevos: [{ fila: 7, imei: 'SIN-IMEI-1', que: 'IPHONE 17 256GB NEGRO', procedencia: 'Nuevo', bodega: 'BODEGA UNO' }] });
  const nuevo = env.filas('equipos')[3].id;
  [['EQ-000001', '356000000000011'], ['EQ-000003', '356000000000033'], [nuevo, '356000000000044']].forEach(([id, imei]) => env.ok('editarEquipo', { id, imei }));
  const r = cargar(env, {
    equipos: [{ fila: 5, id: 'EQ-000001', imei: '350000000000001', costo_cop: 1500000 }, { fila: 6, id: 'EQ-000002', imei: '350000000000001', costo_cop: 1600000 }],
    consignaciones: [{ fila: 5, id: 'CO-000001', imei: '350000000000003', paso: 'Lo vendió', fecha: '15/12/2026' }],
    nuevos: [{ fila: 7, imei: 'SIN-IMEI-1', que: 'IPHONE 17 256GB NEGRO', procedencia: 'Nuevo', bodega: 'BODEGA UNO', costo_cop: 1700000 }]
  });
  assert.deepEqual([r.consignaciones.problemas, r.nuevos.problemas, r.equipos.problemas.map((p) => p.fila)], [[], [], [6]]);
  assert.match(motivos(r.equipos), /quedó cruzada: dice IMEI 350000000000001, pero su código es de 350000000000002/, 'el de antes de otro equipo sí es una fila cruzada');
  assert.deepEqual([eq('EQ-000001').costo_total, eq('EQ-000002').costo_total, eq('EQ-000003').estado, eq(nuevo).costo_total, env.filas('equipos').length], [1500000, 0, 'vendido', 1700000, 4]);
  assert.match(motivos(cargar(env, { ventas: [{ fila: 9, fecha: '15/12/2026', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 2000000, forma: 'Crédito' }] }).ventas), /se corrigió en la app: hoy es 356000000000011\. Escríbalo así/, 'agregarlo en "Equipos nuevos" sería el mismo equipo dos veces');
  // si ese IMEI hoy es de otro equipo, no se sabe de cuál habla la fila
  env.ok('editarEquipo', { id: 'EQ-000002', imei: '350000000000001' });
  assert.match(motivos(cargar(env, { equipos: [{ fila: 5, id: 'EQ-000001', imei: '350000000000001', costo_cop: 1900000 }] }).equipos), /quedó cruzada/);
});

test('el nombre del equipo escrito como habla la gente no es otro equipo; otro modelo u otra capacidad sí', () => {
  const env = base(), C = env.ctx, avisa = (que, texto) => { try { env.lock((c) => c.cargaMismoEquipo_({ producto_id: c.productoParaTexto_(que, '', '', ADMIN).id }, texto, '1')); return false; } catch (e) { assert.match(e.message, /Revise el IMEI/); return true; } };
  assert.ok(C);
  const casos = {
    'IPHONE 17 256GB NEGRO': [['iphone 17 negro 87%', 'iphone 17 bat 100', 'iphone17 256gb', 'ip17 256', '1 iphone 17', 'iphone 17 x2', 'iPhone 17 5G', '17 negro $3.200.000'], ['iphone 16', '17 128', 'iphone 17 1tb', '17pm', '17 plus', 'iphone 15 87%', 'camara 360', 'reloj s9']],
    'IPHONE 17 PRO MAX 256GB NARANJA': [['17PM 256', 'iphone 17 promax', 'iphone17promax 256 gb', '17 p.max', '17 max 256'], ['17 pro 256', '17 256', '16 pro max 256', '17 pro max 1 tb']],
    'IPHONE 16E 128GB NEGRO': [['16e', '16 e 128'], ['iphone 16 128']], 'MACBOOK AIR 13 M3 256GB GRIS': [['macbook air m3 16gb 256gb'], ['macbook air m2 256', 'macbook pro m3 256']]
  };
  Object.keys(casos).forEach((que) => casos[que].forEach((l, i) => l.forEach((x) => assert.equal(avisa(que, x), i === 1, que + ' / ' + x))));
});

test('una respuesta que dice dos cosas, o un valor en la columna que no es, se pregunta', () => {
  const env = base(), pagado = (v) => { const h = cargar(env, { pedidos: [{ fila: 5, pedido: 'P-1', proveedor: 'PROVEEDOR UNO', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 700 }], pagos: [{ fila: 5, pedido: 'P-1', que: 'Mercancía', pagado: v, usdt: 100, tasa: 3700, desde: 'Efectivo' }] }, false).pagos; return motivos(h) || (h.cambios[0] || {}).detalle || 'nada'; };
  assert.equal(pagado('Pagado sin problema'), 'pago de 100 USDT a $3.700');
  ['ya no debo nada', 'no se debe nada', 'pagado, falta el saldo', 'Pagado la mitad', 'pago en enero'].forEach((v) => assert.match(pagado(v), /No entiendo si ya se pagó/, v));
  ['no', 'no pagado', 'sin pagar', 'por pagar en enero'].forEach((v) => assert.equal(pagado(v), 'nada', v));
  const cuenta = (x) => cargar(env, { cuentas: [{ fila: 5, ...x }] }, false).cuentas;
  assert.match(motivos(cuenta({ nombre: 'Bancolombia', gmf: 'Cobra' })), /No entiendo si cobra 4x1000: dice "Cobra"\. Escriba "Sí" o "No"\./);
  assert.deepEqual([cuenta({ nombre: 'Efectivo', gmf: 'Sí, cobra' }).cambios[0].detalle, cuenta({ nombre: 'Bancolombia', gmf: '-' }).iguales], ['cobra 4x1000', 1]);
  assert.match(motivos(cuenta({ nombre: 'Wallet USDT', saldo: '18.500.000', fecha: '2026-12-18', tasa: 3700 })), /18\.500\.000 USDT es demasiado\. ¿Lo escribió en pesos\?/);
  assert.match(motivos(cargar(env, { clientes: [{ fila: 5, id: 'TE-000001', margen_cop: 0.05 }] }).clientes), /Ese margen está en %/, '"5 %" en una celda de número');
  assert.match(motivos(cargar(env, { pedidos: [{ fila: 6, pedido: 'P-2', proveedor: 'PROVEEDOR UNO', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 700, llegaron: 'todos' }] }).pedidos), /No entiendo cuántos llegaron en la fila 6: dice "todos"/);
  const mes = (v) => env.lock((c) => c.cargaMes_(v));
  assert.deepEqual(['nov 30', 'nov 30 2025', 'noviembre de 2.026', 'nov-25', '11/25'].map(mes), ['2026-11', '2025-11', '2026-11', '2025-11', '2025-11']);
  ['5/11', 'octubre y noviembre'].forEach((v) => assert.throws(() => mes(v), /No entiendo hasta qué mes/, v)); // 5 de noviembre no es mayo de 2011
});

test('cambiarle el nombre a una cuenta en el archivo no es otra cuenta con la misma plata', () => {
  const env = base(), nequi = { fila: 9, nombre: 'Nequi', tipo: 'Banco', moneda: 'Pesos', saldo: 500000, fecha: '2026-12-18' }; cargar(env, { cuentas: [nequi] });
  const otra = { ...nequi, nombre: 'Nequi personal', saldo: '$ 500.000', fecha: '18/12/2026' }, h = (l, originales) => env.ok('cargarDatos', { hojas: { cuentas: l }, originales, aplicar: true }).hojas[0];
  assert.match(motivos(h([otra])), /Tiene el mismo saldo y la misma fecha de Nequi, que ya está en la app.*si es otra, deje también en el archivo la fila de Nequi\./);
  // igual en una plantilla descargada de la app
  env.reloj('2026-12-21T10:00:00-05:00');
  assert.match(motivos(h([otra], { fecha: '2026-12-21 09:00', hojas: { cuentas: { Nequi: { saldo: 500000, fecha: '2026-12-18' } } } })), /la misma fecha de Nequi/);
  assert.equal(env.filas('cuentas').filter((c) => /nequi/i.test(c.nombre)).length, 1);
  assert.deepEqual([h([nequi, { ...otra, fila: 10, nombre: 'Daviplata' }]).cambios.length, env.filas('cuentas').length], [1, 5], 'con las dos filas sí es otra');
  env.ok('guardarCuenta', { id: env.cuenta('Nequi'), nombre: 'Nequi personal' });
  assert.deepEqual([h([otra]).cambios, h([otra]).problemas], [[], []], 'ya con ese nombre en la app');
});

test('el abono, el medio o la forma de pago de una venta que ya entró: si los corrigen en el archivo se dice, hasta que la app diga lo mismo', () => {
  const venta = { fila: 9, fecha: '5/12/2026', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 1500000, forma: 'Contado', medio: 'Efectivo' };
  const carga = (env, ...l) => motivos(cargar(env, { ventas: l.map((f) => Object.fromEntries(Object.entries(f).filter((x) => x[1] !== ''))) }).ventas); // una celda vacía no llega
  const anula = (env) => { env.ok('editarVenta', { id: env.filas('ventas')[0].id, tipo: 'credito' }); env.ok('anularAbono', { id: env.filas('abonos')[0].id, motivo: 'mal escrito' }); };
  const abona = (env, medio, monto) => env.ok('registrarAbono', { cliente_id: 'TE-000001', monto, medio_id: env.cuenta(medio), venta_id: env.filas('ventas')[0].id, fecha: '2026-12-05' });
  [
    [{}, { medio: 'Bancolombia' }, /le cambió el medio de pago \(antes: Efectivo\)\. Lo que ya entró se corrige en la app, en la factura 0001/, (env) => { anula(env); abona(env, 'Bancolombia', 1500000); }],
    [{}, { forma: 'Crédito', medio: '' }, /le cambió la forma de pago y el medio de pago \(antes: Contado, Efectivo\)/, anula],
    [{}, { abono: 700000 }, /le agregó el abono/, (env) => { anula(env); abona(env, 'Efectivo', 700000); }],
    [{ forma: 'Crédito', abono: 500000 }, { abono: '', medio: '' }, /le cambió el abono y el medio de pago/, anula],
    [{ forma: 'Crédito', medio: '' }, { forma: 'Contado' }, /lleva pagado \$0\. El abono que falta regístrelo en Cartera/, (env) => abona(env, 'Efectivo', 1500000)]
  ].forEach(([era, x, dice, enLaApp]) => {
    const env = base([1000000, 1000000]), que = JSON.stringify([era, x]), antes = { ...venta, ...era }, fila = { ...antes, medio: 'Efectivo', ...x };
    assert.deepEqual([carga(env, antes), carga(env, antes)], ['', ''], que);
    assert.match(carga(env, fila), dice, que);
    enLaApp(env);
    assert.equal(carga(env, fila), '', que + ': ya corregido en la app');
  });
  // una factura de dos filas: su abono es la suma de las dos, también si solo cambió una
  const env = base([1000000, 1000000]), uno = { ...venta, forma: 'Crédito', abono: 500000 }, dos = { ...uno, fila: 10, imei: '350000000000002', abono: 300000 };
  carga(env, uno, dos);
  assert.match(carga(env, uno, { ...dos, medio: 'Bancolombia' }), /le cambió el medio de pago/);
  assert.match(carga(env, uno, { ...dos, abono: 400000 }), /lleva pagado \$800\.000\. El abono que falta/);
  abona(env, 'Efectivo', 100000);
  assert.equal(carga(env, uno, { ...dos, abono: 400000 }), '');
  // pagó de más y lo que sobra quedó a favor: no se pide registrarlo otra vez
  const otro = base([1000000]); carga(otro, { ...venta, abono: 1700000 });
  otro.ok('editarVenta', { id: otro.filas('ventas')[0].id, lineas: [{ id: otro.filas('venta_lineas')[0].id, precio_cop: 1600000 }], confirmar_minimo: true });
  assert.equal(carga(otro, { ...venta, abono: 1700000, precio: 1600000 }), '');
});

// ---------- Traer lo que faltaba de un Excel: números propios, correcciones, deudas de antes, abonos, entregas y gastos ----------

const detalles = (h) => h.cambios.map((c) => c.detalle).join('\n');
const CATEGORIA = 'Otros operativos';

test('facturas nuevas con su número: cada número es una factura, se guarda igual y no se repite; las de la app siguen en 0001', () => {
  const env = base([1000000, 2000000, 3000000, 1000000]);
  const v = (fila, n, precio, numero, mas) => ({ fila, fecha: '2026-12-18', cliente: 'CLIENTE UNO', imei: '35000000000000' + n, precio, forma: 'Crédito', numero, ...mas });
  const hojas = { ventas: [v(5, 1, 1500000, '701'), v(6, 2, 2500000), v(7, 3, 3500000, '#702')] };
  const r = cargar(env, hojas).ventas;
  assert.deepEqual([r.problemas, r.cambios.map((c) => c.fila)], [[], ['5, 6', '7']], 'la fila sin número va con la de arriba; otro número es otra factura');
  assert.deepEqual(env.filas('ventas').map((x) => [String(x.numero), x.total_cop]), [['701', 4000000], ['702', 3500000]]);
  assert.deepEqual(cargar(env, hojas).ventas.cambios, []);
  // sin memoria de la carga (otro archivo): se reconocen por el IMEI, y un número distinto se dice
  const otra = cargar(env, { ventas: [v(20, 1, 1500000, '0701'), v(21, 2, 2500000, '0701')] }).ventas;
  assert.deepEqual([otra.cambios, otra.problemas], [[], []]);
  assert.match(motivos(cargar(env, { ventas: [v(30, 3, 3500000, '777')] }).ventas), /ya está en la factura 702 y aquí dice 777\. El número de una factura no se cambia/);
  // ese número ya es de otra factura
  assert.match(motivos(cargar(env, { ventas: [v(40, 4, 1500000, '701', { cliente: 'CLIENTE DOS' })] }).ventas), /^Ya hay una factura con el número 701, de CLIENTE UNO, del 18-dic-2026\. Use otro número o déjelo vacío\.$/);
  assert.match(motivos(cargar(env, { ventas: [v(41, 4, 1500000, '5=5')] }).ventas), /^Revise el número de la factura/);
  // la numeración de la app no se mueve, ni choca con un número propio
  assert.equal(env.ok('crearVenta', { cliente_id: 'TE-000004', tipo: 'credito', lineas: [{ equipo_id: 'EQ-000004', precio_cop: 1500000 }] }).numero, '0001');
});

test('el número propio solo lo pone el administrador, y saltarlo no repite ninguno', () => {
  const env = base(), venta = (n, numero, quien) => env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', numero, lineas: [{ equipo_id: 'EQ-00000' + n, precio_cop: 9000000 }] }, quien).numero;
  assert.equal(venta(1, '2'), '2');
  assert.equal(venta(2, '77', env.asis), '0001', 'el asistente no escoge número');
  assert.equal(venta(3), '0003', 'el 2 ya se usó');
});

test('equipos por revisar: corregir el IMEI, ponerle color y batería, y sacar lo que se vendió antes de la app', () => {
  const env = base([1000000, 2000000, 3000000, 4000000]);
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 18', capacidad: '256GB' }]); env.fijarParametro('contador_PR', 2);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { producto_id: 'PR-000002' }));
  const hojas = {
    equipos: [
      { fila: 5, id: 'EQ-000001', imei: '350000000000001', que: 'IPHONE 17', donde: 'Se vendió antes de la app', nota: 'lo vendió en agosto' },
      { fila: 6, id: 'EQ-000002', imei: '350000000000002', que: 'IPHONE 18', imei_nuevo: '356000000000026', color: 'borgoña', bateria: 0.85 },
      { fila: 7, id: 'EQ-000003', imei: '350000000000003', que: 'IPHONE 17', color: 'Azul' },
      { fila: 8, id: 'EQ-000004', imei: '350000000000004', que: 'IPHONE 17', imei_nuevo: '350000000000003' }
    ],
    ventas: [{ fila: 5, fecha: '2026-12-19', cliente: 'CLIENTE UNO', imei: '356000000000026', equipo: 'IPHONE 18', precio: 2500000, forma: 'Crédito', numero: '601' }]
  };
  const r = cargar(env, hojas), eq = (n) => env.filas('equipos').find((e) => e.id === 'EQ-00000' + n);
  assert.equal(detalles(r.equipos), 'sale del inventario: se vendió antes de la app · la nota la ve el asistente: "lo vendió en agosto"\nIMEI 356000000000026 (antes 350000000000002) · color BORGOÑA · batería 85 %');
  assert.deepEqual([eq(1).estado, String(eq(2).imei), eq(2).color, eq(2).bateria_pct, eq(2).estado], ['anulado', '356000000000026', 'BORGOÑA', 85, 'vendido'], 'la venta usa el IMEI ya corregido');
  assert.deepEqual(r.equipos.problemas.map((p) => p.fila), [7, 8]);
  assert.match(motivos(r.equipos), /El color de ese equipo sale de su producto \(IPHONE 17 256GB NEGRO\)/);
  assert.match(motivos(r.equipos), /350000000000003/);
  assert.equal(String(eq(4).imei), '350000000000004');
  assert.deepEqual([r.ventas.problemas, r.ventas.cambios.length], [[], 1]);
  const otra = cargar(env, { equipos: hojas.equipos.slice(0, 2), ventas: hojas.ventas });
  assert.deepEqual([otra.equipos.cambios, otra.equipos.problemas, otra.ventas.cambios], [[], [], []]);
  // lo que se vendió antes no cuenta como venta ni como pérdida
  assert.equal(env.ok('listarVentas', {}).ventas.length, 1);
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
  // en las dos hojas a la vez no se sabe cuál vale; y una venta de ahora sigue pidiendo su factura
  const dos = base(), venta = { fila: 5, fecha: '2026-12-19', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 2500000, forma: 'Crédito' };
  assert.match(motivos(cargar(dos, { equipos: [hojas.equipos[0]], ventas: [venta] }, false).equipos), /también está en la hoja "Facturas nuevas"/);
  assert.match(motivos(cargar(dos, { equipos: [{ ...hojas.equipos[0], donde: 'Ya se vendió' }] }, false).equipos), /Escriba esa venta en la hoja "Facturas nuevas".*escriba "Se vendió antes de la app"/);
});

test('equipos por revisar: la batería sola, y uno que entró sin IMEI deja de pedirlo', () => {
  const env = conDeuda(base([0, 0, 0])), eq = (id) => env.filas('equipos').find((e) => e.id === id);
  env.lock((c) => {
    c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { imei: 'SIN-IMEI-7', serie: 'SIN-IMEI-7', nota: 'Falta escribir el IMEI · Lote UNO' });
    c.actualizar_('consignaciones', c.buscar_('consignaciones', 'id', 'CO-000001'), { nota: 'Falta escribir el IMEI' });
  });
  const hojas = { equipos: [{ fila: 5, id: 'EQ-000001', imei: '350000000000001', bateria: '90%' }, { fila: 6, id: 'EQ-000003', imei: 'SIN-IMEI-7', imei_nuevo: '4VOZS13H8AAAA', costo_cop: 1300000 }, { fila: 7, id: 'EQ-000002', imei: '350000000000002', bateria: 120 }, { fila: 8, id: 'EQ-000002', imei: '350000000000002', imei_nuevo: '356000000000027' }] };
  const r = cargar(env, hojas).equipos;
  assert.equal(detalles(r).replace(/\$ /g, '$'), 'batería 90 %\nIMEI 4VOZS13H8AAAA (antes SIN-IMEI-7) · costo $1.300.000\nIMEI 356000000000027 (antes 350000000000002) · revise el IMEI 356000000000027: parece tener un número mal copiado');
  assert.deepEqual(r.avisos, [{ fila: 8, que: 'EQ-000002', detalle: 'revise el IMEI 356000000000027: parece tener un número mal copiado' }]);
  assert.match(motivos(r), /La batería debe estar entre 1 y 100 %/);
  assert.deepEqual([eq('EQ-000001').bateria_pct, eq('EQ-000003').imei, eq('EQ-000003').serie, eq('EQ-000003').nota, env.filas('consignaciones')[0].nota], [90, '4VOZS13H8AAAA', '4VOZS13H8AAAA', 'Lote UNO', '']);
  assert.deepEqual(cargar(env, { equipos: hojas.equipos.slice(0, 2) }).equipos.cambios, [], 'subirlo otra vez no repite nada');
  assert.equal(detalles(cargar(env, { equipos: [{ ...hojas.equipos[0], bateria: 87 }] }).equipos), 'batería 87 % (antes 90 %)');
});

test('equipos nuevos: el que tiene el IMEI que otro tenía mal escrito, y el que volvió después de venderse, entran en el mismo archivo', () => {
  const env = base(), n = (fila, imei) => ({ fila, imei, que: 'IPHONE 17 256GB NEGRO', bodega: 'BODEGA UNO', costo_cop: 2000000 });
  const hojas = {
    equipos: [{ fila: 5, id: 'EQ-000001', imei: '350000000000001', imei_nuevo: '356000000000018' }, { fila: 6, id: 'EQ-000002', imei: '350000000000002', donde: 'Se vendió antes de la app' }],
    nuevos: [n(5, '350000000000001'), n(6, '350000000000002')]
  };
  const r = cargar(env, hojas);
  assert.deepEqual([r.equipos.cambios.length, r.nuevos.cambios.length, r.equipos.problemas, r.nuevos.problemas], [2, 2, [], []]);
  assert.deepEqual(env.filas('equipos').map((e) => [String(e.imei), e.estado]), [['356000000000018', 'disponible'], ['350000000000002', 'anulado'], ['350000000000003', 'disponible'], ['350000000000001', 'disponible'], ['350000000000002', 'disponible']]);
  const otra = cargar(env, hojas);
  assert.deepEqual([otra.equipos.cambios, otra.equipos.problemas, otra.nuevos.cambios, otra.nuevos.problemas], [[], [], [], []], 'subirlo otra vez no repite nada');
});

test('equipos nuevos con color: queda en el equipo y no crea otro producto', () => {
  const env = base(), n = (fila, imei, que, color) => ({ fila, imei, que, bodega: 'BODEGA UNO', costo_cop: 2000000, color }), productos = env.filas('productos').length;
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 18', capacidad: '256GB' }]); env.fijarParametro('contador_PR', 2);
  const r = cargar(env, { nuevos: [n(5, '356000000000011', 'IPHONE 18 256GB', 'glacer'), n(6, '356000000000012', 'IPHONE 18 256GB', 'borgoña'), n(7, '356000000000013', 'IPHONE 17 256GB NEGRO', 'negro'), n(8, '356000000000014', 'IPHONE 17 256GB NEGRO', 'azul')] }).nuevos;
  assert.equal(env.filas('productos').length, productos + 1);
  assert.deepEqual(env.filas('equipos').slice(3).map((e) => [e.producto_id, e.color || '']), [['PR-000002', 'GLACER'], ['PR-000002', 'BORGOÑA'], ['PR-000001', '']]);
  assert.match(motivos(r), /El color de ese equipo sale de su producto/);
  // el color y la batería de uno que ya entró se completan por aquí; lo demás, en la app
  assert.equal(detalles(cargar(env, { nuevos: [{ ...n(5, '356000000000011', 'IPHONE 18 256GB', 'verde'), bateria: '88%', costo_cop: 2100000 }] }).nuevos).replace(/\$ /g, '$'), 'color VERDE (antes GLACER) · batería 88 % · costo $2.100.000 (antes $2.000.000)');
  assert.match(motivos(cargar(env, { nuevos: [{ ...n(5, '356000000000011', 'IPHONE 18 256GB', 'rosado'), bodega: 'BODEGA DOS', bateria: '88%', costo_cop: 2100000 }] }).nuevos), /le cambió la bodega \(antes: BODEGA UNO\)/);
  assert.equal(env.filas('equipos')[3].color, 'VERDE', 'con algo que no se puede, no queda nada a medias');
});

test('facturas: el valor correcto cambia lo que falta, lo que ya pagó sigue siendo suyo, y no se sube la deuda por error', () => {
  const env = conDeuda(base()), v = (id) => { const x = env.filas('ventas').find((y) => y.id === id); return [x.total_cop, x.saldo, x.estado]; };
  env.abono({ tercero_id: 'TE-000001', fecha: '2026-12-10', monto: 1000000, venta_id: 'VE-000001', origen: 'migracion' });
  const r = cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', valor_nuevo: 4800000 }, { fila: 6, id: 'VE-000002', que: '902', debe: 10000000, valor_nuevo: '9.500.000', saldo: 7000000, fecha: '5/11/2026' }] }).facturas;
  assert.deepEqual(r.problemas, []);
  assert.deepEqual([v('VE-000001'), v('VE-000002')], [[4800000, 3800000, 'abierta'], [9500000, 7000000, 'abierta']]);
  assert.match(r.cambios[0].detalle, /^vale \$4\.800\.000 \(antes \$5\.000\.000\), debe \$3\.800\.000$/);
  assert.match(r.cambios[1].detalle, /^fecha 5-nov-2026 \(antes 2-nov-2026\) · vale \$9\.500\.000 \(antes \$10\.000\.000\) · debe \$7\.000\.000 \(antes \$10\.000\.000\) · revise: /);
  // que deba más de lo que vale, o menos pagado de lo que la app ya tiene, se pregunta
  assert.match(motivos(cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', valor_nuevo: 4000000, saldo: 4100000, debe: 3800000 }] }).facturas), /no puede deber más de lo que vale/);
  assert.match(motivos(cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', valor_nuevo: 4500000, saldo: 4000000, debe: 3800000 }] }).facturas), /habría pagado \$500\.000, y en la app ya pagó \$1\.000\.000/);
  assert.deepEqual(v('VE-000001'), [4800000, 3800000, 'abierta'], 'una fila con problema no deja nada a medias');
  // valor menor que lo pagado: lo que sobra va a sus otras facturas
  assert.match(detalles(cargar(env, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', valor_nuevo: 700000 }] }).facturas), /debe \$0; \$300\.000 quedan para sus otras facturas o a favor/);
  assert.deepEqual([v('VE-000001'), v('VE-000002')], [[700000, 0, 'pagada'], [9500000, 6700000, 'abierta']]);
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
  // el de una factura con equipos sale de sus equipos
  env.venta('TE-000001', [['EQ-000001', 1500000]]);
  assert.match(motivos(cargar(env, { facturas: [{ fila: 9, id: 'VE-000003', valor_nuevo: 1400000 }] }).facturas), /equipo/);
});

test('facturas: con el saldo o la fecha se quita la duda que dejó la carga del cuaderno, aunque el saldo sea el mismo', () => {
  const env = base(), obs = () => env.filas('ventas').map((v) => v.observacion);
  env.sembrar('ventas', [
    { id: 'VE-000001', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 5000000, saldo: 5000000, estado: 'abierta', numero: '901', observacion: 'Confirmar si ya la pagaron (sin cartera en el Excel) · Fecha por confirmar · El número 901 estaba repetido en el Excel', origen_migracion: 'x' },
    { id: 'VE-000002', fecha: '2026-11-02', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 3000000, saldo: 3000000, estado: 'abierta', numero: '902', observacion: 'Confirmar si ya la pagaron (sin cartera en el Excel)', origen_migracion: 'x' },
    { id: 'VE-000003', fecha: '', cliente_id: 'TE-000002', tipo: 'credito', total_cop: 2000000, saldo: 2000000, estado: 'abierta', numero: '903', observacion: 'Fecha por confirmar · Es un préstamo', origen_migracion: 'x' }]);
  env.fijarParametro('contador_VE', 3);
  const hojas = { facturas: [{ fila: 5, id: 'VE-000001', que: '901', debe: 5000000, saldo: 4000000 }, { fila: 6, id: 'VE-000002', que: '902', debe: 3000000, saldo: 3000000 }, { fila: 7, id: 'VE-000003', que: '903', debe: 2000000, fecha: '2026-11-09' }] };
  const previa = cargar(env, hojas, false).facturas, r = cargar(env, hojas).facturas;
  assert.deepEqual([r.problemas, r.cambios], [[], previa.cambios]);
  assert.match(r.cambios[0].detalle, /^debe \$4\.000\.000 \(antes \$5\.000\.000\)$/);
  assert.equal(r.cambios[1].detalle, 'saldo confirmado: debe $3.000.000');
  assert.deepEqual(obs(), ['Fecha por confirmar · El número 901 estaba repetido en el Excel', '', 'Es un préstamo']);
  assert.deepEqual(cargar(env, hojas).facturas.cambios, [], 'y no se repite');
  // en la app también: ponerle la fecha la quita, y lo que la persona escribe se respeta
  env.ok('editarVenta', { id: 'VE-000001', fecha: '2026-11-03', observacion: obs()[0] });
  assert.equal(obs()[0], 'El número 901 estaba repetido en el Excel');
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
});

test('deudas de antes: entran sin equipos ni ganancia, se les abona como a cualquiera y no se repiten', () => {
  const env = base(), f = (fila, mas) => ({ fila, fecha: '2026-12-03', cliente: 'CLIENTE UNO', que: 'Computador de octubre', valor: 2643100, ...mas });
  const hojas = { deudas: [f(5), f(6, { cliente: 'CLIENTE DOS', que: '', numero: '480', valor: 5000000, debe: 2000000, fecha: '' }), f(7)] };
  const r = cargar(env, hojas).deudas;
  assert.deepEqual([r.problemas, r.cambios.length], [[], 3], 'dos filas iguales son dos deudas');
  assert.match(r.cambios[0].detalle, /^queda por cobrar con el número ANT-1, del 3-dic-2026: vale \$2\.643\.100 y debe \$2\.643\.100$/);
  assert.match(r.cambios[1].detalle, /^queda por cobrar con el número 480, sin fecha: vale \$5\.000\.000 y debe \$2\.000\.000$/);
  assert.deepEqual(env.filas('ventas').map((v) => [v.numero, v.saldo, v.utilidad, v.creado, v.vence ? String(v.vence).slice(0, 10) : '']), [['ANT-1', 2643100, '', '', '2026-12-18'], ['480', 2000000, '', '', ''], ['ANT-2', 2643100, '', '', '2026-12-18']]);
  assert.deepEqual([cargar(env, hojas).deudas.cambios, cargar(env, { deudas: [f(15), f(17)] }).deudas.cambios], [[], []], 'otro archivo con las mismas tampoco');
  assert.equal(cargar(env, { deudas: [f(5), hojas.deudas[1], f(7), f(8)] }).deudas.cambios.length, 1, 'una tercera igual sí es otra');
  // se le abona igual que a las demás, y la primera de la app sigue siendo la 0001
  env.ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: env.cuenta('Efectivo'), monto: 500000 });
  assert.equal(env.filas('ventas')[1].saldo, 1500000);
  assert.equal(env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 1500000 }] }).numero, '0001');
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
  // lo que el cliente tenía a favor la paga, y se dice
  const favor = base(); favor.abono({ tercero_id: 'TE-000001', fecha: '2026-12-01', monto: 1000000, origen: 'migracion' });
  assert.match(detalles(cargar(favor, { deudas: [f(5)] }).deudas), /con lo que tenía a favor queda debiendo \$1\.643\.100$/);
  // lo que falta se dice
  const falta = (mas) => motivos(cargar(base(), { deudas: [f(5, mas)] }, false).deudas);
  assert.match(falta({ cliente: '' }), /^Falta el cliente\.$/);
  assert.match(falta({ valor: '' }), /^Falta cuánto debe\.$/);
  assert.match(falta({ que: '' }), /^Diga qué es/);
  assert.match(falta({ debe: 4000000 }), /no puede deber más de lo que vale/);
  assert.match(falta({ debe: 0 }), /ya no debe nada/);
  assert.match(motivos(cargar(env, { deudas: [f(5), hojas.deudas[1], { ...f(7), valor: 3000000 }] }).deudas), /le cambió el valor \(antes: \$2\.643\.100\)\. Lo que ya entró se corrige en la app, en esa factura o con un abono/);
});

test('abonos: sin medio bajan la deuda y no mueven cuentas; con medio entran a la caja; pagan lo más viejo o la factura que digan', () => {
  const env = conDeuda(base()), a = (fila, valor, mas) => ({ fila, fecha: '2026-12-17', cliente: 'CLIENTE UNO', valor, ...mas }), saldos = () => env.filas('ventas').map((v) => v.saldo);
  const hojas = { abonos: [a(5, 3000000), a(6, 3000000), a(7, 1000000, { factura: '#902', fecha: '2026-12-18', nota: 'consignó' }), a(8, 2000000, { medio: 'efectivo', fecha: '2026-12-19' })] };
  const vista = cargar(env, hojas, false).abonos;
  const r = cargar(env, hojas).abonos;
  assert.deepEqual([r, r.problemas], [vista, []]);
  assert.deepEqual(saldos(), [0, 6000000]);
  assert.match(r.cambios[0].detalle, /^\$3\.000\.000 del 17-dic-2026 \(sin medio de pago: no suma en ninguna cuenta\): .*901.*; queda debiendo \$12\.000\.000$/);
  assert.match(r.cambios[2].detalle, /902.*la nota la ve el asistente: "consignó"/);
  assert.match(r.cambios[3].detalle, /en Efectivo: /);
  assert.deepEqual([env.saldo('Efectivo'), env.filas('movimientos_caja').length], [2000000, 1]);
  assert.deepEqual([cargar(env, hojas).abonos.cambios, cargar(env, { abonos: hojas.abonos.map((x) => ({ ...x, fila: x.fila + 20 })) }).abonos.cambios], [[], []]);
  assert.deepEqual(saldos(), [0, 6000000]);
  assert.equal(cargar(env, { abonos: hojas.abonos.concat(a(9, 3000000)) }).abonos.cambios.length, 1, 'un tercero igual sí es otro');
  assert.deepEqual(saldos(), [0, 3000000]);
  // el que ya estaba en la app no se repite; si dice otra cosa, se pregunta
  assert.match(motivos(cargar(env, { abonos: [a(30, 2000000, { medio: 'Bancolombia', fecha: '2026-12-19' })] }).abonos), /Ese abono ya está en la app, en Efectivo\. Si entró a Bancolombia/);
  assert.match(motivos(cargar(env, { abonos: [a(31, 1000000, { factura: '901', fecha: '2026-12-18' })] }).abonos), /pagó otra factura, no la 901/);
  const corregido = { abonos: [{ ...hojas.abonos[0], valor: 3500000 }, ...hojas.abonos.slice(1), a(9, 3000000)] };
  assert.match(motivos(cargar(env, corregido).abonos), /le cambió el valor \(antes: \$3\.000\.000\)\. Lo que ya entró se corrige en la app, en Cartera › Abonos/, 'aunque haya otras dos filas iguales');
  env.ok('anularAbono', { id: env.filas('abonos').find((x) => x.monto_cop === 3000000 && !x.anulado).id, motivo: 'mal escrito' });
  assert.equal(cargar(env, corregido, false).abonos.cambios.length, 1, 'si ya lo anuló en la app, entra el corregido');
  assert.match(motivos(cargar(env, { abonos: [a(33, 100000, { factura: '777' }), a(34, 100000, { medio: 'Wallet USDT' }), a(35, 100000, { fecha: '' }), a(36, 500)] }).abonos), /CLIENTE UNO no tiene una factura con el número 777[\s\S]*en USDT regístrelos en la app[\s\S]*Falta la fecha del abono[\s\S]*muy poco|500/);
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
});

test('abonos: a una factura o una deuda del mismo archivo, con lo que sobra a favor, y avisa si el saldo también se bajó en Facturas', () => {
  const env = conDeuda(base());
  const r = cargar(env, {
    facturas: [{ fila: 5, id: 'VE-000001', que: '901', debe: 5000000, saldo: 4000000 }],
    ventas: [{ fila: 5, fecha: '2026-12-18', cliente: 'CLIENTE DOS', imei: '350000000000001', precio: 1500000, forma: 'Crédito', numero: '558' }],
    deudas: [{ fila: 5, fecha: '2026-12-01', cliente: 'CLIENTE DOS', que: 'Préstamo', valor: 1000000 }],
    abonos: [{ fila: 5, fecha: '2026-12-19', cliente: 'CLIENTE DOS', valor: 500000, factura: '558' }, { fila: 6, fecha: '2026-12-19', cliente: 'CLIENTE DOS', valor: 2500000 }, { fila: 7, fecha: '2026-12-19', cliente: 'CLIENTE UNO', valor: 1000000 }]
  });
  assert.deepEqual([r.ventas, r.deudas, r.abonos, r.facturas].map((x) => x.problemas), [[], [], [], []]);
  assert.match(r.abonos.cambios[0].detalle, /558.*queda debiendo \$2\.000\.000$/);
  assert.match(r.abonos.cambios[1].detalle, /favor.*; no queda debiendo$/);
  assert.match(r.abonos.cambios[2].detalle, /revise: en la hoja Facturas dice que la 901 debe \$4\.000\.000, y con este abono queda en \$3\.000\.000; si ese saldo ya lo tenía descontado, deje solo uno de los dos$/);
  assert.equal(env.ctx.saldosAFavor_()['TE-000004'], 500000);
});

test('consignación nueva: una entrega por fecha y cliente, con lo que ya pagó y sin mover la caja', () => {
  const env = base([1000000, 2000000, 3000000, 1000000]), e = (fila, n, precio, mas) => ({ fila, fecha: '2026-12-21', cliente: 'CLIENTE UNO', imei: '35000000000000' + n, equipo: 'IPHONE 17', precio, ...mas });
  env.reloj('2026-12-22T10:00:00-05:00');
  const hojas = { entregas: [e(5, 1, 1863700, { abonado: 900000 }), e(6, 2, 3327300), e(7, 3, 2268900, { cliente: 'CLIENTE DOS', fecha: '2026-12-20', nota: 'en caja' })], equipos: [{ fila: 5, id: 'EQ-000001', imei: '350000000000001', donde: 'En consignación' }] };
  const r = cargar(env, hojas);
  assert.deepEqual([r.entregas.problemas, r.equipos.problemas], [[], []]);
  assert.match(r.entregas.cambios[0].detalle, /^entrega \S+ del 21-dic-2026 por \$5\.191\.000, ya pagó \$900\.000$/);
  assert.match(r.entregas.cambios[1].detalle, /revise el precio de la fila 7: queda por debajo de la ganancia protegida · la nota sale en la remisión del cliente: "en caja"$/);
  const c = env.filas('consignaciones');
  assert.deepEqual(c.map((x) => [x.equipo_id, x.precio_pactado, x.abonado_migrado || 0, x.lote === c[0].lote]), [['EQ-000001', 1863700, 900000, true], ['EQ-000002', 3327300, 0, true], ['EQ-000003', 2268900, 0, false]]);
  assert.deepEqual([env.filas('equipos').map((x) => x.estado), env.filas('movimientos_caja').length], [['consignado', 'consignado', 'consignado', 'disponible'], 0]);
  assert.deepEqual([cargar(env, hojas).entregas.cambios, cargar(env, { entregas: [e(15, 1, 1863700, { abonado: 900000 }), e(16, 2, 3327300)] }).entregas.problemas], [[], []]);
  // si el archivo dice otra cosa de lo que ya tiene, o el equipo no está para entregar, se dice
  const mal = (...l) => motivos(cargar(env, { entregas: l }).entregas);
  assert.match(mal(e(25, 1, 2000000)), /ya está en consignación con ese cliente, a \$1\.863\.700/);
  assert.match(mal(e(26, 1, 1863700, { abonado: 1500000 })), /en la app ha pagado \$900\.000\. Lo que lleva pagado hoy va en la hoja "Consignación"/);
  assert.match(mal(e(27, 1, 1863700, { cliente: 'CLIENTE DOS' })), /CLIENTE UNO/);
  assert.match(mal(e(28, 4, 1500000, { abonado: 1600000 })), /más que el precio/);
  const parte = cargar(env, { entregas: [e(29, 4, 1500000), e(30, 2, 3327300, { abonado: 0 })] }, false).entregas;
  assert.deepEqual([parte.problemas, parte.cambios.length, parte.avisos[0].detalle.replace(/\$ /g, '$')], [[], 1, 'el IMEI 350000000000002 (fila 30) ya lo tiene en consignación desde el 21-dic-2026 a $3.327.300. Aquí entra el otro']);
  assert.match(mal(e(31, 9, 1500000)), /no está en el inventario/);
  // al venderlo, lo que había pagado cuenta
  const v = env.ok('venderConsignacion', { ids: [c[0].id], tipo: 'credito', pagos: [] });
  assert.equal(v.saldo, 963700);
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
});

test('gastos nuevos: con su categoría, con o sin cuenta, y el que ya está no se repite', () => {
  const env = base(), g = (fila, que, valor, mas) => ({ fila, fecha: '2026-12-09', que, valor, categoria: CATEGORIA, ...mas });
  env.ok('guardarGasto', { fecha: '2026-12-09', descripcion: 'Mensajería', categoria_id: env.filas('categorias_gasto').find((c) => c.nombre === CATEGORIA).id, monto: 145000 });
  const hojas = { gastos_nuevos: [g(5, 'Arriendo de la bodega', 1318700), g(6, 'Arriendo de la bodega', 1318700), g(7, 'mensajería', '145.000'), g(8, 'Servicio técnico', 500000, { desde: 'Efectivo' })] };
  const r = cargar(env, hojas).gastos_nuevos;
  assert.deepEqual([r.problemas, r.cambios.map((c) => c.fila)], [[], [5, 6, 8]]);
  assert.equal(r.cambios[0].detalle, '$1.318.700 del 9-dic-2026 en ' + CATEGORIA + ', sin sacarlo de ninguna cuenta');
  assert.deepEqual([env.saldo('Efectivo'), env.filas('gastos').filter((x) => x.valor === 1318700).length], [-500000, 2]);
  assert.deepEqual([cargar(env, hojas).gastos_nuevos.cambios, cargar(env, { gastos_nuevos: hojas.gastos_nuevos.map((x) => ({ ...x, fila: x.fila + 20 })) }).gastos_nuevos.cambios], [[], []]);
  assert.match(motivos(cargar(env, { gastos_nuevos: [g(40, 'Servicio técnico', 500000, { desde: 'Bancolombia' })] }).gastos_nuevos), /ya está en la app, pagado desde Efectivo\. Si salió de Bancolombia/);
  assert.match(motivos(cargar(env, { gastos_nuevos: [{ ...hojas.gastos_nuevos[3], valor: 550000 }] }).gastos_nuevos), /le cambió el valor \(antes: \$500\.000\)\. Lo que ya entró se corrige en la app, en Finanzas › Gastos/);
  const falta = (mas) => motivos(cargar(env, { gastos_nuevos: [g(50, 'Otro', 90000, mas)] }, false).gastos_nuevos);
  assert.deepEqual([{ que: '' }, { fecha: '' }, { valor: '' }, { categoria: '' }, { categoria: 'No existe' }, { desde: 'Wallet USDT' }].map((x) => falta(x).split(/[.:]/)[0]),
    ['Falta la descripción', 'Falta la fecha del gasto', 'Falta el valor del gasto', 'Falta la categoría', 'No existe la categoría "No existe"', 'Los gastos en USDT regístrelos en la app, con su tasa']);
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
});

test('facturas nuevas: las filas de un mismo número son una sola factura aunque ordenen la hoja; si una dice otra cosa no entra ninguna', () => {
  const v = (fila, n, numero, mas) => ({ fila, fecha: '2026-12-18', cliente: 'CLIENTE UNO', imei: '35000000000000' + n, precio: 1000000 * n, forma: 'Crédito', numero, ...mas });
  const env = base([0, 0, 0, 0]), facturas = () => env.filas('ventas').map((x) => [String(x.numero), x.total_cop]);
  // un dato distinto en una sola fila: no queda media factura, y el número sigue libre para subirla bien
  const mala = cargar(env, { ventas: [v(5, 1, '801'), v(6, 2, '801', { forma: 'Contado', medio: 'Efectivo' }), v(7, 3, '801')] }).ventas;
  assert.deepEqual([mala.cambios, mala.problemas.map((p) => p.fila), facturas()], [[], ['5, 6, 7'], []]);
  assert.equal(motivos(mala), 'Las filas de la factura 801 no dicen lo mismo. Contado o crédito: la fila 6 dice Contado y las demás Crédito. Escríbalo igual en todas; si son dos facturas, póngales números distintos. Mientras tanto no entra ninguno de sus 3 equipos.');
  // la que se señala es la distinta, aunque sea la primera
  assert.match(motivos(cargar(env, { ventas: [v(5, 1, '801', { fecha: '17/12/2026', cliente: 'CLIENTE DOS' }), v(6, 2, '801'), v(7, 3, '801', { fecha: '18/12/2026' })] }, false).ventas), /no dicen lo mismo\. Fecha: la fila 5 dice 17-dic-2026 y las demás 18-dic-2026\. Cliente: la fila 5 dice CLIENTE DOS y las demás CLIENTE UNO\. Escríbalo/);
  const r = cargar(env, { ventas: [v(5, 1, '801'), v(6, 4, '802'), v(7, 2, '#801'), v(8, 3, '801')] }).ventas;
  assert.deepEqual([r.problemas, r.cambios.map((c) => c.fila), facturas()], [[], ['5, 7, 8', '6'], [['801', 6000000], ['802', 4000000]]]);
  // una fila que no se puede detiene la factura, y dice que basta con esa
  const env2 = base([0, 0, 0]), otra = cargar(env2, { ventas: [v(5, 1, '801'), v(6, 9, '801')] }).ventas;
  assert.match(motivos(otra), /^El IMEI 350000000000009 no está en el inventario\..* Por la fila 6 no entra ninguno de los 2 equipos de esa factura: corríjala, o bórrela si sobra, y suba el archivo otra vez\.$/);
  assert.equal(env2.filas('ventas').length, 0);
});

test('facturas nuevas de contado: el pago completo en una sola fila es el de toda la factura', () => {
  const v = (fila, n, mas) => ({ fila, fecha: '2026-12-18', cliente: 'CLIENTE UNO', imei: '35000000000000' + n, precio: 1500000, forma: 'Contado', ...mas });
  [{}, { medio: 'Efectivo' }].forEach((resto) => {
    const env = conDeuda(base([0, 0, 0, 0])), hojas = { ventas: [v(5, 1, { abono: 4500000, medio: 'Efectivo' }), v(6, 2, resto), v(7, 4, resto)] };
    assert.match(detalles(cargar(env, hojas).ventas), /por \$4\.500\.000, pagada$/);
    assert.deepEqual([env.saldo('Efectivo'), env.filas('ventas').map((x) => x.saldo)], [4500000, [5000000, 10000000, 0]], 'la plata cuenta una sola vez');
    const otra = cargar(env, { ventas: hojas.ventas.map((x) => ({ ...x, fila: x.fila + 30 })) }).ventas;
    assert.deepEqual([otra.cambios, otra.problemas], [[], []]);
  });
  // si alcanza para unas y no para otras, lo que falta es de las que no dicen nada: no queda plata de más a favor
  const env = conDeuda(base([0, 0, 0, 0]));
  assert.match(detalles(cargar(env, { ventas: [v(5, 1, { abono: 3000000, medio: 'Efectivo' }), v(6, 2, { medio: 'Bancolombia' }), v(7, 4, {})] }).ventas), /por \$4\.500\.000, pagada$/);
  assert.deepEqual([env.saldo('Efectivo'), env.saldo('Bancolombia'), env.filas('ventas').map((x) => x.saldo)], [3000000, 1500000, [5000000, 10000000, 0]]);
  const falta = base();
  assert.match(motivos(cargar(falta, { ventas: [v(5, 1, { abono: 1500000, medio: 'Efectivo' }), v(6, 2)] }).ventas), /^Diga en "Medio de pago" por dónde pagó la fila 6\. Si todavía debe, escriba "Crédito"\. Por la fila 6 no entra ninguno de los 2 equipos/);
});

test('facturas nuevas: si parte ya se vendió en la app, entran los demás y se dice cuáles no', () => {
  const v = (fila, n, mas) => ({ fila, fecha: '2026-12-18', cliente: 'CLIENTE UNO', imei: '35000000000000' + n, precio: 1500000, forma: 'Crédito', numero: '801', ...mas });
  const env = base([0, 0, 0, 0]);
  env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', fecha: '2026-12-19', lineas: [{ equipo_id: 'EQ-000002', precio_cop: 1450000 }] });
  const hojas = { ventas: [v(5, 1), v(6, 2), v(7, 3)] }, r = cargar(env, hojas).ventas;
  assert.deepEqual([r.problemas, env.filas('ventas').map((x) => [String(x.numero), x.total_cop])], [[], [['0001', 1450000], ['801', 3000000]]]);
  assert.equal(r.avisos[0].detalle.replace(/\$ /g, '$'), 'el IMEI 350000000000002 (fila 6) ya está en la factura 0001 a $1.450.000. Aquí entran los otros 2');
  const otra = cargar(env, hojas).ventas;
  assert.deepEqual([otra.cambios, otra.problemas], [[], []]);
  // a una que ya está con ese número no se le agregan equipos: con otro número sí entra
  assert.match(motivos(cargar(env, { ventas: hojas.ventas.concat(v(8, 4)) }).ventas), /^La factura 801 ya está en la app y no se le pueden agregar equipos\. Para cobrarle a CLIENTE UNO el de la fila 8, póngale otro número, por ejemplo 801B\.$/);
  assert.deepEqual(cargar(env, { ventas: hojas.ventas.concat(v(8, 4, { numero: '801B' })) }).ventas.problemas, []);
  assert.deepEqual(env.filas('ventas').map((x) => String(x.numero)), ['0001', '801', '801B']);
  // el aviso de precio bajo nombra su fila, no la del que ya estaba
  const bajo = base([1000000, 1000000, 9000000]); bajo.venta('TE-000001', [['EQ-000001', 1500000]]);
  assert.match(detalles(cargar(bajo, { ventas: [v(5, 1), v(6, 2), v(7, 3)] }).ventas), /revise el precio de la fila 7: queda por debajo/);
  // el abono escrito en la fila del que ya estaba no se pierde callado
  const dos = base(); dos.venta('TE-000001', [['EQ-000001', 1500000]]);
  assert.match(motivos(cargar(dos, { ventas: [v(5, 1, { abono: 500000, medio: 'Efectivo' }), v(6, 2)] }).ventas), /fila 5\) ya está vendido en la app, y en esa fila está el abono\. Pase ese abono a otra fila de la misma factura y borre la fila 5\.$/);
  assert.deepEqual(env.ok('revisarDatos').problemas, []);
});

test('un pago que ya se había anotado en la app con otra fecha, otro valor o en otra factura se avisa antes de descontarlo dos veces', () => {
  const a = (fila, valor, mas) => ({ fila, fecha: '2026-12-17', cliente: 'CLIENTE UNO', valor, ...mas }), avisos = (h) => h.avisos.map((x) => x.detalle.replace(/\$ /g, '$')).join('\n');
  const env = conDeuda(base());
  env.ok('registrarAbono', { cliente_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1200000, fecha: '2026-12-18' });
  env.ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: env.cuenta('Efectivo'), monto: 300000, fecha: '2026-12-18' });
  const suelto = 'en la app CLIENTE UNO ya tiene un abono que este archivo no trae igual: $1.200.000 del 18-dic-2026. Si es la misma plata, se le descontaría dos veces: deje solo uno';
  assert.equal(avisos(cargar(env, { abonos: [a(5, 1200000), a(6, 800000)] }, false).abonos), suelto, 'una vez por cliente');
  assert.equal(avisos(cargar(env, { facturas: [{ fila: 5, id: 'VE-000002', que: '902', debe: 10000000, saldo: 8800000 }] }, false).facturas), suelto);
  assert.equal(avisos(cargar(env, { abonos: [a(5, 1200000, { fecha: '2026-12-18' }), a(6, 800000)] }, false).abonos), '', 'si viene igual, es ese y no se repite');
  // la plantilla descargada después de anotarlo ya lo tenía en cuenta
  const conPlantilla = env.ok('cargarDatos', { hojas: { facturas: [{ fila: 5, id: 'VE-000002', que: '902', debe: 10000000, saldo: 8800000 }] }, originales: { fecha: '2099-01-01 00:00', hojas: {} } }).hojas[0];
  assert.deepEqual([conPlantilla.cambios.length, conPlantilla.avisos], [1, []]);
  // lo que la hoja Facturas bajó no es un abono; uno igual del mismo día seguramente es esa plata: no entra solo
  const dos = conDeuda(base()), hoy = dos.ctx.hoyISO_(), saldos = () => dos.filas('ventas').map((x) => x.saldo), facturas = [{ fila: 5, id: 'VE-000001', que: '901', debe: 5000000, saldo: 3000000 }];
  const juntos = cargar(dos, { facturas, abonos: [a(5, 2000000, { fecha: hoy })] }).abonos;
  assert.deepEqual([juntos.cambios, saldos()], [[], [3000000, 10000000]]);
  assert.match(motivos(juntos), /^Ese día la app ya le bajó \$2\.000\.000 a la factura 901, al poner su saldo al día desde el Excel\. Si es este mismo pago, borre esta fila; si es otro, regístrelo en la app, en Cartera › Abonos\.$/);
  // de otro día, de otro valor o para otra factura sí entra, y se avisa lo que ya le había bajado
  assert.match(avisos(cargar(dos, { abonos: [a(5, 2000000)] }, false).abonos), /\$2\.000\.000 del .+ \(saldo puesto con otro Excel\)/);
  assert.deepEqual([cargar(dos, { abonos: [a(5, 2000000, { fecha: hoy, factura: '902' })] }).abonos.problemas, saldos()], [[], [3000000, 8000000]]);
  // el que hizo la versión anterior del servidor no traía la marca
  const vieja = conDeuda(base());
  vieja.abono({ tercero_id: 'TE-000001', monto: 2000000, venta_id: 'VE-000001', solo_esa: true, origen: 'migracion', nota: 'saldo puesto al día desde el Excel' });
  assert.deepEqual(cargar(vieja, { facturas: [{ ...facturas[0], debe: 3000000, saldo: 4500000 }] }).facturas.problemas, []);
  assert.deepEqual([vieja.filas('ventas')[0].total_cop, vieja.filas('ventas')[0].saldo], [5000000, 4500000]);
  // el mismo pago en las dos hojas, también cuando el abono dice la factura
  const tres = cargar(conDeuda(base()), { facturas: [{ fila: 5, id: 'VE-000001', que: '901', debe: 5000000, saldo: 4000000 }], abonos: [a(5, 1000000, { factura: '901' }), a(6, 700000, { factura: '902' })] });
  assert.equal(avisos(tres.abonos), 'en la hoja Facturas dice que la 901 debe $4.000.000, y con este abono queda en $3.000.000; si ese saldo ya lo tenía descontado, deje solo uno de los dos');
});

test('facturas: el saldo se puede volver a corregir después de la carga, y lo que sobra de un valor menor se dice', () => {
  const env = conDeuda(base()), v = (id) => { const x = env.filas('ventas').find((y) => y.id === id); return [x.total_cop, x.saldo]; }, f = (mas) => ({ facturas: [{ fila: 5, id: 'VE-000002', que: '902', valor: 10000000, debe: 10000000, valor_nuevo: 9000000, saldo: 5000000, ...mas }] });
  assert.deepEqual(cargar(env, f()).facturas.problemas, []);
  assert.deepEqual(v('VE-000002'), [9000000, 5000000]);
  // la respuesta llegó después: debe más, sin que cambie el valor
  const r = cargar(env, f({ saldo: 6500000 })).facturas;
  assert.deepEqual([r.problemas, detalles(r)], [[], 'debe $6.500.000 (antes $5.000.000)']);
  assert.deepEqual([v('VE-000002'), v('VE-000001')], [[9000000, 6500000], [5000000, 5000000]]);
  assert.deepEqual([cargar(env, f({ saldo: 6500000 })).facturas.cambios, env.ok('revisarDatos').problemas], [[], []]);
  // un abono de verdad no se toca
  env.ok('registrarAbono', { cliente_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 500000, factura_id: 'VE-000002', venta_id: 'VE-000002' });
  assert.match(motivos(cargar(env, f({ saldo: 7000000 })).facturas), /Esa factura cambió en la app después de la última carga/);
  // el valor correcto ya se había puesto en la app: la diferencia es esa, no un abono
  const dos = conDeuda(base()); dos.ok('editarVenta', { id: 'VE-000002', total_cop: 12000000 });
  assert.deepEqual(cargar(dos, { facturas: [{ fila: 5, id: 'VE-000002', que: '902', valor: 10000000, debe: 10000000, valor_nuevo: 12000000, saldo: 4000000 }] }).facturas.problemas, []);
  assert.deepEqual([dos.filas('ventas')[1].total_cop, dos.filas('ventas')[1].saldo], [12000000, 4000000]);
  // con el valor y el saldo a la vez, lo que sobra también se dice
  const tres = conDeuda(base()); tres.abono({ tercero_id: 'TE-000001', fecha: '2026-12-10', monto: 4000000, venta_id: 'VE-000001', origen: 'migracion' });
  assert.match(detalles(cargar(tres, { facturas: [{ fila: 5, id: 'VE-000001', que: '901', debe: 1000000, valor_nuevo: 3000000, saldo: 0 }] }).facturas), /^vale \$3\.000\.000 \(antes \$5\.000\.000\); \$1\.000\.000 quedan para sus otras facturas o a favor · debe \$0/);
});

test('facturas: lo que sobra de una con el valor corregido no cambia el saldo que se escribió para otra, en cualquier orden', () => {
  const una = { id: 'VE-000001', que: '901', debe: 1000000, valor_nuevo: 3000000, saldo: 0 }, otra = { id: 'VE-000002', que: '902', debe: 10000000, saldo: 9000000 };
  [[una, otra], [otra, una]].forEach((l) => {
    const env = conDeuda(base()); env.abono({ tercero_id: 'TE-000001', fecha: '2026-12-10', monto: 4000000, venta_id: 'VE-000001', origen: 'migracion' });
    const r = cargar(env, { facturas: l.map((f, i) => ({ ...f, fila: 5 + i })) }).facturas;
    assert.deepEqual([r.problemas, r.cambios.map((x) => x.fila), env.filas('ventas').map((x) => x.saldo)], [[], [5, 6], [0, 9000000]]);
  });
});

test('deudas de antes: la misma escrita por lo que hoy falta se avisa, y completar una celda no la repite', () => {
  const env = conDeuda(base()), f = (mas) => ({ deudas: [{ fila: 5, fecha: '2026-10-03', cliente: 'CLIENTE DOS', que: '#480 vieja', valor: 2643100, ...mas }] }), n = () => env.filas('ventas').length;
  env.abono({ tercero_id: 'TE-000001', fecha: '2026-12-01', monto: 3500000, venta_id: 'VE-000002', origen: 'migracion' });
  const parecida = cargar(env, { deudas: [{ fila: 5, fecha: '2026-11-20', cliente: 'CLIENTE UNO', que: 'Lo que falta de noviembre', valor: 6500000 }] }, false).deudas;
  assert.match(parecida.avisos[0].detalle, /ya tiene la factura 902 del 2-nov-2026, que vale \$10\.000\.000 y debe \$6\.500\.000\. Si es la misma deuda, borre esta fila$/);
  assert.deepEqual([cargar(env, f()).deudas.cambios.length, n()], [1, 3]);
  env.ok('editarVenta', { id: 'VE-000003', observacion: 'Computador que llevó en octubre' });
  assert.match(motivos(cargar(env, f({ debe: 1200000 })).deudas), /^Esa deuda ya está en la app con el número ANT-1 y hoy debe \$2\.643\.100\. Si debe otra cosa/);
  assert.deepEqual([cargar(env, f({ debe: 2643100 })).deudas.cambios, n()], [[], 3]);
  // el número no se le puede poner después
  const dos = base(); cargar(dos, f());
  assert.equal(motivos(cargar(dos, f({ numero: '480' })).deudas), 'Esa deuda ya está en la app con el número ANT-1, y el número de una factura no se cambia. Deje esa celda como estaba.');
  assert.equal(dos.filas('ventas').length, 1);
});

test('lo que se parece a algo que ya está en la app se avisa: una deuda, un gasto, otra cuenta, un equipo', () => {
  const avisos = (h) => h.avisos.map((x) => x.detalle.replace(/\$ /g, '$')).join('\n'), env = conDeuda(base([1000000, 0, 0]));
  assert.equal(avisos(cargar(env, { deudas: [{ fila: 5, fecha: '2026-11-28', cliente: 'CLIENTE UNO', que: 'Equipos de noviembre', valor: 5000000 }] }, false).deudas), 'CLIENTE UNO ya tiene la factura 901 del 2-nov-2026, que vale $5.000.000 y debe $5.000.000. Si es la misma deuda, borre esta fila');
  const cat = env.filas('categorias_gasto').find((x) => x.nombre === CATEGORIA).id, g = (fila, que, valor, fecha) => ({ fila, que, valor, fecha, categoria: CATEGORIA });
  env.ok('guardarGasto', { fecha: '2026-12-10', descripcion: 'Aseo', categoria_id: cat, monto: 90000 });
  const gastos = cargar(env, { gastos_nuevos: [g(5, 'Aseo del local', 90000, '2026-12-12'), g(6, 'Aseo del local', 90000, '2026-12-15'), g(7, 'aseo', 90000, '2026-12-10')] }, false).gastos_nuevos;
  assert.deepEqual([gastos.cambios.map((x) => x.fila), gastos.avisos], [[5, 6], []], 'si el archivo trae ese gasto en su propia fila, es otro');
  assert.equal(avisos(cargar(env, { gastos_nuevos: [g(5, 'Aseo del local', 90000, '2026-12-12'), g(6, 'Aseo del local', 90000, '2026-12-15')] }, false).gastos_nuevos), 'en la app ya hay un gasto de $90.000 del 10-dic-2026, "Aseo". Si es el mismo, borre esta fila');
  // la plata que está en otra cuenta que el archivo no trae
  env.ok('guardarCuenta', { nombre: 'Caja', tipo: 'efectivo', moneda: 'COP', saldo_inicial: 700000, fecha_saldo: '2026-12-15' });
  const cuentas = cargar(env, { cuentas: [{ fila: 5, nombre: 'Bancolombia', saldo: 1000000, fecha: '2026-12-20' }, { fila: 6, nombre: 'Efectivo' }] }, false).cuentas;
  assert.equal(avisos(cuentas), 'la app también tiene Caja, con $700.000, y este archivo no la trae. Si es la misma plata de una de este archivo, se contaría dos veces: deje solo una (borre aquí esa fila, o desactive la otra en Finanzas › Medios de pago)');
  // equipos: ya vendido en la app, en otro estado del que decía el archivo, o el IMEI bueno ya está en otro
  env.venta('TE-000004', [['EQ-000001', 1500000]]);
  const eq = cargar(env, { equipos: [
    { fila: 5, id: 'EQ-000001', imei: '350000000000001', estado: 'Disponible', donde: 'Se vendió antes de la app' }, { fila: 6, id: 'EQ-000002', imei: '350000000000002', estado: 'En servicio técnico', donde: 'Se vendió antes de la app' },
    { fila: 7, id: 'EQ-000003', imei: '350000000000003', imei_nuevo: '350000000000001' }] }).equipos;
  assert.equal(avisos(eq), 'en la app está vendido en la factura 0001, a nombre de CLIENTE DOS. Si ya se le cobraba dentro de otra factura, réstele $1.500.000 a esa otra: en la hoja Facturas, columna "Valor correcto"\nel archivo dice que en la app está "En servicio técnico", pero hoy está disponible en BODEGA UNO. Si todavía lo tiene, borre esta fila');
  assert.deepEqual([eq.cambios.map((x) => x.fila), eq.iguales], [[6], 1], 'un aviso solo no cuenta como cambio');
  assert.match(motivos(eq), /^El IMEI 350000000000001 ya está en la app en otro equipo, que hoy está vendido en la factura 0001, a nombre de CLIENTE DOS\. Entonces este quedó repetido: ábralo en Inventario, toque "Sacar del inventario" y elija "Se registró por error"\.$/);
});

test('una versión nueva del mismo archivo: lo que se quitó o se corrigió en otra fila sigue en la app, y se dice', () => {
  const env = conDeuda(base([0, 0, 0])), avisos = (r) => Object.values(r).flatMap((h) => h.avisos).map((x) => x.que + ': ' + x.detalle.replace(/\$ /g, '$')).join('\n');
  const a = (fila, valor, fecha) => ({ fila, fecha, cliente: 'CLIENTE UNO', valor }), g = (fila, que, valor) => ({ fila, que, valor, fecha: '2026-12-10', categoria: CATEGORIA });
  const hojas = { abonos: [a(5, 1000000, '2026-12-17'), a(6, 2500000, '2026-12-18')], gastos_nuevos: [g(5, 'Bolsas', 40000), g(6, 'Aseo', 90000)], ventas: [{ fila: 5, fecha: '2026-12-18', cliente: 'CLIENTE DOS', imei: '350000000000001', precio: 1500000, forma: 'Crédito' }, { fila: 6, fecha: '2026-12-19', cliente: 'CLIENTE DOS', imei: '350000000000002', precio: 1600000, forma: 'Crédito' }] };
  assert.equal(avisos(cargar(env, hojas)), '');
  // con una fila nueva arriba, el abono corregido queda en otra fila: entra como otro y se avisa por los dos lados
  const nueva = { abonos: [a(5, 300000, '2026-12-16'), a(6, 1000000, '2026-12-17'), a(7, 2000000, '2026-12-18')], gastos_nuevos: [g(5, 'Bolsas', 40000)], ventas: [hojas.ventas[0]] };
  assert.equal(avisos(cargar(env, nueva, false)), ['CLIENTE DOS'].map(() => 'Una fila que ya no está: se había cargado y este archivo ya no la trae: CLIENTE DOS · 350000000000002. En la app sigue: si estaba mal, quítelo también allá, en esa factura').concat(
    'CLIENTE UNO · abono: en la app CLIENTE UNO ya tiene un abono que este archivo no trae igual: $2.500.000 del 18-dic-2026. Si es la misma plata, se le descontaría dos veces: deje solo uno',
    'Una fila que ya no está: se había cargado y este archivo ya no la trae: CLIENTE UNO · $2.500.000 · 18-dic-2026. En la app sigue: si estaba mal, quítelo también allá, en Cartera › Abonos (anule ese abono y regístrelo bien)',
    'Una fila que ya no está: se había cargado y este archivo ya no la trae: Aseo · $90.000 · 10-dic-2026. En la app sigue: si estaba mal, quítelo también allá, en Finanzas › Gastos').join('\n'));
  // ya quitado en la app, o en un archivo que no es una versión del mismo, no hay nada que decir
  env.ok('anularAbono', { id: env.filas('abonos').find((x) => x.monto_cop === 2500000).id, motivo: 'estaba mal' });
  assert.doesNotMatch(avisos(cargar(env, { abonos: nueva.abonos }, false)), /2\.500\.000/);
  assert.equal(avisos(cargar(env, { gastos_nuevos: [g(45, 'Cinta', 25000)] }, false)), '');
  // la única fila de su hoja, corregida y en otro renglón: la misma cosa con otro valor también se dice
  const una = base(), d = (fila, valor, que) => ({ deudas: [{ fila, fecha: '2026-12-04', cliente: 'CLIENTE DOS', que: que || 'Computador', valor }] });
  cargar(una, d(5, 2843300));
  assert.match(avisos(cargar(una, d(8, 2800000), false)), /^Una fila que ya no está: .+ CLIENTE DOS · Computador · \$2\.843\.300 · 4-dic-2026\. En la app sigue/);
  assert.doesNotMatch(avisos(cargar(una, d(8, 2800000, 'Impresora'), false)), /ya no/);
});

test('facturas nuevas: un equipo que está en consignación detiene la factura y dice en qué fila va', () => {
  const env = base(); env.ok('entregarConsignacion', { cliente_id: 'TE-000004', fecha: '2026-12-05', equipos: [{ equipo_id: 'EQ-000002', precio_pactado: 2500000 }] });
  const v = (n) => ({ fila: 4 + n, fecha: '2026-12-18', cliente: 'CLIENTE UNO', imei: '35000000000000' + n, precio: 3500000, forma: 'Crédito', numero: '801' });
  assert.match(motivos(cargar(env, { ventas: [v(1), v(2), v(3)] }).ventas), /^El equipo 350000000000002 está en consignación con CLIENTE DOS\. Si él lo compró, facture desde Cartera › Consignación; si no, recíbalo de vuelta primero\. Por la fila 6 no entra ninguno de los 3 equipos de esa factura: corríjala, o bórrela si sobra/);
  assert.equal(env.filas('ventas').length, 0);
});

test('facturas: lo que sobra de una no deja a otra debiendo menos de lo que se escribió, sin decirlo', () => {
  // la 901 vale 5 y no 10: de los 6 que le habían pagado sobra 1, que pasa a la 902
  const deudas = () => { const env = base(); env.sembrar('ventas', [['901', 10000000, 4000000], ['902', 8000000, 3000000]].map(([numero, total_cop, saldo], i) => ({ id: 'VE-00000' + (i + 1), numero, fecha: '2026-11-0' + (i + 1), cliente_id: 'TE-000001', tipo: 'credito', total_cop, saldo, estado: 'abierta', origen: 'migracion' }))); return env; };
  const a = (fila) => ({ fila, id: 'VE-000001', que: '901', valor_nuevo: 5000000, saldo: 0, debe: 4000000 }), b = (fila, mas) => ({ fila, id: 'VE-000002', que: '902', debe: 3000000, ...mas });
  const saldos = (env) => env.filas('ventas').map((v) => [v.total_cop, v.saldo]);
  const dice = /^A esta factura le entraron \$1\.000\.000 que sobraron de la 901 y ya debe \$2\.000\.000\. Si está bien, borre el saldo de esta fila; si no, revise lo que ese cliente tiene pagado en la app\.$/;
  [[a(5), b(6, { valor_nuevo: 7000000, saldo: 2500000 })], [b(5, { valor_nuevo: 7000000, saldo: 2500000 }), a(6)]].forEach((facturas) => { // en los dos órdenes lo mismo
    const env = deudas(), r = cargar(env, { facturas }).facturas;
    assert.match(motivos(r), dice); assert.equal(r.cambios.length, 1);
    assert.deepEqual(saldos(env), [[5000000, 0], [8000000, 2000000]]);
  });
  const env = deudas(), r = cargar(env, { facturas: [a(5), b(6, { saldo: 3000000 })] }).facturas; // confirmó el saldo que veía: no se le sube el valor a la factura
  assert.match(motivos(r), dice); assert.deepEqual(saldos(env), [[5000000, 0], [8000000, 2000000]]);
  const bien = deudas(); assert.deepEqual(cargar(bien, { facturas: [b(5, { saldo: 1500000 }), a(6)] }).facturas.problemas, []); // si debe menos, se le baja lo que falta
  assert.deepEqual(saldos(bien), [[5000000, 0], [8000000, 1500000]]);
});

test('abonos: dos iguales el mismo día, cada uno a su cuenta y a su factura, vengan en el orden que vengan', () => {
  const p = (fila, mas) => ({ fila, fecha: '2026-12-18', cliente: 'CLIENTE UNO', valor: 2000000, ...mas });
  const A = { medio: 'Efectivo' }, B = { medio: 'Bancolombia' };
  [[A, B], [B, A]].forEach((l) => {
    const env = conDeuda(base([0, 0, 0])); env.ok('registrarAbono', { cliente_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 2000000, fecha: '2026-12-18' });
    const r = cargar(env, { abonos: l.map((x, i) => p(5 + i, x)) }).abonos;
    assert.deepEqual([r.problemas, r.cambios.length, env.saldo('Efectivo'), env.saldo('Bancolombia')], [[], 1, 2000000, 2000000]);
  });
  const F = { factura: '901' }, G = { factura: '902' };
  [[F, G], [G, F]].forEach((l) => {
    const env = conDeuda(base()); env.ok('registrarAbono', { cliente_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 2000000, fecha: '2026-12-18', venta_id: 'VE-000001' });
    const r = cargar(env, { abonos: l.map((x, i) => p(5 + i, x)) }).abonos;
    assert.deepEqual([r.problemas, r.cambios.length], [[], 1]);
    assert.deepEqual(env.filas('abonos').filter((x) => !x.anulado).map((x) => x.monto_cop), [2000000, 2000000]);
    assert.match(r.cambios[0].detalle, /factura 902: \$2\.000\.000/);
  });
});

test('lo que la app anota sola como pagado antes no se confunde con un abono de este archivo', () => {
  const env = base(); env.sembrar('ventas', [{ id: 'VE-000001', numero: '901', fecha: '2026-12-15', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 10000000, saldo: 8000000, estado: 'abierta', origen: 'migracion' }]);
  env.ok('registrarAbono', { cliente_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1000000, fecha: '2026-12-18' }); // al tocarla, la app anota los 2.000.000 que ya venían pagados
  assert.ok(env.filas('abonos').some((x) => x.nota === 'pagado antes de esta app' && x.monto_cop === 2000000));
  const abonos = [{ fila: 5, fecha: '2026-12-15', cliente: 'CLIENTE UNO', valor: 2000000 }, { fila: 6, fecha: '2026-12-18', cliente: 'CLIENTE UNO', valor: 1000000 }];
  const r = cargar(env, { abonos }).abonos;
  assert.deepEqual([r.problemas, r.cambios.map((x) => x.fila), r.iguales], [[], [5], 1]);
  const dice = 'la factura 901, de ese mismo día, ya venía con $2.000.000 pagados de antes de esta app; si es este mismo pago, borre esta fila';
  assert.deepEqual(r.avisos.map((x) => x.detalle), [dice], 'entra, pero se avisa que puede ser la misma plata');
  assert.equal(env.filas('ventas')[0].saldo, 5000000);
  // se avisa igual aunque la app no haya tenido que anotarlo todavía; con otro valor u otro día, no
  const suelta = (mas) => { const e = base(); e.sembrar('ventas', [{ id: 'VE-000001', numero: '901', fecha: '2026-12-15', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 10000000, saldo: 8000000, estado: 'abierta', origen: 'migracion' }]); return cargar(e, { abonos: [{ fila: 5, fecha: '2026-12-15', cliente: 'CLIENTE UNO', valor: 2000000, ...mas }] }).abonos.avisos.map((x) => x.detalle); };
  assert.deepEqual([suelta({}), suelta({ valor: 2100000 }), suelta({ fecha: '2026-12-16' })], [[dice], [], []]);
});

test('deudas de antes: dos parecidas del mismo archivo son dos deudas, vengan en el orden que vengan', () => {
  const f = (fila, que, numero) => ({ fila, fecha: '2026-10-02', cliente: 'CLIENTE UNO', que, valor: 1300000, ...(numero ? { numero } : {}) });
  [[['Cable', '480'], ['Cable']], [['Cable'], ['Cable', '480']], [['Reloj negro'], ['Reloj']], [['Reloj'], ['Reloj negro']]].forEach((l) => {
    const env = base(), hojas = { deudas: l.map((x, i) => f(5 + i, x[0], x[1])) }, r = cargar(env, hojas).deudas;
    assert.deepEqual([r.problemas, r.cambios.length, env.filas('ventas').length], [[], 2, 2], l.join());
    assert.equal(r.avisos.length, 1, 'y se avisa que valen lo mismo');
    // las mismas dos, en otro archivo y al revés: cada una con la suya
    const otra = cargar(env, { deudas: l.map((x, i) => f(35 - i, x[0], x[1])).reverse() }).deudas;
    assert.deepEqual([otra.problemas, otra.cambios.length, env.filas('ventas').length], [[], 0, 2], l.join());
  });
});

test('facturas nuevas: "Crédito" con medio de pago se pregunta; un 0 es que no abonó; el pago de los que ya están no entra dos veces', () => {
  const im = (n) => '35000000000000' + n, f = (fila, n, mas) => ({ fila, fecha: '2026-12-15', cliente: 'CLIENTE UNO', imei: im(n), precio: (n + 1) * 1000000, forma: 'Crédito', ...mas });
  const env = base(), r = cargar(env, { ventas: [f(5, 1, { medio: 'Efectivo' })] }).ventas;
  assert.match(motivos(r), /^La fila 5 dice "Crédito", pero trae medio de pago \(Efectivo\)\. Si ya la pagó toda, escriba "Contado"; si abonó una parte, escriba cuánto en "¿Cuánto abonó\?"; si la debe toda, borre el medio de pago\.$/);
  assert.deepEqual([r.cambios, env.filas('ventas')], [[], []]);
  const cero = cargar(env, { ventas: [f(5, 1, { abono: 0 })] }).ventas; assert.deepEqual([cero.problemas, env.filas('ventas').map((v) => v.saldo)], [[], [2000000]]);
  const contado = base(); cargar(contado, { ventas: [f(5, 1, { forma: 'Contado', abono: 5000000, medio: 'Efectivo' }), f(6, 2, { forma: 'Contado', abono: '0' })] });
  assert.deepEqual([contado.filas('ventas').map((v) => [v.total_cop, v.saldo]), contado.saldo('Efectivo')], [[[5000000, 0]], 5000000]);
  // uno ya se vendió en la app, y la fila del otro trae el pago de los dos
  const uno = base(); uno.ok('crearVenta', { cliente_id: 'TE-000001', fecha: '2026-12-15', tipo: 'contado', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 2000000 }], pagos: [{ medio_id: uno.cuenta('Efectivo'), monto: 2000000 }], confirmar_minimo: true });
  const dos = (abono) => cargar(uno, { ventas: [f(5, 1, { forma: 'Contado' }), f(6, 2, { forma: 'Contado', abono, medio: 'Efectivo' })] }).ventas;
  assert.match(motivos(dos(5000000)), /^Aquí pagan \$2\.000\.000 más de lo que vale el equipo que falta: .* el IMEI 350000000000001 ya está en la 0001\. Deje en "¿Cuánto abonó\?" solo lo que pagó por el que falta\.$/);
  assert.equal(uno.saldo('Efectivo'), 2000000);
  assert.deepEqual([dos(3000000).problemas, uno.saldo('Efectivo')], [[], 5000000]);
});

test('lo que casi siempre es un descuido se avisa sin impedir la carga: miles abreviados y fechas de hace mucho', () => {
  const env = conDeuda(base());
  const r = cargar(env, {
    facturas: [{ fila: 5, id: 'VE-000001', que: '901', debe: 5000000, saldo: '36.200' }],
    deudas: [{ fila: 5, cliente: 'CLIENTE UNO', que: 'cable', valor: 1500000, debe: 15000 }],
    ventas: [{ fila: 5, fecha: '15/12/2025', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 2000000, forma: 'Crédito', abono: '50.000', medio: 'Efectivo' }],
    abonos: [{ fila: 5, fecha: '2025-12-15', cliente: 'CLIENTE UNO', valor: '20.000' }]
  });
  assert.deepEqual(['facturas', 'deudas', 'ventas', 'abonos'].map((h) => r[h].problemas), [[], [], [], []]);
  assert.equal(r.facturas.avisos[0].detalle, 'que deba $36.200 es muy poco; si quiso decir $36.200.000, escríbalo completo, con todos los ceros');
  assert.match(r.deudas.avisos[0].detalle, /^que deba \$15\.000 es muy poco/);
  assert.equal(r.ventas.avisos[0].detalle, 'revise la fecha: quedaría del 15-dic-2025 · que el abono de la fila 5 sea de $50.000 es muy poco; si quiso decir $50.000.000, escríbalo completo, con todos los ceros');
  assert.match(r.abonos.avisos[0].detalle, /revise la fecha: quedaría del 15-dic-2025 · que el abono sea de \$20\.000 es muy poco/);
  const bien = base(); // lo de estos días no avisa nada
  assert.deepEqual(cargar(bien, { ventas: [{ fila: 5, fecha: '2026-12-14', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 2000000, forma: 'Crédito', abono: 500000, medio: 'Efectivo' }], abonos: [{ fila: 5, fecha: '2026-12-15', cliente: 'CLIENTE UNO', valor: 100000 }] }).ventas.avisos, []);
});

test('gastos: dos iguales el mismo día, cada uno con su cuenta y su categoría, vengan en el orden que vengan', () => {
  const g = (fila, mas) => ({ fila, fecha: '2026-12-18', que: 'Domicilio', valor: 25000, categoria: 'Transporte', ...mas }), A = { desde: 'Efectivo' }, B = { desde: 'Bancolombia' };
  [[A, B], [B, A]].forEach((l) => {
    const env = base([0, 0, 0]), nombre = env.filas('categorias_gasto').find((x) => x.nombre && !/4x1000|inter/i.test(x.nombre)).nombre;
    cargar(env, { cuentas: [{ fila: 6, nombre: 'Efectivo', saldo: 1000000, fecha: '2026-12-01' }, { fila: 7, nombre: 'Bancolombia', saldo: 1000000, fecha: '2026-12-01', gmf: 'No' }], gastos_nuevos: [g(5, { categoria: nombre, ...A })] });
    const r = cargar(env, { gastos_nuevos: l.map((x, i) => g(15 + i, { categoria: nombre, ...x })) }).gastos_nuevos;
    assert.deepEqual([r.problemas, r.cambios.length, env.saldo('Efectivo'), env.saldo('Bancolombia')], [[], 1, 975000, 975000]);
  });
});

test('cuentas: si los saldos son de días distintos se avisa desde cuándo contaría el resumen', () => {
  const env = base(), f = (fila, nombre, fecha, mas) => ({ fila, nombre, saldo: 1000000, fecha, ...mas });
  const desde = () => String(env.filas('parametros').find((p) => p.clave === 'fecha_saldos_iniciales').valor).slice(0, 10);
  const igual = cargar(env, { cuentas: [f(5, 'Bancolombia', '2026-12-15'), f(6, 'Efectivo', '2026-12-15')] }).cuentas; assert.deepEqual([igual.avisos, desde()], [[], '2026-12-15']);
  const r = cargar(env, { cuentas: [f(5, 'Bancolombia', '2026-12-15'), f(6, 'Efectivo', '2026-12-15'), f(7, 'Wallet USDT', '2026-12-14', { saldo: 500, tasa: 3600, moneda: 'USDT' })] }).cuentas;
  assert.deepEqual(r.avisos.map((x) => [x.que, x.detalle]), [['Fecha de los saldos', 'Wallet USDT tiene el saldo del 14-dic-2026, y Bancolombia el del 15-dic-2026, Efectivo el del 15-dic-2026. El resumen del negocio contaría desde la más vieja: si todos son del mismo corte, póngales la misma fecha']]);
  assert.equal(desde(), '2026-12-14');
  assert.deepEqual(cargar(env, { cuentas: [f(8, 'Nequi', '2026-12-16', { tipo: 'Banco' })] }).cuentas.avisos.map((x) => x.que).filter((x) => x === 'Fecha de los saldos'), [], 'una cuenta que empieza después no mueve el resumen');
});
