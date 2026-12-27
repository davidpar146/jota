/* JOTA · por cobrar, abonos, devoluciones de lo que un cliente tiene a favor y estado de cuenta (window.Abonos). */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S, TANDA = 50;

  // ---------- textos ----------
  /** Pesos sin que el signo quede en un renglón y el número en el siguiente. */
  function plata(v) { return U.cop(v).replace(/ /g, '\u00a0'); }
  function plural(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  function suma(lista, campo) { return (lista || []).reduce(function (s, x) { return s + U.num(x[campo]); }, 0); }
  function facturaTxt(f) { return f.numero ? 'Factura ' + f.numero : 'Factura sin número'; }
  function vacio(d) { return d === null || d === undefined || d === ''; }
  function diasTxt(d) { return vacio(d) ? 'sin fecha' : d === 0 ? 'de hoy' : plural(d, 'día', 'días'); }
  /** La fecha en una sola pieza: en el celular el navegador la parte en los guiones. */
  function junta(f) { return h('span', { class: 'vta-junto' }, U.fecha(f)); }
  /** El semáforo de unas facturas (o de lo que debe un cliente): la que ya se venció no dice "Al día". */
  function semDe(x) { return UI.semaforo(x.semaforo, UI.atraso(x.facturas || [x])); }
  function semDias(x) { var s = semDe(x); return U.sem(s.color, '● ' + s.texto + (s.color !== x.semaforo ? ' hace ' + plural(UI.atraso(x.facturas || [x]), 'día', 'días') : ' · ' + diasTxt(x.dias))); }
  /** '501, 502 y 3 más' */
  function numerosTxt(lista, max) {
    var n = lista.map(function (f) { return f.numero || 'sin número'; });
    return n.length > max ? n.slice(0, max).join(', ') + ' y ' + (n.length - max) + ' más' : n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1] : n.join('');
  }
  function usdtTxt(a) { return a.moneda === 'USDT' ? UI.usdt(a.monto_moneda) + ' a ' + plata(a.tasa) : ''; }
  /** Botones de una fila que además se abre al tocarla: que Enter en un botón no abra también la fila. */
  function botones(lista) { var n = UI.acciones(lista); n.classList.add('cart-btns'); n.addEventListener('keydown', function (e) { e.stopPropagation(); }); return n; }
  function boton(texto, clase, clic, id) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-accion': id || null, onClick: clic }, texto); }
  function conError(nodo, e, reintentar) {
    U.vaciar(nodo).appendChild(h('div', { class: 'pila', style: 'padding:12px' }, U.aviso('error', e.message || 'Ocurrió un error.'), h('div', null, boton('Intentar de nuevo', '', reintentar))));
  }
  /** Si cambia de pantalla con la ventana abierta (botón Atrás), la ventana se cierra. */
  function alSalir(ctx, m) { if (ctx.alSalir) ctx.alSalir(function () { m.cerrar(); }); return m; }
  function titular(m, texto) { m.dlg.querySelector('h2').textContent = texto; m.dlg.setAttribute('aria-label', texto); }

  // ---------- cómo se reparte un abono (igual que en el servidor, para mostrarlo mientras se escribe) ----------
  function primeroEsa(facturas, id) {
    return facturas.filter(function (f) { return f.id === id; }).concat(facturas.filter(function (f) { return f.id !== id; }));
  }
  /** Pesos a los que se cuadra un abono en USDT si le faltan o sobran menos de $1.000 (0 = no se cuadra). Igual que abonosCuadre_ en apps-script/Abonos.gs. */
  function cuadre(cop, facturas, elegida, aFavor) {
    var acum = 0, mejor = 0, dif = 1000;
    primeroEsa(facturas, elegida).forEach(function (f) {
      acum += U.num(f.saldo);
      var meta = f.id === elegida ? acum : acum - U.num(aFavor);
      if (meta > 0 && Math.abs(cop - meta) < dif) { mejor = meta; dif = Math.abs(cop - meta); }
    });
    return mejor;
  }
  /**
   * Cómo queda todo si se abonan `cop` pesos. La factura escogida la paga este abono; lo que sobra se junta con lo que el cliente
   * ya tenía a favor y va de la más vieja a la más nueva. facturas: en el orden en que se pagan, como vienen del servidor.
   * → {filas:[{f, aplica, queda}] (en el orden en que se pagan), debe (lo que sigue debiendo), sobra (a favor)}
   */
  function simular(cop, facturas, elegida, aFavor) {
    var queda = {}, bolsa = cop;
    facturas.forEach(function (f) { queda[f.id] = U.num(f.saldo); });
    function pagar(id) { var x = Math.min(bolsa, queda[id]); queda[id] -= x; bolsa -= x; }
    if (elegida && queda[elegida]) pagar(elegida);
    if (cop) bolsa += U.num(aFavor);
    facturas.forEach(function (f) { pagar(f.id); });
    var filas = primeroEsa(facturas, elegida).map(function (f) { return { f: f, aplica: U.num(f.saldo) - queda[f.id], queda: queda[f.id] }; });
    return { filas: filas, debe: suma(filas, 'queda'), sobra: bolsa };
  }

  // ---------- piezas ----------
  /** Renglón de una factura. o: {n (orden), titulo, sub, valor, nota, clase, clic, elegida, id, etiqueta} */
  function renglon(o) {
    var a = { class: 'cart-ren' + (o.clase ? ' ' + o.clase : '') };
    if (o.clic) { a.type = 'button'; a.onClick = o.clic; a['data-f'] = o.id || null; a['aria-label'] = o.etiqueta || null; if (o.elegida !== undefined) a['aria-pressed'] = o.elegida ? 'true' : 'false'; }
    return h(o.clic ? 'button' : 'div', a,
      o.n ? h('span', { class: 'cart-n', 'aria-hidden': 'true' }, o.n) : null,
      h('span', { class: 'cart-ren-izq' }, h('b', null, o.titulo), o.sub ? h('small', null, o.sub) : null),
      h('span', { class: 'cart-ren-der' }, h('b', null, o.valor), o.nota ? h('small', null, o.nota) : null));
  }
  /** Tarjetas con totales que también filtran la lista. lista: [{id, titulo, valor, nota, color}] · elegir(id) ('' = todos) */
  function totales(zona, lista, activa, elegir) {
    var foco = zona.contains(document.activeElement) ? document.activeElement.getAttribute('data-total') : null;
    U.vaciar(zona);
    lista.filter(Boolean).forEach(function (x) {
      var b = h('button', { type: 'button', class: 'cart-total', 'data-total': x.titulo, 'aria-pressed': activa === x.id ? 'true' : 'false', onClick: function () { elegir(activa === x.id ? '' : x.id); } },
        h('span', { class: 'l' }, x.color ? h('span', { class: 'cart-punto ' + x.color, 'aria-hidden': 'true' }, '● ') : null, x.titulo), h('b', null, x.valor), h('span', { class: 'n' }, x.nota));
      zona.appendChild(b);
      if (foco === x.titulo) b.focus();
    });
  }
  /** A qué se aplicó un abono ya guardado y qué se le devolvió al cliente. Al tocar una factura o una devolución se abre. */
  function renglonesAplicado(ctx, a, alCambiar) {
    var l = a.aplicado.map(function (x) {
      return renglon({
        titulo: facturaTxt(x), sub: U.fecha(x.fecha), valor: plata(x.monto_cop), nota: x.saldo > 0 ? 'hoy debe ' + plata(x.saldo) : 'pagada', clase: x.saldo > 0 ? '' : 'pagada',
        id: x.venta_id, etiqueta: 'Ver la factura ' + x.numero, clic: function () { Facturas.abrir(ctx, x.venta_id, { alCambiar: alCambiar }); }
      });
    });
    (a.devuelto || []).forEach(function (d) {
      l.push(renglon({
        titulo: 'Se le devolvió al cliente', sub: [U.fecha(d.fecha), d.medio].filter(Boolean).join(' · '), valor: plata(d.monto_cop), id: d.devolucion_id, etiqueta: 'Ver la devolución de ' + U.cop(d.monto_cop),
        clic: function () { verDevolucion(ctx, d.devolucion_id, { alCambiar: alCambiar }); }
      }));
    });
    if (a.sin_aplicar > 0) l.push(renglon({ titulo: 'A favor del cliente', sub: 'Se descuenta de su próxima factura a crédito', valor: plata(a.sin_aplicar), clase: 'favor' }));
    return h('div', { class: 'cart-lista' }, l);
  }
  /** Lo que debe hoy el cliente y lo que tiene a favor. x: un abono o una devolución. */
  function comoEsta(x) {
    return h('div', { class: 'cart-final' }, h('div', null, x.cliente + (x.saldo_cliente > 0 ? ' debe hoy ' : ' no debe nada'), x.saldo_cliente > 0 ? h('b', null, plata(x.saldo_cliente)) : null), x.a_favor_cliente > 0 ? h('div', { class: 'positivo' }, 'A favor ', h('b', null, plata(x.a_favor_cliente))) : null);
  }
  function soporteChip(a) {
    if (a.anulado) return U.sem('rojo', 'Anulado');
    if (a.soporte_enviado) return U.sem('verde', 'Enviado');
    if (a.soporte_remision) return U.sem('verde', 'En la remisión');
    return a.origen === 'migracion' ? h('span') : U.sem('gris', 'Sin enviar');
  }
  /** mas: {aviso, seguir} cuando el abono acaba de quedar guardado (ver Docs.abrir). */
  function recibo(ctx, a, alCambiar, mas) { Docs.abrir(ctx, Object.assign({ tipo: 'recibo', id: a.id, alCambiar: alCambiar }, mas)); }

  /** Clientes con lo que deben: primero los que deben (el de más saldo arriba) y después los demás. */
  function clientes() {
    return Promise.all([UI.leer('getCartera'), UI.terceros('cliente')]).then(function (r) {
      var debe = {}, l = [];
      r[0].forEach(function (c) { debe[c.tercero_id] = c; });
      r[1].forEach(function (t) { l.push({ id: t.id, nombre: t.nombre, ciudad: t.ciudad, telefono: t.telefono_whatsapp, saldo: debe[t.id] ? debe[t.id].saldo : 0 }); delete debe[t.id]; });
      Object.keys(debe).forEach(function (k) { var c = debe[k]; l.push({ id: c.tercero_id, nombre: c.nombre, ciudad: c.ciudad, telefono: c.telefono, saldo: c.saldo }); }); // inactivo que todavía debe
      return l.sort(function (a, b) { return b.saldo - a.saldo || String(a.nombre).localeCompare(String(b.nombre)); });
    });
  }
  /** Buscador de clientes con lo que debe cada uno. o: {alElegir(cliente|null), crear} → el combo, con cargar() → Promise */
  function campoCliente(ctx, o) {
    var c = UI.combo('Cliente', {
      items: null, vacio: 'Buscar cliente…', alElegir: o.alElegir,
      detalle: function (t) { return [t.saldo > 0 ? 'Debe ' + plata(t.saldo) : '', t.ciudad, UI.telTxt(t.telefono)].filter(Boolean).join(' · '); }, buscar: function (t) { return t.telefono; },
      crear: o.crear ? function (texto) { return Clientes.editar(ctx, null, { tipo: 'cliente', nombre: texto }).then(function (t) { return t && { id: t.id, nombre: t.nombre, ciudad: t.ciudad, telefono: t.telefono_whatsapp, saldo: 0 }; }); } : null,
      crearTexto: function (t) { return t ? 'Crear cliente "' + t.toUpperCase() + '"' : 'Crear cliente nuevo'; }
    });
    c.cargar = function () { return clientes().then(function (l) { c.items(l); return l; }, function (e) { c.items(null, function () { c.items(null); c.cargar().then(null, function () { /* se vuelve a ofrecer */ }); }); throw e; }); };
    /** Mientras llega la lista el campo queda quieto: abierto antes solo ofrecería crear un cliente nuevo. */
    c.esperar = function (si) { c.input.disabled = si; c.input.placeholder = si ? 'Cargando clientes…' : 'Buscar cliente…'; };
    return c;
  }

  // ---------- cobrar por WhatsApp ----------
  var negocio = '';
  /** Lo que se va a necesitar al primer toque se trae después de pintar, sin hacer esperar. Si falla no importa: se vuelve a pedir al usarlo. */
  function adelantar(conNombre) {
    return Promise.all([UI.medios(), negocio || !conNombre ? null : UI.leer('getEmpresa').then(function (e) { negocio = e.nombre || ''; })]).then(null, function () { /* nada */ });
  }
  /** c: {nombre, a_favor, facturas:[{numero, fecha, saldo, abonado}]} */
  function mensajeCobro(c) {
    var fs = c.facturas || [], total = Math.max(suma(fs, 'saldo') - U.num(c.a_favor), 0), max = 20;
    var l = ['Hola, ' + c.nombre + '. Le escribimos' + (negocio ? ' de ' + negocio : '') + ', esperamos que esté muy bien.', '', fs.length === 1 ? 'Le recordamos esta factura pendiente:' : 'Le recordamos estas facturas pendientes:'];
    fs.slice(0, max).forEach(function (f) { l.push('• ' + facturaTxt(f) + (f.fecha ? ' del ' + U.fecha(f.fecha) : '') + ': ' + U.cop(f.saldo) + (f.abonado > 0 ? ' (ya abonó ' + U.cop(f.abonado) + ')' : '')); });
    if (fs.length > max) l.push('• Otras ' + (fs.length - max) + ' facturas: ' + U.cop(suma(fs.slice(max), 'saldo')));
    l.push('');
    if (c.a_favor > 0) l.push('Saldo a su favor: ' + U.cop(c.a_favor));
    l.push('*Total pendiente: ' + U.cop(total) + '*', '', 'Si ya hizo el pago, por favor envíenos el comprobante para registrarlo. ¡Muchas gracias!');
    return l.join('\n');
  }
  /** Abre WhatsApp con el mensaje escrito. Sin teléfono, ofrece agregarlo. c: {id, nombre, telefono, a_favor, facturas} */
  function cobrar(ctx, c, alCambiar) {
    function mandar(telefono, texto) { Cobros.enviado(ctx, c.id, alCambiar); UI.whatsapp(telefono, texto); } // queda anotado solo
    /** WhatsApp solo se abre con un toque: se deja listo el botón. */
    function listo(aviso) {
      var l = alSalir(ctx, U.modal('Cobrar por WhatsApp', { aMano: true }));
      l.cuerpo.appendChild(aviso);
      l.pie.appendChild(boton('Ahora no', '', function () { l.cerrar(); }));
      l.pie.appendChild(boton('Enviar el mensaje', 'btn-pri', function () { mandar(c.telefono, mensajeCobro(c)); l.cerrar(); }, 'enviar'));
    }
    if (UI.telefonoWa(c.telefono) && U.deAntes()) { listo(U.aviso('info', 'El mensaje para ' + c.nombre + ' está listo.')); return; } // con saldos de antes no sale: la ventana espera tapada a lo de ahora
    if (UI.telefonoWa(c.telefono)) { mandar(c.telefono, mensajeCobro(c)); return; }
    var m = alSalir(ctx, U.modal('Cobrar por WhatsApp', { aMano: true })), msg = h('div', { class: 'mensajes' }), texto = UI.campoTexto('Mensaje', { largo: true, filas: 9, valor: mensajeCobro(c) });
    m.cuerpo.appendChild(U.aviso('adv', c.telefono ? 'El teléfono de ' + c.nombre + ' (' + c.telefono + ') no sirve para WhatsApp.' : c.nombre + ' no tiene un número de WhatsApp guardado.'));
    m.cuerpo.appendChild(texto.nodo);
    m.cuerpo.appendChild(msg);
    m.pie.appendChild(boton('Copiar mensaje', '', function () { UI.copiar(texto.valor()).then(function (si) { U.vaciar(msg).appendChild(U.aviso(si ? 'ok' : 'error', si ? 'Mensaje copiado.' : 'No se pudo copiar. Selecciónelo y cópielo a mano.')); }); }, 'copiar'));
    m.pie.appendChild(boton('Elegir el contacto en WhatsApp', '', function () { mandar('', texto.valor()); m.cerrar(); }, 'elegir'));
    m.pie.appendChild(boton(c.telefono ? 'Corregir teléfono' : 'Agregar teléfono', 'btn-pri', function (e) {
      e.target.disabled = true;
      UI.terceros('').then(function (l) {
        var t = l.filter(function (x) { return x.id === c.id; })[0];
        if (!t) throw new Error(c.nombre + ' está inactivo: ' + (ctx.admin ? 'actívelo en Clientes' : 'pídale al administrador que lo active') + ' para poder guardarle el teléfono.');
        m.cerrar();
        return Clientes.editar(ctx, t, { tipo: 'cliente', foco: 'telefono_whatsapp' });
      }).then(function (t) {
        if (!t) return;
        c.telefono = t.telefono_whatsapp || '';
        if (alCambiar) alCambiar();
        if (!UI.telefonoWa(c.telefono)) return;
        listo(U.aviso('ok', 'Teléfono guardado: ' + UI.telTxt(c.telefono) + '.'));
      }).then(null, function (er) {
        if (!m.dlg.isConnected) { ctx.avisar('error', er.message); return; }
        e.target.disabled = false; U.vaciar(msg).appendChild(U.aviso('error', er.message));
      });
    }, 'telefono'));
  }

  // ---------- usar el saldo a favor ----------
  /** Usa lo que el cliente ya tiene a favor en lo más viejo que debe, sin otro abono (en la app se aplica solo; esto es para lo que se cargó de antes). c: {id, nombre, facturas, a_favor} */
  function usarAFavor(ctx, c, alGuardar) {
    var s = simular(U.num(c.a_favor), c.facturas || [], '', 0), pagos = s.filas.filter(function (x) { return x.aplica > 0; });
    alSalir(ctx, UI.formulario({
      titulo: 'Usar el saldo a favor', texto: 'Usarlo', accion: 'aplicarAFavor', datos: function () { return { cliente_id: c.id }; }, alGuardar: alGuardar,
      cuerpo: [
        h('p', { style: 'margin:0;line-height:1.5' }, c.nombre + ' tiene ' + plata(c.a_favor) + ' a favor. Se usan para pagar lo más viejo que debe, sin recibir más plata:'),
        h('div', { class: 'cart-lista' }, pagos.map(function (x) { return renglon({ titulo: facturaTxt(x.f), sub: U.fecha(x.f.fecha), valor: x.queda ? 'Queda en ' + plata(x.queda) : 'Queda pagada', nota: 'se le abonan ' + plata(x.aplica), clase: x.queda ? 'parcial' : 'pagada' }); })),
        h('div', { class: 'cart-final' }, h('div', null, s.debe > 0 ? ['Queda debiendo ', h('b', null, plata(s.debe))] : h('b', null, 'No queda debiendo nada')), s.sobra > 0 ? h('div', { class: 'positivo' }, 'Le quedan a favor ', h('b', null, plata(s.sobra))) : null)
      ]
    }));
  }

  // ---------- registrar un abono ----------
  /**
   * Ventana para registrar un abono. o: {cliente_id, venta_id (se paga primero esa; sola también sirve), alGuardar(abono), alCambiar() (cambió una factura), alEnviar() (se envió el recibo; si no llega, alCambiar),
   * deuda: {nombre, telefono, facturas, a_favor} (lo que ya se ve en la pantalla: así abre sin esperar), previo: el abono anulado que se registra de nuevo}
   */
  function nuevo(ctx, o) {
    o = o || {};
    var previo = o.previo || null, p0 = previo || {}, cartera = [], cli = null, facturas = [], aFavor = 0, elegida = o.venta_id || '', rapido = '', usdt = false, verTodas = false, fijo = !!(o.cliente_id || o.venta_id), porPasar = 0, tasaHoy = 0, enviado = null, sinDeuda = false, antesDebia = null /* si cambió mientras la ventana estaba abierta: {debe, favor} */;
    var m = alSalir(ctx, U.modal('Nuevo abono', { propia: !o.deuda })), msg = h('div', { class: 'mensajes' });
    m.dlg.classList.add('cart-dlg');

    var campo = fijo ? null : campoCliente(ctx, { crear: true, alElegir: function (t) { ponerCliente(t); if (t && !valor.valor()) medio.input.focus(); } });
    var quien = h('div', { class: 'cart-quien', 'aria-live': 'polite' });
    var medio = UI.campoMedio({ valor: p0.medio_id, alCambiar: cambioMedio });
    var valor = UI.campoDinero('Valor', { alCambiar: function () { rapido = ''; porPasar = 0; pintar(); } });
    var tasa = UI.campoDinero('Tasa del día', { decimales: 2, valor: p0.tasa || null, alCambiar: function () { if (rapido) rellenar(); else pasar(); pintar(); } });
    var fecha = UI.campoFecha('Fecha del pago', { valor: p0.fecha });
    var nota = UI.campoTexto('Nota (opcional)', { max: 200, valor: p0.nota, ejemplo: 'Ej.: pagó su socio', nota: 'Sale en el recibo del cliente.' });
    var soporte = UI.envioSoporte(ctx, { formato: 'imagen', donde: 'el abono', alAgregar: function (t) { [cli, campo && campo.item()].concat(cartera).forEach(function (x) { if (x && (x.tercero_id || x.id) === t.id) x.telefono = t.telefono_whatsapp || ''; }); } });
    var atajos = h('div', { class: 'acciones cart-atajos' }), lista = h('div', { class: 'cart-lista' }), final = h('div', { class: 'cart-final', role: 'status' });
    tasa.nodo.classList.add('oculto');
    fecha.input.addEventListener('change', pintar); // la nota de la tasa depende de la fecha

    m.cuerpo.appendChild(h('div', { class: 'cart-abono' },
      h('div', { class: 'pila cart-a1' }, campo ? campo.nodo : null, quien, h('div', { class: 'campos' }, medio.nodo, valor.nodo, tasa.nodo), atajos),
      h('div', { class: 'pila cart-a2' }, lista, final),
      h('div', { class: 'pila cart-a3' }, h('div', { class: 'campos' }, fecha.nodo, nota.nodo), soporte.nodo)));
    m.cuerpo.appendChild(msg);
    var guardar = UI.botonGuardar('Guardar abono', { accion: 'registrarAbono', datos: datos, antes: antes, msg: msg, alGuardar: guardado, alFallar: function (e) {
      if (e.code === 'RED' || e.code === 'AUTH' || !cli) return;
      UI.leer('getCartera').then(function (l) { cartera = l; ponerCliente(cli); }, function () { /* el mensaje del servidor ya dice qué pasó */ }); // lo que debe ahora, sin tocar lo que escribió
    } });
    m.pie.appendChild(boton('Cancelar', '', function () { m.cerrar(); }));
    m.pie.appendChild(guardar);

    function cambioMedio(x) {
      var u = !!x && x.moneda === 'USDT', v = valor.valor();
      if (u && !tasa.valor()) UI.tasa().then(function (t) {
        if (tasa.valor() || !t.valor) return;
        tasa.poner(t.valor); tasaHoy = tasa.valor(); // como queda escrita, con dos decimales
        if (rapido) rellenar(); else pasar();
        pintar();
      }, function () { /* se escribe a mano */ });
      if (u !== usdt || previo) {
        usdt = u;
        valor.moneda(u ? 'USDT' : 'COP');
        tasa.nodo.classList.toggle('oculto', !u);
        if (previo) { valor.poner(u === (previo.moneda === 'USDT') ? previo.monto_moneda : u ? null : previo.monto_cop); previo = null; } // se registra otra vez uno anulado
        else if (rapido) rellenar();
        else if (u) { porPasar = v; valor.poner(null); pasar(); } // si falta la tasa, se convierte cuando llegue
        else valor.poner(porPasar || (v && tasa.valor() ? Math.round(v * tasa.valor()) : null)); // los pesos que había escrito, no los que dan los USDT redondeados
      }
      pintar();
    }
    /** Los pesos que se escribieron antes de elegir una cuenta en USDT, en USDT. */
    function pasar() { if (porPasar && usdt && tasa.valor()) valor.poner(Math.round(porPasar / tasa.valor() * 100) / 100); }
    /** t: {id, nombre} o null */
    function ponerCliente(t, deuda) {
      var c = deuda || (t ? cartera.filter(function (x) { return x.tercero_id === t.id; })[0] : null), suya = fijo || (!!cli && !!t && cli.id === t.id), habia = cli && suya ? { debe: suma(facturas, 'saldo'), favor: aFavor } : null;
      cli = t ? { id: t.id, nombre: t.nombre, telefono: t.telefono !== undefined ? t.telefono : c ? c.telefono : undefined } : null; // sin teléfono todavía no se sabe si tiene
      soporte.cliente(cli);
      facturas = c && c.facturas ? c.facturas.slice() : []; // ya vienen en el orden en que se pagan (ordenDeCobro_ en el servidor)
      aFavor = c ? U.num(c.a_favor) : 0;
      if (!facturas.some(function (f) { return f.id === elegida; })) {
        // Pidió pagar una factura que otra persona acaba de cobrar o anular: el abono sirve, pero no es para esa.
        if (elegida && suya) msg.appendChild(U.aviso('adv', 'Esa factura ya no debe nada: hace un momento la pagaron o la anularon. ' + (facturas.length ? 'Este abono paga las otras facturas del cliente.' : 'Lo que reciba le queda a favor al cliente.')));
        elegida = '';
      }
      verTodas = false;
      if (!suya) antesDebia = null;
      // Otra persona le registró un abono, o este mismo ya había quedado: el valor que ya puso y revisó no se cambia solo
      if (habia && (habia.debe !== suma(facturas, 'saldo') || habia.favor !== aFavor)) { antesDebia = antesDebia || habia; rapido = ''; }
      if (rapido) rellenar();
      pintar();
      if (t && fijo) guardar.yaLlego('Ya se ve lo que debe. Complete el abono y toque "Guardar abono".');
    }
    /** Pesos que se van a abonar, ya cuadrados. */
    function pesos() {
      var v = valor.valor() || 0;
      if (!usdt) return v;
      var cop = Math.round(v * (tasa.valor() || 0));
      return cuadre(cop, facturas, elegida, aFavor) || cop;
    }
    function primera() { return primeroEsa(facturas, elegida)[0]; }
    function meta(cual) { return Math.max(cual === 'todo' ? suma(facturas, 'saldo') - aFavor : U.num(primera().saldo) - (elegida ? 0 : aFavor), 0); }
    function rellenar() {
      if (!facturas.length) { rapido = ''; valor.poner(null); return; }
      var p = meta(rapido), t = tasa.valor();
      valor.poner(!p ? null : !usdt ? p : t ? Math.round(p / t * 100) / 100 : null);
    }
    /** false si no hay nada que pagar (lo cubre lo que tiene a favor). */
    function atajo(cual, texto) {
      return meta(cual) > 0 && { texto: texto + ' · ' + plata(meta(cual)), id: cual, clic: function () { rapido = cual; porPasar = 0; rellenar(); pintar(); var b = atajos.querySelector('[data-accion="' + cual + '"]'); if (b) b.focus(); } };
    }

    function pintar() {
      var debe = suma(facturas, 'saldo'), cop = pesos(), s = simular(cop, facturas, elegida, aFavor), varias = facturas.length > 1;
      U.vaciar(quien);
      if (cli) {
        quien.appendChild(h('div', null, campo ? null : h('b', { class: 'cart-nombre' }, cli.nombre), h('span', null, debe > 0 ? ['Debe ', h('b', null, plata(debe)), ' en ' + plural(facturas.length, 'factura', 'facturas') + '.'] : 'No debe nada. Lo que abone queda a su favor.')));
        if (antesDebia) quien.appendChild(U.aviso('adv', 'Acaba de cambiar: antes debía ' + plata(antesDebia.debe) + (antesDebia.favor !== aFavor ? ' y tenía ' + plata(antesDebia.favor) + ' a favor' : '') + '. Mire si este abono ya quedó registrado' + (valor.valor() ? ' y revise el valor.' : '.')));
        if (aFavor > 0) quien.appendChild(U.aviso('info', 'Ya tiene ' + plata(aFavor) + ' a favor: también se usan para pagar.'));
        if (aFavor > 0 && debe > 0) quien.appendChild(botones([{ texto: 'Usar solo lo que tiene a favor', id: 'usar-favor', clic: function () {
          usarAFavor(ctx, { id: cli.id, nombre: cli.nombre, facturas: facturas, a_favor: aFavor }, function () { m.cerrar(); ctx.avisar('ok', 'Se usó el saldo a favor de ' + cli.nombre + '.'); if (o.alGuardar) o.alGuardar(null); });
        } }]));
      } else if (fijo && !sinDeuda) quien.appendChild(h('span', { class: 'nota' }, 'Consultando lo que debe…'));
      valor.nota(usdt && valor.valor() && tasa.valor() ? '= ' + plata(cop) : '');
      tasa.nota(tasaHoy && tasa.valor() === tasaHoy && fecha.valor() && fecha.valor() < U.hoyISO() ? 'Es la de hoy. Si el día del pago era otra, cámbiela.' : '');
      U.vaciar(atajos);
      if (facturas.length) {
        var bs = UI.acciones([atajo('todo', 'Todo lo que debe'), varias ? atajo('vieja', elegida ? facturaTxt(primera()) : 'Factura más vieja') : null]);
        while (bs.firstChild) atajos.appendChild(bs.firstChild);
      }
      U.vaciar(lista);
      if (facturas.length) {
        lista.appendChild(h('p', { class: 'nota' }, !varias ? 'Se le abona a esta factura:' : elegida ? 'Primero la ' + facturaTxt(primera()).toLowerCase() + ', como usted pidió. Tóquela otra vez para volver al orden normal.' : 'Se pagan en este orden. Para pagar otra primero, tóquela.'));
        var tocadas = s.filas.filter(function (x) { return x.aplica > 0; }).length, max = verTodas ? s.filas.length : Math.max(5, tocadas + 1);
        s.filas.slice(0, max).forEach(function (x, i) {
          var f = x.f, esta = f.id === elegida;
          lista.appendChild(renglon({
            n: varias ? i + 1 : null, titulo: facturaTxt(f), sub: U.fecha(f.fecha) + (vacio(f.dias) || x.aplica ? '' : ' · ' + diasTxt(f.dias)),
            valor: !x.aplica ? plata(f.saldo) : x.queda ? 'Queda en ' + plata(x.queda) : 'Queda pagada', nota: x.aplica ? 'se le abonan ' + plata(x.aplica) : '',
            clase: (x.aplica ? (x.queda ? 'parcial' : 'pagada') : '') + (esta ? ' elegida' : ''), id: f.id, elegida: esta, etiqueta: 'Pagar primero la factura ' + f.numero,
            clic: varias ? function () { elegida = esta ? '' : f.id; if (rapido === 'vieja') rellenar(); pintar(); var b = lista.querySelector('[data-f="' + f.id + '"]'); if (b) b.focus(); } : null
          }));
        });
        if (s.filas.length > max) lista.appendChild(boton(s.filas.length - max === 1 ? 'Ver la otra factura' : 'Ver las otras ' + U.entero(s.filas.length - max) + ' facturas', 'btn-peq', function () { verTodas = true; pintar(); }));
      }
      U.vaciar(final);
      final.classList.toggle('oculto', !cli || !cop);
      if (cli && cop) {
        if (facturas.length) final.appendChild(h('div', null, s.debe > 0 ? ['Queda debiendo ', h('b', null, plata(s.debe))] : h('b', null, 'No queda debiendo nada')));
        if (s.sobra > 0) final.appendChild(h('div', { class: 'positivo' }, facturas.length ? 'Sobran y quedan a su favor ' : 'Queda a su favor ', h('b', null, plata(s.sobra))));
      }
    }

    function datos() {
      if (!cli && sinDeuda) traer();
      UI.falta(!cli, fijo ? 'Espere un momento: se está consultando lo que debe.' : 'Elija el cliente.');
      UI.falta(!medio.item(), 'Elija el medio de pago.');
      UI.falta(!valor.valor(), 'Escriba el valor del abono.');
      UI.falta(usdt && !tasa.valor(), 'Escriba la tasa del día.');
      UI.falta(!fecha.valor(), 'Elija la fecha del pago.');
      var d = { cliente_id: cli.id, medio_id: medio.valor(), monto: valor.valor(), fecha: fecha.valor(), nota: nota.valor(), revisar: true };
      if (usdt) d.tasa = tasa.valor();
      if (elegida) d.venta_id = elegida;
      return (enviado = d);
    }
    /** Si sobra plata se pregunta aquí mismo, sin gastar una ida al servidor (que de todas formas lo revisa). */
    function antes(d) {
      var cop = pesos(), sobra = Math.min(simular(cop, facturas, elegida, aFavor).sobra, cop);
      if (sobra <= 0) return Promise.resolve(true);
      return U.confirmar('Queda saldo a favor', (facturas.length ? cli.nombre + ' debe ' + plata(suma(facturas, 'saldo')) + (aFavor > 0 ? ', ya tiene ' + plata(aFavor) + ' a favor' : '') + ' y este abono es de ' + plata(cop) + '.\nLos ' + plata(sobra) + ' que sobran' : cli.nombre + ' no debe nada.\nLos ' + plata(sobra) + ' de este abono') +
        ' quedan a su favor y se descuentan de su próxima factura a crédito.', 'Sí, registrarlo así').then(function (si) { if (si) d.confirmar_excedente = true; return si; });
    }
    function guardado(a, repetida) {
      if (!a) return recuperar();
      var hecho = (repetida ? 'Este abono ya había quedado guardado; no se repitió. ' : '') + a.cliente + ' abonó ' + plata(a.monto_cop) + (usdtTxt(a) ? ' (' + usdtTxt(a) + ')' : '') + ' en ' + a.medio + (a.fecha === U.hoyISO() ? '.' : ' el ' + U.fecha(a.fecha) + '.');
      var queda = a.saldo_cliente > 0 ? ['Queda debiendo ', h('b', null, plata(a.saldo_cliente))] : [h('b', null, 'No queda debiendo nada')];
      var antiguo = a.caja_desde ? 'El pago es anterior al saldo inicial de ' + a.medio + ' (' + U.fecha(a.caja_desde) + '): baja la deuda, pero no cambia el saldo de la cuenta porque ese saldo ya lo incluía.' : '';
      var ventanas = document.querySelectorAll('dialog[open]');
      function otro() { nuevo(ctx, { alGuardar: o.alGuardar, alCambiar: o.alCambiar, alEnviar: o.alEnviar }); }
      // Si cerró la ventana mientras guardaba no se le abre nada: solo se le dice. Tampoco se abre encima de un aviso que todavía no ha leído
      if (soporte.valor() && !m.dlg.isConnected) ctx.avisar('ok', hecho + ' Falta enviarle el recibo: está en Cartera › Abonos.');
      if (soporte.valor() && ventanas[ventanas.length - 1] === m.dlg) {
        m.cerrar();
        recibo(ctx, a, o.alEnviar || o.alCambiar, { aviso: { tipo: 'ok', texto: ['Abono guardado. ', hecho, ' ', queda, '.', a.a_favor_cliente > 0 ? ' Le quedan ' + plata(a.a_favor_cliente) + ' a favor.' : '', antiguo ? [h('br'), h('small', null, antiguo)] : ''] }, seguir: { texto: 'Registrar otro abono', clic: otro } });
        if (o.alGuardar) o.alGuardar(a);
        return;
      }
      cerrarForma('Abono guardado');
      m.cuerpo.appendChild(U.aviso('ok', hecho));
      m.cuerpo.appendChild(h('div', { class: 'cart-final' }, h('div', null, queda), a.a_favor_cliente > 0 ? h('div', { class: 'positivo' }, 'A favor ', h('b', null, plata(a.a_favor_cliente))) : null));
      if (antiguo) m.cuerpo.appendChild(U.aviso('info', antiguo));
      if (a.aplicado.length) m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Se aplicó a:'));
      m.cuerpo.appendChild(renglonesAplicado(ctx, a, o.alCambiar));
      m.pie.appendChild(boton('Listo', '', function () { m.cerrar(); }, 'listo'));
      m.pie.appendChild(boton('Otro abono', '', function () { m.cerrar(); otro(); }, 'otro'));
      m.pie.appendChild(boton('Enviar soporte (imagen)', 'btn-pri', function () { m.cerrar(); recibo(ctx, a, o.alEnviar || o.alCambiar); }, 'recibo'));
      if (o.alGuardar) o.alGuardar(a);
    }
    function cerrarForma(titulo) { U.vaciar(m.cuerpo); U.vaciar(m.pie); m.dlg.classList.add('cart-hecho'); titular(m, titulo); m.dlg.scrollTop = 0; }
    /** Se cortó la red después de guardar y el servidor ya no tiene la respuesta (solo sabe que quedó guardado): se busca el abono para mostrarlo igual. */
    function recuperar() {
      var d = enviado;
      cerrarForma('Abono guardado');
      m.cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      return API.llamar('listarAbonos', { cliente_id: d.cliente_id, medio_id: d.medio_id, desde: d.fecha, hasta: d.fecha }).then(function (r) {
        var x = r.abonos.filter(function (y) { return y.monto_moneda === Math.round(d.monto * 100) / 100; })[0]; // el más nuevo
        return x && API.llamar('getAbono', { id: x.id });
      }).then(null, function () { return null; }).then(function (x) {
        if (x) return guardado(x, true);
        cerrarForma('Abono guardado');
        m.cuerpo.appendChild(U.aviso('ok', 'El abono quedó guardado, pero se cortó la conexión antes de mostrarlo. Está en la lista de abonos: no lo registre otra vez.'));
        m.pie.appendChild(boton('Listo', 'btn-pri', function () { m.cerrar(); }, 'listo'));
        if (o.alGuardar) o.alGuardar(null);
      });
    }

    if (o.deuda) ponerCliente({ id: o.cliente_id, nombre: o.deuda.nombre }, o.deuda); else pintar();
    traer();
    /** Lo que debe el cliente fijo. No empieza por algo más viejo que lo que la persona ya está viendo: la deuda de la pantalla, o una factura que otro acaba de hacer. */
    function deSuCliente() {
      function deAhora() { return API.llamar('getCartera', {}, { sirve: 500 }); } // si acaba de llegar, esa es: no se pide dos veces
      return o.deuda ? deAhora() : UI.leer('getCartera').then(function (l) { return !o.venta_id || l.some(function (x) { return x.facturas.some(function (f) { return f.id === o.venta_id; }); }) ? l : deAhora(); });
    }
    /** true si ya se ve eso mismo: no se vuelve a pintar debajo del dedo. */
    function igual(c) { function que(l, favor) { return JSON.stringify([l.map(function (f) { return [f.id, f.saldo]; }), U.num(favor)]); } return !!cli && que(c.facturas, c.a_favor) === que(facturas, aFavor); }
    /** Abrió de una con lo que se leyó hace un rato: lo de ahora llega por detrás y, si a este cliente le cambió algo, se le dice. */
    function alDia() {
      API.llamar('getCartera', {}, { sirve: 3000 }).then(function (l) {
        if (!quien.isConnected || guardar.guardando) return;
        cartera = l;
        if (cli && !igual(l.filter(function (x) { return x.tercero_id === cli.id; })[0] || { facturas: [] })) ponerCliente(cli);
      }, function () { /* sigue con lo que había: al guardar, el servidor revisa todo otra vez */ });
    }
    function traer() {
      if (campo) campo.esperar(true); else if (sinDeuda) { sinDeuda = false; pintar(); }
      (campo ? campo.cargar().then(function () { return UI.leer('getCartera'); }) : deSuCliente()).then(function (l) {
        if (cli && guardar.guardando) return null; // ya salió con lo que se veía: no se le cambia debajo
        cartera = l; alDia();
        if (campo) { campo.esperar(false); campo.enfocar(); return null; }
        var c = l.filter(function (x) { return o.cliente_id ? x.tercero_id === o.cliente_id : x.facturas.some(function (f) { return f.id === o.venta_id; }); })[0];
        if (c) { if (!igual(c)) ponerCliente({ id: c.tercero_id, nombre: c.nombre }); return null; }
        if (!o.cliente_id) throw new Error('Esa factura ya no debe nada. Cierre esta ventana y toque "Nuevo abono" para elegir el cliente.');
        if (o.deuda) { ponerCliente(cli, { facturas: [], a_favor: o.deuda.a_favor }); return null; } // ya no debe nada
        return UI.terceros('').then(function (ts) { var t = ts.filter(function (x) { return x.id === o.cliente_id; })[0]; ponerCliente({ id: o.cliente_id, nombre: t ? t.nombre : 'El cliente', telefono: t ? t.telefono_whatsapp || '' : undefined }); });
      }).then(null, function (e) {
        if (campo) { campo.esperar(false); campo.items(null, function () { U.vaciar(msg); traer(); }); }
        if (cli) return; // con lo que ya se veía se puede seguir: el servidor vuelve a revisar todo
        U.vaciar(msg).appendChild(U.aviso('error', e.message));
        if (!fijo) return;
        sinDeuda = true; pintar();
        if (e.code) msg.appendChild(h('div', null, boton('Consultar otra vez lo que debe', '', function () { U.vaciar(msg); traer(); })));
      });
    }
    return m;
  }

  // ---------- ver un abono ----------
  /** Detalle de un abono. o: {alCambiar(), alEnviar() (se marcó o se envió el recibo; si no llega, alCambiar), abono (el que ya está en pantalla, para mostrarlo sin esperar)} */
  function abrir(ctx, id, o) {
    o = o || {};
    var m = alSalir(ctx, U.modal('Abono', { propia: true })), msg = h('div', { class: 'mensajes' });
    m.dlg.classList.add('cart-det');
    var actual = null, marcado = null; // marcado: lo que se tocó en la casilla de soporte mientras llegaba el detalle
    function cambio() { if (o.alCambiar) o.alCambiar(); }
    function envio() { if (o.alEnviar) o.alEnviar(); else cambio(); }
    m.dlg.releer = function () { traer(); cambio(); };
    function traer() {
      return API.llamar('getAbono', { id: id }).then(function (a) {
        if (!m.dlg.isConnected || (actual && actual.anulado && !a.anulado)) return;
        if (marcado) { a.soporte_enviado = marcado.si; a.soporte_fecha = marcado.fecha; }
        pintar(a);
      }, function (e) {
        if (!m.dlg.isConnected) return;
        if (!actual) U.vaciar(m.cuerpo);
        conError(msg, e, function () { U.vaciar(msg); traer(); });
        m.cuerpo.appendChild(msg);
      });
    }
    function pintar(a, liberadas) {
      actual = a;
      U.vaciar(m.cuerpo); U.vaciar(m.pie); U.vaciar(msg);
      titular(m, 'Abono de ' + a.cliente);
      var migrado = a.origen === 'migracion', completo = a.saldo_cliente !== undefined;
      if (a.anulado) m.cuerpo.appendChild(U.aviso('error', 'Anulado' + (a.anulado_motivo ? ': ' + a.anulado_motivo : '') + '.'));
      if (liberadas && liberadas.length) m.cuerpo.appendChild(U.aviso('info', (liberadas.length === 1 ? 'La factura volvió a deber: ' : 'Las facturas volvieron a deber: ') + liberadas.map(function (x) { return (x.numero || 'sin número') + ' debe ' + plata(x.saldo); }).join(' · ') + '.'));
      m.cuerpo.appendChild(h('div', { class: 'cart-valor' + (a.anulado ? ' tachado' : '') }, plata(a.monto_cop), usdtTxt(a) ? h('small', null, usdtTxt(a)) : null));
      m.cuerpo.appendChild(UI.datos([['Fecha', U.fecha(a.fecha)], ['Medio de pago', a.medio], ['Registró', a.usuario], ['Nota', a.nota]]));
      var devuelto = suma(a.devuelto, 'monto_cop');
      if (!a.anulado) {
        m.cuerpo.appendChild(h('p', { class: 'nota' }, a.aplicado.length ? 'Se aplicó a:' : devuelto ? 'No se aplicó a ninguna factura:' : 'Todavía no se ha aplicado a ninguna factura.'));
        m.cuerpo.appendChild(renglonesAplicado(ctx, a, function () { traer(); cambio(); }));
      }
      if (completo) m.cuerpo.appendChild(comoEsta(a));
      if (a.caja_desde) m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Es anterior al saldo inicial de ' + a.medio + ' (' + U.fecha(a.caja_desde) + '): bajó la deuda, pero no cambia el saldo de la cuenta.'));
      if (!a.anulado && !migrado) {
        if (a.soporte_remision) m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Se pagó con la factura y la remisión ya se envió: no hace falta otro recibo.'));
        m.cuerpo.appendChild(UI.casillaSoporte(ctx, { tipo: 'abono', id: a.id, enviado: a.soporte_enviado, fecha: a.soporte_fecha, alCambiar: function (si, f) {
          marcado = { si: si, fecha: f };
          actual.soporte_enviado = si; actual.soporte_fecha = f;
          if (actual !== a && m.dlg.isConnected) pintar(actual);
          envio();
        } }).nodo);
      }
      if (!a.anulado && !ctx.admin) m.cuerpo.appendChild(h('p', { class: 'nota' }, '¿Quedó mal? El administrador puede anularlo y registrarlo de nuevo.'));
      if (ctx.admin && devuelto) m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Para anular este abono, primero anule ' + (a.devuelto.length === 1 ? 'la devolución: tóquela arriba.' : 'las devoluciones: tóquelas arriba.')));
      m.cuerpo.appendChild(msg);
      if (ctx.admin && !a.anulado && !devuelto) m.pie.appendChild(boton('Anular', 'btn-peligro', function () { anular(a); }, 'anular'));
      m.pie.appendChild(boton('Estado de cuenta', '', function () { m.cerrar(); ctx.ir('cartera', 'estado', { t: a.cliente_id }); }, 'estado'));
      if (a.anulado && ctx.admin && !migrado) m.pie.appendChild(boton('Registrarlo de nuevo', 'btn-pri', function () { m.cerrar(); nuevo(ctx, { cliente_id: a.cliente_id, venta_id: a.venta_id, previo: a, alGuardar: cambio, alCambiar: cambio, alEnviar: envio }); }, 'otra-vez'));
      if (!a.anulado && !migrado) m.pie.appendChild(boton('Ver o enviar recibo', 'btn-pri', function () { m.cerrar(); recibo(ctx, a, envio); }, 'recibo'));
    }
    function anular(a) {
      var n = a.aplicado.length, f = numerosTxt(a.aplicado, 4);
      UI.pedirMotivo({
        titulo: 'Anular abono de ' + plata(a.monto_cop), boton: 'Anular abono', accion: 'anularAbono', lo_ve: ctx.admin,
        texto: (n ? (n === 1 ? 'La factura ' + f + ' vuelve' : 'Las facturas ' + f + ' vuelven') + ' a deber lo que se había pagado con este abono' : 'Se quita el saldo a favor de ' + a.cliente) +
          (a.origen === 'migracion' ? '. ' : ' y ' + (a.moneda === 'USDT' ? UI.usdt(a.monto_moneda) : plata(a.monto_cop)) + ' salen de ' + a.medio + '. ') + 'El abono queda en la lista marcado como anulado.',
        datos: function (motivo) { return { id: a.id, motivo: motivo }; },
        alGuardar: function (r) { if (!r) traer(); else if (m.dlg.isConnected) { pintar(r, r.facturas_liberadas); m.dlg.scrollTop = 0; } cambio(); } // sin r: ya estaba anulado y la respuesta se perdió con la red
      });
    }
    if (o.abono) pintar(o.abono); else m.cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
    traer();
    return m;
  }

  // ---------- devolverle al cliente la plata que tiene a favor (solo administrador) ----------
  /** Lo que se dice al guardar. d no llega si se cortó la red al responder: la devolución quedó guardada igual. */
  function devueltoTxt(d) {
    return !d ? 'La devolución quedó guardada.' : 'Se le devolvieron ' + plata(d.monto_cop) + (usdtTxt(d) ? ' (' + usdtTxt(d) + ')' : '') + ' a ' + d.cliente + ', de ' + d.medio + '. ' +
      (d.a_favor_cliente > 0 ? 'Le quedan ' + plata(d.a_favor_cliente) + ' a favor.' : 'Ya no tiene nada a favor.') + (d.aviso ? ' ' + d.aviso : '');
  }
  /** Ventana corta para devolverle plata. o: {cliente_id, cliente (nombre), a_favor, monto (lo que se propone; si no llega, todo), cuenta_id y fecha (si ya se saben), alGuardar(lo que quedó, en palabras, la devolución)} */
  function devolver(ctx, o) {
    var aFavor = U.num(o.a_favor), pesos = Math.min(U.num(o.monto) || aFavor, aFavor), enUsdt = false, cuentas = [], gmf = 0, m;
    var lista = { vacio: 'Cargando las cuentas…', alCambiar: deCuenta }, cuenta = UI.campoLista('¿De qué cuenta sale?', [], lista);
    // pesos: lo que se le va a devolver; si lo escrito son USDT queda en 0 y se saca de ahí
    var monto = UI.campoDinero('¿Cuánto le devuelve?', { valor: pesos, alCambiar: function (v) { pesos = enUsdt ? 0 : v || 0; pintar(); } });
    var tasa = UI.campoDinero('Tasa del día', { decimales: 2, alCambiar: function () { proponer(); pintar(); } }), fecha = UI.campoFecha('Fecha', { valor: o.fecha || U.hoyISO(), alCambiar: pintar });
    var nota = UI.campoTexto('Nota (opcional)', { max: 200, ejemplo: 'Ej.: devolvió un equipo' }), queda = h('div', { class: 'cart-final', role: 'status' });
    tasa.nodo.classList.add('oculto');

    function cta() { return cuentas.filter(function (c) { return c.id === cuenta.valor(); })[0] || null; }
    /** Lo que se le devuelve, en pesos. En USDT casi nunca da exacto: por menos de $1.000 se cuadra con todo lo que tiene a favor. Igual que en el servidor. */
    function cop() {
      var p = enUsdt ? Math.round((monto.valor() || 0) * (tasa.valor() || 0)) : monto.valor() || 0;
      return enUsdt && p && Math.abs(p - aFavor) < 1000 ? aFavor : p;
    }
    function proponer() { if (pesos) monto.poner(!enUsdt ? pesos : tasa.valor() ? Math.round(pesos / tasa.valor() * 100) / 100 : null); }
    function deCuenta() {
      var c = cta(), u = !!c && c.moneda === 'USDT';
      if (u !== enUsdt) { pesos = pesos || cop(); enUsdt = u; monto.moneda(u ? 'USDT' : 'COP'); tasa.nodo.classList.toggle('oculto', !u); proponer(); }
      pintar();
    }
    function pintar() {
      var c = cta(), p = cop(), sale = monto.valor() || 0, imp = c && c.gmf && !enUsdt ? Math.round(sale * gmf) : 0, fin = c ? Math.round((c.saldo - sale - imp) * 100) / 100 : 0;
      if (cuentas.length) U.vaciar(m.mensajes); // ya cambió algo: el error de antes no se queda ahí
      monto.nota(enUsdt && p ? '= ' + plata(p) : '');
      queda.classList.toggle('oculto', !p);
      U.vaciar(queda);
      if (p > aFavor) { queda.appendChild(U.aviso('error', 'Solo tiene ' + plata(aFavor) + ' a favor.')); return; }
      queda.appendChild(h('div', null, p < aFavor ? ['Le quedan a favor ', h('b', null, plata(aFavor - p))] : h('b', null, 'No le queda nada a favor')));
      if (!c) return;
      if (c.fecha_saldo && fecha.valor() && fecha.valor() < c.fecha_saldo) { queda.appendChild(U.aviso('adv', 'La fecha es anterior al saldo inicial de ' + c.nombre + ' (' + U.fecha(c.fecha_saldo) + '): queda anotada, pero no cambia su saldo.')); return; }
      queda.appendChild(h('div', null, c.nombre + ' queda en ', h('b', null, UI.dinero(fin, c.moneda)), imp ? ' (con ' + plata(imp) + ' del 4x1000)' : ''));
      if (fin < 0) queda.appendChild(U.aviso('adv', c.nombre + ' queda en negativo. Puede guardarlo, pero revise si falta registrar una entrada.'));
    }
    m = alSalir(ctx, UI.formulario({
      titulo: 'Devolverle la plata', texto: 'Guardar devolución', accion: 'devolverAFavor', alGuardar: function (d) { o.alGuardar(devueltoTxt(d), d); },
      cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, h('b', null, o.cliente), ' tiene ' + plata(aFavor) + ' a favor.'), cuenta.nodo, h('div', { class: 'campos' }, monto.nodo, tasa.nodo, fecha.nodo), nota.nodo, queda],
      datos: function () {
        UI.falta(!cta(), 'Elija de qué cuenta sale la plata.');
        UI.falta(!monto.valor(), 'Escriba cuánto le devuelve.');
        UI.falta(enUsdt && !tasa.valor(), 'Escriba la tasa del día.');
        UI.falta(cop() > aFavor, o.cliente + ' solo tiene ' + plata(aFavor) + ' a favor.');
        UI.falta(!fecha.valor(), 'Elija la fecha.');
        var d = { cliente_id: o.cliente_id, cuenta_id: cuenta.valor(), monto: monto.valor(), fecha: fecha.valor(), nota: nota.valor() };
        if (enUsdt) d.tasa = tasa.valor();
        return d;
      }
    }));
    pintar();
    traer();
    function traer() {
      UI.leer('listarCuentas', {}).then(function (r) {
        U.vaciar(m.mensajes);
        cuentas = r.cuentas; gmf = U.num(r.gmf_4x1000); lista.vacio = 'Elija…';
        if (r.tasa) tasa.poner(r.tasa);
        cuenta.opciones(cuentas.map(function (c) { return { id: c.id, texto: c.nombre + ' · tiene ' + UI.dinero(c.saldo, c.moneda) }; }), cuentas.length === 1 ? cuentas[0].id : o.cuenta_id || '');
        deCuenta();
      }, function (e) { conError(m.mensajes, e, traer); });
    }
    return m;
  }
  /** Detalle de una devolución. o: {alCambiar()} */
  function verDevolucion(ctx, id, o) {
    o = o || {};
    var m = alSalir(ctx, U.modal('Devolución a un cliente', { propia: true }));
    m.dlg.classList.add('cart-det');
    function cambio() { if (o.alCambiar) o.alCambiar(); }
    function traer() {
      U.vaciar(m.cuerpo).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      API.llamar('getDevolucion', { id: id }).then(pintar, function (e) { conError(m.cuerpo, e, traer); });
    }
    function pintar(d) {
      if (!m.dlg.isConnected) return;
      U.vaciar(m.cuerpo); U.vaciar(m.pie);
      titular(m, 'Devolución a ' + d.cliente);
      if (d.anulada) m.cuerpo.appendChild(U.aviso('error', 'Anulada' + (d.anulada_motivo ? ': ' + d.anulada_motivo : '') + '.'));
      if (d.aplicado && d.aplicado.length) m.cuerpo.appendChild(U.aviso('info', 'Con esa plata se pagó lo que debía: ' + d.aplicado.map(function (x) { return facturaTxt(x).toLowerCase() + ', ' + plata(x.monto_cop); }).join(' · ') + '.'));
      m.cuerpo.appendChild(h('div', { class: 'cart-valor' + (d.anulada ? ' tachado' : '') }, plata(d.monto_cop), usdtTxt(d) ? h('small', null, usdtTxt(d)) : null));
      m.cuerpo.appendChild(UI.datos([['Fecha', U.fecha(d.fecha)], ['Salió de', d.medio], ['Registró', d.usuario], ['Nota', d.nota]]));
      if (d.abonos.length) {
        m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Es plata que había pagado así:'));
        m.cuerpo.appendChild(h('div', { class: 'cart-lista' }, d.abonos.map(function (a) {
          var cual = a.fecha ? 'del ' + U.fecha(a.fecha) : 'sin fecha';
          return renglon({ titulo: 'Abono ' + cual, sub: a.medio, valor: plata(a.monto_cop), id: a.abono_id, etiqueta: 'Ver el abono ' + cual, clic: function () { abrir(ctx, a.abono_id, { alCambiar: function () { traer(); cambio(); } }); } });
        })));
      }
      m.cuerpo.appendChild(comoEsta(d));
      if (d.caja_desde) m.cuerpo.appendChild(h('p', { class: 'nota' }, 'Es anterior al saldo inicial de ' + d.medio + ' (' + U.fecha(d.caja_desde) + '): quedó anotada, pero no cambia el saldo de la cuenta.'));
      if (!d.anulada && !ctx.admin) m.cuerpo.appendChild(h('p', { class: 'nota' }, '¿Quedó mal? El administrador puede anularla.'));
      if (!d.anulada && ctx.admin) m.pie.appendChild(boton('Anular', 'btn-peligro', function () {
        UI.pedirMotivo({
          titulo: 'Anular devolución de ' + plata(d.monto_cop), boton: 'Anular devolución', accion: 'anularDevolucion',
          texto: (d.moneda === 'USDT' ? UI.usdt(d.monto_moneda) : plata(d.monto_cop)) + ' vuelven a ' + d.medio + ' y a ' + d.cliente + (d.saldo_cliente > 0 ? ' se le abona esa plata a lo más viejo que debe' : ' le queda otra vez esa plata a favor') + '. La devolución queda en la lista marcada como anulada.',
          datos: function (motivo) { return { id: d.id, motivo: motivo }; },
          alGuardar: function (r) { if (r) pintar(r); else traer(); cambio(); } // sin r: quedó anulada y la respuesta se perdió con la red
        });
      }, 'anular'));
      m.pie.appendChild(boton('Estado de cuenta', '', function () { m.cerrar(); ctx.ir('cartera', 'estado', { t: d.cliente_id }); }, 'estado'));
    }
    traer();
    return m;
  }

  window.Abonos = {
    /** nuevo(ctx, {cliente_id, venta_id, alGuardar(abono)}); abono llega null si se usó el saldo a favor o si se cortó la red y no se pudo mostrar */
    nuevo: nuevo,
    /** abrir(ctx, abono_id, {alCambiar()}) */
    abrir: abrir,
    /** devolver(ctx, {cliente_id, cliente, a_favor, monto, cuenta_id, fecha, alGuardar(texto, devolución)}): solo para el administrador · verDevolucion(ctx, devolucion_id, {alCambiar()}) */
    devolver: devolver, verDevolucion: verDevolucion,
    /** El reparto que se muestra mientras se escribe: las pruebas lo comparan con el del servidor. */
    cuadre: cuadre, simular: simular
  };

  /** Se guardó algo y lo nuevo viene en camino: lo de antes se ve apagado, y no se puede tocar, hasta que llegue. */
  function apagar(nodos, si) { nodos.forEach(function (n) { n.classList.toggle('rs-viejo', si); }); }
  function apagado(n) { return n.classList.contains('rs-viejo'); }
  var SIN_LISTA = 'Quedó guardado, pero la lista no se pudo actualizar. '; // lo que deben no cambió: la que está a la vista se deja

  // ---------- pantalla: por cobrar ----------
  var ORDEN = { rojo: 2, amarillo: 1, verde: 0 };
  var ORDENES = {
    urgencia: { texto: 'Más urgente', f: function (a, b) { return ORDEN[semDe(b).color] - ORDEN[semDe(a).color] || b.saldo - a.saldo; } },
    saldo: { texto: 'El que más debe', f: function (a, b) { return b.saldo - a.saldo; } },
    dias: { texto: 'El más atrasado', f: function (a, b) { return (vacio(b.dias) ? -1 : b.dias) - (vacio(a.dias) ? -1 : a.dias) || b.saldo - a.saldo; } },
    nombre: { texto: 'Por nombre', f: function (a, b) { return String(a.nombre).localeCompare(String(b.nombre)); } }
  };
  S.cartera = function (ctx) {
    P.cargando(ctx.root);
    var st = { sem: '', cobro: ctx.params.cobro || '', texto: '', orden: 'urgencia', ver: TANDA }, lista = [];
    var zCobros = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por lo que prometieron' });
    var zTotales = h('div', { class: 'cart-totales cart-cuadros', role: 'group', 'aria-label': 'Totales: toque uno para filtrar' }), zona = h('section', { class: 'card tabla cart-tabla cart-cobrar' });
    function abonar(c) { nuevo(ctx, { cliente_id: c ? c.tercero_id : '', deuda: c, alGuardar: refrescar, alCambiar: refrescar, alEnviar: traer }); }
    function verCuenta(c) { ctx.ir('cartera', 'estado', { t: c.tercero_id }); }
    ctx.releer = refrescar;
    var pedido = 0 /* si se guarda dos veces seguidas, solo vale la última respuesta */, todo = [zTotales, zCobros, zona];
    function refrescar() { apagar(todo, true); return traer(); }
    /** Quedó anotado un cobro, o se envió el recibo: deben lo mismo, y la lista se sigue usando mientras tanto (casi siempre se les cobra a varios seguidos). */
    function traer() {
      var n = ++pedido;
      return UI.leer('getCartera').then(function (l) { if (n !== pedido) return; apagar(todo, false); lista = l || []; U.sinMover(ctx.root, pintar); },
        function (e) { if (n !== pedido) return; if (apagado(zona) || e.code !== 'RED') P.fallo(ctx, e); else ctx.avisar('adv', SIN_LISTA + e.message); });
    }

    function grupo(cual) { return lista.filter(function (c) { return !cual || (cual === 'favor' ? c.a_favor > 0 : semDe(c).color === cual); }); }
    function pintar() {
      function total(id, titulo) {
        var l = grupo(id), dias = l.reduce(function (x, c) { return Math.max(x, vacio(c.dias) ? -1 : c.dias); }, -1);
        return { id: id, titulo: titulo, valor: plata(suma(l, 'saldo')), color: id, nota: l.length ? plural(l.length, 'cliente', 'clientes') + (id && dias > 0 ? ' · hasta ' + plural(dias, 'día', 'días') : '') : 'Ninguno' };
      }
      var favor = grupo('favor');
      if (st.sem === 'favor' && !favor.length) st.sem = '';
      totales(zTotales, [total('', 'Total por cobrar'), total('rojo', 'En rojo'), total('amarillo', 'En amarillo'), total('verde', 'Al día'),
        favor.length ? { id: 'favor', titulo: 'Tienen a favor', valor: plata(suma(favor, 'a_favor')), nota: plural(favor.length, 'cliente', 'clientes') + ' · se usa en su próximo abono' } : null
      ], st.sem, function (id) { st.sem = id; st.ver = TANDA; pintar(); });
      Cobros.filtros(zCobros, lista, st.cobro, function (id) { st.cobro = id; st.ver = TANDA; ctx.ir('cartera', 'porcobrar', id ? { cobro: id } : {}, true); pintar(); });
      pintarLista();
    }
    function pintarLista() {
      var partes = UI.norm(st.texto).split(' ').filter(Boolean);
      var fil = grupo(st.sem).filter(function (c) {
        var t = UI.norm([c.nombre, c.ciudad, c.telefono].concat(c.facturas.map(function (f) { return f.numero; })).join(' '));
        return Cobros.pasa(c, st.cobro) && partes.every(function (p) { return t.indexOf(p) >= 0; });
      }).sort(ORDENES[st.orden].f);
      U.vaciar(zona).appendChild(P.titulo('Quién debe' + (fil.length ? ' · ' + plural(fil.length, 'cliente', 'clientes') : ''), 'cartera', function () { return hojasCartera(fil, ctx.admin); }));
      zona.appendChild(P.tabla([
        { t: 'Cliente', v: function (c) { return h('span', { class: 'cart-dos' }, h('b', null, c.nombre), h('small', null, c.ciudad || '')); }, prin: true, cls: 'cart-f1' },
        { t: 'Debe', v: function (c) { return h('span', { class: 'cart-dos' }, h('b', { class: 'cart-saldo' }, plata(c.saldo)), c.a_favor > 0 ? h('small', { class: 'positivo' }, 'a favor ' + plata(c.a_favor)) : null); }, n: true, cls: 'cart-f1 cart-der' },
        { t: 'Facturas', v: function (c) { return (c.facturas.length === 1 ? 'Factura ' : 'Facturas ') + numerosTxt(c.facturas, 3); }, cls: 'cart-f2' },
        { t: 'Estado', v: function (c) { return [semDias(c), Cobros.lineas(c.cobro)]; }, cls: 'cart-f2 cart-der cobro-celda' },
        { t: '', v: function (c) {
          return botones([
            { texto: 'Abonar', id: 'abonar', clase: 'btn-pri', aria: 'Abonar a ' + c.nombre, clic: function () { abonar(c); } },
            { texto: 'Cobrar por WhatsApp', id: 'cobrar', aria: 'Cobrar por WhatsApp a ' + c.nombre, clic: function () { cobrar(ctx, { id: c.tercero_id, nombre: c.nombre, telefono: c.telefono, a_favor: c.a_favor, facturas: c.facturas }, traer); } },
            { texto: 'Anotar', id: 'anotar', aria: 'Anotar una llamada o lo que contestó ' + c.nombre, clic: function () { Cobros.anotar(ctx, { id: c.tercero_id, nombre: c.nombre }, traer); } },
            { texto: 'Ver cuenta', id: 'estado', aria: 'Estado de cuenta de ' + c.nombre, clic: function () { verCuenta(c); } }
          ]);
        }, cls: 'cart-f3 cart-todo' }
      ], fil.slice(0, st.ver), {
        clic: verCuenta, pie: fil.length > 1 ? ['Total', plata(suma(fil, 'saldo')), '', '', ''] : null,
        vacio: lista.length ? 'Ningún cliente coincide. Cambie el filtro o el texto.' : 'Nadie debe nada. Cuando haga una venta a crédito, el cliente aparece aquí.'
      }));
      if (fil.length > st.ver) zona.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (fil.length - st.ver) + ')', '', function () { st.ver += TANDA; pintarLista(); })));
    }

    return UI.leer('getCartera').then(function (l) {
      lista = l || [];
      var orden = UI.campoLista('Ordenar', Object.keys(ORDENES).map(function (k) { return { id: k, texto: ORDENES[k].texto }; }), { valor: st.orden, alCambiar: function (v) { st.orden = v; pintarLista(); } });
      var busca = UI.buscador('Buscar cliente o factura', function (t) { st.texto = t; st.ver = TANDA; pintarLista(); });
      var root = U.vaciar(ctx.root);
      root.appendChild(zTotales);
      root.appendChild(zCobros);
      root.appendChild(h('div', { class: 'cart-filtros' }, busca.nodo, orden.nodo, boton('＋ Nuevo abono', 'btn-pri', function () { abonar(null); }, 'nuevo')));
      root.appendChild(zona);
      pintar();
      adelantar(true);
    }, function (e) { P.fallo(ctx, e); });
  };
  function hojasCartera(l, admin) {
    var fs = [];
    l.forEach(function (c) { c.facturas.forEach(function (f) { fs.push([c.nombre, String(f.numero || ''), f.fecha || 'Sin fecha', P.nv(f.dias), f.vence || '', P.nv(f.total_cop), P.nv(f.abonado), P.nv(f.saldo), semDe(f).texto, f.observacion || '']); }); });
    return [
      { nombre: 'Por cobrar', encabezados: ['Cliente', 'Ciudad', 'Teléfono', 'Facturas', 'Debe', 'A favor', 'Días (factura más vieja)', 'Estado'].concat(admin ? ['Nivel'] : []), filas: l.map(function (c) { return [c.nombre, c.ciudad || '', String(c.telefono || ''), c.facturas.length, P.nv(c.saldo), P.nv(c.a_favor), vacio(c.dias) ? 'Sin fecha' : c.dias, semDe(c).texto].concat(admin ? [c.nivel_precio || ''] : []); }) }, // el nivel de precio es del administrador, como en Clientes
      { nombre: 'Facturas', encabezados: ['Cliente', 'Factura', 'Fecha', 'Días', 'Vence', 'Valor', 'Abonado', 'Debe', 'Estado', 'Observación'], filas: fs }
    ];
  }

  // ---------- pantalla: abonos ----------
  var DEVUELTO = 'devuelto'; // la tarjeta de lo devuelto filtra igual que las de los medios de pago
  S.abonos = function (ctx) {
    var st = { cliente: ctx.params.t || '', medio: '', soporte: '', texto: '', anulados: false, ver: TANDA }, d = null, pedido = 0;
    var per = UI.periodo({ tipo: st.cliente ? 'anio' : 'mes', alCambiar: function () { st.ver = TANDA; cargar(); } });
    var zMedios = h('div', { class: 'cart-totales', role: 'group', 'aria-label': 'Totales por medio de pago: toque uno para filtrar' }), zona = h('section', { class: 'card tabla cart-tabla cart-abonos' }), zDevueltos = h('div'), zFavor = h('div'), todo = [zMedios, zona, zDevueltos, zFavor];
    var cCliente = UI.campoLista('Cliente', [], { vacio: 'Todos los clientes', alCambiar: function (v) { st.cliente = v; ctx.ir('cartera', 'abonos', v ? { t: v } : {}, true); repintar(); } });
    var soporte = UI.segmento('Recibo', [{ id: '', texto: 'Todos' }, { id: 'pendiente', texto: 'Sin enviar' }, { id: 'enviado', texto: 'Enviados' }], { valor: '', conEtiqueta: true, alCambiar: function (v) { st.soporte = v; repintar(); } });
    var anulados = UI.casilla('Mostrar los anulados', false, function (v) { st.anulados = v; repintar(); });
    var busca = UI.buscador('Buscar cliente, factura o valor', function (t) { st.texto = t; repintar(); });
    var root = U.vaciar(ctx.root);
    root.appendChild(h('div', { class: 'cart-cab' }, per.nodo, boton('＋ Nuevo abono', 'btn-pri', function () { nuevo(ctx, { cliente_id: st.cliente, alGuardar: alGuardar, alCambiar: refrescar, alEnviar: traer }); }, 'nuevo')));
    root.appendChild(zMedios);
    // en el celular los demás filtros se recogen en un botón, para que la lista quede a la vista
    var otros = h('div', { class: 'cart-otros' }, cCliente.nodo, soporte.nodo, anulados.nodo);
    var bOtros = h('button', { type: 'button', class: 'btn cart-solo-cel', 'data-accion': 'filtros', 'aria-expanded': 'false', onClick: function () { bOtros.setAttribute('aria-expanded', otros.classList.toggle('abierto') ? 'true' : 'false'); } }, 'Filtros');
    root.appendChild(h('div', { class: 'cart-filtros cart-filtros-ab' }, busca.nodo, bOtros, otros));
    root.appendChild(zona);
    root.appendChild(zDevueltos);
    root.appendChild(zFavor);

    function repintar() { st.ver = TANDA; if (d) pintar(); }
    function pedir() { var r = per.valor(); return UI.leer('listarAbonos', { desde: r.desde, hasta: r.hasta, incluir_anulados: true }); }
    function cargar() {
      d = null; U.vaciar(zMedios); U.vaciar(zDevueltos); apagar(todo, false); // lo de otras fechas no se queda a la vista bajo el título de estas
      U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      return traer();
    }
    ctx.releer = refrescar;
    /** Después de guardar: trae lo nuevo sin borrar la lista mientras llega. */
    function refrescar() { apagar(todo, true); return traer(); }
    /** Sola, cuando se envió un recibo: los abonos son los mismos y se puede seguir con el siguiente. */
    function traer() {
      var n = ++pedido;
      return pedir().then(function (x) {
        if (n !== pedido) return;
        var habia = d; apagar(todo, false); d = x; llenarClientes();
        if (habia) U.sinMover(ctx.root, pintar); else pintar();
      }, function (e) {
        if (n !== pedido) return;
        if (d && !apagado(zona) && e.code === 'RED') { ctx.avisar('adv', SIN_LISTA + e.message); return; }
        apagar(todo, false); d = null; todo.forEach(U.vaciar); zona.classList.remove('oculto'); conError(zona, e, cargar);
      });
    }
    function alGuardar(a) {
      var r = per.valor();
      if (a && (a.fecha < r.desde || a.fecha > r.hasta)) ctx.avisar('info', 'El abono de ' + a.cliente + ' quedó con fecha ' + U.fecha(a.fecha) + ': cambie el periodo para verlo en la lista.');
      refrescar();
    }
    function llenarClientes() {
      var m = {};
      d.abonos.forEach(function (a) { m[a.cliente_id] = a.cliente; });
      if (st.cliente && !m[st.cliente]) { // viene de otra pantalla y no tiene abonos en el periodo: se busca su nombre
        m[st.cliente] = 'Cliente elegido';
        UI.terceros('').then(function (l) { l.forEach(function (t) { if (t.id === st.cliente) { m[t.id] = t.nombre; opciones(); } }); }, function () { /* se queda el texto general */ });
      }
      function opciones() { cCliente.opciones(Object.keys(m).map(function (k) { return { id: k, texto: m[k] }; }).sort(function (a, b) { return a.texto.localeCompare(b.texto); }), st.cliente); }
      opciones();
    }
    /** ¿Pasa los filtros? Sirve para un abono y para una devolución, que no tiene recibo y también se busca por esa palabra. */
    function pasa(a, partes, sinMedio) {
      var esDev = a.anulada !== undefined;
      if ((a.anulado || a.anulada) && !st.anulados) return false;
      if (st.cliente && a.cliente_id !== st.cliente) return false;
      if (!sinMedio && st.medio && (a.medio_id || 'antes') !== st.medio && !(esDev && st.medio === DEVUELTO)) return false;
      if (st.soporte) {
        var si = a.soporte_enviado || a.soporte_remision;
        if (esDev || a.anulado || a.origen === 'migracion' || (st.soporte === 'enviado') !== !!si) return false;
      }
      if (!partes.length) return true;
      var t = UI.norm([a.cliente, a.medio, a.nota, a.monto_cop, U.entero(a.monto_cop), a.moneda === 'USDT' ? UI.usdt(a.monto_moneda) : ''].concat(esDev ? 'devolucion' : a.aplicado.map(function (x) { return x.numero; })).join(' '));
      return partes.every(function (p) { return t.indexOf(p) >= 0; });
    }
    function pintar() {
      var partes = UI.norm(st.texto).split(' ').filter(Boolean);
      var sinMedio = d.abonos.filter(function (a) { return pasa(a, partes, true); }), fil = sinMedio.filter(function (a) { return pasa(a, partes); });
      var vivos = sinMedio.filter(function (a) { return !a.anulado; }), medios = {}, orden = [];
      vivos.forEach(function (a) {
        var k = a.medio_id || 'antes';
        if (!medios[k]) { medios[k] = { id: k, medio: a.medio, moneda: a.moneda, monto: 0, cop: 0, n: 0 }; orden.push(medios[k]); }
        medios[k].monto += a.monto_moneda; medios[k].cop += a.monto_cop; medios[k].n++;
      });
      orden.sort(function (a, b) { return b.cop - a.cop; });
      var devSinMedio = (d.devoluciones || []).filter(function (x) { return pasa(x, partes, true); }), devueltas = devSinMedio.filter(function (x) { return pasa(x, partes); }), hechas = devSinMedio.filter(function (x) { return !x.anulada; });
      if (st.medio === DEVUELTO && !devSinMedio.length) { st.medio = ''; return pintar(); }
      totales(zMedios, [{ id: '', titulo: 'Todo lo recibido', valor: plata(suma(vivos, 'monto_cop')), nota: plural(vivos.length, 'abono', 'abonos') }].concat(orden.map(function (x) {
        return { id: x.id, titulo: x.medio, valor: x.moneda === 'USDT' ? UI.usdt(x.monto) : plata(x.cop), nota: (x.moneda === 'USDT' ? '= ' + plata(x.cop) + ' · ' : '') + plural(x.n, 'abono', 'abonos') };
      }), devSinMedio.length ? { id: DEVUELTO, titulo: 'Devuelto a clientes', valor: plata(suma(hechas, 'monto_cop')), nota: plural(hechas.length, 'devolución', 'devoluciones') } : []), st.medio, function (id) { st.medio = id; repintar(); });
      var nf = [st.cliente, st.soporte, st.anulados].filter(Boolean).length, nulos = fil.filter(function (a) { return a.anulado; }).length;
      bOtros.textContent = 'Filtros' + (nf ? ' (' + nf + ')' : '');

      U.vaciar(zona).appendChild(P.titulo(plural(fil.length - nulos, 'abono', 'abonos') + (nulos ? ' y ' + plural(nulos, 'anulado', 'anulados') : ''), 'abonos', function () { return hojasAbonos(fil, orden, devueltas); }));
      zona.appendChild(P.tabla([
        { t: 'Fecha', v: function (a) { return U.fecha(a.fecha); }, cls: 'cart-f2 cart-c1' },
        { t: 'Cliente', v: function (a) { return a.cliente; }, prin: true, cls: 'cart-f1' },
        { t: 'Medio de pago', v: function (a) { return a.medio; }, cls: 'cart-f2 cart-c2' },
        { t: 'Valor', v: function (a) { return h('span', { class: 'cart-dos' }, h('b', { class: a.anulado ? 'tachado' : null }, plata(a.monto_cop)), usdtTxt(a) ? h('small', null, usdtTxt(a)) : null); }, n: true, cls: 'cart-f1 cart-der' },
        { t: 'Se aplicó a', v: function (a) {
          if (a.anulado) return a.anulado_motivo || 'Sin motivo';
          return [a.aplicado.length ? (a.aplicado.length === 1 ? 'Factura ' : 'Facturas ') + numerosTxt(a.aplicado, 3) : '', a.devuelto ? 'Devueltos ' + plata(suma(a.devuelto, 'monto_cop')) : '', a.sin_aplicar > 0 ? plata(a.sin_aplicar) + ' a favor' : ''].filter(Boolean).join(' · ');
        }, cls: 'cart-f3' },
        { t: 'Registró', v: function (a) { return a.usuario; }, cls: 'cart-f4 cart-rot' },
        { t: 'Recibo', v: soporteChip, cls: 'cart-f2 cart-der' },
        { t: '', v: function (a) { return a.anulado || a.origen === 'migracion' ? h('span') : botones([{ texto: 'Recibo', id: 'recibo', aria: 'Recibo de ' + a.cliente + ' por ' + plata(a.monto_cop), clic: function () { recibo(ctx, a, traer); } }]); }, cls: 'cart-f34 cart-der' }
      ], fil.slice(0, st.ver), {
        clic: function (a) { abrir(ctx, a.id, { abono: a, alCambiar: refrescar, alEnviar: traer }); }, claseFila: function (a) { return a.anulado ? 'cart-anulado' : ''; },
        pie: fil.length > 1 ? ['Total', '', '', plata(suma(fil.filter(function (a) { return !a.anulado; }), 'monto_cop')), '', '', '', ''] : null,
        vacio: d.abonos.some(function (a) { return !a.anulado; }) || st.anulados ? 'Ningún abono coincide con los filtros.' : 'No hay abonos en este periodo. Toque "＋ Nuevo abono" para registrar uno.'
      }));
      if (fil.length > st.ver) zona.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (fil.length - st.ver) + ')', '', function () { st.ver += TANDA; pintar(); })));
      zona.classList.toggle('oculto', st.medio === DEVUELTO);
      U.vaciar(zDevueltos);
      if (devueltas.length) zDevueltos.appendChild(h('section', { class: 'card tabla cart-tabla cart-devueltos' }, P.titulo('Devoluciones a clientes', 'devoluciones', function () { return [hojaDevueltos(devueltas)]; }),
        h('p', { class: 'nota cart-pie' }, 'Plata que tenían a favor y se les devolvió. En lo recibido no está restada.'), P.tabla([
          { t: 'Fecha', v: function (x) { return U.fecha(x.fecha); }, cls: 'cart-f2 cart-c1' },
          { t: 'Cliente', v: function (x) { return x.cliente; }, prin: true, cls: 'cart-f1' },
          { t: 'Salió de', v: function (x) { return x.medio; }, cls: 'cart-f2 cart-c2' },
          { t: 'Valor', v: function (x) { return h('span', { class: 'cart-dos' }, h('b', { class: x.anulada ? 'tachado' : null }, plata(x.monto_cop)), usdtTxt(x) ? h('small', null, usdtTxt(x)) : null); }, n: true, cls: 'cart-f1 cart-der' },
          { t: 'Nota', v: function (x) { return x.anulada ? 'Anulada: ' + x.anulada_motivo : x.nota; }, cls: 'cart-f3' },
          { t: 'Registró', v: function (x) { return x.usuario; }, cls: 'cart-f4 cart-rot' }
        ], devueltas, { clic: function (x) { verDevolucion(ctx, x.id, { alCambiar: refrescar }); }, claseFila: function (x) { return x.anulada ? 'cart-anulado' : ''; } })));
      U.vaciar(zFavor);
      if (d.a_favor.length) zFavor.appendChild(UI.tarjeta('Clientes con saldo a favor',
        h('p', { class: 'nota' }, 'Plata que ya entregaron y no se ha aplicado a ninguna factura. Se descuenta sola de su próxima factura a crédito.'),
        h('div', { class: 'cart-lista' }, d.a_favor.map(function (c) {
          var suya = renglon({ titulo: c.cliente, valor: plata(c.a_favor), clase: 'favor', etiqueta: 'Estado de cuenta de ' + c.cliente, clic: function () { ctx.ir('cartera', 'estado', { t: c.cliente_id }); } });
          return !ctx.admin ? suya : h('div', { class: 'cart-favor' }, suya, h('button', { type: 'button', class: 'btn', 'data-accion': 'devolver', 'aria-label': 'Devolverle la plata a ' + c.cliente, onClick: function () {
            devolver(ctx, { cliente_id: c.cliente_id, cliente: c.cliente, a_favor: c.a_favor, alGuardar: function (texto) { ctx.avisar('ok', texto); refrescar(); } });
          } }, 'Devolverle la plata'));
        }))));
    }
    return cargar().then(function () {
      if (ctx.params.favor && d) { if (d.a_favor.length) zFavor.scrollIntoView({ block: 'start' }); else ctx.avisar('info', 'Ningún cliente tiene plata a favor.'); } // viene a devolverle la plata a alguien
      adelantar();
    });
  };
  function hojaDevueltos(l) {
    return { nombre: 'Devoluciones', encabezados: ['Fecha', 'Cliente', 'Salió de', 'Moneda', 'Valor en la moneda', 'Tasa', 'Valor en pesos', 'Registró', 'Nota', 'Anulada'],
      filas: l.map(function (x) { return [x.fecha, x.cliente, x.medio, x.moneda, P.nv(x.monto_moneda), P.nv(x.tasa), P.nv(x.monto_cop), x.usuario, x.nota, x.anulada ? 'Anulada: ' + x.anulada_motivo : '']; }) };
  }
  function hojasAbonos(l, medios, devueltas) {
    return [
      { nombre: 'Abonos', encabezados: ['Fecha', 'Cliente', 'Medio de pago', 'Moneda', 'Valor en la moneda', 'Tasa', 'Valor en pesos', 'Se aplicó a', 'Devuelto al cliente', 'A favor', 'Registró', 'Recibo enviado', 'Nota', 'Anulado'],
        filas: l.map(function (a) { return [a.fecha, a.cliente, a.medio, a.moneda, P.nv(a.monto_moneda), P.nv(a.tasa), P.nv(a.monto_cop), a.aplicado.map(function (x) { return (x.numero || 'sin número') + ': ' + U.cop(x.monto_cop); }).join('; '), suma(a.devuelto, 'monto_cop'), P.nv(a.sin_aplicar), a.usuario, a.anulado || a.origen === 'migracion' ? '' : a.soporte_enviado || a.soporte_remision ? 'Sí' : 'No', a.nota, a.anulado ? 'Anulado: ' + a.anulado_motivo : '']; }) },
      { nombre: 'Por medio de pago', encabezados: ['Medio de pago', 'Moneda', 'Abonos', 'Total en la moneda', 'Total en pesos'], filas: medios.map(function (x) { return [x.medio, x.moneda, x.n, Math.round(x.monto * 100) / 100, x.cop]; }) }
    ].concat(devueltas.length ? hojaDevueltos(devueltas) : []);
  }

  // ---------- pantalla: estado de cuenta ----------
  S.estado = function (ctx) {
    var id = ctx.params.t || '', e = null, pedido = 0, verMov = TANDA, per = null, tocado = false, zMovs = null;
    var campo = campoCliente(ctx, { alElegir: function (c) { id = c ? c.id : ''; ctx.ir('cartera', 'estado', id ? { t: id } : {}, true); if (id) cargar(); else inicio(); } });
    var zona = h('div', { class: 'pila', style: 'gap:16px' }), root = U.vaciar(ctx.root);
    root.appendChild(h('div', { class: 'cart-elegir' }, campo.nodo));
    root.appendChild(zona);
    function espera() { apagar([zona], false); U.vaciar(zona).appendChild(h('div', { class: 'card vacio' }, 'Cargando…')); }

    /** Sin cliente elegido: los que deben, a un toque. */
    function inicio() {
      var n = ++pedido;
      espera();
      return campo.cargar().then(function (l) {
        if (n !== pedido) return;
        var deben = l.filter(function (c) { return c.saldo > 0; });
        U.vaciar(zona).appendChild(UI.tarjeta(deben.length ? 'Clientes que deben' : '', h('p', { class: 'nota' }, deben.length ? 'Toque uno, o busque arriba cualquier otro cliente.' : 'Ningún cliente debe. Busque arriba el cliente que quiere ver.'),
          h('div', { class: 'cart-lista cart-columnas' }, deben.slice(0, 60).map(function (c) { return renglon({ titulo: c.nombre, sub: c.ciudad, valor: plata(c.saldo), id: c.id, etiqueta: 'Estado de cuenta de ' + c.nombre, clic: function () { campo.poner(c.id); id = c.id; ctx.ir('cartera', 'estado', { t: id }, true); cargar(); } }); }))));
      }, function (er) { if (n === pedido) conError(zona, er, inicio); });
    }
    function cargar() { espera(); verMov = TANDA; return traer(); }
    function traer() {
      var n = ++pedido;
      return UI.leer('getEstadoCuenta', { cliente_id: id }).then(function (x) {
        if (n !== pedido) return;
        apagar([zona], false);
        e = x; if (!tocado && !(per && per.nodo.contains(document.activeElement))) per = null; // el periodo que escogió, o el que está escribiendo, se respeta, también al cambiar de cliente
        if (!campo.valor()) { campo.items([{ id: e.cliente.id, nombre: e.cliente.nombre, ciudad: e.cliente.ciudad }], null, true); campo.poner(e.cliente.id); }
        pintar();
      }, function (er) { if (n !== pedido) return; apagar([zona], false); conError(zona, er, cargar); });
    }
    /** Quedó anotado un cobro, o se envió algo: debe lo mismo, y se puede seguir. */
    function anotado() { if (id) traer(); }
    /** Sin cliente elegido (lo quitó mientras se guardaba algo) lo que se pone al día es la lista de los que deben. */
    function refrescar() {
      var buscador = id ? campo.cargar().then(null, function () { /* el campo ofrece pedirla otra vez */ }) : null; // también dice lo que debe cada uno
      apagar([zona], true);
      return Promise.all([id ? traer() : inicio(), buscador]);
    }
    ctx.releer = refrescar;
    function abonar(factura) { nuevo(ctx, { cliente_id: id, venta_id: factura, deuda: { nombre: e.cliente.nombre, telefono: e.cliente.telefono_whatsapp || '', facturas: e.facturas, a_favor: e.a_favor }, alGuardar: refrescar, alCambiar: refrescar, alEnviar: anotado }); }

    function pintar() {
      var c = e.cliente, debe = e.saldo > 0, con = e.consignaciones;
      // Movimientos: por defecto desde la factura más vieja que debe (mínimo los últimos 90 días), para que el saldo se entienda completo
      var viejas = e.facturas.map(function (f) { return f.fecha; }).filter(Boolean).sort(), desde = UI.masDias(U.hoyISO(), -90);
      if (!per) per = UI.periodo({ tipo: 'periodo', desde: viejas[0] && viejas[0] < desde ? viejas[0] : desde, hasta: U.hoyISO(), alCambiar: function () { tocado = true; verMov = TANDA; pintarMovs(); } });
      var movs = zona.contains(per.nodo) ? per.nodo.closest('.cart-movs') : null; // si es el mismo periodo no se saca de la página: puede estar a mitad de una fecha
      Array.prototype.slice.call(zona.children).forEach(function (n) { if (n !== movs) n.remove(); });
      function pon(n) { zona.insertBefore(n, movs); }
      pon(h('section', { class: 'card cart-cliente' },
        h('div', { class: 'pila', style: 'gap:4px' }, h('h2', { style: 'margin:0' }, c.nombre, ' ', e.semaforo ? semDias(e) : U.sem('verde', '● No debe')), h('p', { class: 'nota' }, [UI.telTxt(c.telefono_whatsapp), c.ciudad, c.documento].filter(Boolean).join(' · ')), Cobros.lineas(e.cobro)),
        h('div', { class: 'acciones cart-btns' },
          boton('Abonar', 'btn-pri', function () { abonar(''); }, 'abonar'),
          boton('Enviar estado de cuenta', '', function () { var r = per.valor(); Docs.abrir(ctx, { tipo: 'estado', id: id, filtros: { desde: r.desde, hasta: r.hasta }, alCambiar: anotado }); }, 'enviar'),
          ctx.admin && e.a_favor > 0 ? boton('Devolverle la plata', '', function () { devolver(ctx, { cliente_id: id, cliente: c.nombre, a_favor: e.a_favor, alGuardar: function (texto) { ctx.avisar('ok', texto); refrescar(); } }); }, 'devolver') : null,
          debe && e.a_favor > 0 ? boton('Usar el saldo a favor', '', function () { usarAFavor(ctx, { id: id, nombre: c.nombre, facturas: e.facturas, a_favor: e.a_favor }, function () { ctx.avisar('ok', 'Se usó el saldo a favor de ' + c.nombre + '.'); refrescar(); }); }, 'usar-favor') : null,
          debe ? boton('Cobrar por WhatsApp', '', function () { cobrar(ctx, { id: id, nombre: c.nombre, telefono: c.telefono_whatsapp, a_favor: e.a_favor, facturas: e.facturas }, anotado); }, 'cobrar') : null,
          debe ? boton('Anotar', '', function () { Cobros.anotar(ctx, { id: id, nombre: c.nombre }, anotado); }, 'anotar') : null)));
      pon(h('div', { class: 'kpis cart-kpis' },
        P.kpi('Debe', plata(e.saldo), debe ? plural(e.facturas.length, 'factura', 'facturas') : 'Está al día'),
        P.kpi('Vencido', plata(e.vencido_cop), e.vencidas ? plural(e.vencidas, 'factura vencida', 'facturas vencidas') : 'Nada vencido'),
        e.a_favor > 0 ? P.kpi('A favor', plata(e.a_favor), 'Todavía sin aplicar') : null,
        e.a_favor > 0 && debe ? P.kpi('Total a pagar', plata(e.total_a_pagar), 'Lo que debe menos lo que tiene a favor') : null,
        con.length ? P.kpi('En consignación', plata(suma(con, 'precio_pactado')), plural(con.length, 'equipo', 'equipos') + ' · no suma en lo que debe') : null));
      pon(h('section', { class: 'card tabla cart-tabla cart-facturas' }, P.titulo('Facturas que debe', 'estado_cuenta_' + UI.norm(c.nombre).replace(/[^a-z0-9]+/g, '_'), hojas), P.tabla([
        { t: 'Factura', v: function (f) { return h('span', { class: 'cart-dos' }, h('b', null, facturaTxt(f)), f.productos || f.observacion ? h('small', null, f.productos || f.observacion) : null); }, prin: true, cls: 'cart-f1' },
        { t: 'Fecha', v: function (f) { return U.fecha(f.fecha); }, cls: 'cart-f2 cart-c1' },
        { t: 'Vence', v: function (f) { return f.vencida ? h('span', { class: 'negativo' }, f.vence ? ['Venció el ', junta(f.vence)] : 'Vencida') : f.vence ? h('span', null, h('span', { class: 'cart-solo-cel' }, 'Vence el\u00a0'), junta(f.vence)) : 'Sin vencimiento'; }, cls: 'cart-f2 cart-c2' },
        { t: 'Valor', v: function (f) { return plata(f.total_cop); }, n: true, cls: 'cart-f3 cart-rot' },
        { t: 'Abonado', v: function (f) { return plata(f.abonado); }, n: true, cls: 'cart-f4 cart-rot' },
        { t: 'Debe', v: function (f) { return h('b', { class: 'cart-saldo' }, plata(f.saldo)); }, n: true, cls: 'cart-f1 cart-der' },
        { t: 'Estado', v: semDias, cls: 'cart-f2 cart-der' },
        { t: '', v: function (f) { return botones([{ texto: 'Abonar a esta', id: 'abonar-factura', aria: 'Abonar a la factura ' + f.numero, clic: function () { abonar(f.id); } }]); }, cls: 'cart-f34 cart-der' }
      ], e.facturas, {
        clic: function (f) { Facturas.abrir(ctx, f.id, { alCambiar: refrescar }); }, vacio: c.nombre + ' no debe ninguna factura.',
        pie: e.facturas.length > 1 ? ['Total', '', '', plata(suma(e.facturas, 'total_cop')), plata(suma(e.facturas, 'abonado')), plata(e.saldo), '', ''] : null
      })));
      if (con.length) pon(h('section', { class: 'card tabla cart-tabla cart-consig' }, h('h2', null, 'Equipos en consignación'), h('p', { class: 'nota' }, 'Los tiene el cliente y todavía no se le han facturado: no suman en lo que debe.'), P.tabla([
        { t: 'Equipo', v: function (x) { return h('span', { class: 'cart-dos' }, h('b', null, x.producto), h('small', null, x.imei)); }, prin: true, cls: 'cart-f1' },
        { t: 'Entregado', v: function (x) { return h('span', null, h('span', { class: 'cart-solo-cel' }, 'Entregado el\u00a0'), junta(x.fecha_entrega), (x.dias > 0 ? ' · hace ' + plural(x.dias, 'día', 'días') : '')); }, cls: 'cart-f2' },
        { t: 'Precio pactado', v: function (x) { return h('span', { class: 'cart-dos' }, h('b', null, plata(x.precio_pactado)), x.abonado > 0 ? h('small', { class: 'positivo' }, 'abonó ' + plata(x.abonado)) : null); }, n: true, cls: 'cart-f1 cart-der' }
      ], con, { pie: con.length > 1 ? ['Total', '', plata(suma(con, 'precio_pactado'))] : null })));
      var cobros = Cobros.historial(ctx, { id: id, nombre: c.nombre }, e.cobros, anotado);
      if (cobros) pon(cobros);
      if (!movs) pon(h('section', { class: 'card tabla cart-tabla cart-movs' }, h('h2', null, 'Movimientos'), h('div', { class: 'cart-periodo' }, per.nodo), zMovs = h('div')));
      pintarMovs();
    }

    /** Movimientos del periodo con el saldo corrido que ya trae el servidor. */
    function delPeriodo() {
      var r = per.valor(), anterior = 0, l = [], sinFecha = [];
      e.movimientos.forEach(function (m) {
        if (!m.fecha) sinFecha.push(m);
        if (m.fecha > r.hasta) return;
        if (m.fecha < r.desde) { anterior = m.saldo; return; } // los que no tienen fecha entran en el saldo anterior
        l.push(m);
      });
      return { anterior: anterior, lista: l, final: l.length ? l[l.length - 1].saldo : anterior, sinFecha: sinFecha };
    }
    function movTxt(m) { return m.tipo === 'factura' ? facturaTxt(m) : m.tipo === 'devolucion' ? 'Devolución' : 'Abono'; }
    /** Lo que pagó de una factura antes de esta app dice de cuál era. */
    function detalleMov(m) { return m.detalle + (m.tipo === 'abono' && m.venta_id && m.numero ? ' · factura ' + m.numero : ''); }
    function saldoTxt(n) { return n < 0 ? h('span', { class: 'positivo' }, plata(-n) + ' a favor') : plata(n); }
    function pintarMovs() {
      var x = delPeriodo(), l = x.lista.slice().reverse();
      U.vaciar(zMovs);
      zMovs.appendChild(h('div', { class: 'cart-saldos' }, h('span', null, 'Saldo anterior ', h('b', null, saldoTxt(x.anterior))), h('span', null, 'Saldo al ' + U.fecha(per.valor().hasta) + ' ', h('b', null, saldoTxt(x.final)))));
      if (x.sinFecha.length) zMovs.appendChild(h('p', { class: 'nota cart-pie' }, 'El saldo anterior incluye lo que no tiene fecha: ' + x.sinFecha.map(function (m) { return m.tipo === 'factura' ? facturaTxt(m).toLowerCase() : 'un abono de ' + plata(m.abono); }).join(', ') + '.'));
      zMovs.appendChild(P.tabla([
        { t: 'Fecha', v: function (m) { return U.fecha(m.fecha); }, cls: 'cart-f2' },
        { t: 'Movimiento', v: function (m) { return h('span', { class: 'cart-dos' }, h('b', null, movTxt(m)), m.detalle ? h('small', null, detalleMov(m)) : null); }, prin: true, cls: 'cart-f1' },
        { t: 'Valor', v: function (m) {
          if (m.tipo === 'devolucion') return h('span', { class: 'cart-dos' }, h('b', null, '− ' + plata(-m.abono)), h('small', null, 'de lo que tenía a favor'));
          return m.tipo === 'factura' ? '+ ' + plata(m.cargo) : h('span', { class: 'positivo' }, '− ' + plata(m.abono));
        }, n: true, cls: 'cart-f1 cart-der' },
        { t: 'Saldo', v: function (m) { return saldoTxt(m.saldo); }, n: true, cls: 'cart-f2 cart-der cart-rot' }
      ], l.slice(0, verMov), {
        vacio: 'No hay movimientos en estas fechas.',
        // lo pagado de antes que no se cargó como abono no tiene ref_id: abre su factura
        clic: function (m) { if (m.tipo === 'devolucion') verDevolucion(ctx, m.ref_id, { alCambiar: refrescar }); else if (m.tipo === 'abono' && m.ref_id) abrir(ctx, m.ref_id, { alCambiar: refrescar, alEnviar: anotado }); else Facturas.abrir(ctx, m.ref_id || m.venta_id, { alCambiar: refrescar }); }
      }));
      if (l.length > verMov) zMovs.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + (l.length - verMov) + ')', '', function () { verMov += TANDA; pintarMovs(); })));
      if (l.length) zMovs.appendChild(h('p', { class: 'nota cart-pie' }, 'El más reciente está arriba. Toque uno para ver el detalle.'));
    }
    function hojas() {
      var x = delPeriodo(), r = per.valor();
      return [
        { nombre: 'Facturas que debe', encabezados: ['Factura', 'Fecha', 'Vence', 'Vencida', 'Días', 'Valor', 'Abonado', 'Debe', 'Observación'], filas: e.facturas.map(function (f) { return [String(f.numero || ''), f.fecha || 'Sin fecha', f.vence || '', f.vencida ? 'Sí' : 'No', P.nv(f.dias), P.nv(f.total_cop), P.nv(f.abonado), P.nv(f.saldo), f.observacion || '']; }) },
        { nombre: 'Movimientos', encabezados: ['Fecha', 'Movimiento', 'Detalle', 'Compró', 'Abonó', 'Saldo'], filas: [['', 'Saldo anterior al ' + r.desde, '', '', '', x.anterior]].concat(x.lista.map(function (m) { return [m.fecha || 'Sin fecha', movTxt(m), detalleMov(m), P.nv(m.cargo || ''), P.nv(m.abono || ''), m.saldo]; })) },
        { nombre: 'En consignación', encabezados: ['Equipo', 'IMEI', 'Entregado', 'Días', 'Precio pactado', 'Abonado'], filas: e.consignaciones.map(function (c) { return [c.producto, String(c.imei || ''), c.fecha_entrega || '', P.nv(c.dias), P.nv(c.precio_pactado), P.nv(c.abonado)]; }) }
      ];
    }

    if (!id) return inicio().then(function () { adelantar(true); });
    return cargar().then(function () { adelantar(true).then(campo.cargar).then(null, function () { /* sin la lista solo falta poder cambiar de cliente aquí mismo */ }); });
  };
})();
