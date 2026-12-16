/**
 * JOTA fase 1 - Respaldo diario (activador 2 a. m.).
 * Copia JOTA_DB a la carpeta parametros.carpeta_respaldo con el nombre JOTA_DB_aaaa-mm-dd.
 * Retención: las 30 copias diarias más recientes + la del día 1 de cada mes (hasta 12).
 */

var PATRON_RESPALDO = /^JOTA_DB_(\d{4})-(\d{2})-(\d{2})$/;

function carpetaRespaldo_() {
  reiniciarCache_();
  var nombre = String(parametros_().carpeta_respaldo || 'JOTA_RESPALDOS').trim() || 'JOTA_RESPALDOS';
  var it = DriveApp.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : DriveApp.createFolder(nombre);
}

function respaldoDiario() {
  var carpeta = carpetaRespaldo_();
  var nombre = 'JOTA_DB_' + hoyISO_();
  if (!carpeta.getFilesByName(nombre).hasNext()) {
    DriveApp.getFileById(ss_().getId()).makeCopy(nombre, carpeta);
  }
  return aplicarRetencion_(carpeta);
}

/** Envía a la papelera las copias que sobran. Devuelve cuántas se borraron. */
function aplicarRetencion_(carpeta) {
  var copias = [];
  var it = carpeta.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed && f.isTrashed()) continue;
    var m = String(f.getName()).match(PATRON_RESPALDO);
    if (m) copias.push({ archivo: f, fecha: m[1] + '-' + m[2] + '-' + m[3], dia: m[3] });
  }
  copias.sort(function (a, b) { return b.fecha.localeCompare(a.fecha); });
  var conservar = {};
  copias.slice(0, 30).forEach(function (c) { conservar[c.fecha] = true; });
  copias.filter(function (c) { return c.dia === '01'; }).slice(0, 12).forEach(function (c) { conservar[c.fecha] = true; });
  var borradas = 0;
  copias.forEach(function (c) {
    if (!conservar[c.fecha]) { c.archivo.setTrashed(true); borradas++; }
  });
  return borradas;
}
