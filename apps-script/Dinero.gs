/**
 * JOTA - Núcleo del dinero: medios de pago (cuentas), movimientos de caja, 4x1000 y gastos.
 * Lo usan ventas, abonos, compras, gastos, préstamos y bancos. Todo se llama dentro de conLock_().
 *
 * Reglas:
 * - movimientos_caja.monto lleva signo y va en la moneda de la cuenta (+ entra, − sale). monto_cop es su valor en pesos.
 * - Nada se borra: se marca anulado=TRUE y deja de contar.
 * - Saldo = saldo_inicial + movimientos con fecha igual o posterior a fecha_saldo (el saldo inicial es "al empezar ese día").
 * - Si la cuenta cobra 4x1000 (gmf), cada salida genera su movimiento "gmf" y su gasto financiero.
 */

/** Medios de pago activos que ven los dos roles (sin saldos). La llave es medio_id = cuentas.id. */
function accionMediosPago_() {
  return filas_('cuentas').filter(function (c) { return vacio_(c.activa) || bool_(c.activa); }).map(function (c) {
    return { medio_id: c.id, nombre: c.nombre, moneda: monedaCuenta_(c), tipo: bancosTipo_(c) };
  });
}

function monedaCuenta_(c) { return String(c.moneda).trim().toUpperCase() === 'USDT' ? 'USDT' : 'COP'; }

/** Cuenta activa por id, o error. */
function cuentaActiva_(id) {
  var c = exigir_('cuentas', id, 'el medio de pago');
  if (!vacio_(c.activa) && !bool_(c.activa)) throw err_('VALIDATION', 'El medio de pago ' + c.nombre + ' está inactivo.');
  return c;
}

/** Tasa pesos/USDT enviada por la app; vacía = la vigente. */
function tasaDato_(v) {
  if (vacio_(v)) return tasaVigente_().valor;
  var t = num_(v);
  if (!tasaValida_(t)) throw err_('VALIDATION', 'La tasa debe estar entre ' + formatoPesos_(TASA_MIN) + ' y ' + formatoPesos_(TASA_MAX) + ' pesos por USDT.');
  return t;
}

/** '1.250,50 USDT' */
function formatoUsdt_(n) {
  var p = String(redondear_(Math.abs(num_(n)), 2)).split('.');
  return (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + (p[1] + '0').slice(0, 2) : '') + ' USDT';
}

/**
 * Registra un movimiento de caja.
 * m: {fecha, cuenta_id, tipo, monto (con signo, en la moneda de la cuenta), tasa? (si es USDT), ref_tipo, ref_id, nota,
 *     monto_cop? (si es USDT: lo que vale en pesos la operación, cuando no es justo monto × tasa),
 *     gmf? (true/false para forzar u omitir el 4x1000; si falta, lo decide la cuenta)}
 * tipos: abono, devolucion_cliente, pago_proveedor, gasto, gmf, compra_usdt, venta_usdt, traslado, prestamo, reparacion, ingreso, retiro, ajuste.
 */
function registrarCaja_(m, usuario) {
  var c = cuentaActiva_(m.cuenta_id);
  var usdt = monedaCuenta_(c) === 'USDT';
  var monto = redondear_(m.monto, usdt ? 6 : 0);
  if (!monto) throw err_('VALIDATION', 'El movimiento de caja no puede ser cero.');
  var tasa = usdt ? tasaDato_(m.tasa) : '';
  var cop = !usdt ? monto : (monto < 0 ? -1 : 1) * (vacio_(m.monto_cop) ? Math.round(Math.abs(monto) * tasa) : pesos_(m.monto_cop)); // igual que el gasto, el pago o el abono que la causa
  var mov = insertar_('movimientos_caja', {
    id: siguienteId_('MC'), fecha: m.fecha || hoyISO_(), cuenta_id: c.id, tipo: m.tipo, monto: monto,
    ref_tipo: m.ref_tipo || '', ref_id: m.ref_id || '', nota: m.nota || '',
    tasa: tasa, monto_cop: cop,
    usuario: usuario.email, conciliado: false, anulado: false, creado: ahoraISO_()
  });
  var cobra = m.gmf === undefined || m.gmf === null ? bool_(c.gmf) : m.gmf === true;
  if (monto < 0 && cobra && !usdt && m.tipo !== 'gmf') registrarGmf_(mov, usuario);
  return mov;
}

/** 4x1000 de una salida: movimiento de caja "gmf" + gasto financiero, ligados a la salida. */
function registrarGmf_(mov, usuario) {
  var valor = Math.round(Math.abs(num_(mov.monto)) * parametroNum_('gmf_4x1000', 0.004));
  if (valor <= 0) return null;
  var g = insertar_('movimientos_caja', {
    id: siguienteId_('MC'), fecha: mov.fecha, cuenta_id: mov.cuenta_id, tipo: 'gmf', monto: -valor,
    ref_tipo: 'movimientos_caja', ref_id: mov.id, nota: '4x1000', tasa: '', monto_cop: -valor,
    usuario: usuario.email, conciliado: false, anulado: false, creado: ahoraISO_()
  });
  var cat = categoriaSistema_('gmf');
  insertar_('gastos', {
    id: siguienteId_('GA'), fecha: mov.fecha, descripcion: '4x1000', clase: cat.clase, subcategoria: cat.nombre, valor: valor,
    cuenta_id: mov.cuenta_id, usuario: usuario.email, categoria_id: cat.id, moneda: 'COP', monto_moneda: valor, tasa: '',
    origen: 'gmf', ref_id: mov.id, anulado: false, creado: ahoraISO_()
  });
  return g;
}

/** Anula los movimientos de caja de una referencia (y su 4x1000). Devuelve los anulados. */
function anularCaja_(refTipo, refId) {
  if (vacio_(refTipo) || vacio_(refId)) throw new Error('anularCaja_ necesita saber de qué documento es el movimiento.'); // sin referencia anularía lo que no es
  var todos = filas_('movimientos_caja');
  var mios = todos.filter(function (m) { return m.ref_tipo === refTipo && String(m.ref_id) === String(refId) && !bool_(m.anulado); });
  mios.slice().forEach(function (m) {
    todos.forEach(function (g) {
      if (g.tipo === 'gmf' && g.ref_tipo === 'movimientos_caja' && String(g.ref_id) === String(m.id) && !bool_(g.anulado)) mios.push(g);
    });
  });
  var ids = {};
  mios.forEach(function (m) { ids[m.id] = true; actualizar_('movimientos_caja', m, { anulado: true }); });
  if (mios.length) {
    filas_('gastos').forEach(function (g) {
      if (g.origen === 'gmf' && ids[g.ref_id] && !bool_(g.anulado)) actualizar_('gastos', g, { anulado: true });
    });
  }
  return mios;
}

/** ¿Alguno de los movimientos de esta referencia, o su 4x1000, ya está conciliado con el banco? */
function cajaConciliada_(refTipo, refId) {
  var vivos = filas_('movimientos_caja').filter(function (m) { return !bool_(m.anulado); }), suyos = {};
  vivos.forEach(function (m) { if (m.ref_tipo === refTipo && String(m.ref_id) === String(refId)) suyos[m.id] = true; });
  return vivos.some(function (m) { return bool_(m.conciliado) && (suyos[m.id] || (m.ref_tipo === 'movimientos_caja' && suyos[m.ref_id])); });
}

/**
 * Saldos de todas las cuentas: {cuenta_id: {cuenta, moneda, saldo, saldo_cop, costo_usdt_promedio, desde, entradas, salidas, movimientos, sin_conciliar}}.
 * @param {string=} hasta  'yyyy-mm-dd' (incluido) para el saldo a una fecha.
 */
function saldosCuentas_(hasta) {
  var out = {};
  filas_('cuentas').forEach(function (c) {
    var usdt = monedaCuenta_(c) === 'USDT';
    out[c.id] = {
      cuenta: c, moneda: usdt ? 'USDT' : 'COP', saldo: num_(c.saldo_inicial), desde: soloFecha_(c.fecha_saldo) || '',
      costo_usdt_promedio: usdt ? num_(c.tasa_inicial) : 0, entradas: 0, salidas: 0, movimientos: 0, sin_conciliar: 0
    };
  });
  filas_('movimientos_caja').filter(function (m) { return !bool_(m.anulado); }).sort(porFecha_).forEach(function (m) {
    var o = out[m.cuenta_id], f = soloFecha_(m.fecha) || '';
    if (!o || (o.desde && f && f < o.desde) || (hasta && f > hasta)) return;
    var monto = num_(m.monto);
    if (o.moneda === 'USDT' && monto > 0 && num_(m.tasa) > 0) {
      var base = Math.max(o.saldo, 0);
      o.costo_usdt_promedio = base + monto > 0 && o.costo_usdt_promedio > 0 ? (base * o.costo_usdt_promedio + monto * num_(m.tasa)) / (base + monto) : num_(m.tasa);
    }
    o.saldo += monto;
    if (monto > 0) o.entradas += monto; else o.salidas -= monto;
    o.movimientos++;
    if (!bool_(m.conciliado)) o.sin_conciliar++;
  });
  var tasa = tasaVigente_().valor;
  Object.keys(out).forEach(function (k) {
    var o = out[k], d = o.moneda === 'USDT' ? 2 : 0;
    ['saldo', 'entradas', 'salidas', 'costo_usdt_promedio'].forEach(function (c) { o[c] = redondear_(o[c], c === 'costo_usdt_promedio' ? 2 : d); });
    o.saldo_cop = o.moneda === 'USDT' ? Math.round(o.saldo * tasa) : o.saldo;
  });
  return out;
}

// ---------- Gastos (núcleo) ----------

/** Categorías que usa el propio sistema. Si el dueño las renombra se respetan (se guarda su id en parametros). */
var CATEGORIAS_SISTEMA = {
  gmf: { clave: 'categoria_gmf', nombre: '4x1000', clase: 'financiero' },
  interes: { clave: 'categoria_interes', nombre: 'Intereses de préstamos', clase: 'financiero' },
  ajuste: { clave: 'categoria_ajuste', nombre: 'Ajustes de caja', clase: 'operativo' },
  comision: { clave: 'categoria_comision', nombre: 'Comisiones bancarias', clase: 'financiero' },
  baja: { clave: 'categoria_baja', nombre: 'Pérdidas y siniestros', clase: 'operativo' }
};

function categoriaSistema_(cual) {
  var def = CATEGORIAS_SISTEMA[cual];
  var id = parametroTexto_(def.clave);
  var c = id ? buscar_('categorias_gasto', 'id', id) : null;
  if (c) return c;
  filas_('categorias_gasto').forEach(function (x) { if (!c && norm_(x.nombre) === norm_(def.nombre) && norm_(x.clase) === def.clase) c = x; });
  if (!c) c = insertar_('categorias_gasto', { id: siguienteId_('CG'), nombre: def.nombre, clase: def.clase, activa: true });
  fijarParametro_(def.clave, c.id, 'Categoría de gasto que usa el sistema para "' + def.nombre + '"');
  return c;
}

/**
 * Registra un gasto y, si trae medio de pago, su salida de caja.
 * g: {fecha, descripcion, categoria (fila de categorias_gasto), monto (en la moneda de la cuenta; en pesos si no hay cuenta),
 *     cuenta_id?, tasa?, origen? ('manual' por defecto), ref_id?, gmf?}
 */
function registrarGasto_(g, usuario) {
  var c = vacio_(g.cuenta_id) ? null : cuentaActiva_(g.cuenta_id);
  var usdt = !!c && monedaCuenta_(c) === 'USDT';
  var tasa = usdt ? tasaDato_(g.tasa) : '';
  var valor = usdt ? Math.round(g.monto * tasa) : Math.round(g.monto);
  var fila = insertar_('gastos', {
    id: siguienteId_('GA'), fecha: g.fecha || hoyISO_(), descripcion: g.descripcion || g.categoria.nombre,
    clase: norm_(g.categoria.clase), subcategoria: g.categoria.nombre, valor: valor, cuenta_id: c ? c.id : '', usuario: usuario.email,
    categoria_id: g.categoria.id, moneda: usdt ? 'USDT' : 'COP', monto_moneda: g.monto, tasa: tasa,
    origen: g.origen || 'manual', ref_id: g.ref_id || '', anulado: false, creado: ahoraISO_()
  });
  if (c) {
    registrarCaja_({ fecha: fila.fecha, cuenta_id: c.id, tipo: 'gasto', monto: -Math.abs(g.monto), tasa: tasa, ref_tipo: 'gastos', ref_id: fila.id, nota: fila.descripcion, gmf: g.gmf }, usuario);
  }
  return fila;
}

/** Anula un gasto y su salida de caja. */
function anularGasto_(fila) {
  actualizar_('gastos', fila, { anulado: true });
  anularCaja_('gastos', fila.id);
  return fila;
}
