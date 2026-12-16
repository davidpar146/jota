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
