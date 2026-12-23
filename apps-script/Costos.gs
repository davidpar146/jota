/**
 * JOTA - Núcleo de costos: pedidos en USDT pagados a varias tasas, flete repartido por equipo y ganancia de lo ya vendido.
 *
 * Costo de la mercancía de un pedido = Σ (USDT pagados × la tasa de cada pago) + USDT sin pagar × tasa de hoy.
 *   Ejemplo del dueño: 1.000 USDT; paga 800 a 3.500 y después 200 a 3.700 → 3.540.000 (tasa efectiva 3.540).
 * Flete (y otros costos del pedido): igual, y se divide en partes iguales entre los equipos del pedido.
 * Mientras falte pagar algo en USDT el costo es "estimado" (equipos.costo_estimado = TRUE) y se recalcula con cada pago y cada madrugada.
 * Cuando cambia el costo de un equipo ya vendido, también cambia la ganancia de su factura.
 */

function monedaPedido_(p) { return String(p.moneda || 'USDT').trim().toUpperCase() === 'COP' ? 'COP' : 'USDT'; }

function listaIds_(s) { return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; }); }

/** Lee una sola vez todo lo necesario para calcular costos. */
function contextoCostos_() {
  var ctx = {
    tasa: tasaVigente_().valor, pedidos: mapa_('pedidos'), lineas: mapa_('pedido_lineas'), lineasDe: grupos_('pedido_lineas', 'pedido_id'),
    pagosDe: grupos_('pagos_proveedor', 'cxp_id'), cxpDe: {}, cxpEquipo: {}, memo: {}
  };
  filas_('cuentas_por_pagar').forEach(function (c) {
    if (anulado_(c)) return;
    var ids = listaIds_(c.equipos_ids);
    if (ids.length) ids.forEach(function (id) { (ctx.cxpEquipo[id] = ctx.cxpEquipo[id] || []).push({ cxp: c, n: ids.length }); });
    else if (!vacio_(c.pedido_id)) (ctx.cxpDe[c.pedido_id] = ctx.cxpDe[c.pedido_id] || []).push(c);
  });
  return ctx;
}

/** Una cuenta por pagar en números: {moneda, total, pagado, pendiente, cop, pagado_cop, estimado}. cop = costo en pesos. */
function calcularCxp_(cxp, ctx) {
  var usdt = String(cxp.moneda).trim().toUpperCase() === 'USDT';
  var total = num_(cxp.valor), pagado = 0, pagadoCop = 0;
  ((ctx.pagosDe || {})[cxp.id] || []).forEach(function (p) {
    if (bool_(p.anulado)) return;
    pagado += num_(p.monto);
    pagadoCop += num_(p.monto_cop);
  });
  var pendiente = Math.max(redondear_(total - pagado, usdt ? 2 : 0), 0);
  var cop = !usdt ? total : pagado > total && pagado > 0 ? pagadoCop * total / pagado : pagadoCop + pendiente * ctx.tasa;
  return { moneda: usdt ? 'USDT' : 'COP', total: total, pagado: redondear_(pagado, usdt ? 2 : 0), pendiente: pendiente, cop: Math.round(cop), pagado_cop: Math.round(pagadoCop), estimado: usdt && pendiente > 0 };
}

/**
 * Costos de un pedido: {moneda, unidades, mercancia, tasa_efectiva, mercancia_cop, adicionales_cop, flete_por_equipo, estimado}.
 * tasa_efectiva = pesos que cuesta cada unidad de la moneda del pedido (1 si el pedido es en pesos).
 */
function costosPedido_(pedidoId, ctx) {
  if (ctx.memo[pedidoId]) return ctx.memo[pedidoId];
  var ped = ctx.pedidos[pedidoId];
  if (!ped) return null;
  var usdt = monedaPedido_(ped) === 'USDT', unidades = 0, mercancia = 0;
  (ctx.lineasDe[pedidoId] || []).forEach(function (l) {
    if (bool_(l.anulada)) return;
    unidades += num_(l.cantidad);
    mercancia += num_(l.cantidad) * num_(l.valor_unit_usdt);
  });
  var r = { moneda: usdt ? 'USDT' : 'COP', unidades: unidades, mercancia: redondear_(mercancia, 2), estimado: false, adicionales_cop: 0, flete_por_equipo: 0 };
  var mercCop = 0, hayCxp = false;
  (ctx.cxpDe[pedidoId] || []).forEach(function (c) {
    var x = calcularCxp_(c, ctx);
    if (norm_(c.concepto) === 'mercancia') { mercCop += x.cop; hayCxp = true; } else r.adicionales_cop += x.cop;
    if (x.estimado) r.estimado = true;
  });
  if (!hayCxp) {
    var tasa = usdt ? (num_(ped.tasa_pagada) || ctx.tasa) : 1;
    mercCop = mercancia * tasa;
    if (usdt && !num_(ped.tasa_pagada)) r.estimado = true;
  }
  r.mercancia_cop = Math.round(mercCop);
  r.tasa_efectiva = mercancia > 0 ? mercCop / mercancia : (usdt ? ctx.tasa : 1);
  r.flete_por_equipo = unidades > 0 ? r.adicionales_cop / unidades : 0;
  ctx.memo[pedidoId] = r;
  return r;
}

/** Costo de un equipo en este momento, o null si no hay de dónde calcularlo (se deja como está). */
function costoCalculado_(eq, ctx) {
  var lin = vacio_(eq.pedido_linea_id) ? null : ctx.lineas[eq.pedido_linea_id];
  var directos = ctx.cxpEquipo[eq.id] || [];
  if (!lin && !directos.length) return null;
  var c = { costo_usdt: eq.costo_usdt, costo_cop: eq.costo_cop, flete: 0, estimado: false };
  if (lin) {
    var p = costosPedido_(lin.pedido_id, ctx);
    if (p) {
      c.costo_usdt = p.moneda === 'USDT' ? num_(lin.valor_unit_usdt) : '';
      c.costo_cop = Math.round(num_(lin.valor_unit_usdt) * p.tasa_efectiva);
      c.flete += p.flete_por_equipo;
      c.estimado = p.estimado;
    }
  }
  directos.forEach(function (d) {
    var x = calcularCxp_(d.cxp, ctx);
    c.flete += x.cop / d.n;
    if (x.estimado) c.estimado = true;
  });
  c.flete = Math.round(c.flete);
  return c;
}

/** Costo total conocido de un equipo, o null si nunca se le cargó el costo de compra. Si en la hoja falta el total, se suma: con costo 0 se vendería regalado. */
function costoConocido_(eq) { return num_(eq.costo_cop) > 0 ? pesos_(eq.costo_total) || costoTotalDe_(eq) : null; }

/** Recalcula costo_total con lo que tiene la fila (compra + flete + reparaciones). */
function costoTotalDe_(eq) {
  var t = pesos_(eq.costo_cop) + pesos_(eq.flete_asignado) + pesos_(eq.reparaciones_cop);
  return t > 0 ? t : '';
}

/**
 * Recalcula el costo de estos equipos y lo lleva a sus ventas.
 * opts.quitarFlete: los que ya no tengan flete registrado quedan en 0 (al anular un flete repartido a mano).
 * Devuelve cuántos cambiaron.
 */
function recalcularEquipos_(equipos, usuario, motivo, opts) {
  var ctx = contextoCostos_(), tocados = [], antes = [], despues = [];
  equipos.forEach(function (eq) {
    var c = costoCalculado_(eq, ctx);
    if (!c && !(opts && opts.quitarFlete)) return;
    c = c || { costo_usdt: eq.costo_usdt, costo_cop: eq.costo_cop, flete: 0, estimado: false };
    var nuevo = { costo_usdt: c.costo_usdt, costo_cop: c.costo_cop, flete_asignado: c.flete || '', costo_estimado: c.estimado };
    nuevo.costo_total = costoTotalDe_({ costo_cop: nuevo.costo_cop, flete_asignado: nuevo.flete_asignado, reparaciones_cop: eq.reparaciones_cop });
    var igual = Object.keys(nuevo).every(function (k) { return k === 'costo_estimado' ? bool_(eq[k]) === nuevo[k] : num_(eq[k]) === num_(nuevo[k]); });
    if (igual) return;
    antes.push({ id: eq.id, costo_total: eq.costo_total });
    actualizar_('equipos', eq, nuevo);
    despues.push({ id: eq.id, costo_total: eq.costo_total });
    tocados.push(eq);
  });
  if (tocados.length) {
    propagarCosto_(tocados);
    registrarBitacora_(usuario.email, 'recalcularCosto', 'equipos', tocados.length === 1 ? tocados[0].id : tocados.length + ' equipos', { equipos: antes }, { motivo: motivo || '', equipos: despues });
  }
  return tocados.length;
}

function equiposDePedido_(pedidoId) {
  var lineas = {};
  filas_('pedido_lineas').forEach(function (l) { if (String(l.pedido_id) === String(pedidoId)) lineas[l.id] = true; });
  return filas_('equipos').filter(function (e) { return lineas[e.pedido_linea_id] && estadoEquipo_(e.estado) !== 'anulado'; });
}

function recalcularPedido_(pedidoId, usuario, motivo) { return recalcularEquipos_(equiposDePedido_(pedidoId), usuario, motivo || 'pedido ' + pedidoId); }

/** Lleva el costo actual de los equipos vendidos a su línea de venta y recalcula la ganancia de la factura. El de los dados de baja, a su gasto de pérdida. */
function propagarCosto_(equipos) {
  if (typeof equiposCostoDeBaja_ === 'function') equiposCostoDeBaja_(equipos);
  var lineas = mapa_('venta_lineas'), ventas = {};
  equipos.forEach(function (eq) {
    var l = vacio_(eq.venta_linea_id) ? null : lineas[eq.venta_linea_id];
    if (!l || bool_(l.devuelta)) return;
    var c = costoConocido_(eq), nuevo = c === null ? '' : c;
    if (String(l.costo) === String(nuevo)) return;
    actualizar_('venta_lineas', l, { costo: nuevo });
    ventas[l.venta_id] = true;
  });
  Object.keys(ventas).forEach(function (id) { var v = buscar_('ventas', 'id', id); if (v) recalcularVenta_(v); });
}

/** Cada madrugada: lo que siga sin pagar en USDT se valora con la tasa del día. */
function recalcularEstimados_() {
  var sistema = { email: 'automático', nombre: 'Sistema', rol: 'admin' };
  reiniciarCache_();
  return conLock_(function () { return revalorarEstimados_(sistema); });
}

/**
 * Lo que siga sin pagar en USDT, a la tasa vigente: los equipos y los gastos por pagar. También al fijar o quitar la tasa a mano: esa vence antes
 * de la madrugada y, sin esto, la deuda se vería a una tasa y los equipos a otra. Dentro de conLock_. → cuántos equipos cambiaron
 */
function revalorarEstimados_(usuario) {
  if (typeof gastosSeguirDeuda_ === 'function') gastosSeguirDeuda_();
  var eqs = filas_('equipos').filter(function (e) { return bool_(e.costo_estimado) && estadoEquipo_(e.estado) !== 'anulado'; });
  return eqs.length ? recalcularEquipos_(eqs, usuario, 'tasa del día') : 0;
}

/**
 * Liga equipos recién recibidos a una línea de pedido (recibirEquipo / recibirLote con pedido_linea_id).
 * Valida que quepan en lo pedido, suma `recibidos`, cambia el estado del pedido y calcula el costo.
 */
function lineaParaRecibir_(lineaId, cantidad) {
  var l = exigir_('pedido_lineas', lineaId, 'la línea del pedido');
  var p = exigir_('pedidos', l.pedido_id, 'el pedido');
  if (bool_(l.anulada) || anulado_(p) || norm_(p.estado) === 'cerrado') throw err_('VALIDATION', 'El pedido ' + (p.numero || p.id) + ' ya está cerrado o anulado.');
  var faltan = num_(l.cantidad) - num_(l.recibidos);
  if (cantidad > faltan) {
    throw err_('VALIDATION', 'De esa referencia del pedido ' + (p.numero || p.id) + (faltan < 1 ? ' ya llegó todo: no falta ninguno por recibir.' : (faltan === 1 ? ' solo falta 1' : ' solo faltan ' + faltan) + ' por recibir y está registrando ' + cantidad + '.'));
  }
  return { linea: l, pedido: p };
}

function alRecibirDePedido_(rec, equipos, usuario) {
  actualizar_('pedido_lineas', rec.linea, { recibidos: num_(rec.linea.recibidos) + equipos.length });
  var pend = filas_('pedido_lineas').filter(function (l) { return String(l.pedido_id) === String(rec.pedido.id) && !bool_(l.anulada) && num_(l.recibidos) < num_(l.cantidad); });
  actualizar_('pedidos', rec.pedido, { estado: pend.length ? 'recibido parcial' : 'recibido' });
  recalcularPedido_(rec.pedido.id, usuario, 'recepción del pedido ' + (rec.pedido.numero || rec.pedido.id));
}
