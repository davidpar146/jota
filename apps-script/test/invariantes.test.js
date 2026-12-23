'use strict';
/**
 * El dinero cuadra de punta a punta: cientos de operaciones al azar (siempre las mismas: semilla fija) sobre el servidor completo,
 * mezclando módulos, y después de cada una se revisan las cuentas como lo haría un contador desconfiado.
 *
 * Lo esperado se calcula aquí por aparte, sin usar funciones del servidor:
 * - con las filas de la hoja (saldos, facturas, costos, estados), y
 * - con un libro propio (`libro`) que se llena con lo que se pidió, no con lo que el servidor dice que guardó.
 * Si algo falla, el mensaje dice la semilla, el número de la operación y las últimas que se hicieron.
 *
 * Para buscar más: JOTA_SEMILLAS=1,2,3 JOTA_OPERACIONES=600 node --test test/invariantes.test.js
 * Datos ficticios.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

const SEMILLAS = (process.env.JOTA_SEMILLAS || '3,4,5,6,27').split(',').map(Number), OPERACIONES = Number(process.env.JOTA_OPERACIONES) || 180;
const INICIO = '2026-12-02'; // fecha de los saldos iniciales
const TABLAS = ['cuentas', 'movimientos_caja', 'gastos', 'categorias_gasto', 'ventas', 'venta_lineas', 'abonos', 'aplicacion_abonos', 'equipos', 'bodegas', 'conteos', 'consignaciones', 'pedidos',
  'pedido_lineas', 'cuentas_por_pagar', 'pagos_proveedor', 'reparaciones', 'compras_usdt', 'conciliaciones', 'terceros', 'prestamos', 'pagos_prestamo', 'devoluciones', 'cobros'];

// ---------- Ayudas ----------

/** Números al azar, pero siempre los mismos para una semilla. */
function azarDe(semilla) {
  let a = semilla >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const n = (v) => Number(v) || 0;
const si = (v) => v === true || v === 'TRUE';
const vacio = (v) => v === '' || v === null || v === undefined;
const r2 = (v) => Math.round((v + Number.EPSILON * Math.sign(v)) * 100) / 100;
const suma = (l, k) => l.reduce((s, x) => s + (typeof k === 'function' ? k(x) : n(x[k])), 0);
const dia = (v) => (Object.prototype.toString.call(v) === '[object Date]' ? new Date(v.getTime() - 5 * 3600000).toISOString() : String(v || '')).slice(0, 10);
const nulo = (r) => si(r.anulado) || si(r.anulada) || /^anulad/.test(String(r.estado || ''));
const vivos = (l) => l.filter((r) => !nulo(r));
const porId = (l) => new Map(l.map((r) => [String(r.id), r]));
const grupos = (l, k) => { const m = new Map(); l.forEach((r) => { const x = String(r[k]); if (!m.has(x)) m.set(x, []); m.get(x).push(r); }); return m; };
const gmfDe = (monto) => Math.round(monto * 4 / 1000);
const masDias = (f, d) => new Date(Date.parse(f + 'T12:00:00Z') + d * 86400000).toISOString().slice(0, 10);
const igual = (a, b, que, tol) => { if (!(Math.abs(n(a) - n(b)) <= (tol || 0.004))) assert.fail(`${que}: es ${a} y debería ser ${b}`); };
const debe = (ok, que) => { if (!ok) assert.fail(que); };

// ---------- El mundo: servidor, reloj, libro propio ----------

function mundo(semilla) {
  const az = azarDe(semilla), env = base([1000000, 2000000, 3000000, 1500000, 2500000, '', 4000000, 1800000]);
  const m = {
    env, az, semilla, tasa: 3700, inicio: INICIO, ahora: Date.parse('2026-12-20T15:00:00Z'), imei: 0, hechas: [], cuenta: {}, rechazos: {}, preguntas: {}, antesDe: {}, unidos: 0, cargada: {}, archivos: [],
    ent: (a, b) => a + Math.floor(az() * (b - a + 1)), prob: (p) => az() < p, uno: (l) => (l.length ? l[Math.floor(az() * l.length)] : null),
    varios: (l, max) => { const c = l.slice(), out = []; for (let k = Math.min(1 + Math.floor(az() * max), c.length); k > 0; k--) out.push(c.splice(Math.floor(az() * c.length), 1)[0]); return out; }
  };
  m.hoy = () => new Date(m.ahora - 5 * 3600000).toISOString().slice(0, 10);
  /** Casi siempre hoy; a veces un día anterior y, pocas veces, uno de antes de los saldos iniciales: eso no puede mover la caja. */
  m.fecha = () => (m.prob(0.6) ? m.hoy() : m.prob(0.12) ? masDias(INICIO, -m.ent(1, 12)) : masDias(INICIO, m.ent(0, Math.round((Date.parse(m.hoy()) - Date.parse(INICIO)) / 86400000))));
  /** Pasa el tiempo. Si cambia el día hubo madrugada: la tasa a mano ya venció y el respaldo revalora con la automática. Dice si la hubo. */
  m.pasa = (minutos) => {
    const ayer = m.hoy();
    m.ahora += minutos * 60000; env.reloj(new Date(m.ahora).toISOString());
    if (m.hoy() === ayer) return false;
    m.auto = m.tasa = m.ent(3400, 4000);
    env.fijarParametro('tasa_auto', m.auto); env.fijarParametro('tasa_auto_fecha', m.hoy() + ' 00:00:00'); env.ctx.respaldoDiario();
    return true;
  };
  m.tasaCerca = () => m.ent(3300, 4100) + (m.prob(0.2) ? 0.5 : 0);
  m.costaba = new Map(); // equipo → su costo antes de vincularlo a un pedido
  m.leer = () => Object.fromEntries(TABLAS.map((t) => [t, env.filas(t)]));
  m.cuentas = { banco: env.cuenta('Bancolombia'), efectivo: env.cuenta('Efectivo'), wallet: env.cuenta('Wallet USDT') };

  // Más clientes y proveedores, otra cuenta que cobra 4x1000 y otra wallet
  env.sembrar('terceros', [
    { id: 'TE-000005', nombre: 'CLIENTE TRES', tipo: 'cliente', plazo_dias: 8, activo: true }, { id: 'TE-000006', nombre: 'CLIENTE CUATRO', tipo: 'cliente', margen_tipo: 'cop', margen_valor: 90000, activo: true },
    { id: 'TE-000007', nombre: 'PROVEEDOR DOS', tipo: 'proveedor', activo: true }
  ]);
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPad', modelo: 'IPAD AIR', capacidad: '128GB', color: 'AZUL' }, { id: 'PR-000003', categoria: 'iPhone', modelo: 'IPHONE 16', capacidad: '128GB', color: 'BLANCO' }]);
  // Lo que venía del cuaderno: facturas sin equipos. En la 501 y la 505 faltó cargar lo que ya había pagado; en la 503 y la 506 debe más de lo que decía.
  env.sembrar('ventas', [
    { id: 'VE-000001', numero: '501', fecha: '', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 5000000, saldo: 2000000, estado: 'abierta', origen_migracion: 'cuaderno' },
    { id: 'VE-000002', numero: '502', fecha: '2026-11-10', cliente_id: 'TE-000004', tipo: 'credito', total_cop: 3000000, saldo: 3000000, estado: 'abierta', origen_migracion: 'cuaderno' },
    { id: 'VE-000003', numero: '503', fecha: '2026-11-20', cliente_id: 'TE-000001', tipo: 'credito', total_cop: 1000000, saldo: 1200000, estado: 'abierta', origen_migracion: 'cuaderno' },
    { id: 'VE-000004', numero: '504', fecha: '2026-11-25', cliente_id: 'TE-000005', tipo: 'credito', total_cop: 4000000, saldo: 1500000, estado: 'abierta', origen_migracion: 'cuaderno' },
    { id: 'VE-000005', numero: '505', fecha: '2026-11-15', cliente_id: 'TE-000006', tipo: 'credito', total_cop: 2500000, saldo: 900000, estado: 'abierta', origen_migracion: 'cuaderno' },
    { id: 'VE-000006', numero: '506', fecha: '', cliente_id: 'TE-000005', tipo: 'credito', total_cop: 800000, saldo: 950000, estado: 'abierta', origen_migracion: 'cuaderno' }
  ]);
  env.sembrar('abonos', [{ id: 'AB-000001', fecha: '2026-11-28', tercero_id: 'TE-000005', moneda: 'COP', monto_moneda: 2500000, monto_cop: 2500000, usuario: 'migracion' }]);
  env.sembrar('aplicacion_abonos', [{ id: 'AP-000001', abono_id: 'AB-000001', venta_id: 'VE-000004', monto_cop: 2500000 }]);
  // Dos equipos que ya estaban en consignación, uno con algo pagado
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE UNO', tipo: 'consignacion', tercero_id: 'TE-000001', activa: true }]);
  env.sembrar('equipos', [9, 10].map((i) => ({ id: 'EQ-0000' + String(i).padStart(2, '0'), imei: '3500000000000' + String(i).padStart(2, '0'), producto_id: 'PR-000003', procedencia: 'nuevo', fecha_ingreso: '2026-11-01', bodega_id: 'BO-000003', estado: 'consignado', costo_cop: 1200000, costo_total: 1200000 })));
  env.sembrar('consignaciones', [9, 10].map((i) => ({ id: 'CO-00000' + (i - 8), fecha_entrega: '2026-12-03', tercero_id: 'TE-000001', equipo_id: 'EQ-0000' + String(i).padStart(2, '0'), precio_pactado: 1400000, estado: 'en_consignacion', abonado_migrado: i === 9 ? 300000 : '' })));
  [['VE', 6], ['AB', 1], ['AP', 1], ['BO', 3], ['EQ', 10], ['CO', 2], ['TE', 7], ['PR', 3]].forEach(([k, v]) => env.fijarParametro('contador_' + k, v));

  m.cuentas.nequi = env.ok('guardarCuenta', { nombre: 'Nequi', moneda: 'COP', tipo: 'banco', gmf: true }).id;
  m.cuentas.wallet2 = env.ok('guardarCuenta', { nombre: 'Wallet dos', moneda: 'USDT', tipo: 'wallet', gmf: false }).id;
  const c = m.cuentas;
  m.esUsdt = (id) => id === c.wallet || id === c.wallet2;
  m.cobran = { [c.banco]: true, [c.nequi]: true };
  m.cobra = (id) => !!m.cobran[id];
  env.ok('guardarSaldosIniciales', { fecha: INICIO, saldos: [
    { cuenta_id: c.banco, saldo: 50000000 }, { cuenta_id: c.efectivo, saldo: 20000000 }, { cuenta_id: c.nequi, saldo: 3000000 }, { cuenta_id: c.wallet, saldo: 5000, tasa: 3600 }, { cuenta_id: c.wallet2, saldo: 0 }
  ] });

  /**
   * Libro propio. caja: clave → {fecha, l: [[cuenta, monto con signo]]}. deuda: clave → [cliente, pesos] (+ factura, − pago). costo: equipo → {compra, flete} puestos a mano.
   * pagosDe: factura → {suyos: pagos que entraron con ella, dirigidos: abonos que se pidió aplicarle primero}. gasto: deuda que es un gasto → {fecha, concepto, categoria}.
   */
  const L = m.libro = { inicial: { [c.banco]: 50000000, [c.efectivo]: 20000000, [c.nequi]: 3000000, [c.wallet]: 5000, [c.wallet2]: 0 }, desde: {}, caja: new Map(), deuda: new Map(), costo: new Map(), pagosDe: new Map(), gasto: new Map() };
  Object.keys(L.inicial).forEach((k) => { L.desde[k] = INICIO; });
  L.saldo = (id) => { let s = L.inicial[id]; L.caja.forEach((x) => { if (x.fecha >= L.desde[id]) x.l.forEach(([k, v]) => { if (k === id) s += v; }); }); return r2(s); };
  L.debe = (id) => { let s = 0; L.deuda.forEach(([k, v]) => { if (k === id) s += v; }); return s; };
  L.de = (f) => { if (!L.pagosDe.has(f)) L.pagosDe.set(f, { suyos: [], dirigidos: [] }); return L.pagosDe.get(f); };
  /** Sale plata: en pesos, si la cuenta cobra 4x1000, también sale el impuesto. */
  L.sale = (clave, fecha, id, monto, gmf) => L.caja.set(clave, { fecha, l: [[id, -monto]].concat(!m.esUsdt(id) && (gmf === undefined ? m.cobra(id) : gmf) && gmfDe(monto) ? [[id, -gmfDe(monto)]] : []) });
  L.entra = (clave, fecha, id, monto) => L.caja.set(clave, { fecha, l: [[id, monto]] });
  // 501: valía 5.000.000 y debe 2.000.000 → pagó 3.000.000 antes; 503: debe 1.200.000 aunque decía valer 1.000.000. Igual la 505 y la 506
  L.deuda.set('factura:VE-000001', ['TE-000001', 5000000]); L.deuda.set('previo:VE-000001', ['TE-000001', -3000000]);
  L.deuda.set('factura:VE-000005', ['TE-000006', 2500000]); L.deuda.set('previo:VE-000005', ['TE-000006', -1600000]); L.deuda.set('factura:VE-000006', ['TE-000005', 950000]);
  L.deuda.set('factura:VE-000002', ['TE-000004', 3000000]); L.deuda.set('factura:VE-000003', ['TE-000001', 1200000]);
  L.deuda.set('factura:VE-000004', ['TE-000005', 4000000]); L.deuda.set('abono:AB-000001', ['TE-000005', -2500000]);
  L.de('VE-000004').dirigidos.push('AB-000001');
  env.filas('equipos').forEach((e) => L.costo.set(e.id, { compra: n(e.costo_cop), flete: 0 }));

  const accionesQueHay = env.ctx.acciones_();
  m.existe = (accion) => !!accionesQueHay[accion];
  return m;
}

// ---------- Llamar al servidor ----------

/** Todas las pestañas que tienen que ver con la plata, en un texto: para comprobar que un rechazo no deja nada a medias. */
function huella(m) { return JSON.stringify(TABLAS.map((t) => m.env.hoja(t).datos)); }

/**
 * Llama la acción y contesta que sí a lo que pregunte. Un error de validación es una respuesta válida (la operación no se podía), pero no puede haber
 * cambiado nada. Cualquier otro error es una falla. De vez en cuando repite el mismo envío, como cuando se corta la red: no puede quedar dos veces.
 */
function pedir(m, accion, datos, sesion) {
  const op = m.prob(0.06) ? 'op-' + m.semilla + '-' + m.hechas.length : undefined;
  let d = Object.assign({}, datos), r;
  m.pregunto = [];
  for (let i = 0; i < 6; i++) {
    const antes = m.antes = huella(m);
    r = m.env.api(accion, d, sesion || m.env.admin, op);
    if (r.ok) break;
    debe(['VALIDATION', 'CONFLICT', 'CONFIRMAR'].includes(r.code), `${accion} respondió ${r.code}: ${r.error}`);
    debe(huella(m) === antes, `${accion} respondió ${r.code} (${r.error}) pero dejó cambios`);
    if (r.code !== 'CONFIRMAR') break;
    m.preguntas[r.campo] = (m.preguntas[r.campo] || 0) + 1; m.pregunto.push(r.campo);
    d = Object.assign({}, d, { [r.campo]: true });
  }
  debe(r.ok || r.code !== 'CONFIRMAR', `${accion} siguió preguntando: ${r.error}`);
  if (r.ok && op) {
    const antes = huella(m), otra = m.env.api(accion, d, sesion || m.env.admin, op);
    debe(otra.ok && otra.repetida === true, `${accion}: el reintento no avisó que ya estaba guardado`);
    debe(huella(m) === antes, `${accion}: el reintento guardó dos veces`);
  }
  return r;
}

// ---------- Las revisiones del contador, con las filas de la hoja ----------

/** ¿Esta deuda puede ser un gasto? Lo de un pedido, unos equipos o un arreglo va al costo. */
const vaAlGasto = (h, c) => vacio(c.pedido_id) && !String(c.equipos_ids || '') && !h.reparaciones.some((r) => r.cxp_id === c.id);

function revisar(m) {
  const h = m.leer(), L = m.libro, eq = porId(h.equipos), cu = porId(h.cuentas), lineaDe = porId(h.venta_lineas), facturaDe = porId(h.ventas), abonoDe = porId(h.abonos);
  const caja = vivos(h.movimientos_caja), gastos = vivos(h.gastos), aplicaciones = vivos(h.aplicacion_abonos), porFactura = grupos(aplicaciones, 'venta_id'), porAbono = grupos(aplicaciones, 'abono_id'), lineas = grupos(h.venta_lineas, 'venta_id');

  // 1. Saldo de cada cuenta = saldo inicial + movimientos vivos = lo que dice el libro propio, movimiento por movimiento (cuenta, día y valor)
  const mio = [], suyo = caja.map((x) => [x.cuenta_id, dia(x.fecha), r2(n(x.monto))].join(' ')).sort();
  L.caja.forEach((x) => x.l.forEach(([k, v]) => mio.push([k, x.fecha, r2(v)].join(' '))));
  mio.sort();
  if (mio.join() !== suyo.join()) { const falta = mio.slice(), sobra = suyo.filter((x) => { const i = falta.indexOf(x); if (i >= 0) falta.splice(i, 1); return i < 0; }); assert.fail(`en la caja faltan [${falta.join(', ')}] y sobran [${sobra.join(', ')}]`); }
  h.cuentas.forEach((c) => {
    const s = r2(n(c.saldo_inicial) + suma(caja.filter((x) => x.cuenta_id === c.id && dia(x.fecha) >= dia(c.fecha_saldo)), 'monto'));
    igual(s, L.saldo(c.id), 'saldo de ' + c.nombre);
  });

  // 2. Cada movimiento de caja tiene su origen vivo por el mismo valor, y cada origen tiene su movimiento
  const espera = new Map(), espero = (tipo, id, cuenta, monto, cop, fecha) => { const k = [tipo, id, cuenta].join('|'); debe(!espera.has(k), 'origen repetido ' + k); espera.set(k, { monto, cop, fecha: dia(fecha) }); };
  vivos(h.abonos).filter((a) => !vacio(a.cuenta_id)).forEach((a) => espero('abonos', a.id, a.cuenta_id, n(a.monto_moneda), n(a.monto_cop), a.fecha));
  vivos(h.devoluciones).forEach((d) => espero('devoluciones', d.id, d.cuenta_id, -n(d.monto_moneda), -n(d.monto_cop), d.fecha));
  const salioSolo = new Set(caja.filter((x) => x.ref_tipo === 'gastos').map((x) => x.ref_id)); // el interés de un préstamo puede salir aparte o junto con el abono a capital
  gastos.filter((g) => !vacio(g.cuenta_id) && !['gmf', 'ajuste'].includes(g.origen) && (g.origen !== 'interes' || salioSolo.has(g.id))).forEach((g) => espero('gastos', g.id, g.cuenta_id, -n(g.monto_moneda), -n(g.valor), g.fecha));
  const pagoProv = porId(h.pagos_proveedor);
  vivos(h.pagos_proveedor).filter((p) => vacio(p.cuenta_id)).forEach((p) => { // lo que sobró en una deuda y se usó en otra: no mueve plata y las dos mitades se cancelan
    const o = pagoProv.get(String(p.cruce_id));
    debe(o && !nulo(o) && o.cruce_id === p.id && r2(n(o.monto) + n(p.monto)) === 0 && n(o.monto_cop) + n(p.monto_cop) === 0 && o.moneda === p.moneda, `el cruce ${p.id} no tiene su otra mitad`);
  });
  vivos(h.pagos_proveedor).filter((p) => !vacio(p.cuenta_id)).forEach((p) => espero('pagos_proveedor', p.id, p.cuenta_id, !m.esUsdt(p.cuenta_id) ? -n(p.monto_cop) : p.moneda === 'USDT' ? -n(p.monto) : -r2(n(p.monto) / n(p.tasa)), -n(p.monto_cop), p.fecha));
  vivos(h.reparaciones).filter((r) => !vacio(r.cuenta_id) && n(r.valor_cop) > 0).forEach((r) => espero('reparaciones', r.id, r.cuenta_id, m.esUsdt(r.cuenta_id) ? null : -n(r.valor_cop), -n(r.valor_cop), r.fecha));
  vivos(h.compras_usdt).forEach((o) => {
    const s = o.tipo === 'venta' ? -1 : 1;
    espero('compras_usdt', o.id, o.cuenta_origen, -s * n(o.cop), -s * n(o.cop), o.fecha); espero('compras_usdt', o.id, o.wallet_id, s * n(o.usdt), s * n(o.cop), o.fecha);
  });
  const movDe = porId(caja), traslados = {};
  caja.forEach((x) => {
    if (x.tipo === 'gmf') {
      const de = movDe.get(String(x.ref_id));
      debe(x.ref_tipo === 'movimientos_caja' && de && de.cuenta_id === x.cuenta_id && dia(de.fecha) === dia(x.fecha), `el 4x1000 ${x.id} no tiene su salida viva`);
      igual(x.monto, -gmfDe(-n(de.monto)), `4x1000 de ${de.id}`);
      const suyo = gastos.filter((g) => g.origen === 'gmf' && g.ref_id === de.id);
      debe(suyo.length === 1 && n(suyo[0].valor) === -n(x.monto) && dia(suyo[0].fecha) === dia(x.fecha), `el 4x1000 de ${de.id} no está igual en gastos`);
      return;
    }
    if (x.ref_tipo === 'traslado') { (traslados[x.ref_id] = traslados[x.ref_id] || []).push(x); return; }
    if (x.ref_tipo === 'bancos') { debe(x.ref_id === x.id, 'movimiento suelto ' + x.id); return; }
    if (x.ref_tipo === 'conciliaciones') { debe(vivos(h.conciliaciones).some((c) => c.id === x.ref_id && c.ajuste_id === x.id), `el ajuste ${x.id} no tiene su conciliación`); return; }
    if (x.ref_tipo === 'prestamos' || x.ref_tipo === 'pagos_prestamo') { debe(h[x.ref_tipo].some((p) => p.id === x.ref_id && !nulo(p)), `${x.id} no tiene su préstamo`); return; }
    const k = [x.ref_tipo, x.ref_id, x.cuenta_id].join('|'), o = espera.get(k);
    debe(o, `el movimiento ${x.id} (${x.tipo} de ${x.monto}) no tiene origen vivo: ${k}`);
    if (o.monto !== null) igual(x.monto, o.monto, `movimiento ${x.id} de ${k}`);
    igual(x.monto_cop, o.cop, `valor en pesos del movimiento ${x.id} de ${k}`);
    debe(dia(x.fecha) === o.fecha, `el movimiento ${x.id} es del ${dia(x.fecha)} y su origen del ${o.fecha}`);
    espera.delete(k);
  });
  debe(!espera.size, 'no salió ni entró de la caja: ' + [...espera.keys()].join(', '));
  Object.keys(traslados).forEach((k) => debe(traslados[k].length === 2 && r2(suma(traslados[k], 'monto')) === 0, 'traslado cojo ' + k));
  gastos.filter((g) => g.origen === 'gmf').forEach((g) => debe(caja.some((x) => x.tipo === 'gmf' && x.ref_id === g.ref_id), `el gasto de 4x1000 ${g.id} no salió de la caja`));
  gastos.filter((g) => g.origen === 'ajuste').forEach((g) => { const x = movDe.get(String(g.ref_id)); debe(x && x.tipo === 'ajuste' && n(x.monto_cop) === -n(g.valor), `el gasto de ajuste ${g.id} no tiene su ajuste`); });

  // 3. Facturas: total = equipos no devueltos; saldo = total − abonado, nunca negativo; ganancia = total − costo; ganancia cobrada en proporción
  h.ventas.forEach((v) => {
    const f = 'factura ' + v.numero, aps = porFactura.get(String(v.id)) || [], suyas = lineas.get(String(v.id)) || [], vivas = suyas.filter((l) => !si(l.devuelta)), aplicado = suma(aps, 'monto_cop'), total = n(v.total_cop);
    if (v.estado === 'anulada') { debe(n(v.saldo) === 0 && !aps.length, `la ${f} está anulada y le quedó saldo o abonos`); return; }
    debe(aplicado <= total, `la ${f} tiene abonado ${aplicado} y vale ${total}`);
    aps.forEach((a) => { const b = abonoDe.get(String(a.abono_id)); debe(b && !nulo(b) && b.tercero_id === v.cliente_id && n(a.monto_cop) > 0, `la ${f} tiene aplicado un abono anulado o de otro cliente (${a.abono_id})`); });
    if (suyas.length || !m.crudas || !m.crudas.has(v.id)) igual(v.saldo, total - aplicado, 'saldo de la ' + f);
    debe(v.estado === (n(v.saldo) > 0 ? 'abierta' : 'pagada'), `la ${f} debe ${v.saldo} y dice ${v.estado}`);
    if (!suyas.length) return;
    debe(vivas.length > 0, `la ${f} se quedó sin equipos y no está anulada`);
    igual(total, suma(vivas, 'precio_cop'), 'total de la ' + f);
    vivas.forEach((l) => {
      const e = eq.get(String(l.equipo_id)), conocido = n(e.costo_cop) > 0;
      debe(conocido ? n(l.costo) === n(e.costo_total) && !vacio(l.costo) : vacio(l.costo), `en la ${f} el costo de ${e.id} es "${l.costo}" y el del equipo ${e.costo_total} (compra ${e.costo_cop})`);
    });
    const sinCosto = vivas.some((l) => vacio(l.costo)), utilidad = total - suma(vivas, 'costo');
    debe(sinCosto ? vacio(v.utilidad) : !vacio(v.utilidad) && n(v.utilidad) === utilidad, `ganancia de la ${f}: dice "${v.utilidad}" y es ${sinCosto ? 'desconocida' : utilidad}`);
    const cobrada = suma(aps, 'utilidad_realizada');
    if (sinCosto) debe(aps.every((a) => vacio(a.utilidad_realizada)), `la ${f} no tiene costo y sí ganancia cobrada`);
    else igual(cobrada, total ? Math.round(utilidad * aplicado / total) : 0, 'ganancia cobrada de la ' + f);
    debe(sinCosto || Math.abs(cobrada) <= Math.abs(utilidad), `la ${f} cobró más ganancia de la que tiene`);
  });

  // 4. Lo abonado = lo aplicado + lo que queda a favor, por cliente y en total. Nadie tiene plata a favor mientras debe.
  const favor = {}, debenRaw = {};
  h.abonos.forEach((a) => {
    const puesto = suma(porAbono.get(String(a.id)) || [], 'monto_cop');
    if (nulo(a)) { debe(!puesto, `el abono ${a.id} está anulado y sigue aplicado`); return; }
    debe(puesto <= n(a.monto_cop), `del abono ${a.id} (${a.monto_cop}) se aplicaron ${puesto}`);
    favor[a.tercero_id] = (favor[a.tercero_id] || 0) + n(a.monto_cop) - puesto;
  });
  vivos(h.ventas).forEach((v) => { debenRaw[v.cliente_id] = (debenRaw[v.cliente_id] || 0) + n(v.saldo); });
  h.terceros.forEach((t) => {
    const d = debenRaw[t.id] || 0, a = favor[t.id] || 0;
    igual(d - a, L.debe(t.id), `lo que debe ${t.nombre} menos lo que tiene a favor`);
    debe(!(d > 0 && a > 0), `${t.nombre} debe ${d} y a la vez tiene ${a} a favor`);
  });
  // Lo que se le devolvió a un cliente salió de abonos suyos por ese mismo valor. Si la devolución se anuló, no toca ninguno.
  const deDevolucion = grupos(aplicaciones.filter((a) => !vacio(a.devolucion_id)), 'devolucion_id');
  aplicaciones.forEach((a) => debe(vacio(a.venta_id) !== vacio(a.devolucion_id), `${a.id} tiene que ser de una factura o de una devolución`));
  h.devoluciones.forEach((d) => {
    const aps = deDevolucion.get(String(d.id)) || [];
    igual(suma(aps, 'monto_cop'), nulo(d) ? 0 : n(d.monto_cop), `lo que la devolución ${d.id} sacó de los abonos`);
    aps.forEach((a) => { const b = abonoDe.get(String(a.abono_id)); debe(b && !nulo(b) && b.tercero_id === d.tercero_id && n(a.monto_cop) > 0 && vacio(a.utilidad_realizada), `la devolución ${d.id} salió de un abono anulado o de otro cliente (${a.abono_id})`); debe(dia(b.fecha) <= dia(d.fecha), `la devolución ${d.id} (${dia(d.fecha)}) quedó antes del pago de donde salió, ${b.id} (${dia(b.fecha)})`); });
  });

  // 5. Deudas con proveedores: saldo = valor − pagado
  const pagosDe = grupos(vivos(h.pagos_proveedor), 'cxp_id'), valorEnPesos = {};
  h.cuentas_por_pagar.forEach((c) => {
    const pagos = pagosDe.get(String(c.id)) || [], pagado = r2(suma(pagos, 'monto')), falta = Math.max(r2(n(c.valor) - pagado), 0);
    if (nulo(c)) { debe(!pagos.length && n(c.saldo) === 0, `la deuda ${c.id} está anulada y tiene pagos o saldo`); return; }
    igual(c.saldo, falta, `saldo de la deuda ${c.id} (${c.concepto})`);
    debe(c.estado === (falta <= 0 ? 'pagada' : pagado > 0 ? 'parcial' : 'pendiente'), `la deuda ${c.id} dice ${c.estado}: vale ${c.valor} y se ha pagado ${pagado}`);
    // lo pagado, a la tasa de cada pago, más lo que falta a la tasa de hoy; en pesos enteros
    valorEnPesos[c.id] = Math.round(c.moneda !== 'USDT' ? n(c.valor) : pagado > n(c.valor) ? suma(pagos, 'monto_cop') * n(c.valor) / pagado : suma(pagos, 'monto_cop') + falta * m.tasa);
  });

  // 6. Costo de cada equipo = su parte de la mercancía + su parte del flete + sus arreglos
  const arreglos = grupos(vivos(h.reparaciones), 'equipo_id'), directas = {}, lineaPedido = porId(h.pedido_lineas), lineasDe = grupos(h.pedido_lineas.filter((l) => !si(l.anulada)), 'pedido_id'), pedidos = {};
  vivos(h.cuentas_por_pagar).forEach((c) => {
    const ids = String(c.equipos_ids || '').split(',').filter(Boolean);
    ids.forEach((id) => { (directas[id] = directas[id] || []).push({ cop: valorEnPesos[c.id] / ids.length, falta: c.moneda === 'USDT' && n(c.saldo) > 0 }); });
  });
  h.pedidos.filter((p) => !nulo(p)).forEach((p) => {
    const ls = lineasDe.get(String(p.id)) || [], suyas = vivos(h.cuentas_por_pagar).filter((c) => c.pedido_id === p.id && !String(c.equipos_ids || ''));
    const merc = suma(ls, (l) => n(l.cantidad) * n(l.valor_unit_usdt)), unidades = suma(ls, 'cantidad'), copMerc = suma(suyas.filter((c) => c.concepto === 'mercancia'), (c) => valorEnPesos[c.id]), copOtros = suma(suyas.filter((c) => c.concepto !== 'mercancia'), (c) => valorEnPesos[c.id]);
    igual(p.total_usdt, merc, 'total del pedido ' + p.numero);
    igual(suma(suyas.filter((c) => c.concepto === 'mercancia'), 'valor'), merc, 'deuda de la mercancía del pedido ' + p.numero);
    suyas.filter((c) => c.concepto === 'mercancia').forEach((c) => debe(c.proveedor_id === p.proveedor_id && c.moneda === p.moneda, `el pedido ${p.numero} y su deuda no son del mismo proveedor o moneda`));
    pedidos[p.id] = { tasa: merc ? copMerc / merc : 0, flete: unidades ? copOtros / unidades : 0, falta: suyas.some((c) => c.moneda === 'USDT' && n(c.saldo) > 0), unidades, copMerc, copOtros, suyos: [], numero: p.numero };
    const llegaron = suma(ls, 'recibidos'), completo = ls.every((l) => n(l.recibidos) >= n(l.cantidad));
    debe(p.estado === 'cerrado' ? completo : p.estado === (!llegaron ? 'abierto' : completo ? 'recibido' : 'recibido parcial'), `el pedido ${p.numero} dice ${p.estado} y han llegado ${llegaron} de ${unidades}`);
  });
  const recibidos = {};
  h.equipos.forEach((e) => {
    if (e.estado === 'anulado') return;
    const rep = suma(arreglos.get(String(e.id)) || [], 'valor_cop'), dir = directas[e.id] || [], l = vacio(e.pedido_linea_id) ? null : lineaPedido.get(String(e.pedido_linea_id)), p = l ? pedidos[l.pedido_id] : null;
    igual(e.reparaciones_cop, rep, 'arreglos de ' + e.id);
    igual(e.costo_total, n(e.costo_cop) + n(e.flete_asignado) + rep, 'costo total de ' + e.id);
    if (l) recibidos[l.id] = (recibidos[l.id] || 0) + 1;
    if (p) {
      igual(e.costo_cop, n(l.valor_unit_usdt) * p.tasa, `compra de ${e.id} en el pedido ${p.numero}`, 1.01);
      igual(e.flete_asignado, p.flete + suma(dir, 'cop'), `flete de ${e.id} en el pedido ${p.numero}`, 1.01);
      p.suyos.push(e);
    } else {
      const mano = L.costo.get(e.id);
      igual(n(e.costo_cop) + n(e.flete_asignado), mano.compra + mano.flete + suma(dir, 'cop'), 'compra y flete de ' + e.id, 1.01);
    }
    debe(si(e.costo_estimado) === ((!!p && p.falta) || dir.some((d) => d.falta)), `${e.id} dice costo ${si(e.costo_estimado) ? 'estimado' : 'definitivo'} y no es así`);
  });
  h.pedido_lineas.forEach((l) => debe(n(l.recibidos) === (recibidos[l.id] || 0), `el renglón ${l.id} dice ${l.recibidos} recibidos y hay ${recibidos[l.id] || 0} equipos`));
  Object.values(pedidos).forEach((p) => { // con todo recibido, la suma de las partes es lo pagado más lo que falta a la tasa de hoy
    if (!p.unidades || p.suyos.length !== p.unidades) return;
    igual(suma(p.suyos, 'costo_cop'), p.copMerc, 'suma de los equipos del pedido ' + p.numero, p.unidades + 1);
    if (p.suyos.every((e) => !directas[e.id])) igual(suma(p.suyos, 'flete_asignado'), p.copOtros, 'suma del flete del pedido ' + p.numero, p.unidades + 1);
  });

  // 7. Un equipo está en un solo lugar y en un solo estado
  const bodega = porId(h.bodegas), abiertas = grupos(h.consignaciones.filter((c) => c.estado === 'en_consignacion'), 'equipo_id'), vendidas = {};
  h.venta_lineas.forEach((l) => { const v = facturaDe.get(String(l.venta_id)); if (v.estado === 'anulada' || si(l.devuelta)) return; debe(!vendidas[l.equipo_id], `${l.equipo_id} está vendido dos veces`); vendidas[l.equipo_id] = l; });
  h.equipos.forEach((e) => {
    const l = vendidas[e.id], con = abiertas.get(String(e.id)) || [], b = bodega.get(String(e.bodega_id));
    debe(['disponible', 'reparacion', 'consignado', 'vendido', 'baja', 'anulado'].includes(e.estado), `${e.id} tiene un estado raro: ${e.estado}`);
    debe(!!l === (e.estado === 'vendido') && String(e.venta_linea_id || '') === (l ? l.id : ''), `${e.id} está ${e.estado}, su línea es "${e.venta_linea_id}" y la factura viva ${l ? l.id : 'no existe'}`);
    debe(con.length === (e.estado === 'consignado' ? 1 : 0), `${e.id} está ${e.estado} y tiene ${con.length} consignaciones abiertas`);
    if (e.estado === 'consignado') debe(b.tipo === 'consignacion' && b.tercero_id === con[0].tercero_id, `${e.id} está en consignación en la bodega de otro cliente`);
    if (e.estado === 'disponible' || e.estado === 'reparacion') debe(b.tipo === 'propia' && si(b.activa), `${e.id} está ${e.estado} en ${b.nombre}`);
    const perdida = gastos.filter((g) => g.origen === 'baja' && g.ref_id === e.id);
    debe(perdida.length === (e.estado === 'baja' && n(e.costo_cop) > 0 ? 1 : 0), `${e.id} está ${e.estado} y tiene ${perdida.length} gastos de pérdida`);
    if (perdida.length) igual(perdida[0].valor, e.costo_total, 'pérdida de ' + e.id);
  });
  h.consignaciones.filter((c) => c.estado === 'vendida').forEach((c) => { const v = facturaDe.get(String(c.venta_id)), l = v && (lineas.get(String(v.id)) || []).find((x) => x.consignacion_id === c.id); debe(l && v.estado !== 'anulada' && !si(l.devuelta), `la consignación ${c.id} dice vendida y su factura no está viva`); });

  // 8. Un arreglo por pagar vale lo mismo que su deuda
  h.reparaciones.filter((r) => !vacio(r.cxp_id)).forEach((r) => { const c = h.cuentas_por_pagar.find((x) => x.id === r.cxp_id); debe(c && !nulo(c) === !nulo(r) && (nulo(r) || n(c.valor) === n(r.valor_cop)), `el arreglo ${r.id} vale ${r.valor_cop} y su deuda ${c && c.valor} (${c && c.estado})`); });
  h.cuentas_por_pagar.filter((c) => c.concepto === 'servicio técnico' && !nulo(c)).forEach((c) => debe(h.reparaciones.some((r) => r.cxp_id === c.id && !nulo(r)), `la deuda ${c.id} quedó sin su arreglo`));

  // 9. Un gasto por pagar es el de su deuda: uno por cada una, con su fecha, su nombre y la categoría que se pidió; vale lo que ella en pesos y no sale de ninguna cuenta
  const deudaDe = porId(h.cuentas_por_pagar), clases = porId(h.categorias_gasto), porPagar = gastos.filter((g) => g.origen === 'por_pagar');
  debe(porPagar.map((g) => g.ref_id).sort().join() === [...L.gasto.keys()].sort().join(), `son gasto las deudas [${porPagar.map((g) => g.ref_id).sort()}] y deberían ser [${[...L.gasto.keys()].sort()}]`);
  porPagar.forEach((g) => {
    const c = deudaDe.get(String(g.ref_id)), pedido = L.gasto.get(String(g.ref_id));
    debe(!nulo(c) && vaAlGasto(h, c), `el gasto ${g.id} es de la deuda ${c.id}, que está anulada o va al costo`);
    [g.fecha, c.fecha].forEach((f) => debe(dia(f) === pedido.fecha, `el gasto ${g.id} o su deuda es del ${dia(f)} y debería ser del ${pedido.fecha}`));
    debe(g.descripcion === pedido.concepto && c.concepto === pedido.concepto && g.categoria_id === pedido.categoria && g.clase === clases.get(g.categoria_id).clase, `el gasto ${g.id} (${g.descripcion}, ${g.categoria_id}, ${g.clase}) no es como se pidió: ${JSON.stringify(pedido)}`);
    igual(g.valor, valorEnPesos[c.id], `gasto ${g.id} de la deuda ${c.id}`);
    debe(vacio(g.cuenta_id) && g.moneda === c.moneda && n(g.monto_moneda) === n(c.valor) && (c.moneda !== 'USDT' || Math.round(n(g.monto_moneda) * n(g.tasa)) === n(g.valor)), `el gasto ${g.id} no está en la moneda de su deuda: ${g.monto_moneda} ${g.moneda} a ${g.tasa}`);
  });

  // 10. Las cuentas de cada conteo de bodega son las de sus propias listas
  h.conteos.forEach((c) => ['faltantes', 'sobrantes', 'cambios'].forEach((g) => {
    const l = String(c[g]).split('\n').filter(Boolean), ids = String(c[g + '_ids']).split(',');
    debe(!l.length || l.length === ids.length, `el conteo ${c.id} tiene ${l.length} ${g} y ${ids.length} códigos`);
    if (g !== 'cambios') debe(l.length === n(c[g === 'faltantes' ? 'faltaron' : 'sobraron']), `el conteo ${c.id} no cuadra en ${g}`);
    l.forEach((x, i) => debe(g === 'sobrantes' && !ids[i] ? / · No está en el inventario$/.test(x) : eq.has(ids[i]), `el conteo ${c.id} dice "${x}" y su equipo es "${ids[i]}"`));
  }));
  return h;
}

// ---------- Todas las pantallas dicen lo mismo ----------

function cruzar(m, h) {
  const ok = m.env.ok, hoy = m.hoy(), vivas = h.ventas.filter((v) => v.estado !== 'anulada'), porCliente = {}, eq = porId(h.equipos);
  const cuentas = ok('listarCuentas', { incluir_inactivas: true }), cartera = ok('getCartera', {}), pagar = ok('listarPorPagar', {}), abonos = ok('listarAbonos', {}), ventas = ok('listarVentas', {}), ini = ok('getInicio', {});
  const r = ok('getResumen', { tipo: 'periodo', desde: '2026-11-01', hasta: hoy }), mes = ok('getResumen', { tipo: 'mes' }), kpi = (l) => ini.kpis.find((k) => k.label === l).valor;

  // lo que dice Control › Revisar datos: nada de lo normal es un problema
  const malos = ok('revisarDatos', {}).problemas; debe(!malos.length, 'Revisar datos se queja sin razón: ' + malos.map((p) => p.texto).join(' | '));
  // caja
  cuentas.cuentas.forEach((c) => igual(c.saldo, m.libro.saldo(c.id), 'Bancos: saldo de ' + c.nombre));
  igual(cuentas.total_cop, suma(cuentas.cuentas, (c) => (c.moneda === 'USDT' ? Math.round(c.saldo * m.tasa) : c.saldo)), 'Bancos: total en pesos');
  igual(r.hoy.caja_cop, cuentas.total_cop, 'Resumen: caja');
  // lo que deben los clientes
  const saldo = suma(vivas, 'saldo'), aFavor = suma(vivos(h.abonos), 'monto_cop') - suma(vivos(h.aplicacion_abonos), 'monto_cop');
  cartera.forEach((c) => { porCliente[c.tercero_id] = c; igual(c.saldo, suma(c.facturas, 'saldo'), 'Cartera de ' + c.nombre); });
  igual(suma(cartera, 'saldo'), saldo, 'Cartera: total'); igual(r.hoy.cartera_cop, saldo, 'Resumen: cartera'); igual(kpi('Cartera por cobrar'), saldo, 'Inicio: cartera');
  igual(suma(ventas.ventas, 'saldo'), saldo, 'Facturas: saldo');
  igual(suma(abonos.a_favor, 'a_favor'), aFavor, 'Abonos: a favor'); igual(r.hoy.a_favor_cop, aFavor, 'Resumen: a favor');
  igual(abonos.total_cop, suma(vivos(h.abonos), 'monto_cop'), 'Abonos: total'); igual(abonos.devuelto_cop, suma(vivos(h.devoluciones), 'monto_cop'), 'Abonos: devuelto a clientes');
  const recibido = m.uno(vivos(h.abonos)), recibo = recibido && ok('datosRecibo', { abono_id: recibido.id });
  if (recibo) igual(suma(recibo.aplicado, 'monto_cop') + suma(recibo.devuelto, 'monto_cop') + recibo.sin_aplicar, recibo.monto_cop, `Recibo ${recibo.numero}: aplicado, devuelto y a favor`);
  h.terceros.filter((t) => /cliente|socio/.test(t.tipo) && si(t.activo)).forEach((t) => {
    const e = ok('getEstadoCuenta', { cliente_id: t.id }), doc = ok('datosEstadoCuenta', { cliente_id: t.id }), d = porCliente[t.id] ? porCliente[t.id].saldo : 0;
    igual(e.saldo, d, 'Estado de cuenta de ' + t.nombre); igual(e.saldo - e.a_favor, m.libro.debe(t.id), `Estado de cuenta de ${t.nombre}: debe menos a favor`);
    const ult = doc.movimientos[doc.movimientos.length - 1];
    igual(ult ? ult.saldo : 0, doc.saldo - doc.a_favor, `Documento de ${t.nombre}: el último saldo`);
    igual(e.movimientos.length ? e.movimientos[e.movimientos.length - 1].saldo : 0, e.saldo - e.a_favor, `Estado de cuenta de ${t.nombre}: el último saldo`);
  });
  const una = m.uno(vivas.filter((v) => n(v.saldo) <= n(v.total_cop))), rem = una && ok('datosRemision', { venta_id: una.id });
  if (rem) { igual(suma(rem.pagos, 'monto_cop'), rem.abonado, `Remisión ${una.numero}: pagos`); igual(rem.total_cop - rem.abonado, rem.saldo, `Remisión ${una.numero}: saldo`); }
  // lo que se debe
  const deudas = vivos(h.cuentas_por_pagar), debeUsdt = r2(suma(deudas.filter((c) => c.moneda === 'USDT'), 'saldo')), debePesos = suma(deudas.filter((c) => c.moneda !== 'USDT'), 'saldo');
  igual(pagar.pendiente_usdt, debeUsdt, 'Por pagar en USDT'); igual(pagar.pendiente_cop, debePesos, 'Por pagar en pesos');
  igual(pagar.total_cop, debeUsdt * m.tasa + debePesos, 'Por pagar: total', deudas.length + 1); igual(r.hoy.por_pagar_cop, pagar.total_cop, 'Resumen: por pagar', deudas.length + 1);
  // inventario
  const enCasa = h.equipos.filter((e) => e.estado === 'disponible' || e.estado === 'reparacion'), fuera = h.equipos.filter((e) => e.estado === 'consignado');
  igual(r.hoy.inventario_cop, suma(enCasa, 'costo_total'), 'Resumen: inventario'); igual(kpi('Inventario a costo'), r.hoy.inventario_cop, 'Inicio: inventario');
  igual(r.hoy.consignacion_cop, suma(fuera, 'costo_total'), 'Resumen: consignación'); debe(r.hoy.inventario_unidades === enCasa.length && r.hoy.consignacion_unidades === fuera.length, 'Resumen: unidades');
  // conteos: el último sin anular de cada bodega, y lo que sigue faltando de los de una bodega al azar
  ok('listarBodegas', { incluirInactivas: true }).forEach((b) => { const c = vivos(h.conteos).filter((x) => x.bodega_id === b.id).pop(); debe((b.conteo ? b.conteo.id : '') === (c ? c.id : ''), `Bodegas: el último conteo de ${b.nombre}`); });
  const uno = m.uno(h.conteos), contados = h.conteos.filter((x) => uno && x.bodega_id === uno.bodega_id);
  contados.forEach((cont) => {
    const dc = ok('getConteo', { id: cont.id }), ultimo = nulo(cont) ? cont : vivos(contados).pop(), duda = `${ultimo.faltantes_ids},${ultimo.cambios_ids}`.split(','); // si se volvió a contar y ya no faltó, está resuelto
    const siguen = dc.faltantes.map((x) => eq.get(x.id)).filter((e) => e.bodega_id === cont.bodega_id && (e.estado === 'disponible' || e.estado === 'consignado') && (ultimo.id === cont.id || duda.includes(e.id)));
    debe(dc.faltantes.filter((x) => !x.resuelto).length === siguen.length, `Conteo ${cont.id}: lo que sigue faltando`);
    igual(dc.costo_faltantes, suma(siguen.filter((e) => n(e.costo_cop) > 0), 'costo_total'), `Conteo ${cont.id}: lo que costó lo que falta`);
  });
  if (m.existe('getPrestamos')) {
    const ps = ok('getPrestamos', {});
    ps.prestamos.forEach((p) => igual(p.saldo_capital, p.capital - suma(vivos(h.pagos_prestamo).filter((x) => x.prestamo_id === p.id && n(x.capital) > 0), 'capital'), 'Capital que se debe de ' + p.nombre));
    igual(r.hoy.deuda_cop, ps.deuda_total, 'Resumen: préstamos');
  }
  igual(r.hoy.patrimonio_cop, r.hoy.caja_cop + r.hoy.cartera_cop + r.hoy.consignacion_cop + r.hoy.inventario_cop + r.hoy.pagado_de_mas_cop - r.hoy.por_pagar_cop - r.hoy.deuda_cop - r.hoy.a_favor_cop - r.hoy.anticipos_consignacion_cop, 'Resumen: patrimonio');
  igual(r.hoy.anticipos_consignacion_cop, suma(h.consignaciones.filter((c) => c.estado === 'en_consignacion'), 'abonado_migrado'), 'Resumen: abonado de equipos en consignación');
  const pagosDe = grupos(vivos(h.pagos_proveedor), 'cxp_id'); // de lo pagado por cada deuda, la parte que pasa de lo que valía
  igual(r.hoy.pagado_de_mas_cop, suma(vivos(h.cuentas_por_pagar), (c) => { const l = pagosDe.get(String(c.id)) || [], pago = r2(suma(l, 'monto')), cop = suma(l, 'monto_cop'); return pago > n(c.valor) ? cop - Math.round(cop * n(c.valor) / pago) : 0; }), 'Resumen: pagado de más a proveedores');
  // si vende todo lo que hay: los mismos equipos y los mismos precios de la lista general
  const sv = r.hoy.si_vende, precios = {};
  [false, true].forEach((x) => ok('listaPrecios', { incluir_reparacion: x }).productos.forEach((p) => { const k = p.producto_id + '|' + p.procedencia; precios[k] = precios[k] || p.precio; }));
  const precioDe = (e) => precios[e.producto_id + '|' + e.procedencia], entran = enCasa.filter((e) => n(e.costo_cop) > 0 && precioDe(e));
  igual(sv.recibe_cop, suma(entran, precioDe), 'Si vende todo: lo que recibe'); igual(sv.costo_cop, suma(entran, 'costo_total'), 'Si vende todo: lo que costó'); igual(sv.gana_cop, sv.recibe_cop - sv.costo_cop, 'Si vende todo: lo que gana');
  debe(sv.unidades === entran.length && sv.unidades + sv.fuera === r.hoy.inventario_unidades, 'Si vende todo: unidades');
  // Inicio: lo que falta es lo mismo que muestra cada pantalla, y el buscador dice lo mismo que la cartera y las facturas
  const falta = (id) => (ini.puesta.faltan.find((x) => x.id === id) || { n: 0 }).n;
  debe(falta('gastos_revisar') === ok('listarGastos', {}).por_revisar.n, 'Puesta al día: gastos por revisar'); debe(falta('sin_costo') === ok('listarSinCosto', {}).length, 'Puesta al día: equipos sin costo');
  debe(falta('sin_fecha') === vivas.filter((v) => vacio(v.fecha)).length, 'Puesta al día: facturas sin fecha');
  const busca = (texto) => ok('buscarTodo', { texto });
  busca('cliente').clientes.lista.forEach((c) => igual(c.debe, porCliente[c.id] ? porCliente[c.id].saldo : 0, 'Buscador: lo que debe ' + c.nombre));
  if (una) { const f = busca('factura ' + una.numero).facturas.lista.find((x) => x.id === una.id); debe(!!f, 'Buscador: no encuentra la factura ' + una.numero); igual(f.saldo, n(una.saldo), 'Buscador: saldo de la factura ' + una.numero); }
  // resultado: desde los saldos iniciales hasta hoy
  const enFecha = (f) => dia(f) >= m.inicio && dia(f) <= hoy, delPeriodo = vivas.filter((v) => enFecha(v.fecha)), g = vivos(h.gastos).filter((x) => enFecha(x.fecha)), abonoDe = porId(h.abonos), facturaDe = porId(h.ventas);
  const deClase = (c) => suma(g.filter((x) => x.clase === c), 'valor'), aFacturas = vivos(h.aplicacion_abonos).filter((a) => !vacio(a.venta_id));
  const cobrada = suma(aFacturas, (a) => { const b = abonoDe.get(String(a.abono_id)), v = facturaDe.get(String(a.venta_id)), f = [dia(b.fecha), dia(v.fecha)].sort()[1]; return enFecha(f) ? n(a.utilidad_realizada) : 0; }); // un pago sin fecha es de antes de la app: cuenta desde la venta que paga
  igual(r.ventas.total_cop, suma(delPeriodo, 'total_cop'), 'Resumen: ventas'); debe(r.ventas.facturas === delPeriodo.length, 'Resumen: número de facturas');
  igual(r.ventas.contado_cop + r.ventas.credito_cop, r.ventas.total_cop, 'Resumen: contado más crédito');
  igual(r.utilidad_facturada, suma(delPeriodo, 'utilidad'), 'Resumen: ganancia facturada'); igual(r.utilidad_realizada, cobrada, 'Resumen: ganancia cobrada');
  // lo cobrado es lo que entró menos lo que se les devolvió, cada cosa en su fecha
  const entro = suma(vivos(h.abonos).filter((a) => !vacio(a.cuenta_id) && enFecha(a.fecha)), 'monto_cop'), devuelto = suma(vivos(h.devoluciones).filter((d) => enFecha(d.fecha)), 'monto_cop');
  igual(r.recaudo.total_cop, entro - devuelto, 'Resumen: recaudo'); igual(r.recaudo.entro_cop, entro, 'Resumen: lo que entró'); igual(r.recaudo.devuelto_cop, devuelto, 'Resumen: lo devuelto'); igual(suma(r.recaudo.por_medio, 'monto_cop'), entro, 'Resumen: recaudo por medio');
  // lo que cuenta en la ganancia pero se había pagado antes de esas fechas (o de la app): con eso cruzan la ganancia y el recaudo
  [[r, m.inicio, 'del periodo'], [mes, mes.desde_real, 'del mes']].forEach(([x, desde, cual]) => igual(x.recaudo.previo_cop, suma(aFacturas, (a) => {
    const b = abonoDe.get(String(a.abono_id)), v = facturaDe.get(String(a.venta_id)), f = [dia(b.fecha), dia(v.fecha)].sort()[1];
    return !nulo(v) && !vacio(a.utilidad_realizada) && f >= desde && f <= x.hasta && (vacio(b.cuenta_id) || dia(b.fecha) < desde) ? n(a.monto_cop) : 0;
  }), 'Resumen: pagado antes ' + cual));
  ['operativo', 'financiero', 'personal_socio', 'inversion_local'].forEach((c) => { igual(r.gastos[c], deClase(c), 'Resumen: gasto ' + c); igual(suma(r.gastos.por_categoria.filter((x) => x.clase === c), 'valor'), deClase(c), 'Resumen: categorías de ' + c); });
  igual(r.gastos.total_cop, suma(g, 'valor'), 'Resumen: gastos');
  igual(r.utilidad_neta, cobrada - deClase('operativo') - deClase('financiero'), 'Resumen: ganancia neta'); igual(r.queda, r.utilidad_neta - deClase('personal_socio') - deClase('inversion_local'), 'Resumen: lo que queda');
  [['ventas_cop', r.ventas.total_cop], ['utilidad_realizada', r.utilidad_realizada], ['recaudo_cop', r.recaudo.total_cop], ['gastos_cop', r.gastos.total_cop]].forEach(([k, v]) => igual(suma(r.serie, k), v, 'Resumen: la gráfica de ' + k));
  igual(ini.negocio.mes.ventas_cop, mes.ventas.total_cop, 'Inicio: ventas del mes'); igual(ini.negocio.mes.utilidad_realizada, mes.utilidad_realizada, 'Inicio: ganancia del mes'); igual(ini.negocio.mes.recaudo_cop, mes.recaudo.total_cop, 'Inicio: recaudo del mes');
  igual(ini.negocio.hoy.ventas_cop, suma(delPeriodo.filter((v) => dia(v.fecha) === hoy), 'total_cop'), 'Inicio: ventas de hoy');
  const lg = ok('listarGastos', { desde: m.inicio, hasta: hoy });
  igual(lg.total, r.gastos.total_cop, 'Gastos: total'); lg.por_clase.forEach((x) => igual(x.valor, deClase(x.clase), 'Gastos: ' + x.clase));
  // los gastos que faltan por pagar, de cualquier fecha: los mismos en Gastos que en Por pagar
  const sinPagar = deudas.filter((c) => m.libro.gasto.has(c.id) && n(c.saldo) > 0), faltan = ok('listarGastos', { falta_pagar: true }).gastos;
  debe(faltan.map((x) => x.pago.cxp_id).sort().join() === sinPagar.map((c) => c.id).sort().join() && lg.por_pagar.n === sinPagar.length, `Gastos: faltan por pagar ${sinPagar.length} y salen ${faltan.length} (${lg.por_pagar.n})`);
  igual(lg.por_pagar.total, suma(sinPagar, (c) => n(c.saldo) * (c.moneda === 'USDT' ? m.tasa : 1)), 'Gastos: lo que falta por pagar', sinPagar.length + 1);
  pagar.cuentas.forEach((c) => debe((c.gasto ? c.gasto.categoria_id : '') === (m.libro.gasto.get(c.id) || { categoria: '' }).categoria, `Por pagar: la deuda ${c.id} dice que es gasto de ${c.gasto && c.gasto.categoria}`));
  // Bancos: el saldo corrido de una cuenta llega a su saldo; en pesos, lo que entró de los clientes es el recaudo
  const cta = m.uno(h.cuentas), mc = ok('getMovimientos', { cuenta_id: cta.id }), cuentan = mc.movimientos.filter((x) => x.saldo !== undefined && x.saldo !== null);
  igual(mc.saldo_final, m.libro.saldo(cta.id), 'Movimientos: saldo de ' + cta.nombre); igual(m.libro.inicial[cta.id] + mc.entradas - mc.salidas, mc.saldo_final, 'Movimientos: entradas y salidas de ' + cta.nombre);
  if (cuentan.length) igual(cuentan[0].saldo, mc.saldo_final, 'Movimientos: último saldo de ' + cta.nombre);
  if (h.cuentas.every((c) => dia(c.fecha_saldo) === m.inicio)) {
    igual(ok('getMovimientos', { tipo: 'abono', desde: m.inicio, hasta: hoy }).entradas, entro, 'Movimientos: abonos que entraron');
    igual(ok('getMovimientos', { tipo: 'devolucion_cliente', desde: m.inicio, hasta: hoy }).salidas, devuelto, 'Movimientos: lo que se les devolvió a los clientes');
  }
  // la ficha de un cliente, lo que se le debe a cada proveedor y la consignación
  const cli = m.uno(clientes(h)), ficha = ok('getTercero', { id: cli.id }), suyas = vivas.filter((v) => v.cliente_id === cli.id);
  igual(ficha.saldo - ficha.a_favor, m.libro.debe(cli.id), `Ficha de ${cli.nombre}: debe menos a favor`); igual(ficha.comprado_cop, suma(suyas, 'total_cop'), `Ficha de ${cli.nombre}: compras`); igual(ficha.utilidad, suma(suyas, 'utilidad'), `Ficha de ${cli.nombre}: ganancia`);
  ok('listarTerceros', { con_deuda: true }).filter((t) => t.por_pagar_cuentas).forEach((t) => {
    const las = pagar.cuentas.filter((c) => c.proveedor_id === t.id);
    igual(t.por_pagar_total_cop, suma(las, 'pendiente_cop'), 'Clientes y proveedores: lo que se le debe a ' + t.nombre); debe(t.por_pagar_cuentas === las.length, 'cuántas cuentas se le deben a ' + t.nombre);
  });
  igual(suma(ok('getConsignaciones', {}), 'saldo'), kpi('En consignación'), 'Consignación: por cobrar');
  // Compras: la lista de pedidos, un pedido y un equipo al azar
  const lp = ok('listarPedidos', {}), ped = m.uno(h.pedidos.filter((p) => !nulo(p))), e = m.uno(h.equipos);
  igual(r2(suma(lp, (p) => (p.moneda === 'USDT' ? p.pendiente : 0))), r2(suma(pagar.cuentas.filter((c) => c.concepto === 'mercancia' && c.moneda === 'USDT'), 'pendiente')), 'Pedidos: lo que falta en USDT');
  if (ped) { const p = ok('getPedido', { id: ped.id }); igual(suma(p.equipos, 'costo_total'), suma(p.equipos, (x) => n(eq.get(x.id).costo_total)), 'Pedido ' + p.numero); if (p.pagado <= p.total) igual(p.total, p.pagado + p.pendiente, `Pedido ${p.numero}: pagado más pendiente`); }
  const costo = ok('getEquipo', { id: e.id }).costos.costo_total; // sin saber en cuánto se compró, no hay costo total aunque tenga arreglos
  debe(n(e.costo_cop) > 0 ? costo === n(e.costo_total) : costo === null, `Ficha del equipo ${e.id}: dice que costó ${costo} y son ${e.costo_total}`);
  cruzarCobros(m, h, cartera, ini);
}

/** El último cobro y la promesa de cada cliente, sacados aquí de las anotaciones y de sus abonos: lo mismo dicen Por cobrar, su estado de cuenta e Inicio. Al documento del cliente no le llega nada de eso. */
function cruzarCobros(m, h, cartera, ini) {
  const hoy = m.hoy(), cuantos = { hoy: 0, incumplida: 0 }, una = m.uno(cartera);
  debe(vivos(h.cobros).every((c) => h.terceros.some((t) => t.id === c.tercero_id && si(t.activo))), 'quedó un cobro en una ficha que se unió con otra');
  cartera.forEach((c) => {
    const suyos = vivos(h.cobros).filter((x) => x.tercero_id === c.tercero_id), ult = suyos[suyos.length - 1], p = suyos.filter((x) => !vacio(x.promesa_fecha)).pop();
    let promesa = null;
    if (p) {
      const cuando = dia(p.promesa_fecha), enSuFactura = (a) => (a.origen === 'abono' ? 0 : suma(vivos(h.aplicacion_abonos).filter((x) => x.abono_id === a.id && x.venta_id === a.venta_id), 'monto_cop')); // lo que pagó con una factura nueva y se quedó en ella
      const abonado = suma(vivos(h.abonos).filter((a) => !vacio(a.cuenta_id) && a.tercero_id === c.tercero_id && dia(a.fecha) >= dia(p.fecha) && !m.antesDe[p.id].has(a.id)), (a) => n(a.monto_cop) - enSuFactura(a));
      const deEntonces = c.facturas.some((f) => vacio(f.fecha) || f.fecha <= cuando);
      if (deEntonces && !(abonado > 0 && abonado > n(p.promesa_cop) - 1000)) promesa = { id: p.id, fecha: cuando, cop: vacio(p.promesa_cop) ? '' : n(p.promesa_cop), abonado, estado: cuando < hoy ? 'incumplida' : cuando === hoy ? 'hoy' : 'pendiente' };
      if (promesa && promesa.estado in cuantos) cuantos[promesa.estado]++;
    }
    assert.deepEqual(c.cobro, ult ? { fecha: dia(ult.fecha), dias: Math.round((Date.parse(hoy) - Date.parse(dia(ult.fecha))) / 86400000), como: ult.como, promesa } : null, 'Cobros de ' + c.nombre);
  });
  [['hoy', 'hoy'], ['incumplidas', 'incumplida']].forEach(([filtro, estado]) => {
    const a = ini.alertas.find((x) => x.ruta && x.ruta.params && x.ruta.params.cobro === filtro), son = a ? Number((a.texto.match(/: (\d+) clientes$/) || [0, 1])[1]) : 0;
    debe(son === cuantos[estado], `Inicio dice ${son} con promesa ${estado} y son ${cuantos[estado]}`);
  });
  if (una) {
    assert.deepEqual(m.env.ok('getEstadoCuenta', { cliente_id: una.tercero_id }).cobro, una.cobro, 'Estado de cuenta: cobro de ' + una.nombre);
    debe(!/cobro|promesa|cupo/.test(JSON.stringify(m.env.ok('datosEstadoCuenta', { cliente_id: una.tercero_id }))), 'al documento del cliente le llegaron los cobros o el cupo');
  }
}

// ---------- Foto para comprobar que anular deja todo como estaba ----------

function foto(m, h, op) {
  const o = { cuentas: {}, facturas: {}, clientes: {}, equipos: {}, deudas: {}, pedidos: {}, renglones: {}, gastos: {} }, caja = vivos(h.movimientos_caja), aps = grupos(vivos(h.aplicacion_abonos), 'venta_id');
  h.cuentas.forEach((c) => { o.cuentas[c.id] = [r2(suma(caja.filter((x) => x.cuenta_id === c.id), 'monto')), caja.filter((x) => x.cuenta_id === c.id && !si(x.conciliado)).length].join(); });
  h.ventas.forEach((v) => { const a = aps.get(String(v.id)) || []; o.facturas[v.id] = [v.cliente_id, v.estado, v.saldo, v.utilidad, suma(a, 'utilidad_realizada')].join(); });
  h.terceros.forEach((t) => { o.clientes[t.id] = m.libro.debe(t.id); });
  h.equipos.forEach((e) => { o.equipos[e.id] = [e.estado === 'reparacion' ? 'disponible' : e.estado, e.bodega_id, n(e.costo_total), si(e.costo_estimado)].join(); });
  h.cuentas_por_pagar.forEach((c) => { o.deudas[c.id] = [c.estado, n(c.valor), n(c.saldo)].join(); });
  h.pedidos.forEach((p) => { o.pedidos[p.id] = [p.estado, n(p.total_usdt)].join(); });
  h.pedido_lineas.forEach((l) => { o.renglones[l.id] = [n(l.cantidad), n(l.recibidos), si(l.anulada)].join(); });
  ['operativo', 'financiero', 'personal_socio', 'inversion_local'].forEach((c) => { o.gastos[c] = suma(vivos(h.gastos).filter((g) => g.clase === c), 'valor'); });
  if (op === 'vender') o.equipos = {}; // lo que se vendió de una consignación vuelve al inventario, no a la consignación
  return o;
}

/** Compara solo lo que ya existía antes. */
function mismaFoto(antes, ahora, que) {
  Object.keys(antes).forEach((g) => Object.keys(antes[g]).forEach((k) => debe(String(antes[g][k]) === String(ahora[g][k]), `${que}: ${g} ${k} estaba "${antes[g][k]}" y quedó "${ahora[g][k]}"`)));
}

// ---------- Las operaciones ----------
// Cada una recibe el mundo y las filas de ahora y devuelve null (no hay con qué) o {accion, datos, sesion?, anotar(respuesta, nuevas)}.
// anotar escribe en el libro propio lo que debió pasar y puede devolver {deshacer: {accion, datos, anotar}}.

const activos = (h) => h.terceros.filter((t) => si(t.activo));
const clientes = (h) => activos(h).filter((t) => /cliente/.test(t.tipo));
const proveedores = (h) => activos(h).filter((t) => t.tipo === 'proveedor');
const propias = (h) => h.bodegas.filter((b) => b.tipo === 'propia');
const vendibles = (h) => h.equipos.filter((e) => e.estado === 'disponible' || e.estado === 'reparacion');
const quien = (m) => (m.prob(0.2) ? m.env.asis : m.env.admin);
const cuentaDe = (m, usdt) => (usdt ? m.uno([m.cuentas.wallet, m.cuentas.wallet, m.cuentas.wallet2]) : m.uno([m.cuentas.banco, m.cuentas.banco, m.cuentas.efectivo, m.cuentas.nequi]));

/** Precio de venta: alrededor del costo, a veces por debajo. */
function precioDe(m, e) { const c = n(e.costo_cop) > 0 ? n(e.costo_total) : m.ent(1000000, 4000000); return Math.max(Math.round(c * (0.96 + m.az() * 0.24) / 1000) * 1000 + (m.prob(0.2) ? m.ent(1, 999) : 0), 50000); }

/** Pagos de una venta que suman `total` pesos (o una parte): en pesos, en USDT o mezclados, en cualquier orden. */
function pagosPor(m, total) {
  const l = [], usdt = (cop) => { const tasa = m.tasaCerca(); return { medio_id: cuentaDe(m, true), monto: Math.max(r2(cop / tasa), 0.01), tasa }; };
  if (total <= 0) return l;
  const forma = m.az();
  if (forma < 0.5) l.push({ medio_id: cuentaDe(m, false), monto: total });
  else if (forma < 0.7) l.push(usdt(total));
  else { const a = Math.max(Math.round(total * (0.2 + m.az() * 0.6)), 1); if (total - a > 0) { l.push({ medio_id: cuentaDe(m, false), monto: a }, usdt(total - a)); if (m.prob(0.5)) l.reverse(); } else l.push({ medio_id: cuentaDe(m, false), monto: total }); }
  return l;
}

/** Anota los abonos que nacieron con lo que se pidió. El valor en pesos de un pago en USDT puede cuadrarse por menos de $1.000. */
function anotarAbonos(m, fecha, pedidos, nuevas, cliente, factura, suyo) {
  const L = m.libro, libres = nuevas.filter((a) => !vacio(a.cuenta_id)), ids = [];
  debe(libres.length === pedidos.length, `se pidieron ${pedidos.length} pagos y se guardaron ${libres.length}`);
  pedidos.forEach((p) => {
    const i = libres.findIndex((a) => a.cuenta_id === p.medio_id && n(a.monto_moneda) === p.monto && (!p.tasa || n(a.tasa_dia) === p.tasa));
    debe(i >= 0, `no quedó guardado el pago de ${p.monto} en ${p.medio_id}`);
    const a = libres.splice(i, 1)[0], cop = p.tasa ? Math.round(p.monto * p.tasa) : p.monto;
    igual(a.monto_cop, cop, 'valor en pesos del abono ' + a.id, p.tasa ? 999.5 : 0);
    L.entra('abono:' + a.id, fecha, p.medio_id, p.monto);
    L.deuda.set('abono:' + a.id, [cliente, -n(a.monto_cop)]);
    if (factura) L.de(factura)[suyo ? 'suyos' : 'dirigidos'].push(a.id);
    ids.push(a.id);
  });
  return ids;
}
const borrarAbono = (m, id) => { m.libro.caja.delete('abono:' + id); m.libro.deuda.delete('abono:' + id); };
const anularDevolucion = (m, id) => ({ accion: 'anularDevolucion', datos: { id, motivo: 'prueba' }, anotar: () => { m.libro.caja.delete('devolucion:' + id); m.libro.deuda.delete('devolucion:' + id); } });
const anularFactura = (m, f, conPagos) => ({ accion: 'anularVenta', datos: { id: f, motivo: 'prueba', anular_pagos: conPagos }, anotar: () => { m.libro.deuda.delete('factura:' + f); if (conPagos) m.libro.de(f).suyos.splice(0).forEach((id) => borrarAbono(m, id)); } });

/** Pago a un proveedor: lo que sale de la cuenta según la moneda de la deuda y la de la cuenta. */
function pagoDe(m, moneda, falta) {
  const cuenta = cuentaDe(m, moneda === 'USDT' ? m.prob(0.7) : m.prob(0.15)), parte = m.prob(0.5) ? 1 : 0.1 + m.az() * 0.8, monto = moneda === 'USDT' ? Math.max(r2(falta * parte), 0.01) : Math.max(Math.round(falta * parte), 1000);
  return { cuenta_id: cuenta, monto: Math.min(monto, falta), tasa: moneda === 'USDT' || m.esUsdt(cuenta) ? m.tasaCerca() : undefined };
}
function anotarPago(m, fecha, p, moneda, nuevas) {
  const fila = nuevas.find((x) => x.cuenta_id === p.cuenta_id && n(x.monto) === p.monto);
  debe(fila, 'no quedó guardado el pago al proveedor');
  m.libro.sale('pago:' + fila.id, fecha, p.cuenta_id, moneda === 'USDT' ? (m.esUsdt(p.cuenta_id) ? p.monto : Math.round(p.monto * p.tasa)) : m.esUsdt(p.cuenta_id) ? r2(p.monto / p.tasa) : p.monto);
  return fila.id;
}
const anularPago = (m, id) => ({ accion: 'anularPagoProveedor', datos: { id, motivo: 'prueba' }, anotar: () => m.libro.caja.delete('pago:' + id) });
const deudasAbiertas = (h) => vivos(h.cuentas_por_pagar).filter((c) => n(c.saldo) > 0);
/** Si la deuda era un gasto, deja de serlo con ella. */
const anularDeuda = (m, id) => ({ accion: 'anularPorPagar', datos: { id, motivo: 'prueba' }, anotar: () => { m.libro.gasto.delete(id); } });
const categoriaActiva = (m, h) => m.uno(h.categorias_gasto.filter((c) => si(c.activa))).id;

/** El flete puesto a mano pasa a ser costo de compra cuando llega el primer flete de verdad. */
function fletePasaACompra(m, ids, h) {
  ids.forEach((id) => { const e = h.equipos.find((x) => x.id === id), c = m.libro.costo.get(id); if (vacio(e.pedido_linea_id) && !vivos(h.cuentas_por_pagar).some((d) => String(d.equipos_ids || '').split(',').includes(id))) { c.compra += c.flete; c.flete = 0; } });
}

const OPS = {
  // ---- compras
  pedido(m, h) {
    const moneda = m.prob(0.75) ? 'USDT' : 'COP', prod = ['PR-000001', 'PR-000002', 'PR-000003'], prov = m.uno(proveedores(h));
    const lineas = m.varios(prod, 2).map((p) => ({ producto_id: p, cantidad: m.ent(1, 3), valor_unit: moneda === 'USDT' ? m.ent(200, 900) + (m.prob(0.3) ? 0.55 : 0) : m.ent(700, 3500) * 1000 })), total = r2(suma(lineas, (l) => l.cantidad * l.valor_unit));
    const datos = { proveedor_id: prov.id, moneda, fecha: m.fecha(), lineas }, pagos = [];
    if (lineas[0].cantidad === 1) datos.fecha_estimada = m.hoy(); // sin gastar un número al azar: así las semillas siguen contando la misma historia
    if (m.prob(0.4)) { datos.pago = pagoDe(m, moneda, total); pagos.push([datos.pago, moneda]); }
    if (m.prob(0.3)) {
      datos.flete = { valor: m.ent(10, 80), moneda: 'USDT' };
      if (m.prob(0.5)) { datos.flete.pago = { cuenta_id: cuentaDe(m, m.prob(0.7)), tasa: m.tasaCerca() }; pagos.push([Object.assign({ monto: datos.flete.valor }, datos.flete.pago), 'USDT']); }
    }
    return { accion: 'guardarPedido', datos, anotar: (r, nuevas) => {
      const filas = nuevas('pagos_proveedor'), ids = pagos.map(([p, mon]) => anotarPago(m, datos.fecha, p, mon, filas));
      return { deshacer: { accion: 'anularPedido', datos: { id: r.id, motivo: 'prueba', anular_pagos: true }, anotar: () => ids.forEach((id) => m.libro.caja.delete('pago:' + id)) } };
    } };
  },
  editarPedido(m, h) {
    const p = m.uno(h.pedidos.filter((x) => !nulo(x))); if (!p) return null;
    const otra = m.prob(0.1), moneda = otra ? (p.moneda === 'COP' ? 'USDT' : 'COP') : p.moneda, valor = () => (moneda === 'COP' ? m.ent(700, 3500) * 1000 : m.ent(200, 900) + (m.prob(0.3) ? 0.35 : 0)), datos = { id: p.id };
    datos.lineas = h.pedido_lineas.filter((l) => l.pedido_id === p.id && !si(l.anulada)).map((l) => ({ id: l.id, producto_id: l.producto_id, cantidad: Math.max(n(l.cantidad) + m.ent(-1, 1), n(l.recibidos), 1), valor_unit: m.prob(0.5) || otra ? valor() : n(l.valor_unit_usdt), llego: n(l.recibidos) }));
    if (m.prob(0.25)) datos.lineas = datos.lineas.filter((l, i) => l.llego || i > 0);
    if (m.prob(0.25) || !datos.lineas.length) datos.lineas.push({ producto_id: 'PR-000002', cantidad: m.ent(1, 2), valor_unit: valor() });
    datos.lineas.forEach((l) => delete l.llego);
    if (otra) datos.moneda = moneda;
    if (m.prob(0.2)) datos.proveedor_id = m.uno(proveedores(h)).id;
    if (m.prob(0.2)) datos.fecha = m.fecha();
    return { accion: 'guardarPedido', datos };
  },
  /** Prefiere los que ya se pagaron más de lo que llegó: ahí queda plata pagada de más. */
  cerrarPedido(m, h) {
    const l = h.pedidos.filter((x) => x.estado === 'recibido parcial'), llego = (p) => suma(h.pedido_lineas.filter((x) => x.pedido_id === p.id && !si(x.anulada)), (x) => n(x.recibidos) * n(x.valor_unit_usdt));
    const p = m.uno(l.filter((x) => vivos(h.cuentas_por_pagar).some((c) => c.pedido_id === x.id && c.concepto === 'mercancia' && n(c.valor) - n(c.saldo) > llego(x)))) || m.uno(l);
    return p && { accion: 'cerrarPedido', datos: { id: p.id } };
  },
  anularPedido(m, h) {
    const p = m.uno(h.pedidos.filter((x) => x.estado === 'abierto')); if (!p) return null;
    const pagos = vivos(h.pagos_proveedor).filter((x) => x.pedido_id === p.id).map((x) => x.id);
    return { accion: 'anularPedido', datos: { id: p.id, motivo: 'prueba' }, anotar: () => { pagos.forEach((id) => m.libro.caja.delete('pago:' + id)); } };
  },
  flete(m, h) {
    const alPedido = m.prob(0.65), p = alPedido ? m.uno(h.pedidos.filter((x) => !nulo(x))) : null, ids = alPedido ? [] : m.varios(h.equipos.filter((e) => e.estado !== 'anulado' && n(e.costo_cop) > 0), 3).map((e) => e.id), moneda = m.prob(0.75) ? 'USDT' : 'COP';
    if (alPedido && !p) return null;
    const valor = moneda === 'USDT' ? m.ent(8, 90) + (m.prob(0.3) ? 0.25 : 0) : m.ent(20, 300) * 1000, datos = Object.assign({ concepto: m.uno(['flete', 'flete', 'aduana']), valor, moneda, fecha: m.fecha() }, alPedido ? { pedido_id: p.id } : { equipos_ids: ids }), paga = m.prob(0.35) ? pagoDe(m, moneda, valor) : null;
    if (paga) datos.pago = paga;
    return { accion: 'registrarFlete', datos, anotar: (r, nuevas) => {
      fletePasaACompra(m, ids, h);
      if (paga) { anotarPago(m, datos.fecha, paga, moneda, nuevas('pagos_proveedor')); return null; }
      return { deshacer: { accion: 'anularPorPagar', datos: { id: r.id, motivo: 'prueba' } } };
    } };
  },
  /** Una deuda sin pedido: un saldo de antes o, si se dice, un gasto. */
  otraDeuda(m, h) {
    const moneda = m.prob(0.5) ? 'USDT' : 'COP', gasto = m.prob(0.4), datos = { concepto: 'arriendo', proveedor_id: m.uno(proveedores(h)).id, moneda, valor: moneda === 'USDT' ? m.ent(20, 300) : m.ent(50, 900) * 1000, fecha: m.fecha() };
    if (gasto) Object.assign(datos, { es_gasto: true, categoria_id: categoriaActiva(m, h) });
    return { accion: 'guardarPorPagar', datos, anotar: (r) => { if (gasto) m.libro.gasto.set(r.id, { fecha: datos.fecha, concepto: datos.concepto, categoria: datos.categoria_id }); return { deshacer: anularDeuda(m, r.id) }; } };
  },
  editarDeuda(m, h) {
    const c = m.uno(vivos(h.cuentas_por_pagar)); if (!c) return null; // también las que nacen en otra parte: allá se corrigen, aquí no se puede
    const datos = { id: c.id, valor: c.moneda === 'USDT' ? r2(n(c.valor) + m.ent(1, 20)) : n(c.valor) + m.ent(1, 40) * 1000 }, L = m.libro, era = L.gasto.get(c.id), suelta = vaAlGasto(h, c);
    if (m.prob(0.4)) { datos.es_gasto = m.prob(0.7); if (datos.es_gasto && (!era || m.prob(0.5))) datos.categoria_id = categoriaActiva(m, h); }
    if (suelta && m.prob(0.3)) datos.fecha = m.fecha();
    if (suelta && m.prob(0.3)) datos.concepto = 'deuda ' + m.ent(1, 99);
    return { accion: 'guardarPorPagar', datos, anotar: () => {
      debe(suelta || !datos.es_gasto, `la deuda ${c.id} va al costo y se dejó marcar como gasto`);
      if (datos.es_gasto === undefined ? era : datos.es_gasto) L.gasto.set(c.id, { fecha: datos.fecha || dia(c.fecha), concepto: datos.concepto || c.concepto, categoria: datos.categoria_id || era.categoria }); else L.gasto.delete(c.id);
    } };
  },
  anularDeuda(m, h) { const c = m.uno(vivos(h.cuentas_por_pagar)); return c && anularDeuda(m, c.id); },
  pagarProveedor(m, h) {
    const c = m.uno(deudasAbiertas(h)); if (!c) return null;
    const p = pagoDe(m, c.moneda, n(c.saldo)), fecha = m.fecha();
    return { accion: 'pagarProveedor', datos: Object.assign({ cxp_id: c.id, fecha }, p), anotar: (r, nuevas) => ({ deshacer: anularPago(m, anotarPago(m, fecha, p, c.moneda, nuevas('pagos_proveedor'))) }) };
  },
  anularPagoProveedor(m, h) { const p = m.uno(vivos(h.pagos_proveedor)); return p && anularPago(m, p.id); },
  /** Lo pagado de más (un pedido que se cerró con menos): se cruza con otra deuda del proveedor, que no mueve la caja, o lo devuelven a una cuenta. */
  usarSobrante(m, h) {
    const pagos = grupos(vivos(h.pagos_proveedor), 'cxp_id'), sobra = (c) => r2(suma(pagos.get(String(c.id)) || [], 'monto') - n(c.valor)), c = m.uno(vivos(h.cuentas_por_pagar).filter((x) => sobra(x) > 0)); if (!c) return null;
    const usdt = c.moneda === 'USDT', otra = m.prob(0.6) && m.uno(deudasAbiertas(h).filter((x) => x.id !== c.id && x.proveedor_id === c.proveedor_id && x.moneda === c.moneda)), tope = otra ? Math.min(sobra(c), n(otra.saldo)) : sobra(c);
    const fecha = m.fecha(), monto = m.prob(0.5) ? tope : usdt ? Math.max(r2(tope * 0.4), 0.01) : Math.max(Math.round(tope * 0.4), 1), datos = { cxp_id: c.id, monto, fecha };
    if (otra) return { accion: 'usarSobrante', datos: Object.assign(datos, { a_cxp_id: otra.id }), anotar: (r, nuevas) => ({ deshacer: { accion: 'anularPagoProveedor', datos: { id: nuevas('pagos_proveedor')[0].id, motivo: 'prueba' } } }) };
    datos.cuenta_id = cuentaDe(m, m.prob(usdt ? 0.6 : 0.15));
    const aUsdt = m.esUsdt(datos.cuenta_id);
    if (aUsdt !== usdt) datos.tasa = m.tasaCerca();
    return { accion: 'usarSobrante', datos, anotar: (r, nuevas) => {
      const id = nuevas('pagos_proveedor')[0].id;
      m.libro.entra('pago:' + id, fecha, datos.cuenta_id, aUsdt === usdt ? monto : usdt ? Math.round(monto * datos.tasa) : r2(monto / datos.tasa));
      return { deshacer: anularPago(m, id) };
    } };
  },
  // ---- equipos
  recibirDePedido(m, h) {
    const abiertos = porId(h.pedidos.filter((p) => p.estado === 'abierto' || p.estado === 'recibido parcial')), l = m.uno(h.pedido_lineas.filter((x) => abiertos.has(x.pedido_id) && !si(x.anulada) && n(x.recibidos) < n(x.cantidad))); if (!l) return null;
    const cuantos = m.ent(1, n(l.cantidad) - n(l.recibidos));
    return { accion: 'recibirLote', sesion: quien(m), datos: { pedido_linea_id: l.id, procedencia: 'nuevo', bodega_id: m.uno(propias(h)).id, unidades: Array.from({ length: cuantos }, () => ({ imei: String(360000000000000 + ++m.imei) })) } };
  },
  recibir(m, h) {
    const admin = m.prob(0.8), costo = !admin ? {} : m.prob(0.4) ? { costo_usdt: m.ent(200, 900), tasa: m.tasaCerca() } : m.prob(0.8) ? { costo_cop: m.ent(700, 3500) * 1000 } : {}, cop = costo.costo_usdt ? Math.round(costo.costo_usdt * costo.tasa) : costo.costo_cop || 0;
    return { accion: 'recibirLote', sesion: admin ? m.env.admin : m.env.asis, datos: Object.assign({ producto_texto: m.uno(['IPHONE 17 256GB NEGRO', 'IPAD AIR 128GB AZUL']), procedencia: 'usado', bodega_id: m.uno(propias(h)).id, unidades: Array.from({ length: m.ent(1, 2) }, () => ({ imei: String(360000000000000 + ++m.imei) })) }, costo),
      anotar: (r, nuevas) => { nuevas('equipos').forEach((e) => m.libro.costo.set(e.id, { compra: cop, flete: 0 })); } };
  },
  costo(m, h) {
    const eqs = m.varios(h.equipos.filter((e) => e.estado !== 'anulado' && vacio(e.pedido_linea_id)), 2); if (!eqs.length) return null;
    const usdt = m.prob(0.4), datos = Object.assign({ ids: eqs.map((e) => e.id) }, usdt ? { costo_usdt: m.ent(200, 900), tasa: m.tasaCerca() } : { costo_cop: m.ent(700, 3500) * 1000 }), cop = usdt ? Math.round(datos.costo_usdt * datos.tasa) : datos.costo_cop;
    if (m.prob(0.3)) datos.flete_cop = m.ent(0, 90) * 1000;
    return { accion: 'guardarCosto', datos, anotar: () => { eqs.forEach((e) => { const c = m.libro.costo.get(e.id); c.compra = cop; if (datos.flete_cop !== undefined && !vivos(h.cuentas_por_pagar).some((d) => String(d.equipos_ids || '').split(',').includes(e.id))) c.flete = datos.flete_cop; }); } };
  },
  vincular(m, h) {
    const abiertos = porId(h.pedidos.filter((p) => p.estado === 'abierto' || p.estado === 'recibido parcial')), l = m.uno(h.pedido_lineas.filter((x) => abiertos.has(x.pedido_id) && !si(x.anulada) && n(x.recibidos) < n(x.cantidad))), e = m.uno(h.equipos.filter((x) => x.estado !== 'anulado' && vacio(x.pedido_linea_id)));
    return l && e && { accion: 'vincularEquipos', datos: { pedido_linea_id: l.id, equipos_ids: [e.id] }, anotar: () => { m.costaba.set(e.id, Object.assign({}, m.libro.costo.get(e.id))); } };
  },
  desvincular(m, h) { const l = h.equipos.filter((x) => x.estado !== 'anulado' && !vacio(x.pedido_linea_id)), e = (m.prob(0.4) && m.uno(l.filter((x) => x.estado === 'baja'))) || m.uno(l); return e && { accion: 'desvincularEquipos', datos: { equipos_ids: [e.id] }, anotar: () => { m.libro.costo.set(e.id, m.costaba.get(e.id) || { compra: 0, flete: 0 }); m.costaba.delete(e.id); } }; }, // recupera lo que costaba antes de vincularlo; si entró con el pedido, queda sin costo
  arreglo(m, h) {
    const e = m.uno(h.equipos.filter((x) => x.estado !== 'anulado')), forma = m.az(), valor = m.ent(30, 400) * 1000, datos = { equipo_id: e.id, descripcion: 'cambio de pantalla', fecha: m.fecha(), valor_cop: valor };
    let cuenta = '';
    if (forma < 0.4) { cuenta = datos.cuenta_id = cuentaDe(m, m.prob(0.2)); if (m.esUsdt(cuenta)) datos.tasa = m.tasaCerca(); } else if (forma < 0.7) { datos.por_pagar = true; datos.proveedor_id = m.uno(proveedores(h)).id; } else if (forma > 0.9) delete datos.valor_cop;
    return { accion: 'guardarReparacion', datos, anotar: (r, nuevas) => {
      const id = nuevas('reparaciones')[0].id;
      if (cuenta) m.libro.sale('arreglo:' + id, datos.fecha, cuenta, m.esUsdt(cuenta) ? r2(valor / datos.tasa) : valor);
      return { deshacer: { accion: 'anularReparacion', datos: { id, motivo: 'prueba' }, anotar: () => m.libro.caja.delete('arreglo:' + id) } };
    } };
  },
  editarArreglo(m, h) {
    const r = m.uno(vivos(h.reparaciones)); if (!r) return null;
    const valor = m.ent(30, 400) * 1000, datos = { id: r.id, valor_cop: valor, por_pagar: false, cuenta_id: cuentaDe(m, false) };
    return { accion: 'guardarReparacion', datos, anotar: () => { m.libro.sale('arreglo:' + r.id, dia(r.fecha), datos.cuenta_id, valor); } };
  },
  anularArreglo(m, h) { const r = m.uno(vivos(h.reparaciones)); return r && { accion: 'anularReparacion', datos: { id: r.id, motivo: 'prueba' }, anotar: () => { m.libro.caja.delete('arreglo:' + r.id); } }; },
  estado(m, h) {
    const estado = m.uno(['baja', 'reparacion', 'disponible']), eqs = m.varios(h.equipos.filter((e) => ['disponible', 'reparacion', 'baja'].includes(e.estado) && e.estado !== estado && !(e.estado === 'baja' && estado !== 'disponible')), 2); if (!eqs.length) return null;
    return { accion: 'cambiarEstadoEquipos', datos: { ids: eqs.map((e) => e.id), estado, motivo: 'prueba' }, anotar: () => (estado === 'baja' ? { deshacer: { accion: 'cambiarEstadoEquipos', datos: { ids: eqs.map((e) => e.id), estado: 'disponible' } } } : null) };
  },
  trasladar(m, h) { const es = m.varios(vendibles(h), 3); return es.length ? { accion: 'trasladarEquipos', sesion: quien(m), datos: { imeis: es.map((e) => e.imei), bodega_destino: m.uno(propias(h)).id } } : null; },
  /** Contar una bodega. Muchas veces se empieza y se termina después de otras operaciones: lo que cambió en el camino no puede salir como faltante ni como sobrante. */
  contar(m, h) {
    const esta = (e, b) => e.bodega_id === b && (e.estado === 'disponible' || e.estado === 'consignado');
    let c = m.contando;
    if (!c || !h.bodegas.some((b) => b.id === c.bodega_id && si(b.activa))) {
      const b = m.uno(h.bodegas.filter((x) => si(x.activa) && h.equipos.some((e) => esta(e, x.id)))); if (!b) return null;
      c = m.contando = { bodega_id: b.id, estaban: h.equipos.filter((e) => esta(e, b.id)).map((e) => e.id), inicio: m.env.ctx.ahoraISO_() + ':' + String(m.ent(10, 59)) };
      if (m.prob(0.6)) return null;
    }
    const b = c.bodega_id, estaba = new Set(c.estaban), leidos = h.equipos.filter((e) => e.estado !== 'anulado' && (esta(e, b) ? m.prob(0.85) : m.prob(estaba.has(e.id) ? 0.4 : 0.06))), ajeno = m.prob(0.3) ? ['3599999999' + m.ent(10000, 99999)] : [];
    const entro = new Set(m.env.filas('movimientos_inventario').filter((x) => x.bodega_destino === b && x.fecha >= c.inicio.slice(0, 16)).map((x) => x.equipo_id)), leido = new Set(leidos.map((e) => e.id));
    const deben = h.equipos.filter((e) => esta(e, b)), noLeidos = deben.filter((e) => !leido.has(e.id)), llegaron = noLeidos.filter((e) => !estaba.has(e.id) && entro.has(e.id)), faltan = noLeidos.filter((e) => !llegaron.includes(e));
    const fuera = leidos.filter((e) => !esta(e, b)), sobran = fuera.filter((e) => !estaba.has(e.id)), cambiaron = h.equipos.filter((e) => estaba.has(e.id) && !esta(e, b)).concat(llegaron), clave = (l, k) => l.map((x) => x[k || 'id']).sort().join();
    const codigos = leidos.flatMap((e) => (m.prob(0.1) ? [e.imei, e.imei] : [e.imei])).concat(ajeno);
    return { accion: 'guardarConteo', sesion: quien(m), datos: Object.assign({ codigos }, c), anotar: (r) => {
      const sinConteos = (t) => JSON.stringify(JSON.parse(t).filter((_, i) => TABLAS[i] !== 'conteos'));
      debe(sinConteos(huella(m)) === sinConteos(m.antes), 'contar cambió algo más que el conteo');
      debe(r.habia === deben.length - llegaron.length && r.contados === leidos.length + ajeno.length, `el conteo dice que debía haber ${r.habia} y se contaron ${r.contados}; eran ${deben.length - llegaron.length} y ${leidos.length + ajeno.length}`);
      debe(clave(r.faltantes) === clave(faltan), `faltantes del conteo: ${clave(r.faltantes)} y eran ${clave(faltan)}`);
      debe(clave(r.sobrantes, 'imei') === clave(sobran.map((e) => ({ imei: e.imei })).concat(ajeno.map((x) => ({ imei: x }))), 'imei'), `sobrantes del conteo: ${clave(r.sobrantes, 'imei')}`);
      debe(clave(r.cambios) === clave(cambiaron), `cambios del conteo: ${clave(r.cambios)} y eran ${clave(cambiaron)}`);
      m.contando = null;
      return { deshacer: { accion: 'anularConteo', datos: { id: r.id, motivo: 'prueba' } } };
    } };
  },
  // ---- ventas
  venta(m, h) {
    const eqs = m.varios(vendibles(h), 3); if (!eqs.length) return null;
    const cli = m.uno(clientes(h)), contado = m.prob(0.4), lineas = eqs.map((e) => ({ equipo_id: e.id, precio_cop: precioDe(m, e) })), total = suma(lineas, 'precio_cop'), aFavor = Math.max(-m.libro.debe(cli.id), 0), usa = contado && aFavor > 0 && m.prob(0.6);
    const falta = Math.max(total - (usa ? aFavor : 0), 0), parte = contado ? (m.prob(0.85) ? 1 : 1.2) : m.uno([0, 0, 0.3, 0.6, 1, 1.3]);
    const datos = { cliente_id: cli.id, tipo: contado ? 'contado' : 'credito', fecha: m.fecha(), lineas, pagos: pagosPor(m, Math.round(falta * parte)) }, admin = m.prob(0.8);
    if (usa) datos.usar_a_favor = true;
    if (admin && m.prob(0.3)) { datos.margen_tipo = m.uno(['pct', 'cop']); datos.margen_valor = datos.margen_tipo === 'pct' ? m.ent(1, 15) : m.ent(20, 200) * 1000; }
    return { accion: 'crearVenta', sesion: admin ? m.env.admin : m.env.asis, datos, anotar: (r, nuevas) => {
      m.libro.deuda.set('factura:' + r.id, [cli.id, total]);
      anotarAbonos(m, datos.fecha, datos.pagos, nuevas('abonos'), cli.id, r.id, true);
      revisarCupo(m, r.id, admin);
      return { deshacer: anularFactura(m, r.id, true) };
    } };
  },
  editarFactura(m, h) {
    const v = m.uno(vivos(h.ventas)); if (!v) return null;
    const suyas = h.venta_lineas.filter((l) => l.venta_id === v.id && !si(l.devuelta)), datos = { id: v.id }, L = m.libro, clave = 'factura:' + v.id;
    const era = v.tipo;
    let vale = L.deuda.get(clave)[1], nuevo = null;
    if (m.prob(0.45)) {
      if (suyas.length) { datos.lineas = m.varios(suyas, 2).map((l) => ({ id: l.id, precio_cop: precioDe(m, h.equipos.find((e) => e.id === l.equipo_id)) })); datos.lineas.forEach((x) => { vale += x.precio_cop - n(suyas.find((l) => l.id === x.id).precio_cop); }); }
      else { const t = Math.max(vale + m.ent(-3, 8) * 100000, 100000); if (t !== n(v.total_cop)) { datos.total_cop = t; vale = t; } }
    }
    if (m.prob(0.3)) datos.fecha = m.fecha();
    if (m.prob(0.2)) { datos.tipo = 'credito'; datos.observacion = 'nota ' + m.ent(1, 99); }
    if (m.prob(0.25)) { nuevo = m.uno(clientes(h).filter((t) => t.id !== v.cliente_id)); datos.cliente_id = nuevo.id; }
    if (Object.keys(datos).length === 1) datos.observacion = 'solo una nota';
    return { accion: 'editarVenta', datos, anotar: () => {
      const de = L.de(v.id), dueno = nuevo ? nuevo.id : v.cliente_id, mover = (k) => { if (L.deuda.has(k)) L.deuda.set(k, [dueno, L.deuda.get(k)[1]]); };
      L.deuda.set(clave, [dueno, vale]);
      // Con la factura se van los pagos que se hicieron con ella o para ella. El que se cargó del cuaderno, solo si nunca ha pagado otra.
      if (nuevo) de.suyos.concat(de.dirigidos).filter((id) => id !== 'AB-000001' || h.aplicacion_abonos.every((a) => a.abono_id !== id || a.venta_id === v.id || vacio(a.venta_id))).map((id) => 'abono:' + id).concat('previo:' + v.id).forEach(mover);
      if (datos.fecha) de.suyos.filter((id) => L.caja.has('abono:' + id)).forEach((id) => { L.caja.get('abono:' + id).fecha = datos.fecha; }); // lo que pagó con la factura cambia de día con ella
      if (datos.tipo && era !== 'credito') revisarCupo(m, v.id, true);
    } };
  },
  devolver(m, h) {
    const vivas = porId(vivos(h.ventas)), l = m.uno(h.venta_lineas.filter((x) => vivas.has(x.venta_id) && !si(x.devuelta))); if (!l) return null;
    const ultima = h.venta_lineas.filter((x) => x.venta_id === l.venta_id && !si(x.devuelta)).length === 1;
    return { accion: 'devolverEquipoVenta', datos: { venta_id: l.venta_id, linea_id: l.id, motivo: 'prueba' }, anotar: () => { const k = 'factura:' + l.venta_id, d = m.libro.deuda.get(k); if (ultima) m.libro.deuda.delete(k); else m.libro.deuda.set(k, [d[0], d[1] - n(l.precio_cop)]); } };
  },
  anularFactura(m, h) { const v = m.uno(vivos(h.ventas)); return v && anularFactura(m, v.id, m.prob(0.5)); },
  abono(m, h) {
    const cli = m.uno(clientes(h)), abiertas = vivos(h.ventas).filter((v) => v.cliente_id === cli.id && n(v.saldo) > 0), debe = suma(abiertas, 'saldo'), elegida = m.prob(0.4) ? m.uno(abiertas) : null;
    const cop = debe ? Math.max(Math.round((elegida && m.prob(0.6) ? n(elegida.saldo) : debe) * m.uno([0.2, 0.5, 1, 1, 1.3])), 1000) : m.ent(1, 20) * 50000, usdt = m.prob(0.35), tasa = usdt ? m.tasaCerca() : undefined;
    const p = { medio_id: cuentaDe(m, usdt), monto: usdt ? Math.max(r2(cop / tasa), 0.01) : cop, tasa }, datos = Object.assign({ cliente_id: cli.id, fecha: m.fecha() }, p);
    if (elegida) datos.venta_id = elegida.id;
    if (m.prob(0.5)) datos.revisar = true;
    return { accion: 'registrarAbono', sesion: quien(m), datos, anotar: (r, nuevas) => {
      const id = anotarAbonos(m, datos.fecha, [p], nuevas('abonos'), cli.id, elegida && elegida.id, false)[0];
      return { deshacer: { accion: 'anularAbono', datos: { id, motivo: 'prueba' }, anotar: () => borrarAbono(m, id) } };
    } };
  },
  anularAbono(m, h) {
    const a = m.uno(vivos(h.abonos)); if (!a) return null; // también los de la carga inicial y los que nacieron al cuadrar una factura vieja
    return { accion: 'anularAbono', datos: { id: a.id, motivo: 'prueba' }, anotar: () => { borrarAbono(m, a.id); if (a.nota === 'pagado antes de esta app') m.libro.deuda.delete('previo:' + a.venta_id); } };
  },
  /** Devolverle a un cliente lo que tiene a favor, todo o una parte. En USDT, si por la tasa sobran o faltan menos de $1.000, se cuadra. */
  devolverAFavor(m, h) {
    const cli = m.uno(clientes(h).filter((t) => m.libro.debe(t.id) < 0)); if (!cli) return null;
    const favor = -m.libro.debe(cli.id), cop = m.prob(0.5) ? favor : Math.max(Math.round(favor * m.uno([0.2, 0.5, 0.9, 1.2])), 1), usdt = m.prob(0.35), cuenta_id = cuentaDe(m, usdt), tasa = usdt ? m.tasaCerca() : undefined;
    const datos = { cliente_id: cli.id, cuenta_id, monto: usdt ? Math.max(r2(cop / tasa), 0.01) : cop, tasa, fecha: m.prob(0.8) ? m.hoy() : m.fecha() }, bruto = usdt ? Math.round(datos.monto * tasa) : cop, vale = usdt && Math.abs(bruto - favor) < 1000 ? favor : bruto;
    return { accion: 'devolverAFavor', datos, anotar: (r) => {
      debe(vale <= favor, `se le devolvieron ${vale} a ${cli.nombre} y solo tenía ${favor} a favor`);
      igual(r.monto_cop, vale, 'valor en pesos de la devolución'); igual(r.a_favor_cliente, favor - vale, 'lo que le queda a favor');
      m.libro.sale('devolucion:' + r.id, datos.fecha, cuenta_id, datos.monto); m.libro.deuda.set('devolucion:' + r.id, [cli.id, vale]);
      return { deshacer: anularDevolucion(m, r.id) };
    } };
  },
  anularDevolucion(m, h) { const d = m.uno(vivos(h.devoluciones)); return d && anularDevolucion(m, d.id); },
  // ---- consignación
  entregar(m, h) {
    const eqs = m.varios(h.equipos.filter((e) => e.estado === 'disponible'), 2); if (!eqs.length) return null;
    return { accion: 'entregarConsignacion', sesion: quien(m), datos: { cliente_id: m.uno(clientes(h)).id, fecha: m.fecha(), equipos: eqs.map((e) => ({ equipo_id: e.id, precio_pactado: precioDe(m, e) })) },
      anotar: (r, nuevas) => ({ deshacer: { accion: 'devolverConsignacion', datos: { ids: nuevas('consignaciones').map((c) => c.id) } } }) };
  },
  vender(m, h) {
    const una = m.uno(h.consignaciones.filter((c) => c.estado === 'en_consignacion')); if (!una) return null;
    const cs = m.varios(h.consignaciones.filter((c) => c.estado === 'en_consignacion' && c.tercero_id === una.tercero_id), 2), contado = m.prob(0.5), precios = {};
    if (m.prob(0.3)) precios[cs[0].id] = n(cs[0].precio_pactado) + m.ent(1, 20) * 10000;
    const total = suma(cs, (c) => precios[c.id] || n(c.precio_pactado)), previo = suma(cs, 'abonado_migrado'), falta = Math.max(total - previo, 0);
    const datos = { ids: cs.map((c) => c.id), tipo: contado ? 'contado' : 'credito', precios, pagos: pagosPor(m, Math.round(falta * (contado ? 1 : m.uno([0, 0.5, 1.2])))) }, sesion = quien(m);
    return { accion: 'venderConsignacion', sesion, datos, anotar: (r, nuevas) => {
      const L = m.libro, abonos = nuevas('abonos'), antes = abonos.find((a) => vacio(a.cuenta_id) && a.venta_id === r.id && a.nota === 'pagado antes de esta app');
      L.deuda.set('factura:' + r.id, [una.tercero_id, total]);
      debe(!!antes === previo > 0 && (!antes || n(antes.monto_cop) === previo), 'lo que ya había pagado por la consignación no quedó en su factura');
      if (antes) { L.deuda.set('abono:' + antes.id, [una.tercero_id, -previo]); L.de(r.id).dirigidos.push(antes.id); }
      anotarAbonos(m, m.hoy(), datos.pagos, abonos.filter((a) => a !== antes), una.tercero_id, r.id, true);
      revisarCupo(m, r.id, sesion === m.env.admin);
      return previo ? null : { deshacer: anularFactura(m, r.id, true) };
    } };
  },
  devolverConsignacion(m, h) {
    const una = m.uno(h.consignaciones.filter((c) => c.estado === 'en_consignacion')); if (!una) return null;
    const cs = m.varios(h.consignaciones.filter((c) => c.estado === 'en_consignacion' && c.tercero_id === una.tercero_id), 2), previo = suma(cs, 'abonado_migrado');
    return { accion: 'devolverConsignacion', sesion: quien(m), datos: { ids: cs.map((c) => c.id) }, anotar: (r, nuevas) => { if (previo) m.libro.deuda.set('abono:' + nuevas('abonos').find((a) => n(a.monto_cop) === previo && vacio(a.cuenta_id) && /consignación/.test(a.nota)).id, [una.tercero_id, -previo]); } };
  },
  editarConsignacion(m, h) { const c = m.uno(h.consignaciones.filter((x) => x.estado === 'en_consignacion')); return c && { accion: 'editarConsignacion', datos: { id: c.id, precio_pactado: n(c.precio_pactado) + m.ent(1, 9) * 10000 } }; },
  // ---- gastos
  gasto(m, h) {
    const usdt = m.prob(0.2), cuenta = m.prob(0.85) ? cuentaDe(m, usdt) : '', datos = { fecha: m.fecha(), descripcion: 'gasto de prueba', categoria_id: m.uno(h.categorias_gasto.filter((c) => si(c.activa))).id, monto: m.esUsdt(cuenta) ? m.ent(5, 80) + 0.5 : m.ent(5, 900) * 1000, cuenta_id: cuenta };
    if (m.esUsdt(cuenta)) datos.tasa = m.tasaCerca(); else if (cuenta && m.prob(0.2)) datos.gmf = m.prob(0.5);
    return { accion: 'guardarGasto', datos, anotar: (r) => { if (cuenta) m.libro.sale('gasto:' + r.id, datos.fecha, cuenta, datos.monto, datos.gmf); return { deshacer: { accion: 'eliminarGasto', datos: { id: r.id }, anotar: () => m.libro.caja.delete('gasto:' + r.id) } }; } };
  },
  /** Uno que todavía no se paga: la caja la mueven después los pagos de su deuda. A veces es uno que ya estaba y se había anotado como pagado. */
  gastoPorPagar(m, h) {
    const g = m.prob(0.25) ? m.uno(vivos(h.gastos).filter((x) => x.origen === 'manual')) : null, usdt = m.prob(0.4);
    const datos = { por_pagar: true, fecha: m.fecha(), descripcion: 'gasto sin pagar ' + m.ent(1, 99), categoria_id: categoriaActiva(m, h), moneda: usdt ? 'USDT' : 'COP', monto: usdt ? m.ent(20, 300) + 0.5 : m.ent(50, 900) * 1000 };
    if (m.prob(0.6)) datos.proveedor_id = m.uno(proveedores(h)).id;
    if (m.prob(0.5)) datos.vence = masDias(datos.fecha, m.ent(0, 20));
    if (usdt && m.prob(0.6)) datos.tasa = m.tasaCerca();
    if (g) datos.id = g.id;
    return { accion: 'guardarGasto', datos, anotar: (r) => {
      m.libro.gasto.set(r.pago.cxp_id, { fecha: datos.fecha, concepto: datos.descripcion, categoria: datos.categoria_id });
      if (g) { m.libro.caja.delete('gasto:' + g.id); debe(r.id === g.id, 'al dejarlo por pagar cambió de gasto'); return null; }
      return { deshacer: anularDeuda(m, r.pago.cxp_id) };
    } };
  },
  editarGasto(m, h) {
    const g = m.uno(vivos(h.gastos).filter((x) => x.origen === 'manual')); if (!g) return null;
    const usdt = m.prob(0.2), cuenta = m.prob(0.85) ? cuentaDe(m, usdt) : '', datos = { id: g.id, fecha: m.fecha(), cuenta_id: cuenta, monto: usdt && cuenta ? m.ent(5, 80) : m.ent(5, 900) * 1000, gmf: !!cuenta && m.cobra(cuenta) };
    if (m.esUsdt(cuenta)) { datos.tasa = m.tasaCerca(); delete datos.gmf; }
    return { accion: 'guardarGasto', datos, anotar: () => { if (cuenta) m.libro.sale('gasto:' + g.id, datos.fecha, cuenta, datos.monto, datos.gmf); else m.libro.caja.delete('gasto:' + g.id); } };
  },
  eliminarGasto(m, h) { const g = m.uno(vivos(h.gastos).filter((x) => x.origen === 'manual')); return g && { accion: 'eliminarGasto', datos: { id: g.id }, anotar: () => { m.libro.caja.delete('gasto:' + g.id); } }; },
  reclasificar(m, h) { const gs = m.varios(vivos(h.gastos).filter((x) => x.origen === 'manual'), 4); return gs.length ? { accion: 'reclasificarGastos', datos: { ids: gs.map((g) => g.id), categoria_id: m.uno(h.categorias_gasto.filter((c) => si(c.activa))).id } } : null; },
  categoria(m, h) {
    const cs = h.categorias_gasto.filter((c) => si(c.activa)), c = m.uno(cs), clase = m.uno(['operativo', 'financiero', 'personal_socio', 'inversion_local']);
    if (m.prob(0.3)) return { accion: 'guardarCategoria', datos: { nombre: 'Categoría ' + m.ent(1, 999), clase } };
    if (m.prob(0.6)) return { accion: 'guardarCategoria', datos: { id: c.id, nombre: c.nombre, clase } };
    const queda = m.uno(cs.filter((x) => x.id !== c.id)).id;
    return { accion: 'eliminarCategoria', datos: { id: c.id, mover_a: queda }, anotar: () => m.libro.gasto.forEach((x) => { if (x.categoria === c.id) x.categoria = queda; }) };
  },
  // ---- bancos
  movimiento(m) {
    const usdt = m.prob(0.25), cuenta = cuentaDe(m, usdt), entra = m.prob(0.5), datos = { cuenta_id: cuenta, tipo: entra ? 'ingreso' : 'retiro', monto: usdt ? m.ent(10, 400) + 0.25 : m.ent(10, 3000) * 1000, nota: 'aporte o retiro', fecha: m.fecha() };
    if (usdt) datos.tasa = m.tasaCerca();
    const anotar = (r) => { const k = 'mov:' + r.id; if (entra) m.libro.entra(k, datos.fecha, cuenta, datos.monto); else m.libro.sale(k, datos.fecha, cuenta, datos.monto); return { deshacer: { accion: 'anularMovimiento', datos: { id: r.id, motivo: 'prueba' }, anotar: () => m.libro.caja.delete(k) } }; };
    return { accion: 'registrarMovimiento', datos, anotar };
  },
  comision(m) {
    const cuenta = cuentaDe(m, false), monto = m.ent(3, 60) * 1000, fecha = m.fecha();
    return { accion: 'registrarMovimiento', datos: { cuenta_id: cuenta, concepto: m.uno(['comision', '4x1000']), monto, fecha }, anotar: (r, nuevas) => { m.libro.sale('gasto:' + nuevas('gastos')[0].id, fecha, cuenta, monto, false); } };
  },
  traslado(m) {
    const c = m.cuentas, usdt = m.prob(0.25), par = usdt ? [c.wallet, c.wallet2] : m.uno([[c.banco, c.efectivo], [c.efectivo, c.banco], [c.nequi, c.banco], [c.banco, c.nequi]]), gmf = !usdt && m.prob(0.4), monto = usdt ? m.ent(20, 500) : m.ent(50, 2000) * 1000, fecha = m.fecha();
    return { accion: 'trasladarDinero', datos: { origen_id: par[0], destino_id: par[1], monto, fecha, gmf }, anotar: (r) => {
      m.libro.caja.set('traslado:' + r.ref, { fecha, l: [[par[0], -monto], [par[1], monto]].concat(gmf ? [[par[0], -gmfDe(monto)]] : []) });
      return { deshacer: { accion: 'anularMovimiento', datos: { id: r.ref, motivo: 'prueba' }, anotar: () => m.libro.caja.delete('traslado:' + r.ref) } };
    } };
  },
  cambioUsdt(m) {
    const compra = m.prob(0.6), cuenta = cuentaDe(m, false), wallet = cuentaDe(m, true), usdt = m.ent(50, 1500) + (m.prob(0.3) ? 0.37 : 0), tasa = m.tasaCerca(), porPesos = m.prob(0.5), cop = porPesos ? Math.round(usdt * tasa / 1000) * 1000 : Math.round(usdt * tasa), fecha = m.fecha();
    return { accion: 'registrarCompraUsdt', datos: Object.assign({ tipo: compra ? 'compra' : 'venta', cuenta_id: cuenta, wallet_id: wallet, usdt, fecha }, porPesos ? { cop } : { tasa }), anotar: (r, nuevas) => {
      m.libro.caja.set('usdt:' + r.id, { fecha, l: [[cuenta, compra ? -cop : cop], [wallet, compra ? usdt : -usdt]].concat(compra && m.cobra(cuenta) ? [[cuenta, -gmfDe(cop)]] : []) });
      const pata = m.uno(nuevas('movimientos_caja').filter((x) => x.ref_tipo === 'compras_usdt')).id;
      return { deshacer: { accion: 'anularMovimiento', datos: { id: pata, motivo: 'prueba' }, anotar: () => m.libro.caja.delete('usdt:' + r.id) } };
    } };
  },
  /** Una cuenta empieza o deja de cobrar 4x1000: solo vale para lo que salga desde ahora. */
  cobraGmf(m, h) { const c = m.uno(h.cuentas.filter((x) => x.moneda !== 'USDT')), gmf = !si(c.gmf); return { accion: 'guardarCuenta', datos: { id: c.id, gmf }, anotar: () => { m.cobran[c.id] = gmf; } }; },
  conciliar(m, h) {
    const cuenta = m.uno([m.cuentas.banco, m.cuentas.banco, m.cuentas.nequi, m.cuentas.wallet]), g = m.env.ok('getConciliacion', { cuenta_id: cuenta, fecha: m.hoy() }), usdt = m.esUsdt(cuenta), marcados = g.pendientes.filter(() => m.prob(0.8));
    igual(g.saldo_sistema, m.libro.saldo(cuenta), 'Conciliación: saldo en la app');
    igual(g.saldo_conciliado + suma(g.pendientes, 'monto'), g.saldo_sistema, 'Conciliación: conciliado más pendiente');
    const dif = m.prob(0.4) ? (usdt ? m.uno([1.5, -2.25]) : m.uno([12000, -7000])) : 0, ajustar = dif !== 0 && m.prob(0.6);
    return { accion: 'conciliar', datos: { cuenta_id: cuenta, fecha: m.hoy(), saldo_banco: r2(g.saldo_conciliado + suma(marcados, 'monto') + dif), movimientos: marcados.map((x) => x.id), ajustar }, anotar: (r) => {
      if (ajustar) m.libro.entra('ajuste:' + r.id, m.hoy(), cuenta, dif);
      return { deshacer: { accion: 'anularConciliacion', datos: { id: r.id }, anotar: () => m.libro.caja.delete('ajuste:' + r.id) } };
    } };
  },
  anularConciliacion(m) { const l = m.env.ok('listarConciliaciones', {}).filter((c) => c.ultima), c = m.uno(l); return c && { accion: 'anularConciliacion', datos: { id: c.id }, anotar: () => { m.libro.caja.delete('ajuste:' + c.id); } }; },
  // ---- préstamos (si el módulo está)
  prestamo(m) {
    if (!m.existe('guardarPrestamo')) return null;
    const cuenta = cuentaDe(m, false), capital = m.ent(2, 20) * 1000000;
    return { accion: 'guardarPrestamo', datos: { nombre: 'Préstamo ' + m.hechas.length, capital, tasa_mensual: 0.04, entrada: { cuenta_id: cuenta, monto: capital } }, anotar: (r) => { m.libro.entra('prestamo:' + r.id, m.hoy(), cuenta, capital); } };
  },
  cuotaPrestamo(m, h) {
    const p = m.existe('registrarPagoPrestamo') && m.uno(vivos(h.prestamos).filter((x) => n(x.saldo_capital) > 0)); if (!p) return null;
    const cuenta = cuentaDe(m, false), capital = m.uno([0, Math.min(500000, n(p.saldo_capital))]), interes = m.ent(1, 8) * 50000;
    return { accion: 'registrarPagoPrestamo', datos: { prestamo_id: p.id, cuenta_id: cuenta, interes, capital, fecha: m.hoy() }, anotar: (r, nuevas) => {
      const id = nuevas('pagos_prestamo')[0].id, sale = nuevas('movimientos_caja').filter((x) => x.tipo !== 'gmf'); // puede salir en uno o en dos movimientos
      igual(suma(sale, 'monto'), -(interes + capital), 'salida de la cuota ' + id);
      m.libro.caja.set('cuota:' + id, { fecha: m.hoy(), l: sale.map((x) => [cuenta, n(x.monto)]).concat(m.cobra(cuenta) ? sale.map((x) => [cuenta, -gmfDe(-n(x.monto))]) : []) });
      return { deshacer: { accion: 'anularPagoPrestamo', datos: { id, motivo: 'prueba' }, anotar: () => m.libro.caja.delete('cuota:' + id) } };
    } };
  },
  // ---- otros
  /**
   * El Excel: saldo de hoy de una factura (a veces con un archivo viejo), una consignación, un pago de un pedido o una venta nueva.
   * La vista previa no escribe y dice lo mismo que se guarda; subirlo otra vez no cambia nada; una fila con problema no deja nada.
   */
  excel(m, h) {
    const hoja = m.uno(['facturas', 'facturas', 'consignaciones', 'pagos', 'ventas']), L = m.libro, f = { fila: 5 }, fecha = m.fecha(), nombre = (id) => h.cuentas.find((c) => c.id === id).nombre;
    let anotar;
    if (hoja === 'facturas') {
      const conEquipos = new Set(h.venta_lineas.map((l) => l.venta_id)), rara = m.prob(0.5) ? m.uno(vivos(h.ventas).filter((v) => !conEquipos.has(v.id) && (L.debe(v.cliente_id) < 0 || n(v.saldo) > n(v.total_cop)))) : null; // con plata a favor, o debe más de lo que vale
      const viejo = !rara && m.prob(0.4) ? m.archivo : null, v = rara || (viejo ? h.ventas.find((x) => x.id === viejo.id) : m.uno(vivos(h.ventas))); if (!v) return null;
      const ahora = n(v.saldo), conCuenta = new Set(h.abonos.filter((a) => !vacio(a.cuenta_id)).map((a) => a.id)), pagoAqui = vivos(h.aplicacion_abonos).some((a) => a.venta_id === v.id && conCuenta.has(a.abono_id));
      m.archivo = Object.assign(f, viejo || { id: v.id, que: v.numero, debe: ahora, saldo: m.prob(0.2) ? 0 : Math.max(ahora + (rara ? m.ent(-1, 4) : m.ent(-12, 4)) * 100000, 0) });
      // No la toca si fue lo último que se le cargó, ni si ya le pagaron en la app y el archivo es de antes. A una con equipos no se le sube el saldo.
      const clave = f.debe + '|' + f.saldo, quieta = nulo(v) || f.saldo === ahora || m.cargada[v.id] === clave || (pagoAqui && f.debe !== ahora) || (f.saldo > ahora && conEquipos.has(v.id));
      anotar = (r, nuevas) => {
        if (!r.hojas[0].problemas.length) m.cargada[v.id] = clave;
        if (quieta) return debe(huella(m) === m.antes, `el Excel cambió la factura ${v.numero} y no debía`);
        if (f.saldo > ahora) return L.deuda.set('factura:' + v.id, [v.cliente_id, L.deuda.get('factura:' + v.id)[1] + f.saldo - ahora]);
        const a = nuevas('abonos').find((x) => n(x.monto_cop) === ahora - f.saldo && vacio(x.cuenta_id) && /Excel/.test(x.nota));
        debe(a, 'no quedó el abono por lo que bajó el saldo'); L.deuda.set('abono:' + a.id, [v.cliente_id, f.saldo - ahora]); L.de(v.id).dirigidos.push(a.id);
      };
    } else if (hoja === 'consignaciones') {
      const c = m.uno(h.consignaciones.filter((x) => x.estado === 'en_consignacion')); if (!c) return null;
      const paso = m.uno(['', 'Lo vendió', 'Lo devolvió']), precio = n(c.precio_pactado), dice = m.prob(0.6), pago = dice ? Math.round(precio * m.uno([0, 0.3, 1, 1.2])) : n(c.abonado_migrado);
      Object.assign(f, { id: c.id, que: 'equipo', paso }, dice ? { pagado: pago } : {});
      const raro = dice && paso !== 'Lo vendió' && precio > 0 && pago > precio; // pagó más de lo que vale y no lo vendió: pide revisarlo y no toca nada
      anotar = (r, nuevas) => {
        const v = nuevas('ventas')[0], a = nuevas('abonos')[0];
        if (raro) return debe(r.hojas[0].problemas.length === 1 && huella(m) === m.antes, 'la consignación con un pago de más debía quedar igual y avisar: ' + JSON.stringify(r.hojas));
        debe(!r.hojas[0].problemas.length && !!v === (paso === 'Lo vendió') && !!a === (paso !== '' && pago > 0), 'la consignación del Excel no quedó bien: ' + JSON.stringify(r.hojas));
        if (v) L.deuda.set('factura:' + v.id, [c.tercero_id, precio]);
        if (a) { igual(a.monto_cop, pago, 'lo que había pagado por la consignación'); L.deuda.set('abono:' + a.id, [c.tercero_id, -pago]); if (v) L.de(v.id).dirigidos.push(a.id); }
      };
    } else if (hoja === 'pagos') {
      const p = m.uno(h.pedidos.filter((x) => !nulo(x) && x.moneda === 'USDT')); if (!p) return null;
      const flete = m.prob(0.4), paga = m.prob(0.75), falta = n(vivos(h.cuentas_por_pagar).find((c) => c.pedido_id === p.id && c.concepto === 'mercancia').saldo), cuenta = cuentaDe(m, m.prob(0.6)), usdt = flete ? m.ent(10, 40) : Math.max(r2(falta * m.uno([0.3, 1])), 1), tasa = m.tasaCerca();
      Object.assign(f, { pedido: p.numero, que: flete ? 'Flete' : 'Mercancía', pagado: paga ? 'Sí' : 'Falta por pagar', fecha, usdt, tasa, desde: nombre(cuenta) });
      anotar = (r, nuevas) => {
        const ps = nuevas('pagos_proveedor');
        debe(ps.length === (paga && (flete || falta >= usdt) ? 1 : 0), `el pago del Excel (${JSON.stringify(f)}, faltaban ${falta}) dejó ${ps.length} pagos`);
        if (ps.length) { debe(flete ? n(ps[0].monto) <= usdt : n(ps[0].monto) === usdt, 'el pago del Excel quedó por otro valor'); anotarPago(m, fecha, { cuenta_id: cuenta, monto: n(ps[0].monto), tasa }, 'USDT', ps); }
      };
    } else {
      const e = m.uno(vendibles(h)), cli = m.uno(clientes(h)); if (!e) return null;
      const precio = precioDe(m, e), contado = m.prob(0.5), abono = contado ? '' : m.uno(['', Math.round(precio / 3), precio]), medio = cuentaDe(m, false), paga = contado ? precio : abono;
      Object.assign(f, { fecha, cliente: cli.nombre, imei: e.imei, precio, forma: contado ? 'Contado' : 'Crédito', abono, medio: paga ? nombre(medio) : '' });
      anotar = (r, nuevas) => {
        const v = nuevas('ventas')[0]; if (!v) return debe(r.hojas[0].problemas.length === 1 && huella(m) === m.antes, 'la venta del Excel no quedó y tampoco dijo por qué');
        L.deuda.set('factura:' + v.id, [cli.id, precio]); return void anotarAbonos(m, fecha, paga ? [{ medio_id: medio, monto: paga }] : [], nuevas('abonos'), cli.id, v.id, true);
      };
    }
    const hojas = { [hoja]: [f] }, antes = huella(m), previa = m.env.ok('cargarDatos', { hojas });
    debe(huella(m) === antes, 'la vista previa del Excel dejó cambios');
    return { accion: 'cargarDatos', datos: { hojas, aplicar: true }, anotar: (r, nuevas) => {
      debe(JSON.stringify(r.hojas) === JSON.stringify(previa.hojas), 'la vista previa del Excel no dijo lo que se guardó');
      if (!f.id && m.archivos.some((a) => iguales(a.f, f))) debe(huella(m) === m.antes, 'una fila que ya se había cargado volvió a entrar'); else anotar(r, nuevas);
      if (!r.hojas[0].problemas.length) m.archivos.push({ hoja, f });
      const ya = huella(m), otra = m.env.ok('cargarDatos', { hojas, aplicar: true });
      debe(!otra.hojas[0].cambios.length && huella(m) === ya, 'subir el mismo Excel otra vez cambió algo: ' + JSON.stringify(otra.hojas));
    } };
  },
  unir(m, h) {
    if (m.unidos >= 2 || m.hechas.length < 60) return null;
    const lista = m.prob(0.6) ? clientes(h) : proveedores(h), queda = m.uno(lista), otro = m.uno(lista.filter((t) => t.id !== queda.id));
    return otro && { accion: 'unirTerceros', datos: { id: queda.id, repetidos: [otro.id] }, anotar: () => { m.unidos++; m.libro.deuda.forEach((v, k) => { if (v[0] === otro.id) m.libro.deuda.set(k, [queda.id, v[1]]); }); } };
  },
  /** El dueño vuelve a escribir los saldos iniciales, de todas las cuentas o de una: lo de antes de esa fecha deja de contar. */
  saldosIniciales(m, h) {
    if (m.hechas.length < 40) return null;
    const L = m.libro, fecha = masDias(m.hoy(), -m.ent(0, 12)), una = m.prob(0.5), saldos = (una ? [m.uno(h.cuentas)] : h.cuentas).map((c) => (m.esUsdt(c.id) ? { cuenta_id: c.id, saldo: m.ent(1, 9000) + 0.5, tasa: m.tasaCerca() } : { cuenta_id: c.id, saldo: m.ent(0, 60) * 1000000 }));
    return { accion: una ? 'guardarCuenta' : 'guardarSaldosIniciales', datos: una ? { id: saldos[0].cuenta_id, saldo_inicial: saldos[0].saldo, fecha_saldo: fecha, tasa_inicial: saldos[0].tasa } : { fecha, saldos }, anotar: () => {
      saldos.forEach((x) => { L.inicial[x.cuenta_id] = x.saldo; L.desde[x.cuenta_id] = fecha; });
      if (!una) m.inicio = fecha;
    } };
  },
  /** Pasa el tiempo: otra tasa y, de madrugada, los costos que siguen sin pagar se valoran con ella. */
  /** Otro día: en la mañana el dueño a veces pone su tasa, y a veces la quita. */
  otroDia(m) { return { directo: () => {
    m.pasa(m.ent(1, 3) * 1440);
    if (m.prob(0.6)) { m.env.ok('fijarTasaManual', { valor: m.tasa = m.ent(3400, 4000) }); if (m.prob(0.3)) { m.env.ok('quitarTasaManual', {}); m.tasa = m.auto; } }
  } }; }
};

/** Una factura a crédito para quien pasa de su cupo solo queda si se preguntó antes (estar en rojo no pregunta). Y si en Control dice que el asistente no puede, él no la pudo hacer. */
function revisarCupo(m, id, admin) {
  const v = m.env.fila('ventas', id), t = m.env.fila('terceros', v.cliente_id);
  const raro = v.tipo === 'credito' && n(v.saldo) > 0 && !vacio(t.cupo_cop) && m.libro.debe(t.id) > n(t.cupo_cop);
  debe(m.pregunto.includes('confirmar_cupo') === raro, `Factura ${v.numero} de ${t.nombre} (debe ${m.libro.debe(t.id)}, cupo "${t.cupo_cop}"): ${raro ? 'no se preguntó' : 'se preguntó de más'}`);
  debe(admin || !raro || m.asistentePasa !== false, 'el asistente vendió por encima del cupo y no podía');
}

// Cobros y cupo: memoria y un permiso. Nada de esto mueve plata.
const soloCambio = (m, tabla) => { const a = JSON.parse(m.antes), b = JSON.parse(huella(m)); TABLAS.forEach((t, i) => debe(t === tabla || iguales(a[i], b[i]), `cambió ${t} y solo debía cambiar ${tabla}`)); };
const antesDe = (m, id) => { m.antesDe[id] = new Set(m.env.filas('abonos').map((a) => a.id)); }; // los abonos que ya estaban cuando prometió: no le cuentan
const cobrado = (m) => JSON.stringify(m.env.ok('getCartera', {}).map((c) => [c.tercero_id, c.cobro]));
Object.assign(OPS, {
  cobro(m, h) {
    const pago = vivos(h.abonos).filter((a) => a.origen === 'abono' && dia(a.fecha) === m.hoy()).pop(); // casi siempre promete el resto quien acaba de abonar
    const cli = (pago && m.prob(0.6) && clientes(h).find((t) => t.id === pago.tercero_id)) || m.uno(clientes(h)), solo = m.prob(0.3), datos = solo ? { cliente_id: cli.id, como: 'whatsapp', solo: true } : { cliente_id: cli.id, como: m.uno(['whatsapp', 'llamada', 'persona']), nota: m.prob(0.5) ? 'que mañana consigna' : '' };
    if (!solo && m.prob(0.75)) { datos.promesa_fecha = masDias(m.hoy(), m.ent(0, 4)); if (m.prob(0.7)) datos.promesa_cop = m.ent(1, 40) * 100000; }
    const ya = solo && vivos(h.cobros).some((c) => c.tercero_id === cli.id && c.como === 'whatsapp' && dia(c.fecha) === m.hoy()), era = cobrado(m);
    return { accion: 'anotarCobro', sesion: quien(m), datos, anotar: (r, nuevas) => {
      debe(r.nuevo === !ya && nuevas('cobros').length === (ya ? 0 : 1), 'el cobro que se anota solo va una vez por cliente y día');
      soloCambio(m, 'cobros'); if (datos.promesa_fecha) antesDe(m, r.id);
      return ya ? null : { deshacer: { accion: 'anularCobro', datos: { id: r.id }, anotar: () => debe(cobrado(m) === era, 'al anular el cobro no volvió a quedar como estaba') } };
    } };
  },
  editarCobro(m, h) {
    const c = m.uno(vivos(h.cobros)); if (!c) return null;
    const promete = m.prob(0.6);
    return { accion: 'editarCobro', datos: { id: c.id, nota: 'corregida', promesa_fecha: promete ? masDias(m.hoy(), m.ent(0, 4)) : '', promesa_cop: promete && m.prob(0.6) ? m.ent(1, 40) * 100000 : '' }, anotar: () => { soloCambio(m, 'cobros'); if (promete && vacio(c.promesa_fecha)) antesDe(m, c.id); } };
  },
  anularCobro(m, h) { const c = m.uno(vivos(h.cobros)); return c && { accion: 'anularCobro', datos: { id: c.id }, anotar: () => soloCambio(m, 'cobros') }; },
  cupo(m, h) {
    const puede = m.prob(0.5);
    if (m.prob(0.25)) return { accion: 'guardarParametros', datos: { valores: { cupo_asistente: puede } }, anotar: () => { m.asistentePasa = puede; } };
    return { accion: 'guardarTercero', datos: { id: m.uno(clientes(h)).id, cupo_cop: m.uno(['', 0, m.ent(1, 12) * 1000000, m.ent(1, 12) * 1000000]) }, anotar: () => soloCambio(m, 'terceros') };
  }
});

/** Qué tan seguido sale cada una. */
const PESOS = {
  cobro: 7, editarCobro: 2, anularCobro: 2, cupo: 5,
  pedido: 7, editarPedido: 3, cerrarPedido: 2, anularPedido: 1, flete: 6, otraDeuda: 2, editarDeuda: 3, anularDeuda: 3, pagarProveedor: 12, anularPagoProveedor: 3, usarSobrante: 6,
  recibirDePedido: 11, recibir: 4, costo: 4, vincular: 2, desvincular: 2, arreglo: 6, editarArreglo: 2, anularArreglo: 2, estado: 4, trasladar: 4, contar: 8,
  venta: 14, editarFactura: 9, devolver: 4, anularFactura: 3, abono: 14, anularAbono: 4, devolverAFavor: 7, anularDevolucion: 2, entregar: 6, vender: 5, devolverConsignacion: 2, editarConsignacion: 3,
  gasto: 5, gastoPorPagar: 5, editarGasto: 3, eliminarGasto: 2, reclasificar: 2, categoria: 2, movimiento: 4, comision: 1, traslado: 3, cambioUsdt: 4, conciliar: 4, anularConciliacion: 2, saldosIniciales: 1, cobraGmf: 1,
  prestamo: 1, cuotaPrestamo: 3, excel: 8, unir: 2, otroDia: 5
};
/** Como una baraja: salen todas, en orden al azar, antes de repetir. */
function barajar(m) { const c = Object.keys(PESOS).flatMap((k) => Array(PESOS[k]).fill(k)), out = []; while (c.length) out.push(c.splice(m.ent(0, c.length - 1), 1)[0]); return out; }

/** Hace una operación (si se puede), la anota en el libro y revisa. → filas de la hoja después, o null si no hubo con qué o no se dejó. */
function hacer(m, nombre, h) {
  const p = OPS[nombre](m, h);
  if (!p) return null;
  m.hechas.push(nombre + ' ' + JSON.stringify(p.datos || {}));
  if (p.directo) p.directo();
  else {
    const vistos = Object.fromEntries(TABLAS.map((t) => [t, new Set(h[t].map((x) => x.id))])), nuevas = (t) => m.env.filas(t).filter((x) => !vistos[t].has(x.id));
    const r = pedir(m, p.accion, p.datos, p.sesion);
    if (!r.ok) { m.hechas[m.hechas.length - 1] += ' → ' + r.error; m.rechazos[nombre] = (m.rechazos[nombre] || 0) + 1; return null; }
    const res = p.anotar && p.anotar(r.data, nuevas);
    if (res && res.deshacer && m.prob(0.35)) {
      const antes = foto(m, h, nombre), d = res.deshacer;
      antes.clientes = m.antesDebe;
      revisar(m);
      m.hechas.push('  y se deshace con ' + d.accion);
      const x = pedir(m, d.accion, d.datos);
      debe(x.ok, `no se pudo deshacer (${d.accion}): ${x.error}`);
      if (d.anotar) d.anotar();
      const h2 = revisar(m);
      mismaFoto(antes, foto(m, h2, nombre), `después de deshacer ${nombre}`);
      m.cuenta['deshacer ' + nombre] = (m.cuenta['deshacer ' + nombre] || 0) + 1;
    }
  }
  m.cuenta[nombre] = (m.cuenta[nombre] || 0) + 1;
  return revisar(m);
}

/** Corre una historia completa con su semilla. */
const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Cada Excel que se cargó, subido otra vez al final, no cambia nada: así lo que dejó ya se haya pagado, corregido o anulado. */
function releer(m) {
  const ultimo = {}; m.archivos.forEach((a) => { if (a.f.id) ultimo[a.f.id] = a.f; }); // de una factura o una entrega vale lo último que se cargó
  m.archivos.filter((a) => !a.f.id || iguales(ultimo[a.f.id], a.f)).forEach((a) => {
    const antes = huella(m), r = m.env.ok('cargarDatos', { hojas: { [a.hoja]: [a.f] }, aplicar: true }).hojas[0];
    const sinPedido = a.hoja === 'pagos' && m.env.filas('pedidos').some((p) => p.numero === a.f.pedido && (nulo(p) || p.moneda === 'COP')); // si el pedido se anuló o pasó a pesos después, lo avisa
    debe(!r.cambios.length && (sinPedido || !r.problemas.length) && huella(m) === antes, `el Excel de ${a.hoja} ${JSON.stringify(a.f)}, subido otra vez, cambió algo: ${JSON.stringify(r)}`);
  });
}

function historia(semilla, operaciones) {
  const m = mundo(semilla);
  // Las facturas del cuaderno que no cuadran se dejan ver como venían hasta que alguien las toque: a esas no se les pide total − abonado.
  m.crudas = new Set(['VE-000001', 'VE-000003', 'VE-000005', 'VE-000006']);
  let h, i = 0, mazo = [];
  try {
    h = revisar(m); cruzar(m, h);
    for (i = 1; i <= operaciones; i++) {
      if (m.pasa(m.ent(3, 40))) h = revisar(m);
      m.antesDebe = Object.fromEntries(h.terceros.map((t) => [t.id, m.libro.debe(t.id)]));
      if (!mazo.length) mazo = barajar(m);
      const despues = hacer(m, mazo.pop(), h);
      if (despues) h = despues;
      if (i % 6 === 0) cruzar(m, h);
    }
    cruzar(m, h); releer(m);
  } catch (e) {
    e.message = `semilla ${semilla}, operación ${i}: ${e.message}\nÚltimas:\n  ${m.hechas.slice(-6).join('\n  ')}`;
    throw e;
  }
  return m;
}

const total = {}, deshechas = {};
let hayPrestamos = false;
SEMILLAS.forEach((semilla) => test(`el dinero cuadra después de cada operación (semilla ${semilla}, ${OPERACIONES} intentos)`, () => {
  const m = historia(semilla, OPERACIONES);
  hayPrestamos = m.existe('guardarPrestamo');
  Object.keys(m.cuenta).forEach((k) => { const o = /^deshacer /.test(k) ? deshechas : total; o[k] = (o[k] || 0) + m.cuenta[k]; });
  if (process.env.JOTA_VER) console.log(semilla, 'hechas', JSON.stringify(m.cuenta), 'rechazos', JSON.stringify(m.rechazos), 'preguntas', JSON.stringify(m.preguntas));
}));

test('la historia al azar sí pasó por todos los módulos', { skip: process.env.JOTA_SEMILLAS ? 'semillas a mano' : false }, () => {
  const faltan = Object.keys(PESOS).filter((k) => (hayPrestamos || !/restamo/i.test(k)) && !total[k]);
  assert.deepEqual(faltan, [], 'operaciones que no se hicieron ni una vez: cambie las semillas o los pesos');
  ['cobro', 'venta', 'abono', 'devolverAFavor', 'pedido', 'flete', 'pagarProveedor', 'arreglo', 'estado', 'contar', 'entregar', 'vender', 'gasto', 'gastoPorPagar', 'otraDeuda', 'movimiento', 'traslado', 'cambioUsdt', 'conciliar'].forEach((k) => assert.ok(deshechas['deshacer ' + k] >= 1, 'falta comprobar que se puede deshacer: ' + k));
});
