/* JOTA · arranque, ingreso, encabezado, rutas y campana de avisos. */
(function () {
  'use strict';
  var VERSION_APP = 29; // el mismo número de CACHE en sw.js y de data-app-version en index.html: una prueba revisa que coincidan
  /*
   * La página es lo primero que se lee, y este archivo lo último. Si no son de la misma versión, la nueva terminó de bajar justo en medio y quedaron
   * mezcladas: alguna pantalla no abriría, y sin aviso. Se abre otra vez, ya completa. Una sola vez: si sigue igual, o no se puede anotar, se deja así.
   */
  if (+document.documentElement.getAttribute('data-app-version') === VERSION_APP) U.store.del('mezclada');
  else if (!U.store.get('mezclada')) {
    U.store.set('mezclada', 1);
    if (U.store.get('mezclada')) { location.reload(); return; }
  }
  var h = U.h;
  var CFG = window.JOTA_CONFIG || {};
  var app = document.getElementById('app');
  var usuario = null;
  var alSalirFns = [];
  /* Pantalla abierta: su ctx, su ruta y, si la pantalla lo pide, cómo saber que hay algo escrito sin guardar. */
  var vista = null, rutaVista = '', hayCambios = null, preguntando = false, porApp = false;
  var abiertas = {}; // quién abrió de último cada ruta en esta pestaña
  function sinGuardar() { try { return !!hayCambios && !!hayCambios(); } catch (e) { return false; } }
  var timerCampana = null;
  var gisCargado = null, pedidosGis = 0;

  /* Subtítulo de cada pantalla. Si hay dos, el segundo es el del asistente. */
  var SUB = {
    'inicio/resumen': ['Resumen del negocio a hoy', 'Unidades, consignaciones y cobros pendientes'],
    'inicio/alertas': ['Lo que pide atención hoy'],
    'inicio/avisos': ['Lo que hizo el asistente'],
    'inicio/ayuda': ['Cómo se hace cada cosa, en pocos pasos'],
    'inventario/general': ['Todos los equipos con su ubicación'],
    'inventario/bodega': ['Equipos de una bodega o de un consignatario'],
    'inventario/trasladar': ['Mover uno o varios equipos entre bodegas'],
    'inventario/contar': ['Comparar lo que hay de verdad con lo que dice la app'],
    'inventario/servicio': ['Equipos en reparación: qué se les hace, cuánto cuesta y cuándo vuelven', 'Equipos en reparación y cuándo vuelven'],
    'inventario/productos': ['Corregir nombres, unir repetidos y ver cuántas unidades hay de cada uno'],
    'inventario/bodegas': ['Crear, cambiar o eliminar bodegas'],
    'compras/recepcion': ['Escanear IMEI por IMEI al recibir el pedido'],
    'compras/lote': ['Varios equipos de la misma referencia: una foto por caja'],
    'compras/pedidos': ['Lo pedido, lo recibido y lo pagado a cada tasa'],
    'compras/flete': ['El flete se divide en partes iguales entre los equipos'],
    'compras/porpagar': ['Lo que se debe a proveedores y transportadoras, y los gastos sin pagar'],
    'compras/proveedores': ['Datos de contacto y lo que se le debe a cada uno'],
    'ventas/nueva': ['De contado o a crédito, con su remisión'],
    'ventas/facturas': ['Ventas hechas, su remisión y si ya se envió el soporte'],
    'ventas/precio': ['Cuánto cobrarle a cada cliente por un equipo'],
    'ventas/lista': ['Para enviar por WhatsApp o en PDF'],
    'ventas/clientes': ['Datos, saldo y compras de cada cliente'],
    'ventas/margenes': ['Margen de cada cliente, historial y protección de la ganancia'],
    'cartera/porcobrar': ['Quién debe, cuánto y desde cuándo'],
    'cartera/abonos': ['Se aplican a la factura más vieja; lo que sobra pasa a la siguiente'],
    'cartera/consignacion': ['Entregar, vender o recibir de vuelta equipos en consignación'],
    'cartera/estado': ['Facturas, abonos y saldo de un cliente, para enviar'],
    'finanzas/resumen': ['Ventas, ganancia, gastos y caja por semana, mes, año o periodo'],
    'finanzas/gastos': ['Registrar, corregir o quitar gastos'],
    'finanzas/categorias': ['Crear, cambiar o quitar categorías de gasto'],
    'finanzas/bancos': ['Saldos y movimientos de cada cuenta'],
    'finanzas/medios': ['Agregar, cambiar o quitar medios de pago, 4x1000 y saldos iniciales'],
    'finanzas/conciliar': ['Comparar la app con el extracto del banco'],
    'finanzas/plan': ['Deuda, intereses y plan de abonos a capital'],
    'control/empresa': ['Encabezado, logo y condiciones de los documentos'],
    'control/parametros': ['Reglas del sistema: semáforos, plazo, redondeo y avisos'],
    'control/usuarios': ['Quién puede entrar y con qué permisos'],
    'control/bitacora': ['Quién hizo qué y cuándo'],
    'control/cargar': ['Suba datos nuevos o corregidos y revise los cambios antes de guardarlos'],
    'control/revisar': ['Mire si todo lo guardado cuadra y arregle lo que no'],
    'control/exportar': ['Copia de todos los datos en Excel']
  };

  // ---------------- rutas ----------------
  function leerRuta() {
    var hs = location.hash.replace(/^#\/?/, '');
    var partes = hs.split('?');
    var p = partes[0].split('/');
    var params = {};
    (partes[1] || '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      params[decodeURIComponent(i < 0 ? kv : kv.slice(0, i))] = decodeURIComponent(i < 0 ? '' : kv.slice(i + 1));
    });
    return { sec: p[0] || 'inicio', op: p[1] || '', params: params };
  }
  function hashDe(sec, op, params) {
    var q = Object.keys(params || {}).filter(function (k) { return params[k] !== undefined && params[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return '#' + sec + '/' + op + (q ? '?' + q : '');
  }
  function ir(sec, op, params, soloReemplazar) {
    var nuevo = hashDe(sec, op, params);
    if (soloReemplazar) { history.replaceState(null, '', nuevo); rutaVista = nuevo; abiertas[nuevo] = U.store.get('quien'); return; }
    siPuedeSalir(function () { if (location.hash === nuevo) pintar(); else { porApp = true; location.hash = nuevo; } });
  }
  /** Si la pantalla tiene algo escrito sin guardar, pregunta antes de dejarla. */
  function siPuedeSalir(seguir) {
    var va = UI.guardando(), cierra = seguir === salir;
    if (!sinGuardar() && !(va && cierra)) { seguir(); return; }
    if (preguntando) return;
    preguntando = true;
    U.confirmar(va ? 'Todavía se está guardando' : 'Hay cambios sin guardar', va ? (cierra ? 'Espere a que termine. Si cierra la sesión ahora sigue guardando, pero solo le podremos decir si quedó cuando vuelva a entrar.' : 'Si sale ahora, sigue guardando y le avisamos si quedó.') : 'Si sale de esta pantalla se pierde lo que escribió.', va ? 'Salir' : 'Salir sin guardar', false, true).then(function (si) { preguntando = false; if (si) { hayCambios = null; seguir(); } });
  }

  // ---------------- la sesión venció a mitad de algo ----------------
  /*
   * Lo que estaba escribiendo no se pierde: la pantalla y sus ventanas salen de la vista (tapan el ingreso y pueden tener costos a la vista de quien
   * entre después), pero quedan armadas aquí y vuelven si entra la misma persona. Si entra otra, se descartan.
   */
  var pausada = null, RECIENTE_MS = 1800000;
  ['input', 'change'].forEach(function (n) {
    document.addEventListener(n, function (e) {
      if (!e.target.closest || e.target.closest('.buscador, .periodo, .selector')) return; // buscar no es dejar algo escrito
      var d = e.target.closest('dialog, main'); if (d) d.escrito = Date.now();
    }, true);
  });
  function pausar() {
    var main = app.querySelector('main'), ventanas = Array.prototype.slice.call(document.querySelectorAll('dialog[open]'));
    var hay = !!usuario && !!vista && !!main && (sinGuardar() || Date.now() - (main.escrito || 0) < RECIENTE_MS || ventanas.some(function (d) { return d.escrito; }));
    Array.prototype.forEach.call(document.querySelectorAll('video'), function (v) { if (v.srcObject) v.srcObject.getTracks().forEach(function (t) { t.stop(); }); });
    if (!hay) return;
    pausada = { quien: usuario.email + ' ' + usuario.rol, main: main, ventanas: ventanas.filter(function (d) { return d.volverAAbrir && !d.querySelector('video, .cortina'); }), vista: vista, alDia: alDia, ruta: rutaVista, cambios: hayCambios, alSalir: alSalirFns, titulo: document.title, y: window.scrollY };
    alSalirFns = [];
    pausada.ventanas.forEach(function (d) { d.close(); d.remove(); });
  }
  /** true si se devolvió lo que estaba haciendo. */
  function reanudar() {
    var p = pausada; pausada = null;
    if (!p) return false;
    if (p.quien !== usuario.email + ' ' + usuario.rol) {
      p.alSalir.forEach(function (f) { try { f(); } catch (e) { /* nada */ } });
      p.ventanas.forEach(function (d) { d.dispatchEvent(new Event('cancel', { cancelable: true })); });
      return false;
    }
    if (location.hash !== p.ruta) history.replaceState(null, '', p.ruta); // tocó Atrás en el ingreso
    U.vaciar(app).appendChild(p.main);
    vista = p.vista; alDia = p.alDia; rutaVista = p.ruta; hayCambios = p.cambios; alSalirFns = p.alSalir; document.title = p.titulo;
    ponerAvisoVersion(); // si se supo mientras estaba en el ingreso
    p.ventanas.forEach(function (d) { d.volverAAbrir(); });
    vista.avisar('info', 'Su sesión había vencido. Aquí sigue lo que estaba haciendo.');
    window.scrollTo(0, p.y);
    alDia.reanudar(true);
    refrescarCampana();
    return true;
  }

  // ---------------- ingreso ----------------
  function cerrarVentanas() {
    Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function (d) { d.dispatchEvent(new Event('cancel', { cancelable: true })); });
  }
  // Sin nadie adentro no se abre ninguna: la ficha que alguien alcanzó a pedir antes de tocar "Salir" llegaría encima del ingreso, a la vista de quien entre después.
  new MutationObserver(function () { if (!usuario) cerrarVentanas(); }).observe(document.body, { childList: true });
  function pantallaIngreso(mensaje) {
    detenerCampana(); sinLeer = { n: 0, hora: 0 };
    usuario = null; vista = null; alDia = null; hayCambios = null;
    Menu.cerrar();
    cerrarVentanas(); // si la sesión vence con una ventana abierta, se cierra: tapa el ingreso y puede tener costos a la vista de quien entre después
    document.title = 'JOTA · Ingresar';
    var caja = h('div', { class: 'card', role: 'main' },
      h('div', { class: 'logo', 'aria-hidden': 'true' }, 'JOTA'),
      h('h1', null, 'Control de inventario y cartera'),
      h('p', { class: 'nota', style: 'font-size:13px' }, 'Equipos por IMEI, bodegas, consignación y cuentas por cobrar.'));
    var msg = h('div', { class: 'mensajes' });
    if (mensaje) msg.appendChild(U.aviso('adv', mensaje));
    caja.appendChild(msg);

    if (API.DEMO) {
      caja.appendChild(h('span', { class: 'etq-demo', style: 'align-self:center' }, 'MODO DEMOSTRACIÓN'));
      var b1 = h('button', { type: 'button', class: 'btn btn-pri', 'data-entrar': 'admin' }, 'Entrar como Administrador');
      var b2 = h('button', { type: 'button', class: 'btn', 'data-entrar': 'asistente' }, 'Entrar como Asistente');
      var entrar = function (rol, boton) {
        b1.disabled = b2.disabled = true;
        boton.textContent = 'Entrando…';
        API.llamar('login', { idToken: 'demo:' + rol }).then(iniciarSesion, function (e) {
          b1.disabled = b2.disabled = false; U.vaciar(msg).appendChild(U.aviso('error', e.message));
        });
      };
      b1.addEventListener('click', function () { entrar('admin', b1); });
      b2.addEventListener('click', function () { entrar('asistente', b2); });
      caja.appendChild(b1);
      caja.appendChild(b2);
      var origen = h('p', { class: 'nota' }, 'No hay servidor configurado (API_URL vacío): los datos viven solo en este navegador y nada se guarda en Google.');
      caja.appendChild(origen);
      JotaMock.cargar().then(function () { var o = JotaMock.origen(); if (o) origen.appendChild(document.createTextNode(' ' + o)); });
      caja.appendChild(h('button', { type: 'button', class: 'btn btn-peq', style: 'width:auto;min-height:36px;align-self:center', onClick: function () {
        JotaMock.reiniciar().then(function () { pantallaIngreso('Datos de demostración reiniciados.'); });
      } }, 'Reiniciar datos de demostración'));
    } else if (!String(CFG.OAUTH_CLIENT_ID || '').trim()) {
      caja.appendChild(U.aviso('error', 'Falta configurar OAUTH_CLIENT_ID en config.js. Sin él no se puede entrar con Google.'));
    } else {
      var cont = h('div', { id: 'gis-boton' }), intento = 0, puesto = false;
      caja.appendChild(cont);
      caja.appendChild(h('p', { class: 'nota' }, 'Solo pueden entrar los correos autorizados. Si deja de usarla, la sesión se cierra a las 6 horas.'));
      // El botón se baja de Google. Si no llega se vuelve a pedir desde aquí: recargar la página borraría lo que estaba escribiendo cuando venció la sesión.
      var ponerGoogle = function () {
        var mio = ++intento;
        function otraVez(t) {
          if (puesto || mio !== intento) return;
          U.vaciar(cont).appendChild(h('div', { class: 'pila' }, U.aviso('error', t), h('button', { type: 'button', class: 'btn', onClick: function () { gisCargado = null; ponerGoogle(); } }, 'Intentar de nuevo')));
        }
        U.vaciar(cont).appendChild(h('span', { class: 'nota' }, 'Cargando el botón de Google…'));
        setTimeout(function () { otraVez('El botón de Google se está demorando. Revise el internet.'); }, 12000);
        cargarGis().then(function (google) {
          if (puesto) return;
          puesto = true;
          google.accounts.id.initialize({
            client_id: CFG.OAUTH_CLIENT_ID,
            auto_select: true,
            cancel_on_tap_outside: false,
            callback: function (resp) {
              U.vaciar(msg).appendChild(U.aviso('info', 'Verificando…'));
              API.llamar('login', { idToken: resp.credential }).then(iniciarSesion, function (e) {
                U.vaciar(msg).appendChild(U.aviso('error', e.message));
              });
            }
          });
          U.vaciar(cont);
          google.accounts.id.renderButton(cont, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'es', width: 280 });
          google.accounts.id.prompt();
        }, function () { otraVez('No se pudo cargar el ingreso de Google. Revise el internet.'); });
      };
      ponerGoogle();
    }
    U.vaciar(app).appendChild(h('div', { class: 'ingreso' }, caja));
  }
  function cargarGis() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve(window.google);
    if (gisCargado) return gisCargado;
    gisCargado = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      // Al reintentar cambia la dirección (es el mismo programa): con la misma, el navegador se queda esperando el pedido que está pegado
      s.src = 'https://accounts.google.com/gsi/client' + (pedidosGis++ % 2 ? '?hl=es' : ''); s.async = true; s.defer = true;
      s.onload = function () { if (window.google && window.google.accounts) resolve(window.google); else s.onerror(); }; // un wifi que pide registrarse contesta otra cosa
      s.onerror = function () { gisCargado = null; reject(new Error('gis')); };
      document.head.appendChild(s);
    });
    return gisCargado;
  }
  function iniciarSesion(d) {
    var s = { session: d.session, email: d.email, nombre: d.nombre, rol: d.rol }, antes = U.store.get('quien');
    API.guardarSesion(s);
    usuario = s;
    // Quien vuelve a entrar sigue donde iba y con lo que estaba escribiendo. Si entra otra persona, no cae en la pantalla ni en el cliente que tenía abiertos la anterior, tampoco si en el ingreso
    // tocaron "atrás"; un enlace que abrieron después sí se respeta. Con la página recién cargada no se sabe quién abrió la ruta: se toma como de quien estaba.
    var yo = U.store.get('quien'), de = abiertas[location.hash] || (rutaVista ? yo : antes);
    if (!location.hash || (de && de !== yo)) history.replaceState(null, '', '#inicio/resumen'); // sin avisar el cambio: la pantalla se pinta una sola vez
    if (!reanudar()) { Pantallas.limpiarSesion(); pintar(); }
    window.dispatchEvent(new CustomEvent('jota:entro')); // si había quedado algo por decirle de un guardado, es ahora
    iniciarCampana(); adelantar(1500);
  }
  function salir() {
    API.cerrarSesion();
    Pantallas.limpiarSesion();
    if (!API.DEMO && window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    history.replaceState(null, '', location.pathname + location.search);
    pantallaIngreso('Sesión cerrada.');
  }

  // ---------------- campana ----------------
  var campana = null, sinLeer = { n: 0, hora: 0 }; // la última cuenta: el encabezado se arma de nuevo en cada pantalla y no debe decir 0 mientras contestan
  function pintarCampana() {
    if (!campana) return;
    campana.querySelector('.cuenta').textContent = String(sinLeer.n);
    campana.classList.toggle('hay', sinLeer.n > 0);
    campana.setAttribute('aria-label', 'Avisos: ' + sinLeer.n + ' sin leer');
  }
  /** alCambiar: al pasar de una pantalla a otra. Si se preguntó hace menos de 30 segundos no se vuelve a preguntar (vienen hasta 300 avisos). */
  function refrescarCampana(alCambiar) {
    if (!usuario || usuario.rol !== 'admin' || !campana || (alCambiar === true && Date.now() - sinLeer.hora < 30000)) return Promise.resolve();
    var de = usuario;
    return API.llamar('getNotificaciones').then(function (l) {
      if (de !== usuario) return; // salió, o entró otra persona, mientras contestaban
      sinLeer = { n: (l || []).filter(function (x) { return !(x.leida === true || x.leida === 'TRUE'); }).length, hora: Date.now() };
      pintarCampana();
    }, function () { /* silencioso */ });
  }
  function iniciarCampana() {
    detenerCampana();
    if (!usuario || usuario.rol !== 'admin') return;
    timerCampana = setInterval(function () { if (!document.hidden) refrescarCampana(); }, 60000);
  }
  function detenerCampana() { if (timerCampana) clearInterval(timerCampana); timerCampana = null; }

  // ---------------- pintar ----------------
  function pintar() {
    if (!usuario) return;
    alSalirFns.forEach(function (f) { try { f(); } catch (e) { /* nada */ } });
    alSalirFns = [];
    Menu.cerrar(); U.sinTocar = false;
    var admin = usuario.rol === 'admin';
    var r = leerRuta();
    var hall = Menu.buscar(admin, r.sec, r.op), ajena = null;
    if (!hall) {
      // Ruta inexistente o sin permiso (p. ej., el asistente abre un enlace de Finanzas): vuelve al inicio y, si es de las del administrador, se le dice.
      var sec = Menu.menuPara(admin).filter(function (s) { return s.id === r.sec; })[0];
      if (sec && !r.op) { ir(sec.id, sec.ops[0].id); return; }
      ajena = r.op ? Menu.buscar(true, r.sec, r.op) : Menu.menuPara(true).some(function (s) { return s.id === r.sec; });
      history.replaceState(null, '', '#inicio/resumen');
      r = leerRuta();
      hall = Menu.buscar(admin, 'inicio', 'resumen');
    }
    var secDef = hall.sec, opDef = hall.op;
    var clave = secDef.id + '/' + opDef.id;
    var sub = SUB[clave] ? (SUB[clave][admin ? 0 : 1] || SUB[clave][0]) : '';
    var titulo = clave === 'inicio/resumen' ? 'Inicio' : opDef.label;
    document.title = titulo + ' · JOTA';

    var btnJota = h('button', { type: 'button', class: 'btn-jota', 'aria-label': 'Abrir menú', 'aria-haspopup': 'dialog', onClick: function () {
      Menu.abrir({ admin: admin, sec: secDef.id, op: opDef.id, ir: function (s, o) { ir(s, o); } });
    } }, h('b', null, 'JOTA'), h('span', null, 'menú'));
    var ruta = h('nav', { class: 'ruta', 'aria-label': 'Ruta' },
      h('button', { type: 'button', onClick: function () { btnJota.click(); } }, 'JOTA'), ' › ',
      h('button', { type: 'button', onClick: function () { ir(secDef.id, secDef.ops[0].id); } }, secDef.label), ' › ',
      h('span', { 'aria-current': 'page' }, opDef.label));
    var der = h('div', { class: 'top-der' });
    if (API.DEMO) der.appendChild(h('span', { class: 'etq-demo', title: 'Datos de prueba en este navegador' }, 'DEMOSTRACIÓN'));
    der.appendChild(h('div', { class: 'usuario' }, h('b', null, usuario.nombre), h('span', { class: 'al-dia', role: 'status' }), h('span', { class: 'correo' }, usuario.email)));
    campana = null;
    if (admin) {
      campana = h('button', { type: 'button', class: 'btn btn-campana', 'aria-label': 'Avisos', onClick: function () { ir('inicio', 'avisos'); } },
        svgCampana(), h('span', { class: 'cuenta' }, '0'));
      pintarCampana();
      der.appendChild(campana);
    }
    if (clave !== 'inicio/ayuda') der.appendChild(h('button', { type: 'button', class: 'btn btn-ayuda', 'aria-label': 'Ayuda de esta pantalla', title: 'Ayuda', onClick: function () { ir('inicio', 'ayuda', { de: clave }); } }, '?'));
    der.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { siPuedeSalir(salir); } }, 'Salir'));

    var mensajes = h('div', { class: 'mensajes', role: 'status' });
    var contenido = h('div', { class: 'pila', style: 'gap:16px' });
    var main = h('main', { class: 'main' },
      h('header', { class: 'top' }, h('div', { class: 'top-izq' }, btnJota, h('div', null, ruta, h('h1', { class: 'titulo' }, titulo), sub ? h('p', { class: 'subtitulo' }, sub) : null)), der),
      mensajes, contenido);
    U.vaciar(app).appendChild(main);
    ponerAvisoVersion(); ponerAvisoServidor();
    quieta(); window.scrollTo(0, 0);

    rutaVista = location.hash; abiertas[rutaVista] = U.store.get('quien'); hayCambios = null;
    var ctx = {
      root: contenido, admin: admin, usuario: usuario, sec: secDef.id, op: opDef.id, opDef: opDef, params: r.params,
      ir: ir,
      avisar: function (tipo, texto) {
        if (vista && vista !== ctx) { if (tipo === 'ok') vista.avisar(tipo, texto); return; } // terminó de guardar cuando ya estaba en otra pantalla: se le dice allá
        U.vaciar(mensajes).appendChild(U.aviso(tipo, texto)); mensajes.scrollIntoView({ block: 'nearest' });
      },
      limpiarAvisos: function () { U.vaciar(mensajes); },
      /** Desde cero y esperando lo de ahora: la usa quien acaba de guardar o toca "Intentar de nuevo". */
      recargar: function () { if (vista === ctx) { API.olvidar(); main.escrito = 0; alDia.cargar(); } },
      alSalir: function (f) { if (vista === ctx) alSalirFns.push(f); },
      /** f() dice si hay algo escrito sin guardar: antes de ir a otra pantalla se pregunta. Se olvida al cambiar de pantalla. */
      vigilarCambios: function (f) { if (vista === ctx) hayCambios = f; },
      refrescarCampana: refrescarCampana,
      /** Promesa: true si esta página ya no es la publicada (queda dicho arriba, con el botón para actualizarla). Si en 4 segundos no se sabe, false. */
      versionVieja: function () { return Promise.race([revisarVersion(), new Promise(function (listo) { setTimeout(function () { listo(hayVersion); }, 4000); })]); }
      // releer: la pone cada pantalla: trae otra vez lo suyo sin perder los filtros, lo elegido ni lo escrito
      // ponerAlDia: en vez de releer, la de un formulario: trae las listas sin tocar lo que la persona está armando. Las dos devuelven la promesa de cuando terminan, y si falla la dejan fallar (ver seguirla)
    };
    vista = ctx; U.abrio = Date.now();
    alDia = seguirla(ctx, main, function () {
      var fn = Pantallas.S[opDef.screen];
      if (fn) return fn(ctx);
      U.vaciar(contenido).appendChild(h('div', { class: 'card vacio' }, 'Esta pantalla no está disponible.')); return null;
    });
    alDia.cargar();
    if (ajena) ctx.avisar('adv', 'Ese enlace es de una pantalla del administrador. Si necesita algo de ahí, pídaselo.'); // sin nombrarla: el asistente no tiene por qué saber qué hay en Finanzas
    refrescarCampana(true);
  }
  // ---------------- lo de antes, mientras llega lo de ahora ----------------
  /*
   * Google tarda varios segundos en contestar. Al volver a una pantalla se pinta de una vez con lo último que contestó (ver `abrir` en api.js) y, cuando llega lo de ahora, se
   * pone al día sola; si nada cambió, no se vuelve a pintar. Nunca puede engañar: mientras se ve lo de antes un letrero lo dice, y las ventanas que usan esos datos esperan tapadas.
   */
  var alDia = null, ultimo = 0, toco = 0, apretado = false, tocado = null, VIEJO_MS = 300000;
  var LENTO = 'El internet está lento o Google se está demorando. Apenas conteste, aquí sale sola la información.';
  // Siempre se espera lo de ahora: donde se compara, se exporta o se edita en bloque, y al llegar con algo ya escogido o que se abre solo (con lo de antes podría no salir, o un cambio lo cerraría)
  var ESPERAN = /^(inventario\/contar|finanzas\/conciliar|control\/(cargar|revisar|exportar|empresa|parametros)|ventas\/margenes)$/;
  var ESPERAN_CON = { abonos: 'favor', medios: 'saldos', clientes: 'completar', proveedores: 'completar', pedidos: 'editar nuevo', flete: 'p equipos nuevo', porpagar: 'd pago', gastos: 'g', consignacion: 't equipos' };
  function siempreEspera(ctx) { return ESPERAN.test(ctx.sec + '/' + ctx.op) || (ESPERAN_CON[ctx.op] || '').split(' ').some(function (k) { return ctx.params[k]; }); }
  /** "10:35"; si no es de hoy (la pantalla quedó abierta), "10:35 del 26/12". */
  function hora(ms) { var d = new Date(ms), t = d.toTimeString().slice(0, 5); return d.toDateString() === new Date().toDateString() ? t : t + ' del ' + d.getDate() + '/' + (d.getMonth() + 1); }
  // Cuando la pantalla cambia sola, lo que la persona estaba mirando se queda donde estaba
  var TOCABLE = 'button, a, label, summary, tr', CAJAS = '.selec-lista, .combo-lista, .tm-detalle' /* se corren por dentro */, cambio = null;
  /** De quién es algo que se puede tocar: el número del equipo, la factura, la cuenta… que lleva su renglón o su tarjeta. En muchas pantallas todos los botones dicen lo mismo. */
  var FICHA = 'tr, [data-id], [data-cliente], [data-cuenta], [data-prestamo]';
  function deQuien(n) { var f = n.closest(FICHA), d = f ? f.dataset : {}; return d.fila || d.id || d.cliente || d.cuenta || d.prestamo || ''; }
  /** De quién es, qué dice su renglón o su tarjeta y qué dice él: por eso se reconoce después de pintarlo otra vez. */
  function senas(n) { var f = n.closest(FICHA); return [deQuien(n), f && f !== n ? f.textContent : '', n.getAttribute('aria-label') || n.textContent].filter(Boolean).join('|'); }
  /** Lo que se puede tocar en la pantalla: qué dice, dónde está y si se alcanza a ver. */
  function tocables(root) {
    return Array.prototype.map.call(root.querySelectorAll(TOCABLE), function (n) {
      var en = n.getBoundingClientRect(), caja = n.closest(CAJAS), c = caja ? caja.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      return { nodo: n, senas: senas(n), de: deQuien(n), en: en, ve: en.height > 0 && en.bottom > Math.max(c.top, 0) && en.top < Math.min(c.bottom, window.innerHeight) };
    }).filter(function (x) { return x.senas; });
  }
  /** {lo que dice: el que lo dice}. null si lo dicen dos: no se sabe cuál es. */
  function porSenas(l) { var m = Object.create(null); l.forEach(function (x) { m[x.senas] = x.senas in m ? null : x; }); return m; }
  /** Después del cambio: casi todo lo que se alcanzaba a ver vuelve a su altura, aunque arriba haya llegado algo más. habia: los tocables de antes. arriba: no había bajado la página, y ahí se queda: lo más nuevo llega de primero. → los de ahora, por lo que dicen */
  function enSuSitio(root, habia, arriba) {
    var antes = porSenas(habia), hay = porSenas(tocables(root)), este;
    function cajaDe(n) { var c = n.closest(CAJAS); return c && c.scrollHeight > c.clientHeight ? c : null; } // si ahí cabe todo, se corre la página
    /** Cuánto se corrió lo que más ocupa de lo que se veía en esa caja (null: en la página): las filas, y no los filtros de arriba. */
    function corrio(caja) {
      var van = {}, mas = 0;
      habia.forEach(function (x) {
        var ahora = x.ve && antes[x.senas] && hay[x.senas], d;
        if (!ahora || cajaDe(ahora.nodo) !== caja) return;
        d = Math.round(ahora.nodo.getBoundingClientRect().top - x.en.top); van[d] = (van[d] || 0) + x.en.width * x.en.height;
        if (van[d] > (van[mas] || 0)) mas = d;
      });
      return mas;
    }
    if (!arriba) window.scrollBy(0, corrio(null));
    Array.prototype.forEach.call(root.querySelectorAll(CAJAS), function (c) { c.scrollTop += corrio(c); });
    este = cambio = { root: root, habia: cambio && cambio.root === root ? cambio.habia : habia, hay: hay, y: window.scrollY }; // si fueron dos cambios seguidos, vale lo que había antes del primero
    setTimeout(function () { if (cambio === este) cambio = null; }, 600);
    return hay;
  }
  /** Lo mismo para la pantalla que vuelve a pintar una lista por su cuenta, mientras la persona la sigue usando. */
  U.sinMover = function (root, fn) { var habia = tocables(root); fn(); enSuSitio(root, habia, window.scrollY <= 0); };
  // El toque que ya venía en camino cuando algo se corrió no cuenta: era para lo que estaba ahí, y no para lo que quedó debajo del dedo. Solo ese: lo que haga después ya es viendo lo nuevo
  window.addEventListener('click', function (e) {
    var c = cambio, en = c && c.y === window.scrollY && e.target.closest(TOCABLE), era, estaba;
    if (!c || !e.detail) return;
    cambio = null;
    if (!en || !c.root.contains(en)) return;
    function ahi(x) { return x.ve && e.clientX >= x.en.left && e.clientX <= x.en.right && e.clientY >= x.en.top && e.clientY <= x.en.bottom; }
    era = c.habia.filter(function (x) { return x.senas === senas(en); }); estaba = c.habia.filter(ahi).pop();
    if (era.some(ahi) || !(era.length || (estaba && (estaba.de !== deQuien(en) || estaba.senas in c.hay)))) return; // sigue ahí, o solo cambió lo que dice
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'click', 'keydown', 'input', 'wheel', 'scroll'].forEach(function (n) {
    document.addEventListener(n, function (e) {
      ultimo = Date.now();
      if (n !== 'scroll') toco = ultimo; // la página también se corre sola, por el impulso o porque cambió de alto
      if (e.isTrusted && /^(pointerdown|touchstart|click|keydown)$/.test(n)) U.sinTocar = false;
      if (e.touches) apretado = e.touches.length > 0;
      else if (/^pointer/.test(n) && e.pointerType !== 'touch') apretado = n === 'pointerdown';
      else if (/^(click|input)$/.test(n)) apretado = n === 'click' && e.target.matches('select, input[type="date"]'); // la lista y el calendario se abren por fuera de la página: hasta que elija, como si siguiera apretando
      if (n === 'click') { tocado = e.target.closest(TOCABLE); setTimeout(function () { tocado = null; }, 0); }
      if (/^(keydown|input|wheel)$/.test(n)) cambio = null;
      if (alDia && /^(pointerdown|click|keydown)$/.test(n)) alDia.soltar(); // lo que abra desde ahora espera lo suyo: una ventana, un documento, otra pestaña
    }, { capture: true, passive: true });
  });
  U.alAbrir = function (m, o) { if (alDia) alDia.tapar(m, o); };
  U.deAntes = function () { return alDia ? alDia.deAntes() : ''; };

  /** Lleva la cuenta de lo que muestra una pantalla: si es de antes, si ya llegó lo de ahora y qué ventanas lo están esperando. armar(): la pinta desde cero, y devuelve su promesa. */
  function seguirla(ctx, main, armar) {
    var a = null, armada = false, otraVez = false /* algo se terminó de guardar mientras abría */, vieja = false, viejo = 0 /* de qué hora es */, fresca = 0 /* cuándo quedó al día */, esperando = false, tapadas = [], reloj = 0, turno = 0, lentas = 0, lento = null, pedidas = {}, letrero = main.querySelector('.al-dia');
    var yo = {
      cargar: cargar, refrescar: refrescar, tapar: tapar, esperar: esperar,
      soltar: function () { if (a) a.soltar(); },
      deAntes: function () { return vieja ? '_de_las_' + hora(viejo).replace(/\W+/g, '_') : ''; },
      /** La persona volvió después de un rato: lo que está a la vista puede ser de ayer. Si dejó una ventana abierta, apenas la cierre: mientras tanto lo de atrás no se mueve. */
      despertar: function () {
        var v = document.querySelector('dialog[open]');
        if (vista !== ctx || !armada || vieja || Date.now() - fresca < VIEJO_MS) return;
        if (v) v.addEventListener('close', function () { setTimeout(yo.despertar, 0); }, { once: true });
        else if (refrescar()) U.abrio = Date.now(); // empieza otra visita: lo que leyó antes de irse tampoco sirve en las otras pestañas
      },
      /** Vuelve a intentar lo que quedó sin poner: no llegó, o la persona estaba escribiendo. siempre === true: también lo que se está esperando, porque venció la sesión y eso no va a llegar. */
      reanudar: function (siempre) { if (vista === ctx && (siempre === true ? vieja || a.fallo : vieja && !esperando)) refrescar(); }
    };
    function decir(texto) {
      clearTimeout(reloj); letrero.textContent = texto;
      main.classList.toggle('actualizando', esperando);
      main.classList.toggle('previa', vieja && a.previa && !ctx.ponerAlDia); // es de antes de guardar algo: se ve apagado. Un formulario no, que ahí está escribiendo
    }
    /** Pone o quita algo arriba sin que se corra lo que está mirando. */
    function sinMover(fn) { var habia = tocables(ctx.root); fn(); enSuSitio(ctx.root, habia); }
    function quitar(n) { if (n && n.isConnected) sinMover(function () { n.remove(); }); }
    /** Aviso que se queda pegado arriba, aunque la persona baje. */
    function fijo(tipo, texto, boton, fn) {
      var n = U.aviso(tipo, texto);
      n.classList.add('aviso-fijo'); n.setAttribute('data-al-dia', '1');
      if (boton) n.appendChild(h('button', { type: 'button', class: 'btn', onClick: fn }, boton));
      sinMover(function () { var ya = main.querySelector('[data-al-dia]'); if (ya) ya.remove(); main.insertBefore(n, main.querySelector('.mensajes')); });
      return n;
    }
    /** Se va con el siguiente toque. */
    function avisarCambio() { var n = fijo('adv', 'Llegaron cambios: mire cómo quedó y, si hace falta, ábralo otra vez.'); n.setAttribute('data-cambio', '1'); ctx.root.addEventListener('click', function () { quitar(n); }, { once: true, capture: true }); }
    /**
     * Algo que se está esperando de Google: si a los 12 segundos no ha llegado se dice, también en la ventana que lo espera. cual: la consulta, si no es de las que abren la pantalla.
     * Cuando ya no la espera nadie no se dice nada: pidió la misma con otros datos (otro mes; sin p, si salió de la memoria), o cerró la ventana que la pidió.
     */
    function esperar(p, cual) {
      var l = document.querySelectorAll('dialog[open]'), lenta = false, demora;
      function ya() { clearTimeout(demora); if (lenta && !--lentas) quitar(lento); lenta = false; }
      if (cual && pedidas[cual]) pedidas[cual]();
      if (!p) return;
      demora = setTimeout(function () {
        lenta = true; lentas++;
        if (!main.querySelector('[data-al-dia]')) lento = fijo('info', LENTO);
        tapadas.forEach(function (m) { m.cortina.textContent = LENTO; });
      }, 12000);
      if (cual) { pedidas[cual] = ya; if (l.length) l[l.length - 1].addEventListener('close', ya, { once: true }); }
      p.then(ya, ya);
    }

    /** Desde cero, entregándole lo que ya se había visto hoy. */
    function cargar() {
      var mia = a = siempreEspera(ctx) ? API.abrir() : API.abrir(mostro, llego), p = null;
      clearTimeout(turno); armada = otraVez = vieja = esperando = false; fresca = Date.now(); decir(''); quitar(main.querySelector('[data-al-dia]'));
      if (cerrarTapadas()) avisarCambio();
      function termino() { if (mia === a) { armada = true; if (!sinNada() && otraVez && !refrescar()) cargar(); } mia.cerrar(); }
      setTimeout(function () { if (!p || !p.then) termino(); }, 0); // no dice cuándo termina, o falló de una vez
      p = armar();
      if (!p || !p.then) return;
      esperar(p);
      p.then(null, function (e) { ctx.avisar('error', e.message || 'Error'); }).then(termino);
    }
    /**
     * Pinta otra vez la pantalla sin quitarle nada a la persona. Lo que no sea de ahora se pide, y mientras llega se ve como estaba y lo dice. Es para cuando llega algo distinto, cuando
     * un guardado que terminó después la dejó vieja y al intentar de nuevo. desde: ver API.abrir. cerrada: la ventana que se le acaba de cerrar, si había.
     * → false si no se puede: está a mitad de algo, como escribir los precios.
     */
    function refrescar(desde, cerrada) {
      var fn = ctx.ponerAlDia || ctx.releer, antes = a, b, habia, lados, y = window.scrollY, toque = toco, p;
      function tablas() { return Array.prototype.slice.call(ctx.root.querySelectorAll('.tabla')); }
      if (!armada) { otraVez = true; return true; } // todavía está abriendo, y una de sus listas pudo llegar antes de eso: apenas termine
      b = a = API.abrir(mostro, llego, true, desde); habia = tocables(ctx.root); lados = tablas().map(function (n) { return n.scrollLeft; });
      p = fn && fn();
      if (!p || !p.then) { b.soltar(); a = antes; return false; }
      clearTimeout(turno); quitar(main.querySelector('[data-al-dia]:not([data-cambio])'));
      if (!b.viejo) { if (!vieja) viejo = U.abrio; actualizando(); } // hasta que se pinte, lo que se ve es lo de antes
      function pintada(e) {
        var hay;
        if (a === b && vista === ctx && !sinNada()) {
          if (toco === toque) window.scrollTo(0, y);
          tablas().forEach(function (n, i) { if (lados[i]) n.scrollLeft = lados[i]; });
          hay = toco === toque ? enSuSitio(ctx.root, habia, y <= 0) : {};
          b.error = b.error || e || b.fallo;
          if (b.error) noLlego(cerrada);
          else if (!b.viejo) { vieja = esperando = false; fresca = Date.now(); decir('Actualizado con lo último'); reloj = setTimeout(decir, 4000, ''); cerrada = cerrada || cerrarTapadas(); }
          if (cerrada && !b.error) volverAAbrir(porSenas(habia)[cerrada.de] && hay[cerrada.de]); // si antes lo decían dos, el que queda puede ser el otro
        }
        b.cerrar();
      }
      p.then(function () { pintada(); }, pintada);
      return true;
    }
    /** suyo: lo que había tocado para abrir la ventana, si quedó igual. Se abre otra vez, ya con lo de ahora (y U.sinTocar cuida que ese toque no haga nada más); si no, se dice por qué se cerró. */
    function volverAAbrir(suyo) {
      if (suyo && suyo.nodo.getBoundingClientRect().height) { suyo.nodo.focus({ preventScroll: true }); U.sinTocar = true; suyo.nodo.click(); } // si ya no se ve (no queda ninguno marcado) no hay qué abrir
      if (!document.querySelector('dialog[open]')) avisarCambio();
    }
    function mostro(x) { if (x === a) { viejo = x.viejo; actualizando(); } }
    function actualizando() { vieja = esperando = true; decir(Date.now() - viejo > VIEJO_MS ? 'De las ' + hora(viejo) + ' · actualizando…' : 'Actualizando…'); }
    /** No llegó, y la pantalla lo dice en vez de lo que mostraba: no queda nada de antes a la vista. */
    function sinNada() {
      if (!ctx.root.querySelector('[data-fallo]')) return false;
      vieja = esperando = false; decir(''); cerrarTapadas();
      return true;
    }
    /** Ya se sabe si lo que se ve es lo de ahora. Con la sesión vencida no hay pantalla: manda el ingreso. */
    function llego(x) {
      if (x !== a || vista !== ctx || !vieja || sinNada()) return;
      clearTimeout(turno);
      if (!x.error && !x.cambio) { vieja = esperando = false; fresca = Date.now(); decir(''); destapar(); }
      else if (!desocupada()) turno = setTimeout(llego, 300, x); // nada se mueve debajo del dedo
      else if (x.cambio && !(x.error && /^(AUTH|FORBIDDEN)$/.test(x.error.code))) ponerla(x); // si falló otra de sus listas, esa se vuelve a pedir: lo que sí llegó no se queda sin ver
      else setTimeout(function () { if (x === a && vista === ctx && vieja && !sinNada()) noLlego(); }, 0); // si la pantalla esperaba lo mismo (acaba de guardar algo), lo dice ella, y una sola vez
    }
    /** m: la ventana que se le acaba de cerrar, si había. */
    function noLlego(m) {
      m = cerrarTapadas() || m;
      if (a.error.code === 'FORBIDDEN') { ctx.recargar(); return; } // le quitaron el permiso: lo que alcanzó a ver no sigue a la vista
      esperando = false; decir('');
      fijo('adv', 'No se pudo actualizar: esto es de las ' + hora(viejo) + '.' + (m ? ' Se cerró "' + m.dlg.getAttribute('aria-label') + '" para no guardar con datos de antes.' : ''), 'Intentar de nuevo', function () { if (!refrescar()) ofrecer('No se actualizó: lo que está escribiendo sigue aquí.'); });
    }
    function ofrecer(texto) { fijo('info', texto, 'Ver lo nuevo', function () { siPuedeSalir(cargar); }); }

    /** Algo de lo que se ve se está guardando. Lo de una ventana que ya cerró, o de otra pantalla, no cuenta: con Google lento pueden ser minutos. */
    function guardandoAqui() { return Array.prototype.some.call(document.querySelectorAll('main button, dialog[open] button'), function (b) { return b.guardando; }); }
    /** Nadie está escribiendo, tocando, copiando un texto, guardando ni mirando una ventana. Si se soltó el botón por fuera de la página, o cerró la lista sin elegir, no avisa: a los 15 segundos se da por suelto. */
    function desocupada() { return Date.now() - ultimo > (apretado || !window.getSelection().isCollapsed ? 15000 : 700) && !guardandoAqui() && !document.querySelector('dialog[open]:not(.tapada)'); }
    /** Llegó algo distinto: la pantalla se pone al día en su sitio. */
    function ponerla(x) {
      var m = cerrarTapadas();
      // Si tuvo que esperar mucho (la persona estaba mirando una factura), lo que llegó tampoco es ya lo de ahora: se muestra y se vuelve a pedir
      if (refrescar(Math.max(x.desde, Date.now() - 60000), m)) return;
      esperando = false; decir('');
      ofrecer(m ? 'Esto acaba de cambiar: toque "Ver lo nuevo" y ábralo otra vez.' : 'Hay datos nuevos.');
    }

    /**
     * Se abrió una ventana. Las que usan lo que está en la pantalla esperan tapadas a que llegue lo de ahora: con datos de antes no se puede guardar, ni con los de hace un minuto (al
     * corregir la nota de algo le devolvería el precio que otra persona le acaba de cambiar). o: las opciones de U.modal.
     */
    function tapar(m, o) {
      yo.soltar();
      var otras = document.querySelectorAll('dialog[open]'), de = otras[otras.length - 2];
      if (!vieja || o.propia || (de && !tapadas.some(function (x) { return x.dlg === de; }))) return; // la que sale de otra ventana usa lo de esa, que ya es de ahora
      m.de = !o.aMano && tocado && ctx.root.contains(tocado) ? senas(tocado) : '';
      m.cortina = m.dlg.insertBefore(h('p', { class: 'cortina', role: 'status', tabindex: '-1' }, lentas ? LENTO : 'Trayendo lo último…'), m.cuerpo);
      tapadas.push(m);
      // Apenas termina de armarse, y antes de que se alcance a ver: así se sabe en qué campo puso el cursor. Mientras tanto queda en la cortina: en "Cerrar", un espacio o un Enter la cerraban
      Promise.resolve().then(function () { if (tapadas.indexOf(m) < 0) return; m.foco = document.activeElement; m.dlg.classList.add('tapada'); m.cortina.focus(); });
      if (esperando) return;
      if (a.cambio && !a.error) llego(a); else if (!refrescar()) noLlego(); // ya se sabía que cambió, o que no llegó
    }
    function destapar() {
      tapadas.forEach(function (m) {
        var aqui = document.activeElement === m.cortina;
        m.dlg.classList.remove('tapada'); m.cortina.remove();
        if (aqui && m.foco && m.foco.isConnected) m.foco.focus();
      });
      tapadas = [];
    }
    /** Cierra la que seguía esperando: se armó con lo de antes. → esa ventana, si había */
    function cerrarTapadas() {
      var l = tapadas.filter(function (m) { return m.dlg.open; });
      tapadas = []; l.forEach(function (m) { m.cerrar(); });
      return l[0];
    }
    ctx.alSalir(cerrarTapadas);
    return yo;
  }
  /** Pide sin afán las listas que usan casi todas las pantallas, con los mismos datos que ellas (si no, la respuesta no les sirve): así también abren de una la primera vez. */
  var relojAdelanto = 0;
  function adelantar(ms) {
    clearTimeout(relojAdelanto);
    if (!API.DEMO) relojAdelanto = setTimeout(function () {
      if (document.hidden) { adelantar(20000); return; }
      var mes = UI.rango('mes', U.hoyISO());
      API.adelantar([['listarEquipos'], ['listarBodegas'], ['listarTerceros', { tipo: 'cliente' }], ['getCartera'], ['mediosPago'], ['getTasa'], ['getInicio'], ['listarVentas', { desde: mes.desde, hasta: mes.hasta }]]);
    }, ms);
  }

  // ---------------- versión nueva de la app ----------------
  /*
   * Esta página puede ser de una versión anterior a la publicada: quedó abierta desde ayer, o el internet estaba lento al abrirla y salió la copia de la vez
   * pasada (ver sw.js). Se mira apenas abre, al volver a ella, de vez en cuando y antes de leer un Excel.
   */
  var hayVersion = false, revisada = 0, REVISAR_MS = 300000;
  /** Promesa: true si ya se publicó una más nueva que esta (y queda dicho arriba). Si no se alcanza a saber, false. */
  function revisarVersion() {
    if (hayVersion) return Promise.resolve(true);
    revisada = Date.now();
    return fetch('./sw.js?publicado', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      if (hayVersion || !(+(t.match(/CACHE = 'jota_static_v(\d+)'/) || [])[1] > VERSION_APP)) return hayVersion;
      hayVersion = true;
      ponerAvisoVersion();
      return true;
    }).catch(function () { revisada = 0; return hayVersion; }); // sin internet: se mira otra vez al minuto
  }
  function revisarAVeces() { if (!hayVersion && !document.hidden && Date.now() - revisada >= REVISAR_MS) revisarVersion(); }
  function avisoVersion() {
    return h('div', { class: 'aviso info', role: 'status', 'data-version': '1' }, 'Hay una versión nueva de JOTA. ', h('button', { type: 'button', class: 'btn', onClick: actualizar }, 'Actualizar'));
  }
  /** En la pantalla abierta: al pintarla, y apenas se sabe. */
  function ponerAvisoVersion() {
    var m = hayVersion && usuario && app.querySelector('main');
    if (m && !m.querySelector('[data-version]')) m.insertBefore(avisoVersion(), m.querySelector('.mensajes'));
  }
  /** Promesa: true si la copia guardada en este equipo ya es más nueva que esta página: bajó sola mientras seguía abierta. Mientras está bajando hay dos copias. */
  function yaBajo() {
    return Promise.resolve(window.caches && caches.keys()).then(function (l) {
      l = (l || []).filter(function (k) { return /^jota_static_v\d+$/.test(k); });
      return l.length === 1 && +l[0].match(/\d+$/)[0] > VERSION_APP;
    });
  }
  /** Promesa: la versión nueva ya está completa en este equipo. Solo recargar no alcanza: con el internet lento volvería a salir la copia de antes. */
  function bajarVersion() {
    var sw = navigator.serviceWorker;
    return yaBajo().then(function (si) { return si ? null : sw && sw.getRegistration(); }).catch(function () { /* este navegador no guarda copia: al recargar viene del sitio */ }).then(function (reg) {
      return reg && reg.update().then(function () {
        var nueva = reg.installing || reg.waiting;
        return nueva && new Promise(function (lista, falla) { // si no hay ninguna es porque ya terminó de bajar
          function mirar() { if (nueva.state === 'activated') lista(); else if (nueva.state === 'redundant') falla(new Error('no bajó completa')); }
          nueva.addEventListener('statechange', mirar); mirar();
        });
      });
    });
  }
  // En un Mac las teclas son otras: allá Ctrl + F5 no hace nada
  function esMac() { return /Macintosh/.test(navigator.userAgent); }
  function ctrl(letra) { return (esMac() ? 'Cmd + ' : 'Ctrl + ') + letra; }
  /** Para abrir la página otra vez sin usar la copia guardada. */
  function teclasRecargar() { return !esMac() ? 'Ctrl + F5' : /Chrome|Firefox/.test(navigator.userAgent) ? 'Cmd + Shift + R' : 'Cmd + Option + R'; }
  function actualizar() {
    // si no alcanzara a quedar, el mensaje o la ventana con lo que escribió saldrían detrás de esta, y al recargar se perderían
    if (UI.guardando()) { vista.avisar('adv', 'Todavía se está guardando lo que estaba haciendo. Apenas termine, toque Actualizar otra vez.'); return; }
    var cerrada = false, m = U.modal('Actualizar JOTA', { propia: true, alCerrar: function () { cerrada = true; } });
    var otraVez = h('button', { type: 'button', class: 'btn btn-pri', onClick: bajar }, 'Intentar de nuevo');
    m.pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { m.cerrar(); } }, 'Seguir con la anterior'));
    m.pie.appendChild(otraVez);
    m.dlg.volverAAbrir = null; // si la sesión vence mientras baja, esta ventana no se guarda con lo que estaba haciendo: se cierra y ya no recarga
    function decir(tipo, texto) { U.vaciar(m.cuerpo).appendChild(U.aviso(tipo, texto)); otraVez.hidden = tipo !== 'error'; }
    function bajar() {
      decir('info', 'Bajando la versión nueva… Con el internet lento puede tardar un minuto. Apenas termine, se abre sola.');
      var demorada = setTimeout(function () { // el navegador puede quedarse esperando al sitio sin decir nada: que se sepa qué más hacer
        decir('adv', 'Todavía no termina de bajar. Si espera, se abre sola apenas termine. Si el internet está bien y sigue igual: en un computador oprima ' + teclasRecargar() + '; en el celular, cierre la app y ábrala otra vez.');
      }, 60000);
      bajarVersion().then(function () {
        clearTimeout(demorada);
        if (cerrada) return;
        if (sinGuardar()) m.cerrar(); // si dejó algo a medio hacer, primero se le pregunta
        siPuedeSalir(function () { location.reload(); });
      }, function () {
        clearTimeout(demorada);
        decir('error', 'No se pudo bajar la versión nueva. Revise el internet e intente de nuevo. Si sigue igual y está en un computador, oprima ' + teclasRecargar() + '.');
      });
    }
    bajar();
  }
  revisarVersion();
  document.addEventListener('visibilitychange', revisarAVeces);
  setInterval(revisarAVeces, 60000);

  /** La app ya se actualizó pero falta publicar el servidor nuevo en Google: se avisa en vez de fallar sin explicación. */
  function avisoServidorViejo(admin) {
    var sinVentas = API.servidorViejo('2.0.0'); // antes de esa versión no existían ventas, abonos, compras ni finanzas
    if (!admin) return U.aviso('adv', 'El administrador está actualizando el sistema. ' + (sinVentas ? 'Inventario, traslados y recepción funcionan normal.' : 'Puede seguir trabajando.'));
    var a = U.aviso('adv', sinVentas
      ? 'Falta actualizar el servidor de Google. Inventario, traslados y recepción siguen funcionando, pero ventas, cartera, consignación, compras y finanzas no sirven hasta que lo actualice. Son unos 3 minutos, en un computador.'
      : 'Hay una versión nueva del servidor de Google. Lo que ya usaba sigue funcionando; lo nuevo, cuando la publique. Son unos 3 minutos, en un computador.');
    a.appendChild(h('div', { style: 'margin-top:8px' }, h('button', { type: 'button', class: 'btn btn-peq', 'data-actualizar': '1', onClick: pasosServidor }, 'Ver los pasos')));
    return a;
  }
  /** Pone el aviso, o lo quita si ya se publicó. */
  function ponerAvisoServidor() {
    var m = usuario && app.querySelector('main'), ya = m && m.querySelector('[data-servidor]');
    if (!m || !!ya === API.servidorViejo()) return;
    if (ya) { ya.remove(); return; }
    m.insertBefore(avisoServidorViejo(usuario.rol === 'admin'), m.querySelector('header').nextSibling).setAttribute('data-servidor', '1');
  }
  /** Los pasos para publicar el servidor, con el código listo para copiar: es el mismo archivo que publica esta versión de la app. */
  function pasosServidor() {
    var m = U.modal('Actualizar el servidor', { propia: true }), codigo = '', dice = h('span', { class: 'nota', role: 'status' }), msg = h('div', { class: 'mensajes' });
    var copiar = h('button', { type: 'button', class: 'btn btn-pri', 'data-copiar': '1', disabled: true, onClick: function () {
      UI.copiar(codigo).then(function (si) { dice.textContent = si ? 'Copiado: ya lo puede pegar.' : 'El navegador no dejó copiarlo. Use el archivo JOTA_servidor.gs que le entregamos.'; });
    } }, 'Copiar el código nuevo');
    fetch('./apps-script/dist/JOTA_servidor.gs', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw r; return r.text(); })
      .then(function (t) { codigo = t; copiar.disabled = false; }).catch(function () { dice.textContent = 'No se pudo traer el código. Revise el internet y abra otra vez estos pasos.'; });
    m.cuerpo.appendChild(h('ol', { class: 'pasos' },
      h('li', null, 'En un computador, abra la hoja JOTA_DB con la cuenta dueña y entre a Extensiones › Apps Script.'),
      h('li', null, 'Abra Código.gs, haga clic en el texto y bórrelo todo: ' + ctrl('A') + ' y luego la tecla de borrar.'),
      h('li', null, 'Copie el código nuevo, péguelo ahí (' + ctrl('V') + ') y guarde (' + ctrl('S') + ').', h('div', { class: 'pasos-copiar' }, copiar, dice)),
      h('li', null, 'Arriba a la derecha: Implementar › Gestionar implementaciones › lápiz. En "Versión" elija "Nueva versión" y toque Implementar.'),
      h('li', null, 'Vuelva aquí y toque "Ya lo publiqué". La primera vez guarda una copia de seguridad y puede tardar cerca de un minuto.')));
    m.cuerpo.appendChild(msg);
    var ya = h('button', { type: 'button', class: 'btn btn-pri', 'data-si': '1', onClick: function () {
      ya.disabled = true; ya.textContent = 'Comprobando…'; U.vaciar(msg);
      function falta(t) { ya.disabled = false; ya.textContent = 'Ya lo publiqué'; msg.appendChild(U.aviso('error', t)); }
      API.llamar('ping').then(function () {
        if (API.servidorViejo()) falta('Google todavía responde con la versión anterior. Revise el paso 4: guardar no basta, hay que elegir "Nueva versión".');
        else location.reload();
      }, function (e) { falta(e.message); });
    } }, 'Ya lo publiqué');
    m.pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { m.cerrar(); } }, 'Después'));
    m.pie.appendChild(ya);
  }
  function svgCampana() {
    var ns = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(ns, 'svg');
    s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('aria-hidden', 'true');
    ['M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'].forEach(function (d) {
      var p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.appendChild(p);
    });
    return s;
  }

  // ---------------- arranque ----------------
  API.alPerderSesion(function (msg) {
    if (!usuario && document.querySelector('.ingreso')) return; // ya está en el ingreso: otra respuesta de la misma sesión no cambia el mensaje ni el botón que va a tocar
    pausar();
    pantallaIngreso((msg || 'Su sesión venció. Ingrese de nuevo.') + (pausada ? ' Lo que estaba escribiendo no se perdió: vuelve apenas entre.' : ''));
  });
  /** Que con "Atrás" el navegador no corra la página a donde iba la otra pantalla: aquí abren arriba, y a veces solo se cierra una ventana o el menú. Se dice en cada una: Safari no lo hereda. */
  function quieta() { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; }
  window.addEventListener('hashchange', function () {
    var propio = porApp; porApp = false;
    if (!usuario) return;
    if (propio) { pintar(); return; }
    // "Atrás" del navegador o del celular: con una ventana o el menú abierto solo lo cierra, y con algo sin guardar pregunta primero.
    var ventanas = document.querySelectorAll('dialog[open]'), destino = location.hash;
    if (ventanas.length || Menu.abierto() || sinGuardar()) { history.pushState(null, '', rutaVista); quieta(); }
    if (ventanas.length) { ventanas[ventanas.length - 1].dispatchEvent(new Event('cancel', { cancelable: true })); return; }
    if (Menu.abierto()) { Menu.cerrar(); return; }
    siPuedeSalir(function () { if (location.hash === destino) pintar(); else { porApp = true; location.hash = destino; } });
  });
  window.addEventListener('beforeunload', function (e) { if (usuario ? sinGuardar() || UI.guardando() : pausada) { e.preventDefault(); e.returnValue = ''; } });
  /** Un guardado que sí quedó pero cuya respuesta se perdió en la red: se vuelve a cargar la pantalla para que muestre lo guardado. */
  window.addEventListener('jota:guardado', function () {
    if (!usuario || !vista) return;
    hayCambios = null; vista.recargar(); vista.avisar('ok', 'Quedó guardado. La respuesta tardó en llegar: aquí ya ve los datos al día.');
  });
  /** Terminó de guardar algo de una ventana que cerró o de una pantalla que dejó (detail: cuál). */
  window.addEventListener('jota:listo', function (e) {
    if (usuario && vista) vista.avisar('ok', 'Ya quedó guardado lo que hizo en "' + e.detail + '".');
  });
  /** El servidor no dejó guardar y cerró la ventana: se trae otra vez lo de atrás (la ficha o la lista), que casi siempre cambió otra persona. Si allá hay algo escrito, no se toca. */
  window.addEventListener('jota:viejo', function traerAlDia() {
    if (!usuario || !vista) return;
    var ventanas = document.querySelectorAll('dialog[open]'), ficha = ventanas[ventanas.length - 1];
    if (ficha && ficha.releer) ficha.releer();
    else if (ficha) ficha.addEventListener('close', traerAlDia, { once: true }); // esa ventana no sabe traer lo suyo: cuando la cierre se mira qué quedó detrás
    else if (!alDia.refrescar() && !sinGuardar() && !app.querySelector('main').escrito) vista.recargar();
  });
  /** Se cortó la red al guardar y cerró la ventana: no se sabe si quedó, y la lista de atrás puede no mostrarlo. */
  window.addEventListener('jota:duda', function () {
    if (!usuario || !vista) return;
    vista.avisar('adv', 'No se supo si lo último quedó guardado. Antes de volver a registrarlo, mire si ya aparece. ');
    var a = app.querySelector('main > .mensajes').firstChild; a.setAttribute('data-duda', '1');
    a.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { if (vista) { vista.limpiarAvisos(); vista.recargar(); } } }, 'Traer los datos al día'));
  });
  API.alEscribir(function () {
    var a = app.querySelector('[data-duda]'); if (a) a.remove(); // ya se guardó algo: la lista viene al día
    if (alDia && API.sesion()) { alDia.reanudar(); adelantar(20000); }
  });
  API.alEsperar(function (p, aparte, accion) {
    var suya = alDia;
    if (!suya) return;
    suya.esperar(p, aparte && accion);
    if (p && aparte) p.then(function () { setTimeout(suya.reanudar, 0); }, function () { /* sigue sin llegar */ }); // ya hay internet: lo que no había llegado se vuelve a pedir
  });
  window.addEventListener('online', function () { if (alDia && API.sesion()) alDia.reanudar(); });
  // La persona volvió: prendió el celular, regresó a esta pestaña, o movió el ratón después de un rato largo sin tocar nada
  var movio = Date.now();
  function volvio() { if (!document.hidden && alDia && API.sesion()) alDia.despertar(); }
  document.addEventListener('visibilitychange', volvio);
  document.addEventListener('mousemove', function () { var hoy = Date.now(); if (hoy - Math.max(movio, ultimo) > VIEJO_MS) volvio(); movio = hoy; }, { passive: true });

  function arrancar() {
    var s = API.sesion(), espere = null;
    if (!s) { pantallaIngreso(); return; }
    function abrir() { espere = null; usuario = s; if (!location.hash) history.replaceState(null, '', '#inicio/resumen'); pintar(); iniciarCampana(); adelantar(1500); }
    if (API.vigente()) abrir(); // sin esperar a que Google confirme la sesión: si la cerraron antes, la primera respuesta lleva al ingreso
    else { // hace horas que no se usa: casi seguro ya venció, y quien abrió la página puede ser otra persona
      espere = U.vaciar(app).appendChild(h('div', { class: 'cargando-inicial', role: 'status' }, 'Verificando la sesión…'));
      setTimeout(function () { if (espere) espere.textContent = 'Verificando la sesión… El internet está lento o Google se está demorando. Apenas conteste, la app abre sola.'; }, 12000);
    }
    API.llamar('ping').then(function (d) {
      if (!espere && usuario !== s) return; // salió, o entró otra persona, mientras contestaba
      var otro = (d.email && d.email !== s.email) || (d.rol && d.rol !== s.rol); // le cambiaron el permiso
      if (otro) { s = Object.assign({}, API.sesion(), { email: d.email || s.email, rol: d.rol || s.rol }); API.guardarSesion(s); Pantallas.limpiarSesion(); }
      if (otro || espere) abrir();
      ponerAvisoServidor();
    }, function (e) {
      if (!espere || e.code === 'AUTH') return; // si ya abrió, la pantalla dice que no hay internet; si la sesión venció, ya se mostró el ingreso
      U.vaciar(app).appendChild(h('div', { class: 'ingreso' }, h('div', { class: 'card' }, U.aviso('error', e.message), h('button', { type: 'button', class: 'btn btn-pri', onClick: arrancar }, 'Intentar de nuevo'))));
    });
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () { /* sin instalación */ }); });
  }
  arrancar();
})();
