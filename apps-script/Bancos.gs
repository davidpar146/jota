/**
 * JOTA - Bancos, medios de pago y conciliación. Todo es solo del administrador.
 * El registro de movimientos y los saldos son del núcleo (Dinero.gs); aquí están los que nacen en Bancos.
 *
 * Cómo se ligan las patas de una misma operación (ref_tipo / ref_id), para anularlas siempre juntas:
 * - Entró o salió plata:   'bancos' + el id del propio movimiento.
 * - Pasar entre cuentas:   'traslado' + el id de la salida, igual en las dos patas.
 * - Comprar o vender USDT: 'compras_usdt' + el id de la operación, igual en las dos patas.
 * - Ajuste de conciliación: 'conciliaciones' + el id de la conciliación.
 */
function accionesBancos_() {
  return {
    listarCuentas: { fn: accionListarCuentas_, roles: SOLO_ADMIN },
    guardarCuenta: { fn: accionGuardarCuenta_, roles: SOLO_ADMIN },
    eliminarCuenta: { fn: accionEliminarCuenta_, roles: SOLO_ADMIN },
    guardarSaldosIniciales: { fn: accionGuardarSaldosIniciales_, roles: SOLO_ADMIN },
    getMovimientos: { fn: accionGetMovimientos_, roles: SOLO_ADMIN },
    registrarMovimiento: { fn: accionRegistrarMovimiento_, roles: SOLO_ADMIN },
    trasladarDinero: { fn: accionTrasladarDinero_, roles: SOLO_ADMIN },
    registrarCompraUsdt: { fn: accionRegistrarCompraUsdt_, roles: SOLO_ADMIN },
    listarComprasUsdt: { fn: accionListarComprasUsdt_, roles: SOLO_ADMIN },
    anularMovimiento: { fn: accionAnularMovimiento_, roles: SOLO_ADMIN },
    getConciliacion: { fn: accionGetConciliacion_, roles: SOLO_ADMIN },
    conciliar: { fn: accionConciliar_, roles: SOLO_ADMIN },
    listarConciliaciones: { fn: accionListarConciliaciones_, roles: SOLO_ADMIN },
    anularConciliacion: { fn: accionAnularConciliacion_, roles: SOLO_ADMIN }
  };
}

var BANCOS_TIPOS = ['banco', 'efectivo', 'wallet', 'datafono', 'otro'];

/** Nombre visible de cada tipo de movimiento de caja. */
var BANCOS_TIPOS_MOV = {
  abono: 'Abono de cliente', devolucion_cliente: 'Devolución a cliente', pago_proveedor: 'Pago a proveedor', gasto: 'Gasto', gmf: '4x1000', compra_usdt: 'Compra de USDT', venta_usdt: 'Venta de USDT',
  traslado: 'Entre cuentas', prestamo: 'Préstamo', reparacion: 'Servicio técnico', ingreso: 'Entrada', retiro: 'Salida', ajuste: 'Ajuste'
};

/** Los que solo cambian la plata de lugar: en la vista de todas las cuentas no son ni entrada ni salida. */
var BANCOS_INTERNOS = ['traslado', 'compra_usdt', 'venta_usdt'];

/** Lo que nace en Bancos (y se anula aquí). */
var BANCOS_PROPIOS = ['bancos', 'traslado', 'compras_usdt', 'conciliaciones'];

/** Dónde se anula lo que nace en otra parte, según el tipo de movimiento. */
var BANCOS_DONDE = {
  abono: ['un abono', 'Cartera › Abonos'], devolucion_cliente: ['una devolución a un cliente', 'Cartera › Abonos'], gasto: ['un gasto', 'Finanzas › Gastos'], pago_proveedor: ['un pago a proveedor', 'Compras › Por pagar'],
  reparacion: ['un servicio técnico', 'Inventario › Servicio técnico'], prestamo: ['un préstamo', 'Finanzas › Plan de capital']
};

/** Máximo de movimientos por conciliación: sus ids se guardan en una celda, que admite 50.000 caracteres. */
var BANCOS_MAX_CONCILIAR = 4000;

// ---------- Ayudas ----------

/** Nombre del movimiento. Lo que devuelve un proveedor (se le había pagado de más) es del mismo tipo que un pago, pero entra. */
function bancosTipoTxt_(m) { return m.tipo === 'pago_proveedor' && num_(m.monto) > 0 ? 'Devolución de proveedor' : BANCOS_TIPOS_MOV[m.tipo] || String(m.tipo || 'Movimiento'); }

function bancosActiva_(c) { return vacio_(c.activa) || bool_(c.activa); }

function bancosTipo_(c) { return norm_(c.tipo) || (monedaCuenta_(c) === 'USDT' ? 'wallet' : 'banco'); }

/** 1234.5 → '1.234,5' (hasta 2 decimales). */
function bancosMiles_(n) {
  var v = redondear_(Math.abs(num_(n)), 2), p = String(v).split('.');
  return (n < 0 && v ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '');
}

/** '$1.234.567' o '1.234,5 USDT', con signo si es negativo. */
function bancosDinero_(n, moneda) { return moneda === 'USDT' ? bancosMiles_(n) + ' USDT' : formatoPesos_(n); }

/** '2026-12-05' → '5-dic-2026', como se ven las fechas en la app. */
function bancosFecha_(f) {
  var p = String(f || '').split('-');
  return p.length < 3 ? '' : Number(p[2]) + '-' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(p[1]) - 1] + '-' + p[0];
}

/** Saldo escrito por el usuario. A diferencia de montoDato_, puede ser cero o negativo (sobregiro). */
function bancosSaldo_(v, nombre, moneda) {
  var n = num_(v), t = String(v);
  if (vacio_(v) || !/\d/.test(t) || !isFinite(n) || (!n && /[1-9]/.test(t))) throw err_('VALIDATION', 'Escriba ' + nombre + ' (0 si no tiene nada).');
  if (Math.abs(n) > 1e12) throw err_('VALIDATION', 'Revise ' + nombre + ': es demasiado grande.');
  return redondear_(n, moneda === 'USDT' ? 2 : 0);
}

/** Última conciliación viva de cada cuenta: {cuenta_id: fila}. */
function bancosUltimas_() {
  var u = {};
  filas_('conciliaciones').forEach(function (r) { if (!anulado_(r) && (!u[r.cuenta_id] || porFecha_(u[r.cuenta_id], r) < 0)) u[r.cuenta_id] = r; });
  return u;
}

/**
 * Cómo está hoy cada conciliación: {id: {diferencia, anulados, ajuste, ajuste_anulado}}.
 * La diferencia guardada es la del día en que se hizo. Si después se anula un movimiento ya conciliado o su ajuste, o cambia el saldo
 * inicial, la cuenta deja de cuadrar (o pasa a cuadrar): por eso aquí se vuelve a sumar lo que de verdad sigue conciliado.
 */
function bancosEstados_() {
  var cuentas = mapa_('cuentas'), porCuenta = {}, de = {}, out = {};
  filas_('conciliaciones').filter(function (r) { return !anulado_(r) && cuentas[r.cuenta_id]; }).sort(porFecha_).forEach(function (r) {
    var x = out[r.id] = { diferencia: num_(r.diferencia), anulados: 0, ajuste: null, ajuste_anulado: false, ajuste_id: String(r.ajuste_id || ''), suma: 0 };
    (porCuenta[r.cuenta_id] = porCuenta[r.cuenta_id] || []).push(r);
    String(r.movimientos || '').split(',').concat(x.ajuste_id).forEach(function (id) { if (id) de[id] = x; });
  });
  if (!Object.keys(out).length) return out;
  filas_('movimientos_caja').forEach(function (m) {
    var x = de[String(m.id)], esAjuste = !!x && x.ajuste_id === String(m.id), lista = porCuenta[m.cuenta_id];
    if (bool_(m.anulado)) { if (esAjuste) x.ajuste_anulado = true; else if (x) x.anulados++; return; }
    if (esAjuste) x.ajuste = num_(m.monto);
    if (!lista || !bool_(m.conciliado)) return;
    var f = soloFecha_(m.fecha) || '', desde = soloFecha_(cuentas[m.cuenta_id].fecha_saldo) || '';
    if (desde && f && f < desde) return; // con el saldo inicial de hoy ya no cuenta
    if (!x) x = out[(lista.filter(function (r) { return soloFecha_(r.fecha) >= f; })[0] || {}).id]; // llegó conciliado, sin estar en ninguna lista
    if (x) x.suma += num_(m.monto);
  });
  Object.keys(porCuenta).forEach(function (id) {
    var c = cuentas[id], desde = soloFecha_(c.fecha_saldo) || '', saldo = num_(c.saldo_inicial), dec = monedaCuenta_(c) === 'USDT' ? 2 : 0;
    porCuenta[id].forEach(function (r) {
      var x = out[r.id];
      saldo += x.suma;
      if (!desde || soloFecha_(r.fecha) >= desde) x.diferencia = redondear_(num_(r.saldo_banco) - saldo, dec);
    });
  });
  return out;
}

/** Lo que hace falta para mostrar cuentas, leído una sola vez. */
function bancosContexto_() { return { saldos: saldosCuentas_(), ultimas: bancosUltimas_(), estados: bancosEstados_(), conMovs: bancosConMovimientos_() }; }

/** Cuenta con las columnas del contrato. cx = bancosContexto_(). */
function bancosCuenta_(c, cx) {
  var usdt = monedaCuenta_(c) === 'USDT', s = cx.saldos[c.id], ultima = cx.ultimas[c.id];
  return {
    id: c.id, nombre: String(c.nombre), moneda: usdt ? 'USDT' : 'COP', tipo: bancosTipo_(c), gmf: !usdt && bool_(c.gmf), activa: bancosActiva_(c), nota: String(c.nota || ''),
    saldo_inicial: num_(c.saldo_inicial), fecha_saldo: soloFecha_(c.fecha_saldo) || '', tasa_inicial: usdt && num_(c.tasa_inicial) ? num_(c.tasa_inicial) : null,
    saldo: s.saldo, saldo_cop: s.saldo_cop, costo_usdt_promedio: usdt && s.costo_usdt_promedio ? s.costo_usdt_promedio : null,
    entradas: s.entradas, salidas: s.salidas, movimientos: s.movimientos, sin_conciliar: s.sin_conciliar, con_movimientos: !!cx.conMovs[c.id],
    ultima_conciliacion: ultima ? { id: ultima.id, fecha: soloFecha_(ultima.fecha) || '', saldo_banco: num_(ultima.saldo_banco), diferencia: cx.estados[ultima.id].diferencia } : null
  };
}

/** Cuentas que ya tienen algún movimiento vivo (aunque sea anterior a su saldo inicial): su moneda no se puede cambiar. */
function bancosConMovimientos_() {
  var m = {};
  filas_('movimientos_caja').forEach(function (r) { if (!bool_(r.anulado)) m[r.cuenta_id] = true; });
  return m;
}

/** Aviso (nunca bloquea) si lo registrado no mueve el saldo por su fecha o si una cuenta quedó en negativo. '' si todo está bien. */
function bancosAviso_(ids, fecha) {
  var s = saldosCuentas_(), vistos = {};
  return ids.map(function (id) {
    var o = s[id];
    if (!o || vistos[id]) return '';
    vistos[id] = true;
    if (o.desde && fecha && fecha < o.desde) return 'Es anterior al saldo inicial de ' + o.cuenta.nombre + ' (' + bancosFecha_(o.desde) + '): queda anotado, pero no cambia su saldo.';
    return o.saldo < 0 ? o.cuenta.nombre + ' queda en negativo (' + bancosDinero_(o.saldo, o.moneda) + '). Revise si falta registrar alguna entrada.' : '';
  }).filter(Boolean).join(' ');
}

// ---------- Cuentas (medios de pago) ----------

/** listarCuentas {incluir_inactivas?}. total_cop suma también las desactivadas que quedaron con plata: esa plata existe, y así es la misma caja del resumen. */
function accionListarCuentas_(data) {
  var todas = bool_(data && data.incluir_inactivas), cx = bancosContexto_(), total = 0;
  var cuentas = filas_('cuentas').filter(function (c) {
    total += cx.saldos[c.id].saldo_cop;
    return todas || bancosActiva_(c);
  }).map(function (c) { return bancosCuenta_(c, cx); });
  return {
    cuentas: cuentas, total_cop: total, fecha_saldos_iniciales: soloFecha_(parametroTexto_('fecha_saldos_iniciales')) || '', tasa: tasaVigente_().valor,
    gmf_4x1000: parametroNum_('gmf_4x1000', 0.004)
  };
}

/** Una cuenta ya guardada, tal como la ve la app. */
function bancosUna_(c) { return bancosCuenta_(c, bancosContexto_()); }

/** Revisa que se pueda desactivar: que quede al menos una activa y que el dueño sepa si todavía tiene plata. */
function bancosPuedeDesactivar_(c, data) {
  var quedan = filas_('cuentas').filter(function (x) { return x.id !== c.id && bancosActiva_(x); }).length;
  if (!quedan) throw err_('CONFLICT', 'Debe quedar al menos un medio de pago activo. Cree otro antes de quitar ' + c.nombre + '.');
  var s = saldosCuentas_()[c.id];
  if (s.saldo && !bool_(data.confirmar_saldo)) {
    pedirConfirmacion_('confirmar_saldo', c.nombre + ' tiene ' + bancosDinero_(s.saldo, s.moneda) + '. Si lo quita, esa plata sigue contando en el total, pero ya no podrá usarla para pagar; lo normal es pasarla primero a otra cuenta. ¿Quitarlo así?');
  }
}

/** guardarCuenta {id?, nombre, moneda, tipo, gmf, nota?, activa?, saldo_inicial?, fecha_saldo?, tasa_inicial?}. Al editar solo cambia lo que llega. */
function accionGuardarCuenta_(data, usuario) {
  data = data || {};
  function trae(k) { return data[k] !== undefined && data[k] !== null; }
  return conLock_(function () {
    var c = vacio_(data.id) ? null : exigir_('cuentas', data.id, 'el medio de pago'), antes = c ? limpio_(c) : null;
    var nombre = c && !trae('nombre') ? String(c.nombre) : textoDato_(data.nombre, 60);
    if (!nombre) throw err_('VALIDATION', 'Escriba el nombre del medio de pago.');
    var otra = filas_('cuentas').filter(function (x) { return (!c || x.id !== c.id) && norm_(x.nombre) === norm_(nombre); })[0];
    if (otra) {
      throw err_('CONFLICT', bancosActiva_(otra) ? 'Ya existe un medio de pago llamado ' + otra.nombre + '.'
        : 'Ya hubo un medio de pago llamado ' + otra.nombre + ' y está desactivado. Reactívelo, o use otro nombre.');
    }

    var moneda = trae('moneda') ? String(data.moneda).trim().toUpperCase() : c ? monedaCuenta_(c) : norm_(data.tipo) === 'wallet' ? 'USDT' : 'COP';
    if (moneda !== 'COP' && moneda !== 'USDT') throw err_('VALIDATION', 'Elija la moneda: pesos o USDT.');
    var tipo = trae('tipo') ? norm_(data.tipo) : c ? bancosTipo_(c) : moneda === 'USDT' ? 'wallet' : 'banco';
    if (BANCOS_TIPOS.indexOf(tipo) < 0) throw err_('VALIDATION', 'Elija el tipo: banco, efectivo, wallet, datáfono u otro.');
    if (c && moneda !== monedaCuenta_(c) && bancosConMovimientos_()[c.id]) throw err_('CONFLICT', 'La moneda de ' + c.nombre + ' no se puede cambiar porque ya tiene movimientos. Cree otro medio de pago.');
    if ((tipo === 'wallet') !== (moneda === 'USDT')) throw err_('VALIDATION', moneda === 'USDT' ? 'Los USDT se manejan en una wallet: elija ese tipo.' : 'Una wallet es para USDT. Si la cuenta es en pesos, elija banco u otro.');

    var cambios = {
      nombre: nombre, moneda: moneda, tipo: tipo, nota: c && !trae('nota') ? c.nota : textoDato_(data.nota, 200),
      gmf: moneda === 'COP' && bool_(trae('gmf') ? data.gmf : c ? c.gmf : false) // un USDT no paga 4x1000
    };

    var otraMoneda = !!c && moneda !== monedaCuenta_(c);
    if (!c || otraMoneda || trae('saldo_inicial') || trae('fecha_saldo') || trae('tasa_inicial')) {
      var previo = c && !otraMoneda ? c : {};
      var saldo = !trae('saldo_inicial') ? num_(previo.saldo_inicial) : vacio_(data.saldo_inicial) ? 0 : bancosSaldo_(data.saldo_inicial, 'el saldo inicial', moneda);
      var desde = trae('fecha_saldo') ? fechaDato_(data.fecha_saldo, 'del saldo inicial', { vacia: true }) : soloFecha_(previo.fecha_saldo) || '';
      if (saldo && !desde) desde = hoyISO_(); // un saldo sin fecha es el de hoy
      if (c && (saldo !== num_(c.saldo_inicial) || desde !== (soloFecha_(c.fecha_saldo) || '')) && bancosUltimas_()[c.id] && !bool_(data.confirmar_conciliado)) {
        pedirConfirmacion_('confirmar_conciliado', c.nombre + ' ya tiene conciliaciones hechas con el saldo inicial anterior. Si lo cambia, dejan de cuadrar con el banco. ¿Cambiarlo?');
      }
      cambios.saldo_inicial = saldo;
      cambios.fecha_saldo = desde;
      cambios.tasa_inicial = moneda === 'USDT' && saldo > 0 ? tasaDato_(trae('tasa_inicial') ? data.tasa_inicial : previo.tasa_inicial) : '';
    }

    if (!c) {
      c = insertar_('cuentas', Object.assign({ id: siguienteId_('CU'), activa: true }, cambios));
    } else {
      if (!vacio_(data.activa)) {
        if (!bool_(data.activa) && bancosActiva_(c)) bancosPuedeDesactivar_(c, data);
        cambios.activa = bool_(data.activa);
      }
      actualizar_('cuentas', c, cambios);
    }
    registrarBitacora_(usuario.email, 'guardarCuenta', 'cuentas', c.id, antes, limpio_(c));
    return bancosUna_(c);
  });
}

/** eliminarCuenta {id, confirmar_saldo?}: la desactiva. Su historia se conserva y se puede reactivar. */
function accionEliminarCuenta_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = exigir_('cuentas', data.id, 'el medio de pago');
    if (!bancosActiva_(c)) throw err_('VALIDATION', c.nombre + ' ya estaba desactivado.');
    bancosPuedeDesactivar_(c, data);
    var antes = limpio_(c);
    actualizar_('cuentas', c, { activa: false });
    registrarBitacora_(usuario.email, 'eliminarCuenta', 'cuentas', c.id, antes, limpio_(c));
    return { ok: true };
  });
}

/** guardarSaldosIniciales {fecha, saldos:[{cuenta_id, saldo, tasa?}]}: una sola fecha para todas; desde ahí cuentan los saldos y el resumen. */
function accionGuardarSaldosIniciales_(data, usuario) {
  data = data || {};
  if (vacio_(data.fecha)) throw err_('VALIDATION', 'Escriba de qué día son los saldos iniciales.');
  return conLock_(function () {
    var fecha = fechaDato_(data.fecha, 'de los saldos iniciales'), lista = Array.isArray(data.saldos) ? data.saldos : [], vistas = {}, ultimas = bancosUltimas_();
    if (!lista.length) throw err_('VALIDATION', 'Escriba el saldo de cada cuenta en esa fecha.');
    var cambios = lista.map(function (s) {
      var c = exigir_('cuentas', s && s.cuenta_id, 'la cuenta'), moneda = monedaCuenta_(c);
      if (vistas[c.id]) throw err_('VALIDATION', c.nombre + ' está repetida.');
      vistas[c.id] = true;
      var saldo = bancosSaldo_(s.saldo, 'el saldo de ' + c.nombre, moneda);
      return { c: c, saldo: saldo, tasa: moneda === 'USDT' && saldo > 0 ? tasaDato_(s.tasa) : '' };
    });
    var conciliadas = cambios.filter(function (x) { return ultimas[x.c.id] && (x.saldo !== num_(x.c.saldo_inicial) || fecha !== soloFecha_(x.c.fecha_saldo)); });
    if (conciliadas.length && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', conciliadas.map(function (x) { return x.c.nombre; }).join(' y ') + (conciliadas.length > 1 ? ' ya tienen' : ' ya tiene') + ' conciliaciones hechas con el saldo inicial anterior. Si lo cambia, dejan de cuadrar con el banco. ¿Cambiarlo?');
    }
    var antes = { fecha: parametroTexto_('fecha_saldos_iniciales'), saldos: cambios.map(function (x) { return { cuenta: x.c.nombre, saldo: num_(x.c.saldo_inicial), desde: x.c.fecha_saldo }; }) };
    cambios.forEach(function (x) { actualizar_('cuentas', x.c, { saldo_inicial: x.saldo, fecha_saldo: fecha, tasa_inicial: x.tasa }); });
    fijarParametro_('fecha_saldos_iniciales', fecha, 'Desde esta fecha cuentan los saldos iniciales y el resumen');
    registrarBitacora_(usuario.email, 'guardarSaldosIniciales', 'cuentas', '', antes, { fecha: fecha, saldos: cambios.map(function (x) { return { cuenta: x.c.nombre, saldo: x.saldo, desde: fecha }; }) });
    return accionListarCuentas_({});
  });
}

// ---------- Movimientos ----------

/**
 * Lector del origen de cada movimiento: devuelve una función(movimiento) → texto humano ("Abono de CLIENTE", "Gasto: arriendo").
 * Lee cada pestaña una sola vez y solo si algún movimiento la necesita.
 */
function bancosOrigen_() {
  var mapas = {}, patas = null;
  function de(tabla, id) {
    if (vacio_(id)) return null;
    if (!mapas[tabla]) mapas[tabla] = mapa_(tabla);
    return mapas[tabla][String(id)] || null;
  }
  function nombre(id) { var t = de('terceros', id); return t ? String(t.nombre) : ''; }
  function numero(tabla, id) { var r = de(tabla, id); return r && !vacio_(r.numero) ? String(r.numero) : ''; }
  /** En un traslado, la cuenta de la otra pata. */
  function otraCuenta(m) {
    if (!patas) patas = grupos_('movimientos_caja', 'ref_id');
    var o = (patas[String(m.ref_id)] || []).filter(function (x) { return x.ref_tipo === 'traslado' && x.id !== m.id; })[0], c = o && de('cuentas', o.cuenta_id);
    return c ? String(c.nombre) : 'otra cuenta';
  }
  function con(texto, detalle) { return vacio_(detalle) ? texto : texto + ' · ' + detalle; }

  /** El equipo de un arreglo, para abrir su ficha desde el movimiento. */
  origen.equipo = function (m) { var r = m.ref_tipo === 'reparaciones' ? de('reparaciones', m.ref_id) : null; return r ? String(r.equipo_id) : ''; };
  return origen;
  function origen(m) {
    var r, tipo = bancosTipoTxt_(m);
    switch (String(m.ref_tipo)) {
      case 'abonos':
        r = de('abonos', m.ref_id);
        if (!r) break;
        var fac = numero('ventas', r.venta_id), quien = nombre(r.tercero_id);
        return con((norm_(r.origen) === 'abono' || vacio_(r.origen) ? 'Abono de ' : 'Pago de ') + (quien || 'un cliente'), fac && 'factura ' + fac);
      case 'devoluciones':
        r = de('devoluciones', m.ref_id);
        return r ? 'Devolución a ' + (nombre(r.tercero_id) || 'un cliente') : tipo;
      case 'gastos':
        r = de('gastos', m.ref_id);
        return r ? 'Gasto: ' + (r.descripcion || r.subcategoria || 'sin descripción') : tipo;
      case 'pagos_proveedor':
        r = de('pagos_proveedor', m.ref_id);
        if (!r) break;
        var ped = numero('pedidos', r.pedido_id), prov = nombre(r.proveedor_id), deuda = prov ? null : de('cuentas_por_pagar', r.cxp_id), vuelve = num_(m.monto) > 0;
        return con(prov ? (vuelve ? 'Devolución de ' : 'Pago a ') + prov : deuda && !vacio_(deuda.concepto) ? (vuelve ? 'Devolución de ' : 'Pago de ') + deuda.concepto : tipo, ped && 'pedido ' + ped);
      case 'reparaciones':
        r = de('reparaciones', m.ref_id);
        var eq = r && de('equipos', r.equipo_id);
        if (eq) de('productos', eq.producto_id); // llena mapas.productos
        return con(con('Servicio técnico', r ? r.descripcion : m.nota), eq && equiposTexto_(eq, mapas.productos));
      case 'prestamos':
      case 'pagos_prestamo': // los intereses de la cuota van aparte, como gasto
        r = de(m.ref_tipo, m.ref_id);
        if (r && m.ref_tipo === 'pagos_prestamo') r = de('prestamos', r.prestamo_id);
        return con(num_(m.monto) > 0 ? 'Entró un préstamo' : 'Abono a capital', r ? r.nombre : m.nota);
      case 'movimientos_caja':
        r = de('movimientos_caja', m.ref_id);
        return r ? '4x1000 de: ' + origen(r).split(' · ')[0] : tipo; // sin el detalle, que ya está en la salida
      case 'traslado':
        return con((num_(m.monto) < 0 ? 'Pasó a ' : 'Vino de ') + otraCuenta(m), m.nota);
      case 'compras_usdt':
        r = de('compras_usdt', m.ref_id);
        return r ? con((norm_(r.tipo) === 'venta' ? 'Venta de ' : 'Compra de ') + bancosDinero_(num_(r.usdt), 'USDT') + ' a $' + bancosMiles_(r.tasa), r.proveedor_p2p) : tipo;
      case 'conciliaciones':
        return con('Ajuste de conciliación', m.nota);
    }
    return vacio_(m.nota) ? tipo : String(m.nota);
  }
}

/** ¿Se anula desde Bancos? Un 4x1000 suelto también: sirve cuando el banco no lo cobró. */
function bancosAnulable_(m) {
  return m.tipo === 'gmf' || BANCOS_PROPIOS.indexOf(String(m.ref_tipo)) >= 0 || (vacio_(m.ref_tipo) && !BANCOS_DONDE[m.tipo]);
}

/** Movimiento con las columnas del contrato. */
function bancosMovimiento_(m, c, origen) {
  var usdt = monedaCuenta_(c) === 'USDT', tasa = num_(m.tasa), desde = soloFecha_(c.fecha_saldo) || '', f = soloFecha_(m.fecha) || '';
  return {
    id: m.id, fecha: f, cuenta_id: c.id, cuenta: String(c.nombre), moneda: usdt ? 'USDT' : 'COP', tipo: String(m.tipo), tipo_texto: bancosTipoTxt_(m),
    detalle: origen(m), monto: redondear_(m.monto, usdt ? 2 : 0), tasa: usdt && tasa ? redondear_(tasa, 2) : null, monto_cop: pesos_(m.monto_cop), saldo: null,
    conciliado: bool_(m.conciliado), ref_tipo: String(m.ref_tipo || ''), ref_id: String(m.ref_id || ''), equipo_id: origen.equipo(m), usuario: nombreUsuario_(m.usuario), anulable: bancosAnulable_(m),
    antes_del_saldo: !!(desde && f && f < desde) // anterior al saldo inicial: se ve, pero no mueve el saldo
  };
}

/**
 * getMovimientos {cuenta_id?, desde?, hasta?, tipo?, texto?, sin_conciliar?} → lo más reciente primero.
 * Con una cuenta, los valores van en su moneda y hay saldo corrido (null si todo el periodo es anterior a su saldo inicial).
 * Sin cuenta, van en pesos, sin saldos (sumar USDT de varias tasas no da un saldo real) y sin contar como entrada o salida lo que
 * pasó entre cuentas propias.
 */
function accionGetMovimientos_(data) {
  data = data || {};
  var cuenta = vacio_(data.cuenta_id) ? null : exigir_('cuentas', data.cuenta_id, 'la cuenta');
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  if (desde && hasta && desde > hasta) throw err_('VALIDATION', 'La fecha inicial es posterior a la final.');
  var cuentas = mapa_('cuentas'), origen = bancosOrigen_(), tipo = norm_(data.tipo), partes = norm_(data.texto).split(' ').filter(Boolean), pendientes = bool_(data.sin_conciliar);
  var dec = cuenta && monedaCuenta_(cuenta) === 'USDT' ? 2 : 0, saldo = cuenta ? num_(cuenta.saldo_inicial) : 0, anterior = saldo, entradas = 0, salidas = 0, out = [];

  filas_('movimientos_caja').filter(function (m) { return !bool_(m.anulado) && cuentas[m.cuenta_id] && (!cuenta || String(m.cuenta_id) === String(cuenta.id)); }).sort(porFecha_).forEach(function (m) {
    var f = soloFecha_(m.fecha) || '', c = cuentas[m.cuenta_id], inicio = soloFecha_(c.fecha_saldo) || '', cuentaSaldo = !(inicio && f && f < inicio);
    if (hasta && f > hasta) return;
    if (cuentaSaldo) saldo += num_(m.monto); // el saldo corrido se calcula con todos, antes de filtrar
    if (desde && f && f < desde) { anterior = saldo; return; }
    if ((tipo && m.tipo !== tipo) || (pendientes && bool_(m.conciliado))) return;
    var x = bancosMovimiento_(m, c, origen);
    if (partes.length) {
      var t = norm_([x.detalle, x.tipo_texto, x.cuenta, m.nota, x.usuario, Math.abs(x.monto), bancosDinero_(Math.abs(x.monto), x.moneda)].join(' '));
      if (!partes.every(function (p) { return t.indexOf(p) >= 0; })) return;
    }
    if (cuenta && cuentaSaldo) x.saldo = redondear_(saldo, dec);
    if (cuentaSaldo && (cuenta || tipo || BANCOS_INTERNOS.indexOf(m.tipo) < 0)) {
      var v = cuenta ? num_(m.monto) : pesos_(m.monto_cop);
      if (v > 0) entradas += v; else salidas -= v;
    }
    out.push(x);
  });
  var haySaldo = cuenta && !(hasta && hasta < soloFecha_(cuenta.fecha_saldo));
  return {
    saldo_anterior: haySaldo ? redondear_(anterior, dec) : null, movimientos: out.reverse(), entradas: redondear_(entradas, dec), salidas: redondear_(salidas, dec),
    saldo_final: haySaldo ? redondear_(saldo, dec) : null
  };
}

/** Un movimiento ya guardado, tal como lo ve la app. */
function bancosUno_(m) { return bancosMovimiento_(m, buscar_('cuentas', 'id', m.cuenta_id), bancosOrigen_()); }

/**
 * registrarMovimiento {cuenta_id, fecha?, tipo:'ingreso'|'retiro', monto, tasa?, nota, gmf?, concepto?}
 * Plata que entra o sale y no es venta, abono, compra ni gasto (aporte, retiro del socio…).
 * concepto 'comision' o '4x1000' es para completar la conciliación: son gastos, así que quedan en Gastos con su categoría.
 */
function accionRegistrarMovimiento_(data, usuario) {
  data = data || {};
  var concepto = norm_(data.concepto), esGasto = concepto === 'comision' || concepto === '4x1000', tipo = esGasto ? 'retiro' : norm_(data.tipo);
  if (tipo !== 'ingreso' && tipo !== 'retiro') throw err_('VALIDATION', 'Indique si la plata entró o salió.');
  var nota = textoDato_(data.nota, 200);
  if (!nota && !esGasto) throw err_('VALIDATION', 'Escriba de qué es (por ejemplo: aporte del socio).');
  return conLock_(function () {
    var c = cuentaActiva_(data.cuenta_id), usdt = monedaCuenta_(c) === 'USDT', fecha = fechaDato_(data.fecha), m;
    var monto = montoDato_(data.monto, 'el valor', { decimales: usdt ? 2 : 0 });
    if (esGasto) {
      var g = registrarGasto_({ fecha: fecha, descripcion: nota || (concepto === 'comision' ? 'Comisión bancaria' : '4x1000'), categoria: categoriaSistema_(concepto === 'comision' ? 'comision' : 'gmf'), monto: monto, cuenta_id: c.id, tasa: data.tasa, gmf: false }, usuario);
      m = filas_('movimientos_caja').filter(function (x) { return x.ref_tipo === 'gastos' && x.ref_id === g.id; })[0];
    } else {
      m = registrarCaja_({
        fecha: fecha, cuenta_id: c.id, tipo: tipo, monto: tipo === 'ingreso' ? monto : -monto, tasa: data.tasa, ref_tipo: 'bancos', nota: nota,
        gmf: data.gmf === undefined || data.gmf === null ? undefined : bool_(data.gmf)
      }, usuario);
      actualizar_('movimientos_caja', m, { ref_id: m.id }); // su propia referencia: así se anula solo y con su 4x1000
    }
    registrarBitacora_(usuario.email, 'registrarMovimiento', 'movimientos_caja', m.id, null, limpio_(m));
    return Object.assign(bancosUno_(m), { aviso: bancosAviso_([c.id], fecha) });
  });
}

/** trasladarDinero {origen_id, destino_id, fecha?, monto, nota?, gmf?}. Entre cuentas propias no cobra 4x1000 salvo que se pida. */
function accionTrasladarDinero_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var o = cuentaActiva_(data.origen_id), d = cuentaActiva_(data.destino_id), moneda = monedaCuenta_(o), fecha = fechaDato_(data.fecha), nota = textoDato_(data.nota, 200);
    if (o.id === d.id) throw err_('VALIDATION', 'Elija dos cuentas distintas.');
    if (moneda !== monedaCuenta_(d)) throw err_('VALIDATION', o.nombre + ' y ' + d.nombre + ' manejan monedas distintas. Use "Comprar o vender USDT".');
    var monto = montoDato_(data.monto, 'cuánto va a pasar', { decimales: moneda === 'USDT' ? 2 : 0 });
    // Los USDT pasan con lo que costaron, para que el costo promedio de la otra wallet quede bien.
    var tasa = moneda === 'USDT' ? saldosCuentas_(fecha)[o.id].costo_usdt_promedio || '' : '';
    var sale = registrarCaja_({ fecha: fecha, cuenta_id: o.id, tipo: 'traslado', monto: -monto, tasa: tasa, ref_tipo: 'traslado', nota: nota, gmf: bool_(data.gmf) }, usuario);
    actualizar_('movimientos_caja', sale, { ref_id: sale.id });
    registrarCaja_({ fecha: fecha, cuenta_id: d.id, tipo: 'traslado', monto: monto, tasa: tasa, ref_tipo: 'traslado', ref_id: sale.id, nota: nota, gmf: false }, usuario);
    registrarBitacora_(usuario.email, 'trasladarDinero', 'movimientos_caja', sale.id, null, { fecha: fecha, origen: o.nombre, destino: d.nombre, monto: monto, moneda: moneda, gmf: bool_(data.gmf), nota: nota });
    return { ok: true, ref: sale.id, aviso: bancosAviso_([o.id, d.id], fecha) };
  });
}

// ---------- Compra y venta de USDT ----------

function bancosOperacion_(r, cuentas) {
  var n = function (id) { return cuentas[String(id)] ? String(cuentas[String(id)].nombre) : ''; };
  return {
    id: r.id, fecha: soloFecha_(r.fecha) || '', tipo: norm_(r.tipo) === 'venta' ? 'venta' : 'compra', cuenta_id: r.cuenta_origen, cuenta: n(r.cuenta_origen), wallet_id: r.wallet_id, wallet: n(r.wallet_id),
    usdt: redondear_(r.usdt, 2), tasa: redondear_(r.tasa, 2), cop: pesos_(r.cop), tercero: String(r.proveedor_p2p || ''), nota: String(r.nota || ''), usuario: nombreUsuario_(r.usuario)
  };
}

/** registrarCompraUsdt {tipo:'compra'|'venta', fecha?, cuenta_id (pesos), wallet_id, usdt, tasa? | cop?, tercero?, nota?, gmf?}: mueve las dos cuentas o ninguna. */
function accionRegistrarCompraUsdt_(data, usuario) {
  data = data || {};
  var tipo = norm_(data.tipo || 'compra');
  if (tipo !== 'compra' && tipo !== 'venta') throw err_('VALIDATION', 'Indique si compró o vendió USDT.');
  return conLock_(function () {
    var c = cuentaActiva_(data.cuenta_id), w = cuentaActiva_(data.wallet_id), fecha = fechaDato_(data.fecha);
    if (monedaCuenta_(c) !== 'COP') throw err_('VALIDATION', 'Elija la cuenta en pesos ' + (tipo === 'compra' ? 'de donde salió' : 'a donde entró') + ' la plata.');
    if (monedaCuenta_(w) !== 'USDT') throw err_('VALIDATION', 'Elija la wallet de USDT.');
    var usdt = montoDato_(data.usdt, 'cuántos USDT', { decimales: 2 }), cop, tasa;
    if (!vacio_(data.cop)) {
      // Mandan los pesos que de verdad se movieron; la tasa sale de ahí.
      cop = montoDato_(data.cop, 'el valor en pesos');
      tasa = redondear_(cop / usdt, 8); // con 8 decimales, usdt × tasa vuelve a dar esos mismos pesos
      if (!tasaValida_(tasa)) throw err_('VALIDATION', 'Con esos valores cada USDT queda en ' + formatoPesos_(tasa) + '. Revise los USDT y los pesos.');
    } else {
      if (vacio_(data.tasa)) throw err_('VALIDATION', 'Escriba la tasa o el total en pesos.');
      tasa = tasaDato_(data.tasa);
      cop = Math.round(usdt * tasa);
    }
    var costo = saldosCuentas_(fecha)[w.id].costo_usdt_promedio, signo = tipo === 'compra' ? 1 : -1, id = siguienteId_('CD'), nota = textoDato_(data.nota, 200);
    var op = insertar_('compras_usdt', {
      id: id, fecha: fecha, cuenta_origen: c.id, wallet_id: w.id, usdt: usdt, tasa: redondear_(tasa, 2), cop: cop, proveedor_p2p: textoDato_(data.tercero, 120),
      tipo: tipo, usuario: usuario.email, nota: nota, anulado: false, creado: ahoraISO_()
    });
    var comun = { fecha: fecha, tipo: tipo === 'compra' ? 'compra_usdt' : 'venta_usdt', ref_tipo: 'compras_usdt', ref_id: id, nota: nota };
    registrarCaja_(Object.assign({ cuenta_id: c.id, monto: -signo * cop, gmf: data.gmf === undefined || data.gmf === null ? undefined : bool_(data.gmf) }, comun), usuario);
    registrarCaja_(Object.assign({ cuenta_id: w.id, monto: signo * usdt, tasa: tasa, gmf: false }, comun), usuario);
    registrarBitacora_(usuario.email, 'registrarCompraUsdt', 'compras_usdt', id, null, limpio_(op));
    var s = saldosCuentas_();
    return Object.assign(bancosOperacion_(op, mapa_('cuentas')), {
      saldo_wallet: s[w.id].saldo, costo_usdt_promedio: s[w.id].costo_usdt_promedio || null,
      diferencia_cop: tipo === 'venta' && costo ? cop - Math.round(usdt * costo) : null, // lo que se ganó o se perdió frente a lo que costaron
      aviso: bancosAviso_([c.id, w.id], fecha)
    });
  });
}

/** listarComprasUsdt {desde?, hasta?, cuenta_id? (la de pesos o la wallet)} → operaciones (la más reciente primero) y la tasa promedio de lo comprado. */
function accionListarComprasUsdt_(data) {
  data = data || {};
  var cuentaId = vacio_(data.cuenta_id) ? '' : exigir_('cuentas', data.cuenta_id, 'la cuenta').id;
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  var cuentas = mapa_('cuentas'), suma = { compra: { usdt: 0, cop: 0 }, venta: { usdt: 0, cop: 0 } };
  var ops = filas_('compras_usdt').filter(function (r) {
    var f = soloFecha_(r.fecha) || '';
    return !anulado_(r) && (!desde || f >= desde) && (!hasta || f <= hasta) && (!cuentaId || r.cuenta_origen === cuentaId || r.wallet_id === cuentaId);
  }).sort(porFecha_).map(function (r) {
    var o = bancosOperacion_(r, cuentas);
    suma[o.tipo].usdt += o.usdt; suma[o.tipo].cop += o.cop;
    return o;
  }).reverse();
  function promedio(s) { return s.usdt ? redondear_(s.cop / s.usdt, 2) : null; }
  return {
    operaciones: ops, usdt_comprado: redondear_(suma.compra.usdt, 2), cop_comprado: suma.compra.cop, tasa_promedio: promedio(suma.compra),
    usdt_vendido: redondear_(suma.venta.usdt, 2), cop_vendido: suma.venta.cop, tasa_promedio_venta: promedio(suma.venta)
  };
}

// ---------- Anular ----------

/** Quita el ajuste de una conciliación: el movimiento y, si fue una salida, su gasto. */
function bancosAnularAjuste_(conciliacionId) {
  var ids = {}, n = 0;
  anularCaja_('conciliaciones', conciliacionId).forEach(function (m) { ids[m.id] = true; n++; });
  if (n) filas_('gastos').forEach(function (g) { if (norm_(g.origen) === 'ajuste' && ids[g.ref_id] && !bool_(g.anulado)) actualizar_('gastos', g, { anulado: true }); });
}

/**
 * Con qué registrar otra vez, corregido, lo que se acaba de anular. null si no se registra a mano (un 4x1000, un ajuste). op: la compra de USDT, si es una.
 * gmf: si pagó 4x1000; null si el valor era tan pequeño que no alcanzaba a cobrarlo (escribió 100 y eran 100.000): entonces lo decide la cuenta.
 */
function bancosDatos_(m, grupo, op) {
  var pesos = op ? num_(op.cop) : Math.abs(num_(m.monto)), alcanza = Math.round(pesos * parametroNum_('gmf_4x1000', 0.004)) > 0;
  var gmf = grupo.some(function (x) { return x.tipo === 'gmf'; }) || (alcanza ? false : null);
  if (op) return Object.assign(bancosOperacion_(op, mapa_('cuentas')), { gmf: gmf });
  var d = { fecha: soloFecha_(m.fecha) || '', monto: Math.abs(num_(m.monto)), nota: String(m.nota || ''), gmf: gmf };
  if (m.tipo === 'traslado') {
    grupo.forEach(function (x) { if (x.tipo === 'traslado') d[num_(x.monto) < 0 ? 'origen_id' : 'destino_id'] = x.cuenta_id; });
    return d;
  }
  return m.tipo === 'ingreso' || m.tipo === 'retiro' ? Object.assign(d, { tipo: m.tipo, cuenta_id: m.cuenta_id, tasa: num_(m.tasa) || null }) : null;
}

/**
 * anularMovimiento {id, motivo, confirmar_conciliado?} → {ok, aviso, datos}: anula la operación completa (las dos patas y su 4x1000).
 * id: el de un movimiento o el de una compra de USDT (la lista de compras no trae el del movimiento). Lo que nació en otra parte dice dónde se anula.
 */
function accionAnularMovimiento_(data, usuario) {
  data = data || {};
  var motivo = textoDato_(data.motivo, 200);
  if (!motivo) throw err_('VALIDATION', 'Escriba por qué lo anula.');
  return conLock_(function () {
    var vivos = filas_('movimientos_caja').filter(function (x) { return !bool_(x.anulado); }), op = vacio_(data.id) ? null : buscar_('compras_usdt', 'id', data.id), m;
    if (op) {
      if (anulado_(op)) throw err_('VALIDATION', 'Esa ' + (norm_(op.tipo) === 'venta' ? 'venta' : 'compra') + ' de USDT ya estaba anulada.');
      m = vivos.filter(function (x) { return x.ref_tipo === 'compras_usdt' && String(x.ref_id) === String(op.id); })[0];
      if (!m) { // cargada como historia, sin mover ninguna cuenta: solo sale de la lista
        var copia = limpio_(op);
        actualizar_('compras_usdt', op, { anulado: true });
        registrarBitacora_(usuario.email, 'anularMovimiento', 'compras_usdt', op.id, copia, Object.assign(limpio_(op), { motivo: motivo }));
        return { ok: true, aviso: '', datos: bancosDatos_(null, [], op) };
      }
    } else {
      m = exigir_('movimientos_caja', data.id, 'el movimiento');
      if (bool_(m.anulado)) throw err_('VALIDATION', 'Ese movimiento ya estaba anulado.');
    }
    if (!bancosAnulable_(m)) {
      var d = BANCOS_DONDE[m.tipo];
      throw err_('VALIDATION', d ? 'Este movimiento viene de ' + d[0] + '. Anúlelo en ' + d[1] + ' y aquí se corrige solo.' : 'Este movimiento nació en otra parte de la app. Anúlelo allá y aquí se corrige solo.');
    }
    var suelto = m.tipo === 'gmf' || vacio_(m.ref_tipo), ids = {};
    var grupo = suelto ? [m] : vivos.filter(function (x) { return x.ref_tipo === m.ref_tipo && String(x.ref_id) === String(m.ref_id); });
    grupo.forEach(function (x) { ids[x.id] = true; });
    grupo = grupo.concat(vivos.filter(function (x) { return x.tipo === 'gmf' && x.ref_tipo === 'movimientos_caja' && ids[x.ref_id]; }));
    if (grupo.some(function (x) { return bool_(x.conciliado); }) && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', 'Este movimiento ya está conciliado con el banco. Si lo anula, esa conciliación deja de cuadrar. ¿Anularlo?');
    }
    var antes = limpio_(m), cuentas = grupo.map(function (x) { return x.cuenta_id; });
    if (m.tipo === 'gmf') {
      actualizar_('movimientos_caja', m, { anulado: true });
      filas_('gastos').forEach(function (g) { if (g.origen === 'gmf' && String(g.ref_id) === String(m.ref_id) && !bool_(g.anulado)) actualizar_('gastos', g, { anulado: true }); });
    } else {
      if (vacio_(m.ref_tipo)) actualizar_('movimientos_caja', m, { ref_tipo: 'bancos', ref_id: m.id }); // sin referencia, anularCaja_ se llevaría todos los que no la tengan
      if (m.ref_tipo === 'conciliaciones') bancosAnularAjuste_(m.ref_id);
      else anularCaja_(m.ref_tipo, m.ref_id);
      if (m.ref_tipo === 'compras_usdt') op = buscar_('compras_usdt', 'id', m.ref_id);
      if (op) actualizar_('compras_usdt', op, { anulado: true });
    }
    registrarBitacora_(usuario.email, 'anularMovimiento', 'movimientos_caja', m.id, antes, Object.assign(limpio_(m), { motivo: motivo, movimientos_anulados: grupo.length }));
    return { ok: true, aviso: bancosAviso_(cuentas, ''), datos: bancosDatos_(m, grupo, op) };
  });
}

// ---------- Conciliación ----------

/** Movimientos vivos de la cuenta que cuentan para el saldo hasta `fecha`: {saldo (inicial + conciliados), pendientes:[filas]}. */
function bancosCorte_(c, fecha) {
  var desde = soloFecha_(c.fecha_saldo) || '', r = { saldo: num_(c.saldo_inicial), pendientes: [] };
  filas_('movimientos_caja').forEach(function (m) {
    var f = soloFecha_(m.fecha) || '';
    if (String(m.cuenta_id) !== String(c.id) || bool_(m.anulado) || (desde && f && f < desde) || f > fecha) return;
    if (bool_(m.conciliado)) r.saldo += num_(m.monto); else r.pendientes.push(m);
  });
  return r;
}

/**
 * Conciliación con las columnas del contrato. diferencia es la de hoy; diferencia_guardada, la del día en que se hizo.
 * ultimas = bancosUltimas_() (solo la última de cada cuenta se puede deshacer); estados = bancosEstados_().
 */
function bancosConciliacion_(r, cuentas, ultimas, estados) {
  var c = cuentas[String(r.cuenta_id)], hoy = estados[r.id] || { diferencia: num_(r.diferencia), anulados: 0, ajuste: null, ajuste_anulado: false };
  return {
    id: r.id, fecha: soloFecha_(r.fecha) || '', cuenta_id: r.cuenta_id, cuenta: c ? String(c.nombre) : '', moneda: c ? monedaCuenta_(c) : 'COP', saldo_banco: num_(r.saldo_banco), saldo_sistema: num_(r.saldo_sistema),
    diferencia: hoy.diferencia, diferencia_guardada: num_(r.diferencia), anulados: hoy.anulados, conciliados: vacio_(r.movimientos) ? 0 : String(r.movimientos).split(',').length,
    ajuste: hoy.ajuste, ajuste_anulado: hoy.ajuste_anulado,
    usuario: nombreUsuario_(r.usuario), nota: String(r.nota || ''), ultima: !!ultimas[r.cuenta_id] && ultimas[r.cuenta_id].id === r.id
  };
}

/** getConciliacion {cuenta_id, fecha} → lo que falta por marcar hasta esa fecha (lo más reciente primero). */
function accionGetConciliacion_(data) {
  data = data || {};
  var c = exigir_('cuentas', data.cuenta_id, 'la cuenta'), fecha = fechaDato_(data.fecha, 'del extracto'), dec = monedaCuenta_(c) === 'USDT' ? 2 : 0;
  var corte = bancosCorte_(c, fecha), origen = bancosOrigen_(), cx = bancosContexto_(), ultima = cx.ultimas[c.id];
  return {
    cuenta: bancosCuenta_(c, cx), fecha: fecha, saldo_sistema: saldosCuentas_(fecha)[c.id].saldo, saldo_conciliado: redondear_(corte.saldo, dec),
    pendientes: corte.pendientes.sort(porFecha_).reverse().map(function (m) { return bancosMovimiento_(m, c, origen); }),
    ultima: ultima ? bancosConciliacion_(ultima, mapa_('cuentas'), cx.ultimas, cx.estados) : null
  };
}

/** conciliar {cuenta_id, fecha, saldo_banco, movimientos:[ids], ajustar?, nota?, confirmar_diferencia?}. Los ids son los que aparecen en el extracto. */
function accionConciliar_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = cuentaActiva_(data.cuenta_id), moneda = monedaCuenta_(c), usdt = moneda === 'USDT', dec = usdt ? 2 : 0, desde = soloFecha_(c.fecha_saldo) || '';
    var fecha = fechaDato_(data.fecha, 'del extracto'), banco = bancosSaldo_(data.saldo_banco, 'el saldo que dice el banco', moneda), nota = textoDato_(data.nota, 200), previa = bancosUltimas_()[c.id];
    if (desde && fecha < desde) throw err_('VALIDATION', 'El saldo inicial de ' + c.nombre + ' es del ' + bancosFecha_(desde) + '. Elija esa fecha o una posterior.');
    if (previa && fecha < soloFecha_(previa.fecha)) throw err_('VALIDATION', 'Ya concilió ' + c.nombre + ' hasta el ' + bancosFecha_(soloFecha_(previa.fecha)) + '. Elija esa fecha o una posterior, o deshaga esa conciliación.');

    var pedidos = {}, corte = bancosCorte_(c, fecha), saldo = corte.saldo;
    (Array.isArray(data.movimientos) ? data.movimientos : []).forEach(function (id) { pedidos[String(id)] = true; });
    var marcados = corte.pendientes.filter(function (m) { return pedidos[String(m.id)]; }), perdidos = Object.keys(pedidos).length - marcados.length;
    if (perdidos) {
      throw err_('CONFLICT', (perdidos === 1 ? 'Uno de los movimientos marcados ya no está pendiente' : perdidos + ' de los movimientos marcados ya no están pendientes') + ' (se anuló, se cambió o ya se concilió). Cargue la lista otra vez y revise.');
    }
    if (marcados.length > BANCOS_MAX_CONCILIAR) throw err_('VALIDATION', 'Son demasiados movimientos para una sola conciliación. Elija una fecha anterior y hágalo por partes.');
    marcados.forEach(function (m) { saldo += num_(m.monto); });
    saldo = redondear_(saldo, dec);

    var dif = redondear_(banco - saldo, dec), ajustar = bool_(data.ajustar) && dif !== 0;
    if (dif && !bool_(data.confirmar_diferencia)) {
      pedirConfirmacion_('confirmar_diferencia', ajustar
        ? 'Se va a crear un ajuste de ' + bancosDinero_(Math.abs(dif), moneda) + (dif > 0 ? ' como entrada de plata' : ' como gasto ("Ajustes de caja")') + ' para que ' + c.nombre + ' cuadre con el banco. ' +
          (desde ? 'Hágalo solo si ya buscó la diferencia.' : 'Ojo: ' + c.nombre + ' no tiene saldo inicial. Lo normal es ponerlo primero en Medios de pago, no crear un ajuste.') + ' ¿Crear el ajuste?'
        : (dif > 0 ? 'El banco tiene ' + bancosDinero_(dif, moneda) + ' más que lo marcado.' : 'El banco tiene ' + bancosDinero_(-dif, moneda) + ' menos que lo marcado.') + ' ¿Guardar así, con esa diferencia?');
    }

    var id = siguienteId_('CL'), sistema = saldosCuentas_(fecha)[c.id].saldo, ajuste = null;
    marcados.forEach(function (m) { actualizar_('movimientos_caja', m, { conciliado: true }); });
    if (ajustar) {
      ajuste = registrarCaja_({ fecha: fecha, cuenta_id: c.id, tipo: 'ajuste', monto: dif, tasa: usdt ? saldosCuentas_(fecha)[c.id].costo_usdt_promedio || '' : '', ref_tipo: 'conciliaciones', ref_id: id, nota: nota, gmf: false }, usuario);
      actualizar_('movimientos_caja', ajuste, { conciliado: true });
      if (dif < 0) { // lo que falta es plata perdida: cuenta como gasto (sin otra salida de caja, que ya es el ajuste)
        var g = registrarGasto_({ fecha: fecha, descripcion: 'Ajuste de conciliación de ' + c.nombre, categoria: categoriaSistema_('ajuste'), monto: -pesos_(ajuste.monto_cop), origen: 'ajuste', ref_id: ajuste.id }, usuario);
        actualizar_('gastos', g, { cuenta_id: c.id });
      }
      saldo = redondear_(saldo + dif, dec);
      sistema = redondear_(sistema + dif, dec);
      dif = 0;
    }
    var fila = insertar_('conciliaciones', {
      id: id, fecha: fecha, cuenta_id: c.id, saldo_banco: banco, saldo_sistema: sistema, diferencia: dif, movimientos: marcados.map(function (m) { return m.id; }).join(','),
      ajuste_id: ajuste ? ajuste.id : '', usuario: usuario.email, nota: nota, creado: ahoraISO_(), anulada: false
    });
    registrarBitacora_(usuario.email, 'conciliar', 'conciliaciones', id, null, limpio_(fila));
    return {
      id: id, fecha: fecha, cuenta: String(c.nombre), saldo_banco: banco, saldo_conciliado: saldo, diferencia: dif, conciliados: marcados.length,
      ajuste: ajuste ? num_(ajuste.monto) : null, sin_marcar: corte.pendientes.length - marcados.length
    };
  });
}

/** listarConciliaciones {cuenta_id?} → la más reciente primero. */
function accionListarConciliaciones_(data) {
  var cuentaId = String((data && data.cuenta_id) || ''), cuentas = mapa_('cuentas'), ultimas = bancosUltimas_(), estados = bancosEstados_();
  return filas_('conciliaciones').filter(function (r) { return !anulado_(r) && (!cuentaId || String(r.cuenta_id) === cuentaId); }).sort(porFecha_).reverse()
    .map(function (r) { return bancosConciliacion_(r, cuentas, ultimas, estados); });
}

/** anularConciliacion {id}: deshace la última de la cuenta. Sus movimientos quedan otra vez pendientes y su ajuste se anula. */
function accionAnularConciliacion_(data, usuario) {
  return conLock_(function () {
    var r = exigir_('conciliaciones', data && data.id, 'la conciliación');
    if (anulado_(r)) throw err_('VALIDATION', 'Esa conciliación ya estaba deshecha.');
    var ultima = bancosUltimas_()[r.cuenta_id], c = buscar_('cuentas', 'id', r.cuenta_id), antes = limpio_(r);
    if (ultima.id !== r.id) throw err_('CONFLICT', 'Solo se puede deshacer la última conciliación de ' + (c ? c.nombre : 'la cuenta') + ' (la del ' + bancosFecha_(soloFecha_(ultima.fecha)) + ').');
    var movs = mapa_('movimientos_caja');
    if (!vacio_(r.movimientos)) {
      String(r.movimientos).split(',').forEach(function (id) { var m = movs[id]; if (m && bool_(m.conciliado)) actualizar_('movimientos_caja', m, { conciliado: false }); });
    }
    if (!vacio_(r.ajuste_id)) bancosAnularAjuste_(r.id);
    actualizar_('conciliaciones', r, { anulada: true });
    registrarBitacora_(usuario.email, 'anularConciliacion', 'conciliaciones', r.id, antes, limpio_(r));
    return { ok: true };
  });
}
