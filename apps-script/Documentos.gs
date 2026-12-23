/**
 * JOTA - Documentos para el cliente: remisión, recibo de abono, entrega en consignación, estado de cuenta y lista de precios.
 *
 * Aquí solo se lee. Lo que sale de estas acciones termina en un PDF o en un WhatsApp en manos del cliente final: por eso cada
 * respuesta se arma llave por llave, también para el administrador, y nunca se reenvía el objeto completo del núcleo
 * (trae costos, márgenes, la tasa del día y notas internas del cliente).
 */

function accionesDocumentos_() {
  return {
    datosRemision: { fn: accionDatosRemision_, roles: AMBOS },
    datosRecibo: { fn: accionDatosRecibo_, roles: AMBOS },
    datosConsignacion: { fn: accionDatosConsignacion_, roles: AMBOS },
    datosEstadoCuenta: { fn: accionDatosEstadoCuenta_, roles: AMBOS },
    datosListaPrecios: { fn: accionDatosListaPrecios_, roles: AMBOS }
  };
}

// ---------- Piezas comunes ----------

/** Copia solo estas llaves. */
function docsElegir_(o, llaves) {
  var r = {};
  llaves.forEach(function (k) { r[k] = o[k] === undefined ? '' : o[k]; });
  return r;
}

/** Datos del cliente que van en el documento. El id es para que la app pueda completarle el teléfono; no se imprime. */
function docsCliente_(t) {
  t = t || {};
  function s(k) { return vacio_(t[k]) ? '' : String(t[k]).trim(); }
  return { id: s('id'), nombre: s('nombre'), documento: s('documento'), direccion: s('direccion'), ciudad: s('ciudad'), telefono: s('telefono_whatsapp'), correo: s('correo') };
}

/** Quién lo hizo. Lo que entró en la carga inicial no lo hizo una persona: va vacío. Si el usuario no tiene nombre, tampoco sale su correo. */
function docsUsuario_(email) {
  var e = norm_(email), nombre = !e || e === 'migracion' || e === 'automatico' ? '' : nombreUsuario_(email);
  return nombre.indexOf('@') >= 0 ? '' : nombre;
}

/** Lo que se cargó del cuaderno o del Excel trae notas internas ("fecha por confirmar…"): no salen en un documento para el cliente. */
function docsNota_(fila, texto) {
  var cargado = norm_(fila.usuario) === 'migracion' || norm_(fila.origen) === 'migracion' || !vacio_(fila.origen_migracion);
  return cargado || vacio_(texto) ? '' : String(texto).trim();
}

/** 1234567.5 → "1.234.567,50"; 3700 → "3.700". */
function docsNumero_(n) {
  var p = redondear_(num_(n), 2).toFixed(2).split('.');
  return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] === '00' ? '' : ',' + p[1]);
}

/**
 * "270,27 USDT a $ 3.652,50", o '' si se pagó en pesos. La tasa va con sus decimales: si no, la cuenta no le da al cliente.
 * cop: en cuánto quedó el pago. Si se redondeó para pagar justo la factura, lo dice: quien multiplique ve otra cifra.
 */
function docsUsdt_(moneda, monto, tasa, cop) {
  if (String(moneda).trim().toUpperCase() !== 'USDT') return '';
  return docsNumero_(monto) + ' USDT' + (num_(tasa) ? ' a $ ' + docsNumero_(tasa) + (pesos_(num_(monto) * num_(tasa)) === pesos_(cop) ? '' : ', redondeado') : '');
}

/** Nombre del medio de pago para el cliente. Lo pagado antes de usar la app no tiene cuenta. */
function docsMedio_(cuenta) { return cuenta ? String(cuenta.nombre) : 'Pago anterior'; }

/** Los equipos que entraron sin IMEI tienen un código provisional ("SIN-IMEI-…"): es de la app y no se le muestra al cliente. */
function docsCodigo_(c) { return /^sin[\s-]?imei/i.test(String(c)) ? '' : c; }

/** Un equipo en el documento, con su precio. */
function docsEquipo_(x, precio) {
  return { producto: x.producto, imei: docsCodigo_(x.imei), serie: docsCodigo_(x.serie), procedencia: x.procedencia, bateria_pct: x.bateria_pct, precio_cop: pesos_(precio) };
}

// ---------- Valor en letras ----------

var DOCS_HASTA_29 = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiún', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis',
  'veintisiete', 'veintiocho', 'veintinueve'];
var DOCS_DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
var DOCS_CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** De 1 a 999. Siempre va antes de "mil", "millones" o "pesos": por eso "ciento un" y "veintiún", nunca "ciento uno". */
function docsCientos_(n) {
  if (n === 100) return 'cien';
  var c = Math.floor(n / 100), r = n % 100, p = [];
  if (c) p.push(DOCS_CENTENAS[c]);
  if (r && r < 30) p.push(DOCS_HASTA_29[r]);
  else if (r) p.push(DOCS_DECENAS[Math.floor(r / 10)] + (r % 10 ? ' y ' + DOCS_HASTA_29[r % 10] : ''));
  return p.join(' ');
}

/** De 1 a 999.999. Se dice "mil", no "un mil". */
function docsMiles_(n) {
  var m = Math.floor(n / 1000), r = n % 1000, p = [];
  if (m) p.push(m === 1 ? 'mil' : docsCientos_(m) + ' mil');
  if (r) p.push(docsCientos_(r));
  return p.join(' ');
}

/** 3540000 → "Tres millones quinientos cuarenta mil pesos M/CTE"; 2000000 → "Dos millones de pesos M/CTE". */
function docsEnLetras_(valor) {
  var n = Math.abs(pesos_(valor)), billones = Math.floor(n / 1e12), millones = Math.floor((n % 1e12) / 1e6), resto = n % 1e6, p = [];
  if (billones) p.push(billones === 1 ? 'un billón' : docsMiles_(billones) + ' billones');
  if (millones) p.push(millones === 1 ? 'un millón' : docsMiles_(millones) + ' millones');
  if (resto) p.push(docsMiles_(resto));
  var t = (p.join(' ') || 'cero') + (n === 1 ? ' peso' : n && !resto ? ' de pesos' : ' pesos') + ' M/CTE';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------- Remisión ----------

/**
 * datosRemision {venta_id} → {empresa, hoy, numero, fecha, cliente:{id, nombre, documento, direccion, ciudad, telefono, correo}, forma_pago ('Contado'|'Crédito'), vence,
 *  equipos:[{producto, imei, serie, procedencia, bateria_pct, precio_cop}], devueltos:[igual, no suman], total_cop, pagos:[{fecha, medio, detalle, monto_cop}],
 *  abonado, saldo (a la fecha hoy), observacion, recibe (quién los recibió, si no fue el cliente mismo), usuario, anulada, anulada_fecha, soporte_enviado, soporte_fecha}
 * La suma de los precios da el total y la suma de los pagos da lo abonado. Una factura que venía de antes no tiene equipos.
 */
function accionDatosRemision_(data) {
  var v = exigir_('ventas', data && data.venta_id, 'la factura');
  var d = detalleVenta_(v, 'asistente'); // como asistente: los costos ni siquiera se calculan
  var enPagos = 0, porAbono = {}, recibidos = [];
  // Un mismo abono puede tocar dos veces la misma factura (se corrigió el precio y se volvió a aplicar): fue un solo pago y va en un solo renglón.
  d.abonos.forEach(function (a) {
    enPagos += a.monto_cop;
    if (porAbono[a.abono_id]) porAbono[a.abono_id].monto_cop += a.monto_cop; else recibidos.push(porAbono[a.abono_id] = a);
  });
  var pagos = recibidos.map(function (a) {
    var parte = a.monto_cop < a.monto_abono ? 'parte de un pago de $ ' + docsNumero_(a.monto_abono) : '';
    return {
      fecha: a.fecha, medio: a.medio === 'Antes de esta app' ? docsMedio_(null) : a.medio,
      detalle: [docsUsdt_(a.moneda, a.monto_moneda, a.tasa, a.monto_abono), parte].filter(function (x) { return x; }).join(' · '), monto_cop: a.monto_cop
    };
  });
  // Lo pagado que no tiene un abono detrás (facturas que venían de antes) va en un renglón: así la suma siempre da lo pagado.
  if (d.abonado > enPagos) pagos.unshift({ fecha: '', medio: 'Pagos anteriores', detalle: '', monto_cop: d.abonado - enPagos });
  function equipos(devueltos) {
    return d.lineas.filter(function (l) { return l.devuelta === devueltos; }).map(function (l) { return docsEquipo_(l, l.precio_cop); });
  }
  return {
    empresa: accionGetEmpresa_(), hoy: hoyISO_(), numero: d.numero, fecha: d.fecha, cliente: docsCliente_(buscar_('terceros', 'id', v.cliente_id)),
    forma_pago: d.tipo === 'contado' ? 'Contado' : 'Crédito', vence: d.vence, equipos: equipos(false), devueltos: equipos(true), total_cop: d.total_cop,
    pagos: pagos, abonado: d.abonado, saldo: d.saldo, observacion: docsNota_(v, d.observacion), recibe: d.recibe, usuario: docsUsuario_(v.usuario),
    anulada: d.estado === 'anulada', anulada_fecha: soloFecha_(d.anulada_fecha) || '', soporte_enviado: d.soporte_enviado, soporte_fecha: d.soporte_fecha
  };
}

// ---------- Recibo de abono ----------

/**
 * Número del recibo: el consecutivo con el que se guardó el abono (AB-000012 → R-0012). No cambia nunca y no se repite;
 * la R evita confundirlo con el número de una factura.
 */
function docsNumeroRecibo_(id) { return 'R-' + numeroConCeros_(Number(String(id).replace(/\D/g, '')) || 0); }

/**
 * datosRecibo {abono_id} → {empresa, hoy, numero, fecha, cliente, monto_cop, en_letras, medio, detalle, aplicado:[{numero, fecha, monto_cop, saldo}],
 *  devuelto:[{fecha, monto_cop}] (lo que se le devolvió de este abono), sin_aplicar, saldo_cliente, a_favor, nota, usuario, anulado, soporte_enviado, soporte_fecha}
 * aplicado[].saldo (cómo quedó esa factura), saldo_cliente y a_favor son los de hoy, no los del día del abono: el documento lo dice.
 */
function accionDatosRecibo_(data) {
  var a = exigir_('abonos', data && data.abono_id, 'el abono');
  var ventas = mapa_('ventas'), porVenta = {}, orden = [], devuelto = [], suma = 0, anulado = bool_(a.anulado), monto = pesos_(a.monto_cop);
  filas_('aplicacion_abonos').forEach(function (x) {
    if (String(x.abono_id) !== String(a.id) || bool_(x.anulada)) return;
    var v = ventas[String(x.venta_id)], k = String(x.venta_id), m = pesos_(x.monto_cop);
    if (!vacio_(x.devolucion_id)) { suma += m; devuelto.push({ fecha: soloFecha_((buscar_('devoluciones', 'id', x.devolucion_id) || {}).fecha) || '', monto_cop: m }); return; }
    if (!v) return;
    suma += m;
    // Un mismo abono puede tocar dos veces la misma factura (se corrigió y se volvió a aplicar): el cliente ve un solo renglón.
    if (porVenta[k]) { porVenta[k].monto_cop += m; return; }
    porVenta[k] = { numero: vacio_(v.numero) ? '' : String(v.numero), fecha: soloFecha_(v.fecha) || '', monto_cop: m, saldo: pesos_(v.saldo) };
    orden.push(k);
  });
  return {
    empresa: accionGetEmpresa_(), hoy: hoyISO_(), numero: docsNumeroRecibo_(a.id), fecha: soloFecha_(a.fecha) || '', cliente: docsCliente_(buscar_('terceros', 'id', a.tercero_id)),
    monto_cop: monto, en_letras: docsEnLetras_(monto), medio: docsMedio_(vacio_(a.cuenta_id) ? null : buscar_('cuentas', 'id', a.cuenta_id)),
    detalle: docsUsdt_(a.moneda, a.monto_moneda, a.tasa_dia, monto), aplicado: orden.map(function (k) { return porVenta[k]; }), devuelto: devuelto,
    sin_aplicar: anulado ? 0 : Math.max(monto - suma, 0),
    saldo_cliente: facturasAbiertas_(a.tercero_id).reduce(function (s, v) { return s + pesos_(v.saldo); }, 0), a_favor: saldosAFavor_()[a.tercero_id] || 0,
    nota: docsNota_(a, a.nota), usuario: docsUsuario_(a.usuario), anulado: anulado,
    soporte_enviado: bool_(a.soporte_enviado), soporte_fecha: a.soporte_fecha || ''
  };
}

// ---------- Entrega en consignación ----------

/**
 * datosConsignacion {lote ('C-0001'; también sirve el id de una consignación, para las que venían de antes y no tienen lote)}
 * → {empresa, hoy, numero, fecha, cliente, equipos:[{producto, imei, serie, procedencia, bateria_pct, precio_cop, estado ('en_consignacion'|'vendida'|'devuelta')}],
 *    total_cop (todo lo entregado), pendiente_cop (lo que sigue en consignación), abonado_cop (lo que ya abonó de eso que sigue), nota, recibe, usuario, soporte_enviado, soporte_fecha}
 */
function accionDatosConsignacion_(data) {
  var clave = textoDato_(data && data.lote, 40);
  if (!clave) throw err_('VALIDATION', 'Falta indicar la entrega en consignación.');
  var una = buscar_('consignaciones', 'id', clave), lote = (una ? textoDato_(una.lote) : clave).toUpperCase();
  var filas = filas_('consignaciones').filter(function (c) { return una && !lote ? c.id === una.id : textoDato_(c.lote).toUpperCase() === lote; });
  if (!filas.length) throw err_('VALIDATION', 'No existe la entrega en consignación ' + clave + '.');
  var cx = { equipos: mapa_('equipos'), productos: mapa_('productos') }, abiertas = {}, total = 0, pendiente = 0, abonado = 0, notas = [];
  calcularConsignaciones_().forEach(function (x) { abiertas[x.id] = x; }); // la misma cuenta del estado de cuenta y de la pantalla de consignación
  var equipos = filas.map(function (c) {
    var e = docsEquipo_(equipoDeLinea_(c.equipo_id, cx), c.precio_pactado);
    var estado = norm_(c.estado).replace(/\s+/g, '_') || 'en_consignacion';
    e.estado = estado.indexOf('vendid') === 0 ? 'vendida' : estado.indexOf('devuelt') === 0 ? 'devuelta' : estado; // en lo cargado de antes también dice "vendido" y "devuelto"
    total += e.precio_cop;
    if (e.estado === 'en_consignacion') { pendiente += e.precio_cop; abonado += e.precio_cop - abiertas[c.id].saldo; } // lo abonado de los vendidos ya está en su factura
    var n = docsNota_(c, c.nota);
    if (n && notas.indexOf(n) === -1) notas.push(n);
    return e;
  });
  var f = filas[0];
  return {
    empresa: accionGetEmpresa_(), hoy: hoyISO_(), numero: textoDato_(f.lote), fecha: soloFecha_(f.fecha_entrega) || '', cliente: docsCliente_(buscar_('terceros', 'id', f.tercero_id)),
    equipos: equipos, total_cop: total, pendiente_cop: pendiente, abonado_cop: abonado, nota: notas.join(' · '), recibe: vacio_(f.recibe) ? '' : String(f.recibe), usuario: docsUsuario_(f.usuario),
    soporte_enviado: filas.every(function (c) { return bool_(c.soporte_enviado); }), soporte_fecha: f.soporte_fecha || ''
  };
}

// ---------- Estado de cuenta ----------

/**
 * datosEstadoCuenta {cliente_id, desde?, hasta?} → {empresa, …estadoDeCuenta_} sin costos, sin márgenes y sin la nota interna del cliente.
 * Si a una factura que venía de antes le falta el abono que explica lo ya pagado, ese pago va como un movimiento más ("Pagos anteriores"):
 * así el último saldo siempre es lo que el cliente debe menos lo que tiene a favor.
 */
function accionDatosEstadoCuenta_(data, usuario) {
  data = data || {};
  var t = tercerosFicha_(data.cliente_id, usuario, 'el cliente');
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  if (desde && hasta && desde > hasta) throw err_('VALIDATION', 'La fecha inicial no puede ser posterior a la final.');
  var e = estadoDeCuenta_(t, desde, hasta), abonos = mapa_('abonos'), devoluciones = mapa_('devoluciones'), cuentas = mapa_('cuentas'), lineas = grupos_('venta_lineas', 'venta_id');
  var movimientos = e.movimientos.map(function (m) {
    var detalle = m.detalle;
    if (m.tipo === 'abono' && m.ref_id) {
      var a = abonos[m.ref_id] || {};
      detalle = [docsMedio_(cuentas[a.cuenta_id]), docsUsdt_(a.moneda, a.monto_moneda, a.tasa_dia, a.monto_cop)].filter(function (x) { return x; }).join(' · ');
    } else if (m.tipo === 'devolucion') {
      var d = devoluciones[m.ref_id] || {};
      detalle = [docsMedio_(cuentas[d.cuenta_id]), docsUsdt_(d.moneda, d.monto_moneda, d.tasa, d.monto_cop)].filter(function (x) { return x; }).join(' · ');
    } else if (m.tipo === 'factura' && !(lineas[m.ref_id] || []).some(function (l) { return !bool_(l.devuelta); })) {
      detalle = ''; // sin equipos, o con todos devueltos, el núcleo pone la observación: en lo cargado del cuaderno es una nota interna
    }
    return { fecha: m.fecha, tipo: m.tipo, ref_id: m.ref_id, numero: m.numero, detalle: detalle, cargo: m.cargo, abono: m.abono, saldo: m.saldo };
  });
  var cliente = docsCliente_(t);
  cliente.telefono_whatsapp = cliente.telefono; // con el mismo nombre que en estadoDeCuenta_
  return {
    empresa: accionGetEmpresa_(), cliente: cliente, fecha: e.fecha, desde: e.desde, hasta: e.hasta, saldo: e.saldo, a_favor: e.a_favor, total_a_pagar: e.total_a_pagar,
    dias: e.dias, semaforo: e.semaforo,
    facturas: e.facturas.map(function (f) {
      var o = docsElegir_(f, ['id', 'numero', 'fecha', 'tipo', 'vence', 'total_cop', 'abonado', 'saldo', 'estado', 'dias', 'semaforo', 'equipos', 'productos']);
      o.detalle = (f.detalle || []).map(function (x) { return { producto: x.producto, imei: docsCodigo_(x.imei), precio_cop: x.precio_cop }; });
      return o;
    }),
    saldo_anterior: e.saldo_anterior, movimientos: movimientos,
    consignaciones: e.consignaciones.map(function (c) { var o = docsElegir_(c, ['producto', 'imei', 'fecha_entrega', 'dias', 'precio_pactado', 'abonado']); o.imei = docsCodigo_(o.imei); return o; })
  };
}

// ---------- Lista de precios ----------

/**
 * datosListaPrecios {cliente_id?, categoria?, incluir_reparacion?} → {empresa, fecha, cliente_id, cliente (nombre), telefono,
 *  productos:[{producto_id, producto, categoria, modelo, capacidad, color, procedencia, unidades, precio (null si no hay)}]}
 * Sin costos, márgenes, mínimos ni la tasa: la lista se pega en grupos de WhatsApp.
 */
function accionDatosListaPrecios_(data, usuario) {
  data = data || {};
  var l = listaDePrecios_({ cliente_id: data.cliente_id, categoria: textoDato_(data.categoria, 60), incluir_reparacion: bool_(data.incluir_reparacion) }, usuario);
  return {
    empresa: accionGetEmpresa_(), fecha: l.fecha, cliente_id: l.cliente_id, cliente: l.cliente,
    telefono: l.cliente_id ? docsCliente_(buscar_('terceros', 'id', l.cliente_id)).telefono : '',
    productos: l.productos.map(function (p) { return docsElegir_(p, ['producto_id', 'producto', 'categoria', 'modelo', 'capacidad', 'color', 'procedencia', 'unidades', 'precio']); })
  };
}
