'use strict';
/** Control: datos del negocio y logo, parámetros, usuarios y copia completa. Datos ficticios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN, ASISTENTE } = require('./base');

const ASIS = ASISTENTE.email, OTRO_ADMIN = base().filas('usuarios').find((u) => u.rol === 'admin' && u.email !== ADMIN.email).email;
const param = (env, clave) => env.filas('parametros').find((p) => p.clave === clave).valor;
const item = (r, clave) => r.grupos.flatMap((g) => g.items).find((i) => i.clave === clave);
/** Guarda reglas con todas las confirmaciones dadas. */
const guardar = (env, valores, extra) => env.ok('guardarParametros', Object.assign({ valores }, extra));
/** Respuesta completa de un intento que debe fallar: {code, error, campo}. */
const intento = (env, accion, data, sesion) => { const r = env.api(accion, data, sesion || env.admin); assert.equal(r.ok, false, `${accion} debía fallar`); return r; };
const ultima = (env) => { const b = env.filas('bitacora'); return b[b.length - 1]; };
/** Sesión nueva para un correo que ya esté en la lista de usuarios. */
function entrar(env, email) { env.token('t-' + email, email); return env.api('login', { idToken: 't-' + email }, ''); }

test('todo Control es solo del administrador; el asistente solo lee los datos del negocio para sus documentos', () => {
  const env = base();
  const todas = { getParametros: {}, guardarParametros: { valores: { plazo_credito: 20 } }, guardarEmpresa: { nombre: 'X' }, guardarLogo: { logo: '' }, listarUsuarios: {}, guardarUsuario: { email: ASIS, nombre: 'YO', rol: 'admin', activo: true }, exportarTodo: {} };
  assert.deepEqual(Object.keys(env.ctx.accionesControl_()).sort(), Object.keys(todas).sort());
  Object.entries(todas).forEach(([accion, data]) => {
    assert.equal(env.falla(accion, data, env.asis), 'FORBIDDEN', accion);
    assert.equal(env.falla(accion, data, 'sesion-inventada'), 'AUTH', accion);
  });
  assert.equal(env.filas('usuarios').find((u) => u.email === ASIS).rol, 'asistente', 'no pudo volverse administrador');
  assert.equal(param(env, 'plazo_credito'), 15);
  env.ok('guardarEmpresa', { nombre: 'NEGOCIO DE PRUEBA', telefono: '300 000 0000' });
  assert.equal(env.ok('getEmpresa', {}, env.asis).nombre, 'NEGOCIO DE PRUEBA');
});

// ---------- parámetros ----------

test('getParametros: valores como se leen en la app y nada que pueda dañar el sistema', () => {
  const env = base();
  env.fijarParametro('email_admin', ADMIN.email);
  const r = env.ok('getParametros');
  // 0.03 → 3 % al mes; 0.004 → 4 por cada $1.000; último usado 0 → la siguiente es la 1
  const ver = (k) => item(r, k).valor;
  assert.deepEqual(['plazo_credito', 'semaforo_credito_amarillo', 'semaforo_credito_rojo', 'semaforo_consig_amarillo', 'semaforo_consig_rojo', 'redondeo_precio', 'interes_mensual', 'gmf_4x1000', 'siguiente_factura', 'siguiente_consignacion', 'correo_avisos', 'tasa_monto_referencia', 'fecha_saldos_iniciales'].map(ver),
    [15, 15, 30, 1, 2, 10000, 3, 4, 1, 1, true, 5000000, '']);
  assert.equal(ver('email_admin'), ADMIN.email);
  assert.deepEqual([item(r, 'siguiente_factura').muestra, item(r, 'siguiente_consignacion').muestra], ['0001', 'C-0001']);
  assert.doesNotMatch(JSON.stringify(r), /oauth|clientetest|contador|version_esquema|empresa_logo|margen|proteccion/, 'ni la conexión con Google, ni contadores, ni márgenes (esos van en Ventas › Márgenes)');
  r.grupos.forEach((g) => { assert.ok(g.id && g.nombre); g.items.forEach((i) => { assert.ok(i.etiqueta && i.ayuda, i.clave); assert.ok(['numero', 'dinero', 'porcentaje', 'texto', 'lista', 'si_no', 'fecha'].includes(i.tipo), i.tipo); assert.notEqual(i.valor, undefined); }); });
});

test('guardarParametros: cada regla cambia lo que tiene que cambiar', () => {
  const env = base();
  const r = guardar(env, { plazo_credito: 20, interes_mensual: 3.5, gmf_4x1000: 5, redondeo_precio: '50000', correo_avisos: false, tasa_monto_referencia: 8000000 });
  assert.deepEqual(r.cambios.map((c) => [c.etiqueta, c.antes, c.ahora].join(' | ')), [
    'Plazo para pagar | 15 días | 20 días', 'Interés mensual del capital | 3 % al mes | 3,5 % al mes', '4x1000 | 4 por cada $1.000 | 5 por cada $1.000',
    'Redondear los precios a | $10.000 | $50.000', 'Enviar por correo lo que haga el asistente | Sí | No', 'Monto de referencia en Binance | $5.000.000 | $8.000.000'
  ]);
  assert.equal(item(r, 'plazo_credito').valor, 20, 'responde lo mismo que getParametros, ya con el cambio');
  // en la hoja: 3,5 % = 0.035 y 5 por mil = 0.005
  assert.deepEqual(['plazo_credito', 'interes_mensual', 'gmf_4x1000', 'redondeo_precio', 'correo_avisos', 'tasa_monto_referencia'].map((k) => param(env, k)), [20, 0.035, 0.005, 50000, false, 8000000]);
  // CLIENTE DOS no tiene plazo propio: 20-dic + 20 días = 9-ene. CLIENTE UNO sí (15): 4-ene
  assert.equal(env.venta('TE-000004', [['EQ-000001', 1100000]]).venta.vence, '2027-01-09');
  assert.equal(env.venta('TE-000001', [['EQ-000002', 2100000]]).venta.vence, '2027-01-04');
  // 1.051.000 redondeado hacia arriba a 50.000 = 1.100.000
  assert.equal(env.ctx.redondearPrecio_(1051000), 1100000);
  // salen 1.000.000 de Bancolombia: 5 por mil = 5.000
  env.lock((c) => c.registrarCaja_({ fecha: '2026-12-20', cuenta_id: env.cuenta('Bancolombia'), tipo: 'retiro', monto: -1000000 }, ADMIN));
  assert.equal(env.filas('movimientos_caja').find((m) => m.tipo === 'gmf').monto, -5000);
  // con el correo apagado, lo del asistente llega a la campana pero no sale ningún correo
  env.ok('trasladarEquipo', { imei: '350000000000003', bodega_destino: 'BO-000002' }, env.asis);
  assert.ok(env.ok('getNotificaciones').length > 0);
  env.ctx.enviarCorreoAvisos();
  assert.equal(env.correos.length, 0);
});

test('los cambios de parámetros quedan en la bitácora con nombres claros, y guardar lo mismo no escribe nada', () => {
  const env = base();
  env.fijarParametro('email_admin', ADMIN.email);
  guardar(env, { plazo_credito: 30, semaforo_credito_rojo: 45 });
  assert.equal(ultima(env).accion + '|' + ultima(env).usuario, 'guardarParametros|' + ADMIN.email);
  assert.equal(env.ok('getBitacora', { limite: 1 })[0].detalle, 'Plazo para pagar: 15 días → 30 días; Factura en rojo desde: 30 días → 45 días');
  const n = env.filas('bitacora').length;
  assert.deepEqual(guardar(env, { plazo_credito: 30, semaforo_credito_rojo: 45, email_admin: ADMIN.email.toUpperCase() }).cambios, []);
  assert.equal(env.filas('bitacora').length, n);
});

test('semáforos: amarillo antes que rojo, y la cartera cambia de color con las reglas nuevas', () => {
  const env = base();
  env.venta('TE-000001', [['EQ-000001', 1100000]], { fecha: '2026-11-30' }); // hace 20 días
  const color = () => env.ok('getCartera')[0].semaforo;
  assert.equal(color(), 'amarillo', '15 ≤ 20 < 30');
  guardar(env, { semaforo_credito_amarillo: 21, semaforo_credito_rojo: 40 });
  assert.equal(color(), 'verde', '20 < 21');
  guardar(env, { semaforo_credito_amarillo: 5, semaforo_credito_rojo: 20 });
  assert.equal(color(), 'rojo', '20 ≥ 20');
  // solo llega el amarillo: se compara con el rojo que ya está guardado (20)
  const e = intento(env, 'guardarParametros', { valores: { semaforo_credito_amarillo: 20 } });
  assert.deepEqual([e.code, e.error], ['VALIDATION', 'En las facturas, el amarillo (20 días) debe empezar antes que el rojo (20 días).']);
  assert.match(intento(env, 'guardarParametros', { valores: { semaforo_consig_amarillo: 3 } }).error, /consignación, el amarillo \(3 días\).*rojo \(2 días\)/);
  assert.equal(param(env, 'semaforo_credito_amarillo'), 5);
  // una hoja con los semáforos cruzados no impide cambiar otra regla
  env.fijarParametro('semaforo_credito_amarillo', 50);
  assert.equal(guardar(env, { plazo_credito: 18 }).cambios.length, 1);
});

test('parámetros: un dato malo no deja guardar ninguno y el mensaje dice cuál es', () => {
  const env = base();
  const malos = [
    [{ plazo_credito: 0 }, '"Plazo para pagar" debe estar entre 1 y 365 días.'],
    [{ plazo_credito: 366 }, '"Plazo para pagar" debe estar entre 1 y 365 días.'],
    [{ plazo_credito: 15.5 }, '"Plazo para pagar" debe ser un número entero.'],
    [{ plazo_credito: 'quince' }, '"Plazo para pagar" debe ser un número.'],
    [{ plazo_credito: '' }, 'Escriba "Plazo para pagar".'],
    [{ interes_mensual: 20.01 }, '"Interés mensual del capital" debe estar entre 0 y 20 % al mes.'],
    [{ interes_mensual: 4.125 }, '"Interés mensual del capital" debe ser un número con máximo 2 decimales.'],
    [{ gmf_4x1000: -1 }, '"4x1000" debe estar entre 0 y 10 por cada $1.000.'],
    [{ redondeo_precio: 7000 }, 'Elija una de las opciones de "Redondear los precios a".'],
    [{ tasa_monto_referencia: 50000 }, '"Monto de referencia en Binance" debe estar entre $100.000 y $200.000.000.'],
    [{ email_admin: 'jefe@gmail' }, 'Revise el correo "jefe@gmail": debe ser como nombre@gmail.com.'],
    [{ fecha_saldos_iniciales: '2026-12-21' }, 'La fecha de los saldos iniciales no puede ser futura.'],
    [{ fecha_saldos_iniciales: 'ayer' }, 'La fecha de los saldos iniciales no es válida.'],
    [{ fecha_saldos_iniciales: '2026-02-31' }, 'La fecha de los saldos iniciales no es válida.'],
    // antes cualquier texto apagaba los avisos sin decir nada
    [{ correo_avisos: 'tal vez' }, 'Elija sí o no en "Enviar por correo lo que haga el asistente".'],
    [{ correo_avisos: '' }, 'Elija sí o no en "Enviar por correo lo que haga el asistente".'],
    [{ correo_avisos: null }, 'Elija sí o no en "Enviar por correo lo que haga el asistente".']
  ];
  malos.forEach(([valores, mensaje]) => {
    const e = intento(env, 'guardarParametros', { valores: Object.assign({ semaforo_credito_rojo: 60 }, valores) });
    assert.deepEqual([e.code, e.error], ['VALIDATION', mensaje]);
  });
  // lo que no se ve en la pantalla tampoco se puede cambiar mandándolo a mano
  ['oauth_client_id', 'contador_EQ', 'version_esquema', 'empresa_logo', 'margen_general_valor', 'consecutivo_venta', 'toString', '__proto__', 'constructor'].forEach((k) => {
    const valores = JSON.parse(`{"semaforo_credito_rojo":60,${JSON.stringify(k)}:"1"}`);
    assert.equal(env.falla('guardarParametros', { valores }), 'VALIDATION', k);
  });
  [undefined, null, {}, [], 'x'].forEach((valores) => assert.equal(env.falla('guardarParametros', { valores }), 'VALIDATION'));
  assert.equal(param(env, 'semaforo_credito_rojo'), 30, 'el dato bueno que venía al lado tampoco se guardó');
  assert.equal(param(env, 'oauth_client_id'), '123-clientetest.apps.googleusercontent.com');
});

test('redondeo: conserva el valor que haya puesto la pantalla de márgenes aunque no esté en la lista', () => {
  const env = base();
  env.fijarParametro('redondeo_precio', 15000);
  const i = item(env.ok('getParametros'), 'redondeo_precio');
  assert.equal(i.valor, 15000);
  assert.deepEqual(i.opciones.map((o) => o.texto), ['$1.000', '$5.000', '$10.000', '$15.000', '$20.000', '$50.000', '$100.000', 'Sin redondear'], 'de menor a mayor');
  assert.equal(guardar(env, { redondeo_precio: 15000, plazo_credito: 16 }).cambios.length, 1);
  assert.equal(item(guardar(env, { redondeo_precio: 1 }), 'redondeo_precio').valor, 1);
  assert.equal(env.ctx.redondearPrecio_(1051234), 1051234, 'sin redondear');
});

test('numeración de facturas: solo sube, no repite un número usado y avisa antes', () => {
  const env = base();
  env.sembrar('ventas', [{ id: 'VE-000001', numero: '501', cliente_id: 'TE-000001', fecha: '2026-12-01', tipo: 'credito', total_cop: 10, saldo: 10, estado: 'abierta' }, { id: 'VE-000002', numero: '0502', cliente_id: 'TE-000001', fecha: '2026-12-01', tipo: 'credito', total_cop: 10, saldo: 10, estado: 'anulada' }]);
  assert.equal(env.venta('TE-000001', [['EQ-000001', 1100000]]).venta.numero, '0001');
  assert.equal(item(env.ok('getParametros'), 'siguiente_factura').valor, 2);
  let e = intento(env, 'guardarParametros', { valores: { siguiente_factura: 1 } });
  assert.deepEqual([e.code, e.error], ['VALIDATION', 'La próxima factura es la 0002. Ese número solo puede subir.']);
  // 0501 y 0502 ya existen (una anulada también gasta su número): el libre es 0503
  e = intento(env, 'guardarParametros', { valores: { siguiente_factura: 501 }, confirmar_numeracion: true });
  assert.deepEqual([e.code, e.error], ['CONFLICT', 'La factura 0501 ya existe. El siguiente número libre es el 0503.']);
  e = intento(env, 'guardarParametros', { valores: { siguiente_factura: 100 } });
  assert.deepEqual([e.code, e.campo], ['CONFIRMAR', 'confirmar_numeracion']);
  assert.match(e.error, /^La próxima factura será la 0100\. Los números del 0002 al 0099 quedan sin usar\.\nDespués no se puede volver atrás/);
  assert.equal(param(env, 'consecutivo_venta'), 1, 'sin confirmar no cambia');
  const r = guardar(env, { siguiente_factura: 100 }, { confirmar_numeracion: true });
  assert.deepEqual(r.cambios, [{ etiqueta: 'Siguiente número de factura', antes: '0002', ahora: '0100' }]);
  assert.equal(env.venta('TE-000001', [['EQ-000002', 2100000]]).venta.numero, '0100');
  assert.equal(item(env.ok('getParametros'), 'siguiente_factura').valor, 101);
  assert.match(intento(env, 'guardarParametros', { valores: { siguiente_factura: 102 } }).error, /El número 0101 queda sin usar/);
  assert.equal(env.falla('guardarParametros', { valores: { siguiente_factura: 1000000 }, confirmar_numeracion: true }), 'VALIDATION');
});

test('numeración de consignaciones: cuenta los lotes que ya existen', () => {
  const env = base();
  env.sembrar('consignaciones', [{ id: 'CO-000001', lote: 'C-0003', tercero_id: 'TE-000001', equipo_id: 'EQ-000001', estado: 'vendida' }]);
  env.fijarParametro('consecutivo_consignacion', 2);
  const i = item(env.ok('getParametros'), 'siguiente_consignacion'); // después del 2 seguiría el 3, que ya existe
  assert.deepEqual([i.valor, i.muestra, i.min], [4, 'C-0004', 4]);
  // las dos numeraciones a la vez se confirman en un solo mensaje
  const e = intento(env, 'guardarParametros', { valores: { siguiente_consignacion: 10, siguiente_factura: 7 } });
  assert.match(e.error, /entrega en consignación será la C-0010\. Los números del C-0004 al C-0009[\s\S]*factura será la 0007/);
  guardar(env, { siguiente_consignacion: 10 }, { confirmar_numeracion: true });
  assert.equal(param(env, 'consecutivo_consignacion'), 9);
});

test('fecha de saldos iniciales: explica qué cambia y pide confirmar', () => {
  const env = base();
  const e = intento(env, 'guardarParametros', { valores: { fecha_saldos_iniciales: '2026-12-01' } });
  assert.deepEqual([e.code, e.campo], ['CONFIRMAR', 'confirmar_fecha_saldos']);
  assert.match(e.error, /desde el 1-dic-2026[\s\S]*Finanzas › Medios de pago/);
  const r = guardar(env, { fecha_saldos_iniciales: '2026-12-01' }, { confirmar_fecha_saldos: true });
  assert.deepEqual([item(r, 'fecha_saldos_iniciales').valor, param(env, 'fecha_saldos_iniciales'), r.cambios[0].ahora], ['2026-12-01', '2026-12-01', '1-dic-2026']);
  assert.equal(item(guardar(env, { fecha_saldos_iniciales: '' }, { confirmar_fecha_saldos: true }), 'fecha_saldos_iniciales').valor, '');
});

test('correo de avisos: llega a quien se diga, pero nunca al asistente ni a quien ya no tiene acceso', () => {
  const env = base(), antes = param(env, 'email_admin');
  assert.equal(intento(env, 'guardarParametros', { valores: { email_admin: ASIS } }).error, `El correo ${ASIS} es de un asistente. Escriba el de un administrador.`);
  env.ok('guardarUsuario', { email: 'exsocio@ejemplo.com', nombre: 'Ex Socio', rol: 'admin', activo: false });
  assert.match(intento(env, 'guardarParametros', { valores: { email_admin: 'ExSocio@Ejemplo.com' } }).error, /es de una persona sin acceso a la app/);
  assert.equal(param(env, 'email_admin'), antes);
  guardar(env, { email_admin: ' Contador@Ejemplo.com ' });
  env.ok('trasladarEquipo', { imei: '350000000000001', bodega_destino: 'BO-000002' }, env.asis);
  env.ctx.enviarCorreoAvisos();
  // el correo escrito más los dos administradores activos
  assert.deepEqual(env.correos.map((c) => c.to).sort(), ['contador@ejemplo.com', OTRO_ADMIN, ADMIN.email].sort());
  guardar(env, { email_admin: '' });
  assert.deepEqual([...env.ctx.correosAdmin_()].sort(), [OTRO_ADMIN, ADMIN.email].sort());
});

// ---------- datos del negocio y logo ----------

test('guardarEmpresa: conserva los renglones de las condiciones y los textos que Sheets dañaría', () => {
  const env = base();
  const r = env.ok('guardarEmpresa', { nombre: '  TIENDA   FICTICIA ', documento: '900.000.000-0', direccion: '0-01 Calle Falsa', ciudad: 'Bogotá', telefono: '+57 300 000 0000', correo: 'Hola@Ejemplo.com', condiciones: '- Garantía de   30 días. \r\n\r\n\r\n\r\n=Sin golpes ni humedad.  ' });
  assert.deepEqual(r, { nombre: 'TIENDA FICTICIA', documento: '900.000.000-0', direccion: '0-01 Calle Falsa', ciudad: 'Bogotá', telefono: '+57 300 000 0000', correo: 'hola@ejemplo.com', condiciones: '- Garantía de 30 días.\n\n=Sin golpes ni humedad.', logo: '' });
  env.ctx.reiniciarCache_();
  assert.deepEqual(env.ok('getEmpresa', {}, env.asis), r, 'igual al volver a leer la hoja');
  // solo cambia lo que llega; y vacío borra
  assert.equal(env.ok('guardarEmpresa', { telefono: '' }).nombre, 'TIENDA FICTICIA');
  assert.equal(ultima(env).accion, 'guardarEmpresa');
  assert.equal(env.ok('getBitacora', { limite: 1 })[0].detalle, 'Teléfono: +57 300 000 0000 → (vacío)');
  const n = env.filas('bitacora').length;
  env.ok('guardarEmpresa', r); // vuelve a poner el teléfono
  env.ok('guardarEmpresa', r); // ya no hay nada que cambiar
  assert.equal(env.filas('bitacora').length, n + 1, 'guardar lo mismo no escribe nada');
});

test('guardarEmpresa: mensajes claros y nada recortado en silencio', () => {
  const env = base();
  env.ok('guardarEmpresa', { nombre: 'TIENDA FICTICIA', condiciones: 'Uno' });
  [
    [{ nombre: '  ' }, /Escriba el nombre del negocio/], [{ correo: 'hola@' }, /Revise el correo "hola@"/], [{ telefono: '12345' }, /Revise el teléfono: debe tener al menos 7/],
    [{ documento: 'NIT' }, /Revise el NIT o la cédula/], [{ condiciones: 'a'.repeat(2001) }, /"Garantía y condiciones" es muy largo: tiene 2001 letras y caben 2000/], [{ nombre: 'N'.repeat(81) }, /tiene 81 letras y caben 80/]
  ].forEach(([datos, msg]) => {
    const e = intento(env, 'guardarEmpresa', Object.assign({ ciudad: 'Cali' }, datos));
    assert.equal(e.code, 'VALIDATION'); assert.match(e.error, msg);
  });
  assert.deepEqual([env.ok('getEmpresa').ciudad, env.ok('getEmpresa').condiciones], ['', 'Uno'], 'nada quedó a medias');
  assert.equal(env.ok('guardarEmpresa', { condiciones: 'a'.repeat(2000) }).condiciones.length, 2000);
});

test('guardarLogo: imagen pequeña en una celda, se puede quitar y no llena la bitácora', () => {
  const env = base();
  const logo = (n, tipo) => `data:image/${tipo || 'png'};base64,` + 'A'.repeat(n);
  const cabe = logo(45000 - 'data:image/png;base64,'.length); // justo 45.000 caracteres
  assert.equal(cabe.length, 45000);
  assert.deepEqual(env.ok('guardarLogo', { logo: cabe }), { ok: true });
  assert.equal(env.ok('getEmpresa', {}, env.asis).logo, cabe);
  // 44.978 letras × 3/4 ÷ 1.024 = 32,9 KB (con el encabezado, 45.000 × 3/4 ÷ 1.024 = 33)
  assert.equal(env.ok('getBitacora', { limite: 1 })[0].detalle, 'Logo: sin logo → imagen de 33 KB');
  assert.match(intento(env, 'guardarLogo', { logo: cabe + 'A' }).error, /pesa demasiado/);
  ['data:image/svg+xml;base64,PHN2Zz4=', 'https://ejemplo.com/logo.png', 'data:text/html;base64,AAAA', 'data:image/png;base64,', 'data:image/png;base64,AA"onerror="x'].forEach((x) => {
    assert.match(intento(env, 'guardarLogo', { logo: x }).error, /PNG, JPG o WEBP/, x);
  });
  assert.equal(env.falla('guardarLogo', {}), 'VALIDATION', 'una llamada sin logo no lo borra');
  assert.equal(env.ok('getEmpresa').logo, cabe);
  env.ok('guardarLogo', { logo: logo(400, 'webp') });
  env.ok('guardarLogo', { logo: '' });
  assert.equal(env.ok('getEmpresa').logo, '');
  assert.equal(env.filas('bitacora').some((b) => /base64/.test(b.antes_json + b.despues_json)), false);
});

// ---------- usuarios ----------

test('usuarios: agregar, cambiar y ver la lista', () => {
  const env = base();
  assert.deepEqual(env.ok('listarUsuarios').map((u) => [u.email, u.rol, u.activo, u.yo]), [[ADMIN.email, 'admin', true, true], [OTRO_ADMIN, 'admin', true, false], [ASIS, 'asistente', true, false]]);
  const nuevo = env.ok('guardarUsuario', { email: ' Vendedor@Ejemplo.com ', nombre: ' Vendedor  Uno ', rol: 'asistente', activo: true, nuevo: true });
  assert.deepEqual(nuevo, { email: 'vendedor@ejemplo.com', nombre: 'Vendedor Uno', rol: 'asistente', activo: true, yo: false });
  const s = entrar(env, 'vendedor@ejemplo.com');
  assert.deepEqual([s.ok, s.data.rol, s.data.nombre], [true, 'asistente', 'Vendedor Uno']);
  assert.deepEqual([intento(env, 'guardarUsuario', { email: 'vendedor@ejemplo.com', nombre: 'OTRO', rol: 'admin', nuevo: true }).code, env.filas('usuarios').length], ['CONFLICT', 4], 'agregar a alguien que ya está no lo cambia');
  // solo cambia lo que llega
  assert.deepEqual(env.ok('guardarUsuario', { email: 'vendedor@ejemplo.com', nombre: 'Vendedora' }), { email: 'vendedor@ejemplo.com', nombre: 'Vendedora', rol: 'asistente', activo: true, yo: false });
  assert.equal(env.ok('getBitacora', { limite: 1 })[0].detalle, 'Nombre: Vendedor Uno → Vendedora');
  assert.equal(env.filas('usuarios').length, 4);
  [[{ nombre: 'A', rol: 'asistente' }, /Escriba el correo/], [{ email: 'sin arroba', nombre: 'A', rol: 'asistente' }, /Revise el correo/], [{ email: 'b@ejemplo.com', rol: 'asistente' }, /Escriba el nombre/], [{ email: 'b@ejemplo.com', nombre: 'B' }, /Elija el rol/], [{ email: 'b@ejemplo.com', nombre: 'B', rol: 'dueño' }, /Elija el rol/]]
    .forEach(([d, msg]) => assert.match(intento(env, 'guardarUsuario', d).error, msg));
  assert.equal(env.filas('usuarios').length, 4);
});

test('quitar el acceso corta la sesión abierta en la siguiente petición y no deja volver a entrar', () => {
  const env = base();
  assert.equal(env.falla('listarBodegas', {}, env.asis), '', 'antes sí podía');
  env.ok('guardarUsuario', { email: ASIS, nombre: 'Asistente', rol: 'asistente', activo: false });
  const e = intento(env, 'listarBodegas', {}, env.asis);
  assert.deepEqual([e.code, e.error], ['AUTH', 'Su usuario ya no está autorizado.']);
  assert.equal(env.falla('trasladarEquipo', { imei: '350000000000001', bodega_destino: 'BO-000002' }, env.asis), 'AUTH');
  assert.equal(env.fila('equipos', 'EQ-000001').bodega_id, 'BO-000001');
  assert.equal(entrar(env, ASIS).code, 'AUTH');
  assert.deepEqual(env.ok('listarUsuarios').map((u) => u.email).pop(), ASIS, 'sigue en la lista, al final');
  // al volver a activarlo entra de nuevo; la sesión vieja quedó cerrada
  env.ok('guardarUsuario', { email: ASIS, activo: true });
  assert.equal(env.falla('listarBodegas', {}, env.asis), 'AUTH');
  assert.equal(entrar(env, ASIS).ok, true);
});

test('el cambio de rol vale de inmediato en la sesión abierta, en los dos sentidos', () => {
  const env = base();
  env.ok('guardarUsuario', { email: ASIS, rol: 'admin' });
  assert.equal(env.ok('getBitacora', { limite: 1 })[0].detalle, 'Rol: Asistente → Administrador');
  assert.equal(env.falla('getParametros', {}, env.asis), '');
  assert.ok('costo_total' in env.ok('listarEquipos', {}, env.asis)[0]);
  env.ok('guardarUsuario', { email: ASIS, rol: 'asistente' });
  assert.equal(env.falla('getParametros', {}, env.asis), 'FORBIDDEN');
  assert.equal('costo_total' in env.ok('listarEquipos', {}, env.asis)[0], false, 'vuelve a no ver costos');
});

test('nadie se quita a sí mismo el acceso ni el rol, y siempre queda un administrador', () => {
  const env = base();
  const yo = { email: ADMIN.email, nombre: 'Administrador' };
  assert.match(intento(env, 'guardarUsuario', Object.assign({ rol: 'admin', activo: false }, yo)).error, /No puede quitarse el acceso a usted mismo/);
  assert.match(intento(env, 'guardarUsuario', Object.assign({ rol: 'asistente', activo: true }, yo)).error, /No puede quitarse el rol de administrador a usted mismo/);
  assert.equal(env.ok('guardarUsuario', { email: ADMIN.email, nombre: 'La Jefa' }).nombre, 'La Jefa', 'el nombre propio sí');
  // Dos administradores se quitan el acceso al mismo tiempo: la segunda petición ya había pasado la revisión de sesión
  // cuando la primera guardó. Se llama la acción directamente para reproducir ese cruce.
  env.ok('guardarUsuario', { email: OTRO_ADMIN, activo: false });
  assert.throws(() => env.ctx.accionGuardarUsuario_({ email: ADMIN.email, activo: false }, { email: OTRO_ADMIN, nombre: 'x', rol: 'admin' }), (e) => e.apiCode === 'CONFLICT' && /al menos un administrador/.test(e.message));
  assert.throws(() => env.ctx.accionGuardarUsuario_({ email: ADMIN.email, rol: 'asistente' }, { email: OTRO_ADMIN, nombre: 'x', rol: 'admin' }), (e) => e.apiCode === 'CONFLICT');
  assert.deepEqual(env.filas('usuarios').filter((u) => u.activo === true && u.rol === 'admin').map((u) => u.email), [ADMIN.email]);
});

test('un correo repetido en la hoja se ve una vez y se desactiva completo', () => {
  const env = base();
  env.sembrar('usuarios', [{ email: ASIS.toUpperCase(), nombre: 'Repetido', rol: 'admin', activo: true }]);
  assert.equal(env.ok('listarUsuarios').filter((u) => u.email === ASIS).length, 1);
  env.ok('guardarUsuario', { email: ASIS, activo: false });
  assert.equal(env.falla('ping', {}, env.asis), 'AUTH', 'con una fila activa seguiría entrando');
  assert.deepEqual(env.filas('usuarios').filter((u) => u.email.toLowerCase() === ASIS).map((u) => u.activo), [false, false]);
});

test('un usuario con el rol mal escrito en la hoja se muestra sin rol y se puede arreglar', () => {
  const env = base();
  env.sembrar('usuarios', [{ email: 'raro@ejemplo.com', nombre: '', rol: 'jefe', activo: true }]);
  assert.deepEqual(env.ok('listarUsuarios').find((u) => u.email === 'raro@ejemplo.com'), { email: 'raro@ejemplo.com', nombre: 'raro@ejemplo.com', rol: '', activo: true, yo: false });
  assert.match(intento(env, 'guardarUsuario', { email: 'raro@ejemplo.com', nombre: 'Raro' }).error, /Elija el rol/);
  // quitarle el acceso no obliga a elegirle un rol, y lo que decía la hoja no se borra
  assert.deepEqual(env.ok('guardarUsuario', { email: 'raro@ejemplo.com', nombre: 'Raro', rol: '', activo: false }), { email: 'raro@ejemplo.com', nombre: 'Raro', rol: '', activo: false, yo: false });
  assert.deepEqual(env.filas('usuarios').filter((u) => u.email === 'raro@ejemplo.com').map((u) => [u.rol, u.activo]), [['jefe', false]]);
  assert.match(intento(env, 'guardarUsuario', { email: 'raro@ejemplo.com', rol: '', activo: true }).error, /Elija el rol/, 'para devolverle el acceso sí');
  ['jefe', 'constructor', 'toString', '__proto__'].forEach((rol) => assert.match(intento(env, 'guardarUsuario', { email: 'raro@ejemplo.com', rol, activo: false }).error, /Elija el rol/, rol));
  assert.match(intento(env, 'guardarUsuario', { email: ASIS, rol: '', activo: false }).error, /Elija el rol/, 'a quien ya tiene rol no se le borra');
  assert.equal(env.ok('guardarUsuario', { email: 'raro@ejemplo.com', nombre: 'Raro', rol: 'asistente', activo: true }).rol, 'asistente');
});

test('dos personas con el mismo nombre: avisa, porque en los movimientos no se sabría quién fue', () => {
  const env = base();
  const e = intento(env, 'guardarUsuario', { email: 'nuevo@ejemplo.com', nombre: '  asisTENTE ', rol: 'asistente', activo: true, nuevo: true });
  assert.deepEqual([e.code, e.campo], ['CONFIRMAR', 'confirmar_nombre']);
  assert.ok(e.error.startsWith(`Ya hay otra persona que se llama Asistente (${ASIS}).`), e.error);
  assert.equal(env.filas('usuarios').length, 3, 'sin confirmar no se guarda');
  env.ok('guardarUsuario', { email: 'nuevo@ejemplo.com', nombre: 'Asistente', rol: 'asistente', activo: true, nuevo: true, confirmar_nombre: true });
  // ya quedó así: cambiarle el acceso o el rol no vuelve a preguntar; ponerle el nombre de otro sí
  env.ok('guardarUsuario', { email: 'nuevo@ejemplo.com', nombre: 'Asistente', rol: 'asistente', activo: false });
  env.ok('guardarUsuario', { email: 'nuevo@ejemplo.com', nombre: 'Asistente Dos' });
  assert.equal(intento(env, 'guardarUsuario', { email: 'nuevo@ejemplo.com', nombre: 'Administrador' }).campo, 'confirmar_nombre');
});

test('quien recibe los correos de avisos deja de recibirlos al perder el acceso', () => {
  const env = base();
  env.fijarParametro('email_admin', ADMIN.email);
  const jefe2 = entrar(env, OTRO_ADMIN).data.session; // el otro administrador desactiva al que recibe los avisos (email_admin)
  const e = intento(env, 'guardarUsuario', { email: ADMIN.email, activo: false }, jefe2);
  assert.deepEqual([e.code, e.campo], ['CONFIRMAR', 'confirmar_avisos']);
  assert.match(e.error, /Administrador también recibe por correo los avisos del negocio[\s\S]*llegarán a socio@ejemplo\.com/);
  assert.equal(env.falla('ping'), '', 'sin confirmar no cambia');
  env.ok('guardarUsuario', { email: ADMIN.email, activo: false, confirmar_avisos: true }, jefe2);
  assert.equal(param(env, 'email_admin'), OTRO_ADMIN);
  env.ok('trasladarEquipo', { imei: '350000000000001', bodega_destino: 'BO-000002' }, env.asis);
  assert.deepEqual([...new Set(env.filas('notificaciones').filter((n) => n.visible === true).map((n) => n.para))], [OTRO_ADMIN]);
});

test('lo que quedó pendiente de enviar por correo no le llega a quien ya no debe recibirlo', () => {
  const env = base();
  const mover = (destino) => env.ok('trasladarEquipo', { imei: '350000000000001', bodega_destino: destino }, env.asis);
  const enviar = () => { env.correos.length = 0; env.ctx.enviarCorreoAvisos(); return env.correos.map((c) => c.to).sort(); };
  env.fijarParametro('email_admin', 'contador@ejemplo.com');
  env.ok('guardarUsuario', { email: 'jefe.dos@ejemplo.com', nombre: 'Jefe Dos', rol: 'admin', activo: true });
  mover('BO-000002'); // el aviso queda pendiente para los tres administradores y el contador
  assert.equal(new Set(env.filas('notificaciones').filter((n) => n.visible === true && n.enviada === false).map((n) => n.para)).size, 4);
  env.ok('guardarUsuario', { email: OTRO_ADMIN, activo: false });
  env.ok('guardarUsuario', { email: 'jefe.dos@ejemplo.com', rol: 'asistente' });
  guardar(env, { email_admin: '' });
  assert.deepEqual(enviar(), [ADMIN.email], 'ni el que perdió el acceso, ni el que ahora es asistente, ni el correo que se quitó');
  assert.equal(env.filas('notificaciones').some((n) => n.enviada === false), false, 'no quedan guardados para después');
  env.ok('guardarUsuario', { email: OTRO_ADMIN, activo: true });
  assert.deepEqual(enviar(), [], 'al devolverle el acceso no le llega lo de cuando no lo tenía');
  mover('BO-000001');
  assert.deepEqual(enviar(), [ADMIN.email, OTRO_ADMIN].sort(), 'lo nuevo sí');
});

// ---------- copia completa ----------

test('exportarTodo: todas las pestañas, con nombres en español al lado de los códigos', () => {
  const env = base();
  env.fijarParametro('empresa_logo', 'data:image/png;base64,LOGO');
  const v = env.venta('TE-000001', [['EQ-000001', 1100000]], { fecha: '2026-12-15', tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1100000 }] });
  env.lock((c) => c.registrarGasto_({ fecha: '2026-12-16', descripcion: 'Arriendo', categoria: c.buscar_('categorias_gasto', 'nombre', 'Arriendo y administración'), monto: 250000, cuenta_id: env.cuenta('Efectivo') }, ADMIN));
  env.ok('guardarUsuario', { email: 'vendedor@ejemplo.com', nombre: 'Vendedor Uno', rol: 'asistente', activo: false });
  const r = env.ok('exportarTodo');
  assert.equal(r.generado, '2026-12-20 10:00');
  assert.equal(r.hojas.length, Object.keys(env.ctx.ESQUEMA).filter((t) => t !== 'cargas').length, 'una hoja por pestaña ("cargas" es memoria interna de la carga del Excel)');
  const hoja = (n) => r.hojas.find((h) => h.nombre === n);
  /** Fila como {encabezado: valor}. */
  const fila = (n, i) => Object.fromEntries(hoja(n).encabezados.map((e, j) => [e, hoja(n).filas[i || 0][j]]));
  r.hojas.forEach((h) => {
    assert.ok(h.nombre.length <= 31, h.nombre);
    assert.equal(new Set(h.encabezados).size, h.encabezados.length, h.nombre + ': encabezados repetidos');
    assert.equal(h.encabezados.some((e) => /_/.test(e) || !e), false, h.nombre + ': ' + h.encabezados.join(', '));
    h.filas.forEach((f) => { assert.equal(f.length, h.encabezados.length); f.forEach((c) => assert.ok(['string', 'number'].includes(typeof c), h.nombre)); });
  });
  const f = fila('Facturas');
  assert.deepEqual([f['Código'], f['Número'], f.Fecha, f.Cliente, f['Cliente (código)'], f.Total, f['Costo total'], f.Ganancia, f.Saldo, f.Usuario, f['Soporte enviado']],
    [v.venta.id, '0001', '2026-12-15', 'CLIENTE UNO', 'TE-000001', 1100000, 1000000, 100000, 0, 'Administrador', 'No']);
  const l = fila('Equipos por factura');
  assert.deepEqual([l.Factura, l.Equipo, l.IMEI, l.Precio, l.Costo, l.Bodega, l['Equipo (código)']], ['0001', 'IPHONE 17 256GB NEGRO', '350000000000001', 1100000, 1000000, 'BODEGA UNO', 'EQ-000001']);
  const e = fila('Equipos');
  assert.deepEqual([e.IMEI, e.Producto, e.Bodega, e.Estado, e['Costo total']], ['350000000000001', 'IPHONE 17 256GB NEGRO', 'BODEGA UNO', 'Vendido', 1000000]);
  assert.deepEqual([fila('Abonos').Cuenta, fila('Abonos').Factura, fila('Abonos por factura').Factura], ['Efectivo', '0001', '0001']);
  assert.deepEqual([fila('Gastos')['Categoría'], fila('Gastos').Clase, fila('Gastos')['Valor (pesos)'], fila('Gastos').Cuenta], ['Arriendo y administración', 'Operativo', 250000, 'Efectivo']);
  assert.deepEqual(hoja('Medios de pago').filas.map((x) => x[hoja('Medios de pago').encabezados.indexOf('Cobra 4x1000')]), ['Sí', 'No', 'No']);
  assert.deepEqual([fila('Usuarios').Correo, fila('Usuarios').Rol, fila('Usuarios').Activo], [ADMIN.email, 'Administrador', 'Sí']);
  const b = fila('Bitácora', hoja('Bitácora').filas.length - 1);
  assert.deepEqual([b['Qué hizo'], b['En qué'], b.Hoja, b.Referencia, b.Usuario, b.Detalle], ['Cambió un usuario', 'Vendedor Uno', 'Usuarios', 'vendedor@ejemplo.com', 'Administrador', 'Nombre: Vendedor Uno; Rol: Asistente; Acceso: No']);
  // parámetros: con su nombre y sin nada delicado
  const reglas = Object.fromEntries(hoja('Parámetros').filas.map((x) => [x[0], x[1]]));
  assert.deepEqual([reglas['Interés mensual del capital'], reglas['Siguiente número de factura'], reglas['Plazo para pagar'], reglas['Nombre del negocio']], ['3 % al mes', '0002', '15 días', 'JOTA']);
  assert.deepEqual([reglas['Margen general en'], reglas['Margen general'], reglas['Si un precio no llega a la ganancia mínima']], ['% sobre el costo', 5, 'No dejar guardar al asistente']);
  assert.equal(hoja('Parámetros').filas.some((x) => /_| tipo$| modo$/.test(x[0])), false, 'ningún nombre técnico en la primera columna');
  const todo = JSON.stringify(r.hojas);
  assert.doesNotMatch(todo, /clientetest|oauth_client_id|base64|contador_|version_esquema/);
  // queda anotado quién se llevó la copia
  assert.deepEqual([ultima(env).accion, ultima(env).usuario], ['exportarTodo', ADMIN.email]);
});

test('exportarTodo: recorta lo que Excel no puede abrir y conserva las columnas agregadas a mano', () => {
  const env = base();
  const h = env.hoja('terceros');
  h.datos[0].push('codigo_postal'); h.datos[1][h.datos[0].length - 1] = '110111';
  h.datos[1][h.datos[0].indexOf('nota')] = 'x'.repeat(40000);
  env.ok('guardarEmpresa', { condiciones: 'c'.repeat(2000) });
  const r = env.ok('exportarTodo'), t = r.hojas.find((x) => x.nombre === 'Clientes y proveedores');
  assert.equal(t.filas[0][t.encabezados.indexOf('Codigo postal')], '110111');
  const nota = t.filas[0][t.encabezados.indexOf('Nota')];
  assert.ok(nota.length < 32767 && /recortado\)$/.test(nota), 'Excel admite 32.767 letras por celda');
  const b = r.hojas.find((x) => x.nombre === 'Bitácora');
  assert.match(b.filas[b.filas.length - 1][b.encabezados.indexOf('Detalle')], /^Garantía y condiciones: ccc/);
});

test('exportarTodo: con una factura anulada y un equipo devuelto, las sumas del Excel cuadran si se filtra lo que dice cada hoja', () => {
  const env = base();
  const efectivo = env.cuenta('Efectivo');
  // 0001 se anula (1.100.000); de la 0002 (2.100.000 + 3.200.000) se devuelve el segundo equipo → queda en 2.100.000
  const mala = env.venta('TE-000001', [['EQ-000001', 1100000]], { fecha: '2026-12-15', tipo: 'contado', pagos: [{ medio_id: efectivo, monto: 1100000 }] }).venta;
  const buena = env.venta('TE-000001', [['EQ-000002', 2100000], ['EQ-000003', 3200000]], { fecha: '2026-12-16' }).venta;
  env.lock((c) => c.anularVenta_(c.buscar_('ventas', 'id', mala.id), { motivo: 'prueba', anularPagos: true, bodega_id: 'BO-000001' }, ADMIN));
  env.lock((c) => { const l = c.filas_('venta_lineas').find((x) => x.equipo_id === 'EQ-000003'); c.reingresarEquipo_(l, 'BO-000001', 'prueba', ADMIN); c.actualizar_('venta_lineas', l, { devuelta: true }); c.recalcularVenta_(c.buscar_('ventas', 'id', buena.id)); });
  const r = env.ok('exportarTodo');
  const filas = (n) => { const h = r.hojas.find((x) => x.nombre === n); return h.filas.map((f) => Object.fromEntries(h.encabezados.map((e, j) => [e, f[j]]))); };
  const suma = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  const facturas = filas('Facturas').filter((f) => f.Estado !== 'Anulada'), equipos = filas('Equipos por factura').filter((l) => l['Estado de la factura'] !== 'Anulada' && l.Devuelto === 'No');
  assert.deepEqual([suma(facturas, 'Total'), suma(facturas, 'Costo total'), suma(facturas, 'Ganancia')], [2100000, 2000000, 100000]);
  assert.deepEqual([suma(equipos, 'Precio'), suma(equipos, 'Costo')], [2100000, 2000000], 'los equipos suman lo mismo que las facturas');
  assert.equal(suma(filas('Equipos por factura'), 'Precio'), 6400000, 'sin filtrar suma de más: por eso cada renglón dice el estado de su factura');
  assert.equal(suma(filas('Bancos y caja').filter((m) => m.Anulado === 'No'), 'Valor (pesos)'), 0, 'la plata de la anulada salió de la caja');
});

test('exportarTodo aguanta miles de filas', () => {
  const env = base();
  const n = 6000, ventas = [];
  for (let i = 1; i <= n; i++) ventas.push({ id: 'VE-' + String(i).padStart(6, '0'), fecha: '2026-12-01', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 1000 + i, saldo: 0, estado: 'pagada', numero: String(i).padStart(4, '0'), usuario: ADMIN.email });
  env.sembrar('ventas', ventas);
  const t0 = Date.now(), lecturas = env.hoja('ventas').lecturas;
  const h = env.ok('exportarTodo').hojas.find((x) => x.nombre === 'Facturas');
  assert.equal(h.filas.length, n);
  // suma de 1.001 a 7.000 = 6.000 × (1.001 + 7.000) ÷ 2 = 24.003.000
  assert.equal(h.filas.reduce((s, f) => s + f[h.encabezados.indexOf('Total')], 0), 24003000);
  assert.equal(env.hoja('ventas').lecturas - lecturas, 1, 'lee la pestaña una sola vez');
  assert.ok(Date.now() - t0 < 4000);
});

test('exportarTodo: los códigos salen en palabras y el dinero dice en qué moneda está', () => {
  const env = base();
  const wallet = env.cuenta('Wallet USDT');
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000001', fecha: '2026-12-01', proveedor_id: 'TE-000001', valor_cop: 370000, saldo: 40.5, concepto: 'mercancia', moneda: 'USDT', valor: 100, tasa_registro: 3700, estado: 'en_consignacion' }, { id: 'CP-000002', fecha: '2026-12-01', concepto: 'Saldo anterior, sin factura', moneda: 'COP', valor: 50000, valor_cop: 50000, saldo: 50000, estado: 'pendiente' }, { id: 'CP-000003', fecha: '2026-12-01', valor: 50000, valor_cop: 50000, saldo: 50000, estado: 'pendiente' }]);
  env.sembrar('pedidos', [{ id: 'PE-000001', fecha: '2026-12-01', proveedor_id: 'TE-000001', total_usdt: 250.5, estado: 'abierto' }, { id: 'PE-000002', fecha: '2026-12-01', proveedor_id: 'TE-000001', total_usdt: 9000000, moneda: 'COP', estado: 'abierto' }]);
  env.sembrar('gastos', [{ id: 'GA-000001', fecha: '2026-11-01', descripcion: 'De antes', clase: 'operativo', valor: 1000, anulado: '' }]);
  env.sembrar('usuarios', [{ email: 'sin.dato@ejemplo.com', nombre: 'Sin Dato', rol: 'asistente', activo: '' }]);
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRESTAMO DE EJEMPLO', capital: 1000000, saldo_capital: 1000000, tasa_mensual: 0.03 }]);
  env.lock((c) => {
    c.registrarCaja_({ fecha: '2026-12-20', cuenta_id: wallet, tipo: 'compra_usdt', monto: 100.5, tasa: 3700, ref_tipo: 'compras_usdt', ref_id: 'CD-000001' }, ADMIN);
    c.registrarCaja_({ fecha: '2026-12-20', cuenta_id: env.cuenta('Bancolombia'), tipo: 'retiro', monto: -1000000, ref_tipo: 'bancos' }, ADMIN);
  });
  const r = env.ok('exportarTodo'), hoja = (n) => r.hojas.find((h) => h.nombre === n);
  const filas = (n) => hoja(n).filas.map((f) => Object.fromEntries(hoja(n).encabezados.map((e, j) => [e, f[j]])));
  // 100,5 USDT × 3.700 = 371.850
  const [compra, retiro, gmf] = filas('Bancos y caja');
  assert.deepEqual([compra.Tipo, compra['Viene de'], compra['Valor en la moneda de la cuenta'], compra['Valor (pesos)']], ['Compra de USDT', 'Compra y venta de USDT', 100.5, 371850]);
  assert.deepEqual([retiro.Tipo, retiro['Viene de'], retiro['Valor (pesos)']], ['Retiro', 'Bancos y caja', -1000000]);
  assert.deepEqual([gmf.Tipo, gmf['Viene de'], gmf['Valor (pesos)']], ['4x1000', 'Bancos y caja', -4000]);
  assert.deepEqual(filas('Pedidos').map((p) => [p.Moneda, p['Total en su moneda']]), [['USDT', 250.5], ['Pesos', 9000000]], 'un pedido sin moneda escrita es en USDT');
  const [deuda, vieja, sinMoneda] = filas('Por pagar');
  assert.deepEqual([sinMoneda.Moneda, sinMoneda['Saldo en su moneda']], ['Pesos', 50000], 'una deuda sin moneda escrita es en pesos');
  assert.deepEqual([deuda.Concepto, deuda.Estado, deuda.Moneda, deuda['Valor en su moneda'], deuda['Saldo en su moneda'], deuda['Valor (pesos)']], ['Mercancía', 'En consignación', 'USDT', 100, 40.5, 370000]);
  assert.deepEqual([vieja.Concepto, vieja.Moneda], ['Saldo anterior, sin factura', 'Pesos']);
  // un dato vacío se escribe como lo entiende el sistema: así, filtrar "Anulado = No" no deja filas por fuera
  assert.equal(filas('Gastos').find((g) => g['Código'] === 'GA-000001').Anulado, 'No');
  assert.deepEqual([filas('Préstamos')[0].Activo, filas('Préstamos')[0]['Interés mensual (0,03 = 3 %)']], ['Sí', 0.03]);
  assert.equal(filas('Usuarios').find((u) => u.Nombre === 'Sin Dato').Activo, 'No', 'sin ese dato la persona no puede entrar');
  assert.deepEqual(hoja('Conciliaciones').encabezados.filter((e) => /^(Saldo|Diferencia)/.test(e) && !/moneda de la cuenta/.test(e)), [], 'el saldo de una cuenta en USDT está en USDT');
  // la categoría del 4x1000 sale con su nombre, no con su código
  const cat = filas('Parámetros').find((p) => p['Nombre en la hoja'] === 'categoria_gmf');
  assert.deepEqual([cat.Dato, cat.Valor], ['Categoría de gasto para 4x1000', '4x1000']);
  // en ninguna columna que se lee quedan códigos con guion bajo (los nombres en la hoja de Parámetros y la bitácora van aparte)
  const codigos = r.hojas.filter((h) => !['Parámetros', 'Bitácora'].includes(h.nombre)).flatMap((h) => h.filas.flatMap((f) => f.map((v, j) => [h.nombre, h.encabezados[j], v]))).filter((x) => typeof x[2] === 'string' && /^[a-z]+(_[a-z]+)+$/.test(x[2]));
  assert.deepEqual(codigos, []);
});
