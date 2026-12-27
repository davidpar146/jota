/* JOTA · Control: datos del negocio y logo, parámetros, usuarios y descarga de los datos. Todo es solo del administrador. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S;

  // ---------- piezas comunes ----------
  function parrafo(texto) { return h('p', { class: 'ctl-texto' }, texto); }
  /** Botón que lleva a otra pantalla. */
  function enlace(ctx, texto, sec, op, params) { return h('button', { type: 'button', class: 'btn', onClick: function () { ctx.ir(sec, op, params); } }, texto); }
  /** Pesos sin que el signo quede solo al final del renglón. */
  function pesos(n) { return U.cop(n).replace(' ', '\u00a0'); }
  /** Lo que quedó hecho (con su lista de cambios, si hay) y los siguientes pasos a un toque. */
  function hecho(zona, texto, pasos, lista) {
    pasos = (pasos || []).filter(Boolean);
    U.vaciar(zona).appendChild(h('div', { class: 'aviso ok ctl-hecho', role: 'status' },
      h('div', { class: 'ctl-hecho-txt' }, texto, lista && lista.length ? h('ul', null, lista.map(function (x) { return h('li', null, x); })) : null),
      pasos.length ? h('div', { class: 'ctl-pasos' }, pasos) : null));
    zona.scrollIntoView({ block: 'center' });
  }
  /** La red se cortó justo al guardar: el servidor confirma que ya quedó, pero sin los datos. Se vuelve a leer la pantalla. */
  function releer(ctx) { ctx.recargar(); ctx.avisar('ok', 'Quedó guardado.'); }
  /** Carga con "Cargando…" y botón de reintento si falla. */
  function abrir(ctx, accion, pintar) {
    P.cargando(ctx.root);
    return UI.leer(accion).then(function (d) { pintar(ctx, d); }, function (e) { P.fallo(ctx, e); });
  }

  // ---------- MI NEGOCIO ----------
  var CONDICIONES = 'El cliente revisó los equipos y los recibe a satisfacción, con el IMEI y el estado que aparecen en este documento.\n' +
    'Equipos nuevos: la garantía es la del fabricante y se tramita directamente con él.\n' +
    'Equipos usados: 30 días de garantía por fallas de funcionamiento, contados desde la entrega.\n' +
    'La garantía no cubre golpes, humedad, pantallas rotas, cuentas o bloqueos puestos después de la entrega, ni equipos abiertos por otras personas.\n' +
    'Para usar la garantía traiga el equipo y este documento.\n' +
    'Los equipos entregados en consignación siguen siendo del vendedor hasta que se paguen.';

  S.empresa = function (ctx) { return abrir(ctx, 'getEmpresa', pintarEmpresa); };

  function pintarEmpresa(ctx, emp) {
    var zona = h('div', { class: 'mensajes' }), vista = h('div', { class: 'ctl-hoja', role: 'img', 'aria-label': 'Ejemplo de remisión con sus datos' });
    var nuevo = null, guardarLogo = null, juntos = false; // nuevo = logo elegido que todavía no se guarda
    function campo(clave, etiqueta, o) { var c = UI.campoTexto(etiqueta, Object.assign({ valor: emp[clave], alCambiar: ver }, o)); if (o.ancho) c.nodo.classList.add('ctl-ancho'); return c; }
    var c = {
      nombre: campo('nombre', 'Nombre del negocio', { max: 80, ancho: true }),
      documento: campo('documento', 'NIT o cédula', { max: 40, ejemplo: '900.123.456-7' }),
      telefono: campo('telefono', 'Teléfono', { max: 60, tipo: 'tel', ejemplo: '300 123 4567' }),
      correo: campo('correo', 'Correo', { max: 120, tipo: 'email', ejemplo: 'ventas@minegocio.com', ancho: true }),
      direccion: campo('direccion', 'Dirección', { max: 120, ejemplo: 'Calle, número y local', ancho: true }),
      ciudad: campo('ciudad', 'Ciudad', { max: 60, ancho: true }),
      condiciones: campo('condiciones', 'Garantía y condiciones', { largo: true, filas: 5, max: 2000, nota: 'Sale al final de cada remisión. Escriba cada condición en un renglón.' })
    };
    var notaDoc = h('span', { class: 'campo-nota' });
    c.documento.nodo.appendChild(notaDoc);
    function datos() { var d = {}; Object.keys(c).forEach(function (k) { d[k] = c[k].valor(); }); return d; }
    function ver() {
      var d = datos();
      pintarVista(vista, d, nuevo ? nuevo.url : emp.logo);
      notaDoc.textContent = /^[\d.\s]{6,}$/.test(d.documento) ? 'Sale como NIT. Si es su cédula, escriba C.C. antes del número.' : ''; // sin letras ni dígito de verificación puede ser una cédula
      crecer();
    }
    /** El cuadro de condiciones crece con el texto: así se lee completo, sin barra adentro. */
    function crecer() { var t = c.condiciones.input; t.style.height = 'auto'; if (t.scrollHeight) t.style.height = t.scrollHeight + 2 + 'px'; }
    function hayDatosSinGuardar() { var d = datos(); return Object.keys(d).some(function (k) { return d[k] !== String(emp[k] || ''); }); }

    var sugerido = h('details', { class: 'ctl-sugerido' }, h('summary', null, 'Ver un texto sugerido'), h('p', { class: 'ctl-sugerido-txt' }, CONDICIONES),
      h('p', { class: 'nota' }, 'Es un ejemplo: revise los días de garantía y lo que usted cubre antes de usarlo.'),
      h('div', null, h('button', { type: 'button', class: 'btn', onClick: usarSugerido }, 'Usar este texto')));
    sugerido.open = !emp.condiciones;
    function usarSugerido() {
      var actual = c.condiciones.valor();
      function poner() { c.condiciones.poner(CONDICIONES); sugerido.open = false; ver(); c.condiciones.input.focus(); }
      if (!actual || actual === CONDICIONES) { poner(); return; }
      U.confirmar('Cambiar el texto', 'Se quita el texto que ya tiene escrito y se pone el sugerido. Nada queda guardado hasta que toque Guardar datos.', 'Cambiar').then(function (si) { if (si) poner(); });
    }

    var msg = h('div', { class: 'mensajes' });
    var guardar = UI.botonGuardar('Guardar datos', {
      accion: 'guardarEmpresa', msg: msg,
      datos: function () { var d = datos(); UI.falta(!d.nombre, 'Escriba el nombre del negocio.'); return d; },
      alGuardar: function (d) {
        emp = d || Object.assign({}, emp, datos()); // sin respuesta (red cortada al guardar) vale lo que se envió
        Object.keys(c).forEach(function (k) { c[k].poner(emp[k]); });
        ver();
        hecho(zona, 'Datos guardados. Así salen desde ahora en remisiones, recibos y listas de precios.', [enlace(ctx, 'Ver mis facturas', 'ventas', 'facturas')]);
        if (nuevo) { juntos = true; guardarLogo.click(); } // quien toca Guardar espera que también quede el logo que ya eligió
      }
    });

    U.vaciar(ctx.root).appendChild(zona);
    ctx.root.appendChild(h('div', { class: 'ctl-dos' },
      h('section', { class: 'card pila' }, h('h2', null, 'Datos del negocio'),
        h('div', { class: 'ctl-campos' }, c.nombre.nodo, c.documento.nodo, c.telefono.nodo, c.correo.nodo, c.direccion.nodo, c.ciudad.nodo),
        c.condiciones.nodo, sugerido, msg, h('div', { class: 'ctl-guardar' }, guardar)),
      h('div', { class: 'ctl-lado' }, tarjetaLogo(),
        h('section', { class: 'card pila' }, h('h2', null, 'Ejemplo de remisión'), vista, h('p', { class: 'nota' }, 'Cambia mientras usted escribe.')))));
    ver();
    ctx.vigilarCambios(function () { return !!nuevo || hayDatosSinGuardar(); });

    function tarjetaLogo() {
      var caja = h('section', { class: 'card pila ctl-logo' });
      var archivo = h('input', { type: 'file', accept: 'image/*,.svg', class: 'sr', tabindex: '-1', 'aria-label': 'Archivo del logo', onChange: elegir });
      var msgLogo = h('div', { class: 'mensajes' });
      function boton(texto, clase, clic) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), onClick: clic }, texto); }
      function pedir() { archivo.value = ''; archivo.click(); }
      function elegir() {
        var f = archivo.files && archivo.files[0];
        if (!f) return;
        U.vaciar(msgLogo).appendChild(U.aviso('info', 'Preparando la imagen…'));
        prepararLogo(f).then(function (r) { nuevo = r; U.vaciar(msgLogo); pintar(); ver(); }, function (e) { U.vaciar(msgLogo).appendChild(U.aviso('error', e.message)); });
      }
      function quitar() {
        UI.formulario({
          titulo: 'Quitar el logo', texto: 'Quitar', clase: 'btn-peligro', accion: 'guardarLogo', datos: function () { return { logo: '' }; },
          cuerpo: [parrafo('Los documentos saldrán solo con el nombre del negocio. Puede volver a subirlo cuando quiera.')],
          alGuardar: function () { emp.logo = ''; pintar(); ver(); hecho(zona, 'Logo quitado. Los documentos salen solo con el nombre del negocio.'); }
        });
      }
      function pintar() {
        var url = nuevo ? nuevo.url : emp.logo;
        U.vaciar(caja).appendChild(h('h2', null, 'Logo'));
        caja.appendChild(h('div', { class: 'ctl-logo-caja' + (url ? '' : ' vacia') }, url ? h('img', { src: url, alt: nuevo ? 'Logo nuevo, sin guardar' : 'Logo del negocio' }) : 'Todavía no hay logo'));
        caja.appendChild(h('p', { class: 'nota' }, nuevo ? 'Así queda. Toque Guardar logo para usarlo.' : 'Sirve una imagen PNG, JPG, SVG o WEBP. La app la reduce sola y conserva el fondo transparente.'));
        if (nuevo && nuevo.ancho < 200) caja.appendChild(U.aviso('adv', 'Quedó pequeño y en el papel puede verse borroso. Si tiene una imagen más grande o más sencilla, úsela.'));
        caja.appendChild(archivo);
        caja.appendChild(msgLogo);
        var enviado = nuevo; // mientras se guarda, la persona puede tocar Descartar o elegir otro
        guardarLogo = nuevo && UI.botonGuardar('Guardar logo', {
          accion: 'guardarLogo', msg: msgLogo, datos: function () { return { logo: enviado.url }; },
          alGuardar: function () {
            var faltan = hayDatosSinGuardar();
            emp.logo = enviado.url;
            if (nuevo === enviado) nuevo = null;
            pintar(); ver();
            hecho(zona, (juntos && !faltan ? 'Datos y logo guardados. Así salen' : 'Logo guardado. Sale') + ' desde ahora en remisiones, recibos y listas de precios.' + (faltan ? ' Falta guardar los datos que cambió.' : ''),
              [enlace(ctx, 'Ver la lista de precios', 'ventas', 'lista')]);
            juntos = false;
          }
        });
        caja.appendChild(h('div', { class: 'ctl-botones' }, nuevo
          ? [guardarLogo, boton('Elegir otra', '', pedir), boton('Descartar', '', function () { nuevo = null; pintar(); ver(); })]
          : [boton(emp.logo ? 'Cambiar logo' : 'Subir logo', emp.logo ? '' : 'btn-pri', pedir), emp.logo ? boton('Quitar', 'btn-peligro', quitar) : null]));
      }
      pintar();
      return caja;
    }
  }

  /** Encabezado, un equipo de ejemplo y las condiciones, con las mismas palabras de la remisión de verdad (modulos/documentos.js). */
  function pintarVista(caja, d, logo) {
    function linea(partes) { var t = partes.filter(Boolean).join(' · '); return t ? h('span', null, t) : null; }
    U.vaciar(caja);
    caja.appendChild(h('div', { class: 'ctl-hoja-cab' },
      logo ? h('img', { src: logo, alt: '' }) : null,
      h('div', { class: 'ctl-hoja-negocio' }, h('b', null, d.nombre || 'Nombre del negocio'), linea([d.documento && (/[a-z]/i.test(d.documento) ? '' : 'NIT ') + d.documento]), linea([d.direccion, d.ciudad]), linea([d.telefono && 'Tel. ' + d.telefono, d.correo])),
      h('div', { class: 'ctl-hoja-num' }, h('b', null, 'REMISIÓN'), h('span', null, 'N.º 0001'), h('span', null, U.fecha(U.hoyISO())))));
    caja.appendChild(h('div', { class: 'ctl-hoja-recibe' }, 'Entregado a: ', h('b', null, 'CLIENTE DE EJEMPLO')));
    caja.appendChild(h('div', { class: 'ctl-hoja-equipo' }, h('span', null, h('b', null, 'iPhone 17 256 GB Negro'), h('small', null, 'IMEI 350000000000001')), h('span', null, pesos(4000000))));
    if (d.condiciones) caja.appendChild(h('div', { class: 'ctl-hoja-cond' }, h('b', null, 'Condiciones y garantía'), h('span', null, d.condiciones)));
  }

  // ---------- reducir el logo en el navegador ----------
  /* El logo se guarda como texto en una celda de Google Sheets: máximo 45.000 letras contando el encabezado (≈ 33 KB de imagen). */
  var LOGO_LETRAS = 44900, LOGO_ANCHO = 480, LOGO_ALTO = 400, NO_ABRE = 'No se pudo abrir esa imagen. Guárdela como PNG o JPG e intente de nuevo.';

  /** Archivo → {url, ancho}, o un error que dice qué hacer. */
  function prepararLogo(archivo) {
    var esSvg = /svg/i.test(archivo.type) || /\.svg$/i.test(archivo.name || '');
    var listo = esSvg ? archivo.text().then(function (t) { return new Blob([svgConMedidas(t)], { type: 'image/svg+xml' }); }) : Promise.resolve(archivo);
    return listo.then(function (blob) {
      return new Promise(function (ok, mal) {
        var url = URL.createObjectURL(blob), img = new Image();
        img.onload = function () {
          try { ok(reducirLogo(img)); } catch (e) { mal(e.constructor === Error ? e : new Error(NO_ABRE)); } // los errores propios del navegador vienen en inglés
          URL.revokeObjectURL(url);
        };
        img.onerror = function () { URL.revokeObjectURL(url); mal(new Error(NO_ABRE)); };
        img.src = url;
      });
    });
  }
  /** Un SVG puede venir sin tamaño y algunos navegadores no lo dibujan; además se pide grande para que no salga borroso. */
  function svgConMedidas(texto) {
    var doc = new DOMParser().parseFromString(texto, 'image/svg+xml'), s = doc.documentElement;
    if (!s || s.localName !== 'svg') throw new Error(NO_ABRE);
    function medida(k) { var v = String(s.getAttribute(k) || ''); return /%/.test(v) ? 0 : parseFloat(v) || 0; }
    var caja = String(s.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), an = medida('width') || caja[2] || 480, al = medida('height') || caja[3] || an / 2;
    if (caja.length !== 4) s.setAttribute('viewBox', '0 0 ' + an + ' ' + al);
    s.setAttribute('width', LOGO_ANCHO * 2); s.setAttribute('height', Math.round(LOGO_ANCHO * 2 * al / an));
    return new XMLSerializer().serializeToString(doc);
  }
  function lienzo(ancho, alto) {
    var c = document.createElement('canvas'); c.width = Math.max(Math.round(ancho), 1); c.height = Math.max(Math.round(alto), 1);
    var cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high';
    return { c: c, cx: cx };
  }
  /** Quita los bordes vacíos y baja calidad y tamaño, en ese orden, hasta que quepa. */
  function reducirLogo(img) {
    var an = img.naturalWidth, al = img.naturalHeight;
    if (!an || !al) throw new Error(NO_ABRE);
    var f = Math.min(1, 1600 / Math.max(an, al)), base = lienzo(an * f, al * f);
    base.cx.drawImage(img, 0, 0, base.c.width, base.c.height);
    var m = marco(base.cx, base.c.width, base.c.height);
    // Con transparencia: WEBP la conserva. Sin ella: JPG, que todo lo abre. El PNG va primero porque no pierde nada.
    var formatos = [['image/png']].concat([0.92, 0.8, 0.65].map(function (q) { return [m.transparente ? 'image/webp' : 'image/jpeg', q]; }));
    for (var ancho = Math.min(LOGO_ANCHO, m.w, LOGO_ALTO * m.w / m.h); ancho >= 40; ancho *= 0.82) {
      var l = lienzo(ancho, ancho * m.h / m.w);
      l.cx.drawImage(base.c, m.x, m.y, m.w, m.h, 0, 0, l.c.width, l.c.height);
      for (var i = 0; i < formatos.length; i++) {
        var url = l.c.toDataURL(formatos[i][0], formatos[i][1]);
        // un navegador que no sabe hacer WEBP devuelve otro formato: se pasa al siguiente intento
        if (url.indexOf('data:' + formatos[i][0]) === 0 && url.length <= LOGO_LETRAS) return { url: url, ancho: l.c.width };
      }
    }
    throw new Error('Esa imagen tiene demasiado detalle para un logo. Use una más sencilla.');
  }
  /** Parte de la imagen que sí tiene dibujo. Muchos logos vienen en un cuadro grande y vacío: sin recortarlo saldrían diminutos. */
  function marco(cx, w, h2) {
    var d = cx.getImageData(0, 0, w, h2).data, x0 = w, y0 = h2, x1 = -1, y1 = -1, transparente = false, pintado = false;
    for (var y = 0, i = 0; y < h2; y++) {
      for (var x = 0; x < w; x++, i += 4) {
        if (d[i + 3] < 250) transparente = true;
        if (d[i + 3] < 12) continue;
        pintado = true;
        if (d[i] > 247 && d[i + 1] > 247 && d[i + 2] > 247) continue; // blanco: en el papel no se ve
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) throw new Error(pintado && transparente ? 'Ese logo es blanco y en el papel no se vería. Suba la versión de color o con fondo.' : 'Esa imagen está en blanco. Elija otra.');
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, transparente: transparente };
  }

  // ---------- PARÁMETROS ----------
  function numeroDoc(prefijo, n) { var s = String(n); while (s.length < 4) s = '0' + s; return (prefijo || '') + s; }

  /** Qué pasa con cada valor, en un ejemplo que cambia al escribir. */
  var EJEMPLOS = {
    plazo_credito: function (v) { return 'Una factura de hoy vencería el ' + U.fecha(UI.masDias(U.hoyISO(), v)) + '.'; },
    redondeo_precio: function (v) { return Number(v) > 1 ? 'Un precio de ' + pesos(3412300) + ' se sugiere en ' + pesos(UI.precioCon(3412300, { tipo: 'cop', valor: 0 }, Number(v))) + '.' : 'Los precios sugeridos salen con todos sus pesos.'; },
    interes_mensual: function (v) { return 'Un equipo de ' + pesos(4000000) + ' quieto 30 días le cuesta ' + pesos(4000000 * v / 100) + '.'; },
    gmf_4x1000: function (v) { return 'Si salen ' + pesos(1000000) + ', el banco cobra ' + pesos(1000 * v) + '.'; },
    siguiente_factura: function (v, i) { return 'La próxima factura será la ' + numeroDoc(i.prefijo, v) + '.'; },
    siguiente_consignacion: function (v, i) { return 'La próxima entrega será la ' + numeroDoc(i.prefijo, v) + '.'; }
  };
  /** Lo que se cambia en otra pantalla, al lado de lo que se le parece. */
  var ENLACES = {
    precios: ['Los márgenes de cada cliente y la ganancia mínima se cambian en Ventas › Márgenes.', 'Ir a Márgenes', 'ventas', 'margenes'],
    tasa: ['La tasa de hoy se ve y se puede fijar a mano en Inicio.', 'Ver la tasa de hoy', 'inicio', 'resumen'],
    saldos: ['Los saldos y qué cuentas cobran 4x1000 están en Finanzas › Medios de pago.', 'Ir a Medios de pago', 'finanzas', 'medios']
  };
  /** Reglas cortas: en el computador van de a dos por renglón. */
  var CORTAS = ['semaforo_credito_amarillo', 'semaforo_credito_rojo', 'semaforo_consig_amarillo', 'semaforo_consig_rojo', 'interes_mensual', 'gmf_4x1000', 'siguiente_factura', 'siguiente_consignacion'];
  /** Grupo con semáforo → [clave del amarillo, clave del rojo]. */
  var SEMAFOROS = { credito: ['semaforo_credito_amarillo', 'semaforo_credito_rojo'], consignacion: ['semaforo_consig_amarillo', 'semaforo_consig_rojo'] };

  S.parametros = function (ctx) { return abrir(ctx, 'getParametros', function (c, d) { pintarParametros(c, d); }); };

  /** Control de una regla según su tipo → {nodo, valor(), poner(v)}. valor() = null si está vacío o no es un número. */
  function controlRegla(i, alCambiar) {
    var c;
    if (i.tipo === 'si_no') return UI.casilla(i.etiqueta, i.valor, alCambiar);
    if (i.tipo === 'fecha') return UI.campoFecha(i.etiqueta, { valor: i.valor, vacia: true, alCambiar: alCambiar });
    if (i.tipo === 'texto') { c = UI.campoTexto(i.etiqueta, { valor: i.valor, max: i.max, tipo: i.formato === 'correo' ? 'email' : 'text', alCambiar: alCambiar }); return c; }
    if (i.tipo === 'lista') { c = UI.campoLista(i.etiqueta, i.opciones, { valor: i.valor, alCambiar: alCambiar }); return { nodo: c.nodo, poner: c.poner, valor: function () { return Number(c.valor()); } }; }
    if (i.muestra) { // número de documento: se escribe como sale en el papel (0013), no como cantidad (13 o 1.300)
      c = UI.campoTexto(i.etiqueta, { valor: numeroDoc('', i.valor), max: 6, teclado: 'numeric', alCambiar: alCambiar });
      return { nodo: c.nodo, poner: function (v) { c.poner(numeroDoc('', v)); }, valor: function () { var s = c.valor(); return /^\d+$/.test(s) ? Number(s) : null; } };
    }
    return UI.campoDinero(i.etiqueta, { valor: i.valor, decimales: i.decimales || 0, prefijo: i.tipo === 'dinero' ? '$' : '', sufijo: i.unidad || '', alCambiar: alCambiar });
  }
  function falla(i, v) {
    if (v === null) return 'Escriba "' + i.etiqueta + '".';
    if (typeof v === 'number' && i.tipo !== 'lista' && ((i.min !== undefined && v < i.min) || (i.max !== undefined && v > i.max))) {
      return i.muestra && v < i.min ? 'Solo puede subir: el siguiente es el ' + i.muestra + '.' : 'Debe estar entre ' + (i.tipo === 'dinero' ? pesos(i.min) + ' y ' + pesos(i.max) : i.min + ' y ' + i.max + (i.unidad ? ' ' + i.unidad : '')) + '.';
    }
    return '';
  }

  function pintarParametros(ctx, d, aviso) {
    var zona = h('div', { class: 'mensajes' }), campos = {}, revisar = [];
    var caja = h('div', { class: 'ctl-grupos' }), msg = h('div', { class: 'mensajes' }), txt = h('span', { class: 'ctl-barra-txt', 'aria-live': 'polite' });

    d.grupos.forEach(function (g) {
      var reglas = h('div', { class: 'ctl-reglas' }), card = h('section', { class: 'card pila', 'data-grupo': g.id }, h('h2', null, g.nombre), reglas);
      g.items.forEach(function (i) {
        var ej = h('p', { class: 'ctl-ejemplo' }), c = controlRegla(i, function () { refrescar(i.clave); });
        var nodo = h('div', { class: 'ctl-regla' + (CORTAS.indexOf(i.clave) < 0 ? ' ctl-ancho' : ''), 'data-clave': i.clave }, c.nodo, h('p', { class: 'nota' }, i.ayuda), ej);
        campos[i.clave] = { item: i, control: c, nodo: nodo };
        revisar.push(function () {
          var v = c.valor(), mal = v === i.valor ? '' : falla(i, v);
          ej.textContent = mal || (EJEMPLOS[i.clave] && v !== null ? EJEMPLOS[i.clave](v, i) : '');
          ej.classList.toggle('mal', !!mal);
          return mal ? { nodo: nodo, texto: /^Escriba/.test(mal) ? mal : '"' + i.etiqueta + '" ' + mal.charAt(0).toLowerCase() + mal.slice(1) } : null;
        });
        reglas.appendChild(nodo);
      });
      if (SEMAFOROS[g.id]) card.appendChild(escala(SEMAFOROS[g.id], g.nombre));
      if (ENLACES[g.id]) card.appendChild(h('div', { class: 'ctl-enlace' }, h('p', { class: 'nota' }, ENLACES[g.id][0]), h('button', { type: 'button', class: 'btn', onClick: function () { ctx.ir(ENLACES[g.id][2], ENLACES[g.id][3]); } }, ENLACES[g.id][1])));
      caja.appendChild(card);
    });

    /** Los tres colores con sus días, según lo que esté escrito. */
    function escala(claves, grupo) {
      var nodo = h('div', { class: 'ctl-escala', 'aria-live': 'polite' });
      revisar.push(function () {
        var am = campos[claves[0]].control.valor(), ro = campos[claves[1]].control.valor();
        U.vaciar(nodo);
        if (am === null || ro === null) return null;
        if (am >= ro) {
          nodo.appendChild(h('p', { class: 'ctl-ejemplo mal' }, 'El amarillo debe empezar antes que el rojo.'));
          return { nodo: campos[claves[0]].nodo, texto: 'En "' + grupo + '", el amarillo debe empezar antes que el rojo.' };
        }
        function dias(a, b) { return a === b ? (a === 0 ? 'el mismo día' : a === 1 ? '1 día' : a + ' días') : a + ' a ' + b + ' días'; }
        [['verde', '● Al día: ' + dias(0, am - 1)], ['amarillo', '● Amarillo: ' + dias(am, ro - 1)], ['rojo', '● Rojo: ' + ro + ' días o más']].forEach(function (x) { nodo.appendChild(U.sem(x[0], x[1])); });
        return null;
      });
      return nodo;
    }

    function cambios() { return Object.keys(campos).filter(function (k) { return campos[k].control.valor() !== campos[k].item.valor; }); }
    function errores() { return revisar.map(function (f) { return f(); }).filter(Boolean); }
    var guardar = UI.botonGuardar('Guardar cambios', {
      accion: 'guardarParametros', msg: msg,
      datos: function () {
        var mal = errores()[0], v = {};
        if (mal) { // la barra está abajo: se lleva a la persona hasta el dato que debe corregir
          mal.nodo.scrollIntoView({ block: 'center' });
          var entrada = mal.nodo.querySelector('input, select');
          if (entrada) entrada.focus({ preventScroll: true });
          throw new Error(mal.texto);
        }
        cambios().forEach(function (k) { v[k] = campos[k].control.valor(); });
        return { valores: v };
      },
      alGuardar: function (r) {
        if (!r) { releer(ctx); return; }
        // los números de documento no se pueden devolver; el resto sí
        var antes = {}, l = cambios();
        l.forEach(function (k) { if (!campos[k].item.muestra) antes[k] = campos[k].item.valor; });
        var n = Object.keys(antes).length;
        pintarParametros(ctx, r, { texto: 'Guardado.' + (n && n < l.length ? ' Si deshace, la numeración no se devuelve.' : ''), cambios: r.cambios, antes: antes });
      }
    });
    var descartar = h('button', { type: 'button', class: 'btn', onClick: function () { Object.keys(campos).forEach(function (k) { campos[k].control.poner(campos[k].item.valor); }); U.vaciar(msg); refrescar(); } }, 'Descartar');
    var barra = UI.barraTotal(msg, txt, h('span', { class: 'ctl-barra-botones' }, descartar, guardar));
    barra.classList.add('ctl-barra');

    /** clave = la regla que se acaba de tocar. */
    function refrescar(clave) {
      var l = cambios();
      errores();
      barra.hidden = !l.length;
      txt.textContent = (l.length === 1 ? '1 cambio' : l.length + ' cambios') + ' sin guardar' + (l.length > 2 ? '' : ': ' + l.map(function (k) { return campos[k].item.etiqueta; }).join(', ')) + '.'; // con más nombres la barra ocuparía media pantalla del celular
      if (clave && l.length) campos[clave].nodo.querySelector('input, select').scrollIntoView({ block: 'nearest' }); // que la barra no tape lo que se está cambiando
    }
    U.vaciar(ctx.root).appendChild(zona);
    ctx.root.appendChild(caja);
    ctx.root.appendChild(barra);
    refrescar();
    ctx.vigilarCambios(function () { return cambios().length > 0; });

    if (aviso) {
      hecho(zona, aviso.texto, [aviso.antes && Object.keys(aviso.antes).length ? UI.botonGuardar('Deshacer', {
        accion: 'guardarParametros', clase: 'ctl-suave', msg: zona, datos: function () { return { valores: aviso.antes }; },
        alGuardar: function (r) { if (r) pintarParametros(ctx, r, { texto: 'Todo volvió a como estaba.', cambios: r.cambios }); else releer(ctx); }
      }) : null], (aviso.cambios || []).map(function (c) { return c.etiqueta + ': ' + c.antes + ' → ' + c.ahora; }));
    }
  }

  // ---------- USUARIOS ----------
  var ROLES = {
    admin: { nombre: 'Administrador', texto: 'Ve y cambia todo: costos, ganancia, bancos, gastos y esta sección de Control.' },
    asistente: { nombre: 'Asistente', texto: 'Vende, registra abonos, recibe, traslada y entrega en consignación. No ve costos, ganancia, bancos ni gastos, y a usted le llega un aviso de lo que hace.' }
  };
  function rolTxt(r) { return ROLES[r] ? ROLES[r].nombre : 'Sin rol'; }
  /** Mismo orden del servidor: con acceso primero y, entre ellos, los administradores. */
  function ordenUsuarios(a, b) {
    function peso(u) { return (u.activo ? 0 : 2) + (u.rol === 'admin' ? 0 : 1); }
    return peso(a) - peso(b) || UI.norm(a.nombre).localeCompare(UI.norm(b.nombre));
  }

  S.usuarios = function (ctx) { return abrir(ctx, 'listarUsuarios', function (c, l) { pintarUsuarios(c, l); }); };

  function pintarUsuarios(ctx, lista, aviso) {
    var zona = h('div', { class: 'mensajes' }), cont = h('div'), texto = '', cuantas = h('h2');
    var buscar = h('div', { class: 'ctl-buscar' }, UI.buscador('Buscar por nombre o correo', function (t) { texto = t; pintarLista(); }).nodo);
    /** Pone en la lista a la persona como la devolvió el servidor, sin volver a pedirla, y deja arriba lo que se hizo. aviso(u) → {texto, pasos}. */
    function volver(u, aviso) {
      if (u) pintarUsuarios(ctx, lista.filter(function (x) { return x.email !== u.email; }).concat([u]).sort(ordenUsuarios), aviso(u));
      else releer(ctx);
    }
    function estado(u) { return !u.activo ? U.sem('gris', '● Sin acceso') : !u.rol ? U.sem('amarillo', '● No puede entrar: falta el rol') : U.sem('verde', '● Con acceso'); }
    function pintarLista() {
      var partes = UI.norm(texto).split(' ').filter(Boolean), entran = lista.filter(function (u) { return u.activo && u.rol; }).length;
      cuantas.textContent = entran === 1 ? '1 persona con acceso' : entran + ' personas con acceso';
      buscar.hidden = lista.length <= 6 && !texto;
      var hay = lista.filter(function (u) { var t = UI.norm(u.nombre + ' ' + u.email + ' ' + rolTxt(u.rol)); return partes.every(function (p) { return t.indexOf(p) >= 0; }); });
      U.vaciar(cont).appendChild(P.tabla([
        { t: 'Persona', prin: true, v: function (u) { return h('span', { class: 'ctl-persona' }, h('b', null, u.nombre), u.yo ? h('span', { class: 'ctl-usted' }, 'Usted') : null, h('small', null, u.email)); } },
        { t: 'Rol', v: function (u) { return rolTxt(u.rol); } },
        { t: 'Acceso', v: estado },
        { t: 'Acciones', v: function (u) {
          return UI.acciones([
            { texto: 'Cambiar', id: 'cambiar', aria: 'Cambiar los datos de ' + u.nombre, clic: function () { editarUsuario(u, volver); } },
            u.yo ? null : u.activo ? { texto: 'Quitar acceso', id: 'quitar', clase: 'btn-peligro', aria: 'Quitar el acceso a ' + u.nombre, clic: function () { cambiarAcceso(u, false, volver); } }
              : { texto: 'Dar acceso', id: 'activar', aria: 'Dar acceso a ' + u.nombre, clic: function () { cambiarAcceso(u, true, volver); } },
            { texto: 'Qué ha hecho', id: 'actividad', aria: 'Ver qué ha hecho ' + u.nombre, clic: function () { ctx.ir('control', 'bitacora', { u: u.email }); } }
          ]);
        } }
      ], hay, { vacio: 'Nadie coincide con esa búsqueda.', claseFila: function (u) { return u.activo ? '' : 'ctl-inactivo'; } }));
    }
    U.vaciar(ctx.root).appendChild(zona);
    ctx.root.appendChild(h('section', { class: 'card ctl-roles' }, ['admin', 'asistente'].map(function (r) { return h('p', { class: 'ctl-texto' }, h('b', null, ROLES[r].nombre + '. '), ROLES[r].texto); })));
    ctx.root.appendChild(h('section', { class: 'card tabla ctl-usuarios' },
      h('div', { class: 'tit-exportar' }, cuantas,
        h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { nuevoUsuario(volver); } }, '＋ Agregar usuario')),
      buscar, cont));
    pintarLista();
    ctx.releer = function () { return UI.leer('listarUsuarios').then(function (l) { lista = l; pintarLista(); }); }; // lo de arriba (a quién se le acaba de dar acceso) sigue ahí
    if (aviso) hecho(zona, aviso.texto, aviso.pasos);
  }

  /** Rol con su explicación debajo. */
  function campoRol(valor) {
    var nota = h('span', { class: 'campo-nota' });
    function ver() { nota.textContent = ROLES[c.valor()] ? ROLES[c.valor()].texto : 'Elija qué puede hacer.'; }
    var c = UI.segmento('Rol', [{ id: 'asistente', texto: 'Asistente' }, { id: 'admin', texto: 'Administrador' }], { valor: valor, conEtiqueta: true, alCambiar: function () { ver(); } });
    c.nodo.classList.add('ctl-rol');
    c.nodo.appendChild(nota);
    ver();
    return c;
  }

  /** Aviso mientras se escribe el correo: los errores más comunes dejan a la persona sin poder entrar. */
  function notaCorreo(s) {
    var dom = String(s || '').trim().toLowerCase().split('@')[1] || '';
    if (/^g[a-z]{2,5}\.(com|co|con|cm|om)$/.test(dom) && dom !== 'gmail.com' && dom !== 'gmx.com') return '¿Quiso escribir @gmail.com?';
    if (/^(hotmail|outlook|live|yahoo|icloud)\./.test(dom)) return 'Solo sirve si esa persona entra a Google con este correo.';
    return 'Escríbalo igual a como aparece en su cuenta de Google.';
  }

  function nuevoUsuario(volver) {
    var nota = h('span', { class: 'campo-nota' }, notaCorreo(''));
    var correo = UI.campoTexto('Correo de Google', { tipo: 'email', max: 120, ejemplo: 'nombre@gmail.com', alCambiar: function (v) { nota.textContent = notaCorreo(v); } });
    correo.nodo.appendChild(nota);
    var nombre = UI.campoTexto('Nombre', { max: 60, nota: 'Así sale en los movimientos y en los avisos.' }), rol = campoRol('asistente');
    UI.formulario({
      titulo: 'Agregar usuario', texto: 'Agregar', accion: 'guardarUsuario', cuerpo: [correo.nodo, nombre.nodo, rol.nodo],
      datos: function () {
        UI.falta(!correo.valor(), 'Escriba el correo de Google.');
        UI.falta(!nombre.valor(), 'Escriba el nombre.');
        return { email: correo.valor(), nombre: nombre.valor(), rol: rol.valor(), activo: true, nuevo: true };
      },
      alGuardar: function (r) {
        volver(r, function (u) { return { texto: u.nombre + ' ya puede entrar como ' + rolTxt(u.rol).toLowerCase() + ' con su cuenta de Google. Envíele el enlace de la app.', pasos: pasosInvitar(u) }; });
      }
    });
  }

  /** Mandarle el enlace a la persona nueva: sin él no sabe por dónde entrar. */
  function pasosInvitar(u) {
    var url = location.origin + location.pathname, texto = 'Hola, ' + u.nombre + '. Ya puede entrar a JOTA con su cuenta de Google (' + u.email + '): ' + url;
    var copiar = h('button', { type: 'button', class: 'btn', onClick: function () { UI.copiar(texto).then(function (si) { copiar.textContent = si ? 'Mensaje copiado' : 'No se pudo copiar'; }); } }, 'Copiar mensaje');
    return [h('button', { type: 'button', class: 'btn', onClick: function () { UI.whatsapp('', texto); } }, 'Enviar por WhatsApp'), copiar,
      h('span', { class: 'nota ctl-ayuda' }, 'Si Google le dice que el acceso está bloqueado, falta agregar ese correo en los usuarios de prueba de Google Cloud (paso 4 de la guía de instalación).')];
  }

  function editarUsuario(u, volver) {
    var nombre = UI.campoTexto('Nombre', { valor: u.nombre, max: 60, nota: 'Así sale en los movimientos y en los avisos.' }), rol = u.yo ? null : campoRol(u.rol);
    UI.formulario({
      titulo: 'Datos de ' + u.nombre, accion: 'guardarUsuario',
      cuerpo: [UI.datos([['Correo de Google', u.email]]), nombre.nodo, rol ? rol.nodo : h('p', { class: 'nota' }, 'Su propio rol y su acceso solo los puede cambiar otro administrador.'),
        h('p', { class: 'nota' }, 'El correo no se cambia: si la persona usa otro, agréguelo como usuario nuevo y quítele el acceso a este.')],
      datos: function () {
        UI.falta(!nombre.valor(), 'Escriba el nombre.');
        UI.falta(rol && !ROLES[rol.valor()], 'Elija el rol: administrador o asistente.');
        return { email: u.email, nombre: nombre.valor(), rol: rol ? rol.valor() : u.rol, activo: u.activo };
      },
      alGuardar: function (r) {
        volver(r, function (n) {
          if (n.rol === u.rol) return { texto: n.nombre === u.nombre ? 'No había nada que cambiar.' : 'Guardado: ahora se llama ' + n.nombre + '.' + (u.yo ? ' Arriba lo verá cuando vuelva a abrir la app.' : '') };
          return {
            texto: n.nombre + ' ahora es ' + rolTxt(n.rol).toLowerCase() + '. Si tiene la app abierta, debe cerrarla y volver a abrirla para ver el cambio.',
            pasos: ROLES[u.rol] ? [deshacer({ email: u.email, rol: u.rol }, n.nombre + ' volvió a ser ' + rolTxt(u.rol).toLowerCase() + '.', volver)] : null
          };
        });
      }
    });
  }

  function cambiarAcceso(u, activo, volver) {
    var rol = activo && !ROLES[u.rol] ? campoRol('') : null; // el rol mal escrito en la hoja no deja entrar: hay que elegirlo
    UI.formulario({
      titulo: (activo ? 'Dar acceso a ' : 'Quitar el acceso a ') + u.nombre, texto: activo ? 'Dar acceso' : 'Quitar acceso', clase: activo ? 'btn-pri' : 'btn-peligro', accion: 'guardarUsuario',
      cuerpo: [parrafo(activo ? u.nombre + ' (' + u.email + ') podrá entrar otra vez' + (rol ? '.' : ' como ' + rolTxt(u.rol).toLowerCase() + '.')
        : u.nombre + ' (' + u.email + ') no podrá entrar más. Si tiene la app abierta, se le cierra en el siguiente toque.\nTodo lo que registró se conserva y usted puede devolverle el acceso cuando quiera.'), rol && rol.nodo],
      datos: function () {
        UI.falta(rol && !ROLES[rol.valor()], 'Elija el rol: administrador o asistente.');
        return { email: u.email, nombre: u.nombre, rol: rol ? rol.valor() : u.rol, activo: activo };
      },
      alGuardar: function (r) {
        volver(r, function () {
          return activo ? { texto: u.nombre + ' ya puede entrar otra vez.', pasos: pasosInvitar(u) }
            : { texto: u.nombre + ' ya no puede entrar.', pasos: ROLES[u.rol] && [deshacer({ email: u.email, activo: true }, u.nombre + ' tiene acceso otra vez.', volver)] };
        });
      }
    });
  }
  function deshacer(datos, texto, volver) {
    var msg = h('div', { class: 'mensajes' });
    return [UI.botonGuardar('Deshacer', { accion: 'guardarUsuario', clase: 'ctl-suave', msg: msg, datos: function () { return datos; }, alGuardar: function (r) { volver(r, function () { return { texto: texto }; }); } }), msg];
  }

  // ---------- EXPORTAR ----------
  /** Misma descarga de siempre, con los nombres de los usuarios que haya hoy. */
  function hojasResumen() {
    return Promise.all([API.llamar('listarEquipos', {}), API.llamar('listarBodegas'), API.llamar('getCartera'), API.llamar('getConsignaciones'), API.llamar('getBitacora', { limite: 1000 }), UI.leer('listarUsuarios')]).then(function (r) {
      var equipos = r[0] || [], cuenta = {}, nombres = {};
      var cartera = (r[2] || []).slice().sort(function (a, b) { return U.num(b.saldo) - U.num(a.saldo); });
      equipos.forEach(function (e) { cuenta[e.bodega_id] = (cuenta[e.bodega_id] || 0) + 1; });
      (r[5] || []).forEach(function (u) { nombres[u.email] = u.nombre; });
      return [
        P.hojaEquipos(equipos, true),
        { nombre: 'Bodegas', encabezados: ['Bodega', 'Tipo', 'Activa', 'Equipos'], filas: (r[1] || []).map(function (b) { return [b.nombre, P.esConsig(b) ? 'Consignación' : 'Propia', b.activa === false || b.activa === 'FALSE' ? 'No' : 'Sí', cuenta[b.id] || 0]; }) },
        P.hojaClientes(cartera), P.hojaFacturas(cartera), P.hojaConsignaciones(r[3] || []),
        { nombre: 'Bitácora', encabezados: ['Fecha', 'Usuario', 'Qué hizo', 'En qué', 'Detalle'], filas: (r[4] || []).map(function (b) {
          return [b.fecha, nombres[b.usuario] || b.usuario, b.accion_texto || b.accion, b.sobre === undefined ? String(b.ref_id || '') : b.sobre, b.detalle || ''];
        }) }
      ];
    });
  }

  S.exportar = function (ctx) {
    /** Tarjeta con su botón. armar() → Promise<hojas>. */
    function tarjeta(id, titulo, texto, boton, armar, espera, nota) {
      var msg = h('div', { class: 'mensajes' });
      var b = h('button', { type: 'button', class: 'btn btn-pri', 'data-exportar': id, onClick: function () {
        b.disabled = true; b.textContent = 'Preparando…';
        U.vaciar(msg).appendChild(U.aviso('info', espera));
        armar().then(function (hojas) {
          var archivo = 'JOTA_' + id + '_' + U.hoyISO() + '.xlsx', filas = hojas.reduce(function (s, x) { return s + x.filas.length; }, 0);
          XLSX_JOTA.descargar(archivo, hojas);
          U.vaciar(msg).appendChild(U.aviso('ok', 'Listo: se descargó ' + archivo + ' con ' + hojas.length + ' hojas y ' + U.entero(filas) + ' renglones.'));
          msg.appendChild(h('details', { class: 'ctl-trae' }, h('summary', null, 'Ver qué trae'), h('ul', null, hojas.map(function (x) { return h('li', null, h('span', null, x.nombre), h('b', null, U.entero(x.filas.length))); }))));
        }).then(null, function (e) { U.vaciar(msg).appendChild(U.aviso('error', 'No se descargó nada. ' + (e.message || 'Intente de nuevo.'))); })
          .then(function () { b.disabled = false; b.textContent = boton; msg.scrollIntoView({ block: 'nearest' }); });
      } }, boton);
      return h('section', { class: 'card pila ctl-descarga' }, h('h2', null, titulo), parrafo(texto), nota ? h('p', { class: 'nota' }, nota) : null, h('div', { class: 'ctl-guardar' }, b), msg);
    }
    U.vaciar(ctx.root);
    ctx.root.appendChild(h('div', { class: 'fila ctl-descargas' },
      tarjeta('resumen', 'Resumen para trabajar', 'Un Excel con lo que hay hoy: inventario con su costo, bodegas, cartera, facturas por cobrar, consignación y los últimos 1.000 cambios.',
        '⬇ Descargar resumen', hojasResumen, 'Preparando el resumen…'),
      tarjeta('copia_completa', 'Copia completa de todos los datos', 'Un Excel con todo lo registrado, también lo vendido, pagado y anulado: equipos, facturas, abonos, pedidos, pagos, bancos, gastos, préstamos, usuarios, parámetros y bitácora. Una hoja por tema.',
        '⬇ Descargar copia completa', function () { return API.llamar('exportarTodo').then(function (r) { return r.hojas; }); }, 'Reuniendo todos los datos. Puede tardar hasta un minuto: no cierre la app.',
        'Antes de sumar una columna en Excel, quite con el filtro lo anulado y lo devuelto: cada hoja lo dice en "Estado", "Anulado" o "Devuelto".')));
    ctx.root.appendChild(h('section', { class: 'card pila' }, h('h2', null, 'Antes de compartir estos archivos'),
      parrafo('Traen costos, ganancia, saldos y datos de sus clientes. Guárdelos en un lugar seguro y no los reenvíe. Cada copia completa que se descarga queda anotada en la bitácora.'),
      h('p', { class: 'nota' }, 'Además, el sistema guarda solo, cada madrugada, una copia en la carpeta de respaldos de su Google Drive (JOTA_RESPALDOS). El logo y la conexión con Google solo están en esa copia.')));
    return Promise.resolve();
  };
})();
