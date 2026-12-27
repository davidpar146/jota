/* JOTA · bancos y caja, medios de pago y conciliación. Todo es solo del administrador. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui;

  var TIPOS = { banco: 'Banco', efectivo: 'Efectivo', datafono: 'Datáfono', wallet: 'Wallet USDT', otro: 'Otro' };
  var GMF = 0.004; // para mostrar cuánto será antes de guardar: la tarifa llega con las cuentas y el valor que queda lo calcula el servidor
  var POR_TANDA = 50, primera = ''; // la cuenta con que abre Conciliar (ver deEntrada), según lo último que se supo

  // ---------- ayudas ----------
  /** Todas las cuentas, con las desactivadas (lo comparten las tres pantallas). */
  function leerCuentas() { return UI.leer('listarCuentas', { incluir_inactivas: true }).then(function (d) { GMF = U.num(d.gmf_4x1000); primera = deEntrada(activas(d)); return d; }); }
  function deEntrada(l) { return l.length ? (l.filter(function (c) { return c.tipo === 'banco'; })[0] || l[0]).id : ''; }
  function activas(d) { return d.cuentas.filter(function (c) { return c.activa; }); }
  function deMoneda(l, m) { return l.filter(function (c) { return c.moneda === m; }); }
  function porId(l, id) { return l.filter(function (c) { return c.id === id; })[0] || null; }
  /** Dinero en la moneda de la cuenta; el negativo lleva el mismo signo en pesos y en USDT. */
  function plata(n, moneda) { return junto(moneda === 'USDT' ? (n < 0 ? '−' : '') + UI.usdt(Math.abs(n)) : U.cop(n)); }
  /** Que no se parta: "−$ 5.000" nunca queda con el signo en un renglón y el número en otro. */
  function junto(t) { return String(t).replace(/ /g, '\u00a0').replace(/^([+−])/, '$1\u2060'); }
  /** El mismo texto con espacios corrientes: en Excel se tiene que poder buscar. */
  function paraExcel(t) { return t.replace(/\u00a0/g, ' ').replace(/\u2060/g, ''); }
  function tasaTxt(v) { return junto(P.fmtTasa(v)); }
  function conSigno(n, moneda) { return n > 0 ? junto('+' + plata(n, moneda)) : plata(n, moneda); }
  function redondo(n, moneda) { return moneda === 'USDT' ? Math.round((n + (n < 0 ? -1e-9 : 1e-9)) * 100) / 100 : Math.round(n); }
  function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  /** Lo que llega ya decidido (al corregir algo anulado) manda sobre lo que diga la cuenta. */
  function siDado(casilla, v) { if (v !== undefined && v !== null) casilla.poner(v); }
  /** Para seguir una frase: "Faltan 5 USDT" → "faltan 5 USDT". */
  function sigue(t) { return t.charAt(0).toLowerCase() + t.slice(1); }
  /** ¿Están todas las palabras escritas en alguno de esos datos? */
  function coincide(texto, datos) { var t = UI.norm(datos.join(' ')); return UI.norm(texto).split(' ').every(function (p) { return t.indexOf(p) >= 0; }); }

  function boton(texto, clase, id, clic) { return h('button', { type: 'button', class: ('btn ' + (clase || '')).trim(), 'data-accion': id || null, onClick: clic }, texto); }
  function verMas(total, ver, clic) { return total > ver ? h('div', { class: 'mas' }, boton('Ver más (' + (total - ver) + ')', '', 'ver-mas', clic)) : null; }
  /** Un texto con sus botones al lado (abajo en el celular). pasos: [{texto, clase, id, clic} o un nodo]. */
  function conPasos(tipo, texto, pasos) {
    return h('div', { class: 'aviso ' + tipo + ' bco-aviso' }, h('span', null, texto),
      pasos && pasos.length ? h('div', { class: 'acciones' }, pasos.map(function (p) { return p.nodeType ? p : boton(p.texto, 'btn-peq ' + (p.clase || ''), p.id, p.clic); })) : null);
  }
  /** Lo que quedó hecho, lo que conviene revisar y los pasos que siguen a un toque. */
  function listo(caja, texto, aviso, pasos) {
    U.vaciar(caja).appendChild(conPasos('ok', texto, pasos));
    if (aviso) caja.appendChild(U.aviso('adv', aviso));
    caja.scrollIntoView({ block: 'nearest' });
  }
  /** Error dentro de una pantalla que ya estaba abierta, sin borrar lo demás. */
  function fallo(cont, e, otraVez) { U.vaciar(cont).appendChild(h('div', { class: 'pila' }, U.aviso('error', e.message), h('div', null, boton('Intentar de nuevo', '', null, otraVez)))); }
  function cargando(cont) { U.vaciar(cont).appendChild(h('div', { class: 'vacio' }, 'Cargando…')); }
  /** Ventanas de este módulo: los botones de guardar quedan siempre a la vista, y con ellos los mensajes de error. */
  function ventana(m) {
    m.dlg.classList.add('bco-dlg');
    if (m.mensajes) m.pie.insertBefore(m.mensajes, m.pie.firstChild);
    return m;
  }
  /** Sin medios de pago no hay nada que registrar ni conciliar. */
  function sinCuentas(ctx) { return h('div', { class: 'card' }, conPasos('adv', 'Todavía no hay medios de pago activos.', [{ texto: 'Agregar medio de pago', clase: 'btn-pri', clic: function () { ctx.ir('finanzas', 'medios'); } }])); }

  /** Elegir una cuenta con un toque: botones si son pocas; lista si son muchas o de nombre largo. o: {valor, alCambiar(id)} */
  function campoCuenta(etiqueta, lista, o) {
    var opciones = lista.map(function (x) { return { id: x.id, texto: x.nombre }; }), valor = porId(lista, o.valor) ? o.valor : lista[0].id;
    var pocas = lista.length <= 4 && lista.every(function (x) { return x.nombre.length <= 20; });
    var c = pocas ? UI.segmento(etiqueta, opciones, { valor: valor, conEtiqueta: true, alCambiar: o.alCambiar }) : UI.campoLista(etiqueta, opciones, { valor: valor, alCambiar: o.alCambiar });
    c.item = function () { return porId(lista, c.valor()); };
    return c;
  }
  /** "Bancolombia: $ 10 → $ 5", con los avisos de saldo negativo y de fecha anterior al saldo inicial. cambios: [{cuenta, suma}] */
  function comoQueda(caja, cambios, fecha) {
    U.vaciar(caja);
    cambios.forEach(function (x) {
      var c = x.cuenta, no = c.fecha_saldo && fecha && fecha < c.fecha_saldo, fin = redondo(c.saldo + x.suma, c.moneda);
      caja.appendChild(h('div', null, h('span', null, c.nombre), h('b', null, plata(c.saldo, c.moneda) + (x.suma && !no ? ' → ' + plata(fin, c.moneda) : ''))));
      if (no) caja.appendChild(U.aviso('adv', 'La fecha es anterior al saldo inicial de ' + c.nombre + ' (' + U.fecha(c.fecha_saldo) + '): queda anotado, pero no cambia su saldo.'));
      else if (x.suma < 0 && fin < 0) caja.appendChild(U.aviso('adv', c.nombre + ' queda en negativo. Puede guardarlo, pero revise si falta registrar una entrada.'));
    });
  }

  // ---------- registrar: entró / salió plata ----------
  var IDEAS = { ingreso: ['Aporte del socio', 'Intereses ganados', 'Me devolvieron plata'], retiro: ['Retiro del socio', 'Presté plata', 'Devolución de un aporte'] };

  /** o: {tipo:'ingreso'|'retiro', cuentas (activas), tasa, cuenta_id?, monto?, fecha?, nota?, gmf?, alGuardar(mov), alOtro()} */
  function registrar(ctx, o) {
    var entra = o.tipo === 'ingreso', m;
    var cuenta = campoCuenta(entra ? '¿A qué cuenta entró?' : '¿De qué cuenta salió?', o.cuentas, { valor: o.cuenta_id, alCambiar: function () { deCuenta(); pintar(); } });
    var monto = UI.campoDinero('¿Cuánto?', { valor: o.monto, moneda: cuenta.item().moneda, alCambiar: pintar });
    var tasa = UI.campoDinero('Tasa (pesos por USDT)', { decimales: 2, valor: o.tasa });
    var nota = UI.campoTexto('¿De qué es?', { valor: o.nota, max: 200, ejemplo: 'Escríbalo o toque una opción' });
    var fecha = UI.campoFecha('Fecha', { valor: o.fecha, alCambiar: pintar });
    var gmf = UI.casilla('', false, pintar), queda = h('div', { class: 'bco-queda' });
    var ideas = h('div', { class: 'chips' }, IDEAS[o.tipo].map(function (t) { return h('button', { type: 'button', class: 'chip', onClick: function () { nota.poner(t); } }, t); }));
    function deCuenta() {
      var c = cuenta.item(), usdt = c.moneda === 'USDT';
      monto.moneda(c.moneda); tasa.nodo.classList.toggle('oculto', !usdt);
      gmf.nodo.classList.toggle('oculto', entra || usdt); gmf.poner(!entra && !usdt && c.gmf);
    }
    function pintar() {
      var v = monto.valor() || 0, imp = gmf.valor() ? Math.round(v * GMF) : 0;
      gmf.nodo.lastChild.textContent = 'El banco cobra 4x1000' + (imp ? ' (' + plata(imp) + ')' : '');
      comoQueda(queda, [{ cuenta: cuenta.item(), suma: entra ? v : -v - imp }], fecha.valor());
    }
    function cerrarY(f) { return function () { m.cerrar(); f(); }; }
    // Lo que tiene su propia pantalla se manda para allá: así cuenta en la cartera, en lo que se debe o en la ganancia.
    var otra = conPasos('info', entra ? 'Esto es para plata que no viene de una venta.' : 'Esto es para plata que no es un gasto ni una compra.', entra ? [
      { texto: 'Es un abono', id: 'es-abono', clic: cerrarY(function () { Abonos.nuevo(ctx, { alGuardar: o.alOtro }); }) }, { texto: 'Es una venta', id: 'es-venta', clic: cerrarY(function () { ctx.ir('ventas', 'nueva'); }) }
    ] : [
      { texto: 'Es un gasto', id: 'es-gasto', clic: cerrarY(function () { Gastos.nuevo(ctx, { cuenta_id: cuenta.valor(), moneda: cuenta.item().moneda, monto: monto.valor(), fecha: fecha.valor(), descripcion: nota.valor(), alGuardar: o.alOtro }); }) }, { texto: 'Es un pago a proveedor', id: 'es-pago', clic: cerrarY(function () { ctx.ir('compras', 'porpagar'); }) },
      { texto: 'Se la devolví a un cliente', id: 'es-devolucion', clic: cerrarY(function () { ctx.ir('cartera', 'abonos', { favor: 1 }); }) }
    ]);
    m = ventana(UI.formulario({
      titulo: entra ? 'Entró plata' : 'Salió plata', texto: entra ? 'Guardar entrada' : 'Guardar salida', accion: 'registrarMovimiento', alGuardar: o.alGuardar,
      cuerpo: [otra, cuenta.nodo, h('div', { class: 'campos' }, monto.nodo, fecha.nodo, tasa.nodo), nota.nodo, ideas, gmf.nodo, queda],
      datos: function () {
        var usdt = cuenta.item().moneda === 'USDT', d = { cuenta_id: cuenta.valor(), tipo: o.tipo, monto: monto.valor(), fecha: fecha.valor(), nota: nota.valor() };
        UI.falta(!d.monto, 'Escriba cuánto.'); UI.falta(!d.nota, 'Escriba de qué es, o toque una de las opciones.');
        if (usdt) { d.tasa = tasa.valor(); UI.falta(!d.tasa, 'Escriba la tasa.'); } else if (!entra) d.gmf = gmf.valor();
        return d;
      }
    }));
    deCuenta(); siDado(gmf, o.gmf);
    pintar();
    return m;
  }

  // ---------- registrar: pasar entre cuentas ----------
  /** o: {cuentas (activas), origen_id?, destino_id?, monto?, fecha?, nota?, gmf?, alGuardar(resp, datos)} */
  function pasar(ctx, o) {
    var origenes = o.cuentas.filter(function (c) { return deMoneda(o.cuentas, c.moneda).length > 1; });
    if (!origenes.length) { ctx.avisar('adv', 'Para pasar plata hacen falta dos cuentas en la misma moneda. Agregue la otra en Finanzas › Medios de pago. De pesos a USDT se pasa con "Comprar o vender USDT".'); return null; }
    var destino = null, enviado = null, cajaDestino = h('div'), queda = h('div', { class: 'bco-queda' });
    var origen = campoCuenta('Sale de', origenes, { valor: o.origen_id, alCambiar: function () { deOrigen(); pintar(); } });
    var monto = UI.campoDinero('¿Cuánto?', { valor: o.monto, moneda: origen.item().moneda, alCambiar: pintar }), fecha = UI.campoFecha('Fecha', { valor: o.fecha, alCambiar: pintar });
    var nota = UI.campoTexto('Nota (opcional)', { valor: o.nota, max: 200, ejemplo: 'Ej.: para la caja del local' });
    var gmf = UI.casilla('', false, pintar), gmfNota = h('p', { class: 'nota' }), gmfCaja = h('div', { class: 'pila bco-junto' }, gmf.nodo, gmfNota);
    function deOrigen() {
      var a = origen.item(), otras = deMoneda(o.cuentas, a.moneda).filter(function (c) { return c.id !== a.id; });
      monto.moneda(a.moneda);
      destino = campoCuenta('Entra a', otras, { valor: destino ? destino.valor() : o.destino_id, alCambiar: function () { deDestino(); pintar(); } });
      U.vaciar(cajaDestino).appendChild(destino.nodo);
      deDestino();
    }
    /** El 4x1000 lo cobra un banco: lo que sale del efectivo o de una wallet no lo paga (y la casilla escondida tampoco queda marcada). */
    function paga() { return origen.item().moneda !== 'USDT' && origen.item().tipo !== 'efectivo'; }
    /** Sacar efectivo sí paga 4x1000; pasar entre cuentas propias normalmente no. */
    function deDestino() { gmf.poner(paga() && origen.item().gmf && destino.item().tipo === 'efectivo'); gmfCaja.classList.toggle('oculto', !paga()); }
    function pintar() {
      var v = monto.valor() || 0, imp = gmf.valor() ? Math.round(v * GMF) : 0;
      gmf.nodo.lastChild.textContent = 'El banco cobra 4x1000' + (imp ? ' (' + plata(imp) + ')' : '');
      gmfNota.textContent = destino.item().tipo === 'efectivo' ? 'Al retirar efectivo el banco lo cobra. Quite la marca si su cuenta está exenta.' : 'Entre cuentas propias normalmente no se cobra. Márquelo si a usted sí se lo cobraron.';
      comoQueda(queda, [{ cuenta: origen.item(), suma: -v - imp }, { cuenta: destino.item(), suma: v }], fecha.valor());
    }
    var m = ventana(UI.formulario({
      titulo: 'Pasar entre cuentas', texto: 'Pasar la plata', accion: 'trasladarDinero', alGuardar: function (d) { o.alGuardar(d, enviado); },
      cuerpo: [origen.nodo, cajaDestino, h('div', { class: 'campos' }, monto.nodo, fecha.nodo), gmfCaja, nota.nodo, queda],
      datos: function () {
        UI.falta(!monto.valor(), 'Escriba cuánto va a pasar.');
        enviado = { origen_id: origen.valor(), destino_id: destino.valor(), monto: monto.valor(), fecha: fecha.valor(), nota: nota.valor(), gmf: gmf.valor() };
        return enviado;
      }
    }));
    deOrigen(); if (paga()) siDado(gmf, o.gmf);
    pintar();
    return m;
  }

  // ---------- registrar: comprar o vender USDT ----------
  /** o: {cuentas (activas), tasa, tipo?, cuenta_id?, wallet_id?, usdt?, cop?, fecha?, tercero?, nota?, gmf?, alGuardar(operación)} */
  function comprarUsdt(ctx, o) {
    var pesos = deMoneda(o.cuentas, 'COP'), wallets = deMoneda(o.cuentas, 'USDT');
    if (!pesos.length || !wallets.length) { ctx.avisar('adv', 'Hacen falta una cuenta en pesos y una wallet de USDT. Agréguelas en Finanzas › Medios de pago.'); return null; }
    // De los tres (USDT, tasa y pesos) se escriben dos; se calcula el que lleva más tiempo sin tocarse.
    var orden = o.cop ? ['cop', 'usdt', 'tasa'] : ['tasa', 'usdt', 'cop'], cuenta = null, cajaCuenta = h('div'), queda = h('div', { class: 'bco-queda' });
    var tipo = UI.segmento('¿Qué hizo?', [{ id: 'compra', texto: 'Compré USDT' }, { id: 'venta', texto: 'Vendí USDT' }], { valor: o.tipo || 'compra', alCambiar: function () { deTipo(); pintar(); } });
    var wallet = campoCuenta('Wallet', wallets, { valor: o.wallet_id || o.cuenta_id, alCambiar: pintar }); // si está viendo una wallet, es esa
    var campo = {
      usdt: UI.campoDinero('USDT', { moneda: 'USDT', valor: o.usdt, alCambiar: function () { escribio('usdt'); } }),
      tasa: UI.campoDinero('Tasa (pesos por USDT)', { decimales: 2, valor: o.cop ? null : o.tasa, alCambiar: function () { escribio('tasa'); } }),
      cop: UI.campoDinero('Pesos', { valor: o.cop, alCambiar: function () { escribio('cop'); } })
    };
    var fecha = UI.campoFecha('Fecha', { valor: o.fecha, alCambiar: pintar }), tercero = UI.campoTexto('¿A quién?', { valor: o.tercero, max: 120, ejemplo: 'Opcional' }), nota = UI.campoTexto('Nota (opcional)', { valor: o.nota, max: 200 });
    var gmf = UI.casilla('', false, pintar);
    function deTipo() {
      var compra = tipo.valor() === 'compra';
      cuenta = campoCuenta(compra ? '¿De dónde salieron los pesos?' : '¿A dónde entraron los pesos?', pesos, { valor: cuenta ? cuenta.valor() : o.cuenta_id, alCambiar: function () { gmf.poner(cuenta.item().gmf); pintar(); } });
      U.vaciar(cajaCuenta).appendChild(cuenta.nodo);
      campo.cop.nodo.firstChild.textContent = compra ? 'Pesos que pagó' : 'Pesos que recibió';
      tercero.nodo.firstChild.textContent = compra ? '¿A quién le compró?' : '¿A quién le vendió?';
      gmf.nodo.classList.toggle('oculto', !compra); gmf.poner(cuenta.item().gmf);
    }
    function escribio(k) { orden.splice(orden.indexOf(k), 1); orden.unshift(k); pintar(); }
    function valores() {
      var v = { usdt: campo.usdt.valor() || 0, tasa: campo.tasa.valor() || 0, cop: campo.cop.valor() || 0 }, k = orden[2];
      v[k] = k === 'cop' ? Math.round(v.usdt * v.tasa) : k === 'usdt' ? (v.tasa ? redondo(v.cop / v.tasa, 'USDT') : 0) : (v.usdt ? redondo(v.cop / v.usdt, 'USDT') : 0);
      return v;
    }
    function pintar() {
      var v = valores(), compra = tipo.valor() === 'compra', w = wallet.item(), costo = w.costo_usdt_promedio, imp = compra && gmf.valor() ? Math.round(v.cop * GMF) : 0;
      campo[orden[2]].poner(v[orden[2]] || null);
      Object.keys(campo).forEach(function (k) { campo[k].nota(k === orden[2] ? 'Se calcula solo' : ''); campo[k].nodo.classList.toggle('bco-calc', k === orden[2]); });
      gmf.nodo.lastChild.textContent = 'El banco cobra 4x1000' + (imp ? ' (' + plata(imp) + ')' : '');
      comoQueda(queda, [{ cuenta: cuenta.item(), suma: compra ? -v.cop - imp : v.cop }, { cuenta: w, suma: compra ? v.usdt : -v.usdt }], fecha.valor());
      if (!v.usdt || !v.cop) return;
      if (compra) {
        var base = Math.max(w.saldo, 0), hay = costo && base > 0, nuevo = hay ? (base * costo + v.cop) / (base + v.usdt) : v.cop / v.usdt;
        queda.appendChild(h('div', null, h('span', null, 'Costo promedio de sus USDT'), h('b', null, (hay ? tasaTxt(costo) + ' → ' : '') + tasaTxt(nuevo))));
      } else if (costo) {
        var gana = Math.round(v.cop - v.usdt * costo);
        queda.appendChild(h('div', null, h('span', null, 'Le costaron ' + tasaTxt(costo) + ' en promedio'), h('b', { class: gana < 0 ? 'negativo' : 'positivo' }, (gana < 0 ? 'Pierde ' : 'Gana ') + plata(Math.abs(gana)))));
      }
    }
    var m = ventana(UI.formulario({
      titulo: 'Comprar o vender USDT', texto: 'Guardar', accion: 'registrarCompraUsdt', alGuardar: o.alGuardar,
      cuerpo: [tipo.nodo, h('div', { class: 'campos' }, campo.usdt.nodo, campo.tasa.nodo, campo.cop.nodo), cajaCuenta, wallets.length > 1 ? wallet.nodo : null, gmf.nodo,
        h('div', { class: 'campos' }, fecha.nodo, tercero.nodo), nota.nodo, queda],
      datos: function () {
        var v = valores(), d = { tipo: tipo.valor(), cuenta_id: cuenta.valor(), wallet_id: wallet.valor(), usdt: v.usdt, fecha: fecha.valor(), tercero: tercero.valor(), nota: nota.valor() };
        UI.falta(!v.usdt || !v.tasa || !v.cop, 'Escriba dos de los tres: USDT, tasa o pesos. El otro se calcula solo.');
        if (orden[2] === 'cop') d.tasa = v.tasa; else d.cop = v.cop; // si escribió los pesos, valen los pesos exactos
        if (d.tipo === 'compra') d.gmf = gmf.valor();
        return d;
      }
    }));
    deTipo(); siDado(gmf, o.gmf);
    pintar();
    return m;
  }

  // ---------- detalle y anulación ----------
  /** Dónde se corrige lo que nació en otra parte: [de qué viene, dónde, botón, abrir(ctx, mov, alCambiar)]. */
  var ORIGEN = {
    abono: ['un abono', 'Cartera › Abonos', 'Ver el abono', function (ctx, m, alCambiar) { Abonos.abrir(ctx, m.ref_id, { alCambiar: alCambiar }); }],
    devolucion_cliente: ['una devolución a un cliente', 'Cartera › Abonos', 'Ver la devolución', function (ctx, m, alCambiar) { Abonos.verDevolucion(ctx, m.ref_id, { alCambiar: alCambiar }); }],
    gasto: ['un gasto', 'Finanzas › Gastos', 'Ver el gasto', function (ctx, m, alCambiar) { Gastos.abrir(ctx, m.ref_id, { alCambiar: alCambiar }); }],
    pago_proveedor: ['un pago a proveedor', 'Compras › Por pagar', 'Ver el pago', function (ctx, m) { ctx.ir('compras', 'porpagar', { pago: m.ref_id }); }],
    reparacion: ['un servicio técnico', 'la ficha del equipo', 'Ver el equipo', function (ctx, m, alCambiar) { if (m.equipo_id) Equipos.ficha(ctx, { id: m.equipo_id }, { alCambiar: alCambiar }); else ctx.ir('inventario', 'servicio'); }],
    prestamo: ['un préstamo', 'Finanzas › Plan de capital', 'Ver el préstamo', function (ctx, m) { ctx.ir('finanzas', 'plan', m.ref_tipo === 'prestamos' ? { prestamo: m.ref_id, ver: 'pagos' } : { pago: m.ref_id }); }]
  };
  /** Qué pasa al anular cada clase de movimiento. */
  function alAnular(m) {
    if (m.tipo === 'traslado') return 'Se anulan las dos partes: la plata vuelve a la cuenta de donde salió.';
    if (m.tipo === 'compra_usdt') return 'Se anula la compra completa: vuelven los pesos y salen los USDT.';
    if (m.tipo === 'venta_usdt') return 'Se anula la venta completa: vuelven los USDT y salen los pesos.';
    if (m.tipo === 'gmf') return 'Se quita este 4x1000 y su gasto; la salida que lo generó queda igual.';
    if (m.tipo === 'ajuste') return 'Se anula el ajuste que se hizo al conciliar: la diferencia con el banco vuelve a aparecer.';
    return 'Deja de contar en el saldo' + (m.monto < 0 ? ', junto con su 4x1000 si lo tuvo' : '') + '.';
  }
  function anular(m, alGuardar) {
    var gmf = m.tipo === 'gmf';
    ventana(UI.pedirMotivo({
      titulo: gmf ? 'Quitar este 4x1000' : 'Anular movimiento', boton: gmf ? 'Quitar' : 'Anular', accion: 'anularMovimiento', alGuardar: alGuardar,
      texto: m.detalle + ' (' + conSigno(m.monto, m.moneda) + ', ' + U.fecha(m.fecha) + '). ' + alAnular(m), datos: function (motivo) { return { id: m.id, motivo: motivo }; }
    }));
  }
  /** Detalle de un movimiento. alCambiar(mov anulado, respuesta); o alCambiar(null) si se cambió en otra parte. */
  function verMovimiento(ctx, m, alCambiar) {
    var v = ventana(U.modal(m.tipo_texto)), otra = m.anulable ? null : ORIGEN[m.tipo];
    v.cuerpo.appendChild(h('div', { class: 'bco-valor ' + (m.monto < 0 ? 'negativo' : 'positivo') }, conSigno(m.monto, m.moneda)));
    v.cuerpo.appendChild(UI.datos([
      ['De qué es', m.detalle], ['Fecha', U.fecha(m.fecha)], ['Cuenta', m.cuenta], m.moneda === 'USDT' ? ['En pesos', plata(m.monto_cop) + (m.tasa ? ' (a ' + tasaTxt(m.tasa) + ')' : '')] : null,
      m.saldo === null ? null : ['Saldo después', plata(m.saldo, m.moneda)], ['Conciliación', m.antes_del_saldo ? 'No hace falta' : m.conciliado ? 'Conciliado con el banco' : 'Sin conciliar'], ['Registró', m.usuario]
    ]));
    if (m.antes_del_saldo) v.cuerpo.appendChild(U.aviso('info', 'Es anterior al saldo inicial de ' + m.cuenta + ': queda anotado, pero no mueve el saldo.'));
    if (m.anulable) {
      v.cuerpo.appendChild(h('p', { class: 'nota' }, m.tipo === 'gmf' ? 'Si el banco no lo cobró, quítelo: el saldo y los gastos se corrigen solos.' : 'Si algo quedó mal, anúlelo y vuelva a registrarlo.'));
      v.pie.appendChild(boton(m.tipo === 'gmf' ? 'Quitar este 4x1000' : 'Anular', 'btn-peligro', 'anular', function () { v.cerrar(); anular(m, function (r) { alCambiar(m, r); }); }));
    } else if (otra) {
      v.cuerpo.appendChild(U.aviso('info', 'Viene de ' + (m.tipo === 'pago_proveedor' && m.monto > 0 ? 'una devolución de un proveedor' : otra[0]) + ': se corrige o se anula en ' + otra[1] + ', y aquí cambia solo.'));
      v.pie.appendChild(boton(otra[2], 'btn-pri', 'ir-origen', function () { v.cerrar(); otra[3](ctx, m, function () { alCambiar(null); }); }));
    } else v.cuerpo.appendChild(U.aviso('info', 'Nació en otra parte de la app: se anula allá y aquí cambia solo.'));
    return v;
  }

  // ---------- pantalla: bancos y caja ----------
  /** Clases para filtrar: solo se ofrecen las que hay en el periodo. */
  var CLASES = [['abono', 'Abonos y ventas', ['abono']], ['devolucion', 'Devoluciones a clientes', ['devolucion_cliente']], ['pago', 'Pagos a proveedores', ['pago_proveedor']], ['gasto', 'Gastos y 4x1000', ['gasto', 'gmf']], ['usdt', 'Compra y venta de USDT', ['compra_usdt', 'venta_usdt']],
    ['traslado', 'Entre cuentas', ['traslado']], ['prestamo', 'Préstamos', ['prestamo']], ['reparacion', 'Servicio técnico', ['reparacion']], ['otros', 'Aportes, retiros y ajustes', ['ingreso', 'retiro', 'ajuste']]];
  var INTERNOS = ['traslado', 'compra_usdt', 'venta_usdt'];
  /** Periodo que trae la ruta (?desde=…&hasta=…). Si es justo una semana, un mes o un año, se sigue moviendo con las flechas. */
  function periodoRuta(q) {
    var es = function (f) { return /^\d{4}-\d\d-\d\d$/.test(f || '') && !isNaN(Date.parse(f)); };
    if (!es(q.desde) || !es(q.hasta) || q.desde > q.hasta) return { tipo: 'mes' };
    var justo = ['semana', 'mes', 'anio'].filter(function (t) { var r = UI.rango(t, q.desde); return r.desde === q.desde && r.hasta === q.hasta; })[0];
    return { tipo: justo || 'periodo', desde: q.desde, hasta: q.hasta };
  }

  Pantallas.S.bancos = function (ctx) {
    var est = { c: ctx.params.c || '', tab: 'movs', texto: '', clase: '', pend: false, ver: POR_TANDA, bajar: false }, dc = null, dm = null, du = null, turno = 0, tabs = null;
    var msg = h('div', { class: 'mensajes' }), tarjetas = h('div', { class: 'bco-cuentas' }), cab = h('div', { class: 'pila' }), cuerpo = h('div', { class: 'pila' }), panel = null;
    // Controles fijos: no se rehacen al filtrar, para no perder el cursor ni cerrar el teclado del celular.
    var periodo = UI.periodo(Object.assign(periodoRuta(ctx.params), { alCambiar: function () { est.ver = POR_TANDA; ruta(); cargar(); } }));
    var busca = UI.buscador('Buscar movimientos', function (t) { est.texto = t; filtrar(); });
    var clase = UI.campoLista('Mostrar', [], { alCambiar: function (v) { est.clase = v; filtrar(); } });
    var pend = UI.casilla('Solo sin conciliar', false, function (v) { est.pend = v; filtrar(); });
    var filtros = h('div', { class: 'bco-filtros' }, h('label', { class: 'campo' }, 'Buscar', busca.input), clase.nodo, pend.nodo);

    function cuenta() { return dc && est.c ? porId(dc.cuentas, est.c) : null; }
    /** Deja en la dirección la cuenta y el periodo que se están viendo: al volver de otra pantalla se sigue en lo mismo. */
    function ruta() {
      var r = periodo.valor(), mes = UI.rango('mes', U.hoyISO()), otro = r.desde !== mes.desde || r.hasta !== mes.hasta;
      ctx.ir('finanzas', 'bancos', { c: est.c, desde: otro ? r.desde : '', hasta: otro ? r.hasta : '' }, true);
    }
    ctx.releer = cargar;
    /** Las cuentas y lo de la pestaña abierta, a la vez. Si entre tanto se pidió otra cosa, la respuesta vieja se descarta. */
    function cargar() {
      var mio = ++turno, r = periodo.valor(), usdt = est.tab === 'usdt';
      dm = du = null; // lo de otras fechas u otra cuenta no se vuelve a pintar bajo el título de estas
      cargando(cuerpo);
      return Promise.all([leerCuentas(), usdt ? UI.leer('listarComprasUsdt', { cuenta_id: est.c, desde: r.desde, hasta: r.hasta }) : UI.leer('getMovimientos', { cuenta_id: est.c, desde: r.desde, hasta: r.hasta })]).then(function (d) {
        if (mio !== turno) return;
        dc = d[0]; if (usdt) du = d[1]; else dm = d[1];
        if (est.c && !cuenta()) est.c = '';
        if (!tabs) armar();
        segunCuentas(); pintarCuentas();
        if (usdt) cabUsdt(); else cabMovs();
        pintarFilas();
        if (est.bajar && window.innerWidth <= 640) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
        est.bajar = false;
      }, function (e) {
        if (mio !== turno) return;
        if (!tabs && est.c && e.code === 'VALIDATION') { est.c = ''; return cargar(); } // un enlace a una cuenta que ya no existe
        if (tabs) fallo(cuerpo, e, cargar); else P.fallo(ctx, e);
      });
    }
    function elegir(id) {
      if (est.c === id && est.tab === 'movs') return;
      est.c = id; est.ver = POR_TANDA; est.clase = est.texto = busca.input.value = ''; est.pend = false; pend.poner(false); est.bajar = !!id;
      U.vaciar(cab); ruta(); pintarCuentas(); // el título y "Conciliar esta cuenta" eran de la otra
      if (est.tab === 'movs' || !id) cargar(); else tabs.ver('movs'); // una cuenta abre sus movimientos; "En total" deja la pestaña que esté
    }
    function verTodas() { return boton('Ver todas las cuentas', 'btn-peq', 'todas', function () { elegir(''); }); }

    function tarjeta(id, nombre, saldo, clase, notas) {
      return h('button', { type: 'button', class: 'bco-cuenta ' + clase, 'data-cuenta': id || 'todas', 'aria-pressed': est.c === id ? 'true' : 'false', onClick: function () { elegir(id); } },
        h('span', { class: 'bco-nom' }, nombre), h('b', { class: 'bco-saldo' }, saldo), notas.filter(Boolean).map(function (n) { return h('small', null, n); }));
    }
    function pintarCuentas() {
      var usdt = deMoneda(activas(dc), 'USDT').length, foco = tarjetas.contains(document.activeElement);
      U.vaciar(tarjetas).appendChild(tarjeta('', 'En total', plata(dc.total_cop), 'bco-total', [usdt ? 'Con USDT a ' + tasaTxt(dc.tasa) + ' hoy' : '', est.c ? 'Toque para ver todas' : '']));
      dc.cuentas.filter(function (c) { return c.activa || c.saldo || c.id === est.c; }).sort(function (a, b) { return (b.activa ? 1 : 0) - (a.activa ? 1 : 0); }).forEach(function (c) {
        var u = c.ultima_conciliacion;
        tarjetas.appendChild(tarjeta(c.id, c.nombre, plata(c.saldo, c.moneda), (c.saldo < 0 ? 'bco-rojo ' : '') + (c.activa ? '' : 'bco-fuera'), [
          c.moneda === 'USDT' ? 'Hoy valen ' + plata(c.saldo_cop) : '', c.costo_usdt_promedio ? 'Costo promedio ' + tasaTxt(c.costo_usdt_promedio) : '',
          !c.activa ? 'Desactivada' + (c.saldo ? ', pero todavía tiene plata' : '') : c.saldo < 0 ? 'En negativo: revise si falta una entrada' : c.sin_conciliar ? c.sin_conciliar + ' sin conciliar' : u ? 'Conciliada al ' + U.fecha(u.fecha) + (u.diferencia ? ', con diferencia' : '') : 'Sin movimientos'
        ]));
      });
      if (foco) tarjetas.querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); // quien usa el teclado sigue donde estaba
    }

    // ----- después de guardar -----
    function deNuevo() { tarjetas.classList.add('rs-viejo'); cargar(); } // los saldos de antes se ven apagados hasta que lleguen los de ahora
    function guardado(texto, aviso, pasos) { listo(msg, texto, aviso, pasos); deNuevo(); }
    function base(extra) {
      var b = Object.assign({ cuentas: activas(dc), cuenta_id: est.c }, extra);
      b.tasa = b.tasa || dc.tasa;
      return b;
    }
    function mover(tipo, previo) {
      var entra = tipo === 'ingreso';
      registrar(ctx, base(Object.assign({
        tipo: tipo, alOtro: deNuevo,
        alGuardar: function (m) {
          guardado((entra ? 'Entraron ' : 'Salieron ') + plata(Math.abs(m.monto), m.moneda) + (entra ? ' a ' : ' de ') + m.cuenta + ': ' + m.detalle + '.', m.aviso, [{ texto: entra ? 'Registrar otra entrada' : 'Registrar otra salida', clic: function () { mover(tipo, { cuenta_id: m.cuenta_id }); } }]);
        }
      }, previo)));
    }
    function traslado(previo) {
      pasar(ctx, base(Object.assign({
        origen_id: est.c,
        alGuardar: function (r, d) {
          var a = porId(dc.cuentas, d.origen_id), b = porId(dc.cuentas, d.destino_id);
          guardado('Pasaron ' + plata(d.monto, a.moneda) + ' de ' + a.nombre + ' a ' + b.nombre + '.', r.aviso, [{ texto: 'Pasar más plata', clic: function () { traslado({ origen_id: a.id, destino_id: b.id }); } }]);
        }
      }, previo)));
    }
    function comprar(previo) {
      comprarUsdt(ctx, base(Object.assign({
        alGuardar: function (r) {
          var compra = r.tipo === 'compra', dif = r.diferencia_cop;
          guardado((compra ? 'Compra guardada: ' : 'Venta guardada: ') + plata(r.usdt, 'USDT') + ' a ' + tasaTxt(r.tasa) + ' (' + plata(r.cop) + '). ' +
            (compra ? 'Sus USDT quedan a ' + tasaTxt(r.costo_usdt_promedio) + ' en promedio.' : dif ? (dif > 0 ? 'Ganó ' : 'Perdió ') + plata(Math.abs(dif)) + ' frente a lo que le costaron.' : ''), r.aviso,
          [compra ? { texto: 'Pagar a un proveedor', clic: function () { ctx.ir('compras', 'porpagar'); } } : null, { texto: 'Ver compras de USDT', clic: function () { if (est.c && est.c !== r.cuenta_id && est.c !== r.wallet_id) elegir(''); tabs.ver('usdt'); } }].filter(Boolean));
        }
      }, previo)));
    }
    /** Después de anular se ofrece registrarlo otra vez con los mismos datos (los da el servidor: las dos cuentas, la nota y si pagó 4x1000). m = null: se cambió en otra parte. */
    function anulado(m, r) {
      if (!m) { deNuevo(); return; }
      var otra = m.tipo === 'traslado' ? traslado : m.tipo === 'compra_usdt' || m.tipo === 'venta_usdt' ? comprar : function (d) { mover(m.tipo, d); };
      guardado((m.tipo === 'gmf' ? 'Se quitó: ' : 'Anulado: ') + m.detalle + '.', r.aviso, r.datos ? [{ texto: 'Registrarlo corregido', id: 'corregir', clic: function () { otra(r.datos); } }] : null);
    }

    // ----- movimientos -----
    function movs() {
      if (!dm) throw new Error('espere a que termine de cargar.'); // tocó Exportar mientras llegaban
      var tipos = (CLASES.filter(function (x) { return x[0] === est.clase; })[0] || [])[2];
      return dm.movimientos.filter(function (m) {
        if (tipos ? tipos.indexOf(m.tipo) < 0 : (est.clase === 'entro' && m.monto < 0) || (est.clase === 'salio' && m.monto > 0)) return false;
        return !(est.pend && (m.conciliado || m.antes_del_saldo)) && coincide(est.texto, [m.detalle, m.tipo_texto, m.cuenta, m.usuario, U.fecha(m.fecha), Math.abs(m.monto), plata(Math.abs(m.monto), m.moneda)]);
      });
    }
    /** Entradas y salidas de lo que se ve. Con todas las cuentas no se suma lo que pasó de una a otra (salvo que se esté filtrando justo eso). */
    function sumar(l) {
      var c = cuenta(), moneda = c ? c.moneda : 'COP', s = { entro: 0, salio: 0, moneda: moneda, internos: 0 };
      l.forEach(function (m) {
        if (m.antes_del_saldo) return;
        if (!c && INTERNOS.indexOf(m.tipo) >= 0 && est.clase !== 'traslado' && est.clase !== 'usdt') { s.internos++; return; }
        var v = c ? m.monto : m.monto_cop;
        if (v > 0) s.entro += v; else s.salio -= v;
      });
      s.entro = redondo(s.entro, moneda); s.salio = redondo(s.salio, moneda);
      return s;
    }
    function hojaMovs() {
      var c = cuenta();
      return [{ nombre: 'Movimientos', encabezados: ['Fecha', 'Cuenta', 'Tipo', 'De qué es', 'Entró', 'Salió', 'Moneda'].concat(c ? ['Saldo'] : [], ['Tasa', 'En pesos', 'Conciliado', 'Registró']),
        filas: movs().reverse().map(function (m) { // en Excel va del más viejo al más nuevo, para seguir el saldo
          return [m.fecha, m.cuenta, m.tipo_texto, m.detalle, m.monto > 0 ? m.monto : '', m.monto < 0 ? -m.monto : '', m.moneda].concat(c ? [P.nv(m.saldo)] : [], [P.nv(m.tasa), m.monto_cop, m.conciliado ? 'Sí' : 'No', m.usuario]);
        }) }];
    }
    function cabMovs() {
      var c = cuenta(), hay = {};
      U.vaciar(cab).appendChild(P.titulo(c ? c.nombre : 'Todas las cuentas', 'movimientos', hojaMovs));
      if (c) {
        cab.appendChild(h('div', { class: 'acciones' }, c.activa ? boton('Conciliar esta cuenta', 'btn-peq', 'conciliar', function () { ctx.ir('finanzas', 'conciliar', { c: c.id }); }) : null, verTodas()));
      }
      dm.movimientos.forEach(function (m) { hay[m.tipo] = true; });
      clase.opciones([{ id: '', texto: 'Todo' }, { id: 'entro', texto: 'Solo lo que entró' }, { id: 'salio', texto: 'Solo lo que salió' }].concat(CLASES.filter(function (x) { return x[0] === est.clase || x[2].some(function (t) { return hay[t]; }); }).map(function (x) { return { id: x[0], texto: x[1] }; })), est.clase);
    }
    function cuerpoMovs() {
      var c = cuenta(), l = movs(), s = sumar(l), filtrando = !!(est.texto || est.clase || est.pend), r = periodo.valor(), donde = r.texto, con = c && !filtrando;
      function kpi(t, n) { return P.kpi(t, plata(n, s.moneda)); }
      U.vaciar(cuerpo).appendChild(c && dm.saldo_final === null ? U.aviso('info', 'Este periodo es anterior al saldo inicial de ' + c.nombre + ' (' + U.fecha(c.fecha_saldo) + '): lo que haya queda anotado, pero no mueve el saldo.') :
        h('div', { class: 'kpis bco-kpis' }, con ? kpi(c.fecha_saldo && c.fecha_saldo >= r.desde ? 'Saldo inicial' : 'Saldo al empezar', dm.saldo_anterior) : null, kpi('Entró', s.entro), kpi('Salió', s.salio), con ? kpi('Saldo al final', dm.saldo_final) : null));
      if (s.internos) cuerpo.appendChild(h('p', { class: 'nota' }, 'Lo que pasó de una cuenta suya a otra, y la compra y venta de USDT, está en la lista pero no se suma aquí.'));
      cuerpo.appendChild(h('div', { class: 'bco-movs' }, P.tabla([
        { t: 'Fecha', v: function (m) { return U.fecha(m.fecha); }, cls: 'bco-f' },
        { t: 'De qué es', v: function (m) { return m.detalle; }, prin: true, cls: 'bco-d' },
        c ? null : { t: 'Cuenta', v: function (m) { return m.cuenta; }, cls: 'bco-c' },
        { t: 'Conciliación', v: function (m) { return m.antes_del_saldo ? 'Antes del saldo inicial' : m.conciliado ? 'Conciliado' : 'Sin conciliar'; }, cls: 'bco-e' },
        { t: 'Valor', v: function (m) { return h('span', { class: m.monto < 0 ? 'negativo' : 'positivo' }, conSigno(m.monto, m.moneda)); }, n: true, cls: 'bco-v' },
        c ? { t: 'Saldo', v: function (m) { return m.saldo === null ? 'No suma' : plata(m.saldo, m.moneda); }, n: true, cls: 'bco-s' } : null
      ].filter(Boolean), l.slice(0, est.ver), {
        clic: function (m) { verMovimiento(ctx, m, anulado); },
        vacio: filtrando ? 'Nada coincide con lo que está filtrando en ' + donde + '.' : 'No hay movimientos en ' + donde + '. Use las flechas para ver otro periodo, o los botones de arriba para registrar.'
      })));
      agregar(verMas(l.length, est.ver, masFilas));
    }

    // ----- compras de USDT -----
    function ops() { if (!du) throw new Error('espere a que termine de cargar.'); return du.operaciones.filter(function (o) { return coincide(est.texto, [nombreOp(o), o.cuenta, o.wallet, o.tercero, o.nota, U.fecha(o.fecha), o.usdt, o.cop, plata(o.cop), tasaTxt(o.tasa)]); }); }
    function nombreOp(o) { return (o.tipo === 'venta' ? 'Venta de ' : 'Compra de ') + plata(o.usdt, 'USDT'); }
    function cabUsdt() {
      var c = cuenta();
      U.vaciar(cab).appendChild(P.titulo('Compras y ventas' + (c ? ' de ' + c.nombre : ''), 'usdt', function () {
        return [{ nombre: 'USDT', encabezados: ['Fecha', 'Operación', 'USDT', 'Tasa', 'Pesos', 'Cuenta', 'Wallet', 'A quién', 'Nota', 'Registró'], filas: ops().map(function (o) { return [o.fecha, o.tipo === 'venta' ? 'Venta' : 'Compra', o.usdt, o.tasa, o.cop, o.cuenta, o.wallet, o.tercero, o.nota, o.usuario]; }) }];
      }));
      if (c) cab.appendChild(h('div', { class: 'acciones' }, verTodas()));
    }
    function cuerpoUsdt() {
      var l = ops(), donde = periodo.valor().texto, n = du.operaciones.filter(function (o) { return o.tipo === 'compra'; }).length;
      U.vaciar(cuerpo).appendChild(h('div', { class: 'kpis bco-kpis' }, P.kpi('Compró', plata(du.usdt_comprado, 'USDT'), plural(n, 'compra', 'compras')), P.kpi('Pagó', plata(du.cop_comprado)), P.kpi('Tasa promedio de compra', du.tasa_promedio ? tasaTxt(du.tasa_promedio) : '—'),
        du.usdt_vendido ? P.kpi('Vendió', plata(du.usdt_vendido, 'USDT'), 'A ' + tasaTxt(du.tasa_promedio_venta) + ' en promedio') : null));
      cuerpo.appendChild(h('div', { class: 'bco-movs' }, P.tabla([
        { t: 'Fecha', v: function (o) { return U.fecha(o.fecha); }, cls: 'bco-f' }, { t: 'Operación', v: nombreOp, prin: true, cls: 'bco-d' }, { t: 'A quién', v: function (o) { return o.tercero || h('span'); }, cls: 'bco-q' },
        { t: 'Cuenta', v: function (o) { return o.cuenta; }, cls: 'bco-c' }, { t: 'Tasa', v: function (o) { return 'a ' + tasaTxt(o.tasa); }, n: true, cls: 'bco-e' }, { t: 'Pesos', v: function (o) { return plata(o.cop); }, n: true, cls: 'bco-v' }
      ], l.slice(0, est.ver), { clic: verOp, vacio: est.texto ? 'Nada coincide con la búsqueda en ' + donde + '.' : 'No hay compras de USDT' + (cuenta() ? ' de ' + cuenta().nombre : '') + ' en ' + donde + '. Toque "Comprar o vender USDT" para registrar una.' })));
      agregar(verMas(l.length, est.ver, masFilas));
    }

    function verOp(o) {
      var venta = o.tipo === 'venta', v = ventana(U.modal(venta ? 'Venta de USDT' : 'Compra de USDT'));
      v.cuerpo.appendChild(h('div', { class: 'bco-valor' }, plata(o.usdt, 'USDT')));
      v.cuerpo.appendChild(UI.datos([['Tasa', tasaTxt(o.tasa)], [venta ? 'Recibió' : 'Pagó', plata(o.cop)], ['Fecha', U.fecha(o.fecha)], [venta ? 'Entraron a' : 'Salieron de', o.cuenta], ['Wallet', o.wallet], [venta ? 'Le vendió a' : 'Le compró a', o.tercero], ['Nota', o.nota], ['Registró', o.usuario]]));
      v.cuerpo.appendChild(h('p', { class: 'nota' }, 'Si algo quedó mal, anúlela y vuelva a registrarla.'));
      v.pie.appendChild(boton('Anular', 'btn-peligro', 'anular', function () {
        var m = { id: o.id, tipo: venta ? 'venta_usdt' : 'compra_usdt', detalle: nombreOp(o) + ' a ' + tasaTxt(o.tasa), monto: venta ? o.cop : -o.cop, moneda: 'COP', fecha: o.fecha };
        v.cerrar(); anular(m, function (r) { anulado(m, r); });
      }));
    }

    function agregar(n) { if (n) cuerpo.appendChild(n); }
    function masFilas() { est.ver += POR_TANDA; pintarFilas(); }
    function filtrar() { est.ver = POR_TANDA; pintarFilas(); }
    function pintarFilas() { if (est.tab === 'usdt') { if (du) cuerpoUsdt(); } else if (dm) cuerpoMovs(); }

    function signo(t) { return h('span', { class: 'bco-signo', 'aria-hidden': 'true' }, t); }
    var falta = conPasos('adv', 'Todavía no ha puesto los saldos iniciales: sin ellos, lo de aquí no coincide con el banco.', [{ texto: 'Poner saldos iniciales', clase: 'btn-pri', id: 'saldos', clic: function () { ctx.ir('finanzas', 'medios', { saldos: 1 }); } }]), nada = sinCuentas(ctx);
    var botones = h('div', { class: 'bco-botones' }, boton([signo('＋'), 'Entró plata'], 'btn-grande', 'entro', function () { mover('ingreso'); }), boton([signo('−'), 'Salió plata'], 'btn-grande', 'salio', function () { mover('retiro'); }),
      boton([signo('⇄'), 'Pasar entre cuentas'], 'btn-grande', 'pasar', function () { traslado(); }), boton([signo('$'), 'Comprar o vender USDT'], 'btn-grande', 'usdt', function () { comprar(); }));
    /** Lo de arriba depende de las cuentas que haya, y pueden cambiar con la pantalla abierta. */
    function segunCuentas() {
      var l = activas(dc);
      tarjetas.classList.remove('rs-viejo');
      falta.classList.toggle('oculto', !l.some(sinSaldo) || !!dc.fecha_saldos_iniciales);
      nada.classList.toggle('oculto', !!l.length);
      [tarjetas, botones].forEach(function (n) { n.classList.toggle('oculto', !l.length); });
    }
    function armar() {
      function pestana(id) {
        return function (cont) {
          est.tab = id; est.ver = POR_TANDA;
          filtros.classList.toggle('bco-solo', id === 'usdt'); // en las compras de USDT solo hace falta buscar
          busca.input.placeholder = id === 'usdt' ? 'Vendedor, valor o nota' : 'Cliente, gasto, valor…';
          panel = h('section', { class: 'card pila bco-panel' }, cab, periodo.nodo, filtros, cuerpo);
          cont.appendChild(panel);
          if (tabs) cargar();
        };
      }
      tabs = UI.pestanas([{ id: 'movs', texto: 'Movimientos', pintar: pestana('movs') }, { id: 'usdt', texto: 'Compras de USDT', pintar: pestana('usdt') }]);
      U.vaciar(ctx.root).appendChild(h('div', { class: 'bco' }, msg, falta, tarjetas, nada, botones, tabs.nodo));
    }

    P.cargando(ctx.root);
    return cargar();
  };

  // ---------- pantalla: medios de pago ----------
  /** ¿Le falta decir con cuánto empezó? (con cero también cuenta: tiene la fecha) */
  function sinSaldo(c) { return !c.fecha_saldo; }
  /** Crear o cambiar un medio de pago. c: cuenta o null. alGuardar(cuenta). dia: solo se pide su saldo inicial, y se propone ese día. */
  function editarCuenta(c, tasaHoy, alGuardar, dia) {
    var fijo = !!c && c.con_movimientos, tocoGmf = !!c, antes = c && c.fecha_saldo ? c.saldo_inicial : null;
    var tipos = Object.keys(TIPOS).filter(function (t) { return !fijo || (t === 'wallet') === (c.moneda === 'USDT'); });
    var nombre = UI.campoTexto('Nombre', { valor: c ? c.nombre : '', max: 60, ejemplo: 'Ej.: Nequi, Davivienda, Datáfono' });
    var tipo = UI.segmento('¿Qué es?', tipos.map(function (t) { return { id: t, texto: TIPOS[t] }; }), { valor: c ? c.tipo : 'banco', conEtiqueta: true, alCambiar: deTipo });
    var moneda = h('p', { class: 'nota' });
    var gmf = UI.casilla('Cobra 4x1000 en cada salida', c ? c.gmf : true, function () { tocoGmf = true; });
    var gmfCaja = h('div', { class: 'pila bco-junto' }, gmf.nodo, h('p', { class: 'nota' }, 'Por cada salida se anota el 4 por mil como gasto financiero, para que cuadre con el banco.'));
    // Sin fecha todavía: al escribir el saldo se propone hoy, y al borrarlo se quita, para no mover la cuenta de día sin querer. El día que eligió la persona no se toca.
    var propuso = false, saldo = UI.campoDinero(c ? 'Saldo inicial' : '¿Cuánto tiene? (opcional)', { valor: antes, moneda: c ? c.moneda : 'COP', negativo: true, alCambiar: function (v) {
      if (!c || dia || !sinSaldo(c)) return;
      if (v !== null && !fecha.valor()) { propuso = true; fecha.poner(U.hoyISO()); } else if (v === null && propuso) { propuso = false; fecha.poner(''); }
    } });
    var fecha = UI.campoFecha('Al empezar el día', { valor: dia || (c ? c.fecha_saldo : ''), vacia: !!c, alCambiar: function () { propuso = false; } }), tasa = UI.campoDinero('Tasa a la que compró esos USDT', { decimales: 2, valor: c && c.tasa_inicial ? c.tasa_inicial : tasaHoy });
    var nota = UI.campoTexto('Nota (opcional)', { valor: c ? c.nota : '', max: 200, ejemplo: 'Ej.: número de cuenta, quién la maneja' });
    function deTipo() {
      var w = tipo.valor() === 'wallet';
      saldo.moneda(w ? 'USDT' : 'COP'); tasa.nodo.classList.toggle('oculto', !w); gmfCaja.classList.toggle('oculto', w);
      if (!tocoGmf) gmf.poner(tipo.valor() === 'banco');
      moneda.textContent = (w ? 'Maneja USDT.' : 'Maneja pesos.') + (fijo ? ' La moneda no se puede cambiar porque ya tiene movimientos.' : '');
    }
    deTipo();
    var campos = h('div', { class: 'campos' }, saldo.nodo, fecha.nodo, tasa.nodo);
    return ventana(UI.formulario({
      titulo: dia ? 'Saldo inicial de ' + c.nombre : c ? 'Modificar ' + c.nombre : 'Agregar medio de pago', accion: 'guardarCuenta', alGuardar: alGuardar,
      cuerpo: dia ? [h('p', { class: 'bco-texto' }, 'Escriba cuánta plata había al empezar ese día, antes del primer movimiento.' + (c.moneda === 'COP' ? ' Sin los centavos.' : '')), campos] : [nombre.nodo, h('div', { class: 'pila bco-junto' }, tipo.nodo, moneda), gmfCaja, campos, nota.nodo],
      datos: function () {
        var w = tipo.valor() === 'wallet', s = saldo.valor(), d = { nombre: nombre.valor(), tipo: tipo.valor(), moneda: w ? 'USDT' : 'COP', gmf: !w && gmf.valor(), nota: nota.valor() };
        UI.falta(!d.nombre, 'Escriba el nombre.'); UI.falta(dia && s === null, 'Escriba el saldo (0 si no tenía nada).');
        if (c) d.id = c.id;
        // El saldo inicial solo se manda si cambió: así no pregunta por las conciliaciones al corregir un nombre.
        if (s !== antes || (c && (fecha.valor() !== c.fecha_saldo || (w && s && tasa.valor() !== c.tasa_inicial)))) {
          UI.falta(s !== null && !fecha.valor(), 'Escriba de qué día es ese saldo.');
          UI.falta(w && s && !tasa.valor(), 'Escriba a qué tasa compró esos USDT.');
          d.saldo_inicial = s || 0; d.fecha_saldo = fecha.valor();
          if (w && s) d.tasa_inicial = tasa.valor();
        }
        return d;
      }
    }));
  }

  /**
   * Asistente de saldos iniciales: una sola fecha y el saldo de cada cuenta ese día.
   * La cuenta que se agregó después con su propio día se queda como está, salvo que se le escriba otro saldo aquí.
   */
  function saldosIniciales(d, alGuardar) {
    var dias = activas(d).map(function (c) { return c.fecha_saldo; }).filter(Boolean).sort(); // si ya puso saldos cuenta por cuenta, se propone el día más viejo: con uno posterior, el resumen dejaría ventas por fuera
    var dia = d.fecha_saldos_iniciales || dias[0] || '', total = h('b', { class: 'bco-saldo' }), fecha = UI.campoFecha('¿Desde qué día?', { valor: dia, alCambiar: function () { filas.forEach(deOtroDia); } });
    var filas = activas(d).map(function (c) {
      var f = { c: c, guardado: !!c.fecha_saldo, aparte: !!c.fecha_saldo && c.fecha_saldo !== dia }; // guardado: no se ha escrito otro saldo aquí
      function tocar() { f.guardado = f.aparte = false; deOtroDia(f); sumar(); }
      f.saldo = UI.campoDinero(c.nombre, { moneda: c.moneda, negativo: true, ejemplo: '0', valor: c.fecha_saldo ? c.saldo_inicial : null, alCambiar: tocar });
      deOtroDia(f);
      if (c.moneda === 'USDT') f.tasa = UI.campoDinero('Tasa a la que los compró', { decimales: 2, valor: c.tasa_inicial || d.tasa, alCambiar: tocar });
      return f;
    });
    /** Un saldo que era de otro día se dice en su renglón: si solo se mueve la fecha de arriba, cambiaría lo que la cuenta tiene hoy. */
    function deOtroDia(f) {
      var es = 'Es su saldo del ' + U.fecha(f.c.fecha_saldo);
      f.saldo.nota(!f.guardado || f.c.fecha_saldo === fecha.valor() ? '' : f.aparte ? es + ' y sigue contando desde ese día. Si lo cambia, pasa a contar desde el de arriba.' : es + '. Escriba cuánto había al empezar el día de arriba.');
    }
    function sumar() { total.textContent = plata(filas.reduce(function (s, f) { return s + (f.saldo.valor() || 0) * (f.tasa ? f.tasa.valor() || 0 : 1); }, 0)); }
    sumar();
    return ventana(UI.formulario({
      titulo: 'Saldos iniciales', texto: 'Guardar saldos iniciales', accion: 'guardarSaldosIniciales', alGuardar: alGuardar,
      cuerpo: [
        h('p', { class: 'bco-texto' }, 'Escriba cuánta plata había en cada cuenta al empezar ese día, antes del primer movimiento. Los pesos, sin centavos.'),
        h('ul', { class: 'bco-puntos' }, h('li', null, 'Desde ese día cuentan los saldos y el resumen del negocio.'), h('li', null, 'Lo anterior queda guardado, pero no mueve el saldo.')),
        fecha.nodo
      ].concat(filas.map(function (f) { return h('div', { class: 'campos' }, f.saldo.nodo, f.tasa ? f.tasa.nodo : null); }), [h('div', { class: 'bco-suma' }, h('span', null, 'En total'), total), h('p', { class: 'nota' }, 'La cuenta que deje vacía queda en cero.')]),
      datos: function () {
        UI.falta(!fecha.valor(), 'Escriba la fecha.');
        var van = filas.filter(function (f) { return !f.aparte || f.c.fecha_saldo === fecha.valor(); });
        UI.falta(!van.length, 'Escriba cuánto había ese día en al menos una cuenta.');
        return { fecha: fecha.valor(), saldos: van.map(function (f) {
          var x = { cuenta_id: f.c.id, saldo: f.saldo.valor() || 0 };
          if (f.tasa && x.saldo) { x.tasa = f.tasa.valor(); UI.falta(!x.tasa, 'Escriba a qué tasa compró los USDT de ' + f.c.nombre + '.'); }
          return x;
        }) };
      }
    }));
  }

  Pantallas.S.medios = function (ctx) {
    var msg = h('div', { class: 'mensajes' }), turno = 0; // si se guarda dos veces seguidas, solo vale la última respuesta
    function cargar() { var mio = ++turno; return leerCuentas().then(function (d) { if (mio === turno) pintar(d); }, function (e) { if (mio === turno) P.fallo(ctx, e); }); }
    ctx.releer = cargar;
    function hecho(texto, pasos) { listo(msg, texto, '', pasos); Array.prototype.forEach.call(ctx.root.querySelectorAll('.bco-medios, .bco-inactivas'), function (n) { n.classList.add('rs-viejo'); }); cargar(); } // apagados hasta que llegue lo de ahora
    function verMovs(c) { return boton('Ver movimientos', 'btn-peq', 'ver-movimientos', function () { ctx.ir('finanzas', 'bancos', { c: c.id }); }); }
    function nuevo(tasa) {
      editarCuenta(null, tasa, function (c) { hecho(c.nombre + ' quedó listo: ya aparece al vender, abonar, comprar y pagar.', [{ texto: 'Agregar otro', clic: function () { nuevo(tasa); } }]); });
    }
    function saldos(d) {
      saldosIniciales(d, function (r) { hecho('Saldos iniciales guardados desde el ' + U.fecha(r.fecha_saldos_iniciales) + '. Hoy hay ' + plata(r.total_cop) + ' en total.', [{ texto: 'Ver Bancos y caja', clic: function () { ctx.ir('finanzas', 'bancos'); } }]); });
    }
    function reactivar(c, texto, m) {
      return UI.botonGuardar(texto, { accion: 'guardarCuenta', clase: 'btn-peq', msg: m, datos: function () { return { id: c.id, activa: true }; }, alGuardar: function () { hecho(c.nombre + ' volvió a estar activo.'); } });
    }
    function tarjeta(d, c) {
      var usdt = c.moneda === 'USDT', m = h('div', { class: 'mensajes' }), sw = null;
      if (!usdt) { // el interruptor guarda de una vez
        sw = UI.botonGuardar('Cobra 4x1000: ' + (c.gmf ? 'sí' : 'no'), {
          accion: 'guardarCuenta', clase: 'bco-switch' + (c.gmf ? ' si' : ''), msg: m, datos: function () { return { id: c.id, gmf: !c.gmf }; },
          alGuardar: function (r) { hecho(r.nombre + (r.gmf ? ': desde ahora cada salida anota su 4x1000.' : ': las salidas nuevas ya no anotan 4x1000. Lo registrado antes queda igual.')); }
        });
        sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', c.gmf ? 'true' : 'false');
      }
      var quitar = UI.botonGuardar('Quitar', {
        accion: 'eliminarCuenta', clase: 'btn-peq btn-peligro', msg: m, datos: function () { return { id: c.id }; },
        // si tiene saldo, la pregunta la hace el servidor (con datos de antes no se sabe si lo tiene)
        antes: function () { return c.saldo && !U.deAntes() ? true : U.confirmar('Quitar ' + c.nombre, 'Deja de aparecer al vender, abonar y pagar. Su historia se conserva y lo puede reactivar cuando quiera.', 'Sí, quitarlo', true); },
        alGuardar: function () { hecho(c.nombre + ' quedó desactivado.', [reactivar(c, 'Deshacer', msg)]); }
      });
      return h('section', { class: 'card pila bco-medio', 'data-cuenta': c.id },
        h('div', { class: 'bco-medio-cab' }, h('h2', null, c.nombre), h('span', { class: 'sem info' }, (TIPOS[c.tipo] || 'Otro') + (usdt ? '' : ' en pesos'))),
        c.nota ? h('p', { class: 'nota' }, c.nota) : null, sw,
        UI.datos([['Saldo hoy', plata(c.saldo, c.moneda)], c.fecha_saldo ? ['Al empezar el ' + U.fecha(c.fecha_saldo), plata(c.saldo_inicial, c.moneda) + (c.tasa_inicial ? ' a ' + tasaTxt(c.tasa_inicial) : '')] : ['Saldo inicial', 'Sin poner']]), m,
        h('div', { class: 'acciones' }, boton('Modificar', 'btn-peq', 'editar', function () { editarCuenta(c, d.tasa, function (r) { hecho(r.nombre + ' quedó guardado.'); }); }), verMovs(c), quitar));
    }
    function inactiva(c) {
      var m = h('div', { class: 'mensajes' });
      return h('div', { class: 'bco-inactiva', 'data-cuenta': c.id }, h('div', null, h('b', null, c.nombre), h('div', { class: 'nota' }, (TIPOS[c.tipo] || 'Otro') + (c.saldo ? ' · quedó con ' + plata(c.saldo, c.moneda) : ''))),
        h('div', { class: 'acciones' }, verMovs(c), reactivar(c, 'Reactivar', m)), m);
    }
    function pintar(d) {
      var l = activas(d), fuera = d.cuentas.filter(function (c) { return !c.activa; }), f = d.fecha_saldos_iniciales, puestos = !l.some(sinSaldo), abierta = !!ctx.root.querySelector('.bco-inactivas[open]'); // puestos: los puso cuenta por cuenta
      U.vaciar(ctx.root).appendChild(h('div', { class: 'bco' }, msg,
        !l.length ? conPasos('info', 'Agregue los bancos, el efectivo y la wallet con los que cobra y paga. Después pone cuánta plata había en cada uno.') :
          conPasos(f ? 'info' : 'adv', f ? 'Los saldos y el resumen del negocio cuentan desde el ' + U.fecha(f) + '.' : puestos ? 'Todas las cuentas ya tienen su saldo. Falta confirmar desde qué día cuenta el resumen del negocio.' : 'Falta decir cuánta plata había en cada cuenta al empezar. Sin eso, los saldos no coinciden con el banco.',
            [{ texto: f ? 'Cambiar saldos iniciales' : puestos ? 'Confirmar el día' : 'Poner saldos iniciales', clase: f ? '' : 'btn-pri', id: 'saldos', clic: function () { saldos(d); } }]),
        h('div', { class: 'bco-crear' }, boton('＋ Agregar medio de pago', 'btn-pri btn-grande', 'nuevo-medio', function () { nuevo(d.tasa); }),
          deMoneda(l, 'COP').length ? h('p', { class: 'nota' }, 'Encienda "Cobra 4x1000" donde le descuentan el 4 por mil: cada salida lo anota sola como gasto financiero, y así cuadra con el banco.') : null),
        h('div', { class: 'bco-medios' }, l.map(function (c) { return tarjeta(d, c); })),
        fuera.length ? h('details', { class: 'card bco-inactivas', open: abierta }, h('summary', null, 'Desactivados (' + fuera.length + ')'), fuera.map(inactiva)) : null));
      if (ctx.params.saldos && ctx.root.isConnected) { ctx.params = {}; ctx.ir('finanzas', 'medios', {}, true); if (l.length) saldos(d); } // una sola vez: al ponerse al día no se vuelve a abrir, ni encima de otra pantalla
    }
    P.cargando(ctx.root);
    return cargar();
  };

  // ---------- pantalla: conciliar ----------
  /** Lo que se va marcando en cada cuenta: sigue ahí si sale a registrar algo y vuelve. {cuenta_id: {fecha, banco, marcados:{id:true}}} */
  var borradores = {};
  var SALDO_DE = { efectivo: 'Plata que contó en la caja', wallet: 'Saldo que dice la wallet', datafono: 'Saldo que dice el datáfono' };
  function saldoDe(c) { return SALDO_DE[c.tipo] || 'Saldo que dice el banco'; }
  /** La diferencia en palabras: positiva, el banco tiene más que la app; negativa, tiene menos. */
  function enPalabras(dif, moneda) { return !dif ? 'Cuadra' : (dif > 0 ? 'Faltan ' : 'Sobran ') + plata(Math.abs(dif), moneda) + ' en la app'; }

  Pantallas.S.conciliar = function (ctx) {
    var est = { c: ctx.params.c || '' }, dc = null, tabs, msg = h('div', { class: 'mensajes' });

    // ----- conciliar -----
    function hacer(cont) {
      var datos = null, turno = 0, porMarcar = {}, texto = '', ver = POR_TANDA; // porMarcar: lo que se registró desde aquí y se marca al volver ({id: true} o {'gastos:GA-…': true})
      var saldoCaja = h('div', { class: 'pila' }), cabLista = h('div', { class: 'tit-exportar' }), lista = h('div', { class: 'bco-lineas' }), pieLista = h('div');
      var busca = UI.buscador('Buscar en la lista…', function (t) { texto = t; ver = POR_TANDA; pintarLista(); }), tarjetaLista = h('section', { class: 'card pila bco-lista' }, cabLista, busca.nodo, lista, pieLista);
      var total = h('div', { class: 'total' }), resumen = h('div', { class: 'nota' }), errores = h('div', { class: 'mensajes' });
      var buscar = boton('Buscar la diferencia', '', 'buscar-dif', function () { buscarDiferencia(); });
      var barra = h('div', { class: 'barra-total bco-barra' }, errores, h('div', { class: 'bco-dif', role: 'status' }, total, resumen), h('div', { class: 'bco-barra-btn' }, buscar, botonConciliar('Guardar conciliación', 'btn-pri', errores)));

      function borrador() { return borradores[est.c]; }
      function cuenta() { return porId(dc.cuentas, est.c); }
      function moneda() { return cuenta().moneda; }
      function leer(id) { return UI.leer('getConciliacion', { cuenta_id: id, fecha: U.hoyISO() }); }

      P.cargando(cont);
      if (est.c || primera) leer(est.c || primera).then(null, function () { /* el error se muestra al volver a pedirla */ }); // las dos lecturas van a la vez: cuál es la cuenta lo decide la lista que llegue
      leerCuentas().then(function (d) {
        var l = activas(d);
        dc = d;
        if (!l.length) { U.vaciar(cont).appendChild(sinCuentas(ctx)); return; }
        if (!porId(l, est.c)) est.c = deEntrada(l);
        var cual = campoCuenta('¿Qué cuenta va a revisar?', l, { valor: est.c, alCambiar: function (id) { est.c = id; ctx.ir('finanzas', 'conciliar', { c: id }, true); U.vaciar(msg); cargar(); } });
        U.vaciar(cont).appendChild(h('div', { class: 'bco-conc' }, h('div', { class: 'bco-lado' }, h('section', { class: 'card pila' }, cual.nodo, saldoCaja), barra), tarjetaLista));
        cargar();
      }, function (e) { P.fallo(ctx, e); });

      /** Se trae todo lo pendiente hasta hoy; al cambiar la fecha del extracto se filtra aquí mismo. */
      function cargar() {
        var mio = ++turno, id = est.c;
        datos = null; barra.classList.add('oculto'); busca.nodo.classList.add('oculto');
        U.vaciar(saldoCaja); U.vaciar(cabLista); U.vaciar(pieLista); cargando(lista);
        leer(id).then(function (d) {
          if (mio !== turno) return;
          var b = borradores[id], vivos = {}, nuevos = {};
          datos = d; ver = POR_TANDA; texto = busca.input.value = '';
          if (!b) {
            b = borradores[id] = { fecha: U.hoyISO(), banco: null, marcados: {} };
            if (cuenta().tipo === 'efectivo') d.pendientes.forEach(function (m) { b.marcados[m.id] = true; }); // en la caja se cuenta la plata; no hay extracto línea por línea
          }
          d.pendientes.forEach(function (m) { vivos[m.id] = true; if (porMarcar[m.id] || porMarcar[m.ref_tipo + ':' + m.ref_id]) b.marcados[m.id] = nuevos[m.id] = true; });
          d.pendientes.forEach(function (m) { if (m.tipo === 'gmf' && nuevos[m.ref_id]) b.marcados[m.id] = true; }); // y el 4x1000 de lo que se acaba de registrar: el banco lo cobró con esa salida
          Object.keys(b.marcados).forEach(function (k) { if (!vivos[k]) delete b.marcados[k]; }); // lo que se anuló mientras tanto
          porMarcar = {};
          pintarSaldo(); pintarLista(); pintarBarra();
        }, function (e) { if (mio === turno) fallo(lista, e, cargar); });
      }

      /** Lo que se puede marcar hasta la fecha. El 4x1000 de un mismo día va en una sola línea, como lo muestra el banco. */
      function lineas() {
        var out = [], porDia = {};
        datos.pendientes.forEach(function (m) {
          if (m.fecha > borrador().fecha) return;
          var g = m.tipo === 'gmf' ? porDia[m.fecha] : null;
          if (g) { g.ids.push(m.id); g.monto += m.monto; g.texto = '4x1000 de ' + g.ids.length + ' salidas'; return; }
          g = { ids: [m.id], fecha: m.fecha, texto: m.detalle, monto: m.monto };
          if (m.tipo === 'gmf') porDia[m.fecha] = g;
          out.push(g);
        });
        return out;
      }
      function marcada(l) { return l.ids.every(function (id) { return borrador().marcados[id]; }); }
      function marcar(l, si) { l.ids.forEach(function (id) { if (si) borrador().marcados[id] = true; else delete borrador().marcados[id]; }); }
      /** {marcado: saldo según lo marcado, app: saldo con todo, n: marcados, quedan, dif: banco − marcado (null si falta el saldo)} */
      function cuentas() {
        var b = borrador(), r = { marcado: datos.saldo_conciliado, app: datos.saldo_conciliado, n: 0, quedan: 0 };
        lineas().forEach(function (l) { r.app += l.monto; if (marcada(l)) { r.marcado += l.monto; r.n += l.ids.length; } else r.quedan += l.ids.length; });
        r.marcado = redondo(r.marcado, moneda()); r.app = redondo(r.app, moneda());
        r.dif = b.banco === null ? null : redondo(b.banco - r.marcado, moneda());
        return r;
      }

      var ayuda = h('div');
      function pintarSaldo() {
        var c = cuenta(), b = borrador();
        var banco = UI.campoDinero(saldoDe(c), { moneda: c.moneda, valor: b.banco, negativo: true, nota: c.moneda === 'COP' && c.tipo !== 'efectivo' ? 'Sin los centavos' : '', alCambiar: function (n) { b.banco = n; pintarBarra(); } });
        var fecha = UI.campoFecha(c.tipo === 'efectivo' || c.moneda === 'USDT' ? 'Fecha' : 'Fecha del extracto', { valor: b.fecha, alCambiar: function (f) { if (!f) { fecha.poner(b.fecha); return; } b.fecha = f; ver = POR_TANDA; pintarLista(); pintarBarra(); } });
        banco.input.setAttribute('data-campo', 'saldo-banco');
        U.vaciar(saldoCaja).appendChild(h('div', { class: 'campos' }, banco.nodo, fecha.nodo)); saldoCaja.appendChild(ayuda);
      }
      /** Sin saldo inicial la diferencia no dice nada: se pone aquí mismo, sin perder lo escrito ni lo marcado. null si la cuenta no lo necesita. */
      function sinInicial(alTocar) {
        var c = cuenta(), u = datos.ultima;
        if (c.fecha_saldo || (u && !u.diferencia)) return null; // si ya cuadró una vez empezando en cero, así está bien
        return conPasos('adv', c.nombre + ' no tiene saldo inicial: la app empieza a contar en ' + plata(0, c.moneda) + '. Si ya tenía plata, póngalo antes de conciliar.', [{ texto: 'Poner saldo inicial', clase: 'btn-pri', id: 'saldo-inicial', clic: function () {
          if (alTocar) alTocar();
          var hecho = function () { listo(msg, 'Quedó el saldo inicial de ' + c.nombre + '. Ya puede conciliar.'); hacer(cont); };
          if (dc.fecha_saldos_iniciales) editarCuenta(c, dc.tasa, hecho, dc.fecha_saldos_iniciales); else saldosIniciales(dc, hecho);
        } }]);
      }
      /** Debajo del saldo: qué dice la app, o qué hay que corregir antes de seguir. */
      function pintarAyuda(r) {
        var c = cuenta(), b = borrador(), u = datos.ultima, m = moneda(), falta = sinInicial();
        U.vaciar(ayuda);
        if (falta) ayuda.appendChild(falta);
        if (u && b.fecha < u.fecha) ayuda.appendChild(U.aviso('adv', 'Ya concilió hasta el ' + U.fecha(u.fecha) + ': elija esa fecha o una posterior.'));
        else if (c.fecha_saldo && b.fecha < c.fecha_saldo) ayuda.appendChild(U.aviso('adv', 'El saldo inicial es del ' + U.fecha(c.fecha_saldo) + ': elija esa fecha o una posterior.'));
        else if (r.quedan && b.banco === r.app) ayuda.appendChild(conPasos('ok', 'La app tiene ese mismo saldo.', [{ texto: 'Marcar todos', id: 'todo-igual', clic: function () { lineas().forEach(function (l) { marcar(l, true); }); pintarLista(); pintarBarra(); } }]));
        else {
          ayuda.appendChild(h('p', { class: 'nota' }, 'En la app hay ' + plata(r.app, m) + ' al ' + U.fecha(b.fecha) + '. ' +
            (u ? 'Última conciliación: ' + U.fecha(u.fecha) + (u.diferencia ? (u.diferencia === u.diferencia_guardada ? ', con diferencia (' : ', pero ya no cuadra (') + sigue(enPalabras(u.diferencia, m)) + ').' : ', cuadró.') : 'Es la primera vez que concilia esta cuenta.') +
            ' Se empieza en ' + plata(datos.saldo_conciliado, m) + (u ? ', lo ya conciliado,' : ', el saldo inicial,') + ' y se suma lo que vaya marcando.'));
        }
      }

      function pintarLista() {
        var todas = lineas(), m = moneda(), caja = cuenta().tipo === 'efectivo';
        var l = todas.filter(function (x) { return coincide(texto, [x.texto, U.fecha(x.fecha), Math.abs(x.monto), plata(Math.abs(x.monto), m)]); }), faltan = l.some(function (x) { return !marcada(x); });
        U.vaciar(cabLista).appendChild(h('h2', null, caja ? 'Lo que pasó en la caja' : 'Marque lo que aparece en el ' + (m === 'USDT' ? 'historial' : 'extracto')));
        if (l.length) cabLista.appendChild(boton((faltan ? 'Marcar ' : 'Quitar ') + (texto ? 'estos ' + l.length : 'todos'), 'btn-peq', 'marcar-todos', function () { l.forEach(function (x) { marcar(x, faltan); }); pintarLista(); pintarBarra(); }));
        busca.nodo.classList.toggle('oculto', todas.length <= 8 && !texto);
        U.vaciar(lista); U.vaciar(pieLista);
        if (!l.length) lista.appendChild(h('div', { class: 'vacio' }, todas.length ? 'Nada coincide con la búsqueda.' : 'No hay movimientos por conciliar hasta el ' + U.fecha(borrador().fecha) + '. Escriba el saldo para comprobar que cuadra.'));
        l.slice(0, ver).forEach(function (x) {
          var marca = h('span', { class: 'selec-marca', 'aria-hidden': 'true' }), b = h('button', { type: 'button', class: 'selec-eq', 'data-mov': x.ids[0], onClick: function () { marcar(x, !marcada(x)); ver1(); pintarBarra(); pintarMarcarTodos(); } },
            marca, h('span', { class: 'selec-txt' }, h('b', null, x.texto), h('small', null, U.fecha(x.fecha))), h('span', { class: 'bco-monto ' + (x.monto < 0 ? 'negativo' : 'positivo') }, conSigno(x.monto, m)));
          function ver1() { var si = marcada(x); b.classList.toggle('marcada', si); b.setAttribute('aria-pressed', si ? 'true' : 'false'); marca.textContent = si ? '✓' : ''; }
          ver1(); lista.appendChild(b);
        });
        var mas = verMas(l.length, ver, function () { ver += POR_TANDA; pintarLista(); });
        if (mas) pieLista.appendChild(mas);
        /** El botón dice "Quitar" solo cuando ya están todos marcados. */
        function pintarMarcarTodos() {
          faltan = l.some(function (x) { return !marcada(x); });
          var b = cabLista.querySelector('[data-accion="marcar-todos"]');
          if (b) b.textContent = (faltan ? 'Marcar ' : 'Quitar ') + (texto ? 'estos ' + l.length : 'todos');
        }
      }

      function pintarBarra() {
        var r = cuentas(), m = moneda();
        U.vaciar(errores);
        barra.classList.remove('oculto', 'bien', 'mal');
        if (r.dif !== null) barra.classList.add(r.dif ? 'mal' : 'bien');
        total.textContent = r.dif === null ? 'Escriba el saldo' : enPalabras(r.dif, m);
        resumen.textContent = 'Con lo marcado debería haber ' + plata(r.marcado, m) + (r.quedan ? '. ' + plural(r.quedan, 'movimiento sin marcar', 'movimientos sin marcar') + '.' : r.n ? '. Todo está marcado.' : '.');
        buscar.classList.toggle('oculto', !r.dif);
        pintarAyuda(r);
      }

      /** Botón que guarda la conciliación. extra() agrega datos: {ajustar, nota}. alTerminar() cierra lo que esté abierto. */
      function botonConciliar(titulo, clase, m, extra, alTerminar) {
        var de = null; // la cuenta que se mandó, por si la cambia mientras guarda
        return UI.botonGuardar(titulo, {
          accion: 'conciliar', clase: clase, msg: m,
          datos: function () {
            var b = borrador(), ids = [];
            UI.falta(b.banco === null, 'Escriba el saldo: ' + saldoDe(cuenta()).toLowerCase() + '.');
            lineas().forEach(function (l) { if (marcada(l)) ids = ids.concat(l.ids); });
            de = cuenta();
            return Object.assign({ cuenta_id: de.id, fecha: b.fecha, saldo_banco: b.banco, movimientos: ids }, extra ? extra() : null);
          },
          alGuardar: function (r) {
            if (alTerminar) alTerminar();
            delete borradores[de.id];
            listo(msg, 'La cuenta ' + de.nombre + ' quedó conciliada al ' + U.fecha(r.fecha) + '. ' + (r.diferencia ? enPalabras(r.diferencia, de.moneda) + ': la diferencia quedó anotada.' : r.ajuste ? 'Cuadra, con un ajuste de ' + conSigno(r.ajuste, de.moneda) + '.' : 'Cuadra.') +
              (r.sin_marcar ? ' ' + plural(r.sin_marcar, 'movimiento quedó pendiente', 'movimientos quedaron pendientes') + ' para la próxima.' : ''), '',
            [{ texto: 'Ver el historial', clic: function () { tabs.ver('historial'); } }, { texto: 'Ver movimientos', clic: function () { ctx.ir('finanzas', 'bancos', { c: de.id }); } }]);
            if (est.c === de.id) cargar();
          }
        });
      }

      // ----- ayudas para la diferencia -----
      function buscarDiferencia() {
        var c = cuenta(), dif = cuentas().dif, m = c.moneda, mas = dif > 0, caja = c.tipo === 'efectivo', v = ventana(U.modal(enPalabras(dif, m))), err = h('div', { class: 'mensajes' });
        var nota = UI.campoTexto('Nota (opcional)', { max: 200, ejemplo: caja || m === 'USDT' ? 'Ej.: revisar mañana' : 'Ej.: preguntar en el banco' });
        /** Una sola línea que explica toda la diferencia: marcarla (si falta) o quitarle la marca (si sobra). */
        function sugerir(l, si) {
          v.cuerpo.appendChild(conPasos('info', (si ? 'Este no está marcado y vale justo eso: ' : 'Este está marcado y vale justo eso; revise que de verdad aparezca: ') + l.texto + ' (' + conSigno(l.monto, m) + ', ' + U.fecha(l.fecha) + ').',
            [{ texto: si ? 'Marcarlo' : 'Quitarle la marca', id: 'sugerida', clic: function () { marcar(l, si); v.cerrar(); pintarLista(); pintarBarra(); } }]));
        }
        /** Lo que salió, sin el 4x1000 que el banco cobró encima: de 120.480 son 120.000. Si no da un número redondo, se deja como está. */
        function sinGmf(v) { var n = Math.round(v / (1 + GMF)); return c.gmf && m !== 'USDT' && n % 1000 === 0 ? n : v; }
        function falta(titulo, id, f) { return h('button', { type: 'button', class: 'btn', 'data-falta': id, onClick: function () { v.cerrar(); f(); } }, titulo); }
        /** Lo que se registró en otra parte se marca al volver, si quedó en esta cuenta. Pueden ser varios seguidos, y alguno se puede quitar ahí mismo. */
        function alVolver(tabla) { return function (x, quitado) { if (x) porMarcar[tabla + ':' + x.id] = !quitado; cargar(); }; }
        var inicial = sinInicial(v.cerrar);
        if (inicial) v.cuerpo.appendChild(inicial);
        v.cuerpo.appendChild(h('p', { class: 'bco-texto' }, mas ? (caja ? 'Contó ' : 'Hay ') + plata(dif, m) + ' más de lo que suma lo marcado. Puede ser una entrada sin marcar, o plata que llegó y no se ha registrado.'
          : (caja ? 'Contó ' : 'Hay ') + plata(-dif, m) + ' menos de lo que suma lo marcado. Puede ser una salida sin marcar, o ' + (caja ? 'plata que salió' : m === 'USDT' ? 'un cobro de la red' : 'un cobro del banco') + ' que no se ha registrado.'));
        lineas().filter(function (l) { return !marcada(l) && redondo(l.monto - dif, m) === 0; }).slice(0, 3).forEach(function (l) { sugerir(l, true); });
        lineas().filter(function (l) { return marcada(l) && redondo(l.monto + dif, m) === 0; }).slice(0, 3).forEach(function (l) { sugerir(l, false); });
        v.cuerpo.appendChild(h('h3', { class: 'bco-h3' }, 'Registrar lo que falta'));
        v.cuerpo.appendChild(h('div', { class: 'bco-faltas' }, mas ? [
          caja ? null : falta('Intereses ganados', 'intereses', function () { faltante('Intereses ganados', { tipo: 'ingreso' }, dif, 'Intereses ganados'); }),
          falta('Abono de un cliente', 'abono', function () { Abonos.nuevo(ctx, { alGuardar: alVolver('abonos') }); }), falta('Otra entrada', 'otra', function () { faltante('Otra entrada', { tipo: 'ingreso' }, dif, ''); })
        ] : [
          caja ? null : falta('Comisión', 'comision', function () { faltante('Comisión', { concepto: 'comision' }, -dif, m === 'USDT' ? 'Comisión de la red' : 'Comisión bancaria'); }),
          caja || m === 'USDT' ? null : falta('4x1000', '4x1000', function () { faltante('4x1000', { concepto: '4x1000' }, -dif, '4x1000'); }),
          falta('Otro gasto', 'gasto', function () { Gastos.nuevo(ctx, { cuenta_id: c.id, moneda: m, monto: sinGmf(-dif), fecha: borrador().fecha, alGuardar: alVolver('gastos') }); }), falta('Se la devolví a un cliente', 'devolucion', function () { aCliente(sinGmf(-dif)); }), falta('Otra salida', 'otra', function () { faltante('Otra salida', { tipo: 'retiro' }, -dif, ''); })
        ]));
        v.cuerpo.appendChild(h('h3', { class: 'bco-h3' }, 'Si no la encuentra'));
        v.cuerpo.appendChild(h('p', { class: 'nota' }, 'Puede guardar así y la diferencia queda anotada, o crear un ajuste de ' + conSigno(dif, m) + ' para que cuadre' + (mas ? '.' : ' (cuenta como gasto, en "Ajustes de caja").')));
        v.cuerpo.appendChild(nota.nodo); v.pie.appendChild(err);
        v.pie.appendChild(botonConciliar('Guardar así', 'bco-neutro', err, function () { return { nota: nota.valor() }; }, v.cerrar));
        v.pie.appendChild(botonConciliar('Crear ajuste y guardar', 'bco-neutro', err, function () { return { nota: nota.valor(), ajustar: true }; }, v.cerrar));
      }
      /** Se la devolvió a un cliente: sale de lo que tiene a favor. Como "Otra salida", a ese cliente le seguiría apareciendo la plata. */
      function aCliente(valor) {
        var c = cuenta(), dia = borrador().fecha, v = ventana(U.modal('¿A qué cliente se la devolvió?'));
        cargando(v.cuerpo);
        UI.leer('listarAbonos', { desde: U.hoyISO(), hasta: U.hoyISO() }).then(function (r) { // los que tienen plata a favor no dependen de las fechas
          U.vaciar(v.cuerpo);
          if (!r.a_favor.length) {
            v.cuerpo.appendChild(conPasos('info', 'Ningún cliente tiene plata a favor. Si le devolvió porque trajo un equipo, primero abra esa factura y toque "Devolver".', [{ texto: 'Ir a Facturas', clic: function () { v.cerrar(); ctx.ir('ventas', 'facturas'); } }]));
            return;
          }
          v.cuerpo.appendChild(h('div', { class: 'bco-faltas' }, r.a_favor.map(function (x) {
            return boton(x.cliente + ' · tiene ' + plata(x.a_favor) + ' a favor', '', '', function () {
              v.cerrar();
              Abonos.devolver(ctx, { cliente_id: x.cliente_id, cliente: x.cliente, a_favor: x.a_favor, monto: c.moneda === 'USDT' ? Math.round(valor * dc.tasa) : valor, cuenta_id: c.id, fecha: dia, alGuardar: function (texto, d) {
                if (d) porMarcar['devoluciones:' + d.id] = true;
                listo(msg, texto); cargar();
              } });
            });
          })));
        }, function (e) { U.vaciar(v.cuerpo).appendChild(U.aviso('error', e.message)); });
      }
      /** Registra lo que falta sin perder lo marcado, y lo deja marcado de una vez. */
      function faltante(titulo, fijo, valor, sugerida) {
        var c = cuenta(), hasta = borrador().fecha, usdt = c.moneda === 'USDT';
        var monto = UI.campoDinero('Valor', { moneda: c.moneda, valor: valor }), dia = UI.campoFecha('Fecha', { valor: hasta }), nota = UI.campoTexto('¿De qué es?', { valor: sugerida, max: 200 }), tasa = usdt ? UI.campoDinero('Tasa (pesos por USDT)', { decimales: 2, valor: dc.tasa }) : null;
        ventana(UI.formulario({
          titulo: titulo, texto: 'Registrar y marcar', accion: 'registrarMovimiento',
          cuerpo: [h('p', { class: 'nota' }, 'Queda en ' + c.nombre + (fijo.concepto ? ' y en los gastos del negocio.' : '.')), h('div', { class: 'campos' }, monto.nodo, tasa ? tasa.nodo : null, dia.nodo), nota.nodo],
          datos: function () {
            UI.falta(!monto.valor(), 'Escriba el valor.'); UI.falta(!nota.valor(), 'Escriba de qué es.'); UI.falta(usdt && !tasa.valor(), 'Escriba la tasa.');
            UI.falta(!dia.valor() || dia.valor() > hasta, 'Elija una fecha hasta el ' + U.fecha(hasta) + ', que es la del extracto.');
            return Object.assign({ cuenta_id: c.id, monto: monto.valor(), fecha: dia.valor(), nota: nota.valor(), tasa: usdt ? tasa.valor() : undefined, gmf: false }, fijo); // el 4x1000 se registra aparte, como en el extracto
          },
          alGuardar: function (x) { porMarcar[x.id] = true; listo(msg, 'Registrado y marcado: ' + x.detalle + ' (' + conSigno(x.monto, x.moneda) + ').', x.aviso); cargar(); }
        }));
      }
    }

    // ----- historial -----
    function historial(cont) {
      var texto = '', ver = POR_TANDA, l = [], caja = h('div', { class: 'pila' });
      var busca = UI.buscador('Buscar por cuenta, fecha o nota…', function (t) { texto = t; ver = POR_TANDA; pintar(); });
      function cambio(x) { return x.diferencia !== x.diferencia_guardada; }
      function resultado(x) {
        if (cambio(x)) return x.diferencia ? (x.diferencia_guardada ? 'Ahora ' : 'Ya no cuadra: ') + sigue(enPalabras(x.diferencia, x.moneda)) : 'Ya cuadra';
        return x.diferencia ? enPalabras(x.diferencia, x.moneda) : x.ajuste ? 'Cuadró con un ajuste de ' + conSigno(x.ajuste, x.moneda) : 'Cuadró';
      }
      /** Por qué no es lo mismo que se guardó ese día. */
      function porque(x) {
        if (!cambio(x)) return '';
        var que = [x.anulados ? plural(x.anulados, 'movimiento', 'movimientos') : '', x.ajuste_anulado ? 'el ajuste' : ''].filter(Boolean).join(' y ');
        return que ? 'Después se ' + (x.anulados + (x.ajuste_anulado ? 1 : 0) > 1 ? 'anularon ' : 'anuló ') + que + '.' : 'Después cambió algo de antes: el saldo inicial o lo que ya estaba conciliado.';
      }
      function filtradas() { return l.filter(function (x) { return coincide(texto, [x.cuenta, U.fecha(x.fecha), x.nota, x.usuario, resultado(x), x.saldo_banco, plata(x.saldo_banco, x.moneda)]); }); }
      function deshacer(x) {
        return UI.botonGuardar('Deshacer', {
          accion: 'anularConciliacion', clase: 'btn-peq btn-peligro', msg: msg, datos: function () { return { id: x.id }; },
          antes: function () {
            var n = x.conciliados - x.anulados;
            return U.confirmar('Deshacer conciliación', x.cuenta + ' al ' + U.fecha(x.fecha) + '. ' + (n ? plural(n, 'movimiento vuelve', 'movimientos vuelven') + ' a quedar sin conciliar' : 'No tiene movimientos marcados') +
              (x.ajuste ? ' y se anula el ajuste de ' + conSigno(x.ajuste, x.moneda) : '') + '.', 'Sí, deshacer', true);
          },
          alGuardar: function () { listo(msg, 'Se deshizo la conciliación de ' + x.cuenta + ' al ' + U.fecha(x.fecha) + '.', '', [{ texto: 'Conciliar otra vez', clic: function () { est.c = x.cuenta_id; tabs.ver('hacer'); } }]); historial(cont); }
        });
      }
      function pintar() {
        var f = filtradas(), notas = f.some(function (x) { return x.nota; });
        U.vaciar(caja).appendChild(h('div', { class: 'bco-tabla' }, P.tabla([
          { t: 'Cuenta', v: function (x) { return x.cuenta; }, prin: true }, { t: 'Hasta el', v: function (x) { return U.fecha(x.fecha); }, cls: 'bco-f' }, { t: 'Saldo del banco', v: function (x) { return plata(x.saldo_banco, x.moneda); }, n: true },
          { t: 'Resultado', v: function (x) { var p = porque(x), s = h('span', { class: 'sem largo ' + (x.diferencia ? 'amarillo' : 'verde') }, resultado(x)); return p ? h('div', null, s, h('div', { class: 'nota' }, p)) : s; } }, { t: 'Marcados', v: function (x) { return x.conciliados; }, n: true },
          notas ? { t: 'Nota', v: function (x) { return x.nota; } } : null, { t: 'La hizo', v: function (x) { return x.usuario; } }, { t: '', v: function (x) { return x.ultima ? h('div', { class: 'acciones' }, deshacer(x)) : h('span'); } }
        ].filter(Boolean), f.slice(0, ver), { vacio: l.length ? 'Nada coincide con la búsqueda.' : 'Todavía no hay conciliaciones. Toque "Conciliar" para hacer la primera.' })));
        var mas = verMas(f.length, ver, function () { ver += POR_TANDA; pintar(); });
        if (mas) caja.appendChild(mas);
      }
      P.cargando(cont);
      UI.leer('listarConciliaciones', {}).then(function (d) {
        l = d;
        U.vaciar(cont).appendChild(UI.tarjeta('', P.titulo('Conciliaciones hechas', 'conciliaciones', function () {
          return [{ nombre: 'Conciliaciones', encabezados: ['Cuenta', 'Hasta el', 'Saldo del banco', 'Diferencia hoy', 'Resultado', 'Ajuste', 'Movimientos', 'La hizo', 'Nota'], filas: filtradas().map(function (x) { return [x.cuenta, x.fecha, x.saldo_banco, x.diferencia, paraExcel(resultado(x) + '. ' + porque(x)).trim(), P.nv(x.ajuste), x.conciliados, x.usuario, x.nota]; }) }];
        }), h('p', { class: 'nota' }, 'De cada cuenta se puede deshacer la última.'), l.length > 5 ? busca.nodo : null, caja));
        pintar();
      }, function (e) { fallo(cont, e, function () { historial(cont); }); });
    }

    var zona = h('div', { class: 'bco' }, msg);
    U.vaciar(ctx.root).appendChild(zona);
    tabs = UI.pestanas([{ id: 'hacer', texto: 'Conciliar', pintar: hacer }, { id: 'historial', texto: 'Historial', pintar: historial }], { actual: ctx.params.tab });
    zona.appendChild(tabs.nodo);
  };
})();
