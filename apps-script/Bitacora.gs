/**
 * JOTA - Bitácora: solo se agregan filas, nunca se editan.
 */

var MAX_JSON_CELDA = 45000; // una celda de Sheets admite 50.000 caracteres

function jsonCelda_(o) {
  if (o === null || o === undefined) return '';
  var s = JSON.stringify(limpio_(o));
  return s.length > MAX_JSON_CELDA ? s.substring(0, MAX_JSON_CELDA) + '…' : s;
}

/** Agrega una fila a la bitácora. Debe llamarse dentro de conLock_(). */
function registrarBitacora_(usuario, accion, tabla, refId, antes, despues) {
  return insertar_('bitacora', {
    id: siguienteId_('BI'),
    fecha: ahoraISO_(),
    usuario: usuario,
    accion: accion,
    tabla: tabla,
    ref_id: refId === undefined || refId === null ? '' : String(refId),
    antes_json: jsonCelda_(antes),
    despues_json: jsonCelda_(despues),
    ip_aprox: '' // Apps Script no expone la IP del cliente
  });
}

// ---------- La bitácora en palabras ----------

/** Qué se hizo. La acción que falte aquí sale con su propio nombre separado en palabras. */
var BITACORA_ACCIONES = {
  login: 'Entró a la app', login_fallido: 'Ingreso rechazado', sinPermiso: 'Intentó algo sin permiso', errorDelServidor: 'Falló algo en el servidor', marcarLeidas: 'Marcó avisos como leídos',
  crearVenta: 'Hizo una venta', editarVenta: 'Corrigió una factura', anularVenta: 'Anuló una factura', devolverEquipoVenta: 'Recibió una devolución', cuadrarFactura: 'Cuadró una factura de antes de la app',
  precioBajoMinimo: 'Quiso vender por debajo del mínimo', marcarSoporte: 'Marcó un soporte', registrarAbono: 'Registró un abono', anularAbono: 'Anuló un abono', aplicarAFavor: 'Usó el saldo a favor de un cliente',
  devolverAFavor: 'Le devolvió plata a un cliente', anularDevolucion: 'Anuló una devolución de plata',
  anotarCobro: 'Anotó un cobro', editarCobro: 'Corrigió un cobro', anularCobro: 'Anuló un cobro', pasoDelCupo: 'Quiso vender a crédito y no se le permitió',
  entregarConsignacion: 'Entregó en consignación', venderConsignacion: 'Vendió equipos en consignación', devolverConsignacion: 'Recibió de vuelta una consignación', editarConsignacion: 'Corrigió una consignación',
  recibirEquipo: 'Recibió un equipo', recibirLote: 'Recibió un lote', trasladarEquipo: 'Trasladó un equipo', trasladarEquipos: 'Trasladó equipos', editarEquipo: 'Corrigió un equipo', cambiarEstadoEquipos: 'Cambió el estado de equipos', anularEquipos: 'Eliminó equipos registrados por error',
  guardarReparacion: 'Registró un arreglo', editarReparacion: 'Corrigió un arreglo', anularReparacion: 'Anuló un arreglo', guardarCosto: 'Escribió el costo de equipos', recalcularCosto: 'Se recalculó el costo',
  crearProducto: 'Creó un producto', editarProducto: 'Corrigió un producto', unirProductos: 'Unió productos repetidos', guardarPrecioLista: 'Cambió un precio de la lista', guardarMargenes: 'Cambió márgenes', cambiarMargen: 'Cambió el margen de un cliente',
  crearBodega: 'Creó una bodega', renombrarBodega: 'Cambió el nombre de una bodega', reactivarBodega: 'Volvió a activar una bodega', eliminarBodega: 'Quitó una bodega', guardarConteo: 'Contó una bodega', anularConteo: 'Anuló un conteo',
  guardarPedido: 'Guardó un pedido', cerrarPedido: 'Cerró un pedido', anularPedido: 'Anuló un pedido', vincularEquipos: 'Unió equipos a un pedido', desvincularEquipos: 'Separó equipos de un pedido',
  registrarFlete: 'Registró flete u otro costo', guardarPorPagar: 'Anotó una deuda', anularPorPagar: 'Anuló una deuda', pagarProveedor: 'Pagó una deuda', usarSobrante: 'Usó lo pagado de más', anularPagoProveedor: 'Anuló un pago',
  crearGasto: 'Registró un gasto', editarGasto: 'Corrigió un gasto', eliminarGasto: 'Eliminó un gasto', restaurarGasto: 'Recuperó un gasto eliminado', reclasificarGastos: 'Cambió gastos de categoría', crearCategoria: 'Creó una categoría', editarCategoria: 'Cambió una categoría', eliminarCategoria: 'Eliminó una categoría',
  guardarTercero: 'Guardó un cliente o proveedor', guardarContactos: 'Completó datos de contacto', unirTerceros: 'Unió nombres repetidos', cambiarEstadoTercero: 'Activó o desactivó un cliente o proveedor',
  guardarCuenta: 'Guardó un medio de pago', eliminarCuenta: 'Quitó un medio de pago', guardarSaldosIniciales: 'Escribió saldos iniciales', registrarMovimiento: 'Registró entrada o salida de plata', anularMovimiento: 'Anuló un movimiento',
  trasladarDinero: 'Pasó plata entre cuentas', registrarCompraUsdt: 'Compró o vendió USDT', conciliar: 'Concilió una cuenta', anularConciliacion: 'Deshizo una conciliación',
  guardarPrestamo: 'Guardó un préstamo', registrarPagoPrestamo: 'Pagó un préstamo', anularPagoPrestamo: 'Anuló el pago de un préstamo', guardarPlan: 'Cambió el plan de capital',
  guardarParametros: 'Cambió reglas de la app', guardarEmpresa: 'Cambió los datos del negocio', guardarLogo: 'Cambió el logo', fijarTasaManual: 'Puso la tasa a mano', quitarTasaManual: 'Volvió a la tasa automática',
  guardarUsuario: 'Cambió un usuario', exportarTodo: 'Descargó la copia completa', cargarDatos: 'Cargó datos del Excel', arreglarDato: 'Corrigió un dato que no cuadraba'
};
/** Datos que solo están en la bitácora o que ahí significan otra cosa que en su columna. */
var BITACORA_ETIQUETAS = {
  accion: 'Qué quiso hacer', medio: 'Medio de pago', reparto: 'Pagó', debe: 'Queda debiendo', queda: 'Falta por pagar', renglones: 'Equipos pedidos', equipos: 'Equipos', imeis: 'IMEI', pagos: 'Pagos', abonado_previo: 'Había abonado', abonado_a_favor: 'Queda a favor',
  salio_de: 'Salió de', de_lo_pagado: 'De lo que pagó', es_gasto: 'Es un gasto', pagado_antes: 'Pagado antes de la app', valor_unit: 'Valor unitario', gmf: '4x1000', telefono_whatsapp: 'WhatsApp', confirmado: 'Se confirmó'
};
/** Lo que no le dice nada a quien lee, o ya se ve en otra columna. */
var BITACORA_SOBRA = ['id', 'creado', 'usuario', 'ref_tipo', 'ref_id', 'enviada', 'visible', 'equipo_id', 'consignacion_id', 'linea_id'];
var BITACORA_DINERO = /^(valor|monto|total|saldo|costo|precio|debe|queda|capital|interes|utilidad|abonado|pagado|cuota|diferencia|falta|cop$)|_cop$/;

function bitacoraJson_(t) { try { return t ? JSON.parse(t) : null; } catch (x) { return null; } }

/** Nombres para cambiar los códigos por lo que la persona reconoce. Se arma una vez por consulta. */
function bitacoraNombres_() { return { refs: controlReferencias_(), equipos: mapa_('equipos'), tablas: {} }; }

function bitacoraEquipo_(id, cx) {
  var e = cx.equipos[String(id)];
  if (!e) return '';
  return cx.refs.producto_id[0][1](e.producto_id) + (vacio_(e.imei) ? '' : ' (' + e.imei + ')');
}

/** Un dato como lo leería una persona: "$1.250.000", "Sí", "20-dic-2026", "Bancolombia". */
function bitacoraDato_(clave, v, cx, moneda) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (Array.isArray(v)) return bitacoraLista_(null, v, cx, moneda);
  if (typeof v === 'object') return bitacoraCampos_(null, v, cx);
  if (typeof v === 'number') {
    if (/usdt$/.test(clave) || (moneda === 'USDT' && BITACORA_DINERO.test(clave) && !/_cop$/.test(clave))) return formatoUsdt_(v);
    if (/^tasa/.test(clave) && v > 100) return '$' + formatoUsdt_(v).replace(' USDT', '');
    return BITACORA_DINERO.test(clave) ? formatoPesos_(v) : String(v).replace('.', ',');
  }
  if (clave === 'accion') return controlAccionTxt_(v.replace(/^get/, 'ver')); // lo que se intentó y no se permitió: "Anular venta", "Ver resumen"
  if (/^EQ-\d+$/.test(v)) return bitacoraEquipo_(v, cx);
  if (cx.refs[clave]) return cx.refs[clave][0][1](v);
  if (/^[A-Z]{2}-\d+(, ?[A-Z]{2}-\d+)*$/.test(v)) return v.indexOf(',') === -1 ? '' : String(v.split(',').length); // códigos internos: basta con cuántos
  if (clave === 'clase' || clave === 'rol') return String(controlCelda_('', clave, v));
  if (/^\d{4}-\d\d-\d\d([ T]|$)/.test(v)) return fechaTexto_(v);
  if (/^[a-z]+(_[a-z]+)+$/.test(v)) return v.replace(/_/g, ' ').replace(/cion\b/g, 'ción');
  return String(controlCelda_('', clave, v));
}

/** Listas: "2: IPHONE 14 (…): costo $1 → $2; …". De los renglones que ya estaban solo sale lo que cambió. */
function bitacoraLista_(antes, ahora, cx, moneda) {
  var previos = {}, MAX = 12;
  (Array.isArray(antes) ? antes : []).forEach(function (x) { if (x && x.id) previos[x.id] = x; });
  var l = ahora.slice(0, MAX).map(function (x) {
    if (!x || typeof x !== 'object') return bitacoraDato_('', x, cx, moneda);
    var quien = bitacoraEquipo_(x.equipo_id || x.id, cx), previo = previos[x.id] || null;
    if (quien) x = Object.assign({}, x, { imei: '' });
    var datos = bitacoraCampos_(previo, x, cx);
    return [quien, datos].filter(function (t) { return t; }).join(': ');
  }).filter(function (t) { return t; });
  if (ahora.length > MAX) l.push('y ' + (ahora.length - MAX) + ' más');
  return l.join(' · ');
}

/** "Precio: $1 → $2; Cliente: …". Sin el antes, lo que quedó escrito. */
function bitacoraCampos_(a, d, cx) {
  var moneda = String((d && d.moneda) || (a && a.moneda) || '').toUpperCase(), partes = [];
  Object.keys(d).forEach(function (k) {
    if (BITACORA_SOBRA.indexOf(k) !== -1 || (k === 'monto_moneda' && moneda !== 'USDT') || (k === 'producto_id' && d.producto) || (k === 'subcategoria' && d.categoria_id)) return;
    if ((k === 'anulado' || k === 'anulada') && bool_(d[k])) return; // ya lo dice la acción
    var habia = !!a && Object.prototype.hasOwnProperty.call(a, k) && !vacio_(a[k]);
    if (habia && JSON.stringify(a[k]) === JSON.stringify(d[k])) return;
    if (!habia && (d[k] === false || d[k] === 'manual' || k === 'moneda' || (d[k] === 0 && !/^(saldo|valor|monto|costo|diferencia|debe|queda)/.test(k)))) return;
    var refs = cx.refs[k], etiqueta = refs ? refs[0][0] : BITACORA_ETIQUETAS[k] || controlTitulo_('', k), lista = Array.isArray(d[k]) && d[k].some(function (x) { return x && typeof x === 'object'; });
    var suya = k === 'valor' && d.monto_moneda !== undefined ? '' : moneda; // un gasto en USDT guarda su valor en pesos y, aparte, cuántos USDT fueron
    var hay = lista ? bitacoraLista_(habia ? a[k] : null, d[k], cx, moneda) : bitacoraDato_(k, d[k], cx, suya);
    if (lista ? !hay : !hay && !habia) return;
    partes.push(etiqueta + ': ' + (habia && !lista ? bitacoraDato_(k, a[k], cx, suya) + ' → ' + (hay || '(vacío)') : hay));
  });
  return partes.join('; ');
}

/** Lo que cambió en una fila de la bitácora, en palabras. */
function bitacoraDetalle_(r, cx) {
  var a = bitacoraJson_(r.antes_json), d = bitacoraJson_(r.despues_json);
  if (d && typeof d === 'object') return bitacoraCampos_(a && typeof a === 'object' ? a : null, d, cx) || (a ? 'Sin cambios' : '');
  if (a && typeof a === 'object') return 'Era: ' + bitacoraCampos_(null, a, cx);
  return String(r.despues_json || r.antes_json || '');
}

/** En qué se hizo: "Factura 0012", el equipo, el cliente… '' si el código no le dice nada a la persona. */
function bitacoraSobre_(tabla, ref, cx) {
  var id = String(ref || ''), f = null;
  if (tabla && ESQUEMA[tabla] && /^[A-Z]{2}-\d+$/.test(id)) f = (cx.tablas[tabla] = cx.tablas[tabla] || mapa_(tabla))[id];
  function de(clave) { return cx.refs[clave][0][1](id); }
  if (tabla === 'equipos') {
    var varios = /^\d+ equipos$/.test(id) ? id : id.split(/, ?/).length > 1 ? id.split(/, ?/).length + ' equipos' : '';
    return varios || bitacoraEquipo_(id, cx);
  }
  if (tabla === 'productos') return de('producto_id') || (/^\d+ productos$/.test(id) ? id : '');
  if (tabla === 'usuarios') return id ? nombreUsuario_(id) : '';
  if (tabla === 'consignaciones' && /^C-/.test(id)) return 'Entrega ' + id;
  if (!f) return tabla === 'parametros' && /[A-ZÁÉÍÓÚ ]/.test(id) ? id : '';
  if (tabla === 'ventas') return 'Factura ' + (f.numero || id);
  if (tabla === 'pedidos') return 'Pedido ' + (f.numero || id);
  if (tabla === 'gastos') return String(f.descripcion || '');
  if (tabla === 'consignaciones') return bitacoraEquipo_(f.equipo_id, cx);
  if (tabla === 'abonos' || tabla === 'devoluciones' || tabla === 'cobros') return cx.refs.tercero_id[0][1](f.tercero_id);
  if (tabla === 'cuentas_por_pagar' || tabla === 'pagos_proveedor') { // sin proveedor (el arriendo, el contador…) se reconoce por lo que se debe
    return cx.refs.proveedor_id[0][1](f.proveedor_id) || comprasNombreDeuda_(f.cxp_id ? buscar_('cuentas_por_pagar', 'id', f.cxp_id) || {} : f);
  }
  if (tabla === 'reparaciones') return bitacoraEquipo_(f.equipo_id, cx);
  if (tabla === 'movimientos_caja' || tabla === 'conciliaciones') return cx.refs.cuenta_id[0][1](f.cuenta_id);
  if (tabla === 'conteos') return cx.refs.bodega_id[0][1](f.bodega_id);
  return f.nombre ? String(f.nombre) : '';
}

/** getBitacora {desde?, hasta?, usuario?, limite?} → lo más reciente primero, con lo que se hizo en palabras (accion_texto, sobre, detalle). */
function accionGetBitacora_(data) {
  data = data || {};
  var desde = data.desde ? soloFecha_(data.desde) : null, hasta = data.hasta ? soloFecha_(data.hasta) : null;
  var usuario = data.usuario ? String(data.usuario).trim().toLowerCase() : '';
  var limite = Math.min(Math.max(num_(data.limite) || 200, 1), 2000);
  var res = [], viejas = 0, cx = bitacoraNombres_();
  desdeElFinal_('bitacora', Math.max(limite, 1000), function (r) {
    var dia = String(r.fecha).substring(0, 10);
    if (desde && dia < desde) return ++viejas < 500; // ya se pasó de la fecha: no hace falta leer lo demás
    if (hasta && dia > hasta) return true;
    if (usuario && String(r.usuario).toLowerCase() !== usuario) return true;
    res.push({
      id: r.id, fecha: r.fecha, usuario: r.usuario, nombre: nombreUsuario_(r.usuario), accion: r.accion, accion_texto: BITACORA_ACCIONES[r.accion] || controlAccionTxt_(r.accion),
      tabla: r.tabla, ref_id: r.ref_id, sobre: bitacoraSobre_(r.tabla, r.ref_id, cx), detalle: bitacoraDetalle_(r, cx), antes_json: r.antes_json, despues_json: r.despues_json
    });
    return res.length < limite;
  });
  return res;
}
