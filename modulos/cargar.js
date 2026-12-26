/* JOTA · cargar datos desde un Excel: lee el archivo en el navegador, muestra qué cambiaría y guarda solo eso.
 * Las columnas se buscan por su nombre; sirven la plantilla que descarga esta pantalla y cualquier copia de ella. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, S = Pantallas.S;

  /* cols: [clave, encabezado, 1 = la llena la persona, 1 = una plantilla vieja puede no traerla]. Una fila sin nada escrito en las columnas que se llenan no se envía. */
  var HOJAS = [
    { id: 'cuentas', nombre: 'Cuentas', cols: [['nombre', 'Nombre', 1], ['tipo', 'Tipo', 1], ['moneda', 'Moneda', 1], ['gmf', '¿Cobra 4x1000?', 1], ['saldo', 'Saldo', 1], ['fecha', 'Fecha del saldo', 1], ['tasa', 'Si es USDT: a cuánto los compró (pesos)', 1], ['nota', 'Nota', 1]] },
    { id: 'clientes', nombre: 'Clientes', cols: [['id', 'Código (no tocar)'], ['nombre', 'Nombre', 1], ['tipo', 'Tipo'], ['debe', 'Debe en la app'], ['telefono', 'WhatsApp', 1], ['documento', 'Cédula o NIT', 1], ['ciudad', 'Ciudad', 1], ['direccion', 'Dirección', 1], ['plazo', 'Plazo de crédito (días)', 1], ['margen_pct', 'Margen %', 1], ['margen_cop', 'Margen en pesos por equipo', 1], ['igual_a', 'Es el mismo que… (si está repetido)', 1]] },
    { id: 'negocio', nombre: 'Mi negocio', datos: [['nombre', 'Nombre del negocio'], ['documento', 'NIT o cédula'], ['direccion', 'Dirección'], ['ciudad', 'Ciudad'], ['telefono', 'Teléfono o WhatsApp'], ['correo', 'Correo'], ['condiciones', 'Texto de garantía y condiciones'],
      ['margen', 'Margen general (% o pesos por equipo)'], ['ganancia_minima', 'Ganancia mínima que quiere proteger'], ['plazo', 'Días de plazo a crédito'],
      ['prestamo_fecha', '¿Desde qué fecha lo tiene?'], ['prestamo_mes', '¿Hasta qué mes pagó los intereses?'], ['prestamo_capital', '¿Cuánto capital debe hoy?'], ['prestamo_interes', '¿Cuánto interés debe hoy?'], ['prestamo_tasa', 'Tasa mensual']] },
    { id: 'nuevos', nombre: 'Equipos nuevos', cols: [['imei', 'IMEI o serie', 1], ['que', 'Equipo', 1], ['procedencia', 'Nuevo o usado', 1], ['bateria', 'Batería %', 1], ['bodega', 'Bodega', 1], ['fecha', 'Fecha en que llegó', 1], ['proveedor', 'Proveedor', 1], ['pedido', 'Pedido (si es de uno)', 1], ['costo_usdt', 'Costo en USDT', 1], ['tasa', 'Tasa a la que lo pagó', 1], ['costo_cop', 'o costo en pesos', 1], ['nota', 'Nota', 1], ['color', 'Color', 1, 1]] },
    { id: 'equipos', nombre: 'Equipos por revisar', cols: [['id', 'Código (no tocar)'], ['imei', 'IMEI o serie'], ['que', 'Equipo'], ['estado', 'Está en la app como'], ['ubicacion', 'Ubicación en la app'], ['donde', '¿Dónde está hoy?', 1], ['costo_usdt', 'Costo en USDT', 1], ['tasa', 'Tasa a la que lo pagó', 1], ['costo_cop', 'o costo en pesos', 1], ['nota', 'Nota'], ['imei_nuevo', 'IMEI correcto (si está mal)', 1, 1], ['color', 'Color (si falta o está mal)', 1, 1], ['bateria', 'Batería % (si falta o está mal)', 1, 1]] },
    { id: 'facturas', nombre: 'Facturas', cols: [['id', 'Código (no tocar)'], ['que', 'Factura'], ['cliente', 'Cliente'], ['fecha_app', 'Fecha en la app'], ['valor', 'Valor'], ['debe', 'Debe en la app'], ['saldo', 'Saldo de HOY (si cambió)', 1], ['fecha', 'Fecha correcta (si falta)', 1], ['nota', 'Nota'], ['valor_nuevo', 'Valor correcto (si está mal)', 1, 1]] },
    { id: 'deudas', nombre: 'Deudas de antes', cols: [['fecha', 'Fecha', 1], ['cliente', 'Cliente', 1], ['numero', 'Número (si tiene)', 1], ['que', 'Qué es', 1], ['valor', 'Valor', 1], ['debe', 'Debe hoy', 1], ['nota', 'Nota', 1]] },
    { id: 'ventas', nombre: 'Facturas nuevas', cols: [['fecha', 'Fecha', 1], ['cliente', 'Cliente', 1], ['imei', 'IMEI o serie', 1], ['equipo', 'Equipo', 1], ['precio', 'Precio', 1], ['forma', 'Contado o crédito', 1], ['abono', '¿Cuánto abonó?', 1], ['medio', 'Medio de pago', 1], ['nota', 'Nota', 1], ['numero', 'Número de la factura (si ya tiene)', 1, 1]] },
    { id: 'abonos', nombre: 'Abonos', cols: [['fecha', 'Fecha', 1], ['cliente', 'Cliente', 1], ['valor', 'Valor', 1], ['medio', 'Medio de pago (vacío = no suma en ninguna cuenta)', 1], ['factura', 'Factura (vacía = la más vieja)', 1], ['nota', 'Nota', 1]] },
    { id: 'consignaciones', nombre: 'Consignación', cols: [['id', 'Código (no tocar)'], ['cliente', 'Cliente'], ['que', 'Equipo'], ['imei', 'IMEI o serie'], ['entregado', 'Entregado'], ['precio', 'Precio'], ['abonado', 'Abonado en la app'], ['paso', '¿Qué pasó?', 1], ['pagado', 'Total que ha pagado', 1], ['fecha', 'Fecha', 1], ['nota', 'Nota']] },
    { id: 'entregas', nombre: 'Consignación nueva', cols: [['fecha', 'Fecha', 1], ['cliente', 'Cliente', 1], ['imei', 'IMEI o serie', 1], ['equipo', 'Equipo', 1], ['precio', 'Precio', 1], ['abonado', '¿Cuánto ha pagado?', 1], ['nota', 'Nota', 1]] },
    { id: 'pedidos', nombre: 'Pedidos', cols: [['pedido', 'Pedido', 1], ['proveedor', 'Proveedor', 1], ['fecha', 'Fecha', 1], ['equipo', 'Equipo', 1], ['cantidad', 'Cantidad', 1], ['valor_usdt', 'Valor de cada uno en USDT', 1], ['llegaron', '¿Cuántos llegaron?', 1], ['nota', 'Nota', 1]] },
    { id: 'pagos', nombre: 'Pagos y fletes', cols: [['pedido', 'Pedido', 1], ['que', 'Qué es', 1], ['pagado', '¿Ya se pagó?', 1], ['fecha', 'Fecha', 1], ['usdt', 'USDT', 1], ['tasa', 'Tasa de ese día', 1], ['desde', 'Pagado desde', 1], ['nota', 'Nota', 1]] },
    { id: 'gastos', nombre: 'Gastos por revisar', cols: [['id', 'Código (no tocar)'], ['fecha_app', 'Fecha'], ['que', 'Descripción'], ['valor', 'Valor'], ['categoria_app', 'Categoría en la app'], ['categoria', 'Categoría correcta', 1], ['nota', 'Nota']] },
    { id: 'gastos_nuevos', nombre: 'Gastos nuevos', cols: [['fecha', 'Fecha', 1], ['que', 'Descripción', 1], ['valor', 'Valor', 1], ['categoria', 'Categoría', 1], ['desde', 'Pagado desde (vacío = no sale de ninguna cuenta)', 1]] }
  ];

  function clave(t) { return UI.norm(t).replace(/[^a-z0-9%$]+/g, ' ').trim(); }
  function lleno(v) { return v !== null && v !== undefined && String(v).trim() !== ''; }

  /** La plantilla lleva escondida una hoja con lo que decía al descargarla: así se sabe qué escribió la persona y qué venía de la app. */
  function hojaOriginal(d) {
    var filas = [['plantilla', '', 'fecha', d.fecha]];
    HOJAS.forEach(function (H) {
      var x = d.hojas[H.id];
      function guardar(quien, k, v) { if (lleno(v)) filas.push([H.id, quien, k, v]); }
      if (H.datos) H.datos.forEach(function (c) { guardar(c[0], 'valor', (x || {})[c[0]]); });
      else (x || []).forEach(function (f) { H.cols.forEach(function (c) { if (c[2]) guardar(f.id || f.nombre, c[0], f[c[0]]); }); });
    });
    return { nombre: 'Original', encabezados: ['Hoja', 'Fila', 'Dato', 'Valor'], filas: filas, oculta: true };
  }
  function leerOriginal(libro) {
    var hoja = libro.filter(function (x) { return x.nombre === 'Original'; })[0], o = { fecha: '', hojas: {} };
    ((hoja && hoja.filas) || []).slice(1).forEach(function (f) {
      if (f[0] === 'plantilla') { o.fecha = String(f[3] || ''); return; }
      if (!lleno(f[0]) || !lleno(f[1]) || !lleno(f[3])) return;
      var h1 = o.hojas[f[0]] = o.hojas[f[0]] || {};
      (h1[f[1]] = h1[f[1]] || {})[f[2]] = f[3];
    });
    return o.fecha ? o : null;
  }

  /** El nombre de una hoja sin lo que agrega Numbers (" - Tabla 1") ni la fecha de una actualización ("Clientes 22-dic"). */
  function deHoja(nombre) { return clave(nombre).replace(/ (tabla|table) \d+$/, '').replace(/ \d{1,2} (ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)$/, ''); }
  /** Hojas que acompañan a la plantilla y no traen datos para cargar. */
  var SIN_DATOS = ['leame', 'por confirmar', 'cuentas por cliente', 'listas', 'categorias de gasto', 'original'];

  /** Hojas del Excel → {hojas:{id:[{fila, …}]}, originales, leidas:[nombres], problemas:[textos]} */
  function interpretar(libro) {
    var out = {}, leidas = [], problemas = [], usadas = [];
    HOJAS.forEach(function (H) {
      var hoja = libro.filter(function (x) { return deHoja(x.nombre) === clave(H.nombre); })[0];
      if (!hoja) return;
      usadas.push(hoja);
      var filas = [];
      if (H.datos) {
        var porTexto = {};
        H.datos.forEach(function (d) { porTexto[clave(d[1])] = d[0]; });
        hoja.filas.forEach(function (f, i) { // lo escrito va en la celda siguiente al nombre del dato, aunque hayan corrido las columnas
          for (var j = 0; j < f.length; j++) { var k = porTexto[clave(f[j])]; if (k) { if (lleno(f[j + 1])) filas.push({ fila: i + 1, clave: k, valor: f[j + 1] }); return; } }
        });
      } else {
        var enc = -1, pos = {};
        for (var i = 0; i < Math.min(hoja.filas.length, 15) && enc < 0; i++) {
          var col = {};
          hoja.filas[i].forEach(function (c, j) { if (lleno(c) && col[clave(c)] === undefined) col[clave(c)] = j; });
          if (H.cols.filter(function (c) { return col[clave(c[1])] !== undefined; }).length >= Math.ceil(H.cols.filter(function (c) { return !c[3]; }).length / 2)) { enc = i; pos = col; }
        }
        if (enc < 0) { problemas.push('En la hoja "' + hoja.nombre + '" no encontré la fila de los títulos.'); return; }
        var perdidas = H.cols.filter(function (c) { return !c[3] && pos[clave(c[1])] === undefined; }).map(function (c) { return c[1]; });
        if (perdidas.length) problemas.push('En la hoja "' + hoja.nombre + '" no encontré: ' + perdidas.join(', ') + '. Esos datos no se cargan.');
        var soloNota = [];
        hoja.filas.slice(enc + 1).forEach(function (f, k) {
          var o = { fila: enc + k + 2 }, algo = false, ejemplo = false;
          H.cols.forEach(function (c) {
            var v = f[pos[clave(c[1])]];
            if (!lleno(v)) return;
            if (/^ejemplo/i.test(String(v).trim())) ejemplo = true;
            o[c[0]] = v;
            if (c[2]) algo = true;
          });
          if (algo && !ejemplo) filas.push(o);
          else if (algo && k) problemas.push('En la hoja "' + hoja.nombre + '", la fila ' + o.fila + ' dice "EJEMPLO" y no se carga. Si es de verdad, borre esa palabra.');
          else if (!algo && lleno(o.nota)) soloNota.push(o.fila);
        });
        if (soloNota.length) problemas.push('En la hoja "' + hoja.nombre + '", ' + (soloNota.length === 1 ? 'la fila ' + soloNota[0] + ' solo trae' : 'las filas ' + soloNota.slice(0, 12).join(', ') + (soloNota.length > 12 ? '…' : '') + ' solo traen') + ' una nota, y la nota sola no cambia nada. Escriba el dato en su columna.');
      }
      leidas.push(hoja.nombre);
      if (filas.length) out[H.id] = filas;
    });
    libro.filter(function (x) { return leidas.length && deHoja(x.nombre) === 'por confirmar'; }).forEach(function (x) { // las preguntas que acompañan a una actualización: contestarlas ahí no cambia nada
      var col = -1, cuales = [];
      x.filas.forEach(function (f) {
        if (col < 0) { f.forEach(function (c, j) { if (clave(c) === 'su respuesta') col = j; }); return; }
        if (lleno(f[col]) && lleno(f[0])) cuales.push(f[0]);
      });
      if (cuales.length) problemas.push('La app no lee lo que contestó en la hoja "' + x.nombre + '" (' + (cuales.length === 1 ? 'pregunta ' : 'preguntas ') + cuales.join(', ') + '): escribirlo ahí no cambia nada. Lo demás sí lo puede guardar, y eso se corrige después en la app, como dice esa misma hoja.');
    });
    libro.forEach(function (x) {
      if (leidas.length && usadas.indexOf(x) === -1 && SIN_DATOS.indexOf(deHoja(x.nombre)) === -1) problemas.push('La hoja "' + x.nombre + '" no es de la plantilla y no se carga. Si le cambió el nombre, póngale el que tenía.');
    });
    return { hojas: out, originales: leerOriginal(libro), leidas: leidas, problemas: problemas };
  }

  function plantilla(boton, msg) {
    boton.disabled = true;
    U.vaciar(msg);
    API.llamar('datosPlantilla').then(function (d) {
      var hojas = HOJAS.map(function (H) {
        var x = d.hojas[H.id];
        if (H.datos) return { nombre: H.nombre, encabezados: ['Dato', 'Escriba aquí'], llenar: [0, 1], filas: H.datos.map(function (c) { var v = (x || {})[c[0]]; return [c[1], lleno(v) ? v : null]; }) };
        return { nombre: H.nombre, encabezados: H.cols.map(function (c) { return c[1]; }), llenar: H.cols.map(function (c) { return c[2]; }), filas: (x || []).map(function (f) { return H.cols.map(function (c) { return lleno(f[c[0]]) ? f[c[0]] : null; }); }) };
      });
      hojas.push({ nombre: 'Categorías de gasto', encabezados: ['Nombres que puede escribir en "Categoría"'], filas: d.categorias.map(function (c) { return [c]; }) });
      hojas.push(hojaOriginal(d));
      XLSX_JOTA.descargar('JOTA_datos_' + U.hoyISO() + '.xlsx', hojas);
      msg.appendChild(U.aviso('ok', 'Descargado. Llene las columnas de título amarillo, solo lo que falta o cambió, guárdelo y súbalo aquí mismo.'));
    }).catch(function (e) { msg.appendChild(U.aviso('error', e.message)); }).then(function () { boton.disabled = false; });
  }

  /** La tabla de una lista larga: primero unas pocas filas, y un botón para verlas todas. */
  function lista(filas, cols, tope) {
    var caja = h('div');
    function pintar(todas) {
      U.vaciar(caja).appendChild(P.tabla(cols, todas ? filas : filas.slice(0, tope)));
      if (!todas && filas.length > tope) caja.appendChild(h('button', { type: 'button', class: 'btn btn-peq', style: 'margin-top:8px', onClick: function () { pintar(true); } }, 'Ver los ' + filas.length));
    }
    pintar(false);
    return caja;
  }

  /** Lo que conviene mirar antes de guardar: no detiene la carga, pero puede ser algo que ya estaba en la app con otra fecha u otro valor. */
  function avisosDe(hojas) {
    return (hojas || []).reduce(function (l, x) { return l.concat((x.avisos || []).map(function (a) { return { hoja: x.nombre, fila: a.fila, que: a.que, detalle: a.detalle }; })); }, []);
  }
  function tarjetaAvisos(avisos, hecho) {
    return h('section', { class: 'card pila', 'data-avisos-carga': '1' },
      h('h2', { style: 'margin:0' }, (hecho ? 'Quedó para revisar' : 'Revise antes de guardar') + ' (' + avisos.length + ')'),
      U.aviso('adv', hecho ? 'Lo demás ya quedó guardado. Mire estos casos: si algo está dos veces, quite en la app el que sobra.' : 'Esto no impide guardar. Si algo sobra o está repetido, quítelo del Excel y súbalo otra vez.'),
      lista(avisos, [{ t: 'Revise', prin: true, v: function (f) { return f.que || 'Fila ' + f.fila; } }, { t: 'Hoja', v: function (f) { return f.hoja; } }, { t: 'Fila', v: function (f) { return f.fila; } }, { t: 'Por qué', v: function (f) { return f.detalle.charAt(0).toUpperCase() + f.detalle.slice(1); } }], 25));
  }

  /** Tarjeta de una hoja con sus problemas y sus cambios. */
  function informeHoja(x, hecho) {
    var card = h('section', { class: 'card pila', 'data-carga': x.id }), n = x.cambios.length, m = x.problemas.length;
    card.appendChild(h('h2', { style: 'margin:0' }, x.nombre));
    card.appendChild(h('p', { class: 'nota', style: 'margin:0' }, [
      n ? n + (hecho ? (n === 1 ? ' cambio guardado' : ' cambios guardados') : (n === 1 ? ' cambio' : ' cambios')) : 'Sin cambios',
      m ? m + (m === 1 ? ' fila con problema' : ' filas con problema') + ' (no se ' + (m === 1 ? 'carga' : 'cargan') + ')' : '', x.iguales ? x.iguales + ' ya ' + (x.iguales === 1 ? 'estaba' : 'estaban') + ' en la app' : ''].filter(Boolean).join(' · ')));
    if (m) card.appendChild(lista(x.problemas, [{ t: 'Por revisar', prin: true, v: function (f) { return f.que || 'Fila ' + f.fila; } }, { t: 'Fila', v: function (f) { return f.fila; } }, { t: 'Qué pasa', v: function (f) { return h('span', { class: 'negativo' }, f.motivo); } }], 40));
    if (n) card.appendChild(lista(x.cambios, [{ t: hecho ? 'Guardado' : 'Va a cambiar', prin: true, v: function (f) { return f.que || 'Fila ' + f.fila; } }, { t: 'Fila', v: function (f) { return f.fila; } }, { t: 'Cambio', v: function (f) { return f.detalle; } }], 25));
    return card;
  }

  S.cargar = function (ctx) {
    var root = U.vaciar(ctx.root), msg = h('div', { class: 'mensajes' }), res = h('div', { class: 'pila', style: 'gap:16px' }), turno = 0;
    var btnPlantilla = h('button', { type: 'button', class: 'btn', 'data-plantilla': '1' }, '⬇ Descargar la plantilla con los datos de hoy');
    btnPlantilla.addEventListener('click', function () { plantilla(btnPlantilla, msg); });
    var archivo = h('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', class: 'sr', 'aria-label': 'Elegir el Excel' });
    var btnArchivo = h('button', { type: 'button', class: 'btn btn-pri', 'data-subir': '1', onClick: function () { archivo.click(); } }, '⬆ Elegir el Excel');
    archivo.addEventListener('change', function () { var f = archivo.files[0]; archivo.value = ''; if (f) revisar(f); });

    root.appendChild(h('section', { class: 'card pila' },
      h('h2', { style: 'margin:0' }, 'Cargar datos desde Excel'),
      h('p', { style: 'margin:0' }, 'Sirve la plantilla de abajo o cualquier Excel con esas mismas hojas: saldos de cuentas, teléfonos y márgenes de clientes, equipos que llegaron, costos, saldos de facturas, deudas de antes, ventas nuevas, abonos, consignación, pedidos y gastos.'),
      h('p', { class: 'nota', style: 'margin:0' }, 'Primero verá qué va a cambiar y qué filas tienen algo por corregir; nada se guarda hasta que usted lo confirme. Puede subirlo por partes o más de una vez: solo cuenta lo que usted escribió o cambió desde la última vez, y lo que ya entró no se repite.'),
      h('div', { class: 'acciones' }, btnArchivo, btnPlantilla), archivo, msg));
    root.appendChild(res);

    function revisar(f) {
      var mio = ++turno;
      ctx.limpiarAvisos(); // "Se guardaron…" era del archivo anterior
      U.vaciar(res); U.vaciar(msg).appendChild(U.aviso('info', 'Leyendo ' + f.name + '…'));
      btnArchivo.disabled = true;
      ctx.versionVieja().then(function (si) { // la de antes no conoce las hojas nuevas: diría que el archivo está malo
        if (!si) return XLSX_JOTA.leer(f);
        if (mio === turno) { U.vaciar(msg); ctx.avisar('error', 'Esta página es de la versión anterior de JOTA y puede no leer bien este archivo. Toque Actualizar y elíjalo otra vez.'); } // arriba, junto al botón: aquí abajo no se alcanza a ver en el celular
      }).then(function (libro) {
        if (!libro) return null;
        var d = interpretar(libro);
        if (!d.leidas.length) throw new Error('El archivo "' + f.name + '" no tiene las hojas de la plantilla (Cuentas, Clientes, Facturas…). Mire que haya escogido el que es y elíjalo otra vez.');
        if (!Object.keys(d.hojas).length) throw new Error('El archivo no trae nada escrito todavía. Llene las celdas que cambiaron y súbalo de nuevo.');
        return API.llamar('cargarDatos', { hojas: d.hojas, originales: d.originales }).then(function (r) { if (mio === turno) mostrar(f.name, d, r); });
      }).catch(function (e) { if (mio === turno) { U.vaciar(msg).appendChild(U.aviso('error', e.message)); msg.scrollIntoView({ block: 'nearest' }); } }).then(function () { btnArchivo.disabled = false; });
    }

    function mostrar(nombre, d, r) {
      U.vaciar(msg);
      d.problemas.forEach(function (p) { msg.appendChild(U.aviso('adv', p)); });
      var n = 0, m = 0, avisos = avisosDe(r.hojas), conAlgo = r.hojas.filter(function (x) { n += x.cambios.length; m += x.problemas.length; return x.cambios.length || x.problemas.length; });
      U.vaciar(res);
      if (!conAlgo.length) { res.appendChild(U.aviso('ok', 'Todo lo de ' + nombre + ' ya está en la app: no hay nada que cambiar.')); if (avisos.length) res.appendChild(tarjetaAvisos(avisos, true)); return; }
      if (avisos.length) res.appendChild(tarjetaAvisos(avisos, !n));
      conAlgo.forEach(function (x) { res.appendChild(informeHoja(x)); });
      if (!n) { res.insertBefore(U.aviso('adv', 'No hay cambios para guardar. Cada fila señalada dice qué corregir: en el archivo (y lo sube otra vez) o en la app.'), res.firstChild); return; }
      var guardar = UI.botonGuardar('Guardar ' + n + (n === 1 ? ' cambio' : ' cambios'), {
        accion: 'cargarDatos', datos: function () { return { hojas: d.hojas, originales: d.originales, aplicar: true }; },
        alGuardar: function (x) {
          U.vaciar(res); U.vaciar(msg);
          var g = 0, q = 0;
          ((x && x.hojas) || []).forEach(function (y) { g += y.cambios.length; q += y.problemas.length; });
          ctx.avisar('ok', x ? (g === 1 ? 'Se guardó 1 cambio.' : 'Se guardaron ' + g + ' cambios.') + (q ? (q === 1 ? ' Queda 1 fila' : ' Quedan ' + q + ' filas') + ' por corregir.' : '') : 'Los cambios quedaron guardados.');
          var quedan = avisosDe(x && x.hojas);
          if (quedan.length) res.appendChild(tarjetaAvisos(quedan, true));
          ((x && x.hojas) || []).filter(function (y) { return y.cambios.length || y.problemas.length; }).forEach(function (y) { res.appendChild(informeHoja(y, true)); });
          window.scrollTo(0, 0);
        }
      });
      guardar.setAttribute('data-guardar-carga', '1');
      res.appendChild(guardar.mensajes);
      res.appendChild(UI.barraTotal(h('div', null, h('b', null, n + (n === 1 ? ' cambio' : ' cambios')), h('div', { class: 'nota' }, m ? m + (m === 1 ? ' fila con problema no se carga' : ' filas con problema no se cargan') : avisos.length ? 'Mire primero lo que hay por revisar, arriba' : 'Todas las filas están bien')), guardar));
    }
    return Promise.resolve();
  };
})();
