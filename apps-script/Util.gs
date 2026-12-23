/**
 * JOTA - Utilidades: errores, fechas, números y textos.
 */

/** Crea un error de la API con código del contrato (AUTH|FORBIDDEN|VALIDATION|CONFLICT|CONFIRMAR|INTERNAL). */
function err_(code, mensaje) {
  var e = new Error(mensaje);
  e.apiCode = code;
  return e;
}

/**
 * Pide confirmación al usuario: la app muestra `mensaje` y, si acepta, repite la misma acción con data[campo] = true.
 * Ej.: if (!data.confirmar_minimo) pedirConfirmacion_('confirmar_minimo', 'Hay precios por debajo del mínimo. ¿Vender así?');
 */
function pedirConfirmacion_(campo, mensaje) {
  var e = err_('CONFIRMAR', mensaje);
  e.campo = campo;
  throw e;
}

function ahora_() {
  if (RELOJ_ !== null && RELOJ_ !== undefined && RELOJ_ !== '') return new Date(RELOJ_);
  return new Date();
}

/** Última hora calculada: pedírsela a Google en cada fila (días de cartera, tasa de cada precio) es lento. */
var MINUTO_ = { n: null, texto: '' };

/** 'yyyy-mm-dd hh:mm' en hora de Bogotá. */
function ahoraISO_() {
  var d = ahora_(), n = Math.floor(d.getTime() / 60000);
  if (MINUTO_.n !== n) MINUTO_ = { n: n, texto: Utilities.formatDate(d, ZONA, 'yyyy-MM-dd HH:mm') };
  return MINUTO_.texto;
}

/** 'yyyy-mm-dd' en hora de Bogotá. */
function hoyISO_() { return ahoraISO_().slice(0, 10); }

function esFecha_(v) {
  return typeof v === 'object' && v !== null && Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

/** Normaliza un valor de celda leído de la hoja. Las fechas se vuelven texto ISO. */
function celdaATexto_(v) {
  if (esFecha_(v)) {
    var hm = Utilities.formatDate(v, ZONA, 'HH:mm');
    return Utilities.formatDate(v, ZONA, hm === '00:00' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm');
  }
  return v;
}

/**
 * Fecha que alguien escribió a mano en la hoja (1/12/2026, día primero) o que quedó como número de serie de Google (46357)
 * → 'yyyy-mm-dd' o 'yyyy-mm-dd hh:mm'. Lo que ya está bien o no se entiende queda igual.
 */
function fechaEscrita_(v) {
  if (typeof v === 'string' && v.charAt(4) === '-') return v;
  var s = String(v).trim(), m, d, mes, t;
  function dos(n) { return ('0' + n).slice(-2); }
  if (/^\d{5}(\.\d+)?$/.test(s)) { // días desde el 30-dic-1899, ya en hora de Bogotá
    t = new Date(Math.round((Number(s) - 25569) * 1440) * 60000).toISOString();
    return t.slice(11, 16) === '00:00' ? t.slice(0, 10) : t.slice(0, 10) + ' ' + t.slice(11, 16);
  }
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})(?:,?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?[.\s]*m?\.?)?$/i);
  if (!m) return v;
  d = +m[1]; mes = +m[2];
  if (mes > 12) { d = +m[2]; mes = +m[1]; } // 12/31/2026: mes primero
  if (mes < 1 || mes > 12 || d < 1 || d > 31) return v;
  t = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + dos(mes) + '-' + dos(d);
  if (m[4] === undefined) return t;
  return t + ' ' + dos(m[6] ? +m[4] % 12 + (m[6].toLowerCase() === 'p' ? 12 : 0) : +m[4]) + ':' + m[5];
}

var FECHA_ISO = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])/;
/** Devuelve la parte 'yyyy-mm-dd' de un texto de fecha, o null si no es válida. Se llama decenas de miles de veces por petición. */
function soloFecha_(v) {
  v = celdaATexto_(v);
  if (v === null || v === undefined) return null;
  v = String(v).trim();
  return FECHA_ISO.test(v) ? v.slice(0, 10) : null;
}

/** Días completos entre una fecha ISO y hoy (Bogotá). null si no hay fecha válida. Nunca negativo. */
function diasDesde_(fecha) {
  var f = soloFecha_(fecha);
  if (!f) return null;
  var a = f.split('-'), b = hoyISO_().split('-');
  var d = Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000);
  return d < 0 ? 0 : d;
}

function num_(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  var s = String(v).replace(/[$\s]/g, '');
  if (/^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, ''); // "1.234.567" o "1,234,567": pesos enteros ("0,045" no)
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // "1.234,50"
  else if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) s = s.replace(/,/g, ''); // "1,234.50"
  else s = s.replace(',', '.');
  var n = Number(s);
  return isNaN(n) ? 0 : n;
}

function pesos_(v) { return Math.round(num_(v)); }

function vacio_(v) { return v === null || v === undefined || String(v).trim() === ''; }

function bool_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined || typeof v === 'object') return false; // un objeto no es un "sí", y pasarlo a texto puede fallar
  var s = String(v).trim().toLowerCase();
  return s === 'true' || s === 'verdadero' || s === 'si' || s === 'sí' || s === '1' || s === 'x';
}

/** Minúsculas, sin tildes, sin espacios extra. */
function norm_(s) {
  if (s === null || s === undefined) return '';
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** IMEI o número de serie: sin espacios ni guiones, en mayúsculas. */
function normImei_(v) {
  if (v === null || v === undefined) return '';
  v = String(v);
  if (!/^[A-Z0-9]*$/.test(v)) v = v.replace(/[\s\-.]/g, '').toUpperCase(); // casi todos ya vienen limpios
  // El código de barras del serial en las cajas de Apple trae una S adelante que no es del serial (igual que en la app)
  return v.charAt(0) === 'S' && (v.length === 11 || v.length === 13) && /\d/.test(v) && /^[A-Z0-9]*$/.test(v) ? v.slice(1) : v;
}

function formatoPesos_(n) {
  var s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-$' : '$') + s;
}

/** Quita llaves sensibles a cualquier profundidad (para el asistente). */
function quitarSensibles_(x) {
  if (Array.isArray(x)) return x.map(quitarSensibles_);
  if (x && typeof x === 'object' && !esFecha_(x)) {
    var o = {};
    Object.keys(x).forEach(function (k) {
      if (CLAVES_SENSIBLES.indexOf(k) === -1 && !PREFIJO_SENSIBLE.test(k)) o[k] = quitarSensibles_(x[k]);
    });
    return o;
  }
  return x;
}

// ---------- Datos que llegan de la app ----------

/** Texto limpio y con largo máximo. */
function textoDato_(v, max) {
  var s = vacio_(v) ? '' : String(v).replace(/\s+/g, ' ').trim();
  return s.length > (max || 300) ? s.slice(0, max || 300) : s;
}

var MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** '20-dic-2026', para los textos que lee una persona. Sin fecha: `vacia` o 'sin fecha'. */
function fechaTexto_(f, vacia) {
  var p = String(soloFecha_(f) || '').split('-');
  return p.length < 3 ? (vacia === undefined ? 'sin fecha' : vacia) : Number(p[2]) + '-' + MESES_CORTOS[Number(p[1]) - 1] + '-' + p[0];
}

/** Fecha de negocio 'yyyy-mm-dd'. Vacía = hoy. No acepta fechas futuras (salvo opts.futura). */
function fechaDato_(v, nombre, opts) {
  opts = opts || {};
  if (vacio_(v)) return opts.vacia ? '' : hoyISO_();
  var f = soloFecha_(v);
  if (f && new Date(Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8))).getUTCDate() !== +f.slice(8)) f = null; // 31 de febrero
  if (!f || f < '2020-01-01' || f > '2100-12-31') throw err_('VALIDATION', 'La fecha' + (nombre ? ' ' + nombre : '') + ' no es válida.');
  if (!opts.futura && f > hoyISO_()) throw err_('VALIDATION', 'La fecha' + (nombre ? ' ' + nombre : '') + ' no puede ser futura.');
  return f;
}

/** Valor de dinero > 0 (o ≥ 0 con opts.cero). En pesos se redondea a entero; con opts.decimales, a esos decimales. */
function montoDato_(v, nombre, opts) {
  opts = opts || {};
  var n = num_(v), cero = opts.cero && /^[\s$]*(0+([.,]0*)?|[.,]0+)\s*$/.test(String(v)); // num_ da 0 cuando no entiende lo escrito: "abc" no es cero
  if (vacio_(v) || !isFinite(n) || n < 0 || (n === 0 && !cero)) throw err_('VALIDATION', 'Escriba ' + (nombre || 'el valor') + (opts.cero ? '.' : ' (mayor que cero).'));
  if (n > 1e12) throw err_('VALIDATION', 'Revise ' + (nombre || 'el valor') + ': es demasiado grande.');
  n = redondear_(n, opts.decimales || 0);
  if (n === 0 && !opts.cero) throw err_('VALIDATION', 'Escriba ' + (nombre || 'el valor') + ' (mayor que cero).');
  return n;
}

function redondear_(n, decimales) {
  var f = Math.pow(10, decimales || 0);
  return Math.round((num_(n) + (n < 0 ? -1e-9 : 1e-9)) * f) / f;
}

function sumarDias_(fecha, dias) {
  var p = String(fecha).split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + Math.round(dias) * 86400000);
  return d.toISOString().slice(0, 10);
}

/** Fila de una pestaña por id, o error claro. */
function exigir_(tabla, id, nombre) {
  if (typeof id === 'object') id = ''; // algo mal armado no es un código: "Falta indicar…"
  var f = vacio_(id) ? null : buscar_(tabla, 'id', String(id).trim());
  if (!f) throw err_('VALIDATION', vacio_(id) ? 'Falta indicar ' + nombre + '.' : 'No existe ' + nombre + ' ' + id + '.');
  return f;
}

function anulado_(r) { return bool_(r.anulado) || bool_(r.anulada) || norm_(r.estado) === 'anulada' || norm_(r.estado) === 'anulado'; }

function porFecha_(a, b) {
  if (a.fecha !== b.fecha) {
    var fa = soloFecha_(a.fecha) || '9999-99-99', fb = soloFecha_(b.fecha) || '9999-99-99'; // sin fecha al final
    if (fa !== fb) return fa < fb ? -1 : 1;
  }
  return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
}
