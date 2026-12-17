'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearEntorno } = require('./harness');

function sembrarInventario(env) {
  env.sembrar('bodegas', [
    { id: 'B01', nombre: 'BODEGA IMAX', tipo: 'propia', tercero_id: '', activa: true },
    { id: 'B02', nombre: 'BODEGA UNICENTRO', tipo: 'propia', tercero_id: '', activa: true }
  ]);
  env.sembrar('terceros', [
    { id: 'T001', nombre: 'SOCIO DEMO', tipo: 'cliente,socio', nivel_precio: 'SOCIO', activo: true },
    { id: 'T002', nombre: 'CLIENTE DEMO', tipo: 'cliente', nivel_precio: 'A', activo: true },
    { id: 'T046', nombre: 'PROVEEDOR DJI', tipo: 'proveedor', nivel_precio: '', activo: true }
  ]);
  env.sembrar('productos', [{ id: 'PR-000001', categoria: 'iPhone', modelo: 'IPHONE 17 PRO MAX', capacidad: '256GB', color: 'NARANJA', sku_texto: 'IPHONE 17 PRO MAX 256GB NARANJA' }]);
  env.sembrar('equipos', [
    { id: 'EQ-000001', imei: 356000000000001, producto_id: 'PR-000001', procedencia: 'NUEVO', fecha_ingreso: '2026-12-01', bodega_id: 'B01', estado: 'disponible', costo_cop: 5000000, costo_total: 5100000 },
    { id: 'EQ-000002', imei: '356000000000002', producto_id: 'PR-000001', procedencia: 'nuevo', fecha_ingreso: '2026-12-01', bodega_id: 'B02', estado: 'disponible', costo_cop: 5000000, costo_total: 5100000 }
  ]);
}

test('setup es idempotente y siembra parametros y usuarios', () => {
  const env = crearEntorno();
  const inf1 = env.ctx.setup();
  assert.ok(inf1.some((l) => /equipos: creada/.test(l)));
  assert.deepEqual(env.hoja('equipos').datos[0].slice(-3).join(), 'imei2,eid,upc');
  assert.deepEqual(env.hoja('notificaciones').datos[0].slice(-1), ['enviada']);
  assert.deepEqual(env.hoja('ventas').datos[0].slice(-3), ['numero', 'observacion', 'origen_migracion']);
  assert.equal(env.libro.getSheets().length, 25);
  const p1 = env.filas('parametros');
  assert.equal(env.filas('usuarios').length, 3);
  assert.ok(p1.find((p) => p.clave === 'contador_EQ'));
  assert.equal(p1.find((p) => p.clave === 'semaforo_credito_rojo').valor, 30);

  env.fijarParametro('tasa_usdt_hoy', 3999);
  const bit = env.hoja('bitacora');
  bit.datos[0][8] = ''; // se "pierde" ip_aprox
  const inf2 = env.ctx.setup();
  assert.equal(env.libro.getSheets().length, 25);
  assert.equal(env.filas('parametros').length, p1.length);
  assert.equal(env.filas('usuarios').length, 3);
  assert.equal(env.filas('parametros').find((p) => p.clave === 'tasa_usdt_hoy').valor, 3999);
  assert.equal(bit.datos[0][8], 'ip_aprox');
  assert.ok(inf2.some((l) => /bitacora: se agregaron al final ip_aprox/.test(l)));
  env.ctx.setup();
  assert.equal(bit.datos[0].filter((h) => h === 'ip_aprox').length, 1);
});

test('instalarActivadores no duplica', () => {
  const env = crearEntorno();
  env.ctx.setup();
  env.ctx.instalarActivadores();
  env.ctx.instalarActivadores();
  assert.equal(env.activadores.length, 3);
  assert.equal(env.activadores.find((t) => t.fn === 'actualizarTasa').cfg.everyMinutes, 15);
  assert.equal(env.activadores.find((t) => t.fn === 'enviarCorreoAvisos').cfg.everyMinutes, 15);
  assert.equal(env.activadores.find((t) => t.fn === 'respaldoDiario').cfg.atHour, 2);
});

test('login válido, token inválido, correo no autorizado y sesión', () => {
  const env = crearEntorno();
  env.ctx.setup();
  env.token('t1', 'imaxxcell880@gmail.com');
  assert.equal(env.api('login', { idToken: 't1' }).ok, false, 'sin oauth_client_id no entra');
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');

  let r = env.api('login', { idToken: 't1' });
  assert.equal(r.ok, true);
  assert.equal(r.data.rol, 'admin');
  assert.equal(r.data.nombre, 'Administrador');
  assert.ok(r.data.session);
  assert.ok(env.fetches[0].startsWith('https://oauth2.googleapis.com/tokeninfo?id_token='));
  const ping = env.api('ping', {}, r.data.session);
  assert.equal(ping.data.email, 'imaxxcell880@gmail.com');

  assert.deepEqual([env.api('login', { idToken: 'no-existe' }).code], ['AUTH']);
  env.token('t-aud', 'imaxxcell880@gmail.com', { aud: 'OTRO' });
  assert.equal(env.api('login', { idToken: 't-aud' }).code, 'AUTH');
  env.token('t-iss', 'imaxxcell880@gmail.com', { iss: 'evil.com' });
  assert.equal(env.api('login', { idToken: 't-iss' }).code, 'AUTH');
  env.token('t-exp', 'imaxxcell880@gmail.com', { exp: String(Math.floor(Date.now() / 1000) - 10) });
  assert.equal(env.api('login', { idToken: 't-exp' }).code, 'AUTH');
  env.token('t-ver', 'imaxxcell880@gmail.com', { email_verified: 'false' });
  assert.equal(env.api('login', { idToken: 't-ver' }).code, 'AUTH');

  env.token('t-x', 'intruso@gmail.com');
  r = env.api('login', { idToken: 't-x' });
  assert.equal(r.code, 'AUTH');
  assert.match(r.error, /no está autorizado/);
  assert.ok(env.filas('bitacora').some((b) => b.accion === 'login_fallido' && b.usuario === 'intruso@gmail.com'));

  assert.equal(env.api('ping', {}, 'falsa').code, 'AUTH');
  const u = env.hoja('usuarios');
  const fila = u.datos.findIndex((x) => x[0] === 'cfcordoba15@gmail.com');
  env.token('t-asis', 'cfcordoba15@gmail.com');
  const s = env.api('login', { idToken: 't-asis' }).data.session;
  assert.equal(env.api('ping', {}, s).ok, true);
  u.datos[fila][3] = false;
  assert.equal(env.api('ping', {}, s).code, 'AUTH', 'desactivar corta la sesión');
  assert.equal(env.api('login', { idToken: 't-asis' }).code, 'AUTH');
});

test('el asistente no recibe costos en listarEquipos, buscarImei ni getInicio', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  const adm = env.api('listarEquipos', {}, env.admin);
  assert.equal(adm.data.length, 2);
  assert.equal(adm.data[0].costo_total, 5100000);
  assert.equal(adm.data[0].imei, '356000000000001');
  assert.equal(adm.data[0].bodega, 'BODEGA IMAX');
  assert.equal(adm.data[0].producto, 'IPHONE 17 PRO MAX 256GB NARANJA');

  const as = env.api('listarEquipos', {}, env.asis);
  assert.equal(as.data.length, 2);
  for (const e of as.data) assert.equal(JSON.stringify(e).includes('costo'), false);
  assert.equal(env.api('listarEquipos', { bodega_id: 'B02' }, env.asis).data.length, 1);
  assert.equal(env.api('listarEquipos', { texto: 'unicentro' }, env.asis).data.length, 1);

  const b1 = env.api('buscarImei', { imei: '356000000000001' }, env.asis);
  assert.equal(b1.data.id, 'EQ-000001');
  assert.equal(JSON.stringify(b1.data).includes('costo'), false);
  assert.ok(Array.isArray(b1.data.movimientos));
  assert.equal(env.api('buscarImei', { imei: '356000000000001' }, env.admin).data.costo_total, 5100000);
  assert.equal(env.api('buscarImei', { imei: '999999999999999' }, env.asis).data, null);

  const ini = env.api('getInicio', {}, env.asis);
  assert.equal(JSON.stringify(ini.data).includes('costo'), false);
  const iniA = env.api('getInicio', {}, env.admin);
  assert.equal(iniA.data.kpis[0].valor, 10200000);
  assert.equal(iniA.data.porBodega.find((b) => b.bodega_id === 'B01').costo, 5100000);
});

test('recibirEquipo: alta, IMEI repetido => CONFLICT, costo solo admin', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  let r = env.api('recibirEquipo', { imei: '356 0000 0000 0001', producto_texto: 'iPhone 17', procedencia: 'nuevo', bodega_id: 'B02' }, env.asis);
  assert.deepEqual([r.ok, r.code], [false, 'CONFLICT']);
  assert.equal(r.error, 'El IMEI 356000000000001 ya está registrado (BODEGA IMAX).');

  const base = { imei: '356000000000099', producto_texto: 'iPhone 16', capacidad: '128GB', color: 'Negro', procedencia: 'usado', bateria_pct: 88, bodega_id: 'B01' };
  assert.equal(env.api('recibirEquipo', Object.assign({}, base, { costo_cop: 100 }), env.asis).code, 'FORBIDDEN');

  r = env.api('recibirEquipo', base, env.asis);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.bodega, 'BODEGA IMAX');
  assert.equal(r.data.estado, 'disponible');
  assert.equal('costo_total' in r.data, false);
  assert.equal(r.data.id, 'EQ-000003', 'continúa después de los ids existentes');

  r = env.api('recibirEquipo', Object.assign({}, base, { imei: '356000000000100', costo_cop: 2500000 }), env.admin);
  assert.equal(r.data.costo_total, 2500000);
  assert.equal(env.filas('productos').length, 2, 'reutiliza el producto creado antes');
  assert.equal(env.filas('movimientos_inventario').filter((m) => m.tipo === 'ingreso').length, 2);
  assert.equal(env.filas('notificaciones').length, 3, 'solo la recepción del asistente genera avisos (uno por admin + copia invisible)');

  assert.equal(env.api('recibirEquipo', { imei: '356000000000100', producto_texto: 'x', procedencia: 'nuevo', bodega_id: 'B01' }, env.admin).code, 'CONFLICT');
  assert.equal(env.api('recibirEquipo', { imei: '35', producto_texto: 'x', procedencia: 'nuevo', bodega_id: 'B01' }, env.admin).code, 'VALIDATION');
  assert.equal(env.api('recibirEquipo', { imei: '356000000000101', producto_texto: 'x', procedencia: 'nuevo', bodega_id: 'NOEXISTE' }, env.admin).code, 'VALIDATION');
});

test('trasladar por asistente: bitácora, aviso visible al admin e invisible al asistente', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  const r = env.api('trasladarEquipo', { imei: '356000000000001', bodega_destino: 'B02' }, env.asis);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.bodega, 'BODEGA UNICENTRO');
  assert.equal('costo_total' in r.data, false);
  assert.equal(env.filas('equipos').find((e) => e.id === 'EQ-000001').bodega_id, 'B02');
  const mov = env.filas('movimientos_inventario').find((m) => m.tipo === 'traslado');
  assert.deepEqual([mov.bodega_origen, mov.bodega_destino, mov.usuario], ['B01', 'B02', 'cfcordoba15@gmail.com']);

  const bit = env.filas('bitacora').find((b) => b.accion === 'trasladarEquipo');
  assert.equal(bit.usuario, 'cfcordoba15@gmail.com');
  assert.equal(JSON.parse(bit.antes_json).bodega_id, 'B01');
  assert.equal(JSON.parse(bit.despues_json).bodega_id, 'B02');

  const notis = env.filas('notificaciones');
  const paraAdmin = notis.filter((n) => n.para === 'imaxxcell880@gmail.com');
  const paraAsis = notis.filter((n) => n.para === 'cfcordoba15@gmail.com');
  assert.deepEqual(paraAdmin.map((n) => [n.visible, n.leida]), [[true, false]]);
  assert.deepEqual(paraAsis.map((n) => [n.visible, n.enviada]), [[false, true]]);
  const paraAdmin2 = notis.filter((n) => n.para === 'davidpar146@gmail.com');
  assert.deepEqual(paraAdmin2.map((n) => [n.visible, n.leida]), [[true, false]], 'el segundo admin también recibe el aviso');

  const campana = env.api('getNotificaciones', {}, env.admin);
  assert.equal(campana.data.length, 1);
  assert.match(campana.data[0].mensaje, /trasladó .* de BODEGA IMAX a BODEGA UNICENTRO/);
  assert.equal(env.ctx.enviarCorreoAvisos(), 2);
  assert.deepEqual(env.correos.map((c) => c.to).sort(), ['davidpar146@gmail.com', 'imaxxcell880@gmail.com']);
  assert.equal(env.ctx.enviarCorreoAvisos(), 0, 'no reenvía');
  assert.equal(env.api('marcarLeidas', { ids: [campana.data[0].id] }, env.admin).ok, true);
  assert.equal(env.api('getNotificaciones', {}, env.admin).data[0].leida, true);

  const antes = env.filas('notificaciones').length;
  assert.equal(env.api('trasladarEquipo', { imei: '356000000000001', bodega_destino: 'B01' }, env.admin).ok, true);
  assert.equal(env.filas('notificaciones').length, antes, 'el admin no genera avisos');
  assert.equal(env.api('trasladarEquipo', { imei: '356000000000001', bodega_destino: 'B01' }, env.admin).code, 'VALIDATION');

  const bl = env.api('getBitacora', { usuario: 'cfcordoba15@gmail.com' }, env.admin);
  assert.ok(bl.data.some((x) => x.accion === 'trasladarEquipo' && /bodega_id: B01 → B02/.test(x.detalle)));
});

test('bodegas: crear, eliminar con equipos => CONFLICT, eliminar vacía', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  let r = env.api('eliminarBodega', { id: 'B01' }, env.admin);
  assert.deepEqual([r.ok, r.code], [false, 'CONFLICT']);
  assert.match(r.error, /tiene 1 equipo/);

  r = env.api('crearBodega', { nombre: 'Bodega Cali', tipo: 'propia' }, env.admin);
  assert.equal(r.data.id, 'BO-000001');
  assert.equal(env.api('crearBodega', { nombre: 'BODEGA CALI', tipo: 'propia' }, env.admin).code, 'CONFLICT');
  assert.equal(env.api('crearBodega', { nombre: 'Consig X', tipo: 'consignacion' }, env.admin).code, 'VALIDATION');
  assert.equal(env.api('crearBodega', { nombre: 'Consig SOCIO DEMO', tipo: 'consignación', tercero_id: 'T001' }, env.admin).data.tipo, 'consignacion');

  assert.equal(env.api('eliminarBodega', { id: 'BO-000001' }, env.admin).ok, true);
  assert.equal(env.filas('bodegas').find((x) => x.id === 'BO-000001').activa, false, 'se marca inactiva, no se borra');
  const lista = env.api('listarBodegas', {}, env.asis).data;
  assert.equal(lista.some((x) => x.id === 'BO-000001'), false);
  assert.equal(lista.find((x) => x.id === 'B01').unidades, 1);
  assert.ok(env.filas('bitacora').some((x) => x.accion === 'eliminarBodega'));
});

test('acciones de admin llamadas por el asistente => FORBIDDEN', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  for (const a of ['crearBodega', 'eliminarBodega', 'getNotificaciones', 'marcarLeidas', 'getBitacora']) {
    const r = env.api(a, { nombre: 'X', id: 'B02', ids: ['NO-1'] }, env.asis);
    assert.deepEqual([a, r.ok, r.code], [a, false, 'FORBIDDEN']);
  }
  assert.equal(env.filas('bodegas').length, 2);
  assert.equal(env.api('accionInventada', {}, env.admin).code, 'VALIDATION');
});

test('semáforos de crédito y consignación en los límites', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  env.reloj('2026-12-16T10:00:00-05:00');
  const v = (id, fecha, numero) => ({ id, fecha, cliente_id: 'T002', tipo: 'credito', total_cop: 1000000, saldo: 600000, estado: 'abierta', numero });
  env.sembrar('ventas', [
    v('VE-1', '2026-12-02', '1'), // 14 días
    v('VE-2', '2026-12-01', '2'), // 15
    v('VE-3', '2026-11-17', '3'), // 29
    v('VE-4', '2026-11-16', '4'), // 30
    v('VE-5', '', '555B'), // sin fecha
    Object.assign(v('VE-6', '2026-01-01', '6'), { saldo: 0, estado: 'pagada' }),
    Object.assign(v('VE-7', '2026-12-10', '7'), { cliente_id: 'T001' })
  ]);
  const cart = env.api('getCartera', {}, env.asis).data;
  const gean = cart.find((c) => c.tercero_id === 'T002');
  const sem = Object.fromEntries(gean.facturas.map((f) => [f.numero, [f.dias, f.semaforo]]));
  assert.deepEqual(sem['1'], [14, 'verde']);
  assert.deepEqual(sem['2'], [15, 'amarillo']);
  assert.deepEqual(sem['3'], [29, 'amarillo']);
  assert.deepEqual(sem['4'], [30, 'rojo']);
  assert.deepEqual(sem['555B'], [null, 'amarillo']);
  assert.equal(gean.facturas.find((f) => f.numero === '555B').observacion, 'fecha por confirmar');
  assert.equal(gean.facturas.length, 5, 'no incluye la pagada');
  assert.deepEqual([gean.saldo, gean.semaforo, gean.dias], [3000000, 'rojo', 30]);
  assert.equal(gean.facturas[0].abonado, 400000);
  assert.equal(cart[0].tercero_id, 'T002', 'rojo primero');
  assert.equal(cart.find((c) => c.tercero_id === 'T001').semaforo, 'verde');

  env.fijarParametro('semaforo_credito_rojo', 40);
  const g2 = env.api('getCartera', {}, env.admin).data.find((c) => c.tercero_id === 'T002');
  assert.equal(g2.facturas.find((f) => f.numero === '4').semaforo, 'amarillo', 'umbral leído de parametros');
  env.fijarParametro('semaforo_credito_rojo', 30);

  env.sembrar('equipos', [
    { id: 'EQ-000010', imei: '111111111111111', producto_id: 'PR-000001', bodega_id: 'B01', estado: 'consignado' },
    { id: 'EQ-000011', imei: '111111111111112', producto_id: 'PR-000001', bodega_id: 'B01', estado: 'consignado' },
    { id: 'EQ-000012', imei: '111111111111113', producto_id: 'PR-000001', bodega_id: 'B01', estado: 'consignado' }
  ]);
  env.sembrar('ventas', [{ id: 'VE-20', fecha: '2026-12-15', cliente_id: 'T001', tipo: 'consignacion', total_cop: 4000000, saldo: 1000000, estado: 'abierta' }]);
  env.sembrar('consignaciones', [
    { id: 'CO-1', fecha_entrega: '2026-12-16', tercero_id: 'T001', equipo_id: 'EQ-000010', precio_pactado: 4000000, estado: 'en_consignacion' },
    { id: 'CO-2', fecha_entrega: '2026-12-15', tercero_id: 'T001', equipo_id: 'EQ-000011', precio_pactado: 4000000, estado: 'en_consignación', venta_id: 'VE-20' },
    { id: 'CO-3', fecha_entrega: '2026-12-14', tercero_id: 'T001', equipo_id: 'EQ-000012', precio_pactado: 4000000, estado: 'en_consignacion', abonado_migrado: 500000 },
    { id: 'CO-4', fecha_entrega: '2026-12-01', tercero_id: 'T001', equipo_id: 'EQ-000012', precio_pactado: 4000000, estado: 'devuelto' }
  ]);
  const con = env.api('getConsignaciones', {}, env.asis).data;
  const cs = Object.fromEntries(con.map((c) => [c.id, c]));
  assert.equal(con.length, 3);
  assert.deepEqual([cs['CO-1'].dias, cs['CO-1'].semaforo], [0, 'verde']);
  assert.deepEqual([cs['CO-2'].dias, cs['CO-2'].semaforo], [1, 'amarillo']);
  assert.deepEqual([cs['CO-3'].dias, cs['CO-3'].semaforo], [2, 'rojo']);
  assert.deepEqual([cs['CO-2'].abonado, cs['CO-2'].saldo], [3000000, 1000000]);
  assert.deepEqual([cs['CO-3'].abonado, cs['CO-3'].saldo], [500000, 3500000]);
  assert.equal(cs['CO-1'].imei, '111111111111111');
  assert.equal(cs['CO-1'].tercero, 'SOCIO DEMO');
  assert.equal(env.api('getCartera', {}, env.admin).data.find((c) => c.tercero_id === 'T001').saldo, 600000, 'la venta de consignación no va a cartera');

  const ini = env.api('getInicio', {}, env.admin).data;
  assert.ok(ini.alertas.some((a) => a.nivel === 'rojo' && /CLIENTE DEMO debe \$3\.000\.000/.test(a.texto)));
  assert.ok(ini.alertas.some((a) => /Consignación vencida/.test(a.texto)));
  const iniAs = env.api('getInicio', {}, env.asis).data;
  assert.equal(iniAs.alertas.some((a) => /\$/.test(a.texto)), false, 'el asistente no ve montos en alertas');
  assert.equal(iniAs.kpis.some((k) => k.formato === 'cop'), false);
});

test('fechas como objeto Date en la hoja se leen como ISO', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  env.reloj('2026-12-16T10:00:00-05:00');
  env.sembrar('ventas', [{ id: 'VE-1', fecha: new Date('2026-11-16T05:00:00Z'), cliente_id: 'T002', tipo: 'credito', total_cop: 10, saldo: 10, estado: 'abierta', numero: 9 }]);
  const f = env.api('getCartera', {}, env.admin).data[0].facturas[0];
  assert.deepEqual([f.fecha, f.semaforo, f.numero], ['2026-11-16', 'rojo', '9']);
});

test('respaldo diario con retención 30 diarias + 12 mensuales', () => {
  const env = crearEntorno().preparar();
  env.reloj('2026-12-16T02:00:00-05:00');
  const carpeta = env.ctx.DriveApp.createFolder('JOTA_RESPALDOS');
  for (let d = new Date(Date.UTC(2025, 0, 1)); d < new Date(Date.UTC(2026, 11, 16)); d = new Date(d.getTime() + 86400000)) {
    env.archivoDB.makeCopy('JOTA_DB_' + d.toISOString().slice(0, 10), carpeta);
  }
  carpeta.archivos.push({ nombre: 'otro archivo', getName() { return this.nombre; }, isTrashed: () => false, setTrashed() { throw new Error('no debe tocarse'); } });
  env.ctx.respaldoDiario();
  const vivos = carpeta.archivos.filter((a) => !a.isTrashed() && /^JOTA_DB_/.test(a.getName())).map((a) => a.getName());
  assert.ok(vivos.includes('JOTA_DB_2026-12-16'));
  assert.equal(vivos.filter((n) => n >= 'JOTA_DB_2026-11-17').length, 30);
  assert.equal(vivos.filter((n) => n.endsWith('-01')).length, 12);
  assert.equal(vivos.length, 30 + 11, '30 diarias + 11 mensuales fuera de esos 30 días');
  assert.ok(vivos.includes('JOTA_DB_2026-01-01'));
  assert.equal(vivos.includes('JOTA_DB_2025-12-01'), false);
  env.ctx.respaldoDiario();
  assert.equal(carpeta.archivos.filter((a) => a.getName() === 'JOTA_DB_2026-12-16').length, 1, 'no duplica el mismo día');
});

test('doGet responde y JSON inválido da VALIDATION', () => {
  const env = crearEntorno();
  env.ctx.setup();
  assert.equal(JSON.parse(env.ctx.doGet().getContent()).ok, true);
  const r = JSON.parse(env.ctx.doPost({ postData: { contents: '{mal' } }).getContent());
  assert.deepEqual([r.ok, r.code], [false, 'VALIDATION']);
  assert.equal(env.api('ping', {}, undefined).code, 'AUTH');
});

test('login: el oauth_client_id pegado con espacios, comillas o invisibles igual funciona', () => {
  const env = crearEntorno().preparar();
  env.fijarParametro('oauth_client_id', '\u200b "  123-CLIENTETEST.apps.googleusercontent.com " \u00a0');
  env.token('tok-x', 'imaxxcell880@gmail.com', { aud: '123-clientetest.apps.googleusercontent.com' });
  // el aud real de Google viene en minúsculas; la hoja se compara en minúsculas
  const r = env.api('login', { idToken: 'tok-x' });
  assert.equal(r.ok, true, JSON.stringify(r));
  env.fijarParametro('oauth_client_id', '999-otro.apps.googleusercontent.com');
  const m = env.api('login', { idToken: 'tok-x' });
  assert.equal(m.code, 'AUTH');
  assert.match(m.error, /La app usa el ID 123-clientetes.*la hoja .* tiene 999-otro\.apps/);
  env.fijarParametro('oauth_client_id', 'algo raro');
  assert.match(env.api('login', { idToken: 'tok-x' }).error, /no parece un ID de cliente/);
});

const BINANCE = 'https://p2p.binance.com/';
const GECKO = 'https://api.coingecko.com/';
const anuncios = (precios) => ({ code: 200, body: { code: '000000', success: true, data: precios.map((p) => ({ adv: { price: String(p) } })) } });

test('tasa: Binance P2P (mediana de 5), historial por hora, vigente en Inicio', () => {
  const env = crearEntorno().preparar();
  env.reloj('2026-12-17T10:05:00-05:00');
  let cuerpo = null;
  env.web[BINANCE] = (url, opts) => { cuerpo = JSON.parse(opts.payload); return anuncios([3449.5, 3452, 3452.89, 3452.9, 3453, 3460, 3999]); };
  const t = env.ctx.actualizarTasa();
  assert.equal(t.valor, 3452.89);
  assert.equal(t.fuente, 'Binance P2P');
  assert.deepEqual([cuerpo.asset, cuerpo.fiat, cuerpo.tradeType, cuerpo.transAmount], ['USDT', 'COP', 'BUY', '5000000']);
  const r = env.api('getTasa', {}, env.asis);
  assert.equal(r.ok, true);
  assert.equal(r.data.valor, 3452.89);
  assert.equal(r.data.desactualizada, false);
  assert.equal(env.filas('tasas_dia').length, 1);
  env.reloj('2026-12-17T10:20:00-05:00');
  env.web[BINANCE] = anuncios([3460, 3461, 3462, 3463, 3464]);
  env.ctx.actualizarTasa();
  assert.equal(env.filas('tasas_dia').length, 1, 'una fila por hora');
  env.reloj('2026-12-17T11:01:00-05:00');
  env.ctx.actualizarTasa();
  assert.equal(env.filas('tasas_dia').length, 2);
  const ini = env.api('getInicio', {}, env.admin).data;
  assert.equal(ini.tasa.valor, 3462);
  assert.equal(ini.kpis.find((k) => k.label === 'Tasa USDT hoy').valor, 3462);
  assert.equal(env.filas('parametros').find((p) => p.clave === 'tasa_usdt_hoy').valor, 3462);
});

test('tasa: si Binance falla usa CoinGecko; si todo falla queda la anterior y avisa', () => {
  const env = crearEntorno().preparar();
  env.reloj('2026-12-17T10:00:00-05:00');
  env.web[BINANCE] = { code: 451, body: 'restricted' };
  env.web[GECKO] = { code: 200, body: { tether: { cop: 3469.96 } } };
  assert.equal(env.ctx.actualizarTasa().fuente, 'CoinGecko');
  env.web[GECKO] = { code: 500, body: 'x' };
  env.reloj('2026-12-17T12:00:00-05:00');
  assert.equal(env.ctx.actualizarTasa(), null);
  const ini = env.api('getInicio', {}, env.admin).data;
  assert.equal(ini.tasa.valor, 3469.96);
  assert.equal(ini.tasa.desactualizada, true);
  assert.ok(ini.alertas.some((a) => /no se ha podido actualizar/.test(a.texto)));
  // valores absurdos se descartan
  env.web[BINANCE] = anuncios([1, 2, 99999]);
  assert.equal(env.ctx.actualizarTasa(), null);
});

test('tasa manual: solo admin, vale hasta las 23:59 y luego vuelve la automática', () => {
  const env = crearEntorno().preparar();
  env.reloj('2026-12-17T09:00:00-05:00');
  env.web[BINANCE] = anuncios([3450, 3451, 3452, 3453, 3454]);
  env.ctx.actualizarTasa();
  assert.equal(env.api('fijarTasaManual', { valor: 3500 }, env.asis).code, 'FORBIDDEN');
  assert.equal(env.api('fijarTasaManual', { valor: 35 }, env.admin).code, 'VALIDATION');
  const m = env.api('fijarTasaManual', { valor: 3500 }, env.admin);
  assert.equal(m.ok, true, JSON.stringify(m));
  assert.deepEqual([m.data.valor, m.data.manual, m.data.vence], [3500, true, '2026-12-17 23:59']);
  env.reloj('2026-12-17T09:30:00-05:00');
  env.ctx.actualizarTasa();
  assert.equal(env.api('getTasa', {}, env.admin).data.valor, 3500, 'la automática no pisa la manual');
  assert.ok(env.filas('bitacora').some((b) => b.accion === 'fijarTasaManual'));
  env.reloj('2026-12-18T00:05:00-05:00');
  env.ctx.actualizarTasa();
  const d = env.api('getTasa', {}, env.admin).data;
  assert.deepEqual([d.valor, d.manual], [3452, false]);
  env.reloj('2026-12-18T08:00:00-05:00');
  env.api('fijarTasaManual', { valor: 3600 }, env.admin);
  const q = env.api('quitarTasaManual', {}, env.admin);
  assert.deepEqual([q.data.manual, q.data.valor], [false, 3452]);
  assert.equal(env.api('quitarTasaManual', {}, env.admin).code, 'VALIDATION');
});

test('trasladarEquipos: masivo todo o nada, un aviso, ids seguidos y una sola escritura de movimientos', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  env.sembrar('equipos', [
    { id: 'EQ-000003', imei: '356000000000003', producto_id: 'PR-000001', procedencia: 'usado', fecha_ingreso: '2026-12-02', bodega_id: 'B01', estado: 'reparacion', costo_total: 3000000 },
    { id: 'EQ-000004', imei: '356000000000004', producto_id: 'PR-000001', procedencia: 'usado', fecha_ingreso: '2026-12-02', bodega_id: 'B01', estado: 'vendido', costo_total: 3000000 }
  ]);
  // con un problema no mueve nada
  const mal = env.api('trasladarEquipos', { imeis: ['356000000000001', '356000000000004', '999'], bodega_destino: 'B02' }, env.asis);
  assert.equal(mal.code, 'VALIDATION');
  assert.match(mal.error, /356000000000004: está "vendido".*999: no existe/);
  assert.equal(env.filas('equipos').find((e) => e.id === 'EQ-000001').bodega_id, 'B01');
  assert.equal(env.filas('movimientos_inventario').length, 0);
  assert.equal(env.api('trasladarEquipos', { imeis: ['356000000000002'], bodega_destino: 'B02' }, env.admin).code, 'VALIDATION', 'ya está en destino');
  assert.equal(env.api('trasladarEquipos', { imeis: [], bodega_destino: 'B02' }, env.admin).code, 'VALIDATION');

  const escAntes = env.hoja('movimientos_inventario').escrituras;
  const r = env.api('trasladarEquipos', { imeis: ['356000000000001', ' 356000000000003 ', '356000000000001'], bodega_destino: 'B02' }, env.asis);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.cantidad, 2, 'quita repetidos');
  assert.equal(r.data.destino, 'BODEGA UNICENTRO');
  assert.equal('costo_total' in r.data.equipos[0], false, 'asistente sin costo');
  assert.equal(r.data.equipos[0].categoria, 'iPhone');
  assert.equal(env.hoja('movimientos_inventario').escrituras - escAntes, 1, 'una sola escritura');
  const movs = env.filas('movimientos_inventario');
  assert.deepEqual(movs.map((m) => m.id), ['MI-000001', 'MI-000002']);
  assert.ok(movs.every((m) => m.bodega_origen === 'B01' && m.bodega_destino === 'B02' && m.tipo === 'traslado'));
  assert.equal(env.filas('parametros').find((p) => p.clave === 'contador_MI').valor, 2);
  assert.ok(env.filas('equipos').filter((e) => ['EQ-000001', 'EQ-000003'].includes(e.id)).every((e) => e.bodega_id === 'B02'));
  const bit = env.filas('bitacora').filter((b) => b.accion === 'trasladarEquipos');
  assert.equal(bit.length, 1);
  const avisos = env.filas('notificaciones').filter((n) => n.para === 'imaxxcell880@gmail.com');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].mensaje, /trasladó 2 equipos a BODEGA UNICENTRO \(2 de BODEGA IMAX\)/);
  // el siguiente id individual sigue después
  assert.equal(env.api('trasladarEquipo', { imei: '356000000000002', bodega_destino: 'B01' }, env.admin).ok, true);
  assert.equal(env.filas('movimientos_inventario').slice(-1)[0].id, 'MI-000003');
  // el historial del equipo muestra el traslado
  const ficha = env.api('buscarImei', { imei: '356000000000003' }, env.admin).data;
  assert.ok((ficha.movimientos || []).some((m) => m.tipo === 'traslado'));
});

test('listarEquipos trae categoría, modelo y capacidad para los resúmenes', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  const l = env.api('listarEquipos', {}, env.asis).data;
  assert.deepEqual([l[0].categoria, l[0].modelo, l[0].capacidad, l[0].color], ['iPhone', 'IPHONE 17 PRO MAX', '256GB', 'NARANJA']);
});

test('no hay funciones con el mismo nombre en dos lugares (en Apps Script la última pisa a la otra)', () => {
  const fs = require('node:fs'), path = require('node:path');
  const dir = path.join(__dirname, '..');
  const vistos = {}, repetidas = [];
  fs.readdirSync(dir).filter((f) => f.endsWith('.gs')).forEach((f) => {
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^function\s+([A-Za-z0-9_$]+)\s*\(/gm)) {
      if (vistos[m[1]]) repetidas.push(m[1] + ' (' + vistos[m[1]] + ' y ' + f + ')'); else vistos[m[1]] = f;
    }
  });
  assert.deepEqual(repetidas, []);
});

test('recibirLote: misma referencia, varios equipos con IMEI 1/2, serial, EID y UPC; todo o nada', () => {
  const env = crearEntorno().preparar();
  sembrarInventario(env);
  const cab = { producto_texto: 'iPhone 18 Pro Max', capacidad: '256GB', color: 'Glacier', procedencia: 'nuevo', bodega_id: 'B01' };
  const u1 = { imei: '350538379588796', imei2: '350538379657377', serie: 'FYWND4V2MP', eid: '89049032021008881300298011576222', upc: '195951409092' };
  const u2 = { imei: '350538379588804', imei2: '350538379657385', serie: 'FYWND4V2MQ', eid: '89049032021008881300298011576230', upc: '195951409092' };
  const u3 = { imei: '350538379588812', serie: 'FYWND4V2MR' };

  // repetido dentro del lote y con el inventario: no se guarda nada
  let r = env.api('recibirLote', Object.assign({}, cab, { unidades: [u1, Object.assign({}, u2, { imei2: u1.imei2 })] }), env.asis);
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /^No se recibió nada\. Revise: Equipo 2 .*repetido en el lote \(equipo 1\)/);
  r = env.api('recibirLote', Object.assign({}, cab, { unidades: [u1, { imei: '356000000000001' }] }), env.asis);
  assert.equal(r.code, 'CONFLICT');
  assert.match(r.error, /Equipo 2: El IMEI 356000000000001 ya está registrado \(BODEGA IMAX\)/);
  r = env.api('recibirLote', Object.assign({}, cab, { unidades: [{ imei: '35', eid: '123' }] }), env.asis);
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /EID debe tener 32 dígitos/);
  assert.equal(env.filas('equipos').length, 2, 'nada guardado');
  assert.equal(env.api('recibirLote', Object.assign({}, cab, { costo_cop: 9, unidades: [u1] }), env.asis).code, 'FORBIDDEN');

  const escAntes = env.hoja('equipos').escrituras;
  r = env.api('recibirLote', Object.assign({}, cab, { bateria_pct: 100, unidades: [u1, u2, u3] }), env.asis);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.cantidad, 3);
  assert.equal(r.data.equipos.map((e) => e.id).join(), 'EQ-000003,EQ-000004,EQ-000005');
  assert.equal(r.data.equipos[0].imei2, u1.imei2);
  assert.equal(r.data.equipos[0].serie, 'FYWND4V2MP');
  assert.equal(r.data.equipos[0].eid, u1.eid);
  assert.equal(r.data.equipos[0].upc, '195951409092');
  assert.equal('costo_total' in r.data.equipos[0], false);
  assert.equal(env.hoja('equipos').escrituras - escAntes, 1, 'los 3 equipos en una sola escritura');
  assert.equal(env.filas('productos').length, 2, 'un solo producto para todo el lote');
  assert.equal(env.filas('movimientos_inventario').filter((m) => m.tipo === 'ingreso').length, 3);
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'recibirLote').length, 1);
  assert.match(env.filas('notificaciones')[0].mensaje, /recibió un lote de 3 .*BODEGA IMAX/);

  // se encuentra por IMEI 2 o por serial
  assert.equal(env.api('buscarImei', { imei: u2.imei2 }, env.asis).data.imei, u2.imei);
  assert.equal(env.api('buscarImei', { imei: 'fywnd4v2mr' }, env.asis).data.imei, u3.imei);
  // y no se puede volver a recibir por ninguno de sus códigos
  assert.equal(env.api('recibirEquipo', Object.assign({}, cab, { imei: '356000000000099', imei2: u1.imei }), env.admin).code, 'CONFLICT');
  r = env.api('recibirLote', Object.assign({}, cab, { costo_cop: 5200000, unidades: [{ serie: 'C02XYZ12AB' }] }), env.admin);
  assert.equal(r.data.equipos[0].imei, 'C02XYZ12AB', 'sin IMEI se usa el serial');
  assert.equal(r.data.equipos[0].costo_total, 5200000);
});
