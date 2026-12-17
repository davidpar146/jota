/**
 * JOTA fase 1 - Bodegas, equipos, recepción y traslados.
 */

// ---------- Ayudas de presentación ----------

/** Color del producto o, en lo migrado, el que viene en la nota ("color NEGRA; ..."). */
function colorDe_(eq, p) {
  if (p && !vacio_(p.color)) return String(p.color);
  var m = String(eq.nota || '').match(/color\s+([^;]+)/i);
  return m ? m[1].trim() : '';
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
    nota: eq.nota
  };
  ['serie', 'imei2', 'eid', 'upc'].forEach(function (k) { if (!vacio_(eq[k])) o[k] = String(eq[k]); });
  if (rol === 'admin') o.costo_total = pesos_(eq.costo_total);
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

function formatoBodega_(b, unidades) {
  return {
    id: b.id, nombre: b.nombre, tipo: tipoBodega_(b.tipo), tercero_id: b.tercero_id || '',
    activa: vacio_(b.activa) ? true : bool_(b.activa), unidades: unidades || 0
  };
}

/** listarBodegas {incluirInactivas?} */
function accionListarBodegas_(data) {
  var u = unidadesPorBodega_();
  var todas = data && data.incluirInactivas;
  return filas_('bodegas')
    .map(function (b) { return formatoBodega_(b, u[String(b.id)]); })
    .filter(function (b) { return todas || b.activa; });
}

/** crearBodega {nombre, tipo, tercero_id?} (admin) */
function accionCrearBodega_(data, usuario) {
  data = data || {};
  var nombre = String(data.nombre || '').trim().replace(/\s+/g, ' ');
  if (!nombre) throw err_('VALIDATION', 'Escriba el nombre de la bodega.');
  var tipoN = norm_(data.tipo || 'propia');
  if (tipoN !== 'propia' && tipoN.indexOf('consign') !== 0) throw err_('VALIDATION', 'El tipo de bodega debe ser "propia" o "consignacion".');
  var tipo = tipoN === 'propia' ? 'propia' : 'consignacion';
  var terceroId = String(data.tercero_id || '').trim();

  return conLock_(function () {
    var repetida = filas_('bodegas').some(function (b) {
      return norm_(b.nombre) === norm_(nombre) && (vacio_(b.activa) || bool_(b.activa));
    });
    if (repetida) throw err_('CONFLICT', 'Ya existe una bodega activa llamada ' + nombre + '.');
    if (tipo === 'consignacion') {
      if (!terceroId) throw err_('VALIDATION', 'Una bodega de consignación necesita el cliente (tercero_id).');
      if (!buscar_('terceros', 'id', terceroId)) throw err_('VALIDATION', 'No existe el tercero ' + terceroId + '.');
    }
    var b = insertar_('bodegas', { id: siguienteId_('BO'), nombre: nombre, tipo: tipo, tercero_id: terceroId, activa: true });
    registrarBitacora_(usuario.email, 'crearBodega', 'bodegas', b.id, null, b);
    return formatoBodega_(b, 0);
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
      return { fecha: m.fecha, tipo: m.tipo, origen: nb(m.bodega_origen), destino: nb(m.bodega_destino), usuario: m.usuario, nota: m.nota };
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

/** Busca el producto por texto (+capacidad +color) o lo crea. Dentro de conLock_(). */
function productoParaTexto_(texto, capacidad, color, usuario) {
  var clave = norm_([texto, capacidad, color].filter(function (x) { return !vacio_(x); }).join(' '));
  var f = filas_('productos');
  for (var i = 0; i < f.length; i++) {
    if (norm_(nombreProducto_(f[i])) === clave) return f[i];
    var mcc = norm_([f[i].modelo, f[i].capacidad, f[i].color].filter(function (x) { return !vacio_(x); }).join(' '));
    if (mcc === clave) return f[i];
  }
  var p = insertar_('productos', {
    id: siguienteId_('PR'), categoria: categoriaDe_(texto), modelo: String(texto).trim(),
    capacidad: capacidad || '', color: color || '',
    sku_texto: [texto, capacidad, color].filter(function (x) { return !vacio_(x); }).join(' ').toUpperCase()
  });
  registrarBitacora_(usuario.email, 'crearProducto', 'productos', p.id, null, p);
  return p;
}

/** recibirEquipo {imei, producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop?, proveedor_id?, nota?} */
function accionRecibirEquipo_(data, usuario) {
  data = data || {};
  var ids = identificadoresUnidad_(data);
  if (ids.problemas.length) throw err_('VALIDATION', ids.problemas.join(' '));
  var imei = ids.imei;
  var productoTexto = String(data.producto_texto || '').trim();
  if (!productoTexto) throw err_('VALIDATION', 'Indique el producto.');
  var procedencia = norm_(data.procedencia);
  if (!procedencia) throw err_('VALIDATION', 'Indique la procedencia (nuevo, usado, semi o retoma).');
  var bateria = '';
  if (!vacio_(data.bateria_pct)) {
    bateria = num_(data.bateria_pct);
    if (bateria < 0 || bateria > 100) throw err_('VALIDATION', 'La batería debe estar entre 0 y 100 %.');
  }
  var traeCosto = !vacio_(data.costo_cop) && num_(data.costo_cop) !== 0;
  if (traeCosto && usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede registrar el costo.');
  var costo = traeCosto ? pesos_(data.costo_cop) : '';
  if (traeCosto && costo < 0) throw err_('VALIDATION', 'El costo no puede ser negativo.');
  var bodegaId = String(data.bodega_id || '').trim();
  if (!bodegaId) throw err_('VALIDATION', 'Indique la bodega de llegada.');

  return conLock_(function () {
    var b = buscar_('bodegas', 'id', bodegaId);
    if (!b || !(vacio_(b.activa) || bool_(b.activa))) throw err_('VALIDATION', 'La bodega ' + bodegaId + ' no existe o está eliminada.');
    if (tipoBodega_(b.tipo) === 'consignacion') {
      throw err_('VALIDATION', 'Los equipos se reciben en una bodega propia. La entrega en consignación llega en la fase 2.');
    }
    var choques = choquesIdentificadores_(ids, indiceIdentificadores_(), mapa_('bodegas'));
    if (choques.length) throw err_('CONFLICT', choques.join(' '));
    var proveedorId = String(data.proveedor_id || '').trim();
    if (proveedorId && !buscar_('terceros', 'id', proveedorId)) throw err_('VALIDATION', 'No existe el proveedor ' + proveedorId + '.');

    var p = productoParaTexto_(productoTexto, String(data.capacidad || '').trim(), String(data.color || '').trim(), usuario);
    var fecha = ahoraISO_();
    var eq = insertar_('equipos', {
      id: siguienteId_('EQ'), imei: imei, serie: ids.serie, imei2: ids.imei2, eid: ids.eid, upc: ids.upc, producto_id: p.id, procedencia: procedencia,
      bateria_pct: bateria, pedido_linea_id: '', proveedor_id: proveedorId, fecha_ingreso: fecha.substring(0, 10),
      bodega_id: bodegaId, estado: 'disponible', costo_usdt: '', costo_cop: costo, flete_asignado: '',
      reparaciones_cop: '', costo_total: costo, venta_linea_id: '', nota: String(data.nota || '').trim(), origen_migracion: ''
    });
    var mov = insertar_('movimientos_inventario', {
      id: siguienteId_('MI'), fecha: fecha, equipo_id: eq.id, tipo: 'ingreso', bodega_origen: '',
      bodega_destino: bodegaId, usuario: usuario.email, nota: ''
    });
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
    if (!bd || !(vacio_(bd.activa) || bool_(bd.activa))) throw err_('VALIDATION', 'La bodega ' + destino + ' no existe o está eliminada.');
    if (tipoBodega_(bd.tipo) === 'consignacion') {
      throw err_('VALIDATION', 'Para dejar un equipo en consignación use "Entregar en consignación" (fase 2).');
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
    if (!bd || !(vacio_(bd.activa) || bool_(bd.activa))) throw err_('VALIDATION', 'La bodega ' + destino + ' no existe o está eliminada.');
    if (tipoBodega_(bd.tipo) === 'consignacion') throw err_('VALIDATION', 'Para dejar equipos en consignación use "Entregar en consignación" (fase 2).');
    var problemas = [], equipos = [];
    imeis.forEach(function (imei) {
      var eq = equipoPorImei_(imei);
      if (!eq) { problemas.push(imei + ': no existe'); return; }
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
    avisarSiAsistente_(usuario, 'traslado', 'trasladó ' + equipos.length + ' equipos a ' + bd.nombre + ' (' + desde + ')', 'equipos', equipos[0].id);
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
    ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) { var v = normImei_(eq[k]); if (v && !m[v]) m[v] = eq; });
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
 * recibirLote {producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop?, proveedor_id?, nota?,
 *              unidades:[{imei?, imei2?, serie?, eid?, upc?, bateria_pct?, nota?}]}
 * Muchos equipos de la misma referencia; solo cambian los datos de cada caja. Todo o nada (máx. 100).
 */
function accionRecibirLote_(data, usuario) {
  data = data || {};
  var unidades = Array.isArray(data.unidades) ? data.unidades : [];
  if (!unidades.length) throw err_('VALIDATION', 'Agregue al menos un equipo al lote.');
  if (unidades.length > 100) throw err_('VALIDATION', 'Máximo 100 equipos por lote.');
  var productoTexto = String(data.producto_texto || '').trim();
  if (!productoTexto) throw err_('VALIDATION', 'Indique el producto (la referencia del lote).');
  var procedencia = norm_(data.procedencia);
  if (!procedencia) throw err_('VALIDATION', 'Indique la procedencia (nuevo, usado, semi o retoma).');
  function bateriaDe(v) {
    if (vacio_(v)) return '';
    var b = num_(v);
    if (b < 0 || b > 100) throw err_('VALIDATION', 'La batería debe estar entre 0 y 100 %.');
    return b;
  }
  var bateriaLote = bateriaDe(data.bateria_pct);
  var traeCosto = !vacio_(data.costo_cop) && num_(data.costo_cop) !== 0;
  if (traeCosto && usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede registrar el costo.');
  var costo = traeCosto ? pesos_(data.costo_cop) : '';
  if (traeCosto && costo < 0) throw err_('VALIDATION', 'El costo no puede ser negativo.');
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
    if (!b || !(vacio_(b.activa) || bool_(b.activa))) throw err_('VALIDATION', 'La bodega ' + bodegaId + ' no existe o está eliminada.');
    if (tipoBodega_(b.tipo) === 'consignacion') throw err_('VALIDATION', 'Los equipos se reciben en una bodega propia.');
    var proveedorId = String(data.proveedor_id || '').trim();
    if (proveedorId && !buscar_('terceros', 'id', proveedorId)) throw err_('VALIDATION', 'No existe el proveedor ' + proveedorId + '.');
    var indice = indiceIdentificadores_();
    var choques = [];
    lista.forEach(function (ids, i) {
      choquesIdentificadores_(ids, indice, bodegas).forEach(function (c) { choques.push('Equipo ' + (i + 1) + ': ' + c); });
    });
    if (choques.length) throw err_('CONFLICT', 'No se recibió nada. ' + choques.join(' · '));

    var p = productoParaTexto_(productoTexto, String(data.capacidad || '').trim(), String(data.color || '').trim(), usuario);
    var fecha = ahoraISO_();
    var notaLote = String(data.nota || '').trim();
    var idsEq = siguientesIds_('EQ', lista.length), idsMov = siguientesIds_('MI', lista.length);
    var equipos = lista.map(function (ids, i) {
      return {
        id: idsEq[i], imei: ids.imei, serie: ids.serie, imei2: ids.imei2, eid: ids.eid, upc: ids.upc, producto_id: p.id, procedencia: procedencia,
        bateria_pct: ids.bateria, pedido_linea_id: '', proveedor_id: proveedorId, fecha_ingreso: fecha.substring(0, 10),
        bodega_id: bodegaId, estado: 'disponible', costo_usdt: '', costo_cop: costo, flete_asignado: '',
        reparaciones_cop: '', costo_total: costo, venta_linea_id: '', nota: [notaLote, ids.nota].filter(function (x) { return x; }).join('; '), origen_migracion: ''
      };
    });
    insertarVarios_('equipos', equipos);
    insertarVarios_('movimientos_inventario', equipos.map(function (eq, i) {
      return { id: idsMov[i], fecha: fecha, equipo_id: eq.id, tipo: 'ingreso', bodega_origen: '', bodega_destino: bodegaId, usuario: usuario.email, nota: 'lote de ' + equipos.length };
    }));
    var nombre = nombreProducto_(p);
    registrarBitacora_(usuario.email, 'recibirLote', 'equipos', idsEq[0] + (idsEq.length > 1 ? ' a ' + idsEq[idsEq.length - 1] : ''), null,
      { producto_id: p.id, producto: nombre, bodega_id: bodegaId, cantidad: equipos.length, imeis: equipos.map(function (e) { return e.imei; }).join(','), costo_unitario: costo });
    avisarSiAsistente_(usuario, 'recepcion', 'recibió un lote de ' + equipos.length + ' ' + nombre + ' en ' + b.nombre, 'equipos', idsEq[0]);
    var productos = mapa_('productos');
    return { cantidad: equipos.length, producto: nombre, bodega: b.nombre, equipos: equipos.map(function (eq) { return formatoEquipo_(eq, productos, bodegas, usuario.rol); }) };
  });
}
