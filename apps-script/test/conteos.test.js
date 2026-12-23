'use strict';
/** Contar una bodega: el resultado sale del inventario del momento en que se termina, no cambia nada por su cuenta, y cada diferencia dice qué pasó con ese equipo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const imei = (n) => '35000000000000' + n, INICIO = '2026-12-20 09:30:15';
/** Seis equipos en BODEGA UNO (el sexto sin costo), con IMEI 2 y serial en el primero. */
function bodega() {
  const env = base([1000000, 2000000, 3000000, 4000000, 5000000, '']);
  const h = env.hoja('equipos'), col = (c) => h.datos[0].indexOf(c);
  h.datos[1][col('imei2')] = '350000000009991'; h.datos[1][col('serie')] = 'SABCD1234E';
  env.ids = (l) => l.map((x) => x.imei.slice(-1)).join('');
  env.contar = (codigos, extra, sesion) => env.ok('guardarConteo', Object.assign({ bodega_id: 'BO-000001', codigos, estaban: env.filas('equipos').filter((e) => e.bodega_id === 'BO-000001' && e.estado === 'disponible').map((e) => e.id), inicio: INICIO }, extra), sesion || env.asis);
  return env;
}
const equipos = (env) => JSON.stringify(env.filas('equipos')) + JSON.stringify(env.filas('movimientos_inventario'));

test('cuenta, guarda lo que falta y lo que sobra con lo que dice la app, avisa al administrador y no toca el inventario', () => {
  const env = bodega();
  env.ok('trasladarEquipo', { imei: imei(4), bodega_destino: 'BO-000002' });
  env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', pagos: [], lineas: [{ equipo_id: 'EQ-000005', precio_cop: 9000000 }] });
  const antes = equipos(env);
  const r = env.contar([imei(1), imei(4), imei(5), '359999999999999'], { estaban: ['EQ-000001', 'EQ-000002', 'EQ-000003', 'EQ-000006'] });
  assert.equal(equipos(env), antes, 'contar no mueve nada');
  assert.deepEqual([r.habia, r.contados, r.faltaron, r.sobraron, r.bodega, r.usuario], [4, 4, 3, 3, 'BODEGA UNO', 'Asistente']);
  assert.deepEqual(r.faltantes.map((x) => [x.imei, x.producto, x.resuelto]), [2, 3, 6].map((n) => [imei(n), 'IPHONE 17 256GB NEGRO', false]));
  assert.deepEqual(r.sobrantes.map((x) => [x.imei, x.dice, x.trasladar, x.recibir]), [
    [imei(4), 'En BODEGA DOS', true, false], [imei(5), 'Vendido a CLIENTE UNO · factura 0001', false, false], ['359999999999999', 'No está en el inventario', false, true]
  ]);
  assert.deepEqual(r.cambios, []);
  // en la hoja queda escrito para que lo lea una persona
  const f = env.fila('conteos', r.id);
  assert.match(f.id, /^CT-\d{6}$/);
  assert.equal(f.sobrantes, `${imei(4)} · En BODEGA DOS\n${imei(5)} · Vendido a CLIENTE UNO · factura 0001\n359999999999999 · No está en el inventario`);
  assert.equal(f.faltantes.split('\n')[0], imei(2) + ' · IPHONE 17 256GB NEGRO');
  assert.deepEqual([f.fecha, f.usuario, f.anulado], ['2026-12-20 10:00', 'asistente@ejemplo.com', false]);
  const aviso = env.filas('notificaciones').filter((n) => n.tipo === 'conteo' && n.visible === true);
  assert.equal(aviso[0].mensaje, `Asistente: contó BODEGA UNO. Debía haber 4: está 1, faltan 3 y sobran 3. No se encontró: ${[2, 3, 6].map((n) => `IPHONE 17 256GB NEGRO (${imei(n)})`).join(', ')}`);
  assert.deepEqual([aviso[0].ref_tipo, aviso[0].ref_id], ['conteos', r.id]);
  const b = env.ok('getBitacora', {})[0];
  assert.deepEqual([b.accion_texto, b.sobre], ['Contó una bodega', 'BODEGA UNO']);
  assert.match(b.detalle, /^Resultado: Debía haber 4: está 1, faltan 3 y sobran 3; No se encontraron: IPHONE 17 256GB NEGRO \(350000000000002\) · /);
  assert.doesNotMatch(b.detalle, /[A-Z]{2}-\d{6}/);
});

test('un equipo leído por el IMEI 1, el IMEI 2, el serial o con espacios es uno solo', () => {
  const env = bodega();
  const r = env.contar([imei(1), '350000000009991', 'SABCD1234E', 'ABCD1234E', '35 0000 0000 00002', imei(2), 350000000000003, '', null, {}, []]);
  assert.deepEqual([r.contados, r.sobraron, env.ids(r.faltantes)], [3, 0, '456']);
});

test('lo que cambió mientras se contaba no sale como faltante: se explica', () => {
  const env = bodega();
  const estaban = [1, 2, 3, 4, 5, 6].map((n) => 'EQ-00000' + n);
  env.reloj('2026-12-20T10:10:00-05:00');
  env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 9000000 }], lineas: [{ equipo_id: 'EQ-000002', precio_cop: 9000000 }] }); // sin haberlo leído
  env.ok('trasladarEquipo', { imei: imei(3), bodega_destino: 'BO-000002' }); // ya leído
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000004'], estado: 'reparacion' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000005'], estado: 'baja', motivo: 'se perdió', fecha: '2026-12-18' }); // con fecha de antes de empezar
  env.ok('recibirEquipo', { imei: '350000000000007', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: 'BO-000001' }); // llegó y no se leyó
  env.reloj('2026-12-20T10:20:00-05:00');
  const r = env.contar([imei(1), imei(3)], { estaban, inicio: '2026-12-20 10:05:00' });
  assert.deepEqual([r.habia, r.faltaron, r.sobraron, env.ids(r.faltantes)], [2, 1, 0, '6']);
  assert.deepEqual(r.cambios.map((x) => [x.imei.slice(-1), x.dice]).sort(), [['2', 'Vendido a CLIENTE UNO · factura 0001'], ['3', 'En BODEGA DOS'], ['4', 'En servicio técnico'], ['5', 'Dado de baja'], ['7', 'Llegó mientras se contaba']]);
  // el que llegó antes de empezar sí tenía que estar, aunque la lista del celular no lo tuviera
  const otro = env.contar([imei(1)], { estaban: ['EQ-000001'], inicio: '2026-12-20 10:15:00' });
  assert.deepEqual([env.ids(otro.faltantes), otro.cambios.length], ['67', 0]);
  // y lo mismo si el celular no dice cuándo empezó
  for (const inicio of ['', 'ayer', '2026-12-20', null, 5]) assert.equal(env.contar([imei(1)], { estaban: [], inicio }).faltaron, 2);
});

test('la bodega de un cliente también se cuenta; ahí no se traslada ni se recibe', () => {
  const env = bodega();
  env.ok('entregarConsignacion', { cliente_id: 'TE-000004', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 9000000 }, { equipo_id: 'EQ-000002', precio_pactado: 9000000 }] });
  const suya = env.fila('equipos', 'EQ-000001').bodega_id;
  const r = env.contar([imei(1), imei(3), '359999999999999'], { bodega_id: suya, estaban: ['EQ-000001', 'EQ-000002'] });
  assert.deepEqual([r.habia, env.ids(r.faltantes), r.consignacion], [2, '2', true]);
  assert.deepEqual(r.sobrantes.map((x) => [x.dice, x.trasladar, x.recibir]), [['En BODEGA UNO', false, false], ['No está en el inventario', false, false]]);
  // y si uno de los que tiene el cliente aparece en la bodega propia, se dice quién lo tiene
  const otra = env.contar([imei(2)]);
  assert.deepEqual([otra.sobrantes[0].dice, otra.sobrantes[0].trasladar], ['En consignación con CLIENTE DOS', false]);
});

test('lo que está en servicio técnico no se espera; si aparece en la bodega, sobra', () => {
  const env = bodega();
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000001', 'EQ-000002'], estado: 'reparacion' });
  const r = env.contar([imei(1), imei(3), imei(4), imei(5), imei(6)]);
  assert.deepEqual([r.habia, r.faltaron, r.sobrantes.map((x) => x.dice), r.sobrantes[0].trasladar], [4, 0, ['En servicio técnico'], false]);
  assert.match(env.filas('notificaciones').pop().mensaje, /Debía haber 4 y están todos: sobra 1$/);
});

test('el detalle muestra lo que ya se arregló: trasladado, recibido, dado de baja', () => {
  const env = bodega();
  env.ok('trasladarEquipos', { imeis: [imei(4), imei(5)], bodega_destino: 'BO-000002' });
  const r = env.contar([imei(1), imei(2), imei(4), imei(5), 'SERIE12345']), ver = (s) => env.ok('getConteo', { id: r.id }, s || env.asis);
  assert.deepEqual(r.sobrantes.map((x) => x.trasladar), [true, true, false]);
  env.ok('trasladarEquipos', { imeis: r.sobrantes.filter((x) => x.trasladar).map((x) => x.imei), bodega_destino: r.bodega_id }, env.asis);
  env.ok('recibirEquipo', { imei: 'SERIE12345', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: 'BO-000001' }, env.asis);
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000003'], estado: 'baja', motivo: 'se perdió' });
  const d = ver();
  assert.deepEqual(d.sobrantes.map((x) => [x.dice, x.hoy, x.resuelto, x.trasladar, x.recibir]), [
    ['En BODEGA DOS', 'En BODEGA UNO', true, false, false], ['En BODEGA DOS', 'En BODEGA UNO', true, false, false], ['No está en el inventario', 'En BODEGA UNO', true, false, false]
  ]);
  assert.ok(d.sobrantes[2].id && d.sobrantes[2].producto, 'el recién recibido ya se puede abrir');
  assert.deepEqual(d.faltantes.map((x) => [x.imei.slice(-1), x.hoy, x.resuelto]), [['3', 'Dado de baja', true], ['6', 'En BODEGA UNO', false]]);
  assert.deepEqual([d.faltaron, d.sobraron], [2, 3], 'las cuentas del conteo quedan como salieron ese día');
  // uno que se eliminó por estar mal registrado se puede volver a recibir
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000006'], estado: 'anulado', motivo: 'IMEI equivocado' });
  const s = env.contar([imei(1), imei(6)], { inicio: '2026-12-20 09:45:00' }).sobrantes[0];
  assert.deepEqual([s.dice, s.recibir], ['Se eliminó del inventario por estar mal registrado', true]);
});

test('un equipo sin IMEI se nombra con su serial, y si no tiene ninguno se dice; al escribirle el IMEI de la caja que sobraba, los dos quedan resueltos', () => {
  const env = bodega(), h = env.hoja('equipos'), col = (c) => h.datos[0].indexOf(c);
  h.datos[2][col('imei')] = ''; h.datos[2][col('serie')] = 'C02XYZ1234'; h.datos[3][col('imei')] = '';
  const r = env.contar([imei(1), imei(4), imei(5), imei(6), '359999999999999']);
  assert.deepEqual(r.faltantes.map((x) => [x.id, x.imei]), [['EQ-000002', 'C02XYZ1234'], ['EQ-000003', 'Sin IMEI']]);
  assert.equal(env.fila('conteos', r.id).faltantes, 'C02XYZ1234 · IPHONE 17 256GB NEGRO\nSin IMEI · IPHONE 17 256GB NEGRO');
  assert.match(env.filas('notificaciones').pop().mensaje, /No se encontró: IPHONE 17 256GB NEGRO \(C02XYZ1234\), IPHONE 17 256GB NEGRO \(Sin IMEI\)$/);
  assert.equal(env.contar([1, 4, 5, 6].map(imei).concat('C02XYZ1234'), { inicio: '2026-12-20 09:40:00' }).faltaron, 1, 'por el serial también se cuenta');
  env.ok('anularConteo', { id: 'CT-000002', motivo: 'era de prueba' });
  env.ok('editarEquipo', { id: 'EQ-000003', imei: '359999999999999' }); // la caja que "no está en el inventario" era la del que no tenía IMEI
  const d = env.ok('getConteo', { id: r.id });
  assert.deepEqual(d.faltantes.map((x) => [x.id, x.resuelto, x.hoy]), [['EQ-000002', false, 'En BODEGA UNO'], ['EQ-000003', true, 'En BODEGA UNO · sí estaba: se leyó como 359999999999999']]);
  assert.deepEqual([d.sobrantes[0].id, d.sobrantes[0].resuelto, d.sobrantes[0].recibir, d.costo_faltantes], ['EQ-000003', true, false, 2000000]);
});

test('si dos equipos tienen el mismo IMEI vale el de la bodega que se cuenta, y un IMEI escrito con signos es el mismo', () => {
  const env = bodega();
  env.sembrar('equipos', [['EQ-000010', 'BO-000002', '350000000000777'], ['EQ-000011', 'BO-000001', '350000000000777'], ['EQ-000012', 'BO-000001', 'C02/ABC_123']].map(([id, bodega_id, i]) => ({ id, imei: i, producto_id: 'PR-000001', bodega_id, estado: 'disponible' })));
  const todos = [1, 2, 3, 4, 5, 6].map(imei).concat('350000000000777', 'C02ABC123');
  const r = env.contar(todos);
  assert.deepEqual([r.habia, r.contados, r.faltaron, r.sobraron], [8, 8, 0, 0]);
  assert.deepEqual([env.contar(['350000000000777'], { bodega_id: 'BO-000002', estaban: ['EQ-000010'] })].map((x) => [x.habia, x.faltaron, x.sobraron]), [[1, 0, 0]], 'y en la otra bodega, el de allá');
  // uno que se vendió y volvió con otra ficha, y otro que solo tiene escrito el IMEI 2: están en otra bodega y se pueden traer
  env.ok('crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', pagos: [], lineas: [{ equipo_id: 'EQ-000002', precio_cop: 9000000 }] });
  env.sembrar('equipos', [{ id: 'EQ-000013', imei: imei(2) }, { id: 'EQ-000014', imei2: '350000000000888' }].map((x) => Object.assign({ producto_id: 'PR-000001', bodega_id: 'BO-000002', estado: 'disponible' }, x)));
  const t = env.contar([imei(1), imei(2), '350000000000888'], { inicio: '2026-12-20 09:50:00' });
  assert.deepEqual(t.sobrantes.map((x) => [x.id, x.imei, x.dice, x.trasladar]), [['EQ-000013', imei(2), 'En BODEGA DOS', true], ['EQ-000014', '350000000000888', 'En BODEGA DOS', true]]);
  env.ok('trasladarEquipos', { imeis: t.sobrantes.map((x) => x.imei), bodega_destino: 'BO-000001' }, env.asis);
  assert.deepEqual(env.ok('getConteo', { id: t.id }).sobrantes.map((x) => x.resuelto), [true, true]);
});

test('si la bodega se volvió a contar, en el conteo viejo ya no falta lo que apareció ni se ofrece traer lo que ya no estaba', () => {
  const env = bodega(), ver = (id) => { const d = env.ok('getConteo', { id }), corto = (l) => l.map((x) => [x.imei.slice(-1), x.resuelto, x.hoy]); return Object.assign(d, { f: corto(d.faltantes), s: corto(d.sobrantes) }); };
  env.ok('trasladarEquipos', { imeis: [imei(4), imei(5)], bodega_destino: 'BO-000002' });
  const uno = env.contar([imei(1), imei(4), imei(5), '359999999999998', '359999999999999']); // faltan 2, 3 y 6
  assert.deepEqual([ver(uno.id).costo_faltantes, ver(uno.id).sin_costo], [5000000, 1]);
  env.reloj('2026-12-23T08:00:00-05:00');
  const dos = env.contar([imei(1), imei(2), imei(5), '359999999999999'], { inicio: '2026-12-23 07:30:00' }); // apareció el 2; el 4 y una de las cajas ya no estaban
  const d = ver(uno.id), a = ' · ya no faltó en el conteo del 23-dic-2026', n = ' · ya no sobró en el conteo del 23-dic-2026';
  assert.deepEqual(d.f, [['2', true, 'En BODEGA UNO' + a], ['3', false, 'En BODEGA UNO'], ['6', false, 'En BODEGA UNO']]);
  assert.deepEqual(d.s, [['4', true, 'En BODEGA DOS' + n], ['5', false, 'En BODEGA DOS'], ['8', true, 'No está en el inventario' + n], ['9', false, 'No está en el inventario']]);
  assert.deepEqual([d.sobrantes.map((x) => [x.trasladar, x.recibir]), d.costo_faltantes, d.sin_costo, d.faltaron, d.sobraron], [[[false, false], [true, false], [false, false], [false, true]], 3000000, 1, 3, 4]);
  assert.deepEqual(ver(dos.id).f.map((x) => x[1]), [false, false], 'en el último no cambia nada');
  // el de otra bodega no cuenta, y si se anula el último vuelve a valer lo que decía este
  env.contar([imei(4), imei(5)], { bodega_id: 'BO-000002', inicio: '2026-12-23 07:40:00' });
  env.ok('anularConteo', { id: dos.id, motivo: 'era otra bodega' });
  assert.deepEqual([ver(uno.id).f.map((x) => x[1]), ver(uno.id).costo_faltantes], [[false, false, false], 5000000]);
});

test('solo el administrador ve cuánto costó lo que falta', () => {
  const env = bodega(), r = env.contar([imei(1), imei(2)]);
  assert.doesNotMatch(JSON.stringify([r, env.ok('getConteo', { id: r.id }, env.asis), env.ok('listarConteos', {}, env.asis), env.ok('listarBodegas', {}, env.asis)]), /costo|000000\b(?!\d)/);
  const d = env.ok('getConteo', { id: r.id });
  assert.deepEqual([d.costo_faltantes, d.sin_costo, d.faltantes.map((x) => x.costo_total)], [12000000, 1, [3000000, 4000000, 5000000, null]]);
  env.ok('trasladarEquipo', { imei: imei(5), bodega_destino: 'BO-000002' });
  assert.equal(env.ok('getConteo', { id: r.id }).costo_faltantes, 7000000, 'lo que ya apareció no suma');
});

test('historial, último conteo de cada bodega y anulación', () => {
  const env = bodega(), ultimo = (id) => env.ok('listarBodegas', {}, env.asis).find((b) => b.id === id).conteo;
  assert.equal(ultimo('BO-000001'), null);
  const uno = env.contar([imei(1), imei(2), imei(3)]);
  env.reloj('2026-12-23T08:00:00-05:00');
  const dos = env.contar([1, 2, 3, 4, 5].map(imei), { inicio: '2026-12-23 07:30:00' }, env.admin);
  env.reloj('2026-12-24T08:00:00-05:00');
  assert.deepEqual(ultimo('BO-000001'), { id: dos.id, fecha: '2026-12-23 08:00', dias: 1, faltaron: 1, sobraron: 0 });
  assert.equal(ultimo('BO-000002'), null);
  assert.deepEqual(env.ok('listarConteos', {}, env.asis).map((c) => [c.id, c.bodega, c.usuario, c.faltaron, c.sobraron, c.anulado]), [[dos.id, 'BODEGA UNO', 'Administrador', 1, 0, false], [uno.id, 'BODEGA UNO', 'Asistente', 3, 0, false]]);
  assert.equal(env.ok('listarConteos', { bodega_id: 'BO-000002' }).length, 0);
  assert.equal(env.falla('anularConteo', { id: dos.id, motivo: 'x' }, env.asis), 'FORBIDDEN');
  assert.equal(env.falla('anularConteo', { id: dos.id }), 'VALIDATION');
  assert.deepEqual([env.ok('anularConteo', { id: dos.id, motivo: 'era otra bodega' })].map((c) => [c.anulado, c.anulado_motivo]), [[true, 'era otra bodega']]);
  assert.equal(env.falla('anularConteo', { id: dos.id, motivo: 'otra vez' }), 'CONFLICT');
  assert.deepEqual([ultimo('BO-000001').id, ultimo('BO-000001').dias], [uno.id, 4], 'vuelve a valer el de antes');
  assert.equal(env.ok('listarConteos', {}).length, 2, 'el anulado sigue en el historial');
  assert.match(env.ok('getBitacora', {})[0].detalle, /motivo: era otra bodega/i);
});

test('si la respuesta se pierde y se manda otra vez, queda un solo conteo', () => {
  const env = bodega(), d = { bodega_id: 'BO-000001', codigos: [imei(1)], estaban: ['EQ-000001'], inicio: INICIO };
  const a = env.ok('guardarConteo', d, env.asis), b = env.ok('guardarConteo', d, env.asis);
  assert.equal(b.id, a.id);
  assert.equal(env.filas('conteos').length, 1);
  assert.equal(env.filas('notificaciones').filter((n) => n.tipo === 'conteo').length, env.ctx.correosAdmin_().length + 1, 'un solo aviso');
  assert.notEqual(env.ok('guardarConteo', Object.assign({}, d, { inicio: '2026-12-20 09:50:00' }), env.asis).id, a.id, 'contarla otra vez sí es otro');
  env.ok('anularConteo', { id: a.id, motivo: 'x' });
  assert.notEqual(env.ok('guardarConteo', d, env.asis).id, a.id);
});

test('qué dice la app de varios códigos a la vez', () => {
  const env = bodega();
  env.ok('trasladarEquipo', { imei: imei(4), bodega_destino: 'BO-000002' });
  env.ok('cambiarEstadoEquipos', { ids: ['EQ-000005'], estado: 'baja', motivo: 'se perdió' });
  assert.deepEqual(env.ok('buscarCodigos', { codigos: [imei(4), 'abcd1234e', imei(5), '359999999999999', imei(4)] }, env.asis), [
    { codigo: imei(4), dice: 'En BODEGA DOS', no_existe: false, id: 'EQ-000004', imei: imei(4), producto: 'IPHONE 17 256GB NEGRO', color: 'NEGRO' }, { codigo: 'ABCD1234E', dice: 'En BODEGA UNO', no_existe: false, id: 'EQ-000001', imei: imei(1), producto: 'IPHONE 17 256GB NEGRO', color: 'NEGRO' },
    { codigo: imei(5), dice: 'Dado de baja', no_existe: false, id: 'EQ-000005', imei: imei(5), producto: 'IPHONE 17 256GB NEGRO', color: 'NEGRO' }, { codigo: '359999999999999', dice: 'No está en el inventario', no_existe: true, id: '', imei: '359999999999999', producto: '', color: '' }
  ]);
  assert.deepEqual(env.ok('buscarCodigos', {}, env.asis), []);
  assert.equal(env.falla('buscarCodigos', { codigos: Array.from({ length: 501 }, (_, i) => 'X' + i) }, env.asis), 'VALIDATION');
});

test('lo que no se puede guardar dice por qué y no deja nada a medias', () => {
  const env = bodega(), error = (d) => { const r = env.api('guardarConteo', d, env.asis); assert.equal(r.code, 'VALIDATION', JSON.stringify(d).slice(0, 80)); return r.error; };
  assert.match(error({}), /Esa bodega no existe/);
  assert.match(error({ bodega_id: '__proto__', codigos: [imei(1)] }), /Esa bodega no existe/);
  assert.equal(error({ bodega_id: 'BO-000001', codigos: [] }), 'Todavía no ha contado ningún equipo de BODEGA UNO.');
  assert.match(error({ bodega_id: 'BO-000001', codigos: Array.from({ length: 5001 }, (_, i) => 'X' + i) }), /demasiados equipos para un solo conteo/);
  assert.match(error({ bodega_id: 'BO-000001', codigos: Array.from({ length: 1999 }, (_, i) => 'CODIGO' + i) }), /Hay demasiadas diferencias \(2005\)\. Revise que haya elegido la bodega correcta/);
  assert.deepEqual([env.filas('conteos').length, env.filas('notificaciones').length], [0, 0]);
  // una bodega vacía se puede contar: "no hay nada" también es un resultado
  assert.deepEqual([env.contar([], { bodega_id: 'BO-000002', estaban: [] })].map((r) => [r.habia, r.contados, r.faltaron]), [[0, 0, 0]]);
  assert.match(env.filas('notificaciones').pop().mensaje, /contó BODEGA DOS\. Debía haber 0$/);
  // la eliminaron mientras se contaba
  env.ok('eliminarBodega', { id: 'BO-000002' });
  assert.match(error({ bodega_id: 'BO-000002', codigos: [imei(1)] }), /está eliminada/);
});

test('300 equipos, uno repetido en dos fichas y la copia para Excel', () => {
  const env = base([]);
  env.sembrar('equipos', Array.from({ length: 300 }, (_, i) => ({ id: 'EQ-' + String(i + 1).padStart(6, '0'), imei: String(350000000000000 + i), producto_id: 'PR-000001', bodega_id: 'BO-000001', estado: 'disponible' })));
  env.sembrar('equipos', [{ id: 'EQ-000900', imei: '350000000000007', producto_id: 'PR-000001', bodega_id: 'BO-000001', estado: 'vendido' }]); // de la carga inicial: vendido y vuelto a comprar
  const ids = env.filas('equipos').map((e) => e.id), codigos = Array.from({ length: 299 }, (_, i) => String(350000000000000 + i));
  const r = env.ok('guardarConteo', { bodega_id: 'BO-000001', codigos, estaban: ids, inicio: INICIO }, env.asis);
  assert.deepEqual([r.habia, r.contados, r.faltaron, r.sobraron], [300, 299, 1, 0]);
  const hoja = env.ok('exportarTodo', {}).hojas.find((h) => h.nombre === 'Conteos de bodega');
  assert.ok(hoja, 'sale en la copia completa');
  assert.ok(['Bodega', 'Debía haber', 'Contados', 'Faltaron', 'Sobraron', 'Faltantes', 'Sobrantes'].every((t) => hoja.encabezados.includes(t)), hoja.encabezados.join());
});
