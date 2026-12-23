/**
 * Control › Revisar datos: dice si todo lo guardado cuadra entre sí y, si no, qué es y dónde se arregla.
 * - Cada guardado queda completo o no queda. Algo puede quedar a medias solo si Google falla varias veces seguidas en plena escritura, o si alguien cambia la hoja a mano.
 * - No se avisa lo que es normal: lo de la carga inicial (facturas sin equipos, sin fecha, con el número repetido o cuyo saldo no es el total menos los abonos; abonos sin cuenta) ni lo del negocio
 *   (caja en negativo, equipos sin costo, un pedido pagado de más). Un aviso falso le quita la confianza a los demás.
 * - revisarDatos solo lee; lo único que guarda es cuántos problemas hubo (parámetro `revision_datos`), de donde sale la alerta de Inicio. Corre sola cada madrugada, después de la copia.
 * - arreglarDato corrige lo que no tiene salida en la app: vuelve a comprobar que siga mal, dice exactamente qué va a cambiar y pide confirmar.
 */

/** Problemas que se mandan a la pantalla. La cuenta sí es de todos. */
var REVISION_MAX = 300;

/** Lo que mueve la caja: pestaña (es el ref_tipo del movimiento) → cómo se llama. */
var REVISION_CAJA = {
  abonos: 'el abono', devoluciones: 'la devolución al cliente', gastos: 'el gasto', pagos_proveedor: 'el pago al proveedor', compras_usdt: 'la compra o venta de USDT', reparaciones: 'el arreglo del equipo', pagos_prestamo: 'el pago del préstamo'
};

/** Pestañas en las que se revisa lo que alguien pudo escribir mal a mano. Las demás son avisos, historia o parámetros: nada se calcula con ellas. (La de los equipos sí va: por ella se nota si borraron uno.) */
var REVISION_HOJAS = ['terceros', 'bodegas', 'productos', 'pedidos', 'pedido_lineas', 'equipos', 'reparaciones', 'ventas', 'venta_lineas', 'consignaciones', 'abonos', 'aplicacion_abonos', 'devoluciones', 'cobros',
  'cuentas', 'movimientos_caja', 'conciliaciones', 'compras_usdt', 'cuentas_por_pagar', 'pagos_proveedor', 'gastos', 'prestamos', 'pagos_prestamo', 'movimientos_inventario'];

/** Columnas que guardan el código de una fila de otra pestaña. */
var REVISION_ENLACES = {
  bodegas: { tercero_id: 'terceros' }, pedidos: { proveedor_id: 'terceros' }, pedido_lineas: { pedido_id: 'pedidos', producto_id: 'productos' },
  equipos: { producto_id: 'productos', bodega_id: 'bodegas', proveedor_id: 'terceros', pedido_linea_id: 'pedido_lineas' }, reparaciones: { equipo_id: 'equipos', proveedor_id: 'terceros', cuenta_id: 'cuentas' },
  ventas: { cliente_id: 'terceros' }, venta_lineas: { equipo_id: 'equipos' }, consignaciones: { tercero_id: 'terceros', equipo_id: 'equipos' },
  abonos: { tercero_id: 'terceros', cuenta_id: 'cuentas' }, aplicacion_abonos: { venta_id: 'ventas', devolucion_id: 'devoluciones' }, devoluciones: { tercero_id: 'terceros', cuenta_id: 'cuentas' }, cobros: { tercero_id: 'terceros' },
  movimientos_caja: { cuenta_id: 'cuentas' }, conciliaciones: { cuenta_id: 'cuentas' }, compras_usdt: { cuenta_origen: 'cuentas', wallet_id: 'cuentas' },
  cuentas_por_pagar: { proveedor_id: 'terceros', pedido_id: 'pedidos' }, pagos_proveedor: { cxp_id: 'cuentas_por_pagar', cuenta_id: 'cuentas' }, gastos: { cuenta_id: 'cuentas' },
  prestamos: { acreedor_id: 'terceros' }, pagos_prestamo: { prestamo_id: 'prestamos', cuenta_id: 'cuentas' }, movimientos_inventario: { equipo_id: 'equipos' }
};
var REVISION_DESTINOS = {
  terceros: 'Un cliente o proveedor', bodegas: 'Una bodega', productos: 'Un producto', pedidos: 'Un pedido', pedido_lineas: 'Un renglón de un pedido', equipos: 'Un equipo', ventas: 'Una factura',
  devoluciones: 'Una devolución', cuentas: 'Una cuenta', cuentas_por_pagar: 'Una deuda', prestamos: 'Un préstamo'
};

/** Columnas de COLUMNAS_NUMERO que son un sí o un no. */
var REVISION_SI_NO = ['activo', 'activa', 'anulada', 'anulado', 'soporte_enviado', 'bajo_minimo', 'costo_estimado', 'fija', 'gmf', 'conciliado', 'editable', 'leida', 'visible', 'enviada'];

/** Estados que conoce la app. (Los de equipos y facturas se revisan con ellos: la app los corrige sola.) */
var REVISION_ESTADOS = {
  consignaciones: ['en_consignacion', 'vendida', 'devuelta'], pedidos: ['abierto', 'recibido parcial', 'recibido', 'cerrado', 'anulado'], cuentas_por_pagar: ['pendiente', 'parcial', 'pagada', 'anulada']
};
var REVISION_ESTADOS_EQUIPO = ['disponible', 'consignado', 'reparacion', 'vendido', 'baja', 'anulado'];

/** Fechas que sí pueden ser de más adelante. */
var REVISION_FUTURAS = ['vence', 'fecha_estimada', 'promesa_fecha'];

/** Los que se dicen en femenino. */
var REVISION_ELLA = ['devoluciones', 'compras_usdt', 'ventas', 'cuentas_por_pagar', 'conciliaciones', 'consignaciones'];

function accionesRevision_() {
  return {
    revisarDatos: { fn: accionRevisarDatos_, roles: SOLO_ADMIN },
    arreglarDato: { fn: accionArreglarDato_, roles: SOLO_ADMIN }
  };
}

// ---------- Revisar ----------

/** revisarDatos {} → {fecha, revisado: ['1.204 equipos', …], total, problemas: [{grupo, texto, que_hacer, abrir?: {tipo, id}, ruta?: {sec, op, params}, arreglo?: {tipo, id, tabla?, pide_bodega?, bodega_id?}}]}. */
function accionRevisarDatos_() {
  var r = revisionCompleta_();
  revisionGuardar_(r);
  r.problemas = r.problemas.slice(0, REVISION_MAX);
  return r;
}

/** Las partes de la revisión, en el orden en que salen. */
function revisionGrupos_() {
  return [
    { nombre: 'Caja y bancos', fn: revisionCaja_ }, { nombre: 'Facturas y abonos', fn: revisionFacturas_ }, { nombre: 'Equipos', fn: revisionEquipos_ },
    { nombre: 'Compras y pagos a proveedores', fn: revisionCompras_ }, { nombre: 'Datos mal escritos en la hoja', fn: revisionHoja_ }
  ];
}

/** Revisa todo. No toma el turno de guardado: si algo no cuadra, espera a que termine quien esté guardando y lo vuelve a leer. Solo vale lo que sale las dos veces. */
function revisionCompleta_() {
  var r = revisionPasada_();
  if (!r.total) return r;
  var lock = LockService.getScriptLock(), antes = {};
  if (lock.tryLock(15000)) lock.releaseLock();
  r.problemas.forEach(function (p) { antes[p.texto] = true; });
  reiniciarCache_();
  r = revisionPasada_();
  r.problemas = r.problemas.filter(function (p) { return antes[p.texto]; });
  r.total = r.problemas.length;
  return r;
}

function revisionPasada_() {
  var cx = revisionLeer_(), problemas = [];
  revisionGrupos_().forEach(function (g) {
    g.fn(cx, function (texto, queHacer, mas) { problemas.push(Object.assign({ grupo: g.nombre, texto: texto, que_hacer: queHacer }, mas)); });
  });
  var revisado = [['equipos', 'equipo', 'equipos'], ['ventas', 'factura', 'facturas'], ['consignaciones', 'entrega en consignación', 'entregas en consignación'], ['abonos', 'abono', 'abonos'], ['pedidos', 'pedido', 'pedidos'],
    ['pagos_proveedor', 'pago a proveedores', 'pagos a proveedores'], ['gastos', 'gasto', 'gastos'], ['movimientos_caja', 'movimiento de caja', 'movimientos de caja']]
    .filter(function (x) { return cx.filas(x[0]).length; })
    .map(function (x) { var n = cx.filas(x[0]).length; return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' ' + (n === 1 ? x[1] : x[2]); });
  return { fecha: ahoraISO_(), revisado: revisado, total: problemas.length, problemas: problemas };
}

/** Las filas, los mapas y los grupos de cada pestaña, armados una sola vez. Si un código está repetido se usa la primera fila (revisionHoja_ avisa de las otras). */
function revisionLeer_() {
  var filas = {}, mapas = {}, grupos = {}, repetidas = {}, numeros = {}, nombres = {}, costos;
  var cx = {
    /** Pedidos con un pago que quedó con dos valores: mientras no se sepa cuál es, tampoco cuánto costaron sus equipos. */
    pagoDudoso: Object.create(null),
    filas: function (t) {
      if (filas[t]) return filas[t];
      var m = mapas[t] = Object.create(null);
      repetidas[t] = [];
      return (filas[t] = filas_(t).filter(function (r) {
        var id = String(r.id);
        if (vacio_(id)) return true;
        if (m[id]) { repetidas[t].push([m[id], r]); return false; }
        m[id] = r;
        return true;
      }));
    },
    mapa: function (t) { cx.filas(t); return mapas[t]; },
    repetidas: function (t) { cx.filas(t); return repetidas[t]; },
    grupos: function (t, campo) {
      var k = t + '|' + campo, g = grupos[k];
      if (g) return g;
      g = grupos[k] = Object.create(null);
      cx.filas(t).forEach(function (r) { var v = String(r[campo]); (g[v] = g[v] || []).push(r); });
      return g;
    },
    /** Columnas de la fila con algo que la app no puede leer: un número escrito como texto o un estado que no existe. */
    malEscrito: function (t, r) {
      var c = numeros[t] = numeros[t] || ESQUEMA[t].filter(function (c) { return COLUMNAS_NUMERO.indexOf(c) !== -1 && REVISION_SI_NO.indexOf(c) === -1; }), estados = REVISION_ESTADOS[t];
      var mal = c.filter(function (c) { return typeof r[c] !== 'number' && !vacio_(r[c]); });
      if (estados && !vacio_(r.estado) && estados.indexOf(t === 'consignaciones' ? consigEstado_(r) : norm_(r.estado)) === -1) mal.push('estado');
      return mal;
    },
    /** ¿Alguna de esas filas está mal escrita? Mientras no la corrijan en la hoja, lo que depende de ella no se puede comparar: se avisa solo de la celda. */
    dudosa: function (t, l) { return (l || []).some(function (r) { return cx.malEscrito(t, r).length > 0; }); },
    /** ¿Alguna fila de esa pestaña está mal escrita, repetida o apunta a algo que no existe? */
    danada: function (t) {
      var enlaces = REVISION_ENLACES[t] || {};
      return cx.repetidas(t).length > 0 || cx.dudosa(t, cx.filas(t)) || cx.filas(t).some(function (r) { return Object.keys(enlaces).some(function (c) { return !vacio_(r[c]) && !cx.mapa(enlaces[c])[String(r[c])]; }); });
    },
    /** {costo_cop, flete} de un equipo según su pedido y sus fletes. null si es a mano, si todavía es estimado (lo que falta por pagar en USDT cambia con la tasa y se pone al día de madrugada) o si hay algo dañado en las compras. */
    costo: function (eq) {
      if (costos === undefined) costos = ['pedidos', 'pedido_lineas', 'cuentas_por_pagar', 'pagos_proveedor'].some(cx.danada) ? null : contextoCostos_();
      var c = costos && costoCalculado_(eq, costos);
      return c && (!c.estimado || !bool_(eq.costo_estimado)) ? c : null;
    },
    /** ¿Hay otro vivo que se ve igual (de la misma persona, por el mismo valor y del mismo día)? Suele ser el que volvieron a registrar porque el primero falló. */
    igual: function (t, r) {
      var n = nombres[t];
      if (!n) { n = nombres[t] = Object.create(null); cx.filas(t).forEach(function (x) { if (anulado_(x)) return; var k = revisionNombre_(t, x, cx); n[k] = (n[k] || 0) + 1; }); }
      return n[revisionNombre_(t, r, cx)] > 1;
    }
  };
  return cx;
}

/** Guarda cuántos problemas hubo. Si justo alguien está guardando no se espera: la próxima vez queda. */
function revisionGuardar_(r) {
  try {
    conLock_(function () { fijarParametro_('revision_datos', JSON.stringify({ fecha: r.fecha, problemas: r.total }), 'Última vez que se revisaron los datos (Control › Revisar datos)'); }, 3000);
  } catch (e) { console.warn('resultado de la revisión sin guardar: ' + e); }
}

/** {fecha, problemas} de la última revisión, o null. */
function revisionUltima_() {
  try { return JSON.parse(parametroTexto_('revision_datos', '') || 'null'); } catch (e) { return null; }
}

/** Cada madrugada, después de la copia. Nunca falla: lo que importa es la copia. */
function revisionDiaria_() {
  try { reiniciarCache_(); revisionGuardar_(revisionCompleta_()); } catch (e) { console.warn('no se pudieron revisar los datos: ' + e); }
}

// ---------- Cómo se dice ----------

/** 'El abono de CLIENTE UNO por $500.000 del 12-dic-2026'. */
function revisionNombre_(tabla, r, cx) {
  var dia = soloFecha_(r.fecha) ? ' del ' + fechaTexto_(r.fecha) : '';
  function de(campo, antes) { var t = vacio_(r[campo]) ? null : cx.mapa('terceros')[String(r[campo])]; return t ? antes + t.nombre : ''; }
  function plata(antes, monto, cop) { var usdt = String(r.moneda).trim().toUpperCase() === 'USDT', v = Math.abs(usdt ? num_(monto) : pesos_(cop)); return v ? antes + (usdt ? formatoUsdt_(v) : formatoPesos_(v)) : ''; }
  function equipo(id) { var e = cx.mapa('equipos')[String(id)]; return e ? equiposTexto_(e, cx.mapa('productos')) : 'un equipo'; }
  function cuenta(id) { var c = cx.mapa('cuentas')[String(id)]; return c ? String(c.nombre) : 'una cuenta que no existe'; }
  function pedido(id) { var p = cx.mapa('pedidos')[String(id)]; return 'pedido ' + (p ? comprasNombrePedido_(p) : 'que no existe'); }
  function factura(id) { var v = cx.mapa('ventas')[String(id)]; return v ? 'la factura ' + ventasNumero_(v) : 'una factura'; }
  if (tabla === 'ventas') return 'La factura ' + ventasNumero_(r) + de('cliente_id', ' de ');
  if (tabla === 'venta_lineas') return 'Un equipo de ' + factura(r.venta_id);
  if (tabla === 'equipos') return equiposTexto_(r, cx.mapa('productos'));
  if (tabla === 'consignaciones') return 'La entrega en consignación de ' + equipo(r.equipo_id) + de('tercero_id', ' a ');
  if (tabla === 'abonos') return 'El abono' + de('tercero_id', ' de ') + plata(' por ', r.monto_moneda, r.monto_cop) + dia;
  if (tabla === 'aplicacion_abonos') return vacio_(r.devolucion_id) ? 'Lo abonado a ' + factura(r.venta_id) : 'Lo que se devolvió de un abono';
  if (tabla === 'devoluciones') return 'La devolución' + plata(' de ', r.monto_moneda, r.monto_cop) + de('tercero_id', ' a ') + dia;
  if (tabla === 'cobros') return 'Lo que se anotó de un cobro' + de('tercero_id', ' a ') + dia;
  if (tabla === 'gastos') return 'El gasto "' + r.descripcion + '"' + (pesos_(r.valor) ? ' por ' + formatoPesos_(pesos_(r.valor)) : '') + dia;
  if (tabla === 'pagos_proveedor') {
    if (!vacio_(r.cruce_id)) return 'Lo pagado de más' + de('proveedor_id', ' a ') + ' que se usó en otra deuda' + plata(' (', r.monto, r.monto_cop) + (num_(r.monto) ? dia + ')' : dia);
    return (num_(r.monto) < 0 ? 'La devolución' : 'El pago') + plata(' de ', r.monto, r.monto) + de('proveedor_id', num_(r.monto) < 0 ? ' de ' : ' a ') + dia;
  }
  if (tabla === 'cuentas_por_pagar') return 'La deuda "' + (norm_(r.concepto) === 'mercancia' ? 'Mercancía' : r.concepto || 'Deuda') + (vacio_(r.pedido_id) ? '' : ' del ' + pedido(r.pedido_id)) + '"' + de('proveedor_id', ' con ');
  if (tabla === 'pedidos') return 'El pedido ' + comprasNombrePedido_(r) + de('proveedor_id', ' de ');
  if (tabla === 'pedido_lineas') return 'Un renglón del ' + pedido(r.pedido_id);
  if (tabla === 'compras_usdt') return (norm_(r.tipo) === 'venta' ? 'La venta de ' : 'La compra de ') + (num_(r.usdt) ? formatoUsdt_(num_(r.usdt)) : 'USDT') + dia;
  if (tabla === 'movimientos_caja') return 'Un movimiento de ' + cuenta(r.cuenta_id) + dia + (vacio_(r.nota) ? '' : ' ("' + r.nota + '")');
  if (tabla === 'conciliaciones') return 'La conciliación de ' + cuenta(r.cuenta_id) + dia;
  if (tabla === 'reparaciones') return 'El arreglo "' + r.descripcion + '" de ' + equipo(r.equipo_id);
  if (tabla === 'prestamos') return 'El préstamo ' + r.nombre;
  if (tabla === 'pagos_prestamo') { var p = cx.mapa('prestamos')[String(r.prestamo_id)]; return (num_(r.capital) < 0 ? 'Lo que entró del préstamo ' : 'El pago del préstamo ') + (p ? p.nombre : 'que no existe') + dia; }
  if (tabla === 'movimientos_inventario') return 'La historia de ' + equipo(r.equipo_id) + ' (' + r.tipo + dia + ')';
  if (tabla === 'cuentas') return 'La cuenta ' + r.nombre;
  if (tabla === 'bodegas') return 'La bodega ' + r.nombre;
  if (tabla === 'productos') return 'El producto ' + nombreProducto_(r);
  return String(r.nombre || 'Una fila de la pestaña "' + tabla + '"');
}

/** Dónde se abre en la app: {abrir} para lo que tiene ficha, {ruta} para lo demás, {} si no se abre. */
function revisionAbrir_(tabla, r) {
  var dia = soloFecha_(r.fecha);
  function bancos(cuenta) { return { ruta: resumenRuta_('finanzas', 'bancos', dia ? { c: cuenta, desde: dia, hasta: dia } : { c: cuenta }) }; } // sin el día saldrían solo los movimientos de este mes
  if (tabla === 'gastos' && bool_(r.anulado)) return bancos(r.cuenta_id); // ya no tiene ventana: se ve el movimiento que dejó
  var ficha = { ventas: 'factura', abonos: 'abono', devoluciones: 'devolucion', gastos: 'gasto', equipos: 'equipo', cuentas_por_pagar: 'deuda' }[tabla];
  if (ficha) return { abrir: { tipo: ficha, id: r.id } };
  if (tabla === 'pagos_proveedor') return { abrir: { tipo: 'deuda', id: r.cxp_id } };
  if (tabla === 'reparaciones') return { abrir: { tipo: 'equipo', id: r.equipo_id } };
  if (tabla === 'venta_lineas') return { abrir: { tipo: 'factura', id: r.venta_id } };
  if (tabla === 'consignaciones') return { ruta: resumenRuta_('cartera', 'consignacion', { t: r.tercero_id }) };
  if (tabla === 'pedidos' || tabla === 'pedido_lineas') return { ruta: resumenRuta_('compras', 'pedidos', { p: tabla === 'pedidos' ? r.id : r.pedido_id }) };
  if (tabla === 'terceros') return { ruta: preciosEsCliente_(r) || vacio_(r.tipo) ? resumenRuta_('ventas', 'clientes', { t: r.id }) : resumenRuta_('compras', 'proveedores', { t: r.id }) };
  if (tabla === 'cobros') return { ruta: resumenRuta_('cartera', 'estado', { t: r.tercero_id }) };
  if (tabla === 'compras_usdt') return bancos(r.wallet_id);
  if (tabla === 'movimientos_caja' || tabla === 'conciliaciones') return bancos(r.cuenta_id);
  if (tabla === 'pagos_prestamo') return { ruta: resumenRuta_('finanzas', 'plan', { prestamo: r.prestamo_id, ver: 'pagos' }) };
  return {};
}

/** 'En la hoja, pestaña "ventas", fila 14, columna "estado"'. */
function revisionCelda_(tabla, r, columna) { return 'En la hoja, pestaña "' + tabla + '", fila ' + r._fila + ', columna "' + columna + '"'; }

/** Qué hacer. Si puede ser que alguien borró sin querer una fila de esa pestaña, lo primero es recuperarla. */
function revisionHacer_(tabla, que) {
  return tabla ? 'Si borró una fila de la pestaña "' + tabla + '" sin querer, recupérela primero (en la hoja: Archivo › Historial de versiones). Si no, ' + que : que.charAt(0).toUpperCase() + que.slice(1);
}

/** Valor en la moneda de la cuenta. */
function revisionPlata_(monto, cuenta) { return cuenta && monedaCuenta_(cuenta) === 'USDT' ? formatoUsdt_(Math.abs(num_(monto))) : formatoPesos_(Math.abs(pesos_(monto))); }

function revisionAnulado_(tabla) { return REVISION_ELLA.indexOf(tabla) === -1 ? 'anulado' : 'anulada'; }

// ---------- Caja y bancos ----------

/**
 * Lo que un registro vivo tuvo que mover en la caja; con esto se comprueba y, si falta, se anota: [{cuenta_id, tipo, monto, monto_cop, tasa, nota}].
 * monto null: se movió en USDT con una tasa que solo guarda el movimiento. [] = no movió ninguna cuenta. null = no se puede asegurar (viene de antes de esta app, o su cuenta no existe).
 * Los intereses de un préstamo salen con su gasto: solo están aquí (tipo 'gasto') si ese gasto no quedó.
 */
function revisionPatas_(tabla, r, cx, movs) {
  var cuentas = cx.mapa('cuentas'), creado = !vacio_(r.creado);
  function quien(id) { var t = cx.mapa('terceros')[String(id)]; return t ? String(t.nombre) : ''; }
  if (tabla === 'compras_usdt') {
    if (!creado || !cuentas[String(r.cuenta_origen)] || !cuentas[String(r.wallet_id)]) return null;
    var s = norm_(r.tipo) === 'venta' ? -1 : 1, tipo = s > 0 ? 'compra_usdt' : 'venta_usdt', usdt = num_(r.usdt), pesos = pesos_(r.cop);
    return [{ cuenta_id: r.cuenta_origen, tipo: tipo, monto: -s * pesos, monto_cop: -s * pesos, tasa: '', nota: r.nota },
      { cuenta_id: r.wallet_id, tipo: tipo, monto: s * usdt, monto_cop: s * pesos, tasa: usdt ? redondear_(pesos / usdt, 8) : '', nota: r.nota }];
  }
  if (vacio_(r.cuenta_id)) return [];
  var c = cuentas[String(r.cuenta_id)], enUsdt = !!c && monedaCuenta_(c) === 'USDT';
  if (!c) return null;
  function pata(tipo, monto, cop, tasa, nota) { return [{ cuenta_id: c.id, tipo: tipo, monto: monto, monto_cop: cop, tasa: enUsdt ? tasa : '', nota: nota }]; }
  if (tabla === 'abonos') return pata('abono', num_(r.monto_moneda), pesos_(r.monto_cop), r.tasa_dia, quien(r.tercero_id));
  if (tabla === 'devoluciones') return pata('devolucion_cliente', -num_(r.monto_moneda), -pesos_(r.monto_cop), r.tasa, quien(r.tercero_id));
  if (tabla === 'gastos') {
    var origen = gastosOrigen_(r);
    if (['gmf', 'ajuste', 'baja', 'por_pagar'].indexOf(origen) !== -1) return []; // su plata sale con otro registro, o no sale
    if (origen === 'migracion' || !creado) return null;
    return pata('gasto', -Math.abs(num_(vacio_(r.monto_moneda) ? r.valor : r.monto_moneda)), -Math.abs(pesos_(r.valor)), r.tasa, r.descripcion);
  }
  if (tabla === 'pagos_proveedor') {
    var signo = num_(r.monto) < 0 ? 1 : -1, monto = Math.abs(num_(r.monto)), cop = Math.abs(pesos_(r.monto_cop)), deudaUsdt = String(r.moneda).trim().toUpperCase() === 'USDT', tasa = num_(r.tasa);
    var mueve = !enUsdt ? (!creado ? cop : deudaUsdt ? Math.round(monto * tasa) : monto) : deudaUsdt ? monto : tasa > 0 ? redondear_(monto / tasa, 2) : 0, deuda = cx.mapa('cuentas_por_pagar')[String(r.cxp_id)], prov = quien(r.proveedor_id);
    return pata('pago_proveedor', mueve ? signo * mueve : null, signo * cop, deudaUsdt ? r.tasa : mueve ? cop / mueve : '', (signo > 0 ? 'Devolución · ' : '') + (deuda ? comprasNombreDeuda_(deuda) : 'Pago') + (prov ? ' · ' + prov : ''));
  }
  if (!creado) return null;
  if (tabla === 'reparaciones') {
    var valor = pesos_(r.valor_cop), eq = cx.mapa('equipos')[String(r.equipo_id)];
    return valor > 0 ? pata('reparacion', enUsdt ? null : -valor, -valor, '', textoDato_('Arreglo de ' + (eq ? equiposTexto_(eq, cx.mapa('productos')) : 'un equipo') + ': ' + r.descripcion, 300)) : [];
  }
  var capital = pesos_(r.capital), interes = pesos_(r.interes), prestamo = cx.mapa('prestamos')[String(r.prestamo_id)], de = prestamo ? prestamo.nombre : '';
  var sinGasto = interes > 0 && !movs.de['gastos|' + r.gasto_id] && !(cx.grupos('gastos', 'ref_id')[String(r.id)] || []).some(function (g) { return g.origen === 'interes' && !bool_(g.anulado); });
  return (capital ? pata('prestamo', enUsdt ? null : -capital, -capital, '', (capital > 0 ? 'Abono a capital ' : 'Entró dinero del préstamo ') + de) : [])
    .concat(sinGasto ? pata('gasto', enUsdt ? null : -interes, -interes, '', 'Intereses ' + de) : []);
}

/** ¿El movimiento es por el mismo valor? Los pesos de lo que se movió en USDT pueden bailar por el redondeo. */
function revisionMismoValor_(m, p) {
  if (p.monto !== null && Math.abs(num_(m.monto) - p.monto) > 0.011) return false;
  if (vacio_(m.monto_cop)) return true;
  return Math.abs(num_(m.monto_cop) - p.monto_cop) <= (p.monto === null ? 1000 + Math.abs(p.monto_cop) * 0.01 : 5);
}

/** Saca de los sueltos el gasto del 4x1000 que quedó sin su movimiento y que es de esta salida: misma cuenta, mismo día y su valor. */
function revisionGmfSuelto_(p, fecha, movs) {
  return (p.monto < 0 && (movs.sueltos[revisionClaveGmf_(p.cuenta_id, fecha, Math.round(Math.abs(p.monto) * parametroNum_('gmf_4x1000', 0.004)))] || []).shift()) || null;
}
function revisionClaveGmf_(cuenta, fecha, valor) { return [cuenta, soloFecha_(fecha), pesos_(valor)].join('|'); }

/**
 * Por qué sobra un gasto que la app anotó sola (un 4x1000, un ajuste, una deuda, los intereses de un préstamo, la pérdida de un equipo): [por qué, pestaña a la que le falta esa fila o '']. null si va bien.
 */
function revisionSobra_(g, x, cx) {
  var id = String(g.ref_id), de = { por_pagar: ['cuentas_por_pagar', 'la deuda de la que sale'], interes: ['pagos_prestamo', 'el pago del préstamo del que sale'], baja: ['equipos', 'ese equipo'] };
  if (g.origen === 'gmf' || g.origen === 'ajuste') return (g.origen === 'gmf' ? x.gmf : x.vivos)[id] ? null : ['esa plata no salió de ninguna cuenta', ''];
  if (!Object.prototype.hasOwnProperty.call(de, g.origen)) return null;
  var d = de[g.origen], r = cx.mapa(d[0])[id], baja = g.origen === 'baja';
  if (!r) return [d[1] + ' ya no está', d[0]];
  return (baja ? estadoEquipo_(r.estado) === 'baja' : !anulado_(r)) ? null : [d[1] + (baja ? ' no está dado de baja' : ' está ' + revisionAnulado_(d[0])), ''];
}

/**
 * Los movimientos vivos: por id, por el registro del que salen (sin el 4x1000) y el 4x1000 de cada salida. sobran: {gasto: lo de revisionSobra_}.
 * Los gastos de 4x1000: anotado, los de cada salida; sueltos, los que se quedaron sin ella, por cuenta, día y valor.
 */
function revisionMovimientos_(cx) {
  var x = { vivos: Object.create(null), de: Object.create(null), gmf: Object.create(null), anotado: Object.create(null), sobran: Object.create(null), sueltos: Object.create(null) };
  cx.filas('movimientos_caja').forEach(function (m) {
    if (bool_(m.anulado)) return;
    x.vivos[String(m.id)] = m;
    if (m.tipo === 'gmf') { x.gmf[String(m.ref_id)] = m; return; }
    var k = m.ref_tipo + '|' + m.ref_id;
    (x.de[k] = x.de[k] || []).push(m);
  });
  cx.filas('gastos').forEach(function (g) {
    if (bool_(g.anulado)) return;
    var por = revisionSobra_(g, x, cx), id = String(g.ref_id), k;
    if (por) x.sobran[String(g.id)] = por;
    if (g.origen !== 'gmf') return;
    (x.anotado[id] = x.anotado[id] || []).push(g);
    if (!x.vivos[id]) { k = revisionClaveGmf_(g.cuenta_id, g.fecha, g.valor); (x.sueltos[k] = x.sueltos[k] || []).push(g); }
  });
  return x;
}

/** Compara lo que debió moverse con lo que hay. → {faltan: [pata], distintos: [[pata, movimiento]], sobran: [movimiento]}. */
function revisionComparar_(patas, movs) {
  var libres = movs.slice(), faltan = [], distintos = [];
  function saca(sirve) { for (var i = 0; i < libres.length; i++) if (sirve(libres[i])) return libres.splice(i, 1)[0]; return null; }
  var pendientes = patas.filter(function (p) { return !saca(function (m) { return String(m.cuenta_id) === String(p.cuenta_id) && revisionMismoValor_(m, p); }); });
  pendientes.forEach(function (p) {
    var m = saca(function (x) { return String(x.cuenta_id) === String(p.cuenta_id); }) || saca(function () { return true; });
    if (m) distintos.push([p, m]); else faltan.push(p);
  });
  return { faltan: faltan, distintos: distintos, sobran: libres };
}

function revisionCaja_(cx, nota) {
  var movs = revisionMovimientos_(cx), cuentas = cx.mapa('cuentas'), vistos = Object.create(null), rehace = Object.create(null);
  function donde(m) { var c = cuentas[String(m.cuenta_id)]; return c ? String(c.nombre) : 'una cuenta que no existe'; }
  function plata(m) { return revisionPlata_(m.monto, cuentas[String(m.cuenta_id)]); }
  function lugares(l) { return l.map(donde).filter(function (x, i, todos) { return todos.indexOf(x) === i; }).join(' y '); }
  /** 'allá quedaron $500.000 en Efectivo'. Si el nombre del registro no dice su valor en esa moneda, también cuánto es; si los USDT son los mismos, lo que no cuadra son los pesos. */
  function difieren(l, nombre) {
    var otros = l.filter(function (d) { return d[0].monto !== null && (String(d[0].cuenta_id) !== String(d[1].cuenta_id) || Math.abs(num_(d[1].monto) - d[0].monto) > 0.011); }), hay = otros.length > 0;
    return (hay ? otros : l.slice(0, 1)).map(function (d) {
      var es = hay ? plata(d[0]) : formatoPesos_(Math.abs(d[0].monto_cop));
      return ((' ' + nombre + ' ').indexOf(' ' + es + ' ') === -1 ? 'son ' + es + ' y ' : '') + 'allá quedaron ' + (hay ? plata(d[1]) : 'por ' + formatoPesos_(Math.abs(num_(d[1].monto_cop)))) + ' en ' + donde(d[1]);
    }).join(' y ');
  }

  Object.keys(REVISION_CAJA).forEach(function (tabla) {
    cx.filas(tabla).forEach(function (r) {
      var k = tabla + '|' + r.id, suyos = movs.de[k] || [], ella = REVISION_ELLA.indexOf(tabla) !== -1, lo = ella ? 'la' : 'lo', quita = (tabla === 'gastos' ? 'elimíne' : 'anúle') + lo, rehacer = quita + ' y regístre' + lo + ' otra vez';
      vistos[k] = true;
      function avisar(texto, queHacer, arregla) {
        if (cx.dudosa(tabla, [r]) || cx.dudosa('movimientos_caja', suyos)) return;
        var mas = revisionAbrir_(tabla, r);
        if (arregla) mas.arreglo = { tipo: 'caja', tabla: tabla, id: r.id };
        nota(revisionNombre_(tabla, r, cx) + texto, queHacer, mas);
      }
      if (tabla === 'gastos' && movs.sobran[String(r.id)]) return; // se avisa más abajo
      if (anulado_(r)) {
        if (suyos.length) avisar(' está ' + revisionAnulado_(tabla) + ', pero su plata sigue contando en ' + lugares(suyos) + '.', 'Toque "Arreglar" y la app la saca de la caja.', true);
        return;
      }
      if (tabla === 'devoluciones' && revisionDevuelto_(r, cx) !== pesos_(r.monto_cop)) return; // hay que hacerla otra vez: se avisa con los abonos
      if (tabla === 'pagos_proveedor' && !vacio_(r.cruce_id)) {
        var par = cx.mapa(tabla)[String(r.cruce_id)];
        if (!par || bool_(par.anulado)) avisar(' quedó a medias: solo está en una de las dos deudas.', 'Ábralo, anule ese pago y hágalo otra vez.');
        else if (num_(r.monto) < 0 && Math.abs(num_(r.monto) + num_(par.monto)) > 0.011 && !cx.dudosa(tabla, [par])) {
          cx.pagoDudoso[r.pedido_id] = cx.pagoDudoso[par.pedido_id] = true;
          avisar(' no es lo mismo en las dos deudas: en la otra quedó por ' + revisionPlata_(par.monto, par) + '.', 'Ábralo, anule ese pago y hágalo otra vez.');
        }
        return;
      }
      var patas = revisionPatas_(tabla, r, cx, movs);
      if (!patas) return;
      if (!patas.length) {
        if (suyos.length) avisar(' dice que no movió ninguna cuenta, pero en ' + lugares(suyos) + ' hay ' + suyos.map(plata).join(' y ') + '.', 'Mire si esa plata sí se movió; después ' + rehacer + '.');
        else if (r.origen === 'ajuste' && Math.abs(pesos_(r.valor) + pesos_(movs.vivos[String(r.ref_id)].monto_cop)) > 5 && !cx.dudosa('movimientos_caja', [movs.vivos[String(r.ref_id)]])) avisar(' no coincide con la caja: allá quedaron ' + formatoPesos_(Math.abs(pesos_(movs.vivos[String(r.ref_id)].monto_cop))) + ' en ' + donde(movs.vivos[String(r.ref_id)]) + '.',
          'Mire cuál es el valor correcto; después, en Finanzas › Conciliar, deshaga esa conciliación y hágala otra vez.');
        return;
      }
      var x = revisionComparar_(patas, suyos);
      if (x.sobran.length) avisar(' está ' + suyos.length + ' veces en la caja (' + lugares(suyos) + ').', 'Ábralo, ' + rehacer + ': así queda una sola vez.');
      else if (x.distintos.length) {
        if (tabla === 'pagos_proveedor') cx.pagoDudoso[r.pedido_id] = true;
        avisar(' no coincide con la caja: ' + difieren(x.distintos, revisionNombre_(tabla, r, cx)) + '.', 'Mire cuál es el valor correcto; después ' + rehacer + ' con ese valor.');
      } else if (x.faltan.length) {
        var sabe = x.faltan.every(function (p) { return p.monto !== null; });
        x.faltan.forEach(function (p) { var g = revisionGmfSuelto_(p, r.fecha, movs); if (g) rehace[g.ref_id] = true; }); // su 4x1000 se arregla junto con ella
        avisar(' no quedó en la caja: ' + revisionJuntas_(x.faltan).map(function (p) { return donde(p) + ' sale con ' + (sabe ? plata(p) : formatoPesos_(Math.abs(p.monto_cop))) + (p.monto_cop < 0 ? ' de más' : ' de menos'); }).join(' y ') + '.' +
          (tabla === 'pagos_prestamo' && x.faltan.some(function (p) { return p.tipo === 'gasto'; }) ? ' Sus intereses tampoco están en los gastos.' : ''),
          sabe ? (!cx.igual(tabla, r) ? 'Toque' : ella ? 'Hay otra igual. Si es la misma dos veces, abra esta y ' + quita + '; si son dos distintas, toque' : 'Hay otro igual. Si es el mismo dos veces, abra este y ' + quita + '; si son dos distintos, toque') + ' "Arreglar" y la app anota ese movimiento.' : tabla === 'reparaciones' ? 'Abra el equipo, corrija ese arreglo con la tasa a la que lo pagó y guárdelo.' : 'Ábralo, anúlelo y regístrelo otra vez con su tasa.', sabe);
      } else if (tabla === 'gastos' && r.origen === 'interes') { // y el pago del préstamo tiene que decir lo mismo
        var cuota = cx.mapa('pagos_prestamo')[String(r.ref_id)];
        if (cuota && Math.abs(pesos_(cuota.interes) - pesos_(r.valor)) > 5 && !cx.dudosa(tabla, [r]) && !cx.dudosa('pagos_prestamo', [cuota])) nota(revisionNombre_('pagos_prestamo', cuota, cx) + ' dice que se pagaron ' + formatoPesos_(cuota.interes) + ' de intereses y en los gastos quedaron ' + formatoPesos_(r.valor) + '.', 'Mire cuál es el valor correcto; después anúlelo y regístrelo otra vez con ese valor.', revisionAbrir_('pagos_prestamo', cuota));
      }
    });
  });

  // Lo que quedó en la caja sin el registro del que salió, y los traslados
  Object.keys(movs.de).forEach(function (k) {
    var l = movs.de[k], m = l[0], tabla = String(m.ref_tipo), id = String(m.ref_id), abre = revisionAbrir_('movimientos_caja', m);
    if (vistos[k] || cx.dudosa('movimientos_caja', l)) return;
    if (REVISION_CAJA[tabla]) {
      nota('En ' + lugares(l) + ' hay ' + plata(m) + (num_(m.monto) < 0 ? ' que salieron' : ' que entraron') + ' el ' + fechaTexto_(m.fecha) + (vacio_(m.nota) ? '' : ' ("' + m.nota + '")') + ', pero ' + REVISION_CAJA[tabla] + ' ya no está.',
        revisionHacer_(tabla, 'toque "Arreglar" y la app saca esa plata de la caja.'),
        Object.assign(abre, { arreglo: { tipo: 'caja', tabla: tabla, id: id } }));
      return;
    }
    var c = cuentas[String(m.cuenta_id)];
    if ((tabla === 'bancos' || tabla === 'conciliaciones') && c && monedaCuenta_(c) === 'COP' && !vacio_(m.monto_cop) && num_(m.monto_cop) !== num_(m.monto)) { // en una cuenta en pesos la app escribe siempre los dos iguales
      nota(revisionNombre_('movimientos_caja', m, cx) + ' quedó con dos valores: ' + [m.monto, m.monto_cop].map(function (v) { return (num_(v) < 0 ? 'salen ' : 'entran ') + formatoPesos_(Math.abs(num_(v))); }).join(' y ') + '.',
        'Si lo correcto es lo primero: ' + revisionCelda_('movimientos_caja', m, 'monto_cop').replace('En', 'en') + ', escriba ' + num_(m.monto) + '. Si no, anúlelo en Finanzas › Bancos y caja y hágalo otra vez.', abre);
    }
    if (tabla === 'conciliaciones') {
      var cierre = cx.mapa(tabla)[id];
      if (!cierre || anulado_(cierre)) nota('En ' + donde(m) + ' hay un ajuste de ' + plata(m) + ' del ' + fechaTexto_(m.fecha) + ' y la conciliación que lo hizo ' + (cierre ? 'está deshecha.' : 'ya no está.'), revisionHacer_(cierre ? '' : tabla, 'anúlelo en Finanzas › Bancos y caja.'), abre);
      return;
    }
    if (tabla !== 'traslado' || vacio_(id)) return;
    if (l.length === 2 && String(l[0].cuenta_id) !== String(l[1].cuenta_id) && Math.abs(num_(l[0].monto) + num_(l[1].monto)) < 0.011) return;
    nota('El traslado del ' + fechaTexto_(m.fecha) + ' no cuadra: ' + l.map(function (x) { return (num_(x.monto) < 0 ? 'salieron ' : 'entraron ') + plata(x) + (num_(x.monto) < 0 ? ' de ' : ' a ') + donde(x); }).join(', ') +
      (l.length === 1 ? ' y del otro lado no hay nada.' : '.'), 'Anúlelo en Finanzas › Bancos y caja y hágalo otra vez.', abre);
  });

  // El 4x1000 va con su salida, y su gasto con los dos
  cx.filas('movimientos_caja').forEach(function (m) {
    if (m.tipo !== 'gmf' || m.ref_tipo !== 'movimientos_caja' || bool_(m.anulado) || rehace[m.ref_id]) return;
    var sale = movs.vivos[String(m.ref_id)], suyo = movs.anotado[String(m.ref_id)], valor = suyo && suyo.reduce(function (s, g) { return s + pesos_(g.valor); }, 0);
    if (sale && suyo && (valor === Math.abs(pesos_(m.monto)) || cx.dudosa('gastos', suyo) || cx.dudosa('movimientos_caja', [m]))) return;
    nota('En ' + donde(m) + ' hay un 4x1000 de ' + plata(m) + ' del ' + fechaTexto_(m.fecha) + (!sale ? ' y la salida que lo causó ya no está.' : suyo ? ' y en los gastos quedó por ' + formatoPesos_(valor) + '.' : ' que no está en los gastos.'),
      'Ábralo en Finanzas › Bancos y caja y toque "Quitar este 4x1000".' + (sale ? ' Si el banco sí lo cobró, después anótelo como un gasto.' : ''), revisionAbrir_('movimientos_caja', m));
  });
  Object.keys(movs.sobran).forEach(function (id) {
    var g = cx.mapa('gastos')[id], por = movs.sobran[id];
    if (g.origen === 'gmf' && rehace[g.ref_id]) return;
    nota(revisionNombre_('gastos', g, cx) + ' está en los gastos, pero ' + por[0] + '.', revisionHacer_(por[1], 'toque "Arreglar" y la app lo quita de los gastos.'), { arreglo: { tipo: 'caja', tabla: 'gastos', id: g.id } });
  });
  cx.filas('conciliaciones').forEach(function (c) {
    if (anulado_(c) || vacio_(c.ajuste_id) || cx.mapa('movimientos_caja')[String(c.ajuste_id)]) return;
    nota(revisionNombre_('conciliaciones', c, cx) + ' hizo un ajuste que no quedó en la caja.', 'En Finanzas › Conciliar, deshaga esa conciliación y hágala otra vez.', { ruta: resumenRuta_('finanzas', 'conciliar', { c: c.cuenta_id }) });
  });
}

/** Lo de una misma cuenta, en una sola suma: el capital y los intereses de un pago salen juntos. */
function revisionJuntas_(patas) {
  var de = {}, l = [];
  patas.forEach(function (p) {
    var x = de[p.cuenta_id];
    if (!x) l.push(x = de[p.cuenta_id] = { cuenta_id: p.cuenta_id, monto: 0, monto_cop: 0 });
    x.monto += num_(p.monto); x.monto_cop += p.monto_cop;
  });
  return l;
}

/** Lo que una devolución descontó de los abonos del cliente. */
function revisionDevuelto_(d, cx) {
  return (cx.grupos('aplicacion_abonos', 'devolucion_id')[String(d.id)] || []).reduce(function (s, a) { return s + (bool_(a.anulada) ? 0 : pesos_(a.monto_cop)); }, 0);
}

// ---------- Facturas y abonos ----------

/**
 * Lo que está mal en una factura, en palabras. `exacta`: su saldo tiene que ser el total menos los abonos. Lo es si tiene equipos o si la app ya la cuadró; en las que venían de antes,
 * lo que falta es lo que el cliente había pagado antes de esta app (cuadrarAnterior_).
 */
function revisionFactura_(v, cx) {
  var id = String(v.id), lineas = cx.grupos('venta_lineas', 'venta_id')[id] || [], abonos = cx.mapa('abonos'), estado = norm_(v.estado), total = pesos_(v.total_cop), saldo = pesos_(v.saldo), mal = [];
  var x = { mal: mal, exacta: lineas.length > 0 || (cx.grupos('abonos', 'venta_id')[id] || []).some(function (a) { return a.usuario === 'automático'; }), sirven: 0, sobran: 0, cobrada: 0 };
  (cx.grupos('aplicacion_abonos', 'venta_id')[id] || []).forEach(function (a) {
    if (!vacio_(a.fecha)) x.exacta = true;
    if (bool_(a.anulada)) return;
    var b = abonos[String(a.abono_id)];
    if (!b) x.borrado = true;
    x[b && !bool_(b.anulado) ? 'sirven' : 'sobran'] += pesos_(a.monto_cop);
    x.cobrada += num_(a.utilidad_realizada);
  });
  if (estado === 'anulada') {
    if (x.sirven + x.sobran) mal.push('está anulada, pero todavía tiene ' + formatoPesos_(x.sirven + x.sobran) + ' en abonos');
    return x;
  }
  if (!lineas.length && !vacio_(v.creado)) { x.vacia = true; mal.push('quedó sin equipos'); return x; }
  var vale = !lineas.length ? total : lineas.reduce(function (s, l) { return s + (bool_(l.devuelta) ? 0 : pesos_(l.precio_cop)); }, 0), debe = x.exacta ? Math.max(vale - x.sirven, 0) : saldo;
  if (vale !== total) mal.push('dice que vale ' + formatoPesos_(total) + ' y sus equipos suman ' + formatoPesos_(vale));
  x.menos = vale < total;
  if (x.sobran) mal.push('cuenta ' + formatoPesos_(x.sobran) + ' de un abono que está anulado o ya no existe');
  if (x.exacta && x.sirven > vale) mal.push('tiene ' + formatoPesos_(x.sirven) + ' en abonos, más de lo que vale');
  if (debe !== saldo) mal.push('dice que faltan ' + formatoPesos_(saldo) + ' por pagar y, según sus abonos, faltan ' + formatoPesos_(debe));
  if (estado && estado !== 'abierta' && estado !== 'pagada') mal.push('tiene un estado que la app no conoce ("' + v.estado + '")');
  else if (estado && debe === saldo && (estado === 'abierta') !== (saldo > 0)) mal.push(saldo > 0 ? 'dice que está pagada y faltan ' + formatoPesos_(saldo) : 'dice que está abierta y ya no debe nada');
  var vivas = lineas.filter(function (l) { return !bool_(l.devuelta); });
  if (!mal.length && lineas.length && !vivas.some(function (l) { return revisionOtroCosto_(l, cx.mapa('equipos')[String(l.equipo_id)]); })) { // lo que se ganó, y lo que de eso ya se cobró (recalcularVenta_)
    var sabe = vivas.length > 0 && !vivas.some(function (l) { return vacio_(l.costo); }), costo = vivas.reduce(function (s, l) { return s + pesos_(l.costo); }, 0), gana = sabe ? vale - costo : '';
    if ((!vacio_(v.costo_total) && pesos_(v.costo_total) !== costo) || String(v.utilidad) !== String(gana) || x.cobrada !== (sabe && total ? Math.round(gana * Math.min(x.sirven, total) / total) : 0)) mal.push('tiene mal calculada la ganancia');
  }
  return x;
}

function revisionFacturas_(cx, nota) {
  var numeros = Object.create(null), usado = Object.create(null), dudan = Object.create(null);
  cx.filas('aplicacion_abonos').forEach(function (a) { // un abono puesto en una factura o en una devolución que no existe: se avisa de eso, y lo demás de ese cliente se compara cuando lo corrijan
    var b = bool_(a.anulada) || (vacio_(a.devolucion_id) ? cx.mapa('ventas')[String(a.venta_id)] : cx.mapa('devoluciones')[String(a.devolucion_id)]) ? null : cx.mapa('abonos')[String(a.abono_id)];
    if (b) dudan[b.tercero_id] = true;
  });
  cx.filas('ventas').forEach(function (v) {
    var x = revisionFactura_(v, cx), n = vacio_(v.numero) ? '' : String(v.numero).trim(), nombre = revisionNombre_('ventas', v, cx), mas = revisionAbrir_('ventas', v);
    // Las que venían de antes pueden compartir número; con una hecha en la app, no
    if (n && numeros[n] && !(vacio_(v.creado) && vacio_(numeros[n].creado))) nota('Hay dos facturas con el número ' + n + ': ' + revisionNombre_('ventas', numeros[n], cx).replace(/^La factura \S+ /, 'una ') + ' y ' + nombre.replace(/^La factura \S+ /, 'otra ') + '.', revisionCelda_('ventas', v, 'numero') + ': póngale un número que no tenga otra factura.', mas);
    if (n && (!numeros[n] || vacio_(numeros[n].creado))) numeros[n] = v;
    if (!x.mal.length || dudan[v.cliente_id] || cx.dudosa('ventas', [v]) || cx.dudosa('venta_lineas', cx.grupos('venta_lineas', 'venta_id')[v.id]) || cx.dudosa('aplicacion_abonos', cx.grupos('aplicacion_abonos', 'venta_id')[v.id])) return;
    if (!x.vacia) mas.arreglo = { tipo: 'factura', id: v.id };
    nota(nombre + ' ' + x.mal.join('; ') + '.', revisionHacer_(x.borrado ? 'abonos' : x.vacia || x.menos ? 'venta_lineas' : '', x.vacia ? 'ábrala, anúlela y hágala otra vez.' : 'toque "Arreglar" y la app la vuelve a calcular con sus equipos y sus abonos.'), mas);
  });
  cx.filas('aplicacion_abonos').forEach(function (a) { if (!bool_(a.anulada)) usado[a.abono_id] = (usado[a.abono_id] || 0) + pesos_(a.monto_cop); });
  cx.filas('abonos').forEach(function (a) {
    if (bool_(a.anulado) || (usado[a.id] || 0) <= pesos_(a.monto_cop) || cx.dudosa('abonos', [a]) || cx.dudosa('aplicacion_abonos', cx.grupos('aplicacion_abonos', 'abono_id')[a.id])) return;
    nota(revisionNombre_('abonos', a, cx) + ' está repartido en ' + formatoPesos_(usado[a.id]) + ', más de lo que vale.', 'Ábralo, anúlelo y regístrelo otra vez.', revisionAbrir_('abonos', a));
  });
  cx.filas('terceros').forEach(function (t) { // el repetido que se unió con otro queda inactivo y sin nada a su nombre. Si esa unión está en la bitácora (se guarda de último) quedó completa: lo que tenga es de después
    var otro = terceroActivo_(t) ? null : tercerosUnidoA_(t), tiene = !otro ? [] : TERCEROS_ENLACES.map(function (e) { var n = e[0] === 'bodegas' ? 0 : (cx.grupos(e[0], e[1])[String(t.id)] || []).length; return n ? n + ' ' + (n === 1 ? e[2] : e[3]) : ''; }).filter(function (x) { return x; });
    if (tiene.length && !filas_('bitacora').some(function (b) { return b.accion === 'unirTerceros' && String(b.ref_id) === String(t.id); })) nota(t.nombre + ' se unió con ' + otro.nombre + ', pero todavía tiene a su nombre ' + tiene.join(', ') + '.', 'Ábralo, toque "Volver a activar" y acepte. Después, en la ficha de ' + otro.nombre + ', únalo otra vez.', { ruta: /cliente|socio/.test(norm_(t.tipo)) || vacio_(t.tipo) ? resumenRuta_('ventas', 'clientes', { t: t.id }) : resumenRuta_('compras', 'proveedores', { t: t.id }) });
  });
  cx.filas('devoluciones').forEach(function (d) {
    var suma = revisionDevuelto_(d, cx), debe = bool_(d.anulada) ? 0 : pesos_(d.monto_cop);
    if (suma === debe || dudan[d.tercero_id] || cx.dudosa('devoluciones', [d]) || cx.dudosa('aplicacion_abonos', cx.grupos('aplicacion_abonos', 'devolucion_id')[d.id])) return;
    if (debe) nota(revisionNombre_('devoluciones', d, cx) + ' no se descontó bien de lo que tenía a favor: se descontaron ' + formatoPesos_(suma) + '.', 'Ábrala, anúlela y regístrela otra vez.', revisionAbrir_('devoluciones', d));
    else nota(revisionNombre_('devoluciones', d, cx) + ' está anulada, pero al cliente se le siguen descontando ' + formatoPesos_(suma) + ' de lo que tiene a favor.', 'Toque "Arreglar" y la app se los devuelve.', Object.assign(revisionAbrir_('devoluciones', d), { arreglo: { tipo: 'factura', tabla: 'devoluciones', id: d.id } }));
  });
}

// ---------- Equipos ----------

/**
 * Dónde está cada equipo según sus documentos: {ventas: {equipo: [{linea, venta}]}, entregas: {equipo: [consignación]}, perdidas: {equipo: [consignación]}, sinFactura: {equipo: true}, dudan: {ventas?, entregas?, arreglos?}}.
 * perdidas: "vendida" en una factura que no está (no se alcanzó a guardar o la borraron); sinFactura: igual, pero vendido desde la bodega. dudan: hay alguna de un equipo que no existe; puede ser del que parece no tener la suya.
 */
function revisionDonde_(cx) {
  var ventas = cx.mapa('ventas'), equipos = cx.mapa('equipos'), d = { ventas: Object.create(null), entregas: Object.create(null), perdidas: Object.create(null), sinFactura: Object.create(null), dudan: {} };
  function pon(cual, r, x) { if (!equipos[String(r.equipo_id)]) d.dudan[cual] = true; (d[cual][r.equipo_id] = d[cual][r.equipo_id] || []).push(x); }
  cx.filas('venta_lineas').forEach(function (l) { var v = ventas[String(l.venta_id)]; if (!v) d.sinFactura[l.equipo_id] = true; else if (!bool_(l.devuelta) && norm_(v.estado) !== 'anulada') pon('ventas', l, { linea: l, venta: v }); });
  cx.filas('consignaciones').forEach(function (c) {
    var e = consigEstado_(c);
    if (e === 'en_consignacion') pon('entregas', c, c);
    else if (e === 'vendida' && !vacio_(c.venta_id) && !ventas[String(c.venta_id)]) pon('perdidas', c, c);
  });
  d.dudan.arreglos = cx.filas('reparaciones').some(function (r) { return !equipos[String(r.equipo_id)]; });
  return d;
}

function revisionEquipos_(cx, nota) {
  var d = revisionDonde_(cx), vistos = Object.create(null), costos = Object.create(null);
  cx.filas('equipos').forEach(function (eq) {
    var e = estadoEquipo_(eq.estado), v = d.ventas[eq.id] || [], c = d.entregas[eq.id] || [], nombre = null, conoce = REVISION_ESTADOS_EQUIPO.indexOf(e) !== -1;
    function avisar(texto, queHacer, mas) { nota((nombre = nombre || revisionNombre_('equipos', eq, cx)) + texto, queHacer, Object.assign(revisionAbrir_('equipos', eq), mas)); }
    function facturas() { return v.map(function (x) { return revisionNombre_('ventas', x.venta, cx).replace('La factura', 'la factura'); }).join(' y '); }
    function clientes() { return c.map(function (x) { var t = cx.mapa('terceros')[String(x.tercero_id)]; return t ? t.nombre : 'un cliente que no existe'; }).join(' y '); }
    if (v.length > 1) avisar(' está vendido dos veces: en ' + facturas() + '.', 'Abra la factura que no es y devuélvalo allí con el botón "Devolver". Después revise otra vez.', { abrir: { tipo: 'factura', id: v[v.length - 1].venta.id } });
    else if (c.length > 1) avisar(' está entregado en consignación ' + c.length + ' veces: a ' + clientes() + '.', 'En Cartera › Consignación registre la devolución de la entrega que no es. Después revise otra vez.', revisionAbrir_('consignaciones', c[c.length - 1]));
    else if (v.length && c.length) avisar(' está en ' + facturas() + ' y también en consignación con ' + clientes() + '.', 'Si sí se vendió: ' + revisionCelda_('consignaciones', c[0], 'estado').replace('En', 'en') + ', escriba vendida. Si no, anule la factura.', { abrir: { tipo: 'factura', id: v[0].venta.id } });
    else if (v.length || c.length) {
      if (e !== (v.length ? 'vendido' : 'consignado')) avisar((v.length ? ' está en ' + facturas() : ' está entregado en consignación a ' + clientes()) + ', pero en el inventario aparece ' + equiposEstadoTexto_(e) + '.',
        'Toque "Arreglar" y queda ' + (v.length ? 'vendido.' : 'en consignación.'), { arreglo: { tipo: 'equipo', id: eq.id } });
      else if (c.length && !cx.mapa('bodegas')[String(eq.bodega_id)]) avisar(' está en consignación con ' + clientes() + ', pero la bodega en la que aparece no existe.', 'Toque "Arreglar" y queda en la bodega de ese cliente.', { arreglo: { tipo: 'equipo', id: eq.id } });
    } else if ((e === 'vendido' ? !d.dudan.ventas : e === 'consignado' ? !d.dudan.entregas : !conoce) && !cx.dudosa('consignaciones', cx.grupos('consignaciones', 'equipo_id')[eq.id])) {
      var perdida = (d.perdidas[eq.id] || []).length > 0, b = [eq.bodega_id].concat(d.perdidas[eq.id] ? [] : revisionBodegasDe_(eq, cx)).map(function (id) { return cx.mapa('bodegas')[String(id)]; }).filter(equiposBodegaSirve_)[0];
      // La fila que lo dice pudo quedar sin guardar, o alguien la borró
      var falta = !conoce ? '' : perdida || (e === 'vendido' && d.sinFactura[eq.id]) ? 'ventas' : e === 'vendido' ? (vacio_(eq.venta_linea_id) || cx.mapa('venta_lineas')[String(eq.venta_linea_id)] ? '' : 'venta_lineas')
        : cx.grupos('consignaciones', 'equipo_id')[eq.id] || equiposBodegaSirve_(cx.mapa('bodegas')[String(eq.bodega_id)]) ? '' : 'consignaciones';
      avisar(!conoce ? ' tiene un estado que la app no conoce: "' + eq.estado + '".' : e === 'vendido' ? ' aparece vendido, pero no está en ninguna factura.' : ' aparece en consignación, pero no está entregado a ningún cliente.',
        revisionHacer_(falta, perdida && conoce ? 'toque "Arreglar": vuelve a quedar en consignación y puede registrar la venta otra vez.'
          : 'toque "Arreglar" y diga en qué bodega está: vuelve a quedar disponible.' + (e === 'vendido' ? ' Si sí lo vendió, después haga la factura.' : e === 'consignado' ? ' Si sí lo entregó, después registre la entrega.' : '')),
        { arreglo: perdida && conoce ? { tipo: 'equipo', id: eq.id } : { tipo: 'equipo', id: eq.id, pide_bodega: true, bodega_id: b ? b.id : '' } });
    }
    if (e === 'anulado') return;
    var costo = revisionCosto_(eq, cx, d), p = costo && costo.arregla && revisionPedidoDe_(eq, cx);
    if (p) { if (!cx.pagoDudoso[p.id]) (costos[p.id] = costos[p.id] || []).push({ nombre: revisionNombre_('equipos', eq, cx), eq: eq, costo: costo }); }
    else if (costo) avisar(costo.texto, revisionHacer_(costo.falta, costo.que), costo.arregla ? { arreglo: { tipo: 'costo', id: eq.id } } : null);
    [['imei', 'IMEI'], ['imei2', 'IMEI'], ['serie', 'serial']].forEach(function (x) {
      var n = normImei_(eq[x[0]]), otro = n && vistos[n];
      if (otro && otro !== eq) avisar(' tiene el mismo ' + x[1] + ' que ' + (revisionNombre_('equipos', otro, cx) === revisionNombre_('equipos', eq, cx) ? 'otro equipo igual' : revisionNombre_('equipos', otro, cx)) + '.',
        'Abra el que está mal y corríjalo. Si es el mismo equipo dos veces, sáquelo del inventario como registrado por error.');
      else if (n) vistos[n] = eq;
    });
  });
  Object.keys(costos).forEach(function (id) { // un pago o un flete a medias deja mal el costo de todos los de ese pedido: se dice una vez
    var l = costos[id], x = l[0], varios = l.length > 1, p = cx.mapa('pedidos')[id];
    nota((varios ? 'En el pedido ' + comprasNombrePedido_(p) + ' hay ' + l.length + ' equipos con el costo mal anotado. Por ejemplo, ' : '') + x.nombre + x.costo.texto,
      revisionHacer_(l.map(function (y) { return y.costo.falta; }).filter(function (f) { return f; })[0] || '', varios ? 'toque "Arreglar" y la app corrige el costo de todos.' : x.costo.que),
      Object.assign(varios ? revisionAbrir_('pedidos', p) : revisionAbrir_('equipos', x.eq), { arreglo: { tipo: 'costo', id: x.eq.id } }));
  });
}

/** El pedido del que llegó un equipo, o null. */
function revisionPedidoDe_(eq, cx) { var l = cx.mapa('pedido_lineas')[String(eq.pedido_linea_id)]; return (l && cx.mapa('pedidos')[String(l.pedido_id)]) || null; }

/** Lo que suman los arreglos de un equipo. El que venía de antes de esta app pudo traer otros, que no están en la hoja: de esos no se sabe. */
function revisionArreglos_(eq, cx) {
  var suma = (cx.grupos('reparaciones', 'equipo_id')[String(eq.id)] || []).reduce(function (s, r) { return s + (bool_(r.anulada) ? 0 : pesos_(r.valor_cop)); }, 0);
  return vacio_(eq.origen_migracion) ? suma : Math.max(suma, pesos_(eq.reparaciones_cop));
}

/** La pérdida de uno que se dio de baja en la app es lo que costó y va en los gastos. Si no está, o está por otro valor: lo mismo que revisionCosto_. (Los que ya venían de baja no son una pérdida de ahora.) */
function revisionPerdida_(eq, cx) {
  var costo = costoConocido_(eq), g = (cx.grupos('gastos', 'ref_id')[eq.id] || []).filter(function (g) { return g.origen === 'baja' && !bool_(g.anulado); })[0], salio = (cx.grupos('movimientos_inventario', 'equipo_id')[eq.id] || []).some(function (m) { return m.tipo === 'baja'; });
  if (costo === null || (g ? pesos_(g.valor) === costo || cx.dudosa('gastos', [g]) : !salio && !vacio_(eq.origen_migracion))) return null;
  return { texto: ' está dado de baja, pero su pérdida (' + formatoPesos_(costo) + ') ' + (g ? 'quedó en los gastos por ' + formatoPesos_(g.valor) : 'no quedó en los gastos') + '.', falta: g ? '' : 'gastos',
    que: g || salio ? 'toque "Arreglar" y la app la deja por lo que costó.' : 'ábralo, vuelva a ponerlo disponible y délo de baja otra vez.', arregla: !!g || salio };
}

/** ¿El equipo está en su factura con un costo que no es el suyo? */
function revisionOtroCosto_(l, eq) { var c = eq ? costoConocido_(eq) : null; return c !== null && (vacio_(l.costo) || pesos_(l.costo) !== c); }

/**
 * El costo de un equipo es la suma de su compra, su flete y sus arreglos, y con ese costo está en su factura o, si se dio de baja, en los gastos. No tener costo es normal.
 * → {texto, que, falta: pestaña a la que le pueden haber borrado una fila, o '', arregla: ¿lo corrige la app?}. null si está bien o no se puede saber.
 */
function revisionCosto_(eq, cx, d) {
  var v = d.ventas[eq.id] || [], en = v.length === 1 ? v[0] : null;
  if (cx.dudosa('equipos', [eq]) || cx.dudosa('reparaciones', cx.grupos('reparaciones', 'equipo_id')[eq.id]) || (en && cx.dudosa('venta_lineas', [en.linea]))) return null;
  var arreglos = revisionArreglos_(eq, cx), c = cx.costo(eq), compra = pesos_((c || eq).costo_cop), flete = c ? c.flete : pesos_(eq.flete_asignado), suma = compra + flete + arreglos, dice = pesos_(eq.costo_total), menos = arreglos < pesos_(eq.reparaciones_cop);
  if (d.dudan.arreglos && menos) return null;
  if (arreglos !== pesos_(eq.reparaciones_cop) || compra !== pesos_(eq.costo_cop) || flete !== pesos_(eq.flete_asignado) || (suma !== dice && !vacio_(eq.costo_total))) {
    if (!compra && suma < dice) return { texto: ' dice que cuesta ' + formatoPesos_(dice) + ', pero no tiene su costo de compra.', falta: '', que: 'ábralo y póngale el costo.' };
    return { texto: (suma === dice ? ' tiene mal anotado su costo: debe ser ' : ' dice que cuesta ' + formatoPesos_(dice) + ' y debe ser ') + formatoPesos_(suma) + ' (compra ' + formatoPesos_(compra) + ', flete ' + formatoPesos_(flete) + ', arreglos ' + formatoPesos_(arreglos) + ').',
      falta: menos ? 'reparaciones' : '', que: 'toque "Arreglar" y la app lo vuelve a sumar.', arregla: true };
  }
  if (!en || !revisionOtroCosto_(en.linea, eq)) return estadoEquipo_(eq.estado) === 'baja' && !v.length && !d.entregas[eq.id] ? revisionPerdida_(eq, cx) : null;
  return { texto: ' cuesta ' + formatoPesos_(costoConocido_(eq)) + ' y en ' + revisionNombre_('ventas', en.venta, cx).replace('La factura', 'la factura') + ' quedó ' + (vacio_(en.linea.costo) ? 'sin costo' : 'con un costo de ' + formatoPesos_(en.linea.costo)) + '.',
    falta: '', que: 'toque "Arreglar" y la app corrige la ganancia de esa factura.', arregla: true };
}

/** Bodegas de donde pudo salir un equipo, para sugerir a cuál vuelve: la de su última entrega o la de su última factura. */
function revisionBodegasDe_(eq, cx) {
  function ultimas(t, campo) { return (cx.grupos(t, 'equipo_id')[String(eq.id)] || []).map(function (r) { return r[campo]; }).reverse(); }
  return ultimas('consignaciones', 'bodega_origen').concat(ultimas('venta_lineas', 'bodega_id'));
}

// ---------- Compras y pagos a proveedores ----------

function revisionCompras_(cx, nota) {
  var pagos = cx.grupos('pagos_proveedor', 'cxp_id'), llegaron = Object.create(null), sinCuadrar = Object.create(null), perdidos = false; // perdidos: hay un equipo de un renglón que no existe; puede ser del que parece tener de menos
  cx.filas('cuentas_por_pagar').forEach(function (c) {
    var x = calcularCxp_(c, { pagosDe: pagos, tasa: 0 }), anulada = anulado_(c), sobra = redondear_(x.pagado - (anulada ? 0 : x.total), 2);
    if (sobra <= 0.01 || (!anulada && norm_(c.concepto) === 'mercancia') || cx.dudosa('cuentas_por_pagar', [c]) || cx.dudosa('pagos_proveedor', pagos[c.id])) return; // un pedido sí puede quedar pagado de más: la app lo muestra en Por pagar para usarlo o anotar que lo devolvieron
    nota(revisionNombre_('cuentas_por_pagar', c, cx) + (anulada ? ' está anulada, pero tiene pagos por ' : ' está pagada de más: vale ' + revisionPlata_(x.total, c) + ' y se le pagaron ') + revisionPlata_(x.pagado, c) + '.', anulada ? 'Ábrala y anule el pago que no es.' : 'Ábrala. Si un pago no es, anúlelo; si sí le pagó de más, toque "Usarlos".', revisionAbrir_('cuentas_por_pagar', c));
  });
  cx.filas('equipos').forEach(function (e) {
    if (vacio_(e.pedido_linea_id) || estadoEquipo_(e.estado) === 'anulado') return;
    llegaron[e.pedido_linea_id] = (llegaron[e.pedido_linea_id] || 0) + 1;
    if (!cx.mapa('pedido_lineas')[String(e.pedido_linea_id)]) perdidos = true;
  });
  cx.filas('pedido_lineas').forEach(function (l) {
    var p = cx.mapa('pedidos')[String(l.pedido_id)], n = llegaron[l.id] || 0, dice = num_(l.recibidos), pidio = num_(l.cantidad);
    if (!p || (n === dice && n <= pidio)) return;
    sinCuadrar[p.id] = true;
    if ((n < dice && perdidos) || cx.dudosa('pedido_lineas', [l])) return;
    var que = 'Del pedido ' + comprasNombrePedido_(p) + ', ' + (nombreProducto_(cx.mapa('productos')[String(l.producto_id)]) || 'un producto') + ': ', mas = revisionAbrir_('pedido_lineas', l);
    if (n > pidio) return nota(que + 'se pidieron ' + pidio + ' y en el inventario hay ' + n + ' de ese pedido.', 'Abra el pedido y toque "Quitar del pedido" en los equipos que no son, o corrija cuántos pidió.', mas);
    mas.arreglo = { tipo: 'pedido', id: l.id };
    nota(que + 'dice que llegaron ' + dice + ' y en el inventario hay ' + n + '.', revisionHacer_(n < dice ? 'equipos' : '', 'toque "Arreglar" y la cuenta de lo que llegó queda en ' + n + '.'), mas);
  });
  function deOtro(t) { return cx.filas(t).some(function (r) { return !vacio_(r.pedido_id) && !cx.mapa('pedidos')[String(r.pedido_id)]; }); } // puede ser del que parece no tener lo suyo: se avisa de eso
  if (!deOtro('pedido_lineas') && !deOtro('cuentas_por_pagar')) cx.filas('pedidos').forEach(function (p) {
    if (vacio_(p.creado) || sinCuadrar[p.id] || cx.dudosa('pedidos', [p]) || cx.dudosa('pedido_lineas', cx.grupos('pedido_lineas', 'pedido_id')[p.id]) || cx.dudosa('cuentas_por_pagar', cx.grupos('cuentas_por_pagar', 'pedido_id')[p.id])) return;
    var nombre = revisionNombre_('pedidos', p, cx), mas = revisionAbrir_('pedidos', p), moneda = monedaPedido_(p), productos = cx.grupos('pedido_lineas', 'pedido_id')[p.id] || [], vivos = productos.filter(function (l) { return !bool_(l.anulada); });
    var deudas = (cx.grupos('cuentas_por_pagar', 'pedido_id')[p.id] || []).filter(function (c) { return !anulado_(c); }), deuda = deudas.filter(function (c) { return norm_(c.concepto) === 'mercancia'; })[0];
    function plata(v) { return moneda === 'USDT' ? formatoUsdt_(num_(v)) : formatoPesos_(pesos_(v)); }
    var arregla = Object.assign({ arreglo: { tipo: 'pedido', tabla: 'pedidos', id: p.id } }, mas), suma = comprasTotalLineas_(vivos, moneda), estado = comprasAvance_(vivos, p.estado).estado;
    if (anulado_(p)) { if (deudas.length) nota(nombre + ' está anulado, pero todavía sale en Por pagar.', 'Toque "Arreglar": el pedido vuelve a quedar ' + estado + '. Después anúlelo otra vez.', arregla); return; }
    if (!vivos.length) return nota(nombre + ' quedó sin productos.', revisionHacer_('pedido_lineas', 'ábralo, anúlelo y hágalo otra vez.'), mas);
    if (suma !== num_(p.total_usdt) || (deuda ? num_(deuda.valor) !== suma : !(num_(p.tasa_pagada) > 0))) {
      return nota(nombre + (suma === num_(p.total_usdt) ? ' vale ' + plata(suma) : ' dice que vale ' + plata(p.total_usdt) + ', sus productos suman ' + plata(suma)) + ' y en Por pagar ' + (deuda ? 'quedó por ' + plata(deuda.valor) : 'no está') + '.',
        revisionHacer_(suma < num_(p.total_usdt) ? 'pedido_lineas' : deuda ? '' : 'cuentas_por_pagar', 'ábralo, toque "Editar" y guárdelo: la app vuelve a hacer la cuenta.' + (deuda ? '' : ' Si ya lo había hecho otra vez, mejor anule este.')), mas);
    }
    if (estado !== (norm_(p.estado) || 'abierto')) nota(nombre + ' dice que está ' + norm_(p.estado) + ' y, según lo que ha llegado, está ' + estado + '.', 'Toque "Arreglar" y queda ' + estado + '.', arregla);
  });
  cx.filas('reparaciones').forEach(function (r) {
    var c = vacio_(r.cxp_id) ? null : cx.mapa('cuentas_por_pagar')[String(r.cxp_id)], debe = !!c && !anulado_(c);
    if (vacio_(r.cxp_id) || (anulado_(r) ? !debe : debe && pesos_(c.valor) === pesos_(r.valor_cop)) || cx.dudosa('reparaciones', [r]) || (c && cx.dudosa('cuentas_por_pagar', [c]))) return;
    if (anulado_(r)) nota(revisionNombre_('reparaciones', r, cx) + ' está anulado, pero todavía sale en Por pagar.', 'Abra esa deuda y anúlela.', revisionAbrir_('cuentas_por_pagar', c));
    else nota(revisionNombre_('reparaciones', r, cx) + (debe ? ' vale ' + formatoPesos_(r.valor_cop) + ' y en Por pagar quedó por ' + formatoPesos_(c.valor) + '.' : ' quedó por pagar, pero no sale en Por pagar.'),
      revisionHacer_(c ? '' : 'cuentas_por_pagar', 'abra el equipo, corrija ese arreglo y guárdelo.' + (debe ? '' : ' Si lo tiene dos veces, anule este.')), revisionAbrir_('reparaciones', r));
  });
}

// ---------- Datos mal escritos en la hoja ----------

function revisionHoja_(cx, nota) {
  var hoy = hoyISO_(), manana = sumarDias_(hoy, 1), faltan = Object.create(null);
  REVISION_HOJAS.forEach(function (tabla) {
    var enlaces = REVISION_ENLACES[tabla] || {}, fechas = ESQUEMA[tabla].filter(function (c) { return COLUMNA_FECHA.test(c) && c !== 'creado'; });
    cx.repetidas(tabla).forEach(function (par) {
      nota('En la pestaña "' + tabla + '" de la hoja hay dos filas con el mismo código: la ' + par[0]._fila + ' y la ' + par[1]._fila + '.', 'Si es la misma fila repetida, borre de la hoja la que sobra. Si alguien la copió para agregar algo nuevo, bórrela y regístrelo en la app.');
    });
    cx.filas(tabla).forEach(function (r) {
      if (anulado_(r)) return;
      function mal(texto, columna, escriba) { nota(revisionNombre_(tabla, r, cx) + texto, revisionCelda_(tabla, r, columna) + ': ' + escriba, revisionAbrir_(tabla, r)); }
      Object.keys(enlaces).forEach(function (c) {
        if (vacio_(r[c]) || cx.mapa(enlaces[c])[String(r[c])]) return;
        if (tabla === 'equipos' && c === 'bodega_id' && ['disponible', 'reparacion'].indexOf(estadoEquipo_(r.estado)) === -1) return; // el que ya no está en casa no la usa; el que está en consignación se revisa con los equipos
        var k = enlaces[c] + '|' + r[c];
        (faltan[k] = faltan[k] || []).push({ tabla: tabla, r: r, columna: c });
      });
      cx.malEscrito(tabla, r).forEach(function (c) {
        if (c === 'estado') mal(' tiene un estado que la app no conoce: "' + r[c] + '".', c, 'escriba uno de estos: ' + REVISION_ESTADOS[tabla].join(', ') + '.');
        else mal(' tiene un número escrito como texto: "' + r[c] + '"' + (num_(r[c]) ? '.' : '. La app lo está contando como cero.'), c, 'escriba solo el número, sin puntos, letras ni signos.');
      });
      fechas.forEach(function (c) {
        if (vacio_(r[c])) return;
        var f = soloFecha_(r[c]), p = String(f).split('-'), hay = !!f && new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDate() === +p[2];
        if (!hay) mal(' tiene una fecha que la app no entiende: "' + r[c] + '".', c, 'escriba la fecha así: ' + hoy + ' (año, mes y día).');
        else if (f < '2020-01-01' || f > '2100-12-31' || (REVISION_FUTURAS.indexOf(c) === -1 && f > manana)) mal(' tiene una fecha que no puede ser: ' + fechaTexto_(f) + '.', c, 'escriba la fecha correcta, así: ' + hoy + ' (año, mes y día).');
      });
    });
  });
  // Una sola fila borrada puede dejar a muchas otras sin saber de quién son: se dice una vez
  Object.keys(faltan).forEach(function (k) {
    var l = faltan[k], x = l[0], destino = k.split('|')[0], codigo = k.slice(destino.length + 1), abre = revisionAbrir_(x.tabla, x.r), unos = l.slice(0, 3).map(function (y) { return revisionNombre_(y.tabla, y.r, cx).replace(/^(La|El|Un|Una|Lo) /, function (a) { return a.toLowerCase(); }); });
    nota(REVISION_DESTINOS[destino] + ' ya no está en la hoja y l' + (/^Una/.test(REVISION_DESTINOS[destino]) ? 'a' : 'o') + ' usa' + (l.length > 1 ? 'n' : '') + ': ' + unos.join('; ') + (l.length > 3 ? ' y ' + (l.length - 3) + ' más' : '') + '.',
      'Si borró esa fila de la pestaña "' + destino + '", recupérela (en la hoja: Archivo › Historial de versiones).' + (x.tabla === 'movimientos_inventario' ? ' Si ya no tiene ese equipo, sáquelo después del inventario en la app.' : '') + ' Si es un error al escribir: ' + revisionCelda_(x.tabla, x.r, x.columna).replace('En', 'en') + ', hoy dice "' + codigo + '".', JSON.stringify(abre).indexOf('"' + codigo + '"') === -1 ? abre : {}); // lo que se abriría es justo lo que no está
  });
}

// ---------- Arreglar ----------

/**
 * arreglarDato {tipo: 'caja' | 'factura' | 'equipo' | 'costo' | 'pedido', id, tabla? (lo que trae `arreglo`), bodega_id? (si pide_bodega), confirmar_arreglo?} → {ok}.
 * Vuelve a comprobar que siga mal, hace el cambio en memoria y, si todavía no lo confirmaron, dice cuál es y no guarda nada.
 */
function accionArreglarDato_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var revisar = { caja: revisionCaja_, factura: revisionFacturas_, equipo: revisionEquipos_, costo: revisionEquipos_, pedido: revisionCompras_ };
    var arreglar = { caja: revisionArreglarCaja_, factura: revisionArreglarFactura_, equipo: revisionArreglarEquipo_, costo: revisionArreglarCosto_, pedido: revisionArreglarPedido_ };
    var tipo = String(data.tipo), tabla = String(data.tabla || ''), sigue = false, cx = revisionLeer_();
    if (!Object.prototype.hasOwnProperty.call(revisar, tipo) || vacio_(data.id)) throw err_('VALIDATION', 'Elija qué va a arreglar.');
    revisar[tipo](cx, function (texto, queHacer, mas) { var a = mas && mas.arreglo; if (a && a.tipo === tipo && String(a.id) === String(data.id) && String(a.tabla || '') === tabla) sigue = true; });
    if (!sigue) throw err_('CONFLICT', 'Eso ya cuadra: no hay nada que arreglar. Toque "Revisar ahora" para ver cómo quedó todo.');
    var x = arreglar[tipo](data, usuario, cx);
    if (!bool_(data.confirmar_arreglo)) pedirConfirmacion_('confirmar_arreglo', x.texto);
    registrarBitacora_(usuario.email, 'arreglarDato', x.tabla, x.id, x.antes, { confirmado: x.texto.replace(/ ¿Arregla\w+\?$/, '') });
    return { ok: true };
  });
}

/** El equipo queda como dicen sus documentos: vendido si está en una factura, en consignación si está entregado; si no, disponible en la bodega que se escoja. */
function revisionArreglarEquipo_(data, usuario, cx) {
  var eq = cx.mapa('equipos')[String(data.id)], d = revisionDonde_(cx), v = (d.ventas[eq.id] || [])[0], abierta = (d.entregas[eq.id] || [])[0], perdidas = d.perdidas[eq.id] || [], c = abierta || (REVISION_ESTADOS_EQUIPO.indexOf(estadoEquipo_(eq.estado)) === -1 ? null : perdidas[perdidas.length - 1]);
  var nombre = revisionNombre_('equipos', eq, cx), antes = limpio_(eq), estaba = equiposEstadoTexto_(estadoEquipo_(eq.estado)), cambios, texto;
  if (v) {
    cambios = { estado: 'vendido', venta_linea_id: v.linea.id };
    texto = 'vendido, porque está en ' + revisionNombre_('ventas', v.venta, cx).replace('La factura', 'la factura') + '.';
  } else if (c) {
    var cliente = exigir_('terceros', c.tercero_id, 'el cliente');
    cambios = { estado: 'consignado', bodega_id: consigBodegaCliente_(cliente, usuario).id, venta_linea_id: '' };
    if (!abierta) actualizar_('consignaciones', c, { estado: 'en_consignacion', venta_id: '', fecha_cierre: '' });
    texto = 'en consignación con ' + cliente.nombre + (soloFecha_(c.fecha_entrega) ? ', como se le entregó el ' + fechaTexto_(c.fecha_entrega) : '') + '.' + (abierta ? '' : ' La venta que se estaba registrando no quedó: hágala otra vez en Cartera › Consignación.');
  } else {
    if (vacio_(data.bodega_id)) throw err_('VALIDATION', 'Elija en qué bodega está el equipo.');
    var b = equiposBodegaPropia_(data.bodega_id);
    cambios = { estado: 'disponible', bodega_id: b.id, venta_linea_id: '' };
    texto = 'disponible en ' + b.nombre + '.';
  }
  actualizar_('equipos', eq, cambios);
  insertar_('movimientos_inventario', { id: siguienteId_('MI'), fecha: ahoraISO_(), equipo_id: eq.id, tipo: 'edicion', bodega_origen: antes.bodega_id, bodega_destino: eq.bodega_id, usuario: usuario.email, nota: 'Revisión de datos: aparecía ' + estaba });
  return { texto: nombre + (estaba === equiposEstadoTexto_(eq.estado) ? ' va a quedar ' : ' hoy aparece ' + estaba + ' y va a quedar ') + texto + ' ¿Arreglarlo?', tabla: 'equipos', id: eq.id, antes: antes };
}

/** El costo del equipo vuelve a ser la suma de su compra, su flete y sus arreglos, y con ese queda en su factura o en su pérdida. Si es de un pedido, también el de los otros de ese pedido que lo tienen mal. */
function revisionArreglarCosto_(data, usuario, cx) {
  var d = revisionDonde_(cx), uno = cx.mapa('equipos')[String(data.id)], ped = revisionPedidoDe_(uno, cx), ganaba = {}, cuantos = {};
  var l = cx.filas('equipos').filter(function (e) { var c = e === uno || (ped && estadoEquipo_(e.estado) !== 'anulado' && revisionPedidoDe_(e, cx) === ped) ? revisionCosto_(e, cx, d) : null; return !!c && !!c.arregla; });
  var antes = l.map(function (eq) {
    var v = d.ventas[eq.id] || [], en = v.length === 1 ? v[0] : null;
    if (en && !Object.prototype.hasOwnProperty.call(ganaba, en.venta.id)) ganaba[en.venta.id] = en.venta.utilidad;
    return { fila: limpio_(eq), en: en, costo: en ? en.linea.costo : '', perdida: perdida(eq) };
  });
  function perdida(eq) { var g = estadoEquipo_(eq.estado) === 'baja' && filas_('gastos').filter(function (g) { return g.origen === 'baja' && String(g.ref_id) === String(eq.id) && !bool_(g.anulado); })[0]; return g ? { valor: pesos_(g.valor), fecha: g.fecha } : null; }
  l.forEach(function (eq, i) { actualizar_('equipos', eq, { reparaciones_cop: revisionArreglos_(eq, cx) || '', venta_linea_id: antes[i].en ? antes[i].en.linea.id : eq.venta_linea_id }); });
  recalcularEquipos_(l, usuario, 'revisión de datos'); // el de un pedido sale de su pedido
  l.forEach(function (eq) { actualizar_('equipos', eq, { costo_total: costoTotalDe_(eq) }); });
  propagarCosto_(l);
  function queda(ahora, decia) { return formatoPesos_(ahora) + (pesos_(ahora) === pesos_(decia) ? '' : ' (hoy dice ' + formatoPesos_(decia) + ')'); }
  var facturas = Object.keys(ganaba).map(function (id) { return cx.mapa('ventas')[id]; }).filter(function (v) { return String(v.utilidad) !== String(ganaba[v.id]); });
  function gana(v) { return vacio_(ganaba[v.id]) ? formatoPesos_(v.utilidad) : queda(v.utilidad, ganaba[v.id]); }
  var bajas = l.map(function (eq, i) { var era = antes[i].perdida, es = perdida(eq); return es && (!era || era.valor !== es.valor) ? (era ? queda(es.valor, era.valor) : formatoPesos_(es.valor) + ', con fecha ' + fechaTexto_(es.fecha)) : ''; }).filter(function (x) { return x; });
  if (l.length === 1) {
    var x = antes[0], decia = x.fila.costo_total;
    return {
      texto: revisionNombre_('equipos', uno, cx) + ' va a quedar con un costo de ' + queda(uno.costo_total, decia) +
        (x.en && String(x.en.linea.costo) !== String(x.costo) ? ', también en la factura ' + ventasNumero_(x.en.venta) + (vacio_(x.costo) || pesos_(x.costo) === pesos_(decia) ? '' : ' (hoy allá dice ' + formatoPesos_(x.costo) + ')') : '') +
        (facturas.length ? '. La ganancia de esa factura queda en ' + gana(facturas[0]) : '') + (bajas.length ? '. Su pérdida queda en los gastos por ' + bajas[0] : '') + '. ¿Arreglarlo?',
      tabla: 'equipos', id: uno.id, antes: x.fila
    };
  }
  l.forEach(function (eq, i) { var k = queda(eq.costo_total, antes[i].fila.costo_total); cuantos[k] = (cuantos[k] || 0) + 1; });
  return {
    texto: l.length + ' equipos del pedido ' + comprasNombrePedido_(ped) + ' van a quedar con el costo que les toca: ' + Object.keys(cuantos).map(function (k) { return cuantos[k] + ' en ' + (cuantos[k] > 1 ? k.replace('hoy dice', 'hoy dicen') : k); }).join('; ') + '.' +
      (facturas.length ? ' También cambia la ganancia de ' + facturas.slice(0, 5).map(function (v) { return 'la factura ' + ventasNumero_(v) + ': queda en ' + gana(v); }).join('; ') + (facturas.length > 5 ? ' y de ' + (facturas.length - 5) + ' más' : '') + '.' : '') +
      (bajas.length ? ' También cambia en los gastos la pérdida de ' + (bajas.length === 1 ? '1 que está dado de baja.' : bajas.length + ' que están dados de baja.') : '') + ' ¿Arreglarlos?',
    tabla: 'pedidos', id: ped.id, antes: { equipos: antes.map(function (x) { return { id: x.fila.id, costo_total: x.fila.costo_total }; }) }
  };
}

/** La factura se vuelve a calcular con sus equipos y los abonos que sí sirven, con las mismas funciones de siempre. */
function revisionArreglarFactura_(data, usuario, cx) {
  if (data.tabla === 'devoluciones') return revisionArreglarDevolucion_(data, cx);
  var v = cx.mapa('ventas')[String(data.id)], x = revisionFactura_(v, cx), abonos = cx.mapa('abonos'), nombre = revisionNombre_('ventas', v, cx), cliente = cx.mapa('terceros')[String(v.cliente_id)], quien = cliente ? cliente.nombre : 'el cliente';
  function foto() { return { total_cop: pesos_(v.total_cop), saldo: pesos_(v.saldo), estado: String(v.estado), costo: pesos_(v.costo_total), utilidad: v.utilidad, abonado: aplicacionesDeVenta_(v.id).reduce(function (s, a) { return s + pesos_(a.monto_cop); }, 0) }; }
  var antes = foto(), dice = [], despues, puesto = 0;
  if (norm_(v.estado) === 'anulada') {
    aplicacionesDeVenta_(v.id).forEach(function (a) { actualizar_('aplicacion_abonos', a, { anulada: true }); });
    return { texto: nombre + ' sigue anulada y se le quitan ' + formatoPesos_(antes.abonado) + ' en abonos.' + (x.sirven ? ' Quedan ' + formatoPesos_(x.sirven) + ' a favor de ' + quien + '.' : '') + ' ¿Arreglarla?', tabla: 'ventas', id: v.id, antes: antes };
  }
  if (!x.exacta && !x.sobran) actualizar_('ventas', v, { estado: antes.saldo > 0 ? 'abierta' : 'pagada' }); // venía de antes de esta app: su saldo es el que manda
  else {
    if (!x.exacta && antes.total_cop - antes.saldo !== x.sirven) cuadrarAnterior_(v); // lo que ya había pagado antes de esta app no se pierde
    aplicacionesDeVenta_(v.id).forEach(function (a) { var b = abonos[String(a.abono_id)] || buscar_('abonos', 'id', a.abono_id); if (!b || bool_(b.anulado)) actualizar_('aplicacion_abonos', a, { anulada: true }); });
    recalcularVenta_(v); // el total, de sus equipos
    liberarExceso_(v);
    recalcularVenta_(v);
    // Si decía que debía menos, esos abonos no alcanzaron a aplicarse: los que el cliente tenga libres, primero los que se hicieron con esta factura
    var falta = pesos_(v.saldo) - antes.saldo, libres = falta > 0 ? abonosDisponibles_(v.cliente_id) : [];
    libres.filter(function (l) { return String(l.abono.venta_id) === String(v.id); }).concat(libres.filter(function (l) { return String(l.abono.venta_id) !== String(v.id); })).forEach(function (l) {
      var m = Math.min(l.disponible, falta - puesto);
      if (m > 0 && aplicarAbono_(l.abono, v, m, false)) puesto += m;
    });
  }
  despues = foto();
  if (despues.total_cop !== antes.total_cop) dice.push('vale ' + formatoPesos_(despues.total_cop) + ' (hoy dice ' + formatoPesos_(antes.total_cop) + ')');
  if (despues.saldo !== antes.saldo) dice.push('faltan por pagar ' + formatoPesos_(despues.saldo) + ' (hoy dice ' + formatoPesos_(antes.saldo) + ')');
  if (norm_(despues.estado) !== norm_(antes.estado)) dice.push('estado: ' + despues.estado + ' (hoy dice ' + antes.estado + ')');
  if (despues.costo !== antes.costo) dice.push('sus equipos costaron ' + formatoPesos_(despues.costo) + ' (hoy dice ' + formatoPesos_(antes.costo) + ')');
  if (String(despues.utilidad) !== String(antes.utilidad) && !vacio_(despues.utilidad)) dice.push('su ganancia es ' + formatoPesos_(despues.utilidad) + (vacio_(antes.utilidad) ? '' : ' (hoy dice ' + formatoPesos_(antes.utilidad) + ')'));
  var suelta = antes.abonado + puesto - despues.abonado - x.sobran;
  return {
    texto: nombre + ' va a quedar así: ' + (dice.join('; ') || (/ganancia/.test(x.mal.join()) ? 'con al día lo que ya se cobró de su ganancia' : 'con el mismo saldo')) + '.' + (x.sobran ? ' Se le quitan ' + formatoPesos_(x.sobran) + ' del abono que no sirve.' : '') + (puesto ? ' Se le aplican ' + formatoPesos_(puesto) + ' que ' + quien + ' tiene sin usar.' : '') +
      (suelta > 0 ? ' Quedan ' + formatoPesos_(suelta) + ' a favor de ' + quien + '.' : '') + (despues.saldo > antes.saldo ? ' Si ' + quien + ' ya pagó esa diferencia, después registre el abono.' : '') + ' ¿Arreglarla?',
    tabla: 'ventas', id: v.id, antes: antes
  };
}

/** Una devolución anulada que le sigue descontando al cliente lo que tiene a favor. */
function revisionArreglarDevolucion_(data, cx) {
  var d = cx.mapa('devoluciones')[String(data.id)], suma = revisionDevuelto_(d, cx);
  cx.grupos('aplicacion_abonos', 'devolucion_id')[String(d.id)].forEach(function (a) { if (!bool_(a.anulada)) actualizar_('aplicacion_abonos', a, { anulada: true }); });
  return { texto: revisionNombre_('devoluciones', d, cx) + ' sigue anulada y al cliente le vuelven a quedar ' + formatoPesos_(suma) + ' a favor. ¿Arreglarla?', tabla: 'devoluciones', id: d.id, antes: { descontado: suma } };
}

/** La caja queda como dice el registro: si está vivo se anota lo que falta; si está anulado, ya no existe o es un gasto que ya no va, se saca lo que quedó. */
function revisionArreglarCaja_(data, usuario, cx) {
  var tabla = String(data.tabla), r = cx.mapa(tabla)[String(data.id)], cuentas = cx.mapa('cuentas'), movs = revisionMovimientos_(cx), nombre = r ? revisionNombre_(tabla, r, cx) : '', sobra = tabla === 'gastos' && movs.sobran[String(data.id)];
  if (!r || anulado_(r) || sobra) {
    if (sobra) actualizar_('gastos', r, { anulado: true });
    var quitados = anularCaja_(tabla, data.id), saca = quitados.map(function (m) { return revisionPlata_(m.monto, cuentas[String(m.cuenta_id)]) + (m.tipo === 'gmf' ? ' de 4x1000' : '') + ' de ' + (cuentas[String(m.cuenta_id)] || { nombre: 'una cuenta que no existe' }).nombre; }).join(' y ');
    return {
      texto: (sobra ? nombre + ' deja de contar en los gastos, porque ' + sobra[0] + (saca ? '. Se sacan de la caja ' + saca : '') : (r ? nombre + ' está ' + revisionAnulado_(tabla) : REVISION_CAJA[tabla].charAt(0).toUpperCase() + REVISION_CAJA[tabla].slice(1) + ' ya no está') + ': se sacan de la caja ' + saca) + '.' +
        (quitados.some(function (m) { return bool_(m.conciliado); }) ? ' Ya estaba conciliado con el banco: esa conciliación deja de cuadrar.' : '') + ' ¿Arreglarlo?',
      tabla: tabla, id: data.id, antes: quitados.length ? { movimientos: quitados.map(limpio_) } : null
    };
  }
  var hechos = [], gmf = 0, sinGmf = false, intereses = 0, dia;
  revisionComparar_(revisionPatas_(tabla, r, cx, movs), movs.de[tabla + '|' + data.id] || []).faltan.forEach(function (p) {
    var g = revisionGmfSuelto_(p, r.fecha, movs), n;
    if (g) { // el 4x1000 de esa salida ya estaba en los gastos: se rehace con ella para no contarlo dos veces
      actualizar_('gastos', g, { anulado: true });
      filas_('movimientos_caja').forEach(function (m) { if (m.tipo === 'gmf' && String(m.ref_id) === String(g.ref_id) && !bool_(m.anulado)) actualizar_('movimientos_caja', m, { anulado: true }); });
      gmf += pesos_(g.valor);
    } else if (p.monto < 0 && bool_(cuentas[String(p.cuenta_id)].gmf) && monedaCuenta_(cuentas[String(p.cuenta_id)]) === 'COP') sinGmf = true;
    if (tabla === 'pagos_prestamo' && p.tipo === 'gasto') { // los intereses: el gasto con su salida
      n = registrarGasto_({ fecha: soloFecha_(r.fecha), descripcion: p.nota, categoria: categoriaSistema_('interes'), monto: -p.monto, cuenta_id: p.cuenta_id, origen: 'interes', ref_id: r.id, gmf: !!g }, usuario);
      actualizar_('pagos_prestamo', r, { gasto_id: n.id });
      intereses = -p.monto;
    } else n = registrarCaja_({ fecha: soloFecha_(r.fecha), cuenta_id: p.cuenta_id, tipo: p.tipo, monto: p.monto, tasa: p.tasa, monto_cop: Math.abs(p.monto_cop), ref_tipo: tabla, ref_id: r.id, nota: p.nota, gmf: !!g }, usuario);
    hechos.push(p); dia = n.fecha;
  });
  var libre = tabla === 'abonos' ? pesos_(r.monto_cop) - (aplicadoPorAbono_()[r.id] || 0) : 0;
  return {
    texto: nombre + ' queda en la caja con fecha ' + fechaTexto_(dia) + ': ' + revisionJuntas_(hechos).map(function (p) { var c = cuentas[String(p.cuenta_id)]; return (p.monto > 0 ? 'entran ' : 'salen ') + revisionPlata_(p.monto, c) + (p.monto > 0 ? ' a ' : ' de ') + c.nombre; }).join(' y ') +
      (gmf ? ', más ' + formatoPesos_(gmf) + ' de 4x1000' : sinGmf ? ', sin 4x1000' : '') + '.' + (intereses ? ' Los intereses (' + formatoPesos_(intereses) + ') quedan también en los gastos.' : '') +
      (libre > 0 ? ' Ese abono tiene ' + formatoPesos_(libre) + ' sin aplicar a ninguna factura: quedan a favor del cliente.' : '') + ' ¿Arreglarlo?',
    tabla: tabla, id: r.id, antes: null
  };
}

/** Lo que llegó de un renglón del pedido son los equipos que hay con ese renglón. */
function revisionArreglarPedido_(data, usuario, cx) {
  if (data.tabla === 'pedidos') { // solo su estado
    var ped = cx.mapa('pedidos')[String(data.id)], era = norm_(ped.estado);
    actualizar_('pedidos', ped, { estado: comprasAvance_(comprasLineasVivas_(ped.id), era).estado });
    return { texto: revisionNombre_('pedidos', ped, cx) + ' va a quedar ' + ped.estado + ' (hoy dice ' + era + ').' + (era === 'anulado' ? ' Después lo puede anular otra vez.' : '') + ' ¿Arreglarlo?', tabla: 'pedidos', id: ped.id, antes: { estado: era } };
  }
  var l = cx.mapa('pedido_lineas')[String(data.id)], p = cx.mapa('pedidos')[String(l.pedido_id)], n = cx.filas('equipos').filter(function (e) { return String(e.pedido_linea_id) === String(l.id) && estadoEquipo_(e.estado) !== 'anulado'; }).length;
  var antes = { recibidos: num_(l.recibidos), estado: p.estado }, estado;
  actualizar_('pedido_lineas', l, { recibidos: n });
  if (!anulado_(p)) { estado = comprasAvance_(comprasLineasVivas_(p.id), p.estado).estado; if (estado !== norm_(p.estado)) actualizar_('pedidos', p, { estado: estado }); }
  return { texto: 'En el pedido ' + comprasNombrePedido_(p) + ', de ' + (nombreProducto_(cx.mapa('productos')[String(l.producto_id)]) || 'ese producto') + ' van a quedar ' + n + ' recibidos (hoy dice ' + antes.recibidos + ')' + (norm_(p.estado) !== norm_(antes.estado) ? ' y el pedido queda ' + p.estado : '') + '. ¿Arreglarlo?',
    tabla: 'pedidos', id: p.id, antes: antes };
}
