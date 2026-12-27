/* Inventario, traslados, recepción, bodegas, bitácora y avisos. Cada pantalla recibe ctx = {root, admin, usuario, sec, op, params, ir(sec, op, params), avisar(tipo, texto), limpiarAvisos()}.
 * Regla: el asistente nunca ve columnas de costo (el backend ya las filtra; aquí tampoco se pintan). */
(function () {
  'use strict';
  var h = U.h;

  function bodegas() {
    return API.llamar('listarBodegas', {}, { sirve: Math.max(120000, UI.deLaVisita()) }).then(function (l) { return (l || []).filter(function (b) { return !(b.activa === false || b.activa === 'FALSE'); }); });
  }
  function esConsig(b) { return String(b.tipo || '').toLowerCase().indexOf('consig') === 0; }

  function cargando(root) { U.vaciar(root).appendChild(h('div', { class: 'card vacio' }, 'Cargando…')); }
  function fallo(ctx, e) {
    var guardado = ctx.root.querySelector('.aviso.ok'); // lo que acaba de guardar se sigue diciendo: si no, parecería que no quedó y lo haría otra vez
    U.vaciar(ctx.root).appendChild(h('div', { class: 'card pila', 'data-fallo': '1' }, guardado, U.aviso('error', e.message || 'Ocurrió un error.'),
      h('div', null, h('button', { type: 'button', class: 'btn', onClick: function () { ctx.recargar(); } }, 'Intentar de nuevo'))));
  }

  /** Tabla que en el celular se vuelve tarjetas. cols: [{t, v(row)->nodo|texto, n (número), prin (título en celular), cls}] */
  function tabla(cols, filas, opts) {
    opts = opts || {};
    var thead = h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { scope: 'col', class: c.n ? 'n' : null }, c.t); })));
    var tbody = h('tbody');
    if (!filas.length) tbody.appendChild(h('tr', null, h('td', { colspan: cols.length, class: 'vacio' }, opts.vacio || 'No hay datos.')));
    filas.forEach(function (f) {
      var tr = h('tr', { 'data-fila': (f && f.id) || null, class: (opts.clic ? 'clic ' : '') + (opts.claseFila ? opts.claseFila(f) : '') });
      if (opts.clic) {
        tr.addEventListener('click', function (ev) { if (ev.target.closest('button,a,select,input')) return; opts.clic(f); });
        tr.tabIndex = 0;
        // solo con el foco en la fila (no en un botón de adentro); sin preventDefault, el mismo Enter oprime "Cerrar" en la ventana que se acaba de abrir
        tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target === tr) { ev.preventDefault(); opts.clic(f); } });
      }
      cols.forEach(function (c) {
        var v = c.v(f), nada = v === null || v === undefined || v === ''; // en el celular, el renglón sin dato no se muestra (td.sin)
        tr.appendChild(h('td', { 'data-l': c.t, class: [c.n ? 'n' : '', c.prin ? 'prin' : '', c.cls || '', nada ? 'sin' : ''].join(' ').trim() || null }, nada ? '—' : v));
      });
      tbody.appendChild(tr);
    });
    var t = h('table', { class: opts.compacta ? 't' : 't resp' }, thead, tbody);
    if (opts.pie) t.appendChild(h('tfoot', null, h('tr', null, opts.pie.map(function (x, i) { return h('td', { class: [cols[i] && cols[i].n ? 'n' : '', i === 0 ? 'prin' : '', x === '' || x === null || x === undefined ? 'sin' : ''].join(' ').trim() || null, 'data-l': cols[i] ? cols[i].t : '' }, x); }))));
    return t;
  }
  function kpi(label, valor, nota) {
    return h('div', { class: 'kpi' }, h('div', { class: 'l' }, label), h('div', { class: 'v' }, valor), nota ? h('div', { class: 'n' }, nota) : null);
  }
  function campo(etiqueta, control) { return h('label', { class: 'campo' }, etiqueta, control); }
  /**
   * Llena una lista desplegable con [{id, nombre}] y deja elegida `valor`. Sin `valor` la pone al día en su sitio: sigue elegida la que tenía.
   * Si esa ya no viene, se deja: no pasa sola a otra bodega, y al guardar el servidor dice que ya no está.
   */
  function ponerOpciones(sel, l, valor) {
    var tenia = sel.options[sel.selectedIndex], vacia = sel.options[0] && !sel.options[0].value ? sel.options[0] : null, va = valor || (tenia ? tenia.value : '');
    U.vaciar(sel);
    if (vacia) sel.appendChild(vacia);
    l.forEach(function (x) { sel.appendChild(h('option', { value: x.id, selected: x.id === va }, x.nombre)); });
    if (!valor && tenia && tenia.value !== sel.value) { sel.appendChild(tenia); tenia.selected = true; }
  }
  /**
   * Los que estaban marcados y otra persona vendió, entregó o movió mientras tanto ya se desmarcaron: se dice cuáles encima de `nodo` (la barra de abajo, que siempre está a la vista).
   * Se va con el siguiente toque, no con lo que siga leyendo el lector o la cámara. donde: 'para trasladar', 'en servicio técnico'…
   */
  function desmarcados(ctx, nodo, l, donde) {
    var n = l.length;
    if (!n) return;
    var a = nodo.parentNode.insertBefore(U.aviso('adv', (n === 1 ? 'Se desmarcó un equipo que ya no está ' : 'Se desmarcaron ' + n + ' equipos que ya no están ') + donde + ': ' +
      l.slice(0, 5).map(function (e) { return e.producto + ' (' + e.imei + ')'; }).join(', ') + (n > 5 ? ' y ' + (n - 5) + ' más' : '') + '.'), nodo);
    ctx.root.addEventListener('click', function () { a.remove(); }, { once: true, capture: true });
  }
  /** Se agrega al decir que un equipo no está, si la lista es de antes: pudo llegar hace un momento. */
  var DE_ANTES = ' Esta lista es de hace un rato: busque otra vez cuando se actualice.';
  /** Exportar a Excel. armar() → [{nombre, encabezados, filas}] con números sin formato. */
  var SEM_TXT = { rojo: 'Rojo', amarillo: 'Amarillo', verde: 'Al día' };
  function semTxt(s) { return SEM_TXT[s] || s || ''; }
  function nv(v) { return v === null || v === undefined || v === '' ? '' : (isNaN(Number(v)) ? v : Number(v)); }
  function btnExportar(base, armar) {
    return h('button', { type: 'button', class: 'btn btn-peq', 'data-exportar': base, onClick: function () {
      try { XLSX_JOTA.descargar('JOTA_' + base + '_' + U.hoyISO() + U.deAntes() + '.xlsx', armar()); }
      catch (e) { alert('No se pudo exportar: ' + e.message); }
    } }, '⬇ Exportar a Excel');
  }
  function titulo(texto, base, armar) {
    return h('div', { class: 'tit-exportar' }, h('h2', null, texto), btnExportar(base, armar));
  }
  function hojaEquipos(lista, admin) {
    var enc = ['Producto', 'Categoría', 'Color', 'IMEI / serie', 'IMEI 2', 'Serial', 'EID', 'UPC', 'Procedencia', 'Batería %', 'Ubicación', 'Estado', 'Ingreso', 'Nota'];
    if (admin) enc.push('Costo');
    return { nombre: 'Inventario', encabezados: enc, filas: lista.map(function (e) {
      var f = [e.producto, e.categoria || '', e.color ? colorNorm(e.color) : '', String(e.imei || ''), String(e.imei2 || ''), String(e.serie || ''), String(e.eid || ''), String(e.upc || ''), U.procTxt(e.procedencia), nv(e.bateria_pct), e.bodega, U.estadoTxt(e.estado), e.fecha_ingreso || '', e.nota || ''];
      if (admin) f.push(nv(e.costo_total));
      return f;
    }) };
  }
  function hojaClientes(lista) {
    return { nombre: 'Cartera', encabezados: ['Cliente', 'Nivel', 'Facturas', 'Saldo', 'Días (factura más vieja)', 'Estado'],
      filas: lista.map(function (x) { return [x.nombre, x.nivel || '', (x.facturas || []).length, nv(x.saldo), x.dias === null || x.dias === undefined ? 'Sin fecha' : x.dias, semTxt(x.semaforo)]; }) };
  }
  function hojaFacturas(lista, nombre) {
    var filas = [];
    lista.forEach(function (c) {
      (c.facturas || []).forEach(function (f) {
        filas.push([c.nombre, String(f.numero || f.id), f.fecha || 'Sin fecha', f.dias === null || f.dias === undefined ? '' : f.dias, nv(f.total_cop), nv(f.abonado), nv(f.saldo), semTxt(f.semaforo), f.observacion || '']);
      });
    });
    return { nombre: nombre || 'Facturas', encabezados: ['Cliente', 'Factura', 'Fecha', 'Días', 'Valor', 'Abonado', 'Saldo', 'Estado', 'Observación'], filas: filas };
  }
  function hojaConsignaciones(lista) {
    return { nombre: 'Consignación', encabezados: ['Cliente', 'Equipo', 'IMEI', 'Entregado', 'Días', 'Precio pactado', 'Abonado', 'Saldo', 'Estado'],
      filas: lista.map(function (x) { return [x.tercero, x.producto, String(x.imei || ''), x.fecha_entrega || '', x.dias === null || x.dias === undefined ? '' : x.dias, nv(x.precio_pactado), nv(x.abonado), nv(x.saldo), semTxt(x.semaforo)]; }) };
  }
  function hojaBitacora(lista) {
    return { nombre: 'Bitácora', encabezados: ['Fecha', 'Usuario', 'Qué hizo', 'En qué', 'Detalle'],
      filas: (lista || []).map(function (b) { return [b.fecha, b.nombre || b.usuario, b.accion_texto || b.accion, b.sobre || '', b.detalle]; }) };
  }
  function semDe(n) { return n === 'rojo' ? 'rojo' : n === 'amarillo' ? 'amarillo' : n === 'verde' ? 'verde' : 'info'; }

  /** Campo de IMEI con botón de cámara. alListo(codigo) al presionar Enter / Buscar / escanear. alCamara(): qué hace ese botón, si no es leer uno solo. */
  function campoImei(etiqueta, valor, alListo, textoBoton, alCamara) {
    var inp = h('input', { type: 'text', class: 'imei-input', inputmode: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'IMEI o serie', value: valor || '', 'aria-label': etiqueta });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); alListo(inp.value); } });
    var cam = h('button', { type: 'button', class: 'btn', 'aria-label': 'Escanear con la cámara', onClick: alCamara || function () {
      Scanner.leerUno('Escanear IMEI').then(function (c) { if (c) { inp.value = c; alListo(c); } });
    } }, 'Cámara');
    var bus = textoBoton ? h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { alListo(inp.value); } }, textoBoton) : null;
    var nodo = h('div', { class: 'con-boton', style: 'flex-wrap:wrap' }, h('label', { class: 'campo', style: 'flex:1 1 220px' }, etiqueta, inp), cam, bus);
    return { nodo: nodo, input: inp };
  }

  // ---------- Ficha de equipo ----------
  /** Busca un equipo y abre su ficha. Mientras responde lo dice; si se vuelve a tocar no la abre dos veces, y si ya se pasó a otra pantalla no la abre encima. */
  function buscarYMostrar(ctx, codigo, zonaMsg) {
    var v = U.validarCodigo(codigo);
    if (v.ok && zonaMsg.buscando === v.codigo) return Promise.resolve();
    zonaMsg.buscando = v.ok ? v.codigo : '';
    U.vaciar(zonaMsg).appendChild(v.ok ? U.aviso('info', 'Buscando…') : U.aviso('error', v.msg));
    if (!v.ok) return Promise.resolve();
    function sigue() { if (zonaMsg.buscando !== v.codigo || !zonaMsg.isConnected) return false; zonaMsg.buscando = ''; U.vaciar(zonaMsg); return true; }
    return API.llamar('buscarImei', { imei: v.codigo }).then(function (eq) {
      if (!sigue()) return;
      if (!eq) { zonaMsg.appendChild(U.aviso('adv', 'No hay ningún equipo con el IMEI ' + v.codigo + '.')); return; }
      Equipos.ficha(ctx, eq);
    }, function (e) { if (sigue()) zonaMsg.appendChild(U.aviso('error', e.message)); });
  }

  var S = {};

  // ---------- TASA USDT ----------
  function fmtTasa(v) { return '$ ' + Number(v || 0).toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
  function tarjetaTasa(ctx, t) {
    var estado = t.manual ? U.sem('amarillo', 'Manual hasta las 23:59') : t.desactualizada ? U.sem('rojo', 'Desactualizada') : U.sem('verde', 'Automática');
    var detalle = t.manual ? 'Fijada a mano' + (t.fecha ? ' a las ' + String(t.fecha).slice(11, 16) : '') + '. Mañana vuelve la automática.'
      : (t.fuente || '') + (t.fecha ? ' · ' + U.fecha(t.fecha) : '') + ' · se actualiza cada 15 minutos';
    var botones = h('div', { class: 'tasa-botones' },
      h('button', { type: 'button', class: 'btn btn-peq', 'data-tasa': 'historial', onClick: function () { historialTasa(); } }, 'Historial'));
    if (ctx.admin) {
      botones.appendChild(h('button', { type: 'button', class: 'btn btn-peq', 'data-tasa': 'manual', onClick: function () { fijarManual(); } }, 'Fijar a mano'));
      if (t.manual) botones.appendChild(h('button', { type: 'button', class: 'btn btn-peq', 'data-tasa': 'quitar', onClick: function () {
        U.confirmar('Volver a la tasa automática', 'Se quita la tasa manual y vuelve la de Binance P2P.', 'Volver a la automática').then(function (si) {
          if (!si) return;
          API.llamar('quitarTasaManual').then(function (r) { ctx.recargar(); ctx.avisar('ok', 'Volvió la tasa automática' + (r && r.valor ? ': ' + fmtTasa(r.valor) : '') + '.'); }, function (e) { ctx.avisar('error', e.message); });
        });
      } }, 'Volver a la automática'));
    }
    function fijarManual() {
      var valor = UI.campoDinero('Pesos por 1 USDT', { decimales: 2, valor: t.valor });
      UI.formulario({
        titulo: 'Fijar la tasa a mano', texto: 'Guardar tasa', accion: 'fijarTasaManual',
        cuerpo: [h('p', { style: 'margin:0;font-size:14px;line-height:1.5' }, 'Por ejemplo, la tasa que pagó hoy en la wallet. Vale hasta las 23:59 de hoy; después vuelve sola la automática.'), valor.nodo],
        datos: function () { UI.falta(!valor.valor(), 'Escriba cuántos pesos vale 1 USDT.'); return { valor: valor.valor() }; },
        alGuardar: function (r) { ctx.recargar(); ctx.avisar('ok', 'La tasa de hoy quedó en ' + fmtTasa(r.valor) + '.'); }
      });
      valor.input.focus();
    }
    function historialTasa() {
      var m = U.modal('Historial de la tasa USDT', { propia: true });
      m.cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      (function traer() { API.llamar('getTasa').then(function (r) {
        U.vaciar(m.cuerpo).appendChild(h('div', { style: 'overflow-x:auto' }, tabla([
          { t: 'Fecha', v: function (x) { return U.fecha(x.fecha); }, prin: true },
          { t: 'Tasa', v: function (x) { return fmtTasa(x.valor); }, n: true },
          { t: 'Fuente', v: function (x) { return x.fuente === 'manual' ? 'Manual' : x.fuente; } },
          { t: 'Quién', v: function (x) { return x.usuario; } }
        ], r.historial || [], { compacta: true, vacio: 'Todavía no hay historial.' })));
        m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Se guarda una lectura cada hora y cada vez que se fija a mano. Aquí salen las 48 más recientes.'));
      }, function (e) { UI.noLlego(m.cuerpo, e, traer); }); })();
    }
    return h('section', { class: 'card tasa', 'data-seccion': 'tasa' },
      h('div', { class: 'tasa-cab' }, h('div', null, h('div', { class: 'l' }, 'Tasa USDT hoy (pesos por 1 USDT)'), h('div', { class: 'tasa-valor' }, fmtTasa(t.valor))), estado),
      h('p', { class: 'nota', style: 'margin:4px 0 10px' }, detalle), botones);
  }

  // ---------- Resumen por categoría / modelo / color ----------
  var COLOR_NORM = { NEGRA: 'NEGRO', BLANCA: 'BLANCO', DORADA: 'DORADO', MORADA: 'MORADO', ROSADA: 'ROSADO', ROSA: 'ROSADO', AMARILLA: 'AMARILLO', PLATEADA: 'SILVER', PLATEADO: 'SILVER', PLATA: 'SILVER', GLACIER: 'GLACER', GLACIAR: 'GLACER', VATURAL: 'NATURAL', BORGONA: 'BORGOÑA' };
  function colorNorm(c) {
    var k = String(c || '').trim().toUpperCase();
    if (!k) return 'Sin color';
    k = COLOR_NORM[k] || k;
    return k.charAt(0) + k.slice(1).toLowerCase();
  }
  function categoriaDe(e) { return e.categoria || 'Sin categoría'; }
  /** ¿El equipo tiene todas las palabras escritas (modelo, color, capacidad o parte del IMEI)? Un "17" encuentra 17, 17 Pro y 17E, pero no los IMEI que lo lleven por dentro; desde 4 cifras sí se busca en el IMEI. */
  function tienePalabras(e, texto) {
    var t = ' ' + [e.producto, colorNorm(e.color), e.capacidad].join(' ').toUpperCase().replace(/(\d)\s+(GB|TB)/g, '$1$2') + ' ', ids = [e.imei, e.imei2, e.serie].join(' ').toUpperCase();
    return texto.split(/\s+/).every(function (p) {
      if (p.length >= 4 && ids.indexOf(p) >= 0) return true;
      return /^\d+$/.test(p) ? new RegExp('[^0-9]' + p + '(?![0-9])').test(t) : t.indexOf(p) >= 0 || t.replace(/ /g, '').indexOf(p) >= 0 || t.indexOf(COLOR_NORM[p] || '\n') >= 0; // también "17PRO" y "NEGRA", igual que el buscador de Inicio
    });
  }
  function grupoDe(e) {
    var m = String(e.modelo || '').trim();
    return m ? (m + (e.capacidad ? ' ' + e.capacidad : '')).toUpperCase() : String(e.producto || 'Sin nombre').toUpperCase();
  }
  function contarColores(lista) {
    var c = {};
    lista.forEach(function (e) { var k = colorNorm(e.color); c[k] = (c[k] || 0) + 1; });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a] || a.localeCompare(b); }).map(function (k) { return { color: k, n: c[k] }; });
  }
  function textoColores(cc) { return cc.map(function (x) { return x.color + ' ' + x.n; }).join(' · '); }
  /** Agrupa por categoría y, dentro, por modelo+capacidad. */
  function resumirEquipos(lista) {
    var cats = {};
    lista.forEach(function (e) {
      var c = categoriaDe(e), g = grupoDe(e);
      cats[c] = cats[c] || { categoria: c, equipos: [], grupos: {} };
      cats[c].equipos.push(e);
      (cats[c].grupos[g] = cats[c].grupos[g] || []).push(e);
    });
    function costo(l) { return l.reduce(function (a, e) { return a + U.num(e.costo_total); }, 0); }
    function sinCosto(l) { return l.filter(function (e) { return !U.num(e.costo_total); }).length; }
    return Object.keys(cats).map(function (k) { return cats[k]; }).sort(function (a, b) { return b.equipos.length - a.equipos.length; }).map(function (c) {
      return { categoria: c.categoria, unidades: c.equipos.length, costo: costo(c.equipos), sin_costo: sinCosto(c.equipos), colores: contarColores(c.equipos),
        grupos: Object.keys(c.grupos).map(function (g) { var l = c.grupos[g]; return { modelo: g, unidades: l.length, costo: costo(l), sin_costo: sinCosto(l), colores: contarColores(l) }; })
          .sort(function (a, b) { return b.unidades - a.unidades || a.modelo.localeCompare(b.modelo); }) };
    });
  }
  function hojaResumen(lista, admin) {
    var enc = ['Categoría', 'Modelo', 'Unidades', 'Colores'];
    if (admin) enc.push('Costo total', 'Costo promedio', 'Sin costo');
    var filas = [];
    resumirEquipos(lista).forEach(function (c) {
      c.grupos.forEach(function (g) {
        var f = [c.categoria, g.modelo, g.unidades, textoColores(g.colores)];
        if (admin) f.push(g.costo, g.unidades - g.sin_costo ? Math.round(g.costo / (g.unidades - g.sin_costo)) : '', g.sin_costo);
        filas.push(f);
      });
      var t = [c.categoria, 'TOTAL ' + c.categoria.toUpperCase(), c.unidades, textoColores(c.colores)];
      if (admin) t.push(c.costo, c.unidades - c.sin_costo ? Math.round(c.costo / (c.unidades - c.sin_costo)) : '', c.sin_costo);
      filas.push(t);
    });
    return { nombre: 'Resumen', encabezados: enc, filas: filas };
  }
  // Tarjetas por modelo y capacidad, agrupadas por familia (iPhone 13, iPhone 14, iPad…).
  var COLOR_HEX = { NEGRO: '#1F2430', BLANCO: '#FFFFFF', AZUL: '#2F5BD6', 'AZUL OSCURO': '#1E3A8A', 'AZUL CIELO': '#8EC5F0', ROSADO: '#F4A6C8', ROSA: '#F4A6C8',
    VERDE: '#4F7D5C', 'VERDE SALVIA': '#9CB59A', DORADO: '#D9B36C', MORADO: '#7A5BB5', LAVANDA: '#B9A6E0', LILA: '#C8A2C8', SILVER: '#D7D9DC', GRIS: '#8A8F98',
    'GRIS ESPACIAL': '#5C6068', ROJO: '#D33A3A', GLACER: '#CFE3EE', 'BORGOÑA': '#7B2236', NATURAL: '#C9BFAE', AMARILLO: '#F2CF4A', NARANJA: '#F08A24',
    'TITANIO NATURAL': '#C9BFAE', 'TITANIO NEGRO': '#3A3B3F', 'TITANIO BLANCO': '#ECEAE5', 'TITANIO AZUL': '#4C5B73', 'TITANIO DESIERTO': '#CDB59A', MEDIANOCHE: '#232A3B', 'BLANCO ESTELAR': '#F3EFE6' };
  var DIAS_VIEJO = 30;
  function puntoColor(nombre) {
    var hex = COLOR_HEX[String(nombre || '').toUpperCase()];
    return h('span', { class: 'punto' + (hex ? '' : ' sin-hex') + (hex === '#FFFFFF' ? ' claro' : ''), style: hex ? 'background:' + hex : null, 'aria-hidden': 'true' });
  }
  function diasDesde(f) {
    var m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    var hoy = U.hoyISO().split('-');
    return Math.round((Date.UTC(+hoy[0], +hoy[1] - 1, +hoy[2]) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000);
  }
  function tituloPalabras(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/(^|\s)(\S)/g, function (a, b, c) { return b + c.toUpperCase(); })
      .replace(/\bIpad\b/g, 'iPad').replace(/\bIphone\b/g, 'iPhone').replace(/\bMacbook\b/g, 'MacBook').replace(/\bAirpods\b/g, 'AirPods').replace(/\bDji\b/g, 'DJI').replace(/\bSe\b/g, 'SE').replace(/\bXr\b/g, 'XR').replace(/\bXs\b/g, 'XS');
  }
  /** Separa familia, nombre corto, capacidad y si es usado. */
  function fichaModelo(e) {
    var cat = categoriaDe(e);
    var base = String(e.modelo || e.producto || '').toUpperCase();
    var cap = String(e.capacidad || '').toUpperCase().replace(/\s/g, '');
    if (!cap) { var mc = base.match(/\b(\d+)\s?(GB|TB)\b/); if (mc) cap = mc[1] + mc[2]; }
    base = base.replace(/\b\d+\s?(GB|TB)\b/, ' ');
    var usado = /\bUSAD[OA]\b/.test(base);
    base = base.replace(/\bUSAD[OA]\b/g, ' ');
    if (e.color) base = base.replace(new RegExp('\\b' + String(e.color).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b'), ' ');
    base = base.replace(/\s+/g, ' ').trim();
    var familia = cat, corto = base, orden = 0;
    var mi = base.match(/^IPHONE\s+(\d+|SE|XS|XR|X)\b/);
    if (mi) { familia = 'iPhone ' + mi[1]; corto = base.replace(/^IPHONE\s+/, ''); orden = isNaN(+mi[1]) ? 9 : +mi[1]; }
    else {
      var mg = base.match(/^(IPAD|APPLE WATCH|WATCH|MACBOOK|AIRPODS)\b.*?\b(\d+)\b/);
      if (mg && cat !== 'Otro') { orden = +mg[2]; }
    }
    return { categoria: cat, familia: familia, orden: orden, nombre: tituloPalabras(corto || base || e.producto), capacidad: cap, usado: usado };
  }
  var ORDEN_CAT = { iPhone: 1, iPad: 2, Mac: 3, Watch: 4, AirPods: 5, DJI: 6, Otro: 8, 'Sin categoría': 9 };
  function tarjetasModelos(lista, admin, abrir) {
    var fams = {};
    lista.forEach(function (e) {
      var f = fichaModelo(e);
      var kf = f.familia;
      fams[kf] = fams[kf] || { familia: kf, categoria: f.categoria, orden: f.orden, grupos: {} };
      var kg = f.nombre + '|' + f.capacidad + '|' + (f.usado ? 'u' : 'n');
      var g = fams[kf].grupos[kg] = fams[kf].grupos[kg] || { clave: kf + '|' + kg, nombre: f.nombre, capacidad: f.capacidad, usado: f.usado, equipos: [] };
      g.equipos.push(e);
    });
    var cont = h('div', { class: 'familias' });
    Object.keys(fams).map(function (k) { return fams[k]; }).sort(function (a, b) {
      return (ORDEN_CAT[a.categoria] || 7) - (ORDEN_CAT[b.categoria] || 7) || a.orden - b.orden || a.familia.localeCompare(b.familia);
    }).forEach(function (fam) {
      var grupos = Object.keys(fam.grupos).map(function (k) { return fam.grupos[k]; }).sort(function (a, b) {
        return a.nombre.length - b.nombre.length || a.nombre.localeCompare(b.nombre) || (parseInt(a.capacidad, 10) * (/TB/.test(a.capacidad) ? 1024 : 1)) - (parseInt(b.capacidad, 10) * (/TB/.test(b.capacidad) ? 1024 : 1)) || (a.usado ? 1 : 0) - (b.usado ? 1 : 0);
      });
      var n = grupos.reduce(function (a, g) { return a + g.equipos.length; }, 0);
      var sec = h('section', { class: 'familia', 'data-familia': fam.familia }, h('h3', { class: 'familia-tit' }, fam.familia, h('span', { class: 'familia-n' }, U.entero(n) + (n === 1 ? ' unidad' : ' unidades'))));
      var rej = h('div', { class: 'tarjetas-mod' });
      grupos.forEach(function (g) { rej.appendChild(tarjetaModelo(g, admin, abrir)); });
      sec.appendChild(rej);
      cont.appendChild(sec);
    });
    return cont;
  }
  function tarjetaModelo(g, admin, abrir) {
    var eqs = g.equipos, n = eqs.length;
    var colores = contarColores(eqs);
    var viejos = eqs.filter(function (e) { var d = diasDesde(e.fecha_ingreso); return d !== null && d > DIAS_VIEJO; }).length;
    var conCosto = eqs.filter(function (e) { return U.num(e.costo_total); });
    var prom = conCosto.length ? Math.round(conCosto.reduce(function (a, e) { return a + U.num(e.costo_total); }, 0) / conCosto.length) : 0;
    var abierta = false;
    var detalle = h('div', { class: 'tm-detalle', hidden: true });
    var lineaColores = h('div', { class: 'tm-colores' });
    function pintarColores() {
      U.vaciar(lineaColores);
      var ver = abierta ? colores : colores.slice(0, 3);
      ver.forEach(function (c) { lineaColores.appendChild(h('span', { class: 'tm-color' }, puntoColor(c.color), c.color, n > 1 ? h('b', null, ' ' + c.n) : null)); });
      if (!abierta && colores.length > 3) lineaColores.appendChild(h('span', { class: 'tm-mas' }, '+' + (colores.length - 3) + ' más'));
    }
    var btn = h('button', { type: 'button', class: 'tm-flecha', 'aria-expanded': 'false', 'aria-label': (n === 1 ? 'Ver el equipo de ' : 'Ver los ' + n + ' equipos de ') + g.nombre + ' ' + g.capacidad }, '▾');
    var tarjeta = h('article', { class: 'tm', 'data-modelo': g.clave },
      h('div', { class: 'tm-cab' },
        h('div', null, h('div', { class: 'tm-nombre' }, g.nombre),
          h('div', { class: 'tm-chips' }, g.capacidad ? h('span', { class: 'tm-cap' }, g.capacidad.replace(/(\d)(GB|TB)/, '$1 $2')) : null, g.usado ? h('span', { class: 'tm-usado' }, 'Usado') : null)),
        h('div', { class: 'tm-unid' }, h('div', { class: 'tm-num' }, U.entero(n)), h('div', { class: 'tm-unid-t' }, n === 1 ? 'UNID.' : 'UNIDS.'))),
      h('div', { class: 'tm-medio' },
        admin ? h('div', { class: 'tm-precio', title: 'Costo promedio (solo usted lo ve)' }, prom ? U.cop(prom) : 'Sin costo', prom && conCosto.length < n ? h('span', { class: 'tm-nota' }, ' · ' + (n - conCosto.length) + ' sin costo') : null) : h('div'),
        btn),
      lineaColores,
      viejos ? h('div', null, h('span', { class: 'tm-viejo' }, '● ' + viejos + ' con +' + DIAS_VIEJO + ' días')) : null,
      h('div', { class: 'tm-barra', role: 'img', 'aria-label': (n - viejos) + ' con ' + DIAS_VIEJO + ' días o menos, ' + viejos + ' con más de ' + DIAS_VIEJO + ' días' },
        h('span', { class: 'tm-verde', style: 'flex:' + (n - viejos) }), viejos ? h('span', { class: 'tm-rojo', style: 'flex:' + viejos }) : null),
      detalle);
    function alternar() {
      abierta = !abierta;
      btn.setAttribute('aria-expanded', abierta ? 'true' : 'false');
      tarjeta.classList.toggle('abierta', abierta);
      pintarColores();
      detalle.hidden = !abierta;
      if (abierta && !detalle.firstChild) {
        eqs.slice().sort(function (a, b) { return (diasDesde(b.fecha_ingreso) || 0) - (diasDesde(a.fecha_ingreso) || 0); }).forEach(function (e) {
          var d = diasDesde(e.fecha_ingreso);
          detalle.appendChild(h('button', { type: 'button', class: 'tm-eq', onClick: function () { abrir(e); } },
            puntoColor(colorNorm(e.color)),
            h('span', { class: 'mono' }, e.imei),
            h('span', { class: 'tm-eq-bod' }, e.bodega + (e.estado !== 'disponible' ? ' · ' + U.estadoTxt(e.estado) : '')),
            h('span', { class: 'tm-eq-dias' + (d !== null && d > DIAS_VIEJO ? ' rojo' : '') }, d === null ? 'sin fecha' : d + ' d'),
            admin ? h('span', { class: 'tm-eq-costo' }, e.costo_total ? U.cop(e.costo_total) : 'Sin costo') : null));
        });
      }
    }
    btn.addEventListener('click', alternar);
    tarjeta.alternar = alternar;
    pintarColores();
    return tarjeta;
  }
  /** Vuelve a pintar el resumen dejando abiertos los modelos que la persona había abierto. */
  function conAbiertos(zona, pintar) {
    var clave = function (t) { return t.getAttribute('data-modelo'); }, abiertos = Array.prototype.map.call(zona.querySelectorAll('.tm.abierta'), clave);
    pintar();
    Array.prototype.forEach.call(zona.querySelectorAll('.tm'), function (t) { if (abiertos.indexOf(clave(t)) >= 0) t.alternar(); });
  }
  function tarjetaResumen(lista, admin, tituloTxt, abrir) {
    var res = resumirEquipos(lista);
    var caja = h('section', { class: 'card pila resumen-cat', 'data-resumen': '1' });
    var total = lista.length, costoTot = res.reduce(function (a, c) { return a + c.costo; }, 0);
    caja.appendChild(h('h2', null, 'Resumen · ' + tituloTxt));
    var kp = h('div', { class: 'kpis' }, kpi('Unidades', U.entero(total)));
    if (admin) {
      var conCosto = total - res.reduce(function (a, c) { return a + c.sin_costo; }, 0);
      kp.appendChild(kpi('Costo total', U.cop(costoTot)));
      kp.appendChild(kpi('Costo promedio', conCosto ? U.cop(Math.round(costoTot / conCosto)) : '—', conCosto < total ? (total - conCosto) + ' sin costo cargado' : null));
    }
    kp.appendChild(kpi('Colores', String(contarColores(lista).length)));
    caja.appendChild(kp);
    caja.appendChild(h('p', { class: 'colores-linea' }, h('strong', null, 'Colores: '), textoColores(contarColores(lista)) || '—'));
    caja.appendChild(tarjetasModelos(lista, admin, abrir || function () {}));
    return caja;
  }

  // ---------- INVENTARIO ----------
  S.inventario = function (ctx) {
    cargando(ctx.root);
    var porBodega = ctx.op === 'bodega';
    function traer() { return Promise.all([bodegas(), API.llamar('listarEquipos', {})]); }
    return traer().then(function (r) {
      var bods, equipos, cuenta;
      function poner(x) {
        bods = x[0]; equipos = x[1] || []; cuenta = {};
        equipos.forEach(function (e) { cuenta[e.bodega_id] = (cuenta[e.bodega_id] || 0) + 1; });
      }
      poner(r);
      var st = { bodega: porBodega ? (ctx.params.b || (bods.filter(function (b) { return !esConsig(b); })[0] || bods[0] || {}).id) : (ctx.params.b || ''), categoria: ctx.params.cat || '', texto: ctx.params.q || '', estado: ctx.params.e || '', limite: 100, resumen: ctx.params.resumen !== '0' };
      var root = U.vaciar(ctx.root);
      var vivo = true;
      ctx.alSalir(function () { vivo = false; });
      /** Lo que se está viendo queda en la dirección: al cambiar algo en una ficha, o al volver "atrás", la lista sigue filtrada igual. */
      function recordar() {
        if (!vivo) return; // se fue con el cursor en el buscador: el navegador avisa ese cambio cuando la dirección ya es la de otra pantalla
        var p = {};
        if (st.bodega) p.b = st.bodega;
        if (st.categoria) p.cat = st.categoria;
        if (st.texto) p.q = st.texto;
        if (st.estado) p.e = st.estado;
        if (!st.resumen) p.resumen = '0';
        ctx.params = p; ctx.ir(ctx.sec, ctx.op, p, true);
      }

      var msgBus = h('div', { class: 'mensajes' });
      var bus = campoImei('Buscar un equipo por IMEI o serie', '', function (c) { buscarYMostrar(ctx, c, msgBus); if (document.activeElement === bus.input) bus.input.select(); }, 'Buscar'); // el siguiente que lea el lector lo reemplaza
      root.appendChild(h('section', { class: 'card pila' }, bus.nodo, msgBus));

      var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por bodega' });
      var chipsCat = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por categoría' });
      root.appendChild(chips);
      root.appendChild(chipsCat);
      function pintarChips() {
        U.vaciar(chips);
        function chip(id, label, n, consig) {
          var b = h('button', { type: 'button', class: 'chip' + (consig ? ' consig' : ''), 'aria-pressed': st.bodega === id ? 'true' : 'false', 'data-bodega': id || 'todas',
            onClick: function () { st.bodega = id; st.limite = 100; recordar(); pintarChips(); pintarTabla(); } }, label, h('span', { class: 'num' }, U.entero(n)));
          chips.appendChild(b);
        }
        if (!porBodega) chip('', 'Todas', equipos.length);
        var propias = bods.filter(function (b) { return !esConsig(b); }), consig = bods.filter(esConsig);
        propias.forEach(function (b) { chip(b.id, b.nombre, cuenta[b.id] || 0); });
        if (consig.length) {
          chips.appendChild(h('span', { class: 'chips-tit' }, 'En consignación (a nombre del cliente)'));
          consig.forEach(function (b) { chip(b.id, b.nombre.replace(/^CONSIGNACI[OÓ]N\s*-\s*/i, ''), cuenta[b.id] || 0, true); });
        }
        pintarChipsCat();
      }
      function pintarChipsCat() {
        U.vaciar(chipsCat);
        var enBodega = equipos.filter(function (e) { return !st.bodega || e.bodega_id === st.bodega; });
        var cc = {};
        enBodega.forEach(function (e) { var c = categoriaDe(e); cc[c] = (cc[c] || 0) + 1; });
        var cats = Object.keys(cc).sort(function (a, b) { return cc[b] - cc[a]; });
        if (st.categoria && !cc[st.categoria]) cats.push(st.categoria);
        chipsCat.appendChild(h('span', { class: 'chips-tit' }, 'Categoría'));
        function chip(id, label, n) {
          chipsCat.appendChild(h('button', { type: 'button', class: 'chip', 'aria-pressed': st.categoria === id ? 'true' : 'false', 'data-categoria': id || 'todas',
            onClick: function () { st.categoria = id; st.limite = 100; recordar(); pintarChipsCat(); pintarTabla(); } }, label, h('span', { class: 'num' }, U.entero(n))));
        }
        chip('', 'Todas', enBodega.length);
        cats.forEach(function (c) { chip(c, c, cc[c] || 0); });
        chipsCat.appendChild(h('button', { type: 'button', class: 'chip chip-accion', 'aria-pressed': st.resumen ? 'true' : 'false', 'data-ver-resumen': '1',
          onClick: function () { st.resumen = !st.resumen; recordar(); pintarChipsCat(); pintarTabla(); } }, st.resumen ? 'Ocultar resumen' : 'Ver resumen (unidades, colores' + (ctx.admin ? ', costo)' : ')')));
      }

      var fTexto = h('input', { type: 'search', value: st.texto, placeholder: 'Modelo, color o IMEI', 'aria-label': 'Filtrar por modelo, color o IMEI' });
      var fEstado = h('select', { 'aria-label': 'Filtrar por estado' }, h('option', { value: '' }, 'Todos los estados'),
        ['disponible', 'consignado', 'reparacion'].map(function (k) { return h('option', { value: k }, U.ESTADOS[k]); }));
      fEstado.value = st.estado;
      fTexto.addEventListener('input', function () { st.texto = fTexto.value.trim().toUpperCase(); st.limite = 100; pintarTabla(); });
      fTexto.addEventListener('change', recordar);
      fEstado.addEventListener('change', function () { st.estado = fEstado.value; st.limite = 100; recordar(); pintarTabla(); });
      root.appendChild(h('div', { class: 'campos' }, campo('Buscar en la lista', fTexto), campo('Estado', fEstado)));

      var zonaRes = h('div');
      var zona = h('section', { class: 'card tabla' });
      root.appendChild(zonaRes);
      root.appendChild(zona);
      function pintarTabla() {
        var fil = equipos.filter(function (e) {
          if (st.bodega && e.bodega_id !== st.bodega) return false;
          if (st.categoria && categoriaDe(e) !== st.categoria) return false;
          if (st.estado && e.estado !== st.estado) return false;
          return !st.texto || tienePalabras(e, st.texto);
        });
        var b = bods.filter(function (x) { return x.id === st.bodega; })[0];
        var nombreFiltro = (st.categoria ? st.categoria + ' · ' : '') + (b ? b.nombre : st.bodega ? 'Esa bodega no aparece' : 'Todas las ubicaciones');
        U.vaciar(zonaRes);
        if (b && window.Conteo) zonaRes.appendChild(Conteo.linea(ctx, b));
        if (st.resumen) zonaRes.appendChild(tarjetaResumen(fil, ctx.admin, nombreFiltro, function (e) { Equipos.ficha(ctx, e); }));
        var cols = [];
        cols.push(
          { t: 'Producto', v: function (e) { return e.producto; }, prin: true },
          { t: 'IMEI / serie', v: function (e) { return e.imei; }, cls: 'mono' },
          { t: 'Color', v: function (e) { return e.color ? colorNorm(e.color) : ''; } },
          { t: 'Procedencia', v: function (e) { return U.procTxt(e.procedencia); } },
          { t: 'Batería', v: function (e) { return e.bateria_pct !== null && e.bateria_pct !== undefined && e.bateria_pct !== '' ? e.bateria_pct + ' %' : ''; }, n: true },
          { t: 'Ubicación', v: function (e) { return e.bodega; } },
          { t: 'Estado', v: function (e) { return e.estado === 'reparacion' ? U.sem('amarillo', 'Servicio técnico') : e.estado === 'consignado' ? U.sem('info', 'En consignación') : U.estadoTxt(e.estado); } },
          { t: 'Ingreso', v: function (e) { return U.fecha(e.fecha_ingreso); } }
        );
        if (ctx.admin) cols.push({ t: 'Costo', v: function (e) { return e.costo_total ? U.cop(e.costo_total) : 'Sin costo'; }, n: true });
        U.vaciar(zona);
        var resumen = U.entero(fil.length) + (fil.length === 1 ? ' equipo' : ' equipos');
        if (ctx.admin) resumen += ' · costo ' + U.cop(fil.reduce(function (a, e) { return a + U.num(e.costo_total); }, 0));
        zona.appendChild(titulo(nombreFiltro + ' · ' + resumen, 'inventario', function () { return [hojaEquipos(fil, ctx.admin), hojaResumen(fil, ctx.admin)]; }));
        zona.appendChild(tabla(cols, fil.slice(0, st.limite), {
          vacio: 'No hay equipos con ese filtro.',
          clic: function (e) { Equipos.ficha(ctx, e); }
        }));
        if (fil.length > st.limite) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { st.limite += 200; pintarTabla(); } }, 'Mostrar más (' + (fil.length - st.limite) + ' restantes)')));
        zona.appendChild(h('p', { class: 'nota' }, 'Toque un equipo para ver su ficha y su historial.'));
      }
      pintarChips();
      pintarTabla();
      ctx.releer = function () {
        return traer().then(function (x) { poner(x); pintarChips(); conAbiertos(zonaRes, pintarTabla); });
      };
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- TRASLADAR: el inventario a la vista; se marcan los equipos y se mueven de una vez ----------
  var hechosTraslado = [];
  S.trasladar = function (ctx) {
    cargando(ctx.root);
    return Promise.all([bodegas(), API.llamar('listarEquipos', {})]).then(function (r) {
      var bods = r[0], todos = r[1] || [];
      var propias = bods.filter(function (b) { return !esConsig(b); });
      var root = U.vaciar(ctx.root);
      var st = { bodega: '', categoria: '', texto: '', soloSel: false, limite: 150 };
      var sel = {};            // imei → equipo marcado
      var msg = h('div', { class: 'mensajes', 'aria-live': 'assertive' });
      function movible(e) { return e.estado === 'disponible' || e.estado === 'reparacion'; }
      function marcados() { return Object.keys(sel).map(function (k) { return sel[k]; }); }
      ctx.vigilarCambios(function () { return marcados().length > 1 || esperando; }); // esperando: ya tocó Trasladar, y sale apenas llegue la lista de ahora

      // --- agregar por IMEI (escáner, lector o a mano) ---
      function marcarEquipo(eq) {
        if (sel[eq.imei]) return 'ya está marcado';
        if (!movible(eq)) return 'está ' + U.estadoTxt(eq.estado).toLowerCase() + '; no se puede trasladar aquí';
        if (todos.indexOf(eq) < 0) todos = todos.filter(function (x) { return x.imei !== eq.imei; }).concat([eq]); // lo contestó el servidor: la lista es de hace un rato
        sel[eq.imei] = eq;
        return null;
      }
      function deCodigo(c) { return todos.filter(function (x) { return UI.esSuyo(x, c); })[0]; }
      /** deAntes: la lista es la de antes, y para decir que uno no se puede primero se pregunta. */
      function buscarYMarcar(codigo, deAntes) {
        var v = U.validarCodigo(codigo);
        if (!v.ok) return Promise.resolve({ error: v.msg });
        var local = deCodigo(v.codigo), busca = local && (!deAntes || movible(local)) ? null : msg.appendChild(U.aviso('info', 'Buscando ' + UI.codigo(v.codigo) + '…'));
        function ya() { if (busca) busca.remove(); }
        return (busca ? API.llamar('buscarImei', { imei: v.codigo }) : Promise.resolve(local)).then(function (eq) {
          ya();
          if (!eq) return { error: v.codigo + ': no existe' };
          var p = marcarEquipo(eq);
          return p ? { error: eq.imei + ': ' + p } : { ok: eq };
        }, function (e) { ya(); return { error: v.codigo + ': ' + e.message }; });
      }
      var ci = campoImei('Escanee o escriba un IMEI para marcarlo', '', function (c) {
        U.vaciar(msg);
        ci.input.value = ''; ci.input.focus(); // mientras este se busca, el lector ya puede leer el siguiente
        buscarYMarcar(c, U.deAntes()).then(function (x) {
          if (x.error) {
            U.pitido(true); msg.appendChild(U.aviso('adv', x.error.replace(/\.$/, '') + '.'));
            if (!ci.input.value) { ci.input.value = c; ci.input.select(); }
          } else { U.pitido(false); msg.appendChild(U.aviso('ok', 'Marcado: ' + x.ok.producto + ' (' + x.ok.imei + ').')); }
          pintarTodo();
        });
      }, 'Marcar', function () { // la cámara queda abierta: se marcan varios, uno tras otro
        var deAntes = U.deAntes(); // con la cámara abierta la pantalla no se pone al día sola, y diría que no está uno que acaba de llegar
        if (deAntes) alDia().then(function () { deAntes = ''; }, function () { /* sigue siendo la de antes: ya lo dice arriba */ });
        UI.escanear({ titulo: 'Escanear para trasladar', equipo: deCodigo, escribir: function () { ci.input.focus(); }, alLeer: function (c) {
          var eq = deCodigo(c), p = eq ? marcarEquipo(eq) : 'no está en el inventario. Revise si ya se vendió';
          U.pitido(!!p); U.vaciar(msg);
          if (!p) pintarTodo();
          return { tipo: p ? 'adv' : 'ok', texto: p ? (eq ? eq.producto + ' (' + eq.imei + ') ' : 'El equipo ' + UI.codigo(c) + ' ') + p + '.' + (deAntes && !(eq && movible(eq)) ? DE_ANTES : '') : 'Marcado: ' + eq.producto + ' (' + eq.imei + ').', van: marcados().length };
        } });
      });
      var area = h('textarea', { rows: 4, placeholder: 'Un IMEI por línea. También sirve lo copiado de un chat o de una hoja, con el modelo al lado.', 'aria-label': 'Pegar varios IMEI' });
      var bPegar = h('button', { type: 'button', class: 'btn', onClick: function () {
        var cods = UI.codigosPegados(area.value) || String(area.value).split(/[\s,;]+/).filter(Boolean);
        if (!cods.length) return;
        var malos = [], n = 0, deAntes = U.deAntes(), espera = U.aviso('info', 'Trayendo lo último…');
        bPegar.disabled = true; U.vaciar(msg);
        if (deAntes) msg.appendChild(espera);
        (deAntes ? alDia().then(function () { deAntes = ''; }, function () { /* no llegó: se pregunta por cada uno */ }) : Promise.resolve()).then(function () {
          espera.remove();
          return cods.reduce(function (pr, c) { return pr.then(function () { return buscarYMarcar(c, deAntes).then(function (x) { if (x.error) malos.push(x.error); else n++; }); }); }, Promise.resolve());
        }).then(function () {
          bPegar.disabled = false;
          if (n) msg.appendChild(U.aviso('ok', 'Marcados ' + n + (n === 1 ? ' equipo.' : ' equipos.')));
          if (malos.length) msg.appendChild(U.aviso('adv', 'No se marcaron: ' + malos.join(' · ')));
          area.value = malos.map(function (x) { return x.split(':')[0]; }).join('\n');
          pintarTodo();
        });
      } }, 'Marcar los pegados');
      var pegar = h('details', { class: 'pegar-varios' }, h('summary', null, 'Pegar varios IMEI a la vez'), h('div', { class: 'pila', style: 'margin-top:8px' }, area, h('div', null, bPegar)));

      // --- filtros del inventario ---
      var chipsBod = h('div', { class: 'chips', role: 'group', 'aria-label': 'Bodega de origen' });
      var chipsCat = h('div', { class: 'chips', role: 'group', 'aria-label': 'Categoría' });
      var fTexto = h('input', { type: 'search', placeholder: 'Modelo, color, capacidad o IMEI', 'aria-label': 'Buscar en el inventario', 'data-buscar-tras': '1' });
      fTexto.addEventListener('input', function () { st.texto = fTexto.value.trim().toUpperCase(); st.limite = 150; pintarTabla(); });
      function chip(cont, activo, etiqueta, n, alClic, extra) {
        var a = { type: 'button', class: 'chip', 'aria-pressed': activo ? 'true' : 'false', onClick: alClic };
        Object.keys(extra || {}).forEach(function (k) { a[k] = extra[k]; });
        cont.appendChild(h('button', a, etiqueta, n === null ? null : h('span', { class: 'num' }, U.entero(n))));
      }
      function pintarChips() {
        var vivos = todos.filter(movible);
        U.vaciar(chipsBod);
        chip(chipsBod, !st.bodega, 'Todas', vivos.length, function () { st.bodega = ''; st.limite = 150; pintarTodo(); }, { 'data-tbodega': 'todas' });
        propias.forEach(function (b) {
          var n = vivos.filter(function (e) { return e.bodega_id === b.id; }).length;
          chip(chipsBod, st.bodega === b.id, b.nombre, n, function () { st.bodega = b.id; st.limite = 150; pintarTodo(); }, { 'data-tbodega': b.nombre });
        });
        U.vaciar(chipsCat);
        var enBod = vivos.filter(function (e) { return !st.bodega || e.bodega_id === st.bodega; });
        var cc = {}; enBod.forEach(function (e) { var c = categoriaDe(e); cc[c] = (cc[c] || 0) + 1; });
        chip(chipsCat, !st.categoria, 'Todas', enBod.length, function () { st.categoria = ''; st.limite = 150; pintarTodo(); }, { 'data-tcat': 'todas' });
        Object.keys(cc).sort(function (a, b) { return cc[b] - cc[a]; }).forEach(function (c) {
          chip(chipsCat, st.categoria === c, c, cc[c], function () { st.categoria = c; st.limite = 150; pintarTodo(); }, { 'data-tcat': c });
        });
        var nSel = Object.keys(sel).length;
        chip(chipsCat, st.soloSel, 'Solo marcados', nSel, function () { st.soloSel = !st.soloSel; pintarTodo(); }, { 'data-solo-sel': '1', class: 'chip chip-accion' });
      }
      function filtrados() {
        return todos.filter(function (e) {
          if (!movible(e)) return false;
          if (st.soloSel) return !!sel[e.imei];
          if (st.bodega && e.bodega_id !== st.bodega) return false;
          if (st.categoria && categoriaDe(e) !== st.categoria) return false;
          return !st.texto || tienePalabras(e, st.texto);
        }).sort(function (a, b) { return String(a.producto).localeCompare(String(b.producto), 'es', { numeric: true }) || colorNorm(a.color).localeCompare(colorNorm(b.color)); });
      }

      // --- tabla con casillas ---
      var zona = h('section', { class: 'card tabla tras-inv' });
      function pintarTabla() {
        var fil = filtrados();
        U.vaciar(zona);
        var nMarc = fil.filter(function (e) { return sel[e.imei]; }).length;
        var todosMarc = fil.length && nMarc === fil.length;
        var cbTodos = h('input', { type: 'checkbox', 'aria-label': 'Marcar todos los de la lista', checked: todosMarc ? true : null, 'data-marcar-todos': '1' });
        if (nMarc && !todosMarc) cbTodos.indeterminate = true;
        cbTodos.addEventListener('change', function () { fil.forEach(function (e) { if (cbTodos.checked) sel[e.imei] = e; else delete sel[e.imei]; }); pintarTodo(); });
        zona.appendChild(h('div', { class: 'tras-cab' },
          h('label', { class: 'check' }, cbTodos, ' ' + (todosMarc ? 'Desmarcar' : 'Marcar') + ' los ' + U.entero(fil.length) + ' de la lista'),
          h('span', { class: 'nota', style: 'margin:0' }, U.entero(fil.length) + (fil.length === 1 ? ' equipo' : ' equipos'))));
        var cols = [
          { t: '', v: function (e) {
            var cb = h('input', { type: 'checkbox', 'aria-label': 'Marcar ' + e.imei, checked: sel[e.imei] ? true : null });
            cb.addEventListener('change', function () { if (cb.checked) sel[e.imei] = e; else delete sel[e.imei]; pintarTodo(); });
            return cb;
          }, cls: 'sel' },
          { t: 'Producto', v: function (e) { return e.producto; }, prin: true },
          { t: 'Color', v: function (e) { return e.color ? h('span', { class: 'tm-color' }, puntoColor(colorNorm(e.color)), colorNorm(e.color)) : ''; } },
          { t: 'IMEI / serie', v: function (e) { return e.imei; }, cls: 'mono' },
          { t: 'Está en', v: function (e) { return e.bodega + (e.estado === 'reparacion' ? ' · Servicio técnico' : ''); } },
          { t: 'Días', v: function (e) { var d = diasDesde(e.fecha_ingreso); return d === null ? '' : (d > DIAS_VIEJO ? U.sem('rojo', d + ' d') : d + ' d'); }, n: true }
        ];
        zona.appendChild(tabla(cols, fil.slice(0, st.limite), {
          vacio: st.soloSel ? 'No hay equipos marcados.' : 'No hay equipos con ese filtro.',
          claseFila: function (e) { return sel[e.imei] ? 'marcada' : ''; },
          clic: function (e) { if (sel[e.imei]) delete sel[e.imei]; else sel[e.imei] = e; pintarTodo(); }
        }));
        if (fil.length > st.limite) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { st.limite += 300; pintarTabla(); } }, 'Mostrar más (' + (fil.length - st.limite) + ' restantes)')));
      }

      // --- barra fija: cuántos, destino y botón ---
      var dest = h('select', { 'aria-label': 'Bodega de destino' });
      function opcionesDestino() {
        var antes = dest.value;
        U.vaciar(dest).appendChild(h('option', { value: '' }, 'Destino…'));
        propias.forEach(function (b) { dest.appendChild(h('option', { value: b.id }, b.nombre)); });
        dest.value = antes; if (dest.value !== antes) dest.value = '';
      }
      opcionesDestino();
      var bd = {}, esperando = false;
      var btn = UI.botonGuardar('Trasladar', { accion: function (d) { return d.imeis ? 'trasladarEquipos' : 'trasladarEquipo'; }, msg: msg, quieto: function () { return []; /* mientras tanto se pueden marcar los que siguen */ }, datos: datosTraslado, antes: function (d) {
        var espera = null;
        if (U.deAntes()) { esperando = true; btn.decir('Trayendo lo último…'); espera = alDia(); } // con la lista de antes se espera la de ahora: lo que ya no esté se desmarca, y se dice bien de dónde salió cada uno
        return Promise.resolve(espera).then(function () {
          esperando = false;
          if (!msg.isConnected) return false; // salió sin guardar: ni se manda ni se le pregunta encima de otra pantalla
          if (!(d.imeis || [d.imei]).every(function (i) { return sel[i]; })) { setTimeout(pintarBarra, 0); return false; }
          return !d.imeis || U.confirmar('Trasladar ' + d.imeis.length + ' equipos', '¿Pasar ' + d.imeis.length + ' equipos a ' + bd.nombre + '? Se trasladan todos o ninguno.', 'Sí, trasladar', false, true);
        }, function (e) { esperando = false; pintarBarra(); throw e; });
      }, alGuardar: trasladados, alFallar: noTrasladados });
      btn.setAttribute('data-trasladar', '1'); btn.disabled = true;
      var resumenSel = h('div', { class: 'barra-txt' });
      var barra = h('div', { class: 'barra-tras' }, resumenSel, h('div', { class: 'barra-acciones' },
        h('button', { type: 'button', class: 'btn btn-peq', 'data-desmarcar': '1', onClick: function () { sel = {}; st.soloSel = false; pintarTodo(); } }, 'Desmarcar todo'),
        dest, btn));
      function pintarBarra() {
        var l = marcados(), n = l.length;
        U.vaciar(resumenSel);
        if (!n) resumenSel.appendChild(h('span', null, 'Marque los equipos que va a trasladar.'));
        else {
          var porMod = {}; l.forEach(function (e) { porMod[e.producto] = (porMod[e.producto] || 0) + 1; });
          var ks = Object.keys(porMod);
          resumenSel.appendChild(h('strong', null, n + (n === 1 ? ' equipo marcado' : ' equipos marcados')));
          resumenSel.appendChild(h('span', { class: 'barra-det' }, ' · ' + ks.slice(0, 2).map(function (k) { return porMod[k] + ' × ' + k; }).join(' · ') + (ks.length > 2 ? ' · +' + (ks.length - 2) + ' modelos' : '')));
        }
        if (!btn.guardando && !esperando) btn.disabled = !n;
        btn.decir(n ? 'Trasladar ' + n : 'Trasladar');
        barra.classList.toggle('activa', n > 0);
      }
      function pintarTodo() { pintarChips(); pintarTabla(); pintarBarra(); }

      function datosTraslado() {
        var envio = marcados();
        if (!envio.length) return null;
        if (!dest.value) { dest.focus(); UI.falta(true, 'Elija la bodega de destino.'); }
        bd = propias.filter(function (b) { return b.id === dest.value; })[0] || {};
        var yaAhi = envio.filter(function (e) { return e.bodega_id === dest.value; });
        if (yaAhi.length) {
          msg.appendChild(U.aviso('error', (yaAhi.length === 1 ? 'Un equipo marcado ya está' : yaAhi.length + ' equipos marcados ya están') + ' en ' + bd.nombre + '. Desmárquelos o elija otro destino.'));
          if (yaAhi.length < envio.length) msg.appendChild(h('div', null, h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { yaAhi.forEach(function (e) { delete sel[e.imei]; }); U.vaciar(msg); pintarTodo(); } }, 'Desmarcar los que ya están en ' + bd.nombre)));
          msg.scrollIntoView({ block: 'nearest' });
          return null;
        }
        return envio.length === 1 ? { imei: envio[0].imei, bodega_destino: dest.value } : { imeis: envio.map(function (e) { return e.imei; }), bodega_destino: dest.value };
      }
      function traerListas() {
        return Promise.all([bodegas(), API.llamar('listarEquipos', {})]).then(function (x) {
          bods = x[0]; propias = bods.filter(function (b) { return !esConsig(b); }); todos = x[1] || [];
          if (!propias.some(function (b) { return b.id === st.bodega; })) st.bodega = '';
          Object.keys(sel).forEach(function (k) { var e = todos.filter(function (x) { return x.imei === k; })[0]; if (e && movible(e)) sel[k] = e; else delete sel[k]; });
          opcionesDestino(); pintarTodo(); pintarHechos();
        });
      }
      function alDia() {
        var antes = marcados();
        return traerListas().then(function () {
          desmarcados(ctx, msg, antes.filter(function (e) { return !sel[e.imei]; }), 'para trasladar');
        });
      }
      ctx.releer = alDia;
      function trasladados(r) {
        U.pitido(false);
        var res = r.equipos ? r : { cantidad: 1, destino: r.bodega, equipos: [r] }, origen = {}, grupos = {}, orden = [];
        marcados().concat(todos).forEach(function (e) { if (!origen[e.imei]) origen[e.imei] = e.bodega; });
        res.equipos.forEach(function (eq) {
          var k = eq.producto + '|' + (origen[eq.imei] || '');
          if (!grupos[k]) { grupos[k] = { fecha: U.ahoraISO(), producto: eq.producto, origen: origen[eq.imei] || '', destino: eq.bodega, imeis: [] }; orden.push(k); }
          grupos[k].imeis.push(eq.imei);
          todos.forEach(function (e) { if (e.imei === eq.imei) { e.bodega = eq.bodega; e.bodega_id = eq.bodega_id; } }); // la lista queda bien aunque después no llegue la nueva
          delete sel[eq.imei];
        });
        orden.reverse().forEach(function (k) { hechosTraslado.unshift(grupos[k]); });
        var uno = res.equipos[0];
        msg.appendChild(U.aviso('ok', res.cantidad === 1 ? 'Listo: ' + uno.producto + ' (' + uno.imei + ') pasó de ' + origen[uno.imei] + ' a ' + res.destino + '.' : 'Listo: ' + res.cantidad + ' equipos pasaron a ' + res.destino + '.'));
        st.soloSel = false; pintarTodo(); pintarHechos();
        return traerListas().then(null, function () { /* sin internet: ya se ve lo que se trasladó */ });
      }
      /** Otra persona vendió o movió alguno mientras se marcaban: la lista se pone al día y los demás siguen marcados. */
      function noTrasladados(e) {
        pintarBarra(); U.pitido(true);
        if (e.code === 'RED' || e.code === 'AUTH') return;
        var antes = marcados().length;
        traerListas().then(function () {
          var quedan = marcados().length;
          if (quedan && quedan < antes) msg.appendChild(U.aviso('info', (antes - quedan === 1 ? 'Ese ya no está marcado.' : 'Esos ya no están marcados.') + ' Para pasar ' + (quedan === 1 ? 'el que queda' : 'los otros ' + quedan) + ', toque Trasladar otra vez.'));
        }, function () { /* el mensaje del servidor ya dice qué pasó */ });
      }

      var hechos = h('section', { class: 'card tabla' });
      function pintarHechos() {
        U.vaciar(hechos).appendChild(h('h2', null, 'Traslados de esta sesión'));
        hechos.appendChild(tabla([
          { t: 'Hora', v: function (x) { return x.fecha.slice(11); } },
          { t: 'Equipo', v: function (x) { var n = (x.imeis || [1]).length; return (n > 1 ? n + ' × ' : '') + x.producto; }, prin: true },
          { t: 'IMEI', v: function (x) { var l = x.imeis || [x.imei]; return l.length === 1 ? l[0] : h('details', { class: 'imeis-grupo' }, h('summary', null, l.length + ' equipos'), h('div', { class: 'mono' }, l.join(', '))); }, cls: 'mono' },
          { t: 'Desde', v: function (x) { return x.origen; } },
          { t: 'Hacia', v: function (x) { return x.destino; } }
        ], hechosTraslado, { vacio: 'Aún no ha trasladado equipos.' }));
      }

      root.appendChild(h('section', { class: 'card pila' }, ci.nodo, pegar,
        h('div', null, h('div', { class: 'chips-tit' }, 'Desde'), chipsBod),
        h('div', null, h('div', { class: 'chips-tit' }, 'Categoría'), chipsCat),
        campo('Buscar', fTexto)));
      root.appendChild(zona);
      root.appendChild(h('div', { class: 'barra-tras-pie' }, msg, barra));
      root.appendChild(hechos);
      root.appendChild(h('p', { class: 'nota' }, (ctx.admin ? 'Todo traslado queda en la bitácora.' : 'Todo traslado queda en la bitácora y el administrador recibe un aviso.') + ' Se trasladan entre bodegas propias. Para dejarle equipos a un cliente en consignación, vaya a Cartera › Consignación.'));
      pintarTodo(); pintarHechos();
      // Desde la ficha de un equipo llega con ?imei=…
      if (ctx.params.imei) buscarYMarcar(ctx.params.imei, U.deAntes()).then(function (x) { if (x.ok) { st.soloSel = true; } else msg.appendChild(U.aviso('adv', x.error + '.')); pintarTodo(); });
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- BODEGAS (admin) ----------
  S.bodegas = function (ctx) {
    cargando(ctx.root);
    function traer() { return Promise.all([bodegas(), UI.terceros('cliente')]); }
    return traer().then(function (r) {
      var nomCli = {}, root = U.vaciar(ctx.root), msg = h('div', { class: 'mensajes' }), lista = h('div');
      function hecho(texto) { ctx.recargar(); ctx.avisar('ok', texto); }
      // Solo se crean las propias: la de consignación aparece sola al entregarle equipos a un cliente.
      var nombre = UI.campoTexto('Nombre', { max: 60, ejemplo: 'Ej.: BODEGA CENTRO' });
      var crear = UI.botonGuardar('Crear bodega', {
        accion: 'crearBodega', datos: function () { UI.falta(!nombre.valor(), 'Escriba el nombre de la bodega.'); return { nombre: nombre.valor(), tipo: 'propia' }; },
        alGuardar: function (b) { hecho(b.nombre + ' quedó creada: ya puede recibir equipos ahí y trasladarlos.'); }
      });
      root.appendChild(h('section', { class: 'card pila' }, h('h2', null, 'Nueva bodega'), nombre.nodo, h('div', null, crear), crear.mensajes));
      function renombrar(b) {
        var nuevo = UI.campoTexto('Nombre', { valor: b.nombre, max: 60 });
        UI.formulario({
          titulo: 'Cambiar el nombre', accion: 'renombrarBodega', cuerpo: [nuevo.nodo, h('p', { class: 'nota' }, 'Sus equipos y sus traslados quedan con el nombre nuevo.')],
          datos: function () { UI.falta(!nuevo.valor(), 'Escriba el nombre de la bodega.'); return { id: b.id, nombre: nuevo.valor() }; },
          alGuardar: function (x) { hecho(b.nombre + ' ahora se llama ' + x.nombre + '.'); }
        });
      }
      function accion(b) {
        return h('div', { class: 'acciones' }, esConsig(b) ? null : h('button', { type: 'button', class: 'btn btn-peq', 'data-renombrar': b.id, 'aria-label': 'Cambiar el nombre de ' + b.nombre, onClick: function () { renombrar(b); } }, 'Cambiar nombre'), principal(b));
      }
      function principal(b) {
        if (U.num(b.unidades)) return h('button', { type: 'button', class: 'btn btn-peq', 'data-ver-bodega': b.id, 'aria-label': 'Ver los equipos de ' + b.nombre, onClick: function () { ctx.ir('inventario', 'bodega', { b: b.id }); } }, 'Ver equipos');
        var quitar = UI.botonGuardar('Eliminar', {
          accion: 'eliminarBodega', clase: 'btn-peq btn-peligro', msg: msg, datos: function () { return { id: b.id }; }, alGuardar: function () { hecho(b.nombre + ' quedó eliminada.'); },
          antes: function () { return U.confirmar('Eliminar ' + b.nombre, 'Deja de aparecer al recibir y trasladar equipos. Lo que pasó por ella se conserva en el historial de cada equipo.', 'Eliminar', true); }
        });
        quitar.setAttribute('data-eliminar', b.id); quitar.setAttribute('aria-label', 'Eliminar ' + b.nombre);
        return quitar;
      }
      root.appendChild(h('section', { class: 'card tabla' }, h('h2', null, 'Bodegas activas'), msg, lista,
        h('p', { class: 'nota' }, 'Para eliminar una bodega, primero traslade sus equipos. Las de consignación se crean solas al entregarle equipos a un cliente (Cartera › Consignación).')));
      function pintar(x) {
        x[1].forEach(function (c) { nomCli[c.id] = c.nombre; });
        U.vaciar(lista).appendChild(tabla([
          { t: 'Nombre', v: function (b) { return b.nombre; }, prin: true },
          { t: 'Tipo', v: function (b) { return !esConsig(b) ? 'Propia' : 'En consignación' + (nomCli[b.tercero_id] ? ' · la tiene ' + nomCli[b.tercero_id] : ''); } },
          { t: 'Unidades', v: function (b) { return U.entero(b.unidades); }, n: true },
          { t: 'Último conteo', v: function (b) { return window.Conteo ? Conteo.texto(b) : ''; } },
          { t: '', v: accion }
        ], x[0]));
      }
      pintar(r);
      ctx.releer = function () { return traer().then(pintar); }; // el nombre que esté escribiendo sigue ahí
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- RECEPCIÓN ----------
  var recibidos = [];
  /** Lo que usan las dos recepciones: las bodegas propias, los equipos (de ahí salen los productos que ya existen) y los proveedores. */
  function paraRecibir(ctx) {
    return Promise.all([bodegas(), API.llamar('listarEquipos', {}), ctx.admin ? UI.terceros('proveedor') : []]).then(function (r) {
      return { bodegas: r[0].filter(function (b) { return !esConsig(b); }), equipos: r[1] || [], proveedores: r[2] || [] };
    });
  }
  /** Lo que se sugiere al escribir el producto. nombres: {nombre: 1} */
  function sugerir(dl, nombres) { U.vaciar(dl); Object.keys(nombres).sort().forEach(function (p) { dl.appendChild(h('option', { value: p })); }); }
  function recepVacia() { return { producto: '', capacidad: '', color: '', procedencia: 'nuevo', bodega: '', proveedor: '' }; }
  var recepPrev = recepVacia();
  S.recepcion = function (ctx) {
    cargando(ctx.root);
    return paraRecibir(ctx).then(function (r) {
      var root = U.vaciar(ctx.root);
      var msg = h('div', { class: 'mensajes', 'aria-live': 'assertive' });
      var confirmarDudoso = '';

      var caja = h('div', { class: 'camara' }, h('span', { class: 'txt' }, 'Cámara apagada. Toque "Encender cámara" y apunte al código de barras del IMEI en la caja.'));
      var ctrlCam = null;
      var btnCam = h('button', { type: 'button', class: 'btn' }, 'Encender cámara');
      // Una caja trae varios códigos (IMEI 1, IMEI 2, serial) y la cámara los va viendo todos: se toma uno y se espera a que pidan la caja siguiente. Si no, cada código quedaría como otro equipo.
      var btnSig = h('button', { type: 'button', class: 'btn btn-pri', hidden: true, onClick: function () { otraCaja(); U.vaciar(msg); } }, 'Escanear la siguiente caja');
      // Suele tocarlo con la misma caja todavía delante: los códigos que se vieron junto al que se tomó (IMEI 2, serial) no cuentan mientras mueve el celular.
      var tomado = '', deEsa = {}, pedida = 0;
      function otraCaja() { if (!btnSig.hidden) pedida = Date.now(); btnSig.hidden = true; }
      btnCam.addEventListener('click', function () {
        otraCaja();
        if (ctrlCam) { ctrlCam.detener(); ctrlCam = null; btnCam.textContent = 'Encender cámara'; U.vaciar(caja).appendChild(h('span', { class: 'txt' }, 'Cámara apagada.')); return; }
        btnCam.disabled = true;
        U.vaciar(caja).appendChild(h('span', { class: 'txt' }, 'Abriendo la cámara…'));
        Scanner.iniciar(caja, function (cod) {
          if (!btnSig.hidden || escribiendo(cod)) return;
          if ((deEsa[cod] && Date.now() - pedida < 4000) || (recibidos.length && recibidos[0].imei === cod)) { U.vaciar(msg).appendChild(U.aviso('info', 'Ese código es de la caja que ya leyó. Apunte a la siguiente.')); return; }
          if (!/^\d{15}$/.test(cod) && /iphone/i.test(prod.value)) { U.vaciar(msg).appendChild(U.aviso('info', 'Ese es el serial (' + cod + '). Apunte al código del IMEI.')); return; }
          btnSig.hidden = false; tomado = cod; deEsa = {}; verificar(cod, true, true);
        }, function (todos) { if (!btnSig.hidden && todos.indexOf(tomado) >= 0) todos.forEach(function (c) { if (c !== tomado) deEsa[c] = true; }); }).then(function (c) {
          ctrlCam = c; btnCam.disabled = false; btnCam.textContent = 'Apagar cámara';
          ctx.alSalir(function () { if (ctrlCam) ctrlCam.detener(); });
        }, function (e) {
          btnCam.disabled = false;
          U.vaciar(caja).appendChild(h('span', { class: 'txt' }, 'Cámara no disponible. Escriba el IMEI o use el lector.'));
          U.vaciar(msg).appendChild(U.aviso('error', e.message));
        });
      });

      var imei = h('input', { type: 'text', class: 'imei-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'Escanee o escriba el IMEI', 'aria-label': 'IMEI leído' });
      var dl = h('datalist', { id: 'jota-productos' });
      var prod = h('input', { type: 'text', list: 'jota-productos', placeholder: 'Ej.: IPHONE 17', value: recepPrev.producto, autocomplete: 'off' });
      var cap = h('input', { type: 'text', placeholder: 'Ej.: 256GB', value: recepPrev.capacidad });
      var color = h('input', { type: 'text', placeholder: 'Ej.: NEGRO', value: recepPrev.color });
      var proc = h('select', null, Object.keys(U.PROC).map(function (k) { return h('option', { value: k, selected: recepPrev.procedencia === k }, U.PROC[k]); }));
      var bat = h('input', { type: 'number', min: '0', max: '100', inputmode: 'numeric', placeholder: '100' });
      var bod = h('select');
      var nota = h('input', { type: 'text', placeholder: 'Opcional' });
      var costo = ctx.admin && window.Compras ? Compras.campoCosto({ etiqueta: 'Costo (solo usted lo ve)' }) : null;
      var prov = ctx.admin ? h('select', null, h('option', { value: '' }, 'Sin proveedor')) : null;
      function ponerListas(x, antes) {
        var productos = {};
        x.equipos.forEach(function (e) { if (e.producto) productos[e.producto] = 1; });
        sugerir(dl, productos); ponerOpciones(bod, x.bodegas, antes.bodega); if (prov) ponerOpciones(prov, x.proveedores, antes.proveedor);
      }
      ponerListas(r, recepPrev);
      ctx.ponerAlDia = function () { return paraRecibir(ctx).then(function (x) { ponerListas(x, {}); }); }; // lo escrito y la fila no se tocan
      /** Mientras registra uno se puede leer el que sigue, pero no escribir lo que al terminar se deja en blanco ni cambiar de pedido. */
      function deEste() { return [bat, nota].concat(costo ? costo.nodo : [], pedido ? pedido.nodo : []); }
      var btn = UI.botonGuardar('Registrar equipo', { accion: 'recibirEquipo', msg: msg, quieto: deEste, datos: datosEquipo, alGuardar: registrado, alFallar: noRegistrado });
      var aLote = h('a', { href: '#compras/lote' }, 'Use la recepción por lote');
      // Con un pedido elegido, el producto, el proveedor y el costo salen de él.
      var pedido = !window.Compras ? null : Compras.elegirPedido(ctx, {
        pedido: ctx.params.p, linea: recepPrev.linea, campos: { producto: prod, capacidad: cap, color: color, proveedor: prov, costo: costo },
        alElegir: function (x) { U.vaciar(msg); aLote.setAttribute('href', '#compras/lote' + (x ? '?p=' + encodeURIComponent(x.pedido.id) : '')); }
      });
      /* Con el lector se lee uno tras otro sin mirar la pantalla: con internet lento o cortado, los que no han quedado esperan en la fila y ninguno se pierde.
         actual: el que está en el campo, hasta que quede · fila: los demás. Cada uno: {codigo, datos y propio (lo que decía el formulario cuando se leyó: para el siguiente se puede
         cambiar el producto sin esperar), corte (con él se cortó el internet), mandado (y ya había salido: no se sabe si quedó)} */
      var actual = null, fila = [], revisando = false, solo = false, estaba = '', ritmo = { n: 0, desde: 0, hasta: 0 }, tecleo = 0;
      var zFila = h('div', { class: 'mensajes', 'aria-live': 'polite', 'data-fila': '1' });
      ctx.vigilarCambios(function () { return fila.length > 0 || !!(actual && actual.corte); });
      imei.addEventListener('input', function (e) {
        if (!(e.timeStamp - ritmo.hasta < 200)) ritmo = { n: 0, desde: e.timeStamp };
        ritmo.n += e.inputType === 'insertText' && e.data ? e.data.length : 1; ritmo.hasta = e.timeStamp;
      });
      /** ¿Lo último que entró al campo lo puso un lector? Nadie escribe tantos números tan rápido. Si lo escribieron encima de uno que no quedó, no es otro equipo: lo están corrigiendo. */
      function delLector() { return ritmo.n >= 8 && ritmo.hasta - ritmo.desde < ritmo.n * 60; }
      function sin(codigo, texto) { var t = U.limpiarCodigo(texto); return codigo && t.indexOf(codigo) === 0 ? t.slice(codigo.length) : t; }
      /** Lo que se acaba de leer, sin lo que ya estaba en el campo: el lector de pistola lo escribe pegado. */
      function leido(texto, lector) {
        var v = U.validarCodigo(texto), aparte = U.validarCodigo(sin(estaba, texto));
        return aparte.ok && (lector || !v.ok) ? aparte : v;
      }
      /** Lo que se escribe para un solo equipo: al registrarlo se deja en blanco, si no es ya lo del que sigue. */
      function propio() { return JSON.stringify([bat.value, nota.value, costo && costo.guardar()]); }
      /** Lo que se manda, con lo que dice el formulario. ajeno: lo que es de un solo equipo es de otro. Si falta algo, lanza el error. */
      function armar(codigo, ajeno) {
        var linea = pedido ? pedido.linea() : null, traba = pedido ? pedido.traba() : '';
        UI.falta(traba, traba);
        UI.falta(!prod.value.trim(), 'Escriba el producto.');
        var data = { imei: codigo, procedencia: proc.value, bodega_id: bod.value, nota: ajeno ? '' : nota.value.trim() };
        if (!ajeno && bat.value !== '') data.bateria_pct = Number(bat.value);
        if (linea) data.pedido_linea_id = linea.id; // el producto, el proveedor y el costo los pone el servidor
        else {
          data.producto_texto = prod.value.trim(); data.capacidad = cap.value.trim(); data.color = color.value.trim();
          if (prov && prov.value) data.proveedor_id = prov.value;
          if (costo && !ajeno) Object.assign(data, costo.datos());
        }
        return data;
      }
      /** La cámara sigue viendo cajas mientras la persona escribe: no se registra nada con media palabra. Y el que está en el campo, si le falta algo, sigue cuando toque Registrar. */
      function escribiendo(cod) { return Date.now() - tecleo < 1500 || !!(actual && !actual.datos && !revisando && actual.codigo === cod); }
      function sacar(codigo) { var x = fila.filter(function (y) { return y.codigo === codigo; })[0]; if (x) fila.splice(fila.indexOf(x), 1); return x || { codigo: codigo }; }
      /** ¿La batería, la nota y el costo que están escritos son de otro que no ha quedado? Son del que se leyó cuando ya decían eso; si los cambiaron, son del que sigue. */
      function deOtro(mas) { var p = propio(); return fila.concat(mas || []).some(function (y) { return y.propio === p; }); }
      /** Un código recién leído. El que ya estaba en la fila sigue con lo que decía la primera vez: sin internet es normal volver a pasar todas las cajas. */
      function tomar(codigo, lector) { var x = sacar(codigo); return x.datos ? x : anotar(x, deOtro(lector || revisando || btn.guardando ? actual : null)); }
      /** Le deja lo que dice el formulario en este momento: mientras se busca el código y se registra, ya se puede estar escribiendo lo del que sigue. */
      function anotar(x, ajeno) {
        x.propio = ajeno ? '' : propio(); x.datos = null;
        if (!(pedido && pedido.esperar())) try { x.datos = armar(x.codigo, ajeno); } catch (e) { /* falta algo: se le dice cuando le toque */ }
        return x;
      }
      /** A los que se leyeron antes de llenar el formulario les queda lo que dice ahora: lo de un solo equipo es del que está en el campo. */
      function completar() { (actual ? [actual] : []).concat(fila).forEach(function (x) { if (!x.datos) anotar(x, x !== actual || deOtro()); }); }
      function pintarFila() {
        U.vaciar(zFila);
        if (!fila.length) return;
        var cuales = function (l) { return l.map(function (x) { return x.codigo; }).join(', '); }, faltan = (actual ? [actual] : []).concat(fila), uno = faltan.length === 1;
        if (revisando || btn.guardando) { zFila.appendChild(U.aviso('info', 'En fila: ' + cuales(fila) + '. ' + (fila.length === 1 ? 'Se registra solo.' : 'Se registran solos.'))); return; }
        zFila.appendChild(U.aviso('adv', (uno ? 'Falta por registrar: ' : 'Faltan por registrar: ') + cuales(faltan) + '.'));
        zFila.appendChild(h('div', null, h('button', { type: 'button', class: 'btn', onClick: registrarFila }, uno ? 'Registrar el que falta' : 'Registrar los ' + faltan.length + ' que faltan')));
      }
      function registrarFila() {
        var t = U.limpiarCodigo(imei.value);
        imei.focus();
        if (actual && t && t !== actual.codigo) { verificar(imei.value, delLector()); return; } // lo corrigió en el campo
        completar();
        if (actual && confirmarDudoso === actual.codigo) mandar(); else seguir();
      }
      /** Sigue con el que está en el campo o, si ya quedó, con el primero de la fila. El que ya había salido se manda otra vez sin buscarlo: si había quedado, no se repite.
          entrando: lo que el lector alcanzó a escribir de otro; se deja pegado, para que siga entrando donde iba. */
      function seguir(camara, entrando) {
        if (!actual) actual = fila.shift() || null;
        if (!actual) { pintarFila(); return; }
        imei.value = (estaba = actual.codigo) + (entrando || '');
        if (actual.mandado) mandar(); else revisar(camara);
      }
      function mandar() { solo = true; btn.click(); solo = false; pintarFila(); }
      /** Con Enter, con la cámara o con el lector. */
      function verificar(texto, lector, camara) {
        var v = leido(texto, lector), ocupado = revisando || btn.guardando, x;
        if (ocupado) imei.value = actual.codigo;
        if (!v.ok) {
          U.pitido(true);
          if (!ocupado) { imei.value = texto; estaba = U.limpiarCodigo(texto); U.vaciar(msg).appendChild(U.aviso('error', v.msg)); pintarFila(); }
          return;
        }
        if (!ocupado && actual) { if (actual.codigo === v.codigo && !fila.length) actual.datos = null; completar(); }
        if (actual && actual.codigo === v.codigo) { if (!ocupado) seguir(camara); return; }
        if (camara && recibidos.length && recibidos[0].imei === v.codigo) return; // sigue apuntando a la caja que acaba de quedar
        x = tomar(v.codigo, lector);
        if (ocupado) { fila.push(x); U.pitido(false); pintarFila(); return; }
        if (actual && lector && actual.mandado) { fila.push(x); seguir(); return; } // primero ese: si se manda igual, el servidor sabe si ya lo tenía
        if (actual && lector) fila.push(actual);
        actual = x;
        seguir(camara);
      }
      function cortado(e) { return e.code === 'RED' || e.code === 'AUTH'; }
      /** Lo deja marcado para que el siguiente lo reemplace. Si ya alcanzó a entrar parte del siguiente, no se toca. */
      function marcar() { if (U.limpiarCodigo(imei.value) === estaba) imei.select(); }
      function dudar(codigo) {
        confirmarDudoso = codigo;
        msg.appendChild(U.aviso('adv', 'El IMEI ' + codigo + ' no pasa la verificación de dígitos. Revíselo; si está bien, presione Registrar de nuevo.'));
      }
      /** Aviso inmediato si el IMEI ya existe (antes de llenar lo demás). */
      function revisar(camara) {
        var x = actual, solito = !!(x.datos || prod.value.trim() || (pedido && (pedido.pedido() || pedido.esperar()))); // se mira ahora: si el producto apenas lo está escribiendo, no se registra con media palabra
        revisando = true; U.vaciar(msg); pintarFila();
        API.llamar('buscarImei', { imei: x.codigo }).then(function (eq) {
          revisando = x.corte = false;
          if (btn.guardando || U.limpiarCodigo(imei.value) !== x.codigo) { pintarFila(); return; } // ya tocó Registrar, o lo está cambiando
          if (eq) {
            U.pitido(true);
            msg.appendChild(U.aviso('error', 'Atención: el IMEI ' + x.codigo + ' ya está en ' + eq.bodega + ' (' + eq.producto + '). No se registra otra vez.'));
            actual = null; imei.select();
          } else if (U.validarCodigo(x.codigo).dudoso) { U.pitido(true); dudar(x.codigo); }
          else {
            if (camara) U.pitido(false);
            if (solito) { mandar(); return; }
            if (!prod.value.trim()) prod.focus();
          }
          pintarFila();
        }, function (e) { revisando = false; x.corte = cortado(e); U.pitido(true); msg.appendChild(U.aviso('error', e.message)); marcar(); pintarFila(); });
      }
      function datosEquipo() {
        if (solo && actual.datos) return actual.datos;
        var lector = !solo && delLector(), v = leido(imei.value, lector), espera = pedido && pedido.esperar();
        UI.falta(!v.ok, v.msg);
        if (lector && actual && actual.codigo !== v.codigo) { verificar(imei.value, true); return null; } // leyó otro con un lector que no da Enter
        if (!actual || actual.codigo !== v.codigo) actual = sacar(v.codigo);
        imei.value = estaba = v.codigo;
        if (v.dudoso && confirmarDudoso !== v.codigo) { dudar(v.codigo); return null; }
        if (espera) { // se escaneó antes de que llegara la lista: no se registra por fuera del pedido que ya estaba elegido
          btn.disabled = revisando = true;
          msg.appendChild(U.aviso('info', 'Buscando el pedido…'));
          espera.then(function () { btn.disabled = revisando = false; mandar(); });
          return null;
        }
        if (!prod.value.trim() && !(pedido && pedido.traba())) prod.focus();
        var ajeno = deOtro();
        actual.propio = ajeno ? '' : propio();
        return (actual.datos = armar(v.codigo, ajeno));
      }
      function noRegistrado(e) {
        actual.corte = actual.mandado = cortado(e);
        if (e.code === 'CONFLICT') actual = null; // ya está registrado: no falta
        else if (!cortado(e) && e.code !== 'INTERNAL') actual.datos = null; // algo de lo que se mandó no sirve: va con lo que corrijan
        U.pitido(true); marcar(); pintarFila();
        if (pedido && !cortado(e)) pedido.releer();
      }
      function registrado(eq) {
        var x = actual, linea = pedido && pedido.linea(), falta;
        eq = eq || { imei: x.codigo, producto: x.datos.producto_texto || prod.value.trim(), bodega: bod.options[bod.selectedIndex].text }; // quedó, pero la respuesta se perdió en la red
        U.pitido(false);
        falta = linea && linea.id === x.datos.pedido_linea_id ? ' ' + pedido.recibidos(1) : '';
        recepPrev = { producto: prod.value.trim(), capacidad: cap.value.trim(), color: color.value.trim(), procedencia: proc.value, bodega: bod.value, proveedor: prov ? prov.value : '', linea: pedido && pedido.linea() ? pedido.linea().id : '' };
        recibidos.unshift({ hora: U.ahoraISO().slice(11), imei: eq.imei, producto: eq.producto, bodega: eq.bodega });
        msg.appendChild(U.aviso('ok', 'Registrado: ' + eq.producto + ' (' + eq.imei + ') en ' + eq.bodega + '.' + falta + ' Escanee el siguiente.'));
        pintarRecibidos();
        if (eq.imei !== x.codigo) { x.datos = null; x.mandado = x.corte = false; imei.focus(); pintarFila(); return; } // se cortó, corrigió el código, y lo que había quedado era lo primero: el corregido sigue ahí, sin registrar
        actual = null;
        imei.value = sin(x.codigo, imei.value); // lo que alcanzó a leer o a escribir del que sigue no se borra
        if (propio() === x.propio) { bat.value = ''; nota.value = ''; if (costo) costo.limpiar(); }
        confirmarDudoso = estaba = '';
        imei.focus();
        seguir(false, imei.value);
      }
      imei.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); verificar(imei.value, delLector()); } });

      var lista = h('section', { class: 'card tabla' });
      function pintarRecibidos() {
        U.vaciar(lista).appendChild(h('h2', null, 'Recibidos en esta sesión · ' + recibidos.length));
        lista.appendChild(tabla([
          { t: 'Hora', v: function (x) { return x.hora; } },
          { t: 'Equipo', v: function (x) { return x.producto; }, prin: true },
          { t: 'IMEI', v: function (x) { return x.imei; }, cls: 'mono' },
          { t: 'Bodega', v: function (x) { return x.bodega; } }
        ], recibidos, { vacio: 'Aún no ha registrado equipos.' }));
      }
      pintarRecibidos();

      var campos = [campo('Producto (modelo)', prod), campo('Capacidad', cap), campo('Color', color), campo('Procedencia', proc), campo('Batería %', bat), campo('Bodega de llegada', bod)];
      if (prov) campos.push(campo('Proveedor', prov));
      campos.push(campo(ctx.admin ? 'Nota (la ve el asistente)' : 'Nota', nota));
      if (costo) campos.push(costo.nodo);
      root.appendChild(dl);
      if (pedido) root.appendChild(pedido.nodo);
      root.appendChild(h('div', { class: 'fila' },
        h('section', { class: 'card pila' }, h('h2', null, 'Escanear equipos del pedido'), caja, h('div', { class: 'botones-foto' }, btnSig, btnCam),
          campo('IMEI leído', imei), msg, zFila,
          h('div', { class: 'campos', onInput: function () { tecleo = Date.now(); } }, campos), btn,
          h('p', { class: 'nota' }, 'Se escanea uno por uno con la cámara, un lector USB/Bluetooth o a mano. Si el IMEI ya existe, el sistema avisa y no lo duplica. El producto, la bodega y la procedencia se conservan para el siguiente equipo.'),
          h('p', { class: 'nota' }, '¿Muchos equipos de la misma referencia? ', aLote, ': una foto por caja lee todos los códigos.')),
        lista));
      imei.focus();
      // Desde un conteo llega con ?imei=…&b=…: se encontró en la bodega y no está en el inventario
      if (ctx.params.imei) {
        imei.value = ctx.params.imei; if (ctx.params.b) bod.value = ctx.params.b;
        msg.appendChild(U.aviso('info', 'Revise el producto y los demás datos de este equipo y toque "Registrar equipo".'));
      }
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- RECEPCIÓN POR LOTE (misma referencia, solo cambian los datos de cada caja) ----------
  var sacarDelLote = null; // sacar() del último lote que se abrió: pudo salir y volver mientras se guardaba
  var CAMPOS_CAJA = [['imei', 'IMEI 1'], ['imei2', 'IMEI 2'], ['serie', 'Serial'], ['eid', 'EID'], ['upc', 'UPC']];
  S.lote = function (ctx) {
    cargando(ctx.root);
    return paraRecibir(ctx).then(function (r) {
      var porUpc = {};
      var guardado = U.store.get('lote') || {};
      var cab0 = guardado.cab || {};
      var unidades = guardado.unidades || [], de = U.store.get('quien');
      sacarDelLote = sacar;
      /** Ya quedaron registradas: salen del lote. Las que agregó mientras se guardaba, o después de un corte de internet, siguen ahí. */
      function sacar(van) {
        unidades = unidades.filter(function (u) { return van.indexOf(u.imei) < 0; });
        guardar();
        pintarLote();
      }
      var root = U.vaciar(ctx.root);

      // --- 1. Referencia del lote (se llena una vez) ---
      var dl = h('datalist', { id: 'jota-modelos' });
      var prod = h('input', { type: 'text', list: 'jota-modelos', placeholder: 'Ej.: IPHONE 18 PRO MAX', value: cab0.producto || recepPrev.producto, autocomplete: 'off' });
      var cap = h('input', { type: 'text', placeholder: 'Ej.: 256GB', value: cab0.capacidad || recepPrev.capacidad });
      var color = h('input', { type: 'text', placeholder: 'Ej.: GLACIER', value: cab0.color || recepPrev.color });
      var proc = h('select', null, Object.keys(U.PROC).map(function (k) { return h('option', { value: k, selected: (cab0.procedencia || recepPrev.procedencia) === k }, U.PROC[k]); }));
      var bat = h('input', { type: 'number', min: '0', max: '100', inputmode: 'numeric', placeholder: 'Opcional', value: cab0.bateria || '' });
      var bod = h('select');
      var nota = h('input', { type: 'text', placeholder: 'Opcional (va en todos)', value: cab0.nota || '' });
      var costo0 = typeof cab0.costo === 'object' && cab0.costo ? cab0.costo : { valor: U.num(cab0.costo) || null };
      var costo = ctx.admin && window.Compras ? Compras.campoCosto({ etiqueta: 'Costo por equipo (solo usted lo ve)', valor: costo0.valor, moneda: costo0.moneda, tasa: costo0.tasa, alCambiar: function () { guardar(); } }) : null;
      var prov = ctx.admin ? h('select', null, h('option', { value: '' }, 'Sin proveedor')) : null;
      function ponerListas(x, antes) {
        var modelos = {};
        x.equipos.forEach(function (e) {
          if (e.modelo) modelos[e.modelo] = 1; else if (e.producto) modelos[e.producto] = 1;
          if (e.upc && !porUpc[e.upc]) porUpc[e.upc] = e;
        });
        sugerir(dl, modelos); ponerOpciones(bod, x.bodegas, antes.bodega); if (prov) ponerOpciones(prov, x.proveedores, antes.proveedor);
      }
      ponerListas(r, { bodega: cab0.bodega || recepPrev.bodega, proveedor: cab0.proveedor || recepPrev.proveedor });
      ctx.ponerAlDia = function () { return paraRecibir(ctx).then(function (x) { ponerListas(x, {}); }); }; // la referencia y las cajas no se tocan
      var msgRef = h('div', { class: 'mensajes' });
      function cabecera() {
        return { producto: prod.value.trim(), capacidad: cap.value.trim(), color: color.value.trim(), procedencia: proc.value, bateria: bat.value, bodega: bod.value, nota: nota.value.trim(), costo: costo ? costo.guardar() : '', proveedor: prov ? prov.value : '', linea: lineaPed ? lineaPed.id : '' };
      }
      /** Una respuesta que llega tarde no escribe encima del lote que se abrió después, ni deja lo suyo (trae el costo) si ya entró otra persona. */
      function guardar() { if (sacarDelLote === sacar && U.store.get('quien') === de) U.store.set('lote', { cab: cabecera(), unidades: unidades }); }
      [prod, cap, color, proc, bat, bod, nota, prov].forEach(function (c) { if (c) c.addEventListener('change', guardar); });
      // De qué pedido es (opcional). Mientras carga la lista se conserva el que ya se había elegido para este lote.
      var lineaPed = cab0.linea ? { id: cab0.linea } : null;
      var pedido = !window.Compras ? null : Compras.elegirPedido(ctx, {
        pedido: ctx.params.p, linea: cab0.linea, campos: { producto: prod, capacidad: cap, color: color, proveedor: prov, costo: costo },
        alElegir: function (x) {
          var otro = !!x && unidades.length > 0 && cab0.linea !== x.linea.id;
          lineaPed = x ? x.linea : null;
          cab0.linea = lineaPed ? lineaPed.id : '';
          guardar();
          U.vaciar(msgRef);
          if (otro) msgRef.appendChild(U.aviso('adv', 'En el lote ya había ' + (unidades.length === 1 ? '1 equipo' : unidades.length + ' equipos') + ' sin registrar. Revise que sean de este pedido o toque "Vaciar lote".'));
          pintarLote();
        }
      });
      function referenciaPorUpc(upc) {
        var e = porUpc[upc];
        if (!e || prod.value.trim()) return;
        prod.value = e.modelo || e.producto; cap.value = e.capacidad || ''; color.value = e.color || '';
        guardar();
        U.vaciar(msgRef).appendChild(U.aviso('info', 'Referencia llenada por el UPC ' + upc + ' (ya se había recibido antes): ' + e.producto + '. Revísela.'));
      }

      // --- 2. Datos de cada caja ---
      var ins = {};
      CAMPOS_CAJA.forEach(function (c) {
        ins[c[0]] = h('input', { type: 'text', class: 'imei-input caja-' + c[0], autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': c[1], placeholder: c[0] === 'imei' ? 'IMEI 1 (o serial si no tiene)' : 'Opcional' });
      });
      var estadoCaja = h('div', { class: 'mensajes', 'aria-live': 'polite' });
      var auto = h('input', { type: 'checkbox', checked: cab0.auto === undefined ? true : cab0.auto });
      var vistaFoto = h('div', { class: 'vista-foto', hidden: true });
      function leerCaja() {
        var u = {};
        CAMPOS_CAJA.forEach(function (c) { u[c[0]] = U.limpiarCodigo(ins[c[0]].value); });
        return u;
      }
      function ponerCaja(u) {
        CAMPOS_CAJA.forEach(function (c) { ins[c[0]].value = u[c[0]] || ''; ins[c[0]].classList.toggle('falta', !u[c[0]]); });
      }
      function sinVista() { vistaFoto.hidden = true; U.vaciar(vistaFoto); }
      function limpiarCaja() { ponerCaja({}); CAMPOS_CAJA.forEach(function (c) { ins[c[0]].classList.remove('falta'); }); sinVista(); }
      var teclas = 0; // cuántas veces ha escrito la persona en los campos de la caja (o con el lector de pistola)
      CAMPOS_CAJA.forEach(function (c) { ins[c[0]].addEventListener('input', function () { teclas++; }); });
      // Lector USB/Bluetooth o escribir: Enter pasa al siguiente campo; si el código es de otro tipo, se acomoda solo.
      CAMPOS_CAJA.forEach(function (c, i) {
        ins[c[0]].addEventListener('keydown', function (ev) {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          var v = U.limpiarCodigo(ins[c[0]].value);
          if (v) {
            var k = Scanner.clasificar([{ texto: v, formato: '' }]);
            var destino = k.eid ? 'eid' : k.upc ? 'upc' : k.imei ? (c[0] === 'imei2' || (c[0] !== 'imei' && ins.imei.value) ? 'imei2' : 'imei') : k.serie ? 'serie' : c[0];
            if (destino === 'imei2' && !ins.imei.value) destino = 'imei';
            if (destino !== c[0]) { ins[c[0]].value = ''; ins[destino].value = destino === 'serie' ? k.serie : destino === 'upc' ? k.upc : v; }
            if (destino === 'upc') referenciaPorUpc(ins.upc.value);
          }
          var sig = CAMPOS_CAJA.filter(function (x) { return !ins[x[0]].value; })[0];
          if (sig && v) ins[sig[0]].focus(); else if (!sig) agregarCaja();
        });
      });

      function mismaCaja(a, b) {
        return ['imei', 'imei2', 'serie', 'eid'].some(function (k) {
          return a[k] && [b.imei, b.imei2, b.serie, b.eid].indexOf(a[k]) >= 0;
        });
      }
      /** Agrega lo que está en los campos o, si viene `leida`, lo que trajo una foto: ahí no se tocan los campos, que pueden tener otra caja a medio escribir. */
      function agregarCaja(desdeFoto, leida) {
        var u = leida || leerCaja(), limpiar = leida ? sinVista : limpiarCaja;
        U.vaciar(estadoCaja);
        if (!u.imei && u.serie) { u.imei = u.serie; }
        if (!u.imei) { estadoCaja.appendChild(U.aviso('error', 'Falta el IMEI 1 (o el serial si el equipo no tiene IMEI).')); ins.imei.focus(); return false; }
        var v = U.validarCodigo(u.imei);
        if (!v.ok) { estadoCaja.appendChild(U.aviso('error', 'IMEI 1: ' + v.msg)); ins.imei.focus(); return false; }
        if (u.imei2 && !/^\d{15}$/.test(u.imei2)) { estadoCaja.appendChild(U.aviso('error', 'El IMEI 2 debe tener 15 dígitos.')); ins.imei2.focus(); return false; }
        if (u.eid && !/^\d{32}$/.test(u.eid)) { estadoCaja.appendChild(U.aviso('error', 'El EID debe tener 32 dígitos.')); ins.eid.focus(); return false; }
        var rep = unidades.filter(function (x) { return mismaCaja(u, x); })[0];
        if (rep) { U.pitido(true); estadoCaja.appendChild(U.aviso('adv', 'Esa caja ya está en el lote (equipo ' + (unidades.indexOf(rep) + 1) + ', IMEI ' + rep.imei + '). No se agregó otra vez.')); limpiar(); return false; }
        var k = Scanner.clasificar([u.imei, u.imei2].filter(Boolean).map(function (t) { return { texto: t, formato: '' }; }));
        u.avisos = k.avisos.slice();
        var upc0 = (unidades.filter(function (x) { return x.upc; })[0] || {}).upc;
        if (u.upc && upc0 && u.upc !== upc0) u.avisos.push('UPC distinto al del lote (' + upc0 + '): puede ser otra referencia o color.');
        u.estado = 'revisando';
        unidades.push(u);
        guardar();
        U.pitido(false);
        if (u.upc) referenciaPorUpc(u.upc);
        estadoCaja.appendChild(U.aviso('ok', 'Equipo ' + unidades.length + ' agregado: IMEI ' + u.imei + (desdeFoto ? '. Tome la foto de la siguiente caja.' : '.')));
        limpiar();
        pintarLote();
        revisarCaja(u);
        if (!desdeFoto) ins.imei.focus();
        return true;
      }
      /** ¿Ya existe en el inventario? */
      function revisarCaja(u) {
        return API.llamar('buscarImei', { imei: u.imei }).then(function (eq) {
          var era = u.estado;
          if (unidades.indexOf(u) < 0) return; // ya no está en el lote
          u.estado = eq ? 'existe' : 'ok';
          if (eq && era !== 'existe') { u.avisos.push('Ya está registrado en ' + eq.bodega + ' (' + eq.producto + ').'); U.pitido(true); }
          guardar(); pintarLote();
        }, function () { if (u.estado === 'revisando') { u.estado = 'pendiente'; guardar(); pintarLote(); } });
      }

      function mostrarLectura(res, archivo) {
        U.vaciar(vistaFoto);
        vistaFoto.hidden = false;
        var url = URL.createObjectURL(archivo);
        var img = h('img', { src: url, alt: 'Foto de la etiqueta' });
        img.onload = function () { setTimeout(function () { URL.revokeObjectURL(url); }, 500); };
        vistaFoto.appendChild(img);
        vistaFoto.appendChild(h('p', { class: 'nota' }, 'Foto de ' + res.ancho + ' × ' + res.alto + ' px · ' + res.codigos.length + ' códigos leídos en ' + (res.ms / 1000).toFixed(1) + ' s'));
      }
      /** Lee la foto y llena los campos. Si mientras se leía la persona se puso a escribir otra caja, o son varias fotos (aparte), los campos no se tocan y queda en `leida`. */
      function procesarFoto(archivo, aparte) {
        var antes = teclas;
        return Scanner.leerFoto(archivo).then(function (res) {
          var k = Scanner.clasificar(res.codigos), leida = null;
          if (aparte || (teclas !== antes && CAMPOS_CAJA.some(function (c) { return ins[c[0]].value; }))) {
            leida = {};
            CAMPOS_CAJA.forEach(function (c) { leida[c[0]] = k[c[0]] || ''; });
          } else ponerCaja(k);
          if (!leida || aparte) mostrarLectura(res, archivo);
          var faltan = CAMPOS_CAJA.filter(function (c) { return !k[c[0]]; }).map(function (c) { return c[1]; });
          return { k: k, faltan: faltan, res: res, leida: leida };
        });
      }
      var btnFoto = h('button', { type: 'button', class: 'btn btn-pri btn-grande', 'data-foto': '1' }, 'Tomar foto de la etiqueta');
      var btnGaleria = h('button', { type: 'button', class: 'btn', 'data-galeria': '1' }, 'Elegir varias fotos');
      var progreso = h('div', { class: 'mensajes', 'aria-live': 'polite' });
      /** Leer una foto toma un momento. Si se demora, casi siempre es porque el lector todavía está bajando: se le dice que puede escribir los datos. */
      function leyendo(zona, texto) {
        U.vaciar(zona).appendChild(U.aviso('info', texto));
        return setTimeout(function () { U.vaciar(zona).appendChild(U.aviso('adv', texto + ' Se está demorando: si el internet está lento, todavía está bajando el lector de códigos. Puede esperar o escribir los datos.')); }, 12000);
      }
      /** Los errores técnicos del lector vienen en inglés y no le sirven a nadie: solo pasan los de la app. */
      function porQueNo(e) { return /^No se pudo/.test(e && e.message) ? e.message : 'No se pudo leer la foto. Revise el internet y tómela otra vez; si sigue igual, cierre la app y vuelva a abrirla, o escriba los datos.'; }
      btnFoto.addEventListener('click', function () {
        Scanner.tomarFotos(false).then(function (fs) {
          if (!fs.length) return;
          btnFoto.disabled = true;
          var demora = leyendo(estadoCaja, 'Leyendo los códigos de la foto…');
          procesarFoto(fs[0]).then(function (x) {
            clearTimeout(demora);
            btnFoto.disabled = false;
            U.vaciar(estadoCaja);
            if (!x.k.imei && !x.k.serie) { U.pitido(true); estadoCaja.appendChild(U.aviso('error', 'No se leyó ningún IMEI ni serial. Tome la foto más cerca, con buena luz y sin reflejos, o escríbalos.')); return; }
            x.k.avisos.forEach(function (a) { estadoCaja.appendChild(U.aviso('adv', a)); });
            var listos = x.k.imei && (x.k.serie || x.k.imei2);
            if (auto.checked && listos && !x.k.avisos.length) agregarCaja(true, x.leida);
            else if (x.leida) estadoCaja.appendChild(U.aviso('adv', 'La foto se terminó de leer cuando usted ya estaba escribiendo: no se usó, para no borrarle lo escrito. Agregue este equipo y tómela otra vez.'));
            else estadoCaja.appendChild(U.aviso(x.faltan.length ? 'adv' : 'ok', (x.faltan.length ? 'No se leyó: ' + x.faltan.join(', ') + '. Puede escribirlo, ' : 'Se leyeron todos los datos. ') + 'Revise y presione "Agregar al lote".'));
          }, function (e) { clearTimeout(demora); btnFoto.disabled = false; U.vaciar(estadoCaja).appendChild(U.aviso('error', porQueNo(e))); });
        });
      });
      /** ¿A esta caja le falta el IMEI? Si es un iPhone, o si las otras del lote lo tienen (Mac, Watch y iPad de Wi-Fi entran con el serial). */
      function faltaImei(k) { return !k.imei && (/iphone/i.test(prod.value) || unidades.some(function (u) { return /^\d{15}$/.test(u.imei); })); }
      btnGaleria.addEventListener('click', function () {
        Scanner.tomarFotos(true).then(function (fs) {
          if (!fs.length) return;
          btnGaleria.disabled = btnFoto.disabled = true;
          var bien = 0, revisar = [], soloSerial = [];
          fs.reduce(function (pr, f, i) {
            return pr.then(function () {
              var demora = leyendo(progreso, 'Leyendo foto ' + (i + 1) + ' de ' + fs.length + '…');
              return procesarFoto(f, true).then(function (x) {
                clearTimeout(demora);
                if (!x.k.imei && x.k.serie && !x.k.avisos.length) soloSerial.push(x.k); // se decide al final, cuando ya se sabe cómo son las demás
                else if (x.k.imei && !x.k.avisos.length && agregarCaja(true, x.leida)) bien++;
                else revisar.push((f.name || 'foto ' + (i + 1)) + (x.k.imei || x.k.serie ? ' (' + (x.k.imei || x.k.serie) + ': ' + (x.k.avisos.join(' ') || 'repetida') + ')' : ' (sin IMEI ni serial)'));
              }, function (e) { clearTimeout(demora); revisar.push((f.name || 'foto ' + (i + 1)) + (/^No se pudo abrir/.test(e && e.message) ? ' (no se pudo abrir)' : ' (no se pudo leer: revise el internet)')); });
            });
          }, Promise.resolve()).then(function () {
            soloSerial.forEach(function (k) {
              if (faltaImei(k)) { revisar.push('serial ' + k.serie + ' (no se leyó el IMEI)'); return; }
              ponerCaja(k);
              if (agregarCaja(true)) bien++; else revisar.push('serial ' + k.serie + ' (repetida)');
            });
            btnGaleria.disabled = btnFoto.disabled = false;
            sinVista();
            U.vaciar(estadoCaja);
            U.vaciar(progreso).appendChild(U.aviso(revisar.length ? 'adv' : 'ok', 'Fotos leídas: ' + fs.length + '. Agregadas al lote: ' + bien + '.' + (revisar.length ? ' Para revisar a mano: ' + revisar.join(' · ') : '')));
          });
        });
      });
      var btnCambiar = h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { var a = ins.imei.value; ins.imei.value = ins.imei2.value; ins.imei2.value = a; } }, 'Intercambiar IMEI 1 y 2');
      var btnAgregar = h('button', { type: 'button', class: 'btn btn-pri', 'data-agregar': '1', onClick: function () { agregarCaja(false); } }, 'Agregar al lote');
      var btnLimpiar = h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { limpiarCaja(); U.vaciar(estadoCaja); } }, 'Limpiar');
      auto.addEventListener('change', function () { cab0.auto = auto.checked; guardar(); });

      // --- 3. El lote ---
      var zonaLote = h('section', { class: 'card tabla' });
      var msgLote = h('div', { class: 'mensajes', 'aria-live': 'assertive' });
      var pregunta = '', enviadas = [], enDuda = null; // enviadas: los IMEI que van en el lote que se está guardando; mientras tanto se pueden seguir leyendo cajas. enDuda: los del primer intento del que no se supo si quedó
      var btnRegistrar = UI.botonGuardar('Registrar lote', { accion: 'recibirLote', clase: 'btn-pri btn-grande', msg: msgLote, quieto: function () { return pedido ? [pedido.nodo] : []; }, datos: datosLote, antes: function () { return U.confirmar('Registrar lote', pregunta, 'Sí, registrar', false, true); /* solo pregunta por lo que se escribió: no hay nada que esperar */ },
        alGuardar: loteRegistrado, alFallar: function (e) { U.pitido(true); pintarLote(); if (e.code === 'RED' || e.code === 'AUTH') { enDuda = enDuda || enviadas; return; } enDuda = null; unidades.forEach(revisarCaja); if (pedido) pedido.releer(); } }); // si otra persona ya registró alguno, se marca cuál
      btnRegistrar.setAttribute('data-registrar-lote', '1');
      function pintarLote() {
        U.vaciar(zonaLote);
        var malos = unidades.filter(function (u) { return u.estado === 'existe'; }).length;
        var sobran = lineaPed && lineaPed.faltan !== undefined ? Math.max(unidades.length - lineaPed.faltan, 0) : 0;
        zonaLote.appendChild(h('div', { class: 'tit-exportar' }, h('h2', null, 'Lote · ' + unidades.length + (unidades.length === 1 ? ' equipo' : ' equipos')),
          unidades.length ? h('button', { type: 'button', class: 'btn btn-peq', onClick: function () {
            U.confirmar('Vaciar el lote', '¿Quitar los ' + unidades.length + ' equipos de la lista? No se ha registrado nada todavía.', 'Sí, vaciar', true, true).then(function (si) { if (si) { unidades = []; guardar(); pintarLote(); } });
          } }, 'Vaciar lote') : null));
        zonaLote.appendChild(tabla([
          { t: '#', v: function (u) { return String(unidades.indexOf(u) + 1); }, n: true },
          { t: 'IMEI 1', v: function (u) { return u.imei; }, cls: 'mono', prin: true },
          { t: 'IMEI 2', v: function (u) { return u.imei2; }, cls: 'mono' },
          { t: 'Serial', v: function (u) { return u.serie; }, cls: 'mono' },
          { t: 'EID', v: function (u) { return u.eid ? '…' + u.eid.slice(-8) : ''; }, cls: 'mono' },
          { t: 'UPC', v: function (u) { return u.upc; }, cls: 'mono' },
          { t: 'Revisión', v: function (u) {
            var largo = function (n) { n.classList.add('largo'); return n; };
            if (u.estado === 'existe') return largo(U.sem('rojo', u.avisos[u.avisos.length - 1]));
            if (u.avisos && u.avisos.length) return largo(U.sem('amarillo', u.avisos.join(' ')));
            if (u.estado === 'pendiente') return h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Revisar ' + u.imei + ' otra vez', onClick: function () { u.estado = 'revisando'; pintarLote(); revisarCaja(u); } }, 'Sin revisar · Reintentar');
            return u.estado === 'revisando' ? 'Revisando…' : U.sem('verde', 'Listo');
          } },
          { t: '', v: function (u) { return h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Quitar ' + u.imei, onClick: function () { unidades = unidades.filter(function (x) { return x !== u; }); guardar(); pintarLote(); } }, 'Quitar'); } }
        ], unidades, { vacio: 'Aún no hay equipos en el lote. Tome la foto de la etiqueta de la primera caja.' }));
        if (!btnRegistrar.guardando) btnRegistrar.disabled = !unidades.length || malos > 0 || sobran > 0;
        btnRegistrar.decir(unidades.length ? 'Registrar lote · ' + unidades.length + (unidades.length === 1 ? ' equipo' : ' equipos') : 'Registrar lote');
        zonaLote.appendChild(h('div', { class: 'pila', style: 'padding:10px 8px' }, btnRegistrar, msgLote,
          malos ? U.aviso('error', 'Quite los equipos marcados en rojo (ya están registrados) para poder registrar el lote.') : null,
          sobran ? U.aviso('error', 'Del pedido solo ' + (lineaPed.faltan === 1 ? 'falta 1' : 'faltan ' + lineaPed.faltan) + ' y en el lote hay ' + unidades.length + '. Registre primero los del pedido y deje ' + (sobran === 1 ? 'el que sobra' : 'los ' + sobran + ' que sobran') + ' para otro lote.') : null));
      }
      function datosLote() {
        var c = cabecera();
        var espera = pedido && pedido.esperar(), traba = pedido ? pedido.traba() : '', ped = pedido ? pedido.pedido() : null, linea = pedido ? pedido.linea() : null;
        if (espera) { btnRegistrar.disabled = true; msgLote.appendChild(U.aviso('info', 'Buscando el pedido…')); espera.then(function () { pintarLote(); btnRegistrar.click(); }); return null; }
        UI.falta(traba, traba);
        var costoLote = costo && !linea ? costo.datos() : {};
        enviadas = unidades.map(function (u) { return u.imei; });
        if (!c.producto) { prod.focus(); UI.falta(true, 'Escriba el producto (la referencia del lote) arriba.'); }
        UI.falta(!c.bodega, 'Elija la bodega de llegada.');
        var data = { procedencia: c.procedencia, bodega_id: c.bodega, nota: c.nota,
          unidades: unidades.map(function (u) { return { imei: u.imei, imei2: u.imei2, serie: u.serie, eid: u.eid, upc: u.upc }; }) };
        if (c.bateria !== '') data.bateria_pct = Number(c.bateria);
        if (linea) data.pedido_linea_id = linea.id; // el producto, el proveedor y el costo los pone el servidor
        else { Object.assign(data, { producto_texto: c.producto, capacidad: c.capacidad, color: c.color }, costoLote); if (c.proveedor) data.proveedor_id = c.proveedor; }
        pregunta = (unidades.length === 1 ? 'Se registra 1 equipo: ' : 'Se registran ' + unidades.length + ' equipos: ') + [c.producto, c.capacidad, c.color].filter(Boolean).join(' ') + ' (' + U.PROC[c.procedencia] + ') en ' + bod.options[bod.selectedIndex].text + (linea ? ', del pedido ' + ped.numero : costo && costo.texto() ? ', costo ' + costo.texto() + ' cada uno' : '') + '.' + (unidades.length > 1 ? ' Se guardan todos o ninguno.' : '');
        return data;
      }
      function loteRegistrado(res) {
        var van = res ? res.equipos.map(function (e) { return String(e.imei); }) : enDuda || enviadas, c = cabecera(), falta = pedido && pedido.linea() ? ' ' + pedido.recibidos(van.length) : '';
        enDuda = null;
        U.pitido(false);
        recepPrev = { producto: c.producto, capacidad: c.capacidad, color: c.color, procedencia: c.procedencia, bodega: c.bodega, proveedor: c.proveedor, linea: lineaPed ? lineaPed.id : '' };
        sacarDelLote(van);
        res.equipos.forEach(function (eq) { recibidos.unshift({ hora: U.ahoraISO().slice(11), imei: eq.imei, producto: eq.producto, bodega: eq.bodega }); if (eq.upc && !porUpc[eq.upc]) porUpc[eq.upc] = eq; });
        pintarRecibidos();
        U.vaciar(estadoCaja);
        msgLote.appendChild(U.aviso('ok', 'Listo: ' + (res.cantidad === 1 ? res.producto + ' quedó registrado en ' : res.cantidad + ' equipos ' + res.producto + ' quedaron registrados en ') + res.bodega + '.' + falta));
        if (unidades.length) msgLote.appendChild(U.aviso('info', (unidades.length === 1 ? 'El que agregó después queda' : 'Los ' + unidades.length + ' que agregó después quedan') + ' en el lote, sin registrar todavía.'));
      }

      var lista = h('section', { class: 'card tabla' });
      function pintarRecibidos() {
        U.vaciar(lista).appendChild(h('h2', null, 'Recibidos en esta sesión · ' + recibidos.length));
        lista.appendChild(tabla([
          { t: 'Hora', v: function (x) { return x.hora; } },
          { t: 'Equipo', v: function (x) { return x.producto; }, prin: true },
          { t: 'IMEI', v: function (x) { return x.imei; }, cls: 'mono' },
          { t: 'Bodega', v: function (x) { return x.bodega; } }
        ], recibidos, { vacio: 'Aún no ha registrado equipos.' }));
      }

      var camposRef = [campo('Producto (modelo)', prod), campo('Capacidad', cap), campo('Color', color), campo('Procedencia', proc), campo('Batería % (todos)', bat), campo('Bodega de llegada', bod)];
      if (prov) camposRef.push(campo('Proveedor', prov));
      camposRef.push(campo(ctx.admin ? 'Nota (la ve el asistente)' : 'Nota', nota));
      if (costo) camposRef.push(costo.nodo);
      root.appendChild(dl);
      if (pedido) root.appendChild(pedido.nodo);
      root.appendChild(h('section', { class: 'card pila' }, h('h2', null, '1. Referencia del lote (igual para todos)'), h('div', { class: 'campos' }, camposRef), msgRef));
      root.appendChild(h('div', { class: 'fila' },
        h('section', { class: 'card pila' }, h('h2', null, '2. Cada caja: foto de la etiqueta'),
          h('div', { class: 'botones-foto' }, btnFoto, btnGaleria), progreso,
          h('p', { class: 'nota' }, 'La foto se toma con la cámara del teléfono a su máxima resolución y se leen todos los códigos a la vez: EID, serial, IMEI 1, IMEI 2 y UPC. Con "Elegir varias fotos" puede tomar primero las fotos de las 20 cajas y leerlas todas juntas.'),
          vistaFoto,
          h('div', { class: 'campos campos-caja' }, CAMPOS_CAJA.map(function (c) { return campo(c[1], ins[c[0]]); })),
          h('div', { class: 'con-boton', style: 'flex-wrap:wrap' }, btnAgregar, btnCambiar, btnLimpiar),
          h('label', { class: 'check' }, auto, ' Agregar solo, sin preguntar, cuando la foto trae IMEI y serial'),
          estadoCaja),
        zonaLote));
      root.appendChild(lista);
      unidades.forEach(function (u) { if (u.estado === 'revisando' || u.estado === 'pendiente') { u.estado = 'revisando'; revisarCaja(u); } }); // quedaron a medias al salir
      pintarLote();
      pintarRecibidos();
      // Prepara el lector mientras el usuario llena la referencia.
      Scanner.cargarLectorFoto().catch(function () { /* se reintenta al tomar la foto */ });
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- BITÁCORA (admin) ----------
  S.bitacora = function (ctx) {
    var st = { usuario: ctx.params.u || '', desde: ctx.params.desde || '', hasta: ctx.params.hasta || '', texto: ctx.params.q || '' }, lista = null, turno = 0, TOPE = 500, TANDA = 50, ver = TANDA; // lista: null mientras llega la de este filtro
    var root = U.vaciar(ctx.root), zona = h('section', { class: 'card tabla' });
    var usu = h('select', null, h('option', { value: '' }, 'Todos'));
    function personas() {
      return API.llamar('listarUsuarios').then(function (l) {
        ponerOpciones(usu, l.map(function (u) { return { id: u.email, nombre: u.nombre || u.email }; }));
        usu.value = st.usuario;
      }, function () { /* sin la lista, la bitácora se ve igual */ });
    }
    var desde = h('input', { type: 'date', value: st.desde }), hasta = h('input', { type: 'date', value: st.hasta });
    var busca = h('input', { type: 'search', placeholder: 'Factura, cliente, IMEI, acción…', autocomplete: 'off', value: st.texto });
    usu.addEventListener('change', function () { st.usuario = usu.value; cargar(); });
    desde.addEventListener('change', function () { st.desde = desde.value; cargar(); });
    hasta.addEventListener('change', function () { st.hasta = hasta.value; cargar(); });
    var reloj = null;
    busca.addEventListener('input', function () { clearTimeout(reloj); reloj = setTimeout(function () { st.texto = busca.value; ver = TANDA; pintar(); }, 200); });
    root.appendChild(h('div', { class: 'campos' }, campo('Usuario', usu), campo('Desde', desde), campo('Hasta', hasta), campo('Buscar', busca)));
    root.appendChild(zona);
    function visibles() {
      var partes = UI.norm(st.texto).split(' ').filter(Boolean);
      return (lista || []).filter(function (b) { var t = UI.norm([b.nombre, b.accion_texto, b.sobre, b.detalle].join(' ')); return partes.every(function (p) { return t.indexOf(p) >= 0; }); });
    }
    function pintar() {
      if (!lista) return;
      var l = visibles();
      U.vaciar(zona).appendChild(titulo(l.length === 1 ? '1 cambio' : l.length + ' cambios', 'bitacora', function () { return [hojaBitacora(visibles())]; }));
      zona.appendChild(tabla([
        { t: 'Cuándo', v: function (b) { return U.fecha(b.fecha); } },
        { t: 'Quién', v: function (b) { return b.nombre || b.usuario; } },
        { t: 'Qué hizo', v: function (b) { return b.accion_texto || b.accion; }, prin: true },
        { t: 'En qué', v: function (b) { return b.sobre || ''; } },
        { t: 'Detalle', v: function (b) { return b.detalle; }, cls: 'bit-det' }
      ], l.slice(0, ver), { vacio: lista.length ? 'Ningún cambio coincide con lo que escribió.' : 'No hay cambios con ese filtro.' }));
      if (l.length > ver) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { ver += TANDA; pintar(); } }, 'Ver más (' + (l.length - ver) + ')')));
      zona.appendChild(h('p', { class: 'nota' }, (lista.length >= TOPE ? 'Se muestran los ' + TOPE + ' cambios más recientes: para ver otros, ponga fechas. ' : '') + 'Cada cambio queda guardado y no se puede borrar desde la app.'));
    }
    function cargar() {
      lista = null; ver = TANDA; // lo del filtro anterior no se queda a la vista bajo el de ahora
      U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      return traer();
    }
    function traer() {
      var mio = ++turno, d = { limite: TOPE };
      ['usuario', 'desde', 'hasta'].forEach(function (k) { if (st[k]) d[k] = st[k]; });
      return API.llamar('getBitacora', d).then(function (l) { if (mio !== turno) return; lista = l || []; pintar(); }, function (e) {
        if (mio !== turno || lista) return; // con la lista a la vista, arriba ya dice que no llegó
        U.vaciar(zona).appendChild(h('div', { class: 'pila', style: 'padding:10px' }, U.aviso('error', e.message), h('div', null, h('button', { type: 'button', class: 'btn', onClick: cargar }, 'Intentar de nuevo'))));
      });
    }
    ctx.releer = function () { return Promise.all([traer(), personas()]); };
    return Promise.all([cargar(), personas()]);
  };

  // ---------- AVISOS (admin): lo que hizo el asistente ----------
  var TIPO_AVISO = { recepcion: 'Recepción', servicio: 'Servicio técnico' };
  /** Abre lo que cuenta cada aviso, por la tabla a la que apunta. */
  var VER_AVISO = {
    abonos: function (ctx, n) { Abonos.abrir(ctx, n.ref_id, {}); },
    ventas: function (ctx, n) { Facturas.abrir(ctx, n.ref_id, {}); },
    equipos: function (ctx, n) { Equipos.ficha(ctx, { id: n.ref_id }); }, // si fueron varios, el primero
    consignaciones: function (ctx, n) { Docs.abrir(ctx, { tipo: 'consignacion', id: n.ref_id }); }, // la entrega, con lo que ya se vendió o se devolvió de ella
    conteos: function (ctx, n) { ctx.ir('inventario', 'contar', { c: n.ref_id }); },
    terceros: function (ctx, n) {
      var t = /^TE-/.test(n.ref_id) ? n.ref_id : ''; // los datos de varios a la vez no apuntan a uno solo ("3 fichas"): se abre la lista
      if (n.tipo === 'proveedor') ctx.ir('compras', 'proveedores', { t: t }); else ctx.ir('ventas', 'clientes', { t: t });
    },
    /** Lo que se le negó al asistente no es de ninguna tabla: el detalle está en la bitácora de ese día. */
    permiso: function (ctx, n) { var dia = String(n.fecha).slice(0, 10); ctx.ir('control', 'bitacora', { desde: dia, hasta: dia, q: 'sin permiso' }); }
  };
  S.avisos = function (ctx) {
    var TANDA = 40;
    cargando(ctx.root);
    return API.llamar('getNotificaciones').then(function (l) {
      var ver = TANDA, cuenta = h('h2', { style: 'margin:0' }), lista = h('div', { class: 'rs-lista avi-lista' }), todas = h('button', { type: 'button', class: 'btn btn-pri', 'data-accion': 'leidas', onClick: function () { todas.disabled = true; marcar(nuevas()); } }, 'Marcar todos como leídos');
      function nuevas() { return l.filter(function (n) { return !n.leida; }); }
      /** Se ven leídos de una vez; si no se pudo guardar, vuelven a quedar como estaban. */
      function marcar(cuales) {
        if (!cuales.length) return;
        cuales.forEach(function (n) { n.leida = true; });
        pintar();
        API.llamar('marcarLeidas', { ids: cuales.map(function (n) { return n.id; }) }).then(function () { ctx.limpiarAvisos(); ctx.refrescarCampana(); }, function (e) { cuales.forEach(function (n) { n.leida = false; }); pintar(); ctx.avisar('error', e.message); });
      }
      function fila(n) {
        var abrir = VER_AVISO[n.ref_tipo || n.tipo], tipo = TIPO_AVISO[n.tipo] || String(n.tipo || '').charAt(0).toUpperCase() + String(n.tipo || '').slice(1);
        return h('button', { type: 'button', class: 'rs-item avi' + (n.leida ? '' : ' nuevo'), 'data-aviso': n.id, onClick: function () { if (!n.leida) marcar([n]); if (abrir) abrir(ctx, n); } },
          h('span', { class: 'rs-item-t' }, h('span', { class: 'avi-txt' }, n.mensaje), h('small', null, n.leida ? null : U.sem('info', 'Nuevo'), [U.fecha(n.fecha), tipo].filter(Boolean).join(' · '))),
          abrir ? h('span', { class: 'rs-flecha', 'aria-hidden': 'true' }, '›') : null);
      }
      function pintar() {
        var n = nuevas().length;
        cuenta.textContent = n ? n + (n === 1 ? ' aviso sin leer' : ' avisos sin leer') : l.length ? 'Ya leyó todos los avisos' : 'No hay avisos';
        todas.hidden = !n; todas.disabled = false;
        U.vaciar(lista);
        l.slice(0, ver).forEach(function (x) { lista.appendChild(fila(x)); });
        if (!l.length) lista.appendChild(h('p', { class: 'vacio' }, 'Aquí aparece lo que haga el asistente: ventas, abonos, recepciones, traslados y cambios de datos.'));
        if (l.length > ver) lista.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { ver += TANDA; pintar(); } }, 'Ver más (' + (l.length - ver) + ')')));
      }
      l = l || [];
      pintar();
      U.vaciar(ctx.root).appendChild(h('section', { class: 'card pila' }, h('div', { class: 'avi-cab' }, cuenta, todas), lista,
        h('p', { class: 'nota' }, 'Toque un aviso para ver de qué se trata. También llegan juntos por correo cada 15 minutos, si está activado en Control › Parámetros.')));
    }, function (e) { fallo(ctx, e); });
  };

  /* Piezas que usan las pantallas de modulos/*.js */
  var ui = {
    cargando: cargando, fallo: fallo, tabla: tabla, tarjetaTasa: tarjetaTasa, kpi: kpi, campo: campo, ponerOpciones: ponerOpciones, desmarcados: desmarcados, DE_ANTES: DE_ANTES, titulo: titulo, btnExportar: btnExportar, campoImei: campoImei,
    buscarYMostrar: buscarYMostrar, bodegas: bodegas, esConsig: esConsig, colorNorm: colorNorm, fichaModelo: fichaModelo, puntoColor: puntoColor, diasDesde: diasDesde, tituloPalabras: tituloPalabras, nv: nv, semTxt: semTxt, semDe: semDe, fmtTasa: fmtTasa,
    hojaEquipos: hojaEquipos, hojaClientes: hojaClientes, hojaFacturas: hojaFacturas, hojaConsignaciones: hojaConsignaciones
  };

  window.Pantallas = { S: S, ui: ui, limpiarSesion: function () { hechosTraslado = []; recibidos = []; recepPrev = recepVacia(); } };
})();
