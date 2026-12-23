/**
 * JOTA - Préstamos y plan de capital. Todo es solo del administrador.
 *
 * Cómo se cuenta el interés:
 * - Desde fecha_inicio, mes a mes: del día de inicio al mismo día del mes siguiente (si ese mes es más corto, su último día).
 * - Un mes completo cobra tasa_mensual × saldo. Una parte de mes vale días/30 y nunca pasa de un mes completo.
 * - Cada abono a capital baja el interés desde su fecha; el dinero nuevo lo sube desde su fecha.
 * - Una tasa nueva rige desde su fecha y las anteriores quedan en tasas_antes ("3 % hasta 2026-12-20"). El día de corte no se mueve.
 * - Pendiente = columna interes_pendiente (lo que se debía al empezar fecha_inicio) + lo causado hasta hoy − lo pagado desde ese día, contándolo.
 *   El dueño sabe otra cosa: cuánto quedó debiendo al terminar ese día (interes_inicial). Por eso, al guardarlo, se le suman los pagos de ese día.
 * - Sin fecha_inicio no se puede saber cuánto se ha causado: se responde null y la app pide la fecha.
 *
 * pagos_prestamo.capital lleva signo: positivo = abono que baja la deuda; negativo = dinero que entró (préstamo nuevo o ampliación).
 * Así el saldo de cualquier día se reconstruye con una sola lista y todo se puede anular igual.
 * El interés pagado es un gasto financiero con su salida de caja. El capital solo mueve caja (tipo "prestamo"): no es gasto.
 *
 * El plan guardado no se mueve cuando se paga: por eso se puede comparar con lo real. Cambia al guardarlo de nuevo o al ajustar el préstamo.
 */

var PRESTAMOS_TASA_MAX = 0.2;       // 20 % mensual: más que eso casi siempre es un dedo de más
var PRESTAMOS_MESES_MAX = 240;      // 20 años de plan
var PRESTAMOS_TOLERANCIA = 1000;    // por diferencias de redondeo menores a $1.000 un mes no queda "parcial"
var PRESTAMOS_MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function accionesPrestamos_() {
  return {
    getPrestamos: { fn: accionGetPrestamos_, roles: SOLO_ADMIN },
    guardarPrestamo: { fn: accionGuardarPrestamo_, roles: SOLO_ADMIN },
    registrarPagoPrestamo: { fn: accionRegistrarPagoPrestamo_, roles: SOLO_ADMIN },
    anularPagoPrestamo: { fn: accionAnularPagoPrestamo_, roles: SOLO_ADMIN },
    guardarPlan: { fn: accionGuardarPlan_, roles: SOLO_ADMIN }
  };
}

// ---------- Acciones ----------

/**
 * getPrestamos {} → {prestamos:[…], deuda_total, interes_mes_total, interes_pendiente_total, hoy, mes_actual}.
 * Los totales solo cuentan los préstamos activos. El mes en curso lo dice el servidor, no el reloj del celular.
 */
function accionGetPrestamos_() {
  var cx = prestamosContexto_();
  var lista = filas_('prestamos').map(function (p) { return prestamosDetalle_(p, cx); });
  lista.sort(function (a, b) {
    if (a.activo !== b.activo) return a.activo ? -1 : 1;
    return b.saldo_capital - a.saldo_capital || (a.id < b.id ? -1 : 1);
  });
  function suma(campo) { return lista.reduce(function (s, p) { return s + (p.activo ? p[campo] || 0 : 0); }, 0); }
  return {
    prestamos: lista, deuda_total: suma('saldo_capital'), interes_mes_total: suma('interes_mes'), interes_pendiente_total: suma('interes_pendiente'),
    hoy: cx.hoy, mes_actual: cx.mes
  };
}

/**
 * guardarPrestamo {id?, nombre, acreedor_id?, capital, saldo_capital?, tasa_mensual (0.03 = 3 %), fecha_inicio?, interes_inicial? o interes_pendiente?, nota?,
 *                  activo?, entrada?:{cuenta_id, monto, tasa?, fecha?}, tasa_desde?, confirmar_archivar?} → préstamo.
 * interes_inicial: lo que quedó debiendo al terminar fecha_inicio (negativo = pagó por adelantado); interes_pendiente: la columna tal cual (antes de los pagos de ese día).
 * Al ajustar solo cambia lo que venga. `entrada` es dinero que llega a una cuenta: en un préstamo nuevo es el mismo capital;
 * en uno que ya existe es más dinero prestado, así que sube el capital y lo que se debe.
 * Una tasa nueva corrige la que estaba mal escrita o, con tasa_desde, rige solo desde ese día. tasa_desde sin otra tasa corrige el día en que empezó la de hoy.
 */
function accionGuardarPrestamo_(data, usuario) {
  data = data || {};
  return conLock_(function () {
    var nuevo = vacio_(data.id);
    var p = nuevo ? null : exigir_('prestamos', data.id, 'el préstamo');
    var antes = p ? limpio_(p) : null;
    var cx = prestamosContexto_();
    var c = prestamosCambios_(data, p, cx);
    // Uno que quedó en cero porque se anuló su entrada empieza otra vez, con la fecha del dinero que entre ahora.
    var deCero = nuevo || (!c.capital && !prestamosDatos_(p, cx).movs.length);
    if (deCero && !nuevo && data.fecha_inicio === undefined && data.entrada) c.fecha_inicio = '';
    var entrada = data.entrada && typeof data.entrada === 'object' ? prestamosEntradaDato_(data.entrada, c, deCero) : null;
    // Si se sabe cuándo entró el dinero, desde ese día se cuentan los intereses.
    if (entrada && deCero && !c.fecha_inicio) c.fecha_inicio = entrada.fecha;

    if (entrada && nuevo) {
      if (entrada.pesos > c.capital * (entrada.tasa ? 1.01 : 1)) {
        throw err_('VALIDATION', 'Entraron ' + formatoPesos_(entrada.pesos) + ' y el préstamo es de ' + formatoPesos_(c.capital) + '. Revise los dos valores.');
      }
      // Los USDT casi nunca dan los pesos exactos: lo que se debe es el valor del préstamo.
      if (entrada.tasa && entrada.pesos > c.capital - PRESTAMOS_TOLERANCIA) entrada.pesos = c.capital;
    } else if (entrada) {
      if (!c.activo) throw err_('VALIDATION', 'El préstamo ' + c.nombre + ' está archivado. Actívelo antes de registrar dinero nuevo.');
      c.capital += entrada.pesos;
      c.saldo_capital += entrada.pesos;
    }

    if (nuevo) {
      c.id = siguienteId_('PS');
      p = insertar_('prestamos', c);
    } else {
      actualizar_('prestamos', p, c);
    }
    if (entrada) prestamosRegistrarEntrada_(p, entrada, deCero, usuario);
    var cambioBase = antes && (prestamosTasa_(antes.tasa_mensual) !== c.tasa_mensual || pesos_(antes.saldo_capital) !== c.saldo_capital);
    if (cambioBase) prestamosRehacerPlan_(p);
    registrarBitacora_(usuario.email, 'guardarPrestamo', 'prestamos', p.id, antes, limpio_(p));
    return prestamosDetalle_(p, prestamosContexto_());
  });
}

/**
 * registrarPagoPrestamo {prestamo_id, fecha?, cuenta_id, interes, capital, tasa?, gmf?, nota?, interes_inicial?, confirmar_interes?, confirmar_anterior?} → préstamo.
 * interes y capital van en pesos, también cuando se paga desde una cuenta en USDT (ahí salen pesos ÷ tasa).
 * interes_inicial: solo si el pago es del día en que empieza la cuenta: lo que quedó debiendo ese día después de este pago. Sin él, se resta de lo anotado.
 * Un pago de antes de ese día queda en la caja y en los gastos y baja el capital, pero no toca los intereses pendientes.
 */
function accionRegistrarPagoPrestamo_(data, usuario) {
  data = data || {};
  var fecha = fechaDato_(data.fecha, 'del pago');
  var interes = vacio_(data.interes) ? 0 : montoDato_(data.interes, 'el interés', { cero: true });
  var capital = vacio_(data.capital) ? 0 : montoDato_(data.capital, 'el abono a capital', { cero: true }), quedo = prestamosDebia_(data.interes_inicial);
  if (!interes && !capital) throw err_('VALIDATION', 'Escriba cuánto pagó de interés, de capital o de los dos.');
  return conLock_(function () {
    var p = exigir_('prestamos', data.prestamo_id, 'el préstamo');
    prestamosExigirActivo_(p);
    var c = cuentaActiva_(data.cuenta_id), usdt = monedaCuenta_(c) === 'USDT', tasa = usdt ? tasaDato_(data.tasa) : '';
    var cx = prestamosContexto_(), d = prestamosDatos_(p, cx), tope = prestamosMenorSaldo_(d, fecha);
    if (capital > d.saldo) {
      throw err_('VALIDATION', 'El abono a capital (' + formatoPesos_(capital) + ') es mayor que lo que se debe (' + formatoPesos_(d.saldo) + ').');
    }
    if (capital > tope) {
      throw err_('VALIDATION', 'Con fecha ' + prestamosTexto_(fecha) + ' el abono a capital puede ser hasta ' + formatoPesos_(tope) +
        ': el resto del dinero llegó después. Revise la fecha.');
    }
    var antes = !!d.inicio && fecha < d.inicio, descontado = fecha === d.inicio && !vacio_(data.interes_inicial);
    if (antes && !bool_(data.confirmar_anterior)) {
      pedirConfirmacion_('confirmar_anterior', 'Este pago es de antes del ' + prestamosTexto_(d.inicio) + ', el día desde el que se cuentan los intereses de ' + p.nombre + '.' +
        (interes ? ' El interés queda en los gastos, pero no baja los intereses pendientes.' : '') +
        (capital ? ' El abono a capital sí baja la deuda de hoy: si ya estaba descontado, no lo registre.' : '') + ' ¿Registrarlo así?');
    }
    if (interes && !bool_(data.confirmar_interes)) prestamosRevisarInteres_(p, d, interes, antes || descontado, cx.hoy);
    // Con 6 decimales de USDT los pesos de la caja quedan iguales a los del pago (con 2 se perderían unos pesos).
    var enCuenta = function (pesos) { return usdt ? redondear_(pesos / tasa, 6) : pesos; };
    var gmf = vacio_(data.gmf) ? undefined : bool_(data.gmf);

    var pago = insertar_('pagos_prestamo', {
      id: siguienteId_('PP'), fecha: fecha, prestamo_id: p.id, interes: interes, capital: capital, cuenta_id: c.id, gasto_id: '',
      nota: textoDato_(data.nota, 200), usuario: usuario.email, anulado: false, creado: ahoraISO_()
    });
    if (interes) {
      var g = registrarGasto_({
        fecha: fecha, descripcion: 'Intereses ' + p.nombre, categoria: categoriaSistema_('interes'), monto: enCuenta(interes),
        cuenta_id: c.id, tasa: tasa, origen: 'interes', ref_id: pago.id, gmf: gmf
      }, usuario);
      actualizar_('pagos_prestamo', pago, { gasto_id: g.id });
    }
    if (descontado) actualizar_('prestamos', p, { interes_pendiente: quedo + prestamosPagadoEl_(d, fecha) + interes });
    if (capital) {
      registrarCaja_({
        fecha: fecha, cuenta_id: c.id, tipo: 'prestamo', monto: -enCuenta(capital), tasa: tasa,
        ref_tipo: 'pagos_prestamo', ref_id: pago.id, nota: 'Abono a capital ' + p.nombre, gmf: gmf
      }, usuario);
      actualizar_('prestamos', p, { saldo_capital: d.saldo - capital });
      prestamosSumarReal_(p.id, fecha, capital);
    }
    registrarBitacora_(usuario.email, 'registrarPagoPrestamo', 'pagos_prestamo', pago.id, null, limpio_(pago));
    return prestamosDetalle_(p, prestamosContexto_());
  });
}

/** anularPagoPrestamo {id, motivo, confirmar_conciliado?} → préstamo. Sirve para un pago y también para una entrada de dinero. */
function accionAnularPagoPrestamo_(data, usuario) {
  data = data || {};
  var motivo = textoDato_(data.motivo, 200);
  if (!motivo) throw err_('VALIDATION', 'Escriba por qué lo anula.');
  return conLock_(function () {
    var pago = exigir_('pagos_prestamo', data.id, 'el pago');
    if (anulado_(pago)) throw err_('VALIDATION', 'Ese movimiento ya estaba anulado.');
    var p = exigir_('prestamos', pago.prestamo_id, 'el préstamo');
    prestamosExigirActivo_(p); // si no, la deuda que vuelve quedaría escondida
    var gasto = vacio_(pago.gasto_id) ? null : buscar_('gastos', 'id', pago.gasto_id);
    var conciliado = cajaConciliada_('pagos_prestamo', pago.id) || (gasto && cajaConciliada_('gastos', gasto.id));
    if (conciliado && !bool_(data.confirmar_conciliado)) {
      pedirConfirmacion_('confirmar_conciliado', 'Este movimiento ya está conciliado con el banco. Si lo anula, esa conciliación deja de cuadrar. ¿Anularlo?');
    }
    var d = prestamosDatos_(p, prestamosContexto_()), saldo = d.saldo, capital = pesos_(pago.capital), total = pesos_(p.capital);
    if (capital < 0 && prestamosMenorSaldo_(d, soloFecha_(pago.fecha) || '') + capital < 0) {
      throw err_('VALIDATION', 'Ya se abonó una parte de ese dinero: entraron ' + formatoPesos_(-capital) + ' y se deben ' + formatoPesos_(saldo) +
        '. Anule primero esos abonos o corrija en Ajustar datos lo que se debe.');
    }

    var antes = limpio_(pago);
    if (gasto && !anulado_(gasto)) anularGasto_(gasto);
    anularCaja_('pagos_prestamo', pago.id);
    actualizar_('pagos_prestamo', pago, { anulado: true, nota: (pago.nota ? pago.nota + ' · ' : '') + 'Anulado: ' + motivo });
    if (capital < 0) { // el dinero no entró: tampoco se debe
      actualizar_('prestamos', p, { capital: Math.max(total + capital, 0), saldo_capital: saldo + capital });
      prestamosRehacerPlan_(p);
    } else if (capital) {
      // Si el saldo se había corregido a mano después del pago, no puede quedar por encima de lo prestado.
      actualizar_('prestamos', p, { saldo_capital: Math.min(saldo + capital, Math.max(total, saldo)) });
      prestamosSumarReal_(p.id, soloFecha_(pago.fecha), -capital);
    }
    registrarBitacora_(usuario.email, 'anularPagoPrestamo', 'pagos_prestamo', pago.id, antes, limpio_(pago));
    return prestamosDetalle_(p, prestamosContexto_());
  });
}

/**
 * guardarPlan {prestamo_id, filas:[{periodo:'yyyy-mm', abono_capital}]} → préstamo.
 * Reemplaza el plan desde el mes en curso y recalcula interés y saldo mes a mes. Los meses que ya pasaron se conservan como estaban.
 */
function accionGuardarPlan_(data, usuario) {
  data = data || {};
  var abonos = prestamosAbonosDato_(data.filas);
  return conLock_(function () {
    var p = exigir_('prestamos', data.prestamo_id, 'el préstamo');
    prestamosExigirActivo_(p);
    var cx = prestamosContexto_();
    if (prestamosSaldo_(p, cx) <= 0) throw err_('VALIDATION', 'El préstamo ' + p.nombre + ' ya está pagado: no hay nada que planear.');
    var desdeHoy = {};
    Object.keys(abonos).forEach(function (m) { if (m >= cx.mes) desdeHoy[m] = abonos[m]; });
    var meses = Object.keys(desdeHoy).sort();
    if (!meses.length) throw err_('VALIDATION', 'Escriba los abonos de este mes en adelante. Los meses que ya pasaron no se cambian.');
    if (meses[meses.length - 1] > prestamosMasMeses_(cx.mes, PRESTAMOS_MESES_MAX - 1)) {
      throw err_('VALIDATION', 'El plan puede llegar hasta ' + PRESTAMOS_MESES_MAX / 12 + ' años. Suba los abonos o quite los últimos meses.');
    }
    var antes = prestamosPlanCorto_(p, cx);
    prestamosEscribirPlan_(p, cx, desdeHoy);
    cx = prestamosContexto_();
    registrarBitacora_(usuario.email, 'guardarPlan', 'plan_capital', p.id, antes, prestamosPlanCorto_(p, cx));
    return prestamosDetalle_(p, cx);
  });
}

// ---------- Datos que llegan ----------

/** Valida lo que venga y devuelve la fila completa del préstamo (lo que no viene queda como estaba). */
function prestamosCambios_(data, p, cx) {
  var viene = function (k) { return data[k] !== undefined; };
  var d = p ? prestamosDatos_(p, cx) : null;
  var c = p ? {
    nombre: p.nombre, acreedor_id: p.acreedor_id, capital: pesos_(p.capital), tasa_mensual: d.tasa, fecha_inicio: d.inicio,
    saldo_capital: d.saldo, interes_pendiente: d.inicial, nota: p.nota, activo: prestamosActivo_(p), tasas_antes: p.tasas_antes || ''
  } : { nombre: '', acreedor_id: '', capital: 0, tasa_mensual: 0, fecha_inicio: '', saldo_capital: 0, interes_pendiente: 0, nota: '', activo: true, tasas_antes: '' };

  if (!p || viene('nombre')) {
    c.nombre = textoDato_(data.nombre, 80);
    if (!c.nombre) throw err_('VALIDATION', 'Escriba un nombre para reconocer el préstamo.');
  }
  if (viene('acreedor_id')) c.acreedor_id = vacio_(data.acreedor_id) ? '' : exigir_('terceros', data.acreedor_id, 'quien presta').id;
  if (!p || viene('capital')) c.capital = montoDato_(data.capital, 'el valor del préstamo');
  if (!p || viene('tasa_mensual')) {
    if (vacio_(data.tasa_mensual)) throw err_('VALIDATION', 'Escriba el interés mensual (si no cobra interés, ponga 0).');
    var t = prestamosNumero_(data.tasa_mensual);
    if (!(t >= 0 && t <= PRESTAMOS_TASA_MAX)) throw err_('VALIDATION', 'El interés mensual debe estar entre 0 % y ' + PRESTAMOS_TASA_MAX * 100 + ' %.');
    c.tasa_mensual = redondear_(t, 6);
  }
  if (viene('saldo_capital') && !vacio_(data.saldo_capital)) c.saldo_capital = montoDato_(data.saldo_capital, 'lo que se debe hoy', { cero: true });
  else if (!p) c.saldo_capital = c.capital;
  if (c.saldo_capital > c.capital && (!p || viene('capital') || viene('saldo_capital'))) {
    throw err_('VALIDATION', 'Lo que se debe hoy (' + formatoPesos_(c.saldo_capital) + ') no puede ser más que el valor del préstamo (' + formatoPesos_(c.capital) + ').');
  }
  if (viene('fecha_inicio')) c.fecha_inicio = fechaDato_(data.fecha_inicio, 'desde la que se cuentan los intereses', { vacia: true });
  if (viene('interes_inicial') || (d && !viene('interes_pendiente') && c.fecha_inicio !== d.inicio)) { // con otra fecha se conserva lo que quedó debiendo, no lo adelantado
    var debia = viene('interes_inicial') ? prestamosDebia_(data.interes_inicial) : Math.max(d.inicial - prestamosPagadoEl_(d, d.inicio), 0);
    c.interes_pendiente = debia + (d ? prestamosPagadoEl_(d, c.fecha_inicio) : 0);
  } else if (viene('interes_pendiente')) c.interes_pendiente = prestamosDebia_(data.interes_pendiente);
  if (d && !vacio_(data.tasa_desde)) {
    c.tasas_antes = prestamosTasaNueva_(d, c, fechaDato_(data.tasa_desde, 'desde la que cobran la tasa nueva'));
  }
  if (viene('nota')) c.nota = textoDato_(data.nota, 300);
  if (viene('activo')) {
    var activo = bool_(data.activo);
    if (p && c.activo && !activo && c.saldo_capital > 0 && !bool_(data.confirmar_archivar)) {
      pedirConfirmacion_('confirmar_archivar', 'Todavía se deben ' + formatoPesos_(c.saldo_capital) + ' de ' + c.nombre +
        '. Si lo archiva, deja de contar en la deuda. ¿Archivarlo?');
    }
    c.activo = activo;
  }
  if (c.activo && (!p || viene('nombre') || viene('activo'))) {
    var repetido = filas_('prestamos').some(function (x) { return x !== p && prestamosActivo_(x) && norm_(x.nombre) === norm_(c.nombre); });
    if (repetido) throw err_('CONFLICT', 'Ya hay un préstamo llamado ' + c.nombre + '. Use otro nombre para no confundirlos.');
  }
  return c;
}

/** Interés que se debía. Lleva signo, como en la respuesta: un número negativo es lo que se había pagado por adelantado. */
function prestamosDebia_(v) {
  if (vacio_(v)) return 0;
  return typeof v === 'number' && v < 0 ? -prestamosDebia_(-v) : montoDato_(v, 'el interés que quedó debiendo', { cero: true });
}

/**
 * Dinero que entra a una cuenta: {cuenta_id, monto (en la moneda de la cuenta), tasa?, fecha?} → con su valor en pesos.
 * Sin fecha: hoy o, si el préstamo es nuevo, el día desde el que se cuentan los intereses.
 */
function prestamosEntradaDato_(e, c, nuevo) {
  var cuenta = cuentaActiva_(e.cuenta_id), usdt = monedaCuenta_(cuenta) === 'USDT';
  var monto = montoDato_(e.monto, 'cuánto dinero entró', { decimales: usdt ? 2 : 0 });
  var tasa = usdt ? tasaDato_(e.tasa) : '';
  var fecha = vacio_(e.fecha) && nuevo && c.fecha_inicio ? c.fecha_inicio : fechaDato_(e.fecha, 'en que entró el dinero');
  if (c.fecha_inicio && fecha < c.fecha_inicio) {
    throw err_('VALIDATION', 'El dinero no pudo entrar antes de la fecha desde la que se cuentan los intereses (' + prestamosTexto_(c.fecha_inicio) + ').');
  }
  return { cuenta_id: cuenta.id, monto: monto, tasa: tasa, fecha: fecha, pesos: usdt ? Math.round(monto * tasa) : monto };
}

/** filas del plan → {'yyyy-mm': pesos}. */
function prestamosAbonosDato_(filas) {
  if (!Array.isArray(filas) || !filas.length) throw err_('VALIDATION', 'Escriba al menos un mes del plan.');
  if (filas.length > PRESTAMOS_MESES_MAX * 2) throw err_('VALIDATION', 'El plan tiene demasiados meses.');
  var out = {};
  filas.forEach(function (f) {
    var m = prestamosPeriodo_(f && f.periodo);
    if (!m) throw err_('VALIDATION', 'Hay un mes del plan que no se entiende. Escríbalo como 2026-12.');
    if (out[m] !== undefined) throw err_('VALIDATION', prestamosTexto_(m) + ' está dos veces en el plan.');
    out[m] = vacio_(f.abono_capital) ? 0 : montoDato_(f.abono_capital, 'el abono de ' + prestamosTexto_(m), { cero: true });
  });
  return out;
}

/** Tasa que rige desde un día → texto de tasas_antes con las que rigieron hasta ahí. Si es la misma de hoy, el cambio que ya estaba se pasa a ese día. */
function prestamosTasaNueva_(d, c, desde) {
  var tasas = d.tasas.concat({ tasa: d.tasa, hasta: '9999' });
  if (c.tasa_mensual === d.tasa && tasas.length > 1) tasas.splice(-2, 2, { tasa: tasas[tasas.length - 2].tasa, hasta: '9999' });
  var antes = tasas.filter(function (t) { return t.hasta <= desde; });
  var regia = tasas.filter(function (t) { return t.hasta > desde; })[0];
  if (!antes.length || antes[antes.length - 1].hasta < desde) antes.push({ tasa: regia.tasa, hasta: desde });
  while (antes.length && antes[antes.length - 1].tasa === c.tasa_mensual) antes.pop();
  return antes.map(function (t) { return String(redondear_(t.tasa * 100, 4)).replace('.', ',') + ' % hasta ' + t.hasta; }).join('; ');
}

/** Un cero de más en el interés no se nota hasta el otro mes: si sobra más de un mes (dos, cuando no se sabe cuánto se debe), pregunta. */
function prestamosRevisarInteres_(p, d, interes, aparte, hoy) {
  var debe = prestamosInteres_(d, hoy).neto, mes = Math.round(d.saldo * d.tasa), seSabe = d.inicio && !aparte;
  if (interes - (seSabe ? debe : Math.max(debe, 0)) <= mes * (seSabe ? 1 : 2) + PRESTAMOS_TOLERANCIA) return;
  pedirConfirmacion_('confirmar_interes', 'Un mes de interés de ' + p.nombre + ' son ' + formatoPesos_(mes) +
    (seSabe ? ' y hoy se deben ' + formatoPesos_(Math.max(debe, 0)) : '') + '. Va a registrar ' + formatoPesos_(interes) + ' de interés. ¿Está bien?');
}

// ---------- Escrituras compartidas ----------

function prestamosRegistrarEntrada_(p, e, esInicial, usuario) {
  var pago = insertar_('pagos_prestamo', {
    id: siguienteId_('PP'), fecha: e.fecha, prestamo_id: p.id, interes: 0, capital: -e.pesos, cuenta_id: e.cuenta_id, gasto_id: '',
    nota: esInicial ? 'Dinero del préstamo' : 'Más dinero prestado', usuario: usuario.email, anulado: false, creado: ahoraISO_()
  });
  registrarCaja_({
    fecha: e.fecha, cuenta_id: e.cuenta_id, tipo: 'prestamo', monto: e.monto, tasa: e.tasa,
    ref_tipo: 'pagos_prestamo', ref_id: pago.id, nota: 'Entró dinero del préstamo ' + p.nombre
  }, usuario);
}

/** Mantiene al día plan_capital.real_pagado (lo abonado en el mes), para quien mire la hoja. */
function prestamosSumarReal_(prestamoId, fecha, capital) {
  if (!fecha) return;
  var mes = fecha.slice(0, 7);
  filas_('plan_capital').some(function (r) {
    if (String(r.prestamo_id) !== String(prestamoId) || prestamosPeriodo_(r.periodo) !== mes) return false;
    actualizar_('plan_capital', r, { real_pagado: Math.max(pesos_(r.real_pagado) + capital, 0) });
    return true;
  });
}

/** Con otro saldo o con otra tasa, los mismos abonos dan otros intereses: recalcula el plan que falta. */
function prestamosRehacerPlan_(p) {
  var cx = prestamosContexto_(), abonos = {};
  (cx.plan[p.id] || []).forEach(function (r) {
    var m = prestamosPeriodo_(r.periodo);
    if (prestamosFueraDelPlan_(r)) return; // si no, al subir la deuda volverían como meses sin abono
    if (m >= cx.mes && m < prestamosMasMeses_(cx.mes, PRESTAMOS_MESES_MAX) && abonos[m] === undefined) abonos[m] = pesos_(r.abono_capital_plan);
  });
  // Sin saldo no se toca: si después se corrige, el plan sigue ahí.
  if (Object.keys(abonos).length && prestamosSaldo_(p, cx) > 0) prestamosEscribirPlan_(p, cx, abonos);
}

/**
 * Escribe el plan desde el mes en curso. abonos = {'yyyy-mm': pesos}; los meses que falten en medio quedan sin abono.
 * Parte de lo que se debía al empezar el mes (lo de hoy más lo ya abonado este mes) y termina cuando el saldo llega a cero.
 * En el mes en curso el abono planeado no puede ser menos de lo que ya se abonó.
 */
function prestamosEscribirPlan_(p, cx, abonos) {
  var d = prestamosDatos_(p, cx), ultimo = Object.keys(abonos).sort().pop();
  var abonadoMes = (d.porMes[cx.mes] || { capital: 0 }).capital, saldo = d.saldo + abonadoMes;
  var plan = {}, orden = [];
  for (var m = cx.mes; m <= ultimo && saldo > 0; m = prestamosMasMeses_(m, 1)) {
    var interes = Math.round(saldo * d.tasa);
    var abono = Math.min(Math.max(abonos[m] || 0, m === cx.mes ? abonadoMes : 0), saldo);
    saldo -= abono;
    plan[m] = { periodo: m, abono_capital_plan: abono, interes_plan: interes, saldo_plan: saldo };
    orden.push(m);
  }
  // Se reutiliza la fila de cada mes. Como nada se borra, las que ya no hacen parte del plan quedan en cero y no se muestran.
  (cx.plan[p.id] || []).forEach(function (r) {
    var mes = prestamosPeriodo_(r.periodo);
    if (!mes || mes < cx.mes) return;
    var nueva = plan[mes] || { periodo: mes, abono_capital_plan: 0, interes_plan: 0, saldo_plan: 0 };
    delete plan[mes];
    var cambio = Object.keys(nueva).some(function (k) { return String(r[k]) !== String(nueva[k]); });
    if (cambio) actualizar_('plan_capital', r, nueva);
  });
  var faltan = orden.filter(function (x) { return plan[x]; }), ids = siguientesIds_('PL', faltan.length);
  insertarVarios_('plan_capital', faltan.map(function (x, i) {
    var f = plan[x];
    f.id = ids[i]; f.prestamo_id = p.id; f.real_pagado = x === cx.mes ? abonadoMes : 0; f.editable = true;
    return f;
  }));
}

// ---------- Cálculos ----------

function prestamosContexto_() {
  var hoy = hoyISO_();
  return {
    pagos: grupos_('pagos_prestamo', 'prestamo_id'), plan: grupos_('plan_capital', 'prestamo_id'),
    terceros: mapa_('terceros'), cuentas: mapa_('cuentas'), hoy: hoy, mes: hoy.slice(0, 7)
  };
}

function prestamosActivo_(p) { return vacio_(p.activo) || bool_(p.activo); }

function prestamosExigirActivo_(p) {
  if (!prestamosActivo_(p)) throw err_('VALIDATION', 'El préstamo ' + p.nombre + ' está archivado. Actívelo primero.');
}

/** Número con decimales. num_ no sirve para una tasa: lee "0,045" como 45 porque parece un separador de miles. */
function prestamosNumero_(v) { return typeof v === 'number' ? v : Number(String(v).replace('%', '').replace(',', '.').trim()); }

/** Tasa como fracción. En la hoja puede estar escrita como 0,03, como 3 o como "3 %". Más de 0,2 no puede ser una fracción: 0,5 es 0,5 %. */
function prestamosTasa_(v) {
  var n = prestamosNumero_(v) || 0;
  return redondear_(n > PRESTAMOS_TASA_MAX || /%/.test(String(v)) ? n / 100 : n, 6);
}

/** Tasas que rigieron antes, en orden: '3 % hasta 2026-12-20; 2,5 % hasta 2027-06-20' → [{tasa, hasta}]. */
function prestamosTasas_(v) {
  return String(v || '').split(';').map(function (t) {
    var m = t.match(/([\d.,]+ ?%).*?(\d{4}-\d{2}-\d{2})/);
    return m && { tasa: prestamosTasa_(m[1]), hasta: m[2] };
  }).filter(Boolean).sort(function (a, b) { return a.hasta < b.hasta ? -1 : 1; });
}

/** Lo que se debe hoy. Si en la hoja está vacío, el capital menos lo abonado. */
function prestamosSaldo_(p, cx) {
  if (!vacio_(p.saldo_capital)) return Math.max(pesos_(p.saldo_capital), 0);
  return (cx.pagos[p.id] || []).reduce(function (s, r) { return anulado_(r) ? s : Math.max(s - Math.max(pesos_(r.capital), 0), 0); }, pesos_(p.capital));
}

/** Datos con los que se calcula todo: {saldo, tasa, tasas (las de antes), inicio, inicial, movs (en orden), porMes:{mes:{capital, interes}}}. */
function prestamosDatos_(p, cx) {
  var movs = (cx.pagos[p.id] || []).filter(function (r) { return !anulado_(r); }).sort(porFecha_).map(function (r) {
    return { fila: r, fecha: soloFecha_(r.fecha) || '', interes: pesos_(r.interes), capital: pesos_(r.capital) };
  });
  var porMes = {};
  movs.forEach(function (m) {
    var mes = m.fecha.slice(0, 7), o = porMes[mes] || (porMes[mes] = { capital: 0, interes: 0 });
    o.capital += Math.max(m.capital, 0); // el dinero que entra no es un abono
    o.interes += m.interes;
  });
  return {
    saldo: prestamosSaldo_(p, cx), tasa: prestamosTasa_(p.tasa_mensual), tasas: prestamosTasas_(p.tasas_antes), inicio: soloFecha_(p.fecha_inicio) || '',
    inicial: pesos_(p.interes_pendiente), movs: movs, porMes: porMes, factores: {}
  };
}

/** Interés pagado el día en que empieza la cuenta (sin fecha de inicio, todo): lo que se anota como "quedó debiendo" es después de esos pagos. */
function prestamosPagadoEl_(d, inicio) {
  return d.movs.reduce(function (s, m) { return s + (!inicio || m.fecha === inicio ? m.interes : 0); }, 0);
}

/** Interés hasta un día, contra todo lo pagado: {causado (null sin fecha de inicio), pagado, neto (negativo = pagado por adelantado)}. */
function prestamosInteres_(d, hasta) {
  var pagado = d.movs.reduce(function (s, m) { return s + (m.fecha >= d.inicio ? m.interes : 0); }, 0);
  var causado = d.inicio ? Math.round(prestamosCausado_(d, hasta)) : null;
  return { causado: causado, pagado: pagado, neto: d.inicial + (causado || 0) - pagado };
}

/** Lo menos que se ha debido desde un día hasta hoy: un abono con esa fecha no puede ser mayor. */
function prestamosMenorSaldo_(d, fecha) {
  var saldo = d.saldo, menor = saldo;
  d.movs.slice().reverse().forEach(function (m) {
    if (m.fecha <= fecha) return;
    saldo += m.capital;
    menor = Math.min(menor, saldo);
  });
  return Math.max(menor, 0);
}

/** Cuántos USDT se movieron y a qué tasa: lo sabe la caja, porque el pago se guarda en pesos. */
function prestamosEnUsdt_(r, cx) {
  cx.caja = cx.caja || grupos_('movimientos_caja', 'ref_id');
  var movs = (cx.caja[r.id] || []).concat(vacio_(r.gasto_id) ? [] : cx.caja[r.gasto_id] || []);
  return { usdt: redondear_(movs.reduce(function (s, m) { return s + Math.abs(num_(m.monto)); }, 0), 2), tasa: movs.length ? num_(movs[0].tasa) : null };
}

/**
 * Préstamo como lo recibe la app (las llaves están en el contrato, 4.10).
 * De los intereses: pendiente = todo lo causado hasta hoy; vencido = solo lo de los meses que ya se completaron.
 */
function prestamosDetalle_(p, cx) {
  var d = prestamosDatos_(p, cx), interes = prestamosInteres_(d, cx.hoy), neto = interes.neto;
  var completos = d.inicio ? prestamosCompletos_(d.inicio, cx.hoy) : 0;
  var plan = prestamosPlan_(p, d, cx);
  var item = function (m) {
    var cuenta = cx.cuentas[m.fila.cuenta_id], o = {
      id: m.fila.id, fecha: m.fecha, interes: m.interes, capital: m.capital, cuenta_id: m.fila.cuenta_id || '', cuenta: cuenta ? cuenta.nombre : '',
      nota: String(m.fila.nota || ''), usuario: nombreUsuario_(m.fila.usuario)
    };
    return cuenta && monedaCuenta_(cuenta) === 'USDT' ? Object.assign(o, prestamosEnUsdt_(m.fila, cx)) : o;
  };
  var anulados = (cx.pagos[p.id] || []).filter(anulado_).sort(porFecha_).map(function (r) {
    return item({ fila: r, fecha: soloFecha_(r.fecha) || '', interes: pesos_(r.interes), capital: pesos_(r.capital) });
  });
  var acreedor = cx.terceros[p.acreedor_id];
  return {
    id: p.id, nombre: String(p.nombre || ''), acreedor_id: p.acreedor_id || '', acreedor: acreedor ? acreedor.nombre : '',
    capital: pesos_(p.capital), saldo_capital: d.saldo, tasa_mensual: d.tasa, fecha_inicio: d.inicio,
    tasas_antes: d.tasas.filter(function (t) { return t.hasta > d.inicio; }).map(function (t) { return { tasa_mensual: t.tasa, hasta: t.hasta }; }),
    interes_mes: Math.round(d.saldo * d.tasa), interes_causado: interes.causado, interes_pagado: interes.pagado,
    // Sin fecha de inicio solo se conoce lo que ya se debía; si eso ya se pagó, no se sabe cuánto hay pendiente.
    interes_pendiente: d.inicio ? Math.max(neto, 0) : (neto > 0 ? neto : null),
    interes_vencido: d.inicio ? Math.max(prestamosInteres_(d, prestamosCorte_(d.inicio, completos)).neto, 0) : (neto > 0 ? neto : null),
    interes_adelantado: d.inicio ? Math.max(-neto, 0) : 0, interes_inicial: d.inicial - prestamosPagadoEl_(d, d.inicio),
    proximo_corte: d.inicio ? prestamosCorte_(d.inicio, completos + 1) : '',
    capital_pagado: Math.max(pesos_(p.capital) - d.saldo, 0), nota: String(p.nota || ''), activo: prestamosActivo_(p),
    pagos: d.movs.filter(function (m) { return m.capital >= 0; }).map(item).reverse(),
    entradas: d.movs.filter(function (m) { return m.capital < 0; }).map(function (m) {
      var o = item(m);
      o.monto = -o.capital;
      delete o.interes; delete o.capital;
      return o;
    }).reverse(),
    pagos_anulados: anulados.reverse(),
    plan: plan.filas, fin_estimado: plan.fin, saldo_fin_plan: plan.queda, saldo_antes_plan: plan.antes
  };
}

/**
 * Interés causado desde el inicio hasta una fecha. Parte de lo que se debe hoy y deshace los movimientos para saber cuánto se debía al empezar.
 * No redondea: se redondea una sola vez, al final, para que las partes sumen el total.
 */
function prestamosCausado_(d, hasta) {
  var saldo = d.saldo, total = 0, van = 0;
  d.movs.forEach(function (m) { if (m.fecha >= d.inicio) saldo += m.capital; });
  d.movs.forEach(function (m) {
    if (!m.capital || m.fecha < d.inicio || m.fecha > hasta) return;
    var tasa = prestamosTasaHasta_(d, m.fecha);
    total += Math.max(saldo, 0) * (tasa - van);
    saldo -= m.capital;
    van = tasa;
  });
  return total + Math.max(saldo, 0) * (prestamosTasaHasta_(d, hasta) - van);
}

/** Suma de tasa × meses desde el inicio hasta un día, cada tramo con la tasa que regía: por eso una tasa nueva no cambia lo de antes. */
function prestamosTasaHasta_(d, fecha) {
  if (d.factores[fecha] !== undefined) return d.factores[fecha]; // el plan pregunta por las mismas fechas mes tras mes
  var total = 0, van = 0;
  d.tasas.concat({ tasa: d.tasa, hasta: fecha }).forEach(function (t) {
    var meses = prestamosMeses_(d.inicio, t.hasta < fecha ? t.hasta : fecha);
    total += t.tasa * (meses - van);
    van = meses;
  });
  return (d.factores[fecha] = total);
}

/** Lo que se debía al terminar un día. */
function prestamosSaldoEn_(d, fecha) {
  return Math.max(d.movs.reduce(function (s, m) { return s + (m.fecha > fecha ? m.capital : 0); }, d.saldo), 0);
}

/** Las filas del plan no se borran: la que quedó toda en cero ya no hace parte de él. */
function prestamosFueraDelPlan_(r) { return !(pesos_(r.abono_capital_plan) || pesos_(r.interes_plan) || pesos_(r.saldo_plan)); }

/** Filas vigentes del plan, en orden: [{fila, periodo, abono, interes, saldo}]. */
function prestamosFilasPlan_(p, d, cx) {
  var vistos = {}, lista = [];
  (cx.plan[p.id] || []).forEach(function (r) {
    var mes = prestamosPeriodo_(r.periodo);
    if (!mes || vistos[mes] || prestamosFueraDelPlan_(r)) return;
    vistos[mes] = true;
    lista.push({ fila: r, periodo: mes, abono: pesos_(r.abono_capital_plan), interes: pesos_(r.interes_plan), saldo: pesos_(r.saldo_plan) });
  });
  lista.sort(function (a, b) { return a.periodo < b.periodo ? -1 : 1; });
  var viene = null;
  lista.forEach(function (f) {
    if (vacio_(f.fila.saldo_plan)) { // fila escrita a mano solo con el abono
      if (viene === null) viene = prestamosSaldoEn_(d, prestamosFinMes_(prestamosMasMeses_(f.periodo, -1)));
      f.abono = Math.min(f.abono, viene);
      f.saldo = viene - f.abono;
      if (vacio_(f.fila.interes_plan)) f.interes = Math.round(viene * d.tasa);
    } else if (f.abono && Math.abs(f.interes - f.saldo * d.tasa) <= 1 && Math.abs(f.interes - (f.saldo + f.abono) * d.tasa) > 1) {
      // Un plan traído de otra parte puede guardar el saldo con que empieza el mes. Aquí siempre es el que queda después del abono.
      f.saldo = Math.max(f.saldo - f.abono, 0);
    }
    viene = f.saldo;
  });
  return lista;
}

/**
 * Plan contra real: {filas:[{id, periodo, abono_capital, interes, saldo, real_capital, real_interes, real_saldo, estado, otro_mes}], fin, queda, antes}.
 * - Un mes se cumple si se pagó lo planeado de capital y de interés. Lo que sobra de un mes cubre lo que faltó en otros, empezando por el más viejo
 *   (otro_mes = true): el que se atrasa y luego se pone al día no queda atrasado para siempre.
 * - fin: mes en que se termina de pagar con lo que se debe hoy y los abonos que faltan ('' si el plan no alcanza); queda: lo que faltaría.
 */
function prestamosPlan_(p, d, cx) {
  var lista = prestamosFilasPlan_(p, d, cx);
  if (!lista.length) return { filas: [], fin: '', queda: null, antes: null };
  var primero = lista[0].periodo, enPlan = {};
  var exigible = function (mes) { // interés de los meses que ya se habían completado al terminar ese mes
    return d.inicio ? prestamosCausado_(d, prestamosCorte_(d.inicio, prestamosCompletos_(d.inicio, prestamosFinMes_(mes)))) : 0;
  };
  var falta = function (meta, real) { return meta - real > PRESTAMOS_TOLERANCIA ? meta - real : 0; };

  var filas = lista.map(function (f) {
    enPlan[f.periodo] = true;
    var r = d.porMes[f.periodo] || { capital: 0, interes: 0 }, futuro = f.periodo > cx.mes, aMano = pesos_(f.fila.real_pagado);
    var meta = f.interes;
    if (!futuro && d.inicio && prestamosFinMes_(f.periodo) >= d.inicio) { // no se exige más interés del que de verdad se causó
      meta = Math.min(meta, Math.round(exigible(f.periodo) - exigible(prestamosMasMeses_(f.periodo, -1))));
    }
    if (aMano > r.capital && !r.interes) meta = 0; // mes anotado a mano en la hoja: solo se sabe el capital
    return {
      id: f.fila.id, periodo: f.periodo, abono_capital: f.abono, interes: f.interes, saldo: f.saldo,
      real_capital: Math.max(r.capital, aMano), real_interes: r.interes, real_saldo: futuro ? null : prestamosSaldoEn_(d, prestamosFinMes_(f.periodo)),
      estado: 'futuro', otro_mes: false, meta: meta
    };
  });

  // Lo que sobró de cada mes. Del interés se descuenta primero lo que ya se debía cuando empezó el plan
  // (si la cuenta de intereses arrancó después que el plan, esa deuda es justamente la de los meses atrasados: no se descuenta).
  var pasadas = filas.filter(function (f) { return f.periodo <= cx.mes; }), sobraCapital = 0, sobraInteres = 0;
  var atraso = d.inicio.slice(0, 7) > primero ? 0 : d.inicial + exigible(prestamosMasMeses_(primero, -1));
  d.movs.forEach(function (m) {
    var mes = m.fecha.slice(0, 7);
    if (mes < primero && m.fecha >= d.inicio) atraso -= m.interes;
    if (mes >= primero && !enPlan[mes]) { sobraCapital += Math.max(m.capital, 0); sobraInteres += m.interes; }
  });
  pasadas.forEach(function (f) {
    sobraCapital += Math.max(f.real_capital - f.abono_capital, 0);
    sobraInteres += Math.max(f.real_interes - f.meta, 0);
  });
  sobraInteres = Math.max(sobraInteres - Math.max(atraso, 0), 0);

  pasadas.forEach(function (f) {
    var faltaCapital = falta(f.abono_capital, f.real_capital), faltaInteres = falta(f.meta, f.real_interes);
    var pago = f.real_capital > 0 || f.real_interes > 0, esteMes = f.periodo === cx.mes;
    if (!faltaCapital && !faltaInteres) { f.estado = pago || !esteMes ? 'cumplido' : 'futuro'; return; }
    var usaCapital = Math.min(faltaCapital, sobraCapital), usaInteres = Math.min(faltaInteres, sobraInteres);
    sobraCapital -= usaCapital;
    sobraInteres -= usaInteres;
    f.otro_mes = usaCapital + usaInteres > 0;
    if (!falta(faltaCapital, usaCapital) && !falta(faltaInteres, usaInteres)) f.estado = 'cumplido';
    else if (pago || f.otro_mes) f.estado = 'parcial';
    else f.estado = esteMes ? 'futuro' : 'atrasado';
  });

  var queda = d.saldo, fin = '', quedanMeses = false;
  filas.forEach(function (f) {
    delete f.meta;
    if (f.periodo < cx.mes) return;
    quedanMeses = true;
    if (queda <= 0) return;
    queda -= f.periodo === cx.mes ? Math.max(f.abono_capital - f.real_capital, 0) : f.abono_capital;
    if (queda <= 0) { queda = 0; fin = f.periodo; }
  });
  return { filas: filas, fin: fin, queda: quedanMeses ? queda : null, antes: prestamosSaldoEn_(d, prestamosFinMes_(prestamosMasMeses_(primero, -1))) };
}

/** Plan en una línea para la bitácora: {prestamo, abonos: 'dic-2026 $1.000.000, …'}. */
function prestamosPlanCorto_(p, cx) {
  return {
    prestamo: p.nombre,
    abonos: prestamosFilasPlan_(p, prestamosDatos_(p, cx), cx).filter(function (f) { return f.periodo >= cx.mes; })
      .map(function (f) { return prestamosTexto_(f.periodo) + ' ' + formatoPesos_(f.abono); }).join(', ')
  };
}

// ---------- Meses ----------

/** 'yyyy-mm' con lo que haya en la hoja: 2026-12, 2026-12-01, 12/2026, dic-26, Diciembre de 2026. '' si no se entiende. */
function prestamosPeriodo_(v) {
  var s = norm_(celdaATexto_(v)), anio = 0, mes = 0, m;
  if ((m = s.match(/^(\d{4})\D(\d{1,2})(\D|$)/))) { anio = +m[1]; mes = +m[2]; }
  else if ((m = s.match(/^(\d{1,2})\D(\d{4})$/))) { mes = +m[1]; anio = +m[2]; }
  else if ((m = s.match(/^([a-z]{3,})\D*(\d{4}|\d{2})$/))) { mes = PRESTAMOS_MESES.indexOf(m[1].slice(0, 3)) + 1; anio = +m[2] < 100 ? 2000 + +m[2] : +m[2]; }
  if (mes < 1 || mes > 12 || anio < 2000 || anio > 2100) return '';
  return anio + '-' + (mes < 10 ? '0' : '') + mes;
}

/** Fecha o mes como se leen en la app: 20-ago-2026, dic-2026. */
function prestamosTexto_(f) {
  var p = f.split('-');
  return (p[2] ? +p[2] + '-' : '') + PRESTAMOS_MESES[p[1] - 1] + '-' + p[0];
}

function prestamosMasMeses_(periodo, n) {
  var p = periodo.split('-'), t = +p[0] * 12 + +p[1] - 1 + n, m = t % 12 + 1;
  return Math.floor(t / 12) + '-' + (m < 10 ? '0' : '') + m;
}

function prestamosFinMes_(periodo) {
  var p = periodo.split('-');
  return new Date(Date.UTC(+p[0], +p[1], 0)).toISOString().slice(0, 10);
}

/** Día en que se completan n meses de interés: el mismo día del inicio o, si ese mes es más corto, el último. */
function prestamosCorte_(inicio, n) {
  var p = inicio.split('-'), anio = +p[0], mes = +p[1] - 1 + n;
  var ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(+p[2], ultimo))).toISOString().slice(0, 10);
}

/** Meses ya completos entre el inicio y una fecha. */
function prestamosCompletos_(inicio, fecha) {
  if (fecha <= inicio) return 0;
  var a = inicio.split('-'), b = fecha.split('-'), n = (+b[0] - +a[0]) * 12 + +b[1] - +a[1];
  return prestamosCorte_(inicio, n) > fecha ? n - 1 : n;
}

/** Meses de interés entre el inicio y una fecha: los completos + días/30 del que va corriendo (son 30 a lo sumo: al siguiente ya hay otro corte). */
function prestamosMeses_(inicio, fecha) {
  if (fecha <= inicio) return 0;
  var n = prestamosCompletos_(inicio, fecha), corte = prestamosCorte_(inicio, n);
  return n + Math.round((new Date(fecha + 'T00:00:00Z').getTime() - new Date(corte + 'T00:00:00Z').getTime()) / 86400000) / 30;
}
