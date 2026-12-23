/* JOTA · Inventario › Contar bodega: se cuenta con la cámara, con un lector o escribiendo, y al terminar el servidor dice qué falta y qué sobra.
 * Lo contado se guarda en el aparato con cada lectura (jota_conteo): no se pierde si se bloquea el celular, se cierra la pestaña o se cae la red. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, CLAVE = 'jota_conteo', TANDA = 40, MISMA_CAJA_MS = 4000, OTRA_CAJA_MS = 2000;
  var suelto = null;  // el conteo, si el navegador no deja guardar en el aparato
  var memoria = null; // bodegas y equipos de la última vez, sin costos: si se cae la red se puede seguir contando

  // ---------- textos ----------
  function son(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  function equiposTxt(n) { return son(n, 'equipo', 'equipos'); }
  function nombre(e) { return !e.producto ? '' : e.producto + (e.color && UI.norm(e.producto).indexOf(UI.norm(e.color)) < 0 ? ' · ' + P.colorNorm(e.color) : ''); }
  /** '4 × IPHONE 17 256GB NEGRO, IPAD AIR y 2 modelos más' */
  function porModelo(lista) {
    var n = {}, ks;
    lista.forEach(function (e) { n[nombre(e)] = (n[nombre(e)] || 0) + 1; });
    ks = Object.keys(n);
    return ks.slice(0, 3).map(function (k) { return (n[k] > 1 ? U.entero(n[k]) + ' × ' : '') + k; }).join(', ') + (ks.length > 3 ? ' y ' + son(ks.length - 3, 'modelo más', 'modelos más') : '');
  }
  function es15(c) { return /^\d{15}$/.test(c); }
  function sinPrefijo(bodega) { return String(bodega || '').replace(/^CONSIGNACI[OÓ]N\s*-\s*/i, ''); }
  function parrafo() { return h('p', { class: 'cnt-texto' }, Array.prototype.slice.call(arguments)); }
  function boton(texto, clic, clase, marca) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-cnt': marca || null, onClick: clic }, texto); }
  /** Hora de Colombia, que es con la que el servidor guarda todo. */
  function ahora() { return new Date().toLocaleString('sv-SE', { timeZone: 'America/Bogota' }); }
  function hace(cuando) {
    var min = Math.floor((Date.now() - Date.parse(cuando.replace(' ', 'T') + '-05:00')) / 60000);
    if (!(min > 0)) return 'hace un momento';
    return 'hace ' + (min < 60 ? son(min, 'minuto', 'minutos') : min < 1440 ? son(Math.floor(min / 60), 'hora', 'horas') : son(Math.floor(min / 1440), 'día', 'días'));
  }
  /** Último conteo de una bodega (b: la de listarBodegas): 'Contada hace 3 días · faltaron 2' o 'Nunca se ha contado'. */
  function texto(b) {
    var c = b.conteo, dif = [];
    if (!c) return 'Nunca se ha contado';
    if (c.faltaron) dif.push(c.faltaron === 1 ? 'faltó 1' : 'faltaron ' + U.entero(c.faltaron));
    if (c.sobraron) dif.push(c.sobraron === 1 ? 'sobró 1' : 'sobraron ' + U.entero(c.sobraron));
    return 'Contada ' + (!c.dias ? 'hoy' : c.dias === 1 ? 'ayer' : 'hace ' + U.entero(c.dias) + ' días') + ' · ' + (dif.join(' y ') || 'no faltó ninguno');
  }
  /** El mismo dato, con el botón para contarla (vista Por bodega). */
  function linea(ctx, b) {
    return h('div', { class: 'cnt-linea' },
      b.conteo ? h('button', { type: 'button', class: 'btn-enlace', 'data-cnt': 'ultimo', onClick: function () { ctx.ir('inventario', 'contar', { c: b.conteo.id }); } }, texto(b)) : h('span', null, texto(b)),
      P.esConsig(b) && !U.num(b.unidades) ? null : boton('Contar bodega', function () { ctx.ir('inventario', 'contar', { b: b.id }); }, 'btn-peq', 'contar'));
  }

  // ---------- el conteo a medias ----------
  /** {bodega_id, bodega, inicio, nombre (quién lo empezó), estaban: [ids que había al empezar], leidos: [{c: código, id, producto, color, dice}], van, de} o null */
  function aMedias() {
    var g = null;
    try { g = JSON.parse(localStorage.getItem(CLAVE)); } catch (e) { /* bloqueado o dañado */ }
    g = g || suelto;
    return g && g.bodega_id && Array.isArray(g.estaban) && Array.isArray(g.leidos) && g.leidos.length ? g : null;
  }
  function guardar(g) {
    suelto = null;
    try { if (g) localStorage.setItem(CLAVE, JSON.stringify(g)); else localStorage.removeItem(CLAVE); return true; } catch (e) { suelto = g; return false; }
  }
  /** Bodegas y equipos de este momento. Sin red se sigue con lo último que cargó: al terminar, el servidor compara con el inventario de verdad. */
  function inventario() {
    Pantallas.invalidar();
    return Promise.all([P.bodegas(), API.llamar('listarEquipos', {})]).then(function (r) {
      memoria = { bodegas: r[0], equipos: r[1].map(function (e) {
        return { id: e.id, imei: String(e.imei || e.serie || ''), imei2: e.imei2, serie: e.serie, eid: e.eid, producto: e.producto, color: e.color, bodega_id: e.bodega_id, bodega: e.bodega, estado: e.estado };
      }) };
      return memoria;
    }, function (e) { if (e.code === 'RED' && memoria) return memoria; throw e; });
  }

  // ---------- inicio: seguir el que quedó a medias, escoger la bodega y los conteos hechos ----------
  Pantallas.S.contar = function (ctx) {
    var g = aMedias(), b = ctx.params.b;
    ctx.root.classList.add('cnt');
    P.cargando(ctx.root);
    if (ctx.params.c) return resultado(ctx);
    return b && (!g || g.bodega_id === b) ? contar(ctx, b, g) : inicio(ctx, g);
  };

  function inicio(ctx, g) {
    if (g && ctx.params.b && ctx.params.b !== g.bodega_id) ctx.avisar('adv', 'Primero termine el conteo de ' + g.bodega + ' o toque "Empezar otro".');
    Pantallas.invalidar();
    return Promise.all([P.bodegas(), API.llamar('listarConteos', {})]).then(function (r) {
      var root = U.vaciar(ctx.root);
      root.appendChild(g ? tarjetaSeguir(ctx, g) : tarjetaBodegas(ctx, r[0]));
      root.appendChild(historial(ctx, r[1]));
    }, function (e) {
      P.fallo(ctx, e);
      if (g) ctx.root.insertBefore(tarjetaSeguir(ctx, g), ctx.root.firstChild);
    });
  }
  function tarjetaSeguir(ctx, g) {
    return h('section', { class: 'card pila', 'data-cnt': 'a-medias' }, h('h2', { style: 'margin:0' }, 'Hay un conteo sin terminar'),
      parrafo(h('b', null, g.bodega), ': van ' + U.entero(g.van) + ' de ' + U.entero(g.de) + '. Lo empezó ' + g.nombre + ' ' + hace(g.inicio) + ' en este aparato.'),
      h('div', { class: 'cnt-botones' },
        boton('Seguir el conteo de ' + g.bodega, function () { ctx.ir('inventario', 'contar', { b: g.bodega_id }); }, 'btn-pri', 'seguir'),
        boton('Empezar otro', function () {
          U.confirmar('Empezar otro conteo', 'Se borra lo que ya se había contado de ' + g.bodega + ' (' + equiposTxt(g.leidos.length) + ').', 'Borrar y empezar otro', true).then(function (si) {
            if (!si) return;
            guardar(null); ctx.limpiarAvisos();
            if (ctx.params.b === g.bodega_id) ctx.ir('inventario', 'contar'); else ctx.recargar();
          });
        }, '', 'otro')));
  }
  function tarjetaBodegas(ctx, bodegas) {
    function renglones(lista) {
      return h('div', { class: 'selec-lista' }, lista.map(function (b) {
        return h('button', { type: 'button', class: 'selec-eq', 'data-contar': b.id, onClick: function () { ctx.ir('inventario', 'contar', { b: b.id }); } },
          h('span', { class: 'selec-txt' }, h('b', null, P.esConsig(b) ? sinPrefijo(b.nombre) : b.nombre), h('small', null, equiposTxt(U.num(b.unidades)) + ' · ' + texto(b))),
          h('span', { class: 'cnt-ir' }, 'Contar ›'));
      }));
    }
    var propias = bodegas.filter(function (b) { return !P.esConsig(b); }), clientes = bodegas.filter(function (b) { return P.esConsig(b) && U.num(b.unidades); });
    return h('section', { class: 'card pila' }, h('h2', { style: 'margin:0' }, '¿Qué bodega va a contar?'), renglones(propias),
      clientes.length ? [h('div', { class: 'chips-tit' }, 'En consignación: los tiene el cliente'), renglones(clientes)] : null,
      h('p', { class: 'nota' }, 'Contar no cambia el inventario: al final usted decide qué hacer con lo que falte o sobre.'));
  }
  function hojaConteos(lista) {
    return { nombre: 'Conteos', encabezados: ['Fecha', 'Bodega', 'Quién contó', 'Debía haber', 'Se contaron', 'Faltaron', 'Sobraron', 'Estado'],
      filas: lista.map(function (x) { return [x.fecha, x.bodega, x.usuario, x.habia, x.contados, x.faltaron, x.sobraron, x.anulado ? 'Anulado' : '']; }) };
  }
  function historial(ctx, lista) {
    var ver = 30, zona = h('section', { class: 'card tabla', 'data-cnt': 'historial' });
    function pintar() {
      U.vaciar(zona).appendChild(P.titulo('Conteos hechos', 'conteos', function () { return [hojaConteos(lista)]; }));
      zona.appendChild(P.tabla([
        { t: 'Bodega', v: function (x) { return x.anulado ? h('span', null, x.bodega + ' ', U.sem('gris', 'Anulado')) : x.bodega; }, prin: true },
        { t: 'Fecha', v: function (x) { return U.fecha(x.fecha); } },
        { t: 'Quién contó', v: function (x) { return x.usuario; } },
        { t: 'Debía haber', v: function (x) { return U.entero(x.habia); }, n: true },
        { t: 'Faltaron', v: function (x) { return U.entero(x.faltaron); }, n: true },
        { t: 'Sobraron', v: function (x) { return U.entero(x.sobraron); }, n: true }
      ], lista.slice(0, ver), { vacio: 'Todavía no se ha contado ninguna bodega.', clic: function (x) { ctx.ir('inventario', 'contar', { c: x.id }); }, claseFila: function (x) { return x.anulado ? 'cnt-anulado' : ''; } }));
      if (lista.length > ver) zona.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (lista.length - ver) + ')', function () { ver += 60; pintar(); })));
      if (lista.length) zona.appendChild(h('p', { class: 'nota' }, 'Toque un conteo para ver cuáles faltaron y cuáles sobraron.'));
    }
    pintar();
    return zona;
  }

  // ---------- contar ----------
  function contar(ctx, bodegaId, g) {
    return inventario().then(function (inv) {
      var b = inv.bodegas.filter(function (x) { return x.id === bodegaId; })[0];
      if (!b) { ctx.avisar('adv', (g ? g.bodega : 'Esa bodega') + ' ya no existe: no se puede contar.'); return inicio(ctx, g); }
      var porCodigo, porId, esperados, enServicio, ver = { faltan: TANDA, estan: TANDA, sobran: TANDA }, avisados = {};
      var ultima = null, caja = { t: 0, codigos: {} }, quitado = { t: 0 }, preguntando = false, sinRed = false, reloj = null, pausa = null;

      function esperado(e) { return e.bodega_id === b.id && (e.estado === 'disponible' || e.estado === 'consignado'); }
      /** Índice de códigos (IMEI 1, IMEI 2, serial y EID): con cientos de equipos, cada lectura responde al instante. Si dos tienen el mismo, vale el de esta bodega. */
      function ordenar(equipos) {
        porCodigo = Object.create(null); porId = Object.create(null);
        equipos.forEach(function (e) {
          porId[e.id] = e;
          [e.imei, e.imei2, e.serie, e.eid].forEach(function (x) { var c = x ? UI.codigo(x) : ''; if (c && (!porCodigo[c] || (esperado(e) && !esperado(porCodigo[c])))) porCodigo[c] = e; });
        });
        esperados = equipos.filter(esperado).sort(function (x, y) { return nombre(x).localeCompare(nombre(y), 'es', { numeric: true }) || x.imei.localeCompare(y.imei); });
        enServicio = equipos.filter(function (e) { return e.bodega_id === b.id && e.estado === 'reparacion'; }).length;
      }
      function equipoDe(x) { return porId[x.id] || porCodigo[x.c]; }
      /** Lo leído, repartido: lo que debía estar aquí y lo que no. Lo último, de primero. */
      function repartir() {
        var hay = Object.create(null), r = { faltan: [], estan: [], sobran: [] };
        g.leidos.forEach(function (x) {
          var e = equipoDe(x), es = !!e && esperado(e);
          if (es) hay[e.id] = true;
          r[es ? 'estan' : 'sobran'].unshift({ x: x, e: e || x });
        });
        r.faltan = esperados.filter(function (e) { return !hay[e.id]; });
        return r;
      }
      function diceDe(x) {
        var e = equipoDe(x);
        if (e) return e.estado === 'reparacion' ? 'En servicio técnico' : (e.estado === 'consignado' ? 'En consignación con ' + sinPrefijo(e.bodega) : 'En ' + e.bodega);
        return x.dice || (sinRed ? 'Sin conexión: falta consultar qué dice la app' : 'Consultando qué dice la app…');
      }

      /** Un código leído, escrito o pegado. → {tipo, texto, que: 'esta' | 'ya' | 'sobra' | 'mal'} */
      function leer(crudo) {
        var c = UI.codigo(crudo), e = porCodigo[c], antes = g.leidos[g.leidos.length - 1], x, v, cola;
        function mal(t) { return { tipo: 'error', que: 'mal', texto: t }; }
        function termina(y) { return [y.imei, y.imei2].some(function (z) { return !!z && String(z).slice(-c.length) === c; }); }
        if (!e && /^\d{4,8}$/.test(c)) { // solo los últimos números del IMEI
          cola = repartir().faltan.filter(termina);
          if (!cola.length) cola = repartir().estan.map(function (y) { return y.e; }).filter(termina).slice(0, 1); // es uno de los ya contados
          if (cola.length !== 1) return mal(cola.length ? cola.length + ' de los que faltan terminan en ' + c + '. Escriba más números.' : 'Ninguno de los que faltan termina en ' + c + '. Escriba el IMEI completo.');
          e = cola[0];
        }
        x = g.leidos.filter(function (y) { return e ? y.id === e.id : y.c === c; })[0];
        if (x) return { tipo: 'adv', que: 'ya', x: x, texto: yaEsta(nombre(e || x), e ? e.imei : c) };
        if (!e) {
          v = U.validarCodigo(c);
          if (!v.ok) return mal(v.msg);
          if (v.dudoso && !avisados[c]) { avisados[c] = true; return mal('Revise el IMEI ' + c + ': parece tener un número mal. Si está bien, vuelva a contarlo.'); }
        }
        x = e ? { c: e.imei, id: e.id } : { c: c, id: '' };
        g.leidos.push(x);
        if (!e) consultar();
        return Object.assign(e && esperado(e) ? { tipo: 'ok', que: 'esta', texto: '✓ ' + nombre(e) + ' · ' + e.imei } : { tipo: 'adv', que: 'sobra', texto: textoSobra(x) }, { x: x, otro: e && antes && !antes.id && !equipoDe(antes) && puedeSerDe(e, antes.c) ? antes : null });
      }
      /** Un código que no está en el inventario puede ser el IMEI 2 o el serial de este equipo, si no se le anotó al recibirlo (los IMEI de un mismo aparato empiezan igual). */
      function puedeSerDe(e, c) { return es15(c) ? !e.imei2 && (!es15(e.imei) || e.imei.slice(0, 8) === c.slice(0, 8)) : !e.serie; }
      function yaEsta(cual, codigo) { return 'Ese ya está contado: ' + [cual, codigo].filter(Boolean).join(' · ') + '.'; }
      function textoSobra(x) {
        var e = equipoDe(x) || x;
        return [nombre(e), e.imei || x.c].filter(Boolean).join(' · ') + ' no debía estar aquí: quedó en "Sobran".' + (equipoDe(x) || x.dice ? ' La app dice: ' + diceDe(x) + '.' : '');
      }
      /** Le pregunta al servidor por los que no están en el inventario de hoy (vendidos, dados de baja o que no existen): todos juntos y sin frenar el conteo. */
      function consultar() {
        clearTimeout(reloj);
        reloj = setTimeout(function () {
          var faltan = g.leidos.filter(function (x) { return !x.dice && !equipoDe(x); }).slice(0, 500);
          if (!faltan.length || preguntando || !lista.isConnected) return;
          preguntando = true; sinRed = false;
          API.llamar('buscarCodigos', { codigos: faltan.map(function (x) { return x.c; }) }).then(function (r) {
            var de = {}, llegaron = false;
            preguntando = false;
            (r || []).forEach(function (y) { de[y.codigo] = y; });
            faltan.forEach(function (x) {
              var y = de[x.c] || { dice: 'No está en el inventario' };
              x.producto = y.producto; x.color = y.color; x.dice = y.dice;
              if (/^En /.test(y.dice)) llegaron = true;
              if (y.id && g.leidos.some(function (z) { return z !== x && z.id === y.id; })) g.leidos.splice(g.leidos.indexOf(x), 1); // el otro IMEI de uno que ya estaba
              else x.id = y.id || '';
            });
            listo();
            if (ultima && faltan.indexOf(ultima) >= 0) decir({ tipo: 'adv', texto: g.leidos.indexOf(ultima) < 0 ? yaEsta(nombre(ultima), ultima.c) : textoSobra(ultima) });
            if (llegaron) inventario().then(function (i) { ordenar(i.equipos); listo(); }, function () { /* se queda con lo que dijo el servidor */ }); // entró al inventario después de empezar a contar
            consultar();
          }, function () { preguntando = false; sinRed = true; pintar(); });
        }, 300);
      }

      // --- lo que se ve ---
      var van = h('strong', { class: 'cnt-van' }), avance = h('span'), regla = h('div', { class: 'cnt-avance', role: 'progressbar', 'aria-label': 'Avance del conteo', 'aria-valuemin': '0' }, avance), msg = h('div', { class: 'mensajes', 'aria-live': 'polite' });
      var inp = h('input', { type: 'text', class: 'imei-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'IMEI o sus últimos 4', 'aria-label': 'Escanee, escriba o pegue el IMEI' });
      var cam = boton('Cámara', camara, 'btn-pri', 'camara'), poner = boton('Contar', escrito, 'btn-pri', 'poner');
      var tabs = h('div', { class: 'pestanas cnt-tabs', role: 'tablist' }), lista = h('div', { class: 'cnt-listas' });
      var zonas = [['faltan', 'Faltan', 'Faltan por contar'], ['estan', 'Están ✓', 'Están ✓'], ['sobran', 'Sobran', 'Sobran o están en otra parte']].map(function (z) {
        var o = { id: z[0], corto: z[1], titulo: z[2], nodo: h('section', { class: 'card cnt-lista', 'data-lista': z[0] }), tab: h('button', { type: 'button', role: 'tab', 'data-tab': z[0], onClick: function () { mostrar(z[0]); } }) };
        tabs.appendChild(o.tab); lista.appendChild(o.nodo);
        return o;
      });
      /** En el celular se ve una lista a la vez; en el computador, las tres. */
      function mostrar(id) { zonas.forEach(function (z) { z.tab.setAttribute('aria-selected', z.id === id ? 'true' : 'false'); z.nodo.classList.toggle('activa', z.id === id); }); }

      function renglon(id, y) {
        var e = id === 'faltan' ? y : y.e, codigo = e.imei || (y.x ? y.x.c : 'Sin IMEI');
        return h('div', { class: 'cnt-fila', 'data-imei': codigo }, h('span', { class: 'selec-txt' }, h('b', null, nombre(e) || codigo), h('small', null, [nombre(e) ? codigo : '', id === 'sobran' ? diceDe(y.x) : ''].filter(Boolean).join(' · '))),
          id === 'faltan' ? null : h('button', { type: 'button', class: 'btn btn-peq', 'data-cnt': 'quitar', 'aria-label': 'Quitar del conteo ' + codigo, onClick: function (ev) { quitar(y.x, [nombre(e), codigo].filter(Boolean).join(' · '), ev); } }, 'Quitar'));
      }
      function pintar() {
        var r = repartir(), n = r.estan.length, de = esperados.length;
        g.van = n; g.de = de;
        van.textContent = 'Van ' + U.entero(n) + ' de ' + U.entero(de);
        avance.style.width = (de ? n / de * 100 : 0) + '%';
        regla.setAttribute('aria-valuenow', n); regla.setAttribute('aria-valuemax', de);
        zonas.forEach(function (z) {
          var l = r[z.id];
          z.tab.textContent = z.corto + ' ' + U.entero(l.length);
          U.vaciar(z.nodo).appendChild(h('h2', null, z.titulo + ' · ' + U.entero(l.length)));
          if (z.id === 'faltan' && enServicio) z.nodo.appendChild(h('p', { class: 'nota' }, enServicio === 1 ? 'Otro equipo de esta bodega está en servicio técnico: ese no se cuenta.' : 'Otros ' + U.entero(enServicio) + ' equipos de esta bodega están en servicio técnico: esos no se cuentan.'));
          l.slice(0, ver[z.id]).forEach(function (y) { z.nodo.appendChild(renglon(z.id, y)); });
          if (!l.length) z.nodo.appendChild(h('div', { class: 'vacio' }, z.id === 'faltan' ? (de ? 'Ya están todos.' : 'La app dice que aquí no hay equipos.') : z.id === 'estan' ? 'Aquí aparecen los que vaya contando.' : 'Ninguno.'));
          if (l.length > ver[z.id]) z.nodo.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + U.entero(l.length - ver[z.id]) + ')', function () { ver[z.id] += TANDA * 2; pintar(); }, 'btn-peq')));
        });
      }
      function listo() {
        pintar();
        if (guardar(g.leidos.length ? g : null) || avisados.aparato) return;
        avisados.aparato = true;
        ctx.avisar('adv', 'Este navegador no deja guardar el conteo en el aparato: no cierre la pestaña hasta terminar.');
      }
      function decir(r) {
        U.vaciar(msg).appendChild(U.aviso(r.tipo, r.texto + (r.otro ? '\nSi el ' + r.otro.c + ' es de esta misma caja, quítelo: es un solo equipo.' : '')));
        if (r.otro) msg.appendChild(h('div', null, boton('Quitar el ' + r.otro.c, function (ev) { quitar(r.otro, r.otro.c, ev); }, 'btn-peq', 'misma-caja')));
      }
      function anotar(r) { ultima = r.que === 'sobra' ? r.x : null; U.pitido(r.tipo !== 'ok'); listo(); decir(r); return r; }
      /** Al tocar dos veces seguidas, el segundo toque cae en el renglón que subió: ese no cuenta. */
      function quitar(x, cual, ev) {
        var t = Date.now(), i = g.leidos.indexOf(x), doble = ev.pointerType === 'mouse' ? ev.detail > 1 : t - quitado.t < 500; // con mouse, el navegador ya cuenta los clics seguidos
        if (i < 0 || (doble && Math.abs(ev.clientX - quitado.x) < 25 && Math.abs(ev.clientY - quitado.y) < 25)) return;
        quitado = { t: t, x: ev.clientX, y: ev.clientY };
        g.leidos.splice(i, 1); ultima = null; listo(); decir({ tipo: 'info', texto: 'Se quitó del conteo: ' + cual + '.' });
      }

      // --- escribir, pegar o usar un lector ---
      /** Varios IMEI o seriales pegados de una lista. null si no es eso. */
      function pegados(t) {
        var l = String(t || '').split(/[\s,;]+/).filter(Boolean);
        return l.length > 1 && l.every(function (x) { return /\d/.test(x) && UI.codigo(x).length >= 8; }) ? l : null;
      }
      function varios(l) {
        var n = { esta: 0, ya: 0, sobra: 0 }, mal = [];
        l.forEach(function (c) { var r = leer(c); if (r.que === 'mal') mal.push(c); else n[r.que]++; });
        anotar({ tipo: mal.length ? 'error' : n.sobra ? 'adv' : 'ok', texto: [n.esta === 1 ? 'Se contó 1 de aquí.' : n.esta ? 'Se contaron ' + U.entero(n.esta) + ' de aquí.' : '', n.sobra ? son(n.sobra, 'no debía estar aquí: quedó', 'no debían estar aquí: quedaron') + ' en "Sobran".' : '',
          n.ya ? son(n.ya, 'ya estaba contado.', 'ya estaban contados.') : '', mal.length ? 'Revise: ' + mal.join(', ') + '.' : ''].filter(Boolean).join(' ') });
      }
      function limpiar() { clearTimeout(pausa); inp.value = ''; cambio(); }
      function cambio() { poner.hidden = !inp.value; cam.hidden = !!inp.value; }
      function escrito() {
        var t = inp.value, l = pegados(t);
        if (!UI.codigo(t)) { limpiar(); return; }
        if (l) { varios(l); limpiar(); return; }
        if (anotar(leer(t)).que !== 'mal') limpiar(); else inp.select();
      }
      inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(pausa); escrito(); } });
      inp.addEventListener('paste', function (ev) { var l = pegados(ev.clipboardData && ev.clipboardData.getData('text')); if (l) { ev.preventDefault(); varios(l); limpiar(); } });
      inp.addEventListener('input', function () {
        cambio(); clearTimeout(pausa);
        // Un IMEI completo se cuenta solo: hay lectores que no mandan Enter, y el teclado del celular pega sin avisar
        pausa = setTimeout(function () { var l = pegados(inp.value) || [inp.value.trim()]; if (l.every(function (x) { return es15(x) && (porCodigo[x] || U.luhnOk(x)); })) escrito(); }, 250);
      });
      /** El lector escribe donde esté el cursor: si no es en el campo, se lo pasa. */
      function tecla(ev) {
        if (!inp.isConnected || ev.ctrlKey || ev.metaKey || ev.altKey || !/^[0-9A-Za-z]$/.test(ev.key) || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) || document.querySelector('dialog[open]')) return;
        inp.value = ''; inp.focus();
      }
      document.addEventListener('keydown', tecla);
      window.addEventListener('online', consultar);
      ctx.alSalir(function () { document.removeEventListener('keydown', tecla); window.removeEventListener('online', consultar); });

      // --- la cámara queda abierta ---
      /** Lo que está en la app se cuenta apenas se lee. Un código que no está puede ser el otro IMEI o el serial de una caja que sí (no se anotó al recibirla), o de una que sobra:
       *  se cuenta si siguen apuntándole. Los que se ven a la vez son de una sola caja, que queda con su IMEI. */
      function camara() {
        function sigue() { return !!caja.x && g.leidos.indexOf(caja.x) >= 0 && Date.now() - caja.t < MISMA_CAJA_MS; }
        function dicho(mas) { return { tipo: caja.r.tipo, texto: van.textContent + '\n' + (caja.r.que === 'sobra' ? textoSobra(caja.x) : caja.r.texto) + (mas || '') }; }
        UI.escanear({
          titulo: 'Contar ' + b.nombre,
          equipo: function (c) {
            var x = caja.x, e;
            c = UI.codigo(c); e = porCodigo[c];
            if (x && (caja.codigos[c] || (e && e.id === x.id))) {
              caja.t = Date.now();
              if (caja.duda) { // se vio entre dos lecturas de esta caja: es suyo
                caja.codigos[caja.duda] = true;
                if (es15(caja.duda) && !es15(x.c) && !x.id) { x.c = caja.duda; x.dice = ''; ultima = x; listo(); consultar(); }
                caja.duda = '';
              }
            }
            return e || { id: c === caja.duda || (caja.antes && c === caja.antes.c) ? c + ' ' + Date.now() : c }; // al que está en duda se le vuelve a preguntar mientras siga a la vista
          },
          alLeer: function (c) {
            var t = Date.now(), viva = sigue(), antes = caja.antes, r;
            c = UI.codigo(c);
            if (viva && caja.codigos[c]) return dicho(); // sigue ahí
            if (viva && antes && antes.c === c && !antes.id && g.leidos.indexOf(antes) >= 0) {
              g.leidos.splice(g.leidos.indexOf(antes), 1); listo();
              caja.antes = null; caja.codigos[c] = true;
              caja.r = { tipo: caja.r.tipo, que: caja.r.que, texto: caja.r.texto + '\nEl ' + c + ' es de esta misma caja: no se cuenta aparte.' };
              decir(caja.r);
              return dicho();
            }
            if (!porCodigo[c] && !g.leidos.some(function (y) { return y.c === c; }) && !(caja.duda === c && t - caja.desde >= OTRA_CAJA_MS)) {
              if (caja.duda !== c) { caja.duda = c; caja.desde = t; }
              return viva ? dicho('\nSi ya está leyendo otra caja, siga apuntándole hasta que la cuente.') :
                { tipo: 'adv', texto: van.textContent + '\nEl ' + c + ' no está en el inventario. Si la caja trae otro IMEI, apúntele a ese; si no, siga apuntando hasta que la cuente.' };
            }
            r = anotar(leer(c));
            caja = { x: r.x, r: r, t: t, codigos: {}, antes: r.otro };
            caja.codigos[c] = true;
            return dicho(r.otro ? '\nSi el ' + r.otro.c + ' es de esta misma caja, apúntele otra vez: es un solo equipo.' : '');
          },
          escribir: function () { inp.focus(); }
        });
      }

      // --- terminar ---
      function terminar() {
        var r = repartir(), f = r.faltan.length, s = r.sobran.length;
        UI.formulario({
          titulo: 'Terminar el conteo de ' + b.nombre, texto: 'Terminar y guardar', accion: 'guardarConteo',
          cuerpo: [h('strong', { class: 'cnt-van' }, van.textContent),
            U.aviso(f ? 'adv' : 'ok', f ? (f === 1 ? 'Falta 1 por contar: ' : 'Faltan ' + U.entero(f) + ' por contar: ') + porModelo(r.faltan) + '.\nSi termina ahora, ' + (f === 1 ? 'queda como faltante.' : 'quedan como faltantes.') : 'Están todos los que dice la app.'),
            s ? parrafo(s === 1 ? 'Sobra 1 o está en otra parte.' : 'Sobran ' + U.entero(s) + ' o están en otra parte.') : null,
            h('p', { class: 'nota' }, 'Contar no cambia el inventario: con el resultado a la vista decide qué hacer con cada uno.')],
          datos: function () {
            UI.falta(!g.leidos.length && esperados.length, 'Todavía no ha contado ningún equipo.');
            return { bodega_id: b.id, codigos: g.leidos.map(function (x) { return x.c; }), estaban: g.estaban, inicio: g.inicio };
          },
          alGuardar: function (d) {
            guardar(null);
            ctx.params = d ? { c: d.id } : {}; // sin la respuesta (se cayó la red), el conteo sí quedó: se ve de primero en el historial
            ctx.ir(ctx.sec, ctx.op, ctx.params, true);
            ctx.recargar(); ctx.avisar('ok', 'El conteo de ' + b.nombre + ' quedó guardado.');
          }
        });
      }

      ordenar(inv.equipos);
      var sigue = !!g;
      g = g || { bodega_id: b.id, bodega: b.nombre, inicio: ahora(), nombre: ctx.usuario.nombre, estaban: esperados.map(function (e) { return e.id; }), leidos: [] };
      U.vaciar(ctx.root).appendChild(h('section', { class: 'card pila cnt-cab' },
        h('div', { class: 'cnt-arriba' }, h('div', null, h('div', { class: 'cnt-bodega' }, b.nombre), van), boton('Terminar conteo', terminar, '', 'terminar')),
        regla, h('div', { class: 'con-boton' }, h('label', { class: 'campo' }, 'Escanee, escriba o pegue el IMEI', inp), cam, poner), msg));
      ctx.root.appendChild(tabs);
      ctx.root.appendChild(lista);
      ctx.root.appendChild(h('p', { class: 'nota' }, 'Lo que cuenta se va guardando en este aparato. Si cierra la app o se cae el internet, al volver a "Contar bodega" sigue donde iba.'));
      mostrar('faltan'); cambio(); pintar();
      if (sigue) { decir({ tipo: 'info', texto: 'Sigue el conteo que empezó ' + g.nombre + ' ' + hace(g.inicio) + '.' }); consultar(); }
      if (window.matchMedia('(pointer: fine)').matches) inp.focus(); // en el celular abriría el teclado
    }, function (e) {
      P.fallo(ctx, e);
      if (g) ctx.root.appendChild(U.aviso('info', 'Lo que ya contó de ' + g.bodega + ' sigue guardado en este aparato.'));
    });
  }

  // ---------- el resultado: qué hacer con cada diferencia ----------
  function resultado(ctx) {
    return API.llamar('getConteo', { id: ctx.params.c }).then(function (d) { pintarResultado(ctx, d); }, function (e) { P.fallo(ctx, e); });
  }
  function pintarResultado(ctx, d) {
    var admin = ctx.admin, root = U.vaciar(ctx.root), faltan = d.faltantes.filter(function (x) { return !x.resuelto; }).length;
    var mover = d.anulado ? [] : d.sobrantes.filter(function (x) { return x.trasladar; }), fuera = {};
    /** Después de hacer algo con una diferencia se vuelve a pedir: lo que ya se arregló aparece resuelto. */
    function hecho(dicho) { ctx.avisar('ok', dicho); return resultado(ctx); }
    function fila(x, estado, color, dice, botones, casilla) {
      return h('div', { class: 'cnt-fila', 'data-imei': x.imei }, casilla || null,
        h('span', { class: 'selec-txt' }, h('b', null, nombre(x) || x.imei), nombre(x) ? h('small', null, x.imei) : null, dice.filter(Boolean).map(function (t) { return h('small', null, t); })),
        U.sem(x.resuelto ? 'verde' : color, x.resuelto ? 'Resuelto' : estado),
        h('div', { class: 'acciones' }, (d.anulado ? [] : botones).concat(x.id ? boton('Ver ficha', function () { Equipos.ficha(ctx, { id: x.id, imei: x.imei, producto: x.producto }, { alCambiar: function () { resultado(ctx); } }); }, 'btn-peq', 'ficha') : [])));
    }
    function seccion(marca, titulo, nota, filas, pie) {
      if (filas.length) root.appendChild(h('section', { class: 'card cnt-lista activa', 'data-lista': marca }, h('h2', null, titulo + ' · ' + U.entero(filas.length)), h('p', { class: 'nota' }, nota), filas, pie || null));
    }
    function excel() {
      var enc = ['Resultado', 'Producto', 'Color', 'IMEI / serie', 'Qué decía la app', 'Cómo está hoy', 'Resuelto'], filas = [];
      if (admin) enc.push('Costo');
      [['No se encontró', d.faltantes], ['Sobra', d.sobrantes], ['Cambió mientras se contaba', d.cambios]].forEach(function (g) {
        g[1].forEach(function (x) {
          var f = [g[0], x.producto, x.color ? P.colorNorm(x.color) : '', x.imei, x.dice || 'En ' + d.bodega, x.hoy, x.resuelto === undefined ? '' : x.resuelto ? 'Sí' : 'No'];
          if (admin) f.push(P.nv(x.costo_total));
          filas.push(f);
        });
      });
      return [{ nombre: 'Diferencias', encabezados: enc, filas: filas }, hojaConteos([d])];
    }

    root.appendChild(h('section', { class: 'card pila' }, P.titulo(d.bodega, 'conteo', excel), h('p', { class: 'nota' }, 'Lo contó ' + d.usuario + ' · ' + U.fecha(d.fecha)),
      d.anulado ? U.aviso('adv', 'Este conteo está anulado.' + (d.anulado_motivo ? ' Motivo: ' + d.anulado_motivo : '')) : !d.faltaron && !d.sobraron ? U.aviso('ok', 'Todo cuadra: están todos los que dice la app y no sobra ninguno.') : null));
    root.appendChild(h('div', { class: 'kpis' }, P.kpi('Debía haber', U.entero(d.habia)), P.kpi('Se contaron', U.entero(d.contados)),
      P.kpi('Faltaron', U.entero(d.faltaron), faltan === d.faltaron ? '' : faltan ? 'Hoy siguen faltando ' + U.entero(faltan) : 'Ya se resolvieron'), P.kpi('Sobraron', U.entero(d.sobraron)),
      admin && faltan ? P.kpi('Costo de lo que falta', U.cop(d.costo_faltantes), d.sin_costo ? son(d.sin_costo, 'sin costo cargado', 'sin costo cargado') : '') : null));

    seccion('faltan', 'No se encontraron', d.consignacion ? 'El cliente no los tiene. Si los vendió o los devolvió, regístrelo en Cartera › Consignación.' : 'Búsquelos primero: pueden estar en otra bodega o haberse vendido sin registrar.' +
      (d.faltantes.some(function (x) { return !x.resuelto && x.imei === 'Sin IMEI'; }) ? ' El que dice "Sin IMEI" no se puede escanear: si su caja quedó en "Sobran", no la reciba: ' + (admin ? 'escríbale ese IMEI en su ficha.' : 'pídale al administrador que le escriba ese IMEI.') : ''), d.faltantes.map(function (x) {
      return fila(x, 'Falta', 'rojo', [x.resuelto ? 'Hoy: ' + x.hoy : admin ? (x.costo_total ? 'Costó ' + U.cop(x.costo_total) : 'Sin costo cargado') : ''],
        admin && !x.resuelto && !d.consignacion ? [boton('Dar de baja', function () { Equipos.baja(ctx, [x], function (r, dicho) { hecho(dicho); }); }, 'btn-peq btn-peligro', 'baja')] : []);
    }));

    var trasladar = UI.botonGuardar('Trasladar', {
      accion: 'trasladarEquipos',
      datos: function () { var l = marcados(); UI.falta(!l.length, 'Marque los que va a trasladar.'); return { imeis: l, bodega_destino: d.bodega_id }; },
      antes: function (x) { return U.confirmar('Trasladar para acá', '¿Pasar ' + equiposTxt(x.imeis.length) + ' a ' + d.bodega + '?', 'Sí, trasladar'); },
      alGuardar: function () { hecho('Listo: ya están en ' + d.bodega + '.'); }
    });
    function marcados() { return mover.filter(function (x) { return !fuera[x.imei]; }).slice(0, 300).map(function (x) { return x.imei; }); } // el servidor recibe 300 por traslado: los demás quedan para el siguiente
    function decirCuantos() { var n = marcados().length; trasladar.decir(n ? 'Trasladar ' + U.entero(n) + ' para acá' : 'Trasladar para acá'); }
    decirCuantos();
    seccion('sobran', 'Sobran o están en otra parte', d.consignacion ? 'Los tiene el cliente, pero la app decía otra cosa. Si se los dejó en consignación, regístrelo en Cartera › Consignación.' :
      'Se encontraron aquí, pero la app decía otra cosa.' + (d.sobrantes.some(function (x) { return x.recibir; }) ? ' Antes de recibir uno que no existe, mire si la caja trae otro IMEI.' : ''), d.sobrantes.map(function (x) {
      var cb = mover.indexOf(x) < 0 ? null : h('input', { type: 'checkbox', checked: true, 'aria-label': 'Trasladar ' + x.imei, onChange: function () { fuera[x.imei] = !cb.checked; decirCuantos(); } });
      return fila(x, 'Sobra', 'amarillo', ['La app decía: ' + x.dice, x.hoy === x.dice ? '' : 'Hoy: ' + x.hoy],
        x.recibir ? [boton('Recibir', function () { ctx.ir('compras', 'recepcion', { imei: x.imei, b: d.bodega_id }); }, 'btn-peq btn-pri', 'recibir')] : [], cb ? h('label', { class: 'cnt-marca' }, cb) : null);
    }), mover.length ? h('div', { class: 'pila cnt-pie' }, h('div', null, trasladar), trasladar.mensajes) : null);

    seccion('cambios', 'Cambiaron mientras se contaba', 'Se vendieron, se movieron o llegaron durante el conteo: ni faltan ni sobran.', d.cambios.map(function (x) {
      return fila(x, 'Cambió', 'info', [x.dice, x.hoy === x.dice ? '' : 'Hoy: ' + x.hoy], []);
    }));

    root.appendChild(h('div', { class: 'cnt-botones' }, boton('Ver todos los conteos', function () { ctx.ir('inventario', 'contar'); }, '', 'todos'),
      admin && !d.anulado ? boton('Anular conteo', function () {
        UI.pedirMotivo({
          titulo: 'Anular este conteo', texto: 'Queda en el historial como anulado y deja de ser el último de ' + d.bodega + '. El inventario no cambia.', boton: 'Anular conteo', accion: 'anularConteo',
          datos: function (m) { return { id: d.id, motivo: m }; }, alGuardar: function () { hecho('El conteo quedó anulado.'); }
        });
      }, 'btn-peligro', 'anular') : null));
  }

  window.Conteo = { texto: texto, linea: linea };
})();
