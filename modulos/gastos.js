/* JOTA · gastos y categorías (window.Gastos). Todo es solo del administrador: el asistente no llega a estas pantallas ni a la ventana de registrar.
 * Uno que todavía no se ha pagado va con su deuda de Compras › Por pagar (g.pago): se paga, se corrige y se anula en las ventanas de Compras.
 * finanzas/gastos acepta: ?nuevo=1 (abre la ventana) · ?g=GA-… (abre ese gasto) · ?revisar=1 (los que faltan por clasificar) · ?falta=1 (los que faltan por pagar) ·
 * ?tipo=(semana|mes|anio|periodo)&desde=&hasta=&clase=&categoria=&cuenta= (lista ya filtrada; la pantalla la va escribiendo para que "atrás" vuelva a lo mismo). */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, POR_TANDA = 50, SIN = '-', DEBE = 'debe'; // DEBE: en vez de la cuenta, "todavía no lo he pagado"

  /** Qué significa cada clase para la ganancia del negocio. */
  var CLASES = {
    operativo: { nombre: 'Operativo', que: 'Lo que cuesta tener el negocio andando: arriendo, nómina, domicilios. Baja la ganancia.' },
    financiero: { nombre: 'Financiero', que: 'Lo que cuesta la plata: intereses, 4x1000 y comisiones. Baja la ganancia.' },
    personal_socio: { nombre: 'Personal / socio', que: 'Plata que sale para el dueño o para algo que no es del negocio. No baja la ganancia: se muestra aparte.' },
    inversion_local: { nombre: 'Inversión en el local', que: 'Arreglos, muebles y equipos del local. No baja la ganancia: se muestra aparte.' }
  };
  /** Lo que causó un gasto de la app: por quien lo creó o, en un 4x1000, por la salida que lo pagó. [botón, abrir(ctx, id de lo que lo causó, gasto)] */
  var DONDE = {
    interes: ['Ver el pago', verPagoPrestamo], pagos_prestamo: ['Ver el pago', verPagoPrestamo],
    pagos_proveedor: ['Ver el pago', function (ctx, id) { ctx.ir('compras', 'porpagar', { pago: id }); }],
    devoluciones: ['Ver la devolución', function (ctx, id) { Abonos.verDevolucion(ctx, id, { alCambiar: ctx.recargar }); }],
    reparaciones: ['Ver el equipo', function (ctx, id) { Equipos.deArreglo(ctx, id, { alCambiar: ctx.recargar }); }],
    baja: ['Ver el equipo', function (ctx, id) { Equipos.ficha(ctx, { id: id }, { alCambiar: ctx.recargar }); }],
    ajuste: ['Ir a Bancos y caja', function (ctx, id, g) { ctx.ir('finanzas', 'bancos', { c: g.cuenta_id, desde: g.fecha, hasta: g.fecha }); }]
  };
  function verPagoPrestamo(ctx, id) { ctx.ir('finanzas', 'plan', { pago: id }); }
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function leerListas() { return UI.leer('listarCategorias', { incluir_inactivas: true }); }
  function nGastos(n) { return U.entero(n) + (n === 1 ? ' gasto' : ' gastos'); }
  /** "de diciembre de 2026" · "del año 2026" · "de la semana del 14 dic al 20 dic 2026" · "del 1 nov al 20 dic 2026" */
  function delPeriodo(r) { return r.tipo === 'mes' ? 'de ' + r.texto : r.tipo === 'anio' ? 'del ' + r.texto : r.tipo === 'semana' ? 'de la ' + r.texto : r.texto; }
  function alSalir(ctx, f) { if (ctx.alSalir) ctx.alSalir(f); }
  function suma(l) { return l.reduce(function (s, g) { return s + g.valor; }, 0); }
  function monto(g) { return UI.dinero(g.monto_moneda, g.moneda); }
  /** "Domicilio por $ 25.000 de Efectivo" · "Arriendo por $ 500.000, por pagar a PROVEEDOR UNO" */
  function frase(g) { return g.descripcion + ' por ' + monto(g) + (g.pago ? ', ' + g.pago.texto.toLowerCase() + (g.pago.proveedor ? ' a ' + g.pago.proveedor : '') : g.cuenta_id ? ' de ' + g.cuenta : ' (sin cuenta)'); }
  function falta(g) { return !!g.pago && g.pago.pendiente > 0; }
  function vencido(g) { return falta(g) && !!g.pago.vence && g.pago.vence < U.hoyISO(); }
  /**
   * Si la red se cae cuando el servidor ya guardó y, antes de repetir, se cambia algo, lo que quedó es lo de antes: hay que guardar otra vez.
   * anotar(datos): lo que se manda · pendiente(repetida): ¿quedó sin guardar un cambio?
   */
  function envios() {
    var l = [];
    return {
      anotar: function (d) { l.push(JSON.stringify(d)); return d; },
      pendiente: function (repetida) { var si = !!repetida && l.some(function (t) { return t !== l[0]; }); l = []; return si; }
    };
  }
  /** Con qué se vuelve a registrar un gasto hoy. Si dice el mes ("Arriendo de noviembre"), se cambia por el de hoy. */
  function paraRepetir(g) {
    var hoy = U.hoyISO(), de = g.fecha ? MESES[+g.fecha.slice(5, 7) - 1] : '', a = MESES[+hoy.slice(5, 7) - 1];
    var texto = de && de !== a ? g.descripcion.replace(new RegExp('(^|[^a-záéíóúñ])(' + de + ')(?![a-záéíóúñ])', 'i'), function (t, antes, mes) {
      return antes + (mes === mes.toUpperCase() ? a.toUpperCase() : mes === de ? a : a.charAt(0).toUpperCase() + a.slice(1)); // como estaba escrito
    }) : g.descripcion;
    // los de la carga inicial no decían de qué cuenta salieron: al repetirlos hay que elegirla. El 4x1000 lo decide la cuenta, como en cualquiera nuevo
    return {
      fecha: hoy, descripcion: texto, categoria_id: g.categoria_id, monto_moneda: g.monto_moneda, moneda: g.moneda, cuenta_id: g.pago ? DEBE : g.cuenta_id || (g.origen === 'migracion' ? null : ''),
      proveedor_id: g.pago ? g.pago.proveedor_id : ''
    };
  }
  /** El signo pesos y la palabra USDT no se separan de su número al partir el renglón (el servidor los escribe pegados: aquí quedan iguales). */
  function pegar(t) { return String(t || '').replace(/\$ ?(?=\d)/g, '$\u00a0').replace(/(\d) USDT/g, '$1\u00a0USDT'); }
  function aviso(tipo, texto, botones) {
    return h('div', { class: 'aviso ' + tipo + ' gas-aviso', role: tipo === 'error' ? 'alert' : 'status' }, h('span', null, pegar(texto)), botones && botones.length ? h('span', { class: 'gas-aviso-b' }, botones) : null);
  }
  /** Mensajes de una pantalla. Quedan a la vista unos segundos aunque se esté más abajo en la lista: así no hay que subir ni se pierde el lugar. */
  function zonaMensajes() {
    var nodo = h('div', { class: 'mensajes gas-msg', 'aria-live': 'polite' }), reloj = null;
    return {
      nodo: nodo,
      decir: function (tipo, texto, botones) {
        U.vaciar(nodo).appendChild(aviso(tipo, texto, botones));
        (botones || []).forEach(function (b) { if (b.mensajes) nodo.appendChild(b.mensajes); }); // donde ese botón muestra sus errores
        nodo.classList.add('gas-flota'); clearTimeout(reloj);
        reloj = setTimeout(function () { nodo.classList.remove('gas-flota'); }, 9000);
      },
      sumar: function (tipo, texto, botones) { nodo.appendChild(aviso(tipo, texto, botones)); }
    };
  }
  /** Botones siempre a la vista y los errores justo encima: en el celular el formulario puede ser más alto que la pantalla. */
  function pieFijo(m, botones) {
    m.dlg.classList.add('gas-dlg');
    U.vaciar(m.pie).appendChild(m.mensajes);
    botones.forEach(function (b) { m.pie.appendChild(b); });
  }
  /** Corta con un mensaje si falta algo y deja el cursor donde hay que escribir. */
  function exigir(falta, texto, campo) { if (falta && campo) campo.focus(); UI.falta(falta, texto); }
  /** Un botón dentro de una fila que también se toca: la tecla Entrar no debe abrir además la fila. */
  function enFila(e) { e.stopPropagation(); }
  function boton(texto, clic, clase, extra) { return h('button', Object.assign({ type: 'button', class: 'btn ' + (clase || ''), onClick: clic }, extra || {}), texto); }

  // ---------- categorías: elegir y crear ----------
  /** Activas, primero las que más se usan; al final las que llena la app y la de "revisar". `ademas`: id de una desactivada que también debe salir (la que ya tenía el gasto). */
  function elegibles(cats, ademas) {
    function alFinal(c) { return c.sistema || /revisar/i.test(c.nombre) ? 1 : 0; }
    return cats.filter(function (c) { return c.activa || c.id === ademas; }).sort(function (a, b) { return alFinal(a) - alFinal(b) || b.gastos - a.gastos || a.nombre.localeCompare(b.nombre, 'es'); });
  }
  function comboCategoria(ctx, etiqueta, items, o) {
    return UI.combo(etiqueta, {
      items: items, valor: o.valor, vacio: 'Busque o elija…', alElegir: o.alElegir, detalle: function (c) { return c.clase_nombre; },
      crear: function (texto) { return new Promise(function (listo) { ventanaCategoria(ctx, { nombre: texto, clase: 'operativo' }, { alGuardar: listo, alDejar: function () { listo(null); } }); }); },
      crearTexto: function (t) { return t ? 'Crear la categoría "' + t + '"' : 'Crear otra categoría'; }
    });
  }
  function exigirCategoria(cat) {
    var escrita = cat.input.value.trim();
    exigir(!cat.valor(), escrita ? 'La categoría "' + escrita + '" no existe todavía: elija una de la lista o toque "Crear la categoría".' : 'Elija la categoría.', cat.input);
    return cat.valor();
  }
  /** Opciones de un <select> agrupadas por clase. */
  function gruposCategorias(cats, conClase) {
    return Object.keys(CLASES).map(function (k) {
      var l = cats.filter(function (c) { return c.clase === k; });
      return l.length || conClase ? h('optgroup', { label: CLASES[k].nombre }, conClase ? h('option', { value: 'clase:' + k }, 'Todo: ' + CLASES[k].nombre.toLowerCase()) : null, l.map(function (c) { return h('option', { value: c.id }, c.nombre); })) : null;
    });
  }
  var nClase = 0;
  function campoClase(valor, fija) {
    var actual = valor || '', grupo = 'gas-clase-' + (++nClase);
    return {
      nodo: h('fieldset', { class: 'gas-clases' }, h('legend', null, 'Clase'), Object.keys(CLASES).filter(function (k) { return !fija || k === actual; }).map(function (k) {
        return h('label', { class: 'gas-clase' }, h('input', { type: 'radio', name: grupo, value: k, checked: k === actual, onChange: function () { actual = k; } }), h('span', null, h('b', null, CLASES[k].nombre), h('small', null, CLASES[k].que)));
      })),
      valor: function () { return actual; }
    };
  }
  /** Crear o cambiar una categoría. o: {alGuardar(categoria), alDejar() (se cerró sin guardar), pie(ventana) → botones de la izquierda, cuerpo: nodos extra} */
  function ventanaCategoria(ctx, c, o) {
    var nombre = UI.campoTexto('Nombre', { valor: c.nombre || '', max: 60, ejemplo: 'Ej.: Parqueadero' }), clase = campoClase(c.clase, c.sistema);
    var m = UI.formulario({
      titulo: c.id ? 'Corregir categoría' : 'Nueva categoría', texto: c.id ? 'Guardar' : 'Crear categoría', accion: 'guardarCategoria', propia: !c.id,
      cuerpo: [nombre.nodo, c.sistema ? h('p', { class: 'nota' }, 'La usa la app para ' + c.uso + ': puede cambiarle el nombre, pero no la clase, y no se elimina.') : null, clase.nodo].concat(o.cuerpo || []),
      datos: function () {
        exigir(!nombre.valor(), 'Escriba el nombre de la categoría.', nombre.input); UI.falta(!clase.valor(), 'Elija la clase.');
        var d = { nombre: nombre.valor(), clase: clase.valor() }; if (c.id) d.id = c.id; return d;
      },
      alGuardar: o.alGuardar, alCerrar: function (v) { if (v !== true && o.alDejar) o.alDejar(); }
    });
    pieFijo(m, (o.pie ? o.pie(m) : [boton('Cancelar', function () { m.cerrar(); })]).concat([m.guardar]));
    nombre.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); m.guardar.click(); } });
    if (!c.id) { nombre.input.focus(); nombre.input.setSelectionRange(nombre.input.value.length, nombre.input.value.length); }
    alSalir(ctx, function () { m.cerrar(); });
    return m;
  }

  // ---------- registrar, repetir o corregir un gasto ----------
  /**
   * o: {gasto (el que se corrige), base (con qué empieza uno nuevo: {fecha, descripcion, categoria_id, monto_moneda, moneda, cuenta_id (o DEBE), proveedor_id}), titulo,
   *     salio (la plata ya salió de esa cuenta: no se ofrece dejarlo por pagar), alGuardar(gasto, eliminado) (con cada uno), alTerminar(guardados, corregido)
   *     (una vez, al cerrar), alEliminar(gasto), alRepetir(gasto), alCambiarDeuda(texto, botones) (abrirGasto)}
   * La ventana abre de una vez con el valor listo para escribir; las categorías y las cuentas llegan enseguida.
   */
  function ventanaGasto(ctx, o) {
    var g = o.gasto || null, b = g || o.base || {}, listas = null, cargando = false, guardados = [];
    var seguir = false, pideOtro = false, enEspera = null; // seguir: al guardar queda lista para otro · enEspera: el botón que se tocó antes de que llegaran las listas
    var mandado = envios(), ya = null; // ya: el que alcanzó a guardarse antes de que se cayera la red, si después se cambió algo
    var cuentaId = b.cuenta_id === undefined || b.cuenta_id === null ? null : b.cuenta_id; // null: falta elegir · '': sin cuenta · DEBE: todavía no se ha pagado
    var hecho = h('div', { class: 'mensajes', 'aria-live': 'polite' }), cambio = h('div', { class: 'gas-cambio' }), sugeridos = h('div', { class: 'gas-sug', role: 'group', 'aria-label': 'Lo que ha registrado antes' });
    var valor = UI.campoDinero('Valor', { valor: b.monto_moneda, moneda: b.moneda || 'COP', alCambiar: function () { U.vaciar(cambio); pintar(); } });
    valor.nodo.classList.add('gas-valor');
    var desc = UI.campoTexto('¿En qué se gastó?', { valor: b.descripcion || '', max: 200, ejemplo: 'Ej.: domicilio, arriendo de la bodega', alCambiar: function () { sugerir(); } });
    var zonaCat = h('div'), cat = null, zonaCuentas = h('div', { class: 'chips', role: 'group', 'aria-label': 'De qué cuenta salió' });
    var sinCuentas = h('span', { class: 'campo-nota oculto' }, 'Todavía no hay cuentas. Créelas en Finanzas › Medios de pago para que los gastos bajen su saldo.');
    var fecha = UI.campoFecha('Fecha', { valor: b.fecha, vacia: !!g, alCambiar: pintar });
    var tasa = UI.campoDinero('Tasa de ese día', { decimales: 2, valor: b.moneda === 'USDT' ? b.tasa : null, alCambiar: pintar, nota: 'Pesos por 1 USDT' });
    var gmf = UI.casilla('El banco cobra 4x1000', false, pintar);
    var resumen = h('p', { class: 'gas-resumen', role: 'status' });
    // si todavía no se ha pagado: a quién se le debe (la lista solo se pide si hace falta), para cuándo y en qué moneda
    var prov = null, provLlego = false, zonaProv = h('div'), vence = UI.campoFecha('¿Para cuándo? (opcional)', { vacia: true, futura: true });
    var moneda = UI.segmento('Moneda', [{ id: 'COP', texto: 'Pesos' }, { id: 'USDT', texto: 'USDT' }], { conEtiqueta: true, valor: b.moneda === 'USDT' ? 'USDT' : 'COP', alCambiar: function (x) { otraMoneda(valor.valor(), x === 'USDT'); pintar(); } });
    var tasaDebe = UI.campoDinero('Tasa de ese día (opcional)', { decimales: 2, nota: 'Vacía: se usa la que quedó guardada ese día.' });
    var zonaDebe = h('div', { class: 'gas-debe' }), cuando = h('div', { class: 'campos' }, vence.nodo, moneda.nodo); // vacía mientras no se elija esa opción
    tasa.nodo.classList.add('oculto'); gmf.nodo.classList.add('oculto'); // salen al elegir una cuenta que los use

    function cuentaDe(id) {
      if (!id || id === DEBE) return null;
      var c = ((listas && listas.cuentas) || []).filter(function (x) { return x.cuenta_id === id; })[0];
      return c || (id === b.cuenta_id ? { cuenta_id: id, cuenta: b.cuenta || 'Cuenta desactivada', moneda: b.moneda, gmf: false, desde: '', inactiva: true } : null);
    }
    function esUsdt(id) { var c = cuentaDe(id); return id === DEBE ? moneda.valor() === 'USDT' : !!c && c.moneda === 'USDT'; }
    /** La tasa de hoy ya se sabe; la de otro día la busca el servidor o la escribe quien registra. */
    function otroDia() { return !!fecha.valor() && fecha.valor() < U.hoyISO(); }
    /** ¿Se pregunta por el 4x1000? Si la cuenta lo cobra, o si este gasto ya lo había pagado. */
    function puedeGmf() { var c = cuentaDe(cuentaId); return !!c && c.moneda !== 'USDT' && (c.gmf || (cuentaId === b.cuenta_id && b.gmf_cop > 0)); }
    /** Al corregir en la misma cuenta se respeta lo que se había cobrado, salvo que el 4x1000 no hubiera podido salir: valor muy pequeño (100 en vez de 100.000) o sin salida en la caja. */
    function gmfInicial() {
      var c = cuentaDe(cuentaId), suya = g && cuentaId === g.cuenta_id && (g.gmf_cop > 0 || (g.gmf_cop === 0 && Math.round(g.monto_moneda * listas.gmf_4x1000) > 0));
      return suya ? g.gmf_cop > 0 : !!c && c.gmf;
    }

    function pintarCuentas() {
      U.vaciar(zonaCuentas);
      var l = listas.cuentas.slice(), suya = cuentaDe(b.cuenta_id);
      if (suya && suya.inactiva) l.push(suya);
      sinCuentas.classList.toggle('oculto', l.length > 0);
      l.map(function (c) { return [c.cuenta_id, c.cuenta + (c.inactiva ? ' (desactivada)' : '')]; }).concat([['', 'Sin cuenta']], o.salio ? [] : [[DEBE, 'Todavía no lo he pagado']]).forEach(function (x) {
        zonaCuentas.appendChild(h('button', { type: 'button', class: 'chip', 'data-cuenta': x[0] || SIN, 'aria-pressed': cuentaId === x[0] ? 'true' : 'false', onClick: function () { elegirCuenta(x[0]); } }, x[1]));
      });
    }
    function elegirCuenta(id) {
      if (id === cuentaId) return;
      if (id === DEBE) moneda.poner(esUsdt(cuentaId) ? 'USDT' : 'COP'); // lo ya escrito sigue en su moneda
      var era = esUsdt(cuentaId), es = esUsdt(id), v = valor.valor();
      cuentaId = id; gmf.poner(gmfInicial());
      if (es && !tasa.valor()) tasa.poner(listas.tasa);
      if (era !== es) otraMoneda(v, es);
      pintarCuentas(); pintar();
    }
    /**
     * Al pasar de pesos a USDT (o al revés) el número escrito ya no sirve: se borra y se propone el equivalente, para que nadie guarde 500.000 USDT.
     * Menos de mil no es un gasto en pesos: eran USDT y se dejan.
     */
    function otraMoneda(v, aUsdt) {
      var t = tasa.valor() || listas.tasa, n = aUsdt ? Math.round(v / t * 100) / 100 : Math.round(v * t);
      valor.moneda(aUsdt ? 'USDT' : 'COP'); U.vaciar(cambio);
      if (!v || (aUsdt && v < 1000)) return;
      valor.poner(null);
      cambio.appendChild(h('span', null, aUsdt ? 'Escriba cuántos USDT fueron. ' : 'Escriba el valor en pesos. '));
      cambio.appendChild(h('button', { type: 'button', class: 'btn-enlace', onClick: function () { valor.poner(n); U.vaciar(cambio); pintar(); } }, 'Poner ' + (aUsdt ? UI.usdt(n) : U.cop(n))));
      valor.input.focus();
    }
    function pintar() {
      if (!listas) return;
      U.vaciar(m.mensajes); // lo que faltaba ya se está llenando
      var c = cuentaDe(cuentaId), u = esUsdt(cuentaId), v = valor.valor() || 0, imp = Math.round(v * listas.gmf_4x1000), debe = cuentaId === DEBE;
      var suya = g && cuentaDe(g.cuenta_id), vuelve = !!suya && g.gmf_cop !== null && !(suya.desde && g.fecha < suya.desde); // al corregir uno que se había anotado como pagado
      tasa.nodo.classList.toggle('oculto', !u || debe); gmf.nodo.classList.toggle('oculto', !puedeGmf());
      [[zonaProv, debe], [cuando, debe], [tasaDebe.nodo, debe && u && otroDia()]].forEach(function (x) {
        if (x[1] !== zonaDebe.contains(x[0])) { if (x[1]) zonaDebe.appendChild(x[0]); else zonaDebe.removeChild(x[0]); }
      });
      if (debe && !prov) {
        prov = UI.campoTercero(ctx, { tipo: 'proveedor', etiqueta: '¿A quién se le debe? (opcional)', valor: b.proveedor_id });
        zonaProv.appendChild(prov.nodo); sinTapar(prov);
        prov.listo.then(function () { provLlego = true; }, function () { /* el campo ofrece volver a pedir la lista */ });
      }
      gmf.nodo.lastChild.textContent = 'El banco cobra 4x1000' + (v ? ': ' + U.cop(imp) : '');
      var t = '';
      if (cuentaId === '') t = 'Queda anotado como gasto, pero no baja el saldo de ninguna cuenta.';
      else if (debe) t = (vuelve ? 'La plata vuelve a ' + g.cuenta + '. ' : '') + 'Cuenta como gasto desde esa fecha y queda en Compras › Por pagar. La plata sale cuando lo pague.' + (u && v ? ' Hoy son ' + U.cop(Math.round(v * listas.tasa)) + ': lo que falte cambia con la tasa.' : '');
      else if (c && v) {
        t = u ? 'Salen ' + UI.usdt(v) + ' de ' + c.cuenta + (tasa.valor() ? ', que son ' + U.cop(Math.round(v * tasa.valor())) + '.' : '.')
          : puedeGmf() && gmf.valor() && imp ? 'Salen ' + U.cop(v + imp) + ' de ' + c.cuenta + ': el gasto y el 4x1000.' : 'Salen ' + U.cop(v) + ' de ' + c.cuenta + '.';
        if (c.desde && fecha.valor() && fecha.valor() < c.desde) t += ' Como fue antes del saldo inicial de la cuenta (' + U.fecha(c.desde) + '), ese saldo no cambia.';
      }
      resumen.textContent = pegar(t);
    }
    /** Que los botones de abajo no tapen la lista de un buscador. */
    function sinTapar(campo) {
      campo.input.addEventListener('focus', function () {
        var tapado = campo.nodo.lastChild.getBoundingClientRect().bottom + 8 - m.pie.getBoundingClientRect().top;
        if (tapado > 0) m.dlg.scrollTop += tapado;
      });
    }
    /** Lo ya registrado que se parece a lo que se escribe: un toque llena la descripción y la categoría. */
    function sugerir() {
      U.vaciar(sugeridos);
      if (!listas || g) return;
      var q = UI.norm(desc.valor()), igual = listas.recientes.filter(function (r) { return UI.norm(r.descripcion) === q; })[0];
      if (igual && cat && !cat.valor()) cat.poner(igual.categoria_id);
      if (igual) return;
      listas.recientes.filter(function (r) { return UI.norm(r.descripcion).indexOf(q) >= 0; }).slice(0, 8).forEach(function (r) {
        sugeridos.appendChild(h('button', { type: 'button', class: 'chip', onClick: function () { desc.poner(r.descripcion); if (cat) cat.poner(r.categoria_id); sugerir(); if (!valor.valor()) valor.input.focus(); } }, r.descripcion));
      });
    }
    function ponerListas(l) {
      listas = l;
      cat = comboCategoria(ctx, 'Categoría', elegibles(l.categorias, g ? g.categoria_id : ''), { valor: b.categoria_id, alElegir: pintar });
      U.vaciar(zonaCat).appendChild(cat.nodo);
      sinTapar(cat);
      if (cuentaId && cuentaId !== DEBE && !cuentaDe(cuentaId)) cuentaId = null;
      if (esUsdt(cuentaId)) {
        if (!tasa.valor()) tasa.poner(l.tasa);
        if (b.moneda !== 'USDT') otraMoneda(valor.valor(), true);
      }
      gmf.poner(gmfInicial());
      pintarCuentas(); sugerir(); pintar();
      if (enEspera && m.dlg.open) enEspera.click();
      enEspera = null;
    }
    function cargarListas() {
      cargando = true;
      U.vaciar(zonaCat).appendChild(h('div', { class: 'campo' }, 'Categoría', h('div', { class: 'gas-espera' }, 'Cargando las categorías…')));
      U.vaciar(zonaCuentas).appendChild(h('span', { class: 'gas-espera' }, 'Cargando las cuentas…'));
      leerListas().then(ponerListas, function (e) {
        enEspera = null; U.vaciar(zonaCat);
        U.vaciar(zonaCuentas).appendChild(boton('Cargar las cuentas y las categorías', cargarListas, 'btn-peq'));
        U.vaciar(m.mensajes).appendChild(U.aviso('error', e.message));
      }).then(function () { cargando = false; });
    }

    function datos() {
      seguir = pideOtro;
      if (!listas) { // con internet lento se alcanza a tocar Guardar antes de que lleguen: no hay que volver a tocarlo
        enEspera = seguir ? bOtro : m.guardar;
        if (!cargando) cargarListas();
        UI.falta(true, 'Se están cargando las categorías y las cuentas. Apenas lleguen se guarda.');
      }
      exigir(!valor.valor(), 'Escriba el valor del gasto.', valor.input);
      exigirCategoria(cat);
      exigir(cuentaId === null, 'Elija de qué cuenta salió la plata. Si no salió de ninguna, toque "Sin cuenta".', zonaCuentas.firstChild);
      exigir(!fecha.valor(), 'Escriba la fecha del gasto.', fecha.input);
      var u = esUsdt(cuentaId), d = { fecha: fecha.valor(), descripcion: desc.valor(), categoria_id: cat.valor(), monto: valor.valor() };
      if (g || ya) d.id = (g || ya).id;
      if (cuentaId === DEBE) {
        var quien = prov.input.value.trim();
        exigir(d.descripcion.length > 60, 'Escriba en qué se gastó con máximo 60 letras: así se llama también la deuda en Por pagar.', desc.input);
        exigir(quien && !prov.valor(), '"' + quien + '" no está en la lista: elíjalo, créelo ahí mismo o deje ese dato vacío.', prov.input);
        Object.assign(d, { por_pagar: true, proveedor_id: prov.valor() || (!provLlego && !quien && b.proveedor_id) || '', vence: vence.valor(), moneda: u ? 'USDT' : 'COP' });
        if (u && otroDia() && tasaDebe.valor()) d.tasa = tasaDebe.valor();
        return mandado.anotar(d);
      }
      d.cuenta_id = cuentaId;
      exigir(u && !tasa.valor(), 'Escriba la tasa de ese día (pesos por 1 USDT).', tasa.input);
      if (u) d.tasa = tasa.valor(); else if (puedeGmf()) d.gmf = gmf.valor();
      return mandado.anotar(d);
    }
    function anotar(x) { guardados.push(x); if (o.alGuardar) o.alGuardar(x); }
    function terminar() { if (ya && !m.guardar.disabled) anotar(ya); ya = null; if (guardados.length && o.alTerminar) o.alTerminar(guardados, !!g); }

    var m = U.modal(o.titulo || (g ? 'Corregir gasto' : 'Nuevo gasto'), { propia: !g && !o.titulo, alCerrar: function (v) { if (v !== true) terminar(); } });
    [hecho, valor.nodo, cambio, desc.nodo, sugeridos, zonaCat, h('div', { class: 'campo' }, '¿De qué cuenta salió?', zonaCuentas, sinCuentas), zonaDebe, h('div', { class: 'campos' }, fecha.nodo, tasa.nodo), gmf.nodo, resumen,
      g ? h('p', { class: 'nota' }, [g.origen_texto || 'Registró ' + g.usuario + ' el ' + U.fecha(g.creado), g.conciliado ? 'Ya está conciliado con el banco' : ''].filter(Boolean).join(' · ') + '.') : null
    ].forEach(function (n) { if (n) m.cuerpo.appendChild(n); });
    m.mensajes = h('div', { class: 'mensajes' });
    // uno que quedó por pagar se corrige con su deuda: si se cayó la red y después se cambió algo, se avisa en vez de volver a guardar
    m.guardar = UI.botonGuardar('Guardar', { accion: 'guardarGasto', corrigeSolo: function (x) { return !(x && x.pago); }, datos: datos, msg: m.mensajes, alGuardar: function (x, repetida) {
      ya = mandado.pendiente(repetida) && m.dlg.open && !(x && x.pago) ? x : null;
      if (ya) { (seguir ? bOtro : m.guardar).click(); return; } // se corrige con lo último que escribió
      anotar(x);
      if (seguir && m.dlg.open) { otro(x); return; }
      m.cerrar(true); terminar(); // si cerraron la ventana mientras guardaba, igual se avisa
    } });
    // Al corregir: eliminar y repetir. Al registrar: guardar y seguir con el próximo del cuaderno. Los dos botones hacen el mismo guardado: si se cae
    // la red después de que el servidor guardó y se toca el otro, no queda dos veces.
    var bOtro = g ? null : boton('Guardar y registrar otro', function () { pideOtro = true; m.guardar.click(); pideOtro = false; }, 'gas-otro');
    pieFijo(m, (g ? [
      boton('Eliminar', function () { eliminar(ctx, g, cuentaDe(g.cuenta_id), function () { m.cerrar(true); if (o.alEliminar) o.alEliminar(g); }); }, 'btn-peligro'),
      o.alRepetir ? boton('Repetir', function () { m.cerrar(true); o.alRepetir(g); }) : null
    ] : [bOtro]).concat([m.guardar]).filter(Boolean));
    /** Dice lo que quedó guardado y permite corregirlo sin salir de la ventana. */
    function contar(x, que) {
      function cambiado(y, dice) { guardados[guardados.indexOf(x)] = y; contar(y, dice || 'Corregido: ' + frase(y) + '.'); if (o.alGuardar) o.alGuardar(y); }
      function quitado() { guardados.splice(guardados.indexOf(x), 1); U.vaciar(hecho).appendChild(aviso('ok', 'Eliminado: ' + frase(x) + '.')); if (o.alGuardar) o.alGuardar(x, true); }
      U.vaciar(hecho).appendChild(aviso('ok', que + (guardados.length > 1 ? ' Van ' + nGastos(guardados.length) + ' por ' + U.cop(suma(guardados)) + '.' : ''), [boton('Corregirlo', function () {
        abrirGasto(ctx, x, { alGuardar: cambiado, alEliminar: quitado, alCambiarDeuda: function (texto) { // se pagó, se corrigió o se anuló con su deuda: el servidor dice cómo quedó
          API.llamar('listarGastos', { id: x.id }).then(function (r) { if (r.gastos[0]) cambiado(r.gastos[0], texto); else quitado(); }, function () { U.vaciar(hecho).appendChild(aviso('ok', texto)); });
        } });
      }, 'btn-peq')]));
    }
    /** Queda lista para el siguiente: se conservan la fecha y la cuenta, que suelen repetirse. */
    function otro(x) {
      contar(x, 'Guardado: ' + frase(x) + '.');
      b = { cuenta_id: cuentaId, moneda: esUsdt(cuentaId) ? 'USDT' : 'COP' };
      valor.poner(null); desc.poner(''); cat.poner(''); gmf.poner(gmfInicial());
      if (prov) prov.poner(''); vence.poner(''); tasaDebe.poner(null);
      m.dlg.scrollTop = 0; sugerir(); pintar(); valor.input.focus();
    }

    m.dlg.addEventListener('input', function () { if (enEspera) { enEspera = null; U.vaciar(m.mensajes); } }); // siguió escribiendo: no se guarda a medias
    cargarListas();
    valor.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); desc.input.focus(); } });
    desc.input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && cat) { e.preventDefault(); if (cat.valor()) desc.input.blur(); else cat.enfocar(); } });
    if (!g) valor.input.focus();
    alSalir(ctx, function () { m.cerrar(true); });
    return m;
  }

  function eliminar(ctx, g, cuenta, alGuardar) {
    var viejo = cuenta && cuenta.desde && g.fecha < cuenta.desde; // el saldo inicial ya lo traía descontado
    var m = UI.pedirMotivo({
      titulo: 'Eliminar gasto', boton: 'Eliminar', opcional: true, accion: 'eliminarGasto', alGuardar: alGuardar, datos: function (motivo) { return { id: g.id, motivo: motivo }; },
      texto: pegar(frase(g) + (g.fecha ? ', del ' + U.fecha(g.fecha) : '') + '. ' + (!g.cuenta_id || g.gmf_cop === null ? 'Ninguna cuenta cambia, porque no había salido de ninguna.' : viejo ? 'El saldo de ' + g.cuenta + ' no cambia, porque fue antes de su saldo inicial.'
        : 'La plata vuelve a ' + g.cuenta + (g.gmf_cop ? ', con ' + U.cop(g.gmf_cop) + ' del 4x1000.' : '.')))
    });
    alSalir(ctx, function () { m.cerrar(); });
  }

  /** Un gasto que creó la app: de dónde viene y dónde se corrige. */
  function verAutomatico(ctx, g, o) {
    var m = U.modal(g.origen_texto), sitio = DONDE[g.origen] || (g.origen === 'gmf' ? DONDE[g.ref_tipo] || DONDE.ajuste : null);
    m.cuerpo.appendChild(UI.datos([['Valor', U.cop(g.valor)], ['Fecha', U.fecha(g.fecha)], ['Categoría', g.categoria + ' · ' + g.clase_nombre], ['Cuenta', g.cuenta || 'Sin cuenta'], ['Detalle', g.descripcion === g.origen_texto ? '' : g.descripcion]]));
    m.cuerpo.appendChild(h('p', { class: 'gas-resumen' }, g.viene_de ? h('b', null, pegar(g.viene_de) + '. ') : null, 'Este gasto lo creó la app, por eso no se cambia aquí. ' + g.corregir_en));
    if (g.origen === 'gmf' && g.ref_tipo === 'gastos') m.pie.appendChild(boton('Abrir ese gasto', function () { m.cerrar(); abrirPorId(ctx, g.ref_id, o); }, 'btn-pri'));
    else if (sitio) m.pie.appendChild(boton(sitio[0], function () { m.cerrar(); sitio[1](ctx, g.ref_id, g); }, 'btn-pri', { 'data-accion': 'ver-causa' }));
    alSalir(ctx, function () { m.cerrar(); });
  }
  /** Abre un gasto para corregirlo (con su deuda, si quedó por pagar) o para ver de dónde viene, si lo creó la app. o: lo mismo que ventanaGasto. */
  function abrirGasto(ctx, g, o) {
    o = o || {};
    if (g.editable) ventanaGasto(ctx, Object.assign({ gasto: g }, o));
    else if (g.pago) Compras.deuda(ctx, g.pago.cxp_id, { titulo: g.descripcion, alCambiar: o.alCambiarDeuda, botones: o.alRepetir ? [{ id: 'repetir', texto: 'Repetir', clic: function () { o.alRepetir(g); } }] : [] });
    else verAutomatico(ctx, g, o);
  }
  function abrirPorId(ctx, id, o) {
    return API.llamar('listarGastos', { id: id }).then(function (r) {
      if (r.gastos[0]) abrirGasto(ctx, r.gastos[0], o); else ctx.avisar('adv', 'Ese gasto ya no existe: pudo haberse eliminado.');
    }, function (e) { ctx.avisar('error', e.message); });
  }

  window.Gastos = {
    /**
     * Ventana para registrar un gasto (solo administrador). o: {cuenta_id (la plata ya salió de ahí), categoria_id, alGuardar(gasto, eliminado)} y, si se sabe con qué empieza,
     * {fecha, descripcion, monto, moneda: 'USDT' (si el monto va en USDT)}.
     * alGuardar(gasto, eliminado) se llama con cada gasto que se guarde ("Guardar y registrar otro" puede guardar varios), otra vez si se corrige ahí mismo
     * y con eliminado = true si se quita ahí mismo. Al cerrar, siempre dice arriba de la pantalla qué quedó guardado.
     */
    nuevo: function (ctx, o) {
      if (!ctx.admin) return null;
      o = o || {};
      return ventanaGasto(ctx, {
        base: { cuenta_id: o.cuenta_id || null, categoria_id: o.categoria_id, fecha: o.fecha, descripcion: o.descripcion, monto_moneda: o.monto, moneda: o.moneda }, salio: !!o.cuenta_id, alGuardar: o.alGuardar,
        alTerminar: function (l) { ctx.avisar('ok', l.length === 1 ? 'Gasto guardado: ' + frase(l[0]) + '.' : nGastos(l.length) + ' guardados por ' + U.cop(suma(l)) + '.'); }
      });
    },
    /** Abre un gasto por su id para verlo, corregirlo o eliminarlo. o: {alCambiar()}. Al cerrar, dice arriba de la pantalla qué cambió. */
    abrir: function (ctx, id, o) {
      if (!ctx.admin) return null;
      function listo(texto) { ctx.avisar('ok', texto); if (o && o.alCambiar) o.alCambiar(); else ctx.recargar(); }
      return abrirPorId(ctx, id, { alTerminar: function (l) { listo('Gasto corregido: ' + frase(l[0]) + '.'); }, alEliminar: function (g) { listo('Gasto eliminado: ' + frase(g) + '.'); }, alCambiarDeuda: listo });
    },
    /** Buscador de categorías que se llena solo, para otra ventana donde se anota un gasto. valor: la que ya tenía. → {nodo, valor() (corta con un mensaje si no se eligió)} */
    campoCategoria: function (ctx, valor) {
      var llego = false, cat = comboCategoria(ctx, 'Categoría del gasto', null, {});
      function traer() {
        cat.items(null);
        leerListas().then(function (l) { llego = true; cat.items(elegibles(l.categorias, valor)); if (valor && !cat.input.value) cat.poner(valor); }, function () { cat.items(null, traer); });
      }
      traer();
      return { nodo: cat.nodo, valor: function () { return !llego && valor && !cat.input.value.trim() ? valor : exigirCategoria(cat); } };
    },
    /** Lo que necesita una ventana por donde sale plata: {gmf_4x1000 (el de Control › Parámetros), cuentas: [{cuenta_id, gmf…}], tasa…}. Solo administrador. */
    listas: leerListas
  };

  // ---------- pantalla: gastos ----------
  var ultima = {}; // periodo y filtros de la última lista vista: "Volver a los gastos" regresa a lo mismo
  Pantallas.S.gastos = function (ctx) {
    var q = ctx.params || {}, datos = null, listas = null, turno = 0, fechas = ''; // fechas: las de lo que está a la vista
    var st = { clase: q.clase || '', categoria: q.categoria || '', cuenta: q.cuenta || '', texto: '', revisar: q.revisar === '1', falta: q.falta === '1' && q.revisar !== '1', marcar: q.revisar === '1', sel: {}, ver: POR_TANDA };
    var deTodas = st.revisar || st.falta; // estas dos listas son de todas las fechas: sin periodo ni resumen
    var periodo = UI.periodo({ tipo: q.tipo || (q.desde ? 'periodo' : 'mes'), desde: q.desde, hasta: q.hasta || (q.desde ? U.hoyISO() : ''), alCambiar: function () { st.ver = POR_TANDA; st.sel = {}; recordar(); cargar(); } });

    var zonaMsg = zonaMensajes(), decir = zonaMsg.decir, arriba = h('div', { class: 'gas-arriba' }), avisos = h('div', { class: 'mensajes' });
    var resumen = h('div', { class: 'gas-resumenes' }), zona = h('section', { class: 'card tabla gas-lista' }), barraMarcar = h('div', { class: 'barra-tras-pie' });
    var buscar = UI.buscador(st.falta ? 'Buscar por descripción, a quién o valor' : 'Buscar por descripción, cuenta o valor', function (t) { st.texto = t; st.ver = POR_TANDA; pintarLista(); });
    var fCat = h('select', { 'aria-label': 'Filtrar por categoría', onChange: function () { var v = fCat.value, c = v.indexOf('clase:') === 0; filtrar(c ? v.slice(6) : '', c ? '' : v); } });
    var fCuenta = h('select', { 'aria-label': 'Filtrar por cuenta', onChange: function () { st.cuenta = fCuenta.value; st.ver = POR_TANDA; recordar(); pintarLista(); } });
    var filtros = h('div', { class: 'gas-filtros' + (st.falta ? ' sin-cuenta' : '') }, buscar.nodo, h('label', { class: 'campo' }, fCat), st.falta ? null : h('label', { class: 'campo' }, fCuenta)); // lo que falta pagar no ha salido de ninguna cuenta

    /** La dirección guarda lo que se está viendo: "atrás" y recargar vuelven a lo mismo. Solo se llama desde un toque en esta pantalla. */
    function recordar() {
      var r = periodo.valor(), e = {};
      if (deTodas) e[st.revisar ? 'revisar' : 'falta'] = '1';
      else {
        if (r.tipo !== 'mes' || r.desde !== UI.rango('mes', U.hoyISO()).desde) { e.tipo = r.tipo; e.desde = r.desde; e.hasta = r.hasta; }
        ['clase', 'categoria', 'cuenta'].forEach(function (k) { if (st[k]) e[k] = st[k]; });
        ultima = e;
      }
      ctx.params = e; ctx.ir('finanzas', 'gastos', e, true);
    }
    function pedir() {
      var r = periodo.valor();
      return Promise.all([UI.leer('listarGastos', st.revisar ? { revisar: true } : st.falta ? { falta_pagar: true } : { desde: r.desde, hasta: r.hasta }), leerListas()]);
    }
    /** De qué fechas es lo que se pide; las dos listas de todas las fechas llevan su nombre. */
    function deCuando() { var r = periodo.valor(); return st.revisar ? 'revisar' : st.falta ? 'falta' : r.desde + ' ' + r.hasta; }
    ctx.releer = cargar;
    /** Lo que se veía se va: es de otras fechas, o de antes de guardar. */
    function soltar() { datos = null; editables = []; U.vaciar(resumen); filtros.classList.add('oculto'); pintarMarcas(); }
    function cargar() {
      var mio = ++turno, estas = deCuando();
      if (estas !== fechas) { // lo de otro mes no se queda a la vista bajo el título de este, y menos si este no llega
        fechas = estas; soltar();
        U.vaciar(zona).appendChild(h('div', { class: 'vacio' }, 'Cargando…'));
      }
      [avisos, resumen, zona].forEach(function (n) { n.classList.add('gas-cargando'); n.setAttribute('aria-busy', 'true'); });
      return pedir().then(function (x) {
        if (mio !== turno) return;
        var siguen = {};
        datos = x[0]; listas = x[1];
        datos.gastos.forEach(function (g) { if (st.sel[g.id] && g.editable) siguen[g.id] = g; });
        st.sel = siguen; // lo marcado, con lo que vale ahora; el que otra persona eliminó ya no cuenta
        if (!deTodas) ['clase', 'categoria', 'cuenta'].forEach(function (k) { st[k] = ctx.params[k] || ''; }); // el filtro del enlace que no salía en lo de antes, como una categoría que acaban de crear
        pintar();
      }, function (e) {
        if (mio !== turno) return;
        soltar(); U.vaciar(avisos);
        U.vaciar(zona).appendChild(h('div', { class: 'pila', style: 'padding:10px' }, U.aviso('error', e.message), h('div', null, boton('Intentar de nuevo', cargar))));
      }).then(function () {
        if (mio === turno) [avisos, resumen, zona].forEach(function (n) { n.classList.remove('gas-cargando'); n.removeAttribute('aria-busy'); });
      });
    }
    function filtrar(clase, categoria, bajar) {
      st.clase = clase; st.categoria = categoria; st.ver = POR_TANDA;
      recordar(); if (!datos) return;
      pintarResumen(); pintarFiltros(); pintarLista();
      var y = zona.getBoundingClientRect().top;
      if (bajar && (y > window.innerHeight * 0.6 || y < 0)) filtros.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    function quitarFiltros() { st.texto = ''; buscar.input.value = ''; st.cuenta = ''; filtrar('', ''); }

    // --- registrar y corregir ---
    var comun = {
      alEliminar: eliminado, alRepetir: repetir,
      alTerminar: function (l, corregido) {
        decir('ok', l.length === 1 ? (corregido ? 'Corregido: ' : 'Guardado: ') + frase(l[0]) + '.' : nGastos(l.length) + ' guardados por ' + U.cop(suma(l)) + '.', l.length === 1 ? [boton('Corregirlo', function () { abrirGasto(ctx, l[0], comun); }, 'btn-peq')] : null);
        avisarFuera(l); cargar();
      },
      alCambiarDeuda: function (texto, botones) { decir('ok', texto, (botones || []).filter(Boolean).map(function (x) { return boton(x.texto, x.clic, 'btn-peq'); })); cargar(); }
    };
    /** Lo guardado con una fecha fuera del periodo que se está viendo no sale en la lista: se dice y se ofrece ir. */
    function avisarFuera(l) {
      var r = periodo.valor(), f = l.filter(function (g) { return g.fecha < r.desde || g.fecha > r.hasta; })[0];
      if (f && !deTodas) zonaMsg.sumar('info', (l.length === 1 ? 'Quedó con otra fecha (' + U.fecha(f.fecha) + '): por eso no sale' : 'Algunos quedaron con otra fecha (' + U.fecha(f.fecha) + '): por eso no salen') + ' en esta lista.', [
        boton('Ver ' + UI.rangoTxt(UI.rango('mes', f.fecha)), function () { var x = UI.rango('mes', f.fecha); ctx.ir('finanzas', 'gastos', { tipo: 'mes', desde: x.desde, hasta: x.hasta }); }, 'btn-peq')
      ]);
    }
    function nuevo() { ventanaGasto(ctx, Object.assign({}, comun, { base: st.cuenta && st.cuenta !== SIN ? { cuenta_id: st.cuenta } : {} })); }
    function pagar(g) { Compras.pagar(ctx, g.pago.cxp_id, { titulo: 'Pagar · ' + g.descripcion, alCambiar: comun.alCambiarDeuda }); }
    function repetir(g) { ventanaGasto(ctx, Object.assign({}, comun, { titulo: 'Repetir gasto', base: paraRepetir(g) })); }
    function eliminado(g) {
      decir('ok', 'Eliminado: ' + frase(g) + '.', [UI.botonGuardar('Deshacer', { accion: 'restaurarGasto', clase: 'btn-peq', datos: function () { return { id: g.id, gmf: g.gmf_cop > 0 }; }, alGuardar: function (x) { decir('ok', 'Quedó otra vez: ' + frase(x) + '.'); cargar(); } })]);
      cargar();
    }

    // --- cabecera ---
    function pintarArriba() {
      U.vaciar(arriba); U.vaciar(avisos);
      var bNuevo = boton('＋ Nuevo gasto', nuevo, 'btn-pri btn-grande', { 'data-nuevo-gasto': '1' });
      if (deTodas) {
        arriba.appendChild(boton('‹ Volver a los gastos', function () { ctx.ir('finanzas', 'gastos', ultima); }));
        if (datos.gastos.length) arriba.appendChild(h('p', { class: 'gas-guia' }, st.falta ? 'Gastos de cualquier fecha que todavía debe. Ya cuentan como gasto; la plata sale de la cuenta cuando los pague.' : 'A estos gastos, de todas las fechas, les falta una categoría clara o la fecha. Marque los que se parezcan (puede buscarlos por palabra) y elija abajo su categoría. Para cambiar uno solo, toque "Corregir".'));
        return;
      }
      arriba.appendChild(periodo.nodo); arriba.appendChild(bNuevo);
      var r = datos.por_revisar, f = datos.por_pagar || { n: 0 }; // la app se actualiza sola y el servidor a mano: mientras tanto no lo manda
      if (f.n) avisos.appendChild(aviso('info', (f.n === 1 ? 'Falta por pagar 1 gasto: ' : 'Faltan por pagar ' + nGastos(f.n) + ': ') + U.cop(f.total) + '.', [
        boton(f.n === 1 ? 'Verlo' : 'Verlos', function () { ctx.ir('finanzas', 'gastos', { falta: '1' }); }, 'btn-peq', { 'data-falta': '1' })
      ]));
      if (r.n) avisos.appendChild(aviso('adv', (r.n === 1 ? 'Hay 1 gasto' : 'Hay ' + nGastos(r.n)) + ' por revisar (' + U.cop(r.total) + '): les falta una categoría clara o la fecha.', [
        boton('Revisar', function () { ctx.ir('finanzas', 'gastos', { revisar: '1' }); }, 'btn-peq', { 'data-revisar': '1' })
      ]));
    }

    // --- resumen: por clase y por categoría. Las barras también filtran la lista. ---
    function barra(texto, x, max, puesto, clic) {
      var pct = datos.total ? Math.round(x.valor / datos.total * 100) : 0;
      return h('button', { type: 'button', class: 'gas-barra', 'aria-pressed': puesto ? 'true' : 'false', title: nGastos(x.n) + ' · ' + pct + ' % del total', onClick: clic },
        h('span', { class: 'gas-barra-t' }, h('span', null, texto), h('b', null, U.cop(x.valor))),
        h('span', { class: 'gas-barra-f', 'aria-hidden': 'true' }, x.valor > 0 ? h('i', { style: 'width:' + Math.max(x.valor / max * 100, 0.6).toFixed(1) + '%' }) : null));
    }
    var verTodas = false;
    function pintarResumen() {
      U.vaciar(resumen);
      if (deTodas || !datos.gastos.length) return;
      var por = {}, max = 1;
      datos.por_clase.forEach(function (c) { por[c.clase] = c; max = Math.max(max, c.valor); });
      function grupo(titulo, claves) {
        return h('div', { class: 'gas-grupo' }, h('div', { class: 'gas-grupo-t' }, h('span', null, titulo), h('b', null, U.cop(claves.reduce(function (s, k) { return s + por[k].valor; }, 0)))),
          claves.map(function (k) { return barra(CLASES[k].nombre, por[k], max, st.clase === k, function () { filtrar(st.clase === k ? '' : k, '', st.clase !== k); }); }));
      }
      resumen.appendChild(h('section', { class: 'card' }, h('div', { class: 'gas-total-l' }, 'Gastos ' + delPeriodo(periodo.valor())), h('div', { class: 'gas-total' }, U.cop(datos.total)),
        grupo('Bajan la ganancia', ['operativo', 'financiero']), grupo('Se muestran aparte', ['personal_socio', 'inversion_local'])));
      var cats = datos.por_categoria, n = verTodas ? cats.length : 5, mayor = cats.length ? cats[0].valor || 1 : 1;
      if (cats.length === n + 1) n++;
      var det = h('details', { class: 'card gas-cats', open: abiertas || null }, h('summary', null, h('h2', null, 'Por categoría')),
        cats.slice(0, n).map(function (c) { return barra(c.nombre, c, mayor, !!c.categoria_id && st.categoria === c.categoria_id, function () { filtrar('', st.categoria === c.categoria_id ? '' : c.categoria_id, st.categoria !== c.categoria_id); }); }),
        h('div', { class: 'acciones gas-cats-b' }, cats.length > n || (verTodas && cats.length > 6) ? boton(verTodas ? 'Ver menos' : 'Ver las otras ' + (cats.length - n), function () { verTodas = !verTodas; pintarResumen(); }, 'btn-peq') : null,
          boton('Administrar categorías', function () { ctx.ir('finanzas', 'categorias'); }, 'btn-peq')));
      det.addEventListener('toggle', function () { abiertas = det.open; });
      resumen.appendChild(det);
    }
    var abiertas = matchMedia('(min-width: 704px)').matches;

    // --- filtros ---
    function pintarFiltros() {
      var usadas = {}; datos.gastos.forEach(function (g) { usadas[g.categoria_id] = true; });
      U.vaciar(fCat).appendChild(h('option', { value: '' }, 'Categoría: todas'));
      gruposCategorias(listas.categorias.filter(function (c) { return usadas[c.id] || c.id === st.categoria; }), true).forEach(function (n) { if (n) fCat.appendChild(n); });
      fCat.value = st.clase ? 'clase:' + st.clase : st.categoria; if (fCat.selectedIndex < 0) { st.clase = st.categoria = ''; fCat.value = ''; }
      var cu = {}; listas.cuentas.forEach(function (c) { cu[c.cuenta_id] = c.cuenta; });
      datos.gastos.forEach(function (g) { if (g.cuenta_id && !cu[g.cuenta_id]) cu[g.cuenta_id] = g.cuenta; });
      U.vaciar(fCuenta).appendChild(h('option', { value: '' }, 'Cuenta: todas'));
      Object.keys(cu).forEach(function (k) { fCuenta.appendChild(h('option', { value: k }, cu[k])); });
      fCuenta.appendChild(h('option', { value: SIN }, 'Sin cuenta'));
      fCuenta.value = st.cuenta; if (fCuenta.selectedIndex < 0) { st.cuenta = ''; fCuenta.value = ''; }
      filtros.classList.toggle('oculto', !datos.gastos.length);
    }
    function texto(g) { return UI.norm([g.descripcion, g.categoria, g.clase_nombre, g.pago ? g.pago.texto + ' ' + g.pago.proveedor : g.cuenta || 'sin cuenta', g.origen_texto, g.viene_de, g.valor, U.entero(g.valor), g.monto_moneda, g.fecha ? U.fecha(g.fecha) : 'sin fecha'].join(' ')); }
    function filtrados() {
      var partes = UI.norm(st.texto).split(' ').filter(Boolean);
      return datos.gastos.filter(function (g) {
        if ((st.clase && g.clase !== st.clase) || (st.categoria && g.categoria_id !== st.categoria) || (st.cuenta && (g.pago ? DEBE : g.cuenta_id || SIN) !== st.cuenta)) return false;
        if (!partes.length) return true;
        var t = texto(g); return partes.every(function (p) { return t.indexOf(p) >= 0; });
      });
    }
    /** El 4x1000 de un gasto que está a la vista se muestra dentro de su fila; los demás (de pagos, retiros…) van en su propia fila. */
    function filasDe(l) { var hay = {}; l.forEach(function (g) { hay[g.id] = true; }); return l.filter(function (g) { return !(g.origen === 'gmf' && g.ref_tipo === 'gastos' && hay[g.ref_id]); }); }
    /** Lo que se debe, en el orden en que hay que pagarlo: primero lo que vence antes; lo que no tiene fecha límite, de lo más viejo a lo más nuevo. */
    function porVencer(a, b) { var x = (a.pago.vence || '9999') + a.fecha, y = (b.pago.vence || '9999') + b.fecha; return x < y ? -1 : x > y ? 1 : 0; }
    /** "A PROVEEDOR UNO · faltan $ 300.000 · vence el 28-dic-2026". null si no hay nada que decir. */
    function detalleDeuda(g) {
      var p = g.pago, l = [p.proveedor ? 'A ' + p.proveedor : '', falta(g) && p.pagado ? 'faltan ' + pegar(UI.dinero(p.pendiente, p.moneda)) : '', falta(g) && p.vence ? (vencido(g) ? 'venció' : 'vence') + ' el ' + U.fecha(p.vence) : ''].filter(Boolean);
      return l.length ? l.map(function (t, i) { return [i ? ' · ' : '', h('span', { class: /^venc/.test(t) ? 'gas-vence' : null }, i ? t : t.charAt(0).toUpperCase() + t.slice(1))]; }) : null;
    }

    // --- lista ---
    function etiqueta(g) {
      if (g.pago) return U.sem(vencido(g) ? 'rojo' : falta(g) ? 'amarillo' : 'verde', g.pago.texto);
      if (!g.editable) return U.sem('gris', 'Automático');
      return st.revisar ? (g.fecha ? null : U.sem('amarillo', '● Falta la fecha')) : g.revisar ? U.sem('amarillo', '● Por revisar') : null;
    }
    var editables = [], cajas = {}, todos = null; // para marcar varios sin volver a dibujar la lista
    function pintarLista() {
      if (!datos) return;
      var l = filtrados(), filas = st.falta ? l.slice().sort(porVencer) : filasDe(l), conFiltro = datos.gastos.length > 0 && !!(st.texto || st.clase || st.categoria || st.cuenta), hijos = {};
      l.forEach(function (g) { if (g.origen === 'gmf') hijos[g.ref_id] = g; });
      U.vaciar(zona);
      editables = filas.filter(function (g) { return g.editable; }); cajas = {}; todos = null;
      zona.appendChild(h('div', { class: 'tit-exportar' }, h('h2', null, st.revisar ? 'Gastos por revisar' : st.falta ? 'Gastos sin pagar' : 'Lista de gastos'), h('div', { class: 'acciones' },
        (editables.length || st.marcar) && !st.revisar ? boton(st.marcar ? 'Dejar de marcar' : 'Marcar varios', function () { st.marcar = !st.marcar; st.sel = {}; pintarLista(); }, 'btn-peq', { 'data-marcar-varios': '1' }) : null, filas.length ? P.btnExportar('gastos', function () { return hojas(l); }) : null)));
      zona.appendChild(h('p', { class: 'nota gas-cuantos', role: 'status' }, filas.length ? h('b', null, pegar(nGastos(filas.length) + ' · ' + (st.falta ? 'faltan ' + U.cop(l.reduce(function (s, g) { return s + g.pago.pendiente_cop; }, 0)) + (l.some(function (g) { return g.pago.moneda === 'USDT'; }) ? ' a la tasa de hoy' : '') : U.cop(suma(l))))) : null, conFiltro ? [filas.length ? ' con este filtro ' : null, h('button', { type: 'button', class: 'btn-enlace', onClick: quitarFiltros }, 'Quitar el filtro')] : filas.length && !st.marcar ? (st.falta ? ' Toque un gasto para ver sus pagos o corregirlo.' : ' Toque un gasto para corregirlo, repetirlo o eliminarlo.') : null));
      if (st.marcar && editables.length) {
        todos = h('input', { type: 'checkbox', 'data-marcar-todos': '1', onChange: function () { editables.forEach(function (g) { if (todos.checked) st.sel[g.id] = g; else delete st.sel[g.id]; }); pintarMarcas(); } });
        zona.appendChild(h('div', { class: 'tras-cab' }, h('label', { class: 'check' }, todos, h('span', null, editables.length === 1 ? 'Marcar el de la lista' : 'Marcar los ' + U.entero(editables.length) + ' de la lista'))));
      }
      zona.appendChild(P.tabla([
        st.marcar ? { t: '', cls: 'sel', v: function (g) {
          if (!g.editable) return h('span');
          return (cajas[g.id] = h('input', { type: 'checkbox', 'aria-label': 'Marcar ' + g.descripcion, onChange: function () { marcar(g); }, onKeydown: enFila }));
        } } : null,
        { t: 'Fecha', cls: 'gas-f', v: function (g) { return U.fecha(g.fecha); } },
        { t: 'Descripción', prin: true, v: function (g) {
          var de = g.pago ? detalleDeuda(g) : g.viene_de || (g.editable || UI.norm(g.descripcion) === UI.norm(g.origen_texto) ? '' : g.origen_texto); // los que creó la app dicen de dónde salieron
          return h('span', null, h('span', { class: g.editable || g.pago ? 'gas-nom' : 'gas-nom gas-auto' }, g.descripcion), etiqueta(g) ? [' ', etiqueta(g)] : null, de ? h('small', { class: 'gas-viene' }, g.pago ? de : pegar(de)) : null);
        } },
        { t: 'Categoría', cls: 'gas-c', v: function (g) { return h('span', null, g.categoria, h('small', { class: 'gas-viene' }, g.clase_nombre)); } },
        st.falta ? null : { t: 'Cuenta', cls: 'gas-cta', v: function (g) { return g.pago ? '' : g.cuenta || 'Sin cuenta'; } }, // de qué cuentas salió uno que se debía lo dice su deuda
        { t: 'Valor', n: true, v: function (g) {
          return h('span', null, h('b', null, U.cop(g.valor)), g.moneda === 'USDT' ? h('small', { class: 'gas-viene' }, UI.usdt(g.monto_moneda) + ' a ' + U.cop(g.tasa)) : null, hijos[g.id] ? h('small', { class: 'gas-viene' }, '+ ' + U.cop(hijos[g.id].valor) + ' de 4x1000') : null);
        } },
        st.marcar && !st.revisar ? null : { t: '', cls: 'gas-rep', v: function (g) {
          if (falta(g) && !st.revisar) return boton('Pagar', function () { pagar(g); }, 'btn-pri btn-peq', { 'aria-label': 'Pagar ' + g.descripcion, onKeydown: enFila });
          if (!g.editable && !g.pago) return h('span');
          return st.revisar ? boton('Corregir', function () { abrirGasto(ctx, g, comun); }, 'btn-peq', { 'aria-label': 'Corregir ' + g.descripcion, onKeydown: enFila })
            : boton('Repetir', function () { repetir(g); }, 'btn-peq', { title: 'Registrar otro igual con fecha de hoy', 'aria-label': 'Repetir ' + g.descripcion, onKeydown: enFila });
        } }
      ].filter(Boolean), filas.slice(0, st.ver), {
        claseFila: function (g) { return (st.marcar ? 'con-sel' : '') + (falta(g) && !st.revisar ? ' gas-falta' : ''); }, clic: function (g) { if (st.marcar && g.editable) marcar(g); else abrirGasto(ctx, g, comun); },
        vacio: conFiltro ? 'Ningún gasto coincide con el filtro.' + (st.revisar ? ' Por revisar faltan ' + U.entero(datos.gastos.length) + '.' : '') : st.revisar ? 'Ya no queda ningún gasto por revisar.' : st.falta ? 'No debe ningún gasto.' : 'Todavía no hay gastos ' + delPeriodo(periodo.valor()) + '. Toque "＋ Nuevo gasto" para anotar el primero.'
      }));
      if (filas.length > st.ver) zona.appendChild(h('div', { class: 'mas' }, boton('Ver más (' + U.entero(filas.length - st.ver) + ')', function () { st.ver += POR_TANDA; pintarLista(); })));
      pintarMarcas();
    }
    function marcar(g) { if (st.sel[g.id]) delete st.sel[g.id]; else st.sel[g.id] = g; pintarMarcas(); }
    function pintarMarcas() {
      Object.keys(cajas).forEach(function (id) { var si = !!st.sel[id]; cajas[id].checked = si; cajas[id].closest('tr').classList.toggle('marcada', si); });
      if (todos) { var n = editables.filter(function (g) { return st.sel[g.id]; }).length; todos.checked = n === editables.length; todos.indeterminate = n > 0 && n < editables.length; }
      pintarBarra();
    }

    // --- cambiar la categoría de varios ---
    var destino = h('select', { 'aria-label': 'Categoría nueva', onChange: function () {
      if (destino.value !== 'crear') { pintarBarra(); return; }
      destino.value = '';
      ventanaCategoria(ctx, { clase: 'operativo' }, { alGuardar: function (c) { listas.categorias.push(c); llenarDestino(c.id); pintarBarra(); } });
    } });
    function llenarDestino(v) {
      U.vaciar(destino).appendChild(h('option', { value: '' }, 'Pasar a…'));
      gruposCategorias(listas.categorias.filter(function (c) { return c.activa; })).forEach(function (n) { if (n) destino.appendChild(n); });
      destino.appendChild(h('option', { value: 'crear' }, '＋ Crear una categoría…'));
      destino.value = v || '';
    }
    function marcados() { return Object.keys(st.sel).map(function (k) { return st.sel[k]; }); }
    var CAMBIAR = 'Cambiar categoría', mandado = envios(), pasan = null; // pasan: los que se mandaron y a cuál (mientras guarda se puede seguir marcando)
    var bCambiar = UI.botonGuardar(CAMBIAR, { accion: 'reclasificarGastos', corrigeSolo: true, quieto: function () { return []; }, datos: function () {
      UI.falta(!destino.value, 'Elija la categoría nueva.');
      pasan = { gastos: marcados(), a: destino.options[destino.selectedIndex].text };
      return mandado.anotar({ ids: Object.keys(st.sel), categoria_id: destino.value });
    }, alGuardar: function (r, repetida) {
      if (mandado.pendiente(repetida)) { bCambiar.click(); return; }
      var l = pasan.gastos, a = pasan.a, de = l[0].categoria_id;
      var mismos = de && l.every(function (g) { return g.categoria_id === de; });
      var deshacer = mismos ? UI.botonGuardar('Deshacer', { accion: 'reclasificarGastos', clase: 'btn-peq', datos: function () { return { ids: l.map(function (g) { return g.id; }), categoria_id: de }; }, alGuardar: function () { decir('ok', 'Quedaron otra vez en ' + l[0].categoria + '.'); cargar(); } }) : null;
      decir('ok', (r.cambiados === 1 ? '1 gasto pasó a ' : nGastos(r.cambiados) + ' pasaron a ') + a + '.', deshacer && r.cambiados ? [deshacer] : null);
      l.forEach(function (g) { delete st.sel[g.id]; }); destino.value = ''; pintarLista(); cargar();
    } });
    bCambiar.setAttribute('data-cambiar-categoria', '1');
    var cuantos = h('div', { class: 'barra-txt', role: 'status' }), acciones = h('div', { class: 'barra-acciones' }, h('label', { class: 'campo gas-destino' }, destino), bCambiar);
    var desmarcar = boton('Desmarcar', function () { st.sel = {}; pintarMarcas(); }), caja = h('div', { class: 'barra-tras gas-barra-m' }, cuantos, desmarcar, acciones);
    barraMarcar.appendChild(bCambiar.mensajes); barraMarcar.appendChild(caja);
    function pintarBarra() {
      var l = marcados();
      barraMarcar.classList.toggle('oculto', !st.marcar || !(editables.length || l.length));
      caja.classList.toggle('activa', l.length > 0); desmarcar.classList.toggle('oculto', !l.length); acciones.classList.toggle('oculto', !l.length);
      U.vaciar(cuantos).appendChild(l.length ? h('strong', null, pegar((l.length === 1 ? '1 gasto marcado' : l.length + ' gastos marcados') + ' · ' + U.cop(suma(l)))) : h('span', null, 'Marque los gastos que van en otra categoría.'));
      if (bCambiar.textContent === CAMBIAR) bCambiar.disabled = !l.length || !destino.value; // mientras dice "Guardando…" sigue apagado
    }

    function hojas(l) {
      return [
        { nombre: 'Gastos', encabezados: ['Fecha', 'Descripción', 'Clase', 'Categoría', 'Cuenta', 'Valor en pesos', 'USDT', 'Tasa', 'Origen', 'Viene de', 'Registró', 'Pago', 'A quién', 'Vence', 'Falta por pagar'],
          filas: l.map(function (g) { var u = g.moneda === 'USDT'; return [g.fecha || 'Sin fecha', g.descripcion, g.clase_nombre, g.categoria, g.pago ? '' : g.cuenta || 'Sin cuenta', g.valor, u ? g.monto_moneda : '', u ? g.tasa : '', g.origen_texto || 'Manual', g.viene_de, g.usuario].concat(g.pago ? [g.pago.texto, g.pago.proveedor, g.pago.vence, g.pago.pendiente_cop] : ['', '', '', '']); }) },
        { nombre: 'Por categoría', encabezados: ['Clase', 'Categoría', 'Gastos', 'Total'], filas: porCategoria(l) }
      ];
    }
    function porCategoria(l) {
      var m = {};
      l.forEach(function (g) { var k = g.categoria_id || SIN, x = m[k] = m[k] || [g.clase_nombre, g.categoria, 0, 0]; x[2]++; x[3] += g.valor; });
      return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b[3] - a[3]; });
    }

    function pintar() { pintarArriba(); pintarResumen(); pintarFiltros(); llenarDestino(destino.value); pintarLista(); }

    P.cargando(ctx.root);
    recordar(); // además quita "nuevo" y "g" de la dirección: al recargar no se abre otra vez la ventana
    var primero = ++turno, lista = pedir();
    if (q.nuevo) nuevo(); // de una vez: se puede ir escribiendo el valor mientras llega la lista. Va después de pedirla: con una ventana abierta no se sabría que es de antes
    return lista.then(function (x) {
      if (primero === turno) { datos = x[0]; listas = x[1]; fechas = deCuando(); }
      var root = U.vaciar(ctx.root);
      [zonaMsg.nodo, arriba, avisos, resumen, filtros, zona, barraMarcar].forEach(function (n) { root.appendChild(n); });
      if (datos) pintar();
      if (q.g) return abrirPorId(ctx, q.g, comun);
    }, function (e) { P.fallo(ctx, e); });
  };

  // ---------- pantalla: categorías ----------
  Pantallas.S.categorias = function (ctx) {
    var listas = null, texto = '', zonaMsg = zonaMensajes(), decir = zonaMsg.decir, zona = h('div', { class: 'gas-tablero' });
    function cargar() { return leerListas().then(function (r) { listas = r; zona.classList.remove('gas-cargando'); pintar(); }, function (e) { P.fallo(ctx, e); }); }
    function hecho(t) { decir('ok', t); zona.classList.add('gas-cargando'); return cargar(); } // apagadas hasta que llegue lo de ahora
    ctx.releer = cargar;

    function crear(clase, nombre) { ventanaCategoria(ctx, { clase: clase, nombre: nombre }, { alGuardar: function (c) { hecho('Categoría creada: ' + c.nombre + ' (' + c.clase_nombre.toLowerCase() + '). Ya sale al registrar un gasto.'); } }); }
    function verGastos(c) { ctx.ir('finanzas', 'gastos', { categoria: c.id, desde: c.desde || UI.rango('anio', U.hoyISO()).desde, hasta: c.hasta > U.hoyISO() ? c.hasta : U.hoyISO() }); }
    function abrir(c) {
      var cuerpo = c.gastos ? [h('div', { class: 'gas-tiene' }, h('span', null, pegar('Tiene ' + nGastos(c.gastos) + ' por ' + U.cop(c.total) + (c.sin_fecha ? ' (' + (c.sin_fecha === 1 ? 'uno no tiene fecha: se ve' : c.sin_fecha + ' no tienen fecha: se ven') + ' en Gastos por revisar)' : '') + '. Si le cambia el nombre' + (c.sistema ? '' : ' o la clase') + ', también cambia en ellos.')), boton('Ver sus gastos', function () { m.cerrar(); verGastos(c); }, 'btn-peq'))] : [];
      var m = ventanaCategoria(ctx, c, {
        cuerpo: cuerpo, alGuardar: function (n) { hecho('Guardado: ' + n.nombre + ' (' + n.clase_nombre.toLowerCase() + ')' + (n.gastos ? ', con sus ' + nGastos(n.gastos) : '') + '.'); },
        pie: function (v) {
          if (c.sistema) return [];
          var cambiarActiva = UI.botonGuardar(c.activa ? 'Desactivar' : 'Activar', { accion: 'guardarCategoria', clase: 'gas-otro', msg: v.mensajes, datos: function () { return { id: c.id, activa: !c.activa }; }, alGuardar: function () {
            v.cerrar(true); hecho(c.activa ? c.nombre + ' quedó desactivada: ya no sale al registrar un gasto, pero sus gastos siguen contando.' : c.nombre + ' quedó activa otra vez.');
          } });
          return [boton('Eliminar', function () { quitar(c, function () { v.cerrar(true); }); }, 'btn-peligro')].concat(c.gastos ? [cambiarActiva] : []); // sin gastos no hace falta desactivarla: se elimina
        }
      });
    }
    function quitar(c, alQuitar) {
      var a = c.gastos ? h('select', null, h('option', { value: '' }, 'Elija…'), gruposCategorias(listas.categorias.filter(function (x) { return x.activa && x.id !== c.id; }))) : null;
      var m = UI.formulario({
        titulo: 'Eliminar ' + c.nombre, texto: a ? 'Pasar y eliminar' : 'Eliminar', clase: 'btn-peligro', accion: 'eliminarCategoria',
        cuerpo: [h('p', { class: 'gas-resumen' }, a ? pegar('Tiene ' + nGastos(c.gastos) + ' por ' + U.cop(c.total)) + '. Elija a cuál categoría ' + (c.gastos === 1 ? 'pasa' : 'pasan') + ' antes de eliminarla. Si solo quiere que no salga más en la lista, use "Desactivar".' : 'No tiene gastos. Si la necesita otra vez, la puede volver a crear con el mismo nombre.'), a ? h('label', { class: 'campo' }, '¿A cuál categoría ' + (c.gastos === 1 ? 'pasa?' : 'pasan?'), a) : null],
        datos: function () { exigir(a && !a.value, 'Elija a cuál categoría pasan sus gastos.', a); return a ? { id: c.id, mover_a: a.value } : { id: c.id }; },
        alGuardar: function (r) { alQuitar(); hecho('Se eliminó ' + c.nombre + (r.movidos ? '. ' + (r.movidos === 1 ? 'Su gasto pasó' : 'Sus ' + r.movidos + ' gastos pasaron') + ' a ' + a.options[a.selectedIndex].text : '') + '.'); }
      });
      alSalir(ctx, function () { m.cerrar(); });
    }

    function fila(c) {
      return h('button', { type: 'button', class: 'gas-cat', 'data-categoria': c.nombre, onClick: function () { abrir(c); } },
        h('span', { class: 'gas-cat-n' }, h('b', null, c.nombre), c.sistema ? [' ', U.sem('gris', 'La usa la app')] : null, h('small', null, c.gastos ? nGastos(c.gastos) + (c.hasta ? ' · el último, ' + U.fecha(c.hasta) : '') : 'Sin gastos todavía')),
        h('span', { class: 'gas-cat-v' }, c.gastos ? U.cop(c.total) : '—'));
    }
    function pintar() {
      U.vaciar(zona);
      var q = UI.norm(texto), hay = listas.categorias.filter(function (c) { return UI.norm(c.nombre + ' ' + c.clase_nombre).indexOf(q) >= 0; });
      Object.keys(CLASES).forEach(function (k) {
        var l = hay.filter(function (c) { return c.activa && c.clase === k; });
        if (q && !l.length) return;
        zona.appendChild(h('section', { class: 'card gas-clase-t' }, h('div', { class: 'gas-grupo-t' }, h('h2', null, CLASES[k].nombre), h('b', null, U.cop(l.reduce(function (s, c) { return s + c.total; }, 0)))), h('p', { class: 'nota' }, CLASES[k].que),
          h('div', { class: 'gas-cat-l' }, l.length ? l.map(fila) : h('p', { class: 'vacio' }, 'Todavía no hay categorías de esta clase.')), h('div', null, boton('＋ Agregar aquí', function () { crear(k); }, '', { 'aria-label': 'Agregar una categoría en ' + CLASES[k].nombre }))));
      });
      // una desactivada sin gastos es una que se eliminó: no se muestra
      var fuera = hay.filter(function (c) { return !c.activa && c.gastos; });
      if (fuera.length) zona.appendChild(h('section', { class: 'card gas-clase-t' }, h('h2', null, 'Desactivadas'), h('p', { class: 'nota' }, 'No salen al registrar un gasto, pero sus gastos siguen contando. Toque una para activarla.'), h('div', { class: 'gas-cat-l' }, fuera.map(fila))));
      if (!zona.firstChild) zona.appendChild(h('div', { class: 'card vacio' }, 'Ninguna categoría coincide. ', h('button', { type: 'button', class: 'btn-enlace', onClick: function () { crear('', texto); } }, 'Crear "' + texto + '"')));
    }

    P.cargando(ctx.root);
    return leerListas().then(function (r) {
      listas = r;
      var root = U.vaciar(ctx.root), buscar = UI.buscador('Buscar categoría', function (t) { texto = t; pintar(); });
      root.appendChild(zonaMsg.nodo);
      root.appendChild(h('div', { class: 'gas-arriba' }, buscar.nodo, h('div', { class: 'acciones' }, P.btnExportar('categorias', function () {
        return [{ nombre: 'Categorías', encabezados: ['Clase', 'Categoría', 'Gastos', 'Total', 'Primer gasto', 'Último gasto', 'Estado'], filas: listas.categorias.filter(function (c) { return c.activa || c.gastos; }).map(function (c) { return [c.clase_nombre, c.nombre, c.gastos, c.total, c.desde, c.hasta, c.activa ? 'Activa' : 'Desactivada']; }) }];
      }), boton('＋ Nueva categoría', function () { crear(''); }, 'btn-pri', { 'data-nueva-categoria': '1' }))));
      root.appendChild(h('p', { class: 'nota' }, 'Toque una categoría para cambiarla o eliminarla. Los totales suman los gastos de todas las fechas.'));
      root.appendChild(zona);
      pintar();
    }, function (e) { P.fallo(ctx, e); });
  };
})();
