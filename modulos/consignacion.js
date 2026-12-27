/* JOTA · consignación: lo que está en la calle, entregar equipos y el historial (Cartera › Consignación).
 * El equipo sigue siendo de JOTA hasta que se registre "vendió". El precio se fija al entregar. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui;
  var ESTADO = { en_consignacion: 'En la calle', vendida: 'Vendido', devuelta: 'Devuelto' };
  var ORDEN = { rojo: 0, amarillo: 1, verde: 2 };
  var TANDA = 50;

  // ---------- textos ----------
  function cuantos(n) { return U.entero(n) + (n === 1 ? ' equipo' : ' equipos'); }
  function sumar(l, k) { return l.reduce(function (s, x) { return s + U.num(x[k]); }, 0); }
  function sinFecha(d) { return d === null || d === undefined; }
  function hace(d) { return sinFecha(d) ? 'sin fecha' : d === 0 ? 'hoy' : d === 1 ? 'hace 1 día' : 'hace ' + d + ' días'; }
  /** Lo que venía de antes de la app puede no tener precio pactado: se dice, en vez de mostrar $ 0. */
  function precioTxt(x) { return x.precio_pactado ? U.cop(x.precio_pactado) : 'Sin precio'; }
  function nombreDe(x) { return x.producto + ' (' + x.imei + ')'; }
  function detalleDe(x) { return [x.imei, !x.procedencia || x.procedencia === 'nuevo' ? '' : U.procTxt(x.procedencia) + (x.bateria_pct ? ' ' + x.bateria_pct + ' %' : '')].filter(Boolean).join(' · '); }
  /** Semáforo con texto: "● Rojo · 5 días". */
  function semaforo(x) {
    var d = x.dias, nombre = sinFecha(d) ? 'Sin fecha' : { rojo: 'Rojo', amarillo: 'Amarillo', verde: 'Al día' }[x.semaforo] || '';
    return U.sem(x.semaforo, '● ' + nombre + (sinFecha(d) ? '' : ' · ' + (d === 0 ? 'hoy' : d === 1 ? '1 día' : d + ' días')));
  }
  function estadoTxt(x) {
    var regreso = x.estado === 'devuelta' && x.venta_numero;
    return (ESTADO[x.estado] || x.estado) + (!regreso ? '' : x.venta_estado === 'anulada' ? ' (factura ' + x.venta_numero + ' anulada)' : ' (se vendió en la factura ' + x.venta_numero + ' y regresó)');
  }
  function chipEstado(x) { return U.sem({ en_consignacion: 'info', vendida: 'verde' }[x.estado] || 'gris', '● ' + (ESTADO[x.estado] || x.estado)); }

  // ---------- piezas ----------
  function espacio(cont) { var z = h('div', { class: 'pila cs' }, h('div', { class: 'card vacio' }, 'Cargando…')); cont.appendChild(z); return z; }
  function fallo(zona, e, otraVez) {
    U.vaciar(zona).appendChild(h('div', { class: 'card pila', 'data-fallo': '1' }, U.aviso('error', (e && e.message) || 'Ocurrió un error.'), h('div', null, h('button', { type: 'button', class: 'btn', onClick: otraVez }, 'Intentar de nuevo'))));
  }
  /** Ventana de "quedó guardado" con los siguientes pasos a un toque. pasos: [{texto, id, clase, clic}]; o: lo de U.modal, si no es de algo recién guardado */
  function quedo(titulo, cuerpo, pasos, o) {
    var v = U.modal(titulo, o || { propia: true });
    v.dlg.classList.add('cs-quedo');
    cuerpo.forEach(function (n) { if (n) v.cuerpo.appendChild(n); });
    pasos.filter(Boolean).forEach(function (p) { v.pie.appendChild(h('button', { type: 'button', class: 'btn ' + (p.clase || ''), 'data-paso': p.id, onClick: function () { v.cerrar(); if (p.clic) p.clic(); } }, p.texto)); });
    return v;
  }
  /** Quita el mensaje de error apenas la persona cambia algo: si no, sigue diciendo que falta lo que ya puso. */
  function quitarErrores(nodo) { Array.prototype.forEach.call(nodo.querySelectorAll('.aviso.error'), function (e) { e.parentNode.removeChild(e); }); }
  /** Ventana con formulario. El mensaje de error va junto al botón de guardar, que siempre está a la vista: al final de una ventana larga nadie lo vería. */
  function ventana(o) {
    var v = UI.formulario(o);
    v.dlg.classList.add('cs-dlg');
    v.pie.insertBefore(v.mensajes, v.pie.firstChild);
    ['input', 'change'].forEach(function (ev) { v.cuerpo.addEventListener(ev, function () { quitarErrores(v.mensajes); }); });
    return v;
  }
  /** Lista corta de equipos para una ventana. */
  function listaCorta(items, precio) {
    return h('ul', { class: 'cs-corta' }, items.map(function (x) { return h('li', null, h('span', null, h('b', null, x.producto), h('small', null, detalleDe(x))), precio ? h('span', { class: 'cs-num' }, U.cop(precio(x))) : null); }));
  }
  function chips(opciones, actual, alElegir, etiqueta) {
    return h('div', { class: 'chips', role: 'group', 'aria-label': etiqueta }, opciones.map(function (o) {
      return h('button', { type: 'button', class: 'chip', 'data-chip': o.id || 'todos', 'aria-pressed': o.id === actual ? 'true' : 'false', onClick: function () { alElegir(o.id); } }, o.punto ? h('span', { class: 'cs-punto ' + o.punto, 'aria-hidden': 'true' }, '●') : null, o.texto, h('span', { class: 'num' }, U.entero(o.n)));
    }));
  }
  function contiene(x, texto) {
    var t = UI.norm([x.cliente, x.producto, x.lote, x.nota, x.venta_numero].join(' ')), cod = [x.imei, x.imei2, x.serie].join(' ').toLowerCase();
    return UI.norm(texto).split(' ').filter(Boolean).every(function (p) { return t.indexOf(p) >= 0 || ((!/^\d+$/.test(p) || p.length >= 4) && cod.indexOf(p) >= 0); });
  }
  /** margen: el que el administrador escribió para toda la entrega; base: el que le toca al cliente; tocado: ya cambió la casilla del margen (no se le vuelve a llenar); empezada: la persona ya cambió algo, y desde ahí se guarda el borrador. */
  function entregaVacia() { return { cliente: '', quien: '', items: [], fecha: '', nota: '', recibe: '', pedidos: [], margen: null, base: null, tocado: false, empezada: false, redondeo: 10000 }; }
  var BORRADOR = 'entrega_borrador'; // sessionStorage, con el prefijo jota_ que pone U.store

  Pantallas.S.consignacion = function (ctx) {
    var pest = null;
    var m = {
      ctx: ctx, calle: { sem: '', texto: '', sel: {}, ver: TANDA }, entrega: entregaVacia(), historial: { estado: '', texto: '', cliente: '', ver: TANDA },
      /** Lo que está en la calle: se pide al abrir, otra vez después de cada guardado y, si lleva rato aquí, al volver a esta pestaña: se factura el precio que se ve. */
      abiertas: function () { return API.llamar('historialConsignaciones', { estado: 'en_consignacion' }, { sirve: Math.min(300000, UI.deLaVisita()) }); },
      /** false si, mientras se guardaba, la persona ya pasó a otra pantalla. */
      abierta: function () { return ctx.root.isConnected; },
      /** Abre (o vuelve a pintar) una pestaña y deja la dirección al día. */
      ver: function (id) { if (!m.abierta()) { ctx.ir('cartera', 'consignacion', { tab: id }); return; } url(id); pest.ver(id, true); },
      /** Trae los datos otra vez y pone al día la pestaña abierta en su sitio: quien va por la mitad de la lista, o está escribiendo, no pierde nada. */
      refrescar: function () { if (!m.abierta()) return null; if (m.repintar) return m.repintar(); pest.ver(pest.actual(), true); return m.espera; },
      repintar: null, espera: null, // los pone cada pestaña: cómo se pone al día, y la promesa de cuando termina de abrir
      entregarEstos: function (ids, cliente) {
        if (!m.abierta()) { ctx.ir('cartera', 'consignacion', { tab: 'entregar', t: cliente, equipos: ids.join(',') }); return; }
        m.entrega = entregaVacia(); m.entrega.pedidos = ids; m.entrega.cliente = cliente || ''; m.ver('entregar');
      }
    };
    ctx.releer = m.refrescar;
    function url(id) { ctx.ir('cartera', 'consignacion', { tab: id === 'calle' ? '' : id }, true); }
    if (ctx.params.tab === 'entregar') { m.entrega.cliente = ctx.params.t || ''; m.entrega.pedidos = String(ctx.params.equipos || '').split(',').filter(Boolean); }
    else if (ctx.params.tab === 'historial') m.historial.cliente = ctx.params.t || '';
    else m.calle.cliente = ctx.params.t || '';
    U.vaciar(ctx.root);
    pest = UI.pestanas([
      { id: 'calle', texto: 'En la calle', pintar: function (c) { m.repintar = null; enLaCalle(m, c); } },
      { id: 'entregar', texto: 'Entregar', pintar: function (c) { m.repintar = null; entregar(m, c); } },
      { id: 'historial', texto: 'Historial', pintar: function (c) { m.repintar = null; historial(m, c); } }
    ], { actual: ctx.params.tab, alCambiar: url });
    ctx.root.appendChild(pest.nodo);
    return m.espera;
  };

  // =====================================================================================================
  // En la calle
  // =====================================================================================================

  /** Agrupa por cliente (el más atrasado primero) y dentro de cada uno por entrega (la más vieja primero). */
  function porCliente(lista) {
    var g = {}, orden = [];
    function peor(a, b) { return (ORDEN[a.semaforo] - ORDEN[b.semaforo]) || (U.num(b.dias) - U.num(a.dias)); }
    lista.slice().sort(peor).forEach(function (x) {
      var c = g[x.cliente_id];
      if (!c) { c = g[x.cliente_id] = { id: x.cliente_id, nombre: x.cliente, telefono: x.telefono, peor: x, items: [], entregas: [], por: {} }; orden.push(c); }
      var k = x.lote || 'f' + x.fecha_entrega;
      if (!c.por[k]) { c.por[k] = { lote: x.lote, fecha: x.fecha_entrega, muestra: x, items: [] }; c.entregas.push(c.por[k]); }
      c.por[k].items.push(x); c.items.push(x);
    });
    return orden;
  }

  /** [{clave, items}] en el orden en que van apareciendo. */
  function juntar(lista, clave) {
    var g = {}, orden = [];
    lista.forEach(function (x) { var k = clave(x); if (!g['k' + k]) orden.push(g['k' + k] = { clave: k, items: [] }); g['k' + k].items.push(x); });
    return orden;
  }

  /**
   * Mensaje listo para WhatsApp: qué tiene, desde cuándo y cuánto falta.
   * Con muchos equipos la lista va resumida por producto: si el enlace es demasiado largo, WhatsApp no lo abre.
   */
  function mensajeCobro(c) {
    var valor = sumar(c.items, 'precio_pactado'), ab = sumar(c.items, 'abonado');
    function desde(x) { return x.fecha_entrega ? 'Desde el ' + U.fecha(x.fecha_entrega) + ' (' + hace(x.dias) + ')' : 'Desde hace varios días'; }
    function con(lista) {
      return 'Hola, ' + c.nombre + '. Estos son los equipos que tiene en consignación:\n\n' + lista +
        '\n\n*Total: ' + cuantos(c.items.length) + (c.items.every(function (x) { return x.precio_pactado; }) ? ' por ' + U.cop(valor) : '') + '*' + (ab ? '\nYa abonó ' + U.cop(ab) + ', faltan ' + U.cop(sumar(c.items, 'saldo')) + '.' : '') +
        '\n\n¿Cuáles ya vendió, para hacer la cuenta? Los que no, ¿cuándo podemos recogerlos? Gracias.';
    }
    function resumida(conImei) {
      return juntar(c.items, desde).map(function (dia) {
        return dia.clave + ':\n' + juntar(dia.items, function (x) { return x.producto; }).map(function (p) {
          return '• ' + p.items.length + ' ' + p.clave + (conImei ? ' (' + (p.items.length === 1 ? 'termina' : 'terminan') + ' en ' + p.items.map(function (x) { return String(x.imei).slice(-4); }).join(', ') + ')' : '');
        }).join('\n');
      }).join('\n\n');
    }
    var intentos = [
      function () { return c.items.map(function (x, i) { return (i + 1) + '. ' + x.producto + '\n   ' + (/^\d{15}$/.test(x.imei) ? 'IMEI ' : 'Serie ') + x.imei + '\n   ' + desde(x) + (x.precio_pactado ? ' · ' + U.cop(x.precio_pactado) : ''); }).join('\n'); },
      function () { return resumida(true); }, function () { return resumida(false); }
    ], texto = '';
    intentos.some(function (f) { texto = con(f()); return encodeURIComponent(texto).length <= 5000; });
    return texto;
  }

  function enLaCalle(m, cont) {
    var ctx = m.ctx, st = m.calle, zona = espacio(cont), poner = null; // poner: la lista nueva donde ya está todo armado, sin rehacer el buscador
    m.espera = cargar();
    m.repintar = cargar;

    function cargar() {
      zona.setAttribute('aria-busy', 'true');
      return Promise.all([m.abiertas(), P.bodegas()]).then(function (r) { var l = r[0] || []; if (!poner || !l.length) armar(l, r[1] || []); else poner(l, r[1] || []); return true; }, function (e) {
        if (poner && U.deAntes()) return; // sigue a la vista lo de antes, y arriba ya lo dice
        poner = null; fallo(zona, e, cargar);
      }).then(function (bien) { zona.removeAttribute('aria-busy'); return bien; });
    }

    function armar(lista, bodegas) {
      var cajas = {};
      soltarLosQueNoEstan();
      var suyo = st.cliente && lista.filter(function (x) { return x.cliente_id === st.cliente; })[0], sinNada = st.cliente && !suyo;
      if (suyo) st.texto = suyo.cliente;
      st.cliente = ''; poner = null;
      U.vaciar(zona);
      if (!lista.length) {
        zona.appendChild(h('section', { class: 'card vacio' }, h('p', null, 'No hay equipos en consignación. Cuando le deje equipos a un cliente para vender, aparecen aquí con sus días.'),
          h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { m.ver('entregar'); } }, 'Entregar equipos')));
        return;
      }
      var zKpis = zona.appendChild(h('div', { class: 'kpis cs-kpis' })), zChips = h('div'), zMsg = h('div', { class: 'mensajes', 'aria-live': 'polite' }), zLista = h('div', { class: 'cs-clientes' }), zMas = h('div', { class: 'mas' });
      var busca = UI.buscador('Buscar cliente, modelo o IMEI', function (t) {
        var l = UI.codigosPegados(t);
        if (l && l.length > 1 && l.every(function (x) { return /^\d{15}$/.test(x); })) { marcarPegados(t); return; } // el teclado del celular pega sin avisar
        st.texto = t; st.ver = TANDA; pintar();
      });
      busca.input.value = st.texto;
      busca.input.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (marcarPegados(busca.input.value)) return;
        var c = UI.codigo(busca.input.value);
        if (marcarCodigo(c)) return;
        if (/^\d{12,}$/.test(c)) noEsta(c, U.deAntes());
        st.texto = busca.input.value.trim(); st.ver = TANDA; pintar();
        if (!visibles().length) busca.input.select(); // el siguiente que lea el lector lo reemplaza
      });
      busca.input.addEventListener('paste', function (e) { if (marcarPegados(e.clipboardData && e.clipboardData.getData('text'))) e.preventDefault(); });
      function noEsta(c, deAntes) { U.pitido(true); U.vaciar(zMsg).appendChild(U.aviso('adv', 'El equipo ' + UI.codigo(c) + ' no está en consignación.' + (deAntes ? P.DE_ANTES : ''))); }
      var cam = h('button', { type: 'button', class: 'btn', 'aria-label': 'Escanear un equipo para marcarlo', onClick: function () {
        var deAntes = U.deAntes(); // con la cámara abierta la pantalla no se pone al día sola
        if (deAntes) ctx.releer().then(function (bien) { if (bien) deAntes = ''; });
        UI.escanear({ equipo: deCodigo, escribir: function () { busca.input.focus(); }, alLeer: function (c) {
          var si = marcarCodigo(c);
          if (!si) noEsta(c, deAntes);
          var dicho = Array.prototype.map.call(zMsg.children, function (n) { return n.textContent; }); // dos, si era de otro cliente y se desmarcó lo anterior
          return { tipo: si && dicho.length < 2 ? 'ok' : 'adv', texto: dicho.join(' '), van: marcados().length };
        } });
      } }, 'Cámara');
      var excel = P.btnExportar('consignacion', function () { return [hojaAbiertas(visibles())]; });
      excel.textContent = '⬇ Excel'; excel.setAttribute('aria-label', 'Exportar a Excel');
      zona.appendChild(h('div', { class: 'pila' }, zChips, h('div', { class: 'con-boton cs-buscar' }, busca.nodo, cam, excel), zMsg));
      zona.appendChild(zLista);
      zona.appendChild(zMas);
      var txtBarra = h('div', { class: 'cs-barra-txt' }), bVendio = h('button', { type: 'button', class: 'btn btn-pri', 'data-accion': 'vendio', onClick: function () { vendio(m, marcados(), hecho); } }, 'Vendió');
      var barra = h('div', { class: 'barra-total cs-barra oculto' }, txtBarra, h('div', { class: 'cs-barra-bot' },
        h('button', { type: 'button', class: 'btn', 'data-accion': 'desmarcar', onClick: function () { st.sel = {}; pintarMarcas(); } }, 'Desmarcar'),
        h('button', { type: 'button', class: 'btn', 'data-accion': 'devolvio', onClick: function () { devolvio(m, marcados(), bodegas.filter(function (b) { return !P.esConsig(b); }), hecho); } }, 'Devolvió'), bVendio));
      zona.appendChild(h('div', { class: 'barra-tras-pie' }, barra));
      pintar();
      if (sinNada) zMsg.appendChild(U.aviso('info', 'Ese cliente no tiene equipos en la calle en este momento.'));
      poner = function (l, b) {
        var antes = marcados();
        lista = l; bodegas = b; soltarLosQueNoEstan(); pintar();
        P.desmarcados(ctx, barra, antes.filter(function (x) { return !st.sel[x.id]; }), 'en la calle');
      };

      function soltarLosQueNoEstan() { var hay = {}; lista.forEach(function (x) { hay[x.id] = 1; }); Object.keys(st.sel).forEach(function (id) { if (!hay[id]) delete st.sel[id]; }); }
      /** Lo que se acaba de registrar sale de la lista de una vez; lo demás llega enseguida con la lista nueva del servidor. */
      function hecho() { lista = lista.filter(function (x) { return !st.sel[x.id]; }); st.sel = {}; U.vaciar(zMsg); pintar(); m.refrescar(); }
      function marcados() { return lista.filter(function (x) { return st.sel[x.id]; }); }
      function visibles() { return lista.filter(function (x) { return (!st.sem || x.semaforo === st.sem) && (!st.texto || contiene(x, st.texto)); }); }

      /** Marca o desmarca. Se registra un cliente a la vez: al tocar otro, lo marcado del anterior se suelta y se avisa. */
      function marcar(items, si) {
        U.vaciar(zMsg);
        var antes = marcados()[0];
        if (si && antes && antes.cliente_id !== items[0].cliente_id) { st.sel = {}; zMsg.appendChild(U.aviso('info', 'Se registra un cliente a la vez: se desmarcó lo de ' + antes.cliente + '.')); }
        items.forEach(function (x) { if (si) st.sel[x.id] = true; else delete st.sel[x.id]; });
        pintarMarcas();
      }
      function deCodigo(c) { return lista.filter(function (y) { return UI.esSuyo(y, c); })[0]; }
      /** Marca el equipo con ese IMEI o serie. false si no está en la calle. */
      function marcarCodigo(c) {
        var x = deCodigo(c);
        if (!x) return false;
        U.pitido(false);
        st.sem = ''; st.texto = ''; busca.input.value = ''; st.ver = Math.max(st.ver, lista.length); pintar();
        marcar([x], true);
        zMsg.appendChild(U.aviso('ok', 'Marcado: ' + nombreDe(x) + ', de ' + x.cliente + '.'));
        if (cajas[x.id]) cajas[x.id].scrollIntoView({ block: 'center' });
        return true;
      }
      /** Los IMEI que el cliente mandó por WhatsApp, o copiados de una hoja: los marca de una vez. false si el texto no los trae. */
      function marcarPegados(texto) {
        var l = UI.codigosPegados(texto), xs = [], no = [];
        if (!l) return false;
        l.map(UI.codigo).forEach(function (c, i, todos) { if (todos.indexOf(c) !== i) return; var x = deCodigo(c); if (!x) no.push(c); else if (xs.indexOf(x) < 0) xs.push(x); });
        if (!xs.length && l.length === 1) return false; // uno solo que no está: se busca como cualquier texto
        U.pitido(!!no.length || !xs.length);
        st.sem = ''; st.texto = ''; busca.input.value = ''; st.ver = Math.max(st.ver, lista.length); pintar();
        var suyos = xs.filter(function (x) { return x.cliente_id === xs[0].cliente_id; }), otros = xs.length - suyos.length;
        if (suyos.length) { marcar(suyos, true); if (cajas[suyos[0].id]) cajas[suyos[0].id].scrollIntoView({ block: 'center' }); } else U.vaciar(zMsg);
        zMsg.appendChild(U.aviso(otros || no.length ? 'adv' : 'ok', [suyos.length ? (suyos.length === 1 ? 'Marcado: ' + nombreDe(suyos[0]) + ', de ' : 'Marcados ' + suyos.length + ' equipos de ') + suyos[0].cliente + '.' : 'No se marcó ninguno.',
          otros ? (otros === 1 ? 'Otro es de otro cliente' : 'Otros ' + otros + ' son de otros clientes') + ': se registra un cliente a la vez.' : '',
          no.length ? 'No ' + (no.length === 1 ? 'está' : 'están') + ' en consignación: ' + no.join(', ') + '.' + (U.deAntes() ? P.DE_ANTES : '') : ''].filter(Boolean).join(' ')));
        return true;
      }
      function pintarMarcas() {
        var l = marcados();
        Object.keys(cajas).forEach(function (id) { cajas[id].checked = !!st.sel[id]; cajas[id].closest('.cs-fila').classList.toggle('marcada', !!st.sel[id]); });
        Array.prototype.forEach.call(zLista.querySelectorAll('[data-todos]'), function (b) { b.textContent = textoTodos(b.getAttribute('data-todos')); });
        barra.classList.toggle('oculto', !l.length);
        U.vaciar(txtBarra);
        if (!l.length) return;
        txtBarra.appendChild(h('span', null, h('b', null, cuantos(l.length)), ' de ' + l[0].cliente));
        txtBarra.appendChild(h('span', { class: 'total' }, U.cop(sumar(l, 'precio_pactado'))));
      }
      function deCliente(id) { return visibles().filter(function (x) { return x.cliente_id === id; }); }
      function textoTodos(id) { var s = deCliente(id); return s.every(function (x) { return st.sel[x.id]; }) ? 'Desmarcar todos' : 'Marcar los ' + s.length; }

      function totales() {
        var clientes = {}, n, ab = sumar(lista, 'abonado');
        lista.forEach(function (x) { clientes[x.cliente_id] = 1; });
        n = Object.keys(clientes).length;
        U.vaciar(zKpis).appendChild(P.kpi('En la calle', cuantos(lista.length), n === 1 ? 'con 1 cliente' : 'con ' + n + ' clientes'));
        zKpis.appendChild(P.kpi('Por cobrar', U.cop(sumar(lista, 'saldo')), ab ? 'ya abonaron ' + U.cop(ab) : 'según el precio pactado'));
      }
      function pintar() {
        var fil = visibles(), n = function (s) { return lista.filter(function (x) { return x.semaforo === s; }).length; };
        totales();
        U.vaciar(zChips).appendChild(chips([{ id: '', texto: 'Todos', n: lista.length }, { id: 'rojo', texto: 'Rojo', punto: 'rojo', n: n('rojo') }, { id: 'amarillo', texto: 'Amarillo', punto: 'amarillo', n: n('amarillo') }, { id: 'verde', texto: 'Al día', punto: 'verde', n: n('verde') }],
          st.sem, function (s) { st.sem = s; st.ver = TANDA; pintar(); }, 'Filtrar por días'));
        cajas = {};
        U.vaciar(zLista); U.vaciar(zMas);
        var van = 0, faltan = 0, grupos = porCliente(fil);
        grupos.forEach(function (c) { if (van < st.ver) { zLista.appendChild(tarjetaCliente(c)); van += c.items.length; } else faltan++; });
        var corregido = st.corregido && zLista.querySelector('.cs-ent > .aviso');
        // El aviso de lo corregido se queda unos segundos: con la lista de antes a la vista, después de guardar se pinta dos veces seguidas
        if (corregido && !st.corregido.visto) { st.corregido.visto = Date.now(); corregido.scrollIntoView({ block: 'nearest' }); } else if (!corregido || Date.now() - st.corregido.visto > 10000) st.corregido = null;
        if (!fil.length) zLista.appendChild(h('div', { class: 'card vacio' }, 'Ningún equipo en la calle coincide con lo que busca.'));
        if (faltan) zMas.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { st.ver += TANDA; pintar(); } }, 'Ver más (' + (faltan === 1 ? '1 cliente' : faltan + ' clientes') + ')'));
        pintarMarcas();
      }

      /** Con la lista de antes el mensaje no sale: la ventana espera tapada a lo de ahora. */
      function cobrar(c) {
        function mandar() { UI.whatsapp(c.telefono, mensajeCobro(porCliente(lista.filter(function (x) { return x.cliente_id === c.id; }))[0])); }
        if (!U.deAntes()) { mandar(); return; }
        quedo('Cobrar por WhatsApp', [U.aviso('info', 'El mensaje para ' + c.nombre + ' está listo.')], [{ texto: 'Ahora no', id: 'no' }, { texto: 'Enviar el mensaje', id: 'enviar', clase: 'btn-pri', clic: mandar }], { aMano: true });
      }
      function tarjetaCliente(c) {
        var valor = sumar(c.items, 'precio_pactado'), abonado = sumar(c.items, 'abonado'), n = c.items.length, sin = c.items.filter(function (x) { return !x.precio_pactado; }).length;
        return h('section', { class: 'card cs-cliente', 'data-cliente': c.id },
          h('div', { class: 'cs-cab' },
            h('div', null, h('h2', null, c.nombre), h('p', { class: 'cs-resumen' }, h('b', null, cuantos(n)), ' · ', h('b', null, U.cop(valor)), sin ? ' · ' + sin + ' sin precio' : null, abonado ? h('span', null, ' · abonó ' + U.cop(abonado) + ', faltan ' + U.cop(sumar(c.items, 'saldo'))) : null)),
            semaforo(c.peor)),
          c.entregas.map(function (e) { return bloqueEntrega(e, c.entregas.length > 1); }),
          h('div', { class: 'cs-pie' },
            h('button', { type: 'button', class: 'btn', 'data-accion': 'whatsapp', onClick: function () { cobrar(c); } }, 'Cobrar / preguntar por WhatsApp'),
            n > 1 ? h('button', { type: 'button', class: 'btn', 'data-todos': c.id, onClick: function () { var s = deCliente(c.id); marcar(s, !s.every(function (x) { return st.sel[x.id]; })); } }, '') : null,
            UI.telefonoWa(c.telefono) ? null : h('button', { type: 'button', class: 'btn', 'data-accion': 'telefono', onClick: function () { ponerTelefono(c.id); } }, 'Agregar teléfono'),
            UI.telefonoWa(c.telefono) ? null : h('p', { class: 'nota' }, 'No tiene teléfono guardado: WhatsApp le va a pedir que elija el contacto.')));
      }
      function ponerTelefono(id) {
        UI.terceros('').then(function (l) {
          var t = l.filter(function (x) { return x.id === id; })[0];
          if (!t) throw new Error('Ese cliente está inactivo: ' + (ctx.admin ? 'actívelo en Clientes' : 'pídale al administrador que lo active') + ' para poder guardarle el teléfono.');
          return Clientes.editar(ctx, t, { tipo: 'cliente', foco: 'telefono_whatsapp' });
        }).then(function (t) { if (t) m.refrescar(); }, function (e) { U.vaciar(zMsg).appendChild(U.aviso('error', e.message)); });
      }
      function bloqueEntrega(e, conDias) {
        var x0 = e.muestra;
        return h('div', { class: 'cs-ent' },
          h('div', { class: 'cs-ent-cab' },
            h('span', { class: 'cs-ent-txt' }, e.lote ? h('b', null, e.lote) : null, (e.lote ? ' · entregado ' : 'Entregado ') + (e.fecha ? 'el ' + U.fecha(e.fecha) : 'sin fecha') + (x0.usuario ? ' por ' + x0.usuario : '')),
            conDias ? semaforo(x0) : null,
            e.lote ? h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'remision', onClick: function () { remision(m, e.lote); } }, x0.soporte_enviado ? 'Remisión enviada ✓' : 'Enviar remisión') : null),
          x0.recibe ? h('p', { class: 'nota' }, 'Recibió: ' + x0.recibe) : null,
          x0.nota ? h('p', { class: 'nota' }, 'Nota: ' + x0.nota) : null,
          e.items.map(function (x) {
            var cb = cajas[x.id] = h('input', { type: 'checkbox', 'aria-label': 'Marcar ' + nombreDe(x) });
            cb.addEventListener('change', function () { marcar([x], cb.checked); });
            return [h('div', { class: 'cs-fila', 'data-id': x.id },
              h('label', { class: 'cs-eq' }, cb, h('span', { class: 'cs-eq-txt' }, h('b', null, x.producto), h('small', null, detalleDe(x))),
                h('span', { class: 'cs-eq-precio' }, h('b', null, precioTxt(x)), x.abonado ? h('small', null, 'abonó ' + U.cop(x.abonado)) : null)),
              ctx.admin ? h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'corregir', 'aria-label': 'Corregir ' + nombreDe(x), onClick: function () { corregir(m, x); } }, 'Corregir') : null),
              st.corregido && st.corregido.id === x.id ? U.aviso('ok', st.corregido.texto) : null];
          }));
      }
    }
  }

  function hojaAbiertas(l) {
    return { nombre: 'En la calle', encabezados: ['Cliente', 'Equipo', 'IMEI / serie', 'Entrega', 'Entregado', 'Días', 'Semáforo', 'Precio pactado', 'Abonado', 'Falta', 'Remisión enviada', 'Entregó', 'Nota'],
      filas: l.map(function (x) { return [x.cliente, x.producto, x.imei, x.lote, x.fecha_entrega, sinFecha(x.dias) ? '' : x.dias, P.semTxt(x.semaforo), P.nv(x.precio_pactado), P.nv(x.abonado), P.nv(x.saldo), x.lote ? (x.soporte_enviado ? 'Sí' : 'No') : '', x.usuario, x.nota]; }) };
  }

  function remision(m, lote) { window.Docs.abrir(m.ctx, { tipo: 'consignacion', id: lote, alCambiar: m.refrescar }); }

  // ---------- Vendió ----------

  function vendio(m, items, alTerminar) {
    var ctx = m.ctx, cliente = items[0].cliente, aFavor = U.num(items[0].a_favor), abonado = sumar(items, 'abonado'), puesto = 0;
    var campos = items.map(function (x) {
      var c = UI.campoDinero('', { valor: x.precio_pactado || null, etiquetaAria: 'Precio de ' + nombreDe(x), alCambiar: function (n) { c.nota(n === x.precio_pactado || !x.precio_pactado ? '' : 'Pactado ' + U.cop(x.precio_pactado)); refrescar(); } });
      return c;
    });
    function credito() { return tipo.valor() === 'credito'; }
    function total() { return campos.reduce(function (s, c) { return s + (c.valor() || 0); }, 0); }
    function deFavor() { return !credito() && favor && favor.valor() ? Math.min(aFavor, Math.max(total() - abonado, 0)) : 0; }
    function porPagar() { return Math.max(total() - abonado - deFavor(), 0); }

    var tipo = UI.segmento('¿Cómo paga?', [{ id: 'contado', texto: 'De contado' }, { id: 'credito', texto: 'A crédito' }], { conEtiqueta: true, alCambiar: function () { if (credito()) { pagos.vaciar(); puesto = 0; } refrescar(); } });
    var fecha = UI.campoFecha('Fecha de la venta'), vence = UI.campoFecha('Vence', { vacia: true, futura: true, nota: 'Vacío: según el plazo del cliente.' });
    var favor = aFavor > 0 ? UI.casilla('Usar su saldo a favor (' + U.cop(aFavor) + ')', true, function () { refrescar(); }) : null;
    var notaFavor = aFavor > 0 ? h('p', { class: 'nota' }, 'Tiene ' + U.cop(aFavor) + ' a favor: a crédito se descuentan solos de lo que quede debiendo.') : null;
    var titPagos = h('h3', { class: 'cs-sub' }), cuentas = h('dl', { class: 'cs-cuentas' });
    var pagos = UI.campoPagos({ total: porPagar, credito: credito, alCambiar: function () { cuadro(); } });
    var zPagos = h('div', { class: 'pila' }, titPagos, pagos.nodo);
    var obs = UI.campoTexto('Observación (opcional)', { max: 300, ejemplo: 'Sale en la factura' });

    function cuadro() {
      var p = credito() ? Math.min(pagos.sumaCop(), porPagar()) : 0, usa = credito() ? Math.min(aFavor, porPagar() - p) : deFavor(); // a crédito, el servidor lo descuenta solo
      var filas = [['Total', total()], abonado ? ['Ya había abonado', -Math.min(abonado, total())] : null, p ? ['Paga hoy', -p] : null, usa ? ['De su saldo a favor', -usa] : null].filter(Boolean);
      U.vaciar(cuentas);
      filas.concat([[credito() ? 'Queda debiendo' : 'Por pagar', porPagar() - p - (credito() ? usa : 0), 1]]).forEach(function (f) { cuentas.appendChild(h('div', { class: f[2] ? 'cs-total' : null }, h('dt', null, f[0]), h('dd', null, U.cop(f[1])))); });
    }
    function refrescar() {
      var falta = porPagar();
      vence.nodo.classList.toggle('oculto', !credito());
      if (favor) { favor.nodo.classList.toggle('oculto', credito()); notaFavor.classList.toggle('oculto', !credito()); }
      titPagos.textContent = credito() ? 'Abono inicial (opcional)' : '¿Con qué paga?';
      zPagos.classList.toggle('oculto', !falta);
      // De contado el pago viene lleno con lo que falta, y lo sigue mientras no lo cambien a mano.
      if (!credito() && Math.abs(pagos.sumaCop() - puesto) < 1000) { pagos.llenar(falta); puesto = falta; } else pagos.refrescar();
      cuadro();
    }

    ventana({
      titulo: cliente + ' vendió ' + cuantos(items.length), texto: 'Registrar venta', accion: 'venderConsignacion',
      cuerpo: [
        h('div', { class: 'cs-lineas' }, items.map(function (x, i) { return h('div', { class: 'cs-linea' }, h('span', null, h('b', null, x.producto), h('small', null, detalleDe(x)), x.abonado ? h('small', null, 'Abonó ' + U.cop(x.abonado)) : null), campos[i].nodo); })),
        h('div', { class: 'campos' }, tipo.nodo, fecha.nodo, vence.nodo), favor ? favor.nodo : null, notaFavor, cuentas, zPagos, obs.nodo
      ],
      datos: function () {
        var precios = {}, falta = porPagar(), lista;
        items.forEach(function (x, i) { var n = campos[i].valor(); UI.falta(!n, 'Escriba el precio de ' + nombreDe(x) + '.'); precios[x.id] = n; }); // también si es el pactado: si otra persona lo cambió hace un momento, se factura el que se ve
        lista = falta ? pagos.valor() : [];
        UI.falta(lista === null, 'Elija el medio de pago y escriba el valor de cada pago.');
        var resta = falta - (falta ? pagos.sumaCop() : 0), usdt = lista.some(function (p) { return p.tasa; });
        UI.falta(!credito() && resta >= (usdt ? 1000 : 1), 'Es de contado y faltan ' + U.cop(resta) + '. Agregue otro medio de pago o cámbiela a crédito.');
        return { ids: items.map(function (x) { return x.id; }), fecha: fecha.valor(), tipo: tipo.valor(), vence: credito() ? vence.valor() : '', precios: precios, pagos: lista, usar_a_favor: deFavor() > 0, observacion: obs.valor() };
      },
      alGuardar: function (d) {
        alTerminar();
        quedo('Venta registrada: factura ' + d.numero, [
          U.aviso('ok', cliente + ' vendió ' + cuantos(items.length) + ' por ' + U.cop(d.total_cop) + '. ' + (d.saldo ? 'Queda debiendo ' + U.cop(d.saldo) + (d.vence ? ', vence el ' + U.fecha(d.vence) : '') + '.' : 'La factura quedó pagada.')),
          listaCorta(items),
          h('p', { class: 'nota' }, ctx.admin ? '¿Quedó algo mal? Toque "Ver la factura" para corregirla o anularla.' : '¿Quedó algo mal? Avísele al administrador el número de la factura: él la corrige o la anula.')
        ], [
          { texto: 'Listo', id: 'listo' },
          { texto: 'Ver la factura', id: 'factura', clic: function () { window.Facturas.abrir(ctx, d.id, { alCambiar: m.refrescar }); } },
          { texto: 'Enviar remisión', id: 'remision', clase: 'btn-pri', clic: function () { window.Docs.abrir(ctx, { tipo: 'remision', id: d.id, alCambiar: m.refrescar }); } }
        ]);
      }
    });
    refrescar();
  }

  // ---------- Devolvió ----------

  /** A dónde fue lo que ya había abonado: "Los $ 1.000.000 que había abonado quedaron a su favor." */
  function destinoAbonado(d) {
    var ap = sumar(d.aplicado || [], 'monto_cop'), resto = d.abonado - ap, todo = 'Los ' + U.cop(d.abonado) + ' que había abonado ';
    var facturas = ap ? 'se abonaron a ' + (d.aplicado.length === 1 ? 'la factura ' : 'las facturas ') + d.aplicado.map(function (a) { return a.numero; }).join(', ') : '';
    if (!ap) return todo + 'quedaron a su favor.';
    if (resto <= 0) return todo + facturas + '.';
    return 'De los ' + U.cop(d.abonado) + ' que había abonado, ' + U.cop(ap) + ' ' + facturas + ' y ' + U.cop(resto) + ' quedaron a su favor.';
  }

  function devolvio(m, items, propias, alTerminar) {
    var cliente = items[0].cliente, abonado = sumar(items, 'abonado'), uno = items.length === 1, vistas = {};
    items.forEach(function (x) { vistas[x.bodega_origen_id || ''] = 1; });
    var origenes = Object.keys(vistas), seSabe = origenes.indexOf('') === -1, varias = seSabe && origenes.length > 1;
    var opciones = propias.map(function (b) { return { id: b.id, texto: b.nombre }; });
    if (varias) opciones.unshift({ id: '', texto: 'Cada uno a la bodega de donde salió' });
    var bodega = UI.campoLista(uno ? '¿A qué bodega vuelve?' : '¿A qué bodega vuelven?', opciones, {
      valor: varias ? '' : seSabe ? origenes[0] : (propias[0] || {}).id,
      nota: varias ? '' : seSabe ? (uno ? 'De ahí salió.' : 'De ahí salieron.') : 'No quedó registrado de qué bodega salió: revise que sea la correcta.'
    });
    var fecha = UI.campoFecha('Fecha de la devolución'), nota = UI.campoTexto('Nota (opcional)', { max: 200, ejemplo: 'Ej.: no lo vendió, llegó sin caja' });
    ventana({
      titulo: cliente + ' devolvió ' + cuantos(items.length), texto: 'Registrar devolución', accion: 'devolverConsignacion',
      cuerpo: [listaCorta(items), h('div', { class: 'campos' }, bodega.nodo, fecha.nodo), nota.nodo,
        abonado ? U.aviso('adv', 'Ya había abonado ' + U.cop(abonado) + (uno ? ' por este equipo.' : ' por estos equipos.') + ' Esa plata queda a su favor y se usa en lo que deba.') : null],
      datos: function () {
        UI.falta(!opciones.length, 'No hay una bodega propia activa. El administrador la crea en Inventario › Bodegas.');
        return { ids: items.map(function (x) { return x.id; }), bodega_id: bodega.valor(), fecha: fecha.valor(), nota: nota.valor() };
      },
      alGuardar: function (d) {
        var resto = d.abonado - sumar(d.aplicado || [], 'monto_cop'); // lo que había pagado y no se usó en otra factura
        alTerminar();
        quedo('Devolución registrada', [
          U.aviso('ok', (d.equipos === 1 ? 'El equipo volvió a ' : 'Los ' + d.equipos + ' equipos volvieron a ') + d.bodega + (d.equipos === 1 ? ' y quedó disponible.' : ' y quedaron disponibles.')),
          d.abonado ? U.aviso('info', destinoAbonado(d)) : null, listaCorta(items)
        ], [
          m.ctx.admin && resto > 0 && d.a_favor > 0 ? { texto: 'Devolverle la plata', id: 'devolver-plata', clic: function () {
            Abonos.devolver(m.ctx, { cliente_id: d.cliente_id, cliente: d.cliente, a_favor: d.a_favor, monto: resto, alGuardar: function (texto) { m.ctx.avisar('ok', texto); m.refrescar(); } });
          } } : null,
          { texto: 'Entregar a otro cliente', id: 'entregar', clic: function () { m.entregarEstos(items.map(function (x) { return x.equipo_id; })); } },
          { texto: 'Listo', id: 'listo', clase: 'btn-pri' }
        ]);
      }
    });
  }

  // ---------- Corregir (administrador) ----------

  function corregir(m, x) {
    var precio = UI.campoDinero('Precio pactado', { valor: x.precio_pactado || null });
    var fecha = UI.campoFecha('Fecha de entrega', { valor: x.fecha_entrega, vacia: true }), nota = UI.campoTexto('Nota', { max: 300, valor: x.nota, ejemplo: 'Sale en la remisión' }), recibe = UI.campoRecibe({ valor: x.recibe });
    function escrito() { return { precio_pactado: precio.valor(), fecha_entrega: fecha.valor(), recibe: recibe.valor(), nota: nota.valor() }; }
    var estaba = escrito();
    ventana({
      titulo: 'Corregir consignación', accion: 'editarConsignacion',
      cuerpo: [listaCorta([x]), h('div', { class: 'campos' }, precio.nodo, fecha.nodo), recibe.nodo, nota.nodo,
        h('p', { class: 'nota' }, (x.lote ? 'La fecha, quién recibió y la nota son de toda la entrega ' + x.lote + ' y cambian en todos sus equipos. ' : '') + 'Si el equipo no debió salir, márquelo y toque "Devolvió": queda en el historial.')],
      datos: function () {
        var hoy = escrito(), d = { id: x.id };
        UI.falta(!hoy.precio_pactado, 'Escriba el precio pactado.');
        Object.keys(hoy).forEach(function (k) { if (hoy[k] !== estaba[k]) d[k] = hoy[k]; }); // solo lo que cambió: lo demás pudo cambiarlo otra persona hace un momento
        return d;
      },
      alGuardar: function (d) {
        // El aviso va debajo del equipo corregido: quien corrige varios no pierde el lugar en la lista.
        m.calle.corregido = { id: x.id, texto: 'Corregido: queda en ' + U.cop(d.precio_pactado) + (d.fecha_entrega ? ', entregado el ' + U.fecha(d.fecha_entrega) : '') + '.' + (x.lote && x.soporte_enviado && !d.soporte_enviado ? ' La remisión ' + x.lote + ' ya se había enviado: envíela otra vez.' : '') };
        m.refrescar();
      }
    });
  }

  // =====================================================================================================
  // Entregar
  // =====================================================================================================

  function libre(e) { return e.estado === 'disponible' || e.estado === 'reparacion'; }

  function entregar(m, cont) {
    var ctx = m.ctx, st = m.entrega, zona = espacio(cont);
    function traer() { return Promise.all([UI.equipos(), UI.terceros('cliente')]); }
    m.espera = traer().then(function (r) { if (zona.isConnected) armar(r[0] || []); /* si ya está en otra pestaña, no le quita lo de ponerse al día */ }, function (e) { fallo(zona, e, function () { m.ver('entregar'); }); });

    function armar(inventario) {
      var porId = {}, espera = null, msg = h('div', { class: 'mensajes' });
      inventario.forEach(function (e) { porId[e.id] = e; });
      // Lo que se pidió desde otra pantalla o quedó a medias al cambiar de pestaña.
      st.items = st.items.filter(function (x) { return porId[x.id] && libre(porId[x.id]); });
      st.items.forEach(function (x) { x.nodo = null; x.eq = porId[x.id]; });
      st.pedidos.splice(0).forEach(function (id) {
        var e = porId[id];
        if (e && libre(e)) agregar(e, true);
        else msg.appendChild(U.aviso('adv', e ? nombreDe(e) + ' no se puede entregar: está ' + U.estadoTxt(e.estado).toLowerCase() + ' en ' + e.bodega + '.' : 'Uno de los equipos ya no está en el inventario.'));
      });

      var infoCli = h('div', { class: 'mensajes' }), lista = h('div', { class: 'cs-elegidos' }), resumen = h('div', { class: 'cs-barra-txt' }), zOferta = h('div', { class: 'mensajes' });
      var margenUI = null, notaMargen = h('span', { class: 'campo-nota' }), zMargen = h('div', { class: 'cs-margen oculto' }, notaMargen), enUnidad = '';
      var cli = UI.campoTercero(ctx, { valor: st.cliente, alElegir: function (t) { var otro = st.cliente !== (t ? t.id : ''); st.cliente = t ? t.id : ''; st.quien = t ? t.nombre : ''; st.base = null; st.tocado = !!st.margen; pintarCliente(t); recibe.cliente(t); st.items.forEach(function (x) { x.para = null; if (otro) soltarPrecio(x); notas(x); }); pintarMargen(); pintarBarra(); cotizar(); if (otro) guardarBorrador(); } });
      var sel = UI.selectorEquipos({
        equipos: inventario, filtro: libre, elegido: function (e) { return st.items.some(function (x) { return x.id === e.id; }); },
        alAgregar: function (e) { agregar(e); }, alQuitar: function (e) { quitar(e.id); },
        alDia: function () { return traer().then(function (r) { ponerInventario(r[0]); }); }
      });
      var fecha = UI.campoFecha('Fecha de entrega', { valor: st.fecha, alCambiar: function (v) { st.fecha = v; guardarBorrador(); } });
      var recibe = UI.campoRecibe({ valor: st.recibe, alCambiar: function () { st.recibe = recibe.valor(); guardarBorrador(); } });
      var nota = UI.campoTexto('Nota (opcional)', { max: 300, valor: st.nota, ejemplo: 'Sale en la remisión', alCambiar: function (v) { st.nota = v; guardarBorrador(); } });
      var guardar = UI.botonGuardar('Entregar', {
        accion: 'entregarConsignacion', msg: msg,
        datos: function () {
          UI.falta(!cli.valor(), 'Elija el cliente que recibe los equipos.');
          UI.falta(!st.items.length, 'Agregue al menos un equipo.');
          UI.falta(hayMargen() && raro(margenUI.valor()), 'Revise el margen de esta entrega: si son pesos por equipo, toque $.');
          st.items.forEach(function (x) { UI.falta(!x.precio, x.pidiendo ? 'Un momento: se está calculando el precio de ' + nombreDe(x.eq) + '. También puede escribirlo.' : 'Escriba el precio a cobrar de ' + nombreDe(x.eq) + '.'); });
          var d = { cliente_id: cli.valor(), fecha: fecha.valor(), recibe: recibe.valor(), nota: nota.valor(), equipos: st.items.map(function (x) { return { equipo_id: x.id, precio_pactado: x.precio }; }) };
          if (st.margen && hayMargen()) { d.margen_tipo = st.margen.tipo; d.margen_valor = st.margen.valor; }
          return d;
        },
        /** Si el servidor no deja (otra persona vendió o entregó uno hace un segundo), se vuelve a leer el inventario y se marca cuál fue. */
        alFallar: function (e) {
          if (e.code === 'RED' || e.code === 'AUTH') return; // no se sabe si quedó: si quedó, esos equipos ya figuran entregados, pero en esta misma entrega
          UI.equipos().then(ponerInventario, function () { /* sin señal: el mensaje del servidor ya dice qué pasó */ });
        },
        alGuardar: function (d) {
          var b = U.store.get(BORRADOR);
          if (st.empezada && b && b.de === st.de) U.store.del(BORRADOR); // si mientras se guardaba salió y empezó otra, lo guardado ya es de esa
          m.entrega = entregaVacia();
          if (m.abierta()) m.ver('entregar');
          quedo('Entrega ' + d.lote + ' registrada', [
            U.aviso('ok', d.cliente + ' recibió ' + cuantos(d.equipos) + ' en consignación por ' + U.cop(d.total_cop) + '.'),
            listaCorta(d.consignaciones, function (x) { return x.precio_pactado; }),
            h('p', { class: 'nota' }, '¿Quedó algo mal? En "En la calle" ' + (ctx.admin ? 'puede corregir el precio, la fecha o la nota, o registrar que lo devolvió.' : 'puede registrar que lo devolvió y entregarlo de nuevo.'))
          ], [
            { texto: 'Ver en la calle', id: 'calle', clic: function () { m.ver('calle'); } },
            { texto: 'Nueva entrega', id: 'nueva' },
            { texto: 'Enviar remisión de consignación', id: 'remision', clase: 'btn-pri', clic: function () { m.ver('calle'); remision(m, d.lote); } }
          ]);
        }
      });
      U.vaciar(zona).appendChild(zOferta);
      zona.appendChild(h('div', { class: 'cs-entregar' },
        h('div', { class: 'pila' }, UI.tarjeta('1. ¿A quién le entrega?', cli.nodo, infoCli), UI.tarjeta('2. ¿Qué equipos lleva?', sel.nodo)),
        h('div', { class: 'pila' }, UI.tarjeta('3. Precio a cobrar por cada uno', zMargen, lista, h('div', { class: 'campos' }, fecha.nodo, nota.nodo), recibe.nodo))));
      zona.appendChild(h('div', { class: 'barra-tras-pie' }, msg, UI.barraTotal(resumen, guardar)));
      pintarLista(); ofrecer();
      cli.listo.then(function () { if (!cli.item()) { st.cliente = ''; st.items.forEach(function (x) { notas(x); }); } else { st.quien = cli.item().nombre; pintarMargen(); } }, function () { /* ya se avisó */ });
      m.abiertas().then(null, function () { /* en segundo plano: solo sirve para decir qué tiene ya el cliente */ });

      /** Lo de ahora, sin tocar lo que está armando: ni los precios, ni lo escrito, ni el borrador. */
      m.repintar = function () {
        return traer().then(function (r) { ponerInventario(r[0]); cli.items(r[1]); return pintarCliente(cli.item()); }, function () { /* sigue la lista que había, y arriba lo dice */ });
      };
      /** El que ya no se puede entregar sigue en la lista y dice por qué: lo quita la persona. */
      function ponerInventario(l) {
        inventario = l; porId = {};
        l.forEach(function (e) { porId[e.id] = e; });
        st.items.forEach(function (x) {
          var hoy = porId[x.id], en = document.activeElement;
          if (hoy) x.eq = hoy;
          x.fuera = !hoy || !libre(hoy);
          notas(x, x.campo && en === x.campo.input ? 'precio' : x.mar && en === x.mar.input ? 'margen' : '');
        });
        sel.equipos(l);
      }

      /** Lo que se va armando se guarda con cada cambio: si sale a mirar otra cosa, se recarga la página o vence el ingreso, al volver puede seguir. */
      function guardarBorrador() {
        if (zOferta.firstChild && !st.items.length) return; // todavía no ha empezado otra: la que quedó a medias se sigue ofreciendo
        st.empezada = true; U.vaciar(zOferta);
        if (!st.items.length) { U.store.del(BORRADOR); return; }
        st.de = st.de || API.nuevaOp();
        U.store.set(BORRADOR, { de: st.de, usuario: ctx.usuario.email, cuando: U.ahoraISO(), cliente: st.cliente, nombre: st.quien, fecha: st.fecha, nota: st.nota, recibe: st.recibe, margen: st.margen,
          items: st.items.map(function (x) { return { id: x.id, precio: x.precio, aMano: x.aMano, margen: x.margen }; }) });
      }
      function ofrecer() {
        var b = st.empezada ? null : U.store.get(BORRADOR);
        if (!b) return;
        if (b.usuario !== ctx.usuario.email) { U.store.del(BORRADOR); return; } // otra persona entró en este mismo navegador
        zOferta.appendChild(h('div', { class: 'aviso info cs-oferta', 'data-borrador': '1' },
          h('span', null, 'Tiene una entrega sin terminar: ', h('b', null, (b.nombre || 'sin cliente') + ', ' + cuantos(b.items.length)), ' (' + U.fecha(b.cuando) + ').'),
          h('span', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { retomar(b); } }, 'Seguir con esa'),
            h('button', { type: 'button', class: 'btn', onClick: function () { U.store.del(BORRADOR); U.vaciar(zOferta); } }, 'Descartarla'))));
      }
      function retomar(b) {
        st.cliente = b.cliente; st.quien = b.nombre; st.fecha = b.fecha; st.nota = b.nota; st.recibe = b.recibe || ''; st.margen = b.margen || null; st.tocado = !!st.margen; st.base = null; st.empezada = true; st.de = b.de;
        st.items = b.items.map(function (x) { return { id: x.id, precio: x.precio, aMano: x.aMano, margen: x.margen || null, cot: null, para: null, pidiendo: false }; });
        st.pedidos = b.items.map(function (x) { return x.id; }).filter(function (id) { return !porId[id] || !libre(porId[id]); }); // al armar se dice cuál ya no se puede entregar
        armar(inventario);
      }

      function pintarCliente(t) {
        U.vaciar(infoCli);
        if (!t) return null;
        return m.abiertas().then(function (l) {
          var suyos = (l || []).filter(function (x) { return x.cliente_id === t.id; });
          U.vaciar(infoCli);
          if (!suyos.length || st.cliente !== t.id) return;
          var viejo = porCliente(suyos)[0].peor;
          infoCli.appendChild(U.aviso(viejo.semaforo === 'verde' ? 'info' : 'adv', 'Ya tiene ' + cuantos(suyos.length) + ' en la calle por ' + U.cop(sumar(suyos, 'saldo')) + (sinFecha(viejo.dias) ? '.' : viejo.dias === 0 ? ', de hoy.' : '. El más viejo, ' + hace(viejo.dias) + '.')));
        }, function () { /* es solo una ayuda */ });
      }

      function agregar(e, callado) {
        if (st.items.some(function (x) { return x.id === e.id; })) return;
        st.items.push({ id: e.id, eq: e, precio: null, aMano: false, margen: null, cot: null, para: null, pidiendo: false, nodo: null });
        if (!callado) { pintarLista(); cotizar(); guardarBorrador(); }
      }
      function quitar(id) { st.items = st.items.filter(function (x) { return x.id !== id; }); pintarLista(); sel.refrescar(); guardarBorrador(); }

      /** Cambió el cliente: el precio que calculó la app era para el anterior y no se queda en la casilla mientras llega el de este (o por si no llega). El escrito a mano, o con un margen escrito, sí. */
      function soltarPrecio(x) { if (!x.aMano && !x.margen && !(st.margen && costoRef(x) !== null)) x.precio = x.cot = null; }
      /** Pide de una vez el precio de todos los que todavía no lo tienen para este cliente. Lo escrito a mano no se toca. */
      function cotizar() {
        clearTimeout(espera);
        st.items.forEach(function (x) { if (x.para !== st.cliente) x.pidiendo = !!st.cliente; }); // desde ya: si toca "Entregar" en este instante, que no le pida escribir un precio que viene en camino
        espera = setTimeout(function () {
          var c = st.cliente, faltan = st.items.filter(function (x) { return x.para !== c; });
          if (!c || !faltan.length) return;
          faltan.forEach(function (x) { x.para = c; x.pidiendo = true; notas(x); });
          pintarBarra(true);
          API.llamar('cotizar', { cliente_id: c, equipos: faltan.map(function (x) { return x.id; }) }).then(function (r) {
            if (st.cliente !== c) return; // cambiaron de cliente mientras tanto: ya va otra consulta
            var por = {}; r.equipos.forEach(function (q) { por[q.id] = q; });
            if (ctx.admin && r.equipos.length) { st.base = { tipo: r.equipos[0].margen_tipo, valor: r.equipos[0].margen_valor, origen: r.equipos[0].margen_origen }; st.redondeo = r.redondeo || st.redondeo; }
            faltan.forEach(function (x) { x.pidiendo = false; x.cot = por[x.id] || null; if (!x.aMano && x.cot) x.precio = sugerido(x); });
            pintarMargen(); guardar.yaLlego('Ya llegaron los precios. Revíselos y toque "Entregar".');
            if (enUnidad !== unidad()) pintarLista(true); // cada equipo en % o en pesos, como el margen del cliente
            else st.items.forEach(function (x) { notas(x, x.mar && document.activeElement === x.mar.input ? 'margen' : ''); }); // el precio puede llegar mientras escriben otro margen
            pintarBarra();
          }, function (e) {
            faltan.forEach(function (x) { if (x.para === c) { x.para = null; x.pidiendo = false; notas(x); } });
            pintarBarra();
            if (st.cliente !== c) return; // cambiaron de cliente mientras tanto: ya va otra consulta
            U.vaciar(msg).appendChild(U.aviso('adv', ['No se pudo calcular el precio sugerido. ' + e.message + ' Escriba el precio de cada equipo o ', h('button', { type: 'button', class: 'btn-enlace', style: 'min-height:40px', onClick: function () { U.vaciar(msg); cotizar(); } }, 'inténtelo otra vez.')]));
          });
        }, 200);
      }

      // ----- margen (solo administrador): se escribe en % o en pesos y el precio sale solo -----
      /** Costo sobre el que va el margen: el mayor entre lo que costó y reponerlo hoy. null si no se sabe o si es el asistente. */
      function costoRef(x) { var c = ctx.admin && x.cot ? x.cot.costo_ref : null; return c === undefined ? null : c; }
      /** El precio que le toca: con el margen escrito para ese equipo o para la entrega; si no hay, el que calculó el servidor. */
      function sugerido(x) {
        var c = costoRef(x), mg = x.margen || st.margen, p = c !== null && mg ? UI.precioCon(c, mg, st.redondeo) : x.cot ? x.cot.sugerido : null;
        return p > 0 ? p : null;
      }
      function hayMargen() { return !!st.base && st.items.some(function (x) { return costoRef(x) !== null; }); }
      function unidad() { var b = margenUI && margenUI.nodo.querySelector('.seg [aria-pressed="true"]'); return b ? b.getAttribute('data-id') : 'pct'; }
      function pintarMargen() {
        zMargen.classList.toggle('oculto', !hayMargen());
        if (!st.base) return;
        if (!margenUI) {
          margenUI = UI.campoMargen('Margen de esta entrega', { tipo: (st.margen || st.base).tipo, valor: (st.margen || st.base).valor, alCambiar: ponerMargen });
          zMargen.insertBefore(margenUI.nodo, notaMargen);
        } else if (!st.tocado && !esBase(margenUI.valor())) margenUI.poner(st.base.tipo, st.base.valor);
        textoMargen();
      }
      function esBase(mg) { return !!mg && mg.tipo === st.base.tipo && mg.valor === st.base.valor; }
      /** Lo mismo que rechaza el servidor. Casi siempre es una cantidad en pesos escrita en la casilla de %. */
      function raro(mg) { return !!mg && mg.tipo === 'pct' && (mg.valor > 300 || mg.valor < -50); }
      function rareza(mg) { return UI.pct(mg.valor) + ' no parece un porcentaje correcto. Si son pesos por equipo, toque $ en el margen de la entrega.'; }
      function textoMargen() {
        var normal = UI.margenTxt(st.base.tipo, st.base.valor), escrito = margenUI.valor();
        notaMargen.textContent = raro(escrito) ? rareza(escrito)
          : !escrito ? 'Escriba el margen. Mientras tanto los precios van con el normal: ' + normal + '.' : st.margen ? 'Solo para esta entrega. Lo normal es ' + normal + '.'
          : (st.base.origen === 'cliente' ? 'Es el margen de ' + (st.quien || 'este cliente') + '.' : st.base.origen === 'socio' ? 'Es el margen de los socios.' : 'Es el margen general.') +
            (st.items.some(function (x) { return x.cot && costoRef(x) > x.cot.costo_conocido; }) ? ' Se suma a lo que cuesta reponer cada equipo hoy.' : '');
      }
      /** El margen de la entrega recalcula al instante todos los precios, también los que se habían escrito a mano. */
      function ponerMargen(mg) {
        st.tocado = true;
        st.margen = !mg || raro(mg) || esBase(mg) ? null : mg;
        st.items.forEach(function (x) { if (costoRef(x) === null) return; x.margen = null; x.aMano = false; x.precio = sugerido(x); });
        if (enUnidad === unidad()) st.items.forEach(function (x) { notas(x); }); else pintarLista(true);
        textoMargen(); pintarBarra(); guardarBorrador();
      }

      function pintarLista(deNuevo) {
        pintarMargen();
        enUnidad = unidad();
        U.vaciar(lista);
        if (!st.items.length) lista.appendChild(h('div', { class: 'vacio' }, 'Todavía no hay equipos. Escanéelos o tóquelos en el inventario.'));
        st.items.forEach(function (x) { lista.appendChild((!deNuevo && x.nodo) || fila(x)); });
        pintarBarra();
      }
      function fila(x) {
        var pesos = enUnidad === 'cop', quien = nombreDe(x.eq);
        x.campo = UI.campoDinero('Precio a cobrar', { valor: x.precio, alCambiar: function (n) { x.precio = n; x.aMano = n !== null; x.margen = null; cambio(x, 'precio'); } });
        x.campo.input.setAttribute('aria-label', 'Precio a cobrar de ' + quien);
        x.mar = !ctx.admin ? null : UI.campoDinero('Margen', { decimales: pesos ? 0 : 2, prefijo: pesos ? '$' : '', sufijo: pesos ? '' : '%', negativo: true, alCambiar: function (n) {
          var mg = { tipo: enUnidad, valor: n };
          if (n === null) return; // lo borró para escribir otro: el precio espera
          if (raro(mg)) { U.vaciar(x.det).appendChild(h('span', { class: 'negativo' }, rareza(mg))); return; }
          x.margen = mg; x.aMano = false; x.precio = sugerido(x); cambio(x, 'margen');
        } });
        if (x.mar) { x.mar.input.setAttribute('aria-label', 'Margen de ' + quien); x.mar.input.addEventListener('blur', function () { margenDe(x); }); } // al salir muestra el que de verdad quedó
        x.det = h('div', { class: 'cs-det' }); x.sub = h('small');
        x.nodo = h('div', { class: 'cs-elegido', 'data-eq': x.id },
          h('div', { class: 'cs-elegido-cab' }, h('span', { class: 'cs-eq-txt' }, h('b', null, x.eq.producto), x.sub),
            h('button', { type: 'button', class: 'btn btn-peq btn-peligro', 'aria-label': 'Quitar ' + quien, onClick: function () { quitar(x.id); } }, 'Quitar')),
          h('div', { class: 'cs-elegido-precio' }, x.campo.nodo, x.mar ? x.mar.nodo : null, x.det));
        notas(x);
        return x.nodo;
      }
      /** Llena la casilla del margen de un equipo con el que da su precio. */
      function margenDe(x) { var ref = costoRef(x); if (ref) x.mar.poner(!x.precio ? null : enUnidad === 'cop' ? x.precio - ref : Math.round((x.precio - ref) / ref * 10000) / 100); }
      /** Del mismo producto y con otro precio (o sin precio). */
      function iguales(x) { return st.items.filter(function (y) { return y !== x && y.eq.producto_id === x.eq.producto_id && y.eq.procedencia === x.eq.procedencia && y.precio !== x.precio; }); }
      function cambio(x, desde) { notas(x, desde); st.items.forEach(function (y) { if (y !== x && y.eq.producto_id === x.eq.producto_id) notas(y); }); pintarBarra(); guardarBorrador(); }
      /**
       * Los números de un equipo: precio, margen y, al lado, el sugerido y (solo para el administrador) lo que costó y lo que gana.
       * `desde` ('precio' o 'margen') es el campo que se está escribiendo: ese no se toca.
       */
      function notas(x, desde) {
        if (!x.det) return;
        x.sub.textContent = [detalleDe(x.eq), x.eq.bodega, x.eq.estado === 'reparacion' ? 'En servicio técnico' : ''].filter(Boolean).join(' · ');
        var d = U.vaciar(x.det), q = x.cot, ref = costoRef(x), sug = sugerido(x), otros;
        function gris(t) { d.appendChild(h('span', { class: 'cs-gris' }, t)); }
        function enlace(t, fn) { d.appendChild(h('button', { type: 'button', class: 'btn-enlace', onClick: function () { fn(); cambio(x); } }, t)); }
        if (x.fuera) { d.appendChild(h('span', { class: 'negativo' }, 'Ya no está disponible. Quítelo de la lista.')); return; }
        if (desde !== 'precio') x.campo.poner(x.precio);
        if (x.mar) { x.mar.nodo.classList.toggle('oculto', !ref); if (desde !== 'margen') margenDe(x); }
        if (!st.cliente) { gris('Elija el cliente para ver el precio sugerido.'); return; }
        if (x.pidiendo) { gris('Calculando el precio sugerido…'); return; }
        if (!q) return;
        if (sug === null) gris(ctx.admin ? 'No hay precio sugerido para este equipo: escríbalo.' : 'No hay precio sugerido para este equipo. Pregúnteselo al administrador y escríbalo.');
        else if (x.precio === sug && !x.margen && q.origen_precio === 'lista') d.appendChild(h('span', { class: 'negativo' }, 'Es el precio de la carga inicial y puede estar viejo: ' + (ctx.admin ? 'revíselo.' : 'confírmelo con el administrador.')));
        else if (x.precio === sug && !x.margen) gris(st.margen && ref !== null ? 'Con el margen de esta entrega.' : 'Es el precio sugerido.');
        else if (x.precio !== sug) enlace('Usar el sugerido: ' + U.cop(sug), function () { x.precio = sug; x.aMano = false; });
        var enLista = q.precio_lista || q.precio_en_lista; // el que el cliente pudo ver en la lista compartida
        if (enLista && x.precio !== enLista && enLista !== sug) enlace('Cobrar el de la lista: ' + U.cop(enLista), function () { x.precio = enLista; x.aMano = true; x.margen = null; });
        otros = x.precio >= 100000 && (x.aMano || x.margen) ? iguales(x) : [];
        if (otros.length) {
          enlace(otros.length === 1 ? 'Cobrar lo mismo por el otro igual' : 'Cobrar lo mismo por los otros ' + otros.length + ' iguales', function () { iguales(x).forEach(function (y) { y.precio = x.precio; y.aMano = true; y.margen = null; }); });
        }
        if (!ctx.admin) return;
        var g = ganancia(x);
        if (q.costo_conocido === null || q.costo_conocido === undefined) { gris('Sin costo cargado: no se puede calcular la ganancia.'); return; }
        if (g) d.appendChild(h('span', { class: g.cop < 0 ? 'negativo' : 'positivo' }, ganaTxt(g.cop, g.costo)));
        gris('Costó ' + U.cop(q.costo_conocido) + (ref > q.costo_conocido ? ' · reponerlo hoy ' + U.cop(ref) : ''));
        if (q.minimo !== null && x.precio && x.precio < q.minimo) d.appendChild(h('span', { class: 'negativo' }, 'Por debajo del mínimo protegido (' + U.cop(q.minimo) + ').'));
      }
      function ganancia(x) {
        var costo = x.cot ? x.cot.costo_conocido : null;
        if (!x.precio || costo === null || costo === undefined) return null;
        return { cop: x.precio - costo, costo: costo };
      }
      /** "Gana $ 500.000 · 12,5 %" o "Pierde $ 90.000 · 2 %" (el porcentaje es sobre el costo). */
      function ganaTxt(cop, costo) { return (cop < 0 ? 'Pierde ' : 'Gana ') + U.cop(Math.abs(cop)) + (costo ? ' · ' + UI.pct(Math.abs(cop) / costo * 100) : ''); }
      /** esperando: nadie cambió nada, solo se está calculando: el aviso que hubiera sigue. */
      function pintarBarra(esperando) {
        var n = st.items.length;
        if (!esperando) quitarErrores(msg);
        U.vaciar(resumen).appendChild(n ? h('span', null, h('b', null, cuantos(n)), st.cliente ? null : ' · falta elegir el cliente') : h('span', null, 'Elija el cliente y los equipos.'));
        if (!n) return;
        var espero = st.items.some(function (x) { return x.pidiendo && !x.precio; });
        resumen.appendChild(h('span', { class: 'total' }, espero ? 'Calculando…' : U.cop(sumar(st.items, 'precio'))));
        if (!ctx.admin || espero) return;
        var gs = st.items.map(ganancia).filter(Boolean), costo = sumar(gs, 'costo'), cop = sumar(gs, 'cop'), sin = n - gs.length;
        if (gs.length) resumen.appendChild(h('span', { class: cop < 0 ? 'negativo' : 'positivo' }, ganaTxt(cop, costo) + (sin ? ' (sin contar ' + sin + ' sin costo)' : '')));
      }
    }
  }

  // =====================================================================================================
  // Historial
  // =====================================================================================================

  function historial(m, cont) {
    var ctx = m.ctx, st = m.historial, zona = h('div', { class: 'pila cs' }), turno = 0, datos = [];
    cont.appendChild(zona);
    var per = UI.periodo(Object.assign({ alCambiar: function (r) { st.periodo = r; st.ver = TANDA; cargar(); } }, st.periodo || { tipo: 'mes' }));
    st.periodo = per.valor();
    var cli = UI.campoLista('Cliente', [], { vacio: 'Todos', alCambiar: function (v) { st.cliente = v; st.nombre = v ? cli.input.options[cli.input.selectedIndex].text : ''; st.ver = TANDA; pintar(); } });
    var busca = UI.buscador('Buscar modelo, IMEI, entrega o factura', function (t) { st.texto = t; st.ver = TANDA; pintar(); });
    busca.input.value = st.texto;
    var zChips = h('div'), tabla = h('section', { class: 'card tabla cs-hist' });
    zona.appendChild(h('section', { class: 'card pila' }, per.nodo, h('div', { class: 'campos cs-filtros' }, cli.nodo, h('div', { class: 'cs-abajo' }, busca.nodo)), zChips));
    zona.appendChild(tabla);
    m.espera = cargar();

    /** enSitio: deja la lista a la vista mientras llegan los datos nuevos. */
    function cargar(enSitio) {
      var mio = ++turno, r = st.periodo;
      if (enSitio) tabla.setAttribute('aria-busy', 'true'); else { datos = null; U.vaciar(zChips); U.vaciar(tabla).appendChild(h('div', { class: 'vacio' }, 'Cargando…')); } // lo de otras fechas no se queda a la vista
      // Si llegó un cliente en la dirección, su nombre se busca aparte: puede no tener nada en este periodo.
      var nombre = st.cliente && !st.nombre ? UI.terceros('cliente').then(function (l) { st.nombre = ((l || []).filter(function (t) { return t.id === st.cliente; })[0] || {}).nombre || ''; if (!st.nombre) st.cliente = ''; }, function () { /* queda sin nombre */ }) : null;
      return Promise.all([UI.leer('historialConsignaciones', { desde: r.desde, hasta: r.hasta }), nombre]).then(function (x) { if (mio !== turno) return; datos = x[0] || []; clientes(); pintar(); },
        function (e) { if (mio === turno) fallo(tabla, e, function () { cargar(); }); }).then(function () { if (mio === turno) tabla.removeAttribute('aria-busy'); });
    }
    /** Los clientes que tienen algo en el periodo (y el elegido, aunque en este no tenga nada). */
    function clientes() {
      var por = {};
      if (st.cliente) por[st.cliente] = st.nombre;
      datos.forEach(function (x) { por[x.cliente_id] = x.cliente; });
      cli.opciones(Object.keys(por).map(function (k) { return { id: k, texto: por[k] }; }).sort(function (a, b) { return a.texto.localeCompare(b.texto); }), st.cliente);
    }
    function reabrir() { return cargar(true); }
    m.repintar = reabrir;
    function pintar() {
      if (!datos) return;
      var base = datos.filter(function (x) { return (!st.cliente || x.cliente_id === st.cliente) && (!st.texto || contiene(x, st.texto)); });
      var n = function (e) { return base.filter(function (x) { return x.estado === e; }).length; };
      var fil = base.filter(function (x) { return !st.estado || x.estado === st.estado; });
      U.vaciar(zChips).appendChild(chips([{ id: '', texto: 'Todos', n: base.length }, { id: 'en_consignacion', texto: 'En la calle', n: n('en_consignacion') }, { id: 'vendida', texto: 'Vendidos', n: n('vendida') }, { id: 'devuelta', texto: 'Devueltos', n: n('devuelta') }],
        st.estado, function (e) { st.estado = e; st.ver = TANDA; pintar(); }, 'Filtrar por estado'));
      U.vaciar(tabla).appendChild(P.titulo('Consignaciones de ' + st.periodo.texto, 'historial_consignacion', function () { return [hojaHistorial(fil)]; }));
      tabla.appendChild(P.tabla([
        { t: 'Equipo', prin: true, v: function (x) { return h('span', { class: 'cs-eq-txt' }, h('b', null, x.producto), h('small', null, detalleDe(x))); } },
        { t: 'Cliente', v: function (x) { return x.cliente; } },
        { t: 'Entrega', v: function (x) { return h('span', { class: 'cs-dos' }, x.lote || 'Anterior a la app', h('small', null, U.fecha(x.fecha_entrega))); } },
        { t: 'Precio pactado', n: true, v: function (x) { return h('span', { class: 'cs-dos' }, precioTxt(x), x.precio_venta !== null && x.precio_venta !== x.precio_pactado ? h('small', null, 'vendido en ' + U.cop(x.precio_venta)) : null); } },
        { t: 'Estado', v: function (x) { return h('span', { class: 'cs-dos' }, chipEstado(x), h('small', null, x.estado === 'en_consignacion' ? hace(x.dias) : x.fecha_cierre ? 'el ' + U.fecha(x.fecha_cierre) : '')); } },
        { t: 'Factura', v: function (x) { return x.venta_id ? h('span', { class: 'cs-dos' }, h('button', { type: 'button', class: 'btn-enlace', 'aria-label': 'Ver la factura ' + x.venta_numero, onClick: function () { window.Facturas.abrir(ctx, x.venta_id, { alCambiar: reabrir }); } }, x.venta_numero), x.venta_estado === 'anulada' ? h('small', null, 'anulada') : x.estado === 'devuelta' ? h('small', null, 'el equipo regresó') : x.venta_saldo ? h('small', null, 'debe ' + U.cop(x.venta_saldo)) : null) : ''; } },
        { t: 'Remisión', v: function (x) { return !x.lote ? '' : x.soporte_enviado ? 'Enviada' : 'Sin enviar'; } }
      ], fil.slice(0, st.ver), {
        clic: detalle, claseFila: function (x) { return (x.venta_id ? '' : 'cs-sin-factura ') + (x.lote ? '' : 'cs-sin-lote'); },
        vacio: datos.length ? 'Nada coincide con lo que busca.' : 'No hubo entregas, ventas ni devoluciones de consignación en ' + st.periodo.texto + '. Cambie el periodo.'
      }));
      if (fil.length > st.ver) tabla.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { st.ver += TANDA; pintar(); } }, 'Ver más (' + (fil.length - st.ver) + ')')));
      if (fil.length) tabla.appendChild(h('p', { class: 'nota' }, 'Toque un equipo para ver el detalle. Aparece lo que se entregó, se vendió o se devolvió en ' + st.periodo.texto + '.'));
    }

    function detalle(x) {
      var v = U.modal(x.producto), msg = h('div', { class: 'mensajes' });
      v.dlg.classList.add('cs-dlg', 'cs-ficha');
      v.cuerpo.appendChild(UI.datos([
        ['Estado', estadoTxt(x) + (x.fecha_cierre ? ' el ' + U.fecha(x.fecha_cierre) : sinFecha(x.dias) ? '' : ', ' + hace(x.dias))], ['IMEI / serie', x.imei], ['Cliente', x.cliente], ['Número de entrega', x.lote], ['Entregado el', U.fecha(x.fecha_entrega)],
        ['Precio pactado', precioTxt(x)], ['Vendido en', x.precio_venta === null ? '' : U.cop(x.precio_venta)], ['Factura', x.venta_numero ? x.venta_numero + (x.venta_estado === 'anulada' ? ' (anulada)' : x.estado === 'devuelta' ? ' (el equipo regresó)' : x.venta_saldo ? ' (debe ' + U.cop(x.venta_saldo) + ')' : ' (pagada)') : ''],
        ['Ya abonó', x.abonado ? U.cop(x.abonado) : ''], ['Salió de', x.bodega_origen], ['Entregó', x.usuario], ['Remisión de consignación', x.lote ? (x.soporte_enviado ? 'Enviada' + (x.soporte_fecha ? ' el ' + U.fecha(x.soporte_fecha) : '') : 'Sin enviar') : ''], ['Nota', x.nota]
      ]));
      v.cuerpo.appendChild(msg);
      function boton(texto, id, fn, clase) { v.pie.appendChild(h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-paso': id, onClick: function () { v.cerrar(); fn(); } }, texto)); }
      v.pie.appendChild(h('button', { type: 'button', class: 'btn', 'data-paso': 'ficha', onClick: function () { P.buscarYMostrar(ctx, x.imei, msg); } }, 'Ficha del equipo'));
      if (x.lote) boton('Remisión ' + x.lote, 'remision', function () { window.Docs.abrir(ctx, { tipo: 'consignacion', id: x.lote, alCambiar: reabrir }); });
      if (x.estado === 'en_consignacion') boton('Vendió o devolvió', 'calle', function () { m.calle.sem = ''; m.calle.texto = x.imei; m.calle.sel = {}; m.calle.sel[x.id] = true; m.ver('calle'); }, 'btn-pri');
      if (x.estado === 'vendida' && x.venta_id) boton('Ver la factura ' + x.venta_numero, 'factura', function () { window.Facturas.abrir(ctx, x.venta_id, { alCambiar: reabrir }); }, 'btn-pri');
      if (x.estado === 'devuelta') boton('Volver a entregar', 'entregar', function () { m.entregarEstos([x.equipo_id], x.cliente_id); }, 'btn-pri');
    }
  }

  function hojaHistorial(l) {
    return { nombre: 'Consignaciones', encabezados: ['Entrega', 'Entregado', 'Cliente', 'Equipo', 'IMEI / serie', 'Precio pactado', 'Estado', 'Fecha de cierre', 'Factura', 'Precio de venta', 'Remisión enviada', 'Entregó', 'Nota'],
      filas: l.map(function (x) { return [x.lote, x.fecha_entrega, x.cliente, x.producto, x.imei, P.nv(x.precio_pactado), estadoTxt(x), x.fecha_cierre, x.venta_numero, P.nv(x.precio_venta), x.lote ? (x.soporte_enviado ? 'Sí' : 'No') : '', x.usuario, x.nota]; }) };
  }
})();
