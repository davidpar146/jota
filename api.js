/* Conexión con el backend (Apps Script) o con el simulador del modo demostración. */
(function () {
  'use strict';
  var CFG = window.JOTA_CONFIG || {};
  var DEMO = !String(CFG.API_URL || '').trim();

  function ApiError(code, mensaje) { this.code = code; this.message = mensaje; }
  ApiError.prototype = Object.create(Error.prototype);

  var alPerderSesion = null;

  function sesion() { return U.store.get('sesion'); }

  /** Llama una acción. Devuelve data o lanza ApiError {code, message}. */
  function llamar(action, data) {
    var s = sesion();
    var cuerpo = { action: action, session: s ? s.session : '', data: data || {} };
    var p;
    if (DEMO) {
      p = window.JotaMock.handle(cuerpo);
    } else {
      // text/plain = petición "simple": sin preflight CORS (Apps Script no lo soporta).
      p = fetch(CFG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(cuerpo),
        redirect: 'follow',
        cache: 'no-store'
      }).then(function (r) {
        return r.text().then(function (t) {
          try { return JSON.parse(t); } catch (e) { return { ok: false, code: 'INTERNAL', error: 'El servidor respondió algo inesperado. Intente de nuevo.' }; }
        });
      }, function () {
        return { ok: false, code: 'INTERNAL', error: 'Sin conexión con el servidor. Revise el internet e intente de nuevo.' };
      });
    }
    return p.then(function (res) {
      if (res && res.ok) return res.data;
      var code = (res && res.code) || 'INTERNAL';
      var msg = (res && res.error) || 'Ocurrió un error.';
      if (code === 'AUTH' && action !== 'login') {
        U.store.del('sesion');
        if (alPerderSesion) alPerderSesion(msg);
      }
      throw new ApiError(code, msg);
    });
  }

  window.API = {
    DEMO: DEMO,
    llamar: llamar,
    sesion: sesion,
    guardarSesion: function (s) { U.store.set('sesion', s); },
    cerrarSesion: function () { U.store.del('sesion'); },
    alPerderSesion: function (fn) { alPerderSesion = fn; },
    ApiError: ApiError
  };
})();
