/**
 * JOTA - Cálculo de la cartera y de lo entregado en consignación, con semáforos.
 * Las acciones que escriben están en Abonos.gs y Consignaciones.gs.
 */

var ORDEN_SEMAFORO = { verde: 0, amarillo: 1, rojo: 2 };

/** Semáforo por días: sin fecha → amarillo; ≥ rojo → rojo; ≥ amarillo → amarillo; si no, verde. */
function semaforo_(dias, umbralAmarillo, umbralRojo) {
  if (dias === null || dias === undefined) return 'amarillo';
  if (dias >= umbralRojo) return 'rojo';
  if (dias >= umbralAmarillo) return 'amarillo';
  return 'verde';
}

function peorSemaforo_(a, b) { return ORDEN_SEMAFORO[b] > ORDEN_SEMAFORO[a] ? b : a; }

function umbrales_() {
  return {
    credAm: parametroNum_('semaforo_credito_amarillo', 15),
    credRo: parametroNum_('semaforo_credito_rojo', 30),
    conAm: parametroNum_('semaforo_consig_amarillo', 1),
    conRo: parametroNum_('semaforo_consig_rojo', 2)
  };
}

function esTipoConsignacion_(t) { return norm_(t).indexOf('consign') === 0; }

// ---------- Cartera ----------

/** La nota de una factura o consignación, con el aviso de que le falta la fecha (sin repetirlo si la nota ya lo dice). */
function carteraObservacion_(fecha, nota) {
  var t = vacio_(nota) ? '' : String(nota).trim();
  return !fecha && !/fecha por confirmar/i.test(t) ? ['fecha por confirmar', t].filter(function (x) { return x; }).join(' · ') : t;
}

/** Lista de clientes con saldo (ventas a crédito/contado con saldo > 0, no anuladas, que no sean consignación). */
function calcularCartera_() {
  var u = umbrales_();
  var terceros = mapa_('terceros'), aFavor = saldosAFavor_();
  var porCliente = {};
  ordenDeCobro_(filas_('ventas').slice()).forEach(function (v) { // en cada cliente quedan en el orden en que se pagan
    var estado = norm_(v.estado);
    if (estado === 'anulada' || estado === 'pagada') return;
    if (esTipoConsignacion_(v.tipo)) return;
    var saldo = pesos_(v.saldo);
    if (saldo <= 0) return;
    var fecha = soloFecha_(v.fecha);
    var dias = diasDesde_(fecha);
    var total = pesos_(v.total_cop);
    var f = {
      id: v.id, numero: vacio_(v.numero) ? '' : String(v.numero), fecha: fecha || '', dias: dias,
      total_cop: total, abonado: Math.max(total - saldo, 0), saldo: saldo,
      semaforo: semaforo_(dias, u.credAm, u.credRo), observacion: carteraObservacion_(fecha, v.observacion),
      vence: soloFecha_(v.vence) || '', tipo: norm_(v.tipo), soporte_enviado: bool_(v.soporte_enviado)
    };
    var k = String(v.cliente_id);
    if (!porCliente[k]) {
      var t = terceros[k];
      porCliente[k] = {
        tercero_id: v.cliente_id, nombre: t ? t.nombre : k, nivel_precio: t ? t.nivel_precio : '',
        telefono: t && !vacio_(t.telefono_whatsapp) ? String(t.telefono_whatsapp) : '', ciudad: t ? t.ciudad : '',
        a_favor: aFavor[k] || 0, saldo: 0, dias: null, semaforo: 'verde', facturas: []
      };
    }
    var c = porCliente[k];
    c.saldo += saldo;
    if (dias !== null && (c.dias === null || dias > c.dias)) c.dias = dias;
    c.semaforo = peorSemaforo_(c.semaforo, f.semaforo);
    c.facturas.push(f);
  });
  var lista = Object.keys(porCliente).map(function (k) { return porCliente[k]; });
  lista.sort(function (a, b) {
    return (ORDEN_SEMAFORO[b.semaforo] - ORDEN_SEMAFORO[a.semaforo]) || (b.saldo - a.saldo);
  });
  return lista;
}

function accionGetCartera_(data, usuario) {
  var l = calcularCartera_();
  if (usuario.rol !== 'admin') l.forEach(function (c) { delete c.nivel_precio; });
  return cobrosEnCartera_(l);
}

// ---------- Consignación ----------

/**
 * Consignaciones abiertas (estado en_consignacion). abonado = abonado_migrado (lo pagado
 * antes de la migración) + lo abonado a la venta enlazada (venta_id), si existe.
 * saldo = precio pactado - abonado.
 */
function calcularConsignaciones_() {
  var u = umbrales_();
  var terceros = mapa_('terceros'), equipos = mapa_('equipos'), productos = mapa_('productos'), ventas = mapa_('ventas'), aFavor = saldosAFavor_();
  var lista = [];
  filas_('consignaciones').forEach(function (c) {
    var estado = norm_(c.estado).replace(/\s+/g, '_');
    if (estado && estado !== 'en_consignacion') return;
    var eq = equipos[String(c.equipo_id)];
    var t = terceros[String(c.tercero_id)];
    var precio = pesos_(c.precio_pactado);
    var abonado = pesos_(c.abonado_migrado);
    var v = vacio_(c.venta_id) ? null : ventas[String(c.venta_id)];
    if (v && norm_(v.estado) !== 'anulada') abonado += Math.max(pesos_(v.total_cop) - pesos_(v.saldo), 0);
    var fecha = soloFecha_(c.fecha_entrega);
    var dias = diasDesde_(fecha);
    lista.push({
      id: c.id,
      equipo_id: c.equipo_id,
      lote: vacio_(c.lote) ? '' : String(c.lote),
      soporte_enviado: bool_(c.soporte_enviado),
      telefono: t && !vacio_(t.telefono_whatsapp) ? String(t.telefono_whatsapp) : '',
      a_favor: aFavor[String(c.tercero_id)] || 0,
      imei: eq ? String(eq.imei) : '',
      producto: eq ? (nombreEquipo_(eq, productos[String(eq.producto_id)]) || String(eq.producto_id || '')) : '',
      tercero_id: c.tercero_id,
      tercero: t ? t.nombre : String(c.tercero_id || ''),
      fecha_entrega: fecha || '',
      dias: dias,
      precio_pactado: precio,
      abonado: abonado,
      saldo: Math.max(precio - abonado, 0),
      semaforo: semaforo_(dias, u.conAm, u.conRo),
      observacion: carteraObservacion_(fecha, c.nota)
    });
  });
  lista.sort(function (a, b) {
    return (ORDEN_SEMAFORO[b.semaforo] - ORDEN_SEMAFORO[a.semaforo]) || ((b.dias || 0) - (a.dias || 0));
  });
  return lista;
}

function accionGetConsignaciones_() { return calcularConsignaciones_(); }

// ---------- Estado de cuenta ----------

/**
 * Estado de cuenta de un cliente (pantalla, PDF y WhatsApp).
 * {cliente:{…formatoTercero_}, fecha, desde, hasta, saldo (lo que debe en facturas), a_favor (abonos sin aplicar), total_a_pagar (saldo − a_favor, nunca negativo), dias, semaforo,
 *  facturas:[{…resumenVenta_, detalle:[{producto, imei, precio_cop}]}]   (las que debe, de la más vieja a la más nueva),
 *  saldo_anterior, movimientos:[{fecha, tipo:'factura'|'abono'|'devolucion', ref_id, numero, detalle, cargo, abono, saldo}]   (del periodo, con saldo corrido; sin fecha van primero.
 *    'devolucion' = plata que se le devolvió: resta de lo que había abonado, por eso su `abono` es negativo.
 *    Lo que pagó de una factura antes de esta app, si no está en los abonos, va junto a ella como 'Pagos anteriores', con ref_id vacío (no hay abono que abrir) y venta_id de su factura: el último saldo es saldo − a_favor),
 *  consignaciones:[{producto, imei, fecha_entrega, dias, precio_pactado, abonado}]   (equipos que tiene en consignación: no suman en el saldo)}
 */
function estadoDeCuenta_(tercero, desde, hasta) {
  var cx = contextoVentas_(), id = String(tercero.id), aFavor = saldosAFavor_()[id] || 0;
  var suyas = filas_('ventas').filter(function (v) { return String(v.cliente_id) === id && norm_(v.estado) !== 'anulada'; });
  var facturas = facturasAbiertas_(id).map(function (v) {
    var o = resumenVenta_(v, cx);
    o.detalle = (cx.lineasDe[v.id] || []).filter(function (l) { return !bool_(l.devuelta); }).map(function (l) {
      var e = equipoDeLinea_(l.equipo_id, cx);
      return { producto: e.producto, imei: e.imei || e.serie, precio_cop: pesos_(l.precio_cop) };
    });
    return o;
  });
  var previos = [], movs = suyas.map(function (v) {
    var r = resumenVenta_(v, cx), antes = pagadoAntes_(v, cx.lineasDe[v.id] || [], cx.aplicadoDe[v.id] || []);
    if (antes > 0) previos.push({ fecha: r.fecha, orden: 0, id: v.id + ' pagado', tipo: 'abono', ref_id: '', venta_id: v.id, numero: r.numero, detalle: 'Pagos anteriores', cargo: 0, abono: antes });
    return { fecha: r.fecha, orden: 0, id: v.id, tipo: 'factura', ref_id: v.id, numero: r.numero, detalle: r.productos || r.observacion || '', cargo: r.total_cop - Math.min(antes, 0), abono: 0 };
  }).concat(previos, filas_('abonos').filter(function (a) { return String(a.tercero_id) === id && !bool_(a.anulado); }).map(function (a) {
    var c = cx.cuentas[a.cuenta_id], usdt = String(a.moneda) === 'USDT';
    return {
      fecha: soloFecha_(a.fecha) || '', orden: 1, id: a.id, tipo: 'abono', ref_id: a.id, numero: '',
      detalle: [c ? c.nombre : 'Antes de esta app', usdt ? formatoUsdt_(a.monto_moneda) + ' a ' + formatoPesos_(num_(a.tasa_dia)) : ''].filter(function (x) { return x; }).join(' · '), cargo: 0, abono: pesos_(a.monto_cop)
    };
  }), filas_('devoluciones').filter(function (d) { return String(d.tercero_id) === id && !bool_(d.anulada); }).map(function (d) {
    var c = cx.cuentas[d.cuenta_id], usdt = String(d.moneda) === 'USDT';
    return {
      fecha: soloFecha_(d.fecha) || '', orden: 2, id: d.id, tipo: 'devolucion', ref_id: d.id, numero: '',
      detalle: [c ? c.nombre : '', usdt ? formatoUsdt_(d.monto_moneda) + ' a ' + formatoPesos_(num_(d.tasa)) : ''].filter(function (x) { return x; }).join(' · '), cargo: 0, abono: -pesos_(d.monto_cop)
    };
  })).sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.orden - b.orden || (a.id < b.id ? -1 : 1); });
  var corrido = 0, anterior = 0, visibles = [];
  movs.forEach(function (m) {
    if (hasta && m.fecha > hasta) return;
    corrido += m.cargo - m.abono;
    if (desde && m.fecha < desde) { anterior = corrido; return; }
    var o = { fecha: m.fecha, tipo: m.tipo, ref_id: m.ref_id, numero: m.numero, detalle: m.detalle, cargo: m.cargo, abono: m.abono, saldo: corrido };
    if (m.venta_id) o.venta_id = m.venta_id;
    visibles.push(o);
  });
  var debe = 0, dias = null, sem = 'verde';
  facturas.forEach(function (f) { debe += f.saldo; if (f.dias !== null && (dias === null || f.dias > dias)) dias = f.dias; sem = peorSemaforo_(sem, f.semaforo || 'verde'); });
  return {
    cliente: formatoTercero_(tercero), fecha: ahoraISO_(), desde: desde || '', hasta: hasta || '', saldo: debe, a_favor: aFavor, total_a_pagar: Math.max(debe - aFavor, 0), dias: dias, semaforo: debe > 0 ? sem : '',
    facturas: facturas, saldo_anterior: anterior, movimientos: visibles,
    consignaciones: calcularConsignaciones_().filter(function (c) { return String(c.tercero_id) === id; }).map(function (c) {
      return { producto: c.producto, imei: c.imei, fecha_entrega: c.fecha_entrega, dias: c.dias, precio_pactado: c.precio_pactado, abonado: c.abonado };
    })
  };
}
