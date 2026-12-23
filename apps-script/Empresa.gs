/**
 * JOTA - Datos del negocio para los documentos y casilla "soporte enviado".
 */

/** getEmpresa → datos que salen en la remisión, recibos, estados de cuenta y lista de precios. */
function accionGetEmpresa_() {
  var p = parametros_();
  function t(k) { return vacio_(p[k]) ? '' : String(p[k]).trim(); }
  return {
    nombre: t('empresa_nombre') || 'JOTA', documento: t('empresa_documento'), direccion: t('empresa_direccion'), ciudad: t('empresa_ciudad'),
    telefono: t('empresa_telefono'), correo: t('empresa_correo'), condiciones: t('remision_condiciones'), logo: t('empresa_logo')
  };
}

/**
 * marcarSoporte {tipo:'venta'|'abono'|'consignacion', id, enviado} → {ok, enviado, fecha}
 * La casilla que dice si ya se le mandó el soporte (remisión o recibo) al cliente.
 * En consignación, id = lote (C-0001) o id de una consignación; marca todo el lote.
 */
function accionMarcarSoporte_(data, usuario) {
  data = data || {};
  var enviado = bool_(data.enviado), id = String(data.id || '').trim();
  var tablas = { venta: 'ventas', abono: 'abonos', consignacion: 'consignaciones' }, tipo = norm_(data.tipo);
  if (!Object.prototype.hasOwnProperty.call(tablas, tipo)) throw err_('VALIDATION', 'Tipo de soporte desconocido.');
  var tabla = tablas[tipo];
  return conLock_(function () {
    var filas;
    if (tabla === 'consignaciones') {
      var una = buscar_(tabla, 'id', id), lote = una ? String(una.lote || '') : id;
      filas = filas_(tabla).filter(function (c) { return una && !lote ? c.id === una.id : lote && String(c.lote) === lote; });
    } else {
      filas = [exigir_(tabla, id, tabla === 'ventas' ? 'la factura' : 'el abono')];
    }
    if (!filas.length) throw err_('VALIDATION', 'No existe la entrega ' + id + '.');
    if (filas.every(function (f) { return bool_(f.soporte_enviado) === enviado; })) return { ok: true, enviado: enviado, fecha: enviado ? filas[0].soporte_fecha || '' : '' }; // ya estaba así (otro toque u otra persona): ni cambia la fecha ni avisa dos veces
    var fecha = enviado ? ahoraISO_() : '';
    var cambios = { soporte_enviado: enviado, soporte_fecha: fecha };
    if (tabla === 'ventas') cambios.soporte_usuario = enviado ? usuario.email : '';
    var antes = { soporte_enviado: bool_(filas[0].soporte_enviado) };
    filas.forEach(function (f) { actualizar_(tabla, f, cambios); });
    registrarBitacora_(usuario.email, 'marcarSoporte', tabla, id, antes, { soporte_enviado: enviado });
    avisarSiAsistente_(usuario, 'soporte', (enviado ? 'marcó como enviado el soporte ' : 'quitó la marca de enviado al soporte ') + soporteDe_(tabla, filas[0]), tabla, id);
    return { ok: true, enviado: enviado, fecha: fecha };
  });
}

/** De qué es el soporte, para el aviso: "de la factura 0001 de CLIENTE UNO". */
function soporteDe_(tabla, fila) {
  var t = buscar_('terceros', 'id', tabla === 'ventas' ? fila.cliente_id : fila.tercero_id);
  return (tabla === 'ventas' ? 'de la factura ' + (vacio_(fila.numero) ? 'sin número' : fila.numero)
    : tabla === 'abonos' ? 'del abono de ' + formatoPesos_(pesos_(fila.monto_cop))
      : 'de la entrega en consignación' + (vacio_(fila.lote) ? '' : ' ' + fila.lote)) + (t ? ' de ' + t.nombre : '');
}
