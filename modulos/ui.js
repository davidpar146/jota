/* JOTA · controles compartidos por las pantallas de modulos/*.js (window.UI).
 * Todo control devuelve {nodo, valor(), …}: `nodo` se pone en la pantalla y `valor()` da el dato listo para enviar. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui;

  // ---------- listas que se leyeron hace poco (2 minutos): no se vuelven a pedir. Con cualquier guardado se olvidan (ver `memoria` en api.js) ----------
  var SIRVE_MS = 120000;
  /**
   * Tienen que ser de esta visita a la pantalla (10 s antes también, como en api.js): si no, otra pestaña u otras fechas saldrían con lo de la vez pasada cuando arriba ya dice que está al día.
   * En una ventana sirve lo de los 2 minutos, para que abra de una.
   */
  function leer(accion, data) { return API.llamar(accion, data || {}, { sirve: document.querySelector('dialog[open]') ? SIRVE_MS : Math.min(SIRVE_MS, deLaVisita()) }); }
  /** Hace cuánto (ms) abrió la pantalla: para API.llamar(…, {sirve}) con lo que se sigue viendo igual aunque lleve un buen rato en ella. */
  function deLaVisita() { return Date.now() - U.abrio + 10000; }
  function olvidar() { API.olvidar(); }

  /** tipo: 'cliente' | 'proveedor' | 'socio' | 'prestamista' | '' (todos) → [{id, nombre, telefono_whatsapp, …}] */
  function terceros(tipo) { return leer('listarTerceros', tipo ? { tipo: tipo } : {}); }
  /** [{medio_id, nombre, moneda:'COP'|'USDT', tipo}] */
  function medios() { return leer('mediosPago'); }
  /** Inventario vivo: [{id, imei, producto, …}] */
  function equipos() { return leer('listarEquipos'); }
  /** Tasa vigente {valor, …} */
  function tasa() { return leer('getTasa'); }

  // ---------- textos ----------
  function norm(s) { return String(s === null || s === undefined ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/(^|\s)\+(?=\d)/g, '$1').replace(/\s+/g, ' ').trim(); } // sin el + de los teléfonos: así se encuentra el que se copia de WhatsApp
  function usdt(n) { return n === null || n === undefined || n === '' ? '—' : U.num(n).toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' USDT'; }
  function dinero(n, moneda) { return moneda === 'USDT' ? usdt(n) : U.cop(n); }
  function pct(n) { return n === null || n === undefined || n === '' ? '—' : U.num(n).toLocaleString('es-CO', { maximumFractionDigits: 2 }) + ' %'; }
  /** Precio = costo + margen {tipo, valor}, redondeado hacia arriba igual que en el servidor (redondearPrecio_). redondeo viene en cotizar. */
  function precioCon(costo, m, redondeo) { var v = m.tipo === 'cop' ? U.num(costo) + m.valor : U.num(costo) * (1 + m.valor / 100), p = redondeo || 10000; return Math.ceil((v - 0.5) / p) * p; }
  /** "15 %" o "$ 150.000 por equipo" */
  function margenTxt(tipo, valor) { return !tipo || valor === '' || valor === null || valor === undefined ? '—' : tipo === 'cop' ? U.cop(valor) + ' por equipo' : pct(valor); }
  /** 573001234567 → "300 123 4567". El de otro país lleva el "+": así se puede volver a guardar tal como se ve. */
  function telTxt(t) {
    var d = String(t || '').replace(/\D/g, ''), fuera = '';
    if (d.length > 15) return String(t); // dos números en el mismo dato
    if (d.length === 12 && d.slice(0, 2) === '57') d = d.slice(2);
    else if (d.length === 11 && d.charAt(0) === '1') { fuera = '+1 '; d = d.slice(1); }
    return !d ? '' : d.length === 10 ? fuera + d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6) : '+' + d;
  }
  /** Días que lleva vencida la más atrasada de estas facturas (0 = ninguna está vencida). */
  function atraso(facturas) {
    var hoy = U.hoyISO();
    return facturas.reduce(function (m, f) { return f.saldo > 0 && f.vence && f.vence < hoy ? Math.max(m, Math.round((Date.parse(hoy) - Date.parse(f.vence)) / 864e5)) : m; }, 0);
  }
  /** El semáforo cuenta los días desde la factura. Si el plazo era más corto y ya se pasó, no puede salir en verde diciendo "Al día". */
  function semaforo(s, vencida) { return s === 'verde' && vencida ? { color: 'amarillo', texto: 'Vencida' } : { color: s, texto: P.semTxt(s) }; }
  /** Teléfono para WhatsApp: solo dígitos; un celular colombiano de 10 dígitos recibe el 57. '' si no sirve. */
  function telefonoWa(t) {
    var d = String(t || '').replace(/\D/g, '');
    if (d.length === 10 && d.charAt(0) === '3') d = '57' + d;
    return d.length >= 10 && d.length <= 15 ? d : '';
  }
  /** Abre WhatsApp con un texto escrito. Sin teléfono, WhatsApp pide elegir el contacto. → false si el navegador no dejó abrirlo (con 'noopener' contestaría null siempre, y no se sabría). */
  function whatsapp(telefono, texto) {
    if (U.sinTocar) return false;
    var w = window.open('https://wa.me/' + telefonoWa(telefono) + '?text=' + encodeURIComponent(texto || ''), '_blank');
    if (w) w.opener = null;
    return !!w;
  }
  function copiar(texto) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(texto).then(function () { return true; }, function () { return copiarViejo(texto); });
    return Promise.resolve(copiarViejo(texto));
  }
  function copiarViejo(texto) {
    var t = h('textarea', { style: 'position:fixed;left:-999px;top:0', value: texto });
    (document.querySelector('dialog[open]') || document.body).appendChild(t); t.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    t.parentNode.removeChild(t);
    return ok;
  }

  // ---------- números ----------
  /**
   * "3.540.000" / "$ 3.540.000,50" / "3540000.5" → número, o null si está vacío.
   * Sin decimales y mientras se escribe solo cuentan los dígitos; con `pegado` se descartan los centavos ("3.540.000,00").
   */
  function aNumero(txt, decimales, pegado) {
    var s = String(txt === null || txt === undefined ? '' : txt).replace(/−/g, '-').replace(/[^\d.,-]/g, '');
    if (!/\d/.test(s)) return null;
    if (!decimales) {
      if (pegado) s = s.replace(/[.,]\d{1,2}$/, '');
      return Number(s.replace(/[.,]/g, '').replace(/(?!^)-/g, '')) || 0;
    }
    var c = s.lastIndexOf(','), p = s.lastIndexOf('.');
    if (c >= 0 && p >= 0) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (c >= 0) s = s.replace(/,(?=.*,)/g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return Number(s) || 0;
  }
  function escribirNumero(n, decimales) { return n === null || n === undefined || n === '' ? '' : U.num(n).toLocaleString('es-CO', { maximumFractionDigits: decimales || 0 }); }

  /**
   * Campo de dinero con separador de miles.
   * o: {valor, moneda:'COP'|'USDT', decimales?, prefijo?, sufijo?, ejemplo, nota, negativo, alCambiar(n), soloLectura, etiquetaAria}
   * → {nodo, input, valor() número o null, poner(n), moneda(m), error(texto)}
   */
  function campoDinero(etiqueta, o) {
    o = o || {};
    var dec = o.decimales !== undefined ? o.decimales : (o.moneda === 'USDT' ? 2 : 0);
    var pre = h('span', { class: 'num-pre', 'aria-hidden': 'true' }, o.prefijo !== undefined ? o.prefijo : (o.moneda === 'USDT' ? '' : '$'));
    var suf = h('span', { class: 'num-suf', 'aria-hidden': 'true' }, o.sufijo !== undefined ? o.sufijo : (o.moneda === 'USDT' ? 'USDT' : ''));
    var inp = h('input', { type: 'text', inputmode: dec ? 'decimal' : 'numeric', autocomplete: 'off', class: 'num', placeholder: o.ejemplo || '', value: escribirNumero(o.valor, dec), readonly: o.soloLectura || null, 'aria-label': etiqueta ? null : (o.etiquetaAria || 'Valor') });
    var nota = h('span', { class: 'campo-nota' }, o.nota || '');
    // Pesos: después de los miles, una coma (o un punto recién escrito) abre los centavos, que no se cuentan: "11.488.000,37" son 11.488.000 y no
    // 1.148.800.037. Si llega un tercer dígito no eran centavos sino otros miles ("1,500,000").
    var punto = false, previo = '';
    function partes() {
      var t = inp.value, i = Math.max(t.lastIndexOf(','), t.lastIndexOf('.')), cola = i < 0 ? '' : t.slice(i);
      return !dec && (/^,\d{0,2}$/.test(cola) || (punto && /^\.\d{0,2}$/.test(cola))) && t.slice(0, i).replace(/\D/g, '').length > 3 ? [t.slice(0, i), cola] : [t, ''];
    }
    function leerlo() { var n = aNumero(partes()[0], dec); return n === null ? null : (o.negativo ? n : Math.abs(n)); }
    inp.addEventListener('input', function () {
      if (!dec) { // pesos: se formatea mientras escribe, sin mover el cursor
        var cursor = inp.selectionStart || 0, final = cursor === inp.value.length, antes = inp.value.slice(0, cursor).replace(/\D/g, '').length;
        var neg = o.negativo && /^\s*[-−]/.test(inp.value), p, n;
        if (inp.value === previo + '.') punto = true;
        p = partes(); n = aNumero(p[0], 0);
        if (!p[1]) punto = false;
        inp.value = previo = n === null ? (neg ? '-' : '') : (neg && n >= 0 ? '-' : '') + escribirNumero(n, 0) + p[1];
        var pos = neg ? 1 : 0, vistos = 0; // detrás del signo: si el cursor quedara antes, el "-" se perdería con el siguiente dígito
        while (pos < inp.value.length && (final || vistos < antes)) { if (/\d/.test(inp.value.charAt(pos))) vistos++; pos++; }
        try { inp.setSelectionRange(pos, pos); } catch (e) { /* nada */ }
      }
      if (o.alCambiar) o.alCambiar(leerlo());
    });
    inp.addEventListener('paste', function (e) {
      var t = (e.clipboardData || window.clipboardData || { getData: function () { return ''; } }).getData('text'), n = aNumero(t, dec, true);
      if (n === null) return;
      e.preventDefault(); inp.value = escribirNumero(o.negativo ? n : Math.abs(n), dec);
      if (o.alCambiar) o.alCambiar(leerlo());
    });
    inp.addEventListener('blur', function () { if (dec || partes()[1]) inp.value = escribirNumero(leerlo(), dec); punto = false; });
    // Al entrar se selecciona todo para escribir encima. Sin temporizador: con uno, en un celular lento se borraría lo que ya se alcanzó a escribir.
    var recien = false;
    inp.addEventListener('focus', function () { inp.select(); recien = true; });
    inp.addEventListener('mouseup', function (e) { if (recien) e.preventDefault(); recien = false; });
    inp.addEventListener('keydown', function () { recien = false; });
    var caja = h('span', { class: 'num-caja' }, pre, inp, suf);
    var nodo = etiqueta ? h('label', { class: 'campo' }, etiqueta, caja, nota) : h('span', { class: 'campo' }, caja, nota);
    var c = {
      nodo: nodo, input: inp, valor: leerlo,
      // Si justo se está en el campo (la tasa del día llegó un momento después), queda seleccionado: lo que se escriba reemplaza y no se pega al final
      poner: function (n) { inp.value = escribirNumero(n, dec); if (document.activeElement === inp) inp.select(); },
      nota: function (t) { nota.textContent = t || ''; },
      moneda: function (m) { var n = leerlo(); dec = m === 'USDT' ? 2 : 0; pre.textContent = m === 'USDT' ? '' : '$'; suf.textContent = m === 'USDT' ? 'USDT' : ''; inp.setAttribute('inputmode', dec ? 'decimal' : 'numeric'); inp.value = escribirNumero(n, dec); }
    };
    return c;
  }

  /** Campo de texto. o: {valor, ejemplo, nota, largo (textarea), tipo, max, alCambiar} → {nodo, input, valor(), poner()} */
  function campoTexto(etiqueta, o) {
    o = o || {};
    var inp = o.largo ? h('textarea', { rows: o.filas || 2, placeholder: o.ejemplo || '', maxlength: o.max || null, value: o.valor || '' })
      : h('input', { type: o.tipo || 'text', placeholder: o.ejemplo || '', maxlength: o.max || null, autocomplete: 'off', inputmode: o.teclado || null, value: o.valor === null || o.valor === undefined ? '' : o.valor });
    if (o.alCambiar) inp.addEventListener('input', function () { o.alCambiar(inp.value); });
    return { nodo: h('label', { class: 'campo' }, etiqueta, inp, o.nota ? h('span', { class: 'campo-nota' }, o.nota) : null), input: inp, valor: function () { return inp.value.trim(); }, poner: function (v) { inp.value = v === null || v === undefined ? '' : v; } };
  }

  /**
   * Quién recibe los equipos (nombre y cédula): sale en la firma de la remisión. Los que ya han recibido para ese cliente se escogen con un toque.
   * o: {valor, cliente (la ficha), alCambiar} → {nodo, input, valor(), poner(), cliente(ficha)}
   */
  function campoRecibe(o) {
    o = o || {};
    var antes = [], zona = h('div', { class: 'chips', role: 'group', 'aria-label': 'Ya han recibido' });
    var c = campoTexto('Quién recibe (opcional)', { max: 120, valor: o.valor, ejemplo: 'Nombre y cédula', nota: 'Sale donde se firma la remisión. Vacío: sale el nombre del cliente.', alCambiar: cambio });
    function cambio() { pintar(); if (o.alCambiar) o.alCambiar(); }
    function pintar() {
      U.vaciar(zona);
      if (!c.valor()) antes.forEach(function (t) { zona.appendChild(h('button', { type: 'button', class: 'chip', onClick: function () { c.poner(t); cambio(); if (!matchMedia('(pointer: coarse)').matches) c.input.focus(); /* en el celular abriría el teclado */ } }, t)); });
      zona.classList.toggle('oculto', !zona.firstChild);
    }
    function cliente(t) {
      var de = (t && t.recibieron) || [];
      if (antes.indexOf(c.valor()) !== -1 && de.indexOf(c.valor()) === -1) c.poner(''); // era de otro cliente
      antes = de; pintar();
    }
    cliente(o.cliente);
    return { nodo: h('div', { class: 'campo-recibe' }, c.nodo, zona), input: c.input, valor: c.valor, poner: function (v) { c.poner(v); pintar(); }, cliente: cliente };
  }

  /** Campo de fecha (hoy por defecto). o: {valor, vacia (permite dejarla vacía), futura, nota, alCambiar} */
  function campoFecha(etiqueta, o) {
    o = o || {};
    var inp = h('input', { type: 'date', value: o.valor || (o.vacia ? '' : U.hoyISO()), max: o.futura ? null : U.hoyISO() });
    if (o.alCambiar) inp.addEventListener('change', function () { o.alCambiar(inp.value); });
    return { nodo: h('label', { class: 'campo' }, etiqueta, inp, o.nota ? h('span', { class: 'campo-nota' }, o.nota) : null), input: inp, valor: function () { return inp.value; }, poner: function (v) { inp.value = v || ''; } };
  }

  /** Lista desplegable. opciones: [{id, texto}] o textos. o: {valor, vacio:'Elija…', nota, alCambiar(id)} → {nodo, input, valor(), poner(), opciones(l)} */
  function campoLista(etiqueta, opciones, o) {
    o = o || {};
    var sel = h('select');
    function llenar(l, v) {
      U.vaciar(sel);
      if (o.vacio) sel.appendChild(h('option', { value: '' }, o.vacio));
      (l || []).forEach(function (x) { var id = typeof x === 'object' ? x.id : x; sel.appendChild(h('option', { value: id }, typeof x === 'object' ? x.texto : x)); });
      if (v !== undefined && v !== null) sel.value = v;
    }
    llenar(opciones, o.valor);
    if (o.alCambiar) sel.addEventListener('change', function () { o.alCambiar(sel.value); });
    return { nodo: h('label', { class: 'campo' }, etiqueta, sel, o.nota ? h('span', { class: 'campo-nota' }, o.nota) : null), input: sel, valor: function () { return sel.value; }, poner: function (v) { sel.value = v; }, opciones: llenar };
  }

  /** Casilla. → {nodo, input, valor()} */
  function casilla(texto, marcada, alCambiar) {
    var inp = h('input', { type: 'checkbox', checked: !!marcada });
    if (alCambiar) inp.addEventListener('change', function () { alCambiar(inp.checked); });
    return { nodo: h('label', { class: 'check' }, inp, h('span', null, texto)), input: inp, valor: function () { return inp.checked; }, poner: function (v) { inp.checked = !!v; } };
  }

  /** Botones de una sola opción (como pestañitas). opciones: [{id, texto}] → {nodo, valor(), poner()} */
  function segmento(etiqueta, opciones, o) {
    o = o || {};
    var actual = o.valor !== undefined ? o.valor : opciones[0].id;
    var caja = h('div', { class: 'seg', role: 'group', 'aria-label': etiqueta });
    function pintar() {
      U.vaciar(caja);
      opciones.forEach(function (x) {
        caja.appendChild(h('button', { type: 'button', 'data-id': x.id, 'aria-pressed': x.id === actual ? 'true' : 'false', onClick: function () { if (actual === x.id) return; actual = x.id; pintar(); if (o.alCambiar) o.alCambiar(actual); } }, x.texto));
      });
    }
    pintar();
    return { nodo: o.conEtiqueta ? h('div', { class: 'campo' }, etiqueta, caja) : caja, valor: function () { return actual; }, poner: function (v) { actual = v; pintar(); } };
  }

  /**
   * Buscador con lista (clientes, proveedores, productos…): escribir filtra; tocar elige.
   * o: {items (null mientras llega la lista), texto(item), detalle(item), buscar(item) (lo que también se busca pero no se muestra), valor (id), vacio, alElegir(item|null), crear(texto) → Promise<item|null>, crearTexto(texto), max}
   * → {nodo, input, valor() id, item(), poner(id), items(lista | null, reintentar, faltan), enfocar()}
   */
  var nCombo = 0;
  function combo(etiqueta, o) {
    var items = o.items || [], falta = o.items === null, otraVez = null; // falta: la lista todavía no llega (items: null)
    var elegido = null, foco = -1, abierta = false, visibles = [];
    var id = 'combo-' + (++nCombo), max = o.max || 40;
    var texto = o.texto || function (x) { return x.nombre; };
    var inp = h('input', { type: 'text', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list', placeholder: o.vacio || 'Escriba para buscar…' });
    var lista = h('div', { class: 'combo-lista', id: id, role: 'listbox', hidden: true });
    var quitar = h('button', { type: 'button', class: 'combo-x', 'aria-label': 'Quitar ' + etiqueta.toLowerCase(), hidden: true, onClick: function () { elegir(null); inp.focus(); } }, '×');
    function cerrar() { abierta = false; lista.hidden = true; inp.setAttribute('aria-expanded', 'false'); foco = -1; }
    function elegir(x, callado) {
      elegido = x || null;
      inp.value = x ? texto(x) : '';
      inp.classList.toggle('elegido', !!x);
      quitar.hidden = !x;
      cerrar();
      if (!callado && o.alElegir) o.alElegir(elegido);
    }
    function pintar() {
      if (falta) { // sin la lista no se sabe si ya existe: no se ofrece crear, o de prisa quedaría repetido
        visibles = [];
        U.vaciar(lista).appendChild(otraVez ? h('button', { type: 'button', tabindex: '-1', class: 'combo-crear', onMousedown: function (e) { e.preventDefault(); }, onClick: function () { otraVez(); } }, 'No llegó la lista. Toque para intentar de nuevo')
          : h('div', { class: 'combo-nada' }, 'Cargando la lista…'));
        return;
      }
      var q = elegido ? '' : norm(inp.value), partes = q.split(' ').filter(Boolean), numero = /^[\d\s().-]{4,}$/.test(q) ? q.replace(/\D/g, '') : ''; // teléfono, cédula o NIT: se encuentra con o sin puntos, guiones y espacios
      visibles = items.filter(function (x) {
        var datos = [texto(x), o.detalle ? o.detalle(x) : '', o.buscar ? o.buscar(x) : ''], t = norm(datos.join(' '));
        return partes.every(function (p) { return t.indexOf(p) >= 0; }) || (numero.length >= 4 && datos.join('·').split(/[^\d\s().-]+/).some(function (n) { return n.replace(/\D/g, '').indexOf(numero) >= 0; }));
      });
      var total = visibles.length;
      visibles = visibles.slice(0, max);
      U.vaciar(lista);
      visibles.forEach(function (x, i) {
        lista.appendChild(h('button', { type: 'button', role: 'option', tabindex: '-1', class: i === foco ? 'foco' : null, 'aria-selected': i === foco ? 'true' : 'false', onMousedown: function (e) { e.preventDefault(); }, onClick: function () { elegir(x); } },
          h('span', null, texto(x)), o.detalle && o.detalle(x) ? h('small', null, o.detalle(x)) : null));
      });
      if (!visibles.length && !o.crear) lista.appendChild(h('div', { class: 'combo-nada' }, items.length ? 'Nada coincide.' : 'No hay datos.'));
      if (total > max) lista.appendChild(h('div', { class: 'combo-nada' }, 'Hay ' + (total - max) + ' más: escriba para acortar la lista.'));
      if (o.crear && !(q && items.some(function (x) { return norm(texto(x)) === q; }))) { // si ya existe con ese nombre no se ofrece crearlo otra vez
        lista.appendChild(h('button', { type: 'button', tabindex: '-1', class: 'combo-crear', onMousedown: function (e) { e.preventDefault(); }, onClick: function () {
          var t = elegido ? '' : inp.value.trim();
          cerrar();
          o.crear(t).then(function (nuevo) {
            if (!nuevo) return;
            var ya = items.filter(function (x) { return x.id === nuevo.id; })[0]; // al crear puede haber escogido uno que ya estaba: se deja el de la lista, que trae lo que debe
            if (!ya) items = items.concat([nuevo]);
            elegir(ya || nuevo);
          });
        } }, '＋ ' + (o.crearTexto ? o.crearTexto(elegido ? '' : inp.value.trim()) : 'Crear nuevo')));
      }
    }
    function abrir() { abierta = true; pintar(); lista.hidden = false; inp.setAttribute('aria-expanded', 'true'); }
    inp.addEventListener('focus', function () { if (elegido) inp.select(); abrir(); });
    inp.addEventListener('click', function () { if (!abierta) abrir(); });
    inp.addEventListener('input', function () { if (elegido) { var v = inp.value; elegido = null; quitar.hidden = true; inp.classList.remove('elegido'); if (o.alElegir) o.alElegir(null); inp.value = v; } foco = -1; abrir(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!abierta) abrir(); foco = Math.max(0, Math.min(visibles.length - 1, foco + (e.key === 'ArrowDown' ? 1 : -1))); pintar(); var f = lista.querySelector('.foco'); if (f) f.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { e.preventDefault(); if (abierta && visibles[foco >= 0 ? foco : 0] && (foco >= 0 || inp.value.trim())) elegir(visibles[foco >= 0 ? foco : 0]); }
      else if (e.key === 'Escape' && abierta) { e.stopPropagation(); cerrar(); }
    });
    inp.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== inp) { cerrar(); if (!elegido) inp.value = inp.value.trim(); } }, 150); });
    var nodo = h('div', { class: 'campo combo' }, h('label', { for: id + '-i' }, etiqueta), h('div', { class: 'combo-caja' }, inp, quitar), lista);
    inp.id = id + '-i';
    if (o.valor) { var ini = items.filter(function (x) { return x.id === o.valor; })[0]; if (ini) elegir(ini, true); }
    return {
      nodo: nodo, input: inp, valor: function () { return elegido ? elegido.id : ''; }, item: function () { return elegido; },
      poner: function (idNuevo) { elegir(items.filter(function (x) { return x.id === idNuevo; })[0] || null, true); },
      /** La lista. null: todavía no llega; con reintentar(), no llegó y se ofrece pedirla otra vez. faltan: solo trae el que ya se sabe, y los demás vienen en camino. */
      items: function (l, reintentar, faltan) {
        var en = visibles[foco];
        items = l || []; falta = !l || !!faltan; otraVez = reintentar || null;
        if (!abierta) return;
        pintar();
        if (en) { foco = visibles.map(function (x) { return x.id; }).indexOf(en.id); pintar(); } // el que tenía señalado con las flechas, aunque ahora vaya en otro puesto
      },
      enfocar: function () { inp.focus(); }
    };
  }

  /**
   * Buscador de clientes o proveedores ya cargado, con "Crear". o: {tipo:'cliente', etiqueta, valor, nombre (el del que ya tiene, para mostrarlo mientras llega
   * la lista o si ya no está activo), alElegir(tercero|null), crear:true}
   * Devuelve el combo de inmediato y lo llena al llegar la lista; `listo` es la promesa. Si no se toca, valor() sigue siendo el que tenía aunque la lista no
   * haya llegado o ya no esté en ella: guardar otra cosa no lo puede borrar. elegido(): lo mismo, para guardar; corta si escribió un nombre y no lo eligió.
   */
  function campoTercero(ctx, o) {
    o = o || {};
    var tipo = o.tipo || 'cliente', nom = tipo === 'proveedor' ? 'proveedor' : tipo === 'cliente' ? 'cliente' : 'tercero', buscar = 'Buscar ' + nom + '…', tocado = false, ya = false; // ya: la lista llegó. Al ponerse al día sigue la que había hasta que llegue la otra
    var crear = o.crear === false || !window.Clientes ? null : function (texto) { return Clientes.editar(ctx, null, { tipo: tipo, nombre: texto }); };
    var c = combo(o.etiqueta || (tipo === 'proveedor' ? 'Proveedor' : 'Cliente'), {
      items: null, vacio: o.valor ? o.nombre || 'Cargando…' : buscar, alElegir: function (t) { tocado = true; c.input.placeholder = buscar; if (o.alElegir) o.alElegir(t); },
      detalle: function (t) { return [t.ciudad, telTxt(t.telefono_whatsapp), t.documento].filter(Boolean).join(' · '); }, buscar: function (t) { return t.telefono_whatsapp; },
      crear: crear, crearTexto: function (t) { return t ? 'Crear ' + nom + ' "' + t.toUpperCase() + '"' : 'Crear ' + nom + ' nuevo'; }
    }), valor = c.valor, poner = c.poner;
    c.valor = function () { return valor() || (tocado || c.input.value.trim() ? '' : o.valor || ''); };
    c.elegido = function () {
      var t = c.input.value.trim();
      falta(!valor() && t, 'Elija a "' + t + '" en la lista' + (crear ? ' o, si no aparece, toque "Crear".' : '.'));
      return c.valor();
    };
    c.poner = function (id) { tocado = true; poner(id); };
    function traer() {
      if (!ya) c.items(null);
      return terceros(tipo).then(function (l) {
        ya = true; c.items(l);
        if (o.valor && !tocado && !c.input.value) { // si mientras llegaba la lista ya se escribió otro nombre, se respeta
          poner(o.valor);
          if (!c.item() && !o.nombre) c.input.placeholder = buscar;
          if (o.alElegir && c.item()) o.alElegir(c.item());
        }
        return l;
      }, function (e) {
        if (!ya) c.items(null, function () { traer().then(null, function () { /* se vuelve a ofrecer */ }); });
        if (o.valor && !o.nombre && !tocado) c.input.placeholder = 'No llegó la lista: toque aquí';
        throw e;
      });
    }
    c.listo = traer(); c.traer = traer; // traer(): la pide otra vez, si no llegó
    c.listo.then(null, function () { /* el mismo campo ofrece volver a pedirla */ });
    return c;
  }

  /** Llena un campo de lista con algo que se pide al servidor. Si no llega, el mismo campo lo dice y ofrece pedirlo otra vez. → promesa que se cumple cuando por fin llega. */
  function llenar(c, que, pedir, poner) {
    return new Promise(function (listo) {
      var falto = h('span', { class: 'campo-nota', role: 'alert' }, 'No llegó la lista de ' + que + '. ', h('button', { type: 'button', class: 'btn', onClick: function () { falto.remove(); traer(); } }, 'Intentar de nuevo'));
      function traer() { pedir().then(function (l) { poner(l); listo(l); }, function () { c.nodo.appendChild(falto); }); }
      traer();
    });
  }
  /** Medio de pago. o: {etiqueta, valor, moneda ('COP'|'USDT' filtra), vacio, alCambiar(medio|null)} → {nodo, input, valor() medio_id, item(), listo (cuando llega la lista)} */
  function campoMedio(o) {
    o = o || {};
    var lista = [];
    var c = campoLista(o.etiqueta || 'Medio de pago', [], { vacio: o.vacio === undefined ? 'Elija…' : o.vacio, nota: o.nota, alCambiar: function () { if (o.alCambiar) o.alCambiar(c.item()); } });
    c.item = function () { return lista.filter(function (m) { return m.medio_id === c.valor(); })[0] || null; };
    c.listo = llenar(c, 'medios de pago', medios, function (l) {
      lista = l.filter(function (m) { return !o.moneda || m.moneda === o.moneda; });
      c.opciones(lista.map(function (m) { return { id: m.medio_id, texto: m.nombre + (m.moneda === 'USDT' && !/USDT/i.test(m.nombre) ? ' (USDT)' : '') }; }), o.valor);
      if (o.valor && o.alCambiar) o.alCambiar(c.item());
    });
    return c;
  }

  /**
   * Varios pagos (Bancolombia + efectivo + USDT…) para una venta. o: {total() pesos, alCambiar()}
   * → {nodo, valor() [{medio_id, monto, tasa?}] o null si algo está incompleto, sumaCop(), llenar(cop) (pone el total en el primer pago), refrescar(),
   *    escrito() [{medio_id, monto, tasa}] aunque esté a medias (para un borrador), poner(escrito) lo deja como estaba}
   */
  function campoPagos(o) {
    var filas = [], caja = h('div', { class: 'pila' }), resumen = h('p', { class: 'nota pagos-resumen', role: 'status' });
    var tasaHoy = 0;
    tasa().then(function (t) { tasaHoy = t.valor; filas.forEach(function (f) { if (!f.tasa.valor()) f.tasa.poner(tasaHoy); if (f.eraUsdt && f.auto && !f.monto.valor()) f.monto.poner(Math.round(f.auto / f.tasa.valor() * 100) / 100); }); refrescar(); }, function () { /* se escribe a mano */ });
    function cop(f) { var m = f.medio.item(), v = f.monto.valor() || 0; return m && m.moneda === 'USDT' ? Math.round(v * (f.tasa.valor() || 0)) : v; }
    function suma() { return filas.reduce(function (s, f) { return s + cop(f); }, 0); }
    function refrescar(sinAviso) {
      var total = o.total ? o.total() : 0, falta = total - suma();
      var conUsdt = filas.some(function (f) { var m = f.medio.item(); return !!m && m.moneda === 'USDT'; }); // al pasar USDT a pesos no siempre da exacto: hasta $1.000 se cuadra
      filas.forEach(function (f) { var m = f.medio.item(), u = !!m && m.moneda === 'USDT'; f.tasa.nodo.classList.toggle('oculto', !u); f.monto.nota(u && f.monto.valor() ? '= ' + U.cop(cop(f)) : ''); f.quitar.hidden = filas.length < 2 && !o.opcional; });
      var sinMedio = filas.some(function (f) { return f.monto.valor() && !f.medio.valor(); });
      resumen.textContent = !filas.length ? '' : Math.abs(falta) < (conUsdt ? 1000 : 1) && suma() ? (sinMedio ? 'Falta elegir el medio de pago.' : 'Pago completo.') : falta > 0 ? 'Falta ' + U.cop(falta) + (o.credito && o.credito() ? ' (queda a crédito).' : '.') : 'Sobra ' + U.cop(-falta) + '.';
      if (!sinAviso && o.alCambiar) o.alCambiar();
    }
    function agregar(valorCop, puesto) {
      var f = { auto: valorCop || 0 }; // pesos que hay que cubrir (los puso la app, o estaban antes de elegir una cuenta en USDT): si cambia la tasa, los USDT se vuelven a calcular
      f.medio = campoMedio({ etiqueta: 'Medio de pago', valor: puesto ? puesto.medio_id : null, alCambiar: function (m) {
        var u = !!m && m.moneda === 'USDT';
        if (u !== f.eraUsdt) {
          var v = f.monto.valor(), t = f.tasa.valor() || tasaHoy;
          f.monto.moneda(u ? 'USDT' : 'COP');
          if (u && v) f.auto = v;
          if (!u && f.auto) f.monto.poner(f.auto); // los pesos que había, no los que dan los USDT redondeados: si se escogió USDT por error, no quedan faltando unos pesos
          else if (v && t) f.monto.poner(u ? Math.round(v / t * 100) / 100 : Math.round(v * t));
          else if (u && v) f.monto.poner(null); // la tasa del día no ha llegado: se pasan a USDT cuando llegue, no quedan como la misma cifra
          f.eraUsdt = u;
        }
        refrescar();
      } });
      f.monto = campoDinero('Valor', { moneda: 'COP', valor: valorCop || null, alCambiar: function () { f.auto = 0; refrescar(); } });
      f.tasa = campoDinero('Tasa del día', { decimales: 2, valor: (puesto && puesto.tasa) || tasaHoy || null, alCambiar: function (t) { if (f.auto && t) f.monto.poner(Math.round(f.auto / t * 100) / 100); refrescar(); } });
      f.eraUsdt = false;
      f.quitar = h('button', { type: 'button', class: 'btn btn-peq btn-peligro', 'aria-label': 'Quitar este pago', onClick: function () { filas.splice(filas.indexOf(f), 1); caja.removeChild(f.nodo); refrescar(); } }, 'Quitar');
      f.nodo = h('div', { class: 'pago-fila' }, h('div', { class: 'campos' }, f.medio.nodo, f.monto.nodo, f.tasa.nodo), f.quitar);
      filas.push(f); caja.appendChild(f.nodo);
      f.medio.listo.then(function () { if (puesto && puesto.monto) f.monto.poner(puesto.monto); refrescar(!puesto); });
      refrescar();
      return f;
    }
    var mas = h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { var falta = (o.total ? o.total() : 0) - suma(); agregar(falta > 0 && filas.length ? falta : null); } }, '＋ Agregar otro medio de pago');
    if (!o.opcional) agregar();
    return {
      nodo: h('div', { class: 'pila pagos' }, caja, h('div', null, mas), resumen),
      valor: function () {
        var out = [], mal = false;
        filas.forEach(function (f) {
          var m = f.medio.item(), v = f.monto.valor();
          if (!m && !v) return;
          if (!m || !v || (m.moneda === 'USDT' && !f.tasa.valor())) { mal = true; return; }
          var p = { medio_id: m.medio_id, monto: v }; if (m.moneda === 'USDT') p.tasa = f.tasa.valor();
          out.push(p);
        });
        return mal ? null : out;
      },
      sumaCop: suma, refrescar: function () { refrescar(true); },
      llenar: function (n) { if (!filas.length) agregar(n); else { filas[0].auto = n || 0; filas[0].monto.poner(filas[0].eraUsdt ? Math.round(n / (filas[0].tasa.valor() || tasaHoy || 1) * 100) / 100 : n); refrescar(); } },
      vaciar: function () { filas.splice(0).forEach(function (f) { caja.removeChild(f.nodo); }); if (!o.opcional) agregar(); else refrescar(); },
      escrito: function () { return filas.map(function (f) { return { medio_id: f.medio.valor(), monto: f.monto.valor(), tasa: f.eraUsdt ? f.tasa.valor() : null }; }).filter(function (p) { return p.medio_id || p.monto; }); },
      poner: function (l) { filas.splice(0).forEach(function (f) { caja.removeChild(f.nodo); }); l.forEach(function (p) { agregar(null, p); }); if (!l.length && !o.opcional) agregar(); }
    };
  }

  /**
   * Margen en % sobre el costo o en pesos por equipo. o: {tipo, valor, nota, alCambiar({tipo, valor}|null)}
   * → {nodo, valor() {tipo:'pct'|'cop', valor} o null si está vacío, poner(tipo, valor)}
   */
  function campoMargen(etiqueta, o) {
    o = o || {};
    var tipo = o.tipo === 'cop' ? 'cop' : 'pct';
    var num = campoDinero('', { decimales: tipo === 'pct' ? 2 : 0, prefijo: tipo === 'pct' ? '' : '$', sufijo: tipo === 'pct' ? '%' : '', valor: o.valor, etiquetaAria: etiqueta, negativo: true, alCambiar: avisar });
    var caja = h('span', { class: 'margen-num' }, num.nodo);
    // Al pasar de % a $ (o al revés) lo que sigue es escribir el valor: el cursor queda ahí.
    var seg = segmento('Tipo de margen', [{ id: 'pct', texto: '%' }, { id: 'cop', texto: '$' }], { valor: tipo, alCambiar: function (t) { cambiarTipo(t, null); num.input.focus(); avisar(); } });
    function cambiarTipo(t, v) {
      tipo = t;
      num = campoDinero('', { decimales: t === 'pct' ? 2 : 0, prefijo: t === 'pct' ? '' : '$', sufijo: t === 'pct' ? '%' : '', valor: v, etiquetaAria: etiqueta, negativo: true, alCambiar: avisar });
      U.vaciar(caja).appendChild(num.nodo);
    }
    function dato() { var v = num.valor(); return v === null ? null : { tipo: tipo, valor: v }; }
    function avisar() { if (o.alCambiar) o.alCambiar(dato()); }
    return {
      nodo: h('div', { class: 'campo margen' }, etiqueta, h('div', { class: 'margen-caja' }, seg.nodo, caja), o.nota ? h('span', { class: 'campo-nota' }, o.nota) : null),
      valor: dato, poner: function (t, v) { seg.poner(t === 'cop' ? 'cop' : 'pct'); cambiarTipo(t === 'cop' ? 'cop' : 'pct', v); }
    };
  }

  // ---------- periodo: semana, mes, año o fechas ----------
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function iso(d) { return d.toISOString().slice(0, 10); }
  function deISO(s) { var p = String(s).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function masDias(s, n) { var d = deISO(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  /** Rango que contiene `fecha`: semana (lunes a domingo), mes o año. */
  function rango(tipo, fecha) {
    var d = deISO(fecha), y = d.getUTCFullYear(), m = d.getUTCMonth();
    if (tipo === 'semana') { var l = masDias(fecha, -((d.getUTCDay() + 6) % 7)); return { tipo: tipo, desde: l, hasta: masDias(l, 6) }; }
    if (tipo === 'anio') return { tipo: tipo, desde: y + '-01-01', hasta: y + '-12-31' };
    return { tipo: 'mes', desde: iso(new Date(Date.UTC(y, m, 1))), hasta: iso(new Date(Date.UTC(y, m + 1, 0))) };
  }
  /** Qué periodo cubren exactamente esas fechas: 'semana', 'mes', 'anio' o, si no es uno completo, 'periodo'. */
  function tipoRango(desde, hasta) {
    return ['anio', 'mes', 'semana'].filter(function (t) { var x = rango(t, desde); return x.desde === desde && x.hasta === hasta; })[0] || 'periodo';
  }
  /** ¿Es una fecha que existe y tiene sentido aquí? */
  function posible(f) { return /^\d{4}-\d{2}-\d{2}$/.test(f) && f >= '2020-01-01' && f <= '2100-12-31' && iso(deISO(f)) === f; }
  /**
   * Fechas que trae la dirección (?desde=2026-12-01&hasta=2026-12-31). Con esto, al tocar una cifra del resumen, la pantalla que se abre
   * (facturas, abonos, gastos, bancos) muestra esas mismas fechas y no el mes en curso.
   */
  function rangoDeRuta() {
    var q = {};
    (location.hash.split('?')[1] || '').split('&').forEach(function (x) { var i = x.indexOf('='); if (i > 0) q[x.slice(0, i)] = x.slice(i + 1); });
    return posible(q.desde) && posible(q.hasta) && q.desde <= q.hasta ? { tipo: tipoRango(q.desde, q.hasta), desde: q.desde, hasta: q.hasta } : null;
  }
  function rangoTxt(r) {
    var a = deISO(r.desde), b = deISO(r.hasta);
    if (r.tipo === 'mes') return MESES[a.getUTCMonth()] + ' de ' + a.getUTCFullYear();
    if (r.tipo === 'anio') return 'año ' + a.getUTCFullYear();
    var corto = function (x) { return x.getUTCDate() + ' ' + MESES[x.getUTCMonth()].slice(0, 3) + (a.getUTCFullYear() !== b.getUTCFullYear() || x === b ? ' ' + x.getUTCFullYear() : ''); };
    if (r.desde === r.hasta) return 'el ' + corto(b);
    return (r.tipo === 'semana' ? 'semana del ' : 'del ') + corto(a) + ' al ' + corto(b);
  }
  /** o: {tipo:'semana'|'mes'|'anio'|'periodo', desde, hasta, alCambiar({tipo, desde, hasta, texto})} → {nodo, valor()}. Sin desde ni hasta, empieza en las fechas de la dirección o en el periodo en curso. */
  function periodo(o) {
    o = o || {};
    var r = o.desde && o.hasta ? { tipo: o.tipo || 'periodo', desde: o.desde, hasta: o.hasta } : rangoDeRuta() || rango(o.tipo === 'periodo' ? 'mes' : (o.tipo || 'mes'), U.hoyISO());
    var txt = h('b', { class: 'periodo-txt', 'aria-live': 'polite' });
    function mover(n) { r = rango(r.tipo, n < 0 ? masDias(r.desde, -1) : masDias(r.hasta, 1)); listo(); }
    var ant = h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Anterior', 'data-seguido': '1', onClick: function () { mover(-1); } }, '‹');
    var sig = h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Siguiente', 'data-seguido': '1', onClick: function () { mover(1); } }, '›');
    var d1 = campoFecha('Desde', { valor: r.desde, alCambiar: aMano }), d2 = campoFecha('Hasta', { valor: r.hasta, futura: true, alCambiar: aMano });
    var fechas = h('div', { class: 'campos' }, d1.nodo, d2.nodo);
    var seg = segmento('Periodo', [{ id: 'semana', texto: 'Semana' }, { id: 'mes', texto: 'Mes' }, { id: 'anio', texto: 'Año' }, { id: 'periodo', texto: 'Fechas' }], { valor: r.tipo, alCambiar: function (t) { r = t === 'periodo' ? { tipo: t, desde: r.desde, hasta: r.hasta } : rango(t, r.tipo === 'periodo' || r.desde > U.hoyISO() || (r.desde <= U.hoyISO() && r.hasta >= U.hoyISO()) ? U.hoyISO() : r.desde); listo(); } });
    // Al escribir una fecha con el teclado, el navegador avisa en cada dígito (mes 1, año 0002, 0020…): se espera a que termine y no se
    // tocan los campos mientras tanto. Si quedaron al revés, al salir del campo la otra fecha lo sigue.
    var espera = null, tecleando = false;
    function tomar(a, b) { if (!posible(a) || !posible(b) || a > b || (a === r.desde && b === r.hasta)) return; r = { tipo: 'periodo', desde: a, hasta: b }; seg.poner('periodo'); listo(); }
    function leerFechas() { tomar(d1.valor(), d2.valor()); }
    function aMano() { clearTimeout(espera); if (tecleando) espera = setTimeout(leerFechas, 700); else leerFechas(); }
    [d1, d2].forEach(function (d) {
      d.input.addEventListener('keydown', function () { tecleando = true; });
      d.input.addEventListener('blur', function () {
        var a = d1.valor(), b = d2.valor();
        clearTimeout(espera); tecleando = false;
        if (posible(a) && posible(b) && a > b) { if (d === d1) b = a; else a = b; }
        tomar(a, b); pintar();
      });
    });
    function pintar() { r.texto = rangoTxt(r); txt.textContent = r.texto.charAt(0).toUpperCase() + r.texto.slice(1); var f = r.tipo === 'periodo'; fechas.classList.toggle('oculto', !f); ant.hidden = sig.hidden = f; d1.poner(r.desde); d2.poner(r.hasta); }
    function listo() { pintar(); if (o.alCambiar) o.alCambiar(r); }
    pintar();
    return { nodo: h('div', { class: 'periodo' }, seg.nodo, h('div', { class: 'periodo-mover' }, ant, txt, sig), fechas), valor: function () { return r; } };
  }

  // ---------- elegir equipos ----------
  /** IMEI o serial limpio: U.limpiarCodigo también quita la S que trae adelante el código de barras del serial en las cajas de Apple. */
  var codigo = U.limpiarCodigo;
  /** ¿Trae esa S? Entonces lo leyó un lector o la cámara: es el código de un solo equipo y no algo escrito a mano. */
  function leido(t) { return !/\s/.test(t) && codigo(t) !== String(t).toUpperCase().replace(/[^0-9A-Z]/g, ''); }
  /** ¿Ese código leído o escrito (IMEI 1, IMEI 2 o serial) es de este equipo? */
  function esSuyo(e, c) { c = codigo(c); return !!c && [e.imei, e.imei2, e.serie].some(function (x) { return !!x && codigo(x) === c; }); }
  /** Los códigos de lo que se pegó: una lista de IMEI o seriales, o los IMEI que traiga lo copiado de una hoja o de un chat (con el modelo al lado). null si no hay. */
  function codigosPegados(t) {
    t = String(t || '').replace(/\b(\d{2})[ \u00a0-](\d{6})[ \u00a0-](\d{6})[ \u00a0-](\d)\b/g, '$1$2$3$4'); // como lo escribe el iPhone en Ajustes: 35 912345 678901 2
    var l = t.split(/[\s,;]+/).filter(Boolean), imeis = t.split(/\D+/).filter(function (x) { return x.length === 15; });
    if (l.length > 1 && l.every(function (x) { return /\d/.test(x) && codigo(x).length >= 8; })) return l;
    return imeis.length ? imeis : null;
  }
  /** Algo que no llegó: por qué, y el botón para pedirlo otra vez en el mismo sitio. */
  function noLlego(zona, e, otraVez) {
    U.vaciar(zona).appendChild(h('div', { class: 'pila' }, U.aviso('error', (e && e.message) || 'Ocurrió un error.'), h('div', null, h('button', { type: 'button', class: 'btn', onClick: function () {
      U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…')); otraVez();
    } }, 'Intentar de nuevo'))));
  }
  /**
   * Cámara para escanear varios equipos seguidos: queda abierta hasta tocar "Listo".
   * o: {titulo, equipo(codigo) → el equipo de ese código, si se conoce, alLeer(codigo) → {tipo:'ok'|'adv'|'error', texto, van: cuántos hay ya en la lista} o null si ya no hace falta la cámara,
   *     escribir() si no hay cámara}
   */
  function escanear(o) {
    var ctrl = null, cerrada = false, vistos = {}, caja = { t: 0, e: {} }, SIGUE = 4000;
    var m = U.modal(o.titulo || 'Escanear equipos', { propia: true, alCerrar: function () { cerrada = true; if (ctrl) ctrl.detener(); } });
    var video = h('div', { class: 'camara', style: 'height:260px' }, h('span', { class: 'txt' }, 'Abriendo la cámara…')), dice = h('div', { class: 'mensajes' });
    var nota = h('p', { class: 'nota' }, 'Apunte al código de barras del IMEI en la caja o en la etiqueta. Puede escanear varios, uno tras otro.');
    var listo = h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { m.cerrar(); } }, 'Listo');
    [video, dice, nota].forEach(function (n) { m.cuerpo.appendChild(n); });
    m.pie.appendChild(listo);
    Scanner.iniciar(video, function (c) {
      if (cerrada || /^1P/.test(c)) return; // "1P…" es el modelo, que las cajas de Apple también traen en barras
      var e = o.equipo(c), k = e ? e.id : c, t = Date.now(), sigue = t - (vistos[k] || 0) < SIGUE;
      // Otro código de la caja que se acaba de leer (IMEI 2, serial, modelo): no es que falte en el inventario
      if (!e && !sigue && t - caja.t < SIGUE && !(caja.e.imei2 && /^\d{15}$/.test(c))) return;
      vistos[k] = t; if (e) caja = { t: t, e: e };
      if (sigue) return; // todavía está delante de la cámara
      var r = o.alLeer(c);
      if (!r) { m.cerrar(); return; }
      U.vaciar(dice).appendChild(U.aviso(r.tipo, r.texto));
      if (r.van) nota.textContent = (r.van === 1 ? 'Va 1 equipo' : 'Van ' + r.van + ' equipos') + '. Escanee el siguiente o toque Listo.';
    }).then(function (c) { ctrl = c; if (cerrada) c.detener(); }, function (er) {
      U.vaciar(video).appendChild(h('span', { class: 'txt' }, 'Cámara no disponible'));
      U.vaciar(dice).appendChild(U.aviso('error', er.message)); nota.textContent = '';
      listo.textContent = 'Escribir el IMEI'; listo.addEventListener('click', o.escribir);
    });
  }

  /**
   * Buscador de equipos con el inventario a la vista: escanear, escribir IMEI o filtrar por modelo/color/bodega y tocar para agregar.
   * o: {equipos:[…] (inventario ya cargado), elegido(eq) → bool, alAgregar(eq), alQuitar(eq), detalle(eq) texto extra, filtro(eq) → bool, porTanda:12,
   *     alDia() → promesa: trae la lista de ahora. Se llama al abrir la cámara sobre la de antes, porque con una ventana encima la pantalla no se pone al día sola}
   * → {nodo, refrescar(), enfocar(), equipos(lista)}
   */
  function selectorEquipos(o) {
    var lista = o.equipos || [], ver = o.porTanda || 12, deAhora = false;
    var msg = h('div', { class: 'mensajes', 'aria-live': 'polite' }), res = h('div', { class: 'selec-lista' });
    /** Con la lista de antes no se puede asegurar que no esté. */
    function noEsta(t) { return t + (U.deAntes() && !deAhora ? P.DE_ANTES : ''); }
    var inp = h('input', { type: 'text', class: 'imei-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: matchMedia('(max-width: 640px)').matches ? 'IMEI, modelo o color' : 'Escanee, escriba o pegue IMEI, modelo, color o bodega', 'aria-label': 'Buscar equipo' });
    function vivos() { return o.filtro ? lista.filter(o.filtro) : lista; }
    function exacto(c, donde) { return (donde || vivos()).filter(function (e) { return esSuyo(e, c); })[0]; }
    function agregarCodigo(c) {
      c = codigo(c);
      if (!c) return false;
      var e = exacto(c);
      if (!e) {
        var fuera = exacto(c, lista);
        if (/^\d{12,}$/.test(c) || fuera) { U.pitido(true); U.vaciar(msg).appendChild(U.aviso('error', noEsta(fuera ? 'El equipo ' + c + ' (' + fuera.producto + ') está ' + U.estadoTxt(fuera.estado).toLowerCase() + ' en ' + (fuera.bodega || 'sin bodega') + '.' : 'El IMEI ' + c + ' no está en el inventario.'))); }
        return false;
      }
      U.vaciar(msg);
      if (o.elegido(e)) { U.pitido(true); msg.appendChild(U.aviso('adv', e.producto + ' (' + e.imei + ') ya está en la lista.')); return true; }
      o.alAgregar(e); inp.value = ''; ver = o.porTanda || 12; pintar();
      var puesto = o.elegido(e); // si no quedó, la pantalla pedía uno solo y ya siguió, o no recibe más y dice por qué
      U.pitido(!puesto && msg.isConnected);
      if (puesto) msg.appendChild(U.aviso('ok', 'Agregado: ' + e.producto + ' · ' + e.imei));
      return true;
    }
    function agregarVarios(l) {
      var bien = 0, ya = 0, no = [], tope = false, vistos = {};
      l.map(codigo).forEach(function (c, i, todos) {
        if (tope || todos.indexOf(c) !== i) return;
        var e = exacto(c), fuera = e ? null : exacto(c, lista);
        if (!e) { no.push(c + (fuera ? ' (' + U.estadoTxt(fuera.estado).toLowerCase() + ')' : '')); return; }
        if (vistos[e.id]) return; // el IMEI 2 o el serial del que ya se contó
        vistos[e.id] = true;
        if (o.elegido(e)) { ya++; return; }
        o.alAgregar(e);
        if (o.elegido(e)) bien++; else tope = true; // la pantalla pedía uno solo, o no recibe más y dice por qué
      });
      inp.value = ''; ver = o.porTanda || 12; pintar();
      U.vaciar(msg);
      if (tope && !bien && !no.length) return;
      U.pitido(!!no.length);
      msg.appendChild(U.aviso(no.length ? 'adv' : 'ok', [bien === 1 ? 'Se agregó 1 equipo.' : bien ? 'Se agregaron ' + bien + ' equipos.' : 'No se agregó ninguno.', ya ? (ya === 1 ? '1 ya estaba' : ya + ' ya estaban') + ' en la lista.' : '',
        no.length ? noEsta('No ' + (no.length === 1 ? 'está' : 'están') + ' para escoger: ' + no.join(', ') + '.') : ''].filter(Boolean).join(' ')));
    }
    /** Lo mismo desde la cámara, que queda abierta: el aviso también se ve ahí. */
    function leido(c) {
      var e = exacto(c), estaba = !!e && o.elegido(e);
      U.vaciar(msg);
      if (!agregarCodigo(c) && !msg.firstChild) { U.pitido(true); msg.appendChild(U.aviso('error', noEsta('El código ' + codigo(c) + ' no está en el inventario.'))); }
      if (e && !o.elegido(e)) return null;
      return { tipo: e ? (estaba ? 'adv' : 'ok') : 'error', texto: msg.textContent, van: lista.filter(o.elegido).length };
    }
    function pintar() {
      var partes = norm(inp.value).split(' ').filter(Boolean);
      var hay = vivos().filter(function (e) { var t = norm([e.producto, e.color, e.bodega, e.procedencia, U.estadoTxt(e.estado)].join(' ')), n = [e.imei, e.imei2, e.serie].join(' ').toLowerCase(); return partes.every(function (p) { return t.indexOf(p) >= 0 || ((!/^\d+$/.test(p) || p.length >= 4) && n.indexOf(p) >= 0); }); });
      U.vaciar(res);
      if (!hay.length) { res.appendChild(h('div', { class: 'vacio' }, lista.length ? 'Ningún equipo coincide.' : 'No hay equipos disponibles.')); return; }
      hay.slice(0, ver).forEach(function (e) {
        var si = o.elegido(e);
        res.appendChild(h('button', { type: 'button', class: 'selec-eq' + (si ? ' marcada' : ''), 'aria-pressed': si ? 'true' : 'false', 'data-eq': e.id, onClick: function () { if (o.elegido(e)) { if (o.alQuitar) o.alQuitar(e); } else o.alAgregar(e); pintar(); } },
          h('span', { class: 'selec-marca', 'aria-hidden': 'true' }, si ? '✓' : '＋'),
          h('span', { class: 'selec-txt' }, h('b', null, e.producto + (e.color && norm(e.producto).indexOf(norm(e.color)) < 0 ? ' · ' + P.colorNorm(e.color) : '')), h('small', null, [e.imei, e.bodega, e.procedencia === 'nuevo' ? '' : U.procTxt(e.procedencia) + (e.bateria_pct ? ' ' + e.bateria_pct + ' %' : ''), e.estado === 'disponible' ? '' : U.estadoTxt(e.estado), o.detalle ? o.detalle(e) : ''].filter(Boolean).join(' · ')))));
      });
      if (hay.length > ver) res.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { ver += 30; pintar(); } }, 'Ver más (' + (hay.length - ver) + ')')));
    }
    var espera = null;
    inp.addEventListener('input', function () {
      clearTimeout(espera);
      espera = setTimeout(function () {
        var l = codigosPegados(inp.value);
        if (l && l.length > 1 && l.every(function (x) { return /^\d{15}$/.test(x); })) { agregarVarios(l); return; } // el teclado del celular pega sin avisar
        ver = o.porTanda || 12; pintar();
      }, 120);
    });
    inp.addEventListener('paste', function (e) {
      var l = codigosPegados(e.clipboardData && e.clipboardData.getData('text'));
      if (l && (l.length > 1 ? (agregarVarios(l), true) : agregarCodigo(l[0]))) e.preventDefault();
    });
    inp.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault(); clearTimeout(espera);
      var l = codigosPegados(inp.value);
      if (l && l.length > 1) { agregarVarios(l); return; }
      if (agregarCodigo(l ? l[0] : inp.value)) return;
      pintar();
      if (!res.querySelector('[data-eq]')) inp.select(); // el siguiente que lea el lector lo reemplaza: si no, queda pegado y tampoco se encuentra
    });
    var cam = h('button', { type: 'button', class: 'btn', 'aria-label': 'Escanear con la cámara', onClick: function () {
      U.vaciar(msg);
      if (o.alDia && U.deAntes()) o.alDia().then(function () { deAhora = true; }, function () { /* sigue siendo la de antes */ });
      escanear({ equipo: function (c) { return exacto(c, lista); }, alLeer: leido, escribir: function () { inp.focus(); } });
    } }, 'Cámara');
    pintar();
    return { nodo: h('div', { class: 'pila selector' }, h('div', { class: 'con-boton' }, h('label', { class: 'campo' }, 'Agregar equipos', inp), cam), msg, res), refrescar: pintar, enfocar: function () { inp.focus(); }, equipos: function (l) { lista = l || []; if (msg.textContent.indexOf(P.DE_ANTES) >= 0) U.vaciar(msg); pintar(); } };
  }

  // ---------- guardar ----------
  var enCurso = 0; // cuántos guardados esperan respuesta
  API.alEscribir(function (accion) { if (accion === 'cambioDePersona') enCurso = 0; }); // los de quien salió ya no son de quien entra
  function persona() { var s = API.sesion(); return s ? s.email + ' ' + s.rol : ''; }
  /** Lo que pasó con un guardado se le muestra solo a quien lo hizo: trae su ventana, que puede tener costos o saldos. Si la sesión venció (o salió) mientras tanto, apenas vuelva a entrar; si entra otra persona, nunca. */
  function decirle(quien, fn) {
    if (persona() === quien) return fn();
    if (!persona()) window.addEventListener('jota:entro', function () { if (persona() === quien) fn(); }, { once: true });
    return null;
  }
  /**
   * Botón que guarda sin duplicar, muestra "Guardando…", los errores y las confirmaciones que pida el servidor.
   * o: {accion (o función que la dice según los datos), datos() → objeto, o null si falta algo (y ya se avisó), alGuardar(data, repetida), msg (nodo donde van los mensajes), clase, antes(datos) → Promise<bool>,
   *     alFallar(error) (ya se mostró el mensaje), corrigeSolo (tras un corte de red la pantalla vuelve a guardar lo que cambió; si no, se avisa que quedó lo de antes. Puede ser una función de lo guardado),
   *     quieto() → [nodos] que no se pueden tocar mientras guarda. Si no se dice, nada de la ventana o de la pantalla: lo que se cambiara ahí ya no va, y al terminar se borraba sin avisar}
   * repetida: ya había quedado en un intento anterior del que se le mostró un error. Si cierra la ventana o cambia de pantalla mientras guarda, el resultado se le dice donde esté.
   */
  function botonGuardar(texto, o) {
    var op = API.nuevaOp(), perdido = null, rechazado = false, msg = o.msg || h('div', { class: 'mensajes' }), demora = null, nota = null, donde = '', aparte = null, quietos = [], suya = document.querySelector('main'); // suya: la pantalla donde se armó
    var b = h('button', { type: 'button', class: 'btn ' + (o.clase || 'btn-pri') }, texto);
    /** Todo lo que hay en `n`, menos este botón y sus mensajes. */
    function alrededor(n) { return Array.prototype.reduce.call(n.children, function (l, x) { return x === b || x === msg ? l : l.concat(x.contains(b) || x.contains(msg) ? alrededor(x) : x); }, []); }
    function congelar(si) {
      if (si) {
        var d = b.closest('dialog'), p = b.closest('main'), n = d ? d.querySelector('.dlg-cuerpo') : p && p.lastElementChild;
        quietos = o.quieto ? o.quieto() : n ? alrededor(n) : [];
      }
      quietos.forEach(function (x) { x.inert = si; x.style.opacity = si ? '.6' : ''; });
    }
    function ocupado(si) {
      if (b.guardando !== si) enCurso = Math.max(0, enCurso + (si ? 1 : -1));
      congelar(si);
      b.guardando = b.disabled = si; b.textContent = si ? 'Guardando…' : texto;
      clearTimeout(demora); if (nota) { nota.remove(); nota = null; }
      if (si) demora = setTimeout(function () { nota = msg.appendChild(U.aviso('info', 'Google se está demorando más de lo normal. No cierre la app: apenas termine se lo decimos.')); }, 15000);
    }
    function mostrarError(t) { U.vaciar(msg).appendChild(U.aviso('error', t)); if (msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); }
    /** No quedó y ya no está viendo el formulario: vuelve la ventana con lo que había escrito o, si era una pantalla, este mismo botón para intentarlo otra vez. */
    function traer(enDuda) {
      var d = b.closest('dialog');
      if (d && d.volverAAbrir) { d.volverAAbrir(); return; }
      aparte = U.modal(enDuda ? 'No se sabe si quedó guardado' : 'No quedó guardado', { propia: true });
      aparte.cuerpo.appendChild(h('p', { style: 'margin:0;line-height:1.5' }, 'Salió de "' + donde + '" antes de que terminara de guardar.'));
      aparte.cuerpo.appendChild(msg);
      aparte.pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { aparte.cerrar(); } }, 'Dejarlo así'));
      aparte.pie.appendChild(b);
    }
    /** Cierra la ventana sin saber si quedó, o sin que el servidor la dejara guardar (casi siempre porque otra persona cambió algo primero): lo que ve detrás puede no ser lo de ahora. */
    function alDejarla() { if (perdido !== null || rechazado) window.dispatchEvent(new CustomEvent(perdido !== null ? 'jota:duda' : 'jota:viejo')); }
    function enviar(datos) {
      ocupado(true);
      var quien = persona(), repetida = false, deAntes = false, dice = JSON.stringify(datos, function (k, v) { return /^confirmar/.test(k) ? undefined : v; }), opc = { op: op, alRepetir: function (x) { repetida = true; deAntes = x; } };
      return API.llamar(typeof o.accion === 'function' ? o.accion(datos) : o.accion, datos, opc).then(function (d) { ocupado(false); return decirle(quien, function () { return quedo(d); }); },
        function (e) { ocupado(false); return decirle(quien, function () { return fallo(e); }); });
      function quedo(d) {
        var otra = document.querySelector('main') !== suya, lejos = otra || !msg.isConnected, dicho = document.querySelector('main > .mensajes > *'); // otra: la ventana volvió encima de otra pantalla, que ni sabe ni muestra lo que quedó
        if (repetida && perdido !== null && perdido !== dice && !(typeof o.corrigeSolo === 'function' ? o.corrigeSolo(d) : o.corrigeSolo)) quedoLoDeAntes();
        op = API.nuevaOp(); perdido = null; rechazado = false;
        if (aparte) { aparte.cerrar(); aparte = null; lejos = true; }
        try { return o.alGuardar ? o.alGuardar(d, deAntes) : null; } catch (e) {
          if (d) throw e; // sí quedó guardado, pero la respuesta se perdió en la red: la pantalla se vuelve a cargar
          window.dispatchEvent(new CustomEvent('jota:guardado'));
          return null;
        } finally {
          if (lejos && document.querySelector('main > .mensajes > *') === dicho) window.dispatchEvent(new CustomEvent('jota:listo', { detail: donde })); // si la pantalla ya dijo qué quedó, no se repite
          if (otra) window.dispatchEvent(new CustomEvent('jota:viejo'));
        }
      }
      function fallo(e) {
        if (e.code === 'CONFIRMAR' && e.campo && !datos[e.campo]) {
          return U.confirmar('Confirmar', e.message, 'Sí, continuar', false, true).then(function (si) { // lo acaba de preguntar el servidor: es de ahora
            if (si) { var d2 = Object.assign({}, datos); d2[e.campo] = true; return enviar(d2); }
            if (e.campo === 'confirmar_repetido') noVale(e); // el igual pudo registrarlo otra persona hace un momento: que lo vea
            return null;
          });
        }
        // Con la red caída, o si venció la sesión, se conserva la clave: repetir no duplica.
        if (e.code !== 'RED' && e.code !== 'AUTH') { op = API.nuevaOp(); perdido = null; } else {
          op = opc.op; if (perdido === null) perdido = dice;
        }
        mostrarError(e.code === 'AUTH' ? 'Su sesión se venció mientras guardaba. Toque otra vez "' + texto + '": si ya había quedado, no se repite.' : e.message);
        if (!msg.isConnected) traer(e.code === 'RED' || e.code === 'AUTH');
        noVale(e);
        return null;
      }
      /** Si dijo que no, lo que se ve detrás ya no es lo de ahora: al cerrar la ventana se trae otra vez. */
      function noVale(e) {
        if (e.code !== 'RED' && e.code !== 'AUTH') rechazado = true;
        var d = e.code !== 'AUTH' && b.closest('dialog');
        if (d) d.addEventListener('close', alDejarla, { once: true });
        if (o.alFallar) o.alFallar(e);
      }
    }
    b.addEventListener('click', function () {
      if (b.disabled) return;
      U.vaciar(msg);
      var datos;
      try { datos = o.datos(); } catch (e) { datos = null; mostrarError(e.message); }
      if (!datos) return;
      if (!aparte) { var d = b.closest('dialog'); donde = d ? d.getAttribute('aria-label') : document.title.replace(/ · JOTA$/, ''); }
      if (!o.antes) { enviar(datos); return; }
      b.disabled = true;
      new Promise(function (ok) { ok(o.antes(datos)); }).then(function (si) { b.disabled = false; if (si) enviar(datos); }, function (e) { b.disabled = false; mostrarError((e && e.message) || 'No se pudo guardar. Intente de nuevo.'); });
    });
    b.mensajes = msg; b.guardando = false;
    /** Cambia lo que dice el botón (por ejemplo, según la opción elegida). */
    b.decir = function (t) { texto = t; if (!b.guardando) b.textContent = t; };
    /** Llegó lo que faltaba (los precios, las cuentas). Si al tocar el botón se le dijo que esperara, ahora dice qué sigue: ni se queda en "espere", ni se borra solo como si hubiera guardado. No guarda sin preguntar: primero hay que ver las cifras nuevas. */
    b.yaLlego = function (t) { if (/^(Espere|Un momento|Escriba el precio)/.test(msg.textContent)) U.vaciar(msg).appendChild(U.aviso('info', t)); };
    return b;
  }
  /** Se cortó la red, la persona cambió algo y volvió a guardar, pero el primer intento sí había quedado: hay que decírselo, porque el cambio no entró. */
  function quedoLoDeAntes() {
    var m = U.modal('Revise lo que quedó guardado', { propia: true });
    m.cuerpo.appendChild(h('p', { style: 'margin:0;line-height:1.5' }, 'Cuando se cortó la red, el primer intento sí se había guardado, con lo que decía en ese momento. Lo que cambió después no quedó: ábralo y corríjalo si hace falta.'));
    m.pie.appendChild(h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { m.cerrar(); } }, 'Entendido'));
  }
  /** Dentro de datos(): corta con un mensaje claro si falta algo. Ej.: UI.falta(!cliente, 'Elija el cliente.') */
  function falta(condicion, mensaje) { if (condicion) throw new Error(mensaje); }

  /**
   * Formulario en ventana. o: {titulo, cuerpo:[nodos], accion, datos(), texto:'Guardar', alGuardar(data, repetida), clase, antes, alFallar(error), propia (ver U.modal)}
   * → la ventana de U.modal. Se cierra sola al guardar bien.
   */
  function formulario(o) {
    var m = U.modal(o.titulo, { alCerrar: o.alCerrar, propia: o.propia }), msg = h('div', { class: 'mensajes' });
    (o.cuerpo || []).forEach(function (n) { if (n) m.cuerpo.appendChild(n); });
    m.cuerpo.appendChild(msg);
    m.guardar = botonGuardar(o.texto || 'Guardar', { accion: o.accion, datos: o.datos, msg: msg, clase: o.clase, antes: o.antes, alFallar: o.alFallar, alGuardar: function (d, rep) { m.cerrar(true); if (o.alGuardar) o.alGuardar(d, rep); } });
    m.pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { m.cerrar(); } }, 'Cancelar'));
    m.pie.appendChild(m.guardar);
    m.mensajes = msg;
    return m;
  }
  /** Pide un motivo y ejecuta la acción (anular, eliminar…). o: {titulo, texto, accion, datos(motivo) → objeto, boton, alGuardar, opcional, extra:[nodos], lo_ve (true: avisa que el asistente lo lee)} */
  function pedirMotivo(o) {
    var mot = campoTexto(o.opcional ? 'Motivo (opcional)' : 'Motivo', { largo: true, max: 200, nota: o.lo_ve ? 'El asistente también lo ve.' : '' });
    return formulario({
      titulo: o.titulo, texto: o.boton || 'Anular', clase: 'btn-peligro', accion: o.accion, alGuardar: o.alGuardar,
      cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, o.texto)].concat(o.extra || [], [mot.nodo]),
      datos: function () { falta(!o.opcional && !mot.valor(), 'Escriba el motivo.'); return o.datos(mot.valor()); }
    });
  }

  /** Casilla "Soporte enviado" (remisión o recibo). o: {tipo:'venta'|'abono'|'consignacion', id, enviado, fecha, alCambiar(enviado, fecha)} → {nodo, poner(enviado, fecha)} */
  function casillaSoporte(ctx, o) {
    var det = h('small', { class: 'nota' });
    var c = casilla('Soporte enviado al cliente', o.enviado, function (si) {
      c.input.disabled = true;
      API.llamar('marcarSoporte', { tipo: o.tipo, id: o.id, enviado: si }, { op: API.nuevaOp() }).then(function (r) {
        r = r || { enviado: si, fecha: U.ahoraISO() }; // quedó, pero la respuesta se perdió en la red
        c.input.disabled = false; pintar(r.enviado, r.fecha); if (o.alCambiar) o.alCambiar(r.enviado, r.fecha);
      }, function (e) { c.input.disabled = false; c.poner(!si); det.textContent = 'No quedó anotado: ' + e.message; ctx.avisar('error', e.message); }); // también aquí: el otro aviso puede quedar detrás de la ventana
    });
    function pintar(si, f) { c.poner(si); det.textContent = si && f ? 'Enviado el ' + U.fecha(f) : si ? '' : 'Todavía no se ha enviado'; }
    pintar(o.enviado, o.fecha);
    return { nodo: h('div', { class: 'soporte' }, c.nodo, det), poner: pintar };
  }

  /**
   * "Enviar soporte por WhatsApp", antes de guardar: va marcada y dice a qué número sale. Al guardar, la pantalla abre el documento (Docs) listo para enviarlo.
   * o: {formato: 'PDF' | 'imagen', donde: 'la factura' | 'el abono' (dónde queda si no se envía ya), alCambiar(), alAgregar(cliente) (se le guardó el WhatsApp)}
   * → {nodo, valor(), poner(si), cliente({id, nombre, telefono} | null)}. Con telefono undefined todavía no se sabe si tiene.
   */
  function envioSoporte(ctx, o) {
    var cli = null, abriendo = '' /* el cliente al que se le está pidiendo la ficha */, det = h('div', { class: 'envio-det', 'aria-live': 'polite' }), c = casilla('Enviar soporte por WhatsApp (' + o.formato + ')', true, function () { pintar(); if (o.alCambiar) o.alCambiar(); });
    function pintar(error) {
      var tel = cli ? cli.telefono : undefined, falta = c.valor() && cli && tel !== undefined && !telefonoWa(tel), pidiendo = falta && abriendo === cli.id;
      U.vaciar(det);
      if (!c.valor()) det.textContent = 'No se envía ahora. Después lo envía desde ' + o.donde + '.';
      else if (falta) {
        det.appendChild(error ? h('span', { class: 'negativo', role: 'alert' }, error) : h('span', null, cli.nombre + (tel ? ' tiene un teléfono que no sirve para WhatsApp.' : ' no tiene WhatsApp guardado.')));
        det.appendChild(h('button', { type: 'button', class: 'btn btn-peq', 'data-envio': 'telefono', disabled: pidiendo, onClick: agregar }, pidiendo ? 'Abriendo…' : 'Agregar WhatsApp'));
      } else det.appendChild(h('span', null, 'Al guardar queda listo para enviar', telefonoWa(tel) ? [' al ', h('b', null, telTxt(tel))] : '', '.'));
      nodo.classList.toggle('falta', !!falta);
    }
    function agregar() {
      var id = cli.id;
      function llego(error) { if (abriendo === id) abriendo = ''; pintar(cli && cli.id === id ? error : ''); }
      abriendo = id; pintar(); // mientras llega la ficha: otro toque abriría dos ventanas
      leer('listarTerceros', { incluirInactivos: true }).then(function (l) {
        llego();
        if (!nodo.isConnected || nodo.closest('[inert]') || !cli || cli.id !== id) return null; // ya guardó, está guardando, se fue o eligió otro cliente: la ventana saldría encima de otra cosa
        var t = l.filter(function (x) { return x.id === id; })[0];
        if (!t) throw new Error('No se encontró la ficha del cliente: agréguele el WhatsApp en Ventas › Clientes.');
        return Clientes.editar(ctx, t, { tipo: 'cliente', foco: 'telefono_whatsapp' });
      }).then(function (t) {
        if (!t || !cli || cli.id !== id) return; // no lo guardó, o mientras tanto eligió otro cliente
        cli = { id: id, nombre: t.nombre, telefono: t.telefono_whatsapp || '' }; pintar();
        if (o.alAgregar) o.alAgregar(t);
      }).then(null, function (e) { llego(e.message); }); // el botón queda al lado, para volver a tocarlo
    }
    var nodo = h('div', { class: 'envio' }, c.nodo, det);
    pintar();
    return { nodo: nodo, valor: c.valor, poner: function (si) { c.poner(si); pintar(); }, cliente: function (x) { cli = x || null; pintar(); } };
  }

  // ---------- armazón ----------
  /** Tarjeta con título. */
  function tarjeta(titulo) { return h('section', { class: 'card pila' }, titulo ? h('h2', { style: 'margin:0' }, titulo) : null, Array.prototype.slice.call(arguments, 1)); }
  /** Pestañas dentro de una pantalla. lista: [{id, texto, pintar(contenedor)}] → {nodo, ver(id)} */
  function pestanas(lista, o) {
    o = o || {};
    var cont = h('div', { class: 'pila', style: 'gap:16px' }), actual = null;
    var barra = h('div', { class: 'pestanas', role: 'tablist' }, lista.map(function (p) { return h('button', { type: 'button', role: 'tab', 'data-tab': p.id, onClick: function () { ver(p.id); } }, p.texto); }));
    function ver(id, callado) {
      var p = lista.filter(function (x) { return x.id === id; })[0] || lista[0];
      if (actual === p.id && !callado) return;
      actual = p.id;
      Array.prototype.forEach.call(barra.children, function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === actual ? 'true' : 'false'); });
      U.vaciar(cont); p.pintar(cont);
      if (!callado && o.alCambiar) o.alCambiar(actual);
    }
    ver(o.actual || lista[0].id, true);
    return { nodo: h('div', { class: 'pila', style: 'gap:16px' }, barra, cont), ver: ver, actual: function () { return actual; } };
  }
  /** Buscador de texto con pausa. */
  function buscador(placeholder, alCambiar) {
    var t = null, inp = h('input', { type: 'search', placeholder: placeholder, 'aria-label': placeholder, autocomplete: 'off' });
    inp.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { alCambiar(inp.value.trim()); }, 180); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && /\d{8}/.test(inp.value)) inp.select(); }); // leyó un código: el siguiente que lea el lector lo reemplaza
    return { nodo: h('label', { class: 'campo buscador' }, inp), input: inp, valor: function () { return inp.value.trim(); } };
  }
  /** Botones pequeños de una fila: [{texto, clase, clic, id}] (los falsos se omiten). */
  function acciones(lista) {
    return h('div', { class: 'acciones' }, lista.filter(Boolean).map(function (a) { return h('button', { type: 'button', class: 'btn btn-peq ' + (a.clase || ''), 'data-accion': a.id || null, 'data-id': a.de || null, 'aria-label': a.aria || null, onClick: function (e) { e.stopPropagation(); a.clic(e); } }, a.texto); }));
  }
  /** Lista de datos: [['Etiqueta', valor], …] (los vacíos se omiten). */
  function datos(pares) {
    return h('dl', { class: 'ficha', style: 'margin:0' }, pares.filter(function (d) { return d && d[1] !== '' && d[1] !== null && d[1] !== undefined; }).map(function (d) { return h('div', null, h('dt', null, d[0]), h('dd', null, d[1])); }));
  }
  /** Barra inferior fija con el total y el botón principal (celular y computador). */
  function barraTotal() { return h('div', { class: 'barra-total' }, Array.prototype.slice.call(arguments)); }

  window.UI = {
    leer: leer, olvidar: olvidar, terceros: terceros, medios: medios, equipos: equipos, tasa: tasa, norm: norm, usdt: usdt, dinero: dinero, pct: pct, precioCon: precioCon, margenTxt: margenTxt,
    telTxt: telTxt, atraso: atraso, semaforo: semaforo, telefonoWa: telefonoWa, whatsapp: whatsapp, copiar: copiar, aNumero: aNumero,
    campoDinero: campoDinero, campoTexto: campoTexto, campoRecibe: campoRecibe, campoFecha: campoFecha, campoLista: campoLista, casilla: casilla, segmento: segmento, combo: combo,
    campoTercero: campoTercero, llenar: llenar, campoMedio: campoMedio, campoPagos: campoPagos, campoMargen: campoMargen,
    deLaVisita: deLaVisita, periodo: periodo, rango: rango, tipoRango: tipoRango, fechaPosible: posible, rangoTxt: rangoTxt, masDias: masDias, selectorEquipos: selectorEquipos, escanear: escanear, noLlego: noLlego, codigo: codigo, leido: leido, esSuyo: esSuyo, codigosPegados: codigosPegados,
    botonGuardar: botonGuardar, guardando: function () { return enCurso > 0; }, falta: falta, formulario: formulario, pedirMotivo: pedirMotivo, casillaSoporte: casillaSoporte, envioSoporte: envioSoporte,
    tarjeta: tarjeta, pestanas: pestanas, buscador: buscador, acciones: acciones, datos: datos, barraTotal: barraTotal
  };
})();
