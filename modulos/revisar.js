/* JOTA · Control › Revisar datos (solo administrador): dice si todo lo guardado cuadra y, si no, qué es, qué hacer y dónde se arregla. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S;

  function cosas(n) { return n === 1 ? '1 cosa' : n.toLocaleString('es-CO') + ' cosas'; }
  /** ['5 equipos', '1 factura', '3 gastos'] → '5 equipos, 1 factura y 3 gastos'. */
  function frase(l) { return l.length > 1 ? l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1] : l.join(''); }

  /** Abre lo que no cuadra en su ventana, o va a su pantalla. alCambiar se llama si algo cambió en la ventana. */
  function abrir(ctx, p, alCambiar) {
    if (p.ruta) { ctx.ir(p.ruta.sec, p.ruta.op, p.ruta.params); return; }
    var o = { alCambiar: alCambiar }, id = p.abrir.id;
    if (p.abrir.tipo === 'factura') Facturas.abrir(ctx, id, o);
    else if (p.abrir.tipo === 'abono') Abonos.abrir(ctx, id, o);
    else if (p.abrir.tipo === 'devolucion') Abonos.verDevolucion(ctx, id, o);
    else if (p.abrir.tipo === 'gasto') Gastos.abrir(ctx, id, o);
    else if (p.abrir.tipo === 'deuda') Compras.deuda(ctx, id, { titulo: 'Deuda', alCambiar: function (texto) { if (texto) ctx.avisar('ok', texto); alCambiar(); } });
    else Equipos.ficha(ctx, { id: id }, o);
  }

  /** Antes de guardar, el servidor dice exactamente qué va a cambiar y se confirma. Si el equipo puede estar en varias bodegas, primero se pregunta en cuál. */
  function botonArreglar(p, msg, alGuardar) {
    var a = p.arreglo;
    function datos() { var d = { tipo: a.tipo, id: a.id }; if (a.tabla) d.tabla = a.tabla; return d; }
    if (!a.pide_bodega) return UI.botonGuardar('Arreglar', { accion: 'arreglarDato', msg: msg, clase: 'btn-peq btn-pri', datos: datos, alGuardar: alGuardar });
    return h('button', { type: 'button', class: 'btn btn-peq btn-pri', onClick: function () {
      var lista = { vacio: 'Cargando las bodegas…' }, campo = UI.campoLista('¿En qué bodega está?', [], lista);
      var m = UI.formulario({
        titulo: 'Arreglar', texto: 'Arreglar', accion: 'arreglarDato', cuerpo: [h('p', { style: 'margin:0;line-height:1.5' }, p.texto), campo.nodo],
        datos: function () { UI.falta(!campo.valor(), 'Elija en qué bodega está el equipo.'); var d = datos(); d.bodega_id = campo.valor(); return d; }, alGuardar: alGuardar
      });
      P.bodegas().then(function (l) {
        lista.vacio = 'Elija…';
        campo.opciones(l.filter(function (b) { return !P.esConsig(b); }).map(function (b) { return { id: b.id, texto: b.nombre }; }), a.bodega_id || '');
      }, function (e) { U.vaciar(m.mensajes).appendChild(U.aviso('error', e.message)); });
    } }, 'Arreglar');
  }

  function hojas(r) {
    return [{ nombre: 'Por revisar', encabezados: ['Dónde', 'Qué no cuadra', 'Qué hacer', 'La app lo arregla'], filas: r.problemas.map(function (p) { return [p.grupo, p.texto, p.que_hacer, p.arreglo ? 'Sí' : 'No']; }) }];
  }

  S.revisar = function (ctx) {
    var root = U.vaciar(ctx.root), msg = h('div', { class: 'mensajes' }), arriba = h('div', { 'aria-live': 'polite' }), lista = h('div', { class: 'pila', style: 'gap:16px' }), res = h('div', { class: 'pila', style: 'gap:16px' }, arriba, lista), turno = 0;
    var btn = h('button', { type: 'button', class: 'btn btn-pri', 'data-revisar': '1', onClick: function () { ctx.limpiarAvisos(); revisar(); } }, 'Revisar ahora');
    root.appendChild(h('section', { class: 'card pila' },
      h('p', { style: 'margin:0;line-height:1.5' }, 'La app compara todo lo guardado: que cada equipo esté en un solo lugar, que las facturas cuadren con sus abonos y que cada pago esté en la caja.'),
      h('p', { class: 'nota' }, 'También lo hace sola cada madrugada y, si algo no cuadra, le avisa en Inicio.'),
      h('div', { class: 'acciones' }, btn), msg));
    root.appendChild(res);

    /** Con una lista en pantalla no se borra mientras llega la nueva: así no se pierde por dónde iba. */
    function revisar() {
      var mio = ++turno, habia = !!lista.firstChild;
      btn.disabled = true; btn.textContent = 'Revisando…';
      U.vaciar(msg);
      if (habia) res.classList.add('rev-espera');
      else U.vaciar(arriba).appendChild(h('div', { class: 'card rev-res', 'data-estado': 'revisando' }, h('span', { class: 'rev-giro', 'aria-hidden': 'true' }), h('div', null, h('h2', null, 'Revisando…'), h('p', null, 'Tarda unos segundos.'))));
      return API.llamar('revisarDatos').then(function (r) { if (mio === turno) mostrar(r); }, function (e) {
        if (mio !== turno) return;
        if (!habia) U.vaciar(arriba);
        msg.appendChild(U.aviso('error', e.message));
      }).then(function () {
        if (mio !== turno) return;
        res.classList.remove('rev-espera'); btn.disabled = false; btn.textContent = 'Revisar ahora';
      });
    }

    function resultado(bien, titulo, r, mas) {
      return h('section', { class: 'card rev-res ' + (bien ? 'bien' : 'mal'), 'data-estado': bien ? 'bien' : 'mal' }, h('span', { class: 'rev-icono', 'aria-hidden': 'true' }, bien ? '✓' : '!'),
        h('div', null, h('h2', null, titulo), h('p', null, r.revisado.length ? 'Se revisaron ' + frase(r.revisado) + '.' : 'Todavía no hay nada registrado.'), h('p', { class: 'nota' }, U.fecha(r.fecha)), mas || null));
    }

    function mostrar(r) {
      U.vaciar(arriba); U.vaciar(lista);
      if (!r.total) { arriba.appendChild(resultado(true, 'Todo cuadra', r)); return; }
      arriba.appendChild(resultado(false, 'Hay ' + cosas(r.total) + ' por revisar', r, h('div', { class: 'acciones' }, P.btnExportar('revision', function () { return hojas(r); }))));
      if (r.total > r.problemas.length) lista.appendChild(U.aviso('info', 'Aquí están las primeras ' + r.problemas.length + '. Cuando las corrija, revise otra vez y salen las que siguen.'));
      var grupos = [];
      r.problemas.forEach(function (p) { var g = grupos[grupos.length - 1]; if (!g || g.nombre !== p.grupo) grupos.push(g = { nombre: p.grupo, lista: [] }); g.lista.push(p); });
      grupos.forEach(function (g) {
        lista.appendChild(h('section', { class: 'card', 'data-grupo': g.nombre }, h('h2', null, g.nombre + ' (' + g.lista.length + ')'), h('ul', { class: 'rev-lista' }, g.lista.map(problema))));
      });
    }

    function problema(p) {
      var m = h('div', { class: 'mensajes' }), arreglar = p.arreglo ? botonArreglar(p, m, function () { ctx.avisar('ok', 'Arreglado.'); revisar(); }) : null;
      if (arreglar) { arreglar.setAttribute('data-accion', 'arreglar'); arreglar.setAttribute('aria-label', 'Arreglar: ' + p.texto); }
      return h('li', null, h('div', { class: 'rev-que' }, h('p', null, p.texto), h('p', null, p.que_hacer), m),
        h('div', { class: 'acciones' }, p.abrir || p.ruta ? h('button', { type: 'button', class: 'btn btn-peq', 'data-accion': 'abrir', 'aria-label': 'Abrir: ' + p.texto, onClick: function () { abrir(ctx, p, revisar); } }, 'Abrir') : null, arreglar));
    }

    if (ctx.params.ya) revisar();
    return Promise.resolve();
  };
})();
