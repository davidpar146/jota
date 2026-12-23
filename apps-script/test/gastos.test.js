'use strict';
/** Gastos y categorías: registrar, corregir, eliminar, reclasificar, categorías y permisos. Datos ficticios. Hoy = 2026-12-20, tasa de hoy 3.700. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

const plano = (x) => JSON.parse(JSON.stringify(x));
const cat = (env, nombre) => env.filas('categorias_gasto').find((c) => c.nombre === nombre).id;
const vivos = (env) => env.filas('gastos').filter((g) => g.anulado !== true);
const cajaViva = (env) => env.filas('movimientos_caja').filter((m) => m.anulado !== true);
const saldos = (env) => ['Bancolombia', 'Efectivo', 'Wallet USDT'].map((n) => env.saldo(n)).join(' ');
/** Registra un gasto con lo mínimo; lo que venga en `d` manda. `cuenta` y `categoria` van por nombre. */
function datos(env, d) {
  const o = Object.assign({ fecha: '2026-12-10', descripcion: 'Gasto de prueba', monto: 100000 }, d);
  if (o.categoria !== undefined || !o.categoria_id) o.categoria_id = cat(env, o.categoria || 'Arriendo y administración');
  if (o.cuenta !== undefined) o.cuenta_id = o.cuenta ? env.cuenta(o.cuenta) : '';
  delete o.categoria; delete o.cuenta;
  return o;
}
const crear = (env, d) => env.ok('guardarGasto', datos(env, d));
const mensaje = (env, accion, data, sesion) => env.api(accion, data, sesion === undefined ? env.admin : sesion).error || '';
const conciliar = (env, filtro) => env.lock((c) => c.filas_('movimientos_caja').filter((m) => !m.anulado && filtro(m)).forEach((m) => c.actualizar_('movimientos_caja', m, { conciliado: true })));

test('registrar: el banco cobra 4x1000, efectivo no, la wallet usa la tasa y sin cuenta no se mueve la caja', () => {
  const env = base();
  const banco = crear(env, { descripcion: 'Arriendo de diciembre', monto: 2500000, cuenta: 'Bancolombia' });
  // 2.500.000 × 4 / 1.000 = 10.000
  assert.equal([banco.valor, banco.gmf_cop, banco.moneda, banco.cuenta, banco.clase, banco.clase_nombre, banco.categoria, banco.origen, banco.editable, banco.conciliado, banco.usuario].join('|'),
    '2500000|10000|COP|Bancolombia|operativo|Operativo|Arriendo y administración|manual|true|false|Administrador');
  const efe = crear(env, { fecha: '2026-12-12', descripcion: 'Domicilio', categoria: 'Transporte y domicilios', monto: 80000, cuenta: 'Efectivo' });
  assert.equal(efe.gmf_cop, 0);
  // 25,5 USDT × 3.700 (la de hoy, porque no se escribió otra) = 94.350
  const usdt = crear(env, { fecha: '2026-12-11', descripcion: 'Pauta', categoria: 'Publicidad y ventas', monto: '25,5', cuenta: 'Wallet USDT' });
  assert.equal([usdt.valor, usdt.moneda, usdt.monto_moneda, usdt.tasa, usdt.gmf_cop].join('|'), '94350|USDT|25.5|3700|0');
  const sin = crear(env, { fecha: '2026-12-12', descripcion: '', categoria: 'Gasto personal o familiar', monto: 300000, cuenta: '' });
  assert.equal([sin.cuenta_id, sin.cuenta, sin.descripcion, sin.tasa].join('|'), '||Gasto personal o familiar|', 'sin descripción queda el nombre de la categoría');
  // Bancolombia −2.500.000 − 10.000 · Efectivo −80.000 · Wallet −25,5
  assert.equal(saldos(env), '-2510000 -80000 -25.5');
  const l = env.ok('listarGastos', {});
  // 2.500.000 + 10.000 + 80.000 + 94.350 + 300.000 = 2.984.350
  assert.equal(l.total, 2984350);
  assert.equal(l.por_clase.map((c) => [c.nombre, c.valor, c.n].join(' ')).join(' · '), 'Operativo 2674350 3 · Financiero 10000 1 · Personal / socio 300000 1 · Inversión en el local 0 0');
  assert.equal(l.por_categoria.map((c) => c.nombre + ' ' + c.valor).join(' · '), 'Arriendo y administración 2500000 · Gasto personal o familiar 300000 · Publicidad y ventas 94350 · Transporte y domicilios 80000 · 4x1000 10000');
  // el más nuevo primero, y el 4x1000 justo debajo del gasto que lo causó
  assert.equal(l.gastos.map((g) => g.descripcion).join(' · '), 'Gasto personal o familiar · Domicilio · Pauta · Arriendo de diciembre · 4x1000');
  const gmf = l.gastos[4];
  assert.equal([gmf.origen, gmf.origen_texto, gmf.editable, gmf.viene_de, gmf.ref_id].join('|'), 'gmf|4x1000|false|Del gasto "Arriendo de diciembre" por $2.500.000|' + banco.id);
  assert.equal(JSON.stringify(l).includes('undefined'), false);
  assert.deepEqual(plano(l.por_revisar), { n: 0, total: 0 });
});

/** Todo lo que se ve del dinero: saldos, movimientos vivos y gastos vivos, sin ids ni horas. */
function dinero(env) {
  const nombre = Object.fromEntries(env.filas('cuentas').map((c) => [c.id, c.nombre]));
  return {
    saldos: saldos(env),
    caja: cajaViva(env).map((m) => [m.fecha, nombre[m.cuenta_id], m.tipo, m.monto, m.tasa, m.monto_cop, m.nota, m.ref_tipo].join('|')).sort(),
    gastos: vivos(env).map((g) => [g.fecha, g.descripcion, g.clase, g.subcategoria, g.valor, nombre[g.cuenta_id] || '', g.moneda, g.monto_moneda, g.tasa, g.origen].join('|')).sort()
  };
}

test('corregir cualquier cosa deja la caja igual que si se hubiera registrado bien desde el principio', () => {
  const casos = {
    'banco 2.500.000': { cuenta: 'Bancolombia', monto: 2500000, gmf: true },
    'banco 250.000': { cuenta: 'Bancolombia', monto: 250000, gmf: true, fecha: '2026-12-15' },
    'banco sin 4x1000': { cuenta: 'Bancolombia', monto: 2500000, gmf: false },
    'banco 100 (4x1000 de 0,4 = 0)': { cuenta: 'Bancolombia', monto: 100, gmf: true },
    'banco con otra descripción': { cuenta: 'Bancolombia', monto: 2500000, gmf: true, descripcion: 'Otra cosa', categoria: 'Retiro del socio' },
    'efectivo': { cuenta: 'Efectivo', monto: 2500000, gmf: false },
    'efectivo con 4x1000': { cuenta: 'Efectivo', monto: 2500000, gmf: true },
    'wallet a 3.601': { cuenta: 'Wallet USDT', monto: 10.5, tasa: 3601 },
    'wallet a 3.700': { cuenta: 'Wallet USDT', monto: 10.5, tasa: 3700 },
    'sin cuenta': { cuenta: '', monto: 2500000 }
  };
  const nombres = Object.keys(casos), directo = {};
  nombres.forEach((n) => { const env = base(); crear(env, casos[n]); directo[n] = dinero(env); });
  // a mano: 2.500.000 × 0,004 = 10.000 · 250.000 × 0,004 = 1.000 · 10,5 × 3.601 = 37.810,5 → 37.811
  assert.equal(directo['banco 2.500.000'].saldos, '-2510000 0 0');
  assert.equal(directo['banco 250.000'].saldos, '-251000 0 0');
  assert.equal(directo['banco 100 (4x1000 de 0,4 = 0)'].saldos, '-100 0 0');
  assert.equal(directo['efectivo con 4x1000'].saldos, '0 -2510000 0');
  assert.equal(directo['wallet a 3.601'].saldos, '0 0 -10.5');
  assert.equal(directo['sin cuenta'].caja.length, 0);
  let n = 0;
  nombres.forEach((de) => nombres.forEach((a) => {
    if (de === a) return;
    const env = base(), g = crear(env, casos[de]);
    const e = env.ok('guardarGasto', Object.assign({ id: g.id }, datos(env, casos[a])));
    assert.equal(e.id, g.id, 'conserva el id');
    assert.deepEqual(dinero(env), directo[a], de + ' → ' + a);
    // y al eliminarlo no queda nada
    assert.deepEqual(plano(env.ok('eliminarGasto', { id: g.id })), { ok: true });
    assert.deepEqual(dinero(env), { saldos: '0 0 0', caja: [], gastos: [] }, de + ' → ' + a + ' → eliminado');
    n++;
  }));
  assert.equal(n, 90);
});

test('una salida en USDT vale en pesos lo mismo en la caja y en el gasto, también cuando da medio peso', () => {
  const env = base();
  const g = crear(env, { cuenta: 'Wallet USDT', monto: 10.5, tasa: 3601 });
  // 10,5 × 3.601 = 37.810,5 → 37.811 en los dos lados
  assert.equal(g.valor, 37811);
  assert.equal(env.filas('movimientos_caja')[0].monto_cop, -37811);
});

test('si solo cambia la descripción o la categoría no se toca la caja ni lo conciliado', () => {
  const env = base();
  const g = crear(env, { descripcion: 'Arriendo', monto: 1000000, cuenta: 'Bancolombia' });
  conciliar(env, () => true);
  const antes = cajaViva(env).map((m) => m.id).join();
  const e = env.ok('guardarGasto', { id: g.id, descripcion: 'Arriendo de la bodega', categoria_id: cat(env, 'Servicios y aseo') });
  assert.equal([e.descripcion, e.categoria, e.valor, e.fecha, e.cuenta, e.conciliado, e.gmf_cop].join('|'), 'Arriendo de la bodega|Servicios y aseo|1000000|2026-12-10|Bancolombia|true|4000');
  assert.equal(cajaViva(env).map((m) => m.id).join(), antes);
  assert.equal(cajaViva(env).map((m) => [m.nota, m.conciliado].join(' ')).join(' · '), 'Arriendo de la bodega true · 4x1000 true');
  // el rastro queda con lo de antes y lo de después
  const b = env.ok('getBitacora', { limite: 1 })[0];
  assert.equal([b.accion, b.tabla, b.ref_id].join(), 'editarGasto,gastos,' + g.id);
  assert.match(b.detalle, /Descripción: Arriendo → Arriendo de la bodega/);
});

test('un gasto conciliado pide confirmación para cambiar su salida o eliminarlo', () => {
  const env = base();
  const g = crear(env, { monto: 1000000, cuenta: 'Bancolombia' }), completo = datos(env, { cuenta: 'Bancolombia' });
  conciliar(env, (m) => m.tipo === 'gmf'); // basta con que el banco ya haya cobrado el 4x1000
  const r = env.api('guardarGasto', Object.assign({ id: g.id }, completo, { monto: 1200000 }), env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  assert.equal(env.saldo('Bancolombia'), -1004000, 'mientras no confirme no cambia nada');
  const e = env.ok('guardarGasto', Object.assign({ id: g.id, confirmar_conciliado: true }, completo, { monto: 1200000 }));
  // 1.200.000 + 4.800
  assert.equal(env.saldo('Bancolombia'), -1204800);
  assert.equal(e.conciliado, false, 'la salida nueva queda otra vez por conciliar');
  conciliar(env, (m) => m.tipo === 'gasto');
  const x = env.api('eliminarGasto', { id: g.id }, env.admin);
  assert.equal([x.code, x.campo].join(), 'CONFIRMAR,confirmar_conciliado');
  env.ok('eliminarGasto', { id: g.id, motivo: 'Estaba repetido', confirmar_conciliado: true });
  assert.equal(env.saldo('Bancolombia'), 0);
  assert.match(env.ok('getBitacora', { limite: 1 })[0].detalle, /Motivo: Estaba repetido/);
  assert.equal(env.falla('eliminarGasto', { id: g.id }), 'VALIDATION', 'ya estaba eliminado');
  assert.equal(env.falla('guardarGasto', { id: g.id, monto: 5 }), 'VALIDATION');
});

test('al corregir, lo que no se manda se queda como estaba (también si no se había cobrado el 4x1000)', () => {
  const env = base();
  const g = crear(env, { monto: 1000000, cuenta: 'Bancolombia', gmf: false });
  env.ok('guardarGasto', { id: g.id, monto: 2000000 });
  assert.equal(env.saldo('Bancolombia'), -2000000);
  env.ok('guardarGasto', { id: g.id, gmf: true });
  // 2.000.000 × 0,004 = 8.000
  assert.equal(env.saldo('Bancolombia'), -2008000);
  env.ok('guardarGasto', { id: g.id, monto: 500000 });
  assert.equal(env.saldo('Bancolombia'), -502000);
  // al pasar a otra cuenta manda lo que haga esa cuenta
  env.ok('guardarGasto', { id: g.id, cuenta_id: env.cuenta('Efectivo') });
  assert.equal(saldos(env), '0 -500000 0');
  // de pesos a USDT hay que escribir cuántos USDT fueron: 500.000 pesos no son 500.000 USDT
  assert.equal(env.falla('guardarGasto', { id: g.id, cuenta_id: env.cuenta('Wallet USDT') }), 'VALIDATION');
  env.ok('guardarGasto', { id: g.id, cuenta_id: env.cuenta('Wallet USDT'), monto: 100, tasa: 3500 });
  assert.equal(saldos(env), '0 0 -100');
  // la tasa del gasto se respeta aunque hoy sea otra
  assert.equal(env.ok('guardarGasto', { id: g.id, monto: 200 }).valor, 700000);
  assert.equal(saldos(env), '0 0 -200');
});

test('cuenta desactivada: se puede corregir la descripción, pero no mover plata en ella', () => {
  const env = base();
  const g = crear(env, { monto: 100000, cuenta: 'Efectivo' });
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', 'Efectivo'), { activa: false }));
  assert.equal(env.ok('guardarGasto', { id: g.id, descripcion: 'Aseo' }).descripcion, 'Aseo');
  assert.match(mensaje(env, 'guardarGasto', { id: g.id, monto: 5000 }), /Efectivo está desactivada/);
  assert.equal(env.falla('guardarGasto', datos(env, { cuenta: 'Efectivo' })), 'VALIDATION');
  env.ok('guardarGasto', { id: g.id, monto: 5000, cuenta_id: '' });
  assert.equal(saldos(env), '0 0 0');
});

test('los gastos que crea la app se ven con su origen, pero aquí no se cambian ni se eliminan', () => {
  const env = base();
  env.lock((c) => {
    c.registrarGasto_({ fecha: '2026-12-08', descripcion: 'Interés de noviembre', categoria: c.categoriaSistema_('interes'), monto: 400000, cuenta_id: c.buscar_('cuentas', 'nombre', 'Bancolombia').id, origen: 'interes', ref_id: 'PP-000001' }, ADMIN);
    c.registrarGasto_({ fecha: '2026-12-09', descripcion: 'IPHONE 17 dañado', categoria: c.buscar_('categorias_gasto', 'nombre', 'Pérdidas y siniestros'), monto: 900000, origen: 'baja', ref_id: 'EQ-000001' }, ADMIN);
    c.registrarCaja_({ fecha: '2026-12-07', cuenta_id: c.buscar_('cuentas', 'nombre', 'Bancolombia').id, tipo: 'retiro', monto: -500000, nota: 'Para la casa' }, ADMIN);
  });
  const l = env.ok('listarGastos', {}).gastos, de = (o) => l.filter((g) => g.origen === o);
  assert.equal([de('interes')[0].origen_texto, de('interes')[0].editable, de('interes')[0].ref_tipo, de('interes')[0].gmf_cop].join('|'), 'Interés de préstamo|false|pagos_prestamo|1600');
  assert.equal([de('baja')[0].origen_texto, de('baja')[0].cuenta, de('baja')[0].ref_id].join('|'), 'Equipo dado de baja||EQ-000001');
  assert.equal(de('gmf').map((g) => g.viene_de).join(' · '), 'Del gasto "Interés de noviembre" por $400.000 · De un retiro "Para la casa" por $500.000');
  l.forEach((g) => {
    assert.equal(env.falla('guardarGasto', { id: g.id, monto: 1 }), 'VALIDATION');
    assert.equal(env.falla('eliminarGasto', { id: g.id }), 'VALIDATION');
    assert.equal(env.falla('reclasificarGastos', { ids: [g.id], categoria_id: cat(env, 'Servicios y aseo') }), 'VALIDATION');
  });
  assert.match(mensaje(env, 'eliminarGasto', { id: de('interes')[0].id }), /Plan de capital/);
  assert.match(mensaje(env, 'eliminarGasto', { id: de('gmf')[0].id }), /4x1000 cambia solo/);
});

/** Cuatro gastos de la carga inicial: sin cuenta, sin origen y con usuario "migracion". */
function migrados(env) {
  const r = cat(env, 'Sin soporte (revisar)');
  env.sembrar('gastos', [
    { id: 'GA-000001', fecha: '2026-11-03', descripcion: 'pago varios', clase: 'personal_socio', subcategoria: 'Sin soporte (revisar)', categoria_id: r, valor: 150000, usuario: 'migracion' },
    { id: 'GA-000002', fecha: '2026-11-04', descripcion: 'compra local', clase: 'personal_socio', subcategoria: 'Sin soporte (revisar)', categoria_id: r, valor: 250000, usuario: 'migracion' },
    { id: 'GA-000003', fecha: '', descripcion: 'sin fecha', clase: 'operativo', subcategoria: 'Otros operativos', categoria_id: cat(env, 'Otros operativos'), valor: 50000, usuario: 'migracion' },
    { id: 'GA-000004', fecha: '2026-11-05', descripcion: 'aseo', clase: 'operativo', subcategoria: 'Servicios y aseo', categoria_id: cat(env, 'Servicios y aseo'), valor: 40000, usuario: 'migracion' }
  ]);
  env.fijarParametro('contador_GA', 4);
}

test('carga inicial: por revisar, cambiar la categoría en grupo y ponerle después la cuenta', () => {
  const env = base();
  migrados(env);
  const l = env.ok('listarGastos', { desde: '2026-12-01', hasta: '2026-12-31' });
  assert.equal(l.gastos.length, 0);
  // 150.000 + 250.000 + 50.000 (sin fecha) = 450.000, aunque el periodo sea otro
  assert.deepEqual(plano(l.por_revisar), { n: 3, total: 450000 });
  const otros = env.ok('listarCategorias', {}).categorias.find((c) => c.nombre === 'Otros operativos');
  assert.equal([otros.gastos, otros.total, otros.sin_fecha].join(), '1,50000,1', 'el que no tiene fecha no sale en ningún periodo: la categoría dice que falta');
  const rev = env.ok('listarGastos', { revisar: true }).gastos;
  assert.equal(rev.map((g) => [g.id, g.origen, g.origen_texto, g.editable, g.revisar, g.cuenta].join(' ')).join(' · '),
    'GA-000002 migracion Carga inicial true true  · GA-000001 migracion Carga inicial true true  · GA-000003 migracion Carga inicial true true ');
  const ids = ['GA-000001', 'GA-000002', 'GA-000002', ''], destino = cat(env, 'Remodelación del local');
  assert.deepEqual(plano(env.ok('reclasificarGastos', { ids, categoria_id: destino })), { cambiados: 2 });
  assert.equal([1, 2].map((i) => env.fila('gastos', 'GA-00000' + i)).map((g) => [g.clase, g.subcategoria, g.valor].join(' ')).join(' · '), 'inversion_local Remodelación del local 150000 · inversion_local Remodelación del local 250000');
  assert.deepEqual(plano(env.ok('reclasificarGastos', { ids, categoria_id: destino })), { cambiados: 0 }, 'ya estaban ahí');
  // todos o ninguno: si uno no se puede, no cambia ninguno
  const g = crear(env, { monto: 1000000, cuenta: 'Bancolombia' }), gmf = vivos(env).find((x) => x.origen === 'gmf');
  assert.equal(env.falla('reclasificarGastos', { ids: ['GA-000004', gmf.id], categoria_id: destino }), 'VALIDATION');
  assert.equal(env.fila('gastos', 'GA-000004').subcategoria, 'Servicios y aseo');
  assert.equal(env.falla('reclasificarGastos', { ids: [], categoria_id: destino }), 'VALIDATION');
  assert.equal(env.falla('reclasificarGastos', { ids: ['GA-000004', 'GA-999999'], categoria_id: destino }), 'VALIDATION');
  assert.equal(env.falla('reclasificarGastos', { ids: ['GA-000004'] }), 'VALIDATION');
  // al que no tenía cuenta se le pone después: sale de la caja como cualquier otro
  env.ok('eliminarGasto', { id: g.id });
  env.ok('guardarGasto', { id: 'GA-000001', cuenta_id: env.cuenta('Efectivo') });
  assert.equal(saldos(env), '0 -150000 0');
  assert.equal(env.ok('listarGastos', { id: 'GA-000001' }).gastos[0].origen, 'migracion', 'sigue diciendo que venía de la carga inicial');
  // al que no tenía fecha se le pone y deja de estar por revisar; sin fecha no puede salir de una cuenta
  assert.equal(env.falla('guardarGasto', { id: 'GA-000003', cuenta_id: env.cuenta('Efectivo') }), 'VALIDATION');
  assert.equal(env.ok('guardarGasto', { id: 'GA-000003', descripcion: 'papelería' }).fecha, '');
  assert.equal(env.ok('guardarGasto', { id: 'GA-000003', fecha: '2026-11-06' }).revisar, false);
  assert.equal(env.ok('listarGastos', {}).por_revisar.n, 0);
});

test('carga inicial con la cuenta escrita pero sin su salida en la caja: corregir el nombre o la categoría no la descuenta', () => {
  const env = base();
  env.sembrar('gastos', [{ id: 'GA-000001', fecha: '2026-11-03', descripcion: 'pago varios', clase: 'operativo', subcategoria: 'Otros operativos', categoria_id: cat(env, 'Otros operativos'), valor: 150000, cuenta_id: env.cuenta('Bancolombia'), usuario: 'migracion' }]);
  env.fijarParametro('contador_GA', 1);
  // la ventana manda todos los datos, aunque solo cambien el nombre y la categoría
  const igual = { id: 'GA-000001', fecha: '2026-11-03', descripcion: 'Aseo del local', categoria_id: cat(env, 'Servicios y aseo'), cuenta_id: env.cuenta('Bancolombia') };
  const e = env.ok('guardarGasto', Object.assign({ monto: 150000, gmf: false }, igual));
  assert.equal([e.descripcion, e.categoria, e.cuenta, saldos(env), cajaViva(env).length].join('|'), 'Aseo del local|Servicios y aseo|Bancolombia|0 0 0|0');
  assert.equal(e.gmf_cop, null, 'avisa que su salida no está en la caja: al corregir el valor, el 4x1000 lo decide la cuenta');
  // si cambia el valor sí sale de la cuenta, con su 4x1000: 160.000 × 4 / 1.000 = 640
  env.ok('guardarGasto', Object.assign({ monto: 160000 }, igual));
  assert.equal(saldos(env), '-160640 0 0');
});

test('uno igual a otro se pregunta: también si es de otro mes, venía en la carga inicial o es de otra cuenta', () => {
  const env = base(), n = () => vivos(env).length;
  migrados(env); // GA-000001: "pago varios" por 150.000 el 3 de noviembre, sin cuenta
  const d = datos(env, { fecha: '2026-11-03', descripcion: 'PAGO  Varios', monto: 150000, cuenta: 'Efectivo' });
  const r = env.api('guardarGasto', d, env.admin);
  assert.deepEqual([r.code, r.campo, r.error], ['CONFIRMAR', 'confirmar_repetido', 'Ya hay un gasto igual con esa fecha: pago varios por $150.000 (sin cuenta). ¿Registrar otro?']);
  assert.equal(n() + ' ' + saldos(env), '4 0 0 0', 'mientras no confirme no se guarda');
  env.ok('guardarGasto', Object.assign({ confirmar_repetido: true }, d));
  assert.equal(n() + ' ' + saldos(env), '5 0 -150000 0');
  // sin descripción se compara el nombre de la categoría; en USDT, los mismos USDT aunque la tasa de hoy ya sea otra
  crear(env, { descripcion: '', categoria: 'Retiro del socio', monto: 90000 });
  assert.match(mensaje(env, 'guardarGasto', datos(env, { descripcion: 'retiro del socio', monto: 90000 })), /Ya hay un gasto igual/);
  crear(env, { descripcion: 'Pauta', monto: 25.5, cuenta: 'Wallet USDT', tasa: 3600 });
  assert.match(mensaje(env, 'guardarGasto', datos(env, { descripcion: 'Pauta', monto: 25.5, cuenta: 'Wallet USDT', tasa: 3700 })), /Pauta por 25,50 USDT de Wallet USDT/);
  // con otra fecha, otro valor u otra descripción no se pregunta; tampoco si el otro ya se eliminó
  const e = crear(env, { descripcion: 'Aseo', monto: 80000 });
  crear(env, { descripcion: 'Aseo', monto: 80000, fecha: '2026-12-11' }); crear(env, { descripcion: 'Aseo', monto: 80001 }); crear(env, { descripcion: 'Aseo del local', monto: 80000 });
  env.ok('eliminarGasto', { id: e.id });
  crear(env, { descripcion: 'Aseo', monto: 80000 });
});

test('deshacer una eliminación deja el mismo gasto y la misma caja que había, también lo conciliado', () => {
  const env = base(), todo = () => JSON.stringify([saldos(env), cajaViva(env), vivos(env)]);
  const quitar = (id) => { env.ok('eliminarGasto', { id, confirmar_conciliado: true }); assert.equal(vivos(env).some((x) => x.id === id), false); };
  const g = crear(env, { monto: 1000000, cuenta: 'Bancolombia' });
  env.ok('guardarGasto', { id: g.id, monto: 2000000 }); // su primera salida (1.000.000 + 4.000) quedó anulada: no debe volver
  conciliar(env, () => true);
  let antes = todo();
  quitar(g.id);
  assert.equal(saldos(env), '0 0 0');
  const r = env.ok('restaurarGasto', { id: g.id });
  // 2.000.000 × 0,004 = 8.000
  assert.equal([r.id, r.valor, r.gmf_cop, r.conciliado, env.saldo('Bancolombia')].join('|'), g.id + '|2000000|8000|true|-2008000');
  assert.equal(todo(), antes);
  assert.equal(env.ok('getBitacora', { limite: 1 })[0].accion, 'restaurarGasto');
  // si en Bancos ya le habían quitado el 4x1000, no vuelve con él
  env.lock((c) => { c.filas_('movimientos_caja').concat().forEach((m) => { if (m.tipo === 'gmf') c.actualizar_('movimientos_caja', m, { anulado: true }); }); c.filas_('gastos').forEach((x) => { if (x.origen === 'gmf') c.actualizar_('gastos', x, { anulado: true }); }); });
  antes = todo(); quitar(g.id);
  env.ok('restaurarGasto', { id: g.id, gmf: false });
  assert.equal(todo(), antes);
  // uno en USDT, uno sin cuenta y uno de la carga inicial que dice la cuenta pero no estaba en la caja: ese no descuenta nada al volver
  const usdt = crear(env, { monto: 10.5, tasa: 3601, cuenta: 'Wallet USDT' }), sin = crear(env, { descripcion: 'Sin cuenta', cuenta: '' });
  env.sembrar('gastos', [{ id: 'GA-000090', fecha: '2026-11-03', descripcion: 'pago varios', clase: 'operativo', subcategoria: 'Otros operativos', categoria_id: cat(env, 'Otros operativos'), valor: 150000, cuenta_id: env.cuenta('Bancolombia'), usuario: 'migracion', anulado: false }]);
  antes = todo();
  [usdt.id, sin.id, 'GA-000090'].forEach((id) => { quitar(id); env.ok('restaurarGasto', { id }); assert.equal(todo(), antes, id); });
  assert.equal(env.ok('listarGastos', { id: 'GA-000090' }).gastos[0].origen, 'migracion');
  // solo lo eliminado, y no lo que creó la app
  assert.match(mensaje(env, 'restaurarGasto', { id: g.id }), /no está eliminado/);
  assert.equal(env.falla('restaurarGasto', { id: env.filas('gastos').find((x) => x.origen === 'gmf').id }), 'VALIDATION');
  assert.equal(env.falla('restaurarGasto', {}), 'VALIDATION');
  assert.equal(todo(), antes);
});

test('listar: filtra por fechas, clase, categoría, cuenta y texto, y las sumas siguen al filtro', () => {
  const env = base();
  crear(env, { fecha: '2026-11-30', descripcion: 'Nómina de noviembre', categoria: 'Nómina y honorarios', monto: 1800000, cuenta: 'Bancolombia' }); // 4x1000 = 7.200
  crear(env, { fecha: '2026-12-01', descripcion: 'Nómina de diciembre', categoria: 'Nómina y honorarios', monto: 1900000, cuenta: 'Efectivo' });
  crear(env, { fecha: '2026-12-15', descripcion: 'Domicilio a cliente', categoria: 'Transporte y domicilios', monto: 25000, cuenta: 'Efectivo' });
  crear(env, { fecha: '2026-12-15', descripcion: 'Mercado', categoria: 'Gasto personal o familiar', monto: 320000, cuenta: '' });
  const l = (d) => { const r = env.ok('listarGastos', d); return r.gastos.length + ' ' + r.total + ' ' + r.por_clase.reduce((a, c) => a + c.valor, 0) + ' ' + r.por_categoria.reduce((a, c) => a + c.n, 0); };
  assert.equal(l({}), '5 4052200 4052200 5');
  assert.equal(l({ desde: '2026-12-01', hasta: '2026-12-31' }), '3 2245000 2245000 3');
  assert.equal(l({ hasta: '2026-11-30' }), '2 1807200 1807200 2');
  assert.equal(l({ clase: 'personal_socio' }), '1 320000 320000 1');
  assert.equal(l({ categoria_id: cat(env, 'Nómina y honorarios') }), '2 3700000 3700000 2');
  assert.equal(l({ cuenta_id: env.cuenta('Efectivo') }), '2 1925000 1925000 2');
  assert.equal(l({ texto: 'nomina NOVIEMBRE' }), '2 1807200 1807200 2', 'sin tildes ni mayúsculas, y con el 4x1000 de ese gasto');
  assert.equal(l({ texto: '320.000' }), '1 320000 320000 1');
  assert.equal(l({ texto: '320000' }), '1 320000 320000 1');
  assert.equal(l({ texto: 'sin cuenta' }), '1 320000 320000 1');
  assert.equal(env.falla('listarGastos', { desde: '2026-12-31', hasta: '2026-12-01' }), 'VALIDATION');
  assert.equal(env.falla('listarGastos', { clase: 'otra' }), 'VALIDATION');
});

test('lo que llega mal se rechaza con un mensaje que dice qué hacer, y no queda nada guardado', () => {
  const env = base();
  const mal = [
    [{ monto: 0 }, /Escriba el valor del gasto/], [{ monto: -5000 }, /Escriba el valor del gasto/], [{ monto: '' }, /Escriba el valor del gasto/], [{ monto: 'abc' }, /Escriba el valor del gasto/],
    [{ monto: 0.004, cuenta: 'Wallet USDT' }, /valor del gasto en USDT/], [{ monto: 10, cuenta: 'Wallet USDT', tasa: 37 }, /La tasa debe estar entre/],
    [{ categoria_id: 'CG-999999' }, /No existe la categoría/], [{ cuenta_id: 'CU-999999' }, /No existe el medio de pago/],
    [{ fecha: '2026-12-21' }, /no puede ser futura/], [{ fecha: '20 de diciembre' }, /no es válida/], [{ fecha: '2026-02-31' }, /no es válida/], [{ id: 'GA-999999' }, /No existe el gasto/]
  ];
  mal.forEach(([d, re]) => assert.match(mensaje(env, 'guardarGasto', datos(env, d)), re, JSON.stringify(d)));
  assert.match(mensaje(env, 'guardarGasto', { monto: 1000, descripcion: 'x' }), /Elija la categoría/);
  assert.equal(env.filas('gastos').length + env.filas('movimientos_caja').length, 0);
  assert.equal(crear(env, { descripcion: 'x'.repeat(500) }).descripcion.length, 200);
  assert.equal(crear(env, { fecha: '' }).fecha, '2026-12-20', 'sin fecha es hoy');
});

test('si el celular reintenta el mismo guardado no queda doble', () => {
  const env = base();
  const d = datos(env, { monto: 1000000, cuenta: 'Bancolombia' });
  const a = env.api('guardarGasto', d, env.admin, 'op-1'), b = env.api('guardarGasto', d, env.admin, 'op-1');
  assert.equal([a.ok, a.repetida, b.ok, b.repetida, b.data.id === a.data.id].join(), 'true,,true,true,true');
  assert.equal(env.saldo('Bancolombia'), -1004000);
});

test('categorías: crear, no repetir, cambiar nombre y clase con sus gastos', () => {
  const env = base();
  const ini = env.ok('listarCategorias', {});
  assert.equal(ini.categorias.length, 18);
  assert.equal(ini.clases.map((c) => c.id).join(), 'operativo,financiero,personal_socio,inversion_local');
  // las de CATEGORIAS_SISTEMA (otros módulos agregan las suyas) se reconocen aunque todavía no se hayan usado, y dicen para qué son
  const suyas = ini.categorias.filter((c) => c.sistema);
  assert.equal(['4x1000', 'Comisiones bancarias', 'Intereses de préstamos'].every((n) => suyas.some((c) => c.nombre === n)) && suyas.every((c) => c.uso) && !suyas.some((c) => c.nombre === 'Arriendo y administración'), true);
  assert.equal(ini.categorias.slice(0, 9).every((c) => c.clase === 'operativo') && ini.categorias[0].nombre === 'Arriendo y administración', true, 'por clase y nombre');
  const c = env.ok('guardarCategoria', { nombre: '  parqueadero   mensual ', clase: 'operativo' });
  assert.equal([c.nombre, c.clase_nombre, c.activa, c.gastos, c.total, c.sistema].join('|'), 'Parqueadero mensual|Operativo|true|0|0|false');
  assert.equal(env.falla('guardarCategoria', { nombre: 'PARQUEADERO MENSUAL', clase: 'financiero' }), 'CONFLICT');
  assert.equal(env.falla('guardarCategoria', { nombre: '', clase: 'operativo' }), 'VALIDATION');
  assert.equal(env.falla('guardarCategoria', { nombre: 'Otra', clase: 'nada' }), 'VALIDATION');
  crear(env, { categoria_id: c.id, monto: 90000 }); crear(env, { categoria_id: c.id, monto: 60000, fecha: '2026-10-03' });
  const e = env.ok('guardarCategoria', { id: c.id, nombre: 'Parqueadero del socio', clase: 'personal_socio' });
  assert.equal([e.id, e.nombre, e.clase, e.gastos, e.total, e.desde, e.hasta].join('|'), c.id + '|Parqueadero del socio|personal_socio|2|150000|2026-10-03|2026-12-10');
  assert.equal(vivos(env).map((g) => g.clase + ' ' + g.subcategoria).join(' · '), 'personal_socio Parqueadero del socio · personal_socio Parqueadero del socio');
  assert.equal(env.ok('listarGastos', {}).por_clase[2].valor, 150000);
  assert.equal(env.falla('guardarCategoria', { id: c.id, nombre: 'Nómina y honorarios', clase: 'operativo' }), 'CONFLICT');
  // cambiar solo mayúsculas del mismo nombre sí se puede
  assert.equal(env.ok('guardarCategoria', { id: c.id, nombre: 'PARQUEADERO DEL SOCIO', clase: 'personal_socio' }).nombre, 'PARQUEADERO DEL SOCIO');
  // lo escrito antes se propone con su categoría
  crear(env, { descripcion: 'Bolsas y cajas', categoria: 'Empaques e insumos', monto: 1000 });
  assert.deepEqual(plano(env.ok('listarCategorias', {}).recientes[0]), { descripcion: 'Bolsas y cajas', categoria_id: cat(env, 'Empaques e insumos') });
});

test('categoría desactivada: no se puede elegir para uno nuevo, pero sus gastos siguen contando', () => {
  const env = base();
  const id = cat(env, 'Publicidad y ventas'), g = crear(env, { categoria_id: id, monto: 100000 });
  assert.equal(env.ok('guardarCategoria', { id, activa: false }).activa, false);
  assert.equal(env.ok('listarCategorias', {}).categorias.some((c) => c.id === id), false);
  assert.equal(env.ok('listarCategorias', { incluir_inactivas: true }).categorias.find((c) => c.id === id).total, 100000);
  assert.match(mensaje(env, 'guardarGasto', datos(env, { categoria_id: id })), /está desactivada/);
  assert.equal(env.ok('guardarGasto', { id: g.id, monto: 120000 }).categoria, 'Publicidad y ventas', 'el que ya la tenía se puede corregir');
  assert.equal(env.ok('listarGastos', {}).total, 120000);
  assert.equal(env.ok('guardarCategoria', { id, activa: true }).activa, true);
});

test('categorías que usa la app: se renombran y siguen funcionando, pero no cambian de clase ni se eliminan', () => {
  const env = base();
  const id = cat(env, '4x1000');
  assert.equal(env.ok('guardarCategoria', { id, nombre: 'Impuesto 4 por mil', clase: 'financiero' }).sistema, true);
  crear(env, { monto: 1000000, cuenta: 'Bancolombia' });
  const gmf = vivos(env).find((g) => g.origen === 'gmf');
  assert.equal([gmf.categoria_id === id, gmf.subcategoria].join(), 'true,Impuesto 4 por mil', 'el 4x1000 nuevo cae en la misma categoría');
  assert.equal(env.filas('categorias_gasto').filter((c) => c.nombre === '4x1000').length, 0, 'no se creó otra');
  [{ id, clase: 'operativo' }, { id, activa: false }].forEach((d) => assert.match(mensaje(env, 'guardarCategoria', d), /la usa la app para el 4x1000/));
  assert.match(mensaje(env, 'eliminarCategoria', { id, mover_a: cat(env, 'Servicios y aseo') }), /no eliminarla/);
  assert.equal(env.fila('categorias_gasto', id).activa, true);
});

test('eliminar una categoría: con gastos hay que decir a cuál pasan; si se vuelve a crear, es la misma', () => {
  const env = base();
  const id = cat(env, 'Empaques e insumos'), destino = cat(env, 'Otros operativos');
  const a = crear(env, { categoria_id: id, monto: 30000, cuenta: 'Efectivo' }), b = crear(env, { categoria_id: id, monto: 20000 });
  env.ok('eliminarGasto', { id: b.id }); // los eliminados no cuentan, pero también se pasan para que no queden sueltos
  assert.match(mensaje(env, 'eliminarCategoria', { id }), /tiene 1 gasto\. Elija a cuál categoría pasarlo/);
  assert.equal(env.falla('eliminarCategoria', { id, mover_a: id }), 'VALIDATION');
  assert.deepEqual(plano(env.ok('eliminarCategoria', { id, mover_a: destino })), { ok: true, movidos: 1 });
  assert.equal([a, b].map((g) => env.fila('gastos', g.id).subcategoria).join(), 'Otros operativos,Otros operativos');
  assert.equal(env.saldo('Efectivo'), -30000, 'la caja no cambia');
  assert.equal(env.fila('categorias_gasto', id).activa, false);
  const n = env.filas('categorias_gasto').length;
  const otra = env.ok('guardarCategoria', { nombre: 'empaques e insumos', clase: 'inversion_local' });
  assert.equal([otra.id, otra.nombre, otra.clase, otra.activa, env.filas('categorias_gasto').length].join('|'), [id, 'Empaques e insumos', 'inversion_local', true, n].join('|'));
  assert.deepEqual(plano(env.ok('eliminarCategoria', { id })), { ok: true, movidos: 0 }, 'sin gastos se elimina de una vez');
  // desactivada, con gastos y en otra clase: hay que decidir en Categorías, no se mezclan solas
  const pub = cat(env, 'Publicidad y ventas');
  crear(env, { categoria_id: pub }); env.ok('guardarCategoria', { id: pub, activa: false });
  assert.match(mensaje(env, 'guardarCategoria', { nombre: 'Publicidad y ventas', clase: 'personal_socio' }), /desactivada, en la clase operativo y tiene 1 gasto/);
  assert.match(mensaje(env, 'guardarCategoria', { id: destino, nombre: 'publicidad y ventas' }), /ya existe, desactivada/, 'ni cambiándole el nombre a otra');
  assert.equal(env.ok('guardarCategoria', { nombre: 'Publicidad y ventas', clase: 'operativo' }).gastos, 1, 'en la misma clase vuelve con sus gastos');
});

// ---------- Gastos que todavía no se han pagado ----------

const PROV = 'TE-000002';
/** Uno por pagar: 500.000 del arriendo, que se le deben a PROVEEDOR UNO. */
const deber = (env, d) => crear(env, Object.assign({ descripcion: 'Arriendo de diciembre', monto: 500000, por_pagar: true, proveedor_id: PROV }, d));
const deuda = (env, id) => env.ok('listarPorPagar', { estado: 'todas' }).cuentas.find((c) => c.id === id);
const elGasto = (env, id) => env.ok('listarGastos', { id }).gastos[0] || null;
const pagar = (env, cxp, monto, cuenta, extra) => env.ok('pagarProveedor', Object.assign({ cxp_id: cxp, monto, cuenta_id: env.cuenta(cuenta) }, extra));
const negocio = (env) => { const r = env.ok('getResumen', { tipo: 'mes' }); return [r.utilidad_neta, r.hoy.patrimonio_cop, r.hoy.debe_cop].join(' '); };

test('un gasto sin pagar baja la ganancia desde su fecha, queda en Por pagar y no mueve la caja; pagarlo no lo cuenta otra vez', () => {
  const env = base();
  assert.equal(negocio(env), '0 6000000 0', 'tres equipos que costaron 6.000.000');
  const g = deber(env, { fecha: '2026-12-15', vence: '2026-12-28' }), id = g.pago.cxp_id;
  assert.equal([g.valor, g.moneda, g.cuenta_id, g.cuenta, g.gmf_cop, g.origen, g.origen_texto, g.ref_tipo, g.ref_id === id, g.editable, g.revisar, g.categoria].join('|'),
    '500000|COP|||0|por_pagar|Cuenta por pagar|cuentas_por_pagar|true|false|false|Arriendo y administración');
  assert.deepEqual(plano(g.pago), { cxp_id: id, estado: 'pendiente', texto: 'Por pagar', proveedor_id: PROV, proveedor: 'PROVEEDOR UNO', vence: '2026-12-28', moneda: 'COP', pagado: 0, pendiente: 500000, pendiente_cop: 500000 });
  let c = deuda(env, id);
  assert.equal([c.fecha, c.vence, c.concepto, c.proveedor, c.valor, c.estado, c.gasto.id === g.id, c.gasto.categoria].join('|'), '2026-12-15|2026-12-28|Arriendo de diciembre|PROVEEDOR UNO|500000|pendiente|true|Arriendo y administración');
  assert.equal([saldos(env), cajaViva(env).length].join('|'), '0 0 0|0', 'la caja la mueve el pago');
  assert.equal(negocio(env), '-500000 5500000 500000', 'baja la ganancia y el patrimonio, y se debe');

  // paga 200.000 en efectivo y el resto por el banco: 300.000 y 1.200 de 4x1000
  pagar(env, id, 200000, 'Efectivo');
  assert.equal([elGasto(env, g.id).pago.texto, elGasto(env, g.id).pago.pendiente, elGasto(env, g.id).valor].join('|'), 'Pagado en parte|300000|500000');
  assert.equal(negocio(env), '-500000 5500000 300000', 'pagar no es otro gasto: sale la plata y baja la deuda');
  pagar(env, id, 300000, 'Bancolombia');
  assert.equal(elGasto(env, g.id).pago.texto, 'Pagado');
  assert.equal([negocio(env), saldos(env)].join('|'), '-501200 5498800 0|-301200 -200000 0', 'solo se suma el 4x1000 del pago');
  assert.equal(vivos(env).map((x) => x.origen + ' ' + x.valor).join(' · '), 'por_pagar 500000 · gmf 1200');
  // anular un pago vuelve a dejarlo pendiente
  env.ok('anularPagoProveedor', { id: deuda(env, id).pagos[1].id, motivo: 'era de otra cuenta' });
  assert.equal([elGasto(env, g.id).pago.texto, negocio(env)].join('|'), 'Pagado en parte|-500000 5500000 300000');

  // sin decir a quién ni para cuándo también sirve
  const otro = deber(env, { descripcion: '', categoria: 'Servicios y aseo', monto: 80000, proveedor_id: '' });
  assert.deepEqual([otro.descripcion, otro.pago.proveedor, otro.pago.vence, deuda(env, otro.pago.cxp_id).concepto], ['Servicios y aseo', '', '', 'Servicios y aseo']);
});

test('una deuda que no se marca como gasto sigue como siempre: al pagarla baja el patrimonio y no la ganancia', () => {
  const env = base();
  const c = env.ok('guardarPorPagar', { concepto: 'Saldo de antes', moneda: 'COP', valor: 500000 });
  assert.equal([c.gasto, env.filas('gastos').length, negocio(env)].join('|'), '|0|0 5500000 500000');
  pagar(env, c.id, 500000, 'Efectivo');
  assert.equal([env.filas('gastos').length, negocio(env)].join('|'), '0|0 5500000 0');
});

test('un gasto por pagar en USDT vale lo pagado a la tasa de cada pago y lo que falta a la de hoy', () => {
  const env = base();
  env.fijarParametro('tasa_auto', 3700);
  const g = deber(env, { descripcion: 'Pauta', categoria: 'Publicidad y ventas', monto: '100', moneda: 'USDT', tasa: 3600 }), id = g.pago.cxp_id;
  // el día que ocurrió eran 360.000; hoy, con la tasa en 3.700, son 370.000
  assert.equal([deuda(env, id).valor_registro_cop, g.valor, g.moneda, g.monto_moneda, g.tasa, g.pago.moneda, g.pago.pendiente, g.pago.pendiente_cop].join('|'), '360000|370000|USDT|100|3700|USDT|100|370000');
  const vale = () => { const x = elGasto(env, g.id); assert.equal(x.valor, deuda(env, id).costo_cop, 'el gasto y la deuda valen lo mismo'); assert.equal(Math.round(x.monto_moneda * x.tasa), x.valor); return x.valor; };
  pagar(env, id, 40, 'Wallet USDT', { tasa: 3800 });
  assert.equal(vale(), 374000, '40 × 3.800 + 60 × 3.700');
  env.ok('fijarTasaManual', { valor: 4000 });
  assert.equal(vale(), 392000, '152.000 + 60 × 4.000, al poner la tasa a mano');
  env.ok('quitarTasaManual', {});
  assert.equal(vale(), 374000, 'y al quitarla');
  env.fijarParametro('tasa_auto', 3900); env.ctx.recalcularEstimados_();
  assert.equal(vale(), 386000, '152.000 + 60 × 3.900, en la madrugada');
  pagar(env, id, 60, 'Bancolombia', { tasa: 3950, gmf: false }); // 60 × 3.950 = 237.000 pesos
  assert.equal([vale(), elGasto(env, g.id).pago.texto, saldos(env)].join('|'), '389000|Pagado|-237000 0 -40');
  env.fijarParametro('tasa_auto', 5000); env.ctx.recalcularEstimados_();
  assert.equal(vale(), 389000, 'ya pagado no cambia con la tasa');
  // si la tasa de un día viejo no se sabe, la pide: con la de hoy quedaría mal
  assert.match(mensaje(env, 'guardarGasto', datos(env, { fecha: '2026-09-01', monto: 10, moneda: 'USDT', por_pagar: true })), /No quedó guardada la tasa del 1-sep-2026/);
});

test('corregir, desmarcar o anular la deuda cambia su gasto; el gasto no se toca por separado', () => {
  const env = base();
  const g = deber(env), id = g.pago.cxp_id, pub = cat(env, 'Publicidad y ventas');
  const dice = (r, re) => assert.match(r, re);
  dice(mensaje(env, 'guardarGasto', { id: g.id, monto: 1 }), /"Arriendo de diciembre" es de una deuda: aquí no se cambia\. Corríjalo en Compras › Por pagar\./);
  dice(mensaje(env, 'eliminarGasto', { id: g.id }), /es de una deuda/);
  dice(mensaje(env, 'reclasificarGastos', { ids: [g.id], categoria_id: pub }), /es de una deuda/);
  dice(mensaje(env, 'restaurarGasto', { id: g.id }), /no está eliminado/);

  let c = env.ok('guardarPorPagar', { id, valor: 450000, fecha: '2026-11-30', concepto: 'Arriendo de noviembre' });
  assert.equal(c.gasto.id, g.id, 'es el mismo gasto');
  assert.equal([elGasto(env, g.id)].map((x) => [x.fecha, x.descripcion, x.valor, x.monto_moneda, x.categoria].join('|')).join(), '2026-11-30|Arriendo de noviembre|450000|450000|Arriendo y administración');
  c = env.ok('guardarPorPagar', { id, categoria_id: pub });
  assert.equal([c.gasto.categoria, elGasto(env, g.id).categoria, elGasto(env, g.id).clase, env.fila('gastos', g.id).subcategoria].join('|'), 'Publicidad y ventas|Publicidad y ventas|operativo|Publicidad y ventas');
  c = env.ok('guardarPorPagar', { id, moneda: 'USDT', valor: 50, tasa: 3600 });
  assert.equal([elGasto(env, g.id).valor, elGasto(env, g.id).moneda].join('|'), '185000|USDT', '50 × 3.700');
  c = env.ok('guardarPorPagar', { id, moneda: 'COP', valor: 450000 });
  assert.equal([elGasto(env, g.id).valor, elGasto(env, g.id).moneda, elGasto(env, g.id).tasa].join('|'), '450000|COP|');

  // deja de ser un gasto: la deuda sigue, y ya no cuenta en la ganancia
  c = env.ok('guardarPorPagar', { id, es_gasto: false });
  assert.deepEqual([c.gasto, c.pendiente, elGasto(env, g.id), vivos(env).length], [null, 450000, null, 0]);
  dice(mensaje(env, 'restaurarGasto', { id: g.id }), /era de una deuda: anótela otra vez, o márquela como gasto, en Compras › Por pagar/);
  dice(mensaje(env, 'guardarPorPagar', { id, es_gasto: true }), /Elija la categoría del gasto/);
  // y se puede volver a marcar, aunque ya esté pagada
  pagar(env, id, 450000, 'Efectivo');
  c = env.ok('guardarPorPagar', { id, es_gasto: true, categoria_id: pub });
  assert.deepEqual([c.gasto.categoria, elGasto(env, c.gasto.id).pago.texto, elGasto(env, c.gasto.id).valor, vivos(env).length], ['Publicidad y ventas', 'Pagado', 450000, 1]);

  // se llama como lo escribió, aunque la deuda guarde "flete" en minúscula
  c = env.ok('guardarPorPagar', { concepto: 'Flete', moneda: 'COP', valor: 20000, es_gasto: true, categoria_id: pub });
  assert.equal(elGasto(env, c.gasto.id).descripcion, 'Flete');

  const h = deber(env, { descripcion: 'Contador', categoria: 'Nómina y honorarios', monto: 300000 });
  env.ok('anularPorPagar', { id: h.pago.cxp_id, motivo: 'se registró dos veces' });
  assert.deepEqual([elGasto(env, h.id), env.fila('gastos', h.id).anulado, deuda(env, h.pago.cxp_id).gasto], [null, true, null]);
  dice(mensaje(env, 'guardarPorPagar', { id: h.pago.cxp_id, es_gasto: true, categoria_id: pub }), /está anulada/);
});

test('registrar como pagado algo que ya se debía pregunta antes: contaría dos veces y la deuda seguiría sin pagar', () => {
  const env = base();
  const g = deber(env, { fecha: '2026-12-01' }), id = g.pago.cxp_id, choca = (d) => env.api('guardarGasto', datos(env, d), env.admin);
  let r = choca({ fecha: '2026-12-18', descripcion: 'Arriendo', monto: 500000, cuenta: 'Bancolombia' }); // con otro nombre, pero de la misma categoría y por lo mismo
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_repetido');
  assert.equal(r.error, 'Ese gasto parece uno que ya anotó y falta pagar: Arriendo de diciembre a PROVEEDOR UNO, del 1-dic-2026, por $500.000. Para pagarlo, búsquelo en Gastos y toque "Pagar". ¿Registrar otro aparte?');
  assert.equal(choca({ descripcion: 'Arriendo de DICIEMBRE', categoria: 'Otros operativos', monto: 500000, cuenta: '' }).campo, 'confirmar_repetido', 'o con el mismo nombre en otra categoría');
  pagar(env, id, 200000, 'Efectivo');
  assert.equal(choca({ monto: 300000, cuenta: 'Efectivo' }).campo, 'confirmar_repetido', 'o por lo que le falta');
  ['Efectivo', 'Wallet USDT'].forEach((cuenta) => assert.equal(choca({ monto: cuenta === 'Efectivo' ? 120000 : 300000, cuenta }).ok, true, 'otro valor, o en otra moneda, no es el mismo'));
  assert.equal(choca({ categoria: 'Servicios y aseo', monto: 300000, cuenta: 'Efectivo' }).ok, true, 'ni otro nombre en otra categoría');
  assert.equal(choca({ monto: 500000, cuenta: 'Efectivo', confirmar_repetido: true }).ok, true, 'si dice que sí, lo registra');
  pagar(env, id, 300000, 'Efectivo');
  assert.equal(choca({ fecha: '2026-12-19', monto: 500000, cuenta: 'Efectivo' }).ok, true, 'ya pagado no hay nada que preguntar');
  // dos por pagar iguales el mismo día, por cualquiera de las dos puertas
  r = choca({ fecha: '2026-12-01', descripcion: 'Arriendo de diciembre', monto: 500000, por_pagar: true });
  assert.match(r.error, /Ya hay un gasto igual con esa fecha: Arriendo de diciembre por \$500\.000 \(quedó por pagar\)\. ¿Registrar otro\?/);
  const d = { concepto: 'Arriendo de diciembre', fecha: '2026-12-01', moneda: 'COP', valor: 500000 };
  assert.equal(env.api('guardarPorPagar', Object.assign({ es_gasto: true, categoria_id: cat(env, 'Otros operativos') }, d), env.admin).campo, 'confirmar_repetido');
  assert.equal(env.api('guardarPorPagar', d, env.admin).ok, true, 'si no es un gasto no hay con qué confundirla');
});

test('uno que se había registrado como pagado, o sin cuenta, puede quedar por pagar: la plata vuelve a su cuenta', () => {
  const env = base();
  const a = crear(env, { descripcion: 'Contador', categoria: 'Nómina y honorarios', monto: 300000, cuenta: 'Bancolombia' });
  assert.equal(saldos(env), '-301200 0 0');
  const b = env.ok('guardarGasto', { id: a.id, por_pagar: true, proveedor_id: PROV, vence: '2027-01-05' });
  assert.equal([b.id === a.id, b.valor, b.cuenta_id, b.pago.texto, b.pago.proveedor, b.pago.vence, b.pago.pendiente, saldos(env)].join('|'), 'true|300000||Por pagar|PROVEEDOR UNO|2027-01-05|300000|0 0 0');
  assert.equal([vivos(env).length, cajaViva(env).length].join(), '1,0', 'sin su salida de caja y sin su 4x1000');
  assert.match(mensaje(env, 'guardarGasto', { id: a.id, cuenta_id: env.cuenta('Efectivo') }), /es de una deuda/, 'desde ahí se paga con la deuda');
  // uno de la carga inicial sin fecha: hay que ponérsela
  env.lock((c) => c.insertar_('gastos', { id: 'GA-000900', fecha: '', descripcion: 'Aviso del local', clase: 'operativo', subcategoria: 'Otros operativos', categoria_id: cat(env, 'Otros operativos'), valor: 90000, cuenta_id: '', usuario: 'migracion', anulado: false }));
  assert.match(mensaje(env, 'guardarGasto', { id: 'GA-000900', por_pagar: true }), /Escriba la fecha del gasto/);
  assert.equal(env.ok('guardarGasto', { id: 'GA-000900', por_pagar: true, fecha: '2026-12-03' }).pago.pendiente, 90000);
  // si ya estaba conciliado con el banco, primero pregunta
  const c = crear(env, { monto: 50000, cuenta: 'Bancolombia' });
  conciliar(env, (m) => m.ref_id === c.id);
  assert.equal(env.api('guardarGasto', { id: c.id, por_pagar: true }, env.admin).campo, 'confirmar_conciliado');
  assert.equal(env.ok('guardarGasto', { id: c.id, por_pagar: true, confirmar_conciliado: true }).pago.texto, 'Por pagar');
});

test('lo que no sirve en un gasto por pagar se dice y no queda ni el gasto ni la deuda', () => {
  const env = base();
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000003'), { activo: false }));
  [
    [{ cuenta: 'Efectivo' }, /Elija una sola opción/], [{ vence: '2026-12-01' }, /vencimiento no puede ser anterior/], [{ fecha: '2026-12-21' }, /no puede ser futura/], [{ proveedor_id: 'TE-000003' }, /está inactivo/],
    [{ proveedor_id: 'TE-999999' }, /proveedor/], [{ moneda: 'EUR' }, /en USDT o en pesos/], [{ monto: 0 }, /mayor que cero/], [{ descripcion: 'x'.repeat(61) }, /máximo 60 letras/], [{ categoria_id: 'CG-999999' }, /categoría/]
  ].forEach(([d, re]) => assert.match(mensaje(env, 'guardarGasto', datos(env, Object.assign({ descripcion: 'Arriendo', por_pagar: true }, d))), re, JSON.stringify(d)));
  assert.equal([env.filas('gastos').length, env.filas('cuentas_por_pagar').length].join(), '0,0');
});

test('la lista: cuáles faltan por pagar, de cualquier fecha, y se encuentran por a quién se le debe', () => {
  const env = base();
  const a = deber(env, { fecha: '2026-10-05', descripcion: 'Arriendo de octubre' }), b = deber(env, { fecha: '2026-12-05', descripcion: 'Pauta', categoria: 'Publicidad y ventas', monto: 20, moneda: 'USDT', tasa: 3600, proveedor_id: '' });
  const c = deber(env, { fecha: '2026-12-06', descripcion: 'Contador', categoria: 'Nómina y honorarios', monto: 90000 });
  crear(env, { fecha: '2026-12-07', descripcion: 'Domicilio', monto: 15000, cuenta: 'Efectivo' }); crear(env, { fecha: '2026-12-08', descripcion: 'Papelería', monto: 5000, cuenta: '' });
  pagar(env, a.pago.cxp_id, 100000, 'Efectivo'); pagar(env, c.pago.cxp_id, 90000, 'Efectivo');
  const dic = env.ok('listarGastos', { desde: '2026-12-01', hasta: '2026-12-31' });
  // faltan 400.000 del arriendo y 20 USDT a 3.700 = 74.000, aunque uno sea de octubre
  assert.deepEqual(plano(dic.por_pagar), { n: 2, total: 474000 });
  assert.deepEqual(plano(dic.por_revisar), { n: 0, total: 0 });
  assert.equal(dic.total, 74000 + 90000 + 15000 + 5000, 'en el total van completos, los haya pagado o no');
  assert.equal(dic.gastos.map((g) => g.descripcion + ' ' + (g.pago ? g.pago.texto : '-')).join(' · '), 'Papelería - · Domicilio - · Contador Pagado · Pauta Por pagar');
  const falta = env.ok('listarGastos', { falta_pagar: true });
  assert.equal(falta.gastos.map((g) => [g.descripcion, g.pago.texto, g.pago.pendiente].join(' ')).join(' · '), 'Pauta Por pagar 20 · Arriendo de octubre Pagado en parte 400000');
  const busca = (texto) => env.ok('listarGastos', { texto }).gastos.map((g) => g.descripcion).join(' · ');
  assert.equal([busca('proveedor uno'), busca('por pagar pauta'), busca('sin cuenta'), busca('pagado en parte')].join(' | '), 'Contador · Arriendo de octubre | Pauta | Papelería | Arriendo de octubre');
  // al volver a escribirlo se propone su categoría, como con los demás
  assert.deepEqual(plano(env.ok('listarCategorias', {}).recientes.filter((x) => x.descripcion === 'Contador')), [{ descripcion: 'Contador', categoria_id: cat(env, 'Nómina y honorarios') }]);
});

test('categorías, nombres repetidos, bitácora, plantilla y copia completa también entienden el gasto por pagar', () => {
  const env = base();
  const g = deber(env, { categoria: 'Publicidad y ventas', vence: '2026-12-31' }), id = g.pago.cxp_id, pub = cat(env, 'Publicidad y ventas'), otros = cat(env, 'Otros operativos');
  env.ok('guardarCategoria', { id: pub, nombre: 'Publicidad', clase: 'operativo' });
  assert.equal([deuda(env, id).gasto.categoria, elGasto(env, g.id).categoria].join(), 'Publicidad,Publicidad');
  assert.match(mensaje(env, 'eliminarCategoria', { id: pub }), /tiene 1 gasto/);
  env.ok('eliminarCategoria', { id: pub, mover_a: otros });
  assert.deepEqual([deuda(env, id).gasto.categoria_id, elGasto(env, g.id).categoria_id], [otros, otros], 'la deuda dice la categoría a la que pasó');
  env.ok('guardarPorPagar', { id, nota: 'llamar antes' });
  assert.equal(elGasto(env, g.id).categoria_id, otros, 'corregir otra cosa no la cambia');
  // una desactivada se queda mientras no la cambien
  env.ok('guardarCategoria', { id: otros, activa: false });
  assert.equal(env.ok('guardarPorPagar', { id, valor: 480000 }).gasto.categoria_id, otros);
  assert.match(mensaje(env, 'guardarPorPagar', { concepto: 'Otra', moneda: 'COP', valor: 1000, es_gasto: true, categoria_id: otros }), /está desactivada/);

  // al unir dos fichas del mismo proveedor, la deuda y su gasto pasan a la que queda
  env.ok('unirTerceros', { id: 'TE-000001', repetidos: [PROV], confirmar_unir: true });
  assert.equal(elGasto(env, g.id).pago.proveedor_id, 'TE-000001');

  // la hoja "Gastos por revisar" del Excel no lo trae, porque ahí no se podría cambiar
  const rev = cat(env, 'Sin soporte (revisar)');
  crear(env, { descripcion: 'Suelto', categoria_id: rev, monto: 7000 }); deber(env, { descripcion: 'Con deuda', categoria_id: rev, monto: 8000, proveedor_id: '' });
  assert.equal(env.ok('datosPlantilla', {}).hojas.gastos.map((x) => x.que).join(), 'Suelto');
  assert.equal(env.ok('listarGastos', {}).por_revisar.n, 1);

  // la copia completa dice de dónde viene y con cuál deuda va, sin decir que falta pagar uno que ya se pagó
  pagar(env, id, 480000, 'Efectivo');
  const hoja = env.ok('exportarTodo').hojas.find((h) => h.nombre === 'Gastos'), col = (n) => hoja.encabezados.indexOf(n), fila = hoja.filas.find((f) => f[col('Código')] === g.id);
  assert.deepEqual([fila[col('Origen')], fila[col('Viene de (código)')], fila[col('Valor (pesos)')], fila[col('Cuenta')], fila[col('Anulado')]], ['Cuenta por pagar', id, 480000, '', 'No']);
});

test('bitácora: el gasto por pagar y su deuda quedan escritos en palabras', () => {
  const env = base(), ultima = () => { const b = env.ok('getBitacora', { limite: 1 })[0]; return [b.accion_texto, b.sobre, b.detalle].join(' | '); };
  const g = deber(env, { vence: '2026-12-31' }), id = g.pago.cxp_id, pub = cat(env, 'Publicidad y ventas');
  assert.equal(ultima(), 'Registró un gasto | Arriendo de diciembre | Fecha: 10-dic-2026; Descripción: Arriendo de diciembre; Clase: Operativo; Valor: $500.000; Categoría: Arriendo y administración; Origen: por pagar; Proveedor: PROVEEDOR UNO; Vence: 31-dic-2026');
  env.ok('guardarPorPagar', { id, valor: 450000, categoria_id: pub });
  assert.equal(ultima(), 'Anotó una deuda | PROVEEDOR UNO | Valor: $500.000 → $450.000; Categoría: Arriendo y administración → Publicidad y ventas');
  env.ok('guardarPorPagar', { id, es_gasto: false });
  assert.equal(ultima(), 'Anotó una deuda | PROVEEDOR UNO | Es un gasto: Sí → No; Categoría: Publicidad y ventas → (vacío)');
  // sin decir a quién se le debe, lo que se hizo con ella se reconoce por su nombre
  const c = env.ok('guardarPorPagar', { concepto: 'Contador', moneda: 'COP', valor: 300000, es_gasto: true, categoria_id: cat(env, 'Nómina y honorarios') });
  assert.equal(ultima(), 'Anotó una deuda | Contador | Concepto: Contador; Valor: $300.000; Fecha: 20-dic-2026; Es un gasto: Sí; Categoría: Nómina y honorarios');
  env.ok('guardarPorPagar', { id: c.id, valor: 310000 });
  assert.equal(ultima(), 'Anotó una deuda | Contador | Valor: $300.000 → $310.000');
  pagar(env, c.id, 10000, 'Efectivo');
  assert.match(ultima(), /^Pagó una deuda \| Contador \| .*\$10\.000/);
  env.ok('anularPagoProveedor', { id: env.filas('pagos_proveedor')[0].id, motivo: 'no era' });
  assert.match(ultima(), /^Anuló un pago \| Contador \| .*no era/);
  env.ok('anularPorPagar', { id: c.id, motivo: 'repetida' });
  assert.match(ultima(), /^Anuló una deuda \| Contador \| .*repetida/);
  env.ok('guardarPorPagar', { concepto: 'Saldo de antes', moneda: 'COP', valor: 1000 });
  assert.equal(ultima(), 'Anotó una deuda | Saldo de antes | Concepto: Saldo de antes; Valor: $1.000; Fecha: 20-dic-2026', 'una deuda corriente no dice nada de gastos');
  // en USDT: el gasto vale pesos (100 × 3.700) y la deuda, USDT
  const u = deber(env, { descripcion: 'Pauta', categoria: 'Publicidad y ventas', monto: 100, moneda: 'USDT', tasa: 3600, proveedor_id: '' });
  assert.equal(ultima(), 'Registró un gasto | Pauta | Fecha: 10-dic-2026; Descripción: Pauta; Clase: Operativo; Valor: $370.000; Categoría: Publicidad y ventas; Valor en su moneda: 100 USDT; Tasa: $3.700; Origen: por pagar');
  env.ok('guardarPorPagar', { id: u.pago.cxp_id, valor: 110 });
  assert.equal(ultima(), 'Anotó una deuda | Pauta | Valor: 100 USDT → 110 USDT');
});

test('la ventana de registrar abre con una sola consulta: cuentas activas, su 4x1000 y la tasa', () => {
  const env = base();
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', 'Efectivo'), { activa: false }));
  env.lock((c) => c.actualizar_('cuentas', c.buscar_('cuentas', 'nombre', 'Bancolombia'), { fecha_saldo: '2026-12-01' }));
  const r = env.ok('listarCategorias', {});
  assert.equal(r.cuentas.map((c) => [c.cuenta, c.moneda, c.tipo, c.gmf, c.desde].join(' ')).join(' · '), 'Bancolombia COP banco true 2026-12-01 · Wallet USDT USDT wallet false ');
  assert.equal([r.gmf_4x1000, r.tasa].join(), '0.004,3700');
  assert.equal(JSON.stringify(r).includes('saldo'), false, 'los saldos no hacen falta aquí');
});

test('permisos: el asistente no puede ver ni tocar nada de gastos, y el rechazo no le cuenta nada', () => {
  const env = base();
  const g = crear(env, { descripcion: 'Arriendo secreto', monto: 2500000, cuenta: 'Bancolombia' });
  deber(env, { descripcion: 'Gasto secreto sin pagar', monto: 2500000 });
  const antes = JSON.stringify(dinero(env));
  const intentos = {
    listarGastos: {}, guardarGasto: datos(env, { cuenta: 'Efectivo' }), eliminarGasto: { id: g.id }, restaurarGasto: { id: g.id }, reclasificarGastos: { ids: [g.id], categoria_id: cat(env, 'Retiro del socio') },
    listarCategorias: {}, guardarCategoria: { nombre: 'Nueva', clase: 'operativo' }, eliminarCategoria: { id: cat(env, 'Nómina y honorarios') }
  };
  assert.deepEqual(Object.keys(intentos).sort(), Object.keys(env.ctx.accionesGastos_()).sort(), 'se prueban todas las acciones del módulo');
  Object.keys(intentos).forEach((a) => {
    const r = env.api(a, intentos[a], env.asis);
    assert.equal(r.code, 'FORBIDDEN', a);
    assert.equal(/secreto|arriendo|\d{3}/i.test(r.error), false, a);
    assert.equal(env.falla(a, intentos[a], 'sesion-falsa'), 'AUTH', a);
  });
  assert.equal(env.api('guardarGasto', datos(env, { por_pagar: true, proveedor_id: PROV }), env.asis).code, 'FORBIDDEN');
  assert.equal(JSON.stringify(dinero(env)), antes, 'no cambió nada');
  // y en lo que sí puede consultar no aparece ningún gasto
  ['getInicio', 'mediosPago', 'getCartera', 'listarEquipos'].forEach((a) => assert.equal(/arriendo|gasto|2500000|2\.500\.000/i.test(JSON.stringify(env.ok(a, {}, env.asis))), false, a));
});
