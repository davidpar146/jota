/* JOTA · precio sugerido, lista de precios, márgenes y protección. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S;
  var EJEMPLO = 4000000; // costo con el que se explican los márgenes

  // ---------- piezas comunes ----------
  /** "IPHONE 17 PRO 256GB SILVER" → "iPhone 17 Pro 256 GB Silver": así se lee mejor en un mensaje al cliente. */
  function bonito(s) { return P.tituloPalabras(s).replace(/(\d)\s?(gb|tb|mm)\b/gi, function (a, n, u) { return n + ' ' + (/mm/i.test(u) ? 'mm' : u.toUpperCase()); }); }
  /** Nombre con el color: en lo de la carga inicial el color está en cada equipo y no en el nombre del producto. Si lo anotado es una frase y no un color, no se pone: esto también va en el mensaje al cliente. */
  function nombreEquipo(e) {
    var n = UI.norm(e.producto), color = P.colorNorm(e.color);
    return !e.color || e.color.split(/\s+/).length > 3 || n.indexOf(UI.norm(e.color)) >= 0 || n.indexOf(UI.norm(color)) >= 0 ? e.producto : e.producto + ' ' + color.toUpperCase();
  }
  function plural(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  /** ['nuevo', 'usado', 'retoma'] → "nuevo, usado y retoma" */
  function conY(l) { return l.slice(0, -1).join(', ') + (l.length > 1 ? ' y ' : '') + l[l.length - 1]; }
  function pctDe(parte, base) { return base ? Math.round(parte / base * 10000) / 100 : 0; }
  /** Para que "$ 166.000" o "5,15 %" no se partan en dos renglones. */
  function junto(s) { return String(s).replace(/\$ /g, '$\u00a0').replace(/ %/g, '\u00a0%'); }
  function margenT(m) { return junto(UI.margenTxt(m.tipo, m.valor)); }
  /** "$ 166.000 (5,15 %)" */
  function ganaTxt(precio, costo) { return junto(U.cop(precio - costo) + ' (' + UI.pct(pctDe(precio - costo, costo)) + ')'); }
  function chip(sem, texto) { var c = U.sem(sem, junto(texto)); c.className += ' largo'; return c; }
  /** Quita el aviso de arriba ("Guardado…") cuando ya no viene al caso. */
  function quitarAviso(ctx) { var n = ctx.root.previousElementSibling; if (n && n.classList.contains('mensajes')) U.vaciar(n); }
  function botonEnlace(texto, clic) { return h('button', { type: 'button', class: 'btn-enlace', onClick: clic }, texto); }
  function reintentar(e, otraVez) { return h('div', { class: 'card pila' }, U.aviso('error', e.message || 'Ocurrió un error.'), h('div', null, h('button', { type: 'button', class: 'btn', onClick: otraVez }, 'Intentar de nuevo'))); }
  function enPesos(m) { return m.tipo === 'cop' ? m.valor : EJEMPLO * m.valor / 100; }
  /** ¿Este margen es menor que la ganancia protegida? Si uno está en % y el otro en pesos, se comparan en el equipo de EJEMPLO. */
  function bajoProteccion(m, prot) { return !!m && !!prot && (m.tipo === prot.tipo ? m.valor < prot.valor : enPesos(m) < enPesos(prot)); }
  /** "la ganancia mínima (3 %)" y, cuando uno está en pesos y el otro en %, en qué equipo se compararon. */
  function minimaTxt(m, prot) { return 'la ganancia mínima (' + UI.margenTxt(prot.tipo, prot.valor) + ')' + (m.tipo === prot.tipo ? '' : ' en un equipo de ' + U.cop(EJEMPLO)); }
  /** Costo + margen, o null si da cero o menos (igual que en el servidor). */
  function precioCon(costo, m, redondeo) { var p = UI.precioCon(costo, m, redondeo); return p > 0 ? p : null; }

  /** Cómo queda un precio frente a la protección, siempre en palabras. c: lo que devuelve cotizar (administrador). */
  function juicio(precio, c) {
    if (c.costo_ref === null || c.costo_ref === undefined) return ['gris', '● Falta el costo: no se puede saber la ganancia'];
    if (precio < c.costo_conocido) return ['rojo', '● Pierde ' + U.cop(c.costo_conocido - precio)];
    if (precio < c.minimo) return ['rojo', '● Por debajo del mínimo: le faltan ' + U.cop(c.minimo - precio)];
    return ['verde', '● Ganancia protegida'];
  }

  // ================= PRECIO SUGERIDO =================
  S.precio = function (ctx) {
    var root = U.vaciar(ctx.root);
    ctx.ponerAlDia = function () { return Promise.resolve(); }; // la calculadora no tiene nada de antes; la otra pestaña pone la suya
    if (!ctx.admin) { root.appendChild(porEquipos(ctx)); return; }
    // Cada pestaña se arma una sola vez: al volver, lo elegido y lo escrito sigue ahí.
    var nodos = {};
    function una(id, armar) { return function (cont) { cont.appendChild(nodos[id] || (nodos[id] = armar(ctx))); }; }
    root.appendChild(UI.pestanas([
      { id: 'equipos', texto: 'Equipos del inventario', pintar: una('equipos', porEquipos) },
      { id: 'calculadora', texto: 'Equipos que no tengo', pintar: una('calculadora', calculadora) }
    ], { actual: ctx.params.tab }).nodo);
  };

  /** Elegir cliente y equipos y ver cuánto cobrar. Al administrador le muestra además costo, margen, ganancia y mínimo. */
  function porEquipos(ctx) {
    var cliente = null, elegidos = [], filas = {}, cotizado = {}, aMano = {}, margen = null, redondeo = 10000;
    var turno = 0, enCamino = false, fallo = false, espera = null;
    var faltan = String(ctx.params.equipos || '').split(',').filter(Boolean), noEstan = null; // los del enlace que no salen en el inventario (en el de antes puede faltar uno que acaba de llegar) y el aviso que lo dice
    var esperaCliente = !!ctx.params.cliente; // viene en el enlace: sin saber quién es saldría el precio general como si fuera el suyo

    /** Llegó lo de ahora: el inventario y los clientes. Lo elegido y lo escrito se quedan. */
    ctx.ponerAlDia = function () { return Promise.all([cargarInventario(), traerClientes()]); };

    var msg = h('div', { class: 'mensajes' }), lista = h('div', { class: 'prc-lista' }), zonaMargen = h('div', { class: 'prc-margen', hidden: true });
    var vacio = h('div', { class: 'vacio' }, 'Elija uno o varios equipos y aquí sale cuánto cobrar.');
    var zonaSel = h('div', null, h('div', { class: 'vacio' }, 'Cargando…')), sel = null;

    /** Precio que se le va a decir al cliente: el escrito a mano, el del margen cambiado aquí o el sugerido. null = no hay de dónde sacarlo. */
    function precioDe(e) {
      var c = cotizado[e.id];
      if (aMano[e.id]) return aMano[e.id];
      return !c ? null : sugeridoDe(c);
    }
    function sugeridoDe(c) { return margen && c.costo_ref !== null && c.costo_ref !== undefined ? precioCon(c.costo_ref, margen, redondeo) : c.sugerido; }

    // ----- pedir precios: una sola llamada para todos los que falten -----
    function pedirPronto() { clearTimeout(espera); espera = setTimeout(pedir, 200); }
    function pedir() {
      var faltan = elegidos.filter(function (e) { return !cotizado[e.id]; }).map(function (e) { return e.id; });
      if (!faltan.length || enCamino || esperaCliente) return;
      var mio = turno;
      enCamino = true;
      if (fallo) { fallo = false; refrescar(); }
      API.llamar('cotizar', { cliente_id: cliente ? cliente.id : '', equipos: faltan }).then(function (r) {
        enCamino = false;
        if (mio === turno) { redondeo = r.redondeo; r.equipos.forEach(function (c) { cotizado[c.id] = c; }); refrescar(); }
        pedir(); // lo que se haya agregado mientras respondía
      }, function (e) {
        enCamino = false;
        if (mio !== turno) { pedir(); return; }
        fallo = true; refrescar();
        U.vaciar(msg).appendChild(U.aviso('error', e.message));
        msg.appendChild(h('div', null, h('button', { type: 'button', class: 'btn', onClick: function () { U.vaciar(msg); pedir(); } }, 'Intentar de nuevo')));
      });
    }

    function agregar(e, alAbrir) {
      if (filas[e.id]) return;
      elegidos.push(e);
      filas[e.id] = filaEquipo(e);
      lista.appendChild(filas[e.id].nodo);
      cambioSeleccion(alAbrir === true); pedirPronto();
    }
    function quitar(e) {
      elegidos = elegidos.filter(function (x) { return x.id !== e.id; });
      if (filas[e.id]) lista.removeChild(filas[e.id].nodo);
      delete filas[e.id]; delete aMano[e.id];
      cambioSeleccion();
      if (sel) sel.refrescar();
    }
    function cambioSeleccion(alAbrir) {
      if (!alAbrir) U.vaciar(msg); // al abrir se conserva lo que ya se haya avisado del enlace
      vacio.hidden = elegidos.length > 0;
      // La selección queda en la dirección: al volver de otra pantalla sigue igual.
      ctx.ir(ctx.sec, ctx.op, { cliente: cliente ? cliente.id : '', equipos: elegidos.map(function (e) { return e.id; }).join(',') }, true);
      refrescar();
    }

    // ----- cada equipo elegido -----
    function filaEquipo(e) {
      var precio = h('div', { class: 'prc-precio' }), antes = h('div', { class: 'nota prc-antes' }), estado = h('div'), gana = h('p', { class: 'prc-gana' }), senas = h('small');
      var tocado = false; // si la persona abre o cierra el detalle, se deja como lo puso
      var detalle = h('details', { class: 'prc-detalle', hidden: true }, h('summary', { onClick: function () { tocado = true; } }, 'Costo, margen y mínimo')), datos = h('div');
      detalle.appendChild(datos);
      var campo = ctx.admin ? UI.campoDinero('¿Y si cobro…?', { alCambiar: function (n) { if (n) aMano[e.id] = n; else delete aMano[e.id]; actualizar(); pintarTotal(); } }) : null;
      var nodo = h('article', { class: 'prc-eq', 'data-equipo': e.id },
        h('div', { class: 'prc-eq-cab' },
          h('div', { class: 'selec-txt' }, h('b', null, nombreEquipo(e)), senas),
          h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Quitar ' + nombreEquipo(e) + ' ' + e.imei, onClick: function () { quitar(e); } }, 'Quitar')),
        h('div', { class: 'prc-eq-cuerpo' }, h('div', null, precio, antes, estado), campo ? h('div', { class: 'prc-siCobro' }, campo.nodo) : null),
        ctx.admin ? [gana, detalle] : null);

      function actualizar() {
        var c = cotizado[e.id], p = precioDe(e), sug = c ? sugeridoDe(c) : null;
        U.vaciar(estado); antes.textContent = ''; gana.textContent = '';
        senas.textContent = [e.imei, e.bodega, e.procedencia === 'nuevo' ? '' : U.procTxt(e.procedencia) + (e.bateria_pct ? ' ' + e.bateria_pct + ' %' : ''), e.estado === 'disponible' ? '' : U.estadoTxt(e.estado), diasTxt(e)].filter(Boolean).join(' · ');
        if (e.fuera) estado.appendChild(h('span', null, chip('rojo', '● Ya no está disponible'), ' '));
        precio.textContent = !c && !p ? (fallo ? 'Falta calcularlo' : 'Calculando…') : p ? U.cop(p) : 'Sin precio';
        precio.classList.toggle('prc-gris', !p);
        if (!c) return;
        if (!p) antes.textContent = !ctx.admin ? 'Pregúntele el precio al administrador.' : c.costo_ref === null ? 'No se conoce el costo y el producto no tiene precio fijo. Escriba usted el precio.' : 'Con ese margen el precio daría cero o menos. Cambie el margen o escriba el precio.';
        else if (aMano[e.id] && sug && aMano[e.id] !== sug) antes.textContent = 'El sugerido es ' + U.cop(sug);
        else if (c.origen_precio === 'lista') antes.textContent = 'Es el precio de la carga inicial y puede estar viejo: ' + (ctx.admin ? 'no se conoce el costo.' : 'confírmelo con el administrador.');
        else if (ctx.admin && c.origen_precio === 'fijo') antes.textContent = 'Es el precio fijo de la lista: no se conoce el costo.';
        else if (c.precio_lista && c.precio_lista !== p) antes.textContent = 'En la lista general está en ' + U.cop(c.precio_lista) + ' (precio fijo).';
        if (!ctx.admin) return;
        if (campo) campo.input.placeholder = sug ? U.entero(sug) : '';
        if (p) estado.appendChild(chip.apply(null, juicio(p, c)));
        var ref = c.costo_ref, real = c.costo_conocido;
        gana.hidden = !p || ref === null;
        if (p && ref !== null) {
          gana.appendChild(document.createTextNode(p >= real ? 'Gana ' : 'Pierde '));
          gana.appendChild(h('b', { class: p >= real ? 'positivo' : 'negativo' }, ganaTxt(p, real)));
          if (ref > real) gana.appendChild(document.createTextNode(p >= ref ? '. Si lo repone hoy, le quedan ' + ganaTxt(p, ref) + '.' : '. Si lo repone hoy, pierde ' + junto(U.cop(ref - p)) + '.'));
        }
        detalle.hidden = ref === null;
        if (ref === null) return;
        U.vaciar(datos).appendChild(UI.datos([
          ['Costó', U.cop(real) + (c.costo_estimado ? ' (estimado)' : '')],
          ['Reponerlo hoy', c.costo_reposicion ? U.cop(c.costo_reposicion) : 'No se sabe'],
          ['Margen', margen ? margenT(margen) + ' (cambiado aquí)' : junto(UI.margenTxt(c.margen_tipo, c.margen_valor)) + ' (' + origenTxt(c.margen_origen) + ')'],
          ['Precio mínimo', U.cop(c.minimo)]
        ]));
        if (c.costo_estimado) datos.appendChild(h('p', { class: 'nota' }, 'El costo es estimado: todavía falta pagar parte del pedido o del flete.'));
      }
      return { nodo: nodo, actualizar: actualizar, abrir: function (si) { if (!tocado) detalle.open = si; }, limpiar: function () { if (campo) campo.poner(null); } };
    }
    function origenTxt(o) { return o === 'cliente' ? 'el de este cliente' : o === 'socio' ? 'el de socio' : 'el general'; }

    // ----- margen para todos los elegidos (administrador) -----
    var campoM = null, notaM = h('span', { class: 'campo-nota' }), volverM = null, dejarM = null;
    if (ctx.admin) {
      campoM = UI.campoMargen('Margen para estos equipos', { alCambiar: function (m) {
        margen = m;
        aMano = {}; // el precio vuelve a salir del margen
        Object.keys(filas).forEach(function (id) { filas[id].limpiar(); });
        refrescar(true);
      } });
      volverM = botonEnlace('Volver al que le toca', function () { margen = null; refrescar(); });
      dejarM = UI.botonGuardar('Dejar este margen al cliente', { accion: 'guardarMargenes', clase: 'btn-peq', msg: msg,
        datos: function () { return { clientes: [{ id: cliente.id, margen_tipo: margen.tipo, margen_valor: margen.valor }], nota: 'Desde Precio sugerido' }; },
        alGuardar: function () { var t = margenT(margen); margen = null; cotizado = {}; turno++; refrescar(); pedir(); U.vaciar(msg).appendChild(U.aviso('ok', 'Guardado: el margen de ' + cliente.nombre + ' ahora es ' + t + '.')); } });
      [campoM.nodo, notaM, h('div', { class: 'acciones' }, dejarM, volverM)].forEach(function (n) { zonaMargen.appendChild(n); });
    }
    function pintarMargen(escribiendo) {
      if (!campoM) return;
      var con = elegidos.map(function (e) { return cotizado[e.id]; }).filter(function (c) { return c && c.costo_ref !== null; })[0];
      zonaMargen.hidden = !con;
      if (!con) return;
      if (!margen && !escribiendo) campoM.poner(con.margen_tipo, con.margen_valor);
      notaM.textContent = margen ? 'Cambiado solo aquí. Le toca ' + junto(UI.margenTxt(con.margen_tipo, con.margen_valor)) + ' (' + origenTxt(con.margen_origen) + ').'
        : 'Es ' + (con.margen_origen === 'cliente' ? 'el margen de ' + (cliente ? cliente.nombre : 'este cliente') : con.margen_origen === 'socio' ? 'el margen de socio' : cliente ? 'el general: ' + cliente.nombre + ' no tiene uno propio' : 'el general') + '. Cámbielo para probar otro precio.';
      volverM.hidden = !margen;
      dejarM.hidden = !margen || !cliente;
      if (cliente) dejarM.textContent = 'Dejar este margen a ' + cliente.nombre;
    }

    // ----- total y siguiente paso -----
    var totTxt = h('div', { class: 'nota' }), tot = h('div', { class: 'total' }), totGana = h('div', { class: 'nota' }), msgPie = h('div', { class: 'mensajes' });
    var pie = h('div', { class: 'prc-pie', hidden: true }, msgPie, UI.barraTotal(
      h('div', { class: 'prc-total' }, totTxt, tot, totGana),
      h('div', { class: 'prc-botones' },
        h('button', { type: 'button', class: 'btn', onClick: function () { if (conPrecio()) UI.copiar(texto()).then(function (si) { decir(si ? 'ok' : 'error', si ? 'Copiado. Ya lo puede pegar en el chat.' : 'No se pudo copiar. Use el botón de WhatsApp.'); }); } }, 'Copiar'),
        h('button', { type: 'button', class: 'btn', onClick: function () { if (conPrecio()) UI.whatsapp(cliente ? cliente.telefono_whatsapp : '', texto()); } }, 'WhatsApp'),
        h('button', { type: 'button', class: 'btn btn-pri', onClick: vender }, 'Vender'))));
    function decir(tipo, t) { U.vaciar(msgPie).appendChild(U.aviso(tipo, t)); setTimeout(function () { U.vaciar(msgPie); }, 4000); }
    /** ¿Hay algo que mandarle al cliente? Mientras se calcula, o si ninguno tiene precio, no. */
    function conPrecio() {
      if (elegidos.some(precioDe) && !elegidos.some(function (e) { return !cotizado[e.id] && !precioDe(e); })) return true;
      decir('adv', enCamino ? 'Espere un momento: todavía se está calculando el precio.' : 'Todavía no hay un precio para mandar.');
      return false;
    }
    function vender() {
      var datos = { cliente: cliente ? cliente.id : '', equipos: elegidos.map(function (e) { return e.id; }).join(',') };
      // Los precios que cambió aquí viajan también, en el mismo orden de los equipos (vacío = el sugerido): en la venta los confirma o los vuelve a cambiar.
      if (margen || Object.keys(aMano).length) datos.precios = elegidos.map(function (e) { return ((margen || aMano[e.id]) && precioDe(e)) || ''; }).join(',');
      ctx.ir('ventas', 'nueva', datos);
    }
    function pintarTotal() {
      var n = elegidos.length, suma = 0, costo = 0, conCosto = 0, sinPrecio = 0, sinCosto = 0, listos = true;
      elegidos.forEach(function (e) {
        var c = cotizado[e.id], p = precioDe(e);
        if (!c && !p) listos = false;
        if (!p) { sinPrecio++; return; }
        suma += p;
        if (c && c.costo_conocido) { costo += c.costo_conocido; conCosto += p; } else sinCosto++; // la ganancia solo cuenta los que tienen precio y costo
      });
      pie.hidden = !n;
      if (!n) return;
      totTxt.textContent = plural(n, 'equipo', 'equipos') + (cliente ? ' para ' + cliente.nombre : '');
      tot.textContent = !listos ? (fallo ? 'Falta calcular' : 'Calculando…') : suma ? U.cop(suma) : 'Sin precio';
      totGana.textContent = !listos ? '' : [sinPrecio ? 'Falta el precio de ' + plural(sinPrecio, 'equipo', 'equipos') : '',
        costo ? (conCosto >= costo ? 'Gana ' : 'Pierde ') + ganaTxt(conCosto, costo) : '', ctx.admin && costo && sinCosto ? 'sin contar ' + U.entero(sinCosto) + ' sin costo' : ''].filter(Boolean).join(' · ');
    }
    /** Mensaje para el cliente: los iguales van juntos, sin IMEI. */
    function texto() {
      var grupos = {}, orden = [], total = 0;
      elegidos.forEach(function (e) {
        var p = precioDe(e), usado = e.procedencia && e.procedencia !== 'nuevo';
        var nombre = bonito(nombreEquipo(e)) + (usado && !/usad|semi/i.test(e.producto) ? (e.procedencia === 'semi' ? ' semi nuevo' : ' usado') : '') + (usado && e.bateria_pct ? ' (batería ' + e.bateria_pct + ' %)' : '');
        var k = nombre + '|' + p;
        if (!grupos[k]) { grupos[k] = { nombre: nombre, precio: p, n: 0 }; orden.push(k); }
        grupos[k].n++; total += p || 0;
      });
      var renglones = orden.map(function (k) { var g = grupos[k]; return '• ' + (g.n > 1 ? g.n + ' × ' : '') + g.nombre + ': ' + (g.precio ? U.cop(g.precio) + (g.n > 1 ? ' c/u' : '') : 'precio por confirmar'); });
      return (elegidos.length === 1 ? 'Precio' : 'Precios') + ' de hoy ' + U.fecha(U.hoyISO()) + '\n' + renglones.join('\n') + (elegidos.length < 2 ? '' : elegidos.every(precioDe) ? '\nTotal: ' + U.cop(total) : '\nTotal sin lo que falta por confirmar: ' + U.cop(total));
    }

    function refrescar(escribiendo) {
      Object.keys(filas).forEach(function (id) { filas[id].actualizar(); filas[id].abrir(elegidos.length === 1); });
      pintarMargen(escribiendo); pintarTotal();
    }

    var campoCli = UI.campoTercero(ctx, { tipo: 'cliente', etiqueta: 'Cliente (opcional)', valor: ctx.params.cliente || '', alElegir: function (c) {
      cliente = c; margen = null; cotizado = {}; turno++;
      if (elegidos.length || c) cambioSeleccion(esperaCliente);
      pedirPronto();
    } });
    var sinClientes = null; // el aviso de que no llegaron. Se piden otra vez solos: lo que ya eligió se queda
    function traerClientes(pedidos) {
      if (sinClientes) { sinClientes.remove(); sinClientes = null; }
      return (pedidos || campoCli.traer()).then(function () {
        if (!esperaCliente) return;
        esperaCliente = false;
        if (!cliente) msg.appendChild(U.aviso('adv', 'Ese cliente ya no está activo. Estos son los precios generales.'));
        pedirPronto();
      }, function (e) {
        sinClientes = h('div', { class: 'pila' }, U.aviso('error', 'No se pudieron traer los clientes. ' + e.message), h('div', null, h('button', { type: 'button', class: 'btn', onClick: function () { traerClientes(); } }, 'Intentar de nuevo')));
        msg.appendChild(sinClientes);
      });
    }
    traerClientes(campoCli.listo);

    /** La primera vez y al ponerse al día: lo elegido no se quita, y su renglón dice si ya no está disponible. */
    function cargarInventario() {
      return UI.equipos().then(function (l) {
        function deAhora(id) { return l.filter(function (x) { return x.id === id; })[0]; }
        var van = faltan.length, primera = !sel;
        if (primera) {
          sel = UI.selectorEquipos({ filtro: sePuedeVender, elegido: function (e) { return !!filas[e.id]; }, alAgregar: agregar, alQuitar: quitar, detalle: diasTxt, alDia: cargarInventario });
          U.vaciar(zonaSel).appendChild(sel.nodo);
        }
        elegidos.forEach(function (e) { var x = deAhora(e.id); Object.assign(e, x); e.fuera = !x || !sePuedeVender(x); });
        faltan = faltan.filter(function (id) { var x = deAhora(id), hay = !!x && sePuedeVender(x); if (hay) agregar(x, true); return !hay; });
        sel.equipos(l);
        if (primera || faltan.length < van) {
          if (noEstan) noEstan.remove();
          noEstan = faltan.length ? msg.appendChild(U.aviso('adv', faltan.length === 1 ? 'Uno de los equipos ya no está disponible.' : faltan.length + ' de los equipos ya no están disponibles.')) : null;
        }
        refrescar(true);
      }, function (e) {
        if (sel) throw e;
        U.vaciar(zonaSel).appendChild(reintentar(e, function () { cargarInventario(); if (sinClientes) traerClientes(); }));
      });
    }
    cargarInventario();

    return h('div', { class: 'pila', style: 'gap:16px' },
      h('div', { class: 'prc-dos' },
        h('section', { class: 'card pila' }, campoCli.nodo, zonaSel),
        h('section', { class: 'card pila', 'aria-label': 'Cuánto cobrar' }, h('h2', { style: 'margin:0' }, 'Cuánto cobrar'), msg, zonaMargen, vacio, lista)),
      pie);
  }
  function diasTxt(e) { var d = P.diasDesde(e.fecha_ingreso); return d === null ? '' : d < 1 ? 'llegó hoy' : plural(d, 'día', 'días'); }
  function sePuedeVender(e) { return e.estado === 'disponible' || e.estado === 'reparacion'; }

  /** Equipos que todavía no están en el inventario: para cotizar o decidir un pedido. Todo se calcula aquí, sin llamar al servidor. */
  function calculadora(ctx) {
    var cont = h('div', { class: 'prc-dos' });
    function cargar() {
      U.vaciar(cont).appendChild(h('div', { class: 'card vacio' }, 'Cargando…'));
      Promise.all([UI.leer('getMargenes'), UI.tasa()]).then(function (r) {
        return UI.tasa().then(function (t) { armar(t.valor, r[0]); }); // otra vez: la primera pudo ser la de antes, y con esa no se calcula
      }).then(null, function (e) { U.vaciar(cont).appendChild(reintentar(e, cargar)); });
    }
    function armar(tasaHoy, m) {
      var n = UI.campoDinero('Cuántos equipos', { prefijo: '', valor: 1, alCambiar: calcular });
      var usd = UI.campoDinero('Costo de cada uno', { moneda: 'USDT', ejemplo: '860', alCambiar: calcular });
      var flete = UI.campoDinero('Flete de todo el pedido', { moneda: 'USDT', ejemplo: '0', nota: 'Se divide en partes iguales.', alCambiar: calcular });
      var tasa = UI.campoDinero('Tasa', { decimales: 2, valor: tasaHoy, nota: 'La de hoy. Puede poner otra.', alCambiar: calcular });
      var margen = UI.campoMargen('Margen', { tipo: m.general.tipo, valor: m.general.valor, nota: ' ', alCambiar: calcular }), notaM = margen.nodo.lastChild; // la nota cambia según el cliente
      var cli = UI.campoTercero(ctx, { tipo: 'cliente', etiqueta: 'Cliente (opcional)', crear: false, alElegir: ponerCliente });
      cli.listo.then(null, function () { cli.nodo.hidden = true; }); // sin la lista de clientes se puede calcular igual
      /** El margen que le toca a ese cliente (sin cliente, el general). */
      function ponerCliente(c) {
        var suyo = c && m.clientes.filter(function (x) { return x.id === c.id; })[0], e = suyo ? suyo.efectivo : m.general;
        margen.poner(e.tipo, e.valor);
        notaM.textContent = (suyo && e.origen === 'cliente' ? 'Es el margen de ' + c.nombre : e.origen === 'socio' ? 'Es el margen de socio' : 'Es su margen general') + '. Puede poner otro.';
        calcular();
      }
      var venta = UI.campoDinero('¿Y si lo vendo a…?', { alCambiar: calcular });
      var res = h('div', { class: 'pila', 'aria-live': 'polite' });
      function calcular() {
        U.vaciar(res);
        var cant = n.valor() || 1, u = usd.valor(), t = tasa.valor(), mg = margen.valor(), escrito = venta.valor();
        if (!u || !t) { res.appendChild(h('div', { class: 'vacio' }, 'Escriba cuánto cuesta en USDT y aquí sale el precio.')); venta.input.placeholder = ''; return; }
        var fleteT = flete.valor() || 0, fleteU = fleteT / cant, costo = Math.round((u + fleteU) * t), inversion = Math.round((u * cant + fleteT) * t), sug = mg ? precioCon(costo, mg, m.redondeo) : null, precio = escrito || sug;
        var minimo = Math.round(m.proteccion.tipo === 'cop' ? costo + m.proteccion.valor : costo * (1 + m.proteccion.valor / 100));
        venta.input.placeholder = sug ? U.entero(sug) : '';
        res.appendChild(h('div', null, h('div', { class: 'nota' }, escrito ? 'Vendiéndolo a' : 'Precio sugerido'), h('div', { class: 'prc-precio' + (precio ? '' : ' prc-gris') }, precio ? U.cop(precio) : mg ? 'Con ese margen da cero o menos' : 'Escriba el margen')));
        if (precio) {
          var c = { costo_conocido: costo, costo_ref: costo, minimo: minimo };
          res.appendChild(h('div', null, chip.apply(null, juicio(precio, c))));
          res.appendChild(h('p', { class: 'prc-gana' }, precio >= costo ? 'Gana ' : 'Pierde ', h('b', { class: precio >= costo ? 'positivo' : 'negativo' }, ganaTxt(precio, costo)), cant > 1 ? ' en cada uno, ' + junto(U.cop(Math.abs(precio * cant - inversion))) + ' en los ' + U.entero(cant) + '.' : '.'));
        }
        res.appendChild(UI.datos([
          ['Cada uno le queda en', U.cop(costo)], ['Flete de cada uno', fleteU ? UI.usdt(Math.round(fleteU * 100) / 100) : ''], ['Precio mínimo', U.cop(minimo)],
          cant > 1 ? ['Invierte en total', junto(UI.usdt(Math.round((u * cant + fleteT) * 100) / 100).replace(' ', '\u00a0') + ' · ' + U.cop(inversion))] : null
        ]));
        if (escrito && mg) {
          // el 1e-6 es porque en decimales del computador 860 puede quedar en 859,9999999
          var tope = Math.floor(((mg.tipo === 'cop' ? escrito - mg.valor : escrito / (1 + mg.valor / 100)) / t - fleteU) * 100 + 1e-6) / 100;
          res.appendChild(h('p', { class: 'nota prc-tope' }, tope > 0 ? 'Para ganar ' + margenT(mg) + ' vendiéndolo a ' + junto(U.cop(escrito)) + ', no pague más de ' + UI.usdt(tope) + ' por cada uno.' : 'A ese precio no alcanza para ese margen.'));
        }
      }
      U.vaciar(cont);
      cont.appendChild(h('section', { class: 'card pila' }, h('h2', { style: 'margin:0' }, 'Lo que le costaría'), h('div', { class: 'campos' }, usd.nodo, n.nodo, flete.nodo, tasa.nodo)));
      cont.appendChild(h('section', { class: 'card pila' }, h('h2', { style: 'margin:0' }, 'A cuánto venderlo'), cli.nodo, margen.nodo, venta.nodo, res));
      ponerCliente(null);
    }
    cargar();
    return cont;
  }

  // ================= LISTA DE PRECIOS =================
  var ORDEN_CAT = { iPhone: 1, iPad: 2, Mac: 3, Watch: 4, AirPods: 5, DJI: 6, Otro: 8, 'Sin categoría': 9 };
  function gigas(c) { var n = parseInt(c, 10) || 0; return /TB/i.test(c) ? n * 1024 : n; }

  /** Una fila por producto y condición, con sus colores. En lo de la carga inicial el color está en cada equipo y no en el producto: llega una fila por color, todas con el mismo precio. */
  function juntarColores(productos) {
    var juntos = {}, lista = [];
    productos.forEach(function (p) {
      var k = p.producto_id + '|' + p.procedencia, color = P.colorNorm(p.color), q = juntos[k];
      if (!q) { q = juntos[k] = Object.assign({}, p, { unidades: 0, colores: [] }); lista.push(q); }
      var c = q.colores.filter(function (x) { return x.color === color; })[0]; // "NEGRA" y "NEGRO" son el mismo
      if (c) c.n += p.unidades; else q.colores.push({ color: color, n: p.unidades });
      q.unidades += p.unidades;
    });
    return lista;
  }

  /** Agrupa los productos de la lista por modelo, capacidad y nuevo o usado; adentro van los colores. */
  function agruparLista(productos) {
    var g = {}, clases = {};
    juntarColores(productos).forEach(function (p) {
      var f = P.fichaModelo(p), nuevo = !p.procedencia || p.procedencia === 'nuevo', usado = f.usado || !nuevo;
      p.clase = U.procTxt(!nuevo ? p.procedencia : usado ? 'usado' : 'nuevo'); // Nuevo, Usado, Semi nuevo o Retoma
      p.comparte = clases[p.producto_id] = clases[p.producto_id] || []; // las clases que hay de ese producto: el precio fijo es uno solo para todas
      p.comparte.push(p.clase.toLowerCase());
      p.sinPrecio = p.precio === null || p.precio === undefined;
      p.bajo = !p.sinPrecio && p.minimo !== null && p.minimo !== undefined && p.precio < p.minimo;
      var nombre = (f.categoria === 'iPhone' && !/^iphone/i.test(f.nombre) ? 'iPhone ' : '') + f.nombre, k = [f.categoria, nombre, f.capacidad, usado].join('|');
      if (!g[k]) g[k] = { categoria: f.categoria, nombre: nombre, capacidad: f.capacidad, usado: usado, orden: f.orden, items: [], unidades: 0 };
      g[k].items.push(p); g[k].unidades += p.unidades;
    });
    var grupos = Object.keys(g).map(function (k) { return g[k]; });
    grupos.filter(function (x) { return x.usado; }).forEach(function (x) {
      // Un usado, un semi nuevo y una retoma del mismo color tienen precios distintos: se dice cuál es cuál.
      var varias = x.items.some(function (p) { return p.clase !== x.items[0].clase; });
      x.items.forEach(function (p) { p.cual = varias || p.clase !== 'Usado' ? p.clase : ''; });
    });
    return grupos.sort(function (a, b) {
      return (ORDEN_CAT[a.categoria] || 7) - (ORDEN_CAT[b.categoria] || 7) || b.orden - a.orden || a.nombre.localeCompare(b.nombre) || gigas(a.capacidad) - gigas(b.capacidad) || (a.usado ? 1 : 0) - (b.usado ? 1 : 0);
    });
  }

  S.listaPrecios = function (ctx) {
    var cliente = null, clienteId = ctx.params.cliente || '', reparacion = false, categoria = '', tipo = '', texto = '', revisar = ctx.admin && ctx.params.revisar === '1', editar = false, cambios = {}, limite = 50;
    var datos = null, grupos = [], renglones = {}, turno = 0;
    var root = U.vaciar(ctx.root);
    ctx.vigilarCambios(function () { return editar && Object.keys(cambios).length > 0; });

    // ----- filtros -----
    var titulo = P.titulo('Lista general', 'Lista_de_precios', exportar), notaMargen = h('p', { class: 'nota' });
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por categoría' });
    var campoCli = UI.campoTercero(ctx, { tipo: 'cliente', etiqueta: 'Para quién', crear: false, valor: clienteId, alElegir: function (c) {
      var id = c ? c.id : '', cambio = id !== clienteId;
      cliente = c; clienteId = id;
      if (cambio) { editar = false; cambios = {}; cargar(); } else if (datos) pintar();
    } });
    campoCli.input.placeholder = 'Lista general (o busque un cliente)';
    var buscar = UI.buscador('Buscar modelo o color', function (t) { texto = t; limite = 50; pintar(); });
    var segTipo = UI.segmento('Nuevos o usados', [{ id: '', texto: 'Todos' }, { id: 'nuevo', texto: 'Nuevos' }, { id: 'usado', texto: 'Usados' }], { valor: '', alCambiar: function (t) { tipo = t; limite = 50; pintar(); } });
    var conServicio = UI.casilla('Incluir los que están en servicio técnico', false, function (si) { reparacion = si; cargar(); });
    var compartir = h('button', { type: 'button', class: 'btn btn-pri', onClick: function () {
      // Se comparte lo que se está viendo: con "Usados" o algo escrito en el buscador (un modelo, un color), solo eso.
      var solo = tipo || texto || revisar ? [] : null;
      if (solo) visibles().forEach(function (g) { g.items.forEach(function (p) { p.colores.forEach(function (c) { solo.push([p.producto_id, p.procedencia || '', c.color].join('|')); }); }); });
      Docs.abrir(ctx, { tipo: 'lista', filtros: { cliente_id: clienteId, categoria: categoria, incluir_reparacion: reparacion, solo: solo } });
    } }, 'Compartir lista');
    var btnEditar = ctx.admin ? h('button', { type: 'button', class: 'btn', onClick: function () { quitarAviso(ctx); editar = true; pintar(); } }, 'Editar precios') : null;
    var botones = h('div', { class: 'prc-botones' }, compartir, btnEditar);
    root.appendChild(h('section', { class: 'card pila prc-filtros' }, titulo,
      h('div', { class: 'prc-busca' }, buscar.nodo, campoCli.nodo), h('div', { class: 'prc-linea' }, chips, segTipo.nodo, conServicio.nodo),
      h('div', { class: 'prc-linea' }, botones, notaMargen)));
    var zona = h('div', { class: 'familias' }), pie = h('div', { class: 'prc-pie' }), msgPie = h('div', { class: 'mensajes' });
    [zona, pie].forEach(function (n) { root.appendChild(n); });

    ctx.releer = function () { return editar ? null : Promise.all([cargar(true), campoCli.traer().then(null, function () { /* el mismo campo ofrece pedirla otra vez */ })]); }; // escribiendo precios no se toca nada
    /** sinBorrar === true: lo que se ve se queda hasta que llegue lo de ahora. */
    function cargar(sinBorrar) {
      var mio = ++turno;
      if (sinBorrar !== true || !datos) {
        datos = null; grupos = []; // los precios generales, o los de otro cliente, no se pueden volver a pintar bajo el nombre de este
        U.vaciar(pie);
        U.vaciar(zona).appendChild(h('div', { class: 'card vacio' }, 'Cargando…'));
      }
      return API.llamar('listaPrecios', { cliente_id: clienteId, incluir_reparacion: reparacion }).then(function (d) {
        if (mio !== turno) return;
        datos = d; grupos = agruparLista(d.productos); pintar();
      }, function (e) { if (mio === turno && !datos) U.vaciar(zona).appendChild(reintentar(e, cargar)); });
    }

    /** Lo que se ve con los filtros puestos: los mismos grupos, solo con los colores que pasan. */
    function visibles() {
      var partes = UI.norm(texto).split(' ').filter(Boolean);
      return grupos.map(function (g) {
        if ((categoria && g.categoria !== categoria) || (tipo && (tipo === 'usado') !== g.usado)) return null;
        var items = g.items.map(function (p) {
          var colores = revisar && !p.bajo && !p.sinPrecio ? [] : p.colores.filter(function (c) {
            var t = UI.norm([g.nombre, g.capacidad, p.producto, p.categoria, c.color, g.usado ? 'usado' : 'nuevo', p.clase].join(' '));
            return partes.every(function (x) { return t.indexOf(x) >= 0; });
          });
          return colores.length ? Object.assign({}, p, { colores: colores, unidades: colores.reduce(function (s, c) { return s + c.n; }, 0) }) : null;
        }).filter(Boolean);
        return items.length ? Object.assign({}, g, { items: items, unidades: items.reduce(function (s, p) { return s + p.unidades; }, 0) }) : null;
      }).filter(Boolean);
    }

    function pintarFiltros() {
      titulo.firstChild.textContent = clienteId ? 'Lista para ' + (cliente ? cliente.nombre : datos.cliente) : 'Lista general';
      var cuenta = {}, total = 0, malos = 0, usados = 0;
      grupos.forEach(function (g) { cuenta[g.categoria] = (cuenta[g.categoria] || 0) + g.unidades; total += g.unidades; if (g.usado) usados++; g.items.forEach(function (p) { if (p.bajo || p.sinPrecio) malos++; }); });
      U.vaciar(chips);
      function uno(texto2, n, puesto, clic, clave) { chips.appendChild(h('button', { type: 'button', class: 'chip', 'aria-pressed': puesto ? 'true' : 'false', 'data-categoria': clave, onClick: function () { clic(); limite = 50; pintar(); } }, texto2, h('span', { class: 'num' }, U.entero(n)))); }
      uno('Todas', total, !categoria && !revisar, function () { categoria = ''; revisar = false; }, 'todas');
      Object.keys(cuenta).sort(function (a, b) { return (ORDEN_CAT[a] || 7) - (ORDEN_CAT[b] || 7); }).forEach(function (c) { uno(c, cuenta[c], categoria === c, function () { categoria = categoria === c ? '' : c; }, c); });
      if (ctx.admin && (malos || revisar)) uno('Por revisar', malos, revisar, function () { revisar = !revisar; }, 'revisar');
      segTipo.nodo.hidden = !usados || usados === grupos.length;
      notaMargen.hidden = !ctx.admin;
      if (ctx.admin) {
        U.vaciar(notaMargen).appendChild(document.createTextNode((clienteId ? 'Con el margen de este cliente: ' : 'Con el margen de la lista general: ') + junto(UI.margenTxt(datos.margen_tipo, datos.margen_valor)) + (clienteId ? '. Aquí el precio fijo solo se usa en lo que no tiene costo. ' : '. ')));
        notaMargen.appendChild(botonEnlace('Cambiar márgenes', function () { ctx.ir('ventas', 'margenes', clienteId ? { c: clienteId } : { tab: 'general' }); }));
      }
      if (btnEditar) btnEditar.hidden = !!clienteId || !grupos.length;
      compartir.hidden = !grupos.length;
      // Mientras edita no se cambia de cliente (perdería lo escrito) ni se comparte (saldría con los precios de antes).
      campoCli.nodo.hidden = botones.hidden = editar;
    }

    function pintar() {
      if (!datos) return;
      pintarFiltros();
      var lista = visibles(), ver = lista.slice(0, limite), cat = null, rej = null;
      renglones = {};
      U.vaciar(zona);
      if (editar) zona.appendChild(U.aviso('info', 'Escriba el precio fijo de cada producto. Vacío = se calcula solo con el margen de la lista. El precio fijo no cambia aunque suba el dólar.'));
      if (!lista.length) {
        zona.appendChild(h('div', { class: 'card vacio' }, grupos.length ? 'Nada coincide con lo que buscó.' : 'No hay equipos disponibles para la lista. Cuando reciba equipos, aparecen aquí con su precio.'));
      }
      ver.forEach(function (g) {
        if (g.categoria !== cat) {
          cat = g.categoria;
          var n = lista.filter(function (x) { return x.categoria === cat; }).reduce(function (s, x) { return s + x.unidades; }, 0);
          rej = h('div', { class: 'prc-modelos' });
          zona.appendChild(h('section', { 'data-familia': cat }, h('h3', { class: 'familia-tit' }, cat, h('span', { class: 'familia-n' }, plural(n, 'unidad', 'unidades'))), rej));
        }
        rej.appendChild(tarjetaModelo(g));
      });
      if (lista.length > limite) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { limite += 50; pintar(); } }, 'Ver más (' + (lista.length - limite) + ')')));
      if (ctx.admin && lista.length && !editar) zona.appendChild(h('p', { class: 'nota' }, 'El precio sale de la unidad más costosa de cada producto. "Gana al menos" cuenta esa unidad y lo que valdría reponerla con la tasa de hoy (' + P.fmtTasa(datos.tasa) + ').'));
      pintarPie();
    }

    function tarjetaModelo(g) {
      var iguales = g.items.every(function (p) { return p.precio === g.items[0].precio; }), grande = iguales && !editar;
      var campos = [];
      var cuerpo = h('div', { class: 'prc-items' });
      // Lo mismo para todos los colores: se escribe una sola vez.
      if (editar && g.items.length > 1) {
        var todos = UI.campoDinero('', { etiquetaAria: 'Precio para todos los colores de ' + g.nombre + ' ' + g.capacidad, ejemplo: g.items.every(function (p) { return p.calculado === g.items[0].calculado; }) && g.items[0].calculado ? U.entero(g.items[0].calculado) : '', alCambiar: function (n) { campos.forEach(function (c) { c.fijar(n); }); } });
        cuerpo.appendChild(h('div', { class: 'prc-item prc-todos' }, h('div', { class: 'prc-item-fila' }, h('span', null, 'Todos los colores'), h('span', { class: 'prc-campo' }, todos.nodo))));
      }
      if (ctx.admin || !grande) g.items.forEach(function (p) { var r = renglon(p, grande, g); campos.push(r); cuerpo.appendChild(r.nodo); });
      else cuerpo.appendChild(h('div', { class: 'tm-colores' }, g.items.map(coloresTxt)));
      return h('article', { class: 'tm prc-modelo', 'data-modelo': g.nombre + ' ' + g.capacidad + (g.usado ? ' usado' : '') },
        h('div', { class: 'tm-cab' },
          h('div', null, h('div', { class: 'tm-nombre' }, g.nombre), h('div', { class: 'tm-chips' }, g.capacidad ? h('span', { class: 'tm-cap' }, g.capacidad.replace(/(\d)(GB|TB)/, '$1 $2')) : null, g.usado ? h('span', { class: 'tm-usado' }, 'Usado') : null)),
          h('div', { class: 'prc-unidades' }, plural(g.unidades, 'unidad', 'unidades'))),
        grande ? h('div', { class: 'prc-precio' + (g.items[0].sinPrecio ? ' prc-gris' : '') }, g.items[0].sinPrecio ? 'Sin precio' : U.cop(g.items[0].precio)) : null,
        grande && g.items[0].sinPrecio && !ctx.admin ? h('p', { class: 'nota' }, 'Pregúntele el precio al administrador.') : null,
        cuerpo);
    }

    /** "● Negro 2" (o varios, si el producto no tiene color propio) y, si hace falta para distinguirlo, "Semi nuevo". */
    function coloresTxt(p) {
      return h('span', { class: 'prc-colores' }, p.colores.map(function (c) { return h('span', { class: 'tm-color' }, P.puntoColor(c.color), c.color, h('b', null, ' ' + U.entero(c.n))); }), p.cual ? h('small', { class: 'prc-cual' }, p.cual) : null);
    }

    /** Un producto del modelo (casi siempre, un color). `conPrecioArriba`: el precio ya se muestra en grande para todo el modelo. */
    function renglon(p, conPrecioArriba, g) {
      var det = h('div', { class: 'nota' }), marcas = h('div', { class: 'prc-marcas' }), campo = null;
      function pendiente() { return Object.prototype.hasOwnProperty.call(cambios, p.producto_id); }
      function fijo() { return pendiente() ? cambios[p.producto_id] : p.precio_lista; }
      function pintarDetalle() {
        var precio = editar ? fijo() || p.calculado : p.precio, sin = precio === null || precio === undefined, conCosto = p.costo_ref !== null && p.costo_ref !== undefined;
        U.vaciar(marcas); U.vaciar(det);
        if (!ctx.admin) { if (sin && !conPrecioArriba) det.textContent = 'Pregúntele el precio al administrador.'; return; }
        if (sin) marcas.appendChild(chip('amarillo', '● Sin precio: falta el costo' + (editar ? '' : ' o un precio fijo')));
        else if (conCosto && precio < p.minimo) marcas.appendChild(chip('rojo', '● Bajo el mínimo (' + U.cop(p.minimo) + ')'));
        if (editar ? fijo() : p.origen_precio === 'fijo') marcas.appendChild(h('span', { class: 'sem info' }, 'Precio fijo'));
        // Sin costo no hay cómo aplicar el margen: en la lista de un cliente también sale el precio fijo, si lo hay.
        if (!editar && !sin && p.origen_precio === 'lista') marcas.appendChild(h('span', { class: 'sem gris largo' }, p.precio_lista ? 'Precio fijo: falta el costo' : 'Precio de la carga inicial'));
        if (editar && pendiente()) marcas.appendChild(h('span', { class: 'sem amarillo' }, 'Sin guardar'));
        if (p.comparte.length > 1 && (editar || p.origen_precio === 'fijo')) marcas.appendChild(chip(fijo() ? 'amarillo' : 'gris', '● El mismo precio fijo queda para ' + conY(p.comparte)));
        det.textContent = junto([editar && fijo() && p.calculado ? 'Calculado ' + U.cop(p.calculado) : '', p.costo_promedio ? 'Costo promedio ' + U.cop(p.costo_promedio) : 'No se conoce el costo',
          !sin && conCosto ? (precio >= p.costo_ref ? 'gana al menos ' + ganaTxt(precio, p.costo_ref) : 'puede perder ' + U.cop(p.costo_ref - precio)) : ''].filter(Boolean).join(' · '));
      }
      if (editar) {
        campo = UI.campoDinero('', { valor: fijo() || null, etiquetaAria: 'Precio fijo de ' + p.producto, ejemplo: p.calculado ? U.entero(p.calculado) : 'Sin precio', alCambiar: function (n) { anotar(n); } });
      }
      function anotar(n) {
        if ((n || null) === (p.precio_lista || null)) delete cambios[p.producto_id]; else cambios[p.producto_id] = n || null;
        renglones[p.producto_id].forEach(function (r) { if (r !== yo) r.poner(n); });
        pintarDetalle(); pintarPie();
      }
      pintarDetalle();
      var yo = {
        poner: function (n) { campo.poner(n); pintarDetalle(); },
        fijar: function (n) { campo.poner(n); anotar(n); },
        nodo: h('div', { class: 'prc-item', 'data-producto': p.producto_id },
          h('div', { class: 'prc-item-fila' },
            coloresTxt(p),
            campo ? h('span', { class: 'prc-campo' }, campo.nodo) : conPrecioArriba ? null : h('b', { class: 'prc-item-precio' }, p.sinPrecio ? 'Sin precio' : U.cop(p.precio))),
          det, marcas)
      };
      (renglones[p.producto_id] = renglones[p.producto_id] || []).push(yo);
      return yo;
    }

    var guardar = !ctx.admin ? null : UI.botonGuardar('Guardar precios', { accion: 'guardarPrecioLista', msg: msgPie,
      datos: function () {
        var ids = Object.keys(cambios);
        UI.falta(!ids.length, 'No ha cambiado ningún precio.');
        return { precios: ids.map(function (id) { return { producto_id: id, precio_lista: cambios[id] === null ? '' : cambios[id] }; }) };
      },
      alGuardar: function (d) {
        var n = Object.keys(cambios).length;
        cambios = {}; editar = false;
        cargar().then(function () { ctx.avisar('ok', 'Guardado: ' + plural((d && d.guardados) || n, 'precio cambiado', 'precios cambiados') + '. Ya puede compartir la lista.'); });
      } });
    function pintarPie() {
      if (!editar) { U.vaciar(pie); return; }
      var n = Object.keys(cambios).length, txt = n ? plural(n, 'precio cambiado', 'precios cambiados') : 'Todavía no ha cambiado precios';
      if (pie.firstChild) { pie.querySelector('.prc-cuantos').textContent = txt; return; }
      pie.appendChild(U.vaciar(msgPie));
      pie.appendChild(UI.barraTotal(h('b', { class: 'prc-cuantos', role: 'status' }, txt), h('div', { class: 'prc-botones' },
        h('button', { type: 'button', class: 'btn', onClick: function () { editar = false; cambios = {}; pintar(); } }, 'Cancelar'), guardar)));
    }

    function exportar() {
      if (!datos) throw new Error('espere a que termine de cargar.'); // saldría un Excel vacío
      var enc = ['Categoría', 'Modelo', 'Capacidad', 'Color', 'Nuevo o usado', 'Unidades', 'Precio'], filas = [];
      if (ctx.admin) enc = enc.concat(['De dónde sale el precio', 'Costo promedio', 'Costo de referencia', 'Precio mínimo', 'Gana al menos', 'Gana al menos %']);
      var ORIGEN = { fijo: 'Precio fijo', calculado: 'Costo + margen', lista: 'Carga inicial', sin_dato: 'Sin precio' };
      visibles().forEach(function (g) {
        g.items.forEach(function (p) {
          p.colores.forEach(function (c) {
            var f = [g.categoria, g.nombre, g.capacidad, c.color, p.clase, c.n, P.nv(p.precio)];
            if (ctx.admin) f = f.concat([ORIGEN[p.origen_precio] || '', P.nv(p.costo_promedio), P.nv(p.costo_ref), P.nv(p.minimo), P.nv(p.utilidad), P.nv(p.utilidad_pct)]);
            filas.push(f);
          });
        });
      });
      return [{ nombre: 'Lista de precios', encabezados: enc, filas: filas }];
    }

    return cargar();
  };

  // ================= MÁRGENES (administrador) =================
  var MODOS = [
    { id: 'avisar', texto: 'Avisar', nota: 'Se puede vender, pero primero hay que confirmar. También el asistente.' },
    { id: 'bloquear_asistente', texto: 'Bloquear al asistente', nota: 'El asistente no puede vender por debajo y cada intento le llega a usted como aviso. Usted sí puede, confirmando.' },
    { id: 'bloquear', texto: 'Bloquear a todos', nota: 'Nadie puede vender por debajo, ni usted. Para hacerlo tendría que cambiar esta regla.' }
  ];

  S.margenes = function (ctx) {
    P.cargando(ctx.root);
    return UI.leer('getMargenes').then(function (inicial) {
      var datos = inicial, cambios = {}, filtro = 'todos', texto = '', limite = 50, buscaH = '', limiteH = 50, tabs = null;
      if (ctx.params.c) { var pedido = datos.clientes.filter(function (c) { return c.id === ctx.params.c; })[0]; if (pedido) texto = pedido.nombre; }

      function guardado(d, mensaje) {
        // Si se cortó la red y se repitió el envío, el servidor confirma que ya quedó pero puede no traer los datos (historial muy largo): se vuelven a leer.
        if (!d) return UI.leer('getMargenes').then(function (x) { guardado(x, mensaje); }, function () { ctx.avisar('ok', mensaje + ' Vuelva a abrir esta pantalla para verlo.'); });
        datos = d; tabs.ver(tabs.actual(), true); ctx.avisar('ok', mensaje);
      }

      /** Reglas que quedaron mal escritas en la hoja: hasta corregirlas, los precios que dependen de ellas no se pueden calcular. */
      function avisoMal() {
        var mal = [datos.general.revisar && 'el margen general', datos.lista.revisar && 'el margen de la lista de precios', datos.proteccion.revisar && 'la ganancia mínima'].filter(Boolean);
        return !mal.length ? null : U.aviso('error', 'En la hoja de datos hay algo mal escrito: ' + conY(mal) + '. Hasta corregirlo hay precios que no se pueden calcular. Revíselo en "General y protección" y oprima "Guardar reglas".');
      }
      function conAviso(cont) { var a = avisoMal(); if (a) cont.appendChild(a); }

      // ----- clientes -----
      function propio(c) { return c.margen_tipo ? { tipo: c.margen_tipo, valor: c.margen_valor } : null; }
      function igual(a, b) { return !a || !b ? !a && !b : a.tipo === b.tipo && a.valor === b.valor; }
      function clientes(cont) {
        var zona = h('div'), pie = h('div', { class: 'prc-pie' }), msg = h('div', { class: 'mensajes' }), chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar clientes' });
        var bus = UI.buscador('Buscar cliente', function (t) { texto = t; limite = 50; pintar(); });
        bus.input.value = texto;
        var nota = UI.campoTexto('Nota para el historial (opcional)', { max: 200, ejemplo: 'Por qué cambió' });
        var guardar = UI.botonGuardar('Guardar cambios', { accion: 'guardarMargenes', msg: msg,
          datos: function () { return { nota: nota.valor(), clientes: Object.keys(cambios).map(function (id) { var m = cambios[id]; return { id: id, margen_tipo: m ? m.tipo : '', margen_valor: m ? m.valor : '' }; }) }; },
          alGuardar: function (d) { var n = Object.keys(cambios).length; cambios = {}; guardado(d, 'Guardado: ' + plural(n, 'cliente con margen nuevo', 'clientes con margen nuevo') + '. El cambio quedó en el historial.'); } });
        conAviso(cont);
        cont.appendChild(h('section', { class: 'card pila prc-filtros' }, P.titulo('Margen de cada cliente', 'Margenes_clientes', function () {
          return [{ nombre: 'Márgenes de clientes', encabezados: ['Cliente', 'Tipo de margen', 'Margen', 'De dónde sale', 'Equipo de ' + U.cop(EJEMPLO), 'Debe'], filas: filtrados().map(function (c) {
            var e = efectivo(c);
            return [c.nombre, e.tipo === 'cop' ? 'Pesos por equipo' : '% sobre el costo', e.valor, e.origen === 'cliente' ? 'Propio' : e.origen === 'socio' ? 'El de socio' : 'El general', P.nv(precioCon(EJEMPLO, e, datos.redondeo)), c.saldo || 0];
          }) }];
        }),
          h('p', { class: 'nota' }, 'Escriba el margen de cada cliente: en % sobre el costo o en pesos por equipo. Si lo deja vacío se usa el general (' + margenT(datos.general) + ').'), bus.nodo, chips));
        [zona, pie].forEach(function (n) { cont.appendChild(n); });

        /** Margen con el que queda el cliente, contando lo que se acaba de escribir. */
        function efectivo(c) {
          var m = Object.prototype.hasOwnProperty.call(cambios, c.id) ? cambios[c.id] : propio(c);
          if (m) return { tipo: m.tipo, valor: m.valor, origen: 'cliente' };
          return UI.norm(c.nivel_precio) === 'socio' && datos.socio ? { tipo: datos.socio.tipo, valor: datos.socio.valor, origen: 'socio' } : { tipo: datos.general.tipo, valor: datos.general.valor, origen: 'general' };
        }
        /** Los clientes que pasan el buscador y el filtro. */
        function filtrados() {
          var partes = UI.norm(texto).split(' ').filter(Boolean);
          return datos.clientes.filter(function (c) {
            if (filtro === 'propio' && !propio(c)) return false;
            if (filtro === 'general' && propio(c)) return false;
            if (filtro === 'revisar' && !c.revisar) return false;
            return partes.every(function (p) { return UI.norm(c.nombre).indexOf(p) >= 0; });
          });
        }
        function pintarPie() {
          var n = Object.keys(cambios).length;
          if (!n) { U.vaciar(pie); return; }
          var t = plural(n, 'cliente cambiado', 'clientes cambiados') + ' sin guardar';
          if (pie.firstChild) { pie.querySelector('.prc-cuantos').textContent = t; return; }
          pie.appendChild(U.vaciar(msg));
          pie.appendChild(UI.barraTotal(h('b', { class: 'prc-cuantos', role: 'status' }, t), h('div', { class: 'prc-nota' }, nota.nodo),
            h('div', { class: 'prc-botones' }, h('button', { type: 'button', class: 'btn', onClick: function () { cambios = {}; pintar(); } }, 'Descartar'), guardar)));
        }
        function pintar() {
          var conPropio = datos.clientes.filter(function (c) { return !!propio(c); }).length, total = datos.clientes.length, malos = datos.clientes.filter(function (c) { return c.revisar; }).length;
          U.vaciar(chips);
          [['todos', 'Todos', total], ['propio', 'Con margen propio', conPropio], ['general', 'Con el general', total - conPropio], ['revisar', 'Por revisar', malos]].forEach(function (x) {
            if (x[0] === 'revisar' && !malos) return;
            chips.appendChild(h('button', { type: 'button', class: 'chip', 'data-filtro': x[0], 'aria-pressed': filtro === x[0] ? 'true' : 'false', onClick: function () { filtro = x[0]; limite = 50; pintar(); } }, x[1], h('span', { class: 'num' }, U.entero(x[2]))));
          });
          var lista = filtrados();
          U.vaciar(zona).appendChild(h('div', { class: 'card tabla prc-clientes' }, P.tabla([
            { t: 'Cliente', prin: true, v: function (c) { return c.nodoNombre; } },
            { t: 'Margen propio', v: function (c) { return c.campo.nodo; }, cls: 'prc-celda-margen' },
            { t: 'Se le aplica', v: function (c) { return c.nodoAplica; } },
            { t: 'Equipo de ' + U.cop(EJEMPLO), v: function (c) { return c.nodoEjemplo; }, n: true },
            { t: 'Debe', v: function (c) { return c.saldo ? U.cop(c.saldo) : 'Nada'; }, n: true }
          ], lista.slice(0, limite).map(fila), { vacio: datos.clientes.length ? 'Ningún cliente coincide.' : 'Todavía no hay clientes. Créelos en Ventas › Clientes.' }),
          lista.length > limite ? h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { limite += 50; pintar(); } }, 'Ver más (' + (lista.length - limite) + ')')) : null));
          pintarPie();
        }
        /** Prepara los nodos de un cliente: al escribir solo cambian los suyos, sin repintar la tabla. */
        function fila(c) {
          var marca = h('span'), aplica = h('div', { class: 'prc-aplica' }), ejemplo = h('span'), ini = Object.prototype.hasOwnProperty.call(cambios, c.id) ? cambios[c.id] : propio(c);
          function pintarFila() {
            var e = efectivo(c), cambiado = Object.prototype.hasOwnProperty.call(cambios, c.id);
            U.vaciar(marca); U.vaciar(aplica);
            if (cambiado) marca.appendChild(h('span', { class: 'sem amarillo' }, 'Sin guardar'));
            else if (c.revisar) marca.appendChild(chip('rojo', '● El margen está mal escrito en la hoja: escríbalo de nuevo'));
            aplica.appendChild(h('span', null, margenT(e) + (e.origen === 'general' ? ' (el general)' : e.origen === 'socio' ? ' (el de socio)' : '')));
            if (bajoProteccion(e, datos.proteccion)) aplica.appendChild(chip('amarillo', '● Menos que ' + minimaTxt(e, datos.proteccion)));
            var p = precioCon(EJEMPLO, e, datos.redondeo);
            ejemplo.textContent = p ? U.cop(p) : 'Cero o menos';
          }
          var campo = UI.campoMargen('Margen de ' + c.nombre, { tipo: ini ? ini.tipo : 'pct', valor: ini ? ini.valor : null, alCambiar: function (m) {
            if (igual(m, propio(c)) && !c.revisar) delete cambios[c.id]; else cambios[c.id] = m;
            vacioTxt(); pintarFila(); pintarPie();
          } });
          function vacioTxt() { campo.nodo.querySelector('input').placeholder = 'General'; } // al pasar de % a $ el campo es otro
          vacioTxt(); pintarFila();
          return { nodoNombre: h('div', { class: 'prc-nombre', 'data-cliente': c.id }, c.nombre, ' ', marca), campo: campo, nodoAplica: aplica, nodoEjemplo: ejemplo, saldo: c.saldo };
        }
        pintar();
      }

      // ----- general y protección -----
      var reglas = null; // lo escrito y sin guardar: sigue ahí aunque pase a otra pestaña
      function general(cont) {
        var ini = reglas || { general: datos.general, lista: datos.lista, proteccion: datos.proteccion, modo: datos.proteccion.modo, redondeo: datos.redondeo };
        function campo(etiqueta, m, nota) { return UI.campoMargen(etiqueta, { tipo: m ? m.tipo : 'pct', valor: m ? m.valor : null, nota: nota, alCambiar: ejemplo }); }
        var gen = campo('Margen general', ini.general, 'Para los clientes que no tienen uno propio.');
        var lis = campo('Margen de la lista de precios', ini.lista, 'Para la lista general, la que se comparte sin escoger cliente.');
        var min = campo('Ganancia mínima protegida', ini.proteccion, 'Con 0 solo se protege el costo. El costo es lo que pagó o lo que valdría reponerlo hoy, lo que sea mayor.');
        var pasos = [1000, 5000, 10000, 20000, 50000, 100000];
        if (pasos.indexOf(datos.redondeo) < 0) pasos.push(datos.redondeo);
        var red = UI.campoLista('Redondear hacia arriba a', pasos.sort(function (a, b) { return a - b; }).map(function (n) { return { id: String(n), texto: n > 1 ? U.cop(n) : 'Sin redondear' }; }), { valor: String(ini.redondeo), alCambiar: ejemplo });
        var costo = UI.campoDinero('Pruebe con un equipo que cuesta', { valor: EJEMPLO, alCambiar: ejemplo });
        var modo = ini.modo, res = h('div', { class: 'pila', role: 'status' }), msg = h('div', { class: 'mensajes' });
        var marca = h('div', { class: 'prc-linea', hidden: true }, h('span', { class: 'sem amarillo' }, 'Cambios sin guardar'), botonEnlace('Descartar', function () { reglas = null; tabs.ver('general', true); }));
        function escrito() { return { general: gen.valor(), lista: lis.valor(), proteccion: min.valor(), modo: modo, redondeo: Number(red.valor()) }; }
        function cambio(r) { return !igual(r.general, datos.general) || !igual(r.lista, datos.lista) || !igual(r.proteccion, datos.proteccion) || r.modo !== datos.proteccion.modo || r.redondeo !== datos.redondeo; }
        var modos = h('fieldset', { class: 'prc-modos' }, h('legend', null, 'Si un precio queda por debajo de ese mínimo'), MODOS.map(function (x) {
          return h('label', { class: 'prc-modo' }, h('input', { type: 'radio', name: 'prc-modo', value: x.id, checked: x.id === modo, onChange: function () { modo = x.id; ejemplo(); } }), h('span', null, h('b', null, x.texto), h('small', null, x.nota)));
        }));
        function ejemplo() {
          var r = escrito(), c = costo.valor(), g = r.general, l = r.lista, p = r.proteccion, paso = r.redondeo || 10000;
          reglas = cambio(r) ? r : null;
          marca.hidden = !reglas;
          U.vaciar(res);
          if (!c || !g || !p) { res.appendChild(h('p', { class: 'nota' }, 'Escriba el costo, el margen general y la ganancia mínima para ver el ejemplo.')); return; }
          var sug = precioCon(c, g, paso), minimo = Math.round(p.tipo === 'cop' ? c + p.valor : c * (1 + p.valor / 100)), enLista = l ? precioCon(c, l, paso) : null;
          if (!sug) { res.appendChild(U.aviso('adv', 'Con ese margen general, un equipo que cuesta ' + U.cop(c) + ' daría un precio de cero o menos.')); return; }
          res.appendChild(h('p', { class: 'prc-ejemplo' }, 'Un equipo que cuesta ', h('b', null, U.cop(c)), ' se sugiere a ', h('b', null, U.cop(sug)), modo === 'avisar' ? ' y pide confirmar si se vende por menos de ' : ' y no se deja vender por menos de ', h('b', null, U.cop(minimo)), '.',
            enLista && enLista !== sug ? ' En la lista general sale a ' + U.cop(enLista) + '.' : ''));
          if (modo === 'bloquear_asistente') res.appendChild(h('p', { class: 'nota' }, 'El asistente no puede bajar de ahí; usted puede, confirmando.'));
          if (sug < minimo) res.appendChild(U.aviso('adv', 'Ojo: con este margen el precio sugerido queda por debajo del mínimo. Suba el margen general o baje la ganancia mínima.'));
          else if (enLista && enLista < minimo) res.appendChild(U.aviso('adv', 'Ojo: en la lista general el precio queda por debajo del mínimo. Suba el margen de la lista o baje la ganancia mínima.'));
          var cortos = datos.clientes.filter(function (x) { return bajoProteccion(propio(x), p); });
          if (cortos.length) res.appendChild(U.aviso('adv', (cortos.length === 1 ? 'Este cliente tiene' : 'Estos clientes tienen') + ' un margen menor que la ganancia mínima' + (cortos.some(function (x) { return propio(x).tipo !== p.tipo; }) ? ' (en un equipo de ' + U.cop(EJEMPLO) + ')' : '') + ', así que su precio sugerido queda por debajo: ' + cortos.slice(0, 6).map(function (x) { return x.nombre; }).join(', ') + (cortos.length > 6 ? ' y ' + (cortos.length - 6) + ' más' : '') + '.'));
        }
        var guardar = UI.botonGuardar('Guardar reglas', { accion: 'guardarMargenes', msg: msg,
          datos: function () {
            var r = escrito(), p = r.proteccion;
            UI.falta(!r.general, 'Escriba el margen general.'); UI.falta(!r.lista, 'Escriba el margen de la lista de precios.');
            UI.falta(!p, 'Escriba la ganancia mínima. Si solo quiere proteger el costo, ponga 0.'); UI.falta(p.valor < 0, 'La ganancia mínima no puede ser negativa.');
            UI.falta(!cambio(r) && !avisoMal(), 'No ha cambiado nada.');
            return { general: r.general, lista: r.lista, proteccion: { tipo: p.tipo, valor: p.valor, modo: r.modo }, redondeo: r.redondeo };
          },
          alGuardar: function (d) { reglas = null; guardado(d, 'Guardado. Los precios sugeridos y la lista ya usan estas reglas.'); } });
        conAviso(cont);
        cont.appendChild(h('div', { class: 'prc-dos' },
          h('div', { class: 'pila', style: 'gap:16px' }, UI.tarjeta('Márgenes', gen.nodo, lis.nodo, red.nodo), UI.tarjeta('Protección de la ganancia', min.nodo, modos)),
          h('section', { class: 'card pila prc-pegada' }, h('h2', { style: 'margin:0' }, 'Cómo queda'), costo.nodo, res, msg, marca, h('div', { class: 'prc-botones' }, guardar))));
        ejemplo();
      }

      // ----- historial -----
      /** Valores de un cambio en palabras: [antes, ahora, nota]. */
      function cambioTxt(x) {
        if (/^Redondeo/.test(x.regla)) return [U.cop(x.anterior_valor), U.cop(x.valor), x.nota];
        var m = x.regla && !x.tipo ? String(x.nota).match(/^antes (.+?), ahora (.+?)(?:\. (.*))?$/) : null; // qué hacer si queda por debajo
        if (m) return [m[1].charAt(0).toUpperCase() + m[1].slice(1), m[2].charAt(0).toUpperCase() + m[2].slice(1), m[3] || ''];
        var sin = x.regla ? '—' : 'El general';
        return [x.anterior_tipo ? UI.margenTxt(x.anterior_tipo, x.anterior_valor) : sin, x.tipo ? UI.margenTxt(x.tipo, x.valor) : sin, x.nota];
      }
      function deQuien(x) { return x.regla || (x.venta_id ? 'Factura ' + (x.venta_numero || 'sin número') + (x.tercero ? ' · ' + x.tercero : '') : x.tercero || 'Cliente'); }
      function filtrados() {
        var partes = UI.norm(buscaH).split(' ').filter(Boolean);
        return datos.historial.filter(function (x) { var t = UI.norm([deQuien(x), x.usuario, x.nota, U.fecha(x.fecha)].join(' ')); return partes.every(function (p) { return t.indexOf(p) >= 0; }); });
      }
      function historial(cont) {
        var zona = h('div');
        var bus = UI.buscador('Buscar cliente, factura o persona', function (t) { buscaH = t; limiteH = 50; pintar(); });
        bus.input.value = buscaH;
        function pintar() {
          var l = filtrados();
          U.vaciar(zona).appendChild(h('div', { class: 'card tabla' }, P.tabla([
            { t: 'De quién', prin: true, v: function (x) { return x.venta_id && window.Facturas ? botonEnlace(deQuien(x), function () { Facturas.abrir(ctx, x.venta_id); }) : deQuien(x); } },
            { t: 'Fecha', v: function (x) { return U.fecha(x.fecha); } },
            { t: 'Antes', v: function (x) { return cambioTxt(x)[0]; } },
            { t: 'Ahora', v: function (x) { return h('b', null, cambioTxt(x)[1]); } },
            { t: 'Quién', v: function (x) { return x.usuario; } },
            { t: 'Nota', v: function (x) { return cambioTxt(x)[2]; } }
          ], l.slice(0, limiteH), { vacio: datos.historial.length ? 'Nada coincide.' : 'Todavía no hay cambios. Cuando cambie un margen, aquí queda de cuánto a cuánto y quién lo hizo.' }),
          l.length > limiteH ? h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { limiteH += 50; pintar(); } }, 'Ver más (' + (l.length - limiteH) + ')')) : null));
        }
        cont.appendChild(h('section', { class: 'card pila prc-filtros' }, P.titulo('Cambios de márgenes', 'Historial_margenes', function () {
          return [{ nombre: 'Historial de márgenes', encabezados: ['Fecha', 'De quién', 'Antes', 'Ahora', 'Quién', 'Nota'], filas: filtrados().map(function (x) { var c = cambioTxt(x); return [x.fecha, deQuien(x), c[0], c[1], x.usuario, c[2]]; }) }];
        }), bus.nodo));
        cont.appendChild(zona);
        if (datos.historial.length >= 300) cont.appendChild(h('p', { class: 'nota' }, 'Se muestran los 300 cambios más nuevos. Los anteriores siguen en la hoja de datos.'));
        pintar();
      }

      tabs = UI.pestanas([{ id: 'clientes', texto: 'Clientes', pintar: clientes }, { id: 'general', texto: 'General y protección', pintar: general }, { id: 'historial', texto: 'Historial', pintar: historial }],
        { actual: ctx.params.tab, alCambiar: function (t) { quitarAviso(ctx); ctx.ir(ctx.sec, ctx.op, { tab: t }, true); } });
      U.vaciar(ctx.root).appendChild(tabs.nodo);
      ctx.vigilarCambios(function () { return Object.keys(cambios).length > 0 || !!reglas; }); // la app pregunta antes de salir
    }, function (e) { P.fallo(ctx, e); });
  };
})();
