/* Ayuda: cómo se hace cada cosa, en pocos pasos y con un botón que lleva a la pantalla.
 * Lo que va entre ** es el nombre exacto de un botón o de una opción: apps-script/test/ui/ayuda.ui.js revisa que exista. */
(function () {
  'use strict';
  var h = U.h;

  /* [pregunta, ruta 'sección/opción', pasos, quién: 'admin', 'asis' o nada (los dos)]. Un paso {admin: '…', asis: '…'} cambia según quién lo lee. */
  var TEMAS = [
    { titulo: 'Para empezar', temas: [
      ['Buscar un IMEI, un cliente o una factura', 'inicio/resumen', ['En el cuadro de arriba escriba los últimos 4 números del IMEI, el nombre del cliente o el número de la factura. También puede usar el lector o **Cámara**.', 'Toque lo que busca y se abre: la ficha del equipo, la cuenta del cliente o la factura.']],
      ['Completar lo que falta', 'inicio/resumen', ['La tarjeta **Puesta al día** dice qué falta para que las cuentas queden completas. Toque cada renglón para ir a completarlo.', 'Con **Ocultar por hoy** vuelve a salir mañana. Cuando no falte nada, deja de salir.'], 'admin']
    ] },
    { titulo: 'Vender y cobrar', temas: [
      ['Vender', 'ventas/nueva', ['Elija el cliente. Si no está, escriba el nombre y toque **Crear cliente**.', 'Escanee los equipos o tóquelos en la lista. El precio sale solo y lo puede cambiar.',
        'Elija **Crédito** o **Contado**. Si paga una parte ya, marque **Deja un abono ahora**. Si paga con dos medios, toque **Agregar otro medio de pago**.',
        'Si los recoge otra persona, escriba su nombre y cédula en **Quién recibe**: sale en la firma de la remisión y queda guardado para la próxima.', 'Toque **Guardar venta**. Con **Enviar soporte por WhatsApp** marcado, la remisión en PDF se abre sola: toque **Enviar por WhatsApp**.']],
      ['Registrar un abono', 'cartera/abonos', ['Toque **Nuevo abono** y elija el cliente, el medio de pago y el valor.', 'Se paga la factura más vieja y lo que sobra pasa a la siguiente. Antes de guardar se ve cuánto queda debiendo.',
        'Toque **Guardar abono**. Con **Enviar soporte por WhatsApp** marcado, el recibo se abre solo, en imagen: toque **Enviar por WhatsApp**. Lo que pague de más queda a favor del cliente.']],
      ['Enviar la remisión o el recibo y marcar que se envió', 'ventas/facturas', ['Abra la factura y toque **Remisión**. El recibo de un abono está en Cartera › **Abonos**: toque **Recibo**.', 'Toque **Enviar por WhatsApp**. En el celular, elija el chat del cliente. En el computador se abre su chat: pegue la imagen con ' + (/Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl') + ' + V, o adjunte el PDF, que queda en Descargas.', 'Al volver, diga si lo envió y queda marcado. Lo que falta sale con el filtro **Falta enviar** en Facturas y con **Sin enviar** en Abonos.']],
      ['Cobrarle a un cliente', 'cartera/porcobrar', ['Arriba están los más atrasados.', '**Cobrar por WhatsApp** arma el mensaje con lo que debe.', '**Ver cuenta** muestra sus facturas y abonos, y **Enviar estado de cuenta** se lo manda.']],
      ['Anotar qué contestó un cliente y para cuándo prometió pagar', 'cartera/porcobrar', ['Toque **Anotar** en ese cliente: qué contestó y, si prometió, para qué día y cuánto. Lo que le manda por WhatsApp queda anotado solo.',
        'Con **Prometieron para hoy** y **No cumplieron** ve a quién le toca cobrar.', 'Cuando abona lo que prometió, queda cumplido solo. Lo anotado se ve y se corrige en **Ver cuenta**.']],
      ['Enviar la lista de precios', 'ventas/lista', ['Toque **Compartir lista** y quite con la × lo que no quiera enviar.', 'Elija **Enviar por WhatsApp**, **Descargar PDF** o **Copiar texto**.', 'En **Para quién** puede elegir un cliente: salen los precios de él.',
        { admin: 'Un precio fijo se pone en **Editar precios**.' }]],
      ['Saber a cuánto vender un equipo', 'ventas/precio', ['En **Agregar equipos**, escanéelo o tóquelo en la lista. Si dice para qué cliente es, sale el precio de él.', { admin: 'Abajo ve cuánto cuesta y cuánto le gana.' }, 'Con **Vender** pasa a la factura con todo puesto.']],
      ['Enviarle a un cliente su estado de cuenta', 'cartera/estado', ['Elija el cliente: salen sus facturas, sus abonos y cuánto debe hoy.', 'Escoja las fechas y toque **Enviar estado de cuenta**.']],
      ['Poner los WhatsApp que faltan', 'ventas/clientes', ['**Completar datos** le va pidiendo lo que falta de cada cliente.', { admin: 'Si un cliente está dos veces, abra la ficha que quiere conservar y toque **Unir con un repetido**.' }]],
      ['Ponerle un cupo de crédito a un cliente', 'ventas/clientes', ['Abra la ficha del cliente, toque **Editar** y escriba el **Cupo de crédito**. Vacío es sin límite. A uno nuevo se lo puede poner al crearlo con **Nuevo**.',
        'Al venderle a crédito se ve cuánto le queda. Si se pasa, la app pregunta antes de guardar.', 'En Control › Parámetros usted decide si el asistente puede vender por encima del cupo. Si lo hace, a usted le llega el aviso.'], 'admin'],
      ['Corregir o anular una factura', 'ventas/facturas', ['Abra la factura. **Editar** cambia el cliente, la fecha, los precios o la forma de pago.', '**Devolver** regresa un equipo a la bodega y lo quita de la factura.',
        '**Anular** la deja sin valor: los equipos vuelven al inventario, y usted decide si lo que pagó queda a favor del cliente o también se anula.'], 'admin'],
      ['Devolverle plata a un cliente', 'cartera/abonos', ['Si devolvió un equipo que ya había pagado, primero abra la factura y toque **Devolver**: lo que pagó de más queda a su favor.', 'Toque **Devolverle la plata**, elija de qué cuenta sale y cuánto. No cuenta como gasto.',
        'Quiénes tienen plata a favor sale en Cartera › **Abonos**.'], 'admin'],
      ['Algo quedó mal guardado', 'ventas/facturas', ['Las facturas y los abonos solo los corrige el administrador.', 'Escríbale el número de la factura y qué hay que cambiar.'], 'asis']
    ] },
    { titulo: 'Consignación', temas: [
      ['Entregar equipos en consignación', 'cartera/consignacion', ['Toque **Entregar** y elija el cliente.', 'Escanee los equipos y ponga el precio de cada uno: queda fijo desde la entrega.', 'Guarde y toque **Enviar remisión**.']],
      ['El cliente vendió o devolvió', 'cartera/consignacion', ['En **En la calle**, marque los equipos.', '**Vendió** hace la factura, de contado o a crédito.', '**Devolvió** los regresa a la bodega.']]
    ] },
    { titulo: 'Inventario', temas: [
      ['Buscar un equipo', 'inventario/general', ['Escanee el IMEI con **Cámara** o escríbalo y toque **Buscar**.', { admin: 'Toque el equipo para abrir su ficha: dónde está, su historial y cuánto costó.', asis: 'Toque el equipo para abrir su ficha: dónde está y su historial.' }]],
      ['Recibir equipos uno por uno', 'compras/recepcion', ['Lea el código con el lector o con **Encender cámara**.', 'Llene el modelo, la capacidad, el color y la bodega: quedan puestos para el siguiente.', { admin: 'Si son de un pedido, elíjalo arriba y el costo sale solo. Si no, escríbalo en pesos o en USDT.' }, 'Toque **Registrar equipo**. Con la cámara se registra al leer el IMEI; después toque **Escanear la siguiente caja**.']],
      ['Recibir muchos iguales', 'compras/lote', ['Escriba una sola vez la referencia, el color y la bodega.', 'Con **Tomar foto de la etiqueta** de cada caja se leen el IMEI, el serial, el EID y el UPC. Revíselos y toque **Agregar al lote**.', 'Al terminar, toque **Registrar lote**.']],
      ['Trasladar varios a la vez', 'inventario/trasladar', ['Toque los equipos en la lista, escanéelos uno tras otro con **Cámara** o use **Pegar varios IMEI a la vez**.', 'Elija la bodega a la que van y toque **Trasladar**.']],
      ['Contar lo que hay en una bodega', 'inventario/contar', ['Toque **Contar** en la bodega. Escanee los equipos con **Cámara** (espere a que suene antes de pasar al siguiente) o con un lector, pegue una lista o escriba el IMEI: bastan los últimos 4 números.', 'Puede parar cuando quiera: lo contado queda guardado en ese aparato. Al volver, toque **Seguir el conteo**.', 'Al acabar, toque **Terminar conteo**: ve cuáles faltan y cuáles sobran. El inventario no cambia solo.']],
      ['Qué hacer con lo que faltó o sobró en un conteo', 'inventario/contar', ['En **Conteos hechos**, toque el conteo.', 'Lo que la app tenía en otra bodega se pasa para acá con **Trasladar**, varios a la vez. Lo que no existe en la app, con **Recibir**.', { admin: 'Lo que falta, búsquelo primero. Si de verdad no está, toque **Dar de baja**.', asis: 'Lo que falta, búsquelo primero. Si no aparece, avísele al administrador.' }]],
      ['Servicio técnico', 'inventario/servicio', ['Toque **Enviar a servicio**, elija los equipos y qué se les va a hacer.', { admin: 'Cuando vuelva, toque **Ya está listo**: en qué bodega queda y cuánto costó. Ese valor se suma al costo del equipo.', asis: 'Cuando vuelva, toque **Ya está listo** y diga en qué bodega queda.' }, 'Si son varios, márquelos y toque **Ya están listos**.']],
      ['Poner los costos que faltan', 'inventario/productos', ['Abra **Equipos sin costo**.', 'Escriba el costo en pesos o en USDT con su tasa y toque **Guardar costos**. Sin costo no se sabe cuánto gana.'], 'admin']
    ] },
    { titulo: 'Compras', temas: [
      ['Hacer un pedido en USDT y pagarlo por partes', 'compras/pedidos', ['Toque **Nuevo pedido**: proveedor, tasa de ese día, qué pidió y cuánto vale en USDT.', 'Si paga una parte ese día, marque **Pagó algo al hacer el pedido**.', 'Lo que falta lo paga cuando quiera en **Por pagar**, con la tasa de ese otro día. El costo de los equipos se corrige solo.'], 'admin'],
      ['Pagar lo que debe', 'compras/porpagar', ['Toque **Pagar** en la deuda, elija la cuenta y cuánto paga: todo o una parte.', 'Si paga en USDT, escriba la tasa a la que lo pagó.', 'Lo que debe de antes y no es de un pedido se anota en **Anotar una deuda**.',
        'Si llegó menos de lo que pagó, el proveedor le queda debiendo: sale arriba en **Por pagar** y en su ficha. Toque **Usarlos** para pagar con eso otra deuda o para anotar que se lo devolvió.'], 'admin'],
      ['Registrar el flete', 'compras/flete', ['Toque **Registrar flete u otro costo**, elija el pedido y escriba el valor. Se divide por igual entre los equipos.', 'Si todavía no lo ha pagado, déjelo en **Queda por pagar**: aparece en **Por pagar** hasta que lo pague.'], 'admin']
    ] },
    { titulo: 'Precios y ganancia', temas: [
      ['Decidir cuánto ganarle a cada cliente', 'ventas/margenes', ['En **Clientes**, escriba el margen en % o en pesos por equipo. Vacío usa el general.', 'En **General y protección** ponga la ganancia mínima y si la app avisa o bloquea.', 'Al vender también lo puede cambiar solo para esa factura.'], 'admin'],
      ['Poner a mano la tasa del dólar', 'inicio/resumen', ['En la tasa de hoy, toque **Fijar a mano**.', 'Vale hasta las 23:59 de hoy; después vuelve sola la automática.'], 'admin'],
      ['Saber cuánto ganó', 'finanzas/resumen', ['Elija **Semana**, **Mes**, **Año** o **Fechas**.', 'Arriba sale su ganancia neta: la ganancia de lo que ya le pagaron, menos los gastos del negocio.', 'Más abajo está cómo se llega a esa cifra y cuánto tiene hoy el negocio.'], 'admin']
    ] },
    { titulo: 'Plata y bancos', temas: [
      ['Poner los saldos iniciales', 'finanzas/medios', ['Toque **Poner saldos iniciales** (si ya los puso, **Cambiar saldos iniciales**).', 'Diga desde qué día y cuánto había en cada cuenta al empezar ese día. Desde ahí cuenta el resumen del negocio.'], 'admin'],
      ['Agregar una cuenta o prender el 4x1000', 'finanzas/medios', ['Toque **Agregar medio de pago**. Cada cuenta se puede **Modificar** o **Quitar**.', 'Prenda **Cobra 4x1000** donde se lo descuenten: cada salida lo anota sola como gasto financiero.'], 'admin'],
      ['Registrar un gasto', 'finanzas/gastos', ['Toque **Nuevo gasto**: valor, en qué se gastó, categoría y de qué cuenta salió.', 'Las categorías se crean, cambian o quitan en **Administrar categorías**.'], 'admin'],
      ['Dejar un gasto por pagar', 'finanzas/gastos', ['Toque **Nuevo gasto** y, donde pide la cuenta, elija **Todavía no lo he pagado**: a quién se le debe y para cuándo.', 'Baja la ganancia desde su fecha, pero la plata no sale de la cuenta hasta que lo pague.',
        'Cuando lo pague, búsquelo en esa misma lista y toque **Pagar**. No lo registre otra vez.'], 'admin'],
      ['Comprar USDT o pasar plata entre cuentas', 'finanzas/bancos', ['**Comprar o vender USDT** guarda a qué tasa fue.', '**Pasar entre cuentas** mueve la plata entre el banco, el efectivo y la wallet.'], 'admin'],
      ['Cuadrar con el banco', 'finanzas/conciliar', ['Elija la cuenta y escriba el **Saldo que dice el banco** y la fecha del extracto.', 'Marque lo que aparece en el extracto. Si no cuadra, toque **Buscar la diferencia**.', 'Toque **Guardar conciliación**.'], 'admin'],
      ['Pagar intereses o abonar al préstamo', 'finanzas/plan', ['Toque **Registrar pago**: cuánto fue de interés y cuánto de capital.', 'Si cambiaron las condiciones, toque **Ajustar datos**.'], 'admin']
    ] },
    { titulo: 'Control', temas: [
      ['Subir datos desde el Excel', 'control/cargar', ['Toque **Elegir el Excel**. La app muestra qué va a cambiar y qué filas hay que corregir, y guarda cuando usted lo confirma.', 'Para corregir lo que ya está, empiece por **Descargar la plantilla con los datos de hoy**. Puede subirlo varias veces: lo que quedó igual no se repite.', 'Si arriba sale **Revise antes de guardar**, mírelo primero: puede ser un pago o un gasto que ya había anotado en la app.',
        'También sirve para traer lo que no alcanzó a registrar: **Facturas nuevas** con su número, **Abonos**, **Consignación nueva**, **Deudas de antes** y **Gastos nuevos**.'], 'admin'],
      ['¿Todo está cuadrado?', 'control/revisar', ['Toque **Revisar ahora**: la app compara equipos, facturas, abonos, pagos y caja.', 'Si algo no cuadra, le dice qué es y qué hacer. **Abrir** lo lleva a ese dato y **Arreglar** lo corrige, después de decirle qué va a cambiar.', 'También lo revisa sola cada madrugada y, si algo no cuadra, le avisa en Inicio.'], 'admin'],
      ['Ver lo que hizo el asistente', 'inicio/avisos', ['La campana de arriba trae sus ventas, abonos, traslados y entregas. Toque un aviso para abrirlo.', 'Cuando los haya visto, toque **Marcar todos como leídos**.', 'Lo que ha hecho cada persona, con fecha y hora, queda en Control › **Bitácora**.'], 'admin'],
      ['Guardar una copia de todo', 'control/exportar', ['**Resumen para trabajar** trae lo que hay hoy. **Copia completa de todos los datos** trae también lo vendido, lo pagado y lo anulado.', 'Se bajan a este equipo en Excel. Todo sigue guardado en su Google Drive.'], 'admin'],
      ['Darle entrada a otra persona', 'control/usuarios', ['Toque **Agregar usuario** y escriba su correo de Google y su rol.', 'El asistente no ve costos, ganancia, bancos ni gastos.'], 'admin'],
      ['Poner el logo y los datos de la remisión', 'control/empresa', ['Llene el nombre, el NIT, la dirección y la garantía, y toque **Guardar datos**.', 'El logo se sube en **Subir logo**.'], 'admin']
    ] }
  ];

  function pasosDe(t, admin) {
    return t[2].map(function (p) { return typeof p === 'string' ? p : p[admin ? 'admin' : 'asis']; }).filter(Boolean);
  }
  /** Los temas que le sirven a esta persona. → [{titulo, temas: [{pregunta, ruta, pasos}]}] */
  function para(admin) {
    return TEMAS.map(function (g) {
      return { titulo: g.titulo, temas: g.temas.filter(function (t) { return !t[3] || t[3] === (admin ? 'admin' : 'asis'); }).map(function (t) { return { pregunta: t[0], ruta: t[1], pasos: pasosDe(t, admin) }; }) };
    }).filter(function (g) { return g.temas.length; });
  }
  function hayDe(ruta, admin) { return para(admin).some(function (g) { return g.temas.some(function (t) { return t.ruta === ruta; }); }); }
  function conNegrita(texto) { return texto.split('**').map(function (x, i) { return i % 2 ? h('b', null, x) : x; }); }

  Pantallas.S.ayuda = function (ctx) {
    var de = ctx.params.de || '', todos = para(ctx.admin), zona = h('div', { class: 'pila' });
    var busca = UI.buscador('¿Qué quiere hacer?', pintar);
    function tema(t, abierto) {
      var p = t.ruta.split('/'), donde = Menu.buscar(ctx.admin, p[0], p[1]);
      return h('details', { class: 'ayuda-tema', open: abierto || null, 'data-ruta': t.ruta }, h('summary', null, t.pregunta),
        h('ol', { class: 'pasos' }, t.pasos.map(function (x) { return h('li', null, conNegrita(x)); })),
        donde ? h('div', null, h('button', { type: 'button', class: 'btn btn-peq btn-pri', onClick: function () { ctx.ir(p[0], p[1]); } }, 'Ir a ' + donde.sec.label + ' › ' + donde.op.label)) : null);
    }
    function pintar(texto) {
      var partes = UI.norm(texto || '').split(/\s+/).filter(Boolean), n = 0;
      U.vaciar(zona);
      function sirve(t) { var x = UI.norm([t.pregunta].concat(t.pasos).join(' ')); return partes.every(function (p) { return x.indexOf(p) !== -1; }); }
      if (de && !partes.length) { // lo de la pantalla de donde viene, primero y ya abierto
        var suyos = []; todos.forEach(function (g) { g.temas.forEach(function (t) { if (t.ruta === de) suyos.push(t); }); });
        if (suyos.length) zona.appendChild(h('section', { class: 'card ayuda-grupo' }, h('h2', null, 'En la pantalla donde estaba'), suyos.map(function (t) { return tema(t, true); })));
      }
      todos.forEach(function (g) {
        var l = g.temas.filter(function (t) { return sirve(t) && (partes.length || t.ruta !== de); });
        n += l.length;
        if (l.length) zona.appendChild(h('section', { class: 'card ayuda-grupo' }, h('h2', null, g.titulo), l.map(function (t) { return tema(t, partes.length > 0 && n <= 3); })));
      });
      if (!n && partes.length) zona.appendChild(h('div', { class: 'card vacio' }, 'No hay nada con esas palabras. Pruebe con otra, por ejemplo "abono" o "flete".'));
    }
    U.vaciar(ctx.root).appendChild(busca.nodo || busca);
    ctx.root.appendChild(zona);
    pintar('');
  };
  window.Ayuda = { hayDe: hayDe, para: para };
})();
