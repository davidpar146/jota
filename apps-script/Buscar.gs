/**
 * JOTA - El buscador de Inicio: un solo cuadro para encontrar un equipo, un cliente o una factura (y, para el administrador, un pedido o un proveedor).
 * Es una sola acción y lee cada pestaña una vez. No trae costos ni ganancia para nadie: el asistente recibe lo mismo, sin pedidos ni proveedores.
 */

var BUSCAR_MAX = 8; // de cada grupo; de los demás se dice cuántos hay
/** Palabras que dicen qué se busca: "factura 12", "cliente Ana". Solo cuentan así si, escritas tal cual, no aparece nada. */
var BUSCAR_GRUPO = {
  factura: 'facturas', facturas: 'facturas', remision: 'facturas', cliente: 'clientes', clientes: 'clientes', imei: 'equipos', serial: 'equipos', equipo: 'equipos', equipos: 'equipos',
  pedido: 'pedidos', pedidos: 'pedidos', proveedor: 'proveedores', proveedores: 'proveedores'
};
var BUSCAR_ESTADOS = ['disponible', 'reparacion', 'consignado', 'vendido', 'baja']; // primero lo que está en la bodega

function accionesBuscar_() { return { buscarTodo: { fn: accionBuscarTodo_, roles: AMBOS } }; }

/**
 * buscarTodo {texto} → {texto, total, equipos, clientes, facturas, pedidos?, proveedores?}. Cada grupo es {total, lista (los primeros 8), exacto? (el primero tiene justo ese código o ese número)}.
 * equipos además trae en_inventario: cuántos de los encontrados siguen en inventario (son los que muestra Inventario › General).
 */
function accionBuscarTodo_(data, usuario) {
  var texto = textoDato_(data && data.texto, 80), palabras = buscarPalabras_(texto), pide;
  var grupos = ['equipos', 'clientes', 'facturas'].concat(usuario.rol === 'admin' ? ['pedidos', 'proveedores'] : []), r = buscarEn_(grupos, palabras, '');
  if (!r.total) {
    pide = palabras.filter(function (p) { return Object.prototype.hasOwnProperty.call(BUSCAR_GRUPO, p.t); })[0];
    if (pide) r = buscarEn_(grupos, palabras.filter(function (p) { return p !== pide; }), BUSCAR_GRUPO[pide.t]);
  }
  r.texto = texto;
  return r;
}

/** Busca en los grupos que ve esta persona, o en uno solo si lo nombró. Solo arma los renglones que se van a mostrar. */
function buscarEn_(grupos, palabras, uno) {
  var fn = { equipos: buscarEquipos_, clientes: buscarClientes_, facturas: buscarFacturas_, pedidos: buscarPedidos_, proveedores: buscarProveedores_ }, r = { total: 0 };
  grupos.forEach(function (g) {
    var x = (uno ? uno === g : palabras.length) ? fn[g](palabras, !!uno) : { lista: [] };
    r[g] = { total: x.lista.length, lista: x.lista.slice(0, BUSCAR_MAX).map(function (y) { return x.fila(y); }) };
    if (g === 'equipos') r[g].en_inventario = x.en_inventario || 0;
    if (x.codigos && x.lista.length && x.lista[0].grado === 0) r[g].exacto = true;
    r.total += x.lista.length;
  });
  return r;
}

// ---------- Cómo se compara ----------

/** Palabras sin tildes ni signos. Un IMEI, un teléfono o un NIT escrito con espacios, puntos o guiones es una sola. */
function buscarPalabras_(texto) {
  var t = norm_(texto), junto = t.replace(/\D/g, '');
  var l = junto.length > 6 && /^[\d\s.+()-]+$/.test(t) ? [junto] : t.split(/[^a-z0-9]+/).filter(function (x) { return x; });
  return l.map(function (x) {
    var n = /^\d+$/.test(x);
    return { t: x, codigo: x.toUpperCase(), numero: n ? x.replace(/^0+(?=\d)/, '') : '', entero: n ? new RegExp('(^|\\D)' + x + '(?!\\d)') : null, igual: norm_(COLOR_IGUAL[x.toUpperCase()]) };
  });
}

/** Un nombre listo para comparar: con sus espacios y todo pegado ("iphone17promax"). */
function buscarTexto_(v) { var t = norm_(v); return { t: ' ' + t + ' ', junto: t.replace(/[^a-z0-9]/g, '') }; }

/** ¿Está la palabra en ese nombre? Un número va entero: 17 es el iPhone 17 y no el 170. */
function buscarEsta_(p, x) { return p.entero ? p.entero.test(x.t) : x.junto.indexOf(p.t) !== -1 || (!!p.igual && x.t.indexOf(p.igual) !== -1); }

/** Qué tanto da un IMEI, un serial, un documento o un teléfono con lo escrito: 0 es ese, 1 termina así (desde 4 letras o números), 2 lo tiene adentro (desde 6), 3 no da. */
function buscarCodigo_(codigo, p) {
  var c = normImei_(codigo), n = p.codigo.length;
  if (c === p.codigo) return 0;
  if (n > 3 && c.slice(-n) === p.codigo) return 1;
  return n > 5 && c.indexOf(p.codigo) !== -1 ? 2 : 3;
}

/** Lo mismo con el número de una factura o de un pedido: 12, 0012 y P-0012 son el mismo. Desde tres cifras sirve una parte. */
function buscarNumero_(numero, p) {
  var n = normImei_(numero), corto = n.replace(/^\D*0*(?=\d)/, '');
  if (p.numero) return corto === p.numero ? 0 : p.numero.length > 2 && corto.indexOf(p.numero) !== -1 ? 1 : 3;
  return n.indexOf(p.codigo) !== -1 ? 1 : 3;
}

/** Ordena por varias llaves: la primera en que se diferencian decide. llaves(x) → [número o texto] */
function buscarOrdenar_(lista, llaves) {
  return lista.map(function (x) { return { x: x, k: llaves(x) }; }).sort(function (a, b) {
    for (var i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] < b.k[i] ? -1 : 1;
    return 0;
  }).map(function (y) { return y.x; });
}

/** Las que tienen la fecha más nueva primero; las que no tienen, al final. */
function buscarNuevas_(lista, grado) { return buscarOrdenar_(lista.sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(a.f.id) < String(b.f.id) ? 1 : -1; }), grado); }

// ---------- Los grupos: {lista, fila(x) → renglón, codigos (se buscan por un código o un número: grado 0 es justo ese)} ----------

/** Por IMEI, IMEI 2, serial o sus últimos 4, o por modelo, capacidad y color. También los vendidos: a quién y en qué factura. */
function buscarEquipos_(palabras) {
  var productos = mapa_('productos'), textos = Object.create(null), lista = [], activos = 0;
  function textoDe(e) {
    var p = productos[String(e.producto_id)], color = colorDe_(e, p), k = e.producto_id + '|' + color;
    return textos[k] || (textos[k] = buscarTexto_([nombreProducto_(p), color, COLOR_IGUAL[color.trim().toUpperCase()] || ''].join(' ').replace(/(\d)\s+(GB|TB)/gi, '$1$2')));
  }
  filas_('equipos').forEach(function (e) {
    var estado = estadoEquipo_(e.estado), grado = 3, por = 'imei';
    if (estado === 'anulado') return;
    if (!palabras.every(function (p) {
      var g = 3;
      ['imei', 'imei2', 'serie'].forEach(function (k) { var x = p.t.length > 3 && e[k] ? buscarCodigo_(e[k], p) : 3; if (x < g) { g = x; if (x < grado) { grado = x; por = k; } } });
      return g < 3 || buscarEsta_(p, textoDe(e));
    })) return;
    if (esActivo_(e)) activos++;
    lista.push({ e: e, grado: grado, por: por, estado: BUSCAR_ESTADOS.indexOf(estado) });
  });
  return {
    codigos: true, en_inventario: activos,
    lista: buscarOrdenar_(lista, function (x) { return [x.grado, x.estado, textoDe(x.e).t, String(x.e.imei)]; }),
    fila: function (x) {
      var e = x.e, estado = estadoEquipo_(e.estado), b = buscar_('bodegas', 'id', e.bodega_id), v = estado === 'vendido' ? equiposVentaDe_(e, buscarNombre_) : null, donde = '';
      if (v) donde = 'a ' + v.cliente + ' · factura ' + (v.numero || 'sin número') + (v.fecha ? ' · ' + fechaTexto_(v.fecha) : '');
      else if (estado === 'consignado' && b && !vacio_(b.tercero_id)) donde = 'lo tiene ' + buscarNombre_(b.tercero_id);
      else if (esActivo_(e)) donde = b ? String(b.nombre) : 'Sin bodega';
      return {
        id: e.id, imei: String(e.imei), otro: x.por === 'imei2' ? 'IMEI 2 ' + e.imei2 : x.por === 'serie' && String(e.serie) !== String(e.imei) ? 'serial ' + e.serie : '',
        producto: nombreEquipo_(e, productos[String(e.producto_id)]) || 'Equipo', estado: estado, donde: donde
      };
    }
  };
}

function buscarNombre_(id) { var t = buscar_('terceros', 'id', id); return t ? String(t.nombre) : 'Sin cliente'; }

/** ¿Es esta persona? Por el nombre, el documento o el teléfono. 0 = el nombre empieza así, 1 = de otra forma, 2 = no es. */
function buscarPersona_(t, palabras) {
  var nombre = buscarTexto_(t.nombre);
  if (!palabras.every(function (p) { return buscarEsta_(p, nombre) || buscarCodigo_(t.documento, p) < 3 || buscarCodigo_(t.telefono_whatsapp, p) < 3; })) return 2;
  return palabras.length && nombre.t.indexOf(' ' + palabras[0].t) === 0 ? 0 : 1;
}

/** Clientes activos, con lo que deben (la misma cuenta de la cartera). El que debe sale aunque esté inactivo o marcado de otra cosa. */
function buscarClientes_(palabras) {
  var debe = Object.create(null), lista = [];
  filas_('ventas').forEach(function (v) {
    var e = norm_(v.estado), saldo = pesos_(v.saldo);
    if (saldo > 0 && e !== 'anulada' && e !== 'pagada' && !esTipoConsignacion_(v.tipo)) debe[String(v.cliente_id)] = (debe[String(v.cliente_id)] || 0) + saldo;
  });
  filas_('terceros').forEach(function (t) {
    var d = debe[String(t.id)] || 0, es = esTipoTercero_(t, 'cliente') || esTipoTercero_(t, 'socio') || vacio_(t.tipo), g = d || (es && terceroActivo_(t)) ? buscarPersona_(t, palabras) : 2;
    if (g < 2) lista.push({ t: t, debe: d, grado: g });
  });
  return {
    lista: buscarOrdenar_(lista, function (x) { return [x.grado, norm_(x.t.nombre)]; }),
    fila: function (x) { return { id: x.t.id, nombre: String(x.t.nombre), documento: vacio_(x.t.documento) ? '' : String(x.t.documento), telefono: vacio_(x.t.telefono_whatsapp) ? '' : String(x.t.telefono_whatsapp), ciudad: String(x.t.ciudad || ''), debe: x.debe }; }
  };
}

/** Facturas por su número; con el número (o la palabra "factura") también sirve el nombre del cliente. La que tiene justo ese número va primero; las demás, la más nueva primero. */
function buscarFacturas_(palabras, nombradas) {
  var nombres = Object.create(null), lista = [], terceros = mapa_('terceros');
  filas_('ventas').forEach(function (v) {
    var grado = nombradas ? 2 : 3, k = String(v.cliente_id);
    if (!palabras.every(function (p) {
      var g = buscarNumero_(v.numero, p);
      grado = Math.min(grado, g);
      return g < 3 || buscarEsta_(p, nombres[k] || (nombres[k] = buscarTexto_(terceros[k] ? terceros[k].nombre : '')));
    }) || grado > 2) return;
    lista.push({ f: v, fecha: soloFecha_(v.fecha) || '', grado: grado });
  });
  return {
    codigos: true, lista: buscarNuevas_(lista, function (x) { return [x.grado]; }),
    fila: function (x) {
      var estado = norm_(x.f.estado) || 'abierta';
      return { id: x.f.id, numero: vacio_(x.f.numero) ? '' : String(x.f.numero), fecha: x.fecha, cliente: buscarNombre_(x.f.cliente_id), estado: estado, saldo: estado === 'anulada' ? 0 : Math.max(pesos_(x.f.saldo), 0) };
    }
  };
}

/** Pedidos por su número o por el proveedor, sin valores: el más nuevo primero. */
function buscarPedidos_(palabras) {
  var lista = [], terceros = mapa_('terceros');
  filas_('pedidos').forEach(function (f) {
    var grado = 2, t = terceros[String(f.proveedor_id)], quien = buscarTexto_(t ? t.nombre : '');
    if (palabras.every(function (p) { var g = buscarNumero_(comprasNombrePedido_(f), p); grado = Math.min(grado, g); return g < 3 || buscarEsta_(p, quien); })) lista.push({ f: f, fecha: soloFecha_(f.fecha) || '', grado: grado, proveedor: t ? String(t.nombre) : '' });
  });
  return {
    codigos: true, lista: buscarNuevas_(lista, function (x) { return [x.grado]; }),
    fila: function (x) { return { id: x.f.id, numero: comprasNombrePedido_(x.f), fecha: x.fecha, proveedor: x.proveedor, estado: norm_(x.f.estado) || 'abierto', fecha_estimada: soloFecha_(x.f.fecha_estimada) || '' }; }
  };
}

/** Los mismos de Compras › Proveedores: también quien le presta plata al negocio. */
function buscarProveedores_(palabras) {
  var lista = [];
  filas_('terceros').forEach(function (t) {
    var g = terceroActivo_(t) && (esTipoTercero_(t, 'proveedor') || esTipoTercero_(t, 'prestamista')) ? buscarPersona_(t, palabras) : 2;
    if (g < 2) lista.push({ t: t, grado: g });
  });
  return {
    lista: buscarOrdenar_(lista, function (x) { return [x.grado, norm_(x.t.nombre)]; }),
    fila: function (x) { return { id: x.t.id, nombre: String(x.t.nombre), ciudad: String(x.t.ciudad || '') }; }
  };
}
