/**
 * JOTA - Precios: lista de precios, precio fijo por producto, margen de cada cliente, margen general y protección de la ganancia.
 * El cálculo está en PreciosNucleo.gs; aquí solo están las acciones. Todo cambio de margen queda en margenes_hist.
 */

function accionesPrecios_() {
  return {
    listaPrecios: { fn: accionListaPrecios_, roles: AMBOS },
    guardarPrecioLista: { fn: accionGuardarPrecioLista_, roles: SOLO_ADMIN },
    getMargenes: { fn: accionGetMargenes_, roles: SOLO_ADMIN },
    guardarMargenes: { fn: accionGuardarMargenes_, roles: SOLO_ADMIN }
  };
}

// ---------- Lista de precios ----------

/** Lo que ve el asistente de cada producto: cuánto cobrar y nada más. Lo que no esté aquí no se le manda. */
var PRECIOS_CAMPOS_ASISTENTE = ['producto_id', 'producto', 'categoria', 'modelo', 'capacidad', 'color', 'procedencia', 'unidades', 'precio', 'origen_precio', 'precio_lista'];

/**
 * listaPrecios {cliente_id?, categoria?, incluir_reparacion?} → lo de listaDePrecios_ (con cliente usa su margen; sin cliente, el de la lista general).
 * El administrador recibe además `calculado` en cada producto: el precio que tendría sin el precio fijo (null si no hay de dónde sacarlo).
 */
function accionListaPrecios_(data, usuario) {
  data = data || {};
  var l = listaDePrecios_({ cliente_id: data.cliente_id, categoria: data.categoria, incluir_reparacion: bool_(data.incluir_reparacion) }, usuario);
  if (usuario.rol !== 'admin') {
    return {
      fecha: l.fecha, tasa: l.tasa, cliente_id: l.cliente_id, cliente: l.cliente,
      productos: l.productos.map(function (p) { var o = {}; PRECIOS_CAMPOS_ASISTENTE.forEach(function (k) { o[k] = p[k]; }); return o; })
    };
  }
  var productos = mapa_('productos'), m = { tipo: l.margen_tipo, valor: l.margen_valor };
  l.productos.forEach(function (p) {
    if (p.origen_precio !== 'fijo') p.calculado = p.precio;
    else if (p.costo_ref !== null) p.calculado = precioConMargen_(p.costo_ref, m);
    else p.calculado = precioLista_({ precio_base_B: productos[p.producto_id].precio_base_B }, null) || null; // sin costo: el precio que venía en la carga inicial
  });
  return l;
}

/**
 * guardarPrecioLista {producto_id, precio_lista, confirmar_minimo?} → {ok, guardados}. Precio vacío = vuelve al calculado.
 * Para no guardar de a uno (todos los colores de un modelo, por ejemplo) acepta varios: {precios:[{producto_id, precio_lista}], confirmar_minimo?}.
 * El precio fijo pasa por la protección de la ganancia igual que una venta: se compara con la unidad más costosa que haya para vender.
 */
function accionGuardarPrecioLista_(data, usuario) {
  data = data || {};
  var lista = Array.isArray(data.precios) ? data.precios : [{ producto_id: data.producto_id, precio_lista: data.precio_lista }];
  if (!lista.length) throw err_('VALIDATION', 'No hay precios para guardar.');
  return conLock_(function () {
    var productos = mapa_('productos'), enVenta = preciosEnVenta_(), cambios = [], lineas = [], antes = {}, despues = {}, vistos = {};
    lista.forEach(function (x) {
      var p = preciosFila_(productos, x && x.producto_id);
      if (!p) throw err_('VALIDATION', 'Uno de los productos ya no existe. Actualice la lista e intente de nuevo.');
      var nombre = nombreProducto_(p) || String(p.id);
      preciosUnaVez_(vistos, p.id, nombre);
      var nuevo = vacio_(x.precio_lista) ? '' : montoDato_(x.precio_lista, 'el precio fijo de ' + nombre), viejo = num_(p.precio_lista) > 0 ? pesos_(p.precio_lista) : '';
      if (nuevo === viejo) return;
      cambios.push({ producto: p, precio_lista: nuevo });
      if (nuevo !== '') {
        var mas = preciosMasCostoso_(enVenta[p.id] || [], p);
        if (mas) lineas.push({ equipo: mas.equipo, producto: nombre, precio_cop: nuevo, cotizado: mas.cotizado });
      }
      var k = antes[nombre] === undefined ? nombre : nombre + ' (' + p.id + ')';
      antes[k] = viejo === '' ? 'calculado' : formatoPesos_(viejo);
      despues[k] = nuevo === '' ? 'calculado' : formatoPesos_(nuevo);
    });
    protegerPrecios_(lineas, usuario, data);
    cambios.forEach(function (c) { actualizar_('productos', c.producto, { precio_lista: c.precio_lista }); });
    if (cambios.length) registrarBitacora_(usuario.email, 'guardarPrecioLista', 'productos', cambios.length === 1 ? cambios[0].producto.id : cambios.length + ' productos', antes, despues);
    return { ok: true, guardados: cambios.length };
  });
}

/** La fila con ese id, o null. mapa_ es un objeto corriente: sin esta revisión, un id como "constructor" encontraría algo que no es una fila. */
function preciosFila_(mapa, id) {
  var k = String(vacio_(id) ? '' : id).trim();
  return Object.prototype.hasOwnProperty.call(mapa, k) ? mapa[k] : null;
}

/** El mismo cliente o producto dos veces en un guardado: no se sabe cuál de los dos valores es el bueno. */
function preciosUnaVez_(vistos, id, nombre) {
  if (vistos[id]) throw err_('VALIDATION', nombre + ' está repetido en la lista. Déjelo una sola vez.');
  vistos[id] = true;
}

/** Equipos que se pueden vender (disponibles o en servicio técnico) de cada producto: {producto_id: [filas]}. */
function preciosEnVenta_() {
  var m = {};
  filas_('equipos').forEach(function (e) {
    var s = estadoEquipo_(e.estado);
    if (s === 'disponible' || s === 'reparacion') (m[e.producto_id] = m[e.producto_id] || []).push(e);
  });
  return m;
}

/** De estas unidades, la de mayor costo de referencia: {equipo, cotizado}. null si de ninguna se conoce el costo. */
function preciosMasCostoso_(equipos, producto) {
  var mas = null;
  equipos.forEach(function (e) {
    var c = precioPara_(e, producto, null);
    if (c.costo_ref !== null && (!mas || c.costo_ref > mas.cotizado.costo_ref)) mas = { equipo: e, cotizado: c };
  });
  return mas;
}

// ---------- Márgenes ----------

/** Cómo aparece en el historial lo que no es de un cliente ni de una factura (va al comienzo de la nota). */
var PRECIOS_REGLAS = { general: 'Margen general', lista: 'Margen de la lista de precios', proteccion: 'Ganancia mínima protegida', modo: 'Si un precio queda por debajo', redondeo: 'Redondeo de los precios' };
var PRECIOS_MODOS = { avisar: 'avisar', bloquear_asistente: 'bloquear al asistente', bloquear: 'bloquear a todos' };
var PRECIOS_MAX_HISTORIAL = 300;

/** getMargenes {} → márgenes, protección, clientes con el margen que les toca e historial (lo más nuevo primero). */
function accionGetMargenes_() { return preciosMargenes_(); }

function preciosMargenes_() {
  var saldos = {}, general = preciosRegla_('margen_general', 5), socio = sinPropio('SOCIO');
  /** Margen del que no tiene uno propio: el de socio o el general. */
  function sinPropio(nivel) { try { return margenDe_({ nivel_precio: nivel }); } catch (e) { return { tipo: general.tipo, valor: general.valor, origen: 'general' }; } }
  calcularCartera_().forEach(function (c) { saldos[c.tercero_id] = c.saldo; });
  return {
    general: general, lista: preciosRegla_('lista_margen', 5), redondeo: redondeoPrecio_(), proteccion: preciosProteccion_(),
    socio: socio.origen === 'socio' ? preciosSoloMargen_(socio) : null, // el que se aplica a los de nivel SOCIO sin margen propio (null = el general)
    tasa: tasaVigente_().valor,
    clientes: filas_('terceros').filter(function (t) { return terceroActivo_(t) && preciosEsCliente_(t); }).map(function (t) {
      var propio = preciosPropio_(t), m = propio.margen, e = m ? { tipo: m.tipo, valor: m.valor, origen: 'cliente' } : sinPropio(t.nivel_precio);
      return {
        id: t.id, nombre: t.nombre, nivel_precio: t.nivel_precio || '', margen_tipo: m ? m.tipo : '', margen_valor: m ? m.valor : null,
        efectivo: { tipo: e.tipo, valor: e.valor, origen: e.origen }, saldo: saldos[t.id] || 0, revisar: propio.mal
      };
    }).sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre)); }),
    historial: preciosHistorial_()
  };
}

function preciosEsCliente_(t) { return esTipoTercero_(t, 'cliente') || esTipoTercero_(t, 'socio'); }

function preciosSoloMargen_(m) { return { tipo: m.tipo, valor: m.valor }; }

/** Margen general, de la lista o ganancia mínima. Si en la hoja está mal escrito no tumba la pantalla donde se corrige: va el de fábrica con revisar: true. */
function preciosRegla_(clave, defecto) {
  try { return preciosSoloMargen_(margenParametro_(clave, defecto)); } catch (e) { return { tipo: 'pct', valor: defecto, revisar: true }; }
}

function preciosProteccion_() {
  var m = preciosRegla_('proteccion', 0), modo = norm_(parametroTexto_('proteccion_modo', 'bloquear_asistente'));
  m.modo = PRECIOS_MODOS[modo] ? modo : 'bloquear_asistente';
  return m;
}

/** Margen propio del cliente: {margen o null, mal}. mal = en la hoja está escrito de una forma que no se entiende. */
function preciosPropio_(t) {
  try { return { margen: margenDato_(t.margen_tipo, t.margen_valor), mal: false }; } catch (e) { return { margen: null, mal: true }; }
}

function preciosHistorial_() {
  var filas = filas_('margenes_hist').slice().sort(function (a, b) {
    var fa = String(a.fecha), fb = String(b.fecha);
    return fa < fb ? 1 : fa > fb ? -1 : String(a.id) < String(b.id) ? 1 : -1;
  }).slice(0, PRECIOS_MAX_HISTORIAL);
  if (!filas.length) return [];
  var terceros = mapa_('terceros'), ventas = mapa_('ventas');
  return filas.map(function (r) {
    var t = terceros[r.tercero_id], v = ventas[r.venta_id], nota = String(r.nota || ''), regla = '';
    if (vacio_(r.tercero_id) && vacio_(r.venta_id)) {
      Object.keys(PRECIOS_REGLAS).forEach(function (k) { if (nota.indexOf(PRECIOS_REGLAS[k]) === 0) regla = PRECIOS_REGLAS[k]; });
      nota = nota.slice(regla.length).replace(/^: /, '');
    }
    return {
      id: r.id, fecha: r.fecha, tercero_id: r.tercero_id || '', tercero: t ? t.nombre : String(r.tercero_id || ''), venta_id: r.venta_id || '', venta_numero: v ? String(v.numero || '') : '',
      tipo: r.tipo || '', valor: vacio_(r.valor) ? null : num_(r.valor), anterior_tipo: r.anterior_tipo || '', anterior_valor: vacio_(r.anterior_valor) ? null : num_(r.anterior_valor),
      usuario: nombreUsuario_(r.usuario), nota: nota, regla: regla
    };
  });
}

/**
 * guardarMargenes {clientes?:[{id, margen_tipo, margen_valor}], general?:{tipo, valor}, lista?:{tipo, valor}, proteccion?:{tipo, valor, modo}, redondeo?, nota?} → lo de getMargenes.
 * Margen de cliente vacío = vuelve al general. Solo se guarda (y queda en el historial) lo que de verdad cambia.
 */
function accionGuardarMargenes_(data, usuario) {
  data = data || {};
  var clientes = Array.isArray(data.clientes) ? data.clientes : [], nota = textoDato_(data.nota, 200);
  return conLock_(function () {
    var antes = {}, despues = {}, ids = [], vistos = {};
    function anotar(que, a, d, id) { if (antes[que] !== undefined) que += ' (' + id + ')'; antes[que] = a; despues[que] = d; } // dos clientes pueden llamarse igual

    var terceros = clientes.length ? mapa_('terceros') : {};
    clientes.forEach(function (c) {
      var t = preciosFila_(terceros, c && c.id);
      if (!t) throw err_('VALIDATION', 'Uno de los clientes ya no existe. Actualice la pantalla e intente de nuevo.');
      if (!preciosEsCliente_(t)) throw err_('VALIDATION', t.nombre + ' no es un cliente: no lleva margen.');
      preciosUnaVez_(vistos, t.id, t.nombre);
      var nuevo = preciosMargenDato_(c.margen_tipo, c.margen_valor, 'el margen de ' + t.nombre), propio = preciosPropio_(t);
      if (!propio.mal && preciosIgual_(propio.margen, nuevo)) return;
      actualizar_('terceros', t, { margen_tipo: nuevo ? nuevo.tipo : '', margen_valor: nuevo ? nuevo.valor : '' });
      registrarMargen_(t.id, '', nuevo, propio.margen, usuario, preciosNotaMal_(propio.mal, nota));
      anotar(t.nombre, propio.mal ? 'mal escrito' : preciosTexto_(propio.margen), preciosTexto_(nuevo), t.id);
      ids.push(t.id);
    });

    /** Margen general o de la lista: siempre deben tener un valor. */
    function regla(cual, clave, actual, dato) {
      if (!dato) return;
      var nuevo = preciosMargenDato_(dato.tipo, dato.valor, cual === 'general' ? 'el margen general' : 'el margen de la lista de precios');
      if (!nuevo) throw err_('VALIDATION', 'Escriba ' + (cual === 'general' ? 'el margen general: es el que se usa con los clientes que no tienen uno propio.' : 'el margen de la lista de precios.'));
      preciosFijarRegla_(cual, clave, actual, nuevo, usuario, nota, anotar);
    }
    regla('general', 'margen_general', preciosRegla_('margen_general', 5), data.general);
    regla('lista', 'lista_margen', preciosRegla_('lista_margen', 5), data.lista);
    if (data.proteccion) preciosGuardarProteccion_(data.proteccion, usuario, nota, anotar);
    if (!vacio_(data.redondeo)) {
      var paso = montoDato_(data.redondeo, 'a cuánto se redondean los precios'), previo = redondeoPrecio_();
      if (paso > 1000000) throw err_('VALIDATION', 'El redondeo no puede ser mayor que ' + formatoPesos_(1000000) + '.');
      if (paso !== previo) {
        fijarParametro_('redondeo_precio', paso);
        registrarMargen_('', '', { tipo: 'cop', valor: paso }, { tipo: 'cop', valor: previo }, usuario, preciosNota_('redondeo', nota));
        anotar(PRECIOS_REGLAS.redondeo, formatoPesos_(previo), formatoPesos_(paso));
      }
    }

    var n = Object.keys(antes).length;
    if (n) registrarBitacora_(usuario.email, 'guardarMargenes', ids.length ? 'terceros' : 'parametros', n === 1 ? ids[0] || 'márgenes' : n + ' cambios', antes, despues);
    return preciosMargenes_();
  });
}

/** Guarda una regla si de verdad cambió (o si estaba mal escrita en la hoja) y deja el historial. */
function preciosFijarRegla_(cual, clave, actual, nuevo, usuario, nota, anotar) {
  if (!actual.revisar && preciosIgual_(actual, nuevo)) return;
  fijarParametro_(clave + '_tipo', nuevo.tipo);
  fijarParametro_(clave + '_valor', nuevo.valor);
  registrarMargen_('', '', nuevo, actual.revisar ? null : actual, usuario, preciosNota_(cual, preciosNotaMal_(actual.revisar, nota)));
  anotar(PRECIOS_REGLAS[cual], actual.revisar ? 'mal escrito' : preciosTexto_(actual), preciosTexto_(nuevo));
}

/** Ganancia mínima y qué hacer si un precio queda por debajo. Lo que no venga queda como estaba. */
function preciosGuardarProteccion_(dato, usuario, nota, anotar) {
  var actual = preciosProteccion_();
  if (!vacio_(dato.tipo) || !vacio_(dato.valor)) {
    var nuevo = preciosMargenDato_(dato.tipo, dato.valor, 'la ganancia mínima');
    if (!nuevo) throw err_('VALIDATION', 'Escriba la ganancia mínima. Si solo quiere no vender por debajo del costo, ponga 0.');
    if (nuevo.valor < 0) throw err_('VALIDATION', 'La ganancia mínima no puede ser negativa.');
    preciosFijarRegla_('proteccion', 'proteccion', actual, nuevo, usuario, nota, anotar);
  }
  if (vacio_(dato.modo)) return;
  var modo = norm_(dato.modo);
  if (!PRECIOS_MODOS[modo]) throw err_('VALIDATION', 'Elija qué hacer cuando un precio queda por debajo de la ganancia mínima.');
  if (modo === actual.modo) return;
  fijarParametro_('proteccion_modo', modo);
  registrarMargen_('', '', null, null, usuario, preciosNota_('modo', 'antes ' + PRECIOS_MODOS[actual.modo] + ', ahora ' + PRECIOS_MODOS[modo] + (nota ? '. ' + nota : '')));
  anotar(PRECIOS_REGLAS.modo, PRECIOS_MODOS[actual.modo], PRECIOS_MODOS[modo]);
}

/** Margen que manda la app, o null si viene vacío. Un valor sin tipo es un error: tomarlo como vacío borraría el margen del cliente sin avisar. */
function preciosMargenDato_(tipo, valor, nombre) {
  if (vacio_(valor)) return null;
  if (vacio_(tipo)) throw err_('VALIDATION', 'Indique si ' + nombre + ' es en porcentaje o en pesos.');
  return margenDato_(tipo, valor, nombre);
}

function preciosIgual_(a, b) { return !a || !b ? !a && !b : a.tipo === b.tipo && num_(a.valor) === num_(b.valor); }

function preciosTexto_(m) { return !m ? 'el general' : m.tipo === 'cop' ? formatoPesos_(m.valor) + ' por equipo' : String(m.valor).replace('.', ',') + ' %'; }

function preciosNota_(regla, nota) { return PRECIOS_REGLAS[regla] + (nota ? ': ' + nota : ''); }

function preciosNotaMal_(mal, nota) { return !mal ? nota : 'En la hoja estaba mal escrito' + (nota ? '. ' + nota : ''); }
