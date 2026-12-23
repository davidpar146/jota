/**
 * JOTA - Instalación y actualización de la hoja.
 * setup(): crea pestañas faltantes, agrega al final las columnas que falten (nunca borra datos),
 *          deja como texto las columnas de texto y siembra parámetros, usuarios, medios de pago y categorías.
 * asegurarEsquema_(): lo corre solo, una vez, cuando se publica una versión nueva del servidor.
 * instalarActivadores(): correo y tasa cada 15 min y respaldo diario a las 2 a. m., sin duplicar.
 * instalar(): todo lo anterior más la carpeta de respaldos. Ejecutar una vez desde el editor.
 */

/** Columnas que se guardan como texto plano para que Sheets no las convierta en número o fecha. */
function esColumnaTexto_(h) { return !!h && COLUMNAS_NUMERO.indexOf(h) === -1; }

/**
 * Versión de las pestañas. Lleva cuántas columnas tienen entre todas: si se agrega una en Config.gs y no se sube VERSION_ESQUEMA,
 * la hoja igual se actualiza. Sin esto, lo que se guardara en esa columna se perdería sin avisar.
 */
function versionHoja_() {
  return 'v' + VERSION_ESQUEMA + '-' + Object.keys(ESQUEMA).reduce(function (n, t) { return n + ESQUEMA[t].length; }, 0);
}

/** true si las pestañas ya son de esta versión. */
function hojaAlDia_() {
  return !!ss_().getSheetByName('parametros') && String(parametros_().version_esquema || '') === versionHoja_();
}

/**
 * Primera petición después de publicar: si la hoja es de una versión anterior, guarda una copia y la actualiza.
 * Si entran varios a la vez, lo hace uno solo y los demás esperan a que termine.
 */
function asegurarEsquema_() {
  var cache = CacheService.getScriptCache(), falta = false;
  if (cache.get('esquema') === versionHoja_()) return false;
  if (cache.get('por_escribir')) { // un guardado que Google cortó: se termina antes de mostrar nada. Si no se puede, lo intenta la siguiente
    try { conLock_(function () {}, 5000); } catch (e) { falta = true; }
  }
  if (!hojaAlDia_()) {
    try {
      conLock_(function () { if (!hojaAlDia_()) setup(); }, 75000); // se mira otra vez: pudo actualizarla otro mientras este esperaba
    } catch (e) {
      if (e && e.ocupado) e.message = 'Se está actualizando la hoja a la versión nueva. Espere un minuto y vuelva a entrar.';
      throw e;
    }
  }
  if (!falta) cache.put('esquema', versionHoja_(), DURACION_SESION_SEG);
  return true;
}

function setup() {
  var informe = [];
  function guardar() { volcar_(); SpreadsheetApp.flush(); }
  conLock_(function () {
    var ss = ss_();
    if (ss.getSheetByName('parametros') && !hojaAlDia_()) respaldoAntesDeActualizar_();
    try {
      if (ss.getSpreadsheetTimeZone() !== ZONA) { ss.setSpreadsheetTimeZone(ZONA); informe.push('zona horaria: Bogotá'); }
    } catch (e) { console.warn('zona horaria: ' + e); }
    Object.keys(ESQUEMA).forEach(function (nombre) { prepararPestana_(ss, nombre, informe); });
    reiniciarCache_();
    sembrarParametros_(informe);
    sembrarUsuarios_(informe);
    sembrarCuentas_(informe);
    sembrarCategorias_(informe);
    limpiarNotasDeCarga_(informe);
    recuperarEid_(informe);
    guardar();
    // De últimas, con los datos ya guardados: si algo se corta antes, la próxima petición lo retoma
    fijarParametro_('notas_de_carga', true);
    fijarParametro_('version_esquema', versionHoja_());
    guardar();
  });
  CacheService.getScriptCache().put('esquema', versionHoja_(), DURACION_SESION_SEG);
  informe.forEach(function (l) { console.log(l); });
  return informe;
}

function prepararPestana_(ss, nombre, informe) {
  var enc = ESQUEMA[nombre];
  var hoja = ss.getSheetByName(nombre);
  if (!hoja) {
    hoja = ss.insertSheet(nombre);
    escribirEncabezados_(hoja, enc, 1);
    formatearTexto_(hoja, enc);
    informe.push(nombre + ': creada');
    return;
  }
  var ancho = Math.max(hoja.getLastColumn(), 1);
  var actuales = hoja.getRange(1, 1, 1, ancho).getValues()[0].map(function (h) { return String(h).trim(); });
  if (actuales.every(function (h) { return h === ''; })) {
    escribirEncabezados_(hoja, enc, 1);
    formatearTexto_(hoja, enc);
    informe.push(nombre + ': encabezados escritos');
    return;
  }
  var faltan = enc.filter(function (h) { return actuales.indexOf(h) === -1; });
  var sobran = actuales.filter(function (h) { return h && enc.indexOf(h) === -1; });
  if (faltan.length) { // después de todo lo que haya, aunque la última columna tenga datos sin título
    escribirEncabezados_(hoja, faltan, ancho + 1);
    actuales = actuales.concat(faltan);
    informe.push(nombre + ': se agregaron al final ' + faltan.join(', '));
  }
  if (sobran.length) informe.push(nombre + ': columnas no reconocidas (se dejan) ' + sobran.join(', '));
  textosComoTexto_(hoja, actuales.map(function (h) { return enc.indexOf(h) === -1 ? '' : h; }));
}

function escribirEncabezados_(hoja, enc, colInicio) {
  var fin = colInicio + enc.length - 1;
  if (fin > hoja.getMaxColumns()) hoja.insertColumnsAfter(hoja.getMaxColumns(), fin - hoja.getMaxColumns());
  hoja.getRange(1, colInicio, 1, enc.length).setValues([enc]).setFontWeight('bold');
  hoja.setFrozenRows(1);
}

function letraColumna_(n) {
  var s = '';
  while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - 1 - r) / 26; }
  return s;
}

/** Pone formato de texto a las columnas de texto de toda la hoja (una sola llamada). Las que vienen vacías en `enc` no se tocan. */
function formatearTexto_(hoja, enc) {
  var filas = hoja.getMaxRows(), rangos = [], desde = 0;
  for (var i = 0; i <= enc.length; i++) {
    var esTexto = i < enc.length && esColumnaTexto_(enc[i]);
    if (esTexto && !desde) desde = i + 1;
    if (!esTexto && desde) { rangos.push(letraColumna_(desde) + '1:' + letraColumna_(i) + filas); desde = 0; }
  }
  if (!rangos.length) return;
  try { hoja.getRangeList(rangos).setNumberFormat('@'); } catch (e) { console.warn(hoja.getName() + ' sin formato de texto: ' + e); } // p. ej. si la convirtieron en "tabla" de Google
}

/**
 * Hoja existente: lo que Sheets haya convertido en fecha o número dentro de columnas de texto vuelve a ser texto,
 * y las fechas escritas a mano (1/12/2026) quedan como las lee el sistema. `enc` trae vacías las columnas que no son del sistema.
 */
function textosComoTexto_(hoja, enc) {
  var ultima = hoja.getLastRow(), valores = ultima > 1 ? hoja.getRange(2, 1, ultima - 1, enc.length).getValues() : [], cambiadas = [];
  enc.forEach(function (h, j) {
    if (!esColumnaTexto_(h)) return;
    var cambios = 0, columna = valores.map(function (fila) {
      var v = fila[j], t = esFecha_(v) ? celdaATexto_(v) : typeof v === 'number' ? String(v) : v;
      if ((COLUMNA_FECHA.test(h) || h === 'periodo') && t !== '') t = fechaEscrita_(t);
      if (h === 'periodo') t = String(t).replace(/^(\d{4}-\d\d)-.*$/, '$1'); // '2026-12' que Google tomó como 1 de diciembre
      if (t !== v) cambios++;
      return [paraHoja_(t, h, hoja.getName())];
    });
    if (cambios) cambiadas.push({ col: j + 1, valores: columna });
  });
  formatearTexto_(hoja, enc);
  cambiadas.forEach(function (c) { hoja.getRange(2, c.col, c.valores.length, 1).setValues(c.valores); });
}

/**
 * El EID tiene 32 dígitos y la versión anterior lo guardaba en una columna sin formato de texto: Google lo dejaba como 8.9049E+31.
 * Se recupera de la bitácora del ingreso; si allá no está, se deja vacío (así como quedó no identifica a ningún equipo).
 */
function recuperarEid_(informe) {
  var malos = filas_('equipos').filter(function (e) { return /e\+\d+$/i.test(String(e.eid)); }), eid = {}, n = 0;
  if (!malos.length) return;
  filas_('bitacora').forEach(function (b) {
    var m = b.accion === 'recibirEquipo' && String(b.despues_json).match(/"eid":"(\d{32})"/);
    if (m) eid[String(b.ref_id)] = m[1];
  });
  malos.forEach(function (e) { if (eid[e.id]) n++; actualizar_('equipos', e, { eid: eid[e.id] || '' }); });
  informe.push('equipos: ' + n + ' EID recuperados, ' + (malos.length - n) + ' por volver a leer de la caja');
}

/** parametros: agrega las claves que falten, sin tocar las existentes. */
function sembrarParametros_(informe) {
  var existentes = {}, faltan = [];
  filas_('parametros').forEach(function (r) { existentes[String(r.clave).trim()] = true; });
  parametrosIniciales_().forEach(function (p) { if (!existentes[p[0]]) faltan.push({ clave: p[0], valor: p[1], nota: p[2] }); });
  insertarVarios_('parametros', faltan);
  if (faltan.length) informe.push('parametros: sembradas ' + faltan.map(function (p) { return p.clave; }).join(', '));
}

/**
 * Lo que el Excel de arranque dejó en las notas ("origen EQUIPOS fila 12; SIN COSTO en Excel") no lo entiende nadie y se veía en las fichas, también
 * en las del asistente. Una sola vez se pasa a palabras normales: [lo que decía, lo que queda ('' = se quita)]. El original queda en nota_carga.
 */
var NOTAS_DE_CARGA = [
  [/^(origen|migrado de|abonos? (aplicados|migrado)|sin costo|bodega asumida|imei tambien en|fecha texto|cargados por decisi[oó]n|renombrado)\b.*/i, ''],
  [/^color\s+.*/i, ''],
  [/^fecha (futura|improbable|por confirmar).*/i, 'Fecha por confirmar'],
  [/^antes .*ubicaci[oó]n asumida.*/i, 'Confirmar en qué bodega está'],
  [/^servicio tecnico \(.*?\): lote (\S+).*/i, 'Lote $1'],
  [/^servicio: valor.*/i, ''],
  [/^servicio: (.*)/i, 'Arreglo: $1'],
  [/^defecto: (.*)/i, 'Defecto: $1'],
  [/^sin imei.*/i, 'Falta escribir el IMEI'],
  [/^alias en excel: (.*)/i, 'En el Excel: $1'],
  [/^venta de .* (sin [^:]*): se carga .*/i, 'Confirmar si ya la pagaron ($1)'],
  [/^cuenta corriente.*/i, 'Cuenta corriente'],
  [/^(\d+) cargos$/i, 'Reúne $1 cargos'],
  [/^n[uú]mero (\S+) repetido en el excel.*/i, 'El número $1 estaba repetido en el Excel'],
  [/^se mantiene el saldo recalculado.*/i, 'Saldo por confirmar con el cliente'],
  [/^diferencia vs excel: *([+-])?(.*)/i, 'Difiere del Excel en $1$ $2'],
  [/^advertencia: (.*?),? se carga .*/i, 'Revisar: $1'],
  [/^advertencia: (.*)/i, 'Revisar: $1']
];

function notaDeCarga_(texto, nombre) {
  var partes = [];
  String(texto).split(';').forEach(function (p) {
    p = p.trim();
    for (var i = 0; i < NOTAS_DE_CARGA.length; i++) if (NOTAS_DE_CARGA[i][0].test(p)) { p = p.replace(NOTAS_DE_CARGA[i][0], NOTAS_DE_CARGA[i][1]); break; }
    if (/^En el Excel: /.test(p)) { // solo si allá se llamaba distinto
      var otros = p.slice(13).split('|').map(function (x) { return x.trim(); }).filter(function (x) { return norm_(x) !== norm_(nombre); });
      p = otros.length ? 'En el Excel: ' + otros.join(', ') : '';
    }
    if (p && partes.indexOf(p) === -1) partes.push(p);
  });
  return partes.join(' · ');
}

function limpiarNotasDeCarga_(informe) {
  if (bool_(parametros_().notas_de_carga)) return;
  var n = 0;
  [['equipos', 'nota'], ['terceros', 'nota'], ['consignaciones', 'nota'], ['ventas', 'observacion'], ['abonos', 'nota']].forEach(function (x) {
    filas_(x[0]).forEach(function (r) {
      var antes = String(r[x[1]] || '').trim(), cargada = !vacio_(r.origen_migracion) || norm_(r.usuario) === 'migracion' || norm_(r.origen) === 'migracion' || /^migrado de /i.test(antes);
      if (!antes || !cargada || !vacio_(r.nota_carga)) return;
      var d = { nota_carga: antes }, color = x[0] === 'equipos' ? colorDe_(r, null) : '';
      d[x[1]] = notaDeCarga_(antes, r.nombre);
      if (color) d.color = color;
      actualizar_(x[0], r, d); n++;
    });
  });
  if (n) informe.push('notas de la carga inicial en palabras normales: ' + n);
}

/** usuarios: solo si no hay ninguno (la cuenta dueña de la hoja). */
function sembrarUsuarios_(informe) {
  if (filas_('usuarios').length) return;
  var ini = usuariosIniciales_();
  insertarVarios_('usuarios', ini.map(function (u) { return { email: u[0], nombre: u[1], rol: u[2], activo: u[3] }; }));
  informe.push(ini.length ? 'usuarios: sembrados ' + ini.length : 'usuarios: escriba a mano el primer administrador (no se pudo leer el dueño de la hoja)');
}

/** cuentas: solo si no hay ninguna. */
function sembrarCuentas_(informe) {
  if (filas_('cuentas').length) return;
  var ini = cuentasIniciales_(), ids = siguientesIds_('CU', ini.length);
  insertarVarios_('cuentas', ini.map(function (c, i) {
    return { id: ids[i], nombre: c[0], moneda: c[1], tipo: c[2], gmf: c[3], saldo_inicial: 0, fecha_saldo: '', activa: true };
  }));
  informe.push('cuentas: sembradas ' + ini.length);
}

function claveCategoria_(clase, nombre) { return norm_(clase) + '|' + norm_(String(nombre || '').replace(/_/g, ' ')); }

/** categorias_gasto: siembra las iniciales si está vacía y enlaza los gastos que solo tengan la subcategoría escrita. */
function sembrarCategorias_(informe) {
  var ini = categoriasIniciales_();
  if (!filas_('categorias_gasto').length) {
    var ids = siguientesIds_('CG', ini.length);
    insertarVarios_('categorias_gasto', ini.map(function (c, i) { return { id: ids[i], nombre: c[1], clase: c[2], activa: true }; }));
    informe.push('categorias_gasto: sembradas ' + ini.length);
  }
  var porClave = {};
  filas_('categorias_gasto').forEach(function (c) { porClave[claveCategoria_(c.clase, c.nombre)] = c; });
  ini.forEach(function (c) {
    var cat = porClave[claveCategoria_(c[2], c[1])];
    if (cat && !porClave[claveCategoria_(c[2], c[0])]) porClave[claveCategoria_(c[2], c[0])] = cat;
  });
  var enlazados = 0;
  filas_('gastos').forEach(function (g) {
    if (!vacio_(g.categoria_id) || vacio_(g.subcategoria)) return;
    var clase = CLASES_GASTO.some(function (c) { return c.id === norm_(g.clase); }) ? norm_(g.clase) : 'operativo';
    var k = claveCategoria_(clase, g.subcategoria);
    if (!porClave[k]) {
      var nombre = String(g.subcategoria).replace(/_/g, ' ').trim();
      nombre = nombre.charAt(0).toUpperCase() + nombre.slice(1);
      porClave[k] = insertar_('categorias_gasto', { id: siguienteId_('CG'), nombre: nombre, clase: clase, activa: true });
    }
    actualizar_('gastos', g, { categoria_id: porClave[k].id });
    enlazados++;
  });
  if (enlazados) informe.push('gastos: ' + enlazados + ' enlazados a su categoría');
}

function instalarActivadores() {
  var existentes = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var creados = [];
  if (existentes.indexOf('enviarCorreoAvisos') === -1) {
    ScriptApp.newTrigger('enviarCorreoAvisos').timeBased().everyMinutes(15).create();
    creados.push('enviarCorreoAvisos');
  }
  if (existentes.indexOf('actualizarTasa') === -1) {
    ScriptApp.newTrigger('actualizarTasa').timeBased().everyMinutes(15).create();
    creados.push('actualizarTasa');
  }
  if (existentes.indexOf('respaldoDiario') === -1) {
    ScriptApp.newTrigger('respaldoDiario').timeBased().atHour(2).everyDays(1).inTimezone(ZONA).create();
    creados.push('respaldoDiario');
  }
  console.log('Activadores creados: ' + (creados.join(', ') || 'ninguno (ya existían)'));
  return creados;
}

/** Ejecutar una vez desde el editor y aceptar los permisos. */
function instalar() {
  var informe = setup();
  carpetaRespaldo_();
  var act = instalarActivadores();
  try { actualizarTasa(); } catch (e) { console.warn('Primera tasa no disponible: ' + e); }
  return { setup: informe, activadores: act };
}
