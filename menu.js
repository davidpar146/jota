/* Menú radial (elegido por el dueño): JOTA en el centro, las secciones alrededor y, afuera, las opciones de la sección abierta.
 * Solo la sección abierta se llena de color: ella y sus opciones son una sola pieza. Lo oscuro con «Está aquí» es la pantalla actual. */
(function () {
  'use strict';
  var h = U.h;

  /* admin:1 = solo administrador. screen = nombre de la pantalla en Pantallas.S. */
  var MENU = [
    { id: 'inicio', label: 'Inicio', color: '#1D5BBF', ops: [
      { id: 'resumen', label: 'Resumen', screen: 'inicio' },
      { id: 'alertas', label: 'Alertas', screen: 'inicio', foco: 'alertas' },
      { id: 'avisos', label: 'Avisos', screen: 'avisos', admin: 1 },
      { id: 'ayuda', label: 'Ayuda', screen: 'ayuda' }
    ] },
    { id: 'inventario', label: 'Inventario', color: '#1E7A46', ops: [
      { id: 'general', label: 'General', screen: 'inventario' },
      { id: 'bodega', label: 'Por bodega', screen: 'inventario' },
      { id: 'trasladar', label: 'Trasladar', screen: 'trasladar' },
      { id: 'contar', label: 'Contar bodega', screen: 'contar' },
      { id: 'servicio', label: 'Servicio técnico', screen: 'servicio' },
      { id: 'productos', label: 'Productos', screen: 'productos', admin: 1 },
      { id: 'bodegas', label: 'Bodegas', screen: 'bodegas', admin: 1 }
    ] },
    { id: 'compras', label: 'Compras', color: '#6F3FA8', ops: [
      { id: 'recepcion', label: 'Recepción', screen: 'recepcion' },
      { id: 'lote', label: 'Recepción por lote', screen: 'lote' },
      { id: 'pedidos', label: 'Pedidos USDT', screen: 'pedidos', admin: 1 },
      { id: 'flete', label: 'Flete', screen: 'flete', admin: 1 },
      { id: 'porpagar', label: 'Por pagar', screen: 'porpagar', admin: 1 },
      { id: 'proveedores', label: 'Proveedores', screen: 'proveedores', admin: 1 }
    ] },
    { id: 'ventas', label: 'Ventas', color: '#B4530A', ops: [
      { id: 'nueva', label: 'Nueva venta', screen: 'ventaNueva' },
      { id: 'facturas', label: 'Facturas', screen: 'facturas' },
      { id: 'precio', label: 'Precio sugerido', screen: 'precio' },
      { id: 'lista', label: 'Lista de precios', screen: 'listaPrecios' },
      { id: 'clientes', label: 'Clientes', screen: 'clientes' },
      { id: 'margenes', label: 'Márgenes', screen: 'margenes', admin: 1 }
    ] },
    { id: 'cartera', label: 'Cartera', color: '#B5261E', ops: [
      { id: 'porcobrar', label: 'Por cobrar', screen: 'cartera' },
      { id: 'abonos', label: 'Abonos', screen: 'abonos' },
      { id: 'consignacion', label: 'Consignación', screen: 'consignacion' },
      { id: 'estado', label: 'Estado de cuenta', screen: 'estado' }
    ] },
    { id: 'finanzas', label: 'Finanzas', color: '#0B6480', admin: 1, ops: [
      { id: 'resumen', label: 'Resumen', screen: 'resumenNegocio' },
      { id: 'gastos', label: 'Gastos', screen: 'gastos' },
      { id: 'categorias', label: 'Categorías', screen: 'categorias' },
      { id: 'bancos', label: 'Bancos y caja', screen: 'bancos' },
      { id: 'medios', label: 'Medios de pago', screen: 'medios' },
      { id: 'conciliar', label: 'Conciliar', screen: 'conciliar' },
      { id: 'plan', label: 'Plan de capital', screen: 'plan' }
    ] },
    { id: 'control', label: 'Control', color: '#4A4E57', admin: 1, ops: [
      { id: 'empresa', label: 'Mi negocio', screen: 'empresa' },
      { id: 'parametros', label: 'Parámetros', screen: 'parametros' },
      { id: 'usuarios', label: 'Usuarios', screen: 'usuarios' },
      { id: 'bitacora', label: 'Bitácora', screen: 'bitacora' },
      { id: 'cargar', label: 'Cargar Excel', screen: 'cargar' },
      { id: 'revisar', label: 'Revisar datos', screen: 'revisar' },
      { id: 'exportar', label: 'Exportar todo', screen: 'exportar' }
    ] }
  ];

  function menuPara(admin) {
    return MENU.filter(function (s) { return admin || !s.admin; }).map(function (s) {
      return Object.assign({}, s, { ops: s.ops.filter(function (o) { return admin || !o.admin; }) });
    });
  }
  function buscar(admin, secId, opId) {
    var secs = menuPara(admin);
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].id !== secId) continue;
      for (var j = 0; j < secs[i].ops.length; j++) if (secs[i].ops[j].id === opId) return { sec: secs[i], op: secs[i].ops[j] };
    }
    return null;
  }

  /* Íconos de línea (cuadro de 24). */
  var ICONOS = {
    inicio: 'M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5.5h4V20',
    inventario: 'M12 3l8 4.3v9.4L12 21l-8-4.3V7.3zM4 7.3l8 4.4 8-4.4M12 11.7V21',
    compras: 'M3 4h2.4l2.4 11.2h10.4L20.5 8H6.2M9 19.6h.01M17 19.6h.01',
    ventas: 'M11.5 3.5H20.5V12.5L12 21 3 12zM16.3 7.7h.01',
    cartera: 'M4 7.5h16v12H4zM4 7.5 16 4v3.5M20 11.5h-4.5a2 2 0 0 0 0 4H20',
    finanzas: 'M4 20h16M6.5 20v-6M12 20V9M17.5 20V4',
    control: 'M4 7h9M18 7h2M4 17h2M11 17h9M15.5 4.5v5M8.5 14.5v5',
    chulo: 'M5 12.8l4.6 4.6L19 7.6'
  };
  function icono(cual) {
    var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'ico');
    s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONOS[cual]);
    s.appendChild(p);
    return s;
  }

  /* ---- medidas ---- Radios, anchos y letras en px; styles.css las recibe como variables (--sec, --letra…). La banda es el anillo de
   * las opciones: empieza en r0. En el computador todo crece o se achica con la ventana; en el celular solo cambia la banda.
   * Entre los círculos, y de ellos a la banda, queda sitio para el aro de 3 px de la sección donde está. */
  var PC = { centro: 52, anillo: 138, sec: 50, abierta: 57, r0: 200, banda: 145, sale: 9, esquina: 13, curva: 24, letra: 20, nombre: 16, titulo: 19, aqui: 12 };
  var CEL = { centro: 34, anillo: 88, sec: 35, abierta: 35, r0: 128, banda: 104, sale: 3, esquina: 9, curva: 12, letra: 13, nombre: 12, titulo: 12.5, aqui: 11 };
  var CORTE = 4;

  /** Medidas de la rueda en un espacio de W × H: n secciones, abierta la i, que tiene k opciones; la actual es la j (-1: está en otra sección). */
  function medidas(W, H, n, i, k, j) {
    var radio = Math.min(W - 16, H, 804) / 2, cel = radio < 245, base = cel ? CEL : PC, u = cel ? 1 : radio / (PC.r0 + PC.banda + PC.sale);
    // ángulos: dónde queda la sección abierta (medio), cuánto abre cada opción y dónde empieza y termina la banda (desde, hasta)
    var m = { paso: 360 / n, medio: (i + .5) * 360 / n, abre: k < 3 ? 48 : Math.min(36, 216 / k), actual: j, adentro: cel || u < .89 };
    Object.keys(base).forEach(function (c) { m[c] = base[c] * u; });
    if (!cel) ['letra', 'nombre', 'titulo', 'aqui'].forEach(function (c) { m[c] = Math.max(12, m[c]); });
    m.desde = m.medio - k * m.abre / 2;
    m.hasta = m.desde + k * m.abre;
    if (cel) arrimar(m, W - 6, H);
    m.llega = cel ? llega(m) : { arriba: radio, der: radio, abajo: radio, izq: radio };
    return m;
  }
  /** Hasta dónde llega el dibujo, medido desde el centro de la rueda. aro: hasta dónde llegan los círculos solos. */
  function llega(m) {
    var c = caja(m.r0, m.r0 + m.banda + m.sale, m.desde, m.hasta), e = m.anillo + m.sec + 3;
    return { aro: e, arriba: Math.max(e, -c.y), der: Math.max(e, c.x + c.an), abajo: Math.max(e, c.y + c.al), izq: Math.max(e, -c.x) };
  }
  /** Celular: si la banda no cabe a lo ancho, gira de a media opción hacia su lado, sin soltarse de la sección, y la rueda se corre al otro. */
  function arrimar(m, W, H) {
    var l = llega(m), lado = m.medio > 180 ? 270 : 90, g = (m.medio < lado ? 1 : -1) * m.abre / 2;
    var giro = 0, tope = (m.hasta - m.desde) / 2 - 32; // 32: lo que ocupa hacia cada lado la unión con la sección
    while (l.izq + l.der > W && Math.min(l.izq, l.der) > l.aro && Math.abs(giro + g) <= tope) {
      giro += g; m.desde += g; m.hasta += g; l = llega(m);
    }
    while (m.banda > 90 && (l.izq + l.der > W || l.arriba + l.abajo > H)) { m.banda--; l = llega(m); }
    if (m.banda < 95) m.letra = 12;
    // pantalla de menos de 360 (o con todo ampliado): ni así cabe, y se achica toda, menos la letra, que ya es la más pequeña que se lee bien
    var u = Math.min(1, W / (l.izq + l.der));
    Object.keys(CEL).forEach(function (c) { m[c] = /^(letra|nombre|titulo|aqui)$/.test(c) ? Math.max(11, m[c] * u) : m[c] * u; });
  }

  /* ---- dibujo ---- Ángulos en grados desde arriba, como el reloj; el centro de la rueda es (0, 0). */
  var RAD = Math.PI / 180;
  function punto(r, a) { return { x: r * Math.sin(a * RAD), y: -r * Math.cos(a * RAD) }; }
  /** La caja que encierra una tajada de anillo. */
  function caja(r0, r1, a0, a1) {
    var xs = [], ys = [];
    for (var i = 0; i <= 48; i++) [r0, r1].forEach(function (r) { var p = punto(r, a0 + (a1 - a0) * i / 48); xs.push(p.x); ys.push(p.y); });
    var x = Math.min.apply(null, xs), y = Math.min.apply(null, ys);
    return { x: x, y: y, an: Math.max.apply(null, xs) - x, al: Math.max.apply(null, ys) - y };
  }
  /** Para escribir trazos: da cada punto (radio, ángulo) medido desde la esquina de la caja c. */
  function lapiz(c) { return function (r, a) { var p = punto(r, a); return (p.x - c.x).toFixed(1) + ' ' + (p.y - c.y).toFixed(1); }; }
  function arco(r, largo, giro) { return 'A' + r.toFixed(1) + ' ' + r.toFixed(1) + ' 0 ' + (largo ? 1 : 0) + ' ' + giro + ' '; }

  /** Tajada de anillo con las esquinas de afuera redondas (q). Por cada lado deja medio corte, igual de ancho adentro que afuera. */
  function tajada(c, r0, r1, a0, a1, q) {
    var p = lapiz(c), q0 = q / 4, largo = a1 - a0 > 180;
    function borde(a, s) { // de adentro hacia afuera; s: hacia dónde queda la tajada
      function en(r, corre) { return p(r, a + s * (Math.asin(CORTE / 2 / r) + (corre || 0) / r) / RAD); }
      return [en(r0, q0), en(r0), en(r0 + q0), en(r1 - q), en(r1), en(r1, q)];
    }
    var i = borde(a0, 1), d = borde(a1, -1);
    return 'M' + i[0] + 'Q' + i[1] + ' ' + i[2] + 'L' + i[3] + 'Q' + i[4] + ' ' + i[5] + arco(r1, largo, 1) + d[5] +
      'Q' + d[4] + ' ' + d[3] + 'L' + d[2] + 'Q' + d[1] + ' ' + d[0] + arco(r0, largo, 0) + i[0] + 'Z';
  }
  /** La sección abierta: su círculo, que se ensancha hacia afuera hasta unirse con las opciones. Con la oscura no se une: queda el corte. */
  function cuello(c, m) {
    var p = lapiz(c), b = Math.asin(m.abierta / m.anillo) / RAD, nace = Math.sqrt(m.anillo * m.anillo - m.abierta * m.abierta), fin = m.r0 + 2;
    function borde(s) {
      var a = m.medio + s * b, une = a > m.desde && a < m.hasta && Math.floor((a - m.desde) / m.abre) !== m.actual;
      var r = une ? m.r0 : fin, q = une ? m.curva : m.curva / 2, a2 = a + (une ? s : -s) * q / r / RAD;
      return [p(nace, a), p(r - q, a), p(r, a), p(r, a2), p(fin, a2)];
    }
    var i = borde(-1), d = borde(1);
    return 'M' + i[0] + 'L' + i[1] + 'Q' + i[2] + ' ' + i[3] + 'L' + i[4] + arco(fin, 0, 1) + d[4] +
      'L' + d[3] + 'Q' + d[2] + ' ' + d[1] + 'L' + d[0] + arco(m.abierta, 0, 1) + i[0] + 'Z';
  }

  var capa = null, volverFoco = null, vigia = null, onKey = null, onTam = null, teclado = false;
  /* El botón donde va el foco solo se marca si está usando el teclado: con el dedo o el ratón sobra, y no todos los navegadores lo distinguen. */
  ['keydown', 'pointerdown'].forEach(function (que) {
    document.addEventListener(que, function (e) {
      if (que === 'keydown' && e.key !== 'Tab' && (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Shift')) return; // un atajo (tomarle una foto a la pantalla, ampliar) no es usar el menú con el teclado
      teclado = que === 'keydown';
      if (capa) capa.classList.toggle('teclado', teclado);
    }, true);
  });

  /** Abre el menú. ctx = {admin, sec, op, ir(secId, opId)} */
  function abrir(ctx) {
    cerrar();
    volverFoco = document.activeElement;
    var secs = menuPara(ctx.admin), donde = buscar(ctx.admin, ctx.sec, ctx.op), abierta = donde ? ctx.sec : secs[0].id;
    var m = null, centro = null, cuerpo = h('div', { class: 'radial-cuerpo' });
    capa = h('div', { class: 'radial-capa' + (teclado ? ' teclado' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menú' },
      donde ? h('p', { class: 'radial-donde' }, 'Está en', h('b', null, donde.sec.label + '\u00a0› ' + donde.op.label)) : null,
      cuerpo,
      h('button', { type: 'button', class: 'btn radial-cerrar', onClick: cerrar }, 'Cerrar'));
    document.body.appendChild(capa);
    document.body.style.overflow = 'hidden';
    onKey = function (e) {
      if (document.querySelector('dialog[open]')) return; // le salió una ventana encima (un guardado que no quedó): las teclas son de ella
      if (e.key === 'Escape') { cerrar(); return; }
      if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return; } // el mismo Enter con que lo abrió, todavía oprimido
      if (e.key !== 'Tab' || e.ctrlKey) return;
      // Tab da la vuelta sin salirse del menú. El foco se pasa desde aquí: Safari se salta los botones y se iba a un campo de la pantalla de atrás
      var b = capa.querySelectorAll('button'), i = Array.prototype.indexOf.call(b, document.activeElement);
      e.preventDefault();
      b[(e.shiftKey ? (i > 0 ? i : b.length) - 1 : i + 1) % b.length].focus();
    };
    onTam = function () { // se dibuja de nuevo y el foco sigue en el mismo botón, también si era el centro
      var i = Array.prototype.indexOf.call(cuerpo.querySelectorAll('button'), document.activeElement);
      pintar(null, true);
      if (i >= 0) cuerpo.querySelectorAll('button')[i].focus();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onTam);
    if (window.CloseWatcher) { vigia = new window.CloseWatcher(); vigia.onclose = cerrar; } // el «Atrás» de Android: recién abierta la app no hay pantalla anterior, y en vez de cerrar el menú se salía de JOTA

    function marca() { return h('span', { class: 'marca' }, 'Está aquí'); }
    function lugar(p) { return 'left:' + (m.llega.izq + p.x).toFixed(1) + 'px;top:' + (m.llega.arriba + p.y).toFixed(1) + 'px;'; }
    /** Estilo de una caja recortada con esa forma: solo se ve y se toca lo de adentro. */
    function recorte(c, forma) { return lugar(c) + 'width:' + c.an.toFixed(1) + 'px;height:' + c.al.toFixed(1) + 'px;clip-path:path("' + forma + '");'; }

    function opcion(s, o, j) {
      var on = j === m.actual, a = m.desde + j * m.abre, r0 = m.r0 + (on ? CORTE + 2 : 0), r1 = m.r0 + m.banda + (on ? m.sale : 0);
      var c = caja(r0, r1, a, a + m.abre), p = punto((r0 + r1) / 2, a + m.abre / 2);
      return h('button', {
        type: 'button', class: 'op' + (on ? ' on' : ''), 'data-op': s.id + '/' + o.id, 'aria-current': on ? 'page' : null,
        style: recorte(c, tajada(c, r0, r1, a, a + m.abre, m.esquina)), onClick: function () { cerrar(); ctx.ir(s.id, o.id); }
      }, h('span', { class: 'letrero', style: 'left:' + (p.x - c.x).toFixed(1) + 'px;top:' + (p.y - c.y).toFixed(1) + 'px' },
        on ? icono('chulo') : null, h('span', { class: 'nom' }, o.label), on ? marca() : null));
    }
    function seccion(s, forma) {
      var ab = s.id === abierta, esta = !!donde && s.id === ctx.sec;
      return h('button', {
        type: 'button', class: 'sec' + (ab ? ' abierta' : esta ? ' activa' : ''), 'data-sec': s.id, 'aria-expanded': ab ? 'true' : 'false',
        'aria-label': esta ? s.label + ', está aquí' : null, style: '--c:' + s.color + ';--velo:' + s.color + '24;' + forma, // 24: el mismo color, al 14 %
        onClick: function () { if (!ab) { abierta = s.id; pintar(s.id); } }
      }, esta && !ab ? marca() : null, h('i', null, icono(s.id)), h('span', { class: 'nom' }, s.label));
    }
    /** La sección abierta con sus opciones, sobre un fondo claro que se ve por los cortes y da la sombra. */
    function pieza(s) {
      var p = punto(m.anillo, m.medio), l = m.r0 * .56; // l: medio lado de la caja del cuello; el nombre va un poco hacia afuera (1.04)
      var cs = { x: p.x * 1.04 - l, y: p.y - l, an: 2 * l, al: 2 * l };
      var a0 = m.desde + .2, a1 = m.hasta - .2, cf = caja(m.r0, m.r0 + m.banda, a0, a1);
      return h('div', { class: 'pieza', style: '--c:' + s.color },
        h('div', { class: 'sombra' }, h('i', { style: recorte(cf, tajada(cf, m.r0 + 1, m.r0 + m.banda - 1, a0, a1, m.esquina)) })),
        seccion(s, recorte(cs, cuello(cs, m))),
        s.ops.map(function (o, j) { return opcion(s, o, j); }));
    }
    function botonCentro() {
      return h('button', { type: 'button', class: 'centro', 'aria-label': 'JOTA, cerrar el menú', onClick: cerrar }, h('b', null, 'JOTA'), h('span', null, 'cerrar'));
    }
    /** Las medidas para el espacio que deja styles.css. i: puesto de la sección abierta. */
    function medir(i) {
      var e = getComputedStyle(cuerpo), ops = secs[i].ops.map(function (o) { return o.id; });
      function menos(a, b) { return parseFloat(e['padding' + a]) + parseFloat(e['padding' + b]); }
      return medidas(capa.clientWidth - menos('Left', 'Right'), capa.clientHeight - 1 - menos('Top', 'Bottom'), // 1: con la pantalla al 125 % el alto trae decimales, y salía una barra de bajar que no bajaba nada
        secs.length, i, ops.length, abierta === ctx.sec ? ops.indexOf(ctx.op) : -1);
    }
    /** En el celular la rueda cambia de puesto al abrir otra sección: se corre desde donde estaba, no salta. */
    function correr(rueda, pon) {
      var r = rueda.getBoundingClientRect(), va = { x: r.left + m.llega.izq, y: r.top + m.llega.arriba };
      if (centro) { pon('dx', centro.x - va.x); pon('dy', centro.y - va.y); }
      centro = va;
    }
    /** foco: la opción o la sección que queda con el teclado encima. quieta: sin movimiento. */
    function pintar(foco, quieta) {
      var i = secs.map(function (s) { return s.id; }).indexOf(abierta);
      m = medir(i);
      var l = m.llega, rueda = h('div', { class: 'radial' + (m.adentro ? ' adentro' : '') + (quieta ? '' : ' entra') },
        h('div', { class: 'plato' }),
        pieza(secs[i]),
        secs.map(function (s, x) { return x === i ? null : seccion(s, lugar(punto(m.anillo, (x + .5) * m.paso))); }),
        botonCentro());
      function pon(v, px) { rueda.style.setProperty('--' + v, px.toFixed(2) + 'px'); }
      ['centro', 'r0', 'sec', 'letra', 'nombre', 'titulo', 'aqui'].forEach(function (v) { pon(v, m[v]); });
      pon('ancho', l.izq + l.der); pon('alto', l.arriba + l.abajo); pon('x', l.izq); pon('y', l.arriba);
      U.vaciar(cuerpo).appendChild(rueda);
      var f = foco && rueda.querySelector('[data-op="' + foco + '"],[data-sec="' + foco + '"]');
      if (f) f.focus(); // antes de correrla: con el celular acostado, el navegador baja hasta donde el botón va a quedar y no hasta donde estaba
      correr(rueda, pon);
    }
    pintar(donde ? ctx.sec + '/' + ctx.op : abierta);
  }

  function cerrar() {
    if (!capa) return;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onTam);
    if (vigia) vigia.destroy();
    if (capa.parentNode) capa.parentNode.removeChild(capa);
    capa = vigia = null;
    document.body.style.overflow = '';
    if (volverFoco && volverFoco.focus && document.contains(volverFoco)) volverFoco.focus({ preventScroll: true }); // sin correr la página de atrás
  }

  window.Menu = { MENU: MENU, menuPara: menuPara, buscar: buscar, abrir: abrir, cerrar: cerrar, abierto: function () { return !!capa; } };
})();
