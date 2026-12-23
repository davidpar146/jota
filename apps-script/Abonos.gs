/**
 * JOTA - Abonos de los clientes, devoluciones de lo que tienen a favor y estado de cuenta.
 *
 * - El reparto entre facturas, la caja y la ganancia realizada los hace el núcleo (VentasNucleo.gs): la factura más vieja primero,
 *   lo que sobra pasa a la siguiente y, si no hay más, queda a favor del cliente.
 * - Aquí se valida lo que manda la app, se evita registrar dos veces el mismo pago y se arma la respuesta.
 * - Lo ven los dos roles: ninguna respuesta, mensaje ni aviso lleva costos, ganancia ni saldos de cuentas. Devolver plata es solo del administrador.
 */

/** En USDT la cuenta casi nunca da exacta en pesos: una diferencia menor que esto es redondeo de la tasa (la misma tolerancia de registrarAbono_). */
var ABONOS_REDONDEO = 1000;

function accionesAbonos_() {
  return {
    registrarAbono: { fn: accionRegistrarAbono_, roles: AMBOS },
    listarAbonos: { fn: accionListarAbonos_, roles: AMBOS },
    getAbono: { fn: accionGetAbono_, roles: AMBOS },
    anularAbono: { fn: accionAnularAbono_, roles: SOLO_ADMIN },
    aplicarAFavor: { fn: accionAplicarAFavor_, roles: AMBOS },
    devolverAFavor: { fn: accionDevolverAFavor_, roles: SOLO_ADMIN },
    getDevolucion: { fn: accionGetDevolucion_, roles: AMBOS },
    anularDevolucion: { fn: accionAnularDevolucion_, roles: SOLO_ADMIN },
    getEstadoCuenta: { fn: accionGetEstadoCuenta_, roles: AMBOS }
  };
}

// ---------- Cómo se muestra un abono ----------

/** Lee una sola vez lo necesario para mostrar abonos y devoluciones. */
function abonosContexto_() {
  var aplicadoDe = {}, hayDevueltos = false;
  filas_('aplicacion_abonos').forEach(function (a) {
    if (bool_(a.anulada)) return;
    (aplicadoDe[a.abono_id] = aplicadoDe[a.abono_id] || []).push(a);
    if (!vacio_(a.devolucion_id)) hayDevueltos = true;
  });
  return { terceros: mapa_('terceros'), cuentas: mapa_('cuentas'), ventas: mapa_('ventas'), devoluciones: hayDevueltos ? mapa_('devoluciones') : {}, aplicadoDe: aplicadoDe, aFavor: saldosAFavor_() };
}

/** 'abono' | 'venta' (pago hecho con la factura) | 'consignacion' | 'migracion' (de antes de esta app: sin cuenta, no pasó por la caja). */
function abonosOrigen_(a) { return vacio_(a.cuenta_id) ? 'migracion' : norm_(a.origen) || 'abono'; }

/**
 * Abono como lo recibe la app (contrato 4.4, sin saldo_cliente). `saldo` de cada factura es lo que debe HOY.
 * soporte_remision: el pago se hizo con la factura y la remisión ya se envió (ahí mismo va el pago: no hace falta otro recibo).
 * devuelto: solo si al cliente se le devolvió parte de este abono; esa plata ya no está en ninguna factura ni a favor.
 */
function abonosFormato_(a, cx) {
  var t = cx.terceros[String(a.tercero_id)], c = cx.cuentas[String(a.cuenta_id)], nulo = bool_(a.anulado), origen = abonosOrigen_(a);
  var aplicado = [], devuelto = [], porVenta = {}, suma = 0, monto = pesos_(a.monto_cop);
  (nulo ? [] : cx.aplicadoDe[a.id] || []).forEach(function (x) {
    if (!vacio_(x.devolucion_id)) {
      var d = cx.devoluciones[String(x.devolucion_id)] || {}, de = cx.cuentas[String(d.cuenta_id)];
      devuelto.push({ devolucion_id: x.devolucion_id, fecha: soloFecha_(d.fecha) || '', medio: de ? de.nombre : '', monto_cop: pesos_(x.monto_cop) });
      suma += pesos_(x.monto_cop);
      return;
    }
    var v = cx.ventas[String(x.venta_id)] || {}, o = porVenta[x.venta_id];
    if (!o) { // si un abono entró dos veces a la misma factura (se soltó y se volvió a aplicar) se muestra una sola línea
      o = porVenta[x.venta_id] = { venta_id: x.venta_id, numero: vacio_(v.numero) ? '' : String(v.numero), fecha: soloFecha_(v.fecha) || '', monto_cop: 0, saldo: pesos_(v.saldo), total_cop: pesos_(v.total_cop) };
      aplicado.push(o);
    }
    o.monto_cop += pesos_(x.monto_cop);
    suma += pesos_(x.monto_cop);
  });
  var suya = (origen === 'venta' || origen === 'consignacion') && !vacio_(a.venta_id) ? cx.ventas[String(a.venta_id)] : null;
  var r = {
    id: a.id, fecha: soloFecha_(a.fecha) || '', cliente_id: a.tercero_id, cliente: t ? t.nombre : '', telefono: t && !vacio_(t.telefono_whatsapp) ? String(t.telefono_whatsapp) : '',
    medio_id: a.cuenta_id || '', medio: c ? c.nombre : 'Antes de esta app', moneda: a.moneda === 'USDT' ? 'USDT' : 'COP', monto_moneda: num_(a.monto_moneda) || monto,
    tasa: vacio_(a.tasa_dia) ? '' : num_(a.tasa_dia), monto_cop: monto, nota: a.nota || '', usuario: nombreUsuario_(a.usuario), origen: origen,
    anulado: nulo, anulado_motivo: a.anulado_motivo || '', soporte_enviado: bool_(a.soporte_enviado), soporte_fecha: a.soporte_fecha || '',
    soporte_remision: !!suya && bool_(suya.soporte_enviado), venta_id: a.venta_id || '', creado: a.creado || '',
    aplicado: aplicado, sin_aplicar: nulo ? 0 : Math.max(monto - suma, 0), a_favor_cliente: cx.aFavor[a.tercero_id] || 0
  };
  if (devuelto.length) r.devuelto = devuelto;
  return r;
}

/**
 * Lo mismo más saldo_cliente (lo que debe hoy en facturas). caja_desde (solo administrador): el abono es anterior al saldo inicial
 * de la cuenta, así que baja la deuda pero no cambia el saldo de la cuenta (ese saldo ya lo incluía).
 */
function abonosDetalle_(a, usuario) {
  var cx = abonosContexto_(), o = abonosFormato_(a, cx), c = cx.cuentas[String(a.cuenta_id)];
  o.saldo_cliente = abonosSuma_(facturasAbiertas_(a.tercero_id), 'saldo');
  if (usuario.rol === 'admin' && c && !o.anulado) {
    var desde = soloFecha_(c.fecha_saldo);
    if (desde && o.fecha && o.fecha < desde) o.caja_desde = desde;
  }
  return o;
}

function abonosSuma_(lista, campo) { return lista.reduce(function (s, x) { return s + pesos_(x[campo]); }, 0); }

/** '2026-12-05' → '5-dic-2026', como se ven las fechas en la app. */
function abonosFechaTxt_(f) {
  var p = String(f || '').split('-');
  return p.length < 3 ? 'sin fecha' : Number(p[2]) + '-' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(p[1]) - 1] + '-' + p[0];
}

/** '$2.000.000' o '800,25 USDT a $3.650 ($2.920.913)'. */
function abonosValorTxt_(o) { return o.moneda === 'USDT' ? formatoUsdt_(o.monto_moneda) + ' a ' + formatoPesos_(o.tasa) + ' (' + formatoPesos_(o.monto_cop) + ')' : formatoPesos_(o.monto_cop); }

/** 'factura 501: $18.000.000; factura 502: $2.000.000; a favor: $500.000' */
function abonosReparto_(o) {
  var l = o.aplicado.map(function (x) { return 'factura ' + (x.numero || 'sin número') + ': ' + formatoPesos_(x.monto_cop); });
  if (o.devuelto) l.push('devuelto al cliente: ' + formatoPesos_(abonosSuma_(o.devuelto, 'monto_cop')));
  if (o.sin_aplicar > 0) l.push('a favor: ' + formatoPesos_(o.sin_aplicar));
  return l.join('; ');
}

// ---------- Registrar ----------

/** Solo se le abona a un cliente. A uno inactivo, solo si todavía debe (al unir dos repetidos, las facturas pasan al que queda activo). */
function abonosExigirCliente_(t) {
  if (!terceroActivo_(t) && !facturasAbiertas_(t.id).length) throw err_('VALIDATION', tercerosInactiva_(t, ' y no debe nada. Elija otro cliente.'));
  if (esTipoTercero_(t, 'cliente') || esTipoTercero_(t, 'socio')) return;
  if (!filas_('ventas').some(function (v) { return String(v.cliente_id) === String(t.id); })) throw err_('VALIDATION', t.nombre + ' no está registrado como cliente.');
}

/** La factura que se pidió pagar primero: del mismo cliente y con saldo. Sin este control la plata se iría a otra factura sin avisar. */
function abonosFacturaElegida_(id, t) {
  var v = exigir_('ventas', id, 'la factura'), n = 'La factura' + (vacio_(v.numero) ? '' : ' ' + v.numero);
  if (String(v.cliente_id) !== String(t.id)) throw err_('VALIDATION', n + ' no es de ' + t.nombre + '.');
  if (anulado_(v)) throw err_('VALIDATION', n + ' está anulada. Elija otra factura o deje que el abono pague la más vieja.');
  if (pesos_(v.saldo) <= 0) throw err_('VALIDATION', n + ' ya está pagada. Elija otra factura o deje que el abono pague la más vieja.');
  return v;
}

/**
 * Valor en pesos al que se cuadra un abono en USDT, o 0 si no hay que cuadrar. Se cuadra cuando lo que falta o sobra para pagar
 * exactamente una, varias o todas las facturas es menos de $1.000: así no quedan facturas "debiendo $7" ni saldos a favor de $9.
 * La factura escogida la paga este abono; lo que el cliente ya tenía a favor ayuda con las demás.
 * La pantalla hace la misma cuenta (cuadre() en modulos/cartera.js): si cambia aquí, cambia allá.
 */
function abonosCuadre_(cop, facturas, elegidaId, aFavor) {
  var suma = 0, mejor = 0, dif = ABONOS_REDONDEO;
  function esElegida(v) { return !!elegidaId && String(v.id) === String(elegidaId); }
  facturas.filter(esElegida).concat(facturas.filter(function (v) { return !esElegida(v); })).forEach(function (v) {
    suma += pesos_(v.saldo);
    var meta = esElegida(v) ? suma : suma - aFavor;
    if (meta > 0 && Math.abs(cop - meta) < dif) { mejor = meta; dif = Math.abs(cop - meta); }
  });
  return mejor;
}

/** Con data.revisar la app pide confirmar lo raro: un pago que parece repetido o que supera lo que debe el cliente. */
function abonosRevisar_(d, data) {
  if (!bool_(data.confirmar_repetido)) {
    var igual = filas_('abonos').filter(function (a) {
      return String(a.tercero_id) === String(d.cliente.id) && !bool_(a.anulado) && soloFecha_(a.fecha) === d.fecha && !vacio_(a.cuenta_id) &&
        (a.moneda === 'USDT') === d.usdt && num_(a.monto_moneda) === d.monto;
    })[0];
    if (igual) {
      var m = buscar_('cuentas', 'id', igual.cuenta_id);
      pedirConfirmacion_('confirmar_repetido', 'Ya hay un abono igual de ' + d.cliente.nombre + ': ' + (d.usdt ? formatoUsdt_(d.monto) : formatoPesos_(d.monto)) + (m ? ' en ' + m.nombre : '') +
        ' con fecha ' + abonosFechaTxt_(d.fecha) + ', registrado por ' + nombreUsuario_(igual.usuario) + '.\n¿Es otro pago distinto y quiere registrarlo también?');
    }
  }
  var sobra = Math.min(d.cop, d.cop + d.aFavor - d.debe);
  if (sobra > 0 && !bool_(data.confirmar_excedente)) {
    pedirConfirmacion_('confirmar_excedente', (d.debe > 0
      ? d.cliente.nombre + ' debe ' + formatoPesos_(d.debe) + (d.aFavor > 0 ? ', tiene ' + formatoPesos_(d.aFavor) + ' a favor' : '') + ' y este abono es de ' + formatoPesos_(d.cop) + '. Los ' + formatoPesos_(sobra) + ' que sobran'
      : d.cliente.nombre + ' no debe nada. Los ' + formatoPesos_(sobra) + ' de este abono') + ' quedan a su favor y se descuentan de la próxima factura.\n¿Registrarlo así?');
  }
}

/**
 * registrarAbono {cliente_id, fecha?, medio_id, monto (en la moneda del medio), tasa?, nota?, venta_id? (se paga primero esa),
 *                 revisar? (pide confirmar si parece repetido o si sobra), confirmar_repetido?, confirmar_excedente?} → abono con saldo_cliente
 */
function accionRegistrarAbono_(data, usuario) {
  data = data || {};
  var fecha = fechaDato_(data.fecha, 'del abono'), nota = textoDato_(data.nota, 200);
  return conLock_(function () {
    var t = tercerosFicha_(data.cliente_id, usuario, 'el cliente');
    abonosExigirCliente_(t);
    var c = cuentaActiva_(data.medio_id), usdt = monedaCuenta_(c) === 'USDT';
    var monto = montoDato_(data.monto, 'el valor del abono', { decimales: usdt ? 2 : 0 }), tasa = usdt ? tasaDato_(data.tasa) : '';
    var elegida = vacio_(data.venta_id) ? null : abonosFacturaElegida_(data.venta_id, t);
    var facturas = facturasAbiertas_(t.id), aFavor = saldosAFavor_()[t.id] || 0;
    var cop = usdt ? Math.round(monto * tasa) : monto, cuadre = usdt ? abonosCuadre_(cop, facturas, elegida ? elegida.id : '', aFavor) : 0;
    if (bool_(data.revisar)) {
      abonosRevisar_({ cliente: t, fecha: fecha, usdt: usdt, monto: monto, cop: cuadre || cop, debe: abonosSuma_(facturas, 'saldo'), aFavor: aFavor }, data);
    }
    var r = registrarAbono_({
      tercero_id: t.id, fecha: fecha, medio_id: c.id, monto: monto, tasa: tasa, nota: nota, venta_id: elegida ? elegida.id : '', completar_cop: cuadre, origen: 'abono'
    }, usuario);
    var o = abonosDetalle_(r.abono, usuario), reparto = abonosReparto_(o);
    registrarBitacora_(usuario.email, 'registrarAbono', 'abonos', o.id, null, { cliente: o.cliente, fecha: o.fecha, medio: o.medio, valor: abonosValorTxt_(o), reparto: reparto, debe: o.saldo_cliente, nota: o.nota });
    avisarSiAsistente_(usuario, 'abono', 'registró un abono de ' + abonosValorTxt_(o) + ' de ' + o.cliente + ' en ' + o.medio + ' (' + reparto + ')' +
      avisoFecha_(o.fecha) + '. ' + (o.saldo_cliente > 0 ? 'Queda debiendo ' + formatoPesos_(o.saldo_cliente) : 'No queda debiendo') + avisoSinCaja_(o.fecha, [o.medio_id]) + '.', 'abonos', o.id);
    return o;
  });
}

/** Paga lo más viejo que deba con lo que tiene a favor: [{venta_id, numero, fecha, monto_cop, saldo (lo que queda debiendo)}], un renglón por factura. */
function abonosUsarAFavor_(terceroId) {
  var ventas = mapa_('ventas'), porVenta = {}, aplicado = [];
  aplicarFifo_(terceroId).forEach(function (a) {
    var v = ventas[String(a.venta_id)], o = porVenta[v.id];
    if (!o) { o = porVenta[v.id] = { venta_id: v.id, numero: vacio_(v.numero) ? '' : String(v.numero), fecha: soloFecha_(v.fecha) || '', monto_cop: 0, saldo: 0 }; aplicado.push(o); }
    o.monto_cop += pesos_(a.monto_cop); o.saldo = pesos_(v.saldo);
  });
  return aplicado;
}

/**
 * aplicarAFavor {cliente_id} → {cliente_id, cliente, aplicado:[{venta_id, numero, fecha, monto_cop, saldo}], saldo_cliente, a_favor_cliente}
 * Usa lo que el cliente ya tiene a favor en lo más viejo que debe, sin registrar otro abono. Lo que se hace en la app se aplica solo;
 * esto es para los saldos a favor que se cargaron de antes.
 */
function accionAplicarAFavor_(data, usuario) {
  return conLock_(function () {
    var t = tercerosFicha_(data && data.cliente_id, usuario, 'el cliente'), aplicado = abonosUsarAFavor_(t.id);
    var debe = abonosSuma_(facturasAbiertas_(t.id), 'saldo');
    if (!aplicado.length) throw err_('VALIDATION', debe > 0 ? t.nombre + ' no tiene saldo a favor.' : t.nombre + ' no debe ninguna factura.');
    var o = { cliente_id: t.id, cliente: t.nombre, aplicado: aplicado, saldo_cliente: debe, a_favor_cliente: saldosAFavor_()[t.id] || 0 };
    var reparto = abonosReparto_({ aplicado: aplicado, sin_aplicar: 0 });
    registrarBitacora_(usuario.email, 'aplicarAFavor', 'terceros', t.id, null, { cliente: t.nombre, reparto: reparto, debe: debe, a_favor: o.a_favor_cliente });
    avisarSiAsistente_(usuario, 'abono', 'usó el saldo a favor de ' + t.nombre + ' (' + reparto + '). ' + (debe > 0 ? 'Queda debiendo ' + formatoPesos_(debe) + '.' : 'No queda debiendo.'), 'terceros', t.id);
    return o;
  });
}

// ---------- Devolverle al cliente lo que tiene a favor ----------

/**
 * Devolución como la recibe la app: {id, fecha, cliente_id, cliente, medio_id, medio (de dónde salió), moneda, monto_moneda, tasa, monto_cop, nota, usuario,
 * anulada, anulada_motivo, creado}. Los dos roles la ven (es la cuenta del cliente), sin nada del saldo de la cuenta de donde salió.
 */
function abonosDevolucion_(d, cx) {
  var t = cx.terceros[String(d.tercero_id)], c = cx.cuentas[String(d.cuenta_id)], usdt = d.moneda === 'USDT';
  return {
    id: d.id, fecha: soloFecha_(d.fecha) || '', cliente_id: d.tercero_id, cliente: t ? t.nombre : '', medio_id: d.cuenta_id, medio: c ? c.nombre : '', moneda: usdt ? 'USDT' : 'COP',
    monto_moneda: num_(d.monto_moneda), tasa: usdt ? num_(d.tasa) : '', monto_cop: pesos_(d.monto_cop), nota: d.nota || '', usuario: nombreUsuario_(d.usuario),
    anulada: bool_(d.anulada), anulada_motivo: d.anulada_motivo || '', creado: d.creado || ''
  };
}

/** Lo mismo más abonos (de cuáles salió: [{abono_id, fecha, medio, monto_cop}]), saldo_cliente, a_favor_cliente y, para el administrador, caja_desde (como en un abono). */
function abonosDevolucionDetalle_(d, usuario) {
  var cx = abonosContexto_(), o = abonosDevolucion_(d, cx), abonos = mapa_('abonos'), c = cx.cuentas[String(d.cuenta_id)];
  o.abonos = filas_('aplicacion_abonos').filter(function (x) { return String(x.devolucion_id) === String(d.id) && !bool_(x.anulada); }).map(function (x) {
    var a = abonos[String(x.abono_id)] || {}, de = cx.cuentas[String(a.cuenta_id)];
    return { abono_id: x.abono_id, fecha: soloFecha_(a.fecha) || '', medio: de ? de.nombre : 'Antes de esta app', monto_cop: pesos_(x.monto_cop) };
  });
  o.saldo_cliente = abonosSuma_(facturasAbiertas_(d.tercero_id), 'saldo');
  o.a_favor_cliente = saldosAFavor_()[d.tercero_id] || 0;
  if (usuario.rol === 'admin' && c && !o.anulada && soloFecha_(c.fecha_saldo) && o.fecha < soloFecha_(c.fecha_saldo)) o.caja_desde = soloFecha_(c.fecha_saldo);
  return o;
}

/**
 * devolverAFavor {cliente_id, cuenta_id (de dónde sale), monto (en la moneda de la cuenta), tasa? (si es USDT), fecha?, nota?, confirmar_debe?}
 * → devolución con sus abonos, saldo_cliente, a_favor_cliente y aviso (si la cuenta queda en negativo o la fecha es anterior a su saldo inicial).
 * Gasta primero el abono más viejo que tenga plata disponible: queda una fila en aplicacion_abonos, sin factura y con devolucion_id. Así lo que tiene a favor
 * y lo disponible de cada abono dan bien en toda la app, y el abono dice qué pasó con esa plata. No es un gasto ni cambia la ganancia (el 4x1000 sí es gasto).
 */
function accionDevolverAFavor_(data, usuario) {
  data = data || {};
  var fecha = fechaDato_(data.fecha, 'de la devolución'), nota = textoDato_(data.nota, 200);
  return conLock_(function () {
    var t = tercerosFicha_(data.cliente_id, usuario, 'el cliente'), aFavor = saldosAFavor_()[t.id] || 0;
    if (!aFavor) throw err_('VALIDATION', t.nombre + ' no tiene plata a favor para devolverle.');
    var c = cuentaActiva_(data.cuenta_id), usdt = monedaCuenta_(c) === 'USDT';
    var monto = montoDato_(data.monto, 'el valor de la devolución', { decimales: usdt ? 2 : 0 }), tasa = usdt ? tasaDato_(data.tasa) : '', cop = usdt ? Math.round(monto * tasa) : monto;
    if (usdt && Math.abs(cop - aFavor) < ABONOS_REDONDEO) cop = aFavor; // en USDT la cuenta casi nunca da exacta: así no le quedan $9 a favor ni faltan $7 para devolverle todo
    if (cop > aFavor) {
      throw err_('VALIDATION', t.nombre + ' tiene ' + formatoPesos_(aFavor) + ' a favor y ' + (usdt ? formatoUsdt_(monto) + ' a ' + formatoPesos_(tasa) + ' son ' + formatoPesos_(cop) : 'usted escribió ' + formatoPesos_(cop)) + '. No se le puede devolver más de lo que tiene.');
    }
    var debe = abonosSuma_(facturasAbiertas_(t.id), 'saldo');
    if (debe > 0 && !bool_(data.confirmar_debe)) { // solo pasa con saldos a favor que se cargaron de antes: lo que se hace en la app se aplica solo
      pedirConfirmacion_('confirmar_debe', t.nombre + ' también debe ' + formatoPesos_(debe) + '. Lo que tiene a favor sirve para pagar eso, sin sacar plata.\n¿Devolverle la plata de todas formas?');
    }

    var queda = cop, partes = [];
    abonosDisponibles_(t.id).forEach(function (x) {
      var m = Math.min(queda, x.disponible), pago = soloFecha_(x.abono.fecha) || '';
      if (m <= 0) return;
      if (pago > fecha) throw err_('VALIDATION', 'La fecha de la devolución no puede ser anterior al ' + fechaTexto_(pago) + ': ese día pagó ' + t.nombre + ' la plata que se le devuelve.');
      partes.push({ abono: x.abono, monto: m });
      queda -= m;
    });
    var d = insertar_('devoluciones', {
      id: siguienteId_('DV'), fecha: fecha, tercero_id: t.id, cuenta_id: c.id, moneda: usdt ? 'USDT' : 'COP', monto_moneda: monto, tasa: tasa, monto_cop: cop,
      nota: nota, usuario: usuario.email, anulada: false, anulada_motivo: '', creado: ahoraISO_()
    });
    var ids = siguientesIds_('AP', partes.length);
    insertarVarios_('aplicacion_abonos', partes.map(function (p, i) {
      return { id: ids[i], abono_id: p.abono.id, venta_id: '', monto_cop: p.monto, utilidad_realizada: '', fija: false, anulada: false, fecha: hoyISO_(), devolucion_id: d.id };
    }));
    registrarCaja_({ fecha: fecha, cuenta_id: c.id, tipo: 'devolucion_cliente', monto: -monto, tasa: tasa, monto_cop: cop, ref_tipo: 'devoluciones', ref_id: d.id, nota: t.nombre }, usuario);
    var o = abonosDevolucionDetalle_(d, usuario);
    registrarBitacora_(usuario.email, 'devolverAFavor', 'devoluciones', d.id, null, {
      cliente: o.cliente, fecha: o.fecha, salio_de: o.medio, valor: abonosValorTxt_(o), de_lo_pagado: o.abonos.map(function (a) { return 'abono ' + (a.fecha ? 'del ' + fechaTexto_(a.fecha) : 'sin fecha') + ': ' + formatoPesos_(a.monto_cop); }).join('; '), queda_a_favor: o.a_favor_cliente, nota: o.nota
    });
    o.aviso = bancosAviso_([c.id], fecha);
    return o;
  });
}

/** getDevolucion {id} → devolución con sus abonos, saldo_cliente y a_favor_cliente */
function accionGetDevolucion_(data, usuario) { return abonosDevolucionDetalle_(exigir_('devoluciones', data && data.id, 'la devolución'), usuario); }

/**
 * anularDevolucion {id, motivo, confirmar_conciliado?} → devolución + aplicado:[{venta_id, numero, fecha, monto_cop, saldo}]
 * La plata (y su 4x1000) vuelve a la cuenta y al cliente le queda otra vez a favor. Si entre tanto quedó debiendo, con eso se paga lo más viejo: es `aplicado`.
 */
function accionAnularDevolucion_(data, usuario) {
  data = data || {};
  var motivo = textoDato_(data.motivo, 200);
  if (!motivo) throw err_('VALIDATION', 'Escriba el motivo de la anulación.');
  return conLock_(function () {
    var d = exigir_('devoluciones', data.id, 'la devolución');
    if (bool_(d.anulada)) throw err_('VALIDATION', 'Esa devolución ya estaba anulada' + (vacio_(d.anulada_motivo) ? '.' : ' (' + d.anulada_motivo + ').'));
    if (cajaConciliada_('devoluciones', d.id) && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', 'Esta devolución ya está conciliada con el extracto del banco. Si la anula, esa conciliación deja de cuadrar y toca hacerla otra vez.\n¿Anularla de todas formas?');
    }
    filas_('aplicacion_abonos').forEach(function (x) { if (String(x.devolucion_id) === String(d.id) && !bool_(x.anulada)) actualizar_('aplicacion_abonos', x, { anulada: true }); });
    actualizar_('devoluciones', d, { anulada: true, anulada_motivo: motivo });
    anularCaja_('devoluciones', d.id);
    var aplicado = abonosUsarAFavor_(d.tercero_id), o = abonosDevolucionDetalle_(d, usuario);
    o.aplicado = aplicado;
    registrarBitacora_(usuario.email, 'anularDevolucion', 'devoluciones', d.id, { anulada: false }, {
      anulada: true, cliente: o.cliente, fecha: o.fecha, salio_de: o.medio, valor: abonosValorTxt_(o), motivo: motivo, reparto: abonosReparto_({ aplicado: aplicado, sin_aplicar: 0 }), queda_a_favor: o.a_favor_cliente
    });
    return o;
  });
}

// ---------- Consultar ----------

/** {desde?, hasta?} de una consulta: '' = sin límite. */
function abonosPeriodo_(data) {
  var p = { desde: fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta: fechaDato_(data.hasta, 'final', { vacia: true, futura: true }) };
  if (p.desde && p.hasta && p.desde > p.hasta) throw err_('VALIDATION', 'La fecha inicial debe ser anterior a la final.');
  return p;
}

/** getAbono {id} → abono con saldo_cliente */
function accionGetAbono_(data, usuario) { return abonosDetalle_(exigir_('abonos', data && data.id, 'el abono'), usuario); }

/**
 * listarAbonos {desde?, hasta?, cliente_id?, medio_id?, texto? (cliente, factura, medio, nota o valor), soporte?: 'enviado'|'pendiente', incluir_anulados?}
 * → {abonos:[abono sin saldo_cliente] (más nuevo primero), total_cop, por_medio:[{medio_id, medio, moneda, monto_moneda, monto_cop, n}], a_favor:[{cliente_id, cliente, telefono, a_favor}],
 *    devoluciones:[lo de abonosDevolucion_] (con los mismos filtros; ninguna si se filtra por soporte), devuelto_cop}
 * Los totales no cuentan los anulados. total_cop y por_medio son lo que entró; lo que se devolvió va aparte, en devuelto_cop.
 * a_favor = todos los clientes que hoy tienen plata sin aplicar (no depende de los filtros).
 */
function accionListarAbonos_(data) {
  data = data || {};
  var per = abonosPeriodo_(data), soporte = norm_(data.soporte), anulados = bool_(data.incluir_anulados), partes = norm_(data.texto).split(' ').filter(function (p) { return p; });
  if (soporte && soporte !== 'enviado' && soporte !== 'pendiente') throw err_('VALIDATION', 'El filtro de soporte debe ser enviado o pendiente.');
  var cx = abonosContexto_();
  /** Los filtros que son iguales para un abono y para una devolución. */
  function pide(a) {
    if (!anulados && (bool_(a.anulado) || bool_(a.anulada))) return false;
    if (!vacio_(data.cliente_id) && String(a.tercero_id) !== String(data.cliente_id)) return false;
    if (!vacio_(data.medio_id) && String(a.cuenta_id) !== String(data.medio_id)) return false;
    var f = soloFecha_(a.fecha) || '';
    return !(per.desde && f < per.desde) && !(per.hasta && (!f || f > per.hasta));
  }
  function dice(o, mas) {
    if (!partes.length) return true;
    var t = norm_([o.cliente, o.medio, o.nota, o.monto_cop, formatoPesos_(o.monto_cop), formatoUsdt_(o.monto_moneda)].concat(mas).join(' '));
    return partes.every(function (p) { return t.indexOf(p) !== -1; });
  }
  function recientes(a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(a.id) < String(b.id) ? 1 : -1; }
  var lista = filas_('abonos').filter(pide).map(function (a) { return abonosFormato_(a, cx); }).filter(function (o) {
    if (soporte === 'enviado' && !(o.soporte_enviado || o.soporte_remision)) return false;
    if (soporte === 'pendiente' && (o.soporte_enviado || o.soporte_remision || o.anulado || o.origen === 'migracion')) return false;
    return dice(o, o.aplicado.map(function (x) { return x.numero; }));
  }).sort(recientes);
  var devoluciones = soporte ? [] : filas_('devoluciones').filter(pide).map(function (d) { return abonosDevolucion_(d, cx); }).filter(function (o) { return dice(o, 'devolución'); }).sort(recientes);
  var total = 0, medios = {};
  lista.forEach(function (o) {
    if (o.anulado) return;
    var m = medios[o.medio_id] = medios[o.medio_id] || { medio_id: o.medio_id, medio: o.medio, moneda: o.moneda, monto_moneda: 0, monto_cop: 0, n: 0 };
    m.monto_moneda = redondear_(m.monto_moneda + o.monto_moneda, 2); m.monto_cop += o.monto_cop; m.n++;
    total += o.monto_cop;
  });
  return {
    abonos: lista, total_cop: total,
    por_medio: Object.keys(medios).map(function (k) { return medios[k]; }).sort(function (a, b) { return b.monto_cop - a.monto_cop; }),
    a_favor: Object.keys(cx.aFavor).map(function (id) {
      var t = cx.terceros[id];
      return { cliente_id: id, cliente: t ? t.nombre : '', telefono: t && !vacio_(t.telefono_whatsapp) ? String(t.telefono_whatsapp) : '', a_favor: cx.aFavor[id] };
    }).sort(function (a, b) { return b.a_favor - a.a_favor; }),
    devoluciones: devoluciones, devuelto_cop: abonosSuma_(devoluciones.filter(function (d) { return !d.anulada; }), 'monto_cop')
  };
}

// ---------- Anular ----------

/**
 * anularAbono {id, motivo, confirmar_conciliado?} → abono + facturas_liberadas:[{venta_id, numero, fecha, monto_cop (lo que tenía de este abono), saldo (lo que debe ahora)}]
 * La plata sale de la cuenta, las facturas vuelven a deber y, si el cliente tenía saldo a favor de otros abonos, se usa en la más vieja.
 */
function accionAnularAbono_(data, usuario) {
  data = data || {};
  var motivo = textoDato_(data.motivo, 200);
  if (!motivo) throw err_('VALIDATION', 'Escriba el motivo de la anulación.');
  return conLock_(function () {
    var a = exigir_('abonos', data.id, 'el abono');
    if (bool_(a.anulado)) throw err_('VALIDATION', 'Ese abono ya estaba anulado' + (vacio_(a.anulado_motivo) ? '.' : ' (' + a.anulado_motivo + ').'));
    exigirSinDevolucion_(a); // antes de preguntar por el banco: con una devolución viva no se puede anular de ninguna forma
    if (cajaConciliada_('abonos', a.id) && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', 'Este abono ya está conciliado con el extracto del banco. Si lo anula, esa conciliación deja de cuadrar y toca hacerla otra vez.\n¿Anularlo de todas formas?');
    }
    var antes = abonosFormato_(a, abonosContexto_());
    anularAbono_(a, motivo);
    var o = abonosDetalle_(a, usuario), ventas = mapa_('ventas');
    o.facturas_liberadas = antes.aplicado.map(function (x) { return { venta_id: x.venta_id, numero: x.numero, fecha: x.fecha, monto_cop: x.monto_cop, saldo: pesos_((ventas[x.venta_id] || {}).saldo) }; });
    registrarBitacora_(usuario.email, 'anularAbono', 'abonos', a.id, { anulado: false, reparto: abonosReparto_(antes) }, { anulado: true, reparto: '', cliente: o.cliente, valor: abonosValorTxt_(o), motivo: motivo, debe: o.saldo_cliente });
    avisarSiAsistente_(usuario, 'abono', 'anuló el abono de ' + abonosValorTxt_(o) + ' de ' + o.cliente + ': ' + motivo, 'abonos', a.id);
    return o;
  });
}

// ---------- Estado de cuenta ----------

/**
 * getEstadoCuenta {cliente_id, desde?, hasta?} → lo de estadoDeCuenta_ + {vencido_cop, vencidas, cobro, cobros (cobrosEnEstado_)} y, en cada factura, `vencida`.
 * Vencida = pasó su fecha de vencimiento; si no la tiene (las de antes de esta app), pasó el plazo del cliente. Sin fecha no se marca.
 */
function accionGetEstadoCuenta_(data, usuario) {
  data = data || {};
  var per = abonosPeriodo_(data), t = tercerosFicha_(data.cliente_id, usuario, 'el cliente'), e = estadoDeCuenta_(t, per.desde, per.hasta), hoy = hoyISO_(), plazo = plazoDe_(t);
  e.vencido_cop = 0; e.vencidas = 0;
  e.facturas.forEach(function (f) {
    var limite = f.vence || (!f.fecha ? '' : f.tipo === 'contado' ? f.fecha : sumarDias_(f.fecha, plazo));
    f.vencida = !!limite && limite < hoy;
    if (f.vencida) { e.vencido_cop += f.saldo; e.vencidas++; }
  });
  cobrosEnEstado_(e, usuario);
  if (usuario.rol === 'admin') return e;
  e.cliente = tercerosPara_(t, usuario);
  return quitarSensibles_(e); // las facturas traen costo y ganancia: para el asistente se quitan aquí mismo
}
