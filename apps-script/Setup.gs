/**
 * JOTA fase 1 - Instalación.
 * setup(): crea pestañas faltantes, revisa encabezados (agrega los que falten al final,
 *          nunca borra datos) y siembra parametros/usuarios.
 * instalarActivadores(): correo cada 15 min y respaldo diario a las 2 a. m., sin duplicar.
 * instalar(): las dos cosas más la carpeta de respaldos. Ejecutar una vez desde el editor.
 */

/** Columnas que se guardan como texto plano para que Sheets no las convierta en número o fecha. */
function esColumnaTexto_(h) {
  return h === 'id' || /_id$/.test(h) || h === 'imei' || h === 'serie' || h === 'numero' ||
    h === 'telefono_whatsapp' || h === 'vence' || h === 'periodo' || h === 'clave' || /^fecha/.test(h);
}

function setup() {
  var ss = ss_();
  reiniciarCache_();
  var informe = [];
  Object.keys(ESQUEMA).forEach(function (nombre) {
    var enc = ESQUEMA[nombre];
    var hoja = ss.getSheetByName(nombre);
    if (!hoja) {
      hoja = ss.insertSheet(nombre);
      escribirEncabezados_(hoja, enc, 1);
      informe.push(nombre + ': creada');
      return;
    }
    var ancho = Math.max(hoja.getLastColumn(), 1);
    var actuales = hoja.getRange(1, 1, 1, ancho).getValues()[0].map(function (h) { return String(h).trim(); });
    if (actuales.every(function (h) { return h === ''; })) {
      escribirEncabezados_(hoja, enc, 1);
      informe.push(nombre + ': encabezados escritos');
      return;
    }
    var faltan = enc.filter(function (h) { return actuales.indexOf(h) === -1; });
    var sobran = actuales.filter(function (h) { return h && enc.indexOf(h) === -1; });
    if (faltan.length) {
      var ultima = 0;
      actuales.forEach(function (h, i) { if (h) ultima = i + 1; });
      escribirEncabezados_(hoja, faltan, ultima + 1);
      informe.push(nombre + ': se agregaron al final ' + faltan.join(', '));
    }
    if (sobran.length) informe.push(nombre + ': columnas no reconocidas (se dejan) ' + sobran.join(', '));
    var ordenOk = enc.every(function (h, i) { return actuales[i] === h; });
    if (!faltan.length && !ordenOk) informe.push(nombre + ': orden distinto al del contrato (se acepta; la API lee por encabezado)');
  });

  reiniciarCache_();
  conLock_(function () {
    // parametros: agrega las claves que falten, sin tocar las existentes
    var existentes = {};
    filas_('parametros').forEach(function (r) { existentes[String(r.clave).trim()] = true; });
    var agregadas = [];
    parametrosIniciales_().forEach(function (p) {
      if (!existentes[p[0]]) {
        insertar_('parametros', { clave: p[0], valor: p[1], nota: p[2] });
        agregadas.push(p[0]);
      }
    });
    if (agregadas.length) informe.push('parametros: sembradas ' + agregadas.join(', '));
    // usuarios: solo si está vacía
    // usuarios: agrega los iniciales que falten (por correo); nunca cambia ni borra los existentes
    var yaEstan = {};
    filas_('usuarios').forEach(function (u) { yaEstan[String(u.email).trim().toLowerCase()] = true; });
    var nuevos = 0;
    usuariosIniciales_().forEach(function (u) {
      if (yaEstan[u[0]]) return;
      insertar_('usuarios', { email: u[0], nombre: u[1], rol: u[2], activo: u[3] });
      nuevos++;
    });
    if (nuevos) informe.push('usuarios: sembrados ' + nuevos);
  });
  informe.forEach(function (l) { console.log(l); });
  return informe;
}

function escribirEncabezados_(hoja, enc, colInicio) {
  hoja.getRange(1, colInicio, 1, enc.length).setValues([enc]).setFontWeight('bold');
  hoja.setFrozenRows(1);
  enc.forEach(function (h, i) {
    if (esColumnaTexto_(h)) hoja.getRange(1, colInicio + i, hoja.getMaxRows(), 1).setNumberFormat('@');
  });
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
