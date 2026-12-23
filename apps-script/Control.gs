/**
 * JOTA - Control: datos del negocio y logo, reglas que se cambian desde la app, usuarios y copia completa para Excel.
 * Todo es solo del administrador; por eso aquí no se llama a avisarSiAsistente_ (nunca habría a quién avisar).
 *
 * - Las reglas viven en la pestaña parametros. controlGrupos_() es la lista de las que se pueden cambiar, con su nombre en
 *   español, sus límites y la forma de mostrarlas (3 % se guarda 0.03; el "siguiente número" se guarda como "último usado").
 *   Lo que no está en esa lista (conexión con Google, contadores, versión de la hoja…) ni se muestra ni se deja cambiar.
 * - El correo identifica a cada usuario. Nadie se borra: quien ya no debe entrar queda sin acceso.
 */

function accionesControl_() {
  return {
    getParametros: { fn: accionGetParametros_, roles: SOLO_ADMIN },
    guardarParametros: { fn: accionGuardarParametros_, roles: SOLO_ADMIN },
    guardarEmpresa: { fn: accionGuardarEmpresa_, roles: SOLO_ADMIN },
    guardarLogo: { fn: accionGuardarLogo_, roles: SOLO_ADMIN },
    listarUsuarios: { fn: accionListarUsuarios_, roles: SOLO_ADMIN },
    guardarUsuario: { fn: accionGuardarUsuario_, roles: SOLO_ADMIN },
    exportarTodo: { fn: accionExportarTodo_, roles: SOLO_ADMIN }
  };
}

// ---------- Reglas que se cambian desde la app ----------

/**
 * Cada regla: {clave, etiqueta, ayuda, tipo, unidad?, min?, max?, decimales?, defecto,
 *   param? (nombre en la pestaña si es distinto de clave), factor? (lo que se ve = lo guardado × factor),
 *   tabla/columna/prefijo/una (solo la numeración: dónde están los números ya usados y cómo se llama cada uno)}
 */
function controlGrupos_() {
  return [
    { id: 'credito', nombre: 'Ventas a crédito', reglas: [
      { clave: 'plazo_credito', etiqueta: 'Plazo para pagar', tipo: 'numero', unidad: 'días', min: 1, max: 365, defecto: 15,
        ayuda: 'Días que se dan en una venta a crédito cuando el cliente no tiene un plazo propio.' },
      { clave: 'cupo_asistente', etiqueta: 'El asistente puede vender por encima del cupo', tipo: 'si_no', defecto: true,
        ayuda: 'Cuando con una venta a crédito el cliente pasa de su cupo. Sí: la app le pregunta y a usted le llega el aviso. No: no puede; usted sí.' },
      { clave: 'semaforo_credito_amarillo', etiqueta: 'Factura en amarillo desde', tipo: 'numero', unidad: 'días', min: 1, max: 364, defecto: 15,
        ayuda: 'Días desde la fecha de la factura. Amarillo: toca empezar a cobrar.' },
      { clave: 'semaforo_credito_rojo', etiqueta: 'Factura en rojo desde', tipo: 'numero', unidad: 'días', min: 2, max: 365, defecto: 30,
        ayuda: 'Días desde la fecha de la factura. Rojo: está muy demorada.' }
    ] },
    { id: 'consignacion', nombre: 'Equipos en consignación', reglas: [
      { clave: 'semaforo_consig_amarillo', etiqueta: 'Consignación en amarillo desde', tipo: 'numero', unidad: 'días', min: 1, max: 364, defecto: 1,
        ayuda: 'Días desde que se entregó el equipo.' },
      { clave: 'semaforo_consig_rojo', etiqueta: 'Consignación en rojo desde', tipo: 'numero', unidad: 'días', min: 2, max: 365, defecto: 2,
        ayuda: 'Días desde que se entregó el equipo. Rojo: hay que cobrarlo o recogerlo.' }
    ] },
    { id: 'precios', nombre: 'Precios sugeridos', reglas: [
      { clave: 'redondeo_precio', etiqueta: 'Redondear los precios a', tipo: 'lista', defecto: 10000, opciones: [1000, 5000, 10000, 20000, 50000, 100000, 1],
        ayuda: 'Siempre hacia arriba. El precio que usted escribe a mano no se toca.' }
    ] },
    { id: 'costos', nombre: 'Costo del dinero y bancos', reglas: [
      { clave: 'interes_mensual', etiqueta: 'Interés mensual del capital', tipo: 'porcentaje', unidad: '% al mes', min: 0, max: 20, decimales: 2, factor: 100, defecto: 0.03,
        ayuda: 'Con esto se calcula cuánto le cuesta tener un equipo quieto.' },
      { clave: 'gmf_4x1000', etiqueta: '4x1000', tipo: 'numero', unidad: 'por cada $1.000', min: 0, max: 10, decimales: 2, factor: 1000, defecto: 0.004,
        ayuda: 'Lo que cobra el banco por el dinero que sale. Solo se aplica en las cuentas marcadas en Finanzas › Medios de pago.' }
    ] },
    { id: 'numeracion', nombre: 'Numeración', reglas: [
      { clave: 'siguiente_factura', param: 'consecutivo_venta', etiqueta: 'Siguiente número de factura', tipo: 'numero', max: 999999, defecto: 0,
        tabla: 'ventas', columna: 'numero', prefijo: '', una: 'factura',
        ayuda: 'Solo puede subir: un número usado no se repite y los que se salten quedan sin usar.' },
      { clave: 'siguiente_consignacion', param: 'consecutivo_consignacion', etiqueta: 'Siguiente número de consignación', tipo: 'numero', max: 999999, defecto: 0,
        tabla: 'consignaciones', columna: 'lote', prefijo: 'C-', una: 'entrega en consignación',
        ayuda: 'En los documentos sale con la letra C (C-0001). También solo puede subir.' }
    ] },
    { id: 'avisos', nombre: 'Avisos por correo', reglas: [
      { clave: 'correo_avisos', etiqueta: 'Enviar por correo lo que haga el asistente', tipo: 'si_no', defecto: true,
        ayuda: 'Un solo correo cada 15 minutos, si hubo movimientos. Los avisos de la campana llegan siempre.' },
      { clave: 'email_admin', etiqueta: 'Correo que recibe los avisos', tipo: 'texto', formato: 'correo', max: 120, defecto: '',
        ayuda: 'Además les llegan a todos los administradores con acceso.' }
    ] },
    { id: 'tasa', nombre: 'Tasa automática del USDT', reglas: [
      { clave: 'tasa_monto_referencia', etiqueta: 'Monto de referencia en Binance', tipo: 'dinero', min: 100000, max: 200000000, defecto: 5000000,
        ayuda: 'La tasa sale de los anuncios que aceptan una compra de este valor. Ponga uno parecido a lo que usted compra.' }
    ] },
    { id: 'saldos', nombre: 'Saldos iniciales', reglas: [
      { clave: 'fecha_saldos_iniciales', etiqueta: 'Fecha de los saldos iniciales', tipo: 'fecha', defecto: '',
        ayuda: 'El resumen cuenta desde este día. Es mejor cambiarla en Finanzas › Medios de pago: allí se escriben los saldos de ese mismo día.' }
    ] }
  ];
}

function controlReglas_() {
  return controlGrupos_().reduce(function (l, g) { return l.concat(g.reglas); }, []);
}

/** Lo guardado en la hoja y, solo si alguien la pide, la numeración (obliga a leer ventas o consignaciones). */
function controlEstado_() {
  var p = parametros_(), numeracion = {};
  return {
    p: p,
    numeracion: function (r) { return numeracion[r.clave] || (numeracion[r.clave] = controlNumeracion_(r, p)); }
  };
}

/** Siguiente número libre, con la misma cuenta de siguienteNumeroVenta_: salta los que ya existan (0501 y 501 son el mismo). */
function controlNumeracion_(r, p) {
  var usados = {};
  filas_(r.tabla).forEach(function (f) { usados[String(f[r.columna]).trim().toUpperCase()] = true; });
  function ocupado(n) { return !!(usados[r.prefijo + numeroConCeros_(n)] || usados[r.prefijo + n]); }
  function libre(n) { while (ocupado(n)) n++; return n; }
  return { siguiente: libre(Math.max(Math.floor(num_(p[r.param])), 0) + 1), ocupado: ocupado, libre: libre };
}

/** Valor de una regla tal como se muestra en la app. */
function controlValor_(r, est) {
  if (r.tabla) return est.numeracion(r).siguiente;
  var v = est.p[r.param || r.clave];
  if (r.tipo === 'si_no') return vacio_(v) ? r.defecto : bool_(v);
  if (r.tipo === 'fecha') return soloFecha_(v) || '';
  if (r.tipo === 'texto') return vacio_(v) ? r.defecto : String(v).trim();
  var n = vacio_(v) ? r.defecto : num_(v);
  if (r.tipo === 'lista') return n > 0 ? n : 1; // 0 y 1 son lo mismo: sin redondear
  return redondear_(n * (r.factor || 1), r.decimales || 0);
}

/** El camino contrario: de lo que se ve a lo que se guarda. */
function controlGuardado_(r, v) {
  if (r.tabla) return v - 1; // la hoja guarda el último usado
  return r.factor ? redondear_(v / r.factor, 6) : v;
}

/** "15 días", "$5.000.000", "0013": para los mensajes y la bitácora. */
function controlTexto_(r, v) {
  if (r.tipo === 'si_no') return v ? 'Sí' : 'No';
  if (r.tabla) return r.prefijo + numeroConCeros_(v);
  if (r.tipo === 'dinero') return formatoPesos_(v);
  if (r.tipo === 'lista') return v === 1 ? 'Sin redondear' : formatoPesos_(v);
  if (r.tipo === 'fecha') return v ? controlFechaTxt_(v) : 'sin fecha';
  if (r.tipo === 'texto') return v || '(vacío)';
  return String(v).replace('.', ',') + ' ' + (r.unidad === 'días' && v === 1 ? 'día' : r.unidad);
}

/** '2026-12-01' → '1-dic-2026', igual que en la app. */
function controlFechaTxt_(f) {
  var p = String(f).split('-');
  return Number(p[2]) + '-' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(p[1]) - 1] + '-' + p[0];
}

function controlOpciones_(r, actual) {
  // guardarMargenes también cambia el redondeo: si dejó un valor que no está en la lista, se agrega para no perderlo
  var l = r.opciones.indexOf(actual) === -1 ? r.opciones.concat(actual) : r.opciones.slice();
  l.sort(function (a, b) { return (a === 1) - (b === 1) || a - b; }); // de menor a mayor, y "Sin redondear" al final
  return l.map(function (v) { return { id: v, texto: controlTexto_(r, v) }; });
}

function controlItem_(r, est) {
  var v = controlValor_(r, est);
  var i = { clave: r.clave, etiqueta: r.etiqueta, ayuda: r.ayuda, tipo: r.tipo, valor: v };
  ['unidad', 'min', 'max', 'decimales', 'formato'].forEach(function (k) { if (r[k] !== undefined) i[k] = r[k]; });
  if (r.opciones) i.opciones = controlOpciones_(r, v);
  if (r.tabla) { i.min = v; i.muestra = controlTexto_(r, v); i.prefijo = r.prefijo; }
  return i;
}

function controlParametros_() {
  var est = controlEstado_();
  return { grupos: controlGrupos_().map(function (g) {
    return { id: g.id, nombre: g.nombre, items: g.reglas.map(function (r) { return controlItem_(r, est); }) };
  }) };
}

/** getParametros → {grupos:[{id, nombre, items:[{clave, etiqueta, ayuda, tipo, valor, unidad?, opciones?, min?, max?}]}]} */
function accionGetParametros_() { return controlParametros_(); }

/** Número que llega de la app, o NaN si no lo es (num_ convierte "abc" en 0 y aquí hay que avisar). */
function controlNumero_(v, decimales) {
  if (typeof v === 'number') return v;
  var s = String(v).replace(/[$%\s]/g, '');
  if (!/^-?[\d.,]*\d$/.test(s)) return NaN;
  return decimales ? Number(s.replace(',', '.')) : num_(s);
}

/** Revisa el dato de una regla y lo devuelve como se muestra. `actual` = el valor de hoy. */
function controlDato_(r, v, actual) {
  if (r.tipo === 'si_no') {
    if (!/^(true|false|verdadero|falso|si|no|1|0)$/.test(norm_(v))) throw err_('VALIDATION', 'Elija sí o no en "' + r.etiqueta + '".');
    return bool_(v);
  }
  if (r.tipo === 'fecha') return fechaDato_(v, 'de los saldos iniciales', { vacia: true });
  if (r.tipo === 'texto') return vacio_(v) ? '' : controlCorreo_(v);
  if (vacio_(v)) throw err_('VALIDATION', 'Escriba "' + r.etiqueta + '".');
  var n = controlNumero_(v, r.decimales);
  if (!isFinite(n)) throw err_('VALIDATION', '"' + r.etiqueta + '" debe ser un número.');
  if (r.tipo === 'lista') {
    if (n !== actual && r.opciones.indexOf(n) === -1) throw err_('VALIDATION', 'Elija una de las opciones de "' + r.etiqueta + '".');
    return n;
  }
  if (redondear_(n, r.decimales || 0) !== n) {
    throw err_('VALIDATION', '"' + r.etiqueta + '" debe ser un número ' + (r.decimales ? 'con máximo ' + r.decimales + ' decimales.' : 'entero.'));
  }
  if (r.tabla) {
    if (n < actual) throw err_('VALIDATION', 'La próxima ' + r.una + ' es la ' + controlTexto_(r, actual) + '. Ese número solo puede subir.');
    if (n > r.max) throw err_('VALIDATION', 'El siguiente número de ' + r.una + ' no puede pasar de ' + r.max + '.');
    return n;
  }
  if (n < r.min || n > r.max) {
    throw err_('VALIDATION', '"' + r.etiqueta + '" debe estar entre ' + (r.tipo === 'dinero' ? formatoPesos_(r.min) : r.min) + ' y ' + controlTexto_(r, r.max) + '.');
  }
  return n;
}

/**
 * guardarParametros {valores:{clave: valor}, confirmar_numeracion?, confirmar_fecha_saldos?}
 * → lo de getParametros + cambios:[{etiqueta, antes, ahora}] (en texto). Todo o nada: si un dato está mal no se guarda ninguno.
 */
function accionGuardarParametros_(data, usuario) {
  var valores = data && data.valores;
  if (!valores || typeof valores !== 'object' || Array.isArray(valores) || !Object.keys(valores).length) throw err_('VALIDATION', 'No hay cambios para guardar.');
  return conLock_(function () {
    var est = controlEstado_(), reglas = {}, quedan = {}, cambios = [];
    controlReglas_().forEach(function (r) { reglas[r.clave] = r; });
    Object.keys(valores).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(reglas, k)) throw err_('VALIDATION', 'Hay un dato que no se puede cambiar desde la app (' + textoDato_(k, 40) + '). Vuelva a abrir la pantalla e intente de nuevo.');
      var r = reglas[k], antes = controlValor_(r, est);
      quedan[k] = controlDato_(r, valores[k], antes);
      if (quedan[k] !== antes) cambios.push({ regla: r, antes: antes, ahora: quedan[k] });
    });
    controlRevisarSemaforos_(reglas, quedan, est);
    controlRevisarCorreoAvisos_(quedan.email_admin, usuario);
    controlConfirmarCambios_(cambios, est, data);
    if (cambios.length) {
      var a = {}, d = {};
      cambios.forEach(function (c) {
        fijarParametro_(c.regla.param || c.regla.clave, controlGuardado_(c.regla, c.ahora), c.regla.etiqueta);
        a[c.regla.etiqueta] = controlTexto_(c.regla, c.antes);
        d[c.regla.etiqueta] = controlTexto_(c.regla, c.ahora);
      });
      registrarBitacora_(usuario.email, 'guardarParametros', 'parametros', 'Parámetros', a, d);
    }
    var res = controlParametros_();
    res.cambios = cambios.map(function (c) { return { etiqueta: c.regla.etiqueta, antes: controlTexto_(c.regla, c.antes), ahora: controlTexto_(c.regla, c.ahora) }; });
    return res;
  });
}

/** El amarillo siempre va antes que el rojo. Se revisa con lo que queda guardado, aunque solo haya llegado uno de los dos. */
function controlRevisarSemaforos_(reglas, quedan, est) {
  [['semaforo_credito_amarillo', 'semaforo_credito_rojo', 'las facturas'], ['semaforo_consig_amarillo', 'semaforo_consig_rojo', 'la consignación']].forEach(function (s) {
    if (quedan[s[0]] === undefined && quedan[s[1]] === undefined) return;
    var v = [s[0], s[1]].map(function (k) { return quedan[k] === undefined ? controlValor_(reglas[k], est) : quedan[k]; });
    if (v[0] >= v[1]) throw err_('VALIDATION', 'En ' + s[2] + ', el amarillo (' + controlTexto_(reglas[s[0]], v[0]) + ') debe empezar antes que el rojo (' + controlTexto_(reglas[s[1]], v[1]) + ').');
  });
}

/** Los avisos cuentan lo que pasa en el negocio: no se le pueden mandar al asistente ni a quien ya no tiene acceso. Un correo que no esté en la lista de usuarios sí sirve. */
function controlRevisarCorreoAvisos_(correo, usuario) {
  if (!correo) return;
  var u = controlUsuarios_(usuario).filter(function (x) { return x.email === correo; })[0];
  if (u && !controlEsAdmin_(u)) throw err_('VALIDATION', 'El correo ' + correo + ' es de ' + (u.activo ? 'un asistente' : 'una persona sin acceso a la app') + '. Escriba el de un administrador.');
}

/** Cambios que no se pueden deshacer o que mueven el resumen: se explican y se pide confirmación. */
function controlConfirmarCambios_(cambios, est, data) {
  var textos = [];
  cambios.forEach(function (c) {
    var r = c.regla;
    if (!r.tabla) return;
    var num = est.numeracion(r);
    if (num.ocupado(c.ahora)) {
      throw err_('CONFLICT', 'La ' + r.una + ' ' + controlTexto_(r, c.ahora) + ' ya existe. El siguiente número libre es el ' + controlTexto_(r, num.libre(c.ahora)) + '.');
    }
    var desde = controlTexto_(r, c.antes), hasta = controlTexto_(r, c.ahora - 1);
    textos.push('La próxima ' + r.una + ' será la ' + controlTexto_(r, c.ahora) + '. ' +
      (desde === hasta ? 'El número ' + desde + ' queda sin usar.' : 'Los números del ' + desde + ' al ' + hasta + ' quedan sin usar.'));
  });
  if (textos.length && !bool_(data.confirmar_numeracion)) pedirConfirmacion_('confirmar_numeracion', textos.join('\n') + '\nDespués no se puede volver atrás. ¿Cambiarlo?');
  cambios.forEach(function (c) {
    if (c.regla.clave !== 'fecha_saldos_iniciales' || bool_(data.confirmar_fecha_saldos)) return;
    pedirConfirmacion_('confirmar_fecha_saldos', (c.ahora ? 'El resumen empezará a contar desde el ' + controlFechaTxt_(c.ahora) + '.' : 'El resumen contará todo lo que haya, sin fecha de inicio.') +
      '\nAquí solo cambia la fecha: los saldos de sus cuentas siguen como están y se ponen en Finanzas › Medios de pago. ¿Cambiarla?');
  });
}

// ---------- Datos del negocio y logo ----------

/** [llave de la app, parámetro, nombre visible, largo máximo] */
var CONTROL_EMPRESA = [
  ['nombre', 'empresa_nombre', 'Nombre del negocio', 80], ['documento', 'empresa_documento', 'NIT o cédula', 40],
  ['direccion', 'empresa_direccion', 'Dirección', 120], ['ciudad', 'empresa_ciudad', 'Ciudad', 60],
  ['telefono', 'empresa_telefono', 'Teléfono', 60], ['correo', 'empresa_correo', 'Correo', 120],
  ['condiciones', 'remision_condiciones', 'Garantía y condiciones', 2000]
];

/** Un logo más pesado no cabe en una celda de Google Sheets (50.000 caracteres), que es donde se guarda. */
var CONTROL_LOGO_MAX = 45000;

/** Correo en minúsculas, o un mensaje que dice cómo debe ser. */
function controlCorreo_(v) {
  var s = String(v).trim().toLowerCase();
  if (s.length > 120 || !/^[^\s@<>()"',;:]+@[^\s@.<>()"',;:]+(\.[^\s@.<>()"',;:]+)+$/.test(s)) {
    throw err_('VALIDATION', 'Revise el correo "' + s.slice(0, 60) + '": debe ser como nombre@gmail.com.');
  }
  return s;
}

/** Texto de varios renglones: conserva los saltos de línea (textoDato_ los quita). */
function controlTextoLargo_(v) {
  return vacio_(v) ? '' : String(v).replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** guardarEmpresa {nombre, documento, direccion, ciudad, telefono, correo, condiciones} → getEmpresa. Lo que no llegue queda igual. */
function accionGuardarEmpresa_(data, usuario) {
  data = data || {};
  var nuevos = {};
  CONTROL_EMPRESA.forEach(function (c) {
    if (data[c[0]] === undefined || data[c[0]] === null) return;
    var s = c[0] === 'condiciones' ? controlTextoLargo_(data[c[0]]) : textoDato_(data[c[0]], 5000);
    // no se recorta en silencio: el dueño debe saber que su texto no cabe
    if (s.length > c[3]) throw err_('VALIDATION', '"' + c[2] + '" es muy largo: tiene ' + s.length + ' letras y caben ' + c[3] + '.');
    nuevos[c[0]] = s;
  });
  if (nuevos.nombre === '') throw err_('VALIDATION', 'Escriba el nombre del negocio: es lo que encabeza los documentos.');
  if (nuevos.correo) nuevos.correo = controlCorreo_(nuevos.correo);
  if (nuevos.telefono && nuevos.telefono.replace(/\D/g, '').length < 7) throw err_('VALIDATION', 'Revise el teléfono: debe tener al menos 7 números.');
  if (nuevos.documento && nuevos.documento.replace(/\D/g, '').length < 5) throw err_('VALIDATION', 'Revise el NIT o la cédula: faltan números.');
  return conLock_(function () {
    var p = parametros_(), antes = {}, despues = {};
    CONTROL_EMPRESA.forEach(function (c) {
      var actual = vacio_(p[c[1]]) ? '' : String(p[c[1]]).trim();
      if (nuevos[c[0]] === undefined || nuevos[c[0]] === actual) return;
      fijarParametro_(c[1], nuevos[c[0]], c[2]);
      antes[c[2]] = actual;
      despues[c[2]] = nuevos[c[0]];
    });
    if (Object.keys(despues).length) registrarBitacora_(usuario.email, 'guardarEmpresa', 'parametros', 'Mi negocio', antes, despues);
    return accionGetEmpresa_();
  });
}

/** guardarLogo {logo: 'data:image/png|jpeg|webp;base64,…' (máx. 45.000 caracteres) o '' para quitarlo} → {ok} */
function accionGuardarLogo_(data, usuario) {
  if (!data || data.logo === undefined || data.logo === null) throw err_('VALIDATION', 'Elija la imagen del logo.');
  var logo = String(data.logo).trim();
  if (logo.length > CONTROL_LOGO_MAX) throw err_('VALIDATION', 'La imagen del logo pesa demasiado. Use una más pequeña o más sencilla.');
  // Solo fotos (no SVG): un SVG puede traer instrucciones adentro y este dato se pega en todos los documentos. La app lo convierte antes.
  if (logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/]+={0,2}$/.test(logo)) throw err_('VALIDATION', 'El logo debe ser una imagen PNG, JPG o WEBP. Elija otra.');
  return conLock_(function () {
    var actual = parametroTexto_('empresa_logo');
    if (actual === logo) return { ok: true };
    fijarParametro_('empresa_logo', logo, 'Logo (se carga desde Control › Mi negocio)');
    registrarBitacora_(usuario.email, 'guardarLogo', 'parametros', 'Mi negocio', { Logo: controlLogoTxt_(actual) }, { Logo: controlLogoTxt_(logo) });
    return { ok: true };
  });
}

/** La imagen no va a la bitácora: basta con saber que había y qué tan grande era. */
function controlLogoTxt_(logo) { return logo ? 'imagen de ' + Math.max(Math.round(logo.length * 3 / 4 / 1024), 1) + ' KB' : 'sin logo'; }

// ---------- Usuarios ----------

var CONTROL_ROLES = { admin: 'Administrador', asistente: 'Asistente' };
function controlRolValido_(rol) { return rol === 'admin' || rol === 'asistente'; }

function controlCorreoDe_(fila) { return String(fila.email).trim().toLowerCase(); }

/** rol '' = el que está escrito en la hoja no sirve y esa persona no puede entrar (usuarioActivo_ la rechaza). */
function controlUsuario_(fila, usuario) {
  var rol = norm_(fila.rol), email = controlCorreoDe_(fila);
  return { email: email, nombre: vacio_(fila.nombre) ? email : String(fila.nombre).trim(), rol: controlRolValido_(rol) ? rol : '', activo: bool_(fila.activo), yo: email === usuario.email };
}

function controlEsAdmin_(u) { return u.activo && u.rol === 'admin'; }
/** Para la bitácora, en palabras: "Rol: Asistente → Administrador". */
function controlUsuarioTxt_(u) { return { Nombre: u.nombre, Rol: CONTROL_ROLES[u.rol] || 'sin rol', Acceso: u.activo ? 'Sí' : 'No' }; }

/** Un usuario por correo. Si en la hoja quedó repetido, manda la fila activa, que es la que deja entrar. */
function controlUsuarios_(usuario) {
  var porCorreo = {}, orden = [];
  filas_('usuarios').forEach(function (f) {
    var u = controlUsuario_(f, usuario);
    if (!u.email) return;
    if (!porCorreo[u.email]) { porCorreo[u.email] = u; orden.push(u.email); } else if (u.activo && !porCorreo[u.email].activo) porCorreo[u.email] = u;
  });
  return orden.map(function (e) { return porCorreo[e]; });
}

/** listarUsuarios → [{email, nombre, rol, activo, yo}]: primero los que tienen acceso y, entre ellos, los administradores. */
function accionListarUsuarios_(data, usuario) {
  function peso(u) { return (u.activo ? 0 : 2) + (u.rol === 'admin' ? 0 : 1); }
  return controlUsuarios_(usuario).sort(function (a, b) { return peso(a) - peso(b) || norm_(a.nombre).localeCompare(norm_(b.nombre)); });
}

/**
 * guardarUsuario {email, nombre, rol, activo, nuevo?, confirmar_nombre?, confirmar_avisos?} → usuario. Crea o cambia según el correo;
 * con nuevo:true avisa si ya estaba. Nadie se quita a sí mismo el acceso ni el rol, y siempre queda un administrador con acceso.
 * El cambio vale desde la siguiente petición de esa persona: sesion_ revisa la pestaña usuarios cada vez.
 */
function accionGuardarUsuario_(data, usuario) {
  data = data || {};
  if (vacio_(data.email)) throw err_('VALIDATION', 'Escriba el correo de Google de la persona.');
  var email = controlCorreo_(data.email);
  return conLock_(function () {
    var todos = controlUsuarios_(usuario);
    var antes = todos.filter(function (u) { return u.email === email; })[0] || null;
    if (antes && bool_(data.nuevo)) {
      throw err_('CONFLICT', 'Ese correo ya está en la lista: ' + antes.nombre + (antes.activo ? '.' : ', sin acceso. Búsquelo en la lista y toque Dar acceso.'));
    }
    var u = {
      email: email,
      nombre: data.nombre === undefined && antes ? antes.nombre : textoDato_(data.nombre, 60),
      rol: data.rol === undefined && antes ? antes.rol : norm_(data.rol),
      activo: data.activo === undefined ? (antes ? antes.activo : true) : bool_(data.activo),
      yo: email === usuario.email
    };
    if (!u.nombre) throw err_('VALIDATION', 'Escriba el nombre de la persona.');
    // A quien tiene el rol mal escrito en la hoja se le puede quitar el acceso sin tener que elegirle uno.
    if (!controlRolValido_(u.rol) && (u.activo || !antes || u.rol !== antes.rol)) throw err_('VALIDATION', 'Elija el rol: administrador o asistente.');
    if (u.yo && !u.activo) throw err_('CONFLICT', 'No puede quitarse el acceso a usted mismo. Pídaselo a otro administrador.');
    if (u.yo && u.rol !== 'admin') throw err_('CONFLICT', 'No puede quitarse el rol de administrador a usted mismo. Pídaselo a otro administrador.');
    // También protege si dos administradores se quitan el acceso el uno al otro al mismo tiempo.
    if (!controlEsAdmin_(u) && !todos.some(function (x) { return x.email !== email && controlEsAdmin_(x); })) {
      throw err_('CONFLICT', 'Debe quedar al menos un administrador con acceso.');
    }
    var igual = antes && antes.nombre === u.nombre && antes.rol === u.rol && antes.activo === u.activo;
    if (igual) return u;
    controlRevisarNombre_(u, antes, todos, data);
    if (!controlEsAdmin_(u)) controlMoverAvisos_(u, usuario, data);
    var cambios = { nombre: u.nombre, activo: u.activo };
    if (u.rol) cambios.rol = u.rol;
    if (!antes) insertar_('usuarios', Object.assign({ email: email }, cambios));
    else filas_('usuarios').forEach(function (f) { if (controlCorreoDe_(f) === email) actualizar_('usuarios', f, cambios); }); // todas: con una activa bastaría para entrar
    registrarBitacora_(usuario.email, 'guardarUsuario', 'usuarios', email, antes ? controlUsuarioTxt_(antes) : null, controlUsuarioTxt_(u));
    return u;
  });
}

/** En los movimientos, los avisos y la bitácora cada quien sale con su nombre: dos iguales no se distinguen. */
function controlRevisarNombre_(u, antes, todos, data) {
  if ((antes && antes.nombre === u.nombre) || bool_(data.confirmar_nombre)) return;
  var otro = todos.filter(function (x) { return x.email !== u.email && norm_(x.nombre) === norm_(u.nombre); })[0];
  if (otro) pedirConfirmacion_('confirmar_nombre', 'Ya hay otra persona que se llama ' + otro.nombre + ' (' + otro.email + '). En los movimientos y los avisos no se va a saber quién fue.\n¿Guardarlo así?');
}

/** El correo de avisos (email_admin) los recibe aunque esa persona no sea administradora ni tenga acceso: en ese caso pasan a quien hace el cambio. */
function controlMoverAvisos_(u, usuario, data) {
  if (parametroTexto_('email_admin').toLowerCase() !== u.email) return;
  if (!bool_(data.confirmar_avisos)) {
    pedirConfirmacion_('confirmar_avisos', u.nombre + ' también recibe por correo los avisos del negocio.\nSi sigue, esos avisos llegarán a ' + usuario.email + '. ¿Continuar?');
  }
  fijarParametro_('email_admin', usuario.email);
  registrarBitacora_(usuario.email, 'guardarParametros', 'parametros', 'Parámetros', { 'Correo que recibe los avisos': u.email }, { 'Correo que recibe los avisos': usuario.email });
}

// ---------- Copia completa para Excel ----------

/** Excel no abre una celda de más de 32.767 letras. */
var CONTROL_CELDA_MAX = 32000;

/** [pestaña, nombre de la hoja en el Excel], en orden de lectura. Una pestaña nueva que falte aquí sale al final con su propio nombre. */
var CONTROL_HOJAS = [
  ['equipos', 'Equipos'], ['productos', 'Productos'], ['bodegas', 'Bodegas'], ['movimientos_inventario', 'Movimientos de inventario'], ['reparaciones', 'Reparaciones'], ['conteos', 'Conteos de bodega'],
  ['terceros', 'Clientes y proveedores'], ['ventas', 'Facturas'], ['venta_lineas', 'Equipos por factura'], ['abonos', 'Abonos'], ['aplicacion_abonos', 'Abonos por factura'], ['devoluciones', 'Devoluciones a clientes'], ['cobros', 'Cobros'],
  ['consignaciones', 'Consignaciones'], ['margenes_hist', 'Historial de márgenes'], ['pedidos', 'Pedidos'], ['pedido_lineas', 'Equipos por pedido'],
  ['cuentas_por_pagar', 'Por pagar'], ['pagos_proveedor', 'Pagos a proveedores'], ['cuentas', 'Medios de pago'], ['movimientos_caja', 'Bancos y caja'],
  ['conciliaciones', 'Conciliaciones'], ['compras_usdt', 'Compra y venta de USDT'], ['gastos', 'Gastos'], ['categorias_gasto', 'Categorías de gasto'],
  ['prestamos', 'Préstamos'], ['pagos_prestamo', 'Pagos de préstamos'], ['plan_capital', 'Plan de capital'], ['tasas_dia', 'Tasas'],
  ['usuarios', 'Usuarios'], ['parametros', 'Parámetros'], ['notificaciones', 'Avisos'], ['bitacora', 'Bitácora']
];
/** pestaña → nombre de su hoja. "bancos" y "traslado" es como quedan anotados los movimientos que nacen en la misma caja. */
var CONTROL_NOMBRE_HOJA = CONTROL_HOJAS.reduce(function (m, h) { m[h[0]] = h[1]; return m; }, { bancos: 'Bancos y caja', traslado: 'Bancos y caja' });
/** Memoria interna de la carga del Excel: repite en código lo que ya sale en las otras hojas. */
var CONTROL_NO_SALEN = ['cargas'];

/** Nombre legible de cada columna. 'pestaña.columna' manda sobre 'columna'. */
var CONTROL_COLUMNAS = {
  id: 'Código', fecha: 'Fecha', nombre: 'Nombre', tipo: 'Tipo', estado: 'Estado', nota: 'Nota', usuario: 'Usuario', creado: 'Creado', moneda: 'Moneda', origen: 'Origen',
  activo: 'Activo', activa: 'Activa', anulado: 'Anulado', anulada: 'Anulada', numero: 'Número', valor: 'Valor', monto: 'Valor', tasa: 'Tasa', ref_tipo: 'Viene de', ref_id: 'Viene de (código)',
  origen_migracion: 'Origen en la carga inicial', nota_carga: 'Nota original del Excel', email: 'Correo', rol: 'Rol', tasa_usdt_hoy: 'Tasa USDT', trm: 'TRM', fuente: 'Fuente',
  nivel_precio: 'Nivel de precio', telefono_whatsapp: 'WhatsApp', ciudad: 'Ciudad', plazo_dias: 'Plazo (días)', cupo_cop: 'Cupo de crédito', como: 'Cómo', promesa_fecha: 'Prometió pagar el', promesa_cop: 'Cuánto prometió', ultimo_abono_id: 'Último abono antes de prometer (código)', documento: 'NIT o cédula', direccion: 'Dirección', correo: 'Correo',
  margen_tipo: 'Margen en', margen_valor: 'Margen', anterior_tipo: 'Antes en', anterior_valor: 'Antes', 'margenes_hist.tipo': 'Margen en', 'margenes_hist.valor': 'Margen',
  categoria: 'Categoría', modelo: 'Modelo', capacidad: 'Capacidad', color: 'Color', sku_texto: 'Descripción', precio_base_A: 'Precio base A', precio_base_B: 'Precio base B', precio_base_C: 'Precio base C',
  precio_minimo: 'Precio mínimo', precio_lista: 'Precio de lista', total_usdt: 'Total en su moneda', tasa_pagada: 'Tasa pagada', flete_total_cop: 'Flete (pesos)', otros_costos: 'Otros costos (pesos)',
  cantidad: 'Cantidad', valor_unit_usdt: 'Valor unitario', recibidos: 'Recibidos', imei: 'IMEI', serie: 'Serial', procedencia: 'Procedencia', bateria_pct: 'Batería %', fecha_ingreso: 'Fecha de ingreso', fecha_estimada: 'Llega (estimado)',
  costo_usdt: 'Costo en USDT', costo_cop: 'Costo de compra (pesos)', flete_asignado: 'Flete', reparaciones_cop: 'Reparaciones', costo_total: 'Costo total', costo_estimado: 'Costo estimado', imei2: 'IMEI 2', eid: 'EID', upc: 'UPC',
  descripcion: 'Descripción', valor_cop: 'Valor (pesos)', vence: 'Vence', total_cop: 'Total', utilidad: 'Ganancia', saldo: 'Saldo', observacion: 'Observación', soporte_enviado: 'Soporte enviado', soporte_fecha: 'Fecha del soporte',
  soporte_usuario: 'Soporte enviado por', anulada_fecha: 'Fecha de anulación', anulada_motivo: 'Motivo de anulación', anulado_motivo: 'Motivo de anulación', precio_cop: 'Precio', precio_sugerido: 'Precio sugerido', nivel_usado: 'Nivel usado',
  bajo_minimo: 'Bajo el mínimo', costo: 'Costo', devuelta: 'Devuelto', devuelta_motivo: 'Motivo de la devolución', fecha_entrega: 'Fecha de entrega', precio_pactado: 'Precio pactado', fecha_cierre: 'Fecha de cierre',
  abonado_migrado: 'Abonado antes de la app', lote: 'Número de entrega', monto_moneda: 'Valor en su moneda', tasa_dia: 'Tasa del día', monto_cop: 'Valor (pesos)', diferencial_cop: 'Diferencia por la tasa (pesos)',
  utilidad_realizada: 'Ganancia realizada', fija: 'Fijo en esta factura', saldo_inicial: 'Saldo inicial', gmf: 'Cobra 4x1000', fecha_saldo: 'Fecha del saldo inicial', tasa_inicial: 'Tasa del saldo inicial',
  conciliado: 'Conciliado', saldo_banco: 'Saldo en el banco', saldo_sistema: 'Saldo en la app', diferencia: 'Diferencia', movimientos: 'Movimientos', usdt: 'USDT', cop: 'Pesos', proveedor_p2p: 'Con quién',
  concepto: 'Concepto', tasa_registro: 'Tasa del día que se registró', clase: 'Clase', subcategoria: 'Categoría escrita', 'gastos.valor': 'Valor (pesos)', capital: 'Capital', tasa_mensual: 'Tasa mensual', fecha_inicio: 'Fecha de inicio',
  saldo_capital: 'Saldo de capital', interes_pendiente: 'Interés pendiente', interes: 'Interés', periodo: 'Mes', abono_capital_plan: 'Abono a capital (plan)', interes_plan: 'Interés (plan)', saldo_plan: 'Saldo (plan)',
  real_pagado: 'Pagado', editable: 'Se puede cambiar', para: 'Para', mensaje: 'Mensaje', leida: 'Leído', visible: 'Visible', enviada: 'Enviado por correo', accion: 'Acción', tabla: 'Tabla', 'bitacora.ref_id': 'Referencia',
  pedido_linea_id: 'Renglón del pedido (código)', venta_linea_id: 'Renglón de la factura (código)', consignacion_id: 'Consignación (código)', abono_id: 'Abono (código)', cxp_id: 'Cuenta por pagar (código)',
  gasto_id: 'Gasto (código)', ajuste_id: 'Ajuste (código)', cruce_id: 'Se cruza con (código)', equipos_ids: 'Equipos (códigos)', 'conciliaciones.movimientos': 'Movimientos (códigos)',
  inicio: 'Empezó', habia: 'Debía haber', contados: 'Contados', faltaron: 'Faltaron', sobraron: 'Sobraron', cambios: 'Cambiaron mientras se contaba', faltantes_ids: 'Faltantes (códigos)', sobrantes_ids: 'Sobrantes (códigos)', cambios_ids: 'Cambiaron (códigos)',
  // dinero que no siempre está en pesos: el título lo dice, para que nadie sume pesos con USDT
  'movimientos_caja.monto': 'Valor en la moneda de la cuenta', 'cuentas.saldo_inicial': 'Saldo inicial en su moneda', 'cuentas_por_pagar.valor': 'Valor en su moneda', 'cuentas_por_pagar.saldo': 'Saldo en su moneda',
  'conciliaciones.saldo_banco': 'Saldo en el banco (moneda de la cuenta)', 'conciliaciones.saldo_sistema': 'Saldo en la app (moneda de la cuenta)', 'conciliaciones.diferencia': 'Diferencia (moneda de la cuenta)',
  'pagos_proveedor.monto': 'Valor en su moneda', 'pedido_lineas.valor_unit_usdt': 'Valor unitario en la moneda del pedido', 'prestamos.tasa_mensual': 'Interés mensual (0,03 = 3 %)',
  'prestamos.interes_pendiente': 'Interés que se debía en la fecha de inicio', 'prestamos.tasas_antes': 'Intereses de antes', 'pagos_prestamo.capital': 'Capital (negativo = dinero que entró)',
  // reglas que se cambian en otras pantallas o que escribe el sistema
  'parametros.carpeta_respaldo': 'Carpeta de las copias diarias', 'parametros.margen_general_tipo': 'Margen general en', 'parametros.margen_general_valor': 'Margen general',
  'parametros.lista_margen_tipo': 'Margen de la lista de precios en', 'parametros.lista_margen_valor': 'Margen de la lista de precios',
  'parametros.proteccion_tipo': 'Ganancia mínima en', 'parametros.proteccion_valor': 'Ganancia mínima', 'parametros.proteccion_modo': 'Si un precio no llega a la ganancia mínima',
  'parametros.tasa_auto': 'Última tasa automática', 'parametros.tasa_auto_fecha': 'Fecha de la tasa automática', 'parametros.tasa_auto_fuente': 'Origen de la tasa automática', 'parametros.tasa_auto_detalle': 'Detalle de la tasa automática',
  'parametros.tasa_manual': 'Tasa puesta a mano', 'parametros.tasa_manual_fecha': 'Fecha de la tasa puesta a mano', 'parametros.tasa_manual_usuario': 'Quién puso la tasa a mano', 'parametros.tasa_manual_vence': 'Hasta cuándo vale la tasa puesta a mano'
};
/** Palabras de la hoja que no se entienden solas. */
var CONTROL_PALABRAS = { pct: '% sobre el costo', cop: 'pesos por equipo', avisar: 'Solo avisar', bloquear_asistente: 'No dejar guardar al asistente', bloquear: 'No dejar guardar a nadie' };
/** Estados, tipos y orígenes que la hoja guarda en código, con el nombre que tienen en la app. */
var CONTROL_CODIGOS = {
  consignado: 'en consignación', reparacion: 'servicio técnico', listo: 'salió de servicio técnico', baja: 'dado de baja', consigna: 'entrega en consignación', edicion: 'corrección', credito: 'crédito', gmf: '4x1000',
  compra_usdt: 'compra de USDT', venta_usdt: 'venta de USDT', devolucion_cliente: 'devolución a cliente', pago_proveedor: 'pago a proveedor', por_pagar: 'cuenta por pagar', prestamo: 'préstamo', interes: 'interés', migracion: 'carga inicial', manual: 'a mano', mercancia: 'mercancía',
  wallet: 'wallet USDT', datafono: 'datáfono', semi: 'semi nuevo', whatsapp: 'WhatsApp', persona: 'en persona'
};
var CONTROL_CON_CODIGO = ['tipo', 'estado', 'origen', 'concepto', 'procedencia', 'como'];

var CONTROL_SI_NO = ['activo', 'activa', 'anulado', 'anulada', 'costo_estimado', 'soporte_enviado', 'bajo_minimo', 'devuelta', 'fija', 'gmf', 'conciliado', 'editable', 'leida', 'visible', 'enviada'];

/** Lo que no sale en la copia: la llave de conexión con Google, el logo y los números internos del sistema. */
function controlParametroOculto_(clave) { return ['oauth_client_id', 'empresa_logo', 'version_esquema', 'notas_de_carga', 'revision_datos'].indexOf(clave) !== -1 || /^contador_/.test(clave); }

function controlTitulo_(tabla, columna) {
  var s = CONTROL_COLUMNAS[tabla + '.' + columna] || CONTROL_COLUMNAS[columna];
  if (s) return s;
  s = String(columna).replace(/_/g, ' '); // columna agregada después: al menos sin guiones
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Columnas que guardan el código de otra pestaña → [título, función(código) → lo que la persona reconoce]. 'pestaña.columna' manda sobre 'columna'. Cada pestaña se lee solo si hace falta. */
function controlReferencias_() {
  function nombre(tabla, campo) { var m = null; return function (id) { m = m || mapa_(tabla); return m[String(id)] ? m[String(id)][campo] : ''; }; }
  var tercero = nombre('terceros', 'nombre'), bodega = nombre('bodegas', 'nombre'), cuenta = nombre('cuentas', 'nombre'), productos = mapa_('productos'), equipos = mapa_('equipos');
  function producto(id) { return productos[String(id)] ? nombreProducto_(productos[String(id)]) : ''; }
  function estado(tabla) { var de = nombre(tabla, 'estado'); return function (id) { return controlPalabra_(de(id)); }; }
  var factura = nombre('ventas', 'numero'), pedido = nombre('pedidos', 'numero');
  return {
    cliente_id: [['Cliente', tercero]], tercero_id: [['Cliente', tercero]], proveedor_id: [['Proveedor', tercero]], acreedor_id: [['A quién se le debe', tercero]],
    bodega_id: [['Bodega', bodega]], bodega_origen: [['Bodega de origen', bodega]], bodega_destino: [['Bodega de destino', bodega]],
    producto_id: [['Producto', producto]], unido_a: [['Unido a', producto]],
    equipo_id: [['Equipo', function (id) { var e = equipos[String(id)]; return e ? producto(e.producto_id) : ''; }], ['IMEI', function (id) { var e = equipos[String(id)]; return e ? String(e.imei || e.serie || '') : ''; }]],
    cuenta_id: [['Cuenta', cuenta]], cuenta_origen: [['Cuenta en pesos', cuenta]], wallet_id: [['Wallet', cuenta]],
    venta_id: [['Factura', factura]], pedido_id: [['Pedido', pedido]],
    devolucion_id: [['Devolución al cliente', nombre('devoluciones', 'fecha')]], // en lo abonado, la fila sin factura es plata que se le devolvió: dice qué día
    // los equipos de una factura anulada siguen en la hoja: sin su estado, quien sume los precios suma de más
    'venta_lineas.venta_id': [['Factura', factura], ['Estado de la factura', estado('ventas')]], 'pedido_lineas.pedido_id': [['Pedido', pedido], ['Estado del pedido', estado('pedidos')]],
    prestamo_id: [['Préstamo', nombre('prestamos', 'nombre')]],
    categoria_id: [['Categoría', nombre('categorias_gasto', 'nombre')]]
  };
}

function controlRecortar_(s) { s = String(s); return s.length > CONTROL_CELDA_MAX ? s.slice(0, CONTROL_CELDA_MAX) + '… (recortado)' : s; }

/** 'compra_usdt' → 'Compra de USDT', 'cliente,socio' → 'Cliente, socio', 'en_consignacion' → 'En consignación'. Lo escrito a mano queda igual. */
function controlPalabra_(v) {
  var s = String(v).split(',').map(function (x) {
    var k = norm_(x);
    return Object.prototype.hasOwnProperty.call(CONTROL_CODIGOS, k) ? CONTROL_CODIGOS[k] : x.trim().replace(/_/g, ' ').replace(/cion\b/g, 'ción');
  }).join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Valor de una celda para el Excel: números como números (se pueden sumar), IMEI y códigos como texto, sí/no en palabras. */
function controlCelda_(tabla, columna, v) {
  if (CONTROL_SI_NO.indexOf(columna) !== -1) {
    // Vacío se escribe como lo entiende el sistema: activo, y sin anular. Así al filtrar en Excel no se pierden filas.
    if (vacio_(v)) return (columna === 'activo' || columna === 'activa') && tabla !== 'usuarios' ? 'Sí' : 'No';
    return bool_(v) ? 'Sí' : 'No';
  }
  if (columna === 'moneda') return (tabla === 'pedidos' ? monedaPedido_ : monedaCuenta_)({ moneda: v }) === 'COP' ? 'Pesos' : 'USDT'; // vacía también dice la que supone el sistema
  if (vacio_(v)) return '';
  if (columna === 'usuario' || columna === 'soporte_usuario' || columna === 'para') return nombreUsuario_(v);
  if (columna === 'rol') return CONTROL_ROLES[norm_(v)] || String(v);
  if (columna === 'clase') return (CLASES_GASTO.filter(function (c) { return c.id === norm_(v); })[0] || { nombre: String(v) }).nombre;
  if (columna === 'margen_tipo' || columna === 'anterior_tipo' || (tabla === 'margenes_hist' && columna === 'tipo')) return CONTROL_PALABRAS[norm_(v)] || String(v);
  if (columna === 'ref_tipo') return CONTROL_NOMBRE_HOJA[v] || controlPalabra_(v);
  if (CONTROL_CON_CODIGO.indexOf(columna) !== -1) return controlRecortar_(controlPalabra_(v));
  if (typeof v === 'number') return esColumnaTexto_(columna) ? String(v) : v;
  if (!esColumnaTexto_(columna) && /^-?\d+(\.\d+)?$/.test(String(v).trim())) return Number(v);
  return controlRecortar_(v);
}

/** Una pestaña como hoja de Excel: primero lo que se lee y al final los códigos, que sirven para cruzar una hoja con otra. */
function controlHoja_(tabla, nombre, refs) {
  var t = tabla_(tabla), cols = [], codigos = [];
  var primero = ['id', 'numero', 'lote'].filter(function (c) { return t.enc.indexOf(c) !== -1; }); // el número de la factura va adelante, no en la columna 13
  primero.concat(t.enc.filter(function (c) { return c && primero.indexOf(c) === -1; })).forEach(function (c) {
    var dato = function (f) { return controlCelda_(tabla, c, f[c]); }, ref = refs[tabla + '.' + c] || refs[c];
    if (ref) {
      ref.forEach(function (r) { cols.push([r[0], function (f) { return vacio_(f[c]) ? '' : controlRecortar_(r[1](f[c])); }]); });
      codigos.push([ref[0][0] + ' (código)', dato]);
    } else if (/_ids?$/.test(c) && c !== 'ref_id') codigos.push([controlTitulo_(tabla, c), dato]);
    else cols.push([controlTitulo_(tabla, c), dato]);
  });
  cols = cols.concat(codigos);
  return { nombre: nombre, encabezados: cols.map(function (c) { return c[0]; }), filas: t.filas.map(function (f) { return cols.map(function (c) { return c[1](f); }); }) };
}

/** Parámetros con su nombre y su valor como se ven en la app, y al final como están en la hoja (por si hay que reponerlos). */
function controlHojaParametros_(nombre) {
  var est = controlEstado_(), reglas = {}, empresa = {};
  controlReglas_().forEach(function (r) { reglas[r.param || r.clave] = r; });
  CONTROL_EMPRESA.forEach(function (c) { empresa[c[1]] = c[2]; });
  var filas = [], categorias = {}; // las que usa el sistema cuando registra un gasto solo: en la hoja está el código
  Object.keys(CATEGORIAS_SISTEMA).forEach(function (k) { categorias[CATEGORIAS_SISTEMA[k].clave] = CATEGORIAS_SISTEMA[k].nombre; });
  filas_('parametros').forEach(function (f) {
    var clave = String(f.clave).trim(), r = reglas[clave];
    if (controlParametroOculto_(clave)) return;
    var crudo = typeof f.valor === 'number' ? f.valor : typeof f.valor === 'boolean' ? (f.valor ? 'Sí' : 'No') : controlRecortar_(f.valor);
    var valor = r ? controlTexto_(r, controlValor_(r, est)) : /_(tipo|modo)$/.test(clave) ? CONTROL_PALABRAS[norm_(crudo)] || crudo : crudo;
    var dato = r ? r.etiqueta : empresa[clave] || controlTitulo_('parametros', clave), para = r ? r.ayuda : String(f.nota || '');
    if (/^(margen_general|lista_margen|proteccion)_/.test(clave)) para = 'Se cambia en Ventas › Márgenes.'; // la nota de la hoja trae los códigos
    if (categorias[clave]) {
      dato = 'Categoría de gasto para ' + categorias[clave];
      valor = (buscar_('categorias_gasto', 'id', crudo) || { nombre: valor }).nombre;
      para = 'La usa el sistema cuando registra ese gasto solo.';
    }
    filas.push([dato, valor, para, clave, crudo]);
  });
  return { nombre: nombre, encabezados: ['Dato', 'Valor', 'Para qué sirve', 'Nombre en la hoja', 'Valor en la hoja'], filas: filas };
}

/** 'guardarUsuario' → 'Guardar usuario'. */
function controlAccionTxt_(a) {
  var s = String(a).replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Cada cambio en palabras, como en la pantalla Bitácora. nombres = {pestaña: nombre de su hoja en el Excel}. */
function controlHojaBitacora_(nombre, nombres) {
  var cx = bitacoraNombres_();
  return {
    nombre: nombre, encabezados: ['Código', 'Fecha', 'Usuario', 'Qué hizo', 'En qué', 'Detalle', 'Hoja', 'Referencia'],
    filas: filas_('bitacora').map(function (r) {
      return [r.id, r.fecha, nombreUsuario_(r.usuario), BITACORA_ACCIONES[r.accion] || controlAccionTxt_(r.accion), bitacoraSobre_(r.tabla, r.ref_id, cx), controlRecortar_(bitacoraDetalle_(r, cx)), nombres[r.tabla] || r.tabla, String(r.ref_id)];
    })
  };
}

/** exportarTodo → {generado, hojas:[{nombre, encabezados, filas}]}: todas las pestañas del negocio para el Excel de respaldo. */
function accionExportarTodo_(data, usuario) {
  var refs = controlReferencias_(), hojas = [];
  var otras = Object.keys(ESQUEMA).filter(function (t) { return !CONTROL_NOMBRE_HOJA[t] && CONTROL_NO_SALEN.indexOf(t) === -1; });
  CONTROL_HOJAS.map(function (h) { return h[0]; }).concat(otras).forEach(function (t) {
    if (!ss_().getSheetByName(t)) return; // si falta una pestaña, es mejor una copia con las demás que ninguna
    var nombre = CONTROL_NOMBRE_HOJA[t] || controlTitulo_('', t);
    hojas.push(t === 'parametros' ? controlHojaParametros_(nombre) : t === 'bitacora' ? controlHojaBitacora_(nombre, CONTROL_NOMBRE_HOJA) : controlHoja_(t, nombre, refs));
  });
  // Sacar todos los datos del negocio también deja rastro. Si el sistema está ocupado, la copia se entrega igual.
  try {
    conLock_(function () { registrarBitacora_(usuario.email, 'exportarTodo', 'todas', '', null, { descarga: 'copia completa', hojas: hojas.length }); });
  } catch (e) { console.warn('exportarTodo sin anotar: ' + e); }
  return { generado: ahoraISO_(), hojas: hojas };
}
