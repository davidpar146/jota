/**
 * JOTA fase 1 - Acceso a la hoja JOTA_DB por encabezado.
 * Cada petición lee una pestaña una sola vez (caché en memoria por petición).
 * Las escrituras deben ir dentro de conLock_().
 */

var DB_ = { cache: {}, ss: null };

function ss_() {
  if (DB_.ss) return DB_.ss;
  DB_.ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActive();
  if (!DB_.ss) throw err_('INTERNAL', 'No se encontró la hoja JOTA_DB.');
  return DB_.ss;
}

function reiniciarCache_() { DB_.cache = {}; }

/**
 * Lee una pestaña completa.
 * @return {{nombre:string, hoja:Object, enc:string[], filas:Object[]}} cada fila trae _fila (número real en la hoja).
 */
function tabla_(nombre) {
  if (DB_.cache[nombre]) return DB_.cache[nombre];
  var hoja = ss_().getSheetByName(nombre);
  if (!hoja) throw err_('INTERNAL', 'Falta la pestaña "' + nombre + '". Ejecute setup().');
  var valores = hoja.getDataRange().getValues();
  var enc = (valores[0] || []).map(function (h) { return String(h).trim(); });
  var filas = [];
  for (var i = 1; i < valores.length; i++) {
    var fila = valores[i], vacia = true, o = { _fila: i + 1 };
    for (var j = 0; j < enc.length; j++) {
      if (!enc[j]) continue;
      var v = celdaATexto_(fila[j]);
      if (v !== '' && v !== null && v !== undefined) vacia = false;
      o[enc[j]] = (v === null || v === undefined) ? '' : v;
    }
    if (!vacia) filas.push(o);
  }
  var t = { nombre: nombre, hoja: hoja, enc: enc, filas: filas };
  DB_.cache[nombre] = t;
  return t;
}

function filas_(nombre) { return tabla_(nombre).filas; }

function buscar_(nombre, campo, valor) {
  var f = filas_(nombre);
  for (var i = 0; i < f.length; i++) if (String(f[i][campo]) === String(valor)) return f[i];
  return null;
}

function mapa_(nombre, campo) {
  var m = {};
  filas_(nombre).forEach(function (r) { m[String(r[campo || 'id'])] = r; });
  return m;
}

function aCelda_(v) {
  if (v === undefined || v === null) return '';
  return v;
}

/** Agrega una fila (en el orden de los encabezados reales de la hoja). Devuelve el objeto guardado. */
function insertar_(nombre, obj) {
  var t = tabla_(nombre);
  var fila = t.enc.map(function (h) { return h ? aCelda_(obj[h]) : ''; });
  t.hoja.appendRow(fila);
  var guardado = {};
  t.enc.forEach(function (h) { if (h) guardado[h] = aCelda_(obj[h]); });
  guardado._fila = t.hoja.getLastRow();
  t.filas.push(guardado);
  return guardado;
}

/** Actualiza campos de una fila ya leída. Devuelve la fila nueva. */
function actualizar_(nombre, filaObj, cambios) {
  var t = tabla_(nombre);
  Object.keys(cambios).forEach(function (k) {
    if (t.enc.indexOf(k) === -1) throw err_('INTERNAL', 'La pestaña ' + nombre + ' no tiene la columna ' + k + '.');
    filaObj[k] = aCelda_(cambios[k]);
  });
  var valores = t.enc.map(function (h) { return h ? aCelda_(filaObj[h]) : ''; });
  t.hoja.getRange(filaObj._fila, 1, 1, valores.length).setValues([valores]);
  return filaObj;
}

/** Copia sin la llave interna _fila. */
function limpio_(o) {
  if (!o) return o;
  var c = {};
  Object.keys(o).forEach(function (k) { if (k !== '_fila') c[k] = o[k]; });
  return c;
}

/** Parámetros como objeto clave → valor. */
function parametros_() {
  var p = {};
  filas_('parametros').forEach(function (r) { p[String(r.clave).trim()] = r.valor; });
  return p;
}

function parametroNum_(clave, defecto) {
  var p = parametros_();
  return vacio_(p[clave]) ? defecto : num_(p[clave]);
}

/**
 * Siguiente id con prefijo (EQ-000123). Usa contador_<PREFIJO> en parametros.
 * Si el contador falta o está en 0, parte del mayor id existente en la pestaña.
 * Debe llamarse dentro de conLock_().
 */
function siguienteId_(prefijo) {
  var clave = 'contador_' + prefijo;
  var fila = buscar_('parametros', 'clave', clave);
  var n = fila ? num_(fila.valor) : 0;
  if (!(n > 0)) {
    var re = new RegExp('^' + prefijo + '-(\\d+)$');
    filas_(PREFIJOS[prefijo]).forEach(function (r) {
      var m = String(r.id).match(re);
      if (m && Number(m[1]) > n) n = Number(m[1]);
    });
  }
  n = n + 1;
  if (fila) actualizar_('parametros', fila, { valor: n });
  else insertar_('parametros', { clave: clave, valor: n, nota: 'Último número usado para ids ' + prefijo + '-' });
  var s = String(n);
  while (s.length < 6) s = '0' + s;
  return prefijo + '-' + s;
}

/** n ids seguidos con prefijo, actualizando el contador una sola vez. Dentro de conLock_(). */
function siguientesIds_(prefijo, n) {
  if (n <= 0) return [];
  var primero = siguienteId_(prefijo);                     // deja el contador en el primero
  var base = Number(primero.split('-')[1]);
  if (n > 1) {
    var fila = buscar_('parametros', 'clave', 'contador_' + prefijo);
    actualizar_('parametros', fila, { valor: base + n - 1 });
  }
  var out = [];
  for (var i = 0; i < n; i++) { var s = String(base + i); while (s.length < 6) s = '0' + s; out.push(prefijo + '-' + s); }
  return out;
}

/** Agrega varias filas con una sola escritura. Devuelve los objetos guardados. */
function insertarVarios_(nombre, objs) {
  if (!objs.length) return [];
  var t = tabla_(nombre);
  var filas = objs.map(function (obj) { return t.enc.map(function (h) { return h ? aCelda_(obj[h]) : ''; }); });
  var inicio = t.hoja.getLastRow() + 1;
  t.hoja.getRange(inicio, 1, filas.length, t.enc.length).setValues(filas);
  return objs.map(function (obj, i) {
    var g = {};
    t.enc.forEach(function (h) { if (h) g[h] = aCelda_(obj[h]); });
    g._fila = inicio + i;
    t.filas.push(g);
    return g;
  });
}

/** Ejecuta fn con el bloqueo del script; relee la hoja al entrar. */
function conLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw err_('CONFLICT', 'El sistema está ocupado con otro cambio. Intente de nuevo en unos segundos.');
  try {
    reiniciarCache_();
    var r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally {
    lock.releaseLock();
  }
}
