/**
 * JOTA - Resumen del negocio por semana, mes, año o fechas. Solo administrador y solo lectura: no escribe en la hoja.
 *
 * Reglas. Son las mismas para el periodo, el periodo anterior y cada barra de la gráfica, para que todo sume igual:
 * - Ventas: por fecha de factura y sin las anuladas. Un equipo devuelto ya no está en el total de su factura.
 * - Ganancia facturada: la de esas facturas. Si a algún equipo le falta el costo, la factura no entra y se avisa.
 * - Ganancia realizada: la parte de la ganancia que ya pagó el cliente, en la fecha en que la pagó (la del abono, no la de la factura).
 *   Si pagó antes de comprar (saldo a favor), cuenta desde la fecha de la factura: antes no había venta ni ganancia.
 *   Lo que se paga de facturas sin costo conocido tampoco entra y también se avisa, aunque la factura sea de otro periodo.
 * - Recaudo: abonos que entraron a una cuenta. Lo pagado antes de usar la app (origen 'migracion') no entró a ninguna.
 * - Ganancia neta = realizada − gastos operativos − financieros. Lo personal y la inversión en el local se restan después.
 *   Los abonos a capital de un préstamo y los pagos de deudas no son gasto. Un gasto que quedó por pagar cuenta en su fecha, no en la del pago.
 * - Nada anterior a fecha_saldos_iniciales cuenta.
 */

var RESUMEN_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
var RESUMEN_DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
var RESUMEN_TIPOS = ['semana', 'mes', 'anio', 'periodo'];
var RESUMEN_MAX_LISTA = 100; // facturas y equipos por arreglar que viajan a la app; cuántos son en total va siempre aparte

function accionesResumen_() {
  return { getResumen: { fn: accionGetResumen_, roles: SOLO_ADMIN } };
}

// ---------- Fechas ----------

/** Días que hay de a hasta b (0 si es el mismo día). */
function resumenDiasEntre_(a, b) {
  var x = a.split('-'), y = b.split('-');
  return Math.round((Date.UTC(+y[0], +y[1] - 1, +y[2]) - Date.UTC(+x[0], +x[1] - 1, +x[2])) / 86400000);
}

/** 0 = domingo … 6 = sábado. */
function resumenDiaSemana_(f) { var p = f.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }

/** Último día del mes de una fecha. */
function resumenFinMes_(f) {
  var p = f.split('-'), sigue = +p[1] === 12 ? (+p[0] + 1) + '-01-01' : p[0] + '-' + ('0' + (+p[1] + 1)).slice(-2) + '-01';
  return sumarDias_(sigue, -1);
}

/** '10 de diciembre de 2026' */
function resumenFechaTxt_(f) { return +f.slice(8) + ' de ' + RESUMEN_MESES[+f.slice(5, 7) - 1] + ' de ' + f.slice(0, 4); }

/** Semana (lunes a domingo), mes o año que contiene la fecha: [desde, hasta]. */
function resumenRango_(tipo, fecha) {
  if (tipo === 'anio') return [fecha.slice(0, 4) + '-01-01', fecha.slice(0, 4) + '-12-31'];
  if (tipo === 'semana') { var lunes = sumarDias_(fecha, -((resumenDiaSemana_(fecha) + 6) % 7)); return [lunes, sumarDias_(lunes, 6)]; }
  return [fecha.slice(0, 8) + '01', resumenFinMes_(fecha)];
}

/** Lo que de verdad cubren las fechas. No se confía en el tipo que mande la app: de él depende con qué se compara. */
function resumenTipo_(desde, hasta) {
  var y = desde.slice(0, 4);
  if (desde === y + '-01-01' && hasta === y + '-12-31') return 'anio';
  if (desde.slice(8) === '01' && hasta === resumenFinMes_(desde)) return 'mes';
  if (resumenDiaSemana_(desde) === 1 && hasta === sumarDias_(desde, 6)) return 'semana';
  return 'periodo';
}

/**
 * Periodo anterior del mismo tipo. Si el actual va por la mitad, el anterior se corta a la misma altura:
 * comparar 20 días de diciembre con todo noviembre siempre diría que va peor.
 */
function resumenAnterior_(tipo, desde, hasta, hoy) {
  var b = sumarDias_(desde, -1), a, corte = '';
  if (tipo === 'anio') a = b.slice(0, 4) + '-01-01';
  else if (tipo === 'mes') a = b.slice(0, 8) + '01';
  else a = sumarDias_(desde, -resumenDiasEntre_(desde, hasta) - 1);
  if (desde <= hoy && hasta > hoy) {
    if (tipo === 'anio') { corte = a.slice(0, 4) + hoy.slice(4); if (corte.slice(5) === '02-29') corte = a.slice(0, 4) + '-02-28'; }
    else corte = sumarDias_(a, resumenDiasEntre_(desde, hoy));
  }
  return { desde: a, hasta: corte && corte < b ? corte : b, parcial: !!corte };
}

/** Tramos de la gráfica: por día, por semana (lunes a domingo), por mes o por año, según lo largo del periodo. */
function resumenCortes_(tipo, desde, hasta) {
  var dias = resumenDiasEntre_(desde, hasta) + 1, out = [], ini = desde, fin, texto;
  var paso = dias <= 14 ? 'dia' : dias <= 98 ? 'semana' : dias <= 731 ? 'mes' : 'anio';
  while (ini <= hasta) {
    fin = paso === 'dia' ? ini : resumenRango_(paso, ini)[1];
    if (fin > hasta) fin = hasta;
    var dia = +ini.slice(8), mes = RESUMEN_MESES[+ini.slice(5, 7) - 1].slice(0, 3);
    if (paso === 'dia') texto = tipo === 'semana' ? RESUMEN_DIAS[resumenDiaSemana_(ini)] + ' ' + dia : dia + ' ' + mes;
    else if (paso === 'semana') texto = tipo === 'mes' ? (ini === fin ? String(dia) : dia + '–' + (+fin.slice(8))) : dia + ' ' + mes;
    else if (paso === 'mes') texto = mes + (desde.slice(0, 4) === hasta.slice(0, 4) ? '' : ' ' + ini.slice(2, 4));
    else texto = ini.slice(0, 4);
    out.push({ desde: ini, hasta: fin, texto: texto });
    ini = sumarDias_(fin, 1);
  }
  return out;
}

// ---------- Lo que cuenta, leído una sola vez ----------

/**
 * Ventas que cuentan: [{id, numero, fecha ('' si falta), cliente_id, credito, total, utilidad (null si falta un costo), lineas (las no devueltas)}].
 * Las de tipo consignación de la carga inicial no son ventas: el equipo sigue siendo del negocio (Cartera tampoco las cobra).
 */
function resumenVentas_(conLineas) {
  var lineas = conLineas ? grupos_('venta_lineas', 'venta_id') : {};
  return filas_('ventas').filter(function (v) { return !anulado_(v) && !esTipoConsignacion_(v.tipo); }).map(function (v) {
    return {
      id: String(v.id), numero: vacio_(v.numero) ? '' : String(v.numero), fecha: soloFecha_(v.fecha) || '', cliente_id: String(v.cliente_id),
      credito: norm_(v.tipo).indexOf('contado') !== 0, total: pesos_(v.total_cop), utilidad: vacio_(v.utilidad) ? null : pesos_(v.utilidad),
      lineas: (lineas[String(v.id)] || []).filter(function (l) { return !bool_(l.devuelta); })
    };
  });
}

/**
 * Lo que los clientes pagaron de esas ventas: [{fecha, venta_id, pagado, valor (la ganancia que va en ese pago; null si no se conoce la de la factura),
 * entro (el día en que esa plata entró a una cuenta; '' si no entró a ninguna, porque es de antes de la app)}].
 * Va en la fecha del abono, no en la de la factura. Si el cliente pagó antes de comprar (saldo a favor) va en la de la factura:
 * antes no había venta ni ganancia, y así tampoco se pierde lo de un anticipo de antes de los saldos iniciales.
 */
function resumenPagado_(ventas) {
  var porId = {}, abonos = mapa_('abonos'), out = [];
  ventas.forEach(function (v) { porId[v.id] = v; });
  filas_('aplicacion_abonos').forEach(function (a) {
    var b = abonos[String(a.abono_id)], v = porId[String(a.venta_id)];
    if (bool_(a.anulada) || !v || !b || bool_(b.anulado)) return;
    var f = soloFecha_(b.fecha) || '';
    out.push({
      fecha: v.fecha > f ? v.fecha : f, venta_id: v.id, pagado: pesos_(a.monto_cop), valor: vacio_(a.utilidad_realizada) ? null : pesos_(a.utilidad_realizada),
      entro: abonosOrigen_(b) === 'migracion' ? '' : f
    });
  });
  return out;
}

/**
 * Plata de clientes que entró a una cuenta: [{fecha, cuenta_id, usdt, monto, valor}]. Lo que se les devolvió va restando, con devolucion:true, el día en que salió:
 * así lo recaudado de unas fechas es lo que de verdad se cobró. No es un gasto ni cambia la ganancia.
 */
function resumenRecaudo_() {
  return filas_('abonos').filter(function (a) { return !bool_(a.anulado) && abonosOrigen_(a) !== 'migracion'; }).map(function (a) {
    return { fecha: soloFecha_(a.fecha) || '', cuenta_id: String(a.cuenta_id), usdt: String(a.moneda).toUpperCase() === 'USDT', monto: num_(a.monto_moneda), valor: pesos_(a.monto_cop) };
  }).concat(filas_('devoluciones').filter(function (d) { return !bool_(d.anulada); }).map(function (d) {
    return { fecha: soloFecha_(d.fecha) || '', cuenta_id: String(d.cuenta_id), usdt: d.moneda === 'USDT', monto: -num_(d.monto_moneda), valor: -pesos_(d.monto_cop), devolucion: true };
  }));
}

/** Clase de un gasto. Una clase desconocida cae en operativo: así las cuatro siempre suman el total. */
function resumenClase_(c) {
  var n = norm_(c);
  if (n.indexOf('financ') === 0) return 'financiero';
  if (n.indexOf('personal') === 0) return 'personal_socio';
  return n.indexOf('inversion') === 0 ? 'inversion_local' : 'operativo';
}

function resumenGastos_() {
  var cats = mapa_('categorias_gasto');
  return filas_('gastos').filter(function (g) { return !bool_(g.anulado); }).map(function (g) {
    var c = cats[String(g.categoria_id)];
    return {
      fecha: soloFecha_(g.fecha) || '', clase: resumenClase_(g.clase || (c && c.clase)), categoria_id: c ? c.id : '',
      nombre: c ? c.nombre : vacio_(g.subcategoria) ? 'Sin categoría' : String(g.subcategoria), valor: pesos_(g.valor)
    };
  });
}

function resumenSuma_(lista, campo) { return lista.reduce(function (s, x) { return s + (x[campo] || 0); }, 0); }

/** Todo lo de unas fechas (las dos incluidas). d: {inicio (fecha de los saldos iniciales o ''), ventas, pagado, recaudo, gastos}. */
function resumenTramo_(d, desde, hasta) {
  var ini = d.inicio > desde ? d.inicio : desde;
  function dentro(x) { return x.fecha !== '' && x.fecha >= ini && x.fecha <= hasta; }
  var ventas = d.ventas.filter(dentro), conCosto = ventas.filter(function (v) { return v.utilidad !== null; }), pagado = d.pagado.filter(dentro), sinCosto = {};
  pagado.forEach(function (x) { if (x.valor === null && x.entro) sinCosto[x.venta_id] = (sinCosto[x.venta_id] || 0) + x.pagado; }); // un saldo que se puso al día es de antes de la app: no lo pagaron en estas fechas
  var recaudo = (d.recaudo || []).filter(dentro), devuelto = recaudo.filter(function (x) { return x.devolucion; }), gastos = (d.gastos || []).filter(dentro), clases = {};
  CLASES_GASTO.forEach(function (c) { clases[c.id] = resumenSuma_(gastos.filter(function (g) { return g.clase === c.id; }), 'valor'); });
  var r = {
    ventas: ventas, recaudo: recaudo, gastos: gastos, clases: clases, facturas: ventas.length, ventas_cop: resumenSuma_(ventas, 'total'),
    equipos: ventas.reduce(function (s, v) { return s + v.lineas.length; }, 0), sin_costo: ventas.length - conCosto.length,
    utilidad_facturada: resumenSuma_(conCosto, 'utilidad'), utilidad_realizada: resumenSuma_(pagado, 'valor'),
    pagadas_sin_costo: sinCosto, // {factura: lo que pagaron de ella en estas fechas}, si no se sabe cuánto se ganó en ella
    recaudo_cop: resumenSuma_(recaudo, 'valor'), devuelto_cop: -resumenSuma_(devuelto, 'valor'), devoluciones: devuelto.length, // el recaudo ya tiene restado lo devuelto
    gastos_cop: resumenSuma_(gastos, 'valor'),
    previo_cop: resumenSuma_(pagado.filter(function (x) { return x.valor !== null && x.entro < ini; }), 'pagado') // cuenta en esa ganancia, pero ya lo habían pagado antes: no está en el recaudo de estas fechas
  };
  r.utilidad_neta = r.utilidad_realizada - clases.operativo - clases.financiero;
  r.queda = r.utilidad_neta - clases.personal_socio - clases.inversion_local;
  return r;
}

// ---------- Listas del periodo ----------

/** Lo que entró por cada medio de pago, sin restar lo devuelto (que pudo salir de otra cuenta y va en su propio renglón). */
function resumenPorMedio_(recaudo) {
  var cuentas = mapa_('cuentas'), g = {};
  recaudo.forEach(function (r) {
    if (r.devolucion) return;
    var c = cuentas[r.cuenta_id], k = r.cuenta_id;
    var o = g[k] = g[k] || { cuenta_id: k, medio: c ? c.nombre : 'Otro medio', moneda: r.usdt ? 'USDT' : 'COP', monto_moneda: 0, monto_cop: 0, n: 0 };
    o.monto_moneda += r.monto; o.monto_cop += r.valor; o.n++;
  });
  return Object.keys(g).map(function (k) { g[k].monto_moneda = redondear_(g[k].monto_moneda, g[k].moneda === 'USDT' ? 2 : 0); return g[k]; })
    .sort(function (a, b) { return b.monto_cop - a.monto_cop; });
}

function resumenPorCategoria_(gastos) {
  var g = {}, orden = CLASES_GASTO.map(function (c) { return c.id; });
  gastos.forEach(function (x) {
    var k = x.clase + '|' + (x.categoria_id || norm_(x.nombre));
    var o = g[k] = g[k] || { categoria_id: x.categoria_id, nombre: x.nombre, clase: x.clase, clase_nombre: CLASES_GASTO[orden.indexOf(x.clase)].nombre, valor: 0, n: 0 };
    o.valor += x.valor; o.n++;
  });
  return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return orden.indexOf(a.clase) - orden.indexOf(b.clase) || b.valor - a.valor; });
}

/** Suma una venta o un equipo vendido a su grupo. La ganancia queda null si no se conoce la de ninguno. */
function resumenAcumular_(o, total, utilidad) {
  o.total_cop += total;
  if (utilidad === null) o.sin_costo++; else o.utilidad = (o.utilidad || 0) + utilidad;
}

function resumenOrdenar_(g, nombre) {
  return Object.keys(g).map(function (k) { return g[k]; })
    .sort(function (a, b) { return b.total_cop - a.total_cop || (String(a[nombre]) < String(b[nombre]) ? -1 : 1); });
}

function resumenClientes_(ventas) {
  var terceros = mapa_('terceros'), g = {};
  ventas.forEach(function (v) {
    var t = terceros[v.cliente_id];
    var o = g[v.cliente_id] = g[v.cliente_id] || { cliente_id: v.cliente_id, cliente: t ? t.nombre : 'Sin cliente', facturas: 0, equipos: 0, total_cop: 0, utilidad: null, sin_costo: 0 };
    o.facturas++; o.equipos += v.lineas.length;
    resumenAcumular_(o, v.total, v.utilidad);
  });
  return resumenOrdenar_(g, 'cliente');
}

/** Por modelo y capacidad: con el color cada uno tendría 1 o 2 unidades y no se vería cuál se vende más. */
function resumenProductos_(ventas) {
  var equipos = mapa_('equipos'), productos = mapa_('productos'), g = {};
  ventas.forEach(function (v) {
    v.lineas.forEach(function (l) {
      var e = equipos[String(l.equipo_id)], p = e ? productos[String(e.producto_id)] : null, precio = pesos_(l.precio_cop);
      var nombre = p ? [p.modelo, p.capacidad].filter(function (x) { return !vacio_(x); }).join(' ') || nombreProducto_(p) : 'Sin referencia', k = norm_(nombre);
      var o = g[k] = g[k] || { producto: nombre, unidades: 0, total_cop: 0, utilidad: null, sin_costo: 0 };
      o.unidades++;
      resumenAcumular_(o, precio, vacio_(l.costo) ? null : precio - pesos_(l.costo));
    });
  });
  return resumenOrdenar_(g, 'producto');
}

/** Facturas con su cliente, para poder abrirlas: la más nueva primero. conEquipos: además, los equipos a los que les falta el costo, y arriba las que se pueden arreglar. */
function resumenFacturas_(ventas, conEquipos) {
  var terceros = mapa_('terceros'), equipos = conEquipos ? mapa_('equipos') : {}, productos = conEquipos ? mapa_('productos') : {};
  function orden(a, b) {
    if (conEquipos && !a.lineas.length !== !b.lineas.length) return a.lineas.length ? -1 : 1; // sin equipos no hay a qué ponerle el costo
    return a.fecha === b.fecha ? (a.id < b.id ? 1 : -1) : a.fecha < b.fecha ? 1 : -1;
  }
  return ventas.slice().sort(orden).slice(0, RESUMEN_MAX_LISTA).map(function (v) {
    var t = terceros[v.cliente_id], o = { id: v.id, numero: v.numero, fecha: v.fecha, cliente: t ? t.nombre : 'Sin cliente', total_cop: v.total };
    if (conEquipos) {
      o.equipos = v.lineas.filter(function (l) { return vacio_(l.costo); }).map(function (l) {
        var e = equipos[String(l.equipo_id)];
        return { id: l.equipo_id, imei: e ? String(e.imei) : '', producto: e ? nombreEquipo_(e, productos[String(e.producto_id)]) || 'Equipo' : 'Equipo' };
      });
    }
    return o;
  });
}

/** Facturas cuya ganancia todavía se puede mover: falta pagar en USDT parte del pedido de alguno de sus equipos. */
function resumenEstimadas_(ventas) {
  var equipos = mapa_('equipos');
  return ventas.filter(function (v) { return v.lineas.some(function (l) { var e = equipos[String(l.equipo_id)]; return e && bool_(e.costo_estimado); }); }).length;
}

/** Equipos que entraron en el periodo (los reciba quien los reciba), con lo que costó comprarlos, sin flete. */
function resumenCompras_(desde, hasta) {
  var r = { equipos: 0, usdt: 0, cop: 0, sin_costo: 0 };
  filas_('equipos').forEach(function (e) {
    var f = soloFecha_(e.fecha_ingreso);
    if (!f || f < desde || f > hasta || estadoEquipo_(e.estado) === 'anulado') return;
    r.equipos++;
    r.usdt += num_(e.costo_usdt);
    r.cop += pesos_(e.costo_cop);
    if (costoConocido_(e) === null) r.sin_costo++;
  });
  r.usdt = redondear_(r.usdt, 2);
  return r;
}

// ---------- Cómo está el negocio hoy ----------

/**
 * Las cuentas por pagar (proveedores, fletes, arreglos y gastos), a la tasa de hoy: {cop, cuentas (n), vencidas (n), vencidas_cop,
 * de_mas_cop (lo que se les pagó de más y todavía no se ha usado ni han devuelto, a la tasa a la que se pagó)}.
 */
function resumenPorPagar_() {
  var ctx = { tasa: tasaVigente_().valor, pagosDe: grupos_('pagos_proveedor', 'cxp_id') }, hoy = hoyISO_();
  var r = { cop: 0, cuentas: 0, vencidas: 0, vencidas_cop: 0, de_mas_cop: 0 };
  filas_('cuentas_por_pagar').forEach(function (c) {
    if (anulado_(c)) return;
    var x = calcularCxp_(c, ctx), falta = Math.round(x.moneda === 'USDT' ? x.pendiente * ctx.tasa : x.pendiente), vence = soloFecha_(c.vence);
    if (x.pagado > x.total) r.de_mas_cop += x.pagado_cop - x.cop;
    if (falta <= 0) return;
    r.cop += falta; r.cuentas++;
    if (vence && vence < hoy) { r.vencidas++; r.vencidas_cop += falta; }
  });
  return r;
}

/** Lo pedido que todavía no llega, al costo de su pedido y con su parte del flete: {unidades, cop}. */
function resumenEnCamino_() {
  var ctx = contextoCostos_(), r = { unidades: 0, cop: 0 };
  Object.keys(ctx.pedidos).forEach(function (id) {
    var p = ctx.pedidos[id], unidades = 0, valor = 0;
    if (anulado_(p) || norm_(p.estado) === 'cerrado') return;
    (ctx.lineasDe[id] || []).forEach(function (l) {
      if (bool_(l.anulada)) return;
      var faltan = Math.max(num_(l.cantidad) - num_(l.recibidos), 0);
      unidades += faltan;
      valor += faltan * num_(l.valor_unit_usdt);
    });
    if (!unidades) return;
    var c = costosPedido_(id, ctx);
    r.unidades += unidades;
    r.cop += Math.round(valor * c.tasa_efectiva + unidades * c.flete_por_equipo);
  });
  return r;
}

/** Lo que se debe de préstamos: {capital, interes (causado y sin pagar)}. Lo dice el módulo de préstamos, que es el que sabe cuánto se ha abonado. */
function resumenDeuda_(usuario) {
  var d = accionGetPrestamos_({}, usuario);
  return { capital: pesos_(d.deuda_total), interes: pesos_(d.interes_pendiente_total) };
}

/** Equipos vivos a costo. Lo que está en consignación va aparte y no se cuenta en el inventario. */
function resumenInventario_() {
  var bodegas = mapa_('bodegas'), r = { inventario: { n: 0, cop: 0, sin_costo: 0 }, consignacion: { n: 0, cop: 0, sin_costo: 0 } };
  filas_('equipos').forEach(function (e) {
    if (!esActivo_(e)) return;
    var b = bodegas[String(e.bodega_id)];
    var x = estadoEquipo_(e.estado) === 'consignado' || (b && tipoBodega_(b.tipo) === 'consignacion') ? r.consignacion : r.inventario;
    x.n++;
    x.cop += pesos_(e.costo_total);
    if (costoConocido_(e) === null) x.sin_costo++;
  });
  return r;
}

/**
 * Lo que el negocio tiene y lo que debe en este momento.
 * Patrimonio = caja + por cobrar + consignación (a costo) + inventario (a costo) + pagado de más a proveedores − por pagar − préstamos − saldos a favor de clientes.
 * - Lo que un cliente ya abonó de un equipo que tiene en consignación es un saldo a su favor: el equipo sigue siendo del negocio y está sumado a costo.
 * - La mercancía pedida que no ha llegado y los intereses sin pagar no están en esa cuenta: van en en_camino_cop y deuda_interes_cop para que la app lo diga.
 */
function resumenHoy_(usuario) {
  var saldos = saldosCuentas_(), inv = resumenInventario_(), porPagar = resumenPorPagar_(), camino = resumenEnCamino_(), deuda = resumenDeuda_(usuario), cuentas = [];
  var aFavor = saldosAFavor_();
  Object.keys(saldos).forEach(function (id) {
    var s = saldos[id], activa = vacio_(s.cuenta.activa) || bool_(s.cuenta.activa);
    if (!activa && !s.saldo) return; // una cuenta que se quitó con plata adentro sí se muestra: esa plata existe
    cuentas.push({ cuenta_id: id, nombre: s.cuenta.nombre, moneda: s.moneda, tipo: norm_(s.cuenta.tipo) || 'banco', saldo: s.saldo, saldo_cop: s.saldo_cop, activa: activa });
  });
  var o = {
    fecha: hoyISO_(), caja_cop: resumenSuma_(cuentas, 'saldo_cop'), cuentas: cuentas, cartera_cop: resumenSuma_(calcularCartera_(), 'saldo'),
    consignacion_cop: inv.consignacion.cop, consignacion_unidades: inv.consignacion.n, inventario_cop: inv.inventario.cop, inventario_unidades: inv.inventario.n,
    sin_costo_unidades: inv.inventario.sin_costo + inv.consignacion.sin_costo, pagado_de_mas_cop: porPagar.de_mas_cop, por_pagar_cop: porPagar.cop, por_pagar_cuentas: porPagar.cuentas, deuda_cop: deuda.capital, deuda_interes_cop: deuda.interes,
    a_favor_cop: Object.keys(aFavor).reduce(function (s, k) { return s + aFavor[k]; }, 0), anticipos_consignacion_cop: resumenSuma_(calcularConsignaciones_(), 'abonado'),
    en_camino_cop: camino.cop, en_camino_unidades: camino.unidades, tasa: tasaVigente_().valor
  };
  o.tiene_cop = o.caja_cop + o.cartera_cop + o.consignacion_cop + o.inventario_cop + o.pagado_de_mas_cop;
  o.debe_cop = o.por_pagar_cop + o.deuda_cop + o.a_favor_cop + o.anticipos_consignacion_cop;
  o.patrimonio_cop = o.tiene_cop - o.debe_cop;
  o.si_vende = puestaSiVende_(usuario);
  return o;
}

// ---------- Acción ----------

/** Fecha desde la que cuenta el negocio, o '' si todavía no se han puesto los saldos iniciales. */
function resumenInicio_() { return soloFecha_(parametroTexto_('fecha_saldos_iniciales', '')) || ''; }

/**
 * getResumen {desde, hasta, tipo:'semana'|'mes'|'anio'|'periodo'} (admin). Sin fechas = el periodo de ese tipo en que estamos.
 * La forma completa está en docs/CONTRATO_FASE2.md (4.11). Sin costo conocido = a la factura le falta el costo de algún equipo, o viene de la carga inicial sin equipos.
 */
function accionGetResumen_(data, usuario) {
  data = data || {};
  var hoy = hoyISO_(), pedido = vacio_(data.tipo) ? 'mes' : norm_(data.tipo);
  if (RESUMEN_TIPOS.indexOf(pedido) === -1) throw err_('VALIDATION', 'Elija semana, mes, año o fechas.');
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  if (!desde && !hasta && pedido !== 'periodo') { var r0 = resumenRango_(pedido, hoy); desde = r0[0]; hasta = r0[1]; }
  if (!desde || !hasta) throw err_('VALIDATION', 'Escriba desde qué fecha y hasta qué fecha quiere el resumen.');
  if (desde > hasta) throw err_('VALIDATION', 'La fecha inicial no puede ser posterior a la final.');

  var tipo = resumenTipo_(desde, hasta), inicio = resumenInicio_(), ventas = resumenVentas_(true);
  var d = { inicio: inicio, ventas: ventas, pagado: resumenPagado_(ventas), recaudo: resumenRecaudo_(), gastos: resumenGastos_() };
  var t = resumenTramo_(d, desde, hasta), ant = resumenAnterior_(tipo, desde, hasta, hoy), a = resumenTramo_(d, ant.desde, ant.hasta);
  var contado = resumenSuma_(t.ventas.filter(function (v) { return !v.credito; }), 'total');
  // Las que dejan incompleta alguna de las dos ganancias: las hechas en el periodo (facturada) y las que pagaron en él (realizada).
  var vendidas = t.ventas.filter(function (v) { return v.utilidad === null; }), esVendida = {};
  vendidas.forEach(function (v) { esVendida[v.id] = true; });
  var sinCosto = ventas.filter(function (v) { return esVendida[v.id] || t.pagadas_sin_costo[v.id] !== undefined; });
  var sinFecha = ventas.filter(function (v) { return !v.fecha; }), gastosSinFecha = d.gastos.filter(function (g) { return !g.fecha; });
  var desdeReal = inicio > desde ? inicio : desde, aviso = '';
  if (!inicio) aviso = 'Todavía no ha puesto los saldos iniciales de sus cuentas: la caja y el patrimonio no están completos, y el resumen cuenta todo lo que hay registrado.';
  else if (inicio > hasta) aviso = 'Este periodo es anterior a los saldos iniciales (' + resumenFechaTxt_(inicio) + '): no hay nada que contar.';
  else if (inicio > desde) aviso = 'Cuenta desde el ' + resumenFechaTxt_(inicio) + ', la fecha de los saldos iniciales. Lo anterior no entra.';

  return {
    desde: desde, hasta: hasta, desde_real: desdeReal, tipo: tipo, en_curso: desde <= hoy && hasta >= hoy, futuro: desde > hoy, fecha_saldos_iniciales: inicio, aviso: aviso,
    ventas: {
      facturas: t.facturas, equipos: t.equipos, total_cop: t.ventas_cop, contado_cop: contado, credito_cop: t.ventas_cop - contado,
      sin_costo: t.sin_costo,
      sin_fecha: sinFecha.length, facturas_sin_fecha: resumenFacturas_(sinFecha, false), costo_estimado: resumenEstimadas_(t.ventas)
    },
    utilidad_facturada: t.utilidad_facturada, utilidad_realizada: t.utilidad_realizada,
    sin_costo: {
      facturas: sinCosto.length, vendido_cop: resumenSuma_(vendidas, 'total'), pagadas: Object.keys(t.pagadas_sin_costo).length,
      pagado_cop: Object.keys(t.pagadas_sin_costo).reduce(function (s, k) { return s + t.pagadas_sin_costo[k]; }, 0), lista: resumenFacturas_(sinCosto, true)
    },
    recaudo: { total_cop: t.recaudo_cop, entro_cop: t.recaudo_cop + t.devuelto_cop, devuelto_cop: t.devuelto_cop, devoluciones: t.devoluciones, por_medio: resumenPorMedio_(t.recaudo), previo_cop: t.previo_cop },
    gastos: {
      total_cop: t.gastos_cop, operativo: t.clases.operativo, financiero: t.clases.financiero, personal_socio: t.clases.personal_socio, inversion_local: t.clases.inversion_local,
      por_categoria: resumenPorCategoria_(t.gastos), sin_fecha: gastosSinFecha.length, sin_fecha_cop: resumenSuma_(gastosSinFecha, 'valor')
    },
    utilidad_neta: t.utilidad_neta, queda: t.queda,
    compras: resumenCompras_(desdeReal, hasta),
    hoy: resumenHoy_(usuario),
    anterior: {
      desde: ant.desde, hasta: ant.hasta, parcial: ant.parcial, comparable: !(inicio > ant.desde), facturas: a.facturas, equipos: a.equipos, ventas_cop: a.ventas_cop,
      utilidad_facturada: a.utilidad_facturada, utilidad_realizada: a.utilidad_realizada, utilidad_neta: a.utilidad_neta, queda: a.queda, recaudo_cop: a.recaudo_cop, gastos_cop: a.gastos_cop,
      pagadas_sin_costo: Object.keys(a.pagadas_sin_costo).length
    },
    serie: resumenCortes_(tipo, desde, hasta).map(function (c) {
      var x = resumenTramo_(d, c.desde, c.hasta);
      return {
        desde: c.desde, hasta: c.hasta, texto: c.texto, ventas_cop: x.ventas_cop, utilidad_realizada: x.utilidad_realizada, recaudo_cop: x.recaudo_cop, gastos_cop: x.gastos_cop,
        futuro: c.desde > hoy, antes: inicio > c.hasta
      };
    }),
    mejores_clientes: resumenClientes_(t.ventas), mejores_productos: resumenProductos_(t.ventas)
  };
}
