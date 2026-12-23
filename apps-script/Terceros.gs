/**
 * JOTA - Clientes, proveedores, socios y prestamistas: una sola ficha por persona o empresa.
 *
 * - El nombre va en mayúsculas y no se repite entre las fichas activas. El mismo WhatsApp o documento en dos fichas se pregunta antes.
 * - El asistente crea clientes y proveedores y completa datos de contacto. Plazo, nivel y margen los pone solo el administrador.
 * - Nada se borra: una ficha se desactiva, y solo cuando ya no queda ninguna cuenta viva con ella.
 * - Unir repetidos pasa toda la historia a una ficha y vuelve a repartir los abonos (la factura más vieja primero).
 */

var TERCEROS_TIPOS = ['cliente', 'socio', 'proveedor', 'prestamista'];
var TERCEROS_NIVELES = ['', 'A', 'B', 'C', 'SOCIO'];
var TERCEROS_AYUDA_TELEFONO = 'Un celular de Colombia tiene 10 dígitos; si es de otro país, escríbalo con el indicativo (por ejemplo +1 305 555 0100).';

/**
 * Dónde queda anotado un tercero: [pestaña, columna, uno, varios].
 * Si una pestaña nueva guarda un tercero hay que agregarla aquí: si no, al unir dos fichas quedaría un pedazo en la que se desactiva.
 */
var TERCEROS_ENLACES = [
  ['ventas', 'cliente_id', 'factura', 'facturas'],
  ['abonos', 'tercero_id', 'abono', 'abonos'],
  ['devoluciones', 'tercero_id', 'devolución de plata', 'devoluciones de plata'],
  ['consignaciones', 'tercero_id', 'equipo entregado en consignación', 'equipos entregados en consignación'],
  ['pedidos', 'proveedor_id', 'pedido', 'pedidos'],
  ['cuentas_por_pagar', 'proveedor_id', 'cuenta por pagar', 'cuentas por pagar'],
  ['pagos_proveedor', 'proveedor_id', 'pago hecho', 'pagos hechos'],
  ['equipos', 'proveedor_id', 'equipo comprado', 'equipos comprados'],
  ['reparaciones', 'proveedor_id', 'reparación', 'reparaciones'],
  ['prestamos', 'acreedor_id', 'préstamo', 'préstamos'],
  ['compras_usdt', 'proveedor_p2p', 'compra de USDT', 'compras de USDT'],
  ['margenes_hist', 'tercero_id', 'cambio de margen', 'cambios de margen'],
  ['bodegas', 'tercero_id', 'bodega de consignación', 'bodegas de consignación'],
  ['cobros', 'tercero_id', 'cobro anotado', 'cobros anotados']
];

function accionesTerceros_() {
  return {
    listarTerceros: { fn: accionListarTerceros_, roles: AMBOS },
    getTercero: { fn: accionGetTercero_, roles: AMBOS },
    guardarTercero: { fn: accionGuardarTercero_, roles: AMBOS },
    guardarContactos: { fn: accionGuardarContactos_, roles: AMBOS },
    cambiarEstadoTercero: { fn: accionCambiarEstadoTercero_, roles: SOLO_ADMIN },
    unirTerceros: { fn: accionUnirTerceros_, roles: SOLO_ADMIN }
  };
}

function esTipoTercero_(t, tipo) { return String(t.tipo).split(/[,|]/).map(norm_).indexOf(tipo) !== -1; }

function terceroActivo_(t) { return vacio_(t.activo) || bool_(t.activo); }

/** Forma del tercero que recibe la app. margen_* solo llega al administrador (lo quita el filtro). */
function formatoTercero_(t) {
  return {
    id: t.id, nombre: t.nombre, tipo: t.tipo, nivel_precio: t.nivel_precio, ciudad: t.ciudad,
    telefono_whatsapp: vacio_(t.telefono_whatsapp) ? '' : String(t.telefono_whatsapp), documento: vacio_(t.documento) ? '' : String(t.documento),
    direccion: t.direccion || '', correo: t.correo || '', plazo_dias: vacio_(t.plazo_dias) ? '' : num_(t.plazo_dias), nota: t.nota || '', activo: terceroActivo_(t),
    margen_tipo: t.margen_tipo || '', margen_valor: vacio_(t.margen_valor) ? '' : num_(t.margen_valor), cupo_cop: vacio_(t.cupo_cop) ? '' : pesos_(t.cupo_cop)
  };
}

/** Los tipos que ve el asistente: sin decir quién le presta plata al negocio (los préstamos son del administrador). */
function tercerosTipoVisto_(t) { return String(t.tipo).split(/[,|]/).filter(function (x) { return norm_(x) && norm_(x) !== 'prestamista'; }).join(','); }

/** ¿Solo presta plata? Si además tiene facturas, abonos o consignaciones, es un cliente aunque no esté marcado. */
function tercerosSoloPresta_(t) { return esTipoTercero_(t, 'prestamista') && !tercerosTipoVisto_(t) && !tercerosCompra_(t); }

/** true si la ficha no se le muestra a este usuario: el asistente no ve la de quien solo presta plata. */
function tercerosOculto_(t, usuario) { return (!usuario || usuario.rol !== 'admin') && tercerosSoloPresta_(t); }

/** La ficha que se pide por su número. La que está oculta se responde igual que si no existiera. */
function tercerosFicha_(id, usuario, que) {
  var t = exigir_('terceros', id, que);
  if (tercerosOculto_(t, usuario)) throw err_('VALIDATION', 'No existe ' + que + ' ' + id + '.');
  return t;
}

/** La ficha para quien la pide: al asistente ni siquiera se le manda el margen ni si presta plata. margen_revisar = el que está en la hoja no se entiende. */
function tercerosPara_(t, usuario) {
  var o = formatoTercero_(t);
  if (!usuario || usuario.rol !== 'admin') { delete o.margen_tipo; delete o.margen_valor; delete o.nivel_precio; o.tipo = tercerosTipoVisto_(t); }
  else if (tercerosMargenPropio_(t).mal) o.margen_revisar = true;
  o.recibieron = tercerosRecibieron_(t);
  return o;
}

/** Quién recibe los equipos (nombre y cédula, en un renglón): sale en la firma de la remisión. */
function tercerosRecibe_(v) { return textoDato_(String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' '), 120); }
/** Los últimos que han recibido para este cliente, el más reciente primero. */
function tercerosRecibieron_(t) { return vacio_(t.recibieron) ? [] : String(t.recibieron).split('\n').filter(function (x) { return x; }); }
/** Lo recuerda en la ficha (los últimos cuatro), para no volver a escribir el nombre y la cédula. */
function tercerosRecibio_(t, quien) {
  if (!quien) return;
  var l = [quien].concat(tercerosRecibieron_(t).filter(function (x) { return norm_(x) !== norm_(quien); })).slice(0, 4).join('\n');
  if (l !== String(t.recibieron || '')) actualizar_('terceros', t, { recibieron: l });
}

// ---------- Consultar ----------

/**
 * listarTerceros {tipo?, incluirInactivos?, con_a_favor?, con_deuda?}
 * con_a_favor agrega a_favor, lo que el cliente ha pagado de más (getCartera solo trae a los que deben).
 * con_deuda (solo administrador) agrega lo que se le debe a cada uno: por_pagar_usdt, por_pagar_cop (cuentas en pesos),
 * por_pagar_total_cop (todo, a la tasa de hoy), por_pagar_cuentas (cuántas) y prestamo_cop (lo que falta de sus préstamos).
 */
function accionListarTerceros_(data, usuario) {
  data = data || {};
  var tipo = norm_(data.tipo);
  var deudas = bool_(data.con_deuda) && usuario && usuario.rol === 'admin' ? tercerosDeudas_() : null, aFavor = bool_(data.con_a_favor) ? saldosAFavor_() : null;
  return filas_('terceros')
    .filter(function (t) { return (data.incluirInactivos || terceroActivo_(t)) && !tercerosOculto_(t, usuario); })
    .map(function (t) { return { t: t, o: tercerosPara_(t, usuario) }; })
    .filter(function (x) { return !tipo || esTipoTercero_(x.o, tipo); })
    .map(function (x) {
      var t = x.t, o = x.o, d = deudas ? deudas[String(t.id)] || tercerosDeudaVacia_() : null;
      if (aFavor) o.a_favor = aFavor[String(t.id)] || 0;
      if (d) Object.keys(d).forEach(function (k) { o[k] = d[k]; });
      return o;
    })
    .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre)); });
}

/**
 * getTercero {id, con_deuda?} → la ficha completa: contacto, lo que debe, lo que tiene a favor y sus últimos movimientos.
 * Lo que se le debe viene si es proveedor o prestamista; con_deuda lo pide aunque la ficha no esté marcada así.
 * Además del contrato: plazo (los días que se le dan de verdad), consignacion_cop, ultimas_devoluciones (la plata a favor que se le devolvió, sin las anuladas),
 * unido_a {id, nombre} (si era un repetido) y, para el administrador,
 * margen_efectivo {tipo, valor, origen, revisar?}, utilidad_realizada (la parte de la utilidad que ya pagó), utilidad_sin_costo (facturas que no suman
 * en la utilidad porque falta el costo), pedidos (los últimos 20), prestamos y los totales por_pagar_* y prestamo_cop.
 */
function accionGetTercero_(data, usuario) {
  var t = tercerosFicha_(data && data.id, usuario, 'el cliente o proveedor'), id = String(t.id), admin = usuario.rol === 'admin';
  var ventas = filas_('ventas').filter(function (v) { return String(v.cliente_id) === id; });
  var abonos = filas_('abonos').filter(function (a) { return String(a.tercero_id) === id && !bool_(a.anulado); });
  var cx = ventas.length ? contextoVentas_() : null; // a un proveedor sin facturas no se le lee medio libro
  function factura(v) {
    var r = resumenVenta_(v, cx);
    if (!admin) { delete r.costo_total; delete r.utilidad; delete r.utilidad_pct; }
    return r;
  }
  var debe = facturasAbiertas_(id).map(factura), saldo = 0, dias = null, sem = 'verde';
  debe.forEach(function (f) {
    saldo += f.saldo;
    if (f.dias !== null && (dias === null || f.dias > dias)) dias = f.dias;
    sem = peorSemaforo_(sem, f.semaforo || 'verde');
  });
  var vivas = ventas.filter(function (v) { return norm_(v.estado) !== 'anulada'; });
  var enConsignacion = filas_('consignaciones').filter(function (c) { return String(c.tercero_id) === id && tercerosConsignado_(c); });
  var medios = abonos.length ? mapa_('cuentas') : {};
  var o = {
    tercero: tercerosPara_(t, usuario), saldo: saldo, a_favor: abonos.length ? saldosAFavor_()[id] || 0 : 0, dias: dias, semaforo: saldo > 0 ? sem : '',
    facturas: debe,
    ultimas_ventas: ventas.slice().sort(tercerosRecientes_).slice(0, 20).map(factura),
    ultimos_abonos: abonos.slice().sort(tercerosRecientes_).slice(0, 20).map(function (a) {
      var c = medios[String(a.cuenta_id)];
      return {
        id: a.id, fecha: soloFecha_(a.fecha) || '', medio: c ? c.nombre : 'Antes de esta app', moneda: String(a.moneda).toUpperCase() === 'USDT' ? 'USDT' : 'COP',
        monto_moneda: num_(a.monto_moneda), tasa: vacio_(a.tasa_dia) ? '' : num_(a.tasa_dia), monto_cop: pesos_(a.monto_cop), nota: a.nota || '', soporte_enviado: bool_(a.soporte_enviado)
      };
    }),
    ultimas_devoluciones: (abonos.length ? filas_('devoluciones') : []).filter(function (d) { return String(d.tercero_id) === id && !bool_(d.anulada); }).sort(tercerosRecientes_).slice(0, 20).map(function (d) {
      var c = medios[String(d.cuenta_id)];
      return {
        id: d.id, fecha: soloFecha_(d.fecha) || '', medio: c ? c.nombre : '', moneda: d.moneda === 'USDT' ? 'USDT' : 'COP', monto_moneda: num_(d.monto_moneda), tasa: vacio_(d.tasa) ? '' : num_(d.tasa),
        monto_cop: pesos_(d.monto_cop), nota: d.nota || ''
      };
    }),
    consignaciones: enConsignacion.length,
    consignacion_cop: enConsignacion.reduce(function (s, c) { return s + pesos_(c.precio_pactado); }, 0),
    comprado_cop: vivas.reduce(function (s, v) { return s + pesos_(v.total_cop); }, 0),
    compras: vivas.length, plazo: plazoDe_(t), unido_a: terceroActivo_(t) ? null : tercerosUnidoA_(t)
  };
  if (!admin) return o;
  var conCosto = vivas.filter(function (v) { return !vacio_(v.utilidad); });
  o.utilidad = conCosto.reduce(function (s, v) { return s + pesos_(v.utilidad); }, 0);
  o.utilidad_realizada = conCosto.reduce(function (s, v) {
    return (cx.aplicadoDe[v.id] || []).reduce(function (x, a) { return x + (bool_(a.anulada) ? 0 : pesos_(a.utilidad_realizada)); }, s);
  }, 0);
  o.utilidad_sin_costo = vivas.length - conCosto.length;
  o.margen_efectivo = tercerosMargenEfectivo_(t);
  o.margenes = tercerosHistorialMargen_(t);
  // Lo que se le debe solo se lee si es proveedor, presta dinero o lo piden: a la ficha de un cliente no se le suman cuatro lecturas más.
  var acreedor = bool_(data.con_deuda) || esTipoTercero_(t, 'proveedor') || esTipoTercero_(t, 'prestamista');
  o.por_pagar = acreedor ? tercerosPorPagar_(id) : [];
  o.pagado_de_mas = acreedor ? tercerosPagadoDeMas_(id) : [];
  o.pedidos = acreedor ? tercerosPedidos_(id) : [];
  o.prestamos = (acreedor ? tercerosPrestamos_(id) : []).map(function (p) { return { id: p.id, nombre: p.nombre || '', saldo_capital: pesos_(p.saldo_capital) }; });
  var suma = tercerosSumarDeuda_(tercerosDeudaVacia_(), o.por_pagar);
  suma.prestamo_cop = o.prestamos.reduce(function (s, p) { return s + p.saldo_capital; }, 0);
  Object.keys(suma).forEach(function (k) { o[k] = suma[k]; });
  return o;
}

/**
 * En qué ficha quedó lo de este repetido, según su nota: {id, nombre}. Si esa también se unió después con otra, sigue hasta la que está activa.
 * id vacío si ya no se encuentra por el nombre. null si no era un repetido.
 */
function tercerosUnidoA_(t) {
  var x = t, nombre = '', vistas = [], m;
  while (x && !(nombre && terceroActivo_(x)) && vistas.indexOf(x) === -1 && (m = String(aCelda_(x.nota)).match(/^Unido a (.+?) el \d\d\/\d\d\/\d{4}/))) {
    vistas.push(x);
    nombre = m[1];
    var suyas = filas_('terceros').filter(function (r) { return norm_(r.nombre) === norm_(nombre); });
    x = suyas.filter(terceroActivo_)[0] || suyas[0];
  }
  return !nombre ? null : x && terceroActivo_(x) ? { id: x.id, nombre: x.nombre } : { id: '', nombre: nombre };
}

/** Por qué no se puede usar una ficha inactiva. De un repetido dice con quién quedó: volverlo a activar partiría su historia en dos. */
function tercerosInactiva_(t, resto) {
  var u = tercerosUnidoA_(t);
  return t.nombre + (u && u.id ? ' se unió con ' + u.nombre + ': elija esa ficha.' : ' está inactivo' + (resto || '.'));
}

/** Lo más nuevo primero; lo que no tiene fecha, al final. */
function tercerosRecientes_(a, b) {
  var fa = soloFecha_(a.fecha) || '', fb = soloFecha_(b.fecha) || '';
  return fa !== fb ? (fa < fb ? 1 : -1) : String(a.id) < String(b.id) ? 1 : String(a.id) > String(b.id) ? -1 : 0;
}

/** ¿El equipo de esta consignación sigue donde el cliente? (las de la carga inicial pueden no traer estado) */
function tercerosConsignado_(c) {
  var e = norm_(c.estado).replace(/\s+/g, '_');
  return !e || e === 'en_consignacion';
}

/** Historial de márgenes de un cliente: el suyo y los que se le pusieron a una factura. Lo más nuevo primero. */
function tercerosHistorialMargen_(t) {
  var suyos = filas_('margenes_hist').filter(function (m) { return String(m.tercero_id) === String(t.id); });
  if (!suyos.length) return [];
  var ventas = mapa_('ventas');
  return suyos.sort(function (a, b) { return String(a.fecha) !== String(b.fecha) ? (String(a.fecha) < String(b.fecha) ? 1 : -1) : String(a.id) < String(b.id) ? 1 : -1; }).slice(0, 100).map(function (m) {
    var v = ventas[String(m.venta_id)];
    return {
      id: m.id, fecha: m.fecha, tercero_id: t.id, tercero: t.nombre, venta_id: m.venta_id || '', venta_numero: v && !vacio_(v.numero) ? String(v.numero) : '',
      tipo: m.tipo || '', valor: vacio_(m.valor) ? '' : num_(m.valor), anterior_tipo: m.anterior_tipo || '', anterior_valor: vacio_(m.anterior_valor) ? '' : num_(m.anterior_valor),
      usuario: nombreUsuario_(m.usuario), nota: m.nota || ''
    };
  });
}

/** Cuentas por pagar que todavía tienen saldo, la más vieja primero. id vacío = las de todos los proveedores. */
function tercerosPorPagar_(id) {
  var ctx = { tasa: tasaVigente_().valor, pagosDe: grupos_('pagos_proveedor', 'cxp_id') }, pedidos = null, lista = [];
  function numeroPedido(pid) {
    if (vacio_(pid)) return '';
    pedidos = pedidos || mapa_('pedidos');
    var p = pedidos[String(pid)];
    return p && !vacio_(p.numero) ? String(p.numero) : '';
  }
  filas_('cuentas_por_pagar').forEach(function (c) {
    if (anulado_(c) || vacio_(c.proveedor_id) || (id && String(c.proveedor_id) !== String(id))) return;
    var x = calcularCxp_(c, ctx);
    if (!(x.pendiente > 0)) return;
    lista.push({
      id: c.id, proveedor_id: String(c.proveedor_id), concepto: c.concepto || '', moneda: x.moneda, valor: x.total, pagado: x.pagado, pendiente: x.pendiente,
      pendiente_cop: Math.max(x.cop - x.pagado_cop, 0), fecha: soloFecha_(c.fecha) || '', vence: soloFecha_(c.vence) || '',
      pedido_id: c.pedido_id || '', pedido_numero: id ? numeroPedido(c.pedido_id) : '', nota: c.nota || ''
    });
  });
  return lista.sort(porFecha_);
}

/** Lo que este proveedor le debe al negocio: lo que se le pagó de más y todavía no se ha usado ni ha devuelto. → [{cxp_id, deuda, valor, moneda}] */
function tercerosPagadoDeMas_(id) {
  return comprasAFavor_(comprasContexto_()).filter(function (x) { return String(x.proveedor_id) === String(id); })
    .map(function (x) { return { cxp_id: x.cxp_id, deuda: x.deuda, valor: x.valor, moneda: x.moneda }; });
}

function tercerosDeudaVacia_() { return { por_pagar_usdt: 0, por_pagar_cop: 0, por_pagar_total_cop: 0, por_pagar_cuentas: 0, prestamo_cop: 0 }; }

function tercerosSumarDeuda_(d, cuentas) {
  cuentas.forEach(function (c) {
    d.por_pagar_cuentas++;
    d.por_pagar_total_cop += c.pendiente_cop;
    if (c.moneda === 'USDT') d.por_pagar_usdt = redondear_(d.por_pagar_usdt + c.pendiente, 2); else d.por_pagar_cop += pesos_(c.pendiente);
  });
  return d;
}

function tercerosPrestamos_(id) {
  return filas_('prestamos').filter(function (p) {
    return !vacio_(p.acreedor_id) && (!id || String(p.acreedor_id) === String(id)) && (vacio_(p.activo) || bool_(p.activo)) && pesos_(p.saldo_capital) > 0;
  });
}

/** Lo que se le debe a cada tercero: {id: {por_pagar_usdt, por_pagar_cop, por_pagar_total_cop, por_pagar_cuentas, prestamo_cop}}. */
function tercerosDeudas_() {
  var m = {};
  function de(id) { m[id] = m[id] || tercerosDeudaVacia_(); return m[id]; }
  tercerosPorPagar_('').forEach(function (c) { tercerosSumarDeuda_(de(c.proveedor_id), [c]); });
  tercerosPrestamos_('').forEach(function (p) { de(String(p.acreedor_id)).prestamo_cop += pesos_(p.saldo_capital); });
  return m;
}

/** Últimos pedidos a un proveedor. El detalle completo está en Compras › Pedidos. */
function tercerosPedidos_(id) {
  var suyos = filas_('pedidos').filter(function (p) { return String(p.proveedor_id) === String(id); }).sort(tercerosRecientes_).slice(0, 20);
  if (!suyos.length) return [];
  var lineasDe = grupos_('pedido_lineas', 'pedido_id');
  return suyos.map(function (p) {
    var unidades = 0, recibidas = 0, total = 0;
    (lineasDe[String(p.id)] || []).forEach(function (l) {
      if (bool_(l.anulada)) return;
      unidades += num_(l.cantidad); recibidas += num_(l.recibidos); total += num_(l.cantidad) * num_(l.valor_unit_usdt);
    });
    return {
      id: p.id, numero: vacio_(p.numero) ? '' : String(p.numero), fecha: soloFecha_(p.fecha) || '', estado: anulado_(p) ? 'anulado' : norm_(p.estado) || 'abierto',
      moneda: monedaPedido_(p), total: redondear_(total || num_(p.total_usdt), 2), unidades: unidades, recibidas: recibidas
    };
  });
}

// ---------- Datos que llegan de la app ----------

/**
 * WhatsApp como lo necesita wa.me: solo dígitos y con el indicativo del país. Vacío lo borra.
 * 300 123 4567 → 573001234567 · +1 (305) 555-0100 → 13055550100
 */
function tercerosTelefono_(v) {
  if (vacio_(v)) return '';
  var texto = String(v).trim(), otroPais = /^\(?\s*(\+|00)/.test(texto), d = texto.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 && /^(3|60)/.test(d)) d = '57' + d; // celular o fijo de Colombia
  // Sin el "+", un número largo casi siempre es un celular al que le sobra un dígito; solo se acepta así el de Estados Unidos (1 y 10 dígitos).
  var bien = d.slice(0, 2) === '57' ? d.length === 12 : otroPais ? d.length >= 10 && d.length <= 15 : d.length === 11 && d.charAt(0) === '1';
  if (bien) return d;
  var corto = 'El WhatsApp "' + textoDato_(texto, 30) + '" no está completo o tiene números de más.', e = err_('VALIDATION', corto + ' ' + TERCEROS_AYUDA_TELEFONO);
  e.corto = corto; // en una lista de varios, la ayuda se dice una sola vez
  throw e;
}

/** 573001234567 → +57 300 123 4567 */
function tercerosTelefonoTexto_(d) {
  var m = String(d).match(/^57(\d{3})(\d{3})(\d{4})$/);
  return m ? '+57 ' + m[1] + ' ' + m[2] + ' ' + m[3] : '+' + d;
}

/** Para comparar documentos aunque estén escritos distinto: NIT 900.123.456-1 y 900123456 son el mismo. '' si no parece un documento. */
function tercerosClaveDocumento_(v) {
  var s = String(aCelda_(v)).toUpperCase().replace(/^\s*(NIT|C\.?C|C\.?E|RUT)[\s.:]*/, '').replace(/-\s*\d\s*$/, '').replace(/[^0-9A-Z]/g, '');
  return /\d{4}/.test(s) ? s : '';
}

function tercerosCorreo_(v) {
  var s = textoDato_(v, 120).toLowerCase();
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw err_('VALIDATION', 'El correo "' + s + '" no parece correcto: revíselo o déjelo vacío.');
  return s;
}

function tercerosPlazo_(v) {
  if (vacio_(v) || String(v).trim() === '0') return '';
  var n = num_(v);
  if (n < 1 || n > 365 || n !== Math.round(n)) throw err_('VALIDATION', 'El plazo debe estar entre 1 y 365 días. Vacío = el general (' + parametroNum_('plazo_credito', 15) + ' días).');
  return n;
}

/**
 * Margen que manda la app: {tipo, valor}, o null si viene vacío (= el general). t = la ficha, para completar lo que no venga.
 * Un texto que no es número ("cinco", "20%") no puede quedar como margen 0: sería venderle al costo sin avisar. Y con solo el tipo no se adivina: 8 % no son $8.
 */
function tercerosMargenDato_(data, t) {
  var tipo = data.margen_tipo, valor = data.margen_valor;
  if (valor === undefined) {
    if (!vacio_(tipo) && norm_(tipo) !== norm_(t.margen_tipo)) throw err_('VALIDATION', 'Escriba también el valor del margen.');
    valor = vacio_(tipo) ? '' : t.margen_valor;
  }
  if (vacio_(valor)) return null;
  if (vacio_(tipo)) tipo = t.margen_tipo;
  if (vacio_(tipo)) throw err_('VALIDATION', 'Indique si el margen es en porcentaje o en pesos.');
  if (typeof valor === 'object' || !/^\s*[$-]*\s*[\d.,]*\d[\d.,]*\s*$/.test(String(valor)) || (num_(valor) === 0 && /[1-9]/.test(String(valor)))) throw err_('VALIDATION', 'Escriba el margen solo con números.');
  return margenDato_(tipo, valor);
}

/** Margen propio que está en la hoja: {margen o null, mal}. mal = allá está escrito de una forma que no se entiende: la ficha igual debe abrir para poder corregirlo. */
function tercerosMargenPropio_(t) {
  try { return { margen: tercerosMargenDato_({ margen_valor: aCelda_(t.margen_valor) }, t), mal: false }; } catch (e) { return { margen: null, mal: true }; }
}

/** Con qué margen se le vende hoy: el suyo, el de los socios o el general. revisar = el que está en la hoja no se entiende. */
function tercerosMargenEfectivo_(t) {
  if (tercerosMargenPropio_(t).mal) return { tipo: '', valor: '', origen: 'cliente', revisar: true };
  try { return margenDe_(t); } catch (e) { return { tipo: '', valor: '', origen: 'general', revisar: true }; }
}

function tercerosMargenTexto_(m) { return m.tipo === 'cop' ? formatoPesos_(m.valor) + ' por equipo' : String(m.valor).replace('.', ',') + ' %'; }

/**
 * Tipos de la ficha, en orden fijo y sin repetir: 'cliente' | 'cliente,proveedor'…
 * El administrador deja exactamente los que elija. El asistente solo puede sumar cliente o proveedor: nunca quita ni pone socio.
 */
function tercerosTipo_(valor, t, admin) {
  function partir(v) { return (Array.isArray(v) ? v : String(aCelda_(v)).split(/[,|]/)).map(norm_).filter(function (x) { return x; }); }
  var tenia = t ? partir(t.tipo) : [], llega = partir(valor);
  if (!t && !llega.length) llega = ['cliente'];
  var tipos = llega.filter(function (x) { return admin ? TERCEROS_TIPOS.indexOf(x) !== -1 || tenia.indexOf(x) !== -1 : x === 'cliente' || x === 'proveedor'; });
  if (!admin) tipos = tenia.concat(tipos);
  if (!tipos.length) throw err_('VALIDATION', 'Elija si es cliente o proveedor.');
  return TERCEROS_TIPOS.concat(tenia).filter(function (x, i, todos) { return tipos.indexOf(x) !== -1 && todos.indexOf(x) === i; }).join(',');
}

/**
 * Valida lo que llega y devuelve solo lo que de verdad cambia: {columna: valor}. t = null al crear.
 * Lo que venga igual a lo guardado no se toca ni se valida: un dato viejo mal escrito no debe impedir corregir otro.
 * Plazo, cupo y nivel son del administrador; si los manda el asistente se ignoran.
 */
function tercerosCambios_(data, t, admin) {
  var c = {};
  function viene(k) {
    if (!Object.prototype.hasOwnProperty.call(data, k)) return false;
    if (data[k] && typeof data[k] === 'object' && k !== 'tipo') throw err_('VALIDATION', 'Hay un dato que no se entiende. Vuelva a escribirlo.');
    return !t || String(aCelda_(data[k])) !== String(aCelda_(t[k]));
  }
  function poner(k, v) { if (!t || String(v) !== String(aCelda_(t[k]))) c[k] = v; }
  if (viene('nombre') || !t) {
    var nombre = textoDato_(data.nombre, 120).toUpperCase();
    if (!nombre) throw err_('VALIDATION', 'Escriba el nombre.');
    poner('nombre', nombre);
  }
  if (viene('tipo') || !t) poner('tipo', tercerosTipo_(data.tipo, t, admin));
  if (viene('telefono_whatsapp')) poner('telefono_whatsapp', tercerosTelefono_(data.telefono_whatsapp));
  if (viene('documento')) poner('documento', textoDato_(data.documento, 30).toUpperCase());
  if (viene('direccion')) poner('direccion', textoDato_(data.direccion, 160));
  if (viene('ciudad')) poner('ciudad', textoDato_(data.ciudad, 60));
  if (viene('correo')) poner('correo', tercerosCorreo_(data.correo));
  if (viene('nota')) poner('nota', textoDato_(data.nota, 500));
  if (admin && viene('plazo_dias')) poner('plazo_dias', tercerosPlazo_(data.plazo_dias));
  if (admin && viene('cupo_cop')) poner('cupo_cop', cobrosCupoDato_(data.cupo_cop));
  if (admin && viene('nivel_precio')) {
    var nivel = String(aCelda_(data.nivel_precio)).trim().toUpperCase();
    if (TERCEROS_NIVELES.indexOf(nivel) === -1) throw err_('VALIDATION', 'El nivel de precio debe ser A, B, C o Socio.');
    poner('nivel_precio', nivel);
  }
  return c;
}

/**
 * El nombre no se repite entre las fichas activas: facturas, cartera y consignación se buscan por nombre.
 * Al crear, si ya hubo una ficha inactiva con ese nombre devuelve el aviso para preguntar ('' si no hay nada que decir).
 */
function tercerosNombreLibre_(nombre, tipo, t, admin) {
  var n = norm_(nombre), inactiva = null;
  filas_('terceros').forEach(function (x) {
    if (norm_(x.nombre) !== n || (t && String(x.id) === String(t.id))) return;
    if (!terceroActivo_(x)) { inactiva = inactiva || x; return; }
    if (t) {
      throw err_('CONFLICT', 'Ya hay otra ficha activa con el nombre ' + x.nombre + '. ' +
        (admin ? 'Si es la misma persona, abra una de las dos y toque "Unir con un repetido".' : 'Si es la misma persona, el administrador puede unir las dos fichas.'));
    }
    if (!admin && esTipoTercero_(x, 'prestamista') && !tercerosTipoVisto_(x)) throw err_('CONFLICT', 'Ya existe una ficha con el nombre ' + x.nombre + '. Pídale al administrador que la marque también como ' + String(tipo || 'cliente').split(',')[0] + '.');
    var como = ['cliente', 'proveedor', 'socio', 'prestamista'].filter(function (y) { return esTipoTercero_(x, y); })[0] || 'cliente';
    var falta = String(tipo || 'cliente').split(',').filter(function (y) { return !esTipoTercero_(x, y); })[0];
    throw err_('CONFLICT', 'Ya existe ' + x.nombre + ' como ' + como + '. Use esa ficha en vez de crear otra: toque su nombre, debajo de donde lo escribió' +
      (falta ? ', y queda también como ' + falta : '') + '.');
  });
  if (!inactiva || t) return '';
  var unida = tercerosUnidoA_(inactiva);
  return unida ? '• ' + inactiva.nombre + ' ya existía y se unió con ' + unida.nombre + '.' :
    '• Ya hubo una ficha con el nombre ' + inactiva.nombre + ' y está inactiva. ' + (admin ? 'La puede volver a activar desde la lista, en "Inactivos".' : 'El administrador la puede volver a activar.');
}

/**
 * Avisos del mismo WhatsApp o documento en dos fichas activas. Se llama con los datos ya puestos (todavía sin guardar en la hoja).
 * cambiaron: {tercero_id: {telefono_whatsapp?: …, documento?: …}} → solo se revisa lo que se acaba de escribir.
 */
function tercerosDatosRepetidos_(cambiaron) {
  var telefonos = {}, documentos = {}, avisos = [];
  var activos = filas_('terceros').filter(terceroActivo_);
  activos.forEach(function (t) {
    var tel = String(aCelda_(t.telefono_whatsapp)).replace(/\D/g, ''), doc = tercerosClaveDocumento_(t.documento);
    if (tel) (telefonos[tel] = telefonos[tel] || []).push(t);
    if (doc) (documentos[doc] = documentos[doc] || []).push(t);
  });
  function revisar(t, grupo, que) {
    var otros = (grupo || []).filter(function (x) { return x !== t; });
    if (!otros.length) return;
    var quien = otros[0].nombre + (otros.length > 1 ? ' y ' + (otros.length - 1) + ' más' : '');
    var linea = '• ' + que + ' de ' + t.nombre + ' ya está en la ficha de ' + quien;
    var alReves = '• ' + que + ' de ' + otros[0].nombre + ' ya está en la ficha de ' + t.nombre; // dos nuevos con el mismo dato: se dice una sola vez
    if (avisos.indexOf(alReves) === -1) avisos.push(linea);
  }
  activos.forEach(function (t) {
    var c = cambiaron[String(t.id)];
    if (!c) return;
    if (!vacio_(c.telefono_whatsapp)) revisar(t, telefonos[String(t.telefono_whatsapp)], 'El WhatsApp ' + tercerosTelefonoTexto_(t.telefono_whatsapp));
    if (!vacio_(c.documento)) revisar(t, documentos[tercerosClaveDocumento_(t.documento)], 'El documento ' + t.documento);
  });
  return avisos;
}

/** Una sola pregunta con todo lo que se encontró: un "sí" no puede contestar algo que no se alcanzó a mostrar. */
function tercerosPreguntar_(avisos, nuevo, admin) {
  if (!avisos.length) return;
  pedirConfirmacion_('confirmar_repetido', avisos.slice(0, 8).join('\n') + (avisos.length > 8 ? '\n• y ' + (avisos.length - 8) + ' más' : '') + '\n' + (nuevo ?
    'Si es la misma persona, cancele y use la ficha que ya existe. ¿Crear una nueva de todas formas?' :
    'Si son la misma persona, guarde y después ' + (admin ? 'una las dos fichas con "Unir con un repetido".' : 'pídale al administrador que una las dos fichas.') + ' ¿Guardar así?'));
}

// ---------- Guardar ----------

/**
 * guardarTercero {id?, nombre, tipo, telefono_whatsapp, documento, direccion, ciudad, correo, nota, plazo_dias, cupo_cop, nivel_precio, margen_tipo, margen_valor, confirmar_repetido?} → tercero
 * Solo cambia lo que venga. Todo cambio de margen queda en margenes_hist.
 */
function accionGuardarTercero_(data, usuario) {
  data = data || {};
  var admin = usuario.rol === 'admin', confirmado = bool_(data.confirmar_repetido);
  return conLock_(function () {
    var t = vacio_(data.id) ? null : tercerosFicha_(data.id, usuario, 'el cliente o proveedor'), nuevo = !t;
    var cambios = tercerosCambios_(data, t, admin), antes = nuevo ? null : limpio_(t);
    var aviso = cambios.nombre && (nuevo || terceroActivo_(t)) ? tercerosNombreLibre_(cambios.nombre, cambios.tipo, t, admin) : '';
    if (!nuevo && cambios.tipo) tercerosQuitarTipo_(t, cambios.tipo);
    if (nuevo) {
      cambios.id = siguienteId_('TE');
      cambios.activo = true;
      t = insertar_('terceros', cambios);
    } else if (Object.keys(cambios).length) {
      actualizar_('terceros', t, cambios);
    }
    var deContacto = {};
    deContacto[String(t.id)] = cambios;
    if (!confirmado) tercerosPreguntar_((aviso ? [aviso] : []).concat(tercerosDatosRepetidos_(deContacto)), nuevo, admin);

    var margen = admin && (data.margen_tipo !== undefined || data.margen_valor !== undefined) &&
      tercerosCambiarMargen_(t, tercerosMargenDato_(data, t), usuario, nuevo ? 'al crear la ficha' : 'desde la ficha');
    if (!nuevo && !margen && !Object.keys(cambios).length) return tercerosPara_(t, usuario); // nada cambió: ni bitácora ni aviso
    if (!nuevo && cambios.nombre) tercerosRenombrarBodega_(t, antes.nombre, usuario);
    registrarBitacora_(usuario.email, 'guardarTercero', 'terceros', t.id, antes, t);
    var clase = tercerosClase_(t);
    avisarSiAsistente_(usuario, clase, nuevo ? 'creó el ' + clase + ' ' + t.nombre : 'cambió los datos de ' + (cambios.nombre ? antes.nombre + ' (ahora ' + t.nombre + ')' : t.nombre) + ': ' + tercerosQueCambio_(cambios), 'terceros', t.id);
    return tercerosPara_(t, usuario);
  });
}

function tercerosClase_(t) { return esTipoTercero_(t, 'cliente') || !esTipoTercero_(t, 'proveedor') ? 'cliente' : 'proveedor'; }

/** "WhatsApp, ciudad" para el aviso al administrador. */
function tercerosQueCambio_(cambios) {
  var nombres = { nombre: 'nombre', tipo: 'tipo', telefono_whatsapp: 'WhatsApp', documento: 'documento', direccion: 'dirección', ciudad: 'ciudad', correo: 'correo', nota: 'nota' };
  return Object.keys(nombres).filter(function (k) { return cambios[k] !== undefined; }).map(function (k) { return nombres[k]; }).join(', ');
}

/** ¿Tiene algo vivo en esa pestaña? */
function tercerosTiene_(t, tabla, col) { return filas_(tabla).some(function (r) { return String(r[col]) === String(t.id) && !anulado_(r); }); }

function tercerosCompra_(t) { return tercerosTiene_(t, 'ventas', 'cliente_id') || tercerosTiene_(t, 'abonos', 'tercero_id') || tercerosTiene_(t, 'consignaciones', 'tercero_id'); }

/** Quitar "cliente" a quien tiene facturas, "proveedor" a quien tiene pedidos o "presta dinero" a quien se le debe lo desaparecería de su lista con cuentas vivas. */
function tercerosQuitarTipo_(t, tipos) {
  function quita(x) { return esTipoTercero_(t, x) && tipos.split(',').indexOf(x) === -1; }
  if (quita('cliente') && tercerosCompra_(t)) {
    throw err_('VALIDATION', t.nombre + ' tiene facturas, abonos o consignaciones: déjelo marcado también como cliente.');
  }
  if (quita('proveedor') && (tercerosTiene_(t, 'pedidos', 'proveedor_id') || tercerosTiene_(t, 'cuentas_por_pagar', 'proveedor_id') || tercerosTiene_(t, 'equipos', 'proveedor_id'))) {
    throw err_('VALIDATION', t.nombre + ' tiene pedidos, equipos o cuentas por pagar: déjelo marcado también como proveedor.');
  }
  if (quita('prestamista') && tercerosPrestamos_(t.id).length) throw err_('VALIDATION', 'A ' + t.nombre + ' se le debe un préstamo: déjelo marcado también como "Presta dinero".');
}

/** Cambia el margen propio del cliente y deja el historial. nuevo = {tipo, valor} o null (usa el general). Devuelve true si de verdad cambió. */
function tercerosCambiarMargen_(t, nuevo, usuario, nota) {
  var propio = tercerosMargenPropio_(t), antes = propio.margen;
  if (!propio.mal && (nuevo === antes || (nuevo && antes && nuevo.tipo === antes.tipo && nuevo.valor === antes.valor))) return false;
  actualizar_('terceros', t, { margen_tipo: nuevo ? nuevo.tipo : '', margen_valor: nuevo ? nuevo.valor : '' });
  registrarMargen_(t.id, '', nuevo, propio.mal ? null : antes, usuario, nota + (propio.mal ? ' (en la hoja estaba mal escrito)' : ''));
  return true;
}

/** La bodega de consignación lleva el nombre del cliente. Si tiene varias (por sede, por ejemplo), solo cambia la que se llamaba como él. */
function tercerosRenombrarBodega_(t, viejo, usuario) {
  var suyas = filas_('bodegas').filter(function (b) { return String(b.tercero_id) === String(t.id) && tipoBodega_(b.tipo) === 'consignacion'; });
  suyas.forEach(function (b) {
    var nombre = tercerosNombreBodega_(t), antes = b.nombre;
    if (antes === nombre || (suyas.length > 1 && norm_(antes) !== norm_('CONSIGNACIÓN - ' + viejo))) return;
    actualizar_('bodegas', b, { nombre: nombre });
    registrarBitacora_(usuario.email, 'renombrarBodega', 'bodegas', b.id, { nombre: antes }, { nombre: nombre });
  });
}

function tercerosNombreBodega_(t) { return 'CONSIGNACIÓN - ' + t.nombre; }

/**
 * guardarContactos {contactos:[{id, telefono_whatsapp?, documento?, ciudad?}], confirmar_repetido?} → {guardados}
 * Para llenar de una sentada los datos que faltan. Todo o nada: si uno está mal se dice cuál y no se guarda ninguno.
 */
function accionGuardarContactos_(data, usuario) {
  data = data || {};
  var lista = Array.isArray(data.contactos) ? data.contactos : [];
  if (!lista.length) throw err_('VALIDATION', 'No hay datos nuevos para guardar.');
  if (lista.length > 500) throw err_('VALIDATION', 'Son demasiados de una vez: guarde máximo 500.');
  return conLock_(function () {
    var porId = mapa_('terceros'), malos = [], ayuda = '', cambiaron = {}, antes = [], despues = [], nombres = [], clase = '';
    lista.forEach(function (x) {
      var t = x && Object.prototype.hasOwnProperty.call(porId, String(x.id)) ? porId[String(x.id)] : null, soloContacto = {}, cambios;
      if (t && tercerosOculto_(t, usuario)) t = null;
      if (!t || !terceroActivo_(t)) { malos.push(t ? t.nombre + ': la ficha está inactiva.' : 'Una de las fichas ya no existe: vuelva a abrir la lista.'); return; }
      ['telefono_whatsapp', 'documento', 'ciudad'].forEach(function (k) { if (x[k] !== undefined) soloContacto[k] = x[k]; });
      try { cambios = tercerosCambios_(soloContacto, t, false); } catch (e) {
        if (!e.apiCode) throw e;
        malos.push(t.nombre + ': ' + (e.corto || e.message));
        if (e.corto) ayuda = '\n' + TERCEROS_AYUDA_TELEFONO;
        return;
      }
      var llaves = Object.keys(cambios);
      if (!llaves.length) return;
      var a = { id: t.id }, d = { id: t.id, nombre: t.nombre }; // el nombre, para que la bitácora diga de quién es cada dato
      llaves.forEach(function (k) { a[k] = t[k]; d[k] = cambios[k]; });
      if (!cambiaron[String(t.id)]) { nombres.push(t.nombre); cambiaron[String(t.id)] = {}; clase = clase || tercerosClase_(t); }
      llaves.forEach(function (k) { cambiaron[String(t.id)][k] = cambios[k]; });
      actualizar_('terceros', t, cambios);
      antes.push(a); despues.push(d);
    });
    if (malos.length) throw err_('VALIDATION', 'No se guardó nada. Corrija esto y vuelva a guardar:\n• ' + malos.slice(0, 8).join('\n• ') + (malos.length > 8 ? '\n• y ' + (malos.length - 8) + ' más' : '') + ayuda);
    if (!nombres.length) return { guardados: 0 };
    if (!bool_(data.confirmar_repetido)) tercerosPreguntar_(tercerosDatosRepetidos_(cambiaron), false, usuario.rol === 'admin');
    var ref = nombres.length === 1 ? despues[0].id : nombres.length + ' fichas';
    registrarBitacora_(usuario.email, 'guardarContactos', 'terceros', ref, { contactos: antes }, { contactos: despues });
    var reemplazo = antes.some(function (a) { return !vacio_(a.telefono_whatsapp) || !vacio_(a.documento) || !vacio_(a.ciudad); }); // no es lo mismo llenar un WhatsApp que cambiarlo
    avisarSiAsistente_(usuario, clase, (reemplazo ? 'cambió' : 'completó') + ' los datos de contacto de ' + nombres.slice(0, 3).join(', ') + (nombres.length > 3 ? ' y ' + (nombres.length - 3) + ' más' : ''), 'terceros', ref);
    return { guardados: nombres.length };
  });
}

// ---------- Activar, desactivar ----------

/** Cuentas vivas con un tercero, en palabras: ['debe $1.000.000 en 2 facturas', …]. Vacío = se puede desactivar. */
function tercerosCuentasVivas_(t) {
  var id = String(t.id), hay = [];
  function n(cuantos, uno, varios) { return cuantos + ' ' + (cuantos === 1 ? uno : varios); }
  var facturas = facturasAbiertas_(id), aFavor = saldosAFavor_()[id] || 0;
  if (facturas.length) hay.push('debe ' + formatoPesos_(facturas.reduce(function (s, v) { return s + pesos_(v.saldo); }, 0)) + ' en ' + n(facturas.length, 'factura', 'facturas'));
  if (aFavor) hay.push('tiene ' + formatoPesos_(aFavor) + ' a favor');
  var consignados = filas_('consignaciones').filter(function (c) { return String(c.tercero_id) === id && tercerosConsignado_(c); }).length;
  var enBodega = tercerosEquiposEnSusBodegas_(id).length;
  if (consignados || enBodega) hay.push('tiene ' + n(Math.max(consignados, enBodega), 'equipo', 'equipos') + ' en consignación');
  var d = tercerosDeudas_()[id];
  if (d && d.por_pagar_cuentas) hay.push('se le deben ' + [d.por_pagar_usdt ? formatoUsdt_(d.por_pagar_usdt) : '', d.por_pagar_cop ? formatoPesos_(d.por_pagar_cop) : ''].filter(function (x) { return x; }).join(' y '));
  var deMas = tercerosPagadoDeMas_(id);
  if (deMas.length) hay.push('le debe a usted ' + deMas.map(function (x) { return comprasDinero_(x.valor, x.moneda); }).join(' y ') + ' que le pagó de más');
  if (d && d.prestamo_cop) hay.push('hay un préstamo con saldo de ' + formatoPesos_(d.prestamo_cop));
  var porLlegar = tercerosPorLlegar_(id);
  if (porLlegar) hay.push('tiene ' + n(porLlegar, 'pedido', 'pedidos') + ' por llegar');
  return hay;
}

/** Cuántos pedidos a este proveedor siguen abiertos con equipos por recibir (aunque ya estén pagados). */
function tercerosPorLlegar_(id) {
  var suyos = filas_('pedidos').filter(function (p) { return String(p.proveedor_id) === String(id) && !anulado_(p) && norm_(p.estado) !== 'cerrado' && norm_(p.estado) !== 'recibido'; });
  if (!suyos.length) return 0;
  var lineasDe = grupos_('pedido_lineas', 'pedido_id');
  return suyos.filter(function (p) { return (lineasDe[String(p.id)] || []).some(function (l) { return !bool_(l.anulada) && num_(l.recibidos) < num_(l.cantidad); }); }).length;
}

/** Equipos vivos que están en las bodegas de consignación de un tercero (aunque la entrega no tenga su registro). */
function tercerosEquiposEnSusBodegas_(id) {
  var suyas = {};
  filas_('bodegas').forEach(function (b) { if (String(b.tercero_id) === String(id) && tipoBodega_(b.tipo) === 'consignacion') suyas[String(b.id)] = true; });
  return Object.keys(suyas).length ? filas_('equipos').filter(function (e) { return suyas[String(e.bodega_id)] && esActivo_(e); }) : [];
}

/**
 * cambiarEstadoTercero {id, activo, confirmar_unido?} → tercero. No se desactiva si debe, si tiene algo a favor o en consignación, si se le debe o si tiene pedidos por llegar.
 * Volver a activar un repetido que ya se unió se pregunta: su historia está en la otra ficha.
 */
function accionCambiarEstadoTercero_(data, usuario) {
  data = data || {};
  var activo = bool_(data.activo);
  if (!activo && ['false', 'falso', 'no', '0'].indexOf(norm_(data.activo)) === -1) throw err_('VALIDATION', 'Indique si la ficha queda activa o inactiva.');
  return conLock_(function () {
    var t = exigir_('terceros', data.id, 'el cliente o proveedor');
    if (terceroActivo_(t) === activo) return tercerosPara_(t, usuario);
    var antes = limpio_(t);
    if (activo) {
      tercerosNombreLibre_(t.nombre, t.tipo, t, true);
      var unida = tercerosUnidoA_(t);
      if (unida && !bool_(data.confirmar_unido)) pedirConfirmacion_('confirmar_unido', t.nombre + ' se unió con ' + unida.nombre + ': sus facturas y abonos están en esa ficha, y esta quedaría vacía. ¿Activarla de todas formas?');
    } else {
      var vivas = tercerosCuentasVivas_(t);
      if (vivas.length) throw err_('CONFLICT', 'No se puede desactivar a ' + t.nombre + ' porque ' + vivas.slice(0, -1).join(', ') + (vivas.length > 1 ? ' y ' : '') + vivas[vivas.length - 1] + '. Cierre eso primero.');
      // su bodega de consignación está vacía: se quita también, para que nadie le mande equipos a quien ya no está
      filas_('bodegas').forEach(function (b) {
        if (String(b.tercero_id) !== String(t.id) || tipoBodega_(b.tipo) !== 'consignacion' || !(vacio_(b.activa) || bool_(b.activa))) return;
        actualizar_('bodegas', b, { activa: false });
        registrarBitacora_(usuario.email, 'eliminarBodega', 'bodegas', b.id, { activa: true }, { activa: false });
      });
    }
    actualizar_('terceros', t, { activo: activo });
    registrarBitacora_(usuario.email, 'cambiarEstadoTercero', 'terceros', t.id, antes, t);
    return tercerosPara_(t, usuario);
  });
}

// ---------- Unir repetidos ----------

/**
 * unirTerceros {id, repetidos:[ids], confirmar_unir?} → tercero
 * Todo lo de los repetidos pasa a `id`: facturas, abonos, consignaciones, pedidos, deudas, préstamos, márgenes y bodegas. Los datos vacíos se completan,
 * los abonos se vuelven a repartir (ahora es un solo cliente) y los repetidos quedan inactivos con la nota de a quién se unieron.
 */
function accionUnirTerceros_(data, usuario) {
  data = data || {};
  var ids = (Array.isArray(data.repetidos) ? data.repetidos : []).map(function (x) { return vacio_(x) ? '' : String(x).trim(); }).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
  if (!ids.length) throw err_('VALIDATION', 'Elija al menos un repetido para unir.');
  if (ids.length > 20) throw err_('VALIDATION', 'Una máximo 20 fichas de una vez.');
  return conLock_(function () {
    var t = exigir_('terceros', data.id, 'la ficha que queda'), id = String(t.id);
    if (!terceroActivo_(t)) throw err_('VALIDATION', t.nombre + ' está inactivo. Actívelo primero o empiece desde la otra ficha.');
    if (ids.indexOf(id) !== -1) throw err_('VALIDATION', 'Una ficha no se puede unir consigo misma: elija las repetidas.');
    var repetidos = ids.map(function (x) { return exigir_('terceros', x, 'la ficha repetida'); });
    var mueve = tercerosQueSePasa_(ids);
    if (!bool_(data.confirmar_unir)) pedirConfirmacion_('confirmar_unir', tercerosTextoUnir_(t, repetidos, mueve));

    var antes = limpio_(t);
    var bodegas = tercerosUnirBodegas_(t, ids, usuario);
    TERCEROS_ENLACES.forEach(function (e) {
      if (e[0] === 'bodegas') return; // ya quedaron
      ids.forEach(function (x) { (mueve[x][e[0]] || []).forEach(function (fila) { var c = {}; c[e[1]] = t.id; actualizar_(e[0], fila, c); }); });
    });
    repetidos.forEach(function (r) { tercerosCompletar_(t, tercerosLoQueFalta_(t, r), r, usuario); });
    repetidos.forEach(function (r) {
      var era = limpio_(r), movido = {};
      Object.keys(mueve[String(r.id)]).forEach(function (k) { movido[k] = mueve[String(r.id)][k].map(function (f) { return f.id; }); });
      actualizar_('terceros', r, { activo: false, nota: textoDato_('Unido a ' + t.nombre + ' el ' + hoyISO_().split('-').reverse().join('/') + (vacio_(r.nota) ? '' : ' · ' + r.nota), 500) });
      registrarBitacora_(usuario.email, 'unirTerceros', 'terceros', r.id, era, { unido_a: t.id, activo: false, nota: r.nota, movido: movido });
    });
    var aplicados = aplicarFifo_(id);
    var despues = limpio_(t);
    despues.unidos = ids.join(',');
    if (bodegas.length) despues.bodegas = bodegas.join('; ');
    if (aplicados.length) despues.abonos_aplicados = aplicados.map(function (a) { return a.id; }).join(',');
    registrarBitacora_(usuario.email, 'unirTerceros', 'terceros', id, antes, despues);
    return tercerosPara_(t, usuario);
  });
}

/** Lo que tiene cada repetido: {tercero_id: {pestaña: [filas]}}. */
function tercerosQueSePasa_(ids) {
  var m = {};
  ids.forEach(function (x) { m[x] = {}; });
  TERCEROS_ENLACES.forEach(function (e) {
    filas_(e[0]).forEach(function (r) {
      var x = m[String(r[e[1]])];
      if (x && !vacio_(r[e[1]])) (x[e[0]] = x[e[0]] || []).push(r);
    });
  });
  return m;
}

/** La pregunta antes de unir: qué se pasa de cada uno, en palabras y con plata, y con qué datos se completa la ficha que queda (no se puede deshacer). */
function tercerosTextoUnir_(t, repetidos, mueve) {
  var aFavor = saldosAFavor_(), hayFavor = 0, queda = limpio_(t), distintos = [];
  var lineas = repetidos.map(function (r) {
    var x = mueve[String(r.id)], partes = [], pone = tercerosLoQueFalta_(queda, r), datos = tercerosDatosTexto_(pone);
    if (!tercerosMismoDocumento_(queda, r)) distintos.push(r.nombre + ': ' + r.documento);
    Object.keys(pone).forEach(function (k) { if (k === 'margen') { queda.margen_tipo = pone.margen.tipo; queda.margen_valor = pone.margen.valor; } else queda[k] = pone[k]; });
    TERCEROS_ENLACES.forEach(function (e) {
      var n = (x[e[0]] || []).length;
      if (!n) return;
      var s = n + ' ' + (n === 1 ? e[2] : e[3]);
      if (e[0] === 'ventas') {
        var debe = facturasAbiertas_(r.id).reduce(function (a, v) { return a + pesos_(v.saldo); }, 0);
        if (debe) s += ' (debe ' + formatoPesos_(debe) + ')';
      }
      if (e[0] === 'consignaciones') {
        var alla = x.consignaciones.filter(tercerosConsignado_).length;
        s += alla ? ' (todavía tiene ' + alla + ')' : ' (ya no tiene ninguno)';
      }
      partes.push(s);
    });
    var f = aFavor[String(r.id)] || 0;
    hayFavor += f;
    if (f) partes.push(formatoPesos_(f) + ' a favor');
    return '• De ' + r.nombre + ': ' + (partes.length ? partes.join(', ') : 'no tiene movimientos') + '.' + (datos ? ' Se completa con su ' + datos + '.' : '');
  });
  var debe = facturasAbiertas_(t.id).length || repetidos.some(function (r) { return facturasAbiertas_(r.id).length; });
  return 'Todo esto pasa a ' + t.nombre + ':\n' + lineas.join('\n') +
    ((hayFavor || aFavor[String(t.id)]) && debe ? '\nLo que hay a favor se aplica a la factura más vieja.' : '') +
    (distintos.length ? '\nOJO: tienen documentos distintos (' + [t.nombre + ': ' + queda.documento].concat(distintos).join('; ') + '). Si no son la misma persona, cancele.' : '') +
    '\n' + (repetidos.length === 1 ? repetidos[0].nombre + ' queda inactivo' : 'Los repetidos quedan inactivos') + ' y esto no se puede deshacer desde la app. ¿Unir?';
}

/**
 * Deja una sola bodega de consignación para el cliente unido: la que ya tenía o, si no tenía, la del repetido con el nombre nuevo.
 * Los equipos que estaban en las otras se pasan a esa (con su movimiento) y las vacías se quitan. Devuelve lo hecho, en palabras.
 */
function tercerosUnirBodegas_(t, ids, usuario) {
  function activa(b) { return tipoBodega_(b.tipo) === 'consignacion' && (vacio_(b.activa) || bool_(b.activa)); }
  var hecho = [], deOtros = filas_('bodegas').filter(function (b) { return ids.indexOf(String(b.tercero_id)) !== -1; });
  var queda = filas_('bodegas').filter(function (b) { return String(b.tercero_id) === String(t.id) && activa(b); })[0];
  var sobran = deOtros.filter(activa);
  deOtros.forEach(function (b) { actualizar_('bodegas', b, { tercero_id: t.id }); });
  if (!queda && sobran.length) {
    queda = sobran.shift();
    hecho.push(queda.nombre + ' ahora es ' + tercerosNombreBodega_(t));
    actualizar_('bodegas', queda, { nombre: tercerosNombreBodega_(t) });
  }
  if (!sobran.length) return hecho;
  var vacias = {};
  sobran.forEach(function (b) { vacias[String(b.id)] = b; });
  var equipos = filas_('equipos').filter(function (e) { return vacias[String(e.bodega_id)] && esActivo_(e); });
  var movs = siguientesIds_('MI', equipos.length), ahora = ahoraISO_();
  insertarVarios_('movimientos_inventario', equipos.map(function (e, i) {
    return { id: movs[i], fecha: ahora, equipo_id: e.id, tipo: 'traslado', bodega_origen: e.bodega_id, bodega_destino: queda.id, usuario: usuario.email, nota: 'clientes unidos en ' + t.nombre };
  }));
  equipos.forEach(function (e) { actualizar_('equipos', e, { bodega_id: queda.id }); });
  sobran.forEach(function (b) { hecho.push(b.nombre + ' se quitó'); actualizar_('bodegas', b, { activa: false }); });
  if (equipos.length) hecho.push(equipos.length + (equipos.length === 1 ? ' equipo pasó' : ' equipos pasaron') + ' a ' + queda.nombre);
  return hecho;
}

/** ¿Pueden ser el mismo? Solo es "no" si los dos tienen documento y no coinciden. */
function tercerosMismoDocumento_(a, b) {
  return vacio_(a.documento) || vacio_(b.documento) || (tercerosClaveDocumento_(a.documento) || norm_(a.documento)) === (tercerosClaveDocumento_(b.documento) || norm_(b.documento));
}

/** Lo que la ficha no tiene y el repetido sí: {columna: valor, margen?: {tipo, valor}}. */
function tercerosLoQueFalta_(t, r) {
  var c = {}, margen = tercerosMargenPropio_(r).margen;
  ['telefono_whatsapp', 'documento', 'direccion', 'ciudad', 'correo', 'plazo_dias', 'cupo_cop', 'nivel_precio'].forEach(function (k) { if (vacio_(t[k]) && !vacio_(r[k])) c[k] = r[k]; });
  if (margen && !tercerosMargenPropio_(t).margen) c.margen = margen;
  return c;
}

/** "WhatsApp, ciudad, plazo de 30 días y margen de 4 %" */
function tercerosDatosTexto_(c) {
  var como = {
    telefono_whatsapp: 'WhatsApp', documento: 'documento', direccion: 'dirección', ciudad: 'ciudad', correo: 'correo', plazo_dias: 'plazo de ' + num_(c.plazo_dias) + ' días', cupo_cop: 'cupo de ' + formatoPesos_(pesos_(c.cupo_cop)),
    nivel_precio: 'nivel ' + c.nivel_precio, margen: c.margen ? 'margen de ' + tercerosMargenTexto_(c.margen) : ''
  };
  var l = Object.keys(como).filter(function (k) { return c[k] !== undefined; }).map(function (k) { return como[k]; });
  return l.slice(0, -1).join(', ') + (l.length > 1 ? ' y ' : '') + (l[l.length - 1] || '');
}

/** Pone lo que faltaba (tercerosLoQueFalta_). Un WhatsApp o documento distinto no se pierde: queda en la nota. */
function tercerosCompletar_(t, falta, r, usuario) {
  var c = {}, notas = vacio_(t.nota) ? [] : [String(t.nota)];
  Object.keys(falta).forEach(function (k) { if (k !== 'margen') c[k] = falta[k]; });
  if (!vacio_(r.nota) && norm_(t.nota).indexOf(norm_(r.nota)) === -1) notas.push(String(r.nota));
  if (!vacio_(t.telefono_whatsapp) && !vacio_(r.telefono_whatsapp) && String(t.telefono_whatsapp) !== String(r.telefono_whatsapp)) notas.push('Otro WhatsApp: ' + tercerosTelefonoTexto_(r.telefono_whatsapp));
  if (!tercerosMismoDocumento_(t, r)) notas.push('Otro documento: ' + r.documento);
  if (notas.join(' · ') !== String(aCelda_(t.nota))) c.nota = textoDato_(notas.join(' · '), 500);
  var juntos = [t.tipo, r.tipo].filter(function (x) { return !vacio_(x); }).join(',');
  if (juntos) juntos = tercerosTipo_(juntos, { tipo: juntos }, true);
  if (juntos && juntos !== String(t.tipo)) c.tipo = juntos;
  if (Object.keys(c).length) actualizar_('terceros', t, c);
  if (falta.margen) tercerosCambiarMargen_(t, falta.margen, usuario, 'viene de ' + r.nombre + ' al unirlos');
}
