/**
 * JOTA fase 1 - Ingreso con Google y sesión de 6 horas.
 * login verifica el ID token con tokeninfo, revisa la lista blanca (usuarios.activo)
 * y guarda {email, rol, nombre} en CacheService bajo un token aleatorio.
 */

var EMISORES_GOOGLE = ['accounts.google.com', 'https://accounts.google.com'];

function accionLogin_(data) {
  var idToken = data && data.idToken ? String(data.idToken) : '';
  if (!idToken) throw err_('AUTH', 'Falta el token de Google. Ingrese de nuevo.');

  var crudo = String(parametros_().oauth_client_id || '');
  var clientId = limpiarClientId_(crudo);
  if (!clientId) {
    throw err_('INTERNAL', crudo.trim()
      ? 'El valor de oauth_client_id en la pestaña parametros no parece un ID de cliente de Google (debe terminar en .apps.googleusercontent.com). Hay: "' + crudo.trim().slice(0, 90) + '"'
      : 'Falta configurar oauth_client_id en la pestaña parametros.');
  }

  var info = null;
  var resp = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (resp.getResponseCode() === 200) {
    try { info = JSON.parse(resp.getContentText()); } catch (x) { info = null; }
  }
  if (!info) return falloLogin_('', 'token rechazado por Google', 'El ingreso con Google no es válido. Intente de nuevo.');

  var email = String(info.email || '').trim().toLowerCase();
  if (String(info.aud || '').toLowerCase() !== clientId) {
    return falloLogin_(email, 'aud no coincide: token=' + info.aud + ' hoja=' + clientId,
      'El token no es para esta aplicación. La app usa el ID ' + String(info.aud).slice(0, 14) + '… y la hoja (parametros › oauth_client_id) tiene ' + clientId.slice(0, 14) + '…');
  }
  if (EMISORES_GOOGLE.indexOf(String(info.iss)) === -1) return falloLogin_(email, 'iss inválido', 'El token no fue emitido por Google.');
  if (!(Number(info.exp) * 1000 > ahora_().getTime())) return falloLogin_(email, 'token vencido', 'El ingreso con Google venció. Intente de nuevo.');
  if (!(info.email_verified === true || String(info.email_verified) === 'true')) {
    return falloLogin_(email, 'correo sin verificar', 'El correo de Google no está verificado.');
  }

  var u = usuarioActivo_(email);
  if (!u) return falloLogin_(email, 'correo no autorizado', 'El correo ' + email + ' no está autorizado para usar JOTA.');

  var token = Utilities.getUuid();
  var sesion = { email: u.email, rol: u.rol, nombre: u.nombre };
  CacheService.getScriptCache().put('ses_' + token, JSON.stringify(sesion), DURACION_SESION_SEG);
  conLock_(function () {
    registrarBitacora_(u.email, 'login', 'usuarios', u.email, null, { rol: u.rol });
  });
  return { session: token, email: u.email, nombre: u.nombre, rol: u.rol };
}

/** Anota el intento fallido en la bitácora y lanza AUTH. */
/** Saca el ID de cliente de lo que se haya pegado en la hoja (ignora espacios, comillas y caracteres invisibles). */
function limpiarClientId_(v) {
  var m = String(v || '').match(/[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com/i);
  return m ? m[0].toLowerCase() : '';
}

function falloLogin_(email, motivo, mensaje) {
  try {
    conLock_(function () {
      registrarBitacora_(email || '(desconocido)', 'login_fallido', 'usuarios', email || '', null, { motivo: motivo });
    });
  } catch (x) { console.error('No se pudo anotar el intento fallido: ' + x); }
  throw err_('AUTH', mensaje);
}

/** Usuario de la lista blanca con activo=TRUE, o null. */
function usuarioActivo_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return null;
  var f = filas_('usuarios');
  for (var i = 0; i < f.length; i++) {
    if (String(f[i].email).trim().toLowerCase() === email && bool_(f[i].activo)) {
      var rol = norm_(f[i].rol);
      if (rol !== 'admin' && rol !== 'asistente') return null;
      return { email: email, nombre: String(f[i].nombre || email), rol: rol };
    }
  }
  return null;
}

/**
 * Valida el token de sesión. Además revisa que el usuario siga activo,
 * para que poner activo=FALSE en la hoja corte el acceso de inmediato.
 */
function sesion_(token) {
  if (!token) throw err_('AUTH', 'Debe ingresar con Google.');
  var cache = CacheService.getScriptCache();
  var crudo = cache.get('ses_' + token);
  if (!crudo) throw err_('AUTH', 'Su sesión venció. Ingrese de nuevo.');
  var s;
  try { s = JSON.parse(crudo); } catch (x) { throw err_('AUTH', 'Sesión inválida. Ingrese de nuevo.'); }
  var u = usuarioActivo_(s.email);
  if (!u) {
    cache.remove('ses_' + token);
    throw err_('AUTH', 'Su usuario ya no está autorizado.');
  }
  return u;
}
