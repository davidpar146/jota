'use strict';
/** Lista de precios, precio fijo, márgenes y protección de la ganancia. Datos ficticios; las cuentas están hechas a mano en los comentarios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN, ASISTENTE } = require('./base');

const SECRETO = /costo|margen|m[ií]nim|utilidad|ganancia|"calculado":|usdt/i;
const fila = (env, data, sesion) => env.ok('listaPrecios', data || {}, sesion).productos[0];
const precio = (env, eq, cliente) => env.ok('cotizar', { cliente_id: cliente || '', equipos: [eq] }).equipos[0];
const historial = (env) => env.ok('getMargenes').historial;
const corto = (h) => [h.tercero || h.regla, h.anterior_tipo, h.anterior_valor, h.tipo, h.valor].map((v) => (v === null ? '' : v)).join('|');

test('lista general: una fila por producto y el precio sale de la unidad más costosa', () => {
  const env = base(); // costos 1.000.000, 2.000.000 y 3.000.000; margen de la lista 5 %; protección 0 %
  const l = env.ok('listaPrecios');
  assert.equal(l.productos.length, 1);
  assert.equal([l.tasa, l.cliente, l.margen_tipo, l.margen_valor].join('|'), '3700||pct|5');
  const p = l.productos[0];
  // promedio (1+2+3)/3 = 2.000.000; referencia 3.000.000; 3.000.000 × 1,05 = 3.150.000; ganancia 150.000 = 5 %
  assert.deepEqual([p.unidades, p.costo_promedio, p.costo_ref, p.minimo, p.precio, p.utilidad, p.utilidad_pct, p.origen_precio, p.precio_lista, p.calculado],
    [3, 2000000, 3000000, 3000000, 3150000, 150000, 5, 'calculado', null, 3150000]);
  // si el dólar sube, manda lo que costaría reponerlo: 900 USDT × 3.700 = 3.330.000; × 1,05 = 3.496.500 → 3.500.000
  env.sembrar('equipos', [{ id: 'EQ-000009', imei: '350000000000009', producto_id: 'PR-000001', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_usdt: 900, costo_cop: 3000000, costo_total: 3000000 }]);
  assert.deepEqual([fila(env).costo_ref, fila(env).precio, fila(env).utilidad], [3330000, 3500000, 170000]);
});

test('lista para un cliente: usa su margen; los que están en servicio técnico solo si se piden', () => {
  const env = base();
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'cop', margen_valor: 73000 }] });
  const l = env.ok('listaPrecios', { cliente_id: 'TE-000001' });
  // 3.000.000 + 73.000 = 3.073.000 → 3.080.000; ganancia 80.000 / 3.000.000 = 2,67 %
  assert.deepEqual([l.cliente, l.margen_tipo, l.margen_valor, l.productos[0].precio, l.productos[0].utilidad, l.productos[0].utilidad_pct], ['CLIENTE UNO', 'cop', 73000, 3080000, 80000, 2.67]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { estado: 'reparacion' }));
  // sin el de 3.000.000 el más costoso es el de 2.000.000: 2.100.000
  assert.deepEqual([fila(env).unidades, fila(env).precio], [2, 2100000]);
  assert.deepEqual([fila(env, { incluir_reparacion: true }).unidades, fila(env, { incluir_reparacion: true }).precio], [3, 3150000]);
  assert.equal(env.ok('listaPrecios', { categoria: 'ipad' }).productos.length, 0);
  assert.equal(env.ok('listaPrecios', { categoria: 'IPHONE' }).productos.length, 1);
  assert.equal(env.falla('listaPrecios', { cliente_id: 'TE-000099' }), 'VALIDATION');
});

test('al vender se dice con qué precio sale ese equipo en la lista del cliente', () => {
  const env = base(); // costos 1.000.000, 2.000.000 y 3.000.000
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'cop', margen_valor: 73000 }] });
  const enLista = (eq, cliente, s) => { const e = env.ok('cotizar', { cliente_id: cliente || '', equipos: [eq] }, s).equipos[0]; return [e.sugerido, e.precio_en_lista]; };
  assert.deepEqual(enLista('EQ-000001', 'TE-000001'), [1080000, 3080000], 'el suyo sale del costo de esa unidad; en la lista está el de la más costosa');
  assert.deepEqual(enLista('EQ-000003', 'TE-000001'), [3080000, 3080000]);
  assert.equal(enLista('EQ-000001', '')[1], fila(env).precio, 'sin cliente, el de la lista general');
  assert.equal(enLista('EQ-000001', 'TE-000001', env.asis)[1], fila(env, { cliente_id: 'TE-000001' }, env.asis).precio, 'lo mismo que ya ve el asistente en la lista');
  env.lock((c) => ['EQ-000001', 'EQ-000002', 'EQ-000003'].forEach((id) => c.actualizar_('equipos', c.buscar_('equipos', 'id', id), { estado: 'consignado' })));
  assert.equal(enLista('EQ-000001', 'TE-000001')[1], null, 'si no hay ninguno disponible, no sale en la lista');
});

test('el asistente ve la lista sin costos, márgenes, mínimos ni ganancia, y no puede cambiar nada', () => {
  const env = base();
  env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3200000 });
  for (const data of [{}, { cliente_id: 'TE-000001' }, { incluir_reparacion: true }]) {
    const l = env.ok('listaPrecios', data, env.asis);
    assert.equal(JSON.stringify(l).match(SECRETO), null, JSON.stringify(l));
    assert.equal(l.productos[0].precio, data.cliente_id ? 3150000 : 3200000);
  }
  assert.deepEqual(Object.keys(fila(env, {}, env.asis)), ['producto_id', 'producto', 'categoria', 'modelo', 'capacidad', 'color', 'procedencia', 'unidades', 'precio', 'origen_precio', 'precio_lista']);
  for (const [accion, data] of [['guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 9000000 }], ['getMargenes', {}], ['guardarMargenes', { general: { tipo: 'pct', valor: 1 } }]]) {
    assert.equal(env.falla(accion, data, env.asis), 'FORBIDDEN', accion);
  }
  assert.equal(env.fila('productos', 'PR-000001').precio_lista, 3200000);
});

test('precio fijo: manda en la lista general, no en la de un cliente; vacío vuelve al calculado', () => {
  const env = base();
  const nombre = env.ctx.nombreProducto_(env.fila('productos', 'PR-000001'));
  assert.deepEqual(env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: '3.200.000' }), { ok: true, guardados: 1 });
  let p = fila(env);
  // ganancia 3.200.000 − 3.000.000 = 200.000 = 6,67 %; sin el precio fijo sería 3.150.000
  assert.deepEqual([p.precio, p.origen_precio, p.precio_lista, p.calculado, p.utilidad, p.utilidad_pct], [3200000, 'fijo', 3200000, 3150000, 200000, 6.67]);
  p = fila(env, { cliente_id: 'TE-000001' });
  assert.deepEqual([p.precio, p.origen_precio, p.precio_lista, p.calculado], [3150000, 'calculado', 3200000, 3150000]);
  assert.equal(env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3200000 }).guardados, 0, 'si es el mismo no guarda ni llena la bitácora');
  env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: '' });
  p = fila(env);
  assert.deepEqual([p.precio, p.origen_precio, p.precio_lista], [3150000, 'calculado', null]);
  const b = env.ok('getBitacora').filter((x) => x.accion === 'guardarPrecioLista').map((x) => x.detalle);
  assert.deepEqual(b, [nombre + ': $3.200.000 → calculado', nombre + ': calculado → $3.200.000']);
});

test('precio fijo bajo el mínimo: confirma, o no deja si la protección está en bloquear', () => {
  const env = base();
  env.ok('guardarMargenes', { proteccion: { tipo: 'pct', valor: 3 } }); // mínimo 3.000.000 × 1,03 = 3.090.000
  const r = env.api('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3080000 }, env.admin);
  assert.deepEqual([r.ok, r.code, r.campo], [false, 'CONFIRMAR', 'confirmar_minimo']);
  assert.match(r.error, /\$3\.080\.000, mínimo \$3\.090\.000, costó \$3\.000\.000/);
  assert.equal(env.fila('productos', 'PR-000001').precio_lista, '', 'sin confirmar no guarda');
  env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3080000, confirmar_minimo: true });
  assert.equal(fila(env).precio, 3080000);
  assert.equal(env.falla('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3090000 }), '', 'justo en el mínimo sí se puede');
  env.ok('guardarMargenes', { proteccion: { modo: 'bloquear' } });
  assert.equal(env.falla('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3080000, confirmar_minimo: true }), 'VALIDATION');
  assert.equal(env.fila('productos', 'PR-000001').precio_lista, 3090000);
});

test('precio fijo de varios productos a la vez: todos o ninguno', () => {
  const env = base();
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'SILVER' }, { id: 'PR-000003', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'ORANGE' }]);
  env.sembrar('equipos', [
    { id: 'EQ-000011', imei: '350000000000011', producto_id: 'PR-000002', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 2500000, costo_total: 2500000 },
    { id: 'EQ-000012', imei: '350000000000012', producto_id: 'PR-000003', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible' } // sin costo ni precio base
  ]);
  const p = (id) => env.ok('listaPrecios').productos.find((x) => x.producto_id === id);
  assert.deepEqual([p('PR-000003').precio, p('PR-000003').origen_precio, p('PR-000003').calculado, p('PR-000003').utilidad], [null, 'sin_dato', null, null]);
  assert.equal(env.falla('guardarPrecioLista', { precios: [{ producto_id: 'PR-000002', precio_lista: 2600000 }, { producto_id: 'PR-000099', precio_lista: 1 }] }), 'VALIDATION');
  assert.equal(env.falla('guardarPrecioLista', { precios: [{ producto_id: 'PR-000002', precio_lista: 2600000 }, { producto_id: 'PR-000003', precio_lista: 'abc' }] }), 'VALIDATION');
  assert.equal(env.falla('guardarPrecioLista', { precios: [] }), 'VALIDATION');
  assert.equal(env.falla('guardarPrecioLista', { producto_id: 'PR-000002', precio_lista: -5 }), 'VALIDATION');
  assert.equal(env.fila('productos', 'PR-000002').precio_lista, '');
  // el tercero no tiene costo conocido: no hay mínimo con qué comparar y se puede fijar
  assert.equal(env.ok('guardarPrecioLista', { precios: [{ producto_id: 'PR-000002', precio_lista: 2600000 }, { producto_id: 'PR-000003', precio_lista: 2600000 }] }).guardados, 2);
  assert.deepEqual([p('PR-000002').utilidad, p('PR-000003').precio, p('PR-000003').origen_precio, p('PR-000003').utilidad, p('PR-000003').calculado], [100000, 2600000, 'fijo', null, null]);
});

test('sin costo, el precio calculado es el de la carga inicial', () => {
  const env = base(['']);
  assert.deepEqual([fila(env).precio, fila(env).origen_precio, fila(env).calculado, fila(env).costo_promedio], [4000000, 'lista', 4000000, null]);
  env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 4200000 });
  assert.deepEqual([fila(env).precio, fila(env).origen_precio, fila(env).calculado], [4200000, 'fijo', 4000000]);
});

test('márgenes por cliente en % o en pesos: cambian el precio y quedan en el historial', () => {
  const env = base();
  let m = env.ok('getMargenes');
  assert.deepEqual(m.clientes.map((c) => c.nombre), ['CLIENTE DOS', 'CLIENTE UNO', 'SOCIO UNO'], 'solo clientes, por nombre');
  assert.deepEqual(m.clientes[0].efectivo, { tipo: 'pct', valor: 5, origen: 'general' });
  assert.deepEqual([m.general, m.lista, m.redondeo, m.proteccion, m.socio, m.historial], [{ tipo: 'pct', valor: 5 }, { tipo: 'pct', valor: 5 }, 10000, { tipo: 'pct', valor: 0, modo: 'bloquear_asistente' }, null, []]);
  m = env.ok('guardarMargenes', { nota: 'Acuerdo de diciembre', clientes: [{ id: 'TE-000001', margen_tipo: 'cop', margen_valor: 150000 }, { id: 'TE-000004', margen_tipo: 'pct', margen_valor: 2.5 }, { id: 'TE-000003', margen_tipo: '', margen_valor: '' }] });
  assert.deepEqual(m.clientes.map((c) => [c.nombre, c.margen_tipo, c.margen_valor, c.efectivo.origen].join('|')), ['CLIENTE DOS|pct|2.5|cliente', 'CLIENTE UNO|cop|150000|cliente', 'SOCIO UNO|||general']);
  // 1.000.000 + 150.000 = 1.150.000 · 1.000.000 × 1,025 = 1.025.000 → 1.030.000 · general 1.050.000
  assert.deepEqual(['TE-000001', 'TE-000004', 'TE-000003'].map((c) => precio(env, 'EQ-000001', c).sugerido), [1150000, 1030000, 1050000]);
  env.reloj('2026-12-20T11:00:00-05:00');
  m = env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'cop', margen_valor: 150000 }, { id: 'TE-000004', margen_tipo: 'cop', margen_valor: 80000 }] });
  assert.equal(m.historial.length, 3, 'el que no cambió no llena el historial');
  env.reloj('2026-12-20T12:00:00-05:00');
  m = env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: '', margen_valor: '' }] });
  assert.deepEqual(m.historial.map(corto), ['CLIENTE UNO|cop|150000||', 'CLIENTE DOS|pct|2.5|cop|80000', 'CLIENTE DOS|||pct|2.5', 'CLIENTE UNO|||cop|150000']);
  assert.deepEqual([m.historial[0].fecha, m.historial[0].usuario, m.historial[3].nota], ['2026-12-20 12:00', env.ctx.nombreUsuario_(ADMIN.email), 'Acuerdo de diciembre']);
  assert.equal([env.fila('terceros', 'TE-000001').margen_tipo, env.fila('terceros', 'TE-000001').margen_valor].join('|'), '|');
  assert.equal(precio(env, 'EQ-000001', 'TE-000001').margen_origen, 'general');
  assert.match(env.ok('getBitacora').find((b) => b.accion === 'guardarMargenes').detalle, /CLIENTE UNO: \$150\.000 por equipo → el general/);
});

test('margen general, de la lista, ganancia protegida y redondeo', () => {
  const env = base();
  let m = env.ok('guardarMargenes', { general: { tipo: 'pct', valor: 8 }, lista: { tipo: 'cop', valor: 200000 }, proteccion: { tipo: 'pct', valor: 3, modo: 'avisar' }, redondeo: 5000 });
  assert.deepEqual([m.general, m.lista, m.proteccion, m.redondeo], [{ tipo: 'pct', valor: 8 }, { tipo: 'cop', valor: 200000 }, { tipo: 'pct', valor: 3, modo: 'avisar' }, 5000]);
  // 2.000.000 × 1,08 = 2.160.000; mínimo 2.000.000 × 1,03 = 2.060.000 · lista: 3.000.000 + 200.000 = 3.200.000
  assert.deepEqual([precio(env, 'EQ-000002').sugerido, precio(env, 'EQ-000002').minimo, fila(env).precio, fila(env).minimo], [2160000, 2060000, 3200000, 3090000]);
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000004', margen_tipo: 'pct', margen_valor: 0.3 }] });
  assert.equal(precio(env, 'EQ-000001', 'TE-000004').sugerido, 1005000, '1.003.000 redondeado de a 5.000');
  const h = historial(env).filter((x) => !x.tercero_id);
  assert.deepEqual(h.map(corto).sort(), ['Ganancia mínima protegida|pct|0|pct|3', 'Margen de la lista de precios|pct|5|cop|200000', 'Margen general|pct|5|pct|8', 'Redondeo de los precios|cop|10000|cop|5000', 'Si un precio queda por debajo||||'].sort());
  assert.equal(h.find((x) => x.regla === 'Si un precio queda por debajo').nota, 'antes bloquear al asistente, ahora avisar');
  // solo la protección en pesos: lo demás queda igual
  m = env.ok('guardarMargenes', { proteccion: { tipo: 'cop', valor: 40000 }, nota: 'Prueba' });
  assert.deepEqual([m.proteccion, m.general.valor, m.historial[0].nota, m.historial[0].regla], [{ tipo: 'cop', valor: 40000, modo: 'avisar' }, 8, 'Prueba', 'Ganancia mínima protegida']);
  assert.equal(precio(env, 'EQ-000001').minimo, 1040000);
  const antes = env.filas('margenes_hist').length;
  env.ok('guardarMargenes', { general: { tipo: 'pct', valor: 8 }, proteccion: { tipo: 'cop', valor: 40000, modo: 'avisar' }, redondeo: 5000 });
  assert.equal(env.filas('margenes_hist').length, antes, 'guardar lo mismo no deja historial');
});

test('datos malos: dice qué pasa y no guarda nada', () => {
  const env = base();
  const buena = { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 4 };
  const malos = [
    { clientes: [buena, { id: 'TE-000002', margen_tipo: 'pct', margen_valor: 4 }] }, // un proveedor no lleva margen
    { clientes: [buena, { id: 'TE-000099', margen_tipo: 'pct', margen_valor: 4 }] },
    { clientes: [buena, { id: 'TE-000004', margen_tipo: 'pct', margen_valor: 500 }] },
    { clientes: [buena, { id: 'TE-000004', margen_tipo: '', margen_valor: 4 }] },
    { clientes: [buena, { id: 'TE-000004', margen_tipo: 'pct', margen_valor: 'cinco' }] },
    { clientes: [buena], general: { tipo: 'pct', valor: '' } },
    { clientes: [buena], lista: { tipo: 'pct', valor: '' } },
    { clientes: [buena], proteccion: { tipo: 'pct', valor: -1 } },
    { clientes: [buena], proteccion: { tipo: 'pct', valor: '' } },
    { clientes: [buena], proteccion: { modo: 'otra cosa' } },
    { clientes: [buena], redondeo: 0 },
    { clientes: [buena], redondeo: 5000000 }
  ];
  for (const d of malos) assert.equal(env.falla('guardarMargenes', d), 'VALIDATION', JSON.stringify(d));
  assert.match(env.api('guardarMargenes', malos[0], env.admin).error, /PROVEEDOR UNO no es un cliente/);
  assert.equal(env.filas('margenes_hist').length, 0);
  assert.equal(env.fila('terceros', 'TE-000001').margen_tipo, '');
  assert.deepEqual(env.ok('getMargenes').proteccion, { tipo: 'pct', valor: 0, modo: 'bloquear_asistente' });
});

test('un margen mal escrito en la hoja no tumba la pantalla: se marca para revisar y se corrige', () => {
  const env = base();
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000001'), { margen_tipo: 'porcentaje', margen_valor: 5 }));
  let c = env.ok('getMargenes').clientes.find((x) => x.id === 'TE-000001');
  assert.deepEqual([c.revisar, c.margen_tipo, c.efectivo.origen], [true, '', 'general']);
  c = env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: '', margen_valor: '' }] }).clientes.find((x) => x.id === 'TE-000001');
  assert.equal(c.revisar, false);
  assert.equal(precio(env, 'EQ-000001', 'TE-000001').sugerido, 1050000);
});

test('historial: muestra el margen puesto en una factura y trae los 300 cambios más nuevos', () => {
  const env = base();
  const v = env.venta('TE-000001', [['EQ-000001', 1030000]]).venta;
  env.lock((c) => c.registrarMargen_('TE-000001', v.id, { tipo: 'pct', valor: 3 }, { tipo: 'pct', valor: 5 }, ADMIN, 'Solo esta factura'));
  const h = historial(env)[0];
  assert.deepEqual([h.tercero, h.venta_numero, h.tipo, h.valor, h.anterior_valor, h.nota, h.regla], ['CLIENTE UNO', '0001', 'pct', 3, 5, 'Solo esta factura', '']);
  env.sembrar('margenes_hist', Array.from({ length: 305 }, (_, i) => ({ id: 'MH-' + String(1000 + i).padStart(6, '0'), fecha: '2026-11-' + String(1 + (i % 28)).padStart(2, '0') + ' 08:00', tercero_id: 'TE-000004', tipo: 'pct', valor: 1 })));
  const todo = historial(env);
  assert.equal(todo.length, 300);
  assert.equal(todo[0].id, h.id, 'lo más nuevo primero');
  assert.ok(todo.every((x, i) => !i || String(todo[i - 1].fecha) >= String(x.fecha)));
});

test('saldo de cada cliente en la pantalla de márgenes y margen de socio de la carga inicial', () => {
  const env = base();
  env.venta('TE-000001', [['EQ-000001', 1100000]]);
  env.fijarParametro('margen_socio', 0.03);
  const m = env.ok('getMargenes'), c = (id) => m.clientes.find((x) => x.id === id);
  assert.deepEqual([c('TE-000001').saldo, c('TE-000004').saldo], [1100000, 0]);
  assert.deepEqual([m.socio, c('TE-000003').efectivo], [{ tipo: 'pct', valor: 3 }, { tipo: 'pct', valor: 3, origen: 'socio' }]);
  // [lo escrito en la hoja, precio de un equipo de 1.000.000 para el socio]: en texto también se entiende; lo que no se entiende usa el general, nunca el costo pelado ni varias veces el costo
  [[0.03, 1030000], [0.07, 1070000], [0, 1000000], ['', 1050000], ['x', 1050000], ['0,03', 1030000], ['0.03', 1030000], ['3.3.3', 1050000]].forEach(([escrito, debe]) => {
    env.fijarParametro('margen_socio', escrito);
    assert.equal(precio(env, 'EQ-000001', 'TE-000003').sugerido, debe, JSON.stringify(escrito));
  });
});

test('costo_total vacío en la hoja: se suman costo, flete y arreglos; no se toma como costo cero', () => {
  const env = base([3000000]);
  env.sembrar('equipos', [{ id: 'EQ-000060', imei: '350000000000060', producto_id: 'PR-000001', procedencia: 'usado', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 2000000, flete_asignado: 50000, reparaciones_cop: 30000 }]);
  // 2.000.000 + 50.000 + 30.000 = 2.080.000; × 1,05 = 2.184.000 → 2.190.000
  const c = precio(env, 'EQ-000060'), l = env.ok('listaPrecios').productos.find((p) => p.procedencia === 'usado');
  assert.deepEqual([c.costo_conocido, c.costo_ref, c.minimo, c.sugerido], [2080000, 2080000, 2080000, 2190000]);
  assert.deepEqual([l.costo_promedio, l.precio, l.utilidad], [2080000, 2190000, 110000]);
  assert.equal(env.venta('TE-000001', [['EQ-000060', 2200000]]).lineas[0].costo, 2080000, 'la ganancia de la factura también sale del costo completo');
});

test('producto sin color (carga inicial): la lista dice los colores de cada equipo y cuántos hay, con un solo precio', () => {
  const env = base([3000000]);
  env.sembrar('productos', [{ id: 'PR-000009', categoria: 'iPhone', modelo: 'IPHONE 15', capacidad: '128GB', activo: true }]);
  env.sembrar('equipos', [['NEGRA', 2000000], ['Negra', 2100000], ['AZUL', 1900000], ['', 1800000], ['negro con un rayón en la tapa', 1700000]].map(([color, costo], i) => (
    { id: 'EQ-00007' + i, imei: '35000000000007' + i, producto_id: 'PR-000009', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: costo, costo_total: costo, nota: color ? 'color ' + color + '; llegó sin caja' : '' })));
  // la más costosa, 2.100.000 × 1,05 = 2.205.000 → 2.210.000 para todas; costo promedio (2.000.000 + 2.100.000 + 1.900.000 + 1.800.000 + 1.700.000) / 5
  const filas = () => env.ok('listaPrecios', {}, env.asis).productos.filter((p) => p.producto_id === 'PR-000009').map((p) => [p.color, p.unidades, p.precio]);
  assert.deepEqual(filas(), [['AZUL', 1, 2210000], ['NEGRA', 2, 2210000], ['', 2, 2210000]], 'el que no se sabe, al final; y una nota larga no sale como color, porque esta lista la ve el cliente');
  assert.ok(env.ok('listaPrecios').productos.filter((p) => p.producto_id === 'PR-000009').every((p) => p.costo_promedio === 1900000 && p.minimo === 2100000 && p.calculado === 2210000));
  env.ok('guardarPrecioLista', { producto_id: 'PR-000009', precio_lista: 2300000 });
  assert.deepEqual(filas().map((f) => f[2]), [2300000, 2300000, 2300000], 'el precio fijo es del producto: vale para todos sus colores');
});

test('margen negativo más grande que el costo: sin precio, nunca un precio en cero o negativo', () => {
  const env = base([1000000, 2000000]);
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'cop', margen_valor: -1500000 }], lista: { tipo: 'cop', valor: -2000000 } });
  const c = precio(env, 'EQ-000001', 'TE-000001');
  assert.deepEqual([c.sugerido, c.origen_precio, c.costo_conocido, c.minimo], [null, 'sin_dato', 1000000, 1000000]);
  assert.equal(precio(env, 'EQ-000002', 'TE-000001').sugerido, 500000, '2.000.000 − 1.500.000');
  assert.deepEqual([fila(env).precio, fila(env).utilidad, fila(env).utilidad_pct, fila(env).calculado], [null, null, null, null], '2.000.000 − 2.000.000 = 0 no es un precio');
});

test('redondeo dañado en la hoja: nunca redondea hacia abajo', () => {
  for (const malo of [-5000, 0, 'x']) {
    const env = base([1000001]);
    env.fijarParametro('redondeo_precio', malo);
    // 1.000.001 × 1,05 = 1.050.001,05
    assert.deepEqual([precio(env, 'EQ-000001').sugerido, env.ok('cotizar', { equipos: ['EQ-000001'] }).redondeo, env.ok('getMargenes').redondeo], [1050001, 1, 1], String(malo));
  }
});

test('reglas mal escritas en la hoja: no se inventa un precio, el asistente no ve la cifra y la pantalla abre para corregirlas', () => {
  for (const [clave, malo, cual] of [['margen_general_valor', 77777, 'general'], ['margen_general_valor', 'cinco', 'general'], ['lista_margen_valor', 77777, 'lista'], ['proteccion_valor', 77777, 'proteccion'], ['proteccion_tipo', 'porciento', 'proteccion']]) {
    const env = base(), intentos = () => [env.api('cotizar', { cliente_id: 'TE-000001', equipos: ['EQ-000001'] }, env.asis), env.api('listaPrecios', {}, env.asis)];
    env.fijarParametro(clave, malo);
    const malas = intentos().filter((r) => !r.ok);
    assert.ok(malas.length > 0, clave);
    for (const r of malas) {
      assert.equal(r.code, 'VALIDATION');
      assert.match(r.error, /hay un dato de los precios mal escrito en la hoja\. El administrador lo corrige en Ventas › Márgenes\./);
      assert.doesNotMatch(r.error, /77|cinco|porciento/);
    }
    const m = env.ok('getMargenes');
    assert.deepEqual([m[cual].revisar, m[cual].tipo, m[cual].valor], [true, 'pct', cual === 'proteccion' ? 0 : 5]);
    // se corrige aunque se guarde el mismo valor que ya mostraba la pantalla
    const r = env.ok('guardarMargenes', { [cual]: { tipo: 'pct', valor: m[cual].valor } }), h = r.historial[0];
    assert.equal(r[cual].revisar, undefined);
    assert.deepEqual([r.historial.length, h.anterior_tipo, h.anterior_valor, h.tipo, h.valor, h.nota], [1, '', null, 'pct', m[cual].valor, 'En la hoja estaba mal escrito']);
    assert.ok(intentos().every((x) => x.ok), clave + ' ya quedó bien');
  }
});

test('margen de un cliente mal escrito en la hoja: solo se frena el de ese cliente, y el asistente no ve la cifra', () => {
  const env = base();
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000001'), { margen_tipo: 'pct', margen_valor: 150000 }));
  for (const [accion, data] of [['cotizar', { cliente_id: 'TE-000001', equipos: ['EQ-000001'] }], ['listaPrecios', { cliente_id: 'TE-000001' }]]) {
    const r = env.api(accion, data, env.asis);
    assert.equal(r.code, 'VALIDATION');
    assert.match(r.error, /No se puede calcular el precio para CLIENTE UNO/);
    assert.doesNotMatch(r.error, /150/);
  }
  assert.equal(env.ok('cotizar', { cliente_id: 'TE-000004', equipos: ['EQ-000001'] }, env.asis).equipos[0].sugerido, 1050000);
});

test('avisar: si el asistente prueba precios por debajo del mínimo, cada intento queda registrado y le llega al administrador', () => {
  const env = base();
  env.ok('guardarMargenes', { proteccion: { tipo: 'pct', valor: 3, modo: 'avisar' } }); // 2.000.000 × 1,03 = 2.060.000
  const intentar = (precioCop, usuario, data) => {
    try {
      env.lock((c) => { const eq = c.buscar_('equipos', 'id', 'EQ-000002'); c.protegerPrecios_([{ equipo: eq, producto: 'IPHONE 17', precio_cop: precioCop, cotizado: c.precioPara_(eq, null, null) }], usuario, data || {}); });
      return null;
    } catch (e) { return e; }
  };
  const rastros = () => env.filas('bitacora').filter((b) => b.accion === 'precioBajoMinimo');
  const e = intentar(2050000, ASISTENTE);
  assert.deepEqual([e.apiCode, e.campo], ['CONFIRMAR', 'confirmar_minimo']);
  assert.match(e.message, /2\.050\.000/);
  assert.doesNotMatch(e.message, /2\.060\.000|2\.000\.000|costo|m[ií]nimo/, 'no le dice cuál es el mínimo ni el costo');
  intentar(2055000, ASISTENTE);
  assert.deepEqual([rastros().length, rastros()[0].usuario], [2, ASISTENTE.email]);
  assert.equal(env.ok('getNotificaciones').filter((n) => /puso un precio por debajo del mínimo y se le pidió confirmar/.test(n.mensaje)).length, 2);
  // el que alcanza, el que ya confirmó y los del administrador no llenan la bitácora
  assert.equal(intentar(2060000, ASISTENTE), null);
  assert.equal(intentar(2050000, ASISTENTE, { confirmar_minimo: true }), null);
  assert.equal(intentar(2050000, ADMIN).apiCode, 'CONFIRMAR');
  assert.equal(rastros().length, 2);
});

test('el mismo cliente o producto dos veces en un guardado: dice cuál y no guarda nada', () => {
  const env = base();
  let r = env.api('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'pct', margen_valor: 4 }, { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 9 }] }, env.admin);
  assert.deepEqual([r.code, r.error], ['VALIDATION', 'CLIENTE UNO está repetido en la lista. Déjelo una sola vez.']);
  r = env.api('guardarPrecioLista', { precios: [{ producto_id: 'PR-000001', precio_lista: 3200000 }, { producto_id: ' PR-000001 ', precio_lista: 3300000 }] }, env.admin);
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /IPHONE 17 256GB NEGRO está repetido/);
  assert.deepEqual([env.filas('margenes_hist').length, env.fila('terceros', 'TE-000001').margen_tipo, env.fila('productos', 'PR-000001').precio_lista], [0, '', '']);
});

test('márgenes que no se entienden: es un error, no un margen en cero', () => {
  const env = base();
  for (const malo of ['5.5.5', '--5', '1,2,3', '5-', '.', '$', 'cinco', '5 por ciento', true, { a: 1 }]) {
    const r = env.api('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'pct', margen_valor: malo }] }, env.admin);
    assert.deepEqual([r.code, r.error], ['VALIDATION', 'Escriba el margen de CLIENTE UNO solo con números.'], JSON.stringify(malo));
    assert.equal(env.falla('cotizar', { equipos: ['EQ-000001'], margen_tipo: 'pct', margen_valor: malo }), 'VALIDATION', 'tampoco al cotizar: ' + JSON.stringify(malo));
  }
  assert.equal(env.filas('margenes_hist').length, 0);
  for (const [bueno, queda] of [['3,75', 3.75], ['3.75', 3.75], [' 4 ', 4], ['-2,5', -2.5], [0, 0], ['0', 0]]) {
    env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'pct', margen_valor: bueno }] });
    assert.equal(env.fila('terceros', 'TE-000001').margen_valor, queda, JSON.stringify(bueno));
  }
});

test('ids que no existen, aunque se llamen como algo de JavaScript: mensaje claro y nada a medias', () => {
  const env = base(), antes = env.filas('bitacora').length;
  for (const id of ['TE-999999', '__proto__', 'constructor', 'toString', '', null, {}]) {
    for (const [accion, data] of [['guardarMargenes', { clientes: [{ id, margen_tipo: 'pct', margen_valor: 4 }] }], ['guardarPrecioLista', { producto_id: id, precio_lista: 5000000 }], ['cotizar', { equipos: [id] }]]) {
      const r = env.api(accion, data, env.admin);
      assert.equal(r.code, 'VALIDATION', accion + ' ' + JSON.stringify(id) + ' → ' + JSON.stringify(r));
      assert.doesNotMatch(r.error, /undefined|function|native/);
    }
  }
  assert.deepEqual([env.filas('margenes_hist').length, env.filas('bitacora').length], [0, antes]);
});

test('cotizar dice también el precio fijo de la lista general, para que no se den dos precios distintos sin saberlo', () => {
  const env = base();
  assert.equal(precio(env, 'EQ-000001').precio_lista, null);
  env.ok('guardarPrecioLista', { producto_id: 'PR-000001', precio_lista: 3200000 });
  assert.deepEqual([precio(env, 'EQ-000001').sugerido, precio(env, 'EQ-000001').precio_lista], [1050000, 3200000]);
  assert.equal(env.ok('cotizar', { equipos: ['EQ-000001'] }, env.asis).equipos[0].precio_lista, 3200000, 'es el mismo que ya ve en la lista de precios');
});

test('cotizar sin costo: distingue el precio fijo que puso el administrador del que venía en la carga inicial, que puede estar viejo', () => {
  const env = base();
  env.sembrar('productos', [{ id: 'PR-000009', categoria: 'iPhone', modelo: 'IPHONE 14 USADO', capacidad: '256GB', precio_base_B: 1200000 }]);
  env.sembrar('equipos', [{ id: 'EQ-000090', imei: '350000000000090', producto_id: 'PR-000009', procedencia: 'usado', bodega_id: 'BO-000001', estado: 'reparacion' }]);
  const c = (s) => { const e = env.ok('cotizar', { cliente_id: 'TE-000001', equipos: ['EQ-000090'] }, s).equipos[0]; return [e.sugerido, e.origen_precio]; };
  assert.deepEqual([c(), c(env.asis)], [[1200000, 'lista'], [1200000, 'lista']]);
  env.ok('guardarPrecioLista', { producto_id: 'PR-000009', precio_lista: 1500000 });
  assert.deepEqual([c(), c(env.asis)], [[1500000, 'fijo'], [1500000, 'fijo']]);
});
