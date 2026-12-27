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

  var alPerderSesion = null, alEscribir = [], alEsperar = null, versionServidor = U.store.get('servidor') || ''; // la última que contestó: al recargar la página no se espera para saberla
  /**
   * Guardados de los que no se sabe si quedaron {firma: {op, hora}}: van en camino o se perdió la respuesta. Si se repite exactamente lo mismo
   * (aunque haya cerrado la ventana, recargado la página o vuelto a entrar), va con la misma clave y no se guarda dos veces.
   */
  var DUDA_MS = 600000;
  /** Guardados nuevos que se suman cada vez que llegan: que otra cosa haya quedado bien no dice nada de estos, y repetirlos sería moverlo dos veces. */
  var SUMAN = /^(registrar\w+|pagarProveedor|usarSobrante|trasladarDinero|devolverAFavor|anotarCobro|conciliar|guardar(Pedido|PorPagar|Gasto|Reparacion))$/;
  /**
   * Los que pagan algo: [a quién o qué, cómo se dice]. El valor lo propone la app con lo que se debe ("Factura más vieja"): si el primero sí quedó, el del segundo intento ya es otro y no se
   * reconocería como el mismo. Por eso, mientras no se sepa del primero, se pregunta.
   */
  var PAGAN = { registrarAbono: ['cliente_id', 'un abono de este cliente'], devolverAFavor: ['cliente_id', 'una devolución a este cliente'], registrarPagoPrestamo: ['prestamo_id', 'un pago de este préstamo'],
    pagarProveedor: ['cxp_id', 'un pago de esta deuda'], usarSobrante: ['cxp_id', 'lo que sobró de esta deuda'] };
  function enDuda() { var l = U.store.get('en_duda') || {}; Object.keys(l).forEach(function (f) { if (!(Date.now() - l[f].hora < DUDA_MS)) delete l[f]; }); return l; }
  function ponerDudas(l) { if (Object.keys(l).length) U.store.set('en_duda', l); else U.store.del('en_duda'); }
  /** De lo que se guarda solo queda un número: los datos pueden traer costos. Lo que solo es una confirmación no cuenta. */
  function firmaDe(action, data) {
    var t = action + JSON.stringify(data, function (k, v) { return /^confirmar/.test(k) ? undefined : v; }), a = 5381, b = 52711;
    for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); a = (a * 33 ^ c) >>> 0; b = (b * 31 ^ c) >>> 0; }
    return a.toString(36) + b.toString(36) + t.length.toString(36);
  }

  function sesion() { return U.store.get('sesion'); }
  // La sesión se vence a las 6 horas sin usarla (Google la alarga cada media hora) y a las 14 de haber entrado: ver alargarSesion_ en apps-script/Auth.gs
  var SIN_USO_MS = 19800000, ENTERA_MS = 50400000;
  /** Por la última vez que Google contestó, la sesión todavía sirve. Si no, nada de lo que se había visto sale antes de preguntarle: quien abrió el computador puede ser otra persona. */
  function vigente() { var s = sesion(), hoy = Date.now(); return !!s && hoy - s.usada < SIN_USO_MS && hoy - s.desde < ENTERA_MS; }

  // ---------- lo último que contestó cada consulta ----------
  /*
   * Google se toma varios segundos en contestar lo que sea. Por eso lo que ya contestó queda a la mano, solo en la memoria de esta pestaña (nada se guarda en el aparato):
   * - Con opts.sirve (ms), si contestó hace menos de eso se usa y no se vuelve a pedir.
   * - Mientras abre una pantalla (ver `abrir`), lo anterior se entrega de una vez y se pide lo de ahora: cuando llega, la pantalla se pone al día.
   * Con cualquier guardado deja de valer (lo recién guardado tiene que verse): lo que se pidió con otro número de `vez` ya no se entrega como de ahora. Se borra al salir, al vencer la sesión
   * y si entra otra persona, y lo de ayer no sirve. La sesión va en la clave: el asistente nunca recibe lo que leyó el administrador en la misma pestaña (trae costos).
   */
  var memoria = {}, vez = 0, abriendo = null, enCamino = 0, RECIEN_MS = 10000, PEGADA_MS = 12000;
  /**
   * Listas y resúmenes con que abre una pantalla. Lo demás (una factura, la ficha de un equipo, buscar, cotizar) siempre se espera: quien lo pidió no sabría que después llegó algo distinto.
   * Ninguna puede cambiar sola con los minutos (un "hace 3 minutos"): siempre parecería que algo cambió. Las de CON_HORA dicen a qué hora se pidieron, y eso no cuenta como cambio.
   */
  var LISTAS = /^(get(Inicio|Resumen|Cartera|Prestamos|Movimientos|EstadoCuenta|Tercero|Bitacora|Tasa|Pedido)|listar\w+|historialConsignaciones|listaPrecios|mediosPago)$/, CON_HORA = /^(getEstadoCuenta|listaPrecios)$/;
  function clave(action, data) { var s = sesion(); return (s ? s.session : '') + ' ' + action + ' ' + JSON.stringify(data || {}); }
  function sinHora(action, txt) { if (!CON_HORA.test(action)) return txt; var d = JSON.parse(txt); if (d) delete d.fecha; return JSON.stringify(d); }
  /** Lo leído hasta aquí ya no es lo de ahora. Tampoco lo que venga en camino: puede ser de antes de guardar. Lo que alguien esté esperando sale otra vez ya mismo: aguardar a que llegue lo que no sirve sería esperar dos veces. */
  function olvidar() {
    vez++;
    Object.keys(memoria).forEach(function (k) { var e = memoria[k].p, l = e && e.espera; if (l && clave(l[0], l[1]) === k) e.ok(esperar(k, l[0], l[1])); });
  }
  /**
   * Pide una lista y la recuerda → promesa con el texto de la respuesta: cada quien recibe su copia. Si esa misma ya viene en camino, se espera esa. Si lleva mucho se pudo quedar pegada: sale
   * otra, y todos los que la esperan reciben la primera que conteste (con Google lento, casi siempre la de antes). En la memoria queda la que salió de última.
   */
  function traer(k, action, data) {
    var m = memoria[k], de = vez, ks, e, sale;
    if (!m) {
      ks = Object.keys(memoria); // cada filtro y cada búsqueda es una consulta aparte: se guardan las últimas, no todas las del día
      if (ks.length >= 60) delete memoria[ks.filter(function (x) { return !memoria[x].p; }).sort(function (x, y) { return memoria[x].t - memoria[y].t; })[0]];
      m = memoria[k] = { txt: '', t: 0, dia: '', vez: -1, p: null, sale: 0, salio: 0 };
    }
    e = m.p;
    if (!e || e.de !== de) { e = m.p = { de: de, van: 0 }; e.llega = new Promise(function (ok, no) { e.ok = ok; e.no = no; }); }
    if (e.van && Date.now() - m.sale < PEGADA_MS) return e.llega;
    sale = m.sale = Date.now(); e.van++;
    pedir(action, data).then(function (d) {
      var txt = JSON.stringify(d === undefined ? null : d);
      if (sale >= m.salio) { m.salio = sale; m.txt = txt; m.t = Date.now(); m.dia = U.hoyISO(); m.vez = de; }
      if (m.p === e) m.p = null;
      e.ok(txt);
    }, function (x) {
      if (--e.van && x.code !== 'FORBIDDEN') return; // la otra todavía puede contestar
      if (m.p === e) m.p = null;
      e.no(x);
    });
    return e.llega;
  }
  /** traer(), dejando dicho que alguien lo espera (ver olvidar). */
  function esperar(k, action, data) { var p = traer(k, action, data); memoria[k].p.espera = [action, data]; return p; }
  /** Lo que contesta ahora. Si mientras venía se guardó algo, pudo salir de Google antes de ese guardado: se pide otra vez. */
  function deAhora(action, data) {
    var k = clave(action, data), de = vez;
    return esperar(k, action, data).then(function (txt) {
      var m = memoria[k];
      return de === vez || clave(action, data) !== k ? txt : m && m.vez === vez ? m.txt : deAhora(action, data);
    });
  }
  /** Lo mismo, avisando que alguien lo está esperando (ver API.alEsperar). */
  function esperada(action, data, aparte) { var p = deAhora(action, data); if (alEsperar) alEsperar(p, aparte, action); return p; }
  /**
   * Una pantalla empieza a abrir. Hasta soltar() o cerrar(), las listas que ya se habían visto hoy se entregan de una vez y se piden de nuevo; sin `mostro`, todo se espera.
   * mostro(a): se entregó algo de antes; a.viejo es la hora de lo más viejo. llego(a): ya se sabe de todas (y la pantalla ya terminó de abrir): a.cambio, si lo de ahora es
   * distinto a lo que se mostró; a.error, por qué no llegó. Si nada era de antes, no se llama ninguna de las dos. a.fallo: por qué no llegó una de las que hubo que esperar.
   * otraVez: la pantalla ya está a la vista y se pinta de nuevo. También se le entrega lo que tenía desde antes de un guardado (a.previa): eso es lo que se ve.
   * desde: lo que contestó después de esa hora ya es lo de ahora.
   */
  function abrir(mostro, llego, otraVez, desde) {
    var faltan = 1; // el 1 es la pantalla, que todavía no termina de abrir
    function una() { if (!--faltan && a.viejo) llego(a); }
    var a = {
      desde: desde || Date.now() - (mostro ? RECIEN_MS : 0), admite: !!mostro, otraVez: !!otraVez, viejo: 0, previa: false, cambio: false, error: null, fallo: null,
      mostrar: function (m, action, data) {
        var txt = m.txt;
        faltan++;
        esperada(action, JSON.parse(JSON.stringify(data || {}))).then(function (x) { if (sinHora(action, x) !== sinHora(action, txt)) a.cambio = true; una(); }, function (e) { a.error = a.error || e; una(); });
        if (!a.viejo || m.t < a.viejo) a.viejo = m.t;
        if (m.vez !== vez) a.previa = true;
        mostro(a);
        return JSON.parse(txt);
      },
      soltar: function () { if (abriendo === a) abriendo = null; },
      cerrar: function () { a.soltar(); a.cerrar = function () { /* ya cerró */ }; una(); }
    };
    abriendo = a;
    return a;
  }
  /** Va trayendo listas de a dos y sin avisar, para que estén cuando se abra una pantalla que las use. Si la persona está esperando algo, primero lo suyo. Un guardado o una falla cortan la tanda. */
  function adelantar(listas) {
    var de = vez, cola = listas.slice(), mias = 0;
    function otra() {
      if (!cola.length || de !== vez || !sesion()) return;
      if (enCamino > mias) { setTimeout(otra, 1000); return; }
      var x = cola.shift(), k = clave(x[0], x[1]);
      if (memoria[k] && memoria[k].vez === vez) { otra(); return; }
      mias++;
      traer(k, x[0], x[1]).then(function () { mias--; otra(); }, function () { mias--; cola = []; });
    }
    otra(); otra();
  }

  /** Avisa que lo que hay en memoria ya no sirve: se guardó algo o cambió quien usa la app. */
  function avisarCambio(accion, data) { if (accion === 'cambioDePersona' || accion === 'sesionVencida') { memoria = {}; olvidar(); } alEscribir.forEach(function (f) { try { f(accion, data); } catch (e) { /* nada */ } }); }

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
   * opts.sirve (ms), al leer: si esa consulta contestó hace menos de eso, no se vuelve a pedir.
   */
  function llamar(action, data, opts) {
    var sirve = (opts && opts.sirve) || 0, lista = LISTAS.test(action), a = abriendo;
    if (!soloLee(action, data) || !(sirve || lista)) return pedir(action, data, opts);
    var m = memoria[clave(action, data)];
    if (m && m.txt && m.dia === U.hoyISO() && vigente()) {
      // Mientras abre una pantalla manda la hora en que empezó a abrir: lo de hace un minuto se muestra, pero se vuelve a pedir.
      if (m.vez === vez && (a ? m.t >= a.desde : Date.now() - m.t < sirve)) { if (!a && alEsperar) alEsperar(null, true, action); return Promise.resolve(JSON.parse(m.txt)); }
      if (a && a.admite && lista && (m.vez === vez || a.otraVez)) return Promise.resolve(a.mostrar(m, action, data));
    }
    return esperada(action, data, !a).then(function (txt) { return JSON.parse(txt); }, function (e) { if (a) a.fallo = a.fallo || e; throw e; });
  }
  function pedir(action, data, opts) {
    opts = opts || {};
    if (U.sinTocar && !soloLee(action, data)) return Promise.reject(new ApiError('VALIDATION', 'Esto acaba de cambiar: mire cómo quedó y tóquelo otra vez.'));
    var callado = seCalla(action, data);
    if (callado) return llamar('ping').then(function () { // por si ya se publicó la nueva
      if (seCalla(action, data)) throw new ApiError('VALIDATION', 'El servidor de Google publicado todavía no guarda ' + callado[3](data) + ' mientras se publica la versión nueva.');
      return llamar(action, data, opts);
    });
    var s = sesion(), quien = U.store.get('quien'), lee = soloLee(action, data), firma = '', dudas = null, dudoso = false, deAntes = false, paga = PAGAN[action];
    var cuerpo = { action: action, session: s ? s.session : '', data: data || {} };
    if (lee) { if (opts.op) cuerpo.op = opts.op; } else {
      firma = firmaDe(action, cuerpo.data); dudas = enDuda(); dudoso = !!dudas[firma];
      if (paga) {
        paga = [action, cuerpo.data[paga[0]], paga[1]];
        var otros = dudoso ? [] : Object.keys(dudas).filter(function (f) { return dudas[f].paga === paga[0] + paga[1] && dudas[f].op !== opts.op; });
        if (otros.length && !cuerpo.data.confirmar_duda) return Promise.reject(new ApiError('CONFIRMAR', 'Hace un momento guardó ' + paga[2] + ' y no se supo si quedó. Mire primero si ya aparece. ¿Este es otro y también lo quiere guardar?', 'confirmar_duda'));
        otros.forEach(function (f) { delete dudas[f].paga; }); // ya dijo que es otro: no se le vuelve a preguntar
      }
      cuerpo.op = opts.op = dudoso ? dudas[firma].op : opts.op || nuevaOp();
      deAntes = Object.keys(dudas).some(function (f) { return dudas[f].op === cuerpo.op; });
      dudas[firma] = duda(); ponerDudas(dudas); // desde que sale: si la página se cierra a la mitad, tampoco se sabe
    }
    function duda() { return { op: cuerpo.op, hora: Date.now(), suma: SUMAN.test(action) && !cuerpo.data.id, paga: paga ? paga[0] + paga[1] : undefined }; }
    // El servidor de la versión anterior no conoce las claves: con él un guardado no se repite solo.
    enCamino++;
    return insistir(cuerpo, lee || !servidorViejo(CON_CLAVES), 1, 2, function () { dudoso = true; }).then(function (res) {
      enCamino--;
      if (!lee && action !== 'marcarLeidas') olvidar(); // haya quedado o no: si se perdió la respuesta, no se sabe
      // La pidió el administrador y ya no está: no le llega a quien entró después, porque le abriría una ficha o una pregunta con costos, o dejaría guardado lo que él escribía.
      if (s && s.rol === 'admin' && U.store.get('quien') !== quien) {
        if (!lee) avisarCambio(action, res && res.data);
        throw new ApiError('AUTH', 'Esta respuesta era de la sesión anterior.');
      }
      // Ocupado se trata como un corte: la pantalla conserva la clave y, al tocar de nuevo, no se guarda dos veces.
      var code = res && res.ok ? '' : res && res.ocupado ? 'RED' : (res && res.code) || 'INTERNAL';
      if (res && res.version) verServidor(res.version);
      if (code === 'FORBIDDEN') memoria = {}; // le quitaron el permiso: lo que alcanzó a leer no se le vuelve a mostrar
      if (!lee) {
        dudas = enDuda();
        if (code === 'RED' || (code === 'AUTH' && dudoso)) dudas[firma] = duda();
        else if (code === 'AUTH') delete dudas[firma]; // no alcanzó a hacer nada, pero de lo que ya estaba en duda en esa misma ventana se sigue sin saber
        // Ya se sabe qué pasó. Si quedó, lo de antes también deja de estar en duda: hacer otra vez lo mismo (llevar, traer y volver a llevar un equipo) es a propósito.
        // Lo que se suma sigue en duda, a menos que se haya anulado algo: puede ser justo eso, para hacerlo de nuevo.
        else Object.keys(dudas).forEach(function (f) {
          var d = dudas[f];
          if (d.op === cuerpo.op || (!code && action !== 'marcarLeidas' && (!d.suma || /^(anular|eliminar)/.test(action)))) delete dudas[f];
        });
        ponerDudas(dudas);
      }
      if (res && res.ok) {
        var abierta = s && sesion();
        if (abierta && abierta.session === s.session) { abierta.usada = Date.now(); abierta.desde = abierta.desde || abierta.usada; U.store.set('sesion', abierta); }
        if (!res.version && (action === 'login' || action === 'ping')) verServidor((res.data && res.data.version) || '1.0.0'); // el que no la dice es de los primeros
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

  function verServidor(v) { versionServidor = String(v); if (!DEMO) U.store.set('servidor', versionServidor); }
  /** Mientras nadie ha contestado no se sabe cuál es: sin `minima` (el aviso de que falta publicarla) no se da por vieja; con `minima` sí, que es lo prudente. */
  function servidorViejo(minima) { return !DEMO && !!(minima || versionServidor) && comparar(versionServidor || '1.0.0', minima || VERSION_SERVIDOR) < 0; }

  window.API = {
    DEMO: DEMO,
    llamar: llamar,
    abrir: abrir,
    olvidar: olvidar,
    adelantar: adelantar,
    nuevaOp: nuevaOp,
    sesion: sesion,
    vigente: vigente,
    guardarSesion: function (s) {
      var quien = s.email + ' ' + s.rol, antes = U.store.get('quien');
      if (antes ? antes !== quien : !sesion()) olvidarPersona(); // si no se sabe de quién es lo que quedó, también se borra
      s.usada = s.usada || Date.now(); s.desde = s.desde || s.usada;
      U.store.set('quien', quien);
      U.store.set('sesion', s);
    },
    cerrarSesion: olvidarPersona,
    alPerderSesion: function (fn) { alPerderSesion = fn; },
    /** fn(promesa, aparte, accion) con cada lista que hay que esperar. promesa: null si salió de la memoria, y ya no se espera la que se había pedido antes. aparte: no es de la pantalla que está abriendo; la pidió la persona (otro mes, otra pestaña) o hizo falta después de guardar. */
    alEsperar: function (fn) { alEsperar = fn; },
    /** fn(accion, data) después de cada guardado correcto, y cuando se sale, vence la sesión o entra otra persona (para olvidar listas en memoria). */
    alEscribir: function (fn) { alEscribir.push(fn); },
    /** servidorViejo(minima): true si el servidor publicado en Google es más viejo que el que necesita esta app (o que `minima`). */
    servidorViejo: servidorViejo,
    versionServidor: function () { return versionServidor; },
    ApiError: ApiError
  };
})();
