'use strict';
/**
 * Préstamos y plan de capital: interés causado, pagos, dinero nuevo, plan contra real y permisos. Datos ficticios.
 * Hoy = 2026-12-20. Préstamo de ejemplo: $80.000.000 al 3 % mensual desde el 20 de agosto → $2.400.000 por mes completo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const EJEMPLO = { nombre: 'Préstamo ejemplo', acreedor_id: 'TE-000002', capital: 80000000, tasa_mensual: 0.03, fecha_inicio: '2026-08-20' };
const crear = (env, extra) => env.ok('guardarPrestamo', Object.assign({}, EJEMPLO, extra));
const ver = (env, id) => env.ok('getPrestamos', {}).prestamos.find((p) => p.id === id);
const mensaje = (env, accion, datos) => env.api(accion, datos, env.admin).error;
const vivos = (filas) => filas.filter((f) => f.anulado !== true);
/** Una fila del plan en texto: 'mes abono interés saldo' */
const enTexto = (plan) => plan.map((f) => [f.periodo, f.abono_capital, f.interes, f.saldo].join(' '));

test('interés causado: cuatro meses completos más lo que ya se debía', () => {
  const env = base();
  const p = crear(env, { interes_pendiente: 500000 });
  // 20-ago → 20-dic = 4 meses × (80.000.000 × 3 %) = 4 × 2.400.000 = 9.600.000
  assert.equal(p.interes_mes, 2400000);
  assert.equal(p.interes_causado, 9600000);
  assert.equal(p.interes_pagado, 0);
  assert.equal(p.interes_pendiente, 500000 + 9600000);
  assert.equal(p.interes_inicial, 500000);
  assert.equal(p.saldo_capital, 80000000, 'sin decir otra cosa, se debe todo el capital');
  assert.equal(p.proximo_corte, '2027-01-20');
  assert.equal(p.acreedor, 'PROVEEDOR UNO');
  const r = env.ok('getPrestamos', {});
  assert.deepEqual([r.deuda_total, r.interes_mes_total, r.interes_pendiente_total, r.mes_actual, r.hoy], [80000000, 2400000, 10100000, '2026-12', '2026-12-20']);
});

test('un abono a capital baja el interés desde su fecha (días/30)', () => {
  const env = base();
  const p = crear(env);
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-12-05', cuenta_id: env.cuenta('Bancolombia'), interes: 8000000, capital: 10000000 });
  // 20-ago → 20-nov: 3 meses de 80 M           = 7.200.000
  // 20-nov →  5-dic: 15 días de 80 M: 2.400.000 × 15/30 = 1.200.000
  //  5-dic → 20-dic: 15 días de 70 M: 2.100.000 × 15/30 = 1.050.000
  assert.equal(d.interes_causado, 7200000 + 1200000 + 1050000);
  assert.equal(d.interes_pagado, 8000000);
  assert.equal(d.interes_pendiente, 9450000 - 8000000);
  assert.equal(d.saldo_capital, 70000000);
  assert.equal(d.capital_pagado, 10000000);
  assert.equal(d.interes_mes, 2100000);
  assert.deepEqual(d.pagos.map((x) => [x.fecha, x.interes, x.capital, x.cuenta, x.usuario].join()), ['2026-12-05,8000000,10000000,Bancolombia,Administrador']);
});

test('partes de mes: días/30, sin pasar de un mes completo ni cobrar dos veces el día 31', () => {
  const env = base(), m = env.ctx.prestamosMeses_;
  assert.equal(m('2026-12-05', '2026-12-20'), 0.5, '15 días');
  assert.equal(m('2026-10-20', '2026-11-19'), 1, '30 días de un mes de 31: ya es el mes completo');
  assert.equal(m('2026-10-20', '2026-11-20'), 1, 'y el día 31 no suma más');
  assert.equal(m('2027-01-31', '2027-02-27'), 0.9, 'febrero: 27 días');
  assert.equal(m('2027-01-31', '2027-02-28'), 1, 'febrero termina el 28: mes completo');
  assert.equal(m('2027-01-31', '2027-03-31'), 2);
  assert.equal(m('2026-12-20', '2026-12-20'), 0);
  // 100.000.000 al 4 % desde el 5 de diciembre: 4.000.000 × 15/30
  assert.equal(crear(env, { capital: 100000000, tasa_mensual: 0.04, fecha_inicio: '2026-12-05' }).interes_causado, 2000000);
});

test('el interés es gasto financiero; el capital baja la deuda y no es gasto; los dos pagan 4x1000', () => {
  const env = base();
  const p = crear(env), banco = env.cuenta('Bancolombia');
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 2400000, capital: 5000000, nota: 'cuota' });
  const gastos = env.filas('gastos').map((g) => [g.valor, g.clase, g.subcategoria, g.origen, g.ref_id].join());
  // 4x1000: 2.400.000 → 9.600 y 5.000.000 → 20.000
  assert.equal(gastos[0], '2400000,financiero,Intereses de préstamos,interes,PP-000001');
  assert.deepEqual(gastos.slice(1).map((g) => g.split(',').slice(0, 4).join()), ['9600,financiero,4x1000,gmf', '20000,financiero,4x1000,gmf']);
  assert.deepEqual(env.filas('movimientos_caja').map((m) => [m.tipo, m.monto, m.ref_tipo].join()), [
    'gasto,-2400000,gastos', 'gmf,-9600,movimientos_caja', 'prestamo,-5000000,pagos_prestamo', 'gmf,-20000,movimientos_caja'
  ]);
  assert.equal(env.saldo('Bancolombia'), -(2400000 + 9600 + 5000000 + 20000));
  assert.equal(env.filas('pagos_prestamo')[0].gasto_id, env.filas('gastos')[0].id);
  // sin 4x1000 cuando se dice que esa salida no lo cobra
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 100000, capital: 1000000, gmf: false });
  assert.deepEqual(env.filas('gastos').slice(3).map((g) => [g.valor, g.origen].join()), ['100000,interes'], 'ni el interés ni el capital cobran 4x1000');
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'registrarPagoPrestamo').length, 2);
});

test('pago desde la wallet: salen pesos ÷ tasa y los pesos cuadran exactos', () => {
  const env = base();
  const p = crear(env);
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Wallet USDT'), interes: 2400000, capital: 3700000, tasa: 3700 });
  // 2.400.000 ÷ 3.700 = 648,648649 USDT; 3.700.000 ÷ 3.700 = 1.000 USDT
  assert.deepEqual(env.filas('movimientos_caja').map((m) => [m.monto, m.tasa, m.monto_cop].join()), ['-648.648649,3700,-2400000', '-1000,3700,-3700000']);
  assert.equal(env.filas('gastos').length, 1, 'la wallet no cobra 4x1000');
  assert.equal(env.filas('gastos')[0].valor, 2400000);
  assert.equal(env.saldo('Wallet USDT'), -1648.65);
  assert.equal(d.saldo_capital, 80000000 - 3700000);
  assert.equal(env.falla('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Wallet USDT'), interes: 100000, tasa: 37 }), 'VALIDATION', 'tasa imposible');
});

test('anular un pago devuelve la deuda, la caja y el gasto; si ya está conciliado pide confirmar', () => {
  const env = base();
  const p = crear(env);
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-12-05', cuenta_id: env.cuenta('Bancolombia'), interes: 8000000, capital: 10000000, nota: 'cuota' });
  const id = ver(env, p.id).pagos[0].id;
  assert.match(mensaje(env, 'anularPagoPrestamo', { id }), /por qué/);
  const mov = env.filas('movimientos_caja').find((m) => m.tipo === 'gasto');
  env.lock((c) => c.actualizar_('movimientos_caja', c.buscar_('movimientos_caja', 'id', mov.id), { conciliado: true }));
  const r = env.api('anularPagoPrestamo', { id, motivo: 'cuenta equivocada' }, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_conciliado']);
  assert.equal(ver(env, p.id).saldo_capital, 70000000, 'mientras no se confirme, no cambia nada');
  const d = env.ok('anularPagoPrestamo', { id, motivo: 'cuenta equivocada', confirmar_conciliado: true });
  assert.deepEqual([d.saldo_capital, d.interes_causado, d.interes_pendiente, d.pagos.length], [80000000, 9600000, 9600000, 0]);
  assert.equal(d.pagos_anulados[0].nota, 'cuota · Anulado: cuenta equivocada');
  assert.equal(env.saldo('Bancolombia'), 0);
  assert.equal(vivos(env.filas('gastos')).length + vivos(env.filas('movimientos_caja')).length, 0, 'tampoco queda el 4x1000');
  assert.match(mensaje(env, 'anularPagoPrestamo', { id, motivo: 'otra vez' }), /ya estaba anulado/);
});

test('anular un abono a capital: conciliado, plan de la hoja y saldo corregido a mano', () => {
  const env = base();
  const p = crear(env);
  env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 10000000 }] });
  let d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), capital: 10000000 });
  assert.equal(env.filas('plan_capital')[0].real_pagado, 10000000);
  const mov = env.filas('movimientos_caja')[0];
  env.lock((c) => c.actualizar_('movimientos_caja', c.buscar_('movimientos_caja', 'id', mov.id), { conciliado: true }));
  assert.equal(env.falla('anularPagoPrestamo', { id: d.pagos[0].id, motivo: 'x' }), 'CONFIRMAR', 'el movimiento conciliado es el del capital');
  // después del pago alguien corrigió el saldo a 75 M: al anular no puede quedar debiendo 85 M de un préstamo de 80 M
  env.ok('guardarPrestamo', { id: p.id, saldo_capital: 75000000 });
  d = env.ok('anularPagoPrestamo', { id: d.pagos[0].id, motivo: 'x', confirmar_conciliado: true });
  assert.deepEqual([d.saldo_capital, d.capital_pagado], [80000000, 0]);
  assert.equal(env.filas('plan_capital')[0].real_pagado, 0);
  assert.equal(d.plan[0].real_capital, 0);
});

test('préstamo sin fecha de inicio y con su plan ya escrito en la hoja', () => {
  // 90.000.000 al 3 %: 11 abonos de 8.000.000 y uno de 2.000.000 = 12 meses, de dic-2026 a nov-2027
  const filas = [];
  let saldo = 90000000;
  for (let i = 0; i < 12; i++) {
    const mes = 11 + i, abono = i < 11 ? 8000000 : 2000000, interes = Math.round(saldo * 0.03);
    filas.push({
      id: 'PL-0000' + String(i + 1).padStart(2, '0'), prestamo_id: 'PS-000001', periodo: `${2026 + Math.floor(mes / 12)}-${String(mes % 12 + 1).padStart(2, '0')}`,
      abono_capital_plan: abono, interes_plan: interes, saldo_plan: saldo - abono, inicial: saldo, real_pagado: '', editable: true
    });
    saldo -= abono;
  }
  const preparar = (saldoDelMes) => {
    const env = base();
    env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'PRÉSTAMO VIEJO', capital: 90000000, tasa_mensual: 0.03, saldo_capital: 90000000 }]);
    env.sembrar('plan_capital', filas.map((f) => Object.assign({}, f, { saldo_plan: f[saldoDelMes] })));
    return env;
  };
  const env = preparar('saldo_plan');
  const p = ver(env, 'PS-000001');
  assert.deepEqual([p.fecha_inicio, p.interes_causado, p.interes_pendiente, p.proximo_corte], ['', null, null, ''], 'sin fecha no se inventa el interés causado');
  assert.deepEqual([p.interes_mes, p.activo, p.acreedor], [2700000, true, '']);
  assert.equal(p.plan.length, 12);
  assert.ok(p.plan.every((f) => f.estado === 'futuro'));
  assert.deepEqual([enTexto(p.plan)[0], enTexto(p.plan)[11]], ['2026-12 8000000 2700000 82000000', '2027-11 2000000 60000 0']);
  assert.deepEqual([p.fin_estimado, p.saldo_fin_plan], ['2027-11', 0]);
  // si la hoja guardaba el saldo con que empieza cada mes, se lee el mismo plan
  assert.deepEqual(ver(preparar('inicial'), 'PS-000001').plan, p.plan);

  // se puede pagar sin fecha de inicio…
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 2700000, capital: 8000000 });
  assert.deepEqual([d.saldo_capital, d.plan[0].estado, d.plan[0].real_capital, d.plan[0].real_interes, d.plan[0].real_saldo], [82000000, 'cumplido', 8000000, 2700000, 82000000]);
  assert.equal(env.fila('plan_capital', 'PL-000001').real_pagado, 8000000, 'la hoja también queda al día');
  // …y completarla después: 20-nov → 20-dic = 1 mes de 90 M (2.700.000); pendiente = 1.000.000 + 2.700.000 − 2.700.000
  const c = env.ok('guardarPrestamo', { id: p.id, fecha_inicio: '2026-11-20', interes_inicial: 1000000 });
  assert.deepEqual([c.interes_causado, c.interes_pagado, c.interes_pendiente, c.nombre, c.capital], [2700000, 2700000, 1000000, 'PRÉSTAMO VIEJO', 90000000]);
  assert.equal(env.filas('plan_capital').length, 12);
});

test('pagar interés de más queda como interés adelantado, no como pendiente negativo', () => {
  const env = base();
  const p = crear(env);
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 10000000 });
  assert.deepEqual([d.interes_pendiente, d.interes_adelantado], [0, 400000], '10.000.000 − 9.600.000');
  env.reloj('2027-01-20T10:00:00-05:00');
  assert.deepEqual([ver(env, p.id).interes_pendiente, ver(env, p.id).interes_adelantado], [2000000, 0], '2.400.000 del mes − 400.000 que ya estaban');
});

test('lo que se debía sin fecha de inicio se conoce hasta que se paga', () => {
  const env = base();
  const p = crear(env, { fecha_inicio: '', interes_pendiente: 700000 });
  assert.deepEqual([p.interes_causado, p.interes_pendiente], [null, 700000]);
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 700000 });
  assert.equal(d.interes_pendiente, null, 'ya no se sabe cuánto hay: falta la fecha');
  // se debían 3.000.000 y pagó 2.000.000: al poner la fecha de hoy se sigue debiendo 1.000.000
  const q = crear(env, { nombre: 'Con abono', fecha_inicio: '', interes_pendiente: 3000000 });
  assert.equal(env.ok('registrarPagoPrestamo', { prestamo_id: q.id, cuenta_id: env.cuenta('Efectivo'), interes: 2000000 }).interes_pendiente, 1000000);
  assert.equal(env.ok('guardarPrestamo', { id: q.id, fecha_inicio: '2026-12-20' }).interes_pendiente, 1000000);
});

test('plan: interés y saldo mes a mes, sin pasarse del saldo y sin huecos', () => {
  const env = base();
  const p = crear(env, { capital: 30000000, tasa_mensual: 0.02, fecha_inicio: '' });
  // 30 M al 2 %: 600.000 · 20 M: 400.000 · 10 M: 200.000. El último abono se ajusta a lo que falta.
  let d = env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 10000000 }, { periodo: '2027-01', abono_capital: 10000000 }, { periodo: '2027-02', abono_capital: 50000000 }, { periodo: '2027-03', abono_capital: 5000000 }] });
  assert.deepEqual(enTexto(d.plan), ['2026-12 10000000 600000 20000000', '2027-01 10000000 400000 10000000', '2027-02 10000000 200000 0']);
  assert.deepEqual([d.fin_estimado, d.saldo_fin_plan, d.saldo_antes_plan], ['2027-02', 0, 30000000]);
  // enero sin escribir = sin abono: paga el mismo interés
  d = env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2027-02', abono_capital: 20000000 }, { periodo: '2026-12', abono_capital: 5000000 }] });
  assert.deepEqual(enTexto(d.plan), ['2026-12 5000000 600000 25000000', '2027-01 0 500000 25000000', '2027-02 20000000 500000 5000000']);
  assert.deepEqual([d.fin_estimado, d.saldo_fin_plan], ['', 5000000], 'el plan no alcanza: quedarían debiendo 5 M');
  assert.equal(env.filas('plan_capital').length, 3, 'se reutiliza la fila de cada mes');
  // más corto: la fila que sobra queda en cero y no se muestra
  d = env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 30000000 }] });
  assert.deepEqual(enTexto(d.plan), ['2026-12 30000000 600000 0']);
  assert.equal(env.filas('plan_capital').length, 3);
  assert.equal(env.falla('guardarPlan', { prestamo_id: p.id, filas: [] }), 'VALIDATION');
  assert.match(mensaje(env, 'guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2027-01', abono_capital: 1 }, { periodo: '2027-01', abono_capital: 2 }] }), /ene-2027 está dos veces/);
  assert.match(mensaje(env, 'guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-11', abono_capital: 1000 }] }), /de este mes en adelante/);
  assert.equal(env.falla('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2060-01', abono_capital: 1000 }] }), 'VALIDATION');
  assert.equal(env.falla('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2027-01', abono_capital: -5 }] }), 'VALIDATION');
});

test('plan contra real: cumplido, parcial, atrasado y futuro; al ponerse al día deja de estar atrasado', () => {
  const env = base();
  const efectivo = env.cuenta('Efectivo');
  const dia = (iso) => env.reloj(iso + 'T10:00:00-05:00');
  const estados = (d) => d.plan.slice(0, 6).map((f) => f.periodo.slice(5) + ' ' + f.estado + (f.otro_mes ? '*' : '')).join(', ');
  dia('2026-08-20');
  const p = crear(env);
  // 80 M al 3 %, abonos de 8 M desde septiembre: el plan queda en 72, 64, 56, 48… millones
  const filas = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'].map((periodo) => ({ periodo, abono_capital: 8000000 }));
  let d = env.ok('guardarPlan', { prestamo_id: p.id, filas });
  assert.equal(enTexto(d.plan)[4], '2026-12 8000000 1680000 48000000', 'dic: empieza en 56 M × 3 %');
  dia('2026-09-20');
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 2400000, capital: 8000000 });
  dia('2026-10-20');
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 2160000, capital: 3000000 }); // faltaron 5 M
  dia('2026-12-20');
  d = ver(env, p.id);
  assert.equal(estados(d), '08 cumplido, 09 cumplido, 10 parcial, 11 atrasado, 12 futuro, 01 futuro', 'en agosto todavía no se había cumplido ningún mes de interés');
  assert.deepEqual(d.plan.slice(0, 6).map((f) => f.real_saldo), [80000000, 72000000, 69000000, 69000000, 69000000, null]);
  assert.equal(d.fin_estimado, '', 'con lo que se debe hoy, el plan guardado ya no alcanza');
  assert.equal(d.saldo_fin_plan, 69000000 - 7 * 8000000);
  // se pone al día: 5 M de octubre + 8 M de noviembre + 8 M de diciembre; interés de dos meses de 69 M = 4.140.000
  d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 4140000, capital: 21000000 });
  assert.equal(estados(d), '08 cumplido, 09 cumplido, 10 cumplido*, 11 cumplido*, 12 cumplido, 01 futuro');
  assert.deepEqual([d.saldo_capital, d.plan[4].saldo, d.interes_pendiente, d.fin_estimado], [48000000, 48000000, 0, '2027-06']);
  // guardar de nuevo no toca los meses pasados, aunque lleguen en los datos
  const antes = enTexto(d.plan).slice(0, 4);
  d = env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-10', abono_capital: 1 }, { periodo: '2026-12', abono_capital: 1000000 }, { periodo: '2027-01', abono_capital: 48000000 }] });
  assert.deepEqual(enTexto(d.plan).slice(0, 4), antes);
  // diciembre empezó en 69 M (2.070.000 de interés) y ya se abonaron 21 M: el plan del mes no puede ser menos que eso
  assert.deepEqual(enTexto(d.plan).slice(4), ['2026-12 21000000 2070000 48000000', '2027-01 48000000 1440000 0']);
});

test('lo que sobra de un mes cubre primero el atraso más viejo y alcanza una sola vez', () => {
  const env = base();
  const efectivo = env.cuenta('Efectivo');
  const dia = (iso) => env.reloj(iso + 'T10:00:00-05:00');
  const estados = (d) => d.plan.filter((f) => f.estado !== 'futuro').map((f) => f.periodo.slice(5) + ' ' + f.estado + (f.otro_mes ? '*' : '')).join(', ');
  const plan = (p, meses) => env.ok('guardarPlan', { prestamo_id: p.id, filas: meses.map((periodo) => ({ periodo, abono_capital: 8000000 })) });
  const pagar = (p, interes, capital) => env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes, capital });

  // sin interés: el 20 de diciembre paga su mes y uno de los dos atrasados
  dia('2026-10-20');
  const a = crear(env, { nombre: 'Sin interés', tasa_mensual: 0, fecha_inicio: '' });
  plan(a, ['2026-10', '2026-11', '2026-12', '2027-01']);
  dia('2026-12-20');
  assert.equal(estados(pagar(a, 0, 16000000)), '10 cumplido*, 11 atrasado, 12 cumplido');
  assert.equal(estados(pagar(a, 0, 3000000)), '10 cumplido*, 11 parcial*, 12 cumplido', '3 M más: noviembre queda a medias');

  // solo interés (2.400.000 al mes): paga el de diciembre y uno más
  dia('2026-09-20');
  const b = crear(env, { nombre: 'Solo interés' });
  pagar(b, 2400000);
  dia('2026-10-01');
  env.ok('guardarPlan', { prestamo_id: b.id, filas: [{ periodo: '2026-10' }, { periodo: '2026-11' }, { periodo: '2026-12' }] });
  dia('2026-12-20');
  assert.equal(estados(pagar(b, 4800000)), '10 cumplido*, 11 atrasado, 12 cumplido', 'lo de septiembre ya estaba pago antes del plan');

  // si al empezar ya se debían intereses, lo que se paga de más va primero a esa deuda
  dia('2026-09-20');
  const c = crear(env, { nombre: 'Con deuda vieja', interes_pendiente: 2400000 });
  pagar(c, 2400000);
  dia('2026-10-01');
  env.ok('guardarPlan', { prestamo_id: c.id, filas: [{ periodo: '2026-10' }, { periodo: '2026-11' }, { periodo: '2026-12' }] });
  dia('2026-12-20');
  assert.equal(estados(pagar(c, 4800000)), '10 atrasado, 11 atrasado, 12 cumplido');
  assert.equal(ver(env, c.id).interes_pendiente, 4800000, 'dos meses: octubre y noviembre');

  // un pago después de terminado el plan también pone al día
  dia('2026-10-20');
  const e = crear(env, { nombre: 'Plan corto', tasa_mensual: 0, fecha_inicio: '' });
  plan(e, ['2026-10', '2026-11']);
  dia('2026-12-20');
  assert.equal(estados(pagar(e, 0, 8000000)), '10 cumplido*, 11 atrasado');
});

test('un abono a mitad de mes no deja el mes parcial por pagar menos interés que el planeado', () => {
  const env = base();
  env.reloj('2026-11-21T10:00:00-05:00');
  const p = crear(env);
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 7280000 }); // 3 meses y 1 día: al día
  env.reloj('2026-12-20T10:00:00-05:00');
  env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 10000000 }, { periodo: '2027-01', abono_capital: 70000000 }] });
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-12-05', cuenta_id: env.cuenta('Efectivo'), capital: 10000000 });
  // interés real del mes 20-nov → 20-dic: 1.200.000 + 1.050.000 = 2.250.000; el plan decía 2.400.000
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 2250000 });
  assert.equal(d.plan[0].interes, 2400000);
  assert.equal(d.plan[0].estado, 'cumplido');
});

test('un abono grande después no perdona el interés que faltó antes, y acorta el plan', () => {
  const env = base();
  env.reloj('2026-09-20T10:00:00-05:00');
  const p = crear(env), efectivo = env.cuenta('Efectivo');
  env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-09' }, { periodo: '2026-12', abono_capital: 40000000 }, { periodo: '2027-01', abono_capital: 40000000 }] });
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 1500000 }); // de 2.400.000
  env.reloj('2026-12-20T10:00:00-05:00');
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-12-05', cuenta_id: efectivo, capital: 70000000 });
  assert.equal(d.plan[0].estado, 'parcial', 'en septiembre se debían 80 M, aunque hoy se deban 10 M');
  assert.deepEqual([d.fin_estimado, d.saldo_fin_plan], ['2027-01', 0], 'quedan 10 M y el abono de enero era de 40 M');
});

test('mes en curso sin nada por pagar todavía: es futuro, no cumplido', () => {
  const env = base();
  const p = crear(env, { fecha_inicio: '2026-12-10' });
  const d = env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12' }, { periodo: '2027-01', abono_capital: 80000000 }] });
  assert.deepEqual(d.plan.map((f) => f.estado), ['futuro', 'futuro'], 'el primer mes de interés se completa el 10 de enero');
});

test('al ajustar el saldo o la tasa se recalcula el plan que falta, con los mismos abonos', () => {
  const env = base();
  const p = crear(env, { capital: 30000000, tasa_mensual: 0.02, fecha_inicio: '' });
  const filas = ['2026-12', '2027-01', '2027-02'].map((periodo) => ({ periodo, abono_capital: 10000000 }));
  env.ok('guardarPlan', { prestamo_id: p.id, filas });
  let d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.03 });
  assert.deepEqual(enTexto(d.plan), ['2026-12 10000000 900000 20000000', '2027-01 10000000 600000 10000000', '2027-02 10000000 300000 0']);
  d = env.ok('guardarPrestamo', { id: p.id, saldo_capital: 15000000 });
  assert.deepEqual(enTexto(d.plan), ['2026-12 10000000 450000 5000000', '2027-01 5000000 150000 0']);
  assert.equal(env.filas('plan_capital').length, 3);
  assert.equal(d.capital_pagado, 15000000);
  // febrero ya no hace parte del plan: si la deuda vuelve a subir no aparece como un mes sin abono (19.000.000 × 3 % = 570.000; 9.000.000 × 3 % = 270.000)
  d = env.ok('guardarPrestamo', { id: p.id, entrada: { cuenta_id: env.cuenta('Efectivo'), monto: 4000000 } });
  assert.deepEqual(enTexto(d.plan), ['2026-12 10000000 570000 9000000', '2027-01 5000000 270000 4000000']);
  assert.deepEqual([d.fin_estimado, d.saldo_fin_plan], ['', 4000000]);
});

test('dinero que entra: al crear el préstamo y cuando prestan más', () => {
  const env = base();
  const banco = env.cuenta('Bancolombia'), efectivo = env.cuenta('Efectivo');
  let p = crear(env, { fecha_inicio: undefined, entrada: { cuenta_id: banco, monto: 80000000 } });
  assert.deepEqual([p.fecha_inicio, p.saldo_capital, p.interes_causado, p.capital_pagado], ['2026-12-20', 80000000, 0, 0], 'el interés se cuenta desde que entró el dinero');
  assert.deepEqual(p.entradas.map((e) => [e.fecha, e.monto, e.cuenta].join()), ['2026-12-20,80000000,Bancolombia']);
  assert.equal(p.pagos.length, 0, 'una entrada no es un pago');
  assert.equal(env.saldo('Bancolombia'), 80000000, 'lo que entra no cobra 4x1000');
  assert.equal(env.filas('gastos').length, 0);
  assert.match(mensaje(env, 'guardarPrestamo', { nombre: 'Otro', capital: 1000000, tasa_mensual: 0, entrada: { cuenta_id: banco, monto: 8000000 } }), /Revise los dos valores/);
  assert.match(mensaje(env, 'guardarPrestamo', { nombre: 'Otro', capital: 1000000, tasa_mensual: 0, entrada: { cuenta_id: banco, monto: 1000001 } }), /Revise los dos valores/, 'en pesos no hay redondeos');

  // en uno que ya existe: 20 M más el 5 de diciembre
  p = crear(env, { nombre: 'Con ampliación' });
  p = env.ok('guardarPrestamo', { id: p.id, entrada: { cuenta_id: efectivo, monto: 20000000, fecha: '2026-12-05' } });
  // 7.200.000 + 1.200.000 (15 días de 80 M) + 1.500.000 (15 días de 100 M)
  assert.deepEqual([p.capital, p.saldo_capital, p.interes_causado, p.capital_pagado, p.interes_mes], [100000000, 100000000, 9900000, 0, 3000000]);
  assert.equal(env.saldo('Efectivo'), 20000000);
  // y se puede anular como cualquier movimiento
  p = env.ok('anularPagoPrestamo', { id: p.entradas[0].id, motivo: 'no llegó' });
  assert.deepEqual([p.capital, p.saldo_capital, p.interes_causado, p.entradas.length], [80000000, 80000000, 9600000, 0]);
  assert.equal(env.saldo('Efectivo'), 0);
  // una entrada no es un abono negativo del mes: el plan parte de todo lo que se debe
  p = env.ok('guardarPrestamo', { id: p.id, entrada: { cuenta_id: efectivo, monto: 20000000 } });
  p = env.ok('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 10000000 }] });
  assert.deepEqual([enTexto(p.plan)[0], p.plan[0].real_capital], ['2026-12 10000000 3000000 90000000', 0]);
  assert.equal(p.entradas[0].fecha, '2026-12-20', 'sin fecha: hoy, no el día en que empezó el préstamo');
  // la entrada de un préstamo nuevo lleva la fecha desde la que se cuentan los intereses
  p = crear(env, { nombre: 'Del diez', fecha_inicio: '2026-12-10', entrada: { cuenta_id: efectivo, monto: 80000000 } });
  assert.deepEqual([p.entradas[0].fecha, p.interes_causado], ['2026-12-10', 800000], '10 días: 2.400.000 × 10/30');
  assert.match(mensaje(env, 'guardarPrestamo', { id: p.id, entrada: { cuenta_id: efectivo, monto: 1000, fecha: '2026-12-09' } }), /antes de la fecha/);
  env.ok('guardarPrestamo', { id: p.id, activo: false, confirmar_archivar: true });
  assert.match(mensaje(env, 'guardarPrestamo', { id: p.id, entrada: { cuenta_id: efectivo, monto: 1000 } }), /archivado/);
  // si ya se abonó de ese dinero, primero hay que anular los abonos
  p = env.ok('guardarPrestamo', { nombre: 'Corto', capital: 5000000, tasa_mensual: 0.01, entrada: { cuenta_id: env.cuenta('Wallet USDT'), monto: 1351.35, tasa: 3700 } });
  assert.deepEqual([p.entradas[0].monto, p.entradas[0].usdt, p.entradas[0].tasa], [5000000, 1351.35, 3700], '1.351,35 × 3.700 = 4.999.995: se debe el valor del préstamo');
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, capital: 1000000 });
  assert.match(mensaje(env, 'anularPagoPrestamo', { id: p.entradas[0].id, motivo: 'x' }), /entraron \$5\.000\.000 y se deben \$4\.000\.000\. Anule primero esos abonos/);
});

test('anular el dinero de un préstamo nuevo lo deja en cero, y se puede volver a registrar', () => {
  const env = base();
  // 16.438,36 USDT × 3.650 = 60.000.014: catorce pesos más que el préstamo, y aun así se puede anular
  let p = crear(env, { capital: 60000000, tasa_mensual: 0.02, fecha_inicio: undefined, entrada: { cuenta_id: env.cuenta('Wallet USDT'), monto: 16438.36, tasa: 3650 } });
  assert.deepEqual([p.capital, p.saldo_capital, env.saldo('Wallet USDT')], [60000000, 60000000, 16438.36]);
  p = env.ok('anularPagoPrestamo', { id: p.entradas[0].id, motivo: 'era en pesos' });
  assert.deepEqual([p.capital, p.saldo_capital, p.interes_mes, env.saldo('Wallet USDT')], [0, 0, 0, 0]);
  // había entrado 10 días antes: desde ese día se cuentan los intereses (10/30 de 1.200.000)
  p = env.ok('guardarPrestamo', { id: p.id, entrada: { cuenta_id: env.cuenta('Bancolombia'), monto: 60000000, fecha: '2026-12-10' } });
  assert.deepEqual([p.capital, p.saldo_capital, p.interes_mes, env.saldo('Bancolombia')], [60000000, 60000000, 1200000, 60000000]);
  assert.deepEqual([p.fecha_inicio, p.interes_pendiente, p.proximo_corte, p.entradas[0].nota], ['2026-12-10', 400000, '2027-01-10', 'Dinero del préstamo']);
});

test('tasa nueva desde un día: lo de antes sigue con la vieja y el día de corte no se mueve', () => {
  const env = base();
  const p = crear(env);
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 2400000 });
  // el 5 de diciembre bajó al 2 %: 3 meses y medio al 3 % = 8.400.000; medio mes al 2 % = 800.000; menos 2.400.000 pagados
  let d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.02, tasa_desde: '2026-12-05' });
  assert.deepEqual([d.interes_causado, d.interes_pendiente, d.interes_mes], [9200000, 6800000, 1600000]);
  assert.deepEqual([d.fecha_inicio, d.proximo_corte, d.tasas_antes], ['2026-08-20', '2027-01-20', [{ tasa_mensual: 0.03, hasta: '2026-12-05' }]]);
  assert.equal(env.fila('prestamos', p.id).tasas_antes, '3 % hasta 2026-12-05', 'en la hoja también se entiende');
  // si lo que estaba mal era el día, se corrige solo el día: desde el 20 de noviembre serían 7.200.000 + 1.600.000
  d = env.ok('guardarPrestamo', { id: p.id, tasa_desde: '2026-11-20' });
  assert.deepEqual([d.interes_causado, d.tasas_antes], [8800000, [{ tasa_mensual: 0.03, hasta: '2026-11-20' }]]);
  assert.equal(env.ok('guardarPrestamo', { id: p.id, tasa_desde: '2026-12-05' }).interes_causado, 9200000);
  env.reloj('2027-01-20T10:00:00-05:00');
  assert.equal(ver(env, p.id).interes_pendiente, 6800000 + 1600000, 'un mes después: uno nuevo al 2 %');
  // otra más desde el 4 de enero (15 días después del corte); y si esa estaba mal escrita, solo se corrige ese tramo
  d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.04, tasa_desde: '2027-01-04' });
  assert.equal(d.interes_causado, 8400000 + 1600000 + 1600000, 'un mes al 2 % y medio al 4 %');
  d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.035 });
  assert.deepEqual([d.interes_causado, d.tasas_antes.length], [8400000 + 1600000 + 1400000, 2]);
  // con dos cambios se corre el último: del 5 de diciembre al 10 de enero van 1,2 meses al 2 % y quedan 0,3 al 3,5 %
  assert.equal(env.ok('guardarPrestamo', { id: p.id, tasa_desde: '2027-01-10' }).interes_causado, 8400000 + 1920000 + 840000);
  // un cambio con fecha anterior reemplaza los que siguen
  d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.01, tasa_desde: '2026-12-05' });
  assert.deepEqual([d.interes_causado, d.tasas_antes], [8400000 + 1200000, [{ tasa_mensual: 0.03, hasta: '2026-12-05' }]]);
  assert.match(mensaje(env, 'guardarPrestamo', { id: p.id, tasa_mensual: 0.02, tasa_desde: '2027-02-01' }), /no puede ser futura/);
  // sin decir desde cuándo es una corrección: vale para toda la cuenta
  const q = crear(env, { nombre: 'Mal escrito' });
  assert.deepEqual(env.ok('guardarPrestamo', { id: q.id, tasa_desde: '2026-12-01' }).tasas_antes, [], 'si nunca cambió, no hay nada que correr');
  assert.equal(env.ok('guardarPrestamo', { id: q.id, tasa_mensual: 0.02 }).interes_pendiente, 5 * 1600000);
  // desde el mismo día en que empieza la cuenta no hay nada de antes; si esa fecha se corre un mes atrás, ese mes va con la tasa de antes
  const r = crear(env, { nombre: 'Desde el inicio', fecha_inicio: '2026-12-20' });
  d = env.ok('guardarPrestamo', { id: r.id, tasa_mensual: 0.02, tasa_desde: '2026-12-20' });
  assert.deepEqual([d.interes_causado, d.tasas_antes], [1600000, []]);
  assert.equal(env.ok('guardarPrestamo', { id: r.id, fecha_inicio: '2026-11-20' }).interes_causado, 2400000 + 1600000);
  // y si no era cierto que hubiera cambiado, vuelve a ser una sola
  d = env.ok('guardarPrestamo', { id: r.id, tasa_mensual: 0.03, tasa_desde: '2026-12-20' });
  assert.deepEqual([d.interes_causado, d.tasas_antes], [2 * 2400000, []]);
});

test('con una tasa nueva, un pago de antes se puede anular y volver a registrar', () => {
  const env = base();
  const p = crear(env);
  let d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-11-20', cuenta_id: env.cuenta('Efectivo'), interes: 7200000 });
  const pago = d.pagos[0].id;
  // y en la misma guardada se corrige lo que se debía al empezar: 9.600.000 + 500.000 − 7.200.000
  d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.02, tasa_desde: '2026-12-20', interes_inicial: 500000 });
  assert.equal(d.interes_pendiente, 2900000);
  assert.equal(env.ok('anularPagoPrestamo', { id: pago, motivo: 'cuenta equivocada' }).interes_pendiente, 10100000, 'esos intereses se vuelven a deber');
  d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-11-20', cuenta_id: env.cuenta('Bancolombia'), interes: 7200000 });
  assert.equal(d.interes_pendiente, 2900000);
});

test('tasa nueva con meses atrasados: al pagarlos dejan de estar atrasados', () => {
  const env = base();
  env.reloj('2026-10-01T10:00:00-05:00');
  const p = crear(env, { fecha_inicio: '2026-09-20' });
  env.ok('guardarPlan', { prestamo_id: p.id, filas: ['2026-10', '2026-11', '2026-12', '2027-01'].map((periodo) => ({ periodo })) });
  env.reloj('2026-12-20T10:00:00-05:00');
  let d = env.ok('guardarPrestamo', { id: p.id, tasa_mensual: 0.02, tasa_desde: '2026-12-20' });
  assert.deepEqual([d.interes_pendiente, d.plan.map((f) => f.estado).join()], [7200000, 'atrasado,atrasado,futuro,futuro']);
  d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 7200000 });
  assert.deepEqual([d.interes_pendiente, d.plan.map((f) => f.estado).join()], [0, 'cumplido,cumplido,cumplido,futuro']);
});

test('poner la fecha del día en que quedó al día no resta otra vez el pago de ese día', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  // 50.000.000 al 4 % = 2.000.000 al mes. Pagó el 5 de diciembre y desde ese día se cuenta: 15 días = 1.000.000
  let p = crear(env, { capital: 50000000, tasa_mensual: 0.04, fecha_inicio: '' });
  p = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-12-05', cuenta_id: efectivo, interes: 2000000 });
  const pago = p.pagos[0].id;
  p = env.ok('guardarPrestamo', { id: p.id, fecha_inicio: '2026-12-05', interes_inicial: 0 });
  assert.deepEqual([p.interes_pendiente, p.interes_adelantado, p.interes_inicial], [1000000, 0, 0]);
  // guardar otra vez lo mismo no cambia nada; y si quedó debiendo algo, es después de ese pago
  assert.equal(env.ok('guardarPrestamo', { id: p.id, fecha_inicio: '2026-12-05', interes_inicial: 0 }).interes_pendiente, 1000000);
  // la hoja guarda lo que se debía antes de ese pago; quien manda esa columna tal cual (la carga del Excel) tampoco cambia nada
  assert.equal(env.fila('prestamos', p.id).interes_pendiente, 2000000);
  assert.equal(env.ok('guardarPrestamo', { id: p.id, fecha_inicio: '2026-12-05', interes_pendiente: 2000000, nota: 'x' }).interes_pendiente, 1000000);
  p = env.ok('guardarPrestamo', { id: p.id, interes_inicial: 300000 });
  assert.deepEqual([p.interes_pendiente, p.interes_inicial], [1300000, 300000]);
  // si ese pago no fue, sus intereses se vuelven a deber
  assert.equal(env.ok('anularPagoPrestamo', { id: pago, motivo: 'no salió' }).interes_pendiente, 3300000);

  // lo mismo al mover la fecha desde Ajustar datos: el 5 de diciembre había pagado 3 meses y medio y quedó al día
  let q = crear(env, { nombre: 'Con fecha' });
  q = env.ok('registrarPagoPrestamo', { prestamo_id: q.id, fecha: '2026-12-05', cuenta_id: efectivo, interes: 8400000 });
  assert.equal(q.interes_pendiente, 1200000, 'medio mes');
  assert.equal(env.ok('guardarPrestamo', { id: q.id, fecha_inicio: '2026-12-05' }).interes_pendiente, 1200000);
  // y si después la fecha vuelve a otra sin pagos, no arrastra el de ese día: 20-nov → 20-dic = 2.400.000 − 8.400.000
  q = env.ok('guardarPrestamo', { id: q.id, fecha_inicio: '2026-11-20' });
  assert.deepEqual([q.interes_inicial, q.interes_adelantado], [0, 6000000]);
});

test('un pago del mismo día en que empieza la cuenta: ya estaba descontado o es por adelantado', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const p = crear(env, { capital: 50000000, tasa_mensual: 0.04, fecha_inicio: '2026-12-05' }), pagar = (x) => env.ok('registrarPagoPrestamo', Object.assign({ prestamo_id: p.id, fecha: '2026-12-05', cuenta_id: efectivo, interes: 2000000 }, x));
  let d = pagar({ interes_inicial: 0 });
  assert.deepEqual([d.interes_pendiente, d.interes_adelantado, d.interes_inicial], [1000000, 0, 0], 'con ese pago quedó al día');
  assert.equal(env.ok('anularPagoPrestamo', { id: d.pagos[0].id, motivo: 'x' }).interes_pendiente, 3000000);
  d = pagar();
  assert.equal(d.interes_pendiente, 1000000, 'al corregirlo se descuenta una sola vez');
  d = pagar();
  assert.deepEqual([d.interes_pendiente, d.interes_adelantado, d.interes_inicial], [0, 1000000, -2000000], 'otro ese día ya es por adelantado');
  d = env.ok('guardarPrestamo', { id: p.id, nota: 'x' });
  assert.deepEqual([d.interes_pendiente, d.interes_adelantado], [0, 1000000], 'cambiar otro dato no borra ese adelanto');
  assert.equal(env.ok('guardarPrestamo', { id: p.id, interes_inicial: d.interes_inicial }).interes_adelantado, 1000000, 'devolver lo que se leyó tampoco');
  // si no era por adelantado, se dice que ese día quedó al día
  d = env.ok('guardarPrestamo', { id: p.id, interes_inicial: 0 });
  assert.deepEqual([d.interes_pendiente, d.interes_adelantado, d.interes_inicial], [1000000, 0, 0]);
  // un adelanto no se va con la fecha: con otra, el pago ya se cuenta solo. 20-nov → 20-dic = 2.000.000 − 2.000.000
  const q = crear(env, { nombre: 'Otro', capital: 50000000, tasa_mensual: 0.04, fecha_inicio: '2026-12-05' });
  assert.equal(pagar({ prestamo_id: q.id }).interes_inicial, -2000000);
  d = env.ok('guardarPrestamo', { id: q.id, fecha_inicio: '2026-11-20' });
  assert.deepEqual([d.interes_pendiente, d.interes_adelantado, d.interes_inicial], [0, 0, 0]);
  assert.equal(env.ok('guardarPrestamo', { id: q.id, fecha_inicio: '2026-12-10', interes_pendiente: 700000 }).interes_inicial, 700000, 'la columna tal cual, también con otra fecha');
});

test('un texto en lo que quedó debiendo no deja el pago a medias', () => {
  const env = base(), p = crear(env, { fecha_inicio: '2026-12-20' });
  assert.match(mensaje(env, 'registrarPagoPrestamo', { prestamo_id: p.id, fecha: '2026-12-20', cuenta_id: env.cuenta('Efectivo'), interes: 100000, interes_inicial: 'quedó al día' }), /Escriba el interés que quedó debiendo/);
  assert.deepEqual([env.filas('pagos_prestamo').length, env.filas('gastos').length, env.saldo('Efectivo')], [0, 0, 0]);
});

test('corregir el valor del pago del día en que empieza la cuenta no cambia lo que quedó debiendo ese día', () => {
  const env = base(), datos = { fecha: '2026-12-05', cuenta_id: env.cuenta('Efectivo') };
  // 50.000.000 al 4 % desde el 5 de diciembre: 15 días = 1.000.000. Ese día hizo dos pagos y el segundo, de 2.000.000, se escribió con un cero de menos
  for (const [quedo, pendiente] of [[0, 1000000], [300000, 1300000]]) {
    const p = crear(env, { nombre: 'Quedó debiendo ' + quedo, capital: 50000000, tasa_mensual: 0.04, fecha_inicio: '2026-12-05', interes_inicial: quedo });
    const pagar = (interes, x) => env.ok('registrarPagoPrestamo', Object.assign({ prestamo_id: p.id, interes }, datos, x));
    pagar(700000, { interes_inicial: quedo });
    let d = pagar(200000, { interes_inicial: quedo });
    assert.equal(d.interes_pendiente, pendiente);
    d = env.ok('anularPagoPrestamo', { id: d.pagos[0].id, motivo: 'mal escrito' });
    assert.equal(d.interes_inicial, quedo + 200000, 'mientras no haya pago, lo de ese día se debe');
    d = pagar(2000000, { interes_inicial: quedo });
    assert.deepEqual([d.interes_pendiente, d.interes_adelantado, d.interes_inicial], [pendiente, 0, quedo]);
  }
  // en otro día ese dato no cambia nada, y un texto que no es un número se rechaza sin guardar el pago
  const q = crear(env, { nombre: 'Otro', capital: 50000000, tasa_mensual: 0.04, fecha_inicio: '2026-12-05' }), antes = env.filas('pagos_prestamo').length;
  assert.match(mensaje(env, 'registrarPagoPrestamo', { prestamo_id: q.id, interes: 1000, interes_inicial: 'nada', ...datos }), /Escriba el interés que quedó debiendo\./);
  assert.equal(env.filas('pagos_prestamo').length, antes);
  assert.equal(env.ok('registrarPagoPrestamo', { prestamo_id: q.id, interes: 400000, ...datos, fecha: '2026-12-10', interes_inicial: 9000000 }).interes_pendiente, 600000);
});

test('un pago de antes de la fecha de inicio pregunta, y no toca los intereses pendientes', () => {
  const env = base();
  const p = crear(env), datos = { prestamo_id: p.id, fecha: '2026-08-10', cuenta_id: env.cuenta('Bancolombia'), interes: 2000000, capital: 10000000 };
  const r = env.api('registrarPagoPrestamo', datos, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_anterior']);
  assert.match(r.error, /antes del 20-ago-2026.+no baja los intereses pendientes.+sí baja la deuda de hoy/);
  assert.equal(env.filas('movimientos_caja').length, 0);
  let d = env.ok('registrarPagoPrestamo', Object.assign({ confirmar_anterior: true }, datos));
  // desde el 20 de agosto se debían 70 M: 4 × 2.100.000. Los 2.000.000 quedan como gasto y nada más.
  assert.deepEqual([d.saldo_capital, d.interes_causado, d.interes_pendiente], [70000000, 8400000, 8400000]);
  assert.equal(env.filas('gastos')[0].valor, 2000000);
  d = env.ok('anularPagoPrestamo', { id: d.pagos[0].id, motivo: 'x' });
  assert.deepEqual([d.saldo_capital, d.interes_pendiente], [80000000, 9600000]);
  assert.equal(env.saldo('Bancolombia'), 0);
});

test('un abono no puede ser mayor que lo que se debía el día del pago', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  let p = crear(env, { capital: 10000000, fecha_inicio: '2026-11-20' });
  p = env.ok('guardarPrestamo', { id: p.id, entrada: { cuenta_id: efectivo, monto: 20000000, fecha: '2026-12-10' } });
  const abonar = (fecha, capital) => mensaje(env, 'registrarPagoPrestamo', { prestamo_id: p.id, fecha, cuenta_id: efectivo, capital });
  assert.match(abonar('2026-12-01', 25000000), /Con fecha 1-dic-2026 el abono a capital puede ser hasta \$10\.000\.000/);
  assert.equal(abonar('2026-12-10', 25000000), undefined, 'el mismo día en que entró sí');
  // quedan 5 M, y el 1 de diciembre se debían 10 M: el tope es lo menos que se ha debido desde ese día
  assert.match(abonar('2026-12-01', 6000000), /mayor que lo que se debe \(\$5\.000\.000\)/);
  assert.match(mensaje(env, 'anularPagoPrestamo', { id: p.entradas[0].id, motivo: 'x' }), /entraron \$20\.000\.000 y se deben \$5\.000\.000/);
  // 10 M, luego 2 M y después 22 M: el 25 de noviembre solo cabían 2 M más
  const q = crear(env, { nombre: 'Otro', capital: 10000000, fecha_inicio: '2026-11-20' });
  env.ok('registrarPagoPrestamo', { prestamo_id: q.id, fecha: '2026-12-01', cuenta_id: efectivo, capital: 8000000 });
  env.ok('guardarPrestamo', { id: q.id, entrada: { cuenta_id: efectivo, monto: 20000000, fecha: '2026-12-10' } });
  assert.match(mensaje(env, 'registrarPagoPrestamo', { prestamo_id: q.id, fecha: '2026-11-25', cuenta_id: efectivo, capital: 5000000 }), /puede ser hasta \$2\.000\.000/);
});

test('un cero de más en el interés pregunta antes de guardar', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const p = crear(env), q = crear(env, { nombre: 'Sin fecha', fecha_inicio: '' });
  const r = env.api('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 96000000 }, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_interes']);
  assert.match(r.error, /Un mes de interés de Préstamo ejemplo son \$2\.400\.000 y hoy se deben \$9\.600\.000\. Va a registrar \$96\.000\.000/);
  assert.equal(env.filas('pagos_prestamo').length, 0);
  const sigue = (id, interes) => env.api('registrarPagoPrestamo', { prestamo_id: id, cuenta_id: efectivo, interes }, env.admin).ok;
  assert.equal(sigue(q.id, 24000000), false, 'sin fecha no se sabe cuánto se debe: hasta dos meses no pregunta');
  assert.equal(sigue(q.id, 4800000), true);
  assert.equal(sigue(q.id, 2400000), true, 'y lo que ya pagó tampoco cuenta como adelanto');
  // dos meses que debía y pagó el día en que empieza la cuenta: no son por adelantado
  const w = crear(env, { nombre: 'Quedó al día', fecha_inicio: '2026-12-20' });
  env.ok('registrarPagoPrestamo', { prestamo_id: w.id, cuenta_id: efectivo, interes: 4800000, interes_inicial: 0 });
  assert.equal(sigue(p.id, 13000000), false, 'si se sabe, más de un mes por adelantado ya es raro');
  assert.equal(sigue(p.id, 12000000), true, 'todo lo que se debe y un mes por adelantado');
  assert.equal(env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 2400000, confirmar_interes: true }).interes_adelantado, 4800000);
});

test('interés vencido: el de los meses completos; el del mes que corre todavía no', () => {
  const env = base(), efectivo = env.cuenta('Efectivo');
  const p = crear(env, { fecha_inicio: '2026-09-05' }); // 3 meses completos (7.200.000) y 15 días (1.200.000)
  assert.deepEqual([p.interes_pendiente, p.interes_vencido, p.proximo_corte], [8400000, 7200000, '2027-01-05']);
  const d = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: efectivo, interes: 7200000 });
  assert.deepEqual([d.interes_pendiente, d.interes_vencido], [1200000, 0]);
  const q = crear(env, { nombre: 'Sin fecha', fecha_inicio: '' });
  assert.equal(q.interes_vencido, null);
});

test('los pagos en USDT dicen cuántos USDT salieron y a qué tasa', () => {
  const env = base(), p = crear(env), wallet = env.cuenta('Wallet USDT');
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: wallet, interes: 2400000, capital: 3700000, tasa: 3650.5 });
  env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Bancolombia'), interes: 1000000 });
  const d = ver(env, p.id), [pesos, usdt] = d.pagos;
  // 6.100.000 ÷ 3.650,5 = 1.671,00
  assert.deepEqual([usdt.usdt, usdt.tasa, usdt.cuenta_id], [1671, 3650.5, wallet]);
  assert.deepEqual([pesos.usdt, pesos.tasa], [undefined, undefined], 'en pesos no aplica (y el 4x1000 no cuenta)');
  const a = env.ok('anularPagoPrestamo', { id: usdt.id, motivo: 'x' }).pagos_anulados[0];
  assert.deepEqual([a.usdt, a.tasa], [1671, 3650.5], 'anulado, sigue diciendo cuántos eran');
});

test('mensajes claros y nada a medias cuando algo no cuadra', () => {
  const env = base();
  const banco = env.cuenta('Bancolombia'), p = crear(env);
  const m = (accion, datos) => mensaje(env, accion, datos);
  assert.match(m('guardarPrestamo', { capital: 1000000, tasa_mensual: 0.02 }), /Escriba un nombre/);
  assert.match(m('guardarPrestamo', { nombre: 'X', capital: 1000000 }), /interés mensual/);
  assert.match(m('guardarPrestamo', { nombre: 'X', capital: 1000000, tasa_mensual: 4 }), /entre 0 % y 20 %/);
  assert.match(m('guardarPrestamo', { nombre: 'X', capital: 1000000, tasa_mensual: 0.04, saldo_capital: 2000000 }), /\$2\.000\.000.*\$1\.000\.000/);
  assert.match(m('guardarPrestamo', { nombre: 'X', capital: 1000000, tasa_mensual: 0.04, fecha_inicio: '2027-01-15' }), /no puede ser futura/);
  assert.match(m('guardarPrestamo', { nombre: 'X', capital: 1000000, tasa_mensual: 0.04, acreedor_id: 'TE-999999' }), /quien presta/);
  assert.equal(env.falla('guardarPrestamo', { nombre: ' préstamo EJEMPLO ', capital: 1, tasa_mensual: 0 }), 'CONFLICT', 'el mismo nombre confunde');
  assert.match(m('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 0, capital: '' }), /Escriba cuánto pagó/);
  assert.match(m('registrarPagoPrestamo', { prestamo_id: p.id, interes: 1000 }), /medio de pago/);
  assert.match(m('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, capital: 80000001 }), /mayor que lo que se debe \(\$80\.000\.000\)/);
  assert.match(m('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 1000, fecha: '2026-12-21' }), /futura/);
  assert.equal(env.falla('registrarPagoPrestamo', { prestamo_id: 'PS-999999', cuenta_id: banco, interes: 1000 }), 'VALIDATION');
  assert.equal(env.falla('guardarPrestamo', { nombre: 'Nuevo', capital: 1000000, tasa_mensual: 0, entrada: { cuenta_id: 'CU-999999', monto: 1000000 } }), 'VALIDATION');
  assert.equal(env.filas('prestamos').length, 1);
  // un texto donde va un número no se guarda como cero (dejaría la deuda en $0); el número escrito con puntos sí se entiende
  assert.match(m('guardarPrestamo', { id: p.id, saldo_capital: 'no sé' }), /Escriba lo que se debe hoy\./);
  assert.match(m('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 'mil', capital: 1000 }), /Escriba el interés/);
  assert.match(m('guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 'todo' }] }), /Escriba el abono de dic-2026/);
  assert.equal(env.ok('guardarPrestamo', { id: p.id, saldo_capital: '$ 80.000.000', interes_inicial: '0' }).saldo_capital, 80000000);
  // se cae cuando ya había guardado el interés y faltaba el capital: no queda nada
  const original = env.ctx.registrarCaja_;
  env.ctx.registrarCaja_ = (x, u) => { if (x.tipo === 'prestamo') throw new Error('se fue la luz'); return original(x, u); };
  assert.equal(env.falla('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 1000, capital: 1000 }), 'INTERNAL');
  env.ctx.registrarCaja_ = original;
  assert.equal(env.filas('pagos_prestamo').length + env.filas('movimientos_caja').length + env.filas('gastos').length, 0);
  assert.equal(ver(env, p.id).saldo_capital, 80000000);
});

test('archivar: avisa si todavía se debe y deja de contar en la deuda', () => {
  const env = base();
  const p = crear(env), q = crear(env, { nombre: 'Pequeño', capital: 1000000, tasa_mensual: 0 });
  assert.equal(env.ok('getPrestamos', {}).deuda_total, 81000000);
  const r = env.api('guardarPrestamo', { id: p.id, activo: false }, env.admin);
  assert.deepEqual([r.code, r.campo], ['CONFIRMAR', 'confirmar_archivar']);
  env.ok('guardarPrestamo', { id: p.id, activo: false, confirmar_archivar: true });
  const g = env.ok('getPrestamos', {});
  assert.deepEqual([g.deuda_total, g.prestamos.map((x) => x.nombre).join()], [1000000, 'Pequeño,Préstamo ejemplo'], 'los archivados van al final');
  assert.match(mensaje(env, 'registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 1000 }), /está archivado/);
  // pagado del todo se archiva sin preguntar
  env.ok('registrarPagoPrestamo', { prestamo_id: q.id, cuenta_id: env.cuenta('Efectivo'), capital: 1000000 });
  assert.equal(env.ok('guardarPrestamo', { id: q.id, activo: false }).activo, false);
  assert.match(mensaje(env, 'guardarPlan', { prestamo_id: q.id, filas: [{ periodo: '2026-12', abono_capital: 1 }] }), /archivado/);
  // anular el pago de un archivado dejaría una deuda que no se ve en ninguna parte
  assert.match(mensaje(env, 'anularPagoPrestamo', { id: ver(env, q.id).pagos[0].id, motivo: 'x' }), /archivado\. Actívelo primero/);
  assert.equal(env.ok('guardarPrestamo', { id: p.id, activo: true }).activo, true);
});

test('un reintento con el mismo número no paga dos veces', () => {
  const env = base();
  const p = crear(env), datos = { prestamo_id: p.id, cuenta_id: env.cuenta('Efectivo'), interes: 0, capital: 1000000 };
  env.api('registrarPagoPrestamo', datos, env.admin, 'op-pago-1');
  const r = env.api('registrarPagoPrestamo', datos, env.admin, 'op-pago-1');
  assert.equal(r.repetida, true);
  assert.equal(ver(env, p.id).saldo_capital, 79000000);
});

test('lo que haya en la hoja se entiende: meses y tasas escritos de otra forma', () => {
  const env = base(), c = env.ctx;
  assert.deepEqual(['2026-12', '2026-12-01', '12/2026', 'dic-26', 'Diciembre de 2026', 'total', '2026-13', ''].map((x) => c.prestamosPeriodo_(x)),
    ['2026-12', '2026-12', '2026-12', '2026-12', '2026-12', '', '', '']);
  assert.deepEqual([0.04, 4, '4%', '4 %', '0,045', 0.045, '', 0, 0.5, '2,8', 1].map((x) => c.prestamosTasa_(x)), [0.04, 0.04, 0.04, 0.04, 0.045, 0.045, 0, 0, 0.005, 0.028, 0.01]);
  assert.deepEqual(JSON.parse(JSON.stringify(c.prestamosTasas_('2,5 % hasta 2027-06-20;3% hasta el 2026-12-20; nada'))), [{ tasa: 0.03, hasta: '2026-12-20' }, { tasa: 0.025, hasta: '2027-06-20' }]);
  // plan escrito a mano solo con el abono, y un mes marcado como pagado en la hoja
  env.sembrar('prestamos', [{ id: 'PS-000001', nombre: 'A MANO', capital: 30000000, tasa_mensual: 0.02, saldo_capital: 20000000 }]);
  env.sembrar('plan_capital', [
    { id: 'PL-000001', prestamo_id: 'PS-000001', periodo: '2026-11', abono_capital_plan: 10000000, interes_plan: 600000, saldo_plan: 20000000, real_pagado: 10000000 },
    { id: 'PL-000002', prestamo_id: 'PS-000001', periodo: '2026-12', abono_capital_plan: 10000000, interes_plan: '', saldo_plan: '' },
    { id: 'PL-000003', prestamo_id: 'PS-000001', periodo: '2027-01', abono_capital_plan: 15000000, interes_plan: '', saldo_plan: '' }
  ]);
  const p = ver(env, 'PS-000001');
  assert.deepEqual(enTexto(p.plan), ['2026-11 10000000 600000 20000000', '2026-12 10000000 400000 10000000', '2027-01 10000000 200000 0']);
  assert.deepEqual([p.plan[0].estado, p.plan[0].real_capital, p.fin_estimado], ['cumplido', 10000000, '2027-01']);
});

test('todo es solo del administrador', () => {
  const env = base();
  const p = crear(env), banco = env.cuenta('Bancolombia');
  const pago = env.ok('registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 2400000 }).pagos[0];
  // en la bitácora solo queda que lo intentó
  const foto = () => JSON.stringify(['prestamos', 'pagos_prestamo', 'plan_capital', 'movimientos_caja', 'gastos', 'bitacora'].map((t) => env.filas(t).filter((f) => f.accion !== 'sinPermiso'))), antes = foto();
  [
    ['getPrestamos', {}], ['guardarPrestamo', { nombre: 'X', capital: 1000, tasa_mensual: 0 }], ['guardarPrestamo', { id: p.id, capital: 1 }],
    ['registrarPagoPrestamo', { prestamo_id: p.id, cuenta_id: banco, interes: 1000 }], ['anularPagoPrestamo', { id: pago.id, motivo: 'x' }],
    ['guardarPlan', { prestamo_id: p.id, filas: [{ periodo: '2026-12', abono_capital: 1000 }] }]
  ].forEach(([accion, datos]) => {
    const r = env.api(accion, datos, env.asis);
    assert.equal(r.code, 'FORBIDDEN', accion);
    assert.doesNotMatch(r.error, /\d/, 'el mensaje no deja ver ningún valor');
  });
  assert.equal(foto(), antes);
});
