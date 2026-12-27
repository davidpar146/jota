'use strict';
/**
 * Ayudas para probar lo que pasa en Google y no se ve dentro de un módulo (las usa google.test.js):
 *   hojaAnterior()            una hoja de la versión anterior, con lo que Google convierte solo (IMEI como número, fechas como Date…)
 *   vigilar(env)              cuenta lecturas y escrituras y deja que la ejecución se corte en la escritura número `cortar`
 *   otra(env) / carrera()     otra persona usando el servidor a la vez (otra ejecución, con su propia memoria)
 *   coherencia(env)           lista de lo que no cuadra en toda la hoja ([] si todo cuadra)
 *   celular(env, correo)      la app (api.js) hablando con el servidor; `red` decide qué pasa con cada petición
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { crearEntorno } = require('./harness');

const GS = path.join(__dirname, '..');
const APP = path.join(GS, '..');
const ARCHIVOS = fs.readdirSync(GS).filter((f) => f.endsWith('.gs')).sort();
const PROGRAMAS = ARCHIVOS.map((f) => new vm.Script(fs.readFileSync(path.join(GS, f), 'utf8'), { filename: f }));
const SERVICIOS = ['SpreadsheetApp', 'CacheService', 'LockService', 'UrlFetchApp', 'MailApp', 'DriveApp', 'Utilities', 'ScriptApp', 'PropertiesService', 'ContentService', 'console'];
const HOY = '2026-12-20T10:00:00-05:00';

function esFecha(v) { return Object.prototype.toString.call(v) === '[object Date]'; }

// ---------- Hoja de la versión anterior ----------

/** Cuántas columnas tenía cada pestaña: las nuevas siempre se agregan al final. Las que no están aquí no existían. */
const COLUMNAS_ANTES = {
  usuarios: 4, parametros: 3, tasas_dia: 5, terceros: 9, bodegas: 5, productos: 10, pedidos: 9, pedido_lineas: 6, equipos: 22, movimientos_inventario: 8,
  reparaciones: 6, ventas: 14, venta_lineas: 8, consignaciones: 11, abonos: 11, aplicacion_abonos: 5, cuentas: 4, movimientos_caja: 8, compras_usdt: 8,
  cuentas_por_pagar: 7, gastos: 8, prestamos: 8, plan_capital: 8, notificaciones: 10, bitacora: 9
};
/** Las únicas columnas que la versión anterior guardaba con formato de texto. */
const TEXTO_ANTES = /^(id|.*_id|imei|serie|numero|telefono_whatsapp|vence|periodo|clave|fecha.*)$/;

/** Medianoche en Bogotá, como entrega Sheets una fecha. */
function dia(f) { return new Date(f + 'T00:00:00-05:00'); }

function hojaAnterior() {
  const env = crearEntorno();
  env.reloj(HOY);
  Object.keys(COLUMNAS_ANTES).forEach((n) => {
    const h = env.libro.insertSheet(n), enc = env.ctx.ESQUEMA[n].slice(0, COLUMNAS_ANTES[n]);
    enc.forEach((c, j) => { if (TEXTO_ANTES.test(c)) h.colTexto.add(j + 1); });
    h.datos.push(enc);
  });
  /** Filas tal como están en la hoja (sin pasar por el formato). */
  env.poner = (n, objs) => { const h = env.hoja(n), enc = h.datos[0]; objs.forEach((o) => h.datos.push(enc.map((k) => (o[k] === undefined ? '' : o[k])))); };
  env.poner('usuarios', [{ email: 'admin@ejemplo.com', nombre: 'Administrador', rol: 'admin', activo: true }, { email: 'asistente@ejemplo.com', nombre: 'Asistente', rol: 'asistente', activo: true }]);
  env.poner('parametros', [
    { clave: 'oauth_client_id', valor: '123-clientetest.apps.googleusercontent.com' }, { clave: 'tasa_usdt_hoy', valor: 3650 }, { clave: 'carpeta_respaldo', valor: 'JOTA_RESPALDOS' },
    { clave: 'contador_EQ', valor: 5 }, { clave: 'contador_TE', valor: 2 }, { clave: 'contador_BI', valor: 1 }]);
  env.poner('tasas_dia', [{ fecha: new Date('2026-12-19T15:00:00Z'), tasa_usdt_hoy: 3650, fuente: 'Binance P2P', usuario: 'automático' }]);
  env.poner('bodegas', [
    { id: 'BO-000001', nombre: 'Principal', tipo: 'propia', activa: true }, { id: 'BO-000002', nombre: 'Local 2', tipo: 'propia', activa: true },
    { id: 'BO-000003', nombre: 'Consignación Cliente Uno', tipo: 'consignacion', tercero_id: 'TE-000001', activa: true }]);
  env.poner('terceros', [
    { id: 'TE-000001', nombre: 'CLIENTE UNO', tipo: 'cliente', nivel_precio: 'A', telefono_whatsapp: 573001112233, activo: true },
    { id: 'TE-000002', nombre: 'CLIENTE DOS', tipo: 'cliente,proveedor', nivel_precio: 'B', activo: true }]);
  env.poner('productos', [{ id: 'PR-000001', categoria: 'iPhone', modelo: 'IPHONE 15', capacidad: '128GB', color: 'NEGRO', precio_base_B: 3100000 }]);
  const eq = (n, o) => Object.assign({ id: 'EQ-00000' + n, producto_id: 'PR-000001', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 2000000, costo_total: 2000000 }, o);
  env.poner('equipos', [
    eq(1, { imei: '350000000000001', fecha_ingreso: '2026-11-01', nota: 'color NEGRO; servicio: PILA; origen EQUIPOS fila 12', origen_migracion: 'EQUIPOS!12' }),
    eq(2, { imei: 350000000000002, fecha_ingreso: dia('2026-11-05') }), // Google los volvió número y fecha
    eq(3, { imei: '350000000000003', fecha_ingreso: '1/12/2026', estado: 'consignado', bodega_id: 'BO-000003' }), // escrita a mano
    eq(4, { imei: '350000000000004', imei2: 350000000000012, eid: 8.9049032000001e31, upc: 194253000001, fecha_ingreso: '2026-12-17' }),
    eq(5, { imei: '350000000000005', eid: '8.9049E+31', fecha_ingreso: '2026-12-17' })]);
  env.poner('bitacora', [{ id: 'BI-000001', fecha: '2026-12-17 09:00', usuario: 'admin@ejemplo.com', accion: 'recibirEquipo', tabla: 'equipos', ref_id: 'EQ-000004', despues_json: '{"imei":"350000000000004","eid":"89049032000001000000012345678901"}' }]);
  env.poner('ventas', [
    { id: 'VE-000001', fecha: '2026-11-10', cliente_id: 'TE-000001', tipo: 'credito', vence: dia('2026-12-01'), total_cop: 5000000, saldo: 3000000, estado: 'abierta', usuario: 'migracion', numero: '0001', origen_migracion: 'excel' },
    { id: 'VE-000002', fecha: dia('2026-11-20'), cliente_id: 'TE-000002', tipo: 'credito', total_cop: 1000000, saldo: 1000000, estado: 'abierta', usuario: 'migracion', numero: 905, origen_migracion: 'excel' }]);
  env.poner('abonos', [{ id: 'AB-000001', fecha: '2026-11-15', tercero_id: 'TE-000001', moneda: 'COP', monto_moneda: 2000000, monto_cop: 2000000, usuario: 'migracion', nota: 'abono migrado' }]);
  env.poner('aplicacion_abonos', [{ id: 'AP-000001', abono_id: 'AB-000001', venta_id: 'VE-000001', monto_cop: 2000000 }]);
  env.poner('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-10', tercero_id: 'TE-000001', equipo_id: 'EQ-000003', precio_pactado: 3100000, estado: 'en_consignacion', abonado_migrado: 0 }]);
  env.poner('cuentas', [{ id: 'CU-000001', nombre: 'Bancolombia', moneda: 'COP', saldo_inicial: 0 }, { id: 'CU-000002', nombre: 'Wallet USDT', moneda: 'USDT', saldo_inicial: 0 }]);
  env.poner('gastos', [{ id: 'GA-000001', fecha: '2026-11-03', descripcion: 'ARRIENDO', clase: 'operativo', subcategoria: 'arriendo_y_administracion', valor: 1500000, usuario: 'migracion' }]);
  env.poner('prestamos', [{ id: 'PS-000001', acreedor_id: 'TE-000002', nombre: 'PRÉSTAMO UNO', capital: 10000000, tasa_mensual: 0.04, fecha_inicio: dia('2026-06-01'), saldo_capital: 8000000, interes_pendiente: 0 }]);
  env.poner('plan_capital', [{ id: 'PL-000001', prestamo_id: 'PS-000001', periodo: dia('2027-01-01'), abono_capital_plan: 1000000 }, { id: 'PL-000002', prestamo_id: 'PS-000001', periodo: 'febrero 2027', abono_capital_plan: 1000000 }]);
  env.poner('notificaciones', [{ id: 'NO-000001', fecha: '2026-12-17 09:00', para: 'admin@ejemplo.com', tipo: 'recepcion', mensaje: 'Asistente: recibió un equipo', leida: false, visible: true, enviada: true }]);
  env.token('tok-admin', 'admin@ejemplo.com');
  env.token('tok-asis', 'asistente@ejemplo.com');
  env.entrar = (quien) => env.api('login', { idToken: quien || 'tok-admin' });
  env.copias = () => [].concat(...env.drive.carpetas.map((c) => c.archivos.map((a) => a.nombre)));
  return env;
}

/** Los datos de toda la hoja, para comparar. Sin la bitácora (cada ingreso anota) y con el nombre de cada categoría en vez de su id. */
function foto(env) {
  const cats = Object.fromEntries((env.hoja('categorias_gasto') ? env.filas('categorias_gasto') : []).map((c) => [c.id, c.nombre]));
  const out = {};
  env.libro.hojas.forEach((h) => {
    if (h.nombre === 'bitacora') return;
    out[h.nombre] = h.datos.map((r) => (r || []).map((v) => (v === undefined || v === null ? '' : esFecha(v) ? 'FECHA ' + v.toISOString() : v)))
      .filter((r) => !/^contador_(BI|CG)$/.test(String(r[0]))).map((r) => { const t = r.slice(); while (t.length && t[t.length - 1] === '') t.pop(); return JSON.stringify(t).replace(/CG-\d{6}/g, (x) => cats[x] || x); });
  });
  return out;
}

// ---------- Lecturas, escrituras y cortes ----------

/** v.lecturas: [pestaña, celdas]; v.escrituras: [pestaña, celdas, columna, ancho] (el formato, sin columna). v.cortar = n: la ejecución se corta en la escritura número n (como cuando Google se queda sin tiempo). */
function vigilar(env) {
  const v = { lecturas: [], escrituras: [], cortar: 0, celdas: (hoja) => v.lecturas.filter((x) => !hoja || x[0] === hoja).reduce((n, x) => n + x[1], 0), limpiar: () => { v.lecturas = []; v.escrituras = []; } };
  function paso(hoja, n, col, nc) { v.escrituras.push([hoja, n, col, nc]); if (v.cortar && v.escrituras.length >= v.cortar) throw new Error('Se superó el tiempo máximo de ejecución'); }
  function rango(r) {
    const h = r.hoja, leer = r.getValues, poner = r.setValues, formato = r.setNumberFormat;
    r.getValues = function () { v.lecturas.push([h.nombre, r.nf * r.nc]); return leer.call(r); };
    r.setValues = function (x) { paso(h.nombre, r.nf * r.nc, r.col, r.nc); return poner.call(r, x); };
    r.setNumberFormat = function (f) {
      paso(h.nombre, 0);
      if (f === '@') h.datos.slice(r.fila - 1, r.fila - 1 + r.nf).forEach((fila) => { // una fecha a la que se le pone formato de texto queda como su número de serie
        for (let j = r.col - 1; j < r.col - 1 + r.nc; j++) if (fila && esFecha(fila[j])) fila[j] = (fila[j].getTime() - 5 * 3600000 - Date.UTC(1899, 11, 30)) / 86400000;
      });
      return formato.call(r, f);
    };
    return r;
  }
  function hoja(h) {
    const pedir = h.getRange.bind(h), todo = h.getDataRange.bind(h);
    h.getRange = (a, b, c, d) => rango(pedir(a, b, c, d));
    h.getDataRange = () => rango(todo());
    h.getRangeList = (l) => {
      const n = (s) => s.split('').reduce((x, c) => x * 26 + c.charCodeAt(0) - 64, 0);
      const rs = l.map((a) => { const m = a.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/); return h.getRange(+m[2], n(m[1]), +m[4] - +m[2] + 1, n(m[3]) - n(m[1]) + 1); });
      return { setNumberFormat(f) { rs.forEach((r) => r.setNumberFormat(f)); return this; } };
    };
  }
  env.libro.hojas.forEach(hoja);
  const crear = env.libro.insertSheet.bind(env.libro);
  env.libro.insertSheet = (n) => { paso(n, 0); const h = crear(n); hoja(h); return h; };
  return v;
}

// ---------- Dos personas a la vez ----------

/** Otra ejecución del servidor sobre la misma hoja: mismos servicios, memoria aparte. → api(action, data, session, op) */
function otra(env, reloj) {
  const ctx = vm.createContext(Object.fromEntries(SERVICIOS.map((n) => [n, env.ctx[n]])));
  PROGRAMAS.forEach((p) => p.runInContext(ctx));
  vm.runInContext('RELOJ_ = ' + JSON.stringify(reloj || HOY) + ';', ctx);
  return (action, data, session, op) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, session, data, op }) } }).getContent());
}

/** Alguien pide `despues`; mientras espera su turno, otra persona termina `primero`. Cada uno es [accion, datos, sesion, op]. → {primero, despues} */
function carrera(env, primero, despues) {
  const real = env.ctx.LockService, segunda = otra(env);
  let r = null;
  env.ctx.LockService = { getScriptLock: () => { const l = real.getScriptLock(); return Object.assign({}, l, { tryLock: (ms) => { if (!r) { r = {}; r = segunda(...primero); } return l.tryLock(ms); } }); } };
  try { const d = env.api(...despues); return { primero: r, despues: d }; } finally { env.ctx.LockService = real; }
}

// ---------- ¿Cuadra todo? ----------

function si(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

/** Ids y números únicos, cada equipo en un solo lugar, saldos = total − abonos, plata en caja una sola vez, deudas y pedidos sin pasarse. */
function coherencia(env) {
  const p = [], N = (v) => Number(v) || 0, F = (t) => env.filas(t);
  const sumar = (filas, llave, valor) => filas.reduce((m, r) => { m[r[llave]] = (m[r[llave]] || 0) + N(r[valor]); return m; }, {});
  env.libro.hojas.forEach((h) => { const i = (h.datos[0] || []).indexOf('id'), vistos = {}; if (i >= 0) h.datos.slice(1).forEach((r) => { if (r && r[i]) { if (vistos[r[i]]) p.push('id repetido en ' + h.nombre + ': ' + r[i]); vistos[r[i]] = 1; } }); });
  const ventas = F('ventas'), viva = Object.fromEntries(ventas.map((v) => [v.id, v.estado !== 'anulada'])), numeros = {};
  ventas.forEach((v) => { if (v.numero !== '' && numeros[v.numero]) p.push('número de factura repetido: ' + v.numero); numeros[v.numero] = 1; });
  const lineas = F('venta_lineas').filter((l) => !si(l.devuelta) && viva[l.venta_id]), enVenta = {}, enConsigna = {};
  lineas.forEach((l) => { if (enVenta[l.equipo_id]) p.push('equipo vendido dos veces: ' + l.equipo_id); enVenta[l.equipo_id] = 1; });
  F('consignaciones').filter((c) => !c.estado || c.estado === 'en_consignacion').forEach((c) => { if (enConsigna[c.equipo_id]) p.push('equipo dos veces en consignación: ' + c.equipo_id); enConsigna[c.equipo_id] = 1; });
  F('equipos').forEach((e) => {
    if (!!enVenta[e.id] !== (e.estado === 'vendido')) p.push(e.id + ' está ' + e.estado + (enVenta[e.id] ? ' y aparece' : ' y no aparece') + ' en una factura');
    if (!!enConsigna[e.id] !== (e.estado === 'consignado')) p.push(e.id + ' está ' + e.estado + (enConsigna[e.id] ? ' y aparece' : ' y no aparece') + ' en consignación');
  });
  const aplicado = F('aplicacion_abonos').filter((a) => !si(a.anulada)), porVenta = sumar(aplicado, 'venta_id', 'monto_cop'), porAbono = sumar(aplicado, 'abono_id', 'monto_cop'), total = sumar(lineas, 'venta_id', 'precio_cop');
  ventas.forEach((v) => {
    if (!viva[v.id]) { if (porVenta[v.id]) p.push('factura anulada con abonos: ' + v.id); return; }
    if (total[v.id] !== undefined && total[v.id] !== N(v.total_cop)) p.push('el total de ' + v.id + ' no es la suma de sus equipos');
    if (N(v.total_cop) - (porVenta[v.id] || 0) !== N(v.saldo)) p.push('el saldo de ' + v.id + ' no cuadra con sus abonos');
    if ((N(v.saldo) > 0) !== (v.estado === 'abierta')) p.push(v.id + ' está ' + v.estado + ' con saldo ' + v.saldo);
  });
  const caja = F('movimientos_caja').filter((m) => !si(m.anulado) && m.tipo !== 'gmf').reduce((m, x) => { const k = x.ref_tipo + ' ' + x.ref_id; m[k] = (m[k] || 0) + 1; return m; }, {});
  F('abonos').forEach((a) => {
    if ((porAbono[a.id] || 0) > (si(a.anulado) ? 0 : N(a.monto_cop))) p.push('abono aplicado de más: ' + a.id);
    if (a.cuenta_id && (caja['abonos ' + a.id] || 0) !== (si(a.anulado) ? 0 : 1)) p.push('el abono ' + a.id + ' entró a la caja ' + (caja['abonos ' + a.id] || 0) + ' veces');
  });
  const pagos = F('pagos_proveedor').filter((x) => !si(x.anulado)), pagado = sumar(pagos, 'cxp_id', 'monto');
  F('cuentas_por_pagar').forEach((c) => { if ((pagado[c.id] || 0) > (c.estado === 'anulada' ? 0 : N(c.valor) + 0.01)) p.push('deuda pagada de más: ' + c.id); });
  pagos.forEach((x) => { if (caja['pagos_proveedor ' + x.id] !== 1) p.push('el pago ' + x.id + ' salió de la caja ' + (caja['pagos_proveedor ' + x.id] || 0) + ' veces'); });
  const recibidos = F('equipos').filter((e) => e.pedido_linea_id && e.estado !== 'anulado').reduce((m, e) => { m[e.pedido_linea_id] = (m[e.pedido_linea_id] || 0) + 1; return m; }, {});
  F('pedido_lineas').forEach((l) => { if ((recibidos[l.id] || 0) !== N(l.recibidos) || N(l.recibidos) > N(l.cantidad)) p.push('la línea ' + l.id + ' dice ' + l.recibidos + ' recibidos de ' + l.cantidad + ' y hay ' + (recibidos[l.id] || 0)); });
  return p;
}

// ---------- La app con la red fallando ----------

/**
 * api.js de verdad, conectado al servidor simulado. Las esperas no se esperan.
 * c.red = (cuerpo, entregar) => respuesta: entregar() hace llegar la petición al servidor; lanzar un error es quedarse sin conexión.
 *   Si no devuelve nada, el servidor nunca contesta. c.vence = true: se cumple la espera máxima. c.pasa(ms): adelanta el reloj del celular.
 * c.guardar(accion, datos): lo mismo que hace el botón Guardar de la app (la clave se conserva solo si se cayó la red).
 */
function celular(env, sesion, antes) {
  const guardado = antes ? antes.guardado : { sesion: { session: sesion || env.admin } };
  const c = { guardado, enviadas: [], topes: [], vencida: '', red: (cuerpo, entregar) => entregar() };
  const win = { JOTA_CONFIG: { API_URL: 'https://servidor.ejemplo/exec' }, AbortController };
  const ctx = vm.createContext({
    window: win, AbortController, crypto: crypto.webcrypto,
    U: { hoyISO: () => HOY.slice(0, 10), cop: (n) => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.'), store: { get: (k) => (guardado[k] ? JSON.parse(JSON.stringify(guardado[k])) : null), set: (k, v) => { guardado[k] = v; }, del: (k) => { delete guardado[k]; } } },
    setTimeout: (f, ms) => { if (ms >= 60000) c.topes.push(ms); if (ms < 60000 || c.vence) setImmediate(f); return 0; }, clearTimeout: () => {},
    fetch: (url, o) => new Promise((bien, mal) => {
      const cuerpo = JSON.parse(o.body);
      c.enviadas.push(cuerpo);
      if (o.signal) o.signal.addEventListener('abort', () => mal(new Error('abortado')));
      try { const r = c.red(cuerpo, () => env.api(cuerpo.action, cuerpo.data, cuerpo.session, cuerpo.op)); if (r !== undefined) bien({ text: () => Promise.resolve(typeof r === 'string' ? r : JSON.stringify(r)) }); } catch (e) { mal(e); }
    })
  });
  vm.runInContext(fs.readFileSync(path.join(APP, 'api.js'), 'utf8'), ctx, { filename: 'api.js' });
  const reloj = vm.runInContext('Date', ctx), real = reloj.now;
  let adelanto = 0;
  reloj.now = () => real() + adelanto;
  c.pasa = (ms) => { adelanto += ms; };
  c.API = win.API;
  c.sesion = () => guardado.sesion;
  c.API.alPerderSesion((m) => { c.vencida = m; });
  let op = c.API.nuevaOp();
  c.guardar = (accion, datos) => {
    let repetida = false;
    return c.API.llamar(accion, datos, { op, alRepetir: () => { repetida = true; } }).then((data) => { op = c.API.nuevaOp(); return { ok: true, data, repetida }; }, (e) => { if (e.code !== 'RED') op = c.API.nuevaOp(); return { ok: false, code: e.code, error: e.message }; });
  };
  return c;
}

module.exports = { GS, APP, ARCHIVOS, HOY, hojaAnterior, foto, vigilar, otra, carrera, coherencia, celular };
