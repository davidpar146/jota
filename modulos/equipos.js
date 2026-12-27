/* JOTA · ficha del equipo, servicio técnico y productos.
 * Equipos.ficha(ctx, {id o imei}, {alCambiar(detalle)}) es la ventana que se abre al tocar un equipo en cualquier pantalla. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, POR_TANDA = 50;
  var ARREGLOS = ['Cambio de batería', 'Cambio de pantalla', 'Cambio de carcasa', 'Revisión'];
  var MOTIVOS_BAJA = ['Robo', 'Pérdida', 'Daño sin arreglo', 'Se usó para repuestos'], MOTIVOS_ERROR = ['IMEI equivocado', 'Registrado dos veces', 'No llegó'];

  // ---------- piezas comunes ----------
  function son(n, uno, varios) { return U.entero(n) + ' ' + (n === 1 ? uno : varios); }
  function equiposTxt(n) { return son(n, 'equipo', 'equipos'); }
  function diasTxt(n) { return n === 0 ? 'hoy' : son(n, 'día', 'días'); }
  /** Hace cuánto está en servicio. De los de la carga inicial solo se sabe desde cuándo se anotó el primer arreglo: "8 días o más". */
  function servicioTxt(dias, antes) { return dias === null ? 'Desde la carga inicial' : dias === 0 ? (antes ? 'Desde antes de hoy' : 'Desde hoy') : diasTxt(dias) + (antes ? ' o más' : ''); }
  function boton(texto, clic, clase, id) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-accion': id || null, onClick: clic }, texto); }
  /** Una lista que no llegó: por qué, y el botón para pedirla otra vez. */
  function noLlego(zona, e, otraVez) {
    U.vaciar(zona).appendChild(h('div', { class: 'card pila' }, U.aviso('error', e.message), h('div', null, boton('Intentar de nuevo', function () { U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…')); otraVez(); }))));
  }
  /** Pesos dentro de una frase: el signo no se separa del número al partir el renglón. */
  function plata(n) { return U.cop(n).replace(/ /g, '\u00a0'); }
  /** Botones de una fila. Enter sobre uno de ellos no debe abrir también la ficha del equipo. */
  function acciones(lista) { var n = UI.acciones(lista); n.addEventListener('keydown', function (e) { e.stopPropagation(); }); return n; }
  /** Partes separadas por puntos; el renglón solo se parte entre una y otra. */
  function renglon(lista) { var s = h('small'); lista.filter(Boolean).forEach(function (t, i) { if (i) s.appendChild(document.createTextNode(' · ')); s.appendChild(h('span', { class: 'eqp-fijo' }, t)); }); return s; }
  function parrafo(texto) { return h('p', { class: 'eqp-texto' }, texto); }
  /** Dos renglones en una celda: el dato y, debajo, su detalle. */
  function dos(a, b) { return h('span', { class: 'eqp-dos' }, h('span', null, a), b ? h('small', null, b) : null); }
  function verMas(faltan, clic) { return h('div', { class: 'mas' }, boton('Ver más (' + U.entero(faltan) + ')', clic)); }
  function mostrar(nodo, si) { nodo.classList.toggle('oculto', !si); }
  /** UI.segmento con la etiqueta arriba y los botones a todo el ancho. */
  function eleccion(etiqueta, opciones, o) { var s = UI.segmento(etiqueta, opciones, Object.assign({ conEtiqueta: true }, o)); s.nodo.classList.add('eqp-eleccion'); return s; }

  var MOV = { reparacion: 'Enviado a servicio técnico', listo: 'Volvió de servicio técnico', baja: 'Dado de baja', reingreso: 'Volvió al inventario', anulado: 'Eliminado: se registró por error' };
  function movTxt(t) { return MOV[t] || U.movTxt(t); }
  var COLOR_ESTADO = { disponible: 'verde', reparacion: 'amarillo', consignado: 'info', baja: 'rojo' };
  function estadoChip(e) { return U.sem(COLOR_ESTADO[e] || 'gris', U.estadoTxt(e)); }
  /** Color que no se ve en el nombre: en lo de la carga inicial está en cada equipo y no en el producto. */
  function colorAparte(e) { return e.color && UI.norm(e.producto).indexOf(UI.norm(e.color)) < 0 ? P.colorNorm(e.color) : ''; }
  /** Producto, con el color si no lo dice, y debajo el IMEI. */
  function equipoTxt(e) { var c = colorAparte(e); return dos((e.producto || 'Equipo') + (c ? ' · ' + c : ''), e.imei); }
  var PAGO = { falta_valor: ['amarillo', 'Falta el valor'], no_costo: ['gris', 'No costó'], pagado: ['verde', 'Pagado'], por_pagar: ['amarillo', 'Por pagar'], parcial: ['amarillo', 'Falta pagar'], sin_caja: ['gris', 'No movió la caja'] };
  function pagoTxt(r) { return PAGO[r.pago] ? PAGO[r.pago][1] + (r.pago === 'parcial' ? ' ' + U.cop(r.pendiente_cop) : '') : ''; }
  function pagoChip(r) { return PAGO[r.pago] ? U.sem(PAGO[r.pago][0], pagoTxt(r)) : null; }

  /** ¿Están todas las palabras? Los números cortos solo cuentan en el nombre ("17"); de 4 cifras en adelante, también en el IMEI. */
  function coincide(texto, donde, numeros) {
    var t = UI.norm(donde.filter(Boolean).join(' ')), n = (numeros || []).filter(Boolean).join(' ').toLowerCase();
    return UI.norm(texto).split(' ').filter(Boolean).every(function (p) { return t.indexOf(p) >= 0 || ((!/^\d+$/.test(p) || p.length >= 4) && n.indexOf(p) >= 0); });
  }

  /** Filtros en botones: [{id, texto, n}]. Los que no tienen nada no salen, salvo el primero y el elegido. */
  function filtros(etiqueta, lista, actual, alElegir) {
    return h('div', { class: 'chips', role: 'group', 'aria-label': etiqueta }, lista.filter(function (x, i) { return !i || x.n || x.id === actual; }).map(function (x) {
      return h('button', { type: 'button', class: 'chip', 'data-filtro': x.id || 'todos', 'aria-pressed': x.id === actual ? 'true' : 'false', onClick: function () { alElegir(x.id); } }, x.texto, h('span', { class: 'num' }, U.entero(x.n)));
    }));
  }

  /** Campo de texto con respuestas de un toque. o.una: cada toque reemplaza lo escrito; si no, se van sumando ("Cambio de batería, revisión"). */
  function campoRapido(etiqueta, rapidas, o) {
    var c = UI.campoTexto(etiqueta, Object.assign({ alCambiar: pintar }, o)), botones = [];
    function partes() { return c.valor().split(/\s*,\s*/).filter(Boolean); }
    function tiene(t) { return partes().some(function (x) { return UI.norm(x) === UI.norm(t); }); }
    function pintar() { botones.forEach(function (b, i) { b.setAttribute('aria-pressed', tiene(rapidas[i]) ? 'true' : 'false'); }); }
    function tocar(t) {
      var estaba = tiene(t), l = o.una ? [] : partes().filter(function (x) { return UI.norm(x) !== UI.norm(t); });
      if (!estaba) l.push(l.length ? t.charAt(0).toLowerCase() + t.slice(1) : t);
      var s = l.join(', ');
      c.poner(s.charAt(0).toUpperCase() + s.slice(1));
      pintar();
    }
    botones = rapidas.map(function (t) { return h('button', { type: 'button', class: 'chip', onClick: function () { tocar(t); } }, t); });
    pintar();
    return { nodo: h('div', { class: 'pila eqp-rapido' }, c.nodo, h('div', { class: 'chips', role: 'group', 'aria-label': 'Respuestas rápidas' }, botones)), input: c.input, valor: c.valor };
  }

  function bodegasPropias() { return P.bodegas().then(function (l) { return l.filter(function (b) { return !P.esConsig(b); }); }); }
  /** Bodegas propias. Si la actual no es una de ellas (o no se sabe), hay que elegir. */
  function campoBodega(etiqueta, actual) {
    var c = UI.campoLista(etiqueta, []);
    UI.llenar(c, 'bodegas', bodegasPropias, function (l) {
      var esta = l.some(function (b) { return b.id === actual; });
      c.opciones((esta ? [] : [{ id: '', texto: 'Elija…' }]).concat(l.map(function (b) { return { id: b.id, texto: b.nombre }; })), esta ? actual : '');
    });
    c.elegida = function () { UI.falta(!c.valor(), 'Elija en qué bodega queda.'); return c.valor(); };
    return c;
  }

  /** Las ventanas del módulo son las de siempre, con todos sus botones de al menos 40 px. */
  function comoda(m) { m.dlg.classList.add('eqp-dlg'); return m; }
  function formulario(o) { return comoda(UI.formulario(o)); }
  /** Como UI.formulario, pero la acción se decide al guardar: datos() devuelve [acción, datos]. */
  function formularioVariable(o) {
    var m = comoda(U.modal(o.titulo)), msg = h('div', { class: 'mensajes' }), op = { msg: msg };
    op.datos = function () { var r = o.datos(); op.accion = r[0]; return r[1]; };
    op.alGuardar = function (d) { m.cerrar(true); o.alGuardar(d); };
    o.cuerpo.forEach(function (n) { if (n) m.cuerpo.appendChild(n); });
    m.cuerpo.appendChild(msg);
    m.pie.appendChild(boton('Cancelar', function () { m.cerrar(); }));
    m.pie.appendChild(UI.botonGuardar(o.texto, op));
    return m;
  }

  // ---------- arreglos ----------
  /**
   * Cuánto costó un arreglo y cómo se pagó (solo administrador). Vacío = falta el valor; cero = no costó.
   * No viene elegido si ya se pagó: es plata que sale de una cuenta y debe decirlo quien guarda.
   * fecha: campo de la fecha del arreglo; si `sigue`, el día del pago es el mismo mientras no lo cambien.
   */
  function campoPagoArreglo(a, fecha, sigue) {
    var antes = { pagado: a.cuenta_id ? 'cuenta' : 'por_pagar', por_pagar: 'por_pagar', parcial: 'por_pagar', sin_caja: 'ninguno' }[a.pago] || '';
    var valor = UI.campoDinero('Cuánto costó el arreglo', { valor: a.valor_cop, alCambiar: pintar });
    var seg = eleccion('¿Ya se pagó?', [{ id: 'cuenta', texto: 'Ya se pagó' }, { id: 'por_pagar', texto: 'Por pagar' }, { id: 'ninguno', texto: 'No mover la caja' }], { valor: antes, alCambiar: pintar });
    var nota = h('span', { class: 'campo-nota' }), hueco = h('div', { class: 'campos' }), medio = null, tasa = null, cuando = null, tocada = false;
    seg.nodo.appendChild(nota);
    function conCuenta() { // las cuentas se piden al servidor solo si de verdad se va a pagar
      if (medio) return;
      medio = UI.campoMedio({ etiqueta: 'De qué cuenta salió', valor: a.cuenta_id, vacio: a.cuenta ? a.cuenta + ' (la que ya tenía)' : 'Elija…', alCambiar: pintar });
      cuando = UI.campoFecha('Cuándo se pagó', { valor: sigue && !a.cuenta_id ? fecha.valor() : '', vacia: !!a.cuenta_id, nota: a.cuenta_id ? 'Vacía: queda la que ya tenía.' : '', alCambiar: function () { tocada = true; } });
      tasa = UI.campoDinero('Tasa del día', { decimales: 2, alCambiar: pintar });
      [medio, cuando, tasa].forEach(function (c) { hueco.appendChild(c.nodo); });
      if (sigue && !a.cuenta_id) fecha.input.addEventListener('change', function () { if (!tocada) cuando.poner(fecha.valor()); });
      if (!a.cuenta_id) UI.tasa().then(function (t) { if (tasa.valor() === null) { Compras.proponer(tasa, t.valor); pintar(); } }, function () { /* se escribe a mano */ });
      medio.listo.then(function (l) {
        if (!a.cuenta_id) return pintar();
        if (l.some(function (m) { return m.medio_id === a.cuenta_id; })) medio.input.remove(0); else medio.poner(''); // si ya no se usa esa cuenta, sigue diciendo cuál fue
        pintar();
      }, function () { /* sin cuentas: el servidor dice qué falta */ });
    }
    function enUsdt() { var m = medio && medio.item(); return !!m && m.moneda === 'USDT'; }
    function cuenta() { return medio.valor() || a.cuenta_id || ''; }
    function mismaCuenta() { return !!a.cuenta_id && cuenta() === a.cuenta_id; }
    function pintar() {
      var v = valor.valor(), modo = seg.valor();
      if (v && modo === 'cuenta') conCuenta();
      valor.nota(v === null ? 'Si todavía no lo sabe, déjelo vacío y le queda pendiente.' : v === 0 ? 'No costó nada.' : 'Se suma al costo del equipo.');
      mostrar(seg.nodo, v); mostrar(hueco, v && modo === 'cuenta');
      nota.textContent = modo === 'por_pagar' ? 'Queda en Compras › Por pagar.' : modo === 'ninguno' ? 'Solo suma al costo. Úselo si lo pagó antes de empezar con la app.' : '';
      if (!medio) return;
      mostrar(tasa.nodo, enUsdt());
      tasa.nota(!tasa.valor() ? (mismaCuenta() ? 'Vacía: queda la que ya tenía.' : '') : 'Salen ' + UI.usdt(Math.round(v / tasa.valor() * 100) / 100));
    }
    pintar();
    return {
      nodo: h('div', { class: 'pila' }, valor.nodo, seg.nodo, hueco), input: valor.input, valor: valor.valor,
      datos: function (proveedor) {
        var v = valor.valor(), modo = seg.valor(), d = { valor_cop: v === null ? '' : v };
        if (!v) return d;
        UI.falta(!modo, 'Elija si el arreglo ya se pagó o queda por pagar.');
        UI.falta(modo === 'por_pagar' && !proveedor, 'Elija quién hizo el arreglo: es a quien se le queda debiendo.');
        d.por_pagar = modo === 'por_pagar';
        if (modo !== 'cuenta') return d;
        UI.falta(!cuenta(), 'Elija de qué cuenta salió la plata.');
        UI.falta(!cuando.valor() && !a.cuenta_id, 'Escriba cuándo se pagó.');
        UI.falta(enUsdt() && !tasa.valor() && !mismaCuenta(), 'Escriba la tasa del día.');
        d.cuenta_id = cuenta();
        if (cuando.valor()) d.fecha_pago = cuando.valor();
        if (enUsdt() && tasa.valor()) d.tasa = tasa.valor();
        return d;
      }
    };
  }

  /**
   * Registrar o corregir un arreglo, o recibir un equipo que ya quedó listo.
   * o: {equipo, arreglo (el que se corrige o se completa), listo (vuelve al inventario), foco:'valor', alGuardar(respuesta, mensaje)}
   */
  function formArreglo(ctx, o) {
    var e = o.equipo, a = o.arreglo || {}, nuevo = !a.id, enServicio = e.estado === 'reparacion';
    var que = campoRapido(o.listo && nuevo ? 'Qué se le hizo (opcional)' : 'Qué se le hizo', ARREGLOS, { valor: a.descripcion, max: 300 });
    var quien = UI.campoTercero(ctx, { tipo: 'proveedor', etiqueta: 'Quién lo hizo', valor: a.proveedor_id, nombre: a.proveedor });
    var fecha = UI.campoFecha('Fecha del arreglo', { valor: o.listo ? '' : a.fecha }); // al recibirlo, el día en que quedó listo
    var pago = ctx.admin ? campoPagoArreglo(a, fecha, nuevo || o.listo) : null;
    var bodega = enServicio ? campoBodega('En qué bodega queda', e.bodega_id) : null, queda = null;
    if (!o.listo && enServicio) queda = eleccion('¿Cómo queda el equipo?', [{ id: 'reparacion', texto: 'Sigue en servicio' }, { id: 'disponible', texto: 'Ya está listo' }], { alCambiar: pintar });
    else if (!o.listo && nuevo && e.estado === 'disponible') queda = eleccion('¿Cómo queda el equipo?', [{ id: '', texto: 'Sigue disponible' }, { id: 'reparacion', texto: 'Queda en servicio' }]);
    function estado() { return o.listo ? 'disponible' : queda ? queda.valor() : ''; }
    function pintar() { if (bodega) mostrar(bodega.nodo, estado() === 'disponible'); }
    pintar();

    var cuerpo = [parrafo(e.producto + ' · ' + e.imei)];
    if (o.listo) cuerpo.push(bodega.nodo);
    cuerpo.push(que.nodo, quien.nodo, pago ? pago.nodo : null, queda ? queda.nodo : null, o.listo || !bodega ? null : bodega.nodo, fecha.nodo);
    if (!pago) cuerpo.push(h('p', { class: 'nota' }, 'El administrador recibe un aviso para poner cuánto costó.'));
    var m = formularioVariable({
      titulo: o.listo ? 'Ya está listo' : nuevo ? 'Registrar arreglo' : a.falta_valor ? 'Completar el arreglo' : 'Corregir el arreglo',
      texto: o.listo ? 'Poner disponible' : 'Guardar', cuerpo: cuerpo,
      datos: function () {
        var texto = que.valor(), est = estado();
        // Recibirlo sin contar qué se le hizo solo cambia el estado: no se inventa un arreglo
        if (o.listo && nuevo && !texto) {
          UI.falta(quien.valor() || (pago && pago.valor() !== null), 'Escriba qué se le hizo al equipo.');
          return ['cambiarEstadoEquipos', { ids: [e.id], estado: 'disponible', bodega_id: bodega.elegida() }];
        }
        UI.falta(!texto, 'Escriba qué se le hizo. Puede tocar una de las opciones.');
        var d = { equipo_id: e.id, descripcion: texto, proveedor_id: quien.elegido(), fecha: fecha.valor() };
        if (!nuevo) d.id = a.id;
        if (est) d.estado = est;
        if (est === 'disponible' && bodega) d.bodega_id = bodega.elegida();
        return ['guardarReparacion', pago ? Object.assign(d, pago.datos(quien.valor())) : d];
      },
      alGuardar: function (d) {
        var fin = estado() === 'disponible' && enServicio ? 'Listo: el equipo quedó disponible' + (d.equipo ? ' en ' + d.equipo.bodega : '') + '.' : 'Listo: el arreglo quedó guardado.';
        o.alGuardar(d, fin + (pago && que.valor() && pago.valor() === null ? ' Falta ponerle el valor.' : ''));
      }
    });
    if (o.foco === 'valor' && pago) pago.input.focus();
    return m;
  }

  function anularArreglo(ctx, r, alGuardar) {
    var efecto = !r.valor_cop ? '' : r.pago === 'pagado' && r.cuenta ? ' Los ' + plata(r.valor_cop) + ' vuelven a ' + r.cuenta + ' y se restan del costo del equipo.' : ' Los ' + plata(r.valor_cop) + ' se restan del costo del equipo' + (r.pago === 'por_pagar' ? ' y ya no quedan por pagar' : '') + '.';
    comoda(UI.pedirMotivo({
      titulo: 'Anular el arreglo', texto: '"' + r.descripcion + '" del ' + U.fecha(r.fecha) + '.' + efecto, accion: 'anularReparacion', boton: 'Anular el arreglo', lo_ve: ctx.admin,
      datos: function (motivo) { return { id: r.id, motivo: motivo }; }, alGuardar: function (d) { alGuardar(d, 'Listo: el arreglo quedó anulado.'); }
    }));
  }

  /** Enviar equipos a servicio técnico. o: {equipo (si ya se sabe cuál), alGuardar(respuesta, mensaje)} */
  function formEnviar(ctx, o) {
    var elegidos = o.equipo ? [o.equipo] : [], cuerpo = [], lista = h('div', { class: 'pila eqp-elegidos' }), sel = null;
    var que = campoRapido('Qué se le va a hacer', ARREGLOS, { max: 200 });
    var quien = UI.campoTercero(ctx, { tipo: 'proveedor', etiqueta: 'Quién lo tiene (opcional)' }), fecha = UI.campoFecha('Desde cuándo');
    function quitar(e) { elegidos = elegidos.filter(function (x) { return x.id !== e.id; }); pintar(); }
    function pintar() {
      U.vaciar(lista);
      if (!elegidos.length) return;
      lista.appendChild(h('b', null, 'Van a servicio: ' + equiposTxt(elegidos.length)));
      elegidos.forEach(function (e) { lista.appendChild(h('div', { class: 'eqp-elegido' }, dos(e.producto, e.imei), boton('Quitar', function () { quitar(e); sel.refrescar(); }, 'btn-peq'))); });
    }
    if (o.equipo) cuerpo.push(parrafo(o.equipo.producto + ' · ' + o.equipo.imei));
    else {
      var zona = h('div', null, h('div', { class: 'vacio' }, 'Cargando el inventario…'));
      cuerpo.push(zona, lista);
      UI.equipos().then(function (l) {
        sel = UI.selectorEquipos({ equipos: l, porTanda: 6, filtro: function (e) { return e.estado === 'disponible'; }, elegido: function (e) { return elegidos.some(function (x) { return x.id === e.id; }); }, alAgregar: function (e) { elegidos.push(e); pintar(); }, alQuitar: quitar });
        U.vaciar(zona).appendChild(sel.nodo);
      }, function (er) { U.vaciar(zona).appendChild(U.aviso('error', er.message)); });
    }
    formulario({
      titulo: 'Enviar a servicio técnico', texto: 'Enviar a servicio', accion: 'cambiarEstadoEquipos', cuerpo: cuerpo.concat([que.nodo, quien.nodo, fecha.nodo]),
      datos: function () {
        UI.falta(!elegidos.length, 'Elija al menos un equipo de la lista.');
        UI.falta(!que.valor(), 'Escriba qué se le va a hacer. Puede tocar una de las opciones.');
        return { ids: elegidos.map(function (e) { return e.id; }), estado: 'reparacion', motivo: que.valor(), proveedor_id: quien.elegido(), fecha: fecha.valor() };
      },
      alGuardar: function (d) { o.alGuardar(d, 'Listo: ' + (d.cambiados === 1 ? 'el equipo quedó' : equiposTxt(d.cambiados) + ' quedaron') + ' en servicio técnico.'); }
    });
  }

  /** Dar de baja uno o varios (solo administrador). El costo queda como pérdida, sin salida de caja. */
  function formBaja(ctx, equipos, alGuardar) {
    var n = equipos.length, costo = equipos.reduce(function (s, e) { return s + U.num(e.costo_total); }, 0), sin = equipos.filter(function (e) { return !U.num(e.costo_total); }).length;
    var perdida = campoRapido('Por qué se da de baja', MOTIVOS_BAJA, { una: true, max: 200 }), error = campoRapido('Qué pasó', MOTIVOS_ERROR, { una: true, max: 200 }), fecha = UI.campoFecha('Cuándo pasó'), caja = h('div', { class: 'pila' });
    function esError() { return que.valor() === 'anulado'; }
    function pintar() {
      U.vaciar(caja);
      (esError() ? [parrafo('Úselo cuando ' + (n === 1 ? 'ese equipo no debía' : 'esos equipos no debían') + ' estar en el inventario. No cuenta como pérdida' + (n === 1 && !equipos[0].pedido_linea_id ? '' : '; si ' + (n === 1 ? 'es' : 'son') + ' de un pedido, ' + (n === 1 ? 'vuelve' : 'vuelven') + ' a faltar por llegar') + ', y el IMEI se puede registrar otra vez.'), error.nodo] : [
        costo ? parrafo((n === 1 ? 'Su costo' : 'El costo de todos') + ', ' + plata(costo) + ', queda como gasto en "Pérdidas y siniestros". No sale plata de ninguna cuenta.') : null,
        sin ? parrafo((n === 1 ? 'No tiene costo cargado' : son(sin, 'no tiene', 'no tienen') + ' costo cargado') + ': esa pérdida se suma cuando lo cargue.') : null,
        perdida.nodo, fecha.nodo, h('p', { class: 'nota' }, 'Si después aparece, se puede volver a poner disponible desde su ficha.')]).forEach(function (x) { if (x) caja.appendChild(x); });
      if (form) form.guardar.decir(esError() ? 'Eliminar' : 'Dar de baja');
    }
    var que = eleccion('Qué pasó', [{ id: 'baja', texto: 'Se perdió o se dañó' }, { id: 'anulado', texto: 'Se registró por error' }], { alCambiar: pintar }), form = null;
    form = UI.formulario({
      titulo: n === 1 ? 'Sacar el equipo del inventario' : 'Sacar ' + equiposTxt(n) + ' del inventario', texto: 'Dar de baja', clase: 'btn-peligro', accion: 'cambiarEstadoEquipos',
      cuerpo: [n === 1 ? parrafo(equipos[0].producto + ' · ' + equipos[0].imei) : null, que.nodo, caja],
      datos: function () {
        var mot = esError() ? error : perdida;
        UI.falta(!mot.valor(), esError() ? 'Escriba qué pasó.' : 'Escriba por qué se da de baja.');
        return { ids: equipos.map(function (e) { return e.id; }), estado: que.valor(), motivo: mot.valor(), fecha: esError() ? undefined : fecha.valor() };
      },
      alGuardar: function (d) {
        alGuardar(d, 'Listo: ' + (esError() ? (d.cambiados === 1 ? 'el equipo se eliminó' : 'se eliminaron ' + equiposTxt(d.cambiados)) + ' del inventario.' :
          (d.cambiados === 1 ? 'el equipo quedó dado de baja' : equiposTxt(d.cambiados) + ' quedaron dados de baja') + '.' + (d.sin_costo ? ' Falta cargar ' + (d.sin_costo === 1 ? 'un costo' : U.entero(d.sin_costo) + ' costos') + ' para sumar la pérdida.' : '')));
      }
    });
    pintar();
  }

  /** Revertir una baja: vuelve al inventario y se anula el gasto. */
  function formReingreso(ctx, e, alGuardar) {
    var bodega = campoBodega('En qué bodega queda', e.bodega_id), nota = UI.campoTexto('Qué pasó (opcional)', { max: 200, ejemplo: 'Apareció, lo devolvieron…' });
    formulario({
      titulo: 'Volver a ponerlo disponible', texto: 'Poner disponible', accion: 'cambiarEstadoEquipos',
      cuerpo: [parrafo(e.producto + ' · ' + e.imei + ' vuelve al inventario y se anula el gasto de su pérdida.'), bodega.nodo, nota.nodo],
      datos: function () { return { ids: [e.id], estado: 'disponible', bodega_id: bodega.elegida(), motivo: nota.valor() }; },
      alGuardar: function (d) { alGuardar(d, 'Listo: el equipo volvió al inventario.'); }
    });
  }

  // ---------- corregir datos y costo ----------
  function formEditar(ctx, det, alGuardar) {
    var e = det.equipo, admin = ctx.admin, c = {}, cuerpo = [], prod = null, prov = null, imei = null, fecha = null;
    var numero = function (etiqueta, k) { c[k] = UI.campoTexto(etiqueta, { valor: e[k] || '', max: 40 }); return c[k].nodo; };
    var proc = UI.campoLista('Procedencia', Object.keys(U.PROC).map(function (k) { return { id: k, texto: U.PROC[k] }; }), { valor: e.procedencia, vacio: U.PROC[e.procedencia] ? null : 'Elija…', alCambiar: pintar });
    var bat = UI.campoDinero('Batería', { prefijo: '', sufijo: '%', valor: e.bateria_pct }), nota = UI.campoTexto(admin ? 'Nota (también la ve el asistente)' : 'Nota', { largo: true, max: 500, valor: e.nota });
    var color = e.color_propio ? UI.campoTexto('Color', { valor: e.color, max: 40 }) : null; // si su producto ya dice el color, se cambia allá
    function pintar() { mostrar(bat.nodo, proc.valor() !== 'nuevo' || e.bateria_pct !== null); }
    pintar();
    if (admin) {
      prod = UI.combo('Producto', {
        items: [{ id: e.producto_id, producto: e.producto, categoria: e.categoria }], valor: e.producto_id, texto: function (x) { return x.producto; }, detalle: function (x) { return x.categoria; },
        crear: function (t) { return formProducto(ctx, null, { modelo: t }); }, crearTexto: function (t) { return t ? 'Crear producto "' + t.toUpperCase() + '"' : 'Crear producto nuevo'; }
      });
      var traerProductos = function () { // queda elegido el que ya tiene; hasta que llegue la lista no se ofrece crear otro: de prisa quedaría repetido
        prod.items(null);
        UI.leer('listarProductos', {}).then(function (l) { prod.items(l); }, function () { prod.items(null, traerProductos); });
      };
      traerProductos();
      imei = P.campoImei('IMEI o número principal', e.imei, function () { /* solo se escribe: guarda el botón */ });
      cuerpo.push(prod.nodo, imei.nodo);
    }
    cuerpo.push(h('div', { class: 'campos' }, color ? color.nodo : null, numero('Serial', 'serie'), numero('IMEI 2', 'imei2'), numero('EID', 'eid'), numero('UPC', 'upc'), proc.nodo, bat.nodo));
    if (admin) {
      fecha = UI.campoFecha('Fecha de ingreso', { valor: e.fecha_ingreso, vacia: true });
      if (!det.pedido) prov = UI.campoTercero(ctx, { tipo: 'proveedor', etiqueta: 'Proveedor', valor: e.proveedor_id, nombre: e.proveedor });
      cuerpo.push(h('div', { class: 'campos' }, fecha.nodo, prov ? prov.nodo : null));
    }
    cuerpo.push(nota.nodo);
    formulario({
      titulo: 'Corregir los datos', texto: 'Guardar cambios', accion: 'editarEquipo', cuerpo: cuerpo,
      datos: function () {
        // Solo se manda lo que cambió: así nadie pisa lo que otra persona corrigió mientras tanto
        var d = { id: e.id }, n = 0, poner = function (k, v, antes) { if (String(v === null ? '' : v) !== String(antes === null || antes === undefined ? '' : antes)) { d[k] = v === null ? '' : v; n++; } };
        Object.keys(c).forEach(function (k) { poner(k, U.limpiarCodigo(c[k].valor()), U.limpiarCodigo(e[k])); });
        if (color) poner('color', color.valor().toUpperCase(), String(e.color || '').toUpperCase());
        poner('procedencia', proc.valor(), e.procedencia); poner('bateria_pct', bat.valor(), e.bateria_pct); poner('nota', nota.valor(), String(e.nota || '').trim());
        if (admin) {
          UI.falta(!prod.valor(), 'Elija el producto.');
          poner('producto_id', prod.valor(), e.producto_id); poner('imei', U.limpiarCodigo(imei.input.value), e.imei);
          if (fecha.valor()) poner('fecha_ingreso', fecha.valor(), e.fecha_ingreso);
          if (prov) poner('proveedor_id', prov.elegido(), e.proveedor_id);
        }
        UI.falta(!n, 'No ha cambiado ningún dato.');
        return d;
      },
      alGuardar: function (d) { alGuardar(d, 'Listo: los datos quedaron corregidos.'); }
    });
  }

  /** Costo de un equipo que no viene de un pedido. */
  function formCosto(ctx, det, alGuardar) {
    var e = det.equipo, k = det.costos, usdt = !!k.costo_usdt, tocado = usdt && !k.costo_cop, // en USDT y sin pesos: con la tasa que sale escrita ya se puede guardar
      pedida = false; // la tasa del día se pide una sola vez
    var tasaIni = usdt && k.costo_cop ? Math.round(k.costo_cop / k.costo_usdt * 100) / 100 : null;
    var seg = eleccion('En qué lo compró', [{ id: 'COP', texto: 'Pesos' }, { id: 'USDT', texto: 'USDT' }], { valor: usdt ? 'USDT' : 'COP', alCambiar: function (m) { costo.moneda(m); costo.poner(null); tocado = true; pintar(); costo.input.focus(); } });
    var costo = UI.campoDinero('Costo de compra', { moneda: usdt ? 'USDT' : 'COP', valor: usdt ? k.costo_usdt : k.costo_cop, alCambiar: cambio });
    var tasa = UI.campoDinero('Tasa a la que lo compró', { decimales: 2, valor: tasaIni, alCambiar: cambio });
    var flete = UI.campoDinero('Flete de este equipo (opcional)', { valor: k.flete_asignado || null });
    function cambio() { tocado = true; pintar(); }
    function pintar() {
      var u = seg.valor() === 'USDT';
      mostrar(tasa.nodo, u);
      if (u && tasa.valor() === null && !tasaIni && !pedida) { pedida = true; UI.tasa().then(function (t) { if (tasa.valor() === null) { Compras.proponer(tasa, t.valor); pintar(); } }, function () { /* se escribe a mano */ }); }
      costo.nota(u && costo.valor() && tasa.valor() ? '= ' + U.cop(costo.valor() * tasa.valor()) : '');
    }
    pintar();
    formulario({
      titulo: k.costo_total === null ? 'Cargar el costo' : 'Corregir el costo', accion: 'guardarCosto', cuerpo: [parrafo(e.producto + ' · ' + e.imei), seg.nodo, h('div', { class: 'campos' }, costo.nodo, tasa.nodo, flete.nodo)],
      datos: function () {
        var d = { ids: [e.id] }, f = flete.valor() || 0, u = seg.valor() === 'USDT';
        if (f !== (k.flete_asignado || 0)) d.flete_cop = f;
        UI.falta(!tocado && d.flete_cop === undefined, 'No ha cambiado ningún valor.');
        if (!tocado) return d;
        UI.falta(!costo.valor(), 'Escriba cuánto costó el equipo.');
        UI.falta(u && !tasa.valor(), 'Escriba la tasa a la que lo compró.');
        if (u) { d.costo_usdt = costo.valor(); d.tasa = tasa.valor(); } else d.costo_cop = costo.valor();
        return d;
      },
      alGuardar: function (d) {
        var om = d.omitidos[0];
        alGuardar(null, om ? 'No quedó todo como lo escribió: ' + om.motivo + '.' : 'Listo: el costo quedó guardado.' + (d.vendidos ? ' También se actualizó la ganancia de su factura.' : ''), om ? 'adv' : 'ok');
      }
    });
  }

  // ---------- FICHA ----------
  function seccion(titulo, accion) {
    return h('section', { class: 'eqp-sec' }, h('div', { class: 'eqp-sec-cab' }, h('h3', null, titulo), accion || null), Array.prototype.slice.call(arguments, 2));
  }

  /** eq: {id} o {imei}; si trae más datos (producto, bodega…) se muestran mientras llega lo demás. o: {alCambiar(detalle)} */
  function ficha(ctx, eq, o) {
    o = o || {};
    var det = null, primera = '', tocado = false, yendo = false, todoElHistorial = false;
    var msg = h('div', { class: 'mensajes', 'aria-live': 'polite' }), cuerpo = h('div', { class: 'pila eqp-cuerpo' });
    var m = U.modal(eq.producto || 'Equipo', { propia: true, alCerrar: function () {
      if (yendo || !tocado) return;
      if (o.alCambiar) o.alCambiar(det);
      // En las demás pantallas no se recarga: se perdería una venta o un abono a medio escribir
      else if (ctx.sec === 'inventario' && (ctx.op === 'general' || ctx.op === 'bodega') && firma() !== primera) ctx.recargar();
    } });
    m.dlg.classList.add('eqp-ficha');
    // Con el lector se consultan varios seguidos: el Enter del segundo código oprimía "Cerrar" y ese equipo no salía. A mano nadie escribe un código así de rápido.
    var llega = '', hora = 0;
    m.dlg.addEventListener('keydown', function (e) {
      var seguida = e.timeStamp - hora < 60, c = seguida ? UI.codigo(llega) : '';
      hora = e.timeStamp;
      if (e.key.length === 1) llega = (seguida ? llega : '') + e.key;
      if (e.key !== 'Enter' || !c || !U.validarCodigo(c).ok || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      e.preventDefault(); m.cerrar(); ficha(ctx, { imei: c }, o);
    });
    m.cuerpo.appendChild(msg); m.cuerpo.appendChild(cuerpo);
    function firma() { var e = det.equipo; return [e.estado, e.bodega_id, e.producto_id, e.imei, e.procedencia, e.bateria_pct, e.fecha_ingreso, e.costo_total].join('|'); }
    function decir(tipo, texto) { U.vaciar(msg).appendChild(U.aviso(tipo, texto)); m.dlg.scrollTop = 0; }
    function ir(sec, op, params) { return function () { yendo = true; m.cerrar(); ctx.ir(sec, op, params); }; }
    function pedir() { return API.llamar('getEquipo', det ? { id: det.equipo.id } : eq.id ? { id: eq.id } : { imei: eq.imei }); }
    /** Algunas acciones devuelven la ficha completa; las otras obligan a pedirla de nuevo. */
    function guardado(d, texto, tipo) {
      tocado = true;
      decir(tipo || 'ok', texto);
      return (d && d.equipo ? Promise.resolve(d) : pedir()).then(function (x) { det = x; pintar(); }, function (e) { decir('adv', texto + ' No se pudo actualizar la ficha: ' + e.message); });
    }
    m.dlg.releer = function () {
      tocado = true;
      pedir().then(function (x) { det = x; pintar(); }, function (e) { decir('adv', 'No se pudo actualizar la ficha: ' + e.message); });
    };
    function abrir() {
      U.vaciar(cuerpo);
      if (eq.estado && !U.deAntes()) cuerpo.appendChild(cabecera(eq, null)); // con la lista de antes no se dice dónde está hasta saberlo
      cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      pedir().then(function (d) { det = d; primera = firma(); pintar(); }, function (e) { U.vaciar(cuerpo).appendChild(U.aviso('error', e.message)); cuerpo.appendChild(h('div', null, boton('Intentar de nuevo', abrir))); });
    }

    function cabecera(e, dias) {
      var copiado = boton('Copiar', function () { UI.copiar(e.imei).then(function (si) { copiado.textContent = si ? 'Copiado' : 'No se pudo'; setTimeout(function () { copiado.textContent = 'Copiar'; }, 1500); }); }, 'btn-peq', 'copiar');
      var cuanto = dias === null || dias === undefined ? '' : e.estado === 'vendido' ? 'estuvo ' + diasTxt(dias) + ' en inventario' : e.estado === 'baja' ? '' : dias === 0 ? 'llegó hoy' : diasTxt(dias) + ' en inventario';
      return h('div', { class: 'eqp-cab' }, h('div', { class: 'eqp-imei' }, h('b', null, e.imei), copiado),
        h('div', { class: 'eqp-lugar' }, estadoChip(e.estado), h('span', null, [e.estado === 'vendido' || e.estado === 'baja' ? '' : e.bodega, cuanto].filter(Boolean).join(' · '))));
    }
    /** Lo que se le está haciendo en servicio técnico. */
    function arregloActual() { return det.servicio && det.reparaciones.filter(function (r) { return r.id === det.servicio.arreglo_id; })[0] || null; }
    function situacion() {
      var v = det.venta, c = det.consignacion, s = det.servicio, b = det.baja, a = arregloActual();
      if (v) return U.aviso('info', 'Vendido a ' + v.cliente + (v.fecha ? ' el ' + U.fecha(v.fecha) : '') + ' por ' + plata(v.precio_cop) + (v.numero ? ' · factura ' + v.numero : '') + '.');
      if (c) return U.aviso('info', 'Lo tiene ' + c.cliente + (c.dias === null ? '' : c.dias === 0 ? ' desde hoy' : ' hace ' + diasTxt(c.dias)) + (c.precio_pactado ? ' · precio acordado ' + plata(c.precio_pactado) : '') + '.');
      if (s) return U.aviso('adv', (a ? a.descripcion + (a.proveedor ? ' · lo tiene ' + a.proveedor : '') + '. ' : '') + (s.dias ? 'Lleva ' + servicioTxt(s.dias, s.desde_antes) + ' en servicio técnico.' : 'Está en servicio técnico ' + servicioTxt(s.dias, s.desde_antes).toLowerCase() + '.'));
      if (b) return U.aviso('error', 'Dado de baja' + (b.fecha ? ' el ' + U.fecha(b.fecha) : '') + (b.motivo ? ': ' + b.motivo : '') + '.');
      if (det.equipo.estado === 'anulado') return U.aviso('error', 'Se eliminó del inventario porque se había registrado por error.');
      return null;
    }
    function botonera() {
      var e = det.equipo, l = [], b = function (texto, clic, id, pri) { l.push(boton(texto, clic, pri ? 'btn-pri' : '', id)); };
      var aqui = ctx.sec + '/' + ctx.op; // si ya está en esa pantalla, empezar de nuevo borraría lo que tiene a medio hacer
      if (e.estado === 'disponible') {
        if (aqui !== 'ventas/nueva') b('Vender', ir('ventas', 'nueva', { equipos: e.id }), 'vender', true);
        b('Ver precio', ir('ventas', 'precio', { equipos: e.id }), 'precio');
        if (aqui !== 'inventario/trasladar') b('Trasladar', ir('inventario', 'trasladar', { imei: e.imei }), 'trasladar');
        b('Entregar en consignación', ir('cartera', 'consignacion', { tab: 'entregar', equipos: e.id }), 'consignar');
        b('Enviar a servicio técnico', function () { formEnviar(ctx, { equipo: e, alGuardar: guardado }); }, 'enviar');
      } else if (e.estado === 'reparacion') {
        b('Ya está listo', function () { var a = arregloActual(); formArreglo(ctx, { equipo: e, listo: true, arreglo: a && (ctx.admin || a.editable) ? a : null, alGuardar: guardado }); }, 'listo', true);
        if (aqui !== 'inventario/trasladar') b('Trasladar', ir('inventario', 'trasladar', { imei: e.imei }), 'trasladar');
      } else if (e.estado === 'consignado') {
        b('Ver la consignación', ir('cartera', 'consignacion', det.consignacion ? { t: det.consignacion.cliente_id } : {}), 'consignacion', true);
      } else if (e.estado === 'vendido' && det.venta) {
        b('Ver la factura', window.Facturas && Facturas.abrir ? function () { Facturas.abrir(ctx, det.venta.id, { alCambiar: function () { tocado = true; pedir().then(function (d) { det = d; pintar(); }, function () { /* queda la ficha anterior */ }); } }); } : ir('ventas', 'facturas', { v: det.venta.id }), 'factura', true);
      } else if (e.estado === 'baja' && ctx.admin) {
        b('Volver a ponerlo disponible', function () { formReingreso(ctx, e, guardado); }, 'reingreso', true);
      }
      return l.length ? h('div', { class: 'eqp-botones' }, l) : null;
    }
    function losDatos() {
      var e = det.equipo;
      return seccion('Datos', e.estado === 'anulado' ? null : boton('Corregir', function () { formEditar(ctx, det, guardado); }, 'btn-peq', 'editar'), UI.datos([
        ['Color', colorAparte(e)], ['IMEI 2', e.imei2], ['Serial', e.serie === e.imei ? '' : e.serie], ['Procedencia', U.procTxt(e.procedencia)], ['Batería', e.bateria_pct === null ? '' : e.bateria_pct + ' %'], ['Ingreso', U.fecha(e.fecha_ingreso)],
        ['Proveedor', e.proveedor], ['Pedido', det.pedido ? det.pedido.numero : ''], ['EID', e.eid], ['UPC', e.upc], ['Nota', e.nota]]));
    }
    function costos() {
      var k = det.costos, e = det.equipo, vivo = e.estado !== 'vendido' && e.estado !== 'baja';
      if (!k) return null;
      var fila = function (t, v, nota, cls) { return h('div', { class: 'eqp-costo ' + (cls || '') }, h('span', null, t, nota ? h('small', null, nota) : null), h('b', null, v)); };
      var hay = k.costo_total !== null, sec = seccion('Costo', e.estado === 'anulado' ? null : k.ligado_a_pedido ? (det.pedido ? boton('Ver el pedido', ir('compras', 'pedidos', { p: det.pedido.id }), 'btn-peq', 'pedido') : null) : boton(hay ? 'Corregir' : 'Cargar costo', function () { formCosto(ctx, det, guardado); }, hay ? 'btn-peq' : 'btn-peq btn-pri', 'costo'));
      if (!hay) sec.appendChild(U.aviso('adv', 'Falta el costo de compra. Sin él no se sabe la ganancia ni el precio mínimo.'));
      else sec.appendChild(fila('Compra', U.cop(k.costo_cop), k.costo_usdt ? UI.usdt(k.costo_usdt) + ' a ' + plata(k.costo_cop / k.costo_usdt) : ''));
      if (hay || k.flete_asignado) sec.appendChild(fila('Flete', U.cop(k.flete_asignado)));
      if (hay || k.reparaciones_cop) sec.appendChild(fila('Arreglos', U.cop(k.reparaciones_cop)));
      if (hay) sec.appendChild(fila('Costo total', U.cop(k.costo_total), k.costo_estimado ? 'Estimado: falta pagar una parte' : '', 'total'));
      if (vivo && k.costo_reposicion) sec.appendChild(fila('Comprarlo hoy costaría', U.cop(k.costo_reposicion), k.tasa ? 'Con la tasa de ' + plata(k.tasa) : ''));
      if (vivo && k.minimo) sec.appendChild(fila('Precio mínimo de venta', U.cop(k.minimo)));
      if (k.costo_dinero) sec.appendChild(fila(vivo ? 'Tenerlo quieto va costando' : 'Tenerlo costó', U.cop(k.costo_dinero), 'Interés de la plata en ' + diasTxt(det.dias)));
      return sec;
    }
    function arreglos() {
      var e = det.equipo, puede = e.estado !== 'anulado' && (ctx.admin || e.estado !== 'baja');
      var sec = seccion('Arreglos', puede ? boton('Registrar arreglo', function () { formArreglo(ctx, { equipo: e, alGuardar: guardado }); }, 'btn-peq', 'arreglo') : null);
      if (!det.reparaciones.length) sec.appendChild(h('p', { class: 'nota' }, 'No tiene arreglos registrados.'));
      det.reparaciones.forEach(function (r) {
        var valor = r.valor_cop ? U.cop(r.valor_cop) : '';
        sec.appendChild(h('div', { class: 'eqp-item' + (r.anulada ? ' anulado' : ''), 'data-arreglo': r.descripcion },
          h('div', { class: 'eqp-item-cab' }, h('b', null, r.descripcion), h('span', null, valor, ' ', r.anulada ? U.sem('gris', 'Anulado') : pagoChip(r))),
          h('small', null, [U.fecha(r.fecha), r.proveedor, r.cuenta ? 'pagado con ' + r.cuenta : '', r.usuario ? 'lo registró ' + r.usuario : '', r.anulada_motivo ? 'se anuló: ' + r.anulada_motivo : ''].filter(Boolean).join(' · ')),
          r.anulada || !(ctx.admin || r.editable) ? null : UI.acciones([
            (r.pago === 'por_pagar' || r.pago === 'parcial') && { texto: 'Pagar', id: 'pagar', clic: ir('compras', 'porpagar', { d: r.cxp_id }) },
            { texto: r.falta_valor ? 'Poner el valor' : 'Corregir', id: 'corregir', clase: r.falta_valor ? 'btn-pri' : '', clic: function () { formArreglo(ctx, { equipo: e, arreglo: r, foco: r.falta_valor ? 'valor' : '', alGuardar: guardado }); } },
            ctx.admin && { texto: 'Anular', id: 'anular', clase: 'btn-peligro', clic: function () { anularArreglo(ctx, r, guardado); } }])));
      });
      return sec;
    }
    function historial() {
      var l = det.movimientos.slice().reverse(), sec = seccion('Historial');
      if (!l.length) sec.appendChild(h('p', { class: 'nota' }, 'Sin movimientos registrados.'));
      l.slice(0, todoElHistorial ? l.length : 6).forEach(function (x) {
        var ruta = x.origen && x.destino && x.origen !== x.destino ? x.origen + ' → ' + x.destino : '';
        sec.appendChild(h('div', { class: 'eqp-item' }, h('div', { class: 'eqp-item-cab' }, h('b', null, movTxt(x.tipo)), h('small', null, U.fecha(x.fecha))), h('small', null, [ruta || (x.tipo === 'ingreso' ? x.destino : ''), x.nota, x.usuario].filter(Boolean).join(' · '))));
      });
      if (l.length > 6 && !todoElHistorial) sec.appendChild(h('div', null, boton('Ver todo (' + l.length + ')', function () { todoElHistorial = true; sec.parentNode.replaceChild(historial(), sec); }, 'btn-peq')));
      return sec;
    }
    function pintar() {
      var e = det.equipo;
      m.dlg.querySelector('h2').textContent = e.producto; m.dlg.setAttribute('aria-label', e.producto);
      U.vaciar(cuerpo); U.vaciar(m.pie);
      [cabecera(e, det.dias), situacion(), botonera(), h('div', { class: 'eqp-cols' }, h('div', { class: 'eqp-col' }, losDatos(), costos()), h('div', { class: 'eqp-col' }, arreglos(), historial()))].forEach(function (n) { if (n) cuerpo.appendChild(n); });
      if (ctx.admin && (e.estado === 'disponible' || e.estado === 'reparacion')) m.pie.appendChild(boton('Sacar del inventario', function () { formBaja(ctx, [e], guardado); }, 'btn-peligro', 'baja'));
    }
    abrir();
    return m;
  }

  /** Mientras termina pedir(), las listas quedan opacas y no se pueden tocar. Si no llegan, así siguen hasta que las pida otra vez: son de antes de guardar, y lo que tenga escrito no se pierde. */
  function conEspera(ctx, pedir) {
    var listas = ctx.root.lastElementChild;
    listas.classList.add('eqp-espera');
    return pedir().then(function () { listas.classList.remove('eqp-espera'); }, function (e) {
      ctx.avisar('error', [e.message + ' ', boton('Intentar de nuevo', function () { ctx.limpiarAvisos(); conEspera(ctx, pedir); }, 'btn-peq')]);
    });
  }

  // ---------- SERVICIO TÉCNICO ----------
  Pantallas.S.servicio = function (ctx) {
    P.cargando(ctx.root);
    var admin = ctx.admin, datos = null, bodegas = [], bajas = null, sel = {}, tabs = null, repintar = null, espera = null; // repintar: la pestaña abierta se pone al día en su sitio, sin quitarle el cursor al buscador
    var st = { texto: '', filtro: ctx.params.ver === 'carga' ? 'carga' : '', ver: POR_TANDA }, hist = { texto: '', filtro: '', ver: POR_TANDA }, baj = { texto: '', ver: POR_TANDA };
    var msg = h('div', { class: 'mensajes', 'aria-live': 'polite' });
    function traer() { return Promise.all([UI.leer('listarReparaciones', {}), bodegasPropias()]).then(function (r) { datos = r[0]; bodegas = r[1]; }); }
    /** Vuelve a pedir la lista sin perder la búsqueda ni la pestaña. */
    function refrescar() {
      return conEspera(ctx, function () { return traer().then(function () {
        var siguen = {}; datos.en_servicio.forEach(function (e) { if (sel[e.id]) siguen[e.id] = true; });
        sel = siguen; titulos(); return repintar();
      }); });
    }
    function alDia() {
      var antes = datos.en_servicio.filter(function (e) { return sel[e.id]; });
      return refrescar().then(function () {
        P.desmarcados(ctx, msg, antes.filter(function (e) { return !sel[e.id]; }), 'en servicio técnico');
      });
    }
    function decir(tipo, texto, extra) { U.vaciar(msg).appendChild(U.aviso(tipo, texto)); if (extra) msg.appendChild(h('div', { class: 'acciones' }, extra)); }
    function guardado(d, texto, extra) {
      decir('ok', texto, extra || (d && d.equipo ? boton('Ver el equipo', function () { verFicha(d.equipo); }, 'btn-peq', 'ver') : null));
      msg.scrollIntoView({ block: 'nearest' });
      return refrescar();
    }
    function verFicha(e) { ficha(ctx, e, { alCambiar: refrescar }); }
    function titulos() {
      var poner = function (id, t) { var b = tabs.nodo.querySelector('[data-tab="' + id + '"]'); if (b) b.textContent = t; };
      poner('servicio', 'En servicio (' + U.entero(datos.en_servicio.length) + ')');
    }

    // --- en servicio ---
    function quePasa(e) { return e.ultima ? e.ultima.descripcion : String(e.nota || ''); }
    function pintarServicio(cont) {
      var lista = datos.en_servicio, chips = h('div'), zona = h('section', { class: 'card tabla eqp-serv' }), barra = h('div', { class: 'barra-tras activa eqp-barra' });
      var es = { carga: function (e) { return e.dias_en_servicio === null; }, viejos: function (e) { return e.dias_en_servicio > 15; }, valor: function (e) { return !!e.ultima && !!e.ultima.falta_valor; }, marcados: function (e) { return !!sel[e.id]; } };
      var bus = P.campoImei('Buscar', st.texto, function (c) { marcarCodigo(c); });
      var caja = h('section', { class: 'card pila' }, bus.nodo, chips);
      bus.input.placeholder = 'Modelo, IMEI o bodega';
      bus.input.classList.remove('imei-input'); bus.input.setAttribute('autocapitalize', 'none');
      bus.input.addEventListener('input', function () { st.texto = bus.input.value; st.ver = POR_TANDA; pintar(); });
      /** Con el lector o la cámara, cada IMEI leído queda marcado. */
      function marcarCodigo(c) {
        var cod = U.limpiarCodigo(c), e = lista.filter(function (x) { return cod && (x.imei === cod || x.imei2 === cod || x.serie === cod); })[0];
        if (!e) { if (/^\d{12,}$/.test(cod)) { U.pitido(true); decir('adv', 'El IMEI ' + cod + ' no está en servicio técnico.' + (U.deAntes() ? P.DE_ANTES : '')); } st.texto = bus.input.value; pintar(); if (!filtrados().length) bus.input.select(); return; } // el siguiente que lea el lector lo reemplaza
        sel[e.id] = true; U.pitido(false); bus.input.value = st.texto = ''; decir('ok', 'Marcado: ' + e.producto + ' · ' + e.imei); pintar(); bus.input.focus();
      }
      function filtrados() {
        return lista.filter(function (e) { return (!st.filtro || es[st.filtro](e)) && coincide(st.texto, [e.producto, e.color, e.bodega, quePasa(e), e.ultima && e.ultima.proveedor, e.nota], [e.imei, e.imei2, e.serie]); });
      }
      function marcados() { return lista.filter(function (e) { return sel[e.id]; }); }
      function cuantos(k) { return lista.filter(es[k]).length; }
      function pintar() {
        if (st.filtro && !lista.some(es[st.filtro])) st.filtro = ''; // se resolvió el último: mejor la lista completa que una vacía
        var fil = filtrados(), nm = fil.filter(function (e) { return sel[e.id]; }).length;
        U.vaciar(chips).appendChild(filtros('Filtrar', [{ id: '', texto: 'Todos', n: lista.length }, { id: 'carga', texto: 'Desde la carga inicial', n: cuantos('carga') }, { id: 'viejos', texto: 'Más de 15 días', n: cuantos('viejos') },
          { id: 'valor', texto: 'Falta el valor', n: cuantos('valor') }, { id: 'marcados', texto: 'Marcados', n: cuantos('marcados') }], st.filtro, function (id) { st.filtro = id; st.ver = POR_TANDA; pintar(); }));
        mostrar(caja, lista.length);
        U.vaciar(zona);
        if (fil.length) {
          var todos = h('input', { type: 'checkbox', checked: nm === fil.length, 'data-marcar-todos': '1' });
          if (nm && nm < fil.length) todos.indeterminate = true;
          todos.addEventListener('change', function () { fil.forEach(function (e) { if (todos.checked) sel[e.id] = true; else delete sel[e.id]; }); pintar(); });
          zona.appendChild(h('div', { class: 'tras-cab' }, h('label', { class: 'check' }, todos, h('span', null, (nm === fil.length ? 'Desmarcar' : 'Marcar') + (fil.length === 1 ? ' el que se ve' : ' los ' + U.entero(fil.length) + (fil.length > st.ver ? ' de la lista' : ' que se ven'))))));
        }
        var cols = [
          { t: '', cls: 'sel', v: function (e) {
            var cb = h('input', { type: 'checkbox', checked: !!sel[e.id], 'aria-label': 'Marcar ' + e.producto + ' ' + e.imei });
            cb.addEventListener('change', function () { if (cb.checked) sel[e.id] = true; else delete sel[e.id]; pintar(); });
            var l = h('label', { class: 'eqp-marca' }, cb);
            l.addEventListener('click', function (ev) { ev.stopPropagation(); }); // marcar no abre la ficha
            return l;
          } },
          { t: 'Equipo', prin: true, v: equipoTxt },
          { t: 'Qué se le hace', v: function (e) { return e.ultima ? dos(quePasa(e), e.ultima.proveedor ? 'Lo tiene ' + e.ultima.proveedor : '') : quePasa(e) || h('span', { class: 'eqp-nada' }, 'Sin información'); } },
          { t: 'Hace cuánto', v: function (e) { var d = e.dias_en_servicio, t = servicioTxt(d, e.desde_antes); return d > 30 ? U.sem('rojo', t) : d > 15 ? U.sem('amarillo', t) : t; } },
          { t: 'Está en', v: function (e) { return e.bodega; } }];
        if (admin) cols.push({ t: 'Valor', n: true, v: function (e) { return !e.ultima ? h('span', { class: 'eqp-nada' }, '—') : e.ultima.falta_valor ? pagoChip(e.ultima) : U.cop(e.ultima.valor_cop); } });
        cols.push({ t: '', cls: 'eqp-acc', v: function (e) { return acciones([{ texto: 'Ya está listo', id: 'listo', aria: 'Ya está listo ' + e.imei, clic: function () { formArreglo(ctx, { equipo: e, listo: true, arreglo: e.ultima && (admin || e.ultima.editable) ? e.ultima : null, alGuardar: guardado }); } }]); } });
        zona.appendChild(P.tabla(cols, fil.slice(0, st.ver), { claseFila: function (e) { return sel[e.id] ? 'marcada' : ''; }, clic: verFicha, vacio: lista.length ? 'Ningún equipo coincide. Cambie la búsqueda o el filtro.' : 'No hay equipos en servicio técnico. Toque "Enviar a servicio" cuando mande uno a arreglar.' }));
        if (fil.length > st.ver) zona.appendChild(verMas(fil.length - st.ver, function () { st.ver += POR_TANDA; pintar(); }));
        pintarBarra();
      }
      // --- barra con lo que se hace en grupo ---
      var destino = h('select', { 'aria-label': 'En qué bodega quedan' }, h('option', { value: '' }, 'Quedan donde están'));
      var listos = UI.botonGuardar('Ya están listos', {
        accion: 'cambiarEstadoEquipos', msg: msg, datos: function () { return { ids: marcados().map(function (e) { return e.id; }), estado: 'disponible', bodega_id: destino.value }; },
        antes: function (d) {
          var b = destino.value ? destino.options[destino.selectedIndex].text : '';
          return d.ids.length < 2 ? true : U.confirmar('Poner disponibles ' + equiposTxt(d.ids.length), 'Los ' + d.ids.length + ' equipos marcados quedan disponibles para vender' + (b ? '. ' + b : ', cada uno en la bodega donde está') + '.', 'Sí, ya están listos');
        },
        alGuardar: function (d) {
          var ids = marcados().map(function (e) { return e.id; });
          sel = {}; st.filtro = ''; destino.value = '';
          guardado(d, 'Listo: ' + (d.cambiados === 1 ? 'el equipo quedó disponible' : equiposTxt(d.cambiados) + ' quedaron disponibles') + '.', UI.botonGuardar('Devolver' + (ids.length === 1 ? 'lo' : 'los') + ' a servicio técnico', {
            accion: 'cambiarEstadoEquipos', msg: msg, clase: 'btn-peq', datos: function () { return { ids: ids, estado: 'reparacion', deshacer: true }; }, alGuardar: function (x) { guardado(x, 'Listo: ' + (x.cambiados === 1 ? 'volvió' : 'volvieron') + ' a servicio técnico, como ' + (x.cambiados === 1 ? 'estaba' : 'estaban') + '.'); }
          }));
        }
      });
      var texto = h('div', { class: 'barra-txt' });
      [texto, boton('Desmarcar', function () { sel = {}; st.filtro = st.filtro === 'marcados' ? '' : st.filtro; pintar(); }, 'btn-peq', 'desmarcar'),
        admin ? boton('Sacar del inventario', function () { formBaja(ctx, marcados(), function (d, t) { sel = {}; guardado(d, t); }); }, 'btn-peq btn-peligro', 'baja') : null, h('div', { class: 'eqp-barra-hacer' }, destino, listos)].forEach(function (n) { if (n) barra.appendChild(n); });
      function pintarBarra() { var n = marcados().length; mostrar(barra, n); U.vaciar(texto).appendChild(h('strong', null, son(n, 'marcado', 'marcados'))); }

      cont.appendChild(caja);
      cont.appendChild(zona);
      cont.appendChild(h('div', { class: 'barra-tras-pie' }, msg, barra));
      repintar = function () {
        lista = datos.en_servicio;
        P.ponerOpciones(destino, bodegas.map(function (b) { return { id: b.id, nombre: 'Pasan a ' + b.nombre }; }));
        pintar();
      };
      repintar();
    }

    // --- historial ---
    function pintarHistorial(cont) {
      var todas = datos.reparaciones, chips = h('div'), zona = h('section', { class: 'card tabla eqp-hist' }), bus = UI.buscador('Buscar equipo, IMEI o arreglo', function (t) { hist.texto = t; hist.ver = POR_TANDA; pintar(); });
      var es = { valor: function (r) { return !!r.falta_valor; }, pagar: function (r) { return r.pago === 'por_pagar' || r.pago === 'parcial'; } };
      bus.input.value = hist.texto;
      function pintar() {
        if (hist.filtro && !todas.some(es[hist.filtro])) hist.filtro = '';
        var fil = todas.filter(function (r) { return (!hist.filtro || es[hist.filtro](r)) && coincide(hist.texto, [r.producto, r.color, r.descripcion, r.proveedor, r.usuario], [r.imei]); });
        U.vaciar(chips);
        if (admin) chips.appendChild(filtros('Filtrar', [{ id: '', texto: 'Todos', n: todas.length }, { id: 'valor', texto: 'Falta el valor', n: todas.filter(es.valor).length }, { id: 'pagar', texto: 'Por pagar', n: todas.filter(es.pagar).length }], hist.filtro, function (id) { hist.filtro = id; hist.ver = POR_TANDA; pintar(); }));
        var cols = [
          { t: 'Equipo', prin: true, v: equipoTxt },
          { t: 'Fecha', v: function (r) { return U.fecha(r.fecha); } },
          { t: 'Qué se le hizo', v: function (r) { return r.descripcion; } },
          { t: 'Quién lo hizo', v: function (r) { return r.proveedor || h('span', { class: 'eqp-nada' }, '—'); } }];
        if (admin) cols.push({ t: 'Valor', n: true, v: function (r) { return h('span', { class: 'eqp-valor' }, r.valor_cop ? h('b', null, U.cop(r.valor_cop)) : null, pagoChip(r)); } });
        else cols.push({ t: 'Lo registró', cls: 'eqp-reg', v: function (r) { return r.usuario; } });
        if (admin || todas.some(function (r) { return r.editable; })) cols.push({ t: '', cls: 'eqp-acc', v: function (r) {
          var e = { id: r.equipo_id, imei: r.imei, producto: r.producto, estado: r.estado_equipo, bodega_id: r.bodega_id };
          return !admin && !r.editable ? h('span') : acciones([
            { texto: r.falta_valor ? 'Poner el valor' : 'Corregir', id: 'corregir', clase: r.falta_valor ? 'btn-pri' : '', clic: function () { formArreglo(ctx, { equipo: e, arreglo: r, foco: r.falta_valor ? 'valor' : '', alGuardar: guardado }); } },
            admin && { texto: 'Anular', id: 'anular', clase: 'btn-peligro', clic: function () { anularArreglo(ctx, r, guardado); } }]);
        } });
        var suma = fil.reduce(function (s, r) { return s + U.num(r.valor_cop); }, 0);
        U.vaciar(zona).appendChild(P.tabla(cols, fil.slice(0, hist.ver), {
          clic: function (r) { verFicha({ id: r.equipo_id }); }, vacio: todas.length ? 'Ningún arreglo coincide. Cambie la búsqueda o el filtro.' : 'Todavía no hay arreglos registrados. Toque "Registrar arreglo" para anotar el primero.',
          pie: admin && suma ? ['Total de ' + son(fil.length, 'arreglo', 'arreglos'), '', '', '', U.cop(suma), ''] : null }));
        if (fil.length > hist.ver) zona.appendChild(verMas(fil.length - hist.ver, function () { hist.ver += POR_TANDA; pintar(); }));
        if (datos.hay_mas) zona.appendChild(h('p', { class: 'nota' }, 'Se muestran los ' + U.entero(todas.length) + ' arreglos más recientes. Los anteriores están en la ficha de cada equipo.'));
      }
      cont.appendChild(h('section', { class: 'card pila' }, bus.nodo, admin ? chips : null));
      cont.appendChild(msg);
      cont.appendChild(zona);
      repintar = function () { todas = datos.reparaciones; pintar(); };
      pintar();
    }

    // --- dados de baja (administrador): para encontrar uno que apareció ---
    function pintarBajas(cont) {
      var bus = UI.buscador('Buscar equipo, IMEI o motivo', function (t) { baj.texto = t; baj.ver = POR_TANDA; pintar(); }), zona = h('section', { class: 'card tabla eqp-bajas' }, h('div', { class: 'vacio' }, 'Cargando…'));
      bus.input.value = baj.texto;
      function pintar() {
        if (!bajas) return;
        var fil = bajas.filter(function (e) { return coincide(baj.texto, [e.producto, e.color, e.baja_motivo], [e.imei, e.imei2, e.serie]); }), suma = fil.reduce(function (s, e) { return s + U.num(e.costo_total); }, 0);
        U.vaciar(zona).appendChild(P.tabla([
          { t: 'Equipo', prin: true, v: equipoTxt },
          { t: 'Cuándo', v: function (e) { return e.baja_fecha ? U.fecha(e.baja_fecha) : 'Desde la carga inicial'; } },
          { t: 'Por qué', v: function (e) { return e.baja_motivo || h('span', { class: 'eqp-nada' }, 'Sin información'); } },
          { t: 'Lo que se perdió', n: true, v: function (e) { return e.costo_total ? U.cop(e.costo_total) : U.sem('amarillo', 'Sin costo'); } }],
          fil.slice(0, baj.ver), { clic: verFicha, vacio: bajas.length ? 'Ningún equipo coincide. Cambie la búsqueda.' : 'No hay equipos dados de baja.', pie: suma ? ['Total de ' + equiposTxt(fil.length), '', '', U.cop(suma)] : null }));
        if (fil.length > baj.ver) zona.appendChild(verMas(fil.length - baj.ver, function () { baj.ver += POR_TANDA; pintar(); }));
        if (fil.length) zona.appendChild(h('p', { class: 'nota' }, 'Si alguno aparece, tóquelo para volver a ponerlo disponible.'));
      }
      cont.appendChild(msg);
      cont.appendChild(h('section', { class: 'card' }, bus.nodo));
      cont.appendChild(zona);
      var ya = false; // ya se está viendo la lista
      repintar = function pedir() { return UI.leer('listarBajas').then(function (l) { ya = true; bajas = l; pintar(); }, function (e) { if (ya) throw e; /* ver conEspera */ noLlego(zona, e, pedir); }); };
      espera = repintar();
    }

    function hojas() {
      var enc = ['Producto', 'Color', 'IMEI / serie', 'Ubicación', 'Qué se le hace', 'Quién lo tiene', 'Desde', 'Días'], enc2 = ['Fecha', 'Producto', 'Color', 'IMEI / serie', 'Qué se le hizo', 'Quién lo hizo', 'Lo registró'];
      if (admin) { enc.push('Valor'); enc2.push('Valor', 'Pago', 'Cuenta', 'Pendiente'); }
      return [{ nombre: 'En servicio', encabezados: enc, filas: datos.en_servicio.map(function (e) {
        var a = e.ultima || {}, f = [e.producto, e.color ? P.colorNorm(e.color) : '', String(e.imei), e.bodega, a.descripcion || '', a.proveedor || '', !e.desde_servicio ? 'Carga inicial' : e.desde_antes ? 'Antes del ' + U.fecha(e.desde_servicio) : e.desde_servicio, P.nv(e.dias_en_servicio)];
        return admin ? f.concat([P.nv(a.valor_cop)]) : f;
      }) }, { nombre: 'Arreglos', encabezados: enc2, filas: datos.reparaciones.map(function (r) {
        var f = [r.fecha, r.producto, r.color ? P.colorNorm(r.color) : '', String(r.imei), r.descripcion, r.proveedor, r.usuario];
        return admin ? f.concat([P.nv(r.valor_cop), pagoTxt(r), r.cuenta, P.nv(r.pendiente_cop)]) : f;
      }) }].concat(bajas ? [{ nombre: 'Bajas', encabezados: ['Fecha', 'Producto', 'Color', 'IMEI / serie', 'Por qué', 'Lo que se perdió'], filas: bajas.map(function (e) { return [e.baja_fecha || 'Carga inicial', e.producto, e.color ? P.colorNorm(e.color) : '', String(e.imei), e.baja_motivo, P.nv(e.costo_total)]; }) }] : []);
    }
    /** Arreglo de un equipo que no está en la lista: llegó arreglado, o es la garantía de uno que ya se vendió. */
    function elegirYRegistrar() {
      var abierta = true, m = comoda(U.modal('¿A qué equipo se le hizo el arreglo?', { alCerrar: function () { abierta = false; } })), msgV = h('div', { class: 'mensajes', 'aria-live': 'polite' });
      function elegir(e) {
        if (!abierta) return; // tocó dos veces, o la cerró mientras se buscaba
        m.cerrar();
        var x = datos.en_servicio.filter(function (y) { return y.id === e.id; })[0];
        formArreglo(ctx, { equipo: e, arreglo: x && x.ultima && (admin ? x.ultima.falta_valor : x.ultima.editable) ? x.ultima : null, alGuardar: guardado });
      }
      var vendido = P.campoImei('¿Es la garantía de uno ya vendido? Busque su IMEI o serial', '', function (c) {
        U.vaciar(msgV).appendChild(U.aviso('info', 'Buscando…'));
        API.llamar('getEquipo', { imei: c }).then(function (d) { elegir(d.equipo); }, function (e) { U.vaciar(msgV).appendChild(U.aviso('error', e.message)); });
        if (document.activeElement === vendido.input) vendido.input.select(); // el siguiente que lea el lector lo reemplaza
      }, 'Buscar');
      m.cuerpo.appendChild(h('div', { class: 'vacio' }, 'Cargando el inventario…'));
      (function traer() { UI.equipos().then(function (l) {
        var s = UI.selectorEquipos({ equipos: l, porTanda: 5, elegido: function () { return false; }, alAgregar: elegir });
        U.vaciar(m.cuerpo).appendChild(s.nodo);
        m.cuerpo.appendChild(vendido.nodo); m.cuerpo.appendChild(msgV);
        s.enfocar();
      }, function (e) { UI.noLlego(m.cuerpo, e, traer); }); })();
    }
    return traer().then(function () {
      var root = U.vaciar(ctx.root);
      root.classList.add('eqp');
      ctx.alSalir(function () { root.classList.remove('eqp'); });
      var tit = P.titulo('Equipos en arreglo', 'servicio_tecnico', hojas);
      tit.insertBefore(h('div', { class: 'eqp-arriba' }, boton('Enviar a servicio', function () { formEnviar(ctx, { alGuardar: guardado }); }, 'btn-pri', 'enviar'), boton('Registrar arreglo', elegirYRegistrar, '', 'registrar')), tit.lastChild);
      root.appendChild(h('section', { class: 'card' }, tit));
      tabs = UI.pestanas([{ id: 'servicio', texto: 'En servicio', pintar: pintarServicio }, { id: 'historial', texto: 'Historial', pintar: pintarHistorial }].concat(admin ? [{ id: 'bajas', texto: 'Bajas', pintar: pintarBajas }] : []),
        { actual: ctx.params.tab, alCambiar: function () { U.vaciar(msg); } });
      root.appendChild(tabs.nodo);
      titulos();
      ctx.releer = alDia;
      return espera;
    }, function (e) { P.fallo(ctx, e); });
  };

  // ---------- PRODUCTOS ----------
  /**
   * Crear o corregir un producto. → Promise<producto|null> (null si se canceló).
   * inicial: {modelo, categoria…} para uno nuevo.
   */
  function formProducto(ctx, p, inicial) {
    var v = p || inicial || {};
    return new Promise(function (resolve) {
      var hecho = null, OTRA = '__otra';
      var cat = UI.campoLista('Categoría', [], { vacio: 'Elija…', alCambiar: pintar }), otra = UI.campoTexto('Nombre de la categoría nueva', { max: 40 });
      var mod = UI.campoTexto('Modelo', { valor: v.modelo, max: 80, ejemplo: 'IPHONE 17 PRO MAX', alCambiar: pintar }), cap = UI.campoTexto('Capacidad', { valor: v.capacidad, max: 20, ejemplo: '256GB', alCambiar: pintar }), col = UI.campoTexto('Color', { valor: v.color, max: 40, ejemplo: 'NEGRO', alCambiar: pintar });
      var vista = h('p', { class: 'nota' });
      function pintar() {
        mostrar(otra.nodo, cat.valor() === OTRA);
        var t = [mod.valor(), cap.valor(), col.valor()].filter(Boolean).join(' ').toUpperCase();
        vista.textContent = t ? 'Se va a ver así: ' + t : '';
      }
      UI.leer('listarProductos', { incluir_inactivos: true }).then(function (l) {
        var cats = {}; l.forEach(function (x) { if (x.categoria && x.categoria !== 'Sin categoría') cats[x.categoria] = 1; });
        cat.opciones(Object.keys(cats).sort().map(function (c) { return { id: c, texto: c }; }).concat([{ id: OTRA, texto: 'Otra…' }]), v.categoria || ''); pintar();
      }, function () { cat.opciones([{ id: OTRA, texto: 'Escribirla' }], ''); });
      pintar();
      formulario({
        titulo: p ? 'Corregir el producto' : 'Producto nuevo', accion: 'guardarProducto', propia: !p, cuerpo: [h('div', { class: 'campos' }, cat.nodo, otra.nodo), mod.nodo, h('div', { class: 'campos' }, cap.nodo, col.nodo), vista],
        datos: function () {
          var c = cat.valor() === OTRA ? otra.valor() : cat.valor();
          UI.falta(!c, 'Elija la categoría.'); UI.falta(!mod.valor(), 'Escriba el modelo.');
          var d = { categoria: c, modelo: mod.valor(), capacidad: cap.valor(), color: col.valor() };
          if (p) d.id = p.id;
          return d;
        },
        alGuardar: function (d) { hecho = d; resolve(d); }, alCerrar: function () { setTimeout(function () { if (!hecho) resolve(null); }, 0); }
      });
      if (!p) mod.input.focus();
    });
  }

  // --- repetidos ---
  /* Palabras bien escritas: dos de estas nunca son la misma mal escrita, aunque se parezcan (MORADO y DORADO). */
  var PALABRAS = {};
  ('IPHONE IPAD MACBOOK MAC WATCH AIRPODS AIRTAG PENCIL MAGIC KEYBOARD MOUSE CARGADOR CABLE PRO MAX PLUS MINI AIR ULTRA NEO SERIES STUDIO WIFI CELULAR CELLULAR GPS LTE ESIM USADO USADA NUEVO SEMI OPEN BOX NANO CORREA ' +
    'NEGRO BLANCO AZUL ROSADO ROSA VERDE DORADO MORADO LAVANDA LILA SILVER GRIS ROJO GLACER NATURAL AMARILLO NARANJA BORGOÑA TITANIO DESIERTO CIELO OSCURO CLARO MEDIANOCHE ESTELAR ESPACIAL SALVIA CORAL GRAFITO ' +
    'BLACK WHITE BLUE PINK GREEN GOLD PURPLE GRAY SPACE MIDNIGHT STARLIGHT DESERT LAVENDER SAGE MIST COSMIC ORANGE DEEP CLOUD LIGHT').split(' ').forEach(function (w) { PALABRAS[w] = true; });
  /** Cuántas letras hay que cambiar, quitar, poner o voltear para pasar de una palabra a la otra. */
  function distancia(a, b) {
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; for (j = 1; j <= b.length; j++) d[i][j] = i ? 0 : j; }
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  /** Las palabras de un producto escritas siempre igual: sin tildes ni signos, "256 GB" = "256GB", NEGRA = NEGRO, PLATA = SILVER. */
  function palabrasDe(p) {
    return UI.norm([p.modelo, p.capacidad, p.color].join(' ')).toUpperCase().replace(/(\d)\s+(GB|TB|MM)\b/g, '$1$2').replace(/[^A-Z0-9+]+/g, ' ').trim().split(' ')
      .map(function (w) { return P.colorNorm(w).toUpperCase(); }).filter(function (w) { return w && w !== 'APPLE'; });
  }
  function malEscrita(x, y) {
    var corta = Math.min(x.length, y.length);
    return corta >= 4 && !/\d/.test(x + y) && !(PALABRAS[x] && PALABRAS[y]) && distancia(x, y) <= (corta >= 7 ? 2 : 1); // los números nunca: 13 no es un 14 mal escrito
  }
  /** En cuántas cosas se aparta de como se escriben los demás: mayúsculas, un solo espacio, "256GB" junto, "IPHONE 13" separado y el color con su nombre de siempre. */
  function desalino(p) {
    var t = [p.modelo, p.capacidad, p.color].filter(Boolean).join(' '), n = t === t.toUpperCase().replace(/\s+/g, ' ').trim() ? 0 : 1;
    if (/\d\s+(GB|TB|MM)\b/i.test(t)) n++;
    if (/[A-Z]{4,}\d/i.test(t)) n++;
    return n + t.toUpperCase().split(/\s+/).filter(function (w) { return w && P.colorNorm(w).toUpperCase() !== w; }).length;
  }
  /** Grupos de productos que parecen el mismo; en cada uno va primero el mejor escrito (los equipos pasan todos a ese, tenga más o menos). */
  function buscarRepetidos(productos) {
    var l = productos.filter(function (p) { return p.activo && !p.unido_a; }).map(function (p) {
      var w = palabrasDe(p);
      return { p: p, w: w, junto: w.join(''), orden: w.slice().sort().join(' '), raras: w.filter(function (x) { return !/\d/.test(x) && !PALABRAS[x]; }).length, desalino: desalino(p), grupo: null };
    });
    var mismo = function (a, b) {
      if (a.junto === b.junto || a.orden === b.orden) return true;
      if (a.w.length !== b.w.length) return false;
      var x = a.w.filter(function (w) { return b.w.indexOf(w) < 0; }), y = b.w.filter(function (w) { return a.w.indexOf(w) < 0; });
      return x.length === 1 && y.length === 1 && malEscrita(x[0], y[0]);
    };
    l.forEach(function (a, i) {
      for (var j = 0; j < i; j++) if (mismo(a, l[j])) { l[j].grupo.push(a); a.grupo = l[j].grupo; return; }
      a.grupo = [a];
    });
    return l.filter(function (a) { return a.grupo[0] === a && a.grupo.length > 1; }).map(function (a) {
      return a.grupo.sort(function (x, y) { return x.raras - y.raras || x.desalino - y.desalino || y.p.equipos - x.p.equipos || (y.p.precio_lista ? 1 : 0) - (x.p.precio_lista ? 1 : 0); }).map(function (x) { return x.p; });
    });
  }
  /** Los que el dueño ya dijo que no son el mismo se recuerdan en este equipo. */
  var descartados = {
    leer: function () { try { return JSON.parse(localStorage.getItem('jota_productos_distintos')) || []; } catch (e) { return []; } },
    guardar: function (l) { try { localStorage.setItem('jota_productos_distintos', JSON.stringify(l)); } catch (e) { /* vuelve a preguntar */ } },
    clave: function (g) { return g.map(function (p) { return p.id; }).sort().join('+'); }
  };
  function tieneTxt(p) { return !p.equipos ? 'No ha tenido equipos' : son(p.equipos, 'equipo', 'equipos') + ', ' + (p.unidades ? U.entero(p.unidades) + ' en inventario' : 'ninguno en inventario'); }

  Pantallas.S.productos = function (ctx) {
    P.cargando(ctx.root);
    var todos = [], tabs = null, costos = vistaCostos(), st = { texto: '', filtro: '', ver: POR_TANDA }, msg = h('div', { class: 'mensajes', 'aria-live': 'polite' }), elegidos = {}, repintar = null, espera = null; // repintar: la pestaña abierta se pone al día en su sitio
    function traer() { return UI.leer('listarProductos', { incluir_inactivos: true }).then(function (l) { todos = l; }); }
    /** Lo que se ve en "Equipos sin costo". `antes`: la anterior, para volver a pedir la lista sin perder lo escrito. */
    function vistaCostos(antes) {
      var v = { nodo: null, poner: null, texto: antes ? antes.texto : '', filtro: antes ? antes.filtro : '', escrito: antes ? antes.escrito : {}, buscar: function (t) { v.texto = t; v.filtro = ''; } };
      return v;
    }
    function refrescar() {
      costos = vistaCostos(costos);
      return conEspera(ctx, function () { return traer().then(function () { titulos(); tabs.ver(tabs.actual(), true); }); });
    }
    /** Lo de ahora en su sitio: no se mueve el cursor de donde está escribiendo. */
    function alDia() {
      if (tabs.actual() !== 'sincosto') costos = vistaCostos(costos);
      return conEspera(ctx, function () { return traer().then(function () { titulos(); return repintar(); }); });
    }
    function decir(tipo, texto) { U.vaciar(msg).appendChild(U.aviso(tipo, texto)); msg.scrollIntoView({ block: 'nearest' }); }
    /** `d`: el producto que quedó. Si con lo buscado no se vería, se busca por su nombre: así se comprueba cómo quedó. */
    function guardado(texto, d) {
      if (d && st.texto && !coincide(st.texto, [d.producto])) st.texto = d.producto;
      if (d && st.filtro && st.filtro !== '__no' && st.filtro !== d.categoria) st.filtro = '';
      decir('ok', texto);
      return refrescar();
    }
    function faltan() { return todos.reduce(function (s, p) { return s + p.sin_costo; }, 0); }
    function repetidos() { var no = descartados.leer(); return buscarRepetidos(todos).filter(function (g) { return no.indexOf(descartados.clave(g)) < 0; }); }
    function titulos() {
      var n = faltan(), r = repetidos().length;
      tabs.nodo.querySelector('[data-tab="sincosto"]').textContent = 'Equipos sin costo' + (n ? ' (' + U.entero(n) + ')' : '');
      tabs.nodo.querySelector('[data-tab="repetidos"]').textContent = 'Repetidos' + (r ? ' (' + U.entero(r) + ')' : '');
    }

    // --- lista ---
    function pintarProductos(cont) {
      var chips = h('div'), zona = h('section', { class: 'card tabla eqp-prods' }), cuantos = h('span'), llamado = h('div', { class: 'aviso adv eqp-llamado' }, cuantos, boton('Revisar', function () { tabs.ver('repetidos'); }, 'btn-peq', 'revisar'));
      var bus = UI.buscador('Buscar por modelo, capacidad o color', function (t) { st.texto = t; st.ver = POR_TANDA; pintar(); });
      bus.input.value = st.texto;
      function pintar() {
        var activos = todos.filter(function (p) { return p.activo; }), cats = {};
        activos.forEach(function (p) { cats[p.categoria] = (cats[p.categoria] || 0) + 1; });
        U.vaciar(chips).appendChild(filtros('Categoría', [{ id: '', texto: 'Todos', n: activos.length }].concat(Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).map(function (c) { return { id: c, texto: c, n: cats[c] }; }), [{ id: '__no', texto: 'Desactivados', n: todos.filter(function (p) { return !p.activo && !p.unido_a; }).length }]),
          st.filtro, function (id) { st.filtro = id; st.ver = POR_TANDA; pintar(); }));
        var fil = todos.filter(function (p) { return (st.filtro === '__no' ? !p.activo && !p.unido_a : p.activo && (!st.filtro || p.categoria === st.filtro)) && coincide(st.texto, [p.producto, p.categoria, P.colorNorm(p.color)]); });
        U.vaciar(zona).appendChild(P.titulo(son(fil.length, 'producto', 'productos'), 'productos', function () {
          return [{ nombre: 'Productos', encabezados: ['Categoría', 'Modelo', 'Capacidad', 'Color', 'Disponibles', 'En inventario', 'Equipos que ha tenido', 'Precio de lista fijo', 'Equipos sin costo'], filas: fil.map(function (p) { return [p.categoria, p.modelo, p.capacidad, p.color, p.disponibles, p.unidades, p.equipos, P.nv(p.precio_lista), p.sin_costo]; }) }];
        }));
        zona.appendChild(P.tabla([
          { t: 'Producto', prin: true, v: function (p) { return p.color ? h('span', { class: 'tm-color' }, P.puntoColor(P.colorNorm(p.color)), p.producto) : p.producto; } },
          { t: 'Categoría', v: function (p) { return p.categoria; } },
          { t: 'Disponibles', n: true, v: function (p) { return U.entero(p.disponibles); } },
          { t: 'En inventario', n: true, v: function (p) { return U.entero(p.unidades); } },
          { t: 'Precio de lista', n: true, v: function (p) { return p.precio_lista ? U.cop(p.precio_lista) : h('span', { class: 'eqp-suave' }, 'Se calcula solo'); } },
          { t: 'Sin costo', n: true, v: function (p) { return p.sin_costo ? U.sem('amarillo', U.entero(p.sin_costo)) : h('span', { class: 'eqp-nada' }, '0'); } },
          { t: '', cls: 'eqp-acc', v: function (p) { return acciones([{ texto: 'Corregir', id: 'corregir', aria: 'Corregir ' + p.producto, clic: function () { corregir(p); } }]); } }
        ], fil.slice(0, st.ver), { clic: ver, vacio: todos.length ? 'Ningún producto coincide. Cambie la búsqueda o la categoría.' : 'Todavía no hay productos. Se crean solos al recibir equipos, o con "Producto nuevo".' }));
        if (fil.length > st.ver) zona.appendChild(verMas(fil.length - st.ver, function () { st.ver += POR_TANDA; pintar(); }));
      }
      cont.appendChild(llamado);
      cont.appendChild(h('section', { class: 'card pila' }, h('div', { class: 'eqp-buscar' }, bus.nodo, boton('Producto nuevo', function () { formProducto(ctx, null).then(function (d) { if (d) guardado('Listo: se creó ' + d.producto + '.', d); }); }, 'btn-pri', 'nuevo')), chips));
      cont.appendChild(msg);
      cont.appendChild(zona);
      repintar = function () {
        var rep = repetidos().length;
        cuantos.textContent = rep === 1 ? 'Hay un producto que parece escrito de dos formas.' : 'Hay ' + U.entero(rep) + ' productos que parecen escritos de varias formas.';
        mostrar(llamado, rep); pintar();
      };
      repintar();
    }
    function corregir(p, alTerminar) { return formProducto(ctx, p).then(function (d) { if (!d) return; if (alTerminar) alTerminar(); guardado('Listo: quedó como ' + d.producto + '.', d); }); }
    function ver(p) {
      var cambio = false, m = comoda(U.modal(p.producto, { alCerrar: function () { if (cambio) refrescar(); } })), zona = h('div', { class: 'eqp-unidades' }, h('div', { class: 'vacio' }, p.unidades ? 'Cargando…' : 'No hay equipos de este producto en inventario.'));
      var activar = UI.botonGuardar(p.activo ? 'Desactivar' : 'Volver a activarlo', { accion: 'guardarProducto', clase: p.activo ? 'btn-peligro' : 'btn-pri', datos: function () { return { id: p.id, activo: !p.activo }; }, alGuardar: function (d) { m.cerrar(); guardado('Listo: ' + d.producto + (d.activo ? ' vuelve a salir al recibir y vender.' : ' ya no sale al recibir ni al vender.')); } });
      m.cuerpo.appendChild(UI.datos([['Categoría', p.categoria], ['Disponibles', U.entero(p.disponibles)], ['En inventario', U.entero(p.unidades)], ['Equipos que ha tenido', U.entero(p.equipos)], ['Precio de lista', p.precio_lista ? U.cop(p.precio_lista) + ' (fijo)' : 'Se calcula solo']]));
      m.cuerpo.appendChild(h('div', { class: 'eqp-botones' }, boton('Corregir el nombre', function () { corregir(p, m.cerrar); }, '', 'corregir'),
        p.activo ? boton('Unir con otro', function () { unirCon(p, m.cerrar); }, '', 'unir') : null,
        p.activo ? boton('Cambiar el precio de lista', function () { precioLista(p, m.cerrar); }, '', 'lista') : null,
        p.sin_costo ? boton('Cargar el costo de ' + p.sin_costo, function () { m.cerrar(); tabs.ver('sincosto'); costos.buscar(p.producto); }, '', 'costo') : null, activar));
      m.cuerpo.appendChild(activar.mensajes);
      m.cuerpo.appendChild(zona);
      if (!p.unidades) return;
      (function traer() { UI.equipos().then(function (l) {
        var suyos = l.filter(function (e) { return e.producto_id === p.id; }), conColor = !p.color && suyos.some(function (e) { return e.color; });
        U.vaciar(zona).appendChild(P.tabla([
          { t: 'IMEI / serie', prin: true, v: function (e) { return e.imei; } }].concat(conColor ? [{ t: 'Color', v: function (e) { return e.color ? P.colorNorm(e.color) : ''; } }] : [], [{ t: 'Está en', v: function (e) { return e.bodega; } }, { t: 'Estado', v: function (e) { return estadoChip(e.estado); } }, { t: 'Días', n: true, v: function (e) { return P.diasDesde(e.fecha_ingreso); } }
        ]), suyos, { clic: function (e) { ficha(ctx, e, { alCambiar: function () { cambio = true; } }); }, vacio: 'No hay equipos de este producto en inventario.' }));
      }, function (e) { UI.noLlego(zona, e, traer); }); })();
    }
    /** El precio fijo de este producto. En la lista de precios solo salen los que tienen unidades disponibles, y habría que buscarlo otra vez. */
    function precioLista(p, alTerminar) {
      var precio = UI.campoDinero('Precio de lista', { valor: p.precio_lista, nota: 'Vacío: se calcula solo, con el costo y el margen de la lista general.' });
      formulario({
        titulo: 'Precio de lista', accion: 'guardarPrecioLista', cuerpo: [parrafo(p.producto), precio.nodo],
        datos: function () {
          UI.falta((precio.valor() || null) === (p.precio_lista || null), 'Es el precio que ya tenía.');
          return { producto_id: p.id, precio_lista: precio.valor() === null ? '' : precio.valor() };
        },
        alGuardar: function () { alTerminar(); guardado('Listo: el precio de lista de ' + p.producto + (precio.valor() ? ' es ' + U.cop(precio.valor()) + '.' : ' se vuelve a calcular solo.'), p); }
      });
    }
    function unirCon(p, alTerminar) {
      var otro = UI.combo('¿Con cuál se une?', { items: todos.filter(function (x) { return x.activo && x.id !== p.id; }), texto: function (x) { return x.producto; }, detalle: function (x) { return x.categoria + ' · ' + tieneTxt(x); } });
      formulario({
        titulo: 'Unir con otro producto', texto: 'Unir', accion: 'unirProductos', cuerpo: [parrafo(p.producto + ' desaparece y sus equipos pasan al que elija. No se puede deshacer.'), h('div', { class: 'eqp-con-lista' }, otro.nodo)],
        datos: function () { UI.falta(!otro.valor(), 'Elija el producto que queda.'); return { id: otro.valor(), repetidos: [p.id] }; },
        alGuardar: function (d) { alTerminar(); guardado('Listo: todo quedó en ' + d.producto + '.', d); }
      });
    }

    // --- repetidos ---
    function pintarRepetidos(cont) {
      var l = repetidos(), no = descartados.leer(), ocultos = buscarRepetidos(todos).length - l.length;
      repintar = function () { tabs.ver('repetidos', true); };
      cont.appendChild(msg);
      if (!l.length) cont.appendChild(h('section', { class: 'card vacio' }, 'No se ven productos repetidos. Si encuentra dos que son el mismo, ábralo en la lista y toque "Unir con otro".'));
      else cont.appendChild(h('p', { class: 'nota' }, 'Estos nombres se parecen tanto que pueden ser el mismo producto. Elija cuál está bien escrito y los demás se unen con ese.'));
      var rejilla = cont.appendChild(h('div', { class: 'eqp-repetidos' }));
      l.forEach(function (g) {
        var k = descartados.clave(g), el = elegidos[k] || { queda: g[0].id, no: {} }, filas = h('div', { class: 'eqp-iguales', role: 'radiogroup', 'aria-label': 'Nombre correcto' }), nombre = 'eqp-queda-' + g[0].id; // no: los que no se unen
        function pintar() {
          U.vaciar(filas);
          g.forEach(function (p) {
            var r = h('input', { type: 'radio', name: nombre, checked: p.id === el.queda });
            r.addEventListener('change', function () { elegidos[k] = el; el.queda = p.id; el.no[p.id] = false; pintar(); });
            filas.appendChild(h('div', { class: 'eqp-igual' + (p.id === el.queda ? ' queda' : '') }, h('label', { class: 'check' }, r, dos(p.producto, tieneTxt(p))),
              p.id === el.queda ? U.sem('verde', 'Este queda') : g.length > 2 ? UI.casilla('Unir', !el.no[p.id], function (si) { elegidos[k] = el; el.no[p.id] = !si; }).nodo : h('small', null, 'Se une')));
          });
        }
        pintar();
        var b = UI.botonGuardar('Unir en uno', { accion: 'unirProductos', datos: function () {
          var reps = g.filter(function (p) { return p.id !== el.queda && !el.no[p.id]; }).map(function (p) { return p.id; });
          UI.falta(!reps.length, 'Marque al menos uno para unir.');
          return { id: el.queda, repetidos: reps };
        }, alGuardar: function (d) { guardado('Listo: todo quedó en ' + d.producto + '.'); } });
        rejilla.appendChild(h('section', { class: 'card pila', 'data-repetido': g[0].producto }, filas, b.mensajes, h('div', { class: 'acciones' }, b, boton('No son el mismo', function () { descartados.guardar(no.concat([k])); titulos(); tabs.ver('repetidos', true); }, '', 'distintos'))));
      });
      if (ocultos) cont.appendChild(h('div', null, boton('Mostrar los que dijo que no son el mismo (' + ocultos + ')', function () { descartados.guardar([]); titulos(); tabs.ver('repetidos', true); }, 'btn-peq')));
    }

    // --- equipos sin costo ---
    function pintarSinCosto(cont) {
      cont.appendChild(msg);
      var zona = cont.appendChild(h('div', { class: 'pila eqp-grupos' })), esta = costos;
      repintar = function pedir() { return UI.leer('listarSinCosto').then(function (l) {
        if (costos !== esta || !zona.isConnected) return; // mientras llegaba se cambió de pestaña o se volvió a pedir
        if (esta.poner && l.length) { esta.poner(l); return; }
        esta.nodo = h('div', { class: 'pila eqp-grupos' });
        armarSinCosto(ctx, l, esta, function (d) {
          var txt = d.guardados ? 'Listo: ' + (d.guardados === 1 ? 'un equipo quedó' : equiposTxt(d.guardados) + ' quedaron') + ' con su costo.' + (d.vendidos ? ' ' + (d.vendidos === 1 ? 'Uno ya estaba vendido' : U.entero(d.vendidos) + ' ya estaban vendidos') + ': la ganancia de su factura quedó actualizada.' : '') : '';
          decir(d.omitidos.length ? 'adv' : 'ok', [txt].concat(d.omitidos.length ? ['No se guardó: ' + d.omitidos.slice(0, 5).map(function (x) { return x.producto + ' (' + x.imei + '): ' + x.motivo; }).join(' · ') + '.'] : []).filter(Boolean).join(' '));
          costos.escrito = {};
          return refrescar();
        }, function (e) { ficha(ctx, e, { alCambiar: refrescar }); });
        U.vaciar(zona).appendChild(esta.nodo);
      }, function (e) { if (esta.nodo) ctx.avisar('error', e.message); else noLlego(zona, e, pedir); }); };
      if (costos.nodo) { zona.appendChild(costos.nodo); return; } // al volver a la pestaña sigue lo que ya se había escrito
      zona.appendChild(h('div', { class: 'card vacio' }, 'Cargando…'));
      espera = repintar();
    }

    return traer().then(function () {
      var root = U.vaciar(ctx.root);
      root.classList.add('eqp');
      ctx.alSalir(function () { root.classList.remove('eqp'); });
      tabs = UI.pestanas([{ id: 'productos', texto: 'Productos', pintar: function (c) { if (tabs) pintarProductos(c); } }, { id: 'sincosto', texto: 'Equipos sin costo', pintar: pintarSinCosto }, { id: 'repetidos', texto: 'Repetidos', pintar: pintarRepetidos }],
        { actual: ctx.params.ver || 'productos', alCambiar: function () { U.vaciar(msg); } });
      root.appendChild(tabs.nodo);
      titulos();
      if (tabs.actual() === 'productos') tabs.ver('productos', true); // la primera vez aún no existía `tabs` para sus botones
      ctx.releer = alDia;
      return espera;
    }, function (e) { P.fallo(ctx, e); });
  };

  /**
   * Costos que faltan, agrupados por producto. Lo escrito vive en vista.escrito y no en las tarjetas: no se pierde al buscar,
   * al abrir una ficha ni al volver a pedir la lista; se olvida al guardarlo.
   * vista: {nodo, texto, filtro, escrito: {producto_id: {moneda, costo, tasa, uno: {equipo_id: costo}, equipos}}, buscar(t), poner(lista)}; alGuardar(respuesta); verFicha(equipo)
   */
  function armarSinCosto(ctx, lista, vista, alGuardar, verFicha) {
    var grupos = [], falta = {}, ver = POR_TANDA, chips = h('div'), zona = h('div', { class: 'pila' }), resumen = h('span'), msg = h('div', { class: 'mensajes' }); // falta: {equipo_id: producto_id} de los que siguen pendientes en lo último que se leyó
    vista.poner = null;
    if (!lista.length) { vista.nodo.appendChild(h('section', { class: 'card vacio' }, 'Todos los equipos tienen su costo. No hay nada pendiente.')); return; }
    /** Los productos de la lista. El que sigue igual conserva su tarjeta. */
    function agrupar() {
      var porId = {}, antes = {}, cursor = document.activeElement;
      grupos.forEach(function (g) { antes[g.id] = g; });
      grupos = []; falta = {};
      lista.forEach(function (e) {
        var k = falta[e.id] = e.producto_id, g = porId[k];
        if (!g) {
          g = porId[k] = { id: k, producto: e.producto, familia: [e.categoria, UI.norm(e.modelo), UI.norm(e.capacidad)].join('|'), equipos: [], nodo: null, dato: vista.escrito[k] = vista.escrito[k] || { moneda: 'COP', costo: null, tasa: null, uno: {} } };
          grupos.push(g);
        }
        g.equipos.push(e);
      });
      grupos.forEach(function (g) { // lo que ya escribió es de los equipos que veía: ahí no entra el que acaba de llegar (sale al guardar, pendiente) y se va el que ya tiene su costo, puesto en su ficha o en otro aparato
        var x = antes[g.id], d = g.dato, quedan = (d.equipos || []).filter(function (e) { return pendiente(g, e); });
        if (!quedan.length) { d.costo = null; d.uno = {}; } // no queda ninguno de esos: lo escrito no es para los que llegaron
        else if (x && x.nodo && x.nodo.contains(cursor) && cursor.tagName === 'INPUT') g.equipos = d.equipos; // el número puede ir por la mitad: la tarjeta no se vuelve a armar, y al que ya tiene costo no se le cuenta
        else if (escrito(g)) g.equipos = quedan;
        d.equipos = g.equipos;
      });
      grupos.forEach(function (g) { var d = g.dato, u = d.uno[g.equipos[0].id]; if (g.equipos.length === 1 && u) { d.costo = u; d.uno = {}; } }); // quedó uno solo: ya no hay "costos distintos"
      grupos = grupos.map(function (g) { var x = antes[g.id]; return x && JSON.stringify(x.equipos) === JSON.stringify(g.equipos) ? x : g; });
    }
    agrupar();

    function vendido(e) { return e.estado === 'vendido'; }
    function enUsdt(g) { return g.dato.moneda === 'USDT'; }
    function pendiente(g, e) { return falta[e.id] === g.id; }
    /** Costo escrito de un equipo: el suyo o, si no tiene, el de todo el grupo. null = nada escrito, o ya no le falta. */
    function valorDe(g, e) { var u = g.dato.uno[e.id]; return !pendiente(g, e) ? null : u === undefined || u === null ? g.dato.costo : u; }
    function escrito(g) { return g.equipos.some(function (e) { return valorDe(g, e) !== null; }); }
    /** Otros colores del mismo modelo que todavía no tienen nada escrito. */
    function hermanos(g) { return grupos.filter(function (x) { return x !== g && x.familia === g.familia && !escrito(x); }); }
    /** [{ids, costo_cop} o {ids, costo_usdt, tasa}]: los del mismo valor van juntos. */
    function lotes(g) {
      var porValor = {}, t = g.dato.tasa;
      g.equipos.forEach(function (e) {
        var v = valorDe(g, e);
        if (v === null) return;
        UI.falta(!v, 'Escriba un costo mayor que cero en ' + g.producto + '.');
        UI.falta(enUsdt(g) && !t, 'Escriba la tasa a la que se compró ' + g.producto + '.');
        (porValor[v] = porValor[v] || (enUsdt(g) ? { ids: [], costo_usdt: v, tasa: t } : { ids: [], costo_cop: v })).ids.push(e.id);
      });
      return Object.keys(porValor).map(function (v) { return porValor[v]; });
    }
    function total() {
      var t = { n: 0, cop: 0 };
      grupos.forEach(function (g) { g.equipos.forEach(function (e) { var v = valorDe(g, e); if (v) { t.n++; t.cop += enUsdt(g) ? v * (g.dato.tasa || 0) : v; } }); });
      return t;
    }

    function tarjetaCosto(g) {
      var d = g.dato, n = g.equipos.length, uno = {}, cuantos = h('small');
      var costo = UI.campoDinero(n > 1 ? 'Costo de cada uno' : 'Costo', { moneda: d.moneda, valor: d.costo, alCambiar: function (v) { d.costo = v; cambio(); } });
      var tasa = UI.campoDinero('Tasa a la que se compró', { decimales: 2, valor: d.tasa, alCambiar: function (v) { d.tasa = v; cambio(); } });
      costo.input.setAttribute('aria-label', 'Costo de ' + g.producto);
      var seg = UI.segmento('Moneda de ' + g.producto, [{ id: 'COP', texto: 'Pesos' }, { id: 'USDT', texto: 'USDT' }], { valor: d.moneda, alCambiar: function (m) {
        d.moneda = m; d.costo = null; d.uno = {}; // un valor en pesos no sirve como USDT
        escribir(); costo.input.focus();
        // Llega un momento después: se pone solo la tasa, sin tocar el costo que ya se está escribiendo
        if (m === 'USDT' && d.tasa === null) UI.tasa().then(function (t) { if (d.tasa === null) { Compras.proponer(tasa, t.valor); d.tasa = tasa.valor(); cambio(); } }, function () { /* se escribe a mano */ });
      } });
      var otros = boton('', function () { hermanos(g).forEach(function (x) { x.dato.moneda = d.moneda; x.dato.costo = d.costo; x.dato.tasa = d.tasa; if (x.nodo) x.escribir(); }); cambio(); }, 'btn-peq', 'otros');
      var detalle = h('details', { class: 'eqp-uno' }, h('summary', null, n > 1 ? 'Ver los ' + n + ' o poner costos distintos' : 'Ver el equipo'));
      function abrirDetalle() { if (detalle.children.length < 2) detalle.appendChild(renglones()); }
      detalle.addEventListener('toggle', function () { if (detalle.open) abrirDetalle(); });
      function renglones() {
        return h('div', { class: 'eqp-renglones' }, g.equipos.map(function (e) {
          if (n > 1) uno[e.id] = UI.campoDinero('', { moneda: d.moneda, valor: d.uno[e.id], etiquetaAria: 'Costo del equipo ' + e.imei, ejemplo: 'El mismo', alCambiar: function (v) { d.uno[e.id] = v; cambio(); } });
          return h('div', { class: 'eqp-renglon' }, h('button', { type: 'button', class: 'btn-enlace', onClick: function () { verFicha(e); } }, e.imei),
            renglon(vendido(e) ? [colorAparte(e), 'Vendido' + (e.venta_cliente ? ' a ' + e.venta_cliente : ''), e.venta_numero ? 'factura ' + e.venta_numero : ''] : [colorAparte(e), e.bodega, e.estado === 'disponible' ? '' : U.estadoTxt(e.estado), e.fecha_ingreso ? 'ingresó ' + U.fecha(e.fecha_ingreso) : '']), n > 1 ? uno[e.id].nodo : null);
        }));
      }
      /** Pone en los campos lo que hay en `d`. */
      function escribir() {
        seg.poner(d.moneda); costo.moneda(d.moneda); costo.poner(d.costo); tasa.poner(d.tasa);
        Object.keys(uno).forEach(function (id) { uno[id].moneda(d.moneda); uno[id].poner(d.uno[id]); });
        cambio();
      }
      function cambio() { grupos.forEach(function (x) { if (x.nodo && x.familia === g.familia) x.refrescar(); }); contar(); }
      g.escribir = escribir;
      g.refrescar = function () {
        var l = d.costo ? hermanos(g) : [], hay = g.equipos.filter(function (e) { return pendiente(g, e); }), nv = hay.filter(vendido).length;
        cuantos.textContent = equiposTxt(hay.length) + (!nv ? '' : nv === hay.length ? (nv === 1 ? ', ya vendido' : ', ya vendidos') : ', ' + son(nv, 'ya vendido', 'ya vendidos'));
        mostrar(tasa.nodo, enUsdt(g));
        costo.nota(enUsdt(g) && d.costo && d.tasa ? '= ' + U.cop(d.costo * d.tasa) : '');
        mostrar(otros, l.length);
        otros.textContent = 'Poner este costo también en ' + (l.length === 1 ? l[0].producto : l.length + ' colores más');
      };
      if (g.equipos.some(function (e) { return d.uno[e.id]; })) { abrirDetalle(); detalle.open = true; }
      g.nodo = h('section', { class: 'card eqp-grupo', 'data-grupo': g.producto }, h('div', { class: 'eqp-grupo-tit' }, h('b', null, g.producto), cuantos),
        h('div', { class: 'eqp-grupo-costo' }, seg.nodo, costo.nodo, tasa.nodo), otros, detalle);
      g.refrescar();
      return g.nodo;
    }

    function contar() { var t = total(); resumen.textContent = t.n ? equiposTxt(t.n) + ' con costo escrito · ' + U.cop(t.cop) : 'Escriba los costos que sepa. Los demás pueden quedar para después.'; guardar.disabled = !t.n; }
    var guardar = UI.botonGuardar('Guardar costos', {
      accion: 'guardarCosto', msg: msg, datos: function () { return { lotes: grupos.reduce(function (l, g) { return l.concat(lotes(g)); }, []) }; },
      antes: function (d) { // un cero de menos es el error más fácil al escribir en el celular
        var bajos = d.lotes.filter(function (l) { return (l.costo_cop || l.costo_usdt * l.tasa) < 20000; }).map(function (l) { return U.cop(l.costo_cop || l.costo_usdt * l.tasa); });
        return bajos.length ? U.confirmar('Revise los costos', 'Hay costos muy bajos: ' + bajos.slice(0, 5).join(', ') + '. ¿Están bien?', 'Sí, están bien') : true;
      },
      alGuardar: alGuardar
    });
    var bus = UI.buscador('Buscar por modelo, color, IMEI o cliente', function (t) { vista.texto = t; ver = POR_TANDA; pintar(); });
    bus.input.value = vista.texto;
    vista.buscar = function (t) { vista.texto = bus.input.value = t; vista.filtro = ''; ver = POR_TANDA; pintar(); };
    vista.poner = function (l) {
      lista = l; agrupar();
      grupos.forEach(function (g) { if (g.nodo) g.refrescar(); });
      pintar();
    };
    function pintar() {
      tit.querySelector('h2').textContent = equiposTxt(lista.length) + ' sin costo';
      var cats = {}, nv = lista.filter(vendido).length, pasa = function (e) { return !vista.filtro || (vista.filtro === '__vendidos' ? vendido(e) : e.categoria === vista.filtro); };
      if (!lista.some(pasa)) vista.filtro = '';
      lista.forEach(function (e) { cats[e.categoria] = (cats[e.categoria] || 0) + 1; });
      U.vaciar(chips).appendChild(filtros('Filtrar', [{ id: '', texto: 'Todos', n: lista.length }, { id: '__vendidos', texto: 'Ya vendidos', n: nv }].concat(Object.keys(cats).length > 1 ? Object.keys(cats).map(function (c) { return { id: c, texto: c, n: cats[c] }; }) : []), vista.filtro, function (id) { vista.filtro = id; ver = POR_TANDA; pintar(); }));
      var fil = grupos.filter(function (g) { return g.equipos.some(function (e) { return pasa(e) && coincide(vista.texto, [e.producto, e.color, e.bodega, e.venta_cliente, e.venta_numero], [e.imei, e.imei2, e.serie]); }); });
      // Se quitan solo las que sobran: sacar y volver a poner la tarjeta en la que se está escribiendo le quitaría el cursor
      var van = fil.slice(0, ver).map(function (g) { return g.nodo || tarjetaCosto(g); });
      Array.prototype.slice.call(zona.children).forEach(function (x) { if (van.indexOf(x) < 0) zona.removeChild(x); });
      van.forEach(function (x, i) { if (zona.children[i] !== x) zona.insertBefore(x, zona.children[i] || null); });
      if (!fil.length) zona.appendChild(h('section', { class: 'card vacio' }, 'Ningún equipo coincide. Cambie la búsqueda o el filtro.'));
      if (fil.length > ver) zona.appendChild(verMas(fil.length - ver, function () { ver += POR_TANDA; pintar(); }));
      contar();
    }
    var tit = P.titulo('', 'equipos_sin_costo', function () {
      return [{ nombre: 'Sin costo', encabezados: ['Producto', 'IMEI / serie', 'Estado', 'Ubicación', 'Ingreso', 'Factura', 'Cliente'], filas: lista.map(function (e) { return [e.producto, String(e.imei), U.estadoTxt(e.estado), e.bodega, e.fecha_ingreso || '', e.venta_numero, e.venta_cliente]; }) }];
    });
    vista.nodo.appendChild(h('section', { class: 'card pila' }, tit, h('p', { class: 'nota' }, 'Mientras falte el costo no se sabe la ganancia ni el precio mínimo. Escriba lo que le costó cada equipo, con el transporte incluido.'), bus.nodo, chips));
    vista.nodo.appendChild(zona);
    vista.nodo.appendChild(h('div', { class: 'eqp-pie' }, msg, UI.barraTotal(resumen, guardar)));
    pintar();
  }

  /** Ficha del equipo al que se le hizo un arreglo, por el id del arreglo: así lo conocen Bancos y Gastos. o: lo mismo que en ficha. */
  function deArreglo(ctx, id, o) {
    return UI.leer('listarReparaciones', {}).then(function (d) {
      var r = d.reparaciones.filter(function (x) { return x.id === id; })[0];
      if (r) ficha(ctx, { id: r.equipo_id, imei: r.imei, producto: r.producto }, o); else ctx.ir('inventario', 'servicio', { tab: 'historial' });
    }, function (e) { ctx.avisar('error', e.message); });
  }

  window.Equipos = { ficha: ficha, repetidos: buscarRepetidos, deArreglo: deArreglo, baja: formBaja };
})();
