/* Utilidades: creación segura de nodos, formatos, semáforos, diálogos. */
(function () {
  'use strict';

  /** Crea un elemento. attrs: on* = eventos, class, style (texto), data-*, aria-*, etc. Los textos se insertan como texto (nunca HTML). */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k === 'value') el.value = v;
        else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
        else el.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) agregar(el, arguments[i]);
    return el;
  }
  function agregar(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { agregar(el, x); }); return; }
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  function vaciar(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function cop(v) {
    if (v === null || v === undefined || v === '') return '—';
    var n = Math.round(num(v));
    return (n < 0 ? '−$ ' : '$ ') + Math.abs(n).toLocaleString('es-CO');
  }
  function millones(v) {
    return '$ ' + (num(v) / 1e6).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' M';
  }
  function entero(v) { return Math.round(num(v)).toLocaleString('es-CO'); }
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function fecha(s) {
    if (!s) return 'Sin fecha';
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return String(s);
    var t = parseInt(m[3], 10) + '-' + MESES[parseInt(m[2], 10) - 1] + '-' + m[1];
    if (m[4]) t += ' ' + m[4] + ':' + m[5];
    return t;
  }
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function hoyISO() { var d = new Date(); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
  function ahoraISO() { var d = new Date(); return hoyISO() + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes()); }

  var SEM_TXT = { rojo: '● Rojo', amarillo: '● Amarillo', verde: '● Al día', info: '● Info' };
  /** Chip de semáforo: siempre con texto, nunca solo color. */
  function sem(valor, texto) {
    var v = String(valor || '').toLowerCase();
    var clase = SEM_TXT[v] ? v : 'gris';
    return h('span', { class: 'sem ' + clase }, texto || SEM_TXT[v] || ('● ' + (valor || 'Sin dato')));
  }

  var ESTADOS = { disponible: 'Disponible', consignado: 'En consignación', vendido: 'Vendido', reparacion: 'Servicio técnico', baja: 'Dado de baja', anulado: 'Anulado' };
  function estadoTxt(e) { return ESTADOS[e] || (e ? String(e) : '—'); }
  var PROC = { nuevo: 'Nuevo', usado: 'Usado', semi: 'Semi nuevo', retoma: 'Retoma' };
  function procTxt(p) { return PROC[String(p || '').toLowerCase()] || (p ? String(p) : '—'); }
  var MOV = { ingreso: 'Ingreso', traslado: 'Traslado', consigna: 'Entrega en consignación', 'devolución': 'Devolución', devolucion: 'Devolución', venta: 'Venta', ajuste: 'Ajuste', reparacion: 'Servicio técnico', baja: 'Baja', edicion: 'Corrección' };
  function movTxt(t) { return MOV[t] || (t || '—'); }

  /** IMEI: 15 dígitos con verificación de Luhn. Serial: 8 a 20 letras o números. */
  function luhnOk(d) {
    var s = 0;
    for (var i = 0; i < d.length; i++) {
      var x = parseInt(d[d.length - 1 - i], 10);
      if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9; }
      s += x;
    }
    return s % 10 === 0;
  }
  /** IMEI o serial limpio. En las cajas de Apple el código de barras del serial trae una S adelante que no es del serial: la foto de la caja ya la quitaba, la cámara y los lectores USB no. */
  function limpiarCodigo(s) {
    var c = String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    return /^S(?=.*\d)([0-9A-Z]{10}|[0-9A-Z]{12})$/.test(c) ? c.slice(1) : c;
  }
  function validarCodigo(s) {
    var c = limpiarCodigo(s);
    if (!c) return { ok: false, msg: 'Escriba o escanee el IMEI.' };
    if (/^\d{15}$/.test(c)) return { ok: true, tipo: 'imei', codigo: c, dudoso: !luhnOk(c) };
    if (/^\d+$/.test(c)) return { ok: false, msg: 'Un IMEI tiene 15 dígitos; este tiene ' + c.length + '.' };
    if (c.length >= 8 && c.length <= 20) return { ok: true, tipo: 'serial', codigo: c };
    return { ok: false, msg: 'No parece un IMEI (15 dígitos) ni un número de serie (8 a 20 caracteres).' };
  }

  /**
   * Dos toques seguidos en el mismo punto, con prisa o porque el primero pareció no servir: cuenta solo el primero. El segundo cae en lo que apareció debajo
   * del dedo ("Sí, eliminar", "Salir", el siguiente equipo de la lista) o repite lo mismo (dos archivos, dos ventanas). Pasan los dos en los campos y en lo
   * que se toca varias veces a propósito, como "mes anterior": esos botones llevan data-seguido.
   * Se compara la hora del dedo (timeStamp) y no la de ahora: en un celular ocupado los dos toques se atienden tarde y juntos.
   */
  var toque = null;
  document.addEventListener('click', function (e) {
    if (!e.detail) return; // lo tocó el programa o fue con el teclado
    if (toque && ((toque.hora === e.timeStamp && toque.veces === e.detail) || toque.en.control === e.target)) return; // al tocar la etiqueta de un campo, el navegador le manda al campo el mismo toque, y no todos con la misma hora
    var en = e.target.closest('button,a,label,input,select,textarea,summary,tr') || e.target, antes = toque;
    toque = { hora: e.timeStamp, veces: e.detail, x: e.clientX, y: e.clientY, en: en };
    if (!antes || (en === antes.en && en.matches('label,input,select,textarea')) || (en.hasAttribute('data-seguido') && antes.en.hasAttribute('data-seguido'))) return;
    var pasaron = toque.hora - antes.hora, seguido = e.pointerType === 'mouse' ? e.detail > 1 && pasaron < 1000 : pasaron < (en.closest('.radial') ? 700 : 400); // con mouse, el navegador ya cuenta los clics seguidos. En el menú se espera más: al abrir otra sección la rueda se corre, y debajo del dedo queda una opción
    if (!seguido || Math.abs(toque.x - antes.x) > 25 || Math.abs(toque.y - antes.y) > 25) return;
    toque = antes;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  /**
   * Diálogo modal. Devuelve {dlg, cuerpo, pie, cerrar}. opciones: {alCerrar(valor), propia: true si trae lo suyo del servidor o no usa nada de la pantalla; las demás se
   * tapan mientras la pantalla de atrás muestre lo de antes (ver tapar en app.js): con datos viejos no se puede guardar. aMano: true si, cuando llega algo distinto, no se vuelve a
   * abrir sola: con lo de ahora ese botón ya no abre una ventana, sino que le manda algo a un cliente}.
   * dlg.volverAAbrir(): lo muestra otra vez con todo lo que tenía escrito (se cerró mientras guardaba y no quedó, o venció la sesión).
   */
  function modal(titulo, opciones) {
    opciones = opciones || {};
    var dlg = h('dialog', { class: 'dlg', 'aria-label': titulo });
    var cuerpo = h('div', { class: 'dlg-cuerpo' });
    var pie = h('div', { class: 'dlg-pie' });
    var cerrado = false;
    function cerrar(valor) {
      if (cerrado) return;
      cerrado = true;
      if (opciones.alCerrar) { try { opciones.alCerrar(valor); } catch (e) { /* nada */ } }
      if (dlg.open) dlg.close();
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
    }
    dlg.appendChild(h('div', { class: 'dlg-cab' }, h('h2', null, titulo),
      h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { cerrar(); } }, 'Cerrar')));
    dlg.appendChild(cuerpo);
    dlg.appendChild(pie);
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); cerrar(); });
    dlg.volverAAbrir = function () { cerrado = false; document.body.appendChild(dlg); if (!dlg.open) dlg.showModal(); };
    dlg.volverAAbrir();
    var m = { dlg: dlg, cuerpo: cuerpo, pie: pie, cerrar: cerrar };
    if (U.alAbrir) U.alAbrir(m, opciones);
    return m;
  }
  /** Confirmación propia (no usa confirm() del navegador). sinTapar: ver `propia` en modal. */
  function confirmar(titulo, texto, textoSi, peligro, sinTapar) {
    return new Promise(function (resolve) {
      var m = modal(titulo, { alCerrar: function (v) { resolve(v === true); }, propia: sinTapar });
      m.cuerpo.appendChild(h('p', { style: 'margin:0;font-size:14px;line-height:1.5;white-space:pre-line' }, texto));
      m.pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { m.cerrar(false); } }, 'Cancelar'));
      m.pie.appendChild(h('button', { type: 'button', class: 'btn ' + (peligro ? 'btn-peligro' : 'btn-pri'), 'data-si': '1', onClick: function () { m.cerrar(true); } }, textoSi || 'Aceptar'));
    });
  }

  /** Confirmación sonora y táctil al escanear. */
  var ctxAudio = null;
  function pitido(error) {
    try {
      if (navigator.vibrate) navigator.vibrate(error ? [80, 60, 80] : 60);
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctxAudio = ctxAudio || new AC();
      var o = ctxAudio.createOscillator(), g = ctxAudio.createGain();
      o.frequency.value = error ? 220 : 880;
      g.gain.value = 0.08;
      o.connect(g); g.connect(ctxAudio.destination);
      o.start(); o.stop(ctxAudio.currentTime + (error ? 0.35 : 0.12));
    } catch (e) { /* sin sonido */ }
  }

  function aviso(tipo, texto) { return h('div', { class: 'aviso ' + tipo, role: tipo === 'error' ? 'alert' : 'status' }, texto); }

  /** Almacenamiento con prefijo jota_ (el dominio lo comparten otras apps). */
  var PFX = 'jota_';
  var store = {
    get: function (k) { try { var v = sessionStorage.getItem(PFX + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(PFX + k, JSON.stringify(v)); } catch (e) { /* lleno o bloqueado */ } },
    del: function (k) { try { sessionStorage.removeItem(PFX + k); } catch (e) { /* nada */ } }
  };

  window.U = {
    h: h, vaciar: vaciar, num: num, cop: cop, millones: millones, entero: entero, fecha: fecha, hoyISO: hoyISO, ahoraISO: ahoraISO,
    sem: sem, estadoTxt: estadoTxt, procTxt: procTxt, movTxt: movTxt, ESTADOS: ESTADOS, PROC: PROC,
    validarCodigo: validarCodigo, limpiarCodigo: limpiarCodigo, luhnOk: luhnOk,
    modal: modal, confirmar: confirmar, pitido: pitido, aviso: aviso, store: store,
    // Los pone app.js:
    abrio: 0, // cuándo empezó a abrir la pantalla que se ve (ver leer en modulos/ui.js)
    alAbrir: null, // se llama con cada ventana que se abre (ventana, opciones)
    sinTocar: false, // true si lo último lo tocó la app, al volver a abrir una ventana: hasta que la persona toque algo no se guarda ni se manda nada
    deAntes: function () { return ''; } // '_de_las_10_32' si la pantalla todavía muestra lo de antes: va en el nombre del Excel, para que nadie lo tome por lo de ahora
  };
})();
