/**
 * JOTA - Núcleo de ventas y abonos. Todo se llama dentro de conLock_().
 *
 * - Factura (ventas) + líneas (venta_lineas). saldo = total − lo aplicado. estado: abierta | pagada | anulada.
 * - Ganancia de la factura = total − costo, solo si se conoce el costo de todos sus equipos; si no, queda vacía.
 * - Ganancia REAL (realizada) = la parte de esa ganancia que ya pagó el cliente, proporcional a cada abono.
 * - Los abonos se aplican a la factura más vieja; lo que sobra pasa a la siguiente y, si no hay más, queda a favor del cliente.
 */

var LETRAS_NUMERO = 4; // 0001

function numeroConCeros_(n) { var s = String(n); while (s.length < LETRAS_NUMERO) s = '0' + s; return s; }

/** Siguiente número de factura/remisión: 0001, 0002… Salta los que ya existan (los cargados del Excel). */
function siguienteNumeroVenta_() {
  var usados = {};
  filas_('ventas').forEach(function (v) { usados[String(v.numero).trim().toUpperCase()] = true; });
  var n = Math.max(Math.floor(parametroNum_('consecutivo_venta', 0)), 0);
  do { n++; } while (usados[numeroConCeros_(n)] || usados[String(n)]);
  fijarParametro_('consecutivo_venta', n, 'Último número de factura/remisión usado');
  return numeroConCeros_(n);
}

/** "558", "0558" y "#558" son el mismo número. */
function mismoNumeroVenta_(a, b) {
  function solo(x) { return norm_(x).replace(/^#\s*/, '').replace(/^0+(?=\d)/, ''); }
  return !!solo(a) && solo(a) === solo(b);
}

/** Número que la factura ya tenía en el talonario o en el Excel; vacío = el que sigue. Uno que ya se usó no se repite, aunque esa factura esté anulada. */
function numeroVenta_(dado) {
  var n = textoDato_(dado, 21).toUpperCase().replace(/^#\s*/, '');
  if (!n) return siguienteNumeroVenta_();
  if (!/^[A-Z0-9][A-Z0-9 .\/-]{0,19}$/.test(n)) throw err_('VALIDATION', 'Revise el número de la factura: use letras, números y guiones, máximo 20.');
  var ya = filas_('ventas').filter(function (v) { return mismoNumeroVenta_(v.numero, n); })[0], t = ya ? buscar_('terceros', 'id', ya.cliente_id) : null;
  if (ya) throw err_('CONFLICT', 'Ya hay una factura con el número ' + ya.numero + (t ? ', de ' + t.nombre : '') + (soloFecha_(ya.fecha) ? ', del ' + fechaTexto_(ya.fecha) : '') + (norm_(ya.estado) === 'anulada' ? ' (anulada)' : '') + '. Use otro número o déjelo vacío.');
  return n;
}

function lineasDeVenta_(ventaId) { return filas_('venta_lineas').filter(function (l) { return String(l.venta_id) === String(ventaId); }); }

function aplicacionesDeVenta_(ventaId) {
  return filas_('aplicacion_abonos').filter(function (a) { return String(a.venta_id) === String(ventaId) && !bool_(a.anulada); });
}

/**
 * Las facturas de antes de esta app se cargaron sin equipos, con su valor original y lo que deben hoy, y no siempre con los pagos que explican la diferencia.
 * → pesos sin explicar: positivo, lo pagó antes de esta app; negativo, debe más de lo que decía el valor original. Con equipos siempre cuadran: 0.
 */
function pagadoAntes_(v, lineas, aplicaciones) {
  if (lineas.length || norm_(v.estado) === 'anulada') return 0;
  return pesos_(v.total_cop) - pesos_(v.saldo) - aplicaciones.reduce(function (s, a) { return s + (bool_(a.anulada) ? 0 : pesos_(a.monto_cop)); }, 0);
}

/**
 * Hay que llamarla antes de tocar los abonos, el total o el cliente de una factura: recalcularVenta_ hace saldo = total − lo aplicado y, sin esto,
 * el primer cambio le subiría la deuda al cliente. El saldo que se está viendo es el que vale: lo que falta por explicar queda como un pago
 * anterior (sin caja, a nombre de "Automático": nadie lo registró) o, si debe más de lo que decía, se corrige el valor.
 */
function cuadrarAnterior_(v) {
  var quien = 'automático', falta = pagadoAntes_(v, lineasDeVenta_(v.id), aplicacionesDeVenta_(v.id)), antes = { total_cop: pesos_(v.total_cop), saldo: pesos_(v.saldo) };
  if (!falta) return;
  if (falta < 0) {
    var total = pesos_(v.total_cop) - falta;
    actualizar_('ventas', v, vacio_(v.costo_total) ? { total_cop: total } : { total_cop: total, utilidad: total - pesos_(v.costo_total) });
  } else {
    var a = insertar_('abonos', {
      id: siguienteId_('AB'), fecha: soloFecha_(v.fecha) || '', tercero_id: v.cliente_id, cuenta_id: '', moneda: 'COP', monto_moneda: falta, tasa_dia: '', monto_cop: falta, diferencial_cop: '',
      usuario: quien, nota: 'pagado antes de esta app', anulado: false, anulado_motivo: '', origen: 'migracion', venta_id: v.id, soporte_enviado: false, soporte_fecha: '', creado: ahoraISO_()
    });
    insertar_('aplicacion_abonos', { id: siguienteId_('AP'), abono_id: a.id, venta_id: v.id, monto_cop: falta, utilidad_realizada: '', fija: true, anulada: false, fecha: hoyISO_() });
  }
  registrarBitacora_(quien, 'cuadrarFactura', 'ventas', v.id, antes, { total_cop: pesos_(v.total_cop), saldo: pesos_(v.saldo), pagado_antes: Math.max(falta, 0) });
}

/** Recalcula total, costo, ganancia, saldo, estado y la ganancia realizada de cada abono aplicado. */
function recalcularVenta_(v) {
  if (norm_(v.estado) === 'anulada') return v;
  var lineas = lineasDeVenta_(v.id), total = pesos_(v.total_cop), utilidad = v.utilidad, cambios = {};
  if (lineas.length) {
    var vivas = lineas.filter(function (l) { return !bool_(l.devuelta); }), costo = 0, completo = true;
    total = 0;
    vivas.forEach(function (l) {
      total += pesos_(l.precio_cop);
      if (vacio_(l.costo)) completo = false; else costo += pesos_(l.costo);
    });
    utilidad = vivas.length && completo ? total - costo : '';
    cambios.total_cop = total;
    cambios.costo_total = costo || '';
    cambios.utilidad = utilidad;
  }
  var apps = aplicacionesDeVenta_(v.id), aplicado = 0, realizada = 0;
  apps.sort(function (a, b) { return String(a.id) < String(b.id) ? -1 : 1; }).forEach(function (a) {
    aplicado += pesos_(a.monto_cop);
    var u = '';
    if (!vacio_(utilidad) && total > 0) {
      var acum = Math.round(num_(utilidad) * Math.min(aplicado, total) / total);
      u = acum - realizada;
      realizada = acum;
    }
    if (String(a.utilidad_realizada) !== String(u)) actualizar_('aplicacion_abonos', a, { utilidad_realizada: u });
  });
  cambios.saldo = Math.max(total - aplicado, 0);
  cambios.estado = cambios.saldo > 0 ? 'abierta' : 'pagada';
  var igual = Object.keys(cambios).every(function (k) { return String(v[k]) === String(cambios[k]); });
  if (!igual) actualizar_('ventas', v, cambios);
  return v;
}

/** Si lo aplicado supera el total (devolución o rebaja), suelta el exceso desde el abono más reciente: queda a favor del cliente. */
function liberarExceso_(v) {
  var apps = aplicacionesDeVenta_(v.id).sort(function (a, b) { return String(a.id) < String(b.id) ? 1 : -1; });
  var exceso = apps.reduce(function (s, a) { return s + pesos_(a.monto_cop); }, 0) - pesos_(v.total_cop);
  apps.forEach(function (a) {
    if (exceso <= 0) return;
    var m = pesos_(a.monto_cop);
    if (m <= exceso) { actualizar_('aplicacion_abonos', a, { anulada: true }); exceso -= m; }
    else { actualizar_('aplicacion_abonos', a, { monto_cop: m - exceso }); exceso = 0; }
  });
}

// ---------- Abonos ----------

/** Lo que ya se usó de cada abono, en facturas o en devoluciones al cliente (filas sin venta_id y con devolucion_id): {abono_id: pesos}. */
function aplicadoPorAbono_() {
  var m = {};
  filas_('aplicacion_abonos').forEach(function (a) { if (!bool_(a.anulada)) m[a.abono_id] = (m[a.abono_id] || 0) + pesos_(a.monto_cop); });
  return m;
}

/** Abonos del tercero con plata sin aplicar, del más viejo al más nuevo: [{abono, disponible}]. */
function abonosDisponibles_(terceroId) {
  var ap = aplicadoPorAbono_();
  return filas_('abonos').filter(function (a) { return String(a.tercero_id) === String(terceroId) && !bool_(a.anulado); })
    .map(function (a) { return { abono: a, disponible: pesos_(a.monto_cop) - (ap[a.id] || 0) }; })
    .filter(function (x) { return x.disponible > 0; })
    .sort(function (a, b) { return porFecha_(a.abono, b.abono); });
}

/** Saldo a favor (abonos sin aplicar) de todos los terceros: {tercero_id: pesos}. */
function saldosAFavor_() {
  var ap = aplicadoPorAbono_(), m = {};
  filas_('abonos').forEach(function (a) {
    if (bool_(a.anulado)) return;
    var d = pesos_(a.monto_cop) - (ap[a.id] || 0);
    if (d > 0) m[a.tercero_id] = (m[a.tercero_id] || 0) + d;
  });
  return m;
}

/**
 * Facturas en el orden en que se pagan: la más vieja primero. Una sin fecha es de antes de esta app (las de aquí siempre tienen):
 * va después de las otras que venían de antes y primero que las que se hicieron en la app.
 */
function ordenDeCobro_(ventas) {
  var ultima = '';
  filas_('ventas').forEach(function (v) { var f = vacio_(v.creado) ? soloFecha_(v.fecha) || '' : ''; if (f > ultima) ultima = f; });
  function dia(v) { return soloFecha_(v.fecha) || ultima + '~'; }
  return ventas.sort(function (a, b) { var x = dia(a), y = dia(b); return x < y ? -1 : x > y ? 1 : porFecha_({ id: a.id }, { id: b.id }); });
}
/** Facturas por cobrar de un tercero, en el orden en que se pagan. */
function facturasAbiertas_(terceroId) {
  return ordenDeCobro_(filas_('ventas').filter(function (v) {
    var e = norm_(v.estado);
    return String(v.cliente_id) === String(terceroId) && e !== 'anulada' && e !== 'pagada' && pesos_(v.saldo) > 0;
  }));
}

/** Aplica pesos de un abono a una factura y la recalcula. */
function aplicarAbono_(abono, venta, monto, fija) {
  var m = Math.min(pesos_(monto), pesos_(venta.saldo));
  if (m <= 0) return null;
  cuadrarAnterior_(venta);
  var a = insertar_('aplicacion_abonos', {
    id: siguienteId_('AP'), abono_id: abono.id, venta_id: venta.id, monto_cop: m, utilidad_realizada: '', fija: !!fija, anulada: false, fecha: hoyISO_()
  });
  recalcularVenta_(venta);
  return a;
}

/** Reparte lo disponible del tercero entre sus facturas abiertas, de la más vieja a la más nueva. Devuelve las aplicaciones hechas. */
function aplicarFifo_(terceroId) {
  var hechas = [], facturas = facturasAbiertas_(terceroId);
  abonosDisponibles_(terceroId).forEach(function (x) {
    var queda = x.disponible;
    facturas.forEach(function (v) {
      if (queda <= 0 || pesos_(v.saldo) <= 0) return;
      var a = aplicarAbono_(x.abono, v, queda, false);
      if (a) { queda -= pesos_(a.monto_cop); hechas.push(a); }
    });
  });
  return hechas;
}

/**
 * Registra un pago de un cliente.
 * d: {tercero_id, fecha, medio_id, monto (en la moneda del medio), tasa? (USDT), nota, venta_id? (se aplica primero a esa factura),
 *     solo_esa? (no repartir el sobrante), completar_cop? (si por redondeo de la tasa falta o sobra menos de $1.000, cuadra a este valor),
 *     origen? 'abono' | 'venta' | 'consignacion' | 'migracion' (sin caja)}
 * @return {{abono, aplicaciones:Array, a_favor:number}}
 */
function registrarAbono_(d, usuario) {
  var t = exigir_('terceros', d.tercero_id, 'el cliente');
  var sinCaja = d.origen === 'migracion';
  var c = sinCaja ? null : cuentaActiva_(d.medio_id);
  var usdt = !!c && monedaCuenta_(c) === 'USDT';
  var monto = montoDato_(d.monto, 'el valor del abono', { decimales: usdt ? 2 : 0 });
  var tasa = usdt ? tasaDato_(d.tasa) : '';
  var cop = usdt ? Math.round(monto * tasa) : monto;
  if (usdt && d.completar_cop && Math.abs(cop - d.completar_cop) < 1000) cop = pesos_(d.completar_cop);
  var a = insertar_('abonos', {
    id: siguienteId_('AB'), fecha: d.fecha || hoyISO_(), tercero_id: t.id, cuenta_id: c ? c.id : '', moneda: usdt ? 'USDT' : 'COP',
    monto_moneda: monto, tasa_dia: tasa, monto_cop: cop, diferencial_cop: '', usuario: usuario.email, nota: d.nota || '',
    anulado: false, anulado_motivo: '', origen: d.origen || 'abono', venta_id: d.venta_id || '', soporte_enviado: false, soporte_fecha: '', creado: ahoraISO_()
  });
  if (c) registrarCaja_({ fecha: a.fecha, cuenta_id: c.id, tipo: 'abono', monto: monto, tasa: tasa, monto_cop: cop, ref_tipo: 'abonos', ref_id: a.id, nota: t.nombre }, usuario);
  var aps = [];
  if (!vacio_(d.venta_id)) {
    var v = exigir_('ventas', d.venta_id, 'la factura');
    if (String(v.cliente_id) !== String(t.id)) throw err_('VALIDATION', 'La factura ' + (v.numero || v.id) + ' no es de ' + t.nombre + '.');
    var ap = aplicarAbono_(a, v, cop, true);
    if (ap) aps.push(ap);
  }
  if (!d.solo_esa) aps = aps.concat(aplicarFifo_(t.id));
  return { abono: a, aplicaciones: aps, a_favor: saldosAFavor_()[t.id] || 0 };
}

/** Con qué pagó un cliente, para el aviso y la bitácora: "$500.000 en Efectivo, 300 USDT a $3.700 en Wallet USDT". Ahí se nota un medio o una tasa que no es. */
function textoPagos_(pagos) {
  return (pagos || []).filter(function (p) { return p && !vacio_(p.medio_id); }).map(function (p) {
    var c = cuentaActiva_(p.medio_id);
    return (monedaCuenta_(c) === 'USDT' ? formatoUsdt_(num_(p.monto)) + ' a ' + formatoPesos_(num_(p.tasa)) : formatoPesos_(num_(p.monto))) + ' en ' + c.nombre;
  }).join(', ');
}

/** Para el aviso al administrador: ', con fecha 25-nov-2026' si no es la de hoy. */
function avisoFecha_(fecha) { return fecha === hoyISO_() ? '' : ', con fecha ' + fechaTexto_(fecha); }

/** Para el aviso al administrador: '. Pagó $500.000 en Efectivo y usó $200.000 que tenía a favor', con la advertencia de avisoSinCaja_. */
function avisoPago_(pagos, favor, fecha) {
  var con = [pagos.length ? 'pagó ' + textoPagos_(pagos) : '', favor > 0 ? 'usó ' + formatoPesos_(favor) + ' que tenía a favor' : ''].filter(function (x) { return x; }).join(' y ');
  return (con ? '. ' + con.charAt(0).toUpperCase() + con.slice(1) : '') + avisoSinCaja_(fecha, pagos.map(function (p) { return p.medio_id; }));
}

/**
 * Un pago con fecha anterior al saldo inicial del medio baja la deuda pero no suma en esa cuenta (se supone que ese saldo ya lo traía).
 * Si la plata entró hoy, faltaría en la cuenta sin que nadie lo note: por eso el aviso lo dice.
 */
function avisoSinCaja_(fecha, medios) {
  var cuentas = mapa_('cuentas'), l = [];
  medios.forEach(function (id) {
    var c = cuentas[String(id)], desde = c ? soloFecha_(c.fecha_saldo) : '', t = desde && fecha < desde ? c.nombre + ', que empieza el ' + fechaTexto_(desde) : '';
    if (t && l.indexOf(t) === -1) l.push(t);
  });
  return l.length ? '. Por la fecha, esa plata no suma en el saldo de ' + l.join(', ni en el de ') : '';
}

/**
 * Un abono del que ya se le devolvió plata al cliente no se anula ni pasa a otro cliente: la devolución se quedaría sin el pago de donde salió.
 * Error que dice cuál devolución hay que anular primero.
 */
function exigirSinDevolucion_(a) {
  var suyas = filas_('aplicacion_abonos').filter(function (x) { return String(x.abono_id) === String(a.id) && !vacio_(x.devolucion_id) && !bool_(x.anulada); });
  if (!suyas.length) return;
  var t = buscar_('terceros', 'id', a.tercero_id), fechas = suyas.map(function (x) { return fechaTexto_((buscar_('devoluciones', 'id', x.devolucion_id) || {}).fecha); });
  fechas = fechas.filter(function (f, i) { return fechas.indexOf(f) === i; });
  throw err_('VALIDATION', 'Del abono de ' + formatoPesos_(pesos_(a.monto_cop)) + (vacio_(a.fecha) ? ' (sin fecha)' : ' del ' + fechaTexto_(a.fecha)) + ' ya se le devolvieron ' + formatoPesos_(suyas.reduce(function (s, x) { return s + pesos_(x.monto_cop); }, 0)) +
    ' a ' + (t ? t.nombre : 'el cliente') + ' (el ' + fechas.join(' y el ') + '). Primero anule ' + (suyas.length === 1 ? 'esa devolución' : 'esas devoluciones') + ', en Cartera › Abonos, y después vuelva a intentarlo.');
}

/** Anula un abono: sale de la caja, las facturas vuelven a deber y se reparte lo que quede disponible. */
function anularAbono_(a, motivo) {
  exigirSinDevolucion_(a);
  var suyas = filas_('aplicacion_abonos').filter(function (x) { return String(x.abono_id) === String(a.id) && !bool_(x.anulada); }), tocadas = {};
  suyas.forEach(function (x) { var v = buscar_('ventas', 'id', x.venta_id); if (v) tocadas[x.venta_id] = v; });
  Object.keys(tocadas).forEach(function (id) { cuadrarAnterior_(tocadas[id]); }); // también las ya pagadas: solo vuelven a deber lo de este abono
  actualizar_('abonos', a, { anulado: true, anulado_motivo: motivo || '' });
  suyas.forEach(function (x) { actualizar_('aplicacion_abonos', x, { anulada: true }); });
  anularCaja_('abonos', a.id);
  Object.keys(tocadas).forEach(function (id) { recalcularVenta_(tocadas[id]); });
  aplicarFifo_(a.tercero_id);
  return a;
}

// ---------- Ventas ----------

function plazoDe_(tercero) { return !vacio_(tercero.plazo_dias) && num_(tercero.plazo_dias) > 0 ? num_(tercero.plazo_dias) : parametroNum_('plazo_credito', 15); }

/**
 * Crea la factura con sus líneas, saca los equipos del inventario y registra los pagos.
 * d: {cliente (fila), fecha, tipo 'contado'|'credito', vence?, observacion, recibe?, origen 'venta'|'consignacion', margen_tipo, margen_valor,
 *     numero? (el que ya tenía; vacío = el siguiente), lineas: [{equipo (fila), precio_cop, precio_sugerido, margen_tipo, margen_valor, bajo_minimo, consignacion_id?}],
 *     pagos: [{medio_id, monto, tasa?, nota?}], usar_a_favor? (en contado: pagar primero con el saldo a favor del cliente),
 *     abonado_previo? (pesos ya pagados antes de esta app)}
 * @return {{venta, lineas, abonos, favor}} favor: a crédito, lo que pagó de esta factura con el saldo a favor que ya tenía
 */
function registrarVenta_(d, usuario) {
  var ahora = ahoraISO_(), fecha = d.fecha || hoyISO_();
  var total = d.lineas.reduce(function (s, l) { return s + pesos_(l.precio_cop); }, 0);
  var credito = d.tipo === 'credito';
  var v = insertar_('ventas', {
    id: siguienteId_('VE'), fecha: fecha, cliente_id: d.cliente.id, tipo: credito ? 'credito' : 'contado',
    vence: credito ? (d.vence || sumarDias_(fecha, plazoDe_(d.cliente))) : '',
    total_cop: total, costo_total: '', utilidad: '', saldo: total, estado: 'abierta', usuario: usuario.email,
    numero: numeroVenta_(d.numero), observacion: d.observacion || '', origen_migracion: '',
    margen_tipo: d.margen_tipo || '', margen_valor: vacio_(d.margen_valor) ? '' : d.margen_valor, origen: d.origen || 'venta',
    soporte_enviado: false, soporte_fecha: '', soporte_usuario: '', anulada_fecha: '', anulada_motivo: '', creado: ahora, recibe: d.recibe || ''
  });
  tercerosRecibio_(d.cliente, v.recibe);
  var ids = siguientesIds_('LV', d.lineas.length), movs = siguientesIds_('MI', d.lineas.length);
  var lineas = insertarVarios_('venta_lineas', d.lineas.map(function (l, i) {
    var costo = costoConocido_(l.equipo);
    return {
      id: ids[i], venta_id: v.id, equipo_id: l.equipo.id, precio_cop: pesos_(l.precio_cop), precio_sugerido: vacio_(l.precio_sugerido) ? '' : pesos_(l.precio_sugerido),
      nivel_usado: d.cliente.nivel_precio || '', bajo_minimo: !!l.bajo_minimo, costo: costo === null ? '' : costo,
      margen_tipo: l.margen_tipo || '', margen_valor: vacio_(l.margen_valor) ? '' : l.margen_valor, bodega_id: l.equipo.bodega_id,
      devuelta: false, devuelta_motivo: '', consignacion_id: l.consignacion_id || ''
    };
  }));
  insertarVarios_('movimientos_inventario', d.lineas.map(function (l, i) {
    return { id: movs[i], fecha: ahora, equipo_id: l.equipo.id, tipo: 'venta', bodega_origen: l.equipo.bodega_id, bodega_destino: '', usuario: usuario.email, nota: 'factura ' + v.numero + ' · ' + d.cliente.nombre };
  }));
  d.lineas.forEach(function (l, i) { actualizar_('equipos', l.equipo, { estado: 'vendido', venta_linea_id: ids[i] }); });
  recalcularVenta_(v);
  var abonos = [];
  if (d.abonado_previo > 0) {
    abonos.push(registrarAbono_({ tercero_id: d.cliente.id, fecha: fecha, monto: d.abonado_previo, venta_id: v.id, solo_esa: true, origen: 'migracion', nota: 'pagado antes de esta app' }, usuario).abono);
  }
  if (!credito && d.usar_a_favor) {
    abonosDisponibles_(d.cliente.id).forEach(function (x) { aplicarAbono_(x.abono, v, x.disponible, true); });
  }
  (d.pagos || []).forEach(function (p) {
    abonos.push(registrarAbono_({
      tercero_id: d.cliente.id, fecha: fecha, medio_id: p.medio_id, monto: p.monto, tasa: p.tasa, nota: p.nota || 'pago de la factura ' + v.numero,
      venta_id: v.id, solo_esa: true, completar_cop: pesos_(v.saldo), origen: d.origen === 'consignacion' ? 'consignacion' : 'venta'
    }, usuario).abono);
  });
  if (!credito && pesos_(v.saldo) > 0) throw err_('VALIDATION', 'La venta es de contado y faltan ' + formatoPesos_(v.saldo) + ' por pagar. Agregue otro medio de pago o cámbiela a crédito.');
  var favor = 0;
  if (credito && pesos_(v.saldo) > 0) aplicarFifo_(d.cliente.id).forEach(function (a) { if (String(a.venta_id) === String(v.id)) favor += pesos_(a.monto_cop); }); // si el cliente tenía saldo a favor, se usa
  return { venta: v, lineas: lineas, abonos: abonos, favor: favor };
}

/** Marcado como vendido por una venta que Google no alcanzó a guardar: su factura no existe. Se puede volver a vender; si no, quedaría perdido, sin nada que anular. */
function ventaAMedias_(eq) {
  if (estadoEquipo_(eq.estado) !== 'vendido' || vacio_(eq.venta_linea_id)) return false; // sin renglón: vendido antes de esta app
  var l = buscar_('venta_lineas', 'id', eq.venta_linea_id);
  return !l || !buscar_('ventas', 'id', l.venta_id);
}

/** Bodega a la que vuelve un equipo: esa misma si es propia y activa; si no (salió de una consignación o ya la cerraron), la primera propia activa. null = no hay. */
function bodegaDeRegreso_(id) {
  function sirve(b) { return !!b && tipoBodega_(b.tipo) !== 'consignacion' && (vacio_(b.activa) || bool_(b.activa)); }
  var b = buscar_('bodegas', 'id', id);
  return sirve(b) ? b : filas_('bodegas').filter(sirve)[0] || null;
}

/** Devuelve un equipo vendido al inventario. No recalcula la factura. */
function reingresarEquipo_(linea, bodegaId, nota, usuario) {
  var eq = exigir_('equipos', linea.equipo_id, 'el equipo'), b = bodegaDeRegreso_(bodegaId || linea.bodega_id);
  if (!b) throw err_('VALIDATION', 'No hay una bodega propia activa para devolver el equipo.');
  actualizar_('equipos', eq, { estado: 'disponible', bodega_id: b.id, venta_linea_id: '' });
  insertar_('movimientos_inventario', { id: siguienteId_('MI'), fecha: ahoraISO_(), equipo_id: eq.id, tipo: 'devolución', bodega_origen: '', bodega_destino: b.id, usuario: usuario.email, nota: nota || '' });
  return eq;
}

/**
 * Anula una factura: los equipos vuelven al inventario y los pagos quedan a favor del cliente
 * (o se anulan también, con anularPagos, los que se registraron con la misma factura).
 */
function anularVenta_(v, d, usuario) {
  if (norm_(v.estado) === 'anulada') throw err_('VALIDATION', 'La factura ' + (v.numero || v.id) + ' ya está anulada.');
  cuadrarAnterior_(v);
  lineasDeVenta_(v.id).forEach(function (l) {
    if (bool_(l.devuelta)) return;
    reingresarEquipo_(l, d.bodega_id, 'anulación de la factura ' + (v.numero || v.id), usuario);
  });
  aplicacionesDeVenta_(v.id).forEach(function (a) { actualizar_('aplicacion_abonos', a, { anulada: true }); });
  actualizar_('ventas', v, { estado: 'anulada', saldo: 0, anulada_fecha: ahoraISO_(), anulada_motivo: d.motivo || '' });
  filas_('consignaciones').forEach(function (c) { if (String(c.venta_id) === String(v.id)) actualizar_('consignaciones', c, { estado: 'devuelta', fecha_cierre: hoyISO_() }); });
  if (d.anularPagos) {
    filas_('abonos').forEach(function (a) {
      // 'migracion' = lo que el cliente ya había pagado antes de esta app: fue plata de verdad, queda a su favor
      if (String(a.venta_id) === String(v.id) && !bool_(a.anulado) && a.origen !== 'abono' && a.origen !== 'migracion') anularAbono_(a, 'factura ' + (v.numero || v.id) + ' anulada');
    });
  }
  aplicarFifo_(v.cliente_id);
  return v;
}

// ---------- Cómo se muestra una factura (lista, detalle, remisión, estado de cuenta) ----------

/** Lee una sola vez lo necesario para mostrar facturas. */
function contextoVentas_() {
  return {
    terceros: mapa_('terceros'), equipos: mapa_('equipos'), productos: mapa_('productos'), cuentas: mapa_('cuentas'),
    abonos: mapa_('abonos'), lineasDe: grupos_('venta_lineas', 'venta_id'), aplicadoDe: grupos_('aplicacion_abonos', 'venta_id'), umbrales: umbrales_()
  };
}

/** Nombre y códigos de un equipo para una línea de factura o de consignación. */
function equipoDeLinea_(equipoId, cx) {
  var e = cx.equipos[String(equipoId)];
  return {
    equipo_id: equipoId, imei: e ? String(e.imei) : '', serie: e && !vacio_(e.serie) ? String(e.serie) : '',
    producto: e ? nombreEquipo_(e, cx.productos[String(e.producto_id)]) || String(e.producto_id || '') : '',
    procedencia: e ? norm_(e.procedencia) : '', bateria_pct: e && !vacio_(e.bateria_pct) ? num_(e.bateria_pct) : null
  };
}

/**
 * Factura en una fila: {id, numero, fecha, cliente_id, cliente, telefono, tipo, vence, total_cop, abonado, saldo, estado ('abierta'|'pagada'|'anulada'),
 * dias, semaforo ('' si no debe), equipos (cuántos), productos (texto corto), soporte_enviado, soporte_fecha, usuario, origen, observacion,
 * costo_total, utilidad, utilidad_pct (sobre el costo; '' si falta el costo de algún equipo)}. El filtro quita costo y utilidad al asistente.
 */
function resumenVenta_(v, cx) {
  var t = cx.terceros[String(v.cliente_id)], vivas = (cx.lineasDe[v.id] || []).filter(function (l) { return !bool_(l.devuelta); });
  var total = pesos_(v.total_cop), estado = norm_(v.estado) || 'abierta', saldo = estado === 'anulada' ? 0 : pesos_(v.saldo);
  var fecha = soloFecha_(v.fecha) || '', dias = saldo > 0 ? diasDesde_(fecha) : null;
  var nombres = vivas.map(function (l) { return equipoDeLinea_(l.equipo_id, cx).producto; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  var conCosto = !vacio_(v.utilidad) && pesos_(v.costo_total) > 0;
  return {
    id: v.id, numero: vacio_(v.numero) ? '' : String(v.numero), fecha: fecha, cliente_id: v.cliente_id, cliente: t ? t.nombre : String(v.cliente_id || ''),
    telefono: t && !vacio_(t.telefono_whatsapp) ? String(t.telefono_whatsapp) : '', tipo: norm_(v.tipo), vence: soloFecha_(v.vence) || '',
    total_cop: total, abonado: estado === 'anulada' ? 0 : Math.max(total - saldo, 0), saldo: saldo, estado: estado,
    dias: dias, semaforo: saldo > 0 ? semaforo_(dias, cx.umbrales.credAm, cx.umbrales.credRo) : '',
    equipos: vivas.length, productos: nombres.slice(0, 2).join(', ') + (nombres.length > 2 ? ' y ' + (nombres.length - 2) + ' más' : ''),
    soporte_enviado: bool_(v.soporte_enviado), soporte_fecha: v.soporte_fecha || '', usuario: nombreUsuario_(v.usuario), origen: norm_(v.origen) || (vacio_(v.origen_migracion) && norm_(v.usuario) !== 'migracion' ? 'venta' : 'migracion'),
    observacion: v.observacion || '', costo_total: vacio_(v.costo_total) ? '' : pesos_(v.costo_total), utilidad: vacio_(v.utilidad) ? '' : pesos_(v.utilidad),
    utilidad_pct: conCosto ? redondear_(num_(v.utilidad) / num_(v.costo_total) * 100, 2) : ''
  };
}

/**
 * Factura completa: lo de resumenVenta_ + {documento, direccion, ciudad, correo, recibe, margen_tipo, margen_valor, anulada_fecha, anulada_motivo, creado,
 * lineas:[{id, equipo_id, imei, serie, producto, procedencia, bateria_pct, precio_cop, precio_sugerido, bajo_minimo (admin), devuelta, devuelta_motivo, margen_*, costo, utilidad, utilidad_pct}],
 * abonos:[{aplicacion_id, abono_id, fecha, medio, moneda, monto_moneda, tasa, monto_abono, monto_cop (lo aplicado a esta factura), nota, origen}]}.
 */
function detalleVenta_(v, rol, cx) {
  cx = cx || contextoVentas_();
  var o = resumenVenta_(v, cx), t = cx.terceros[String(v.cliente_id)] || {}, admin = rol === 'admin';
  ['documento', 'direccion', 'ciudad', 'correo'].forEach(function (k) { o[k] = vacio_(t[k]) ? '' : String(t[k]); });
  o.margen_tipo = v.margen_tipo || ''; o.margen_valor = vacio_(v.margen_valor) ? '' : num_(v.margen_valor);
  o.anulada_fecha = v.anulada_fecha || ''; o.anulada_motivo = v.anulada_motivo || ''; o.creado = v.creado || ''; o.recibe = vacio_(v.recibe) ? '' : String(v.recibe);
  o.lineas = (cx.lineasDe[v.id] || []).map(function (l) {
    var x = equipoDeLinea_(l.equipo_id, cx), precio = pesos_(l.precio_cop), costo = vacio_(l.costo) ? null : pesos_(l.costo);
    x.id = l.id; x.precio_cop = precio; x.precio_sugerido = vacio_(l.precio_sugerido) ? null : pesos_(l.precio_sugerido);
    x.devuelta = bool_(l.devuelta); x.devuelta_motivo = l.devuelta_motivo || '';
    if (admin) {
      x.bajo_minimo = bool_(l.bajo_minimo); x.margen_tipo = l.margen_tipo || ''; x.margen_valor = vacio_(l.margen_valor) ? '' : num_(l.margen_valor);
      x.costo = costo; x.utilidad = costo === null ? null : precio - costo; x.utilidad_pct = costo ? redondear_((precio - costo) / costo * 100, 2) : null;
    }
    return x;
  });
  o.abonos = (cx.aplicadoDe[v.id] || []).filter(function (a) { return !bool_(a.anulada); }).map(function (a) {
    var b = cx.abonos[a.abono_id] || {}, c = cx.cuentas[b.cuenta_id];
    return {
      aplicacion_id: a.id, abono_id: a.abono_id, fecha: soloFecha_(b.fecha) || '', medio: c ? c.nombre : b.origen === 'migracion' || vacio_(b.cuenta_id) ? 'Antes de esta app' : '',
      moneda: b.moneda || 'COP', monto_moneda: num_(b.monto_moneda), tasa: vacio_(b.tasa_dia) ? '' : num_(b.tasa_dia), monto_abono: pesos_(b.monto_cop),
      monto_cop: pesos_(a.monto_cop), nota: b.nota || '', origen: b.origen || ''
    };
  }).sort(porFecha_);
  return o;
}
