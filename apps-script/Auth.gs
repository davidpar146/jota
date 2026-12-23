/**
 * JOTA - Ingreso con Google y sesión de 6 horas, que se alarga mientras se usa.
 * login verifica el ID token con tokeninfo, revisa la lista blanca (usuarios.activo)
 * y guarda {email, rol, nombre} en CacheService bajo un token aleatorio.
 */

var EMISORES_GOOGLE = ['accounts.google.com', 'https://accounts.google.com'];
var SESION_MAX_SEG = 50400; // 14 h desde el ingreso: aunque se siga usando, cada día se entra de nuevo

function accionLogin_(data) {
  var idToken = data && data.idToken ? String(data.idToken) : '';
  if (!idToken) throw err_('AUTH', 'Falta el token de Google. Ingrese de nuevo.');
  // Lo que no cabe en la consulta a Google (2 KB) se rechaza con el mismo mensaje para todos: un error distinto diría qué correos están autorizados.
  if (/[^!-~]/.test(idToken) || encodeURIComponent(idToken).length > 1990) throw err_('AUTH', 'El ingreso con Google no es válido. Intente de nuevo.');

  var crudo = String(parametros_().oauth_client_id || '');
  var clientId = limpiarClientId_(crudo);
  if (!clientId) {
    throw err_('INTERNAL', crudo.trim()
      ? 'El valor de oauth_client_id en la pestaña parametros no parece un ID de cliente de Google (debe terminar en .apps.googleusercontent.com).'
      : 'Falta configurar oauth_client_id en la pestaña parametros.');
  }

  if (!loginPuedeConsultar_(idToken)) throw err_('AUTH', 'El ingreso con Google no es válido. Intente de nuevo.');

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
    return falloLogin_(email, 'aud no coincide: token=' + (limpiarClientId_(info.aud) || 'otro') + ' hoja=' + clientId,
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
  var ahora = ahora_().getTime(), sesion = { email: u.email, rol: u.rol, nombre: u.nombre, desde: ahora, usada: ahora };
  CacheService.getScriptCache().put('ses_' + token, JSON.stringify(sesion), DURACION_SESION_SEG);
  conLock_(function () {
    registrarBitacora_(u.email, 'login', 'usuarios', u.email, null, { rol: u.rol });
  });
  return { session: token, email: u.email, nombre: u.nombre, rol: u.rol, version: VERSION_API };
}

/**
 * Cada consulta a Google gasta del límite diario de la cuenta y el ingreso es público: si alguien de afuera lo agota, nadie puede entrar.
 * El token que firmó Google y es de un usuario activo se consulta siempre; los demás, máximo 60 veces cada 6 horas.
 */
function loginPuedeConsultar_(idToken) {
  if (loginFirmaDeGoogle_(idToken) !== false && usuarioActivo_(loginCorreo_(idToken))) return true;
  var cache = CacheService.getScriptCache(), n = Number(cache.get('ingresos_dudosos')) || 0;
  if (n >= 60) return false;
  cache.put('ingresos_dudosos', String(n + 1), 21600);
  return true;
}

/** Correo que trae escrito el token, todavía sin comprobar ('' si no tiene la forma de los de Google). */
function loginCorreo_(idToken) {
  try {
    var p = idToken.split('.')[1];
    return JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p + '==='.slice((p.length + 3) % 4))).getDataAsString()).email;
  } catch (x) { return ''; }
}

/** Una firma de prueba, hecha con una clave inventada: si aquí no da bien, este servidor no sabe comprobar firmas y se sigue como siempre. */
var FIRMA_PRUEBA = { token: 'eyJraWQiOiJwIn0.e30.Jiq8vTYgumIntNv1m--u71Y_fHwibTKh7PwR4FQ-CHGs4u6pwElHhgtJ2ZrxRDljZJz_kI8k7wAGCKvtt_ZoOA',
  claves: [{ kid: 'p', n: 'p9JaVF-qkZRwRz-nNO4R-hbhkvAjYVvxS4l_qEKC0TmV5Svpf0XDhPHG70gdFM7yB8ihce7QgkSMhXs9WTyzGQ' }] };

/**
 * ¿Lo firmó Google? Se comprueba aquí con sus claves públicas (se piden una vez por hora): un token inventado no gasta consultas, traiga el correo que traiga.
 * null = aquí no se pudo comprobar: se consulta como siempre. Es solo un filtro: quién entra lo sigue decidiendo Google en accionLogin_.
 */
function loginFirmaDeGoogle_(idToken) {
  if (!loginFirma_(FIRMA_PRUEBA.token, FIRMA_PRUEBA.claves)) return null;
  var cache = CacheService.getScriptCache(), claves = cache.get('claves_google'), n;
  if (!claves) {
    try { claves = UrlFetchApp.fetch('https://www.googleapis.com/oauth2/v3/certs').getContentText(); n = JSON.parse(claves).keys[0].n; } catch (x) { claves = '{"keys":[]}'; }
    cache.put('claves_google', claves, n ? 3600 : 600);
  }
  claves = JSON.parse(claves).keys;
  return claves.length ? loginFirma_(idToken, claves) : null;
}

/** ¿Está firmado con una de esas claves? RSA con SHA-256 y exponente 65537, como firma Google. */
function loginFirma_(idToken, claves) {
  function bytes(t) { return Utilities.base64DecodeWebSafe(t + '==='.slice((t.length + 3) % 4)); }
  function hex(b) { return b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join(''); }
  try {
    var p = idToken.split('.'), kid = JSON.parse(Utilities.newBlob(bytes(p[0])).getDataAsString()).kid, clave = claves.filter(function (c) { return c.kid === kid; })[0];
    var n = BigInt('0x' + hex(bytes(clave.n))), firma = BigInt('0x' + hex(bytes(p[2]))), m = firma, i;
    for (i = 0; i < 16; i++) m = m * m % n;
    return p.length === 3 && (m * firma % n).toString(16).slice(-64) === hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, p[0] + '.' + p[1]));
  } catch (x) { return false; }
}

/** Saca el ID de cliente de lo que se haya pegado en la hoja (ignora espacios, comillas y caracteres invisibles). */
function limpiarClientId_(v) {
  var m = String(v || '').match(/[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com/i);
  return m ? m[0].toLowerCase() : '';
}

/**
 * Anota el intento fallido en la bitácora y lanza AUTH.
 * El ingreso es público: se anotan máximo 20 cada 6 horas, para que nadie desde afuera llene la hoja ni ocupe el turno de los que están guardando.
 */
function falloLogin_(email, motivo, mensaje) {
  try {
    var cache = CacheService.getScriptCache(), van = function () { return Number(cache.get('ingresos_fallidos')) || 0; };
    if (van() < 20) {
      conLock_(function () {
        if (van() >= 20) return; // mientras esperaba el turno lo llenaron otros
        cache.put('ingresos_fallidos', String(van() + 1), 21600);
        registrarBitacora_(email || '(desconocido)', 'login_fallido', 'usuarios', email || '', null, { motivo: motivo });
      }, 1000);
    }
  } catch (x) { console.error('No se pudo anotar el intento fallido: ' + x); }
  throw err_('AUTH', mensaje);
}

/** Nombre visible de quien hizo algo ('alguien@ejemplo.com' → 'Administrador'). */
function nombreUsuario_(email) {
  var e = String(email || '').trim().toLowerCase();
  if (!DB_.nombres) {
    var m = {};
    filas_('usuarios').forEach(function (u) { m[String(u.email).trim().toLowerCase()] = String(u.nombre || u.email); });
    m.migracion = 'Carga inicial';
    m['automático'] = 'Automático';
    DB_.nombres = m;
  }
  return DB_.nombres[e] || String(email || '');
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
  alargarSesion_(cache, token, s);
  return u;
}

/** Cada media hora de uso la sesión vuelve a valer 6 horas (hasta SESION_MAX_SEG desde el ingreso): así no se vence a mitad de una venta. */
function alargarSesion_(cache, token, s) {
  var ahora = ahora_().getTime(), quedan = Math.floor((num_(s.desde) + SESION_MAX_SEG * 1000 - ahora) / 1000);
  if (!s.desde || ahora - num_(s.usada) < 1800000 || quedan < 60) return;
  s.usada = ahora;
  try { cache.put('ses_' + token, JSON.stringify(s), Math.min(DURACION_SESION_SEG, quedan)); } catch (x) { console.warn('sesión sin alargar: ' + x); }
}
