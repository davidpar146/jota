/* JOTA · el buscador único de Inicio, la tarjeta "Puesta al día" y "Si vende todo lo que hay" (esta sale en Finanzas › Resumen). Las usa modulos/resumen.js. */
(function () {
  'use strict';
  var h = U.h, S = Pantallas.S;

  // ---------- un solo buscador ----------
  var ROTULO = 'Buscar IMEI, cliente o factura', ESPERA = 280;
  var COLOR_ESTADO = { disponible: 'verde', reparacion: 'amarillo', consignado: 'info', baja: 'rojo' };
  var PEDIDO = { abierto: ['info', 'Por llegar'], 'recibido parcial': ['amarillo', 'Llegó una parte'], recibido: ['verde', 'Llegó todo'], cerrado: ['gris', 'Cerrado'], anulado: ['gris', 'Anulado'] };
  var GRUPOS = [ // titulo, fila(x) → [lo principal, el detalle, lo de la derecha], ruta de lo que no se abre en una ventana
    { id: 'equipos', titulo: 'Equipos', fila: function (x) { return [x.producto, [x.otro || (x.imei ? 'IMEI ' + x.imei : ''), x.donde], U.sem(COLOR_ESTADO[x.estado] || 'gris', U.estadoTxt(x.estado))]; } },
    { id: 'clientes', titulo: 'Clientes', ruta: ['cartera', 'estado', 't'], fila: function (x) { return [x.nombre, [x.documento, UI.telTxt(x.telefono), x.ciudad], debe(x.debe, 'No debe')]; } },
    { id: 'facturas', titulo: 'Facturas', fila: function (x) { return ['Factura ' + (x.numero || 'sin número') + ' · ' + x.cliente, [x.fecha ? U.fecha(x.fecha) : 'Sin fecha'], x.estado === 'anulada' ? U.sem('gris', 'Anulada') : debe(x.saldo, 'Pagada')]; } },
    { id: 'pedidos', titulo: 'Pedidos', ruta: ['compras', 'pedidos', 'p'], fila: function (x) { var e = PEDIDO[x.estado] || ['gris', x.estado]; return [x.numero + ' · ' + x.proveedor, [x.fecha ? 'Pedido el ' + U.fecha(x.fecha) : 'Sin fecha'], U.sem(e[0], e[1])]; } },
    { id: 'proveedores', titulo: 'Proveedores', ruta: ['compras', 'proveedores', 't'], fila: function (x) { return [x.nombre, [x.ciudad], null]; } }
  ];
  function debe(n, nada) { return n > 0 ? h('span', { class: 'ini-debe' }, 'Debe ', h('b', null, U.cop(n))) : U.sem('verde', nada); }
  /** En el celular el teclado tapa media pantalla: al buscar con Enter se esconde. En el computador el cuadro queda listo para el siguiente escaneo. */
  function tactil() { return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.innerWidth < 760); } // lo segundo: los celulares con lápiz dicen tener puntero fino

  /** Cuadro de búsqueda con sus resultados debajo. Vacío no muestra nada. ctx.recargar refresca el resto de Inicio. */
  function buscador(ctx) {
    var turno = 0, reloj = null, zona = h('div'), dice = h('p', { class: 'sr', role: 'status' });
    var inp = h('input', { type: 'search', placeholder: ROTULO, 'aria-label': ROTULO, value: ctx.params.q || '', maxlength: '80', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
    var camara = h('button', { type: 'button', class: 'btn', 'aria-label': 'Escanear con la cámara', onClick: function () {
      Scanner.leerUno('Escanear para buscar').then(function (c) { if (c) { inp.value = UI.codigo(c); buscar(true); } });
    } }, 'Cámara');
    var caja = h('section', { class: 'ini-buscar', role: 'search' }, h('div', { class: 'con-boton ini-cuadro' }, h('label', { class: 'campo buscador' }, inp), camara), dice, zona);

    /** Lo escrito. El código de barras del serial en las cajas de Apple trae una S adelante: se quita. */
    function texto() {
      var t = inp.value.replace(/\s+/g, ' ').trim();
      return UI.leido(t) ? UI.codigo(t) : t;
    }
    /** Con una sola letra saldría medio negocio; con un solo número puede ser la factura 7. */
    function alcanza(t) { return t.length > 1 || /\d/.test(t); }
    /** La búsqueda queda en la dirección: al volver "atrás" desde lo que se abrió, sigue ahí. */
    function recordar(t) {
      if ((ctx.params.q || '') === t) return;
      if (t) ctx.params.q = t; else delete ctx.params.q;
      ctx.ir(ctx.sec, ctx.op, ctx.params, true);
    }
    /** ya: con Enter o con la cámara. Busca de una vez y, si solo hay un resultado, lo abre. */
    function buscar(ya) {
      var t = texto(), n = ++turno;
      clearTimeout(reloj);
      if (!alcanza(t)) { U.vaciar(zona); dice.textContent = ''; if (!t) recordar(''); return; }
      if (zona.firstChild) zona.firstChild.classList.add('rs-viejo'); else zona.appendChild(h('div', { class: 'card vacio' }, 'Buscando…'));
      UI.leer('buscarTodo', { texto: t }).then(function (r) {
        if (n !== turno || !caja.isConnected) return;
        var l = pintar(r, t);
        if (caja.contains(document.activeElement) && tactil()) { if (ya) inp.blur(); if (caja.getBoundingClientRect().top > 60) caja.scrollIntoView({ block: 'start' }); } // que los resultados no queden debajo del teclado
        if (!ya) return;
        if (!tactil()) inp.select(); // lo que se escanee después reemplaza lo de ahora
        if (l.length === 1) { if (!document.querySelector('dialog[open]')) l[0].click(); } // si mientras respondía abrió otra cosa, no se le pone encima
        else if (!l.length && /\d{4}/.test(t)) U.pitido(true); // quien escanea está mirando la caja y no la pantalla
      }, function (e) {
        if (n === turno) U.vaciar(zona).appendChild(U.aviso('error', e.message || 'No se pudo buscar.'));
      });
    }
    function abre(g, x, t) {
      var otraVez = { alCambiar: function () { ctx.recargar(); buscar(); } }, m = g.ruta && Menu.buscar(ctx.admin, g.ruta[0], g.ruta[1]), p = {};
      if (g.ruta && !(m && S[m.op.screen])) return null;
      return function () {
        if (tactil()) inp.blur(); else inp.focus({ preventScroll: true }); // al cerrar lo que se abre, el lector USB vuelve a escribir en el cuadro
        recordar(t);
        if (g.id === 'equipos') Equipos.ficha(ctx, { id: x.id, imei: x.imei, producto: x.producto }, otraVez);
        else if (g.id === 'facturas') Facturas.abrir(ctx, x.id, otraVez);
        else { p[g.ruta[2]] = x.id; ctx.ir(g.ruta[0], g.ruta[1], p); }
      };
    }
    /** Los que no caben. Los equipos que siguen en inventario se pueden ver todos allá, con esta misma búsqueda. */
    function resto(g, d, t) {
      var mas = d.total - d.lista.length;
      if (mas < 1) return null;
      if (g.id === 'equipos' && d.en_inventario > d.lista.length) return h('button', { type: 'button', class: 'btn-enlace ini-mas', onClick: function () { recordar(t); ctx.ir('inventario', 'general', { q: UI.norm(t).toUpperCase(), resumen: '0' }); } }, 'Ver todos: hay ' + U.entero(d.en_inventario) + ' en inventario ›');
      return h('p', { class: 'nota ini-mas' }, 'Hay ' + U.entero(mas) + ' más. Escriba otra palabra o más números para encontrarlo.');
    }
    /** → los botones de los resultados */
    function pintar(r, t) {
      var hay = GRUPOS.filter(function (g) { return r[g.id] && r[g.id].total; }), botones = [];
      hay = hay.filter(function (g) { return r[g.id].exacto; }).concat(hay.filter(function (g) { return !r[g.id].exacto; })); // justo ese número va primero
      dice.textContent = r.total ? U.entero(r.total) + (r.total === 1 ? ' resultado' : ' resultados') : 'Sin resultados';
      U.vaciar(zona).appendChild(h('div', { class: 'card pila ini-resultados' }, hay.length ? hay.map(function (g) {
        var d = r[g.id];
        return h('div', { 'data-grupo': g.id }, h('h2', null, g.titulo + (d.total > 1 ? ' · ' + U.entero(d.total) : '')), h('div', { class: 'rs-lista' }, d.lista.map(function (x) {
          var f = g.fila(x), fn = abre(g, x, t), b = h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'rs-item', 'data-id': x.id, onClick: fn },
            h('span', { class: 'rs-item-t' }, h('b', null, f[0]), h('small', null, f[1].filter(Boolean).join(' · '))), f[2] ? h('span', { class: 'ini-der' }, f[2]) : null, fn ? h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›') : null);
          if (fn) botones.push(b);
          return b;
        })), resto(g, d, t));
      }) : h('p', { class: 'vacio' }, 'No aparece nada con "' + t + '". Pruebe con los últimos 4 números del IMEI, una parte del nombre o el número de la factura.')));
      return botones;
    }

    inp.addEventListener('input', function () { clearTimeout(reloj); if (!alcanza(texto())) buscar(); else { turno++; reloj = setTimeout(buscar, ESPERA); } });
    // En el computador, al llegar al cuadro lo escrito queda marcado: lo que mande el lector USB lo reemplaza y no se pega al final.
    // También al cerrar una ventana con el mouse: ahí el navegador devuelve el foco sin el cursor, y lo que se leyera se perdería.
    var recien = false;
    inp.addEventListener('focus', function () { if (!tactil()) { inp.select(); recien = true; } });
    inp.addEventListener('mouseup', function (e) { if (recien) e.preventDefault(); recien = false; });
    inp.addEventListener('keydown', function (e) {
      recien = false;
      if (e.key === 'Enter') { e.preventDefault(); buscar(true); }
      else if (e.key === 'Escape' && inp.value) { e.preventDefault(); inp.value = ''; buscar(); }
    });
    if (inp.value) buscar();
    if (!tactil() && ctx.op !== 'alertas') setTimeout(function () { if (inp.isConnected && document.activeElement === document.body) inp.focus({ preventScroll: true }); }, 0); // el lector USB escribe donde esté el cursor
    return caja;
  }

  // ---------- Puesta al día ----------
  var OCULTA = 'jota_puesta_oculta', PRIMERAS = 3, ocultaHoy = '';
  function oculta() {
    var v = ocultaHoy;
    try { v = localStorage.getItem(OCULTA) || v; } catch (e) { /* navegador sin memoria: dura lo que esté abierta la app */ }
    return v === U.hoyISO();
  }
  /** Medio segundo sin recibir toques: el segundo de un doble toque caería en lo que quedó en ese lugar, y lo abriría. */
  function quieto(nodo) { nodo.style.pointerEvents = 'none'; setTimeout(function () { nodo.style.pointerEvents = ''; }, 500); }
  /** ¿Se muestra la tarjeta? Lo que dice no se repite en las alertas. */
  function hayPuesta(p) { return !!p && p.faltan.length > 0 && !oculta(); }
  /** p = getInicio.puesta. alTocar(x) → lo que hace cada renglón. repintar() → lo que se pintó otra vez, ya sin ella. est.puesta: ya pidió verlas todas. */
  function puesta(p, alTocar, repintar, est) {
    var n = p.faltan.length, corta = n > PRIMERAS + 1 && !est.puesta, lista = h('div', { class: 'rs-lista' + (corta ? ' ini-corta' : '') }, p.faltan.map(function (x, i) {
      var fn = alTocar(x);
      return h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'rs-item' + (i < PRIMERAS ? '' : ' ini-otra'), 'data-falta': x.id, onClick: fn },
        h('span', { class: 'rs-item-t' }, h('b', null, x.texto), h('small', null, x.nota)), fn ? h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›') : null);
    }));
    if (corta) lista.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn rs-mas', onClick: function () { est.puesta = true; lista.classList.remove('ini-corta'); lista.querySelector('.ini-otra').focus(); quieto(lista); } }, 'Ver las otras ' + (n - PRIMERAS)))); // solo en el celular: en el computador caben todas
    return h('section', { class: 'card pila ini-puesta', 'data-seccion': 'puesta' },
      h('div', { class: 'tit-exportar' }, h('h2', null, 'Puesta al día'), h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'ocultar', onClick: function () {
        ocultaHoy = U.hoyISO();
        try { localStorage.setItem(OCULTA, ocultaHoy); } catch (e) { /* nada */ }
        quieto(repintar());
      } }, 'Ocultar por hoy')),
      h('p', { class: 'ini-frase' }, (n === 1 ? 'Le falta 1 cosa' : 'Le faltan ' + n + ' cosas') + ' para que las cuentas queden completas.'),
      lista, p.listo.length ? h('p', { class: 'nota' }, '✓ Ya está: ' + p.listo.join(', ') + '.') : null);
  }

  // ---------- Si vende todo lo que hay ----------
  function equiposTxt(n) { return n === 1 ? '1 equipo' : U.entero(n) + ' equipos'; }
  /** v = getResumen.hoy.si_vende (null si el servidor todavía no lo manda o no hay inventario). */
  function siVende(v) {
    if (!v || !(v.unidades + v.fuera)) return null;
    function cifra(id, t, n) { return h('div', { 'data-id': id }, h('span', { class: 'nota' }, t), h('b', { class: n < 0 ? 'negativo' : null }, U.cop(n))); }
    return h('div', { class: 'ini-vende', 'data-seccion': 'si-vende' }, h('h3', null, 'Si vende todo lo que hay'),
      v.unidades ? h('div', { class: 'ini-tres' }, cifra('recibe', 'Recibiría', v.recibe_cop), cifra('costo', 'Le costó', v.costo_cop), cifra('gana', v.gana_cop < 0 ? 'Perdería' : 'Ganaría', v.gana_cop)) : null,
      h('p', { class: 'nota' }, v.unidades
        ? 'Son ' + equiposTxt(v.unidades) + ' del inventario, a los precios de hoy de la lista general. ' + (v.fuera ? 'No ' + (v.fuera === 1 ? 'entra ' : 'entran ') + equiposTxt(v.fuera) + ' sin costo o sin precio, ni lo que está en consignación.' : 'Lo que está en consignación no se cuenta.')
        : 'Todavía no se puede calcular: ' + (v.fuera === 1 ? 'el equipo que hay no tiene' : 'los ' + equiposTxt(v.fuera) + ' que hay no tienen') + ' costo o precio.'));
  }

  window.Inicio = { buscador: buscador, hayPuesta: hayPuesta, puesta: puesta, siVende: siVende };
})();
