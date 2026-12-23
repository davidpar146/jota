/**
 * JOTA - Ventas y facturas: vender, consultar, corregir, devolver un equipo y anular.
 * Las cuentas (total, saldo, ganancia y a qué factura va cada pago) las hace VentasNucleo.gs; aquí se revisa lo que manda la app.
 */

function accionesVentas_() {
  return {
    crearVenta: { fn: accionCrearVenta_, roles: AMBOS },
    listarVentas: { fn: accionListarVentas_, roles: AMBOS },
    getVenta: { fn: accionGetVenta_, roles: AMBOS },
    editarVenta: { fn: accionEditarVenta_, roles: SOLO_ADMIN },
    devolverEquipoVenta: { fn: accionDevolverEquipoVenta_, roles: SOLO_ADMIN },
    anularVenta: { fn: accionAnularVenta_, roles: SOLO_ADMIN }
  };
}

// ---------- Datos que llegan ----------

function ventasTipo_(t) {
  var n = norm_(t);
  if (n !== 'contado' && n !== 'credito') throw err_('VALIDATION', 'Diga si la venta es de contado o a crédito.');
  return n;
}

/** Fecha de vencimiento de una factura a crédito; '' si no viene (entonces sale del plazo del cliente). */
function ventasVence_(valor, fecha) {
  var v = fechaDato_(valor, 'de vencimiento', { vacia: true, futura: true });
  if (v && fecha && v < fecha) throw err_('VALIDATION', 'La factura no puede vencer antes de la fecha de la venta (' + fechaTexto_(fecha) + ').');
  return v;
}

/** Factura que se va a cambiar: existe y no está anulada. */
function ventasViva_(id) {
  var v = exigir_('ventas', id, 'la factura');
  if (norm_(v.estado) === 'anulada') throw err_('VALIDATION', 'La factura ' + ventasNumero_(v) + ' está anulada: ya no se puede cambiar.');
  return v;
}

function ventasNumero_(v) { return vacio_(v.numero) ? 'sin número' : String(v.numero); }

function ventasNombreEquipo_(eq) {
  var p = eq ? buscar_('productos', 'id', eq.producto_id) : null;
  return (nombreProducto_(p) || 'Equipo') + (eq ? ' (' + eq.imei + ')' : '');
}

/** Motivo obligatorio para anular o devolver: queda en la factura y en la bitácora. */
function ventasMotivo_(v, que) {
  var m = textoDato_(v, 200);
  if (!m) throw err_('VALIDATION', 'Escriba el motivo de la ' + que + '.');
  return m;
}

/** Bodega a la que vuelven los equipos. '' = la misma de donde salieron. */
function ventasBodega_(id) {
  if (vacio_(id)) return '';
  var b = exigir_('bodegas', id, 'la bodega');
  if (tipoBodega_(b.tipo) === 'consignacion' || !(vacio_(b.activa) || bool_(b.activa))) throw err_('VALIDATION', 'Los equipos deben volver a una bodega propia y activa. Elija otra.');
  return b.id;
}

/** Nombre de quien tiene un equipo entregado en consignación. */
function ventasQuienLoTiene_(eq) {
  var c = filas_('consignaciones').filter(function (x) {
    var e = norm_(x.estado).replace(/\s+/g, '_');
    return String(x.equipo_id) === String(eq.id) && (!e || e === 'en_consignacion');
  })[0];
  var b = buscar_('bodegas', 'id', eq.bodega_id), t = buscar_('terceros', 'id', c ? c.tercero_id : b ? b.tercero_id : '');
  return t ? t.nombre : b ? b.nombre : 'un cliente';
}

/** Por qué no se puede vender un equipo; '' si se puede. */
function ventasPorQueNo_(eq) {
  var est = estadoEquipo_(eq.estado), b = buscar_('bodegas', 'id', eq.bodega_id);
  if (ventaAMedias_(eq)) return '';
  if (est === 'vendido') {
    var l = vacio_(eq.venta_linea_id) ? null : buscar_('venta_lineas', 'id', eq.venta_linea_id), v = l ? buscar_('ventas', 'id', l.venta_id) : null;
    var t = v ? buscar_('terceros', 'id', v.cliente_id) : null;
    return 'ya se vendió' + (v ? ' en la factura ' + ventasNumero_(v) + (t ? ' a ' + t.nombre : '') : '') + '. Quítelo de la lista.';
  }
  if (est === 'consignado' || (est === 'disponible' && b && tipoBodega_(b.tipo) === 'consignacion')) {
    return 'está en consignación con ' + ventasQuienLoTiene_(eq) + '. Si él lo compró, facture desde Cartera › Consignación; si no, recíbalo de vuelta primero.';
  }
  if (est !== 'disponible' && est !== 'reparacion') return (est === 'baja' ? 'está dado de baja' : 'no está disponible') + '. Quítelo de la lista.';
  return '';
}

/**
 * Equipos de la venta ya revisados, con su precio para este cliente: lo que necesita registrarVenta_.
 * Los que no se pueden vender se dicen todos juntos, para corregir la lista una sola vez.
 */
function ventasLineas_(data, cliente, margen, usuario) {
  var lista = Array.isArray(data.lineas) ? data.lineas : [];
  if (!lista.length) throw err_('VALIDATION', 'Agregue al menos un equipo a la venta.');
  var porId = mapa_('equipos'), productos = mapa_('productos'), vistos = {}, malos = [], enServicio = [], vendido = false;
  var lineas = lista.map(function (x) {
    x = x || {};
    var eq = porId[String(x.equipo_id === undefined || x.equipo_id === null ? '' : x.equipo_id).trim()];
    if (!eq) throw err_('VALIDATION', 'Uno de los equipos de la lista no existe en el inventario. Quítelo y vuelva a buscarlo.');
    var p = productos[String(eq.producto_id)], nombre = nombreProducto_(p) || 'Equipo', quien = nombre + ' (' + eq.imei + ')';
    if (vistos[eq.id]) throw err_('VALIDATION', quien + ' está repetido en la lista. Déjelo una sola vez.');
    vistos[eq.id] = true;
    var no = ventasPorQueNo_(eq);
    if (no) { malos.push(quien + ' ' + no); if (estadoEquipo_(eq.estado) === 'vendido') vendido = true; return null; }
    if (estadoEquipo_(eq.estado) === 'reparacion') enServicio.push(quien);
    var suyo = usuario.rol === 'admin' ? margenDato_(x.margen_tipo, x.margen_valor) : null;
    var r = precioPara_(eq, p, cliente, suyo || margen);
    return {
      equipo: eq, producto: nombre, precio_cop: montoDato_(x.precio_cop, 'el precio de ' + quien), precio_sugerido: r.sugerido === null ? '' : r.sugerido,
      margen_tipo: suyo ? suyo.tipo : '', margen_valor: suyo ? suyo.valor : '', cotizado: r, bajo_minimo: bajoMinimo_(x.precio_cop, r)
    };
  });
  // CONFLICT: alguien lo vendió mientras esta persona armaba la factura
  if (malos.length) throw err_(vendido ? 'CONFLICT' : 'VALIDATION', malos.length === 1 ? malos[0] : 'Hay equipos que no se pueden vender:\n• ' + malos.join('\n• '));
  if (enServicio.length && !bool_(data.confirmar_reparacion)) {
    pedirConfirmacion_('confirmar_reparacion', (enServicio.length === 1 ? 'Este equipo está' : 'Estos equipos están') + ' en servicio técnico:\n• ' + enServicio.join('\n• ') + '\n¿Venderlo' + (enServicio.length === 1 ? '' : 's') + ' de todas formas?');
  }
  return lineas;
}

/**
 * Pagos que manda la app, ya revisados. Van primero los que son en pesos: así el que es en USDT queda de último y
 * registrarAbono_ puede completar los pesos que se pierden al pasar la tasa a dos decimales.
 */
function ventasPagos_(lista) {
  return (Array.isArray(lista) ? lista : []).filter(function (p) { return p && !(vacio_(p.medio_id) && vacio_(p.monto)); }).map(function (p) {
    var c = cuentaActiva_(p.medio_id), usdt = monedaCuenta_(c) === 'USDT';
    var monto = montoDato_(p.monto, 'el valor que pagó en ' + c.nombre, { decimales: usdt ? 2 : 0 }), tasa = usdt ? tasaDato_(p.tasa) : '';
    return { medio_id: c.id, medio: c.nombre, monto: monto, tasa: tasa, usdt: usdt, cop: usdt ? Math.round(monto * tasa) : monto };
  }).sort(function (a, b) { return (a.usdt ? 1 : 0) - (b.usdt ? 1 : 0); });
}

/** Cuánto sobra de los pagos después de cubrir `porPagar`, con la misma cuenta que hace registrarAbono_ al guardar. */
function ventasSobra_(pagos, porPagar) {
  var falta = porPagar, sobra = 0;
  pagos.forEach(function (p) {
    var cop = p.usdt && falta > 0 && Math.abs(p.cop - falta) < 1000 ? falta : p.cop;
    sobra += Math.max(cop - falta, 0);
    falta = Math.max(falta - cop, 0);
  });
  return sobra;
}

/** Lo que debe un cliente en facturas. */
function ventasDebe_(clienteId) { return facturasAbiertas_(clienteId).reduce(function (s, f) { return s + pesos_(f.saldo); }, 0); }

/** Qué pasa con la plata que sobra: paga lo que debe de antes o le queda a favor. */
function ventasTextoSobra_(cliente, sobra) {
  var debe = ventasDebe_(cliente.id);
  if (!debe) return 'quedan a favor de ' + cliente.nombre + ' para su próxima compra';
  if (debe >= sobra) return 'se abonan a lo que ' + cliente.nombre + ' debe de antes (' + formatoPesos_(debe) + ')';
  return 'pagan los ' + formatoPesos_(debe) + ' que ' + cliente.nombre + ' debe de antes y le quedan ' + formatoPesos_(sobra - debe) + ' a favor';
}

// ---------- Lo que recibe la app ----------

/** Quita del objeto lo que el asistente no puede ver (el filtro general es la segunda barrera). */
function ventasSinCostos_(o, usuario) {
  if (usuario.rol !== 'admin') ['costo_total', 'utilidad', 'utilidad_pct', 'margen_tipo', 'margen_valor'].forEach(function (k) { delete o[k]; });
  return o;
}

/**
 * detalleVenta_ + saldo_cliente (lo que debe en total) y a_favor_cliente; en cada línea, bodega_id y bodega (a la que vuelve si se devuelve o se
 * anula) y bodega_salio (true si es la misma de donde salió; false si estaba en consignación o esa bodega ya se cerró);
 * en cada abono, con_factura (true si se registró al hacer la venta) y, para el administrador, caja_desde si es anterior al saldo inicial de la cuenta
 * (paga la factura, pero no cambia ese saldo porque ya lo incluía). pagos_factura: todo lo que se pagó al hacerla, que es lo que se anula con
 * anular_pagos (puede ser más de lo que hoy tiene aplicado, si se devolvió un equipo); pagos_en_otras: la parte de eso que abonó otras facturas;
 * pagos_devueltos: la parte de eso que ya se le devolvió al cliente (si hay, esos pagos no se pueden anular sin anular antes la devolución).
 */
function ventasDetalle_(v, usuario) {
  var cx = contextoVentas_(), o = detalleVenta_(v, usuario.rol, cx), id = String(v.cliente_id), filas = {}, suyos = {};
  (cx.lineasDe[v.id] || []).forEach(function (l) { filas[l.id] = l; });
  o.lineas.forEach(function (l) {
    var b = bodegaDeRegreso_(filas[l.id].bodega_id);
    l.bodega_id = b ? b.id : ''; l.bodega = b ? b.nombre : ''; l.bodega_salio = !!b && String(b.id) === String(filas[l.id].bodega_id);
    // el sugerido que salió de un margen puesto a mano deja ver ese margen (con 0 % es el costo): no es para el asistente
    if (usuario.rol !== 'admin' && !(vacio_(filas[l.id].margen_tipo) && vacio_(v.margen_tipo))) l.precio_sugerido = null;
  });
  o.pagos_factura = ventasPagosPropios_(v).reduce(function (s, a) { suyos[a.id] = true; return s + pesos_(a.monto_cop); }, 0);
  o.pagos_en_otras = 0; o.pagos_devueltos = 0;
  filas_('aplicacion_abonos').forEach(function (a) {
    if (!suyos[a.abono_id] || bool_(a.anulada) || String(a.venta_id) === String(v.id)) return;
    o[vacio_(a.devolucion_id) ? 'pagos_en_otras' : 'pagos_devueltos'] += pesos_(a.monto_cop);
  });
  o.abonos.forEach(function (a) {
    a.con_factura = !!suyos[a.abono_id];
    var c = usuario.rol === 'admin' ? cx.cuentas[String((cx.abonos[a.abono_id] || {}).cuenta_id)] : null, desde = c ? soloFecha_(c.fecha_saldo) : '';
    if (desde && a.fecha && a.fecha < desde) a.caja_desde = desde;
  });
  o.saldo_cliente = ventasDebe_(id);
  o.a_favor_cliente = saldosAFavor_()[id] || 0;
  return ventasSinCostos_(o, usuario);
}

// ---------- Crear ----------

/**
 * crearVenta {cliente_id, fecha?, tipo, vence?, observacion?, recibe? (nombre y cédula), margen_tipo?, margen_valor?, guardar_margen?, lineas:[{equipo_id, precio_cop, margen_tipo?, margen_valor?}],
 * pagos:[{medio_id, monto, tasa?}], usar_a_favor?, numero? (el que ya tenía; solo administrador), confirmar_minimo?, confirmar_reparacion?, confirmar_excedente?, confirmar_cupo?} → detalle de la factura.
 */
function accionCrearVenta_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var esAdmin = usuario.rol === 'admin', cliente = tercerosFicha_(data.cliente_id, usuario, 'el cliente');
    if (!terceroActivo_(cliente)) throw err_('VALIDATION', tercerosInactiva_(cliente, '. ' + (esAdmin ? 'Actívelo en Ventas › Clientes para poder venderle.' : 'Pídale al administrador que lo active para poder venderle.')));
    var fecha = fechaDato_(data.fecha, 'de la venta'), tipo = ventasTipo_(data.tipo), vence = tipo === 'credito' ? ventasVence_(data.vence, fecha) : '';
    var margen = esAdmin ? margenDato_(data.margen_tipo, data.margen_valor) : null; // el asistente no pone márgenes: se ignoran
    if (esAdmin && bool_(data.guardar_margen) && !margen) throw err_('VALIDATION', 'Escriba el margen de esta factura para dejárselo al cliente, o quite esa casilla.');
    var lineas = ventasLineas_(data, cliente, margen, usuario), total = lineas.reduce(function (s, l) { return s + l.precio_cop; }, 0);

    var pagos = ventasPagos_(data.pagos), usaFavor = tipo === 'contado' && bool_(data.usar_a_favor), aFavor = saldosAFavor_()[cliente.id] || 0;
    var previo = usaFavor ? Math.min(aFavor, total) : 0, sobra = ventasSobra_(pagos, total - previo);
    if (sobra > 0 && !bool_(data.confirmar_excedente)) {
      pedirConfirmacion_('confirmar_excedente', 'Los pagos suman ' + formatoPesos_(total - previo + sobra) + ' y solo faltaban ' + formatoPesos_(total - previo) + '. Los ' + formatoPesos_(sobra) + ' que sobran ' +
        ventasTextoSobra_(cliente, sobra) + '. ¿Está bien?');
    }
    var r = registrarVenta_({
      cliente: cliente, fecha: fecha, tipo: tipo, vence: vence, observacion: textoDato_(data.observacion, 500), recibe: tercerosRecibe_(data.recibe), origen: 'venta',
      margen_tipo: margen ? margen.tipo : '', margen_valor: margen ? margen.valor : '', lineas: lineas, pagos: pagos, usar_a_favor: usaFavor, numero: esAdmin ? data.numero : ''
    }, usuario), v = r.venta;
    if (sobra > 0) aplicarFifo_(cliente.id); // lo que pagó de más abona lo más viejo que debe
    ventasMargenes_(lineas, v, cliente, margen, usuario);
    if (margen) ventasMargen_(v, cliente, margen, bool_(data.guardar_margen), usuario);
    var debia = cobrosRevisarCupo_(v, cliente, usuario, data);
    protegerPrecios_(lineas, usuario, data, cliente); // de último: ver por qué en PreciosNucleo

    registrarBitacora_(usuario.email, 'crearVenta', 'ventas', v.id, null, {
      numero: v.numero, fecha: fecha, cliente: cliente.nombre, tipo: tipo, vence: v.vence, total_cop: total, saldo: v.saldo,
      equipos: lineas.map(function (l) { return l.equipo.imei + ' ' + l.producto + ': ' + formatoPesos_(l.precio_cop); }),
      pagos: pagos.map(function (p) { return p.medio + ': ' + (p.usdt ? formatoUsdt_(p.monto) + ' a ' + formatoPesos_(p.tasa) : formatoPesos_(p.monto)); }),
      saldo_a_favor_antes: aFavor || '', observacion: v.observacion, recibe: v.recibe
    });
    var rebaja = lineas.reduce(function (s, l) { return s + (l.precio_sugerido === '' ? 0 : Math.max(l.precio_sugerido - l.precio_cop, 0)); }, 0);
    avisarSiAsistente_(usuario, 'venta', 'vendió ' + (lineas.length === 1 ? lineas[0].producto + ' IMEI ' + lineas[0].equipo.imei : lineas.length + ' equipos') + ' a ' + cliente.nombre + ' por ' + formatoPesos_(total) +
      ' (factura ' + v.numero + (tipo === 'credito' ? ', a crédito: debe ' + formatoPesos_(v.saldo) : ', de contado') + avisoFecha_(fecha) + ')' +
      (lineas.length === 1 ? '' : ': ' + consigLista_(lineas.map(function (l) { return l.producto + ' (' + l.equipo.imei + ') a ' + formatoPesos_(l.precio_cop); }))) + avisoPago_(pagos, previo || r.favor, fecha) +
      (rebaja ? '. Rebajó ' + formatoPesos_(rebaja) + ' frente al precio sugerido' : '') + debia + avisoProteccion_(lineas), 'ventas', v.id);
    return ventasDetalle_(v, usuario);
  });
}

/** Deja constancia de cada equipo que se vendió con un margen distinto del de la factura (o del cliente). */
function ventasMargenes_(lineas, v, cliente, margen, usuario) {
  var antes = margen || margenDe_(cliente);
  lineas.forEach(function (l) {
    if (!l.margen_tipo || (l.margen_tipo === antes.tipo && Number(l.margen_valor) === Number(antes.valor))) return;
    registrarMargen_(cliente.id, v.id, { tipo: l.margen_tipo, valor: l.margen_valor }, antes, usuario, 'solo para ' + l.producto + ' (' + l.equipo.imei + ')');
  });
}

/** Deja constancia del margen puesto a mano en la factura y, si lo pidieron, lo deja como margen del cliente. */
function ventasMargen_(v, cliente, margen, guardar, usuario) {
  var antes = margenDe_(cliente), propio = margenDato_(cliente.margen_tipo, cliente.margen_valor);
  registrarMargen_(cliente.id, v.id, margen, antes, usuario, 'margen de la factura ' + v.numero);
  if (!guardar || (propio && propio.tipo === margen.tipo && propio.valor === margen.valor)) return;
  actualizar_('terceros', cliente, { margen_tipo: margen.tipo, margen_valor: margen.valor });
  registrarMargen_(cliente.id, '', margen, propio, usuario, 'quedó como margen del cliente desde la factura ' + v.numero);
  registrarBitacora_(usuario.email, 'cambiarMargen', 'terceros', cliente.id, { margen_tipo: propio ? propio.tipo : '', margen_valor: propio ? propio.valor : '' }, { margen_tipo: margen.tipo, margen_valor: margen.valor });
}

// ---------- Consultar ----------

/**
 * listarVentas {desde?, hasta?, cliente_id?, estado?, texto?, soporte?} → {ventas, sin_fecha, totales, cliente (solo si piden uno)}.
 * - Cada factura es resumenVenta_ + detalle:[{producto, imei, otros (IMEI 2 y serial), precio_cop, devuelta, y para el administrador costo}]: con eso la app busca por IMEI y exporta sin otra llamada.
 * - sin_fecha: las facturas que no tienen fecha y cumplen lo demás. Con un rango de fechas no caen en ninguno y nadie las encontraría para corregirlas.
 * - totales cuenta solo las de `ventas` que no están anuladas; para el administrador trae utilidad y sin_ganancia (a cuántas les falta algún costo).
 * - cliente: {id, nombre, saldo, a_favor, facturas (cuántas debe), dias, semaforo, plazo_dias, cupo_cop}: lo que Nueva venta avisa al elegirlo.
 */
function accionListarVentas_(data, usuario) {
  data = data || {};
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  var clienteId = vacio_(data.cliente_id) ? '' : String(data.cliente_id).trim(), estado = norm_(data.estado), soporte = norm_(data.soporte);
  if (estado && ['abierta', 'pagada', 'anulada'].indexOf(estado) === -1) throw err_('VALIDATION', 'Ese estado de factura no existe.');
  if (soporte && soporte !== 'enviado' && soporte !== 'pendiente') throw err_('VALIDATION', 'El soporte puede estar enviado o pendiente.');
  var palabras = norm_(data.texto).split(' ').filter(function (x) { return x; }), esAdmin = usuario.rol === 'admin';
  var cx = contextoVentas_(), ventas = [], sinFecha = [], tot = { facturas: 0, equipos: 0, total_cop: 0, saldo: 0 };
  if (esAdmin) { tot.utilidad = 0; tot.sin_ganancia = 0; }
  filas_('ventas').forEach(function (v) {
    if (clienteId && String(v.cliente_id) !== clienteId) return;
    var f = soloFecha_(v.fecha) || '';
    if (f && ((desde && f < desde) || (hasta && f > hasta))) return;
    var o = resumenVenta_(v, cx);
    if (estado && o.estado !== estado) return;
    if (soporte && (o.estado === 'anulada' || o.soporte_enviado !== (soporte === 'enviado') || (soporte !== 'enviado' && o.origen === 'migracion'))) return; // a lo de antes de la app no hay soporte que enviarle
    o.detalle = (cx.lineasDe[v.id] || []).map(function (l) {
      var e = equipoDeLinea_(l.equipo_id, cx), d = { producto: e.producto, imei: e.imei || e.serie, otros: '', precio_cop: pesos_(l.precio_cop), devuelta: bool_(l.devuelta) };
      d.otros = [(cx.equipos[String(l.equipo_id)] || {}).imei2, e.serie].filter(function (x) { return !vacio_(x) && String(x) !== d.imei; }).join(' ');
      if (esAdmin) d.costo = vacio_(l.costo) ? null : pesos_(l.costo);
      return d;
    });
    if (palabras.length) {
      var hay = norm_([o.numero, o.cliente, o.observacion].concat(o.detalle.map(function (d) { return d.producto + ' ' + d.imei + ' ' + d.otros; })).join(' '));
      if (!palabras.every(function (p) { return hay.indexOf(p) !== -1; })) return;
    }
    ventasSinCostos_(o, usuario);
    if (!f && (desde || hasta)) { sinFecha.push(o); return; }
    ventas.push(o);
    if (o.estado === 'anulada') return;
    tot.facturas++; tot.equipos += o.equipos; tot.total_cop += o.total_cop; tot.saldo += o.saldo;
    if (esAdmin) { if (o.utilidad === '') tot.sin_ganancia++; else tot.utilidad += o.utilidad; }
  });
  var res = { ventas: ventas.sort(ventasNuevaPrimero_), sin_fecha: sinFecha.sort(ventasNuevaPrimero_), totales: tot };
  if (clienteId) res.cliente = ventasCliente_(tercerosFicha_(clienteId, usuario, 'el cliente'), cx.umbrales);
  return res;
}

/** Cómo está un cliente: lo que debe (con los días y el semáforo de la más vieja, como en cartera), lo que tiene a favor y su plazo. */
function ventasCliente_(t, umbrales) {
  var debe = facturasAbiertas_(t.id), o = { id: t.id, nombre: t.nombre, saldo: 0, a_favor: saldosAFavor_()[t.id] || 0, facturas: debe.length, dias: null, semaforo: debe.length ? 'verde' : '', plazo_dias: plazoDe_(t), cupo_cop: formatoTercero_(t).cupo_cop };
  debe.forEach(function (v) {
    var d = diasDesde_(v.fecha);
    o.saldo += pesos_(v.saldo);
    if (d !== null && (o.dias === null || d > o.dias)) o.dias = d;
    o.semaforo = peorSemaforo_(o.semaforo, semaforo_(d, umbrales.credAm, umbrales.credRo));
  });
  return o;
}

/** La más nueva primero; las que no tienen fecha, al final. */
function ventasNuevaPrimero_(a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(a.id) < String(b.id) ? 1 : -1; }

/** getVenta {id} */
function accionGetVenta_(data, usuario) { return ventasDetalle_(exigir_('ventas', data && data.id, 'la factura'), usuario); }

// ---------- Corregir ----------

/** Cómo está la factura, para la bitácora del antes y el después: con nombres e IMEI, no con ids. */
function ventasFoto_(v, lineas) {
  var t = buscar_('terceros', 'id', v.cliente_id), equipos = mapa_('equipos');
  var o = { fecha: v.fecha, cliente: t ? t.nombre : v.cliente_id, tipo: v.tipo, vence: v.vence, observacion: v.observacion, recibe: v.recibe || '', total_cop: pesos_(v.total_cop), saldo: pesos_(v.saldo), estado: v.estado };
  lineas.forEach(function (l) { var e = equipos[String(l.equipo_id)]; o['precio ' + (e ? e.imei : l.id)] = bool_(l.devuelta) ? 'devuelto' : pesos_(l.precio_cop); });
  return o;
}

function ventasDiasEntre_(a, b) { var x = a.split('-'), y = b.split('-'); return Math.round((Date.UTC(+y[0], +y[1] - 1, +y[2]) - Date.UTC(+x[0], +x[1] - 1, +x[2])) / 86400000); }

/**
 * Pagos que se registraron al hacer esta factura: los mismos que anula anularVenta_ con anularPagos. Ni los abonos de después ni lo que ya había pagado
 * antes de esta app, que al anularla le queda a favor; con `anteriores`, también eso (su fecha es la de la factura y se corrige con ella).
 */
function ventasPagosPropios_(v, anteriores) {
  return filas_('abonos').filter(function (a) { return String(a.venta_id) === String(v.id) && !bool_(a.anulado) && a.origen !== 'abono' && (anteriores || a.origen !== 'migracion'); });
}

/** Si alguno de esos pagos ya se cruzó con el extracto del banco, avisa antes de tocarlo. */
function ventasRevisarConciliado_(pagos, data, que) {
  if (bool_(data.confirmar_conciliado)) return;
  var ya = pagos.filter(function (a) { return cajaConciliada_('abonos', a.id); });
  if (!ya.length) return;
  var cuentas = mapa_('cuentas');
  pedirConfirmacion_('confirmar_conciliado', (ya.length === 1 ? 'Este pago ya está conciliado' : 'Estos pagos ya están conciliados') + ' con el banco:\n' +
    ya.map(function (a) { return '• ' + formatoPesos_(pesos_(a.monto_cop)) + ' en ' + (cuentas[a.cuenta_id] ? cuentas[a.cuenta_id].nombre : 'otro medio') + ' del ' + fechaTexto_(a.fecha); }).join('\n') + '\n' + que);
}

/** Saldo de cada factura, para comparar después de mover pagos: {venta_id: pesos}. */
function ventasSaldos_() {
  var m = {};
  filas_('ventas').forEach(function (v) { m[v.id] = pesos_(v.saldo); });
  return m;
}

/**
 * Lo que sobró de un pago pudo abonar otras facturas. Si al quitárselo alguna vuelve a deber, se dice cuál antes de dejarlo así
 * (sin el permiso no se guarda nada: conLock_ descarta todo).
 */
function ventasRevisarReabiertas_(v, saldos, data) {
  if (bool_(data.confirmar_reabiertas)) return;
  var otras = filas_('ventas').filter(function (o) { return String(o.id) !== String(v.id) && pesos_(o.saldo) > (saldos[o.id] || 0); }).sort(porFecha_);
  if (!otras.length) return;
  pedirConfirmacion_('confirmar_reabiertas', 'Los pagos de la factura ' + ventasNumero_(v) + ' también abonaron ' + (otras.length === 1
    ? 'la factura ' + ventasNumero_(otras[0]) + ', que quedaría debiendo ' + formatoPesos_(pesos_(otras[0].saldo)) + '.'
    : 'otras facturas, que quedarían debiendo:\n' + otras.map(function (o) { return '• ' + ventasNumero_(o) + ': ' + formatoPesos_(pesos_(o.saldo)); }).join('\n')) + '\n¿Continuar?');
}

/** La carga del cuaderno dejó dudas anotadas en la observación ("Fecha por confirmar · …"): cuando llega el dato, esa parte sobra. */
function ventasSinDuda_(observacion, duda) { return String(observacion || '').split(' · ').filter(function (p) { return !duda.test(p); }).join(' · '); }

/**
 * editarVenta {id, fecha?, tipo?, vence?, observacion?, recibe?, cliente_id?, total_cop? (solo facturas sin equipos), lineas?:[{id, precio_cop}], confirmar_minimo?, confirmar_conciliado?, confirmar_reabiertas?, confirmar_cupo?} → detalle.
 * Solo cambia lo que venga. Si baja el total, lo pagado de más se suelta y vuelve a abonar lo más viejo que deba el cliente.
 */
function accionEditarVenta_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var v = ventasViva_(data.id), lineas = lineasDeVenta_(v.id), antes = ventasFoto_(v, lineas), num = ventasNumero_(v), cambios = {};
    var nuevo = vacio_(data.cliente_id) || String(data.cliente_id).trim() === String(v.cliente_id) ? null : tercerosFicha_(data.cliente_id, usuario, 'el cliente');
    var cliente = nuevo || buscar_('terceros', 'id', v.cliente_id) || {};
    if (nuevo && !terceroActivo_(nuevo)) throw err_('VALIDATION', tercerosInactiva_(nuevo));
    if (nuevo && (norm_(v.origen) === 'consignacion' || lineas.some(function (l) { return !vacio_(l.consignacion_id); }))) {
      throw err_('VALIDATION', 'La factura ' + num + ' salió de una consignación: no se le puede cambiar el cliente. Anúlela y hágala de nuevo.');
    }

    // fecha, forma de pago y vencimiento
    var tipoAntes = norm_(v.tipo), tipo = vacio_(data.tipo) ? tipoAntes : ventasTipo_(data.tipo), fechaAntes = soloFecha_(v.fecha) || '', fecha = fechaAntes, vence = soloFecha_(v.vence) || '';
    if (data.fecha !== undefined) {
      fecha = fechaDato_(data.fecha, 'de la factura', { vacia: true });
      if (!fecha && fechaAntes) throw err_('VALIDATION', 'Escriba la fecha de la factura.');
      if (fecha && fecha !== fechaAntes) lineas.forEach(function (l) {
        var c = vacio_(l.consignacion_id) ? null : buscar_('consignaciones', 'id', l.consignacion_id), entrega = c ? soloFecha_(c.fecha_entrega) || '' : '';
        if (fecha < entrega) throw err_('VALIDATION', 'La factura no puede ser de antes de la entrega: ' + ventasNombreEquipo_(buscar_('equipos', 'id', l.equipo_id)) + ' se le dejó en consignación el ' + fechaTexto_(entrega) + '.');
      });
    }
    if (tipo === 'contado') vence = '';
    else if (!vacio_(data.vence)) vence = ventasVence_(data.vence, fecha);
    else if (fecha && (fecha !== fechaAntes || tipo !== tipoAntes)) vence = sumarDias_(fecha, fechaAntes && vence ? Math.max(ventasDiasEntre_(fechaAntes, vence), 0) : plazoDe_(cliente)); // conserva el plazo
    if (fecha !== fechaAntes) cambios.fecha = fecha;
    if (tipo !== tipoAntes) cambios.tipo = tipo;
    if (vence !== (soloFecha_(v.vence) || '')) cambios.vence = vence;
    if (data.observacion !== undefined) { var obs = textoDato_(data.observacion, 500); if (obs !== String(v.observacion || '')) cambios.observacion = obs; }
    if (cambios.fecha && !fechaAntes && cambios.observacion === undefined) { var clara = ventasSinDuda_(v.observacion, /^fecha por confirmar$/i); if (clara !== String(v.observacion || '')) cambios.observacion = clara; }
    if (data.recibe !== undefined) { var recibe = tercerosRecibe_(data.recibe); if (recibe !== String(v.recibe || '')) { cambios.recibe = recibe; tercerosRecibio_(cliente, recibe); } }

    // precios (o el valor total, en las facturas que se cargaron sin equipos)
    var precios = ventasPreciosNuevos_(data, lineas, cliente, num);
    protegerPrecios_(precios.filter(function (p) { return p.precio_cop < pesos_(p.linea.precio_cop); }), usuario, data, cliente); // subir un precio nunca se frena
    if (!vacio_(data.total_cop) && pesos_(data.total_cop) !== pesos_(v.total_cop)) {
      if (lineas.length) throw err_('VALIDATION', 'El total de la factura ' + num + ' sale de sus equipos: cambie el precio de cada uno.');
      cambios.total_cop = montoDato_(data.total_cop, 'el valor de la factura');
      if (!vacio_(v.costo_total)) cambios.utilidad = cambios.total_cop - pesos_(v.costo_total);
    }
    if (!Object.keys(cambios).length && !precios.length && !nuevo) return ventasDetalle_(v, usuario);

    var saldoAntes = pesos_(v.saldo), saldos = ventasSaldos_();
    cuadrarAnterior_(v);
    if (cambios.fecha && fechaAntes) ventasMoverPagos_(v, fechaAntes, fecha, data);
    precios.forEach(function (p) { actualizar_('venta_lineas', p.linea, { precio_cop: p.precio_cop, bajo_minimo: bajoMinimo_(p.precio_cop, p.cotizado) }); });
    if (Object.keys(cambios).length) actualizar_('ventas', v, cambios);
    var anterior = v.cliente_id;
    if (nuevo) ventasCambiarCliente_(v, nuevo, usuario);
    ventasRecalcular_(v);
    if (nuevo) aplicarFifo_(anterior); // lo que había abonado el cliente anterior paga lo suyo
    if (norm_(v.tipo) === 'contado' && pesos_(v.saldo) > 0 && (tipoAntes !== 'contado' || pesos_(v.saldo) > saldoAntes)) {
      throw err_('VALIDATION', 'La factura ' + num + ' quedaría debiendo ' + formatoPesos_(v.saldo) + ' y es de contado. Pásela a crédito para dejar ese saldo por cobrar.');
    }
    if (nuevo) ventasRevisarReabiertas_(v, saldos, data);
    if (tipoAntes !== 'credito') cobrosRevisarCupo_(v, cliente, usuario, data);
    registrarBitacora_(usuario.email, 'editarVenta', 'ventas', v.id, antes, ventasOtraRemision_(v, antes, ventasFoto_(v, lineas)));
    return ventasDetalle_(v, usuario);
  });
}

/** La remisión que ya se le había enviado al cliente dejó de ser cierta: vuelve a quedar "sin enviar", como en editarConsignacion. antes, despues: las fotos de la bitácora. → despues */
function ventasOtraRemision_(v, antes, despues) {
  if (!bool_(v.soporte_enviado)) return despues;
  actualizar_('ventas', v, { soporte_enviado: false, soporte_fecha: '', soporte_usuario: '' });
  antes.soporte_enviado = true; despues.soporte_enviado = false;
  return despues;
}

/** Precios que de verdad cambian: [{linea, equipo, producto, precio_cop, cotizado}]. */
function ventasPreciosNuevos_(data, lineas, cliente, num) {
  var porId = Object.create(null), vistos = {}, res = [];
  lineas.forEach(function (l) { porId[l.id] = l; });
  (Array.isArray(data.lineas) ? data.lineas : []).forEach(function (x) {
    var l = porId[String((x && x.id) || '')];
    if (!l) throw err_('VALIDATION', 'Uno de los equipos no es de la factura ' + num + '. Vuelva a abrirla.');
    if (vistos[l.id]) return;
    vistos[l.id] = true;
    var eq = exigir_('equipos', l.equipo_id, 'el equipo'), p = buscar_('productos', 'id', eq.producto_id), quien = ventasNombreEquipo_(eq);
    var precio = montoDato_(x.precio_cop, 'el precio de ' + quien);
    if (precio === pesos_(l.precio_cop)) return;
    if (bool_(l.devuelta)) throw err_('VALIDATION', quien + ' ya se devolvió: su precio no cuenta en la factura.');
    res.push({ linea: l, equipo: eq, producto: nombreProducto_(p) || 'Equipo', precio_cop: precio, cotizado: precioPara_(eq, p, cliente) });
  });
  return res;
}

/** Rehace las cuentas de la factura; si quedó pagada de más, suelta el exceso y lo reparte (lo más viejo primero). */
function ventasRecalcular_(v) {
  recalcularVenta_(v);
  liberarExceso_(v);
  recalcularVenta_(v);
  aplicarFifo_(v.cliente_id);
}

/** La plata que entró con la venta entró el mismo día: si se corrige la fecha, se corrige también en la caja. */
function ventasMoverPagos_(v, fechaAntes, fecha, data) {
  var suyos = ventasPagosPropios_(v, true).filter(function (a) { return soloFecha_(a.fecha) === fechaAntes; }), ids = {};
  if (!suyos.length) return;
  suyos.forEach(function (a) { ids[a.id] = true; });
  var devoluciones = mapa_('devoluciones'); // igual que al devolverle la plata: no pudo ser antes de que la pagara
  filas_('aplicacion_abonos').forEach(function (x) {
    var d = ids[x.abono_id] && !bool_(x.anulada) ? devoluciones[String(x.devolucion_id)] : null;
    if (d && soloFecha_(d.fecha) < fecha) {
      throw err_('VALIDATION', 'El ' + fechaTexto_(d.fecha) + ' ya se le devolvió al cliente plata de lo que pagó con esta factura: no puede quedar con una fecha posterior. Si esa es la fecha correcta, primero anule la devolución, en Cartera › Abonos.');
    }
  });
  ventasRevisarConciliado_(suyos, data, 'Con el cambio de fecha pasarían al ' + fechaTexto_(fecha) + '. ¿Continuar?');
  suyos.forEach(function (a) { actualizar_('abonos', a, { fecha: fecha }); });
  filas_('movimientos_caja').forEach(function (m) { if (m.ref_tipo === 'abonos' && ids[m.ref_id] && !bool_(m.anulado)) actualizar_('movimientos_caja', m, { fecha: fecha }); });
}

/**
 * Pasa la factura a otro cliente. Los pagos que se hicieron con ella (o que se cargaron solo para ella) se van con la factura;
 * los abonos generales eran del cliente anterior y se quedan con él.
 */
function ventasCambiarCliente_(v, nuevo, usuario) {
  var abonos = mapa_('abonos'), id = String(v.id), vivas = filas_('aplicacion_abonos').filter(function (a) { return !bool_(a.anulada); }), fuera = {}, suyos = {}, otras = {};
  filas_('aplicacion_abonos').forEach(function (a) { if (String(a.venta_id) !== id && vacio_(a.devolucion_id)) fuera[a.abono_id] = true; }); // también las anuladas: si alguna vez pagó otra factura, no era solo de esta
  vivas.forEach(function (a) {
    var b = abonos[a.abono_id];
    if (String(a.venta_id) !== id || !b) return;
    var cargado = vacio_(b.venta_id) && vacio_(b.origen) && !fuera[b.id]; // venía de la carga inicial solo para esta factura ('migracion' sin factura es lo pagado por una consignación que devolvió: es suyo)
    if (String(b.venta_id) === id || cargado) suyos[b.id] = b;
    else actualizar_('aplicacion_abonos', a, { anulada: true });
  });
  filas_('abonos').forEach(function (b) { if (String(b.venta_id) === id && !bool_(b.anulado)) suyos[b.id] = b; });
  Object.keys(suyos).forEach(function (k) { exigirSinDevolucion_(suyos[k]); }); // al cliente de antes ya se le devolvió parte de esa plata: no se puede ir con la factura
  vivas.forEach(function (a) { // si un pago de esta factura también abonó otra del cliente anterior, allá deja de contar
    if (!suyos[a.abono_id] || String(a.venta_id) === id) return;
    if (!otras[a.venta_id]) { otras[a.venta_id] = exigir_('ventas', a.venta_id, 'la factura'); cuadrarAnterior_(otras[a.venta_id]); }
    actualizar_('aplicacion_abonos', a, { anulada: true });
  });
  Object.keys(suyos).forEach(function (k) { actualizar_('abonos', suyos[k], { tercero_id: nuevo.id }); });
  filas_('movimientos_caja').forEach(function (m) { if (m.ref_tipo === 'abonos' && suyos[m.ref_id]) actualizar_('movimientos_caja', m, { nota: nuevo.nombre }); });
  actualizar_('ventas', v, { cliente_id: nuevo.id });
  Object.keys(otras).forEach(function (k) { recalcularVenta_(otras[k]); });
}

// ---------- Devolver y anular ----------

/**
 * devolverEquipoVenta {venta_id, linea_id, motivo, bodega_id?} → detalle.
 * El equipo vuelve al inventario, baja el total y lo pagado de más queda a favor. Si era el único equipo, se anula la factura.
 */
function accionDevolverEquipoVenta_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var v = ventasViva_(data.venta_id), num = ventasNumero_(v), l = exigir_('venta_lineas', data.linea_id, 'el equipo en la factura');
    if (String(l.venta_id) !== String(v.id)) throw err_('VALIDATION', 'Ese equipo no es de la factura ' + num + '.');
    var eq = buscar_('equipos', 'id', l.equipo_id), quien = ventasNombreEquipo_(eq);
    if (bool_(l.devuelta)) throw err_('VALIDATION', quien + ' ya se había devuelto.');
    var motivo = ventasMotivo_(data.motivo, 'devolución'), bodega = ventasBodega_(data.bodega_id), lineas = lineasDeVenta_(v.id), antes = ventasFoto_(v, lineas);
    if (lineas.filter(function (x) { return !bool_(x.devuelta); }).length === 1) {
      anularVenta_(v, { motivo: 'devolución de ' + quien + ': ' + motivo, bodega_id: bodega, anularPagos: false }, usuario);
    } else {
      actualizar_('venta_lineas', l, { devuelta: true, devuelta_motivo: motivo });
      reingresarEquipo_(l, bodega, 'devolución de la factura ' + num + ': ' + motivo, usuario);
      var c = vacio_(l.consignacion_id) ? null : buscar_('consignaciones', 'id', l.consignacion_id);
      if (c) actualizar_('consignaciones', c, { estado: 'devuelta', fecha_cierre: hoyISO_() });
      ventasRecalcular_(v);
    }
    var despues = ventasFoto_(v, lineas);
    if (v.estado !== 'anulada') ventasOtraRemision_(v, antes, despues);
    despues.equipo = quien; despues.motivo = motivo;
    registrarBitacora_(usuario.email, 'devolverEquipoVenta', 'ventas', v.id, antes, despues);
    return ventasDetalle_(v, usuario);
  });
}

/**
 * anularVenta {id, motivo, bodega_id?, anular_pagos?, confirmar_conciliado?, confirmar_reabiertas?} → detalle.
 * Los equipos vuelven al inventario. La plata queda a favor del cliente (y se le puede devolver con devolverAFavor), o sale de la caja con anular_pagos:
 * los pagos quedan como si no se hubieran hecho (nunca entraron, o se le devolvieron tal cual).
 */
function accionAnularVenta_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var v = ventasViva_(data.id), lineas = lineasDeVenta_(v.id), motivo = ventasMotivo_(data.motivo, 'anulación'), bodega = ventasBodega_(data.bodega_id), anularPagos = bool_(data.anular_pagos);
    var pagos = ventasPagosPropios_(v), antes = ventasFoto_(v, lineas), saldos = ventasSaldos_();
    if (anularPagos) ventasRevisarConciliado_(pagos, data, 'Si los anula, el saldo de la cuenta deja de cuadrar con el extracto. ¿Anularlos de todas formas?');
    anularVenta_(v, { motivo: motivo, bodega_id: bodega, anularPagos: anularPagos }, usuario);
    if (anularPagos) ventasRevisarReabiertas_(v, saldos, data);
    var despues = ventasFoto_(v, lineas);
    despues.motivo = motivo; despues.equipos_devueltos = lineas.filter(function (l) { return !bool_(l.devuelta); }).length; despues.pagos_anulados = anularPagos ? pagos.length : 0;
    registrarBitacora_(usuario.email, 'anularVenta', 'ventas', v.id, antes, despues);
    return ventasDetalle_(v, usuario);
  });
}
