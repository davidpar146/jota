/**
 * JOTA fase 1 - Bitácora: solo se agregan filas, nunca se editan.
 */

var MAX_JSON_CELDA = 45000; // una celda de Sheets admite 50.000 caracteres

function jsonCelda_(o) {
  if (o === null || o === undefined) return '';
  var s = JSON.stringify(limpio_(o));
  return s.length > MAX_JSON_CELDA ? s.substring(0, MAX_JSON_CELDA) + '…' : s;
}

/** Agrega una fila a la bitácora. Debe llamarse dentro de conLock_(). */
function registrarBitacora_(usuario, accion, tabla, refId, antes, despues) {
  return insertar_('bitacora', {
    id: siguienteId_('BI'),
    fecha: ahoraISO_(),
    usuario: usuario,
    accion: accion,
    tabla: tabla,
    ref_id: refId === undefined || refId === null ? '' : String(refId),
    antes_json: jsonCelda_(antes),
    despues_json: jsonCelda_(despues),
    ip_aprox: '' // Apps Script no expone la IP del cliente
  });
}

/** Resumen legible de lo que cambió entre antes y después. */
function detalleBitacora_(antesJson, despuesJson) {
  var a = null, d = null;
  try { a = antesJson ? JSON.parse(antesJson) : null; } catch (x) { a = null; }
  try { d = despuesJson ? JSON.parse(despuesJson) : null; } catch (x) { d = null; }
  if (a && d && typeof a === 'object' && typeof d === 'object') {
    var cambios = [];
    Object.keys(d).forEach(function (k) {
      if (JSON.stringify(a[k]) !== JSON.stringify(d[k])) cambios.push(k + ': ' + fmtValor_(a[k]) + ' → ' + fmtValor_(d[k]));
    });
    return cambios.length ? cambios.join('; ') : 'sin cambios';
  }
  if (d && typeof d === 'object') {
    return Object.keys(d).filter(function (k) { return !vacio_(d[k]); })
      .map(function (k) { return k + ': ' + fmtValor_(d[k]); }).join('; ');
  }
  return despuesJson || antesJson || '';
}

function fmtValor_(v) {
  if (v === undefined || v === null || v === '') return '(vacío)';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** getBitacora {desde?, usuario?, limite?} → lo más reciente primero. */
function accionGetBitacora_(data) {
  data = data || {};
  var desde = data.desde ? soloFecha_(data.desde) : null;
  var usuario = data.usuario ? String(data.usuario).trim().toLowerCase() : '';
  var limite = Math.min(Math.max(num_(data.limite) || 200, 1), 2000);
  var res = [];
  var f = filas_('bitacora');
  for (var i = f.length - 1; i >= 0 && res.length < limite; i--) {
    var r = f[i];
    if (desde && String(r.fecha).substring(0, 10) < desde) continue;
    if (usuario && String(r.usuario).toLowerCase() !== usuario) continue;
    res.push({
      id: r.id,
      fecha: r.fecha,
      usuario: r.usuario,
      accion: r.accion,
      tabla: r.tabla,
      ref_id: r.ref_id,
      detalle: detalleBitacora_(r.antes_json, r.despues_json),
      antes_json: r.antes_json,
      despues_json: r.despues_json
    });
  }
  return res;
}
