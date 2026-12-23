/**
 * JOTA - Bodegas, equipos, recepción y traslados.
 */

// ---------- Ayudas de presentación ----------

/**
 * Color del producto o, en lo de la carga inicial, el del equipo (antes venía en la nota: "color NEGRA; ...").
 * Lo ve el asistente y sale en la lista de precios del cliente: llega hasta el primer número o signo de plata ("NEGRO 790 USDT" → NEGRO).
 */
function colorDe_(eq, p) {
  if (p && !vacio_(p.color)) return String(p.color);
  var m = vacio_(eq.color) ? String(eq.nota || '').match(/(?:^|;)\s*color\s+([^;]+)/i) : ['', String(eq.color)];
  return m ? m[1].split(/\d|\$|\bus[d$]/i)[0].replace(/[\s(:,.\-]+$/, '').trim() : '';
}

function categoriaProducto_(p) {
  var c = p ? String(p.categoria || '').trim() : '';
  return c || 'Sin categoría';
}

function nombreProducto_(p) {
  if (!p) return '';
  // Nombre visible = modelo + capacidad + color. sku_texto queda solo de respaldo (no se muestra si hay modelo).
  var n = [p.modelo, p.capacidad, p.color].filter(function (x) { return !vacio_(x); }).join(' ');
  return n || String(p.sku_texto || '');
}

/** El mismo color escrito de otra forma en la carga inicial. Debe ser igual a COLOR_NORM de screens.js (lo revisa documentos.test.js). */
var COLOR_IGUAL = { NEGRA: 'NEGRO', BLANCA: 'BLANCO', DORADA: 'DORADO', MORADA: 'MORADO', ROSADA: 'ROSADO', ROSA: 'ROSADO', AMARILLA: 'AMARILLO', PLATEADA: 'SILVER', PLATEADO: 'SILVER', PLATA: 'SILVER', GLACIER: 'GLACER', GLACIAR: 'GLACER', VATURAL: 'NATURAL', BORGONA: 'BORGOÑA' };

/**
 * Nombre de un equipo, con su color. En lo de la carga inicial el color no está en el producto sino en cada equipo. Si lo anotado es una frase y no
 * un color ("negro con un rayón en la tapa") no se agrega: este nombre también sale en la remisión y en los demás documentos del cliente.
 */
function nombreEquipo_(eq, p) {
  var nombre = nombreProducto_(p), dice = p && vacio_(p.color) ? colorDe_(eq, p).trim().toUpperCase() : '', color = COLOR_IGUAL[dice] || dice;
  function yaEsta(c) { return (' ' + norm_(nombre) + ' ').indexOf(' ' + norm_(c) + ' ') !== -1; }
  return !nombre || !color || color.split(/\s+/).length > 3 || yaEsta(dice) || yaEsta(color) ? nombre : nombre + ' ' + color;
}

function tipoBodega_(t) {
  var n = norm_(t);
  return n.indexOf('consign') === 0 ? 'consignacion' : 'propia';
}

function estadoEquipo_(e) { return norm_(e) || 'disponible'; }

function esActivo_(eq) { return ESTADOS_ACTIVOS.indexOf(estadoEquipo_(eq.estado)) !== -1; }

/** Equipo con las columnas del contrato. costo_total solo si es admin. */
function formatoEquipo_(eq, productos, bodegas, rol) {
  var b = bodegas[String(eq.bodega_id)];
  var o = {
    id: eq.id,
    imei: String(eq.imei),
    producto: nombreProducto_(productos[String(eq.producto_id)]) || String(eq.producto_id || ''),
    procedencia: norm_(eq.procedencia),
    bateria_pct: vacio_(eq.bateria_pct) ? null : num_(eq.bateria_pct),
    bodega_id: eq.bodega_id,
    bodega: b ? b.nombre : '',
    estado: estadoEquipo_(eq.estado),
    fecha_ingreso: soloFecha_(eq.fecha_ingreso) || String(eq.fecha_ingreso || ''),
    color: colorDe_(eq, productos[String(eq.producto_id)]),
    categoria: categoriaProducto_(productos[String(eq.producto_id)]),
    modelo: productos[String(eq.producto_id)] ? String(productos[String(eq.producto_id)].modelo || '') : '',
    capacidad: productos[String(eq.producto_id)] ? String(productos[String(eq.producto_id)].capacidad || '') : '',
    nota: equiposNota_(eq, productos[String(eq.producto_id)]).nota, // sin el color, que va aparte y ya sin lo que costó
    producto_id: eq.producto_id
  };
  ['serie', 'imei2', 'eid', 'upc'].forEach(function (k) { if (!vacio_(eq[k])) o[k] = String(eq[k]); });
  if (rol === 'admin') {
    o.costo_total = costoConocido_(eq); // null si falta el de compra: con solo el arreglo o el flete no se sabe cuánto costó
    if (bool_(eq.costo_estimado)) o.costo_estimado = true;
  }
  return o;
}

function equipoPorImei_(imei) {
  imei = normImei_(imei);
  if (!imei) return null;
  var f = filas_('equipos');
  for (var i = 0; i < f.length; i++) {
    if (estadoEquipo_(f[i].estado) === 'anulado') continue;
    if (normImei_(f[i].imei) === imei || normImei_(f[i].imei2) === imei || normImei_(f[i].serie) === imei) return f[i];
  }
  return null;
}

function unidadesPorBodega_() {
  var u = {};
  filas_('equipos').forEach(function (eq) {
    if (!esActivo_(eq)) return;
    var k = String(eq.bodega_id);
    u[k] = (u[k] || 0) + 1;
  });
  return u;
}

// ---------- Bodegas ----------

/** Revisa que la bodega elegida sirva. Otra persona pudo eliminarla mientras esta la tenía en pantalla: se le dice cuál es. */
function inventarioBodega_(b) {
  if (!b) throw err_('VALIDATION', 'Esa bodega no existe. Elija otra.');
  if (!vacio_(b.activa) && !bool_(b.activa)) throw err_('VALIDATION', 'La bodega ' + b.nombre + ' ya no está: la eliminaron. Elija otra.');
}

function formatoBodega_(b, unidades) {
  return {
    id: b.id, nombre: b.nombre, tipo: tipoBodega_(b.tipo), tercero_id: b.tercero_id || '',
    activa: vacio_(b.activa) ? true : bool_(b.activa), unidades: unidades || 0
  };
}

/** listarBodegas {incluirInactivas?}: cada una con su último conteo {id, fecha, dias, faltaron, sobraron}, o null si nunca se ha contado. */
function accionListarBodegas_(data) {
  var u = unidadesPorBodega_(), conteos = conteosUltimos_();
  var todas = data && data.incluirInactivas;
  return filas_('bodegas')
    .map(function (b) { var o = formatoBodega_(b, u[String(b.id)]); o.conteo = conteos[String(b.id)] || null; return o; })
    .filter(function (b) { return todas || b.activa; });
}

/** crearBodega {nombre, tipo, tercero_id?} (admin) */
function accionCrearBodega_(data, usuario) {
  data = data || {};
  var nombre = bodegaNombre_(data.nombre), tipoN = norm_(data.tipo || 'propia');
  if (tipoN !== 'propia' && tipoN.indexOf('consign') !== 0) throw err_('VALIDATION', 'El tipo de bodega debe ser "propia" o "consignacion".');
  var tipo = tipoN === 'propia' ? 'propia' : 'consignacion';
  var terceroId = String(data.tercero_id || '').trim();

  return conLock_(function () {
    bodegaLibre_(nombre);
    if (tipo === 'consignacion') exigir_('terceros', terceroId, 'el cliente que tiene esa bodega de consignación');
    var b = insertar_('bodegas', { id: siguienteId_('BO'), nombre: nombre, tipo: tipo, tercero_id: terceroId, activa: true });
    registrarBitacora_(usuario.email, 'crearBodega', 'bodegas', b.id, null, b);
    return formatoBodega_(b, 0);
  });
}

function bodegaNombre_(v) {
  var n = textoDato_(v, 60).replace(/\s+/g, ' ');
  if (!n) throw err_('VALIDATION', 'Escriba el nombre de la bodega.');
  return n;
}
function bodegaLibre_(nombre, menosId) {
  var otra = filas_('bodegas').some(function (b) { return String(b.id) !== String(menosId || '') && norm_(b.nombre) === norm_(nombre) && (vacio_(b.activa) || bool_(b.activa)); });
  if (otra) throw err_('CONFLICT', 'Ya existe una bodega activa llamada ' + nombre + '.');
}

/** renombrarBodega {id, nombre} (admin) → bodega. Los equipos y sus traslados guardan el código: salen con el nombre nuevo. */
function accionRenombrarBodega_(data, usuario) {
  data = data || {};
  var nombre = bodegaNombre_(data.nombre);
  return conLock_(function () {
    var b = exigir_('bodegas', data.id, 'la bodega'), antes = { nombre: b.nombre };
    if (!vacio_(b.activa) && !bool_(b.activa)) throw err_('VALIDATION', b.nombre + ' ya se eliminó.');
    if (tipoBodega_(b.tipo) === 'consignacion') throw err_('VALIDATION', 'Esa bodega lleva el nombre del cliente que tiene los equipos: cámbielo en Ventas › Clientes.');
    bodegaLibre_(nombre, b.id);
    if (String(b.nombre) !== nombre) {
      actualizar_('bodegas', b, { nombre: nombre });
      registrarBitacora_(usuario.email, 'renombrarBodega', 'bodegas', b.id, antes, { nombre: nombre });
    }
    return formatoBodega_(b, unidadesPorBodega_()[String(b.id)]);
  });
}

/** eliminarBodega {id} (admin). Solo si está vacía; se marca activa=FALSE. */
function accionEliminarBodega_(data, usuario) {
  var id = String((data && data.id) || '').trim();
  if (!id) throw err_('VALIDATION', 'Indique la bodega a eliminar.');
  return conLock_(function () {
    var b = buscar_('bodegas', 'id', id);
    if (!b) throw err_('VALIDATION', 'No existe la bodega ' + id + '.');
    var n = unidadesPorBodega_()[id] || 0;
    if (n > 0) {
      throw err_('CONFLICT', 'La bodega ' + b.nombre + ' tiene ' + n + (n === 1 ? ' equipo' : ' equipos') + '. Trasládelos antes de eliminarla.');
    }
    var antes = limpio_(b);
    actualizar_('bodegas', b, { activa: false });
    registrarBitacora_(usuario.email, 'eliminarBodega', 'bodegas', id, antes, b);
    return { ok: true };
  });
}

// ---------- Equipos ----------

/** listarEquipos {bodega_id?, estado?, texto?}. Sin estado: solo inventario vivo. estado="todos": todo. */
function accionListarEquipos_(data, usuario) {
  data = data || {};
  var productos = mapa_('productos'), bodegas = mapa_('bodegas');
  var bodegaId = vacio_(data.bodega_id) ? '' : String(data.bodega_id);
  var estado = norm_(data.estado);
  var texto = norm_(data.texto);
  var res = [];
  filas_('equipos').forEach(function (eq) {
    var est = estadoEquipo_(eq.estado);
    if (estado === 'todos') { /* sin filtro */ }
    else if (estado) { if (est !== estado) return; }
    else if (!esActivo_(eq)) return;
    if (bodegaId && String(eq.bodega_id) !== bodegaId) return;
    var o = formatoEquipo_(eq, productos, bodegas, usuario.rol);
    if (texto) {
      var hay = norm_([o.id, o.imei, o.producto, o.bodega, o.procedencia, o.nota].join(' '));
      if (hay.indexOf(texto) === -1) return;
    }
    res.push(o);
  });
  res.sort(function (a, b) {
    return String(a.bodega).localeCompare(String(b.bodega)) || String(a.producto).localeCompare(String(b.producto)) || String(a.imei).localeCompare(String(b.imei));
  });
  return res;
}

/** buscarImei {imei} → equipo + movimientos, o null. */
function accionBuscarImei_(data, usuario) {
  var imei = normImei_(data && data.imei);
  if (!imei) throw err_('VALIDATION', 'Escriba o escanee el IMEI.');
  var eq = equipoPorImei_(imei);
  if (!eq) return null;
  var bodegas = mapa_('bodegas');
  var o = formatoEquipo_(eq, mapa_('productos'), bodegas, usuario.rol);
  var nb = function (id) { return vacio_(id) ? '' : (bodegas[String(id)] ? bodegas[String(id)].nombre : String(id)); };
  o.movimientos = filas_('movimientos_inventario')
    .filter(function (m) { return String(m.equipo_id) === String(eq.id); })
    .map(function (m) {
      return { fecha: m.fecha, tipo: m.tipo, origen: nb(m.bodega_origen), destino: nb(m.bodega_destino), usuario: nombreUsuario_(m.usuario), nota: m.nota };
    })
    .sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)); });
  return o;
}

function categoriaDe_(texto) {
  var t = norm_(texto);
  if (t.indexOf('iphone') !== -1) return 'iPhone';
  if (t.indexOf('ipad') !== -1) return 'iPad';
  if (t.indexOf('watch') !== -1) return 'Watch';
  if (t.indexOf('mac') !== -1) return 'Mac';
  if (t.indexOf('dji') !== -1) return 'DJI';
  return 'Otro';
}

/** Clave para saber si dos productos son el mismo: sin tildes, espacios, guiones ni mayúsculas ('256 GB' = '256GB'). */
function claveProducto_(modelo, capacidad, color) { return norm_([modelo, capacidad, color].join('')).replace(/[^a-z0-9+]/g, ''); }

/** Si el producto se unió con otro (unido_a), el que quedó. */
function productoVigente_(p) {
  for (var i = 0; i < 20 && p && !vacio_(p.unido_a); i++) p = buscar_('productos', 'id', p.unido_a) || p;
  return p;
}

/** Producto que se va a usar al recibir: el que quedó si se había unido con otro, y otra vez activo si estaba desactivado (vuelve a haber). */
function productoEnUso_(p) {
  p = productoVigente_(p);
  if (!vacio_(p.activo) && !bool_(p.activo)) actualizar_('productos', p, { activo: true });
  return p;
}

/** El nombre del producto lo ve el asistente y sale en remisiones y listas de precios: no puede llevar lo que costó ("17 PRO 256 790 USDT"). */
function productoSinValor_(nombre, que) {
  if (/usdt|\busd|\dusd|\$|d[oó]lar|\bcost[oó]|\bcop(\b|\d)|\d[.,'’´]\d{3}[.,'’´]\d{3}|\b[1-9]\d{6,7}\b/i.test(nombre)) { // también 2'900.000 y 2900000
    throw err_('VALIDATION', que === 'categoria' ? 'La categoría sale en las listas y la ve el asistente: no puede llevar valores en USDT ni en pesos. Cambie "' + nombre + '" por algo como iPhone, iPad o Watch.'
      : 'El nombre del equipo sale en remisiones y listas: no puede llevar valores en USDT ni en pesos. Deje solo el modelo, la capacidad y el color en "' + nombre + '".');
  }
}

/** Busca el producto por texto (+capacidad +color) o lo crea. Dentro de conLock_(). */
function productoParaTexto_(texto, capacidad, color, usuario) {
  var clave = norm_([texto, capacidad, color].filter(function (x) { return !vacio_(x); }).join(' '));
  var f = filas_('productos');
  for (var i = 0; i < f.length; i++) {
    if (norm_(nombreProducto_(f[i])) === clave) return productoEnUso_(f[i]);
    var mcc = norm_([f[i].modelo, f[i].capacidad, f[i].color].filter(function (x) { return !vacio_(x); }).join(' '));
    if (mcc === clave) return productoEnUso_(f[i]);
  }
  // Escrito casi igual ("256 GB" por "256GB", un guion de más): es el mismo, no se crea otro
  var junto = claveProducto_(texto, capacidad, color), iguales = junto ? f.filter(function (p) { return claveProducto_(p.modelo, p.capacidad, p.color) === junto; }) : [];
  if (iguales.length) return productoEnUso_(iguales.filter(function (p) { return vacio_(p.activo) || bool_(p.activo); })[0] || iguales[0]);
  productoSinValor_([texto, capacidad, color].join(' ').trim());
  var p = insertar_('productos', {
    id: siguienteId_('PR'), categoria: categoriaDe_(texto), modelo: String(texto).trim().toUpperCase(), // como en el catálogo y en los pedidos: al recibir se escribe de afán
    capacidad: String(capacidad || '').toUpperCase(), color: String(color || '').toUpperCase(),
    sku_texto: [texto, capacidad, color].filter(function (x) { return !vacio_(x); }).join(' ').toUpperCase()
  });
  registrarBitacora_(usuario.email, 'crearProducto', 'productos', p.id, null, p);
  return p;
}

/**
 * Costo que trae la recepción (solo administrador): en pesos (costo_cop) o en USDT (costo_usdt con su tasa; vacía = la de hoy).
 * Devuelve {costo_usdt, costo_cop} con '' si no viene.
 */
function costoRecepcion_(data, usuario) {
  var pesos = !vacio_(data.costo_cop) && num_(data.costo_cop) !== 0, usdt = !vacio_(data.costo_usdt) && num_(data.costo_usdt) !== 0;
  if (!pesos && !usdt) return { costo_usdt: '', costo_cop: '' };
  if (usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede registrar el costo.');
  if (num_(data.costo_cop) < 0 || num_(data.costo_usdt) < 0) throw err_('VALIDATION', 'El costo no puede ser negativo.');
  if (usdt) { var u = redondear_(data.costo_usdt, 2); return { costo_usdt: u, costo_cop: Math.round(u * tasaDato_(data.tasa)) }; }
  return { costo_usdt: '', costo_cop: pesos_(data.costo_cop) };
}

/**
 * recibirEquipo {imei, producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop? | costo_usdt?+tasa?,
 *   proveedor_id?, nota?, pedido_linea_id?}
 * Con pedido_linea_id el producto (si no se escribe), el proveedor y el costo salen del pedido.
 */
function accionRecibirEquipo_(data, usuario) {
  data = data || {};
  var ids = identificadoresUnidad_(data);
  if (ids.problemas.length) throw err_('VALIDATION', ids.problemas.join(' '));
  var imei = ids.imei;
  var productoTexto = String(data.producto_texto || '').trim();
  var lineaPedido = String(data.pedido_linea_id || '').trim();
  if (!productoTexto && !lineaPedido) throw err_('VALIDATION', 'Indique el producto.');
  var procedencia = norm_(data.procedencia);
  if (!procedencia) throw err_('VALIDATION', 'Indique la procedencia (nuevo, usado, semi o retoma).');
  var bateria = '';
  if (!vacio_(data.bateria_pct)) {
    bateria = num_(data.bateria_pct);
    if (bateria < 0 || bateria > 100) throw err_('VALIDATION', 'La batería debe estar entre 0 y 100 %.');
  }
  var costo = costoRecepcion_(data, usuario);
  var bodegaId = String(data.bodega_id || '').trim();
  if (!bodegaId) throw err_('VALIDATION', 'Indique la bodega de llegada.');

  return conLock_(function () {
    var b = buscar_('bodegas', 'id', bodegaId);
    inventarioBodega_(b);
    if (tipoBodega_(b.tipo) === 'consignacion') {
      throw err_('VALIDATION', 'Los equipos se reciben en una bodega propia. Para dejarlos en consignación use Cartera › Consignación › Entregar.');
    }
    var choques = choquesIdentificadores_(ids, indiceIdentificadores_(), mapa_('bodegas'));
    if (choques.length) throw err_('CONFLICT', choques.join(' '));
    var proveedorId = String(data.proveedor_id || '').trim();
    if (proveedorId) tercerosFicha_(proveedorId, usuario, 'el proveedor');
    var rec = lineaPedido ? lineaParaRecibir_(lineaPedido, 1) : null;
    if (rec) proveedorId = rec.pedido.proveedor_id;

    var p = productoTexto ? productoParaTexto_(productoTexto, String(data.capacidad || '').trim(), String(data.color || '').trim(), usuario)
      : exigir_('productos', rec.linea.producto_id, 'el producto del pedido');
    var fecha = ahoraISO_();
    var eq = insertar_('equipos', {
      id: siguienteId_('EQ'), imei: imei, serie: ids.serie, imei2: ids.imei2, eid: ids.eid, upc: ids.upc, producto_id: p.id, procedencia: procedencia,
      bateria_pct: bateria, pedido_linea_id: rec ? rec.linea.id : '', proveedor_id: proveedorId, fecha_ingreso: fecha.substring(0, 10),
      bodega_id: bodegaId, estado: 'disponible', costo_usdt: costo.costo_usdt, costo_cop: costo.costo_cop, flete_asignado: '',
      reparaciones_cop: '', costo_total: costo.costo_cop, venta_linea_id: '', nota: String(data.nota || '').trim(), origen_migracion: ''
    });
    var mov = insertar_('movimientos_inventario', {
      id: siguienteId_('MI'), fecha: fecha, equipo_id: eq.id, tipo: 'ingreso', bodega_origen: '',
      bodega_destino: bodegaId, usuario: usuario.email, nota: ''
    });
    if (rec) alRecibirDePedido_(rec, [eq], usuario);
    var despues = limpio_(eq);
    despues.movimiento_id = mov.id;
    registrarBitacora_(usuario.email, 'recibirEquipo', 'equipos', eq.id, null, despues);
    avisarSiAsistente_(usuario, 'recepcion', 'recibió ' + nombreProducto_(p) + ' IMEI ' + imei + ' en ' + b.nombre, 'equipos', eq.id);
    return formatoEquipo_(eq, mapa_('productos'), mapa_('bodegas'), usuario.rol);
  });
}

/** trasladarEquipo {imei, bodega_destino} */
function accionTrasladarEquipo_(data, usuario) {
  data = data || {};
  var imei = normImei_(data.imei);
  var destino = String(data.bodega_destino || '').trim();
  if (!imei) throw err_('VALIDATION', 'Escriba o escanee el IMEI.');
  if (!destino) throw err_('VALIDATION', 'Indique la bodega de destino.');
  return conLock_(function () {
    var eq = equipoPorImei_(imei);
    if (!eq) throw err_('VALIDATION', 'No existe un equipo con IMEI ' + imei + '.');
    var est = estadoEquipo_(eq.estado);
    if (est !== 'disponible' && est !== 'reparacion') {
      throw err_('CONFLICT', 'El equipo está "' + est + '" y no se puede trasladar.');
    }
    var bd = buscar_('bodegas', 'id', destino);
    inventarioBodega_(bd);
    if (tipoBodega_(bd.tipo) === 'consignacion') {
      throw err_('VALIDATION', 'Para dejar un equipo en consignación use Cartera › Consignación › Entregar.');
    }
    if (String(eq.bodega_id) === destino) throw err_('VALIDATION', 'El equipo ya está en ' + bd.nombre + '.');
    var bo = buscar_('bodegas', 'id', eq.bodega_id);
    var antes = limpio_(eq);
    var origen = eq.bodega_id;
    actualizar_('equipos', eq, { bodega_id: destino });
    var mov = insertar_('movimientos_inventario', {
      id: siguienteId_('MI'), fecha: ahoraISO_(), equipo_id: eq.id, tipo: 'traslado', bodega_origen: origen,
      bodega_destino: destino, usuario: usuario.email, nota: String(data.nota || '').trim()
    });
    var despues = limpio_(eq);
    despues.movimiento_id = mov.id;
    registrarBitacora_(usuario.email, 'trasladarEquipo', 'equipos', eq.id, antes, despues);
    var p = buscar_('productos', 'id', eq.producto_id);
    avisarSiAsistente_(usuario, 'traslado', 'trasladó ' + (nombreProducto_(p) || 'equipo') + ' IMEI ' + imei + ' de ' +
      (bo ? bo.nombre : origen) + ' a ' + bd.nombre, 'equipos', eq.id);
    return formatoEquipo_(eq, mapa_('productos'), mapa_('bodegas'), usuario.rol);
  });
}

var TRASLADO_MAX = 300;

/**
 * trasladarEquipos {imeis:[...], bodega_destino, nota?}: todos o ninguno.
 * Si algún IMEI no se puede mover, responde VALIDATION con la lista de problemas y no cambia nada.
 */
function accionTrasladarEquipos_(data, usuario) {
  data = data || {};
  var lista = Array.isArray(data.imeis) ? data.imeis : [];
  var destino = String(data.bodega_destino || '').trim();
  var vistos = {}, imeis = [];
  lista.forEach(function (x) { var i = normImei_(x); if (i && !vistos[i]) { vistos[i] = 1; imeis.push(i); } });
  if (!imeis.length) throw err_('VALIDATION', 'No hay equipos para trasladar.');
  if (imeis.length > TRASLADO_MAX) throw err_('VALIDATION', 'Máximo ' + TRASLADO_MAX + ' equipos por traslado.');
  if (!destino) throw err_('VALIDATION', 'Indique la bodega de destino.');
  return conLock_(function () {
    var bd = buscar_('bodegas', 'id', destino);
    inventarioBodega_(bd);
    if (tipoBodega_(bd.tipo) === 'consignacion') throw err_('VALIDATION', 'Para dejar equipos en consignación use Cartera › Consignación › Entregar.');
    var problemas = [], equipos = [], indice = indiceIdentificadores_(), van = {};
    imeis.forEach(function (imei) {
      var eq = indice[imei];
      if (!eq) { problemas.push(imei + ': no existe'); return; }
      if (van[eq.id]) return; // el mismo equipo leído dos veces (IMEI 1 e IMEI 2, o el serial)
      van[eq.id] = true;
      var est = estadoEquipo_(eq.estado);
      if (est !== 'disponible' && est !== 'reparacion') { problemas.push(imei + ': está "' + est + '"'); return; }
      if (String(eq.bodega_id) === destino) { problemas.push(imei + ': ya está en ' + bd.nombre); return; }
      equipos.push(eq);
    });
    if (problemas.length) throw err_('VALIDATION', 'No se trasladó nada. Revise: ' + problemas.join(' · '));

    var bodegas = mapa_('bodegas'), productos = mapa_('productos');
    var ahora = ahoraISO_(), nota = String(data.nota || '').trim();
    var ids = siguientesIds_('MI', equipos.length);
    var antes = [], movs = [], porOrigen = {};
    equipos.forEach(function (eq, i) {
      antes.push({ id: eq.id, imei: String(eq.imei), bodega_id: eq.bodega_id });
      var nb = bodegas[String(eq.bodega_id)] ? bodegas[String(eq.bodega_id)].nombre : String(eq.bodega_id);
      porOrigen[nb] = (porOrigen[nb] || 0) + 1;
      movs.push({ id: ids[i], fecha: ahora, equipo_id: eq.id, tipo: 'traslado', bodega_origen: eq.bodega_id, bodega_destino: destino, usuario: usuario.email, nota: nota || ('traslado masivo de ' + equipos.length) });
      actualizar_('equipos', eq, { bodega_id: destino });
    });
    insertarVarios_('movimientos_inventario', movs);
    registrarBitacora_(usuario.email, 'trasladarEquipos', 'equipos', equipos.map(function (e) { return e.id; }).join(','),
      { equipos: antes }, { bodega_id: destino, cantidad: equipos.length, movimientos: ids[0] + (ids.length > 1 ? ' a ' + ids[ids.length - 1] : '') });
    var desde = Object.keys(porOrigen).map(function (k) { return porOrigen[k] + ' de ' + k; }).join(', ');
    avisarSiAsistente_(usuario, 'traslado', 'trasladó ' + consigCuantos_(equipos.length) + ' a ' + bd.nombre + ' (' + desde + '): ' + consigLista_(equipos.map(function (eq) { return equiposTexto_(eq, productos); })), 'equipos', equipos[0].id);
    return {
      cantidad: equipos.length, destino: bd.nombre,
      equipos: equipos.map(function (eq) { return formatoEquipo_(eq, productos, bodegas, usuario.rol); })
    };
  });
}


// ---------- Identificadores de la caja (IMEI 1, IMEI 2, serie, EID, UPC) ----------

/** Normaliza y valida los identificadores de una unidad. Si no hay IMEI (iPad wifi, Mac) se usa el serial. */
function identificadoresUnidad_(u) {
  u = u || {};
  var r = { imei: normImei_(u.imei), imei2: normImei_(u.imei2), serie: normImei_(u.serie), eid: normImei_(u.eid), upc: normImei_(u.upc), problemas: [] };
  if (!r.imei && r.serie) r.imei = r.serie;
  if (!r.imei) { r.problemas.push('Escriba o escanee el IMEI o el serial.'); return r; }
  if (!/^[A-Z0-9]{6,20}$/.test(r.imei)) r.problemas.push('El IMEI o serie "' + r.imei + '" no es válido (6 a 20 letras o números).');
  if (r.imei2) {
    if (!/^\d{15}$/.test(r.imei2)) r.problemas.push('El IMEI 2 "' + r.imei2 + '" debe tener 15 dígitos.');
    else if (r.imei2 === r.imei) r.problemas.push('El IMEI 2 es igual al IMEI 1.');
  }
  if (r.serie && !/^[A-Z0-9]{8,14}$/.test(r.serie)) r.problemas.push('El serial "' + r.serie + '" no es válido (8 a 14 letras o números).');
  if (r.eid && !/^\d{32}$/.test(r.eid)) r.problemas.push('El EID debe tener 32 dígitos.');
  if (r.upc && !/^\d{12,14}$/.test(r.upc)) r.problemas.push('El UPC "' + r.upc + '" debe tener 12 a 14 dígitos.');
  return r;
}

/** Mapa identificador → equipo (IMEI 1, IMEI 2, serie y EID) de los equipos no anulados. */
function indiceIdentificadores_() {
  var m = {};
  filas_('equipos').forEach(function (eq) {
    if (estadoEquipo_(eq.estado) === 'anulado') return;
    ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) { var v = normImei_(eq[k]); if (v && (!m[v] || (esActivo_(eq) && !esActivo_(m[v])))) m[v] = eq; }); // si dos tienen el mismo, vale el que está en el inventario
  });
  return m;
}

function choquesIdentificadores_(ids, indice, bodegas) {
  var out = [], vistos = {};
  [['imei', 'El IMEI'], ['imei2', 'El IMEI 2'], ['serie', 'El serial'], ['eid', 'El EID']].forEach(function (par) {
    var v = ids[par[0]];
    if (!v || vistos[v]) return;
    vistos[v] = 1;
    var eq = indice[v];
    if (eq) {
      var b = bodegas[String(eq.bodega_id)];
      out.push(par[1] + ' ' + v + ' ya está registrado (' + (b ? b.nombre : (eq.bodega_id || 'otra bodega')) + ').');
    }
  });
  return out;
}

/**
 * recibirLote {producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop? | costo_usdt?+tasa?, proveedor_id?, nota?,
 *              pedido_linea_id?, unidades:[{imei?, imei2?, serie?, eid?, upc?, bateria_pct?, nota?}]}
 * Muchos equipos de la misma referencia; solo cambian los datos de cada caja. Todo o nada (máx. 100).
 */
function accionRecibirLote_(data, usuario) {
  data = data || {};
  var unidades = Array.isArray(data.unidades) ? data.unidades : [];
  if (!unidades.length) throw err_('VALIDATION', 'Agregue al menos un equipo al lote.');
  if (unidades.length > 100) throw err_('VALIDATION', 'Máximo 100 equipos por lote.');
  var productoTexto = String(data.producto_texto || '').trim();
  var lineaPedido = String(data.pedido_linea_id || '').trim();
  if (!productoTexto && !lineaPedido) throw err_('VALIDATION', 'Indique el producto (la referencia del lote).');
  var procedencia = norm_(data.procedencia);
  if (!procedencia) throw err_('VALIDATION', 'Indique la procedencia (nuevo, usado, semi o retoma).');
  function bateriaDe(v) {
    if (vacio_(v)) return '';
    var b = num_(v);
    if (b < 0 || b > 100) throw err_('VALIDATION', 'La batería debe estar entre 0 y 100 %.');
    return b;
  }
  var bateriaLote = bateriaDe(data.bateria_pct);
  var costo = costoRecepcion_(data, usuario);
  var bodegaId = String(data.bodega_id || '').trim();
  if (!bodegaId) throw err_('VALIDATION', 'Indique la bodega de llegada.');

  // Validación de cada caja y repetidos dentro del mismo lote.
  var problemas = [], lista = [], enLote = {};
  unidades.forEach(function (u, i) {
    var ids = identificadoresUnidad_(u);
    var n = 'Equipo ' + (i + 1) + (ids.imei ? ' (' + ids.imei + ')' : '') + ': ';
    ids.problemas.forEach(function (p) { problemas.push(n + p); });
    ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) {
      var v = ids[k];
      if (!v || (k === 'serie' && v === ids.imei)) return;
      if (enLote[v] && enLote[v] !== i + 1) problemas.push(n + v + ' está repetido en el lote (equipo ' + enLote[v] + ').');
      else enLote[v] = i + 1;
    });
    try { ids.bateria = vacio_(u.bateria_pct) ? bateriaLote : bateriaDe(u.bateria_pct); } catch (e) { problemas.push(n + e.message); }
    ids.nota = String(u.nota || '').trim();
    lista.push(ids);
  });
  if (problemas.length) throw err_('VALIDATION', 'No se recibió nada. Revise: ' + problemas.join(' · '));

  return conLock_(function () {
    var bodegas = mapa_('bodegas');
    var b = bodegas[bodegaId];
    inventarioBodega_(b);
    if (tipoBodega_(b.tipo) === 'consignacion') throw err_('VALIDATION', 'Los equipos se reciben en una bodega propia.');
    var proveedorId = String(data.proveedor_id || '').trim();
    if (proveedorId) tercerosFicha_(proveedorId, usuario, 'el proveedor');
    var rec = lineaPedido ? lineaParaRecibir_(lineaPedido, lista.length) : null;
    if (rec) proveedorId = rec.pedido.proveedor_id;
    var indice = indiceIdentificadores_();
    var choques = [];
    lista.forEach(function (ids, i) {
      choquesIdentificadores_(ids, indice, bodegas).forEach(function (c) { choques.push('Equipo ' + (i + 1) + ': ' + c); });
    });
    if (choques.length) throw err_('CONFLICT', 'No se recibió nada. ' + choques.join(' · '));

    var p = productoTexto ? productoParaTexto_(productoTexto, String(data.capacidad || '').trim(), String(data.color || '').trim(), usuario)
      : exigir_('productos', rec.linea.producto_id, 'el producto del pedido');
    var fecha = ahoraISO_();
    var notaLote = String(data.nota || '').trim();
    var idsEq = siguientesIds_('EQ', lista.length), idsMov = siguientesIds_('MI', lista.length);
    var equipos = lista.map(function (ids, i) {
      return {
        id: idsEq[i], imei: ids.imei, serie: ids.serie, imei2: ids.imei2, eid: ids.eid, upc: ids.upc, producto_id: p.id, procedencia: procedencia,
        bateria_pct: ids.bateria, pedido_linea_id: rec ? rec.linea.id : '', proveedor_id: proveedorId, fecha_ingreso: fecha.substring(0, 10),
        bodega_id: bodegaId, estado: 'disponible', costo_usdt: costo.costo_usdt, costo_cop: costo.costo_cop, flete_asignado: '',
        reparaciones_cop: '', costo_total: costo.costo_cop, venta_linea_id: '', nota: [notaLote, ids.nota].filter(function (x) { return x; }).join('; '), origen_migracion: ''
      };
    });
    equipos = insertarVarios_('equipos', equipos);
    if (rec) alRecibirDePedido_(rec, equipos, usuario);
    insertarVarios_('movimientos_inventario', equipos.map(function (eq, i) {
      return { id: idsMov[i], fecha: fecha, equipo_id: eq.id, tipo: 'ingreso', bodega_origen: '', bodega_destino: bodegaId, usuario: usuario.email, nota: 'lote de ' + equipos.length };
    }));
    var nombre = nombreProducto_(p);
    registrarBitacora_(usuario.email, 'recibirLote', 'equipos', idsEq[0] + (idsEq.length > 1 ? ' a ' + idsEq[idsEq.length - 1] : ''), null,
      { producto_id: p.id, producto: nombre, bodega_id: bodegaId, cantidad: equipos.length, imeis: equipos.map(function (e) { return e.imei; }).join(','), costo_unitario: costo.costo_cop });
    avisarSiAsistente_(usuario, 'recepcion', 'recibió un lote de ' + equipos.length + ' ' + nombre + ' en ' + b.nombre, 'equipos', idsEq[0]);
    var productos = mapa_('productos');
    return { cantidad: equipos.length, producto: nombre, bodega: b.nombre, equipos: equipos.map(function (eq) { return formatoEquipo_(eq, productos, bodegas, usuario.rol); }) };
  });
}
