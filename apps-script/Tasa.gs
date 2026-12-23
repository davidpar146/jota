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
    var ultima = '';
    desdeElFinal_('tasas_dia', 5, function (r) { ultima = String(r.fecha); return false; });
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

/** Una fecha guardada en Parámetros, como texto: la hoja la puede devolver como fecha, como número de serie o como alguien la haya escrito. */
function tasaFecha_(v) { return String(fechaEscrita_(celdaATexto_(v)) || ''); }

/** {valor, fuente, fecha, manual, vence?, desactualizada, auto:{valor,fuente,fecha}} */
function tasaVigente_() {
  var p = parametros_(), ahora = ahoraISO_();
  var auto = { valor: num_(p.tasa_auto), fuente: String(p.tasa_auto_fuente || ''), fecha: tasaFecha_(p.tasa_auto_fecha), detalle: String(p.tasa_auto_detalle || '') };
  var manual = num_(p.tasa_manual), vence = tasaFecha_(p.tasa_manual_vence);
  if (tasaValida_(manual) && vence && ahora <= vence) {
    return { valor: manual, fuente: 'Manual', fecha: tasaFecha_(p.tasa_manual_fecha), usuario: String(p.tasa_manual_usuario || ''), manual: true, vence: vence, desactualizada: false, auto: auto };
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
  t.historial = [];
  desdeElFinal_('tasas_dia', 60, function (r) {
    t.historial.push({ fecha: celdaATexto_(r.fecha), valor: num_(r.tasa_usdt_hoy), fuente: r.fuente, usuario: nombreUsuario_(r.usuario) });
    return t.historial.length < 48;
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
    revalorarEstimados_(usuario);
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
    revalorarEstimados_(usuario);
    return ahora;
  });
}
