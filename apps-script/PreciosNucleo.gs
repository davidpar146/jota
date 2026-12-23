/**
 * JOTA - Núcleo de precios: margen por cliente o por factura (en % sobre el costo o en pesos por equipo),
 * protección de la ganancia y redondeo.
 *
 * - Costo de referencia = el mayor entre el costo real y lo que costaría reponerlo hoy (costo_usdt × tasa de hoy + flete + reparaciones).
 *   Así una subida del dólar no se come la ganancia.
 * - Precio sugerido = costo de referencia + margen, redondeado hacia arriba a redondeo_precio ($10.000).
 * - Mínimo protegido = costo de referencia + ganancia mínima (proteccion_tipo/valor).
 */

/** Margen enviado por la app: {tipo:'pct'|'cop', valor} o null si viene vacío. `nombre`: cómo decirle en el mensaje ('el margen de …'). */
function margenDato_(tipo, valor, nombre) {
  if (vacio_(tipo) || vacio_(valor)) return null;
  var t = norm_(tipo) === 'cop' ? 'cop' : norm_(tipo) === 'pct' ? 'pct' : '';
  if (!t) throw err_('VALIDATION', 'El margen debe ser en porcentaje o en pesos.');
  // num_ da 0 cuando no entiende lo escrito ("cinco", "5.5.5", una fecha): tomarlo como margen 0 sería vender al costo sin avisar
  if (!/^\s*[$-]*\s*[\d.,]*\d[\d.,]*\s*$/.test(String(valor)) || (num_(valor) === 0 && /[1-9]/.test(String(valor)))) throw err_('VALIDATION', 'Escriba ' + (nombre || 'el margen') + ' solo con números.');
  var v = redondear_(valor, t === 'pct' ? 2 : 0);
  if (t === 'pct' && (v < -50 || v > 300)) throw err_('VALIDATION', 'Revise el margen: ' + v + ' % no parece correcto.');
  if (t === 'cop' && Math.abs(v) > 100000000) throw err_('VALIDATION', 'Revise el margen en pesos: es demasiado grande.');
  return { tipo: t, valor: v };
}

/**
 * Margen (o ganancia mínima) que está escrito en la hoja. Si alguien lo dañó allá, no se inventa otro precio: se dice dónde corregirlo,
 * sin mostrar el valor, porque este mensaje también le llega al asistente.
 */
function margenGuardado_(tipo, valor, quien) {
  try { return margenDato_(tipo, valor); } catch (e) {
    throw err_('VALIDATION', 'No se puede calcular el precio' + (quien ? ' para ' + quien : '') + ': hay un dato de los precios mal escrito en la hoja. El administrador lo corrige en Ventas › Márgenes.');
  }
}

/** Regla guardada en los parámetros `clave`_tipo y `clave`_valor: margen_general, lista_margen o proteccion. */
function margenParametro_(clave, defecto) {
  var p = parametros_(), v = p[clave + '_valor'];
  return margenGuardado_(vacio_(p[clave + '_tipo']) ? 'pct' : p[clave + '_tipo'], vacio_(v) ? defecto : v);
}

/** Margen de los socios: parámetro margen_socio, que viene de antes y en fracción (0,03 = 3 %). null si no está o no se entiende: usan el general, nunca el costo pelado. */
function margenSocio_() {
  var v = parametros_().margen_socio;
  try { return margenDato_('pct', num_(v) * 100 || v); } catch (e) { return null; }
}

/** Margen que le toca a un cliente: el suyo; si es socio, el de socio; si no, el general. {tipo, valor, origen} */
function margenDe_(tercero) {
  if (tercero) {
    var propio = margenGuardado_(tercero.margen_tipo, tercero.margen_valor, tercero.nombre);
    if (propio) { propio.origen = 'cliente'; return propio; }
    var socio = norm_(tercero.nivel_precio) === 'socio' ? margenSocio_() : null;
    if (socio) { socio.origen = 'socio'; return socio; }
  }
  var g = margenParametro_('margen_general', 5);
  g.origen = 'general';
  return g;
}

function sumarMargen_(costo, m) { return m.tipo === 'cop' ? costo + m.valor : costo * (1 + m.valor / 100); }

/** A cuánto se redondean los precios (1 = sin redondear). */
function redondeoPrecio_() { return Math.max(parametroNum_('redondeo_precio', 10000), 1); }

function redondearPrecio_(v) {
  var paso = redondeoPrecio_();
  return Math.ceil((v - 0.5) / paso) * paso;
}

/** Costo + margen, redondeado. null si da cero o menos: un margen negativo más grande que el costo no es un precio. */
function precioConMargen_(costo, m) {
  var p = redondearPrecio_(sumarMargen_(costo, m));
  return p > 0 ? p : null;
}

/** Costo de volver a comprar este equipo con la tasa de hoy, o null si no se sabe su costo en USDT. */
function costoReposicion_(eq) {
  if (!(num_(eq.costo_usdt) > 0)) return null;
  return Math.round(num_(eq.costo_usdt) * tasaVigente_().valor) + pesos_(eq.flete_asignado) + pesos_(eq.reparaciones_cop);
}

/**
 * Precio de un equipo para un cliente.
 * @return {{costo, costo_reposicion, costo_ref, margen_tipo, margen_valor, margen_origen, sugerido, minimo, origen}}
 *   costo/costo_ref/minimo = null si no se conoce el costo; en ese caso sugerido sale de la lista (origen 'lista') o es null ('sin_dato').
 *   También es null ('sin_dato') si el margen es tan negativo que el precio daría cero o menos.
 */
function precioPara_(eq, producto, tercero, margen) {
  var m = margen || margenDe_(tercero);
  var real = costoConocido_(eq), repo = real === null ? null : costoReposicion_(eq);
  var ref = real === null ? null : Math.max(real, repo || 0);
  var r = { costo: real, costo_reposicion: repo, costo_ref: ref, margen_tipo: m.tipo, margen_valor: m.valor, margen_origen: m.origen || 'factura', sugerido: null, minimo: null, origen: 'calculado' };
  if (ref !== null) {
    r.sugerido = precioConMargen_(ref, m);
    if (r.sugerido === null) r.origen = 'sin_dato';
    r.minimo = Math.round(sumarMargen_(ref, margenParametro_('proteccion', 0)));
    return r;
  }
  var lista = producto ? precioLista_(producto, tercero) : 0;
  r.origen = lista ? 'lista' : 'sin_dato';
  r.sugerido = lista || null;
  return r;
}

/** Precio fijado a mano para el producto; si no hay, el que venía en la carga inicial según el nivel del cliente. */
function precioLista_(producto, tercero) {
  if (num_(producto.precio_lista) > 0) return pesos_(producto.precio_lista);
  var n = tercero ? String(tercero.nivel_precio).trim().toUpperCase() : 'B';
  return pesos_(producto['precio_base_' + (n === 'A' || n === 'C' ? n : 'B')]);
}

/**
 * Lista de precios de lo que hay para vender, una fila por producto, procedencia (nuevo, usado…) y color.
 * opts: {cliente_id? (usa su margen; si no, el margen de la lista general), categoria?, incluir_reparacion?}
 * → {fecha, tasa, cliente_id, cliente, margen_tipo, margen_valor, productos:[{producto_id, producto, categoria, modelo, capacidad, color, procedencia, unidades, precio (null si no hay de dónde),
 *    origen_precio 'fijo' (escrito a mano) | 'calculado' | 'lista' (precio base de la carga inicial) | 'sin_dato', precio_lista (el fijo o null), costo_promedio, costo_ref, minimo, utilidad, utilidad_pct}]}
 * El precio sale del equipo más costoso de ese producto y procedencia: así ninguna unidad se vende perdiendo. Los datos de costo los quita el filtro al asistente.
 * En lo de la carga inicial el color no está en el producto sino en cada equipo (colorDe_): salen varias filas del mismo producto, todas con el mismo precio.
 */
function listaDePrecios_(opts, usuario) {
  opts = opts || {};
  var t = vacio_(opts.cliente_id) ? null : tercerosFicha_(opts.cliente_id, usuario, 'el cliente');
  var m = t ? margenDe_(t) : margenParametro_('lista_margen', 5);
  var productos = mapa_('productos'), grupos = {}, orden = [], cat = norm_(opts.categoria);
  filas_('equipos').forEach(function (eq) {
    var e = estadoEquipo_(eq.estado);
    if (e !== 'disponible' && !(opts.incluir_reparacion && e === 'reparacion')) return;
    var p = productos[String(eq.producto_id)];
    if (cat && norm_(categoriaProducto_(p)) !== cat) return;
    var proc = norm_(eq.procedencia), k = eq.producto_id + '|' + proc, color = colorDe_(eq, p);
    if (!grupos[k]) { grupos[k] = { p: p, proc: proc, id: eq.producto_id, equipos: [], colores: [] }; orden.push(k); }
    grupos[k].equipos.push(eq);
    if ((!p || vacio_(p.color)) && color.split(/\s+/).length > 3) color = ''; // esta lista la ve el cliente: una nota que habla del color no es un color
    var c = grupos[k].colores.filter(function (x) { return norm_(x.color) === norm_(color); })[0];
    if (c) c.unidades++; else grupos[k].colores.push({ color: color, unidades: 1 });
  });
  var filas = [];
  orden.forEach(function (k) {
    var g = grupos[k], suma = 0, con = 0, fijo = g.p ? pesos_(g.p.precio_lista) : 0;
    var todos = g.equipos.map(function (eq) { return precioPara_(eq, g.p, t, m); }), mejor = precioMasCostoso_(todos);
    todos.forEach(function (r) { if (r.costo !== null) { suma += r.costo; con++; } });
    var precio = fijo && !t ? fijo : mejor.sugerido, ref = mejor.costo_ref;
    g.colores.forEach(function (c) {
      filas.push({
        producto_id: g.id, producto: nombreProducto_(g.p) || String(g.id || ''), categoria: categoriaProducto_(g.p), modelo: g.p ? String(g.p.modelo || '') : '', capacidad: g.p ? String(g.p.capacidad || '') : '',
        color: c.color, procedencia: g.proc, unidades: c.unidades, precio: precio, origen_precio: fijo && !t ? 'fijo' : mejor.origen, precio_lista: fijo || null,
        costo_promedio: con ? Math.round(suma / con) : null, costo_ref: ref, minimo: mejor.minimo, utilidad: ref === null || precio === null ? null : precio - ref,
        utilidad_pct: ref && precio !== null ? redondear_((precio - ref) / ref * 100, 2) : null
      });
    });
  });
  filas.sort(function (a, b) { return a.categoria.localeCompare(b.categoria) || a.modelo.localeCompare(b.modelo) || a.capacidad.localeCompare(b.capacidad) || (a.color ? 0 : 1) - (b.color ? 0 : 1) || a.color.localeCompare(b.color); });
  return { fecha: ahoraISO_(), tasa: tasaVigente_().valor, cliente_id: t ? t.id : '', cliente: t ? t.nombre : '', margen_tipo: m.tipo, margen_valor: m.valor, productos: filas };
}

/** De varios equipos iguales, lo que dio precioPara_ para el más costoso: ese es el precio de la lista, para que ninguno se venda perdiendo. */
function precioMasCostoso_(precios) { return precios.reduce(function (m, r) { return !m || (r.costo_ref || 0) > (m.costo_ref || 0) ? r : m; }, null); }

/**
 * Con qué precio sale cada equipo en la lista de ese cliente (sin cliente, en la general): el del más costoso de los iguales que hay disponibles.
 * → función (equipo) → precio, o null si no hay ninguno disponible o no hay de dónde sacarlo. No mira el precio fijo (va aparte, en precio_lista).
 */
function precioEnLista_(productos, tercero) {
  var grupos = null, listos = {}, m = tercero ? margenDe_(tercero) : margenParametro_('lista_margen', 5);
  function clave(e) { return e.producto_id + '|' + norm_(e.procedencia); }
  return function (eq) {
    if (!grupos) {
      grupos = {};
      filas_('equipos').forEach(function (e) { if (estadoEquipo_(e.estado) === 'disponible') (grupos[clave(e)] = grupos[clave(e)] || []).push(e); });
    }
    var k = clave(eq);
    if (listos[k] === undefined) {
      var mas = precioMasCostoso_((grupos[k] || []).map(function (e) { return precioPara_(e, productos[String(e.producto_id)], tercero, m); }));
      listos[k] = mas ? mas.sugerido : null;
    }
    return listos[k];
  };
}

/** ¿Este precio está por debajo del mínimo protegido? (false si no se conoce el costo) */
function bajoMinimo_(precio, cotizado) { return cotizado.minimo !== null && pesos_(precio) < cotizado.minimo; }

/**
 * Protección de la ganancia en una venta o entrega en consignación. Dentro de conLock_().
 * lineas: [{equipo, producto (texto), precio_cop, cotizado (lo que devolvió precioPara_)}] → pone bajo_minimo en cada una. cliente: para nombrarlo en el aviso.
 * Según proteccion_modo, si algún precio queda bajo el mínimo:
 *   bloquear → nadie puede; bloquear_asistente → el asistente no puede y el administrador confirma; avisar → los dos confirman.
 *
 * El asistente no ve el mínimo ni el costo, y tampoco debe poder averiguarlos probando precios sin que se note:
 * - Se llama DESPUÉS de todo lo que pueda fallar (pagos, confirmaciones, saldo de contado). Así, un precio que pasa es una venta o entrega de verdad.
 *   Si fuera antes, un pago mal puesto a propósito respondería "ese precio sirve" sin guardar nada ni avisarle a nadie.
 * - Cada intento suyo por debajo queda en la bitácora y le llega al administrador, también cuando solo se le pide confirmar.
 * - Con varios equipos se le nombra uno solo (el más bajo frente a su precio sugerido) y no se dice si hay más: la lista completa mostraría de una vez por dónde va el mínimo.
 */
function protegerPrecios_(lineas, usuario, data, cliente) {
  var malas = lineas.filter(function (l) { l.bajo_minimo = bajoMinimo_(l.precio_cop, l.cotizado); return l.bajo_minimo; });
  if (!malas.length) return;
  var modo = norm_(parametroTexto_('proteccion_modo', 'bloquear_asistente')), esAdmin = usuario.rol === 'admin';
  var bloquea = modo === 'bloquear' || (modo !== 'avisar' && !esAdmin);
  if (!bloquea && data && bool_(data.confirmar_minimo)) return;
  function renglon(l) {
    return '• ' + l.producto + ' (' + l.equipo.imei + '): ' + formatoPesos_(pesos_(l.precio_cop)) + (esAdmin ? ', mínimo ' + formatoPesos_(l.cotizado.minimo) + ', costó ' + formatoPesos_(l.cotizado.costo) + (l.cotizado.costo_ref > l.cotizado.costo ? ' y reponerlo hoy vale ' + formatoPesos_(l.cotizado.costo_ref) : '') : '');
  }
  var detalle = malas.map(renglon).join('\n'), e;
  if (esAdmin) {
    e = bloquea ? err_('VALIDATION', (malas.length === 1 ? 'Este precio está' : 'Estos precios están') + ' por debajo de lo permitido:\n' + detalle + '\nLa protección de ganancias está en "bloquear" (Ventas › Márgenes).')
      : err_('CONFIRMAR', (malas.length === 1 ? 'Este precio queda' : 'Estos precios quedan') + ' por debajo de la ganancia protegida:\n' + detalle + '\n¿Continuar así?');
  } else {
    var frente = function (l) { return pesos_(l.precio_cop) / (l.cotizado.sugerido || 1); }, peor = malas.reduce(function (a, b) { return frente(b) < frente(a) ? b : a; });
    e = err_(bloquea ? 'VALIDATION' : 'CONFIRMAR', (lineas.length === 1 ? 'Este precio está' : 'Hay un precio') + ' por debajo de lo ' + (bloquea ? 'permitido' : 'recomendado') + ':\n' + renglon(peor) + '\n' +
      (lineas.length === 1 ? '' : 'Compare también los demás con su precio sugerido. ') + (!bloquea ? '¿Continuar así? Le llega un aviso al administrador.'
        : modo === 'bloquear' ? 'Suba el precio o consulte al administrador.' : 'Suba el precio o pídale al administrador que lo haga él con ese precio.')); // no hay dónde autorizarlo: a él la app sí lo deja guardar
    e.alFallar = function () {
      registrarBitacora_(usuario.email, 'precioBajoMinimo', 'equipos', malas[0].equipo.id, null, { intento: detalle });
      avisarSiAsistente_(usuario, 'precio', (bloquea ? 'intentó' : 'puso') + ' un precio por debajo del mínimo' + (cliente ? ' para ' + cliente.nombre : '') + (bloquea ? ': ' : ' y se le pidió confirmar: ') + detalle.replace(/\n/g, ' '), 'equipos', malas[0].equipo.id);
    };
  }
  if (!bloquea) e.campo = 'confirmar_minimo';
  throw e;
}

/** Para el aviso al administrador: si quedó bajo el mínimo, o si no hubo con qué revisarlo porque falta el costo (así pasa cualquier precio). */
function avisoProteccion_(lineas) {
  var n = lineas.length, sin = lineas.filter(function (l) { return l.cotizado.costo_ref === null; }).length;
  return (lineas.some(function (l) { return l.bajo_minimo; }) ? '. Quedó por debajo de la ganancia protegida' : '') +
    (sin ? '. Falta el costo de ' + (sin < n ? sin + ' de los ' + n + ' equipos' : n === 1 ? 'este equipo' : 'estos equipos') + ': no se pudo revisar la ganancia' : '');
}

/** Deja constancia de un margen usado o cambiado. */
function registrarMargen_(terceroId, ventaId, margen, anterior, usuario, nota) {
  return insertar_('margenes_hist', {
    id: siguienteId_('MH'), fecha: ahoraISO_(), tercero_id: terceroId || '', venta_id: ventaId || '', tipo: margen ? margen.tipo : '', valor: margen ? margen.valor : '',
    anterior_tipo: anterior ? anterior.tipo : '', anterior_valor: anterior ? anterior.valor : '', usuario: usuario.email, nota: nota || ''
  });
}

/**
 * cotizar {cliente_id?, equipos:[id|imei], margen_tipo?, margen_valor?} → precio de cada equipo para ese cliente.
 * Sirve a Nueva venta, Consignación y Precio sugerido. El asistente recibe sugerido y los datos del equipo (sin costo ni margen).
 * → {cliente_id, tasa, redondeo, equipos:[{…formatoEquipo_, sugerido, origen_precio, precio_lista (el fijo de la lista general o null), precio_en_lista (con el que sale en la lista de ese cliente), dias,
 *    y para el administrador costo_conocido, costo_reposicion, costo_ref, minimo, margen_tipo, margen_valor, margen_origen}]}
 */
function accionCotizar_(data, usuario) {
  data = data || {};
  var lista = Array.isArray(data.equipos) ? data.equipos : [];
  if (!lista.length) throw err_('VALIDATION', 'Elija al menos un equipo.');
  var t = vacio_(data.cliente_id) ? null : tercerosFicha_(data.cliente_id, usuario, 'el cliente');
  var margen = usuario.rol === 'admin' ? margenDato_(data.margen_tipo, data.margen_valor) : null;
  var productos = mapa_('productos'), bodegas = mapa_('bodegas'), porId = mapa_('equipos'), enLista = precioEnLista_(productos, t);
  return {
    cliente_id: t ? t.id : '', tasa: tasaVigente_().valor, redondeo: redondeoPrecio_(),
    equipos: lista.map(function (x) {
      var eq = preciosFila_(porId, x) || equipoPorImei_(x);
      if (!eq) throw err_('VALIDATION', 'No existe el equipo ' + x + '.');
      var p = productos[eq.producto_id], r = precioPara_(eq, p, t, margen), o = formatoEquipo_(eq, productos, bodegas, usuario.rol);
      if (usuario.rol === 'admin') Object.keys(r).forEach(function (k) { if (k !== 'origen' && k !== 'costo') o[k] = r[k]; });
      else o.sugerido = r.sugerido;
      o.precio_lista = (p && pesos_(p.precio_lista)) || null;
      o.precio_en_lista = enLista(eq);
      o.origen_precio = r.origen === 'lista' && o.precio_lista ? 'fijo' : r.origen; // 'lista' es el precio de la carga inicial: puede estar viejo y la app lo dice
      o.costo_conocido = usuario.rol === 'admin' ? r.costo : undefined;
      o.dias = diasDesde_(eq.fecha_ingreso);
      return o;
    })
  };
}
