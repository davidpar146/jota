/* JOTA · arranque, ingreso, encabezado, rutas y campana de avisos. */
(function () {
  'use strict';
  var h = U.h;
  var CFG = window.JOTA_CONFIG || {};
  var app = document.getElementById('app');
  var usuario = null;
  var alSalirFns = [];
  var timerCampana = null;
  var gisCargado = null;

  var SUB = {
    'inicio/resumen': ['Resumen del negocio a hoy', 'Unidades, consignaciones y cobros pendientes'],
    'inicio/alertas': ['Lo que pide atención hoy', 'Lo que pide atención hoy'],
    'inicio/avisos': ['Lo que hizo el asistente'],
    'inventario/general': ['Todos los equipos con su ubicación'],
    'inventario/bodega': ['Equipos de una bodega o de un consignatario'],
    'inventario/trasladar': ['Mover uno o varios equipos entre bodegas'],
    'inventario/bodegas': ['Crear o eliminar bodegas'],
    'compras/recepcion': ['Escanear IMEI por IMEI al recibir el pedido'],
    'compras/lote': ['Varios equipos de la misma referencia: una foto por caja'],
    'cartera/porcobrar': ['Saldos por cliente con semáforo (solo lectura en la fase 1)'],
    'cartera/consignacion': ['Equipos entregados en consignación (solo lectura en la fase 1)'],
    'cartera/estado': ['Facturas de un cliente con lo abonado y el saldo'],
    'control/bitacora': ['Quién hizo qué y cuándo']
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
    if (soloReemplazar) { history.replaceState(null, '', nuevo); return; }
    if (location.hash === nuevo) pintar(); else location.hash = nuevo;
  }

  // ---------------- ingreso ----------------
  function pantallaIngreso(mensaje) {
    detenerCampana();
    usuario = null;
    Menu.cerrar();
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
      var cont = h('div', { id: 'gis-boton' }, h('span', { class: 'nota' }, 'Cargando el botón de Google…'));
      caja.appendChild(cont);
      caja.appendChild(h('p', { class: 'nota' }, 'Solo pueden entrar los correos autorizados. La sesión dura 6 horas.'));
      cargarGis().then(function (google) {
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
      }, function () {
        U.vaciar(cont).appendChild(U.aviso('error', 'No se pudo cargar el ingreso de Google. Revise el internet y recargue la página.'));
      });
    }
    U.vaciar(app).appendChild(h('div', { class: 'ingreso' }, caja));
  }
  function cargarGis() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve(window.google);
    if (gisCargado) return gisCargado;
    gisCargado = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true;
      s.onload = function () { resolve(window.google); };
      s.onerror = function () { gisCargado = null; reject(new Error('gis')); };
      document.head.appendChild(s);
    });
    return gisCargado;
  }
  function iniciarSesion(d) {
    var s = { session: d.session, email: d.email, nombre: d.nombre, rol: d.rol };
    API.guardarSesion(s);
    usuario = s;
    Pantallas.limpiarSesion();
    if (!location.hash) location.hash = '#inicio/resumen';
    pintar();
    iniciarCampana();
  }
  function salir() {
    API.cerrarSesion();
    Pantallas.limpiarSesion();
    if (!API.DEMO && window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    history.replaceState(null, '', location.pathname + location.search);
    pantallaIngreso('Sesión cerrada.');
  }

  // ---------------- campana ----------------
  var campana = null;
  function refrescarCampana() {
    if (!usuario || usuario.rol !== 'admin' || !campana) return Promise.resolve();
    return API.llamar('getNotificaciones').then(function (l) {
      var n = (l || []).filter(function (x) { return !(x.leida === true || x.leida === 'TRUE'); }).length;
      campana.querySelector('.cuenta').textContent = String(n);
      campana.classList.toggle('hay', n > 0);
      campana.setAttribute('aria-label', 'Avisos: ' + n + ' sin leer');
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
    Menu.cerrar();
    var admin = usuario.rol === 'admin';
    var r = leerRuta();
    var hall = Menu.buscar(admin, r.sec, r.op);
    if (!hall) {
      // Ruta inexistente o sin permiso (p. ej., el asistente abre un enlace de Finanzas): vuelve al inicio.
      var sec = Menu.menuPara(admin).filter(function (s) { return s.id === r.sec; })[0];
      if (sec && !r.op) { ir(sec.id, sec.ops[0].id); return; }
      history.replaceState(null, '', '#inicio/resumen');
      r = leerRuta();
      hall = Menu.buscar(admin, 'inicio', 'resumen');
    }
    var secDef = hall.sec, opDef = hall.op;
    var clave = secDef.id + '/' + opDef.id;
    var sub = SUB[clave] ? (SUB[clave][admin ? 0 : 1] || SUB[clave][0]) : (opDef.fase ? 'Próximamente' : '');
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
    der.appendChild(h('div', { class: 'usuario' }, h('b', null, usuario.nombre), h('span', null, usuario.email)));
    campana = null;
    if (admin) {
      campana = h('button', { type: 'button', class: 'btn btn-campana', 'aria-label': 'Avisos', onClick: function () { ir('inicio', 'avisos'); } },
        svgCampana(), h('span', { class: 'cuenta' }, '0'));
      der.appendChild(campana);
    }
    der.appendChild(h('button', { type: 'button', class: 'btn', onClick: salir }, 'Salir'));

    var mensajes = h('div', { class: 'mensajes', role: 'status' });
    var contenido = h('div', { class: 'pila', style: 'gap:16px' });
    var main = h('main', { class: 'main' },
      h('header', { class: 'top' }, h('div', { class: 'top-izq' }, btnJota, h('div', null, ruta, h('h1', { class: 'titulo' }, titulo), sub ? h('p', { class: 'subtitulo' }, sub) : null)), der),
      mensajes, contenido);
    U.vaciar(app).appendChild(main);
    window.scrollTo(0, 0);

    var ctx = {
      root: contenido, admin: admin, usuario: usuario, sec: secDef.id, op: opDef.id, opDef: opDef, params: r.params,
      ir: ir,
      avisar: function (tipo, texto) { U.vaciar(mensajes).appendChild(U.aviso(tipo, texto)); mensajes.scrollIntoView({ block: 'nearest' }); },
      recargar: function () { cargarPantalla(); },
      alSalir: function (f) { alSalirFns.push(f); },
      refrescarCampana: refrescarCampana
    };
    function cargarPantalla() {
      var fn = opDef.fase ? Pantallas.S.proximamente : Pantallas.S[opDef.screen];
      var p = fn ? fn(ctx) : Promise.resolve();
      if (p && p.then) p.then(null, function (e) { ctx.avisar('error', e.message || 'Error'); });
    }
    cargarPantalla();
    refrescarCampana();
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
  API.alPerderSesion(function (msg) { pantallaIngreso(msg || 'Su sesión venció. Ingrese de nuevo.'); });
  window.addEventListener('hashchange', function () { if (usuario) pintar(); });

  function arrancar() {
    var s = API.sesion();
    if (!s) { pantallaIngreso(); return; }
    U.vaciar(app).appendChild(h('div', { class: 'cargando-inicial' }, 'Verificando la sesión…'));
    API.llamar('ping').then(function (d) {
      usuario = { session: s.session, email: d.email || s.email, nombre: s.nombre, rol: d.rol || s.rol };
      API.guardarSesion(usuario);
      if (!location.hash) history.replaceState(null, '', '#inicio/resumen');
      pintar();
      iniciarCampana();
    }, function (e) {
      if (e.code === 'AUTH') return; // ya se mostró el ingreso
      U.vaciar(app).appendChild(h('div', { class: 'ingreso' }, h('div', { class: 'card' }, U.aviso('error', e.message),
        h('button', { type: 'button', class: 'btn btn-pri', onClick: arrancar }, 'Intentar de nuevo'))));
    });
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () { /* sin instalación */ }); });
  }
  arrancar();
})();
