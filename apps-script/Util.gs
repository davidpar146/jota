/**
 * JOTA fase 1 - Utilidades: errores, fechas, números y textos.
 */

/** Crea un error de la API con código del contrato (AUTH|FORBIDDEN|VALIDATION|CONFLICT|INTERNAL). */
function err_(code, mensaje) {
  var e = new Error(mensaje);
  e.apiCode = code;
  return e;
}

function ahora_() {
  if (RELOJ_ !== null && RELOJ_ !== undefined && RELOJ_ !== '') return new Date(RELOJ_);
  return new Date();
}

/** 'yyyy-mm-dd hh:mm' en hora de Bogotá. */
function ahoraISO_() {
  return Utilities.formatDate(ahora_(), ZONA, 'yyyy-MM-dd HH:mm');
}

/** 'yyyy-mm-dd' en hora de Bogotá. */
function hoyISO_() {
  return Utilities.formatDate(ahora_(), ZONA, 'yyyy-MM-dd');
}

function esFecha_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

/** Normaliza un valor de celda leído de la hoja. Las fechas se vuelven texto ISO. */
function celdaATexto_(v) {
  if (esFecha_(v)) {
    var hm = Utilities.formatDate(v, ZONA, 'HH:mm');
    return Utilities.formatDate(v, ZONA, hm === '00:00' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm');
  }
  return v;
}

/** Devuelve la parte 'yyyy-mm-dd' de un texto de fecha, o null si no es válida. */
function soloFecha_(v) {
  v = celdaATexto_(v);
  if (v === null || v === undefined) return null;
  var m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  var mes = Number(m[2]), dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return m[1] + '-' + m[2] + '-' + m[3];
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
  // "1.234.567" o "1,234,567" como pesos enteros
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  var n = Number(s);
  return isNaN(n) ? 0 : n;
}

function pesos_(v) { return Math.round(num_(v)); }

function vacio_(v) { return v === null || v === undefined || String(v).trim() === ''; }

function bool_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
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
  return String(v).replace(/[\s\-.]/g, '').toUpperCase();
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
      if (CLAVES_SENSIBLES.indexOf(k) === -1) o[k] = quitarSensibles_(x[k]);
    });
    return o;
  }
  return x;
}
