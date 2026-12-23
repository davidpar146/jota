/**
 * JOTA - Cargar datos desde un Excel (Control › Cargar Excel).
 * La app lee el archivo y manda las filas. Aquí se comparan con lo que hay y se guarda solo lo que cambió,
 * con las mismas acciones de las pantallas: las mismas reglas, la misma bitácora y los mismos cálculos.
 * - Vista previa: se hace todo en memoria y se descarta, así muestra exactamente lo que va a pasar.
 * - Una fila con problemas no detiene a las demás: se informa y se omite.
 * - Se puede subir el mismo archivo varias veces, aunque la app haya cambiado entre una y otra: de cada fila se recuerda lo último que
 *   se cargó (pestaña "cargas") y la plantilla trae escondido lo que decía al descargarla. Solo se miran las celdas que la persona escribió
 *   o cambió desde entonces: un archivo viejo no devuelve saldos, costos ni márgenes, ni repite lo que en la app se anuló.
 * - Lo que ya entró por una hoja de cosas nuevas (ventas, equipos, pedidos, pagos, abonos, entregas, gastos) se corrige en la app: si cambian esa fila en el archivo, se dice dónde y no se hace otra vez.
 */

/**
 * En este orden, porque unas dependen de otras: dónde está un equipo depende de lo que pasó con su consignación, uno que llegó puede ser de un pedido
 * o tener el IMEI que otro tenía mal escrito, una venta o una entrega puede ser de uno que llegó, volvió o tenía mal el IMEI, y un abono paga lo que ya esté anotado.
 */
var CARGA_HOJAS = [
  ['cuentas', 'Cuentas'], ['negocio', 'Mi negocio'], ['clientes', 'Clientes'], ['pedidos', 'Pedidos'], ['pagos', 'Pagos y fletes'],
  ['consignaciones', 'Consignación'], ['equipos', 'Equipos por revisar'], ['nuevos', 'Equipos nuevos'], ['facturas', 'Facturas'], ['deudas', 'Deudas de antes'], ['ventas', 'Facturas nuevas'], ['abonos', 'Abonos'],
  ['entregas', 'Consignación nueva'], ['gastos', 'Gastos por revisar'], ['gastos_nuevos', 'Gastos nuevos']
];

/** Hojas de datos que ya existen: las celdas que se llenan. Lo demás (nombre del equipo, nota) acompaña a la fila, pero no cuenta como cambio. */
var CARGA_CELDAS = {
  cuentas: ['tipo', 'moneda', 'gmf', 'saldo', 'fecha', 'tasa', 'nota'], negocio: ['valor'],
  clientes: ['nombre', 'telefono', 'documento', 'ciudad', 'direccion', 'plazo', 'margen_pct', 'margen_cop', 'igual_a'],
  equipos: ['donde', 'costo_usdt', 'tasa', 'costo_cop', 'imei_nuevo', 'color', 'bateria'], consignaciones: ['paso', 'pagado', 'fecha'], facturas: ['saldo', 'fecha', 'debe', 'valor_nuevo'], gastos: ['categoria']
};
/** Celdas que solo se entienden juntas: si una es nueva, valen todas. */
var CARGA_JUNTAS = { cuentas: ['saldo', 'fecha', 'tasa'], clientes: ['margen_pct', 'margen_cop'], equipos: ['costo_usdt', 'tasa', 'costo_cop'], consignaciones: ['paso', 'pagado', 'fecha'], facturas: ['saldo', 'debe', 'valor_nuevo'] };
/** Hojas de cosas nuevas donde dos filas iguales son dos cosas (dos abonos del mismo valor el mismo día): las que ya se cargaron también se miran, solo para contarlas. */
var CARGA_IGUALES = ['pagos', 'deudas', 'abonos', 'gastos_nuevos'];
var CARGA_JUNTAS_PRESTAMO = ['prestamo_fecha', 'prestamo_mes', 'prestamo_interes'];
/** Google corta a los 6 minutos lo que no haya terminado, sin guardar y sin decir por qué. Antes de llegar ahí (ms) se para y se explica. */
var CARGA_TOPE_VER = 240000, CARGA_TOPE_GUARDAR = 300000, CARGA_HASTA_ = 0;
/** Hojas de cosas nuevas: dónde se corrige en la app lo que ya entró, y cómo se llama cada celda. */
var CARGA_DONDE = {
  ventas: 'en esa factura', nuevos: 'en Inventario, en la ficha de ese equipo', pedidos: 'en Compras › Pedidos USDT', pagos: 'en Compras › Por pagar', deudas: 'en esa factura o con un abono',
  abonos: 'en Cartera › Abonos (anule ese abono y regístrelo bien)', entregas: 'en Cartera › Consignación', gastos_nuevos: 'en Finanzas › Gastos'
};
var CARGA_COLUMNAS = {
  imei: 'el IMEI', que: 'qué es', procedencia: 'si es nuevo o usado', bateria: 'la batería', bodega: 'la bodega', fecha: 'la fecha', proveedor: 'el proveedor', pedido: 'el pedido', pagado: 'si ya se pagó',
  usdt: 'los USDT', tasa: 'la tasa', desde: 'de dónde salió la plata', cliente: 'el cliente', equipo: 'el equipo', precio: 'el precio', forma: 'la forma de pago', abono: 'el abono', medio: 'el medio de pago',
  cantidad: 'la cantidad', valor_usdt: 'el valor de cada uno', llegaron: 'cuántos llegaron', costo_usdt: 'el costo en USDT', costo_cop: 'el costo en pesos', color: 'el color', numero: 'el número',
  valor: 'el valor', debe: 'lo que debe', factura: 'la factura', abonado: 'lo que ha pagado', categoria: 'la categoría'
};
var CARGA_NUMEROS = ['precio', 'abono', 'cantidad', 'valor_usdt', 'llegaron', 'usdt', 'tasa', 'costo_usdt', 'costo_cop', 'bateria', 'saldo', 'pagado', 'valor', 'debe', 'abonado'];
/** Fuera de esto, el precio o el costo de UN equipo (o el saldo de una wallet) casi siempre está mal escrito: le faltan ceros o va en la otra moneda. */
var CARGA_PESOS_EQUIPO = 100000, CARGA_USDT_EQUIPO = 20000, CARGA_USDT_WALLET = 1000000;

function accionesCarga_() {
  return {
    cargarDatos: { fn: accionCargarDatos_, roles: SOLO_ADMIN },
    datosPlantilla: { fn: accionDatosPlantilla_, roles: SOLO_ADMIN }
  };
}

/**
 * cargarDatos {hojas:{cuentas:[…], clientes:[…], …}, originales?:{fecha, hojas:{clientes:{id:{celda: valor}}, …}}, aplicar?}
 * → {aplicado, hojas:[{id, nombre, cambios:[{fila, que, detalle}], problemas:[{fila, que, motivo}], avisos:[{fila, que, detalle}], iguales}]}. avisos: lo que se carga pero conviene mirar antes.
 */
function accionCargarDatos_(data, usuario) {
  var hojas = (data && data.hojas) || {}, aplicar = bool_(data && data.aplicar), informe = [];
  var hacer = {
    cuentas: cargaCuentas_, negocio: cargaNegocio_, clientes: cargaClientes_, pedidos: cargaPedidos_, pagos: cargaPagos_, nuevos: cargaNuevos_,
    equipos: cargaEquipos_, consignaciones: cargaConsignaciones_, facturas: cargaFacturas_, deudas: cargaDeudas_, ventas: cargaVentas_, abonos: cargaAbonos_, entregas: cargaEntregas_,
    gastos: cargaGastos_, gastos_nuevos: cargaGastosNuevos_
  };
  var total = CARGA_HOJAS.reduce(function (s, h) { return s + (Array.isArray(hojas[h[0]]) ? hojas[h[0]].length : 0); }, 0);
  if (!total) throw err_('VALIDATION', 'El archivo no trae datos para cargar. Revise que sea la plantilla y que haya escrito en las celdas amarillas.');
  if (total > 3000) throw err_('VALIDATION', 'El archivo trae demasiadas filas (' + total + '). Cárguelo por partes.');
  CARGA_HASTA_ = Date.now() + (aplicar ? CARGA_TOPE_GUARDAR : CARGA_TOPE_VER);
  (aplicar ? conLock_ : ensayo_)(function () {
    var memoria = mapa_('cargas', 'clave'), antes = cargaAntes_(String((data.originales && data.originales.fecha) || ''));
    filas_('bitacora'); // de aquí sale cómo se llamaba algo antes. Se lee una vez: leída dentro de una fila que falla, la siguiente la volvería a leer
    CARGA_HOJAS.forEach(function (h) {
      var filas = hojas[h[0]];
      if (!Array.isArray(filas) || !filas.length) return;
      var inf = { id: h[0], nombre: h[1], cambios: [], problemas: [], avisos: [], iguales: 0 }, nuevas = cargaNovedades_(h[0], filas, memoria, data.originales), quitadas = cargaQuitadas_(h[0], filas, nuevas, memoria, data.originales);
      inf.iguales = filas.length - nuevas.length;
      if (nuevas.length) hacer[h[0]](nuevas, inf, usuario, hojas, antes);
      inf.avisos = inf.avisos.concat(quitadas);
      cargaRecordar_(h[0], filas, nuevas, inf, memoria, usuario);
      informe.push(inf);
    });
  });
  return { aplicado: aplicar, hojas: informe };
}

/** Lo que había en la app antes de esta carga: cuánto debía cada factura {id: saldo}, los abonos que se anotaron en ella (los de la factura misma no) y los gastos. Los abonos de antes de descargar la plantilla ya se veían en lo que ella decía que debían. `dicho`: de qué clientes ya se avisó; `escrito`: el saldo que este archivo le puso a cada factura. */
function cargaAntes_(desde) {
  var r = { debia: {}, escrito: {}, abonos: [], gastos: [], dicho: {} };
  filas_('ventas').forEach(function (v) { r.debia[v.id] = pesos_(v.saldo); });
  filas_('abonos').forEach(function (a) {
    if (!bool_(a.anulado) && !vacio_(a.creado) && String(a.creado) >= desde && !/^(venta|consignacion)$/.test(norm_(a.origen)) && !cargaEsAnterior_(a)) r.abonos.push({ tercero_id: String(a.tercero_id), fecha: soloFecha_(a.fecha) || '', monto: pesos_(a.monto_cop), ajuste: cargaEsAjuste_(a) ? String(a.venta_id) : '' });
  });
  filas_('gastos').forEach(function (g) { if (!bool_(g.anulado)) r.gastos.push({ fecha: soloFecha_(g.fecha) || '', valor: pesos_(g.valor), que: String(g.descripcion || '') }); });
  return r;
}
/** El abono que hace la hoja Facturas para dejar una factura en su "Saldo de HOY". No es un pago que alguien haya anotado: si el saldo se corrige, se quita y se hace otro. */
var CARGA_AJUSTE = 'ajuste de saldo';
function cargaEsAjuste_(a) {
  return norm_(a.nota_carga) === CARGA_AJUSTE || (vacio_(a.nota_carga) && norm_(a.origen) === 'migracion' && !vacio_(a.venta_id) && vacio_(a.cuenta_id) && norm_(a.nota) === norm_(CARGA_NOTA_SALDO)); // la versión 2.2.1 no ponía la marca
}
var CARGA_NOTA_SALDO = 'saldo puesto al día desde el Excel';
/** El que la app hace sola para explicar lo que ya venía pagado de antes (cuadrarAnterior_). */
function cargaEsAnterior_(a) { return norm_(a.origen) === 'migracion' && norm_(a.nota) === 'pagado antes de esta app'; }
/**
 * Cuál de los que ya están en la app es cada fila: [registro o nada], en el orden de `filas`. Cada registro sirve para una sola fila, y primero se casan las que coinciden en más,
 * para que no dependa del orden en que vengan. `candidatos(f)`: los posibles; `pruebas`: [(fila, registro) => ¿coinciden?], de la más exigente a la menos.
 */
function cargaCasar_(filas, candidatos, pruebas) {
  var suyo = [], usado = {}, hay = filas.map(function (f) { try { return candidatos(f) || []; } catch (e) { return []; } }); // lo que le falte se dice en su fila
  pruebas.forEach(function (va) {
    filas.forEach(function (f, i) {
      if (suyo[i]) return;
      var x = hay[i].filter(function (r) { if (usado[r.id]) return false; try { return va(f, r); } catch (e) { return false; } })[0];
      if (x) { suyo[i] = x; usado[x.id] = true; }
    });
  });
  return suyo;
}
/** "a", "b" y 3 más. */
function cargaVarios_(l, tope) { return l.slice(0, tope).join(', ') + (l.length > tope ? ' y ' + (l.length - tope) + ' más' : ''); }

/** Lo que dice una celda, siempre escrito igual: "$ 1.500.000" y 1500000, o "5/12/26" y la celda de fecha, dicen lo mismo. */
function cargaCanon_(c, v) {
  if (vacio_(v)) return '';
  if (c === 'imei') return normImei_(v);
  try { if (c === 'fecha') return cargaFecha_(v, ''); if (CARGA_NUMEROS.indexOf(c) !== -1) return String(cargaNumero_(v, '')); } catch (e) { /* no se entiende: se compara el texto */ }
  return norm_(v);
}
/** Las columnas que dicen qué es una fila de cosas nuevas (la nota no). */
function cargaDatosDe_(f) { return Object.keys(f).filter(function (c) { return c !== 'fila' && c !== 'nota' && c.charAt(0) !== '_' && !vacio_(f[c]); }).sort(); }
/** Cómo se reconoce una fila la próxima vez. En las hojas de cosas nuevas (ventas, pedidos, pagos…) es todo lo que dice; `veces` distingue dos filas iguales o del mismo cliente. */
function cargaLlave_(hoja, f, veces) {
  var k = hoja + '|' + (CARGA_CELDAS[hoja] ? (hoja === 'negocio' ? f.clave : !vacio_(f.id) ? String(f.id) : 'nombre ' + norm_(f.nombre)) : cargaDatosDe_(f).map(function (c) { return c + '=' + cargaCanon_(c, f[c]); }).join('|'));
  veces[k] = (veces[k] || 0) + 1;
  return k + (veces[k] > 1 ? '|#' + veces[k] : '');
}
/** Las filas con algo por mirar, sin las celdas que la persona no cambió desde la última carga o desde que descargó la plantilla (lo más reciente de los dos). */
function cargaNovedades_(hoja, filas, memoria, originales) {
  var celdas = CARGA_CELDAS[hoja], juntas = CARGA_JUNTAS[hoja] || [], veces = {}, orig = {}, deHoja = (originales && originales.hojas && originales.hojas[hoja]) || {}, desde = String((originales && originales.fecha) || '');
  Object.keys(deHoja).forEach(function (k) { orig[hoja === 'cuentas' ? 'nombre ' + norm_(k) : k] = deHoja[k]; });
  if (!celdas) {
    var llaves = filas.map(function (f) { return cargaLlave_(hoja, f, veces); }), recuerda = cargaRecordadas_(hoja, memoria, llaves, desde);
    return filas.map(function (f, i) {
      if (memoria[llaves[i]]) return CARGA_IGUALES.indexOf(hoja) !== -1 ? Object.assign({}, f, { _ya: true }) : null; // un pago que ya se cargó todavía cuenta para distinguir dos iguales
      var c = cargaCorregida_(f, recuerda);
      return c.length ? Object.assign({}, f, { _corrige: c.length === 1 ? c[0] : null, _cambios: c }) : f;
    }).filter(Boolean);
  }
  var salida = filas.map(function (f) {
    var k = cargaLlave_(hoja, f, veces), m = memoria[k], visto = m && String(m.fecha) >= desde ? String(m.fecha) : desde, o = orig[k.slice(hoja.length + 1).replace(/\|#\d+$/, '')], igual = {}, g = {};
    var antes = m && (!o || String(m.fecha) >= desde) ? JSON.parse(m.valores || '{}') : o || (originales ? null : cargaComoEstaba_(hoja, f, filas));
    if (!antes || (hoja === 'cuentas' && !cargaDeFilaSinCodigo_('cuentas', f.nombre, filas))) return Object.assign({}, f, { _visto: visto, _otroNombre: hoja === 'cuentas' && !antes ? cargaCuentaDeAntes_(f, filas, memoria, orig) : '' }); // una cuenta que la app no tiene es nueva aunque ya viniera escrita
    celdas.forEach(function (c) { if (!vacio_(f[c]) && !vacio_(antes[c]) && String(f[c]).trim() === String(antes[c]).trim()) igual[c] = true; });
    if (juntas.some(function (c) { return !vacio_(f[c]) && !igual[c]; })) juntas.forEach(function (c) { delete igual[c]; });
    Object.keys(f).forEach(function (c) { if (!igual[c]) g[c] = f[c]; });
    g._nada = !celdas.some(function (c) { return !vacio_(g[c]); });
    if (vacio_(f.id) && !vacio_(f.nombre)) g.nombre = f.nombre; // sin código, el nombre dice de quién es la fila
    g._visto = visto; // cuándo vio la persona lo que decía la app: la última carga o el día que descargó la plantilla ('' = el primer Excel)
    if (m && String(m.fecha) >= desde) g._cargado = antes;
    return g;
  });
  if (hoja === 'negocio' && salida.some(function (g) { return !g._nada && CARGA_JUNTAS_PRESTAMO.indexOf(g.clave) !== -1; })) salida = salida.map(function (g, i) { return CARGA_JUNTAS_PRESTAMO.indexOf(g.clave) !== -1 ? Object.assign({}, filas[i], { _visto: g._visto }) : g; });
  return salida.filter(function (g) { return !g._nada; });
}
/** Lo ya cargado de esa hoja que no está igual en el archivo: {filas: {fila: [lo que decía]}, imeis: {imei: [lo que decía]}}. Se arma una vez: compararlo fila por fila, con miles recordadas, tardaba más que cargar. */
function cargaRecordadas_(hoja, memoria, llaves, desde) {
  var estan = {}, r = { filas: {}, imeis: {} };
  llaves.forEach(function (k) { estan[k] = true; });
  Object.keys(memoria).forEach(function (k) {
    if (k.indexOf(hoja + '|') !== 0 || estan[k] || String(memoria[k].fecha) < desde) return; // lo que sigue en el archivo es otra fila; lo de antes de descargarlo, otro archivo
    var v = bitacoraJson_(memoria[k].valores) || {}, imei = normImei_(v.imei), sola = k.replace(/\|#\d+$/, ''), n = 1;
    (r.filas[v.fila] = r.filas[v.fila] || []).push(v);
    for (var otra = sola; sola !== k && memoria[otra]; otra = sola + '|#' + (++n)) { // de varias filas iguales, la que cambiaron pudo ser cualquiera
      var fila = (bitacoraJson_(memoria[otra].valores) || {}).fila;
      if (fila !== v.fila) (r.filas[fila] = r.filas[fila] || []).push(v);
    }
    if (imei) (r.imeis[imei] = r.imeis[imei] || []).push(v);
  });
  return r;
}
/** ¿Sigue en la app lo que se cargó con esa fila? (v: lo que decía) */
var CARGA_SIGUE = {
  nuevos: function (v) { var e = equipoPorImei_(v.imei); return !!e && estadoEquipo_(e.estado) !== 'anulado'; },
  ventas: function (v) {
    var e = equipoPorImei_(v.imei), l = e && estadoEquipo_(e.estado) === 'vendido' ? buscar_('venta_lineas', 'id', e.venta_linea_id) : null, x = l && buscar_('ventas', 'id', l.venta_id);
    return !!x && String(x.cliente_id) === String(cargaTercero_(v.cliente, 'el cliente').id);
  },
  entregas: function (v) {
    var e = equipoPorImei_(v.imei), t = cargaTercero_(v.cliente, 'el cliente');
    return !!e && filas_('consignaciones').some(function (c) { return consigEstado_(c) === 'en_consignacion' && String(c.equipo_id) === String(e.id) && String(c.tercero_id) === String(t.id); });
  },
  deudas: function (v) {
    var t = cargaTercero_(v.cliente, 'el cliente'), valor = pesos_(cargaNumero_(vacio_(v.valor) ? v.debe : v.valor, 'el valor')), fecha = cargaFecha_(v.fecha, '');
    return filas_('ventas').some(function (x) { return norm_(x.estado) !== 'anulada' && norm_(x.origen) === 'migracion' && String(x.cliente_id) === String(t.id) && pesos_(x.total_cop) === valor && (soloFecha_(x.fecha) || '') === fecha; });
  },
  abonos: function (v) {
    var t = cargaTercero_(v.cliente, 'el cliente'), monto = pesos_(cargaNumero_(v.valor, 'el abono')), fecha = cargaFecha_(v.fecha, '');
    return filas_('abonos').some(function (a) { return !bool_(a.anulado) && !cargaEsAjuste_(a) && String(a.tercero_id) === String(t.id) && pesos_(a.monto_cop) === monto && soloFecha_(a.fecha) === fecha; });
  },
  gastos_nuevos: function (v) {
    var valor = pesos_(cargaNumero_(v.valor, 'el valor')), fecha = cargaFecha_(v.fecha, '');
    return filas_('gastos').some(function (g) { return !bool_(g.anulado) && pesos_(g.valor) === valor && soloFecha_(g.fecha) === fecha && cargaIgual_(g.descripcion, textoDato_(v.que, 200)); });
  }
};
/** Lo que dice una fila sin contar la plata: el mismo cliente, el mismo día, la misma cosa. */
function cargaSinPlata_(f) { return cargaDatosDe_(f).filter(function (c) { return !/^(valor|debe|precio|abono|abonado|pagado)$/.test(c); }).map(function (c) { return c + '=' + cargaCanon_(c, f[c]); }).join('|'); }
/**
 * Quitar una fila del archivo no la quita de la app. Si es una versión nueva de uno que ya se cargó (trae alguna de sus filas), se dice cuáles faltan: [{fila, que, detalle}].
 * Si no trae ninguna igual puede ser otro archivo: solo se dicen las que ahora vienen con otro valor.
 */
function cargaQuitadas_(hoja, filas, nuevas, memoria, originales) {
  if (!CARGA_SIGUE[hoja]) return [];
  var otro = filas.length === nuevas.filter(function (f) { return !f._ya; }).length, ahora = {};
  if (otro) nuevas.forEach(function (f) { ahora[cargaSinPlata_(f)] = true; });
  var veces = {}, llaves = filas.map(function (f) { return cargaLlave_(hoja, f, veces); }), recordadas = cargaRecordadas_(hoja, memoria, llaves, String((originales && originales.fecha) || '')).filas, vistas = [], l = [];
  Object.keys(recordadas).forEach(function (k) {
    recordadas[k].forEach(function (v) {
      if (vistas.indexOf(v) !== -1) return;
      vistas.push(v);
      if (otro && !ahora[cargaSinPlata_(v)]) return;
      if (!vacio_(v.imei) && filas.some(function (f) { return normImei_(f.imei) === normImei_(v.imei); })) return; // el mismo equipo, con otro dato: se dice en su fila
      if (nuevas.some(function (f) { return f._cambios && String(f.fila) === String(v.fila); })) return; // la corrigieron
      try { if (!CARGA_SIGUE[hoja](v)) return; } catch (e) { return; }
      var n = vacio_(v.valor) ? v.debe : v.valor;
      l.push({ fila: v.fila, texto: [v.cliente, vacio_(v.imei) ? v.que : v.imei, vacio_(n) ? '' : formatoPesos_(cargaNumero_(n, '')), !vacio_(v.imei) || vacio_(v.fecha) ? '' : fechaTexto_(cargaFecha_(v.fecha, ''))].filter(function (x) { return !vacio_(x); }).join(' · ') });
    });
  });
  if (!l.length) return [];
  l.sort(function (a, b) { return num_(a.fila) - num_(b.fila); });
  return [{ fila: '', que: l.length === 1 ? 'Una fila que ya no está' : l.length + ' filas que ya no están', detalle: 'se ' + (l.length === 1 ? 'había cargado y este archivo ya no la trae' : 'habían cargado y este archivo ya no las trae') + ': ' + cargaVarios_(l.map(function (x) { return x.texto; }), 4) +
    '. En la app ' + (l.length === 1 ? 'sigue' : 'siguen') + ': si estaba mal, quítelo también allá, ' + CARGA_DONDE[hoja] }];
}
/** Ese mismo IMEI, o esa misma fila del archivo, ya se había cargado y le cambiaron algo: [{col, era}]. [] si es algo nuevo: ya no se parece ni en la mitad. */
function cargaCorregida_(f, recordadas) {
  var r = [];
  function comparar(l, imei) {
    (l || []).forEach(function (v) {
      var datos = cargaDatosDe_(Object.assign({}, v, f)), otras = datos.filter(function (c) { return cargaCanon_(c, v[c]) !== cargaCanon_(c, f[c]); });
      if (otras.length && (imei || otras.length * 2 <= datos.length) && (!r.length || otras.length < r.length)) r = otras.map(function (c) { return { col: c, era: vacio_(v[c]) ? '' : v[c] }; });
    });
  }
  if (!vacio_(f.imei)) comparar(recordadas.imeis[normImei_(f.imei)], true);
  if (!r.length) comparar(recordadas.filas[f.fila], false);
  return r;
}
/** Cuántas filas del archivo dicen lo mismo, según `clave(celda => valor)`. Lo que la app tenga de más es de una fila que cambiaron. */
function cargaCuantas_(filas, clave) {
  var n = Object.create(null);
  filas.forEach(function (f) { try { var k = clave(function (c) { return f[c]; }); n[k] = (n[k] || 0) + 1; } catch (e) { /* lo que le falte se dice en su fila */ } });
  return n;
}
function cargaColumnas_(cambios) { return cambios.map(function (c) { return CARGA_COLUMNAS[c.col] || 'un dato'; }).join(', ').replace(/, ([^,]*)$/, ' y $1'); }
/** Hacer otra vez una fila que ya se cargó y corrigieron sería otra venta, otro equipo, otro pedido u otro pago. */
function cargaCorrigio_(hoja, cambios, donde) {
  var era = cambios.filter(function (c) { return c.era !== ''; }).map(function (c) { return /^(valor|debe|precio|abonado|costo_cop)$/.test(c.col) && /^\d+$/.test(c.era) ? formatoPesos_(c.era) : textoDato_(c.era, 60); });
  return err_('VALIDATION', 'Esta fila ya se había cargado y le ' + (era.length ? 'cambió ' : 'agregó ') + cargaColumnas_(cambios) + (era.length ? ' (antes: ' + era.join(', ') + ')' : '') +
    '. Lo que ya entró se corrige en la app, ' + (donde || CARGA_DONDE[hoja]) + '. Si es algo distinto, escríbalo en otra fila.');
}
/** Con varias celdas distintas no se sabe si la corrigieron o si usaron la fila para otra cosa: se hace y, si lo de antes sigue en la app, se dice. `sigue(era)` lo mira; era(celda) = lo que decía. */
function cargaSigueLoDeAntes_(f, sigue) {
  function era(c) { var x = f._cambios.filter(function (y) { return y.col === c; })[0]; return x ? x.era : f[c]; }
  try { if (!f._cambios || !sigue(era)) return []; } catch (e) { return []; }
  return ['revise: la fila ' + f.fila + ' ya se había cargado y le cambió ' + cargaColumnas_(f._cambios) + ': lo de antes sigue en la app; si era una corrección, anúlelo allá'];
}
/** Una cuenta que la app no tiene, con el mismo saldo y la misma fecha de otra que sí tiene y que el archivo ya no trae: le cambiaron el nombre aquí. Devuelve cómo se llama en la app, o ''. */
function cargaCuentaDeAntes_(f, filas, memoria, orig) {
  var vistas = Object.assign({}, orig), nombre = '';
  if (vacio_(f.saldo) || !/[1-9]/.test(f.saldo)) return '';
  Object.keys(memoria).forEach(function (k) { if (k.indexOf('cuentas|nombre ') === 0) vistas[k.slice(8)] = bitacoraJson_(memoria[k].valores) || {}; });
  Object.keys(vistas).some(function (k) {
    var igual = ['saldo', 'fecha'].every(function (c) { return cargaCanon_(c, vistas[k][c]) === cargaCanon_(c, f[c]); }) && !filas.some(function (x) { return 'nombre ' + norm_(x.nombre) === k; });
    nombre = ((igual && cargaDeNombre_('cuentas', k.slice(7))) || {}).nombre || '';
    return !!nombre;
  });
  return nombre;
}
/** El primer Excel no salió de la app y no trae escondido lo que decía. Lo que ya venía escrito se reconoce por cómo estaba la ficha antes de corregirla en la app: así no devuelve la corrección. */
function cargaComoEstaba_(hoja, f, filas) {
  var r = hoja === 'clientes' ? buscar_('terceros', 'id', f.id) : hoja === 'cuentas' ? cargaDeFilaSinCodigo_('cuentas', f.nombre, filas) : null, tabla = hoja === 'clientes' ? 'terceros' : hoja, viejo = null;
  if (r) filas_('bitacora').slice().reverse().forEach(function (b) { // de lo último a lo primero: queda lo que decía antes de todos los cambios
    var suya = String(b.ref_id) === String(r.id), a = b.tabla === tabla && (suya || String(b.antes_json).indexOf('"' + r.id + '"') !== -1) ? bitacoraJson_(b.antes_json) : null;
    a = a && a.contactos ? a.contactos.filter(function (x) { return String(x.id) === String(r.id); })[0] : suya ? a : null;
    if (a) viejo = Object.assign(viejo || limpio_(r), a);
  });
  return viejo ? (hoja === 'clientes' ? cargaFilaCliente_(viejo) : cargaFilaCuenta_(viejo)) : null;
}
/** Guarda lo que dice cada fila que se miró y quedó bien. Las que tienen problemas se vuelven a intentar la próxima vez. */
function cargaRecordar_(hoja, filas, miradas, inf, memoria, usuario) {
  var malas = {}, si = {}, veces = {}, nuevas = [], celdas = CARGA_CELDAS[hoja];
  inf.problemas.forEach(function (p) { String(p.fila).split(',').forEach(function (x) { malas[x.trim()] = true; }); });
  miradas.forEach(function (f) { if (!f._ya) si[f.fila] = true; });
  filas.forEach(function (f) {
    var k = cargaLlave_(hoja, f, veces), v = {}, m = memoria[k];
    if (!si[f.fila] || malas[f.fila]) return;
    (celdas || cargaDatosDe_(f).concat('fila')).forEach(function (c) { if (!vacio_(f[c])) v[c] = f[c]; });
    v = { valores: JSON.stringify(v), fecha: ahoraISO_(), usuario: usuario.email };
    if (m && m._fila) actualizar_('cargas', m, v);
    else if (m) Object.assign(m, v); // la misma fila dos veces en el archivo: vale lo último
    else { v.clave = k; memoria[k] = v; nuevas.push(v); }
  });
  insertarVarios_('cargas', nuevas);
}

/**
 * Procesa una fila. fn devuelve la lista de cambios en palabras (vacía = ya estaba igual). Lo que empieza por "revise" se repite en los avisos, arriba de la vista previa.
 * Si algo no se puede, deshace solo esa fila y la deja en "problemas".
 */
function cargaFila_(inf, fila, que, fn) {
  if (Date.now() > CARGA_HASTA_) throw err_('VALIDATION', 'El archivo trae demasiado para cargarlo de una vez: no se guardó nada. Súbalo por partes; por ejemplo, primero los equipos y después las facturas.');
  var r = intentar_(fn);
  if (!r.ok) {
    var e = r.error || {}, conocido = !!e.apiCode && e.apiCode !== 'INTERNAL';
    if (!conocido) console.error('carga, fila ' + fila + ': ' + (e.stack || e));
    inf.problemas.push({ fila: fila, que: String(que || ''), motivo: conocido ? cargaMotivo_(e) : 'No se pudo cargar esta fila (' + (e.message || e) + '). Haga el cambio en la app.' });
  } else {
    var ojo = (r.valor || []).filter(function (x) { return /^revise\b/.test(x); });
    if (ojo.length) inf.avisos.push({ fila: fila, que: String(que || ''), detalle: ojo.map(function (x) { return x.replace(/^revise: /, ''); }).join(' · ') });
    if (r.valor && r.valor.length > ojo.length) inf.cambios.push({ fila: fila, que: String(que || ''), detalle: r.valor.join(' · ') });
    else inf.iguales++;
  }
  return r;
}

/**
 * Dónde va a quedar la nota de la fila. En la app cada casilla lo dice; en el Excel está al lado del costo y es fácil anotar ahí
 * lo que costó o lo que se ganó, sin saber que la lee el asistente o que le sale al cliente.
 */
function cargaNota_(nota, donde) {
  var t = textoDato_(nota, 300);
  return t ? ['la nota ' + donde + ': "' + (t.length > 90 ? t.slice(0, 90) + '…' : t) + '"'] : [];
}
/** Las notas de varias filas que forman una sola factura o un solo pedido: cada una una vez. */
function cargaNotas_(filas, max) {
  var vistas = Object.create(null);
  return textoDato_(filas.map(function (f) { return textoDato_(f.nota, max); }).filter(function (t) {
    var k = norm_(t), nueva = k && !vistas[k];
    vistas[k] = true;
    return nueva;
  }).join(' · '), max);
}

/** Por qué no se cargó, sin la pregunta: en un archivo no hay a quién preguntarle. */
function cargaMotivo_(e) {
  var texto = String(e.message).replace(/\s*¿[^?]*\?\s*$/, '').replace(/^• /gm, '').trim();
  if (e.apiCode !== 'CONFIRMAR') return texto;
  if (e.campo === 'confirmar_repetido' && /misma persona/.test(texto)) return texto.split('\n').filter(function (l) { return !/^Si es la misma persona/.test(l); }).join('. ').replace(/\.*$/, '.') + ' Si es la misma persona, dígalo en "Es el mismo que…"; si no, corrija el dato.';
  return texto + ' Si está seguro, hágalo en la app.';
}

// ---------- Lo que dice una celda ----------
// En un archivo no hay quién pregunte: lo que no se entiende se devuelve como problema, nunca se toma como cero ni se pasa por alto.

function cargaNoEntiendo_(nombre, v, ayuda) { return err_('VALIDATION', 'No entiendo ' + nombre + ': dice "' + textoDato_(v, 40) + '". ' + ayuda); }
/** true o false; null si la celda no dice nada ("-"). */
function cargaSi_(v, nombre) {
  var s = norm_(v);
  if (!/[a-z0-9]/.test(s)) return null;
  if (/^(si|s|x|1|true|verdadero)\b/.test(s)) return true;
  if (/^(no|n|0|false|falso)\b/.test(s)) return false;
  throw cargaNoEntiendo_(nombre, v, 'Escriba "Sí" o "No".');
}
function cargaIgual_(a, b) { return norm_(a) === norm_(b); }

/** 3500000, "$ 3'500.000", "3.500.000 pesos", "30 días", "5 %" → número. */
function cargaNumero_(v, nombre, ayuda) {
  if (typeof v === 'number' && isFinite(v)) return v;
  var s = norm_(v).replace(/[$%\s]/g, '').replace(/(\d)['’´`](?=\d)/g, '$1.').replace(/['’´`]/g, '').replace(/^(cop|usdt|usd)/, '').replace(/(pesos|cop|usdt|usd|dias?|mensual|und?|unidad(es)?)\.?$/, '');
  if (/^-?[1-9]\d{3,}[.,]\d{3}$/.test(s)) s = s.replace(/[.,]/, ''); // "3500.000": tres cifras al final son miles
  var n = num_(s);
  if (!/^-?[\d.,]*\d[\d.,]*$/.test(s) || (!n && /[1-9]/.test(s))) throw cargaNoEntiendo_(nombre, v, ayuda || 'Escriba solo el número.');
  return n;
}
/** Pesos. Menos de `minimo` (sin ser cero) casi siempre es un "3.500" que quería decir 3.500.000. */
function cargaPesos_(v, nombre, minimo, opts) {
  var n = cargaNumero_(v, nombre, opts && opts.ayuda);
  if (n < 0) throw err_('VALIDATION', 'Revise ' + nombre + ': no puede ser negativo.');
  if (n > 0 && n < minimo) throw err_('VALIDATION', 'Revise ' + nombre + ': ' + formatoPesos_(n) + ' es muy poco. Escríbalo completo, con todos los ceros. Si de verdad es ese, hágalo en la app.');
  return montoDato_(n, nombre, opts);
}
/** Un saldo o un pago de $36.200 puede ser de verdad, pero casi siempre es 36.200.000 abreviado: se avisa. */
function cargaPoco_(n, que) { return n >= 10000 && n < CARGA_PESOS_EQUIPO ? ['revise: ' + que + ' ' + formatoPesos_(n) + ' es muy poco; si quiso decir ' + formatoPesos_(n * 1000) + ', escríbalo completo, con todos los ceros'] : []; }
/** Una fecha de hace mucho en algo que se anota ahora: lo más común es escribir mal el año, o el mes en el puesto del día. */
function cargaFechaVieja_(fecha) { return diasDesde_(fecha) > 120 ? ['revise la fecha: quedaría del ' + fechaTexto_(fecha)] : []; }
/** USDT. Más de `maximo` casi siempre es un valor en pesos escrito en la columna de USDT. */
function cargaUsdt_(v, nombre, maximo) {
  var n = montoDato_(cargaNumero_(v, nombre), nombre, { decimales: 2 });
  if (n > maximo) throw err_('VALIDATION', 'Revise ' + nombre + ': ' + formatoUsdt_(n) + ' es demasiado. ¿Lo escribió en pesos? Aquí va en USDT.');
  return n;
}
function cargaTasa_(v) { return tasaDato_(cargaNumero_(v, 'la tasa')); }
function cargaSoloTasa_() { return err_('VALIDATION', 'Escribió la tasa, pero falta el costo en USDT.'); }

/** 2026-12-15, "15/12/2026", "15-12-26", "15 de diciembre de 2026" o "15 dic" (el más reciente) → '2026-12-15'. El día va primero. */
function cargaFecha_(v, nombre) {
  if (vacio_(v)) return '';
  var s = norm_(v), hoy = hoyISO_(), m, a, mes, d;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { a = m[1]; mes = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[\/. -]+(\d{1,2})[\/. -]+(\d{4}|\d{2})$/))) { d = +m[1]; mes = +m[2]; a = m[3]; }
  else if ((m = s.match(/^(\d{1,2})[\/. -]*(?:de )?([a-z]{3})[a-z]*\.?(?:[\/. -]*(?:del? )?(\d{4}|\d{2}))?$/))) { d = +m[1]; mes = MESES_CORTOS.indexOf(m[2]) + 1; a = m[3]; }
  if (m && !a) a = String(+hoy.slice(0, 4) - (('0' + mes).slice(-2) + '-' + ('0' + d).slice(-2) > hoy.slice(5) ? 1 : 0));
  var f = !m ? null : new Date(Date.UTC(+(a.length === 2 ? '20' + a : a), mes - 1, d));
  if (!f || !mes || f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== d) throw cargaNoEntiendo_('la fecha' + (nombre ? ' ' + nombre : ''), v, 'Escríbala con el día primero, así: 15/12/2026.');
  return fechaDato_(f.toISOString().slice(0, 10), nombre);
}
/** Una respuesta de lista, aunque la hayan escrito con otras palabras. opciones: {clave: /palabras/}. '' si la celda está vacía. */
function cargaOpcion_(v, opciones, nombre, ayuda) {
  var s = norm_(v), k = Object.keys(opciones).filter(function (x) { return opciones[x].test(s); });
  if (!s) return '';
  if (k.length !== 1 || /(^| )(no|sin|ni)( |$)/.test(s)) throw cargaNoEntiendo_(nombre, v, ayuda);
  return k[0];
}
/** Una fila de `tabla` cuyo nombre coincide sin importar mayúsculas ni tildes; null si no hay. */
function cargaPorNombre_(tabla, nombre, filtro) {
  var n = norm_(nombre);
  if (!n) return null;
  return filas_(tabla).filter(function (r) { return norm_(r.nombre) === n && (!filtro || filtro(r)); })[0] || null;
}
function cargaVivo_(r) { return !anulado_(r) && (vacio_(r.activo) || bool_(r.activo)) && (vacio_(r.activa) || bool_(r.activa)); }
/** Lo que en la app se llamaba así y hoy tiene otro nombre, o se unió con otro. El archivo trae el nombre de antes: no es algo nuevo. */
function cargaSeLlamaba_(tabla, nombre) {
  var campo = tabla === 'pedidos' ? 'numero' : 'nombre', n = norm_(nombre), id = '', unido = {};
  if (!n) return null;
  filas_('bitacora').forEach(function (b) {
    if (b.tabla !== tabla || vacio_(b.ref_id)) return;
    var d = bitacoraJson_(b.despues_json);
    if (d && d.unido_a) unido[b.ref_id] = String(d.unido_a);
    if (norm_((bitacoraJson_(b.antes_json) || {})[campo]) === n) id = String(b.ref_id);
  });
  for (var i = 0; i < 20 && unido[id]; i++) id = unido[id];
  var r = id ? buscar_(tabla, 'id', id) : null;
  return r && cargaVivo_(r) ? r : null;
}
/** Lo que hoy está en uso con ese nombre, o el que se llamaba así. */
function cargaDeNombre_(tabla, nombre) { return cargaPorNombre_(tabla, nombre, cargaVivo_) || cargaSeLlamaba_(tabla, nombre); }
/** De quién es una fila sin código de Cuentas o Clientes. Si el archivo trae también el nombre de hoy, el de antes es otro, nuevo. */
function cargaDeFilaSinCodigo_(tabla, nombre, filas) {
  var r = cargaPorNombre_(tabla, nombre, cargaVivo_) || cargaPorNombre_(tabla, nombre), antes = r && cargaVivo_(r) ? null : cargaSeLlamaba_(tabla, nombre);
  return antes && !filas.some(function (x) { return cargaIgual_(x.nombre, antes.nombre); }) ? antes : r;
}
/** Los equipos que en algún momento tuvieron ese IMEI o serial, del último al primero. Si lo corrigieron en la app, el archivo todavía trae el de antes. */
function cargaTuvieronImei_(imei) {
  var n = normImei_(imei), ids = [];
  if (n) filas_('bitacora').forEach(function (b) {
    var t = b.tabla === 'equipos' ? String(b.antes_json) : '', a = t.indexOf(n) !== -1 || t.indexOf(String(imei).trim()) !== -1 ? bitacoraJson_(t) : null; // la bitácora crece: solo se abre lo que lo nombra
    if (a && (normImei_(a.imei) === n || normImei_(a.serie) === n)) ids.unshift(String(b.ref_id));
  });
  return ids;
}
function cargaTeniaImei_(imei) { var e = buscar_('equipos', 'id', cargaTuvieronImei_(imei)[0]); return e && estadoEquipo_(e.estado) !== 'anulado' ? e : null; }
/** El código de la fila tiene que ser el de lo que la fila dice. Si ordenaron o pegaron solo unas columnas, el cambio le caería a otra factura o a otro equipo (`equipo`: el del código, cuando se mira el IMEI). */
function cargaMismaFila_(dice, es, que, equipo) {
  function solo(x) { return norm_(x).replace(/[\s.-]/g, '').replace(/^0+/, ''); }
  if (vacio_(dice) || vacio_(es) || solo(dice) === solo(es)) return;
  if (!equipo || equipoPorImei_(dice) || cargaTuvieronImei_(dice).indexOf(String(equipo.id)) === -1) throw err_('VALIDATION', 'Esta fila quedó cruzada: dice ' + que + ' ' + textoDato_(dice, 40) + ', pero su código es de ' + textoDato_(es, 40) + '. Descargue la plantilla otra vez y escriba allí el dato.');
}
/** Lo de la app que dice el código de la fila. Sin código es una suma o una fila que agregaron: se dice dónde va lo nuevo. */
function cargaDeFila_(tabla, id, que, nuevo) {
  if (vacio_(id)) throw err_('VALIDATION', 'Esta fila no tiene el código que la app le puso. Si es una suma, no pasa nada. ' + nuevo);
  return exigir_(tabla, id, que);
}
function cargaTercero_(nombre, que) {
  var t = cargaDeNombre_('terceros', nombre);
  if (!t) throw err_('VALIDATION', 'No encuentro ' + que + ' "' + textoDato_(nombre, 80) + '". Escríbalo igual que en la app o agréguelo primero en la hoja Clientes.');
  return t;
}
function cargaNombreDe_(id) { return (buscar_('terceros', 'id', id) || {}).nombre || '(sin nombre)'; }
/** El proveedor de un pedido o de un equipo. Si solo estaba como cliente (así entra uno nuevo por la hoja Clientes), queda también como proveedor. */
function cargaProveedor_(nombre, usuario) {
  var t = cargaTercero_(nombre, 'el proveedor');
  if (!esTipoTercero_(t, 'proveedor')) accionGuardarTercero_({ id: t.id, tipo: String(t.tipo) + ',proveedor' }, usuario);
  return t.id;
}
function cargaJunto_(x) { return norm_(x).replace(/[^a-z0-9+]/g, ''); }
/** El producto que se escribió, aunque cambien los espacios ("128 GB" = "128GB"). Si no está en el catálogo se crea y se dice, por si fue un error al escribir. */
function cargaProducto_(texto, out, usuario) {
  var t = textoDato_(texto, 120).toUpperCase().replace(/(\d) +(GB|TB)\b/g, '$1$2'), n = filas_('productos').length;
  var iguales = filas_('productos').filter(function (p) { return cargaJunto_(nombreProducto_(p)) === cargaJunto_(t); });
  var exacto = iguales.filter(function (p) { return norm_(nombreProducto_(p)) === norm_(t); })[0] || iguales[0];
  var partes = exacto ? null : /^(\D.*?) (\d+(?:GB|TB|MM))$/.exec(t); // uno nuevo queda como los del catálogo, con la capacidad aparte: así se agrupa por modelo
  var p = partes ? productoParaTexto_(partes[1], partes[2], '', usuario) : productoParaTexto_(exacto ? nombreProducto_(exacto) : t, '', '', usuario);
  if (filas_('productos').length > n) out.push('producto nuevo en el catálogo: ' + nombreProducto_(p));
  return p;
}
function cargaCuenta_(nombre) {
  var c = cargaDeNombre_('cuentas', nombre);
  if (!c) throw err_('VALIDATION', 'No encuentro la cuenta "' + textoDato_(nombre, 60) + '". Agréguela en la hoja Cuentas.');
  return c;
}
/** "5 %", "5%", 5 → {tipo:'pct'}; "$50.000", 50000 → {tipo:'cop'}. */
function cargaMargen_(v) {
  if (vacio_(v)) return null;
  var pct = /%/.test(String(v)), n = cargaNumero_(v, 'el margen', 'Escriba solo el número, por ejemplo 5 % o 50000.');
  if (!pct && n > 0 && n < 1) { n = redondear_(n * 100, 2); pct = true; } // 0,05 = 5 %
  return margenDato_(pct || Math.abs(n) <= 100 ? 'pct' : 'cop', n);
}
function cargaMargenTexto_(m) { return m.tipo === 'pct' ? String(m.valor).replace('.', ',') + ' %' : formatoPesos_(m.valor) + ' por equipo'; }

// ---------- Cuentas y saldos iniciales ----------

function cargaCuentas_(filas, inf, usuario, hojas) {
  var conSaldo = false;
  filas.forEach(function (f) {
    var r = cargaFila_(inf, f.fila, f.nombre, function () {
      if (vacio_(f.nombre)) throw err_('VALIDATION', 'Falta el nombre de la cuenta.');
      var c = cargaDeFilaSinCodigo_('cuentas', f.nombre, hojas.cuentas), usdt = !vacio_(f.moneda) ? /usd|dolar/.test(norm_(f.moneda)) : c ? monedaCuenta_(c) === 'USDT' : norm_(f.tipo) === 'wallet', out = [], d = c ? { id: c.id } : {};
      var tipo = { banco: 'banco', efectivo: 'efectivo', caja: 'efectivo', wallet: 'wallet', datafono: 'datafono', otro: 'otro' }[norm_(f.tipo)] || (usdt ? 'wallet' : 'banco'), gmf = cargaSi_(f.gmf, 'si cobra 4x1000');
      if (!c) {
        if (f._otroNombre) throw err_('VALIDATION', 'Tiene el mismo saldo y la misma fecha de ' + f._otroNombre + ', que ya está en la app: con las dos, esa plata se contaría dos veces. Si es la misma cuenta, cámbiele el nombre en Finanzas › Bancos y caja; si es otra, deje también en el archivo la fila de ' + f._otroNombre + '.');
        d.nombre = textoDato_(f.nombre, 60); d.moneda = usdt ? 'USDT' : 'COP'; d.tipo = tipo; d.gmf = !!gmf; d.nota = textoDato_(f.nota, 200);
        out.push('cuenta nueva en ' + (usdt ? 'USDT' : 'pesos') + (d.gmf ? ', cobra 4x1000' : '') + (vacio_(f.tipo) || norm_(f.tipo) === tipo ? '' : ', queda como ' + tipo));
      } else {
        if (!vacio_(c.activa) && !bool_(c.activa)) { d.activa = true; out.push('se vuelve a usar'); }
        if (!vacio_(f.moneda) && usdt !== (monedaCuenta_(c) === 'USDT')) throw err_('VALIDATION', 'En la app esa cuenta es en ' + (usdt ? 'pesos' : 'USDT') + '. Si es otra cuenta, póngale otro nombre.');
        if (!vacio_(f.tipo) && norm_(c.tipo) !== tipo) { d.tipo = tipo; out.push('tipo: ' + tipo); }
        if (gmf !== null && gmf !== bool_(c.gmf)) { d.gmf = gmf; out.push(d.gmf ? 'cobra 4x1000' : 'no cobra 4x1000'); }
        if (!vacio_(f.nota) && !cargaIgual_(f.nota, c.nota)) { d.nota = textoDato_(f.nota, 200); out.push('nota'); }
      }
      if (vacio_(f.saldo) && !(vacio_(f.fecha) && vacio_(f.tasa))) throw err_('VALIDATION', 'Falta el saldo que tenía ese día (0 si no tenía nada).');
      if (!vacio_(f.saldo)) {
        var saldo = bancosSaldo_(cargaNumero_(f.saldo, 'el saldo', 'Escriba solo el número (0 si no tiene nada).'), 'el saldo', usdt ? 'USDT' : 'COP'), fecha = cargaFecha_(f.fecha, 'del saldo');
        if (!fecha) throw err_('VALIDATION', 'Escriba la fecha de ese saldo.');
        if (!usdt && saldo > 0) cargaPesos_(f.saldo, 'el saldo', 1000); // "18,5" quería decir millones
        if (usdt && saldo > 0) cargaUsdt_(f.saldo, 'el saldo', CARGA_USDT_WALLET);
        if (usdt && saldo > 0 && vacio_(f.tasa)) throw err_('VALIDATION', 'Escriba a cuánto compró esos USDT.');
        var tasa = usdt && !vacio_(f.tasa) ? cargaTasa_(f.tasa) : 0;
        if (!c || num_(c.saldo_inicial) !== saldo || soloFecha_(c.fecha_saldo) !== fecha || (usdt && num_(c.tasa_inicial) !== tasa)) {
          d.saldo_inicial = saldo; d.fecha_saldo = fecha;
          if (usdt) d.tasa_inicial = tasa;
          out.push('saldo ' + (usdt ? formatoUsdt_(saldo) + ' a ' + formatoPesos_(tasa) : formatoPesos_(saldo)) + ' al empezar el ' + fechaTexto_(fecha) +
            (c && soloFecha_(c.fecha_saldo) ? ' (antes ' + (usdt ? formatoUsdt_(num_(c.saldo_inicial)) : formatoPesos_(c.saldo_inicial)) + ' al empezar el ' + fechaTexto_(c.fecha_saldo) + ')' : ''));
        }
      }
      if (out.length) accionGuardarCuenta_(d, usuario);
      if (out.length && c && !cargaIgual_(c.nombre, f.nombre)) out.unshift('en la app se llama ' + c.nombre);
      return out;
    });
    if (r.ok && !vacio_(f.saldo) && (vacio_(parametros_().fecha_saldos_iniciales) || r.valor.some(function (x) { return /^saldo /.test(x); }))) conSaldo = true;
  });
  if (!conSaldo) return; // si nada cambió, se respeta la fecha que se haya puesto en la app
  var saldos = saldosCuentas_(), nombradas = {};
  (hojas.cuentas || []).forEach(function (f) { var c = cargaDeFilaSinCodigo_('cuentas', f.nombre, hojas.cuentas); if (c) nombradas[c.id] = true; });
  var otras = filas_('cuentas').filter(function (c) { return (vacio_(c.activa) || bool_(c.activa)) && !nombradas[c.id] && saldos[c.id] && num_(saldos[c.id].saldo) !== 0; }).map(function (c) { var n = num_(saldos[c.id].saldo); return c.nombre + ', con ' + (monedaCuenta_(c) === 'USDT' ? formatoUsdt_(n) : formatoPesos_(n)); });
  if (otras.length) inf.avisos.push({ fila: '', que: otras.length === 1 ? 'Otra cuenta con plata' : 'Otras cuentas con plata', detalle: 'la app también tiene ' + otras.join('; ') + ', y este archivo no la' + (otras.length === 1 ? '' : 's') + ' trae. Si es la misma plata de una de este archivo, se contaría dos veces: deje solo una (borre aquí esa fila, o desactive la otra en Finanzas › Medios de pago)' });
  // el resumen del negocio empieza en la fecha de los saldos (si hay varias, en la más vieja: agregar después otra cuenta no lo mueve)
  var dia = filas_('cuentas').filter(function (c) { return (vacio_(c.activa) || bool_(c.activa)) && !vacio_(c.fecha_saldo); }).map(function (c) { return soloFecha_(c.fecha_saldo); }).sort()[0];
  if (dia && soloFecha_(parametros_().fecha_saldos_iniciales) !== dia) {
    var antes = parametros_().fecha_saldos_iniciales;
    fijarParametro_('fecha_saldos_iniciales', dia);
    registrarBitacora_(usuario.email, 'cargarDatos', 'parametros', 'fecha_saldos_iniciales', { valor: antes }, { valor: dia });
    inf.cambios.push({ fila: '', que: 'Resumen del negocio', detalle: 'cuenta desde el ' + fechaTexto_(dia) });
    var conFecha = filas_('cuentas').filter(function (c) { return nombradas[c.id] && !vacio_(c.fecha_saldo); }); // las de este archivo
    var deEse = conFecha.filter(function (c) { return soloFecha_(c.fecha_saldo) === dia; }), despues = conFecha.filter(function (c) { return deEse.indexOf(c) === -1; });
    if (deEse.length && despues.length) inf.avisos.push({ fila: '', que: 'Fecha de los saldos', detalle: cargaVarios_(deEse.map(function (c) { return c.nombre; }), 3) + (deEse.length === 1 ? ' tiene' : ' tienen') + ' el saldo del ' + fechaTexto_(dia) + ', y ' + cargaVarios_(despues.map(function (c) { return c.nombre + ' el del ' + fechaTexto_(c.fecha_saldo); }), 3) +
      '. El resumen del negocio contaría desde la más vieja: si todos son del mismo corte, póngales la misma fecha' });
  }
}

// ---------- Mi negocio, reglas de precio y préstamo ----------

function cargaNegocio_(filas, inf, usuario) {
  var v = {};
  filas.forEach(function (f) { if (!vacio_(f.valor)) v[f.clave] = f; });
  function valor(k) { return v[k] ? v[k].valor : ''; }
  function filasDe(claves) { return claves.filter(function (k) { return v[k]; }).map(function (k) { return v[k].fila; }).join(', '); }

  var campos = [['nombre', 'nombre'], ['documento', 'NIT o cédula'], ['direccion', 'dirección'], ['ciudad', 'ciudad'], ['telefono', 'teléfono'], ['correo', 'correo'], ['condiciones', 'garantía y condiciones']];
  if (campos.some(function (c) { return v[c[0]]; })) {
    cargaFila_(inf, filasDe(campos.map(function (c) { return c[0]; })), 'Datos de su negocio', function () {
      var hoy = accionGetEmpresa_(), d = {}, out = [];
      campos.forEach(function (c) {
        d[c[0]] = v[c[0]] ? String(valor(c[0])).trim() : hoy[c[0]];
        if (String(d[c[0]]) !== String(hoy[c[0]])) out.push(c[1] + (c[0] === 'condiciones' ? '' : ': ' + d[c[0]]));
      });
      if (out.length) accionGuardarEmpresa_(d, usuario);
      return out;
    });
  }
  [['margen', 'Margen general', 'general', 'margen_general'], ['ganancia_minima', 'Ganancia mínima protegida', 'proteccion', 'proteccion']].forEach(function (x) {
    if (!v[x[0]]) return;
    cargaFila_(inf, v[x[0]].fila, x[1], function () {
      var m = cargaMargen_(valor(x[0])), p = parametros_();
      if (norm_(p[x[3] + '_tipo']) === m.tipo && num_(p[x[3] + '_valor']) === m.valor) return [];
      var d = {}; d[x[2]] = { tipo: m.tipo, valor: m.valor };
      if (x[2] === 'proteccion') d.proteccion.modo = parametroTexto_('proteccion_modo', 'bloquear_asistente');
      accionGuardarMargenes_(d, usuario);
      return [cargaMargenTexto_(m)];
    });
  });
  if (v.plazo) {
    cargaFila_(inf, v.plazo.fila, 'Plazo de crédito', function () {
      var n = Math.round(cargaNumero_(valor('plazo'), 'el plazo', 'Escriba solo el número de días.'));
      if (n === parametroNum_('plazo_credito', 15)) return [];
      accionGuardarParametros_({ valores: { plazo_credito: n } }, usuario);
      return [n + ' días'];
    });
  }
  var delPrestamo = filasDe(CARGA_JUNTAS_PRESTAMO.concat(['prestamo_capital', 'prestamo_tasa']));
  if (delPrestamo) cargaFila_(inf, delPrestamo, 'Préstamo', function () { return cargaPrestamo_(valor, usuario, v); });
}

/** Pone al día el único préstamo activo. "Hasta qué mes pagó intereses" = desde el mes siguiente se vuelven a contar. */
function cargaPrestamo_(valor, usuario, v) {
  var vivos = filas_('prestamos').filter(function (p) { return vacio_(p.activo) || bool_(p.activo); });
  if (vivos.length !== 1) throw err_('VALIDATION', vivos.length ? 'Hay varios préstamos: ajústelos en Finanzas › Plan de capital.' : 'No hay ningún préstamo creado: agréguelo en Finanzas › Plan de capital.');
  // Se parte de lo que muestra la app. debia: lo que quedó debiendo después de los pagos de ese día (la columna de la hoja es antes de ellos).
  var p = vivos[0], x = prestamosDetalle_(p, prestamosContexto_()), debia = Math.max(x.interes_inicial, 0), out = [];
  var d = { id: p.id, nombre: p.nombre, acreedor_id: p.acreedor_id, capital: x.capital, saldo_capital: x.saldo_capital, tasa_mensual: x.tasa_mensual, fecha_inicio: x.fecha_inicio };
  /** Un pago registrado en la app después de escribir el archivo ya bajó lo que se debe: lo escrito antes lo desharía. */
  function sinPagosDespues(k) {
    if (filas_('pagos_prestamo').some(function (y) { return String(y.prestamo_id) === String(p.id) && !anulado_(y) && String(y.creado) > String(v[k]._visto || ''); })) {
      throw err_('VALIDATION', 'Después de hacer este archivo se registraron pagos de ese préstamo en la app, donde hoy debe ' + formatoPesos_(x.saldo_capital) + ' de capital. Si el capital o el interés es otro, ajústelo en Finanzas › Plan de capital.');
    }
  }
  var mes = cargaMes_(valor('prestamo_mes')), desde = cargaFecha_(valor('prestamo_fecha'), 'del préstamo'), debeInteres = !vacio_(valor('prestamo_interes'));
  if (desde && !mes && !debeInteres && desde.slice(0, 7) < hoyISO_().slice(0, 7)) throw err_('VALIDATION', 'Diga también hasta qué mes pagó los intereses, o cuánto interés debe hoy: si no, se contarían todos desde el ' + fechaTexto_(desde) + '.');
  if (mes && !debeInteres && cargaMesSiguiente_(mes) > hoyISO_().slice(0, 7)) throw err_('VALIDATION', 'Ese mes todavía no ha terminado. Escriba el último mes que ya terminó y registre el pago de este mes en Finanzas › Plan de capital.');
  var interes = debeInteres ? cargaPesos_(valor('prestamo_interes'), 'el interés que debe hoy', 10000, { cero: true, ayuda: 'Escriba solo el número (0 si no debe).' }) : 0;
  // con el interés que debe hoy, los nuevos se cuentan desde hoy; con el último mes pagado, desde el mes siguiente
  var inicio = debeInteres ? hoyISO_() : mes ? cargaMesSiguiente_(mes) + '-01' : desde;
  if (debeInteres && interes === debia && d.fecha_inicio) inicio = d.fecha_inicio; // ya estaba cargado
  if (inicio && inicio !== d.fecha_inicio) { d.fecha_inicio = inicio; out.push('los intereses se cuentan desde el ' + fechaTexto_(inicio)); }
  if (mes && !debeInteres && debia) { d.interes_inicial = 0; out.push('sin intereses atrasados'); }
  var tiene = desde ? 'lo tiene desde el ' + fechaTexto_(desde) : '';
  if (tiene && norm_(p.nota).indexOf(tiene) === -1) { d.nota = [p.nota, tiene].filter(function (x) { return !vacio_(x); }).join(' · '); out.push(tiene); }
  if (!vacio_(valor('prestamo_capital'))) {
    var c = cargaPesos_(valor('prestamo_capital'), 'el capital que debe hoy', 100000, { cero: true });
    if (c !== d.saldo_capital) { sinPagosDespues('prestamo_capital'); d.saldo_capital = c; if (c > d.capital) d.capital = c; out.push('debe ' + formatoPesos_(c) + ' de capital'); }
  }
  if (debeInteres && interes !== debia) { sinPagosDespues('prestamo_interes'); d.interes_inicial = interes; out.push('interés atrasado ' + formatoPesos_(interes)); }
  if (!vacio_(valor('prestamo_tasa'))) {
    var t = cargaNumero_(valor('prestamo_tasa'), 'la tasa mensual', 'Escriba solo el número, por ejemplo 3 %.');
    if (t >= 0.5) t = redondear_(t / 100, 6); // "3 %" o 3 → 0,03
    if (!(t > 0 && t < 0.2)) throw err_('VALIDATION', 'Revise la tasa mensual del préstamo.');
    if (t !== d.tasa_mensual) { d.tasa_mensual = t; out.push('tasa ' + String(redondear_(t * 100, 2)).replace('.', ',') + ' % mensual'); }
  }
  if (out.length) accionGuardarPrestamo_(d, usuario);
  return out;
}

/** "noviembre 2026", "nov-26", "nov", "11/2026", "2026-11-30" → '2026-11' ('' si está vacío). */
function cargaMes_(v) {
  if (vacio_(v)) return '';
  var s = norm_(v).replace(/(\d)\.(?=\d{3}\b)/g, '$1'), hoy = hoyISO_(), m, este = +hoy.slice(0, 4);
  function anio(t) { return t.length > 2 ? t : +('20' + t) <= este && +t >= este % 100 - 10 ? '20' + t : ''; } // "nov 30" es el día 30, no el año 2030; "5/11" tampoco es mayo de 2011
  if ((m = s.match(/(\d{4})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2);
  if ((m = s.match(/(\d{1,2})[\/. -]+(\d{4}|\d{2})$/)) && +m[1] >= 1 && +m[1] <= 12 && anio(m[2])) return anio(m[2]) + '-' + ('0' + m[1]).slice(-2);
  var cuales = MESES_CORTOS.filter(function (x) { return new RegExp('\\b' + x).test(s); }), i = MESES_CORTOS.indexOf(cuales[0]);
  if (cuales.length !== 1) throw cargaNoEntiendo_('hasta qué mes pagó los intereses', v, 'Escríbalo así: noviembre 2026. Si no ha pagado ninguno, déjelo vacío y escriba cuánto interés debe hoy.');
  s = s.slice(s.search(new RegExp('\\b' + MESES_CORTOS[i]))); // el año va después del mes: "30 de noviembre" no es 2030
  m = s.match(/\d{4}/) || s.match(/\d{2}/);
  return ((m && anio(m[0])) || (hoy.slice(5, 7) >= ('0' + (i + 1)).slice(-2) ? String(este) : String(este - 1))) + '-' + ('0' + (i + 1)).slice(-2);
}
function cargaMesSiguiente_(mes) {
  var a = +mes.slice(0, 4), m = +mes.slice(5, 7) + 1;
  if (m > 12) { m = 1; a++; }
  return a + '-' + ('0' + m).slice(-2);
}

// ---------- Clientes y proveedores ----------

function cargaClientes_(filas, inf, usuario, hojas) {
  filas.forEach(function (f) {
    cargaFila_(inf, f.fila, f.nombre || (buscar_('terceros', 'id', f.id) || {}).nombre || f.id, function () {
      var t = vacio_(f.id) ? cargaDeFilaSinCodigo_('terceros', f.nombre, hojas.clientes) : exigir_('terceros', f.id, 'el cliente de esa fila'), d = t ? { id: t.id } : {}, out = [];
      if (!t) {
        if (vacio_(f.nombre)) throw err_('VALIDATION', 'Falta el nombre.');
        d.nombre = textoDato_(f.nombre, 80).toUpperCase();
        d.tipo = ['cliente', 'proveedor'].filter(function (x) { return norm_(f.tipo).indexOf(x) !== -1; }).join(',') || 'cliente';
        out.push(d.tipo.replace(',', ' y ') + ' nuevo');
      } else if (!vacio_(t.activo) && !bool_(t.activo)) {
        if (!vacio_(f.igual_a)) return []; // ya se había unido con el otro
        throw err_('VALIDATION', 'Ese cliente ya no está activo en la app. Si se unió con otro, escriba el dato en la fila del que quedó.');
      } else if (!vacio_(f.id) && !vacio_(f.nombre) && !cargaIgual_(f.nombre, t.nombre)) { d.nombre = textoDato_(f.nombre, 80).toUpperCase(); out.push('nombre: ' + d.nombre); }
      function dato(campo, etiqueta, v) {
        if (vacio_(v)) return;
        v = textoDato_(v, 200);
        if (t && cargaIgual_(t[campo], v)) return;
        d[campo] = v; out.push(etiqueta + ' ' + v);
      }
      if (/\d/.test(f.telefono)) dato('telefono_whatsapp', 'WhatsApp', tercerosTelefono_(f.telefono)); // "no tiene" no es un número: se deja como está
      dato('documento', 'documento', f.documento); dato('ciudad', 'ciudad', f.ciudad); dato('direccion', 'dirección', f.direccion);
      var plazo = vacio_(f.plazo) ? 0 : cargaNumero_(f.plazo, 'el plazo', 'Escriba solo el número de días.');
      if (!vacio_(f.plazo) && plazo < 1) throw err_('VALIDATION', 'El plazo debe ser de 1 día o más. Si lo deja vacío, usa el general.');
      if (plazo && (!t || num_(t.plazo_dias) !== plazo)) { d.plazo_dias = plazo; out.push('plazo ' + plazo + (plazo === 1 ? ' día' : ' días')); }
      if (!vacio_(f.margen_pct) && !vacio_(f.margen_cop)) throw err_('VALIDATION', 'Tiene margen en % y en pesos: deje solo uno y borre el otro.');
      var m = !vacio_(f.margen_pct) ? cargaMargen_(/%/.test(f.margen_pct) || num_(f.margen_pct) < 1 ? f.margen_pct : f.margen_pct + '%') : null;
      if (!vacio_(f.margen_cop)) {
        var enPesos = cargaNumero_(f.margen_cop, 'el margen en pesos');
        if (/%/.test(f.margen_cop) || (enPesos > 0 && enPesos < 1)) throw err_('VALIDATION', 'Ese margen está en %: escríbalo en la columna "Margen %".'); // "5 %" en una celda de número queda 0,05
        m = margenDato_('cop', enPesos);
        if (m.valor > 0 && m.valor < 1000) throw err_('VALIDATION', 'Revise el margen en pesos: ' + formatoPesos_(m.valor) + ' por equipo es muy poco. Escríbalo completo, con todos los ceros.');
      }
      if (m && (!t || norm_(t.margen_tipo) !== m.tipo || num_(t.margen_valor) !== m.valor)) { d.margen_tipo = m.tipo; d.margen_valor = m.valor; out.push('margen ' + cargaMargenTexto_(m)); }
      if (!vacio_(f.igual_a)) d.confirmar_repetido = true; // ya dijo que es la misma persona: puede traer el mismo WhatsApp o documento del otro
      if (out.length && t && vacio_(f.id) && !cargaIgual_(f.nombre, t.nombre)) out.unshift('en la app se llama ' + t.nombre);
      if (out.length) t = accionGuardarTercero_(d, usuario);
      if (!vacio_(f.igual_a)) {
        var unido = cargaPorNombre_('terceros', f.igual_a, function (x) { return !terceroActivo_(x) && norm_(x.nota).indexOf('unido a ' + norm_(t.nombre) + ' el ') === 0; });
        var otro = /^TE-\d+$/i.test(String(f.igual_a).trim()) ? exigir_('terceros', String(f.igual_a).trim().toUpperCase(), 'el otro cliente') : unido ? t : cargaTercero_(f.igual_a, 'el cliente'); // los dos se señalaron entre sí: con uno basta
        if (!terceroActivo_(otro)) otro = cargaSeLlamaba_('terceros', otro.nombre) || otro; // ese código ya se había unido: vale el que quedó
        if (otro.id !== t.id) {
          var nombre = otro.nombre;
          accionUnirTerceros_({ id: otro.id, repetidos: [t.id], confirmar_unir: true }, usuario);
          out.push('se une con ' + nombre);
        }
      }
      return out;
    });
  });
}

// ---------- Equipos que llegaron ----------

/** Bodega propia por su nombre o por el que tenía antes; basta una parte si no hay duda ("Norte"). */
function cargaBodega_(nombre) {
  var n = norm_(nombre), propias = filas_('bodegas').filter(function (b) { return (vacio_(b.activa) || bool_(b.activa)) && tipoBodega_(b.tipo) !== 'consignacion'; });
  var exacta = propias.filter(function (b) { return norm_(b.nombre) === n; }), parte = n ? propias.filter(function (b) { return norm_(b.nombre).indexOf(n) !== -1; }) : propias;
  var antes = n && !exacta.length ? cargaSeLlamaba_('bodegas', nombre) : null, suya = antes ? propias.filter(function (b) { return String(b.id) === String(antes.id); })[0] : null;
  var b = exacta[0] || suya || (parte.length === 1 ? parte[0] : null);
  if (!b) throw err_('VALIDATION', (n ? 'No encuentro la bodega "' + textoDato_(nombre, 60) + '"' : 'Diga en qué bodega quedó') + ': ' + propias.map(function (x) { return x.nombre; }).join(' o ') + '.');
  return b;
}

/** El IMEI es de otro modelo o de otra capacidad: casi siempre está mal copiado. El color, la batería y lo que la fila no diga no se miran. */
function cargaMismoEquipo_(e, texto, imei) {
  function claves(x) { // "iphone17promax 256 GB", "17 pm 256" y "17 max 256" dicen lo mismo
    var s = norm_(x).replace(/\b(4|6|8|12|16|18|24) *gb\b/g, ' ').replace(/(\d) *gb\b/g, '$1').replace(/(\d) +tb\b/g, '$1tb'); // 8 o 16 GB son la memoria de un Mac
    s = s.replace(/\b(iphone|ip)(?=\d)/g, '$1 ').replace(/(\d)(?=(pro|pm|plus|mini|air|max)(max)?\b)/g, '$1 ').replace(/\b(pro ?max|pm|p\.? ?max|max)\b/g, 'pro max');
    return s.replace(/\b(1\d) e\b/g, '$1e').split(/[^a-z0-9+]+/);
  }
  function faltan(a, b, cual) { return a.some(function (t) { return cual.test(t) && b.indexOf(t) === -1; }); }
  var p = buscar_('productos', 'id', e.producto_id), dice = claves(texto), es = claves(p ? [p.modelo, p.capacidad].join(' ') : ''), version = /^(pro|max|plus|mini|air|ultra)$/;
  var numero = /^(([4-9]|1\d)[a-z]{0,2}|32|64|128|256|360|512|\dtb|[a-wyz]\d{1,2})$/; // modelo o capacidad: "87%", "1 equipo", "x2" o "5G" no lo son
  if (!p || !/\d/.test(dice.join('')) || !/\d/.test(es.join(''))) return;
  if (faltan(dice, es, version) || faltan(es, dice, version) || (faltan(dice.filter(function (t) { return !/^[45]g$/.test(t); }), es, numero) && faltan(es, dice, /\d/))) {
    throw err_('VALIDATION', 'En la app el IMEI ' + imei + ' es de un ' + nombreProducto_(p) + ' y la fila dice "' + textoDato_(texto, 60) + '". Revise el IMEI; si es ese equipo, escríbalo como está en la app.');
  }
}
/** Ese IMEI ya entró y el archivo lo trae en dos filas: casi siempre una lo tiene mal copiado, y callarlo sería un equipo menos. */
function cargaRepetido_(f, todas) {
  var otra = (todas || []).filter(function (x) { return String(x.fila) !== String(f.fila) && normImei_(x.imei) === normImei_(f.imei); })[0];
  if (otra) throw err_('VALIDATION', 'El IMEI ' + f.imei + ' ya está en la fila ' + otra.fila + '. Si es otro equipo, corrija el IMEI; si es el mismo, deje una sola fila.');
}
/** Lo que se le nota a un IMEI mal copiado ('' si se ve bien): no tiene 15 números, o el último no es el que sale de los otros 14. Solo avisa: el que manda es el que está en la caja. */
function cargaImeiRaro_(cod) {
  if (!/^\d+$/.test(cod)) return '';
  if (cod.length !== 15) return 'tiene ' + cod.length + ' números y lo normal son 15';
  for (var i = 0, suma = 0; i < 15; i++) { var n = Number(cod.charAt(i)) * (i % 2 ? 2 : 1); suma += n > 9 ? n - 9 : n; }
  return suma % 10 ? 'parece tener un número mal copiado' : '';
}
function cargaBateria_(v) {
  var n = vacio_(v) ? '' : cargaNumero_(v, 'la batería');
  return n > 0 && n <= 1 ? redondear_(n * 100, 0) : n; // "85%" en una celda de número queda 0,85
}
/** ¿La app ya dice de ese equipo lo que ahora dice la fila? El costo y el pedido se miran aparte. */
function cargaEquipoDice_(e, f, col) {
  if (vacio_(f[col])) return true;
  if (col === 'que') return cargaJunto_(nombreProducto_(buscar_('productos', 'id', e.producto_id))) === cargaJunto_(f.que);
  if (col === 'bodega') return String(cargaBodega_(f.bodega).id) === String(e.bodega_id);
  if (col === 'proveedor') return String(cargaTercero_(f.proveedor, 'el proveedor').id) === String(e.proveedor_id);
  if (col === 'fecha') return cargaFecha_(f.fecha, 'de llegada') === soloFecha_(e.fecha_ingreso);
  if (col === 'procedencia') return cargaIgual_(f.procedencia, e.procedencia);
  if (col === 'color') return cargaIgual_(f.color, colorDe_(e, buscar_('productos', 'id', e.producto_id)));
  return col !== 'bateria' || num_(cargaBateria_(f.bateria)) === num_(e.bateria_pct);
}
/** El color que va con el equipo: '' si no lo dicen o si ya es ese. Cuando el producto ya trae color en su nombre, manda el del producto. */
function cargaColor_(v, producto, tiene) {
  var color = textoDato_(v, 40).toUpperCase();
  if (!color || cargaIgual_(color, tiene)) return '';
  if (producto && !vacio_(producto.color)) throw err_('VALIDATION', 'El color de ese equipo sale de su producto (' + nombreProducto_(producto) + '). Si es otro, cámbiele el producto en Inventario, en la ficha del equipo.');
  return color;
}
function cargaNuevos_(filas, inf, usuario, hojas) {
  filas.forEach(function (f) {
    cargaFila_(inf, f.fila, [f.que, f.imei].filter(function (x) { return !vacio_(x); }).join(' · '), function () {
      var cod = normImei_(f.imei);
      if (!cod) throw err_('VALIDATION', 'Falta el IMEI o el serial.');
      var cambios = f._cambios || [], ya = equipoPorImei_(cod);
      if (!ya && cambios.length && !cambios.some(function (c) { return c.col === 'imei'; })) ya = cargaTeniaImei_(cod); // entró por este archivo y le corrigieron el IMEI en la app
      if (ya) {
        cargaRepetido_(f, hojas.nuevos);
        cargaMismoEquipo_(ya, f.que, f.imei);
        cambios = cambios.filter(function (c) { return !cargaEquipoDice_(ya, f, c.col); });
        var deFicha = cambios.filter(function (c) { return c.col === 'color' || c.col === 'bateria'; }), ficha = {};
        if (cambios.length > deFicha.length) throw cargaCorrigio_('nuevos', cambios.filter(function (c) { return deFicha.indexOf(c) === -1; }));
        deFicha.forEach(function (c) { ficha[c.col] = f[c.col]; }); // esos dos sí se pueden completar por aquí
        if (vacio_(f.pedido)) return cargaFicha_(ya, ficha, usuario).concat(cargaCosto_(ya, f, usuario));
        if (vacio_(ya.pedido_linea_id)) throw err_('VALIDATION', 'Ese equipo ya está en la app, sin pedido. Únalo en Compras › Pedidos USDT, en el detalle del pedido.');
        var suyo = buscar_('pedidos', 'id', (buscar_('pedido_lineas', 'id', ya.pedido_linea_id) || {}).pedido_id), dice = cargaPedidoPorNumero_(f.pedido);
        if (suyo && (!dice || String(dice.id) !== String(suyo.id))) throw err_('VALIDATION', 'Ese equipo ya está en la app, en el pedido ' + suyo.numero + '. Si es de otro, cámbielo en Compras › Pedidos USDT.');
        var otroCosto = ['costo_usdt', 'costo_cop'].some(function (c) { return !vacio_(f[c]) && cargaNumero_(f[c], 'el costo') !== num_(ya[c]); });
        if (suyo && otroCosto && (!f._cambios || f._cambios.some(function (c) { return /^costo/.test(c.col); }))) throw err_('VALIDATION', 'El costo de ese equipo sale del pedido ' + suyo.numero + '. Si es otro, cámbielo en Compras › Pedidos USDT.');
        return cargaFicha_(ya, ficha, usuario);
      }
      if (f._corrige && f._corrige.col === 'imei' && equipoPorImei_(f._corrige.era)) throw cargaCorrigio_('nuevos', cambios);
      var b = cargaBodega_(f.bodega), fecha = cargaFecha_(f.fecha, 'de llegada'), out = ['llega a ' + b.nombre];
      var d = { bodega_id: b.id, procedencia: vacio_(f.procedencia) ? 'nuevo' : textoDato_(f.procedencia, 20), bateria_pct: cargaBateria_(f.bateria), nota: textoDato_(f.nota, 200) };
      if (/^\d{14,16}$/.test(cod)) d.imei = cod; else d.serie = cod;
      if (cargaImeiRaro_(cod)) out.push('revise el IMEI ' + cod + ': ' + cargaImeiRaro_(cod));
      if (vacio_(f.que)) throw err_('VALIDATION', 'Diga qué equipo es.');
      var prod = cargaProducto_(f.que, out, usuario), color = cargaColor_(f.color, prod, prod.color);
      if (!vacio_(f.pedido)) {
        var p = cargaPedidoPorNumero_(f.pedido);
        if (!p) throw err_('VALIDATION', 'No encuentro el pedido "' + textoDato_(f.pedido, 40) + '". Escríbalo igual que en la hoja Pedidos.');
        if (!vacio_(f.proveedor) && String(cargaTercero_(f.proveedor, 'el proveedor').id) !== String(p.proveedor_id)) throw err_('VALIDATION', 'El pedido ' + p.numero + ' es de ' + cargaNombreDe_(p.proveedor_id) + ' y la fila dice ' + textoDato_(f.proveedor, 60) + '. Revise el pedido o el proveedor.');
        var l = filas_('pedido_lineas').filter(function (x) { return String(x.pedido_id) === String(p.id) && String(x.producto_id) === String(prod.id) && !bool_(x.anulada) && num_(x.recibidos) < num_(x.cantidad); })[0];
        if (!l) throw err_('VALIDATION', 'El pedido ' + p.numero + ' no tiene pendiente ningún ' + nombreProducto_(prod) + '.');
        d.pedido_linea_id = l.id; // su costo y su proveedor salen del pedido
        out.push('del pedido ' + p.numero + (vacio_(f.costo_usdt) && vacio_(f.costo_cop) ? '' : ' (su costo sale del pedido)'));
      } else {
        if (!vacio_(f.proveedor)) d.proveedor_id = cargaProveedor_(f.proveedor, usuario);
        if (!vacio_(f.costo_usdt) && !vacio_(f.costo_cop)) throw err_('VALIDATION', 'Escriba el costo en USDT o en pesos, no los dos.');
        if (!vacio_(f.costo_usdt)) {
          if (vacio_(f.tasa)) throw err_('VALIDATION', 'Escriba la tasa a la que pagó esos USDT.');
          d.costo_usdt = cargaUsdt_(f.costo_usdt, 'el costo', CARGA_USDT_EQUIPO); d.tasa = cargaTasa_(f.tasa);
          out.push('costó ' + formatoUsdt_(d.costo_usdt) + ' a ' + formatoPesos_(d.tasa));
        } else if (!vacio_(f.costo_cop)) { d.costo_cop = cargaPesos_(f.costo_cop, 'el costo', CARGA_PESOS_EQUIPO); out.push('costó ' + formatoPesos_(d.costo_cop)); }
        else if (!vacio_(f.tasa)) throw cargaSoloTasa_();
        else out.push('sin costo: complételo después');
      }
      d.producto_texto = nombreProducto_(prod);
      var e = accionRecibirEquipo_(d, usuario);
      if (fecha && fecha !== hoyISO_()) actualizar_('equipos', buscar_('equipos', 'id', e.id), { fecha_ingreso: fecha });
      if (color) { productoSinValor_(color); actualizar_('equipos', buscar_('equipos', 'id', e.id), { color: color }); out.push('color ' + color); }
      return out.concat(cargaNota_(f.nota, 'la ve el asistente'), cargaSigueLoDeAntes_(f, function (era) { return normImei_(era('imei')) !== cod && equipoPorImei_(era('imei')); }));
    });
  });
}

// ---------- Equipos: costo y dónde están ----------

/** Tasa con la que se compró un equipo, según su costo en USDT y en pesos. */
function cargaTasaDe_(e) { return num_(e.costo_usdt) > 0 && num_(e.costo_cop) > 0 ? redondear_(num_(e.costo_cop) / num_(e.costo_usdt), 2) : 0; }

/** Costo de un equipo que ya está: en USDT con su tasa, o en pesos. Devuelve el cambio en palabras (vacío = ya era ese). */
function cargaCosto_(e, f, usuario) {
  var d = { ids: [e.id] }, out = [], antes = pesos_(e.costo_cop) > 0 ? ' (antes ' + formatoPesos_(e.costo_cop) + ')' : '';
  if (!vacio_(f.costo_usdt) && !vacio_(f.costo_cop)) throw err_('VALIDATION', 'Escriba el costo en USDT o en pesos, no los dos.');
  if (!vacio_(f.costo_usdt)) {
    d.costo_usdt = cargaUsdt_(f.costo_usdt, 'el costo', CARGA_USDT_EQUIPO);
    var igual = num_(e.costo_usdt) === d.costo_usdt;
    if (vacio_(f.tasa) && !igual) throw err_('VALIDATION', 'Escriba la tasa a la que pagó esos USDT.');
    if (!vacio_(f.tasa)) d.tasa = cargaTasa_(f.tasa);
    if (!igual || (d.tasa && d.tasa !== cargaTasaDe_(e))) out.push('costo ' + formatoUsdt_(d.costo_usdt) + ' a ' + formatoPesos_(d.tasa) + antes);
  } else if (!vacio_(f.costo_cop)) {
    d.costo_cop = cargaPesos_(f.costo_cop, 'el costo', CARGA_PESOS_EQUIPO);
    if (pesos_(e.costo_cop) !== d.costo_cop) out.push('costo ' + formatoPesos_(d.costo_cop) + antes);
  } else if (!vacio_(f.tasa)) throw cargaSoloTasa_();
  if (out.length) {
    d.confirmar_costo = true; // la vista previa ya mostró el costo anterior y el nuevo
    var r = accionGuardarCosto_(d, usuario);
    if (r && r.omitidos && r.omitidos.length) throw err_('VALIDATION', r.omitidos[0].motivo);
  }
  return out;
}
/** Dónde está un equipo, en palabras: "disponible en BODEGA NORTE", "vendido en la factura 0007, a nombre de ALFA". */
function cargaEstaEn_(e) {
  var estado = estadoEquipo_(e.estado), b = buscar_('bodegas', 'id', e.bodega_id), l = estado === 'vendido' ? buscar_('venta_lineas', 'id', e.venta_linea_id) : null, v = l && buscar_('ventas', 'id', l.venta_id);
  if (estado === 'vendido') return 'vendido' + (v ? ' en la factura ' + v.numero + ', a nombre de ' + cargaNombreDe_(v.cliente_id) : '');
  return ({ disponible: 'disponible', consignado: 'en consignación', reparacion: 'en servicio técnico' }[estado] || estado) + (b ? ' en ' + b.nombre : '');
}
/** El IMEI, el color o la batería que en la app faltan o quedaron mal. Se corrigen en la ficha del equipo, con las reglas de allá. Devuelve los cambios en palabras. */
function cargaFicha_(e, f, usuario) {
  var d = { id: e.id }, out = [], cod = normImei_(f.imei_nuevo), tenia = String(vacio_(e.imei) ? e.serie : e.imei), p = buscar_('productos', 'id', e.producto_id), color = colorDe_(e, p), otro = cargaColor_(f.color, p, color);
  if (cod && cod !== normImei_(e.imei) && cod !== normImei_(e.serie)) {
    var repetido = equipoPorImei_(cod);
    if (repetido) throw err_('VALIDATION', 'El IMEI ' + cod + ' ya está en la app en otro equipo, que hoy está ' + cargaEstaEn_(repetido) + '. Entonces este quedó repetido: ábralo en Inventario, toque "Sacar del inventario" y elija "Se registró por error"' +
      (pesos_(e.costo_cop) > 0 && !pesos_(repetido.costo_cop) ? '. Al otro póngale el costo: ' + formatoPesos_(e.costo_cop) : '') + '.');
    d.imei = cod;
    if (!/^\d{14,16}$/.test(cod)) d.serie = cod; // es de los que solo tienen serial
    else if (normImei_(e.serie) === normImei_(e.imei)) d.serie = '';
    out.push('IMEI ' + cod + ' (antes ' + tenia + ')');
    if (cargaImeiRaro_(cod)) out.push('revise el IMEI ' + cod + ': ' + cargaImeiRaro_(cod));
  }
  if (otro) { d.color = otro; out.push('color ' + otro + (color ? ' (antes ' + color + ')' : '')); }
  if (!vacio_(f.bateria) && num_(cargaBateria_(f.bateria)) !== num_(e.bateria_pct)) {
    d.bateria_pct = cargaBateria_(f.bateria);
    out.push('batería ' + d.bateria_pct + ' %' + (num_(e.bateria_pct) > 0 ? ' (antes ' + num_(e.bateria_pct) + ' %)' : ''));
  }
  if (out.length) accionEditarEquipo_(d, usuario);
  return out;
}
function cargaEquipos_(filas, inf, usuario, hojas) {
  var ventas = {}, entregas = {}, cerradas = {}; // los que están en consignación salen también en la hoja Consignación: allá se dice qué pasó y ya se hizo
  (hojas.ventas || []).forEach(function (v) { ventas[normImei_(v.imei)] = true; });
  (hojas.entregas || []).forEach(function (v) { entregas[normImei_(v.imei)] = true; });
  (hojas.consignaciones || []).forEach(function (f) { var c = buscar_('consignaciones', 'id', f.id); if (c && consigEstado_(c) !== 'en_consignacion') cerradas[c.equipo_id] = true; });
  filas.forEach(function (f) {
    cargaFila_(inf, f.fila, f.que || f.id, function () {
      var e = cargaDeFila_('equipos', f.id, 'el equipo de esa fila', 'Un equipo que no estaba en la app va en la hoja "Equipos nuevos".');
      cargaMismaFila_(f.imei, vacio_(e.imei) ? e.serie : e.imei, 'IMEI', e);
      var out = cargaFicha_(e, f, usuario).concat(cargaCosto_(e, f, usuario));
      var donde = cargaOpcion_(f.donde, { disponible: /disponible|bodega/, servicio: /servicio|tecnico/, consignacion: /consigna/, vendido: /^(?!.*\bantes\b).*vendi/, antes: /^(?=.*vendi).*\bantes\b/, baja: /perdid|danad|robad/ }, 'dónde está hoy',
        'Escriba "Disponible en bodega", "En servicio técnico", "En consignación", "Ya se vendió", "Se vendió antes de la app" o "Perdido o dañado".'), estado = estadoEquipo_(buscar_('equipos', 'id', e.id).estado);
      var decia = { disponible: 'disponible', 'en consignacion': 'consignado', 'en servicio tecnico': 'reparacion' }[norm_(f.estado)], cambio = decia && decia !== estado ? ['revise: el archivo dice que en la app está "' + f.estado + '", pero hoy está ' + cargaEstaEn_(buscar_('equipos', 'id', e.id)) + '. Si todavía lo tiene, borre esta fila'] : [];
      if (donde === 'consignacion' && cerradas[e.id]) donde = '';
      if (donde && donde !== 'consignacion' && estado === 'consignado') throw err_('VALIDATION', 'En la app está entregado en consignación. Dígalo en la hoja Consignación ("' + (donde === 'vendido' || donde === 'antes' ? 'Lo vendió' : 'Lo devolvió') + '").');
      if (donde && donde !== 'vendido' && donde !== 'antes' && estado === 'vendido') throw err_('VALIDATION', cerradas[e.id] ? 'En la hoja Consignación dice que lo vendió: escriba lo mismo en las dos hojas.' : 'En la app ya está vendido. Si volvió, anule o devuelva esa factura.');
      if (donde === 'disponible' && estado !== 'disponible') {
        accionCambiarEstadoEquipos_({ ids: [e.id], estado: 'disponible' }, usuario); out.push('queda disponible');
      } else if (donde === 'servicio' && estado !== 'reparacion') {
        accionCambiarEstadoEquipos_({ ids: [e.id], estado: 'reparacion', motivo: textoDato_(f.nota, 200) }, usuario); out = out.concat('pasa a servicio técnico', cargaNota_(f.nota, 'la ve el asistente'));
      } else if (donde === 'consignacion' && estado !== 'consignado') {
        if (entregas[normImei_(e.imei)] || entregas[normImei_(e.serie)]) return out; // se entrega en la hoja que sigue
        throw err_('VALIDATION', 'Falta decir a quién se lo entregó y a qué precio: escríbalo en la hoja "Consignación nueva" o hágalo en Cartera › Consignación › Entregar.');
      } else if (donde === 'vendido' && estado !== 'vendido' && !ventas[normImei_(e.imei)] && !ventas[normImei_(e.serie)]) {
        throw err_('VALIDATION', 'Escriba esa venta en la hoja "Facturas nuevas" (cliente, IMEI y precio). Si fue antes de empezar con la app, escriba "Se vendió antes de la app".');
      } else if (donde === 'antes' && estado !== 'vendido' && estado !== 'anulado') { // no es una venta de ahora ni una pérdida: nunca debió estar en el inventario
        if (ventas[normImei_(e.imei)] || ventas[normImei_(e.serie)]) throw err_('VALIDATION', 'Dice que se vendió antes de la app, pero también está en la hoja "Facturas nuevas". Deje solo una de las dos.');
        accionCambiarEstadoEquipos_({ ids: [e.id], estado: 'anulado', motivo: textoDato_('Se vendió antes de empezar con la app' + (vacio_(f.nota) ? '' : ': ' + f.nota), 200) }, usuario);
        out = out.concat('sale del inventario: se vendió antes de la app', cargaNota_(f.nota, 'la ve el asistente'), cambio);
      } else if (donde === 'antes' && estado === 'vendido') { // el archivo lo trae como de antes, y alcanzaron a venderlo en la app
        var hoy = buscar_('equipos', 'id', e.id), l = buscar_('venta_lineas', 'id', hoy.venta_linea_id), vale = l ? formatoPesos_(l.precio_cop) : 'su precio';
        out.push('revise: en la app está ' + cargaEstaEn_(hoy) + '. Si ya se le cobraba dentro de otra factura, réstele ' + vale + ' a esa otra: en la hoja Facturas, columna "Valor correcto"');
      } else if (donde === 'baja' && estado !== 'baja') {
        accionCambiarEstadoEquipos_({ ids: [e.id], estado: 'baja', motivo: textoDato_(f.nota, 200) || 'perdido o dañado (Excel)' }, usuario); out = out.concat('se da de baja', cargaNota_(f.nota, 'la ve el asistente'), cambio);
      }
      return out;
    });
  });
}

// ---------- Consignación ----------

/** Lo que pagó de más o por algo que devolvió no se pierde: el servidor lo aplica a lo que deba y el resto queda a favor. */
function cargaSobra_(n) { return n > 0 ? '; ' + formatoPesos_(n) + ' quedan para sus otras facturas o a favor' : ''; }

/** Esa entrega ya se cerró en la app: si el archivo dice otra cosa, se dice en vez de callarlo. */
function cargaConsignacionCerrada_(c, que, pagado, f) {
  var v = consigEstado_(c) === 'vendida' ? buscar_('ventas', 'id', c.venta_id) : null, lleva = v ? pesos_(v.total_cop) - pesos_(v.saldo) : 0;
  if (v && que === 'devolvio') throw err_('VALIDATION', 'En la app ya está vendido, en la factura ' + v.numero + '. Si lo devolvió, abra esa factura y toque "Devolver".');
  if (!v && que === 'vendio') throw err_('VALIDATION', 'En la app ya volvió al inventario. Escriba la venta en la hoja "Facturas nuevas".');
  if (v && pagado > lleva) throw err_('VALIDATION', 'Ya está en la factura ' + v.numero + ', que lleva pagado ' + formatoPesos_(lleva) + '. El abono que falta regístrelo en Cartera › Abonos.');
  if (!v && pagado > pesos_(c.abonado_migrado)) throw err_('VALIDATION', 'En la app ya volvió al inventario, con ' + formatoPesos_(c.abonado_migrado) + ' que había pagado. Lo que falta regístrelo en Cartera › Abonos.');
  // si solo es más viejo que la app no se dice nada; si lo cambiaron aquí después de cargarlo, sí
  function corrigio(x) { return f._cargado && !vacio_(f[x]) && cargaCanon_(x, f[x]) !== cargaCanon_(x, f._cargado[x]); }
  var donde = v ? 'En la app ya está vendido, en la factura ' + v.numero : 'En la app ya volvió al inventario';
  if (que === 'sigue' && corrigio('paso')) throw err_('VALIDATION', donde + '. Si sigue con él, ' + (v ? 'abra esa factura, toque "Devolver" y ' : '') + 'entrégueselo otra vez en Cartera › Consignación › Entregar.');
  if (corrigio('pagado') && pagado < (v ? lleva : pesos_(c.abonado_migrado))) throw err_('VALIDATION', donde + ', con ' + formatoPesos_(v ? lleva : c.abonado_migrado) + ' pagados. Si pagó menos, corrija ese abono en la app.');
  if (v && corrigio('fecha') && cargaFecha_(f.fecha, '') !== soloFecha_(v.fecha)) throw err_('VALIDATION', donde + ', del ' + fechaTexto_(v.fecha) + '. Si la fecha es otra, corríjala en esa factura.');
}

function cargaConsignaciones_(filas, inf, usuario) {
  filas.forEach(function (f) {
    cargaFila_(inf, f.fila, f.que || f.id, function () {
      var c = cargaDeFila_('consignaciones', f.id, 'la entrega de esa fila', 'Una entrega nueva va en la hoja "Consignación nueva".'), out = [];
      var que = cargaOpcion_(f.paso, { sigue: /sigue|tiene|igual/, vendio: /vendi/, devolvio: /devol|devuel/ }, 'qué pasó', 'Escriba "Sigue con él", "Lo vendió" o "Lo devolvió".');
      var pagado = vacio_(f.pagado) ? 0 : cargaPesos_(f.pagado, 'el total que ha pagado', 10000, { cero: true, ayuda: 'Escriba solo el número (0 si no ha pagado nada).' });
      var eq = buscar_('equipos', 'id', c.equipo_id);
      if (eq) cargaMismaFila_(f.imei, vacio_(eq.imei) ? eq.serie : eq.imei, 'IMEI', eq);
      if (consigEstado_(c) !== 'en_consignacion') { cargaConsignacionCerrada_(c, que, pagado, f); return []; }
      if (!vacio_(f.pagado)) {
        if (que !== 'vendio' && pagado > pesos_(c.precio_pactado) && pesos_(c.precio_pactado) > 0) throw err_('VALIDATION', 'Revise el total que ha pagado: ' + formatoPesos_(pagado) + ' es más que el precio del equipo (' + formatoPesos_(c.precio_pactado) + ').');
        if (pagado !== pesos_(c.abonado_migrado)) {
          var antes = { abonado_migrado: c.abonado_migrado };
          actualizar_('consignaciones', c, { abonado_migrado: pagado });
          registrarBitacora_(usuario.email, 'cargarDatos', 'consignaciones', c.id, antes, { abonado_migrado: pagado });
          out.push('ha pagado ' + formatoPesos_(pagado));
        }
      }
      var fecha = cargaFecha_(f.fecha, '');
      if (fecha && !que && !out.length) throw err_('VALIDATION', 'Escribió la fecha, pero falta decir en "¿Qué pasó?" si lo vendió o lo devolvió.');
      if (que !== 'vendio' && que !== 'devolvio' && out.length) out.push('sigue en consignación');
      if (que === 'vendio') {
        var v = accionVenderConsignacion_({ ids: [c.id], fecha: fecha, tipo: 'credito', pagos: [], observacion: textoDato_(f.nota, 300), confirmar_minimo: true, confirmar_excedente: true, confirmar_cupo: true }, usuario);
        out.push('vendido el ' + fechaTexto_(v.fecha) + ' en la factura ' + v.numero + (pesos_(v.saldo) > 0 ? ', debe ' + formatoPesos_(v.saldo) : ', pagada') + cargaSobra_(pesos_(c.abonado_migrado) - pesos_(v.total_cop)));
        out = out.concat(cargaNota_(f.nota, 'sale en la remisión del cliente'));
      } else if (que === 'devolvio') {
        var r = accionDevolverConsignacion_({ ids: [c.id], fecha: fecha, nota: textoDato_(f.nota, 200) }, usuario);
        out = out.concat('vuelve al inventario' + cargaSobra_(pesos_(r.abonado)), cargaNota_(f.nota, 'la ve el asistente'));
      }
      return out;
    });
  });
}

// ---------- Facturas que ya estaban: fecha y saldo de hoy ----------

/** El saldo se escribió mirando lo que la app decía ese día. Si después hubo un abono o un cambio en la app, no se sabe si ya lo cuenta: ponerlo desharía ese abono. */
function cargaSaldoViejo_(f, debia, vale) {
  var ultimo = f._cargado && !vacio_(f._cargado.saldo), veia = ultimo ? f._cargado.saldo : f.debe;
  if (vacio_(veia)) return;
  veia = pesos_(cargaNumero_(veia, 'lo que debía')); // la vez pasada pudo escribirlo "3'500.000"
  if (veia === debia || (!vacio_(f.debe) && pesos_(num_(f.debe)) === debia)) return;
  // en la app ya le pusieron el valor correcto que trae el archivo: por eso, y no por un abono, debe otra cosa
  if (!ultimo && !vacio_(f.valor) && !vacio_(f.valor_nuevo) && pesos_(cargaNumero_(f.valor_nuevo, 'el valor correcto')) === vale && veia + vale - pesos_(num_(f.valor)) === debia) return;
  throw err_('VALIDATION', 'Esa factura cambió en la app después de ' + (ultimo ? 'la última carga: quedó debiendo ' : 'hacer este archivo: aquí dice que debía ') + formatoPesos_(veia) + ' y en la app ya debe ' + formatoPesos_(debia) +
    '. Si lo de la app está bien, borre el saldo de esta fila; si no, descargue la plantilla otra vez y escriba allí lo que debe hoy, ya restando los abonos que anotó en la app.');
}
/** Quita lo que otra carga le bajó a esa factura para dejarla en su saldo: si ahora debe más, no fue un pago. */
function cargaQuitarAjuste_(v, usuario) {
  filas_('abonos').filter(function (a) { return String(a.venta_id) === String(v.id) && !bool_(a.anulado) && cargaEsAjuste_(a); }).forEach(function (a) {
    anularAbono_(a, 'se corrigió el saldo con otro Excel');
    registrarBitacora_(usuario.email, 'cargarDatos', 'abonos', a.id, { anulado: false }, { anulado: true, motivo: a.anulado_motivo });
  });
}
function cargaFacturas_(filas, inf, usuario, hojas, antes) {
  // primero las que quedan valiendo menos de lo que ya les pagaron: lo que sobre pasa a otra, y la otra debe quedar en el saldo que se escribió
  var sobro = {}, turno = filas.map(function (f) {
    if (vacio_(f.valor_nuevo)) return 2;
    try { var v = buscar_('ventas', 'id', f.id); return pesos_(cargaNumero_(f.valor_nuevo, '')) < pesos_(v.total_cop) - pesos_(v.saldo) ? 0 : 1; } catch (e) { return 1; }
  });
  [0, 1, 2].reduce(function (l, n) { return l.concat(filas.filter(function (f, i) { return turno[i] === n; })); }, []).forEach(function (f) {
    cargaFila_(inf, f.fila, vacio_(f.que) ? f.id : 'Factura ' + f.que, function () {
      var v = cargaDeFila_('ventas', f.id, 'la factura de esa fila', 'Una factura nueva va en la hoja "Facturas nuevas".'), out = [];
      cargaMismaFila_(f.que, v.numero, 'factura');
      if (norm_(v.estado) === 'anulada') throw err_('VALIDATION', 'Esa factura está anulada.');
      var fecha = cargaFecha_(f.fecha, 'de la factura'), otraFecha = fecha && fecha !== soloFecha_(v.fecha);
      if (otraFecha) {
        var tenia = soloFecha_(v.fecha);
        accionEditarVenta_({ id: v.id, fecha: fecha }, usuario);
        out.push('fecha ' + fechaTexto_(fecha) + (tenia ? ' (antes ' + fechaTexto_(tenia) + ')' : ''));
      }
      var hoy = vacio_(f.saldo) ? null : cargaPesos_(f.saldo, 'el saldo de hoy', 10000, { cero: true, ayuda: 'Escriba solo el número (0 si ya la pagó) o deje la celda vacía si no cambió.' });
      var valor = vacio_(f.valor_nuevo) ? 0 : cargaPesos_(f.valor_nuevo, 'el valor correcto', 10000), valia = pesos_(v.total_cop), debia = pesos_(v.saldo);
      if (valor && hoy !== null && hoy > valor) throw err_('VALIDATION', 'Dice que vale ' + formatoPesos_(valor) + ' y que debe ' + formatoPesos_(hoy) + ': no puede deber más de lo que vale.');
      if (valor && valor !== valia) { // lo que ya pagó sigue siendo suyo: cambia lo que falta
        if (hoy !== null) cargaSaldoViejo_(f, antes.debia[v.id], valia);
        accionEditarVenta_({ id: v.id, total_cop: valor }, usuario);
        if (valia - debia > valor) sobro[v.cliente_id] = (sobro[v.cliente_id] || []).concat('la ' + v.numero);
        out.push('vale ' + formatoPesos_(valor) + ' (antes ' + formatoPesos_(valia) + ')' + (hoy === null ? ', debe ' + formatoPesos_(pesos_(buscar_('ventas', 'id', v.id).saldo)) : '') + cargaSobra_(valia - debia - valor));
      }
      if (hoy !== null) {
        v = buscar_('ventas', 'id', v.id);
        var debe = pesos_(v.saldo), nota = textoDato_(f.nota, 200) || CARGA_NOTA_SALDO, entro = pesos_(antes.debia[v.id]) - debia;
        if (hoy > debe && entro > 0) throw err_('VALIDATION', 'A esta factura le entraron ' + formatoPesos_(entro) + ' que sobraron de ' + ((sobro[v.cliente_id] || []).join(' y ') || 'otra cosa de ese cliente') + ' y ya debe ' + formatoPesos_(debia) +
          '. Si está bien, borre el saldo de esta fila; si no, revise lo que ese cliente tiene pagado en la app.');
        if (hoy > debe) {
          cargaSaldoViejo_(f, antes.debia[v.id], valia);
          cargaQuitarAjuste_(v, usuario);
          debe = pesos_(buscar_('ventas', 'id', v.id).saldo);
        }
        var debiaAntes = antes.debia[v.id]; // lo que sobró de otra factura de este archivo ya pudo bajarla
        if (hoy === debe) {
          if (hoy !== debiaAntes) out.push('debe ' + formatoPesos_(hoy) + ' (antes ' + formatoPesos_(debiaAntes) + ')');
        } else {
          if (valor && hoy > debe) throw err_('VALIDATION', 'Con ese valor y ese saldo habría pagado ' + formatoPesos_(valor - hoy) + ', y en la app ya pagó ' + formatoPesos_(valor - debe) + '. Revise sus abonos en la app.');
          cargaSaldoViejo_(f, antes.debia[v.id], valia);
          cuadrarAnterior_(v); // antes de hacer cuentas con su total
          var subio = '';
          if (hoy < debe) {
            var r = registrarAbono_({ tercero_id: v.cliente_id, monto: debe - hoy, venta_id: v.id, solo_esa: true, origen: 'migracion', nota: nota }, usuario);
            actualizar_('abonos', r.abono, { nota_carga: CARGA_AJUSTE });
            registrarBitacora_(usuario.email, 'cargarDatos', 'abonos', r.abono.id, null, r.abono);
          } else {
            if (lineasDeVenta_(v.id).length) throw err_('VALIDATION', 'El saldo es mayor que el de la app (' + formatoPesos_(debe) + '). Revise los abonos de esa factura en la app.');
            var tenia2 = pesos_(v.total_cop);
            accionEditarVenta_({ id: v.id, total_cop: tenia2 + hoy - debe }, usuario);
            subio = '; para que deba eso, queda valiendo ' + formatoPesos_(tenia2 + hoy - debe) + ' (antes ' + formatoPesos_(tenia2) + ')';
          }
          var quedo = pesos_(buscar_('ventas', 'id', v.id).saldo);
          out.push('debe ' + formatoPesos_(hoy) + ' (antes ' + formatoPesos_(debiaAntes) + ')' + subio + (quedo < hoy ? '; con lo que tenía a favor queda debiendo ' + formatoPesos_(quedo) : ''));
          if (hoy < debe) out = out.concat(cargaNota_(f.nota, 'la ve el asistente')); // al cliente no le sale: docsNota_ quita las de lo cargado
          if (hoy < debia) out = out.concat(cargaAbonosSueltos_(v.cliente_id, hojas, antes));
        }
        antes.escrito[v.id] = hoy;
        if (hoy !== debia) out = out.concat(cargaPoco_(hoy, 'que deba'));
        // escribir el saldo, aunque sea el mismo, es la respuesta a la duda que dejó la carga del cuaderno
        v = buscar_('ventas', 'id', v.id);
        var duda = String(v.observacion || ''), clara = ventasSinDuda_(duda, /confirmar si ya la pagaron|^saldo por confirmar|^difiere del excel/i);
        if (clara !== duda) {
          actualizar_('ventas', v, { observacion: clara });
          registrarBitacora_(usuario.email, 'cargarDatos', 'ventas', v.id, { observacion: duda }, { observacion: clara });
          if (!out.length) out.push('saldo confirmado: debe ' + formatoPesos_(hoy));
        }
      }
      return out;
    });
  });
  [inf.cambios, inf.problemas, inf.avisos].forEach(function (l) { l.sort(function (a, b) { return num_(a.fila) - num_(b.fila); }); }); // en el orden de la hoja
}

// ---------- Lo que debían de antes y no está en ninguna factura ----------

/** Número para una deuda de antes que no tiene: ANT-1, ANT-2… Los 0001 son de lo que se factura en la app. */
function cargaNumeroAntes_() {
  return 'ANT-' + (filas_('ventas').reduce(function (n, v) { var m = String(v.numero).match(/^ANT-(\d+)$/i); return m ? Math.max(n, +m[1]) : n; }, 0) + 1);
}
/** Una deuda sin los equipos que la causaron: queda como las facturas de la carga inicial, sin renglones ni ganancia, y se le puede abonar como a cualquiera. */
function cargaDeudas_(filas, inf, usuario) {
  var dice = cargaCuantas_(filas, clave), deAntes = {}; // solo las que ya estaban: una que entra con este archivo no es "la que ya estaba"
  filas_('ventas').forEach(function (v) {
    if (norm_(v.estado) === 'anulada' || norm_(v.origen) !== 'migracion') return;
    var k = [v.cliente_id, soloFecha_(v.fecha) || '', pesos_(v.total_cop)].join('|');
    (deAntes[k] = deAntes[k] || []).push(v);
  });
  function clave(d) {
    return [cargaTercero_(d('cliente'), 'el cliente').id, cargaFecha_(d('fecha'), 'de la deuda'), pesos_(cargaNumero_(vacio_(d('valor')) ? d('debe') : d('valor'), 'el valor')), vacio_(d('numero')) ? 'que ' + norm_(textoDato_(d('que'), 200)) : 'num ' + norm_(d('numero')).replace(/^#\s*/, '').replace(/^0+(?=\d)/, '')].join('|');
  }
  function deFila(f) { return clave(function (c) { return f[c]; }); }
  function posibles(k) { return deAntes[k.split('|').slice(0, 3).join('|')] || []; }
  function elNumero(k) { var x = k.split('|').slice(3).join('|'); return x.indexOf('num ') === 0 ? x.slice(4) : ''; }
  function loQueDice(k) { var x = k.split('|').slice(3).join('|'); return x.indexOf('que ') === 0 ? x.slice(4) : ''; }
  /** ¿Es esa? Por el número o, si no tiene, por lo que dice que es: `justo`, sin nada más que su nota detrás. */
  function esa(k, v, justo) {
    var num = elNumero(k), que = loQueDice(k), dice = norm_(v.observacion);
    return num ? mismoNumeroVenta_(v.numero, num) : dice.indexOf(que) === 0 && (!justo || dice === que || dice.indexOf(que + ' · ') === 0);
  }
  function estan(k) { return posibles(k).filter(function (v) { return esa(k, v); }); }
  function sigue(era) { var k = clave(era); return estan(k).length > (dice[k] || 0); }
  var suyas = cargaCasar_(filas, function (f) { return posibles(deFila(f)); }, [
    function (f, v) { var k = deFila(f); return !!elNumero(k) && esa(k, v); },
    function (f, v) { var k = deFila(f); return !elNumero(k) && esa(k, v, true); },
    function (f, v) { return esa(deFila(f), v); },
    function (f) { return !!f._cambios && !f._cambios.some(function (x) { return /^(cliente|fecha|valor|numero|que)$/.test(x.col); }); } // la misma fila, que ahora dice cuánto debe hoy
  ]);
  filas.forEach(function (f, i) {
    cargaFila_(inf, f.fila, [f.cliente, vacio_(f.numero) ? f.que : 'factura ' + f.numero].filter(function (x) { return !vacio_(x); }).join(' · '), function () {
      if (vacio_(f.cliente)) throw err_('VALIDATION', 'Falta el cliente.');
      var t = cargaTercero_(f.cliente, 'el cliente'), que = textoDato_(f.que, 200), fecha = cargaFecha_(f.fecha, 'de la deuda');
      if (vacio_(f.valor) && vacio_(f.debe)) throw err_('VALIDATION', 'Falta cuánto debe.');
      if (!que && vacio_(f.numero)) throw err_('VALIDATION', 'Diga qué es, o qué número de factura tiene, para reconocerla.');
      var debe = cargaPesos_(vacio_(f.debe) ? f.valor : f.debe, 'lo que debe hoy', 10000, { cero: true }), valor = vacio_(f.valor) ? debe : cargaPesos_(f.valor, 'el valor', 10000);
      if (!debe) throw err_('VALIDATION', 'Dice que ya no debe nada: no hace falta anotarla.');
      if (debe > valor) throw err_('VALIDATION', 'Dice que vale ' + formatoPesos_(valor) + ' y que debe ' + formatoPesos_(debe) + ': no puede deber más de lo que vale.');
      var ya = suyas[i];
      if (f._ya) return [];
      var sola = f._cambios && f._cambios.map(function (x) { return x.col; }).join();
      var suya = sola === 'numero' ? estan(clave(function (c) { return c === 'numero' ? f._cambios[0].era : f[c]; }))[0] : null;
      if (suya) throw err_('VALIDATION', 'Esa deuda ya está en la app con el número ' + suya.numero + ', y el número de una factura no se cambia. Deje esa celda como estaba.');
      if (ya) {
        if (pesos_(ya.saldo) !== debe) throw err_('VALIDATION', 'Esa deuda ya está en la app con el número ' + ya.numero + ' y hoy debe ' + formatoPesos_(ya.saldo) + '. Si debe otra cosa, registre el abono que falta o escriba su saldo en la hoja "Facturas".');
        return [];
      }
      if (f._corrige && cargaSigueLoDeAntes_(f, sigue).length) throw cargaCorrigio_('deudas', f._cambios);
      var otra = filas_('ventas').filter(function (x) { return norm_(x.estado) !== 'anulada' && String(x.cliente_id) === String(t.id) && (pesos_(x.total_cop) === valor || (pesos_(x.saldo) > 0 && (pesos_(x.saldo) === debe || pesos_(x.saldo) === valor))); })[0];
      var decia = cargaSigueLoDeAntes_(f, sigue).concat(otra ? ['revise: ' + t.nombre + ' ya tiene la factura ' + otra.numero + (soloFecha_(otra.fecha) ? ' del ' + fechaTexto_(otra.fecha) : '') + ', que vale ' + formatoPesos_(otra.total_cop) + ' y debe ' + formatoPesos_(otra.saldo) + '. Si es la misma deuda, borre esta fila'] : []), numero = vacio_(f.numero) ? cargaNumeroAntes_() : numeroVenta_(f.numero);
      var v = insertar_('ventas', {
        id: siguienteId_('VE'), fecha: fecha, cliente_id: t.id, tipo: 'credito', vence: fecha ? sumarDias_(fecha, plazoDe_(t)) : '', total_cop: valor, costo_total: '', utilidad: '', saldo: debe, estado: 'abierta',
        usuario: usuario.email, numero: numero, observacion: textoDato_([que, textoDato_(f.nota, 200)].filter(function (x) { return x; }).join(' · '), 400), origen_migracion: 'Excel cargado el ' + fechaTexto_(hoyISO_()),
        margen_tipo: '', margen_valor: '', origen: 'migracion', soporte_enviado: false, soporte_fecha: '', soporte_usuario: '', anulada_fecha: '', anulada_motivo: '', creado: '', recibe: '' // sin "creado", como todo lo de antes de la app
      });
      registrarBitacora_(usuario.email, 'cargarDatos', 'ventas', v.id, null, { numero: v.numero, cliente: t.nombre, fecha: fecha, total_cop: valor, saldo: debe, observacion: v.observacion });
      if (saldosAFavor_()[t.id]) aplicarFifo_(t.id);
      var quedo = pesos_(v.saldo);
      return (cargaIgual_(t.nombre, f.cliente) ? [] : ['a nombre de ' + t.nombre]).concat('queda por cobrar con el número ' + v.numero + ', ' + (fecha ? 'del ' + fechaTexto_(fecha) : 'sin fecha') + ': vale ' + formatoPesos_(valor) + ' y debe ' + formatoPesos_(debe) +
        (quedo < debe ? '; con lo que tenía a favor queda debiendo ' + formatoPesos_(quedo) : ''), cargaNota_(f.nota, 'la ve el asistente'), cargaPoco_(debe, 'que deba'), decia);
    });
  });
}

// ---------- Ventas nuevas ----------

/** El equipo que dice una fila de ventas o de entregas, o por qué no se encuentra. */
function cargaEquipoDeFila_(f) {
  if (vacio_(f.imei)) throw err_('VALIDATION', 'Falta el IMEI en la fila ' + f.fila + '.');
  var e = equipoPorImei_(f.imei), hoy = e ? null : cargaTeniaImei_(f.imei); // agregarlo otra vez sería el mismo equipo dos veces
  if (!e) throw err_('VALIDATION', 'El IMEI ' + f.imei + (hoy ? ' se corrigió en la app: hoy es ' + (hoy.imei || hoy.serie) + '. Escríbalo así.' : ' no está en el inventario. Revíselo o agréguelo en la hoja "Equipos nuevos".'));
  cargaMismoEquipo_(e, f.equipo, f.imei);
  return e;
}
/**
 * Filas seguidas que dicen lo mismo en `campos`: [{num, filas, otra?}]. El 15/12/2026 es el mismo día escrito como texto o como fecha. Si el número de factura solo lo trae la primera, es de todas.
 * Las de un mismo número son una sola factura, estén donde estén (pudieron ordenar la hoja); `distintas`: no todas dicen lo mismo.
 */
function cargaSeguidas_(filas, campos) {
  var grupos = [];
  function dia(v) { try { return cargaFecha_(v); } catch (e) { return norm_(v); } }
  filas.forEach(function (f) {
    var clave = campos.map(function (c) { return c === 'fecha' ? dia(f[c]) : norm_(f[c]); }).join('|'), num = vacio_(f.numero) ? '' : String(f.numero), u = grupos[grupos.length - 1];
    var suyo = num ? grupos.filter(function (g) { return mismoNumeroVenta_(num, g.num); })[0] : u && u.clave === clave ? u : null;
    if (!suyo) { grupos.push({ clave: clave, num: num, filas: [f] }); return; }
    if (suyo.clave !== clave) suyo.distintas = true;
    suyo.filas.push(f);
  });
  return grupos;
}

/** Qué dicen distinto las filas de una misma factura: "forma de pago: la fila 7 dice Contado y las demás Crédito". Manda lo que dicen más filas. */
function cargaNoDicenLoMismo_(filas, campos) {
  return Object.keys(campos).map(function (c) {
    var por = {}, l = [];
    filas.forEach(function (f) {
      var dice = vacio_(f[c]) ? 'nada' : textoDato_(f[c], 60), k = norm_(dice);
      if (c === 'fecha') try { k = cargaFecha_(f[c]); dice = k ? fechaTexto_(k) : dice; } catch (e) { /* se compara el texto */ }
      if (!por[k]) l.push(por[k] = { dice: dice, filas: [] });
      por[k].filas.push(f.fila);
    });
    if (l.length < 2) return '';
    l.sort(function (a, b) { return b.filas.length - a.filas.length; });
    return campos[c] + ': ' + l.slice(1).map(function (x) { return (x.filas.length === 1 ? 'la fila ' : 'las filas ') + cargaVarios_(x.filas, 8) + (x.filas.length === 1 ? ' dice ' : ' dicen ') + x.dice; }).join(', ') + (l[0].filas.length === 1 ? ' y la otra ' : ' y las demás ') + l[0].dice;
  }).filter(String).join('. ');
}
/** Una fila con problema detiene la factura o la entrega completa: se dice cuál es, y que sin ella entran las demás. */
function cargaCadaFila_(filas, de, fn) {
  return filas.map(function (f) {
    try { return fn(f); } catch (e) {
      if (filas.length > 1 && e.apiCode) e.message += ' Por la fila ' + f.fila + ' no entra ninguno de los ' + filas.length + ' equipos de esa ' + de + ': corríjala, o bórrela si sobra, y suba el archivo otra vez.';
      throw e;
    }
  });
}
/** Cuánto suman esas filas en una columna de pesos. Lo que no se entienda se dice en su fila. */
function cargaSumaDe_(filas, col) { return filas.reduce(function (n, f) { try { return n + (vacio_(f[col]) ? 0 : cargaNumero_(f[col], '')); } catch (e) { return n; } }, 0); }
/** De contado, cuánto se supone que pagó cada fila que no lo dice: su precio, sin pasar de lo que falta para completar la factura (el pago de todas pudo quedar escrito en una sola). */
function cargaDeContado_(filas) {
  var falta = cargaSumaDe_(filas, 'precio') - cargaSumaDe_(filas, 'abono');
  return filas.map(function (f) { var n = vacio_(f.abono) ? Math.max(0, Math.min(cargaSumaDe_([f], 'precio'), falta)) : 0; falta -= n; return n; });
}

/** Filas con el mismo número, o seguidas con la misma fecha, cliente y forma de pago, van en una sola factura. */
function cargaVentas_(filas, inf, usuario, hojas) {
  cargaSeguidas_(filas, ['fecha', 'cliente', 'forma']).forEach(function (g) {
    var f0 = g.filas[0];
    cargaFila_(inf, g.filas.map(function (f) { return f.fila; }).join(', '), (vacio_(f0.cliente) ? '' : f0.cliente + ' · ') + g.filas.length + (g.filas.length === 1 ? ' equipo' : ' equipos'), function () {
      if (vacio_(f0.cliente)) throw err_('VALIDATION', 'Falta el cliente. Escríbalo en todas las filas, también si es la misma venta.');
      if (g.distintas) throw err_('VALIDATION', 'Las filas de la factura ' + textoDato_(g.num, 20) + ' no dicen lo mismo. ' + cargaNoDicenLoMismo_(g.filas, { fecha: 'Fecha', cliente: 'Cliente', forma: 'Contado o crédito' }) + '. Escríbalo igual en todas; si son dos facturas, póngales números distintos. Mientras tanto no entra ninguno de sus ' + g.filas.length + ' equipos.');
      var cliente = cargaTercero_(f0.cliente, 'el cliente'), fecha = cargaFecha_(f0.fecha, 'de la venta'), pagos = {}, entro = 0, yaEstan = [], otras = [];
      if (!fecha) throw err_('VALIDATION', 'Falta la fecha de la venta. Escríbala en todas las filas, también si es la misma venta.');
      var contado = cargaOpcion_(f0.forma, { contado: /contado/, credito: /credito|fiado/ }, 'la forma de pago', 'Escriba "Contado" o "Crédito".') === 'contado', supuesto = contado ? cargaDeContado_(g.filas) : [];
      var lineas = cargaCadaFila_(g.filas, 'factura', function (f) {
        var e = cargaEquipoDeFila_(f);
        if (estadoEquipo_(e.estado) === 'vendido' && !ventaAMedias_(e)) {
          var l = buscar_('venta_lineas', 'id', e.venta_linea_id), v = l && buscar_('ventas', 'id', l.venta_id);
          if (v && String(v.cliente_id) === String(cliente.id)) { cargaRepetido_(f, hojas.ventas); yaEstan.push({ f: f, l: l, v: v }); return null; }
          throw err_('VALIDATION', 'El IMEI ' + f.imei + ' ya aparece vendido' + (v ? ' en la factura ' + v.numero + ', a nombre de ' + cargaNombreDe_(v.cliente_id) + '. Revise el IMEI; si el cliente es otro, cámbielo en esa factura.' : '. Revise el IMEI.'));
        }
        if (f._corrige && f._corrige.col === 'imei' && estadoEquipo_((equipoPorImei_(f._corrige.era) || {}).estado) === 'vendido') throw cargaCorrigio_('ventas', f._cambios);
        var no = ventasPorQueNo_(e);
        if (no) throw err_('VALIDATION', 'El equipo ' + f.imei + ' ' + no.replace(/ Quítelo de la lista\.$/, ''));
        otras = otras.concat(cargaSigueLoDeAntes_(f, function (era) { return normImei_(era('imei')) !== normImei_(f.imei) && estadoEquipo_((equipoPorImei_(era('imei')) || {}).estado) === 'vendido'; }));
        var precio = cargaPesos_(vacio_(f.precio) ? 0 : f.precio, 'el precio de la fila ' + f.fila, CARGA_PESOS_EQUIPO), abono = vacio_(f.abono) ? supuesto[g.filas.indexOf(f)] || '' : f.abono;
        if (!vacio_(f.abono) && pesos_(cargaNumero_(abono, 'el abono de la fila ' + f.fila)) === 0) abono = ''; // escribió 0: no abonó
        if (contado && vacio_(f.medio) && vacio_(f.abono) && abono) throw err_('VALIDATION', 'Diga en "Medio de pago" por dónde pagó la fila ' + f.fila + '. Si todavía debe, escriba "Crédito".');
        if (!contado && vacio_(f.abono) && !vacio_(f.medio)) throw err_('VALIDATION', 'La fila ' + f.fila + ' dice "Crédito", pero trae medio de pago (' + textoDato_(f.medio, 40) + '). Si ya la pagó toda, escriba "Contado"; si abonó una parte, escriba cuánto en "¿Cuánto abonó?"; si la debe toda, borre el medio de pago.');
        if (!vacio_(abono)) {
          if (vacio_(f.medio)) throw err_('VALIDATION', 'Diga por qué medio de pago entró el abono de la fila ' + f.fila + '.');
          var c = cargaCuenta_(f.medio);
          if (monedaCuenta_(c) === 'USDT') throw err_('VALIDATION', 'Los pagos en USDT regístrelos en la app, con su tasa.');
          abono = cargaPesos_(abono, 'el abono de la fila ' + f.fila, 10000, { cero: true });
          pagos[c.id] = (pagos[c.id] || 0) + abono; entro += abono;
          otras = otras.concat(cargaPoco_(abono, 'que el abono de la fila ' + f.fila + ' sea de'));
        }
        return { equipo_id: e.id, precio_cop: precio };
      }).filter(Boolean);
      if (!lineas.length) { cargaVentaQueYaEsta_(yaEstan, fecha, hojas.ventas || [], g.num); return []; }
      var entran = g.filas.filter(function (f) { return !yaEstan.some(function (x) { return x.f === f; }); });
      cargaVentaConEseNumero_(g.num, entran, cliente);
      if (yaEstan.length) otras = cargaVentaIncompleta_(yaEstan, entran, entro - lineas.reduce(function (n, l) { return n + l.precio_cop; }, 0)).concat(otras);
      var nota = cargaNotas_(g.filas, 300), v2 = accionCrearVenta_({
        cliente_id: cliente.id, fecha: fecha, tipo: contado ? 'contado' : 'credito', observacion: nota, numero: g.num, lineas: lineas,
        pagos: Object.keys(pagos).filter(function (k) { return pagos[k] > 0; }).map(function (k) { return { medio_id: k, monto: pagos[k] }; }),
        confirmar_minimo: true, confirmar_reparacion: true, confirmar_excedente: true, confirmar_cupo: true
      }, usuario);
      var bajos = v2.lineas.map(function (l, i) { return l.bajo_minimo ? entran[i].fila : ''; }).filter(String); // en la app se pregunta antes de vender así; aquí se avisa
      return (cargaIgual_(cliente.nombre, f0.cliente) ? [] : ['a nombre de ' + cliente.nombre]).concat('factura ' + v2.numero + ' del ' + fechaTexto_(fecha) + ' por ' + formatoPesos_(v2.total_cop) + (pesos_(v2.saldo) > 0 ? ', debe ' + formatoPesos_(v2.saldo) : ', pagada') + cargaSobra_(entro - pesos_(v2.total_cop)))
        .concat(cargaFechaVieja_(fecha), bajos.length ? ['revise el precio de la fila ' + bajos.join(', ') + ': queda por debajo de la ganancia protegida'] : [], cargaNota_(nota, 'sale en la remisión del cliente'), otras);
    });
  });
}

/** Una factura que ya está con ese número no recibe más equipos: los que faltan van con otro número. */
function cargaVentaConEseNumero_(numero, entran, cliente) {
  var num = String(numero || '').replace(/^#\s*/, ''), usados = filas_('ventas');
  if (!num || !usados.some(function (v) { return mismoNumeroVenta_(num, v.numero) && norm_(v.estado) !== 'anulada' && String(v.cliente_id) === String(cliente.id); })) return;
  var otro = 'BCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(function (l) { return num + l; }).filter(function (n) { return !usados.some(function (v) { return mismoNumeroVenta_(n, v.numero); }); })[0];
  throw err_('VALIDATION', 'La factura ' + num + ' ya está en la app y no se le pueden agregar equipos. Para cobrarle a ' + cliente.nombre + (entran.length === 1 ? ' el de la fila ' + entran[0].fila + ', póngale' : ' los ' + entran.length + ' que faltan (filas ' + cargaVarios_(entran.map(function (f) { return f.fila; }), 8) + '), póngales') + ' otro número' + (otro ? ', por ejemplo ' + otro : '') + '.');
}
/** Parte de esa factura ya se había vendido en la app: entran los demás y se dice cuáles no. `sobra`: lo que traen pagado de más, que sería el pago de los que ya están. */
function cargaVentaIncompleta_(yaEstan, entran, sobra) {
  var conPago = yaEstan.filter(function (x) { return cargaSumaDe_([x.f], 'abono') > 0; }).map(function (x) { return x.f; })[0];
  if (conPago) throw err_('VALIDATION', 'El IMEI ' + conPago.imei + ' (fila ' + conPago.fila + ') ya está vendido en la app, y en esa fila está el abono. Pase ese abono a otra fila de la misma factura y borre la fila ' + conPago.fila + '.');
  if (sobra > 0) throw err_('VALIDATION', 'Aquí pagan ' + formatoPesos_(sobra) + ' más de lo que ' + (entran.length === 1 ? 'vale el equipo que falta' : 'valen los ' + entran.length + ' equipos que faltan') + ': parece que ese pago es de toda la factura, y ' + (yaEstan.length === 1 ? 'el IMEI ' + yaEstan[0].f.imei + ' ya está' : yaEstan.length + ' de sus equipos ya están') + ' en la ' + yaEstan[0].v.numero + '. Deje en "¿Cuánto abonó?" solo lo que pagó por ' + (entran.length === 1 ? 'el que falta' : 'los que faltan') + '.');
  return ['revise: ' + cargaVarios_(yaEstan.map(function (x) { return 'el IMEI ' + x.f.imei + ' (fila ' + x.f.fila + ') ya está en la factura ' + x.v.numero + ' a ' + formatoPesos_(x.l.precio_cop); }), 4) + '. Aquí ' + (entran.length === 1 ? 'entra el otro' : 'entran los otros ' + entran.length)];
}

// ---------- Abonos que no se habían anotado ----------

/** Un movimiento de antes del saldo que se le puso a la cuenta no lo cambia: ese saldo ya lo traía. */
function cargaSinCaja_(c, fecha) { var desde = c ? soloFecha_(c.fecha_saldo) || '' : ''; return fecha < desde ? ' (no cambia su saldo, que es del ' + fechaTexto_(desde) + ')' : ''; }
/** La factura de ese cliente con ese número. */
function cargaFacturaDe_(t, numero) {
  var v = filas_('ventas').filter(function (x) { return String(x.cliente_id) === String(t.id) && norm_(x.estado) !== 'anulada' && mismoNumeroVenta_(x.numero, numero); })[0];
  if (!v) throw err_('VALIDATION', t.nombre + ' no tiene una factura con el número ' + textoDato_(numero, 40) + '. Escríbalo igual que en la app, o deje esa celda vacía para que pague lo más viejo que deba.');
  return v;
}
function cargaClaveAbono_(d) { return [cargaTercero_(d('cliente'), 'el cliente').id, cargaFecha_(d('fecha'), 'del abono'), pesos_(cargaNumero_(d('valor'), 'el abono'))].join('|'); }
/**
 * Los abonos de ese cliente que se anotaron en la app (o que puso otro Excel) y que este archivo no trae iguales: con otra fecha, otro valor o a otra factura
 * no se reconocen, y la misma plata se descontaría dos veces. Se dice una vez por cliente, en la primera fila que le baja la deuda.
 */
function cargaAbonosSueltos_(cliente_id, hojas, antes) {
  var id = String(cliente_id), dice = null;
  if (antes.dicho[id]) return [];
  antes.dicho[id] = true;
  var sueltos = antes.abonos.filter(function (a) {
    if (a.tercero_id !== id) return false;
    if (a.ajuste) return !(hojas.facturas || []).some(function (f) { return String(f.id) === a.ajuste && !vacio_(f.saldo); }); // el saldo de esa factura lo trae también este archivo
    dice = dice || cargaCuantas_(hojas.abonos || [], cargaClaveAbono_);
    var k = [id, a.fecha, a.monto].join('|');
    if (dice[k] > 0) { dice[k]--; return false; }
    return true;
  }).map(function (a) { return formatoPesos_(a.monto) + ' del ' + fechaTexto_(a.fecha) + (a.ajuste ? ' (saldo puesto con otro Excel)' : ''); });
  return sueltos.length ? ['revise: en la app ' + cargaNombreDe_(id) + ' ya tiene ' + (sueltos.length === 1 ? 'un abono que este archivo no trae igual' : 'abonos que este archivo no trae iguales') + ': ' + cargaVarios_(sueltos, 4) + '. Si es la misma plata, se le descontaría dos veces: deje solo uno'] : [];
}
/** Una factura de antes de esta app que ya venía con ese pago del mismo día: no está anotado como abono, pero su saldo ya lo tiene descontado. */
function cargaYaVenia_(t, fecha, monto) {
  var v = filas_('ventas').filter(function (x) {
    if (String(x.cliente_id) !== String(t.id) || norm_(x.estado) === 'anulada' || (soloFecha_(x.fecha) || '') !== fecha || lineasDeVenta_(x.id).length) return false;
    var pagos = aplicacionesDeVenta_(x.id);
    return monto === pagos.filter(function (p) { return cargaEsAnterior_(buscar_('abonos', 'id', p.abono_id) || {}); }).reduce(function (n, p) { return n + pesos_(p.monto_cop); }, pagadoAntes_(x, [], pagos));
  })[0];
  return v ? ['revise: la factura ' + v.numero + ', de ese mismo día, ya venía con ' + formatoPesos_(monto) + ' pagados de antes de esta app; si es este mismo pago, borre esta fila'] : [];
}
/**
 * Un abono por fila: paga la factura que diga o, si no, la más vieja. Sin medio de pago baja la deuda y no mueve ninguna cuenta (esa plata ya está en los saldos que se escribieron);
 * con él es un abono como los de la app. El que ya está en la app (mismo cliente, día y valor) no se repite.
 */
function cargaAbonos_(filas, inf, usuario, hojas, antes) {
  var estan = {}, ajustes = {}, clave = cargaClaveAbono_, dice = cargaCuantas_(filas, clave);
  function sigue(era) { var k = clave(era); return (estan[k] || []).length > (dice[k] || 0); }
  filas_('abonos').forEach(function (a) { var k = [a.tercero_id, soloFecha_(a.fecha) || '', pesos_(a.monto_cop)].join('|'), d = cargaEsAjuste_(a) ? ajustes : estan; if (!bool_(a.anulado) && !cargaEsAnterior_(a)) (d[k] = d[k] || []).push(a); });
  function pago(a, v) { return aplicacionesDeVenta_(v.id).some(function (x) { return String(x.abono_id) === String(a.id); }); }
  function cuentaDe(f) { return vacio_(f.medio) ? '' : String(cargaCuenta_(f.medio).id); }
  function suFactura(f, a) { return vacio_(f.factura) || pago(a, cargaFacturaDe_(cargaTercero_(f.cliente, 'el cliente'), f.factura)); }
  function conFactura(a) { return /^(venta|consignacion)$/.test(norm_(a.origen)) && !vacio_(a.venta_id); } // el pago que se hizo con la venta misma
  var suyos = cargaCasar_(filas, function (f) { return estan[clave(function (c) { return f[c]; })]; }, [
    function (f, a) { return !(vacio_(f.medio) && vacio_(f.factura)) && !conFactura(a) && cuentaDe(f) === String(a.cuenta_id || '') && suFactura(f, a); },
    function (f, a) { return !conFactura(a) && cuentaDe(f) === String(a.cuenta_id || '') && suFactura(f, a); },
    function (f, a) { return !conFactura(a) && (vacio_(f.medio) || cuentaDe(f) === String(a.cuenta_id || '')) && suFactura(f, a); },
    function () { return true; }
  ]);
  filas.forEach(function (f, i) {
    cargaFila_(inf, f.fila, (vacio_(f.cliente) ? '' : f.cliente + ' · ') + 'abono', function () {
      if (vacio_(f.cliente)) throw err_('VALIDATION', 'Falta el cliente.');
      if (vacio_(f.valor)) throw err_('VALIDATION', 'Falta cuánto abonó.');
      var t = cargaTercero_(f.cliente, 'el cliente'), monto = cargaPesos_(f.valor, 'el abono', 10000), fecha = cargaFecha_(f.fecha, 'del abono'), nota = textoDato_(f.nota, 200);
      if (!fecha) throw err_('VALIDATION', 'Falta la fecha del abono.');
      var k = [t.id, fecha, monto].join('|'), ya = suyos[i];
      if (f._ya) return [];
      var c = vacio_(f.medio) ? null : cargaCuenta_(f.medio), v = vacio_(f.factura) ? null : cargaFacturaDe_(t, f.factura);
      if (c && monedaCuenta_(c) === 'USDT') throw err_('VALIDATION', 'Los abonos en USDT regístrelos en la app, con su tasa.');
      if (ya) {
        var suya = vacio_(ya.venta_id) ? null : buscar_('ventas', 'id', ya.venta_id), cuenta = vacio_(ya.cuenta_id) ? null : buscar_('cuentas', 'id', ya.cuenta_id);
        if (suya && (norm_(ya.origen) === 'venta' || norm_(ya.origen) === 'consignacion')) throw err_('VALIDATION', 'Ese día ya hay un pago igual, el que se hizo con la factura ' + suya.numero + '. Si este es otro, regístrelo en Cartera › Abonos.');
        if (c && (!cuenta || cuenta.id !== c.id)) throw err_('VALIDATION', 'Ese abono ya está en la app, ' + (cuenta ? 'en ' + cuenta.nombre : 'sin medio de pago') + '. Si entró a ' + c.nombre + ', anúlelo en Cartera › Abonos y regístrelo otra vez.');
        if (v && !pago(ya, v)) throw f._cambios ? cargaCorrigio_('abonos', f._cambios) : err_('VALIDATION', 'Ese abono ya está en la app y pagó otra factura, no la ' + v.numero + '. Si era para esa, anúlelo en Cartera › Abonos y regístrelo otra vez.');
        return [];
      }
      if (f._corrige && cargaSigueLoDeAntes_(f, sigue).length) throw cargaCorrigio_('abonos', f._cambios);
      var bajo = (ajustes[k] || []).filter(function (a) { return !v || String(a.venta_id) === String(v.id); })[0], de = bajo && buscar_('ventas', 'id', bajo.venta_id); // el mismo día, el mismo cliente y el mismo valor: seguramente es esa plata
      if (de) throw err_('VALIDATION', 'Ese día la app ya le bajó ' + formatoPesos_(monto) + ' a la factura ' + de.numero + ', al poner su saldo al día desde el Excel. Si es este mismo pago, borre esta fila; si es otro, regístrelo en la app, en Cartera › Abonos.');
      var decia = cargaSigueLoDeAntes_(f, sigue), bajadas = (hojas.facturas || []).filter(function (x) { // el mismo pago escrito en las dos hojas bajaría la deuda dos veces
        var w = vacio_(x.saldo) ? null : buscar_('ventas', 'id', x.id);
        return w && (!v || String(w.id) === String(v.id)) && String(w.cliente_id) === String(t.id) && num_(x.saldo) < antes.debia[w.id] && pesos_(w.saldo) < antes.debia[w.id];
      }).map(function (x) { return x.que || x.id; });
      abonosExigirCliente_(t);
      if (v) abonosFacturaElegida_(v.id, t);
      var o, venia = cargaYaVenia_(t, fecha, monto);
      if (c) o = accionRegistrarAbono_({ cliente_id: t.id, fecha: fecha, medio_id: c.id, monto: monto, nota: nota, venta_id: v ? v.id : '' }, usuario);
      else {
        var r = registrarAbono_({ tercero_id: t.id, fecha: fecha, monto: monto, nota: nota, venta_id: v ? v.id : '', origen: 'migracion' }, usuario);
        registrarBitacora_(usuario.email, 'cargarDatos', 'abonos', r.abono.id, null, r.abono);
        o = abonosDetalle_(r.abono, usuario);
      }
      var menos = o.aplicado.filter(function (x) { return x.saldo < antes.escrito[x.venta_id]; }); // ¿el saldo que se escribió ya tenía descontado este pago?
      bajadas = bajadas.filter(function (x) { return !menos.some(function (m) { return m.numero === x; }); });
      return (cargaIgual_(t.nombre, f.cliente) ? [] : ['a nombre de ' + t.nombre]).concat(formatoPesos_(monto) + ' del ' + fechaTexto_(fecha) + (c ? ' en ' + c.nombre + cargaSinCaja_(c, fecha) : ' (sin medio de pago: no suma en ninguna cuenta)') + ': ' + abonosReparto_(o) +
        '; ' + (o.saldo_cliente > 0 ? 'queda debiendo ' + formatoPesos_(o.saldo_cliente) : 'no queda debiendo'), menos.map(function (x) {
        return 'revise: en la hoja Facturas dice que la ' + x.numero + ' debe ' + formatoPesos_(antes.escrito[x.venta_id]) + ', y con este abono queda en ' + formatoPesos_(x.saldo) + '; si ese saldo ya lo tenía descontado, deje solo uno de los dos';
      }), venia, cargaFechaVieja_(fecha), cargaPoco_(monto, 'que el abono sea de'), bajadas.length ? ['revise: en la hoja Facturas también bajó el saldo de ' + bajadas.slice(0, 4).join(', ') + '; si es este mismo pago, deje solo uno de los dos'] : [], cargaAbonosSueltos_(t.id, hojas, antes), cargaNota_(nota, c ? 'sale en el recibo del cliente' : 'la ve el asistente'), decia);
    });
  });
}

// ---------- Entregas nuevas en consignación ----------

/** Ese equipo ya lo tiene ese cliente: si el archivo dice otra cosa, se dice en vez de callarlo. */
function cargaEntregaQueYaEsta_(c, f, fecha, precio, abonado) {
  var cual = 'Ese equipo ya está en consignación con ese cliente';
  if (precio !== pesos_(c.precio_pactado)) throw err_('VALIDATION', cual + ', a ' + formatoPesos_(c.precio_pactado) + '. Si el precio es otro, corríjalo en Cartera › Consignación.');
  if (soloFecha_(c.fecha_entrega) && soloFecha_(c.fecha_entrega) !== fecha) throw err_('VALIDATION', cual + ', desde el ' + fechaTexto_(c.fecha_entrega) + '. Si la fecha es otra, corríjala en Cartera › Consignación.');
  if (!vacio_(f.abonado) && abonado !== pesos_(c.abonado_migrado)) throw err_('VALIDATION', cual + ' y en la app ha pagado ' + formatoPesos_(c.abonado_migrado) + '. Lo que lleva pagado hoy va en la hoja "Consignación", en "Total que ha pagado".');
}
/** Filas seguidas con la misma fecha y cliente son una sola entrega. */
function cargaEntregas_(filas, inf, usuario, hojas) {
  cargaSeguidas_(filas, ['fecha', 'cliente']).forEach(function (g) {
    var f0 = g.filas[0];
    cargaFila_(inf, g.filas.map(function (f) { return f.fila; }).join(', '), (vacio_(f0.cliente) ? '' : f0.cliente + ' · ') + g.filas.length + (g.filas.length === 1 ? ' equipo' : ' equipos'), function () {
      if (vacio_(f0.cliente)) throw err_('VALIDATION', 'Falta el cliente. Escríbalo en todas las filas, también si es la misma entrega.');
      var cliente = cargaTercero_(f0.cliente, 'el cliente'), fecha = cargaFecha_(f0.fecha, 'de la entrega'), abiertas = {}, yaEstan = [], pagado = 0, abonos = {}, bajos = [], otras = [];
      if (!fecha) throw err_('VALIDATION', 'Falta la fecha de la entrega. Escríbala en todas las filas, también si es la misma entrega.');
      filas_('consignaciones').forEach(function (c) { if (consigEstado_(c) === 'en_consignacion') abiertas[String(c.equipo_id)] = c; });
      function laTiene(imei) { var e = equipoPorImei_(imei), c = e ? abiertas[String(e.id)] : null; return !!c && String(c.tercero_id) === String(cliente.id); }
      var equipos = cargaCadaFila_(g.filas, 'entrega', function (f) {
        var e = cargaEquipoDeFila_(f), c = abiertas[String(e.id)], p = buscar_('productos', 'id', e.producto_id);
        var precio = cargaPesos_(vacio_(f.precio) ? 0 : f.precio, 'el precio de la fila ' + f.fila, CARGA_PESOS_EQUIPO), abonado = vacio_(f.abonado) ? 0 : cargaPesos_(f.abonado, 'lo que ha pagado en la fila ' + f.fila, 10000, { cero: true });
        if (abonado > precio) throw err_('VALIDATION', 'Revise la fila ' + f.fila + ': ha pagado ' + formatoPesos_(abonado) + ', más que el precio (' + formatoPesos_(precio) + ').');
        if (c && String(c.tercero_id) === String(cliente.id)) { cargaRepetido_(f, hojas.entregas); yaEstan.push({ c: c, f: f, precio: precio, abonado: abonado }); return null; }
        if (f._corrige && f._corrige.col === 'imei' && laTiene(f._corrige.era)) throw cargaCorrigio_('entregas', f._cambios);
        otras = otras.concat(cargaSigueLoDeAntes_(f, function (era) { return normImei_(era('imei')) !== normImei_(f.imei) && laTiene(era('imei')); }));
        if (bajoMinimo_(precio, precioPara_(e, p, cliente))) bajos.push(f.fila);
        if (abonado) { abonos[String(e.id)] = abonado; pagado += abonado; }
        return { equipo_id: e.id, precio_pactado: precio };
      }).filter(Boolean);
      if (!equipos.length) { yaEstan.forEach(function (x) { cargaEntregaQueYaEsta_(x.c, x.f, fecha, x.precio, x.abonado); }); return []; }
      if (yaEstan.length) otras.unshift('revise: ' + cargaVarios_(yaEstan.map(function (x) { return 'el IMEI ' + x.f.imei + ' (fila ' + x.f.fila + ') ya lo tiene en consignación desde el ' + fechaTexto_(x.c.fecha_entrega) + ' a ' + formatoPesos_(x.c.precio_pactado); }), 4) + '. Aquí ' + (equipos.length === 1 ? 'entra el otro' : 'entran los otros ' + equipos.length));
      var nota = cargaNotas_(g.filas, 300), r = accionEntregarConsignacion_({ cliente_id: cliente.id, fecha: fecha, equipos: equipos, nota: nota, confirmar_minimo: true, confirmar_reparacion: true }, usuario);
      filas_('consignaciones').forEach(function (c) { // lo que ya había pagado, como en la hoja Consignación: sin mover la caja
        var a = String(c.lote) === r.lote ? abonos[String(c.equipo_id)] : 0;
        if (!a) return;
        actualizar_('consignaciones', c, { abonado_migrado: a });
        registrarBitacora_(usuario.email, 'cargarDatos', 'consignaciones', c.id, { abonado_migrado: '' }, { abonado_migrado: a });
      });
      return (cargaIgual_(cliente.nombre, f0.cliente) ? [] : ['a nombre de ' + cliente.nombre]).concat('entrega ' + r.lote + ' del ' + fechaTexto_(fecha) + ' por ' + formatoPesos_(r.total_cop) + (pagado ? ', ya pagó ' + formatoPesos_(pagado) : ''),
        bajos.length ? ['revise el precio de la fila ' + bajos.join(', ') + ': queda por debajo de la ganancia protegida'] : [], cargaNota_(nota, 'sale en la remisión del cliente'), otras);
    });
  });
}

// ---------- Pedidos, pagos y fletes ----------

/** Los equipos ya están vendidos a ese cliente: si el precio, la fecha o la plata del archivo no coinciden con la app, se dice en vez de callarlo. */
function cargaVentaQueYaEsta_(lista, fecha, todas, numero) {
  var facturas = {}, filas = [], cambio = [], abono = 0, pagado = 0, llego = 0, entro = [], dice = [], porCuenta = {};
  function contado(x) { return /contado/.test(norm_(x)); }
  lista.forEach(function (x) {
    if (!vacio_(x.f.precio) && cargaNumero_(x.f.precio, 'el precio') !== pesos_(x.l.precio_cop)) throw err_('VALIDATION', 'El IMEI ' + x.f.imei + ' ya está en la factura ' + x.v.numero + ' a ' + formatoPesos_(x.l.precio_cop) + '. Si el precio es otro, corríjalo en la app.');
    if (soloFecha_(x.v.fecha) && soloFecha_(x.v.fecha) !== fecha) throw err_('VALIDATION', 'El IMEI ' + x.f.imei + ' ya está en la factura ' + x.v.numero + ', del ' + fechaTexto_(x.v.fecha) + '. Si la fecha es otra, corríjala en la app.');
    if (numero && !mismoNumeroVenta_(numero, x.v.numero)) throw err_('VALIDATION', 'El IMEI ' + x.f.imei + ' ya está en la factura ' + x.v.numero + ' y aquí dice ' + textoDato_(numero, 20) + '. El número de una factura no se cambia: deje esa celda vacía.');
    filas.push(x.f);
    if (!cambio.length) cambio = (x.f._cambios || []).filter(function (c) { return c.col === 'abono' || c.col === 'medio' || (c.col === 'forma' && contado(x.f.forma) !== contado(x.v.tipo)); });
    if (facturas[x.v.id]) return;
    facturas[x.v.id] = x.v.numero;
    pagado += pesos_(x.v.total_cop) - pesos_(x.v.saldo);
    aplicacionesDeVenta_(x.v.id).forEach(function (a) {
      var b = buscar_('abonos', 'id', a.abono_id) || {}, uno = { cuenta: String(b.cuenta_id), aqui: pesos_(a.monto_cop), entero: Math.max(pesos_(b.monto_cop), pesos_(a.monto_cop)) };
      entro.push(uno); llego += uno.entero;
    });
  });
  if (cambio.length) filas = todas.filter(function (f) { return facturas[(buscar_('venta_lineas', 'id', (equipoPorImei_(f.imei) || {}).venta_linea_id) || {}).venta_id]; }); // el abono de una factura sale de todas sus filas, también de las que no cambiaron
  var supuesto = cargaDeContado_(filas);
  filas.forEach(function (f, i) {
    var v = !vacio_(f.abono) ? f.abono : contado(f.forma) ? supuesto[i] : '', n = vacio_(v) ? 0 : cargaNumero_(v, 'el abono');
    if (n > 0) { abono += n; dice.push({ medio: f.medio, monto: n }); }
  });
  var delMedio = cambio.filter(function (c) { return c.col === 'medio'; }).length;
  if (delMedio ? !dice.length && (!pagado || delMedio === cambio.length) : cambio.length ? abono === pagado : abono <= pagado) return;
  dice.forEach(function (d) { var k = vacio_(d.medio) ? '' : String(cargaCuenta_(d.medio).id); porCuenta[k] = (porCuenta[k] || 0) + d.monto; });
  if (dice.length && Object.keys(porCuenta).every(function (k) { // en la app entró en varios abonos o en uno solo, quizá con plata que sobró para otra factura
    var suyos = entro.filter(function (x) { return x.cuenta === k; });
    return k ? abonosSuma_(suyos, 'aqui') === porCuenta[k] || suyos.some(function (x) { return x.aqui === porCuenta[k] || x.entero === porCuenta[k]; }) : abono <= pagado;
  })) return;
  var num = Object.keys(facturas).map(function (k) { return facturas[k]; }).join(', ');
  if (cambio.length && abono <= llego) throw cargaCorrigio_('ventas', cambio, 'en la factura ' + num);
  throw err_('VALIDATION', 'Ya está en la factura ' + num + ', que lleva pagado ' + formatoPesos_(pagado) + '. El abono que falta regístrelo en Cartera › Abonos.');
}
function cargaPedidoPorNumero_(numero) {
  var n = norm_(numero);
  return n ? filas_('pedidos').filter(function (p) { return norm_(p.numero) === n && !anulado_(p); })[0] || cargaSeLlamaba_('pedidos', numero) : null;
}

/**
 * A cuánto estaba el USDT el día de un pedido o de un flete: lo escrito, lo que quedó guardado o, si no se sabe, lo de hoy.
 * En la hoja no hay a quién preguntarle: con la de hoy se carga y la vista previa lo dice, para corregirla después si la recuerda.
 */
function cargaTasaDelDia_(dada, fecha) {
  var t = vacio_(dada) ? comprasTasaDelDia_(fecha || hoyISO_()) : dada;
  if (t) return { tasa: t, nota: [] };
  t = tasaVigente_().valor;
  if (!t) return { tasa: '', nota: [] };
  return { tasa: t, nota: ['no quedó guardada la tasa del ' + fechaTexto_(fecha) + ': se anota con la de hoy, ' + formatoPesos_(t) + ', y se puede corregir en Compras'] };
}

/** Lo que pagó de ese pedido el mismo día dice a cuánto estaba. Una fecha o una tasa que no se entienda se avisa en la fila del pago. */
function cargaTasaDeSuPago_(pagos, pedido, fecha) {
  return (pagos || []).reduce(function (t, x) {
    if (t || norm_(x.pedido) !== pedido || vacio_(x.tasa)) return t;
    try { return cargaFecha_(x.fecha) === fecha ? cargaTasa_(x.tasa) : ''; } catch (e) { return ''; }
  }, '');
}

/** La fila del grupo que trae `campo`. Si dos dicen cosas distintas, quizá son dos pedidos con el mismo nombre: tomar la primera callaría la otra. */
function cargaUnaSola_(grupo, campo, distintas) {
  var con = grupo.filter(function (f) { return !vacio_(f[campo]); }), distinta = con.filter(function (f) { return cargaCanon_(campo, f[campo]) !== cargaCanon_(campo, con[0][campo]); })[0];
  if (distinta) throw err_('VALIDATION', 'Las filas ' + con[0].fila + ' y ' + distinta.fila + ' tienen el mismo nombre de pedido, pero ' + distintas + '. Si son dos pedidos, póngales nombres distintos.');
  return con[0] || null;
}
function cargaLlegaron_(f) { return vacio_(f.llegaron) ? 0 : cargaNumero_(f.llegaron, 'cuántos llegaron en la fila ' + f.fila); }
function cargaPedidos_(filas, inf, usuario, hojas) {
  var orden = [], grupos = {};
  filas.forEach(function (f) { var k = norm_(f.pedido); if (!grupos[k]) { grupos[k] = []; orden.push(k); } grupos[k].push(f); });
  orden.forEach(function (k) {
    var g = grupos[k], f0 = g[0];
    cargaFila_(inf, g.map(function (f) { return f.fila; }).join(', '), 'Pedido ' + (f0.pedido || '(sin nombre)'), function () {
      if (!k) throw err_('VALIDATION', 'Póngale un nombre o número al pedido.');
      var ya = cargaPedidoPorNumero_(f0.pedido), conProv = cargaUnaSola_(g, 'proveedor', 'proveedores distintos'), conFecha = cargaUnaSola_(g, 'fecha', 'fechas distintas');
      if (ya) {
        var suyas = filas_('pedido_lineas').filter(function (l) { return String(l.pedido_id) === String(ya.id) && !bool_(l.anulada); });
        var otras = g.filter(function (f) {
          var pr = vacio_(f.equipo) ? null : cargaProducto_(f.equipo, [], usuario);
          return pr && (vacio_(f.cantidad) || vacio_(f.valor_usdt) || !suyas.some(function (l) { return String(l.producto_id) === String(pr.id) && num_(l.cantidad) === cargaNumero_(f.cantidad, 'la cantidad') && num_(l.valor_unit_usdt) === cargaNumero_(f.valor_usdt, 'el valor en USDT'); }));
        });
        if (otras.length) throw err_('VALIDATION', 'El pedido ' + ya.numero + ' ya está en la app y no dice lo mismo que ' + (otras.length === 1 ? 'la fila ' : 'las filas ') + otras.map(function (f) { return f.fila; }).join(', ') + '. Cámbielo en Compras › Pedidos USDT.');
        if (conProv && String(cargaTercero_(conProv.proveedor, 'el proveedor').id) !== String(ya.proveedor_id)) throw err_('VALIDATION', 'El pedido ' + ya.numero + ' ya está en la app a nombre de ' + cargaNombreDe_(ya.proveedor_id) + '. Si el proveedor es otro, cámbielo en Compras › Pedidos USDT.');
        if (conFecha && cargaFecha_(conFecha.fecha, 'del pedido') !== soloFecha_(ya.fecha)) throw err_('VALIDATION', 'El pedido ' + ya.numero + ' ya está en la app, del ' + fechaTexto_(ya.fecha) + '. Si la fecha es otra, cámbiela en Compras › Pedidos USDT.');
        var recibidos = suyas.reduce(function (s, l) { return s + num_(l.recibidos); }, 0), dice = g.reduce(function (s, f) { return s + cargaLlegaron_(f); }, 0);
        if (dice > recibidos + (hojas.nuevos || []).filter(function (f) { return norm_(f.pedido) === k; }).length) throw err_('VALIDATION', 'Dice que llegaron ' + dice + ' y en la app ' + (recibidos === 1 ? 'hay 1 recibido' : 'hay ' + recibidos + ' recibidos') + '. Escriba los que llegaron en la hoja "Equipos nuevos", con el nombre del pedido, o recíbalos en Compras › Recepción.');
        return [];
      }
      g.forEach(function (f) { if (f._corrige && f._corrige.col === 'pedido' && cargaPedidoPorNumero_(f._corrige.era)) throw cargaCorrigio_('pedidos', f._cambios); });
      var llegaron = 0, out = [];
      if (!conProv) throw err_('VALIDATION', 'Falta el proveedor.');
      var lineas = g.map(function (f) {
        if (vacio_(f.equipo)) throw err_('VALIDATION', 'Falta el equipo en la fila ' + f.fila + '.');
        if (vacio_(f.cantidad)) throw err_('VALIDATION', 'Falta la cantidad en la fila ' + f.fila + '.');
        if (vacio_(f.valor_usdt)) throw err_('VALIDATION', 'Falta el valor de cada uno en USDT en la fila ' + f.fila + '.');
        llegaron += cargaLlegaron_(f);
        out = out.concat(cargaSigueLoDeAntes_(f, function (era) { return norm_(era('pedido')) !== k && cargaPedidoPorNumero_(era('pedido')); }));
        return { producto_id: cargaProducto_(f.equipo, out, usuario).id, cantidad: Math.round(montoDato_(cargaNumero_(f.cantidad, 'la cantidad'), 'la cantidad')), valor_unit: cargaUsdt_(f.valor_usdt, 'el valor de cada uno', CARGA_USDT_EQUIPO) };
      });
      var fecha = conFecha ? cargaFecha_(conFecha.fecha, 'del pedido') : '';
      var dia = cargaTasaDelDia_(fecha ? cargaTasaDeSuPago_(hojas.pagos, k, fecha) : '', fecha);
      var p = accionGuardarPedido_({ numero: textoDato_(f0.pedido, 40), fecha: fecha, proveedor_id: cargaProveedor_(conProv.proveedor, usuario), moneda: 'USDT', tasa: dia.tasa, nota: cargaNotas_(g, 200), lineas: lineas }, usuario);
      return [p.unidades + (p.unidades === 1 ? ' equipo' : ' equipos') + ' por ' + formatoUsdt_(p.total)].concat(out, dia.nota, llegaron ? ['los ' + llegaron + ' que llegaron van en la hoja "Equipos nuevos" con el nombre del pedido, o se unen en Compras › Pedidos USDT'] : []);
    });
  });
}

/** "¿Ya se pagó?" Vacía quiere decir que sí: la fila trae la tasa y la cuenta. Si dice las dos cosas ("pagado la mitad", "ya no debo nada") o lo que va a pasar ("pago en enero"), se pregunta. */
function cargaPagado_(v) {
  var s = norm_(v), resto = s.replace(/\b(no|sin) (se |lo |ha |he |han )*pag\w*|por pagar/g, ' ').trim(), debe = resto !== s || /falta|pendiente|deb[eo]|(^| )no\b/.test(resto);
  var pago = !s || /pagad|pague\b|^(ya )?(lo |se )?pago$|^(si|s|x|1|ok|ya|listo|true)\b/.test(resto);
  if (debe === pago || /\b(no|nada|ni)\b.*(falta|pend|deb)|mitad|medias|parte|parcial/.test(resto)) throw cargaNoEntiendo_('si ya se pagó', v, 'Escriba "Pagado" o "Falta por pagar".');
  return pago;
}
/**
 * Qué se pagó: "flete", "aduana", "mercancia" u otro costo con su nombre. "Anticipo", "2do abono" o "saldo final" es plata de la mercancía: como otro costo subiría el valor de los equipos
 * y el pedido seguiría debiéndose. "Seguro del pedido" o "comisión del pago" no lo es, y al revés bajaría lo que se le debe al proveedor: si mezcla las dos cosas, '' para que se pregunte.
 */
function cargaConcepto_(v, pedido) {
  var s = norm_(v), suyas = norm_(pedido).split(/[^a-z0-9]+/), plata = 0;
  if (/flete|envio|transporte/.test(s)) return 'flete';
  if (/aduana|impuesto/.test(s)) return 'aduana';
  if (!s || /^otros?( costos?| gastos?)?$/.test(s)) return s || 'mercancia';
  var otras = s.split(/[^a-z0-9]+/).filter(function (x) {
    if (/^(mercanc|anticip|abon|pag|cuota|equipo|pedido|compra|saldo|giro|transferencia|proveedor|iphone|celular|telefono|inicial|final|parcial|total|resto|restante|mitad|parte)/.test(x)) { plata++; return false; }
    return x && suyas.indexOf(x) === -1 && !/^(\d+(er|ero|do|da|ra|to|ta)?|de|del|la|las|el|los|a|al|y|por|para|con|en|un|una|otr[oa]|primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa])$/.test(x);
  });
  return !otras.length ? (plata ? 'mercancia' : '') : plata ? '' : s;
}
function cargaPagos_(filas, inf, usuario, hojas) {
  var vistos = {}; // dos pagos iguales en el archivo son dos pagos; subir el archivo otra vez no los repite
  var sinFila = Object.assign({}, mapa_('pagos_proveedor'), mapa_('cuentas_por_pagar')), entraron = []; // lo que la app ya tenía y ninguna fila del archivo dice
  filas.forEach(function (f) {
    var habia = [], antes = [];
    cargaFila_(inf, f.fila, 'Pedido ' + (f.pedido || '(sin nombre)') + ' · ' + (f.que || 'pago'), function () {
      var p = cargaPedidoPorNumero_(f.pedido), concepto = cargaConcepto_(f.que, f.pedido);
      if (f._ya && !(p && concepto)) return []; // ya se cargó: solo cuenta para distinguir dos iguales
      var pagado = cargaPagado_(f.pagado), fecha = cargaFecha_(f.fecha, 'del pago');
      function vez(k) { vistos[k] = (vistos[k] || 0) + 1; return vistos[k]; }
      if (vacio_(f.pedido)) throw err_('VALIDATION', 'Falta el nombre del pedido. Escríbalo igual que en la hoja Pedidos.');
      if (!p) throw err_('VALIDATION', 'No encuentro el pedido "' + textoDato_(f.pedido, 40) + '". Escríbalo igual que en la hoja Pedidos.');
      if (vacio_(f.usdt)) throw err_('VALIDATION', 'Falta cuántos USDT son.');
      if (vacio_(f.pagado) && vacio_(f.tasa) && vacio_(f.desde)) throw err_('VALIDATION', 'Diga en "¿Ya se pagó?" si está "Pagado" o "Falta por pagar".');
      if (!concepto) throw cargaNoEntiendo_('qué es', f.que, 'Si es plata de los equipos, escriba "Mercancía"; si es otro costo del pedido, escriba solo su nombre, por ejemplo "Seguro".');
      var usdt = cargaUsdt_(f.usdt, 'los USDT', concepto === 'mercancia' ? 1e9 : CARGA_USDT_EQUIPO);
      var deudas = filas_('cuentas_por_pagar').filter(function (d) { return String(d.pedido_id) === String(p.id) && !anulado_(d) && norm_(d.concepto) === concepto; });
      var tasa = vacio_(f.tasa) ? '' : cargaTasa_(f.tasa);
      if (pagado && !tasa) throw err_('VALIDATION', 'Escriba la tasa a la que pagó.');
      if (pagado && vacio_(f.desde)) throw err_('VALIDATION', 'Diga desde qué cuenta lo pagó.');
      if (f._corrige && (pagado ? f._corrige.col !== 'pagado' : concepto !== 'mercancia')) { // la app ya dice lo mismo, o se corrige allá
        var cuenta = pagado ? cargaCuenta_(f.desde).id : '';
        if (deudas.some(function (d) {
          var suyos = filas_('pagos_proveedor').filter(function (x) {
            return String(x.cxp_id) === String(d.id) && !anulado_(x) && (concepto !== 'mercancia' || num_(x.monto) === usdt) && (!tasa || num_(x.tasa) === tasa) && (!fecha || soloFecha_(x.fecha) === fecha) && (!cuenta || String(x.cuenta_id) === String(cuenta));
          });
          if ((concepto !== 'mercancia' && num_(d.valor) !== usdt) || pagado !== suyos.length > 0) return false;
          suyos.concat(d).forEach(function (x) { delete sinFila[x.id]; });
          return true;
        })) return [];
        throw cargaCorrigio_('pagos', f._cambios);
      }
      /** Lo que decía esa fila antes sigue en la app: ese pago, o ese costo del pedido. */
      function sigue(era) {
        var suConcepto = cargaConcepto_(era('que'), era('pedido')), suPedido = cargaPedidoPorNumero_(era('pedido')), monto = cargaNumero_(era('usdt'), 'los USDT');
        return suPedido && (suConcepto !== 'mercancia' || cargaPagado_(era('pagado'))) && filas_('cuentas_por_pagar').some(function (d) {
          return String(d.pedido_id) === String(suPedido.id) && !anulado_(d) && norm_(d.concepto) === suConcepto && (suConcepto !== 'mercancia' ? num_(d.valor) === monto : filas_('pagos_proveedor').some(function (x) {
            return String(x.cxp_id) === String(d.id) && !anulado_(x) && num_(x.monto) === monto && (vacio_(era('tasa')) || num_(x.tasa) === cargaTasa_(era('tasa')));
          }));
        });
      }
      if (concepto === 'mercancia') {
        if (!deudas.length) throw err_('INTERNAL', 'El pedido no tiene su cuenta por pagar.');
        if (monedaPedido_(p) !== 'USDT') throw err_('VALIDATION', 'El pedido ' + p.numero + ' es en pesos y esta hoja es en USDT: registre ese pago en Compras.');
        if (!pagado) { // lo que falta por pagar ya queda pendiente al crear el pedido
          if (cargaSigueLoDeAntes_(f, sigue).length) throw cargaCorrigio_('pagos', f._cambios);
          return [];
        }
        var hechos = filas_('pagos_proveedor').filter(function (x) { return String(x.cxp_id) === String(deudas[0].id) && !anulado_(x) && num_(x.monto) > 0; });
        var hecho = hechos.filter(function (x) { return num_(x.monto) === usdt && num_(x.tasa) === tasa && (!fecha || soloFecha_(x.fecha) === fecha); })[vez([p.id, usdt, tasa, fecha].join('|')) - 1];
        if (hecho) delete sinFila[hecho.id];
        if (hecho || f._ya) return [];
        var decia = cargaSigueLoDeAntes_(f, sigue);
        accionPagarProveedor_({ cxp_id: deudas[0].id, cuenta_id: cargaCuenta_(f.desde).id, fecha: fecha, monto: usdt, tasa: tasa, nota: textoDato_(f.nota, 200) }, usuario);
        habia = hechos; antes = decia;
        return ['pago de ' + formatoUsdt_(usdt) + ' a ' + formatoPesos_(tasa)];
      }
      var ya = deudas.filter(function (d) { return num_(d.valor) === usdt; })[vez([p.id, concepto, usdt].join('|')) - 1];
      if (ya) delete sinFila[ya.id];
      if (f._ya || (ya && (!pagado || num_(ya.saldo) <= 0))) return [];
      if (ya) { // estaba por pagar y ahora dice que ya se pagó
        var debia = num_(ya.saldo);
        accionPagarProveedor_({ cxp_id: ya.id, cuenta_id: cargaCuenta_(f.desde).id, fecha: fecha, monto: debia, tasa: tasa, nota: textoDato_(f.nota, 200) }, usuario);
        return ['pago del ' + concepto + ': ' + formatoUsdt_(debia) + ' a ' + formatoPesos_(tasa)];
      }
      var dia = cargaTasaDelDia_(tasa, fecha);
      var decian = cargaSigueLoDeAntes_(f, sigue);
      accionRegistrarFlete_({ pedido_id: p.id, concepto: concepto, fecha: fecha, valor: usdt, moneda: 'USDT', tasa: dia.tasa, nota: textoDato_(f.nota, 200), pago: pagado ? { cuenta_id: cargaCuenta_(f.desde).id, tasa: tasa, fecha: fecha } : null }, usuario);
      habia = deudas; antes = decian;
      return [concepto + ' de ' + formatoUsdt_(usdt) + (pagado ? ', pagado a ' + formatoPesos_(tasa) : ', por pagar')].concat(dia.nota);
    });
    if (habia.length || antes.length) entraron.push({ cambio: inf.cambios[inf.cambios.length - 1], habia: habia, antes: antes });
  });
  // Si a una fila ya cargada le cambian varias celdas o la mueven, parece otra y entra aparte: quedaría dos veces. No hay cómo saberlo, así que se avisa.
  entraron.forEach(function (x) {
    var otros = x.habia.filter(function (r) { return sinFila[r.id]; }).map(function (r) { return comprasDinero_(num_(vacio_(r.monto) ? r.valor : r.monto), monedaCuenta_(r)) + ' del ' + fechaTexto_(r.fecha); });
    if (!otros.length) { x.cambio.detalle += x.antes.map(function (t) { return ' · ' + t; }).join(''); return; } // lo de antes quedó en otro pedido o como otro costo
    var ojo = 'el pedido ya tenía ' + (otros.length === 1 ? 'otro de ' + otros[0] : 'otros: ' + otros.slice(0, 3).join(', ') + (otros.length > 3 ? '…' : '')) +
      ', que este archivo no trae. Si es ' + (otros.length === 1 ? 'el mismo' : 'uno de esos') + ' corregido, primero anule el anterior en Compras';
    x.cambio.detalle += ' · revise: ' + ojo;
    inf.avisos.push({ fila: x.cambio.fila, que: x.cambio.que, detalle: ojo });
  });
}

// ---------- Gastos ----------

function cargaCategoria_(nombre) {
  var c = cargaDeNombre_('categorias_gasto', nombre);
  if (!c) throw err_('VALIDATION', 'No existe la categoría "' + textoDato_(nombre, 60) + '". Créela en Finanzas › Categorías.');
  return c;
}
function cargaGastos_(filas, inf, usuario) {
  filas.forEach(function (f) {
    cargaFila_(inf, f.fila, f.que || f.id, function () {
      if (vacio_(f.categoria)) return [];
      var g = cargaDeFila_('gastos', f.id, 'el gasto de esa fila', 'Un gasto nuevo va en la hoja "Gastos nuevos".'), c = cargaCategoria_(f.categoria);
      if (String(g.categoria_id) === String(c.id)) return [];
      accionReclasificarGastos_({ ids: [g.id], categoria_id: c.id }, usuario);
      return ['pasa a ' + c.nombre];
    });
  });
}

/** Un gasto por el mismo valor, a tres días o menos, que ya estaba en la app con otro nombre u otra fecha (también los que ella anota sola, como los intereses): puede ser el mismo. Los que el archivo trae en su propia fila no. */
function cargaGastoParecido_(fecha, valor, dice, antes) {
  var g = antes.gastos.filter(function (x) { return x.valor === valor && x.fecha >= sumarDias_(fecha, -3) && x.fecha <= sumarDias_(fecha, 3) && !dice[[x.fecha, x.valor, norm_(x.que)].join('|')]; })[0];
  return g ? ['revise: en la app ya hay un gasto de ' + formatoPesos_(valor) + ' del ' + fechaTexto_(g.fecha) + ', "' + textoDato_(g.que, 60) + '". Si es el mismo, borre esta fila'] : [];
}
/** Un gasto por fila. Sin "Pagado desde" no sale de ninguna cuenta. El que ya está en la app (misma fecha, descripción y valor) no se repite. */
function cargaGastosNuevos_(filas, inf, usuario, hojas, antes) {
  var vistos = {}, estan = {}, dice = cargaCuantas_(filas, clave);
  function clave(d) { return [cargaFecha_(d('fecha'), 'del gasto'), pesos_(cargaNumero_(d('valor'), 'el valor')), norm_(textoDato_(d('que'), 200))].join('|'); }
  function sigue(era) { var k = clave(era); return (estan[k] || []).length > (dice[k] || 0); }
  filas_('gastos').forEach(function (g) { // los que la app anotó sola (4x1000, intereses, arreglos) no son los de esta hoja
    var k = [soloFecha_(g.fecha) || '', pesos_(g.valor), norm_(g.descripcion)].join('|');
    if (!bool_(g.anulado) && (gastosEditable_(g) || gastosOrigen_(g) === 'por_pagar')) (estan[k] = estan[k] || []).push(g);
  });
  function suCategoria(f, g) { return !vacio_(f.categoria) && String(cargaCategoria_(f.categoria).id) === String(g.categoria_id); }
  function suCuenta(f, g) { return (vacio_(f.desde) ? '' : String(cargaCuenta_(f.desde).id)) === String(g.cuenta_id || ''); }
  var suyos = cargaCasar_(filas, function (f) { return estan[clave(function (c) { return f[c]; })]; }, [
    function (f, g) { return suCategoria(f, g) && suCuenta(f, g); },
    function (f, g) { return suCategoria(f, g) && vacio_(f.desde); },
    suCategoria, suCuenta,
    function () { return true; }
  ]);
  filas.forEach(function (f, i) {
    cargaFila_(inf, f.fila, f.que || 'Gasto', function () {
      var que = textoDato_(f.que, 200), fecha = cargaFecha_(f.fecha, 'del gasto');
      if (!que) throw err_('VALIDATION', 'Falta la descripción: diga en qué se gastó.');
      if (!fecha) throw err_('VALIDATION', 'Falta la fecha del gasto.');
      if (vacio_(f.valor)) throw err_('VALIDATION', 'Falta el valor del gasto.');
      var valor = cargaPesos_(f.valor, 'el valor', 1000);
      var k = [fecha, valor, norm_(que)].join('|'), otroIgual = !!vistos[k] || !!(estan[k] || []).length, ya = suyos[i]; // el otro igual ya es de otra fila
      vistos[k] = true;
      if (f._ya) return [];
      if (vacio_(f.categoria)) throw err_('VALIDATION', 'Falta la categoría. Los nombres están en la hoja "Categorías de gasto".');
      var cat = cargaCategoria_(f.categoria), c = vacio_(f.desde) ? null : cargaCuenta_(f.desde);
      if (c && monedaCuenta_(c) === 'USDT') throw err_('VALIDATION', 'Los gastos en USDT regístrelos en la app, con su tasa.');
      if (ya) {
        var suya = buscar_('categorias_gasto', 'id', ya.categoria_id), cuenta = vacio_(ya.cuenta_id) ? null : buscar_('cuentas', 'id', ya.cuenta_id);
        if (String(ya.categoria_id) !== String(cat.id)) throw err_('VALIDATION', 'Ese gasto ya está en la app, en la categoría ' + (suya ? suya.nombre : ya.subcategoria) + '. Si es otra, cámbiela en Finanzas › Gastos.');
        if (c && (!cuenta || cuenta.id !== c.id)) throw err_('VALIDATION', 'Ese gasto ya está en la app, ' + (cuenta ? 'pagado desde ' + cuenta.nombre : 'sin decir de qué cuenta salió') + '. Si salió de ' + c.nombre + ', cámbielo en Finanzas › Gastos.');
        return [];
      }
      if (f._corrige && cargaSigueLoDeAntes_(f, sigue).length) throw cargaCorrigio_('gastos_nuevos', f._cambios);
      var decia = cargaSigueLoDeAntes_(f, sigue).concat(cargaGastoParecido_(fecha, valor, dice, antes));
      accionGuardarGasto_({ fecha: fecha, descripcion: que, categoria_id: cat.id, monto: valor, cuenta_id: c ? c.id : '', confirmar_repetido: otroIgual }, usuario);
      return [formatoPesos_(valor) + ' del ' + fechaTexto_(fecha) + ' en ' + cat.nombre + (c ? ', pagado desde ' + c.nombre + cargaSinCaja_(c, fecha) : ', sin sacarlo de ninguna cuenta')].concat(decia);
    });
  });
}

// ---------- Plantilla con los datos de hoy ----------

function cargaONada_(v) { return vacio_(v) || num_(v) === 0 ? '' : num_(v); }
function cargaFilaCuenta_(c) {
  return { nombre: c.nombre, tipo: vacio_(c.tipo) ? '' : c.tipo.charAt(0).toUpperCase() + c.tipo.slice(1), moneda: monedaCuenta_(c) === 'USDT' ? 'USDT' : 'Pesos', gmf: bool_(c.gmf) ? 'Sí' : 'No', saldo: vacio_(c.fecha_saldo) ? '' : num_(c.saldo_inicial), fecha: soloFecha_(c.fecha_saldo) || '', tasa: cargaONada_(c.tasa_inicial), nota: c.nota };
}
function cargaFilaCliente_(t, debe) {
  return { id: t.id, nombre: t.nombre, tipo: String(t.tipo).split(',').join(' y '), debe: cargaONada_(debe), telefono: String(t.telefono_whatsapp || ''), documento: String(t.documento || ''), ciudad: t.ciudad, direccion: t.direccion, plazo: cargaONada_(t.plazo_dias), margen_pct: norm_(t.margen_tipo) === 'pct' ? num_(t.margen_valor) : '', margen_cop: norm_(t.margen_tipo) === 'cop' ? num_(t.margen_valor) : '' };
}

/** datosPlantilla {} → {hojas:{cuentas:[…], negocio:{clave: valor}, clientes:[…], equipos:[…], facturas:[…], consignaciones:[…], gastos:[…]}, categorias:[nombres]}. La app arma el Excel. */
function accionDatosPlantilla_() {
  var ter = mapa_('terceros'), bod = mapa_('bodegas'), pro = mapa_('productos'), eqs = mapa_('equipos'), cats = mapa_('categorias_gasto'), p = parametros_(), emp = accionGetEmpresa_(), debe = {};
  function vivo(r, k) { return vacio_(r[k]) || bool_(r[k]); }
  function equipo(e) { return e && pro[e.producto_id] ? nombreProducto_(pro[e.producto_id]) : ''; }
  function nombre(id) { return ter[id] ? ter[id].nombre : String(id || ''); }
  function margen(m) { return vacio_(p[m + '_valor']) ? '' : norm_(p[m + '_tipo']) === 'cop' ? num_(p[m + '_valor']) : String(num_(p[m + '_valor'])).replace('.', ',') + ' %'; }
  var ventas = filas_('ventas').filter(function (v) { return norm_(v.estado) !== 'anulada'; });
  ventas.forEach(function (v) { debe[v.cliente_id] = (debe[v.cliente_id] || 0) + pesos_(v.saldo); });
  var prestamos = filas_('prestamos').filter(function (x) { return vivo(x, 'activo'); }), pr = prestamos.length === 1 ? prestamos[0] : null;
  return {
    fecha: ahoraISO_(),
    hojas: {
      cuentas: filas_('cuentas').filter(function (c) { return vivo(c, 'activa'); }).map(cargaFilaCuenta_),
      negocio: {
        nombre: vacio_(p.empresa_nombre) ? '' : emp.nombre, documento: emp.documento, direccion: emp.direccion, ciudad: emp.ciudad, telefono: emp.telefono, correo: emp.correo, condiciones: emp.condiciones,
        margen: margen('margen_general'), ganancia_minima: margen('proteccion'), plazo: parametroNum_('plazo_credito', 15),
        prestamo_capital: pr ? num_(pr.saldo_capital) : '', prestamo_tasa: pr ? String(redondear_(num_(pr.tasa_mensual) * 100, 2)).replace('.', ',') + ' %' : ''
      },
      clientes: filas_('terceros').filter(function (t) { return vivo(t, 'activo'); }).map(function (t) { return cargaFilaCliente_(t, debe[t.id]); }).sort(function (a, b) { return num_(b.debe) - num_(a.debe) || (norm_(a.nombre) < norm_(b.nombre) ? -1 : 1); }),
      equipos: filas_('equipos').filter(function (e) { return esActivo_(e) && (num_(e.costo_cop) <= 0 || estadoEquipo_(e.estado) === 'reparacion'); }).map(function (e) {
        return { id: e.id, imei: String(e.imei || e.serie || ''), que: equipo(e), estado: { disponible: 'Disponible', consignado: 'En consignación', reparacion: 'En servicio técnico' }[estadoEquipo_(e.estado)] || e.estado, ubicacion: bod[e.bodega_id] ? bod[e.bodega_id].nombre : '', costo_usdt: cargaONada_(e.costo_usdt), tasa: cargaONada_(cargaTasaDe_(e)), costo_cop: num_(e.costo_usdt) > 0 ? '' : cargaONada_(e.costo_cop) };
      }),
      facturas: ventas.filter(function (v) { return pesos_(v.saldo) > 0 || vacio_(v.fecha); }).map(function (v) { return { id: v.id, que: String(v.numero || v.id), cliente: nombre(v.cliente_id), fecha_app: soloFecha_(v.fecha) || '', valor: pesos_(v.total_cop), debe: pesos_(v.saldo) }; })
        .sort(function (a, b) { return (a.fecha_app ? 1 : 0) - (b.fecha_app ? 1 : 0) || (a.cliente + a.fecha_app < b.cliente + b.fecha_app ? -1 : 1); }),
      consignaciones: filas_('consignaciones').filter(function (c) { return consigEstado_(c) === 'en_consignacion'; }).map(function (c) { var e = eqs[c.equipo_id]; return { id: c.id, cliente: nombre(c.tercero_id), que: equipo(e), imei: e ? String(e.imei || e.serie || '') : '', entregado: soloFecha_(c.fecha_entrega) || '', precio: pesos_(c.precio_pactado), abonado: pesos_(c.abonado_migrado) }; }),
      gastos: filas_('gastos').filter(function (g) { return !anulado_(g) && gastosEditable_(g) && /revisar/.test(norm_((cats[g.categoria_id] ? cats[g.categoria_id].nombre : g.subcategoria) + ' ' + g.descripcion)); }).map(function (g) { return { id: g.id, fecha_app: soloFecha_(g.fecha) || '', que: g.descripcion, valor: pesos_(g.valor), categoria_app: cats[g.categoria_id] ? cats[g.categoria_id].nombre : '' }; })
    },
    categorias: filas_('categorias_gasto').filter(function (c) { return vivo(c, 'activa'); }).map(function (c) { return c.nombre; })
  };
}
