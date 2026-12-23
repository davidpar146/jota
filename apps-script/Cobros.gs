/**
 * JOTA - Cobros con memoria y cupo de crédito de cada cliente.
 *
 * - Cobros: cuándo se le cobró a cada cliente, qué contestó y qué prometió. Es solo memoria: nada de aquí cambia lo que debe.
 * - Una promesa se da por cumplida sola, con los abonos que se registran desde que la hizo.
 * - Cupo: hasta cuánto se le vende a crédito (vacío = sin límite). Lo pone el administrador. Lo que tiene en consignación no cuenta.
 * - Lo ven los dos roles: es plata que deben los clientes, no costos ni ganancia. En los documentos que se le envían al cliente no sale nada de esto.
 */

var COBROS_COMO = { whatsapp: 'por WhatsApp', llamada: 'por teléfono', persona: 'en persona' };

function accionesCobros_() {
  return {
    anotarCobro: { fn: accionAnotarCobro_, roles: AMBOS },
    editarCobro: { fn: accionEditarCobro_, roles: AMBOS },
    anularCobro: { fn: accionAnularCobro_, roles: AMBOS }
  };
}

// ---------- Promesas ----------

/** De estas anotaciones, las que valen, de la más vieja a la más nueva. */
function cobrosVigentes_(filas) { return (filas || []).filter(function (c) { return !bool_(c.anulado); }).sort(porFecha_); }

/**
 * Lo que cada abono le cuenta a una promesa: {abono_id: pesos}. De lo que pagó con una factura nueva cuenta solo lo que sobró: con eso se paga lo de antes.
 * No están los anulados ni lo que vino del Excel.
 */
function cobrosPlata_() {
  var abonos = mapa_('abonos'), m = {};
  Object.keys(abonos).forEach(function (id) { var a = abonos[id]; if (!bool_(a.anulado) && abonosOrigen_(a) !== 'migracion') m[id] = pesos_(a.monto_cop); });
  filas_('aplicacion_abonos').forEach(function (x) {
    var a = abonos[String(x.abono_id)];
    if (m[x.abono_id] && !bool_(x.anulada) && abonosOrigen_(a) !== 'abono' && String(a.venta_id) === String(x.venta_id)) m[x.abono_id] -= pesos_(x.monto_cop);
  });
  return m;
}

/**
 * Cómo va cada promesa: {cobro_id: {abonado, estado}}. vigentes: las de un cliente, en orden; abonos: todos los suyos; plata: cobrosPlata_(); facturas: las que debe.
 * A cada promesa le cuentan los abonos desde que la hizo hasta que hizo la siguiente.
 * estado: 'cumplida' (cubren lo prometido; si no dijo cuánto, basta con uno) | 'cambiada' (antes de esa fecha prometió otra) | 'incumplida' | 'hoy' | 'pendiente'
 *   | '' (ya no debe nada de lo de entonces: lo que lleve a crédito después de esa fecha no revive la promesa)
 */
function cobrosPromesas_(vigentes, abonos, plata, facturas) {
  var hoy = hoyISO_(), promesas = vigentes.filter(function (c) { return !vacio_(c.promesa_fecha); }), res = {};
  function despues(a, c) { return (soloFecha_(a.fecha) || '') >= (soloFecha_(c.fecha) || '') && String(a.id) > String(c.ultimo_abono_id || ''); } // ¿este abono llegó después de esa promesa?
  promesas.forEach(function (c, i) {
    var otra = promesas[i + 1], fecha = soloFecha_(c.promesa_fecha), abonado = 0, debe = facturas.some(function (f) { return !f.fecha || f.fecha <= fecha; });
    (abonos || []).forEach(function (a) { if (plata[a.id] && despues(a, c) && !(otra && despues(a, otra))) abonado += plata[a.id]; });
    res[c.id] = {
      abonado: abonado,
      estado: abonado > 0 && abonado > pesos_(c.promesa_cop) - ABONOS_REDONDEO ? 'cumplida' // en USDT casi nunca da exacto
        : otra ? (soloFecha_(otra.fecha) <= fecha ? 'cambiada' : 'incumplida')
        : !debe ? '' : fecha < hoy ? 'incumplida' : fecha === hoy ? 'hoy' : 'pendiente'
    };
  });
  return res;
}

/** Lo que se ve de los cobros de un cliente: {fecha, dias, como} del último y promesa {id, fecha, cop ('' si no dijo cuánto), abonado, estado}: la última que hizo, si no la ha cumplido. null si no hay nada anotado. */
function cobrosResumen_(vigentes, promesas) {
  var u = vigentes[vigentes.length - 1], c = vigentes.filter(function (x) { return promesas[x.id]; }).pop(), p = c ? promesas[c.id] : null;
  if (!u) return null;
  return {
    fecha: soloFecha_(u.fecha) || '', dias: diasDesde_(u.fecha), como: String(u.como),
    promesa: !p || !p.estado || p.estado === 'cumplida' ? null : { id: c.id, fecha: soloFecha_(c.promesa_fecha), cop: vacio_(c.promesa_cop) ? '' : pesos_(c.promesa_cop), abonado: p.abonado, estado: p.estado }
  };
}

/** Le agrega `cobro` (cobrosResumen_) a cada cliente de calcularCartera_. */
function cobrosEnCartera_(cartera) {
  var cobros = grupos_('cobros', 'tercero_id'), abonos = grupos_('abonos', 'tercero_id'), plata = cobrosPlata_();
  cartera.forEach(function (c) {
    var id = String(c.tercero_id), v = cobrosVigentes_(cobros[id]);
    c.cobro = cobrosResumen_(v, cobrosPromesas_(v, abonos[id], plata, c.facturas));
  });
  return cartera;
}

/** Le agrega al estado de cuenta en pantalla `cobro` (cobrosResumen_) y `cobros`, el historial con lo más nuevo primero. */
function cobrosEnEstado_(e, usuario) {
  var id = String(e.cliente.id), v = cobrosVigentes_(grupos_('cobros', 'tercero_id')[id]), promesas = cobrosPromesas_(v, grupos_('abonos', 'tercero_id')[id], cobrosPlata_(), e.facturas);
  e.cobro = cobrosResumen_(v, promesas);
  e.cobros = v.map(function (c) {
    var p = promesas[c.id] || { abonado: 0, estado: '' };
    return {
      id: c.id, fecha: soloFecha_(c.fecha) || '', como: String(c.como), nota: c.nota || '', promesa_fecha: soloFecha_(c.promesa_fecha) || '', promesa_cop: vacio_(c.promesa_cop) ? '' : pesos_(c.promesa_cop),
      abonado: p.abonado, estado: p.estado, usuario: nombreUsuario_(c.usuario), puede: cobrosPuede_(c, usuario)
    };
  }).reverse();
}

/** Alertas de Inicio para los dos roles: a quién toca cobrarle hoy lo que prometió y quién no cumplió. Llevan a Por cobrar ya filtrado. */
function cobrosAlertas_(cartera) {
  var quienes = { hoy: [], incumplida: [] };
  cobrosEnCartera_(cartera).forEach(function (c) { var p = c.cobro && c.cobro.promesa; if (p && quienes[p.estado]) quienes[p.estado].push(c.nombre); });
  function alerta(nivel, l, uno, varios, filtro) {
    return l.length ? [{ nivel: nivel, texto: l.length === 1 ? l[0] + ' ' + uno : varios + ': ' + l.length + ' clientes', ruta: resumenRuta_('cartera', 'porcobrar', { cobro: filtro }) }] : [];
  }
  return alerta('rojo', quienes.incumplida, 'no cumplió lo que prometió pagar', 'No cumplieron lo que prometieron pagar', 'incumplidas')
    .concat(alerta('amarillo', quienes.hoy, 'prometió pagar hoy', 'Hoy prometieron pagar', 'hoy'));
}

// ---------- Anotar, corregir y anular ----------

/** Una anotación la cambia quien la hizo; el administrador, cualquiera. */
function cobrosPuede_(c, usuario) { return usuario.rol === 'admin' || String(c.usuario).trim().toLowerCase() === usuario.email; }

/** Lo que cambia de una anotación, ya revisado. c: como está (al crear, solo su fecha). */
function cobrosDatos_(data, c) {
  var o = {};
  if (data.como !== undefined || !c.id) {
    o.como = norm_(data.como);
    if (!Object.prototype.hasOwnProperty.call(COBROS_COMO, o.como)) throw err_('VALIDATION', 'Diga cómo le cobró: por WhatsApp, por teléfono o en persona.');
  }
  if (data.nota !== undefined) o.nota = textoDato_(data.nota, 300);
  if (data.promesa_fecha !== undefined) {
    o.promesa_fecha = fechaDato_(data.promesa_fecha, 'en que prometió pagar', { vacia: true, futura: true });
    if (o.promesa_fecha && o.promesa_fecha !== soloFecha_(c.promesa_fecha)) {
      if (o.promesa_fecha < c.fecha) throw err_('VALIDATION', 'Prometió pagar en una fecha que ya había pasado. Revísela.');
      if (o.promesa_fecha > sumarDias_(c.fecha, 366)) throw err_('VALIDATION', 'Revise la fecha en que prometió pagar: es de dentro de más de un año.');
    }
    // abona una parte y promete el resto: lo que acaba de pagar no es de la promesa. Le cuentan los abonos que vengan después del último que hay
    if (o.promesa_fecha >= hoyISO_() && vacio_(c.promesa_fecha)) o.ultimo_abono_id = filas_('abonos').reduce(function (u, a) { return String(a.id) > u ? String(a.id) : u; }, '');
  }
  if (data.promesa_cop !== undefined) o.promesa_cop = vacio_(data.promesa_cop) ? '' : montoDato_(data.promesa_cop, 'cuánto prometió pagar');
  var fecha = o.promesa_fecha === undefined ? c.promesa_fecha : o.promesa_fecha, cop = o.promesa_cop === undefined ? c.promesa_cop : o.promesa_cop;
  if (vacio_(fecha) && !vacio_(cop)) {
    if (!vacio_(data.promesa_cop)) throw err_('VALIDATION', 'Diga para qué día prometió pagar.');
    o.promesa_cop = ''; // se quitó la promesa
  }
  return o;
}

/** 'por teléfono: "consigna mañana". Prometió pagar $5.000.000 el 28-dic-2026' */
function cobrosTexto_(c) {
  return (COBROS_COMO[c.como] || '') + (vacio_(c.nota) ? '' : ': "' + c.nota + '"') +
    (vacio_(c.promesa_fecha) ? '' : '. Prometió pagar ' + (vacio_(c.promesa_cop) ? '' : formatoPesos_(pesos_(c.promesa_cop)) + ' ') + 'el ' + fechaTexto_(c.promesa_fecha));
}

/** Para la bitácora: lo que dice la anotación. */
function cobrosFoto_(c, cliente) { return { cliente: cliente, como: c.como, nota: c.nota, promesa_fecha: c.promesa_fecha, promesa_cop: c.promesa_cop }; }

/**
 * anotarCobro {cliente_id, como: 'whatsapp'|'llamada'|'persona', nota?, promesa_fecha?, promesa_cop?, solo?} → {id, nuevo}
 * solo: lo manda la app cuando se envía el cobro o el estado de cuenta por WhatsApp. Va una vez por cliente y día: si hoy ya quedó un WhatsApp, no guarda otro (nuevo: false).
 */
function accionAnotarCobro_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var t = tercerosFicha_(data.cliente_id, usuario, 'el cliente'), hoy = hoyISO_(), solo = bool_(data.solo), d = cobrosDatos_(solo ? { como: 'whatsapp' } : data, { fecha: hoy });
    var ya = solo ? cobrosVigentes_(grupos_('cobros', 'tercero_id')[String(t.id)]).filter(function (c) { return soloFecha_(c.fecha) === hoy && c.como === 'whatsapp'; })[0] : null;
    if (ya) return { id: ya.id, nuevo: false };
    var c = insertar_('cobros', {
      id: siguienteId_('CR'), fecha: hoy, tercero_id: t.id, como: d.como, nota: d.nota, promesa_fecha: d.promesa_fecha, promesa_cop: d.promesa_cop, ultimo_abono_id: d.ultimo_abono_id,
      usuario: usuario.email, anulado: false, creado: ahoraISO_()
    });
    registrarBitacora_(usuario.email, 'anotarCobro', 'cobros', c.id, null, cobrosFoto_(c, t.nombre));
    avisarSiAsistente_(usuario, 'cobro', solo ? 'le mandó el cobro por WhatsApp a ' + t.nombre : 'anotó un cobro a ' + t.nombre + ' ' + cobrosTexto_(c), 'terceros', t.id);
    return { id: c.id, nuevo: true };
  });
}

/** La anotación que se va a cambiar, si quien la pide puede: {c, cliente (nombre)}. */
function cobrosSuya_(id, usuario) {
  var c = exigir_('cobros', id, 'la anotación'), t = buscar_('terceros', 'id', c.tercero_id);
  if (!cobrosPuede_(c, usuario)) throw err_('FORBIDDEN', 'Esa anotación la hizo ' + nombreUsuario_(c.usuario) + '. Solo esa persona o el administrador la pueden cambiar.');
  if (bool_(c.anulado)) throw err_('VALIDATION', 'Esa anotación ya estaba anulada.');
  return { c: c, cliente: t ? t.nombre : 'un cliente' };
}

/** editarCobro {id, como?, nota?, promesa_fecha?, promesa_cop?} → {id}. Solo cambia lo que venga. */
function accionEditarCobro_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var s = cobrosSuya_(data.id, usuario), c = s.c, antes = cobrosFoto_(c, s.cliente), d = cobrosDatos_(data, c);
    Object.keys(d).forEach(function (k) { if (String(d[k]) === String(aCelda_(c[k]))) delete d[k]; });
    if (!Object.keys(d).length) return { id: c.id };
    actualizar_('cobros', c, d);
    registrarBitacora_(usuario.email, 'editarCobro', 'cobros', c.id, antes, cobrosFoto_(c, s.cliente));
    avisarSiAsistente_(usuario, 'cobro', 'corrigió el cobro del ' + fechaTexto_(c.fecha) + ' a ' + s.cliente + ', ' + cobrosTexto_(c), 'terceros', c.tercero_id);
    return { id: c.id };
  });
}

/** anularCobro {id} → {id}. Deja de contar: el último cobro y la promesa vuelven a ser los de antes. */
function accionAnularCobro_(data, usuario) {
  return conLock_(function () {
    var s = cobrosSuya_(data && data.id, usuario), c = s.c, dice = cobrosFoto_(c, s.cliente);
    actualizar_('cobros', c, { anulado: true });
    dice.anulado = true;
    registrarBitacora_(usuario.email, 'anularCobro', 'cobros', c.id, { anulado: false }, dice);
    avisarSiAsistente_(usuario, 'cobro', 'anuló el cobro del ' + fechaTexto_(c.fecha) + ' a ' + s.cliente + ', ' + cobrosTexto_(c), 'terceros', c.tercero_id);
    return { id: c.id };
  });
}

// ---------- Cupo de crédito ----------

/** El cupo que escribió el administrador: pesos (0 = no venderle a crédito), o '' para dejarlo sin límite. */
function cobrosCupoDato_(v) { return vacio_(v) ? '' : montoDato_(v, 'el cupo de crédito', { cero: true }); }

/**
 * Pregunta antes de dejar una factura a crédito si con ella el cliente pasa de su cupo. Estar en rojo no hace preguntar (el semáforo solo avisa),
 * pero si además se pasa, se le dice. Se llama dentro de conLock_ con la factura ya hecha (sin permiso no se guarda nada) y antes de
 * protegerPrecios_, que siempre va de última. Al administrador le basta confirmar; al asistente también, salvo que en Control se diga que no puede (cupo_asistente).
 * → lo que se le agrega al aviso para el administrador: lo que ya debía y, si se pasa, en cuánto queda. '' si no hay nada que decir.
 */
function cobrosRevisarCupo_(v, cliente, usuario, data) {
  if (norm_(v.tipo) !== 'credito' || pesos_(v.saldo) <= 0) return '';
  var u = umbrales_(), cupo = vacio_(cliente.cupo_cop) ? Infinity : pesos_(cliente.cupo_cop), ya = 0, dias = 0;
  facturasAbiertas_(cliente.id).forEach(function (f) {
    if (String(f.id) !== String(v.id)) { ya += pesos_(f.saldo); dias = Math.max(dias, diasDesde_(f.fecha) || 0); }
  });
  var queda = ya + pesos_(v.saldo) - (saldosAFavor_()[cliente.id] || 0), pasa = queda > cupo, rojo = ya > 0 && semaforo_(dias, u.credAm, u.credRo) === 'rojo';
  var debe = formatoPesos_(ya) + (dias > 0 ? ', desde hace ' + (dias === 1 ? '1 día' : dias + ' días') : '');
  var aviso = ya > 0 && (rojo || !pasa) ? '. Ya debía ' + debe + (rojo ? ': está en rojo' : '') : '';
  if (!pasa) return aviso;

  var cifras = 'debiendo ' + formatoPesos_(queda) + ' y su cupo es de ' + formatoPesos_(cupo) + ': se pasa en ' + formatoPesos_(queda - cupo);
  var pregunta = (rojo ? cliente.nombre + ' está en rojo: ya debe ' + debe + '.\nCon esta factura' : cliente.nombre) + ' quedaría ' + cifras + '.\n';
  var puede = parametros_().cupo_asistente, esAdmin = usuario.rol === 'admin', bloquea = !esAdmin && !vacio_(puede) && !bool_(puede);
  aviso += '. ' + (bloquea ? 'Quedaría ' : 'Queda ') + cifras;
  if (bloquea) {
    var e = err_('VALIDATION', pregunta + 'Cóbrela de contado o pídale al administrador que haga esta venta.'), total = formatoPesos_(pesos_(v.total_cop));
    e.alFallar = function () {
      registrarBitacora_(usuario.email, 'pasoDelCupo', 'terceros', cliente.id, null, { intento: 'Factura a crédito por ' + total + aviso });
      avisarSiAsistente_(usuario, 'cupo', 'quiso venderle a crédito ' + total + ' a ' + cliente.nombre + ' y no se le permitió' + aviso, 'terceros', cliente.id);
    };
    throw e;
  }
  if (!bool_(data && data.confirmar_cupo)) pedirConfirmacion_('confirmar_cupo', pregunta + '¿Dejar esta factura a crédito?' + (esAdmin ? '' : ' Le llega un aviso al administrador.'));
  return aviso;
}
