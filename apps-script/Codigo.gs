/**
 * JOTA - Punto de entrada del Web App y enrutador de acciones.
 * Transporte: POST text/plain con {action, session, data, op?}; respuesta {ok,data,repetida?} o {ok:false,error,code}.
 */

var AMBOS = ['admin', 'asistente'];
var SOLO_ADMIN = ['admin'];

/**
 * Tabla de acciones: función y roles permitidos. Cada módulo aporta las suyas con accionesXxx_().
 * Se arma en una función porque en Apps Script los archivos se cargan en orden
 * y las funciones de otros archivos pueden no existir aún al cargar este.
 */
function acciones_() {
  var tabla = {
    login: { fn: accionLogin_, publica: true },
    ping: { fn: accionPing_, roles: AMBOS },
    getInicio: { fn: accionGetInicio_, roles: AMBOS },
    listarBodegas: { fn: accionListarBodegas_, roles: AMBOS },
    crearBodega: { fn: accionCrearBodega_, roles: SOLO_ADMIN },
    renombrarBodega: { fn: accionRenombrarBodega_, roles: SOLO_ADMIN },
    eliminarBodega: { fn: accionEliminarBodega_, roles: SOLO_ADMIN },
    listarEquipos: { fn: accionListarEquipos_, roles: AMBOS },
    buscarImei: { fn: accionBuscarImei_, roles: AMBOS },
    recibirEquipo: { fn: accionRecibirEquipo_, roles: AMBOS },
    recibirLote: { fn: accionRecibirLote_, roles: AMBOS },
    trasladarEquipo: { fn: accionTrasladarEquipo_, roles: AMBOS },
    trasladarEquipos: { fn: accionTrasladarEquipos_, roles: AMBOS },
    getEmpresa: { fn: accionGetEmpresa_, roles: AMBOS },
    mediosPago: { fn: accionMediosPago_, roles: AMBOS },
    cotizar: { fn: accionCotizar_, roles: AMBOS },
    marcarSoporte: { fn: accionMarcarSoporte_, roles: AMBOS },
    getCartera: { fn: accionGetCartera_, roles: AMBOS },
    getConsignaciones: { fn: accionGetConsignaciones_, roles: AMBOS },
    getNotificaciones: { fn: accionGetNotificaciones_, roles: SOLO_ADMIN },
    marcarLeidas: { fn: accionMarcarLeidas_, roles: SOLO_ADMIN },
    getBitacora: { fn: accionGetBitacora_, roles: SOLO_ADMIN },
    getTasa: { fn: accionGetTasa_, roles: AMBOS },
    fijarTasaManual: { fn: accionFijarTasaManual_, roles: SOLO_ADMIN },
    quitarTasaManual: { fn: accionQuitarTasaManual_, roles: SOLO_ADMIN }
  };
  [
    typeof accionesTerceros_ === 'function' && accionesTerceros_,
    typeof accionesPrecios_ === 'function' && accionesPrecios_,
    typeof accionesVentas_ === 'function' && accionesVentas_,
    typeof accionesAbonos_ === 'function' && accionesAbonos_,
    typeof accionesCobros_ === 'function' && accionesCobros_,
    typeof accionesConsignaciones_ === 'function' && accionesConsignaciones_,
    typeof accionesEquipos_ === 'function' && accionesEquipos_,
    typeof accionesConteos_ === 'function' && accionesConteos_,
    typeof accionesBancos_ === 'function' && accionesBancos_,
    typeof accionesPedidos_ === 'function' && accionesPedidos_,
    typeof accionesGastos_ === 'function' && accionesGastos_,
    typeof accionesPrestamos_ === 'function' && accionesPrestamos_,
    typeof accionesResumen_ === 'function' && accionesResumen_,
    typeof accionesControl_ === 'function' && accionesControl_,
    typeof accionesDocumentos_ === 'function' && accionesDocumentos_,
    typeof accionesCarga_ === 'function' && accionesCarga_,
    typeof accionesBuscar_ === 'function' && accionesBuscar_,
    typeof accionesRevision_ === 'function' && accionesRevision_
  ].forEach(function (f) {
    if (!f) return;
    var mias = f();
    Object.keys(mias).forEach(function (k) {
      if (tabla[k]) throw err_('INTERNAL', 'La acción ' + k + ' está repetida.');
      tabla[k] = mias[k];
    });
  });
  return tabla;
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
  var r = manejar_(cuerpo);
  if (r.ok) r.version = VERSION_API; // así la app que ya estaba abierta sabe, sin volver a entrar, que se publicó la versión nueva
  return salidaJson_(r);
}

function salidaJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Procesa {action, session, data, op?} y devuelve el objeto de respuesta (sin serializar). */
function manejar_(cuerpo) {
  reiniciarCache_();
  OP_ = null;
  var usuario = null, nombre;
  try {
    cuerpo = cuerpo || {};
    nombre = cuerpo.action;
    var tabla = acciones_();
    var def = Object.prototype.hasOwnProperty.call(tabla, nombre) ? tabla[nombre] : null;
    if (!def) throw err_('VALIDATION', 'Acción desconocida: ' + (nombre || '(vacía)') + '.');
    asegurarEsquema_();
    var data = cuerpo.data || {};
    if (def.publica) return { ok: true, data: def.fn(data) };

    usuario = sesion_(cuerpo.session);
    if (def.roles.indexOf(usuario.rol) === -1) {
      throw err_('FORBIDDEN', 'Su usuario no tiene permiso para esta acción.');
    }
    var op = vacio_(cuerpo.op) ? '' : usuario.email + '_' + String(cuerpo.op).replace(/[^\w-]/g, '').slice(0, 60);
    if (op) {
      var previa = respuestaOp_(op);
      if (previa) return yaGuardada_(op, previa);
      OP_ = op;
    }
    var res = def.fn(data, usuario);
    if (usuario.rol !== 'admin') res = quitarSensibles_(res);
    var respuesta = { ok: true, data: res === undefined ? null : res };
    if (op) marcarOp_(op, respuesta);
    return respuesta;
  } catch (e) {
    if (e && e.apiCode === 'REPETIDA') return yaGuardada_(OP_, e.respuesta);
    if (e && e.apiCode === 'CONFIRMAR') return { ok: false, error: e.message, code: 'CONFIRMAR', campo: e.campo };
    if (e && e.ocupado) return { ok: false, error: e.message, code: e.apiCode, ocupado: true };
    var interno = !(e && e.apiCode) || e.apiCode === 'INTERNAL', asistente = !!usuario && usuario.rol !== 'admin';
    if (interno) console.error(e && e.stack ? e.stack : e);
    if (asistente && (interno || e.apiCode === 'FORBIDDEN')) constanciaAsistente_(usuario, nombre, e, interno);
    if (asistente && interno && !e.sinConfirmar) return { ok: false, error: 'Algo falló en el servidor. Intente de nuevo y, si sigue igual, avísele al administrador.', code: 'INTERNAL' };
    if (e && e.apiCode) return { ok: false, error: e.message, code: e.apiCode };
    var detalle = String(e && e.message ? e.message : e);
    return { ok: false, error: 'Error interno del servidor: ' + (usuario ? detalle : fallaSinDatos_(detalle)), code: 'INTERNAL' };
  } finally {
    OP_ = null;
  }
}

/** Lo que falló, para quien todavía no ha entrado: que el dueño sepa qué pasó al instalar, sin el ID de la hoja, correos ni números largos (el ingreso es público). */
function fallaSinDatos_(detalle) { return detalle.replace(/\S+@\S+|[\w-]{25,}|\d{6,}/g, '…').slice(0, 160); }

/**
 * El asistente pidió algo que es solo del administrador, o algo falló por dentro mientras lo usaba: queda en la bitácora con el detalle
 * que a él no se le muestra (una vez por acción cada 6 horas). Lo primero, además, le llega como aviso al administrador (uno solo en esas 6 horas).
 */
function constanciaAsistente_(usuario, accion, e, interno) {
  OP_ = null; // esto no es el guardado que pidió: no puede quedar marcado como hecho
  var cache = CacheService.getScriptCache(), clave = 'rechazo_' + usuario.email + '_', una = clave + (interno ? 'falla_' : '') + accion;
  try {
    if (cache.get(una)) return;
    var avisar = !interno && !cache.get(clave + 'aviso');
    conLock_(function () {
      registrarBitacora_(usuario.email, interno ? 'errorDelServidor' : 'sinPermiso', '', '', null, { accion: accion, detalle: String(e && e.message ? e.message : e) });
      if (avisar) avisarSiAsistente_(usuario, 'permiso', (/^(get|listar|datos|exportar)/.test(accion) ? 'quiso ver información' : 'intentó un cambio') + ' que es solo del administrador. No se le permitió; el detalle está en la bitácora.', '', '');
    });
    cache.put(una, '1', DURACION_SESION_SEG);
    if (avisar) cache.put(clave + 'aviso', '1', DURACION_SESION_SEG);
  } catch (x) { console.error('constancia sin guardar: ' + x); }
}

/**
 * Respuesta de un guardado que ya se había hecho con el mismo `op`: la app avisa que no se repitió.
 * Si el primero apenas soltó el turno y sigue armando su respuesta, la espera (6 s como mucho): sin ella la pantalla no tendría qué mostrar.
 */
function yaGuardada_(op, respuesta) {
  for (var i = 0; i < 20 && respuesta.pendiente; i++) { Utilities.sleep(300); respuesta = respuestaOp_(op) || respuesta; }
  delete respuesta.pendiente;
  respuesta.repetida = true;
  return respuesta;
}

function accionPing_(data, usuario) {
  return { email: usuario.email, rol: usuario.rol, ahora: ahoraISO_(), version: VERSION_API };
}
