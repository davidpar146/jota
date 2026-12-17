/**
 * JOTA · servidor (Apps Script) en un solo archivo, para pegar en el editor.
 * Generado a partir de los .gs de apps-script/ (mismo orden). No editar aquí: editar los .gs y regenerar.
 */

// ===================== Auth.gs =====================
/**
 * JOTA fase 1 - Ingreso con Google y sesión de 6 horas.
 * login verifica el ID token con tokeninfo, revisa la lista blanca (usuarios.activo)
 * y guarda {email, rol, nombre} en CacheService bajo un token aleatorio.
 */

var EMISORES_GOOGLE = ['accounts.google.com', 'https://accounts.google.com'];

function accionLogin_(data) {
  var idToken = data && data.idToken ? String(data.idToken) : '';
  if (!idToken) throw err_('AUTH', 'Falta el token de Google. Ingrese de nuevo.');

  var crudo = String(parametros_().oauth_client_id || '');
  var clientId = limpiarClientId_(crudo);
  if (!clientId) {
    throw err_('INTERNAL', crudo.trim()
      ? 'El valor de oauth_client_id en la pestaña parametros no parece un ID de cliente de Google (debe terminar en .apps.googleusercontent.com). Hay: "' + crudo.trim().slice(0, 90) + '"'
      : 'Falta configurar oauth_client_id en la pestaña parametros.');
  }

  var info = null;
  var resp = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (resp.getResponseCode() === 200) {
    try { info = JSON.parse(resp.getContentText()); } catch (x) { info = null; }
  }
  if (!info) return falloLogin_('', 'token rechazado por Google', 'El ingreso con Google no es válido. Intente de nuevo.');

  var email = String(info.email || '').trim().toLowerCase();
  if (String(info.aud || '').toLowerCase() !== clientId) {
    return falloLogin_(email, 'aud no coincide: token=' + info.aud + ' hoja=' + clientId,
      'El token no es para esta aplicación. La app usa el ID ' + String(info.aud).slice(0, 14) + '… y la hoja (parametros › oauth_client_id) tiene ' + clientId.slice(0, 14) + '…');
  }
  if (EMISORES_GOOGLE.indexOf(String(info.iss)) === -1) return falloLogin_(email, 'iss inválido', 'El token no fue emitido por Google.');
  if (!(Number(info.exp) * 1000 > ahora_().getTime())) return falloLogin_(email, 'token vencido', 'El ingreso con Google venció. Intente de nuevo.');
  if (!(info.email_verified === true || String(info.email_verified) === 'true')) {
    return falloLogin_(email, 'correo sin verificar', 'El correo de Google no está verificado.');
  }

  var u = usuarioActivo_(email);
  if (!u) return falloLogin_(email, 'correo no autorizado', 'El correo ' + email + ' no está autorizado para usar JOTA.');

  var token = Utilities.getUuid();
  var sesion = { email: u.email, rol: u.rol, nombre: u.nombre };
  CacheService.getScriptCache().put('ses_' + token, JSON.stringify(sesion), DURACION_SESION_SEG);
  conLock_(function () {
    registrarBitacora_(u.email, 'login', 'usuarios', u.email, null, { rol: u.rol });
  });
  return { session: token, email: u.email, nombre: u.nombre, rol: u.rol };
}

/** Anota el intento fallido en la bitácora y lanza AUTH. */
/** Saca el ID de cliente de lo que se haya pegado en la hoja (ignora espacios, comillas y caracteres invisibles). */
function limpiarClientId_(v) {
  var m = String(v || '').match(/[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com/i);
  return m ? m[0].toLowerCase() : '';
}

function falloLogin_(email, motivo, mensaje) {
  try {
    conLock_(function () {
      registrarBitacora_(email || '(desconocido)', 'login_fallido', 'usuarios', email || '', null, { motivo: motivo });
    });
  } catch (x) { console.error('No se pudo anotar el intento fallido: ' + x); }
  throw err_('AUTH', mensaje);
}

/** Usuario de la lista blanca con activo=TRUE, o null. */
function usuarioActivo_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return null;
  var f = filas_('usuarios');
  for (var i = 0; i < f.length; i++) {
    if (String(f[i].email).trim().toLowerCase() === email && bool_(f[i].activo)) {
      var rol = norm_(f[i].rol);
      if (rol !== 'admin' && rol !== 'asistente') return null;
      return { email: email, nombre: String(f[i].nombre || email), rol: rol };
    }
  }
  return null;
}

/**
 * Valida el token de sesión. Además revisa que el usuario siga activo,
 * para que poner activo=FALSE en la hoja corte el acceso de inmediato.
 */
function sesion_(token) {
  if (!token) throw err_('AUTH', 'Debe ingresar con Google.');
  var cache = CacheService.getScriptCache();
  var crudo = cache.get('ses_' + token);
  if (!crudo) throw err_('AUTH', 'Su sesión venció. Ingrese de nuevo.');
  var s;
  try { s = JSON.parse(crudo); } catch (x) { throw err_('AUTH', 'Sesión inválida. Ingrese de nuevo.'); }
  var u = usuarioActivo_(s.email);
  if (!u) {
    cache.remove('ses_' + token);
    throw err_('AUTH', 'Su usuario ya no está autorizado.');
  }
  return u;
}

// ===================== Bitacora.gs =====================
/**
 * JOTA fase 1 - Bitácora: solo se agregan filas, nunca se editan.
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

/** Resumen legible de lo que cambió entre antes y después. */
function detalleBitacora_(antesJson, despuesJson) {
  var a = null, d = null;
  try { a = antesJson ? JSON.parse(antesJson) : null; } catch (x) { a = null; }
  try { d = despuesJson ? JSON.parse(despuesJson) : null; } catch (x) { d = null; }
  if (a && d && typeof a === 'object' && typeof d === 'object') {
    var cambios = [];
    Object.keys(d).forEach(function (k) {
      if (JSON.stringify(a[k]) !== JSON.stringify(d[k])) cambios.push(k + ': ' + fmtValor_(a[k]) + ' → ' + fmtValor_(d[k]));
    });
    return cambios.length ? cambios.join('; ') : 'sin cambios';
  }
  if (d && typeof d === 'object') {
    return Object.keys(d).filter(function (k) { return !vacio_(d[k]); })
      .map(function (k) { return k + ': ' + fmtValor_(d[k]); }).join('; ');
  }
  return despuesJson || antesJson || '';
}

function fmtValor_(v) {
  if (v === undefined || v === null || v === '') return '(vacío)';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** getBitacora {desde?, usuario?, limite?} → lo más reciente primero. */
function accionGetBitacora_(data) {
  data = data || {};
  var desde = data.desde ? soloFecha_(data.desde) : null;
  var usuario = data.usuario ? String(data.usuario).trim().toLowerCase() : '';
  var limite = Math.min(Math.max(num_(data.limite) || 200, 1), 2000);
  var res = [];
  var f = filas_('bitacora');
  for (var i = f.length - 1; i >= 0 && res.length < limite; i--) {
    var r = f[i];
    if (desde && String(r.fecha).substring(0, 10) < desde) continue;
    if (usuario && String(r.usuario).toLowerCase() !== usuario) continue;
    res.push({
      id: r.id,
      fecha: r.fecha,
      usuario: r.usuario,
      accion: r.accion,
      tabla: r.tabla,
      ref_id: r.ref_id,
      detalle: detalleBitacora_(r.antes_json, r.despues_json),
      antes_json: r.antes_json,
      despues_json: r.despues_json
    });
  }
  return res;
}

// ===================== Cartera.gs =====================
/**
 * JOTA fase 1 - Terceros, cartera y consignación (solo lectura) con semáforos.
 */

var ORDEN_SEMAFORO = { verde: 0, amarillo: 1, rojo: 2 };

/** Semáforo por días: sin fecha → amarillo; ≥ rojo → rojo; ≥ amarillo → amarillo; si no, verde. */
function semaforo_(dias, umbralAmarillo, umbralRojo) {
  if (dias === null || dias === undefined) return 'amarillo';
  if (dias >= umbralRojo) return 'rojo';
  if (dias >= umbralAmarillo) return 'amarillo';
  return 'verde';
}

function peorSemaforo_(a, b) { return ORDEN_SEMAFORO[b] > ORDEN_SEMAFORO[a] ? b : a; }

function umbrales_() {
  return {
    credAm: parametroNum_('semaforo_credito_amarillo', 15),
    credRo: parametroNum_('semaforo_credito_rojo', 30),
    conAm: parametroNum_('semaforo_consig_amarillo', 1),
    conRo: parametroNum_('semaforo_consig_rojo', 2)
  };
}

function esTipoConsignacion_(t) { return norm_(t).indexOf('consign') === 0; }

// ---------- Terceros ----------

/** listarTerceros {tipo?} */
function accionListarTerceros_(data) {
  var tipo = norm_(data && data.tipo);
  return filas_('terceros')
    .filter(function (t) { return vacio_(t.activo) || bool_(t.activo); })
    .filter(function (t) {
      if (!tipo) return true;
      return String(t.tipo).split(/[,|]/).map(norm_).indexOf(tipo) !== -1;
    })
    .map(function (t) {
      return { id: t.id, nombre: t.nombre, tipo: t.tipo, nivel_precio: t.nivel_precio, ciudad: t.ciudad };
    })
    .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre)); });
}

// ---------- Cartera ----------

/** Lista de clientes con saldo (ventas a crédito/contado con saldo > 0, no anuladas, que no sean consignación). */
function calcularCartera_() {
  var u = umbrales_();
  var terceros = mapa_('terceros');
  var porCliente = {};
  filas_('ventas').forEach(function (v) {
    var estado = norm_(v.estado);
    if (estado === 'anulada' || estado === 'pagada') return;
    if (esTipoConsignacion_(v.tipo)) return;
    var saldo = pesos_(v.saldo);
    if (saldo <= 0) return;
    var fecha = soloFecha_(v.fecha);
    var dias = diasDesde_(fecha);
    var obs = [];
    if (!fecha) obs.push('fecha por confirmar');
    if (!vacio_(v.observacion)) obs.push(String(v.observacion));
    var total = pesos_(v.total_cop);
    var f = {
      id: v.id, numero: vacio_(v.numero) ? '' : String(v.numero), fecha: fecha || '', dias: dias,
      total_cop: total, abonado: Math.max(total - saldo, 0), saldo: saldo,
      semaforo: semaforo_(dias, u.credAm, u.credRo), observacion: obs.join(' · ')
    };
    var k = String(v.cliente_id);
    if (!porCliente[k]) {
      var t = terceros[k];
      porCliente[k] = {
        tercero_id: v.cliente_id, nombre: t ? t.nombre : k, nivel: t ? t.nivel_precio : '',
        saldo: 0, dias: null, semaforo: 'verde', facturas: []
      };
    }
    var c = porCliente[k];
    c.saldo += saldo;
    if (dias !== null && (c.dias === null || dias > c.dias)) c.dias = dias;
    c.semaforo = peorSemaforo_(c.semaforo, f.semaforo);
    c.facturas.push(f);
  });
  var lista = Object.keys(porCliente).map(function (k) {
    var c = porCliente[k];
    c.facturas.sort(function (a, b) {
      if (!a.fecha && b.fecha) return 1;
      if (a.fecha && !b.fecha) return -1;
      return String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero));
    });
    return c;
  });
  lista.sort(function (a, b) {
    return (ORDEN_SEMAFORO[b.semaforo] - ORDEN_SEMAFORO[a.semaforo]) || (b.saldo - a.saldo);
  });
  return lista;
}

function accionGetCartera_() { return calcularCartera_(); }

// ---------- Consignación ----------

/**
 * Consignaciones abiertas (estado en_consignacion). abonado = abonado_migrado (lo pagado
 * antes de la migración) + lo abonado a la venta enlazada (venta_id), si existe.
 * saldo = precio pactado - abonado.
 */
function calcularConsignaciones_() {
  var u = umbrales_();
  var terceros = mapa_('terceros'), equipos = mapa_('equipos'), productos = mapa_('productos'), ventas = mapa_('ventas');
  var lista = [];
  filas_('consignaciones').forEach(function (c) {
    var estado = norm_(c.estado).replace(/\s+/g, '_');
    if (estado && estado !== 'en_consignacion') return;
    var eq = equipos[String(c.equipo_id)];
    var t = terceros[String(c.tercero_id)];
    var precio = pesos_(c.precio_pactado);
    var abonado = pesos_(c.abonado_migrado);
    var v = vacio_(c.venta_id) ? null : ventas[String(c.venta_id)];
    if (v && norm_(v.estado) !== 'anulada') abonado += Math.max(pesos_(v.total_cop) - pesos_(v.saldo), 0);
    var fecha = soloFecha_(c.fecha_entrega);
    var dias = diasDesde_(fecha);
    lista.push({
      id: c.id,
      imei: eq ? String(eq.imei) : '',
      producto: eq ? (nombreProducto_(productos[String(eq.producto_id)]) || String(eq.producto_id || '')) : '',
      tercero_id: c.tercero_id,
      tercero: t ? t.nombre : String(c.tercero_id || ''),
      fecha_entrega: fecha || '',
      dias: dias,
      precio_pactado: precio,
      abonado: abonado,
      saldo: Math.max(precio - abonado, 0),
      semaforo: semaforo_(dias, u.conAm, u.conRo),
      observacion: [fecha ? '' : 'fecha por confirmar', vacio_(c.nota) ? '' : String(c.nota)].filter(function (x) { return x; }).join(' · ')
    });
  });
  lista.sort(function (a, b) {
    return (ORDEN_SEMAFORO[b.semaforo] - ORDEN_SEMAFORO[a.semaforo]) || ((b.dias || 0) - (a.dias || 0));
  });
  return lista;
}

function accionGetConsignaciones_() { return calcularConsignaciones_(); }

// ===================== Codigo.gs =====================
/**
 * JOTA fase 1 - Punto de entrada del Web App y enrutador de acciones.
 * Transporte: POST text/plain con {action, session, data}; respuesta {ok,data} o {ok:false,error,code}.
 */

var AMBOS = ['admin', 'asistente'];
var SOLO_ADMIN = ['admin'];

/**
 * Tabla de acciones de la fase 1: función y roles permitidos.
 * Se arma en una función porque en Apps Script los archivos se cargan en orden
 * y las funciones de otros archivos pueden no existir aún al cargar este.
 */
function acciones_() {
  return {
  login: { fn: accionLogin_, publica: true },
  ping: { fn: accionPing_, roles: AMBOS },
  getInicio: { fn: accionGetInicio_, roles: AMBOS },
  listarBodegas: { fn: accionListarBodegas_, roles: AMBOS },
  crearBodega: { fn: accionCrearBodega_, roles: SOLO_ADMIN },
  eliminarBodega: { fn: accionEliminarBodega_, roles: SOLO_ADMIN },
  listarEquipos: { fn: accionListarEquipos_, roles: AMBOS },
  buscarImei: { fn: accionBuscarImei_, roles: AMBOS },
  recibirEquipo: { fn: accionRecibirEquipo_, roles: AMBOS },
  recibirLote: { fn: accionRecibirLote_, roles: AMBOS },
  trasladarEquipo: { fn: accionTrasladarEquipo_, roles: AMBOS },
  trasladarEquipos: { fn: accionTrasladarEquipos_, roles: AMBOS },
  listarTerceros: { fn: accionListarTerceros_, roles: AMBOS },
  getCartera: { fn: accionGetCartera_, roles: AMBOS },
  getConsignaciones: { fn: accionGetConsignaciones_, roles: AMBOS },
  getNotificaciones: { fn: accionGetNotificaciones_, roles: SOLO_ADMIN },
  marcarLeidas: { fn: accionMarcarLeidas_, roles: SOLO_ADMIN },
  getBitacora: { fn: accionGetBitacora_, roles: SOLO_ADMIN },
  getTasa: { fn: accionGetTasa_, roles: AMBOS },
  fijarTasaManual: { fn: accionFijarTasaManual_, roles: SOLO_ADMIN },
  quitarTasaManual: { fn: accionQuitarTasaManual_, roles: SOLO_ADMIN }
  };
}

function doGet() {
  return salidaJson_({ ok: true, data: { servicio: 'JOTA API', version: VERSION_API, ahora: ahoraISO_() } });
}

function doPost(e) {
  var cuerpo;
  try {
    cuerpo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (x) {
    return salidaJson_({ ok: false, error: 'La petición no es un JSON válido.', code: 'VALIDATION' });
  }
  return salidaJson_(manejar_(cuerpo));
}

function salidaJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Procesa {action, session, data} y devuelve el objeto de respuesta (sin serializar). */
function manejar_(cuerpo) {
  reiniciarCache_();
  try {
    cuerpo = cuerpo || {};
    var nombre = cuerpo.action;
    var tabla = acciones_();
    var def = Object.prototype.hasOwnProperty.call(tabla, nombre) ? tabla[nombre] : null;
    if (!def) throw err_('VALIDATION', 'Acción desconocida: ' + (nombre || '(vacía)') + '.');
    var data = cuerpo.data || {};
    if (def.publica) return { ok: true, data: def.fn(data) };

    var usuario = sesion_(cuerpo.session);
    if (def.roles.indexOf(usuario.rol) === -1) {
      throw err_('FORBIDDEN', 'Su usuario no tiene permiso para esta acción.');
    }
    var res = def.fn(data, usuario);
    if (usuario.rol !== 'admin') res = quitarSensibles_(res);
    return { ok: true, data: res === undefined ? null : res };
  } catch (e) {
    if (e && e.apiCode) return { ok: false, error: e.message, code: e.apiCode };
    console.error(e && e.stack ? e.stack : e);
    return { ok: false, error: 'Error interno del servidor: ' + (e && e.message ? e.message : e), code: 'INTERNAL' };
  }
}

function accionPing_(data, usuario) {
  return { email: usuario.email, rol: usuario.rol, ahora: ahoraISO_() };
}

// ===================== Config.gs =====================
/**
 * JOTA fase 1 - Configuración general.
 * Esquema de la base (pestañas y encabezados exactos del contrato), parámetros
 * iniciales, usuarios iniciales y columnas sensibles.
 */

/** Si el script se usa independiente (no ligado a la hoja), poner aquí el ID de JOTA_DB. */
var SPREADSHEET_ID = '';

var ZONA = 'America/Bogota';
var VERSION_API = 'fase1-1.0.0';
var DURACION_SESION_SEG = 21600; // 6 h, el máximo de CacheService

/** Reloj para pruebas: si tiene valor (fecha ISO o milisegundos) se usa como "ahora". */
var RELOJ_ = null;

/** Pestañas y encabezados, en el orden exacto del contrato (sección 1 + ajustes de la fase 1). */
var ESQUEMA = {
  usuarios: ['email', 'nombre', 'rol', 'activo'],
  parametros: ['clave', 'valor', 'nota'],
  tasas_dia: ['fecha', 'tasa_usdt_hoy', 'trm', 'fuente', 'usuario'],
  terceros: ['id', 'nombre', 'tipo', 'nivel_precio', 'telefono_whatsapp', 'ciudad', 'plazo_dias', 'nota', 'activo'],
  bodegas: ['id', 'nombre', 'tipo', 'tercero_id', 'activa'],
  productos: ['id', 'categoria', 'modelo', 'capacidad', 'color', 'sku_texto', 'precio_base_A', 'precio_base_B', 'precio_base_C', 'precio_minimo'],
  pedidos: ['id', 'fecha', 'proveedor_id', 'total_usdt', 'tasa_pagada', 'flete_total_cop', 'otros_costos', 'estado', 'nota'],
  pedido_lineas: ['id', 'pedido_id', 'producto_id', 'cantidad', 'valor_unit_usdt', 'recibidos'],
  equipos: ['id', 'imei', 'serie', 'producto_id', 'procedencia', 'bateria_pct', 'pedido_linea_id', 'proveedor_id', 'fecha_ingreso', 'bodega_id', 'estado', 'costo_usdt', 'costo_cop', 'flete_asignado', 'reparaciones_cop', 'costo_total', 'venta_linea_id', 'nota', 'origen_migracion', 'imei2', 'eid', 'upc'],
  movimientos_inventario: ['id', 'fecha', 'equipo_id', 'tipo', 'bodega_origen', 'bodega_destino', 'usuario', 'nota'],
  reparaciones: ['id', 'equipo_id', 'fecha', 'descripcion', 'valor_cop', 'proveedor_id'],
  ventas: ['id', 'fecha', 'cliente_id', 'tipo', 'vence', 'total_cop', 'costo_total', 'utilidad', 'saldo', 'estado', 'usuario', 'numero', 'observacion', 'origen_migracion'],
  venta_lineas: ['id', 'venta_id', 'equipo_id', 'precio_cop', 'precio_sugerido', 'nivel_usado', 'bajo_minimo', 'costo'],
  consignaciones: ['id', 'fecha_entrega', 'tercero_id', 'equipo_id', 'precio_pactado', 'estado', 'venta_id', 'fecha_cierre', 'abonado_migrado', 'nota', 'origen_migracion'],
  abonos: ['id', 'fecha', 'tercero_id', 'cuenta_id', 'moneda', 'monto_moneda', 'tasa_dia', 'monto_cop', 'diferencial_cop', 'usuario', 'nota'],
  aplicacion_abonos: ['id', 'abono_id', 'venta_id', 'monto_cop', 'utilidad_realizada'],
  cuentas: ['id', 'nombre', 'moneda', 'saldo_inicial'],
  movimientos_caja: ['id', 'fecha', 'cuenta_id', 'tipo', 'monto', 'ref_tipo', 'ref_id', 'nota'],
  compras_usdt: ['id', 'fecha', 'cuenta_origen', 'wallet_id', 'usdt', 'tasa', 'cop', 'proveedor_p2p'],
  cuentas_por_pagar: ['id', 'fecha', 'proveedor_id', 'pedido_id', 'valor_cop', 'saldo', 'vence'],
  gastos: ['id', 'fecha', 'descripcion', 'clase', 'subcategoria', 'valor', 'cuenta_id', 'usuario'],
  prestamos: ['id', 'acreedor_id', 'nombre', 'capital', 'tasa_mensual', 'fecha_inicio', 'saldo_capital', 'interes_pendiente'],
  plan_capital: ['id', 'prestamo_id', 'periodo', 'abono_capital_plan', 'interes_plan', 'saldo_plan', 'real_pagado', 'editable'],
  notificaciones: ['id', 'fecha', 'para', 'tipo', 'mensaje', 'ref_tipo', 'ref_id', 'leida', 'visible', 'enviada'],
  bitacora: ['id', 'fecha', 'usuario', 'accion', 'tabla', 'ref_id', 'antes_json', 'despues_json', 'ip_aprox']
};

/** Prefijo de id → pestaña. */
var PREFIJOS = {
  EQ: 'equipos', BO: 'bodegas', TE: 'terceros', VE: 'ventas', AB: 'abonos',
  AP: 'aplicacion_abonos', MI: 'movimientos_inventario', CO: 'consignaciones',
  NO: 'notificaciones', BI: 'bitacora', PR: 'productos', GA: 'gastos',
  PS: 'prestamos', PL: 'plan_capital'
};

/** Parámetros que siembra setup() si faltan (nunca sobrescribe los existentes). */
function parametrosIniciales_() {
  var lista = [
    ['oauth_client_id', '', 'ID de cliente OAuth (Google Cloud). Obligatorio para el ingreso.'],
    ['tasa_usdt_hoy', 3570, 'Tasa vigente (copia para leer en la hoja; la calcula el sistema)'],
    ['tasa_monto_referencia', 5000000, 'Binance P2P: solo anuncios que aceptan una compra de este valor en pesos'],
    ['semaforo_credito_amarillo', 15, 'Días desde la factura para amarillo'],
    ['semaforo_credito_rojo', 30, 'Días desde la factura para rojo'],
    ['semaforo_consig_amarillo', 1, 'Días desde la entrega en consignación para amarillo'],
    ['semaforo_consig_rojo', 2, 'Días desde la entrega en consignación para rojo'],
    ['email_admin', 'imaxxcell880@gmail.com', 'Correo que recibe los avisos (además, todos los usuarios admin activos)'],
    ['carpeta_respaldo', 'JOTA_RESPALDOS', 'Carpeta de Drive para las copias diarias'],
    ['correo_avisos', true, 'FALSE para apagar el correo agrupado de avisos']
  ];
  Object.keys(PREFIJOS).forEach(function (p) {
    lista.push(['contador_' + p, 0, 'Último número usado para ids ' + p + '-']);
  });
  return lista;
}

function usuariosIniciales_() {
  return [
    ['imaxxcell880@gmail.com', 'Administrador', 'admin', true],
    ['cfcordoba15@gmail.com', 'Asistente', 'asistente', true],
    ['davidpar146@gmail.com', 'Admin davidpar146', 'admin', true]
  ];
}

/**
 * Llaves que el asistente nunca recibe. Se eliminan de cualquier respuesta
 * (a cualquier profundidad) antes de enviarla, como segunda barrera.
 */
var CLAVES_SENSIBLES = [
  'costo_usdt', 'costo_cop', 'flete_asignado', 'reparaciones_cop', 'costo_total', 'costo',
  'utilidad', 'utilidad_realizada', 'diferencial_cop', 'precio_minimo', 'saldo_inicial',
  'total_usdt', 'tasa_pagada', 'flete_total_cop', 'otros_costos', 'valor_unit_usdt',
  'valor_cop', 'cuenta_id', 'antes_json', 'despues_json'
];

/** Estados de equipo que cuentan como inventario vivo. */
var ESTADOS_ACTIVOS = ['disponible', 'consignado', 'reparacion'];

// ===================== Db.gs =====================
/**
 * JOTA fase 1 - Acceso a la hoja JOTA_DB por encabezado.
 * Cada petición lee una pestaña una sola vez (caché en memoria por petición).
 * Las escrituras deben ir dentro de conLock_().
 */

var DB_ = { cache: {}, ss: null };

function ss_() {
  if (DB_.ss) return DB_.ss;
  DB_.ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActive();
  if (!DB_.ss) throw err_('INTERNAL', 'No se encontró la hoja JOTA_DB.');
  return DB_.ss;
}

function reiniciarCache_() { DB_.cache = {}; }

/**
 * Lee una pestaña completa.
 * @return {{nombre:string, hoja:Object, enc:string[], filas:Object[]}} cada fila trae _fila (número real en la hoja).
 */
function tabla_(nombre) {
  if (DB_.cache[nombre]) return DB_.cache[nombre];
  var hoja = ss_().getSheetByName(nombre);
  if (!hoja) throw err_('INTERNAL', 'Falta la pestaña "' + nombre + '". Ejecute setup().');
  var valores = hoja.getDataRange().getValues();
  var enc = (valores[0] || []).map(function (h) { return String(h).trim(); });
  var filas = [];
  for (var i = 1; i < valores.length; i++) {
    var fila = valores[i], vacia = true, o = { _fila: i + 1 };
    for (var j = 0; j < enc.length; j++) {
      if (!enc[j]) continue;
      var v = celdaATexto_(fila[j]);
      if (v !== '' && v !== null && v !== undefined) vacia = false;
      o[enc[j]] = (v === null || v === undefined) ? '' : v;
    }
    if (!vacia) filas.push(o);
  }
  var t = { nombre: nombre, hoja: hoja, enc: enc, filas: filas };
  DB_.cache[nombre] = t;
  return t;
}

function filas_(nombre) { return tabla_(nombre).filas; }

function buscar_(nombre, campo, valor) {
  var f = filas_(nombre);
  for (var i = 0; i < f.length; i++) if (String(f[i][campo]) === String(valor)) return f[i];
  return null;
}

function mapa_(nombre, campo) {
  var m = {};
  filas_(nombre).forEach(function (r) { m[String(r[campo || 'id'])] = r; });
  return m;
}

function aCelda_(v) {
  if (v === undefined || v === null) return '';
  return v;
}

/** Agrega una fila (en el orden de los encabezados reales de la hoja). Devuelve el objeto guardado. */
function insertar_(nombre, obj) {
  var t = tabla_(nombre);
  var fila = t.enc.map(function (h) { return h ? aCelda_(obj[h]) : ''; });
  t.hoja.appendRow(fila);
  var guardado = {};
  t.enc.forEach(function (h) { if (h) guardado[h] = aCelda_(obj[h]); });
  guardado._fila = t.hoja.getLastRow();
  t.filas.push(guardado);
  return guardado;
}

/** Actualiza campos de una fila ya leída. Devuelve la fila nueva. */
function actualizar_(nombre, filaObj, cambios) {
  var t = tabla_(nombre);
  Object.keys(cambios).forEach(function (k) {
    if (t.enc.indexOf(k) === -1) throw err_('INTERNAL', 'La pestaña ' + nombre + ' no tiene la columna ' + k + '.');
    filaObj[k] = aCelda_(cambios[k]);
  });
  var valores = t.enc.map(function (h) { return h ? aCelda_(filaObj[h]) : ''; });
  t.hoja.getRange(filaObj._fila, 1, 1, valores.length).setValues([valores]);
  return filaObj;
}

/** Copia sin la llave interna _fila. */
function limpio_(o) {
  if (!o) return o;
  var c = {};
  Object.keys(o).forEach(function (k) { if (k !== '_fila') c[k] = o[k]; });
  return c;
}

/** Parámetros como objeto clave → valor. */
function parametros_() {
  var p = {};
  filas_('parametros').forEach(function (r) { p[String(r.clave).trim()] = r.valor; });
  return p;
}

function parametroNum_(clave, defecto) {
  var p = parametros_();
  return vacio_(p[clave]) ? defecto : num_(p[clave]);
}

/**
 * Siguiente id con prefijo (EQ-000123). Usa contador_<PREFIJO> en parametros.
 * Si el contador falta o está en 0, parte del mayor id existente en la pestaña.
 * Debe llamarse dentro de conLock_().
 */
function siguienteId_(prefijo) {
  var clave = 'contador_' + prefijo;
  var fila = buscar_('parametros', 'clave', clave);
  var n = fila ? num_(fila.valor) : 0;
  if (!(n > 0)) {
    var re = new RegExp('^' + prefijo + '-(\\d+)$');
    filas_(PREFIJOS[prefijo]).forEach(function (r) {
      var m = String(r.id).match(re);
      if (m && Number(m[1]) > n) n = Number(m[1]);
    });
  }
  n = n + 1;
  if (fila) actualizar_('parametros', fila, { valor: n });
  else insertar_('parametros', { clave: clave, valor: n, nota: 'Último número usado para ids ' + prefijo + '-' });
  var s = String(n);
  while (s.length < 6) s = '0' + s;
  return prefijo + '-' + s;
}

/** n ids seguidos con prefijo, actualizando el contador una sola vez. Dentro de conLock_(). */
function siguientesIds_(prefijo, n) {
  if (n <= 0) return [];
  var primero = siguienteId_(prefijo);                     // deja el contador en el primero
  var base = Number(primero.split('-')[1]);
  if (n > 1) {
    var fila = buscar_('parametros', 'clave', 'contador_' + prefijo);
    actualizar_('parametros', fila, { valor: base + n - 1 });
  }
  var out = [];
  for (var i = 0; i < n; i++) { var s = String(base + i); while (s.length < 6) s = '0' + s; out.push(prefijo + '-' + s); }
  return out;
}

/** Agrega varias filas con una sola escritura. Devuelve los objetos guardados. */
function insertarVarios_(nombre, objs) {
  if (!objs.length) return [];
  var t = tabla_(nombre);
  var filas = objs.map(function (obj) { return t.enc.map(function (h) { return h ? aCelda_(obj[h]) : ''; }); });
  var inicio = t.hoja.getLastRow() + 1;
  t.hoja.getRange(inicio, 1, filas.length, t.enc.length).setValues(filas);
  return objs.map(function (obj, i) {
    var g = {};
    t.enc.forEach(function (h) { if (h) g[h] = aCelda_(obj[h]); });
    g._fila = inicio + i;
    t.filas.push(g);
    return g;
  });
}

/** Ejecuta fn con el bloqueo del script; relee la hoja al entrar. */
function conLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw err_('CONFLICT', 'El sistema está ocupado con otro cambio. Intente de nuevo en unos segundos.');
  try {
    reiniciarCache_();
    var r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally {
    lock.releaseLock();
  }
}

// ===================== Inicio.gs =====================
/**
 * JOTA fase 1 - Pantalla de inicio: KPIs por rol, alertas y unidades por bodega.
 * El asistente recibe solo unidades y conteos (sin dinero).
 */

function accionGetInicio_(data, usuario) {
  var esAdmin = usuario.rol === 'admin';
  var tasa = tasaVigente_();
  var bodegas = filas_('bodegas');
  var porBod = {};
  bodegas.forEach(function (b) {
    porBod[String(b.id)] = { bodega_id: b.id, nombre: b.nombre, tipo: tipoBodega_(b.tipo), activa: vacio_(b.activa) || bool_(b.activa), unidades: 0, costo: 0 };
  });
  var unidades = 0, costoInv = 0, sinCosto = 0, unidadesConsig = 0;
  filas_('equipos').forEach(function (eq) {
    if (!esActivo_(eq)) return;
    var k = String(eq.bodega_id);
    if (!porBod[k]) porBod[k] = { bodega_id: eq.bodega_id, nombre: vacio_(eq.bodega_id) ? 'Sin bodega' : String(eq.bodega_id), tipo: 'propia', activa: true, unidades: 0, costo: 0 };
    var c = pesos_(eq.costo_total);
    porBod[k].unidades++;
    porBod[k].costo += c;
    if (porBod[k].tipo === 'consignacion' || estadoEquipo_(eq.estado) === 'consignado') {
      unidadesConsig++;
      return; // lo consignado se reporta aparte (KPI "En consignación")
    }
    unidades++;
    costoInv += c;
    if (c <= 0) sinCosto++;
  });
  var listaBod = Object.keys(porBod).map(function (k) { return porBod[k]; })
    .filter(function (b) { return b.activa || b.unidades > 0; })
    .map(function (b) {
      var o = { bodega_id: b.bodega_id, nombre: b.nombre, tipo: b.tipo, unidades: b.unidades };
      if (esAdmin) o.costo = b.costo;
      return o;
    });

  var cartera = calcularCartera_();
  var consig = calcularConsignaciones_();
  var carteraTotal = 0, enRojo = 0, enAmarillo = 0, sinFecha = 0;
  cartera.forEach(function (c) {
    carteraTotal += c.saldo;
    if (c.semaforo === 'rojo') enRojo++;
    else if (c.semaforo === 'amarillo') enAmarillo++;
    c.facturas.forEach(function (f) { if (!f.fecha) sinFecha++; });
  });
  var consigSaldo = 0, consigRojo = 0, consigAmarillo = 0;
  consig.forEach(function (c) {
    consigSaldo += c.saldo;
    if (c.semaforo === 'rojo') consigRojo++;
    else if (c.semaforo === 'amarillo') consigAmarillo++;
  });

  var kpis;
  if (esAdmin) {
    kpis = [
      { label: 'Inventario a costo', valor: costoInv, formato: 'cop', nota: unidades + ' unidades en bodegas propias' + (sinCosto ? ' (' + sinCosto + ' sin costo)' : '') },
      { label: 'Cartera por cobrar', valor: carteraTotal, formato: 'cop', nota: cartera.length + ' clientes, ' + enRojo + ' en rojo' },
      { label: 'Clientes en rojo', valor: enRojo, formato: 'num', nota: enAmarillo + ' en amarillo' },
      { label: 'En consignación', valor: consigSaldo, formato: 'cop', nota: consig.length + ' equipos, ' + consigRojo + ' en rojo' },
      { label: 'Tasa USDT hoy', valor: tasa.valor, formato: 'cop', nota: notaTasa_(tasa) }
    ];
  } else {
    kpis = [
      { label: 'Unidades en bodegas propias', valor: unidades, formato: 'num', nota: unidadesConsig + ' más en consignación' },
      { label: 'Clientes por cobrar', valor: cartera.length, formato: 'num', nota: enRojo + ' en rojo, ' + enAmarillo + ' en amarillo' },
      { label: 'Clientes en rojo', valor: enRojo, formato: 'num', nota: '' },
      { label: 'Equipos en consignación', valor: consig.length, formato: 'num', nota: consigRojo + ' en rojo' }
    ];
  }

  var alertas = [];
  cartera.filter(function (c) { return c.semaforo === 'rojo'; }).forEach(function (c) {
    alertas.push({ nivel: 'rojo', texto: c.nombre + (esAdmin ? ' debe ' + formatoPesos_(c.saldo) : ' tiene saldo pendiente') + (c.dias !== null ? ' (' + c.dias + ' días)' : '') });
  });
  consig.filter(function (c) { return c.semaforo === 'rojo'; }).forEach(function (c) {
    alertas.push({ nivel: 'rojo', texto: 'Consignación vencida: ' + c.producto + ' IMEI ' + c.imei + ' con ' + c.tercero + (c.dias !== null ? ' (' + c.dias + ' días)' : '') });
  });
  if (consigAmarillo) alertas.push({ nivel: 'amarillo', texto: consigAmarillo + ' consignaciones en amarillo' });
  if (enAmarillo) alertas.push({ nivel: 'amarillo', texto: enAmarillo + ' clientes en amarillo' });
  if (sinFecha) alertas.push({ nivel: 'amarillo', texto: sinFecha + ' facturas con fecha por confirmar' });
  if (esAdmin && sinCosto) alertas.push({ nivel: 'info', texto: sinCosto + ' equipos sin costo cargado' });
  if (esAdmin) {
    var noLeidas = filas_('notificaciones').filter(function (n) {
      return String(n.para).trim().toLowerCase() === usuario.email && bool_(n.visible) && !bool_(n.leida);
    }).length;
    if (noLeidas) alertas.push({ nivel: 'info', texto: noLeidas + ' avisos sin leer' });
  }

  if (tasa.desactualizada && esAdmin) alertas.push({ nivel: 'amarillo', texto: 'La tasa USDT no se ha podido actualizar sola' + (tasa.fecha ? ' desde ' + tasa.fecha : '') + '. Revise Inicio › Tasa USDT o fíjela a mano.' });
  return { kpis: kpis, alertas: alertas, porBodega: listaBod, tasa: { valor: tasa.valor, fuente: tasa.fuente, fecha: tasa.fecha, manual: tasa.manual, vence: tasa.vence || '', desactualizada: tasa.desactualizada } };
}

function notaTasa_(t) {
  if (t.manual) return 'manual hasta las 23:59 de hoy';
  if (!t.fecha) return t.fuente;
  return t.fuente + ' · ' + String(t.fecha).slice(11) + (t.desactualizada ? ' (desactualizada)' : '');
}

// ===================== Inventario.gs =====================
/**
 * JOTA fase 1 - Bodegas, equipos, recepción y traslados.
 */

// ---------- Ayudas de presentación ----------

/** Color del producto o, en lo migrado, el que viene en la nota ("color NEGRA; ..."). */
function colorDe_(eq, p) {
  if (p && !vacio_(p.color)) return String(p.color);
  var m = String(eq.nota || '').match(/color\s+([^;]+)/i);
  return m ? m[1].trim() : '';
}

function categoriaProducto_(p) {
  var c = p ? String(p.categoria || '').trim() : '';
  return c || 'Sin categoría';
}

function nombreProducto_(p) {
  if (!p) return '';
  // Nombre visible = modelo + capacidad + color. sku_texto queda solo de respaldo (no se muestra si hay modelo).
  var n = [p.modelo, p.capacidad, p.color].filter(function (x) { return !vacio_(x); }).join(' ');
  return n || String(p.sku_texto || '');
}

function tipoBodega_(t) {
  var n = norm_(t);
  return n.indexOf('consign') === 0 ? 'consignacion' : 'propia';
}

function estadoEquipo_(e) { return norm_(e) || 'disponible'; }

function esActivo_(eq) { return ESTADOS_ACTIVOS.indexOf(estadoEquipo_(eq.estado)) !== -1; }

/** Equipo con las columnas del contrato. costo_total solo si es admin. */
function formatoEquipo_(eq, productos, bodegas, rol) {
  var b = bodegas[String(eq.bodega_id)];
  var o = {
    id: eq.id,
    imei: String(eq.imei),
    producto: nombreProducto_(productos[String(eq.producto_id)]) || String(eq.producto_id || ''),
    procedencia: norm_(eq.procedencia),
    bateria_pct: vacio_(eq.bateria_pct) ? null : num_(eq.bateria_pct),
    bodega_id: eq.bodega_id,
    bodega: b ? b.nombre : '',
    estado: estadoEquipo_(eq.estado),
    fecha_ingreso: soloFecha_(eq.fecha_ingreso) || String(eq.fecha_ingreso || ''),
    color: colorDe_(eq, productos[String(eq.producto_id)]),
    categoria: categoriaProducto_(productos[String(eq.producto_id)]),
    modelo: productos[String(eq.producto_id)] ? String(productos[String(eq.producto_id)].modelo || '') : '',
    capacidad: productos[String(eq.producto_id)] ? String(productos[String(eq.producto_id)].capacidad || '') : '',
    nota: eq.nota
  };
  ['serie', 'imei2', 'eid', 'upc'].forEach(function (k) { if (!vacio_(eq[k])) o[k] = String(eq[k]); });
  if (rol === 'admin') o.costo_total = pesos_(eq.costo_total);
  return o;
}

function equipoPorImei_(imei) {
  imei = normImei_(imei);
  if (!imei) return null;
  var f = filas_('equipos');
  for (var i = 0; i < f.length; i++) {
    if (estadoEquipo_(f[i].estado) === 'anulado') continue;
    if (normImei_(f[i].imei) === imei || normImei_(f[i].imei2) === imei || normImei_(f[i].serie) === imei) return f[i];
  }
  return null;
}

function unidadesPorBodega_() {
  var u = {};
  filas_('equipos').forEach(function (eq) {
    if (!esActivo_(eq)) return;
    var k = String(eq.bodega_id);
    u[k] = (u[k] || 0) + 1;
  });
  return u;
}

// ---------- Bodegas ----------

function formatoBodega_(b, unidades) {
  return {
    id: b.id, nombre: b.nombre, tipo: tipoBodega_(b.tipo), tercero_id: b.tercero_id || '',
    activa: vacio_(b.activa) ? true : bool_(b.activa), unidades: unidades || 0
  };
}

/** listarBodegas {incluirInactivas?} */
function accionListarBodegas_(data) {
  var u = unidadesPorBodega_();
  var todas = data && data.incluirInactivas;
  return filas_('bodegas')
    .map(function (b) { return formatoBodega_(b, u[String(b.id)]); })
    .filter(function (b) { return todas || b.activa; });
}

/** crearBodega {nombre, tipo, tercero_id?} (admin) */
function accionCrearBodega_(data, usuario) {
  data = data || {};
  var nombre = String(data.nombre || '').trim().replace(/\s+/g, ' ');
  if (!nombre) throw err_('VALIDATION', 'Escriba el nombre de la bodega.');
  var tipoN = norm_(data.tipo || 'propia');
  if (tipoN !== 'propia' && tipoN.indexOf('consign') !== 0) throw err_('VALIDATION', 'El tipo de bodega debe ser "propia" o "consignacion".');
  var tipo = tipoN === 'propia' ? 'propia' : 'consignacion';
  var terceroId = String(data.tercero_id || '').trim();

  return conLock_(function () {
    var repetida = filas_('bodegas').some(function (b) {
      return norm_(b.nombre) === norm_(nombre) && (vacio_(b.activa) || bool_(b.activa));
    });
    if (repetida) throw err_('CONFLICT', 'Ya existe una bodega activa llamada ' + nombre + '.');
    if (tipo === 'consignacion') {
      if (!terceroId) throw err_('VALIDATION', 'Una bodega de consignación necesita el cliente (tercero_id).');
      if (!buscar_('terceros', 'id', terceroId)) throw err_('VALIDATION', 'No existe el tercero ' + terceroId + '.');
    }
    var b = insertar_('bodegas', { id: siguienteId_('BO'), nombre: nombre, tipo: tipo, tercero_id: terceroId, activa: true });
    registrarBitacora_(usuario.email, 'crearBodega', 'bodegas', b.id, null, b);
    return formatoBodega_(b, 0);
  });
}

/** eliminarBodega {id} (admin). Solo si está vacía; se marca activa=FALSE. */
function accionEliminarBodega_(data, usuario) {
  var id = String((data && data.id) || '').trim();
  if (!id) throw err_('VALIDATION', 'Indique la bodega a eliminar.');
  return conLock_(function () {
    var b = buscar_('bodegas', 'id', id);
    if (!b) throw err_('VALIDATION', 'No existe la bodega ' + id + '.');
    var n = unidadesPorBodega_()[id] || 0;
    if (n > 0) {
      throw err_('CONFLICT', 'La bodega ' + b.nombre + ' tiene ' + n + (n === 1 ? ' equipo' : ' equipos') + '. Trasládelos antes de eliminarla.');
    }
    var antes = limpio_(b);
    actualizar_('bodegas', b, { activa: false });
    registrarBitacora_(usuario.email, 'eliminarBodega', 'bodegas', id, antes, b);
    return { ok: true };
  });
}

// ---------- Equipos ----------

/** listarEquipos {bodega_id?, estado?, texto?}. Sin estado: solo inventario vivo. estado="todos": todo. */
function accionListarEquipos_(data, usuario) {
  data = data || {};
  var productos = mapa_('productos'), bodegas = mapa_('bodegas');
  var bodegaId = vacio_(data.bodega_id) ? '' : String(data.bodega_id);
  var estado = norm_(data.estado);
  var texto = norm_(data.texto);
  var res = [];
  filas_('equipos').forEach(function (eq) {
    var est = estadoEquipo_(eq.estado);
    if (estado === 'todos') { /* sin filtro */ }
    else if (estado) { if (est !== estado) return; }
    else if (!esActivo_(eq)) return;
    if (bodegaId && String(eq.bodega_id) !== bodegaId) return;
    var o = formatoEquipo_(eq, productos, bodegas, usuario.rol);
    if (texto) {
      var hay = norm_([o.id, o.imei, o.producto, o.bodega, o.procedencia, o.nota].join(' '));
      if (hay.indexOf(texto) === -1) return;
    }
    res.push(o);
  });
  res.sort(function (a, b) {
    return String(a.bodega).localeCompare(String(b.bodega)) || String(a.producto).localeCompare(String(b.producto)) || String(a.imei).localeCompare(String(b.imei));
  });
  return res;
}

/** buscarImei {imei} → equipo + movimientos, o null. */
function accionBuscarImei_(data, usuario) {
  var imei = normImei_(data && data.imei);
  if (!imei) throw err_('VALIDATION', 'Escriba o escanee el IMEI.');
  var eq = equipoPorImei_(imei);
  if (!eq) return null;
  var bodegas = mapa_('bodegas');
  var o = formatoEquipo_(eq, mapa_('productos'), bodegas, usuario.rol);
  var nb = function (id) { return vacio_(id) ? '' : (bodegas[String(id)] ? bodegas[String(id)].nombre : String(id)); };
  o.movimientos = filas_('movimientos_inventario')
    .filter(function (m) { return String(m.equipo_id) === String(eq.id); })
    .map(function (m) {
      return { fecha: m.fecha, tipo: m.tipo, origen: nb(m.bodega_origen), destino: nb(m.bodega_destino), usuario: m.usuario, nota: m.nota };
    })
    .sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)); });
  return o;
}

function categoriaDe_(texto) {
  var t = norm_(texto);
  if (t.indexOf('iphone') !== -1) return 'iPhone';
  if (t.indexOf('ipad') !== -1) return 'iPad';
  if (t.indexOf('watch') !== -1) return 'Watch';
  if (t.indexOf('mac') !== -1) return 'Mac';
  if (t.indexOf('dji') !== -1) return 'DJI';
  return 'Otro';
}

/** Busca el producto por texto (+capacidad +color) o lo crea. Dentro de conLock_(). */
function productoParaTexto_(texto, capacidad, color, usuario) {
  var clave = norm_([texto, capacidad, color].filter(function (x) { return !vacio_(x); }).join(' '));
  var f = filas_('productos');
  for (var i = 0; i < f.length; i++) {
    if (norm_(nombreProducto_(f[i])) === clave) return f[i];
    var mcc = norm_([f[i].modelo, f[i].capacidad, f[i].color].filter(function (x) { return !vacio_(x); }).join(' '));
    if (mcc === clave) return f[i];
  }
  var p = insertar_('productos', {
    id: siguienteId_('PR'), categoria: categoriaDe_(texto), modelo: String(texto).trim(),
    capacidad: capacidad || '', color: color || '',
    sku_texto: [texto, capacidad, color].filter(function (x) { return !vacio_(x); }).join(' ').toUpperCase()
  });
  registrarBitacora_(usuario.email, 'crearProducto', 'productos', p.id, null, p);
  return p;
}

/** recibirEquipo {imei, producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop?, proveedor_id?, nota?} */
function accionRecibirEquipo_(data, usuario) {
  data = data || {};
  var ids = identificadoresUnidad_(data);
  if (ids.problemas.length) throw err_('VALIDATION', ids.problemas.join(' '));
  var imei = ids.imei;
  var productoTexto = String(data.producto_texto || '').trim();
  if (!productoTexto) throw err_('VALIDATION', 'Indique el producto.');
  var procedencia = norm_(data.procedencia);
  if (!procedencia) throw err_('VALIDATION', 'Indique la procedencia (nuevo, usado, semi o retoma).');
  var bateria = '';
  if (!vacio_(data.bateria_pct)) {
    bateria = num_(data.bateria_pct);
    if (bateria < 0 || bateria > 100) throw err_('VALIDATION', 'La batería debe estar entre 0 y 100 %.');
  }
  var traeCosto = !vacio_(data.costo_cop) && num_(data.costo_cop) !== 0;
  if (traeCosto && usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede registrar el costo.');
  var costo = traeCosto ? pesos_(data.costo_cop) : '';
  if (traeCosto && costo < 0) throw err_('VALIDATION', 'El costo no puede ser negativo.');
  var bodegaId = String(data.bodega_id || '').trim();
  if (!bodegaId) throw err_('VALIDATION', 'Indique la bodega de llegada.');

  return conLock_(function () {
    var b = buscar_('bodegas', 'id', bodegaId);
    if (!b || !(vacio_(b.activa) || bool_(b.activa))) throw err_('VALIDATION', 'La bodega ' + bodegaId + ' no existe o está eliminada.');
    if (tipoBodega_(b.tipo) === 'consignacion') {
      throw err_('VALIDATION', 'Los equipos se reciben en una bodega propia. La entrega en consignación llega en la fase 2.');
    }
    var choques = choquesIdentificadores_(ids, indiceIdentificadores_(), mapa_('bodegas'));
    if (choques.length) throw err_('CONFLICT', choques.join(' '));
    var proveedorId = String(data.proveedor_id || '').trim();
    if (proveedorId && !buscar_('terceros', 'id', proveedorId)) throw err_('VALIDATION', 'No existe el proveedor ' + proveedorId + '.');

    var p = productoParaTexto_(productoTexto, String(data.capacidad || '').trim(), String(data.color || '').trim(), usuario);
    var fecha = ahoraISO_();
    var eq = insertar_('equipos', {
      id: siguienteId_('EQ'), imei: imei, serie: ids.serie, imei2: ids.imei2, eid: ids.eid, upc: ids.upc, producto_id: p.id, procedencia: procedencia,
      bateria_pct: bateria, pedido_linea_id: '', proveedor_id: proveedorId, fecha_ingreso: fecha.substring(0, 10),
      bodega_id: bodegaId, estado: 'disponible', costo_usdt: '', costo_cop: costo, flete_asignado: '',
      reparaciones_cop: '', costo_total: costo, venta_linea_id: '', nota: String(data.nota || '').trim(), origen_migracion: ''
    });
    var mov = insertar_('movimientos_inventario', {
      id: siguienteId_('MI'), fecha: fecha, equipo_id: eq.id, tipo: 'ingreso', bodega_origen: '',
      bodega_destino: bodegaId, usuario: usuario.email, nota: ''
    });
    var despues = limpio_(eq);
    despues.movimiento_id = mov.id;
    registrarBitacora_(usuario.email, 'recibirEquipo', 'equipos', eq.id, null, despues);
    avisarSiAsistente_(usuario, 'recepcion', 'recibió ' + nombreProducto_(p) + ' IMEI ' + imei + ' en ' + b.nombre, 'equipos', eq.id);
    return formatoEquipo_(eq, mapa_('productos'), mapa_('bodegas'), usuario.rol);
  });
}

/** trasladarEquipo {imei, bodega_destino} */
function accionTrasladarEquipo_(data, usuario) {
  data = data || {};
  var imei = normImei_(data.imei);
  var destino = String(data.bodega_destino || '').trim();
  if (!imei) throw err_('VALIDATION', 'Escriba o escanee el IMEI.');
  if (!destino) throw err_('VALIDATION', 'Indique la bodega de destino.');
  return conLock_(function () {
    var eq = equipoPorImei_(imei);
    if (!eq) throw err_('VALIDATION', 'No existe un equipo con IMEI ' + imei + '.');
    var est = estadoEquipo_(eq.estado);
    if (est !== 'disponible' && est !== 'reparacion') {
      throw err_('CONFLICT', 'El equipo está "' + est + '" y no se puede trasladar.');
    }
    var bd = buscar_('bodegas', 'id', destino);
    if (!bd || !(vacio_(bd.activa) || bool_(bd.activa))) throw err_('VALIDATION', 'La bodega ' + destino + ' no existe o está eliminada.');
    if (tipoBodega_(bd.tipo) === 'consignacion') {
      throw err_('VALIDATION', 'Para dejar un equipo en consignación use "Entregar en consignación" (fase 2).');
    }
    if (String(eq.bodega_id) === destino) throw err_('VALIDATION', 'El equipo ya está en ' + bd.nombre + '.');
    var bo = buscar_('bodegas', 'id', eq.bodega_id);
    var antes = limpio_(eq);
    var origen = eq.bodega_id;
    actualizar_('equipos', eq, { bodega_id: destino });
    var mov = insertar_('movimientos_inventario', {
      id: siguienteId_('MI'), fecha: ahoraISO_(), equipo_id: eq.id, tipo: 'traslado', bodega_origen: origen,
      bodega_destino: destino, usuario: usuario.email, nota: String(data.nota || '').trim()
    });
    var despues = limpio_(eq);
    despues.movimiento_id = mov.id;
    registrarBitacora_(usuario.email, 'trasladarEquipo', 'equipos', eq.id, antes, despues);
    var p = buscar_('productos', 'id', eq.producto_id);
    avisarSiAsistente_(usuario, 'traslado', 'trasladó ' + (nombreProducto_(p) || 'equipo') + ' IMEI ' + imei + ' de ' +
      (bo ? bo.nombre : origen) + ' a ' + bd.nombre, 'equipos', eq.id);
    return formatoEquipo_(eq, mapa_('productos'), mapa_('bodegas'), usuario.rol);
  });
}

var TRASLADO_MAX = 300;

/**
 * trasladarEquipos {imeis:[...], bodega_destino, nota?}: todos o ninguno.
 * Si algún IMEI no se puede mover, responde VALIDATION con la lista de problemas y no cambia nada.
 */
function accionTrasladarEquipos_(data, usuario) {
  data = data || {};
  var lista = Array.isArray(data.imeis) ? data.imeis : [];
  var destino = String(data.bodega_destino || '').trim();
  var vistos = {}, imeis = [];
  lista.forEach(function (x) { var i = normImei_(x); if (i && !vistos[i]) { vistos[i] = 1; imeis.push(i); } });
  if (!imeis.length) throw err_('VALIDATION', 'No hay equipos para trasladar.');
  if (imeis.length > TRASLADO_MAX) throw err_('VALIDATION', 'Máximo ' + TRASLADO_MAX + ' equipos por traslado.');
  if (!destino) throw err_('VALIDATION', 'Indique la bodega de destino.');
  return conLock_(function () {
    var bd = buscar_('bodegas', 'id', destino);
    if (!bd || !(vacio_(bd.activa) || bool_(bd.activa))) throw err_('VALIDATION', 'La bodega ' + destino + ' no existe o está eliminada.');
    if (tipoBodega_(bd.tipo) === 'consignacion') throw err_('VALIDATION', 'Para dejar equipos en consignación use "Entregar en consignación" (fase 2).');
    var problemas = [], equipos = [];
    imeis.forEach(function (imei) {
      var eq = equipoPorImei_(imei);
      if (!eq) { problemas.push(imei + ': no existe'); return; }
      var est = estadoEquipo_(eq.estado);
      if (est !== 'disponible' && est !== 'reparacion') { problemas.push(imei + ': está "' + est + '"'); return; }
      if (String(eq.bodega_id) === destino) { problemas.push(imei + ': ya está en ' + bd.nombre); return; }
      equipos.push(eq);
    });
    if (problemas.length) throw err_('VALIDATION', 'No se trasladó nada. Revise: ' + problemas.join(' · '));

    var bodegas = mapa_('bodegas'), productos = mapa_('productos');
    var ahora = ahoraISO_(), nota = String(data.nota || '').trim();
    var ids = siguientesIds_('MI', equipos.length);
    var antes = [], movs = [], porOrigen = {};
    equipos.forEach(function (eq, i) {
      antes.push({ id: eq.id, imei: String(eq.imei), bodega_id: eq.bodega_id });
      var nb = bodegas[String(eq.bodega_id)] ? bodegas[String(eq.bodega_id)].nombre : String(eq.bodega_id);
      porOrigen[nb] = (porOrigen[nb] || 0) + 1;
      movs.push({ id: ids[i], fecha: ahora, equipo_id: eq.id, tipo: 'traslado', bodega_origen: eq.bodega_id, bodega_destino: destino, usuario: usuario.email, nota: nota || ('traslado masivo de ' + equipos.length) });
      actualizar_('equipos', eq, { bodega_id: destino });
    });
    insertarVarios_('movimientos_inventario', movs);
    registrarBitacora_(usuario.email, 'trasladarEquipos', 'equipos', equipos.map(function (e) { return e.id; }).join(','),
      { equipos: antes }, { bodega_id: destino, cantidad: equipos.length, movimientos: ids[0] + (ids.length > 1 ? ' a ' + ids[ids.length - 1] : '') });
    var desde = Object.keys(porOrigen).map(function (k) { return porOrigen[k] + ' de ' + k; }).join(', ');
    avisarSiAsistente_(usuario, 'traslado', 'trasladó ' + equipos.length + ' equipos a ' + bd.nombre + ' (' + desde + ')', 'equipos', equipos[0].id);
    return {
      cantidad: equipos.length, destino: bd.nombre,
      equipos: equipos.map(function (eq) { return formatoEquipo_(eq, productos, bodegas, usuario.rol); })
    };
  });
}


// ---------- Identificadores de la caja (IMEI 1, IMEI 2, serie, EID, UPC) ----------

/** Normaliza y valida los identificadores de una unidad. Si no hay IMEI (iPad wifi, Mac) se usa el serial. */
function identificadoresUnidad_(u) {
  u = u || {};
  var r = { imei: normImei_(u.imei), imei2: normImei_(u.imei2), serie: normImei_(u.serie), eid: normImei_(u.eid), upc: normImei_(u.upc), problemas: [] };
  if (!r.imei && r.serie) r.imei = r.serie;
  if (!r.imei) { r.problemas.push('Escriba o escanee el IMEI o el serial.'); return r; }
  if (!/^[A-Z0-9]{6,20}$/.test(r.imei)) r.problemas.push('El IMEI o serie "' + r.imei + '" no es válido (6 a 20 letras o números).');
  if (r.imei2) {
    if (!/^\d{15}$/.test(r.imei2)) r.problemas.push('El IMEI 2 "' + r.imei2 + '" debe tener 15 dígitos.');
    else if (r.imei2 === r.imei) r.problemas.push('El IMEI 2 es igual al IMEI 1.');
  }
  if (r.serie && !/^[A-Z0-9]{8,14}$/.test(r.serie)) r.problemas.push('El serial "' + r.serie + '" no es válido (8 a 14 letras o números).');
  if (r.eid && !/^\d{32}$/.test(r.eid)) r.problemas.push('El EID debe tener 32 dígitos.');
  if (r.upc && !/^\d{12,14}$/.test(r.upc)) r.problemas.push('El UPC "' + r.upc + '" debe tener 12 a 14 dígitos.');
  return r;
}

/** Mapa identificador → equipo (IMEI 1, IMEI 2, serie y EID) de los equipos no anulados. */
function indiceIdentificadores_() {
  var m = {};
  filas_('equipos').forEach(function (eq) {
    if (estadoEquipo_(eq.estado) === 'anulado') return;
    ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) { var v = normImei_(eq[k]); if (v && !m[v]) m[v] = eq; });
  });
  return m;
}

function choquesIdentificadores_(ids, indice, bodegas) {
  var out = [], vistos = {};
  [['imei', 'El IMEI'], ['imei2', 'El IMEI 2'], ['serie', 'El serial'], ['eid', 'El EID']].forEach(function (par) {
    var v = ids[par[0]];
    if (!v || vistos[v]) return;
    vistos[v] = 1;
    var eq = indice[v];
    if (eq) {
      var b = bodegas[String(eq.bodega_id)];
      out.push(par[1] + ' ' + v + ' ya está registrado (' + (b ? b.nombre : (eq.bodega_id || 'otra bodega')) + ').');
    }
  });
  return out;
}

/**
 * recibirLote {producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop?, proveedor_id?, nota?,
 *              unidades:[{imei?, imei2?, serie?, eid?, upc?, bateria_pct?, nota?}]}
 * Muchos equipos de la misma referencia; solo cambian los datos de cada caja. Todo o nada (máx. 100).
 */
function accionRecibirLote_(data, usuario) {
  data = data || {};
  var unidades = Array.isArray(data.unidades) ? data.unidades : [];
  if (!unidades.length) throw err_('VALIDATION', 'Agregue al menos un equipo al lote.');
  if (unidades.length > 100) throw err_('VALIDATION', 'Máximo 100 equipos por lote.');
  var productoTexto = String(data.producto_texto || '').trim();
  if (!productoTexto) throw err_('VALIDATION', 'Indique el producto (la referencia del lote).');
  var procedencia = norm_(data.procedencia);
  if (!procedencia) throw err_('VALIDATION', 'Indique la procedencia (nuevo, usado, semi o retoma).');
  function bateriaDe(v) {
    if (vacio_(v)) return '';
    var b = num_(v);
    if (b < 0 || b > 100) throw err_('VALIDATION', 'La batería debe estar entre 0 y 100 %.');
    return b;
  }
  var bateriaLote = bateriaDe(data.bateria_pct);
  var traeCosto = !vacio_(data.costo_cop) && num_(data.costo_cop) !== 0;
  if (traeCosto && usuario.rol !== 'admin') throw err_('FORBIDDEN', 'Solo el administrador puede registrar el costo.');
  var costo = traeCosto ? pesos_(data.costo_cop) : '';
  if (traeCosto && costo < 0) throw err_('VALIDATION', 'El costo no puede ser negativo.');
  var bodegaId = String(data.bodega_id || '').trim();
  if (!bodegaId) throw err_('VALIDATION', 'Indique la bodega de llegada.');

  // Validación de cada caja y repetidos dentro del mismo lote.
  var problemas = [], lista = [], enLote = {};
  unidades.forEach(function (u, i) {
    var ids = identificadoresUnidad_(u);
    var n = 'Equipo ' + (i + 1) + (ids.imei ? ' (' + ids.imei + ')' : '') + ': ';
    ids.problemas.forEach(function (p) { problemas.push(n + p); });
    ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) {
      var v = ids[k];
      if (!v || (k === 'serie' && v === ids.imei)) return;
      if (enLote[v] && enLote[v] !== i + 1) problemas.push(n + v + ' está repetido en el lote (equipo ' + enLote[v] + ').');
      else enLote[v] = i + 1;
    });
    try { ids.bateria = vacio_(u.bateria_pct) ? bateriaLote : bateriaDe(u.bateria_pct); } catch (e) { problemas.push(n + e.message); }
    ids.nota = String(u.nota || '').trim();
    lista.push(ids);
  });
  if (problemas.length) throw err_('VALIDATION', 'No se recibió nada. Revise: ' + problemas.join(' · '));

  return conLock_(function () {
    var bodegas = mapa_('bodegas');
    var b = bodegas[bodegaId];
    if (!b || !(vacio_(b.activa) || bool_(b.activa))) throw err_('VALIDATION', 'La bodega ' + bodegaId + ' no existe o está eliminada.');
    if (tipoBodega_(b.tipo) === 'consignacion') throw err_('VALIDATION', 'Los equipos se reciben en una bodega propia.');
    var proveedorId = String(data.proveedor_id || '').trim();
    if (proveedorId && !buscar_('terceros', 'id', proveedorId)) throw err_('VALIDATION', 'No existe el proveedor ' + proveedorId + '.');
    var indice = indiceIdentificadores_();
    var choques = [];
    lista.forEach(function (ids, i) {
      choquesIdentificadores_(ids, indice, bodegas).forEach(function (c) { choques.push('Equipo ' + (i + 1) + ': ' + c); });
    });
    if (choques.length) throw err_('CONFLICT', 'No se recibió nada. ' + choques.join(' · '));

    var p = productoParaTexto_(productoTexto, String(data.capacidad || '').trim(), String(data.color || '').trim(), usuario);
    var fecha = ahoraISO_();
    var notaLote = String(data.nota || '').trim();
    var idsEq = siguientesIds_('EQ', lista.length), idsMov = siguientesIds_('MI', lista.length);
    var equipos = lista.map(function (ids, i) {
      return {
        id: idsEq[i], imei: ids.imei, serie: ids.serie, imei2: ids.imei2, eid: ids.eid, upc: ids.upc, producto_id: p.id, procedencia: procedencia,
        bateria_pct: ids.bateria, pedido_linea_id: '', proveedor_id: proveedorId, fecha_ingreso: fecha.substring(0, 10),
        bodega_id: bodegaId, estado: 'disponible', costo_usdt: '', costo_cop: costo, flete_asignado: '',
        reparaciones_cop: '', costo_total: costo, venta_linea_id: '', nota: [notaLote, ids.nota].filter(function (x) { return x; }).join('; '), origen_migracion: ''
      };
    });
    insertarVarios_('equipos', equipos);
    insertarVarios_('movimientos_inventario', equipos.map(function (eq, i) {
      return { id: idsMov[i], fecha: fecha, equipo_id: eq.id, tipo: 'ingreso', bodega_origen: '', bodega_destino: bodegaId, usuario: usuario.email, nota: 'lote de ' + equipos.length };
    }));
    var nombre = nombreProducto_(p);
    registrarBitacora_(usuario.email, 'recibirLote', 'equipos', idsEq[0] + (idsEq.length > 1 ? ' a ' + idsEq[idsEq.length - 1] : ''), null,
      { producto_id: p.id, producto: nombre, bodega_id: bodegaId, cantidad: equipos.length, imeis: equipos.map(function (e) { return e.imei; }).join(','), costo_unitario: costo });
    avisarSiAsistente_(usuario, 'recepcion', 'recibió un lote de ' + equipos.length + ' ' + nombre + ' en ' + b.nombre, 'equipos', idsEq[0]);
    var productos = mapa_('productos');
    return { cantidad: equipos.length, producto: nombre, bodega: b.nombre, equipos: equipos.map(function (eq) { return formatoEquipo_(eq, productos, bodegas, usuario.rol); }) };
  });
}

// ===================== Notificaciones.gs =====================
/**
 * JOTA fase 1 - Avisos al admin y correo agrupado cada 15 minutos.
 * Si escribe el asistente: aviso visible para cada admin activo (y email_admin) y copia invisible
 * (visible=FALSE, ya marcada como enviada) para el asistente.
 */

/** Debe llamarse dentro de conLock_(). No hace nada si quien escribe es el admin. */
function avisarSiAsistente_(usuario, tipo, mensaje, refTipo, refId) {
  if (!usuario || usuario.rol !== 'asistente') return;
  var fecha = ahoraISO_();
  correosAdmin_().forEach(function (admin) {
    insertar_('notificaciones', {
      id: siguienteId_('NO'), fecha: fecha, para: admin, tipo: tipo,
      mensaje: usuario.nombre + ': ' + mensaje, ref_tipo: refTipo, ref_id: refId,
      leida: false, visible: true, enviada: false
    });
  });
  insertar_('notificaciones', {
    id: siguienteId_('NO'), fecha: fecha, para: usuario.email, tipo: tipo,
    mensaje: mensaje, ref_tipo: refTipo, ref_id: refId,
    leida: true, visible: false, enviada: true
  });
}

/** Correos que reciben los avisos: email_admin y todos los usuarios admin activos, sin repetir. */
function correosAdmin_() {
  var res = [];
  function agregar(e) { e = String(e || '').trim().toLowerCase(); if (e && res.indexOf(e) === -1) res.push(e); }
  agregar(parametros_().email_admin);
  filas_('usuarios').forEach(function (u) {
    if (bool_(u.activo) && norm_(u.rol) === 'admin') agregar(u.email);
  });
  return res;
}

/** getNotificaciones → solo las visibles para el correo de la sesión, lo más reciente primero. */
function accionGetNotificaciones_(data, usuario) {
  var res = [];
  var f = filas_('notificaciones');
  for (var i = f.length - 1; i >= 0 && res.length < 300; i--) {
    var r = f[i];
    if (String(r.para).trim().toLowerCase() !== usuario.email || !bool_(r.visible)) continue;
    res.push({ id: r.id, fecha: r.fecha, tipo: r.tipo, mensaje: r.mensaje, leida: bool_(r.leida), ref_tipo: r.ref_tipo, ref_id: r.ref_id });
  }
  return res;
}

/** marcarLeidas {ids} */
function accionMarcarLeidas_(data, usuario) {
  var ids = (data && data.ids) || [];
  if (!Array.isArray(ids)) ids = [ids];
  ids = ids.map(String);
  if (!ids.length) throw err_('VALIDATION', 'No indicó qué avisos marcar.');
  return conLock_(function () {
    var marcadas = [];
    filas_('notificaciones').forEach(function (r) {
      if (ids.indexOf(String(r.id)) !== -1 && String(r.para).trim().toLowerCase() === usuario.email && !bool_(r.leida)) {
        actualizar_('notificaciones', r, { leida: true });
        marcadas.push(r.id);
      }
    });
    if (marcadas.length) {
      registrarBitacora_(usuario.email, 'marcarLeidas', 'notificaciones', marcadas.join(','), { leida: false }, { leida: true });
    }
    return { ok: true, marcadas: marcadas.length };
  });
}

/** Activador cada 15 min: un solo correo por destinatario con los avisos no enviados. */
function enviarCorreoAvisos() {
  reiniciarCache_();
  return conLock_(function () {
    var activo = parametros_().correo_avisos;
    var apagado = !vacio_(activo) && !bool_(activo);
    var pendientes = filas_('notificaciones').filter(function (r) {
      return bool_(r.visible) && !bool_(r.enviada) && !vacio_(r.para);
    });
    if (!pendientes.length) return 0;
    var porPara = {};
    pendientes.forEach(function (r) {
      var p = String(r.para).trim().toLowerCase();
      (porPara[p] = porPara[p] || []).push(r);
    });
    var enviados = 0;
    Object.keys(porPara).forEach(function (para) {
      var lista = porPara[para];
      if (!apagado) {
        if (MailApp.getRemainingDailyQuota() < 1) return; // se reintenta en el próximo ciclo
        var cuerpo = 'Movimientos registrados en JOTA:\n\n' + lista.map(function (r) {
          return '• ' + r.fecha + ' – ' + r.mensaje;
        }).join('\n') + '\n\nEste es un resumen automático. Revise la campana o la bitácora en la app.';
        MailApp.sendEmail({ to: para, subject: 'JOTA: ' + lista.length + (lista.length === 1 ? ' aviso nuevo' : ' avisos nuevos'), body: cuerpo });
        enviados++;
      }
      lista.forEach(function (r) { actualizar_('notificaciones', r, { enviada: true }); });
    });
    return enviados;
  });
}

// ===================== Respaldo.gs =====================
/**
 * JOTA fase 1 - Respaldo diario (activador 2 a. m.).
 * Copia JOTA_DB a la carpeta parametros.carpeta_respaldo con el nombre JOTA_DB_aaaa-mm-dd.
 * Retención: las 30 copias diarias más recientes + la del día 1 de cada mes (hasta 12).
 */

var PATRON_RESPALDO = /^JOTA_DB_(\d{4})-(\d{2})-(\d{2})$/;

function carpetaRespaldo_() {
  reiniciarCache_();
  var nombre = String(parametros_().carpeta_respaldo || 'JOTA_RESPALDOS').trim() || 'JOTA_RESPALDOS';
  var it = DriveApp.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : DriveApp.createFolder(nombre);
}

function respaldoDiario() {
  var carpeta = carpetaRespaldo_();
  var nombre = 'JOTA_DB_' + hoyISO_();
  if (!carpeta.getFilesByName(nombre).hasNext()) {
    DriveApp.getFileById(ss_().getId()).makeCopy(nombre, carpeta);
  }
  return aplicarRetencion_(carpeta);
}

/** Envía a la papelera las copias que sobran. Devuelve cuántas se borraron. */
function aplicarRetencion_(carpeta) {
  var copias = [];
  var it = carpeta.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed && f.isTrashed()) continue;
    var m = String(f.getName()).match(PATRON_RESPALDO);
    if (m) copias.push({ archivo: f, fecha: m[1] + '-' + m[2] + '-' + m[3], dia: m[3] });
  }
  copias.sort(function (a, b) { return b.fecha.localeCompare(a.fecha); });
  var conservar = {};
  copias.slice(0, 30).forEach(function (c) { conservar[c.fecha] = true; });
  copias.filter(function (c) { return c.dia === '01'; }).slice(0, 12).forEach(function (c) { conservar[c.fecha] = true; });
  var borradas = 0;
  copias.forEach(function (c) {
    if (!conservar[c.fecha]) { c.archivo.setTrashed(true); borradas++; }
  });
  return borradas;
}

// ===================== Setup.gs =====================
/**
 * JOTA fase 1 - Instalación.
 * setup(): crea pestañas faltantes, revisa encabezados (agrega los que falten al final,
 *          nunca borra datos) y siembra parametros/usuarios.
 * instalarActivadores(): correo cada 15 min y respaldo diario a las 2 a. m., sin duplicar.
 * instalar(): las dos cosas más la carpeta de respaldos. Ejecutar una vez desde el editor.
 */

/** Columnas que se guardan como texto plano para que Sheets no las convierta en número o fecha. */
function esColumnaTexto_(h) {
  return h === 'id' || /_id$/.test(h) || h === 'imei' || h === 'serie' || h === 'numero' ||
    h === 'telefono_whatsapp' || h === 'vence' || h === 'periodo' || h === 'clave' || /^fecha/.test(h);
}

function setup() {
  var ss = ss_();
  reiniciarCache_();
  var informe = [];
  Object.keys(ESQUEMA).forEach(function (nombre) {
    var enc = ESQUEMA[nombre];
    var hoja = ss.getSheetByName(nombre);
    if (!hoja) {
      hoja = ss.insertSheet(nombre);
      escribirEncabezados_(hoja, enc, 1);
      informe.push(nombre + ': creada');
      return;
    }
    var ancho = Math.max(hoja.getLastColumn(), 1);
    var actuales = hoja.getRange(1, 1, 1, ancho).getValues()[0].map(function (h) { return String(h).trim(); });
    if (actuales.every(function (h) { return h === ''; })) {
      escribirEncabezados_(hoja, enc, 1);
      informe.push(nombre + ': encabezados escritos');
      return;
    }
    var faltan = enc.filter(function (h) { return actuales.indexOf(h) === -1; });
    var sobran = actuales.filter(function (h) { return h && enc.indexOf(h) === -1; });
    if (faltan.length) {
      var ultima = 0;
      actuales.forEach(function (h, i) { if (h) ultima = i + 1; });
      escribirEncabezados_(hoja, faltan, ultima + 1);
      informe.push(nombre + ': se agregaron al final ' + faltan.join(', '));
    }
    if (sobran.length) informe.push(nombre + ': columnas no reconocidas (se dejan) ' + sobran.join(', '));
    var ordenOk = enc.every(function (h, i) { return actuales[i] === h; });
    if (!faltan.length && !ordenOk) informe.push(nombre + ': orden distinto al del contrato (se acepta; la API lee por encabezado)');
  });

  reiniciarCache_();
  conLock_(function () {
    // parametros: agrega las claves que falten, sin tocar las existentes
    var existentes = {};
    filas_('parametros').forEach(function (r) { existentes[String(r.clave).trim()] = true; });
    var agregadas = [];
    parametrosIniciales_().forEach(function (p) {
      if (!existentes[p[0]]) {
        insertar_('parametros', { clave: p[0], valor: p[1], nota: p[2] });
        agregadas.push(p[0]);
      }
    });
    if (agregadas.length) informe.push('parametros: sembradas ' + agregadas.join(', '));
    // usuarios: solo si está vacía
    // usuarios: agrega los iniciales que falten (por correo); nunca cambia ni borra los existentes
    var yaEstan = {};
    filas_('usuarios').forEach(function (u) { yaEstan[String(u.email).trim().toLowerCase()] = true; });
    var nuevos = 0;
    usuariosIniciales_().forEach(function (u) {
      if (yaEstan[u[0]]) return;
      insertar_('usuarios', { email: u[0], nombre: u[1], rol: u[2], activo: u[3] });
      nuevos++;
    });
    if (nuevos) informe.push('usuarios: sembrados ' + nuevos);
  });
  informe.forEach(function (l) { console.log(l); });
  return informe;
}

function escribirEncabezados_(hoja, enc, colInicio) {
  hoja.getRange(1, colInicio, 1, enc.length).setValues([enc]).setFontWeight('bold');
  hoja.setFrozenRows(1);
  enc.forEach(function (h, i) {
    if (esColumnaTexto_(h)) hoja.getRange(1, colInicio + i, hoja.getMaxRows(), 1).setNumberFormat('@');
  });
}

function instalarActivadores() {
  var existentes = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var creados = [];
  if (existentes.indexOf('enviarCorreoAvisos') === -1) {
    ScriptApp.newTrigger('enviarCorreoAvisos').timeBased().everyMinutes(15).create();
    creados.push('enviarCorreoAvisos');
  }
  if (existentes.indexOf('actualizarTasa') === -1) {
    ScriptApp.newTrigger('actualizarTasa').timeBased().everyMinutes(15).create();
    creados.push('actualizarTasa');
  }
  if (existentes.indexOf('respaldoDiario') === -1) {
    ScriptApp.newTrigger('respaldoDiario').timeBased().atHour(2).everyDays(1).inTimezone(ZONA).create();
    creados.push('respaldoDiario');
  }
  console.log('Activadores creados: ' + (creados.join(', ') || 'ninguno (ya existían)'));
  return creados;
}

/** Ejecutar una vez desde el editor y aceptar los permisos. */
function instalar() {
  var informe = setup();
  carpetaRespaldo_();
  var act = instalarActivadores();
  try { actualizarTasa(); } catch (e) { console.warn('Primera tasa no disponible: ' + e); }
  return { setup: informe, activadores: act };
}

// ===================== Tasa.gs =====================
/**
 * JOTA - Tasa USDT/COP.
 * - actualizarTasa(): activador cada 15 min. Toma el precio de COMPRA de USDT en Binance P2P
 *   (mediana de los 5 anuncios más baratos que aceptan una compra de tasa_monto_referencia pesos);
 *   si Binance falla, usa CoinGecko. Guarda tasa_auto* en parametros y una fila por hora en tasas_dia.
 * - El administrador puede fijar una tasa a mano: vale hasta las 23:59 de ese día y luego vuelve la automática.
 * - tasaVigente_() es la única fuente para el resto del sistema.
 */

var URL_BINANCE_P2P = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';
var URL_COINGECKO = 'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=cop';
var TASA_MIN = 1000, TASA_MAX = 10000;          // fuera de esto, el dato se descarta
var TASA_AUTO_VIEJA_MIN = 90;                    // más vieja que esto se marca como desactualizada

function tasaValida_(v) { return typeof v === 'number' && isFinite(v) && v >= TASA_MIN && v <= TASA_MAX; }

function mediana_(l) {
  var a = l.slice().sort(function (x, y) { return x - y; });
  var m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Precio de compra de USDT en Binance P2P (pesos por USDT), o lanza error. */
function consultarBinanceP2P_() {
  var monto = parametroNum_('tasa_monto_referencia', 5000000);
  var resp = UrlFetchApp.fetch(URL_BINANCE_P2P, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ asset: 'USDT', fiat: 'COP', tradeType: 'BUY', page: 1, rows: 10, payTypes: [], publisherType: null, transAmount: String(monto) })
  });
  if (resp.getResponseCode() !== 200) throw new Error('Binance respondió ' + resp.getResponseCode());
  var d = JSON.parse(resp.getContentText());
  var precios = (d && d.data || []).map(function (a) { return Number(a && a.adv && a.adv.price); }).filter(tasaValida_);
  if (precios.length < 3) throw new Error('Binance devolvió ' + precios.length + ' anuncios válidos');
  return { valor: Math.round(mediana_(precios.slice(0, 5)) * 100) / 100, fuente: 'Binance P2P', detalle: 'compra de USDT, mediana de ' + Math.min(5, precios.length) + ' anuncios que aceptan ' + formatoPesos_(monto) };
}

function consultarCoingecko_() {
  var resp = UrlFetchApp.fetch(URL_COINGECKO, { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw new Error('CoinGecko respondió ' + resp.getResponseCode());
  var v = Number(JSON.parse(resp.getContentText()).tether.cop);
  if (!tasaValida_(v)) throw new Error('CoinGecko dio un valor fuera de rango: ' + v);
  return { valor: Math.round(v * 100) / 100, fuente: 'CoinGecko', detalle: 'precio de mercado de USDT (respaldo: Binance no respondió)' };
}

/** Cambia (o crea) una clave de parametros. Dentro de conLock_(). */
function fijarParametro_(clave, valor, nota) {
  var fila = buscar_('parametros', 'clave', clave);
  if (fila) actualizar_('parametros', fila, { valor: valor });
  else insertar_('parametros', { clave: clave, valor: valor, nota: nota || '' });
}

/** Activador cada 15 minutos. Devuelve la tasa guardada o null si ninguna fuente respondió. */
function actualizarTasa() {
  reiniciarCache_();
  var t = null, fallos = [];
  [consultarBinanceP2P_, consultarCoingecko_].some(function (f) {
    try { t = f(); return true; } catch (e) { fallos.push(String(e && e.message || e)); return false; }
  });
  if (!t) { console.warn('Tasa no actualizada: ' + fallos.join(' | ')); return null; }
  return conLock_(function () {
    var ahora = ahoraISO_();
    fijarParametro_('tasa_auto', t.valor, 'Última tasa automática (no editar: la escribe actualizarTasa)');
    fijarParametro_('tasa_auto_fuente', t.fuente, 'De dónde salió tasa_auto');
    fijarParametro_('tasa_auto_fecha', ahora, 'Cuándo se tomó tasa_auto');
    fijarParametro_('tasa_auto_detalle', t.detalle, '');
    fijarParametro_('tasa_usdt_hoy', tasaVigente_().valor, 'Tasa vigente (copia para leer en la hoja; la calcula el sistema)');
    // historial: una fila por hora como máximo
    var hist = filas_('tasas_dia');
    var ultima = hist.length ? String(hist[hist.length - 1].fecha) : '';
    if (ultima.slice(0, 13) !== ahora.slice(0, 13)) {
      insertar_('tasas_dia', { fecha: ahora, tasa_usdt_hoy: t.valor, trm: '', fuente: t.fuente, usuario: 'automático' });
    }
    return t;
  });
}

function minutosEntre_(desdeISO, hastaISO) {
  var a = new Date(String(desdeISO).replace(' ', 'T') + ':00'), b = new Date(String(hastaISO).replace(' ', 'T') + ':00');
  return isNaN(a) || isNaN(b) ? null : Math.round((b - a) / 60000);
}

/** {valor, fuente, fecha, manual, vence?, desactualizada, auto:{valor,fuente,fecha}} */
function tasaVigente_() {
  var p = parametros_(), ahora = ahoraISO_();
  var auto = { valor: num_(p.tasa_auto), fuente: String(p.tasa_auto_fuente || ''), fecha: celdaATexto_(p.tasa_auto_fecha) || '', detalle: String(p.tasa_auto_detalle || '') };
  var manual = num_(p.tasa_manual), vence = String(celdaATexto_(p.tasa_manual_vence) || '');
  if (tasaValida_(manual) && vence && ahora <= vence) {
    return { valor: manual, fuente: 'Manual', fecha: String(celdaATexto_(p.tasa_manual_fecha) || ''), usuario: String(p.tasa_manual_usuario || ''), manual: true, vence: vence, desactualizada: false, auto: auto };
  }
  if (tasaValida_(auto.valor)) {
    var min = minutosEntre_(auto.fecha, ahora);
    return { valor: auto.valor, fuente: auto.fuente, fecha: auto.fecha, detalle: auto.detalle, manual: false, desactualizada: min === null || min > TASA_AUTO_VIEJA_MIN, auto: auto };
  }
  return { valor: num_(p.tasa_usdt_hoy), fuente: 'Parámetro fijo', fecha: '', manual: false, desactualizada: true, auto: auto };
}

/** getTasa → tasa vigente + últimas 48 lecturas del historial. */
function accionGetTasa_() {
  var t = tasaVigente_();
  t.historial = filas_('tasas_dia').slice(-48).reverse().map(function (r) {
    return { fecha: celdaATexto_(r.fecha), valor: num_(r.tasa_usdt_hoy), fuente: r.fuente, usuario: r.usuario };
  });
  return t;
}

/** fijarTasaManual {valor} (solo admin): vale hasta las 23:59 de hoy. */
function accionFijarTasaManual_(data, usuario) {
  var v = num_(data && data.valor);
  if (!tasaValida_(v)) throw err_('VALIDATION', 'Escriba una tasa entre ' + formatoPesos_(TASA_MIN) + ' y ' + formatoPesos_(TASA_MAX) + ' pesos por USDT.');
  return conLock_(function () {
    var antes = tasaVigente_();
    var ahora = ahoraISO_(), vence = hoyISO_() + ' 23:59';
    fijarParametro_('tasa_manual', v, 'Tasa fijada a mano por el administrador');
    fijarParametro_('tasa_manual_vence', vence, 'Hasta cuándo vale tasa_manual');
    fijarParametro_('tasa_manual_fecha', ahora, '');
    fijarParametro_('tasa_manual_usuario', usuario.email, '');
    fijarParametro_('tasa_usdt_hoy', v, 'Tasa vigente (copia para leer en la hoja; la calcula el sistema)');
    insertar_('tasas_dia', { fecha: ahora, tasa_usdt_hoy: v, trm: '', fuente: 'manual', usuario: usuario.email });
    registrarBitacora_(usuario.email, 'fijarTasaManual', 'parametros', 'tasa_manual', { tasa: antes.valor, fuente: antes.fuente }, { tasa: v, vence: vence });
    return tasaVigente_();
  });
}

/** quitarTasaManual (solo admin): vuelve a la automática. */
function accionQuitarTasaManual_(data, usuario) {
  return conLock_(function () {
    var antes = tasaVigente_();
    if (!antes.manual) throw err_('VALIDATION', 'No hay una tasa manual activa.');
    fijarParametro_('tasa_manual_vence', '', '');
    var ahora = tasaVigente_();
    fijarParametro_('tasa_usdt_hoy', ahora.valor, 'Tasa vigente (copia para leer en la hoja; la calcula el sistema)');
    registrarBitacora_(usuario.email, 'quitarTasaManual', 'parametros', 'tasa_manual', { tasa: antes.valor, fuente: 'Manual' }, { tasa: ahora.valor, fuente: ahora.fuente });
    return ahora;
  });
}

// ===================== Util.gs =====================
/**
 * JOTA fase 1 - Utilidades: errores, fechas, números y textos.
 */

/** Crea un error de la API con código del contrato (AUTH|FORBIDDEN|VALIDATION|CONFLICT|INTERNAL). */
function err_(code, mensaje) {
  var e = new Error(mensaje);
  e.apiCode = code;
  return e;
}

function ahora_() {
  if (RELOJ_ !== null && RELOJ_ !== undefined && RELOJ_ !== '') return new Date(RELOJ_);
  return new Date();
}

/** 'yyyy-mm-dd hh:mm' en hora de Bogotá. */
function ahoraISO_() {
  return Utilities.formatDate(ahora_(), ZONA, 'yyyy-MM-dd HH:mm');
}

/** 'yyyy-mm-dd' en hora de Bogotá. */
function hoyISO_() {
  return Utilities.formatDate(ahora_(), ZONA, 'yyyy-MM-dd');
}

function esFecha_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

/** Normaliza un valor de celda leído de la hoja. Las fechas se vuelven texto ISO. */
function celdaATexto_(v) {
  if (esFecha_(v)) {
    var hm = Utilities.formatDate(v, ZONA, 'HH:mm');
    return Utilities.formatDate(v, ZONA, hm === '00:00' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm');
  }
  return v;
}

/** Devuelve la parte 'yyyy-mm-dd' de un texto de fecha, o null si no es válida. */
function soloFecha_(v) {
  v = celdaATexto_(v);
  if (v === null || v === undefined) return null;
  var m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  var mes = Number(m[2]), dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return m[1] + '-' + m[2] + '-' + m[3];
}

/** Días completos entre una fecha ISO y hoy (Bogotá). null si no hay fecha válida. Nunca negativo. */
function diasDesde_(fecha) {
  var f = soloFecha_(fecha);
  if (!f) return null;
  var a = f.split('-'), b = hoyISO_().split('-');
  var d = Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000);
  return d < 0 ? 0 : d;
}

function num_(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  var s = String(v).replace(/[$\s]/g, '');
  // "1.234.567" o "1,234,567" como pesos enteros
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  var n = Number(s);
  return isNaN(n) ? 0 : n;
}

function pesos_(v) { return Math.round(num_(v)); }

function vacio_(v) { return v === null || v === undefined || String(v).trim() === ''; }

function bool_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  var s = String(v).trim().toLowerCase();
  return s === 'true' || s === 'verdadero' || s === 'si' || s === 'sí' || s === '1' || s === 'x';
}

/** Minúsculas, sin tildes, sin espacios extra. */
function norm_(s) {
  if (s === null || s === undefined) return '';
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** IMEI o número de serie: sin espacios ni guiones, en mayúsculas. */
function normImei_(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\s\-.]/g, '').toUpperCase();
}

function formatoPesos_(n) {
  var s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-$' : '$') + s;
}

/** Quita llaves sensibles a cualquier profundidad (para el asistente). */
function quitarSensibles_(x) {
  if (Array.isArray(x)) return x.map(quitarSensibles_);
  if (x && typeof x === 'object' && !esFecha_(x)) {
    var o = {};
    Object.keys(x).forEach(function (k) {
      if (CLAVES_SENSIBLES.indexOf(k) === -1) o[k] = quitarSensibles_(x[k]);
    });
    return o;
  }
  return x;
}
