/* Menú radial en árbol (elegido por el dueño): anillo interior = secciones, anillo exterior = opciones,
 * árbol debajo con la misma estructura y la opción activa marcada. */
(function () {
  'use strict';
  var h = U.h;

  /* admin:1 = solo administrador. screen = nombre de la pantalla en Pantallas.S. */
  var MENU = [
    { id: 'inicio', label: 'Inicio', color: '#1F4E8C', ops: [
      { id: 'resumen', label: 'Resumen', screen: 'inicio' },
      { id: 'alertas', label: 'Alertas', screen: 'inicio', foco: 'alertas' },
      { id: 'avisos', label: 'Avisos', screen: 'avisos', admin: 1 },
      { id: 'ayuda', label: 'Ayuda', screen: 'ayuda' }
    ] },
    { id: 'inventario', label: 'Inventario', color: '#2E6B5E', ops: [
      { id: 'general', label: 'General', screen: 'inventario' },
      { id: 'bodega', label: 'Por bodega', screen: 'inventario' },
      { id: 'trasladar', label: 'Trasladar', screen: 'trasladar' },
      { id: 'contar', label: 'Contar bodega', screen: 'contar' },
      { id: 'servicio', label: 'Servicio técnico', screen: 'servicio' },
      { id: 'productos', label: 'Productos', screen: 'productos', admin: 1 },
      { id: 'bodegas', label: 'Bodegas', screen: 'bodegas', admin: 1 }
    ] },
    { id: 'compras', label: 'Compras', color: '#6A4C93', ops: [
      { id: 'recepcion', label: 'Recepción', screen: 'recepcion' },
      { id: 'lote', label: 'Recepción por lote', screen: 'lote' },
      { id: 'pedidos', label: 'Pedidos USDT', screen: 'pedidos', admin: 1 },
      { id: 'flete', label: 'Flete', screen: 'flete', admin: 1 },
      { id: 'porpagar', label: 'Por pagar', screen: 'porpagar', admin: 1 },
      { id: 'proveedores', label: 'Proveedores', screen: 'proveedores', admin: 1 }
    ] },
    { id: 'ventas', label: 'Ventas', color: '#9A5B13', ops: [
      { id: 'nueva', label: 'Nueva venta', screen: 'ventaNueva' },
      { id: 'facturas', label: 'Facturas', screen: 'facturas' },
      { id: 'precio', label: 'Precio sugerido', screen: 'precio' },
      { id: 'lista', label: 'Lista de precios', screen: 'listaPrecios' },
      { id: 'clientes', label: 'Clientes', screen: 'clientes' },
      { id: 'margenes', label: 'Márgenes', screen: 'margenes', admin: 1 }
    ] },
    { id: 'cartera', label: 'Cartera', color: '#A23B3B', ops: [
      { id: 'porcobrar', label: 'Por cobrar', screen: 'cartera' },
      { id: 'abonos', label: 'Abonos', screen: 'abonos' },
      { id: 'consignacion', label: 'Consignación', screen: 'consignacion' },
      { id: 'estado', label: 'Estado de cuenta', screen: 'estado' }
    ] },
    { id: 'finanzas', label: 'Finanzas', color: '#3D5A80', admin: 1, ops: [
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

  var capa = null, volverFoco = null, onKey = null;

  /** Abre el menú. ctx = {admin, sec, op, ir(secId, opId)} */
  function abrir(ctx) {
    cerrar();
    volverFoco = document.activeElement;
    var secs = menuPara(ctx.admin);
    var estado = { rama: ctx.sec };
    capa = h('div', { class: 'radial-capa', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menú radial' });
    var cab = h('div', { class: 'radial-cab' },
      h('span', null, 'Toque una sección; sus opciones salen en el anillo de afuera.'),
      h('button', { type: 'button', class: 'btn', onClick: cerrar }, 'Cerrar'));
    var cuerpo = h('div', { class: 'radial-cuerpo' });
    capa.appendChild(cab);
    capa.appendChild(cuerpo);
    document.body.appendChild(capa);
    document.body.style.overflow = 'hidden';
    onKey = function (e) { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('keydown', onKey);

    function pos(ang, r) {
      var rad = ang * Math.PI / 180;
      return 'left:' + (50 + r * Math.sin(rad)).toFixed(2) + '%;top:' + (50 - r * Math.cos(rad)).toFixed(2) + '%;';
    }

    function pintar(focoSec) {
      U.vaciar(cuerpo);
      var n = secs.length, paso = 360 / n;
      var ri = -1;
      secs.forEach(function (s, i) { if (s.id === estado.rama) ri = i; });
      var rama = ri >= 0 ? secs[ri] : null;
      var rad = h('div', { class: 'radial' });

      // Fondo del anillo exterior con la tajada de la sección abierta.
      var ext = 'inset:0;';
      var ini = 0, pr = 30;
      if (rama) {
        var centro = ri * paso + paso / 2, k = rama.ops.length;
        ini = centro - (k - 1) * pr / 2;
        var desde = ini - pr / 2 - 4, span = (k - 1) * pr + pr + 8;
        ext += 'background:conic-gradient(from ' + desde.toFixed(1) + 'deg,' + rama.color + '2E 0deg ' + span + 'deg,transparent ' + span + 'deg 360deg);';
      }
      rad.appendChild(h('div', { class: 'capa', 'aria-hidden': 'true', style: ext }));
      rad.appendChild(h('div', { class: 'capa', 'aria-hidden': 'true', style: 'left:15.8%;top:15.8%;width:68.4%;height:68.4%;background:#F4F5F7' }));
      var stops = secs.map(function (s, i) {
        return (s.id === estado.rama ? s.color + '40' : (i % 2 ? '#E7EAF0' : '#DDE2EA')) + ' ' + (i * paso) + 'deg ' + ((i + 1) * paso) + 'deg';
      }).join(',');
      var mask = 'radial-gradient(circle closest-side,transparent 31%,#000 31.5%)';
      rad.appendChild(h('div', { class: 'capa', 'aria-hidden': 'true', style: 'left:15.8%;top:15.8%;width:68.4%;height:68.4%;background:conic-gradient(' + stops + ');-webkit-mask:' + mask + ';mask:' + mask }));

      // Anillo interior: secciones.
      secs.forEach(function (s, i) {
        var abierta = s.id === estado.rama, activa = s.id === ctx.sec;
        rad.appendChild(h('button', {
          type: 'button', class: 'sec' + (activa ? ' activa' : ''), 'data-sec': s.id,
          'aria-expanded': abierta ? 'true' : 'false', 'aria-label': s.label + (activa ? ' (sección actual)' : ''),
          style: pos(i * paso + paso / 2, 23.7) + 'background:' + s.color,
          onClick: function () { estado.rama = abierta ? null : s.id; pintar(s.id); }
        }, s.label));
      });
      // Anillo exterior: opciones de la sección abierta.
      if (rama) {
        rama.ops.forEach(function (o, i) {
          var on = rama.id === ctx.sec && o.id === ctx.op;
          rad.appendChild(h('button', {
            type: 'button', class: 'op' + (on ? ' on' : ''), 'data-op': rama.id + '/' + o.id,
            'aria-current': on ? 'page' : null,
            style: pos(ini + i * pr, 42) + 'border-color:' + rama.color + ';' + (on ? 'background:' + rama.color : ''),
            onClick: function () { cerrar(); ctx.ir(rama.id, o.id); }
          }, h('span', null, o.label)));
        });
      }
      rad.appendChild(h('button', { type: 'button', class: 'centro', 'aria-label': 'Cerrar menú', onClick: cerrar }, h('b', null, 'JOTA'), h('span', null, 'cerrar')));
      cuerpo.appendChild(rad);

      // Árbol.
      var arbol = h('ul', { class: 'arbol', 'aria-label': 'Árbol del menú' }, h('li', { style: 'font-weight:700' }, 'JOTA'));
      secs.forEach(function (s, si) {
        var activa = s.id === ctx.sec, abierta = s.id === estado.rama;
        var ultimaSec = si === secs.length - 1;
        arbol.appendChild(h('li', { class: 'rama' }, (ultimaSec ? '└─ ' : '├─ '),
          h('button', { type: 'button', 'aria-expanded': (activa || abierta) ? 'true' : 'false', style: 'color:' + (activa ? s.color : '#15191F') + ';font-weight:' + (activa ? 700 : 600),
            onClick: function () { estado.rama = abierta ? null : s.id; pintar(s.id); } }, s.label)));
        if (activa || abierta) {
          s.ops.forEach(function (o, i) {
            var on = activa && o.id === ctx.op;
            arbol.appendChild(h('li', { class: 'hoja' + (on ? ' on' : '') },
              (ultimaSec ? '    ' : '│   ') + (i === s.ops.length - 1 ? '└─ ' : '├─ '),
              h('button', { type: 'button', 'aria-current': on ? 'page' : null, style: on ? 'background:' + s.color : 'color:#3A414C',
                onClick: function () { cerrar(); ctx.ir(s.id, o.id); } },
                o.label)));
          });
        }
      });
      cuerpo.appendChild(arbol);
      var f = focoSec ? rad.querySelector('[data-sec="' + focoSec + '"]') : rad.querySelector('.sec');
      if (f) f.focus({ preventScroll: true });
    }
    pintar(null);
  }

  function cerrar() {
    if (!capa) return;
    document.removeEventListener('keydown', onKey);
    if (capa.parentNode) capa.parentNode.removeChild(capa);
    capa = null;
    document.body.style.overflow = '';
    if (volverFoco && volverFoco.focus && document.contains(volverFoco)) volverFoco.focus();
  }

  window.Menu = { MENU: MENU, menuPara: menuPara, buscar: buscar, abrir: abrir, cerrar: cerrar, abierto: function () { return !!capa; } };
})();
