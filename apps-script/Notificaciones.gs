/**
 * JOTA - Avisos al admin y correo agrupado cada 15 minutos.
 * Si escribe el asistente: aviso visible para cada admin activo (y email_admin) y copia invisible
 * (visible=FALSE, ya marcada como enviada) para el asistente.
 */

var AVISO_MAX = 1500; // un aviso con cientos de equipos no se lee y, si no cabe en la celda, no se guardaría: el detalle completo queda en la bitácora

/** Debe llamarse dentro de conLock_(). No hace nada si quien escribe es el admin. */
function avisarSiAsistente_(usuario, tipo, mensaje, refTipo, refId) {
  if (!usuario || usuario.rol !== 'asistente') return;
  var fecha = ahoraISO_();
  if (mensaje.length > AVISO_MAX) mensaje = mensaje.slice(0, AVISO_MAX) + '… (completo en la bitácora)';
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

/** Avisos que muestra la campana: los 300 más recientes visibles para ese correo. La cuenta de "sin leer" de Inicio sale de estos mismos. */
function avisosDe_(email) {
  var res = [];
  desdeElFinal_('notificaciones', 1200, function (r) {
    if (String(r.para).trim().toLowerCase() === email && bool_(r.visible)) res.push(r);
    return res.length < 300;
  });
  return res;
}

/** getNotificaciones → solo las visibles para el correo de la sesión, lo más reciente primero. */
function accionGetNotificaciones_(data, usuario) {
  return avisosDe_(usuario.email).map(function (r) {
    return { id: r.id, fecha: r.fecha, tipo: r.tipo, mensaje: r.mensaje, leida: bool_(r.leida), ref_tipo: r.ref_tipo, ref_id: r.ref_id };
  });
}

/** marcarLeidas {ids} */
function accionMarcarLeidas_(data, usuario) {
  var ids = (data && data.ids) || [];
  if (!Array.isArray(ids)) ids = [ids];
  if (!ids.length) throw err_('VALIDATION', 'No indicó qué avisos marcar.');
  var pedidas = {};
  ids.forEach(function (id) { pedidas[String(id)] = true; });
  return conLock_(function () {
    var marcadas = [];
    filas_('notificaciones').forEach(function (r) {
      if (pedidas[String(r.id)] && String(r.para).trim().toLowerCase() === usuario.email && !bool_(r.leida)) {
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

/** Avisos visibles que todavía no se han mandado por correo. */
function avisosPorEnviar_() {
  return filas_('notificaciones').filter(function (r) { return bool_(r.visible) && !bool_(r.enviada) && !vacio_(r.para); });
}

var AVISOS_POR_CORREO = 100; // un correo muy largo Gmail no lo recibe: si se juntaron más, van los últimos y se dice cuántos faltan

/** Activador cada 15 min: un solo correo por destinatario con los avisos no enviados. */
function enviarCorreoAvisos() {
  reiniciarCache_();
  if (!avisosPorEnviar_().length) return 0; // casi siempre: se mira sin tomar el turno, para no frenar a quien está guardando
  return conLock_(function () {
    var activo = parametros_().correo_avisos;
    var apagado = !vacio_(activo) && !bool_(activo);
    var pendientes = avisosPorEnviar_();
    if (!pendientes.length) return 0;
    var porPara = {};
    pendientes.forEach(function (r) {
      var p = String(r.para).trim().toLowerCase();
      (porPara[p] = porPara[p] || []).push(r);
    });
    // Quien perdió el acceso o ya no es administrador no recibe lo que le había quedado pendiente.
    var enviados = 0, reciben = apagado ? [] : correosAdmin_();
    Object.keys(porPara).forEach(function (para) {
      var lista = porPara[para];
      if (reciben.indexOf(para) !== -1) {
        if (MailApp.getRemainingDailyQuota() < 1) return; // se reintenta en el próximo ciclo
        var antes = Math.max(lista.length - AVISOS_POR_CORREO, 0);
        var cuerpo = 'Movimientos registrados en JOTA:\n\n' + lista.slice(antes).map(function (r) {
          return '• ' + r.fecha + ' – ' + r.mensaje;
        }).join('\n') + (antes ? '\n\nY ' + antes + (antes === 1 ? ' aviso anterior.' : ' avisos anteriores.') : '') + '\n\nEste es un resumen automático. Revise la campana o la bitácora en la app.';
        try {
          MailApp.sendEmail({ to: para, subject: 'JOTA: ' + lista.length + (lista.length === 1 ? ' aviso nuevo' : ' avisos nuevos'), body: cuerpo });
        } catch (e) { console.warn('correo de avisos sin enviar: ' + e); return; } // solo a este se le reintenta: a los demás les llegaría repetido
        enviados++;
      }
      lista.forEach(function (r) { actualizar_('notificaciones', r, { enviada: true }); });
    });
    return enviados;
  });
}
