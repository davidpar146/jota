'use strict';
/**
 * Que aguante en Google: actualizar la hoja de la versión anterior, cortes a la mitad, dos personas a la vez, límites de Google,
 * lo que se lee de más y la app con la red fallando. Las ayudas están en google.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { base } = require('./base');
const { GS, APP, ARCHIVOS, hojaAnterior, foto, vigilar, carrera, coherencia, celular } = require('./google');

const COPIA = 'JOTA_DB_antes_de_' + base().ctx.versionHoja_() + '_2026-12-20';
const venta = (equipo, precio, mas) => Object.assign({ cliente_id: 'TE-000001', tipo: 'credito', lineas: [{ equipo_id: equipo, precio_cop: precio }], pagos: [] }, mas);
/** Agrega muchas filas a una pestaña de una vez. */
function llenar(env, hoja, n, f) {
  const h = env.hoja(hoja), enc = h.datos[0];
  for (let i = 1; i <= n; i++) { const o = f(i); h.datos.push(enc.map((k) => (o[k] === undefined ? '' : o[k]))); }
  h.maxFilas = h.datos.length + 1000;
}
const num = (p, n) => p + '-' + String(n).padStart(6, '0');

// ---------- Actualizar la hoja de la versión anterior ----------

test('hoja de la versión anterior: el primer ingreso la actualiza con copia, arregla lo que Google convirtió y no pierde nada', () => {
  const env = hojaAnterior();
  vigilar(env);
  const e = env.entrar();
  assert.equal(e.ok, true, e.error);
  const s = e.data.session;
  assert.deepEqual(env.copias(), [COPIA]);
  assert.equal(env.filas('parametros').find((p) => p.clave === 'version_esquema').valor, env.ctx.versionHoja_());
  assert.equal(env.filas('parametros').find((p) => p.clave === 'tasa_usdt_hoy').valor, 3650, 'lo que ya estaba configurado se respeta');
  // Google había vuelto número el IMEI, fecha las fechas y 8.9049E+31 el EID
  assert.equal(JSON.stringify(env.filas('equipos').map((q) => [q.imei, q.fecha_ingreso, q.imei2, q.eid, q.upc])), JSON.stringify([
    ['350000000000001', '2026-11-01', '', '', ''], ['350000000000002', '2026-11-05', '', '', ''], ['350000000000003', '2026-12-01', '', '', ''],
    ['350000000000004', '2026-12-17', '350000000000012', '89049032000001000000012345678901', '194253000001'], ['350000000000005', '2026-12-17', '', '', '']]), 'el EID sale de la bitácora; el que no está allá queda vacío');
  assert.equal(JSON.stringify(env.filas('ventas').map((v) => [v.fecha, v.vence, v.numero, v.total_cop, v.saldo])), '[["2026-11-10","2026-12-01","0001",5000000,3000000],["2026-11-20","","905",1000000,1000000]]');
  assert.deepEqual([env.filas('prestamos')[0].fecha_inicio, env.filas('plan_capital')[0].periodo, env.filas('terceros')[0].telefono_whatsapp], ['2026-06-01', '2027-01', '573001112233']);
  assert.equal(env.filas('plan_capital')[1].periodo, 'febrero 2027', 'lo que no se entiende queda como lo escribieron');
  assert.equal(env.filas('gastos')[0].categoria_id, env.filas('categorias_gasto').find((c) => c.nombre === 'Arriendo y administración').id);
  assert.equal(env.ok('mediosPago', {}, s).find((m) => m.nombre === 'Wallet USDT').tipo, 'wallet', 'igual que en Bancos, aunque la cuenta vieja no traía el tipo');
  assert.equal(env.ok('buscarImei', { imei: '350000000000002' }, s).id, 'EQ-000002');
  assert.equal(env.ok('buscarImei', { imei: '350000000000012' }, s).id, 'EQ-000004', 'también por el IMEI 2');
  assert.equal(JSON.stringify(env.ok('getCartera', {}, s).map((c) => c.saldo).sort()), '[1000000,3000000]');
  // y se puede trabajar enseguida
  const v = env.ok('crearVenta', venta('EQ-000002', 3000000), s);
  assert.equal(v.numero, '0002', 'la numeración arranca en 0001 y salta las que ya existen');
  assert.deepEqual(coherencia(env), []);
  assert.equal(env.entrar('tok-asis').ok, true);
  assert.deepEqual(env.copias(), [COPIA], 'una sola copia');
});

test('si Google corta la actualización en cualquier punto, el siguiente ingreso la termina y queda igual', () => {
  const bien = hojaAnterior(), v = vigilar(bien);
  assert.equal(bien.entrar().ok, true);
  const esperado = foto(bien), total = v.escrituras.length;
  assert.ok(total > 80 && total < 160, 'escrituras de una actualización: ' + total);
  for (let n = 1; n <= total; n++) {
    const env = hojaAnterior(), w = vigilar(env), donde = 'corte en la escritura ' + n;
    w.cortar = n;
    assert.equal(env.entrar().ok, false, donde);
    w.cortar = 0;
    const r = env.entrar();
    assert.equal(r.ok, true, donde + ': ' + r.error);
    assert.deepEqual(foto(env), esperado, donde + ' (' + w.escrituras[n - 1][0] + ')');
    assert.deepEqual(env.copias(), [COPIA], donde + ': la copia es la de antes de empezar');
  }
});

test('si una versión futura agrega una columna y nadie sube el número de versión, la hoja igual la recibe', () => {
  const env = base();
  env.ok('ping');
  env.ctx.ESQUEMA.gastos.push('comprobante'); // lo que haría pegar un servidor con una columna más
  env.reloj('2026-12-21T10:00:00-05:00');
  assert.equal(env.api('ping', {}, env.admin).ok, true);
  assert.ok(env.hoja('gastos').datos[0].includes('comprobante'));
  env.ctx.conLock_(() => env.ctx.insertar_('gastos', { id: 'GA-900000', descripcion: 'X', comprobante: 'FACTURA 123' }));
  assert.equal(env.filas('gastos').find((g) => g.id === 'GA-900000').comprobante, 'FACTURA 123');
  const viejo = hojaAnterior();
  viejo.entrar();
  viejo.ctx.ESQUEMA.gastos.push('comprobante'); // el mismo día se pega otra versión
  viejo.cache.delete('esquema');
  viejo.entrar();
  assert.equal(new Set(viejo.copias()).size, 2, 'cada actualización tiene su copia, aunque sean el mismo día');
  const v = vigilar(env);
  env.ok('ping');
  assert.equal(v.escrituras.length, 0, 'y ya no se vuelve a actualizar');
});

test('dos personas entran a la vez recién publicada la versión: la actualiza una sola y la otra espera', () => {
  const bien = hojaAnterior(), una = vigilar(bien);
  bien.entrar();
  const env = hojaAnterior(), v = vigilar(env);
  const r = carrera(env, ['login', { idToken: 'tok-asis' }], ['login', { idToken: 'tok-admin' }]);
  assert.deepEqual([r.primero.ok, r.despues.ok], [true, true]);
  assert.deepEqual(env.copias(), [COPIA]);
  assert.deepEqual(foto(env), foto(bien), 'sin filas repetidas');
  assert.ok(v.escrituras.length < una.escrituras.length + 20, 'una actualización, no dos: ' + v.escrituras.length + ' (una son ' + una.escrituras.length + ')');
  // si la otra tarda más de lo que se puede esperar, el mensaje dice qué hacer
  const lento = hojaAnterior(), lock = lento.ctx.LockService.getScriptLock();
  lock.tryLock(1);
  const x = lento.entrar();
  assert.equal([x.code, x.ocupado].join(), 'CONFLICT,true');
  assert.match(x.error, /actualizando la hoja/);
  lock.releaseLock();
  assert.equal(lento.entrar().ok, true);
});

test('columnas que el dueño agregó, sin título o en otro orden: no se tocan ni se borran, y todo se sigue leyendo bien', () => {
  const env = hojaAnterior(), h = env.hoja('ventas'), enc = h.datos[0], entrega = new Date('2026-12-01T05:00:00Z');
  const orden = ['saldo', 'MI ENTREGA'].concat(enc.filter((c) => c !== 'saldo')), sinTitulo = orden.length;
  h.datos = [orden.concat('')].concat(h.datos.slice(1).map((r, i) => orden.map((c) => (c === 'MI ENTREGA' ? entrega : r[enc.indexOf(c)])).concat(777 + i)));
  h.colTexto.clear();
  const v = vigilar(env), s = env.entrar().data.session;
  assert.deepEqual(h.datos[0].slice(0, sinTitulo + 1), orden.concat(''));
  assert.equal(h.datos[0][sinTitulo + 1], 'margen_tipo', 'las columnas nuevas van después de todo lo que había');
  assert.equal(JSON.stringify(env.ok('getCartera', {}, s).map((c) => c.saldo).sort()), '[1000000,3000000]');
  v.limpiar();
  env.ok('crearVenta', venta('EQ-000001', 3000000), s);
  env.ok('registrarAbono', { cliente_id: 'TE-000002', monto: 400000, medio_id: 'CU-000001' }, s);
  assert.deepEqual([h.datos[1][1], h.datos[2][1], h.datos[1][sinTitulo], h.datos[2][sinTitulo]], [entrega, entrega, 777, 778]);
  assert.equal(h.datos[2][0], 600000, 'el saldo se guardó en su columna, aunque sea la primera');
  assert.ok(v.escrituras.filter((x) => x[0] === 'ventas').every((x) => !(x[2] <= 2 && x[2] + x[3] > 2) && !(x[2] <= sinTitulo + 1 && x[2] + x[3] > sinTitulo + 1)), 'nunca se escribe encima de las columnas propias: podrían tener fórmulas');
});

test('filas escritas a mano: una fórmula propia arrastrada o casillas sin marcar no cuentan como filas, y las fechas se leen como en Colombia', () => {
  const env = base(), h = env.hoja('gastos'), n = h.datos[0].length;
  h.datos[0][n] = 'MI FÓRMULA';
  const cat = env.filas('categorias_gasto')[0].id, fila = (o) => h.datos.push(h.datos[0].map((k) => (o[k] === undefined ? '' : o[k])));
  [['GA-000001', '5/12/2026'], ['GA-000002', '05-12-26'], ['GA-000003', 46361], ['GA-000004', '12/25/2026'], ['GA-000005', '2026-12-05']].forEach((x) => fila({ id: x[0], fecha: x[1], descripcion: 'A MANO', clase: 'operativo', valor: 1000, categoria_id: cat }));
  for (let i = 0; i < 30; i++) fila({ 'MI FÓRMULA': 0, anulado: false });
  const g = env.ok('listarGastos', {}).gastos;
  assert.equal(g.length, 5);
  assert.equal(g.filter((x) => x.fecha === '2026-12-05').length, 4);
  assert.equal(g.find((x) => x.id === 'GA-000004').fecha, '2026-12-25', 'si el mes no puede ser, van al revés');
});

// ---------- Guardar ----------

test('límites de Google: un texto que no cabe en una celda se rechaza antes de escribir nada', () => {
  const env = base(), v = vigilar(env);
  assert.throws(() => env.lock((c) => {
    c.insertar_('terceros', { id: 'TE-000009', nombre: 'NO DEBE QUEDAR' });
    c.insertar_('bitacora', { id: 'BI-999999', despues_json: 'x'.repeat(50001) });
  }), /demasiado largo/);
  assert.equal(v.escrituras.length, 0);
});

test('si Google falla mientras guarda, la app no dice que no quedó: pide revisar antes de repetir', () => {
  const env = base(), v = vigilar(env);
  v.cortar = 3;
  const r = env.api('crearVenta', venta('EQ-000001', 2000000), env.admin, 'clave-1');
  assert.equal(r.code, 'RED', 'la app conserva la clave: repetirlo no duplica');
  assert.match(r.error, /revise si ya quedó/);
  // Al asistente los errores internos le llegan sin detalle, pero este no puede cambiarse por "intente de nuevo": lo repetiría
  const otro = base(), w = vigilar(otro);
  w.cortar = 3;
  assert.match(otro.api('crearVenta', venta('EQ-000001', 2000000), otro.asis, 'clave-2').error, /revise si ya quedó/);
  // y tampoco si lo que faltó no se pudo ni anotar
  const peor = base(), z = vigilar(peor), cache = peor.ctx.CacheService.getScriptCache();
  peor.ctx.CacheService = { getScriptCache: () => Object.assign({}, cache, { put: (k, ...x) => { if (k === 'por_escribir') throw new Error('sin espacio'); return cache.put(k, ...x); } }) };
  z.cortar = 3;
  const s = peor.api('crearVenta', venta('EQ-000001', 2000000), peor.asis, 'clave-3');
  assert.deepEqual([s.code, /revise si ya quedó/.test(s.error)], ['INTERNAL', true], s.error);
});

test('cada pestaña se escribe junta: un traslado de equipos salteados y una venta usan pocas escrituras y no leen en medio', () => {
  const env = base();
  llenar(env, 'equipos', 900, (i) => ({ id: num('EQ', i + 3), imei: String(360000000000000 + i), producto_id: 'PR-000001', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 1000000, costo_total: 1000000 }));
  env.fijarParametro('contador_EQ', 903);
  const v = vigilar(env), orden = [];
  const imeis = Array.from({ length: 200 }, (_, i) => String(360000000000001 + i * 4 + (i % 3)));
  assert.equal(env.ok('trasladarEquipos', { imeis, bodega_destino: 'BO-000002' }).cantidad, 200);
  const enEquipos = v.escrituras.filter((x) => x[0] === 'equipos');
  assert.ok(enEquipos.length <= 6, 'escrituras en equipos: ' + enEquipos.length);
  assert.ok(v.escrituras.length <= 12, 'escrituras en total: ' + v.escrituras.length);
  assert.equal(env.filas('equipos').filter((e) => e.bodega_id === 'BO-000002').length, 200);
  // Google junta las escrituras que van seguidas; una lectura en medio las parte
  const push = Array.prototype.push;
  v.limpiar();
  v.lecturas.push = function (x) { orden.push('L'); return push.call(this, x); };
  v.escrituras.push = function (x) { orden.push('E'); return push.call(this, x); };
  env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'contado', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 2000000 }, { equipo_id: 'EQ-000003', precio_cop: 4000000 }], pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 6000000 }] });
  assert.match(orden.join(''), /^L+E+$/);
  assert.ok(v.escrituras.length <= 10, 'una escritura por pestaña, aunque las filas no estén seguidas: ' + v.escrituras.length);
});

test('lo que falla dentro de una carga se deshace solo: lo de antes y lo de después quedan, y las filas siguen siendo las mismas', () => {
  const env = base();
  env.lock((c) => {
    const uno = c.buscar_('equipos', 'id', 'EQ-000001'), dos = c.buscar_('equipos', 'id', 'EQ-000002'), nuevo = (n) => c.insertar_('terceros', { id: c.siguienteId_('TE'), nombre: n, activo: true });
    c.actualizar_('equipos', uno, { nota: 'antes' });
    const r = c.intentar_(() => {
      c.actualizar_('equipos', uno, { nota: 'mal', estado: 'baja' });
      c.actualizar_('equipos', dos, { nota: 'mal' });
      nuevo('MAL UNO');
      assert.equal(c.intentar_(() => { nuevo('MAL DOS'); c.actualizar_('equipos', uno, { nota: 'peor' }); throw new Error('interno'); }).ok, false);
      assert.deepEqual([uno.nota, c.filas_('terceros').length], ['mal', 5], 'lo de adentro se deshace sin tocar lo de afuera');
      throw new Error('fila mala');
    });
    assert.equal(r.error.message, 'fila mala');
    assert.equal(c.buscar_('equipos', 'id', 'EQ-000001'), uno, 'la misma fila y no una copia: copiar todo por cada fila del Excel tomaba minutos');
    nuevo('BUENO');
  });
  assert.equal(JSON.stringify(env.filas('equipos').slice(0, 2).map((e) => [e.estado, e.nota])), '[["disponible","antes"],["disponible",""]]');
  assert.equal(JSON.stringify(env.filas('terceros').slice(4).map((t) => [t.id, t.nombre])), '[["TE-000005","BUENO"]]', 'el número que no se usó vuelve a quedar libre');
});

test('Excel con la misma fila dos veces: lo que mostró la vista previa se guarda, sin duplicar y sin tumbar la carga', () => {
  const casos = {
    clientes: [{ fila: 6, nombre: 'CLIENTE REPETIDO', telefono: '3101112233', plazo: 8 }, { fila: 7, nombre: 'CLIENTE REPETIDO', telefono: '3101112233', plazo: 8 }, { fila: 8, nombre: 'OTRO CLIENTE', telefono: '3101112244' }],
    equipos: [{ fila: 6, id: 'EQ-000001', costo_cop: 1500000 }, { fila: 7, id: 'EQ-000001', costo_cop: 1600000 }]
  };
  const env = base(), previa = env.ok('cargarDatos', { hojas: casos }), r = env.ok('cargarDatos', { hojas: casos, aplicar: true });
  assert.deepEqual(r.hojas, previa.hojas);
  assert.equal(env.filas('terceros').filter((t) => t.nombre === 'CLIENTE REPETIDO').length, 1);
  assert.equal(env.filas('equipos').find((e) => e.id === 'EQ-000001').costo_cop, 1600000, 'vale lo último');
  const claves = env.filas('cargas').map((c) => c.clave);
  assert.equal(new Set(claves).size, claves.length, 'cada fila se recuerda una vez');
  // Otro error parecido se ve de una vez, no cuando ya se está guardando
  assert.throws(() => env.ctx.conLock_(() => env.ctx.actualizar_('equipos', { id: 'EQ-000001' }, { nota: 'x' })), /no está en la hoja/);
});

test('un intento rechazado deja su aviso guardado antes de soltar el turno', () => {
  const env = base(), orden = [], S = env.ctx.SpreadsheetApp, L = env.ctx.LockService, v = vigilar(env), push = Array.prototype.push;
  v.escrituras.push = function (x) { orden.push('escribe'); return push.call(this, x); };
  env.ctx.SpreadsheetApp = Object.assign({}, S, { flush: () => { orden.push('guarda'); } });
  env.ctx.LockService = { getScriptLock: () => { const l = L.getScriptLock(); return Object.assign({}, l, { releaseLock: () => { orden.push('suelta'); l.releaseLock(); } }); } };
  assert.notEqual(env.falla('crearVenta', venta('EQ-000003', 1000000), env.asis), '', 'vender por debajo del mínimo no se permite');
  assert.equal(orden.slice(-3).join(' '), 'escribe guarda suelta');
  assert.equal(env.filas('ventas').length, 0);
});

// ---------- Guardados que no se repiten ----------

test('la respuesta de un guardado repetido llega completa aunque el primero no haya terminado de responder, y aunque sea muy grande', () => {
  const env = base(), U = env.ctx.Utilities, d = venta('EQ-000001', 2000000);
  // El reintento toma el turno apenas el primero lo suelta: la venta ya está en la hoja, pero la respuesta todavía no.
  const uno = env.api('crearVenta', d, env.admin, 'k1'), llave = [...env.cache.keys()].find((k) => /^op_.*k1$/.test(k)), completa = env.cache.get(llave);
  env.ctx.marcarOp_(llave.slice(3), { ok: true, data: null, pendiente: true });
  let esperas = 0;
  env.ctx.Utilities = Object.assign({}, U, { sleep: () => { if (++esperas === 3) env.cache.set(llave, completa); } });
  const dos = env.api('crearVenta', d, env.admin, 'k1');
  assert.deepEqual([dos.repetida, dos.data.numero, esperas], [true, uno.data.numero, 3]);
  // Si el primero murió antes de responder, se espera un momento y se contesta que ya quedó
  env.ctx.marcarOp_(llave.slice(3), { ok: true, data: null, pendiente: true });
  esperas = 10;
  const tres = env.api('crearVenta', d, env.admin, 'k1');
  assert.deepEqual([tres.ok, tres.data, tres.repetida], [true, null, true]);
  assert.equal(env.filas('ventas').length, 1);
  // Al soltar el turno ya se sabe que quedó: quien estaba esperando con la misma clave no lo guarda otra vez
  const turno = env.ctx.LockService;
  let alSoltar = null;
  env.ctx.LockService = { getScriptLock: () => { const l = turno.getScriptLock(); return Object.assign({}, l, { releaseLock: () => { alSoltar = env.ctx.respuestaOp_(llave.slice(3).replace(/k1$/, 'k3')); l.releaseLock(); } }); } };
  env.api('crearVenta', venta('EQ-000002', 3000000), env.admin, 'k3');
  env.ctx.LockService = turno;
  assert.equal(alSoltar && alSoltar.pendiente, true);
  // Más de 100 KB: se guarda por partes
  const grande = { ok: true, data: Array.from({ length: 4000 }, (_, i) => 'equipo ' + i + ' con tilde é' + 'x'.repeat(40)) };
  env.ctx.marcarOp_('admin_k2', grande);
  assert.ok(JSON.stringify(env.ctx.respuestaOp_('admin_k2')) === JSON.stringify(grande));
  env.cache.delete('op_admin_k2_1');
  assert.equal(env.ctx.respuestaOp_('admin_k2').data, null, 'si Google borró una parte no llega a medias, pero se sabe que ya se guardó');
});

// ---------- Lo que se lee ----------

test('campana, tasa y bitácora leen solo el final de sus pestañas y muestran lo mismo que leyéndolo todo', () => {
  const env = base(), dia = (i) => '2026-' + String(1 + Math.floor(i / 560)).padStart(2, '0') + '-' + String(1 + (Math.floor(i / 20) % 28)).padStart(2, '0') + ' 10:00';
  llenar(env, 'notificaciones', 6000, (i) => ({ id: num('NO', i), fecha: dia(i), para: i % 3 ? 'asistente@ejemplo.com' : 'Admin@ejemplo.com', mensaje: 'AVISO ' + i, leida: false, visible: true, enviada: true }));
  llenar(env, 'bitacora', 6000, (i) => ({ id: num('BI', 100 + i), fecha: dia(i), usuario: i === 7 || i % 2 ? 'admin@ejemplo.com' : 'asistente@ejemplo.com', accion: 'crearVenta', ref_id: num('VE', i) }));
  llenar(env, 'tasas_dia', 6000, (i) => ({ fecha: dia(i), tasa_usdt_hoy: 3000 + i, fuente: 'Binance P2P', usuario: 'automático' }));
  llenar(env, 'bitacora', 1, () => ({ id: 'BI-900000', fecha: '2026-11-20 10:00', usuario: 'socio@ejemplo.com', accion: 'login' }));
  const v = vigilar(env), leido = (accion, datos, hoja) => { v.limpiar(); const r = env.ok(accion, datos); return [r, v.celdas(hoja)]; };
  let [r, celdas] = leido('getNotificaciones', {}, 'notificaciones');
  assert.deepEqual([r.length, r[0].mensaje, r[299].mensaje], [300, 'AVISO 6000', 'AVISO 5103']);
  assert.ok(celdas < 13000, 'campana: ' + celdas + ' celdas');
  [r, celdas] = leido('getTasa', {}, 'tasas_dia');
  assert.deepEqual([r.historial.length, r.historial[0].valor, r.historial[47].valor], [48, 9000, 8953]);
  assert.ok(celdas < 400, 'tasa: ' + celdas + ' celdas');
  [r, celdas] = leido('getBitacora', { limite: 200 }, 'bitacora');
  assert.deepEqual([r.length, r[1].ref_id], [200, 'VE-006000']);
  assert.ok(celdas < 10000, 'bitácora: ' + celdas + ' celdas');
  assert.equal(leido('getBitacora', { desde: '2026-11-20', limite: 2000 }, 'bitacora')[0].filter((b) => b.ref_id).length, env.filas('bitacora').filter((b) => b.fecha >= '2026-11-20' && b.ref_id && /^VE/.test(b.ref_id)).length);
  // Si en el final no alcanza, sigue con lo demás
  env.hoja('bitacora').datos[20][2] = 'socio@ejemplo.com';
  assert.equal(leido('getBitacora', { usuario: 'socio@ejemplo.com' }, 'bitacora')[0].length, 2);
  env.web['https://p2p.binance.com'] = { code: 200, body: { data: [3701, 3702, 3703, 3704, 3705].map((p) => ({ adv: { price: String(p) } })) } };
  v.limpiar();
  env.ctx.actualizarTasa();
  assert.ok(v.celdas('tasas_dia') < 100, 'el activador de cada 15 minutos lee solo la última: ' + v.celdas('tasas_dia'));
});

test('la ventana de pago a proveedores lee cuatro meses de tasas por hora, no toda la historia', () => {
  const env = base(), hora = (n) => new Date(Date.UTC(2026, 11, 20, 9) - n * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  llenar(env, 'tasas_dia', 9000, (i) => ({ fecha: hora(9000 - i), tasa_usdt_hoy: 3000 + (i % 700), fuente: 'Binance P2P' }));
  const v = vigilar(env), tasas = env.ok('listarPorPagar').tasas, dias = Object.keys(tasas).sort();
  assert.deepEqual([dias.length, dias[0], dias[120]], [121, '2026-08-22', '2026-12-20']);
  assert.equal(tasas['2026-12-19'], env.filas('tasas_dia').filter((r) => String(r.fecha).startsWith('2026-12-19')).pop().tasa_usdt_hoy);
  assert.ok(v.celdas('tasas_dia') < 20000, 'celdas de tasas: ' + v.celdas('tasas_dia'));
});

test('la bitácora y la copia completa buscan cada nombre sin volver a armar la pestaña por renglón, y leen solo lo que muestran', () => {
  const env = base();
  llenar(env, 'gastos', 1500, (i) => ({ id: num('GA', i), fecha: '2026-12-01', categoria_id: 'CG-000001', descripcion: 'GASTO ' + i, valor: 1000 }));
  llenar(env, 'bitacora', 1500, (i) => ({ id: num('BI', 100 + i), fecha: '2026-12-01 10:00', usuario: 'admin@ejemplo.com', accion: 'crearGasto', tabla: 'gastos', ref_id: num('GA', i), despues_json: '{"valor":1000}' }));
  const mapa = env.ctx.mapa_, v = vigilar(env); let mapas = 0;
  env.ctx.mapa_ = function (...a) { mapas++; return mapa(...a); };
  const b = env.ok('getBitacora', { limite: 1000 });
  assert.deepEqual([b.length, b[0].sobre, b[999].sobre], [1000, 'GASTO 1500', 'GASTO 501']);
  assert.ok(mapas < 30, 'mapas armados para 1.000 renglones: ' + mapas);
  assert.equal(v.celdas('ventas') + v.celdas('prestamos'), 0, 'ningún renglón habla de facturas ni de préstamos');
  mapas = 0;
  assert.equal(env.ok('exportarTodo').hojas.length > 20, true);
  assert.ok(mapas < 60, 'mapas armados para la copia completa: ' + mapas);
});

test('los avisos sin leer de Inicio son los mismos de la campana: al marcarlos no queda ninguno pendiente', () => {
  const env = base();
  llenar(env, 'notificaciones', 420, (i) => ({ id: num('NO', i), fecha: '2026-12-19 10:00', para: 'admin@ejemplo.com', mensaje: 'AVISO ' + i, leida: false, visible: true, enviada: true }));
  const sinLeer = () => { const a = env.ok('getInicio').alertas.map((x) => x.texto || x.mensaje || JSON.stringify(x)).filter((x) => /sin leer/.test(x))[0]; return a ? Number(a.match(/\d+/)[0]) : 0; };
  assert.equal(sinLeer(), 300);
  env.ok('marcarLeidas', { ids: env.ok('getNotificaciones').map((n) => n.id) });
  assert.equal(sinLeer(), 0);
});

test('el correo de avisos solo toma el turno cuando hay algo por enviar', () => {
  const env = base(), L = env.ctx.LockService;
  let turnos = 0;
  env.ctx.LockService = { getScriptLock: () => { turnos++; return L.getScriptLock(); } };
  assert.equal(env.ctx.enviarCorreoAvisos(), 0);
  assert.equal(turnos, 0);
  llenar(env, 'notificaciones', 2, (i) => ({ id: num('NO', i), fecha: '2026-12-19 10:00', para: 'admin@ejemplo.com', mensaje: 'AVISO ' + i, leida: false, visible: true, enviada: false }));
  assert.equal(env.ctx.enviarCorreoAvisos(), 1);
  assert.equal(env.ctx.enviarCorreoAvisos(), 0);
  assert.deepEqual([turnos, env.correos.length], [1, 1]);
});

test('la lista de precios no le pregunta la hora a Google por cada equipo', () => {
  const env = base();
  llenar(env, 'productos', 200, (i) => ({ id: num('PR', i + 1), categoria: 'iPhone', modelo: 'MODELO ' + i, capacidad: '256GB', color: 'NEGRO', activo: true }));
  llenar(env, 'equipos', 400, (i) => ({ id: num('EQ', i + 3), imei: String(360000000000000 + i), producto_id: num('PR', 2 + (i % 200)), procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', fecha_ingreso: '2026-12-01', costo_usdt: 270, costo_cop: 1000000, costo_total: 1000000 }));
  const U = env.ctx.Utilities;
  let relojes = 0;
  env.ctx.Utilities = Object.assign({}, U, { formatDate: (...a) => { relojes++; return U.formatDate(...a); } });
  env.reloj('2026-12-20T10:07:00-05:00');
  assert.ok(env.ok('listaPrecios').productos.length > 100);
  assert.ok(relojes < 20, 'llamadas a formatDate: ' + relojes);
});

test('el mismo equipo leído por IMEI 1, IMEI 2 y serial se traslada una sola vez', () => {
  const env = base();
  env.ok('editarEquipo', { id: 'EQ-000001', imei2: '350000000000009', serie: 'F2LABCD123' });
  const n = env.filas('movimientos_inventario').length;
  const r = env.ok('trasladarEquipos', { imeis: ['350000000000001', '350000000000009', 'f2labcd123', '350000000000002'], bodega_destino: 'BO-000002' });
  assert.deepEqual([r.cantidad, r.equipos.map((e) => e.id).join(), env.filas('movimientos_inventario').length - n], [2, 'EQ-000001,EQ-000002', 2]);
});

// ---------- Sesión ----------

/** CacheService con vencimiento, según el reloj del servidor. */
function conVencimiento(env) {
  const real = env.ctx.CacheService.getScriptCache(), fin = {}, ahora = () => env.ctx.ahora_().getTime();
  env.ctx.CacheService = { getScriptCache: () => ({
    get: (k) => { if (fin[k] && fin[k] <= ahora()) { real.remove(k); delete fin[k]; } return real.get(k); },
    put: (k, v, s) => { assert.ok(!s || s <= 21600, 'CacheService guarda 6 horas como máximo'); real.put(k, v); fin[k] = ahora() + (s || 600) * 1000; }, remove: (k) => real.remove(k)
  }) };
}
test('la sesión no se vence mientras se usa: 6 horas quieta o 14 desde el ingreso', () => {
  const env = base();
  conVencimiento(env);
  const entrar = (h) => { env.reloj('2026-12-20T' + h + ':00-05:00'); return env.api('login', { idToken: 'tok-admin' }).data.session; }, viva = (dia, h, s) => { env.reloj('2026-12-' + dia + 'T' + h + ':00-05:00'); return env.api('ping', {}, s).code || 'ok'; };
  const s = entrar('08:00');
  assert.deepEqual(['09:00', '12:00', '15:30', '20:00', '21:59'].map((h) => viva(20, h, s)), ['ok', 'ok', 'ok', 'ok', 'ok'], 'a las 6 horas exactas del ingreso ya no saca a nadie');
  assert.equal(viva(20, '22:01', s), 'AUTH', 'cada día se entra de nuevo');
  const q = entrar('08:00');
  assert.equal(viva(20, '08:20', q), 'ok');
  assert.equal(viva(20, '14:21', q), 'AUTH', 'quieta 6 horas');
});

test('ingresos fallidos: se anotan, pero nadie desde afuera puede llenar la hoja ni ocupar el turno', () => {
  const env = base();
  conVencimiento(env);
  const fallidos = () => env.filas('bitacora').filter((b) => b.accion === 'login_fallido').length;
  for (let i = 0; i < 45; i++) assert.equal(env.api('login', { idToken: 'inventado' + i }).code, 'AUTH');
  assert.equal(fallidos(), 20);
  env.reloj('2026-12-20T16:01:00-05:00');
  env.api('login', { idToken: 'otro' });
  assert.equal(fallidos(), 21);
});

/** Un token con la forma de los de Google, pero inventado: la firma no es suya. */
const comoGoogle = (carga, firma) => [{ alg: 'RS256' }, carga].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).concat(firma === undefined ? 'firma' : firma).join('.');
/** Los servicios de Google que leen lo que dice el token: entregan bytes con signo y no aceptan el texto sin completar. */
function conLectorDeTokens(env) {
  env.ctx.Utilities = Object.assign({}, env.ctx.Utilities, {
    base64DecodeWebSafe: (t) => { if (t.length % 4 || /[^\w=-]/.test(t)) throw new Error('No se pudo decodificar la cadena.'); return Array.from(Buffer.from(t, 'base64url'), (b) => (b > 127 ? b - 256 : b)); },
    newBlob: (bytes) => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (cual, texto) => Array.from(crypto.createHash(cual).update(texto).digest(), (b) => (b > 127 ? b - 256 : b))
  });
}
/** Las claves con las que firma Google, como las publica, y tokens firmados de verdad con ellas. */
const CLAVES = 'https://www.googleapis.com/oauth2/v3/certs', llaves = {};
const llave = (kid) => llaves[kid] || (llaves[kid] = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }));
const publicar = (env, kids) => { env.web[CLAVES] = { code: 200, body: { keys: kids.map((kid) => Object.assign({ kid, use: 'sig', alg: 'RS256' }, llave(kid).publicKey.export({ format: 'jwk' }))) } }; };
function firmado(carga, kid, con) {
  const t = [{ alg: 'RS256', kid, typ: 'JWT' }, carga].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return t + '.' + crypto.sign('sha256', Buffer.from(t), llave(con || kid).privateKey).toString('base64url');
}
const pedidas = (env, url) => env.fetches.filter((u) => u.indexOf(url) === 0).length, TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo';
const NO_VALIDO = 'El ingreso con Google no es válido. Intente de nuevo.';
test('ingreso: la basura que manden de afuera no gasta las consultas a Google ni deja por fuera a los que sí pueden entrar', () => {
  const env = base();
  conVencimiento(env);
  conLectorDeTokens(env);
  env.cache.delete('ingresos_dudosos');
  const consultas = () => pedidas(env, TOKENINFO), van = consultas(); // aquí las claves de Google no llegan
  const entra = (carga, dueno) => { const t = comoGoogle(carga); if (dueno) env.token(t, dueno); return env.api('login', { idToken: t }); };
  assert.match(entra({ email: 'otro@ejemplo.com' }, 'otro@ejemplo.com').error, /El correo otro@ejemplo\.com no está autorizado/, 'a quien se equivoca de cuenta se le dice cuál usó');
  for (let i = 0; i < 300; i++) {
    const r = env.api('login', { idToken: ['basura' + i, 'a.b.c' + i, '..', comoGoogle({ email: 'extrano' + i + '@ejemplo.com' }), comoGoogle({ sub: i })][i % 5] });
    assert.deepEqual([r.code, r.error], ['AUTH', NO_VALIDO], 'siempre contesta lo mismo: no se sabe si se consultó');
  }
  assert.equal(consultas() - van, 60);
  // Con el cupo lleno, los autorizados entran igual; de cualquier largo (el texto del token se completa de tres maneras) y con tildes en el nombre
  ['José Ñáñez', 'José Ñáñez P', 'José Ñáñez Pé', '\u{1F600}'].forEach((name) => ['admin@ejemplo.com', 'Asistente@Ejemplo.com'].forEach((email) => assert.equal(entra({ email, name }, email.toLowerCase()).ok, true, name + ' ' + email)));
  assert.equal(consultas() - van, 68);
  assert.equal(entra({ email: 'admin@ejemplo.com', name: 'falso' }).code, 'AUTH', 'decir que es el administrador no basta: lo confirma Google');
  assert.equal(entra({ email: 'admin@ejemplo.com' }, 'otro@ejemplo.com').code, 'AUTH', 'vale el correo que responde Google, no el que trae escrito');
  // El que desactivaron ya no pasa derecho
  env.hoja('usuarios').datos.find((f) => f[0] === 'asistente@ejemplo.com')[3] = false;
  const antes = consultas();
  assert.equal(entra({ email: 'asistente@ejemplo.com' }, 'asistente@ejemplo.com').code, 'AUTH');
  assert.equal(consultas(), antes);
  env.reloj('2026-12-20T16:01:00-05:00'); // a las 6 horas hay cupo otra vez
  assert.match(entra({ email: 'otro@ejemplo.com' }, 'otro@ejemplo.com').error, /no está autorizado/);
});

test('ingreso: si Google no deja leer el token, se entra como antes', () => {
  const env = base();
  env.ctx.Utilities = Object.assign({}, env.ctx.Utilities, { base64DecodeWebSafe: () => { throw new Error('No tienes permiso para llamar a Utilities.base64DecodeWebSafe'); } });
  const t = comoGoogle({ email: 'admin@ejemplo.com' });
  env.token(t, 'admin@ejemplo.com');
  assert.equal(env.api('login', { idToken: t }).ok, true);
});

test('ingreso: un token inventado con el correo de un autorizado tampoco gasta las consultas, y el que firmó Google entra siempre', () => {
  const env = base();
  conVencimiento(env);
  conLectorDeTokens(env);
  env.cache.delete('ingresos_dudosos');
  publicar(env, ['k1', 'k2']);
  const van = pedidas(env, TOKENINFO), entra = (email, name, kid) => { const t = firmado({ email, name }, kid); env.token(t, email); return env.api('login', { idToken: t }).ok; };
  assert.equal(entra('admin@ejemplo.com', 'Dueño', 'k1'), true);
  assert.equal(env.cache.get('ingresos_dudosos'), undefined, 'el ingreso bueno no ocupa del cupo de los dudosos');
  const bueno = firmado({ email: 'admin@ejemplo.com', name: 'de ayer' }, 'k1').split('.'), falso = (i) => { const c = { email: 'admin@ejemplo.com', i };
    return [comoGoogle(c), firmado(c, 'k1', 'otra'), firmado(c, 'k9', 'otra'), comoGoogle(c, bueno[2]), comoGoogle(c, ''), [bueno[0], comoGoogle(c).split('.')[1], bueno[2]].join('.'), firmado(c, 'k1').slice(0, -4) + 'AAAA'][i % 7]; };
  for (let i = 0; i < 280; i++) { const r = env.api('login', { idToken: falso(i) }); assert.deepEqual([r.code, r.error], ['AUTH', NO_VALIDO]); }
  assert.equal(pedidas(env, TOKENINFO) - van, 61, 'los inventados gastan 60 y no más, aunque traigan el correo del administrador');
  for (let i = 0; i < 24; i++) assert.equal(entra(i % 2 ? 'admin@ejemplo.com' : 'asistente@ejemplo.com', 'José Ñáñez ' + 'z'.repeat(i), i % 3 ? 'k1' : 'k2'), true, 'con el cupo lleno, los autorizados entran');
  assert.equal(pedidas(env, CLAVES), 1, 'las claves se piden una sola vez');
  publicar(env, ['k2', 'k3']); // Google estrenó una clave: a la hora ya se conoce
  env.reloj('2026-12-20T11:01:00-05:00');
  assert.equal(entra('admin@ejemplo.com', 'Dueño', 'k3'), true);
  assert.equal(pedidas(env, CLAVES), 2);
});

test('ingreso: si aquí no se puede comprobar la firma, se entra como antes', () => {
  const casos = {
    'no llegaron las claves': (e) => { e.web[CLAVES] = () => { throw new Error('Address unavailable: ' + CLAVES); }; },
    'las claves llegaron de otra forma': (e) => { e.web[CLAVES] = { code: 200, body: '<html>' }; },
    'sin números grandes': (e) => { e.ctx.BigInt = undefined; },
    'Google acaba de estrenar una clave': (e) => { publicar(e, ['k2']); },
    'el resumen sale distinto': (e) => { e.ctx.Utilities.computeDigest = () => [1, 2, 3]; },
    'los bytes no llegan como lista': (e) => { const leer = e.ctx.Utilities.base64DecodeWebSafe; e.ctx.Utilities.base64DecodeWebSafe = (t) => { const b = leer(t); return Object.assign({ length: b.length }, b); }; }
  };
  Object.keys(casos).forEach((caso) => {
    const env = base();
    conVencimiento(env);
    conLectorDeTokens(env);
    publicar(env, ['k1']);
    casos[caso](env);
    const estreno = /estrenar/.test(caso), llegan = /llegaron/.test(caso); // con la clave recién estrenada se entra por el cupo de los dudosos, y a la hora ya se conoce
    env.cache.delete('ingresos_dudosos');
    if (!estreno) env.cache.set('ingresos_dudosos', '60'); // alguien de afuera ya lo llenó
    for (let i = 0; i < 12; i++) { const t = firmado({ email: 'asistente@ejemplo.com', i }, 'k1'); env.token(t, 'asistente@ejemplo.com'); assert.equal(env.api('login', { idToken: t }).ok, true, caso); }
    assert.equal(pedidas(env, CLAVES), estreno || llegan ? 1 : 0, caso + ': no se insiste en cada ingreso');
    env.reloj('2026-12-20T10:11:00-05:00');
    env.api('login', { idToken: comoGoogle({ email: 'admin@ejemplo.com' }) });
    assert.equal(pedidas(env, CLAVES), llegan ? 2 : estreno ? 1 : 0, caso + ': si no llegaron, se piden otra vez a los 10 minutos');
  });
});

test('ingreso: lo que contesta no deja saber cuáles correos están autorizados', () => {
  [true, false].forEach((conClaves) => {
    const env = base();
    conLectorDeTokens(env);
    if (conClaves) publicar(env, ['k1']);
    // En Google una dirección de más de 2 KB no se consulta: falla con este error
    const fetch = env.ctx.UrlFetchApp.fetch;
    env.ctx.UrlFetchApp = { fetch: (url, o) => { if (String(url).length > 2048) throw new Error('Limit Exceeded: URLFetch URL Length.'); return fetch(url, o); } };
    const dice = (email, cola) => { const r = env.api('login', { idToken: comoGoogle({ email }, cola) }); return [r.code, r.error]; };
    for (let i = 0; i < 60; i++) env.api('login', { idToken: 'basura' + i });
    ['firma', '', '\ud800', 'ñ', ' ', '\n', '\u0000', '%', '.', '..', '=', '+/', '<b>', '\u{1F600}'].forEach((p) => [1, 2, 700, 1500, 3000].forEach((n) => ['admin@ejemplo.com', 'asistente@ejemplo.com', 'nadie@ejemplo.com'].forEach((email) =>
      assert.deepEqual(dice(email, p.repeat(n)), ['AUTH', NO_VALIDO], JSON.stringify([conClaves, email, p, n])))));
  });
  // El más largo que puede mandar Google cabe: un nombre de 100 letras con tildes
  const env = base(), t = firmado({ iss: 'https://accounts.google.com', azp: 'a'.repeat(72), aud: 'a'.repeat(72), sub: '1'.repeat(21), email: 'admin@ejemplo.com', email_verified: true, nbf: 1766000000, name: 'Ñ'.repeat(100),
    picture: 'https://lh3.googleusercontent.com/a/' + 'x'.repeat(60), given_name: 'Ñ'.repeat(50), family_name: 'Ñ'.repeat(50), iat: 1766000000, exp: 1766003600, jti: 'a'.repeat(40) }, 'k1');
  env.token(t, 'admin@ejemplo.com');
  assert.equal(env.api('login', { idToken: t }).ok, true, 'largo: ' + t.length);
});

test('ingreso: un extraño no escoge lo que queda escrito en la bitácora ni lee lo que hay en la hoja', () => {
  const env = base(), motivo = () => env.filas('bitacora').filter((b) => b.accion === 'login_fallido').pop().despues_json;
  env.token('t1', 'extrano@ejemplo.com', { aud: 'SU CUENTA FUE BLOQUEADA. LLAME YA '.repeat(20) });
  assert.equal(env.api('login', { idToken: 't1' }).code, 'AUTH');
  assert.equal(motivo(), '{"motivo":"aud no coincide: token=otro hoja=123-clientetest.apps.googleusercontent.com"}');
  env.token('t2', 'extrano@ejemplo.com', { aud: '555-otra.apps.googleusercontent.com' });
  assert.equal(env.api('login', { idToken: 't2' }).code, 'AUTH');
  assert.match(motivo(), /token=555-otra\.apps\.googleusercontent\.com hoja=/, 'si es el ID de otra aplicación, sí se anota cuál');
  env.fijarParametro('oauth_client_id', 'GOCSPX-secreto-pegado-por-error');
  const r = env.api('login', { idToken: 't1' });
  assert.match(r.error, /no parece un ID de cliente de Google/);
  assert.doesNotMatch(r.error, /GOCSPX|secreto/);
});

test('una falla de Google antes de entrar se explica sin el ID de la hoja, correos ni números largos', () => {
  const env = base(), leer = env.ctx.parametros_, id = '1AbCdEfGhIjKlMnOpQrStUvWxYz-0123456789_ABCDEFG';
  const dice = (m, s) => { env.ctx.parametros_ = () => { throw new Error(m); }; try { return env.api(s ? 'getInicio' : 'login', { idToken: 'x' }, s); } finally { env.ctx.parametros_ = leer; } };
  const permiso = 'You do not have permission to call UrlFetchApp.fetch. Required permissions: https://www.googleapis.com/auth/script.external_request';
  assert.deepEqual([
    'Service Spreadsheets timed out while accessing document with id ' + id + '.', permiso, 'No se puede abrir la hoja de dueno@ejemplo.com (350000000000001)', 'x'.repeat(9) + ' ' + 'y z '.repeat(200)
  ].map((m) => dice(m)).map((r) => [r.code, r.error.replace('Error interno del servidor: ', '').slice(0, 130), r.error.length < 200]), [
    ['INTERNAL', 'Service Spreadsheets timed out while accessing document with id ….', true], ['INTERNAL', permiso.slice(0, 130), true],
    ['INTERNAL', 'No se puede abrir la hoja de … (…)', true], ['INTERNAL', ('x'.repeat(9) + ' ' + 'y z '.repeat(200)).slice(0, 130), true]]);
  assert.equal(dice('Service Spreadsheets timed out: ' + id, env.admin).error, 'Error interno del servidor: Service Spreadsheets timed out: ' + id, 'el administrador, ya adentro, sí ve el detalle completo');
});

// ---------- Dos personas a la vez ----------

const efectivo = (e) => e.cuenta('Efectivo');
const facturada = (e) => e.ok('crearVenta', venta('EQ-000001', 1500000));
const entregados = (e) => e.ok('entregarConsignacion', { cliente_id: 'TE-000001', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1500000 }, { equipo_id: 'EQ-000002', precio_pactado: 2500000 }] }).consignaciones.map((c) => c.id);
const pedido = (e) => e.ok('guardarPedido', { proveedor_id: 'TE-000002', moneda: 'USDT', lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 500 }] });
/** [qué pasa, preparación, lo que alcanza a hacer uno, lo que el otro estaba guardando, ¿el segundo queda?] */
const CARRERAS = [
  ['los dos venden el mismo equipo', null, (e) => ['crearVenta', venta('EQ-000001', 1600000, { cliente_id: 'TE-000004' }), e.asis], (e) => ['crearVenta', venta('EQ-000001', 1500000), e.admin], false],
  ['venden y entregan en consignación el mismo equipo', null, (e) => ['entregarConsignacion', { cliente_id: 'TE-000004', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1600000 }] }, e.asis], (e) => ['crearVenta', venta('EQ-000001', 1500000), e.admin], false],
  ['trasladan lo que se acaba de vender', null, (e) => ['crearVenta', venta('EQ-000001', 1500000), e.admin], (e) => ['trasladarEquipos', { imeis: ['350000000000001', '350000000000002'], bodega_destino: 'BO-000002' }, e.asis], false],
  ['dan de baja lo que se acaba de vender', null, (e) => ['crearVenta', venta('EQ-000001', 1500000), e.asis], (e) => ['cambiarEstadoEquipos', { ids: ['EQ-000001'], estado: 'baja', motivo: 'se perdió' }, e.admin], false],
  ['abonan a una factura que se anula', facturada, (e, v) => ['anularVenta', { id: v.id, motivo: 'error' }, e.admin], (e, v) => ['registrarAbono', { cliente_id: 'TE-000001', monto: 500000, medio_id: efectivo(e), venta_id: v.id }, e.asis], false],
  ['dos abonos distintos al mismo cliente', facturada, (e) => ['registrarAbono', { cliente_id: 'TE-000001', monto: 900000, medio_id: e.cuenta('Bancolombia') }, e.asis], (e) => ['registrarAbono', { cliente_id: 'TE-000001', monto: 1000000, medio_id: efectivo(e) }, e.admin], true],
  ['anulan la misma factura dos veces', facturada, (e, v) => ['anularVenta', { id: v.id, motivo: 'error' }, e.admin], (e, v) => ['anularVenta', { id: v.id, motivo: 'error' }, e.admin], false],
  ['venden una consignación que se devuelve', entregados, (e, ids) => ['devolverConsignacion', { ids: [ids[0]] }, e.asis], (e, ids) => ['venderConsignacion', { ids, tipo: 'credito', pagos: [] }, e.admin], false],
  ['reciben el mismo cupo de un pedido', pedido, (e, p) => ['recibirLote', { pedido_linea_id: p.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '356938035643803' }] }, e.asis], (e, p) => ['recibirLote', { pedido_linea_id: p.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '356938035643801' }, { imei: '356938035643802' }] }, e.admin], false],
  ['pagan completa la misma deuda', pedido, (e, p) => ['pagarProveedor', { cxp_id: p.cuentas[0].id, cuenta_id: e.cuenta('Wallet USDT'), monto: 600, tasa: 3500 }, e.admin], (e, p) => ['pagarProveedor', { cxp_id: p.cuentas[0].id, cuenta_id: e.cuenta('Wallet USDT'), monto: 1000, tasa: 3600 }, e.admin], false],
  ['venden al cliente que desactivan', null, (e) => ['cambiarEstadoTercero', { id: 'TE-000001', activo: false }, e.admin], (e) => ['crearVenta', venta('EQ-000001', 1500000), e.asis], false],
  ['trasladan a la bodega que eliminan', null, (e) => ['eliminarBodega', { id: 'BO-000002' }, e.admin], (e) => ['trasladarEquipo', { imei: '350000000000001', bodega_destino: 'BO-000002' }, e.asis], false]
];
CARRERAS.forEach(([que, preparar, primero, despues, queda]) => {
  test('dos personas a la vez: ' + que, () => {
    const env = base(), x = preparar ? preparar(env) : null, d = despues(env, x).concat('clave-del-segundo');
    const r = carrera(env, primero(env, x), d);
    assert.equal(r.primero.ok, true, r.primero.error);
    assert.equal(r.despues.ok, queda, r.despues.error);
    if (!queda) { assert.notEqual(r.despues.code, 'INTERNAL'); assert.ok(r.despues.error.length > 20, 'el mensaje explica qué pasó'); }
    assert.deepEqual(coherencia(env), []);
    // el mismo guardado otra vez (doble toque) no cambia nada
    const antes = JSON.stringify(foto(env)), otraVez = env.api(...d);
    assert.equal(otraVez.ok, queda);
    if (queda) assert.equal(otraVez.repetida, true);
    assert.equal(JSON.stringify(foto(env)), antes);
  });
});

const prestamos = typeof base().ctx.accionesPrestamos_ === 'function';
test('dos personas a la vez: el mismo pago de un préstamo, y repetido con la misma clave', { skip: !prestamos && 'el módulo de préstamos todavía no está' }, () => {
  const env = base();
  const p = env.ok('guardarPrestamo', { nombre: 'PRÉSTAMO UNO', capital: 10000000, tasa_mensual: 0.04, fecha_inicio: '2026-11-20' });
  const pago = { prestamo_id: p.id, cuenta_id: efectivo(env), interes: 400000, capital: 6000000 };
  const r = carrera(env, ['registrarPagoPrestamo', pago, env.admin, 'a'], ['registrarPagoPrestamo', pago, env.admin, 'b']);
  assert.equal(r.primero.ok, true, r.primero.error);
  const saldo = () => env.ok('getPrestamos').prestamos.find((x) => x.id === p.id).saldo_capital;
  assert.equal(saldo(), r.despues.ok ? 0 : 4000000, 'nunca se paga más capital del que se debe');
  const s = saldo(), caja = env.filas('movimientos_caja').length;
  assert.equal(env.api('registrarPagoPrestamo', pago, env.admin, 'a').repetida, true);
  assert.deepEqual([saldo(), env.filas('movimientos_caja').length], [s, caja]);
});

test('correo de avisos: si a uno no se le puede enviar, a los demás no les llega repetido; y uno muy largo se resume', () => {
  const env = base(), correo = env.ctx.MailApp, real = correo.sendEmail, van = [];
  let falla = true;
  env.sembrar('usuarios', [{ email: 'socio@ejemplo.com', nombre: 'SOCIO', rol: 'admin', activo: true }]);
  env.ok('recibirEquipo', { imei: '356938035643801', producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000001' }, env.asis);
  correo.sendEmail = (o) => { if (falla && o.to === 'socio@ejemplo.com') throw new Error('Invalid email'); van.push(o); return real.call(correo, o); };
  for (let i = 0; i < 3; i++) env.ctx.enviarCorreoAvisos();
  assert.deepEqual(van.map((o) => o.to), ['admin@ejemplo.com']);
  falla = false;
  env.ctx.enviarCorreoAvisos();
  env.ctx.enviarCorreoAvisos();
  assert.deepEqual(van.map((o) => o.to), ['admin@ejemplo.com', 'socio@ejemplo.com']);
  // Meses sin el activador: Gmail admite 200 KB por correo
  env.sembrar('notificaciones', Array.from({ length: 3000 }, (_, i) => ({ id: 'NO-' + (500000 + i), fecha: '2026-11-01 10:00', para: 'admin@ejemplo.com', tipo: 'recepcion', mensaje: 'AVISO ' + (i + 1) + ' ' + 'x'.repeat(120), visible: true, leida: false, enviada: false })));
  env.ctx.enviarCorreoAvisos();
  const o = van.pop();
  assert.ok(o.body.length < 30000);
  assert.match(o.subject, /3000 avisos nuevos/);
  assert.match(o.body, /AVISO 3000 [^]*Y 2900 avisos anteriores/);
  assert.equal(env.filas('notificaciones').some((n) => n.enviada === false), false);
});

// ---------- La app con la red fallando ----------

const corte = () => { throw new Error('sin red'); };
const pago = (env) => ({ cliente_id: 'TE-000001', monto: 500000, medio_id: efectivo(env) });

test('red cortada: antes de llegar, después de guardar, y dos veces seguidas; nunca se guarda dos veces ni se pierde', async () => {
  const env = base(), c = celular(env);
  facturada(env);
  await c.API.llamar('ping');
  const abonos = () => env.filas('abonos').length;
  let n = 0;
  c.red = (q, entregar) => (++n === 1 ? corte() : entregar()); // no alcanzó a llegar
  let r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.repetida, abonos()], [true, false, 1]);
  n = 0;
  c.red = (q, entregar) => { const x = entregar(); return ++n === 1 ? corte() : x; }; // guardó, pero la respuesta se perdió
  r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.repetida, r.data.monto_cop, abonos()], [true, true, 500000, 2]);
  n = 0;
  c.red = (q, entregar) => { const x = entregar(); return ++n <= 2 ? '<html>Error de Google</html>' : x; }; // dos veces seguidas: la persona toca otra vez
  r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.code, abonos()], [false, 'RED', 3]);
  r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.repetida, abonos()], [true, true, 3]);
  r = await c.guardar('registrarAbono', pago(env)); // y otro abono igual, a propósito, sí se guarda
  assert.deepEqual([r.ok, r.repetida, abonos()], [true, false, 4]);
});

test('servidor ocupado con otro guardado: la app insiste sola y, si no se puede, conserva la clave', async () => {
  const env = base(), c = celular(env), lock = env.ctx.LockService.getScriptLock();
  facturada(env);
  await c.API.llamar('ping');
  let n = 0;
  c.red = (q, entregar) => { if (++n === 1) lock.tryLock(1); else lock.releaseLock(); return entregar(); };
  let r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, n, env.filas('abonos').length], [true, 2, 1]);
  // El primer envío quedó guardado sin respuesta y el servidor sigue ocupado: antes esto cambiaba la clave y el siguiente toque duplicaba el abono
  n = 0;
  c.red = (q, entregar) => { n++; if (n === 1) { entregar(); lock.tryLock(1); return corte(); } return { ok: false, code: 'CONFLICT', ocupado: true, error: 'El sistema está ocupado con otro cambio. Intente de nuevo en unos segundos.' }; };
  r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.code, n], [false, 'RED', 4]);
  assert.match(r.error, /ocupado/);
  lock.releaseLock();
  c.red = (q, entregar) => entregar();
  r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.repetida, env.filas('abonos').length], [true, true, 2]);
});

test('pantallas que guardan sin clave: la app les pone una; repetir enseguida lo mismo no lo hace dos veces, y más tarde sí', async () => {
  const env = base(), c = celular(env), caja = { imei: '356938035643801', producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000001' };
  await c.API.llamar('ping');
  let n = 0;
  c.red = (q, entregar) => { const x = entregar(); return ++n <= 2 ? corte() : x; };
  await assert.rejects(c.API.llamar('recibirEquipo', caja), (e) => e.code === 'RED');
  assert.equal((await c.API.llamar('recibirEquipo', caja)).imei, caja.imei, 'dice que quedó registrado, no que el IMEI ya existe');
  assert.equal(new Set(c.enviadas.filter((q) => q.action === 'recibirEquipo').map((q) => q.op)).size, 1);
  // Va, vuelve y va otra vez: el tercer traslado es de verdad, aunque el primero haya quedado sin respuesta
  const mover = (b) => c.API.llamar('trasladarEquipo', { imei: caja.imei, bodega_destino: b }), donde = () => env.filas('equipos').find((e) => e.imei === caja.imei).bodega_id;
  n = 0;
  await assert.rejects(mover('BO-000002'));
  await mover('BO-000001'); await mover('BO-000002');
  assert.equal(donde(), 'BO-000002');
  // Si entra otra persona en la misma pestaña, no hereda la clave ni los datos del que se fue
  c.API.guardarSesion({ session: env.admin, email: 'admin@ejemplo.com', rol: 'admin' });
  n = 0;
  await assert.rejects(mover('BO-000001'));
  c.API.guardarSesion({ session: env.asis, email: 'asistente@ejemplo.com', rol: 'asistente' });
  await mover('BO-000001').catch(() => {});
  const [suya, delOtro] = c.enviadas.filter((q) => q.action === 'trasladarEquipo').slice(-2);
  assert.notEqual(suya.op, delOtro.op);
});

test('se perdió la respuesta y la persona cerró la ventana, recargó la página o volvió a entrar: repetir lo mismo no lo guarda dos veces', async () => {
  const env = base(), sale = { cuenta_id: efectivo(env), tipo: 'retiro', monto: 80000, nota: 'Domicilios' }, van = () => env.filas('movimientos_caja').filter((m) => m.nota === 'Domicilios').length;
  let c = celular(env), deAntes = null;
  const entrar = () => c.API.guardarSesion({ session: env.admin, email: 'admin@ejemplo.com', rol: 'admin' });
  entrar(); await c.API.llamar('ping');
  // cada ventana nueva trae su propia clave: la app reconoce que es el mismo guardado
  const guardar = (d) => c.API.llamar('registrarMovimiento', Object.assign({}, sale, d), { op: c.API.nuevaOp(), alRepetir: (x) => { deAntes = x; } });
  const perdida = async (d) => { c.red = (q, entregar) => { entregar(); return corte(); }; await assert.rejects(guardar(d), (e) => e.code === 'RED'); c.red = (q, entregar) => entregar(); };
  await perdida(); await guardar();
  assert.deepEqual([van(), deAntes], [1, true], 'cerró la ventana y lo volvió a llenar');
  await guardar(); assert.equal(van(), 2, 'otro igual, a propósito, sí se guarda');
  await perdida();
  assert.doesNotMatch(JSON.stringify(c.guardado.en_duda), /80000|Domicilios|efectivo/i, 'en el celular no quedan los datos');
  c = celular(env, null, c); await guardar(); assert.equal(van(), 3, 'recargó la página');
  await perdida(); env.cache.delete('ses_' + env.admin);
  await assert.rejects(guardar(), (e) => e.code === 'AUTH');
  env.admin = env.api('login', { idToken: 'tok-admin' }).data.session; entrar();
  await guardar(); assert.equal(van(), 4, 'se le venció la sesión y volvió a entrar');
  await perdida(); await guardar({ monto: 90000 }); assert.equal(van(), 6, 'con otro valor es otro movimiento');
  await guardar(); assert.equal(van(), 6, 'y del primero se sigue sabiendo que ya se mandó');
  await perdida(); c.pasa(660000); await guardar(); assert.equal(van(), 8, 'diez minutos después ya no es el mismo');
});

test('se perdió la respuesta, se guardó otra cosa y después se repite lo mismo: la plata no se mueve dos veces', async () => {
  const env = base(), c = celular(env), caja = env.cuenta('Efectivo'), banco = env.cuenta('Bancolombia'), wallet = env.cuenta('Wallet USDT');
  c.API.guardarSesion({ session: env.admin, email: 'admin@ejemplo.com', rol: 'admin' });
  await c.API.llamar('ping');
  const deuda = env.ok('guardarPedido', { proveedor_id: 'TE-000002', moneda: 'USDT', fecha: '2026-12-01', tasa: 3500, lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 500 }] }).cuentas[0].id;
  const demas = env.ok('guardarPorPagar', { concepto: 'Cajas', moneda: 'COP', valor: 500000, proveedor_id: 'TE-000002' }).id;
  env.ok('pagarProveedor', { cxp_id: demas, monto: 500000, cuenta_id: banco });
  env.lock((x) => x.actualizar_('cuentas_por_pagar', x.buscar_('cuentas_por_pagar', 'id', demas), { valor: 200000 })); // valía menos: se le pagó de más
  const van = (h) => env.filas(h).length, perdida = async (a, d) => { c.red = (q, entregar) => { entregar(); return corte(); }; await assert.rejects(c.API.llamar(a, d), (e) => /no se repite/.test(e.message)); c.red = (q, entregar) => entregar(); };
  for (const [accion, d, hoja] of [
    ['registrarMovimiento', { cuenta_id: caja, tipo: 'retiro', monto: 80000, nota: 'Domicilios' }, 'movimientos_caja'],
    ['trasladarDinero', { origen_id: banco, destino_id: caja, monto: 2000000 }, 'movimientos_caja'],
    ['registrarCompraUsdt', { tipo: 'compra', fecha: '2026-12-20', cuenta_id: banco, wallet_id: wallet, usdt: 100, tasa: 3700 }, 'compras_usdt'],
    ['pagarProveedor', { cxp_id: deuda, monto: 100, tasa: 3700, cuenta_id: wallet }, 'pagos_proveedor'],
    ['usarSobrante', { cxp_id: demas, cuenta_id: banco, monto: 100000 }, 'movimientos_caja'],
    ['guardarPorPagar', { concepto: 'Accesorios', moneda: 'COP', valor: 800000, proveedor_id: 'TE-000002' }, 'cuentas_por_pagar'],
    ['anotarCobro', { cliente_id: 'TE-000001', como: 'llamada', nota: 'paga el lunes' }, 'cobros'],
    ['conciliar', { cuenta_id: caja, fecha: '2026-12-20', saldo_banco: 1500000, movimientos: [], ajustar: true, nota: 'arqueo', confirmar_diferencia: true }, 'conciliaciones']
  ]) {
    await perdida(accion, d);
    const quedo = van(hoja);
    await c.API.llamar('fijarTasaManual', { valor: 3700 + quedo }); // otra cosa, que sí se supo que quedó
    await c.API.llamar(accion, d);
    assert.equal(van(hoja), quedo, accion);
    await c.API.llamar(accion, d);
    assert.ok(van(hoja) > quedo, accion + ': y otro igual, a propósito, sí se guarda');
  }
  // Si lo que se guardó en medio fue anularlo, volver a hacerlo es a propósito
  const sale = { cuenta_id: caja, tipo: 'retiro', monto: 90000, nota: 'Peajes' }, peajes = () => env.filas('movimientos_caja').filter((m) => m.nota === 'Peajes');
  await perdida('registrarMovimiento', sale);
  await c.API.llamar('anularMovimiento', { id: peajes()[0].id, motivo: 'no era' });
  await c.API.llamar('registrarMovimiento', sale);
  assert.equal(peajes().filter((m) => m.anulado !== true).length, 1);
});

test('un abono quedó sin que se supiera y, al corregirlo en la misma ventana, se venció la sesión: del primero se sigue sin saber', async () => {
  const env = base(), c = celular(env), entrar = () => c.API.guardarSesion({ session: env.admin, email: 'admin@ejemplo.com', rol: 'admin' });
  entrar(); await c.API.llamar('ping'); env.ok('crearVenta', venta('EQ-000001', 2500000));
  const ventana = () => { const o = { op: c.API.nuevaOp() }; return (monto) => c.API.llamar('registrarAbono', { cliente_id: 'TE-000001', monto, medio_id: env.cuenta('Bancolombia') }, o); }; // cada ventana conserva su clave
  const una = ventana(), van = () => env.filas('abonos').map((x) => x.monto_cop);
  c.red = (q, entregar) => { entregar(); return corte(); };
  await assert.rejects(una(125000), (e) => e.code === 'RED');
  c.red = (q, entregar) => entregar(); env.cache.delete('ses_' + env.admin);
  await assert.rejects(una(126000), (e) => e.code === 'AUTH');
  env.admin = env.api('login', { idToken: 'tok-admin' }).data.session; entrar();
  await assert.rejects(ventana()(127000), (e) => e.code === 'CONFIRMAR' && /no se supo si quedó/.test(e.message));
  await ventana()(125000); // el mismo: el servidor lo reconoce
  assert.deepEqual(van(), [125000]);
  await ventana()(127000); // ya se supo que quedó: no se le pregunta más
  assert.deepEqual(van(), [125000, 127000]);
});

test('con el servidor de la versión anterior un guardado no se repite solo, y lo que falta se explica', async () => {
  const env = base(), c = celular(env);
  c.red = () => ({ ok: true, data: { email: 'admin@ejemplo.com', rol: 'admin', version: '1.4.0' } });
  await c.API.llamar('ping');
  assert.equal(c.API.servidorViejo(), true);
  c.enviadas.length = 0;
  c.red = corte;
  await assert.rejects(c.API.llamar('trasladarEquipo', { imei: '1', bodega_destino: 'BO-000002' }), (e) => e.code === 'RED');
  assert.equal(c.enviadas.length, 1);
  await assert.rejects(c.API.llamar('listarEquipos'), (e) => e.code === 'RED');
  assert.equal(c.enviadas.length, 3, 'una lectura sí se reintenta');
  c.red = () => ({ ok: false, code: 'VALIDATION', error: 'Acción desconocida: crearVenta.' });
  await assert.rejects(c.API.llamar('crearVenta', {}), (e) => /versión nueva del servidor/.test(e.message));
});

test('con el servidor anterior el costo en USDT de una recepción no se pierde en silencio', async () => {
  const env = base(), c = celular(env), caja = { imei: '860000000000019', producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: env.filas('bodegas')[0].id };
  let nuevo = false;
  c.red = (q, entregar) => { const r = entregar(); if (!nuevo) { delete r.version; if (r.data) delete r.data.version; } return r; }; // el servidor anterior no dice su versión
  await c.API.llamar('ping');
  const enviados = () => c.enviadas.filter((q) => q.action !== 'ping').length;
  for (const accion of ['recibirEquipo', 'recibirLote']) {
    await assert.rejects(c.API.llamar(accion, Object.assign({ costo_usdt: 620, tasa: 3500 }, caja)), (e) => e.code === 'VALIDATION' && /en pesos \(\$2\.170\.000\)/.test(e.message));
  }
  assert.equal(enviados(), 0);
  await c.API.llamar('recibirEquipo', Object.assign({ costo_cop: 2170000 }, caja)); // en pesos sí lo guarda
  assert.equal(enviados(), 1);
  nuevo = true; // publicaron la versión nueva con la app abierta: sigue sin tener que volver a entrar
  await c.API.llamar('recibirEquipo', Object.assign({}, caja, { imei: '860000000000027', costo_usdt: 620, tasa: 3500 }));
  assert.equal(env.filas('equipos').find((e) => e.imei === '860000000000027').costo_usdt, 620);
});

test('con el servidor anterior, un dato que todavía no conoce no se pierde en silencio', async () => {
  const env = base(), c = celular(env), version = { ok: '2.1.0' };
  c.red = (q, entregar) => { const r = entregar(); r.version = version.ok; if (r.data && r.data.version) r.data.version = version.ok; return r; };
  await c.API.llamar('ping');
  const gasto = { descripcion: 'Arriendo', monto: 500000, categoria_id: env.filas('categorias_gasto').find((x) => x.nombre && !x.sistema).id }, gastos = () => env.filas('gastos').length, antes = gastos();
  await assert.rejects(c.API.llamar('guardarGasto', Object.assign({ por_pagar: true }, gasto)), (e) => e.code === 'VALIDATION' && /no guarda los gastos sin pagar/.test(e.message));
  await assert.rejects(c.API.llamar('guardarPorPagar', { concepto: 'Arriendo', moneda: 'COP', valor: 500000, es_gasto: true }), (e) => /no guarda que una deuda es un gasto/.test(e.message));
  assert.equal(gastos(), antes);
  const excel = { hojas: { gastos_nuevos: [{ fila: 5, fecha: '2026-12-10', que: 'Bolsas y cinta', valor: 82000, categoria: env.filas('categorias_gasto').find((x) => x.nombre && !x.sistema).nombre }] }, aplicar: true };
  version.ok = '2.2.1'; // conoce el Excel, pero no esa hoja: la dejaría por fuera sin decirlo
  await assert.rejects(c.API.llamar('cargarDatos', excel), (e) => e.code === 'VALIDATION' && /todavía no guarda todo lo que puede traer este Excel\. No lo suba mientras se publica la versión nueva/.test(e.message));
  assert.equal(gastos(), antes);
  version.ok = '9.9.9'; // publicaron la nueva con la app abierta
  await c.API.llamar('guardarGasto', Object.assign({ por_pagar: true }, gasto));
  assert.equal(gastos(), antes + 1);
  await c.API.llamar('cargarDatos', excel);
  assert.equal(gastos(), antes + 2);
});

test('al publicar la versión nueva con la app abierta, el aviso de que falta publicarla se quita solo', async () => {
  const env = base(), c = celular(env);
  c.red = (q, entregar) => { const r = entregar(); delete r.version; delete r.data.version; return r; };
  await c.API.llamar('ping');
  await c.API.llamar('getNotificaciones');
  assert.equal(c.API.servidorViejo(), true);
  c.red = (q, entregar) => entregar(); // ya se publicó: la campana pregunta sola cada minuto
  await c.API.llamar('getNotificaciones');
  assert.equal(c.API.servidorViejo(), false);
});

test('un Excel que no alcanza en los 6 minutos de Google se rechaza a tiempo, con la explicación y sin dejar nada a medias', () => {
  const env = base(), reloj = vm.runInContext('Date', env.ctx), real = reloj.now;
  const hojas = { nuevos: Array.from({ length: 12 }, (_, i) => ({ fila: i + 6, que: 'IPHONE 17', imei: String(860000000000001 + i), bodega: env.filas('bodegas')[0].nombre })) };
  let t = 0;
  reloj.now = () => (t += 40000); // cada fila "tarda" 40 segundos
  [{ hojas }, { hojas, aplicar: true }].forEach((d) => {
    const antes = foto(env), r = env.api('cargarDatos', d, env.admin);
    assert.equal(r.code, 'VALIDATION');
    assert.match(r.error, /por partes/);
    assert.deepEqual(foto(env), antes);
  });
  reloj.now = real;
  assert.equal(env.ok('cargarDatos', { hojas, aplicar: true }).hojas[0].cambios.length, 12);
});

/** Google borró lo que faltaba por escribir (o era muy largo para anotarlo): el guardado se queda a medias. */
function olvidar(env) { env.ctx.CacheService.getScriptCache().remove('por_escribir'); }

test('si Google falla mientras guarda el Excel, al subirlo otra vez no da por cargado lo que no quedó ni repite lo que sí', () => {
  const bodega = base().filas('bodegas')[0].nombre, imeis = ['860000000000001', '860000000000019', '860000000000027'];
  const hojas = {
    clientes: [{ fila: 6, id: 'TE-000001', nombre: 'CLIENTE UNO', telefono: '3105550011' }],
    nuevos: imeis.map((imei, i) => ({ fila: i + 6, que: 'IPHONE 17', imei, bodega })),
    ventas: [{ fila: 6, fecha: '2026-12-18', cliente: 'CLIENTE UNO', imei: '350000000000001', precio: 9000000, forma: 'Crédito' },
      { fila: 7, fecha: '2026-12-18', cliente: 'CLIENTE DOS', imei: '350000000000002', precio: 5000000, forma: 'Contado', medio: 'Bancolombia' }]
  };
  const cargar = (env) => env.api('cargarDatos', { hojas, aplicar: true }, env.admin), una = base(), v = vigilar(una);
  const suma = (env, hoja, col) => env.filas(hoja).reduce((n, x) => n + (+x[col] || 0), 0);
  assert.deepEqual(cargar(una).data.hojas.map((h) => h.cambios.length), [1, 3, 2]);
  const total = v.escrituras.length;
  for (let n = 1; n <= total; n++) {
    const env = base(), w = vigilar(env);
    w.cortar = n;
    assert.match(cargar(env).error, /no confirmó/);
    w.cortar = 0;
    olvidar(env);
    const r = cargar(env), donde = 'falla en la escritura ' + n + ' (' + w.escrituras[n - 1][0] + ')', dice = (id) => r.data.hojas.find((h) => h.id === id).problemas.map((p) => String(p.fila));
    assert.equal(r.ok, true, donde + ': ' + r.error);
    imeis.forEach((imei, i) => assert.ok(env.filas('equipos').some((e) => e.imei === imei) || dice('nuevos').includes(String(i + 6)), donde + ': falta el equipo ' + imei + ' y no lo dice'));
    [9000000, 5000000].forEach((total, i) => {
      const n = env.filas('ventas').filter((x) => +x.total_cop === total).length;
      assert.ok(n || dice('ventas').includes(String(i + 6)), donde + ': falta la venta de ' + total + ' y no lo dice');
      assert.ok(n < 2, donde + ': la venta de ' + total + ' quedó ' + n + ' veces');
    });
    [['ventas', 'saldo'], ['abonos', 'monto_cop'], ['movimientos_caja', 'monto']].forEach(([hoja, col]) => assert.ok(suma(env, hoja, col) <= suma(una, hoja, col), donde + ': ' + hoja + ' suma ' + suma(env, hoja, col) + ' en vez de ' + suma(una, hoja, col)));
    assert.equal(env.filas('terceros')[0].telefono_whatsapp, '573105550011', donde);
  }
});

/** Una venta de contado y una de un equipo entregado en consignación, listas para que Google falle mientras se guardan. */
const VENTAS = {
  crearVenta: (env) => ({ cliente_id: 'TE-000001', tipo: 'contado', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 2500000 }], pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 2500000 }], confirmar_minimo: true }),
  venderConsignacion: (env) => {
    env.ok('entregarConsignacion', { cliente_id: 'TE-000001', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 2500000 }], confirmar_minimo: true });
    return { ids: [env.filas('consignaciones')[0].id], tipo: 'contado', pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 2500000 }], confirmar_minimo: true };
  }
};
function cuantasEscribe(accion) { const env = base(), d = VENTAS[accion](env), v = vigilar(env); env.ok(accion, d); return v.escrituras.length; }

test('si Google falla un momento al guardar, el servidor lo escribe otra vez y la venta queda completa, sin nada repetido', () => {
  Object.keys(VENTAS).forEach((accion) => {
    for (let n = cuantasEscribe(accion); n > 0; n--) {
      const env = base(), d = VENTAS[accion](env), w = vigilar(env), U = env.ctx.Utilities, donde = accion + ', falla la escritura ' + n;
      env.ctx.Utilities = Object.assign({}, U, { sleep: () => { w.cortar = 0; } }); // mientras espera, Google se recupera
      w.cortar = n;
      const r = env.api(accion, d, env.admin, 'una');
      assert.equal(r.ok, true, donde + ': ' + r.error);
      assert.equal(env.filas('ventas').length, 1, donde);
      assert.equal(env.filas('movimientos_caja').filter((x) => +x.monto === 2500000).length, 1, donde);
      assert.deepEqual(coherencia(env), [], donde);
    }
  });
});

/** Otros guardados que tocan varias pestañas. */
const GUARDADOS = Object.assign({
  registrarAbono: (env) => { env.ok('crearVenta', venta('EQ-000001', 2500000)); return { cliente_id: 'TE-000001', monto: 1000000, medio_id: env.cuenta('Bancolombia') }; },
  anularVenta: (env) => ({ id: env.ok('crearVenta', venta('EQ-000001', 2500000, { pagos: [{ medio_id: env.cuenta('Bancolombia'), monto: 500000 }] })).id, motivo: 'prueba', anular_pagos: true }),
  entregarConsignacion: () => ({ cliente_id: 'TE-000001', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 2500000 }], confirmar_minimo: true }),
  guardarGasto: (env) => ({ descripcion: 'Arriendo', monto: 500000, categoria_id: env.filas('categorias_gasto').find((x) => !x.sistema).id, cuenta_id: env.cuenta('Bancolombia') }),
  registrarCompraUsdt: (env) => ({ tipo: 'compra', fecha: '2026-12-20', cuenta_id: env.cuenta('Bancolombia'), wallet_id: env.cuenta('Wallet USDT'), usdt: 1000, tasa: 3700 }),
  guardarPedido: (env) => ({ proveedor_id: 'TE-000002', moneda: 'USDT', fecha: '2026-12-01', tasa: 3500, lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 500 }], pago: { cuenta_id: env.cuenta('Wallet USDT'), monto: 800, tasa: 3500 }, flete: { valor: 50000, moneda: 'COP' } }),
  recibirEquipo: () => ({ imei: '860000000000019', producto_texto: 'IPHONE 99', capacidad: '256GB', color: 'AZUL', procedencia: 'nuevo', bodega_id: 'BO-000001', costo_usdt: 700, tasa: 3700 }),
  trasladarEquipos: () => ({ imeis: ['350000000000001', '350000000000002'], bodega_destino: 'BO-000002' })
}, VENTAS);

test('lo que Google no dejó guardar ni insistiendo lo termina la petición siguiente, y repetirlo no lo guarda dos veces', () => {
  Object.keys(GUARDADOS).forEach((accion) => {
    const una = base(), dato = GUARDADOS[accion](una), v = vigilar(una);
    una.ok(accion, dato);
    const bien = foto(una), pestanas = v.escrituras.map((x) => x[0]);
    pestanas.forEach((pestana, i) => {
      const env = base(), d = GUARDADOS[accion](env), w = vigilar(env), donde = accion + ', falla la escritura ' + (i + 1) + ' (' + pestana + ')';
      w.cortar = i + 1;
      assert.equal(env.api(accion, d, env.admin, 'una').code, 'RED', donde);
      if (i % 2) assert.equal(env.api('listarEquipos', {}, env.asis).ok, true, donde + ': mientras Google sigue fallando se puede consultar');
      w.cortar = 0;
      env.ok('listarEquipos', {}, env.asis); // otra persona, que solo está mirando
      assert.deepEqual(foto(env), bien, donde);
      const r = env.api(accion, d, env.admin, 'una');
      assert.deepEqual([r.ok, r.repetida, r.data], [true, true, null], donde);
      assert.deepEqual(foto(env), bien, donde + ': se repitió');
      assert.deepEqual(coherencia(env), [], donde);
    });
  });
});

test('lo que faltó por escribir se termina antes de guardar lo de otra persona, y no se escribe encima si alguien movió filas a mano', () => {
  const env = base(), w = vigilar(env);
  w.cortar = 4;
  assert.equal(env.api('crearVenta', venta('EQ-000001', 2500000), env.admin, 'una').code, 'RED');
  const espera = env.api('crearVenta', venta('EQ-000002', 3000000), env.asis, 'otra');
  assert.deepEqual([espera.ocupado, espera.code], [true, 'CONFLICT'], 'a la otra persona no se le ha tocado nada: la app insiste sola');
  w.cortar = 0;
  assert.equal(env.api('crearVenta', venta('EQ-000002', 3000000), env.asis, 'otra').data.numero, '0002');
  assert.equal(JSON.stringify(env.filas('ventas').map((x) => [x.numero, x.total_cop])), '[["0001",2500000],["0002",3000000]]');
  assert.deepEqual(coherencia(env), []);
  // el dueño borró una fila en la hoja antes de que se terminara
  const e2 = base(), w2 = vigilar(e2), h = e2.hoja('equipos');
  w2.cortar = 4;
  assert.equal(e2.api('crearVenta', venta('EQ-000003', 3500000), e2.admin, 'una').code, 'RED');
  w2.cortar = 0;
  h.datos.splice(1, 1);
  const antes = JSON.stringify(h.datos);
  e2.ok('listarEquipos');
  assert.equal(JSON.stringify(h.datos), antes);
  assert.equal(e2.filas('ventas').length, 0);
});

test('si una pestaña no se deja escribir nunca, los demás guardados esperan un minuto y no más', () => {
  const env = base(), g = env.hoja('gastos'), pedir = g.getRange.bind(g), reloj = vm.runInContext('Date', env.ctx), real = reloj.now;
  let mas = 0;
  reloj.now = () => real() + mas;
  g.getRange = (...a) => { const x = pedir(...a); x.setValues = () => { throw new Error('Los datos infringen las reglas de validación'); }; return x; };
  assert.equal(env.api('guardarGasto', GUARDADOS.guardarGasto(env), env.admin, 'gasto').code, 'RED');
  const vender = () => env.api('crearVenta', venta('EQ-000001', 2500000), env.asis, 'venta');
  assert.equal(vender().ocupado, true);
  mas = 61000;
  assert.equal(vender().data.numero, '0001');
});

test('si Google no deja guardar una venta, al hacerla otra vez el equipo no se pierde ni queda en dos facturas', () => {
  Object.keys(VENTAS).forEach((accion) => {
    for (let n = cuantasEscribe(accion); n > 0; n--) {
      const env = base(), d = VENTAS[accion](env), w = vigilar(env), donde = accion + ', falla la escritura ' + n + ': ';
      w.cortar = n;
      assert.match(env.api(accion, d, env.admin, 'una').error, /no confirmó el guardado/, donde);
      w.cortar = 0;
      olvidar(env);
      const suya = () => env.filas('venta_lineas').filter((l) => l.equipo_id === 'EQ-000001' && env.filas('ventas').some((x) => x.id === l.venta_id)).length, seVe = suya();
      env.ok('crearVenta', venta('EQ-000002', 3000000)); // mientras tanto se vende otro: no puede quedar con el número de la que se cortó
      const r = env.api(accion, d, env.admin, 'otra');
      assert.equal(r.ok, !seVe, donde + (r.error || 'se guardó dos veces'));
      if (seVe) assert.match(r.error, /ya se (vendió|registró como vendido) en la factura|ya está en la factura/, donde);
      assert.equal(env.filas('ventas').length, 2, donde);
      assert.equal(suya(), 1, donde + 'la factura no tiene su equipo');
      if (!seVe) assert.deepEqual(coherencia(env).filter((x) => !/renglón/.test(x)), [], donde);
    }
  });
});

test('lo que se escribe primero no depende de qué pestaña se leyó primero: los números usados, el equipo, la factura y la caja', () => {
  const hojas = ['cargas', 'notificaciones', 'bitacora', 'movimientos_caja', 'aplicacion_abonos', 'abonos', 'venta_lineas', 'ventas', 'consignaciones', 'pagos_proveedor', 'parametros', 'equipos'];
  const env = base(), v = vigilar(env), c = env.ctx;
  c.conLock_(() => { hojas.forEach((t) => c.filas_(t)); hojas.forEach((t) => c.insertar_(t, { [t === 'parametros' || t === 'cargas' ? 'clave' : 'id']: 'X-000001' })); });
  const orden = v.escrituras.map((x) => x[0]), va = (t) => orden.indexOf(t);
  assert.deepEqual(orden.slice().sort(), hojas.slice().sort());
  assert.equal(orden[0], 'parametros', 'el número de algo que quede a medias no se le pone a otra cosa');
  ['equipos', 'consignaciones', 'pagos_proveedor'].forEach((t) => assert.ok(va(t) < va('venta_lineas'), orden.join(' ')));
  assert.deepEqual(orden.slice(4), ['venta_lineas', 'ventas', 'abonos', 'aplicacion_abonos', 'movimientos_caja', 'bitacora', 'notificaciones', 'cargas']);
});

test('un Excel más no tarda por todo lo que ya se cargó antes: lo recordado se lee una vez, no una vez por fila', () => {
  const env = base(), leer = env.ctx.bitacoraJson_, fila = (i) => ({ fila: 6 + i % 100, imei: String(860000000000000 + i), equipo: 'IPHONE 17', cliente: 'CLIENTE UNO', precio: 4000000 + i });
  const memoria = {}, nuevas = Array.from({ length: 100 }, (_, i) => fila(5000 + i));
  for (let i = 0; i < 400; i++) memoria[env.ctx.cargaLlave_('ventas', fila(i), {})] = { valores: JSON.stringify(fila(i)), fecha: '2026-11-01 10:00' };
  nuevas[0] = Object.assign(fila(0), { precio: 1 }); // la fila 6 ya se había cargado con otro precio
  let n = 0;
  env.ctx.bitacoraJson_ = (x) => { n++; return leer(x); };
  const r = env.ctx.cargaNovedades_('ventas', nuevas, memoria, null);
  assert.equal(r.length, 100);
  assert.deepEqual(Object.assign({}, r[0]._corrige), { col: 'precio', era: 4000000 });
  assert.ok(n <= 400, 'lecturas de lo recordado: ' + n);
});

test('la vista previa del Excel no toma el turno: mientras el dueño la mira, el asistente puede vender', () => {
  const env = base(), lock = env.ctx.LockService.getScriptLock();
  const hojas = { nuevos: [{ fila: 6, que: 'IPHONE 17', imei: '860000000000001', bodega: env.filas('bodegas')[0].nombre }] }, antes = foto(env);
  lock.tryLock(1); // otra persona está guardando
  const r = env.ok('cargarDatos', { hojas });
  assert.deepEqual([r.aplicado, r.hojas[0].cambios.length], [false, 1]);
  assert.equal(env.api('cargarDatos', { hojas, aplicar: true }, env.admin).ocupado, true, 'guardar sí espera su turno');
  lock.releaseLock();
  assert.deepEqual(foto(env), antes);
  assert.equal(env.ok('cargarDatos', { hojas, aplicar: true }).hojas[0].cambios.length, 1);
});

test('cuando el servidor no contesta, la app dice qué pasó y qué hacer, y no vuelve a empezar sola algo de varios minutos', async () => {
  const env = base(), c = celular(env);
  await c.API.llamar('ping');
  c.enviadas.length = 0;
  c.red = () => { c.pasa(360000); return '<html>Exceeded maximum execution time</html>'; };
  await assert.rejects(c.API.llamar('cargarDatos', { hojas: {} }), (e) => e.code === 'RED');
  assert.equal(c.enviadas.length, 1, 'repetirla sola serían otros 6 minutos');
  c.red = () => { c.pasa(3000); return corte(); };
  await assert.rejects(c.API.llamar('cargarDatos', { hojas: {} }), (e) => /Revise el internet/.test(e.message));
  assert.equal(c.enviadas.length, 3, 'un corte corto sí se reintenta');
  // El celular se bloqueó en el bolsillo mientras guardaba: al volver, la petición "tardó" diez minutos y se repite sola, sin duplicar
  facturada(env);
  let n = 0;
  c.red = (q, entregar) => { const x = entregar(); if (++n > 1) return x; c.pasa(600000); return corte(); };
  const r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.ok, r.repetida, n, env.filas('abonos').length], [true, true, 2, 1]);
  c.vence = true;
  c.red = () => undefined; // no contesta nunca
  await assert.rejects(c.API.llamar('listarEquipos'), (e) => e.code === 'RED' && /tardó demasiado/.test(e.message) && !/internet|guardado/.test(e.message));
  await assert.rejects(c.API.llamar('registrarAbono', pago(env), { op: 'x1' }), (e) => /tardó demasiado.*no se repite/.test(e.message));
  c.vence = false;
  // Con la versión anterior del servidor repetir sí guarda dos veces: no se puede prometer lo contrario
  c.red = () => ({ ok: true, data: { version: '1.4.0' } });
  await c.API.llamar('ping');
  for (const red of [corte, () => '<html>Error</html>']) {
    c.red = red;
    await assert.rejects(c.API.llamar('trasladarEquipo', { imei: '1', bodega_destino: 'BO-000002' }), (e) => /antes de repetirlo.*si ya quedó guardado/i.test(e.message) && !/no se repite/.test(e.message));
  }
});

test('sesión vencida y esperas: se avisa una vez, y subir el Excel espera hasta el límite de Google', async () => {
  const env = base(), c = celular(env);
  await c.API.llamar('listarEquipos');
  await c.API.llamar('cargarDatos', { hojas: {} }).catch(() => {});
  assert.deepEqual(c.topes, [90000, 370000]);
  assert.equal(c.enviadas[1].op, undefined, 'la vista previa no guarda nada');
  env.cache.clear();
  const r = await c.guardar('registrarAbono', pago(env));
  assert.deepEqual([r.code, c.sesion()], ['AUTH', undefined]);
  assert.match(c.vencida, /sesión venció/);
});

test('api.js sabe cuáles acciones solo leen: las demás van con clave y avisan a las pantallas que algo cambió', async () => {
  const env = base(), c = celular(env), memo = {};
  /** ¿La acción llega a conLock_, directamente o por las funciones que usa? */
  function guarda(nombre) {
    if (nombre === 'conLock_') return true;
    if (memo[nombre] !== undefined) return memo[nombre];
    memo[nombre] = false;
    const f = env.ctx[nombre];
    return (memo[nombre] = typeof f === 'function' && (String(f).match(/\b[a-zA-Z]\w*_\b/g) || []).some((n) => n !== nombre && guarda(n)));
  }
  await c.API.llamar('ping');
  c.enviadas.length = 0;
  c.red = () => ({ ok: true, data: null });
  const tabla = env.ctx.acciones_(), mal = [];
  for (const a of Object.keys(tabla)) {
    await c.API.llamar(a, a === 'cargarDatos' ? { aplicar: true } : {});
    const conClave = !!c.enviadas[c.enviadas.length - 1].op, escribe = guarda(tabla[a].fn.name);
    if (conClave !== escribe && a !== 'login' && a !== 'exportarTodo' && a !== 'revisarDatos') mal.push(a + (escribe ? ' guarda y va sin clave' : ' solo lee y va con clave'));
  }
  assert.deepEqual(mal, [], 'login y exportarTodo solo dejan constancia en la bitácora, y revisarDatos, cuántas cosas no cuadran: repetirlas no daña nada');
  assert.ok(c.enviadas.length > 100);
});

// ---------- Archivos que se publican ----------

test('sw.js: la app abre siempre con una versión completa, pregunta siempre si cambió y no toca la API ni los datos', async () => {
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8'), oyentes = {}, pedidos = [], copias = { jota_static_v1: {}, otra_app: {} };
  let sitio = () => 'v1', vencer = null, dicen = { './': html, './app.js': fs.readFileSync(path.join(APP, 'app.js'), 'utf8') }; // qué contesta el sitio por cada archivo: su contenido, un error o una promesa que no termina; dicen: lo que traen por dentro
  class Respuesta { constructor(x, o) { Object.assign(this, { ok: true, status: 200, statusText: '', headers: new Map([['Cache-Control', 'max-age=600']]) }, o, { b: x.b, t: x.t }); } clone() { return this; } blob() { return Promise.resolve({ b: this.b, t: this.t }); } text() { return Promise.resolve(this.t); } }
  const ctx = vm.createContext({
    URL, Promise, Response: Respuesta, Headers: class extends Map { constructor(h) { super(h); } }, setTimeout: (f) => { vencer = f; },
    self: { addEventListener: (n, f) => { oyentes[n] = f; }, location: { origin: 'https://sitio.ejemplo' }, registration: { scope: 'https://sitio.ejemplo/jota/' }, skipWaiting: () => {}, clients: { claim: () => {} } },
    caches: {
      open: (n) => Promise.resolve({ put: (a, r) => { (copias[n] = copias[n] || {})[a] = r; return Promise.resolve(); } }), keys: () => Promise.resolve(Object.keys(copias)),
      delete: (n) => Promise.resolve(delete copias[n]), match: (a) => Promise.resolve(Object.values(copias).map((c) => c[a]).find(Boolean))
    },
    fetch: async (u, o) => { const a = u.replace('https://sitio.ejemplo/jota/', './'); pedidos.push([a, o && o.cache]); return new Respuesta({ b: await sitio(a), t: dicen[a] || '' }); }
  });
  vm.runInContext(fs.readFileSync(path.join(APP, 'sw.js'), 'utf8'), ctx);
  assert.match(ctx.CACHE, /^jota_static_v\d+$/);
  const esta = +dicen['./app.js'].match(/VERSION_APP = (\d+)/)[1];
  assert.deepEqual(['jota_static_v' + esta, +html.match(/^<html [^>]*data-app-version="(\d+)"/m)[1]], [ctx.CACHE, esta], 'con otro número la app no sabría si la página abierta es la publicada, o si quedó mezclada');
  const usa = [...html.matchAll(/(?:src|href)="(?!https?:)([^"]+)"/g)].map((m) => './' + m[1]), archivos = [...ctx.ARCHIVOS];
  assert.deepEqual(usa.filter((a) => !archivos.includes(a)), [], 'archivos de index.html que faltan en sw.js');
  assert.equal(archivos.filter((a) => a !== './' && !fs.existsSync(path.join(APP, a))).join(), '', 'uno que no exista impide instalar la app');
  for (const n of ['install', 'activate']) { let espera; oyentes[n]({ waitUntil: (p) => { espera = p; } }); await espera; }
  assert.deepEqual(pedidos.splice(0), archivos.map((a) => [a, 'reload']));
  assert.deepEqual(Object.keys(copias).sort(), [ctx.CACHE, 'otra_app'].sort(), 'solo borra sus copias viejas: el dominio lo comparten otras apps');

  const pedir = (ruta, o) => { let r = null; oyentes.fetch({ request: Object.assign({ url: new URL(ruta, 'https://sitio.ejemplo/jota/').href, method: 'GET', mode: 'no-cors' }, o), respondWith: (p) => { r = p; } }); return r; };
  /** Abre la app: la versión de la página y la de todos los demás archivos, que no deben volver a la red. */
  const abrir = async (alEsperar) => {
    const pagina = pedir('./', { mode: 'navigate' }); await new Promise(setImmediate); if (alEsperar) alEsperar();
    const v = (await pagina).b, van = pedidos.splice(0), resto = await Promise.all(archivos.map((a) => pedir(a)));
    assert.deepEqual([[...new Set(van.map((x) => x[1]))].join(), pedidos.length], ['no-cache', 0]);
    assert.ok(resto.every((r) => r.headers.get('Cache-Control') === 'no-cache'), 'con lo que manda GitHub el navegador los reutilizaría 10 minutos');
    return [...new Set([v].concat(resto.map((r) => r.b)))].join(' y ');
  };
  sitio = () => 'v2'; assert.equal(await abrir(), 'v2', 'publicada otra versión, la toma completa');
  sitio = (a) => { if (a === './screens.js') throw new Error('sin red'); return 'v3'; }; assert.equal(await abrir(), 'v2', 'si falta un archivo, la anterior completa');
  sitio = (a) => (a === './api.js' ? new Promise(() => {}) : 'v3'); assert.equal(await abrir(() => vencer()), 'v2', 'y si uno se queda pegado no deja la pantalla en blanco');
  sitio = () => { throw new Error('sin red'); }; assert.equal(await abrir(), 'v2');
  const son = (pagina, programas) => ({ './': pagina ? '<html data-app-version="' + pagina + '">' : '<html>', './app.js': programas ? 'var VERSION_APP = ' + programas + ';' : '' });
  for (const x of [son(esta - 1, esta - 1), son(0, esta - 1), son(0, 0), son(esta, esta + 1), son(esta + 1, esta), son(0, esta)]) {
    sitio = () => 'v3'; dicen = x; assert.equal(await abrir(), 'v2', 'si el sitio todavía contesta con la anterior, o con las dos, no la pone encima de esta');
    let espera; oyentes.install({ waitUntil: (p) => { espera = p; } }); await assert.rejects(espera, /versión/, 'ni se instala con archivos de la anterior'); pedidos.length = 0;
  }
  dicen = son(esta + 1, esta + 1); assert.equal(await abrir(), 'v3', 'una más nueva sí'); sitio = () => 'v2'; assert.equal(await abrir(), 'v2');
  // Lo pesado (hacer el PDF y leer fotos de etiquetas)
  assert.equal(ctx.AL_USAR.filter((a) => !fs.existsSync(path.join(APP, a))).join(), '');
  for (const a of ctx.AL_USAR) {
    sitio = () => { throw new Error('sin red'); }; assert.equal(await pedir(a).then((r) => r.b, () => 'no llegó'), 'no llegó', 'lo pesado no se baja al instalar');
    let llega; sitio = () => new Promise((ok) => { llega = ok; }); const primera = pedir(a); await new Promise(setImmediate); vencer(); await new Promise(setImmediate); llega('pesado');
    assert.equal((await primera).b, 'pesado', 'la primera vez se espera lo que se demore');
    sitio = () => { throw new Error('sin red'); }; assert.equal((await pedir(a)).b, 'pesado', 'ya usado, sirve sin internet');
    sitio = () => new Promise(() => {}); const pegado = pedir(a); await new Promise(setImmediate); vencer(); assert.equal((await pegado).b, 'pesado', 'y con el sitio pegado no se queda esperando');
  }
  sitio = () => { throw new Error('sin red'); };
  for (const [ruta, o] of [['./demo-data.json'], ['./api.js', { method: 'POST' }], ['https://otro.ejemplo/jota/api.js'], ['./sw.js?publicado']]) assert.equal(pedir(ruta, o), null, ruta);
});

test('el servidor cabe en un solo archivo que Google puede cargar: sin nombres repetidos, sin funciones que allá no existen y en cualquier orden', () => {
  const fuentes = ARCHIVOS.map((f) => [f, fs.readFileSync(path.join(GS, f), 'utf8')]), duenos = {};
  const sinTextos = (t) => t.replace(/\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*/g, ' ');
  fuentes.forEach(([f, t]) => {
    [...t.matchAll(/^(?:function\s+(\w+)|var\s+(\w+))/gm)].forEach((m) => { const n = m[1] || m[2]; assert.equal(duenos[n], undefined, n + ' está en ' + duenos[n] + ' y en ' + f); duenos[n] = f; });
    const c = sinTextos(t);
    assert.deepEqual(c.match(/(?<!UrlFetchApp\s*\.\s*)\bfetch\s*\(|\b(?:setTimeout|setInterval|structuredClone|require|import|atob|btoa)\s*\(|\bnew\s+(?:URL|URLSearchParams|Blob|TextEncoder|Worker)\b|\b(?:Buffer|process|window|document|localStorage|crypto)\s*\.|\basync\s+function|\bawait\b/g), null, f);
  });
  const servicios = ['SpreadsheetApp', 'CacheService', 'LockService', 'UrlFetchApp', 'MailApp', 'DriveApp', 'Utilities', 'ScriptApp', 'PropertiesService', 'ContentService', 'console'], env = base();
  const cargar = (l) => { const c = vm.createContext(Object.fromEntries(servicios.map((n) => [n, env.ctx[n]]))); vm.runInContext(l.map((x) => x[1]).join('\n'), c, { filename: 'JOTA_servidor.gs' }); return Object.keys(c.acciones_()).length; };
  const n = cargar(fuentes);
  assert.ok(n > 100);
  assert.equal(cargar(fuentes.slice().reverse()), n);
  assert.equal(cargar(fuentes.slice(9).concat(fuentes.slice(0, 9))), n);
  // Permisos: los de los servicios que se usan y ni uno más
  const todo = fuentes.map((x) => sinTextos(x[1])).join('\n'), permisos = { SpreadsheetApp: 'spreadsheets', DriveApp: 'drive', UrlFetchApp: 'script.external_request', MailApp: 'script.send_mail', ScriptApp: 'script.scriptapp' };
  const usa = Object.keys(permisos).filter((s) => new RegExp('\\b' + s + '\\s*\\.').test(todo)).map((s) => 'https://www.googleapis.com/auth/' + permisos[s]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(GS, 'appsscript.json'), 'utf8')).oauthScopes.slice().sort(), usa.sort());
  assert.equal(/\b(?:GmailApp|CalendarApp|DocumentApp|FormApp|SlidesApp|HtmlService|Session|Drive|Sheets)\s*\./.test(todo), false, 'ese servicio pide otro permiso');
});
