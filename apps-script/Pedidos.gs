/**
 * JOTA - Compras: pedidos en USDT o en pesos, flete (y otros costos) y cuentas por pagar.
 * Todo es del administrador, salvo pedidosAbiertos: lo usan los dos roles para recibir equipos y no lleva ningún valor.
 *
 * Cómo queda guardado:
 * - Cada pedido tiene su cuenta por pagar "mercancia"; cada flete, aduana o seguro tiene la suya. Las deudas sueltas no llevan pedido.
 * - pedidos.total_usdt, pedido_lineas.valor_unit_usdt y cuentas_por_pagar.valor / saldo van en la moneda del pedido o de la deuda
 *   (la dice la columna `moneda`; los nombres vienen de la primera versión de la hoja).
 * - cuentas_por_pagar.valor_cop = lo que valía el día en que ocurrió (valor × tasa_registro). No cambia al pagar: contra eso se compara.
 * - Cada pago (pagos_proveedor) guarda su propia tasa y su salida de caja. Con esas filas Costos.gs calcula lo que cuesta cada equipo;
 *   aquí solo se crean, se mueven o se anulan, y se pide recalcular.
 * - Una deuda suelta puede ser un gasto (arriendo, publicidad…): entonces tiene su fila en `gastos` (origen 'por_pagar'), que aquí se mantiene igual a ella.
 *   Lo de un pedido, un flete, unos equipos o un arreglo nunca es gasto: suma al costo.
 * - Lo pagado de más (un pedido que se cerró con menos de lo pagado) se usa en otra deuda del mismo proveedor o vuelve a una cuenta:
 *   son pagos con monto negativo. Si se usó en otra deuda son dos filas amarradas por cruce_id, sin mover plata.
 * - Como solo escribe el administrador no hay avisos que mandar; todo queda en la bitácora.
 */

function accionesPedidos_() {
  return {
    guardarPedido: { fn: accionGuardarPedido_, roles: SOLO_ADMIN },
    listarPedidos: { fn: accionListarPedidos_, roles: SOLO_ADMIN },
    getPedido: { fn: accionGetPedido_, roles: SOLO_ADMIN },
    cerrarPedido: { fn: accionCerrarPedido_, roles: SOLO_ADMIN },
    anularPedido: { fn: accionAnularPedido_, roles: SOLO_ADMIN },
    registrarFlete: { fn: accionRegistrarFlete_, roles: SOLO_ADMIN },
    listarPorPagar: { fn: accionListarPorPagar_, roles: SOLO_ADMIN },
    guardarPorPagar: { fn: accionGuardarPorPagar_, roles: SOLO_ADMIN },
    anularPorPagar: { fn: accionAnularPorPagar_, roles: SOLO_ADMIN },
    pagarProveedor: { fn: accionPagarProveedor_, roles: SOLO_ADMIN },
    anularPagoProveedor: { fn: accionAnularPagoProveedor_, roles: SOLO_ADMIN },
    usarSobrante: { fn: accionUsarSobrante_, roles: SOLO_ADMIN },
    pedidosAbiertos: { fn: accionPedidosAbiertos_, roles: AMBOS },
    vincularEquipos: { fn: accionVincularEquipos_, roles: SOLO_ADMIN },
    desvincularEquipos: { fn: accionDesvincularEquipos_, roles: SOLO_ADMIN }
  };
}

var COMPRAS_MAX_RENGLONES = 80, COMPRAS_MAX_EQUIPOS = 300;

// ---------- Datos y textos ----------

function comprasMoneda_(v, defecto) {
  var m = String(vacio_(v) ? (defecto || '') : v).trim().toUpperCase();
  if (m !== 'USDT' && m !== 'COP') throw err_('VALIDATION', 'Indique si el valor es en USDT o en pesos.');
  return m;
}

function comprasDecimales_(moneda) { return moneda === 'USDT' ? 2 : 0; }

/** '1.720 USDT' o '$350.000', para los mensajes. */
function comprasDinero_(n, moneda) {
  if (moneda !== 'USDT') return formatoPesos_(n);
  var p = String(redondear_(Math.abs(num_(n)), 2)).split('.');
  return (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + (p[1] + '0').slice(0, 2) : '') + ' USDT';
}

function comprasEquipos_(n) { return n + (n === 1 ? ' equipo' : ' equipos'); }

function comprasLlegaron_(n) { return (n === 1 ? 'llegó ' : 'llegaron ') + n; }

function comprasNombrePedido_(p) { return String(p.numero || p.id); }

/** 'Mercancía del pedido P-0001', 'Flete del pedido P-0001', 'Servicio técnico'. */
function comprasNombreDeuda_(c) {
  var t = norm_(c.concepto) === 'mercancia' ? 'Mercancía' : String(c.concepto || 'Deuda');
  var p = vacio_(c.pedido_id) ? null : buscar_('pedidos', 'id', c.pedido_id);
  return t.charAt(0).toUpperCase() + t.slice(1) + (p ? ' del pedido ' + comprasNombrePedido_(p) : '');
}

function comprasMotivo_(v) {
  var m = textoDato_(v, 300);
  if (!m) throw err_('VALIDATION', 'Escriba el motivo.');
  return m;
}

/** '2026-12-20' → '20-dic-2026', como la muestra la app. */
function comprasFechaTxt_(f) {
  var p = (soloFecha_(f) || '').split('-');
  return p.length < 3 ? 'sin fecha' : Number(p[2]) + '-' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(p[1]) - 1] + '-' + p[0];
}

/** Fecha de vencimiento (opcional), nunca antes de la fecha de la deuda. */
function comprasVence_(v, fecha) {
  var vence = fechaDato_(v, 'de vencimiento', { vacia: true, futura: true });
  if (vence && vence < fecha) throw err_('VALIDATION', 'La fecha de vencimiento no puede ser anterior a la fecha de la deuda.');
  return vence;
}

/** Agrega un texto a la nota sin borrar lo que ya decía. */
function comprasSumarNota_(nota, texto) { return [String(nota || '').trim(), texto].filter(function (x) { return x; }).join(' · ').slice(0, 900); }

/** Lista de ids sin repetidos (llega como lista o separada por comas). */
function comprasIds_(v) {
  var vistos = {};
  return (Array.isArray(v) ? v : listaIds_(v)).map(function (x) { return String(x).trim(); }).filter(function (x) {
    if (!x || vistos[x]) return false;
    vistos[x] = true;
    return true;
  });
}

/** Proveedor activo por id. Con `obligatorio` = false acepta que no venga. */
function comprasProveedor_(id, obligatorio) {
  if (vacio_(id) && !obligatorio) return null;
  if (vacio_(id)) throw err_('VALIDATION', 'Elija el proveedor.');
  var t = exigir_('terceros', id, 'el proveedor');
  if (!terceroActivo_(t)) throw err_('VALIDATION', 'El proveedor ' + tercerosInactiva_(t));
  return t;
}

// ---------- Tasas ----------

/** Filas del final de tasas_dia que alcanzan para 120 días: hay una por hora, más el margen por si alguna quedó desordenada. */
var COMPRAS_ULTIMAS_TASAS = 3500;

/** Tasa que había ese día, o hasta 3 días antes si no quedó registro. 0 si no se sabe: la de hoy no sirve para un día viejo. */
function comprasTasaDelDia_(fecha) {
  if (fecha === hoyISO_()) return tasaVigente_().valor;
  var desde = sumarDias_(fecha, -3), mejor = '', valor = 0, viejas = 0;
  desdeElFinal_('tasas_dia', COMPRAS_ULTIMAS_TASAS, function (r) {
    var f = soloFecha_(r.fecha), v = num_(r.tasa_usdt_hoy);
    if (f && f < desde) return ++viejas < 500; // ya se pasó de la fecha: no hace falta leer lo demás
    if (!f || f > fecha || !tasaValida_(v) || String(r.fecha) <= mejor) return true;
    mejor = String(r.fecha);
    valor = v;
    return true;
  });
  return valor;
}

/** Tasa que escribió el administrador o, si la dejó vacía, la de ese día. Si no se sabe, la pide: con la de hoy el costo quedaría mal sin que nadie lo notara. */
function comprasTasa_(dada, fecha) {
  var t = vacio_(dada) ? comprasTasaDelDia_(fecha) : tasaDato_(dada);
  if (!t) throw err_('VALIDATION', 'No quedó guardada la tasa del ' + comprasFechaTxt_(fecha) + ': escriba a cuánto estaba el USDT ese día.');
  return t;
}

/** Tasa escrita para el día de lo que se registra: la suya o, si solo vino en el pago y es del mismo día, la del pago. */
function comprasTasaEscrita_(data, fecha) {
  var p = data.pago || {};
  return data.tasa || (vacio_(p.fecha) || soloFecha_(p.fecha) === fecha ? p.tasa : '') || '';
}

/** Tasa de una deuda que se corrige: la que escriban; si no, la que tenía; si cambió la fecha, la del nuevo día (o la que tenía, si la de ese día no se sabe). */
function comprasTasaCorregida_(dada, fecha, fechaAntes, previa) {
  if (!vacio_(dada) || !previa) return comprasTasa_(dada, fecha);
  return fecha === fechaAntes ? previa : comprasTasaDelDia_(fecha) || previa;
}

/** Lo que necesita la ventana de pago: cuentas con saldo y costo promedio de la wallet, y la tasa de cada uno de los últimos 120 días. */
function comprasDatosPago_() {
  var saldos = saldosCuentas_(), desde = sumarDias_(hoyISO_(), -120), tasas = {}, lecturas = [], viejas = 0;
  desdeElFinal_('tasas_dia', COMPRAS_ULTIMAS_TASAS, function (r) {
    var f = soloFecha_(r.fecha), v = num_(r.tasa_usdt_hoy);
    if (f && f < desde) return ++viejas < 500;
    if (f && tasaValida_(v)) lecturas.push([f, v]);
    return true;
  });
  lecturas.reverse().forEach(function (x) { tasas[x[0]] = x[1]; }); // de cada día, la última
  return {
    tasa: tasaVigente_().valor, tasas: tasas, gmf_4x1000: parametroNum_('gmf_4x1000', 0.004),
    cuentas_pago: filas_('cuentas').filter(function (c) { return vacio_(c.activa) || bool_(c.activa); }).map(function (c) {
      var s = saldos[c.id];
      return {
        cuenta_id: c.id, cuenta: c.nombre, moneda: s.moneda, saldo: s.saldo, desde: s.desde, gmf: bool_(c.gmf),
        costo_usdt_promedio: s.costo_usdt_promedio > 0 ? s.costo_usdt_promedio : null
      };
    })
  };
}

// ---------- Cuentas por pagar: crear, pagar, anular ----------

/** Números de una deuda con sus pagos vivos: {moneda, total, pagado, pendiente}. */
function comprasSaldo_(c) {
  var pagos = {};
  pagos[c.id] = filas_('pagos_proveedor').filter(function (p) { return String(p.cxp_id) === String(c.id); });
  return calcularCxp_(c, { pagosDe: pagos, tasa: 0 });
}

/** Lo pagado de más. x: la deuda en números (calcularCxp_). */
function comprasSobra_(c, x) { return Math.max(redondear_(x.pagado - x.total, comprasDecimales_(monedaCuenta_(c))), 0); }

/** Lo pagado de más que todavía no se ha usado ni han devuelto, deuda por deuda. `deudas`: las que se pueden pagar con eso, de la más vieja a la más nueva. */
function comprasAFavor_(ctx) {
  var todas = filas_('cuentas_por_pagar').filter(function (c) { return !anulado_(c); }).sort(porFecha_), lista = [];
  function dato(c, valor) { return { cxp_id: c.id, deuda: comprasNombreDeuda_(c), pedido_id: c.pedido_id || '', valor: valor }; }
  todas.forEach(function (c) {
    var sobra = comprasSobra_(c, calcularCxp_(c, ctx)), r = sobra && dato(c, sobra);
    if (!r) return;
    r.proveedor_id = c.proveedor_id || '';
    r.proveedor = comprasNombreTercero_(c.proveedor_id, ctx);
    r.moneda = monedaCuenta_(c);
    r.deudas = todas.filter(function (d) { return String(d.proveedor_id) === String(c.proveedor_id) && monedaCuenta_(d) === r.moneda && calcularCxp_(d, ctx).pendiente > 0; })
      .map(function (d) { return dato(d, calcularCxp_(d, ctx).pendiente); });
    lista.push(r);
  });
  return lista;
}

/** Deja al día el saldo y el estado de la deuda (junto con otros cambios). */
function comprasActualizarDeuda_(c, cambios) {
  if (cambios) actualizar_('cuentas_por_pagar', c, cambios);
  var x = comprasSaldo_(c);
  actualizar_('cuentas_por_pagar', c, { saldo: x.pendiente, estado: x.pendiente <= 0 ? 'pagada' : x.pagado > 0 ? 'parcial' : 'pendiente' });
  return x;
}

/** Crea una deuda. d: {fecha, vence?, concepto, proveedor_id?, pedido_id?, equipos_ids? (lista), moneda, valor, tasa?, nota?} */
function comprasNuevaDeuda_(d, usuario) {
  var usdt = d.moneda === 'USDT', tasa = usdt ? comprasTasa_(d.tasa, d.fecha) : '';
  return insertar_('cuentas_por_pagar', {
    id: siguienteId_('CP'), fecha: d.fecha, proveedor_id: d.proveedor_id || '', pedido_id: d.pedido_id || '', valor_cop: usdt ? Math.round(d.valor * tasa) : d.valor,
    saldo: d.valor, vence: d.vence || '', concepto: d.concepto, moneda: d.moneda, valor: d.valor, tasa_registro: tasa, estado: 'pendiente',
    equipos_ids: (d.equipos_ids || []).join(','), nota: d.nota || '', usuario: usuario.email, creado: ahoraISO_()
  });
}

/** Fila de un pago. p: {id?, fecha, cuenta_id?, monto (negativo: sale de lo pagado de más), tasa, monto_cop, nota?, cruce_id?} */
function comprasFilaPago_(c, p, usuario) {
  return insertar_('pagos_proveedor', {
    id: p.id || siguienteId_('PG'), fecha: p.fecha, cxp_id: c.id, proveedor_id: c.proveedor_id, pedido_id: c.pedido_id, cuenta_id: p.cuenta_id || '', moneda: monedaCuenta_(c),
    monto: p.monto, tasa: p.tasa, monto_cop: p.monto_cop, nota: textoDato_(p.nota, 300), usuario: usuario.email, anulado: false, creado: ahoraISO_(), cruce_id: p.cruce_id || ''
  });
}

/**
 * Guarda un pago con su movimiento de caja. p: {cuenta (fila), fecha, monto (en la moneda de la deuda; negativo: el proveedor lo devuelve), tasa, gmf?, nota?}
 * - Deuda en USDT con una cuenta en pesos: se mueven monto × tasa pesos. Con la wallet: los mismos USDT.
 * - Deuda en pesos con la wallet: monto ÷ tasa USDT (2 decimales); la caja guarda la tasa exacta de ese cambio
 *   para que el valor en pesos del movimiento sea igual al del pago.
 */
function comprasMoverPago_(c, p, usuario) {
  var usdt = monedaCuenta_(c) === 'USDT', wallet = monedaCuenta_(p.cuenta) === 'USDT', signo = p.monto < 0 ? -1 : 1, monto = Math.abs(p.monto);
  var cop = usdt ? Math.round(monto * p.tasa) : monto, mueve = !wallet ? cop : usdt ? monto : redondear_(monto / p.tasa, 2);
  if (!(mueve > 0)) throw err_('VALIDATION', 'Ese valor es muy pequeño para moverlo en ' + p.cuenta.nombre + '.');
  var fila = comprasFilaPago_(c, { fecha: p.fecha, cuenta_id: p.cuenta.id, monto: p.monto, tasa: p.tasa, monto_cop: signo * cop, nota: p.nota }, usuario);
  var prov = vacio_(c.proveedor_id) ? null : buscar_('terceros', 'id', c.proveedor_id);
  registrarCaja_({
    fecha: p.fecha, cuenta_id: p.cuenta.id, tipo: 'pago_proveedor', monto: -signo * mueve, tasa: !wallet ? '' : usdt ? p.tasa : cop / mueve, ref_tipo: 'pagos_proveedor', ref_id: fila.id,
    nota: (signo < 0 ? 'Devolución · ' : '') + comprasNombreDeuda_(c) + (prov ? ' · ' + prov.nombre : ''), gmf: p.gmf
  }, usuario);
  comprasActualizarDeuda_(c);
  return fila;
}

/**
 * Registra un pago. pago: {cuenta_id, monto (en la moneda de la deuda), tasa?, fecha?, gmf?, nota?}
 * opts.todo: si no dice cuánto, paga todo lo que falta. opts.fecha y opts.tasa: las de lo que se está registrando, por si el pago no trae las suyas.
 */
function comprasPagar_(c, pago, usuario, opts) {
  opts = opts || {};
  pago = pago || {};
  var nombre = comprasNombreDeuda_(c), moneda = monedaCuenta_(c);
  if (anulado_(c)) throw err_('VALIDATION', 'Esa deuda está anulada: no se le pueden registrar pagos.');
  var x = comprasSaldo_(c);
  if (x.pendiente <= 0) throw err_('VALIDATION', nombre + ' ya está pagada.');
  if (vacio_(pago.cuenta_id)) throw err_('VALIDATION', 'Elija de qué cuenta sale el pago.');
  var cuenta = cuentaActiva_(pago.cuenta_id), fecha = vacio_(pago.fecha) && opts.fecha ? opts.fecha : fechaDato_(pago.fecha, 'del pago');
  var monto = opts.todo && vacio_(pago.monto) ? x.pendiente : montoDato_(pago.monto, 'cuánto paga', { decimales: comprasDecimales_(moneda) });
  if (monto > x.pendiente) throw err_('VALIDATION', 'De ' + nombre + ' solo falta ' + comprasDinero_(x.pendiente, moneda) + ' y está pagando ' + comprasDinero_(monto, moneda) + '.');
  var tasa = moneda === 'USDT' || monedaCuenta_(cuenta) === 'USDT' ? comprasTasa_(vacio_(pago.tasa) && fecha === opts.fecha ? opts.tasa : pago.tasa, fecha) : '';
  var fila = comprasMoverPago_(c, { cuenta: cuenta, fecha: fecha, monto: monto, tasa: tasa, nota: pago.nota, gmf: vacio_(pago.gmf) ? undefined : bool_(pago.gmf) }, usuario);
  registrarBitacora_(usuario.email, 'pagarProveedor', 'pagos_proveedor', fila.id, null,
    { deuda: nombre, cuenta: cuenta.nombre, fecha: fecha, monto: monto, moneda: moneda, tasa: tasa, monto_cop: fila.monto_cop, queda: num_(c.saldo) });
  return fila;
}

/**
 * Anula un pago y su movimiento de caja (con su 4x1000). Si ya está conciliado con el banco, primero pide permiso.
 * Un cruce se anula completo: allá vuelve a sobrar y aquí vuelve a faltar.
 */
function comprasAnularPago_(p, motivo, data, usuario) {
  if (cajaConciliada_('pagos_proveedor', p.id) && !bool_(data.confirmar_conciliado)) {
    var entra = num_(p.monto) < 0;
    pedirConfirmacion_('confirmar_conciliado', (entra ? 'La devolución' : 'El pago') + ' del ' + comprasFechaTxt_(p.fecha) + ' por ' + comprasDinero_(Math.abs(num_(p.monto)), monedaCuenta_(p)) +
      ' ya está en una conciliación del banco. Si se anula, esa conciliación deja de cuadrar. ¿' + (entra ? 'Anularla' : 'Anularlo') + ' de todas formas?');
  }
  var otra = vacio_(p.cruce_id) ? null : buscar_('pagos_proveedor', 'id', p.cruce_id);
  (otra && !bool_(otra.anulado) ? [p, otra] : [p]).forEach(function (x) {
    var c = exigir_('cuentas_por_pagar', x.cxp_id, 'la deuda de ese pago'), antes = { monto: x.monto, moneda: x.moneda, tasa: x.tasa, monto_cop: x.monto_cop, fecha: x.fecha };
    if (num_(x.monto) > 0) comprasSinUsar_(c, x);
    actualizar_('pagos_proveedor', x, { anulado: true, nota: comprasSumarNota_(x.nota, 'Anulado: ' + motivo) });
    anularCaja_('pagos_proveedor', x.id);
    registrarBitacora_(usuario.email, 'anularPagoProveedor', 'pagos_proveedor', x.id, antes, { anulado: true, motivo: motivo });
    comprasActualizarDeuda_(c);
    comprasRecalcular_(c, usuario, 'se anuló un pago de ' + comprasNombreDeuda_(c));
  });
}

/**
 * Si lo pagado de más en esta deuda ya se usó en otra o ya lo devolvieron, los pagos de donde salió no se tocan hasta anular eso: quedaría pagada
 * con menos de cero, o usado a una tasa que ya no es. Con `pago` solo cuentan los usos de después de ese pago; sin él, cualquiera.
 */
function comprasSinUsar_(c, pago) {
  function orden(p) { return Number(String(p.id).replace(/\D/g, '')); }
  var uso = comprasPagosVivos_(c).filter(function (p) { return num_(p.monto) < 0 && (!pago || orden(p) > orden(pago)); })[0];
  if (!uso) return;
  var otra = vacio_(uso.cruce_id) ? null : buscar_('pagos_proveedor', 'id', uso.cruce_id);
  throw err_('VALIDATION', 'Lo que pagó de más en ' + comprasNombreDeuda_(c) + (otra ? ' ya se usó en ' + comprasNombreDeuda_(buscar_('cuentas_por_pagar', 'id', otra.cxp_id)) + '. Primero anule ese cruce.' : ' ya se lo devolvieron. Primero anule esa devolución.'));
}

/** Un cruce une dos deudas del mismo proveedor: mientras exista, ninguna de las dos puede pasar a otro. */
function comprasSinCruce_(c) {
  if (comprasPagosVivos_(c).some(function (p) { return !vacio_(p.cruce_id); })) throw err_('VALIDATION', comprasNombreDeuda_(c) + ' tiene un cruce con otra deuda de ese proveedor: para cambiar el proveedor, primero anúlelo.');
}

function comprasPagosVivos_(c) { return filas_('pagos_proveedor').filter(function (p) { return String(p.cxp_id) === String(c.id) && !bool_(p.anulado); }); }

/** Recalcula el costo de los equipos que carga esta deuda: los del pedido o los que se escogieron. Una deuda suelta no toca costos: si es un gasto, lo deja al día. */
function comprasRecalcular_(c, usuario, motivo, opts) {
  var ids = {}, hay = false;
  listaIds_(c.equipos_ids).forEach(function (id) { ids[id] = true; hay = true; });
  if (hay) recalcularEquipos_(filas_('equipos').filter(function (e) { return ids[e.id] && estadoEquipo_(e.estado) !== 'anulado'; }), usuario, motivo, opts);
  else if (!vacio_(c.pedido_id)) recalcularPedido_(c.pedido_id, usuario, motivo);
  else gastosSeguirDeuda_(c);
}

// ---------- Cómo lo recibe la app ----------

/** Contexto de costos más los nombres (se lee cada pestaña una sola vez). */
function comprasContexto_() {
  var ctx = contextoCostos_();
  ctx.terceros = mapa_('terceros');
  ctx.cuentas = mapa_('cuentas');
  ctx.productos = mapa_('productos');
  return ctx;
}

function comprasNombreTercero_(id, ctx) { return vacio_(id) || !ctx.terceros[id] ? '' : String(ctx.terceros[id].nombre); }

function comprasFormatoPago_(p, moneda, ctx) {
  var cta = ctx.cuentas[p.cuenta_id], wallet = !!cta && monedaCuenta_(cta) === 'USDT', monto = num_(p.monto), tasa = num_(p.tasa), cop = pesos_(p.monto_cop);
  var otra = vacio_(p.cruce_id) ? null : buscar_('pagos_proveedor', 'id', p.cruce_id), deuda = otra ? buscar_('cuentas_por_pagar', 'id', otra.cxp_id) : null;
  return {
    id: p.id, fecha: soloFecha_(p.fecha) || '', cuenta_id: p.cuenta_id || '', cuenta: cta ? cta.nombre : '', monto: monto, tasa: tasa > 0 ? tasa : null, monto_cop: cop,
    moneda_cuenta: !cta ? '' : wallet ? 'USDT' : 'COP', salio: !cta ? null : !wallet ? cop : moneda === 'USDT' ? monto : tasa > 0 ? redondear_(monto / tasa, 2) : null, // lo que salió de esa cuenta
    tipo: deuda ? (monto < 0 ? 'usado' : 'cruce') : monto < 0 ? 'devolucion' : 'pago', cruce: deuda ? { cxp_id: deuda.id, pedido_id: deuda.pedido_id || '', deuda: comprasNombreDeuda_(deuda) } : null,
    nota: p.nota || '', usuario: nombreUsuario_(p.usuario)
  };
}

/** Cuenta por pagar con la forma del contrato (docs/CONTRATO_FASE2.md §4.8), más pagos_anulados, a_favor, por_equipo_cop, equipos_texto, arreglo_equipo_id y gasto. */
function comprasCxp_(c, ctx) {
  var x = calcularCxp_(c, ctx), anulada = anulado_(c), ids = listaIds_(c.equipos_ids), usdt = x.moneda === 'USDT';
  var ped = vacio_(c.pedido_id) ? null : ctx.pedidos[c.pedido_id];
  var costosPed = ped && !ids.length && !anulado_(ped) ? costosPedido_(ped.id, ctx) : null;
  var registro = pesos_(c.valor_cop) || Math.round(x.total * (usdt ? num_(c.tasa_registro) || ctx.tasa : 1));
  var costo = anulada ? 0 : x.cop, equipos = ids.length || (costosPed ? costosPed.unidades : 0);
  var pagos = (ctx.pagosDe[c.id] || []).slice().sort(porFecha_), arreglo = null, gasto = null;
  if (!ped && !ids.length) {
    ctx.arreglos = ctx.arreglos || comprasArreglos_(); arreglo = ctx.arreglos[String(c.id)];
    ctx.gastos = ctx.gastos || gastosDeDeudas_(); gasto = ctx.gastos[String(c.id)];
  }
  function lista(anulados) { return pagos.filter(function (p) { return bool_(p.anulado) === anulados; }).map(function (p) { return comprasFormatoPago_(p, x.moneda, ctx); }); }
  return {
    id: c.id, fecha: soloFecha_(c.fecha) || '', vence: soloFecha_(c.vence) || '', concepto: c.concepto || '', proveedor_id: c.proveedor_id || '', proveedor: comprasNombreTercero_(c.proveedor_id, ctx),
    pedido_id: c.pedido_id || '', pedido_numero: ped ? comprasNombrePedido_(ped) : '', equipos: equipos, equipos_texto: ids.length ? comprasTextoEquipos_(ids, ctx) : '',
    moneda: x.moneda, valor: x.total, pagado: x.pagado, pendiente: anulada ? 0 : x.pendiente, a_favor: anulada ? 0 : comprasSobra_(c, x),
    tasa_registro: usdt ? num_(c.tasa_registro) || null : null, valor_registro_cop: registro, pagado_cop: x.pagado_cop, pendiente_cop: anulada ? 0 : Math.max(costo - x.pagado_cop, 0),
    costo_cop: costo, diferencia_cop: anulada ? 0 : costo - registro, por_equipo_cop: equipos ? Math.round(costo / equipos) : null,
    estado: anulada ? 'anulada' : x.pendiente <= 0 ? 'pagada' : x.pagado > 0 ? 'parcial' : 'pendiente', nota: c.nota || '', usuario: nombreUsuario_(c.usuario),
    pagos: lista(false), pagos_anulados: lista(true), arreglo_equipo_id: arreglo ? arreglo.equipo_id : '',
    gasto: gasto ? { id: gasto.id, categoria_id: String(gasto.categoria_id), categoria: String(gasto.subcategoria) } : null
  };
}

/** '2 IPHONE 17 256GB NEGRO, 1 IPAD AIR…' de una lista de equipos. */
function comprasTextoEquipos_(ids, ctx) {
  ctx.equipos = ctx.equipos || mapa_('equipos');
  var n = {}, orden = [];
  ids.forEach(function (id) {
    var e = ctx.equipos[id], t = e ? nombreProducto_(ctx.productos[e.producto_id]) || 'equipo' : 'equipo';
    if (!n[t]) { n[t] = 0; orden.push(t); }
    n[t]++;
  });
  return orden.map(function (t) { return n[t] + ' ' + t; }).join(', ');
}

function comprasUnaCxp_(c) { return comprasCxp_(c, comprasContexto_()); }

/**
 * Deudas que nacieron de un arreglo (Inventario › Servicio técnico): {id de la deuda: arreglo}. La columna reparaciones.cxp_id la llena ese módulo.
 * Aquí se pagan, pero se corrigen y se anulan en el arreglo: de su valor sale el costo del equipo.
 */
function comprasArreglos_() {
  var m = {};
  filas_('reparaciones').forEach(function (r) { if (!vacio_(r.cxp_id) && !bool_(r.anulada)) m[String(r.cxp_id)] = r; });
  return m;
}

/** Un pedido como lo muestra la lista. Los valores van en la moneda del pedido; costo_cop, en pesos a lo pagado más lo que falta a la tasa de hoy. */
function comprasResumen_(p, ctx) {
  var anulado = anulado_(p), usdt = monedaPedido_(p) === 'USDT', dec = usdt ? 2 : 0;
  var r = {
    id: p.id, numero: comprasNombrePedido_(p), fecha: soloFecha_(p.fecha) || '', proveedor_id: p.proveedor_id || '', proveedor: comprasNombreTercero_(p.proveedor_id, ctx),
    moneda: usdt ? 'USDT' : 'COP', total: 0, pagado: 0, pendiente: 0, unidades: 0, recibidas: 0, estado: norm_(p.estado) || 'abierto', flete_cop: 0, costo_cop: 0, tasa_efectiva: null, estimado: false,
    pendiente_cop: 0, otros_pendiente_cop: 0, productos: '', nota: p.nota || '', fecha_estimada: soloFecha_(p.fecha_estimada) || ''
  };
  var textos = [];
  (ctx.lineasDe[p.id] || []).forEach(function (l) {
    if (bool_(l.anulada)) return;
    r.unidades += num_(l.cantidad);
    r.recibidas += num_(l.recibidos);
    r.total += num_(l.cantidad) * num_(l.valor_unit_usdt);
    textos.push(num_(l.cantidad) + ' ' + nombreProducto_(ctx.productos[l.producto_id]));
  });
  r.productos = textos.join(', ');
  r.total = redondear_(r.total, dec);
  if (anulado) return r;
  var hay = false;
  (ctx.cxpDe[p.id] || []).forEach(function (c) {
    var x = calcularCxp_(c, ctx), falta = Math.max(x.cop - x.pagado_cop, 0);
    if (norm_(c.concepto) !== 'mercancia') { r.otros_pendiente_cop += falta; return; }
    hay = true;
    r.pagado = redondear_(r.pagado + x.pagado, dec);
    r.pendiente = redondear_(r.pendiente + x.pendiente, dec);
    r.pendiente_cop += falta;
  });
  if (!hay) { // pedido de antes de llevar cuentas por pagar: pagado si traía su tasa
    if (num_(p.tasa_pagada) > 0) r.pagado = r.total;
    else { r.pendiente = r.total; r.pendiente_cop = Math.round(r.total * (usdt ? ctx.tasa : 1)); }
  }
  var c = costosPedido_(p.id, ctx);
  r.flete_cop = Math.round(c.adicionales_cop);
  r.costo_cop = c.mercancia_cop + r.flete_cop;
  r.tasa_efectiva = redondear_(c.tasa_efectiva, 2);
  r.estimado = c.estimado;
  return r;
}

/** Respuesta completa de getPedido (y de todo lo que cambia un pedido). */
function comprasPedido_(id) {
  var ctx = comprasContexto_(), p = ctx.pedidos[id], r = comprasResumen_(p, ctx), anulado = anulado_(p);
  var lineas = ctx.lineasDe[p.id] || [], deLinea = {}, c = anulado ? null : costosPedido_(p.id, ctx);
  r.lineas = lineas.map(function (l) {
    var prod = ctx.productos[l.producto_id];
    deLinea[l.id] = true;
    return {
      id: l.id, producto_id: l.producto_id, producto: nombreProducto_(prod), categoria: categoriaProducto_(prod), modelo: prod ? String(prod.modelo || '') : '', capacidad: prod ? String(prod.capacidad || '') : '',
      color: prod ? String(prod.color || '') : '', cantidad: num_(l.cantidad), recibidos: num_(l.recibidos), valor_unit: num_(l.valor_unit_usdt),
      subtotal: redondear_(num_(l.cantidad) * num_(l.valor_unit_usdt), comprasDecimales_(r.moneda)), anulada: bool_(l.anulada),
      costo_equipo_cop: c ? Math.round(num_(l.valor_unit_usdt) * c.tasa_efectiva) + Math.round(c.flete_por_equipo) : null // lo que cuesta cada uno con su flete, igual que en costoCalculado_
    };
  });
  r.cuentas = filas_('cuentas_por_pagar').filter(function (c) { return String(c.pedido_id) === String(p.id) && !listaIds_(c.equipos_ids).length && (anulado || !anulado_(c)); })
    .map(function (c) { return comprasCxp_(c, ctx); })
    .sort(function (a, b) { return (norm_(b.concepto) === 'mercancia') - (norm_(a.concepto) === 'mercancia') || (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0); });
  r.costos = {
    mercancia_cop: c ? c.mercancia_cop : 0, adicionales_cop: c ? Math.round(c.adicionales_cop) : 0, flete_por_equipo: c ? Math.round(c.flete_por_equipo) : 0,
    tasa_efectiva: c ? redondear_(c.tasa_efectiva, 2) : null, estimado: !!c && c.estimado
  };
  r.equipos = filas_('equipos').filter(function (e) { return deLinea[e.pedido_linea_id] && estadoEquipo_(e.estado) !== 'anulado'; }).map(function (e) {
    return {
      id: e.id, imei: String(e.imei), producto: nombreProducto_(ctx.productos[e.producto_id]), estado: estadoEquipo_(e.estado), costo_total: pesos_(e.costo_total),
      linea_id: e.pedido_linea_id, fecha_ingreso: soloFecha_(e.fecha_ingreso) || '', costo_estimado: bool_(e.costo_estimado)
    };
  });
  var pago = comprasDatosPago_();
  Object.keys(pago).forEach(function (k) { r[k] = pago[k]; });
  r.a_favor = comprasAFavor_(ctx);
  return r;
}

// ---------- Pedidos ----------

/** Número del pedido: el que escriban (sin repetir) o el siguiente P-0001. Un número automático nunca se reutiliza. */
function comprasNumero_(numero, pedidoId) {
  var n = textoDato_(numero, 30), filas = filas_('pedidos');
  if (n) {
    if (filas.some(function (p) { return norm_(p.numero) === norm_(n) && !anulado_(p) && String(p.id) !== String(pedidoId || ''); })) throw err_('CONFLICT', 'Ya hay un pedido con el número ' + n + '. Escriba otro o déjelo vacío.');
    return n;
  }
  var mayor = 0;
  filas.forEach(function (p) { var m = String(p.numero).match(/^P-(\d+)$/i); if (m) mayor = Math.max(mayor, Number(m[1])); });
  return 'P-' + numeroConCeros_(mayor + 1);
}

/** '256' o '256 gb' → '256GB'; '46 mm' → '46MM'. Para no crear dos productos iguales por un espacio. */
function comprasCapacidad_(v) {
  var s = textoDato_(v, 40).toUpperCase().replace(/(\d)\s+(GB|TB|MM)\b/g, '$1$2');
  return /^\d{2,4}$/.test(s) && Number(s) >= 64 ? s + 'GB' : s;
}

/** Producto de un renglón: el elegido de la lista o uno nuevo (si ya existe con ese modelo, capacidad y color, se usa ese). */
function comprasProducto_(l, renglon, usuario) {
  if (!vacio_(l.producto_id)) return exigir_('productos', l.producto_id, 'el producto');
  var modelo = textoDato_(l.modelo, 80).toUpperCase(), categoria = textoDato_(l.categoria, 40);
  if (!modelo) throw err_('VALIDATION', 'Renglón ' + renglon + ': elija el producto o escriba el modelo.');
  var habia = filas_('productos').length;
  var p = productoParaTexto_(modelo, comprasCapacidad_(l.capacidad), textoDato_(l.color, 40).toUpperCase(), usuario);
  if (categoria && filas_('productos').length > habia) actualizar_('productos', p, { categoria: categoria });
  return p;
}

/**
 * Revisa los renglones que manda la app contra los que ya tiene el pedido (`actuales`, vivos).
 * Devuelve {lista:[{fila (null si es nuevo), producto, cantidad, valor}], quitar:[filas], total}.
 */
function comprasRenglones_(lineas, moneda, actuales, usuario) {
  if (!Array.isArray(lineas) || !lineas.length) throw err_('VALIDATION', 'Agregue al menos un producto al pedido.');
  if (lineas.length > COMPRAS_MAX_RENGLONES) throw err_('VALIDATION', 'Máximo ' + COMPRAS_MAX_RENGLONES + ' renglones por pedido.');
  var productos = mapa_('productos'), porId = {}, usados = {}, total = 0;
  actuales.forEach(function (l) { porId[l.id] = l; });
  var lista = lineas.map(function (l, i) {
    l = l || {};
    var fila = null;
    if (!vacio_(l.id)) {
      fila = porId[l.id];
      if (!fila || usados[l.id]) throw err_('VALIDATION', 'El renglón ' + (i + 1) + ' no es de este pedido. Vuelva a abrirlo e intente de nuevo.');
      usados[l.id] = true;
    }
    var prod = fila && vacio_(l.producto_id) && vacio_(l.modelo) ? productos[fila.producto_id] : comprasProducto_(l, i + 1, usuario);
    var nombre = nombreProducto_(prod), llegaron = fila ? num_(fila.recibidos) : 0;
    if (llegaron && String(prod.id) !== String(fila.producto_id)) throw err_('VALIDATION', 'De ' + nombreProducto_(productos[fila.producto_id]) + ' ya ' + comprasLlegaron_(llegaron) + ': no se puede cambiar por otro producto. Agregue ' + nombre + ' en un renglón nuevo.');
    var cantidad = num_(l.cantidad);
    if (!(cantidad >= 1) || cantidad > 5000 || cantidad !== Math.floor(cantidad)) throw err_('VALIDATION', 'Escriba cuántos ' + nombre + ' pidió (un número entero).');
    if (cantidad < llegaron) throw err_('VALIDATION', 'De ' + nombre + ' ya ' + comprasLlegaron_(llegaron) + ': la cantidad no puede ser menor.');
    var valor = montoDato_(l.valor_unit, 'el valor de cada ' + nombre, { decimales: comprasDecimales_(moneda) });
    total += cantidad * valor;
    return { fila: fila, producto: prod, cantidad: cantidad, valor: valor };
  });
  var quitar = actuales.filter(function (l) { return !usados[l.id]; });
  quitar.forEach(function (l) {
    if (num_(l.recibidos) > 0) throw err_('VALIDATION', 'De ' + nombreProducto_(productos[l.producto_id]) + ' ya ' + comprasLlegaron_(num_(l.recibidos)) + ': ese renglón no se puede quitar.');
  });
  return { lista: lista, quitar: quitar, total: redondear_(total, comprasDecimales_(moneda)) };
}

function comprasLineasVivas_(pedidoId) { return filas_('pedido_lineas').filter(function (l) { return String(l.pedido_id) === String(pedidoId) && !bool_(l.anulada); }); }

function comprasTotalLineas_(lineas, moneda) {
  return redondear_(lineas.reduce(function (s, l) { return s + num_(l.cantidad) * num_(l.valor_unit_usdt); }, 0), comprasDecimales_(moneda));
}

/** Cuánto se pidió, cuánto llegó y el estado que le toca. Un pedido cerrado sigue cerrado mientras no le falte nada. */
function comprasAvance_(lineas, estadoActual) {
  var pedidas = 0, recibidas = 0, faltan = 0;
  lineas.forEach(function (l) { pedidas += num_(l.cantidad); recibidas += num_(l.recibidos); faltan += Math.max(num_(l.cantidad) - num_(l.recibidos), 0); });
  var estado = !faltan && norm_(estadoActual) === 'cerrado' ? 'cerrado' : !recibidas ? 'abierto' : faltan ? 'recibido parcial' : 'recibido';
  return { pedidas: pedidas, recibidas: recibidas, faltan: faltan, estado: estado };
}

/** La cuenta por pagar de la mercancía del pedido (viva), o null. */
function comprasDeudaDe_(pedidoId) {
  return filas_('cuentas_por_pagar').filter(function (c) { return String(c.pedido_id) === String(pedidoId) && norm_(c.concepto) === 'mercancia' && !anulado_(c); })[0] || null;
}

/** Foto corta del pedido para la bitácora. */
function comprasFoto_(p) {
  var productos = mapa_('productos'), moneda = monedaPedido_(p), prov = buscar_('terceros', 'id', p.proveedor_id);
  return {
    numero: p.numero, fecha: p.fecha, proveedor: prov ? prov.nombre : '', moneda: moneda, total: num_(p.total_usdt), estado: p.estado, nota: p.nota, fecha_estimada: p.fecha_estimada || '',
    renglones: comprasLineasVivas_(p.id).map(function (l) { return num_(l.cantidad) + ' × ' + nombreProducto_(productos[l.producto_id]) + ' a ' + comprasDinero_(num_(l.valor_unit_usdt), moneda); }).join('; ')
  };
}

/** Si al bajar el total queda pagado de más, avisa antes de guardar (no vuelve a preguntar por lo que ya estaba así). */
function comprasRevisarExceso_(deuda, total, data, nombre) {
  if (!deuda || bool_(data.confirmar_exceso)) return;
  var x = comprasSaldo_(deuda);
  if (x.pagado > total && total < x.total) {
    pedirConfirmacion_('confirmar_exceso', nombre + ' queda en ' + comprasDinero_(total, x.moneda) + ' y ya pagó ' + comprasDinero_(x.pagado, x.moneda) + ': quedan ' + comprasDinero_(x.pagado - total, x.moneda) + ' pagados de más. ¿Guardar así?');
  }
}

/**
 * guardarPedido {id?, numero?, fecha?, fecha_estimada? (cuándo llega), proveedor_id, moneda, tasa? (la del día del pedido), nota?, lineas:[…], pago?, flete?}
 * Al editar (con id) solo cambia las llaves que vengan; `lineas`, si viene, es la lista completa: lo que falte se quita.
 */
function accionGuardarPedido_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var ped = vacio_(data.id) ? null : exigir_('pedidos', data.id, 'el pedido'), nuevo = !ped;
    if (ped && anulado_(ped)) throw err_('VALIDATION', 'El pedido ' + comprasNombrePedido_(ped) + ' está anulado. Haga uno nuevo.');
    if (ped && (data.pago || data.flete)) throw err_('VALIDATION', 'El pedido ya existe: registre el pago o el flete desde el pedido, con los botones Pagar y Agregar flete.');
    var antes = ped ? comprasFoto_(ped) : null, monedaAntes = ped ? monedaPedido_(ped) : '', fechaAntes = ped ? soloFecha_(ped.fecha) || '' : '';
    var fecha = ped && data.fecha === undefined ? fechaAntes || hoyISO_() : fechaDato_(data.fecha, 'del pedido');
    var moneda = ped && vacio_(data.moneda) ? monedaAntes : comprasMoneda_(data.moneda, 'USDT');
    var mismoProveedor = ped && (data.proveedor_id === undefined || String(data.proveedor_id) === String(ped.proveedor_id));
    var proveedorId = mismoProveedor ? ped.proveedor_id : comprasProveedor_(data.proveedor_id, true).id;
    var numero = ped && vacio_(data.numero) ? ped.numero || comprasNumero_('') : comprasNumero_(data.numero, ped && ped.id);
    var deuda = ped ? comprasDeudaDe_(ped.id) : null, actuales = ped ? comprasLineasVivas_(ped.id) : [];
    if (ped && moneda !== monedaAntes) {
      if (deuda && comprasPagosVivos_(deuda).length) throw err_('VALIDATION', 'El pedido ' + numero + ' ya tiene pagos en ' + (monedaAntes === 'USDT' ? 'USDT' : 'pesos') + ': para cambiar la moneda, primero anúlelos.');
      if (data.lineas === undefined) throw err_('VALIDATION', 'Al cambiar la moneda escriba de nuevo el valor de cada producto.');
    }
    var r = ped && data.lineas === undefined ? null : comprasRenglones_(data.lineas, moneda, actuales, usuario);
    var total = r ? r.total : comprasTotalLineas_(actuales, moneda);
    if (deuda && !mismoProveedor) comprasSinCruce_(deuda);
    comprasRevisarExceso_(deuda, total, data, 'El pedido ' + numero);

    var datos = { fecha: fecha, proveedor_id: proveedorId, total_usdt: total, nota: ped && data.nota === undefined ? ped.nota : textoDato_(data.nota, 500), numero: numero, moneda: moneda };
    datos.fecha_estimada = ped && data.fecha_estimada === undefined ? ped.fecha_estimada || '' : puestaLlegada_(data.fecha_estimada, fecha);
    if (nuevo) {
      datos.id = siguienteId_('PE'); datos.estado = 'abierto'; datos.usuario = usuario.email; datos.creado = ahoraISO_();
      ped = insertar_('pedidos', datos);
    }
    if (r) {
      var ids = siguientesIds_('LP', r.lista.filter(function (x) { return !x.fila; }).length);
      r.lista.forEach(function (x) {
        if (x.fila) actualizar_('pedido_lineas', x.fila, { producto_id: x.producto.id, cantidad: x.cantidad, valor_unit_usdt: x.valor });
        else insertar_('pedido_lineas', { id: ids.shift(), pedido_id: ped.id, producto_id: x.producto.id, cantidad: x.cantidad, valor_unit_usdt: x.valor, recibidos: 0, anulada: false });
      });
      r.quitar.forEach(function (l) { actualizar_('pedido_lineas', l, { anulada: true }); });
    }
    var avance = comprasAvance_(comprasLineasVivas_(ped.id), ped.estado);
    if (!nuevo) { datos.estado = avance.estado; actualizar_('pedidos', ped, datos); }

    // Su deuda: valor en la moneda del pedido y lo que valía ese día.
    var tasa = comprasTasaEscrita_(data, fecha);
    if (!deuda && (nuevo || !(num_(ped.tasa_pagada) > 0))) { // uno de antes de llevar cuentas por pagar, con su tasa, ya está pagado: no se le crea deuda
      deuda = comprasNuevaDeuda_({ fecha: fecha, concepto: 'mercancia', proveedor_id: proveedorId, pedido_id: ped.id, moneda: moneda, valor: total, tasa: tasa }, usuario);
    } else if (deuda) {
      var usdt = moneda === 'USDT', previa = monedaAntes === 'USDT' ? num_(deuda.tasa_registro) : 0;
      var reg = usdt ? comprasTasaCorregida_(tasa, fecha, fechaAntes, previa) : '';
      comprasActualizarDeuda_(deuda, { fecha: fecha, proveedor_id: proveedorId, moneda: moneda, valor: total, tasa_registro: reg, valor_cop: usdt ? Math.round(total * reg) : total });
    }
    if (!nuevo && !mismoProveedor) {
      if (deuda) comprasPagosVivos_(deuda).forEach(function (p) { actualizar_('pagos_proveedor', p, { proveedor_id: proveedorId }); });
      equiposDePedido_(ped.id).forEach(function (e) { actualizar_('equipos', e, { proveedor_id: proveedorId }); });
    }
    registrarBitacora_(usuario.email, 'guardarPedido', 'pedidos', ped.id, antes, comprasFoto_(ped));

    if (data.flete) {
      var f = data.flete, monedaF = comprasMoneda_(f.moneda, 'USDT');
      var provF = comprasProveedor_(f.proveedor_id, false);
      var deudaF = comprasNuevaDeuda_({
        fecha: fecha, concepto: 'flete', proveedor_id: provF ? provF.id : '', pedido_id: ped.id, moneda: monedaF, tasa: tasa,
        valor: montoDato_(f.valor, 'el valor del flete', { decimales: comprasDecimales_(monedaF) })
      }, usuario);
      registrarBitacora_(usuario.email, 'registrarFlete', 'cuentas_por_pagar', deudaF.id, null, { pedido: numero, valor: deudaF.valor, moneda: monedaF, fecha: fecha });
      if (f.pago) comprasPagar_(deudaF, f.pago, usuario, { todo: true, fecha: fecha, tasa: tasa });
    }
    if (data.pago) comprasPagar_(deuda, data.pago, usuario, { fecha: fecha, tasa: tasa });
    if (avance.recibidas) recalcularPedido_(ped.id, usuario, 'cambio en el pedido ' + numero);
    return comprasPedido_(ped.id);
  });
}

/** listarPedidos {estado?, desde?, hasta?, texto?}. Sin estado: todos menos los anulados. estado 'todos' los incluye; 'por_llegar', los que tienen algo pendiente. */
function accionListarPedidos_(data) {
  data = data || {};
  var estado = norm_(data.estado), desde = soloFecha_(data.desde), hasta = soloFecha_(data.hasta), texto = norm_(data.texto), ctx = comprasContexto_();
  return filas_('pedidos').filter(function (p) {
    var e = norm_(p.estado) || 'abierto', f = soloFecha_(p.fecha) || '';
    if (estado === 'por_llegar' ? e !== 'abierto' && e !== 'recibido parcial' : estado && estado !== 'todos' ? e !== estado : !estado && anulado_(p)) return false;
    return (!desde || f >= desde) && (!hasta || f <= hasta);
  }).map(function (p) { return comprasResumen_(p, ctx); }).filter(function (r) {
    return !texto || norm_([r.numero, r.proveedor, r.productos, r.nota].join(' ')).indexOf(texto) !== -1;
  }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(a.id) < String(b.id) ? 1 : -1; });
}

/** getPedido {id, candidatos?}. Con candidatos: true agrega los equipos sin pedido (vendidos o no), para vincular los que entraron antes. */
function accionGetPedido_(data) {
  var r = comprasPedido_(exigir_('pedidos', data && data.id, 'el pedido').id);
  if (!bool_(data.candidatos)) return r;
  var productos = mapa_('productos'), bodegas = mapa_('bodegas');
  r.candidatos = filas_('equipos').filter(function (e) { return vacio_(e.pedido_linea_id) && estadoEquipo_(e.estado) !== 'anulado'; }).map(function (e) { return formatoEquipo_(e, productos, bodegas, 'admin'); });
  return r;
}

/** cerrarPedido {id, motivo?, confirmar_cierre?}: lo que no llegó sale del pedido y de la deuda. El flete se reparte entre los que sí llegaron. */
function accionCerrarPedido_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var ped = exigir_('pedidos', data.id, 'el pedido'), numero = comprasNombrePedido_(ped);
    if (anulado_(ped)) throw err_('VALIDATION', 'El pedido ' + numero + ' está anulado.');
    var lineas = comprasLineasVivas_(ped.id), avance = comprasAvance_(lineas, ped.estado), moneda = monedaPedido_(ped), productos = mapa_('productos');
    if (!avance.recibidas) throw err_('VALIDATION', 'Del pedido ' + numero + ' no ha llegado nada. Si ya no va a llegar, anúlelo.');
    if (!avance.faltan) throw err_('VALIDATION', 'Del pedido ' + numero + ' ya llegó todo: no hay nada que cerrar.');
    var faltantes = lineas.filter(function (l) { return num_(l.cantidad) > num_(l.recibidos); }).map(function (l) { return (num_(l.cantidad) - num_(l.recibidos)) + ' ' + nombreProducto_(productos[l.producto_id]); }).join(', ');
    var antes = comprasFoto_(ped), deuda = comprasDeudaDe_(ped.id);
    var total = redondear_(lineas.reduce(function (s, l) { return s + num_(l.recibidos) * num_(l.valor_unit_usdt); }, 0), comprasDecimales_(moneda));
    if (!bool_(data.confirmar_cierre)) {
      var pagado = deuda ? comprasSaldo_(deuda).pagado : 0;
      pedirConfirmacion_('confirmar_cierre', 'Del pedido ' + numero + ' no llegó: ' + faltantes + '. Eso sale del pedido, que baja de ' + comprasDinero_(num_(ped.total_usdt), moneda) + ' a ' + comprasDinero_(total, moneda) + '.' +
        (pagado > total ? ' Como ya pagó ' + comprasDinero_(pagado, moneda) + ', quedan ' + comprasDinero_(pagado - total, moneda) + ' pagados de más.' : '') + ' ¿Cerrarlo así?');
    }
    lineas.forEach(function (l) {
      if (!num_(l.recibidos)) actualizar_('pedido_lineas', l, { anulada: true });
      else if (num_(l.cantidad) > num_(l.recibidos)) actualizar_('pedido_lineas', l, { cantidad: num_(l.recibidos) });
    });
    var motivo = textoDato_(data.motivo, 300);
    actualizar_('pedidos', ped, { estado: 'cerrado', total_usdt: total, nota: comprasSumarNota_(ped.nota, 'Cerrado el ' + comprasFechaTxt_(hoyISO_()) + '. No llegó: ' + faltantes + (motivo ? ' (' + motivo + ')' : '')) });
    if (deuda) comprasActualizarDeuda_(deuda, { valor: total, valor_cop: moneda === 'USDT' ? Math.round(total * (num_(deuda.tasa_registro) || tasaVigente_().valor)) : total });
    registrarBitacora_(usuario.email, 'cerrarPedido', 'pedidos', ped.id, antes, comprasFoto_(ped));
    recalcularPedido_(ped.id, usuario, 'cierre del pedido ' + numero);
    return comprasPedido_(ped.id);
  });
}

/** anularPedido {id, motivo, anular_pagos?, confirmar_conciliado?}: solo si no ha llegado nada. Anula también su flete y, con permiso, los pagos. */
function accionAnularPedido_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var ped = exigir_('pedidos', data.id, 'el pedido'), numero = comprasNombrePedido_(ped);
    if (anulado_(ped)) throw err_('VALIDATION', 'El pedido ' + numero + ' ya estaba anulado.');
    var motivo = comprasMotivo_(data.motivo);
    var llegaron = Math.max(comprasAvance_(comprasLineasVivas_(ped.id), ped.estado).recibidas, equiposDePedido_(ped.id).length);
    if (llegaron) throw err_('VALIDATION', 'Del pedido ' + numero + ' ya ' + comprasLlegaron_(llegaron) + (llegaron === 1 ? ' equipo' : ' equipos') + ': no se puede anular. Si no va a llegar lo demás, ciérrelo con lo que llegó.');
    var deudas = filas_('cuentas_por_pagar').filter(function (c) { return String(c.pedido_id) === String(ped.id) && !anulado_(c); }), pagos = [];
    deudas.forEach(function (c) { comprasSinUsar_(c); pagos = pagos.concat(comprasPagosVivos_(c)); });
    if (pagos.length && !bool_(data.anular_pagos)) {
      var suma = pagos.reduce(function (s, p) { return s + num_(p.monto_cop); }, 0), cruces = pagos.some(function (p) { return !vacio_(p.cruce_id); });
      pedirConfirmacion_('anular_pagos', 'El pedido ' + numero + ' tiene ' + (pagos.length === 1 ? '1 pago' : pagos.length + ' pagos') + ' por ' + formatoPesos_(suma) + '. Si lo anula, ' + (pagos.length === 1 ? 'ese pago se anula' : 'esos pagos se anulan') + ' y la plata vuelve a aparecer en la cuenta ' + (cruces ? 'o en el pedido ' : '') + 'de donde salió. ¿Anular todo?');
    }
    var antes = comprasFoto_(ped);
    pagos.forEach(function (p) { comprasAnularPago_(p, 'pedido anulado: ' + motivo, data, usuario); });
    deudas.forEach(function (c) { actualizar_('cuentas_por_pagar', c, { estado: 'anulada', saldo: 0, nota: comprasSumarNota_(c.nota, 'Anulada: ' + motivo) }); });
    actualizar_('pedidos', ped, { estado: 'anulado', nota: comprasSumarNota_(ped.nota, 'Anulado: ' + motivo) });
    registrarBitacora_(usuario.email, 'anularPedido', 'pedidos', ped.id, antes, { estado: 'anulado', motivo: motivo, pagos_anulados: pagos.length });
    return { ok: true };
  });
}

// ---------- Flete y otros costos ----------

/** Concepto de un costo o deuda. "mercancia" queda reservado para la deuda que crea el pedido. */
function comprasConcepto_(v, defecto) {
  var t = textoDato_(v, 60) || defecto || '';
  if (!t) throw err_('VALIDATION', 'Escriba qué se debe (el concepto).');
  return norm_(t) === 'flete' ? 'flete' : t;
}

/**
 * Un equipo sin pedido puede traer un flete puesto a mano. Desde su primer flete registrado, el flete se calcula con las cuentas
 * por pagar y ese valor se perdería: se pasa a su costo de compra (el costo total no cambia) y lo nuevo se suma encima.
 */
function comprasConservarFlete_(equipos) {
  var ctx = contextoCostos_();
  equipos.forEach(function (e) {
    var aMano = pesos_(e.flete_asignado);
    if (!vacio_(e.pedido_linea_id) || ctx.cxpEquipo[e.id] || aMano <= 0) return;
    if (!num_(e.costo_cop)) throw err_('VALIDATION', 'El equipo ' + e.imei + ' ya tiene un flete puesto a mano pero no tiene costo de compra. Primero póngale el costo en la ficha del equipo.');
    actualizar_('equipos', e, { costo_cop: pesos_(e.costo_cop) + aMano, flete_asignado: '' });
  });
}

/** registrarFlete {pedido_id? | equipos_ids?, concepto?, fecha?, valor, moneda, tasa? (la de ese día), proveedor_id?, nota?, pago?} → cuenta por pagar. */
function accionRegistrarFlete_(data, usuario) {
  data = data || {};
  var ids = comprasIds_(data.equipos_ids), alPedido = !vacio_(data.pedido_id);
  if (alPedido && ids.length) throw err_('VALIDATION', 'Elija un pedido o unos equipos, no los dos.');
  if (!alPedido && !ids.length) throw err_('VALIDATION', 'Elija el pedido o los equipos a los que les toca este costo.');
  if (ids.length > COMPRAS_MAX_EQUIPOS) throw err_('VALIDATION', 'Máximo ' + COMPRAS_MAX_EQUIPOS + ' equipos por flete.');
  var concepto = comprasConcepto_(data.concepto, 'flete'), moneda = comprasMoneda_(data.moneda, 'USDT');
  if (norm_(concepto) === 'mercancia') throw err_('VALIDATION', 'El valor de la mercancía se cambia editando el pedido.');
  var valor = montoDato_(data.valor, 'el valor', { decimales: comprasDecimales_(moneda) }), fecha = fechaDato_(data.fecha);
  return conLock_(function () {
    var ped = null, equipos = [];
    if (alPedido) {
      ped = exigir_('pedidos', data.pedido_id, 'el pedido');
      if (anulado_(ped)) throw err_('VALIDATION', 'El pedido ' + comprasNombrePedido_(ped) + ' está anulado.');
    } else {
      var mapa = mapa_('equipos');
      equipos = ids.map(function (id) { return mapa[id]; }).filter(function (e) { return e && estadoEquipo_(e.estado) !== 'anulado'; });
      if (equipos.length !== ids.length) throw err_('VALIDATION', 'Alguno de los equipos ya no está en el inventario. Actualice la lista y elíjalos de nuevo.');
      comprasConservarFlete_(equipos);
    }
    var prov = comprasProveedor_(data.proveedor_id, false);
    var c = comprasNuevaDeuda_({
      fecha: fecha, vence: comprasVence_(data.vence, fecha), concepto: concepto, proveedor_id: prov ? prov.id : '', pedido_id: ped ? ped.id : '', equipos_ids: ids,
      moneda: moneda, valor: valor, tasa: comprasTasaEscrita_(data, fecha), nota: textoDato_(data.nota, 300)
    }, usuario);
    registrarBitacora_(usuario.email, 'registrarFlete', 'cuentas_por_pagar', c.id, null,
      { concepto: concepto, pedido: ped ? comprasNombrePedido_(ped) : '', equipos: ids.length || '', proveedor: prov ? prov.nombre : '', valor: valor, moneda: moneda, tasa: c.tasa_registro, fecha: fecha });
    if (data.pago) comprasPagar_(c, data.pago, usuario, { todo: true, fecha: fecha, tasa: data.tasa });
    comprasRecalcular_(c, usuario, comprasNombreDeuda_(c));
    return comprasUnaCxp_(c);
  });
}

// ---------- Cuentas por pagar ----------

/** listarPorPagar {estado?:'pendiente' (por defecto)|'pagada'|'todas' (incluye anuladas), proveedor_id?}. Los totales solo suman lo que se debe. */
function accionListarPorPagar_(data) {
  data = data || {};
  var estado = norm_(data.estado) || 'pendiente', prov = vacio_(data.proveedor_id) ? '' : String(data.proveedor_id), ctx = comprasContexto_();
  var r = { cuentas: [], pendiente_usdt: 0, pendiente_cop: 0, total_cop: 0 };
  filas_('cuentas_por_pagar').forEach(function (c) {
    if (prov && String(c.proveedor_id) !== prov) return;
    var anulada = anulado_(c);
    if (anulada && estado !== 'todas') return;
    var x = comprasCxp_(c, ctx), debe = x.estado === 'pendiente' || x.estado === 'parcial';
    if (debe) {
      if (x.moneda === 'USDT') r.pendiente_usdt = redondear_(r.pendiente_usdt + x.pendiente, 2); else r.pendiente_cop += x.pendiente;
      r.total_cop += x.pendiente_cop;
    }
    if (estado === 'todas' || (estado === 'pagada' ? x.estado === 'pagada' : debe)) r.cuentas.push(x);
  });
  r.cuentas.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : String(a.id) < String(b.id) ? -1 : 1; });
  var pago = comprasDatosPago_();
  Object.keys(pago).forEach(function (k) { r[k] = pago[k]; });
  r.a_favor = comprasAFavor_(ctx);
  return r;
}

/** La deuda de un arreglo vale lo mismo que el arreglo y suma al costo del equipo: se corrige allá, donde cambian las dos cosas. */
function comprasNoEsArreglo_(c) {
  var r = comprasArreglos_()[String(c.id)];
  if (!r) return;
  var eq = buscar_('equipos', 'id', r.equipo_id);
  throw err_('VALIDATION', 'Esta deuda es del arreglo' + (eq ? ' del equipo ' + (eq.imei || eq.serie) : ' de un equipo') + ': para cambiarla o quitarla, corrija el arreglo en la ficha del equipo.');
}

/**
 * La categoría de gasto con la que queda una deuda (fila de categorias_gasto), o null si no es un gasto. Sin `es_gasto` queda como estaba; una nueva no lo es.
 * c y suyo: la deuda que se corrige y el gasto que ya tiene (null si no hay). d: {fecha, concepto, moneda, valor}, como van a quedar.
 */
function comprasCategoriaGasto_(data, c, suyo, d) {
  if (data.es_gasto === undefined ? !suyo : !bool_(data.es_gasto)) return null;
  if (c && (!vacio_(c.pedido_id) || listaIds_(c.equipos_ids).length)) throw err_('VALIDATION', 'Esta deuda suma al costo de los equipos: no se puede marcar como gasto.');
  if (c && !suyo) comprasNoEsArreglo_(c);
  var cat = gastosCategoriaDato_(suyo && data.categoria_id === undefined ? suyo.categoria_id : data.categoria_id, suyo), usdt = d.moneda === 'USDT';
  if (!suyo && !bool_(data.confirmar_repetido)) gastosExigirNuevo_({ fecha: d.fecha, descripcion: d.concepto, categoria: cat, usdt: usdt, monto: d.valor, valor: usdt ? null : d.valor, debe: true });
  return cat;
}

/**
 * guardarPorPagar {id?, fecha?, vence?, concepto, proveedor_id?, moneda, valor, tasa?, nota?, es_gasto?, categoria_id?, confirmar_repetido?}: deudas que no son de un pedido.
 * Con id también corrige un flete u otro costo (y recalcula sus equipos). La mercancía se corrige editando el pedido.
 * es_gasto: true la cuenta en la ganancia desde su fecha, en esa categoría; false le quita el gasto. Sin decirlo queda como estaba, y una nueva no es gasto.
 */
function accionGuardarPorPagar_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = vacio_(data.id) ? null : exigir_('cuentas_por_pagar', data.id, 'la deuda');
    if (c && anulado_(c)) throw err_('VALIDATION', 'Esa deuda está anulada. Registre una nueva.');
    var ligada = c && (!vacio_(c.pedido_id) || listaIds_(c.equipos_ids).length > 0);
    if (ligada && norm_(c.concepto) === 'mercancia') throw err_('VALIDATION', 'Esta deuda es la mercancía de un pedido: para cambiarla, edite el pedido.');
    function viene(k) { return !c || data[k] !== undefined; }
    var concepto = viene('concepto') ? comprasConcepto_(data.concepto, '') : c.concepto;
    if (ligada && norm_(concepto) === 'mercancia') throw err_('VALIDATION', 'Escriba otro concepto: "mercancía" es solo para lo que se pide.');
    var moneda = c && vacio_(data.moneda) ? monedaCuenta_(c) : comprasMoneda_(data.moneda), usdt = moneda === 'USDT';
    var fechaAntes = c ? soloFecha_(c.fecha) || '' : '', fecha = viene('fecha') ? fechaDato_(data.fecha) : fechaAntes || hoyISO_();
    var vence = comprasVence_(viene('vence') ? data.vence : c.vence, fecha);
    var mismo = c && (data.proveedor_id === undefined || String(data.proveedor_id || '') === String(c.proveedor_id));
    var prov = mismo ? null : comprasProveedor_(data.proveedor_id, false), proveedorId = mismo ? c.proveedor_id : prov ? prov.id : '';
    var valor = viene('valor') ? montoDato_(data.valor, 'el valor', { decimales: comprasDecimales_(moneda) }) : num_(c.valor);
    var nota = viene('nota') ? textoDato_(data.nota, 300) : c.nota;
    var suyo = c && !ligada ? gastosDeDeudas_()[String(c.id)] || null : null, cat, queda = { fecha: fecha, concepto: concepto, moneda: moneda, valor: valor };
    if (!c) {
      cat = comprasCategoriaGasto_(data, null, null, queda);
      c = comprasNuevaDeuda_({ fecha: fecha, vence: vence, concepto: concepto, proveedor_id: proveedorId, moneda: moneda, valor: valor, tasa: data.tasa, nota: nota }, usuario);
      if (cat) gastosMarcarDeuda_(c, cat, usuario);
      registrarBitacora_(usuario.email, 'guardarPorPagar', 'cuentas_por_pagar', c.id, null, Object.assign({ concepto: concepto, valor: valor, moneda: moneda, fecha: fecha }, cat ? { es_gasto: true, categoria_id: cat.id } : {}));
      return comprasUnaCxp_(c);
    }
    if (!mismo) comprasSinCruce_(c);
    var x = comprasSaldo_(c);
    if (moneda !== x.moneda && x.pagado > 0) throw err_('VALIDATION', 'Esta deuda ya tiene pagos: para cambiar la moneda, primero anúlelos.');
    if (valor < x.pagado) throw err_('VALIDATION', 'Ya pagó ' + comprasDinero_(x.pagado, x.moneda) + ' de esta deuda: el valor no puede ser menor.');
    var antes = { concepto: c.concepto, valor: c.valor, moneda: c.moneda, tasa_registro: c.tasa_registro, fecha: c.fecha, vence: c.vence, proveedor_id: c.proveedor_id, nota: c.nota };
    var previa = x.moneda === 'USDT' ? num_(c.tasa_registro) : 0;
    var reg = usdt ? comprasTasaCorregida_(data.tasa, fecha, fechaAntes, previa) : '';
    var cambios = { concepto: concepto, valor: valor, moneda: moneda, tasa_registro: reg, fecha: fecha, vence: vence, proveedor_id: proveedorId, nota: nota };
    if (['concepto', 'valor', 'moneda', 'fecha', 'proveedor_id'].some(function (k) { return String(cambios[k]) !== String(k === 'fecha' ? fechaAntes : antes[k]); })) comprasNoEsArreglo_(c);
    cat = comprasCategoriaGasto_(data, c, suyo, queda);
    var despues = {};
    Object.keys(cambios).forEach(function (k) { despues[k] = cambios[k]; });
    if (suyo || cat) {
      antes.es_gasto = !!suyo; antes.categoria_id = suyo ? suyo.categoria_id : '';
      despues.es_gasto = !!cat; despues.categoria_id = cat ? cat.id : '';
    }
    cambios.valor_cop = usdt ? Math.round(valor * reg) : valor;
    comprasActualizarDeuda_(c, cambios);
    if (suyo || cat) gastosMarcarDeuda_(c, cat, usuario);
    if (!mismo) comprasPagosVivos_(c).forEach(function (p) { actualizar_('pagos_proveedor', p, { proveedor_id: proveedorId }); });
    registrarBitacora_(usuario.email, 'guardarPorPagar', 'cuentas_por_pagar', c.id, antes, despues);
    comprasRecalcular_(c, usuario, 'cambio en ' + comprasNombreDeuda_(c));
    return comprasUnaCxp_(c);
  });
}

/** anularPorPagar {id, motivo}: una deuda suelta (si es un gasto, también el gasto) o un flete sin pagos vivos. */
function accionAnularPorPagar_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = exigir_('cuentas_por_pagar', data.id, 'la deuda'), motivo = comprasMotivo_(data.motivo);
    if (anulado_(c)) throw err_('VALIDATION', 'Esa deuda ya estaba anulada.');
    if (norm_(c.concepto) === 'mercancia' && !vacio_(c.pedido_id)) throw err_('VALIDATION', 'Esta deuda es la mercancía de un pedido: para quitarla, anule el pedido.');
    comprasNoEsArreglo_(c);
    var pagos = comprasPagosVivos_(c);
    if (pagos.length) throw err_('VALIDATION', 'Esta deuda tiene ' + (pagos.length === 1 ? '1 pago' : pagos.length + ' pagos') + '. Primero anule ' + (pagos.length === 1 ? 'el pago' : 'los pagos') + '.');
    var antes = { estado: c.estado, valor: c.valor, moneda: c.moneda };
    actualizar_('cuentas_por_pagar', c, { estado: 'anulada', saldo: 0, nota: comprasSumarNota_(c.nota, 'Anulada: ' + motivo) });
    registrarBitacora_(usuario.email, 'anularPorPagar', 'cuentas_por_pagar', c.id, antes, { estado: 'anulada', motivo: motivo });
    comprasRecalcular_(c, usuario, 'se anuló ' + comprasNombreDeuda_(c), { quitarFlete: true });
    return { ok: true };
  });
}

/** pagarProveedor {cxp_id, cuenta_id, fecha?, monto (en la moneda de la deuda), tasa?, gmf?, nota?} → la cuenta por pagar. */
function accionPagarProveedor_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = exigir_('cuentas_por_pagar', data.cxp_id, 'la deuda');
    comprasPagar_(c, data, usuario);
    comprasRecalcular_(c, usuario, 'pago de ' + comprasNombreDeuda_(c));
    return comprasUnaCxp_(c);
  });
}

/** anularPagoProveedor {id, motivo, confirmar_conciliado?} → la cuenta por pagar. */
function accionAnularPagoProveedor_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var p = exigir_('pagos_proveedor', data.id, 'el pago'), motivo = comprasMotivo_(data.motivo);
    if (bool_(p.anulado)) throw err_('VALIDATION', 'Ese pago ya estaba anulado.');
    comprasAnularPago_(p, motivo, data, usuario);
    return comprasUnaCxp_(buscar_('cuentas_por_pagar', 'id', p.cxp_id));
  });
}

/**
 * usarSobrante {cxp_id, a_cxp_id | cuenta_id, monto? (todo lo que se pueda), fecha?, tasa?, nota?} → la cuenta por pagar de donde sobró.
 * - a_cxp_id: se usa en otra deuda del mismo proveedor y la misma moneda. No se mueve plata: pasa a la tasa promedio a la que se pagó,
 *   así los equipos de allá cuestan lo que de verdad se pagó por ellos y los de aquí siguen costando lo mismo.
 * - cuenta_id: el proveedor lo devolvió. A la wallet entra a esa misma tasa promedio; a una cuenta en otra moneda, por lo que llegó (`tasa`).
 */
function accionUsarSobrante_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = exigir_('cuentas_por_pagar', data.cxp_id, 'la deuda'), nombre = comprasNombreDeuda_(c), x = comprasSaldo_(c), usdt = x.moneda === 'USDT', sobra = anulado_(c) ? 0 : comprasSobra_(c, x);
    if (!sobra) throw err_('VALIDATION', 'En ' + nombre + ' no hay nada pagado de más.');
    if (vacio_(data.a_cxp_id) === vacio_(data.cuenta_id)) throw err_('VALIDATION', 'Elija en qué deuda lo va a usar o a qué cuenta se lo devolvieron.');
    var fecha = fechaDato_(data.fecha), tope = sobra, a = null, cuenta = null;
    if (vacio_(data.a_cxp_id)) cuenta = cuentaActiva_(data.cuenta_id);
    else {
      a = exigir_('cuentas_por_pagar', data.a_cxp_id, 'la deuda');
      var falta = anulado_(a) ? 0 : comprasSaldo_(a).pendiente;
      if (String(a.proveedor_id) !== String(c.proveedor_id)) throw err_('VALIDATION', 'Lo pagado de más solo se puede usar en otra deuda del mismo proveedor.');
      if (monedaCuenta_(a) !== x.moneda) throw err_('VALIDATION', 'Lo pagado de más está en ' + (usdt ? 'USDT' : 'pesos') + ': solo se puede usar en otra deuda en ' + (usdt ? 'USDT' : 'pesos') + '.');
      if (!falta) throw err_('VALIDATION', comprasNombreDeuda_(a) + ' no tiene nada por pagar.');
      tope = Math.min(sobra, falta);
    }
    var monto = vacio_(data.monto) ? tope : montoDato_(data.monto, 'cuánto', { decimales: comprasDecimales_(x.moneda) });
    if (monto > sobra) throw err_('VALIDATION', 'En ' + nombre + ' solo hay ' + comprasDinero_(sobra, x.moneda) + ' pagados de más.');
    if (monto > tope) throw err_('VALIDATION', 'De ' + comprasNombreDeuda_(a) + ' solo falta ' + comprasDinero_(tope, x.moneda) + '.');
    var tasa = usdt ? x.pagado_cop / x.pagado : '', fila;
    if (a) {
      var ids = siguientesIds_('PG', 2), cop = usdt ? Math.round(monto * tasa) : monto;
      fila = comprasFilaPago_(c, { id: ids[0], cruce_id: ids[1], fecha: fecha, monto: -monto, tasa: tasa, monto_cop: -cop, nota: data.nota }, usuario);
      comprasFilaPago_(a, { id: ids[1], cruce_id: ids[0], fecha: fecha, monto: monto, tasa: tasa, monto_cop: cop, nota: data.nota }, usuario);
      comprasActualizarDeuda_(c);
      comprasActualizarDeuda_(a);
    } else {
      if ((monedaCuenta_(cuenta) === 'USDT') !== usdt) tasa = comprasTasa_(data.tasa, fecha);
      if (usdt && Math.round(monto * tasa) > x.pagado_cop) throw err_('VALIDATION', 'Le devolvieron ' + formatoPesos_(Math.round(monto * tasa)) + ' y en total había pagado ' + formatoPesos_(x.pagado_cop) + '. Revise cuánto entró.');
      fila = comprasMoverPago_(c, { cuenta: cuenta, fecha: fecha, monto: -monto, tasa: tasa, nota: data.nota }, usuario);
    }
    registrarBitacora_(usuario.email, 'usarSobrante', 'pagos_proveedor', fila.id, null, {
      deuda: nombre, usado_en: a ? comprasNombreDeuda_(a) : '', devuelto_a: cuenta ? cuenta.nombre : '', fecha: fecha, monto: monto, moneda: x.moneda, tasa: tasa, monto_cop: Math.abs(fila.monto_cop)
    });
    comprasRecalcular_(c, usuario, 'lo pagado de más en ' + nombre);
    if (a) comprasRecalcular_(a, usuario, 'pago de ' + comprasNombreDeuda_(a));
    return comprasUnaCxp_(c);
  });
}

// ---------- Recepción contra el pedido ----------

/** pedidosAbiertos → lo que falta por llegar, para recibirlo. Lo ve el asistente: sin valores ni moneda. */
function accionPedidosAbiertos_() {
  var lineasDe = grupos_('pedido_lineas', 'pedido_id'), productos = mapa_('productos'), terceros = mapa_('terceros');
  return filas_('pedidos').filter(function (p) { var e = norm_(p.estado) || 'abierto'; return e === 'abierto' || e === 'recibido parcial'; }).sort(porFecha_).map(function (p) {
    return {
      id: p.id, numero: comprasNombrePedido_(p), fecha: soloFecha_(p.fecha) || '', proveedor_id: p.proveedor_id || '', proveedor: terceros[p.proveedor_id] ? String(terceros[p.proveedor_id].nombre) : '',
      lineas: (lineasDe[p.id] || []).filter(function (l) { return !bool_(l.anulada); }).map(function (l) {
        var prod = productos[l.producto_id];
        return {
          id: l.id, producto_id: l.producto_id, producto: nombreProducto_(prod), categoria: categoriaProducto_(prod), modelo: prod ? String(prod.modelo || '') : '', capacidad: prod ? String(prod.capacidad || '') : '',
          color: prod ? String(prod.color || '') : '', cantidad: num_(l.cantidad), recibidos: num_(l.recibidos), faltan: Math.max(num_(l.cantidad) - num_(l.recibidos), 0)
        };
      })
    };
  }).filter(function (p) { return p.lineas.some(function (l) { return l.faltan > 0; }); });
}

/** Equipos vivos por id, o error que dice qué hacer. */
function comprasEquiposPorId_(v) {
  var ids = comprasIds_(v), mapa = mapa_('equipos');
  if (!ids.length) throw err_('VALIDATION', 'Elija al menos un equipo.');
  if (ids.length > COMPRAS_MAX_EQUIPOS) throw err_('VALIDATION', 'Máximo ' + COMPRAS_MAX_EQUIPOS + ' equipos a la vez.');
  return ids.map(function (id) {
    var e = mapa[id];
    if (!e || estadoEquipo_(e.estado) === 'anulado') throw err_('VALIDATION', 'Alguno de los equipos ya no está en el inventario. Actualice la lista y elíjalos de nuevo.');
    return e;
  });
}

/** vincularEquipos {pedido_linea_id, equipos_ids, confirmar_producto?}: equipos que entraron antes de crear el pedido. Su costo pasa a salir del pedido. */
function accionVincularEquipos_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var equipos = comprasEquiposPorId_(data.equipos_ids), rec = lineaParaRecibir_(String(data.pedido_linea_id || '').trim(), equipos.length);
    var ligados = equipos.filter(function (e) { return !vacio_(e.pedido_linea_id); });
    if (ligados.length) throw err_('VALIDATION', (ligados.length === 1 ? 'Este equipo ya es de un pedido: ' : 'Estos equipos ya son de un pedido: ') + ligados.map(function (e) { return e.imei; }).join(', ') + '.');
    var productos = mapa_('productos'), distintos = equipos.filter(function (e) { return String(e.producto_id) !== String(rec.linea.producto_id); });
    if (distintos.length && !bool_(data.confirmar_producto)) {
      pedirConfirmacion_('confirmar_producto', 'En el pedido dice ' + nombreProducto_(productos[rec.linea.producto_id]) + ' y ' + (distintos.length === 1 ? 'este equipo es otro producto: ' : 'estos equipos son otro producto: ') +
        distintos.slice(0, 6).map(function (e) { return nombreProducto_(productos[e.producto_id]) + ' (' + e.imei + ')'; }).join(', ') + (distintos.length > 6 ? ' y ' + (distintos.length - 6) + ' más' : '') + '. ¿Vincularlos de todas formas?');
    }
    var suyo = contextoCostos_().cxpEquipo; // un flete registrado se vuelve a calcular solo: se anota nada más el que estaba puesto a mano
    var antes = equipos.map(function (e) { return { id: e.id, costo_total: e.costo_total, costo_cop: e.costo_cop, costo_usdt: e.costo_usdt, flete_asignado: suyo[e.id] ? '' : e.flete_asignado, proveedor_id: e.proveedor_id }; }); // con esto se deshace (comprasCostoPrevio_)
    equipos.forEach(function (e) { actualizar_('equipos', e, { pedido_linea_id: rec.linea.id, proveedor_id: rec.pedido.proveedor_id }); });
    alRecibirDePedido_(rec, equipos, usuario);
    registrarBitacora_(usuario.email, 'vincularEquipos', 'pedidos', rec.pedido.id, { equipos: antes }, { pedido: comprasNombrePedido_(rec.pedido), linea: rec.linea.id, equipos: equipos.map(function (e) { return e.id; }).join(',') });
    return comprasPedido_(rec.pedido.id);
  });
}

/** Lo que costaba y de quién era cada equipo antes de vincularlo a ese pedido, según la bitácora: {equipo_id: {costo_cop, costo_usdt, flete_asignado, proveedor_id}}. */
function comprasCostoPrevio_(pedidoId) {
  var previo = {};
  filas_('bitacora').forEach(function (b) {
    if (b.accion !== 'vincularEquipos' || String(b.ref_id) !== String(pedidoId)) return;
    try { JSON.parse(b.antes_json).equipos.forEach(function (x) { if (x.costo_cop !== undefined) previo[x.id] = x; }); } catch (e) { /* recortado por largo: quedan sin costo */ }
  });
  return previo;
}

/**
 * desvincularEquipos {equipos_ids} (todos del mismo pedido): para corregir un equipo que se recibió o se vinculó en el pedido que no era.
 * Vuelve a contar como "falta por llegar" y recupera el costo y el proveedor que tenía antes de vincularlo; si entró con el pedido, se queda
 * sin costo de compra hasta que se vincule a otro o se le ponga a mano. La respuesta trae `desvinculados`: [{id, imei, costo_total (null si no tiene costo de compra)}].
 */
function accionDesvincularEquipos_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var equipos = comprasEquiposPorId_(data.equipos_ids), lineas = mapa_('pedido_lineas'), pedidoId = '', cuantos = {};
    equipos.forEach(function (e) {
      var l = vacio_(e.pedido_linea_id) ? null : lineas[e.pedido_linea_id];
      if (!l) throw err_('VALIDATION', 'El equipo ' + e.imei + ' no es de ningún pedido.');
      if (pedidoId && String(l.pedido_id) !== pedidoId) throw err_('VALIDATION', 'Los equipos deben ser del mismo pedido.');
      pedidoId = String(l.pedido_id);
      cuantos[l.id] = (cuantos[l.id] || 0) + 1;
    });
    var ped = exigir_('pedidos', pedidoId, 'el pedido'), numero = comprasNombrePedido_(ped);
    var antes = equipos.map(function (e) { return { id: e.id, linea: e.pedido_linea_id, costo_total: e.costo_total }; });
    var previo = comprasCostoPrevio_(ped.id), suyo = contextoCostos_().cxpEquipo;
    equipos.forEach(function (e) {
      var a = previo[e.id] || {}, compra = num_(a.costo_cop), flete = num_(a.flete_asignado);
      if (suyo[e.id]) { compra += compra ? flete : 0; flete = 0; } // mientras estuvo en el pedido se le registró un flete: el que tenía a mano va en la compra (comprasConservarFlete_)
      var n = { pedido_linea_id: '', costo_usdt: num_(a.costo_usdt) || '', costo_cop: compra || '', flete_asignado: flete || '', costo_estimado: false };
      n.costo_total = costoTotalDe_({ costo_cop: n.costo_cop, flete_asignado: n.flete_asignado, reparaciones_cop: e.reparaciones_cop });
      if (previo[e.id]) n.proveedor_id = a.proveedor_id;
      actualizar_('equipos', e, n);
    });
    Object.keys(cuantos).forEach(function (id) { actualizar_('pedido_lineas', lineas[id], { recibidos: Math.max(num_(lineas[id].recibidos) - cuantos[id], 0) }); });
    actualizar_('pedidos', ped, { estado: comprasAvance_(comprasLineasVivas_(ped.id), ped.estado).estado });
    propagarCosto_(equipos); // si ya se vendió, cambia su ganancia (sin costo, queda sin calcular)
    recalcularEquipos_(equipos, usuario, 'salió del pedido ' + numero); // los fletes que tenga por su cuenta
    registrarBitacora_(usuario.email, 'desvincularEquipos', 'pedidos', ped.id, { equipos: antes }, { pedido: numero, equipos: equipos.map(function (e) { return e.id; }).join(',') });
    var r = comprasPedido_(ped.id);
    r.desvinculados = equipos.map(function (e) { return { id: e.id, imei: String(e.imei), costo_total: costoConocido_(e) }; });
    return r;
  });
}
