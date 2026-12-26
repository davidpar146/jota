'use strict';
/**
 * Control › Revisar datos (Revision.gs): no se queja de lo que está bien, encuentra lo que se daña y lo que la app corrige sola queda cuadrando.
 * Los daños son de dos clases: a mano, cambiando la hoja, y un guardado que Google corta en cualquiera de sus escrituras. Datos ficticios.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { base } = require('./base');
const { crearEntorno } = require('./harness');
const { hojaAnterior, vigilar, coherencia } = require('./google');
const { generar } = require('./generar_demo');

const UNO = 'TE-000001', PROV = 'TE-000002', DOS = 'TE-000004', B1 = 'BO-000001';
/** Los datos reales son privados: sin el archivo, esa prueba se salta. */
const REALES = process.env.JOTA_DATOS_REALES || path.join(__dirname, 'fixtures', 'jota_db_inicial.json');

// ---------- El mundo de las pruebas ----------

/** Guarda cómo está todo. Lo que devuelve lo deja otra vez así. */
function foto(env) {
  const hojas = env.libro.hojas.map((h) => [h, h.datos.map((r) => r.slice())]), cache = [...env.cache];
  return () => { hojas.forEach(([h, d]) => { h.datos = d.map((r) => r.slice()); }); env.cache.clear(); cache.forEach(([k, v]) => env.cache.set(k, v)); env.ctx.reiniciarCache_(); };
}

/** Un negocio con de todo, hecho con las acciones de la app. EQ-1 y EQ-2 vendidos en la 0001, EQ-3 en consignación con CLIENTE DOS, EQ-4 y EQ-5 en bodega. */
function mundo() {
  const env = base([1000000, 2000000, 3000000, 1500000, 1200000]), m = { env, banco: env.cuenta('Bancolombia'), efectivo: env.cuenta('Efectivo'), wallet: env.cuenta('Wallet USDT') };
  env.ok('registrarMovimiento', { cuenta_id: m.banco, tipo: 'ingreso', monto: 50000000, nota: 'aporte' });
  m.compra = env.ok('registrarCompraUsdt', { tipo: 'compra', cuenta_id: m.banco, wallet_id: m.wallet, usdt: 3000, tasa: 3700 }).id;
  m.traslado = env.ok('trasladarDinero', { origen_id: m.banco, destino_id: m.efectivo, monto: 300000 }).ref;
  m.venta = env.ok('crearVenta', { cliente_id: UNO, tipo: 'credito', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 1800000 }, { equipo_id: 'EQ-000002', precio_cop: 2800000 }], pagos: [{ medio_id: m.efectivo, monto: 1000000 }], confirmar_minimo: true });
  m.abono = env.ok('registrarAbono', { cliente_id: UNO, medio_id: m.banco, monto: 500000 }).id;
  m.favor = env.ok('registrarAbono', { cliente_id: DOS, medio_id: m.efectivo, monto: 345000, confirmar_excedente: true }).id;
  env.ok('entregarConsignacion', { cliente_id: DOS, equipos: [{ equipo_id: 'EQ-000003', precio_pactado: 3900000 }] });
  m.entrega = env.filas('consignaciones')[0].id;
  // con cupo, un cobro anotado y dos fechas que todavía no llegan
  env.ok('guardarTercero', { id: UNO, cupo_cop: 90000000 });
  env.ok('anotarCobro', { cliente_id: UNO, como: 'llamada', nota: 'consigna el lunes', promesa_fecha: '2026-12-28', promesa_cop: 700000 });
  m.pedido = env.ok('guardarPedido', { proveedor_id: PROV, moneda: 'USDT', fecha_estimada: '2027-01-15', lineas: [{ producto_id: 'PR-000001', cantidad: 3, valor_unit: 300 }] });
  m.linea = m.pedido.lineas[0].id;
  m.mercancia = env.filas('cuentas_por_pagar')[0].id;
  env.ok('pagarProveedor', { cxp_id: m.mercancia, cuenta_id: m.wallet, monto: 400, tasa: 3700 });
  m.pago = env.filas('pagos_proveedor')[0].id;
  m.deuda = env.ok('guardarPorPagar', { concepto: 'BODEGAJE', proveedor_id: PROV, moneda: 'COP', valor: 800000 }).id;
  env.ok('pagarProveedor', { cxp_id: m.deuda, cuenta_id: m.efectivo, monto: 200000 });
  m.categoria = env.ok('listarCategorias', {}).categorias.find((c) => c.clase === 'operativo').id;
  m.gasto = env.ok('guardarGasto', { descripcion: 'ARRIENDO', categoria_id: m.categoria, monto: 900000, cuenta_id: m.banco }).id;
  env.ok('guardarReparacion', { equipo_id: 'EQ-000005', descripcion: 'pantalla', proveedor_id: PROV, valor_cop: 150000, cuenta_id: m.efectivo });
  m.arreglo = env.filas('reparaciones')[0].id;
  env.ok('guardarPrestamo', { nombre: 'PRÉSTAMO UNO', acreedor_id: PROV, capital: 10000000, tasa_mensual: 0.04, fecha_inicio: '2026-12-01' });
  m.prestamo = env.filas('prestamos')[0].id;
  env.ok('registrarPagoPrestamo', { prestamo_id: m.prestamo, fecha: '2026-12-20', interes: 200000, capital: 1000000, cuenta_id: m.efectivo, confirmar_interes: true });
  m.pagoPrestamo = env.filas('pagos_prestamo')[0].id;
  m.volver = foto(env);
  /** Escribe en la hoja como lo haría una persona. `cual`: id de la fila, o función que la escoge. */
  m.escribir = (hoja, cual, cambios) => {
    const d = env.hoja(hoja).datos, fila = d.slice(1).find((r) => { const o = Object.fromEntries(d[0].map((c, i) => [c, r[i]])); return typeof cual === 'function' ? cual(o) : o.id === cual; });
    assert.ok(fila, 'no hay esa fila en ' + hoja);
    Object.entries(cambios).forEach(([c, v]) => { fila[d[0].indexOf(c)] = v; });
  };
  m.borrar = (hoja, cual) => { const h = env.hoja(hoja), d = h.datos; h.datos = d.filter((r, k) => { const o = Object.fromEntries(d[0].map((c, i) => [c, r[i]])); return !k || !(typeof cual === 'function' ? cual(o) : o.id === cual); }); };
  m.revisar = () => env.ok('revisarDatos', {}).problemas;
  return m;
}
let unico = null;
/** El mismo mundo para todas las pruebas, como recién armado. */
function limpio() { unico = unico || mundo(); unico.volver(); return unico; }

const caja = (tabla, id) => (m) => m.ref_tipo === tabla && m.ref_id === id && m.tipo !== 'gmf';
/** Algo más que hace el negocio antes del daño. */
const gastoPorPagar = (m) => m.env.fila('gastos', m.env.ok('guardarGasto', { descripcion: 'AGUA', categoria_id: m.categoria, monto: 90000, por_pagar: true, proveedor_id: PROV }).id).ref_id;
const arregloPorPagar = (m) => { m.env.ok('guardarReparacion', { equipo_id: 'EQ-000004', descripcion: 'batería', proveedor_id: PROV, valor_cop: 80000, por_pagar: true }); return m.env.filas('reparaciones').pop(); };
const ajuste = (m, hay) => { m.env.ok('conciliar', { cuenta_id: m.efectivo, fecha: '2026-12-20', saldo_banco: hay || 100000, movimientos: m.env.filas('movimientos_caja').filter((x) => x.cuenta_id === m.efectivo).map((x) => x.id), ajustar: true, confirmar_diferencia: true }); return m.env.filas('movimientos_caja').find((x) => x.tipo === 'ajuste').id; };
const recibido = (m) => m.env.ok('recibirEquipo', { imei: '350000000000109', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: B1, pedido_linea_id: m.linea }).id;
const baja = (m) => { m.env.ok('cambiarEstadoEquipos', { ids: ['EQ-000004'], estado: 'baja', motivo: 'robado' }); };
/** Un pedido en pesos con un equipo que ya llegó. */
const enPesos = (m) => {
  const p = m.env.ok('guardarPedido', { proveedor_id: PROV, moneda: 'COP', lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 900000 }] });
  m.env.ok('recibirEquipo', { imei: '350000000000119', procedencia: 'nuevo', bodega_id: B1, pedido_linea_id: p.lineas[0].id });
  return p;
};
const gmfDe = (m, id) => m.env.filas('movimientos_caja').find((x) => x.tipo === 'gmf' && x.ref_id === m.env.filas('movimientos_caja').find(caja('gastos', id)).id);
const decir = (l) => Array.from(l, (p) => p.texto);

/** Hace el arreglo como la app: primero pide confirmar sin guardar nada, y al confirmar guarda. Devuelve lo que preguntó. */
function arreglar(m, arreglo) {
  const d = Object.assign({}, arreglo, arreglo.pide_bodega ? { bodega_id: arreglo.bodega_id || B1 } : {}), antes = JSON.stringify(m.env.libro.hojas.map((h) => h.datos)), bitacora = m.env.filas('bitacora').length;
  const r = m.env.api('arreglarDato', d, m.env.admin);
  assert.equal(r.code, 'CONFIRMAR', JSON.stringify(arreglo) + ': ' + r.error);
  assert.equal(r.campo, 'confirmar_arreglo');
  assert.equal(JSON.stringify(m.env.libro.hojas.map((h) => h.datos)), antes, 'mientras no confirme no se guarda nada');
  const hecho = m.env.api('arreglarDato', Object.assign({ confirmar_arreglo: true }, d), m.env.admin);
  assert.ok(hecho.ok, hecho.error);
  const b = m.env.filas('bitacora').slice(bitacora).filter((x) => x.accion === 'arreglarDato' && x.usuario === 'admin@ejemplo.com');
  assert.equal(b.length, 1, 'queda en la bitácora');
  assert.equal(JSON.parse(b[0].despues_json).confirmado, r.error.replace(/ ¿Arregla\w+\?$/, ''), 'con lo mismo que confirmó');
  return r.error;
}
/** Arregla todo lo que la app corrige sola. Devuelve lo que preguntó y lo que quedó. */
function arreglarTodo(m) {
  const preguntas = [];
  for (let i = 0; i < 15; i++) {
    const l = m.revisar(), p = l.find((x) => x.arreglo);
    if (!p) return { preguntas, queda: l };
    preguntas.push(arreglar(m, p.arreglo));
    assert.ok(!decir(m.revisar()).includes(p.texto), 'sigue igual después de arreglarlo: ' + p.texto);
  }
  throw new Error('no termina de arreglar: ' + decir(m.revisar()).join(' | '));
}

// ---------- Lo que está bien ----------

test('con todo en orden dice que cuadra y cuánto revisó, y no toma el turno de nadie', () => {
  const m = limpio(), r = m.env.ok('revisarDatos', {});
  assert.deepEqual([r.total, decir(r.problemas)], [0, []]);
  assert.deepEqual([...r.revisado], ['5 equipos', '1 factura', '1 entrega en consignación', '3 abonos', '1 pedido', '2 pagos a proveedores', m.env.filas('gastos').length + ' gastos', m.env.filas('movimientos_caja').length + ' movimientos de caja']);
  assert.match(r.fecha, /^2026-12-20 10:/);
  assert.deepEqual(JSON.parse(m.env.filas('parametros').find((p) => p.clave === 'revision_datos').valor), { fecha: r.fecha, problemas: 0 });
  // con otra persona guardando también contesta; solo deja de anotar el resultado
  const lock = m.env.ctx.LockService.getScriptLock();
  m.env.ctx.reiniciarCache_(); m.env.reloj('2026-12-20T11:00:00-05:00');
  lock.tryLock(1);
  try { assert.equal(m.env.ok('revisarDatos', {}).total, 0); } finally { lock.releaseLock(); m.env.reloj('2026-12-20T10:00:00-05:00'); }
  assert.equal(JSON.parse(m.env.filas('parametros').find((p) => p.clave === 'revision_datos').valor).fecha, r.fecha);
  assert.ok(!JSON.stringify(m.env.ok('getParametros', {})).includes('revision_datos'), 'no es una regla que se cambie a mano');
});

test('con los datos de la demostración y con la hoja de la versión anterior todo cuadra', () => {
  assert.deepEqual(decir(generar().ok('revisarDatos', {}).problemas), []);
  const vieja = hojaAnterior();
  vieja.ctx.setup();
  assert.deepEqual(decir(vieja.ctx.revisionCompleta_().problemas), []);
});

test('con los datos reales todo cuadra', { skip: !fs.existsSync(REALES) && 'sin datos reales (son privados)' }, () => {
  const env = crearEntorno();
  Object.entries(JSON.parse(fs.readFileSync(REALES, 'utf8'))).forEach(([n, filas]) => { env.libro.insertSheet(n).datos = filas.map((r) => r.slice()); });
  env.reloj('2026-12-16T10:00:00-05:00');
  env.ctx.setup();
  const r = env.ctx.revisionCompleta_(), grupos = {};
  r.problemas.forEach((p) => { grupos[p.grupo] = (grupos[p.grupo] || 0) + 1; }); // nunca el texto: son datos privados
  assert.deepEqual(grupos, {});
  assert.ok(r.revisado.length >= 4);
});

test('lo que venía de antes de la app y lo normal del negocio no es un problema', () => {
  const m = limpio(), { env } = m;
  const vieja = (n, d) => Object.assign({ id: 'VE-00090' + n, fecha: '2026-10-0' + n, cliente_id: UNO, tipo: 'credito', total_cop: 5000000, saldo: 5000000, estado: 'abierta', usuario: 'migracion', numero: 'SIN NÚMERO', origen_migracion: 'excel' }, d);
  env.sembrar('ventas', [vieja(1, { fecha: '' }), vieja(2, { saldo: 3000000 }), vieja(3, { total_cop: 1000000, saldo: 1400000 }), vieja(4, { saldo: 0, estado: 'pagada' }), vieja(5, { saldo: 4000000 })]);
  env.sembrar('abonos', [{ id: 'AB-000905', fecha: '', tercero_id: UNO, moneda: 'COP', monto_moneda: 500000, monto_cop: 500000, usuario: 'migracion' }]); // abonó 1.000.000, pero solo se sabe de 500.000
  env.sembrar('aplicacion_abonos', [{ id: 'AP-000905', abono_id: 'AB-000905', venta_id: 'VE-000905', monto_cop: 500000 }]);
  env.sembrar('gastos', [{ id: 'GA-000901', fecha: '2026-10-01', descripcion: 'NÓMINA', clase: 'operativo', subcategoria: 'nomina', valor: 700000, cuenta_id: m.banco, usuario: 'migracion' }]);
  env.sembrar('compras_usdt', [{ id: 'CD-000901', fecha: '2026-10-01', cuenta_origen: m.banco, wallet_id: m.wallet, usdt: 100, tasa: 3700, cop: 370000 }]);
  env.sembrar('equipos', [{ id: 'EQ-000901', imei: '350000000000901', producto_id: 'PR-000001', bodega_id: B1, estado: 'disponible' }, { id: 'EQ-000902', imei: '350000000000902', producto_id: 'PR-000001', bodega_id: B1, estado: '', eid: '8.9049E+31' }, { id: 'EQ-000903', imei: '350000000000903', producto_id: 'PR-000001', bodega_id: B1, estado: 'baja', eid: '8.9049E+31' }]);
  env.fijarParametro('contador_VE', 905); env.fijarParametro('contador_AB', 905); env.fijarParametro('contador_AP', 905); env.fijarParametro('contador_EQ', 903);
  assert.deepEqual(decir(m.revisar()), []);
  // una vieja a la que después se le abona en la app, y un pedido que se cierra con menos de lo pagado
  env.ok('registrarAbono', { cliente_id: UNO, medio_id: m.efectivo, monto: 9000000, fecha: '2026-12-20', confirmar_excedente: true });
  env.ok('recibirEquipo', { imei: '350000000000109', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: B1, pedido_linea_id: m.linea });
  env.ok('cerrarPedido', { id: m.pedido.id, motivo: 'no hay más', confirmar_cierre: true });
  env.ok('registrarMovimiento', { cuenta_id: m.efectivo, tipo: 'retiro', monto: 90000000, nota: 'queda en rojo' });
  assert.deepEqual(decir(m.revisar()), []);
  // una ficha que se unió con otra, se volvió a usar y ya no se usa más
  env.ok('unirTerceros', { id: UNO, repetidos: [DOS], confirmar_unir: true });
  env.ok('cambiarEstadoTercero', { id: DOS, activo: true, confirmar_unido: true });
  env.ok('crearVenta', { cliente_id: DOS, tipo: 'contado', lineas: [{ equipo_id: 'EQ-000004', precio_cop: 2000000 }], pagos: [{ medio_id: m.efectivo, monto: 2000000 }] });
  env.ok('cambiarEstadoTercero', { id: DOS, activo: false });
  assert.deepEqual(decir(m.revisar()), []);
});

test('si alguien estaba guardando mientras se leía, no se queja de lo que quedó a medio leer', () => {
  const m = limpio(), { env } = m, L = env.ctx.LockService;
  m.escribir('equipos', 'EQ-000004', { estado: 'vendido' });
  env.ctx.LockService = { getScriptLock: () => { const l = L.getScriptLock(); return Object.assign({}, l, { tryLock: (ms) => { m.escribir('equipos', 'EQ-000004', { estado: 'disponible' }); return l.tryLock(ms); } }); } }; // el otro guardado termina
  try { assert.equal(env.ok('revisarDatos', {}).total, 0); } finally { env.ctx.LockService = L; }
});

// ---------- Lo que alguien daña en la hoja ----------

/** nombre: [daño, lo que tiene que decir, arreglo que ofrece ('' = solo dice dónde se corrige), cuántos problemas salen (1 si no se dice)] */
const DANOS = {
  'en consignación sin entrega': [(m) => m.escribir('equipos', 'EQ-000004', { estado: 'consignado' }), /^IPHONE 17 256GB NEGRO \(350000000000004\) aparece en consignación, pero no está entregado a ningún cliente\.$/, 'equipo'],
  'vendido sin factura': [(m) => m.escribir('equipos', 'EQ-000004', { estado: 'Vendido' }), /\(350000000000004\) aparece vendido, pero no está en ninguna factura/, 'equipo'],
  'en una factura y disponible': [(m) => m.escribir('equipos', 'EQ-000001', { estado: 'disponible' }), /\(350000000000001\) está en la factura 0001 de CLIENTE UNO, pero en el inventario aparece disponible/, 'equipo'],
  'entregado y dado de baja': [(m) => m.escribir('equipos', 'EQ-000003', { estado: 'baja' }), /entregado en consignación a CLIENTE DOS, pero en el inventario aparece dado de baja/, 'equipo'],
  'estado inventado de un equipo': [(m) => m.escribir('equipos', 'EQ-000004', { estado: 'perdido' }), /tiene un estado que la app no conoce: "perdido"/, 'equipo'],
  'en consignación en una bodega que no existe': [(m) => m.escribir('equipos', 'EQ-000003', { bodega_id: 'BO-000099' }), /en consignación con CLIENTE DOS, pero la bodega en la que aparece no existe/, 'equipo'],
  'vendido dos veces': [(m) => { m.env.sembrar('ventas', [{ id: 'VE-000900', fecha: '2026-12-20', cliente_id: DOS, tipo: 'credito', total_cop: 100, saldo: 100, estado: 'abierta', numero: '0900', creado: '2026-12-20' }]); m.env.sembrar('venta_lineas', [{ id: 'LV-000900', venta_id: 'VE-000900', equipo_id: 'EQ-000001', precio_cop: 100 }]); }, /está vendido dos veces: en la factura 0001 de CLIENTE UNO y la factura 0900 de CLIENTE DOS/, ''],
  'entregado dos veces': [(m) => m.env.sembrar('consignaciones', [{ id: 'CO-000900', fecha_entrega: '2026-12-20', tercero_id: UNO, equipo_id: 'EQ-000003', precio_pactado: 1, estado: 'en_consignacion' }]), /entregado en consignación 2 veces: a CLIENTE DOS y CLIENTE UNO/, ''],
  'vendido y entregado': [(m) => m.env.sembrar('consignaciones', [{ id: 'CO-000900', fecha_entrega: '2026-12-20', tercero_id: DOS, equipo_id: 'EQ-000001', precio_pactado: 1, estado: 'en_consignacion' }]), /está en la factura 0001 de CLIENTE UNO y también en consignación con CLIENTE DOS/, ''],
  'dos equipos con el mismo IMEI': [(m) => m.escribir('equipos', 'EQ-000005', { imei: '35 0000000000004' }), /tiene el mismo IMEI que IPHONE 17 256GB NEGRO \(350000000000004\)/, ''],
  'saldo cambiado': [(m) => m.escribir('ventas', m.venta.id, { saldo: 1 }), /^La factura 0001 de CLIENTE UNO dice que faltan \$1 por pagar y, según sus abonos, faltan \$3\.100\.000\.$/, 'factura'],
  'estado de la factura': [(m) => m.escribir('ventas', m.venta.id, { estado: 'pagada' }), /dice que está pagada y faltan \$3\.100\.000/, 'factura'],
  'estado inventado de una factura': [(m) => m.escribir('ventas', m.venta.id, { estado: 'debe' }), /tiene un estado que la app no conoce \("debe"\)/, 'factura'],
  'total cambiado': [(m) => m.escribir('ventas', m.venta.id, { total_cop: 5000000 }), /dice que vale \$5\.000\.000 y sus equipos suman \$4\.600\.000/, 'factura'],
  'precio cambiado': [(m) => m.escribir('venta_lineas', (l) => l.equipo_id === 'EQ-000001', { precio_cop: 1900000 }), /dice que vale \$4\.600\.000 y sus equipos suman \$4\.700\.000; dice que faltan \$3\.100\.000 por pagar y, según sus abonos, faltan \$3\.200\.000/, 'factura'],
  'abono anulado a mano': [(m) => m.escribir('abonos', m.abono, { anulado: true }), /cuenta \$500\.000 de un abono que está anulado o ya no existe/, 'factura', 2],
  'factura anulada a mano': [(m) => m.escribir('ventas', m.venta.id, { estado: 'anulada' }), /^La factura 0001 de CLIENTE UNO está anulada, pero todavía tiene \$1\.500\.000 en abonos/, 'factura', 3],
  'número repetido': [(m) => { m.env.ok('crearVenta', { cliente_id: DOS, tipo: 'credito', lineas: [{ equipo_id: 'EQ-000004', precio_cop: 2500000 }], pagos: [], confirmar_minimo: true }); m.escribir('ventas', (v) => v.cliente_id === DOS, { numero: '0001' }); }, /Hay dos facturas con el número 0001: una de CLIENTE UNO y otra de CLIENTE DOS/, ''],
  'factura sin sus equipos': [(m) => m.borrar('venta_lineas', (l) => l.venta_id === m.venta.id), /La factura 0001 de CLIENTE UNO quedó sin equipos/, '', 3],
  'abono repartido de más': [(m) => m.escribir('abonos', m.abono, { monto_moneda: 400000, monto_cop: 400000 }), /El abono de CLIENTE UNO por \$400\.000 del 20-dic-2026 está repartido en \$500\.000, más de lo que vale/, '', 2],
  'abono sin su entrada en caja': [(m) => m.borrar('movimientos_caja', caja('abonos', m.abono)), /^El abono de CLIENTE UNO por \$500\.000 del 20-dic-2026 no quedó en la caja: Bancolombia sale con \$500\.000 de menos\.$/, 'caja'],
  'abono dos veces en caja': [(m) => m.env.sembrar('movimientos_caja', [Object.assign({}, m.env.filas('movimientos_caja').find(caja('abonos', m.abono)), { id: 'MC-000900' })]), /El abono .* está 2 veces en la caja \(Bancolombia\)/, ''],
  'abono con otro valor en caja': [(m) => m.escribir('movimientos_caja', caja('abonos', m.abono), { monto: 5000000, monto_cop: 5000000 }), /no coincide con la caja: allá quedaron \$5\.000\.000 en Bancolombia/, ''],
  'abono en otra cuenta': [(m) => m.escribir('movimientos_caja', caja('abonos', m.abono), { cuenta_id: m.efectivo }), /no coincide con la caja: allá quedaron \$500\.000 en Efectivo/, ''],
  'abono al que le quitaron la cuenta': [(m) => m.escribir('abonos', m.abono, { cuenta_id: '' }), /dice que no movió ninguna cuenta, pero en Bancolombia hay \$500\.000/, ''],
  'abono borrado de la hoja': [(m) => m.borrar('abonos', m.favor), /^En Efectivo hay \$345\.000 que entraron el 20-dic-2026 \("CLIENTE DOS"\), pero el abono ya no está\.$/, 'caja'],
  'gasto sin su salida': [(m) => m.borrar('movimientos_caja', caja('gastos', m.gasto)), /El gasto "ARRIENDO" por \$900\.000 del 20-dic-2026 no quedó en la caja: Bancolombia sale con \$900\.000 de más/, 'caja'],
  'gasto anulado con su salida viva': [(m) => m.escribir('gastos', m.gasto, { anulado: true }), /El gasto "ARRIENDO" .* está anulado, pero su plata sigue contando en Bancolombia/, 'caja'],
  'pago sin su salida': [(m) => m.borrar('movimientos_caja', caja('pagos_proveedor', m.pago)), /El pago de 400 USDT a PROVEEDOR UNO del 20-dic-2026 no quedó en la caja: Wallet USDT sale con 400 USDT de más/, 'caja'],
  'compra de USDT a medias': [(m) => m.borrar('movimientos_caja', (x) => x.ref_tipo === 'compras_usdt' && x.cuenta_id === m.wallet), /La compra de 3\.000 USDT del 20-dic-2026 no quedó en la caja: Wallet USDT sale con 3\.000 USDT de menos/, 'caja'],
  'arreglo sin su salida': [(m) => m.borrar('movimientos_caja', caja('reparaciones', m.arreglo)), /El arreglo "pantalla" de IPHONE 17 256GB NEGRO \(350000000000005\) no quedó en la caja/, 'caja'],
  'préstamo sin su salida': [(m) => m.borrar('movimientos_caja', caja('pagos_prestamo', m.pagoPrestamo)), /El pago del préstamo PRÉSTAMO UNO del 20-dic-2026 no quedó en la caja: Efectivo sale con \$1\.000\.000 de más/, 'caja'],
  'traslado a medias': [(m) => m.borrar('movimientos_caja', (x) => x.ref_tipo === 'traslado' && x.cuenta_id === m.efectivo), /El traslado del 20-dic-2026 no cuadra: salieron \$300\.000 de Bancolombia y del otro lado no hay nada/, ''],
  'recibidos que no son': [(m) => m.escribir('pedido_lineas', m.linea, { recibidos: 2 }), /Del pedido \S+, IPHONE 17 256GB NEGRO: dice que llegaron 2 y en el inventario hay 0/, 'pedido'],
  'deuda pagada de más': [(m) => m.escribir('cuentas_por_pagar', m.deuda, { valor: 150000, valor_cop: 150000 }), /La deuda "BODEGAJE" con PROVEEDOR UNO está pagada de más: vale \$150\.000 y se le pagaron \$200\.000/, ''],
  'deuda anulada con pagos': [(m) => m.escribir('cuentas_por_pagar', m.deuda, { estado: 'anulada' }), /está anulada, pero tiene pagos por \$200\.000/, ''],
  'fila copiada': [(m) => { const d = m.env.hoja('equipos').datos; d.push(d[4].slice()); }, /En la pestaña "equipos" de la hoja hay dos filas con el mismo código: la 5 y la 7/, ''],
  'cliente borrado': [(m) => m.borrar('terceros', UNO), /Un cliente o proveedor ya no está en la hoja y lo usan: la factura 0001; el abono por \$1\.000\.000 del 20-dic-2026; el abono por \$500\.000 del 20-dic-2026/, ''],
  'producto que no existe': [(m) => m.escribir('equipos', 'EQ-000004', { producto_id: 'PR-000099' }), /Un producto ya no está en la hoja y lo usa: /, ''],
  'cuenta que no existe': [(m) => m.escribir('gastos', m.gasto, { cuenta_id: 'CU-000099' }), /Una cuenta ya no está en la hoja y la usa: el gasto "ARRIENDO"/, ''],
  'plata como texto': [(m) => m.escribir('equipos', 'EQ-000004', { costo_cop: '1.500.000' }), /tiene un número escrito como texto: "1\.500\.000"\.$/, ''],
  'plata que no se entiende': [(m) => m.escribir('equipos', 'EQ-000004', { costo_cop: 'millón y medio' }), /"millón y medio"\. La app lo está contando como cero\.$/, ''],
  'cupo como texto': [(m) => m.escribir('terceros', UNO, { cupo_cop: '90.000.000' }), /^CLIENTE UNO tiene un número escrito como texto: "90\.000\.000"\.$/, ''],
  'fecha que no existe': [(m) => m.escribir('gastos', m.gasto, { fecha: '2026-02-31' }), /tiene una fecha que la app no entiende: "2026-02-31"/, ''],
  'fecha escrita de otra forma': [(m) => m.escribir('gastos', m.gasto, { fecha: '20 de diciembre' }), /tiene una fecha que la app no entiende: "20 de diciembre"/, ''],
  'año equivocado': [(m) => m.escribir('ventas', m.venta.id, { fecha: '2062-12-20' }), /La factura 0001 de CLIENTE UNO tiene una fecha que no puede ser: 20-dic-2062/, ''],
  'año de hace diez': [(m) => m.escribir('gastos', m.gasto, { fecha: '2016-12-20' }), /El gasto "ARRIENDO" .* tiene una fecha que no puede ser: 20-dic-2016/, ''],
  'estado inventado de un pedido': [(m) => m.escribir('pedidos', m.pedido.id, { estado: 'en camino' }), /El pedido \S+ de PROVEEDOR UNO tiene un estado que la app no conoce: "en camino"/, ''],
  'intereses de un préstamo sin anotar': [(m) => { const g = m.env.filas('gastos').find((x) => x.origen === 'interes').id; m.borrar('gastos', g); m.borrar('movimientos_caja', caja('gastos', g)); }, /El pago del préstamo PRÉSTAMO UNO .* no quedó en la caja: Efectivo sale con \$200\.000 de más\. Sus intereses tampoco están en los gastos\.$/, 'caja'],
  'pago de un préstamo borrado': [(m) => m.borrar('pagos_prestamo', m.pagoPrestamo), /El gasto "Intereses PRÉSTAMO UNO" por \$200\.000 .* está en los gastos, pero el pago del préstamo del que sale ya no está\.$/, 'caja', 2],
  '4x1000 sin su gasto': [(m) => m.borrar('gastos', (g) => g.origen === 'gmf' && g.ref_id === gmfDe(m, m.gasto).ref_id), /^En Bancolombia hay un 4x1000 de \$3\.600 del 20-dic-2026 que no está en los gastos\.$/, ''],
  '4x1000 que solo está en los gastos': [(m) => m.borrar('movimientos_caja', gmfDe(m, m.gasto).id), /El gasto "4x1000" por \$3\.600 .* está en los gastos, pero esa plata no salió de ninguna cuenta\.$/, 'caja'],
  'deuda borrada que era un gasto': [(m) => m.borrar('cuentas_por_pagar', gastoPorPagar(m)), /El gasto "AGUA" por \$90\.000 .* está en los gastos, pero la deuda de la que sale ya no está\.$/, 'caja'],
  'ajuste de una conciliación deshecha a mano': [(m) => { ajuste(m); m.escribir('conciliaciones', () => true, { anulada: true }); }, /^En Efectivo hay un ajuste de \S+ del 20-dic-2026 y la conciliación que lo hizo está deshecha\.$/, ''],
  'arreglo por pagar que no se debe': [(m) => m.borrar('cuentas_por_pagar', arregloPorPagar(m).cxp_id), /El arreglo "batería" de IPHONE 17 256GB NEGRO \(350000000000004\) quedó por pagar, pero no sale en Por pagar\.$/, ''],
  'arreglo que se debe por otro valor': [(m) => m.escribir('cuentas_por_pagar', arregloPorPagar(m).cxp_id, { valor: 85000 }), /El arreglo "batería" .* vale \$80\.000 y en Por pagar quedó por \$85\.000\.$/, ''],
  'arreglo anulado que se sigue debiendo': [(m) => { const r = arregloPorPagar(m); m.env.ok('anularReparacion', { id: r.id, motivo: 'x' }); m.escribir('cuentas_por_pagar', r.cxp_id, { estado: 'pendiente' }); }, /El arreglo "batería" .* está anulado, pero todavía sale en Por pagar\.$/, ''],
  'pedido sin productos': [(m) => m.borrar('pedido_lineas', m.linea), /^El pedido \S+ de PROVEEDOR UNO quedó sin productos\.$/, ''],
  'pedido con otro valor en un producto': [(m) => m.escribir('pedido_lineas', m.linea, { valor_unit_usdt: 310 }), /^El pedido \S+ de PROVEEDOR UNO dice que vale 900 USDT, sus productos suman 930 USDT y en Por pagar quedó por 900 USDT\.$/, ''],
  'pedido anulado que se sigue debiendo': [(m) => m.escribir('pedidos', m.pedido.id, { estado: 'anulado' }), /^El pedido \S+ de PROVEEDOR UNO está anulado, pero todavía sale en Por pagar\.$/, 'pedido'],
  'pedido que dice que ya llegó': [(m) => m.escribir('pedidos', m.pedido.id, { estado: 'recibido' }), /dice que está recibido y, según lo que ha llegado, está abierto\.$/, 'pedido'],
  'costo total cambiado': [(m) => m.escribir('equipos', 'EQ-000005', { costo_total: 1300000 }), /\(350000000000005\) dice que cuesta \$1\.300\.000 y debe ser \$1\.350\.000 \(compra \$1\.200\.000, flete \$0, arreglos \$150\.000\)\.$/, 'costo'],
  'costo que no es el de su pedido': [(m) => { const id = recibido(m); m.env.ok('pagarProveedor', { cxp_id: m.mercancia, cuenta_id: m.wallet, monto: 500, tasa: 3700 }); m.escribir('equipos', id, { costo_cop: 5, costo_total: 5 }); }, /\(350000000000109\) dice que cuesta \$5 y debe ser \$1\.110\.000 /, 'costo'],
  'costo de todos los de un pedido': [(m) => { const p = enPesos(m); m.env.ok('recibirEquipo', { imei: '350000000000127', procedencia: 'nuevo', bodega_id: B1, pedido_linea_id: p.lineas[0].id }); m.env.filas('equipos').slice(-2).forEach((e) => m.escribir('equipos', e.id, { costo_cop: 5, costo_total: 5 })); }, /^En el pedido P-0002 hay 2 equipos con el costo mal anotado\. Por ejemplo, IPHONE 17 256GB NEGRO \(350000000000119\) dice que cuesta \$5 y debe ser \$900\.000 \(compra \$900\.000, flete \$0, arreglos \$0\)\.$/, 'costo'],
  'equipo al que le borraron el costo': [(m) => m.escribir('equipos', 'EQ-000001', { costo_cop: '' }), /\(350000000000001\) dice que cuesta \$1\.000\.000, pero no tiene su costo de compra\.$/, ''],
  'otro costo en la factura': [(m) => m.escribir('venta_lineas', (l) => l.equipo_id === 'EQ-000001', { costo: 5 }), /\(350000000000001\) cuesta \$1\.000\.000 y en la factura 0001 de CLIENTE UNO quedó con un costo de \$5\.$/, 'costo'],
  'ganancia cambiada': [(m) => m.escribir('ventas', m.venta.id, { utilidad: 5 }), /^La factura 0001 de CLIENTE UNO tiene mal calculada la ganancia\.$/, 'factura'],
  'baja sin su pérdida': [(m) => { baja(m); m.borrar('gastos', (g) => g.origen === 'baja'); }, /\(350000000000004\) está dado de baja, pero su pérdida \(\$1\.500\.000\) no quedó en los gastos\.$/, 'costo'],
  'pérdida por otro valor': [(m) => { baja(m); m.escribir('gastos', (g) => g.origen === 'baja', { valor: 5 }); }, /\(350000000000004\) está dado de baja, pero su pérdida \(\$1\.500\.000\) quedó en los gastos por \$5\.$/, 'costo'],
  'costo de la factura cambiado': [(m) => m.escribir('ventas', m.venta.id, { costo_total: 5 }), /^La factura 0001 de CLIENTE UNO tiene mal calculada la ganancia\.$/, 'factura'],
  'pago con otro valor': [(m) => m.escribir('pagos_proveedor', (p) => p.cxp_id === m.deuda, { monto: 100000 }), /^El pago de \$100\.000 a PROVEEDOR UNO del 20-dic-2026 no coincide con la caja: allá quedaron \$200\.000 en Efectivo\.$/, ''],
  'pago en USDT con otro valor, desde una cuenta en pesos': [(m) => { m.env.ok('pagarProveedor', { cxp_id: m.mercancia, cuenta_id: m.banco, monto: 100, tasa: 3700 }); m.escribir('pagos_proveedor', (p) => p.monto === 100, { monto: 50 }); }, /^El pago de 50 USDT a PROVEEDOR UNO del 20-dic-2026 no coincide con la caja: son \$185\.000 y allá quedaron \$370\.000 en Bancolombia\.$/, ''],
  'los mismos USDT por otros pesos, con equipos que ya llegaron': [(m) => { recibido(m); m.env.ok('pagarProveedor', { cxp_id: m.mercancia, cuenta_id: m.wallet, monto: 500, tasa: 3700 }); m.escribir('pagos_proveedor', m.pago, { monto_cop: 5000000 }); }, /^El pago de 400 USDT a PROVEEDOR UNO del 20-dic-2026 no coincide con la caja: son \$5\.000\.000 y allá quedaron por \$1\.480\.000 en Wallet USDT\.$/, ''],
  'lo pagado de más, por otro valor en una de las dos deudas': [(m) => {
    recibido(m); m.env.ok('cerrarPedido', { id: m.pedido.id, motivo: 'no hay más', confirmar_cierre: true });
    m.env.ok('usarSobrante', { cxp_id: m.mercancia, a_cxp_id: m.env.ok('guardarPorPagar', { concepto: 'CAJAS', proveedor_id: PROV, moneda: 'USDT', valor: 200, tasa: 3700 }).id });
    m.escribir('pagos_proveedor', (p) => p.cruce_id && p.monto > 0, { monto: 50 });
  }, /^Lo pagado de más a PROVEEDOR UNO que se usó en otra deuda \(100 USDT del 20-dic-2026\) no es lo mismo en las dos deudas: en la otra quedó por 50 USDT\.$/, ''],
  'intereses por otro valor en el préstamo': [(m) => m.escribir('pagos_prestamo', m.pagoPrestamo, { interes: 300000 }), /^El pago del préstamo PRÉSTAMO UNO del 20-dic-2026 dice que se pagaron \$300\.000 de intereses y en los gastos quedaron \$200\.000\.$/, ''],
  '4x1000 por otro valor en los gastos': [(m) => m.escribir('gastos', (g) => g.origen === 'gmf' && g.ref_id === gmfDe(m, m.gasto).ref_id, { valor: 36000 }), /^En Bancolombia hay un 4x1000 de \$3\.600 del 20-dic-2026 y en los gastos quedó por \$36\.000\.$/, ''],
  'ajuste por otro valor en los gastos': [(m) => { ajuste(m, 80000); m.escribir('gastos', (g) => g.origen === 'ajuste', { valor: 5 }); }, /^El gasto "Ajuste de conciliación de Efectivo" por \$5 del 20-dic-2026 no coincide con la caja: allá quedaron \$\S+ en Efectivo\.$/, ''],
  'ingreso al que le cambiaron el valor': [(m) => m.escribir('movimientos_caja', (x) => x.nota === 'aporte', { monto: 60000000 }), /^Un movimiento de Bancolombia del 20-dic-2026 \("aporte"\) quedó con dos valores: entran \$60\.000\.000 y entran \$50\.000\.000\.$/, ''],
  'pérdida de uno que no está de baja': [(m) => { baja(m); m.escribir('equipos', 'EQ-000004', { estado: 'disponible' }); }, /El gasto .* está en los gastos, pero ese equipo no está dado de baja\.$/, 'caja'],
  'equipo borrado de la hoja': [(m) => m.borrar('equipos', recibido(m)), /^Un equipo ya no está en la hoja y lo usa: la historia de un equipo \(ingreso del 20-dic-2026\)\.$/, '', 2],
  'cliente que se unió a medias': [(m) => m.escribir('terceros', UNO, { activo: false, nota: 'Unido a CLIENTE DOS el 20/12/2026' }), /^CLIENTE UNO se unió con CLIENTE DOS, pero todavía tiene a su nombre 1 factura, 2 abonos/, '']
};

test('cada daño hecho a mano en la hoja se dice con nombres y valores, y con qué hacer', () => {
  const m = limpio();
  const w = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', 'menu.js'), 'utf8'), { window: w, U: {}, document: { addEventListener() { /* aquí solo se lee la lista */ } } });
  for (const [nombre, [danar, dice, arreglo, cuantos]] of Object.entries(DANOS)) {
    m.volver();
    danar(m);
    const l = m.revisar(), p = l.find((x) => dice.test(x.texto));
    assert.ok(p, `${nombre}: no lo dijo. Dijo: ${decir(l).join(' | ') || 'nada'}`);
    assert.equal(l.length, cuantos || 1, `${nombre}: ${decir(l).join(' | ')}`);
    assert.equal(p.arreglo ? p.arreglo.tipo : '', arreglo, nombre);
    l.forEach((x) => {
      const t = x.texto + ' ' + x.que_hacer;
      assert.doesNotMatch(t, /undefined|null|NaN|\[object|[Ii]nconsisten|[Hh]u[eé]rfan|[Ii]ntegridad|\bregistros?\b|cxp|gmf|ref_/, nombre + ': ' + t);
      assert.doesNotMatch(x.texto, /\b[A-Z]{2}-\d{6}\b/, nombre + ': un código interno');
      assert.match(x.texto, /[.)]$/, nombre); assert.match(x.que_hacer, /^[A-ZÁ].*\.$/, nombre + ': ' + x.que_hacer);
      assert.ok(x.abrir || x.ruta || /^En la pestaña|ya no está en la hoja/.test(x.texto) || x.arreglo, nombre + ': no dice dónde se abre');
      if (x.ruta) assert.ok(w.Menu.buscar(true, x.ruta.sec, x.ruta.op), nombre + ': esa pantalla no está en el menú: ' + JSON.stringify(x.ruta));
      assert.equal(/Arreglar/.test(x.que_hacer), !!x.arreglo, nombre + ': ' + x.que_hacer);
    });
  }
});

test('una celda mal escrita se avisa una sola vez, sin inventar otros problemas por culpa de ella', () => {
  const m = limpio(), { env } = m, { ESQUEMA, COLUMNAS_NUMERO, COLUMNA_FECHA, REVISION_HOJAS, REVISION_SI_NO, REVISION_ENLACES, REVISION_ESTADOS } = env.ctx, malas = [];
  let celdas = 0;
  env.ok('devolverAFavor', { cliente_id: DOS, cuenta_id: m.wallet, monto: 50, tasa: 3700 });
  env.ok('recibirEquipo', { imei: '350000000000109', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: B1, pedido_linea_id: m.linea, costo_usdt: 300, tasa: 3700 });
  env.ok('conciliar', { cuenta_id: m.banco, fecha: '2026-12-20', saldo_banco: 38000000, movimientos: env.filas('movimientos_caja').filter((x) => x.cuenta_id === m.banco).map((x) => x.id), ajustar: true, confirmar_diferencia: true });
  assert.deepEqual(decir(m.revisar()), []);
  const volver = foto(env);
  const probar = (hoja, col, valor, dice) => {
    const fila = env.filas(hoja).find((f) => f[col] !== '' && f[col] !== undefined && !f.anulado && !f.anulada && (col !== 'bodega_id' || f.estado === 'disponible')); // la bodega de un equipo vendido no se usa
    if (!fila) return;
    celdas++;
    m.escribir(hoja, fila.id, { [col]: valor });
    const l = decir(m.revisar());
    if (l.length !== 1 || !dice.test(l[0])) malas.push(`${hoja}.${col} = ${valor}: ${l.join(' | ') || 'no dijo nada'}`);
    if (/undefined|null|NaN|\[object/.test(l.join())) malas.push(`${hoja}.${col}: ${l.join(' | ')}`);
    volver();
  };
  for (const hoja of REVISION_HOJAS) for (const col of ESQUEMA[hoja]) {
    if (COLUMNAS_NUMERO.includes(col) && !REVISION_SI_NO.includes(col)) probar(hoja, col, 'mil', /tiene un número escrito como texto: "mil"\. La app lo está contando como cero\.$/);
    else if (COLUMNA_FECHA.test(col) && col !== 'creado') probar(hoja, col, 'ayer', /tiene una fecha que la app no entiende: "ayer"\.$/);
    else if (col === 'estado' && REVISION_ESTADOS[hoja]) probar(hoja, col, 'en la calle', /tiene un estado que la app no conoce: "en la calle"\.$/);
    else if ((REVISION_ENLACES[hoja] || {})[col]) probar(hoja, col, 'XX-1', /ya no está en la hoja y l[oa] usa: /);
  }
  assert.deepEqual(malas, []);
  assert.ok(celdas > 100, celdas + ' celdas');
});

test('lo que solo se corrige en la hoja dice la pestaña, la fila y la columna', () => {
  const m = limpio(), que = (nombre) => { m.volver(); DANOS[nombre][0](m); return m.revisar().find((p) => DANOS[nombre][1].test(p.texto)).que_hacer; };
  assert.equal(que('plata como texto'), 'En la hoja, pestaña "equipos", fila 5, columna "costo_cop": escriba solo el número, sin puntos, letras ni signos.');
  assert.match(que('número repetido'), /^En la hoja, pestaña "ventas", fila 3, columna "numero": póngale un número/);
  assert.match(que('año equivocado'), /fila 2, columna "fecha": escriba la fecha correcta, así: 2026-12-20/);
  assert.match(que('producto que no existe'), /pestaña "equipos", fila 5, columna "producto_id", hoy dice "PR-000099"/);
  assert.match(que('estado inventado de un pedido'), /escriba uno de estos: abierto, recibido parcial, recibido, cerrado, anulado/);
});

// ---------- Arreglar ----------

test('lo que la app corrige sola queda cuadrando: pide confirmar, guarda y no deja nada nuevo mal', () => {
  const m = limpio();
  for (const [nombre, [danar, , arreglo]] of Object.entries(DANOS)) {
    if (!arreglo) continue;
    m.volver();
    danar(m);
    const { queda } = arreglarTodo(m);
    assert.deepEqual([decir(queda), coherencia(m.env)], [[], []], nombre);
  }
});

test('los equipos quedan como dicen sus papeles; el que no tiene ninguno vuelve a la bodega que se escoja', () => {
  const m = limpio(), { env } = m, eq = (id) => env.fila('equipos', id), hacer = (danar) => { m.volver(); danar(m); const p = m.revisar().find((x) => x.arreglo); return [p, arreglar(m, p.arreglo)]; };
  let [p, t] = hacer(DANOS['vendido sin factura'][0]);
  assert.deepEqual([p.arreglo.pide_bodega, p.arreglo.bodega_id], [true, B1], 'sugiere la bodega donde estaba');
  assert.equal(t, 'IPHONE 17 256GB NEGRO (350000000000004) hoy aparece vendido y va a quedar disponible en BODEGA UNO. ¿Arreglarlo?');
  assert.deepEqual([eq('EQ-000004').estado, eq('EQ-000004').bodega_id, eq('EQ-000004').venta_linea_id], ['disponible', B1, '']);
  assert.match(env.ok('getEquipo', { id: 'EQ-000004' }).movimientos.pop().nota, /^Revisión de datos: aparecía vendido$/);
  const b = env.ok('getBitacora', { limite: 5 }).find((x) => x.accion === 'arreglarDato');
  assert.deepEqual([b.accion_texto, b.detalle], ['Corrigió un dato que no cuadraba', 'Se confirmó: IPHONE 17 256GB NEGRO (350000000000004) hoy aparece vendido y va a quedar disponible en BODEGA UNO.']);
  [, t] = hacer(DANOS['en una factura y disponible'][0]);
  assert.match(t, /hoy aparece disponible y va a quedar vendido, porque está en la factura 0001 de CLIENTE UNO\./);
  assert.equal(eq('EQ-000001').estado, 'vendido');
  [, t] = hacer(DANOS['entregado y dado de baja'][0]);
  assert.match(t, /hoy aparece dado de baja y va a quedar en consignación con CLIENTE DOS, como se le entregó el 20-dic-2026\./);
  // la bodega es obligatoria, propia y activa; y nada de esto toca un equipo que está bien
  m.volver(); DANOS['vendido sin factura'][0](m);
  const d = { tipo: 'equipo', id: 'EQ-000004', confirmar_arreglo: true };
  assert.equal(env.falla('arreglarDato', d), 'VALIDATION');
  assert.equal(env.falla('arreglarDato', Object.assign({ bodega_id: eq('EQ-000003').bodega_id }, d)), 'VALIDATION', 'la bodega de un cliente no');
  assert.equal(env.falla('arreglarDato', Object.assign({ bodega_id: 'BO-000002' }, d)), '');
  assert.equal(eq('EQ-000004').bodega_id, 'BO-000002');
  const r = env.api('arreglarDato', Object.assign({ bodega_id: B1 }, d), env.admin);
  assert.deepEqual([r.code, r.error], ['CONFLICT', 'Eso ya cuadra: no hay nada que arreglar. Toque "Revisar ahora" para ver cómo quedó todo.']);
  assert.equal(eq('EQ-000004').bodega_id, 'BO-000002', 'ya estaba bien: no se toca');
  for (const malo of [{}, { tipo: 'equipo' }, { tipo: 'constructor', id: 'x' }, { tipo: 'nada', id: 'EQ-000004' }]) assert.equal(env.falla('arreglarDato', malo), 'VALIDATION');
  assert.equal(env.falla('arreglarDato', { tipo: 'caja', tabla: 'usuarios', id: 'x', confirmar_arreglo: true }), 'CONFLICT');
});

test('la factura se vuelve a calcular y dice exactamente qué cambia', () => {
  const m = limpio(), { env } = m, venta = () => env.fila('ventas', m.venta.id), uno = (danar) => { m.volver(); danar(m); return arreglar(m, m.revisar().find((x) => x.arreglo && x.arreglo.tipo === 'factura').arreglo); };
  assert.equal(uno(DANOS['saldo cambiado'][0]), 'La factura 0001 de CLIENTE UNO va a quedar así: faltan por pagar $3.100.000 (hoy dice $1). Si CLIENTE UNO ya pagó esa diferencia, después registre el abono. ¿Arreglarla?');
  assert.deepEqual([venta().saldo, venta().estado], [3100000, 'abierta']);
  assert.equal(uno(DANOS['total cambiado'][0]), 'La factura 0001 de CLIENTE UNO va a quedar así: vale $4.600.000 (hoy dice $5.000.000). ¿Arreglarla?');
  // el abono anulado a mano deja de contar en la factura y en la caja
  assert.match(uno(DANOS['abono anulado a mano'][0]), /faltan por pagar \$3\.600\.000 \(hoy dice \$3\.100\.000\)\. Se le quitan \$500\.000 del abono que no sirve\./);
  assert.match(arreglarTodo(m).preguntas[0], /^El abono de CLIENTE UNO por \$500\.000 del 20-dic-2026 está anulado: se sacan de la caja \$500\.000 de Bancolombia\. ¿Arreglarlo\?$/);
  // una factura anulada a mano suelta lo abonado, que queda a favor del cliente, y sus equipos vuelven a la bodega
  assert.equal(uno(DANOS['factura anulada a mano'][0]), 'La factura 0001 de CLIENTE UNO sigue anulada y se le quitan $1.500.000 en abonos. Quedan $1.500.000 a favor de CLIENTE UNO. ¿Arreglarla?');
  assert.equal(env.ok('listarAbonos', {}).a_favor.find((x) => x.cliente_id === UNO).a_favor, 1500000);
  // una que venía de antes de la app y a la que ya se le había abonado: lo pagado antes no se pierde
  m.volver();
  env.sembrar('ventas', [{ id: 'VE-000901', fecha: '2026-10-01', cliente_id: UNO, tipo: 'credito', total_cop: 5000000, saldo: 3000000, estado: 'abierta', usuario: 'migracion', numero: '0555' }]);
  env.fijarParametro('contador_VE', 901);
  env.ok('registrarAbono', { cliente_id: UNO, medio_id: m.efectivo, monto: 1000000 });
  assert.equal(env.fila('ventas', 'VE-000901').saldo, 2000000);
  m.escribir('ventas', 'VE-000901', { saldo: 500000 });
  assert.match(m.revisar()[0].texto, /La factura 0555 de CLIENTE UNO dice que faltan \$500\.000 por pagar y, según sus abonos, faltan \$2\.000\.000/);
  arreglarTodo(m);
  assert.deepEqual([env.fila('ventas', 'VE-000901').saldo, coherencia(env)], [2000000, []]);
});

test('lo que faltaba en la caja se anota con los datos de lo que lo causó, y el 4x1000 no se cuenta dos veces', () => {
  const m = limpio(), { env } = m, bancos = env.saldo('Bancolombia'), efectivo = env.saldo('Efectivo'), wallet = env.saldo('Wallet USDT'), gastos = () => env.filas('gastos').filter((g) => !g.anulado).reduce((s, g) => s + g.valor, 0), costaba = gastos();
  const uno = (nombre) => { m.volver(); DANOS[nombre][0](m); return arreglarTodo(m).preguntas.join(' '); };
  assert.equal(uno('abono sin su entrada en caja'), 'El abono de CLIENTE UNO por $500.000 del 20-dic-2026 queda en la caja con fecha 20-dic-2026: entran $500.000 a Bancolombia. ¿Arreglarlo?');
  const x = env.filas('movimientos_caja').find((c) => c.ref_id === m.abono && !c.anulado);
  assert.deepEqual([x.tipo, x.monto, x.monto_cop, x.cuenta_id, x.fecha, x.nota, x.usuario], ['abono', 500000, 500000, m.banco, '2026-12-20', 'CLIENTE UNO', 'admin@ejemplo.com']);
  assert.equal(env.saldo('Bancolombia'), bancos);
  // Bancolombia cobra 4x1000: la salida y su 4x1000 vuelven a quedar una sola vez
  assert.match(uno('gasto sin su salida'), /salen \$900\.000 de Bancolombia, más \$3\.600 de 4x1000\. ¿Arreglarlo\?$/);
  assert.deepEqual([env.saldo('Bancolombia'), gastos()], [bancos, costaba]);
  assert.match(uno('pago sin su salida'), /salen 400 USDT de Wallet USDT/);
  assert.equal(env.saldo('Wallet USDT'), wallet);
  // los intereses de un préstamo van a la caja y a los gastos
  assert.match(uno('intereses de un préstamo sin anotar'), /: salen \$200\.000 de Efectivo\. Los intereses \(\$200\.000\) quedan también en los gastos\. ¿Arreglarlo\?$/);
  assert.deepEqual([env.saldo('Efectivo'), gastos()], [efectivo, costaba]);
  assert.match(uno('compra de USDT a medias'), /entran 3\.000 USDT a Wallet USDT\. ¿Arreglarlo\?$/);
  assert.equal(env.saldo('Wallet USDT'), wallet);
  assert.equal(uno('gasto anulado con su salida viva').match(/ARRIENDO/g).length, 1);
  assert.equal(env.saldo('Bancolombia'), bancos + 900000 + 3600);
  assert.match(uno('abono borrado de la hoja'), /^El abono ya no está: se sacan de la caja \$345\.000 de Efectivo\. ¿Arreglarlo\?$/);
  // si esa salida no tenía 4x1000, se dice
  m.volver();
  const g = env.ok('guardarGasto', { descripcion: 'LUZ', categoria_id: m.categoria, monto: 100000, cuenta_id: m.banco, gmf: false }).id;
  m.borrar('movimientos_caja', caja('gastos', g));
  assert.match(arreglarTodo(m).preguntas[0], /salen \$100\.000 de Bancolombia, sin 4x1000\./);
  // si la persona volvió a registrar lo que falló, lo dice: con los dos en la caja la plata contaría dos veces
  m.volver(); DANOS['abono sin su entrada en caja'][0](m); env.ok('registrarAbono', { cliente_id: UNO, medio_id: m.banco, monto: 500000, confirmar_repetido: true });
  assert.match(m.revisar()[0].que_hacer, /^Hay otro igual\. Si es el mismo dos veces, abra este y anúlelo; si son dos distintos, toque "Arreglar"/);
  m.volver(); DANOS['compra de USDT a medias'][0](m); env.ok('registrarCompraUsdt', { tipo: 'compra', cuenta_id: m.banco, wallet_id: m.wallet, usdt: 3000, tasa: 3700, confirmar_repetido: true });
  assert.match(m.revisar()[0].que_hacer, /^Hay otra igual\. Si es la misma dos veces, abra esta y anúlela; si son dos distintas, toque "Arreglar"/);
  // sin fecha queda con la de hoy, y si ya estaba conciliado lo advierte
  m.volver(); DANOS['abono sin su entrada en caja'][0](m); m.escribir('abonos', m.abono, { fecha: '' });
  assert.match(arreglarTodo(m).preguntas[0], /^El abono de CLIENTE UNO por \$500\.000 queda en la caja con fecha 20-dic-2026: /);
  m.volver(); m.escribir('movimientos_caja', caja('gastos', m.gasto), { conciliado: true }); DANOS['gasto anulado con su salida viva'][0](m);
  assert.deepEqual(JSON.parse(JSON.stringify(m.revisar()[0].ruta)), { sec: 'finanzas', op: 'bancos', params: { c: m.banco, desde: '2026-12-20', hasta: '2026-12-20' } }, 'un gasto anulado ya no tiene ventana: se abre su cuenta en ese día');
  assert.match(arreglarTodo(m).preguntas[0], /Ya estaba conciliado con el banco: esa conciliación deja de cuadrar\. ¿Arreglarlo\?$/);
  // si la cuenta ya no se usa, no inventa: lo dice
  m.volver(); DANOS['abono sin su entrada en caja'][0](m); m.escribir('cuentas', m.banco, { activa: false });
  assert.match(env.api('arreglarDato', { tipo: 'caja', tabla: 'abonos', id: m.abono }, env.admin).error, /El medio de pago Bancolombia está inactivo/);
});

test('el costo vuelve a ser lo que costó, también en su factura, y el pedido a su estado', () => {
  const m = limpio(), { env } = m, uno = (danar) => { m.volver(); danar(m); return arreglar(m, m.revisar().find((x) => x.arreglo).arreglo); };
  assert.equal(uno((x) => x.escribir('equipos', 'EQ-000001', { costo_cop: 1100000 })), 'IPHONE 17 256GB NEGRO (350000000000001) va a quedar con un costo de $1.100.000 (hoy dice $1.000.000), también en la factura 0001. La ganancia de esa factura queda en $1.500.000 (hoy dice $1.600.000). ¿Arreglarlo?');
  assert.deepEqual([env.fila('equipos', 'EQ-000001').costo_total, env.fila('venta_lineas', m.venta.lineas[0].id).costo, env.fila('ventas', m.venta.id).utilidad], [1100000, 1100000, 1500000]);
  assert.equal(uno(DANOS['otro costo en la factura'][0]), 'IPHONE 17 256GB NEGRO (350000000000001) va a quedar con un costo de $1.000.000, también en la factura 0001 (hoy allá dice $5). ¿Arreglarlo?');
  assert.equal(uno(DANOS['costo de todos los de un pedido'][0]), '2 equipos del pedido P-0002 van a quedar con el costo que les toca: 2 en $900.000 (hoy dicen $5). ¿Arreglarlos?');
  assert.deepEqual(env.filas('equipos').slice(-2).map((e) => e.costo_total), [900000, 900000]);
  assert.equal(uno(DANOS['ganancia cambiada'][0]), 'La factura 0001 de CLIENTE UNO va a quedar así: su ganancia es $1.600.000 (hoy dice $5). ¿Arreglarla?');
  assert.equal(uno(DANOS['costo de la factura cambiado'][0]), 'La factura 0001 de CLIENTE UNO va a quedar así: sus equipos costaron $3.000.000 (hoy dice $5). ¿Arreglarla?');
  // el que se dio de baja: su pérdida es lo que costó, una sola vez y con la fecha en que se perdió
  const perdida = () => env.filas('gastos').filter((g) => g.origen === 'baja' && !g.anulado).map((g) => [g.ref_id, g.valor, g.fecha]);
  assert.equal(uno((x) => { env.reloj('2026-12-18T10:00:00-05:00'); DANOS['baja sin su pérdida'][0](x); env.reloj('2026-12-20T10:00:00-05:00'); }), 'IPHONE 17 256GB NEGRO (350000000000004) va a quedar con un costo de $1.500.000. Su pérdida queda en los gastos por $1.500.000, con fecha 18-dic-2026. ¿Arreglarlo?');
  assert.deepEqual(perdida(), [['EQ-000004', 1500000, '2026-12-18']]);
  assert.equal(uno((x) => { baja(x); x.escribir('equipos', 'EQ-000004', { costo_cop: 1600000 }); }), 'IPHONE 17 256GB NEGRO (350000000000004) va a quedar con un costo de $1.600.000 (hoy dice $1.500.000). Su pérdida queda en los gastos por $1.600.000 (hoy dice $1.500.000). ¿Arreglarlo?');
  assert.deepEqual(perdida(), [['EQ-000004', 1600000, '2026-12-20']]);
  assert.match(uno(DANOS['pedido anulado que se sigue debiendo'][0]), /va a quedar abierto \(hoy dice anulado\)\. Después lo puede anular otra vez\. ¿Arreglarlo\?$/);
  // cada arreglo es para su problema
  m.volver(); DANOS['vendido sin factura'][0](m);
  assert.equal(env.falla('arreglarDato', { tipo: 'costo', id: 'EQ-000004', confirmar_arreglo: true }), 'CONFLICT');
});

// ---------- Guardados que Google corta por la mitad ----------

const OPERACIONES = {
  'vender con pago': (m) => ['crearVenta', { cliente_id: UNO, tipo: 'contado', lineas: [{ equipo_id: 'EQ-000004', precio_cop: 2500000 }], pagos: [{ medio_id: m.banco, monto: 2500000 }], confirmar_minimo: true }],
  'vender lo consignado': (m) => ['venderConsignacion', { ids: [m.entrega], pagos: [{ medio_id: m.efectivo, monto: 1000000 }], tipo: 'credito', confirmar_minimo: true }],
  'entregar en consignación': () => ['entregarConsignacion', { cliente_id: UNO, equipos: [{ equipo_id: 'EQ-000004', precio_pactado: 2100000 }] }],
  'abonar': (m) => ['registrarAbono', { cliente_id: UNO, medio_id: m.banco, monto: 700000 }],
  'anular un abono': (m) => ['anularAbono', { id: m.abono, motivo: 'error' }],
  'anular una factura': (m) => ['anularVenta', { id: m.venta.id, motivo: 'error', bodega_id: B1 }],
  'devolver un equipo': (m) => ['devolverEquipoVenta', { venta_id: m.venta.id, linea_id: m.venta.lineas[0].id, bodega_id: B1, motivo: 'no lo quiso' }],
  'bajar el precio': (m) => ['editarVenta', { id: m.venta.id, lineas: m.venta.lineas.map((l) => ({ id: l.id, precio_cop: 500000 })), confirmar_minimo: true, confirmar_excedente: true }],
  'devolverle plata a un cliente': (m) => ['devolverAFavor', { cliente_id: DOS, cuenta_id: m.banco, monto: 345000 }],
  'gastar': (m) => ['guardarGasto', { descripcion: 'LUZ', categoria_id: m.categoria, monto: 250000, cuenta_id: m.banco }],
  'corregir un gasto': (m) => ['guardarGasto', { id: m.gasto, monto: 950000 }],
  'eliminar un gasto': (m) => ['eliminarGasto', { id: m.gasto }],
  'pagar un pedido': (m) => ['pagarProveedor', { cxp_id: m.mercancia, cuenta_id: m.banco, monto: 100, tasa: 3700 }],
  'comprar USDT': (m) => ['registrarCompraUsdt', { tipo: 'compra', cuenta_id: m.banco, wallet_id: m.wallet, usdt: 500, tasa: 3710 }],
  'conciliar': (m) => ['conciliar', { cuenta_id: m.banco, fecha: '2026-12-20', saldo_banco: 38000000, movimientos: m.env.filas('movimientos_caja').filter((x) => x.cuenta_id === m.banco).map((x) => x.id), ajustar: true, confirmar_diferencia: true }],
  'recibir de un pedido': (m) => ['recibirEquipo', { imei: '350000000000109', producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bodega_id: B1, pedido_linea_id: m.linea }],
  'pagar un préstamo': (m) => ['registrarPagoPrestamo', { prestamo_id: m.prestamo, fecha: '2026-12-20', interes: 100000, capital: 500000, cuenta_id: m.banco, confirmar_interes: true }],
  'anular el pago de un préstamo': (m) => ['anularPagoPrestamo', { id: m.pagoPrestamo, motivo: 'error' }],
  'gasto por pagar': (m) => ['guardarGasto', { descripcion: 'AGUA', categoria_id: m.categoria, monto: 90000, por_pagar: true, proveedor_id: PROV }],
  'pagar una deuda que es gasto': (m) => ['pagarProveedor', { cxp_id: gastoPorPagar(m), cuenta_id: m.banco, monto: 90000 }],
  'anular una deuda que es gasto': (m) => ['anularPorPagar', { id: gastoPorPagar(m), motivo: 'error' }],
  'arreglo por pagar': () => ['guardarReparacion', { equipo_id: 'EQ-000004', descripcion: 'batería', proveedor_id: PROV, valor_cop: 80000, por_pagar: true }],
  'corregir un arreglo': (m) => ['guardarReparacion', { id: m.arreglo, equipo_id: 'EQ-000005', valor_cop: 200000 }],
  'anular un arreglo': (m) => ['anularReparacion', { id: arregloPorPagar(m).id, motivo: 'error' }],
  'pedido con flete': () => ['guardarPedido', { proveedor_id: PROV, moneda: 'COP', lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 900000 }], flete: { valor: 40000, moneda: 'COP' } }],
  'editar un pedido': (m) => { const p = enPesos(m); return ['guardarPedido', { id: p.id, lineas: [{ id: p.lineas[0].id, producto_id: 'PR-000001', cantidad: 3, valor_unit: 950000 }] }]; },
  'anular un pedido': (m) => ['anularPedido', { id: m.pedido.id, motivo: 'error', anular_pagos: true }],
  'flete de un pedido': (m) => ['registrarFlete', { pedido_id: enPesos(m).id, valor: 60000, moneda: 'COP', pago: { cuenta_id: m.banco } }],
  'deshacer una conciliación': (m) => { ajuste(m); return ['anularConciliacion', { id: m.env.filas('conciliaciones')[0].id }]; },
  'dar de baja': () => ['cambiarEstadoEquipos', { ids: ['EQ-000004'], estado: 'baja', motivo: 'robado' }],
  'cambiar el costo de uno vendido': () => ['guardarCosto', { ids: ['EQ-000001'], costo_cop: 1100000, confirmar_costo: true }],
  'unir clientes': () => ['unirTerceros', { id: DOS, repetidos: [UNO], confirmar_unir: true }]
};
/** Lo que no arregla la app sola, corregido donde lo dice el mensaje. */
const EN_LA_APP = [
  [/La devolución de .* no se descontó bien/, (m, p) => m.env.ok('anularDevolucion', { id: p.abrir.id, motivo: 'quedó a medias' })],
  [/El gasto .* no coincide con la caja/, (m, p) => m.env.ok('eliminarGasto', { id: p.abrir.id })],
  [/hizo un ajuste que no quedó en la caja/, (m) => m.env.ok('anularConciliacion', { id: m.env.filas('conciliaciones')[0].id })],
  [/hay un ajuste de/, (m) => m.env.ok('anularMovimiento', { id: m.env.filas('movimientos_caja').find((x) => x.tipo === 'ajuste').id, motivo: 'quedó suelto', confirmar_conciliado: true })],
  [/El arreglo .* en Por pagar(\.| quedó por)/, (m, p) => {
    if (p.abrir.tipo === 'deuda') return m.env.ok('anularPorPagar', { id: p.abrir.id, motivo: 'el arreglo está anulado' });
    const r = m.env.filas('reparaciones').find((x) => x.equipo_id === p.abrir.id && x.cxp_id && !x.anulada);
    return m.env.ok('guardarReparacion', { id: r.id, equipo_id: r.equipo_id, descripcion: r.descripcion, proveedor_id: r.proveedor_id, fecha: r.fecha, valor_cop: r.valor_cop, por_pagar: true });
  }],
  [/El arreglo .* no coincide con la caja/, (m) => m.env.ok('anularReparacion', { id: m.arreglo, motivo: 'se registra otra vez' })],
  [/está anulada, pero tiene pagos por/, (m, p) => m.env.filas('pagos_proveedor').filter((x) => x.cxp_id === p.abrir.id && !x.anulado).forEach((x) => m.env.ok('anularPagoProveedor', { id: x.id, motivo: 'la deuda está anulada' }))],
  [/El pedido .* y en Por pagar/, (m, p) => guardarIgual(m, p.ruta.params.p)],
  [/El pedido .* quedó sin productos/, (m, p) => m.env.ok('anularPedido', { id: p.ruta.params.p, motivo: 'quedó a medias' })],
  [/está dado de baja, pero su pérdida/, (m, p) => ['disponible', 'baja'].forEach((estado) => m.env.ok('cambiarEstadoEquipos', { ids: [p.abrir.id], estado, motivo: 'robado', bodega_id: estado === 'baja' ? '' : B1 }))],
  [/ se unió con /, (m, p) => { m.env.ok('cambiarEstadoTercero', { id: p.ruta.params.t, activo: true, confirmar_unido: true }); m.env.ok('unirTerceros', { id: DOS, repetidos: [p.ruta.params.t], confirmar_unir: true }); }]
];
/** Editar un pedido y guardarlo sin cambiarle nada. */
function guardarIgual(m, id) {
  const p = m.env.ok('getPedido', { id });
  m.env.ok('guardarPedido', { id, proveedor_id: p.proveedor_id, fecha: p.fecha, moneda: p.moneda, numero: p.numero, nota: p.nota, tasa: 3700, lineas: p.lineas.map((l) => ({ id: l.id, producto_id: l.producto_id, cantidad: l.cantidad, valor_unit: l.valor_unit })) });
}

/** Todo lo que hace cuentas. Faltan dos: el saldo de un préstamo y el de una deuda. Si fue lo único que alcanzó a quedar, no hay con qué compararlo. */
const huella = (m) => JSON.stringify(['terceros', 'bodegas', 'pedidos', 'pedido_lineas', 'equipos', 'reparaciones', 'ventas', 'venta_lineas', 'consignaciones', 'abonos', 'aplicacion_abonos', 'devoluciones', 'movimientos_caja', 'conciliaciones', 'compras_usdt', 'pagos_proveedor', 'gastos', 'pagos_prestamo'].map((t) => m.env.filas(t)));

test('un guardado que Google corta en cualquiera de sus escrituras se nota, y siguiendo lo que dice queda cuadrando', () => {
  const m = limpio();
  let cortes = 0, amedias = 0;
  for (const [nombre, op] of Object.entries(OPERACIONES)) {
    m.volver();
    const v = m.vigila = m.vigila || vigilar(m.env), [accion, datos] = op(m), listo = foto(m.env);
    v.limpiar(); v.cortar = 0;
    const antes = huella(m);
    m.env.ok(accion, datos);
    const escrituras = v.escrituras.length, despues = huella(m);
    assert.deepEqual([decir(m.revisar()), coherencia(m.env)], [[], []], nombre + ', completa');
    for (let n = 1; n <= escrituras; n++) {
      const que = `${nombre}, cortada en la escritura ${n} de ${escrituras}`;
      listo(); v.limpiar(); v.cortar = n;
      assert.equal(m.env.falla(accion, datos), 'RED', que);
      m.env.ctx.CacheService.getScriptCache().remove('por_escribir'); // Google también perdió lo que faltaba por escribir: si no, lo termina la petición siguiente (google.test.js)
      v.cortar = 0; cortes++;
      const mal = coherencia(m.env), quedo = huella(m), dice = m.revisar();
      if (mal.length || (quedo !== antes && quedo !== despues)) assert.ok(dice.length, `${que}: quedó a medias y no se dio cuenta. ${mal.join(' | ')}`);
      if (dice.length) amedias++;
      for (let k = 0; k < 4; k++) {
        const { queda } = arreglarTodo(m);
        if (!queda.length) break;
        const salida = EN_LA_APP.find(([t]) => t.test(queda[0].texto));
        assert.ok(salida, `${que}: queda "${queda[0].texto}"`);
        salida[1](m, queda[0]);
      }
      assert.deepEqual([decir(m.revisar()), coherencia(m.env)], [[], []], que);
    }
  }
  assert.ok(cortes > 160 && amedias > 80, `${cortes} cortes, ${amedias} a medias`);
});

// ---------- Cada madrugada ----------

test('de madrugada revisa después de la copia, y si algo no cuadra sale una alerta en Inicio solo para el administrador', () => {
  const m = limpio(), { env } = m, alerta = (ses) => env.ok('getInicio', {}, ses).alertas.filter((a) => /no cuadra/.test(a.texto)), copias = () => env.drive.carpetas.flatMap((c) => c.archivos.filter((a) => !a.papelera)).length;
  env.ctx.respaldoDiario();
  assert.deepEqual([alerta(), alerta(env.asis)].map((l) => l.length), [0, 0], 'todo cuadra: no dice nada');
  DANOS['saldo cambiado'][0](m);
  env.ctx.respaldoDiario();
  assert.deepEqual(JSON.parse(JSON.stringify(alerta())), [{ nivel: 'rojo', texto: 'Hay 1 dato que no cuadra', ruta: { sec: 'control', op: 'revisar', params: { ya: 1 } } }]);
  assert.equal(alerta(env.asis).length, 0);
  DANOS['vendido sin factura'][0](m);
  env.ctx.respaldoDiario();
  assert.equal(alerta()[0].texto, 'Hay 2 datos que no cuadran');
  // al revisar a mano también se pone al día
  arreglarTodo(m);
  assert.equal(alerta().length, 0);
  // si la revisión falla, la copia queda y respaldoDiario responde igual que siempre
  const real = env.ctx.revisionCompleta_;
  env.ctx.revisionCompleta_ = () => { throw new Error('Google no respondió'); };
  try {
    env.reloj('2026-12-21T02:00:00-05:00');
    const antes = copias();
    assert.equal(env.ctx.respaldoDiario(), 0);
    assert.equal(copias(), antes + 1);
  } finally { env.ctx.revisionCompleta_ = real; env.reloj('2026-12-20T10:00:00-05:00'); }
  env.fijarParametro('revision_datos', 'esto no es de la app'); env.ctx.reiniciarCache_();
  assert.equal(alerta().length, 0, 'si alguien daña el parámetro, Inicio abre igual');
});

// ---------- Permisos y velocidad ----------

test('el asistente no puede revisar ni arreglar', () => {
  const m = limpio();
  DANOS['vendido sin factura'][0](m);
  assert.equal(m.env.falla('revisarDatos', {}, m.env.asis), 'FORBIDDEN');
  assert.equal(m.env.falla('arreglarDato', { tipo: 'equipo', id: 'EQ-000004', bodega_id: B1, confirmar_arreglo: true }, m.env.asis), 'FORBIDDEN');
  assert.equal(m.env.fila('equipos', 'EQ-000004').estado, 'Vendido', 'sigue como estaba');
});

test('con 3.000 equipos, 2.000 facturas y 10.000 movimientos lee cada pestaña una vez y contesta rápido', () => {
  const env = base([]), banco = env.cuenta('Bancolombia'), n = (p, i) => p + '-' + String(i).padStart(6, '0'), dia = (i) => `2026-${String(1 + i % 11).padStart(2, '0')}-${String(1 + i % 28).padStart(2, '0')}`, van = (de, a, f) => Array.from({ length: a - de + 1 }, (_, i) => f(de + i));
  const mov = (i, tipo, tabla, id, monto) => ({ id: n('MC', i), fecha: dia(i), cuenta_id: banco, tipo, monto, monto_cop: monto, ref_tipo: tabla, ref_id: id, anulado: false });
  env.sembrar('equipos', van(1, 3000, (i) => ({ id: n('EQ', i), imei: '35' + String(i).padStart(13, '0'), producto_id: 'PR-000001', fecha_ingreso: dia(i), bodega_id: B1, estado: i <= 2000 ? 'vendido' : 'disponible', costo_cop: 1000000, costo_total: 1000000, venta_linea_id: i <= 2000 ? n('LV', i) : '' })));
  env.sembrar('ventas', van(1, 2000, (i) => ({ id: n('VE', i), fecha: dia(i), cliente_id: UNO, tipo: 'credito', total_cop: 1500000, saldo: 500000, estado: 'abierta', numero: String(i).padStart(4, '0'), utilidad: 500000, creado: dia(i) })));
  env.sembrar('venta_lineas', van(1, 2000, (i) => ({ id: n('LV', i), venta_id: n('VE', i), equipo_id: n('EQ', i), precio_cop: 1500000, costo: 1000000 })));
  env.sembrar('abonos', van(1, 2000, (i) => ({ id: n('AB', i), fecha: dia(i), tercero_id: UNO, cuenta_id: banco, moneda: 'COP', monto_moneda: 1000000, monto_cop: 1000000, creado: dia(i) })));
  env.sembrar('aplicacion_abonos', van(1, 2000, (i) => ({ id: n('AP', i), abono_id: n('AB', i), venta_id: n('VE', i), monto_cop: 1000000, utilidad_realizada: 333333, fecha: dia(i) })));
  const gasto = (i, valor, d) => Object.assign({ id: n('GA', i), fecha: dia(i), descripcion: 'GASTO ' + i, clase: 'operativo', valor, cuenta_id: banco, moneda: 'COP', monto_moneda: valor, origen: 'manual', creado: dia(i) }, d);
  env.sembrar('gastos', van(2001, 6000, (i) => gasto(i, 100000 + i)).concat(van(6001, 10000, (i) => gasto(i, Math.round((96000 + i) * 0.004), { fecha: dia(i - 4000), descripcion: '4x1000', origen: 'gmf', ref_id: n('MC', i - 4000) })))); // el 4x1000 de los otros
  env.sembrar('movimientos_caja', van(1, 2000, (i) => mov(i, 'abono', 'abonos', n('AB', i), 1000000)).concat(van(2001, 6000, (i) => mov(i, 'gasto', 'gastos', n('GA', i), -(100000 + i))), van(6001, 10000, (i) => mov(i, 'gmf', 'movimientos_caja', n('MC', i - 4000), -Math.round((96000 + i) * 0.004)))));
  env.ctx.reiniciarCache_();
  const v = vigilar(env);
  env.ctx.reiniciarCache_();
  const r = env.ctx.revisionCompleta_(), veces = {};
  assert.deepEqual([r.total, r.revisado.includes('10.000 movimientos de caja')], [0, true]);
  v.lecturas.filter((x) => x[1] > 100).forEach((x) => { veces[x[0]] = (veces[x[0]] || 0) + 1; });
  assert.ok(veces.movimientos_caja === 1 && Object.values(veces).every((x) => x === 1), 'cada pestaña se lee una vez: ' + JSON.stringify(veces));
  // y aunque se borre la caja completa: la cuenta es de todos, a la pantalla van los primeros
  env.hoja('movimientos_caja').datos.length = 1; env.ctx.reiniciarCache_();
  const antes = Date.now(), malo = env.ok('revisarDatos', {});
  assert.deepEqual([malo.total, malo.problemas.length], [6000, 300]); // cada 4x1000 va con su gasto
  assert.ok(Date.now() - antes < 10000, 'tardó ' + (Date.now() - antes) + ' ms');
});
