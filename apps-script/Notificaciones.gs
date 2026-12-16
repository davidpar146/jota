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
