/* Escáner de códigos de barras con la cámara.
 * Usa BarcodeDetector si el navegador lo trae (Android); si no (iPhone), vendor/zxing: el mismo de la foto de la caja, que ve todos los códigos del cuadro a la vez.
 * Solo acepta lecturas que parezcan IMEI (15 dígitos) o número de serie (ignora EAN/UPC de la caja). */
(function () {
  'use strict';

  function aceptable(texto) {
    var v = U.validarCodigo(texto);
    return v.ok && !/^1P/.test(v.codigo) && !/\//.test(texto) ? v.codigo : null; // "1PMLPF3LL/A" es el modelo, no el serial: igual que en la foto
  }

  function mensajeCamara(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'El navegador no dio permiso para usar la cámara. Actívelo en los ajustes del sitio o escriba el IMEI.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No se encontró una cámara en este equipo. Use el lector USB/Bluetooth o escriba el IMEI.';
    if (n === 'NotReadableError') return 'La cámara está ocupada por otra aplicación.';
    return (e && e.message) || 'No se pudo abrir la cámara.';
  }

  /**
   * Inicia la cámara dentro de `caja` (un div .camara). alLeer(codigo) se llama por cada código nuevo; alVer(codigos), si se da, con todos los que haya en cada cuadro.
   * Devuelve una promesa con {detener()}. Si falla, la promesa se rechaza con un mensaje en español.
   */
  function iniciar(caja, alLeer, alVer) {
    var ultimo = '', ultimoT = 0, detenido = false, stream = null, timer = null;
    var video = U.h('video', { playsinline: true, muted: true, autoplay: true, 'aria-label': 'Vista de la cámara' });
    video.muted = true;
    // La primera vez en un iPhone hay que bajar el lector (casi 1 MB): sin este texto el cuadro queda negro y parece dañado
    var txt = U.h('span', { class: 'txt', role: 'status' }, 'Abriendo la cámara…');
    U.vaciar(caja);
    caja.appendChild(video);
    caja.appendChild(U.h('div', { class: 'mira', 'aria-hidden': 'true' }));
    caja.appendChild(txt);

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
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (video.srcObject) { try { video.srcObject.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* nada */ } }
      video.srcObject = null;
    }
    var ctrl = { detener: detener };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('Este navegador no permite usar la cámara aquí (se necesita https). Escriba el IMEI o use un lector.'));
    }

    return lectorVivo(function () { txt.textContent = 'Bajando el lector de códigos. La primera vez puede demorarse…'; }).then(function (leer) {
      if (detenido || !caja.isConnected) { detener(); return ctrl; } // cerró la ventana mientras bajaba: no se pide la cámara
      txt.textContent = 'Abriendo la cámara…';
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }).then(function (s) {
        stream = s;
        if (detenido) { detener(); return ctrl; }
        video.srcObject = s;
        return video.play().catch(function () { /* autoplay */ }).then(function () {
          if (txt.parentNode) txt.parentNode.removeChild(txt);
          function ciclo() {
            if (detenido) return;
            leer(video).then(function (textos) {
              // Preferir el que sea IMEI de 15 dígitos.
              var esImei = function (x) { return /^\d{15}$/.test(U.limpiarCodigo(x)) ? 1 : 0; };
              var utiles = textos.filter(aceptable).sort(function (a, b) { return esImei(b) - esImei(a); });
              if (utiles[0]) entregar(utiles[0]);
              if (utiles[0] && alVer) alVer(utiles.map(aceptable));
            }).catch(function () { /* cuadro sin lectura */ }).then(function () { timer = setTimeout(ciclo, 180); });
          }
          ciclo();
          return ctrl;
        });
      });
    }).catch(function (e) { detener(); throw new Error(mensajeCamara(e)); });
  }

  /** Cómo leer lo que ve la cámara: función (video) → promesa con los textos de los códigos de ese cuadro. bajando(): si toca bajar el lector propio. */
  function lectorVivo(bajando) {
    if (!('BarcodeDetector' in window)) return lectorPropio(bajando);
    return window.BarcodeDetector.getSupportedFormats().then(function (fmts) {
      var usar = ['code_128', 'code_39', 'code_93', 'ean_13', 'upc_a', 'qr_code', 'data_matrix', 'itf', 'codabar'].filter(function (f) { return fmts.indexOf(f) >= 0; });
      if (!usar.length) return lectorPropio(bajando);
      var det = new window.BarcodeDetector({ formats: usar });
      return function (video) { return det.detect(video).then(function (l) { return l.map(function (c) { return c.rawValue; }); }); };
    });
  }
  function lectorPropio(bajando) {
    if (!lectorListo && bajando) bajando();
    return cargarLectorFoto().then(function (Z) {
      var lienzo = document.createElement('canvas'), g = lienzo.getContext('2d', { willReadFrequently: true }); // uno solo: en iPhone, crear uno por cuadro agota la memoria
      return function (video) {
        var w = video.videoWidth, hh = video.videoHeight, esc = Math.min(1, 1280 / Math.max(w, hh, 1));
        if (!w || !hh) return Promise.resolve([]);
        w = Math.round(w * esc); hh = Math.round(hh * esc);
        if (lienzo.width !== w || lienzo.height !== hh) { lienzo.width = w; lienzo.height = hh; }
        g.drawImage(video, 0, 0, w, hh);
        return Z.readBarcodes(g.getImageData(0, 0, w, hh), OPC).then(function (l) { return l.filter(function (b) { return b.isValid !== false; }).map(function (b) { return b.text; }); });
      };
    });
  }

  /** Abre un diálogo con la cámara y devuelve el primer código leído (o null si se cierra). */
  function leerUno(titulo) {
    return new Promise(function (resolve) {
      var ctrl = null, resuelto = false;
      var m = U.modal(titulo || 'Escanear IMEI', {
        propia: true,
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


  // ---------- Foto de la etiqueta: todos los códigos de una vez ----------
  // Se usa la cámara nativa del teléfono (input capture) para tener la foto a resolución completa,
  // y zxing-wasm (copia local en vendor/zxing) para leer todos los códigos, girados o no.
  var lectorFoto = null, lectorListo = false;
  function cargarLectorFoto() {
    if (lectorFoto) return lectorFoto;
    lectorFoto = new Promise(function (resolve, reject) {
      if (window.ZXingWASM) return resolve(window.ZXingWASM);
      var s = document.createElement('script');
      s.src = './vendor/zxing/zxing-reader.js'; s.async = true;
      s.onload = function () { window.ZXingWASM ? resolve(window.ZXingWASM) : reject(new Error('lector')); };
      s.onerror = reject;
      document.head.appendChild(s);
    }).then(function (Z) {
      var listo = Z.prepareZXingModule({ overrides: { locateFile: function (p, pre) { return /\.wasm$/.test(p) ? './vendor/zxing/zxing_reader.wasm' : pre + p; } }, fireImmediately: true });
      // La librería se queda con el primer intento: si la bajada se corta hay que soltarlo, o no se podría leer ninguna foto hasta recargar la app
      return Promise.resolve(listo).then(function () { lectorListo = true; return Z; }, function (e) { Z.purgeZXingModule(); throw e; });
    }).catch(function () { lectorFoto = null; throw new Error('No se pudo cargar el lector de códigos. Revise el internet e intente de nuevo.'); });
    return lectorFoto;
  }

  /** Abre la cámara del teléfono (app nativa, resolución completa). Con varias=true abre la galería para elegir muchas fotos. */
  function tomarFotos(varias) {
    return new Promise(function (resolve) {
      var inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*';
      if (varias) inp.multiple = true; else inp.setAttribute('capture', 'environment');
      inp.style.display = 'none';
      inp.addEventListener('change', function () { resolve(Array.prototype.slice.call(inp.files || [])); if (inp.parentNode) inp.parentNode.removeChild(inp); });
      document.body.appendChild(inp);
      inp.click();
    });
  }

  function imagenDeArchivo(archivo) {
    if (window.createImageBitmap) {
      return createImageBitmap(archivo, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(archivo); }).catch(function () { return imagenPorElemento(archivo); });
    }
    return imagenPorElemento(archivo);
  }
  function imagenPorElemento(archivo) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(archivo), img = new Image();
      img.onload = function () { resolve(img); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('No se pudo abrir la foto (formato no compatible).')); };
      img.src = url;
    });
  }
  /** Recorte (x, y, w, h) de la imagen escalado por `esc` → ImageData. */
  function recorte(img, x, y, w, h, esc) {
    var cw = Math.max(1, Math.round(w * esc)), ch = Math.max(1, Math.round(h * esc));
    var c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, x, y, w, h, 0, 0, cw, ch);
    return g.getImageData(0, 0, cw, ch);
  }

  var MAX_LADO = 4096;          // la foto se lee completa hasta 4096 px por lado (12 MP de un iPhone caben)
  var OPC = { tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 16, formats: ['Code128', 'Code39', 'EAN-13', 'UPC-A', 'DataMatrix', 'QRCode', 'ITF'] };

  /** Lee todos los códigos de una foto. Devuelve {codigos:[{formato, texto, p:{x,y}, q:{x,y}}], ancho, alto, ms}. */
  function leerFoto(archivo) {
    var t0 = Date.now();
    return Promise.all([cargarLectorFoto().catch(function (e) { return { falla: e }; }), imagenDeArchivo(archivo)]).then(function (r) {
      var Z = r[0], img = r[1];
      var W = img.width, H = img.height;
      var vistos = {}, codigos = [];
      function agregar(lista, ox, oy, esc) {
        lista.forEach(function (b) {
          var txt = String(b.text || b.rawValue || '').trim();
          if (!txt || vistos[txt]) return;
          vistos[txt] = 1;
          var pos = b.position || {}, cp = b.cornerPoints || [];
          var a = pos.topLeft || cp[0] || { x: 0, y: 0 }, z = pos.topRight || cp[1] || a;
          codigos.push({ formato: b.format || '', texto: txt, p: { x: ox + a.x / esc, y: oy + a.y / esc }, q: { x: ox + z.x / esc, y: oy + z.y / esc } });
        });
      }
      function pasada(x, y, w, h, esc) {
        var datos = recorte(img, x, y, w, h, esc);
        return Z.readBarcodes(datos, OPC).then(function (l) { agregar(l.filter(function (b) { return b.isValid !== false; }), x, y, esc); });
      }
      if (Z.falla) {
        // Sin el lector propio: BarcodeDetector del navegador (Android), una sola pasada.
        if (!('BarcodeDetector' in window)) throw Z.falla;
        var det = new window.BarcodeDetector();
        return det.detect(img).then(function (l) { agregar(l, 0, 0, 1); return { codigos: codigos, ancho: W, alto: H, ms: Date.now() - t0 }; });
      }
      var esc0 = Math.min(1, MAX_LADO / Math.max(W, H));
      return pasada(0, 0, W, H, esc0).then(function () {
        var c = clasificar(codigos);
        if (c.imei && c.imei2 && c.serie && c.eid) return;
        // Segunda pasada: 4 cuadrantes con 25 % de traslape, ampliados si la foto es pequeña.
        var tw = Math.round(W / 2 * 1.25), th = Math.round(H / 2 * 1.25);
        var L = Math.max(tw, th), esc = Math.min(Math.max(1600 / L, 1), 2, MAX_LADO / L);
        var zonas = [[0, 0], [W - tw, 0], [0, H - th], [W - tw, H - th]];
        return zonas.reduce(function (pr, z) { return pr.then(function () { return pasada(z[0], z[1], tw, th, esc); }); }, Promise.resolve());
      }).then(function () {
        if (img.close) img.close();
        return { codigos: codigos, ancho: W, alto: H, ms: Date.now() - t0 };
      });
    });
  }

  function luhn(s) {
    var t = 0;
    for (var i = 0; i < 15; i++) { var d = +s.charAt(i); if (i % 2) { d *= 2; if (d > 9) d -= 9; } t += d; }
    return t % 10 === 0;
  }
  /** Distancia a lo largo del código de referencia (desde donde empieza) — sirve para saber cuál IMEI está en su columna. */
  function aLoLargo(ref, c) {
    var dx = ref.q.x - ref.p.x, dy = ref.q.y - ref.p.y, n = Math.sqrt(dx * dx + dy * dy) || 1;
    return Math.abs(((c.p.x - ref.p.x) * dx + (c.p.y - ref.p.y) * dy) / n);
  }

  /**
   * Reparte los códigos leídos en la etiqueta de Apple: EID (32 dígitos), IMEI (15 dígitos), UPC (12-13 dígitos), serial (letras y números).
   * IMEI 1 es el que está en la misma columna que el EID (o el más lejano al UPC); si no se puede saber, el menor.
   */
  function clasificar(codigos) {
    var r = { imei: '', imei2: '', serie: '', eid: '', upc: '', otros: [], avisos: [] };
    var imeis = [], eidC = null, upcC = null;
    codigos.forEach(function (c) {
      var t = String(c.texto).toUpperCase().replace(/[^0-9A-Z]/g, '');
      if (/^\d{32}$/.test(t)) { if (!r.eid) { r.eid = t; eidC = c; } return; }
      if (/^\d{15}$/.test(t)) { if (!imeis.some(function (x) { return x.t === t; })) imeis.push({ t: t, c: c }); return; }
      if (/^\d{12,13}$/.test(t) || /EAN|UPC/i.test(c.formato)) {
        if (!r.upc) { r.upc = t.length === 13 && t.charAt(0) === '0' ? t.slice(1) : t; upcC = c; }
        return;
      }
      if (/^[A-Z0-9]{8,14}$/.test(t) && /[A-Z]/.test(t) && !/\//.test(c.texto) && !/^1P/.test(t)) {
        if (!r.serie) r.serie = (t.charAt(0) === 'S' && (t.length === 11 || t.length === 13)) ? t.slice(1) : t;
        return;
      }
      r.otros.push(c.texto);
    });
    if (imeis.length >= 2) {
      if (eidC) imeis.sort(function (a, b) { return aLoLargo(eidC, a.c) - aLoLargo(eidC, b.c); });
      else if (upcC) imeis.sort(function (a, b) { return aLoLargo(upcC, b.c) - aLoLargo(upcC, a.c); });
      else imeis.sort(function (a, b) { return a.t < b.t ? -1 : 1; });
    }
    if (imeis[0]) r.imei = imeis[0].t;
    if (imeis[1]) r.imei2 = imeis[1].t;
    if (imeis.length > 2) r.avisos.push('La foto tiene más de dos IMEI; revise que sea una sola caja.');
    [r.imei, r.imei2].forEach(function (x) { if (x && !luhn(x)) r.avisos.push('El IMEI ' + x + ' no pasa la verificación de dígitos; revíselo.'); });
    return r;
  }

  window.Scanner = { iniciar: iniciar, leerUno: leerUno, tomarFotos: tomarFotos, leerFoto: leerFoto, clasificar: clasificar, cargarLectorFoto: cargarLectorFoto };
})();
