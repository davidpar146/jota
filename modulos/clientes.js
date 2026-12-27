/* JOTA · clientes y proveedores: lista, ficha, completar datos, unir repetidos y la ventana de crear o editar (window.Clientes). */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S;
  var POR_TANDA = 50;

  /* Las dos pantallas son la misma: aquí está lo que cambia. */
  var MODOS = {
    cliente: { uno: 'cliente', varios: 'clientes', titulo: 'Clientes', sec: 'ventas', op: 'clientes', es: function (t) { return tiene(t, 'cliente') || tiene(t, 'socio') || !t.tipo; } },
    proveedor: { uno: 'proveedor', varios: 'proveedores', titulo: 'Proveedores', sec: 'compras', op: 'proveedores', es: function (t) { return tiene(t, 'proveedor') || tiene(t, 'prestamista'); } }
  };
  var TIPOS = { cliente: 'Cliente', socio: 'Socio', proveedor: 'Proveedor', prestamista: 'Presta dinero' };
  var CIUDADES = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira', 'Cúcuta', 'Ibagué', 'Villavicencio', 'Manizales', 'Santa Marta'];
  var NOTA_MARGEN = 'En % sobre el costo o en pesos por equipo. Vacío = el general.';
  var MARGEN_MAL = 'El que está en la hoja no se entiende: escríbalo de nuevo. Vacío = el general.';
  var recuerdo = {};     // filtro y búsqueda de cada lista: al volver de una ficha queda como estaba
  var porAvisar = null;  // mensaje para la pantalla que se va a abrir (cambiar de pantalla borra los avisos)
  API.alEscribir(function (accion) { if (accion === 'cambioDePersona') { recuerdo = {}; porAvisar = null; } }); // lo que buscaba quien salió no le aparece al que entra

  // ---------- textos ----------
  function tiene(t, tipo) { return String(t.tipo || '').toLowerCase().split(/\s*[,|]\s*/).indexOf(tipo) >= 0; }
  function cuantos(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  var atraso = UI.atraso, semaforo = UI.semaforo;
  function chipDias(s, dias, vencida) {
    var x = semaforo(s, vencida);
    return U.sem(x.color, '● ' + x.texto + (x.color !== s ? ' hace ' + cuantos(vencida, 'día', 'días') : dias === null || dias === undefined || dias === '' ? ' (sin fecha)' : ' (' + cuantos(dias, 'día', 'días') + ')'));
  }
  function factura(f) { return f.numero ? 'Factura ' + f.numero : 'Factura sin número'; }
  /** Las mismas palabras de Compras › Por pagar: "Mercancía del pedido 12". */
  function cuentaTxt(c) {
    var s = String(c.concepto || 'Cuenta por pagar');
    return (UI.norm(s) === 'mercancia' ? 'Mercancía' : s.charAt(0).toUpperCase() + s.slice(1)) + (c.pedido_numero ? ' del pedido ' + c.pedido_numero : '');
  }
  /** El pie de estas ventanas queda fijo: el mensaje va dentro, para que un error no quede escondido debajo ni fuera de la vista. */
  function mensajeEnElPie(m) { m.dlg.classList.add('cli-dlg'); m.pie.insertBefore(m.mensajes, m.pie.firstChild); }
  function margenDe(tipo, valor) { return tipo && valor !== '' ? UI.margenTxt(tipo, valor) : 'El general'; }

  var telTxt = UI.telTxt;
  /** La misma regla del servidor (tercerosTelefono_), para avisar mientras se escribe. → {d: lo que se guarda, mal: qué le falta o le sobra} */
  function telefono(v) {
    var texto = String(v || '').trim(), otroPais = /^\(?\s*(\+|00)/.test(texto), d = texto.replace(/\D/g, '').replace(/^0+/, '');
    if (!texto) return { d: '', mal: '' };
    if (d.length === 10 && /^(3|60)/.test(d)) d = '57' + d;
    var colombia = d.slice(0, 2) === '57', min = colombia ? 12 : 10, max = colombia ? 12 : otroPais ? 15 : 10;
    if (colombia ? d.length === 12 : otroPais ? d.length >= min && d.length <= max : d.length === 11 && d.charAt(0) === '1') return { d: d, mal: '' };
    return { d: d, mal: !d ? 'Escriba el número.' : d.length < min ? 'Falta' + (min - d.length === 1 ? ' 1 número.' : 'n ' + (min - d.length) + ' números.') :
      d.length > max ? 'Sobra' + (d.length - max === 1 ? ' 1 número.' : 'n ' + (d.length - max) + ' números.') + (otroPais || colombia ? '' : ' Si es de otro país, escríbalo con + y el indicativo.') :
        'Un celular de Colombia empieza por 3. Si es de otro país, escríbalo con + y el indicativo.' };
  }
  /**
   * Muestra debajo del campo qué tiene mal el número o si ya es de otra ficha. alSalir: también dice lo que falta (mientras escribe todavía no).
   * completo: si está bien, dice cómo queda. Un número de Miami sin el +1 (305…) se guardaría como de Colombia: así se nota a tiempo.
   */
  function revisarTel(inp, nota, id, gente, alSalir, completo) {
    var r = telefono(inp.value), mal = r.mal && (alSalir || /^Sobra/.test(r.mal)) ? r.mal : '';
    var otro = !r.mal && r.d ? gente.filter(function (x) { return x.id !== id && x.activo !== false && telefono(telTxt(x.telefono_whatsapp)).d === r.d; })[0] : null;
    nota.textContent = mal || (otro ? 'Es el mismo de ' + otro.nombre + '.' : completo && r.d && !r.mal ? 'Queda ' + (r.d.slice(0, 2) === '57' ? '+57 ' : '') + telTxt(r.d) : '');
    nota.className = 'campo-nota' + (mal ? ' cli-mal' : otro ? ' cli-ojo' : '');
    inp.setAttribute('aria-invalid', mal ? 'true' : 'false');
  }
  function claveDocumento(v) {
    var s = String(v || '').toUpperCase().replace(/^\s*(NIT|C\.?C|C\.?E|RUT)[\s.:]*/, '').replace(/-\s*\d\s*$/, '').replace(/[^0-9A-Z]/g, '');
    return /\d{4}/.test(s) ? s : '';
  }
  function listaCiudades(gente) {
    var l = CIUDADES.slice(), hay = l.map(UI.norm);
    gente.forEach(function (x) { var c = String(x.ciudad || '').trim(); if (c && hay.indexOf(UI.norm(c)) < 0) { hay.push(UI.norm(c)); l.push(c); } });
    return l.sort(function (a, b) { return a.localeCompare(b); }).map(function (c) { return h('option', { value: c }); });
  }

  // ---------- nombres repetidos ----------
  var SOBRAN = /^(de|del|la|las|los|el|y|e|sas|sa|ltda|cia)$/; // no ayudan a distinguir a nadie
  /** La palabra como suena: PEREZ y PERES, MARTHA y MARTA, JHON y JOHN, QUINTERO y KINTERO quedan iguales. */
  function suena(p) {
    return p.replace(/h/g, '').replace(/g(?=[ei])/g, 'j').replace(/([gq])u(?=[ei])/g, '$1').replace(/c(?=[ei])/g, 's').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/v/g, 'b').replace(/w/g, 'u').replace(/y/g, 'i').replace(/(.)\1+/g, '$1');
  }
  /** ¿Son la misma palabra? 1 = igual; perdona una letra de más, de menos, cambiada o volteada (en las largas), la palabra cortada (ALEX) y la inicial (J). 0 = otra. */
  function palabraIgual(a, b) {
    if (a === b) return 1;
    var corta = a.length < b.length ? a : b, larga = corta === a ? b : a, n = larga.length, empieza = larga.indexOf(corta) === 0, genero = /(ea|es|a|o)$/, m = [], i, j;
    if (!empieza && (corta.length < 5 || n - corta.length > n / 5)) return 0;
    if (a.replace(genero, '') === b.replace(genero, '')) return 0; // CAMILO y CAMILA, LUIS y LUISA, ANDRÉS y ANDREA: otra persona
    if (empieza) return corta.length < 3 ? 0.8 : corta.length === 3 || /^d?es$/.test(larga.slice(corta.length)) ? 0 : 0.9; // MARTÍN no es MARTÍNEZ
    for (i = 0; i <= a.length; i++) {
      m[i] = [i];
      for (j = 1; j <= b.length; j++) {
        m[i][j] = !i ? j : Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? m[i - 2][j - 2] + 1 : 99);
      }
    }
    i = 1 - m[a.length][b.length] / n;
    return i >= 0.8 ? i : 0;
  }
  /** Una ficha lista para comparar: sus palabras y lo que por sí solo dice que es la misma (número, documento o el nombre pegado). */
  function porPartes(t) {
    var todas = UI.norm(t.nombre).replace(/[^a-z0-9]+/g, ' ').trim().split(' '), p = todas.filter(function (x) { return !SOBRAN.test(x); });
    p = (p.length ? p : todas).map(suena).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
    var tel = telefono(telTxt(t.telefono_whatsapp)).d, doc = claveDocumento(t.documento), junto = p.join('');
    return { t: t, p: p, claves: [tel ? 'tel ' + tel : '', doc ? 'doc ' + doc : '', junto ? 'nom ' + junto : ''] };
  }
  /** Prepara la lista: en qué fichas sale cada palabra. Así cada una se compara solo con las que tienen algo en común, y no con todas. */
  function paraComparar(gente) {
    var donde = {}, clave = {}, vistas = {}, fichas = gente.map(porPartes);
    fichas.forEach(function (x, i) {
      x.p.forEach(function (w) { (donde[w] = donde[w] || []).push(i); });
      x.claves.forEach(function (k) { if (k) (clave[k] = clave[k] || []).push(i); });
    });
    var palabras = Object.keys(donde);
    return {
      fichas: fichas, donde: donde, clave: clave,
      /** Las palabras de la lista que son la misma que w → {palabra: qué tanto}. */
      como: function (w) {
        if (!vistas[w]) { vistas[w] = {}; palabras.forEach(function (x) { var g = palabraIgual(w, x); if (g) vistas[w][x] = g; }); }
        return vistas[w];
      },
      /** JUAN sale en muchos nombres y dice poco; un apellido raro dice mucho. */
      peso: function (w) { return w.length < 3 ? 0.2 : 1 / (donde[w] ? donde[w].length : 1); }
    };
  }
  /**
   * Fichas que pueden ser la misma persona → [{t, por, s (parecido), seguro}], la más parecida primero.
   * seguro = coinciden dos palabras o una poco común: alcanza para avisar sin que lo pidan. Las demás solo se sugieren al unir.
   */
  function parecidos(t, base) {
    var yo = porPartes(t), mirar = {}, out = [];
    yo.p.forEach(function (a) { Object.keys(base.como(a)).forEach(function (b) { base.donde[b].forEach(function (i) { mirar[i] = true; }); }); });
    yo.claves.forEach(function (k) { (k && base.clave[k] || []).forEach(function (i) { mirar[i] = true; }); });
    Object.keys(mirar).forEach(function (i) {
      var x = base.fichas[i], igual = yo.claves.map(function (k, j) { return !!k && k === x.claves[j]; }), s = igual[0] || igual[1] ? 2 : igual[2] ? 1 : 0, seguro = true;
      if (x.t.id === t.id) return;
      if (!s) {
        var corto = yo.p.length <= x.p.length ? yo.p : x.p, largo = corto === yo.p ? x.p : yo.p, total = 0, pesa = 0, iguales = 0;
        corto.forEach(function (a) {
          var mejor = 0, w = base.peso(a), como = base.como(a);
          largo.forEach(function (b) { var g = como[b] || (base.donde[b] ? 0 : palabraIgual(a, b)); if (g > mejor) { mejor = g; w = Math.min(base.peso(a), base.peso(b)); } });
          total += w; pesa += w * mejor; if (mejor) iguales++;
        });
        s = pesa / total;
        seguro = s >= 0.8 && (iguales > 1 || pesa >= 0.45);
      }
      if (s >= 0.6) out.push({ t: x.t, s: s, seguro: seguro, por: igual[0] ? 'El mismo WhatsApp' : igual[1] ? 'El mismo documento' : 'Nombre parecido' });
    });
    return out.sort(function (a, b) { return b.s - a.s; });
  }
  /** Para la lista: a cada ficha que parece repetida, con cuál se parece. {id: {t, por}} */
  function repetidos(gente) {
    var m = {}, base;
    if (gente.length > 1000) return m; // con tantas, un celular se quedaría pegado al abrir la lista; "Unir con un repetido" las sigue sugiriendo
    base = paraComparar(gente);
    gente.forEach(function (t) { var x = parecidos(t, base).filter(function (y) { return y.seguro; })[0]; if (x) m[t.id] = x; });
    return m;
  }

  // ---------- crear o editar ----------
  /**
   * Ventana para crear o editar (la usan los demás módulos dentro de las suyas).
   * o: {tipo:'cliente'|'proveedor'|…, nombre (lo que ya se escribió), foco (campo donde empezar)}. Resuelve el tercero guardado, o null si se cancela.
   */
  function editar(ctx, t, o) {
    o = o || {};
    var nuevo = !t || !t.id, tipo = TIPOS[o.tipo] ? o.tipo : 'cliente', gente = [], base = null;
    t = t || {};
    return new Promise(function (listo) {
      var c = {}, ini = {}, marcas = {}, idCiudades = 'cli-ciudades-' + Date.now();
      function texto(k, etiqueta, op, valor) {
        c[k] = UI.campoTexto(etiqueta, Object.assign({ valor: valor === undefined ? t[k] : valor }, op));
        ini[k] = c[k].valor();
        return c[k].nodo;
      }
      var yaHay = h('div', { class: 'cli-yahay', role: 'status' }), notaTel = h('span', { class: 'campo-nota' }), ciudades = h('datalist', { id: idCiudades });
      var nombre = texto('nombre', 'Nombre', { max: 120, ejemplo: 'Nombre de la persona o del negocio' }, nuevo ? o.nombre || '' : undefined);
      var tel = texto('telefono_whatsapp', 'WhatsApp', { tipo: 'tel', max: 30, ejemplo: '300 123 4567' }, telTxt(t.telefono_whatsapp));
      var ciudad = texto('ciudad', 'Ciudad', { max: 60 }), documento = texto('documento', 'Cédula o NIT', { max: 30 });
      tel.appendChild(notaTel); ciudad.appendChild(ciudades);
      c.ciudad.input.setAttribute('list', idCiudades);
      c.nombre.input.setAttribute('autocapitalize', 'characters');

      // solo administrador: crédito, margen y tipo de ficha
      var credito = null, plazo, margen, nivel, cupo, tipos = null;
      if (ctx.admin) {
        plazo = UI.campoDinero('Plazo de crédito', { prefijo: '', sufijo: 'días', valor: t.plazo_dias, nota: 'Vacío = el general.' });
        margen = UI.campoMargen('Margen para este cliente', { tipo: t.margen_tipo, valor: t.margen_revisar ? '' : t.margen_valor, nota: t.margen_revisar ? MARGEN_MAL : NOTA_MARGEN });
        nivel = UI.campoLista('Nivel de precio', [{ id: '', texto: 'Sin nivel' }, 'A', 'B', 'C', { id: 'SOCIO', texto: 'Socio' }], { valor: t.nivel_precio || '', nota: 'Solo se usa con los equipos que no tienen costo cargado. El Socio sin margen propio usa el margen de los socios.' });
        cupo = UI.campoDinero('Cupo de crédito', { valor: t.cupo_cop, nota: 'Hasta cuánto le puede quedar debiendo. Vacío = sin límite.' });
        credito = h('div', { class: 'pila' }, h('div', { class: 'campos' }, margen.nodo, plazo.nodo, cupo.nodo));
        tipos = h('div', { class: 'campo' }, 'Esta ficha es de', h('div', { class: 'cli-tipos' }, Object.keys(TIPOS).map(function (k) {
          marcas[k] = UI.casilla(TIPOS[k], nuevo ? k === tipo || (tipo === 'socio' && k === 'cliente') : tiene(t, k), function (si) { if (k === 'socio' && si) marcas.cliente.poner(true); verCredito(); });
          return marcas[k].nodo;
        })));
      }
      function esCliente() { return !marcas.cliente || marcas.cliente.valor() || marcas.socio.valor(); }
      function verCredito() { if (credito) { credito.classList.toggle('oculto', !esCliente()); nivel.nodo.classList.toggle('oculto', !esCliente()); } }
      function tipoElegido() { return Object.keys(TIPOS).filter(function (k) { return marcas[k].valor(); }).join(','); }
      var iniTipo = tipos ? tipoElegido() : '', iniMargen = margen && !t.margen_revisar ? JSON.stringify(margen.valor()) : ''; // el mal escrito se cambia siempre: dejarlo vacío es volver al general

      var m = UI.formulario({
        titulo: nuevo ? { cliente: 'Nuevo cliente', proveedor: 'Nuevo proveedor', socio: 'Nuevo socio', prestamista: 'Nuevo prestamista' }[tipo] : 'Editar ' + t.nombre,
        accion: 'guardarTercero',
        propia: nuevo, // el que se crea no usa nada de la pantalla: se puede ir escribiendo
        cuerpo: [
          nombre, yaHay, h('div', { class: 'campos' }, tel, ciudad, documento), credito,
          h('details', { class: 'cli-mas', open: !nuevo }, h('summary', null, 'Más datos'), h('div', { class: 'pila' },
            h('div', { class: 'campos cli-largos' }, texto('direccion', 'Dirección', { max: 160 }), texto('correo', 'Correo', { tipo: 'email', max: 120 }), nivel ? nivel.nodo : null),
            texto('nota', 'Nota', { largo: true, max: 500, nota: ctx.admin ? 'El asistente también la ve.' : '' }), tipos))
        ],
        datos: function () {
          var d = {}, r = telefono(c.telefono_whatsapp.valor()), g;
          UI.falta(!c.nombre.valor(), 'Escriba el nombre.');
          if (r.mal && (nuevo || c.telefono_whatsapp.valor() !== ini.telefono_whatsapp)) { c.telefono_whatsapp.input.focus(); throw new Error('Revise el WhatsApp. ' + r.mal); }
          Object.keys(c).forEach(function (k) { if (nuevo ? c[k].valor() : c[k].valor() !== ini[k]) d[k] = c[k].valor(); });
          if (tipos) {
            UI.falta(!tipoElegido(), 'Marque si la ficha es de un cliente o de un proveedor.');
            if (nuevo || tipoElegido() !== iniTipo) d.tipo = tipoElegido();
            if (esCliente()) {
              if (String(plazo.valor() === null ? '' : plazo.valor()) !== String(U.num(t.plazo_dias) || '')) d.plazo_dias = plazo.valor() === null ? '' : plazo.valor();
              if (String(cupo.valor() === null ? '' : cupo.valor()) !== String(t.cupo_cop === undefined ? '' : t.cupo_cop)) d.cupo_cop = cupo.valor() === null ? '' : cupo.valor();
              if (nivel.valor() !== (t.nivel_precio || '')) d.nivel_precio = nivel.valor();
              g = margen.valor();
              if (JSON.stringify(g) !== iniMargen) { d.margen_tipo = g ? g.tipo : ''; d.margen_valor = g ? g.valor : ''; }
            }
          } else if (nuevo) d.tipo = tipo;
          if (nuevo) return d;
          if (!Object.keys(d).length) { m.cerrar(t); return null; } // no cambió nada: no hay qué guardar
          d.id = t.id;
          return d;
        },
        alCerrar: function (v) { if (v !== true) listo(v || null); }, // true = se guardó: responde alGuardar
        alFallar: function (e) { if (e.code !== 'RED' && e.code !== 'AUTH') traerGente(); }, // otra persona pudo crear esa ficha hace un momento: el botón para usarla sale con la lista de ahora
        alGuardar: listo
      });
      mensajeEnElPie(m);
      verCredito();

      /* Antes de crear: ¿ya está? Se ofrece usar esa ficha (si era solo proveedor, de una vez queda también como cliente). */
      function pintarYaHay() {
        U.vaciar(yaHay);
        if (!nuevo || !base || c.nombre.valor().length < 2) return;
        var l = parecidos({ nombre: c.nombre.valor(), telefono_whatsapp: c.telefono_whatsapp.valor(), documento: c.documento.valor() }, base).filter(function (x) { return x.seguro; }).slice(0, 3);
        if (!l.length) return;
        yaHay.appendChild(h('span', null, '¿Ya está en la lista? Toque el nombre para usar esa ficha y no repetirla:'));
        l.forEach(function (x) {
          var b = tiene(x.t, tipo) ? h('button', { type: 'button', class: 'btn btn-peq', onClick: function () { m.cerrar(x.t); } }, x.t.nombre) :
            UI.botonGuardar(x.t.nombre, { accion: 'guardarTercero', clase: 'btn-peq', msg: m.mensajes, datos: function () { return { id: x.t.id, tipo: x.t.tipo + ',' + tipo }; }, alGuardar: function (d) { m.cerrar(d); } });
          b.setAttribute('data-usar', x.t.id);
          yaHay.appendChild(b);
        });
      }
      var espera = null;
      c.nombre.input.addEventListener('input', function () { clearTimeout(espera); espera = setTimeout(pintarYaHay, 250); });
      c.telefono_whatsapp.input.addEventListener('input', function () { revisarTel(c.telefono_whatsapp.input, notaTel, t.id, gente, false, true); });
      c.telefono_whatsapp.input.addEventListener('blur', function () { revisarTel(c.telefono_whatsapp.input, notaTel, t.id, gente, true, c.telefono_whatsapp.valor() !== ini.telefono_whatsapp); });
      // la lista solo sirve para avisar de repetidos y sugerir ciudades: la ventana no la espera
      function traerGente() {
        UI.terceros('').then(function (l) {
          gente = l; base = paraComparar(l);
          U.vaciar(ciudades); listaCiudades(l).forEach(function (x) { ciudades.appendChild(x); });
          pintarYaHay();
        }, function () { /* el servidor igual revisa al guardar */ });
      }
      traerGente();
      if (o.foco && c[o.foco]) c[o.foco].input.focus(); else if (nuevo) c[c.nombre.valor() ? 'telefono_whatsapp' : 'nombre'].input.focus();
    });
  }
  window.Clientes = { editar: editar };

  // ---------- pantallas ----------
  S.clientes = function (ctx) { return pantalla(ctx, 'cliente'); };
  S.proveedores = function (ctx) { return pantalla(ctx, 'proveedor'); };

  function pantalla(ctx, modo) {
    P.cargando(ctx.root);
    if (ctx.params.t) ctx.releer = function () { return ficha(ctx, modo, ctx.params.t); }; // sigue en la pestaña que tenga abierta
    var p = ctx.params.t ? ficha(ctx, modo, ctx.params.t) : gente(ctx, modo).then(function (l) { (ctx.params.completar ? completar : lista)(ctx, modo, l); });
    return p.then(function () { if (porAvisar) ctx.avisar(porAvisar[0], porAvisar[1]); porAvisar = null; }, function (e) {
      P.fallo(ctx, e);
      if (ctx.params.t) ctx.root.appendChild(volver(ctx, modo));
    });
  }
  /** Los clientes (o proveedores) con lo que deben (o lo que se les debe). Vienen también los inactivos: uno que todavía debe no se puede perder de vista. */
  function gente(ctx, modo) {
    var q = modo === 'cliente' ? { con_a_favor: true, incluirInactivos: true } : { con_deuda: true, incluirInactivos: true };
    return Promise.all([UI.leer('listarTerceros', q), modo === 'cliente' ? UI.leer('getCartera') : []]).then(function (r) {
      var debe = {};
      r[1].forEach(function (c, i) { debe[c.tercero_id] = { debe: U.num(c.saldo), dias: c.dias, semaforo: c.semaforo, vencida: atraso(c.facturas || []), orden: i }; });
      return r[0].map(function (t) {
        return Object.assign({ debe: modo === 'cliente' ? 0 : U.num(t.por_pagar_total_cop) + U.num(t.prestamo_cop), orden: 0 }, t, debe[t.id]);
      }).filter(function (t) { return MODOS[modo].es(t) || viva(t); }); // con una cuenta viva sale aunque la ficha esté marcada de otra cosa
    });
  }
  /** ¿Queda plata pendiente con esta ficha? Entonces no se esconde, aunque esté inactiva: el total de la lista es el de la cartera. */
  function viva(t) { return t.debe > 0 || U.num(t.a_favor) > 0; }
  function volver(ctx, modo) {
    return h('div', null, h('button', { type: 'button', class: 'btn-enlace cli-volver', onClick: function () { ctx.ir(MODOS[modo].sec, MODOS[modo].op); } }, '‹ Todos los ' + MODOS[modo].varios));
  }
  function abrirFicha(ctx, modo, id) {
    var mem = recuerdo[modo];
    if (mem) { mem.volver = true; mem.y = window.scrollY; }
    ctx.ir(MODOS[modo].sec, MODOS[modo].op, { t: id });
  }
  function etiquetas(t, modo, admin) {
    var l = [];
    if (tiene(t, 'socio')) l.push(U.sem('info', 'Socio'));
    if (admin && modo === 'cliente' && tiene(t, 'proveedor')) l.push(U.sem('gris', 'También proveedor'));
    if (modo === 'proveedor' && tiene(t, 'prestamista')) l.push(U.sem('gris', 'Presta dinero'));
    if (modo === 'proveedor' && tiene(t, 'cliente')) l.push(U.sem('gris', 'También cliente'));
    if (t.activo === false) l.push(U.sem('gris', 'Inactivo'));
    return l.length ? h('span', { class: 'cli-etiquetas' }, l) : null;
  }
  /** En el celular cada fila es una tarjeta: los datos vacíos se esconden para que sea corta. */
  function sinVacios(tabla) {
    Array.prototype.forEach.call(tabla.querySelectorAll('tbody td'), function (td) { if (td.textContent === '—') td.classList.add('sin'); });
    return tabla;
  }
  function crearDesde(ctx, modo, nombre) {
    editar(ctx, null, { tipo: modo, nombre: nombre }).then(function (t) {
      if (!t) return;
      var donde = MODOS[modo].es(t) || !ctx.admin ? modo : modo === 'cliente' ? 'proveedor' : 'cliente'; // el administrador pudo cambiarle el tipo en la misma ventana
      porAvisar = ['ok', t.nombre + ' quedó en la lista de ' + MODOS[donde].varios + '.'];
      abrirFicha(ctx, donde, t.id);
    });
  }

  // ---------- lista ----------
  function lista(ctx, modo, todos) {
    var M = MODOS[modo], esCli = modo === 'cliente', mem = recuerdo[modo], vigentes, pares, filtros;
    if (!mem || !mem.volver) mem = recuerdo[modo] = { filtro: '', texto: '', ver: POR_TANDA, y: 0 };
    var y = mem.y; mem.volver = false;
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar ' + M.varios }), zona = h('section', { class: 'card tabla cli-lista' });
    var buscar = UI.buscador('Buscar por nombre, ciudad, teléfono o documento', function (t) { mem.texto = t; mem.ver = POR_TANDA; pintar(); });
    buscar.input.value = mem.texto;
    var cab = h('div', { class: 'cli-cab' }, buscar.nodo,
      h('button', { type: 'button', class: 'btn btn-pri', 'data-accion': 'nuevo', 'aria-label': 'Nuevo ' + M.uno, onClick: function () { crearDesde(ctx, modo, ''); } }, h('span', null, '＋ Nuevo', h('span', { class: 'cli-ancho' }, ' ' + M.uno))));
    var todo = U.vaciar(ctx.root).appendChild(h('div', { class: 'cli' }, cab, chips, zona));
    function completarBtn(texto) { return h('button', { type: 'button', class: 'btn', 'data-accion': 'completar', onClick: function () { ctx.ir(M.sec, M.op, { completar: '1' }); } }, texto); }

    /** Pone lo que llegó: el aviso, los filtros y la tabla. El buscador no se rehace: ahí puede estar escribiendo. */
    function poner(todos) {
      var activos = todos.filter(function (x) { return x.activo !== false; }), sinWa = activos.filter(function (x) { return !x.telefono_whatsapp; }), pendientes = Object.keys(borrador(ctx, modo, activos)).length;
      vigentes = todos.filter(function (x) { return x.activo !== false || viva(x); }); pares = ctx.admin ? repetidos(activos) : {};
      filtros = [
        { id: '', texto: 'Todos', l: vigentes },
        { id: 'debe', texto: esCli ? 'Con saldo' : 'Se les debe', l: vigentes.filter(function (x) { return x.debe > 0; }).sort(function (a, b) { return a.orden - b.orden || b.debe - a.debe; }) },
        { id: 'favor', texto: 'Con saldo a favor', l: vigentes.filter(function (x) { return x.a_favor > 0; }), opcional: true },
        { id: 'sinwa', texto: 'Sin WhatsApp', l: sinWa },
        { id: 'repetidos', texto: 'Posibles repetidos', opcional: true, l: activos.filter(function (x) { return pares[x.id]; }).sort(function (a, b) { return grupo(a).localeCompare(grupo(b)); }) },
        { id: 'inactivos', texto: 'Inactivos', l: ctx.admin ? todos.filter(function (x) { return x.activo === false; }) : [], opcional: true }
      ].filter(function (f) { return !f.opcional || f.l.length; }); // los que no siempre hacen falta salen solo cuando tienen a alguien
      Array.prototype.forEach.call(todo.querySelectorAll('.cli-llamado, .cli-cab [data-accion="completar"]'), function (n) { n.remove(); });
      if (pendientes || sinWa.length) todo.insertBefore(h('div', { class: 'aviso ' + (pendientes ? 'adv' : 'info') + ' cli-llamado' },
        h('span', null, pendientes ? 'Tiene datos de ' + cuantos(pendientes, M.uno, M.varios) + ' escritos y sin guardar.' :
          (sinWa.length === activos.length && activos.length > 1 ? 'Ningún ' + M.uno + ' tiene WhatsApp. ' : cuantos(sinWa.length, M.uno + ' no tiene', M.varios + ' no tienen') + ' WhatsApp. ') + (esCli ? 'Con el número, la remisión y el estado de cuenta se envían en un toque.' : 'Escríbalos todos en una sola pantalla.')),
        completarBtn(pendientes ? 'Continuar' : 'Completar datos')), cab);
      else if (activos.length) cab.appendChild(completarBtn('Completar datos'));
      pintar();
    }
    /** Los dos de una pareja quedan juntos en la lista. */
    function grupo(x) { return [x.nombre, pares[x.id].t.nombre].sort(function (a, b) { return a.localeCompare(b); }).join('|'); }

    function buscados(l) {
      var partes = UI.norm(mem.texto).split(' ').filter(Boolean);
      if (!partes.length) return l;
      return l.filter(function (x) {
        var t = UI.norm([x.nombre, x.ciudad, x.telefono_whatsapp, telTxt(x.telefono_whatsapp), x.documento, String(x.documento || '').replace(/\D/g, ''), x.correo].join(' '));
        return partes.every(function (p) { return t.indexOf(p) >= 0; });
      });
    }
    function nombreDe(x) {
      return [h('button', { type: 'button', class: 'btn-enlace', onClick: function () { abrirFicha(ctx, modo, x.id); } }, x.nombre), etiquetas(x, modo, ctx.admin),
        mem.filtro === 'repetidos' && pares[x.id] ? h('small', { class: 'cli-pareja' }, pares[x.id].por + (pares[x.id].por === 'Nombre parecido' ? ' a ' : ' de ') + pares[x.id].t.nombre) : null];
    }
    function pintar() {
      var f = filtros.filter(function (x) { return x.id === mem.filtro; })[0] || filtros[0], l = buscados(f.l), total = l.reduce(function (s, x) { return s + x.debe; }, 0);
      mem.filtro = f.id;
      U.vaciar(chips);
      filtros.forEach(function (x) {
        chips.appendChild(h('button', { type: 'button', class: 'chip', 'data-filtro': x.id || 'todos', 'aria-pressed': x === f ? 'true' : 'false', onClick: function () { mem.filtro = x.id; mem.ver = POR_TANDA; pintar(); } }, x.texto, h('span', { class: 'num' }, x.l.length)));
      });
      var cols = [
        { t: esCli ? 'Cliente' : 'Proveedor', v: nombreDe, prin: true },
        { t: 'WhatsApp', v: function (x) { return telTxt(x.telefono_whatsapp) || h('span', { class: 'cli-falta' }, 'Sin WhatsApp'); }, cls: 'cli-tel' },
        { t: 'Ciudad', v: function (x) { return x.ciudad; }, cls: 'cli-ciu' }
      ].concat(esCli ? [
        { t: 'Debe', v: function (x) { var f = x.a_favor ? h(x.debe ? 'small' : 'span', { class: 'positivo' }, 'A favor ' + U.cop(x.a_favor)) : null; return x.debe ? [h('div', null, U.cop(x.debe)), f] : f || ''; }, n: true, cls: 'cli-debe' },
        { t: 'Estado', v: function (x) { return x.debe ? chipDias(x.semaforo, x.dias, x.vencida) : ''; }, cls: 'cli-est' }
      ] : [
        { t: 'En USDT', v: function (x) { return x.por_pagar_usdt ? UI.usdt(x.por_pagar_usdt) : ''; }, n: true, cls: 'cli-est' },
        // en el celular no hay títulos de columna: cada valor dice qué es, y si es lo único que se le debe no se repite
        { t: 'En pesos', v: function (x) { return [x.por_pagar_cop ? h('div', { class: x.por_pagar_cop === x.debe ? 'cli-ancho' : null }, h('span', { class: 'cli-et' }, 'En pesos: '), U.cop(x.por_pagar_cop)) : null, x.prestamo_cop ? h('div', null, 'Préstamo ' + U.cop(x.prestamo_cop)) : null, x.por_pagar_cop || x.prestamo_cop ? null : '—']; }, n: true, cls: 'cli-mar' },
        { t: 'Se le debe hoy', v: function (x) { return x.debe ? U.cop(x.debe) : ''; }, n: true, cls: 'cli-debe' }
      ]);
      if (esCli && ctx.admin) cols.push({ t: 'Margen', v: function (x) { return x.margen_revisar ? [h('span', { class: 'cli-et' }, 'Margen: '), h('span', { class: 'cli-falta' }, 'Revisar')] : x.margen_tipo && x.margen_valor !== '' ? [h('span', { class: 'cli-et' }, 'Margen: '), UI.margenTxt(x.margen_tipo, x.margen_valor)] : h('span', { class: 'cli-ancho' }, 'General'); }, cls: 'cli-mar' });
      var vacio = h('div', { class: 'pila', style: 'align-items:center' }, !vigentes.length && !mem.texto && !f.id ? 'Todavía no hay ' + M.varios + '. Toque “＋ Nuevo ' + M.uno + '” para crear el primero.' :
        mem.texto ? 'Ningún ' + M.uno + ' coincide con “' + mem.texto + '”' + (f.id ? ' en “' + f.texto + '”.' : '.') : 'Ningún ' + M.uno + ' en “' + f.texto + '”.',
      mem.texto && !f.id ? h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'crear-buscado', onClick: function () { crearDesde(ctx, modo, mem.texto.toUpperCase()); } }, '＋ Crear ' + mem.texto.toUpperCase()) : null);
      U.vaciar(zona).appendChild(P.titulo(cuantos(l.length, M.uno, M.varios), M.varios, function () { return [hoja(l)]; }));
      if (f.id === 'repetidos') zona.appendChild(h('p', { class: 'nota' }, 'Pueden ser la misma persona escrita de dos formas. Abra la ficha que quiere conservar y toque “Unir con un repetido”.'));
      if (!esCli && total) zona.appendChild(h('p', { class: 'nota' }, 'Lo que está en USDT se muestra en pesos a la tasa de hoy.'));
      zona.appendChild(sinVacios(P.tabla(cols, l.slice(0, mem.ver), {
        vacio: vacio, clic: function (x) { abrirFicha(ctx, modo, x.id); },
        pie: total ? (esCli ? ['Total', '', '', U.cop(total), ''].concat(ctx.admin ? [''] : []) : ['Total', '', '', '', '', U.cop(total)]) : null
      })));
      if (l.length > mem.ver) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { mem.ver += POR_TANDA; pintar(); } }, 'Ver más (' + (l.length - mem.ver) + ')')));
    }
    function hoja(l) {
      var enc = [esCli ? 'Cliente' : 'Proveedor', 'WhatsApp', 'Documento', 'Ciudad', 'Dirección', 'Correo'].concat(esCli ? ['Debe', 'Días', 'Estado', 'A favor', 'Plazo (días)'] : ['Se le debe en USDT', 'Se le debe en pesos', 'Préstamo (sin intereses)', 'Total hoy en pesos']);
      if (esCli && ctx.admin) enc.push('Margen', 'Margen en', 'Nivel');
      enc.push('Nota');
      if (ctx.admin) enc.push('Ficha');
      return { nombre: M.titulo, encabezados: enc, filas: l.map(function (x) {
        var f = [x.nombre, x.telefono_whatsapp || '', x.documento || '', x.ciudad || '', x.direccion || '', x.correo || ''].concat(esCli ? [x.debe, P.nv(x.dias), x.debe ? semaforo(x.semaforo, x.vencida).texto : '', U.num(x.a_favor), P.nv(x.plazo_dias)] :
          [U.num(x.por_pagar_usdt), U.num(x.por_pagar_cop), U.num(x.prestamo_cop), x.debe]);
        if (esCli && ctx.admin) f.push(x.margen_revisar ? '' : P.nv(x.margen_valor), x.margen_revisar ? 'Revisar' : x.margen_tipo === 'cop' ? '$ por equipo' : x.margen_tipo ? '%' : 'El general', x.nivel_precio || '');
        f.push(x.nota || '');
        if (ctx.admin) f.push(x.activo === false ? 'Inactiva' : 'Activa');
        return f;
      }) };
    }
    ctx.releer = function () { return gente(ctx, modo).then(poner); };
    poner(todos);
    if (y && ctx.root.isConnected) window.scrollTo(0, y); // si llegó tarde y ya está en otra pantalla, no se la mueve
    mem.y = 0;
  }

  // ---------- ficha ----------
  function ficha(ctx, modo, id) {
    return UI.leer('getTercero', modo === 'cliente' ? { id: id } : { id: id, con_deuda: true }).then(function (d) {
      var t = d.tercero, esCli = modo === 'cliente', activo = t.activo !== false, otro = esCli ? 'proveedor' : 'cliente', wa = t.telefono_whatsapp;
      function editarla(foco) { editar(ctx, t, { tipo: modo, foco: foco }).then(function (x) { if (x) { ctx.avisar('ok', 'Los datos de ' + x.nombre + ' quedaron guardados.'); ctx.recargar(); } }); }
      function linea(l, clase) { l = l.filter(Boolean); return l.length ? h('p', { class: clase || null }, l.join(' · ')) : null; }
      var condiciones = esCli ? ['Plazo de crédito: ' + cuantos(d.plazo, 'día', 'días'), ctx.admin ? 'Margen: ' + (d.margen_efectivo.revisar ? 'por revisar' : UI.margenTxt(d.margen_efectivo.tipo, d.margen_efectivo.valor) + { cliente: ' (propio)', socio: ' (el de los socios)', general: ' (el general)' }[d.margen_efectivo.origen]) : '', ctx.admin && t.nivel_precio ? 'Nivel ' + (t.nivel_precio === 'SOCIO' ? 'Socio' : t.nivel_precio) : ''] : [];
      var pest = esCli ? pestanasCliente(ctx, d) : pestanasProveedor(ctx, d);
      U.vaciar(ctx.root).appendChild(h('div', { class: 'cli' }, volver(ctx, modo),
        activo ? null : h('div', { class: 'aviso adv cli-llamado' }, h('span', null, d.unido_a ? 'Esta ficha se unió con ' + d.unido_a.nombre + ': sus facturas y abonos están allá.' : 'Esta ficha está inactiva: no aparece al vender ni al comprar.'),
          d.unido_a && d.unido_a.id ? h('button', { type: 'button', class: 'btn', 'data-accion': 'ver-unido', onClick: function () { ctx.ir(ctx.sec, ctx.op, { t: d.unido_a.id }); } }, 'Ver esa ficha') : null, ctx.admin ? botonActivar(ctx, t) : null),
        esCli && ctx.admin && t.margen_revisar ? h('div', { class: 'aviso adv cli-llamado' }, h('span', null, 'El margen de este cliente está mal escrito en la hoja y no se puede usar. Escríbalo de nuevo.'),
          h('button', { type: 'button', class: 'btn', 'data-accion': 'corregir-margen', onClick: function () { cambiarMargen(ctx, t); } }, 'Corregir el margen')) : null,
        h('section', { class: 'card cli-quien' },
          h('div', { class: 'cli-datos' }, h('h2', null, t.nombre), etiquetas(t, modo, ctx.admin),
            linea([telTxt(wa), t.documento, t.ciudad]), wa ? null : h('p', { class: 'cli-falta' }, 'Sin WhatsApp'),
            linea([t.direccion, t.correo]), linea(condiciones, 'nota'), t.nota ? h('p', { class: 'cli-nota' }, t.nota) : null),
          h('div', { class: 'cli-botones' },
            wa ? h('button', { type: 'button', class: 'btn', 'data-accion': 'whatsapp', onClick: function () { UI.whatsapp(wa, ''); } }, 'WhatsApp') :
              h('button', { type: 'button', class: 'btn', 'data-accion': 'agregar-whatsapp', onClick: function () { editarla('telefono_whatsapp'); } }, '＋ Agregar WhatsApp'),
            h('button', { type: 'button', class: 'btn', 'data-accion': 'editar', onClick: function () { editarla(''); } }, 'Editar'))),
        h('div', { class: 'kpis cli-kpis' }, esCli ? cifrasCliente(ctx, d) : cifrasProveedor(d)),
        esCli ? null : (d.pagado_de_mas || []).map(function (x) {
          return h('div', { class: 'aviso info cli-llamado' }, h('span', null, 'Le debe a usted ' + UI.dinero(x.valor, x.moneda) + ': se los pagó de más en ' + x.deuda + '.'),
            h('button', { type: 'button', class: 'btn', 'data-accion': 'pagado-de-mas', onClick: function () { ctx.ir('compras', 'porpagar', { d: x.cxp_id }); } }, 'Usarlos'));
        }),
        // a un inactivo que quedó con cuentas pendientes se le puede cobrar o pagar; venderle o pedirle, no
        activo || (esCli ? d.saldo || d.a_favor || d.consignaciones : d.por_pagar_cuentas || d.prestamo_cop) ? h('div', { class: 'cli-accesos' }, esCli ? accesosCliente(ctx, d, activo) : accesosProveedor(ctx, d, activo)) : null,
        UI.pestanas(pest, { actual: ctx.params.tab, alCambiar: function (tab) { ctx.params.tab = tab; ctx.ir(ctx.sec, ctx.op, ctx.params, true); } }).nodo,
        ctx.admin ? h('div', { class: 'cli-pie' },
          MODOS[otro].es(t) ? h('button', { type: 'button', class: 'btn', 'data-accion': 'ver-otro', onClick: function () { ctx.ir(MODOS[otro].sec, MODOS[otro].op, { t: t.id }); } }, 'Ver su ficha de ' + otro) : null,
          activo ? h('button', { type: 'button', class: 'btn', 'data-accion': 'unir', onClick: function () { unir(ctx, t); } }, 'Unir con un repetido') : null,
          activo ? h('button', { type: 'button', class: 'btn btn-peligro', 'data-accion': 'desactivar', onClick: function () { desactivar(ctx, t, modo); } }, 'Desactivar') : null) : null));
    });
  }

  function cifrasCliente(ctx, d) {
    var cupo = Cobros.cupo(d.tercero.cupo_cop, d.saldo, d.a_favor);
    return [
      P.kpi('Debe', U.cop(d.saldo), d.saldo ? [cuantos(d.facturas.length, 'factura', 'facturas') + ' ', chipDias(d.semaforo, d.dias, atraso(d.facturas))] : 'No debe nada'),
      cupo ? P.kpi('Cupo de crédito', U.cop(cupo.cupo), ['Lleva usado ' + U.cop(cupo.usado) + ': ', h('b', { class: cupo.queda > 0 ? null : 'negativo' }, Cobros.quedaTxt(cupo))]) : null,
      d.a_favor ? P.kpi('A favor', h('span', { class: 'positivo' }, U.cop(d.a_favor)), 'Se puede usar en su próxima factura') : null,
      d.consignaciones ? P.kpi('En consignación', cuantos(d.consignaciones, 'equipo', 'equipos'), U.cop(d.consignacion_cop) + ' si los vende todos' + (cupo ? '. No cuenta en el cupo.' : '')) : null,
      P.kpi('Ha comprado', U.cop(d.comprado_cop), d.compras ? 'En ' + cuantos(d.compras, 'factura', 'facturas') : 'Todavía nada'),
      ctx.admin && d.compras ? ganancia(d) : null
    ];
  }
  /** Lo facturado no es lo ganado mientras no lo pague: se dicen las dos cifras, con las mismas palabras del Resumen. */
  function ganancia(d) {
    if (d.utilidad_sin_costo === d.compras) return P.kpi('Ganancia facturada', '—', 'Sus facturas no tienen el costo cargado');
    return P.kpi('Ganancia facturada', U.cop(d.utilidad), [
      !d.saldo && d.utilidad_realizada === d.utilidad ? 'Ya la pagó toda' : ['Realizada (lo que ya pagó): ', h('span', { class: 'cli-junto' }, U.cop(d.utilidad_realizada))],
      d.utilidad_sin_costo ? h('div', null, 'Sin contar ' + cuantos(d.utilidad_sin_costo, 'factura', 'facturas') + ' sin costo') : null
    ]);
  }
  function cifrasProveedor(d) {
    var prestamo = U.num(d.prestamo_cop), en = [d.por_pagar_cuentas ? cuantos(d.por_pagar_cuentas, 'cuenta', 'cuentas') : '', prestamo ? cuantos(d.prestamos.length, 'préstamo', 'préstamos') + ' (sin intereses)' : ''].filter(Boolean);
    return [
      P.kpi('Se le debe hoy', U.cop(d.por_pagar_total_cop + prestamo), en.length ? 'En ' + en.join(' y ') + (d.por_pagar_usdt ? ', a la tasa de hoy' : '') : 'No se le debe nada'),
      d.por_pagar_usdt ? P.kpi('En USDT', UI.usdt(d.por_pagar_usdt)) : null,
      d.por_pagar_cop && (d.por_pagar_usdt || prestamo) ? P.kpi('En pesos', U.cop(d.por_pagar_cop)) : null,
      prestamo && d.por_pagar_cuentas ? P.kpi('Préstamo', U.cop(prestamo), 'Capital que falta') : null
    ];
  }
  function acceso(id, texto, pri, clic) { return h('button', { type: 'button', class: 'btn' + (pri ? ' btn-pri' : ''), 'data-accion': id, onClick: clic }, texto); }
  function accesosCliente(ctx, d, activo) {
    var id = d.tercero.id;
    return [
      activo ? acceso('vender', 'Vender', true, function () { ctx.ir('ventas', 'nueva', { cliente: id }); }) : null,
      activo || d.saldo ? acceso('abonar', 'Registrar abono', !activo, function () { Abonos.nuevo(ctx, { cliente_id: id, alGuardar: function () { ctx.recargar(); }, alCambiar: function () { ctx.recargar(); } }); }) : null,
      ctx.admin && d.a_favor ? acceso('devolver', 'Devolverle la plata', false, function () {
        Abonos.devolver(ctx, { cliente_id: id, cliente: d.tercero.nombre, a_favor: d.a_favor, alGuardar: function (texto) { ctx.recargar(); ctx.avisar('ok', texto); } });
      }) : null,
      acceso('estado', 'Estado de cuenta', false, function () { Docs.abrir(ctx, { tipo: 'estado', id: id }); }),
      activo ? acceso('consignar', 'Entregar en consignación', false, function () { ctx.ir('cartera', 'consignacion', { tab: 'entregar', t: id }); }) : null
    ];
  }
  function accesosProveedor(ctx, d, activo) {
    var id = d.tercero.id, vende = activo && tiene(d.tercero, 'proveedor');
    return [
      d.por_pagar_cuentas ? acceso('pagar', 'Registrar un pago', true, function () { ctx.ir('compras', 'porpagar', { t: id }); }) : null,
      vende ? acceso('nuevo-pedido', 'Nuevo pedido', !d.por_pagar_cuentas, function () { ctx.ir('compras', 'pedidos', { nuevo: '1', t: id }); }) : null,
      vende ? acceso('pedidos', 'Ir a los pedidos', false, function () { ctx.ir('compras', 'pedidos'); }) : null,
      tiene(d.tercero, 'prestamista') || d.prestamos.length ? acceso('plan', 'Ver el préstamo', false, function () { abrirPrestamo(ctx, d.prestamos.length === 1 ? d.prestamos[0] : null); }) : null
    ];
  }
  function abrirPrestamo(ctx, p) { ctx.ir('finanzas', 'plan', p ? { prestamo: p.id } : {}); }

  function seccion(cont, nodos, clase) { cont.appendChild(h('section', { class: 'card tabla ' + (clase || '') }, nodos)); }
  function nota(texto) { return h('p', { class: 'nota' }, texto); }
  function pestanasCliente(ctx, d) {
    var t = d.tercero;
    function abrirFactura(f) { Facturas.abrir(ctx, f.id, { alCambiar: function () { ctx.recargar(); } }); }
    function botonFactura(f) { return h('button', { type: 'button', class: 'btn-enlace', onClick: function () { abrirFactura(f); } }, factura(f)); }
    function vence(f) { return !f.vence ? '' : h('span', { class: atraso([f]) ? 'negativo' : null }, atraso([f]) ? 'Venció el ' : '', h('span', { class: 'cli-junto' }, U.fecha(f.vence))); }
    function detalle(f) { return f.productos || (f.equipos ? cuantos(f.equipos, 'equipo', 'equipos') : f.observacion); }
    var l = [
      { id: 'debe', texto: 'Lo que debe', pintar: function (cont) {
        seccion(cont, [sinVacios(P.tabla([
          { t: 'Factura', v: botonFactura, prin: true, cls: 'cli-junto' }, { t: 'Fecha', v: function (f) { return U.fecha(f.fecha); }, cls: 'cli-junto' }, { t: 'Vence', v: vence }, { t: 'Detalle', v: detalle },
          { t: 'Total', v: function (f) { return U.cop(f.total_cop); }, n: true }, { t: 'Abonado', v: function (f) { return f.abonado ? U.cop(f.abonado) : ''; }, n: true },
          { t: 'Saldo', v: function (f) { return h('b', null, U.cop(f.saldo)); }, n: true }, { t: 'Estado', v: function (f) { return chipDias(f.semaforo, f.dias, atraso([f])); } }
        ], d.facturas, { clic: abrirFactura, vacio: 'No debe nada.' + (d.a_favor ? ' Tiene ' + U.cop(d.a_favor) + ' a favor.' : ''), pie: d.facturas.length > 1 ? ['Total', '', '', '', '', '', U.cop(d.saldo), ''] : null })),
        d.facturas.length > 1 ? nota('Los abonos se aplican a la factura más vieja; lo que sobra pasa a la siguiente.') : null], 'cli-deuda');
      } },
      { id: 'compras', texto: 'Compras', pintar: function (cont) {
        var cols = [
          { t: 'Factura', v: botonFactura, prin: true, cls: 'cli-junto' }, { t: 'Fecha', v: function (f) { return U.fecha(f.fecha); }, cls: 'cli-junto' }, { t: 'Detalle', v: detalle },
          { t: 'Total', v: function (f) { return h('span', { class: f.estado === 'anulada' ? 'tachado' : null }, U.cop(f.total_cop)); }, n: true },
          { t: 'Estado', v: function (f) { return f.estado === 'anulada' ? U.sem('gris', 'Anulada') : f.saldo ? U.sem(semaforo(f.semaforo, atraso([f])).color, '● Debe ' + U.cop(f.saldo)) : U.sem('verde', '● Pagada'); } }
        ];
        if (ctx.admin) cols.push({ t: 'Ganancia', v: function (f) { return f.estado === 'anulada' ? '' : f.utilidad === '' ? 'Falta el costo' : h('span', null, h('span', { class: f.utilidad < 0 ? 'negativo' : null }, U.cop(f.utilidad)), f.utilidad_pct === '' ? '' : ' (' + UI.pct(f.utilidad_pct) + ')'); }, n: true });
        seccion(cont, [sinVacios(P.tabla(cols, d.ultimas_ventas, { clic: abrirFactura, vacio: 'Todavía no ha comprado nada. Toque “Vender” para hacer su primera factura.' })),
          d.ultimas_ventas.length === 20 ? nota('Se ven las 20 más nuevas. Todas están en Ventas › Facturas.') : null]);
      } },
      { id: 'abonos', texto: 'Abonos', pintar: function (cont) {
        var devueltas = d.ultimas_devoluciones || [];
        function abrir(a) { Abonos.abrir(ctx, a.id, { alCambiar: function () { ctx.recargar(); } }); }
        function verDevuelta(x) { Abonos.verDevolucion(ctx, x.id, { alCambiar: function () { ctx.recargar(); } }); }
        function valor(a) { return h('div', null, h('b', null, U.cop(a.monto_cop)), a.moneda === 'USDT' ? h('small', { class: 'cli-sub' }, UI.usdt(a.monto_moneda) + (a.tasa ? ' a ' + U.cop(a.tasa) : '')) : null); }
        seccion(cont, [sinVacios(P.tabla([
          { t: 'Fecha', v: function (a) { return h('button', { type: 'button', class: 'btn-enlace', onClick: function () { abrir(a); } }, U.fecha(a.fecha)); }, prin: true }, { t: 'Medio de pago', v: function (a) { return a.medio; } },
          { t: 'Valor', v: valor, n: true },
          { t: 'Nota', v: function (a) { return a.nota; } }, { t: 'Recibo', v: function (a) { return a.soporte_enviado ? U.sem('verde', 'Enviado') : U.sem('gris', 'Sin enviar'); } }
        ], d.ultimos_abonos, { clic: abrir, vacio: 'Todavía no ha hecho abonos.' })),
        d.ultimos_abonos.length ? h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', 'data-accion': 'todos-abonos', onClick: function () { ctx.ir('cartera', 'abonos', { t: t.id }); } }, 'Ver todos sus abonos')) : null]);
        if (devueltas.length) seccion(cont, [h('h2', null, 'Plata que se le devolvió'), sinVacios(P.tabla([
          { t: 'Fecha', v: function (x) { return h('button', { type: 'button', class: 'btn-enlace', onClick: function () { verDevuelta(x); } }, U.fecha(x.fecha)); }, prin: true }, { t: 'Salió de', v: function (x) { return x.medio; } }, { t: 'Valor', v: valor, n: true }, { t: 'Nota', v: function (x) { return x.nota; } }
        ], devueltas, { clic: verDevuelta }))]);
      } }
    ];
    if (ctx.admin) {
      l.push({ id: 'margenes', texto: 'Márgenes', pintar: function (cont) {
        var e = d.margen_efectivo;
        seccion(cont, [
          h('div', { class: 'tit-exportar' }, h('h2', null, 'Hoy: ' + (e.revisar ? 'por revisar' : UI.margenTxt(e.tipo, e.valor))), h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'cambiar-margen', onClick: function () { cambiarMargen(ctx, t); } }, 'Cambiar')),
          nota(e.revisar ? (e.origen === 'cliente' ? 'El que está en la hoja no se entiende.' : 'El margen general no se entiende: corríjalo en Ventas › Márgenes.') :
            { cliente: 'Es el margen propio de este cliente.', socio: 'Es el margen de los socios.', general: 'No tiene uno propio: usa el general.' }[e.origen] + ' Se suma al costo para sugerirle el precio.'),
          sinVacios(P.tabla([
            { t: 'Fecha', v: function (m) { return U.fecha(m.fecha); }, prin: true }, { t: 'Se usó en', v: function (m) { return m.venta_id ? 'Solo la factura ' + (m.venta_numero || 'sin número') : /^solo para la entrega/i.test(m.nota) ? 'Solo una entrega en consignación' : 'Todas sus ventas'; } },
            { t: 'Antes', v: function (m) { return margenDe(m.anterior_tipo, m.anterior_valor); }, n: true }, { t: 'Quedó en', v: function (m) { return h('b', null, margenDe(m.tipo, m.valor)); }, n: true },
            { t: 'Quién', v: function (m) { return m.usuario; } }, { t: 'Nota', v: function (m) { return m.nota; } }
          ], d.margenes, { vacio: 'Todavía no se le ha cambiado el margen.' }))]);
      } });
    }
    return l;
  }
  function pestanasProveedor(ctx, d) {
    function recibido(p) { return p.estado === 'anulado' ? U.sem('gris', 'Anulado') : p.unidades && p.recibidas >= p.unidades ? U.sem('verde', '● Recibido') : p.recibidas ? U.sem('amarillo', '● Llegaron ' + p.recibidas + ' de ' + p.unidades) : U.sem('info', '● Por recibir' + (p.unidades ? ' (' + p.unidades + ')' : '')); }
    function abrirPedido(p) { ctx.ir('compras', 'pedidos', { p: p.id }); }
    function abrirCuenta(c) { ctx.ir('compras', 'porpagar', { d: c.id }); }
    var l = [];
    if (tiene(d.tercero, 'proveedor') || d.por_pagar.length || d.pedidos.length || !d.prestamos.length && !tiene(d.tercero, 'prestamista')) {
      l.push({ id: 'pagar', texto: 'Lo que se le debe', pintar: function (cont) {
        seccion(cont, [sinVacios(P.tabla([
          { t: 'Concepto', v: function (c) { return [h('button', { type: 'button', class: 'btn-enlace', onClick: function () { abrirCuenta(c); } }, cuentaTxt(c)), c.nota ? h('small', { class: 'cli-sub' }, c.nota) : null]; }, prin: true }, { t: 'Fecha', v: function (c) { return U.fecha(c.fecha); } },
          { t: 'Vence', v: function (c) { return !c.vence ? '' : c.vence < U.hoyISO() ? h('span', { class: 'negativo' }, 'Venció el ' + U.fecha(c.vence)) : U.fecha(c.vence); } },
          { t: 'Valor', v: function (c) { return UI.dinero(c.valor, c.moneda); }, n: true }, { t: 'Pagado', v: function (c) { return c.pagado ? UI.dinero(c.pagado, c.moneda) : ''; }, n: true },
          { t: 'Falta', v: function (c) { return h('b', null, UI.dinero(c.pendiente, c.moneda)); }, n: true }
        ], d.por_pagar, { vacio: 'No se le debe nada.', clic: abrirCuenta })), d.por_pagar.length ? nota('Toque una cuenta para verla en Compras › Por pagar y registrar el pago.') : null]);
      } }, { id: 'pedidos', texto: 'Pedidos', pintar: function (cont) {
        seccion(cont, [sinVacios(P.tabla([
          { t: 'Pedido', v: function (p) { return h('button', { type: 'button', class: 'btn-enlace', onClick: function () { abrirPedido(p); } }, 'Pedido ' + (p.numero || 'sin número')); }, prin: true },
          { t: 'Fecha', v: function (p) { return U.fecha(p.fecha); } }, { t: 'Valor', v: function (p) { return UI.dinero(p.total, p.moneda); }, n: true }, { t: 'Estado', v: recibido }
        ], d.pedidos, { clic: abrirPedido, vacio: 'Todavía no se le ha hecho ningún pedido.' })), d.pedidos.length === 20 ? nota('Se ven los 20 más nuevos. Todos están en Compras › Pedidos.') : null]);
      } });
    }
    if (tiene(d.tercero, 'prestamista') || d.prestamos.length) {
      l.push({ id: 'prestamos', texto: 'Préstamos', pintar: function (cont) {
        function ver(p) { abrirPrestamo(ctx, p); }
        seccion(cont, [P.tabla([{ t: 'Préstamo', v: function (p) { return h('button', { type: 'button', class: 'btn-enlace', onClick: function () { ver(p); } }, p.nombre || 'Préstamo'); }, prin: true }, { t: 'Capital que falta', v: function (p) { return h('b', null, U.cop(p.saldo_capital)); }, n: true }], d.prestamos, { vacio: 'No hay préstamos con saldo.', clic: ver })]);
      } });
    }
    return l;
  }
  function cambiarMargen(ctx, t) {
    var m = UI.campoMargen('Margen para ' + t.nombre, { tipo: t.margen_tipo, valor: t.margen_revisar ? '' : t.margen_valor, nota: t.margen_revisar ? MARGEN_MAL : NOTA_MARGEN });
    UI.formulario({
      titulo: 'Cambiar margen', accion: 'guardarTercero', cuerpo: [m.nodo, h('p', { class: 'nota' }, 'Vale para las próximas ventas. Las facturas ya hechas no cambian.')],
      datos: function () { var v = m.valor(); return { id: t.id, margen_tipo: v ? v.tipo : '', margen_valor: v ? v.valor : '' }; },
      alGuardar: function (x) { ctx.avisar('ok', x.margen_tipo ? 'Desde ahora el margen de ' + x.nombre + ' es ' + UI.margenTxt(x.margen_tipo, x.margen_valor) + '.' : x.nombre + ' vuelve a usar el margen general.'); ctx.recargar(); }
    });
  }

  // ---------- activar, desactivar, unir ----------
  function botonActivar(ctx, t) {
    var msg = h('div', { class: 'mensajes' });
    return h('div', { class: 'pila' }, UI.botonGuardar('Volver a activar', { accion: 'cambiarEstadoTercero', clase: '', msg: msg, datos: function () { return { id: t.id, activo: true }; }, alGuardar: function () { ctx.avisar('ok', t.nombre + ' está activo otra vez.'); ctx.recargar(); } }), msg);
  }
  function desactivar(ctx, t, modo) {
    UI.formulario({
      titulo: 'Desactivar a ' + t.nombre, texto: 'Desactivar', clase: 'btn-peligro', accion: 'cambiarEstadoTercero',
      cuerpo: [h('p', { class: 'cli-parrafo' }, 'Deja de aparecer al vender y al comprar, pero sus facturas y abonos se conservan. Puede volver a activarlo cuando quiera, desde “Inactivos”.')],
      datos: function () { return { id: t.id, activo: false }; },
      alGuardar: function () {
        var aviso = ['ok', t.nombre + ' quedó inactivo. Está en “Inactivos”, por si lo necesita otra vez.'];
        if (ctx.root.isConnected) { porAvisar = aviso; ctx.ir(MODOS[modo].sec, MODOS[modo].op); } else ctx.avisar.apply(ctx, aviso); // si ya está en otra pantalla, no se le saca de ella
      }
    });
  }
  /** Elegir las fichas repetidas: primero las que se parecen. El servidor responde qué se va a pasar y pide confirmar. */
  function unir(ctx, t) {
    var marcados = {}, todos = [], cerca = {}, ver = 30, caja = h('div', { class: 'selec-lista' }, h('div', { class: 'vacio' }, 'Buscando repetidos…')), elegidos = h('p', { class: 'nota', role: 'status' });
    var buscar = UI.buscador('Buscar por nombre, ciudad o teléfono', function () { ver = 30; pintar(); });
    var m = UI.formulario({
      titulo: 'Unir con un repetido', texto: 'Unir', accion: 'unirTerceros',
      cuerpo: [h('p', { class: 'cli-parrafo' }, 'Marque las fichas que son la misma persona. Sus facturas, abonos y equipos pasan a ', h('b', null, t.nombre), ', que es la que queda.'), buscar.nodo, caja, elegidos],
      datos: function () { UI.falta(!Object.keys(marcados).length, 'Marque al menos una ficha repetida.'); return { id: t.id, repetidos: Object.keys(marcados) }; },
      alGuardar: function () { var l = Object.keys(marcados).map(function (k) { return marcados[k].nombre; }); ctx.avisar('ok', 'Listo: ' + l.join(', ') + (l.length === 1 ? ' se unió con ' : ' se unieron con ') + t.nombre + '.'); ctx.recargar(); }
    });
    mensajeEnElPie(m);
    function pintar() {
      var partes = UI.norm(buscar.valor()).split(' ').filter(Boolean);
      var l = todos.filter(function (x) { var s = UI.norm([x.nombre, x.ciudad, x.telefono_whatsapp, telTxt(x.telefono_whatsapp), x.documento].join(' ')); return partes.every(function (p) { return s.indexOf(p) >= 0; }); });
      U.vaciar(caja);
      if (!l.length) caja.appendChild(h('div', { class: 'vacio' }, todos.length ? 'Ninguna ficha coincide.' : 'No hay otras fichas.'));
      l.slice(0, ver).forEach(function (x) {
        var si = !!marcados[x.id];
        caja.appendChild(h('button', { type: 'button', class: 'selec-eq' + (si ? ' marcada' : ''), 'aria-pressed': si ? 'true' : 'false', 'data-id': x.id, onClick: function () { if (si) delete marcados[x.id]; else marcados[x.id] = x; pintar(); } },
          h('span', { class: 'selec-marca', 'aria-hidden': 'true' }, si ? '✓' : '＋'),
          h('span', { class: 'selec-txt' }, h('b', null, x.nombre), h('small', null, [cerca[x.id], x.ciudad, telTxt(x.telefono_whatsapp), x.debe ? 'debe ' + U.cop(x.debe) : '', x.a_favor ? U.cop(x.a_favor) + ' a favor' : '', tiene(x, 'cliente') || tiene(x, 'socio') ? '' : TIPOS[tiene(x, 'proveedor') ? 'proveedor' : 'prestamista']].filter(Boolean).join(' · ')))));
      });
      if (l.length > ver) caja.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { ver += 30; pintar(); } }, 'Ver más (' + (l.length - ver) + ')')));
      var n = Object.keys(marcados).map(function (k) { return marcados[k].nombre; });
      elegidos.textContent = n.length ? 'Se ' + (n.length === 1 ? 'une' : 'unen') + ' con ' + t.nombre + ': ' + n.join(', ') + '.' : '';
    }
    (function traer() { Promise.all([UI.leer('listarTerceros', { con_a_favor: true, incluirInactivos: true }), UI.leer('getCartera')]).then(function (r) {
      var debe = {}, orden = {};
      r[1].forEach(function (c) { debe[c.tercero_id] = U.num(c.saldo); });
      todos = r[0].filter(function (x) { return x.activo !== false && x.id !== t.id; }).map(function (x) { return Object.assign({ debe: debe[x.id] || 0 }, x); });
      parecidos(t, paraComparar(todos)).forEach(function (x, i) { cerca[x.t.id] = x.por; orden[x.t.id] = i + 1; });
      todos.sort(function (a, b) { return (orden[a.id] || 1e6) - (orden[b.id] || 1e6) || a.nombre.localeCompare(b.nombre); });
      pintar();
    }, function (e) { UI.noLlego(caja, e, traer); }); })();
  }

  // ---------- completar datos ----------
  var COLUMNAS = [['telefono_whatsapp', 'WhatsApp'], ['documento', 'Cédula o NIT'], ['ciudad', 'Ciudad']];
  function comoSeVe(x, k) { return k === 'telefono_whatsapp' ? telTxt(x[k]) : String(x[k] || ''); }
  /** Lo escrito y sin guardar: {id: {columna: texto}}. Se guarda en la sesión para no perderlo si se cambia de pantalla o se vence el ingreso. */
  function borrador(ctx, modo, activos) {
    var b = U.store.get('contactos_' + modo), hay = {};
    if (!b || b.usuario !== ctx.usuario.email) return hay;
    activos.forEach(function (x) {
      var mio = b.datos[x.id];
      if (mio) COLUMNAS.forEach(function (c) { if (mio[c[0]] !== undefined && mio[c[0]].trim() !== comoSeVe(x, c[0])) (hay[x.id] = hay[x.id] || {})[c[0]] = mio[c[0]]; });
    });
    return hay;
  }
  function completar(ctx, modo, todos) {
    var M = MODOS[modo], activos = todos.filter(function (x) { return x.activo !== false; }).sort(function (a, b) { return b.debe - a.debe || a.nombre.localeCompare(b.nombre); });
    var escrito = borrador(ctx, modo, activos), espera = null, ver = POR_TANDA, texto = '';
    var filtros = [
      { id: 'sinwa', texto: 'Sin WhatsApp', l: activos.filter(function (x) { return !x.telefono_whatsapp; }) },
      { id: 'falta', texto: 'Les falta algo', l: activos.filter(function (x) { return !x.telefono_whatsapp || !x.documento || !x.ciudad; }) },
      { id: 'todos', texto: 'Todos', l: activos }
    ];
    var filtro = filtros.filter(function (f) { return f.l.length; })[0] || filtros[2];
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar ' + M.varios }), zona = h('section', { class: 'card cli-comp' }), ciudades = h('datalist', { id: 'cli-comp-ciudades' }, listaCiudades(activos));
    var msg = h('div', { class: 'mensajes' }), cuenta = h('span', { class: 'cli-cuenta', role: 'status' });
    var buscar = UI.buscador('Buscar por nombre', function (t) { texto = t; ver = POR_TANDA; pintar(); });
    var guardar = UI.botonGuardar('Guardar', {
      accion: 'guardarContactos', msg: msg,
      datos: function () {
        var l = activos.filter(function (x) { return escrito[x.id]; }), malos = l.filter(function (x) { return telefono(escrito[x.id].telefono_whatsapp).mal; });
        UI.falta(!l.length, 'Todavía no ha escrito nada nuevo.');
        if (malos.length) {
          mostrar(malos[0]);
          throw new Error('Revise el WhatsApp de ' + malos.slice(0, 3).map(function (x) { return x.nombre + ' (' + telefono(escrito[x.id].telefono_whatsapp).mal.split('. ')[0].replace(/\.$/, '').toLowerCase() + ')'; }).join(', ') + (malos.length > 3 ? ' y ' + (malos.length - 3) + ' más' : '') + '.');
        }
        return { contactos: l.map(function (x) { return Object.assign({ id: x.id }, escrito[x.id]); }) };
      },
      alGuardar: function (d) {
        escrito = {}; clearTimeout(espera); U.store.del('contactos_' + modo);
        ctx.avisar('ok', 'Listo: ' + (d.guardados === 1 ? 'quedaron guardados los datos de 1 ' + M.uno : 'quedaron guardados los datos de ' + d.guardados + ' ' + M.varios) + '.');
        ctx.recargar();
      }
    });
    guardar.setAttribute('data-accion', 'guardar-contactos');

    function contar() {
      var n = Object.keys(escrito).length;
      cuenta.textContent = n ? cuantos(n, M.uno + ' con datos nuevos', M.varios + ' con datos nuevos') : 'Nada nuevo por guardar';
      guardar.classList.toggle('btn-pri', n > 0);
    }
    function anotar(x, k, v) {
      var mio = escrito[x.id] || {};
      if (v.trim() === comoSeVe(x, k)) delete mio[k]; else mio[k] = v;
      if (Object.keys(mio).length) escrito[x.id] = mio; else delete escrito[x.id];
      contar();
      clearTimeout(espera);
      espera = setTimeout(guardarBorrador, 400);
    }
    function guardarBorrador() { if (Object.keys(escrito).length) U.store.set('contactos_' + modo, { usuario: ctx.usuario.email, datos: escrito }); else U.store.del('contactos_' + modo); }
    ctx.alSalir(function () { clearTimeout(espera); guardarBorrador(); });
    /** Con lo que ya se escribió en esta pantalla, para decir si dos quedan con el mismo número. */
    function conEscrito() { return activos.map(function (x) { var e = escrito[x.id]; return e && e.telefono_whatsapp !== undefined ? { id: x.id, nombre: x.nombre, telefono_whatsapp: telefono(e.telefono_whatsapp).d } : x; }); }

    function fila(x) {
      var nodo = h('div', { class: 'cli-fila', 'data-id': x.id }, h('div', { class: 'cli-fila-nom' }, h('b', null, x.nombre), x.debe ? h('small', null, (modo === 'cliente' ? 'Debe ' : 'Se le debe ') + U.cop(x.debe)) : null));
      COLUMNAS.forEach(function (c) {
        var k = c[0], tel = k === 'telefono_whatsapp', nota = tel ? h('span', { class: 'campo-nota' }) : null, mio = escrito[x.id];
        // enterkeyhint "go": con "next", el teclado de Android salta al campo de al lado en vez de avisar el Enter
        var inp = h('input', { type: tel ? 'tel' : 'text', maxlength: tel ? 30 : k === 'documento' ? 30 : 60, autocomplete: 'off', enterkeyhint: 'go', 'data-col': k, list: k === 'ciudad' ? 'cli-comp-ciudades' : null, placeholder: tel ? '300 123 4567' : null,
          'aria-label': c[1] + ' de ' + x.nombre, value: mio && mio[k] !== undefined ? mio[k] : comoSeVe(x, k) });
        inp.addEventListener('input', function () { anotar(x, k, inp.value); if (tel) revisarTel(inp, nota, x.id, conEscrito()); });
        if (tel) inp.addEventListener('blur', function () { revisarTel(inp, nota, x.id, conEscrito(), true); });
        if (tel && mio) revisarTel(inp, nota, x.id, conEscrito(), true);
        nodo.appendChild(h('label', { class: 'campo cli-c-' + k }, h('span', { class: 'cli-et' }, c[1]), inp, nota));
      });
      // el teclado de números del iPhone no tiene Enter: este botón hace lo mismo
      nodo.appendChild(h('button', { type: 'button', class: 'btn cli-sig', tabindex: '-1', onMousedown: function (e) { e.preventDefault(); }, onClick: function () { mover(nodo.querySelector('[data-col="' + ultimaCol + '"]'), 1); } }, 'Siguiente ›'));
      return nodo;
    }
    var ultimaCol = 'telefono_whatsapp';
    function filtrados() { var p = UI.norm(texto).split(' ').filter(Boolean); return filtro.l.filter(function (x) { var s = UI.norm(x.nombre); return p.every(function (q) { return s.indexOf(q) >= 0; }); }); }
    function pintar() {
      var l = filtrados();
      U.vaciar(chips);
      filtros.forEach(function (f) { chips.appendChild(h('button', { type: 'button', class: 'chip', 'data-filtro': f.id, 'aria-pressed': f === filtro ? 'true' : 'false', onClick: function () { filtro = f; ver = POR_TANDA; pintar(); } }, f.texto, h('span', { class: 'num' }, f.l.length))); });
      U.vaciar(zona).appendChild(h('div', { class: 'cli-fila cli-fila-cab', 'aria-hidden': 'true' }, h('span', null, modo === 'cliente' ? 'Cliente' : 'Proveedor'), COLUMNAS.map(function (c) { return h('span', null, c[1]); })));
      if (!l.length) zona.appendChild(h('div', { class: 'vacio' }, texto ? 'Ningún ' + M.uno + ' coincide con “' + texto + '”.' : activos.length ? 'Ningún ' + M.uno + ' en “' + filtro.texto + '”.' : 'Todavía no hay ' + M.varios + '.'));
      l.slice(0, ver).forEach(function (x) { zona.appendChild(fila(x)); });
      if (l.length > ver) zona.appendChild(h('div', { class: 'mas' }, h('button', { type: 'button', class: 'btn', onClick: function () { ver += POR_TANDA; pintar(); } }, 'Ver más (' + (l.length - ver) + ')')));
    }
    /** Pasa al mismo dato de la siguiente ficha (o de la anterior). En la última visible muestra más; si no hay más, va al botón de guardar. */
    function mover(inp, paso) {
      var col = inp.getAttribute('data-col'), i = campos(col).indexOf(inp) + paso;
      if (i < 0) return;
      if (i >= campos(col).length && filtrados().length > ver) { ver += POR_TANDA; pintar(); }
      var sig = campos(col)[i] || guardar;
      sig.focus();
      if (sig.select) sig.select();
      sig.scrollIntoView({ block: 'center' });
    }
    function campos(col) { return Array.prototype.slice.call(zona.querySelectorAll('input[data-col="' + col + '"]')); }
    function mostrar(x) {
      if (filtrados().indexOf(x) < 0) { filtro = filtros[2]; texto = ''; buscar.input.value = ''; pintar(); }
      if (filtrados().indexOf(x) >= ver) { ver = filtrados().indexOf(x) + 1; pintar(); }
      var inp = zona.querySelector('[data-id="' + x.id + '"] input[data-col="telefono_whatsapp"]');
      if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center' }); }
    }
    zona.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || !e.target.getAttribute('data-col')) return;
      e.preventDefault(); mover(e.target, e.shiftKey ? -1 : 1);
    });
    zona.addEventListener('focusin', function (e) {
      if (!e.target.getAttribute('data-col')) return;
      ultimaCol = e.target.getAttribute('data-col');
      Array.prototype.forEach.call(zona.querySelectorAll('.cli-fila.actual'), function (n) { n.classList.remove('actual'); });
      e.target.closest('.cli-fila').classList.add('actual');
    });

    U.vaciar(ctx.root).appendChild(h('div', { class: 'cli' }, volver(ctx, modo),
      h('div', { class: 'cli-cab' }, h('div', { class: 'cli-explica' }, h('h2', null, 'Completar datos'), h('p', { class: 'nota' }, 'Escriba lo que tenga y guarde todo al final. Enter pasa al siguiente ' + M.uno + '.' + (modo === 'proveedor' ? ' Los números de otro país van con + y el indicativo (+1 305…).' : ''))), buscar.nodo),
      !filtros[0].l.length && activos.length ? U.aviso('ok', 'Todos los ' + M.varios + ' activos tienen WhatsApp.') : null,
      chips, zona, ciudades, UI.barraTotal(msg, cuenta, guardar))); // el mensaje va en la barra, que siempre se ve: la lista puede ser muy larga
    pintar(); contar();
  }
})();
