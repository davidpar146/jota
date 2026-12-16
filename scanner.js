/* Escáner de códigos de barras con la cámara.
 * Usa BarcodeDetector si el navegador lo trae; si no, carga @zxing/browser desde jsDelivr solo cuando se necesita.
 * Solo acepta lecturas que parezcan IMEI (15 dígitos) o número de serie (ignora EAN/UPC de la caja). */
(function () {
  'use strict';
  var ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.2.1/umd/zxing-browser.min.js';
  var zxingPromesa = null;

  function cargarZxing() {
    if (window.ZXingBrowser) return Promise.resolve(window.ZXingBrowser);
    if (zxingPromesa) return zxingPromesa;
    zxingPromesa = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = ZXING_URL; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = function () { window.ZXingBrowser ? resolve(window.ZXingBrowser) : reject(new Error('zxing')); };
      s.onerror = function () { zxingPromesa = null; reject(new Error('No se pudo cargar el lector de códigos. Revise el internet.')); };
      document.head.appendChild(s);
    });
    return zxingPromesa;
  }

  function aceptable(texto) {
    var v = U.validarCodigo(texto);
    return v.ok ? v.codigo : null;
  }

  function mensajeCamara(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'El navegador no dio permiso para usar la cámara. Actívelo en los ajustes del sitio o escriba el IMEI.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No se encontró una cámara en este equipo. Use el lector USB/Bluetooth o escriba el IMEI.';
    if (n === 'NotReadableError') return 'La cámara está ocupada por otra aplicación.';
    return (e && e.message) || 'No se pudo abrir la cámara.';
  }

  /**
   * Inicia la cámara dentro de `caja` (un div .camara). alLeer(codigo) se llama por cada código nuevo.
   * Devuelve una promesa con {detener()}. Si falla, la promesa se rechaza con un mensaje en español.
   */
  function iniciar(caja, alLeer) {
    var ultimo = '', ultimoT = 0, detenido = false, stream = null, zxCtrl = null, timer = null;
    var video = U.h('video', { playsinline: true, muted: true, autoplay: true, 'aria-label': 'Vista de la cámara' });
    video.muted = true;
    U.vaciar(caja);
    caja.appendChild(video);
    caja.appendChild(U.h('div', { class: 'mira', 'aria-hidden': 'true' }));

    function entregar(cod) {
      var c = aceptable(cod);
      if (!c) return;
      var t = Date.now();
      if (c === ultimo && t - ultimoT < 2500) return;
      ultimo = c; ultimoT = t;
      alLeer(c);
    }
    function detener() {
      detenido = true;
      if (timer) clearTimeout(timer);
      if (zxCtrl) { try { zxCtrl.stop(); } catch (e) { /* nada */ } }
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (video.srcObject) { try { video.srcObject.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* nada */ } }
      video.srcObject = null;
    }
    var ctrl = { detener: detener };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('Este navegador no permite usar la cámara aquí (se necesita https). Escriba el IMEI o use un lector.'));
    }

    var conDetector = 'BarcodeDetector' in window;
    var inicio = conDetector
      ? window.BarcodeDetector.getSupportedFormats().then(function (fmts) {
          var quiero = ['code_128', 'code_39', 'code_93', 'ean_13', 'upc_a', 'qr_code', 'data_matrix', 'itf', 'codabar'];
          var usar = quiero.filter(function (f) { return fmts.indexOf(f) >= 0; });
          if (!usar.length) throw { usarZxing: true };
          var det = new window.BarcodeDetector({ formats: usar });
          return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
            .then(function (s) {
              stream = s; video.srcObject = s;
              return video.play().catch(function () { /* autoplay */ });
            }).then(function () {
              function ciclo() {
                if (detenido) return;
                det.detect(video).then(function (codigos) {
                  // Preferir el que sea IMEI de 15 dígitos.
                  var ord = codigos.map(function (c) { return c.rawValue; }).sort(function (a, b) {
                    return (/^\d{15}$/.test(U.limpiarCodigo(b)) ? 1 : 0) - (/^\d{15}$/.test(U.limpiarCodigo(a)) ? 1 : 0);
                  });
                  for (var i = 0; i < ord.length; i++) { if (aceptable(ord[i])) { entregar(ord[i]); break; } }
                }).catch(function () { /* cuadro sin lectura */ }).then(function () { timer = setTimeout(ciclo, 180); });
              }
              ciclo();
              return ctrl;
            });
        })
      : Promise.reject({ usarZxing: true });

    return inicio.catch(function (e) {
      if (!(e && e.usarZxing)) throw new Error(mensajeCamara(e));
      return cargarZxing().then(function (ZX) {
        var lector = new ZX.BrowserMultiFormatReader();
        return lector.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } }, audio: false }, video, function (res) {
          if (res && !detenido) entregar(res.getText());
        }).then(function (c) { zxCtrl = c; if (detenido) c.stop(); return ctrl; });
      }).catch(function (e2) { detener(); throw new Error(mensajeCamara(e2)); });
    });
  }

  /** Abre un diálogo con la cámara y devuelve el primer código leído (o null si se cierra). */
  function leerUno(titulo) {
    return new Promise(function (resolve) {
      var ctrl = null, resuelto = false;
      var m = U.modal(titulo || 'Escanear IMEI', {
        alCerrar: function () { if (ctrl) ctrl.detener(); if (!resuelto) { resuelto = true; resolve(null); } }
      });
      var caja = U.h('div', { class: 'camara', style: 'height:260px' }, U.h('span', { class: 'txt' }, 'Abriendo la cámara…'));
      var estado = U.h('div', { class: 'mensajes' });
      m.cuerpo.appendChild(caja);
      m.cuerpo.appendChild(U.h('p', { class: 'nota' }, 'Apunte al código de barras del IMEI en la caja o en la etiqueta. Se aceptan IMEI de 15 dígitos o números de serie.'));
      m.cuerpo.appendChild(estado);
      iniciar(caja, function (cod) {
        U.pitido(false);
        resuelto = true; resolve(cod); m.cerrar();
      }).then(function (c) { ctrl = c; if (resuelto) c.detener(); }, function (e) {
        U.vaciar(caja).appendChild(U.h('span', { class: 'txt' }, 'Cámara no disponible'));
        estado.appendChild(U.aviso('error', e.message));
      });
    });
  }

  window.Scanner = { iniciar: iniciar, leerUno: leerUno };
})();
