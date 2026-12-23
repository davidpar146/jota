/**
 * JOTA - Lo que falta para que las cuentas del negocio queden completas (tarjeta "Puesta al día" de Inicio), las alertas que salen de esos mismos datos
 * y lo que ganaría si vende todo lo que hay (Finanzas › Resumen). No son acciones: las llaman Inicio.gs y Resumen.gs, y todo es solo para el administrador.
 */

var PUESTA_DIAS_LLEGA = 3;   // un pedido que llega en estos días o antes: se avisa
var PUESTA_DIAS_INTERES = 5; // el interés de un préstamo se avisa desde estos días antes de su corte, y hasta estos días después todavía no se llama atrasado

// ---------- Puesta al día ----------

/**
 * → {faltan: [{id, n, texto, nota, ruta | facturas y total}], listo: ['saldos iniciales', …]}. Lo que no aplica (no hay préstamos, no hay facturas…) no sale en ninguna de las dos.
 * Una alerta de Inicio con `pendiente` igual al id de algo que falta dice lo mismo: la app muestra una sola de las dos.
 * cartera: la de calcularCartera_, que Inicio ya calculó.
 */
function puestaAlDia_(usuario, cartera) {
  var faltan = [], listo = [], equipos = filas_('equipos').filter(function (e) { return estadoEquipo_(e.estado) !== 'anulado'; });
  function ver(id, n, texto, nota, ruta, ya, mas) {
    if (n) faltan.push(Object.assign({ id: id, n: n, texto: texto, nota: nota, ruta: ruta }, mas || {}));
    else if (ya) listo.push(ya);
  }

  ver('saldos', resumenInicio_() ? 0 : 1, 'Los saldos iniciales de sus cuentas', 'Sin ellos la caja y el resumen no quedan completos.', resumenRuta_('finanzas', 'medios', { saldos: 1 }), 'saldos iniciales');

  var ventas = resumenVentas_(false), sinFecha = ventas.filter(function (v) { return !v.fecha; });
  ver('sin_fecha', sinFecha.length, resumenCuantos_(sinFecha.length, 'factura', 'facturas') + ' sin fecha', sinFecha.length === 1 ? 'No entra en ningún periodo ni se sabe cuántos días lleva.' : 'No entran en ningún periodo ni se sabe cuántos días llevan.', null, ventas.length ? 'fechas de las facturas' : '',
    { facturas: resumenFacturas_(sinFecha, false), total: sinFecha.length });

  var sinCosto = equipos.filter(equiposSinCosto_), vendidos = sinCosto.filter(function (e) { return estadoEquipo_(e.estado) === 'vendido'; }).length;
  ver('sin_costo', sinCosto.length, resumenCuantos_(sinCosto.length, 'equipo', 'equipos') + ' sin costo',
    vendidos ? (vendidos < sinCosto.length ? vendidos + ' ya' : 'Ya') + (vendidos === 1 ? ' se vendió' : ' se vendieron') + ': no se sabe cuánto ganó.' : sinCosto.length === 1 ? 'Al venderlo no se sabrá cuánto ganó.' : 'Al venderlos no se sabrá cuánto ganó.',
    resumenRuta_('inventario', 'productos', { ver: 'sincosto' }), equipos.length && !equipos.some(function (e) { return costoConocido_(e) === null; }) ? 'costos de los equipos' : ''); // los de un pedido sin valor tampoco lo tienen: se arreglan en el pedido

  var enServicio = puestaServicioDeCarga_(equipos);
  ver('servicio', enServicio, resumenCuantos_(enServicio, 'equipo', 'equipos') + ' en servicio técnico desde la carga', enServicio === 1 ? 'Quedó así de forma provisional: diga si ya volvió.' : 'Quedaron así de forma provisional: diga cuáles ya volvieron.', resumenRuta_('inventario', 'servicio', { ver: 'carga' }), '');

  var deben = {};
  cartera.forEach(function (c) { deben[c.tercero_id] = true; }); // quien debe sale en Clientes aunque esté marcado solo como proveedor
  var clientes = filas_('terceros').filter(function (t) { return terceroActivo_(t) && (deben[t.id] || vacio_(t.tipo) || esTipoTercero_(t, 'cliente') || esTipoTercero_(t, 'socio')); });
  var sinWa = clientes.filter(function (t) { return vacio_(t.telefono_whatsapp); }).length;
  ver('sin_whatsapp', sinWa, resumenCuantos_(sinWa, 'cliente', 'clientes') + ' sin WhatsApp', sinWa === 1 ? 'Para enviarle la remisión, los recibos y lo que debe.' : 'Para enviarles la remisión, los recibos y lo que deben.', resumenRuta_('ventas', 'clientes', { completar: 1 }), clientes.length ? 'WhatsApp de los clientes' : '');

  var datos = [['nombre', 'el nombre'], ['documento', 'el NIT'], ['direccion', 'la dirección'], ['telefono', 'el teléfono'], ['logo', 'el logo']].filter(function (x) { return !parametroTexto_('empresa_' + x[0], ''); }).map(function (x) { return x[1]; });
  ver('negocio', datos.length, 'Los datos del negocio', (datos.length === 1 ? 'Falta ' : 'Faltan ') + puestaY_(datos) + (datos.length === 1 ? '. Sale' : '. Salen') + ' en la remisión y los recibos.', resumenRuta_('control', 'empresa'), 'datos del negocio y logo');

  var gastos = puestaGastosPorRevisar_();
  ver('gastos_revisar', gastos, resumenCuantos_(gastos, 'gasto', 'gastos') + ' por revisar', (gastos === 1 ? 'Le' : 'Les') + ' falta la categoría o la fecha.', resumenRuta_('finanzas', 'gastos', { revisar: 1 }), filas_('gastos').length ? 'gastos' : '');

  var prestamos = puestaPrestamos_().filter(function (x) { return x.d.saldo > 0 && x.d.tasa > 0; }), sinInicio = prestamos.filter(function (x) { return !x.d.inicio; });
  ver('prestamo_inicio', sinInicio.length, sinInicio.length > 1 ? 'La fecha de inicio de ' + sinInicio.length + ' préstamos' : 'La fecha de inicio del préstamo' + (sinInicio.length ? ' ' + sinInicio[0].nombre : ''),
    'Con ella se sabe cuánto interés debe cada mes.', resumenRuta_('finanzas', 'plan', sinInicio.length === 1 ? { prestamo: sinInicio[0].id } : {}), prestamos.length ? 'fecha del préstamo' : '');

  var precios = puestaPrecios_(false, usuario), sinPrecio = {};
  (precios || []).forEach(function (p) { if (p.precio === null) sinPrecio[p.producto_id + '|' + p.procedencia] = true; });
  var n = Object.keys(sinPrecio).length;
  if (!precios) ver('sin_precio', 1, 'Un margen quedó mal escrito', 'Mientras no lo corrija, no sale la lista de precios.', resumenRuta_('ventas', 'margenes', { tab: 'general' }));
  else ver('sin_precio', n, resumenCuantos_(n, 'producto', 'productos') + ' sin precio', (n === 1 ? 'Póngale' : 'Póngales') + ' el costo o un precio fijo.', resumenRuta_('ventas', 'lista', { revisar: 1 }), precios.length ? 'precios' : '');

  return { faltan: faltan, listo: listo };
}

/** Los productos de la lista general con su precio. null si un margen está mal escrito en la hoja: así la lista no se puede calcular, pero Inicio y el Resumen abren igual. */
function puestaPrecios_(reparacion, usuario) {
  try { return listaDePrecios_({ incluir_reparacion: reparacion }, usuario).productos; } catch (e) { if (e.apiCode !== 'VALIDATION') throw e; return null; }
}

/** "el NIT, la dirección y el logo" */
function puestaY_(l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]; }

/** Equipos que la carga inicial dejó en servicio técnico y de los que no se ha dicho nada más: ni se enviaron desde la app ni tienen un arreglo (los "Desde la carga" de esa pantalla). */
function puestaServicioDeCarga_(equipos) {
  var l = equipos.filter(function (e) { return estadoEquipo_(e.estado) === 'reparacion'; });
  if (!l.length) return 0;
  var envios = equiposEnvios_(filas_('movimientos_inventario')), arreglos = grupos_('reparaciones', 'equipo_id');
  return l.filter(function (e) { return equiposEnServicio_(envios[String(e.id)], (arreglos[String(e.id)] || []).filter(function (r) { return !bool_(r.anulada); })).dias === null; }).length;
}

function puestaGastosPorRevisar_() {
  var categorias = mapa_('categorias_gasto');
  return filas_('gastos').filter(function (g) { return !bool_(g.anulado) && gastosPorRevisar_(g, categorias[String(g.categoria_id)] || null); }).length;
}

/** Préstamos activos: [{id, nombre, d (lo que da prestamosDatos_)}]. */
function puestaPrestamos_() {
  var vivos = filas_('prestamos').filter(prestamosActivo_), cx = vivos.length ? { pagos: grupos_('pagos_prestamo', 'prestamo_id') } : null;
  return vivos.map(function (p) { return { id: p.id, nombre: String(p.nombre || '').replace(/^pr[eé]stamo\s+/i, ''), d: prestamosDatos_(p, cx) }; }); // "del préstamo PRÉSTAMO DE…" se lee mal
}

// ---------- Alertas ----------

/** Pedidos que ya debían haber llegado o llegan en estos días, interés de los préstamos y gastos por revisar. */
function puestaAlertas_() {
  var gastos = puestaGastosPorRevisar_();
  return puestaAlertasPedidos_().concat(puestaAlertasInteres_(),
    gastos ? [{ nivel: 'amarillo', texto: resumenCuantos_(gastos, 'gasto por revisar: le falta', 'gastos por revisar: les falta') + ' la categoría o la fecha', ruta: resumenRuta_('finanzas', 'gastos', { revisar: 1 }), pendiente: 'gastos_revisar' }] : []);
}

/** Solo los que tienen fecha estimada (pedidos.fecha_estimada) y todavía no han llegado completos. */
function puestaAlertasPedidos_() {
  var hoy = hoyISO_(), hasta = sumarDias_(hoy, PUESTA_DIAS_LLEGA), terceros = mapa_('terceros');
  var l = filas_('pedidos').map(function (p) { return { p: p, llega: soloFecha_(p.fecha_estimada), estado: norm_(p.estado) || 'abierto' }; })
    .filter(function (x) { return x.llega && x.llega <= hasta && (x.estado === 'abierto' || x.estado === 'recibido parcial'); })
    .sort(function (a, b) { return a.llega < b.llega ? -1 : a.llega > b.llega ? 1 : 0; });
  function avisar(lista, nivel, frase, varios) {
    if (lista.length > RESUMEN_UNO_POR_UNO) return [{ nivel: nivel, texto: lista.length + varios, ruta: resumenRuta_('compras', 'pedidos') }];
    return lista.map(function (x) {
      var t = terceros[String(x.p.proveedor_id)];
      return { nivel: nivel, texto: 'El pedido ' + comprasNombrePedido_(x.p) + (t ? ' de ' + t.nombre : '') + ' ' + frase(x.llega) + (x.estado === 'abierto' ? '' : '; ya llegó una parte'), ruta: resumenRuta_('compras', 'pedidos', { p: x.p.id }) };
    });
  }
  return avisar(l.filter(function (x) { return x.llega < hoy; }), 'amarillo', function (f) { return 'debía llegar el ' + fechaTexto_(f); }, ' pedidos ya debían haber llegado')
    .concat(avisar(l.filter(function (x) { return x.llega >= hoy; }), 'info', function (f) { return 'llega ' + (f === hoy ? 'hoy' : 'el ' + fechaTexto_(f)); }, ' pedidos llegan en los próximos ' + PUESTA_DIAS_LLEGA + ' días'));
}

/** Una por préstamo: atrasado (rojo), por pagar porque el mes acaba de cumplirse (amarillo) o el que se cumple en estos días. */
function puestaAlertasInteres_() {
  var hoy = hoyISO_(), out = [];
  puestaPrestamos_().forEach(function (x) {
    var d = x.d, meses = d.inicio ? prestamosCompletos_(d.inicio, hoy) : 0, corte = d.inicio ? prestamosCorte_(d.inicio, meses) : '', debe = prestamosInteres_(d, corte || hoy).neto;
    function avisar(nivel, texto) { out.push({ nivel: nivel, texto: texto, ruta: resumenRuta_('finanzas', 'plan', { prestamo: x.id }) }); }
    if (debe > PRESTAMOS_TOLERANCIA) {
      // solo debe el último mes si en el corte anterior quedó al día (un abono a capital o una tasa nueva cambian lo que vale un mes). Sin fecha de inicio no se sabe desde cuándo lo debe.
      var reciente = !corte || (meses && diasDesde_(corte) <= PUESTA_DIAS_INTERES && prestamosInteres_(d, prestamosCorte_(d.inicio, meses - 1)).neto <= PRESTAMOS_TOLERANCIA);
      avisar(reciente ? 'amarillo' : 'rojo', (reciente ? 'Interés por pagar del préstamo ' : 'Interés atrasado del préstamo ') + x.nombre + ': ' + formatoPesos_(debe) + (reciente && corte ? ', del mes que se cumplió el ' + fechaTexto_(corte) : ''));
      return;
    }
    var proximo = d.inicio && d.saldo > 0 ? prestamosCorte_(d.inicio, meses + 1) : '', valor = proximo && proximo <= sumarDias_(hoy, PUESTA_DIAS_INTERES) ? prestamosInteres_(d, proximo).neto : 0;
    if (valor > PRESTAMOS_TOLERANCIA) avisar('info', 'El ' + fechaTexto_(proximo) + ' se paga el interés del préstamo ' + x.nombre + ': ' + formatoPesos_(valor));
  });
  return out;
}

/** Los clientes en amarillo en un solo renglón. Si es uno, dice quién es y lleva a su cuenta (al asistente, sin el valor, como en las rojas). */
function puestaClientesAmarillo_(cartera, n, esAdmin, ruta) {
  var c = n === 1 ? cartera.filter(function (x) { return x.semaforo === 'amarillo' || (x.semaforo !== 'rojo' && resumenVencida_(x.facturas)); })[0] : null;
  if (!c) return { nivel: 'amarillo', texto: resumenCuantos_(n, 'cliente', 'clientes') + ' en amarillo', ruta: ruta };
  return { nivel: 'amarillo', texto: c.nombre + (esAdmin ? ' debe ' + formatoPesos_(c.saldo) : ' tiene saldo pendiente') + puestaDias_(c), ruta: resumenRuta_('cartera', 'estado', { t: c.tercero_id }) };
}

/** Lo mismo con los equipos en consignación. */
function puestaConsignadosAmarillo_(consig, n, ruta) {
  var c = n === 1 ? consig.filter(function (x) { return x.semaforo === 'amarillo'; })[0] : null;
  if (!c) return { nivel: 'amarillo', texto: resumenCuantos_(n, 'equipo', 'equipos') + ' en consignación en amarillo', ruta: ruta };
  return { nivel: 'amarillo', texto: 'En consignación: ' + c.producto + ' IMEI ' + c.imei + ' con ' + c.tercero + puestaDias_(c), ruta: resumenRuta_('cartera', 'consignacion', { t: c.tercero_id }) };
}

function puestaDias_(c) { return c.dias === null ? '' : ' (' + resumenCuantos_(c.dias, 'día', 'días') + ')'; }

// ---------- Si vende todo lo que hay ----------

/**
 * Lo que hay hoy en inventario (con lo que está en servicio técnico) a los precios de la lista general: {unidades, recibe_cop, costo_cop, gana_cop, fuera}.
 * fuera = equipos sin costo o sin precio: no entran en ninguna de las cifras. Lo consignado tampoco: ya tiene su precio acordado. null si no se pueden calcular los precios.
 */
function puestaSiVende_(usuario) {
  var precios = {}, bodegas = mapa_('bodegas'), r = { unidades: 0, recibe_cop: 0, costo_cop: 0, gana_cop: 0, fuera: 0 };
  var lista = puestaPrecios_(false, usuario), conServicio = puestaPrecios_(true, usuario);
  if (!lista || !conServicio) return null;
  lista.concat(conServicio).forEach(function (p) { var k = p.producto_id + '|' + p.procedencia; precios[k] = precios[k] || p.precio; }); // primero el precio que hoy dice la lista; el de lo que solo está en servicio técnico, después
  filas_('equipos').forEach(function (e) {
    var b = bodegas[String(e.bodega_id)];
    if (!esActivo_(e) || estadoEquipo_(e.estado) === 'consignado' || (b && tipoBodega_(b.tipo) === 'consignacion')) return;
    var precio = precios[e.producto_id + '|' + norm_(e.procedencia)], costo = costoConocido_(e);
    if (!precio || costo === null) { r.fuera++; return; }
    r.unidades++; r.recibe_cop += precio; r.costo_cop += costo;
  });
  r.gana_cop = r.recibe_cop - r.costo_cop;
  return r;
}

// ---------- Fecha estimada de un pedido ----------

/** Cuándo se espera que llegue (opcional), nunca antes del día en que se pidió. */
function puestaLlegada_(v, fecha) {
  var f = fechaDato_(v, 'en que llega', { vacia: true, futura: true });
  if (f && f < fecha) throw err_('VALIDATION', 'La fecha en que llega no puede ser anterior a la del pedido.');
  return f;
}
