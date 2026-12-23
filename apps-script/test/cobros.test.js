'use strict';
/** Cobros con memoria (qué se le cobró a cada cliente, qué prometió y si cumplió) y cupo de crédito. Datos ficticios; hoy = 2026-12-20, 10:00. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const UNO = 'TE-000001', DOS = 'TE-000004';

/** Cliente UNO debe 1.100.000 (1-dic) y 2.200.000 (5-dic); cliente DOS, 3.300.000 (10-dic). */
function mundo() {
  const env = base([1000000, 2000000, 3000000, 1000000, 2000000, 3000000]);
  env.venta(UNO, [['EQ-000001', 1100000]], { fecha: '2026-12-01' });
  env.venta(UNO, [['EQ-000002', 2200000]], { fecha: '2026-12-05' });
  env.venta(DOS, [['EQ-000003', 3300000]], { fecha: '2026-12-10' });
  env.dia = (d, hora) => env.reloj(`2026-12-${d}T${hora || '10:00:00'}-05:00`);
  env.anotar = (d, sesion) => env.ok('anotarCobro', Object.assign({ cliente_id: UNO, como: 'llamada' }, d), sesion || env.asis);
  env.pagar = (d) => env.ok('registrarAbono', Object.assign({ cliente_id: UNO, medio_id: env.cuenta('Efectivo') }, d), env.asis);
  env.cobro = (id) => env.ok('getCartera', {}, env.asis).find((c) => c.tercero_id === (id || UNO)).cobro;
  env.promesa = (id) => { const c = env.cobro(id); return c && c.promesa ? c.promesa.estado : ''; };
  env.historial = (id, sesion) => env.ok('getEstadoCuenta', { cliente_id: id || UNO }, sesion || env.asis).cobros;
  env.avisos = () => env.filas('notificaciones').filter((n) => n.visible === true).map((n) => n.mensaje);
  env.aviso = () => env.avisos().pop();
  env.alertas = (sesion) => env.ok('getInicio', {}, sesion || env.asis).alertas.filter((a) => a.ruta && a.ruta.params && a.ruta.params.cobro).map((a) => `${a.nivel}: ${a.texto} → ${a.ruta.sec}/${a.ruta.op}?cobro=${a.ruta.params.cobro}`);
  return env;
}

// ---------- Cobros ----------

test('lo que se manda por WhatsApp queda anotado solo, una vez por cliente y día', () => {
  const env = mundo(), solo = (id, s) => env.ok('anotarCobro', { cliente_id: id, como: 'whatsapp', solo: true }, s || env.asis);
  assert.equal(env.cobro(), null, 'sin nada anotado');
  const a = solo(UNO);
  assert.equal(a.nuevo, true);
  assert.equal(env.aviso(), 'Asistente: le mandó el cobro por WhatsApp a CLIENTE UNO');
  const avisos = env.avisos().length;
  assert.deepEqual(solo(UNO), { id: a.id, nuevo: false }, 'el segundo del día no se guarda');
  assert.deepEqual(solo(UNO, env.admin), { id: a.id, nuevo: false }, 'ni el del administrador');
  assert.equal(env.avisos().length, avisos);
  assert.equal(solo(DOS).nuevo, true, 'a otro cliente, sí');
  assert.deepEqual(env.cobro(), { fecha: '2026-12-20', dias: 0, como: 'whatsapp', promesa: null });
  env.dia(23);
  assert.equal(env.cobro().dias, 3, 'hace 3 días');
  assert.equal(solo(UNO).nuevo, true, 'otro día, sí');
  assert.equal(env.filas('cobros').length, 3);
  // Lo que se anota a mano no le quita el puesto al WhatsApp del día, y el WhatsApp no borra lo que prometió
  env.dia(24); env.anotar({ nota: 'consigna el lunes', promesa_fecha: '2026-12-28' }); solo(UNO);
  assert.deepEqual([env.cobro().como, env.cobro().promesa.fecha], ['whatsapp', '2026-12-28']);
  // Con el envío solo no se cuela nada más
  env.dia(26); env.ok('anotarCobro', { cliente_id: UNO, como: 'persona', solo: true, nota: 'x', promesa_fecha: '2027-12-01', promesa_cop: 1 }, env.asis);
  assert.deepEqual(env.historial()[0], { id: 'CR-000006', fecha: '2026-12-26', como: 'whatsapp', nota: '', promesa_fecha: '', promesa_cop: '', abonado: 0, estado: '', usuario: 'Asistente', puede: true });
});

test('la promesa se cumple sola con los abonos que llegan desde que la hizo', () => {
  const env = mundo();
  env.dia(20, '09:00:00'); env.pagar({ monto: 500000 });
  env.dia(20, '11:00:00'); env.anotar({ nota: 'el lunes consigna', promesa_fecha: '2026-12-22', promesa_cop: 1000000 });
  assert.equal(env.aviso(), 'Asistente: anotó un cobro a CLIENTE UNO por teléfono: "el lunes consigna". Prometió pagar $1.000.000 el 22-dic-2026');
  assert.deepEqual(env.cobro().promesa, { id: 'CR-000001', fecha: '2026-12-22', cop: 1000000, abonado: 0, estado: 'pendiente' }, 'lo que pagó antes de prometer no cuenta');
  env.dia(20, '12:00:00'); const a = env.pagar({ monto: 400000 });
  assert.equal(env.cobro().promesa.abonado, 400000, 'el mismo día, después de prometer, sí');
  // lo que paga con una factura nueva es de esa factura
  env.ok('crearVenta', { cliente_id: UNO, tipo: 'contado', lineas: [{ equipo_id: 'EQ-000004', precio_cop: 1300000 }], pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1300000 }] });
  assert.equal(env.cobro().promesa.abonado, 400000);
  env.dia(22); assert.equal(env.promesa(), 'hoy');
  env.dia(23); assert.equal(env.promesa(), 'incumplida');
  assert.equal(env.historial()[0].estado, 'incumplida');
  env.pagar({ monto: 600000, venta_id: env.filas('ventas')[1].id }); // a la factura que él escogió: también cuenta
  assert.equal(env.cobro().promesa, null, 'aunque tarde, con lo que faltaba ya cumplió');
  assert.deepEqual([env.historial()[0].estado, env.historial()[0].abonado], ['cumplida', 1000000]);
  env.ok('anularAbono', { id: a.abonos ? a.abonos[0].id : a.id, motivo: 'era de otro' });
  assert.equal(env.promesa(), 'incumplida', 'si se anula un abono, vuelve a faltar');
});

test('si no dijo cuánto, con cualquier abono cumple; y en USDT no se le cobra el redondeo', () => {
  const env = mundo();
  env.anotar({ promesa_fecha: '2026-12-21' }); env.anotar({ cliente_id: DOS, promesa_fecha: '2026-12-21', promesa_cop: 1000000 });
  assert.equal(env.cobro().promesa.cop, '');
  env.dia(22); assert.deepEqual([env.promesa(), env.promesa(DOS)], ['incumplida', 'incumplida']);
  env.pagar({ monto: 50000 }); env.pagar({ cliente_id: DOS, medio_id: env.cuenta('Wallet USDT'), monto: 270.27, tasa: 3700 }); // $999.999
  assert.deepEqual([env.promesa(), env.promesa(DOS)], ['', '']);
});

test('abona una parte y en el mismo minuto promete el resto: ese abono no es de la promesa; el que llegue después, sí', () => {
  const env = mundo(), wa = env.ok('anotarCobro', { cliente_id: UNO, como: 'whatsapp', solo: true }, env.asis);
  env.pagar({ monto: 500000 }); const a = env.anotar({ promesa_fecha: '2026-12-22' });
  assert.deepEqual(env.cobro().promesa, { id: a.id, fecha: '2026-12-22', cop: '', abonado: 0, estado: 'pendiente' });
  env.pagar({ monto: 100000 }); assert.equal(env.promesa(), '', 'cumplió');
  // lo mismo si la promesa se le agrega al cobro que ya se había mandado por WhatsApp
  env.ok('anularCobro', { id: a.id }, env.asis); env.ok('editarCobro', { id: wa.id, nota: 'me pasa el resto el lunes', promesa_fecha: '2026-12-22' }, env.asis);
  assert.deepEqual([env.promesa(), env.cobro().promesa.abonado], ['pendiente', 0]);
  env.ok('editarCobro', { id: wa.id, promesa_fecha: '2026-12-23' }, env.asis); env.pagar({ monto: 100000 });
  assert.equal(env.promesa(), '');
});

test('una promesa nueva reemplaza a la anterior, y un cobro sin promesa no la borra', () => {
  const env = mundo();
  env.anotar({ promesa_fecha: '2026-12-22', promesa_cop: 1000000 });
  env.dia(21); env.anotar({ como: 'persona', nota: 'mejor el 24', promesa_fecha: '2026-12-24', promesa_cop: 800000 });
  env.dia(23); assert.deepEqual([env.promesa(), env.cobro().promesa.cop], ['pendiente', 800000]);
  env.dia(26); env.anotar({ nota: 'no contestó' });
  assert.deepEqual([env.cobro().dias, env.promesa()], [0, 'incumplida']);
  env.anotar({ promesa_fecha: '2026-12-30' });
  env.pagar({ monto: 900000 });
  // cada abono le cuenta a la promesa que estaba en pie
  assert.deepEqual(env.historial().map((c) => c.estado), ['cumplida', '', 'incumplida', 'cambiada']);
  assert.deepEqual(env.historial().map((c) => c.abonado), [900000, 0, 0, 0]);
});

test('cuando ya no debe nada, no queda ninguna promesa por cobrar', () => {
  const env = mundo();
  env.anotar({ promesa_fecha: '2026-12-21', promesa_cop: 3300000 });
  env.ok('anularVenta', { id: env.filas('ventas')[1].id, motivo: 'devolvió' });
  env.dia(22); env.pagar({ monto: 1100000 });
  assert.equal(env.ok('getCartera', {}).some((c) => c.tercero_id === UNO), false);
  const e = env.ok('getEstadoCuenta', { cliente_id: UNO });
  assert.deepEqual([e.saldo, e.cobro.promesa, e.cobros[0].estado], [0, null, '']);
  assert.deepEqual(env.alertas(), []);
});

test('una promesa no revive con lo que compra después de haber quedado al día; si todavía debe algo de entonces, sigue en pie', () => {
  const env = mundo();
  env.anotar({ promesa_fecha: '2026-12-22', promesa_cop: 5000000 }); // más de lo que debe
  env.anotar({ cliente_id: DOS, promesa_fecha: '2026-12-22' });
  env.dia(21); env.pagar({ monto: 3300000 });
  env.dia(28);
  env.venta(UNO, [['EQ-000004', 1300000]], { fecha: '2026-12-28' }); env.venta(DOS, [['EQ-000005', 2300000]], { fecha: '2026-12-28' });
  assert.deepEqual([env.cobro().promesa, env.historial()[0].estado, env.historial()[0].abonado], [null, '', 3300000]);
  assert.equal(env.promesa(DOS), 'incumplida');
  assert.deepEqual(env.alertas(), ['rojo: CLIENTE DOS no cumplió lo que prometió pagar → cartera/porcobrar?cobro=incumplidas']);
});

test('un saldo corregido con el Excel no le cuenta a la promesa, y una factura sin fecha es de antes', () => {
  const env = mundo(), SOCIO = 'TE-000003';
  env.anotar({ promesa_fecha: '2026-12-22' });
  env.ok('cargarDatos', { hojas: { facturas: [{ fila: 5, id: env.filas('ventas')[0].id, saldo: 500000 }] }, aplicar: true });
  assert.deepEqual([env.ok('getEstadoCuenta', { cliente_id: UNO }).saldo, env.cobro().promesa.abonado, env.promesa()], [2700000, 0, 'pendiente']);
  env.sembrar('ventas', [{ id: 'VE-000090', cliente_id: SOCIO, tipo: 'credito', total_cop: 1000000, saldo: 1000000, estado: 'abierta' }]); env.ctx.reiniciarCache_();
  env.anotar({ cliente_id: SOCIO, promesa_fecha: '2026-12-22' }); env.dia(23);
  assert.equal(env.promesa(SOCIO), 'incumplida');
});

test('lo que sobra al pagar una factura nueva paga lo de antes: eso sí le cuenta a la promesa', () => {
  const env = mundo(), nueva = (equipo, precio, paga) => env.ok('crearVenta', { cliente_id: UNO, tipo: 'contado', lineas: [{ equipo_id: equipo, precio_cop: precio }], pagos: [{ medio_id: env.cuenta('Efectivo'), monto: paga }], confirmar_excedente: true });
  const debe = () => env.ok('getEstadoCuenta', { cliente_id: UNO }).saldo;
  env.anotar({ promesa_fecha: '2026-12-22', promesa_cop: 1000000 });
  env.dia(22); const v = nueva('EQ-000004', 1300000, 1700000);
  assert.deepEqual([debe(), env.cobro().promesa.abonado, env.promesa()], [2900000, 400000, 'hoy']);
  nueva('EQ-000005', 2300000, 2900000);
  env.dia(23); assert.deepEqual([debe(), env.promesa(), env.historial()[0].estado, env.historial()[0].abonado, env.alertas()], [2300000, '', 'cumplida', 1000000, []]);
  env.ok('anularVenta', { id: v.id, motivo: 'se arrepintió', anular_pagos: true, confirmar_reabiertas: true });
  assert.deepEqual([debe(), env.promesa(), env.cobro().promesa.abonado], [2700000, 'incumplida', 600000], 'si se anula con su pago, vuelve a faltar');
});

test('Inicio: a quién toca cobrarle hoy y quién no cumplió, para los dos roles y con enlace a la lista ya filtrada', () => {
  const env = mundo();
  assert.deepEqual(env.alertas(), []);
  env.anotar({ promesa_fecha: '2026-12-22', promesa_cop: 1000000 });
  assert.deepEqual(env.alertas(), [], 'todavía no es el día');
  env.dia(22);
  const uno = ['amarillo: CLIENTE UNO prometió pagar hoy → cartera/porcobrar?cobro=hoy'];
  assert.deepEqual(env.alertas(), uno); assert.deepEqual(env.alertas(env.admin), uno);
  env.anotar({ cliente_id: DOS, promesa_fecha: '2026-12-22' });
  assert.deepEqual(env.alertas(), ['amarillo: Hoy prometieron pagar: 2 clientes → cartera/porcobrar?cobro=hoy']);
  env.pagar({ cliente_id: DOS, monto: 100000 });
  env.dia(23);
  assert.deepEqual(env.alertas(), ['rojo: CLIENTE UNO no cumplió lo que prometió pagar → cartera/porcobrar?cobro=incumplidas']);
  env.anotar({ cliente_id: DOS, promesa_fecha: '2026-12-23', promesa_cop: 1000000 }); env.dia(24);
  assert.deepEqual(env.alertas(env.admin), ['rojo: No cumplieron lo que prometieron pagar: 2 clientes → cartera/porcobrar?cobro=incumplidas']);
});

test('corregir y anular: cada quien lo suyo; el administrador, cualquiera', () => {
  const env = mundo(), suya = env.anotar({ nota: 'consigna el 28', promesa_fecha: '2026-12-28', promesa_cop: 1000000 }).id, ajena = env.anotar({ cliente_id: DOS, nota: 'dice que ya pagó' }, env.admin).id;
  assert.deepEqual([env.historial(UNO)[0].puede, env.historial(DOS)[0].puede, env.historial(UNO, env.admin)[0].puede, env.historial(DOS)[0].usuario], [true, false, true, 'Administrador']);
  ['editarCobro', 'anularCobro'].forEach((a) => assert.equal(env.falla(a, { id: ajena, nota: 'x' }, env.asis), 'FORBIDDEN'));
  assert.match(env.api('anularCobro', { id: ajena }, env.asis).error, /^Esa anotación la hizo Administrador\. Solo esa persona o el administrador/);
  env.ok('editarCobro', { id: suya, como: 'persona', promesa_cop: 1500000 }, env.asis);
  assert.equal(env.aviso(), 'Asistente: corrigió el cobro del 20-dic-2026 a CLIENTE UNO, en persona: "consigna el 28". Prometió pagar $1.500.000 el 28-dic-2026');
  assert.deepEqual([env.cobro().como, env.cobro().promesa.cop, env.cobro().promesa.fecha], ['persona', 1500000, '2026-12-28']);
  const n = env.filas('bitacora').length;
  env.ok('editarCobro', { id: suya, como: 'persona', nota: 'consigna el 28', promesa_fecha: '2026-12-28', promesa_cop: 1500000 }, env.asis);
  assert.equal(env.filas('bitacora').length, n, 'sin cambios no queda constancia');
  env.ok('editarCobro', { id: suya, promesa_fecha: '' }, env.asis);
  assert.deepEqual([env.cobro().promesa, env.fila('cobros', suya).promesa_cop], [null, ''], 'al quitar la fecha se quita la promesa entera');
  env.ok('editarCobro', { id: ajena, nota: 'revisado: no ha pagado' }); // el administrador
  env.ok('anularCobro', { id: suya });
  assert.deepEqual([env.cobro(), env.historial().length, env.filas('cobros').length], [null, 0, 2], 'nada se borra: queda anulada');
  assert.match(env.api('anularCobro', { id: suya }, env.admin).error, /ya estaba anulada/);
  assert.equal(env.falla('editarCobro', { id: suya, nota: 'x' }), 'VALIDATION');
  assert.equal(env.falla('anularCobro', { id: 'CR-999999' }), 'VALIDATION');
});

test('lo que no se puede anotar', () => {
  const env = mundo(), no = (d, que) => { const r = env.api('anotarCobro', Object.assign({ cliente_id: UNO, como: 'llamada' }, d), env.asis); assert.deepEqual([r.ok, r.code], [false, 'VALIDATION'], JSON.stringify(d)); assert.match(r.error, que); };
  no({ como: '' }, /Diga cómo le cobró/); no({ como: 'carta' }, /Diga cómo le cobró/); no({ como: 'constructor' }, /Diga cómo le cobró/);
  no({ promesa_fecha: '2026-12-19' }, /ya había pasado/); no({ promesa_fecha: '2028-01-01' }, /más de un año/); no({ promesa_fecha: 'mañana' }, /./);
  no({ promesa_cop: 100000 }, /para qué día/); no({ promesa_fecha: '2026-12-22', promesa_cop: 0 }, /./); no({ promesa_fecha: '2026-12-22', promesa_cop: -5 }, /./);
  no({ cliente_id: 'TE-000099' }, /No existe el cliente/); no({ cliente_id: '' }, /./);
  assert.equal(env.filas('cobros').length, 0);
  assert.equal(env.anotar({ promesa_fecha: '2026-12-20' }).nuevo, true, 'para hoy mismo, sí');
  // Al corregir una vieja no se le reclama la fecha que ya tenía
  env.dia(28); env.ok('editarCobro', { id: 'CR-000001', nota: 'no contesta' }, env.asis);
});

test('nada de los cobros ni del cupo llega al documento del cliente, y al unir dos fichas se pasan a la que queda', () => {
  const env = mundo();
  env.anotar({ nota: 'dice que está sin plata', promesa_fecha: '2026-12-21', promesa_cop: 777000 }); env.ok('guardarTercero', { id: UNO, cupo_cop: 8888000 });
  [env.admin, env.asis].forEach((s) => assert.doesNotMatch(JSON.stringify(env.ok('datosEstadoCuenta', { cliente_id: UNO }, s)), /sin plata|777000|8888000|cupo|cobro|promesa/));
  env.ok('unirTerceros', { id: DOS, repetidos: [UNO], confirmar_unir: true });
  assert.deepEqual([env.cobro(DOS).promesa.cop, env.historial(DOS).length, env.fila('terceros', DOS).cupo_cop], [777000, 1, 8888000]);
});

// ---------- Cupo ----------

const linea = (n, precio) => ({ equipo_id: 'EQ-00000' + n, precio_cop: precio });
const vender = (env, d, s) => env.api('crearVenta', Object.assign({ cliente_id: UNO, tipo: 'credito', lineas: [linea(4, 1500000)], pagos: [] }, d), s || env.asis);

test('el cupo lo pone solo el administrador; vacío es sin límite', () => {
  const env = mundo(), cupo = () => env.ok('getTercero', { id: UNO }, env.asis).tercero.cupo_cop;
  assert.equal(cupo(), '');
  assert.equal(vender(env, {}).ok, true, 'sin cupo no pregunta nada');
  env.ok('guardarTercero', { id: UNO, cupo_cop: 5000000 });
  assert.equal(cupo(), 5000000, 'el asistente sí lo ve');
  env.api('guardarTercero', { id: UNO, cupo_cop: 90000000 }, env.asis);
  assert.equal(cupo(), 5000000, 'pero no lo cambia');
  env.ok('guardarTercero', { id: UNO, ciudad: 'BOGOTÁ' }); assert.equal(cupo(), 5000000);
  env.ok('guardarTercero', { id: UNO, cupo_cop: 0 }); assert.equal(cupo(), 0);
  assert.equal(vender(env, { lineas: [linea(5, 2300000)] }).campo, 'confirmar_cupo', '0 no es sin límite: es no venderle a crédito');
  ['mucho', -1].forEach((v) => assert.equal(env.falla('guardarTercero', { id: UNO, cupo_cop: v }), 'VALIDATION'));
  env.ok('guardarTercero', { id: UNO, cupo_cop: '' }); assert.equal(cupo(), '');
});

test('si con la venta pasa de su cupo, pide confirmar; al administrador le llegan las cifras de lo que hizo el asistente', () => {
  const env = mundo(); // debe 3.300.000
  env.ok('guardarTercero', { id: UNO, cupo_cop: 4500000 });
  assert.equal(vender(env, { lineas: [linea(4, 1200000)] }).ok, true, 'justo en el cupo');
  const antes = env.filas('ventas').length, r = vender(env, { lineas: [linea(5, 2300000)] });
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_cupo']);
  assert.equal(r.error, 'CLIENTE UNO quedaría debiendo $6.800.000 y su cupo es de $4.500.000: se pasa en $2.300.000.\n¿Dejar esta factura a crédito? Le llega un aviso al administrador.');
  assert.equal(env.filas('ventas').length, antes, 'no se guardó nada');
  assert.equal(vender(env, { lineas: [linea(5, 2300000)], confirmar_cupo: true }).ok, true);
  assert.match(env.aviso(), /^Asistente: vendió .* a crédito: debe \$2\.300\.000\)\. Queda debiendo \$6\.800\.000 y su cupo es de \$4\.500\.000: se pasa en \$2\.300\.000$/);
  assert.equal(vender(env, { tipo: 'contado', lineas: [linea(6, 3200000)], pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 3200000 }] }).ok, true, 'de contado no pregunta');
});

test('cuenta lo que abona con la venta y su plata a favor; al administrador le basta confirmar', () => {
  const env = mundo();
  env.ok('guardarTercero', { id: UNO, cupo_cop: 4000000 });
  assert.equal(vender(env, { pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 800000 }] }).ok, true, 'queda debiendo 700.000 de esta: justo');
  env.ok('guardarTercero', { id: DOS, cupo_cop: 1000000 });
  env.pagar({ cliente_id: DOS, monto: 3800000 }); // le quedan 500.000 a favor
  const r = vender(env, { cliente_id: DOS, lineas: [linea(5, 1600000)], confirmar_minimo: true }, env.admin);
  assert.equal(r.campo, 'confirmar_cupo');
  assert.equal(r.error, 'CLIENTE DOS quedaría debiendo $1.100.000 y su cupo es de $1.000.000: se pasa en $100.000.\n¿Dejar esta factura a crédito?');
  assert.equal(vender(env, { cliente_id: DOS, lineas: [linea(5, 1500000)], confirmar_minimo: true }, env.admin).ok, true, 'con 500.000 a favor, 1.500.000 cabe');
});

test('estar en rojo no hace preguntar (el semáforo solo avisa); si además se pasa del cupo, la pregunta lo dice', () => {
  const env = mundo(); env.dia(31, '12:00:00'); env.reloj('2027-01-05T10:00:00-05:00'); // la primera factura cumple 35 días
  let r = vender(env, {});
  assert.equal(r.ok, true, 'sin cupo no pregunta');
  assert.match(env.aviso(), /a crédito: debe \$1\.500\.000\)\. Ya debía \$3\.300\.000, desde hace 35 días: está en rojo$/, 'pero al administrador le llega');
  env.ok('anularVenta', { id: r.data.id, motivo: 'prueba' });
  env.ok('guardarTercero', { id: UNO, cupo_cop: 4800000 });
  r = vender(env, {}); assert.equal(r.ok, true, 'ni con cupo, mientras no se pase'); env.ok('anularVenta', { id: r.data.id, motivo: 'prueba' });
  env.ok('guardarTercero', { id: UNO, cupo_cop: 4000000 });
  r = vender(env, {});
  assert.deepEqual([r.campo, r.error], ['confirmar_cupo', 'CLIENTE UNO está en rojo: ya debe $3.300.000, desde hace 35 días.\nCon esta factura quedaría debiendo $4.800.000 y su cupo es de $4.000.000: se pasa en $800.000.\n¿Dejar esta factura a crédito? Le llega un aviso al administrador.']);
  r = vender(env, { confirmar_cupo: true });
  assert.equal(r.ok, true);
  assert.match(env.aviso(), /\. Ya debía \$3\.300\.000, desde hace 35 días: está en rojo\. Queda debiendo \$4\.800\.000 y su cupo es de \$4\.000\.000: se pasa en \$800\.000$/);
  assert.equal(vender(env, { cliente_id: DOS, lineas: [linea(5, 2300000)] }).ok, true, 'el otro lleva 26 días: no está en rojo');
});

test('si en Control se dice que el asistente no puede, no puede, y al administrador le llega que lo intentó', () => {
  const env = mundo();
  env.ok('guardarTercero', { id: UNO, cupo_cop: 4000000 }); env.ok('guardarParametros', { valores: { cupo_asistente: false } });
  const n = env.filas('ventas').length, r = vender(env, { confirmar_cupo: true });
  assert.equal(r.code, 'VALIDATION');
  assert.equal(r.error, 'CLIENTE UNO quedaría debiendo $4.800.000 y su cupo es de $4.000.000: se pasa en $800.000.\nCóbrela de contado o pídale al administrador que haga esta venta.');
  assert.equal(env.filas('ventas').length, n);
  assert.equal(env.aviso(), 'Asistente: quiso venderle a crédito $1.500.000 a CLIENTE UNO y no se le permitió. Quedaría debiendo $4.800.000 y su cupo es de $4.000.000: se pasa en $800.000');
  assert.equal(env.filas('bitacora').pop().accion, 'pasoDelCupo');
  assert.equal(vender(env, {}, env.admin).campo, 'confirmar_cupo', 'al administrador se le pregunta');
  assert.equal(vender(env, { confirmar_cupo: true }, env.admin).ok, true);
});

test('la consignación no cuenta en el cupo mientras no la venda; al cerrarla a crédito, sí', () => {
  const env = mundo();
  env.ok('guardarTercero', { id: UNO, cupo_cop: 4000000 });
  const e = env.ok('entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000004', precio_pactado: 1500000 }] }, env.asis), ids = e.ids || env.filas('consignaciones').map((c) => c.id);
  const f = env.ok('getTercero', { id: UNO }, env.asis);
  assert.deepEqual([f.saldo, f.consignaciones, f.consignacion_cop, f.tercero.cupo_cop], [3300000, 1, 1500000, 4000000]);
  let r = env.api('venderConsignacion', { ids, tipo: 'credito', pagos: [] }, env.asis);
  assert.equal(r.campo, 'confirmar_cupo'); assert.match(r.error, /quedaría debiendo \$4\.800\.000 y su cupo es de \$4\.000\.000/);
  assert.equal(env.fila('consignaciones', ids[0]).estado, 'en_consignacion');
  r = env.api('venderConsignacion', { ids, tipo: 'credito', pagos: [], confirmar_cupo: true }, env.asis);
  assert.equal(r.ok, true); assert.match(env.aviso(), /Queda debiendo \$4\.800\.000 y su cupo es de \$4\.000\.000: se pasa en \$800\.000$/);
});

test('pasar una factura de contado a crédito también pregunta; cambiarle otra cosa, no', () => {
  const env = mundo(), v = vender(env, { tipo: 'contado', pagos: [{ medio_id: env.cuenta('Efectivo'), monto: 1500000 }] }).data.id;
  env.ok('guardarTercero', { id: UNO, cupo_cop: 3000000 });
  assert.equal(env.api('editarVenta', { id: v, observacion: 'nota' }, env.admin).ok, true);
  assert.equal(env.api('editarVenta', { id: v, tipo: 'credito' }, env.admin).ok, true, 'pagada: no queda debiendo nada de esa');
  env.ok('editarVenta', { id: v, tipo: 'contado' });
  const r = env.api('editarVenta', { id: v, tipo: 'credito', lineas: [{ id: env.filas('venta_lineas').find((l) => l.venta_id === v).id, precio_cop: 1900000 }] }, env.admin);
  assert.equal(r.campo, 'confirmar_cupo'); assert.match(r.error, /quedaría debiendo \$3\.700\.000 y su cupo es de \$3\.000\.000/);
  assert.equal(env.fila('ventas', v).tipo, 'contado');
});

test('el Excel de cargas no se queda esperando una confirmación por el cupo', () => {
  const env = mundo();
  env.ok('guardarTercero', { id: UNO, cupo_cop: 1000000 });
  const r = env.ok('cargarDatos', { hojas: { ventas: [{ fila: 6, cliente: 'CLIENTE UNO', fecha: '2026-12-18', imei: '350000000000004', precio: 1500000, forma: 'Crédito' }] }, aplicar: true }).hojas[0];
  assert.deepEqual([r.problemas, r.cambios.length, env.filas('ventas').pop().saldo], [[], 1, 1500000]);
});
