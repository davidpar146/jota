/**
 * JOTA - Conteo de una bodega (inventario físico): lo que de verdad hay contra lo que dice la app.
 * Se cuenta con el celular; al terminar, aquí se compara con el inventario de ese momento y queda guardado.
 * Contar nunca cambia el inventario: cada diferencia se arregla con lo de siempre (trasladar, recibir, dar de baja).
 */

function accionesConteos_() {
  return {
    guardarConteo: { fn: accionGuardarConteo_, roles: AMBOS },
    getConteo: { fn: accionGetConteo_, roles: AMBOS },
    listarConteos: { fn: accionListarConteos_, roles: AMBOS },
    buscarCodigos: { fn: accionBuscarCodigos_, roles: AMBOS },
    anularConteo: { fn: accionAnularConteo_, roles: SOLO_ADMIN }
  };
}

var CONTEOS_MAX = 5000; // equipos por conteo
var CONTEOS_CELDA_MAX = 45000; // una celda de la hoja admite 50.000 letras

/** Un código como lo leen la cámara y los lectores: solo letras y números. */
function conteosLimpio_(v) { return normImei_(v).replace(/[^0-9A-Z]/g, ''); }

/** El código con que se nombra un equipo: su IMEI o, si no lo tiene escrito, su serial o el que se leyó. */
function conteosCodigoDe_(eq, leido) { return String(vacio_(eq.imei) ? eq.serie || '' : eq.imei) || leido || 'Sin IMEI'; }

/** Lo que hace falta para reconocer un código y decir dónde está ese equipo. `de(codigo)`: IMEI 1, IMEI 2, serial (con o sin la S de Apple) o EID → equipo o null. */
function conteosContexto_(bodegaId) {
  var terceros = mapa_('terceros'), codigos = Object.create(null);
  // Si dos tienen el mismo, vale el que se espera en la bodega que se cuenta y, si no, el que está en el inventario
  function rango(eq) { return bodegaId && conteosEspera_(eq, bodegaId) ? 3 : esActivo_(eq) ? 2 : estadoEquipo_(eq.estado) === 'anulado' ? 0 : 1; }
  filas_('equipos').forEach(function (eq) {
    ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) {
      var v = conteosLimpio_(eq[k]);
      if (v && (!codigos[v] || rango(eq) > rango(codigos[v]))) codigos[v] = eq;
    });
  });
  return {
    equipos: mapa_('equipos'), productos: mapa_('productos'), bodegas: mapa_('bodegas'),
    nombreDe: function (id) { return terceros[String(id)] ? String(terceros[String(id)].nombre) : ''; },
    de: function (c) { return codigos[c] || codigos['S' + c] || null; }
  };
}

/** ¿La app dice que está en esa bodega? Lo que está en servicio técnico no se espera ahí: lo tiene el técnico. */
function conteosEspera_(eq, bodegaId) {
  var e = estadoEquipo_(eq.estado);
  return String(eq.bodega_id) === String(bodegaId) && (e === 'disponible' || e === 'consignado');
}

/** ¿No está en el inventario? Nunca se registró, o se eliminó porque era un error. */
function conteosNoExiste_(eq) { return !eq || estadoEquipo_(eq.estado) === 'anulado'; }

/** Lo que la app dice de un equipo, en palabras: 'En BODEGA DOS', 'Vendido a CLIENTE UNO · factura 0012'… */
function conteosDice_(eq, cx) {
  if (!eq) return 'No está en el inventario';
  var e = estadoEquipo_(eq.estado), b = cx.bodegas[String(eq.bodega_id)], venta;
  if (e === 'anulado') return 'Se eliminó del inventario por estar mal registrado';
  if (e === 'baja') return 'Dado de baja';
  if (e === 'reparacion') return 'En servicio técnico';
  if (e === 'vendido') {
    venta = equiposVentaDe_(eq, cx.nombreDe);
    return 'Vendido' + (venta && venta.cliente ? ' a ' + venta.cliente : '') + (venta && venta.numero ? ' · factura ' + venta.numero : '');
  }
  if (e === 'consignado') return 'En consignación' + (b ? ' con ' + (cx.nombreDe(b.tercero_id) || b.nombre) : '');
  return 'En ' + (b ? b.nombre : 'otra bodega');
}

/** Los datos con que se reconoce un equipo, con las mismas llaves de listarEquipos. Sin equipo, solo el código que se leyó. */
function conteosFicha_(codigo, eq, cx) {
  var p = eq ? cx.productos[String(eq.producto_id)] : null;
  return { id: eq ? eq.id : '', imei: eq ? conteosCodigoDe_(eq, codigo) : codigo, producto: eq ? nombreProducto_(p) || 'Equipo' : '', color: eq ? colorDe_(eq, p) : '' };
}

/** Códigos que mandó la app, limpios y sin repetir. Lo que no sea texto o número se ignora. */
function conteosCodigos_(lista, max) {
  var vistos = Object.create(null), out = [];
  (Array.isArray(lista) ? lista : []).forEach(function (x) {
    var c = typeof x === 'string' || typeof x === 'number' ? conteosLimpio_(x).slice(0, 40) : '';
    if (c && !vistos[c]) { vistos[c] = true; out.push(c); }
  });
  if (out.length > max) throw err_('VALIDATION', 'Son demasiados equipos para un solo conteo (máximo ' + max + ').');
  return out;
}

/** buscarCodigos {codigos: [máx. 500]} → qué dice la app de cada uno: [{codigo, id, imei, producto, color, dice, no_existe}] */
function accionBuscarCodigos_(data) {
  var codigos = conteosCodigos_((data || {}).codigos, 500), cx = conteosContexto_();
  return codigos.map(function (c) {
    var eq = cx.de(c);
    return Object.assign({ codigo: c, dice: conteosDice_(eq, cx), no_existe: conteosNoExiste_(eq) }, conteosFicha_(c, eq, cx));
  });
}

/**
 * guardarConteo {bodega_id, codigos: [lo que se leyó], estaban: [ids que había al empezar], inicio: 'aaaa-mm-dd hh:mm:ss'} → el mismo detalle de getConteo.
 * Se compara con el inventario de este momento. Lo que cambió mientras se contaba (se vendió, se trasladó, llegó) va en su propia lista: ni falta ni sobra.
 */
function accionGuardarConteo_(data, usuario) {
  data = data || {};
  var codigos = conteosCodigos_(data.codigos, CONTEOS_MAX), estaban = Object.create(null);
  var inicio = typeof data.inicio === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(data.inicio) ? data.inicio : '';
  (Array.isArray(data.estaban) ? data.estaban : []).forEach(function (id) { if (typeof id === 'string') estaban[id] = true; });
  return conLock_(function () {
    var b = buscar_('bodegas', 'id', String(data.bodega_id || '').trim());
    if (!equiposBodegaActiva_(b)) throw err_('VALIDATION', 'Esa bodega no existe o está eliminada. Elija otra.');
    var cx = conteosContexto_(b.id), leidos = Object.create(null), contados = 0, estan = 0, faltan = [], sobran = [], cambios = [], entradas = null;
    codigos.forEach(function (c) {
      var eq = cx.de(c);
      if (eq && leidos[eq.id]) return; // el mismo equipo leído por su IMEI 2 o su serial
      if (eq) leidos[eq.id] = true;
      contados++;
      if (eq && conteosEspera_(eq, b.id)) estan++;
      else (eq && estaban[eq.id] ? cambios : sobran).push({ imei: eq ? conteosCodigoDe_(eq, c) : c, eq: eq });
    });
    filas_('equipos').forEach(function (eq) {
      if (leidos[eq.id]) return;
      var x = { imei: conteosCodigoDe_(eq), eq: eq };
      if (!conteosEspera_(eq, b.id)) { if (estaban[eq.id]) cambios.push(x); return; }
      if (!estaban[eq.id] && inicio) {
        entradas = entradas || conteosEntradas_(b.id, inicio);
        if (entradas[eq.id]) { x.dice = 'Llegó mientras se contaba'; cambios.push(x); return; }
      }
      faltan.push(x);
    });
    var habia = estan + faltan.length;
    if (habia && !contados) throw err_('VALIDATION', 'Todavía no ha contado ningún equipo de ' + b.nombre + '.');
    // La respuesta se perdió y se volvió a mandar el mismo conteo: ya está guardado
    var ya = inicio ? filas_('conteos').filter(function (c) {
      return !anulado_(c) && String(c.inicio) === inicio && String(c.bodega_id) === String(b.id) && c.usuario === usuario.email && num_(c.contados) === contados;
    })[0] : null;
    if (ya) return conteosDetalle_(ya, usuario);

    var nombre = function (x) { return nombreEquipo_(x.eq, cx.productos[String(x.eq.producto_id)]) || 'Equipo'; };
    faltan.sort(function (x, y) { return nombre(x).localeCompare(nombre(y)) || x.imei.localeCompare(y.imei); });
    var fila = { id: '', fecha: ahoraISO_(), bodega_id: b.id, inicio: inicio, habia: habia, contados: contados, faltaron: faltan.length, sobraron: sobran.length, usuario: usuario.email, anulado: false, anulado_motivo: '' };
    [['faltantes', faltan], ['sobrantes', sobran], ['cambios', cambios]].forEach(function (g) {
      fila[g[0]] = g[1].map(function (x) { return x.imei + ' · ' + (g[1] === faltan ? nombre(x) : x.dice || conteosDice_(x.eq, cx)); }).join('\n');
      fila[g[0] + '_ids'] = g[1].map(function (x) { return x.eq ? x.eq.id : ''; }).join(',');
      if (fila[g[0]].length > CONTEOS_CELDA_MAX) throw err_('VALIDATION', 'Hay demasiadas diferencias (' + (faltan.length + sobran.length) + '). Revise que haya elegido la bodega correcta.');
    });
    fila.id = siguienteId_('CT');
    var c = insertar_('conteos', fila), dicho = conteosResultado_(c);
    registrarBitacora_(usuario.email, 'guardarConteo', 'conteos', c.id, null, { Resultado: dicho, 'No se encontraron': faltan.map(function (x) { return x.eq.id; }) });
    avisarSiAsistente_(usuario, 'conteo', 'contó ' + b.nombre + '. ' + dicho + (faltan.length ? '. No se encontró: ' + faltan.slice(0, 5).map(function (x) { return nombre(x) + ' (' + x.imei + ')'; }).join(', ') +
      (faltan.length > 5 ? ' y ' + (faltan.length - 5) + ' más' : '') : ''), 'conteos', c.id);
    return conteosDetalle_(c, usuario);
  });
}

/** Equipos que entraron a la bodega desde que se empezó a contar: {equipo_id: true}. */
function conteosEntradas_(bodegaId, inicio) {
  var m = Object.create(null), desde = inicio.slice(0, 16);
  filas_('movimientos_inventario').forEach(function (x) { if (String(x.bodega_destino) === String(bodegaId) && String(x.fecha) >= desde) m[x.equipo_id] = true; });
  return m;
}

/** 'Debía haber 12: están 9, faltan 3 y sobra 1' · 'Debía haber 12 y están todos' */
function conteosResultado_(c) {
  var habia = num_(c.habia), faltan = num_(c.faltaron), sobran = num_(c.sobraron), estan = habia - faltan, dif = [];
  if (faltan) dif.push((estan === 1 ? 'está 1' : 'están ' + estan) + ', ' + (faltan === 1 ? 'falta 1' : 'faltan ' + faltan));
  if (sobran) dif.push(sobran === 1 ? 'sobra 1' : 'sobran ' + sobran);
  return 'Debía haber ' + habia + (faltan || !habia ? '' : habia === 1 ? ' y está' : ' y están todos') + (dif.length ? ': ' + dif.join(' y ') : '');
}

function conteosFormato_(c, bodegas, admin) {
  var b = bodegas[String(c.bodega_id)], o = {
    id: c.id, fecha: String(c.fecha || ''), inicio: String(c.inicio || ''), bodega_id: c.bodega_id, bodega: b ? b.nombre : '', usuario: nombreUsuario_(c.usuario),
    habia: num_(c.habia), contados: num_(c.contados), faltaron: num_(c.faltaron), sobraron: num_(c.sobraron), anulado: anulado_(c)
  };
  if (admin) o.anulado_motivo = String(c.anulado_motivo || '');
  return o;
}

/** listarConteos {bodega_id?} → del más reciente al más viejo, con los anulados marcados. */
function accionListarConteos_(data, usuario) {
  var de = (data || {}).bodega_id, bodegas = mapa_('bodegas');
  return filas_('conteos').filter(function (c) { return !de || String(c.bodega_id) === String(de); })
    .map(function (c) { return conteosFormato_(c, bodegas, usuario.rol === 'admin'); }).reverse();
}

/** getConteo {id} */
function accionGetConteo_(data, usuario) { return conteosDetalle_(exigir_('conteos', (data || {}).id, 'el conteo'), usuario); }

/** Si esa bodega se volvió a contar después, lo que quedó sin encontrar y lo que sobró en el último conteo: {dia, faltan: {id: true}, sobran: {id o código: true}}. Si no, null. */
function conteosPosterior_(c) {
  var ultimo = anulado_(c) ? null : conteosUltimos_()[String(c.bodega_id)];
  if (!ultimo || ultimo.id === c.id) return null;
  var f = buscar_('conteos', 'id', ultimo.id), r = { dia: fechaTexto_(f.fecha), faltan: Object.create(null), sobran: Object.create(null) };
  function anotar(en, lista) { lista.forEach(function (x) { if (x) en[x] = true; }); }
  anotar(r.faltan, (f.faltantes_ids + ',' + f.cambios_ids).split(','));
  anotar(r.sobran, (f.sobrantes_ids + ',' + f.cambios_ids).split(',').concat(String(f.sobrantes || '').split('\n').map(function (l) { return l.split(' · ')[0]; })));
  return r;
}

/**
 * Un conteo con cada diferencia y cómo está hoy ese equipo: faltantes [{id, imei, producto, color, hoy, resuelto}] · sobrantes [{…, dice (lo que decía la app al contar), trasladar (se puede
 * traer con trasladarEquipos), recibir (no existe: se puede registrar)}] · cambios [{…, dice, hoy}]. El administrador ve además cuánto costó lo que sigue faltando.
 * Si la bodega se volvió a contar manda el último conteo: lo que ahí ya no faltó, o ya no sobró, sale resuelto. Y también el que faltaba si después se supo que uno de los códigos leídos era suyo.
 */
function conteosDetalle_(c, usuario) {
  var cx = conteosContexto_(c.bodega_id), luego = conteosPosterior_(c), leido = Object.create(null), b = cx.bodegas[String(c.bodega_id)], admin = usuario.rol === 'admin', propia = equiposBodegaSirve_(b), o = conteosFormato_(c, cx.bodegas, admin), costo = 0, sinCosto = 0;
  function lista(campo, completar) {
    var ids = String(c[campo + '_ids'] || '').split(',');
    return String(c[campo] || '').split('\n').filter(String).map(function (linea, i) {
      var n = linea.indexOf(' · '), imei = n < 0 ? linea : linea.slice(0, n), eq = cx.equipos[ids[i]] || null;
      if (conteosNoExiste_(eq)) eq = cx.de(imei) || eq; // se recibió después
      var x = Object.assign(conteosFicha_(imei, eq, cx), { imei: imei, hoy: conteosDice_(eq, cx) });
      completar(x, eq, n < 0 ? '' : linea.slice(n + 3));
      return x;
    });
  }
  o.consignacion = !!b && tipoBodega_(b.tipo) === 'consignacion';
  o.sobrantes = lista('sobrantes', function (x, eq, dice) {
    x.dice = dice;
    x.resuelto = !!eq && conteosEspera_(eq, c.bodega_id);
    if (x.resuelto) leido[eq.id] = x.imei;
    else if (luego && !luego.sobran[x.id] && !luego.sobran[x.imei]) { x.resuelto = true; x.hoy += ' · ya no sobró en el conteo del ' + luego.dia; }
    x.trasladar = propia && !x.resuelto && !!eq && estadoEquipo_(eq.estado) === 'disponible';
    x.recibir = propia && !x.resuelto && conteosNoExiste_(eq);
  });
  o.faltantes = lista('faltantes', function (x, eq) {
    x.resuelto = !eq || !conteosEspera_(eq, c.bodega_id);
    if (!x.resuelto && leido[eq.id]) { x.resuelto = true; x.hoy += ' · sí estaba: se leyó como ' + leido[eq.id]; }
    else if (!x.resuelto && luego && !luego.faltan[eq.id]) { x.resuelto = true; x.hoy += ' · ya no faltó en el conteo del ' + luego.dia; }
    if (!admin || !eq) return;
    x.costo_total = costoConocido_(eq);
    if (x.resuelto) return;
    if (x.costo_total === null) sinCosto++; else costo += x.costo_total;
  });
  o.cambios = lista('cambios', function (x, eq, dice) { x.dice = dice; });
  if (admin) { o.costo_faltantes = costo; o.sin_costo = sinCosto; }
  return o;
}

/** anularConteo {id, motivo} (admin): queda en el historial como anulado y deja de ser el último de su bodega. */
function accionAnularConteo_(data, usuario) {
  data = data || {};
  var motivo = textoDato_(data.motivo, 200);
  if (!motivo) throw err_('VALIDATION', 'Escriba por qué anula el conteo.');
  return conLock_(function () {
    var c = exigir_('conteos', data.id, 'el conteo');
    if (anulado_(c)) throw err_('CONFLICT', 'Ese conteo ya estaba anulado.');
    actualizar_('conteos', c, { anulado: true, anulado_motivo: motivo });
    registrarBitacora_(usuario.email, 'anularConteo', 'conteos', c.id, { Resultado: conteosResultado_(c) }, { Resultado: conteosResultado_(c), motivo: motivo });
    return conteosDetalle_(c, usuario);
  });
}

/** Último conteo sin anular de cada bodega, para listarBodegas: bodega_id → {id, fecha, dias, faltaron, sobraron}. */
function conteosUltimos_() {
  var m = Object.create(null);
  filas_('conteos').forEach(function (c) {
    if (!anulado_(c)) m[String(c.bodega_id)] = { id: c.id, fecha: String(c.fecha || ''), dias: diasDesde_(c.fecha), faltaron: num_(c.faltaron), sobraron: num_(c.sobraron) };
  });
  return m;
}
