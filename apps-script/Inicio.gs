/**
 * JOTA fase 1 - Pantalla de inicio: KPIs por rol, alertas y unidades por bodega.
 * El asistente recibe solo unidades y conteos (sin dinero).
 */

function accionGetInicio_(data, usuario) {
  var esAdmin = usuario.rol === 'admin';
  var tasa = tasaVigente_();
  var bodegas = filas_('bodegas');
  var porBod = {};
  bodegas.forEach(function (b) {
    porBod[String(b.id)] = { bodega_id: b.id, nombre: b.nombre, tipo: tipoBodega_(b.tipo), activa: vacio_(b.activa) || bool_(b.activa), unidades: 0, costo: 0 };
  });
  var unidades = 0, costoInv = 0, sinCosto = 0, unidadesConsig = 0;
  filas_('equipos').forEach(function (eq) {
    if (!esActivo_(eq)) return;
    var k = String(eq.bodega_id);
    if (!porBod[k]) porBod[k] = { bodega_id: eq.bodega_id, nombre: vacio_(eq.bodega_id) ? 'Sin bodega' : String(eq.bodega_id), tipo: 'propia', activa: true, unidades: 0, costo: 0 };
    var c = pesos_(eq.costo_total);
    porBod[k].unidades++;
    porBod[k].costo += c;
    if (porBod[k].tipo === 'consignacion' || estadoEquipo_(eq.estado) === 'consignado') {
      unidadesConsig++;
      return; // lo consignado se reporta aparte (KPI "En consignación")
    }
    unidades++;
    costoInv += c;
    if (c <= 0) sinCosto++;
  });
  var listaBod = Object.keys(porBod).map(function (k) { return porBod[k]; })
    .filter(function (b) { return b.activa || b.unidades > 0; })
    .map(function (b) {
      var o = { bodega_id: b.bodega_id, nombre: b.nombre, tipo: b.tipo, unidades: b.unidades };
      if (esAdmin) o.costo = b.costo;
      return o;
    });

  var cartera = calcularCartera_();
  var consig = calcularConsignaciones_();
  var carteraTotal = 0, enRojo = 0, enAmarillo = 0, sinFecha = 0;
  cartera.forEach(function (c) {
    carteraTotal += c.saldo;
    if (c.semaforo === 'rojo') enRojo++;
    else if (c.semaforo === 'amarillo') enAmarillo++;
    c.facturas.forEach(function (f) { if (!f.fecha) sinFecha++; });
  });
  var consigSaldo = 0, consigRojo = 0, consigAmarillo = 0;
  consig.forEach(function (c) {
    consigSaldo += c.saldo;
    if (c.semaforo === 'rojo') consigRojo++;
    else if (c.semaforo === 'amarillo') consigAmarillo++;
  });

  var kpis;
  if (esAdmin) {
    kpis = [
      { label: 'Inventario a costo', valor: costoInv, formato: 'cop', nota: unidades + ' unidades en bodegas propias' + (sinCosto ? ' (' + sinCosto + ' sin costo)' : '') },
      { label: 'Cartera por cobrar', valor: carteraTotal, formato: 'cop', nota: cartera.length + ' clientes, ' + enRojo + ' en rojo' },
      { label: 'Clientes en rojo', valor: enRojo, formato: 'num', nota: enAmarillo + ' en amarillo' },
      { label: 'En consignación', valor: consigSaldo, formato: 'cop', nota: consig.length + ' equipos, ' + consigRojo + ' en rojo' },
      { label: 'Tasa USDT hoy', valor: tasa.valor, formato: 'cop', nota: notaTasa_(tasa) }
    ];
  } else {
    kpis = [
      { label: 'Unidades en bodegas propias', valor: unidades, formato: 'num', nota: unidadesConsig + ' más en consignación' },
      { label: 'Clientes por cobrar', valor: cartera.length, formato: 'num', nota: enRojo + ' en rojo, ' + enAmarillo + ' en amarillo' },
      { label: 'Clientes en rojo', valor: enRojo, formato: 'num', nota: '' },
      { label: 'Equipos en consignación', valor: consig.length, formato: 'num', nota: consigRojo + ' en rojo' }
    ];
  }

  var alertas = [];
  cartera.filter(function (c) { return c.semaforo === 'rojo'; }).forEach(function (c) {
    alertas.push({ nivel: 'rojo', texto: c.nombre + (esAdmin ? ' debe ' + formatoPesos_(c.saldo) : ' tiene saldo pendiente') + (c.dias !== null ? ' (' + c.dias + ' días)' : '') });
  });
  consig.filter(function (c) { return c.semaforo === 'rojo'; }).forEach(function (c) {
    alertas.push({ nivel: 'rojo', texto: 'Consignación vencida: ' + c.producto + ' IMEI ' + c.imei + ' con ' + c.tercero + (c.dias !== null ? ' (' + c.dias + ' días)' : '') });
  });
  if (consigAmarillo) alertas.push({ nivel: 'amarillo', texto: consigAmarillo + ' consignaciones en amarillo' });
  if (enAmarillo) alertas.push({ nivel: 'amarillo', texto: enAmarillo + ' clientes en amarillo' });
  if (sinFecha) alertas.push({ nivel: 'amarillo', texto: sinFecha + ' facturas con fecha por confirmar' });
  if (esAdmin && sinCosto) alertas.push({ nivel: 'info', texto: sinCosto + ' equipos sin costo cargado' });
  if (esAdmin) {
    var noLeidas = filas_('notificaciones').filter(function (n) {
      return String(n.para).trim().toLowerCase() === usuario.email && bool_(n.visible) && !bool_(n.leida);
    }).length;
    if (noLeidas) alertas.push({ nivel: 'info', texto: noLeidas + ' avisos sin leer' });
  }

  if (tasa.desactualizada && esAdmin) alertas.push({ nivel: 'amarillo', texto: 'La tasa USDT no se ha podido actualizar sola' + (tasa.fecha ? ' desde ' + tasa.fecha : '') + '. Revise Inicio › Tasa USDT o fíjela a mano.' });
  return { kpis: kpis, alertas: alertas, porBodega: listaBod, tasa: { valor: tasa.valor, fuente: tasa.fuente, fecha: tasa.fecha, manual: tasa.manual, vence: tasa.vence || '', desactualizada: tasa.desactualizada } };
}

function notaTasa_(t) {
  if (t.manual) return 'manual hasta las 23:59 de hoy';
  if (!t.fecha) return t.fuente;
  return t.fuente + ' · ' + String(t.fecha).slice(11) + (t.desactualizada ? ' (desactualizada)' : '');
}
