/**
 * JOTA - Acceso a la hoja JOTA_DB por encabezado.
 * - Cada petición lee una pestaña una sola vez (caché en memoria por petición).
 * - Las escrituras van dentro de conLock_(). Ahí se acumulan en memoria y se guardan todas juntas al final:
 *   si algo falla a mitad de camino no queda nada a medias, y cada pestaña se escribe de una sola vez.
 *   Si es Google el que falla al escribir, lo que faltó lo termina la petición siguiente (terminarPendiente_).
 */

var DB_ = { cache: {}, ss: null, enLock: false, nombres: null, diario: null };
/** Operación en curso (para no repetir un guardado si el celular reintenta). La llena manejar_(). */
var OP_ = null;

function ss_() {
  if (DB_.ss) return DB_.ss;
  DB_.ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActive();
  if (!DB_.ss) throw err_('INTERNAL', 'No se encontró la hoja JOTA_DB.');
  return DB_.ss;
}

function reiniciarCache_() { DB_.cache = {}; DB_.nombres = null; }

/** Datos básicos de la pestaña (encabezados y última fila), sin leer las filas. */
function tablaLigera_(nombre) {
  if (DB_.cache[nombre]) return DB_.cache[nombre];
  var hoja = ss_().getSheetByName(nombre);
  if (!hoja) throw err_('INTERNAL', 'Falta la pestaña "' + nombre + '". Ejecute instalar().');
  var ancho = Math.max(hoja.getLastColumn(), 1);
  var enc = hoja.getRange(1, 1, 1, ancho).getValues()[0].map(function (h) { return String(h).trim(); });
  var ultima = Math.max(hoja.getLastRow(), 1);
  var t = { nombre: nombre, hoja: hoja, enc: enc, filas: [], completa: false, ultima: ultima, nuevas: [], sucias: {}, maxId: {} };
  DB_.cache[nombre] = t;
  return t;
}

/**
 * Lee una pestaña completa.
 * @return {{nombre:string, hoja:Object, enc:string[], filas:Object[]}} cada fila trae _fila (número real en la hoja).
 */
function tabla_(nombre) {
  var previa = DB_.cache[nombre];
  if (previa && previa.completa) return previa;
  var hoja = previa ? previa.hoja : ss_().getSheetByName(nombre);
  if (!hoja) throw err_('INTERNAL', 'Falta la pestaña "' + nombre + '". Ejecute instalar().');
  var valores = hoja.getDataRange().getValues();
  var enc = (valores[0] || []).map(function (h) { return String(h).trim(); });
  var filas = leerFilas_(nombre, enc, valores.slice(1), 2);
  var t = previa || { nombre: nombre, hoja: hoja, nuevas: [], sucias: {}, maxId: {} };
  if (!previa) t.ultima = Math.max(valores.length, 1);
  t.enc = enc;
  t.filas = previa ? filas.concat(previa.nuevas) : filas; // lo agregado en esta petición y aún sin guardar
  t.completa = true;
  DB_.cache[nombre] = t;
  return t;
}

/** Columnas que guardan fechas (como texto 'yyyy-mm-dd' o 'yyyy-mm-dd hh:mm'). */
var COLUMNA_FECHA = /^fecha|_fecha$|^vence$|^creado$/;

/**
 * Valores leídos de la hoja → objetos {columna: valor, _fila}. `primera` es el número en la hoja de la primera fila.
 * Se saltan las filas sin datos: no cuentan las columnas que el dueño agregó (una fórmula arrastrada hasta abajo) ni las casillas sin marcar.
 */
function leerFilas_(nombre, enc, valores, primera) {
  var propias = ESQUEMA[nombre] || enc, cols = [], out = [];
  enc.forEach(function (h, j) { if (h) cols.push({ j: j, h: h, propia: propias.indexOf(h) !== -1, fecha: COLUMNA_FECHA.test(h) }); });
  for (var i = 0; i < valores.length; i++) {
    var fila = valores[i], vacia = true, o = { _fila: primera + i };
    for (var k = 0; k < cols.length; k++) {
      var c = cols[k], v = fila[c.j];
      if (v === null || v === undefined) v = '';
      if (v !== '') {
        if (typeof v === 'object') v = celdaATexto_(v);
        else if (c.fecha) v = fechaEscrita_(v);
        if (c.propia && v !== false) vacia = false;
      }
      o[c.h] = v;
    }
    if (!vacia) out.push(o);
  }
  return out;
}

/**
 * Recorre de lo más nuevo a lo más viejo una pestaña que solo crece (avisos, bitácora, tasas). fn(fila) devuelve false para parar.
 * Lee primero las últimas `tanda` filas y solo si no alcanzan lee el resto: con dos años de uso son miles de filas para mostrar unas pocas.
 * Es solo para mirar: para cambiar una fila hay que tomarla de filas_().
 */
function desdeElFinal_(nombre, tanda, fn) {
  var t = tablaLigera_(nombre), i, f, desde = t.ultima - tanda + 1;
  if (!t.completa && !t.nuevas.length && desde > 2) {
    f = leerFilas_(nombre, t.enc, t.hoja.getRange(desde, 1, tanda, t.enc.length).getValues(), desde);
    for (i = f.length - 1; i >= 0; i--) if (fn(f[i]) === false) return;
  } else desde = Infinity;
  f = tabla_(nombre).filas;
  for (i = f.length - 1; i >= 0; i--) if (f[i]._fila < desde && fn(f[i]) === false) return;
}

function filas_(nombre) { return tabla_(nombre).filas; }

function buscar_(nombre, campo, valor) {
  var f = filas_(nombre);
  for (var i = 0; i < f.length; i++) if (String(f[i][campo]) === String(valor)) return f[i];
  return null;
}

// Sin llaves heredadas: un id inventado como "constructor" o "__proto__" debe ser "no existe", no un objeto de JavaScript.
function mapa_(nombre, campo) {
  var m = Object.create(null);
  filas_(nombre).forEach(function (r) { m[String(r[campo || 'id'])] = r; });
  return m;
}

/** Filas agrupadas por el valor de una columna: {valor: [filas]}. */
function grupos_(nombre, campo) {
  var g = Object.create(null);
  filas_(nombre).forEach(function (r) { var k = String(r[campo]); (g[k] = g[k] || []).push(r); });
  return g;
}

function aCelda_(v) {
  if (v === undefined || v === null) return '';
  return v;
}

/**
 * Valor tal como se escribe en la celda: evita que Sheets convierta textos en fórmulas, fechas o números.
 * En parametros.valor (columna sin formato de texto) el apóstrofo inicial le dice a Sheets "esto es texto".
 */
function paraHoja_(v, columna, pestana) {
  if (typeof v !== 'string' || v === '') return v;
  if (pestana === 'parametros' && columna === 'valor') return /^['=+@-]|^\d/.test(v) ? "'" + v : v;
  return /^[=+@-]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? ' ' + v : v;
}

/**
 * Tramos seguidos de columnas conocidas: [[desde, hasta]] (contando desde 0). Solo ahí se escribe:
 * una columna que el dueño agregó a mano, con notas o fórmulas, no se toca.
 */
function tramos_(nombre, enc) {
  var propias = ESQUEMA[nombre] || enc, out = [];
  enc.forEach(function (h, j) {
    if (!h || propias.indexOf(h) === -1) return;
    var u = out[out.length - 1];
    if (u && u[1] === j - 1) u[1] = j; else out.push([j, j]);
  });
  return out;
}

/** Lo que hay que escribir para guardar estas filas seguidas: [{hoja, fila, col, valores}]. Una celda que no cabe en la hoja se rechaza antes de escribir nada. */
function escriturasDe_(t, inicio, objs) {
  return tramos_(t.nombre, t.enc).map(function (c) {
    var cols = t.enc.slice(c[0], c[1] + 1);
    return {
      hoja: t.hoja, fila: inicio, col: c[0] + 1,
      valores: objs.map(function (o) {
        return cols.map(function (h) {
          var v = paraHoja_(aCelda_(o[h]), h, t.nombre);
          if (typeof v === 'string' && v.length > MAX_CELDA) throw err_('VALIDATION', 'Uno de los textos es demasiado largo. No se guardó nada: acórtelo o hágalo por partes.');
          return v;
        });
      })
    };
  });
}

var MAX_CELDA = 50000; // caracteres que admite una celda

/** Se asegura de que la hoja tenga filas hasta `ultima` (una hoja nueva trae 1.000). */
function asegurarFilas_(hoja, ultima) {
  var max = hoja.getMaxRows();
  if (ultima > max) hoja.insertRowsAfter(max, ultima - max + 500);
}

/** Agrega una fila (en el orden de los encabezados reales de la hoja). Devuelve el objeto guardado. */
function insertar_(nombre, obj) { return insertarVarios_(nombre, [obj])[0]; }

/** Agrega varias filas con una sola escritura. Devuelve los objetos guardados. */
function insertarVarios_(nombre, objs) {
  if (!objs.length) return [];
  var t = tablaLigera_(nombre);
  var guardados = objs.map(function (obj) {
    var g = {};
    t.enc.forEach(function (h) { if (h) g[h] = aCelda_(obj[h]); });
    g._fila = ++t.ultima;
    t.nuevas.push(g);
    if (t.completa) t.filas.push(g);
    return g;
  });
  if (DB_.diario) DB_.diario.push({ t: t, nuevas: objs.length });
  t.valores = null;
  if (!DB_.enLock) volcar_();
  return guardados;
}

/** Actualiza campos de una fila ya leída. Devuelve la fila nueva. */
function actualizar_(nombre, filaObj, cambios) {
  var t = tabla_(nombre), claves = Object.keys(cambios), antes = {};
  if (!filaObj._fila) throw err_('INTERNAL', 'Se intentó cambiar una fila de ' + nombre + ' que no está en la hoja.');
  claves.forEach(function (k) {
    if (t.enc.indexOf(k) === -1) throw err_('INTERNAL', 'La pestaña ' + nombre + ' no tiene la columna ' + k + '.');
    antes[k] = filaObj[k];
  });
  if (DB_.diario) DB_.diario.push({ t: t, fila: filaObj, antes: antes, sucia: !!t.sucias[filaObj._fila] });
  claves.forEach(function (k) { filaObj[k] = aCelda_(cambios[k]); });
  t.valores = null;
  if (t.nuevas.indexOf(filaObj) === -1) t.sucias[filaObj._fila] = filaObj;
  if (!DB_.enLock) volcar_();
  return filaObj;
}

/**
 * Qué se escribe después de lo demás, y en qué orden. Si Google falla en medio y la persona repite el guardado (o sube otra vez el Excel), nada queda dos veces:
 * primero van los equipos, que ya vendidos no se venden otra vez (si su factura no alcanzó a quedar, sí: ventaAMedias_); luego los renglones y su factura
 * (una factura que se ve siempre tiene sus equipos), los pagos y la caja; y de última "cargas" (lo que ya entró del Excel), para que al repetir se vea
 * lo que falta en vez de darlo por cargado. No puede depender de qué pestaña se leyó primero: eso cambia con cualquier ajuste.
 */
var DB_ORDEN = ['venta_lineas', 'ventas', 'abonos', 'aplicacion_abonos', 'movimientos_caja', 'bitacora', 'notificaciones', 'cargas'];
/** Antes que todo va "parametros", con el último número usado: así el número de algo que quedó a medias nunca se le pone a otra cosa (que falte uno no importa). */
function dbTurno_(nombre) { return nombre === 'parametros' ? -2 : DB_ORDEN.indexOf(nombre); }

/**
 * Guarda en la hoja todo lo acumulado: filas nuevas en un bloque y filas cambiadas por bloques seguidos.
 * Primero prepara y pregunta lo que haga falta; después escribe todo seguido, sin leer en medio: así Google lo junta
 * y lo guarda de una vez (más rápido, y sin dejar unas pestañas guardadas y otras no).
 */
function volcar_() {
  DB_.faltan = null;
  var escrituras = [], tablas = Object.keys(DB_.cache).sort(function (a, b) { return dbTurno_(a) - dbTurno_(b); }).map(function (n) { return DB_.cache[n]; });
  tablas.forEach(function (t) {
    var cambiadas = Object.keys(t.sucias).map(Number).sort(function (a, b) { return a - b; });
    if (cambiadas.length) {
      var porFila = {};
      t.filas.forEach(function (r) { porFila[r._fila] = r; });
      Object.keys(t.sucias).forEach(function (k) { porFila[k] = t.sucias[k]; });
      bloques_(cambiadas, t.enc.length).forEach(function (b) {
        var objs = [];
        for (var f = b[0]; f <= b[1]; f++) objs.push(porFila[f] || {});
        escrituras = escrituras.concat(escriturasDe_(t, b[0], objs));
      });
    }
    if (t.nuevas.length) escrituras = escrituras.concat(escriturasDe_(t, t.nuevas[0]._fila, t.nuevas).map(function (e) { e.nuevas = true; return e; }));
  });
  for (var quedan = 2; ; quedan--) {
    try { escribir_(escrituras); break; } catch (x) {
      if (!quedan) { DB_.faltan = escrituras; throw x; }
      console.warn('Google falló al escribir; se intenta otra vez: ' + x);
      Utilities.sleep(quedan === 2 ? 1000 : 3000);
    }
  }
  tablas.forEach(function (t) { t.sucias = {}; t.nuevas = []; });
  return escrituras.length > 0;
}

/** Escribe en la hoja, todo seguido. Son celdas con su valor final: si Google falla, escribirlas otra vez no repite nada. */
function escribir_(escrituras) {
  escrituras.forEach(function (e) { if (e.nuevas) asegurarFilas_(e.hoja, e.fila + e.valores.length - 1); });
  escrituras.forEach(function (e) { e.hoja.getRange(e.fila, e.col, e.valores.length, e.valores[0].length).setValues(e.valores); });
  SpreadsheetApp.flush();
}

/**
 * Google no dejó escribir ni insistiendo: lo que faltaba queda anotado 20 minutos con la clave de ese guardado, y lo termina la petición siguiente, sea de quien sea.
 * → false si no se pudo anotar (es muy largo): entonces solo queda revisar a mano.
 */
function anotarPendiente_() {
  try {
    if (!DB_.faltan || !cachePoner_('por_escribir', JSON.stringify({ op: OP_, hora: Date.now(), celdas: DB_.faltan.map(function (e) {
      return { hoja: e.hoja.getName(), fila: e.fila, col: e.col, valores: e.valores, nuevas: e.nuevas };
    }) }), 1200)) return false;
    CacheService.getScriptCache().remove('esquema'); // para que también lo termine una petición que solo consulta (asegurarEsquema_)
    return true;
  } catch (x) { console.error('sin anotar lo que faltaba: ' + x); return false; }
}

/**
 * Termina lo que otra petición no alcanzó a escribir. Va antes que cualquier otro cambio: mientras tanto nadie ha escrito en la hoja.
 * Si Google sigue fallando, durante un minuto no se guarda nada más; después se deja como quedó, porque no era una falla de un momento.
 */
function terminarPendiente_() {
  var s = cacheLeer_('por_escribir'), p = s ? JSON.parse(s) : { celdas: [] }, bien = false;
  if (s === null) return;
  try {
    p.celdas.forEach(function (c) { c.hoja = ss_().getSheetByName(c.hoja); });
    bien = p.celdas.every(mismasFilas_);
    if (bien) escribir_(p.celdas); else console.error('no se terminó un guardado: cambiaron las filas de la hoja');
  } catch (x) {
    if (Date.now() - p.hora < 60000) throw p.op === OP_ ? sinConfirmar_('RED') : ocupado_(); // lo de quien pide ahora no se ha tocado
    console.error('no se terminó un guardado: ' + x);
    bien = false;
  }
  CacheService.getScriptCache().remove('por_escribir');
  if (bien && p.op) marcarOp_(p.op, { ok: true, data: null });
}

/** ¿Siguen ahí las mismas filas? Compara su código, que va en la primera columna: si alguien borró o movió filas a mano, no se escribe encima. */
function mismasFilas_(c) {
  if (c.col > 1) return true;
  var n = Math.min(c.valores.length, c.hoja.getLastRow() - c.fila + 1), hay = n > 0 ? c.hoja.getRange(c.fila, 1, n, 1).getValues() : [];
  return c.valores.every(function (v, i) { var id = hay[i] ? String(hay[i][0]) : ''; return id === String(v[0]) || (c.nuevas && !id); });
}

/** RED = quedó anotado y se termina solo: la app conserva la clave y, si la persona lo repite, no queda dos veces. */
function sinConfirmar_(codigo) {
  var e = err_(codigo, 'Google no confirmó el guardado. Antes de repetirlo, actualice la pantalla y revise si ya quedó.');
  e.sinConfirmar = true; // al asistente este mensaje le llega igual: si le dijera "intente de nuevo", lo guardaría dos veces
  return e;
}

/**
 * Une en bloques [desde, hasta] las filas que están seguidas o cerca: volver a escribir unas 300 celdas cuesta menos que otra escritura.
 * Si quedan más de 6 bloques, une también las que están más lejos.
 */
function bloques_(filas, columnas) {
  function unir(hueco) {
    var out = [];
    filas.forEach(function (f) {
      var u = out[out.length - 1];
      if (u && f - u[1] <= hueco) u[1] = f; else out.push([f, f]);
    });
    return out;
  }
  var b = unir(Math.max(1, Math.floor(300 / (columnas || 300))));
  [60, 400].forEach(function (hueco) { if (b.length > 6) b = unir(hueco); });
  return b;
}

/** Copia sin la llave interna _fila. */
function limpio_(o) {
  if (!o) return o;
  var c = {};
  Object.keys(o).forEach(function (k) { if (k !== '_fila') c[k] = o[k]; });
  return c;
}

/** Parámetros como objeto clave → valor. Se arma una vez y se rehace si alguno cambia. */
function parametros_() {
  var t = tabla_('parametros');
  if (!t.valores) {
    t.valores = {};
    t.filas.forEach(function (r) { t.valores[String(r.clave).trim()] = r.valor; });
  }
  return t.valores;
}

function parametroNum_(clave, defecto) {
  var p = parametros_();
  return vacio_(p[clave]) ? defecto : num_(p[clave]);
}

function parametroTexto_(clave, defecto) {
  var p = parametros_();
  return vacio_(p[clave]) ? (defecto || '') : String(p[clave]).trim();
}

/** Mayor número usado en los ids de una pestaña (solo si ya está leída completa). */
function maximoId_(prefijo) {
  var t = DB_.cache[PREFIJOS[prefijo]];
  if (!t || !t.completa) return 0;
  if (t.maxId[prefijo] === undefined) {
    var re = new RegExp('^' + prefijo + '-(\\d+)$'), n = 0;
    t.filas.forEach(function (r) { var m = String(r.id).match(re); if (m && Number(m[1]) > n) n = Number(m[1]); });
    t.maxId[prefijo] = n;
  }
  return t.maxId[prefijo];
}

function idConPrefijo_(prefijo, n) {
  var s = String(n);
  while (s.length < 6) s = '0' + s;
  return prefijo + '-' + s;
}

/**
 * Siguiente id con prefijo (EQ-000123). Usa contador_<PREFIJO> en parametros y nunca repite uno que ya esté en la pestaña.
 * Debe llamarse dentro de conLock_().
 */
function siguienteId_(prefijo) { return siguientesIds_(prefijo, 1)[0]; }

/** n ids seguidos con prefijo. Dentro de conLock_(). */
function siguientesIds_(prefijo, n) {
  if (n <= 0) return [];
  if (!PREFIJOS[prefijo]) throw err_('INTERNAL', 'Falta el prefijo de id ' + prefijo + '.');
  var clave = 'contador_' + prefijo;
  var fila = buscar_('parametros', 'clave', clave);
  var ultimo = fila ? num_(fila.valor) : 0;
  if (!(ultimo > 0)) tabla_(PREFIJOS[prefijo]); // sin contador: parte del mayor id que haya
  ultimo = Math.max(ultimo, maximoId_(prefijo));
  if (fila) actualizar_('parametros', fila, { valor: ultimo + n });
  else insertar_('parametros', { clave: clave, valor: ultimo + n, nota: 'Último número usado para ids ' + prefijo + '-' });
  var out = [];
  for (var i = 1; i <= n; i++) out.push(idConPrefijo_(prefijo, ultimo + i));
  return out;
}

/**
 * Ejecuta fn con el bloqueo del script. Relee la hoja al entrar y guarda todo junto al salir;
 * si fn lanza un error no se escribe nada (salvo lo que haga error.alFallar(), para dejar constancia de un intento rechazado).
 * Si ya hay un bloqueo tomado (llamada anidada), solo ejecuta fn.
 * espera: cuánto aguarda el turno (ms). Si no le toca, error.ocupado = true: no se hizo nada y se puede repetir lo mismo.
 */
function conLock_(fn, espera) {
  if (DB_.enLock) return fn();
  var lock = LockService.getScriptLock(), guardando = false;
  if (!lock.tryLock(espera || 20000)) throw ocupado_();
  try {
    terminarPendiente_();
    if (OP_) {
      var previa = respuestaOp_(OP_);
      if (previa) { var rep = err_('REPETIDA', 'Ya estaba guardado.'); rep.respuesta = previa; throw rep; }
    }
    reiniciarCache_();
    DB_.enLock = true;
    var r = fn();
    guardando = true;
    var escribio = volcar_();
    guardando = false;
    if (OP_ && escribio) marcarOp_(OP_, { ok: true, data: null, pendiente: true }); // la respuesta la guarda manejar_ al terminar; si no alcanza, al menos no se repite
    return r;
  } catch (e) {
    reiniciarCache_(); // lo acumulado no se guardó: se descarta también de la memoria
    if (e && typeof e.alFallar === 'function') { // lo único que sí queda: el aviso de un intento rechazado
      try { DB_.enLock = true; e.alFallar(); volcar_(); } catch (x) { console.error('aviso del intento sin guardar: ' + x); reiniciarCache_(); }
    }
    if (guardando && !(e && e.apiCode)) { // Google falló mientras guardaba: no se sabe si alcanzó
      console.error('guardando: ' + (e && e.stack || e));
      throw sinConfirmar_(anotarPendiente_() ? 'RED' : 'INTERNAL');
    }
    throw e;
  } finally {
    DB_.enLock = false;
    lock.releaseLock();
  }
}

function ocupado_() {
  var e = err_('CONFLICT', 'El sistema está ocupado con otro cambio. Intente de nuevo en unos segundos.');
  e.ocupado = true;
  return e;
}

/** Ejecuta fn como si fuera a guardar, pero al final lo descarta todo (vista previa). No toma el turno: nadie espera por alguien que solo está mirando. */
function ensayo_(fn) {
  reiniciarCache_();
  DB_.enLock = true;
  try { return fn(); } finally { DB_.enLock = false; reiniciarCache_(); }
}

/**
 * Ejecuta fn dentro de un guardado en grupo; si falla, deshace en memoria solo lo que hizo fn.
 * → {ok:true, valor} o {ok:false, error}. Mientras corre, insertarVarios_ y actualizar_ anotan en DB_.diario cómo devolver cada cambio.
 */
function intentar_(fn) {
  var diario = DB_.diario, mio = diario || [], marca = mio.length;
  DB_.diario = mio;
  try {
    return { ok: true, valor: fn() };
  } catch (e) {
    while (mio.length > marca) deshacer_(mio.pop());
    DB_.nombres = null;
    return { ok: false, error: e };
  } finally {
    DB_.diario = diario;
  }
}

/** Devuelve un cambio anotado en el diario. Se llama del último al primero. */
function deshacer_(c) {
  var t = c.t;
  if (c.nuevas) {
    t.nuevas.splice(-c.nuevas).forEach(function (g) { var i = t.completa ? t.filas.lastIndexOf(g) : -1; if (i !== -1) t.filas.splice(i, 1); });
    t.ultima -= c.nuevas;
  } else {
    Object.keys(c.antes).forEach(function (k) { c.fila[k] = c.antes[k]; });
    if (!c.sucia) delete t.sucias[c.fila._fila];
  }
  t.maxId = {};
  t.valores = null;
}

// ---------- Guardados que no se repiten ----------
// La app manda `op` (un número único por formulario). Si la red falla y se reintenta con el mismo `op`,
// el servidor devuelve la respuesta anterior en lugar de guardar dos veces.

/** Respuesta de una operación que ya se hizo, o null. Con pendiente:true ya quedó en la hoja, pero la primera petición todavía está armando su respuesta. */
function respuestaOp_(op) {
  var s = cacheLeer_('op_' + op);
  return s === null ? null : s ? JSON.parse(s) : { ok: true, data: null }; // Google borró una parte: lo que importa es no guardar dos veces
}

/** Guarda la respuesta. Si es demasiado larga, al menos que ya se hizo. */
function marcarOp_(op, respuesta) {
  try {
    if (!cachePoner_('op_' + op, JSON.stringify(respuesta), DURACION_SESION_SEG)) cachePoner_('op_' + op, '{"ok":true,"data":null}', DURACION_SESION_SEG);
  } catch (e) { console.warn('op sin guardar: ' + e); }
}

/** Guarda un texto largo en partes de 90.000 caracteres (cada valor de CacheService admite 100 KB). false si no cabe en 10. */
function cachePoner_(clave, s, segundos) {
  var partes = Math.ceil((s.length + 3) / 90000), cache = CacheService.getScriptCache();
  if (partes > 10) return false;
  s = partes + '|' + s;
  for (var i = partes - 1; i >= 0; i--) cache.put(clave + (i ? '_' + i : ''), s.slice(i * 90000, (i + 1) * 90000), segundos);
  return true;
}

/** Texto guardado con cachePoner_: null si no está, '' si Google borró una de sus partes. */
function cacheLeer_(clave) {
  var cache = CacheService.getScriptCache(), s = cache.get(clave), i, parte;
  if (!s) return null;
  for (i = 1; i < parseInt(s, 10); i++) {
    parte = cache.get(clave + '_' + i);
    if (!parte) return '';
    s += parte;
  }
  return s.slice(s.indexOf('|') + 1);
}
