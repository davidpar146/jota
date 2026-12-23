/* Conexión con el backend (Apps Script) o con la demostración en el navegador. */
(function () {
  'use strict';
  var CFG = window.JOTA_CONFIG || {};
  var DEMO = !String(CFG.API_URL || '').trim();
  /** Versión del servidor que necesita esta app (VERSION_API en apps-script/Config.gs). */
  var VERSION_SERVIDOR = '2.3.0';
  /** Desde esta el servidor reconoce un guardado repetido y guarda el costo en USDT. */
  var CON_CLAVES = '2.0.0';
  var ESPERA_MS = 90000;
  /** Subir el Excel o bajar todo puede tardar varios minutos: se espera hasta el límite de Google (6), para no dar por caído algo que sigue guardando. */
  var ESPERA_LARGA_MS = 370000, LARGAS = /^(cargarDatos|exportarTodo)$/;
  var SOLO_LEE = /^(get|lista|buscar|cotizar|medios|ping|login|pedidosAbiertos|datos|historial|exportar|revisar)/;
  /** true si la acción no cambia nada (la vista previa del Excel tampoco guarda). */
  function soloLee(action, data) { return SOLO_LEE.test(action) || (action === 'cargarDatos' && !(data && data.aplicar)); }

  /** code: AUTH | FORBIDDEN | VALIDATION | CONFLICT | CONFIRMAR | INTERNAL | RED. campo: qué dato confirma (CONFIRMAR). */
  function ApiError(code, mensaje, campo) { this.code = code; this.message = mensaje; this.campo = campo || ''; }
  ApiError.prototype = Object.create(Error.prototype);

  var alPerderSesion = null, alEscribir = [], versionServidor = '';
  /**
   * Guardados de los que no se sabe si quedaron {firma: {op, hora}}: van en camino o se perdió la respuesta. Si se repite exactamente lo mismo
   * (aunque haya cerrado la ventana, recargado la página o vuelto a entrar), va con la misma clave y no se guarda dos veces.
   */
  var DUDA_MS = 600000;
  /** Guardados nuevos que se suman cada vez que llegan: que otra cosa haya quedado bien no dice nada de estos, y repetirlos sería moverlo dos veces. */
  var SUMAN = /^(registrar\w+|pagarProveedor|usarSobrante|trasladarDinero|devolverAFavor|anotarCobro|conciliar|guardar(Pedido|PorPagar|Gasto|Reparacion))$/;
  function enDuda() { var l = U.store.get('en_duda') || {}; Object.keys(l).forEach(function (f) { if (!(Date.now() - l[f].hora < DUDA_MS)) delete l[f]; }); return l; }
  function ponerDudas(l) { if (Object.keys(l).length) U.store.set('en_duda', l); else U.store.del('en_duda'); }
  /** De lo que se guarda solo queda un número: los datos pueden traer costos. Lo que solo es una confirmación no cuenta. */
  function firmaDe(action, data) {
    var t = action + JSON.stringify(data, function (k, v) { return /^confirmar/.test(k) ? undefined : v; }), a = 5381, b = 52711;
    for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); a = (a * 33 ^ c) >>> 0; b = (b * 31 ^ c) >>> 0; }
    return a.toString(36) + b.toString(36) + t.length.toString(36);
  }

  function sesion() { return U.store.get('sesion'); }

  /** Avisa que lo que hay en memoria ya no sirve: se guardó algo o cambió quien usa la app. */
  function avisarCambio(accion, data) { alEscribir.forEach(function (f) { try { f(accion, data); } catch (e) { /* nada */ } }); }

  /**
   * Al salir, o si entra otra persona en la misma pestaña, no puede quedar nada del administrador: ni las listas en memoria ni los borradores
   * sin guardar (pueden traer costos). Los borradores del asistente sí se quedan: son trabajo por guardar y no tienen nada que esconder.
   */
  function olvidarPersona() {
    var borrar = / asistente$/.test(U.store.get('quien') || '') ? /^jota_sesion$/ : /^jota_(?!demo_)/;
    try { Object.keys(sessionStorage).forEach(function (k) { if (borrar.test(k)) sessionStorage.removeItem(k); }); } catch (e) { /* almacenamiento bloqueado */ }
    U.store.del('en_duda');
    avisarCambio('cambioDePersona');
  }

  /** Clave única de un guardado: si la red falla y se repite con la misma clave, el servidor no guarda dos veces. */
  function nuevaOp() {
    var a = '';
    try { a = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); } catch (e) { a = Math.random().toString(36).slice(2) + Date.now().toString(36); }
    return a;
  }

  /** Qué hacer si no llegó la respuesta. La versión anterior del servidor no reconoce un guardado repetido: con ella no se puede prometer. */
  function siNoLlego(cuerpo) {
    if (soloLee(cuerpo.action, cuerpo.data)) return 'Intente de nuevo.';
    return servidorViejo(CON_CLAVES) ? 'Antes de repetirlo, revise si ya quedó guardado.' : 'Intente de nuevo: si ya había quedado guardado, no se repite.';
  }

  function enviar(cuerpo) {
    if (DEMO) return window.JotaMock.handle(cuerpo);
    var corte = window.AbortController ? new AbortController() : null, tarde = false;
    var reloj = corte ? setTimeout(function () { tarde = true; corte.abort(); }, LARGAS.test(cuerpo.action) ? ESPERA_LARGA_MS : ESPERA_MS) : null;
    // text/plain = petición "simple": sin preflight CORS (Apps Script no lo soporta).
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(cuerpo),
      redirect: 'follow',
      cache: 'no-store',
      signal: corte ? corte.signal : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        // Página de error de Google en vez de la respuesta: no se sabe si alcanzó a guardar, se trata como un corte de red.
        try { return JSON.parse(t); } catch (e) { return { ok: false, code: 'RED', error: 'El servidor de Google no respondió bien. ' + siNoLlego(cuerpo) }; }
      });
    }).then(function (x) { clearTimeout(reloj); return x; }, function () {
      clearTimeout(reloj);
      return { ok: false, code: 'RED', error: tarde ? 'El servidor de Google tardó demasiado en responder. ' + siNoLlego(cuerpo) : 'Sin conexión con el servidor. Revise el internet. ' + siNoLlego(cuerpo) };
    });
  }

  /**
   * Envía y repite solo cuando es seguro: una vez si se cortó la red (lecturas o guardados con clave),
   * y hasta dos más si el servidor estaba ocupado con otro guardado (ya esperó 20 segundos y no hizo nada).
   * Algo de varios minutos que Google cortó no se vuelve a empezar solo: terminaría igual.
   */
  function insistir(cuerpo, seguro, cortes, turnos, alCorte) {
    var inicio = Date.now();
    return enviar(cuerpo).then(function (res) {
      if (!res || res.ok) return res;
      if (res.code === 'RED') alCorte();
      var corte = res.code === 'RED' && seguro && cortes > 0 && !(LARGAS.test(cuerpo.action) && Date.now() - inicio > ESPERA_MS), ocupado = !!res.ocupado && turnos > 0;
      if (!corte && !ocupado) return res;
      return new Promise(function (ok) { setTimeout(ok, corte ? 1500 : 2500); }).then(function () { return insistir(cuerpo, seguro, cortes - (corte ? 1 : 0), turnos - (ocupado ? 1 : 0), alCorte); });
    });
  }

  /**
   * Datos que un servidor anterior recibe y deja por fuera sin decirlo (la app se actualiza sola; el servidor, a mano): [acción, dato, desde qué versión se
   * guarda, qué hacer mientras tanto]. Una acción nueva no va aquí: esa sí contesta "Acción desconocida".
   */
  var CALLADOS = [
    [/^recibir/, 'costo_usdt', '2.0.0', function (d) { return 'el costo en USDT. Escríbalo en pesos (' + U.cop(d.costo_usdt * d.tasa) + ')'; }],
    [/^(crearVenta|editarVenta|entregarConsignacion|editarConsignacion)$/, 'recibe', '2.1.0', function () { return 'quién recibe. Deje vacío ese campo'; }],
    [/^guardarGasto$/, 'por_pagar', '2.2.0', function () { return 'los gastos sin pagar. Anótelo en Compras › Por pagar'; }],
    [/^guardarPorPagar$/, 'es_gasto', '2.2.0', function () { return 'que una deuda es un gasto. Déjela en "No"'; }],
    [/^guardarTercero$/, 'cupo_cop', '2.2.0', function () { return 'el cupo de crédito. Déjelo vacío'; }],
    [/^cargarDatos$/, 'hojas', '2.3.0', function () { return 'todo lo que puede traer este Excel. No lo suba'; }]
  ];
  function seCalla(action, data) { return CALLADOS.filter(function (c) { return data && data[c[1]] && c[0].test(action) && servidorViejo(c[2]); })[0]; }

  /**
   * Llama una acción. Devuelve data o lanza ApiError {code, message, campo}.
   * opts.op: clave del guardado (nuevaOp()); úsela siempre al guardar. Si eso mismo ya se había mandado y no se supo si quedó, aquí se cambia por
   * la clave de esa vez. opts.alRepetir(deAntes): ya había quedado. deAntes = en un intento del que se mostró un error (y no en uno que la app repitió sola).
   */
  function llamar(action, data, opts) {
    opts = opts || {};
    var callado = seCalla(action, data);
    if (callado) return llamar('ping').then(function () { // por si ya se publicó la nueva
      if (seCalla(action, data)) throw new ApiError('VALIDATION', 'El servidor de Google publicado todavía no guarda ' + callado[3](data) + ' mientras se publica la versión nueva.');
      return llamar(action, data, opts);
    });
    var s = sesion(), quien = U.store.get('quien'), lee = soloLee(action, data), firma = '', dudas = null, dudoso = false, deAntes = false;
    var cuerpo = { action: action, session: s ? s.session : '', data: data || {} };
    if (lee) { if (opts.op) cuerpo.op = opts.op; } else {
      firma = firmaDe(action, cuerpo.data); dudas = enDuda(); dudoso = !!dudas[firma];
      cuerpo.op = opts.op = dudoso ? dudas[firma].op : opts.op || nuevaOp();
      deAntes = Object.keys(dudas).some(function (f) { return dudas[f].op === cuerpo.op; });
      dudas[firma] = { op: cuerpo.op, hora: Date.now(), suma: SUMAN.test(action) && !cuerpo.data.id }; ponerDudas(dudas); // desde que sale: si la página se cierra a la mitad, tampoco se sabe
    }
    // El servidor de la versión anterior no conoce las claves: con él un guardado no se repite solo.
    return insistir(cuerpo, lee || !servidorViejo(CON_CLAVES), 1, 2, function () { dudoso = true; }).then(function (res) {
      // La pidió el administrador y ya no está: no le llega a quien entró después, porque le abriría una ficha o una pregunta con costos, o dejaría guardado lo que él escribía.
      if (s && s.rol === 'admin' && U.store.get('quien') !== quien) {
        if (!lee) avisarCambio(action, res && res.data);
        throw new ApiError('AUTH', 'Esta respuesta era de la sesión anterior.');
      }
      // Ocupado se trata como un corte: la pantalla conserva la clave y, al tocar de nuevo, no se guarda dos veces.
      var code = res && res.ok ? '' : res && res.ocupado ? 'RED' : (res && res.code) || 'INTERNAL';
      if (res && res.version) versionServidor = String(res.version);
      if (!lee) {
        dudas = enDuda();
        if (code === 'RED' || (code === 'AUTH' && dudoso)) dudas[firma] = { op: cuerpo.op, hora: Date.now(), suma: SUMAN.test(action) && !cuerpo.data.id };
        // Ya se sabe qué pasó. Si quedó, lo de antes también deja de estar en duda: hacer otra vez lo mismo (llevar, traer y volver a llevar un equipo) es a propósito.
        // Lo que se suma sigue en duda, a menos que se haya anulado algo: puede ser justo eso, para hacerlo de nuevo.
        else Object.keys(dudas).forEach(function (f) {
          var d = dudas[f];
          if (code ? d.op === cuerpo.op : f === firma || (action !== 'marcarLeidas' && (!d.suma || /^(anular|eliminar)/.test(action)))) delete dudas[f];
        });
        ponerDudas(dudas);
      }
      if (res && res.ok) {
        if (res.data && res.data.version && (action === 'login' || action === 'ping')) versionServidor = String(res.data.version);
        if (!lee) avisarCambio(action, res.data);
      }
      if (res && res.ok) {
        if (res.repetida && opts.alRepetir) opts.alRepetir(deAntes);
        return res.data;
      }
      var msg = (res && res.error) || 'Ocurrió un error.';
      if (/^Acción desconocida/.test(msg)) msg = 'Esta función necesita la versión nueva del servidor de Google. Falta publicarla (ver el aviso de arriba).';
      if (code === 'AUTH' && action !== 'login') {
        var hoy = sesion(), suya = !!s && !!hoy && hoy.session === s.session;
        if (suya) { U.store.del('sesion'); avisarCambio('sesionVencida'); } // los borradores se quedan por si vuelve a entrar la misma persona
        if (alPerderSesion && (suya || !hoy)) alPerderSesion(msg); // una respuesta tardía de la sesión anterior no saca a quien ya entró
      }
      throw new ApiError(code, msg, res && res.campo);
    });
  }

  function comparar(a, b) {
    var x = String(a).split('.'), y = String(b).split('.');
    for (var i = 0; i < 3; i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d; }
    return 0;
  }

  function servidorViejo(minima) { return !DEMO && comparar(versionServidor || '1.0.0', minima || VERSION_SERVIDOR) < 0; }

  window.API = {
    DEMO: DEMO,
    llamar: llamar,
    nuevaOp: nuevaOp,
    sesion: sesion,
    guardarSesion: function (s) {
      var quien = s.email + ' ' + s.rol, antes = U.store.get('quien');
      if (antes ? antes !== quien : !sesion()) olvidarPersona(); // si no se sabe de quién es lo que quedó, también se borra
      U.store.set('quien', quien);
      U.store.set('sesion', s);
    },
    cerrarSesion: olvidarPersona,
    alPerderSesion: function (fn) { alPerderSesion = fn; },
    /** fn(accion, data) después de cada guardado correcto, y cuando se sale, vence la sesión o entra otra persona (para olvidar listas en memoria). */
    alEscribir: function (fn) { alEscribir.push(fn); },
    /** servidorViejo(minima): true si el servidor publicado en Google es más viejo que el que necesita esta app (o que `minima`). */
    servidorViejo: servidorViejo,
    versionServidor: function () { return versionServidor; },
    ApiError: ApiError
  };
})();
