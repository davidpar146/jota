/**
 * JOTA - Entregas en consignación: equipos que un cliente tiene para vender y que siguen siendo de JOTA hasta que se registre "vendió".
 *
 * - El precio de cada equipo se fija al entregar. Cada entrega lleva su número (lote): C-0001, C-0002…
 * - Vendió: una sola factura con todos los equipos marcados (registrarVenta_). Lo que el cliente ya había abonado entra como pagado.
 * - Devolvió: el equipo vuelve a una bodega propia y lo que el cliente había abonado queda a su favor y se aplica a lo que deba.
 * - Una entrega equivocada no se borra: se registra "devolvió" y queda en el historial.
 * - Días, semáforo y saldo de lo que está en la calle los calcula calcularConsignaciones_() (Cartera.gs); aquí no se repiten.
 */

function accionesConsignaciones_() {
  return {
    entregarConsignacion: { fn: accionEntregarConsignacion_, roles: AMBOS },
    venderConsignacion: { fn: accionVenderConsignacion_, roles: AMBOS },
    devolverConsignacion: { fn: accionDevolverConsignacion_, roles: AMBOS },
    editarConsignacion: { fn: accionEditarConsignacion_, roles: SOLO_ADMIN },
    historialConsignaciones: { fn: accionHistorialConsignaciones_, roles: AMBOS }
  };
}

var CONSIG_MAX = 100; // equipos por entrega

// ---------- Ayudas ----------

/** 'en_consignacion' | 'vendida' | 'devuelta'. Vacío = abierta, igual que en calcularConsignaciones_(). */
function consigEstado_(c) {
  var e = norm_(c.estado).replace(/\s+/g, '_');
  return !e ? 'en_consignacion' : e.indexOf('vendid') === 0 ? 'vendida' : e.indexOf('devuelt') === 0 ? 'devuelta' : e;
}

/** Fecha en que se vendió o se devolvió ('' si sigue en la calle). La de venta es la de su factura: en Ventas › Facturas la pueden corregir. ventas: mapa_('ventas'). */
function consigCierre_(c, ventas) {
  var e = consigEstado_(c), v = e === 'vendida' ? ventas[String(c.venta_id)] : null;
  return e === 'en_consignacion' ? '' : (v && soloFecha_(v.fecha)) || soloFecha_(c.fecha_cierre) || '';
}

/** '2026-12-15' → '15-dic-2026', como se ve en la app. */
function consigFecha_(f) {
  var p = (soloFecha_(f) || '').split('-');
  return p.length < 3 ? 'sin fecha' : Number(p[2]) + '-' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(p[1]) - 1] + '-' + p[0];
}

/** 'IPHONE 17 256GB NEGRO (350000000000001)' para mensajes y avisos. */
function consigNombre_(eq, productos) { return (nombreProducto_(productos[String(eq.producto_id)]) || 'Equipo') + ' (' + String(eq.imei) + ')'; }

/** Une textos para un aviso sin que se vuelva eterno: los 5 primeros y cuántos más. */
function consigLista_(textos) { return textos.slice(0, 5).join('; ') + (textos.length > 5 ? ' y ' + (textos.length - 5) + ' más' : ''); }

function consigCuantos_(n) { return n + (n === 1 ? ' equipo' : ' equipos'); }

/** ¿Es una bodega propia y activa? (a donde sí puede volver un equipo) */
function consigPropia_(b) { return !!b && tipoBodega_(b.tipo) === 'propia' && (vacio_(b.activa) || bool_(b.activa)); }

/** Bodega a la que vuelve un equipo: de donde salió; si no se sabe o ya no existe, la primera bodega propia activa. */
function consigRegreso_(c) {
  var b = vacio_(c.bodega_origen) ? null : buscar_('bodegas', 'id', c.bodega_origen);
  if (!consigPropia_(b)) b = filas_('bodegas').filter(consigPropia_)[0];
  if (!b) throw err_('VALIDATION', 'No hay una bodega propia activa para recibir el equipo. El administrador la crea en Inventario › Bodegas.');
  return b;
}

/** Bodega de consignación del cliente: la que ya tiene; si se la habían quitado, vuelve a quedar activa; si nunca tuvo, se crea. */
function consigBodegaCliente_(cliente, usuario) {
  var suyas = filas_('bodegas').filter(function (b) { return tipoBodega_(b.tipo) === 'consignacion' && String(b.tercero_id) === String(cliente.id); });
  var activa = suyas.filter(function (b) { return vacio_(b.activa) || bool_(b.activa); })[0];
  if (activa) return activa;
  var nombre = 'CONSIGNACIÓN - ' + cliente.nombre;
  if (suyas.length) {
    var antes = limpio_(suyas[0]);
    actualizar_('bodegas', suyas[0], { activa: true, nombre: nombre });
    registrarBitacora_(usuario.email, 'reactivarBodega', 'bodegas', suyas[0].id, antes, suyas[0]);
    return suyas[0];
  }
  var b = insertar_('bodegas', { id: siguienteId_('BO'), nombre: nombre, tipo: 'consignacion', tercero_id: cliente.id, activa: true });
  registrarBitacora_(usuario.email, 'crearBodega', 'bodegas', b.id, null, b);
  return b;
}

/** Siguiente número de entrega: C-0001, C-0002… Nunca repite uno que ya esté en la pestaña. */
function consigSiguienteLote_() {
  var usados = {};
  filas_('consignaciones').forEach(function (c) { if (!vacio_(c.lote)) usados[String(c.lote).trim().toUpperCase()] = true; });
  var n = Math.max(Math.floor(parametroNum_('consecutivo_consignacion', 0)), 0);
  do { n++; } while (usados['C-' + numeroConCeros_(n)]);
  fijarParametro_('consecutivo_consignacion', n, 'Último número de remisión de consignación usado (C-0001)');
  return 'C-' + numeroConCeros_(n);
}

/** Por qué un equipo no se puede entregar; '' si está libre. `abiertas`: consignación abierta de cada equipo. */
function consigImpedimento_(eq, abiertas) {
  var e = estadoEquipo_(eq.estado), c = abiertas[String(eq.id)];
  if (c || e === 'consignado') {
    var t = c ? buscar_('terceros', 'id', c.tercero_id) : null;
    return 'ya está en consignación' + (t ? ' con ' + t.nombre : '') + (c && soloFecha_(c.fecha_entrega) ? ' desde el ' + consigFecha_(c.fecha_entrega) : '') + (c && !vacio_(c.lote) ? ' (entrega ' + c.lote + ')' : '');
  }
  if (e === 'disponible' || e === 'reparacion') return '';
  return e === 'vendido' ? 'ya se vendió' : e === 'baja' ? 'está dado de baja' : 'no está disponible';
}

/**
 * Consignaciones que se van a cerrar (vender o devolver), leídas dentro del bloqueo.
 * Todas deben existir, seguir abiertas, ser del mismo cliente y haberse entregado a más tardar en `fecha`.
 * → {cliente, filas:[{c, equipo, nombre}], abonado (pesos que el cliente ya había pagado por ellas antes de esta app)}
 */
function consigAbiertas_(ids, fecha, cual) {
  var vistos = {}, lista = [].concat(ids || []).map(String).filter(function (x) { if (!x || vistos[x]) return false; vistos[x] = true; return true; });
  if (!lista.length) throw err_('VALIDATION', 'Marque al menos un equipo.');
  var porId = mapa_('consignaciones'), equipos = mapa_('equipos'), productos = mapa_('productos'), ventas = mapa_('ventas'), clienteId = null, abonado = 0;
  var filas = lista.map(function (id) {
    var c = porId[id], eq = c ? equipos[String(c.equipo_id)] : null;
    if (!c || !eq) throw err_('CONFLICT', 'Uno de los equipos marcados ya no aparece en consignación. Vuelva a abrir la pantalla.');
    var nombre = consigNombre_(eq, productos), v = vacio_(c.venta_id) ? null : ventas[String(c.venta_id)], estado = consigEstado_(c);
    var perdida = estado === 'vendida' && !vacio_(c.venta_id) && !v; // Google no alcanzó a guardar esa venta: su factura no existe
    if (estado !== 'en_consignacion' && !perdida) {
      throw err_('CONFLICT', nombre + (estado === 'vendida' ? ' ya se registró como vendido' + (v ? ' en la factura ' + v.numero : '') : ' ya se había devuelto') + ' el ' + consigFecha_(consigCierre_(c, ventas)) + '.');
    }
    if (v && norm_(v.estado) !== 'anulada') throw err_('CONFLICT', nombre + ' ya está en la factura ' + (v.numero || v.id) + '. Revísela en Ventas › Facturas.');
    if (['vendido', 'baja', 'anulado'].indexOf(estadoEquipo_(eq.estado)) !== -1 && !perdida) throw err_('CONFLICT', nombre + ' ya no está en consignación: ' + consigImpedimento_(eq, {}) + '.');
    if (clienteId !== null && String(c.tercero_id) !== clienteId) throw err_('VALIDATION', 'Los equipos marcados son de clientes distintos. Regístrelos por separado, un cliente a la vez.');
    clienteId = String(c.tercero_id);
    var entrega = soloFecha_(c.fecha_entrega);
    if (entrega && fecha < entrega) throw err_('VALIDATION', 'La fecha de ' + cual + ' no puede ser antes de la entrega: ' + nombre + ' se entregó el ' + consigFecha_(entrega) + '.');
    abonado += pesos_(c.abonado_migrado);
    return { c: c, equipo: eq, nombre: nombre };
  });
  return { cliente: exigir_('terceros', clienteId, 'el cliente'), filas: filas, abonado: abonado };
}

// ---------- Entregar ----------

/**
 * entregarConsignacion {cliente_id, fecha?, equipos:[{equipo_id, precio_pactado}], nota?, recibe? (nombre y cédula), margen_tipo?, margen_valor?, confirmar_minimo?, confirmar_reparacion?}
 * → {lote, fecha, cliente_id, cliente, telefono, equipos (n), total_cop, consignaciones:[…como getConsignaciones]}
 * Todo o nada. El equipo queda "en consignación" en la bodega del cliente y no se puede vender, trasladar ni entregar otra vez por otro lado.
 * margen_*: con el que el administrador calculó los precios de esta entrega (% o pesos por equipo). No cambia ningún precio: queda en el historial de márgenes. Del asistente se ignora.
 */
function accionEntregarConsignacion_(data, usuario) {
  data = data || {};
  var pedidos = Array.isArray(data.equipos) ? data.equipos : [];
  if (!pedidos.length) throw err_('VALIDATION', 'Elija al menos un equipo para entregar.');
  if (pedidos.length > CONSIG_MAX) throw err_('VALIDATION', 'Máximo ' + CONSIG_MAX + ' equipos por entrega. Haga otra entrega con los demás.');
  var fecha = fechaDato_(data.fecha, 'de entrega'), nota = textoDato_(data.nota, 300), recibe = tercerosRecibe_(data.recibe), margen = usuario.rol === 'admin' ? margenDato_(data.margen_tipo, data.margen_valor) : null;
  return conLock_(function () {
    var cliente = tercerosFicha_(data.cliente_id, usuario, 'el cliente');
    if (!terceroActivo_(cliente)) throw err_('VALIDATION', tercerosInactiva_(cliente, '. ' + (usuario.rol === 'admin' ? 'Actívelo en Ventas › Clientes' : 'Pídale al administrador que lo active') + ' para entregarle equipos.'));
    if (!esTipoTercero_(cliente, 'cliente') && !esTipoTercero_(cliente, 'socio')) throw err_('VALIDATION', cliente.nombre + ' no está marcado como cliente. Corríjalo en Ventas › Clientes para entregarle equipos.');
    var porId = mapa_('equipos'), productos = mapa_('productos'), abiertas = {}, vistos = {}, problemas = [];
    filas_('consignaciones').forEach(function (c) { if (consigEstado_(c) === 'en_consignacion') abiertas[String(c.equipo_id)] = c; });
    var lineas = pedidos.map(function (x) {
      var eq = porId[String((x || {}).equipo_id)];
      if (!eq || !eq.id) throw err_('VALIDATION', 'Uno de los equipos elegidos no existe. Quítelo y elíjalo de nuevo.'); // sin id: era un nombre propio de JavaScript ('constructor'), no una fila
      var nombre = consigNombre_(eq, productos), impide = consigImpedimento_(eq, abiertas);
      if (vistos[eq.id]) throw err_('VALIDATION', nombre + ' está repetido en la entrega.');
      vistos[eq.id] = true;
      if (impide) { problemas.push(nombre + ' ' + impide); return null; }
      return {
        equipo: eq, nombre: nombre, producto: nombreProducto_(productos[String(eq.producto_id)]) || 'Equipo',
        precio_cop: montoDato_(x.precio_pactado, 'el precio a cobrar de ' + nombre), cotizado: precioPara_(eq, productos[String(eq.producto_id)], cliente)
      };
    });
    if (problemas.length) throw err_('CONFLICT', 'No se entregó nada: ' + problemas.join('; ') + '.');
    var enServicio = lineas.filter(function (l) { return estadoEquipo_(l.equipo.estado) === 'reparacion'; });
    if (enServicio.length && !bool_(data.confirmar_reparacion)) {
      pedirConfirmacion_('confirmar_reparacion', (enServicio.length === 1 ? 'Este equipo está' : 'Estos equipos están') + ' en servicio técnico:\n' +
        enServicio.map(function (l) { return '• ' + l.nombre; }).join('\n') + '\n¿Entregar así en consignación?');
    }
    protegerPrecios_(lineas, usuario, data, cliente); // de último: ver por qué en PreciosNucleo

    var bodega = consigBodegaCliente_(cliente, usuario), lote = consigSiguienteLote_(), ahora = ahoraISO_();
    var ids = siguientesIds_('CO', lineas.length), movs = siguientesIds_('MI', lineas.length), total = 0;
    var antes = lineas.map(function (l) { return { id: l.equipo.id, estado: estadoEquipo_(l.equipo.estado), bodega_id: l.equipo.bodega_id }; });
    insertarVarios_('consignaciones', lineas.map(function (l, i) {
      total += l.precio_cop;
      return {
        id: ids[i], fecha_entrega: fecha, tercero_id: cliente.id, equipo_id: l.equipo.id, precio_pactado: l.precio_cop, estado: 'en_consignacion', venta_id: '', fecha_cierre: '',
        abonado_migrado: '', nota: nota, origen_migracion: '', lote: lote, usuario: usuario.email, soporte_enviado: false, soporte_fecha: '', bodega_origen: l.equipo.bodega_id, creado: ahora, recibe: recibe
      };
    }));
    tercerosRecibio_(cliente, recibe);
    insertarVarios_('movimientos_inventario', lineas.map(function (l, i) {
      return {
        id: movs[i], fecha: ahora, equipo_id: l.equipo.id, tipo: 'consigna', bodega_origen: l.equipo.bodega_id, bodega_destino: bodega.id, usuario: usuario.email,
        nota: 'entrega ' + lote + ' · ' + cliente.nombre + (fecha < hoyISO_() ? ' · entregado el ' + consigFecha_(fecha) : '')
      };
    }));
    lineas.forEach(function (l) { actualizar_('equipos', l.equipo, { estado: 'consignado', bodega_id: bodega.id }); });
    if (margen) registrarMargen_(cliente.id, '', margen, margenDe_(cliente), usuario, 'solo para la entrega en consignación ' + lote);
    registrarBitacora_(usuario.email, 'entregarConsignacion', 'consignaciones', lote, { equipos: antes }, {
      lote: lote, fecha: fecha, cliente: cliente.nombre, total_cop: total, nota: nota, recibe: recibe, margen_tipo: margen ? margen.tipo : '', margen_valor: margen ? margen.valor : '',
      equipos: lineas.map(function (l, i) { return { id: l.equipo.id, consignacion_id: ids[i], imei: String(l.equipo.imei), precio_pactado: l.precio_cop, bajo_minimo: l.bajo_minimo }; })
    });
    avisarSiAsistente_(usuario, 'consignación', 'entregó en consignación a ' + cliente.nombre + ' ' + consigCuantos_(lineas.length) + ' por ' + formatoPesos_(total) + ' (' + lote + avisoFecha_(fecha) + '): ' +
      consigLista_(lineas.map(function (l) { return l.nombre + ' a ' + formatoPesos_(l.precio_cop); })) + avisoProteccion_(lineas), 'consignaciones', lote);
    return {
      lote: lote, fecha: fecha, cliente_id: cliente.id, cliente: cliente.nombre, telefono: vacio_(cliente.telefono_whatsapp) ? '' : String(cliente.telefono_whatsapp),
      equipos: lineas.length, total_cop: total, consignaciones: calcularConsignaciones_().filter(function (c) { return c.lote === lote; })
    };
  });
}

// ---------- Vendió ----------

/**
 * venderConsignacion {ids:[…], fecha?, tipo:'contado'|'credito', vence?, precios?:{consignacion_id: pesos}, pagos:[{medio_id, monto, tasa?}],
 *   usar_a_favor?, observacion?, confirmar_minimo?, confirmar_excedente?, confirmar_cupo?} → detalleVenta_
 * Todas del mismo cliente, una sola factura. Sin precio nuevo se cobra el pactado.
 *
 * La protección de ganancias se revisa solo si el precio BAJA de lo pactado: el precio se fijó al entregar, y una subida del dólar
 * después de eso no puede impedir registrar una venta que el cliente ya hizo a ese precio.
 * Va de última, cuando ya no puede fallar nada más: si algo fallara después, el asistente podría probar precios sin guardar nada
 * y sin que al administrador le llegue el aviso, hasta dar con el mínimo (y con él, el costo).
 */
function accionVenderConsignacion_(data, usuario) {
  data = data || {};
  var tipo = norm_(data.tipo), credito = tipo === 'credito';
  if (tipo !== 'contado' && !credito) throw err_('VALIDATION', 'Diga si la venta fue de contado o a crédito.');
  var fecha = fechaDato_(data.fecha, 'de la venta'), vence = credito ? fechaDato_(data.vence, 'de vencimiento', { vacia: true, futura: true }) : '';
  if (vence && vence < fecha) throw err_('VALIDATION', 'El vencimiento no puede ser antes de la fecha de la venta.');
  var precios = data.precios && typeof data.precios === 'object' ? data.precios : {};
  return conLock_(function () {
    var pagos = ventasPagos_(data.pagos), s = consigAbiertas_(data.ids, fecha, 'la venta'), cliente = s.cliente, productos = mapa_('productos'), total = 0;
    var lineas = s.filas.map(function (f) {
      var pactado = pesos_(f.c.precio_pactado), nuevo = vacio_(precios[f.c.id]) ? pactado : precios[f.c.id];
      var p = productos[String(f.equipo.producto_id)], l = {
        equipo: f.equipo, nombre: f.nombre, producto: nombreProducto_(p) || 'Equipo', precio_cop: montoDato_(nuevo, 'el precio de ' + f.nombre), pactado: pactado,
        cotizado: precioPara_(f.equipo, p, cliente), consignacion_id: f.c.id
      };
      l.precio_sugerido = l.cotizado.sugerido;
      l.bajo_minimo = bajoMinimo_(l.precio_cop, l.cotizado);
      total += l.precio_cop;
      return l;
    });

    var aFavor = !credito && bool_(data.usar_a_favor) ? saldosAFavor_()[cliente.id] || 0 : 0;
    var sobra = ventasSobra_(pagos, Math.max(total - s.abonado - aFavor, 0));
    if (sobra > 0 && !bool_(data.confirmar_excedente)) {
      pedirConfirmacion_('confirmar_excedente', 'Los pagos pasan de lo que falta por pagar: sobran ' + formatoPesos_(sobra) + '. ' +
        (facturasAbiertas_(cliente.id).length ? 'Lo que sobra se abona a la factura más vieja que debe ' + cliente.nombre + '.' : 'Lo que sobra queda a favor de ' + cliente.nombre + '.') + '\n¿Recibirlo así?');
    }
    var r = registrarVenta_({
      cliente: cliente, fecha: fecha, tipo: tipo, vence: vence, observacion: textoDato_(data.observacion, 300), origen: 'consignacion', lineas: lineas,
      pagos: pagos, usar_a_favor: aFavor > 0, abonado_previo: s.abonado
    }, usuario), v = r.venta;
    var antes = s.filas.map(function (f) { return { id: f.c.id, estado: 'en_consignacion', precio_pactado: pesos_(f.c.precio_pactado) }; });
    s.filas.forEach(function (f, i) {
      // Si después se anula la factura, el equipo vuelve a la bodega de donde salió y no a la del cliente.
      var origen = vacio_(f.c.bodega_origen) ? null : buscar_('bodegas', 'id', f.c.bodega_origen);
      if (consigPropia_(origen)) actualizar_('venta_lineas', r.lineas[i], { bodega_id: origen.id });
      actualizar_('consignaciones', f.c, { estado: 'vendida', venta_id: v.id, fecha_cierre: fecha });
    });
    aplicarFifo_(cliente.id); // lo que haya sobrado paga la siguiente factura más vieja
    var debia = cobrosRevisarCupo_(v, cliente, usuario, data);
    protegerPrecios_(lineas.filter(function (l) { return l.precio_cop < l.pactado || !l.pactado; }), usuario, data, cliente); // de último: ver por qué en PreciosNucleo
    registrarBitacora_(usuario.email, 'venderConsignacion', 'ventas', v.id, { consignaciones: antes }, {
      factura: v.numero, fecha: fecha, cliente: cliente.nombre, tipo: tipo, total_cop: total, abonado_previo: s.abonado, pagos: textoPagos_(pagos),
      consignaciones: lineas.map(function (l) { return { id: l.consignacion_id, estado: 'vendida', precio_cop: l.precio_cop, bajo_minimo: l.bajo_minimo }; })
    });
    avisarSiAsistente_(usuario, 'venta', 'registró que ' + cliente.nombre + ' vendió ' + consigCuantos_(lineas.length) + ' de la consignación por ' + formatoPesos_(total) + ' (factura ' + v.numero + ', ' + (credito ? 'a crédito' : 'de contado') + avisoFecha_(fecha) + '): ' +
      consigLista_(lineas.map(function (l) { return l.nombre + ' a ' + formatoPesos_(l.precio_cop) + (l.precio_cop !== l.pactado ? ', pactado ' + formatoPesos_(l.pactado) : ''); })) + avisoPago_(pagos, credito ? r.favor : Math.min(aFavor, Math.max(total - s.abonado, 0)), fecha) + debia + avisoProteccion_(lineas), 'ventas', v.id);
    var o = detalleVenta_(v, usuario.rol);
    return usuario.rol === 'admin' ? o : quitarSensibles_(o);
  });
}

// ---------- Devolvió ----------

/**
 * devolverConsignacion {ids, bodega_id?, fecha?, nota?}
 * → {ok, equipos (n), bodega, cliente_id, cliente, abonado (lo que había pagado por ellos), aplicado:[{numero, monto_cop}], a_favor (lo que le queda sin aplicar)}
 * Sin bodega_id cada equipo vuelve a la bodega de donde salió. La nota queda en el historial del equipo (la de la entrega no se toca: sale en su remisión).
 */
function accionDevolverConsignacion_(data, usuario) {
  data = data || {};
  var fecha = fechaDato_(data.fecha, 'de la devolución'), nota = textoDato_(data.nota, 200);
  return conLock_(function () {
    var s = consigAbiertas_(data.ids, fecha, 'la devolución'), fija = null, ahora = ahoraISO_(), nombres = [], cliente = s.cliente;
    if (!vacio_(data.bodega_id)) {
      fija = buscar_('bodegas', 'id', String(data.bodega_id).trim());
      if (!consigPropia_(fija)) throw err_('VALIDATION', 'Elija una bodega propia y activa para recibir ' + (s.filas.length === 1 ? 'el equipo.' : 'los equipos.'));
    }
    var movs = siguientesIds_('MI', s.filas.length), antes = [], despues = [];
    insertarVarios_('movimientos_inventario', s.filas.map(function (f, i) {
      var destino = fija || consigRegreso_(f.c);
      if (nombres.indexOf(destino.nombre) === -1) nombres.push(destino.nombre);
      antes.push({ id: f.c.id, equipo_id: f.equipo.id, estado: 'en_consignacion', bodega_id: f.equipo.bodega_id });
      despues.push({ id: f.c.id, equipo_id: f.equipo.id, estado: 'devuelta', bodega_id: destino.id });
      var mov = {
        id: movs[i], fecha: ahora, equipo_id: f.equipo.id, tipo: 'devolución', bodega_origen: f.equipo.bodega_id, bodega_destino: destino.id, usuario: usuario.email,
        nota: [cliente.nombre + ' lo devolvió de la consignación' + (vacio_(f.c.lote) ? '' : ' ' + f.c.lote), fecha < hoyISO_() ? 'el ' + consigFecha_(fecha) : '', nota].filter(function (x) { return x; }).join(' · ')
      };
      actualizar_('equipos', f.equipo, { estado: 'disponible', bodega_id: destino.id });
      actualizar_('consignaciones', f.c, { estado: 'devuelta', fecha_cierre: fecha });
      return mov;
    }));
    // Lo que ya había pagado por estos equipos (antes de esta app) no se pierde: queda a su favor y paga lo más viejo que deba.
    var aplicado = [];
    if (s.abonado > 0) {
      aplicado = registrarAbono_({
        tercero_id: cliente.id, fecha: fecha, monto: s.abonado, origen: 'migracion',
        nota: 'abonado antes por ' + (s.filas.length === 1 ? s.filas[0].nombre : consigCuantos_(s.filas.length)) + ' en consignación que devolvió'
      }, usuario).aplicaciones.map(function (a) { return { numero: String(buscar_('ventas', 'id', a.venta_id).numero), monto_cop: pesos_(a.monto_cop) }; });
    }
    var bodega = nombres.join(' y '), n = s.filas.length;
    registrarBitacora_(usuario.email, 'devolverConsignacion', 'consignaciones', s.filas.map(function (f) { return f.c.id; }).join(','), { consignaciones: antes }, {
      cliente: cliente.nombre, fecha: fecha, bodega: bodega, nota: nota, abonado_a_favor: s.abonado, consignaciones: despues
    });
    avisarSiAsistente_(usuario, 'consignación', 'recibió de vuelta ' + consigCuantos_(n) + ' de la consignación de ' + cliente.nombre + ' en ' + bodega + avisoFecha_(fecha) + ': ' +
      consigLista_(s.filas.map(function (f) { return f.nombre; })) + (nota ? '. Nota: ' + nota : ''), 'consignaciones', s.filas[0].c.id);
    return { ok: true, equipos: n, bodega: bodega, cliente_id: cliente.id, cliente: cliente.nombre, abonado: s.abonado, aplicado: aplicado, a_favor: saldosAFavor_()[cliente.id] || 0 };
  });
}

// ---------- Corregir (solo administrador) ----------

/**
 * editarConsignacion {id, precio_pactado?, fecha_entrega?, nota?, recibe?, confirmar_minimo?} → la consignación (como en historialConsignaciones).
 * Solo cambia lo que venga y solo mientras el equipo siga en la calle. La fecha, la nota y quién recibió son de toda la entrega (salen en su remisión): cambian en todos sus equipos.
 * Si la remisión ya se había enviado, la que tiene el cliente quedó vieja: toda la entrega vuelve a "sin enviar".
 */
function accionEditarConsignacion_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var c = exigir_('consignaciones', data.id, 'la consignación'), productos = mapa_('productos'), eq = exigir_('equipos', c.equipo_id, 'el equipo');
    var nombre = consigNombre_(eq, productos), estado = consigEstado_(c), v = vacio_(c.venta_id) ? null : buscar_('ventas', 'id', c.venta_id), cliente = buscar_('terceros', 'id', c.tercero_id);
    if (estado !== 'en_consignacion') {
      throw err_('VALIDATION', estado === 'vendida' ? nombre + ' ya se vendió: el precio se corrige en la factura ' + (v ? v.numero : '') + ' (Ventas › Facturas).' : nombre + ' ya se devolvió: no hay nada que corregir. Si volvió a salir, haga una entrega nueva.');
    }
    function foto() { return { precio_pactado: pesos_(c.precio_pactado), fecha_entrega: soloFecha_(c.fecha_entrega) || '', nota: String(c.nota || ''), recibe: String(c.recibe || '') }; }
    var antes = foto();
    var cambios = {}, deEntrega = {};
    if (!vacio_(data.precio_pactado)) {
      var precio = montoDato_(data.precio_pactado, 'el precio de ' + nombre);
      if (precio !== antes.precio_pactado) {
        protegerPrecios_([{ equipo: eq, producto: nombreProducto_(productos[String(eq.producto_id)]) || 'Equipo', precio_cop: precio, cotizado: precioPara_(eq, productos[String(eq.producto_id)], cliente) }], usuario, data, cliente);
        cambios.precio_pactado = precio;
      }
    }
    var suEntrega = vacio_(c.lote) ? [c] : filas_('consignaciones').filter(function (x) { return String(x.lote) === String(c.lote); });
    if (!vacio_(data.fecha_entrega)) {
      var fecha = fechaDato_(data.fecha_entrega, 'de entrega'), ventas = mapa_('ventas');
      suEntrega.forEach(function (x) {
        var cierre = consigCierre_(x, ventas);
        if (cierre && cierre < fecha) throw err_('VALIDATION', 'La entrega ' + c.lote + ' no puede ser después del ' + consigFecha_(cierre) + ': ese día ya se había ' + (consigEstado_(x) === 'vendida' ? 'vendido' : 'devuelto') + ' uno de sus equipos.');
      });
      if (fecha !== antes.fecha_entrega) deEntrega.fecha_entrega = fecha;
    }
    if (data.nota !== undefined && data.nota !== null && textoDato_(data.nota, 300) !== antes.nota) deEntrega.nota = textoDato_(data.nota, 300);
    if (data.recibe !== undefined && data.recibe !== null && tercerosRecibe_(data.recibe) !== antes.recibe) { deEntrega.recibe = tercerosRecibe_(data.recibe); if (cliente) tercerosRecibio_(cliente, deEntrega.recibe); }
    if (Object.keys(cambios).length || Object.keys(deEntrega).length) {
      if (suEntrega.some(function (x) { return bool_(x.soporte_enviado); })) { antes.soporte_enviado = true; deEntrega.soporte_enviado = false; deEntrega.soporte_fecha = ''; }
      if (Object.keys(cambios).length) actualizar_('consignaciones', c, cambios);
      if (Object.keys(deEntrega).length) suEntrega.forEach(function (x) { actualizar_('consignaciones', x, deEntrega); });
      var despues = foto();
      if (antes.soporte_enviado) despues.soporte_enviado = false;
      registrarBitacora_(usuario.email, 'editarConsignacion', 'consignaciones', c.id, antes, despues);
    }
    return consigFormato_([c])[0];
  });
}

// ---------- Historial ----------

/**
 * Consignaciones listas para la app, abiertas o cerradas. Lee cada pestaña una sola vez, y las de ventas y saldos solo si hacen falta.
 * → [{id, lote, cliente_id, cliente, telefono, equipo_id, producto, imei, imei2, serie, procedencia, bateria_pct, fecha_entrega, fecha_cierre, precio_pactado, estado, nota, recibe, usuario,
 *     soporte_enviado, soporte_fecha, bodega_origen_id, bodega_origen ('' si no se sabe o ya no existe), venta_id, venta_numero, venta_estado, venta_saldo, precio_venta (null si no quedó vendido),
 *     dias, semaforo, abonado, saldo, a_favor (solo de lo que sigue en la calle; en lo cerrado van vacíos)}]
 * Si después de venderlo devolvieron ese equipo desde la factura (línea devuelta), aquí sale como 'devuelta', con la factura y sin fecha de cierre (la guardada es la de la venta).
 */
function consigFormato_(filas) {
  var terceros = mapa_('terceros'), cx = { equipos: mapa_('equipos'), productos: mapa_('productos') }, bodegas = mapa_('bodegas'), abiertas = {}, lineas = {}, ventas = {};
  if (filas.some(function (c) { return consigEstado_(c) === 'en_consignacion'; })) calcularConsignaciones_().forEach(function (x) { abiertas[x.id] = x; });
  if (filas.some(function (c) { return !vacio_(c.venta_id); })) {
    ventas = mapa_('ventas');
    filas_('venta_lineas').forEach(function (l) { if (!vacio_(l.consignacion_id)) lineas[l.consignacion_id] = l; });
  }
  return filas.map(function (c) {
    var t = terceros[String(c.tercero_id)], e = equipoDeLinea_(c.equipo_id, cx), eq = cx.equipos[String(c.equipo_id)] || {}, v = vacio_(c.venta_id) ? null : ventas[String(c.venta_id)];
    var b = bodegas[String(c.bodega_origen)], viva = abiertas[c.id], l = lineas[c.id], estado = consigEstado_(c), regreso = estado === 'vendida' && !!l && bool_(l.devuelta);
    if (regreso) estado = 'devuelta';
    var o = {
      id: c.id, lote: vacio_(c.lote) ? '' : String(c.lote), cliente_id: c.tercero_id, cliente: t ? t.nombre : '', telefono: t && !vacio_(t.telefono_whatsapp) ? String(t.telefono_whatsapp) : '',
      equipo_id: c.equipo_id, producto: e.producto, imei: e.imei, imei2: vacio_(eq.imei2) ? '' : String(eq.imei2), serie: e.serie, procedencia: e.procedencia, bateria_pct: e.bateria_pct,
      fecha_entrega: soloFecha_(c.fecha_entrega) || '', fecha_cierre: regreso ? '' : consigCierre_(c, ventas), precio_pactado: pesos_(c.precio_pactado), estado: estado, nota: String(c.nota || ''), recibe: String(c.recibe || ''),
      usuario: vacio_(c.usuario) ? '' : nombreUsuario_(c.usuario), soporte_enviado: bool_(c.soporte_enviado), soporte_fecha: c.soporte_fecha || '',
      bodega_origen_id: consigPropia_(b) ? b.id : '', bodega_origen: consigPropia_(b) ? b.nombre : '',
      venta_id: v ? v.id : '', venta_numero: v ? String(v.numero) : '', venta_estado: v ? norm_(v.estado) || 'abierta' : '', venta_saldo: v ? pesos_(v.saldo) : 0, precio_venta: l && v && estado === 'vendida' ? pesos_(l.precio_cop) : null
    };
    ['dias', 'semaforo', 'abonado', 'saldo', 'a_favor'].forEach(function (k) { o[k] = viva ? viva[k] : null; });
    return o;
  });
}

/**
 * historialConsignaciones {desde?, hasta?, cliente_id?, estado?:'en_consignacion'|'vendida'|'devuelta'} → lo de consigFormato_, de la entrega más nueva a la más vieja.
 * Con fechas trae lo que se entregó O se cerró en ese periodo: un equipo entregado en noviembre y vendido en diciembre aparece en los dos meses.
 */
function accionHistorialConsignaciones_(data) {
  data = data || {};
  var desde = fechaDato_(data.desde, 'inicial', { vacia: true, futura: true }), hasta = fechaDato_(data.hasta, 'final', { vacia: true, futura: true });
  var cliente = vacio_(data.cliente_id) ? '' : String(data.cliente_id).trim(), estado = norm_(data.estado).replace(/\s+/g, '_');
  if (estado && ['en_consignacion', 'vendida', 'devuelta'].indexOf(estado) === -1) throw err_('VALIDATION', 'Elija si quiere ver lo que está en la calle, lo vendido o lo devuelto.');
  function dentro(f) { f = soloFecha_(f); return !!f && (!desde || f >= desde) && (!hasta || f <= hasta); }
  var ventas = desde || hasta ? mapa_('ventas') : null;
  var filas = filas_('consignaciones').filter(function (c) {
    return (!cliente || String(c.tercero_id) === cliente) && (!estado || (consigEstado_(c) === 'en_consignacion') === (estado === 'en_consignacion')) && (!ventas || dentro(c.fecha_entrega) || dentro(consigCierre_(c, ventas)));
  });
  // Vendida o devuelta se decide ya con la factura a la vista (consigFormato_).
  return consigFormato_(filas).filter(function (x) { return !estado || x.estado === estado; }).sort(function (a, b) {
    return a.fecha_entrega !== b.fecha_entrega ? (a.fecha_entrega > b.fecha_entrega ? -1 : 1) : a.lote !== b.lote ? (a.lote > b.lote ? -1 : 1) : a.id < b.id ? -1 : 1;
  });
}
