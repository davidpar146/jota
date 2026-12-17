/* Backend SIMULADO para el modo demostración (API_URL vacío).
 * Implementa las acciones de la fase 1 de CONTRATO_FASE1.md con las mismas formas de respuesta,
 * incluidos los errores AUTH, FORBIDDEN, VALIDATION y CONFLICT. Todo vive en memoria
 * (con copia en sessionStorage, clave "jota_demo_estado", para sobrevivir a una recarga). */
(function () {
  'use strict';

  var USUARIOS = {
    'imaxxcell880@gmail.com': { nombre: 'Administrador', rol: 'admin' },
    'cfcordoba15@gmail.com': { nombre: 'Asistente', rol: 'asistente' }
  };
  var EMAIL_ADMIN = 'imaxxcell880@gmail.com';
  var CLAVE = 'jota_demo_estado';
  var SESIONES = 'jota_demo_sesiones';
  var ADMIN_SOLO = { crearBodega: 1, eliminarBodega: 1, getNotificaciones: 1, marcarLeidas: 1, getBitacora: 1, fijarTasaManual: 1, quitarTasaManual: 1 };
  var VIVOS = { disponible: 1, consignado: 1, reparacion: 1 };

  var E = null;           // estado
  var sesiones = {};      // token -> {email, rol}
  var cargaPromesa = null;

  function err(code, error) { return { ok: false, code: code, error: error }; }
  function ok(data) { return { ok: true, data: data }; }
  function copia(x) { return x === undefined ? null : JSON.parse(JSON.stringify(x)); }
  function bool(v) { return !(v === false || v === 'FALSE' || v === 'false' || v === 0); }
  function txt(v) { return v === null || v === undefined ? '' : String(v); }
  function ahora() { return window.U ? U.ahoraISO() : new Date().toISOString().slice(0, 16).replace('T', ' '); }
  function sig(prefijo) {
    E.contadores[prefijo] = (E.contadores[prefijo] || 0) + 1;
    var n = String(E.contadores[prefijo]);
    while (n.length < 6) n = '0' + n;
    return prefijo + '-' + n;
  }
  function maxId(lista, prefijo) {
    var m = 0;
    (lista || []).forEach(function (x) {
      var r = new RegExp('^' + prefijo + '-(\\d+)$').exec(txt(x.id));
      if (r) m = Math.max(m, parseInt(r[1], 10));
    });
    return m;
  }

  function normalizar(d) {
    var est = {
      bodegas: (d.bodegas || []).map(function (b) {
        var tipo = String(b.tipo || 'propia').toLowerCase();
        if (tipo.indexOf('consig') === 0) tipo = 'consignacion'; else tipo = 'propia';
        return { id: txt(b.id), nombre: txt(b.nombre), tipo: tipo, tercero_id: txt(b.tercero_id), activa: bool(b.activa === undefined ? true : b.activa) };
      }),
      equipos: (d.equipos || []).map(function (e) {
        var estado = String(e.estado || 'disponible').toLowerCase();
        if (estado === 'en_reparacion' || estado === 'reparación') estado = 'reparacion';
        if (estado === 'consignacion' || estado === 'en_consignacion') estado = 'consignado';
        return {
          id: txt(e.id), imei: txt(e.imei).toUpperCase(), producto: txt(e.producto || e.producto_texto), color: txt(e.color),
          procedencia: txt(e.procedencia).toLowerCase(), bateria_pct: e.bateria_pct === undefined ? null : e.bateria_pct,
          bodega_id: txt(e.bodega_id), estado: estado, fecha_ingreso: txt(e.fecha_ingreso),
          costo_total: e.costo_total !== undefined && e.costo_total !== null && e.costo_total !== '' ? Number(e.costo_total) : (e.costo_cop ? Number(e.costo_cop) : null),
          proveedor_id: txt(e.proveedor_id), nota: txt(e.nota)
        };
      }),
      terceros: (d.terceros || []).map(function (t) {
        return { id: txt(t.id), nombre: txt(t.nombre || t.nombre_normalizado), tipo: txt(t.tipo || t.roles).replace(/\|/g, ','), nivel_precio: txt(t.nivel_precio), ciudad: txt(t.ciudad) };
      }),
      cartera: copia(d.cartera || []),
      consignaciones: copia(d.consignaciones || []),
      movimientos: [],
      bitacora: [],
      notificaciones: [],
      contadores: {}
    };
    var porImei = {};
    est.equipos.forEach(function (e) { porImei[e.imei] = e.id; });
    (d.movimientos || []).forEach(function (m, i) {
      var eqId = m.equipo_id || porImei[txt(m.imei).toUpperCase()];
      if (!eqId) return;
      est.movimientos.push({ id: m.id || ('MI-D' + i), fecha: txt(m.fecha), equipo_id: eqId, tipo: txt(m.tipo), origen: txt(m.origen), destino: txt(m.destino), usuario: txt(m.usuario) });
    });
    est.contadores = { EQ: maxId(est.equipos, 'EQ'), BO: maxId(est.bodegas, 'BO'), MI: 0, BI: 0, NO: 0 };
    est.bitacora.push({ id: 'BI-000000', fecha: (d.generado || '') + ' 00:00', usuario: 'migracion', accion: 'migracion', tabla: '—', ref_id: '', detalle: 'Carga inicial de datos de demostración (' + est.equipos.length + ' equipos)' });
    return est;
  }

  function guardar() { try { sessionStorage.setItem(CLAVE, JSON.stringify(E)); sessionStorage.setItem(SESIONES, JSON.stringify(sesiones)); } catch (e) { /* sin espacio */ } }

  function cargar() {
    if (cargaPromesa) return cargaPromesa;
    cargaPromesa = (function () {
      try {
        var g = sessionStorage.getItem(CLAVE);
        if (g) { E = JSON.parse(g); sesiones = JSON.parse(sessionStorage.getItem(SESIONES) || '{}'); return Promise.resolve(); }
      } catch (e) { /* se recarga */ }
      function traer(url) {
        return fetch(url, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(url); return r.json(); });
      }
      // Primero los datos locales (reales, nunca se publican); si no existen, los ficticios.
      // Solo se intentan en el propio computador (localhost): en GitHub Pages ese archivo no existe.
      var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
      return (local ? traer('demo-data.local.json') : Promise.reject()).catch(function () { return traer('demo-data.json'); })
        .catch(function () { return { bodegas: [], equipos: [], terceros: [], cartera: [], consignaciones: [] }; })
        .then(function (d) { E = normalizar(d); E.origen = d._nota || ''; guardar(); });
    })();
    return cargaPromesa;
  }

  function reiniciar() {
    try { sessionStorage.removeItem(CLAVE); sessionStorage.removeItem(SESIONES); } catch (e) { /* nada */ }
    E = null; sesiones = {}; cargaPromesa = null;
    return cargar();
  }

  // ---------- ayudas de dominio ----------
  function bodega(id) { for (var i = 0; i < E.bodegas.length; i++) if (E.bodegas[i].id === id) return E.bodegas[i]; return null; }
  function equipoPorImei(imei) {
    var c = txt(imei).toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (!c) return null;
    for (var i = 0; i < E.equipos.length; i++) {
      var e = E.equipos[i];
      if (e.estado !== 'anulado' && (e.imei === c || e.imei2 === c || e.serie === c || e.eid === c)) return e;
    }
    return null;
  }
  function unidades(bodId) { return E.equipos.filter(function (e) { return e.bodega_id === bodId && VIVOS[e.estado]; }).length; }
  function vistaEquipo(e, rol) {
    var b = bodega(e.bodega_id);
    var v = { id: e.id, imei: e.imei, producto: e.producto, procedencia: e.procedencia, bateria_pct: e.bateria_pct, bodega_id: e.bodega_id, bodega: b ? b.nombre : '(sin bodega)', estado: e.estado, fecha_ingreso: e.fecha_ingreso, nota: e.nota || '' };
    var prod = txt(e.producto).toUpperCase(), cap = prod.match(/\b\d+\s?(GB|TB)\b/);
    v.capacidad = cap ? cap[0].replace(/\s/g, '') : '';
    v.modelo = e.modelo || prod.replace(/\b\d+\s?(GB|TB)\b/, '').replace(/\s+/g, ' ').trim();
    if (e.capacidad) v.capacidad = e.capacidad;
    ['serie', 'imei2', 'eid', 'upc'].forEach(function (k) { if (e[k]) v[k] = e[k]; });
    v.categoria = /IPHONE/.test(prod) ? 'iPhone' : /IPAD/.test(prod) ? 'iPad' : /WATCH/.test(prod) ? 'Watch' : /MACBOOK|IMAC|MAC MINI/.test(prod) ? 'Mac' : /AIRPODS/.test(prod) ? 'AirPods' : 'Otro';
    var mc = txt(e.nota).match(/color\s+([^;]+)/i);
    v.color = e.color || (mc ? mc[1].trim() : '');
    if (rol === 'admin') v.costo_total = e.costo_total;
    return v;
  }
  function vistaBodega(b) { return { id: b.id, nombre: b.nombre, tipo: b.tipo, tercero_id: b.tercero_id, activa: b.activa, unidades: unidades(b.id) }; }

  function registrar(ses, accion, tabla, refId, detalle, antes, despues, notificar) {
    E.bitacora.push({ id: sig('BI'), fecha: ahora(), usuario: ses.email, accion: accion, tabla: tabla, ref_id: refId, detalle: detalle, antes_json: antes ? JSON.stringify(antes) : '', despues_json: despues ? JSON.stringify(despues) : '' });
    if (ses.rol === 'asistente' && notificar !== false) {
      var msg = 'El asistente ' + detalle.charAt(0).toLowerCase() + detalle.slice(1);
      E.notificaciones.push({ id: sig('NO'), fecha: ahora(), para: EMAIL_ADMIN, tipo: accion, mensaje: msg, ref_tipo: tabla, ref_id: refId, leida: false, visible: true });
      E.notificaciones.push({ id: sig('NO'), fecha: ahora(), para: ses.email, tipo: accion, mensaje: msg, ref_tipo: tabla, ref_id: refId, leida: true, visible: false });
    }
  }

  // ---------- acciones ----------
  var A = {};

  A.login = function (d) {
    var tok = txt(d && d.idToken);
    // En demostración el "idToken" es demo:admin o demo:asistente.
    var email = tok === 'demo:admin' ? 'imaxxcell880@gmail.com' : tok === 'demo:asistente' ? 'cfcordoba15@gmail.com' : '';
    if (!email) return err('AUTH', 'No se pudo verificar el ingreso con Google.');
    var u = USUARIOS[email];
    var s = 'demo-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    sesiones[s] = { email: email, rol: u.rol, vence: Date.now() + 6 * 3600 * 1000 };
    E.bitacora.push({ id: sig('BI'), fecha: ahora(), usuario: email, accion: 'login', tabla: 'usuarios', ref_id: email, detalle: 'Ingreso a la aplicación' });
    return ok({ session: s, email: email, nombre: u.nombre, rol: u.rol });
  };

  A.ping = function (d, ses) { return ok({ email: ses.email, rol: ses.rol, ahora: ahora() }); };

  A.getInicio = function (d, ses) {
    var admin = ses.rol === 'admin';
    var propias = {};
    E.bodegas.forEach(function (b) { if (b.tipo === 'propia') propias[b.id] = 1; });
    var enPropias = E.equipos.filter(function (e) { return propias[e.bodega_id] && VIVOS[e.estado]; });
    var enRep = enPropias.filter(function (e) { return e.estado === 'reparacion'; }).length;
    var costoPropias = enPropias.reduce(function (a, e) { return a + (Number(e.costo_total) || 0); }, 0);
    var sinCosto = enPropias.filter(function (e) { return !e.costo_total; }).length;
    var consigEq = E.equipos.filter(function (e) { return e.estado === 'consignado'; }).length;
    var car = E.cartera, rojos = car.filter(function (c) { return c.semaforo === 'rojo'; }).length;
    var amar = car.filter(function (c) { return c.semaforo === 'amarillo'; }).length;
    var totCar = car.reduce(function (a, c) { return a + (Number(c.saldo) || 0); }, 0);
    var con = E.consignaciones, conRojo = con.filter(function (c) { return c.semaforo === 'rojo'; }).length;
    var totCon = con.reduce(function (a, c) { return a + (Number(c.saldo) || 0); }, 0);
    var sinFecha = 0;
    car.forEach(function (c) { (c.facturas || []).forEach(function (f) { if (!f.fecha) sinFecha++; }); });
    var M = function (v) { return '$ ' + (v / 1e6).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' M'; };

    var kpis = admin ? [
      { label: 'Inventario en bodegas propias (a costo)', valor: M(costoPropias), nota: enPropias.length + ' unidades · ' + enRep + ' en servicio técnico' + (sinCosto ? ' · ' + sinCosto + ' sin costo cargado' : '') },
      { label: 'Cuentas por cobrar', valor: M(totCar), nota: car.length + ' clientes · ' + rojos + ' en rojo · ' + amar + ' en amarillo' },
      { label: 'En consignación', valor: M(totCon), nota: con.length + ' equipos · ' + conRojo + ' en rojo' },
      { label: 'Facturas sin fecha', valor: String(sinFecha), nota: 'Quedan en amarillo hasta confirmar la fecha' }
    ] : [
      { label: 'Equipos en bodegas propias', valor: String(enPropias.length), nota: enRep + ' en servicio técnico' },
      { label: 'Equipos en consignación', valor: String(consigEq), nota: conRojo + ' en rojo' },
      { label: 'Clientes con saldo', valor: String(car.length), nota: rojos + ' en rojo · ' + amar + ' en amarillo' }
    ];
    var alertas = [];
    if (rojos) alertas.push({ nivel: 'rojo', texto: rojos + ' clientes con facturas de 30 días o más. Revise Cartera › Por cobrar.' });
    if (conRojo) alertas.push({ nivel: 'rojo', texto: conRojo + ' equipos en consignación pasaron los 2 días: hay que cobrar o recoger.' });
    if (amar) alertas.push({ nivel: 'amarillo', texto: amar + ' clientes en amarillo (15 a 29 días).' });
    if (sinFecha) alertas.push({ nivel: 'amarillo', texto: sinFecha + ' facturas sin fecha: quedan en amarillo con la observación "fecha por confirmar".' });
    if (enRep) alertas.push({ nivel: 'info', texto: enRep + ' equipos en servicio técnico.' });
    var porBodega = E.bodegas.filter(function (b) { return b.activa; }).map(function (b) {
      var eqs = E.equipos.filter(function (e) { return e.bodega_id === b.id && VIVOS[e.estado]; });
      var r = { bodega_id: b.id, nombre: b.nombre, unidades: eqs.length };
      if (admin) r.costo = eqs.reduce(function (a, e) { return a + (Number(e.costo_total) || 0); }, 0);
      return r;
    });
    return ok({ kpis: kpis, alertas: alertas, porBodega: porBodega, tasa: tasaVigente() });
  };

  A.listarBodegas = function () { return ok(E.bodegas.map(vistaBodega)); };

  A.crearBodega = function (d, ses) {
    var nombre = txt(d.nombre).trim().toUpperCase();
    var tipo = txt(d.tipo).toLowerCase();
    if (!nombre) return err('VALIDATION', 'Escriba el nombre de la bodega.');
    if (tipo !== 'propia' && tipo !== 'consignacion') return err('VALIDATION', 'El tipo debe ser "propia" o "consignacion".');
    if (tipo === 'consignacion' && !txt(d.tercero_id)) return err('VALIDATION', 'Una bodega de consignación necesita el cliente que la tiene.');
    if (E.bodegas.some(function (b) { return b.activa && b.nombre.toUpperCase() === nombre; })) return err('CONFLICT', 'Ya existe una bodega llamada ' + nombre + '.');
    var b = { id: sig('BO'), nombre: nombre, tipo: tipo, tercero_id: tipo === 'consignacion' ? txt(d.tercero_id) : '', activa: true };
    E.bodegas.push(b);
    registrar(ses, 'crearBodega', 'bodegas', b.id, 'Creó la bodega ' + nombre, null, b);
    return ok(vistaBodega(b));
  };

  A.eliminarBodega = function (d, ses) {
    var b = bodega(txt(d.id));
    if (!b || !b.activa) return err('VALIDATION', 'La bodega no existe o ya fue eliminada.');
    var u = unidades(b.id);
    if (u > 0) return err('CONFLICT', 'La bodega ' + b.nombre + ' tiene ' + u + (u === 1 ? ' equipo' : ' equipos') + '. Trasládelos antes de eliminarla.');
    var antes = copia(b);
    b.activa = false;
    registrar(ses, 'eliminarBodega', 'bodegas', b.id, 'Eliminó la bodega ' + b.nombre, antes, b);
    return ok({ ok: true });
  };

  A.listarEquipos = function (d, ses) {
    d = d || {};
    var t = txt(d.texto).trim().toUpperCase();
    var r = E.equipos.filter(function (e) {
      if (d.estado) { if (e.estado !== d.estado) return false; } else if (e.estado === 'anulado' || e.estado === 'vendido') return false;
      if (d.bodega_id && e.bodega_id !== d.bodega_id) return false;
      if (t && e.imei.indexOf(t) < 0 && e.producto.toUpperCase().indexOf(t) < 0) return false;
      return true;
    });
    return ok(r.map(function (e) { return vistaEquipo(e, ses.rol); }));
  };

  A.buscarImei = function (d, ses) {
    var e = equipoPorImei(d && d.imei);
    if (!e) return ok(null);
    var v = vistaEquipo(e, ses.rol);
    v.movimientos = E.movimientos.filter(function (m) { return m.equipo_id === e.id; })
      .sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0; })
      .map(function (m) { return { fecha: m.fecha, tipo: m.tipo, origen: m.origen, destino: m.destino, usuario: m.usuario }; });
    return ok(v);
  };

  A.recibirEquipo = function (d, ses) {
    d = d || {};
    var imei = txt(d.imei).toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (!imei) return err('VALIDATION', 'Falta el IMEI.');
    if (/^\d+$/.test(imei) && imei.length !== 15) return err('VALIDATION', 'Un IMEI tiene 15 dígitos.');
    if (!txt(d.producto_texto).trim()) return err('VALIDATION', 'Escriba el producto (modelo, capacidad, color).');
    var proc = txt(d.procedencia).toLowerCase();
    if (!{ nuevo: 1, usado: 1, semi: 1, retoma: 1 }[proc]) return err('VALIDATION', 'Elija la procedencia.');
    var b = bodega(txt(d.bodega_id));
    if (!b || !b.activa) return err('VALIDATION', 'Elija una bodega de llegada válida.');
    var tieneCosto = d.costo_cop !== undefined && d.costo_cop !== null && d.costo_cop !== '';
    if (tieneCosto && ses.rol !== 'admin') return err('FORBIDDEN', 'Solo el administrador puede registrar costos.');
    var ya = equipoPorImei(imei);
    if (ya) { var yb = bodega(ya.bodega_id); return err('CONFLICT', 'El IMEI ' + imei + ' ya está registrado (' + (yb ? yb.nombre : 'otra bodega') + ').'); }
    var bat = d.bateria_pct === '' || d.bateria_pct === undefined || d.bateria_pct === null ? null : Math.max(0, Math.min(100, Math.round(Number(d.bateria_pct))));
    var prod = [txt(d.producto_texto).trim(), txt(d.capacidad).trim(), txt(d.color).trim()].filter(Boolean).join(' ').toUpperCase();
    var e = { id: sig('EQ'), imei: imei, producto: prod, procedencia: proc, bateria_pct: bat, bodega_id: b.id, estado: b.tipo === 'consignacion' ? 'consignado' : 'disponible', fecha_ingreso: U.hoyISO(), costo_total: tieneCosto ? Math.round(Number(d.costo_cop)) : null, proveedor_id: txt(d.proveedor_id), nota: txt(d.nota) };
    E.equipos.push(e);
    E.movimientos.push({ id: sig('MI'), fecha: ahora(), equipo_id: e.id, tipo: 'ingreso', origen: '', destino: b.nombre, usuario: ses.email });
    registrar(ses, 'recibirEquipo', 'equipos', e.id, 'Recibió ' + prod + ' (IMEI ' + imei + ') en ' + b.nombre, null, e);
    return ok(vistaEquipo(e, ses.rol));
  };

  A.recibirLote = function (d, ses) {
    d = d || {};
    var lista = Array.isArray(d.unidades) ? d.unidades : [];
    if (!lista.length) return err('VALIDATION', 'Agregue al menos un equipo al lote.');
    if (lista.length > 100) return err('VALIDATION', 'Máximo 100 equipos por lote.');
    if (!txt(d.producto_texto).trim()) return err('VALIDATION', 'Indique el producto (la referencia del lote).');
    var proc = txt(d.procedencia).toLowerCase();
    if (!{ nuevo: 1, usado: 1, semi: 1, retoma: 1 }[proc]) return err('VALIDATION', 'Elija la procedencia.');
    var tieneCosto = d.costo_cop !== undefined && d.costo_cop !== null && d.costo_cop !== '' && Number(d.costo_cop) !== 0;
    if (tieneCosto && ses.rol !== 'admin') return err('FORBIDDEN', 'Solo el administrador puede registrar el costo.');
    var b = bodega(txt(d.bodega_id));
    if (!b || !b.activa || b.tipo === 'consignacion') return err('VALIDATION', 'Elija una bodega propia de llegada.');
    function lim(v) { return txt(v).toUpperCase().replace(/[^0-9A-Z]/g, ''); }
    var problemas = [], choques = [], enLote = {}, us = [];
    lista.forEach(function (x, i) {
      var u = { imei: lim(x.imei), imei2: lim(x.imei2), serie: lim(x.serie), eid: lim(x.eid), upc: lim(x.upc) };
      if (!u.imei) u.imei = u.serie;
      var n = 'Equipo ' + (i + 1) + (u.imei ? ' (' + u.imei + ')' : '') + ': ';
      if (!u.imei) problemas.push(n + 'Escriba o escanee el IMEI o el serial.');
      else if (/^\d+$/.test(u.imei) && u.imei.length !== 15) problemas.push(n + 'Un IMEI tiene 15 dígitos.');
      if (u.imei2 && !/^\d{15}$/.test(u.imei2)) problemas.push(n + 'El IMEI 2 debe tener 15 dígitos.');
      if (u.eid && !/^\d{32}$/.test(u.eid)) problemas.push(n + 'El EID debe tener 32 dígitos.');
      ['imei', 'imei2', 'serie', 'eid'].forEach(function (k) {
        var v = u[k];
        if (!v || (k === 'serie' && v === u.imei)) return;
        if (enLote[v] && enLote[v] !== i + 1) problemas.push(n + v + ' está repetido en el lote (equipo ' + enLote[v] + ').');
        else enLote[v] = i + 1;
        var ya = equipoPorImei(v);
        if (ya) { var yb = bodega(ya.bodega_id); choques.push('Equipo ' + (i + 1) + ': ' + v + ' ya está registrado (' + (yb ? yb.nombre : 'otra bodega') + ').'); }
      });
      us.push(u);
    });
    if (problemas.length) return err('VALIDATION', 'No se recibió nada. Revise: ' + problemas.join(' · '));
    if (choques.length) return err('CONFLICT', 'No se recibió nada. ' + choques.join(' · '));
    var bat = d.bateria_pct === '' || d.bateria_pct === undefined || d.bateria_pct === null ? null : Math.max(0, Math.min(100, Math.round(Number(d.bateria_pct))));
    var modelo = txt(d.producto_texto).trim().toUpperCase(), capac = txt(d.capacidad).trim().toUpperCase(), col = txt(d.color).trim().toUpperCase();
    var prod = [modelo, capac, col].filter(Boolean).join(' ');
    var nuevos = us.map(function (u) {
      var e = { id: sig('EQ'), imei: u.imei, imei2: u.imei2, serie: u.serie, eid: u.eid, upc: u.upc, producto: prod, modelo: modelo, capacidad: capac, color: col, procedencia: proc, bateria_pct: bat, bodega_id: b.id, estado: 'disponible', fecha_ingreso: U.hoyISO(), costo_total: tieneCosto ? Math.round(Number(d.costo_cop)) : null, proveedor_id: txt(d.proveedor_id), nota: txt(d.nota) };
      E.equipos.push(e);
      E.movimientos.push({ id: sig('MI'), fecha: ahora(), equipo_id: e.id, tipo: 'ingreso', origen: '', destino: b.nombre, usuario: ses.email });
      return e;
    });
    registrar(ses, 'recibirLote', 'equipos', nuevos[0].id, 'Recibió un lote de ' + nuevos.length + ' ' + prod + ' en ' + b.nombre, null, null);
    return ok({ cantidad: nuevos.length, producto: prod, bodega: b.nombre, equipos: nuevos.map(function (e) { return vistaEquipo(e, ses.rol); }) });
  };

  A.trasladarEquipo = function (d, ses) {
    var e = equipoPorImei(d && d.imei);
    if (!e) return err('VALIDATION', 'No hay ningún equipo con el IMEI ' + txt(d && d.imei) + '.');
    if (e.estado === 'vendido') return err('VALIDATION', 'Ese equipo ya fue vendido; no se puede trasladar.');
    var dest = bodega(txt(d.bodega_destino));
    if (!dest || !dest.activa) return err('VALIDATION', 'Elija una bodega de destino válida.');
    if (dest.id === e.bodega_id) return err('VALIDATION', 'El equipo ya está en ' + dest.nombre + '.');
    var orig = bodega(e.bodega_id);
    var antes = copia(e);
    var tipo = 'traslado';
    if (dest.tipo === 'consignacion') { tipo = 'consigna'; e.estado = 'consignado'; }
    else if (orig && orig.tipo === 'consignacion') { tipo = 'devolución'; e.estado = 'disponible'; }
    e.bodega_id = dest.id;
    E.movimientos.push({ id: sig('MI'), fecha: ahora(), equipo_id: e.id, tipo: tipo, origen: orig ? orig.nombre : '', destino: dest.nombre, usuario: ses.email });
    registrar(ses, 'trasladarEquipo', 'equipos', e.id, 'Trasladó ' + e.producto + ' (IMEI ' + e.imei + ') de ' + (orig ? orig.nombre : '—') + ' a ' + dest.nombre, antes, e);
    return ok(vistaEquipo(e, ses.rol));
  };

  A.trasladarEquipos = function (d, ses) {
    d = d || {};
    var vistos = {}, imeis = [];
    (Array.isArray(d.imeis) ? d.imeis : []).forEach(function (x) { var i = txt(x).toUpperCase().replace(/[^0-9A-Z]/g, ''); if (i && !vistos[i]) { vistos[i] = 1; imeis.push(i); } });
    if (!imeis.length) return err('VALIDATION', 'No hay equipos para trasladar.');
    if (imeis.length > 300) return err('VALIDATION', 'Máximo 300 equipos por traslado.');
    var dest = bodega(txt(d.bodega_destino));
    if (!dest || !dest.activa) return err('VALIDATION', 'Elija una bodega de destino válida.');
    if (dest.tipo === 'consignacion') return err('VALIDATION', 'Para dejar equipos en consignación use "Entregar en consignación" (fase 2).');
    var problemas = [], eqs = [];
    imeis.forEach(function (i) {
      var e = equipoPorImei(i);
      if (!e) problemas.push(i + ': no existe');
      else if (e.estado !== 'disponible' && e.estado !== 'reparacion') problemas.push(i + ': está "' + e.estado + '"');
      else if (e.bodega_id === dest.id) problemas.push(i + ': ya está en ' + dest.nombre);
      else eqs.push(e);
    });
    if (problemas.length) return err('VALIDATION', 'No se trasladó nada. Revise: ' + problemas.join(' · '));
    eqs.forEach(function (e) {
      var orig = bodega(e.bodega_id);
      e.bodega_id = dest.id;
      E.movimientos.push({ id: sig('MI'), fecha: ahora(), equipo_id: e.id, tipo: 'traslado', origen: orig ? orig.nombre : '', destino: dest.nombre, usuario: ses.email });
    });
    registrar(ses, 'trasladarEquipos', 'equipos', eqs.map(function (e) { return e.id; }).join(','), 'Trasladó ' + eqs.length + ' equipos a ' + dest.nombre, null, null);
    return ok({ cantidad: eqs.length, destino: dest.nombre, equipos: eqs.map(function (e) { return vistaEquipo(e, ses.rol); }) });
  };

  A.listarTerceros = function (d) {
    var t = txt(d && d.tipo).toLowerCase();
    return ok(E.terceros.filter(function (x) { return !t || x.tipo.toLowerCase().split(',').map(function (s) { return s.trim(); }).indexOf(t) >= 0; }));
  };

  A.getCartera = function () { return ok(E.cartera); };
  A.getConsignaciones = function () { return ok(E.consignaciones); };

  A.getNotificaciones = function (d, ses) {
    return ok(E.notificaciones.filter(function (n) { return n.para === ses.email && n.visible; })
      .slice().reverse().map(function (n) { return { id: n.id, fecha: n.fecha, tipo: n.tipo, mensaje: n.mensaje, leida: n.leida }; }));
  };
  A.marcarLeidas = function (d, ses) {
    var ids = (d && d.ids) || [];
    E.notificaciones.forEach(function (n) { if (n.para === ses.email && ids.indexOf(n.id) >= 0) n.leida = true; });
    return ok({ ok: true });
  };
  A.getBitacora = function (d) {
    d = d || {};
    var lim = Math.max(1, Math.min(1000, Number(d.limite) || 200));
    var r = E.bitacora.filter(function (b) {
      if (d.desde && b.fecha.slice(0, 10) < d.desde) return false;
      if (d.usuario && b.usuario !== d.usuario) return false;
      return true;
    }).slice().reverse().slice(0, lim);
    return ok(r.map(function (b) { return { fecha: b.fecha, usuario: b.usuario, accion: b.accion, tabla: b.tabla, ref_id: b.ref_id, detalle: b.detalle }; }));
  };

  // ---------- Tasa USDT (demostración: valor fijo de ejemplo, como si viniera de Binance P2P) ----------
  function tasaEstado() {
    if (!E.tasa) E.tasa = { auto: 3452.5, fuente: 'Binance P2P', fecha: ahora(), manual: null, vence: '', historial: [] };
    return E.tasa;
  }
  function tasaVigente() {
    var t = tasaEstado();
    if (t.manual && ahora() <= t.vence) return { valor: t.manual, fuente: 'Manual', fecha: t.fechaManual, manual: true, vence: t.vence, desactualizada: false };
    return { valor: t.auto, fuente: t.fuente, fecha: t.fecha, manual: false, vence: '', desactualizada: false };
  }
  A.getTasa = function () {
    var v = tasaVigente(), t = tasaEstado();
    v.historial = t.historial.slice().reverse().concat([{ fecha: t.fecha, valor: t.auto, fuente: t.fuente, usuario: 'automático' }]);
    return ok(v);
  };
  A.fijarTasaManual = function (d, ses) {
    var v = Number(d.valor);
    if (!(v >= 1000 && v <= 10000)) return err('VALIDATION', 'Escriba una tasa entre $ 1.000 y $ 10.000 pesos por USDT.');
    var t = tasaEstado(), antes = tasaVigente().valor;
    t.manual = v; t.vence = ahora().slice(0, 10) + ' 23:59'; t.fechaManual = ahora();
    t.historial.push({ fecha: ahora(), valor: v, fuente: 'manual', usuario: ses.email });
    E.bitacora.push({ fecha: ahora(), usuario: ses.email, accion: 'fijarTasaManual', tabla: 'parametros', ref_id: 'tasa_manual', detalle: 'tasa: ' + antes + ' → ' + v });
    return ok(tasaVigente());
  };
  A.quitarTasaManual = function (d, ses) {
    var t = tasaEstado();
    if (!tasaVigente().manual) return err('VALIDATION', 'No hay una tasa manual activa.');
    t.manual = null; t.vence = '';
    E.bitacora.push({ fecha: ahora(), usuario: ses.email, accion: 'quitarTasaManual', tabla: 'parametros', ref_id: 'tasa_manual', detalle: 'vuelve la automática' });
    return ok(tasaVigente());
  };

  /** Punto de entrada: recibe {action, session, data} y responde como el Web App. */
  function handle(peticion) {
    return cargar().then(function () {
      return new Promise(function (r) { setTimeout(r, 120 + Math.random() * 180); });
    }).then(function () {
      var p = copia(peticion) || {};
      var fn = A[p.action];
      if (!fn) return err('VALIDATION', 'Acción desconocida: ' + p.action);
      var res;
      if (p.action === 'login') res = fn(p.data || {});
      else {
        var ses = sesiones[p.session];
        if (!ses || ses.vence < Date.now()) return err('AUTH', 'Su sesión venció. Ingrese de nuevo.');
        if (ADMIN_SOLO[p.action] && ses.rol !== 'admin') res = err('FORBIDDEN', 'Esta opción es solo para el administrador.');
        else {
          try { res = fn(p.data || {}, ses); } catch (e) { res = err('INTERNAL', 'Error interno de la demostración: ' + e.message); }
        }
      }
      guardar();
      return copia(res);
    });
  }

  window.JotaMock = { handle: handle, reiniciar: reiniciar, cargar: cargar, origen: function () { return E ? E.origen : ''; } };
})();
