/* JOTA · compras: pedidos en USDT o en pesos, flete y otros costos, y cuentas por pagar (solo el administrador).
 * También le entrega dos piezas a la recepción (screens.js): Compras.elegirPedido ("¿De qué pedido es?": la usan los dos roles y
 * no trae ningún valor) y Compras.campoCosto (costo en pesos o en USDT, solo el administrador). Y a Gastos, las ventanas de una deuda: Compras.pagar y Compras.deuda.
 * Una deuda se explica igual en todas partes: lo que valía el día en que ocurrió, cada pago a su tasa y lo que falta a la tasa de hoy. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui;

  // ---------- textos y cuentas ----------
  /** 3.500, o 3.562,91 cuando la tasa no es redonda. */
  function tasaTxt(t) { var n = Math.round(U.num(t) * 100) / 100; return n.toLocaleString('es-CO', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
  /** Que un valor no se parta entre dos renglones ("$" arriba y el número abajo). */
  function junto(t) { return String(t).replace(/ /g, '\u00a0'); }
  function pesos(n) { return junto(U.cop(n)); }
  function dinero(n, moneda) { return junto(UI.dinero(n, moneda)); }
  function usdtTxt(n) { return junto(UI.usdt(n)); }
  function cuantos(n, uno, varios) { return U.entero(n) + ' ' + (Number(n) === 1 ? uno : varios); }
  function equiposTxt(n) { return cuantos(n, 'equipo', 'equipos'); }
  function redondo(n, moneda) { return moneda === 'USDT' ? Math.round((U.num(n) + Number.EPSILON) * 100) / 100 : Math.round(U.num(n)); }
  function corto(t, n) { t = String(t || ''); return t.length > n ? t.slice(0, n - 1).trim() + '…' : t; }
  function mayuscula(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  /** Dato con una línea chica debajo. */
  function doble(arriba, abajo) { return h('span', { class: 'cmp-doble' }, h('span', null, arriba), abajo ? h('small', null, abajo) : null); }
  /** Mostrar u ocultar con la clase de la app (el atributo hidden pierde contra display:flex). */
  function ver(nodo, si) { nodo.classList.toggle('oculto', !si); }
  function parrafo(texto, clase) { return h('p', { class: clase || 'nota' }, texto); }
  function boton(texto, clic, clase, id) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-accion': id || null, onClick: clic }, texto); }

  var ESTADO_PEDIDO = { abierto: ['info', 'Por llegar'], 'recibido parcial': ['amarillo', 'Llegó una parte'], recibido: ['verde', 'Llegó todo'], cerrado: ['gris', 'Cerrado'], anulado: ['gris', 'Anulado'] };
  var ESTADO_DEUDA = { pendiente: ['amarillo', 'Sin pagar'], parcial: ['amarillo', 'Falta una parte'], pagada: ['verde', 'Pagado'], anulada: ['gris', 'Anulado'] };
  function estadoPedidoTxt(p) { return (ESTADO_PEDIDO[p.estado] || ['', p.estado])[1]; }
  function estadoPedido(p) { return U.sem((ESTADO_PEDIDO[p.estado] || ['gris'])[0], estadoPedidoTxt(p)); }
  function debe(c) { return c.estado === 'pendiente' || c.estado === 'parcial'; }
  function vencida(c) { return !!c.vence && debe(c) && c.vence < U.hoyISO(); }
  function estadoDeudaTxt(c) { return vencida(c) ? 'Venció el ' + U.fecha(c.vence) : ESTADO_DEUDA[c.estado][1]; }
  function estadoDeuda(c) { return U.sem(vencida(c) ? 'rojo' : ESTADO_DEUDA[c.estado][0], estadoDeudaTxt(c)); }

  function esMercancia(c) { return !!c.pedido_id && UI.norm(c.concepto) === 'mercancia'; }
  /** Un costo que se reparte entre equipos: flete, aduana, seguro… */
  function esCosto(c) { return !esMercancia(c) && (!!c.pedido_id || !!c.equipos_texto); }
  function conceptoTxt(c) { return UI.norm(c.concepto) === 'mercancia' ? 'Mercancía' : mayuscula(String(c.concepto || 'Deuda')); }
  function deudaTxt(c) { return conceptoTxt(c) + (c.pedido_numero ? ' del pedido ' + c.pedido_numero : ''); }
  /** "Mercancía del pedido P-0002: faltan 200 USDT." · "…: ya está todo pagado." · "…: ya está todo pagado y sobran 800 USDT." */
  function comoQueda(c) { return deudaTxt(c) + ': ' + (debe(c) ? 'faltan ' + dinero(c.pendiente, c.moneda) + '.' : 'ya está todo pagado' + (c.a_favor ? ' y sobran ' + dinero(c.a_favor, c.moneda) : '') + '.'); }
  /** "Pagó 800 USDT a 3.500 = $ 2.800.000" · "Le devolvieron 800 USDT a 3.500 = …" · "Usó 800 USDT en: Mercancía del pedido P-0005" */
  function pagoTxt(p, moneda) {
    var v = dinero(Math.abs(p.monto), moneda), t = moneda === 'USDT' ? ' a ' + tasaTxt(p.tasa) + ' = ' + pesos(Math.abs(p.monto_cop)) : '';
    return p.tipo === 'usado' ? 'Usó ' + v + ' en: ' + p.cruce.deuda : (p.tipo === 'devolucion' ? 'Le devolvieron ' : 'Pagó ') + v + t;
  }
  /** De dónde salió un pago: la cuenta, o la deuda en la que había pagado de más. */
  function origenTxt(p) { return p.tipo === 'cruce' ? 'Con lo que sobró de: ' + p.cruce.deuda : p.tipo === 'usado' ? '' : p.cuenta; }
  /** Lo que ha cambiado en pesos desde el día en que ocurrió. '' si la deuda es en pesos. */
  function cambioTxt(c) {
    if (c.moneda !== 'USDT' || c.estado === 'anulada') return '';
    return !c.diferencia_cop ? 'Igual' : (c.diferencia_cop > 0 ? 'Subió ' : 'Bajó ') + pesos(Math.abs(c.diferencia_cop));
  }
  function cambio(c) { var t = cambioTxt(c); return t && c.diferencia_cop ? h('span', { class: c.diferencia_cop > 0 ? 'negativo' : 'positivo' }, t) : t; }

  /** Tasa que quedó guardada ese día (o hasta 3 días antes, igual que el servidor). 0 si no se sabe: la de hoy no sirve para un día viejo. */
  function tasaDe(datos, fecha) {
    if (!datos) return 0;
    if (!fecha || fecha === U.hoyISO()) return U.num(datos.tasa);
    for (var i = 0; i <= 3; i++) { var t = (datos.tasas || {})[UI.masDias(fecha, -i)]; if (t) return t; }
    return 0;
  }
  function sinTasaTxt(fecha) { return (fecha < UI.masDias(U.hoyISO(), -120) ? 'Para el ' + U.fecha(fecha) : 'No quedó guardada la tasa del ' + U.fecha(fecha)) + ': escriba a cuánto estaba el USDT.'; }
  /** "A cada uno de los 3 equipos le tocan $ 36.000" */
  function repartoTxt(n) { return n === 1 ? 'Le toca todo a 1 equipo: ' : 'A cada uno de los ' + n + ' equipos le tocan '; }

  // ---------- armazón de las pantallas ----------
  /* Lo que se acaba de guardar y el siguiente paso. Se guarda aquí porque al cambiar de pantalla el encabezado se arma de nuevo. */
  var hecho = null;
  /** Vuelve a cargar (o va a `ruta`: [sección, opción, parámetros]) y muestra arriba lo que quedó hecho. botones: como en UI.acciones. */
  function seguir(ctx, texto, botones, ruta) {
    if (!ctx.root.isConnected) { ctx.avisar('ok', texto); return; } // terminó cuando ya estaba en otra pantalla: se le dice allá, sin sacarlo de lo que está haciendo
    hecho = { texto: texto, botones: (botones || []).filter(Boolean) };
    if (ruta) ctx.ir(ruta[0], ruta[1], ruta[2]); else ctx.recargar();
  }
  function tomarHecho() {
    if (!hecho) return null;
    var x = hecho;
    hecho = null;
    return h('div', { class: 'aviso ok cmp-hecho', role: 'status' }, h('span', null, x.texto), x.botones.length ? UI.acciones(x.botones) : null);
  }
  /**
   * "Cargando…", los datos (los trae pedir()) y después la pantalla: pintar(datos, e). e es lo que la persona ha escogido: {filtro, texto, ver (cuántas filas)}.
   * Al ponerse al día sola se pinta otra vez con el mismo e, y todo queda como lo tenía.
   */
  function cargar(ctx, pedir, pintar) {
    var listo = tomarHecho(), e = { filtro: '', texto: '', ver: 50 };
    function armar(r) {
      var campo = document.activeElement;
      U.vaciar(ctx.root);
      if (listo) ctx.root.appendChild(listo);
      pintar(r, e);
      if (ctx.root.contains(campo)) campo.focus({ preventScroll: true }); // el buscador es el mismo (ver buscador): puede seguir escribiendo
    }
    P.cargando(ctx.root);
    if (listo) { ctx.root.insertBefore(listo, ctx.root.firstChild); window.scrollTo(0, 0); }
    ctx.releer = function () { return pedir().then(armar); };
    return pedir().then(armar).then(null, function (x) { P.fallo(ctx, x); });
  }
  /** Buscador de una lista (e: ver cargar). */
  function buscador(e, que, pintar) {
    e.pintar = pintar;
    e.buscar = e.buscar || UI.buscador(que, function (t) { e.texto = UI.norm(t); e.ver = 50; e.pintar(); });
    return e.buscar.nodo;
  }
  /** Tabla de a 50 filas (e: ver cargar). */
  function listaLarga(cols, filas, opts, e) {
    var caja = h('div');
    (function pintar() {
      U.vaciar(caja).appendChild(P.tabla(cols, filas.slice(0, e.ver), opts));
      if (filas.length > e.ver) caja.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (filas.length - e.ver) + ')', function () { e.ver += 50; pintar(); })));
    })();
    return caja;
  }
  /** Filtros de un toque. lista: [{id, texto, n}] → {nodo, valor()} */
  function chips(etiqueta, lista, actual, alCambiar) {
    var caja = h('div', { class: 'chips', role: 'group', 'aria-label': etiqueta });
    (function pintar() {
      U.vaciar(caja);
      lista.forEach(function (x) {
        caja.appendChild(h('button', { type: 'button', class: 'chip', 'data-id': x.id, 'aria-pressed': x.id === actual ? 'true' : 'false', onClick: function () { actual = x.id; pintar(); alCambiar(actual); } },
          x.texto, x.n === undefined ? null : h('span', { class: 'num' }, x.n)));
      });
    })();
    return { nodo: caja, valor: function () { return actual; } };
  }
  function abrirFicha(ctx, e) {
    Equipos.ficha(ctx, { id: e.id, imei: e.imei });
  }

  // ---------- campos que se repiten ----------
  /** Proveedor con buscador. */
  function campoProveedor(ctx, o) { return UI.campoTercero(ctx, { tipo: 'proveedor', etiqueta: o.etiqueta || 'Proveedor', valor: o.valor, nombre: o.nombre, alElegir: o.alCambiar }); }
  /** Flete, aduana, seguro u otro costo que se reparte. → {nodo, valor()} */
  function campoConcepto(actual) {
    var n = UI.norm(actual || 'flete'), fijo = ['flete', 'aduana', 'seguro'].indexOf(n) >= 0;
    var otro = UI.campoTexto('¿Qué costo es?', { valor: fijo ? '' : actual, ejemplo: 'Ej.: bodegaje, comisión', max: 60 });
    var seg = opciones('¿Qué va a registrar?', [{ id: 'flete', texto: 'Flete' }, { id: 'aduana', texto: 'Aduana' }, { id: 'seguro', texto: 'Seguro' }, { id: 'otro', texto: 'Otro' }],
      { valor: fijo ? n : 'otro', alCambiar: function (v) { ver(otro.nodo, v === 'otro'); if (v === 'otro') otro.input.focus(); } });
    ver(otro.nodo, !fijo);
    return {
      nodo: h('div', { class: 'pila' }, seg.nodo, otro.nodo),
      valor: function () { var v = seg.valor(); if (v !== 'otro') return v; UI.falta(!otro.valor(), 'Escriba qué costo es.'); return otro.valor(); }
    };
  }
  /** Propone un número que llega tarde del servidor. Si la persona ya está en ese campo no se toca: se le mezclaría con lo que escribe. */
  function proponer(campo, n) { if (document.activeElement !== campo.input) campo.poner(n || null); }
  /** Opciones de un toque con la etiqueta arriba, como los demás campos. */
  function opciones(etiqueta, lista, o) {
    var s = UI.segmento(etiqueta, lista, Object.assign({ conEtiqueta: true }, o));
    s.nodo.classList.add('cmp-seg');
    return s;
  }
  var MONEDAS = [{ id: 'USDT', texto: 'USDT' }, { id: 'COP', texto: 'Pesos' }];
  /**
   * Tasa del día en que ocurrió algo. Propone la que quedó guardada ese día. Si no se sabe, la pide y deja usar la de hoy con un toque,
   * pero nunca la pone sola: lo de un día viejo quedaría en pesos que no son sin que nadie lo notara.
   * o: {datos() (tasa y tasas; null mientras llegan), fecha(), valor y fechaValor (la que ya tenía y de qué día es), escrita (la puso la persona), nota, alCambiar()}
   * → {nodo, valor(), refrescar() (cambió la fecha o llegaron los datos), escrita() (la que puso la persona, o '')}
   */
  function campoTasaDia(o) {
    var aMano = !!o.escrita, hoy = h('div', { class: 'cmp-tasa-hoy' });
    var c = UI.campoDinero('Tasa de ese día', { decimales: 2, valor: o.valor || null, alCambiar: function () { aMano = true; avisar(); } });
    c.input.addEventListener('blur', function () { if (!c.valor()) { aMano = false; setTimeout(avisar, 0); } }); // la dejó vacía: vuelve la de ese día
    function avisar() { refrescar(); o.alCambiar(); }
    function refrescar() {
      var d = o.datos(), dia = o.fecha() || U.hoyISO(), suya = o.valor && dia === o.fechaValor ? o.valor : tasaDe(d, dia), falta;
      if (d && !aMano) proponer(c, suya || o.valor);
      falta = !!d && !c.valor() && !suya;
      c.nota(falta ? sinTasaTxt(dia) : o.nota);
      U.vaciar(hoy);
      if (falta) hoy.appendChild(h('button', { type: 'button', class: 'chip', 'data-accion': 'tasa-hoy', onClick: function () { aMano = true; c.poner(d.tasa); avisar(); } }, 'La de hoy: ' + tasaTxt(d.tasa)));
    }
    refrescar();
    return { nodo: h('div', { class: 'cmp-tasa' }, c.nodo, hoy), valor: c.valor, refrescar: refrescar, escrita: function () { return aMano ? c.valor() || '' : ''; } };
  }

  /**
   * De qué cuenta sale un pago, cuánto y a qué tasa, con la cuenta hecha en vivo: lo que sale, lo que queda en la cuenta y lo que falta de la deuda.
   * o: {moneda (de la deuda), datos (cuentas_pago, tasa, tasas, gmf_4x1000), debe() (lo que se debe), valor (monto propuesto), sinMonto (paga todo lo que se debe),
   *     conFecha (pide la fecha), fecha() y tasa() (las de la pantalla, si aquí no se piden), alCambiar()}
   * → {nodo, refrescar(), valor() (lo que espera el servidor; corta con un mensaje si falta algo)}
   */
  function camposPago(o) {
    var d = o.datos, usdt = o.moneda === 'USDT', cuentas = d.cuentas_pago || [], tasa = 0, aMano = false;
    var mismas = cuentas.filter(function (c) { return (c.moneda === 'USDT') === usdt; });
    var ref = h('div', { class: 'cmp-ref' }), res = h('div', { class: 'cmp-cuentas', role: 'status' });
    var cuenta = UI.campoLista('¿De qué cuenta sale?', cuentas.map(function (c) { return { id: c.cuenta_id, texto: c.cuenta + ' · tiene ' + dinero(c.saldo, c.moneda) }; }), {
      vacio: 'Elija…', valor: mismas.length === 1 ? mismas[0].cuenta_id : '', alCambiar: function () { var c = cta(); gmf.poner(!!c && c.gmf); refrescar(); }
    });
    var fecha = o.conFecha ? UI.campoFecha('¿Qué día pagó?', { alCambiar: function () { refrescar(); } }) : null;
    var monto = o.sinMonto ? null : UI.campoDinero(usdt ? '¿Cuántos USDT paga?' : '¿Cuánto paga?', { moneda: o.moneda, valor: o.valor, alCambiar: function () { refrescar(); } });
    var campoTasa = UI.campoDinero('Tasa (pesos por USDT)', { decimales: 2, alCambiar: function (n) { tasa = n || 0; aMano = true; refrescar(); } });
    // Lo que salió de verdad manda: al escribirlo se ajusta la tasa (exacta, aunque se muestre con dos decimales).
    var sale = UI.campoDinero(usdt ? 'Pesos que salen' : 'USDT que salen', { moneda: usdt ? 'COP' : 'USDT', nota: 'Si salió otro valor, escríbalo: la tasa se ajusta sola.', alCambiar: function (n) {
      var p = paga();
      if (n && p) { tasa = usdt ? n / p : p / n; aMano = true; campoTasa.poner(tasa); }
      refrescar(true);
    } });
    var gmf = UI.casilla('Esta salida paga 4x1000', false, function () { refrescar(); });

    function cta() { return cuentas.filter(function (c) { return c.cuenta_id === cuenta.valor(); })[0] || null; }
    function dia() { return (fecha ? fecha.valor() : o.fecha ? o.fecha() : '') || U.hoyISO(); }
    function paga() { return monto ? monto.valor() || 0 : o.debe() || 0; }
    function usaTasa(c) { return usdt || (!!c && c.moneda === 'USDT'); }
    function linea(texto) { res.appendChild(h('p', null, texto)); }
    function opcionTasa(texto, v, sola) {
      ref.appendChild(h('button', { type: 'button', class: 'chip', 'aria-pressed': Math.abs(tasa - v) < 0.005 ? 'true' : 'false', onClick: function () { aMano = !sola; tasa = v; campoTasa.poner(v); refrescar(); } }, texto + ' ' + tasaTxt(v)));
    }
    function refrescar(escribiendoSale) {
      var propia = (o.tasa && o.tasa()) || tasaDe(d, dia()); // la que se escribió para ese día o la que quedó guardada
      if (!aMano) { tasa = propia; campoTasa.poner(tasa || null); }
      var c = cta(), wallet = !!c && c.moneda === 'USDT', conTasa = usaTasa(c), cruza = !!c && wallet !== usdt, p = paga();
      var s = !c || !p ? 0 : !cruza ? p : !tasa ? 0 : usdt ? Math.round(p * tasa) : redondo(p / tasa, 'USDT');
      ver(campoTasa.nodo, conTasa); ver(sale.nodo, cruza); ver(gmf.nodo, !!c && !wallet);
      if (!escribiendoSale) sale.poner(s || null);
      U.vaciar(ref);
      campoTasa.nota(conTasa && !tasa && !propia ? sinTasaTxt(dia()) : '');
      if (conTasa) {
        ref.appendChild(h('span', { class: 'nota' }, 'Usar la tasa:'));
        if (propia) opcionTasa(dia() === U.hoyISO() ? 'de hoy' : 'de ese día', propia, true); else opcionTasa('de hoy', U.num(d.tasa));
        if (wallet && c.costo_usdt_promedio) opcionTasa('promedio de la wallet', c.costo_usdt_promedio);
      }
      U.vaciar(res);
      var queda = 0, antes = false;
      if (s) {
        var imp = !wallet && gmf.valor() ? Math.round(s * U.num(d.gmf_4x1000 || 0.004)) : 0;
        queda = redondo(c.saldo - s - imp, c.moneda); antes = !!c.desde && dia() < c.desde;
        linea('Salen ' + dinero(s, c.moneda) + (imp ? ' y ' + pesos(imp) + ' de 4x1000' : '') + ' de ' + c.cuenta + '.' + (antes || queda < 0 ? '' : ' Le quedan ' + dinero(queda, c.moneda) + '.'));
        if (wallet && usdt && tasa) linea('En pesos son ' + pesos(Math.round(s * tasa)) + '.');
      }
      if (monto && p && o.debe()) {
        var falta = redondo(o.debe() - p, o.moneda);
        if (falta < 0) res.appendChild(U.aviso('error', 'Está pagando ' + dinero(-falta, o.moneda) + ' más de lo que se debe.'));
        else linea(falta ? 'Quedan por pagar ' + dinero(falta, o.moneda) + '.' : 'Con esto queda todo pagado.');
      }
      if (antes) res.appendChild(U.aviso('info', 'Es anterior al saldo inicial de esa cuenta (' + U.fecha(c.desde) + '): el pago queda registrado, pero no cambia el saldo.'));
      else if (queda < 0) res.appendChild(U.aviso('adv', 'No alcanza: ' + c.cuenta + ' tiene ' + dinero(c.saldo, c.moneda) + '. Revise si falta registrar plata que ya entró; el pago se puede guardar así.'));
      if (o.alCambiar) o.alCambiar();
    }
    refrescar();
    return {
      nodo: h('div', { class: 'pila' }, cuenta.nodo, h('div', { class: 'campos cmp-campos' }, monto ? monto.nodo : null, campoTasa.nodo, sale.nodo, fecha ? fecha.nodo : null), ref, gmf.nodo, res),
      refrescar: function () { refrescar(); },
      valor: function () {
        var c = cta(), p = {};
        UI.falta(!c, 'Elija de qué cuenta sale el pago.');
        UI.falta(monto && !monto.valor(), 'Escriba cuánto paga.');
        UI.falta(usaTasa(c) && !tasa, 'Escriba la tasa (pesos por USDT).');
        p.cuenta_id = c.cuenta_id;
        if (monto) p.monto = monto.valor();
        if (fecha) p.fecha = fecha.valor();
        if (usaTasa(c)) p.tasa = tasa;
        if (c.moneda !== 'USDT') p.gmf = gmf.valor();
        return p;
      }
    };
  }

  // ---------- una deuda: su historia y lo que se puede hacer con ella ----------
  /** Un paso por renglón: el día que ocurrió, cada pago a su tasa y lo que falta a la tasa de hoy. o.anular(pago): pone el botón en cada pago. o.usar(): el de lo pagado de más. */
  function historia(c, datos, o) {
    var usdt = c.moneda === 'USDT', lista = h('ol', { class: 'cmp-linea' });
    function paso(clase, cuando, texto, detalle, btn) {
      lista.appendChild(h('li', { class: 'cmp-paso ' + clase }, h('div', { class: 'cmp-paso-txt' }, h('span', { class: 'cmp-cuando' }, cuando), h('b', null, texto), detalle ? h('small', null, detalle) : null), btn || null));
    }
    paso('', U.fecha(c.fecha), (esMercancia(c) ? 'Pidió ' : conceptoTxt(c) + ' por ') + dinero(c.valor, c.moneda), usdt ? 'Ese día valía ' + pesos(c.valor_registro_cop) + ' (tasa ' + tasaTxt(c.tasa_registro) + ')' : '');
    c.pagos.concat(c.pagos_anulados.map(function (p) { return Object.assign({ nulo: true }, p); })).sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id < b.id ? -1 : 1; }).forEach(function (p) {
      var cruza = (p.moneda_cuenta === 'USDT') !== usdt && p.salio;
      paso(p.nulo ? 'nulo' : '', U.fecha(p.fecha), pagoTxt(p, c.moneda), [
        p.tipo === 'usado' && usdt ? 'Pasaron a ' + tasaTxt(p.tasa) + ', la tasa a la que los pagó' : origenTxt(p) + (cruza && !usdt ? (p.salio < 0 ? ' (entraron ' : ' (salieron ') + usdtTxt(Math.abs(p.salio)) + ' a ' + tasaTxt(p.tasa) + ')' : ''), p.nota
      ].filter(Boolean).join(' · '),
        !p.nulo && o && o.anular ? h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'anular-pago', 'aria-label': 'Anular: ' + pagoTxt(p, c.moneda) + ', del ' + U.fecha(p.fecha), onClick: function () { o.anular(p); } }, 'Anular') : null);
    });
    if (debe(c)) paso('falta', 'Hoy', 'Falta ' + dinero(c.pendiente, c.moneda) + (usdt ? ' a ' + tasaTxt(datos.tasa) + ' = ' + pesos(c.pendiente_cop) : ''), c.vence ? (vencida(c) ? 'Venció' : 'Vence') + ' el ' + U.fecha(c.vence) : '');
    if (c.a_favor) paso('falta', 'Hoy', 'Hay ' + dinero(c.a_favor, c.moneda) + ' pagados de más', 'Úselos en otra deuda con este proveedor o anote si se los devolvió.', o && o.usar ? boton('Usarlos', o.usar, 'btn-peq', 'sobrante') : null);
    return lista;
  }
  /** "Con lo que falta a la tasa de hoy cuesta $ X: subió $ Y desde ese día." */
  function balance(c) {
    if (c.moneda !== 'USDT' || c.estado === 'anulada') return null;
    var dif = c.diferencia_cop, t = debe(c) ? 'Con lo que falta a la tasa de hoy, cuesta ' : 'En total costó ';
    return h('p', { class: 'cmp-balance' }, t, h('b', null, pesos(c.costo_cop)), dif ? [': ', h('b', { class: dif > 0 ? 'negativo' : 'positivo' }, pesos(Math.abs(dif)) + (dif > 0 ? ' más' : ' menos')), ' que el día en que ocurrió, por el cambio de la tasa.'] : ', lo mismo que el día en que ocurrió.');
  }

  /** alCambiar(texto, botones) después de cada cambio guardado. propia: ver U.modal. */
  function pagar(ctx, c, datos, alCambiar, propia) {
    var campos = camposPago({ moneda: c.moneda, datos: datos, valor: c.pendiente, debe: function () { return c.pendiente; }, conFecha: true });
    var nota = UI.campoTexto('Nota', { ejemplo: 'Opcional: número de la transferencia', max: 200 });
    var favor = (datos.a_favor || []).filter(function (s) { return c.proveedor_id && s.proveedor_id === c.proveedor_id && s.moneda === c.moneda; })[0];
    var m = UI.formulario({
      titulo: 'Pagar · ' + deudaTxt(c), texto: 'Guardar pago', accion: 'pagarProveedor', propia: propia,
      cuerpo: [favor ? avisoFavor(favor, 'Usarlos aquí', function () { m.cerrar(); usarSobrante(ctx, favor, datos, alCambiar, c.id); }) : null, parrafo('Falta ' + dinero(c.pendiente, c.moneda) + (c.moneda === 'USDT' ? ': a la tasa de hoy (' + tasaTxt(datos.tasa) + ') son ' + pesos(c.pendiente_cop) : '') + '. Puede pagar todo o una parte.', 'cmp-guia'), campos.nodo, nota.nodo],
      datos: function () { var d = campos.valor(); UI.falta(d.monto > c.pendiente, 'Solo falta ' + dinero(c.pendiente, c.moneda) + '.'); d.cxp_id = c.id; d.nota = nota.valor(); return d; },
      alGuardar: function (r) {
        var nuevo = r.pagos.filter(function (p) { return !c.pagos.some(function (x) { return x.id === p.id; }); })[0];
        alCambiar((nuevo ? pagoTxt(nuevo, r.moneda) + ' desde ' + nuevo.cuenta + '. ' : 'Pago guardado. ') + comoQueda(r));
      }
    });
  }
  function anularPago(c, p, alCambiar) {
    var v = dinero(Math.abs(p.monto), c.moneda), pago = p.tipo === 'pago', suya = deudaTxt(c);
    UI.pedirMotivo({
      titulo: pago ? 'Anular pago' : p.tipo === 'devolucion' ? 'Anular la devolución' : 'Anular el cruce', boton: pago ? 'Anular pago' : 'Anular', accion: 'anularPagoProveedor',
      texto: pago ? 'Se anula el pago del ' + U.fecha(p.fecha) + ' por ' + v + '. La plata vuelve a ' + p.cuenta + ' y la deuda queda como estaba.'
        : p.tipo === 'devolucion' ? 'Se anula la devolución de ' + v + ': salen de ' + p.cuenta + ' y vuelven a quedar pagados de más.'
          : v + ' vuelven a quedar pagados de más en ' + (p.tipo === 'usado' ? suya : p.cruce.deuda) + ', y a ' + (p.tipo === 'usado' ? p.cruce.deuda : suya) + ' le vuelven a faltar.',
      datos: function (m) { return { id: p.id, motivo: m }; },
      alGuardar: function (r) { alCambiar((pago ? 'Pago anulado. ' : 'Anulado. ') + comoQueda(r)); }
    });
  }
  /** "PROVEEDOR le debe 800 USDT: los pagó de más en Mercancía del pedido P-0002." con su botón. s: uno de datos.a_favor. */
  function avisoFavor(s, texto, clic) {
    return h('div', { class: 'aviso info cmp-favor' }, h('span', null, (s.proveedor ? s.proveedor + ' le debe ' : 'Le deben ') + dinero(s.valor, s.moneda) + ': los pagó de más en ' + s.deuda + '.'), UI.acciones([{ id: 'sobrante', texto: texto, clic: clic }]));
  }
  /** Qué se hizo con lo pagado de más: pagar otra deuda del mismo proveedor o anotar que lo devolvió. s: uno de datos.a_favor. a: la deuda en la que se va a usar, si ya se sabe. */
  function usarSobrante(ctx, s, datos, alCambiar, a) {
    var usdt = s.moneda === 'USDT', deudas = s.deudas, cuentas = datos.cuentas_pago, mismas = cuentas.filter(function (c) { return (c.moneda === 'USDT') === usdt; }), res = h('div', { class: 'cmp-cuentas', role: 'status' });
    var nada = parrafo('No le debe nada más en ' + (usdt ? 'USDT' : 'pesos') + ' a ' + (s.proveedor || 'ese proveedor') + '. Cuando anote otro pedido con ese proveedor, al pagarlo la app le ofrece usarlos.', 'cmp-guia');
    var que = opciones('¿Qué va a hacer con eso?', [{ id: 'usar', texto: 'Pagar otra deuda' }, { id: 'devuelto', texto: 'Me lo devolvieron' }], { valor: deudas.length ? 'usar' : 'devuelto', alCambiar: proponerTodo });
    var deuda = UI.campoLista('¿Cuál deuda?', deudas.map(function (c) { return { id: c.cxp_id, texto: c.deuda + ' · falta ' + dinero(c.valor, s.moneda) }; }), { valor: a || (deudas[0] || {}).cxp_id, alCambiar: proponerTodo });
    var cuenta = UI.campoLista('¿A qué cuenta entró?', cuentas.map(function (c) { return { id: c.cuenta_id, texto: c.cuenta }; }), { vacio: 'Elija…', valor: mismas.length === 1 ? mismas[0].cuenta_id : '', alCambiar: refrescar });
    var monto = UI.campoDinero(usdt ? '¿Cuántos USDT?' : '¿Cuánto?', { moneda: s.moneda, alCambiar: refrescar });
    var entro = UI.campoDinero(usdt ? 'Pesos que entraron' : 'USDT que entraron', { moneda: usdt ? 'COP' : 'USDT', alCambiar: refrescar });
    var fecha = UI.campoFecha('¿Qué día?', { alCambiar: refrescar }), nota = UI.campoTexto('Nota', { ejemplo: 'Opcional', max: 200 });
    function usar() { return que.valor() === 'usar'; }
    function destino() { return usar() ? deudas.filter(function (c) { return c.cxp_id === deuda.valor(); })[0] || null : null; }
    function cta() { return usar() ? null : cuentas.filter(function (c) { return c.cuenta_id === cuenta.valor(); })[0] || null; }
    function cruza() { var c = cta(); return !!c && (c.moneda === 'USDT') !== usdt; }
    function tasa() { var v = monto.valor(), e = entro.valor(); return v && e ? (usdt ? e / v : v / e) : 0; }
    function proponerTodo() { var c = destino(); monto.poner(c ? Math.min(s.valor, c.valor) : s.valor); refrescar(); }
    function linea(t) { res.appendChild(h('p', null, t)); }
    function refrescar() {
      var c = destino(), k = cta(), v = monto.valor() || 0, sin = usar() && !deudas.length;
      ver(nada, sin); ver(deuda.nodo, usar() && !sin); ver(cuenta.nodo, !usar()); ver(entro.nodo, cruza()); [monto, fecha, nota].forEach(function (x) { ver(x.nodo, !sin); });
      U.vaciar(res);
      if (sin || !v) return;
      if (v > s.valor) { res.appendChild(U.aviso('error', 'Solo hay ' + dinero(s.valor, s.moneda) + ' pagados de más.')); return; }
      if (c && v > c.valor) { res.appendChild(U.aviso('error', 'De ' + c.deuda + ' solo falta ' + dinero(c.valor, s.moneda) + '.')); return; }
      if (c) linea(c.deuda + (v < c.valor ? ': quedan por pagar ' + dinero(redondo(c.valor - v, s.moneda), s.moneda) + '.' : ': con esto queda todo pagado.'));
      if (k && (!cruza() || tasa())) linea('Entran ' + dinero(cruza() ? entro.valor() : v, k.moneda) + ' a ' + k.cuenta + (cruza() ? ', a ' + tasaTxt(tasa()) + ' por USDT' : '') + '.' + (k.desde && fecha.valor() < k.desde ? ' Es anterior al saldo inicial de esa cuenta: queda registrado, pero no cambia el saldo.' : ''));
      if (v < s.valor) linea('Todavía quedan ' + dinero(redondo(s.valor - v, s.moneda), s.moneda) + ' pagados de más.');
    }
    proponerTodo();
    UI.formulario({
      titulo: 'Usar lo pagado de más', texto: 'Guardar', accion: 'usarSobrante',
      cuerpo: [parrafo((s.proveedor || 'El proveedor') + ' le debe ' + dinero(s.valor, s.moneda) + ': los pagó de más en ' + s.deuda + '.', 'cmp-guia'), que.nodo, nada, deuda.nodo, cuenta.nodo, h('div', { class: 'campos cmp-campos' }, monto.nodo, entro.nodo, fecha.nodo), res, nota.nodo],
      datos: function () {
        var c = destino(), k = cta(), d = { cxp_id: s.cxp_id, monto: monto.valor(), fecha: fecha.valor(), nota: nota.valor() };
        UI.falta(usar() && !c, 'No hay otra deuda con ese proveedor para pagarla con esto.');
        UI.falta(!usar() && !k, 'Elija a qué cuenta entró.');
        UI.falta(!d.monto, 'Escriba cuánto.');
        UI.falta(d.monto > s.valor, 'Solo hay ' + dinero(s.valor, s.moneda) + ' pagados de más.');
        if (c) UI.falta(d.monto > c.valor, 'De ' + c.deuda + ' solo falta ' + dinero(c.valor, s.moneda) + '.');
        UI.falta(cruza() && !tasa(), usdt ? 'Escriba cuántos pesos entraron.' : 'Escriba cuántos USDT entraron.');
        if (c) d.a_cxp_id = c.cxp_id; else d.cuenta_id = k.cuenta_id;
        if (cruza()) d.tasa = tasa();
        return d;
      },
      alGuardar: function (r) {
        var c = destino(), k = cta(), v = monto.valor(), falta = c ? redondo(c.valor - v, s.moneda) : 0;
        alCambiar(c ? 'Usó ' + dinero(v, s.moneda) + ' en: ' + c.deuda + '. ' + (falta > 0 ? 'Le faltan ' + dinero(falta, s.moneda) + '.' : 'Ya está todo pagado.')
          : 'Entraron ' + dinero(cruza() ? entro.valor() : v, k.moneda) + ' a ' + k.cuenta + ', de la devolución.' + (r.a_favor ? ' Quedan ' + dinero(r.a_favor, r.moneda) + ' pagados de más.' : ''),
        c && c.pedido_id ? [{ id: 'ver-otro', texto: 'Ver ese pedido', clic: function () { ctx.ir('compras', 'pedidos', { p: c.pedido_id }); } }] : []);
      }
    });
  }
  /** Lo que recibe `historia` para que se puedan anular los pagos y usar lo pagado de más. */
  function accionesHistoria(ctx, c, datos, alCambiar) {
    var s = (datos.a_favor || []).filter(function (x) { return x.cxp_id === c.id; })[0];
    return { anular: function (p) { anularPago(c, p, alCambiar); }, usar: s ? function () { usarSobrante(ctx, s, datos, alCambiar); } : null };
  }
  function anularDeuda(c, alCambiar) {
    UI.pedirMotivo({
      titulo: 'Anular · ' + conceptoTxt(c), boton: 'Anular', accion: 'anularPorPagar',
      texto: deudaTxt(c) + ' por ' + dinero(c.valor, c.moneda) + (c.equipos ? ' deja de sumar al costo de ' + equiposTxt(c.equipos) + '.' : c.gasto ? ' sale de lo que se debe y deja de contar como gasto.' : ' sale de lo que se debe.'),
      datos: function (m) { return { id: c.id, motivo: m }; }, alGuardar: function () { alCambiar('Anulado: ' + deudaTxt(c) + ' por ' + dinero(c.valor, c.moneda) + '.'); }
    });
  }
  /** Deuda suelta nueva (c = null), o corregir una deuda suelta, un flete u otro costo. */
  function formDeuda(ctx, c, datos, alCambiar, inicial) {
    var costo = c && esCosto(c), conPagos = !!c && c.pagos.length > 0, i = inicial || {};
    var concepto = costo ? campoConcepto(c.concepto) : UI.campoTexto('¿Qué se debe?', { valor: c ? c.concepto : '', ejemplo: 'Ej.: saldo anterior, accesorios', max: 60 });
    var prov = campoProveedor(ctx, { etiqueta: '¿A quién?', valor: c ? c.proveedor_id : i.proveedor_id, nombre: c ? c.proveedor : '' });
    var valor = UI.campoDinero('Valor', { moneda: c ? c.moneda : 'COP', valor: c ? c.valor : null, alCambiar: refrescar });
    var moneda = opciones('Moneda', MONEDAS, { valor: c ? c.moneda : 'COP', alCambiar: function (m) { valor.moneda(m); refrescar(); } });
    var fecha = UI.campoFecha('¿Desde cuándo se debe?', { valor: c ? c.fecha : '', alCambiar: function () { tasa.refrescar(); refrescar(); } });
    var tasa = campoTasaDia({ datos: function () { return datos; }, fecha: function () { return fecha.valor(); }, valor: c && c.tasa_registro, fechaValor: c && c.fecha, alCambiar: refrescar });
    var vence = UI.campoFecha('Vence', { vacia: true, futura: true, valor: c ? c.vence : '', nota: 'Opcional' });
    var nota = UI.campoTexto('Nota', { valor: c ? c.nota : '', ejemplo: 'Opcional', max: 300 });
    // Solo una deuda suelta puede ser un gasto: lo de un pedido o de unos equipos suma al costo. Lo normal es que no lo sea.
    var gasto = costo ? null : opciones('¿Es un gasto?', [{ id: 'no', texto: 'No' }, { id: 'si', texto: 'Sí, es un gasto' }], { valor: c && c.gasto ? 'si' : 'no', alCambiar: pintarGasto });
    var queEs = parrafo('', 'cmp-guia'), zonaCat = h('div'), cat = null;
    function esGasto() { return !!gasto && gasto.valor() === 'si'; }
    function pintarGasto() {
      queEs.textContent = esGasto() ? 'Arriendo, publicidad, contador… Cuenta como gasto desde esa fecha, aunque todavía no lo haya pagado.' : 'No baja la ganancia. Es lo normal si es mercancía o algo que ya debía desde antes de usar la app.';
      if (esGasto() && !cat) { cat = Gastos.campoCategoria(ctx, c && c.gasto ? c.gasto.categoria_id : ''); zonaCat.appendChild(cat.nodo); }
      ver(zonaCat, esGasto());
    }
    if (gasto) pintarGasto();
    function refrescar() {
      var u = moneda.valor() === 'USDT', v = valor.valor();
      ver(tasa.nodo, u);
      valor.nota(u && v && tasa.valor() ? 'Ese día eran ' + pesos(v * tasa.valor()) : '');
    }
    ver(moneda.nodo, !conPagos); // con pagos no se puede cambiar
    refrescar();
    UI.formulario({
      titulo: !c ? 'Nueva deuda' : 'Corregir · ' + conceptoTxt(c), accion: 'guardarPorPagar',
      cuerpo: [
        c ? null : parrafo('Para lo que debe y no es de un pedido: un saldo de antes de usar la app o un gasto que todavía no ha pagado. Los arreglos de equipos van en Inventario › Servicio técnico.', 'cmp-guia'),
        concepto.nodo, gasto ? h('div', { class: 'pila cmp-gasto' }, gasto.nodo, queEs, zonaCat) : null, prov.nodo, moneda.nodo, h('div', { class: 'campos cmp-campos' }, valor.nodo, fecha.nodo, tasa.nodo, vence.nodo), nota.nodo,
        conPagos ? parrafo('Ya pagó ' + dinero(c.pagado, c.moneda) + ': el valor no puede ser menor.') : null
      ],
      datos: function () {
        var k = concepto.valor();
        UI.falta(!k, 'Escriba qué se debe.');
        UI.falta(!valor.valor(), 'Escriba el valor.');
        var d = { concepto: k, proveedor_id: prov.elegido(), moneda: moneda.valor(), valor: valor.valor(), fecha: fecha.valor(), vence: vence.valor(), nota: nota.valor() };
        if (c) d.id = c.id;
        if (d.moneda === 'USDT') { UI.falta(!tasa.valor(), 'Escriba la tasa de ese día.'); d.tasa = tasa.valor(); }
        if (gasto) d.es_gasto = esGasto();
        if (d.es_gasto) d.categoria_id = cat.valor();
        return d;
      },
      alGuardar: function (r) {
        alCambiar((c ? 'Corregido: ' : 'Anotado: ') + deudaTxt(r) + ' por ' + dinero(r.valor, r.moneda) + (r.proveedor ? ' a ' + r.proveedor : '') + '.' +
          (r.gasto ? ' Cuenta como gasto en ' + r.gasto.categoria + '.' : c && c.gasto ? ' Ya no cuenta como gasto.' : ''));
      }
    });
  }
  /** Botones de una deuda según su estado. La mercancía se corrige editando el pedido; un arreglo, en la ficha del equipo. */
  function botonesDeuda(ctx, c, datos, alCambiar) {
    var propia = !esMercancia(c) && !c.arreglo_equipo_id && c.estado !== 'anulada';
    return [
      debe(c) ? { id: 'pagar', texto: 'Pagar', clase: 'btn-pri', clic: function () { pagar(ctx, c, datos, alCambiar); } } : null,
      propia ? { id: 'corregir', texto: 'Corregir', clic: function () { formDeuda(ctx, c, datos, alCambiar); } } : null,
      propia && !c.pagos.length ? { id: 'anular-deuda', texto: 'Anular', clase: 'btn-peligro', clic: function () { anularDeuda(c, alCambiar); } } : null
    ];
  }
  /** Ventana con toda la historia de una deuda. o, si la abre otra pantalla: {alCambiar(texto, botones) (en vez de recargar esta), botones (de más, como en UI.acciones)} */
  function verDeuda(ctx, c, datos, o) {
    var m = U.modal(deudaTxt(c), { propia: !!o }); // o: la abre conDeuda, que la acaba de traer
    function alCambiar(texto, botones) { m.cerrar(); if (o && o.alCambiar) o.alCambiar(texto, botones); else seguir(ctx, texto, botones); }
    m.cuerpo.appendChild(h('div', { class: 'cmp-cab' }, h('b', null, c.proveedor || 'Sin proveedor'), estadoDeuda(c)));
    m.cuerpo.appendChild(historia(c, datos, accionesHistoria(ctx, c, datos, alCambiar)));
    var b = balance(c);
    if (b) m.cuerpo.appendChild(b);
    if (esCosto(c) && c.equipos && c.por_equipo_cop) m.cuerpo.appendChild(parrafo('Le tocan ' + pesos(c.por_equipo_cop) + ' a cada uno de ' + (c.equipos === 1 ? 'su equipo' : 'los ' + c.equipos + ' equipos') + (c.equipos_texto ? ' (' + c.equipos_texto + ')' : '') + '.'));
    if (c.gasto) m.cuerpo.appendChild(parrafo('Es un gasto: ' + c.gasto.categoria + '. Cuenta desde el ' + U.fecha(c.fecha) + (debe(c) ? ', aunque falte pagarlo.' : '.')));
    if (c.nota) m.cuerpo.appendChild(parrafo('Nota: ' + c.nota));
    if (c.arreglo_equipo_id) m.cuerpo.appendChild(parrafo('Es de un arreglo: para corregirla o anularla abra el equipo, así también cambia lo que costó.'));
    if (!esMercancia(c) && c.pagos.length) m.cuerpo.appendChild(parrafo('Para anular esta deuda, primero anule sus pagos.'));
    if (c.pedido_id) m.pie.appendChild(boton('Ver el pedido', function () { m.cerrar(); ctx.ir('compras', 'pedidos', { p: c.pedido_id }); }));
    if (c.arreglo_equipo_id) m.pie.appendChild(boton('Ver el equipo', function () { m.cerrar(); abrirFicha(ctx, { id: c.arreglo_equipo_id }); }));
    ((o && o.botones) || []).forEach(function (a) { m.pie.appendChild(boton(a.texto, function () { m.cerrar(); a.clic(); }, a.clase, a.id)); });
    botonesDeuda(ctx, c, datos, alCambiar).filter(Boolean).reverse().forEach(function (a) { m.pie.appendChild(boton(a.texto, a.clic, a.clase, a.id)); });
    return m;
  }
  /** Para las pantallas que solo saben el id de una deuda: la trae y sigue con hacer(deuda, datos). titulo: el de la ventana mientras llega. */
  function conDeuda(ctx, id, titulo, hacer) {
    if (!ctx.admin) return null;
    var m = U.modal(titulo || 'Por pagar', { propia: true });
    (function traer() {
      U.vaciar(m.cuerpo).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      function esa(datos) { return datos.cuentas.filter(function (x) { return x.id === id; })[0]; }
      UI.leer('listarPorPagar', { estado: 'todas' }).then(function (datos) {
        return esa(datos) ? datos : API.llamar('listarPorPagar', { estado: 'todas' }, { sirve: 3000 }); // con lo que se leyó hace un rato no basta para decir que no está: la pudo dejar el otro hace un momento
      }).then(function (datos) {
        if (!m.dlg.open) return; // la cerró antes de que llegara
        var c = esa(datos);
        m.cerrar();
        if (c) hacer(c, datos); else ctx.avisar('adv', 'Esa deuda ya no aparece en Compras › Por pagar.');
      }, function (e) {
        U.vaciar(m.cuerpo).appendChild(U.aviso('error', e.message));
        m.cuerpo.appendChild(boton('Volver a intentar', traer));
      });
    })();
    return m;
  }

  /** Columnas y exportación de una lista de deudas ("Por pagar" y "Flete"). */
  function columnasDeudas(ctx, datos, conEquipos) {
    return [
      { t: conEquipos ? 'Concepto' : 'Deuda', prin: true, v: function (c) { return doble(conceptoTxt(c) + (c.pedido_numero ? ' · ' + c.pedido_numero : ''), [c.proveedor, c.gasto ? 'Gasto: ' + c.gasto.categoria : '', c.equipos_texto || (c.pedido_id ? '' : corto(c.nota, 70))].filter(Boolean).join(' · ')); } }, // una deuda suelta se reconoce por su nota
      { t: 'Fecha', cls: 'cmp-fecha', v: function (c) { return doble(U.fecha(c.fecha), c.vence && debe(c) && !vencida(c) ? 'vence ' + U.fecha(c.vence) : ''); } },
      { t: 'Valor', n: true, v: function (c) { return doble(dinero(c.valor, c.moneda), c.moneda === 'USDT' ? 'valía ' + pesos(c.valor_registro_cop) + ' a ' + tasaTxt(c.tasa_registro) : ''); } },
      conEquipos ? { t: 'Por equipo', n: true, v: function (c) { return c.por_equipo_cop === null ? '' : doble(pesos(c.por_equipo_cop), 'entre ' + equiposTxt(c.equipos)); } } : null,
      { t: 'Pagado', n: true, v: function (c) { return !c.pagado ? 'Nada' : doble(dinero(c.pagado, c.moneda), c.moneda === 'USDT' ? pesos(c.pagado_cop) + ' a ' + tasaTxt(c.pagado_cop / c.pagado) : ''); } },
      { t: 'Falta', n: true, v: function (c) { return !debe(c) ? '' : doble(h('b', null, dinero(c.pendiente, c.moneda)), c.moneda === 'USDT' ? 'hoy ' + pesos(c.pendiente_cop) : ''); } },
      { t: 'Por la tasa', n: true, v: cambio },
      { t: 'Estado', v: estadoDeuda },
      { t: '', cls: 'cmp-botones', v: function (c) { return UI.acciones([debe(c) ? { id: 'pagar', texto: 'Pagar', clase: 'btn-pri', clic: function () { pagar(ctx, c, datos, function (t, b) { seguir(ctx, t, b); }); } } : null, { id: 'ver', texto: 'Ver', aria: 'Ver ' + deudaTxt(c), clic: function () { verDeuda(ctx, c, datos); } }]); } }
    ].filter(Boolean);
  }
  function hojaDeudas(lista, nombre) {
    return {
      nombre: nombre, encabezados: ['Fecha', 'Vence', 'Concepto', 'Proveedor', 'Pedido', 'Equipos', 'Moneda', 'Valor', 'Tasa de ese día', 'Valía en pesos', 'Pagado', 'Pagado en pesos', 'Falta', 'Falta en pesos (hoy)', 'Costo en pesos', 'Cambio por la tasa', 'Estado', 'Nota', 'Gasto'],
      filas: lista.map(function (c) {
        return [c.fecha, c.vence, conceptoTxt(c), c.proveedor, c.pedido_numero, c.equipos || '', c.moneda === 'USDT' ? 'USDT' : 'Pesos', c.valor, P.nv(c.tasa_registro), c.valor_registro_cop, c.pagado, c.pagado_cop, c.pendiente, c.pendiente_cop, c.costo_cop, c.moneda === 'USDT' ? c.diferencia_cop : '', estadoDeudaTxt(c), c.nota, c.gasto ? c.gasto.categoria : ''];
      })
    };
  }
  function hojaPagos(lista) {
    var filas = [];
    lista.forEach(function (c) { c.pagos.forEach(function (p) { filas.push([p.fecha, deudaTxt(c), c.proveedor, p.tipo === 'usado' ? 'Se usó en: ' + p.cruce.deuda : origenTxt(p), c.moneda === 'USDT' ? 'USDT' : 'Pesos', p.monto, P.nv(p.tasa), p.monto_cop, p.nota]); }); });
    return { nombre: 'Pagos', encabezados: ['Fecha', 'Deuda', 'Proveedor', 'De dónde salió', 'Moneda', 'Pagó', 'Tasa', 'En pesos', 'Nota'], filas: filas.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }) };
  }

  // ---------- flete y otros costos ----------
  /**
   * Ventana para registrar un flete u otro costo. o: {datos (cuentas_pago, tasa, tasas), pedido (si ya se sabe de cuál es), pedidos (para elegir), equipos_ids, alCambiar(texto, botones)}
   */
  function formFlete(ctx, o) {
    var datos = o.datos, elegidos = [], pago = null;
    var para = o.pedido ? 'pedido' : o.equipos_ids ? 'equipos' : 'pedido';
    var concepto = campoConcepto('flete');
    var pedido = o.pedido ? null : UI.combo('¿De qué pedido es?', {
      items: o.pedidos || [], vacio: 'Buscar por número, proveedor o producto…', texto: function (p) { return p.numero + ' · ' + p.proveedor; },
      detalle: function (p) { return U.fecha(p.fecha) + ' · ' + p.productos + (p.flete_cop ? ' · ya tiene flete' : ''); }, alElegir: function () { refrescar(); }
    });
    var msgEq = h('p', { class: 'cmp-elegidos', role: 'status' });
    var sel = UI.selectorEquipos({
      equipos: [], porTanda: 6, elegido: function (e) { return elegidos.indexOf(e.id) >= 0; }, detalle: function (e) { return 'llegó ' + U.fecha(e.fecha_ingreso); },
      alAgregar: function (e) { elegidos.push(e.id); refrescar(); }, alQuitar: function (e) { elegidos.splice(elegidos.indexOf(e.id), 1); refrescar(); }
    });
    var zonaEq = h('div', { class: 'pila cmp-sel' }, sel.nodo, msgEq), pedidos = false;
    function verEquipos() { // el inventario solo se pide si de verdad se va a elegir
      if (pedidos) return;
      pedidos = true;
      U.vaciar(msgEq).appendChild(document.createTextNode('Buscando los equipos…'));
      UI.equipos().then(function (l) {
        if (o.equipos_ids) elegidos = l.filter(function (e) { return o.equipos_ids.indexOf(e.id) >= 0; }).map(function (e) { return e.id; });
        sel.equipos(l); refrescar();
      }, function (e) { msgEq.textContent = e.message; pedidos = false; });
    }
    var cual = o.pedido ? null : opciones('¿A qué equipos les toca?', [{ id: 'pedido', texto: 'A los de un pedido' }, { id: 'equipos', texto: 'A los que yo escoja' }], { valor: para, alCambiar: function (v) { para = v; if (v === 'equipos') verEquipos(); refrescar(); } });
    var valor = UI.campoDinero('Valor', { moneda: 'USDT', alCambiar: function () { refrescar(); } });
    var moneda = opciones('Moneda', MONEDAS, { alCambiar: function (m) { valor.moneda(m); armarPago(); refrescar(); } });
    var fecha = UI.campoFecha('¿Qué día ocurrió?', { alCambiar: function () { tasa.refrescar(); refrescar(); } });
    var tasa = campoTasaDia({ datos: function () { return datos; }, fecha: function () { return fecha.valor(); }, alCambiar: function () { refrescar(); } });
    var prov = campoProveedor(ctx, { etiqueta: 'Transportadora o proveedor (opcional)' });
    var nota = UI.campoTexto('Nota', { ejemplo: 'Opcional: número de guía', max: 300 });
    var zonaPago = h('div', { class: 'cmp-parte oculto' });
    var yaPago = opciones('¿Ya lo pagó?', [{ id: 'no', texto: 'Queda por pagar' }, { id: 'si', texto: 'Ya lo pagué' }], { alCambiar: function () { armarPago(); refrescar(); } });
    var reparto = h('div', { class: 'cmp-reparto', role: 'status' });
    function armarPago() {
      var si = yaPago.valor() === 'si';
      ver(zonaPago, si);
      pago = si ? camposPago({ moneda: moneda.valor(), datos: datos, sinMonto: true, debe: function () { return valor.valor() || 0; }, fecha: function () { return fecha.valor(); }, tasa: function () { return tasa.valor(); } }) : null;
      U.vaciar(zonaPago);
      if (pago) zonaPago.appendChild(pago.nodo);
    }
    function unidades() { if (para === 'equipos') return elegidos.length; var p = o.pedido || (pedido && pedido.item()); return p ? p.unidades : 0; }
    function refrescar() {
      var u = moneda.valor() === 'USDT', v = valor.valor() || 0, n = unidades(), t = tasa.valor() || 0;
      if (pedido) ver(pedido.nodo, para === 'pedido');
      ver(zonaEq, para === 'equipos'); ver(tasa.nodo, u);
      if (pedidos) msgEq.textContent = elegidos.length ? 'Escogidos: ' + equiposTxt(elegidos.length) : 'Escanee o toque los equipos a los que les toca.';
      if (pago) pago.refrescar();
      U.vaciar(reparto);
      if (!v || !n) { reparto.appendChild(h('span', null, !v ? 'Escriba el valor para ver cuánto le toca a cada equipo.' : para === 'equipos' ? 'Escoja los equipos para ver cuánto le toca a cada uno.' : 'Elija el pedido para ver cuánto le toca a cada equipo.')); return; }
      if (u && !t) { reparto.appendChild(h('span', null, 'Escriba la tasa de ese día para ver cuánto le toca a cada equipo.')); return; }
      reparto.appendChild(h('span', null, repartoTxt(n)));
      reparto.appendChild(h('b', null, pesos(Math.round((u ? Math.round(v * t) : v) / n))));
      if (u) reparto.appendChild(h('span', null, ' (' + usdtTxt(redondo(v / n, 'USDT')) + ' a ' + tasaTxt(t) + ')'));
    }
    var m = UI.formulario({
      titulo: o.pedido ? 'Agregar flete u otro costo a ' + o.pedido.numero : 'Registrar flete u otro costo', texto: 'Guardar', accion: 'registrarFlete',
      cuerpo: [concepto.nodo, cual ? cual.nodo : null, pedido ? pedido.nodo : null, o.pedido ? null : zonaEq, moneda.nodo, h('div', { class: 'campos cmp-campos' }, valor.nodo, fecha.nodo, tasa.nodo), reparto, prov.nodo, yaPago.nodo, zonaPago, nota.nodo],
      datos: function () {
        var d = { concepto: concepto.valor(), moneda: moneda.valor(), valor: valor.valor(), fecha: fecha.valor(), proveedor_id: prov.elegido(), nota: nota.valor() };
        if (para === 'equipos') { UI.falta(!elegidos.length, 'Escoja los equipos a los que les toca.'); d.equipos_ids = elegidos; }
        else { d.pedido_id = o.pedido ? o.pedido.id : pedido.valor(); UI.falta(!d.pedido_id, 'Elija de qué pedido es.'); }
        UI.falta(!d.valor, 'Escriba el valor.');
        if (d.moneda === 'USDT') { UI.falta(!tasa.valor(), 'Escriba la tasa de ese día.'); d.tasa = tasa.valor(); }
        if (pago) d.pago = pago.valor();
        return d;
      },
      alGuardar: function (r) {
        o.alCambiar('Guardado: ' + deudaTxt(r) + ' por ' + dinero(r.valor, r.moneda) + ', ' + pesos(r.por_equipo_cop) + ' por equipo' + (debe(r) && r.moneda === 'USDT' ? ' a la tasa de hoy' : '') + '. ' + (debe(r) ? 'Queda por pagar.' : 'Ya está pagado.'));
      }
    });
    if (para === 'equipos') verEquipos();
    refrescar();
    return m;
  }

  Pantallas.S.flete = function (ctx) {
    var q = ctx.params, conVentana = q.p || q.equipos || q.nuevo; // llega de otra pantalla con el pedido o los equipos ya escogidos
    return cargar(ctx, function () { return Promise.all([UI.leer('listarPorPagar', { estado: 'todas' }), UI.leer('listarPedidos')]); }, function (r, e) {
      var datos = r[0], pedidos = r[1], lista = datos.cuentas.filter(esCosto).reverse(), vivas = lista.filter(function (c) { return c.estado !== 'anulada'; }), porPagar = vivas.filter(debe);
      var suma = { USDT: 0, COP: 0, hoy: 0 }, zona = h('section', { class: 'card tabla cmp-deudas' });
      porPagar.forEach(function (c) { suma[c.moneda] += c.pendiente; suma.hoy += c.pendiente_cop; });
      function nuevo(mas) { return formFlete(ctx, Object.assign({ datos: datos, pedidos: pedidos, alCambiar: function (t, b) { seguir(ctx, t, b, ['compras', 'flete']); } }, mas || {})); }
      ctx.root.appendChild(h('div', { class: 'cmp-barra' }, boton('Registrar flete u otro costo', function () { nuevo(); }, 'btn-pri', 'nuevo-flete')));
      if (porPagar.length) {
        ctx.root.appendChild(h('div', { class: 'kpis cmp-kpis' },
          P.kpi('Fletes y costos por pagar', cuantos(porPagar.length, 'pendiente', 'pendientes'), [suma.USDT ? usdtTxt(redondo(suma.USDT, 'USDT')) : '', suma.COP ? pesos(suma.COP) : ''].filter(Boolean).join(' y ')),
          P.kpi('En pesos, a la tasa de hoy', pesos(suma.hoy), 'Tasa ' + tasaTxt(datos.tasa))));
      }
      var filtro = chips('Ver', [{ id: 'todos', texto: 'Todos', n: vivas.length }, { id: 'debe', texto: 'Por pagar', n: porPagar.length }, { id: 'pagado', texto: 'Pagados', n: vivas.length - porPagar.length }].concat(lista.length > vivas.length ? [{ id: 'anulado', texto: 'Anulados', n: lista.length - vivas.length }] : []), e.filtro || 'todos', function (v) { e.filtro = v; e.ver = 50; pintar(); });
      function visibles() {
        var f = filtro.valor();
        return lista.filter(function (c) {
          return (f === 'anulado' ? c.estado === 'anulada' : c.estado !== 'anulada' && (f === 'todos' || debe(c) === (f === 'debe'))) &&
            e.texto.split(' ').every(function (p) { return UI.norm([conceptoTxt(c), c.proveedor, c.pedido_numero, c.equipos_texto, c.nota].join(' ')).indexOf(p) >= 0; });
        });
      }
      function pintar() {
        var v = visibles();
        U.vaciar(zona).appendChild(P.titulo('Fletes y otros costos · ' + v.length, 'fletes', function () { return [hojaDeudas(visibles(), 'Fletes'), hojaPagos(visibles())]; }));
        zona.appendChild(listaLarga(columnasDeudas(ctx, datos, true), v, { clic: function (c) { verDeuda(ctx, c, datos); }, vacio: lista.length ? 'Ninguno coincide.' : 'Todavía no hay fletes. Toque "Registrar flete u otro costo" cuando le cobren uno: se reparte en partes iguales entre los equipos.' }, e));
      }
      ctx.root.appendChild(h('div', { class: 'cmp-filtros' }, buscador(e, 'Buscar por pedido, transportadora o nota', pintar), filtro.nodo));
      ctx.root.appendChild(zona);
      pintar();
      if (conVentana) {
        conVentana = '';
        ctx.ir('compras', 'flete', {}, true);
        ctx.params = {};
        nuevo({ pedido: q.p ? pedidos.filter(function (p) { return p.id === q.p; })[0] : null, equipos_ids: q.equipos ? q.equipos.split(',') : null });
      }
    });
  };

  // ---------- cuentas por pagar ----------
  Pantallas.S.porpagar = function (ctx) {
    var q = ctx.params, estado = q.estado || (q.d || q.pago ? 'todas' : 'pendiente'), prov = q.t || '';
    return cargar(ctx, function () { return UI.leer('listarPorPagar', estado === 'pendiente' ? {} : { estado: estado }); }, function (datos, e) {
      var lista = datos.cuentas, zona = h('section', { class: 'card tabla cmp-deudas' });
      if (estado !== 'pendiente') lista = lista.slice().reverse(); // lo pagado interesa de lo más nuevo a lo más viejo
      function alCambiar(t, b) { seguir(ctx, t, b); }
      ctx.root.appendChild(h('div', { class: 'cmp-barra' },
        UI.segmento('Ver', [{ id: 'pendiente', texto: 'Lo que debo' }, { id: 'pagada', texto: 'Pagadas' }, { id: 'todas', texto: 'Todas' }], { valor: estado, alCambiar: function (v) { ctx.ir('compras', 'porpagar', v === 'pendiente' ? {} : { estado: v }); } }).nodo,
        boton('Anotar una deuda', function () { formDeuda(ctx, null, datos, alCambiar, { proveedor_id: filtro.valor().replace(/^-$/, '') }); }, '', 'nueva-deuda')));
      ctx.root.appendChild(h('div', { class: 'kpis cmp-kpis' },
        P.kpi('Debe en USDT', usdtTxt(datos.pendiente_usdt), 'hoy son ' + pesos(datos.total_cop - datos.pendiente_cop)),
        P.kpi('Debe en pesos', pesos(datos.pendiente_cop)),
        P.kpi('Todo, en pesos de hoy', pesos(datos.total_cop), 'Tasa ' + tasaTxt(datos.tasa))));
      datos.a_favor.forEach(function (s) { ctx.root.appendChild(avisoFavor(s, 'Usarlos', function () { usarSobrante(ctx, s, datos, alCambiar); })); });
      // Un botón por proveedor al que se le debe, del mayor al menor.
      var por = {}, provs = [];
      lista.forEach(function (c) {
        var k = c.proveedor_id || '-';
        if (!por[k]) { por[k] = { id: k, texto: c.proveedor || 'Sin proveedor', USDT: 0, COP: 0, hoy: 0, n: 0 }; provs.push(por[k]); }
        if (debe(c)) { por[k][c.moneda] += c.pendiente; por[k].hoy += c.pendiente_cop; }
        por[k].n++;
      });
      provs.sort(function (a, b) { return b.hoy - a.hoy || b.n - a.n; });
      var filtro = chips('Proveedor', [{ id: '', texto: 'Todos', n: lista.length }].concat(provs.filter(function (p, i) { return i < 8 || p.id === prov; }).map(function (p) {
        return { id: p.id, texto: p.texto, n: [p.USDT ? usdtTxt(redondo(p.USDT, 'USDT')) : '', p.COP ? pesos(p.COP) : ''].filter(Boolean).join(' + ') || p.n };
      })), por[prov] ? prov : '', function (v) { prov = v; e.ver = 50; pintar(); }); // el del enlace puede no salir todavía en lo de antes: no se borra, y queda puesto al ponerse al día
      function visibles() {
        var f = filtro.valor();
        return lista.filter(function (c) {
          return (!f || (c.proveedor_id || '-') === f) && e.texto.split(' ').every(function (p) { return UI.norm([conceptoTxt(c), c.proveedor, c.pedido_numero, c.equipos_texto, c.nota, c.gasto ? 'gasto ' + c.gasto.categoria : ''].join(' ')).indexOf(p) >= 0; });
        });
      }
      function pintar() {
        var v = visibles();
        U.vaciar(zona).appendChild(P.titulo((estado === 'pagada' ? 'Deudas pagadas · ' : estado === 'todas' ? 'Todas las deudas · ' : 'Lo que se debe · ') + v.length, 'por_pagar', function () { return [hojaDeudas(visibles(), 'Por pagar'), hojaPagos(visibles())]; }));
        zona.appendChild(listaLarga(columnasDeudas(ctx, datos), v, {
          clic: function (c) { verDeuda(ctx, c, datos); }, claseFila: function (c) { return c.estado === 'anulada' ? 'cmp-nula' : ''; },
          vacio: lista.length ? 'Ninguna coincide.' : estado === 'pagada' ? 'Todavía no hay deudas pagadas.' : 'No se debe nada. Los pedidos, los fletes y los gastos sin pagar aparecen aquí solos; lo demás se agrega con "Anotar una deuda".'
        }, e));
      }
      ctx.root.appendChild(h('div', { class: 'cmp-filtros' }, buscador(e, 'Buscar por proveedor, pedido o concepto', pintar), provs.length > 1 ? filtro.nodo : null));
      ctx.root.appendChild(zona);
      pintar();
      if (q.d || q.pago) { // enlace directo a una deuda (o a la de un pago)
        var c = datos.cuentas.filter(function (x) { return x.id === q.d || x.pagos.some(function (p) { return p.id === q.pago; }); })[0];
        if (c) verDeuda(ctx, c, datos);
        ctx.params = q = { estado: 'todas' };
        ctx.ir('compras', 'porpagar', ctx.params, true);
      }
    });
  };

  // ---------- pedidos ----------
  Pantallas.S.pedidos = function (ctx) {
    var q = ctx.params;
    function de(id) { return function () { return UI.leer('getPedido', { id: id }); }; }
    if (q.editar) return cargar(ctx, de(q.editar), function (p) { formPedido(ctx, p); });
    if (q.nuevo) { var listo = tomarHecho(); U.vaciar(ctx.root); if (listo) ctx.root.appendChild(listo); formPedido(ctx, null); return Promise.resolve(); }
    if (q.p) return cargar(ctx, de(q.p), function (p, e) { verPedido(ctx, p, e); });
    return cargar(ctx, function () { return UI.leer('listarPedidos', { estado: 'todos' }); }, function (l, e) { listaPedidos(ctx, l, e); });
  };

  function porLlegar(p) { return p.estado === 'abierto' || p.estado === 'recibido parcial'; }
  function llegaTxt(p) { return p.fecha_estimada && porLlegar(p) ? (p.fecha_estimada < U.hoyISO() ? ' · debía llegar el ' : ' · llega el ') + U.fecha(p.fecha_estimada) : ''; }
  function listaPedidos(ctx, lista, e) {
    var zona = h('section', { class: 'card tabla cmp-pedidos' });
    var FILTROS = {
      llegar: porLlegar, pagar: function (p) { return p.estado !== 'anulado' && p.pendiente > 0; },
      todos: function (p) { return p.estado !== 'anulado'; }, anulados: function (p) { return p.estado === 'anulado'; }
    };
    function cuenta(k) { return lista.filter(FILTROS[k]).length; }
    var faltan = 0, enUsdt = 0, enPesos = 0, hoy = 0, otros = 0;
    lista.filter(FILTROS.todos).forEach(function (p) {
      if (porLlegar(p)) faltan += p.unidades - p.recibidas;
      if (p.moneda === 'USDT') enUsdt += p.pendiente; else enPesos += p.pendiente;
      hoy += p.pendiente_cop; otros += p.otros_pendiente_cop;
    });
    ctx.root.appendChild(h('div', { class: 'cmp-barra' }, boton('Nuevo pedido', function () { ctx.ir('compras', 'pedidos', { nuevo: 1 }); }, 'btn-pri', 'nuevo-pedido')));
    if (cuenta('todos')) {
      ctx.root.appendChild(h('div', { class: 'kpis cmp-kpis' },
        P.kpi('Por llegar', equiposTxt(faltan), 'en ' + cuantos(cuenta('llegar'), 'pedido', 'pedidos')),
        P.kpi('Falta pagar de los pedidos', usdtTxt(redondo(enUsdt, 'USDT')) + (enPesos ? ' y ' + pesos(enPesos) : ''), 'hoy son ' + pesos(hoy)),
        P.kpi('Flete y otros costos por pagar', pesos(otros), 'a la tasa de hoy')));
    }
    var filtro = chips('Ver', [{ id: 'todos', texto: 'Todos', n: cuenta('todos') }, { id: 'llegar', texto: 'Por llegar', n: cuenta('llegar') }, { id: 'pagar', texto: 'Por pagar', n: cuenta('pagar') }]
      .concat(cuenta('anulados') ? [{ id: 'anulados', texto: 'Anulados', n: cuenta('anulados') }] : []), e.filtro || 'todos', function (v) { e.filtro = v; e.ver = 50; pintar(); });
    function visibles() {
      return lista.filter(FILTROS[filtro.valor()]).filter(function (p) { var t = UI.norm([p.numero, p.proveedor, p.productos, p.nota].join(' ')); return e.texto.split(' ').every(function (x) { return t.indexOf(x) >= 0; }); });
    }
    function pintar() {
      var v = visibles();
      U.vaciar(zona).appendChild(P.titulo('Pedidos · ' + v.length, 'pedidos', function () {
        return [{
          nombre: 'Pedidos', encabezados: ['Pedido', 'Fecha', 'Proveedor', 'Qué pidió', 'Unidades', 'Llegaron', 'Moneda', 'Total', 'Pagado', 'Falta', 'Falta en pesos (hoy)', 'Tasa efectiva', 'Flete en pesos', 'Costo total en pesos', 'Estado', 'Nota'],
          filas: visibles().map(function (p) { return [p.numero, p.fecha, p.proveedor, p.productos, p.unidades, p.recibidas, p.moneda === 'USDT' ? 'USDT' : 'Pesos', p.total, p.pagado, p.pendiente, p.pendiente_cop, p.moneda === 'USDT' ? P.nv(p.tasa_efectiva) : '', p.flete_cop, p.costo_cop, estadoPedidoTxt(p), p.nota]; })
        }];
      }));
      zona.appendChild(listaLarga([
        { t: 'Pedido', prin: true, v: function (p) { return doble(p.numero + ' · ' + p.proveedor, p.productos); } },
        { t: 'Fecha', cls: 'cmp-fecha', v: function (p) { return U.fecha(p.fecha); } },
        { t: 'Llegaron', v: function (p) { return p.estado === 'anulado' ? '' : p.recibidas + ' de ' + p.unidades; } },
        { t: 'Total', n: true, v: function (p) { return dinero(p.total, p.moneda); } },
        { t: 'Pagado', n: true, v: function (p) { return p.estado === 'anulado' ? '' : p.pagado ? dinero(p.pagado, p.moneda) : 'Nada'; } },
        { t: 'Falta', n: true, v: function (p) { return p.estado === 'anulado' ? '' : p.pendiente ? doble(h('b', null, dinero(p.pendiente, p.moneda)), p.moneda === 'USDT' ? 'hoy ' + pesos(p.pendiente_cop) : '') : doble(U.sem('verde', 'Pagado'), p.pagado > p.total ? 'sobran ' + dinero(redondo(p.pagado - p.total, p.moneda), p.moneda) : ''); } },
        { t: 'Estado', v: function (p) { return h('span', { class: 'cmp-doble' }, h('span', null, estadoPedido(p)), p.otros_pendiente_cop ? h('small', null, 'falta pagar flete: ' + pesos(p.otros_pendiente_cop)) : null); } }
      ], v, { clic: function (p) { ctx.ir('compras', 'pedidos', { p: p.id }); }, claseFila: function (p) { return p.estado === 'anulado' ? 'cmp-nula' : ''; },
        vacio: lista.length ? 'Ninguno coincide.' : 'Todavía no hay pedidos. Toque "Nuevo pedido" para anotar lo que le pidió a un proveedor: después la app le dice qué falta por llegar y por pagar.' }, e));
    }
    ctx.root.appendChild(h('div', { class: 'cmp-filtros' }, buscador(e, 'Buscar por número, proveedor o producto', pintar), filtro.nodo));
    ctx.root.appendChild(zona);
    pintar();
  }

  /** Todo lo de un pedido: qué pidió y qué ha llegado, la plata paso a paso y cuánto cuesta cada equipo. */
  function verPedido(ctx, p, visto) {
    var usdt = p.moneda === 'USDT', anulado = p.estado === 'anulado', vivas = p.lineas.filter(function (l) { return !l.anulada; }), faltan = p.unidades - p.recibidas, sigue = p.cuentas.filter(debe)[0], merc = p.cuentas.filter(esMercancia)[0], conFlete = p.costos.adicionales_cop ? 'con flete' : 'todavía sin flete';
    function alCambiar(t, b) { seguir(ctx, t, b); }
    function ir(op, params) { return function () { ctx.ir('compras', op, params); }; }
    ctx.root.appendChild(h('div', null, boton('‹ Todos los pedidos', ir('pedidos', {}), 'btn-peq cmp-volver')));
    ctx.root.appendChild(h('section', { class: 'card pila' },
      h('div', { class: 'cmp-cab' }, h('h2', null, 'Pedido ' + p.numero + ' · ' + p.proveedor), h('div', { class: 'cmp-chips' }, estadoPedido(p), anulado ? null : p.pendiente ? U.sem('amarillo', p.pagado ? 'Falta pagar una parte' : 'Sin pagar') : sigue ? U.sem('amarillo', 'Falta pagar ' + conceptoTxt(sigue).toLowerCase()) : U.sem('verde', 'Pagado'))),
      parrafo('Pedido el ' + U.fecha(p.fecha) + llegaTxt(p) + (p.nota ? ' · ' + p.nota : '')),
      anulado ? null : h('div', { class: 'cmp-acciones' }, UI.acciones([
        sigue ? { id: 'pagar', de: sigue.id, texto: 'Pagar ' + conceptoTxt(sigue).toLowerCase(), clase: 'btn-pri', clic: function () { pagar(ctx, sigue, p, alCambiar); } } : null,
        faltan > 0 && p.estado !== 'cerrado' ? { id: 'recibir', texto: 'Recibir equipos', clase: sigue ? '' : 'btn-pri', clic: ir('lote', { p: p.id }) } : null,
        { id: 'flete', texto: 'Agregar flete', clic: function () { formFlete(ctx, { datos: p, pedido: p, alCambiar: alCambiar }); } },
        { id: 'editar', texto: 'Editar', clic: ir('pedidos', { editar: p.id }) },
        faltan > 0 && p.estado !== 'cerrado' ? { id: 'vincular', texto: 'Vincular equipos ya recibidos', clic: function () { vincular(ctx, p); } } : null,
        p.recibidas && faltan > 0 ? { id: 'cerrar', texto: 'Cerrar con lo que llegó', clic: function () { cerrarPedido(ctx, p, alCambiar); } } : null,
        !p.recibidas ? { id: 'anular-pedido', texto: 'Anular', clase: 'btn-peligro', clic: function () { anularPedido(p, alCambiar); } } : null
      ]))));
    if (!anulado) {
      ctx.root.appendChild(h('div', { class: 'kpis cmp-kpis' },
        P.kpi(p.pendiente ? 'Falta por pagar' : 'Total pagado', dinero(p.pendiente || p.pagado, p.moneda), p.pendiente ? (usdt ? 'hoy ' + pesos(p.pendiente_cop) + ' · ' : '') + (p.pagado ? 'de ' + dinero(p.total, p.moneda) : 'todo el pedido') : usdt && merc ? 'en pesos fueron ' + pesos(merc.pagado_cop) : ''),
        usdt ? P.kpi('Tasa efectiva', tasaTxt(p.costos.tasa_efectiva), p.pendiente ? 'cambia hasta que termine de pagar' : 'lo que costó cada USDT') : null,
        P.kpi('Flete por equipo', pesos(p.costos.flete_por_equipo), p.costos.adicionales_cop ? pesos(p.costos.adicionales_cop) + ' entre ' + equiposTxt(p.unidades) + (p.otros_pendiente_cop ? ' · sin pagar' : '') : 'Todavía no tiene'),
        P.kpi('Costo por equipo', pesos(vivas.length === 1 ? vivas[0].costo_equipo_cop : p.unidades ? Math.round(p.costo_cop / p.unidades) : 0), (vivas.length === 1 ? '' : 'en promedio, ') + conFlete + (p.estimado ? ' · estimado' : ''))));
    }
    // La plata, deuda por deuda
    var plata = h('section', { class: 'card pila cmp-plata' }, h('h2', null, 'Pagos y flete'));
    p.cuentas.forEach(function (c) {
      var bs = botonesDeuda(ctx, c, p, alCambiar).filter(Boolean);
      if (c === sigue) bs[0].clase = ''; // ya tiene su botón destacado arriba
      plata.appendChild(h('div', { class: 'cmp-deuda', 'data-id': c.id },
        h('div', { class: 'cmp-cab' }, h('h3', null, conceptoTxt(c) + (c.proveedor && c.proveedor_id !== p.proveedor_id ? ' · ' + c.proveedor : '')), estadoDeuda(c)),
        historia(c, p, accionesHistoria(ctx, c, p, alCambiar)), balance(c), c.nota && !esMercancia(c) ? parrafo('Nota: ' + c.nota) : null, bs.length ? UI.acciones(bs) : null));
    });
    if (!p.cuentas.length) plata.appendChild(parrafo(anulado ? 'No tenía pagos.' : 'Este pedido es de antes de llevar las cuentas por pagar: se cuenta como pagado a ' + tasaTxt(p.costos.tasa_efectiva) + '.'));
    // Lo que pidió
    var pedido = h('section', { class: 'card tabla cmp-pidio' }, h('h2', null, 'Qué pidió'), P.tabla([
      { t: 'Producto', prin: true, v: function (l) { return l.producto; } },
      { t: 'Pidió', n: true, v: function (l) { return l.cantidad; } },
      { t: 'Llegaron', n: true, v: function (l) { return l.recibidos; } },
      anulado ? null : { t: 'Faltan', n: true, v: function (l) { var f = l.cantidad - l.recibidos; return l.anulada ? 'quitado' : f ? h('b', null, f) : U.sem('verde', 'Completo'); } },
      { t: 'Cada uno', n: true, v: function (l) { return dinero(l.valor_unit, p.moneda); } },
      { t: 'Subtotal', n: true, v: function (l) { return dinero(l.subtotal, p.moneda); } },
      anulado ? null : { t: 'Costo', n: true, v: function (l) { return l.anulada || l.costo_equipo_cop === null ? '' : doble(h('b', null, pesos(l.costo_equipo_cop)), 'cada uno, ' + conFlete.replace('todavía ', '')); } }
    ].filter(Boolean), p.lineas, { claseFila: function (l) { return l.anulada ? 'cmp-nula' : ''; }, pie: vivas.length < 2 ? null : anulado ? ['Total', p.unidades, p.recibidas, '', dinero(p.total, p.moneda)] : ['Total', p.unidades, p.recibidas, faltan || '', '', dinero(p.total, p.moneda), doble(pesos(p.costo_cop), 'todo el pedido')] }));
    // Lo que llegó
    var llegaron = !p.equipos.length ? null : h('section', { class: 'card tabla cmp-llegaron' }, h('h2', null, 'Equipos que llegaron · ' + p.equipos.length), listaLarga([
      { t: 'Equipo', prin: true, v: function (e) { return doble(e.producto, h('span', { class: 'mono' }, e.imei)); } },
      { t: 'Llegó', cls: 'cmp-fecha', v: function (e) { return U.fecha(e.fecha_ingreso); } },
      { t: 'Estado', v: function (e) { return U.estadoTxt(e.estado); } },
      { t: 'Costo total', n: true, v: function (e) { return e.costo_total ? doble(pesos(e.costo_total), e.costo_estimado ? 'estimado' : '') : 'Sin costo'; } },
      { t: '', cls: 'cmp-botones', v: function (e) { return UI.acciones([{ id: 'desvincular', texto: 'Quitar del pedido', aria: 'Quitar ' + e.imei + ' del pedido', clic: function () { desvincular(p, e, alCambiar); } }]); } }
    ], p.equipos, { clic: function (e) { abrirFicha(ctx, e); } }, visto));
    ctx.root.appendChild(h('div', { class: 'cmp-detalle' }, pedido, plata, llegaron));
  }
  function cerrarPedido(ctx, p, alCambiar) {
    var vivas = p.lineas.filter(function (l) { return !l.anulada; }), falta = vivas.filter(function (l) { return l.cantidad > l.recibidos; }).map(function (l) { return (l.cantidad - l.recibidos) + ' ' + l.producto; }).join(', ');
    var total = redondo(vivas.reduce(function (s, l) { return s + l.recibidos * l.valor_unit; }, 0), p.moneda);
    UI.pedirMotivo({
      titulo: 'Cerrar el pedido con lo que llegó', boton: 'Cerrar pedido', opcional: true, accion: 'cerrarPedido',
      texto: 'No llegó: ' + falta + '. Eso sale del pedido, que baja de ' + dinero(p.total, p.moneda) + ' a ' + dinero(total, p.moneda) + '.' +
        (p.pagado > total ? ' Como ya pagó ' + dinero(p.pagado, p.moneda) + ', quedan ' + dinero(redondo(p.pagado - total, p.moneda), p.moneda) + ' pagados de más.' : '') + ' El flete se reparte entre los que sí llegaron.',
      datos: function (m) { return { id: p.id, motivo: m, confirmar_cierre: true }; },
      alGuardar: function (r) {
        var s = r.a_favor.filter(function (x) { return x.pedido_id === r.id; })[0];
        alCambiar('Pedido ' + r.numero + ' cerrado con ' + equiposTxt(r.unidades) + ': quedó en ' + dinero(r.total, r.moneda) + '.' + (r.pendiente ? ' Faltan por pagar ' + dinero(r.pendiente, r.moneda) + '.' : '') + (s ? ' Pagó ' + dinero(s.valor, s.moneda) + ' de más.' : ''),
          s ? [{ id: 'sobrante', texto: 'Usarlos', clic: function () { usarSobrante(ctx, s, r, alCambiar); } }] : []);
      }
    });
  }
  function anularPedido(p, alCambiar) {
    UI.pedirMotivo({
      titulo: 'Anular el pedido ' + p.numero, boton: 'Anular pedido', accion: 'anularPedido', texto: 'El pedido y su flete dejan de contar en lo que se debe. Queda guardado como anulado.',
      datos: function (m) { return { id: p.id, motivo: m }; }, alGuardar: function () { alCambiar('El pedido ' + p.numero + ' quedó anulado.'); }
    });
  }
  function desvincular(p, e, alCambiar) {
    UI.formulario({
      titulo: 'Quitar del pedido', texto: 'Quitar del pedido', clase: 'btn-peligro', accion: 'desvincularEquipos',
      cuerpo: [parrafo(e.producto + ' (' + e.imei + ') sigue en el inventario, pero deja de ser del pedido ' + p.numero + ' y vuelve a contar como "falta por llegar". Recupera el costo que tenía antes de vincularlo; si entró con el pedido, se queda sin costo hasta que lo vincule a otro o se lo ponga a mano.' + (e.estado === 'vendido' ? ' Como ya se vendió, también cambia la ganancia de esa factura.' : ''), 'cmp-guia')],
      datos: function () { return { equipos_ids: [e.id] }; },
      alGuardar: function (r) { var x = r.desvinculados[0]; alCambiar(e.imei + ' ya no es del pedido ' + p.numero + '. ' + (x.costo_total ? 'Volvió a costar ' + pesos(x.costo_total) + ', como antes de vincularlo.' : 'Quedó sin costo de compra.')); }
    });
  }
  /** Equipos que entraron al inventario antes de anotar el pedido. */
  function vincular(ctx, p) {
    var lineas = p.lineas.filter(function (l) { return !l.anulada && l.cantidad > l.recibidos; }), linea = lineas[0], elegidos = [];
    var msg = h('p', { class: 'cmp-elegidos', role: 'status' }, 'Buscando los equipos…');
    function faltan() { return linea.cantidad - linea.recibidos; }
    function contar() { msg.textContent = elegidos.length ? 'Escogidos: ' + elegidos.length + ' de ' + faltan() + (faltan() === 1 ? ' que falta.' : ' que faltan.') : 'Escanee o toque los que son de este pedido (' + (faltan() === 1 ? 'falta 1' : 'faltan ' + faltan()) + ').'; }
    var sel = UI.selectorEquipos({
      equipos: [], porTanda: 8, elegido: function (e) { return elegidos.indexOf(e.id) >= 0; }, filtro: function (e) { return otros.valor() || e.producto_id === linea.producto_id; },
      detalle: function (e) { return 'llegó ' + U.fecha(e.fecha_ingreso); },
      alAgregar: function (e) { if (elegidos.length >= faltan()) { msg.textContent = 'De ' + linea.producto + ' solo faltan ' + faltan() + '. Quite uno para escoger otro.'; return; } elegidos.push(e.id); contar(); },
      alQuitar: function (e) { elegidos.splice(elegidos.indexOf(e.id), 1); contar(); }
    });
    var otros = UI.casilla('Mostrar también equipos de otros productos', false, function () { sel.refrescar(); });
    var cual = lineas.length > 1 ? UI.campoLista('¿Qué producto del pedido?', lineas.map(function (l) { return { id: l.id, texto: l.producto + ' · faltan ' + (l.cantidad - l.recibidos) }; }), { alCambiar: function (id) { linea = lineas.filter(function (l) { return l.id === id; })[0]; elegidos = []; contar(); sel.refrescar(); } }) : null;
    UI.formulario({
      titulo: 'Vincular equipos ya recibidos', texto: 'Vincular al pedido', accion: 'vincularEquipos',
      cuerpo: [parrafo('Para los que entraron al inventario antes de anotar este pedido. Su proveedor y su costo pasan a salir del pedido, también si ya se vendieron.', 'cmp-guia'), cual ? cual.nodo : null, msg, h('div', { class: 'cmp-sel' }, sel.nodo), otros.nodo],
      datos: function () { UI.falta(!elegidos.length, 'Escoja al menos un equipo.'); return { pedido_linea_id: linea.id, equipos_ids: elegidos }; },
      alGuardar: function (r) { seguir(ctx, cuantos(elegidos.length, 'equipo quedó vinculado', 'equipos quedaron vinculados') + ' al pedido ' + r.numero + '. ' + (r.unidades > r.recibidas ? 'Faltan ' + (r.unidades - r.recibidas) + ' por llegar.' : 'Ya llegó todo.')); }
    });
    UI.leer('getPedido', { id: p.id, candidatos: true }).then(function (r) {
      // Si ninguno es del mismo producto (nombres escritos distinto al recibir), se muestran todos de una vez.
      if (!r.candidatos.some(function (e) { return e.producto_id === linea.producto_id; })) otros.poner(true);
      contar(); sel.equipos(r.candidatos);
    }, function (e) { msg.textContent = e.message; });
  }

  // ---------- nuevo pedido y edición ----------
  /** Productos para pedir: el catálogo; si el servidor no lo entrega, los que hay en el inventario. */
  function catalogo() {
    return UI.leer('listarProductos').then(null, function () { return UI.equipos().then(function (l) { return l.map(function (e) { return { id: e.producto_id, producto: e.producto, categoria: e.categoria, modelo: e.modelo, capacidad: e.capacidad, color: e.color }; }); }); })
      .then(function (l) {
        var vistos = {};
        return l.filter(function (x) { if (!x.id || vistos[x.id] || x.activo === false) return false; vistos[x.id] = true; return true; })
          .sort(function (a, b) { return String(a.producto).localeCompare(String(b.producto), 'es', { numeric: true }); });
      });
  }
  /** La misma regla del servidor (categoriaDe_), más AirPods. */
  function categoriaDe(nombre) {
    var t = UI.norm(nombre), l = [['iphone', 'iPhone'], ['ipad', 'iPad'], ['watch', 'Watch'], ['airpod', 'AirPods'], ['mac', 'Mac'], ['dji', 'DJI']].filter(function (x) { return t.indexOf(x[0]) >= 0; });
    return l.length ? l[0][1] : 'Otro';
  }
  function claveProducto(x) { return UI.norm([x.modelo, x.capacidad, x.color].filter(Boolean).join(' ')); }
  /** Datos de un producto que todavía no existe. Se crea en el servidor al guardar el pedido. → Promise<producto|null> */
  function productoNuevo(texto, existentes) {
    return new Promise(function (resolver) {
      // "iphone 17 256gb negro" ya viene completo: lo de antes de la capacidad es el modelo y lo de después, el color.
      var x = null, t = String(texto || '').toUpperCase().replace(/\s+/g, ' ').trim(), cap = t.match(/\b\d+\s?(GB|TB)\b/), modelo0 = cap ? t.slice(0, cap.index).trim() : t, color0 = cap ? t.slice(cap.index + cap[0].length).trim() : '';
      var m = U.modal('Producto nuevo', { alCerrar: function () { resolver(x); } }), msg = h('div', { class: 'mensajes' });
      var modelo = UI.campoTexto('Modelo', { valor: modelo0, ejemplo: 'Ej.: IPHONE 17 PRO', max: 80, alCambiar: function () { if (!tocada) cat.poner(categoriaDe(modelo.valor())); } });
      var capacidad = UI.campoTexto('Capacidad o tamaño', { valor: cap ? cap[0].replace(/\s/g, '') : '', ejemplo: 'Ej.: 256GB', max: 40 });
      var color = UI.campoTexto('Color', { valor: color0, ejemplo: 'Ej.: NEGRO', max: 40 }), tocada = false;
      var cat = UI.campoLista('Categoría', ['iPhone', 'iPad', 'Mac', 'Watch', 'AirPods', 'DJI', 'Otro'], { valor: categoriaDe(modelo0), alCambiar: function () { tocada = true; } });
      m.cuerpo.appendChild(h('div', { class: 'campos cmp-campos' }, modelo.nodo, capacidad.nodo, color.nodo, cat.nodo));
      m.cuerpo.appendChild(parrafo('Escriba el nombre igual que en la caja y sin precios: así aparece en el inventario y en las remisiones.'));
      m.cuerpo.appendChild(msg);
      function listo() {
        if (!modelo.valor()) { U.vaciar(msg).appendChild(U.aviso('error', 'Escriba el modelo.')); return; }
        var n = { modelo: modelo.valor().toUpperCase(), capacidad: capacidad.valor().toUpperCase(), color: color.valor().toUpperCase(), categoria: cat.valor() };
        n.producto = [n.modelo, n.capacidad, n.color].filter(Boolean).join(' ');
        x = existentes.filter(function (e) { return claveProducto(e) === claveProducto(n) || UI.norm(e.producto) === UI.norm(n.producto); })[0] || Object.assign({ id: 'nuevo:' + claveProducto(n), nuevo: true }, n);
        m.cerrar();
      }
      m.pie.appendChild(boton('Cancelar', function () { m.cerrar(); }));
      m.pie.appendChild(boton('Usar este producto', listo, 'btn-pri', 'usar-producto'));
      (modelo.valor() ? capacidad : modelo).input.focus();
    });
  }

  var BORRADOR = 'compras_pedido';
  /** Formulario en una sola página. p: el pedido que se edita, o null si es nuevo. */
  function formPedido(ctx, p) {
    ctx.releer = function () { /* el pedido que está escribiendo no se vuelve a pintar porque no se pudo crear el proveedor */ };
    var previo = p ? null : U.store.get(BORRADOR), hayPrevio = !!previo && previo.lineas.some(function (l) { return l.producto || l.valor; }), esta = (hayPrevio && previo.de) || API.nuevaOp(); // esta: la marca de este pedido en su borrador
    var ini = p ? { proveedor_id: p.proveedor_id, fecha: p.fecha, moneda: p.moneda, numero: p.numero, nota: p.nota, fecha_estimada: p.fecha_estimada } : hayPrevio ? previo : { proveedor_id: ctx.params.t || '', moneda: 'USDT' };
    var merc = p ? p.cuentas.filter(esMercancia)[0] : null, conPagos = !!merc && merc.pagos.length > 0, datos = p, productos = [], renglones = [], listo = false;

    // --- 1. A quién y cuándo ---
    var prov = campoProveedor(ctx, { valor: ini.proveedor_id, nombre: p ? p.proveedor : '', alCambiar: guardarBorrador });
    var fecha = UI.campoFecha('¿Qué día pidió?', { valor: ini.fecha, alCambiar: function () { tasa.refrescar(); refrescar(); } });
    var moneda = opciones('El pedido es en', MONEDAS, { valor: ini.moneda, alCambiar: function (m) { renglones.forEach(function (r) { r.valor.moneda(m); }); armarPago(); refrescar(); } });
    var tasa = campoTasaDia({
      datos: function () { return datos; }, fecha: function () { return fecha.valor(); }, valor: ini.tasa || (merc && merc.tasa_registro), fechaValor: p && p.fecha, escrita: !!ini.tasa, nota: 'Con ella se sabe después cuánto subió o bajó el pedido por el cambio.', alCambiar: function () { refrescar(); }
    });
    var numero = UI.campoTexto('Número de pedido', { valor: ini.numero, ejemplo: 'Automático', max: 30, alCambiar: guardarBorrador });
    var nota = UI.campoTexto('Nota', { valor: ini.nota, ejemplo: 'Opcional', max: 300, alCambiar: guardarBorrador });
    var llega = UI.campoFecha('¿Cuándo llega?', { valor: ini.fecha_estimada, vacia: true, futura: true, nota: 'Opcional: Inicio le avisa unos días antes y si se demora.', alCambiar: guardarBorrador });

    // --- 2. Qué pidió ---
    var caja = h('div', { class: 'pila' }), conCatalogo = false, otraVez = null; // sin el catálogo no se ofrece crear productos: no se sabe si ya está, y de prisa quedaría repetido
    function ponerProductos(r) { r.prod.items(conCatalogo ? productos : null, otraVez); }
    function traerCatalogo() {
      if (otraVez) ctx.limpiarAvisos();
      otraVez = null; renglones.forEach(ponerProductos);
      return catalogo().then(function (l) {
        conCatalogo = true;
        productos = l.concat(productos.filter(function (x) { return !l.some(function (y) { return y.id === x.id; }); }));
        renglones.forEach(ponerProductos);
      }, function (e) { otraVez = traerCatalogo; renglones.forEach(ponerProductos); ctx.avisar('error', 'No se pudo cargar la lista de productos: ' + e.message); });
    }
    function agregar(l) {
      l = l || {};
      var r = { id: l.id, llegaron: l.recibidos || 0 };
      r.prod = UI.combo('Producto', {
        items: conCatalogo ? productos : null, vacio: 'Buscar producto…', texto: function (x) { return x.producto; }, detalle: function (x) { return x.nuevo ? 'producto nuevo' : ''; }, alElegir: function () { refrescar(); },
        crear: function (t) {
          return productoNuevo(t, productos).then(function (x) {
            if (x && productos.indexOf(x) < 0) productos = productos.concat([x]);
            setTimeout(function () { renglones.forEach(function (o) { o.prod.items(productos); }); }, 0); // después de que el buscador lo agregue a su lista: así no sale repetido
            return x;
          });
        },
        crearTexto: function (t) { return t ? 'Es nuevo: ' + t.toUpperCase() : 'Es un producto nuevo'; }
      });
      r.cant = UI.campoDinero('Cantidad', { prefijo: '', decimales: 0, valor: l.cantidad || null, ejemplo: '0', alCambiar: function () { refrescar(); } });
      r.valor = UI.campoDinero('Valor de cada uno', { moneda: moneda.valor(), valor: l.valor_unit || l.valor || null, alCambiar: function () { refrescar(); } });
      r.sub = h('b', { class: 'cmp-sub' });
      r.quitar = h('button', { type: 'button', class: 'btn btn-peligro', 'aria-label': 'Quitar este producto', onClick: function () { renglones.splice(renglones.indexOf(r), 1); caja.removeChild(r.nodo); if (!renglones.length) agregar(); refrescar(); } }, 'Quitar');
      var fijo = r.llegaron > 0; // ya llegaron unidades: el producto no cambia y la cantidad no baja de ahí
      r.fijo = fijo ? { id: l.producto_id, producto: l.producto } : null;
      if (fijo) { r.quitar.disabled = true; r.cant.nota(r.llegaron === 1 ? 'Ya llegó 1' : 'Ya llegaron ' + r.llegaron); }
      r.nodo = h('div', { class: 'cmp-renglon' }, fijo ? h('div', { class: 'campo' }, 'Producto', h('span', { class: 'cmp-fijo' }, l.producto)) : r.prod.nodo, r.cant.nodo, r.valor.nodo, h('div', { class: 'cmp-subtotal' }, h('span', null, 'Subtotal'), r.sub), r.quitar);
      if (!fijo && l.producto) { // el de un pedido que se edita o del borrador: se muestra aunque el catálogo no haya cargado
        var x = { id: l.producto_id, producto: l.producto, modelo: l.modelo, capacidad: l.capacidad, color: l.color, categoria: l.categoria, nuevo: l.nuevo };
        if (!productos.some(function (y) { return y.id === x.id; })) productos = productos.concat([x]);
        r.prod.items(productos); r.prod.poner(x.id);
      }
      ponerProductos(r);
      renglones.push(r);
      caja.appendChild(r.nodo);
      return r;
    }
    function total() { return redondo(renglones.reduce(function (s, r) { return s + (r.cant.valor() || 0) * (r.valor.valor() || 0); }, 0), moneda.valor()); }
    function unidades() { return renglones.reduce(function (s, r) { return s + (r.cant.valor() || 0); }, 0); }

    // --- 3 y 4. Lo que paga de una vez y el flete (solo al crear; después se hacen desde el pedido) ---
    var pago = null, fletePago = null, zonaPago = h('div', { class: 'cmp-parte oculto' }), zonaFlete = h('div', { class: 'cmp-parte pila oculto' }), zonaFletePago = h('div', { class: 'oculto' });
    var conPago = UI.casilla('Pagó algo al hacer el pedido', false, function () { armarPago(); refrescar(); });
    var conFlete = UI.casilla('Ya sé cuánto cuesta el flete', false, function (si) { ver(zonaFlete, si); if (si && !fleteProv) { fleteProv = campoProveedor(ctx, { etiqueta: 'Transportadora (opcional)' }); fleteCampos.appendChild(fleteProv.nodo); } refrescar(); });
    var fleteProv = null, fleteValor = UI.campoDinero('Valor del flete', { moneda: 'USDT', alCambiar: function () { refrescar(); } });
    var fleteMoneda = opciones('Moneda del flete', MONEDAS, { alCambiar: function (m) { fleteValor.moneda(m); armarFletePago(); refrescar(); } });
    var fletePagado = UI.casilla('El flete ya está pagado', false, function () { armarFletePago(); refrescar(); });
    var fleteCampos = h('div', { class: 'campos' }, fleteMoneda.nodo, fleteValor.nodo), fleteReparto = h('p', { class: 'nota', role: 'status' });
    zonaFlete.appendChild(fleteCampos); zonaFlete.appendChild(fleteReparto); zonaFlete.appendChild(fletePagado.nodo); zonaFlete.appendChild(zonaFletePago);
    function delPedido(mas) { return Object.assign({ datos: datos, fecha: function () { return fecha.valor(); }, tasa: function () { return tasa.valor(); } }, mas); }
    /** Las cuentas con que se paga y la tasa del día. Si no llegan se dice ahí mismo, con el botón para volver a pedirlas. */
    var sinCuentas = false;
    function esperaCuentas() { return sinCuentas ? h('div', null, boton('Traer las cuentas otra vez', traerCuentas)) : parrafo('Cargando las cuentas…'); }
    function ponerCuentas() { if (conPago.valor()) armarPago(); if (fletePagado.valor()) armarFletePago(); }
    function exigirCuentas() { if (!datos && sinCuentas) traerCuentas(); UI.falta(!datos, 'Espere un momento: se están cargando las cuentas.'); }
    function traerCuentas() {
      if (sinCuentas) ctx.limpiarAvisos(); // el error de la vez anterior
      sinCuentas = false; ponerCuentas();
      return UI.leer('listarPorPagar').then(function (d) { datos = d; tasa.refrescar(); ponerCuentas(); refrescar(); guardar.yaLlego('Ya cargaron las cuentas. Elija con cuál se pagó y toque "Guardar pedido".'); },
        function (e) { sinCuentas = true; ponerCuentas(); ctx.avisar('error', 'No se pudieron cargar las cuentas y la tasa: ' + e.message); });
    }
    function armarPago() {
      var si = conPago.valor();
      ver(zonaPago, si);
      U.vaciar(zonaPago); pago = null;
      if (!si) return;
      if (!datos) { zonaPago.appendChild(esperaCuentas()); return; }
      pago = camposPago(delPedido({ moneda: moneda.valor(), debe: total }));
      zonaPago.appendChild(pago.nodo);
    }
    function armarFletePago() {
      var si = fletePagado.valor();
      ver(zonaFletePago, si);
      U.vaciar(zonaFletePago); fletePago = null;
      if (!si) return;
      if (!datos) { zonaFletePago.appendChild(esperaCuentas()); return; }
      fletePago = camposPago(delPedido({ moneda: fleteMoneda.valor(), sinMonto: true, debe: function () { return fleteValor.valor() || 0; } }));
      zonaFletePago.appendChild(fletePago.nodo);
    }

    /** La tasa de ese día hace falta si el pedido o su flete son en USDT (menos en uno de antes de llevar las cuentas por pagar, que ya está pagado). */
    function conTasa() { return !(p && !merc && p.pagado) && (moneda.valor() === 'USDT' || (conFlete.valor() && fleteMoneda.valor() === 'USDT')); }

    // --- total en vivo y guardar ---
    var totalTxt = h('div', { class: 'total' }), totalDet = h('div', { class: 'nota' }), msg = h('div', { class: 'mensajes' });
    function refrescar() {
      if (!listo) return;
      var m = moneda.valor(), usdt = m === 'USDT', t = total(), u = unidades(), k = tasa.valor() || 0;
      ver(tasa.nodo, conTasa());
      renglones.forEach(function (r) { r.sub.textContent = dinero(redondo((r.cant.valor() || 0) * (r.valor.valor() || 0), m), m); });
      totalTxt.textContent = dinero(t, m);
      totalDet.textContent = [equiposTxt(u), usdt && t && k ? 'a ' + tasaTxt(k) + ' son ' + pesos(t * k) : '', p && t !== p.total ? 'antes ' + dinero(p.total, m) : ''].filter(Boolean).join(' · ');
      if (pago) pago.refrescar();
      if (fletePago) fletePago.refrescar();
      var f = fleteValor.valor(), fc = f ? (fleteMoneda.valor() === 'USDT' ? f * k : f) : 0;
      fleteReparto.textContent = fc && u ? repartoTxt(u) + pesos(Math.round(fc / u)) + '.' : 'Se reparte en partes iguales entre los equipos del pedido.';
      guardarBorrador();
    }
    function guardarBorrador() {
      if (p || !listo) return;
      U.store.set(BORRADOR, {
        de: esta, proveedor_id: prov.valor(), fecha: fecha.valor(), moneda: moneda.valor(), tasa: tasa.escrita(), numero: numero.valor(), nota: nota.valor(), fecha_estimada: llega.valor(),
        lineas: renglones.map(function (r) { var x = r.prod.item() || {}; return { producto_id: x.id, producto: x.producto, modelo: x.modelo, capacidad: x.capacidad, color: x.color, categoria: x.categoria, nuevo: x.nuevo, cantidad: r.cant.valor(), valor: r.valor.valor() }; })
      });
    }
    var guardar = UI.botonGuardar(p ? 'Guardar cambios' : 'Guardar pedido', {
      accion: 'guardarPedido', msg: msg,
      datos: function () {
        var llenos = renglones.filter(function (r) { return r.fijo || r.prod.item() || r.cant.valor() || r.valor.valor(); });
        UI.falta(!prov.elegido(), 'Elija el proveedor.');
        UI.falta(!llenos.length, 'Agregue al menos un producto.');
        var d = {
          proveedor_id: prov.valor(), fecha: fecha.valor(), moneda: moneda.valor(), numero: numero.valor(), nota: nota.valor(), fecha_estimada: llega.valor(),
          lineas: llenos.map(function (r, i) {
            var x = r.fijo || r.prod.item(), n = llenos.length > 1 ? ' (producto ' + (i + 1) + ')' : '';
            UI.falta(!x, 'Elija el producto de la lista o toque "Es nuevo"' + n + '.');
            UI.falta(!r.cant.valor(), 'Escriba cuántos ' + x.producto + ' pidió.');
            UI.falta(r.cant.valor() < r.llegaron, 'De ' + x.producto + ' ya ' + (r.llegaron === 1 ? 'llegó 1' : 'llegaron ' + r.llegaron) + ': la cantidad no puede ser menor.');
            UI.falta(!r.valor.valor(), 'Escriba el valor de cada ' + x.producto + '.');
            var l = { cantidad: r.cant.valor(), valor_unit: r.valor.valor() };
            if (r.id) l.id = r.id;
            if (x.nuevo) { l.categoria = x.categoria; l.modelo = x.modelo; l.capacidad = x.capacidad; l.color = x.color; } else l.producto_id = x.id;
            return l;
          })
        };
        if (conTasa()) { UI.falta(datos && !tasa.valor(), 'Escriba la tasa del ' + U.fecha(d.fecha) + '.'); if (tasa.valor()) d.tasa = tasa.valor(); }
        if (p) { d.id = p.id; if (!d.numero) delete d.numero; return d; }
        if (conPago.valor()) { exigirCuentas(); d.pago = pago.valor(); UI.falta(d.pago.monto > total(), 'Está pagando más de lo que vale el pedido.'); }
        if (conFlete.valor()) {
          UI.falta(!fleteValor.valor(), 'Escriba el valor del flete o quite la marca "Ya sé cuánto cuesta el flete".');
          d.flete = { valor: fleteValor.valor(), moneda: fleteMoneda.valor(), proveedor_id: fleteProv.elegido() };
          if (fletePagado.valor()) { exigirCuentas(); d.flete.pago = fletePago.valor(); }
        }
        return d;
      },
      alGuardar: function (r) {
        if (!p && (U.store.get(BORRADOR) || {}).de === esta) U.store.del(BORRADOR); // si mientras se guardaba salió y empezó otro, lo guardado ya es de ese
        listo = false; // que ningún evento tardío vuelva a guardar el borrador
        var pagado = !p && r.pagado ? ' ' + pagoTxt(r.cuentas[0].pagos[0], r.moneda) + '.' : '';
        seguir(ctx, 'Pedido ' + r.numero + ' guardado: ' + equiposTxt(r.unidades) + ' por ' + dinero(r.total, r.moneda) + '.' + pagado + (p ? '' : ' Cuando lleguen los equipos, toque "Recibir equipos".'),
          p ? [] : [{ id: 'otro', texto: 'Anotar otro pedido', clic: function () { ctx.ir('compras', 'pedidos', { nuevo: 1 }); } }], ['compras', 'pedidos', { p: r.id }]);
      }
    });

    if (hayPrevio) ctx.root.appendChild(h('div', { class: 'aviso info cmp-hecho' }, h('span', null, 'Este es el pedido que estaba escribiendo.'), UI.acciones([{ id: 'de-cero', texto: 'Empezar de cero', clic: function () { listo = false; U.store.del(BORRADOR); ctx.recargar(); } }])));
    ctx.root.appendChild(h('div', null, boton(p ? '‹ Volver al pedido' : '‹ Todos los pedidos', function () { ctx.ir('compras', 'pedidos', p ? { p: p.id } : {}); }, 'btn-peq cmp-volver')));
    ctx.root.appendChild(UI.tarjeta(p ? 'Editar pedido ' + p.numero : 'A quién le pidió', h('div', { class: 'cmp-datos' }, prov.nodo, fecha.nodo, conPagos ? null : moneda.nodo, tasa.nodo, llega.nodo, numero.nodo, nota.nodo)));
    ctx.root.appendChild(UI.tarjeta('Qué pidió', caja, h('div', null, boton('＋ Agregar otro producto', function () { var r = agregar(); refrescar(); r.prod.enfocar(); }, '', 'otro-producto'))));
    if (!p) ctx.root.appendChild(UI.tarjeta('Pago y flete (opcional)', parrafo('Si todavía no ha pagado o no sabe el flete, déjelo así: se anota después, el día que ocurra.'), conPago.nodo, zonaPago, conFlete.nodo, zonaFlete));
    ctx.root.appendChild(msg);
    ctx.root.appendChild(UI.barraTotal(h('div', null, totalTxt, totalDet), guardar));
    (p ? p.lineas.filter(function (l) { return !l.anulada; }) : hayPrevio ? previo.lineas : [null]).forEach(function (l) { agregar(l); });
    listo = true;
    refrescar();
    // El catálogo y los proveedores llegan mientras se escribe; las cuentas y las tasas, después (para no pedir todo a la vez).
    traerCatalogo().then(function () { return p ? null : traerCuentas(); });
  }

  // ---------- piezas para la recepción (screens.js) ----------
  /**
   * "¿De qué pedido es?" (opcional). No frena la recepción: la lista llega mientras se trabaja y, si el servidor es viejo, el bloque se quita.
   * o: {pedido (id que llega en la ruta), linea (id guardado de antes), campos: {producto, capacidad, color, proveedor, costo} (los llena y los bloquea), alElegir({pedido, linea} o null)}
   * → {nodo, pedido(), linea() (con `faltan` al día) o null, recibidos(n) (descuenta lo que se acaba de registrar y devuelve cómo queda),
   *    esperar() (promesa si ya había un pedido elegido y la lista no ha llegado; si no, null), traba() (por qué no se puede registrar todavía, o ''),
   *    releer() (el servidor no dejó registrar: trae la lista otra vez, por si otra persona cerró o anuló el pedido, y conserva lo elegido si sigue abierto)}
   */
  function elegirPedido(ctx, o) {
    var caja = h('section', { class: 'card pila cmp-dequien', 'data-pedido': '1' }), refs = h('div', { class: 'pila cmp-refs' }), lista = [], pedido = null, linea = null, previo = !!(o.linea || o.pedido), estado = '', listo = null;
    function pendientes(p) { return p.lineas.filter(function (l) { return l.faltan > 0; }); }
    function faltan(p) { return p.lineas.reduce(function (s, l) { return s + l.faltan; }, 0); }
    function pedidos() { return lista.map(function (p) { return { id: p.id, texto: p.numero + (faltan(p) === 1 ? ' · falta 1' : ' · faltan ' + faltan(p)) + ' · ' + p.proveedor }; }); }
    var cual = UI.campoLista('¿De qué pedido es? (opcional)', [], { vacio: 'Buscando pedidos por llegar…', alCambiar: function (id) { elegir(lista.filter(function (p) { return p.id === id; })[0] || null); } });
    /** El producto y el proveedor salen del pedido: se muestran llenos y no se escriben. */
    function llenar(completo) {
      var c = o.campos, l = linea, prov = pedido ? pedido.proveedor_id : '';
      if (l) { c.producto.value = l.modelo || l.producto; c.capacidad.value = l.modelo ? l.capacidad : ''; c.color.value = l.modelo ? l.color : ''; }
      else if (completo) c.producto.value = c.capacidad.value = c.color.value = ''; // que la siguiente caja no quede registrada sola y sin pedido
      [c.producto, c.capacidad, c.color].forEach(function (i) { i.readOnly = !!l; i.classList.toggle('cmp-bloqueado', !!l); });
      if (c.costo) c.costo.ver(!l);
      if (!c.proveedor) return;
      if (l && prov && !Array.prototype.some.call(c.proveedor.options, function (x) { return x.value === prov; })) c.proveedor.appendChild(h('option', { value: prov }, pedido.proveedor));
      if (l && prov) c.proveedor.value = prov;
      c.proveedor.disabled = !!l;
      c.proveedor.classList.toggle('cmp-bloqueado', !!l);
    }
    function elegir(p, l, completo) {
      pedido = p;
      var hay = p ? pendientes(p) : [];
      linea = l && l.faltan > 0 ? l : hay.length === 1 && !completo ? hay[0] : null;
      pintar();
      llenar(completo);
      o.alElegir(linea ? { pedido: pedido, linea: linea } : null);
    }
    function pintar() {
      cual.opciones(pedidos(), pedido ? pedido.id : '');
      cual.input.options[0].textContent = lista.length ? 'No es de un pedido' : 'No hay pedidos por llegar';
      cual.input.disabled = !lista.length;
      U.vaciar(refs);
      if (!pedido) return;
      var hay = pendientes(pedido);
      if (hay.length > 1 || !linea) {
        refs.appendChild(h('span', { class: 'chips-tit' }, 'Toque la referencia que va a recibir:'));
        refs.appendChild(h('div', { class: 'chips' }, hay.map(function (l) { return h('button', { type: 'button', class: 'chip cmp-chip', 'data-linea': l.id, 'aria-pressed': linea === l ? 'true' : 'false', onClick: function () { elegir(pedido, l); } }, l.producto, h('span', { class: 'num' }, 'faltan ' + l.faltan)); })));
      }
      if (linea) refs.appendChild(U.aviso('info', linea.producto + ': ' + (linea.faltan === 1 ? 'falta 1' : 'faltan ' + linea.faltan) + ' de ' + linea.cantidad + '. ' + (ctx.admin ? 'El producto, el proveedor y el costo salen del pedido.' : 'El producto y el proveedor salen del pedido.')));
    }
    /** Pide la lista. Si falla y ya había un pedido elegido, se pregunta: por una falla de la red los equipos no pueden quedar por fuera de su pedido. */
    function buscar() {
      estado = 'buscando';
      cual.input.disabled = true;
      U.vaciar(refs);
      listo = UI.leer('pedidosAbiertos').then(llego, function (e) {
        estado = previo ? 'fallo' : '';
        if (!previo && API.servidorViejo()) { ver(caja, false); return; }
        cual.input.options[0].textContent = 'No llegó la lista de pedidos';
        if (!previo) {
          refs.appendChild(U.aviso('adv', 'No llegó la lista de pedidos por llegar. Si estos equipos son de un pedido, búsquela de nuevo antes de registrarlos.'));
          refs.appendChild(UI.acciones([{ texto: 'Buscar de nuevo', clic: buscar }]));
          return;
        }
        refs.appendChild(U.aviso('error', 'No se pudo cargar el pedido: ' + e.message));
        refs.appendChild(UI.acciones([{ texto: 'Buscar de nuevo', clase: 'btn-pri', clic: buscar }, { texto: 'Recibir sin pedido', clic: function () { estado = ''; ver(caja, false); elegir(null); } }]));
      });
    }
    function llego(l) {
      estado = '';
      lista = JSON.parse(JSON.stringify(l || [])); // copia propia: aquí se va descontando lo recibido
      var p = null, r = null;
      lista.forEach(function (x) { if (x.id === o.pedido) p = x; });
      if (o.linea) lista.forEach(function (x) { if (!p || p === x) x.lineas.forEach(function (y) { if (y.id === o.linea && y.faltan > 0) { p = x; r = y; } }); });
      if (p) elegir(p, r); else if (previo) elegir(null, null, true); else pintar();
      if (previo && !p) refs.appendChild(U.aviso('adv', 'Ese pedido ya no tiene equipos por llegar. Puede elegir otro o recibir sin pedido.'));
    }
    caja.appendChild(cual.nodo);
    caja.appendChild(refs);
    buscar();
    return {
      nodo: caja, linea: function () { return linea; }, pedido: function () { return pedido; },
      esperar: function () { return estado === 'buscando' && previo ? listo : null; },
      releer: function () { if (!pedido || estado === 'buscando') return; o.pedido = pedido.id; o.linea = linea ? linea.id : ''; previo = true; buscar(); },
      traba: function () { return estado === 'fallo' ? 'No se pudo cargar el pedido. Toque arriba "Buscar de nuevo" o "Recibir sin pedido".' : pedido && !linea ? 'Toque arriba qué referencia del pedido va a recibir, o elija "No es de un pedido".' : ''; },
      recibidos: function (n) {
        if (!linea) return '';
        linea.faltan = Math.max(linea.faltan - n, 0);
        if (linea.faltan) { pintar(); return 'Del pedido ' + pedido.numero + (linea.faltan === 1 ? ' falta 1.' : ' faltan ' + linea.faltan + '.'); }
        // No pasa sola a otra referencia: la siguiente caja escaneada quedaría registrada como un producto que no es.
        var sigue = pendientes(pedido).length ? pedido : null, texto = 'Ya llegó todo lo de ' + linea.producto + ' del pedido ' + pedido.numero + (sigue ? '.' : ', y con eso el pedido quedó completo.');
        lista = lista.filter(function (p) { return faltan(p) > 0; });
        var de = pedido;
        elegir(sigue, null, true);
        refs.insertBefore(h('div', { class: 'aviso ok cmp-hecho', role: 'status' }, h('span', null, texto), ctx.admin ? UI.acciones([{ id: 'ver-pedido', texto: 'Ver el pedido', clic: function () { ctx.ir('compras', 'pedidos', { p: de.id }); } }]) : null), refs.firstChild);
        return texto;
      }
    };
  }
  /** Costo de lo que no viene de un pedido, en pesos o en USDT con su tasa. o: {etiqueta, valor, moneda, tasa, alCambiar()} → {nodo, datos(), guardar(), texto(), limpiar(), ver(si)} */
  function campoCosto(o) {
    var tasa = UI.campoDinero('Tasa (pesos por USDT)', { decimales: 2, valor: o.tasa || null, alCambiar: avisar });
    var valor = UI.campoDinero('', { moneda: o.moneda === 'USDT' ? 'USDT' : 'COP', valor: o.valor || null, ejemplo: 'Opcional', etiquetaAria: o.etiqueta, alCambiar: avisar });
    var moneda = UI.segmento('Moneda del costo', [{ id: 'COP', texto: 'Pesos' }, { id: 'USDT', texto: 'USDT' }], { valor: o.moneda === 'USDT' ? 'USDT' : 'COP', alCambiar: function (m) { valor.moneda(m); valor.poner(null); mostrar(); avisar(); } });
    var nodo = h('div', { class: 'cmp-costo' }, h('div', { class: 'campo' }, o.etiqueta, h('div', { class: 'margen-caja' }, moneda.nodo, h('span', { class: 'margen-num' }, valor.nodo))), tasa.nodo);
    function usdt() { return moneda.valor() === 'USDT'; }
    function avisar() { valor.nota(usdt() && valor.valor() && tasa.valor() ? '= ' + pesos(valor.valor() * tasa.valor()) : ''); if (o.alCambiar) o.alCambiar(); }
    function mostrar() {
      ver(tasa.nodo, usdt());
      if (usdt() && !tasa.valor()) UI.tasa().then(function (t) { tasa.input.placeholder = tasaTxt(t.valor); if (!tasa.valor()) { proponer(tasa, t.valor); avisar(); } }, function () { /* se escribe a mano */ });
    }
    tasa.input.addEventListener('blur', function () { setTimeout(mostrar, 0); }); // la dejó vacía: vuelve la de hoy
    mostrar();
    valor.nota(usdt() && o.valor && o.tasa ? '= ' + pesos(o.valor * o.tasa) : '');
    return {
      nodo: nodo, ver: function (si) { ver(nodo, si); }, limpiar: function () { valor.poner(null); valor.nota(''); },
      /** Lo que recibe el servidor: {} si no escribió costo. */
      datos: function () { var v = valor.valor(); if (!v) return {}; if (!usdt()) return { costo_cop: v }; UI.falta(!tasa.valor(), 'Escriba la tasa del costo en USDT.'); return { costo_usdt: v, tasa: tasa.valor() }; },
      guardar: function () { return { valor: valor.valor(), moneda: moneda.valor(), tasa: usdt() ? tasa.valor() : '' }; },
      texto: function () { var v = valor.valor(); return !v ? '' : usdt() ? usdtTxt(v) + ' a ' + tasaTxt(tasa.valor()) : pesos(v); }
    };
  }

  window.Compras = {
    elegirPedido: elegirPedido, campoCosto: campoCosto, proponer: proponer,
    /** Ventana para pagar una deuda. o: {titulo (mientras llega), alCambiar(texto, botones) después de guardar}. Solo administrador. */
    pagar: function (ctx, id, o) { return conDeuda(ctx, id, o.titulo, function (c, datos) { if (debe(c)) pagar(ctx, c, datos, o.alCambiar, true); else verDeuda(ctx, c, datos, o); }); },
    /** Ventana de una deuda: su historia, pagarla, corregirla y anularla. o: {titulo, alCambiar(texto, botones), botones (de más, como en UI.acciones)}. Solo administrador. */
    deuda: function (ctx, id, o) { return conDeuda(ctx, id, o.titulo, function (c, datos) { verDeuda(ctx, c, datos, o); }); }
  };
})();
