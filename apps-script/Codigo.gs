/**
 * JOTA fase 1 - Punto de entrada del Web App y enrutador de acciones.
 * Transporte: POST text/plain con {action, session, data}; respuesta {ok,data} o {ok:false,error,code}.
 */

var AMBOS = ['admin', 'asistente'];
var SOLO_ADMIN = ['admin'];

/**
 * Tabla de acciones de la fase 1: función y roles permitidos.
 * Se arma en una función porque en Apps Script los archivos se cargan en orden
 * y las funciones de otros archivos pueden no existir aún al cargar este.
 */
function acciones_() {
  return {
  login: { fn: accionLogin_, publica: true },
  ping: { fn: accionPing_, roles: AMBOS },
  getInicio: { fn: accionGetInicio_, roles: AMBOS },
  listarBodegas: { fn: accionListarBodegas_, roles: AMBOS },
  crearBodega: { fn: accionCrearBodega_, roles: SOLO_ADMIN },
  eliminarBodega: { fn: accionEliminarBodega_, roles: SOLO_ADMIN },
  listarEquipos: { fn: accionListarEquipos_, roles: AMBOS },
  buscarImei: { fn: accionBuscarImei_, roles: AMBOS },
  recibirEquipo: { fn: accionRecibirEquipo_, roles: AMBOS },
  recibirLote: { fn: accionRecibirLote_, roles: AMBOS },
  trasladarEquipo: { fn: accionTrasladarEquipo_, roles: AMBOS },
  trasladarEquipos: { fn: accionTrasladarEquipos_, roles: AMBOS },
  listarTerceros: { fn: accionListarTerceros_, roles: AMBOS },
  getCartera: { fn: accionGetCartera_, roles: AMBOS },
  getConsignaciones: { fn: accionGetConsignaciones_, roles: AMBOS },
  getNotificaciones: { fn: accionGetNotificaciones_, roles: SOLO_ADMIN },
  marcarLeidas: { fn: accionMarcarLeidas_, roles: SOLO_ADMIN },
  getBitacora: { fn: accionGetBitacora_, roles: SOLO_ADMIN },
  getTasa: { fn: accionGetTasa_, roles: AMBOS },
  fijarTasaManual: { fn: accionFijarTasaManual_, roles: SOLO_ADMIN },
  quitarTasaManual: { fn: accionQuitarTasaManual_, roles: SOLO_ADMIN }
  };
}

function doGet() {
  return salidaJson_({ ok: true, data: { servicio: 'JOTA API', version: VERSION_API, ahora: ahoraISO_() } });
}

function doPost(e) {
  var cuerpo;
  try {
    cuerpo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (x) {
    return salidaJson_({ ok: false, error: 'La petición no es un JSON válido.', code: 'VALIDATION' });
  }
  return salidaJson_(manejar_(cuerpo));
}

function salidaJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Procesa {action, session, data} y devuelve el objeto de respuesta (sin serializar). */
function manejar_(cuerpo) {
  reiniciarCache_();
  try {
    cuerpo = cuerpo || {};
    var nombre = cuerpo.action;
    var tabla = acciones_();
    var def = Object.prototype.hasOwnProperty.call(tabla, nombre) ? tabla[nombre] : null;
    if (!def) throw err_('VALIDATION', 'Acción desconocida: ' + (nombre || '(vacía)') + '.');
    var data = cuerpo.data || {};
    if (def.publica) return { ok: true, data: def.fn(data) };

    var usuario = sesion_(cuerpo.session);
    if (def.roles.indexOf(usuario.rol) === -1) {
      throw err_('FORBIDDEN', 'Su usuario no tiene permiso para esta acción.');
    }
    var res = def.fn(data, usuario);
    if (usuario.rol !== 'admin') res = quitarSensibles_(res);
    return { ok: true, data: res === undefined ? null : res };
  } catch (e) {
    if (e && e.apiCode) return { ok: false, error: e.message, code: e.apiCode };
    console.error(e && e.stack ? e.stack : e);
    return { ok: false, error: 'Error interno del servidor: ' + (e && e.message ? e.message : e), code: 'INTERNAL' };
  }
}

function accionPing_(data, usuario) {
  return { email: usuario.email, rol: usuario.rol, ahora: ahoraISO_() };
}
