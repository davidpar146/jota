'use strict';
/**
 * Ventas y facturas: crear, consultar, corregir, devolver un equipo y anular. Datos ficticios; las cuentas están hechas a mano en los comentarios.
 * Base: EQ-000001, 2 y 3 costaron 1.000.000, 2.000.000 y 3.000.000; con el margen general (5 %) se sugieren a 1.050.000, 2.100.000 y 3.150.000.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN, ASISTENTE } = require('./base');

const UNO = 'TE-000001', DOS = 'TE-000004';
const linea = (n, precio, extra) => Object.assign({ equipo_id: 'EQ-00000' + n, precio_cop: precio }, extra);
/** Datos de una venta a crédito; `extra` los cambia. */
const datos = (lineas, extra) => Object.assign({ cliente_id: UNO, tipo: 'credito', lineas, pagos: [] }, extra);
const vender = (env, lineas, extra, sesion) => env.ok('crearVenta', datos(lineas, extra), sesion);
/** Abonos de la hoja que siguen vivos. */
const vivos = (filas) => filas.filter((a) => a.anulado !== true && a.anulada !== true);
/** Todas las llaves de una respuesta, a cualquier profundidad. */
function llaves(x, out = new Set()) {
  if (Array.isArray(x)) x.forEach((y) => llaves(y, out));
  else if (x && typeof x === 'object') Object.keys(x).forEach((k) => { out.add(k); llaves(x[k], out); });
  return out;
}
const PROHIBIDAS = /^(costo|margen|utilidad|ganancia)|cuenta_id|valor_cop|bajo_minimo|sin_ganancia|minimo/;

// ---------- crear ----------

test('contado con pesos y USDT: cuadra aunque el pago en USDT venga primero', () => {
  const env = base();
  // 270,27 USDT × 3.700 = 999.999; con 100.000 en efectivo da 1.099.999: el peso que falta es del redondeo y se completa
  const v = vender(env, [linea(1, 1100000)], { tipo: 'contado', pagos: [{ medio_id: env.cuenta('Wallet USDT'), monto: 270.27, tasa: 3700 }, { medio_id: env.cuenta('Efectivo'), monto: 100000 }] });
  assert.equal([v.numero, v.estado, v.total_cop, v.abonado, v.saldo].join(), '0001,pagada,1100000,1100000,0');
  assert.equal([v.costo_total, v.utilidad, v.utilidad_pct].join(), '1000000,100000,10');
  assert.equal(v.abonos.map((a) => a.medio + ':' + a.monto_cop).sort().join(), 'Efectivo:100000,Wallet USDT:1000000');
  assert.equal(v.vence, '');
  assert.equal([env.saldo('Efectivo'), env.saldo('Wallet USDT')].join(), '100000,270.27');
  assert.equal(env.fila('equipos', 'EQ-000001').estado, 'vendido');
  assert.equal([v.lineas[0].precio_sugerido, v.lineas[0].bodega, v.lineas[0].bodega_salio].join(), '1050000,BODEGA UNO,true');
});

test('crédito con abono inicial: vence según el plazo del cliente y la ganancia real es proporcional a lo pagado', () => {
  const env = base();
  const v = vender(env, [linea(1, 1100000), linea(2, 2200000)], { observacion: '  entrega   en local ', pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 1300000 }] });
  // 1.100.000 + 2.200.000 − 1.300.000 = 2.000.000; plazo 15 días desde el 20/12; ganancia 300.000 × 1,3/3,3 = 118.182
  assert.equal([v.total_cop, v.saldo, v.estado, v.vence, v.utilidad, v.observacion].join('|'), '3300000|2000000|abierta|2027-01-04|300000|entrega en local');
  assert.equal([v.saldo_cliente, v.a_favor_cliente].join(), '2000000,0');
  assert.equal(env.filas('aplicacion_abonos')[0].utilidad_realizada, 118182);
  assert.equal(v.abonos[0].con_factura, true);
  const manual = vender(env, [linea(3, 3300000)], { fecha: '2026-12-10', vence: '2026-12-30' });
  assert.equal([manual.fecha, manual.vence, manual.numero, manual.saldo_cliente].join(), '2026-12-10,2026-12-30,0002,5300000');
});

test('lo que paga de más se pregunta y abona lo más viejo; si no debe más, queda a favor', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const vieja = env.venta(UNO, [['EQ-000001', 1100000]], { fecha: '2026-12-05' }).venta;
  const d = datos([linea(2, 2200000)], { tipo: 'contado', pagos: [{ medio_id: efectivo, monto: 3000000 }] });
  // sobran 800.000 y debe 1.100.000 de antes: queda debiendo 300.000
  let r = env.api('crearVenta', d, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_excedente');
  assert.match(r.error, /\$3\.000\.000.*\$2\.200\.000.*\$800\.000 que sobran se abonan a lo que CLIENTE UNO debe de antes \(\$1\.100\.000\)/s);
  assert.equal(env.filas('ventas').length, 1, 'sin confirmar no se guarda nada');
  const v = env.ok('crearVenta', Object.assign({ confirmar_excedente: true }, d));
  assert.equal([v.saldo, v.saldo_cliente, env.fila('ventas', vieja.id).saldo].join(), '0,300000,300000');
  // 4.000.000 por una de 3.300.000: 300.000 pagan lo viejo y 400.000 quedan a favor. A crédito también vale.
  const d2 = datos([linea(3, 3300000)], { pagos: [{ medio_id: efectivo, monto: 4000000 }] });
  r = env.api('crearVenta', d2, env.admin);
  assert.match(r.error, /pagan los \$300\.000 que CLIENTE UNO debe de antes y le quedan \$400\.000 a favor/);
  const v2 = env.ok('crearVenta', Object.assign({ confirmar_excedente: true }, d2));
  assert.equal([v2.estado, v2.saldo_cliente, v2.a_favor_cliente].join(), 'pagada,0,400000');
  assert.equal(env.saldo('Efectivo'), 7000000, 'toda la plata está en la caja');
});

test('saldo a favor: en contado se usa si lo piden; a crédito se usa solo', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  env.abono({ tercero_id: UNO, medio_id: efectivo, monto: 500000 });
  const d = datos([linea(1, 1100000)], { tipo: 'contado', pagos: [{ medio_id: efectivo, monto: 600000 }] });
  const r = env.api('crearVenta', d, env.admin);
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /faltan \$500\.000/);
  const v = env.ok('crearVenta', Object.assign({ usar_a_favor: true }, d));
  assert.equal([v.estado, v.a_favor_cliente, v.abonos.map((a) => a.monto_cop).sort().join('+')].join(), 'pagada,0,500000+600000');
  assert.equal(v.abonos.filter((a) => a.con_factura).length, 1, 'el saldo a favor no es un pago de esta factura');
  env.abono({ tercero_id: UNO, medio_id: efectivo, monto: 200000 });
  assert.equal(vender(env, [linea(2, 2200000)]).saldo, 2000000);
  // con el saldo a favor y además un pago completo, sobra lo que pagó
  env.abono({ tercero_id: DOS, medio_id: efectivo, monto: 300000 });
  const r2 = env.api('crearVenta', datos([linea(3, 3300000)], { cliente_id: DOS, tipo: 'contado', usar_a_favor: true, pagos: [{ medio_id: efectivo, monto: 3300000 }] }), env.admin);
  assert.match(r2.error, /solo faltaban \$3\.000\.000\. Los \$300\.000 que sobran quedan a favor de CLIENTE DOS/);
});

test('equipos que no se pueden vender: repetido, ya vendido, en consignación (dice con quién) y en servicio técnico', () => {
  const env = base();
  assert.match(env.api('crearVenta', datos([linea(1, 1100000), linea(1, 1100000)]), env.admin).error, /IPHONE 17 256GB NEGRO \(350000000000001\) está repetido/);
  vender(env, [linea(1, 1100000)]);
  // dos personas venden el mismo equipo: la segunda recibe CONFLICT y su factura no gasta número
  let r = env.api('crearVenta', datos([linea(1, 1200000)], { cliente_id: DOS }), env.asis);
  assert.equal(r.code, 'CONFLICT');
  assert.match(r.error, /ya se vendió en la factura 0001 a CLIENTE UNO/);
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: DOS, activa: true }]);
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-18', tercero_id: DOS, equipo_id: 'EQ-000002', precio_pactado: 2200000, estado: 'en_consignacion' }]);
  env.lock((c) => {
    c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { estado: 'consignado', bodega_id: 'BO-000003' });
    c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { estado: 'reparacion' });
  });
  r = env.api('crearVenta', datos([linea(2, 2200000)]), env.admin);
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /en consignación con CLIENTE DOS/);
  r = env.api('crearVenta', datos([linea(1, 1100000), linea(2, 2200000), linea(3, 3300000)]), env.admin);
  assert.match(r.error, /^Hay equipos que no se pueden vender:\n• .*000001\) ya se vendió.*\n• .*000002\) está en consignación/);
  r = env.api('crearVenta', datos([linea(3, 3300000)]), env.asis);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_reparacion');
  assert.equal(vender(env, [linea(3, 3300000)], { confirmar_reparacion: true }, env.asis).numero, '0002');
});

test('datos incompletos o malos: mensaje claro y nada guardado', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  env.sembrar('terceros', [{ id: 'TE-000009', nombre: 'CLIENTE RETIRADO', tipo: 'cliente', activo: false }]);
  const casos = [
    [{ cliente_id: '' }, /Falta indicar el cliente/], [{ cliente_id: 'TE-999999' }, /No existe el cliente/], [{ cliente_id: 'TE-000009' }, /CLIENTE RETIRADO está inactivo/],
    [{ lineas: [] }, /Agregue al menos un equipo/], [{ lineas: [linea(9, 1)] }, /no existe en el inventario/], [{ lineas: [linea(1, 0)] }, /Escriba el precio de IPHONE 17 256GB NEGRO/], [{ lineas: [linea(1, '')] }, /Escriba el precio/],
    [{ tipo: '' }, /de contado o a crédito/], [{ fecha: '2026-12-21' }, /no puede ser futura/], [{ fecha: '2026-12-10', vence: '2026-12-09' }, /vencer antes de la fecha de la venta \(10-dic-2026\)/],
    [{ guardar_margen: true }, /Escriba el margen/], [{ margen_tipo: 'pct', margen_valor: 900 }, /no parece correcto/],
    [{ pagos: [{ medio_id: efectivo, monto: 0 }] }, /Escriba el valor que pagó en Efectivo/], [{ pagos: [{ medio_id: '', monto: 5000 }] }, /Falta indicar el medio de pago/],
    [{ pagos: [{ medio_id: env.cuenta('Wallet USDT'), monto: 10, tasa: 37 }] }, /La tasa debe estar entre/]
  ];
  casos.forEach(([extra, msg]) => {
    const r = env.api('crearVenta', datos([linea(1, 1100000)], extra), env.admin);
    assert.equal(r.code, 'VALIDATION', JSON.stringify(extra));
    assert.match(r.error, msg);
  });
  assert.equal([env.filas('ventas').length, env.filas('movimientos_caja').length, env.fila('equipos', 'EQ-000001').estado].join(), '0,0,disponible');
  assert.equal(vender(env, [linea(1, 1100000)]).numero, '0001', 'los intentos fallidos no gastan números');
});

test('un pago anterior al saldo inicial de la cuenta paga la factura y no cambia ese saldo: solo al administrador se le dice', () => {
  const env = base(), banco = env.cuenta('Bancolombia');
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'id', banco), { saldo_inicial: 800000, fecha_saldo: '2026-12-15' }));
  // lo del 10/12 ya estaba dentro de los 800.000; lo del 15/12 en adelante sí suma: 800.000 + 2.200.000
  const v = vender(env, [linea(1, 1100000)], { fecha: '2026-12-10', tipo: 'contado', pagos: [{ medio_id: banco, monto: 1100000 }] });
  assert.equal([v.saldo, env.saldo('Bancolombia'), v.abonos[0].caja_desde].join(), '0,800000,2026-12-15');
  assert.equal('caja_desde' in env.ok('getVenta', { id: v.id }, env.asis).abonos[0], false);
  const w = vender(env, [linea(2, 2200000)], { fecha: '2026-12-15', tipo: 'contado', pagos: [{ medio_id: banco, monto: 2200000 }] });
  assert.equal([env.saldo('Bancolombia'), 'caja_desde' in w.abonos[0]].join(), '3000000,false');
});

test('el mismo guardado repetido por mala señal no crea dos facturas', () => {
  const env = base(), d = datos([linea(1, 1100000)]);
  const a = env.api('crearVenta', d, env.admin, 'op-1'), b = env.api('crearVenta', d, env.admin, 'op-1');
  assert.equal([a.ok, b.ok, b.repetida, a.data.id === b.data.id, env.filas('ventas').length].join(), 'true,true,true,true,1');
});

// ---------- márgenes y protección ----------

test('margen de la factura: queda en la factura y en el historial, y si se pide pasa a ser el del cliente', () => {
  const env = base();
  // 10 % sobre 1.000.000 y 2.000.000 = 1.100.000 y 2.200.000; la línea con $150.000 fijos: 3.150.000
  const v = vender(env, [linea(1, 1100000), linea(2, 2200000)], { margen_tipo: 'pct', margen_valor: 10, guardar_margen: true });
  assert.equal([v.margen_tipo, v.margen_valor].join(), 'pct,10');
  assert.equal(v.lineas.map((l) => l.precio_sugerido).join(), '1100000,2200000');
  const t = env.fila('terceros', UNO);
  assert.equal([t.margen_tipo, t.margen_valor].join(), 'pct,10');
  assert.equal(env.filas('margenes_hist').map((m) => [m.venta_id, m.tipo, m.valor, m.anterior_tipo, m.anterior_valor].join()).join(' | '), v.id + ',pct,10,pct,5 | ,pct,10,,');
  const v2 = vender(env, [linea(3, 3150000, { margen_tipo: 'cop', margen_valor: 150000 })]);
  assert.equal([v2.margen_tipo, v2.lineas[0].margen_tipo, v2.lineas[0].margen_valor, v2.lineas[0].precio_sugerido].join(), ',cop,150000,3150000');
  // el margen que se le puso solo a un equipo también queda, contra el que le tocaba (el del cliente: 10 %)
  const ultimo = env.filas('margenes_hist').slice(2).map((m) => [m.venta_id, m.tipo, m.valor, m.anterior_tipo, m.anterior_valor, m.nota].join());
  assert.equal(ultimo.length, 1);
  assert.match(ultimo[0], new RegExp('^' + v2.id + ',cop,150000,pct,10,solo para .+ \\(\\d{15}\\)$'));
});

test('historial de márgenes: varios equipos en una factura, cada uno contra el margen de la factura; el que lleva el mismo no se anota', () => {
  const env = base();
  const v = vender(env, [linea(1, 1080000, { margen_tipo: 'pct', margen_valor: 8 }), linea(2, 2240000, { margen_tipo: 'pct', margen_valor: 12 }), linea(3, 3240000)], { margen_tipo: 'pct', margen_valor: 8 });
  assert.equal(env.filas('margenes_hist').map((m) => [m.valor, m.anterior_valor, /^solo para/.test(m.nota)].join()).join(' | '), '12,8,true | 8,5,false');
  const h = env.ok('getMargenes', {}).historial;
  assert.equal(h.every((x) => x.venta_id === v.id && x.venta_numero === '0001' && x.tercero === 'CLIENTE UNO'), true);
  // si no se le pone margen a nada no se agrega nada
  const otro = base();
  vender(otro, [linea(1, 1100000)]);
  assert.equal(otro.filas('margenes_hist').length, 0);
});

test('venta a crédito del asistente a quien ya debía: el aviso dice cuánto y desde hace cuánto', () => {
  const env = base(), aviso = () => env.filas('notificaciones').filter((n) => n.visible === true).pop().mensaje;
  vender(env, [linea(1, 1100000)], { fecha: '2026-11-10' });
  vender(env, [linea(2, 2100000)], {}, env.asis);
  assert.match(aviso(), /\(factura 0002, a crédito: debe \$2\.100\.000\)\. Ya debía \$1\.100\.000, desde hace 40 días: está en rojo$/);
  // de contado, o a quien no debía, no se dice nada
  env.ok('crearVenta', datos([linea(3, 3150000)], { cliente_id: DOS }), env.asis);
  assert.doesNotMatch(aviso(), /Ya debía/);
});

test('el asistente no puede poner márgenes: se ignoran', () => {
  const env = base();
  const v = vender(env, [linea(1, 1050000, { margen_tipo: 'pct', margen_valor: 1 })], { margen_tipo: 'pct', margen_valor: 1, guardar_margen: true }, env.asis);
  assert.equal(v.lineas[0].precio_sugerido, 1050000, 'sale del margen general, no del que mandó');
  assert.equal([env.fila('ventas', v.id).margen_tipo, env.filas('venta_lineas')[0].margen_tipo, env.fila('terceros', UNO).margen_tipo, env.filas('margenes_hist').length].join(), ',,,0');
});

test('protección de la ganancia: el asistente no puede y no se entera del mínimo; el administrador confirma', () => {
  const env = base();
  env.fijarParametro('proteccion_valor', 3); // mínimo de EQ-000001 = 1.030.000
  const d = datos([linea(1, 1020000)]);
  let r = env.api('crearVenta', d, env.asis);
  assert.equal(r.code, 'VALIDATION');
  assert.doesNotMatch(r.error, /1\.030\.000|1\.000\.000|1\.050\.000|costo|m[ií]nimo/i);
  assert.match(env.filas('notificaciones').filter((n) => n.visible === true).pop().mensaje, /intentó un precio por debajo del mínimo para CLIENTE UNO: .*\$1\.020\.000/);
  assert.equal(env.filas('ventas').length, 0);
  r = env.api('crearVenta', d, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_minimo');
  assert.match(r.error, /mínimo \$1\.030\.000/);
  const v = env.ok('crearVenta', Object.assign({ confirmar_minimo: true }, d));
  assert.equal([v.lineas[0].bajo_minimo, v.utilidad].join(), 'true,20000');
});

// ---------- permisos del asistente ----------

test('asistente: vende y consulta sin ver costos ni ganancia; no corrige, no devuelve, no anula; todo le llega al administrador', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const v = vender(env, [linea(1, 1040000), linea(2, 2100000)], { fecha: '2026-12-19', pagos: [{ medio_id: efectivo, monto: 1000000 }] }, env.asis);
  assert.equal([v.numero, v.total_cop, v.saldo, v.usuario].join(), '0001,3140000,2140000,Asistente');
  const lista = env.ok('listarVentas', {}, env.asis), una = env.ok('getVenta', { id: v.id }, env.asis);
  [v, lista, una].forEach((x) => assert.deepEqual([...llaves(x)].filter((k) => PROHIBIDAS.test(k)), []));
  // y no es solo por el filtro general: las acciones ya no los mandan
  env.ctx.reiniciarCache_();
  [env.ctx.accionListarVentas_({}, ASISTENTE), env.ctx.accionGetVenta_({ id: v.id }, ASISTENTE)].forEach((x) => assert.deepEqual([...llaves(x)].filter((k) => PROHIBIDAS.test(k)), []));
  assert.equal([lista.totales.total_cop, lista.totales.saldo, una.lineas[1].precio_cop, una.abonos[0].medio].join(), '3140000,2140000,2100000,Efectivo');
  // el administrador se entera, también de la rebaja: 1.050.000 − 1.040.000
  const aviso = env.filas('notificaciones').filter((n) => n.visible === true && n.ref_id === v.id)[0];
  assert.equal(aviso.mensaje, 'Asistente: vendió 2 equipos a CLIENTE UNO por $3.140.000 (factura 0001, a crédito: debe $2.140.000, con fecha 19-dic-2026): IPHONE 17 256GB NEGRO (350000000000001) a $1.040.000; IPHONE 17 256GB NEGRO (350000000000002) a $2.100.000. Pagó $1.000.000 en Efectivo. Rebajó $10.000 frente al precio sugerido');
  ['editarVenta', 'devolverEquipoVenta', 'anularVenta'].forEach((a) => assert.equal(env.falla(a, { id: v.id, venta_id: v.id, linea_id: v.lineas[0].id, motivo: 'x' }, env.asis), 'FORBIDDEN'));
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'crearVenta' && b.ref_id === v.id).length, 1);
  // el administrador sí ve la ganancia: 3.140.000 − 3.000.000
  const adm = env.ok('getVenta', { id: v.id });
  assert.equal([adm.costo_total, adm.utilidad, adm.lineas[0].costo, adm.lineas[0].utilidad].join(), '3000000,140000,1000000,40000');
});

test('el precio sugerido que salió de un margen puesto a mano no le llega al asistente: con 0 % es el mismo costo', () => {
  const env = base();
  const v = vender(env, [linea(1, 1100000), linea(2, 2200000)], { margen_tipo: 'pct', margen_valor: 0 }), w = vender(env, [linea(3, 3300000, { margen_tipo: 'cop', margen_valor: 0 })]);
  assert.equal(v.lineas.concat(w.lineas).map((l) => l.precio_sugerido).join(), '1000000,2000000,3000000');
  [v, w].forEach((x) => env.ok('getVenta', { id: x.id }, env.asis).lineas.forEach((l) => assert.equal(l.precio_sugerido, null)));
});

test('a un cliente inactivo no se le vende; al asistente se le dice que lo active el administrador, porque él no puede', () => {
  const env = base();
  env.sembrar('terceros', [{ id: 'TE-000009', nombre: 'CLIENTE RETIRADO', tipo: 'cliente', activo: false }]);
  const d = datos([linea(1, 1100000)], { cliente_id: 'TE-000009' });
  assert.match(env.api('crearVenta', d, env.admin).error, /CLIENTE RETIRADO está inactivo\. Actívelo en/);
  assert.match(env.api('crearVenta', d, env.asis).error, /CLIENTE RETIRADO está inactivo\. Pídale al administrador que lo active/);
  assert.equal(env.falla('cambiarEstadoTercero', { id: 'TE-000009', activo: true }, env.asis), 'FORBIDDEN');
});

// ---------- consultar ----------

test('listarVentas: filtros, totales sin anuladas, las que no tienen fecha y búsqueda por número, cliente, IMEI o producto', () => {
  const env = base([1000000, 2000000, '', 500000]);
  env.sembrar('ventas', [
    { id: 'VE-000901', fecha: '2026-11-03', cliente_id: DOS, tipo: 'credito', total_cop: 5000000, saldo: 5000000, estado: 'abierta', numero: '777', usuario: 'migracion' },
    { id: 'VE-000902', fecha: '', cliente_id: DOS, tipo: 'credito', total_cop: 400000, saldo: 400000, estado: 'abierta', numero: '', usuario: 'migracion', observacion: 'cuaderno verde' }
  ]);
  env.fijarParametro('contador_VE', 902);
  const a = vender(env, [linea(1, 1100000)], { fecha: '2026-12-10', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1100000 }] });
  const b = vender(env, [linea(2, 2200000), linea(3, 900000)], { fecha: '2026-12-15', cliente_id: DOS });
  const c = vender(env, [linea(4, 600000)], { fecha: '2026-12-16' });
  env.ok('anularVenta', { id: c.id, motivo: 'prueba' });
  env.ok('marcarSoporte', { tipo: 'venta', id: a.id, enviado: true });
  const ids = (d, s) => env.ok('listarVentas', d, s).ventas.map((v) => v.id).join();

  const mes = env.ok('listarVentas', { desde: '2026-12-01', hasta: '2026-12-31' });
  assert.equal(mes.ventas.map((v) => v.id).join(), [c.id, b.id, a.id].join(), 'la más nueva primero');
  // a: 1.100.000 (gana 100.000); b: 3.100.000 y a un equipo le falta el costo; la anulada no cuenta
  assert.deepEqual(mes.totales, { facturas: 2, equipos: 3, total_cop: 4200000, saldo: 3100000, utilidad: 100000, sin_ganancia: 1 });
  assert.equal(mes.sin_fecha.map((v) => v.id).join(), 'VE-000902', 'la que no tiene fecha se avisa aparte y no suma en el periodo');
  assert.equal(mes.ventas[1].detalle.map((d) => d.imei + ':' + d.precio_cop + ':' + d.costo).join(), '350000000000002:2200000:2000000,350000000000003:900000:null');
  const todas = env.ok('listarVentas', {});
  assert.equal([todas.ventas.length, todas.sin_fecha.length, todas.ventas[4].id, todas.totales.total_cop].join(), '5,0,VE-000902,9600000');

  assert.equal(ids({ estado: 'abierta', desde: '2026-12-01' }), b.id);
  assert.equal(ids({ estado: 'pagada' }), a.id);
  assert.equal(ids({ estado: 'anulada' }), c.id);
  assert.equal(ids({ soporte: 'enviado' }), a.id);
  assert.equal(ids({ soporte: 'pendiente' }), b.id, 'ni a una anulada ni a las de antes de la app hay que mandarles soporte');
  assert.equal(env.falla('listarVentas', { soporte: 'perdido' }), 'VALIDATION');
  assert.equal(todas.ventas.map((v) => v.origen).join(), 'venta,venta,venta,migracion,migracion');
  assert.equal(ids({ cliente_id: UNO }), [c.id, a.id].join());
  assert.equal(ids({ texto: '777' }), 'VE-000901');
  assert.equal(ids({ texto: '350000000000003' }), b.id);
  assert.equal(ids({ texto: 'cliente dos iphone' }), b.id);
  assert.equal(ids({ texto: 'Cuaderno' }, env.asis), 'VE-000902');
  // cómo está el cliente (lo que se avisa en Nueva venta): debe 5.000.000 + 400.000 + 3.100.000; la más vieja es del 3 de noviembre (47 días)
  assert.deepEqual(env.ok('listarVentas', { cliente_id: DOS, estado: 'abierta' }, env.asis).cliente, { id: DOS, nombre: 'CLIENTE DOS', saldo: 8500000, a_favor: 0, facturas: 3, dias: 47, semaforo: 'rojo', plazo_dias: 15, cupo_cop: '' });
  env.abono({ tercero_id: UNO, medio_id: env.cuenta('Efectivo'), monto: 70000 });
  const uno = env.ok('listarVentas', { cliente_id: UNO }).cliente;
  assert.equal([uno.saldo, uno.a_favor, uno.facturas, uno.semaforo].join(), '0,70000,0,');
  assert.equal(env.falla('listarVentas', { estado: 'perdida' }), 'VALIDATION');
  assert.equal(env.falla('getVenta', { id: 'VE-123456' }), 'VALIDATION');
});

// ---------- corregir ----------

test('editarVenta: si baja el precio, lo pagado de más abona lo siguiente más viejo; si sube, se debe', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const a = vender(env, [linea(1, 1100000), linea(2, 2200000)], { pagos: [{ medio_id: efectivo, monto: 3300000 }] });
  const b = vender(env, [linea(3, 3300000)]);
  // la primera baja de 2.200.000 a 2.100.000: sobran 100.000, que abonan la segunda
  const r = env.ok('editarVenta', { id: a.id, lineas: [{ id: a.lineas[1].id, precio_cop: 2100000 }], observacion: 'rebaja acordada' });
  assert.equal([r.total_cop, r.saldo, r.estado, r.utilidad, r.observacion].join('|'), '3200000|0|pagada|200000|rebaja acordada');
  assert.equal([r.saldo_cliente, r.a_favor_cliente, env.fila('ventas', b.id).saldo].join(), '3200000,0,3200000');
  assert.equal(vivos(env.filas('aplicacion_abonos')).reduce((s, x) => s + x.monto_cop, 0), 3300000, 'no se pierde ni un peso del abono');
  // sube 50.000: queda debiéndolos
  const s = env.ok('editarVenta', { id: a.id, lineas: [{ id: a.lineas[1].id, precio_cop: 2150000 }] });
  assert.equal([s.total_cop, s.saldo, s.estado].join(), '3250000,50000,abierta');
  env.ok('editarVenta', { id: a.id, observacion: 'rebaja acordada' });
  const bit = env.filas('bitacora').filter((x) => x.accion === 'editarVenta');
  assert.equal(bit.length, 2, 'guardar sin cambios no escribe nada');
  assert.match(bit[1].despues_json, /"precio 350000000000002":2150000/);
});

test('si se corrige una factura que ya se le había enviado al cliente, su remisión vuelve a quedar sin enviar', () => {
  const env = base(), a = vender(env, [linea(1, 1100000), linea(2, 2200000)]), b = vender(env, [linea(3, 3300000)]);
  const enviar = () => [a, b].forEach((v) => env.ok('marcarSoporte', { tipo: 'venta', id: v.id, enviado: true }, env.asis));
  const enviadas = () => env.ok('listarVentas', {}).ventas.map((v) => v.numero.slice(-1) + (v.soporte_enviado ? 'sí' : 'no') + (v.soporte_fecha ? '*' : '')).sort().join();
  enviar(); assert.equal(enviadas(), '1sí*,2sí*');
  assert.equal(env.ok('editarVenta', { id: a.id, lineas: [{ id: a.lineas[0].id, precio_cop: 1100000 }] }).soporte_enviado, true, 'sin cambios sigue enviada');
  assert.equal(env.ok('editarVenta', { id: a.id, lineas: [{ id: a.lineas[0].id, precio_cop: 1150000 }] }).soporte_enviado, false);
  assert.equal(enviadas(), '1no,2sí*', 'esa y ninguna otra');
  const bit = env.filas('bitacora').filter((x) => x.accion === 'editarVenta').pop();
  assert.deepEqual([JSON.parse(bit.antes_json).soporte_enviado, JSON.parse(bit.despues_json).soporte_enviado], [true, false]);
  enviar(); env.ok('editarVenta', { id: b.id, observacion: 'con caja' }); assert.equal(enviadas(), '1sí*,2no');
  // al devolver un equipo la remisión también cambia; un abono, en cambio, tiene su propio recibo
  enviar(); env.ok('registrarAbono', { cliente_id: a.cliente_id, medio_id: env.cuenta('Efectivo'), monto: 100000 }); assert.equal(enviadas(), '1sí*,2sí*');
  assert.equal(env.ok('devolverEquipoVenta', { venta_id: a.id, linea_id: a.lineas[1].id, motivo: 'llegó rayado' }).soporte_enviado, false);
  assert.equal(enviadas(), '1no,2sí*');
});

test('editarVenta: bajar por debajo de la ganancia protegida pide permiso; subir nunca', () => {
  const env = base();
  const a = vender(env, [linea(1, 900000)], { confirmar_minimo: true }), id = a.lineas[0].id;
  assert.equal(a.lineas[0].bajo_minimo, true);
  const r = env.api('editarVenta', { id: a.id, lineas: [{ id, precio_cop: 800000 }] }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_minimo');
  env.fijarParametro('proteccion_modo', 'bloquear');
  assert.equal(env.ok('editarVenta', { id: a.id, lineas: [{ id, precio_cop: 950000 }] }).lineas[0].bajo_minimo, true);
  assert.equal(env.ok('editarVenta', { id: a.id, lineas: [{ id, precio_cop: 1050000 }] }).lineas[0].bajo_minimo, false);
});

test('editarVenta: a las facturas viejas sin equipos se les corrige la fecha y el valor', () => {
  const env = base();
  env.sembrar('ventas', [{ id: 'VE-000901', fecha: '', cliente_id: UNO, tipo: 'credito', total_cop: 5000000, saldo: 3000000, estado: 'abierta', numero: '777', usuario: 'migracion' }]);
  env.sembrar('abonos', [{ id: 'AB-000901', fecha: '2026-11-01', tercero_id: UNO, moneda: 'COP', monto_moneda: 2000000, monto_cop: 2000000, usuario: 'migracion' }]);
  env.sembrar('aplicacion_abonos', [{ id: 'AP-000901', abono_id: 'AB-000901', venta_id: 'VE-000901', monto_cop: 2000000 }]);
  // con fecha 01/12 y el plazo de 15 días vence el 16/12; 4.500.000 − 2.000.000 = 2.500.000
  const r = env.ok('editarVenta', { id: 'VE-000901', fecha: '2026-12-01', total_cop: 4500000 });
  assert.equal([r.fecha, r.vence, r.dias, r.total_cop, r.saldo, r.semaforo].join(), '2026-12-01,2026-12-16,19,4500000,2500000,amarillo');
  assert.equal(r.abonos[0].con_factura, false);
  // un valor menor que lo pagado: lo que sobra le queda a favor
  const s = env.ok('editarVenta', { id: 'VE-000901', total_cop: 1500000 });
  assert.equal([s.saldo, s.estado, s.a_favor_cliente].join(), '0,pagada,500000');
  assert.equal(env.falla('editarVenta', { id: 'VE-000901', fecha: '' }), 'VALIDATION', 'no se le puede quitar la fecha');
  const v = vender(env, [linea(1, 1100000)]);
  assert.match(env.api('editarVenta', { id: v.id, total_cop: 900000 }, env.admin).error, /sale de sus equipos/);
});

test('editarVenta: la fecha se lleva el plazo y el pago que entró ese día; si ya está conciliado, pregunta', () => {
  const env = base(), banco = env.cuenta('Bancolombia');
  const v = vender(env, [linea(1, 1100000)], { fecha: '2026-12-15', vence: '2026-12-25', pagos: [{ medio_id: banco, monto: 100000 }] });
  env.abono({ tercero_id: UNO, medio_id: banco, monto: 50000, fecha: '2026-12-15', venta_id: v.id }); // abono aparte: conserva su fecha
  const r = env.ok('editarVenta', { id: v.id, fecha: '2026-12-12' });
  assert.equal([r.fecha, r.vence].join(), '2026-12-12,2026-12-22');
  assert.equal(env.filas('abonos').map((a) => a.fecha).join(), '2026-12-12,2026-12-15');
  assert.equal(env.filas('movimientos_caja').map((m) => m.fecha).join(), '2026-12-12,2026-12-15');
  env.lock((c) => c.actualizar_('movimientos_caja', c.filas_('movimientos_caja')[0], { conciliado: true }));
  const p = env.api('editarVenta', { id: v.id, fecha: '2026-12-11' }, env.admin);
  assert.equal([p.code, p.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  assert.match(p.error, /\$100\.000 en Bancolombia del 12-dic-2026/);
  assert.equal(env.ok('editarVenta', { id: v.id, fecha: '2026-12-11', confirmar_conciliado: true }).fecha, '2026-12-11');
});

test('editarVenta: pasar a contado exige que esté pagada, y solo acepta equipos de la misma factura', () => {
  const env = base();
  const a = vender(env, [linea(1, 1100000)]), b = vender(env, [linea(2, 2200000)]);
  assert.match(env.api('editarVenta', { id: a.id, tipo: 'contado' }, env.admin).error, /quedaría debiendo \$1\.100\.000 y es de contado/);
  assert.match(env.api('editarVenta', { id: a.id, lineas: [{ id: b.lineas[0].id, precio_cop: 5 }] }, env.admin).error, /no es de la factura 0001/);
  env.abono({ tercero_id: UNO, medio_id: env.cuenta('Efectivo'), monto: 1100000 });
  const r = env.ok('editarVenta', { id: a.id, tipo: 'contado' });
  assert.equal([r.tipo, r.vence, r.estado].join(), 'contado,,pagada');
  env.ok('anularVenta', { id: a.id, motivo: 'x' });
  assert.match(env.api('editarVenta', { id: a.id, observacion: 'x' }, env.admin).error, /está anulada/);
});

test('editarVenta: al cambiar de cliente, el pago hecho con la factura se va con ella y los abonos generales se quedan', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const a = vender(env, [linea(1, 1100000)], { fecha: '2026-12-05', pagos: [{ medio_id: efectivo, monto: 300000 }] });
  const b = vender(env, [linea(2, 2200000)], { fecha: '2026-12-06' });
  env.abono({ tercero_id: UNO, medio_id: efectivo, monto: 500000 }); // general: por FIFO paga la primera
  assert.equal(env.fila('ventas', a.id).saldo, 300000);
  // la primera era de CLIENTE DOS: se va con sus 300.000 y debe 800.000; los 500.000 generales pagan la segunda de CLIENTE UNO
  const r = env.ok('editarVenta', { id: a.id, cliente_id: DOS });
  assert.equal([r.cliente, r.saldo, r.saldo_cliente, env.fila('ventas', b.id).saldo].join(), 'CLIENTE DOS,800000,800000,1700000');
  assert.equal(env.filas('abonos').map((x) => x.tercero_id).join(), DOS + ',' + UNO);
  assert.equal(env.filas('movimientos_caja').map((m) => m.nota).join(), 'CLIENTE DOS,CLIENTE UNO');
  assert.equal(env.saldo('Efectivo'), 800000);
  assert.match(env.filas('bitacora').filter((x) => x.accion === 'editarVenta')[0].despues_json, /"cliente":"CLIENTE DOS"/);
});

test('editarVenta: cambiar de cliente cuando el pago de la factura también había abonado otras: dice cuáles vuelven a deber', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const una = vender(env, [linea(1, 1100000)], { fecha: '2026-12-05' }), dos = vender(env, [linea(3, 3300000)], { fecha: '2026-12-06' });
  // paga 3.700.000 por una de 2.200.000: de los 1.500.000 que sobran, 1.100.000 pagan la primera y 400.000 abonan la segunda
  const a = vender(env, [linea(2, 2200000)], { tipo: 'contado', confirmar_excedente: true, pagos: [{ medio_id: efectivo, monto: 3700000 }] });
  const saldos = () => [env.fila('ventas', una.id).saldo, env.fila('ventas', dos.id).saldo].join();
  assert.equal(saldos(), '0,2900000');
  const r = env.api('editarVenta', { id: a.id, cliente_id: DOS }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_reabiertas');
  assert.match(r.error, /Los pagos de la factura 0003 también abonaron otras facturas, que quedarían debiendo:\n• 0001: \$1\.100\.000\n• 0002: \$3\.300\.000\n¿Continuar\?/);
  assert.equal([saldos(), env.fila('ventas', a.id).cliente_id].join(), '0,2900000,' + UNO, 'sin el permiso no cambia nada');
  const v = env.ok('editarVenta', { id: a.id, cliente_id: DOS, confirmar_reabiertas: true });
  assert.equal([v.saldo, v.a_favor_cliente, saldos()].join(), '0,1500000,1100000,3300000', 'los 1.500.000 eran de CLIENTE DOS: quedan a su favor');
});

// ---------- devolver y anular ----------

test('devolver un equipo: vuelve a la bodega elegida, baja el total y lo pagado de más queda a favor', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const v = vender(env, [linea(1, 1100000), linea(2, 2200000)], { pagos: [{ medio_id: efectivo, monto: 2500000 }] });
  // sin el de 1.100.000 la factura vale 2.200.000: de los 2.500.000 pagados sobran 300.000
  assert.equal(env.falla('devolverEquipoVenta', { venta_id: v.id, linea_id: v.lineas[0].id }), 'VALIDATION', 'el motivo es obligatorio');
  const r = env.ok('devolverEquipoVenta', { venta_id: v.id, linea_id: v.lineas[0].id, motivo: 'pantalla con línea', bodega_id: 'BO-000002' });
  assert.equal([r.total_cop, r.saldo, r.estado, r.utilidad, r.equipos, r.a_favor_cliente].join(), '2200000,0,pagada,200000,1,300000');
  assert.equal([r.lineas[0].devuelta, r.lineas[0].devuelta_motivo].join(), 'true,pantalla con línea');
  const eq = env.fila('equipos', 'EQ-000001');
  assert.equal([eq.estado, eq.bodega_id, eq.venta_linea_id].join(), 'disponible,BO-000002,');
  assert.equal(env.filas('aplicacion_abonos').filter((a) => a.anulada !== true).reduce((s, a) => s + a.utilidad_realizada, 0), 200000);
  assert.match(env.api('devolverEquipoVenta', { venta_id: v.id, linea_id: v.lineas[0].id, motivo: 'x' }, env.admin).error, /ya se había devuelto/);
  // se puede volver a vender, y la nueva usa el saldo a favor: 1.100.000 − 300.000
  const v2 = vender(env, [linea(1, 1100000)]);
  assert.equal(v2.saldo, 800000);
  assert.match(env.api('devolverEquipoVenta', { venta_id: v2.id, linea_id: v.lineas[1].id, motivo: 'x' }, env.admin).error, /no es de la factura 0002/);
  // si era el único equipo, la factura se anula y la plata queda a favor
  const r2 = env.ok('devolverEquipoVenta', { venta_id: v2.id, linea_id: v2.lineas[0].id, motivo: 'no lo quiso' });
  assert.equal([r2.estado, r2.saldo, r2.a_favor_cliente].join(), 'anulada,0,300000');
  assert.match(r2.anulada_motivo, /devolución de IPHONE 17 256GB NEGRO \(350000000000001\): no lo quiso/);
  assert.equal(env.fila('equipos', 'EQ-000001').bodega_id, 'BO-000002', 'sin elegir bodega vuelve a la de donde salió');
});

test('anular dejando la plata a favor, o anulando también los pagos', () => {
  const env = base(), banco = env.cuenta('Bancolombia');
  const a = vender(env, [linea(1, 1100000)], { tipo: 'contado', pagos: [{ medio_id: banco, monto: 1100000 }] });
  assert.equal(env.falla('anularVenta', { id: a.id }), 'VALIDATION', 'el motivo es obligatorio');
  assert.match(env.api('anularVenta', { id: a.id, motivo: 'x', bodega_id: 'BO-999999' }, env.admin).error, /No existe la bodega/);
  const r = env.ok('anularVenta', { id: a.id, motivo: 'se arrepintió' });
  assert.equal([r.estado, r.total_cop, r.saldo, r.a_favor_cliente, r.anulada_motivo].join(), 'anulada,1100000,0,1100000,se arrepintió');
  assert.equal([env.fila('equipos', 'EQ-000001').estado, env.saldo('Bancolombia')].join(), 'disponible,1100000');
  // la segunda usa esos 1.100.000 y paga 1.100.000 más; al anularla con sus pagos solo sale de la caja lo que se pagó con ella
  const b = vender(env, [linea(2, 2200000)], { tipo: 'contado', usar_a_favor: true, pagos: [{ medio_id: banco, monto: 1100000 }] });
  env.lock((c) => c.actualizar_('movimientos_caja', c.filas_('movimientos_caja')[1], { conciliado: true }));
  const p = env.api('anularVenta', { id: b.id, motivo: 'error', anular_pagos: true }, env.admin);
  assert.equal([p.code, p.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  const r2 = env.ok('anularVenta', { id: b.id, motivo: 'error', anular_pagos: true, confirmar_conciliado: true, bodega_id: 'BO-000002' });
  assert.equal([r2.estado, r2.a_favor_cliente, env.saldo('Bancolombia'), env.fila('equipos', 'EQ-000002').bodega_id].join(), 'anulada,1100000,1100000,BO-000002');
  assert.equal(env.filas('abonos').map((x) => x.anulado === true).join(), 'false,true');
  assert.match(env.api('anularVenta', { id: b.id, motivo: 'otra vez' }, env.admin).error, /está anulada/);
});

test('anular con sus pagos: cuenta todo lo que se pagó al hacerla, y avisa si otra factura vuelve a deber', () => {
  const armar = () => {
    const env = base(), efectivo = env.cuenta('Efectivo');
    const a = vender(env, [linea(1, 1100000), linea(2, 2200000)], { tipo: 'contado', pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 2200000 }, { medio_id: efectivo, monto: 1100000 }] });
    // al devolver el de 1.100.000, el segundo pago queda suelto, pero se hizo con esta factura: si se devuelve la plata, son 3.300.000
    const d = env.ok('devolverEquipoVenta', { venta_id: a.id, linea_id: a.lineas[0].id, motivo: 'x' });
    assert.equal([d.abonado, d.pagos_factura, d.pagos_en_otras, d.a_favor_cliente].join(), '2200000,3300000,0,1100000');
    // esos 1.100.000 y 2.200.000 más en efectivo pagan otra de contado
    const b = vender(env, [linea(3, 3300000)], { tipo: 'contado', usar_a_favor: true, pagos: [{ medio_id: efectivo, monto: 2200000 }] });
    assert.equal([env.ok('getVenta', { id: a.id }).pagos_en_otras, b.pagos_factura].join(), '1100000,2200000');
    return { env, b, efectivo, anular: { id: a.id, motivo: 'se le devolvió todo', anular_pagos: true }, como: () => [env.fila('ventas', a.id).estado, env.fila('ventas', b.id).estado, env.fila('ventas', b.id).saldo, env.saldo('Bancolombia'), env.saldo('Efectivo')].join() };
  };
  const x = armar(), r = x.env.api('anularVenta', x.anular, x.env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_reabiertas');
  assert.match(r.error, /Los pagos de la factura 0001 también abonaron la factura 0002, que quedaría debiendo \$1\.100\.000\.\n¿Continuar\?/);
  assert.equal(x.como(), 'pagada,pagada,0,2200000,3300000', 'sin el permiso no cambia nada');
  const r2 = x.env.ok('anularVenta', Object.assign({ confirmar_reabiertas: true }, x.anular));
  assert.equal([r2.saldo_cliente, r2.a_favor_cliente, x.como()].join(), '1100000,0,anulada,abierta,1100000,0,2200000');
  // si el cliente tiene otra plata que la cubre, nadie queda debiendo y no hay qué preguntar
  const y = armar();
  y.env.abono({ tercero_id: UNO, medio_id: y.efectivo, monto: 1500000 });
  assert.equal(y.env.ok('anularVenta', y.anular).a_favor_cliente, 400000);
  assert.equal(y.como(), 'anulada,pagada,0,0,3700000');
  // si se anula la otra, los pagos de esta ya no están allá: se puede devolver la plata sin preguntar
  const z = armar();
  z.env.ok('anularVenta', { id: z.b.id, motivo: 'x' });
  assert.equal(z.env.ok('getVenta', { id: z.anular.id }).pagos_en_otras, 0);
  assert.equal(z.env.ok('anularVenta', z.anular).a_favor_cliente, 2200000, 'quedan los de la otra');
});

test('una factura que salió de consignación: la devolución cierra la consignación y no se le cambia el cliente', () => {
  const env = base();
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE UNO', tipo: 'consignacion', tercero_id: UNO, activa: true }]);
  env.sembrar('consignaciones', ['1', '2'].map((n) => ({ id: 'CO-00000' + n, fecha_entrega: '2026-12-18', tercero_id: UNO, equipo_id: 'EQ-00000' + n, precio_pactado: n + '100000', estado: 'vendida' })));
  const v = env.lock((c) => {
    ['EQ-000001', 'EQ-000002'].forEach((id) => c.actualizar_('equipos', c.buscar_('equipos', 'id', id), { estado: 'consignado', bodega_id: 'BO-000003' }));
    const r = c.registrarVenta_({
      cliente: c.buscar_('terceros', 'id', UNO), tipo: 'credito', origen: 'consignacion',
      lineas: [1, 2].map((n) => ({ equipo: c.buscar_('equipos', 'id', 'EQ-00000' + n), precio_cop: n * 1100000, consignacion_id: 'CO-00000' + n }))
    }, { email: 'admin@ejemplo.com', rol: 'admin' });
    c.filas_('consignaciones').forEach((x) => c.actualizar_('consignaciones', x, { venta_id: r.venta.id }));
    return r;
  });
  assert.match(env.api('editarVenta', { id: v.venta.id, cliente_id: DOS }, env.admin).error, /salió de una consignación/);
  assert.match(env.api('editarVenta', { id: v.venta.id, fecha: '2026-12-17' }, env.admin).error, /no puede ser de antes de la entrega: .+ se le dejó en consignación el 18-dic-2026/);
  env.ok('editarVenta', { id: v.venta.id, fecha: '2026-12-19' });
  const l = env.ok('getVenta', { id: v.venta.id }).lineas[0];
  env.ok('devolverEquipoVenta', { venta_id: v.venta.id, linea_id: v.lineas[0].id, motivo: 'no lo vendió' });
  assert.equal(env.filas('consignaciones').map((c) => c.estado).join(), 'devuelta,vendida');
  assert.equal([env.fila('equipos', 'EQ-000001').estado, env.fila('equipos', 'EQ-000001').bodega_id].join(), 'disponible,BO-000001', 'no vuelve a la bodega del cliente');
  assert.equal([l.bodega_id, l.bodega, l.bodega_salio].join(), 'BO-000001,BODEGA UNO,false', 'y es la que se había dicho antes de devolverlo');
  assert.match(env.api('devolverEquipoVenta', { venta_id: v.venta.id, linea_id: v.lineas[1].id, motivo: 'x', bodega_id: 'BO-000003' }, env.admin).error, /bodega propia y activa/);
});

test('una consignación que ya tenía un abono de antes de la app: no es un pago de la factura y al anularla le queda a favor', () => {
  const env = base();
  // vale 1.200.000; antes de la app abonó 400.000 y al facturar pagó 300.000 → debe 500.000
  const id = env.lock((c) => c.registrarVenta_({
    cliente: c.buscar_('terceros', 'id', UNO), fecha: '2026-12-15', tipo: 'credito', origen: 'consignacion', abonado_previo: 400000,
    lineas: [{ equipo: c.buscar_('equipos', 'id', 'EQ-000001'), precio_cop: 1200000 }], pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 300000 }]
  }, ADMIN)).venta.id;
  const v = env.ok('getVenta', { id });
  assert.equal([v.abonado, v.saldo, v.abonos.map((a) => a.monto_cop + ':' + a.con_factura).sort().join('/')].join(), '700000,500000,300000:true/400000:false');
  assert.equal(v.pagos_factura, 300000, 'es lo que la ventana de anular dice que sale de la caja');
  // si se corrige la fecha de la factura, los dos la siguen: ninguno queda con una fecha que no es
  assert.equal(env.ok('editarVenta', { id, fecha: '2026-12-12' }).abonos.map((a) => a.fecha).join(), '2026-12-12,2026-12-12');
  const r = env.ok('anularVenta', { id, motivo: 'no era', anular_pagos: true });
  assert.equal([r.estado, r.a_favor_cliente, env.saldo('Efectivo')].join(), 'anulada,400000,0');
});

// ---------- todo junto ----------

test('240 operaciones revueltas (siempre las mismas): después de cada una cuadran la plata, las facturas y el inventario', () => {
  let s = 20261220;
  const az = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; }, elige = (l) => l[az(l.length)];
  const env = base([1000000, 2000000, 3000000, 1500000, '', 2500000, 900000, 3300000]), efectivo = env.cuenta('Efectivo'), wallet = env.cuenta('Wallet USDT');
  const suma = (l, k) => l.reduce((t, x) => t + (Number(x[k]) || 0), 0), dia = () => '2026-12-' + (10 + az(11)), hechas = {};
  const foto = () => JSON.stringify(['ventas', 'venta_lineas', 'abonos', 'aplicacion_abonos', 'movimientos_caja', 'equipos', 'movimientos_inventario'].map((h) => env.filas(h)));
  /** Acepta lo que se pregunte; lo que no se puede hacer no debe dejar nada a medias. */
  function hacer(accion, d) {
    const antes = foto(), r = env.api(accion, d, env.admin);
    if (r.ok) { hechas[accion] = (hechas[accion] || 0) + 1; return; }
    assert.ok(['CONFIRMAR', 'VALIDATION'].includes(r.code), r.error);
    assert.equal(foto(), antes, accion + ' no se guardó pero dejó cambios');
    if (r.code === 'CONFIRMAR') hacer(accion, Object.assign({}, d, { [r.campo]: true }));
  }
  function revisar(paso) {
    const ventas = env.filas('ventas'), lineas = env.filas('venta_lineas'), abonos = env.filas('abonos'), usos = env.filas('aplicacion_abonos').filter((a) => a.anulada !== true);
    const caja = env.filas('movimientos_caja').filter((m) => m.anulado !== true), debe = {}, favor = {};
    ventas.forEach((v) => {
      const suyos = usos.filter((a) => a.venta_id === v.id), vivas = lineas.filter((l) => l.venta_id === v.id && l.devuelta !== true), pagado = suma(suyos, 'monto_cop');
      if (v.estado === 'anulada') { assert.equal(suyos.length + v.saldo, 0, paso); return; }
      assert.deepEqual([v.total_cop, v.saldo, v.estado], [suma(vivas, 'precio_cop'), v.total_cop - pagado, v.total_cop > pagado ? 'abierta' : 'pagada'], paso + ' · factura ' + v.numero);
      if (v.utilidad !== '') assert.ok(suma(suyos, 'utilidad_realizada') === Math.round(v.utilidad * pagado / v.total_cop), paso + ' · ganancia real de la factura ' + v.numero);
      suyos.forEach((a) => assert.equal(abonos.find((b) => b.id === a.abono_id).tercero_id, v.cliente_id, paso + ' · pago de otro cliente'));
      debe[v.cliente_id] = (debe[v.cliente_id] || 0) + v.saldo;
    });
    abonos.forEach((b) => {
      const usado = suma(usos.filter((a) => a.abono_id === b.id), 'monto_cop'), en = caja.filter((m) => m.ref_id === b.id);
      assert.deepEqual(en.map((m) => m.monto), b.anulado === true ? [] : [b.monto_moneda], paso + ' · la caja no dice lo mismo que el abono');
      assert.ok(usado <= (b.anulado === true ? 0 : b.monto_cop), paso + ' · abono usado de más');
      if (b.anulado !== true) favor[b.tercero_id] = (favor[b.tercero_id] || 0) + b.monto_cop - usado;
    });
    [UNO, DOS].forEach((c) => assert.ok(!(debe[c] > 0 && favor[c] > 0), paso + ' · debe y tiene a favor'));
    env.filas('equipos').forEach((e) => assert.equal(lineas.filter((l) => l.equipo_id === e.id && l.devuelta !== true && ventas.find((v) => v.id === l.venta_id).estado !== 'anulada').length, e.estado === 'vendido' ? 1 : 0, paso + ' · ' + e.id));
  }
  for (let i = 1; i <= 240; i++) {
    const vivas = env.filas('ventas').filter((v) => v.estado !== 'anulada'), libres = env.filas('equipos').filter((e) => e.estado === 'disponible'), v = vivas.length ? elige(vivas) : null, op = v ? az(10) : 0;
    const suyas = v ? env.filas('venta_lineas').filter((l) => l.venta_id === v.id && l.devuelta !== true) : [];
    if (op <= 2 && libres.length) {
      const lineas = libres.slice(0, 1 + az(3)).map((e) => ({ equipo_id: e.id, precio_cop: (e.costo_total || 1000000) + az(400) * 1000 - 90000 + az(900) })), total = suma(lineas, 'precio_cop'), contado = az(2) === 0;
      const abona = contado ? total + az(3) * 350000 : Math.round(total / 3), tasa = 3500 + az(400);
      hacer('crearVenta', { cliente_id: elige([UNO, DOS]), tipo: contado ? 'contado' : 'credito', fecha: dia(), lineas, usar_a_favor: az(3) === 0, pagos: az(2) ? [{ medio_id: efectivo, monto: 100000 }, { medio_id: wallet, monto: Math.round((abona - 100000) / tasa * 100) / 100, tasa }] : contado || az(2) ? [{ medio_id: efectivo, monto: abona }] : [] });
    } else if (op === 3) { // casi siempre abona una parte de lo que debe: así hay facturas a medio pagar
      const c = elige([UNO, DOS]), debe = suma(vivas.filter((x) => x.cliente_id === c), 'saldo');
      if (debe || !az(6)) env.abono({ tercero_id: c, medio_id: efectivo, fecha: dia(), monto: Math.round((debe || 900000) * (10 + az(50)) / 100) });
    }
    else if (op === 4 || op === 5) hacer('editarVenta', { id: v.id, fecha: dia(), tipo: az(2) ? 'credito' : v.tipo, cliente_id: az(3) ? v.cliente_id : elige([UNO, DOS]), lineas: suyas.map((l) => ({ id: l.id, precio_cop: l.precio_cop + (az(7) - 3) * 110000 })) });
    else if (op === 6) hacer('devolverEquipoVenta', { venta_id: v.id, linea_id: elige(suyas).id, motivo: 'prueba' });
    else if (op === 7) hacer('anularVenta', { id: v.id, motivo: 'prueba', anular_pagos: az(3) === 0 });
    else if (op > 7) { // se le devuelve un pago que quedó suelto: si no, lo que tiene a favor crece y paga todo lo nuevo
      const usado = (b) => suma(env.filas('aplicacion_abonos').filter((a) => a.abono_id === b.id && a.anulada !== true), 'monto_cop'), suelto = env.filas('abonos').filter((b) => b.anulado !== true && usado(b) < b.monto_cop);
      if (suelto.length) env.lock((c) => c.anularAbono_(c.buscar_('abonos', 'id', elige(suelto).id), 'prueba'));
    }
    revisar('paso ' + i);
  }
  ['crearVenta', 'editarVenta', 'devolverEquipoVenta', 'anularVenta'].forEach((a) => assert.ok(hechas[a] > 15, a + ' casi no se probó: ' + hechas[a]));
});
