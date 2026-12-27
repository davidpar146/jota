/* JOTA · préstamos y plan de capital. Solo del administrador: el menú no la muestra a otro rol y el servidor tampoco le responde.
 * El plan se calcula aquí, mes a mes, con la misma regla del servidor (prestamosEscribirPlan_ en Prestamos.gs):
 * cada cambio se ve al instante y lo que se guarda da los mismos números. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui;
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var MESES_MAX = 240;      // lo más largo que acepta el servidor: 20 años
  var POR_TANDA = 50;
  var TOLERANCIA = 1000;    // la misma del servidor: diferencias de redondeo no son un atraso
  var borradores = {};      // cambios del plan sin guardar, por préstamo: no se pierden si mira otra pantalla
  var vista = { id: '', tab: 'plan', archivados: false };

  // ---------- meses y textos ----------
  function masMeses(m, n) {
    var p = m.split('-'), t = +p[0] * 12 + +p[1] - 1 + n;
    return Math.floor(t / 12) + '-' + ('0' + (t % 12 + 1)).slice(-2);
  }
  function entreMeses(a, b) { var x = a.split('-'), y = b.split('-'); return (y[0] - x[0]) * 12 + (y[1] - x[1]); }
  function mesTxt(m) { var p = m.split('-'); return MESES[p[1] - 1] + '-' + p[0]; }
  function nMeses(n) { return n + (n === 1 ? ' mes' : ' meses'); }
  /** Tasa en porcentaje, con sus tres decimales (UI.pct deja dos): si no, 2,875 % se leería 2,88 % y no daría el interés que se muestra. */
  function pctTxt(p) { return (p.tasa_mensual * 100).toLocaleString('es-CO', { maximumFractionDigits: 3 }) + ' %'; }
  function anteriorTxt(t) { return pctTxt(t) + ' hasta el ' + U.fecha(t.hasta); }
  function tasaTxt(n) { return '$ ' + Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 }); }
  /** Texto en el que un valor o una fecha nunca se parten en dos renglones ("$" arriba y el número abajo). */
  function frase(texto) {
    return String(texto).split(/(−?\$ [\d.]+|(?:\d{1,2}-)?[a-z]{3}-\d{4})/).map(function (x, i) { return i % 2 ? h('span', { class: 'plan-junto' }, x) : x; });
  }
  function nota(texto) { return h('small', { class: 'plan-nota' }, frase(texto)); }
  /** Pregunta arriba y sus opciones abajo (también en el computador, donde cabrían pegadas en el mismo renglón). */
  function preguntar(texto, opciones, o) {
    var s = UI.segmento(texto, opciones, Object.assign({ conEtiqueta: true }, o));
    s.nodo.classList.add('plan-pregunta');
    return s;
  }
  function boton(texto, id, clic, clase) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-accion': id, onClick: clic }, texto); }

  // ---------- cálculo del plan ----------
  /** Lo pagado en un mes o en un día (lo que diga el comienzo de la fecha). campo: 'capital' o 'interes'. */
  function pagadoEn(p, cuando, campo) { return p.pagos.reduce(function (s, x) { return s + (x.fecha.indexOf(cuando) === 0 ? x[campo] : 0); }, 0); }

  /** Abonos del plan guardado desde el mes en curso: uno por mes y sin huecos. */
  function abonosGuardados(p, mes) {
    var out = [];
    p.plan.forEach(function (f) {
      var i = entreMeses(mes, f.periodo);
      if (i < 0 || i >= MESES_MAX) return;
      while (out.length < i) out.push(0);
      out[i] = f.abono_capital;
    });
    return out;
  }

  /**
   * Corre el plan desde el mes en curso. abonos: pesos por mes. Parte de lo que se debía al empezar el mes (lo de hoy más lo ya abonado),
   * este mes no puede ser menos de lo que ya se abonó y nunca se abona más de lo que se debe.
   * → {filas:[{mes, viene, abono, interes, saldo}], queda, intereses, meses, fin}
   */
  function simular(p, mes, abonos) {
    var ya = pagadoEn(p, mes, 'capital'), saldo = p.saldo_capital + ya, r = { filas: [], intereses: 0, meses: 0, fin: '' };
    abonos.forEach(function (a, i) {
      var viene = saldo, interes = Math.round(viene * p.tasa_mensual), abono = Math.min(Math.max(a || 0, i ? 0 : ya), viene);
      saldo = viene - abono;
      r.filas.push({ mes: masMeses(mes, i), viene: viene, abono: abono, interes: interes, saldo: saldo });
      if (!viene) return;
      r.intereses += interes; r.meses++;
      if (!saldo) r.fin = masMeses(mes, i);
    });
    r.queda = saldo;
    return r;
  }
  /** Los abonos que de verdad se harían (sin los meses que sobran después de terminar). */
  function efectivos(r) { return r.filas.filter(function (f) { return f.viene > 0; }).map(function (f) { return f.abono; }); }

  /** El mismo valor cada mes desde la posición i hasta terminar. conInteres: ese valor ya incluye el interés del mes. */
  function igualCadaMes(p, mes, abonos, i, valor, conInteres) {
    var out = abonos.slice(0, i);
    while (out.length < i) out.push(0);
    for (var saldo = simular(p, mes, out).queda; saldo > 0; saldo = simular(p, mes, out).queda) {
      var interes = Math.round(saldo * p.tasa_mensual), a = conInteres ? valor - interes : valor;
      UI.falta(a <= 0, 'Con ' + U.cop(valor) + ' no alcanza ni para el interés del mes (' + U.cop(interes) + '). Suba el valor.');
      UI.falta(out.length >= MESES_MAX, 'Con ' + U.cop(valor) + ' al mes se demoraría más de 20 años. Suba el valor.');
      out.push(a);
    }
    return out;
  }
  /** Cuánto abonar cada mes para terminar en n meses: hacia arriba a $10.000 (menos si el préstamo es pequeño). El último mes es lo que falte. */
  function cuotaPara(saldo, n) {
    var paso = [10000, 1000, 100].filter(function (x) { return Math.ceil(saldo / n / x) * x * (n - 1) < saldo; })[0] || 1;
    return Math.ceil(saldo / n / paso) * paso;
  }

  /** Qué cambia frente al plan guardado, en palabras → {texto, clase}. */
  function comparar(nuevo, antes) {
    if (nuevo.queda && antes.queda) {
      var d = antes.queda - nuevo.queda;
      return !d ? { texto: '' } : { clase: d > 0 ? 'positivo' : 'negativo', texto: 'Al final quedarían ' + U.cop(Math.abs(d)) + (d > 0 ? ' menos' : ' más') + ' que con el plan guardado.' };
    }
    if (antes.queda) return { clase: 'positivo', texto: 'El plan guardado dejaba ' + U.cop(antes.queda) + ' sin pagar. Con este se termina.' };
    if (nuevo.queda) return { clase: 'negativo', texto: 'El plan guardado sí termina, en ' + mesTxt(antes.fin) + '.' };
    var m = antes.meses - nuevo.meses, i = antes.intereses - nuevo.intereses;
    var plata = U.cop(Math.abs(i)) + (i > 0 ? '' : ' más') + ' de intereses', frente = ' frente al plan guardado.';
    if (m >= 0 && i >= 0) return { clase: 'positivo', texto: !m && !i ? '' : (m ? 'Se ahorra ' + nMeses(m) : 'Termina el mismo mes y se ahorra ' + plata) + (m && i ? ' y ' + plata : '') + frente };
    if (m <= 0 && i <= 0) return { clase: 'negativo', texto: (m ? 'Se demora ' + nMeses(-m) + ' más' : 'Termina el mismo mes') + (i ? ' y paga ' + plata : '') + frente };
    return { clase: '', texto: (m > 0 ? 'Termina ' + nMeses(m) + ' antes, pero paga ' : 'Se demora ' + nMeses(-m) + ' más, pero se ahorra ') + plata + frente };
  }

  // ---------- gráfica del saldo ----------
  function svg(tag, attrs, texto) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (texto) e.textContent = texto;
    return e;
  }
  /** Valores redondos del eje: de 0 al primero que cubra el máximo, en 5 pasos o menos. */
  function marcasEje(max) {
    var base = Math.pow(10, Math.floor(Math.log(max / 3) / Math.LN10)), out = [0];
    var paso = [1, 2, 2.5, 5, 10].map(function (x) { return x * base; }).filter(function (x) { return max / x <= 5; })[0];
    while (out[out.length - 1] < max) out.push(out.length * paso);
    return out;
  }
  function ejeTxt(v, max) { return !v ? '$ 0' : '$ ' + (v / (max >= 2e6 ? 1e6 : 1e3)).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + (max >= 2e6 ? ' M' : ' mil'); }

  /** Saldo al terminar cada mes: el real en azul y el del plan en gris punteado, como meta. Los mismos valores están en la tabla de abajo. */
  function grafica(p, mes) {
    var plan = p.plan, ALTO = 250, DER = 16, ARR = 26, ABA = 28;
    // El primer punto es el arranque. Si el dinero entró ese mismo mes, antes no se debía nada: arranca desde lo que prestaron.
    var arranque = plan[0].saldo + plan[0].abono_capital, puntos = [{ mes: '', plan: arranque, real: p.saldo_antes_plan || arranque }]
      .concat(plan.map(function (f) { return { mes: f.periodo, plan: f.saldo, real: f.real_saldo }; }));
    var reales = puntos.filter(function (x) { return x.real !== null; }).length, fin = puntos.length - 1;
    var ejes = marcasEje(Math.max.apply(null, puntos.map(function (x) { return Math.max(x.plan, x.real || 0); })) || 1), tope = ejes[ejes.length - 1];
    var IZQ = 9 + 7 * Math.max.apply(null, ejes.map(function (v) { return ejeTxt(v, tope).length; })); // lo que ocupe el valor más largo del eje: "$ 1.000 M" no se corta
    var resumen = 'Gráfica del saldo mes a mes. Hoy se deben ' + U.cop(p.saldo_capital) + '. El plan va de ' + U.cop(puntos[0].plan) + ' a ' + U.cop(puntos[fin].plan) + ' en ' + mesTxt(puntos[fin].mes) + '.';
    var caja = h('div', { class: 'plan-lienzo', tabindex: '0', role: 'img', 'aria-label': resumen + ' Los valores están en la tabla de abajo.' });
    var tip = h('div', { class: 'plan-tip', hidden: true, 'aria-live': 'polite' }), ancho = 0, foco = -1, marca = null;
    function px(i) { return IZQ + i * (ancho - IZQ - DER) / fin; }
    function py(v) { return ALTO - ABA - v / tope * (ALTO - ARR - ABA); }
    function camino(campo, hasta) { return puntos.slice(0, hasta).map(function (x, i) { return (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(x[campo]).toFixed(1); }).join(''); }

    function dibujar() {
      var w = Math.floor(caja.clientWidth);
      if (!w || w === ancho) return;
      ancho = w;
      var g = svg('svg', { width: w, height: ALTO, viewBox: '0 0 ' + w + ' ' + ALTO, 'aria-hidden': 'true' });
      ejes.forEach(function (v) {
        g.appendChild(svg('line', { x1: IZQ, x2: w - DER, y1: py(v), y2: py(v), class: v ? 'plan-red' : 'plan-base' }));
        g.appendChild(svg('text', { x: IZQ - 8, y: py(v) + 4, 'text-anchor': 'end' }, ejeTxt(v, tope)));
      });
      // Meses del eje: el primero, el último y los que quepan en medio sin tocarse (cada rótulo mide unos 60 px).
      var cada = Math.ceil(fin / Math.max(1, Math.floor((px(fin) - px(0)) / 98)));
      puntos.forEach(function (x, i) {
        if (i && i !== fin && (i % cada || px(fin) - px(i) < 98)) return;
        g.appendChild(svg('text', { x: px(i), y: ALTO - 8, 'text-anchor': i === fin ? 'end' : i ? 'middle' : 'start' }, i ? mesTxt(x.mes) : 'Inicio'));
      });
      g.appendChild(svg('path', { d: camino('plan', fin + 1), class: 'plan-l-meta' }));
      g.appendChild(svg('path', { d: camino('real', reales), class: 'plan-l-real' }));
      marca = svg('g', {});
      g.appendChild(marca);
      if (reales) {
        var u = reales - 1, x = px(u), y = py(puntos[u].real), derecha = w - x > 120;
        g.appendChild(svg('circle', { cx: x, cy: y, r: 5, class: 'plan-p-real' }));
        g.appendChild(svg('text', { x: derecha ? x + 10 : x, y: puntos[u].real >= puntos[u].plan || y > ALTO - ABA - 24 ? y - 11 : y + 20, 'text-anchor': derecha ? 'start' : 'end', class: 'plan-rotulo' },
          (puntos[u].mes === mes ? 'Hoy ' : '') + (puntos[u].real >= 1e6 ? U.millones : U.cop)(puntos[u].real)));
      }
      var viejo = caja.querySelector('svg');
      if (viejo) caja.replaceChild(g, viejo); else caja.insertBefore(g, tip);
      if (foco >= 0) mostrar(foco);
    }
    function mostrar(i) {
      foco = Math.max(0, Math.min(fin, i));
      if (!marca) return; // todavía no se ha dibujado: al dibujar se muestra el mes que tenga el foco
      var x = puntos[foco], cx = px(foco);
      U.vaciar(marca).appendChild(svg('line', { x1: cx, x2: cx, y1: ARR - 8, y2: ALTO - ABA, class: 'plan-guia' }));
      marca.appendChild(svg('circle', { cx: cx, cy: py(x.plan), r: 4, class: 'plan-p-meta' }));
      if (x.real !== null) marca.appendChild(svg('circle', { cx: cx, cy: py(x.real), r: 5, class: 'plan-p-real' }));
      U.vaciar(tip).appendChild(h('div', { class: 'plan-tip-mes' }, !x.mes ? 'Al empezar el plan' : x.mes === mes ? 'Hoy, ' + mesTxt(x.mes) : 'Al terminar ' + mesTxt(x.mes)));
      if (x.real !== null) tip.appendChild(h('div', null, h('i', { class: 'plan-llave real' }), h('b', null, U.cop(x.real)), ' real'));
      tip.appendChild(h('div', null, h('i', { class: 'plan-llave meta' }), h('b', null, U.cop(x.plan)), ' plan'));
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(ancho - tip.offsetWidth, cx > ancho / 2 ? cx - tip.offsetWidth - 12 : cx + 12)) + 'px';
    }
    function ocultar() { foco = -1; tip.hidden = true; if (marca) U.vaciar(marca); }
    function alPunto(ev) { mostrar(Math.round((ev.clientX - caja.getBoundingClientRect().left - IZQ) / ((ancho - IZQ - DER) / fin))); }
    caja.addEventListener('pointermove', alPunto);
    caja.addEventListener('pointerdown', alPunto);
    caja.addEventListener('pointerleave', ocultar);
    caja.addEventListener('focus', function () { if (foco < 0) mostrar(Math.max(reales - 1, 0)); });
    caja.addEventListener('blur', ocultar);
    caja.addEventListener('keydown', function (ev) {
      var paso = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
      if (paso) { ev.preventDefault(); mostrar(foco + paso); } else if (ev.key === 'Escape') ocultar();
    });
    caja.appendChild(tip);
    // Se dibuja al ancho real de la pantalla (así el texto no se encoge en el celular) y otra vez si cambia, por ejemplo al girarlo.
    if (window.ResizeObserver) new ResizeObserver(dibujar).observe(caja); else requestAnimationFrame(dibujar);
    return h('div', { class: 'plan-grafica' },
      h('div', { class: 'plan-leyenda' }, h('span', null, h('i', { class: 'plan-llave real' }), 'Saldo real'), h('span', null, h('i', { class: 'plan-llave meta' }), 'Saldo del plan')), caja);
  }

  // ---------- pantalla ----------
  Pantallas.S.plan = function (ctx) {
    P.cargando(ctx.root);
    if (ctx.params.prestamo) vista.id = ctx.params.prestamo;
    if (ctx.params.ver) vista.tab = ctx.params.ver;
    return UI.leer('getPrestamos').then(function (d) { armar(ctx, d.prestamos.slice(), d.mes_actual, d.hoy); }, function (e) { P.fallo(ctx, e); });
  };

  function armar(ctx, lista, mes, hoy) {
    var pestanas = null, titulo = h('h2', { class: 'plan-de' }), pago = ctx.params.pago;
    var elegido = null, alDia = null; // el préstamo que se está viendo; alDia(p): corrige su pestaña sin rehacer lo que está armando ahí → true si alcanzó con eso

    ctx.releer = function () {
      return UI.leer('getPrestamos').then(function (d) {
        var igual = d.mes_actual === mes;
        lista = d.prestamos.slice(); mes = d.mes_actual; hoy = d.hoy;
        if (!verPago()) pintar(igual);
      });
    };
    /** Un movimiento de Bancos o un gasto de intereses llega con el pago, no con el préstamo. Si no estaba en lo de antes, se abre cuando llega lo de ahora. */
    function verPago() {
      var suyo = pago && lista.filter(function (p) { return p.pagos.concat(p.entradas).some(function (x) { return x.id === pago; }); })[0];
      if (!suyo) return false;
      pago = ''; vista.id = suyo.id; vista.tab = 'pagos';
      pintar();
      pestanas.nodo.querySelector('tr.marcada').scrollIntoView({ block: 'center' }); // puede estar varias pantallas más abajo
      return true;
    }

    /** enSuSitio: solo se rehace lo de arriba, y la pestaña abierta se corrige. */
    function pintar(enSuSitio) {
      lista.sort(function (a, b) { return (b.activo - a.activo) || b.saldo_capital - a.saldo_capital || (a.id < b.id ? -1 : 1); });
      var activos = lista.filter(function (p) { return p.activo; }), archivados = lista.filter(function (p) { return !p.activo; });
      var antes = enSuSitio ? elegido : null;
      var sel = lista.filter(function (p) { return p.id === vista.id; })[0] || activos.filter(function (p) { return antes && p.id === antes.id; })[0] || activos[0] || null;
      function suma(campo) { return U.cop(activos.reduce(function (s, p) { return s + (p[campo] || 0); }, 0)); }
      var raiz = h('div', { class: 'pila plan', style: 'gap:16px' });
      raiz.appendChild(h('div', { class: 'tit-exportar' }, h('h2', null, 'Préstamos'), h('div', { class: 'acciones' },
        lista.length ? P.btnExportar('Prestamos', exportar) : null, boton('Nuevo préstamo', 'nuevo', function () { formPrestamo(null); }, 'btn-peq' + (lista.length ? '' : ' btn-pri')))));
      if (activos.length > 1) {
        raiz.appendChild(h('div', { class: 'kpis' }, P.kpi('Se debe en total', suma('saldo_capital'), activos.length + ' préstamos'),
          P.kpi('Interés de este mes', suma('interes_mes')), P.kpi('Intereses pendientes', suma('interes_pendiente'), 'hasta hoy')));
      }
      if (!activos.length) {
        raiz.appendChild(h('div', { class: 'card vacio' }, lista.length ? 'No hay préstamos activos.'
          : 'Todavía no hay préstamos. Toque Nuevo préstamo para anotar el dinero que le prestaron: aquí verá cuánto interés se paga cada mes y cuándo se termina.'));
      } else {
        raiz.appendChild(h('div', { class: 'plan-lista' }, activos.map(function (p) { return tarjeta(p, activos.length > 1, p === sel); })));
      }
      if (archivados.length) raiz.appendChild(zonaArchivados(archivados));
      elegido = sel;
      if (sel && antes && sel.id === antes.id && sel.activo === antes.activo && alDia && alDia(sel)) {
        var vieja = ctx.root.firstChild, det = vieja.lastChild;
        while (vieja.firstChild !== det) vieja.removeChild(vieja.firstChild);
        while (raiz.firstChild) vieja.insertBefore(raiz.firstChild, det);
      } else {
        if (sel) raiz.appendChild(detalle(sel));
        U.vaciar(ctx.root).appendChild(raiz);
      }
      if (!sel) return;
      titulo.textContent = sel.nombre + (sel.activo ? '' : ' (archivado)');
      titulo.classList.toggle('oculto', activos.length < 2 && sel.activo);
      var nPagos = sel.pagos.length + sel.entradas.length;
      pestanas.nodo.querySelector('[data-tab="pagos"]').textContent = 'Pagos' + (nPagos ? ' (' + nPagos + ')' : '');
    }

    /** La respuesta de cada guardado ya trae el préstamo al día: se muestra sin volver a consultar. siguiente: [texto, función]. */
    function recibir(p, mensaje, siguiente) {
      lista = lista.filter(function (x) { return x.id !== p.id; }).concat([p]);
      vista.id = p.activo ? p.id : '';
      pintar();
      ctx.avisar('ok', h('div', { class: 'plan-falta' }, h('span', null, frase(mensaje)), siguiente ? boton(siguiente[0], 'siguiente', siguiente[1]) : null));
    }
    function verPestana(id) {
      vista.tab = id;
      if (pestanas) { pestanas.ver(id); pestanas.nodo.scrollIntoView({ block: 'start' }); }
    }

    // ---------- tarjeta de cada préstamo ----------
    function tarjeta(p, varios, elegido) {
      var enCero = !p.saldo_capital && !p.interes_pendiente, pagado = enCero && p.capital > 0, vacio = enCero && !pagado, sinFecha = !p.fecha_inicio && p.saldo_capital > 0 && p.tasa_mensual > 0;
      var tasa0 = p.tasas_antes[p.tasas_antes.length - 1], esteMes = pagadoEn(p, mes, 'interes');
      var parte = p.capital ? Math.round(p.capital_pagado / p.capital * 100) : 0;
      function dato(valor, texto, extra) { return h('span', null, valor, nota(texto), extra); }
      var pendiente = p.interes_pendiente === null ? dato('Falta la fecha', 'para saber cuánto se debe')
        : p.interes_adelantado ? dato('Al día', 'pagó ' + U.cop(p.interes_adelantado) + ' por adelantado')
          : dato(U.cop(p.interes_pendiente), !p.interes_mes ? (p.interes_pendiente ? 'es lo único que falta' : 'no se debe nada') : p.proximo_corte ? 'próximo corte: ' + U.fecha(p.proximo_corte) : 'sin contar lo que falta por la fecha');
      var termina = !p.saldo_capital ? (p.capital ? dato('Ya se pagó', 'el capital completo') : dato('Sin deuda', 'no hay dinero registrado')) : p.fin_estimado ? dato(mesTxt(p.fin_estimado), 'si se cumple el plan')
        : p.saldo_fin_plan === null ? dato('Sin plan', 'ármelo en Plan mes a mes') : dato('El plan no alcanza', 'faltarían ' + U.cop(p.saldo_fin_plan));
      return h('section', { class: 'card plan-prestamo' + (varios && elegido ? ' elegido' : ''), 'data-prestamo': p.id },
        h('div', { class: 'plan-cab' }, h('div', null, h('h2', null, p.nombre),
          h('p', { class: 'nota' }, [p.acreedor ? 'Se le debe a ' + p.acreedor : '', pctTxt(p) + ' mensual' + (tasa0 ? ' (' + anteriorTxt(tasa0) + ')' : ''), p.fecha_inicio ? 'intereses contados desde el ' + U.fecha(p.fecha_inicio) : ''].filter(Boolean).join(' · '))),
        pagado ? U.sem('verde', 'Pagado') : null),
        h('div', { class: 'plan-cifras' },
          h('div', { class: 'plan-grande' }, h('span', { class: 'l' }, 'Interés de este mes'), h('b', { class: 'v' }, U.cop(p.interes_mes)),
            nota((!p.tasa_mensual ? 'no cobra interés' : p.saldo_capital ? pctTxt(p) + ' de ' + U.cop(p.saldo_capital) : 'ya no se causan intereses') + (esteMes ? ' · este mes ya pagó ' + U.cop(esteMes) : ''))),
          UI.datos([['Se debe hoy', dato(U.cop(p.saldo_capital), 'de capital')], ['Intereses pendientes', pendiente],
            ['Capital ya pagado', dato(U.cop(p.capital_pagado), 'de ' + U.cop(p.capital) + ' (' + parte + ' %)', h('span', { class: 'plan-medidor', 'aria-hidden': 'true' }, h('i', { style: 'width:' + parte + '%' })))],
            ['Se termina de pagar', termina]])),
        sinFecha ? h('div', { class: 'aviso info plan-falta' }, h('span', null, 'Para saber cuánto interés se debe hasta hoy falta un dato: desde qué fecha se cuentan los intereses.'),
          boton('Poner la fecha', 'fecha', function () { formFecha(p); })) : null,
        vacio ? h('div', { class: 'aviso info' }, 'Este préstamo está en cero: no hay dinero registrado. Anote cuánto le prestaron o, si no se va a usar, archívelo.') : null,
        p.nota ? h('p', { class: 'nota' }, p.nota) : null,
        h('div', { class: 'plan-botones' },
          vacio ? boton('Anotar el dinero', 'mas', function () { formEntrada(p); }, 'btn-pri')
            : pagado ? boton('Archivar', 'archivar', function () { formArchivar(p); }, 'btn-pri') : boton('Registrar pago', 'pagar', function () { formPago(p); }, 'btn-pri'),
          boton('Ajustar datos', 'ajustar', function () { formPrestamo(p); }),
          vacio ? boton('Archivar', 'archivar', function () { formArchivar(p); }) : boton('Me prestaron más', 'mas', function () { formEntrada(p); }),
          varios && !elegido ? boton('Ver el plan', 'ver', function () { vista.id = p.id; pintar(); verPestana(vista.tab); }) : null));
    }

    function zonaArchivados(l) {
      var caja = h('div', { class: 'pila' });
      function ver() {
        U.vaciar(caja).appendChild(h('div', null, boton((vista.archivados ? 'Ocultar archivados' : 'Ver archivados') + ' (' + l.length + ')', 'archivados', function () { vista.archivados = !vista.archivados; ver(); }, 'btn-peq')));
        if (!vista.archivados) return;
        caja.appendChild(h('div', { class: 'card tabla' }, P.tabla([
          { t: 'Préstamo', v: function (p) { return p.nombre; }, prin: true },
          { t: 'Se le debía a', v: function (p) { return p.acreedor; } },
          { t: 'Valor', v: function (p) { return U.cop(p.capital); }, n: true },
          { t: 'Quedó debiendo', v: function (p) { return U.cop(p.saldo_capital); }, n: true },
          { t: '', cls: 'plan-c-boton', v: function (p) {
            return UI.acciones([{ texto: 'Ver pagos', id: 'ver-archivado', clic: function () { vista.id = p.id; vista.tab = 'pagos'; pintar(); verPestana('pagos'); } },
              { texto: 'Volver a activar', id: 'activar', clic: function () { formActivar(p); } }]);
          } }
        ], l)));
      }
      ver();
      return caja;
    }

    function detalle(p) {
      var tabs = [
        { id: 'real', texto: 'Cómo vamos', pintar: function (c) { alDia = pintarReal(c, elegido); } },
        { id: 'pagos', texto: 'Pagos', pintar: function (c) { alDia = pintarPagos(c, elegido); } }
      ];
      if (p.activo) tabs.unshift({ id: 'plan', texto: 'Plan mes a mes', pintar: function (c) { alDia = pintarPlan(c, elegido); } });
      pestanas = UI.pestanas(tabs, { actual: vista.tab, alCambiar: function (id) { vista.tab = id; } });
      return h('div', { class: 'pila', 'data-detalle': p.id }, titulo, pestanas.nodo);
    }

    // ---------- pestaña: plan mes a mes ----------
    function pintarPlan(cont, p) {
      if (!p.saldo_capital) { cont.appendChild(h('div', { class: 'card vacio' }, (p.capital ? 'El capital de este préstamo ya se pagó' : 'Este préstamo no tiene dinero registrado') + ': no hay nada que planear.')); return null; }
      var guardados, antes, ya, clave, b = borradores[p.id];
      function leer(x) { p = x; guardados = abonosGuardados(p, mes); antes = guardados.length ? simular(p, mes, guardados) : null; ya = pagadoEn(p, mes, 'capital'); clave = mes + JSON.stringify(guardados); }
      leer(p);
      if (!b || b.clave !== clave) b = borradores[p.id] = { clave: clave, abonos: guardados.slice(), otro: false }; // otro: el guardado cambió mientras armaba este
      var sim = null, filas = [], limite = POR_TANDA, cierrePintado = '';

      // --- atajos ---
      var opciones = [];
      for (var i = 0; i < Math.max(60, b.abonos.length); i++) opciones.push({ id: String(i), texto: mesTxt(masMeses(mes, i)) });
      var cada = UI.campoDinero('¿Cuánto cada mes?', { alCambiar: verPista }), plazo = UI.campoDinero('¿En cuántos meses?', { prefijo: '', sufijo: 'meses', alCambiar: verPista });
      var incluye = preguntar('Ese valor es', [{ id: 'capital', texto: 'Solo capital' }, { id: 'total', texto: 'Con el interés' }], { alCambiar: verPista });
      var extra = UI.campoDinero('Abono extra', { alCambiar: verPista }), enMes = UI.campoLista('¿En qué mes?', opciones, { alCambiar: verPista });
      var desde = UI.campoLista('Desde', opciones, { alCambiar: verPista });
      var pista = h('p', { class: 'nota plan-pista', role: 'status' }), campos = h('div', { class: 'pila' });
      /** Cada atajo: sus campos y la lista de abonos que resulta. Si falta algo, corta con un mensaje. */
      var ATAJOS = {
        igual: { campos: [cada, desde], debajo: incluye, boton: 'Aplicar al plan', vacio: function () { return !cada.valor(); }, falta: 'Escriba cuánto va a abonar cada mes.',
          abonos: function () { return igualCadaMes(p, mes, b.abonos, +desde.valor(), cada.valor(), incluye.valor() === 'total'); } },
        meses: { campos: [plazo, desde], boton: 'Aplicar al plan', vacio: function () { return !plazo.valor(); }, falta: 'Escriba en cuántos meses quiere terminar.',
          abonos: function () {
            var n = plazo.valor(), i = +desde.valor(), previos = b.abonos.slice(0, i);
            while (previos.length < i) previos.push(0);
            UI.falta(i + n > MESES_MAX, 'El plan puede durar hasta 20 años.');
            var debe = simular(p, mes, previos).queda;
            UI.falta(!debe, 'El plan ya termina antes de ' + mesTxt(masMeses(mes, i)) + '.');
            return previos.concat(Array.apply(null, Array(n)).map(function () { return cuotaPara(debe, n); }));
          } },
        extra: { campos: [extra, enMes], boton: 'Sumar al plan', vacio: function () { return !extra.valor(); }, falta: 'Escriba cuánto es el abono extra.',
          abonos: function () {
            var l = b.abonos.slice(), i = +enMes.valor();
            while (l.length <= i) l.push(0);
            var f = simular(p, mes, l).filas[i];
            UI.falta(!f.viene, 'El plan ya termina antes de ' + mesTxt(f.mes) + '.');
            l[i] = f.abono + extra.valor();
            return l;
          } }
      };
      var atajo = ATAJOS.igual, aplicar = boton('', 'aplicar', function () {
        try { UI.falta(atajo.vacio(), atajo.falta); b.abonos = atajo.abonos(); } catch (e) { decir(e.message, true); return; }
        if (atajo === ATAJOS.extra) extra.poner(null); // que otro toque no lo sume dos veces
        limite = POR_TANDA;
        pintarFilas();
        decir('Listo. Revise los meses y toque Guardar plan.');
      });
      function decir(texto, mal) { U.vaciar(pista).appendChild(h('span', null, frase(texto))); pista.classList.toggle('negativo', !!mal); }
      function verPista() {
        if (atajo.vacio()) { decir(''); return; }
        try {
          var l = atajo.abonos(), s = simular(p, mes, l), cuota = atajo === ATAJOS.meses ? 'Son ' + U.cop(l[l.length - 1]) + ' de capital cada mes. ' : '';
          decir(cuota + (s.queda ? 'Todavía quedarían debiendo ' + U.cop(s.queda) + '.' : 'Terminaría en ' + mesTxt(s.fin) + ' y pagaría ' + U.cop(s.intereses) + ' de intereses.'));
        } catch (e) { decir(e.message, true); }
      }
      function elegirAtajo(id) {
        atajo = ATAJOS[id];
        U.vaciar(campos).appendChild(h('div', { class: 'campos' }, atajo.campos.map(function (c) { return c.nodo; })));
        if (atajo.debajo) campos.appendChild(atajo.debajo.nodo);
        aplicar.textContent = atajo.boton;
        verPista();
      }
      var modo = UI.segmento('Forma de armar el plan', [{ id: 'igual', texto: 'Igual cada mes' }, { id: 'meses', texto: 'Terminar en…' }, { id: 'extra', texto: 'Abono extra' }], { alCambiar: elegirAtajo });

      // --- meses ---
      var zona = h('div', { class: 'plan-meses' }), cierre = h('div', { class: 'plan-cierre' });
      function pintarFilas() {
        U.vaciar(zona);
        filas = b.abonos.slice(0, limite).map(function (a, i) {
          var m = masMeses(mes, i), f = { mes: m, interes: h('span'), total: h('span'), saldo: h('span') };
          f.campo = UI.campoDinero('', { valor: a, etiquetaAria: 'Abono a capital de ' + mesTxt(m), alCambiar: function (n) { b.abonos[i] = n || 0; calcular(); } });
          f.campo.input.addEventListener('blur', calcular);
          f.campo.input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && filas[i + 1]) { e.preventDefault(); filas[i + 1].campo.input.focus(); } });
          return f;
        });
        if (!filas.length) {
          zona.appendChild(h('div', { class: 'vacio' }, p.plan.length ? 'El plan que había ya se terminó y todavía se debe capital. Arme uno nuevo con los botones de esta pantalla.'
            : 'Todavía no hay plan para este préstamo. Diga cuánto quiere abonar cada mes o en cuántos meses quiere terminar.'));
        } else {
          var t = P.tabla([
            { t: 'Mes', v: function (f) { return [mesTxt(f.mes), f.mes === mes ? nota('este mes') : null]; }, prin: true },
            { t: 'Abono a capital', v: function (f) { return f.campo.nodo; }, cls: 'plan-c-abono' },
            { t: 'Interés', v: function (f) { return f.interes; }, n: true, cls: 'plan-c-interes' },
            { t: 'Total del mes', v: function (f) { return f.total; }, n: true, cls: 'plan-c-total' },
            { t: 'Queda debiendo', v: function (f) { return f.saldo; }, n: true, cls: 'plan-c-saldo' }
          ], filas);
          Array.prototype.forEach.call(t.querySelectorAll('tbody tr'), function (tr, i) { filas[i].tr = tr; });
          zona.appendChild(t);
        }
        calcular();
      }
      function calcular() {
        sim = simular(p, mes, b.abonos);
        filas.forEach(function (f, i) {
          var s = sim.filas[i], quiere = b.abonos[i] || 0, escribiendo = document.activeElement === f.campo.input;
          f.tr.classList.toggle('oculto', !s.viene); // el préstamo se termina antes: ese mes ya no hace falta
          if (!escribiendo) f.campo.poner(s.abono);
          f.campo.nota(!i && ya && quiere <= ya ? 'Este mes ya se abonaron ' + U.cop(ya) : escribiendo && quiere > s.viene ? 'Con ' + U.cop(s.viene) + ' se termina' : '');
          f.interes.textContent = U.cop(s.interes); f.total.textContent = U.cop(s.interes + s.abono); f.saldo.textContent = U.cop(s.saldo);
        });
        pintarCierre();
        pintarBarra();
      }
      function pintarCierre() {
        // Solo si cambió: al salir de un campo se vuelve a calcular, y rehacer estos botones en ese momento se comería el toque que los estaba oprimiendo.
        var estado = [sim.queda, sim.meses, b.abonos.length, limite].join();
        if (estado === cierrePintado) return;
        cierrePintado = estado;
        U.vaciar(cierre);
        var ultimo = b.abonos.length - 1, cambiar = function (f) { return function () { f(); limite = Math.max(limite, b.abonos.length); pintarFilas(); }; };
        if (sim.meses > limite) cierre.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (sim.meses - limite) + ')', 'ver-mas', function () { limite += POR_TANDA; pintarFilas(); }, 'btn-peq')));
        if (!sim.queda || ultimo < 0) return;
        cierre.appendChild(h('div', { class: 'aviso adv plan-falta' }, h('span', null, frase('Con estos abonos, al terminar ' + mesTxt(sim.filas[ultimo].mes) + ' todavía se deben ' + U.cop(sim.queda) + '.')),
          h('div', { class: 'acciones' },
            b.abonos.length < MESES_MAX ? boton('Agregar un mes', 'agregar-mes', cambiar(function () { b.abonos.push(b.abonos.filter(Boolean).pop() || sim.queda); }), 'btn-peq') : null,
            boton('Sumarlo al último mes', 'sumar-ultimo', cambiar(function () { b.abonos[ultimo] = sim.filas[ultimo].abono + sim.queda; }), 'btn-peq'))));
      }

      // --- resultado y guardar ---
      var resultado = h('div', { class: 'plan-resultado', role: 'status' });
      var volver = boton('Volver al guardado', 'volver', function () { b.abonos = guardados.slice(); b.otro = false; pintarFilas(); decir(''); });
      var guardar = UI.botonGuardar('Guardar plan', {
        accion: 'guardarPlan',
        datos: function () {
          if (U.deAntes()) {
            ctx.releer().then(function () { guardar.yaLlego('Ya se ve el plan de ahora. Revíselo y toque Guardar plan.'); }, function () { /* no llegó: arriba lo dice */ });
            UI.falta(true, 'Espere un momento: todavía se ve el plan de antes.');
          }
          return { prestamo_id: p.id, filas: efectivos(sim).map(function (a, i) { return { periodo: masMeses(mes, i), abono_capital: a }; }) };
        },
        alGuardar: function (d) {
          delete borradores[p.id];
          recibir(d, 'Plan guardado. ' + (d.fin_estimado ? 'Si se cumple, ' + d.nombre + ' se termina de pagar en ' + mesTxt(d.fin_estimado) + '.' : 'Al terminar el plan todavía se deberían ' + U.cop(d.saldo_fin_plan) + '.'),
            ['Ver cómo vamos', function () { verPestana('real'); }]);
        }
      });
      guardar.setAttribute('data-accion', 'guardar-plan');
      var botones = h('div', { class: 'plan-botones' }, volver, guardar), barra = UI.barraTotal(resultado, botones, guardar.mensajes);
      function pintarBarra() {
        var hay = efectivos(sim), cambio = String(hay) !== String(antes ? efectivos(antes) : []), c = cambio && antes ? comparar(sim, antes) : { texto: '' };
        barra.classList.toggle('oculto', !hay.length);
        botones.classList.toggle('oculto', !cambio);
        volver.classList.toggle('oculto', !antes);
        U.vaciar(resultado).appendChild(h('div', { class: 'plan-res-tit' }, h('b', null, sim.queda ? 'No alcanza a terminar' : 'Termina en ' + mesTxt(sim.fin || mes)), cambio ? U.sem('amarillo', 'Sin guardar') : null));
        resultado.appendChild(h('span', null, frase(nMeses(sim.meses) + ' · ' + U.cop(sim.intereses) + ' de intereses')));
        if (c.texto) resultado.appendChild(h('span', { class: 'plan-ahorro ' + c.clase }, frase(c.texto)));
        if (cambio && b.otro) resultado.appendChild(h('span', { class: 'plan-ahorro negativo' }, 'En otro equipo guardaron un plan distinto: si guarda este, lo reemplaza.'));
      }

      cont.appendChild(h('div', { class: 'plan-dos' },
        h('section', { class: 'card pila plan-atajos' }, h('h2', null, 'Arme el plan'), h('p', { class: 'nota' }, 'Use un atajo o cambie el abono de cualquier mes en la lista. Nada se guarda hasta tocar Guardar plan.'),
          modo.nodo, campos, h('div', null, aplicar), pista),
        h('section', { class: 'card tabla' }, h('h2', null, 'Abonos de cada mes'), zona, cierre)));
      cont.appendChild(barra);
      elegirAtajo('igual');
      pintarFilas();
      return function (x) {
        if (!x.saldo_capital) return false;
        var armando = String(b.abonos) !== String(guardados);
        leer(x);
        if (b.clave !== clave) { b.clave = clave; if (armando) b.otro = true; else b.abonos = guardados.slice(); }
        if (filas.length && filas.length === Math.min(b.abonos.length, limite)) calcular(); else pintarFilas();
        if (!atajo.vacio()) verPista();
        return true;
      };
    }

    // ---------- pestaña: cómo vamos (plan contra real) ----------
    /** → [tono, texto]. El capital se compara con el plan; los intereses, con los meses que ya se completaron. */
    function comoVamos(p) {
      var c = delCapital(p), debe = p.interes_vencido > TOLERANCIA;
      return [debe ? 'adv' : c[0], c[1] + (debe ? ' Faltan por pagar ' + U.cop(p.interes_vencido) + ' de intereses de meses que ya se cumplieron.'
        : p.interes_vencido === null && p.saldo_capital && p.tasa_mensual ? ' De los intereses no se sabe: falta poner la fecha.' : '')];
    }
    function delCapital(p) {
      var f = p.plan.filter(function (x) { return x.periodo === mes; })[0], ultima = p.plan[p.plan.length - 1];
      if (!p.saldo_capital) return ['ok', p.capital ? 'El capital de este préstamo ya se pagó.' : 'Este préstamo no tiene dinero registrado.'];
      if (!f) return ultima.periodo < mes ? ['adv', 'El plan terminaba en ' + mesTxt(ultima.periodo) + ' y todavía se deben ' + U.cop(p.saldo_capital) + '. Arme un plan nuevo.'] : ['info', 'El plan empieza en ' + mesTxt(p.plan[0].periodo) + '.'];
      var falta = p.saldo_capital - f.saldo, deEsteMes = Math.max(f.abono_capital - f.real_capital, 0);
      if (Math.abs(falta) <= TOLERANCIA) return ['ok', 'Va al día con el capital: ya se debe lo que el plan dice para el final de este mes.'];
      if (falta < 0) return ['ok', 'Va adelante con el capital: se deben ' + U.cop(-falta) + ' menos de lo que dice el plan para el final de este mes.'];
      if (falta <= deEsteMes + TOLERANCIA) return ['info', 'Para cumplir el plan de este mes faltan ' + U.cop(falta) + ' de abono a capital.'];
      return ['adv', 'Va atrasado con el capital: para ponerse al día con el plan faltan ' + U.cop(falta) + (deEsteMes > TOLERANCIA ? ' (' + U.cop(deEsteMes) + ' son de este mes).' : '.')];
    }
    function estado(f) {
      if (f.estado === 'cumplido') return [U.sem('verde', 'Cumplido'), f.otro_mes ? nota('con pagos de otro mes') : null];
      if (f.estado === 'parcial') return U.sem('amarillo', 'Parcial');
      if (f.estado === 'atrasado') return U.sem('rojo', 'Atrasado');
      return f.periodo === mes ? U.sem('info', 'Por pagar') : U.sem('gris', 'Futuro');
    }
    function pintarReal(cont, p) {
      var masAntes = 0, masDespues = 0, zona = h('div', { class: 'card tabla' }); // los meses de más que pidió ver
      function par(real, plan, futuro) { return h('span', { class: 'plan-par' }, futuro ? U.cop(plan) : h('b', null, U.cop(real)), nota(futuro ? 'según el plan' : 'plan ' + U.cop(plan))); }
      function pintarTabla() {
        var esteMes = p.plan.filter(function (f) { return f.periodo <= mes; }).length, desde = Math.max(esteMes - 6 - masAntes, 0), hasta = Math.max(esteMes, Math.min(3, p.plan.length)) + masDespues;
        var futuras = p.plan.length - hasta;
        U.vaciar(zona).appendChild(h('h2', null, 'Plan contra lo real'));
        zona.appendChild(h('p', { class: 'nota' }, 'En negrilla lo que de verdad se pagó y se debe. Debajo, lo que decía el plan.'));
        if (desde) zona.appendChild(h('div', { class: 'mas' }, boton('Ver meses anteriores (' + desde + ')', 'ver-antes', function () { masAntes += POR_TANDA; pintarTabla(); }, 'btn-peq')));
        zona.appendChild(P.tabla([
          { t: 'Mes', v: function (f) { return mesTxt(f.periodo); }, prin: true },
          { t: 'Estado', v: function (f) { return h('span', { class: 'plan-par' }, estado(f)); } },
          { t: 'Abono a capital', v: function (f) { return par(f.real_capital, f.abono_capital, f.periodo > mes); }, n: true },
          { t: 'Interés', v: function (f) { return par(f.real_interes, f.interes, f.periodo > mes); }, n: true },
          { t: 'Queda debiendo', v: function (f) { return par(f.real_saldo, f.saldo, f.real_saldo === null); }, n: true }
        ], p.plan.slice(desde, hasta)));
        if (futuras > 0) zona.appendChild(h('div', { class: 'mas' }, boton('Ver los meses que faltan (' + futuras + ')', 'ver-futuros', function () { masDespues += POR_TANDA; pintarTabla(); }, 'btn-peq')));
      }
      function poner(x) {
        p = x; U.vaciar(cont);
        if (!p.plan.length) {
          cont.appendChild(h('div', { class: 'card vacio' }, 'Todavía no hay un plan con qué comparar. ', p.activo ? h('div', { class: 'mas' }, boton('Armar el plan', 'armar', function () { verPestana('plan'); })) : null));
          return true;
        }
        var c = comoVamos(p);
        pintarTabla();
        cont.appendChild(U.aviso(c[0], frase(c[1])));
        cont.appendChild(h('section', { class: 'card pila' }, h('h2', null, 'Lo que se debe, mes a mes'), grafica(p, mes)));
        cont.appendChild(zona);
        return true;
      }
      poner(p);
      return poner;
    }

    // ---------- pestaña: pagos ----------
    function pintarPagos(cont, p) {
      var movs, hayEntradas, buscado = ctx.params.pago || '', limite, zona = h('div'), anulados = false;
      function leer(x) {
        p = x; hayEntradas = p.entradas.length > 0;
        movs = p.pagos.map(function (x) { return Object.assign({ entro: 0 }, x); })
          .concat(p.entradas.map(function (x) { return Object.assign({ interes: 0, capital: 0, entro: x.monto }, x); }))
          .sort(function (a, b) { return a.fecha === b.fecha ? (a.id < b.id ? 1 : -1) : a.fecha < b.fecha ? 1 : -1; });
      }
      leer(p);
      limite = Math.max(POR_TANDA, movs.map(function (x) { return x.id; }).indexOf(buscado) + 1);
      function texto(x) { return UI.norm([U.fecha(x.fecha), x.entro ? 'entro dinero' : 'pago', x.cuenta, x.nota, x.interes, x.capital, x.entro, U.cop(x.interes), U.cop(x.capital), U.cop(x.entro), x.usdt ? UI.usdt(x.usdt) : ''].join(' ')); }
      var buscar = UI.buscador('Buscar por fecha, cuenta, valor o nota', function () { limite = POR_TANDA; ver(); }), cajaBuscar = h('div', { class: 'plan-buscar' }, buscar.nodo);
      function cols(conEntro, conBotones) {
        return [
          { t: 'Fecha', v: function (x) { return [U.fecha(x.fecha), x.entro ? nota('Entró dinero prestado') : null]; }, prin: true },
          { t: 'Interés', v: function (x) { return x.interes ? U.cop(x.interes) : ''; }, n: true },
          { t: 'Capital', v: function (x) { return x.capital ? U.cop(x.capital) : ''; }, n: true },
          { t: 'Total pagado', v: function (x) { return x.entro ? '' : h('b', null, U.cop(x.interes + x.capital)); }, n: true },
          conEntro ? { t: 'Entró', v: function (x) { return x.entro ? h('b', null, U.cop(x.entro)) : ''; }, n: true } : null,
          { t: 'Cuenta', v: function (x) { return x.usdt ? h('span', { class: 'plan-par' }, x.cuenta, nota(UI.usdt(x.usdt) + ' a ' + tasaTxt(x.tasa))) : x.cuenta; } },
          { t: 'Nota', v: function (x) { return x.nota; } },
          conBotones ? { t: '', cls: 'plan-c-boton', v: function (x) { return UI.acciones([{ texto: 'Anular', clase: 'btn-peligro', id: 'anular', aria: 'Anular el movimiento del ' + U.fecha(x.fecha), clic: function () { formAnular(p, x); } }]); } } : null
        ].filter(Boolean);
      }
      /** En el celular cada dato es un renglón: los que no aplican se esconden (clase "sin"). */
      function tablaPagos(l, deAnulados, opts) {
        var t = P.tabla(cols(hayEntradas || deAnulados, p.activo && !deAnulados), l, opts);
        Array.prototype.forEach.call(t.querySelectorAll('tbody td'), function (td) { if (td.textContent === '—') td.classList.add('sin'); });
        return h('div', { class: 'plan-pagos' + (deAnulados ? ' plan-anulados' : '') }, t);
      }
      function ver() {
        cajaBuscar.classList.toggle('oculto', movs.length <= 5 && !buscar.valor());
        var partes = UI.norm(buscar.valor()).split(' ').filter(Boolean);
        var hay = movs.filter(function (x) { var t = texto(x); return partes.every(function (q) { return t.indexOf(q) >= 0; }); });
        function suma(f) { var s = hay.reduce(function (a, x) { return a + f(x); }, 0); return s ? U.cop(s) : ''; }
        var pie = ['Total', suma(function (x) { return x.interes; }), suma(function (x) { return x.capital; }), suma(function (x) { return x.interes + x.capital; })]
          .concat(hayEntradas ? [suma(function (x) { return x.entro; })] : [], ['', ''], p.activo ? [''] : []);
        U.vaciar(zona).appendChild(tablaPagos(hay.slice(0, limite), false, { vacio: movs.length ? 'Ningún movimiento coincide.' : 'Todavía no hay pagos. Toque Registrar pago cuando pague intereses o abone a capital.', pie: hay.length > 1 ? pie : null, claseFila: function (x) { return buscado && x.id === buscado ? 'marcada' : ''; } }));
        if (hay.length > limite) zona.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (hay.length - limite) + ')', 'ver-mas', function () { limite += POR_TANDA; ver(); }, 'btn-peq')));
        var l = p.pagos_anulados.map(function (x) { return Object.assign({}, x, { capital: Math.max(x.capital, 0), entro: Math.max(-x.capital, 0) }); });
        if (!l.length) return;
        zona.appendChild(h('div', { class: 'mas' }, boton((anulados ? 'Ocultar' : 'Ver') + ' anulados (' + l.length + ')', 'ver-anulados', function () { anulados = !anulados; ver(); }, 'btn-peq')));
        if (anulados) zona.appendChild(tablaPagos(l, true));
      }
      ver();
      cont.appendChild(h('section', { class: 'card tabla' }, h('h2', null, 'Pagos y dinero recibido'), p.activo || !movs.length ? null : h('p', { class: 'nota' }, 'Para corregir un pago, primero vuelva a activar el préstamo.'), cajaBuscar, zona));
      return function (x) { leer(x); ver(); return true; };
    }

    // ---------- formularios ----------
    /** Botones que escriben un valor en un campo. l: [[texto, valor], …]; los repetidos y los vacíos no se muestran. */
    function sugerencias(campo, l, alPoner) {
      var vistos = {}, caja = h('div', { class: 'chips' });
      l.forEach(function (x) {
        if (x[1] === null || x[1] < 0 || vistos[x[1]]) return;
        vistos[x[1]] = true;
        caja.appendChild(h('button', { type: 'button', class: 'chip', 'data-valor': x[1], onClick: function () { campo.poner(x[1]); alPoner(); } }, x[0], x[1] ? h('span', { class: 'num' }, U.cop(x[1])) : null));
      });
      return { nodo: caja, marcar: function () { Array.prototype.forEach.call(caja.children, function (b) { b.setAttribute('aria-pressed', String(campo.valor() || 0) === b.getAttribute('data-valor') ? 'true' : 'false'); }); } };
    }
    /**
     * Interés que se propone al pagar. Según los meses que se deban: menos de medio, nada; cerca de uno, el mes completo; más, todo lo pendiente.
     * Sin fecha de inicio: un mes, salvo que este mes ya se haya pagado interés.
     */
    function interesPropuesto(p) {
      if (p.interes_pendiente === null) return p.pagos.some(function (x) { return x.interes && x.fecha.slice(0, 7) === mes; }) ? 0 : p.interes_mes;
      var meses = p.interes_mes ? p.interes_pendiente / p.interes_mes : 2;
      return meses < 0.5 ? 0 : meses < 1.5 ? p.interes_mes : p.interes_pendiente;
    }

    /** Lo que queda por pagar después de un movimiento, en una frase. */
    function quedan(d) {
      if (!d.saldo_capital && !d.interes_pendiente) return d.capital ? 'No queda nada por pagar.' : 'El préstamo quedó en cero.';
      return 'Ahora se deben ' + U.cop(d.saldo_capital) + ' de capital' + (d.interes_pendiente ? ' y ' + U.cop(d.interes_pendiente) + ' de intereses' : '') + '.';
    }

    /** previo: el pago que se acaba de anular. Llega escrito para corregir solo lo que estaba mal. */
    function formPago(p, previo) {
      var x = previo || { interes: interesPropuesto(p) }, inicio = p.fecha_inicio;
      var f = p.plan.filter(function (x) { return x.periodo === mes; })[0], tope = p.saldo_capital;
      var delMes = f ? Math.min(Math.max(f.abono_capital - f.real_capital, 0), tope) : 0, alDia = f ? Math.min(Math.max(tope - f.saldo, 0), tope) : 0;
      var interes = UI.campoDinero('Interés', { valor: x.interes || null, alCambiar: ver }), capital = UI.campoDinero('Abono a capital', { valor: x.capital || null, alCambiar: ver });
      var deInteres = sugerencias(interes, [['Un mes', p.interes_mes || null], ['Pendiente hasta hoy', p.interes_pendiente || null], ['Nada', p.interes_mes || p.interes_pendiente ? 0 : null]], ver);
      var deCapital = sugerencias(capital, [['Del plan', delMes || null], ['Ponerse al día', alDia > delMes + TOLERANCIA ? alDia : null], ['Todo', tope || null]], ver);
      var fecha = UI.campoFecha('¿Qué día pagó?', { valor: x.fecha, alCambiar: ver }), cuenta = UI.campoMedio({ etiqueta: '¿De qué cuenta salió?', valor: x.cuenta_id, alCambiar: ver });
      var tasa = UI.campoDinero('Tasa del día', { decimales: 2, valor: x.tasa, alCambiar: ver });
      // El mismo día en que empieza la cuenta de intereses: ese pago pudo ser el que lo dejó al día o uno por adelantado. Si ese día entró el dinero, no se debía nada de antes.
      // Al corregir uno que ese día ya contaba (cambia = su interés), lo que vale es lo que quedó debiendo con él.
      var cambia = previo && previo.fecha === inicio && p.interes_inicial >= previo.interes ? previo.interes : 0, quedo = p.interes_inicial - cambia;
      var pide = cambia ? ['¿Con este también?', 'Sí, también', 'No, hay diferencia'] : quedo > 0 ? ['¿Eso es después de este pago?', 'Sí, después', 'No, falta restarlo']
        : quedo ? ['¿Eso es contando este pago?', 'Sí, contándolo', 'No, falta sumarlo'] : ['¿Fue con este pago?', 'Sí, con este', 'No, es adelantado'];
      var delInicio = preguntar((cambia ? 'Con el pago que anuló' : 'Según lo anotado') + ', el ' + U.fecha(inicio) + (quedo > 0 ? ' quedó debiendo ' + U.cop(quedo) + ' de intereses. '
        : quedo ? ' ya tenía ' + U.cop(-quedo) + ' de intereses pagados por adelantado. ' : ' quedó al día con los intereses. ') + pide[0], [{ id: 'si', texto: pide[1] }, { id: 'no', texto: pide[2] }], { valor: '' });
      function preguntaInicio() { return !!inicio && fecha.valor() === inicio && !!interes.valor() && interes.valor() !== cambia && !p.entradas.some(function (e) { return e.fecha === inicio; }); }
      var gmf = preguntar('¿El banco cobró 4x1000 por este pago?', [{ id: '', texto: 'Según la cuenta' }, { id: 'si', texto: 'Sí' }, { id: 'no', texto: 'No' }], { valor: '', alCambiar: ver });
      var texto = UI.campoTexto('Nota (opcional)', { max: 200, valor: x.nota }), total = h('div', { class: 'aviso info plan-total', role: 'status' });
      UI.tasa().then(function (t) { if (!tasa.valor()) Compras.proponer(tasa, t.valor); ver(); }, function () { /* se escribe a mano */ });
      var cobran = {}, porMil = 0; // qué cuentas cobran 4x1000 y cuánto es
      Gastos.listas().then(function (d) { porMil = d.gmf_4x1000; d.cuentas.forEach(function (x) { cobran[x.cuenta_id] = x.gmf; }); ver(); }, function () { /* lo calcula el servidor al guardar */ });
      function puedeCobrar(m) { return !!m && m.moneda !== 'USDT' && (m.tipo === 'banco' || !!cobran[m.medio_id]); }
      /** 4x1000 del pago: el interés y el capital son dos salidas del banco, y cada una lo paga. */
      function impuesto(m, i, c) {
        var cobra = puedeCobrar(m) && (gmf.valor() ? gmf.valor() === 'si' : cobran[m.medio_id]);
        return cobra ? Math.round(i * porMil) + Math.round(c * porMil) : 0;
      }
      function ver() {
        var m = cuenta.item(), usdt = !!m && m.moneda === 'USDT', i = interes.valor() || 0, c = capital.valor() || 0, imp = impuesto(m, i, c);
        deInteres.marcar(); deCapital.marcar();
        tasa.nodo.classList.toggle('oculto', !usdt);
        gmf.nodo.classList.toggle('oculto', !puedeCobrar(m));
        delInicio.nodo.classList.toggle('oculto', !preguntaInicio());
        capital.nota(c > tope ? 'Es más de lo que se debe (' + U.cop(tope) + ').' : '');
        U.vaciar(total).appendChild(h('b', null, 'Sale: ' + U.cop(i + c + imp)));
        if (imp) total.appendChild(h('span', null, 'El pago de ' + U.cop(i + c) + ' y ' + U.cop(imp) + ' de 4x1000.'));
        if (usdt && tasa.valor()) total.appendChild(h('span', null, 'Son ' + UI.usdt((i + c) / tasa.valor()) + ' de ' + m.nombre + '.'));
        total.appendChild(h('span', null, frase(c > tope ? 'Revise el abono a capital.' : c && c === tope ? 'Con este pago queda pagado todo el capital.' : 'Después de este pago se deben ' + U.cop(tope - c) + ' de capital.')));
      }
      UI.formulario({
        titulo: 'Registrar pago · ' + p.nombre, accion: 'registrarPagoPrestamo', texto: 'Guardar pago',
        cuerpo: [h('p', { class: 'nota' }, 'El interés se anota como gasto financiero. El abono a capital baja la deuda.'),
          h('div', { class: 'plan-valor' }, interes.nodo, deInteres.nodo), tope ? h('div', { class: 'plan-valor' }, capital.nodo, deCapital.nodo) : null,
          h('div', { class: 'campos' }, cuenta.nodo, tasa.nodo, fecha.nodo), delInicio.nodo, gmf.nodo, texto.nodo, total],
        datos: function () {
          var m = cuenta.item(), i = interes.valor() || 0, c = capital.valor() || 0, d;
          UI.falta(!i && !c, 'Escriba cuánto pagó de interés, de capital o de los dos.');
          UI.falta(c > tope, 'El abono a capital no puede ser más de lo que se debe (' + U.cop(tope) + ').');
          UI.falta(!m, 'Elija de qué cuenta salió el dinero.');
          UI.falta(m.moneda === 'USDT' && !tasa.valor(), 'Escriba la tasa del día.');
          UI.falta(!fecha.valor(), 'Elija qué día pagó.');
          d = { prestamo_id: p.id, fecha: fecha.valor(), cuenta_id: m.medio_id, interes: i, capital: c, nota: texto.valor() };
          if (m.moneda === 'USDT') d.tasa = tasa.valor();
          if (puedeCobrar(m) && gmf.valor()) d.gmf = gmf.valor() === 'si'; // sin elegir, decide la cuenta
          if (preguntaInicio()) { UI.falta(!delInicio.valor(), 'Conteste la pregunta sobre los intereses del ' + U.fecha(inicio) + '.'); if (delInicio.valor() === 'si') d.interes_inicial = quedo; }
          return d;
        },
        alGuardar: function (d) {
          var i = interes.valor() || 0, c = capital.valor() || 0, partes = [i ? U.cop(i) + ' de interés' : '', c ? U.cop(c) + ' de capital' : ''].filter(Boolean).join(' y ');
          recibir(d, 'Pago registrado: ' + partes + '. ' + quedan(d), ['Ver pagos', function () { verPestana('pagos'); }]);
        }
      });
      ver();
    }

    function formAnular(p, x) {
      var vuelve = [x.capital ? 'la deuda sube ' + U.cop(x.capital) : '', x.interes && (!p.fecha_inicio || x.fecha >= p.fecha_inicio) ? 'se vuelven a deber ' + U.cop(x.interes) + ' de intereses' : ''].filter(Boolean).join(' y ');
      UI.pedirMotivo({
        titulo: x.entro ? 'Anular dinero recibido' : 'Anular pago', accion: 'anularPagoPrestamo',
        texto: frase(x.entro ? 'Se anula la entrada de ' + U.cop(x.entro) + ' del ' + U.fecha(x.fecha) + '. Sale de la cuenta y deja de contar en la deuda.'
          : 'Se anula el pago de ' + U.cop(x.interes + x.capital) + ' del ' + U.fecha(x.fecha) + '. El dinero vuelve a la cuenta' + (vuelve ? ' y ' + vuelve : '') + '.'),
        datos: function (motivo) { return { id: x.id, motivo: motivo }; },
        alGuardar: function (d) {
          recibir(d, (x.entro ? 'Entrada anulada' : 'Pago anulado') + '. ' + quedan(d), x.entro ? ['Registrar la entrada correcta', function () { formEntrada(d, x); }] : ['Registrar el pago correcto', function () { formPago(d, x); }]);
        }
      });
    }

    /** Cuenta a la que entra el dinero prestado, cuánto y, si es en USDT, a qué tasa. o: {vacio, sugerido() → pesos, previo (entrada anulada), alCambiar} */
    function camposEntrada(o) {
      var x = o.previo || {}, aMano = !!o.previo, moneda = 'COP', medio = UI.campoMedio({ etiqueta: '¿A qué cuenta entró?', vacio: o.vacio, valor: x.cuenta_id, alCambiar: cambioCuenta });
      var monto = UI.campoDinero('¿Cuánto entró?', { alCambiar: function () { aMano = true; refrescar(); } }), tasa = UI.campoDinero('Tasa del día', { decimales: 2, valor: x.tasa, alCambiar: refrescar });
      if (o.previo) medio.listo.then(function () { monto.poner(usdt() ? x.usdt : x.entro); refrescar(); }, function () { /* se escribe a mano */ });
      UI.tasa().then(function (t) { if (!tasa.valor()) Compras.proponer(tasa, t.valor); refrescar(); }, function () { /* se escribe a mano */ });
      /** De una cuenta en pesos a una en USDT (o al revés): lo escrito se pasa a la otra moneda. */
      function cambioCuenta(m) {
        var nueva = m ? m.moneda : 'COP', n = monto.valor(), t = tasa.valor();
        monto.moneda(nueva);
        if (nueva !== moneda && n && aMano) monto.poner(!t ? null : nueva === 'USDT' ? Math.round(n / t * 100) / 100 : n === x.usdt ? x.entro : Math.round(n * t));
        moneda = nueva;
        refrescar();
      }
      function usdt() { return moneda === 'USDT'; }
      function pesos() { return usdt() ? Math.round((monto.valor() || 0) * (tasa.valor() || 0)) : monto.valor() || 0; }
      function refrescar() {
        var s = o.sugerido ? o.sugerido() : 0;
        if (!aMano && o.sugerido) monto.poner(!s ? null : !usdt() ? s : tasa.valor() ? Math.round(s / tasa.valor() * 100) / 100 : null);
        monto.nodo.classList.toggle('oculto', !!o.vacio && !medio.item());
        tasa.nodo.classList.toggle('oculto', !usdt());
        monto.nota(usdt() && pesos() ? '= ' + U.cop(pesos()) : '');
        if (o.alCambiar) o.alCambiar();
      }
      return {
        nodos: [medio.nodo, monto.nodo, tasa.nodo], refrescar: refrescar, pesos: pesos,
        datos: function () {
          var m = medio.item(), d;
          if (!m) return null;
          UI.falta(!monto.valor(), 'Escriba cuánto dinero entró.');
          UI.falta(usdt() && !tasa.valor(), 'Escriba la tasa del día.');
          d = { cuenta_id: m.medio_id, monto: monto.valor() };
          if (usdt()) d.tasa = tasa.valor();
          return d;
        }
      };
    }

    function formEntrada(p, previo) {
      var fecha = UI.campoFecha('¿Qué día entró?', { valor: previo && previo.fecha }), total = h('div', { class: 'aviso info plan-total', role: 'status' });
      var entra = camposEntrada({ previo: previo, alCambiar: ver });
      if (p.capital && p.fecha_inicio) fecha.input.min = p.fecha_inicio; // en cero, la fecha del préstamo es la de este dinero
      function ver() {
        var entro = entra.pesos(), n = p.saldo_capital + entro;
        U.vaciar(total).appendChild(h('b', null, (entro ? 'La deuda queda en ' : 'Hoy se deben ') + U.cop(n)));
        total.appendChild(h('span', null, frase(entro ? 'El interés pasa de ' + U.cop(p.interes_mes) + ' a ' + U.cop(n * p.tasa_mensual) + ' al mes.' : 'Escriba cuánto entró para ver cómo queda.')));
      }
      UI.formulario({
        titulo: (previo ? 'Dinero que entró · ' : 'Me prestaron más · ') + p.nombre, accion: 'guardarPrestamo', texto: 'Guardar',
        cuerpo: [previo ? null : h('p', { class: 'nota' }, 'Dinero nuevo con las mismas condiciones de este préstamo. Si es otro acuerdo, use Nuevo préstamo.'), h('div', { class: 'campos' }, entra.nodos, fecha.nodo), total],
        datos: function () {
          var e = entra.datos();
          UI.falta(!e, 'Elija a qué cuenta entró el dinero.');
          UI.falta(!fecha.valor(), 'Elija qué día entró el dinero.');
          e.fecha = fecha.valor();
          return { id: p.id, entrada: e };
        },
        alGuardar: function (d) { recibir(d, 'Quedó anotado. Ahora se deben ' + U.cop(d.saldo_capital) + ' de ' + d.nombre + '.', ['Revisar el plan', function () { verPestana('plan'); }]); }
      });
      entra.refrescar();
    }

    /** Lo que quedó debiendo es al terminar el día: si ya hay un pago de ese día, se dice que va aparte. */
    function notaDebia(p, dia) {
      var ya = p && dia ? pagadoEn(p, dia, 'interes') : 0;
      if (ya && dia === p.fecha_inicio && p.interes_inicial < 0) return 'Según lo anotado, ese día quedó con ' + U.cop(-p.interes_inicial) + ' pagados por adelantado. Si no fue así, escriba lo que quedó debiendo (0 si quedó al día).';
      return ya ? 'Después de los ' + U.cop(ya) + ' que ya registró ese día. Vacío si con eso quedó al día.' : 'Vacío si quedó al día.';
    }

    function formFecha(p) {
      var desde = UI.campoFecha('¿Desde qué fecha se cuentan los intereses?', { vacia: true, alCambiar: ver }), debia = UI.campoDinero('Interés que quedó debiendo ese día');
      var ultimo = p.pagos.filter(function (x) { return x.interes; })[0]; // vienen del más nuevo al más viejo
      function ver() { debia.nota(notaDebia(p, desde.valor())); }
      ver();
      UI.formulario({
        titulo: 'Fecha de los intereses · ' + p.nombre, accion: 'guardarPrestamo', texto: 'Guardar fecha',
        cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, 'Lo más fácil: ponga el último día en que quedó al día con los intereses. Desde ahí la app cuenta sola lo que se va debiendo.'),
          ultimo ? h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip', 'data-accion': 'ultimo-pago', onClick: function () { desde.poner(ultimo.fecha); ver(); } }, 'El día del último pago: ' + U.fecha(ultimo.fecha))) : null,
          h('div', { class: 'campos' }, desde.nodo, debia.nodo)],
        datos: function () { UI.falta(!desde.valor(), 'Elija la fecha.'); return { id: p.id, fecha_inicio: desde.valor(), interes_inicial: debia.valor() || 0 }; },
        alGuardar: function (d) { recibir(d, 'Listo. ' + (d.interes_pendiente ? 'Hasta hoy se deben ' + U.cop(d.interes_pendiente) + ' de intereses de ' + d.nombre : d.nombre + ' está al día con los intereses hasta hoy') + '. Si no cuadra, toque Ajustar datos.'); }
      });
    }

    /** Préstamo nuevo (p = null) o ajustar uno. Al ajustar solo se manda lo que cambió. */
    function formPrestamo(p) {
      var nuevo = !p, dio = p || { nombre: '', acreedor_id: '', acreedor: '', capital: null, saldo_capital: null, tasa_mensual: null, fecha_inicio: '', interes_inicial: 0, nota: '' };
      var tasa0 = nuevo ? null : Math.round(dio.tasa_mensual * 1e5) / 1e3, viejo = !nuevo;
      var nombre = UI.campoTexto('Nombre para reconocerlo', { valor: dio.nombre, ejemplo: 'Ej.: Préstamo de capital', max: 80 });
      var quien = UI.campoTercero(ctx, { tipo: 'prestamista', etiqueta: '¿Quién lo prestó? (opcional)', valor: dio.acreedor_id, nombre: dio.acreedor }), quien0 = null;
      if (!dio.acreedor) quien.input.placeholder = 'Escriba el nombre…';
      quien.listo.then(function (l) {
        // Quien prestó puede estar guardado como socio o cliente: se muestra igual.
        if (dio.acreedor && quien.valor() && !quien.item()) { quien.items(l.concat([{ id: dio.acreedor_id, nombre: dio.acreedor }])); quien.poner(dio.acreedor_id); }
        quien0 = quien.valor();
      }, function () { /* sin la lista no se puede elegir: se deja como estaba */ });
      var capital = UI.campoDinero('Valor del préstamo', { valor: dio.capital, nota: nuevo ? '' : 'Lo que prestaron en total', alCambiar: function () {
        if (!nuevo && !saldoAMano) saldo.poner(Math.max((capital.valor() || 0) - p.capital_pagado, 0)); // lo ya pagado no cambia
        ver();
      } });
      var saldoAMano = false, saldo = UI.campoDinero('Se debe hoy', { valor: dio.saldo_capital, nota: nuevo ? 'Solo capital. Vacío si se debe completo.' : 'Solo capital, sin intereses', alCambiar: function () { saldoAMano = true; ver(); } });
      var tasa = UI.campoDinero('Interés mensual', { prefijo: '', sufijo: '%', decimales: 3, valor: tasa0, alCambiar: ver });
      var fecha = UI.campoFecha('¿Desde qué fecha se cuentan los intereses?', { valor: dio.fecha_inicio, vacia: true, alCambiar: ver });
      var debia = UI.campoDinero('Interés que quedó debiendo ese día', { valor: Math.max(dio.interes_inicial, 0) || null });
      var entro = UI.campoFecha('¿Qué día entró el dinero?', { nota: 'Desde ese día se cuentan los intereses.' }), entra = camposEntrada({ vacio: 'No entró a ninguna cuenta', sugerido: function () { return capital.valor() || 0; } });
      var texto = UI.campoTexto('Nota (opcional)', { valor: dio.nota, max: 300 });
      var motivo = preguntar('¿Por qué cambia el interés?', [{ id: 'nueva', texto: 'Ahora cobran otro' }, { id: 'mal', texto: 'Estaba mal escrito' }], { valor: '', alCambiar: ver });
      var desde = UI.campoFecha('¿Desde qué día cobran el nuevo?', { nota: 'Lo de antes de ese día sigue con el ' + pctTxt(dio) + '.' });
      var otra = nuevo ? null : p.tasas_antes[p.tasas_antes.length - 1]; // la que cobraban antes de la de hoy: el día del cambio también se puede corregir
      var rige = otra ? UI.campoFecha('¿Desde qué día cobran el ' + pctTxt(p) + '?', { valor: otra.hasta, nota: 'Lo de antes de ese día va con el ' + pctTxt(otra) + '.' }) : null;
      var tipo = preguntar('¿Cuándo le prestaron el dinero?', [{ id: 'nuevo', texto: 'Ahora' }, { id: 'viejo', texto: 'Viene de antes' }], { alCambiar: function (v) { viejo = v === 'viejo'; ver(); } });
      function tasaDato() { return tasa.valor() === null ? null : Math.round(tasa.valor() * 1e4) / 1e6; }
      // Si la cuenta de intereses empieza hoy, no hay nada anterior que pueda cambiar.
      function otraTasa() { return !nuevo && tasa.valor() !== null && tasa.valor() !== tasa0 && fecha.valor() !== hoy; }
      function ver() {
        var debe = viejo && saldo.valor() !== null ? saldo.valor() : capital.valor();
        tasa.nota(debe && tasa.valor() ? 'Son ' + U.cop(debe * tasa.valor() / 100) + ' al mes' : '');
        [saldo.nodo, antiguos].forEach(function (n) { n.classList.toggle('oculto', !viejo); });
        nuevos.classList.toggle('oculto', viejo);
        motivo.nodo.classList.toggle('oculto', !otraTasa());
        desde.nodo.classList.toggle('oculto', !otraTasa() || motivo.valor() !== 'nueva');
        if (rige) rige.nodo.classList.toggle('oculto', tasa.valor() !== tasa0);
        debia.nota(notaDebia(p, fecha.valor()));
        entra.refrescar();
      }
      var nuevos = h('div', { class: 'campos' }, entro.nodo, entra.nodos), antiguos = h('div', { class: 'campos' }, fecha.nodo, debia.nodo);
      var m = UI.formulario({
        titulo: nuevo ? 'Nuevo préstamo' : 'Ajustar datos · ' + p.nombre, accion: 'guardarPrestamo', texto: nuevo ? 'Guardar préstamo' : 'Guardar cambios',
        cuerpo: [nuevo ? tipo.nodo : h('p', { class: 'nota' }, 'Aquí se corrigen los datos. Si pagó o le prestaron más, use Registrar pago o Me prestaron más: así también se mueve la cuenta.'),
          h('div', { class: 'campos' }, nombre.nodo, quien.nodo), h('div', { class: 'campos' }, capital.nodo, saldo.nodo, tasa.nodo), motivo.nodo, desde.nodo, rige ? rige.nodo : null, antiguos, nuevos, texto.nodo,
          nuevo ? null : h('div', { class: 'plan-falta' }, h('span', { class: 'nota' }, '¿Ya no se usa este préstamo? Archívelo: deja de contar en la deuda y sus pagos se conservan.'),
            boton('Archivar', 'archivar', function () { m.cerrar(); formArchivar(p); }, 'btn-peligro'))],
        datos: function () {
          UI.falta(!nombre.valor(), 'Escriba un nombre para reconocer el préstamo.');
          UI.falta(!quien.valor() && quien.input.value.trim(), 'Elija en la lista quién prestó el dinero, o toque Crear si no aparece.');
          UI.falta(!capital.valor(), 'Escriba el valor del préstamo.');
          UI.falta(tasa.valor() === null, 'Escriba el interés mensual (si no cobra interés, ponga 0).');
          UI.falta(!nuevo && saldo.valor() === null, 'Escriba cuánto se debe hoy de capital (si ya se pagó todo, ponga 0).');
          UI.falta(viejo && saldo.valor() > capital.valor(), 'Lo que se debe hoy no puede ser más que el valor del préstamo.');
          var d = { nombre: nombre.valor(), acreedor_id: quien.valor(), capital: capital.valor(), tasa_mensual: tasaDato(), nota: texto.valor() };
          if (viejo) { d.saldo_capital = saldo.valor() === null ? capital.valor() : saldo.valor(); d.fecha_inicio = fecha.valor(); d.interes_inicial = debia.valor() || 0; }
          else { d.fecha_inicio = entro.valor(); UI.falta(!d.fecha_inicio, 'Elija qué día entró el dinero.'); var e = entra.datos(); if (e) d.entrada = e; }
          if (nuevo) return d;
          // Solo lo que cambió: así un dato que otra persona ajustó mientras tanto no se devuelve.
          var iguales = { nombre: p.nombre, acreedor_id: quien0 === null ? d.acreedor_id : quien0, capital: p.capital, nota: p.nota, saldo_capital: p.saldo_capital, fecha_inicio: p.fecha_inicio, interes_inicial: p.interes_inicial < 0 && debia.valor() !== null ? null : Math.max(p.interes_inicial, 0) };
          Object.keys(iguales).forEach(function (k) { if (d[k] === iguales[k]) delete d[k]; });
          if (tasa.valor() === tasa0) {
            delete d.tasa_mensual;
            UI.falta(rige && !rige.valor(), 'Elija desde qué día cobran el ' + pctTxt(p) + '.');
            if (rige && rige.valor() !== otra.hasta) d.tasa_desde = rige.valor();
          }
          UI.falta(!Object.keys(d).length, 'No ha cambiado ningún dato.');
          if (otraTasa()) {
            UI.falta(!motivo.valor(), 'Diga si ahora cobran otro interés o si estaba mal escrito.');
            UI.falta(motivo.valor() === 'nueva' && !desde.valor(), 'Elija desde qué día cobran el interés nuevo.');
            if (motivo.valor() === 'nueva') d.tasa_desde = desde.valor();
          }
          d.id = p.id;
          return d;
        },
        alGuardar: function (d) {
          if (nuevo) { vista.tab = 'plan'; recibir(d, 'Préstamo ' + d.nombre + ' guardado. El interés de este mes es ' + U.cop(d.interes_mes) + '.', ['Armar el plan de abonos', function () { verPestana('plan'); }]); }
          else recibir(d, 'Datos de ' + d.nombre + ' actualizados. El interés de este mes es ' + U.cop(d.interes_mes) + '.', d.plan.length ? ['Revisar el plan', function () { verPestana('plan'); }] : null);
        }
      });
      ver();
    }

    function formArchivar(p) {
      UI.formulario({
        titulo: 'Archivar ' + p.nombre, accion: 'guardarPrestamo', texto: 'Archivar', clase: 'btn-peligro', datos: function () { return { id: p.id, activo: false }; },
        cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, 'Úselo cuando ya terminó de pagarlo. Deja de contar en la deuda, pero sus pagos se conservan y puede volver a activarlo.')],
        alGuardar: function (d) { recibir(d, d.nombre + ' quedó archivado. Lo encuentra en Ver archivados.'); }
      });
    }
    function formActivar(p) {
      UI.formulario({
        titulo: 'Volver a activar ' + p.nombre, accion: 'guardarPrestamo', texto: 'Activar', datos: function () { return { id: p.id, activo: true }; },
        cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, 'Vuelve a contar en la deuda y puede registrarle pagos. Hoy tiene ' + U.cop(p.saldo_capital) + ' por pagar.')],
        alGuardar: function (d) { recibir(d, d.nombre + ' está activo otra vez.'); }
      });
    }

    // ---------- exportar ----------
    function exportar() {
      var plan = [], pagos = [];
      function dato(v) { return v === null || v === undefined ? '' : v; }
      lista.forEach(function (p) {
        p.plan.forEach(function (f) {
          plan.push([p.nombre, mesTxt(f.periodo), f.periodo === mes && f.estado === 'futuro' ? 'Por pagar' : f.estado.charAt(0).toUpperCase() + f.estado.slice(1), f.abono_capital, f.real_capital, f.interes, f.real_interes, f.saldo, dato(f.real_saldo)]);
        });
        [[p.pagos, 'Vigente'], [p.pagos_anulados, 'Anulado']].forEach(function (g) {
          g[0].forEach(function (x) { pagos.push([p.nombre, x.fecha, x.capital < 0 ? 'Entró dinero' : 'Pago', x.interes, Math.max(x.capital, 0), Math.max(-x.capital, 0), x.cuenta, dato(x.usdt), dato(x.tasa), x.nota, x.usuario, g[1]]); });
        });
        p.entradas.forEach(function (x) { pagos.push([p.nombre, x.fecha, 'Entró dinero', 0, 0, x.monto, x.cuenta, dato(x.usdt), dato(x.tasa), x.nota, x.usuario, 'Vigente']); });
      });
      return [
        { nombre: 'Préstamos', encabezados: ['Préstamo', 'Quién prestó', 'Valor', 'Se debe hoy', 'Capital pagado', 'Interés mensual %', 'Interés de antes', 'Interés de este mes', 'Intereses desde', 'Intereses pendientes', 'Se termina', 'Estado', 'Nota'],
          filas: lista.map(function (p) { return [p.nombre, p.acreedor, p.capital, p.saldo_capital, p.capital_pagado, Math.round(p.tasa_mensual * 1e5) / 1e3, p.tasas_antes.map(anteriorTxt).join('; '), p.interes_mes, p.fecha_inicio, dato(p.interes_pendiente), p.fin_estimado ? mesTxt(p.fin_estimado) : '', p.activo ? 'Activo' : 'Archivado', p.nota]; }) },
        { nombre: 'Plan', encabezados: ['Préstamo', 'Mes', 'Estado', 'Capital del plan', 'Capital pagado', 'Interés del plan', 'Interés pagado', 'Saldo del plan', 'Saldo real'], filas: plan },
        { nombre: 'Pagos', encabezados: ['Préstamo', 'Fecha', 'Movimiento', 'Interés', 'Capital', 'Dinero que entró', 'Cuenta', 'USDT', 'Tasa', 'Nota', 'Registró', 'Estado'], filas: pagos }
      ];
    }

    if (!verPago()) { pintar(); if (pago && pestanas) pestanas.nodo.scrollIntoView({ block: 'start' }); }
  }
})();
