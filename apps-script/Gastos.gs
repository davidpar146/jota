/**
 * JOTA - Gastos y categorías de gasto. Todo es solo del administrador.
 * El núcleo (Dinero.gs) registra y anula; aquí se listan, se corrigen, se reclasifican y se manejan las categorías.
 *
 * - Un gasto sale de una cuenta (mueve la caja y, si la cuenta lo cobra, paga 4x1000) o no tiene cuenta (solo queda anotado).
 * - Corregir un gasto conserva su id y rehace su salida de caja: los saldos quedan como si se hubiera registrado bien desde el principio.
 *   Si solo cambian la descripción o la categoría la caja no se toca, para no perder lo que ya estaba conciliado.
 * - Los gastos que crea la app (4x1000, intereses, ajustes, bajas) se ven en la lista pero aquí no se cambian: se corrige lo que los causó.
 * - Un gasto que todavía no se ha pagado va con su deuda de Compras › Por pagar (origen 'por_pagar', ref_id = la deuda). Cuenta en la ganancia desde su fecha
 *   y no mueve la caja: la mueve cada pago de la deuda. Su fecha, su nombre y lo que vale son los de la deuda; aquí solo queda su categoría.
 * - Cada gasto guarda también la clase y el nombre de su categoría (así la hoja se entiende sola): si cambia la categoría, cambian sus gastos.
 *
 * gasto = {id, fecha, descripcion, clase, clase_nombre, categoria_id, categoria, valor (pesos), moneda, monto_moneda, tasa, cuenta_id, cuenta, origen, origen_texto,
 *          viene_de (qué lo causó), ref_tipo, ref_id, corregir_en, editable, revisar, conciliado,
 *          gmf_cop (4x1000 que pagó; null si dice de qué cuenta salió pero su salida no está en la caja), usuario, creado,
 *          pago (null, o cómo va el de uno que quedó por pagar: gastosPago_)}
 */

function accionesGastos_() {
  return {
    listarGastos: { fn: accionListarGastos_, roles: SOLO_ADMIN },
    guardarGasto: { fn: accionGuardarGasto_, roles: SOLO_ADMIN },
    eliminarGasto: { fn: accionEliminarGasto_, roles: SOLO_ADMIN },
    restaurarGasto: { fn: accionRestaurarGasto_, roles: SOLO_ADMIN },
    reclasificarGastos: { fn: accionReclasificarGastos_, roles: SOLO_ADMIN },
    listarCategorias: { fn: accionListarCategorias_, roles: SOLO_ADMIN },
    guardarCategoria: { fn: accionGuardarCategoria_, roles: SOLO_ADMIN },
    eliminarCategoria: { fn: accionEliminarCategoria_, roles: SOLO_ADMIN }
  };
}

/** Gastos que crea la app: su etiqueta y qué hacer para corregirlos. */
var GASTOS_AUTOMATICOS = {
  gmf: { nombre: '4x1000', corregir: 'Corrija o elimine la salida que lo causó y el 4x1000 cambia solo.' },
  interes: { nombre: 'Interés de préstamo', corregir: 'Corrija el pago en Finanzas › Plan de capital.' },
  ajuste: { nombre: 'Ajuste de caja', corregir: 'Corríjalo en Finanzas › Bancos y caja.' },
  baja: { nombre: 'Equipo dado de baja', corregir: 'Vuelva a dejar el equipo disponible y el gasto se quita solo.' },
  por_pagar: { nombre: 'Cuenta por pagar', corregir: 'Corríjalo en Compras › Por pagar.' }
};
/** Qué salida pagó un 4x1000, según el tipo de movimiento de caja. */
var GASTOS_SALIDAS = {
  gasto: 'Del gasto', devolucion_cliente: 'De una devolución a un cliente', pago_proveedor: 'De un pago en Por pagar', compra_usdt: 'De una compra de USDT', prestamo: 'De un pago del préstamo',
  reparacion: 'De un servicio técnico', retiro: 'De un retiro', traslado: 'De un traslado entre cuentas', ajuste: 'De un ajuste de caja'
};
/** Para qué usa la app cada categoría propia (CATEGORIAS_SISTEMA). */
var GASTOS_USOS = {
  gmf: 'el 4x1000 de las cuentas', interes: 'los intereses de los préstamos', ajuste: 'los ajustes al conciliar', comision: 'las comisiones del banco', baja: 'los equipos perdidos o dañados'
};

// ---------- Ayudas ----------

/** Quién creó el gasto: 'manual', 'migracion' (carga inicial), 'por_pagar' (el de una deuda) o, si lo creó la app, 'gmf', 'interes', 'ajuste', 'baja'… */
function gastosOrigen_(g) {
  if (!vacio_(g.origen)) return norm_(g.origen);
  return norm_(g.usuario) === 'migracion' ? 'migracion' : 'manual';
}

/** ¿Se puede cambiar aquí? Los que nacen de otro registro (tienen ref_id) se corrigen donde nacieron. */
function gastosEditable_(g) {
  var o = gastosOrigen_(g);
  return (o === 'manual' || o === 'migracion') && vacio_(g.ref_id);
}

function gastosClaseNombre_(id) {
  var n = '';
  CLASES_GASTO.forEach(function (c) { if (c.id === id) n = c.nombre; });
  return n;
}

/** Clase de un gasto: manda la de su categoría; si no tiene, la que trae escrita. */
function gastosClase_(g, cat) {
  var k = norm_(cat ? cat.clase : g.clase);
  return gastosClaseNombre_(k) ? k : 'operativo';
}

function gastosCategoriaActiva_(c) { return vacio_(c.activa) || bool_(c.activa); }

function gastosNombreCategoria_(c) { return String(c.nombre).trim(); }

/** Todavía hay que clasificarlo: no tiene categoría o fecha, o quedó en "Sin soporte (revisar)" al cargar los datos iniciales. */
function gastosPorRevisar_(g, cat) {
  return gastosEditable_(g) && (!cat || !soloFecha_(g.fecha) || norm_(cat.nombre).indexOf('revisar') !== -1);
}

/**
 * Lee una sola vez lo necesario para mostrar gastos: categorías, cuentas, la salida de caja de cada gasto y el 4x1000 de cada salida.
 * soloNuevos: al registrar uno nuevo basta con los movimientos que siguen en memoria; así no hay que leer toda la caja.
 */
function gastosContexto_(soloNuevos) {
  var cx = { categorias: mapa_('categorias_gasto'), cuentas: mapa_('cuentas'), movs: {}, salida: {}, gmf: {} };
  (soloNuevos ? tablaLigera_('movimientos_caja').nuevas : filas_('movimientos_caja')).forEach(function (m) {
    cx.movs[m.id] = m;
    if (bool_(m.anulado)) return;
    if (m.ref_tipo === 'gastos') cx.salida[m.ref_id] = m;
    else if (m.tipo === 'gmf' && m.ref_tipo === 'movimientos_caja') cx.gmf[m.ref_id] = m;
  });
  return cx;
}

/** ¿La salida de este gasto, o su 4x1000, ya está conciliada con el banco? */
function gastosConciliado_(g, cx) {
  var m = cx.salida[g.id];
  return !!m && (bool_(m.conciliado) || (!!cx.gmf[m.id] && bool_(cx.gmf[m.id].conciliado)));
}

/** Qué causó un gasto de la app: {texto, ref_tipo, ref_id}. Para el 4x1000, la salida que lo pagó. */
function gastosVieneDe_(g, cx) {
  var id = vacio_(g.ref_id) ? '' : String(g.ref_id), r = { texto: '', ref_tipo: PREFIJOS[id.split('-')[0]] || '', ref_id: id };
  var m = gastosOrigen_(g) === 'gmf' ? cx.movs[id] : null;
  if (!m) return r;
  r.texto = (GASTOS_SALIDAS[m.tipo] || 'De una salida') + (vacio_(m.nota) ? '' : ' "' + String(m.nota).trim() + '"') + ' por ' + formatoPesos_(Math.abs(num_(m.monto)));
  if (!vacio_(m.ref_id)) { r.ref_tipo = String(m.ref_tipo); r.ref_id = String(m.ref_id); }
  return r;
}

/**
 * Cómo va el pago de un gasto que quedó por pagar: {cxp_id, estado: 'pendiente'|'parcial'|'pagada', texto, proveedor_id, proveedor, vence, moneda, pagado, pendiente
 * (en la moneda de la deuda), pendiente_cop (a la tasa de hoy)}. null en los demás. Las deudas solo se leen si hay alguno.
 */
function gastosPago_(g, cx) {
  if (gastosOrigen_(g) !== 'por_pagar') return null;
  var d = cx.deudas = cx.deudas || { de: mapa_('cuentas_por_pagar'), terceros: mapa_('terceros'), tasa: tasaVigente_().valor, pagosDe: grupos_('pagos_proveedor', 'cxp_id') };
  var c = d.de[String(g.ref_id)], t = c ? d.terceros[String(c.proveedor_id)] : null, x = c ? calcularCxp_(c, d) : null;
  if (!c) return null;
  var estado = x.pendiente <= 0 ? 'pagada' : x.pagado > 0 ? 'parcial' : 'pendiente';
  return {
    cxp_id: c.id, estado: estado, texto: { pendiente: 'Por pagar', parcial: 'Pagado en parte', pagada: 'Pagado' }[estado], proveedor_id: t ? t.id : '', proveedor: t ? String(t.nombre) : '',
    vence: soloFecha_(c.vence) || '', moneda: x.moneda, pagado: x.pagado, pendiente: x.pendiente, pendiente_cop: Math.max(x.cop - x.pagado_cop, 0)
  };
}

/** Gasto como lo recibe la app. */
function gastosFormato_(g, cx) {
  var cat = cx.categorias[g.categoria_id] || null, c = vacio_(g.cuenta_id) ? null : cx.cuentas[g.cuenta_id];
  var clase = gastosClase_(g, cat), origen = gastosOrigen_(g), editable = gastosEditable_(g), usdt = norm_(g.moneda) === 'usdt', valor = pesos_(g.valor);
  var mov = cx.salida[g.id], gmf = mov ? cx.gmf[mov.id] : null, viene = editable ? { texto: '', ref_tipo: '', ref_id: '' } : gastosVieneDe_(g, cx);
  var auto = editable ? null : GASTOS_AUTOMATICOS[origen] || { nombre: 'Automático', corregir: 'Corrija el registro que lo causó.' };
  return {
    id: g.id, fecha: soloFecha_(g.fecha) || '', descripcion: String(g.descripcion || '').trim() || (cat ? gastosNombreCategoria_(cat) : 'Sin descripción'),
    clase: clase, clase_nombre: gastosClaseNombre_(clase), categoria_id: cat ? cat.id : '', categoria: cat ? gastosNombreCategoria_(cat) : 'Sin categoría',
    valor: valor, moneda: usdt ? 'USDT' : 'COP', monto_moneda: usdt ? redondear_(g.monto_moneda, 2) : valor, tasa: usdt ? num_(g.tasa) : null,
    cuenta_id: vacio_(g.cuenta_id) ? '' : String(g.cuenta_id), cuenta: c ? c.nombre : vacio_(g.cuenta_id) ? '' : 'Cuenta que ya no existe',
    origen: origen, origen_texto: auto ? auto.nombre : origen === 'migracion' ? 'Carga inicial' : '', viene_de: viene.texto, ref_tipo: viene.ref_tipo, ref_id: viene.ref_id, corregir_en: auto ? auto.corregir : '',
    editable: editable, revisar: gastosPorRevisar_(g, cat), conciliado: gastosConciliado_(g, cx), gmf_cop: gmf ? Math.abs(pesos_(gmf.monto)) : mov || !editable || vacio_(g.cuenta_id) ? 0 : null,
    usuario: nombreUsuario_(g.usuario), creado: String(g.creado || ''), pago: gastosPago_(g, cx)
  };
}

/** Suma una lista ya formateada: por clase (siempre las cuatro, en su orden) y por categoría (de mayor a menor). */
function gastosTotales_(lista) {
  var clases = {}, categorias = {}, total = 0;
  CLASES_GASTO.forEach(function (c) { clases[c.id] = { clase: c.id, nombre: c.nombre, valor: 0, n: 0 }; });
  lista.forEach(function (g) {
    var k = g.categoria_id || '-', cat = categorias[k] = categorias[k] || { categoria_id: g.categoria_id, nombre: g.categoria, clase: g.clase, valor: 0, n: 0 };
    total += g.valor;
    [clases[g.clase], cat].forEach(function (s) { s.valor += g.valor; s.n++; });
  });
  return {
    total: total, por_clase: CLASES_GASTO.map(function (c) { return clases[c.id]; }),
    por_categoria: Object.keys(categorias).map(function (k) { return categorias[k]; }).sort(function (a, b) { return b.valor - a.valor || String(a.nombre).localeCompare(String(b.nombre)); })
  };
}

/** ¿El gasto tiene todas las palabras? El valor se puede buscar con puntos o sin puntos. */
function gastosCoincide_(o, palabras) {
  var t = norm_([o.descripcion, o.categoria, o.clase_nombre, o.pago ? o.pago.texto + ' ' + o.pago.proveedor : o.cuenta || 'sin cuenta', o.origen_texto, o.viene_de, o.usuario, o.valor, formatoPesos_(o.valor), o.monto_moneda].join(' '));
  return palabras.every(function (p) { return t.indexOf(p) !== -1; });
}

// ---------- Gastos ----------

/**
 * listarGastos {desde?, hasta?, clase?, categoria_id?, cuenta_id?, texto?, id? (uno solo), revisar? (solo los que faltan por clasificar), falta_pagar? (solo los que se deben)}
 * → {gastos:[gasto] (el más nuevo primero; el 4x1000 queda debajo del gasto que lo causó), total, por_clase:[{clase, nombre, valor, n}],
 *    por_categoria:[{categoria_id, nombre, clase, valor, n}], y de todas las fechas, sin importar los filtros:
 *    por_revisar:{n, total}, por_pagar:{n, total} (cuántos gastos faltan por pagar y cuánto falta, en pesos a la tasa de hoy)}
 */
function accionListarGastos_(data) {
  data = data || {};
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  if (desde && hasta && desde > hasta) throw err_('VALIDATION', 'La fecha inicial es posterior a la final.');
  var clase = vacio_(data.clase) ? '' : gastosClaseDato_(data.clase), palabras = norm_(data.texto).split(' ').filter(function (p) { return p; });
  var cx = gastosContexto_(), lista = [], revisar = { n: 0, total: 0 }, deben = { n: 0, total: 0 };
  filas_('gastos').forEach(function (g) {
    if (bool_(g.anulado)) return;
    var cat = cx.categorias[g.categoria_id] || null, falta = gastosPorRevisar_(g, cat), f = soloFecha_(g.fecha) || '';
    var pago = gastosPago_(g, cx), debe = !!pago && pago.pendiente > 0;
    if (falta) { revisar.n++; revisar.total += pesos_(g.valor); }
    if (debe) { deben.n++; deben.total += pago.pendiente_cop; }
    if ((bool_(data.revisar) && !falta) || (bool_(data.falta_pagar) && !debe) || (desde && f < desde) || (hasta && (!f || f > hasta))) return;
    if ((!vacio_(data.id) && String(g.id) !== String(data.id)) || (!vacio_(data.categoria_id) && String(g.categoria_id) !== String(data.categoria_id))) return;
    if ((!vacio_(data.cuenta_id) && String(g.cuenta_id) !== String(data.cuenta_id)) || (clase && gastosClase_(g, cat) !== clase)) return;
    var o = gastosFormato_(g, cx);
    if (palabras.length && !gastosCoincide_(o, palabras)) return;
    var hijo = o.origen === 'gmf' && o.ref_tipo === 'gastos';
    lista.push({ o: o, fecha: f, clave: hijo ? o.ref_id : String(o.id), hijo: hijo ? 1 : 0 });
  });
  lista.sort(function (a, b) { return a.fecha !== b.fecha ? (a.fecha < b.fecha ? 1 : -1) : a.clave !== b.clave ? (a.clave < b.clave ? 1 : -1) : a.hijo - b.hijo; });
  lista = lista.map(function (x) { return x.o; });
  var t = gastosTotales_(lista);
  return { gastos: lista, total: t.total, por_clase: t.por_clase, por_categoria: t.por_categoria, por_revisar: revisar, por_pagar: deben };
}

/** Gasto vivo que se puede cambiar aquí, o un error que dice dónde se corrige. `g`: la fila, si ya se tiene. */
function gastosExigirEditable_(id, g) {
  g = g || exigir_('gastos', id, 'el gasto');
  var nombre = '"' + String(g.descripcion).trim() + '"';
  if (bool_(g.anulado)) throw err_('VALIDATION', 'El gasto ' + nombre + ' ya está eliminado.');
  if (!gastosEditable_(g)) throw err_('VALIDATION', 'El gasto ' + nombre + (gastosOrigen_(g) === 'por_pagar' ? ' es de una deuda' : ' lo creó la app') + ': aquí no se cambia. ' + (GASTOS_AUTOMATICOS[gastosOrigen_(g)] || { corregir: 'Corrija el registro que lo causó.' }).corregir);
  return g;
}

/** Categoría elegida. Una desactivada solo sirve si el gasto ya la tenía. */
function gastosCategoriaDato_(id, previo) {
  if (vacio_(id)) throw err_('VALIDATION', 'Elija la categoría del gasto.');
  var c = exigir_('categorias_gasto', id, 'la categoría');
  if (!gastosCategoriaActiva_(c) && !(previo && String(previo.categoria_id) === String(c.id))) {
    throw err_('VALIDATION', 'La categoría "' + gastosNombreCategoria_(c) + '" está desactivada. Elija otra o actívela en Finanzas › Categorías.');
  }
  return c;
}

/**
 * Revisa lo que mandó la app. Al corregir (`previo`), lo que no venga se queda como estaba.
 * → {categoria, fecha, descripcion, cuenta (fila o null), usdt, monto (en la moneda de la cuenta), tasa, valor (pesos), gmf (true, false o undefined = lo decide la cuenta),
 *    debe (todavía no se ha pagado: no sale de ninguna cuenta y el monto va en la moneda de la deuda), proveedor_id y vence (solo si se debe)}
 */
function gastosDato_(data, previo) {
  function dato(k) { return previo && data[k] === undefined ? previo[k] : data[k]; }
  var d = { categoria: gastosCategoriaDato_(dato('categoria_id'), previo) };
  d.fecha = previo && data.fecha === undefined ? soloFecha_(previo.fecha) || '' : fechaDato_(data.fecha, 'del gasto');
  d.descripcion = textoDato_(dato('descripcion'), 200) || gastosNombreCategoria_(d.categoria);
  d.debe = bool_(data.por_pagar);
  if (d.debe && !vacio_(data.cuenta_id)) throw err_('VALIDATION', 'Elija una sola opción: de qué cuenta salió, o que todavía no lo ha pagado.');
  var cuentaId = d.debe || vacio_(dato('cuenta_id')) ? '' : String(dato('cuenta_id')).trim();
  // si es la misma cuenta que ya tenía puede estar desactivada: corregir la descripción o la categoría no la usa
  d.cuenta = !cuentaId ? null : previo && cuentaId === String(previo.cuenta_id) ? exigir_('cuentas', cuentaId, 'la cuenta') : cuentaActiva_(cuentaId);
  if ((d.cuenta || d.debe) && !d.fecha) throw err_('VALIDATION', 'Escriba la fecha del gasto.');
  var eraUsdt = !!previo && norm_(previo.moneda) === 'usdt', monto = data.monto;
  d.usdt = d.debe ? comprasMoneda_(data.moneda, eraUsdt ? 'USDT' : 'COP') === 'USDT' : !!d.cuenta && monedaCuenta_(d.cuenta) === 'USDT';
  if (previo && monto === undefined && d.usdt === eraUsdt) monto = vacio_(previo.monto_moneda) ? previo.valor : previo.monto_moneda;
  d.monto = montoDato_(monto, 'el valor del gasto' + (d.usdt ? ' en USDT' : ''), { decimales: d.usdt ? 2 : 0 });
  d.tasa = !d.usdt ? '' : vacio_(data.tasa) && eraUsdt && num_(previo.tasa) > 0 ? num_(previo.tasa) : d.debe ? comprasTasa_(data.tasa, d.fecha) : tasaDato_(data.tasa);
  d.valor = d.usdt ? Math.round(d.monto * d.tasa) : d.monto;
  d.gmf = vacio_(data.gmf) ? undefined : bool_(data.gmf);
  if (d.debe) {
    if (d.descripcion.length > 60) throw err_('VALIDATION', 'Escriba en qué se gastó con máximo 60 letras: así se llama también la deuda en Por pagar.');
    var prov = comprasProveedor_(data.proveedor_id, false);
    d.proveedor_id = prov ? prov.id : '';
    d.vence = comprasVence_(data.vence, d.fecha);
  }
  return d;
}

/** 4x1000 que paga una salida de esta cuenta (0 si no cobra). forzar: true o false manda sobre lo que diga la cuenta. */
function gastosGmf_(cuenta, monto, forzar) {
  if (!cuenta || monedaCuenta_(cuenta) === 'USDT') return 0;
  return (forzar === undefined ? bool_(cuenta.gmf) : forzar) ? Math.round(monto * parametroNum_('gmf_4x1000', 0.004)) : 0;
}

/** Corrige un gasto sin cambiarle el id. Solo rehace la caja si cambió algo de la salida: cuenta, valor, fecha, tasa o 4x1000. */
function gastosCorregir_(g, d, data, usuario) {
  var cx = gastosContexto_(), mov = cx.salida[g.id] || null, gmf = mov ? cx.gmf[mov.id] || null : null;
  // sin indicación nueva y en la misma cuenta se respeta lo que se había marcado: pagó 4x1000, o no lo pagó aunque la cuenta lo cobra
  if (d.gmf === undefined && mov && d.cuenta && mov.cuenta_id === d.cuenta.id && (gmf || gastosGmf_(d.cuenta, Math.abs(num_(mov.monto))) > 0)) d.gmf = !!gmf;
  // uno de la carga inicial puede traer la cuenta escrita sin que su salida esté en la caja: corregirle el nombre o la categoría no la descuenta
  var igual = !mov ? !d.cuenta || (String(g.cuenta_id) === d.cuenta.id && soloFecha_(g.fecha) === d.fecha && pesos_(g.valor) === d.valor)
    : !!d.cuenta && mov.cuenta_id === d.cuenta.id && soloFecha_(mov.fecha) === d.fecha && num_(mov.monto) === -d.monto &&
      num_(mov.tasa) === num_(d.tasa) && !!gmf === gastosGmf_(d.cuenta, d.monto, d.gmf) > 0;
  if (igual) {
    if (mov && String(mov.nota).trim() !== d.descripcion) actualizar_('movimientos_caja', mov, { nota: d.descripcion });
  } else {
    if (gastosConciliado_(g, cx) && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', 'Este gasto ya está conciliado con el banco. Si lo cambia, su salida de caja queda otra vez por conciliar. ¿Continuar?');
    }
    if (d.cuenta && !vacio_(d.cuenta.activa) && !bool_(d.cuenta.activa)) {
      throw err_('VALIDATION', 'La cuenta ' + d.cuenta.nombre + ' está desactivada. Actívela en Finanzas › Medios de pago para corregir este gasto, o elija otra cuenta.');
    }
    anularCaja_('gastos', g.id);
    if (d.cuenta) {
      registrarCaja_({ fecha: d.fecha, cuenta_id: d.cuenta.id, tipo: 'gasto', monto: -d.monto, tasa: d.tasa, ref_tipo: 'gastos', ref_id: g.id, nota: d.descripcion, gmf: d.gmf }, usuario);
    }
  }
  actualizar_('gastos', g, {
    fecha: d.fecha, descripcion: d.descripcion, clase: norm_(d.categoria.clase), subcategoria: d.categoria.nombre, categoria_id: d.categoria.id, valor: d.valor,
    cuenta_id: d.cuenta ? d.cuenta.id : '', moneda: d.usdt ? 'USDT' : 'COP', monto_moneda: d.monto, tasa: d.tasa
  });
}

/**
 * Lo más fácil de equivocar con lo que se debe: pagarlo registrándolo otra vez. Contaría dos veces y la deuda seguiría sin pagar.
 * → el gasto por pagar que parece ser este: vale lo mismo (o lo que le falta) y se llama igual o es de la misma categoría. De cualquier fecha.
 */
function gastosYaAnotado_(d) {
  var suyos = gastosDeDeudas_(), cx = {};
  return Object.keys(suyos).map(function (id) { return suyos[id]; }).filter(function (g) {
    if (norm_(g.descripcion) !== norm_(d.descripcion) && String(g.categoria_id) !== String(d.categoria.id)) return false;
    var p = gastosPago_(g, cx);
    return !!p && p.pendiente > 0 && (p.moneda === 'USDT') === d.usdt && (p.pendiente === d.monto || redondear_(p.pagado + p.pendiente, 2) === d.monto);
  })[0] || null;
}

/**
 * Del cuaderno es fácil pasar dos veces el mismo gasto, o uno que ya venía en la carga inicial (sin cuenta): si hay uno con la misma fecha,
 * descripción y valor se pregunta, aunque sea de otra cuenta o de un mes que no se está viendo.
 */
function gastosExigirNuevo_(d) {
  var nombre = norm_(d.descripcion), debe = d.debe ? null : gastosYaAnotado_(d);
  if (debe) {
    var p = gastosPago_(debe, {});
    pedirConfirmacion_('confirmar_repetido', 'Ese gasto parece uno que ya anotó y falta pagar: ' + String(debe.descripcion).trim() + (p.proveedor ? ' a ' + p.proveedor : '') + ', del ' + fechaTexto_(debe.fecha) +
      ', por ' + (p.moneda === 'USDT' ? formatoUsdt_(p.pendiente) : formatoPesos_(p.pendiente)) + '. Para pagarlo, búsquelo en Gastos y toque "Pagar". ¿Registrar otro aparte?');
  }
  var g = filas_('gastos').filter(function (x) {
    return !bool_(x.anulado) && (gastosEditable_(x) || gastosOrigen_(x) === 'por_pagar') && soloFecha_(x.fecha) === d.fecha && norm_(x.descripcion) === nombre &&
      (pesos_(x.valor) === d.valor || (d.usdt && norm_(x.moneda) === 'usdt' && num_(x.monto_moneda) === d.monto));
  })[0];
  if (!g) return;
  var c = vacio_(g.cuenta_id) ? null : buscar_('cuentas', 'id', g.cuenta_id);
  pedirConfirmacion_('confirmar_repetido', 'Ya hay un gasto igual con esa fecha: ' + String(g.descripcion).trim() + ' por ' + (norm_(g.moneda) === 'usdt' ? formatoUsdt_(g.monto_moneda) : formatoPesos_(pesos_(g.valor))) +
    (c ? ' de ' + c.nombre : gastosOrigen_(g) === 'por_pagar' ? ' (quedó por pagar)' : ' (sin cuenta)') + '. ¿Registrar otro?');
}

// ---------- Gastos que quedaron por pagar: van con su deuda ----------

/** El gasto vivo de cada deuda que es un gasto: {id de la deuda: gasto}. */
function gastosDeDeudas_() {
  var m = {};
  filas_('gastos').forEach(function (g) { if (gastosOrigen_(g) === 'por_pagar' && !bool_(g.anulado)) m[String(g.ref_id)] = g; });
  return m;
}

/**
 * Deja el gasto de una deuda igual a ella: fecha, nombre y lo que vale en pesos (en USDT, lo pagado a la tasa de cada pago y lo que falta a la de hoy).
 * Si la deuda se anuló, anula el gasto. Sin `cxp` pone al día los de todas: es lo que se hace cuando cambia la tasa. Solo escribe lo que cambió. Dentro de conLock_.
 */
function gastosSeguirDeuda_(cxp) {
  var suyos = gastosDeDeudas_(), ids = Object.keys(suyos).filter(function (id) { return !cxp || id === String(cxp.id); });
  if (!ids.length) return;
  var ctx = { tasa: tasaVigente_().valor, pagosDe: grupos_('pagos_proveedor', 'cxp_id') }, deudas = cxp ? null : mapa_('cuentas_por_pagar');
  ids.forEach(function (id) {
    var g = suyos[id], c = cxp || deudas[id];
    if (!c) return; // borraron la deuda a mano en la hoja: el gasto se queda como estaba
    if (anulado_(c)) { anularGasto_(g); return; }
    var x = calcularCxp_(c, ctx), usdt = x.moneda === 'USDT', cambios = {};
    // la tasa del gasto es la que resulta de todos los pagos: así su valor en pesos da exacto
    var debeSer = { fecha: soloFecha_(c.fecha) || '', descripcion: c.concepto === 'flete' ? 'Flete' : c.concepto, valor: x.cop, moneda: x.moneda, monto_moneda: x.total, tasa: usdt && x.total ? x.cop / x.total : '' };
    Object.keys(debeSer).forEach(function (k) { if (String(k === 'fecha' ? soloFecha_(g.fecha) || '' : g[k]) !== String(debeSer[k])) cambios[k] = debeSer[k]; });
    if (Object.keys(cambios).length) actualizar_('gastos', g, cambios);
  });
}

/** Una deuda pasa a ser un gasto de esa categoría (o cambia de categoría); sin categoría, deja de serlo. Dentro de conLock_. */
function gastosMarcarDeuda_(c, cat, usuario) {
  var g = gastosDeDeudas_()[String(c.id)];
  if (!cat) { if (g) anularGasto_(g); return; }
  if (!g) registrarGasto_({ fecha: soloFecha_(c.fecha), descripcion: c.concepto, categoria: cat, monto: pesos_(c.valor_cop), origen: 'por_pagar', ref_id: c.id }, usuario);
  else if (String(g.categoria_id) !== String(cat.id)) gastosPonerCategoria_(g, cat);
  gastosSeguirDeuda_(c);
}

/**
 * guardarGasto {id?, fecha?, descripcion? (vacía = nombre de la categoría), categoria_id, monto (en la moneda de la cuenta), cuenta_id?, tasa?, gmf?,
 *   confirmar_repetido? (uno nuevo igual a otro), confirmar_conciliado? (al corregir)} → gasto
 * Si todavía no se ha pagado, en lugar de la cuenta: {por_pagar: true, proveedor_id?, vence?, moneda? (el monto va en ella; si no viene, 'COP' o la que ya tenía), tasa? (la de ese día)}.
 * Crea también su deuda en Por pagar; desde ahí el gasto se corrige y se paga con ella. Con id, uno que se había registrado como pagado devuelve la plata a su cuenta.
 */
function accionGuardarGasto_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var g = vacio_(data.id) ? null : gastosExigirEditable_(data.id), antes = g ? limpio_(g) : null, d = gastosDato_(data, g);
    if (!g && !bool_(data.confirmar_repetido)) gastosExigirNuevo_(d);
    if (g) gastosCorregir_(g, d, data, usuario);
    else g = registrarGasto_({ fecha: d.fecha, descripcion: d.descripcion, categoria: d.categoria, monto: d.debe ? d.valor : d.monto, cuenta_id: d.cuenta ? d.cuenta.id : '', tasa: d.tasa, gmf: d.gmf }, usuario);
    if (d.debe) {
      var deuda = comprasNuevaDeuda_({ fecha: d.fecha, vence: d.vence, concepto: d.descripcion, proveedor_id: d.proveedor_id, moneda: d.usdt ? 'USDT' : 'COP', valor: d.monto, tasa: d.tasa }, usuario);
      actualizar_('gastos', g, { origen: 'por_pagar', ref_id: deuda.id });
      gastosSeguirDeuda_(deuda);
    }
    registrarBitacora_(usuario.email, antes ? 'editarGasto' : 'crearGasto', 'gastos', g.id, antes, Object.assign(limpio_(g), d.debe ? { proveedor_id: d.proveedor_id, vence: d.vence } : {}));
    avisarSiAsistente_(usuario, 'gasto', (antes ? 'corrigió' : 'registró') + ' el gasto "' + d.descripcion + '" por ' + formatoPesos_(d.valor), 'gastos', g.id);
    return gastosFormato_(g, gastosContexto_(!antes));
  });
}

/** eliminarGasto {id, motivo?, confirmar_conciliado?} → {ok}. Lo anula junto con su salida de caja y su 4x1000. */
function accionEliminarGasto_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var g = gastosExigirEditable_(data.id), antes = limpio_(g);
    if (gastosConciliado_(g, gastosContexto_()) && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', 'Este gasto ya está conciliado con el banco. Si lo elimina, la plata vuelve a la cuenta y la conciliación deja de cuadrar. ¿Eliminarlo?');
    }
    anularGasto_(g);
    var despues = limpio_(g);
    despues.motivo = textoDato_(data.motivo, 200);
    registrarBitacora_(usuario.email, 'eliminarGasto', 'gastos', g.id, antes, despues);
    avisarSiAsistente_(usuario, 'gasto', 'eliminó el gasto "' + g.descripcion + '" por ' + formatoPesos_(pesos_(g.valor)), 'gastos', g.id);
    return { ok: true };
  });
}

/**
 * restaurarGasto {id, gmf?} → gasto. Deshace la eliminación: vuelve el mismo gasto con la misma salida de caja y su 4x1000, conciliados si ya lo estaban.
 * gmf: false si al eliminarlo no tenía 4x1000 (se puede anular aparte en Bancos y caja).
 */
function accionRestaurarGasto_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var g = exigir_('gastos', data.id, 'el gasto'), antes = limpio_(g), movs = filas_('movimientos_caja');
    if (bool_(g.anulado) && gastosOrigen_(g) === 'por_pagar') throw err_('VALIDATION', 'El gasto "' + String(g.descripcion).trim() + '" era de una deuda: anótela otra vez, o márquela como gasto, en Compras › Por pagar.');
    if (!bool_(g.anulado) || !gastosEditable_(g)) throw err_('VALIDATION', 'El gasto "' + String(g.descripcion).trim() + '" no está eliminado: no hay nada que deshacer.');
    actualizar_('gastos', g, { anulado: false });
    // su última salida de caja, si salió de una cuenta; las anteriores a una corrección siguen anuladas
    var mov = vacio_(g.cuenta_id) ? null : movs.filter(function (m) { return m.ref_tipo === 'gastos' && String(m.ref_id) === String(g.id); }).pop();
    if (mov) {
      actualizar_('movimientos_caja', mov, { anulado: false });
      if (vacio_(data.gmf) || bool_(data.gmf)) {
        movs.forEach(function (m) { if (m.tipo === 'gmf' && m.ref_tipo === 'movimientos_caja' && String(m.ref_id) === String(mov.id)) actualizar_('movimientos_caja', m, { anulado: false }); });
        filas_('gastos').forEach(function (x) { if (gastosOrigen_(x) === 'gmf' && String(x.ref_id) === String(mov.id)) actualizar_('gastos', x, { anulado: false }); });
      }
    }
    registrarBitacora_(usuario.email, 'restaurarGasto', 'gastos', g.id, antes, limpio_(g));
    avisarSiAsistente_(usuario, 'gasto', 'volvió a dejar el gasto "' + g.descripcion + '" por ' + formatoPesos_(pesos_(g.valor)), 'gastos', g.id);
    return gastosFormato_(g, gastosContexto_());
  });
}

/** Pone una categoría a un gasto (la caja no cambia). */
function gastosPonerCategoria_(g, cat) {
  actualizar_('gastos', g, { categoria_id: cat.id, clase: norm_(cat.clase), subcategoria: cat.nombre });
}

/** reclasificarGastos {ids, categoria_id} → {cambiados}. Cambia todos o ninguno. */
function accionReclasificarGastos_(data, usuario) {
  data = data || {};
  var vistos = {}, ids = (Array.isArray(data.ids) ? data.ids : [data.ids]).map(function (x) { return vacio_(x) ? '' : String(x).trim(); })
    .filter(function (x) { if (!x || vistos[x]) return false; vistos[x] = true; return true; });
  if (!ids.length) throw err_('VALIDATION', 'Marque los gastos que quiere cambiar de categoría.');
  return conLock_(function () {
    var cat = gastosCategoriaDato_(data.categoria_id), filas = mapa_('gastos');
    var cambian = ids.map(function (id) { return gastosExigirEditable_(id, filas[id]); }).filter(function (g) { return String(g.categoria_id) !== String(cat.id); });
    if (!cambian.length) return { cambiados: 0 };
    var antes = cambian.map(function (g) { return { id: g.id, categoria_id: g.categoria_id, categoria: g.subcategoria }; });
    cambian.forEach(function (g) { gastosPonerCategoria_(g, cat); });
    registrarBitacora_(usuario.email, 'reclasificarGastos', 'gastos', cambian.length === 1 ? cambian[0].id : cambian.length + ' gastos', { gastos: antes }, { categoria_id: cat.id, categoria: cat.nombre, clase: norm_(cat.clase) });
    avisarSiAsistente_(usuario, 'gasto', 'pasó ' + (cambian.length === 1 ? 'un gasto' : cambian.length + ' gastos') + ' a ' + cat.nombre, 'gastos', cambian[0].id);
    return { cambiados: cambian.length };
  });
}

// ---------- Categorías ----------

function gastosClaseDato_(v) {
  var k = norm_(v), id = '';
  CLASES_GASTO.forEach(function (c) { if (c.id === k || norm_(c.nombre) === k) id = c.id; });
  if (!id) throw err_('VALIDATION', 'Elija la clase de gasto: ' + CLASES_GASTO.map(function (c) { return c.nombre.toLowerCase(); }).join(', ') + '.');
  return id;
}

/**
 * Categorías que usa la propia app: {id: {cual, uso}}. No escribe nada: si todavía no se ha guardado el id de una, la reconoce por el nombre.
 * También protege las que otro módulo haya dejado en un parámetro categoria_…
 */
function gastosSistema_() {
  var p = parametros_(), cats = filas_('categorias_gasto'), mapa = mapa_('categorias_gasto'), out = {};
  Object.keys(CATEGORIAS_SISTEMA).forEach(function (k) {
    var def = CATEGORIAS_SISTEMA[k], c = vacio_(p[def.clave]) ? null : mapa[String(p[def.clave]).trim()];
    if (!c) cats.forEach(function (x) { if (!c && norm_(x.nombre) === norm_(def.nombre) && norm_(x.clase) === def.clase) c = x; });
    if (c) out[c.id] = { cual: k, uso: GASTOS_USOS[k] || 'sus registros automáticos' };
  });
  Object.keys(p).forEach(function (k) {
    var id = /^categoria_/.test(k) ? String(p[k]).trim() : '';
    if (id && mapa[id] && !out[id]) out[id] = { cual: '', uso: 'sus registros automáticos' };
  });
  return out;
}

/** Cuántos gastos tiene cada categoría, cuánto suman, de qué fecha a qué fecha van y cuántos no tienen fecha, sin los eliminados: {id: {n, total, desde, hasta, sin_fecha}}. */
function gastosConteo_() {
  var t = {};
  filas_('gastos').forEach(function (g) {
    if (bool_(g.anulado)) return;
    var x = t[g.categoria_id] = t[g.categoria_id] || { n: 0, total: 0, desde: '', hasta: '', sin_fecha: 0 }, f = soloFecha_(g.fecha);
    x.n++; x.total += pesos_(g.valor); if (!f) x.sin_fecha++;
    if (f && (!x.desde || f < x.desde)) x.desde = f;
    if (f && f > x.hasta) x.hasta = f;
  });
  return t;
}

function gastosFormatoCategoria_(c, conteo, sistema) {
  var n = conteo[c.id] || { n: 0, total: 0, desde: '', hasta: '', sin_fecha: 0 }, s = sistema[c.id], clase = gastosClase_({}, c);
  return {
    id: c.id, nombre: gastosNombreCategoria_(c), clase: clase, clase_nombre: gastosClaseNombre_(clase), activa: gastosCategoriaActiva_(c),
    gastos: n.n, total: n.total, desde: n.desde, hasta: n.hasta, sin_fecha: n.sin_fecha, sistema: !!s, uso: s ? s.uso : ''
  };
}

/** Lo que ya se ha escrito antes (lo último primero), para proponer la categoría al volver a escribirlo. */
function gastosRecientes_(max) {
  var cats = mapa_('categorias_gasto'), vistos = {}, out = [], f = filas_('gastos');
  for (var i = f.length - 1; i >= 0 && out.length < max; i--) {
    var g = f[i], cat = cats[g.categoria_id], k = norm_(g.descripcion);
    if (!k || vistos[k] || bool_(g.anulado) || !(gastosEditable_(g) || gastosOrigen_(g) === 'por_pagar') || !cat || !gastosCategoriaActiva_(cat) || gastosPorRevisar_(g, cat) || k === norm_(cat.nombre)) continue;
    vistos[k] = true;
    out.push({ descripcion: String(g.descripcion).trim(), categoria_id: cat.id });
  }
  return out;
}

/**
 * listarCategorias {incluir_inactivas?}
 * → {categorias:[{id, nombre, clase, clase_nombre, activa, gastos (n), total, desde y hasta (fechas de su primer y último gasto), sin_fecha (n), sistema, uso}] (por clase y nombre),
 *    clases:[{id, nombre}]}
 *   y lo que necesita la ventana de registrar un gasto, para que abra con una sola llamada:
 *   cuentas:[{cuenta_id, cuenta, moneda, tipo, gmf, desde (fecha de su saldo inicial)}] (activas), gmf_4x1000, tasa, recientes:[{descripcion, categoria_id}]
 */
function accionListarCategorias_(data) {
  data = data || {};
  var conteo = gastosConteo_(), sistema = gastosSistema_(), orden = {};
  CLASES_GASTO.forEach(function (c, i) { orden[c.id] = i; });
  return {
    categorias: filas_('categorias_gasto').filter(function (c) { return bool_(data.incluir_inactivas) || gastosCategoriaActiva_(c); })
      .map(function (c) { return gastosFormatoCategoria_(c, conteo, sistema); })
      .sort(function (a, b) { return orden[a.clase] - orden[b.clase] || a.nombre.localeCompare(b.nombre); }),
    clases: CLASES_GASTO.map(function (c) { return { id: c.id, nombre: c.nombre }; }),
    cuentas: filas_('cuentas').filter(function (c) { return vacio_(c.activa) || bool_(c.activa); }).map(function (c) {
      return { cuenta_id: c.id, cuenta: c.nombre, moneda: monedaCuenta_(c), tipo: norm_(c.tipo) || 'banco', gmf: bool_(c.gmf), desde: soloFecha_(c.fecha_saldo) || '' };
    }),
    gmf_4x1000: parametroNum_('gmf_4x1000', 0.004), tasa: tasaVigente_().valor, recientes: gastosRecientes_(60)
  };
}

/** Otra categoría con el mismo nombre (sin importar tildes ni mayúsculas); primero las activas. */
function gastosMismaCategoria_(nombre, menosId) {
  var hay = filas_('categorias_gasto').filter(function (c) { return String(c.id) !== String(menosId || '') && norm_(c.nombre) === norm_(nombre); });
  return hay.filter(gastosCategoriaActiva_)[0] || hay[0] || null;
}

/** guardarCategoria {id?, nombre, clase, activa?} → categoría. Cambiar el nombre o la clase cambia también sus gastos. */
function accionGuardarCategoria_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = vacio_(data.id) ? null : exigir_('categorias_gasto', data.id, 'la categoría');
    var nombre = c && data.nombre === undefined ? gastosNombreCategoria_(c) : textoDato_(data.nombre, 60);
    if (!nombre) throw err_('VALIDATION', 'Escriba el nombre de la categoría.');
    nombre = nombre.charAt(0).toUpperCase() + nombre.slice(1);
    var clase = c && data.clase === undefined ? gastosClase_({}, c) : gastosClaseDato_(data.clase), activa = data.activa === undefined ? !c || gastosCategoriaActiva_(c) : bool_(data.activa);
    var sistema = gastosSistema_(), suya = c ? sistema[c.id] : null, cambiaNombre = !c || norm_(c.nombre) !== norm_(nombre);
    if (suya && (clase !== gastosClase_({}, c) || !activa)) {
      throw err_('VALIDATION', 'La categoría "' + gastosNombreCategoria_(c) + '" la usa la app para ' + suya.uso + ': puede cambiarle el nombre, pero no ' + (activa ? 'la clase.' : 'desactivarla.'));
    }
    if (activa && (cambiaNombre || !gastosCategoriaActiva_(c))) {
      var otra = gastosMismaCategoria_(nombre, c && c.id);
      if (otra && gastosCategoriaActiva_(otra)) throw err_('CONFLICT', 'Ya existe la categoría "' + gastosNombreCategoria_(otra) + '" (' + gastosClaseNombre_(gastosClase_({}, otra)).toLowerCase() + '). Use esa o escriba otro nombre.');
      if (otra) gastosExigirSinMezclar_(otra, c ? '' : clase);
      if (otra && !c) c = otra; // se había quitado: vuelve la misma en lugar de quedar dos con el mismo nombre
    }
    var antes = c ? limpio_(c) : null, movidos = 0;
    if (suya && suya.cual) categoriaSistema_(suya.cual); // deja guardado su id antes de cambiarle el nombre: así la app la sigue encontrando
    if (!c) c = insertar_('categorias_gasto', { id: siguienteId_('CG'), nombre: nombre, clase: clase, activa: activa });
    else {
      var cambia = String(c.nombre) !== nombre || norm_(c.clase) !== clase;
      actualizar_('categorias_gasto', c, { nombre: nombre, clase: clase, activa: activa });
      if (cambia) filas_('gastos').forEach(function (g) { if (String(g.categoria_id) === String(c.id)) { gastosPonerCategoria_(g, c); movidos++; } });
    }
    registrarBitacora_(usuario.email, antes ? 'editarCategoria' : 'crearCategoria', 'categorias_gasto', c.id, antes, limpio_(c));
    avisarSiAsistente_(usuario, 'gasto', (antes ? 'cambió' : 'creó') + ' la categoría de gasto ' + nombre, 'categorias_gasto', c.id);
    return gastosFormatoCategoria_(c, antes ? gastosConteo_() : {}, sistema);
  });
}

/**
 * El nombre es el de una categoría desactivada. Si todavía tiene gastos, quedarían dos con el mismo nombre (o sus gastos cambiarían de clase sin querer):
 * se decide en Categorías. `clase`: la de la que se está creando; si es la misma, la desactivada puede volver con sus gastos.
 */
function gastosExigirSinMezclar_(c, clase) {
  var n = (gastosConteo_()[c.id] || { n: 0 }).n, suya = gastosClase_({}, c);
  if (n && suya !== clase) {
    throw err_('CONFLICT', 'La categoría "' + gastosNombreCategoria_(c) + '" ya existe, desactivada, en la clase ' + gastosClaseNombre_(suya).toLowerCase() + ' y tiene ' + n + (n === 1 ? ' gasto' : ' gastos') + '. Actívela en Finanzas › Categorías o escriba otro nombre.');
  }
}

/** eliminarCategoria {id, mover_a?} → {ok, movidos}. Si tiene gastos, hay que decir a cuál pasan. Queda inactiva y sin gastos. */
function accionEliminarCategoria_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = exigir_('categorias_gasto', data.id, 'la categoría'), nombre = gastosNombreCategoria_(c), suya = gastosSistema_()[c.id], destino = null;
    if (suya) throw err_('VALIDATION', 'La categoría "' + nombre + '" la usa la app para ' + suya.uso + ': puede cambiarle el nombre, pero no eliminarla.');
    if (!vacio_(data.mover_a)) {
      if (String(data.mover_a) === String(c.id)) throw err_('VALIDATION', 'Elija una categoría distinta de la que va a eliminar.');
      destino = gastosCategoriaDato_(data.mover_a);
    }
    var suyos = filas_('gastos').filter(function (g) { return String(g.categoria_id) === String(c.id); }), n = suyos.filter(function (g) { return !bool_(g.anulado); }).length;
    if (n && !destino) throw err_('VALIDATION', 'La categoría "' + nombre + '" tiene ' + n + (n === 1 ? ' gasto' : ' gastos') + '. Elija a cuál categoría ' + (n === 1 ? 'pasarlo.' : 'pasarlos.'));
    var antes = limpio_(c);
    if (destino) suyos.forEach(function (g) { gastosPonerCategoria_(g, destino); });
    actualizar_('categorias_gasto', c, { activa: false });
    var despues = limpio_(c);
    if (destino) { despues.gastos_pasados_a = destino.nombre; despues.gastos = suyos.map(function (g) { return g.id; }); }
    registrarBitacora_(usuario.email, 'eliminarCategoria', 'categorias_gasto', c.id, antes, despues);
    avisarSiAsistente_(usuario, 'gasto', 'eliminó la categoría de gasto ' + nombre, 'categorias_gasto', c.id);
    return { ok: true, movidos: n };
  });
}
