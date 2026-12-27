/* JOTA · nueva venta, facturas y detalle de una factura (window.Facturas). */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui;

  // ---------- textos y piezas que se repiten ----------
  function cuantos(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  function plata(v) { return U.cop(v).replace(/ /g, '\u00a0'); } // para textos largos: el "$" no queda en un renglón y el número en otro
  function equiposTxt(n) { return cuantos(n, 'equipo', 'equipos'); }
  function num(v) { return 'Factura ' + (v.numero || 'sin número'); }
  /** Estado de una factura en palabras (el color solo acompaña). */
  function chipEstado(v) {
    if (v.estado === 'anulada') return U.sem('gris', 'Anulada');
    if (!(v.saldo > 0)) return U.sem('verde', 'Pagada');
    return U.sem(UI.semaforo(v.semaforo || 'amarillo', UI.atraso([v])).color, 'Debe · ' + (v.dias === null ? 'sin fecha' : v.dias ? cuantos(v.dias, 'día', 'días') : 'desde hoy'));
  }
  /** A lo que se anuló o es de antes de la app no hay que enviarle soporte. */
  function sinSoporte(v) { return v.estado === 'anulada' || (v.origen === 'migracion' && !v.soporte_enviado); }
  function chipSoporte(v) { return sinSoporte(v) ? '' : v.soporte_enviado ? U.sem('verde', 'Enviado') : U.sem('gris', 'Falta enviar'); }
  /** IMEI y lo que distingue a un equipo de otro igual. */
  function senas(e) { return [e.imei || e.serie, e.procedencia && e.procedencia !== 'nuevo' ? U.procTxt(e.procedencia) + (e.bateria_pct ? ' ' + e.bateria_pct + ' %' : '') : ''].filter(Boolean).join(' · '); }
  /** Días de la fecha a a la fecha b ('yyyy-mm-dd'). */
  function entre(a, b) { return Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 86400000) || 0; }
  /** aviso: lo que se dice arriba al abrirla, cuando la venta acaba de quedar guardada. */
  function remision(ctx, id, alCambiar, aviso) { Docs.abrir(ctx, { tipo: 'remision', id: id, alCambiar: alCambiar || function () {}, aviso: aviso }); }
  /** Un pago anterior al saldo inicial de la cuenta no la mueve: sin decirlo, parece que la app perdió esa plata. Solo le llega al administrador. */
  function notaCaja(v) {
    var a = v.abonos.filter(function (x) { return x.caja_desde; }), cuentas = a.map(function (x) { return x.medio + ' (' + U.fecha(x.caja_desde) + ')'; }).filter(function (x, i, l) { return l.indexOf(x) === i; });
    return !a.length ? null : h('p', { class: 'nota' }, (a.length === 1 ? 'El pago es anterior' : 'Hay pagos anteriores') + ' al saldo inicial de ' + cuentas.join(' y de ') + ': ' +
      (a.length === 1 ? 'paga la factura, pero no cambia ese saldo, porque ya lo incluía.' : 'pagan la factura, pero no cambian ese saldo, porque ya los incluía.'));
  }
  function ganancia(valor, sobre) {
    return h('b', { class: valor < 0 ? 'negativo' : 'positivo' }, (valor < 0 ? 'Pierde ' : 'Gana ') + U.cop(Math.abs(valor)) + (sobre > 0 ? ' (' + UI.pct(Math.round(Math.abs(valor) / sobre * 1000) / 10) + ')' : ''));
  }

  // ================================================================ NUEVA VENTA
  var BORRADOR = 'venta_borrador'; // sessionStorage, con el prefijo jota_ que pone U.store

  Pantallas.S.ventaNueva = function (ctx) {
    var admin = ctx.admin, root = U.vaciar(ctx.root), vivo = true;
    var st = {
      cliente: null, info: null, lineas: [], tipo: 'credito', venceAMano: false,
      margen: null /* el puesto a mano para esta factura */, base: null /* el que le toca al cliente */, margenTocado: false /* ya escogió % o $: no se le cambia */, redondeo: 10000, unidad: 'pct',
      pagoAuto: null, pagoAMano: false
    };
    var inventario = [], selector = null, pagos = null, margenUI = null, grupos = [], llenando = false;
    ctx.alSalir(function () { vivo = false; clearTimeout(espera); });

    // ---------- 1. cliente y fecha
    var sinClientes = false; // se avisó que la lista no llegó
    function yaHayClientes() { if (sinClientes) { sinClientes = false; ctx.limpiarAvisos(); } }
    var campoCliente = UI.campoTercero(ctx, { tipo: 'cliente', alElegir: function (t) {
      if (t) yaHayClientes(); // ese aviso no puede quedarse encima de la venta guardada
      ponerCliente(t); cambio();
      if (t && selector && !st.lineas.length && window.matchMedia && matchMedia('(pointer: fine)').matches) selector.enfocar(); // con teclado o pistola lectora, lo que sigue es leer los equipos
    } });
    var campoFecha = UI.campoFecha('Fecha de la venta', { alCambiar: function () { calcularVence(); cambio(); } });
    var infoCliente = h('div', { class: 'vta-cliente', 'aria-live': 'polite' });

    function ponerCliente(t) {
      st.cliente = t; st.info = null; sinInfo = false; st.base = null; st.margenTocado = !!st.margen;
      casMargen.poner(false); casFavor.poner(false); // eran decisiones para el cliente anterior
      campoRecibe.cliente(t); aQuien();
      pintarCliente(); calcularVence();
      if (st.lineas.length) pedirPrecios(st.lineas); // cada cliente tiene su margen
      if (t) consultarDeuda(t);
    }
    var sinInfo = false, vencida = 0; // días que lleva vencida la factura más atrasada
    function consultarDeuda(t) {
      return UI.leer('listarVentas', { cliente_id: t.id, estado: 'abierta' }).then(function (r) {
        if (!vivo || st.cliente !== t) return;
        st.info = r.cliente || null; sinInfo = !st.info; vencida = UI.atraso(r.ventas || []);
        pintarCliente(); calcularVence(); refrescar();
      }, function () { if (vivo && st.cliente === t) { sinInfo = true; pintarCliente(); } }); // sin ese dato también se puede vender
    }
    function pintarCliente() {
      U.vaciar(infoCliente);
      var i = st.info;
      if (!i && sinInfo) { infoCliente.appendChild(h('span', { class: 'nota' }, 'No se pudo consultar si debe. ', h('button', { type: 'button', class: 'btn', onClick: function () { sinInfo = false; pintarCliente(); consultarDeuda(st.cliente); } }, 'Intentar de nuevo'))); return; }
      if (!i) { if (st.cliente) infoCliente.appendChild(h('span', { class: 'nota' }, 'Consultando si debe…')); return; }
      if (i.saldo > 0) {
        var x = UI.semaforo(i.semaforo, vencida); // lo mismo que dicen Por cobrar y el estado de cuenta: vence la factura, no el cliente
        infoCliente.appendChild(U.sem(x.color, '● ' + x.texto));
        infoCliente.appendChild(h('span', null, 'Debe ', h('b', null, U.cop(i.saldo)), ' en ' + cuantos(i.facturas, 'factura', 'facturas') + (i.dias === null ? '' : i.facturas === 1 ? ' de hace ' + cuantos(i.dias, 'día', 'días') : '; la más vieja es de hace ' + cuantos(i.dias, 'día', 'días')) + (vencida ? (i.facturas === 1 ? ' y venció hace ' : ' y la más atrasada venció hace ') + cuantos(vencida, 'día', 'días') : '') + '.'));
      } else infoCliente.appendChild(h('span', null, 'No debe nada.'));
      if (i.a_favor > 0) infoCliente.appendChild(h('span', null, 'Tiene ', h('b', { class: 'positivo' }, U.cop(i.a_favor)), ' a favor.'));
      var cupo = Cobros.cupoLinea(i.cupo_cop, i.saldo, i.a_favor);
      if (cupo) infoCliente.appendChild(cupo);
    }

    // ---------- 2. equipos
    var zonaSelector = h('div');
    function sePuedeVender(e) { return e.estado === 'disponible' || e.estado === 'reparacion'; }
    function lineaDe(id) { return st.lineas.filter(function (l) { return l.eq.id === id; })[0] || null; }
    function traerInventario() {
      if (!selector) U.vaciar(zonaSelector).appendChild(h('p', { class: 'nota' }, 'Cargando el inventario…'));
      return UI.equipos().then(function (l) {
        if (!vivo) return;
        inventario = l || [];
        if (selector) { selector.equipos(inventario); return; }
        selector = UI.selectorEquipos({
          equipos: inventario, filtro: sePuedeVender, porTanda: 10, elegido: function (e) { return !!lineaDe(e.id); },
          alDia: traerInventario,
          detalle: function (e) { var d = e.fecha_ingreso ? entre(e.fecha_ingreso, U.hoyISO()) : 0; return d > 30 ? 'lleva ' + d + ' días' : ''; },
          alAgregar: function (e) { agregar([e]); cambio(); }, alQuitar: function (e) { quitar(e.id); cambio(); }
        });
        U.vaciar(zonaSelector).appendChild(selector.nodo);
      }, function (e) {
        if (vivo && !selector) {
          U.vaciar(zonaSelector).appendChild(U.aviso('error', e.message));
          zonaSelector.appendChild(h('div', { style: 'margin-top:8px' }, h('button', { type: 'button', class: 'btn', onClick: function () {
            traerInventario().then(null, function () { /* se vuelve a mostrar el error */ });
            if (sinClientes) campoCliente.traer().then(function () { yaHayClientes(); elDelEnlace(); }, function () { /* sigue el aviso, y el campo ofrece pedirla */ });
          } }, 'Intentar de nuevo')));
        }
        throw e;
      });
    }
    /** datos: {id: {precio, aMano, margen}} cuando vienen de un borrador. alFinal: sin volver a dibujar las líneas que ya están, porque puede estar escribiendo en una. */
    function agregar(equipos, datos, alFinal) {
      var nuevas = equipos.filter(function (e) { return !lineaDe(e.id); }).map(function (e) {
        var d = (datos && datos[e.id]) || {};
        return { eq: e, cot: null, sinCotizar: false, precio: d.precio || null, aMano: !!d.aMano, margen: d.margen || null, de: st.cliente ? st.cliente.id : '' }; // de: para qué cliente es ese precio
      });
      if (!nuevas.length) return;
      st.lineas = st.lineas.concat(nuevas);
      if (alFinal && st.lineas.length > nuevas.length) {
        nuevas.forEach(function (l) { zonaLineas.appendChild(h('div', { class: 'vta-grupo' }, crearLinea(l))); });
        tituloLineas.textContent = 'Lo que lleva · ' + equiposTxt(st.lineas.length);
      } else pintarLineas();
      pedirPrecios(nuevas);
    }
    function quitar(id) { st.lineas = st.lineas.filter(function (l) { return l.eq.id !== id; }); pintarLineas(); }

    // ---------- precios sugeridos: los agregados seguidos van en una sola consulta
    var pendientes = {}, espera = null;
    function pedirPrecios(lineas) {
      lineas.forEach(function (l) { pendientes[l.eq.id] = true; l.sinCotizar = false; l.cotizando = true; refrescarLinea(l, escribiendo(l)); });
      clearTimeout(espera);
      espera = setTimeout(cotizar, 300);
    }
    function cotizar() {
      var ids = Object.keys(pendientes).filter(lineaDe), para = st.cliente ? st.cliente.id : '';
      pendientes = {};
      if (!ids.length) return;
      API.llamar('cotizar', { cliente_id: para, equipos: ids }).then(function (r) {
        if (!vivo || para !== (st.cliente ? st.cliente.id : '')) return; // cambió el cliente: ya va otra consulta con todos
        st.redondeo = r.redondeo || 10000;
        r.equipos.forEach(function (q) {
          var l = lineaDe(q.id);
          if (admin) st.base = { tipo: q.margen_tipo, valor: q.margen_valor, origen: q.margen_origen };
          if (!l) return;
          l.cot = q; l.cotizando = false; l.de = para;
          if (!l.aMano) l.precio = sugerido(l);
        });
        pintarMargen();
        if (unidadMargen() !== st.unidad) pintarLineas(); else st.lineas.forEach(function (l) { refrescarLinea(l, escribiendo(l)); }); // cada línea, en % o en pesos como el margen del cliente
        guardar.yaLlego('Ya llegaron los precios. Revíselos y toque "Guardar venta".'); refrescar();
        guardarBorrador();
      }, function (e) {
        if (!vivo || para !== (st.cliente ? st.cliente.id : '')) return; // igual: ya va otra consulta
        ids.forEach(function (id) {
          var l = lineaDe(id);
          if (!l) return;
          // El precio que calculó la app para el cliente anterior no se queda como si fuera el de este. El escrito a mano, o con un margen escrito, sí.
          if (l.de !== para && !l.aMano && !l.margen && !(st.margen && costoRef(l) !== null)) l.precio = l.cot = null;
          l.sinCotizar = e.message; l.cotizando = false; refrescarLinea(l, escribiendo(l));
        });
        pintarMargen(); guardar.yaLlego('No llegaron los precios. En cada equipo puede escribirlo o volver a pedirlo.'); refrescar(); guardarBorrador();
      });
    }
    /** Costo sobre el que va el margen: el mayor entre lo que costó y reponerlo hoy. null si no se conoce o si es el asistente. */
    function costoRef(l) { var c = l.cot; return admin && c && c.costo_ref !== null && c.costo_ref !== undefined ? c.costo_ref : null; }
    function sugerido(l) {
      var ref = costoRef(l), m = l.margen || st.margen;
      return ref !== null && m ? UI.precioCon(ref, m, st.redondeo) : l.cot ? l.cot.sugerido : null;
    }

    // ---------- 3. lo que lleva
    var zonaLineas = h('div', { class: 'vta-lineas' }), tituloLineas = h('h2', { style: 'margin:0' }, 'Lo que lleva');
    var zonaMargen = h('div', { class: 'vta-margen oculto' }), notaMargen = h('span', { class: 'campo-nota' });
    var casMargen = UI.casilla('Dejar este margen para el cliente', false, function () { cambio(); });

    function unidadMargen() { var b = margenUI && margenUI.nodo.querySelector('.seg [aria-pressed="true"]'); return b ? b.getAttribute('data-id') : 'pct'; }
    function pintarMargen() {
      if (!admin) return;
      zonaMargen.classList.toggle('oculto', !st.lineas.some(function (l) { return costoRef(l) !== null; }));
      if (!st.base) return;
      if (!margenUI) {
        var ini = st.margen || st.base;
        margenUI = UI.campoMargen('Margen de esta factura', { tipo: ini.tipo, valor: ini.valor, alCambiar: ponerMargen });
        zonaMargen.insertBefore(margenUI.nodo, zonaMargen.firstChild);
      } else if (!st.margenTocado) margenUI.poner(st.base.tipo, st.base.valor);
      textoMargen();
    }
    function textoMargen() {
      if (!st.base) return;
      var o = st.base.origen, quien = st.cliente ? st.cliente.nombre : '';
      var vacio = !!margenUI && !margenUI.valor(), base = UI.margenTxt(st.base.tipo, st.base.valor);
      notaMargen.textContent = vacio ? 'Escriba el margen. Mientras tanto los precios van con el normal: ' + base + '.' : (st.margen ? 'Solo para esta factura. Lo normal es ' + base + '.'
        : o === 'cliente' ? 'Es el margen de ' + quien + '.' : o === 'socio' ? 'Es el margen de los socios.' : 'Es el margen general.') +
        (st.lineas.some(function (l) { var r = costoRef(l); return r !== null && r > l.cot.costo_conocido; }) ? ' Se suma a lo que cuesta reponer cada equipo hoy.' : '');
      casMargen.nodo.classList.toggle('oculto', !st.margen || !st.cliente);
      casMargen.nodo.lastChild.textContent = 'Dejar este margen para ' + (quien || 'el cliente');
      if (!st.margen) casMargen.poner(false);
    }
    /** El margen de la factura recalcula al instante todos los precios (también los que se habían cambiado a mano). */
    function ponerMargen(m) {
      st.margenTocado = true;
      st.margen = m && st.base && m.tipo === st.base.tipo && m.valor === st.base.valor ? null : m;
      st.lineas.forEach(function (l) { if (costoRef(l) === null) return; l.margen = null; l.aMano = false; l.precio = sugerido(l); });
      if (unidadMargen() !== st.unidad) pintarLineas(); else st.lineas.forEach(function (l) { refrescarLinea(l); });
      textoMargen(); cambio();
    }

    function pintarLineas() {
      U.vaciar(zonaLineas); grupos = [];
      st.unidad = unidadMargen();
      tituloLineas.textContent = 'Lo que lleva' + (st.lineas.length ? ' · ' + equiposTxt(st.lineas.length) : '');
      if (!st.lineas.length) { zonaLineas.appendChild(h('p', { class: 'vacio', style: 'margin:0' }, 'Todavía no hay equipos. Escanéelos o tóquelos en el inventario.')); pintarMargen(); return; }
      st.lineas.forEach(function (l) {
        var k = l.eq.producto_id + '|' + l.eq.procedencia, g = grupos.filter(function (x) { return x.k === k; })[0];
        if (!g) { g = { k: k, lineas: [] }; grupos.push(g); }
        g.lineas.push(l);
      });
      grupos.forEach(function (g) {
        var n = g.lineas.length, caja = h('div', { class: 'vta-grupo' });
        if (n > 1) { // varios iguales: un solo precio para todos
          g.campo = UI.campoDinero('Mismo precio para los ' + n, { ejemplo: 'Precios distintos', alCambiar: function (v) {
            g.lineas.forEach(function (l) { l.precio = v; l.aMano = true; l.margen = null; refrescarLinea(l); });
            cambio();
          } });
          g.campo.input.setAttribute('aria-label', 'Mismo precio para los ' + n + ' ' + g.lineas[0].eq.producto);
          caja.appendChild(h('div', { class: 'vta-grupo-cab', 'data-grupo': g.lineas[0].eq.producto_id }, h('b', null, n + ' × ' + g.lineas[0].eq.producto), g.campo.nodo));
        }
        g.lineas.forEach(function (l) { caja.appendChild(crearLinea(l, n > 1)); });
        zonaLineas.appendChild(caja);
      });
      pintarMargen();
    }
    function crearLinea(l, enGrupo) {
      var e = l.eq, quien = e.producto + ' ' + e.imei, enPesos = st.unidad === 'cop';
      l.ui = {
        precio: UI.campoDinero('Precio', { valor: l.precio, alCambiar: function (v) { l.precio = v; l.aMano = true; l.margen = null; refrescarLinea(l, 'precio'); cambio(); } }),
        margen: !admin ? null : UI.campoDinero('Margen', { decimales: enPesos ? 0 : 2, prefijo: enPesos ? '$' : '', sufijo: enPesos ? '' : '%', negativo: true, alCambiar: function (v) {
          if (v === null) return; // borró para escribir otro: el precio espera
          l.margen = { tipo: st.unidad, valor: v }; l.aMano = false; l.precio = sugerido(l); refrescarLinea(l, 'margen'); cambio();
        } }),
        texto: h('div', { class: 'vta-linea-txt' }), avisos: h('div', { class: 'vta-linea-avisos' })
      };
      l.ui.precio.input.setAttribute('aria-label', 'Precio de ' + quien);
      if (l.ui.margen) l.ui.margen.input.setAttribute('aria-label', 'Margen de ' + quien);
      var nodo = h('div', { class: 'vta-linea', 'data-linea': e.id },
        h('div', { class: 'vta-linea-eq' }, enGrupo ? null : h('b', null, e.producto), h('small', null, [senas(e), e.bodega].filter(Boolean).join(' · '))),
        h('button', { type: 'button', class: 'vta-x', 'aria-label': 'Quitar ' + quien, onClick: function () { quitar(e.id); if (selector) selector.refrescar(); cambio(); } }, '×'),
        h('div', { class: 'vta-linea-campos' }, l.ui.precio.nodo, l.ui.margen ? l.ui.margen.nodo : null), l.ui.texto, l.ui.avisos);
      refrescarLinea(l);
      return nodo;
    }
    /** El campo de la línea en el que la persona ya escribió y todavía está: lo que llega en ese momento no se lo toca. */
    function escribiendo(l) {
      var en = document.activeElement, u = l.ui || {};
      return l.aMano && u.precio && en === u.precio.input ? 'precio' : l.margen && u.margen && en === u.margen.input ? 'margen' : '';
    }
    /** Vuelve a escribir los números de una línea. `desde` = el campo que se está escribiendo, para no tocarlo. */
    function refrescarLinea(l, desde) {
      if (!l.ui) return;
      var c = l.cot, ref = costoRef(l), sug = sugerido(l), t = U.vaciar(l.ui.texto), a = U.vaciar(l.ui.avisos);
      function avisar(tipo, texto, boton) { a.appendChild(h('div', { class: 'aviso ' + tipo }, texto, boton || null)); }
      l.ui.precio.input.placeholder = l.cotizando ? 'Calculando…' : 'Escriba el precio';
      if (l.cotizando && l.precio && !l.aMano) t.appendChild(h('span', null, 'Calculando el precio para este cliente…'));
      if (desde !== 'precio') l.ui.precio.poner(l.precio);
      if (l.ui.margen) {
        l.ui.margen.nodo.classList.toggle('oculto', ref === null);
        if (desde !== 'margen' && ref !== null) l.ui.margen.poner(!l.precio ? null : st.unidad === 'cop' ? l.precio - ref : Math.round((l.precio - ref) / ref * 10000) / 100);
      }
      if (ref !== null) {
        t.appendChild(h('span', null, 'Costó ' + plata(c.costo_conocido) + (l.eq.costo_estimado ? ' (estimado)' : '') + (ref > c.costo_conocido ? ' · reponerlo hoy ' + plata(ref) : '')));
        if (l.precio) t.appendChild(ganancia(l.precio - c.costo_conocido, c.costo_conocido));
      }
      if (sug && l.precio && l.precio !== sug) {
        t.appendChild(h('button', { type: 'button', class: 'btn-enlace', onClick: function () { l.precio = sug; l.aMano = false; refrescarLinea(l); cambio(); } }, 'Volver al sugerido: ' + U.cop(sug)));
        if (!admin && l.precio < sug) avisar('adv', 'Está ' + U.cop(sug - l.precio) + ' por debajo del precio sugerido.');
      }
      var enLista = c ? c.precio_lista || c.precio_en_lista : null; // el que el cliente pudo ver en la lista compartida: el fijo o el del más costoso de los iguales
      if (enLista && l.precio && l.precio !== enLista && enLista !== sug) {
        t.appendChild(h('button', { type: 'button', class: 'btn-enlace', onClick: function () { l.precio = enLista; l.aMano = true; l.margen = null; refrescarLinea(l); cambio(); } }, 'Cobrar el de la lista: ' + U.cop(enLista)));
      }
      if (l.fuera) avisar('error', 'Ya no está disponible. Quítelo de la lista.');
      if (l.precio && c && c.minimo && l.precio < c.minimo) avisar('adv', 'Queda por debajo de la ganancia protegida: lo mínimo es ' + U.cop(c.minimo) + '.');
      else if (l.precio && l.precio < 100000) avisar('adv', 'Revise el precio: ¿le faltan ceros?');
      else if (l.precio > (sug ? sug * 3 : 60000000)) avisar('adv', 'Revise el precio: ¿le sobra un cero?');
      var viejo = !!c && c.origen_precio === 'lista' && !!l.precio && l.precio === sug; // sin costo y sin precio fijo se sugiere el que venía en la carga inicial
      if (c && admin && ref === null) avisar('adv', 'No tiene costo cargado: no se puede saber cuánto gana ni proteger el precio.' + (viejo ? ' El sugerido es el de la carga inicial y puede estar viejo: revíselo.' : ''));
      if (viejo && !admin) avisar('adv', 'Este precio es el de la carga inicial y puede estar viejo. Confírmelo con el administrador.');
      if (c && !sug && !admin) avisar('adv', 'No tiene precio sugerido. Pregúntele el precio al administrador.');
      if (l.eq.estado === 'reparacion') avisar('adv', 'Está en servicio técnico. Al guardar se le pedirá confirmar.');
      if (l.sinCotizar) avisar('adv', 'No se pudo traer el precio sugerido. Escríbalo a mano o ', h('button', { type: 'button', class: 'btn-enlace', onClick: function () { pedirPrecios([l]); refrescarLinea(l); } }, 'inténtelo otra vez.'));
    }

    // ---------- 4. forma de pago
    var segTipo = UI.segmento('Forma de pago', [{ id: 'credito', texto: 'Crédito' }, { id: 'contado', texto: 'Contado' }], { valor: 'credito', alCambiar: function (t) { ponerTipo(t); cambio(); } });
    var campoVence = UI.campoFecha('Vence', { vacia: true, futura: true, alCambiar: function (v) { st.venceAMano = !!v; calcularVence(); cambio(); } });
    var notaVence = h('span', { class: 'campo-nota' });
    campoVence.nodo.appendChild(notaVence);
    var plazos = h('div', { class: 'vta-plazos', role: 'group', 'aria-label': 'Plazo' }, [8, 15, 30].map(function (n) {
      return h('button', { type: 'button', class: 'chip', onClick: function () { campoVence.poner(UI.masDias(campoFecha.valor() || U.hoyISO(), n)); st.venceAMano = true; calcularVence(); cambio(); } }, n + ' días');
    }));
    var casAbono = UI.casilla('Deja un abono ahora', false, function (si) { if (si) asegurarPagos(); if (pagos) pagos.vaciar(); refrescar(); });
    var casFavor = UI.casilla('Usar su saldo a favor', false, function () { cambio(); });
    var zonaCredito = h('div', { class: 'pila' }, h('div', { class: 'vta-vence' }, campoVence.nodo, plazos), casAbono.nodo), zonaPagos = h('div', { class: 'pila' });
    var btnTotal = h('button', { type: 'button', class: 'btn', onClick: function () { st.pagoAMano = false; st.pagoAuto = null; refrescar(); } }, 'Poner el total');
    var campoRecibe = UI.campoRecibe({ alCambiar: function () { guardarBorrador(); } });
    var campoObs = UI.campoTexto('Observación (opcional)', { largo: true, max: 500, ejemplo: 'Dónde se entrega, accesorios…', nota: 'Sale en la remisión del cliente.', alCambiar: function () { guardarBorrador(); } });

    // ---------- soporte por WhatsApp: la remisión en PDF
    var soporte = UI.envioSoporte(ctx, { formato: 'PDF', donde: 'la factura', alCambiar: function () { guardarBorrador(); }, alAgregar: function (t) {
      var antes = st.cliente, otras = ['margen_tipo', 'margen_valor', 'plazo_dias', 'nivel_precio', 'cupo_cop'].some(function (k) { return String(lleno(t[k])) !== String(lleno(antes[k])); });
      Object.assign(antes, t); // es la misma ficha de la lista: al volver a elegirlo ya sale con su número
      campoCliente.poner(t.id);
      if (otras) { st.margenTocado = !!st.margen; if (st.lineas.length) pedirPrecios(st.lineas); consultarDeuda(antes); } // en esa misma ventana también se le cambia el margen, el plazo o el cupo: se piden otra vez, sin tocar lo que ya se decidió en esta venta
      cambio();
    } });
    function lleno(x) { return x === undefined || x === null ? '' : x; }
    function aQuien() { soporte.cliente(st.cliente ? { id: st.cliente.id, nombre: st.cliente.nombre, telefono: st.cliente.telefono_whatsapp || '' } : null); }

    function total() { return st.lineas.reduce(function (s, l) { return s + (l.precio || 0); }, 0); }
    /** Saldo a favor que se va a usar: a crédito lo aplica solo el servidor; de contado, si marcan la casilla. */
    function favor() { var f = st.info ? st.info.a_favor : 0; return st.tipo === 'credito' || casFavor.valor() ? Math.min(f, total()) : 0; }
    function porPagar() { return st.tipo === 'contado' ? total() - favor() : total(); }
    function pagado() { return pagos && (st.tipo === 'contado' || casAbono.valor()) ? pagos.sumaCop() : 0; }

    function ponerTipo(t) {
      st.tipo = t;
      if (t === 'contado') { asegurarPagos(); st.pagoAMano = false; st.pagoAuto = null; }
      if (pagos) pagos.vaciar();
      casAbono.poner(false);
      refrescar();
    }
    function calcularVence() {
      var plazo = st.info ? st.info.plazo_dias : st.cliente ? U.num(st.cliente.plazo_dias) : 0, f = campoFecha.valor();
      if (!st.venceAMano) campoVence.poner(plazo && f ? UI.masDias(f, plazo) : '');
      var d = campoVence.valor() && f ? entre(f, campoVence.valor()) : null;
      notaVence.textContent = d === null ? 'Vacío: el plazo normal del cliente.' : d < 0 ? 'Es antes de la fecha de la venta.' : 'A ' + cuantos(d, 'día', 'días') + (st.venceAMano ? '.' : ', el plazo de ' + (st.cliente ? st.cliente.nombre : 'este cliente') + '.');
    }
    /** Los medios de pago y la tasa se consultan solo cuando hacen falta. */
    function asegurarPagos() {
      if (pagos) return;
      pagos = UI.campoPagos({ total: porPagar, credito: function () { return st.tipo === 'credito'; }, alCambiar: function () {
        if (llenando || !pagos) return;
        var varios = pagos.nodo.querySelectorAll('.pago-fila').length > 1;
        st.pagoAMano = varios || Math.abs(pagos.sumaCop() - (st.pagoAuto || 0)) >= 1000; // al pasar a USDT se mueven unos pesos: eso no es haber escrito otra cosa
        U.vaciar(msg); pintarPago(); pintarBarra();
        guardarBorrador();
      } });
      zonaPagos.appendChild(pagos.nodo);
    }
    /** De contado y mientras no escriban otra cosa, el pago es todo lo que falta. */
    function pintarPago() {
      var contado = st.tipo === 'contado', debe = porPagar(), f = st.info ? st.info.a_favor : 0;
      zonaCredito.classList.toggle('oculto', contado);
      casFavor.nodo.classList.toggle('oculto', !contado || !(f > 0));
      casFavor.nodo.lastChild.textContent = 'Usar su saldo a favor (' + U.cop(f) + ')';
      zonaPagos.classList.toggle('oculto', contado ? debe <= 0 && st.lineas.length > 0 : !casAbono.valor());
      if (contado && pagos && !st.pagoAMano && st.pagoAuto !== debe) {
        st.pagoAuto = debe; llenando = true;
        try { pagos.llenar(debe || null); } finally { llenando = false; }
      }
      btnTotal.textContent = 'Poner el total (' + U.cop(debe) + ')';
      btnTotal.classList.toggle('oculto', !contado || !pagos || !st.pagoAMano || !debe || pagos.sumaCop() === debe || pagos.nodo.querySelectorAll('.pago-fila').length > 1);
      if (pagos) pagos.refrescar();
    }

    // ---------- 5. total y guardar
    var barTotal = h('div', { class: 'total' }), barDet = h('div', { class: 'vta-barra-det' }), msg = h('div', { class: 'mensajes vta-msg' });
    var guardar = UI.botonGuardar('Guardar venta', { accion: 'crearVenta', clase: 'btn-pri btn-grande', msg: msg, datos: datos, alFallar: noSePudo, alGuardar: function (v, repetida) {
      vivo = false; clearTimeout(espera); // unos precios que lleguen tarde no deben volver a armar el borrador de una venta ya guardada
      var b = U.store.get(BORRADOR);
      if (!oferta && b && b.de === esta) U.store.del(BORRADOR); // con la oferta a la vista, o si mientras se guardaba salió y empezó otra, lo guardado es de otra venta
      listo(v, repetida);
    } });
    guardar.setAttribute('data-guardar-venta', '1');
    /** Llegó lo de ahora: el inventario, los clientes y lo que debe el elegido. Lo que está armando no se toca; el equipo que ya no se pueda vender queda marcado. */
    ctx.ponerAlDia = function () {
      if (!vivo) return Promise.resolve(); // ya la guardó
      return Promise.all([traerInventario().then(function () {
        st.lineas.forEach(function (l) {
          var e = inventario.filter(function (x) { return x.id === l.eq.id; })[0], margen = l.ui.margen;
          l.fuera = !e || !sePuedeVender(e);
          if (e) { l.eq = e; zonaLineas.querySelector('[data-linea="' + e.id + '"] small').textContent = [senas(e), e.bodega].filter(Boolean).join(' · '); }
          l.ui.margen = null; refrescarLinea(l, 'precio'); l.ui.margen = margen; // solo sus avisos: el precio y el margen quedan como los escribió
        });
        losDelEnlace(true);
      }), campoCliente.traer().then(function (l) {
        yaHayClientes();
        if (st.cliente) l.forEach(function (t, i) { if (t.id === st.cliente.id) l[i] = Object.assign(st.cliente, t); }); // su ficha (teléfono, plazo…), que sigue siendo la misma de la lista
        aQuien();
        if (!campoCliente.input.value) elDelEnlace();
      }), st.cliente && consultarDeuda(st.cliente)]);
    };
    /** Si el servidor no deja guardar (otra persona vendió el equipo hace un segundo), se vuelve a leer el inventario y se marca cuál fue. */
    function noSePudo(e) {
      if (e.code === 'RED' || e.code === 'AUTH') return; // no se sabe si quedó: si quedó, esos equipos ya figuran vendidos, pero en esta misma venta
      traerInventario().then(function () {
        st.lineas.forEach(function (l) { var e = inventario.filter(function (x) { return x.id === l.eq.id; })[0]; l.fuera = !e || !sePuedeVender(e); refrescarLinea(l); });
      }, function () { /* sin señal: el mensaje del servidor ya dice qué pasó */ });
    }

    function pintarBarra() {
      var n = st.lineas.length, t = total(), gana = 0, costo = 0, sinCosto = 0, det = [];
      barTotal.textContent = U.cop(t);
      U.vaciar(barDet);
      if (!n) { barDet.textContent = st.cliente ? 'Agregue los equipos que lleva.' : 'Elija el cliente y agregue los equipos.'; return; }
      det.push(h('span', null, equiposTxt(n)));
      if (admin) {
        st.lineas.forEach(function (l) { if (costoRef(l) === null) sinCosto++; else if (l.precio) { gana += l.precio - l.cot.costo_conocido; costo += l.cot.costo_conocido; } });
        if (costo) det.push(ganancia(gana, costo));
        if (sinCosto && st.lineas.every(function (l) { return l.cot; })) det.push(h('span', null, sinCosto === n ? 'sin costo cargado' : 'sin contar ' + sinCosto + ' sin costo'));
      }
      var falta = t - favor() - pagado();
      det.push(h('span', null, st.tipo === 'credito' ? 'queda debiendo ' + U.cop(Math.max(falta, 0)) : falta > 0 && !cuadraUsdt(falta) ? 'falta pagar ' + U.cop(falta) : porPagar() > 0 && pagos && !pagos.valor() ? 'falta el medio de pago' : 'pago completo'));
      det.forEach(function (x) { barDet.appendChild(x); });
    }
    /** Al pasar pesos a USDT se pierden unos pesos: el servidor completa diferencias de menos de $1.000, solo si hay un pago en USDT. */
    function cuadraUsdt(falta) { var p = pagos ? pagos.valor() : null; return Math.abs(falta) < 1000 && !!p && p.some(function (x) { return x.tasa; }); }

    /** Repinta lo que depende de los precios. */
    function refrescar() {
      grupos.forEach(function (g) {
        if (!g.campo || document.activeElement === g.campo.input) return;
        var p = g.lineas[0].precio;
        g.campo.poner(g.lineas.every(function (l) { return l.precio === p; }) ? p : null);
      });
      pintarPago(); pintarBarra();
    }
    /** Algo cambió por mano de la persona: el error que hubiera ya no aplica y el borrador se pone al día. */
    function cambio() { U.vaciar(msg); refrescar(); if (oferta && st.lineas.length) { oferta.remove(); oferta = null; } guardarBorrador(); }

    /** Corta con el mensaje y lleva al campo que falta: con muchos equipos no hay que salir a buscarlo. */
    function pedir(falta, mensaje, campo) {
      if (falta && campo) { campo.scrollIntoView({ block: 'center' }); campo.focus({ preventScroll: true }); }
      UI.falta(falta, mensaje);
    }
    function datos() {
      pedir(!st.cliente, 'Elija el cliente.', campoCliente.input);
      pedir(!campoFecha.valor(), 'Escriba la fecha de la venta completa: día, mes y año.', campoFecha.input); // vacía, el servidor pondría la de hoy sin avisar
      UI.falta(!st.lineas.length, 'Agregue al menos un equipo.');
      // Con el precio del cliente en camino no se guarda el de antes, salvo que lo hayan escrito a mano.
      UI.falta(st.lineas.some(function (l) { return l.cotizando && !l.aMano; }), 'Espere un segundo: se están calculando los precios.');
      st.lineas.forEach(function (l) { pedir(!l.precio, 'Escriba el precio de ' + l.eq.producto + ' (' + l.eq.imei + ').', l.ui.precio.input); });
      var contado = st.tipo === 'contado', p = [];
      if (contado && porPagar() > 0) {
        p = pagos.valor();
        pedir(!p || !p.length, 'Complete el pago: elija el medio de pago y escriba el valor.', pagos.nodo.querySelector('select'));
        var falta = porPagar() - pagos.sumaCop();
        UI.falta(falta > 0 && !cuadraUsdt(falta), 'Faltan ' + U.cop(falta) + ' por pagar. Agregue otro medio de pago o cámbiela a crédito.');
      } else if (!contado && casAbono.valor()) {
        p = pagos.valor();
        pedir(!p || !p.length, 'Complete el abono (medio de pago y valor) o quite esa casilla.', pagos.nodo.querySelector('select'));
      }
      UI.falta(!contado && campoVence.valor() && campoVence.valor() < campoFecha.valor(), 'La factura no puede vencer antes de la fecha de la venta.');
      var d = {
        cliente_id: st.cliente.id, fecha: campoFecha.valor(), tipo: st.tipo, observacion: campoObs.valor(), recibe: campoRecibe.valor(), pagos: p, usar_a_favor: contado && favor() > 0,
        lineas: st.lineas.map(function (l) { var x = { equipo_id: l.eq.id, precio_cop: l.precio }; if (l.margen) { x.margen_tipo = l.margen.tipo; x.margen_valor = l.margen.valor; } return x; })
      };
      if (!contado) d.vence = campoVence.valor();
      if (admin && st.margen) { d.margen_tipo = st.margen.tipo; d.margen_valor = st.margen.valor; d.guardar_margen = casMargen.valor(); }
      return d;
    }

    // ---------- borrador: si sale con la venta a medias, no se pierde
    var oferta = null, retomando = false, esta = API.nuevaOp(); // esta: la marca de esta venta en su borrador
    function guardarBorrador() {
      if (oferta || retomando) return; // lo guardado sigue siendo la venta anterior, hasta que decida qué hacer con ella o termine de armarse
      if (!st.cliente && !st.lineas.length) { U.store.del(BORRADOR); return; }
      var solo = st.tipo === 'contado' && !st.pagoAMano; // el valor es todo el total y se pone solo: se guarda nada más con qué paga
      var pago = !pagos || (st.tipo !== 'contado' && !casAbono.valor()) ? [] : pagos.escrito().map(function (p) { return solo ? { medio_id: p.medio_id, tasa: p.tasa } : p; });
      U.store.set(BORRADOR, {
        de: esta, usuario: ctx.usuario.email, cuando: U.ahoraISO(), cliente_id: st.cliente ? st.cliente.id : '', cliente: st.cliente ? st.cliente.nombre : '', fecha: campoFecha.valor(), tipo: st.tipo,
        vence: st.venceAMano ? campoVence.valor() : '', observacion: campoObs.valor(), recibe: campoRecibe.valor(), margen: st.margen, guardar_margen: casMargen.valor(), pagos: pago, pago_a_mano: st.pagoAMano, usar_a_favor: casFavor.valor(), sin_soporte: !soporte.valor(),
        lineas: st.lineas.map(function (l) { return { id: l.eq.id, precio: l.cotizando && !l.aMano ? null : l.precio, aMano: l.aMano, margen: l.margen }; }) // el que se está calculando puede ser todavía el de otro cliente
      });
    }
    function ofrecerBorrador() {
      var b = U.store.get(BORRADOR);
      if (!b) return;
      if (b.usuario !== ctx.usuario.email) { U.store.del(BORRADOR); return; } // otra persona entró en este mismo navegador: no ve la venta ni el margen de la anterior
      oferta = h('div', { class: 'aviso info vta-oferta', 'data-borrador': '1' },
        h('span', null, 'Tiene una venta sin terminar: ', h('b', null, [b.cliente || 'sin cliente', b.lineas.length ? equiposTxt(b.lineas.length) : 'sin equipos'].join(', ')), ' (' + U.fecha(b.cuando) + ').'),
        h('span', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { oferta.remove(); oferta = null; retomar(b); } }, 'Seguir con esa'),
          h('button', { type: 'button', class: 'btn', onClick: function () { oferta.remove(); oferta = null; U.store.del(BORRADOR); } }, 'Descartarla')));
      root.insertBefore(oferta, root.firstChild);
    }
    function retomar(b) {
      retomando = true; esta = b.de || esta;
      campoFecha.poner(b.fecha || U.hoyISO()); campoObs.poner(b.observacion); campoRecibe.poner(b.recibe); soporte.poner(!b.sin_soporte);
      st.margen = admin ? b.margen : null; st.margenTocado = !!st.margen;
      if (st.margen && margenUI) margenUI.poner(st.margen.tipo, st.margen.valor);
      segTipo.poner(b.tipo); ponerTipo(b.tipo);
      if (b.vence) { st.venceAMano = true; campoVence.poner(b.vence); }
      // lo que no había llegado por falta de señal se vuelve a pedir
      var clientes = campoCliente.listo.then(null, function () { return UI.terceros('cliente').then(function (l) { campoCliente.items(l); }); });
      Promise.all([clientes, inventarioListo.then(null, function () { return selector || traerInventario(); })]).then(function () {
        if (!vivo) return;
        st.lineas = []; ctx.params = {}; // si llegó con otros equipos (desde Precio sugerido o la ficha del cliente), no se mezclan con los de esa venta
        campoCliente.poner(b.cliente_id);
        ponerCliente(campoCliente.item());
        casMargen.poner(b.guardar_margen);
        var d = {}, hay = [];
        b.lineas.forEach(function (x) { d[x.id] = x; var e = inventario.filter(function (y) { return y.id === x.id && sePuedeVender(y); })[0]; if (e) hay.push(e); });
        if (hay.length) agregar(hay, d); else pintarLineas();
        casFavor.poner(!!b.usar_a_favor);
        if (b.pagos && b.pagos.length) {
          if (b.tipo !== 'contado') casAbono.poner(true);
          asegurarPagos(); st.pagoAMano = !!b.pago_a_mano; pagos.poner(b.pagos);
        }
        retomando = false;
        selector.refrescar(); cambio();
        if (!hay.length && b.lineas.length) ctx.avisar('adv', 'Ninguno de los equipos de esa venta está disponible. Si se cortó el internet al guardarla, es posible que sí haya quedado: búsquela en Ventas › Facturas antes de volver a hacerla.');
        else if (hay.length < b.lineas.length) ctx.avisar('adv', cuantos(b.lineas.length - hay.length, 'equipo de esa venta ya no está disponible y se quitó.', 'equipos de esa venta ya no están disponibles y se quitaron.'));
      }).then(null, function () { retomando = false; if (vivo) ofrecerBorrador(); }); // el error ya se mostró: la venta sigue guardada y se vuelve a ofrecer
    }

    // ---------- después de guardar
    function listo(v, repetida) {
      var enviar, siguiente;
      U.vaciar(root); window.scrollTo(0, 0);
      function otra() { if (location.hash.indexOf('?') >= 0) ctx.ir(ctx.sec, ctx.op); else Pantallas.S.ventaNueva(ctx); }
      if (!v) { // el guardado quedó, pero la respuesta se perdió con la señal
        root.appendChild(h('section', { class: 'card pila vta-listo' }, h('h2', null, 'La venta quedó guardada'), h('p', { class: 'nota' }, 'Búsquela en Facturas para enviar la remisión.'),
          h('div', { class: 'vta-listo-botones' }, h('button', { type: 'button', class: 'btn btn-pri btn-grande', onClick: function () { ctx.ir('ventas', 'facturas'); } }, 'Ver facturas'), h('button', { type: 'button', class: 'btn btn-grande', onClick: otra }, 'Otra venta'))));
        return;
      }
      function verRemision(aviso) { remision(ctx, v.id, function (x) { pintarEnvio(x.soporte_enviado); }, aviso); }
      function pintarEnvio(ya) {
        enviar.textContent = ya ? 'Soporte enviado ✓' : 'Enviar soporte por WhatsApp';
        enviar.classList.toggle('btn-pri', !ya); siguiente.classList.toggle('btn-pri', ya); // con el soporte enviado, lo que sigue es otra venta
      }
      enviar = h('button', { type: 'button', class: 'btn btn-grande', 'data-enviar-soporte': '1', onClick: function () { verRemision(); } });
      siguiente = h('button', { type: 'button', class: 'btn btn-grande', onClick: otra }, 'Otra venta');
      pintarEnvio(false);
      root.appendChild(h('section', { class: 'card vta-listo', 'data-venta-guardada': v.id, role: 'status' },
        h('div', { class: 'vta-listo-ok' }, repetida ? 'Esta venta ya estaba guardada: no se repitió' : 'Venta guardada'),
        h('div', { class: 'vta-listo-num' }, h('small', null, 'Factura'), h('b', null, v.numero)),
        h('div', { class: 'vta-listo-txt' }, h('b', null, v.cliente), h('span', null, equiposTxt(v.equipos) + ' · ' + U.cop(v.total_cop))),
        h('div', null, v.saldo > 0 ? ['Queda debiendo ', h('b', null, U.cop(v.saldo)), v.vence ? ['. Vence el ', h('span', { class: 'vta-junto' }, U.fecha(v.vence) + '.')] : '.'] : 'Quedó pagada.'),
        v.saldo_cliente > v.saldo ? h('div', { class: 'nota' }, v.saldo > 0 ? 'Con las facturas de antes debe ' + U.cop(v.saldo_cliente) + ' en total.' : 'De facturas de antes debe ' + U.cop(v.saldo_cliente) + '.') : null,
        v.a_favor_cliente > 0 ? h('div', { class: 'nota' }, 'Le quedan ' + U.cop(v.a_favor_cliente) + ' a favor.') : null,
        notaCaja(v),
        admin && v.utilidad !== '' ? h('div', null, ganancia(v.utilidad, v.costo_total)) : null,
        h('div', { class: 'vta-listo-botones' }, enviar,
          h('button', { type: 'button', class: 'btn btn-grande', onClick: function () { abrir(ctx, v.id); } }, 'Ver factura'), siguiente)));
      enviar.focus({ preventScroll: true });
      if (!soporte.valor()) return;
      // Si se fue a otra pantalla mientras guardaba, allá no se le abre nada: solo se le dice. Tampoco se abre encima de un aviso que todavía no ha leído
      if (!root.isConnected) ctx.avisar('ok', 'Quedó guardada la factura ' + v.numero + ' de ' + v.cliente + '. Falta enviarle el soporte: está en Ventas › Facturas.');
      else if (!document.querySelector('dialog[open]')) verRemision({ tipo: 'ok', texto: (repetida ? 'Esta venta ya estaba guardada: no se repitió.' : 'Venta guardada.') + ' Falta enviarle el soporte al cliente.' });
    }

    // ---------- armar la pantalla
    zonaMargen.appendChild(notaMargen); zonaMargen.appendChild(casMargen.nodo);
    root.appendChild(h('div', { class: 'vta-cols' },
      h('div', { class: 'vta-col' },
        h('section', { class: 'card pila' }, h('div', { class: 'vta-cab' }, campoCliente.nodo, campoFecha.nodo), infoCliente),
        h('section', { class: 'card pila' }, h('h2', { style: 'margin:0' }, 'Equipos'), zonaSelector)),
      h('div', { class: 'vta-col' },
        h('section', { class: 'card pila' }, tituloLineas, zonaMargen, zonaLineas),
        h('section', { class: 'card pila' }, h('div', { class: 'vta-pago-cab' }, h('h2', { style: 'margin:0' }, 'Forma de pago'), segTipo.nodo), zonaCredito, casFavor.nodo, zonaPagos, btnTotal, campoRecibe.nodo, campoObs.nodo))));
    var barra = h('div', { class: 'barra-total vta-barra' }, msg, h('div', { class: 'vta-barra-txt' }, barTotal, barDet), guardar), tarjetaSoporte = h('section', { class: 'card' });
    root.querySelector('.vta-col:last-child').appendChild(tarjetaSoporte); root.appendChild(barra);
    // En el computador va al lado de "Guardar venta", siempre a la vista; en el celular esa barra taparía media pantalla y va al final del formulario
    var ancha = window.matchMedia('(min-width: 981px)');
    function ubicarSoporte() { if (ancha.matches) barra.insertBefore(soporte.nodo, guardar); else tarjetaSoporte.appendChild(soporte.nodo); tarjetaSoporte.hidden = ancha.matches; }
    ubicarSoporte();
    if (ancha.addEventListener) { ancha.addEventListener('change', ubicarSoporte); ctx.alSalir(function () { ancha.removeEventListener('change', ubicarSoporte); }); }
    pintarLineas(); calcularVence(); refrescar();
    ofrecerBorrador();
    var inventarioListo = traerInventario(), puestos = {}; // puestos: lo del enlace que ya se puso; si la persona lo quita, no vuelve
    inventarioListo.then(function () { losDelEnlace(); }, function () { /* ya se mostró el error */ });
    /** deNuevo: con la lista de ahora se buscan los que no salían en la de antes, como uno que otra persona acaba de recibir. */
    function losDelEnlace(deNuevo) {
      // precios (opcional, en el mismo orden): los que ya se le dijeron al cliente en Precio sugerido. Llegan como escritos a mano.
      var precios = String(ctx.params.precios || '').split(','), dichos = {};
      var ids = String(ctx.params.equipos || '').split(',').map(function (x, i) { var id = x.trim(), p = Number(precios[i]); if (id && p > 0) dichos[id] = { precio: Math.round(p), aMano: true }; return id; }).filter(function (id) { return id && !puestos[id]; });
      if (!vivo || !ids.length) return;
      var hay = ids.map(function (id) { return inventario.filter(function (e) { return e.id === id && sePuedeVender(e); })[0]; }).filter(Boolean);
      if (deNuevo) { if (!hay.length) return; ctx.limpiarAvisos(); }
      hay.forEach(function (e) { puestos[e.id] = true; });
      agregar(hay, dichos, deNuevo); selector.refrescar(); refrescar();
      if (hay.length < ids.length) ctx.avisar('adv', hay.length ? cuantos(ids.length - hay.length, 'de esos equipos no se puede vender: ya se vendió o está en consignación.', 'de esos equipos no se pueden vender: ya se vendieron o están en consignación.') : 'Esos equipos no se pueden vender: ya se vendieron o están en consignación.');
    }
    function elDelEnlace() {
      if (!vivo || !ctx.params.cliente || st.cliente || puestos.cliente) return;
      campoCliente.poner(ctx.params.cliente);
      if (campoCliente.item()) { puestos.cliente = true; ponerCliente(campoCliente.item()); refrescar(); }
    }
    campoCliente.listo.then(elDelEnlace, function (e) { if (vivo) { sinClientes = true; ctx.avisar('error', 'No se pudo traer la lista de clientes: ' + e.message); } });
    // Los medios de pago, la tasa y lo que hace el PDF se van trayendo después, para que "Contado" y la remisión abran de una vez.
    Promise.all([inventarioListo, campoCliente.listo]).then(function () { if (vivo) { UI.medios().then(null, function () { /* se vuelve a pedir al pagar */ }); UI.tasa().then(null, function () { /* igual */ }); Docs.precargar(); } }, function () { /* ya se mostró */ });
    return inventarioListo.then(null, function () { /* ya se mostró */ });
  };

  // ================================================================ FACTURAS
  Pantallas.S.facturas = function (ctx) {
    var root = U.vaciar(ctx.root), admin = ctx.admin, turno = 0;
    var st = { datos: null, todas: false /* sin importar la fecha */, texto: '', estado: '', soporte: '', sinFecha: false, ver: 50 };
    var periodo = UI.periodo({ tipo: 'mes', alCambiar: function () { st.todas = st.sinFecha = false; st.ver = 50; cargar(); } });
    var btnTodas = h('button', { type: 'button', class: 'chip', 'data-filtro': 'todas-las-fechas', 'aria-label': 'Todas las fechas', onClick: function () { verTodas(!st.todas); } }, h('span', { class: 'vta-largo' }, 'Todas las fechas'), h('span', { class: 'vta-corto' }, 'Todo'));
    /** entero: un IMEI completo o lo que leyó la cámara. Es de un solo equipo: si no se vendió en el periodo que está a la vista, se busca de una vez en todas las fechas. */
    function buscarTexto(t, entero) {
      st.texto = t; st.ver = 50; pintar();
      if (entero && st.datos && !st.todas && !st.datos.ventas.concat(st.datos.sin_fecha).some(coincide)) verTodas(true);
    }
    var buscar = UI.buscador('Número, cliente, IMEI o equipo', function (t) {
      var c = UI.codigo(t), entero = /^\d{15}$/.test(c) || UI.leido(t); // el segundo: un serial de Apple leído con un lector USB
      buscarTexto(entero ? c : t, entero);
    });
    var camara = h('button', { type: 'button', class: 'vta-camara', 'aria-label': 'Escanear con la cámara', title: 'Escanear con la cámara', onClick: function () {
      Scanner.leerUno('Buscar la factura de un equipo').then(function (c) { if (c) { c = UI.codigo(c); buscar.input.value = c; buscarTexto(c, true); } });
    } });
    var chips = h('div', { class: 'vta-filtros' }), kpis = h('div', { class: 'kpis vta-kpis' }), zona = h('section', { class: 'card tabla vta-lista' });
    periodo.nodo.classList.add('vta-periodo'); periodo.nodo.insertBefore(btnTodas, periodo.nodo.children[1]);
    root.appendChild(h('section', { class: 'card pila' }, periodo.nodo,
      h('div', { class: 'vta-buscar' }, h('div', { class: 'vta-campo' }, buscar.nodo, camara), h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { ctx.ir('ventas', 'nueva'); } }, 'Nueva venta')), chips));
    root.appendChild(kpis); root.appendChild(zona);
    ctx.releer = cargar;

    function verTodas(si) { st.todas = si; st.sinFecha = false; st.ver = 50; return cargar(); }
    function cargar() {
      var r = periodo.valor(), mio = ++turno, fechas = st.todas ? 'todas' : r.desde + ' ' + r.hasta;
      if (fechas !== st.fechas) { st.fechas = fechas; st.datos = null; U.vaciar(kpis); U.vaciar(chips); } // lo de otro mes no se queda a la vista bajo el título de este, y menos si este no llega
      periodo.nodo.classList.toggle('vta-sin-periodo', st.todas); btnTodas.setAttribute('aria-pressed', st.todas ? 'true' : 'false');
      if (st.datos) zona.classList.add('vta-espera'); else U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      return UI.leer('listarVentas', st.todas ? {} : { desde: r.desde, hasta: r.hasta }).then(function (d) {
        if (mio !== turno) return; // ya pidieron otro periodo
        st.datos = d; zona.classList.remove('vta-espera'); pintar();
      }, function (e) {
        if (mio !== turno) return;
        zona.classList.remove('vta-espera');
        st.datos = null; U.vaciar(kpis); U.vaciar(chips); // los totales de antes de guardar no se quedan a la vista
        U.vaciar(zona).appendChild(h('div', { class: 'pila', style: 'padding:10px' }, U.aviso('error', e.message), h('div', null, h('button', { type: 'button', class: 'btn', onClick: cargar }, 'Intentar de nuevo'))));
      });
    }

    function coincide(v) {
      var hay = UI.norm([v.numero, v.cliente, v.observacion].concat(v.detalle.map(function (d) { return d.producto + ' ' + d.imei + ' ' + (d.otros || ''); })).join(' '));
      return UI.norm(st.texto).split(' ').every(function (p) { return hay.indexOf(p) >= 0; });
    }
    function deEstado(e) { return function (v) { return !e || (e === 'debe' ? v.estado !== 'anulada' && v.saldo > 0 : e === 'pagada' ? v.estado !== 'anulada' && !(v.saldo > 0) : v.estado === 'anulada'); }; }
    function deSoporte(s) { return function (v) { return !s || (!sinSoporte(v) && v.soporte_enviado === (s === 'enviado')); }; }

    /** Filtros, búsqueda y totales salen de lo que ya se trajo: no se vuelve a llamar al servidor. */
    function pintar() {
      var d = st.datos, r = periodo.valor();
      if (!d) return;
      var sinFecha = d.sin_fecha.concat(d.ventas.filter(function (v) { return !v.fecha; }));
      // Al buscar, las que no tienen fecha también salen: no son de ningún mes y si no, nadie las encontraría.
      var base = st.sinFecha ? sinFecha : st.texto ? d.ventas.concat(d.sin_fecha) : d.ventas;
      if (st.texto) base = base.filter(coincide);
      var lista = base.filter(deEstado(st.estado)).filter(deSoporte(st.soporte));
      pintarChips(base, sinFecha.length);
      pintarTotales(lista);
      U.vaciar(zona);
      zona.appendChild(P.titulo(cuantos(lista.length, 'factura', 'facturas') + (st.sinFecha ? ' sin fecha' : ' · ' + (st.todas ? 'todas las fechas' : r.texto)), 'facturas', function () { return hojas(lista, admin); }));
      if (st.sinFecha && lista.length) zona.appendChild(h('p', { class: 'nota' }, admin ? 'Toque una factura y luego Editar para ponerle la fecha.' : 'El administrador les puede poner la fecha.'));
      if (!lista.length) { zona.appendChild(vacio(r)); return; }
      zona.appendChild(P.tabla(columnas(), lista.slice(0, st.ver), { clic: ver, claseFila: function (v) { return (v.estado === 'anulada' ? 'vta-anulada' : v.saldo > 0 ? '' : 'vta-pagada') + (v.utilidad === '' ? ' vta-sin-costo' : ''); } }));
      if (lista.length > st.ver) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { st.ver += 50; pintar(); } }, 'Ver más (' + (lista.length - st.ver) + ')')));
    }
    function vacio(r) {
      var cuando = st.todas || st.sinFecha ? '' : r.tipo === 'mes' ? ' en ' + r.texto : r.tipo === 'anio' ? ' en el ' + r.texto : r.tipo === 'semana' ? ' en la ' + r.texto : ' ' + r.texto;
      var filtro = st.estado || st.soporte, t = st.texto ? 'No hay facturas con «' + st.texto + '»' + (filtro ? ' y ese filtro' : '') + cuando + '.'
        : filtro || st.sinFecha ? 'No hay facturas con ese filtro' + cuando + '.' : 'Todavía no hay facturas' + cuando + '. Toque Nueva venta para hacer la primera.';
      return h('div', { class: 'vacio pila', style: 'align-items:center' }, h('span', null, t),
        !st.todas && !st.sinFecha && (st.texto || filtro) ? h('button', { type: 'button', class: 'btn', onClick: function () { verTodas(true); } }, 'Buscar en todas las fechas') : null);
    }
    function pintarChips(base, sinFecha) {
      function chip(texto, lista, si, clic, clase, id) {
        return h('button', { type: 'button', class: 'chip' + (clase || ''), 'aria-pressed': si ? 'true' : 'false', 'data-filtro': id, onClick: function () { st.ver = 50; clic(); pintar(); } }, texto, h('span', { class: 'num' }, U.entero(lista)));
      }
      var est = function (id, texto) { return chip(texto, base.filter(deEstado(id)).filter(deSoporte(st.soporte)).length, st.estado === id, function () { st.estado = st.estado === id ? '' : id; }, '', id || 'todas'); };
      var sop = function (id, texto) { return chip(texto, base.filter(deEstado(st.estado)).filter(deSoporte(id)).length, st.soporte === id, function () { st.soporte = st.soporte === id ? '' : id; }, '', 'soporte-' + id); };
      var corrido = chips.scrollLeft;
      U.vaciar(chips);
      chips.appendChild(h('div', { class: 'chips', role: 'group', 'aria-label': 'Estado' }, est('', 'Todas'), est('debe', 'Debe'), est('pagada', 'Pagada'), est('anulada', 'Anulada')));
      chips.appendChild(h('div', { class: 'chips', role: 'group', 'aria-label': 'Soporte y fecha' }, h('span', { class: 'vta-chips-tit' }, 'Soporte'), sop('pendiente', 'Falta enviar'), sop('enviado', 'Enviado'),
        sinFecha ? chip('Sin fecha', sinFecha, st.sinFecha, function () { st.sinFecha = !st.sinFecha; }, ' vta-chip-ojo', 'sin-fecha') : null));
      chips.scrollLeft = corrido;
    }
    function pintarTotales(lista) {
      var t = { total: 0, saldo: 0, equipos: 0, gana: 0, costo: 0, sin: 0, n: 0 };
      lista.forEach(function (v) {
        if (v.estado === 'anulada') return;
        t.n++; t.total += v.total_cop; t.saldo += v.saldo; t.equipos += v.equipos;
        if (v.utilidad === '' || v.utilidad === undefined) t.sin++; else { t.gana += v.utilidad; t.costo += v.costo_total; }
      });
      U.vaciar(kpis);
      kpis.appendChild(P.kpi('Vendido', U.cop(t.total), cuantos(t.n, 'factura', 'facturas')));
      kpis.appendChild(P.kpi('Por cobrar', U.cop(t.saldo)));
      kpis.appendChild(P.kpi('Equipos', U.entero(t.equipos)));
      if (admin) kpis.appendChild(P.kpi('Ganancia', t.n && t.sin === t.n ? '—' : U.cop(t.gana), t.sin ? 'sin contar ' + cuantos(t.sin, 'factura', 'facturas') + ' sin costo' : t.costo ? UI.pct(Math.round(t.gana / t.costo * 1000) / 10) + ' sobre el costo' : null));
    }
    function columnas() {
      var c = [
        { t: 'Factura', v: function (v) { return v.numero || 'Sin número'; }, prin: true, cls: 'vta-c-num' },
        { t: 'Fecha', v: function (v) { return v.fecha ? U.fecha(v.fecha) : h('span', { class: 'negativo' }, 'Sin fecha'); }, cls: 'vta-c-fecha' },
        { t: 'Cliente', v: function (v) { return v.cliente; }, cls: 'vta-c-cli' },
        { t: 'Equipos', v: function (v) { return v.equipos ? (v.equipos > 1 ? v.equipos + ' · ' : '') + v.productos : v.observacion || 'Sin detalle de equipos'; }, cls: 'vta-c-eq' },
        { t: 'Total', v: function (v) { return U.cop(v.total_cop); }, n: true, cls: 'vta-c-tot' },
        { t: 'Debe', v: function (v) { return v.saldo > 0 ? U.cop(v.saldo) : '—'; }, n: true, cls: 'vta-c-debe' }
      ];
      if (admin) c.push({ t: 'Ganancia', v: function (v) { return v.estado === 'anulada' || v.utilidad === '' ? '—' : h('span', { class: v.utilidad < 0 ? 'negativo' : null }, U.cop(v.utilidad)); }, n: true, cls: 'vta-c-gana' });
      c.push({ t: 'Estado', v: chipEstado, cls: 'vta-c-est' }, { t: 'Soporte', v: function (v) { return chipSoporte(v) || h('span', { class: 'vta-nada' }, '—'); }, cls: 'vta-c-sop' });
      return c;
    }
    function ver(v) { abrir(ctx, v.id, { alCambiar: cargar }); }

    var p = cargar();
    if (ctx.params.v) abrir(ctx, ctx.params.v, { alCambiar: cargar });
    return p;
  };

  /** Hojas de Excel: una de facturas y otra con cada equipo. */
  function hojas(lista, admin) {
    var enc = ['Factura', 'Fecha', 'Cliente', 'Forma de pago', 'Vence', 'Equipos', 'Total', 'Abonado', 'Debe', 'Estado', 'Días', 'Soporte', 'Observación', 'Hecha por'], eq = ['Factura', 'Fecha', 'Cliente', 'Equipo', 'IMEI / serie', 'Precio', 'Estado'], filas = [], det = [];
    if (admin) { enc.push('Costo', 'Ganancia', 'Ganancia %'); eq.push('Costo', 'Ganancia'); }
    // lo anulado y lo devuelto va en su propia columna: así, al sumar en Excel da lo mismo que en la pantalla
    enc.push('Valor anulado'); eq.push('Anulado o devuelto');
    lista.forEach(function (v) {
      var fuera = v.estado === 'anulada', estado = fuera ? 'Anulada' : v.saldo > 0 ? 'Debe' : 'Pagada', vale = function (x) { return fuera ? '' : P.nv(x); };
      var f = [v.numero, v.fecha || 'Sin fecha', v.cliente, v.tipo === 'contado' ? 'Contado' : 'Crédito', v.vence, vale(v.equipos), vale(v.total_cop), vale(v.abonado), vale(v.saldo), estado, vale(v.dias), sinSoporte(v) ? '' : v.soporte_enviado ? 'Enviado' : 'Falta enviar', v.observacion, v.usuario];
      if (admin) f.push(vale(v.costo_total), vale(v.utilidad), vale(v.utilidad_pct));
      f.push(fuera ? v.total_cop : '');
      filas.push(f);
      v.detalle.forEach(function (d) {
        var no = fuera || d.devuelta, sinCosto = no || d.costo === null || d.costo === undefined;
        var g = [v.numero, v.fecha || 'Sin fecha', v.cliente, d.producto, String(d.imei || ''), no ? '' : d.precio_cop, d.devuelta ? 'Devuelto' : fuera ? 'Factura anulada' : 'Vendido'];
        if (admin) g.push(sinCosto ? '' : d.costo, sinCosto ? '' : d.precio_cop - d.costo);
        g.push(no ? d.precio_cop : '');
        det.push(g);
      });
    });
    return [{ nombre: 'Facturas', encabezados: enc, filas: filas }, { nombre: 'Equipos', encabezados: eq, filas: det }];
  }

  // ================================================================ DETALLE DE UNA FACTURA
  /** Abre una factura en una ventana. o: {alCambiar()} se llama cuando algo cambió (abono, corrección, soporte, devolución o anulación). */
  function abrir(ctx, id, o) {
    o = o || {};
    var m = U.modal('Factura', { propia: true }), tit = m.dlg.querySelector('.dlg-cab h2'), msg = h('div', { class: 'mensajes vta-msg' });
    m.dlg.classList.add('vta-ficha'); m.dlg.setAttribute('data-factura', id);
    function cargar() {
      if (!m.cuerpo.firstChild) m.cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      return API.llamar('getVenta', { id: id }).then(pintar, function (e) {
        U.vaciar(m.cuerpo).appendChild(U.aviso('error', e.message));
        U.vaciar(m.pie).appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { U.vaciar(m.cuerpo); cargar(); } }, 'Intentar de nuevo'));
      });
    }
    /** v = la factura ya cambiada, si la acción la devolvió; si no, se vuelve a leer. sigue: un botón para lo que viene después. */
    function cambio(v, texto, sigue) {
      if (o.alCambiar) o.alCambiar();
      return (v && v.lineas ? Promise.resolve(pintar(v)) : cargar()).then(function () { if (texto) { U.vaciar(msg).appendChild(U.aviso('ok', texto)); if (sigue) msg.appendChild(h('div', { class: 'acciones vta-sigue' }, sigue)); m.cuerpo.scrollTop = 0; m.dlg.scrollTop = 0; } });
    }
    /** Botón para devolverle al cliente lo que acaba de quedar a su favor, con ese valor ya puesto. antes: la factura como estaba; n: como quedó. null si no le quedó nada. */
    function devolverPlata(antes, n) {
      var quedo = n ? n.a_favor_cliente - (antes.a_favor_cliente || 0) : 0; // lo que ya tenía a favor de antes no se propone
      return quedo > 0 ? h('button', { type: 'button', class: 'btn', 'data-accion': 'devolver-plata', onClick: function () {
        Abonos.devolver(ctx, { cliente_id: n.cliente_id, cliente: n.cliente, a_favor: n.a_favor_cliente, monto: quedo, alGuardar: function (texto) { cambio(null, texto); } });
      } }, 'Devolverle la plata') : null;
    }

    m.dlg.releer = function () { cambio(); };

    /** Lo que el cliente ya recibió dejó de ser cierto (la factura vuelve a "Falta enviar"). El botón Remisión queda a la vista, abajo. antes: la factura como estaba; n: como quedó. */
    function otraVez(antes, n) { return antes.soporte_enviado && n && !n.soporte_enviado && n.estado !== 'anulada' ? ' La remisión ya se había enviado: envíela otra vez.' : ''; }

    function pintar(v) {
      var anulada = v.estado === 'anulada', c = U.vaciar(m.cuerpo), pie = U.vaciar(m.pie), vivas = v.lineas.filter(function (l) { return !l.devuelta; });
      tit.textContent = num(v);
      c.appendChild(U.vaciar(msg));
      var vencida = v.saldo > 0 && v.vence ? entre(v.vence, U.hoyISO()) : 0;
      c.appendChild(h('div', { class: 'vta-f-estado' }, chipEstado(v), h('span', null, [v.tipo === 'contado' ? 'De contado' : 'A crédito', v.fecha ? U.fecha(v.fecha) : 'sin fecha', v.vence && v.saldo > 0 && vencida <= 0 ? 'vence ' + U.fecha(v.vence) : ''].filter(Boolean).join(' · ')),
        vencida > 0 ? h('b', { class: 'negativo' }, 'Venció hace ' + cuantos(vencida, 'día', 'días')) : null));
      if (anulada) c.appendChild(U.aviso('info', 'Se anuló' + (v.anulada_fecha ? ' el ' + U.fecha(v.anulada_fecha) : '') + (v.anulada_motivo ? ': ' + v.anulada_motivo : '') + '. No cuenta en las ventas ni en la cartera.'));
      c.appendChild(h('div', { class: 'vta-f-cliente' }, h('b', null, v.cliente), h('span', { class: 'nota' }, [UI.telTxt(v.telefono), v.ciudad].filter(Boolean).join(' · ') || 'Sin teléfono'),
        h('button', { type: 'button', class: 'btn-enlace', onClick: function () { m.cerrar(); ctx.ir('cartera', 'estado', { t: v.cliente_id }); } }, 'Estado de cuenta')));
      c.appendChild(h('div', { class: 'vta-f-plata' }, dato('Total', U.cop(v.total_cop), anulada ? 'tachado' : ''), anulada ? null : [dato('Ha pagado', U.cop(v.abonado)), dato('Debe', U.cop(v.saldo), v.saldo > 0 ? 'negativo' : ''),
        ctx.admin && v.utilidad !== '' ? dato('Ganancia' + (v.utilidad_pct === '' ? '' : ' (' + UI.pct(v.utilidad_pct) + ')'), U.cop(v.utilidad), v.utilidad < 0 ? 'negativo' : 'positivo') : null]));
      if (v.a_favor_cliente > 0) c.appendChild(h('p', { class: 'nota' }, v.cliente + ' tiene ' + U.cop(v.a_favor_cliente) + ' a favor.'));
      if (!anulada) c.appendChild(UI.casillaSoporte(ctx, { tipo: 'venta', id: v.id, enviado: v.soporte_enviado, fecha: v.soporte_fecha, alCambiar: function (si) { v.soporte_enviado = si; if (o.alCambiar) o.alCambiar(); } }).nodo);

      c.appendChild(h('h3', { class: 'vta-f-tit' }, v.lineas.length ? 'Equipos (' + vivas.length + ')' : 'Equipos'));
      if (!v.lineas.length) c.appendChild(h('p', { class: 'nota' }, 'Es una factura de antes de usar la app: no tiene el detalle de los equipos.'));
      else c.appendChild(h('div', { class: 'vta-f-lista' }, v.lineas.map(function (l) { return filaEquipo(v, l, anulada, vivas.length); })));

      c.appendChild(h('h3', { class: 'vta-f-tit' }, 'Pagos'));
      if (!v.abonos.length) c.appendChild(h('p', { class: 'nota' }, anulada ? 'No quedó ningún pago aplicado.' : 'Todavía no ha pagado nada.'));
      else c.appendChild(h('div', { class: 'vta-f-lista' }, v.abonos.map(function (a) {
        return h('button', { type: 'button', class: 'vta-f-fila vta-f-abono', 'aria-label': 'Ver el pago de ' + U.cop(a.monto_abono), onClick: function () { Abonos.abrir(ctx, a.abono_id, { alCambiar: function () { cambio(); } }); } },
          h('span', null, h('b', null, a.medio || 'Pago'), h('small', null, [U.fecha(a.fecha), a.moneda === 'USDT' ? UI.usdt(a.monto_moneda) + ' a ' + plata(a.tasa) : '', a.monto_abono !== a.monto_cop ? 'de un abono de ' + plata(a.monto_abono) : ''].filter(Boolean).join(' · '))), h('b', { class: 'vta-f-valor' }, U.cop(a.monto_cop)));
      })));
      var caja = anulada ? null : notaCaja(v);
      if (caja) c.appendChild(caja);

      if (v.recibe) c.appendChild(h('p', { class: 'vta-f-obs' }, h('b', null, 'Recibe: '), v.recibe));
      if (v.observacion) c.appendChild(h('p', { class: 'vta-f-obs' }, h('b', null, 'Observación: '), v.observacion));
      c.appendChild(h('p', { class: 'nota' }, (v.origen === 'migracion' || v.usuario === 'Carga inicial' ? 'Viene de la carga inicial.' : 'Hecha por ' + v.usuario + (v.creado ? ' el ' + U.fecha(v.creado) : '') + '.') + (ctx.admin || anulada ? '' : ' Si algo quedó mal, pídale al administrador que la corrija.')));

      pie.appendChild(h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { remision(ctx, v.id, function () { cambio(); }); } }, 'Remisión'));
      if (v.saldo > 0) pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { Abonos.nuevo(ctx, { cliente_id: v.cliente_id, venta_id: v.id, alGuardar: function (a) { cambio(null, a ? 'Abono guardado.' : 'Quedó guardado.'); } }); } }, 'Abonar')); // sin abono: solo usó lo que tenía a favor, o se cortó la red
      if (ctx.admin && !anulada) {
        pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { editar(ctx, v, function (n) { cambio(n, 'Factura corregida.' + otraVez(v, n)); }); } }, 'Editar'));
        pie.appendChild(h('button', { type: 'button', class: 'btn btn-peligro', onClick: function () { anular(ctx, v, function (n) { cambio(n, 'Factura anulada.' + (n && n.a_favor_cliente > 0 ? ' ' + n.cliente + ' tiene ' + U.cop(n.a_favor_cliente) + ' a favor.' : ''), devolverPlata(v, n)); }); } }, 'Anular'));
      }
    }
    function filaEquipo(v, l, anulada, vivas) {
      var det = h('small', null, [senas(l), l.devuelta ? 'Devuelto' + (l.devuelta_motivo ? ': ' + l.devuelta_motivo : '') : ''].filter(Boolean).join(' · '));
      return h('div', { class: 'vta-f-fila' + (l.devuelta ? ' vta-devuelto' : ''), 'data-equipo': l.equipo_id },
        h('span', null, h('b', null, l.producto), det, ctx.admin && !l.devuelta && !anulada ? h('small', { class: 'vta-f-costo' }, l.costo === null ? 'Sin costo cargado' : [h('span', null, 'Costó ' + U.cop(l.costo)), ganancia(l.utilidad, l.costo)]) : null),
        h('span', { class: 'vta-f-der' }, h('b', { class: 'vta-f-valor' + (l.devuelta ? ' tachado' : '') }, U.cop(l.precio_cop)),
          ctx.admin && !anulada && !l.devuelta ? h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Devolver ' + l.producto + ' ' + l.imei, onClick: function () { devolver(ctx, v, l, vivas, function (n) { cambio(n, 'Equipo devuelto al inventario.' + (n && n.a_favor_cliente > 0 ? ' ' + n.cliente + ' tiene ' + U.cop(n.a_favor_cliente) + ' a favor.' : '') + otraVez(v, n), devolverPlata(v, n)); }); } }, 'Devolver') : null));
    }
    function dato(etq, valor, clase) { return h('div', null, h('small', null, etq), h('b', { class: clase || null }, valor)); }
    cargar();
    return m;
  }

  // ---------- corregir, devolver y anular (solo administrador) ----------

  /** Lo que el cliente debe de otras facturas. mas = deuda que aparece al anular un pago. */
  function debeOtras(v, mas) { return Math.max((v.saldo_cliente || 0) - v.saldo, 0) + (mas || 0); }
  /** A dónde va lo que el cliente pagó de más: primero abona lo que deba en otras facturas y el resto queda a su favor. */
  function destino(v, sobra, mas) {
    var otras = debeOtras(v, mas);
    return !otras ? 'quedan a favor de ' + v.cliente : otras >= sobra ? 'abonan lo que ' + v.cliente + ' debe de otras facturas'
      : 'pagan los ' + U.cop(otras) + ' que ' + v.cliente + ' debe de otras facturas y le quedan ' + U.cop(sobra - otras) + ' a favor';
  }

  /** Bodega a la que vuelven los equipos; si no se cambia, la que dice el servidor: la misma de donde salieron, si es propia y sigue abierta. → {nodo, valor()} */
  function campoBodega(lineas) {
    var una = lineas.length === 1, misma = lineas.every(function (l) { return l.bodega_salio; });
    var vuelven = lineas.map(function (l) { return l.bodega; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }), sola = vuelven.length === 1 ? vuelven[0] : '';
    var c = UI.campoLista(una ? 'Vuelve a la bodega' : 'Vuelven a la bodega', [], { vacio: sola ? sola + (misma ? ' (de donde ' + (una ? 'salió' : 'salieron') + ')' : '') : misma ? 'Cada uno a la de donde salió' : vuelven.join(' y ') });
    P.bodegas().then(function (l) {
      c.opciones(l.filter(function (b) { return !P.esConsig(b) && b.nombre !== sola; }).map(function (b) { return { id: b.id, texto: b.nombre }; }));
    }, function () { /* queda la que dice el servidor */ });
    return c;
  }
  /** Botones de una opción con la etiqueta arriba. */
  function opciones(etiqueta, lista, o) { o.conEtiqueta = true; var s = UI.segmento(etiqueta, lista, o); s.nodo.classList.add('vta-opciones'); return s; }

  function devolver(ctx, v, l, vivas, alGuardar) {
    var bodega = campoBodega([l]), unico = vivas === 1, nuevo = unico ? 0 : v.total_cop - l.precio_cop, sobra = Math.max(v.abonado - nuevo, 0), extra = [];
    if (sobra > 0) extra.push(h('p', { class: 'vta-dlg-p' }, 'Los ' + U.cop(sobra) + ' que ' + (unico ? 'pagó ' : 'ya pagó de más ') + destino(v, sobra) + '.'));
    if (sobra > debeOtras(v)) extra.push(h('p', { class: 'nota' }, 'Si le va a devolver la plata, primero guarde esto: ahí mismo le sale el botón para devolvérsela.'));
    UI.pedirMotivo({
      titulo: 'Devolver un equipo', accion: 'devolverEquipoVenta', boton: 'Devolver equipo', lo_ve: ctx.admin, alGuardar: alGuardar, extra: extra.concat(bodega.nodo),
      texto: l.producto + ' (' + (l.imei || l.serie) + ') vuelve al inventario. ' + (unico ? 'Es el único equipo de la factura: queda anulada.' : 'La factura baja de ' + U.cop(v.total_cop) + ' a ' + U.cop(nuevo) + '.'),
      datos: function (motivo) { return { venta_id: v.id, linea_id: l.id, motivo: motivo, bodega_id: bodega.valor() }; }
    });
  }

  function anular(ctx, v, alGuardar) {
    var vivas = v.lineas.filter(function (l) { return !l.devuelta; }), extra = [], bodega = null, plata = null;
    // lo que se pagó al hacerla puede ser más de lo que hoy tiene aplicado (se devolvió un equipo o sobró plata): eso es lo que se anula
    var conFactura = v.pagos_factura, enOtras = v.pagos_en_otras, yaDevueltos = v.pagos_devueltos || 0, aqui = v.abonos.reduce(function (s, a) { return s + (a.con_factura ? a.monto_cop : 0); }, 0);
    if (vivas.length) { bodega = campoBodega(vivas); extra.push(bodega.nodo); }
    if (conFactura > 0 && !yaDevueltos) { // si ya se le devolvió una parte, esos pagos no se pueden quitar: lo que falte se devuelve después
      plata = opciones('¿Qué hacemos con la plata que pagó con esta factura?', [{ id: 'favor', texto: 'Queda a su favor' }, { id: 'anular', texto: 'Se le devolvió' }], { alCambiar: explicar });
      extra.push(plata.nodo);
    }
    var nota = h('p', { class: 'nota' });
    extra.push(nota);
    function explicar() {
      var devuelve = !!plata && plata.valor() === 'anular', quedan = v.abonado - (devuelve ? aqui : 0);
      nota.textContent = [devuelve ? 'Los ' + U.cop(conFactura) + ' que pagó con esta factura se anulan: la plata sale de la cuenta donde entró.' + (enOtras ? ' De ahí, ' + U.cop(enOtras) + ' se habían abonado a otras facturas.' : '') : '',
        quedan > 0 ? 'Los ' + U.cop(quedan) + ' que ya pagó ' + (devuelve ? 'con otros abonos ' : '') + destino(v, quedan, devuelve ? enOtras : 0) + '.' : '',
        !devuelve && quedan > debeOtras(v) ? 'Si le va a devolver la plata' + (plata ? ' de otra cuenta u otro día' : '') + ', al guardar le sale el botón para hacerlo.' : ''].filter(Boolean).join(' ');
    }
    explicar();
    UI.pedirMotivo({
      titulo: 'Anular la factura ' + (v.numero || ''), accion: 'anularVenta', boton: 'Anular factura', lo_ve: ctx.admin, alGuardar: alGuardar, extra: extra,
      texto: 'Factura de ' + v.cliente + ' por ' + U.cop(v.total_cop) + '. ' + (vivas.length ? (vivas.length === 1 ? 'El equipo vuelve' : 'Los ' + vivas.length + ' equipos vuelven') + ' al inventario. ' : '') + 'La factura no se borra: queda marcada como anulada y su número no se vuelve a usar.',
      datos: function (motivo) { return { id: v.id, motivo: motivo, bodega_id: bodega ? bodega.valor() : '', anular_pagos: !!plata && plata.valor() === 'anular' }; }
    });
  }

  function editar(ctx, v, alGuardar) {
    var vivas = v.lineas.filter(function (l) { return !l.devuelta; }), deConsig = v.origen === 'consignacion';
    var cliente = deConsig ? null : UI.campoTercero(ctx, { tipo: 'cliente', valor: v.cliente_id, nombre: v.cliente, alElegir: function () { refrescar(); } }), enLista = false;
    // Un cliente inactivo no sale en la lista: la factura se puede corregir igual y sigue siendo de él.
    if (cliente) cliente.listo.then(function () { enLista = !!cliente.item(); }, function () { /* sin la lista, el cliente queda como está */ });
    var fecha = UI.campoFecha('Fecha', { valor: v.fecha, vacia: true, nota: v.fecha ? '' : 'Esta factura no tiene fecha: póngasela aquí.', alCambiar: moverVence });
    var tipo = opciones('Forma de pago', [{ id: 'credito', texto: 'Crédito' }, { id: 'contado', texto: 'Contado' }], { valor: v.tipo === 'contado' ? 'contado' : 'credito', alCambiar: refrescar });
    var vence = UI.campoFecha('Vence', { valor: v.vence, vacia: true, futura: true }), obs = UI.campoTexto('Observación', { valor: v.observacion, largo: true, max: 500, nota: 'Sale en la remisión del cliente.' }), recibe = UI.campoRecibe({ valor: v.recibe }), nota = h('div', { class: 'aviso info', role: 'status' });
    var plazo = v.fecha && v.vence ? entre(v.fecha, v.vence) : null;
    var total = v.lineas.length ? null : UI.campoDinero('Valor de la factura', { valor: v.total_cop, alCambiar: refrescar });
    var precios = vivas.map(function (l) {
      var c = UI.campoDinero(l.producto, { valor: l.precio_cop, nota: senas(l) + (l.costo === null || l.costo === undefined ? '' : ' · costó ' + U.cop(l.costo)), alCambiar: refrescar });
      return { l: l, c: c };
    });
    function moverVence() { if (plazo !== null && fecha.valor()) vence.poner(UI.masDias(fecha.valor(), plazo)); } // conserva el plazo que tenía
    function nuevoTotal() { return total ? total.valor() || 0 : precios.reduce(function (s, p) { return s + (p.c.valor() || 0); }, 0); }
    function refrescar() {
      var t = nuevoTotal(), dif = t - v.abonado, txt = '', otro = cliente && cliente.valor() && cliente.valor() !== v.cliente_id ? cliente.item() : null;
      if (t !== v.total_cop) txt = 'La factura pasa de ' + U.cop(v.total_cop) + ' a ' + U.cop(t) + '.' + (otro ? '' : dif > 0 ? ' Queda debiendo ' + U.cop(dif) + '.' : dif < 0 ? ' Los ' + U.cop(-dif) + ' que ya pagó de más ' + destino(v, -dif) + '.' : ' Queda pagada.');
      if (otro) txt += (txt ? ' ' : '') + 'La factura pasa a nombre de ' + otro.nombre + '.' + (v.abonos.length ? ' Los pagos que se hicieron para esta factura se van con ella; los abonos generales se quedan con ' + v.cliente + '.' : '');
      if (dif > 0 && tipo.valor() === 'contado') { tipo.poner('credito'); txt += (txt ? ' ' : '') + 'Como queda debiendo ' + U.cop(dif) + ', va a crédito.'; }
      vence.nodo.classList.toggle('oculto', tipo.valor() === 'contado');
      nota.textContent = txt; nota.classList.toggle('oculto', !txt);
    }
    refrescar();
    UI.formulario({
      titulo: 'Corregir la factura ' + (v.numero || ''), accion: 'editarVenta', texto: 'Guardar cambios', alGuardar: alGuardar,
      cuerpo: [cliente ? cliente.nodo : null, h('div', { class: 'campos' }, fecha.nodo, vence.nodo), tipo.nodo, total ? total.nodo : null,
        precios.length ? h('div', { class: 'pila' }, h('h3', { class: 'vta-f-tit' }, 'Precios'), precios.map(function (p) { return p.c.nodo; })) : null, nota, recibe.nodo, obs.nodo,
        v.abonos.some(function (a) { return a.con_factura && a.fecha === v.fecha; }) ? h('p', { class: 'nota' }, 'Si cambia la fecha, el pago que se hizo con la factura pasa a la misma fecha.') : null],
      datos: function () {
        UI.falta(cliente && !cliente.elegido() && enLista, 'Elija el cliente.');
        UI.falta(v.fecha && !fecha.valor(), 'Escriba la fecha de la factura.');
        UI.falta(total && !total.valor(), 'Escriba el valor de la factura.');
        precios.forEach(function (p) { UI.falta(!p.c.valor(), 'Escriba el precio de ' + p.l.producto + ' (' + p.l.imei + ').'); });
        var d = { id: v.id, fecha: fecha.valor(), tipo: tipo.valor(), vence: tipo.valor() === 'contado' ? '' : vence.valor(), observacion: obs.valor(), recibe: recibe.valor() };
        if (cliente && cliente.valor() && cliente.valor() !== v.cliente_id) d.cliente_id = cliente.valor();
        if (total) d.total_cop = total.valor(); else d.lineas = precios.map(function (p) { return { id: p.l.id, precio_cop: p.c.valor() }; });
        return d;
      }
    }).mensajes.classList.add('vta-msg');
  }

  window.Facturas = { abrir: abrir };
})();
