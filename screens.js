/* Pantallas de la fase 1. Cada pantalla recibe ctx = {root, admin, usuario, sec, op, params, ir(sec, op, params), avisar(tipo, texto), limpiarAvisos()}.
 * Regla: el asistente nunca ve columnas de costo (el backend ya las filtra; aquí tampoco se pintan). */
(function () {
  'use strict';
  var h = U.h;
  var cache = { bodegas: null, terceros: {} };

  function invalidar() { cache.bodegas = null; }
  function bodegas() {
    if (cache.bodegas) return Promise.resolve(cache.bodegas);
    return API.llamar('listarBodegas').then(function (l) {
      cache.bodegas = (l || []).filter(function (b) { return !(b.activa === false || b.activa === 'FALSE'); });
      return cache.bodegas;
    });
  }
  function terceros(tipo) {
    if (cache.terceros[tipo]) return Promise.resolve(cache.terceros[tipo]);
    return API.llamar('listarTerceros', tipo ? { tipo: tipo } : {}).then(function (l) { cache.terceros[tipo] = l || []; return cache.terceros[tipo]; });
  }
  function esConsig(b) { return String(b.tipo || '').toLowerCase().indexOf('consig') === 0; }

  function cargando(root) { U.vaciar(root).appendChild(h('div', { class: 'card vacio' }, 'Cargando…')); }
  function fallo(ctx, e) {
    U.vaciar(ctx.root).appendChild(h('div', { class: 'card pila' }, U.aviso('error', e.message || 'Ocurrió un error.'),
      h('div', null, h('button', { type: 'button', class: 'btn', onClick: function () { ctx.recargar(); } }, 'Intentar de nuevo'))));
  }

  /** Tabla que en el celular se vuelve tarjetas. cols: [{t, v(row)->nodo|texto, n (número), prin (título en celular), cls}] */
  function tabla(cols, filas, opts) {
    opts = opts || {};
    var thead = h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { scope: 'col', class: c.n ? 'n' : null }, c.t); })));
    var tbody = h('tbody');
    if (!filas.length) tbody.appendChild(h('tr', null, h('td', { colspan: cols.length, class: 'vacio' }, opts.vacio || 'No hay datos.')));
    filas.forEach(function (f) {
      var tr = h('tr', { class: (opts.clic ? 'clic ' : '') + (opts.claseFila ? opts.claseFila(f) : '') });
      if (opts.clic) {
        tr.addEventListener('click', function (ev) { if (ev.target.closest('button,a,select,input')) return; opts.clic(f); });
        tr.tabIndex = 0;
        tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') opts.clic(f); });
      }
      cols.forEach(function (c) {
        var v = c.v(f);
        tr.appendChild(h('td', { 'data-l': c.t, class: [c.n ? 'n' : '', c.prin ? 'prin' : '', c.cls || ''].join(' ').trim() || null }, v === null || v === undefined || v === '' ? '—' : v));
      });
      tbody.appendChild(tr);
    });
    var t = h('table', { class: opts.compacta ? 't' : 't resp' }, thead, tbody);
    if (opts.pie) t.appendChild(h('tfoot', null, h('tr', null, opts.pie.map(function (x, i) { return h('td', { class: cols[i] && cols[i].n ? 'n' : null, 'data-l': cols[i] ? cols[i].t : '' }, x); }))));
    return t;
  }
  function kpi(label, valor, nota) {
    return h('div', { class: 'kpi' }, h('div', { class: 'l' }, label), h('div', { class: 'v' }, valor), nota ? h('div', { class: 'n' }, nota) : null);
  }
  function campo(etiqueta, control) { return h('label', { class: 'campo' }, etiqueta, control); }
  /** Exportar a Excel. armar() → [{nombre, encabezados, filas}] con números sin formato. */
  var SEM_TXT = { rojo: 'Rojo', amarillo: 'Amarillo', verde: 'Al día' };
  var NOMBRES_USU = { 'imaxxcell880@gmail.com': 'Administrador', 'cfcordoba15@gmail.com': 'Asistente', 'davidpar146@gmail.com': 'Admin davidpar146' };
  function semTxt(s) { return SEM_TXT[s] || s || ''; }
  function nv(v) { return v === null || v === undefined || v === '' ? '' : (isNaN(Number(v)) ? v : Number(v)); }
  function btnExportar(base, armar) {
    return h('button', { type: 'button', class: 'btn btn-peq', 'data-exportar': base, onClick: function () {
      try { XLSX_JOTA.descargar('JOTA_' + base + '_' + U.hoyISO() + '.xlsx', armar()); }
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
  function hojaBitacora(lista, NOM) {
    return { nombre: 'Bitácora', encabezados: ['Cuándo', 'Usuario', 'Acción', 'Tabla', 'Referencia', 'Detalle'],
      filas: lista.map(function (b) { return [b.fecha, NOM[b.usuario] || b.usuario, b.accion, b.tabla, String(b.ref_id || ''), b.detalle || '']; }) };
  }
  function semDe(n) { return n === 'rojo' ? 'rojo' : n === 'amarillo' ? 'amarillo' : n === 'verde' ? 'verde' : 'info'; }

  /** Campo de IMEI con botón de cámara. alListo(codigo) al presionar Enter / Buscar / escanear. */
  function campoImei(etiqueta, valor, alListo, textoBoton) {
    var inp = h('input', { type: 'text', class: 'imei-input', inputmode: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'IMEI o serie', value: valor || '', 'aria-label': etiqueta });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); alListo(inp.value); } });
    var cam = h('button', { type: 'button', class: 'btn', 'aria-label': 'Escanear con la cámara', onClick: function () {
      Scanner.leerUno('Escanear IMEI').then(function (c) { if (c) { inp.value = c; alListo(c); } });
    } }, 'Cámara');
    var bus = textoBoton ? h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { alListo(inp.value); } }, textoBoton) : null;
    var nodo = h('div', { class: 'con-boton', style: 'flex-wrap:wrap' }, h('label', { class: 'campo', style: 'flex:1 1 220px' }, etiqueta, inp), cam, bus);
    return { nodo: nodo, input: inp };
  }

  // ---------- Ficha de equipo ----------
  function abrirFicha(ctx, eq) {
    var m = U.modal('Equipo ' + eq.imei);
    var datos = [
      ['Producto', eq.producto], ['IMEI / serie', eq.imei], ['Ubicación', eq.bodega], ['Estado', U.estadoTxt(eq.estado)],
      ['Procedencia', U.procTxt(eq.procedencia)], ['Batería', eq.bateria_pct !== null && eq.bateria_pct !== undefined && eq.bateria_pct !== '' ? eq.bateria_pct + ' %' : '—'],
      ['Ingreso', U.fecha(eq.fecha_ingreso)]
    ];
    if (ctx.admin) datos.push(['Costo total', eq.costo_total ? U.cop(eq.costo_total) : 'Sin costo cargado']);
    m.cuerpo.appendChild(h('dl', { class: 'ficha', style: 'margin:0' }, datos.map(function (d) { return h('div', null, h('dt', null, d[0]), h('dd', null, d[1] || '—')); })));
    m.cuerpo.appendChild(h('h3', { style: 'margin:4px 0 0;font-size:15px' }, 'Historial de movimientos'));
    var movs = eq.movimientos || [];
    m.cuerpo.appendChild(h('div', { style: 'overflow-x:auto' }, tabla([
      { t: 'Fecha', v: function (x) { return U.fecha(x.fecha); }, prin: true },
      { t: 'Movimiento', v: function (x) { return U.movTxt(x.tipo); } },
      { t: 'Desde', v: function (x) { return x.origen; } },
      { t: 'Hacia', v: function (x) { return x.destino; } },
      { t: 'Usuario', v: function (x) { return x.usuario; } }
    ], movs, { vacio: 'Sin movimientos registrados.' })));
    if (eq.estado !== 'vendido' && eq.estado !== 'anulado') {
      m.pie.appendChild(h('button', { type: 'button', class: 'btn btn-pri', onClick: function () { m.cerrar(); ctx.ir('inventario', 'trasladar', { imei: eq.imei }); } }, 'Trasladar este equipo'));
    }
  }
  function buscarYMostrar(ctx, codigo, zonaMsg) {
    var v = U.validarCodigo(codigo);
    U.vaciar(zonaMsg);
    if (!v.ok) { zonaMsg.appendChild(U.aviso('error', v.msg)); return Promise.resolve(); }
    return API.llamar('buscarImei', { imei: v.codigo }).then(function (eq) {
      if (!eq) { zonaMsg.appendChild(U.aviso('adv', 'No hay ningún equipo con el IMEI ' + v.codigo + '.')); return; }
      abrirFicha(ctx, eq);
    }, function (e) { zonaMsg.appendChild(U.aviso('error', e.message)); });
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
          API.llamar('quitarTasaManual').then(function () { ctx.recargar(); }, function (e) { ctx.avisar('error', e.message); });
        });
      } }, 'Volver a la automática'));
    }
    function fijarManual() {
      var m = U.modal('Fijar la tasa a mano');
      var inp = h('input', { type: 'number', inputmode: 'decimal', step: '0.01', min: '1000', max: '10000', value: String(t.valor || ''), 'aria-label': 'Tasa en pesos por USDT' });
      var msg = h('div', { class: 'mensajes' });
      m.cuerpo.appendChild(h('p', { style: 'margin:0;font-size:14px;line-height:1.5' }, 'Por ejemplo, la tasa que pagó hoy en la wallet. Vale hasta las 23:59 de hoy; después vuelve sola la automática.'));
      m.cuerpo.appendChild(campo('Pesos por 1 USDT', inp));
      m.cuerpo.appendChild(msg);
      var guardar = h('button', { type: 'button', class: 'btn btn-pri', onClick: function () {
        guardar.disabled = true;
        API.llamar('fijarTasaManual', { valor: Number(String(inp.value).replace(',', '.')) }).then(function () { m.cerrar(); ctx.recargar(); },
          function (e) { guardar.disabled = false; U.vaciar(msg).appendChild(U.aviso('error', e.message)); });
      } }, 'Guardar tasa');
      m.pie.appendChild(h('button', { type: 'button', class: 'btn', onClick: function () { m.cerrar(); } }, 'Cancelar'));
      m.pie.appendChild(guardar);
      setTimeout(function () { inp.focus(); inp.select(); }, 50);
    }
    function historialTasa() {
      var m = U.modal('Historial de la tasa USDT');
      m.cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      API.llamar('getTasa').then(function (r) {
        U.vaciar(m.cuerpo).appendChild(h('div', { style: 'overflow-x:auto' }, tabla([
          { t: 'Fecha', v: function (x) { return U.fecha(x.fecha); }, prin: true },
          { t: 'Tasa', v: function (x) { return fmtTasa(x.valor); }, n: true },
          { t: 'Fuente', v: function (x) { return x.fuente === 'manual' ? 'Manual' : x.fuente; } },
          { t: 'Quién', v: function (x) { return x.usuario === 'automático' ? 'Automático' : (NOMBRES_USU[x.usuario] || x.usuario); } }
        ], r.historial || [], { compacta: true, vacio: 'Todavía no hay historial.' })));
        m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Se guarda una lectura por hora y cada cambio manual (pestaña tasas_dia de la hoja).'));
      }, function (e) { U.vaciar(m.cuerpo).appendChild(U.aviso('error', e.message)); });
    }
    return h('section', { class: 'card tasa', 'data-seccion': 'tasa' },
      h('div', { class: 'tasa-cab' }, h('div', null, h('div', { class: 'l' }, 'Tasa USDT hoy (pesos por 1 USDT)'), h('div', { class: 'tasa-valor' }, fmtTasa(t.valor))), estado),
      h('p', { class: 'nota', style: 'margin:4px 0 10px' }, detalle), botones);
  }

  // ---------- INICIO ----------
  S.inicio = function (ctx) {
    cargando(ctx.root);
    return API.llamar('getInicio').then(function (d) {
      var root = U.vaciar(ctx.root);
      if (d.tasa) root.appendChild(tarjetaTasa(ctx, d.tasa));
      root.appendChild(h('div', { class: 'kpis' }, (d.kpis || []).filter(function (k) { return !(d.tasa && /^Tasa USDT/.test(k.label)); }).map(function (k) {
        var v = k.valor;
        if (typeof v === 'number') v = (k.tipo || k.formato) === 'cop' ? (Math.abs(v) >= 1e6 ? U.millones(v) : U.cop(v)) : U.entero(v);
        return kpi(k.label, v, k.nota);
      })));
      var alertas = h('section', { class: 'card', id: 'alertas', tabindex: '-1' }, h('h2', null, 'Alertas de hoy'));
      if (!(d.alertas || []).length) alertas.appendChild(h('p', { class: 'nota' }, 'Sin alertas. Todo al día.'));
      (d.alertas || []).forEach(function (a) {
        var tag = a.nivel === 'rojo' ? '● Rojo' : a.nivel === 'amarillo' ? '● Amarillo' : '● Info';
        alertas.appendChild(h('div', { style: 'display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #EEF0F3' },
          U.sem(semDe(a.nivel), tag), h('span', { style: 'font-size:13px;line-height:1.45' }, a.texto)));
      });
      var pb = d.porBodega || [];
      var cols = [{ t: 'Ubicación', v: function (b) { return b.nombre; }, prin: true }, { t: 'Unidades', v: function (b) { return U.entero(b.unidades); }, n: true }];
      var pie = ['Total', U.entero(pb.reduce(function (a, b) { return a + U.num(b.unidades); }, 0))];
      if (ctx.admin) {
        cols.push({ t: 'Costo', v: function (b) { return U.cop(b.costo); }, n: true });
        pie.push(U.cop(pb.reduce(function (a, b) { return a + U.num(b.costo); }, 0)));
      }
      var inv = h('section', { class: 'card tabla' }, h('h2', null, 'Inventario por ubicación'),
        tabla(cols, pb, { compacta: true, clic: function (b) { ctx.ir('inventario', 'bodega', { b: b.bodega_id }); }, pie: pie }),
        h('p', { class: 'nota' }, 'Toque una ubicación para ver sus equipos.'));
      root.appendChild(h('div', { class: 'fila' }, alertas, inv));
      if (ctx.params.foco === 'alertas') { alertas.scrollIntoView({ block: 'start' }); alertas.focus({ preventScroll: true }); }
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- Resumen por categoría / modelo / color ----------
  var COLOR_NORM = { NEGRA: 'NEGRO', BLANCA: 'BLANCO', DORADA: 'DORADO', MORADA: 'MORADO', PLATEADO: 'SILVER', PLATA: 'SILVER', GLACIER: 'GLACER', VATURAL: 'NATURAL' };
  function colorNorm(c) {
    var k = String(c || '').trim().toUpperCase();
    if (!k) return 'Sin color';
    k = COLOR_NORM[k] || k;
    return k.charAt(0) + k.slice(1).toLowerCase();
  }
  function categoriaDe(e) { return e.categoria || 'Sin categoría'; }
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
    'GRIS ESPACIAL': '#5C6068', ROJO: '#D33A3A', GLACER: '#CFE3EE', BORGONA: '#7B2236', NATURAL: '#C9BFAE', AMARILLO: '#F2CF4A', NARANJA: '#F08A24',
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
  function tarjetasModelos(lista, admin, abrir, trasladar) {
    var fams = {};
    lista.forEach(function (e) {
      var f = fichaModelo(e);
      var kf = f.familia;
      fams[kf] = fams[kf] || { familia: kf, categoria: f.categoria, orden: f.orden, grupos: {} };
      var kg = f.nombre + '|' + f.capacidad + '|' + (f.usado ? 'u' : 'n');
      var g = fams[kf].grupos[kg] = fams[kf].grupos[kg] || { nombre: f.nombre, capacidad: f.capacidad, usado: f.usado, equipos: [] };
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
      grupos.forEach(function (g) { rej.appendChild(tarjetaModelo(g, admin, abrir, trasladar)); });
      sec.appendChild(rej);
      cont.appendChild(sec);
    });
    return cont;
  }
  function tarjetaModelo(g, admin, abrir, trasladar) {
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
    var btn = h('button', { type: 'button', class: 'tm-flecha', 'aria-expanded': 'false', 'aria-label': 'Ver los ' + n + ' equipos de ' + g.nombre + ' ' + g.capacidad }, '▾');
    var tarjeta = h('article', { class: 'tm' },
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
        var movibles = eqs.filter(function (e) { return e.estado === 'disponible' || e.estado === 'reparacion'; });
        if (trasladar && movibles.length) detalle.appendChild(h('div', { class: 'tm-acciones' }, h('button', { type: 'button', class: 'btn btn-peq', 'data-trasladar-grupo': '1', onClick: function () { trasladar(movibles); } }, 'Trasladar ' + (movibles.length === 1 ? 'este equipo' : 'estos ' + movibles.length))));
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
    pintarColores();
    return tarjeta;
  }
  function tarjetaResumen(lista, admin, tituloTxt, abrir, trasladar) {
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
    caja.appendChild(tarjetasModelos(lista, admin, abrir || function () {}, trasladar));
    return caja;
  }

  // ---------- INVENTARIO ----------
  var preTraslado = [];
  S.inventario = function (ctx) {
    cargando(ctx.root);
    var porBodega = ctx.op === 'bodega';
    return Promise.all([bodegas(), API.llamar('listarEquipos', {})]).then(function (r) {
      var bods = r[0], equipos = r[1] || [];
      var st = { bodega: porBodega ? (ctx.params.b || (bods.filter(function (b) { return !esConsig(b); })[0] || bods[0] || {}).id) : (ctx.params.b || ''), categoria: ctx.params.cat || '', texto: '', estado: '', limite: 100, resumen: ctx.params.resumen !== '0', sel: null };
      var root = U.vaciar(ctx.root);

      var msgBus = h('div', { class: 'mensajes' });
      var bus = campoImei('Buscar un equipo por IMEI o serie', '', function (c) { buscarYMostrar(ctx, c, msgBus); }, 'Buscar');
      root.appendChild(h('section', { class: 'card pila' }, bus.nodo, msgBus));

      var cuenta = {};
      equipos.forEach(function (e) { cuenta[e.bodega_id] = (cuenta[e.bodega_id] || 0) + 1; });
      var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por bodega' });
      var chipsCat = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por categoría' });
      root.appendChild(chips);
      root.appendChild(chipsCat);
      function pintarChips() {
        U.vaciar(chips);
        function chip(id, label, n, consig) {
          var b = h('button', { type: 'button', class: 'chip' + (consig ? ' consig' : ''), 'aria-pressed': st.bodega === id ? 'true' : 'false', 'data-bodega': id || 'todas',
            onClick: function () { st.bodega = id; st.limite = 100; pintarChips(); pintarTabla(); } }, label, h('span', { class: 'num' }, U.entero(n)));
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
            onClick: function () { st.categoria = id; st.limite = 100; pintarChipsCat(); pintarTabla(); } }, label, h('span', { class: 'num' }, U.entero(n))));
        }
        chip('', 'Todas', enBodega.length);
        cats.forEach(function (c) { chip(c, c, cc[c] || 0); });
        chipsCat.appendChild(h('button', { type: 'button', class: 'chip chip-accion', 'aria-pressed': st.resumen ? 'true' : 'false', 'data-ver-resumen': '1',
          onClick: function () { st.resumen = !st.resumen; pintarChipsCat(); pintarTabla(); } }, st.resumen ? 'Ocultar resumen' : 'Ver resumen (unidades, colores' + (ctx.admin ? ', costo)' : ')')));
      }

      var fTexto = h('input', { type: 'search', placeholder: 'Modelo, color o IMEI', 'aria-label': 'Filtrar por modelo, color o IMEI' });
      var fEstado = h('select', { 'aria-label': 'Filtrar por estado' }, h('option', { value: '' }, 'Todos los estados'),
        ['disponible', 'consignado', 'reparacion'].map(function (k) { return h('option', { value: k }, U.ESTADOS[k]); }));
      fTexto.addEventListener('input', function () { st.texto = fTexto.value.trim().toUpperCase(); st.limite = 100; pintarTabla(); });
      fEstado.addEventListener('change', function () { st.estado = fEstado.value; st.limite = 100; pintarTabla(); });
      var bSel = h('button', { type: 'button', class: 'btn', 'data-modo-sel': '1', onClick: function () {
        st.sel = st.sel ? null : {}; bSel.textContent = st.sel ? 'Cancelar selección' : 'Seleccionar para trasladar'; pintarTabla();
      } }, 'Seleccionar para trasladar');
      root.appendChild(h('div', { class: 'campos' }, campo('Buscar en la lista', fTexto), campo('Estado', fEstado), h('div', { class: 'campo campo-btn' }, bSel)));

      var zonaRes = h('div');
      var barra = h('div', { class: 'barra-sel', hidden: true });
      var zona = h('section', { class: 'card tabla' });
      root.appendChild(zonaRes);
      root.appendChild(barra);
      root.appendChild(zona);
      function trasladable(e) { return e.estado !== 'vendido' && e.estado !== 'anulado'; }
      function pintarBarra(fil) {
        U.vaciar(barra);
        if (!st.sel) { barra.hidden = true; return; }
        barra.hidden = false;
        var ids = Object.keys(st.sel);
        var visibles = fil.filter(trasladable);
        barra.appendChild(h('span', { class: 'barra-txt' }, ids.length === 1 ? '1 equipo seleccionado' : ids.length + ' equipos seleccionados'));
        barra.appendChild(h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { visibles.forEach(function (e) { st.sel[e.imei] = e; }); pintarTabla(); } }, 'Marcar los ' + visibles.length + ' del filtro'));
        barra.appendChild(h('button', { type: 'button', class: 'btn btn-peq', disabled: !ids.length, onClick: function () { st.sel = {}; pintarTabla(); } }, 'Desmarcar'));
        barra.appendChild(h('button', { type: 'button', class: 'btn btn-pri', disabled: !ids.length, 'data-ir-traslado': '1', onClick: function () {
          preTraslado = ids.map(function (k) { return st.sel[k]; });
          ctx.ir('inventario', 'trasladar', {});
        } }, 'Trasladar seleccionados (' + ids.length + ')'));
      }
      function pintarTabla() {
        var fil = equipos.filter(function (e) {
          if (st.bodega && e.bodega_id !== st.bodega) return false;
          if (st.categoria && categoriaDe(e) !== st.categoria) return false;
          if (st.estado && e.estado !== st.estado) return false;
          if (st.texto && String(e.imei).indexOf(st.texto) < 0 && String(e.producto).toUpperCase().indexOf(st.texto) < 0 && colorNorm(e.color).toUpperCase().indexOf(st.texto) < 0) return false;
          return true;
        });
        var b = bods.filter(function (x) { return x.id === st.bodega; })[0];
        var nombreFiltro = (st.categoria ? st.categoria + ' · ' : '') + (b ? b.nombre : 'Todas las ubicaciones');
        U.vaciar(zonaRes);
        if (st.resumen) zonaRes.appendChild(tarjetaResumen(fil, ctx.admin, nombreFiltro, function (e) { API.llamar('buscarImei', { imei: e.imei }).then(function (eq) { if (eq) abrirFicha(ctx, eq); }, function (er) { ctx.avisar('error', er.message); }); }, function (l) { preTraslado = l; ctx.ir('inventario', 'trasladar', {}); }));
        var cols = [];
        if (st.sel) cols.push({ t: 'Sel.', v: function (e) {
          if (!trasladable(e)) return '';
          var cb = h('input', { type: 'checkbox', 'aria-label': 'Seleccionar ' + e.imei, checked: st.sel[e.imei] ? true : null });
          cb.addEventListener('change', function () { if (cb.checked) st.sel[e.imei] = e; else delete st.sel[e.imei]; var tr = cb.closest('tr'); if (tr) tr.classList.toggle('marcada', cb.checked); pintarBarra(fil); });
          return cb;
        }, cls: 'sel' });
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
          claseFila: function (e) { return st.sel && st.sel[e.imei] ? 'marcada' : ''; },
          clic: function (e) {
            if (st.sel) { if (!trasladable(e)) return; if (st.sel[e.imei]) delete st.sel[e.imei]; else st.sel[e.imei] = e; pintarTabla(); return; }
            API.llamar('buscarImei', { imei: e.imei }).then(function (eq) { if (eq) abrirFicha(ctx, eq); }, function (er) { ctx.avisar('error', er.message); });
          }
        }));
        if (fil.length > st.limite) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { st.limite += 200; pintarTabla(); } }, 'Mostrar más (' + (fil.length - st.limite) + ' restantes)')));
        zona.appendChild(h('p', { class: 'nota' }, st.sel ? 'Toque los equipos para marcarlos y luego "Trasladar seleccionados".' : 'Toque un equipo para ver su ficha y su historial.'));
        pintarBarra(fil);
      }
      pintarChips();
      pintarTabla();
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- TRASLADAR (uno o varios) ----------
  var hechosTraslado = [];
  S.trasladar = function (ctx) {
    cargando(ctx.root);
    return bodegas().then(function (bods) {
      var root = U.vaciar(ctx.root);
      var msg = h('div', { class: 'mensajes' });
      var lista = [];          // equipos listos para trasladar
      var dest = h('select', { 'aria-label': 'Bodega de destino' });
      function opcionesDestino() {
        var antes = dest.value;
        U.vaciar(dest);
        dest.appendChild(h('option', { value: '' }, 'Elija el destino…'));
        dest.appendChild(h('optgroup', { label: 'Bodegas propias' }, bods.filter(function (b) { return !esConsig(b); }).map(function (b) { return h('option', { value: b.id }, b.nombre); })));
        if (lista.length <= 1) {
          var g2 = h('optgroup', { label: 'Consignación (de a un equipo)' }, bods.filter(esConsig).map(function (b) { return h('option', { value: b.id }, b.nombre); }));
          if (g2.children.length) dest.appendChild(g2);
        }
        dest.value = antes;
        if (dest.value !== antes) dest.value = '';
      }
      var btn = h('button', { type: 'button', class: 'btn btn-pri', 'data-trasladar': '1', disabled: true }, 'Trasladar');
      var zonaLista = h('div', { class: 'lista-traslado' });
      function pintarLista() {
        U.vaciar(zonaLista);
        opcionesDestino();
        btn.disabled = !lista.length;
        btn.textContent = lista.length > 1 ? 'Trasladar ' + lista.length + ' equipos' : 'Trasladar 1 equipo';
        if (!lista.length) { btn.textContent = 'Trasladar'; zonaLista.appendChild(h('p', { class: 'nota' }, 'Escanee o escriba un IMEI y presione Agregar. Puede agregar uno o varios.')); return; }
        zonaLista.appendChild(h('div', { class: 'tit-exportar' }, h('h3', { style: 'margin:0;font-size:15px' }, 'Equipos a trasladar (' + lista.length + ')'),
          h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { lista = []; pintarLista(); } }, 'Vaciar lista')));
        zonaLista.appendChild(tabla([
          { t: 'Equipo', v: function (e) { return e.producto; }, prin: true },
          { t: 'IMEI', v: function (e) { return e.imei; }, cls: 'mono' },
          { t: 'Está en', v: function (e) { return e.bodega; } },
          { t: '', v: function (e) { return h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Quitar ' + e.imei, onClick: function () { lista = lista.filter(function (x) { return x.imei !== e.imei; }); pintarLista(); } }, 'Quitar'); } }
        ], lista, { compacta: true }));
      }
      function agregarEquipo(eq) {
        if (lista.some(function (x) { return x.imei === eq.imei; })) return 'ya está en la lista';
        if (eq.estado === 'vendido' || eq.estado === 'anulado') return 'está ' + U.estadoTxt(eq.estado).toLowerCase() + '; no se puede trasladar';
        lista.push(eq);
        return null;
      }
      function agregar(codigo) {
        var v = U.validarCodigo(codigo);
        U.vaciar(msg);
        if (!v.ok) { msg.appendChild(U.aviso('error', v.msg)); U.pitido(true); return Promise.resolve(); }
        return API.llamar('buscarImei', { imei: v.codigo }).then(function (eq) {
          if (!eq) { msg.appendChild(U.aviso('error', 'No hay ningún equipo con el IMEI ' + v.codigo + '.')); U.pitido(true); return; }
          var p = agregarEquipo(eq);
          if (p) { msg.appendChild(U.aviso('adv', eq.imei + ': ' + p + '.')); U.pitido(true); }
          else U.pitido(false);
          ci.input.value = ''; ci.input.focus();
          pintarLista();
        }, function (e) { msg.appendChild(U.aviso('error', e.message)); });
      }
      var ci = campoImei('IMEI o serie del equipo', '', agregar, 'Agregar');

      // Pegar varios IMEI a la vez
      var area = h('textarea', { rows: 4, placeholder: 'Un IMEI por línea (o separados por coma o espacio)', 'aria-label': 'Pegar varios IMEI' });
      var bPegar = h('button', { type: 'button', class: 'btn', onClick: function () {
        var cods = String(area.value).split(/[\s,;]+/).filter(Boolean);
        if (!cods.length) return;
        bPegar.disabled = true;
        U.vaciar(msg);
        var malos = [], n = 0;
        cods.reduce(function (pr, c) {
          return pr.then(function () {
            var v = U.validarCodigo(c);
            if (!v.ok) { malos.push(c + ': ' + v.msg); return; }
            return API.llamar('buscarImei', { imei: v.codigo }).then(function (eq) {
              if (!eq) { malos.push(v.codigo + ': no existe'); return; }
              var p = agregarEquipo(eq);
              if (p) malos.push(eq.imei + ': ' + p); else n++;
            }, function (e) { malos.push(v.codigo + ': ' + e.message); });
          });
        }, Promise.resolve()).then(function () {
          bPegar.disabled = false;
          pintarLista();
          if (n) msg.appendChild(U.aviso('ok', 'Agregados ' + n + (n === 1 ? ' equipo.' : ' equipos.')));
          if (malos.length) msg.appendChild(U.aviso('adv', 'No se agregaron: ' + malos.join(' · ')));
          area.value = malos.length ? malos.map(function (x) { return x.split(':')[0]; }).join('\n') : '';
        });
      } }, 'Agregar los pegados');
      var pegar = h('details', { class: 'pegar-varios' }, h('summary', null, 'Pegar varios IMEI a la vez'), h('div', { class: 'pila', style: 'margin-top:8px' }, area, h('div', null, bPegar)));
      // Elegir varios de una vez: desde una bodega, por modelo y color (sin escanear).
      var todos = null;
      var sBod = h('select', { 'aria-label': 'Bodega de origen', 'data-desde': '1' });
      var sMod = h('select', { 'aria-label': 'Modelo', 'data-modelo': '1' });
      var sCol = h('select', { 'aria-label': 'Color', 'data-color': '1' });
      var bVarios = h('button', { type: 'button', class: 'btn btn-pri', 'data-agregar-varios': '1', disabled: true }, 'Agregar');
      var notaVarios = h('p', { class: 'nota', style: 'margin:0' });
      function claveMod(e) { var f = fichaModelo(e); return (f.categoria === 'iPhone' ? 'iPhone ' : '') + f.nombre + (f.capacidad ? ' ' + f.capacidad : '') + (f.usado ? ' (usado)' : ''); }
      function candidatos(conModelo, conColor) {
        return (todos || []).filter(function (e) {
          if (e.estado !== 'disponible' && e.estado !== 'reparacion') return false;
          if (sBod.value && e.bodega_id !== sBod.value) return false;
          if (conModelo && sMod.value && claveMod(e) !== sMod.value) return false;
          if (conColor && sCol.value && colorNorm(e.color) !== sCol.value) return false;
          return !lista.some(function (x) { return x.imei === e.imei; });
        });
      }
      function opciones(sel, mapa, todasTxt) {
        var antes = sel.value;
        U.vaciar(sel).appendChild(h('option', { value: '' }, todasTxt));
        Object.keys(mapa).sort(function (a, b) { return a.localeCompare(b, 'es', { numeric: true }); }).forEach(function (k) { sel.appendChild(h('option', { value: k }, k + ' · ' + mapa[k])); });
        sel.value = antes; if (sel.value !== antes) sel.value = '';
      }
      function pintarVarios() {
        if (!todos) return;
        var mm = {}; candidatos(false, false).forEach(function (e) { var k = claveMod(e); mm[k] = (mm[k] || 0) + 1; });
        opciones(sMod, mm, 'Todos los modelos');
        var cc = {}; candidatos(true, false).forEach(function (e) { var k = colorNorm(e.color); cc[k] = (cc[k] || 0) + 1; });
        opciones(sCol, cc, 'Todos los colores');
        var n = candidatos(true, true).length;
        bVarios.disabled = !n;
        bVarios.textContent = n ? 'Agregar ' + n + (n === 1 ? ' equipo' : ' equipos') + ' a la lista' : 'No hay equipos con ese filtro';
        notaVarios.textContent = sBod.value ? '' : 'Elija la bodega de donde salen los equipos.';
        if (!sBod.value) { bVarios.disabled = true; bVarios.textContent = 'Agregar'; }
      }
      function cargarTodos() {
        if (todos) return Promise.resolve();
        U.vaciar(sBod).appendChild(h('option', { value: '' }, 'Cargando…'));
        return API.llamar('listarEquipos', {}).then(function (l) {
          todos = l || [];
          var cuenta = {};
          todos.forEach(function (e) { if (e.estado === 'disponible' || e.estado === 'reparacion') cuenta[e.bodega_id] = (cuenta[e.bodega_id] || 0) + 1; });
          U.vaciar(sBod).appendChild(h('option', { value: '' }, 'Elija la bodega de origen…'));
          bods.filter(function (b) { return !esConsig(b) && cuenta[b.id]; }).forEach(function (b) { sBod.appendChild(h('option', { value: b.id }, b.nombre + ' · ' + cuenta[b.id])); });
          pintarVarios();
        }, function (e) { U.vaciar(sBod).appendChild(h('option', { value: '' }, 'No se pudo cargar')); U.vaciar(msg).appendChild(U.aviso('error', e.message)); });
      }
      [sBod, sMod, sCol].forEach(function (s) { s.addEventListener('change', pintarVarios); });
      bVarios.addEventListener('click', function () {
        var l = candidatos(true, true);
        l.forEach(function (e) { agregarEquipo(e); });
        U.vaciar(msg).appendChild(U.aviso('ok', 'Agregados ' + l.length + (l.length === 1 ? ' equipo' : ' equipos') + ' a la lista. Elija el destino y presione Trasladar.'));
        pintarLista(); pintarVarios(); dest.focus();
      });
      var porBodega = h('details', { class: 'pegar-varios', 'data-por-bodega': '1' }, h('summary', null, 'Elegir varios por bodega, modelo y color'),
        h('div', { class: 'pila', style: 'margin-top:8px' }, h('div', { class: 'campos' }, campo('Desde', sBod), campo('Modelo', sMod), campo('Color', sCol)), notaVarios, h('div', null, bVarios)));
      porBodega.addEventListener('toggle', function () { if (porBodega.open) cargarTodos(); });

      btn.addEventListener('click', function () {
        if (!lista.length) return;
        if (!dest.value) { U.vaciar(msg).appendChild(U.aviso('error', 'Elija la bodega de destino.')); return; }
        var bd = bods.filter(function (b) { return b.id === dest.value; })[0] || {};
        var yaAhi = lista.filter(function (e) { return e.bodega_id === dest.value; });
        if (yaAhi.length) { U.vaciar(msg).appendChild(U.aviso('error', (yaAhi.length === 1 ? 'Este equipo ya está' : 'Estos equipos ya están') + ' en ' + bd.nombre + ': ' + yaAhi.map(function (e) { return e.imei; }).join(', ') + '. Quítelos de la lista.')); return; }
        var envio = lista.slice();
        var hacer = function () {
          btn.disabled = true;
          var llamada = envio.length === 1
            ? API.llamar('trasladarEquipo', { imei: envio[0].imei, bodega_destino: dest.value }).then(function (eq) { return { cantidad: 1, destino: eq.bodega, equipos: [eq] }; })
            : API.llamar('trasladarEquipos', { imeis: envio.map(function (e) { return e.imei; }), bodega_destino: dest.value });
          llamada.then(function (r) {
            invalidar();
            U.pitido(false);
            var origen = {};
            envio.forEach(function (e) { origen[e.imei] = e.bodega; });
            // Un renglón por modelo y origen (en un traslado masivo no se listan 20 renglones iguales).
            var grupos = {}, orden = [];
            (r.equipos || []).forEach(function (eq) {
              var k = eq.producto + '|' + (origen[eq.imei] || '');
              if (!grupos[k]) { grupos[k] = { fecha: U.ahoraISO(), producto: eq.producto, origen: origen[eq.imei] || '', destino: eq.bodega, imeis: [] }; orden.push(k); }
              grupos[k].imeis.push(eq.imei);
            });
            orden.reverse().forEach(function (k) { hechosTraslado.unshift(grupos[k]); });
            U.vaciar(msg).appendChild(U.aviso('ok', r.cantidad === 1 ? 'Listo: ' + envio[0].producto + ' (' + envio[0].imei + ') pasó de ' + envio[0].bodega + ' a ' + r.destino + '.' : 'Listo: ' + r.cantidad + ' equipos pasaron a ' + r.destino + '.'));
            lista = []; ci.input.value = ''; area.value = ''; ci.input.focus();
            if (todos) { todos = null; if (porBodega.open) cargarTodos(); }
            return bodegas().then(function (b) { bods = b; pintarLista(); pintarHechos(); });
          }, function (e) { btn.disabled = false; U.pitido(true); U.vaciar(msg).appendChild(U.aviso('error', e.message)); });
        };
        if (envio.length > 1) {
          U.confirmar('Trasladar ' + envio.length + ' equipos', '¿Pasar ' + envio.length + ' equipos a ' + bd.nombre + '? Se trasladan todos o ninguno.', 'Sí, trasladar').then(function (si) { if (si) hacer(); });
        } else hacer();
      });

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
      pintarHechos();
      root.appendChild(h('div', { class: 'fila' },
        h('section', { class: 'card pila' }, h('h2', null, 'Trasladar uno o varios equipos'), ci.nodo, porBodega, pegar, zonaLista, campo('Destino', dest), btn, msg,
          h('p', { class: 'nota' }, (ctx.admin ? 'Todo traslado queda en la bitácora.' : 'Todo traslado queda en la bitácora y el administrador recibe un aviso.') + ' Varios equipos solo van a bodegas propias; la consignación se hace de a uno.')),
        hechos));
      // Precarga: desde la ficha (un IMEI) o desde la selección del inventario.
      if (preTraslado.length) {
        preTraslado.forEach(function (e) { agregarEquipo(e); });
        preTraslado = [];
        pintarLista();
        dest.focus();
      } else if (ctx.params.imei) { pintarLista(); agregar(ctx.params.imei); }
      else { pintarLista(); ci.input.focus(); }
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- BODEGAS (admin) ----------
  S.bodegas = function (ctx) {
    cargando(ctx.root);
    return Promise.all([bodegas(), terceros('cliente')]).then(function (r) {
      var bods = r[0], clientes = r[1];
      var root = U.vaciar(ctx.root);
      var msg = h('div', { class: 'mensajes' });
      var nombre = h('input', { type: 'text', placeholder: 'Ej.: BODEGA CENTRO', autocomplete: 'off' });
      var tipo = h('select', null, h('option', { value: 'propia' }, 'Propia'), h('option', { value: 'consignacion' }, 'Consignación (a nombre de un cliente)'));
      var cli = h('select', null, h('option', { value: '' }, 'Elija el cliente…'), clientes.map(function (c) { return h('option', { value: c.id }, c.nombre); }));
      var campoCli = campo('Cliente que tiene los equipos', cli);
      campoCli.classList.add('oculto');
      tipo.addEventListener('change', function () {
        campoCli.classList.toggle('oculto', tipo.value !== 'consignacion');
        if (tipo.value === 'consignacion' && !nombre.value) nombre.placeholder = 'Ej.: CONSIGNACIÓN - NOMBRE DEL CLIENTE';
      });
      cli.addEventListener('change', function () {
        if (tipo.value === 'consignacion' && !nombre.value.trim() && cli.value) nombre.value = 'CONSIGNACIÓN - ' + cli.options[cli.selectedIndex].text;
      });
      var crear = h('button', { type: 'button', class: 'btn btn-pri', onClick: function () {
        crear.disabled = true;
        API.llamar('crearBodega', { nombre: nombre.value.trim(), tipo: tipo.value, tercero_id: tipo.value === 'consignacion' ? cli.value : '' }).then(function (b) {
          invalidar(); ctx.avisar('ok', 'Bodega ' + b.nombre + ' creada.'); ctx.recargar();
        }, function (e) { crear.disabled = false; U.vaciar(msg).appendChild(U.aviso('error', e.message)); });
      } }, 'Crear bodega');
      root.appendChild(h('section', { class: 'card pila' }, h('h2', null, 'Nueva bodega'),
        h('div', { class: 'campos' }, campo('Nombre', nombre), campo('Tipo', tipo), campoCli), h('div', null, crear), msg));

      var nomCli = {};
      clientes.forEach(function (c) { nomCli[c.id] = c.nombre; });
      root.appendChild(h('section', { class: 'card tabla' }, h('h2', null, 'Bodegas activas'), tabla([
        { t: 'Nombre', v: function (b) { return b.nombre; }, prin: true },
        { t: 'Tipo', v: function (b) { return esConsig(b) ? 'Consignación' : 'Propia'; } },
        { t: 'Cliente', v: function (b) { return esConsig(b) ? (nomCli[b.tercero_id] || b.tercero_id) : ''; } },
        { t: 'Unidades', v: function (b) { return U.entero(b.unidades); }, n: true },
        { t: 'Acción', v: function (b) {
          return h('button', { type: 'button', class: 'btn btn-peq btn-peligro', 'aria-label': 'Eliminar ' + b.nombre, 'data-eliminar': b.id, onClick: function () {
            U.confirmar('Eliminar bodega', '¿Eliminar ' + b.nombre + '? Solo se puede si no tiene equipos. Queda registrada como inactiva en la hoja (no se borra).', 'Eliminar', true).then(function (si) {
              if (!si) return;
              API.llamar('eliminarBodega', { id: b.id }).then(function () {
                invalidar(); ctx.avisar('ok', 'Bodega ' + b.nombre + ' eliminada.'); ctx.recargar();
              }, function (e) { ctx.avisar('error', e.message); });
            });
          } }, 'Eliminar');
        } }
      ], bods), h('p', { class: 'nota' }, 'Solo se elimina una bodega vacía: primero se trasladan sus equipos (Inventario › Trasladar).')));
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- RECEPCIÓN ----------
  var recibidos = [];
  var recepPrev = { producto: '', capacidad: '', color: '', procedencia: 'nuevo', bodega: '', proveedor: '' };
  S.recepcion = function (ctx) {
    cargando(ctx.root);
    var pedidos = [bodegas(), API.llamar('listarEquipos', {})];
    if (ctx.admin) pedidos.push(terceros('proveedor'));
    return Promise.all(pedidos).then(function (r) {
      var bods = r[0].filter(function (b) { return !esConsig(b); });
      var productos = {};
      (r[1] || []).forEach(function (e) { if (e.producto) productos[e.producto] = 1; });
      var provs = r[2] || [];
      var root = U.vaciar(ctx.root);
      var msg = h('div', { class: 'mensajes', 'aria-live': 'assertive' });
      var confirmarDudoso = '';

      var caja = h('div', { class: 'camara' }, h('span', { class: 'txt' }, 'Cámara apagada. Toque "Encender cámara" y apunte al código de barras del IMEI en la caja.'));
      var ctrlCam = null;
      var btnCam = h('button', { type: 'button', class: 'btn' }, 'Encender cámara');
      btnCam.addEventListener('click', function () {
        if (ctrlCam) { ctrlCam.detener(); ctrlCam = null; btnCam.textContent = 'Encender cámara'; U.vaciar(caja).appendChild(h('span', { class: 'txt' }, 'Cámara apagada.')); return; }
        btnCam.disabled = true;
        U.vaciar(caja).appendChild(h('span', { class: 'txt' }, 'Abriendo la cámara…'));
        Scanner.iniciar(caja, function (cod) { imei.value = cod; verificar(cod, true); }).then(function (c) {
          ctrlCam = c; btnCam.disabled = false; btnCam.textContent = 'Apagar cámara';
          ctx.alSalir(function () { if (ctrlCam) ctrlCam.detener(); });
        }, function (e) {
          btnCam.disabled = false;
          U.vaciar(caja).appendChild(h('span', { class: 'txt' }, 'Cámara no disponible. Escriba el IMEI o use el lector.'));
          U.vaciar(msg).appendChild(U.aviso('error', e.message));
        });
      });

      var imei = h('input', { type: 'text', class: 'imei-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'Escanee o escriba el IMEI', 'aria-label': 'IMEI leído' });
      var dl = h('datalist', { id: 'jota-productos' }, Object.keys(productos).sort().map(function (p) { return h('option', { value: p }); }));
      var prod = h('input', { type: 'text', list: 'jota-productos', placeholder: 'Ej.: IPHONE 17', value: recepPrev.producto, autocomplete: 'off' });
      var cap = h('input', { type: 'text', placeholder: 'Ej.: 256GB', value: recepPrev.capacidad });
      var color = h('input', { type: 'text', placeholder: 'Ej.: NEGRO', value: recepPrev.color });
      var proc = h('select', null, Object.keys(U.PROC).map(function (k) { return h('option', { value: k, selected: recepPrev.procedencia === k }, U.PROC[k]); }));
      var bat = h('input', { type: 'number', min: '0', max: '100', inputmode: 'numeric', placeholder: '100' });
      var bod = h('select', null, bods.map(function (b) { return h('option', { value: b.id, selected: recepPrev.bodega === b.id }, b.nombre); }));
      var nota = h('input', { type: 'text', placeholder: 'Opcional' });
      var costo = ctx.admin ? h('input', { type: 'number', min: '0', inputmode: 'numeric', placeholder: 'Opcional' }) : null;
      var prov = ctx.admin ? h('select', null, h('option', { value: '' }, 'Sin proveedor'), provs.map(function (p) { return h('option', { value: p.id, selected: recepPrev.proveedor === p.id }, p.nombre); })) : null;
      var btn = h('button', { type: 'button', class: 'btn btn-pri' }, 'Registrar equipo');

      /** Aviso inmediato si el IMEI ya existe (antes de llenar lo demás). */
      function verificar(codigo, desdeCamara) {
        U.vaciar(msg);
        var v = U.validarCodigo(codigo);
        if (!v.ok) { msg.appendChild(U.aviso('error', v.msg)); U.pitido(true); return Promise.resolve(false); }
        imei.value = v.codigo;
        return API.llamar('buscarImei', { imei: v.codigo }).then(function (eq) {
          if (eq) {
            U.pitido(true);
            msg.appendChild(U.aviso('error', 'Atención: el IMEI ' + v.codigo + ' ya está en ' + eq.bodega + ' (' + eq.producto + '). No se registra otra vez.'));
            imei.select();
            return false;
          }
          if (v.dudoso) msg.appendChild(U.aviso('adv', 'El IMEI ' + v.codigo + ' no pasa la verificación de dígitos. Revíselo; si está bien, presione Registrar de nuevo.'));
          else if (desdeCamara) U.pitido(false);
          if (prod.value.trim() && !v.dudoso) return registrar();
          if (!prod.value.trim()) prod.focus();
          return true;
        }, function (e) { msg.appendChild(U.aviso('error', e.message)); return false; });
      }
      function registrar() {
        var v = U.validarCodigo(imei.value);
        if (!v.ok) { U.vaciar(msg).appendChild(U.aviso('error', v.msg)); return; }
        if (v.dudoso && confirmarDudoso !== v.codigo) {
          confirmarDudoso = v.codigo;
          U.vaciar(msg).appendChild(U.aviso('adv', 'El IMEI ' + v.codigo + ' no pasa la verificación de dígitos. Revíselo; si está bien, presione Registrar de nuevo.'));
          return;
        }
        if (!prod.value.trim()) { U.vaciar(msg).appendChild(U.aviso('error', 'Escriba el producto.')); prod.focus(); return; }
        var data = { imei: v.codigo, producto_texto: prod.value.trim(), capacidad: cap.value.trim(), color: color.value.trim(), procedencia: proc.value, bodega_id: bod.value, nota: nota.value.trim() };
        if (bat.value !== '') data.bateria_pct = Number(bat.value);
        if (ctx.admin) {
          if (costo.value !== '') data.costo_cop = Math.round(Number(costo.value));
          if (prov.value) data.proveedor_id = prov.value;
        }
        btn.disabled = true;
        return API.llamar('recibirEquipo', data).then(function (eq) {
          invalidar();
          U.pitido(false);
          recepPrev = { producto: prod.value.trim(), capacidad: cap.value.trim(), color: color.value.trim(), procedencia: proc.value, bodega: bod.value, proveedor: prov ? prov.value : '' };
          recibidos.unshift({ hora: U.ahoraISO().slice(11), imei: eq.imei, producto: eq.producto, bodega: eq.bodega });
          U.vaciar(msg).appendChild(U.aviso('ok', 'Registrado: ' + eq.producto + ' (' + eq.imei + ') en ' + eq.bodega + '. Escanee el siguiente.'));
          imei.value = ''; bat.value = ''; nota.value = ''; if (costo) costo.value = '';
          confirmarDudoso = '';
          pintarRecibidos();
          btn.disabled = false;
          imei.focus();
        }, function (e) {
          btn.disabled = false;
          U.pitido(true);
          U.vaciar(msg).appendChild(U.aviso('error', (e.code === 'CONFLICT' ? 'Atención: ' : '') + e.message));
          imei.select();
        });
      }
      imei.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); verificar(imei.value); } });
      btn.addEventListener('click', registrar);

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
      if (ctx.admin) { campos.push(campo('Costo en pesos (solo usted lo ve)', costo)); campos.push(campo('Proveedor', prov)); }
      campos.push(campo('Nota', nota));
      root.appendChild(dl);
      root.appendChild(h('div', { class: 'fila' },
        h('section', { class: 'card pila' }, h('h2', null, 'Escanear equipos del pedido'), caja, h('div', null, btnCam),
          campo('IMEI leído', imei), msg,
          h('div', { class: 'campos' }, campos), btn,
          h('p', { class: 'nota' }, 'Se escanea uno por uno con la cámara, un lector USB/Bluetooth o a mano. Si el IMEI ya existe, el sistema avisa y no lo duplica. El producto, la bodega y la procedencia se conservan para el siguiente equipo.'),
          h('p', { class: 'nota' }, '¿Muchos equipos de la misma referencia? ', h('a', { href: '#compras/lote' }, 'Use la recepción por lote'), ': una foto por caja lee todos los códigos.')),
        lista));
      imei.focus();
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- RECEPCIÓN POR LOTE (misma referencia, solo cambian los datos de cada caja) ----------
  var CAMPOS_CAJA = [['imei', 'IMEI 1'], ['imei2', 'IMEI 2'], ['serie', 'Serial'], ['eid', 'EID'], ['upc', 'UPC']];
  S.lote = function (ctx) {
    cargando(ctx.root);
    var pedidos = [bodegas(), API.llamar('listarEquipos', {})];
    if (ctx.admin) pedidos.push(terceros('proveedor'));
    return Promise.all(pedidos).then(function (r) {
      var bods = r[0].filter(function (b) { return !esConsig(b); });
      var equipos = r[1] || [];
      var provs = r[2] || [];
      var modelos = {}, porUpc = {};
      equipos.forEach(function (e) {
        if (e.modelo) modelos[e.modelo] = 1; else if (e.producto) modelos[e.producto] = 1;
        if (e.upc && !porUpc[e.upc]) porUpc[e.upc] = e;
      });
      var guardado = U.store.get('lote') || {};
      var cab0 = guardado.cab || {};
      var unidades = guardado.unidades || [];
      var root = U.vaciar(ctx.root);

      // --- 1. Referencia del lote (se llena una vez) ---
      var dl = h('datalist', { id: 'jota-modelos' }, Object.keys(modelos).sort().map(function (p) { return h('option', { value: p }); }));
      var prod = h('input', { type: 'text', list: 'jota-modelos', placeholder: 'Ej.: IPHONE 18 PRO MAX', value: cab0.producto || recepPrev.producto, autocomplete: 'off' });
      var cap = h('input', { type: 'text', placeholder: 'Ej.: 256GB', value: cab0.capacidad || recepPrev.capacidad });
      var color = h('input', { type: 'text', placeholder: 'Ej.: GLACIER', value: cab0.color || recepPrev.color });
      var proc = h('select', null, Object.keys(U.PROC).map(function (k) { return h('option', { value: k, selected: (cab0.procedencia || recepPrev.procedencia) === k }, U.PROC[k]); }));
      var bat = h('input', { type: 'number', min: '0', max: '100', inputmode: 'numeric', placeholder: 'Opcional', value: cab0.bateria || '' });
      var bod = h('select', null, bods.map(function (b) { return h('option', { value: b.id, selected: (cab0.bodega || recepPrev.bodega) === b.id }, b.nombre); }));
      var nota = h('input', { type: 'text', placeholder: 'Opcional (va en todos)', value: cab0.nota || '' });
      var costo = ctx.admin ? h('input', { type: 'number', min: '0', inputmode: 'numeric', placeholder: 'Opcional', value: cab0.costo || '' }) : null;
      var prov = ctx.admin ? h('select', null, h('option', { value: '' }, 'Sin proveedor'), provs.map(function (p) { return h('option', { value: p.id, selected: (cab0.proveedor || recepPrev.proveedor) === p.id }, p.nombre); })) : null;
      var msgRef = h('div', { class: 'mensajes' });
      function cabecera() {
        return { producto: prod.value.trim(), capacidad: cap.value.trim(), color: color.value.trim(), procedencia: proc.value, bateria: bat.value, bodega: bod.value, nota: nota.value.trim(), costo: costo ? costo.value : '', proveedor: prov ? prov.value : '' };
      }
      function guardar() { U.store.set('lote', { cab: cabecera(), unidades: unidades }); }
      [prod, cap, color, proc, bat, bod, nota, costo, prov].forEach(function (c) { if (c) c.addEventListener('change', guardar); });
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
      function limpiarCaja() { ponerCaja({}); CAMPOS_CAJA.forEach(function (c) { ins[c[0]].classList.remove('falta'); }); vistaFoto.hidden = true; U.vaciar(vistaFoto); }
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
      function agregarCaja(desdeFoto) {
        var u = leerCaja();
        U.vaciar(estadoCaja);
        if (!u.imei && u.serie) { u.imei = u.serie; }
        if (!u.imei) { estadoCaja.appendChild(U.aviso('error', 'Falta el IMEI 1 (o el serial si el equipo no tiene IMEI).')); ins.imei.focus(); return false; }
        var v = U.validarCodigo(u.imei);
        if (!v.ok) { estadoCaja.appendChild(U.aviso('error', 'IMEI 1: ' + v.msg)); ins.imei.focus(); return false; }
        if (u.imei2 && !/^\d{15}$/.test(u.imei2)) { estadoCaja.appendChild(U.aviso('error', 'El IMEI 2 debe tener 15 dígitos.')); ins.imei2.focus(); return false; }
        if (u.eid && !/^\d{32}$/.test(u.eid)) { estadoCaja.appendChild(U.aviso('error', 'El EID debe tener 32 dígitos.')); ins.eid.focus(); return false; }
        var rep = unidades.filter(function (x) { return mismaCaja(u, x); })[0];
        if (rep) { U.pitido(true); estadoCaja.appendChild(U.aviso('adv', 'Esa caja ya está en el lote (equipo ' + (unidades.indexOf(rep) + 1) + ', IMEI ' + rep.imei + '). No se agregó otra vez.')); limpiarCaja(); return false; }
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
        limpiarCaja();
        pintarLote();
        // ¿Ya existe en el inventario?
        API.llamar('buscarImei', { imei: u.imei }).then(function (eq) {
          u.estado = eq ? 'existe' : 'ok';
          if (eq) { u.avisos.push('Ya está registrado en ' + eq.bodega + ' (' + eq.producto + ').'); U.pitido(true); }
          guardar(); pintarLote();
        }, function () { u.estado = 'ok'; pintarLote(); });
        if (!desdeFoto) ins.imei.focus();
        return true;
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
      function procesarFoto(archivo) {
        return Scanner.leerFoto(archivo).then(function (res) {
          var k = Scanner.clasificar(res.codigos);
          ponerCaja(k);
          mostrarLectura(res, archivo);
          var faltan = CAMPOS_CAJA.filter(function (c) { return !k[c[0]]; }).map(function (c) { return c[1]; });
          return { k: k, faltan: faltan, res: res };
        });
      }
      var btnFoto = h('button', { type: 'button', class: 'btn btn-pri btn-grande', 'data-foto': '1' }, 'Tomar foto de la etiqueta');
      var btnGaleria = h('button', { type: 'button', class: 'btn', 'data-galeria': '1' }, 'Elegir varias fotos');
      var progreso = h('div', { class: 'mensajes', 'aria-live': 'polite' });
      btnFoto.addEventListener('click', function () {
        Scanner.tomarFotos(false).then(function (fs) {
          if (!fs.length) return;
          btnFoto.disabled = true;
          U.vaciar(estadoCaja).appendChild(U.aviso('info', 'Leyendo los códigos de la foto…'));
          procesarFoto(fs[0]).then(function (x) {
            btnFoto.disabled = false;
            U.vaciar(estadoCaja);
            if (!x.k.imei && !x.k.serie) { U.pitido(true); estadoCaja.appendChild(U.aviso('error', 'No se leyó ningún IMEI ni serial. Tome la foto más cerca, con buena luz y sin reflejos, o escríbalos.')); return; }
            x.k.avisos.forEach(function (a) { estadoCaja.appendChild(U.aviso('adv', a)); });
            var listos = x.k.imei && (x.k.serie || x.k.imei2);
            if (auto.checked && listos && !x.k.avisos.length) agregarCaja(true);
            else estadoCaja.appendChild(U.aviso(x.faltan.length ? 'adv' : 'ok', (x.faltan.length ? 'No se leyó: ' + x.faltan.join(', ') + '. Puede escribirlo, ' : 'Se leyeron todos los datos. ') + 'Revise y presione "Agregar al lote".'));
          }, function (e) { btnFoto.disabled = false; U.vaciar(estadoCaja).appendChild(U.aviso('error', e.message || 'No se pudo leer la foto.')); });
        });
      });
      btnGaleria.addEventListener('click', function () {
        Scanner.tomarFotos(true).then(function (fs) {
          if (!fs.length) return;
          btnGaleria.disabled = btnFoto.disabled = true;
          var bien = 0, revisar = [];
          fs.reduce(function (pr, f, i) {
            return pr.then(function () {
              U.vaciar(progreso).appendChild(U.aviso('info', 'Leyendo foto ' + (i + 1) + ' de ' + fs.length + '…'));
              return procesarFoto(f).then(function (x) {
                if ((x.k.imei || x.k.serie) && !x.k.avisos.length && agregarCaja(true)) bien++;
                else revisar.push((f.name || 'foto ' + (i + 1)) + (x.k.imei || x.k.serie ? ' (' + (x.k.imei || x.k.serie) + ': ' + (x.k.avisos.join(' ') || 'repetida') + ')' : ' (sin IMEI ni serial)'));
              }, function () { revisar.push((f.name || 'foto ' + (i + 1)) + ' (no se pudo abrir)'); });
            });
          }, Promise.resolve()).then(function () {
            btnGaleria.disabled = btnFoto.disabled = false;
            limpiarCaja();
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
      var btnRegistrar = h('button', { type: 'button', class: 'btn btn-pri btn-grande', 'data-registrar-lote': '1' }, 'Registrar lote');
      function pintarLote() {
        U.vaciar(zonaLote);
        var malos = unidades.filter(function (u) { return u.estado === 'existe'; }).length;
        zonaLote.appendChild(h('div', { class: 'tit-exportar' }, h('h2', null, 'Lote · ' + unidades.length + (unidades.length === 1 ? ' equipo' : ' equipos')),
          unidades.length ? h('button', { type: 'button', class: 'btn btn-peq', onClick: function () {
            U.confirmar('Vaciar el lote', '¿Quitar los ' + unidades.length + ' equipos de la lista? No se ha registrado nada todavía.', 'Sí, vaciar', true).then(function (si) { if (si) { unidades = []; guardar(); pintarLote(); } });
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
            return u.estado === 'revisando' ? 'Revisando…' : U.sem('verde', 'Listo');
          } },
          { t: '', v: function (u) { return h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Quitar ' + u.imei, onClick: function () { unidades = unidades.filter(function (x) { return x !== u; }); guardar(); pintarLote(); } }, 'Quitar'); } }
        ], unidades, { vacio: 'Aún no hay equipos en el lote. Tome la foto de la etiqueta de la primera caja.' }));
        btnRegistrar.disabled = !unidades.length || malos > 0;
        btnRegistrar.textContent = unidades.length ? 'Registrar lote · ' + unidades.length + (unidades.length === 1 ? ' equipo' : ' equipos') : 'Registrar lote';
        zonaLote.appendChild(h('div', { class: 'pila', style: 'padding:10px 8px' }, btnRegistrar, msgLote,
          malos ? U.aviso('error', 'Quite los equipos marcados en rojo (ya están registrados) para poder registrar el lote.') : null));
      }
      btnRegistrar.addEventListener('click', function () {
        var c = cabecera();
        U.vaciar(msgLote);
        if (!c.producto) { msgLote.appendChild(U.aviso('error', 'Escriba el producto (la referencia del lote) arriba.')); prod.focus(); return; }
        if (!c.bodega) { msgLote.appendChild(U.aviso('error', 'Elija la bodega de llegada.')); return; }
        var nombre = [c.producto, c.capacidad, c.color].filter(Boolean).join(' ');
        U.confirmar('Registrar lote', 'Se registran ' + unidades.length + ' × ' + nombre + ' (' + U.PROC[c.procedencia] + ') en ' + bod.options[bod.selectedIndex].text + (ctx.admin && c.costo ? ', costo ' + U.cop(Number(c.costo)) + ' c/u' : '') + '. Se guardan todos o ninguno.', 'Sí, registrar').then(function (si) {
          if (!si) return;
          var data = { producto_texto: c.producto, capacidad: c.capacidad, color: c.color, procedencia: c.procedencia, bodega_id: c.bodega, nota: c.nota,
            unidades: unidades.map(function (u) { return { imei: u.imei, imei2: u.imei2, serie: u.serie, eid: u.eid, upc: u.upc }; }) };
          if (c.bateria !== '') data.bateria_pct = Number(c.bateria);
          if (ctx.admin) { if (c.costo !== '') data.costo_cop = Math.round(Number(c.costo)); if (c.proveedor) data.proveedor_id = c.proveedor; }
          btnRegistrar.disabled = true;
          btnRegistrar.textContent = 'Registrando…';
          API.llamar('recibirLote', data).then(function (res) {
            invalidar();
            U.pitido(false);
            recepPrev = { producto: c.producto, capacidad: c.capacidad, color: c.color, procedencia: c.procedencia, bodega: c.bodega, proveedor: c.proveedor };
            res.equipos.forEach(function (eq) { recibidos.unshift({ hora: U.ahoraISO().slice(11), imei: eq.imei, producto: eq.producto, bodega: eq.bodega }); if (eq.upc && !porUpc[eq.upc]) porUpc[eq.upc] = eq; });
            unidades = [];
            guardar();
            pintarLote();
            pintarRecibidos();
            msgLote.appendChild(U.aviso('ok', 'Listo: ' + res.cantidad + ' × ' + res.producto + ' registrados en ' + res.bodega + '.'));
          }, function (e) {
            U.pitido(true);
            pintarLote();
            msgLote.appendChild(U.aviso('error', e.message));
          });
        });
      });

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
      if (ctx.admin) { camposRef.push(campo('Costo por equipo en pesos (solo usted lo ve)', costo)); camposRef.push(campo('Proveedor', prov)); }
      camposRef.push(campo('Nota', nota));
      root.appendChild(dl);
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
      pintarLote();
      pintarRecibidos();
      // Prepara el lector mientras el usuario llena la referencia.
      Scanner.cargarLectorFoto().catch(function () { /* se reintenta al tomar la foto */ });
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- CARTERA: por cobrar ----------
  function filtroSem(onCambio, actual) {
    var g = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por semáforo' });
    [['', 'Todos'], ['rojo', '● Rojo'], ['amarillo', '● Amarillo'], ['verde', '● Al día']].forEach(function (o) {
      g.appendChild(h('button', { type: 'button', class: 'chip', 'aria-pressed': actual === o[0] ? 'true' : 'false', onClick: function () {
        Array.prototype.forEach.call(g.children, function (c) { c.setAttribute('aria-pressed', 'false'); });
        this.setAttribute('aria-pressed', 'true'); onCambio(o[0]);
      } }, o[1]));
    });
    return g;
  }
  S.cartera = function (ctx) {
    cargando(ctx.root);
    return API.llamar('getCartera').then(function (lista) {
      lista = (lista || []).slice().sort(function (a, b) { return U.num(b.saldo) - U.num(a.saldo); });
      var root = U.vaciar(ctx.root);
      var c = function (s) { return lista.filter(function (x) { return x.semaforo === s; }); };
      var tot = lista.reduce(function (a, x) { return a + U.num(x.saldo); }, 0);
      var sm = function (l) { return l.reduce(function (a, x) { return a + U.num(x.saldo); }, 0); };
      root.appendChild(h('div', { class: 'kpis' },
        kpi('Total por cobrar', U.millones(tot), lista.length + ' clientes con saldo'),
        kpi('● En rojo (30 días o más)', U.millones(sm(c('rojo'))), c('rojo').length + ' clientes'),
        kpi('● En amarillo (15 a 29 días)', U.millones(sm(c('amarillo'))), c('amarillo').length + ' clientes'),
        kpi('● Al día', U.millones(sm(c('verde'))), c('verde').length + ' clientes')));
      var st = { sem: '', texto: '' };
      var txt = h('input', { type: 'search', placeholder: 'Nombre del cliente', 'aria-label': 'Buscar cliente' });
      txt.addEventListener('input', function () { st.texto = txt.value.trim().toUpperCase(); pintar(); });
      root.appendChild(h('div', { class: 'pila' }, filtroSem(function (s) { st.sem = s; pintar(); }, ''), h('div', { class: 'campos' }, campo('Buscar', txt))));
      var zona = h('section', { class: 'card tabla' });
      root.appendChild(zona);
      function pintar() {
        var fil = lista.filter(function (x) { return (!st.sem || x.semaforo === st.sem) && (!st.texto || String(x.nombre).toUpperCase().indexOf(st.texto) >= 0); });
        U.vaciar(zona).appendChild(titulo('Cuentas por cobrar · crédito (amarillo a 15 días, rojo a 30; solo avisa)', 'cartera', function () { return [hojaClientes(fil), hojaFacturas(fil)]; }));
        zona.appendChild(tabla([
          { t: 'Cliente', v: function (x) { return h('button', { type: 'button', class: 'btn-enlace', onClick: function () { ctx.ir('cartera', 'estado', { t: x.tercero_id }); } }, x.nombre); }, prin: true },
          { t: 'Nivel', v: function (x) { return x.nivel; } },
          { t: 'Facturas', v: function (x) { return (x.facturas || []).length; }, n: true },
          { t: 'Saldo', v: function (x) { return U.cop(x.saldo); }, n: true },
          { t: 'Días (factura más vieja)', v: function (x) { return x.dias === null || x.dias === undefined ? 'Sin fecha' : x.dias; }, n: true },
          { t: 'Estado', v: function (x) { return U.sem(x.semaforo); } }
        ], fil, { vacio: 'Ningún cliente con ese filtro.', clic: function (x) { ctx.ir('cartera', 'estado', { t: x.tercero_id }); }, pie: ['Total', '', '', U.cop(sm(fil)), '', ''] }));
        zona.appendChild(h('p', { class: 'nota' }, 'Toque un cliente para ver su estado de cuenta. Los abonos se registran desde la fase 2.'));
      }
      pintar();
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- CARTERA: estado de cuenta ----------
  S.estado = function (ctx) {
    cargando(ctx.root);
    return API.llamar('getCartera').then(function (lista) {
      lista = (lista || []).slice().sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre)); });
      var root = U.vaciar(ctx.root);
      if (!lista.length) { root.appendChild(h('div', { class: 'card vacio' }, 'Ningún cliente tiene saldo.')); return; }
      var sel = h('select', { 'aria-label': 'Cliente' }, lista.map(function (c) { return h('option', { value: c.tercero_id, selected: c.tercero_id === ctx.params.t }, c.nombre + ' · ' + U.cop(c.saldo)); }));
      sel.addEventListener('change', function () { ctx.ir('cartera', 'estado', { t: sel.value }, true); pintar(); });
      root.appendChild(h('div', { class: 'campos' }, campo('Cliente', sel)));
      var zona = h('div', { class: 'pila' });
      root.appendChild(zona);
      function pintar() {
        var c = lista.filter(function (x) { return x.tercero_id === sel.value; })[0] || lista[0];
        var fs = (c.facturas || []).slice().sort(function (a, b) { return String(a.fecha || '9999').localeCompare(String(b.fecha || '9999')); });
        var total = fs.reduce(function (a, f) { return a + U.num(f.total_cop); }, 0), ab = fs.reduce(function (a, f) { return a + U.num(f.abonado); }, 0);
        U.vaciar(zona);
        zona.appendChild(h('div', { class: 'kpis' },
          kpi('Saldo de ' + c.nombre, U.cop(c.saldo), 'Nivel ' + (c.nivel || '—')),
          kpi('Facturas abiertas', String(fs.length), 'Valor original ' + U.cop(total)),
          kpi('Abonado', U.cop(ab), 'Se aplica de la más vieja a la más nueva'),
          h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Semáforo'), h('div', { style: 'margin-top:10px' }, U.sem(c.semaforo)), h('div', { class: 'n' }, c.dias === null || c.dias === undefined ? 'Sin fecha' : c.dias + ' días la más vieja'))));
        zona.appendChild(h('section', { class: 'card tabla' }, titulo('Estado de cuenta · ' + c.nombre, 'estado_cuenta_' + String(c.nombre).replace(/[^A-Za-z0-9]+/g, '_'), function () { return [hojaFacturas([{ nombre: c.nombre, facturas: fs }], 'Estado de cuenta')]; }), tabla([
          { t: 'Factura', v: function (f) { return '#' + (f.numero || f.id); }, prin: true },
          { t: 'Fecha', v: function (f) { return U.fecha(f.fecha); } },
          { t: 'Días', v: function (f) { return f.dias === null || f.dias === undefined ? '—' : f.dias; }, n: true },
          { t: 'Valor', v: function (f) { return U.cop(f.total_cop); }, n: true },
          { t: 'Abonado', v: function (f) { return U.cop(f.abonado); }, n: true },
          { t: 'Saldo', v: function (f) { return U.cop(f.saldo); }, n: true },
          { t: 'Estado', v: function (f) { return U.sem(f.semaforo); } },
          { t: 'Observación', v: function (f) { return f.observacion; } }
        ], fs, { pie: ['Total', '', '', U.cop(total), U.cop(ab), U.cop(c.saldo), '', ''] }),
          h('p', { class: 'nota' }, 'Solo lectura. En la fase 2 llegan el registro de abonos y el envío del estado de cuenta por PDF y WhatsApp.')));
      }
      pintar();
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- CARTERA: consignación ----------
  S.consignacion = function (ctx) {
    cargando(ctx.root);
    return API.llamar('getConsignaciones').then(function (lista) {
      lista = (lista || []).slice().sort(function (a, b) { return U.num(b.dias) - U.num(a.dias); });
      var root = U.vaciar(ctx.root);
      var sm = function (l) { return l.reduce(function (a, x) { return a + U.num(x.saldo); }, 0); };
      var n = function (s) { return lista.filter(function (x) { return x.semaforo === s; }).length; };
      root.appendChild(h('div', { class: 'kpis' },
        kpi('Equipos en consignación', String(lista.length), 'Saldo ' + U.cop(sm(lista))),
        kpi('● En rojo (2 días o más)', String(n('rojo')), 'Hay que cobrar o recoger'),
        kpi('● En amarillo (1 día)', String(n('amarillo')), ''),
        kpi('● Al día (entregados hoy)', String(n('verde')), '')));
      var st = { sem: '' };
      root.appendChild(filtroSem(function (s) { st.sem = s; pintar(); }, ''));
      var zona = h('section', { class: 'card tabla' });
      root.appendChild(zona);
      function pintar() {
        var fil = lista.filter(function (x) { return !st.sem || x.semaforo === st.sem; });
        U.vaciar(zona).appendChild(titulo('Consignaciones abiertas · amarillo a 1 día, rojo a 2 (solo avisa)', 'consignacion', function () { return [hojaConsignaciones(fil)]; }));
        zona.appendChild(tabla([
          { t: 'Cliente', v: function (x) { return x.tercero; }, prin: true },
          { t: 'Equipo', v: function (x) { return x.producto; } },
          { t: 'IMEI', v: function (x) { return x.imei; }, cls: 'mono' },
          { t: 'Entregado', v: function (x) { return U.fecha(x.fecha_entrega); } },
          { t: 'Días', v: function (x) { return x.dias === null || x.dias === undefined ? '—' : x.dias; }, n: true },
          { t: 'Precio pactado', v: function (x) { return U.cop(x.precio_pactado); }, n: true },
          { t: 'Abonado', v: function (x) { return U.cop(x.abonado); }, n: true },
          { t: 'Saldo', v: function (x) { return U.cop(x.saldo); }, n: true },
          { t: 'Estado', v: function (x) { return U.sem(x.semaforo); } }
        ], fil, { vacio: 'No hay consignaciones con ese filtro.', pie: ['Total', '', '', '', '', U.cop(fil.reduce(function (a, x) { return a + U.num(x.precio_pactado); }, 0)), U.cop(fil.reduce(function (a, x) { return a + U.num(x.abonado); }, 0)), U.cop(sm(fil)), ''] }));
        zona.appendChild(h('p', { class: 'nota' }, 'El equipo sigue siendo de JOTA hasta que se pague. Para entregar o recoger un equipo use Inventario › Trasladar hacia o desde la bodega del cliente.'));
      }
      pintar();
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- BITÁCORA (admin) ----------
  S.bitacora = function (ctx) {
    var st = { usuario: ctx.params.u || '', desde: ctx.params.desde || '' };
    var root = U.vaciar(ctx.root);
    var usu = h('select', null, h('option', { value: '' }, 'Todos'), h('option', { value: 'imaxxcell880@gmail.com' }, 'Administrador'), h('option', { value: 'cfcordoba15@gmail.com' }, 'Asistente'), h('option', { value: 'davidpar146@gmail.com' }, 'Admin davidpar146'));
    usu.value = st.usuario;
    var desde = h('input', { type: 'date', value: st.desde });
    var zona = h('section', { class: 'card tabla' });
    usu.addEventListener('change', function () { st.usuario = usu.value; cargar(); });
    desde.addEventListener('change', function () { st.desde = desde.value; cargar(); });
    root.appendChild(h('div', { class: 'campos' }, campo('Usuario', usu), campo('Desde', desde)));
    root.appendChild(zona);
    var NOM = NOMBRES_USU;
    function cargar() {
      U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      var d = { limite: 300 };
      if (st.usuario) d.usuario = st.usuario;
      if (st.desde) d.desde = st.desde;
      return API.llamar('getBitacora', d).then(function (l) {
        U.vaciar(zona).appendChild(titulo('Últimos cambios (' + (l || []).length + ')', 'bitacora', function () { return [hojaBitacora(l || [], NOM)]; }));
        zona.appendChild(tabla([
          { t: 'Cuándo', v: function (b) { return U.fecha(b.fecha); } },
          { t: 'Usuario', v: function (b) { return NOM[b.usuario] || b.usuario; } },
          { t: 'Acción', v: function (b) { return b.accion; } },
          { t: 'Tabla', v: function (b) { return b.tabla; } },
          { t: 'Referencia', v: function (b) { return b.ref_id; }, cls: 'mono' },
          { t: 'Detalle', v: function (b) { return b.detalle; }, prin: true }
        ], l || [], { vacio: 'No hay registros con ese filtro.' }));
        zona.appendChild(h('p', { class: 'nota' }, 'Cada cambio queda guardado: quién, cuándo, qué había antes y qué quedó (el antes y el después completos están en la pestaña bitacora de la hoja).'));
      }, function (e) { U.vaciar(zona).appendChild(U.aviso('error', e.message)); });
    }
    return cargar();
  };

  // ---------- AVISOS (admin) ----------
  S.avisos = function (ctx) {
    cargando(ctx.root);
    return API.llamar('getNotificaciones').then(function (l) {
      l = l || [];
      var root = U.vaciar(ctx.root);
      var noLeidas = l.filter(function (n) { return !(n.leida === true || n.leida === 'TRUE'); });
      var btn = h('button', { type: 'button', class: 'btn btn-pri', disabled: !noLeidas.length, onClick: function () {
        btn.disabled = true;
        API.llamar('marcarLeidas', { ids: noLeidas.map(function (n) { return n.id; }) }).then(function () { ctx.refrescarCampana(); ctx.recargar(); }, function (e) { btn.disabled = false; ctx.avisar('error', e.message); });
      } }, 'Marcar todas como leídas');
      root.appendChild(h('section', { class: 'card tabla' },
        h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px' }, h('h2', { style: 'margin:0' }, noLeidas.length + ' sin leer · ' + l.length + ' en total'), btn),
        tabla([
          { t: 'Cuándo', v: function (n) { return U.fecha(n.fecha); } },
          { t: 'Tipo', v: function (n) { return n.tipo; } },
          { t: 'Mensaje', v: function (n) { return n.mensaje; }, prin: true },
          { t: 'Estado', v: function (n) { return n.leida === true || n.leida === 'TRUE' ? 'Leída' : U.sem('info', '● Nueva'); } }
        ], l, { vacio: 'No hay avisos. Aquí aparece lo que haga el asistente.', claseFila: function (n) { return n.leida === true || n.leida === 'TRUE' ? '' : 'no-leida'; } }),
        h('p', { class: 'nota' }, 'Además de la campana, llega un correo agrupado cada 15 minutos. El asistente no recibe avisos de sus propios movimientos.')));
    }, function (e) { fallo(ctx, e); });
  };

  // ---------- PRÓXIMAMENTE ----------
  // ---------- EXPORTAR TODO (admin) ----------
  S.exportar = function (ctx) {
    var root = U.vaciar(ctx.root);
    var estado = h('div', { class: 'mensajes' });
    var btn = h('button', { type: 'button', class: 'btn btn-pri', 'data-exportar': 'todo' }, '⬇ Descargar Excel con todo');
    root.appendChild(h('section', { class: 'card pila' },
      h('h2', { style: 'margin:0' }, 'Exportar todo a Excel'),
      h('p', { style: 'margin:0' }, 'Un solo archivo con una hoja por tema: Inventario (con costo), Bodegas, Cartera, Facturas, Consignación y Bitácora (últimos 1.000 cambios). Los datos son los de este momento.'),
      h('p', { class: 'nota', style: 'margin:0' }, 'El archivo queda en este celular o computador: guárdelo en un lugar seguro, porque trae costos y saldos de clientes. La copia de seguridad diaria completa sigue en la carpeta JOTA_RESPALDOS de Drive.'),
      h('div', null, btn), estado));
    btn.addEventListener('click', function () {
      btn.disabled = true;
      U.vaciar(estado).appendChild(U.aviso('info', 'Preparando el archivo…'));
      Promise.all([API.llamar('listarEquipos', {}), API.llamar('listarBodegas'), API.llamar('getCartera'), API.llamar('getConsignaciones'), API.llamar('getBitacora', { limite: 1000 })]).then(function (r) {
        var equipos = r[0] || [], bods = r[1] || [], cartera = (r[2] || []).slice().sort(function (a, b) { return U.num(b.saldo) - U.num(a.saldo); });
        var cuenta = {};
        equipos.forEach(function (e) { cuenta[e.bodega_id] = (cuenta[e.bodega_id] || 0) + 1; });
        XLSX_JOTA.descargar('JOTA_todo_' + U.hoyISO() + '.xlsx', [
          hojaEquipos(equipos, ctx.admin),
          { nombre: 'Bodegas', encabezados: ['Bodega', 'Tipo', 'Activa', 'Equipos'], filas: bods.map(function (b) { return [b.nombre, esConsig(b) ? 'Consignación' : 'Propia', b.activa === false || b.activa === 'FALSE' ? 'No' : 'Sí', cuenta[b.id] || 0]; }) },
          hojaClientes(cartera), hojaFacturas(cartera), hojaConsignaciones(r[3] || []), hojaBitacora(r[4] || [], NOMBRES_USU)
        ]);
        U.vaciar(estado).appendChild(U.aviso('ok', 'Listo: el archivo se descargó.'));
      }, function (e) { U.vaciar(estado).appendChild(U.aviso('error', e.message)); }).then(function () { btn.disabled = false; });
    });
    return Promise.resolve();
  };

  S.proximamente = function (ctx) {
    var op = ctx.opDef;
    var root = U.vaciar(ctx.root);
    root.appendChild(h('section', { class: 'card prox' },
      h('span', { class: 'sem info fase' }, op.fase === 'p' ? 'Próximamente' : 'Próximamente · fase ' + op.fase),
      h('h2', { style: 'margin:0' }, op.label),
      h('p', { style: 'margin:0' }, 'Esta opción todavía no está construida. Llega en: ' + Menu.FASES[op.fase]),
      op.que && op.que.length ? h('div', null, h('p', { class: 'nota', style: 'margin-bottom:4px' }, 'Qué va a hacer:'), h('ul', null, op.que.map(function (t) { return h('li', null, t); }))) : null,
      h('div', null, h('button', { type: 'button', class: 'btn', onClick: function () { ctx.ir('inicio', 'resumen'); } }, 'Volver al inicio'))));
    return Promise.resolve();
  };

  window.Pantallas = { S: S, invalidar: invalidar, limpiarSesion: function () { hechosTraslado = []; recibidos = []; cache = { bodegas: null, terceros: {} }; } };
})();
