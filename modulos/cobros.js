/* Cobros con memoria (cuándo se le cobró a cada cliente, qué contestó y qué prometió) y cupo de crédito.
   No tiene pantalla propia: Cobros.* lo usan Por cobrar, el estado de cuenta, los documentos, la ficha del cliente y Nueva venta. */
(function () {
  'use strict';
  var h = U.h, MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var COMO = [{ id: 'llamada', texto: 'Llamada' }, { id: 'whatsapp', texto: 'WhatsApp' }, { id: 'persona', texto: 'En persona' }];
  /** Filtros de Por cobrar: también llegan en la ruta (cartera/porcobrar?cobro=hoy), desde las alertas de Inicio. */
  var FILTROS = [{ id: 'hoy', estado: 'hoy', texto: 'Prometieron para hoy' }, { id: 'incumplidas', estado: 'incumplida', texto: 'No cumplieron' }];
  var ESTADOS = { cumplida: ['verde', '● Cumplió'], incumplida: ['rojo', '● No cumplió'], hoy: ['amarillo', '● Es para hoy'], pendiente: ['', 'Todavía no es el día'], cambiada: ['', 'Pidió otra fecha'], '': ['', 'Ya no debe lo de entonces'] };

  /** '28 dic' (con el año solo si no es el de hoy). */
  function corta(f) { var p = String(f).split('-'); return parseInt(p[2], 10) + ' ' + MESES[parseInt(p[1], 10) - 1] + (p[0] === U.hoyISO().slice(0, 4) ? '' : ' ' + p[0]); }
  function plata(n) { return U.cop(n).replace(/ /g, '\u00a0'); } // sin partir el $ del número
  function hace(dias) { return dias > 1 ? 'hace ' + dias + ' días' : dias === 1 ? 'ayer' : 'hoy'; }
  function comoTxt(id) { return (COMO.filter(function (x) { return x.id === id; })[0] || { texto: 'Cobro' }).texto; }

  /** 'Prometió pagar el 28 dic ($ 5.000.000)' | 'Prometió pagar hoy' | 'No cumplió lo del 28 dic ($ 5.000.000): ha abonado $ 1.000.000' */
  function promesaTxt(p) {
    return (p.estado === 'incumplida' ? 'No cumplió lo del ' + corta(p.fecha) : p.estado === 'hoy' ? 'Prometió pagar hoy' : 'Prometió pagar el ' + corta(p.fecha)) +
      (p.cop === '' ? '' : ' (' + plata(p.cop) + ')') + (p.abonado > 0 ? ': ha abonado ' + plata(p.abonado) : '');
  }
  /** Los renglones de un cliente: el último cobro y lo que prometió. c: `cobro` de getCartera y getEstadoCuenta. '' si no hay nada anotado. */
  function lineas(c) {
    if (!c) return '';
    return h('div', { class: 'cobro' }, h('span', { class: 'cobro-ult' }, 'Último cobro ' + hace(c.dias)), c.promesa ? h('span', { class: 'cobro-' + c.promesa.estado }, promesaTxt(c.promesa)) : null);
  }

  function pasa(c, filtro) {
    var f = FILTROS.filter(function (x) { return x.id === filtro; })[0], p = c.cobro && c.cobro.promesa;
    return !f || !!(p && p.estado === f.estado);
  }
  /** Los botones para filtrar Por cobrar. caja: dónde van; lista: getCartera; actual: el filtro puesto; alElegir(id | ''). Sin nadie para mostrar no salen. */
  function filtros(caja, lista, actual, alElegir) {
    U.vaciar(caja);
    FILTROS.forEach(function (f) {
      var n = lista.filter(function (c) { return pasa(c, f.id); }).length;
      if (n || actual === f.id) caja.appendChild(h('button', { type: 'button', class: 'chip', 'data-cobro': f.id, 'aria-pressed': actual === f.id ? 'true' : 'false', onClick: function () { alElegir(actual === f.id ? '' : f.id); } }, f.texto + ' ', h('span', { class: 'num' }, n)));
    });
  }

  var sinAnotar = ''; // el cliente del aviso "No quedó anotado…"
  /** Deja anotado que se le mandó el cobro o el estado de cuenta por WhatsApp: una vez por cliente y día, sin preguntar nada. */
  function enviado(ctx, clienteId, alGuardar) {
    if (API.servidorViejo('2.2.0')) return; // esa versión no guarda los cobros
    API.llamar('anotarCobro', { cliente_id: clienteId, como: 'whatsapp', solo: true }, { op: API.nuevaOp() }).then(function (r) {
      if (sinAnotar === clienteId) { sinAnotar = ''; ctx.limpiarAvisos(); } // ya quedó: ese aviso no puede quedarse arriba
      if (r.nuevo && alGuardar) alGuardar();
    }, function (e) { sinAnotar = clienteId; ctx.avisar('adv', 'No quedó anotado que hoy le cobró por WhatsApp. ' + e.message); });
  }

  /** Ventana para anotar un cobro (o corregir uno: previo). cliente: {id, nombre} */
  function anotar(ctx, cliente, alGuardar, previo) {
    var p = previo || {}, como = UI.segmento('Cómo le cobró', COMO, { valor: p.como || 'llamada', conEtiqueta: true });
    var nota = UI.campoTexto('Qué contestó', { largo: true, filas: 2, max: 300, valor: p.nota, ejemplo: 'Ej.: consigna cuando le paguen a él', nota: ctx.admin ? 'El asistente también lo ve.' : '' });
    var fecha = UI.campoFecha('Prometió pagar el', { vacia: true, futura: true, valor: p.promesa_fecha }), cop = UI.campoDinero('Cuánto prometió', { valor: p.promesa_cop, nota: 'Si no dijo cuánto, déjelo vacío.' });
    var v = UI.formulario({
      titulo: (previo ? 'Corregir el cobro a ' : 'Anotar cobro a ') + cliente.nombre, accion: previo ? 'editarCobro' : 'anotarCobro',
      cuerpo: [como.nodo, nota.nodo, h('div', { class: 'campos' }, fecha.nodo, cop.nodo)],
      datos: function () {
        UI.falta(cop.valor() && !fecha.valor(), 'Diga para qué día prometió pagar.');
        var d = { como: como.valor(), nota: nota.valor(), promesa_fecha: fecha.valor(), promesa_cop: cop.valor() || '' };
        d[previo ? 'id' : 'cliente_id'] = previo ? p.id : cliente.id;
        return d;
      },
      propia: !previo, // una llamada nueva no usa nada de lo que se ve
      alGuardar: alGuardar // el renglón del cliente cambia ahí mismo: un aviso arriba lo sacaría de donde va en la lista
    });
    if (ctx.alSalir) ctx.alSalir(function () { v.cerrar(); });
    return v;
  }
  function anular(ctx, c, alCambiar) {
    var v = UI.formulario({
      titulo: 'Anular el cobro del ' + corta(c.fecha), texto: 'Anular', clase: 'btn-peligro', accion: 'anularCobro', datos: function () { return { id: c.id }; },
      cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, 'Deja de aparecer aquí' + (c.promesa_fecha ? ' y ya no se cuenta lo que prometió' : '') + '. Lo que debe el cliente no cambia.')],
      alGuardar: alCambiar
    });
    if (ctx.alSalir) ctx.alSalir(function () { v.cerrar(); });
  }

  /** Lo que se le ha cobrado al cliente, para su estado de cuenta en pantalla (en el documento que se le envía no va). null si no hay nada. */
  function historial(ctx, cliente, cobros, alCambiar) {
    if (!cobros || !cobros.length) return null;
    var lista = h('div', { class: 'cobro-lista' }), CORTA = 5;
    function pintar() {
      var todos = ctx.todosLosCobros === cliente.id; // si ya los pidió ver, siguen a la vista cuando la pantalla se pone al día
      U.vaciar(lista);
      cobros.slice(0, todos ? cobros.length : CORTA).forEach(function (c) {
        var e = ESTADOS[c.estado] || ESTADOS[''];
        lista.appendChild(h('div', { class: 'cobro-ren', 'data-id': c.id },
          h('div', { class: 'cobro-que' },
            h('small', null, U.fecha(c.fecha) + ' · ' + comoTxt(c.como) + ' · ' + c.usuario),
            c.nota ? h('span', null, c.nota) : null,
            c.promesa_fecha ? h('span', null, 'Prometió ' + (c.promesa_cop === '' ? 'pagar' : plata(c.promesa_cop) + ' para') + ' el ' + corta(c.promesa_fecha) + ' ', e[0] ? U.sem(e[0], e[1]) : h('span', { class: 'nota' }, '· ' + e[1]), c.abonado > 0 ? h('span', { class: 'nota' }, ' · abonó ' + plata(c.abonado)) : null) : null),
          c.puede ? UI.acciones([
            { texto: 'Corregir', id: 'corregir-cobro', aria: 'Corregir el cobro del ' + corta(c.fecha), clic: function () { anotar(ctx, cliente, alCambiar, c); } },
            { texto: 'Anular', id: 'anular-cobro', aria: 'Anular el cobro del ' + corta(c.fecha), clic: function () { anular(ctx, c, alCambiar); } }
          ]) : null));
      });
      if (!todos && cobros.length > CORTA) lista.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { ctx.todosLosCobros = cliente.id; pintar(); } }, 'Ver todos (' + cobros.length + ')')));
    }
    pintar();
    return UI.tarjeta('Cobros', h('p', { class: 'nota' }, 'Solo se ve aquí: no sale en el estado de cuenta que se le envía.'), lista);
  }

  // ---------- cupo de crédito ----------
  /** {usado, queda} de un cupo: lo que debe menos lo que tiene a favor. null si no tiene cupo (sin límite). */
  function cupo(tope, debe, aFavor) {
    if (tope === '' || tope === null || tope === undefined) return null;
    var usado = Math.max(U.num(debe) - U.num(aFavor), 0);
    return { cupo: U.num(tope), usado: usado, queda: U.num(tope) - usado };
  }
  /** 'le quedan $ 4.500.000' | 'no le queda nada' | 'se pasó en $ 300.000' */
  function quedaTxt(c) { return c.queda > 0 ? 'le quedan ' + plata(c.queda) : c.queda < 0 ? 'se pasó en ' + plata(-c.queda) : 'no le queda nada'; }
  /** 'Cupo $ 20.000.000 · le quedan $ 4.500.000', para poner junto a lo que ya debe. null si no tiene cupo. */
  function cupoLinea(tope, debe, aFavor) {
    var c = cupo(tope, debe, aFavor);
    return c && h('span', { class: 'cobro-cupo' }, 'Cupo ', h('b', null, plata(c.cupo)), ' · ', h('span', { class: c.queda > 0 ? null : 'negativo' }, quedaTxt(c)));
  }

  window.Cobros = { lineas: lineas, pasa: pasa, filtros: filtros, enviado: enviado, anotar: anotar, historial: historial, cupo: cupo, quedaTxt: quedaTxt, cupoLinea: cupoLinea };
})();
