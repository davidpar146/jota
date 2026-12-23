'use strict';
/** El buscador de Inicio (buscarTodo): una sola caja para equipos, clientes, facturas y, para el administrador, pedidos y proveedores. Datos ficticios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

/** Dos vendidos, uno en consignación, uno en servicio técnico, dos clientes con datos y un pedido. */
function negocio() {
  const env = base([1000000, 2000000, 3000000, 1000000, 1000000]);
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPhone', modelo: 'IPHONE 17 PRO', capacidad: '256 GB', color: '' }, { id: 'PR-000003', categoria: 'Mac', modelo: 'MACBOOK AIR M4', capacidad: '512GB', color: 'PLATA' }]);
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'MARÍA PEÑA', tipo: 'cliente', documento: '900.123.456-7', telefono_whatsapp: '573001112233', ciudad: 'Cali', activo: true }, { id: 'TE-000006', nombre: 'PRESTAMISTA UNO', tipo: 'prestamista', activo: true }, { id: 'TE-000007', nombre: 'MARIO INACTIVO', tipo: 'cliente', activo: false }]);
  env.lock((c) => {
    const eq = (id, x) => c.actualizar_('equipos', c.buscar_('equipos', 'id', id), x);
    eq('EQ-000002', { imei2: '359999999994321', serie: 'F2LX9KQ4JCLP' });
    eq('EQ-000003', { producto_id: 'PR-000002', color: 'NEGRA', estado: 'reparacion' });
    eq('EQ-000004', { producto_id: 'PR-000002', color: 'AZUL', estado: 'consignado', bodega_id: 'BO-000003' });
    eq('EQ-000005', { imei: 'C02XK1ABMNPQ', producto_id: 'PR-000003' });
  });
  env.venta('TE-000005', [['EQ-000001', 1500000]], { fecha: '2026-12-10' });
  return env;
}
const ids = (g) => Array.from(g.lista, (x) => x.id);
const totales = (r) => [r.equipos.total, r.clientes.total, r.facturas.total, r.pedidos.total, r.proveedores.total];

test('equipos: por IMEI, IMEI 2, serial, los últimos 4, y por modelo, capacidad y color; dice dónde está', () => {
  const env = negocio(), b = (t) => env.ok('buscarTodo', { texto: t });
  assert.deepEqual(ids(b('350000000000002').equipos), ['EQ-000002']);
  assert.deepEqual(ids(b(' 35 000000 000000-2 ').equipos), ['EQ-000002'], 'con espacios y guiones, como viene en la caja');
  let r = b('359999999994321');
  assert.deepEqual([ids(r.equipos), r.equipos.lista[0].otro, r.total], [['EQ-000002'], 'IMEI 2 359999999994321', 1]);
  r = b('jclp').equipos; // los últimos 4 del serial, sin números
  assert.deepEqual([ids(r), r.lista[0].otro, r.lista[0].donde], [['EQ-000002'], 'serial F2LX9KQ4JCLP', 'BODEGA UNO']);
  assert.deepEqual(ids(b('4321').equipos), ['EQ-000002']);
  assert.deepEqual(ids(b('0003').equipos), ['EQ-000003'], 'los últimos 4 del IMEI');
  assert.equal(b('5999').total, 0, 'cuatro cifras de la mitad no dicen nada');
  assert.deepEqual(ids(b('iphone 17').equipos), ['EQ-000002', 'EQ-000003', 'EQ-000004', 'EQ-000001'], 'primero lo que hay en bodega; al final lo vendido');
  assert.deepEqual(ids(b('17 pro 256 negro').equipos), ['EQ-000003'], 'NEGRA es NEGRO y 256 GB es 256GB');
  assert.deepEqual(ids(b('17pro azul').equipos), ['EQ-000004'], 'escrito pegado');
  assert.deepEqual(ids(b('macbook plateada').equipos), ['EQ-000005']);
  assert.equal(b('iphone 1').equipos.total, 0, '1 no es el 17');
  const como = Object.fromEntries(b('iphone 17').equipos.lista.map((e) => [e.id, [e.estado, e.donde]]));
  assert.deepEqual(como['EQ-000003'], ['reparacion', 'BODEGA UNO']);
  assert.deepEqual(como['EQ-000004'], ['consignado', 'lo tiene CLIENTE DOS']);
  assert.deepEqual(como['EQ-000001'], ['vendido', 'a MARÍA PEÑA · factura 0001 · 10-dic-2026']);
  assert.equal(b('iphone 17').equipos.en_inventario, 3);
});

test('clientes: por nombre sin tildes, documento o teléfono, con lo que deben igual que en la cartera', () => {
  const env = negocio(), b = (t) => env.ok('buscarTodo', { texto: t });
  ['maria pena', 'Peña', '900123456', '900.123.456-7', '300 111 2233', '2233'].forEach((t) => assert.deepEqual(ids(b(t).clientes), ['TE-000005'], t));
  assert.equal(b('mari').clientes.total, 1, 'el inactivo que no debe nada no sale');
  const debe = Object.fromEntries(env.ok('getCartera').map((c) => [c.tercero_id, c.saldo]));
  b('cliente').clientes.lista.concat(b('maria').clientes.lista).forEach((c) => assert.equal(c.debe, debe[c.id] || 0, c.nombre));
  assert.equal(b('maria').clientes.lista[0].debe, 1500000);
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000005'), { activo: false }));
  assert.equal(b('maria').clientes.total, 1, 'el que debe sale aunque esté inactivo');
});

test('facturas: por el número con o sin ceros; la palabra "factura" y el cliente también sirven', () => {
  const env = negocio(), b = (t) => env.ok('buscarTodo', { texto: t });
  env.sembrar('ventas', [['VE-000101', '112', '2026-11-01'], ['VE-000102', '12', '2026-10-01'], ['VE-000103', '1120', '2026-12-01'], ['VE-000104', 'B-77', '']].map(([id, numero, fecha]) => ({ id, numero, fecha, cliente_id: 'TE-000001', tipo: 'credito', total_cop: 100, saldo: numero === '12' ? 0 : 100, estado: numero === '12' ? 'pagada' : 'abierta' })));
  assert.deepEqual(ids(b('0001').facturas), ['VE-000001']);
  assert.deepEqual(ids(b('1').facturas), ['VE-000001']);
  assert.deepEqual(ids(b('12').facturas), ['VE-000102'], 'con dos cifras, solo esa');
  assert.deepEqual(ids(b('112').facturas), ['VE-000101', 'VE-000103'], 'primero la exacta');
  assert.deepEqual([b('112').facturas.exacto, b('factura').facturas.exacto, b('350000000000002').equipos.exacto, b('iphone 17').equipos.exacto], [true, undefined, true, undefined], 'dice cuándo es justo ese número: la app lo muestra de primero');
  assert.deepEqual(ids(b('b-77').facturas), ['VE-000104']);
  assert.deepEqual(ids(b('factura 12').facturas), ['VE-000102']);
  assert.deepEqual(ids(b('12 cliente').facturas), ['VE-000102']);
  assert.equal(b('uno').facturas.total, 0, 'el nombre solo no llena la lista de facturas');
  assert.deepEqual(ids(b('factura uno').facturas), ['VE-000103', 'VE-000101', 'VE-000102', 'VE-000104'], 'la más nueva primero y la que no tiene fecha al final');
  assert.deepEqual(totales(b('Remisión')).slice(0, 3), [0, 0, 5], 'la palabra sola: las últimas');
  assert.deepEqual({ ...b('0001').facturas.lista[0] }, { id: 'VE-000001', numero: '0001', fecha: '2026-12-10', cliente: 'MARÍA PEÑA', estado: 'abierta', saldo: 1500000 });
  env.ok('anularVenta', { id: 'VE-000001', motivo: 'prueba' });
  const v = b('0001').facturas.lista[0];
  assert.deepEqual([v.estado, v.saldo], ['anulada', 0]);
  assert.equal(b('maria').clientes.lista[0].debe, 0);
  env.lock((c) => c.actualizar_('ventas', c.buscar_('ventas', 'id', 'VE-000001'), { saldo: 1500000 })); // anulada a mano en la hoja, con el saldo todavía escrito: tampoco se debe
  assert.deepEqual([b('0001').facturas.lista[0].saldo, b('maria').clientes.lista[0].debe], [0, 0]);
});

test('pedidos y proveedores: solo el administrador; el asistente ni siquiera recibe el grupo', () => {
  const env = negocio();
  const p = env.ok('guardarPedido', { proveedor_id: 'TE-000002', moneda: 'USDT', tasa: 3700, lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 900 }] });
  const b = (t, s) => env.ok('buscarTodo', { texto: t }, s);
  ['pedido 1', 'P-0001', 'p0001', 'proveedor uno'].forEach((t) => assert.deepEqual(ids(b(t).pedidos), [p.id], t));
  assert.deepEqual(ids(b('proveedor uno').proveedores), ['TE-000002']);
  assert.deepEqual(ids(b('prestamista').proveedores), ['TE-000006']);
  assert.doesNotMatch(JSON.stringify(b('proveedor uno')), /900|1800|3700|costo/, 'ni valores ni costos');
  for (const t of ['pedido 1', 'proveedor uno', 'prestamista', 'P-0001']) {
    const r = b(t, env.asis);
    assert.deepEqual(Object.keys(r).sort(), ['clientes', 'equipos', 'facturas', 'texto', 'total'], t);
    assert.doesNotMatch(JSON.stringify(r).replace(JSON.stringify(t), ''), /PROVEEDOR|PRESTAMISTA|PE-/);
  }
  // lo demás es lo mismo para los dos
  for (const t of ['iphone 17', 'maria', '0001', '4321']) { const x = b(t), y = b(t, env.asis); delete x.pedidos; delete x.proveedores; assert.deepEqual([y.equipos, y.clientes, y.facturas], [x.equipos, x.clientes, x.facturas], t); }
});

test('sin nada escrito no busca; lo raro no falla; de cada grupo salen 8 y se dice cuántos hay', () => {
  const env = negocio();
  for (const t of ['', '   ', undefined, null, '***', {}, [], 'constructor', '__proto__', '"\\(', 'x'.repeat(5000)]) assert.equal(env.ok('buscarTodo', { texto: t }).total, 0, String(t).slice(0, 20));
  env.sembrar('equipos', Array.from({ length: 30 }, (x, i) => ({ id: 'EQ-1000' + (10 + i), imei: '3510000000000' + (10 + i), producto_id: 'PR-000003', bodega_id: 'BO-000001', estado: i < 5 ? 'vendido' : i === 5 ? 'anulado' : 'disponible' })));
  const r = env.ok('buscarTodo', { texto: 'macbook' }).equipos;
  assert.deepEqual([r.total, r.lista.length, r.en_inventario], [30, 8, 25]);
});

test('con 3.000 equipos y 2.000 facturas responde rápido y lee cada pestaña una sola vez', () => {
  const env = base([]), dos = (n, k) => String(n).padStart(k, '0');
  env.sembrar('productos', Array.from({ length: 60 }, (x, i) => ({ id: 'PR-1' + dos(i, 5), categoria: 'iPhone', modelo: 'IPHONE ' + (11 + i % 7) + (i % 2 ? ' PRO' : ''), capacidad: '256GB', color: i % 3 ? '' : 'NEGRO' })));
  env.sembrar('terceros', Array.from({ length: 300 }, (x, i) => ({ id: 'TE-1' + dos(i, 5), nombre: 'TIENDA ' + dos(i, 3), tipo: 'cliente', documento: String(800000000 + i), telefono_whatsapp: '57300' + dos(i, 7), activo: true })));
  env.sembrar('equipos', Array.from({ length: 3000 }, (x, i) => ({ id: 'EQ-1' + dos(i, 5), imei: '35' + dos(i * 7919 % 1e6, 6) + dos(i, 7), imei2: '36' + dos(i, 13), producto_id: 'PR-1' + dos(i % 60, 5), bodega_id: 'BO-000001', color: 'AZUL', estado: i < 2700 ? 'vendido' : 'disponible', venta_linea_id: i < 2700 ? 'VL-1' + dos(i, 5) : '' })));
  env.sembrar('ventas', Array.from({ length: 2000 }, (x, i) => ({ id: 'VE-1' + dos(i, 5), numero: dos(i + 1, 4), fecha: '2026-0' + (1 + i % 9) + '-10', cliente_id: 'TE-1' + dos(i % 300, 5), tipo: 'credito', total_cop: 1000, saldo: i % 4 ? 0 : 1000, estado: i % 4 ? 'pagada' : 'abierta' })));
  env.sembrar('venta_lineas', Array.from({ length: 2700 }, (x, i) => ({ id: 'VL-1' + dos(i, 5), venta_id: 'VE-1' + dos(i % 2000, 5), equipo_id: 'EQ-1' + dos(i, 5), precio_cop: 1000 })));
  const leidas = {};
  const hoja = env.libro.getSheetByName.bind(env.libro);
  env.libro.getSheetByName = (n) => { const h = hoja(n); if (h && !h.espiada) { h.espiada = true; const d = h.getDataRange.bind(h); h.getDataRange = () => { leidas[n] = (leidas[n] || 0) + 1; return d(); }; } return h; };
  let peor = 0;
  for (const t of ['iphone 17 pro azul', '0000123', 'tienda 12', 'factura 199', '0500', 'nada de esto']) {
    Object.keys(leidas).forEach((k) => { delete leidas[k]; });
    const antes = process.cpuUsage().user, r = env.ok('buscarTodo', { texto: t });
    peor = Math.max(peor, (process.cpuUsage().user - antes) / 1000);
    assert.deepEqual(Object.entries(leidas).filter(([, n]) => n > 1), [], t + ': ' + JSON.stringify(leidas));
    assert.ok(leidas.equipos === 1 && leidas.ventas === 1 && Object.keys(leidas).length <= 10, JSON.stringify(leidas));
    if (t !== 'nada de esto') assert.ok(r.total > 0, t);
  }
  assert.ok(peor < 1500, 'tarda ' + peor + ' ms');
});
