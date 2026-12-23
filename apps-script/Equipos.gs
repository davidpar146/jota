/**
 * JOTA - Ficha del equipo, servicio técnico, costos que faltan y productos.
 *
 * - El valor de un arreglo suma al costo del equipo (equipos.reparaciones_cop) y, si ya se vendió, cambia la ganancia de su factura.
 * - Un arreglo se paga de una vez (cuenta_id: sale de la caja), queda por pagar (cxp_id: cuenta por pagar "servicio técnico", sin equipos_ids
 *   porque Costos.gs lo sumaría otra vez como flete) o no mueve la caja (se pagó antes de esta app).
 * - Un arreglo sin valor está pendiente: lo registra el asistente, que nunca ve ni escribe valores, y lo completa el administrador.
 *   Vacío = falta el valor; cero = no costó nada.
 * - Dar de baja deja el costo como gasto "Pérdidas y siniestros" (origen 'baja', ref_id = equipo) sin salida de caja. Si después cambia el costo,
 *   cambia el gasto; si el equipo vuelve al inventario, el gasto se anula.
 */

function accionesEquipos_() {
  return {
    getEquipo: { fn: accionGetEquipo_, roles: AMBOS },
    editarEquipo: { fn: accionEditarEquipo_, roles: AMBOS },
    guardarCosto: { fn: accionGuardarCosto_, roles: SOLO_ADMIN },
    listarSinCosto: { fn: accionListarSinCosto_, roles: SOLO_ADMIN },
    cambiarEstadoEquipos: { fn: accionCambiarEstadoEquipos_, roles: AMBOS },
    guardarReparacion: { fn: accionGuardarReparacion_, roles: AMBOS },
    anularReparacion: { fn: accionAnularReparacion_, roles: SOLO_ADMIN },
    listarReparaciones: { fn: accionListarReparaciones_, roles: AMBOS },
    listarBajas: { fn: accionListarBajas_, roles: SOLO_ADMIN },
    listarProductos: { fn: accionListarProductos_, roles: AMBOS },
    guardarProducto: { fn: accionGuardarProducto_, roles: SOLO_ADMIN },
    unirProductos: { fn: accionUnirProductos_, roles: SOLO_ADMIN }
  };
}

var EQUIPOS_MAX = 300;
var EQUIPOS_HISTORIAL_MAX = 1000;
var EQUIPOS_CONCEPTO_CXP = 'servicio técnico';
var EQUIPOS_PROCEDENCIAS = ['nuevo', 'usado', 'semi', 'retoma'];

// ---------- Ayudas ----------

/** Equipo por {id} o {imei}, o error claro. */
function equiposExigir_(data) {
  data = data || {};
  if (vacio_(data.id) && vacio_(data.imei)) throw err_('VALIDATION', 'Indique el equipo o su IMEI.');
  var eq = vacio_(data.id) ? equipoPorImei_(data.imei) : buscar_('equipos', 'id', String(data.id).trim());
  if (!eq) throw err_('VALIDATION', vacio_(data.id) ? 'No hay un equipo con el IMEI o serial ' + normImei_(data.imei) + '.' : 'Ese equipo ya no existe. Actualice la pantalla.');
  return eq;
}

/** Equipos de una lista de ids, sin repetir. Dentro de conLock_(). */
function equiposDeLista_(ids) {
  var porId = mapa_('equipos'), vistos = {}, out = [];
  (Array.isArray(ids) ? ids : [ids]).forEach(function (x) {
    var id = vacio_(x) ? '' : String(x).trim();
    if (!id || vistos[id]) return;
    vistos[id] = true;
    if (!porId[id]) throw err_('VALIDATION', 'Uno de los equipos elegidos ya no existe. Actualice la pantalla e intente de nuevo.');
    out.push(porId[id]);
  });
  if (!out.length) throw err_('VALIDATION', 'Elija al menos un equipo.');
  if (out.length > EQUIPOS_MAX) throw err_('VALIDATION', 'Máximo ' + EQUIPOS_MAX + ' equipos a la vez.');
  return out;
}

/** 'IPHONE 17 256GB NEGRO (350000000000001)', para mensajes y avisos. */
function equiposTexto_(eq, productos) {
  return (nombreProducto_(productos[String(eq.producto_id)]) || 'Equipo') + ' (' + eq.imei + ')';
}

/** Uno: su nombre. Varios: '3 equipos: A, B y 1 más'. */
function equiposListaTexto_(equipos, productos) {
  var t = equipos.slice(0, 3).map(function (eq) { return equiposTexto_(eq, productos); });
  if (equipos.length === 1) return t[0];
  return equipos.length + ' equipos: ' + t.join(', ') + (equipos.length > 3 ? ' y ' + (equipos.length - 3) + ' más' : '');
}

/** '2026-12-05' → '5-dic-2026', como se ve en la app. */
function equiposFecha_(f) {
  var p = String(f || '').split('-');
  return p.length === 3 ? +p[2] + '-' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][p[1] - 1] + '-' + p[0] : '';
}

function equiposBodegaActiva_(b) { return !!b && (vacio_(b.activa) || bool_(b.activa)); }

/** ¿Puede guardar equipos propios? Activa y no de consignación. */
function equiposBodegaSirve_(b) { return equiposBodegaActiva_(b) && tipoBodega_(b.tipo) !== 'consignacion'; }

/** Bodega propia y activa, o error. */
function equiposBodegaPropia_(id) {
  var b = buscar_('bodegas', 'id', String(id).trim());
  if (!equiposBodegaActiva_(b)) throw err_('VALIDATION', 'Esa bodega no existe o está eliminada. Elija otra.');
  if (tipoBodega_(b.tipo) === 'consignacion') throw err_('VALIDATION', 'Elija una bodega propia. Para dejar equipos en consignación use Cartera › Consignación › Entregar.');
  return b;
}

/**
 * En lo de la carga inicial el producto no trae color: es de cada equipo (equipos.color; en lo que no se ha pasado a su columna sigue en la nota, "color NEGRA; sin caja").
 * → {propio (el color es del equipo, no del producto), color, nota (sin el color)}
 */
function equiposNota_(eq, producto) {
  var nota = String(eq.nota || ''), propio = !producto || vacio_(producto.color);
  if (propio && vacio_(eq.color)) nota = nota.replace(/(^|;)\s*color\s+[^;]+/i, '').replace(/^[;\s]+/, '');
  return { propio: propio, color: propio ? colorDe_(eq, null) : '', nota: nota.trim() };
}

/** Colores anotados en estos equipos que no son `color`: 'NEGRA (3), BLANCA (1)'. '' si no hay. NEGRA y NEGRO son el mismo. */
function equiposOtrosColores_(equipos, color) {
  var raiz = function (c) { return norm_(c).replace(/[ao]$/, ''); }, n = {};
  equipos.forEach(function (eq) { var c = colorDe_(eq, null).toUpperCase(); if (c && raiz(c) !== raiz(color)) n[c] = (n[c] || 0) + 1; });
  return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; }).slice(0, 6).map(function (c) { return c + ' (' + n[c] + ')'; }).join(', ');
}

/** Tercero que hace el arreglo ('' si no se indicó). */
function equiposTecnico_(id, usuario) { return vacio_(id) ? '' : tercerosFicha_(id, usuario, 'el servicio técnico').id; }

/** Último movimiento de un tipo por equipo: {equipo_id: fila}. Por orden de registro: una baja puede llevar una fecha anterior. */
function equiposUltimoMovimiento_(tipo, movs) {
  var m = {};
  (movs || filas_('movimientos_inventario')).forEach(function (x) {
    if (x.tipo !== tipo) return;
    var k = String(x.equipo_id);
    if (!m[k] || String(x.id) > String(m[k].id)) m[k] = x;
  });
  return m;
}

/**
 * Movimiento que empezó la estadía actual en servicio técnico de cada equipo: {equipo_id: fila}. Sin fila = está así desde la carga inicial.
 * Si vuelve el mismo día en que se marcó listo sigue siendo la misma estadía (se marcó por error o le faltaba algo): no empieza a contar de nuevo.
 */
function equiposEnvios_(movs) {
  var envio = {}, listo = {};
  movs.filter(function (m) { return m.tipo === 'reparacion' || m.tipo === 'listo'; })
    .sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)) || String(a.id).localeCompare(String(b.id)); })
    .forEach(function (m) {
      var k = String(m.equipo_id), dia = soloFecha_(m.fecha) || '';
      if (m.tipo === 'listo') { listo[k] = dia; return; }
      if (!dia || listo[k] !== dia) envio[k] = m;
      delete listo[k];
    });
  return envio;
}

// ---------- Ficha ----------

/** getEquipo {id} o {imei} */
function accionGetEquipo_(data, usuario) { return equiposDetalle_(equiposExigir_(data), usuario); }

/**
 * Todo lo de un equipo. Además de lo del contrato: equipo.proveedor_id, equipo.color_propio (el color es del equipo y no de su producto), servicio {desde, dias,
 * desde_antes (lleva ese tiempo o más), arreglo_id (lo que se le está haciendo)} si está en arreglo, baja {fecha, motivo, usuario} si se dio de baja.
 * Solo se leen las pestañas que hacen falta para ese equipo.
 */
function equiposDetalle_(eq, usuario) {
  var admin = usuario.rol === 'admin', id = String(eq.id), estado = estadoEquipo_(eq.estado);
  var productos = mapa_('productos'), bodegas = mapa_('bodegas'), terceros = mapa_('terceros');
  var nombreDe = function (t) { return terceros[String(t)] ? terceros[String(t)].nombre : ''; };
  var bodegaDe = function (b) { return bodegas[String(b)] ? bodegas[String(b)].nombre : ''; };

  var o = formatoEquipo_(eq, productos, bodegas, usuario.rol);
  o.proveedor_id = eq.proveedor_id || '';
  o.proveedor = nombreDe(eq.proveedor_id);
  var nota = equiposNota_(eq, productos[String(eq.producto_id)]);
  o.nota = nota.nota;
  o.color_propio = nota.propio;

  var movs = filas_('movimientos_inventario').filter(function (m) { return String(m.equipo_id) === id; })
    .sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)) || String(a.id).localeCompare(String(b.id)); });
  var reps = filas_('reparaciones').filter(function (r) { return String(r.equipo_id) === id; }).sort(porFecha_).reverse();
  var venta = equiposVentaDe_(eq, nombreDe), baja = null, lin = vacio_(eq.pedido_linea_id) ? null : buscar_('pedido_lineas', 'id', eq.pedido_linea_id);
  var ped = lin ? buscar_('pedidos', 'id', lin.pedido_id) : null;
  if (estado === 'baja') {
    var mb = equiposUltimoMovimiento_('baja', movs)[id];
    if (mb) baja = { fecha: soloFecha_(mb.fecha) || '', motivo: String(mb.nota || ''), usuario: nombreUsuario_(mb.usuario) };
  }

  // Lo vendido y lo dado de baja dejan de contar días ese día. Si no se sabe cuál fue (salió antes de esta app), no se cuentan.
  var dias = diasDesde_(eq.fecha_ingreso), salida = venta ? venta.fecha : baja ? baja.fecha : '';
  if (dias !== null && salida) dias = Math.max(dias - (diasDesde_(salida) || 0), 0);
  else if (!esActivo_(eq)) dias = null;

  var res = {
    equipo: o,
    movimientos: movs.map(function (m) {
      return { fecha: String(m.fecha || ''), tipo: String(m.tipo || ''), origen: bodegaDe(m.bodega_origen), destino: bodegaDe(m.bodega_destino), usuario: nombreUsuario_(m.usuario), nota: String(m.nota || '') };
    }),
    reparaciones: equiposFormatoReparaciones_(reps, admin),
    venta: venta,
    consignacion: estado === 'consignado' ? equiposConsignacionDe_(eq, nombreDe) : null,
    pedido: ped ? { id: ped.id, numero: vacio_(ped.numero) ? '' : String(ped.numero) } : null,
    dias: dias,
    servicio: null,
    baja: baja
  };
  if (estado === 'reparacion') {
    var s = equiposEnServicio_(equiposEnvios_(movs)[id], reps.filter(function (r) { return !bool_(r.anulada); }));
    res.servicio = { desde: s.desde, dias: s.dias, desde_antes: s.desde_antes, arreglo_id: s.ultima ? s.ultima.id : '' };
  }
  if (admin) res.costos = equiposCostos_(eq, productos[String(eq.producto_id)], dias);
  return res;
}

/** Factura viva del equipo, o null. */
function equiposVentaDe_(eq, nombreDe) {
  var l = vacio_(eq.venta_linea_id) ? null : buscar_('venta_lineas', 'id', eq.venta_linea_id);
  var v = l && !bool_(l.devuelta) ? buscar_('ventas', 'id', l.venta_id) : null;
  if (!v || norm_(v.estado) === 'anulada') return null;
  return { id: v.id, numero: vacio_(v.numero) ? '' : String(v.numero), fecha: soloFecha_(v.fecha) || '', cliente_id: v.cliente_id, cliente: nombreDe(v.cliente_id), precio_cop: pesos_(l.precio_cop) };
}

/** Consignación abierta del equipo, o null. */
function equiposConsignacionDe_(eq, nombreDe) {
  var c = null;
  filas_('consignaciones').forEach(function (x) {
    var e = norm_(x.estado).replace(/\s+/g, '_');
    if (String(x.equipo_id) === String(eq.id) && (!e || e === 'en_consignacion')) c = x;
  });
  if (!c) return null;
  return {
    id: c.id, lote: vacio_(c.lote) ? '' : String(c.lote), cliente_id: c.tercero_id, cliente: nombreDe(c.tercero_id), fecha_entrega: soloFecha_(c.fecha_entrega) || '',
    dias: diasDesde_(c.fecha_entrega), precio_pactado: pesos_(c.precio_pactado)
  };
}

/** Costos de la ficha (solo administrador). null = no se conoce. costo_dinero = lo que ha costado tener esa plata quieta en el equipo. */
function equiposCostos_(eq, producto, dias) {
  var total = costoConocido_(eq), p;
  try { p = precioPara_(eq, producto, null, null); } catch (e) { p = { costo_reposicion: costoReposicion_(eq), minimo: null }; } // un margen mal escrito en la hoja no deja sin ficha al equipo
  return {
    costo_usdt: num_(eq.costo_usdt) > 0 ? redondear_(eq.costo_usdt, 2) : null, costo_cop: num_(eq.costo_cop) > 0 ? pesos_(eq.costo_cop) : null,
    flete_asignado: pesos_(eq.flete_asignado), reparaciones_cop: pesos_(eq.reparaciones_cop), costo_total: total, costo_estimado: bool_(eq.costo_estimado),
    costo_reposicion: p.costo_reposicion, minimo: p.minimo, tasa: tasaVigente_().valor,
    costo_dinero: total === null || dias === null ? null : Math.round(total * parametroNum_('interes_mensual', 0.03) * dias / 30),
    ligado_a_pedido: !vacio_(eq.pedido_linea_id)
  };
}

/**
 * editarEquipo {id, producto_id?, procedencia?, bateria_pct?, serie?, imei?, imei2?, eid?, upc?, nota?, color? (si su producto no tiene), proveedor_id?, fecha_ingreso?}
 * Solo cambia lo que venga. IMEI, producto, proveedor y fecha: solo administrador.
 */
function accionEditarEquipo_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var eq = equiposExigir_({ id: data.id }), productos = mapa_('productos'), cambios = {}, textos = [];
    if (estadoEquipo_(eq.estado) === 'anulado') throw err_('VALIDATION', 'Ese equipo está anulado y no se puede cambiar.');
    var cambia = function (campo, nuevo, actual, etiqueta, de, a) {
      if (String(nuevo) === String(actual)) return;
      cambios[campo] = nuevo;
      textos.push(etiqueta + (de === undefined ? '' : ' ' + (de || '(vacío)') + ' → ' + (a || '(vacío)')));
    };
    // Los números de la caja se comparan sin espacios ni guiones. Los que no cambian no se vuelven a validar: los de la carga inicial pueden venir incompletos.
    var numeros = {};
    [['imei', 'IMEI'], ['serie', 'serial'], ['imei2', 'IMEI 2'], ['eid', 'EID'], ['upc', 'UPC']].forEach(function (c) {
      var actual = normImei_(eq[c[0]]), nuevo = data[c[0]] === undefined ? actual : normImei_(data[c[0]]);
      if (c[0] === 'imei' && data.imei !== undefined && !nuevo) nuevo = data.serie === undefined ? normImei_(eq.serie) : normImei_(data.serie); // sin IMEI (iPad wifi, Mac) manda el serial
      if (nuevo !== actual) numeros[c[0]] = nuevo;
      cambia(c[0], nuevo, actual, c[1], actual, nuevo);
    });
    if (numeros.serie && numeros.imei === undefined && normImei_(eq.imei) === normImei_(eq.serie)) { // el serial es su número principal
      numeros.imei = numeros.serie;
      cambia('imei', numeros.serie, normImei_(eq.imei), 'número principal');
    }
    if (Object.keys(numeros).length) equiposRevisarNumeros_(eq, numeros);

    if (data.producto_id !== undefined) {
      var p = productoVigente_(exigir_('productos', data.producto_id, 'el producto'));
      cambia('producto_id', p.id, eq.producto_id, 'producto', nombreProducto_(productos[String(eq.producto_id)]), nombreProducto_(p));
      if (cambios.producto_id !== undefined) productoEnUso_(p); // uno desactivado no se vería al vender
    }
    if (data.proveedor_id !== undefined) {
      var prov = vacio_(data.proveedor_id) ? null : tercerosFicha_(data.proveedor_id, usuario, 'el proveedor');
      var antesProv = vacio_(eq.proveedor_id) ? null : buscar_('terceros', 'id', eq.proveedor_id);
      cambia('proveedor_id', prov ? prov.id : '', eq.proveedor_id || '', 'proveedor', antesProv ? antesProv.nombre : '', prov ? prov.nombre : '');
      if (cambios.proveedor_id !== undefined && !vacio_(eq.pedido_linea_id)) throw err_('VALIDATION', 'El proveedor de este equipo sale de su pedido. Cámbielo en Compras › Pedidos.');
    }
    if (data.fecha_ingreso !== undefined) {
      var fa = soloFecha_(eq.fecha_ingreso) || '', f = fechaDato_(data.fecha_ingreso, 'de ingreso', { vacia: true });
      if (!f && fa) throw err_('VALIDATION', 'Escriba la fecha de ingreso.');
      cambia('fecha_ingreso', f, fa, 'fecha de ingreso', equiposFecha_(fa), equiposFecha_(f));
    }
    if (data.procedencia !== undefined) {
      var proc = norm_(data.procedencia), pa = norm_(eq.procedencia);
      if (proc !== pa && EQUIPOS_PROCEDENCIAS.indexOf(proc) === -1) throw err_('VALIDATION', 'La procedencia debe ser nuevo, usado, semi nuevo o retoma.');
      cambia('procedencia', proc, pa, 'procedencia', pa, proc);
    }
    if (data.bateria_pct !== undefined) {
      var bat = vacio_(data.bateria_pct) ? '' : Math.round(num_(data.bateria_pct));
      if (bat !== '' && (bat < 1 || bat > 100)) throw err_('VALIDATION', 'La batería debe estar entre 1 y 100 %.');
      cambia('bateria_pct', bat, vacio_(eq.bateria_pct) ? '' : num_(eq.bateria_pct), 'batería', vacio_(eq.bateria_pct) ? '' : String(eq.bateria_pct), String(bat));
    }
    if (data.nota !== undefined || data.color !== undefined) { // cambiar la nota no debe borrar el color que todavía esté en ella, ni al revés
      var hay = equiposNota_(eq, productos[String(eq.producto_id)]), color = hay.propio && data.color !== undefined ? textoDato_(data.color, 40).toUpperCase() : hay.color;
      var nota = data.nota !== undefined ? textoDato_(data.nota, 500) : textoDato_(hay.nota, 5000);
      if (color !== hay.color) productoSinValor_(color); // lo ve el asistente y sale en la lista de precios del cliente
      if (norm_(color) !== norm_(hay.color)) textos.push('color ' + (hay.color || '(vacío)') + ' → ' + (color || '(vacío)'));
      if (nota !== textoDato_(hay.nota, 5000)) textos.push('nota');
      if (hay.propio && color !== String(eq.color || '')) cambios.color = color;
      if (nota !== textoDato_(eq.nota, 5000)) cambios.nota = nota;
    }

    var soloAdmin = ['imei', 'producto_id', 'proveedor_id', 'fecha_ingreso'].filter(function (k) { return cambios[k] !== undefined; });
    if (soloAdmin.length && usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede cambiar el IMEI o número principal, el producto, el proveedor y la fecha de ingreso.');
    if (!textos.length) return equiposDetalle_(eq, usuario);
    if (cambios.imei !== undefined && !docsCodigo_(eq.imei) && docsCodigo_(cambios.imei)) { // entró sin IMEI y ya lo tiene: sobra el aviso que dejó la carga inicial
      var conAviso = String((cambios.nota === undefined ? eq.nota : cambios.nota) || ''), sinAviso = equiposSinAvisoImei_(conAviso);
      if (sinAviso !== conAviso) cambios.nota = sinAviso;
      filas_('consignaciones').forEach(function (c) {
        if (String(c.equipo_id) === String(eq.id) && equiposSinAvisoImei_(c.nota) !== String(c.nota || '')) actualizar_('consignaciones', c, { nota: equiposSinAvisoImei_(c.nota) });
      });
    }

    var antes = limpio_(eq), nombre = equiposTexto_(eq, productos), detalle = textoDato_(textos.join('; '), 300);
    actualizar_('equipos', eq, cambios);
    insertar_('movimientos_inventario', { id: siguienteId_('MI'), fecha: ahoraISO_(), equipo_id: eq.id, tipo: 'edicion', bodega_origen: '', bodega_destino: '', usuario: usuario.email, nota: detalle });
    registrarBitacora_(usuario.email, 'editarEquipo', 'equipos', eq.id, antes, limpio_(eq));
    avisarSiAsistente_(usuario, 'equipo', 'corrigió ' + nombre + ': ' + detalle, 'equipos', eq.id);
    return equiposDetalle_(eq, usuario);
  });
}

function equiposSinAvisoImei_(nota) { return String(nota || '').split(' · ').filter(function (x) { return norm_(x) !== 'falta escribir el imei'; }).join(' · '); }

/** Valida los números de la caja que cambian y que ningún otro equipo los tenga. */
function equiposRevisarNumeros_(eq, numeros) {
  var final = function (k) { return numeros[k] === undefined ? normImei_(eq[k]) : numeros[k]; };
  // identificadoresUnidad_ exige un IMEI: si el que hay no cambia, se le pasa uno neutro para no revisar datos viejos.
  var r = identificadoresUnidad_({ imei: numeros.imei === undefined ? 'SINCAMBIO' : numeros.imei, imei2: numeros.imei2, serie: numeros.serie, eid: numeros.eid, upc: numeros.upc });
  if (final('imei2') && final('imei2') === final('imei') && r.problemas.indexOf('El IMEI 2 es igual al IMEI 1.') === -1) r.problemas.push('El IMEI 2 es igual al IMEI 1.');
  if (r.problemas.length) throw err_('VALIDATION', r.problemas.join(' '));
  var indice = indiceIdentificadores_(), buscados = {};
  Object.keys(indice).forEach(function (k) { if (indice[k] === eq) delete indice[k]; });
  ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) { buscados[k] = numeros[k] || ''; });
  var choques = choquesIdentificadores_(buscados, indice, mapa_('bodegas'));
  if (choques.length) throw err_('CONFLICT', choques.join(' '));
}

// ---------- Costos que faltan ----------

/**
 * listarSinCosto {} → equipos a los que nunca se les cargó el costo de compra (también los ya vendidos: sin costo no se sabe la ganancia de su factura).
 * No salen los de un pedido: su costo se calcula solo. → [{…formatoEquipo_, dias, reparaciones_cop, venta_numero, venta_fecha, venta_cliente}]
 */
function accionListarSinCosto_(data, usuario) {
  var productos = mapa_('productos'), bodegas = mapa_('bodegas'), faltan = filas_('equipos').filter(equiposSinCosto_);
  var vendidos = faltan.some(function (eq) { return !vacio_(eq.venta_linea_id); }), terceros = vendidos ? mapa_('terceros') : {}, lineas = vendidos ? mapa_('venta_lineas') : {}, ventas = vendidos ? mapa_('ventas') : {};
  return faltan.map(function (eq) {
    var o = formatoEquipo_(eq, productos, bodegas, usuario.rol), l = lineas[String(eq.venta_linea_id)], v = l ? ventas[String(l.venta_id)] : null;
    o.dias = diasDesde_(eq.fecha_ingreso);
    o.reparaciones_cop = pesos_(eq.reparaciones_cop);
    o.venta_numero = v && !vacio_(v.numero) ? String(v.numero) : '';
    o.venta_fecha = v ? soloFecha_(v.fecha) || '' : '';
    o.venta_cliente = v && terceros[String(v.cliente_id)] ? terceros[String(v.cliente_id)].nombre : '';
    return o;
  }).sort(function (a, b) { return a.categoria.localeCompare(b.categoria) || a.producto.localeCompare(b.producto) || a.imei.localeCompare(b.imei); });
}

function equiposSinCosto_(eq) { return estadoEquipo_(eq.estado) !== 'anulado' && vacio_(eq.pedido_linea_id) && costoConocido_(eq) === null; }

/**
 * guardarCosto {ids, costo_cop? | costo_usdt?+tasa?, flete_cop? (por equipo), confirmar_costo?}, o varios de una vez con {lotes:[{ids, costo_cop?…}]}.
 * → {guardados, vendidos (cuántos ya estaban vendidos: cambió la ganancia de su factura), omitidos:[{id, imei, producto, motivo}]}. Todo o nada.
 */
function accionGuardarCosto_(data, usuario) {
  data = data || {};
  var lotes = Array.isArray(data.lotes) ? data.lotes : [data];
  if (!lotes.length) throw err_('VALIDATION', 'Escriba al menos un costo.');
  return conLock_(function () {
    var productos = mapa_('productos'), vistos = {}, tareas = [], omitidos = [], conCosto = 0, ctx = null;
    lotes.forEach(function (d) {
      d = d || {};
      var usdt = !vacio_(d.costo_usdt), pesos = !usdt && !vacio_(d.costo_cop), flete = vacio_(d.flete_cop) ? null : montoDato_(d.flete_cop, 'el flete', { cero: true });
      if (!usdt && !pesos && flete === null) throw err_('VALIDATION', 'Escriba el costo en pesos o en USDT.');
      var u = usdt ? montoDato_(d.costo_usdt, 'el costo en USDT', { decimales: 2 }) : '', cop = usdt ? Math.round(u * tasaDato_(d.tasa)) : pesos ? montoDato_(d.costo_cop, 'el costo') : null;
      equiposDeLista_(d.ids).forEach(function (eq) {
        if (vistos[eq.id]) throw err_('VALIDATION', equiposTexto_(eq, productos) + ' está dos veces en la lista de costos.');
        vistos[eq.id] = true;
        var omitir = function (motivo) { omitidos.push({ id: eq.id, imei: String(eq.imei), producto: nombreProducto_(productos[String(eq.producto_id)]), motivo: motivo }); };
        if (estadoEquipo_(eq.estado) === 'anulado') return omitir('está anulado');
        if (!vacio_(eq.pedido_linea_id)) return omitir('su costo sale del pedido: cámbielo en Compras › Pedidos');
        // Un flete repartido desde Compras se vuelve a calcular solo: no se pisa, y mientras falte pagarlo en USDT el costo sigue siendo estimado
        var repartido = costoCalculado_(eq, ctx = ctx || contextoCostos_()), cambio = {};
        if (cop !== null) {
          if (costoConocido_(eq) !== null && (pesos_(eq.costo_cop) !== cop || num_(eq.costo_usdt) !== num_(u))) conCosto++;
          cambio = { costo_usdt: u, costo_cop: cop, costo_estimado: !!repartido && repartido.estimado };
        }
        if (flete !== null) {
          if (!repartido) cambio.flete_asignado = flete || '';
          else if (cop === null) return omitir('su flete sale de Compras › Flete');
          else if (pesos_(eq.flete_asignado) !== flete) omitir('se guardó el costo, pero su flete sale de Compras › Flete');
        }
        tareas.push({ eq: eq, cambio: cambio });
      });
    });
    if (conCosto && !bool_(data.confirmar_costo)) {
      pedirConfirmacion_('confirmar_costo', (conCosto === 1 ? 'Un equipo ya tenía costo.' : conCosto + ' equipos ya tenían costo.') + ' ¿Cambiarlo por el nuevo?');
    }
    var antes = [], despues = [], tocados = [], foto = function (eq) { return { id: eq.id, costo_usdt: eq.costo_usdt, costo_cop: eq.costo_cop, flete_asignado: eq.flete_asignado, costo_total: eq.costo_total }; };
    tareas.forEach(function (t) {
      antes.push(foto(t.eq));
      actualizar_('equipos', t.eq, t.cambio);
      actualizar_('equipos', t.eq, { costo_total: costoTotalDe_(t.eq) });
      despues.push(foto(t.eq));
      tocados.push(t.eq);
    });
    if (tocados.length) {
      propagarCosto_(tocados);
      registrarBitacora_(usuario.email, 'guardarCosto', 'equipos', tocados.length === 1 ? tocados[0].id : tocados.length + ' equipos', { equipos: antes }, { equipos: despues });
    }
    return { guardados: tocados.length, vendidos: tocados.filter(function (eq) { return !vacio_(eq.venta_linea_id); }).length, omitidos: omitidos };
  });
}

// ---------- Estado: servicio técnico, disponible y baja ----------

/**
 * cambiarEstadoEquipos {ids, estado:'disponible'|'reparacion'|'baja'|'anulado', bodega_id? (vacía = se quedan donde están), motivo?, proveedor_id?, fecha?, deshacer?}
 * Todos o ninguno. Al enviar a servicio técnico, `motivo` es lo que se les va a hacer: queda como arreglo pendiente de cada equipo, con quien los tiene
 * y desde qué `fecha`. En una baja, `fecha` es el día de la pérdida. Con `deshacer`, los que se marcaron listos por error vuelven a la bodega donde estaban.
 * → {cambiados, sin_cambio (ya estaban así), sin_costo (bajas sin costo conocido: su pérdida no suma hasta que se cargue)}
 */
function accionCambiarEstadoEquipos_(data, usuario) {
  data = data || {};
  var estado = norm_(data.estado), motivo = textoDato_(data.motivo, 200);
  if (['disponible', 'reparacion', 'baja', 'anulado'].indexOf(estado) === -1) throw err_('VALIDATION', 'Indique si los equipos quedan disponibles, en servicio técnico, dados de baja o eliminados.');
  if (estado === 'baja' && usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede dar de baja un equipo.');
  if (estado === 'anulado') return equiposAnular_(data.ids, motivo, usuario);
  if (estado === 'baja' && !motivo) throw err_('VALIDATION', 'Escriba por qué se da de baja (robo, daño, pérdida…).');
  return conLock_(function () {
    var equipos = equiposDeLista_(data.ids), tecnico = estado === 'reparacion' ? equiposTecnico_(data.proveedor_id, usuario) : '', fecha = fechaDato_(data.fecha);
    var r = equiposCambiarEstado_(equipos, estado, { bodega_id: data.bodega_id, motivo: motivo, fecha: fecha, deshacer: bool_(data.deshacer), tecnico: tecnico }, usuario);
    if (!r.cambiados.length) throw err_('VALIDATION', equipos.length === 1 ? 'Ese equipo ya está ' + equiposEstadoTexto_(estado) + '.' : 'Esos equipos ya están así: ' + equiposEstadoTexto_(estado) + '.');
    if (estado === 'reparacion' && (motivo || tecnico)) {
      var ids = siguientesIds_('RE', r.cambiados.length), ahora = ahoraISO_();
      insertarVarios_('reparaciones', r.cambiados.map(function (eq, i) {
        return { id: ids[i], equipo_id: eq.id, fecha: fecha, descripcion: motivo || 'Revisión', valor_cop: '', proveedor_id: tecnico, cuenta_id: '', usuario: usuario.email, anulada: false, creado: ahora, cxp_id: '' };
      }));
    }
    return { cambiados: r.cambiados.length, sin_cambio: equipos.length - r.cambiados.length, sin_costo: r.sin_costo };
  });
}

/**
 * Equipos que se registraron por error (estado 'anulado', solo administrador): salen del inventario como si nunca hubieran llegado, sin pérdida ni gasto,
 * vuelven a faltar en su pedido y su IMEI se puede registrar otra vez. Lo que ya tiene arreglos o costos repartidos se anula primero en su sitio.
 */
function equiposAnular_(lista, motivo, usuario) {
  if (usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede eliminar un equipo del inventario.');
  if (!motivo) throw err_('VALIDATION', 'Escriba qué pasó (IMEI equivocado, registrado dos veces…).');
  return conLock_(function () {
    var equipos = equiposDeLista_(lista), productos = mapa_('productos'), lineas = mapa_('pedido_lineas'), tiene = {}, pedidos = {}, problemas = [];
    filas_('cuentas_por_pagar').forEach(function (c) { if (!anulado_(c)) listaIds_(c.equipos_ids).forEach(function (id) { tiene[id] = 'tiene un flete u otro costo registrado. Anúlelo primero en Compras › Flete y costos'; }); });
    filas_('reparaciones').forEach(function (r) { if (!bool_(r.anulada)) tiene[r.equipo_id] = 'tiene arreglos registrados. Anúlelos primero en su ficha'; });
    equipos.forEach(function (eq) {
      var e = estadoEquipo_(eq.estado), l = vacio_(eq.pedido_linea_id) ? null : lineas[eq.pedido_linea_id];
      var mal = e === 'baja' ? 'está dado de baja. Primero vuelva a ponerlo disponible' : e !== 'disponible' && e !== 'reparacion' ? 'está ' + equiposEstadoTexto_(e) : tiene[eq.id];
      if (mal) problemas.push(equiposTexto_(eq, productos) + ': ' + mal);
      if (l) (pedidos[l.pedido_id] = pedidos[l.pedido_id] || []).push(eq.id);
    });
    if (problemas.length) throw err_('VALIDATION', 'No se eliminó nada. Revise: ' + problemas.slice(0, 10).join(' · ') + (problemas.length > 10 ? ' · y ' + (problemas.length - 10) + ' más' : ''));
    var antes = equipos.map(function (eq) { return { id: eq.id, imei: String(eq.imei), estado: eq.estado, bodega_id: eq.bodega_id, costo_total: eq.costo_total }; });
    Object.keys(pedidos).forEach(function (id) { accionDesvincularEquipos_({ equipos_ids: pedidos[id] }, usuario); });
    var ahora = ahoraISO_(), ids = siguientesIds_('MI', equipos.length);
    insertarVarios_('movimientos_inventario', equipos.map(function (eq, i) {
      return { id: ids[i], fecha: ahora, equipo_id: eq.id, tipo: 'anulado', bodega_origen: eq.bodega_id, bodega_destino: '', usuario: usuario.email, nota: motivo };
    }));
    equipos.forEach(function (eq) { actualizar_('equipos', eq, { estado: 'anulado' }); });
    registrarBitacora_(usuario.email, 'anularEquipos', 'equipos', equipos.length === 1 ? equipos[0].id : equipos.map(function (e) { return e.id; }).join(','), null, { motivo: motivo, equipos: antes });
    return { cambiados: equipos.length, sin_cambio: 0, sin_costo: 0 };
  });
}

function equiposEstadoTexto_(e) {
  return { disponible: 'disponible', reparacion: 'en servicio técnico', baja: 'dado de baja', consignado: 'en consignación', vendido: 'vendido', anulado: 'anulado' }[e] || e;
}

/**
 * Cambia el estado de equipos ya leídos, con su movimiento, bitácora, aviso y gasto de pérdida. Los que ya estaban así se dejan igual.
 * Si alguno no se puede cambiar no cambia ninguno. opts: {bodega_id, motivo, tecnico (id, para el aviso), fecha (solo la baja), deshacer, sinAviso} → {cambiados:[filas], sin_costo}
 */
function equiposCambiarEstado_(equipos, estado, opts, usuario) {
  var productos = mapa_('productos'), bodegas = mapa_('bodegas'), destino = vacio_(opts.bodega_id) || estado === 'baja' ? null : equiposBodegaPropia_(opts.bodega_id);
  var problemas = [], lista = [], hoy = hoyISO_(), dia = estado === 'baja' && opts.fecha ? opts.fecha : hoy;
  var listos = opts.deshacer && estado === 'reparacion' ? equiposUltimoMovimiento_('listo') : {};
  equipos.forEach(function (eq) {
    var e = estadoEquipo_(eq.estado), no = function (t) { problemas.push(equiposTexto_(eq, productos) + ': ' + t); };
    if (e === estado) return;
    if (e === 'consignado') return no('está en consignación. Recíbalo primero en Cartera › Consignación');
    if (e === 'vendido') return no('ya se vendió');
    if (e === 'baja' && usuario.rol !== 'admin') return no('está dado de baja; solo el administrador puede devolverlo al inventario');
    if (e === 'baja' && estado !== 'disponible') return no('está dado de baja. Primero vuelva a ponerlo disponible');
    if (e !== 'disponible' && e !== 'reparacion' && e !== 'baja') return no('está ' + equiposEstadoTexto_(e));
    if (estado === 'baja' && dia < (soloFecha_(eq.fecha_ingreso) || '')) return no('ingresó el ' + equiposFecha_(soloFecha_(eq.fecha_ingreso)) + ', después de la fecha que escribió');
    var listo = listos[String(eq.id)], vuelve = listo ? bodegas[String(listo.bodega_origen)] : null;
    var b = destino || (equiposBodegaSirve_(vuelve) ? vuelve : bodegas[String(eq.bodega_id)]);
    if (estado !== 'baja' && !equiposBodegaSirve_(b)) return no('indique en qué bodega queda');
    lista.push({ eq: eq, antes: e, bodega: estado === 'baja' ? eq.bodega_id : b.id });
  });
  if (problemas.length) throw err_('VALIDATION', 'No se cambió nada. Revise: ' + problemas.slice(0, 10).join(' · ') + (problemas.length > 10 ? ' · y ' + (problemas.length - 10) + ' más' : ''));
  if (!lista.length) return { cambiados: [], sin_costo: 0 };

  var ahora = ahoraISO_(), ids = siguientesIds_('MI', lista.length), antes = [], sinCosto = 0;
  insertarVarios_('movimientos_inventario', lista.map(function (x, i) {
    var tipo = estado !== 'disponible' ? estado : x.antes === 'baja' ? 'reingreso' : 'listo';
    return { id: ids[i], fecha: dia === hoy ? ahora : dia, equipo_id: x.eq.id, tipo: tipo, bodega_origen: x.eq.bodega_id, bodega_destino: estado === 'baja' ? '' : x.bodega, usuario: usuario.email, nota: opts.motivo || '' };
  }));
  lista.forEach(function (x) {
    antes.push({ id: x.eq.id, imei: String(x.eq.imei), estado: x.antes, bodega_id: x.eq.bodega_id });
    actualizar_('equipos', x.eq, { estado: estado, bodega_id: x.bodega });
  });
  if (estado === 'baja') {
    var cat = categoriaSistema_('baja');
    lista.forEach(function (x) { if (!equiposGastoDeBaja_(x.eq, cat, productos, dia, opts.motivo, usuario)) sinCosto++; });
  } else {
    var vuelven = {};
    lista.forEach(function (x) { if (x.antes === 'baja') vuelven[x.eq.id] = true; });
    if (Object.keys(vuelven).length) filas_('gastos').forEach(function (g) { if (g.origen === 'baja' && vuelven[g.ref_id] && !bool_(g.anulado)) anularGasto_(g); });
  }
  var cambiados = lista.map(function (x) { return x.eq; }), bodegaTxt = destino ? ' en ' + destino.nombre : '';
  registrarBitacora_(usuario.email, 'cambiarEstadoEquipos', 'equipos', cambiados.length === 1 ? cambiados[0].id : cambiados.map(function (e) { return e.id; }).join(','),
    { equipos: antes }, { estado: estado, fecha: dia, bodega_id: destino ? destino.id : '', motivo: opts.motivo || '', cantidad: cambiados.length });
  if (!opts.sinAviso) {
    avisarSiAsistente_(usuario, 'servicio', (estado === 'reparacion' ? 'envió a servicio técnico ' : 'puso disponible' + (cambiados.length > 1 ? 's' : '') + bodegaTxt + ' ') +
      equiposListaTexto_(cambiados, productos) + (opts.motivo ? '. ' + opts.motivo : '') + (opts.tecnico ? '. ' + (cambiados.length === 1 ? 'Lo' : 'Los') + ' tiene ' + buscar_('terceros', 'id', opts.tecnico).nombre : ''), 'equipos', cambiados[0].id);
  }
  return { cambiados: cambiados, sin_costo: sinCosto };
}

/** Gasto por la pérdida de un equipo dado de baja, sin salida de caja. null si no se conoce su costo (se crea cuando se cargue). */
function equiposGastoDeBaja_(eq, categoria, productos, fecha, motivo, usuario) {
  var costo = costoConocido_(eq);
  if (costo === null) return null;
  return registrarGasto_({ fecha: fecha, descripcion: textoDato_('Baja de ' + equiposTexto_(eq, productos) + (motivo ? ': ' + motivo : ''), 300), categoria: categoria, monto: costo, origen: 'baja', ref_id: eq.id }, usuario);
}

/**
 * La llama propagarCosto_ cada vez que cambia el costo de unos equipos: el gasto de los dados de baja debe seguir siendo su costo.
 * Solo crea el gasto que falte si la baja se hizo en la app (los que ya venían de baja en la carga inicial no son una pérdida de ahora).
 */
function equiposCostoDeBaja_(equipos) {
  var bajas = equipos.filter(function (eq) { return estadoEquipo_(eq.estado) === 'baja'; });
  if (!bajas.length) return;
  var gastoDe = {}, movs = equiposUltimoMovimiento_('baja');
  filas_('gastos').forEach(function (g) { if (g.origen === 'baja' && !bool_(g.anulado)) gastoDe[g.ref_id] = g; });
  bajas.forEach(function (eq) {
    var costo = costoConocido_(eq), g = gastoDe[eq.id], m = movs[String(eq.id)];
    if (g && costo === null) anularGasto_(g); // ya no se sabe cuánto costó (salió de su pedido): se vuelve a crear cuando se sepa
    else if (g) { if (pesos_(g.valor) !== costo) actualizar_('gastos', g, { valor: costo, monto_moneda: costo }); }
    else if (costo !== null && m) equiposGastoDeBaja_(eq, categoriaSistema_('baja'), mapa_('productos'), soloFecha_(m.fecha) || hoyISO_(), m.nota, { email: m.usuario });
  });
}

/** listarBajas {} (administrador) → [{…formatoEquipo_, baja_fecha, baja_motivo}], la más reciente primero. costo_total = lo que se perdió (null si falta el costo). */
function accionListarBajas_(data, usuario) {
  var productos = mapa_('productos'), bodegas = mapa_('bodegas'), bajas = filas_('equipos').filter(function (eq) { return estadoEquipo_(eq.estado) === 'baja'; });
  var movs = bajas.length ? equiposUltimoMovimiento_('baja') : {};
  return bajas.map(function (eq) {
    var o = formatoEquipo_(eq, productos, bodegas, usuario.rol), m = movs[String(eq.id)];
    o.baja_fecha = m ? soloFecha_(m.fecha) || '' : ''; // vacía: ya estaba de baja en la carga inicial
    o.baja_motivo = m ? String(m.nota || '') : '';
    return o;
  }).sort(function (a, b) { return b.baja_fecha.localeCompare(a.baja_fecha) || a.producto.localeCompare(b.producto) || a.imei.localeCompare(b.imei); });
}

// ---------- Arreglos ----------

/**
 * Cómo está pagado cada arreglo. Solo lee las cuentas por pagar si alguno tiene.
 * → fn(reparacion) = {modo: 'cuenta'|'por_pagar'|'ninguno', cuenta_id, cxp (fila viva o null), pagado, pendiente}
 */
function equiposPagos_(reps) {
  var hay = reps.some(function (r) { return !vacio_(r.cxp_id); });
  var cxps = hay ? mapa_('cuentas_por_pagar') : {}, ctx = { tasa: 0, pagosDe: hay ? grupos_('pagos_proveedor', 'cxp_id') : {} };
  return function (r) {
    var c = vacio_(r.cxp_id) ? null : cxps[String(r.cxp_id)];
    if (c && !anulado_(c)) { var x = calcularCxp_(c, ctx); return { modo: 'por_pagar', cuenta_id: '', cxp: c, pagado: x.pagado, pendiente: x.pendiente }; }
    return { modo: vacio_(r.cuenta_id) ? 'ninguno' : 'cuenta', cuenta_id: r.cuenta_id || '', cxp: null, pagado: 0, pendiente: 0 };
  };
}

/**
 * Arreglos como los ve la app. Para el administrador: valor_cop (null = falta), falta_valor, cuenta_id, cuenta, cxp_id (su cuenta por pagar), pendiente_cop y
 * pago: 'falta_valor' | 'no_costo' | 'pagado' | 'por_pagar' | 'parcial' | 'sin_caja' (no movió la caja) | '' (anulado: trae anulada_motivo).
 * Para el asistente: editable (puede corregirlo mientras el administrador no le haya puesto valor).
 */
function equiposFormatoReparaciones_(reps, admin) {
  if (!reps.length) return [];
  var terceros = mapa_('terceros'), cuentas = admin ? mapa_('cuentas') : {}, pagoDe = admin ? equiposPagos_(reps) : null;
  return reps.map(function (r) {
    var t = terceros[String(r.proveedor_id)], anulada = bool_(r.anulada), valor = vacio_(r.valor_cop) ? null : pesos_(r.valor_cop);
    var o = { id: r.id, fecha: soloFecha_(r.fecha) || '', descripcion: String(r.descripcion || ''), proveedor_id: r.proveedor_id || '', proveedor: t ? t.nombre : '', usuario: nombreUsuario_(r.usuario), anulada: anulada };
    if (!admin) { o.editable = !anulada && valor === null; return o; }
    if (anulada) o.anulada_motivo = String(r.anulada_motivo || '');
    var p = anulada ? { cuenta_id: '', cxp: null, pendiente: 0 } : pagoDe(r), c = cuentas[String(p.cuenta_id)]; // uno anulado ya no tiene pago
    o.valor_cop = valor;
    o.falta_valor = !anulada && valor === null;
    o.cuenta_id = p.cuenta_id;
    o.cuenta = c ? c.nombre : '';
    o.pendiente_cop = p.pendiente;
    o.cxp_id = p.cxp ? String(p.cxp.id) : '';
    o.pago = anulada ? '' : valor === null ? 'falta_valor' : valor === 0 ? 'no_costo' : p.modo === 'cuenta' ? 'pagado' : p.modo === 'ninguno' ? 'sin_caja' : p.pendiente <= 0 ? 'pagado' : p.pagado > 0 ? 'parcial' : 'por_pagar';
    return o;
  });
}

/**
 * Desde cuándo está en servicio técnico y qué se le está haciendo. `envio` = movimiento con el que empezó esta estadía (los de la carga inicial no tienen);
 * `reps` = sus arreglos vivos. Un arreglo de una estadía anterior no cuenta.
 * → {desde ('' si no se sabe), dias, desde_antes (es de la carga inicial: lleva por lo menos desde que se anotó el primer arreglo), ultima}
 */
function equiposEnServicio_(envio, reps) {
  var dia = envio ? soloFecha_(envio.fecha) || '' : '', desde = dia, ultima = null;
  reps.slice().sort(porFecha_).forEach(function (r) {
    if (dia && (soloFecha_(r.creado) || soloFecha_(r.fecha) || '') < dia) return;
    ultima = r;
    var f = soloFecha_(r.fecha);
    if (f && (!desde || f < desde)) desde = f; // se anotó hoy, pero lo tienen desde antes
  });
  return { desde: desde, dias: diasDesde_(desde), desde_antes: !dia && !!desde, ultima: ultima };
}

/**
 * guardarReparacion {id?, equipo_id, fecha?, descripcion, proveedor_id?, valor_cop? (vacío = falta; 0 = no costó), cuenta_id?, fecha_pago?, tasa?, por_pagar?,
 *   estado? ('disponible' si ya quedó listo, 'reparacion' si sigue en arreglo; sin estado no cambia), bodega_id?, confirmar_conciliado?} → lo de getEquipo.
 * Al corregir (con id) solo cambia lo que venga.
 */
function accionGuardarReparacion_(data, usuario) {
  data = data || {};
  var admin = usuario.rol === 'admin', estado = norm_(data.estado);
  if (estado && estado !== 'disponible' && estado !== 'reparacion') throw err_('VALIDATION', 'Indique si el equipo sigue en servicio técnico o ya está listo.');
  return conLock_(function () {
    var r = vacio_(data.id) ? null : exigir_('reparaciones', data.id, 'el arreglo');
    if (r && bool_(r.anulada)) throw err_('VALIDATION', 'Ese arreglo está anulado. Registre uno nuevo.');
    if (r && !vacio_(data.equipo_id) && String(data.equipo_id) !== String(r.equipo_id)) throw err_('VALIDATION', 'Ese arreglo es de otro equipo. Actualice la pantalla.');
    if (r && !admin && !vacio_(r.valor_cop)) throw err_('FORBIDDEN', 'El administrador ya revisó este arreglo. Pídale a él la corrección.');
    var eq = equiposExigir_({ id: r ? r.equipo_id : data.equipo_id }), productos = mapa_('productos'), est = estadoEquipo_(eq.estado);
    if (est === 'anulado' || (est === 'baja' && !admin)) throw err_('VALIDATION', 'Ese equipo está ' + equiposEstadoTexto_(est) + ': no se le pueden registrar arreglos.');

    var n = {
      descripcion: r && data.descripcion === undefined ? String(r.descripcion || '') : textoDato_(data.descripcion, 300),
      fecha: r && vacio_(data.fecha) ? soloFecha_(r.fecha) || hoyISO_() : fechaDato_(data.fecha, 'del arreglo'),
      proveedor_id: r && data.proveedor_id === undefined ? r.proveedor_id || '' : equiposTecnico_(data.proveedor_id, usuario),
      valor_cop: r ? r.valor_cop : ''
    };
    if (!n.descripcion) throw err_('VALIDATION', 'Escriba qué se le hizo al equipo.');
    var previo = r ? equiposPagos_([r])(r) : { modo: 'ninguno', cuenta_id: '', cxp: null, pagado: 0 }, valorPrevio = r ? pesos_(r.valor_cop) : 0, pago = { modo: previo.modo, cuenta_id: previo.cuenta_id };
    if (admin) { // lo que mande el asistente sobre valores se ignora
      if (data.valor_cop !== undefined) n.valor_cop = vacio_(data.valor_cop) ? '' : montoDato_(data.valor_cop, 'cuánto costó el arreglo', { cero: true });
      var pide = bool_(data.por_pagar) ? 'por_pagar' : !vacio_(data.cuenta_id) ? 'cuenta' : data.por_pagar !== undefined || data.cuenta_id !== undefined ? 'ninguno' : '';
      if (pide === 'por_pagar' && !vacio_(data.cuenta_id)) throw err_('VALIDATION', 'Elija una sola opción: ya se pagó o queda por pagar.');
      if (pide) pago = { modo: pide, cuenta_id: pide === 'cuenta' ? exigir_('cuentas', data.cuenta_id, 'el medio de pago').id : '' }; // si está inactiva solo importa cuando haya que sacar plata de ella
      if (!(num_(n.valor_cop) > 0)) {
        if (pide === 'cuenta' || pide === 'por_pagar') throw err_('VALIDATION', 'Escriba cuánto costó el arreglo para registrar el pago.');
        pago = { modo: 'ninguno', cuenta_id: '' };
      }
      if (pago.modo === 'por_pagar' && !n.proveedor_id) throw err_('VALIDATION', 'Elija a quién se le debe el arreglo.');
    }

    var antes = r ? limpio_(r) : null;
    if (!r) r = insertar_('reparaciones', { id: siguienteId_('RE'), equipo_id: eq.id, usuario: usuario.email, anulada: false, creado: ahoraISO_() });
    var fila = { fecha: n.fecha, descripcion: n.descripcion, proveedor_id: n.proveedor_id, valor_cop: n.valor_cop, cuenta_id: pago.cuenta_id, cxp_id: previo.cxp ? previo.cxp.id : '' };
    if (admin) fila.cxp_id = equiposPagarArreglo_(r, antes, n, previo, pago, equiposTexto_(eq, productos), data, usuario);
    actualizar_('reparaciones', r, fila);
    equiposSumarArreglo_(eq, pesos_(n.valor_cop) - valorPrevio);
    registrarBitacora_(usuario.email, antes ? 'editarReparacion' : 'guardarReparacion', 'reparaciones', r.id, antes, limpio_(r));
    if (estado) equiposCambiarEstado_([eq], estado, { bodega_id: data.bodega_id, motivo: textoDato_(n.descripcion, 200), sinAviso: true }, usuario);
    var volvio = est === 'reparacion' && estado === 'disponible'; // terminar el arreglo no es corregirlo, aunque ya estuviera anotado
    var taller = vacio_(n.proveedor_id) ? null : buscar_('terceros', 'id', n.proveedor_id);
    avisarSiAsistente_(usuario, 'servicio', (volvio ? 'puso disponible en ' + buscar_('bodegas', 'id', eq.bodega_id).nombre + ' ' : antes ? 'corrigió el arreglo de ' : 'registró un arreglo de ') + equiposTexto_(eq, productos) + ': ' + n.descripcion + '. ' +
      (estadoEquipo_(eq.estado) === 'reparacion' ? (est === 'reparacion' ? 'Sigue' : 'Quedó') + ' en servicio técnico' + (taller ? ' con ' + taller.nombre : '') + '. ' : estado === 'disponible' && !volvio ? 'Ya está disponible. ' : '') + 'Falta el valor.', 'equipos', eq.id);
    return equiposDetalle_(eq, usuario);
  });
}

/**
 * Deja la caja y la cuenta por pagar de un arreglo como dice `pago`. No toca lo que no cambió. Devuelve el cxp_id que queda ('' si no hay).
 * antes = fila anterior (null si es nuevo); n = datos nuevos; previo = lo que devolvió equiposPagos_.
 */
function equiposPagarArreglo_(r, antes, n, previo, pago, nombre, data, usuario) {
  var valor = pesos_(n.valor_cop), nota = textoDato_('Arreglo de ' + nombre + ': ' + n.descripcion, 300);
  if (previo.modo === 'cuenta' || pago.modo === 'cuenta') {
    var mov = null, c = pago.modo === 'cuenta' ? buscar_('cuentas', 'id', pago.cuenta_id) : null, usdt = !!c && monedaCuenta_(c) === 'USDT';
    if (antes) filas_('movimientos_caja').forEach(function (m) { if (m.ref_tipo === 'reparaciones' && String(m.ref_id) === String(r.id) && !bool_(m.anulado)) mov = m; });
    var misma = !!mov && !!c && String(mov.cuenta_id) === String(c.id);
    var tasa = !usdt ? '' : tasaDato_(!vacio_(data.tasa) ? data.tasa : misma ? mov.tasa : '');
    // La plata sale el día que se paga, no el del arreglo (si no, no cuadra con el banco). Al corregir queda la fecha que ya tenía, salvo que manden otra.
    var fecha = !vacio_(data.fecha_pago) ? fechaDato_(data.fecha_pago, 'del pago') : mov ? soloFecha_(mov.fecha) : n.fecha;
    if (misma && pesos_(antes.valor_cop) === valor && soloFecha_(mov.fecha) === fecha && num_(mov.tasa) === num_(tasa)) {
      if (String(mov.nota) !== nota) actualizar_('movimientos_caja', mov, { nota: nota }); // solo se corrigió lo que se le hizo
    } else {
      if (mov) {
        if (cajaConciliada_('reparaciones', r.id) && !bool_(data.confirmar_conciliado)) pedirConfirmacion_('confirmar_conciliado', 'El pago de este arreglo ya está conciliado con el banco. ¿Cambiarlo de todas formas?');
        anularCaja_('reparaciones', r.id);
      }
      if (c) registrarCaja_({ fecha: fecha, cuenta_id: c.id, tipo: 'reparacion', monto: -(usdt ? redondear_(valor / tasa, 2) : valor), tasa: tasa, monto_cop: valor, ref_tipo: 'reparaciones', ref_id: r.id, nota: nota }, usuario);
    }
  }
  if (pago.modo !== 'por_pagar') {
    if (previo.cxp) {
      if (previo.pagado > 0) throw err_('VALIDATION', 'De este arreglo ya se pagaron ' + formatoPesos_(previo.pagado) + ' en Compras › Por pagar. Anule primero esos pagos.');
      actualizar_('cuentas_por_pagar', previo.cxp, { estado: 'anulada', saldo: 0 });
    }
    return '';
  }
  if (previo.cxp && previo.pagado > valor && pesos_(antes.valor_cop) !== valor) throw err_('VALIDATION', 'De este arreglo ya se pagaron ' + formatoPesos_(previo.pagado) + ': el valor no puede ser menor.');
  if (previo.cxp && previo.pagado > 0 && String(previo.cxp.proveedor_id) !== String(n.proveedor_id)) throw err_('VALIDATION', 'Ya hay pagos a ese servicio técnico. Anúlelos primero en Compras › Por pagar para cambiar a quién se le debe.');
  var pendiente = Math.max(valor - previo.pagado, 0);
  var deuda = { fecha: n.fecha, proveedor_id: n.proveedor_id, valor_cop: valor, valor: valor, saldo: pendiente, nota: nota, estado: pendiente <= 0 ? 'pagada' : previo.pagado > 0 ? 'parcial' : 'pendiente' };
  if (previo.cxp) return actualizar_('cuentas_por_pagar', previo.cxp, deuda).id;
  deuda.id = siguienteId_('CP');
  deuda.concepto = EQUIPOS_CONCEPTO_CXP;
  deuda.moneda = 'COP';
  deuda.usuario = usuario.email;
  deuda.creado = ahoraISO_();
  return insertar_('cuentas_por_pagar', deuda).id;
}

/** Suma (o resta) al costo del equipo lo que cambió un arreglo y lo lleva a su factura. Va por diferencia: respeta lo que ya traía de la carga inicial. */
function equiposSumarArreglo_(eq, diferencia) {
  if (!diferencia) return;
  actualizar_('equipos', eq, { reparaciones_cop: Math.max(pesos_(eq.reparaciones_cop) + diferencia, 0) || '' });
  actualizar_('equipos', eq, { costo_total: costoTotalDe_(eq) });
  propagarCosto_([eq]);
}

/** anularReparacion {id, motivo, confirmar_conciliado?} → lo de getEquipo. Devuelve la plata a la caja (o quita la deuda) y baja el costo del equipo. */
function accionAnularReparacion_(data, usuario) {
  data = data || {};
  var motivo = textoDato_(data.motivo, 200);
  if (!motivo) throw err_('VALIDATION', 'Escriba por qué se anula el arreglo.');
  return conLock_(function () {
    var r = exigir_('reparaciones', data.id, 'el arreglo');
    if (bool_(r.anulada)) throw err_('VALIDATION', 'Ese arreglo ya está anulado.');
    var eq = equiposExigir_({ id: r.equipo_id }), antes = limpio_(r), previo = equiposPagos_([r])(r);
    equiposPagarArreglo_(r, antes, { valor_cop: '', fecha: soloFecha_(r.fecha) || '', descripcion: r.descripcion, proveedor_id: r.proveedor_id }, previo, { modo: 'ninguno', cuenta_id: '' }, '', data, usuario);
    actualizar_('reparaciones', r, { anulada: true, anulada_motivo: motivo });
    equiposSumarArreglo_(eq, -pesos_(r.valor_cop));
    registrarBitacora_(usuario.email, 'anularReparacion', 'reparaciones', r.id, antes, limpio_(r));
    return equiposDetalle_(eq, usuario);
  });
}

/**
 * listarReparaciones {desde?, hasta?, texto?} → {en_servicio, reparaciones (más nueva primero, sin anuladas), hay_mas}.
 * desde, hasta y texto filtran solo el historial; en_servicio siempre trae todos los que están en arreglo.
 */
function accionListarReparaciones_(data, usuario) {
  data = data || {};
  var admin = usuario.rol === 'admin', texto = norm_(data.texto);
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  var productos = mapa_('productos'), bodegas = mapa_('bodegas'), equipos = filas_('equipos'), porEquipo = {}, porId = {};
  equipos.forEach(function (eq) { porId[String(eq.id)] = eq; });
  var vivas = filas_('reparaciones').filter(function (r) { return !bool_(r.anulada); }), formato = {};
  vivas.forEach(function (r) { (porEquipo[String(r.equipo_id)] = porEquipo[String(r.equipo_id)] || []).push(r); });
  equiposFormatoReparaciones_(vivas, admin).forEach(function (o) { formato[o.id] = o; });

  var enArreglo = equipos.filter(function (eq) { return estadoEquipo_(eq.estado) === 'reparacion'; }), envios = enArreglo.length ? equiposEnvios_(filas_('movimientos_inventario')) : {};
  var enServicio = enArreglo.map(function (eq) {
    var o = formatoEquipo_(eq, productos, bodegas, usuario.rol), s = equiposEnServicio_(envios[String(eq.id)], porEquipo[String(eq.id)] || []);
    o.dias_en_servicio = s.dias; // null: está así desde la carga inicial
    o.desde_servicio = s.desde;
    o.desde_antes = s.desde_antes;
    o.nota = equiposNota_(eq, productos[String(eq.producto_id)]).nota;
    o.ultima = s.ultima ? formato[s.ultima.id] : null;
    return o;
  }).sort(function (a, b) { return (b.dias_en_servicio === null ? -1 : b.dias_en_servicio) - (a.dias_en_servicio === null ? -1 : a.dias_en_servicio) || a.producto.localeCompare(b.producto) || a.imei.localeCompare(b.imei); });

  var historial = vivas.sort(porFecha_).reverse().map(function (r) {
    var o = formato[r.id], eq = porId[String(r.equipo_id)], p = eq ? productos[String(eq.producto_id)] : null;
    o.equipo_id = r.equipo_id;
    o.imei = eq ? String(eq.imei) : '';
    o.producto = eq ? nombreProducto_(p) || String(eq.producto_id || '') : '';
    o.color = eq ? colorDe_(eq, p) : '';
    o.estado_equipo = eq ? estadoEquipo_(eq.estado) : '';
    o.bodega_id = eq ? eq.bodega_id : '';
    return o;
  }).filter(function (o) {
    if ((desde && o.fecha < desde) || (hasta && o.fecha > hasta)) return false;
    return !texto || norm_([o.producto, o.color, o.imei, o.descripcion, o.proveedor].join(' ')).indexOf(texto) !== -1;
  });
  return { en_servicio: enServicio, reparaciones: historial.slice(0, EQUIPOS_HISTORIAL_MAX), hay_mas: historial.length > EQUIPOS_HISTORIAL_MAX };
}

// ---------- Productos ----------

function equiposProductoActivo_(p) { return vacio_(p.activo) || bool_(p.activo); }

/** Cuántos equipos tiene cada producto: {producto_id: {equipos (todos los que ha tenido), unidades (en inventario), disponibles, sin_costo}}. */
function equiposPorProducto_() {
  var m = {};
  filas_('equipos').forEach(function (eq) {
    if (estadoEquipo_(eq.estado) === 'anulado') return;
    var k = String(eq.producto_id), n = m[k] = m[k] || { equipos: 0, unidades: 0, disponibles: 0, sin_costo: 0 };
    n.equipos++;
    if (esActivo_(eq)) n.unidades++;
    if (estadoEquipo_(eq.estado) === 'disponible') n.disponibles++;
    if (equiposSinCosto_(eq)) n.sin_costo++;
  });
  return m;
}

function equiposFormatoProducto_(p, n, admin) {
  n = n || { equipos: 0, unidades: 0, disponibles: 0, sin_costo: 0 };
  var o = {
    id: p.id, categoria: categoriaProducto_(p), modelo: String(p.modelo || ''), capacidad: String(p.capacidad || ''), color: String(p.color || ''), producto: nombreProducto_(p),
    activo: equiposProductoActivo_(p), disponibles: n.disponibles, unidades: n.unidades
  };
  if (admin) { o.precio_lista = num_(p.precio_lista) > 0 ? pesos_(p.precio_lista) : null; o.equipos = n.equipos; o.sin_costo = n.sin_costo; o.unido_a = p.unido_a || ''; }
  return o;
}

/** listarProductos {incluir_inactivos?} */
function accionListarProductos_(data, usuario) {
  var todos = !!data && bool_(data.incluir_inactivos), n = equiposPorProducto_(), admin = usuario.rol === 'admin';
  return filas_('productos').filter(function (p) { return todos || equiposProductoActivo_(p); })
    .map(function (p) { return equiposFormatoProducto_(p, n[String(p.id)], admin); })
    .sort(function (a, b) { return a.categoria.localeCompare(b.categoria) || a.modelo.localeCompare(b.modelo) || a.capacidad.localeCompare(b.capacidad) || a.color.localeCompare(b.color); });
}

/**
 * guardarProducto {id?, categoria, modelo, capacidad, color, activo?, confirmar_color?} → producto. Al editar solo cambia lo que venga. Repetido → CONFLICT.
 * Los repetidos solo se revisan si cambia el nombre o vuelve a estar activo: uno que ya venía repetido se puede desactivar o cambiar de categoría.
 */
function accionGuardarProducto_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var p = vacio_(data.id) ? null : exigir_('productos', data.id, 'el producto');
    if (p && !vacio_(p.unido_a)) throw err_('VALIDATION', nombreProducto_(p) + ' se unió con otro producto y ya no se usa.');
    var dato = function (k, max) { return p && data[k] === undefined ? String(p[k] || '') : textoDato_(data[k], max).toUpperCase(); };
    var modelo = dato('modelo', 80), capacidad = dato('capacidad', 20), color = dato('color', 40);
    if (!modelo) throw err_('VALIDATION', 'Escriba el modelo (por ejemplo, IPHONE 17 PRO MAX).');
    var categoria = p && data.categoria === undefined ? String(p.categoria || '') : textoDato_(data.categoria, 40);
    if (!categoria || norm_(categoria) === 'sin categoria') categoria = categoriaDe_(modelo);
    if (!p || norm_(categoria) !== norm_(p.categoria)) productoSinValor_(categoria, 'categoria');
    var activo = data.activo === undefined ? !p || equiposProductoActivo_(p) : bool_(data.activo), clave = claveProducto_(modelo, capacidad, color);
    var otroNombre = !p || clave !== claveProducto_(p.modelo, p.capacidad, p.color), revisar = otroNombre || (activo && !equiposProductoActivo_(p));
    if (otroNombre) productoSinValor_([modelo, capacidad, color].join(' ').trim());
    filas_('productos').forEach(function (q) {
      if (norm_(q.categoria) === norm_(categoria) && q.categoria) categoria = String(q.categoria); // se respeta como ya está escrita: 'iPhone', no 'IPHONE'
      if (!revisar || (p && String(q.id) === String(p.id)) || claveProducto_(q.modelo, q.capacidad, q.color) !== clave) return;
      var queda = productoVigente_(q);
      if (p && String(queda.id) === String(p.id)) return; // el otro ya se había unido con este: puede tomar su nombre
      if (queda !== q) throw err_('CONFLICT', nombreProducto_(q) + ' ya se unió con ' + nombreProducto_(queda) + '. Use ese producto.');
      throw err_('CONFLICT', 'Ya existe ' + nombreProducto_(q) + (!equiposProductoActivo_(q) ? ', pero está desactivado. Búsquelo en los desactivados y actívelo.' : p && otroNombre ? '. Si son el mismo, en vez de cambiarle el nombre toque "Unir con otro".' : '. Use ese producto.'));
    });
    if (p && color && vacio_(p.color) && !bool_(data.confirmar_color)) { // en lo de la carga inicial el color está en cada equipo, no en el producto
      var otros = equiposOtrosColores_(filas_('equipos').filter(function (e) { return String(e.producto_id) === String(p.id) && estadoEquipo_(e.estado) !== 'anulado'; }), color);
      if (otros) pedirConfirmacion_('confirmar_color', 'Cada equipo de ' + nombreProducto_(p) + ' tiene anotado su color, y hay de otros: ' + otros + '.\nSi le pone ' + color + ' al producto, todos van a salir como ' + color + '. El color de uno solo se cambia en su ficha.\n¿Ponerlo?');
    }
    if (p && !activo && equiposProductoActivo_(p)) equiposRevisarDesactivar_(p);

    var n = { categoria: categoria, modelo: modelo, capacidad: capacidad, color: color, sku_texto: [modelo, capacidad, color].filter(function (x) { return x; }).join(' '), activo: activo };
    if (!p) {
      n.id = siguienteId_('PR');
      p = insertar_('productos', n);
      registrarBitacora_(usuario.email, 'crearProducto', 'productos', p.id, null, p);
    } else {
      var antes = limpio_(p);
      actualizar_('productos', p, n);
      registrarBitacora_(usuario.email, 'editarProducto', 'productos', p.id, antes, p);
    }
    return equiposFormatoProducto_(p, equiposPorProducto_()[String(p.id)], true);
  });
}

/** Un producto con equipos en inventario o por llegar no se puede desactivar: quedarían escondidos al vender o recibir. */
function equiposRevisarDesactivar_(p) {
  var n = (equiposPorProducto_()[String(p.id)] || {}).unidades || 0, pedidos = mapa_('pedidos');
  if (n) throw err_('VALIDATION', 'Todavía hay ' + n + (n === 1 ? ' equipo' : ' equipos') + ' de ' + nombreProducto_(p) + ' en inventario. Si está repetido, únalo con el correcto.');
  var porLlegar = filas_('pedido_lineas').some(function (l) {
    var ped = pedidos[String(l.pedido_id)];
    return String(l.producto_id) === String(p.id) && !bool_(l.anulada) && num_(l.recibidos) < num_(l.cantidad) && ped && !anulado_(ped) && norm_(ped.estado) !== 'cerrado';
  });
  if (porLlegar) throw err_('VALIDATION', nombreProducto_(p) + ' está en un pedido que aún no llega completo.');
}

/**
 * unirProductos {id (el que queda), repetidos:[ids], confirmar_unir?} → producto. La confirmación dice cuántos equipos pasan y qué precio de lista y qué color quedan.
 * Pasa los equipos y las líneas de pedido al que queda, completa sus precios vacíos y desactiva los repetidos (unido_a = el que queda, para que
 * si alguien vuelve a escribir el nombre viejo al recibir, el equipo entre en el correcto).
 */
function accionUnirProductos_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var p = exigir_('productos', data.id, 'el producto que queda'), productos = mapa_('productos'), van = {}, reps = [];
    if (!equiposProductoActivo_(p) || !vacio_(p.unido_a)) throw err_('VALIDATION', nombreProducto_(p) + ' está desactivado. Elija como correcto uno activo.');
    (Array.isArray(data.repetidos) ? data.repetidos : []).forEach(function (x) {
      var id = vacio_(x) ? '' : String(x).trim(), r = productos[id];
      if (!id || id === String(p.id) || van[id]) return;
      if (!r) throw err_('VALIDATION', 'Uno de los productos elegidos ya no existe. Actualice la pantalla.');
      if (!vacio_(r.unido_a)) throw err_('VALIDATION', nombreProducto_(r) + ' ya se había unido con otro producto.');
      van[id] = r;
      reps.push(r);
    });
    if (!reps.length) throw err_('VALIDATION', 'Elija al menos un producto repetido para unir.');
    var equipos = filas_('equipos').filter(function (e) { return van[String(e.producto_id)]; }), lineas = filas_('pedido_lineas').filter(function (l) { return van[String(l.producto_id)]; });
    var enInventario = equipos.filter(esActivo_).length, completa = {};
    ['precio_lista', 'precio_base_A', 'precio_base_B', 'precio_base_C', 'precio_minimo'].forEach(function (k) {
      reps.forEach(function (r) { if (!(num_(p[k]) > 0) && completa[k] === undefined && num_(r[k]) > 0) completa[k] = num_(r[k]); });
    });
    if (!bool_(data.confirmar_unir)) {
      var precio = completa.precio_lista || pesos_(p.precio_lista), cambiaPrecio = !!completa.precio_lista || reps.some(function (r) { return num_(r.precio_lista) > 0 && pesos_(r.precio_lista) !== precio; });
      var otros = vacio_(p.color) ? '' : equiposOtrosColores_(equipos.filter(function (e) { return vacio_(van[String(e.producto_id)].color); }), p.color);
      var otraCap = reps.some(function (r) { return !vacio_(r.capacidad) && !vacio_(p.capacidad) && claveProducto_(r.capacidad, '', '') !== claveProducto_(p.capacidad, '', ''); }); // no se puede deshacer
      pedirConfirmacion_('confirmar_unir', 'Queda ' + nombreProducto_(p) + '.\n' + (reps.length === 1 ? 'Desaparece ' : 'Desaparecen ') + reps.map(function (r) { return nombreProducto_(r); }).join(', ') + '.\n' +
        (equipos.length ? (equipos.length === 1 ? 'Pasa 1 equipo' : 'Pasan ' + equipos.length + ' equipos') + ' (' + enInventario + ' en inventario). Sus facturas mostrarán el nombre que queda.' : 'No hay equipos para pasar.') +
        (otraCap ? '\nOjo: no tienen la misma capacidad.' : '') + (cambiaPrecio ? '\nEl precio de lista fijo queda en ' + formatoPesos_(precio) + '.' : '') + (otros ? '\nOjo: van a salir como ' + p.color + ' unos que tienen anotado otro color: ' + otros + '.' : '') + '\n¿Unirlos?');
    }
    var antes = reps.map(function (r) { return { id: r.id, producto: nombreProducto_(r), equipos: equipos.filter(function (e) { return String(e.producto_id) === String(r.id); }).map(function (e) { return e.id; }).join(',') }; });
    if (Object.keys(completa).length) actualizar_('productos', p, completa);
    equipos.forEach(function (e) { actualizar_('equipos', e, { producto_id: p.id }); });
    lineas.forEach(function (l) { actualizar_('pedido_lineas', l, { producto_id: p.id }); });
    filas_('productos').forEach(function (q) {
      if (van[String(q.id)]) actualizar_('productos', q, { activo: false, unido_a: p.id });
      else if (!vacio_(q.unido_a) && van[String(q.unido_a)]) actualizar_('productos', q, { unido_a: p.id }); // los que ya se habían unido con uno de estos
    });
    registrarBitacora_(usuario.email, 'unirProductos', 'productos', p.id, { repetidos: antes }, { queda: nombreProducto_(p), equipos: equipos.length, lineas_de_pedido: lineas.length });
    return equiposFormatoProducto_(p, equiposPorProducto_()[String(p.id)], true);
  });
}
