/* Menú radial en árbol (elegido por el dueño): anillo interior = secciones, anillo exterior = opciones,
 * árbol debajo con la misma estructura y la opción activa marcada. */
(function () {
  'use strict';
  var h = U.h;

  var FASES = {
    2: 'Fase 2: ventas, precios por nivel, abonos y estado de cuenta en PDF/WhatsApp.',
    3: 'Fase 3: compras en USDT, pedidos con reparto de flete, cuentas por pagar, bancos y efectivo.',
    4: 'Fase 4: gastos clasificados, utilidad potencial/hoy/real, resumen anual y plan de capital.',
    p: 'Una fase posterior. Mientras tanto se cambia directamente en la hoja de Google JOTA_DB.'
  };

  /* admin:1 = solo administrador. fase = aún no construida ("Próximamente"). */
  var MENU = [
    { id: 'inicio', label: 'Inicio', color: '#1F4E8C', ops: [
      { id: 'resumen', label: 'Resumen', screen: 'inicio' },
      { id: 'alertas', label: 'Alertas', screen: 'inicio', foco: 'alertas' },
      { id: 'avisos', label: 'Avisos', screen: 'avisos', admin: 1 }
    ] },
    { id: 'inventario', label: 'Inventario', color: '#2E6B5E', ops: [
      { id: 'general', label: 'General', screen: 'inventario' },
      { id: 'bodega', label: 'Por bodega', screen: 'inventario' },
      { id: 'trasladar', label: 'Trasladar', screen: 'trasladar' },
      { id: 'bodegas', label: 'Bodegas', screen: 'bodegas', admin: 1 }
    ] },
    { id: 'compras', label: 'Compras', color: '#6A4C93', ops: [
      { id: 'recepcion', label: 'Recepción', screen: 'recepcion' },
      { id: 'lote', label: 'Recepción por lote', screen: 'lote' },
      { id: 'flete', label: 'Flete', admin: 1, fase: 3, que: ['Una sola factura de flete por pedido, repartida por tipo de equipo (iPhone 1 · MacBook 0,63 · iPad 0,49 · otros 0,34 · Watch 0,30).', 'El valor que le toca a cada IMEI se suma a su costo.'] },
      { id: 'pedidos', label: 'Pedidos USDT', admin: 1, fase: 3, que: ['Pedidos al proveedor en USDT con la tasa realmente pagada en la wallet.', 'Al recibir, cada IMEI queda ligado a su línea de pedido y a su costo.'] },
      { id: 'porpagar', label: 'Por pagar', admin: 1, fase: 3, que: ['Cuentas por pagar a proveedores, con saldo y vencimiento.'] }
    ] },
    { id: 'ventas', label: 'Ventas', color: '#9A5B13', ops: [
      { id: 'precio', label: 'Precio sugerido', fase: 2, que: ['Precio por nivel A, B, C y socio con la tasa de hoy.', 'Precio a mano: si queda bajo el mínimo se marca en rojo, pero se puede guardar.'] },
      { id: 'nueva', label: 'Nueva venta', fase: 2, que: ['Venta de contado, a crédito o desde consignación, escaneando cada IMEI.', 'El nivel del cliente pone el precio sugerido.'] },
      { id: 'lista', label: 'Lista de precios', fase: 2, que: ['Lista por nivel para PDF o WhatsApp, sin costos.'] }
    ] },
    { id: 'cartera', label: 'Cartera', color: '#A23B3B', ops: [
      { id: 'porcobrar', label: 'Por cobrar', screen: 'cartera' },
      { id: 'consignacion', label: 'Consignación', screen: 'consignacion' },
      { id: 'abonos', label: 'Abonos', fase: 2, que: ['Registro de abonos en Bancolombia, efectivo o USDT (a la tasa del día).', 'Se aplican de la factura más antigua a la más nueva; si sobra, queda saldo a favor.'] },
      { id: 'estado', label: 'Estado de cuenta', screen: 'estado' }
    ] },
    { id: 'finanzas', label: 'Finanzas', color: '#3D5A80', admin: 1, ops: [
      { id: 'gastos', label: 'Gastos', fase: 4, que: ['Gastos en 4 clases: operativo, financiero, personal/socio e inversión en el local.', 'La clase se corrige en la misma tabla.'] },
      { id: 'plan', label: 'Plan de capital', fase: 4, que: ['Simulador del pago de la deuda que usted cambia cuando quiera.'] },
      { id: 'resumen2026', label: 'Resumen 2026', fase: 4, que: ['Mes a mes, separando lo real de lo estimado.'] },
      { id: 'bancos', label: 'Bancos y caja', fase: 3, que: ['Saldos de Bancolombia, efectivo y wallet USDT, con el 4x1000.'] }
    ] },
    { id: 'control', label: 'Control', color: '#4A4E57', admin: 1, ops: [
      { id: 'bitacora', label: 'Bitácora', screen: 'bitacora' },
      { id: 'exportar', label: 'Exportar todo', screen: 'exportar' },
      { id: 'parametros', label: 'Parámetros', fase: 'p', que: ['Tasa, días del semáforo, márgenes por nivel y pesos del flete.'] },
      { id: 'usuarios', label: 'Usuarios', fase: 'p', que: ['Lista blanca de correos que pueden entrar y su rol.'] }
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
            type: 'button', class: 'op' + (o.fase ? ' prox' : '') + (on ? ' on' : ''), 'data-op': rama.id + '/' + o.id,
            'aria-current': on ? 'page' : null,
            style: pos(ini + i * pr, 42) + 'border-color:' + rama.color + ';' + (on ? 'background:' + rama.color : ''),
            onClick: function () { cerrar(); ctx.ir(rama.id, o.id); }
          }, h('span', null, o.label), o.fase ? h('span', { class: 'pr' }, 'Próximamente') : null));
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
                o.label, o.fase ? h('span', { class: 'pr' }, ' · próximamente') : null)));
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

  window.Menu = { MENU: MENU, FASES: FASES, menuPara: menuPara, buscar: buscar, abrir: abrir, cerrar: cerrar, abierto: function () { return !!capa; } };
})();
