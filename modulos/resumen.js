/* JOTA · resumen del negocio por periodo (Finanzas › Resumen) e inicio. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S;
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var TANDA = 50, PRIMEROS = 5;

  // Cuenta los guardados: al cerrar una ventana desde la que se corrigió algo, hay que volver a pedir las cifras.
  var guardados = 0;
  API.alEscribir(function () { guardados++; });

  // ---------- ayudas ----------
  function mayus(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function cuantos(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  /** Pesos dentro de una frase: el signo no se separa de su número al partir el renglón. */
  function plata(n) { return U.cop(n).replace(/ /g, '\u00a0'); }
  function fechaLarga(f) { return +f.slice(8) + ' de ' + mesTxt(f, true); }
  function dias(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1; }
  /** ¿Puede este usuario abrir esa pantalla? Lo que no se puede abrir no se muestra como enlace. */
  function hay(ctx, sec, op) { var m = Menu.buscar(ctx.admin, sec, op); return !!(m && S[m.op.screen]); }
  function irA(ctx, sec, op, params) { return hay(ctx, sec, op) ? function () { ctx.ir(sec, op, params); } : null; }
  function enlace(texto, fn) { return fn ? h('button', { type: 'button', class: 'btn-enlace rs-enlace', onClick: fn }, texto + ' ›') : null; }
  /** "12,3 M", "450 mil": para los ejes y el rótulo. El valor completo siempre está en el globo y en la tabla. */
  function corto(n, decimales) {
    var a = Math.abs(n), s = n < 0 ? '−' : '';
    if (a >= 999500) return s + (a / 1e6).toLocaleString('es-CO', { maximumFractionDigits: decimales }) + ' M';
    return s + (a >= 1000 ? Math.round(a / 1000) + ' mil' : Math.round(a));
  }

  /** Lista de a pocos con "Ver más". fila(x, i) → nodo. est ({n}, opcional): recuerda cuántos se ven, para que al volver a pintarla no se encoja */
  function tandas(lista, fila, primeros, est) {
    var caja = h('div', { class: 'rs-lista' }), n = 0;
    function mas(cuantas) {
      if (caja.lastChild && caja.lastChild.className === 'mas') caja.removeChild(caja.lastChild);
      lista.slice(n, n + cuantas).forEach(function (x, i) { caja.appendChild(fila(x, n + i)); });
      n += cuantas;
      if (est) est.n = n;
      if (lista.length > n) caja.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn rs-mas', onClick: function () { mas(TANDA); } }, 'Ver más (' + (lista.length - n) + ')')));
    }
    mas(Math.max(primeros || TANDA, est ? est.n : 0));
    return caja;
  }

  /**
   * Renglón de una cuenta: texto a la izquierda, valor a la derecha.
   * o: {id, nota, txt (en vez del valor en pesos), clase, ir (función al tocarlo), det ([nodos] que se abren al tocarlo)}
   */
  function renglon(texto, valor, o) {
    o = o || {};
    var clase = 'rs-renglon' + (o.clase ? ' ' + o.clase : '');
    var dentro = [h('span', { class: 'rs-l' }, texto, o.nota ? h('small', null, o.nota) : null), h('span', { class: 'rs-v' + (valor < 0 && !o.resta ? ' negativo' : '') }, o.txt || U.cop(valor))];
    if (o.det && o.det.length) return h('details', { class: 'rs-det', 'data-id': o.id || null }, h('summary', { class: clase }, dentro), h('div', { class: 'rs-sub' }, o.det));
    if (o.ir) return h('button', { type: 'button', class: clase + ' rs-ir', 'data-id': o.id || null, onClick: o.ir }, dentro);
    return h('div', { class: clase, 'data-id': o.id || null }, dentro);
  }

  // ---------- lo que hay que arreglar: facturas sin costo o sin fecha, equipos sin costo, soportes sin enviar ----------
  /** total: cuántos hay de verdad (el servidor manda los primeros 100). */
  function ventana(ctx, titulo, texto, lista, total, fila) {
    var antes = guardados, m = U.modal(titulo, { alCerrar: function () { if (guardados !== antes) ctx.recargar(); } });
    m.cuerpo.appendChild(h('p', { class: 'rs-texto' }, texto));
    if (total > lista.length) m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Aquí salen ' + U.entero(lista.length) + ' de ' + U.entero(total) + '. Al resolver estos casos aparecen los que faltan.'));
    m.cuerpo.appendChild(tandas(lista, fila));
    return m;
  }
  /** Un caso ya arreglado se ve en la lista sin cerrarla: con muchos, si no, no se sabe por cuál va. */
  function yaQuedo(boton, texto) {
    if (!boton.querySelector('.sem')) boton.insertBefore(U.sem('verde', 'Listo'), boton.lastChild);
    boton.querySelector('small').textContent = texto;
  }
  function filaEquipo(ctx, e) {
    var b = h('button', { type: 'button', class: 'rs-item', 'data-equipo': e.id, onClick: function () {
      Equipos.ficha(ctx, e, { alCambiar: function (d) { if (d.costos && d.costos.costo_total !== null) yaQuedo(b, 'IMEI ' + e.imei + ' · costó ' + U.cop(d.costos.costo_total)); } });
    } }, h('span', { class: 'rs-item-t' }, h('b', null, e.producto), h('small', null, 'IMEI ' + e.imei)), h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›'));
    return b;
  }
  /** Uno por uno es lento: botón a la pantalla donde se le pone el costo a varios a la vez, también a los ya vendidos. */
  function ponerCostos(ctx, m) {
    var varios = irA(ctx, 'inventario', 'productos', { ver: 'sincosto' });
    if (varios) m.pie.appendChild(h('button', { type: 'button', class: 'btn btn-pri', 'data-accion': 'costos', onClick: function () { m.cerrar(); varios(); } }, 'Poner los costos'));
  }
  function verEquiposSinCosto(ctx, l, total) {
    ponerCostos(ctx, ventana(ctx, 'Equipos sin costo', 'Mientras no tengan su costo, al venderlos no se sabrá cuánto ganó. Póngaselo a varios a la vez, o toque uno para abrir su ficha.', l, total, function (e) { return filaEquipo(ctx, e); }));
  }
  function filaFactura(ctx, f, extra) {
    var txt = h('span', { class: 'rs-item-t' }, h('b', null, 'Factura ' + (f.numero || 'sin número') + ' · ' + f.cliente), h('small', null, [f.fecha ? U.fecha(f.fecha) : 'Sin fecha', f.total_cop === undefined ? '' : U.cop(f.total_cop)].filter(Boolean).join(' · ')));
    var cab = h('button', { type: 'button', class: 'rs-item', 'data-factura': f.numero, onClick: function () { Facturas.abrir(ctx, f.id, { alCambiar: f.fecha ? null : mirar }); } }, txt, h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›'));
    function mirar() { // la que no tenía fecha: ¿ya la tiene?
      API.llamar('getVenta', { id: f.id }).then(function (v) { if (v.fecha || v.estado === 'anulada') yaQuedo(cab, (v.estado === 'anulada' ? 'Anulada' : U.fecha(v.fecha)) + ' · ' + U.cop(v.total_cop)); }, function () { /* se ve al volver a abrir la lista */ });
    }
    return extra ? h('div', { class: 'rs-grupo' }, cab, extra) : cab;
  }
  function verFacturasSinCosto(ctx, l, total) {
    var m = ventana(ctx, 'Facturas sin costo completo', 'La ganancia de estas facturas no está sumada. Póngale el costo a los equipos que faltan y entra sola.', l, total, function (f) {
      return filaFactura(ctx, f, h('div', { class: 'rs-falta' }, f.equipos.length ? f.equipos.map(function (e) { return filaEquipo(ctx, e); }) : h('p', { class: 'nota' }, 'Viene de la carga inicial, sin sus equipos: no se puede saber cuánto ganó en ella.')));
    });
    if (l.some(function (f) { return f.equipos.length; })) ponerCostos(ctx, m);
  }
  function verFacturasSinFecha(ctx, l, total) {
    ventana(ctx, 'Facturas sin fecha', 'Mientras no tengan fecha no se sabe cuántos días de deuda llevan' + (ctx.admin ? ' y no entran en ningún periodo del resumen. Toque una y luego Editar para ponérsela.' : '. El administrador les puede poner la fecha.'), l, total, function (f) { return filaFactura(ctx, f); });
  }
  /** Remisiones, recibos o entregas sin enviar: cada una abre su documento, con el botón de WhatsApp y la casilla de enviado. Si es una sola, se abre de una vez. */
  function verSoportes(ctx, titulo, l, total) {
    function abrir(s, alCambiar) { Docs.abrir(ctx, { tipo: s.tipo, id: s.id, alCambiar: alCambiar }); }
    if (total === 1) { abrir(l[0], function () { ctx.recargar(); }); return; }
    ventana(ctx, titulo, 'Toque uno para verlo, enviarlo por WhatsApp y dejarlo marcado como enviado.', l, total, function (s) {
      var det = h('small', null, U.fecha(s.fecha));
      return h('button', { type: 'button', class: 'rs-item', 'data-soporte': s.id, onClick: function () { abrir(s, function (x) { det.textContent = U.fecha(s.fecha) + (x && x.soporte_enviado ? ' · ✓ Enviado' : ''); }); } },
        h('span', { class: 'rs-item-t' }, h('b', null, s.titulo + ' · ' + s.cliente), det), h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›'));
    });
  }

  // ---------- periodo en palabras ----------
  function mesTxt(f, conAnio) { return MESES[+f.slice(5, 7) - 1] + (conAnio ? ' de ' + f.slice(0, 4) : ''); }
  /** Comienzo de la frase: "En lo que va de diciembre", "En noviembre de 2026", "Del 1 dic al 15 dic 2026" */
  function cuando(r) {
    if (r.tipo === 'mes') return r.en_curso ? 'En lo que va de ' + mesTxt(r.desde) : 'En ' + mesTxt(r.desde, true);
    if (r.tipo === 'anio') return (r.en_curso ? 'En lo que va de ' : 'En ') + r.desde.slice(0, 4);
    if (r.tipo === 'semana') return r.en_curso ? 'En lo que va de la semana' : 'En la ' + UI.rangoTxt(r);
    if (r.desde === r.hasta) return r.desde === U.hoyISO() ? 'Hoy' : 'El ' + U.fecha(r.desde);
    return r.en_curso && r.anterior.parcial ? 'En lo que va del periodo' : mayus(UI.rangoTxt(r));
  }
  /** Con qué se compara, después de "más que…": "en noviembre", "del 1 al 20 de noviembre", "en los mismos días de la semana anterior" */
  function contra(r) {
    var a = r.anterior, otroAnio = a.desde.slice(0, 4) !== r.desde.slice(0, 4), n = dias(a.desde, a.hasta);
    if (r.tipo === 'mes') return !a.parcial ? 'en ' + mesTxt(a.desde, otroAnio) : (n === 1 ? 'el 1 de ' : 'del 1 al ' + n + ' de ') + mesTxt(a.desde, otroAnio);
    if (r.tipo === 'anio') return (a.parcial ? 'en los mismos días de ' : 'en ') + a.desde.slice(0, 4);
    if (r.tipo === 'semana') return a.parcial ? 'en los mismos días de la semana anterior' : 'en la semana anterior';
    if (a.parcial) return n === 1 ? 'el ' + U.fecha(a.desde) : UI.rangoTxt({ tipo: 'periodo', desde: a.desde, hasta: a.hasta }); // no son los días justo antes
    return n === 1 ? 'el día anterior' : 'en los ' + n + ' días anteriores';
  }
  function quieto(x) { return !x.facturas && !x.recaudo_cop && !x.gastos_cop && !x.utilidad_realizada && !x.pagadas_sin_costo; }
  function comparacion(r) {
    var a = r.anterior, c = contra(r), dif = r.utilidad_neta - a.utilidad_neta;
    if (!a.comparable) return h('p', { class: 'rs-comp' }, 'Todavía no hay con qué comparar: las cuentas empiezan el ' + fechaLarga(r.fecha_saldos_iniciales) + ', fecha de los saldos iniciales.');
    if (quieto(a)) return h('p', { class: 'rs-comp' }, mayus(c) + ' no hubo movimientos para comparar.');
    var perdidas = r.utilidad_neta < 0 || a.utilidad_neta < 0, palabra = dif > 0 ? (perdidas ? ' mejor' : ' más') : (perdidas ? ' peor' : ' menos'); // con pérdidas de por medio, "más" se podría entender al revés
    var antes = ', cuando ' + (a.utilidad_neta ? (a.utilidad_neta < 0 ? 'perdió ' : 'ganó ') + plata(Math.abs(a.utilidad_neta)) : 'no ganó ni perdió') + (a.pagadas_sin_costo ? ' (' + sinContar(a.pagadas_sin_costo) + ')' : '') + '.';
    if (!dif) return h('p', { class: 'rs-comp' }, 'Igual que ' + c + '.');
    return h('p', { class: 'rs-comp' }, h('b', { class: dif > 0 ? 'positivo' : 'negativo' }, (dif > 0 ? '▲ ' : '▼ ') + plata(Math.abs(dif)) + palabra), ' que ' + c + antes);
  }
  /** Fechas de un tramo de la gráfica: "14-dic-2026", "del 14 dic al 20 dic 2026", "diciembre de 2026", "año 2026" */
  function tramoTxt(t) {
    var tipo = UI.tipoRango(t.desde, t.hasta);
    return t.desde === t.hasta ? U.fecha(t.desde) : UI.rangoTxt({ tipo: tipo === 'semana' ? 'periodo' : tipo, desde: t.desde, hasta: t.hasta });
  }

  // ---------- gráfica de columnas (SVG propio) ----------
  var NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, texto) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  /** Ancho en píxeles de un texto de los ejes. */
  var lapiz = null;
  function anchoTxt(t) {
    if (!lapiz) { lapiz = document.createElement('canvas').getContext('2d'); lapiz.font = '11px ' + getComputedStyle(document.body).fontFamily; }
    return lapiz.measureText(t).width;
  }
  function elMasAncho(l) { return Math.max.apply(null, l.map(anchoTxt)); }
  /** Marcas redondas del eje, del mínimo al máximo y siempre con el cero. */
  function marcas(min, max) {
    var largo = max - min, base = Math.pow(10, Math.floor(Math.log(largo / 4) / Math.LN10)), paso = [1, 2, 2.5, 5, 10].map(function (m) { return m * base; }).filter(function (p) { return largo / p <= 4; })[0];
    var out = [], v = Math.floor(min / paso) * paso;
    while (v < max) { out.push(v); v += paso; }
    return out.concat([v]);
  }
  /** Columna con el extremo redondeado y la base recta sobre la línea de cero (sirve hacia arriba y hacia abajo). */
  function columna(x, w, cero, punta) {
    var r = Math.min(4, w / 2, Math.abs(cero - punta)), d = punta < cero ? r : -r;
    return 'M' + x + ' ' + cero + 'V' + (punta + d) + 'Q' + x + ' ' + punta + ' ' + (x + r) + ' ' + punta + 'H' + (x + w - r) + 'Q' + (x + w) + ' ' + punta + ' ' + (x + w) + ' ' + (punta + d) + 'V' + cero + 'Z';
  }
  /**
   * Dos columnas por tramo. o: {id, titulo, series:[{k, nombre, color}], datos: r.serie}
   * Los valores salen al pasar el ratón, al tocar y con las flechas del teclado. → {nodo, dibujar(), soltar(evento): tocaron en otra parte}
   */
  function grafica(o) {
    var ALTO = 200, ARRIBA = 20, ABAJO = 22, sel = -1, g = null, banda = null;
    var lienzo = h('div', { class: 'rs-lienzo', tabindex: '0', role: 'group', 'aria-label': 'Gráfica de ' + o.titulo.toLowerCase() + '. Con las flechas se recorren los valores.' });
    var globo = h('div', { class: 'rs-globo', role: 'status', hidden: true });
    function dibujar() {
      var W = lienzo.clientWidth || 320, n = o.datos.length, min = 0, max = 0, mayor = null;
      elegir(-1);
      U.vaciar(lienzo);
      o.datos.forEach(function (d, i) { o.series.forEach(function (s, j) { var v = d[s.k]; min = Math.min(min, v); if (v > max) { max = v; mayor = { i: i, j: j, v: v }; } }); });
      if (min === max) { lienzo.appendChild(h('p', { class: 'vacio' }, 'Sin movimientos en estas fechas.')); g = null; return; }
      var ejes = marcas(min, max), alto = ejes[ejes.length - 1], bajo = ejes[0];
      var izq = Math.ceil(elMasAncho(ejes.map(function (t) { return corto(t, 2); }))) + 8, ancho = (W - izq) / n;
      var w = Math.max(2, Math.min(24, (ancho * 0.76 - 2) / 2));
      function y(v) { return Math.round((ARRIBA + (alto - v) / (alto - bajo) * (ALTO - ARRIBA - ABAJO)) * 10) / 10; }
      function x(i, j) { return Math.round((izq + ancho * (i + 0.5) + (j ? 1 : -1 - w)) * 10) / 10; }
      var dib = svg('svg', { width: W, height: ALTO, viewBox: '0 0 ' + W + ' ' + ALTO, 'aria-hidden': 'true' });
      banda = svg('rect', { class: 'rs-banda', y: ARRIBA - 6, width: Math.max(ancho - 2, 2), height: ALTO - ARRIBA - ABAJO + 6, rx: 4, x: -999 });
      dib.appendChild(banda);
      ejes.forEach(function (t) {
        dib.appendChild(svg('line', { class: t === 0 ? 'rs-cero' : 'rs-reja', x1: izq, x2: W, y1: y(t), y2: y(t) }));
        dib.appendChild(svg('text', { class: 'rs-eje', x: izq - 6, y: y(t) + 4, 'text-anchor': 'end' }, corto(t, 2)));
      });
      // Con muchos tramos no caben todas las fechas: se escribe una de cada tantas.
      var salto = Math.ceil((elMasAncho(o.datos.map(function (d) { return d.texto; })) + 6) / ancho);
      o.datos.forEach(function (d, i) {
        if (i % salto === 0) dib.appendChild(svg('text', { class: 'rs-eje', x: izq + ancho * (i + 0.5), y: ALTO - 6, 'text-anchor': 'middle' }, d.texto));
        o.series.forEach(function (s, j) {
          var v = d[s.k];
          if (v) dib.appendChild(svg('path', { d: columna(x(i, j), w, y(0), v > 0 ? Math.min(y(v), y(0) - 1.5) : Math.max(y(v), y(0) + 1.5)), style: 'fill:var(' + s.color + ')' }));
        });
      });
      if (mayor) { // solo se rotula el valor más alto; los demás salen al tocar
        var rot = '$ ' + corto(mayor.v, 1), medio = anchoTxt(rot) * 0.6, cx = x(mayor.i, mayor.j) + w / 2;
        dib.appendChild(svg('text', { class: 'rs-rotulo', x: Math.max(izq + medio, Math.min(W - medio, cx)), y: y(mayor.v) - 6, 'text-anchor': 'middle' }, rot));
      }
      lienzo.appendChild(dib);
      g = { W: W, izq: izq, ancho: ancho };
    }
    function elegir(i) {
      if (i === sel) return;
      sel = i;
      if (i < 0 || !g) { sel = -1; globo.hidden = true; if (banda) banda.setAttribute('x', -999); return; }
      var d = o.datos[i], centro = g.izq + g.ancho * (i + 0.5);
      banda.setAttribute('x', g.izq + g.ancho * i + 1);
      U.vaciar(globo).appendChild(h('div', { class: 'rs-globo-t' }, mayus(tramoTxt(d))));
      if (d.futuro) globo.appendChild(h('div', null, 'Todavía no llega.'));
      else o.series.forEach(function (s) { globo.appendChild(h('div', { class: 'rs-globo-f' }, h('i', { style: 'background:var(' + s.color + ')' }), h('b', null, U.cop(d[s.k])), s.nombre)); });
      globo.hidden = false;
      var gw = globo.offsetWidth, lado = centro < g.W / 2 ? centro + g.ancho / 2 + 6 : centro - g.ancho / 2 - 6 - gw; // al lado de la columna, sin taparla
      globo.style.left = Math.max(0, Math.min(g.W - gw, lado)) + 'px';
    }
    function indice(e) { if (!g) return -1; return Math.max(0, Math.min(o.datos.length - 1, Math.floor((e.clientX - lienzo.getBoundingClientRect().left - g.izq) / g.ancho))); }
    // Con el ratón salen al pasar. Con el dedo, al tocar (deslizar la página no los abre), y se cierran tocando otra vez o en otra parte.
    var dedo = false;
    lienzo.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') { dedo = false; elegir(indice(e)); } });
    lienzo.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && !dedo) elegir(-1); });
    lienzo.addEventListener('pointerdown', function (e) { dedo = e.pointerType !== 'mouse'; });
    lienzo.addEventListener('click', function (e) { var i = indice(e); elegir(dedo && i === sel ? -1 : i); });
    lienzo.addEventListener('focus', function () { if (sel < 0 && !dedo) elegir(o.datos.filter(function (d) { return !d.futuro; }).length - 1); });
    lienzo.addEventListener('blur', function () { dedo = false; elegir(-1); });
    lienzo.addEventListener('keydown', function (e) {
      var n = o.datos.length - 1, i = { ArrowLeft: Math.max(0, sel - 1), ArrowRight: Math.min(n, sel + 1), Home: 0, End: n, Escape: -1 }[e.key];
      if (i === undefined) return;
      e.preventDefault(); elegir(i);
    });
    return {
      nodo: h('div', { class: 'rs-graf', 'data-grafica': o.id }, h('h3', null, o.titulo),
        h('div', { class: 'rs-leyenda' }, o.series.map(function (s) { return h('span', null, h('i', { style: 'background:var(' + s.color + ')' }), s.nombre); })),
        h('div', { class: 'rs-marco' }, lienzo, globo)),
      dibujar: dibujar, soltar: function (e) { if (!lienzo.contains(e.target)) elegir(-1); }
    };
  }

  // ---------- FINANZAS › RESUMEN ----------
  /** Periodo que trae la dirección; si no trae uno que sirva, el mes en curso (o la semana o el año, si lo pide). */
  function rangoDe(params) {
    var a = params.desde, b = params.hasta;
    if (UI.fechaPosible(a) && UI.fechaPosible(b) && a <= b) return { tipo: params.tipo === 'periodo' ? 'periodo' : UI.tipoRango(a, b), desde: a, hasta: b };
    return UI.rango(params.tipo === 'semana' || params.tipo === 'anio' ? params.tipo : 'mes', U.hoyISO());
  }

  var soltarAnterior = null; // al recargar no se pasa por alSalir: quita lo que la pantalla anterior dejó pendiente del navegador
  S.resumenNegocio = function (ctx) {
    if (soltarAnterior) soltarAnterior();
    var turno = 0, graficas = [], rango = rangoDe(ctx.params);
    ctx.releer = pedir;
    var aqui = Object.assign({}, ctx, { recargar: pedir }); // al corregir algo desde una ventana se refresca en su sitio: lo abierto sigue abierto y no brinca
    var filtro = h('div', { class: 'card rs-filtro' }), espera = h('p', { class: 'nota rs-espera', role: 'status' }), cuerpo = h('div', { class: 'rs', 'data-resumen-negocio': '1' });
    function ponerFiltro() { U.vaciar(filtro).appendChild(UI.periodo({ tipo: rango.tipo, desde: rango.desde, hasta: rango.hasta, alCambiar: cambiar }).nodo); filtro.appendChild(espera); }
    function cambiar(r) {
      rango = { tipo: r.tipo, desde: r.desde, hasta: r.hasta };
      // El periodo queda en la dirección: al volver de una factura o de un gasto se sigue viendo el mismo.
      ctx.params = rango; aqui.mejores = null;
      ctx.ir(ctx.sec, ctx.op, rango, true);
      cuerpo.style.visibility = 'hidden'; // las cifras de otras fechas no se quedan a la vista bajo el título de estas
      return pedir();
    }
    function pedir() {
      var n = ++turno;
      cuerpo.classList.add('rs-viejo');
      espera.textContent = 'Cargando…';
      return UI.leer('getResumen', rango).then(function (r) {
        if (n !== turno) return; // ya pidieron otro periodo
        var abiertos = Array.prototype.map.call(cuerpo.querySelectorAll('details[open][data-id]'), function (d) { return d.getAttribute('data-id'); }), foco = document.activeElement;
        espera.textContent = cuerpo.style.visibility = '';
        cuerpo.classList.remove('rs-viejo');
        graficas = pintarResumen(aqui, U.vaciar(cuerpo), r, function (x) { rango = x; ponerFiltro(); cambiar(x); window.scrollTo(0, 0); });
        abiertos.forEach(function (id) { var d = cuerpo.querySelector('details[data-id="' + id + '"]'); if (d) d.open = true; });
        if (foco !== document.activeElement && cuerpo.contains(foco)) foco.focus({ preventScroll: true }); // estaba buscando en una lista
        dibujar();
      }, function (e) {
        if (n !== turno) return;
        espera.textContent = cuerpo.style.visibility = '';
        cuerpo.classList.remove('rs-viejo');
        graficas = [];
        U.vaciar(cuerpo).appendChild(h('div', { class: 'card pila' }, U.aviso('error', e.message), h('div', null, h('button', { type: 'button', class: 'btn', onClick: pedir }, 'Intentar de nuevo'))));
      });
    }
    function dibujar() { graficas.forEach(function (x) { x.dibujar(); }); }
    var reloj = null, ancho = window.innerWidth;
    function alCambiarAncho() { // en el celular también avisa cuando se esconde la barra del navegador: solo importa el ancho
      clearTimeout(reloj);
      reloj = setTimeout(function () { if (window.innerWidth !== ancho) { ancho = window.innerWidth; dibujar(); } }, 150);
    }
    function alTocar(e) { graficas.forEach(function (x) { x.soltar(e); }); }
    window.addEventListener('resize', alCambiarAncho);
    document.addEventListener('pointerdown', alTocar);
    soltarAnterior = function () { window.removeEventListener('resize', alCambiarAncho); document.removeEventListener('pointerdown', alTocar); clearTimeout(reloj); turno++; soltarAnterior = null; };
    ctx.alSalir(function () { if (soltarAnterior) soltarAnterior(); });

    ponerFiltro();
    U.vaciar(ctx.root).appendChild(filtro);
    ctx.root.appendChild(cuerpo);
    return pedir();
  };

  /** Pinta todo el resumen y devuelve las gráficas (se dibujan después, cuando ya se sabe el ancho). */
  function pintarResumen(ctx, root, r, verTramo) {
    var fechas = { tipo: r.desde_real === r.desde ? r.tipo : 'periodo', desde: r.desde_real, hasta: r.hasta }, nada = quieto({ facturas: r.ventas.facturas, recaudo_cop: r.recaudo.total_cop || r.recaudo.devuelto_cop, gastos_cop: r.gastos.total_cop, utilidad_realizada: r.utilidad_realizada, pagadas_sin_costo: r.sin_costo.pagadas });
    root.appendChild(portada(r, nada));
    var av = avisos(ctx, r);
    if (av) root.appendChild(av);
    var v = r.ventas, c = r.compras, compras = null;
    if (c.equipos) compras = h('p', { class: 'nota rs-compras' }, 'En estas fechas ' + (c.equipos === 1 ? 'llegó 1 equipo comprado por ' : 'llegaron ' + U.entero(c.equipos) + ' equipos comprados por ') + plata(c.cop) + (c.usdt ? ' (' + UI.usdt(c.usdt) + ')' : '') + (c.sin_costo ? '. ' + (c.sin_costo === 1 ? 'A 1 le falta' : 'A ' + c.sin_costo + ' les falta') + ' el costo.' : '.'));
    if (nada) { if (compras) root.appendChild(compras); root.appendChild(asiEsta(ctx, r)); return []; }

    root.appendChild(h('div', { class: 'rs-tres' },
      cifra('ventas', 'Ventas', v.total_cop, irA(ctx, 'ventas', 'facturas', fechas), v.facturas ? cuantos(v.facturas, 'factura', 'facturas') + (v.equipos ? ' y ' + cuantos(v.equipos, 'equipo', 'equipos') : '') + '. De contado ' + plata(v.contado_cop) + ' y a crédito ' + plata(v.credito_cop) + '.' : 'No hizo ventas en estas fechas.'),
      cifra('facturada', 'Ganancia facturada', r.utilidad_facturada, irA(ctx, 'ventas', 'facturas', fechas), 'La de todo lo que vendió en estas fechas, aunque todavía no se lo hayan pagado.', v.sin_costo),
      cifra('realizada', 'Ganancia realizada', r.utilidad_realizada, irA(ctx, 'cartera', 'abonos', fechas), 'La parte que los clientes ya pagaron, de estas ventas y de ventas anteriores.', r.sin_costo.pagadas)));
    if (compras) root.appendChild(compras);
    root.appendChild(h('div', { class: 'fila rs-fila' }, recaudo(ctx, r, fechas), cuenta(ctx, r, fechas)));
    root.appendChild(asiEsta(ctx, r));
    // Lo anterior a los saldos iniciales no se dibuja: el primer año serían casi todos los meses vacíos.
    var tramos = r.serie.filter(function (t) { return !t.antes; }), g = tramos.length > 1 ? serie(r, tramos, verTramo) : null; // una sola columna repetiría lo de arriba
    if (g) root.appendChild(g.nodo);
    if (r.mejores_clientes.length) root.appendChild(mejores(ctx, r));
    return g ? g.graficas : [];
  }

  function portada(r, nada) {
    var n = r.utilidad_neta, verbo = r.en_curso ? (n < 0 ? ' va perdiendo' : ' ha ganado') : (n < 0 ? ' perdió' : ' ganó');
    var exportar = h('div', { class: 'rs-exportar' }, P.btnExportar('resumen_negocio', function () { return hojas(r); }));
    if (nada) return h('section', { class: 'card rs-portada', 'data-portada': '1' }, h('h2', { class: 'rs-frase' }, r.futuro ? 'Estas fechas todavía no llegan' : cuando(r) + ' no hay ventas, abonos ni gastos'), exportar);
    return h('section', { class: 'card rs-portada', 'data-portada': '1' },
      h('h2', { class: 'rs-frase' }, cuando(r) + verbo),
      h('div', { class: 'rs-grande' + (n < 0 ? ' negativo' : ''), 'data-neta': n }, U.cop(Math.abs(n))),
      r.sin_costo.pagado_cop ? h('p', { class: 'rs-comp rs-sin' }, 'Sin contar lo que ganó en ' + plata(r.sin_costo.pagado_cop) + ' que le pagaron de facturas sin costo.') : null,
      comparacion(r),
      h('p', { class: 'nota' }, 'Es su ganancia neta: la ganancia de lo que ya le pagaron, menos los gastos del negocio.'), exportar);
  }

  /** "No se sabe cuánto ganó en 3 facturas porque les falta el costo: son $ X de lo que vendió y $ Y de lo que le pagaron…" */
  function sinCostoTxt(x) {
    var partes = [x.vendido_cop ? plata(x.vendido_cop) + ' de lo que vendió' : '', x.pagado_cop ? plata(x.pagado_cop) + ' de lo que le pagaron' : ''].filter(Boolean).join(' y ');
    return 'No se sabe cuánto ganó en ' + cuantos(x.facturas, 'factura porque le falta', 'facturas porque les falta') + ' el costo: son ' + partes + ' en estas fechas. Esa ganancia no está sumada aquí.';
  }
  /** Para poner junto a una ganancia que no está completa: "sin contar 2 facturas sin costo"; '' si están todas. */
  function sinContar(n) { return n ? 'sin contar ' + cuantos(n, 'factura', 'facturas') + ' sin costo' : ''; }
  function avisos(ctx, r) {
    var v = r.ventas, x = r.sin_costo, g = r.gastos, l = [], aMedios = irA(ctx, 'finanzas', 'medios', { saldos: 1 });
    function item(texto, boton, fn) { l.push(h('div', { class: 'rs-aviso' }, h('span', null, texto), fn ? h('button', { type: 'button', class: 'btn rs-btn', onClick: fn }, boton) : null)); }
    if (r.aviso) item(r.aviso, 'Poner los saldos iniciales', r.fecha_saldos_iniciales ? null : aMedios);
    if (x.facturas) item(sinCostoTxt(x), x.facturas === 1 ? 'Ver cuál' : 'Ver cuáles', function () { verFacturasSinCosto(ctx, x.lista, x.facturas); });
    if (v.sin_fecha) item(cuantos(v.sin_fecha, 'factura no tiene fecha', 'facturas no tienen fecha') + ' y no ' + (v.sin_fecha === 1 ? 'entra' : 'entran') + ' en ningún periodo.', v.sin_fecha === 1 ? 'Ver cuál' : 'Ver cuáles', function () { verFacturasSinFecha(ctx, v.facturas_sin_fecha, v.sin_fecha); });
    if (g.sin_fecha) item(cuantos(g.sin_fecha, 'gasto', 'gastos') + ' por ' + plata(g.sin_fecha_cop) + (g.sin_fecha === 1 ? ' no tiene fecha y no entra' : ' no tienen fecha y no entran') + ' en ningún periodo.', 'Revisar los gastos', irA(ctx, 'finanzas', 'gastos', { revisar: 1 }));
    if (v.costo_estimado) item('La ganancia de ' + cuantos(v.costo_estimado, 'factura', 'facturas') + ' puede cambiar un poco: falta pagar en USDT parte del pedido de esos equipos.');
    var urge = !r.fecha_saldos_iniciales || x.facturas || v.sin_fecha || g.sin_fecha;
    return l.length ? h('section', { class: 'aviso ' + (urge ? 'adv' : 'info') + ' rs-avisos', 'aria-label': 'Para tener en cuenta' }, l) : null;
  }

  /** Cifra grande con su explicación. fn: a dónde lleva al tocarla, o null si esa pantalla no existe. faltan: cuántas facturas sin costo no están en esa ganancia. */
  function cifra(id, titulo, valor, fn, nota, faltan) {
    return h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'card rs-cifra' + (fn ? ' rs-toca' : ''), 'data-cifra': id, onClick: fn },
      h('span', { class: 'rs-cifra-cab' }, h('b', { class: 'rs-cifra-t' }, titulo), h('span', { class: 'rs-cifra-v' + (valor < 0 ? ' negativo' : '') }, U.cop(valor))), h('span', { class: 'nota' }, nota, faltan ? h('b', null, ' ' + mayus(sinContar(faltan)) + '.') : null));
  }

  /** Renglones con barra: cada uno en proporción al mayor. */
  function barra(valor, mayor, color) { return h('i', { class: 'rs-barra', 'aria-hidden': 'true' }, h('i', { style: 'width:' + (valor > 0 && mayor > 0 ? Math.max(1, Math.round(valor / mayor * 100)) : 0) + '%;background:var(' + color + ')' })); }

  function recaudo(ctx, r, fechas) {
    var l = r.recaudo.por_medio, mayor = l.length ? l[0].monto_cop : 0, devuelto = r.recaudo.devuelto_cop || 0;
    var sec = h('section', { class: 'card pila', 'data-seccion': 'recaudo' }, h('div', { class: 'rs-tit' }, h('h2', null, 'Recaudo'), h('b', { class: r.recaudo.total_cop < 0 ? 'negativo' : null }, U.cop(r.recaudo.total_cop))),
      h('p', { class: 'nota' }, 'Lo que pagaron los clientes y entró a sus cuentas en estas fechas' + (devuelto ? ', menos lo que se les devolvió.' : '.')));
    var previo = r.recaudo.previo_cop ? h('p', { class: 'nota' }, 'Aparte hay ' + plata(r.recaudo.previo_cop) + ' que los clientes habían pagado antes: cuentan en la ganancia, pero no entraron a las cuentas en estas fechas.') : null;
    if (!l.length && !devuelto) { sec.appendChild(h('p', { class: 'vacio' }, 'No entraron abonos ni ventas de contado.')); if (previo) sec.appendChild(previo); return sec; }
    sec.appendChild(h('div', { class: 'rs-lista' }, l.map(function (m) {
      var fn = irA(ctx, 'finanzas', 'bancos', Object.assign({ c: m.cuenta_id }, fechas));
      return h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'rs-item rs-medio', 'data-medio': m.medio, onClick: fn },
        h('span', { class: 'rs-item-t' }, h('span', { class: 'rs-par' }, h('b', null, m.medio), h('b', { class: 'rs-num' }, U.cop(m.monto_cop))), h('small', null, cuantos(m.n, 'pago', 'pagos') + (m.moneda === 'USDT' ? ' · ' + UI.usdt(m.monto_moneda) : '')), barra(m.monto_cop, mayor, '--rs-recaudo')));
    })));
    if (devuelto) sec.appendChild(renglon('Menos lo devuelto a clientes', -devuelto, { id: 'devuelto', nota: 'Plata que tenían a favor: no es un gasto ni baja la ganancia' }));
    var mas = enlace('Ver los abonos', irA(ctx, 'cartera', 'abonos', fechas));
    if (mas) sec.appendChild(h('div', null, mas));
    if (previo) sec.appendChild(previo);
    return sec;
  }

  /** De la ganancia realizada a lo que queda, renglón por renglón: la suma da exacta. */
  function cuenta(ctx, r, fechas) {
    var g = r.gastos;
    function clase(id, texto) {
      var cats = g.por_categoria.filter(function (c) { return c.clase === id; });
      function params(extra) { return Object.assign({ clase: id }, fechas, extra || {}); }
      var det = cats.map(function (c) { return renglon(c.nombre, c.valor, { nota: cuantos(c.n, 'gasto', 'gastos'), ir: c.categoria_id ? irA(ctx, 'finanzas', 'gastos', params({ categoria: c.categoria_id })) : null }); });
      var mas = enlace('Ver estos gastos', irA(ctx, 'finanzas', 'gastos', params()));
      if (cats.length && mas) det.push(h('div', null, mas));
      return renglon(texto, -g[id], { id: 'g-' + id, det: det, resta: true });
    }
    return h('section', { class: 'card pila', 'data-seccion': 'cuenta' }, h('h2', { style: 'margin:0' }, 'De lo que ganó a lo que le queda'),
      h('div', { class: 'rs-cuenta' },
        renglon('Ganancia realizada', r.utilidad_realizada, { id: 'realizada' }),
        clase('operativo', 'Menos gastos operativos'),
        clase('financiero', 'Menos gastos financieros'),
        renglon('Ganancia neta', r.utilidad_neta, { id: 'neta', clase: 'rs-total' }),
        clase('personal_socio', 'Menos gastos personales y del socio'),
        clase('inversion_local', 'Menos inversión en el local'),
        renglon('Le queda', r.queda, { id: 'queda', clase: 'rs-total rs-final', nota: r.queda < 0 ? 'Gastó más de lo que ganó' : '' })),
      h('p', { class: 'nota' }, 'Los pagos de deudas y los abonos a capital de préstamos no son gasto: no están en esta cuenta. Un gasto que quedó por pagar cuenta desde su fecha, aunque todavía no lo haya pagado.'));
  }

  function asiEsta(ctx, r) {
    var y = r.hoy, tenga = [];
    var cuentas = y.cuentas.map(function (c) { return renglon(c.nombre, c.saldo_cop, { nota: [c.moneda === 'USDT' ? UI.usdt(c.saldo) + ' a ' + U.cop(y.tasa) : '', c.activa ? '' : 'Ya no se usa, pero tiene saldo'].filter(Boolean).join(' · '), ir: irA(ctx, 'finanzas', 'bancos', { c: c.cuenta_id }) }); });
    if (y.sin_costo_unidades) tenga.push(cuantos(y.sin_costo_unidades, 'equipo no tiene', 'equipos no tienen') + ' costo cargado: el inventario vale más de lo que dice aquí.');
    if (y.en_camino_unidades) tenga.push('Vienen en camino ' + cuantos(y.en_camino_unidades, 'equipo', 'equipos') + ' por ' + plata(y.en_camino_cop) + '. No están sumados en lo que tiene. Lo que ya pagó de ellos salió de sus cuentas y lo que falta por pagar está en lo que debe.');
    return h('section', { class: 'card pila', 'data-seccion': 'hoy' }, h('h2', { style: 'margin:0' }, 'Así está el negocio hoy'),
      h('p', { class: 'nota' }, 'Al ' + U.fecha(y.fecha) + ', sin importar el periodo que elija arriba.'),
      h('div', { class: 'rs-tres rs-hoy' },
        h('div', { class: 'rs-cuenta' }, h('h3', null, 'Lo que tiene'),
          renglon('Caja y bancos', y.caja_cop, { id: 'caja', det: cuentas }),
          renglon('Por cobrar a clientes', y.cartera_cop, { id: 'cartera', ir: irA(ctx, 'cartera', 'porcobrar') }),
          renglon('En consignación', y.consignacion_cop, { id: 'consignacion', nota: cuantos(y.consignacion_unidades, 'equipo', 'equipos') + ', a lo que costaron', ir: irA(ctx, 'cartera', 'consignacion') }),
          renglon('Inventario', y.inventario_cop, { id: 'inventario', nota: cuantos(y.inventario_unidades, 'equipo', 'equipos') + ', a lo que costaron', ir: irA(ctx, 'inventario', 'general') }),
          y.pagado_de_mas_cop ? renglon('Pagado de más a proveedores', y.pagado_de_mas_cop, { id: 'demas', nota: 'Se lo deben: úselo en otra deuda o anote si se lo devolvieron', ir: irA(ctx, 'compras', 'porpagar') }) : null,
          renglon('Total que tiene', y.tiene_cop, { id: 'tiene', clase: 'rs-total' })),
        h('div', { class: 'rs-cuenta' }, h('h3', null, 'Lo que debe'),
          renglon('Cuentas por pagar', y.por_pagar_cop, { id: 'porpagar', nota: y.por_pagar_cuentas ? cuantos(y.por_pagar_cuentas, 'cuenta', 'cuentas') + ', a la tasa de hoy' : '', ir: irA(ctx, 'compras', 'porpagar') }),
          renglon('Préstamos', y.deuda_cop, { id: 'deuda', nota: y.deuda_interes_cop ? 'Sin contar ' + plata(y.deuda_interes_cop) + ' de intereses por pagar' : '', ir: irA(ctx, 'finanzas', 'plan') }),
          renglon('Saldos a favor de clientes', y.a_favor_cop, { id: 'afavor', nota: y.a_favor_cop ? 'Pagaron de más o por adelantado' : '', ir: irA(ctx, 'ventas', 'clientes') }),
          y.anticipos_consignacion_cop ? renglon('Abonado de equipos en consignación', y.anticipos_consignacion_cop, { id: 'anticipos', nota: 'Se descuenta al facturarlos. Si los devuelven, queda a favor del cliente', ir: irA(ctx, 'cartera', 'consignacion') }) : null,
          renglon('Total que debe', y.debe_cop, { id: 'debe', clase: 'rs-total' })),
        h('div', { class: 'rs-patrimonio', 'data-id': 'patrimonio' }, h('h3', null, 'Patrimonio'), h('div', { class: 'rs-cifra-v' + (y.patrimonio_cop < 0 ? ' negativo' : '') }, U.cop(y.patrimonio_cop)),
          h('p', { class: 'nota' }, 'Lo que tiene menos lo que debe. Los equipos cuentan por lo que costaron, no por el precio de venta.'),
          tenga.map(function (t) { return h('p', { class: 'nota rs-tenga' }, t); }))),
      Inicio.siVende(y.si_vende));
  }

  /** Gráficas y tabla por días, semanas, meses o años. Tocar una fila lleva a esas fechas. */
  function serie(r, tramos, verTramo) {
    var largo = Math.max.apply(null, tramos.map(function (t) { return dias(t.desde, t.hasta); })), filas = tramos.filter(function (t) { return !t.futuro; });
    var paso = largo === 1 ? ['Día a día', 'Día'] : largo <= 7 ? ['Semana a semana', 'Semana'] : largo <= 31 ? ['Mes a mes', 'Mes'] : ['Año a año', 'Año'];
    var gr = [
      grafica({ id: 'ventas', titulo: 'Ventas y recaudo', datos: tramos, series: [{ k: 'ventas_cop', nombre: 'Ventas', color: '--rs-ventas' }, { k: 'recaudo_cop', nombre: 'Recaudo', color: '--rs-recaudo' }] }),
      grafica({ id: 'ganancia', titulo: 'Ganancia y gastos', datos: tramos, series: [{ k: 'utilidad_realizada', nombre: 'Ganancia realizada', color: '--rs-ganancia' }, { k: 'gastos_cop', nombre: 'Gastos', color: '--rs-gastos' }] })
    ];
    function col(t, k) { return { t: t, n: true, v: function (x) { return U.cop(x[k]); } }; }
    var tabla = P.tabla([{ t: paso[1], prin: true, v: function (x) { return mayus(tramoTxt(x)); } }, col('Ventas', 'ventas_cop'), col('Recaudo', 'recaudo_cop'), col('Ganancia realizada', 'utilidad_realizada'), col('Gastos', 'gastos_cop')], filas, {
      clic: function (x) { verTramo({ tipo: UI.tipoRango(x.desde, x.hasta), desde: x.desde, hasta: x.hasta }); },
      pie: ['Total', U.cop(r.ventas.total_cop), U.cop(r.recaudo.total_cop), U.cop(r.utilidad_realizada), U.cop(r.gastos.total_cop)]
    });
    return {
      graficas: gr,
      nodo: h('section', { class: 'card pila', 'data-seccion': 'serie' }, h('h2', { style: 'margin:0' }, paso[0]), h('p', { class: 'nota' }, 'Toque una columna para ver sus valores. En los gastos están todos: del negocio, personales e inversión.'),
        h('div', { class: 'rs-graficas' }, gr[0].nodo, gr[1].nodo),
        h('details', { class: 'rs-det rs-numeros', 'data-id': 'numeros' }, h('summary', { class: 'rs-renglon' }, h('span', { class: 'rs-l' }, 'Ver los números')), h('div', { class: 'rs-sub' }, h('p', { class: 'nota' }, 'Toque una fila para ver el resumen de esas fechas.'), tabla)))
    };
  }

  /** ctx.mejores guarda el orden, lo que se busca y cuántos se ven: al ponerse al día la pantalla siguen igual. */
  function mejores(ctx, r) {
    var todo = ctx.mejores = ctx.mejores || { por: 'total_cop', listas: {} };
    var seg = UI.segmento('Ordenar por', [{ id: 'total_cop', texto: 'Por ventas' }, { id: 'utilidad', texto: 'Por ganancia' }], { valor: todo.por, alCambiar: function (v) { todo.por = v; Object.keys(todo.listas).forEach(function (id) { todo.listas[id].desdeCero(); }); } });
    function lista(id, titulo, datos, nombre, detalle, ir) {
      var zona = h('div'), est = todo.listas[id] = todo.listas[id] || { n: 0, desdeCero: function () { est.n = 0; est.pintar(); }, busca: UI.buscador('Buscar ' + (id === 'clientes' ? 'cliente' : 'equipo') + '…', function () { est.desdeCero(); }) };
      est.pintar = function () {
        var por = todo.por, q = est.busca.valor();
        // Lo que no tiene ganancia conocida va al final, no como si fuera cero.
        var orden = datos.slice().sort(function (a, b) { return (b[por] === null ? -Infinity : b[por]) - (a[por] === null ? -Infinity : a[por]) || b.total_cop - a.total_cop; });
        var mayor = orden.length ? orden[0][por] || 0 : 0, l = orden.filter(function (x) { return UI.norm(x[nombre]).indexOf(UI.norm(q)) >= 0; });
        U.vaciar(zona).appendChild(l.length ? tandas(l, function (x) {
          var fn = ir ? ir(x) : null, v = x[por];
          return h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'rs-item rs-medio', 'data-nombre': x[nombre], onClick: fn },
            h('span', { class: 'rs-item-t' }, h('span', { class: 'rs-par' }, h('b', null, x[nombre]), h('b', { class: 'rs-num' + (v < 0 ? ' negativo' : '') }, v === null ? 'Sin costo' : U.cop(v))),
              h('small', null, detalle(x) + (por === 'utilidad' && v !== null && x.sin_costo ? ' · ' + x.sin_costo + ' sin costo' : '')), barra(v, mayor, por === 'utilidad' ? '--rs-ganancia' : '--rs-ventas')));
        }, q ? TANDA : PRIMEROS, est) : h('p', { class: 'vacio' }, 'Nada coincide.'));
      };
      est.pintar();
      return h('div', { class: 'pila', 'data-mejores': id }, h('h3', null, titulo), datos.length > 10 || est.busca.valor() ? est.busca.nodo : null, zona);
    }
    return h('section', { class: 'card pila', 'data-seccion': 'mejores' }, h('div', { class: 'tit-exportar' }, h('h2', null, 'Quién le compra más y qué se vende más'), seg.nodo), h('div', { class: 'rs-dos' },
      lista('clientes', 'Clientes', r.mejores_clientes, 'cliente', function (x) { return cuantos(x.facturas, 'factura', 'facturas') + (x.equipos ? ' · ' + cuantos(x.equipos, 'equipo', 'equipos') : ''); }, function (x) { return irA(ctx, 'ventas', 'clientes', { t: x.cliente_id }); }),
      r.mejores_productos.length ? lista('productos', 'Equipos', r.mejores_productos, 'producto', function (x) { return cuantos(x.unidades, 'unidad', 'unidades'); }) : h('div', { class: 'pila' }, h('h3', null, 'Equipos'), h('p', { class: 'vacio' }, 'Las facturas de estas fechas no tienen equipos registrados.'))));
  }

  /** Libro de Excel con todo el resumen, en números para poder sumar. */
  function hojas(r) {
    var v = r.ventas, g = r.gastos, a = r.anterior, y = r.hoy, x = r.sin_costo;
    var out = [{
      nombre: 'Resumen', encabezados: ['Concepto', 'Este periodo', a.comparable ? 'Periodo anterior' + (a.parcial ? ' (a la misma altura)' : '') : 'Periodo anterior (antes de los saldos iniciales)'],
      filas: [
        ['Desde', r.desde_real, a.desde], ['Hasta', r.hasta, a.hasta], ['Facturas', v.facturas, a.facturas], ['Equipos vendidos', v.equipos, a.equipos], ['Ventas', v.total_cop, a.ventas_cop], ['De contado', v.contado_cop, ''], ['A crédito', v.credito_cop, ''],
        ['Ganancia facturada', r.utilidad_facturada, a.utilidad_facturada], ['Recaudo', r.recaudo.total_cop, a.recaudo_cop], ['Ganancia realizada', r.utilidad_realizada, a.utilidad_realizada], ['Menos gastos operativos', -g.operativo, ''], ['Menos gastos financieros', -g.financiero, ''],
        ['Ganancia neta', r.utilidad_neta, a.utilidad_neta], ['Menos gastos personales y del socio', -g.personal_socio, ''], ['Menos inversión en el local', -g.inversion_local, ''], ['Lo que queda', r.queda, a.queda], ['Total de gastos', g.total_cop, a.gastos_cop],
        ['Facturas sin costo completo (su ganancia no está sumada)', x.facturas, ''], ['Lo que vendió en esas facturas', x.vendido_cop, ''], ['Lo que le pagaron de esas facturas', x.pagado_cop, ''],
        ['Pagado antes por los clientes (cuenta en la ganancia, no en este recaudo)', r.recaudo.previo_cop, ''], ['Devuelto a los clientes (ya está restado en el recaudo)', r.recaudo.devuelto_cop || 0, ''],
        ['Facturas sin fecha (no entran en ningún periodo)', v.sin_fecha, ''], ['Gastos sin fecha (no entran en ningún periodo)', g.sin_fecha, ''], ['Valor de esos gastos', g.sin_fecha_cop, ''],
        ['Equipos comprados que llegaron', r.compras.equipos, ''], ['Costo de esos equipos', r.compras.cop, ''], ['Costo de esos equipos en USDT', r.compras.usdt, '']
      ].concat(r.aviso ? [[r.aviso, '', '']] : [])
    }];
    out.push({ nombre: 'Recaudo', encabezados: ['Medio de pago', 'Moneda', 'Pagos', 'Valor en su moneda', 'Valor en pesos'], filas: r.recaudo.por_medio.map(function (m) { return [m.medio, m.moneda, m.n, m.monto_moneda, m.monto_cop]; }).concat(r.recaudo.devuelto_cop ? [['Menos lo devuelto a clientes', '', r.recaudo.devoluciones, '', -r.recaudo.devuelto_cop]] : []) });
    out.push({ nombre: 'Gastos', encabezados: ['Clase', 'Categoría', 'Gastos', 'Valor'], filas: g.por_categoria.map(function (c) { return [c.clase_nombre, c.nombre, c.n, c.valor]; }) });
    out.push({ nombre: 'Por fechas', encabezados: ['Desde', 'Hasta', 'Ventas', 'Recaudo', 'Ganancia realizada', 'Gastos'], filas: r.serie.filter(function (t) { return !t.futuro && !t.antes; }).map(function (t) { return [t.desde, t.hasta, t.ventas_cop, t.recaudo_cop, t.utilidad_realizada, t.gastos_cop]; }) });
    out.push({ nombre: 'Negocio hoy', encabezados: ['Concepto', 'Valor', 'Saldo en USDT'], filas: y.cuentas.map(function (c) { return [c.nombre, c.saldo_cop, c.moneda === 'USDT' ? c.saldo : '']; }).concat([
      ['Por cobrar a clientes', y.cartera_cop, ''], ['En consignación (al costo)', y.consignacion_cop, ''], ['Inventario (al costo)', y.inventario_cop, ''], ['Pagado de más a proveedores', y.pagado_de_mas_cop, ''], ['Menos cuentas por pagar', -y.por_pagar_cop, ''], ['Menos préstamos', -y.deuda_cop, ''], ['Menos saldos a favor de clientes', -y.a_favor_cop, ''], ['Menos lo abonado de equipos en consignación', -y.anticipos_consignacion_cop, ''],
      ['Patrimonio', y.patrimonio_cop, ''], ['Mercancía en camino (no sumada)', y.en_camino_cop, ''], ['Intereses por pagar de préstamos (no restados)', y.deuda_interes_cop, '']]) });
    out.push({ nombre: 'Clientes', encabezados: ['Cliente', 'Facturas', 'Equipos', 'Ventas', 'Ganancia conocida', 'Facturas sin costo'], filas: r.mejores_clientes.map(function (c) { return [c.cliente, c.facturas, c.equipos, c.total_cop, c.utilidad === null ? '' : c.utilidad, c.sin_costo]; }) });
    out.push({ nombre: 'Equipos', encabezados: ['Equipo', 'Unidades', 'Ventas', 'Ganancia conocida', 'Unidades sin costo'], filas: r.mejores_productos.map(function (p) { return [p.producto, p.unidades, p.total_cop, p.utilidad === null ? '' : p.utilidad, p.sin_costo]; }) });
    return out;
  }

  // ---------- INICIO ----------
  var ICONOS = {
    venta: ['M6 8h12l1 12H5L6 8z', 'M9 8a3 3 0 0 1 6 0'], abono: ['M3 6h18v12H3z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M6.5 12h.01', 'M17.5 12h.01'], recibir: ['M4 14v6h16v-6', 'M12 3v11', 'M8 10l4 4 4-4'],
    trasladar: ['M4 8h15', 'M15 4l4 4-4 4', 'M20 16H5', 'M9 12l-4 4 4 4'], entregar: ['M4 3h8v18H4z', 'M7.5 18h1', 'M15 12h6', 'M18 9l3 3-3 3'], gasto: ['M5 3h14v18l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2L5 21z', 'M9 8h6', 'M9 12h6']
  };
  function icono(id) {
    var s = svg('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    ICONOS[id].forEach(function (d) { s.appendChild(svg('path', { d: d })); });
    return s;
  }
  /** Botones grandes con lo de todos los días. No dependen del servidor: salen apenas se abre la app. */
  function accesos(ctx) {
    var color = {};
    Menu.menuPara(ctx.admin).forEach(function (s) { color[s.id] = s.color; });
    var l = [
      { id: 'venta', texto: 'Nueva venta', sec: 'ventas', fn: irA(ctx, 'ventas', 'nueva') },
      { id: 'abono', texto: 'Registrar abono', sec: 'cartera', fn: function () { Abonos.nuevo(ctx, { alGuardar: function () { ctx.recargar(); }, alCambiar: function () { ctx.recargar(); } }); } },
      { id: 'recibir', texto: 'Recibir equipos', sec: 'compras', fn: irA(ctx, 'compras', 'recepcion') },
      { id: 'trasladar', texto: 'Trasladar', sec: 'inventario', fn: irA(ctx, 'inventario', 'trasladar') },
      { id: 'entregar', texto: 'Entregar en consignación', sec: 'cartera', fn: irA(ctx, 'cartera', 'consignacion', { tab: 'entregar' }) },
      { id: 'gasto', texto: 'Registrar gasto', sec: 'finanzas', fn: ctx.admin ? function () { Gastos.nuevo(ctx, { alGuardar: function () { ctx.recargar(); } }); } : null }
    ];
    return h('nav', { class: 'rs-accesos', 'aria-label': 'Lo de todos los días' }, l.filter(function (a) { return a.fn; }).map(function (a) {
      return h('button', { type: 'button', class: 'rs-acceso' + (a.id === 'venta' ? ' rs-acceso-pri' : ''), 'data-acceso': a.id, style: '--rs-color:' + color[a.sec], onClick: a.fn }, h('span', { class: 'rs-icono' }, icono(a.id)), h('span', null, a.texto));
    }));
  }

  /** Ventas y ganancia de hoy y del mes (administrador). */
  function negocio(ctx, n) {
    var mes = mayus(mesTxt(n.mes.desde));
    function fila(texto, k, nota) { return { texto: texto, nota: nota, hoy: n.hoy[k], mes: n.mes[k] }; }
    function val(x, k) { return h('span', { class: x[k] < 0 ? 'negativo' : null }, U.cop(x[k])); }
    var filas = [
      { texto: 'Ventas', hoy: n.hoy.ventas_cop, mes: n.mes.ventas_cop, hoyN: cuantos(n.hoy.facturas, 'factura', 'facturas'), mesN: cuantos(n.mes.facturas, 'factura', 'facturas') },
      Object.assign(fila('Ganancia facturada', 'utilidad_facturada', 'De lo que vendió'), { hoyN: sinContar(n.hoy.sin_costo), mesN: sinContar(n.mes.sin_costo) }), fila('Recaudo', 'recaudo_cop', n.hoy.devuelto_cop || n.mes.devuelto_cop ? 'Lo pagado, menos lo devuelto' : 'Lo que le pagaron'),
      Object.assign(fila('Ganancia realizada', 'utilidad_realizada', 'De lo que ya le pagaron'), { hoyN: sinContar(n.hoy.pagadas_sin_costo), mesN: sinContar(n.mes.pagadas_sin_costo) })
    ];
    return h('section', { class: 'card tabla rs-negocio', 'data-seccion': 'negocio' }, h('div', { class: 'tit-exportar' }, h('h2', null, 'Cómo va el negocio'), enlace('Ver el resumen', irA(ctx, 'finanzas', 'resumen'))),
      P.tabla([
        { t: '', prin: true, v: function (x) { return h('span', null, x.texto, x.nota ? h('small', null, x.nota) : null); } },
        { t: 'Hoy', n: true, v: function (x) { return h('span', null, val(x, 'hoy'), x.hoyN ? h('small', null, x.hoyN) : null); } },
        { t: mes, n: true, v: function (x) { return h('span', null, val(x, 'mes'), x.mesN ? h('small', null, x.mesN) : null); } }
      ], filas, { compacta: true }));
  }

  function indicador(ctx, k) {
    var v = k.valor, fn = k.ruta ? irA(ctx, k.ruta.sec, k.ruta.op, k.ruta.params) : null;
    if (typeof v === 'number') v = (k.tipo || k.formato) === 'cop' ? (Math.abs(v) >= 1e6 ? U.millones(v) : U.cop(v)) : U.entero(v);
    return h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'kpi' + (fn ? ' rs-kpi' : ''), 'data-kpi': k.label, onClick: fn }, h('span', { class: 'l' }, k.label), h('span', { class: 'v' }, v), k.nota ? h('span', { class: 'n' }, k.nota) : null);
  }

  /** Lo que hace una alerta al tocarla: abrir su lista, ir a la tarjeta de esta misma pantalla o a la pantalla donde se resuelve. null = solo informa. */
  function resolver(ctx, a, root) {
    if (a.equipos) return function () { verEquiposSinCosto(ctx, a.equipos, a.total); };
    if (a.facturas) return function () { verFacturasSinFecha(ctx, a.facturas, a.total); };
    if (a.soportes) return function () { verSoportes(ctx, mayus(a.texto.replace(/^\d+ /, '')), a.soportes, a.total); };
    if (a.ancla) return function () { var t = root.querySelector('[data-seccion="' + a.ancla + '"]'); if (t) { t.scrollIntoView({ block: 'center' }); var b = t.querySelector('[data-tasa="manual"]'); if (b) b.focus(); } };
    return a.ruta ? irA(ctx, a.ruta.sec, a.ruta.op, a.ruta.params) : null;
  }
  function alerta(ctx, a, root) {
    var fn = resolver(ctx, a, root);
    return h(fn ? 'button' : 'div', { type: fn ? 'button' : null, class: 'rs-item rs-alerta', 'data-nivel': a.nivel, onClick: fn },
      U.sem(P.semDe(a.nivel), a.nivel === 'rojo' ? '● Rojo' : a.nivel === 'amarillo' ? '● Amarillo' : '● Info'), h('span', { class: 'rs-item-t' }, a.texto), fn ? h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›') : null);
  }

  S.inicio = function (ctx) {
    var root = U.vaciar(ctx.root), cont = h('div', { class: 'rs' }, h('div', { class: 'card vacio' }, 'Cargando…')), turno = 0;
    var enAlertas = ctx.params.foco === 'alertas' || !!(ctx.opDef && ctx.opDef.foco === 'alertas');
    ctx.releer = refrescar;
    var aqui = Object.assign({}, ctx, { recargar: refrescar }); // después de guardar algo se refresca en su sitio, sin brincar al comienzo
    root.appendChild(Inicio.buscador(aqui));
    root.appendChild(accesos(aqui));
    root.appendChild(cont);
    return pedir().then(function () {
      var alertas = enAlertas && cont.querySelector('#alertas');
      if (alertas) { alertas.scrollIntoView({ block: 'start' }); alertas.focus({ preventScroll: true }); }
    });

    function refrescar() { cont.classList.add('rs-viejo'); return pedir(); }
    /** Siempre fresco, sin la memoria de UI.leer: es donde se mira qué falta por hacer. */
    function pedir() {
      var n = ++turno;
      return API.llamar('getInicio').then(function (d) {
        if (n !== turno) return; // ya se pidió otra vez
        cont.classList.remove('rs-viejo');
        pintarInicio(aqui, U.vaciar(cont), d, enAlertas);
      }, function (e) {
        if (n !== turno) return;
        cont.classList.remove('rs-viejo');
        U.vaciar(cont).appendChild(h('div', { class: 'card pila' }, U.aviso('error', e.message || 'Ocurrió un error.'), h('div', null, h('button', { type: 'button', class: 'btn', onClick: refrescar }, 'Intentar de nuevo'))));
      });
    }
  };

  function pintarInicio(ctx, cont, d, todas) {
    var al = d.alertas || [], tasa = d.tasa ? P.tarjetaTasa(ctx, d.tasa) : null, puesta = null, est = ctx.verAlertas = ctx.verAlertas || { n: 0, puesta: false }; // lo que pidió ver completo no se vuelve a encoger al ponerse al día
    if (Inicio.hayPuesta(d.puesta)) { // lo que falta por completar se dice una sola vez: en su tarjeta, o en las alertas si la escondió
      al = al.filter(function (a) { return !d.puesta.faltan.some(function (x) { return x.id === a.pendiente; }); });
      puesta = Inicio.puesta(d.puesta, function (x) { return resolver(ctx, x, cont); }, function () { pintarInicio(ctx, U.vaciar(cont), d, todas); return cont; }, est);
    }
    var alertas = h('section', { class: 'card', id: 'alertas', tabindex: '-1' }, h('h2', null, 'Alertas de hoy' + (al.length ? ' (' + al.length + ')' : '')),
      al.length ? tandas(al, function (a) { return alerta(ctx, a, cont); }, todas ? TANDA : 6, est) : h('p', { class: 'nota' }, 'Sin alertas.' + (d.puesta && d.puesta.faltan.length ? '' : ' Todo al día.')));
    // Primero lo que hay que hacer hoy; después, cómo va el negocio.
    cont.appendChild(h('div', { class: 'fila' }, alertas, puesta, d.negocio ? negocio(ctx, d.negocio) : tasa));
    cont.appendChild(h('div', { class: 'kpis rs-kpis' }, (d.kpis || []).filter(function (k) { return !(d.tasa && /^Tasa USDT/.test(k.label)); }).map(function (k) { return indicador(ctx, k); })));
    var pb = d.porBodega || [], cols = [{ t: 'Ubicación', v: function (b) { return b.nombre; }, prin: true }, { t: 'Unidades', v: function (b) { return U.entero(b.unidades); }, n: true }], pie = ['Total', U.entero(pb.reduce(function (s, b) { return s + U.num(b.unidades); }, 0))];
    if (ctx.admin) { cols.push({ t: 'Costo', v: function (b) { return h('span', { class: 'rs-ubi' }, b.costo || !b.sin_costo ? U.cop(b.costo) : 'Sin costo', b.costo && b.sin_costo ? h('small', null, U.entero(b.sin_costo) + ' sin costo') : null); }, n: true }); pie.push(U.cop(pb.reduce(function (s, b) { return s + U.num(b.costo); }, 0))); }
    cont.appendChild(h('div', { class: 'fila' }, d.negocio ? tasa : null, h('section', { class: 'card tabla' }, h('h2', null, 'Inventario por ubicación'),
      P.tabla(cols, pb, { compacta: true, clic: function (b) { ctx.ir('inventario', 'bodega', { b: b.bodega_id }); }, pie: pie }), h('p', { class: 'nota' }, 'Toque una ubicación para ver sus equipos.'))));
  }
})();
