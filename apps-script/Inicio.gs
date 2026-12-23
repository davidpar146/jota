/**
 * JOTA - Pantalla de inicio: KPIs por rol, alertas y unidades por bodega.
 * El asistente recibe solo unidades y conteos (sin dinero).
 * Los KPI y las alertas traen a dónde ir para resolverlos: ruta {sec, op, params}, o la lista de lo que hablan (equipos, facturas o soportes).
 */

var RESUMEN_DIAS_SERVICIO = 15; // en servicio técnico desde hace estos días o más: se avisa
var RESUMEN_DIAS_SOPORTE = 30;  // soportes sin enviar: lo más viejo ya no se va a mandar
var RESUMEN_UNO_POR_UNO = 3;    // clientes (o equipos en consignación) en rojo que salen uno por uno; los demás van juntos en un renglón, para que no tapen las otras alertas

function accionGetInicio_(data, usuario) {
  var esAdmin = usuario.rol === 'admin';
  var tasa = tasaVigente_();
  var bodegas = filas_('bodegas');
  var porBod = {};
  bodegas.forEach(function (b) {
    porBod[String(b.id)] = { bodega_id: b.id, nombre: b.nombre, tipo: tipoBodega_(b.tipo), activa: vacio_(b.activa) || bool_(b.activa), unidades: 0, costo: 0, sin_costo: 0 };
  });
  var unidades = 0, costoInv = 0, sinCosto = 0, unidadesConsig = 0, equiposSinCosto = [];
  filas_('equipos').forEach(function (eq) {
    if (!esActivo_(eq)) return;
    var k = String(eq.bodega_id);
    if (!porBod[k]) porBod[k] = { bodega_id: eq.bodega_id, nombre: vacio_(eq.bodega_id) ? 'Sin bodega' : String(eq.bodega_id), tipo: 'propia', activa: true, unidades: 0, costo: 0, sin_costo: 0 };
    var c = pesos_(eq.costo_total), falta = costoConocido_(eq) === null; // con solo la reparación tampoco se sabe cuánto costó
    porBod[k].unidades++;
    porBod[k].costo += c;
    if (falta) { equiposSinCosto.push(eq); porBod[k].sin_costo++; }
    if (porBod[k].tipo === 'consignacion' || estadoEquipo_(eq.estado) === 'consignado') {
      unidadesConsig++;
      return; // lo consignado se reporta aparte (KPI "En consignación")
    }
    unidades++;
    costoInv += c;
    if (falta) sinCosto++;
  });
  var listaBod = Object.keys(porBod).map(function (k) { return porBod[k]; })
    .filter(function (b) { return b.activa || b.unidades > 0; })
    .map(function (b) {
      var o = { bodega_id: b.bodega_id, nombre: b.nombre, tipo: b.tipo, unidades: b.unidades };
      if (esAdmin) { o.costo = b.costo; o.sin_costo = b.sin_costo; } // sin eso, una bodega con equipos y $0 parece un error
      return o;
    });

  var cartera = calcularCartera_();
  var consig = calcularConsignaciones_();
  var carteraTotal = 0, enRojo = 0, enAmarillo = 0, sinFecha = [];
  cartera.forEach(function (c) {
    carteraTotal += c.saldo;
    if (c.semaforo === 'rojo') enRojo++;
    else if (c.semaforo === 'amarillo' || resumenVencida_(c.facturas)) enAmarillo++;
    c.facturas.forEach(function (f) { if (!f.fecha) sinFecha.push({ id: f.id, numero: f.numero, fecha: '', cliente: c.nombre }); });
  });
  var consigSaldo = 0, consigRojo = 0, consigAmarillo = 0;
  consig.forEach(function (c) {
    consigSaldo += c.saldo;
    if (c.semaforo === 'rojo') consigRojo++;
    else if (c.semaforo === 'amarillo') consigAmarillo++;
  });
  var aCartera = resumenRuta_('cartera', 'porcobrar'), aConsig = resumenRuta_('cartera', 'consignacion'), aInventario = resumenRuta_('inventario', 'general');

  var kpis;
  if (esAdmin) {
    kpis = [
      { label: 'Inventario a costo', valor: costoInv, formato: 'cop', nota: unidades + ' unidades en bodegas propias' + (sinCosto ? ' (' + sinCosto + ' sin costo)' : ''), ruta: aInventario },
      { label: 'Cartera por cobrar', valor: carteraTotal, formato: 'cop', nota: resumenCuantos_(cartera.length, 'cliente', 'clientes') + ', ' + enRojo + ' en rojo', ruta: aCartera },
      { label: 'Clientes en rojo', valor: enRojo, formato: 'num', nota: enAmarillo + ' en amarillo', ruta: aCartera },
      { label: 'En consignación', valor: consigSaldo, formato: 'cop', nota: resumenCuantos_(consig.length, 'equipo', 'equipos') + ' al precio pactado menos lo que han pagado, ' + consigRojo + ' en rojo', ruta: aConsig }, // en el Resumen van a lo que costaron
      { label: 'Tasa USDT hoy', valor: tasa.valor, formato: 'cop', nota: notaTasa_(tasa) }
    ];
  } else {
    kpis = [
      { label: 'Unidades en bodegas propias', valor: unidades, formato: 'num', nota: unidadesConsig + ' más en consignación', ruta: aInventario },
      { label: 'Clientes por cobrar', valor: cartera.length, formato: 'num', nota: enRojo + ' en rojo, ' + enAmarillo + ' en amarillo', ruta: aCartera },
      { label: 'Clientes en rojo', valor: enRojo, formato: 'num', nota: '', ruta: aCartera },
      { label: 'Equipos en consignación', valor: consig.length, formato: 'num', nota: consigRojo + ' en rojo', ruta: aConsig },
      { label: 'Sus ventas de hoy', valor: resumenHechasHoy_('ventas', usuario), formato: 'num', nota: 'facturas hechas por usted', ruta: resumenRuta_('ventas', 'facturas') },
      { label: 'Sus abonos de hoy', valor: resumenHechasHoy_('abonos', usuario, 'abono'), formato: 'num', nota: 'abonos registrados por usted', ruta: resumenRuta_('cartera', 'abonos') }
    ];
  }

  var alertas = [];
  function dias(c) { return c.dias !== null ? ' (' + c.dias + ' días)' : ''; }
  function rojos(lista, una, resto, ruta) {
    var l = lista.filter(function (c) { return c.semaforo === 'rojo'; }), n = l.length > RESUMEN_UNO_POR_UNO + 1 ? RESUMEN_UNO_POR_UNO : l.length;
    l.slice(0, n).forEach(function (c) { var a = una(c); a.nivel = 'rojo'; alertas.push(a); });
    if (n < l.length) alertas.push({ nivel: 'rojo', texto: 'Y ' + (l.length - n) + ' ' + resto, ruta: ruta });
  }
  rojos(cartera, function (c) {
    return { texto: c.nombre + (esAdmin ? ' debe ' + formatoPesos_(c.saldo) : ' tiene saldo pendiente') + dias(c), ruta: resumenRuta_('cartera', 'estado', { t: c.tercero_id }) };
  }, 'clientes más en rojo', aCartera);
  rojos(consig, function (c) {
    return { texto: 'Consignación vencida: ' + c.producto + ' IMEI ' + c.imei + ' con ' + c.tercero + dias(c), ruta: resumenRuta_('cartera', 'consignacion', { t: c.tercero_id }) };
  }, 'equipos más con la consignación vencida', aConsig);
  alertas = alertas.concat(cobrosAlertas_(cartera));
  if (esAdmin) alertas = alertas.concat(resumenAlertasAdmin_(usuario, equiposSinCosto));
  if (esAdmin) alertas = alertas.concat(puestaAlertas_());
  if (consigAmarillo) alertas.push(puestaConsignadosAmarillo_(consig, consigAmarillo, aConsig));
  if (enAmarillo) alertas.push(puestaClientesAmarillo_(cartera, enAmarillo, esAdmin, aCartera));
  if (sinFecha.length) alertas.push({ nivel: 'amarillo', texto: resumenCuantos_(sinFecha.length, 'factura', 'facturas') + ' con fecha por confirmar', facturas: sinFecha.slice(0, RESUMEN_MAX_LISTA), total: sinFecha.length, pendiente: 'sin_fecha' });
  alertas = alertas.concat(resumenAlertasServicio_(usuario), resumenAlertasSoportes_());
  if (tasa.desactualizada && esAdmin) alertas.push({ nivel: 'amarillo', texto: 'La tasa USDT no se ha podido actualizar sola' + (soloFecha_(tasa.fecha) ? ' desde el ' + fechaTexto_(tasa.fecha) + tasa.fecha.slice(10, 16) : '') + '. Revise Inicio › Tasa USDT o fíjela a mano.', ancla: 'tasa' });

  var out = {
    kpis: kpis, alertas: [], porBodega: listaBod,
    tasa: { valor: tasa.valor, fuente: tasa.fuente, fecha: tasa.fecha, manual: tasa.manual, vence: tasa.vence || '', desactualizada: tasa.desactualizada }
  };
  // Primero lo rojo; dentro de cada nivel se conserva el orden (el que más debe, arriba).
  ['rojo', 'amarillo', 'info'].forEach(function (n) { out.alertas = out.alertas.concat(alertas.filter(function (a) { return a.nivel === n; })); });
  if (esAdmin) out.negocio = resumenDeInicio_();
  if (esAdmin) out.puesta = puestaAlDia_(usuario, cartera); // lo que también es alerta trae allá `pendiente`: la app lo muestra una sola vez
  return out;
}

function notaTasa_(t) {
  if (t.manual) return 'manual hasta las 23:59 de hoy';
  if (!t.fecha) return t.fuente;
  return t.fuente + ' · ' + String(t.fecha).slice(11) + (t.desactualizada ? ' (desactualizada)' : '');
}

/** "1 equipo", "3 equipos" */
function resumenCuantos_(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

function resumenRuta_(sec, op, params) { return { sec: sec, op: op, params: params || {} }; }

/** Cuántas facturas o abonos registró hoy este usuario. */
function resumenHechasHoy_(tabla, usuario, origen) {
  var hoy = hoyISO_();
  return filas_(tabla).filter(function (r) {
    return soloFecha_(r.fecha) === hoy && !anulado_(r) && String(r.usuario).trim().toLowerCase() === usuario.email && (!origen || norm_(r.origen) === origen);
  }).length;
}

/** ¿Alguna de estas facturas ya se pasó del plazo? El semáforo solo cuenta los días desde la factura; Cartera muestra en amarillo a la que se venció antes (UI.semaforo). */
function resumenVencida_(facturas) {
  var hoy = hoyISO_();
  return facturas.some(function (f) { return f.vence && f.vence < hoy; }); // calcularCartera_ solo trae las que tienen saldo
}

/** Ventas y ganancia de hoy y de lo que va del mes, con las mismas reglas del resumen (Resumen.gs) para que las dos pantallas digan lo mismo. */
function resumenDeInicio_() {
  var hoy = hoyISO_(), mes = hoy.slice(0, 8) + '01', ventas = resumenVentas_(false);
  var inicio = resumenInicio_(), d = { inicio: inicio, ventas: ventas, pagado: resumenPagado_(ventas), recaudo: resumenRecaudo_() };
  function corto(desde) {
    var t = resumenTramo_(d, desde, hoy), r = {
      desde: desde, facturas: t.facturas, ventas_cop: t.ventas_cop, utilidad_facturada: t.utilidad_facturada, utilidad_realizada: t.utilidad_realizada, recaudo_cop: t.recaudo_cop,
      sin_costo: t.sin_costo, pagadas_sin_costo: Object.keys(t.pagadas_sin_costo).length // facturas cuya ganancia no está en la facturada y en la realizada
    };
    if (t.devuelto_cop) r.devuelto_cop = t.devuelto_cop; // lo que se les devolvió a los clientes: ya está restado en el recaudo
    return r;
  }
  return { hoy: corto(hoy), mes: corto(mes), fecha_saldos_iniciales: d.inicio };
}

/** Alertas de plata y de datos que faltan: solo para el administrador. */
function resumenAlertasAdmin_(usuario, sinCosto) {
  var out = [], p = resumenPorPagar_(), aPagar = resumenRuta_('compras', 'porpagar');
  if (p.vencidas) out.push({ nivel: 'rojo', texto: resumenCuantos_(p.vencidas, 'cuenta por pagar vencida', 'cuentas por pagar vencidas') + ': ' + formatoPesos_(p.vencidas_cop), ruta: aPagar });
  if (p.cuentas > p.vencidas) out.push({ nivel: 'info', texto: 'Por pagar: ' + formatoPesos_(p.cop) + ' en ' + resumenCuantos_(p.cuentas, 'cuenta', 'cuentas') + ', a la tasa de hoy', ruta: aPagar });
  if (!resumenInicio_()) out.push({ nivel: 'amarillo', texto: 'Faltan los saldos iniciales de sus cuentas: sin ellos la caja y el resumen no quedan completos.', ruta: resumenRuta_('finanzas', 'medios', { saldos: 1 }), pendiente: 'saldos' });
  if (sinCosto.length) {
    var productos = mapa_('productos');
    out.push({
      nivel: 'info', texto: resumenCuantos_(sinCosto.length, 'equipo sin costo cargado: al venderlo no se sabrá cuánto ganó', 'equipos sin costo cargado: al venderlos no se sabrá cuánto ganó'),
      pendiente: 'sin_costo', total: sinCosto.length, equipos: sinCosto.slice(0, RESUMEN_MAX_LISTA).map(function (e) { return { id: e.id, imei: String(e.imei), producto: nombreEquipo_(e, productos[String(e.producto_id)]) || 'Equipo' }; })
    });
  }
  var rev = revisionUltima_();
  if (rev && rev.problemas) out.push({ nivel: 'rojo', texto: 'Hay ' + resumenCuantos_(rev.problemas, 'dato que no cuadra', 'datos que no cuadran'), ruta: resumenRuta_('control', 'revisar', { ya: 1 }) });
  var noLeidas = avisosDe_(usuario.email).filter(function (n) { return !bool_(n.leida); }).length;
  if (noLeidas) out.push({ nivel: 'info', texto: resumenCuantos_(noLeidas, 'aviso sin leer', 'avisos sin leer'), ruta: resumenRuta_('inicio', 'avisos') });
  return out;
}

/** Equipos que llevan muchos días en servicio técnico, con los mismos días que muestra Inventario › Servicio técnico. Si no se sabe desde cuándo (null), no se alarma. */
function resumenAlertasServicio_(usuario) {
  if (!filas_('equipos').some(function (e) { return estadoEquipo_(e.estado) === 'reparacion'; })) return [];
  var viejos = accionListarReparaciones_({}, usuario).en_servicio.filter(function (e) { return e.dias_en_servicio !== null && e.dias_en_servicio >= RESUMEN_DIAS_SERVICIO; });
  if (!viejos.length) return [];
  var texto = viejos.length === 1 ? (viejos[0].producto || 'Un equipo') + ' IMEI ' + viejos[0].imei + ' lleva ' + viejos[0].dias_en_servicio + ' días en servicio técnico'
    : viejos.length + ' equipos llevan ' + RESUMEN_DIAS_SERVICIO + ' días o más en servicio técnico';
  return [{ nivel: 'amarillo', texto: texto, ruta: resumenRuta_('inventario', 'servicio') }];
}

/**
 * Remisiones, recibos y entregas que todavía no se le han enviado al cliente. Lo de la carga inicial no tiene soporte que enviar.
 * Cada alerta trae su lista: soportes [{tipo (el del documento), id, titulo, fecha, cliente}], para abrirlos y enviarlos de una vez.
 */
function resumenAlertasSoportes_() {
  var desde = sumarDias_(hoyISO_(), -RESUMEN_DIAS_SOPORTE), terceros = mapa_('terceros'), lotes = {}, out = [];
  function falta(r, fecha) { var f = soloFecha_(fecha); return f && f >= desde && !anulado_(r) && !bool_(r.soporte_enviado); }
  function soporte(tipo, id, titulo, fecha, clienteId) {
    var t = terceros[String(clienteId)];
    return { tipo: tipo, id: id, titulo: titulo, fecha: soloFecha_(fecha), cliente: t ? t.nombre : 'Sin cliente' };
  }
  function avisar(lista, uno, varios) {
    if (!lista.length) return;
    lista.sort(function (a, b) { return a.fecha === b.fecha ? 0 : a.fecha < b.fecha ? 1 : -1; });
    out.push({ nivel: 'info', texto: resumenCuantos_(lista.length, uno, varios), total: lista.length, soportes: lista.slice(0, RESUMEN_MAX_LISTA) });
  }
  avisar(filas_('ventas').filter(function (v) { return !vacio_(v.origen) && norm_(v.origen) !== 'migracion' && falta(v, v.fecha); })
    .map(function (v) { return soporte('remision', v.id, 'Factura ' + (vacio_(v.numero) ? 'sin número' : v.numero), v.fecha, v.cliente_id); }), 'factura sin soporte enviado al cliente', 'facturas sin soporte enviado al cliente');
  avisar(filas_('abonos').filter(function (a) { return abonosOrigen_(a) === 'abono' && falta(a, a.fecha); }) // los pagos hechos con la factura salen en su remisión
    .map(function (a) { return soporte('recibo', a.id, 'Abono', a.fecha, a.tercero_id); }), 'abono sin recibo enviado al cliente', 'abonos sin recibo enviado al cliente');
  filas_('consignaciones').forEach(function (c) {
    if (!vacio_(c.lote) && norm_(c.estado).replace(/\s+/g, '_') === 'en_consignacion' && falta(c, c.fecha_entrega)) lotes[c.lote] = soporte('consignacion', c.lote, 'Entrega ' + c.lote, c.fecha_entrega, c.tercero_id);
  });
  avisar(Object.keys(lotes).map(function (k) { return lotes[k]; }), 'entrega en consignación sin soporte enviado', 'entregas en consignación sin soporte enviado');
  return out;
}
