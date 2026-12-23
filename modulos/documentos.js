/* JOTA · remisión, recibo, consignación, estado de cuenta y lista de precios: vista previa, PDF, WhatsApp e impresión (window.Docs).
 *
 * Cada documento se arma una sola vez como un "modelo" (encabezado, destinatario y bloques) y de ahí salen la vista previa, el PDF
 * y el texto de WhatsApp: así lo que se ve en pantalla es lo que recibe el cliente.
 * La librería de PDF (vendor/jspdf) se carga al abrir un documento, nunca al abrir la app. */
(function () {
  'use strict';
  var h = U.h, P = Pantallas.ui, cop = U.cop, fecha = U.fecha;

  // ---------- textos ----------
  function lleno(x) { return x !== '' && x !== null && x !== undefined; }
  function unir(lista, sep) { return lista.filter(lleno).join(sep || ' · '); }
  function cuantos(n) { return n === 1 ? '1 equipo' : U.entero(n) + ' equipos'; }
  var telTxt = UI.telTxt; // 573001234567 → 300 123 4567
  /** "$ 3.700" y "87 %" no se parten entre dos renglones. */
  function fijo(s) { return String(s || '').replace(/\$ /g, '$\u00a0').replace(/ %/g, '\u00a0%'); }
  /** "IPHONE 15 USADO 128GB AZUL" → "iPhone 15 128 GB Azul (usado)". Con la procedencia no se repite "usado": va en la columna de condición. */
  function nombreEquipo(s, procedencia) {
    var n = P.tituloPalabras(s).replace(/(\d)\s?(gb|tb|mm)\b/gi, function (x, d, u) { return d + ' ' + (/mm/i.test(u) ? 'mm' : u.toUpperCase()); })
      .replace(/\b(Gps|Lte|Usb(-c)?|Ssd|Ram|Cpu|Gpu|Nfc|Xdr|Oled|Anc|\d+w)\b/g, function (x) { return x.toUpperCase(); }).replace(/ (De|Del|La|El|Con|Sin|En|Para|Y)(?= )/g, function (x) { return x.toLowerCase(); }).replace(/\b(\d)g\b/g, '$1G').replace(/\bEsim\b/g, 'eSIM').replace(/\bWi-?fi\b/g, 'Wi-Fi');
    if (procedencia !== 'nuevo' && /\bUsad[oa]\b/.test(n)) n = n.replace(/\s*\bUsad[oa]\b/g, '') + (procedencia ? '' : ' (usado)');
    return n.trim() || 'Equipo';
  }
  /** "IPHONE 17 256GB NEGRO, IPAD AIR 128GB y 2 más" (como lo resume el servidor) */
  function nombreVarios(s) { var m = String(s).match(/^(.*?)( y \d+ más)?$/); return m[1].split(', ').map(function (x) { return nombreEquipo(x); }).join(', ') + (m[2] || ''); }
  function condicion(e) {
    var p = UI.norm(e.procedencia);
    if (!p || p === 'nuevo') return p ? 'Nuevo' : '';
    var t = p === 'retoma' ? 'Usado' : U.procTxt(p);
    return t.charAt(0).toUpperCase() + t.slice(1) + (e.bateria_pct ? ' · batería\u00a0' + e.bateria_pct + '\u00a0%' : '');
  }
  function codigo(e) { return e.imei || e.serie || '—'; }
  function codigoTxt(e) { return !e.imei && !e.serie ? 'sin IMEI' : (/^\d{15}$/.test(e.imei) ? 'IMEI ' : 'Serie ') + codigo(e); }
  /** Nombre del archivo: sin tildes ni signos que algún equipo no acepte. Un cliente de nombre largo se recorta para que quepa la fecha. */
  function archivo(partes) { return unir(partes.map(function (x) { return String(x || '').slice(0, 55).trim(); }), ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).trim() + '.pdf'; }

  // ---------- piezas de los modelos ----------
  function lineasEmpresa(e) {
    return [e.documento && (/[a-z]/i.test(e.documento) ? e.documento : 'NIT ' + e.documento), unir([e.direccion, e.ciudad]), unir([e.telefono && 'Tel. ' + telTxt(e.telefono), e.correo])].filter(Boolean);
  }
  function destinatario(titulo, c) {
    var tel = c.telefono && 'Tel. ' + telTxt(c.telefono), juntos = unir([tel, c.correo]);
    return { titulo: titulo, nombre: c.nombre, lineas: [c.documento && 'NIT o C.C. ' + c.documento, unir([c.direccion, c.ciudad])].concat(juntos.length > 58 ? [tel, c.correo] : [juntos]).filter(Boolean) };
  }
  /* Tablas. Columnas: t título, w ancho en mm (sin w ocupa lo que sobra), a 'd' a la derecha; m: puesto en el celular
   * (i1 = izquierda, renglón 1; d2 = derecha, renglón 2; no = no sale); pre y post: lo que acompaña al dato en el celular, donde no se ven los títulos.
   * Filas: {c: [celdas]}, {banda: título de grupo}, {sub, val: detalle de la fila de arriba}; sigue: otra línea del mismo grupo. de: a quién pertenece, por si la página se corta ahí.
   * pie: [texto, total] o [nota]. */
  function tablaEquipos(lista, tituloPrecio, conEstado) {
    var ESTADO = { en_consignacion: 'En consignación', vendida: 'Vendido', devuelta: 'Devuelto' };
    return {
      k: 'tabla',
      cols: [{ t: 'N.º', w: 10, m: 'n' }, { t: 'Equipo', m: 'i1' }, { t: 'IMEI o serie', w: 34, m: 'i2', cod: true }, { t: 'Condición', w: conEstado ? 24 : 38, m: 'd2' }]
        .concat(conEstado ? [{ t: 'Estado', w: 26, m: 'i3' }] : [], [{ t: tituloPrecio, w: 30, a: 'd', m: 'd1', neg: true }]),
      filas: lista.map(function (e, i) {
        return { c: [String(i + 1), nombreEquipo(e.producto, e.procedencia), codigo(e), condicion(e) || '—'].concat(conEstado ? [ESTADO[e.estado] || e.estado] : [], [cop(e.precio_cop)]) };
      })
    };
  }
  /** Equipos en el texto de WhatsApp. Con muchos, el mensaje los resume por referencia (los IMEI van en el PDF); al copiar salen todos. */
  function textoEquipos(lista, completo) {
    if (completo || lista.length <= 10) {
      return lista.map(function (e, i) { return (i + 1) + '. ' + nombreEquipo(e.producto, e.procedencia) + '\n    ' + unir([codigoTxt(e), condicion(e)]) + '\n    ' + cop(e.precio_cop); });
    }
    var grupos = {}, orden = [];
    lista.forEach(function (e) {
      var k = nombreEquipo(e.producto, e.procedencia) + (e.procedencia && e.procedencia !== 'nuevo' ? ' (usado)' : '');
      if (!grupos[k]) { grupos[k] = { n: 0, v: 0 }; orden.push(k); }
      grupos[k].n++; grupos[k].v += e.precio_cop;
    });
    return orden.map(function (k) { return '• ' + grupos[k].n + ' × ' + k + ': ' + cop(grupos[k].v); }).concat('El detalle con cada IMEI va en el PDF.');
  }
  function renglones(partes) { return partes.filter(function (x) { return x !== null && x !== undefined && x !== false; }).join('\n').replace(/\n{3,}/g, '\n\n').trim(); }

  // ---------- los cinco documentos ----------
  var TIPOS = {
    remision: {
      nombre: 'Remisión', accion: 'datosRemision', soporte: 'venta', pedido: function (o) { return { venta_id: o.id }; },
      modelo: function (d) {
        var e = d.empresa, n = d.equipos.length, alDia = d.hoy === d.fecha ? 'Saldo pendiente' : 'Saldo al ' + fecha(d.hoy), b = [];
        if (n) b.push(tablaEquipos(d.equipos, 'Precio'));
        else b.push({ k: 'texto', texto: d.devueltos.length ? 'Todos los equipos de esta remisión fueron devueltos.' : 'Esta remisión se registró con su valor total, sin el detalle de los equipos.' });
        b.push({ k: 'totales', filas: [['Total' + (n ? ' (' + cuantos(n) + ')' : ''), cop(d.total_cop), d.anulada ? 'saldo' : 'fuerte']].concat(d.anulada ? [] : [['Pagado', cop(d.abonado), ''], [alDia, cop(d.saldo), 'saldo']]) });
        if (d.anulada) b.push({ k: 'texto', texto: 'Remisión anulada' + (d.anulada_fecha ? ' el ' + fecha(d.anulada_fecha) : '') + '. No tiene validez como soporte de entrega ni de cobro.', rojo: true });
        if (d.pagos.length) {
          b.push({
            k: 'tabla', titulo: 'Pagos recibidos', chica: true, cols: [{ t: 'Fecha', w: 26, m: 'i2' }, { t: 'Medio de pago', w: 46, m: 'i1' }, { t: 'Detalle', m: 'i3' }, { t: 'Valor', w: 30, a: 'd', m: 'd1', neg: true }],
            filas: d.pagos.map(function (p) { return { c: [p.fecha ? fecha(p.fecha) : '—', p.medio, fijo(p.detalle), cop(p.monto_cop)] }; })
          });
        }
        if (d.devueltos.length && n) {
          b.push({
            k: 'tabla', titulo: 'Equipos devueltos (no suman en el total)', chica: true, cols: [{ t: 'Equipo', m: 'i1' }, { t: 'IMEI o serie', w: 40, m: 'i2', cod: true }, { t: 'Precio', w: 30, a: 'd', m: 'd1' }],
            filas: d.devueltos.map(function (x) { return { c: [nombreEquipo(x.producto, x.procedencia), codigo(x), cop(x.precio_cop)] }; })
          });
        }
        if (d.observacion) b.push({ k: 'texto', titulo: 'Observaciones', texto: d.observacion });
        if (e.condiciones && !d.anulada) b.push({ k: 'texto', titulo: 'Condiciones y garantía', texto: e.condiciones, chico: true });
        if (!d.anulada) b.push({ k: 'firmas', izq: ['Entrega', e.nombre], der: ['Recibe', d.recibe || d.cliente.nombre] });
        return {
          titulo: 'Remisión', numero: d.numero, anulada: d.anulada, para: destinatario('Entregado a', d.cliente), bloques: b, elaboro: d.usuario, archivo: archivo(['Remision', d.numero, d.cliente.nombre]),
          derecha: [['Fecha', fecha(d.fecha)], ['Forma de pago', d.forma_pago]].concat(d.vence ? [['Vence', fecha(d.vence)]] : []),
          texto: function (completo) {
            return renglones([
              '*' + e.nombre + '*', '*Remisión' + (d.numero ? ' N.º ' + d.numero : '') + '*' + (d.anulada ? ' (ANULADA)' : ''), d.fecha ? 'Fecha: ' + fecha(d.fecha) : null, 'Cliente: ' + d.cliente.nombre, d.recibe ? 'Recibe: ' + d.recibe : null, ''
            ].concat(textoEquipos(d.equipos, completo), ['', '*Total: ' + cop(d.total_cop) + '*'], d.anulada ? [] : [
              d.abonado ? 'Pagado: ' + cop(d.abonado) : null, d.saldo ? '*Saldo: ' + cop(d.saldo) + '*' + (d.vence ? ' (vence el ' + fecha(d.vence) + ')' : '') : '*Pagada en su totalidad*', '', 'Gracias por su compra.'
            ]));
          }
        };
      }
    },

    recibo: {
      nombre: 'Recibo de abono', accion: 'datosRecibo', soporte: 'abono', pedido: function (o) { return { abono_id: o.id }; },
      modelo: function (d) {
        // si después se le devolvió una parte, el recibo lo dice: si no, lo aplicado y lo que queda a favor no suman lo que pagó
        var devuelto = (d.devuelto || []).length ? 'De este abono se le devolvieron ' + d.devuelto.map(function (x) { return cop(x.monto_cop) + ' el ' + fecha(x.fecha); }).join(' y ') + '.' : '';
        var e = d.empresa, medio = unir([d.medio, d.detalle]), b = [{ k: 'valor', etiqueta: 'La suma de', valor: cop(d.monto_cop), letras: d.en_letras }];
        if (d.anulado) b.push({ k: 'texto', texto: 'Recibo anulado: este abono ya no cuenta como pago.', rojo: true });
        if (d.aplicado.length) {
          b.push({
            k: 'tabla', titulo: 'Facturas a las que se aplicó', cols: [{ t: 'Factura', w: 34, m: 'i1', neg: true, pre: 'Factura ' }, { t: 'Fecha', m: 'i2' }, { t: 'Valor aplicado', w: 42, a: 'd', m: 'd1', neg: true }, { t: d.hoy === d.fecha ? 'Saldo de la factura' : 'Saldo al ' + fecha(d.hoy), w: 46, a: 'd', m: 'd2', pre: 'Saldo ' }],
            filas: d.aplicado.map(function (a) { return { c: [a.numero || '—', fecha(a.fecha), cop(a.monto_cop), a.saldo ? cop(a.saldo) : 'Pagada'] }; })
          });
        }
        if (devuelto) b.push({ k: 'texto', texto: devuelto });
        if (d.sin_aplicar) b.push({ k: 'texto', texto: (d.aplicado.length || devuelto ? 'Los ' + cop(d.sin_aplicar) + ' restantes quedan' : 'Este abono queda') + ' a su favor para la próxima factura.' });
        if (!d.anulado) b.push({ k: 'totales', filas: (d.a_favor ? [['Saldo a su favor', cop(d.a_favor), 'fuerte']] : []).concat([['Saldo pendiente al ' + fecha(d.hoy), cop(d.saldo_cliente), 'saldo']]) });
        if (d.nota) b.push({ k: 'texto', titulo: 'Observaciones', texto: d.nota });
        if (!d.anulado) b.push({ k: 'firmas', izq: ['Recibe', e.nombre], der: ['Entrega', d.cliente.nombre] });
        return {
          titulo: 'Recibo de abono', numero: d.numero, anulada: d.anulado, sello: 'ANULADO', para: destinatario('Recibimos de', d.cliente), bloques: b, elaboro: d.usuario, archivo: archivo(['Recibo', d.numero, d.cliente.nombre]),
          derecha: [['Fecha', fecha(d.fecha)], ['Medio de pago', d.medio]].concat(d.detalle ? [['Detalle', fijo(d.detalle)]] : []),
          texto: function () {
            return renglones([
              '*' + e.nombre + '*', '*Recibo de abono N.º ' + d.numero + '*' + (d.anulado ? ' (ANULADO)' : ''), 'Fecha: ' + fecha(d.fecha), 'Recibimos de: ' + d.cliente.nombre, '*Valor: ' + cop(d.monto_cop) + '*', d.en_letras, 'Medio: ' + medio,
              d.aplicado.length ? '\nSe aplicó a:' : ''
            ].concat(d.aplicado.map(function (a) { return '• Factura ' + a.numero + ': ' + cop(a.monto_cop) + (a.saldo ? ' (saldo ' + cop(a.saldo) + ')' : ' (pagada)'); }), d.anulado ? [] : [
              devuelto ? '\n' + devuelto : '', d.a_favor ? 'Saldo a su favor: ' + cop(d.a_favor) : null, '*Saldo pendiente: ' + cop(d.saldo_cliente) + '*', '', 'Gracias por su pago.'
            ]));
          }
        };
      }
    },

    consignacion: {
      nombre: 'Entrega en consignación', accion: 'datosConsignacion', soporte: 'consignacion', pedido: function (o) { return { lote: o.id }; },
      modelo: function (d) {
        var e = d.empresa, n = d.equipos.length, cambio = d.equipos.some(function (x) { return x.estado !== 'en_consignacion'; });
        var propiedad = 'Los equipos relacionados se entregan en consignación: siguen siendo propiedad de ' + e.nombre + ' hasta que se paguen o se devuelvan.';
        var abono = d.abonado_cop, falta = Math.max(d.pendiente_cop - abono, 0), totales = [['Total (' + cuantos(n) + ')', cop(d.total_cop), cambio || abono ? 'fuerte' : 'saldo']];
        if (cambio) totales.push(['Sigue en consignación al ' + fecha(d.hoy), cop(d.pendiente_cop), abono ? '' : 'saldo']);
        if (abono) totales.push(['Ya abonado', cop(abono), ''], ['Falta por pagar', cop(falta), 'saldo']);
        return {
          titulo: 'Entrega en consignación', numero: d.numero, sinNo: true, para: destinatario('Entregado a', d.cliente), elaboro: d.usuario, archivo: archivo(['Consignacion', d.numero, d.cliente.nombre]),
          derecha: [['Fecha de entrega', fecha(d.fecha)], ['Equipos', U.entero(n)]],
          bloques: [tablaEquipos(d.equipos, 'Precio a cobrar', cambio), { k: 'totales', filas: totales }, { k: 'texto', titulo: 'Condición de la entrega', texto: propiedad }]
            .concat(d.nota ? [{ k: 'texto', titulo: 'Observaciones', texto: d.nota }] : [], e.condiciones ? [{ k: 'texto', titulo: 'Condiciones y garantía', texto: e.condiciones, chico: true }] : [], [{ k: 'firmas', izq: ['Entrega', e.nombre], der: ['Recibe', d.recibe || d.cliente.nombre] }]),
          texto: function (completo) {
            return renglones([
              '*' + e.nombre + '*', '*Entrega en consignación' + (d.numero ? ' ' + d.numero : '') + '*', 'Fecha: ' + fecha(d.fecha), d.recibe ? 'Cliente: ' + d.cliente.nombre : null, 'Recibe: ' + (d.recibe || d.cliente.nombre), ''
            ].concat(textoEquipos(d.equipos, completo), ['', '*Total: ' + cop(d.total_cop) + '*', cambio ? 'Sigue en consignación: ' + cop(d.pendiente_cop) : null, abono ? 'Ya abonado: ' + cop(abono) + '\n*Falta por pagar: ' + cop(falta) + '*' : null, '', propiedad]));
          }
        };
      }
    },

    estado: {
      nombre: 'Estado de cuenta', accion: 'datosEstadoCuenta', MOVS: 15,
      pedido: function (o) { var f = o.filtros || {}; return { cliente_id: o.id || f.cliente_id, desde: o.desde || f.desde || '', hasta: o.hasta || f.hasta || '' }; },
      modelo: function (d, op) {
        var e = d.empresa, b = [], hoy = fecha(String(d.fecha).slice(0, 10)), MAX = TIPOS.estado.MOVS, NOTA = 'Si encuentra alguna diferencia, por favor avísenos.';
        var movs = d.movimientos, anterior = d.saldo_anterior, rango = d.desde || d.hasta;
        var tituloMovs = rango ? 'Movimientos' + (d.desde ? ' desde el ' + fecha(d.desde) : '') + (d.hasta ? ' hasta el ' + fecha(d.hasta) : '') : op.todos ? 'Movimientos' : 'Últimos movimientos';
        if (!rango && !op.todos && movs.length > MAX) { anterior = movs[movs.length - MAX - 1].saldo; movs = movs.slice(-MAX); }
        b.push({ k: 'resumen', cajas: (d.a_favor ? [['Facturas por pagar', cop(d.saldo)], ['Saldo a su favor', cop(d.a_favor)]] : []).concat([['Total a pagar', cop(d.total_a_pagar), true]]) });
        if (d.facturas.length) {
          var filas = [];
          d.facturas.forEach(function (f) {
            filas.push({ c: [f.numero || '—', fecha(f.fecha), f.vence ? fecha(f.vence) : '—', lleno(f.dias) ? U.entero(f.dias) : '—', cop(f.total_cop), cop(f.abonado), cop(f.saldo)] });
            if (op.equipos) (f.detalle || []).forEach(function (x) { filas.push({ sub: unir([nombreEquipo(x.producto), x.imei]), val: cop(x.precio_cop), de: 'Factura ' + f.numero + ' (continuación)' }); });
          });
          b.push({
            k: 'tabla', titulo: 'Facturas por pagar', cols: [{ t: 'Factura', w: 20, m: 'i1', neg: true, pre: 'Factura ' }, { t: 'Fecha', w: 25, m: 'i2' }, { t: 'Vence', w: 25, m: 'i3', pre: 'Vence ' }, { t: 'Días', w: 13, a: 'd', m: 'd3', post: ' días' }, { t: 'Valor', a: 'd', m: 'd2', pre: 'de ' }, { t: 'Pagado', w: 32, a: 'd', m: 'no' }, { t: 'Saldo', w: 32, a: 'd', m: 'd1', neg: true }],
            filas: filas, pie: ['Total', cop(d.saldo)]
          });
        } else b.push({ k: 'texto', texto: 'No tiene facturas pendientes. Gracias por estar al día.' });
        if (d.consignaciones.length) {
          var conAbono = d.consignaciones.some(function (c) { return c.abonado > 0; }), falta = function (c) { return Math.max(c.precio_pactado - (c.abonado || 0), 0); };
          b.push({
            k: 'tabla', titulo: 'Equipos en consignación (no suman en el total a pagar)',
            cols: conAbono ? [{ t: 'Equipo', m: 'i1' }, { t: 'IMEI o serie', w: 34, m: 'i2', cod: true }, { t: 'Entregado', w: 23, m: 'i3', pre: 'Entregado el ' }, { t: 'Precio', w: 25.5, a: 'd', m: 'd2', pre: 'de ' }, { t: 'Abonado', w: 25.5, a: 'd', m: 'd3', pre: 'Abonado ' }, { t: 'Falta', w: 25.5, a: 'd', m: 'd1', neg: true }]
              : [{ t: 'Equipo', m: 'i1' }, { t: 'IMEI o serie', w: 34, m: 'i2', cod: true }, { t: 'Entregado', w: 25, m: 'i3', pre: 'Entregado el ' }, { t: 'Días', w: 13, a: 'd', m: 'd3', post: ' días' }, { t: 'Precio', w: 30, a: 'd', m: 'd1', neg: true }],
            filas: d.consignaciones.map(function (c) {
              return { c: [nombreEquipo(c.producto), c.imei || '—', fecha(c.fecha_entrega)].concat(conAbono ? [cop(c.precio_pactado), c.abonado ? cop(c.abonado) : '—', cop(falta(c))] : [lleno(c.dias) ? U.entero(c.dias) : '—', cop(c.precio_pactado)]) };
            }),
            pie: [cuantos(d.consignaciones.length), cop(d.consignaciones.reduce(function (s, c) { return s + falta(c); }, 0))]
          });
        }
        if (movs.length) {
          b.push({
            k: 'tabla', titulo: tituloMovs, chica: true,
            cols: [{ t: 'Fecha', w: 24, m: 'i2' }, { t: 'Movimiento', m: 'i1' }, { t: 'Cargo', w: 29, a: 'd', m: 'd1' }, { t: 'Abono', w: 29, a: 'd', m: 'd1', pre: '− ' }, { t: 'Saldo', w: 30, a: 'd', m: 'd2', neg: true, pre: 'Saldo ' }],
            filas: (anterior ? [{ c: ['', 'Saldo anterior', '', '', cop(anterior)] }] : []).concat(movs.map(function (m) {
              return { c: [fecha(m.fecha), m.tipo === 'factura' ? unir(['Factura ' + m.numero, m.detalle && nombreVarios(m.detalle)]) : unir([m.tipo === 'devolucion' ? 'Devolución de lo que tenía a favor' : 'Abono', fijo(m.detalle)]), m.cargo ? cop(m.cargo) : '', m.abono ? cop(m.abono) : '', cop(m.saldo)] };
            })), pie: [NOTA]
          });
        } else if (rango) b.push({ k: 'texto', titulo: tituloMovs, texto: 'No hay movimientos en esas fechas.' + (anterior ? ' El saldo venía en ' + cop(anterior) + '.' : '') });
        if (!movs.length) b.push({ k: 'texto', texto: NOTA, chico: true });
        return {
          titulo: 'Estado de cuenta', numero: '', grande: hoy, para: destinatario('Cliente', d.cliente), bloques: b, archivo: archivo(['Estado de cuenta', d.cliente.nombre, String(d.fecha).slice(0, 10)]),
          derecha: d.facturas.length ? [['Facturas pendientes', U.entero(d.facturas.length)]].concat(lleno(d.dias) ? [['La más antigua', d.dias === 1 ? '1 día' : U.entero(d.dias) + ' días']] : []) : [],
          texto: function () {
            return renglones([
              '*' + e.nombre + '*', '*Estado de cuenta* al ' + hoy, d.cliente.nombre, '', d.a_favor && !d.saldo ? '*Saldo a su favor: ' + cop(d.a_favor) + '*' : '*Total a pagar: ' + cop(d.total_a_pagar) + '*', d.a_favor && d.saldo ? '(facturas ' + cop(d.saldo) + ' menos ' + cop(d.a_favor) + ' a su favor)' : null,
              d.facturas.length ? '\n*Facturas por pagar*' : '\nNo tiene facturas pendientes.'
            ].concat(d.facturas.map(function (f) { return '• ' + (f.numero || 'Sin número') + (f.fecha ? ' del ' + fecha(f.fecha) : '') + (f.dias > 0 ? ' (' + f.dias + (f.dias === 1 ? ' día)' : ' días)') : '') + ': ' + cop(f.saldo); }),
              d.consignaciones.length ? ['', '*En consignación* (no suma en el total)'].concat(d.consignaciones.map(function (c) { return '• ' + unir([nombreEquipo(c.producto), c.imei]) + ': ' + cop(c.precio_pactado) + (c.abonado ? ' (abonado ' + cop(c.abonado) + ')' : ''); })) : [],
              ['', NOTA]));
          }
        };
      },
      opciones: function (d, op, repintar) {
        var n = d.facturas.reduce(function (s, f) { return s + (f.detalle || []).length; }, 0);
        return [
          n ? UI.casilla('Mostrar los equipos de cada factura (' + n + ')', op.equipos, function (si) { op.equipos = si; repintar(); }).nodo : null,
          !d.desde && !d.hasta && d.movimientos.length > TIPOS.estado.MOVS ? UI.casilla('Mostrar todos los movimientos (' + d.movimientos.length + ')', op.todos, function (si) { op.todos = si; repintar(); }).nodo : null
        ];
      }
    },

    lista: {
      nombre: 'Lista de precios', accion: 'datosListaPrecios',
      pedido: function (o) { var f = o.filtros || {}; return { cliente_id: f.cliente_id || '', categoria: f.categoria || '', incluir_reparacion: !!f.incluir_reparacion }; },
      /** filtros.solo (['producto_id|procedencia|Color'] o null): solo lo que se estaba viendo en la pantalla con los filtros puestos. */
      recortar: function (d, o) {
        var solo = o.filtros && o.filtros.solo;
        if (!solo) return;
        d.filtrada = true;
        d.productos = d.productos.filter(function (p) { return solo.indexOf([p.producto_id, p.procedencia || '', P.colorNorm(p.color)].join('|')) >= 0; });
      },
      modelo: function (d, op, repintar) {
        var e = d.empresa, hoy = fecha(String(d.fecha).slice(0, 10)), cats = agruparLista(d.productos), quitadas = op.quitadas = op.quitadas || {}, filas = [], txt = [];
        function colores(l) { return unir(l.colores.map(function (c) { return unir([c.color, op.cantidades ? '(' + c.n + ')' : ''], ' '); }), ', '); }
        function quitar(claves) { return function () { claves.forEach(function (k) { quitadas[k] = true; }); repintar(); }; }
        cats.forEach(function (cat) {
          var grupos = cat.grupos.map(function (g) { return { nombre: g.nombre, lineas: g.lineas.filter(function (l) { return !quitadas[l.clave]; }) }; }).filter(function (g) { return g.lineas.length; });
          if (!grupos.length) return;
          var claves = [];
          grupos.forEach(function (g) { g.lineas.forEach(function (l) { claves.push(l.clave); }); });
          filas.push({ banda: cat.nombre, quitar: quitar(claves), aria: 'Quitar ' + cat.nombre + ' de la lista' });
          txt.push('', '_*' + cat.nombre.toUpperCase() + '*_');
          grupos.forEach(function (g) {
            txt.push('*' + g.nombre + '*');
            g.lineas.forEach(function (l, i) {
              var col = colores(l);
              filas.push({ c: [i ? '' : g.nombre, col, cop(l.precio)], sigue: i > 0, de: g.nombre, quitar: quitar([l.clave]), aria: 'Quitar ' + unir([g.nombre, col], ' ') + ' de la lista' });
              txt.push((col ? col + ': ' : '') + '*' + cop(l.precio) + '*');
            });
          });
        });
        var fin = 'Precios sujetos a cambio y disponibilidad.';
        return {
          titulo: 'Lista de precios', numero: '', grande: hoy, para: d.cliente ? { titulo: 'Preparada para', nombre: d.cliente, lineas: [] } : null, derecha: [], archivo: archivo(['Lista de precios', d.cliente, String(d.fecha).slice(0, 10)]),
          bloques: [filas.length ? { k: 'tabla', cols: [{ t: 'Equipo', w: 78, m: 'i1', neg: true }, { t: op.cantidades ? 'Colores (cantidad)' : 'Colores', m: 'i2' }, { t: 'Precio', w: 32, a: 'd', m: 'd1', neg: true }], filas: filas, pie: [fin] }
            : { k: 'texto', texto: cats.length ? 'Quitó todas las líneas de la lista.' : 'No hay equipos disponibles con precio para esta lista.' }],
          vacia: !filas.length,
          texto: function () { return renglones(['*' + e.nombre + '*', '*Lista de precios* · ' + hoy].concat(txt, ['', '_' + fin + '_', e.telefono ? 'Pedidos: ' + telTxt(e.telefono) : null])); }
        };
      },
      opciones: function (d, op, repintar, ctx) {
        var n = Object.keys(op.quitadas || {}).length, sin = d.productos.filter(function (p) { return !p.precio; }).length;
        return [
          d.filtrada ? h('p', { class: 'nota' }, 'Sale solo lo que tenía filtrado en la pantalla. Para enviar todo, quite los filtros.') : null,
          sin === d.productos.length ? null : h('div', { class: 'doc-op-fila' }, UI.casilla('Mostrar cantidades', op.cantidades, function (si) { op.cantidades = si; U.store.set('doc_cantidades', si); repintar(); }).nodo,
            n ? h('button', { type: 'button', class: 'btn', 'data-reponer': '1', onClick: function () { op.quitadas = {}; repintar(); } }, 'Volver a poner lo quitado (' + n + ')') : h('span', { class: 'nota' }, 'Toque × para quitar una línea antes de enviar.')),
          sin ? h('p', { class: 'nota' }, (sin === 1 ? '1 referencia no tiene precio y no sale en la lista. ' : sin + ' referencias no tienen precio y no salen en la lista. ') + (ctx.admin ? 'Puede fijarlo en Ventas › Lista de precios.' : 'El administrador puede ponérselo.')) : null
        ];
      }
    }
  };

  /**
   * Productos con precio → [{nombre (categoría), grupos:[{nombre (modelo y capacidad), lineas:[{precio, clave, colores:[{color, n}]}]}]}]. Los colores del mismo precio van juntos.
   * Un color sale una sola vez: si tiene dos precios (un usado y una retoma, o un producto repetido) va el mayor, como en la lista, donde manda el más costoso.
   */
  function agruparLista(productos) {
    var ORDEN = { iPhone: 1, iPad: 2, Mac: 3, Watch: 4, AirPods: 5, DJI: 6, Otro: 8, 'Sin categoría': 9 }, cats = {};
    function gigas(c) { return (parseInt(c, 10) || 0) * (/TB/i.test(c) ? 1024 : 1); }
    productos.forEach(function (p) {
      if (!p.precio) return;
      var f = P.fichaModelo(p), nuevo = !p.procedencia || p.procedencia === 'nuevo', usado = !nuevo || f.usado;
      var nombre = (/^iPhone /.test(f.familia) && !/^iPhone/i.test(f.nombre) ? 'iPhone ' : '') + f.nombre;
      var texto = nombreEquipo(unir([nombre, f.capacidad], ' '), usado ? 'usado' : 'nuevo') + (usado ? ' (' + (condicion({ procedencia: nuevo ? 'usado' : p.procedencia }) || 'Usado').toLowerCase() + ')' : '');
      var cat = f.categoria === 'Otro' || f.categoria === 'Sin categoría' ? 'Otros' : f.categoria;
      var c = cats[cat] = cats[cat] || { nombre: cat, orden: ORDEN[f.categoria] || 7, grupos: {} };
      var g = c.grupos[texto] = c.grupos[texto] || { nombre: texto, clave: cat + '|' + texto + '|', orden: f.orden, usado: usado, gigas: gigas(f.capacidad), base: nombre, max: 0, colores: {} };
      var k = lleno(p.color) ? P.colorNorm(p.color) : '', x = g.colores[k] = g.colores[k] || { color: k, n: 0, precio: 0 };
      x.n += p.unidades; x.precio = Math.max(x.precio, p.precio);
      g.max = Math.max(g.max, p.precio);
    });
    function valores(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
    function porPrecio(g) {
      var l = {};
      valores(g.colores).forEach(function (x) { (l[x.precio] = l[x.precio] || { precio: x.precio, clave: g.clave + x.precio, colores: [] }).colores.push(x); });
      return valores(l).sort(function (a, b) { return a.precio - b.precio; });
    }
    return valores(cats).sort(function (a, b) { return a.orden - b.orden || a.nombre.localeCompare(b.nombre); }).map(function (c) {
      var lista = valores(c.grupos), tope = {};
      lista.forEach(function (g) { tope[g.base] = Math.max(tope[g.base] || 0, g.max); });
      // Primero lo más nuevo (iPhone 17 antes que el 15); dentro, el modelo más caro, y de cada modelo la capacidad menor primero.
      lista.sort(function (a, b) { return b.orden - a.orden || (a.usado ? 1 : 0) - (b.usado ? 1 : 0) || tope[b.base] - tope[a.base] || a.base.localeCompare(b.base) || a.gigas - b.gigas; });
      return { nombre: c.nombre, grupos: lista.map(function (g) { return { nombre: g.nombre, lineas: porPrecio(g) }; }) };
    });
  }

  // ---------- vista previa ----------
  /** El PDF solo tiene los signos del español (sin emojis): los textos se dejan iguales en la vista previa para que se vea lo que va a salir. */
  function dejarComoPdf(x) {
    if (typeof x === 'string') return limpio(x);
    if (Array.isArray(x)) return x.map(dejarComoPdf);
    if (x && typeof x === 'object') Object.keys(x).forEach(function (k) { if (k !== 'cols') x[k] = dejarComoPdf(x[k]); });
    return x;
  }
  function numeroTxt(m) { return m.numero ? (m.sinNo ? '' : 'N.º ') + m.numero : m.grande || ''; }
  function tablaHtml(b) {
    var cuerpo = h('tbody'), nCols = b.cols.length;
    b.filas.forEach(function (f) {
      var x = f.quitar ? h('button', { type: 'button', class: 'doc-quitar', 'aria-label': f.aria, title: f.aria, onClick: f.quitar }, '×') : null;
      if (f.banda) { cuerpo.appendChild(h('tr', { class: 'doc-banda' }, h('td', { colspan: nCols }, f.banda, x))); return; }
      if (f.sub) { cuerpo.appendChild(h('tr', { class: 'doc-sub' }, h('td', { colspan: nCols - 1 }, f.sub), h('td', { class: 'der' }, f.val))); return; }
      cuerpo.appendChild(h('tr', { class: f.sigue ? 'sigue' : null }, b.cols.map(function (c, i) {
        var v = f.c[i], vacio = !lleno(v) || v === '—', dato = !vacio && /\d/.test(v); // lo que ya viene con su signo menos (una devolución) no lleva otro
        return h('td', { class: unir([c.a === 'd' && 'der', c.neg && 'neg', c.cod && 'cod', 'm-' + c.m, vacio && 'nada'].filter(Boolean), ' ') },
          dato && c.pre && !(c.pre === '− ' && /^[-−]/.test(v)) ? h('span', { class: 'solo-cel' }, c.pre) : null, v, dato && c.post ? h('span', { class: 'solo-cel' }, v === '1' ? c.post.replace(/s$/, '') : c.post) : null, i === nCols - 1 ? x : null);
      })));
    });
    return h('section', { class: 'doc-bloque' }, b.titulo ? h('h4', null, b.titulo) : null, h('table', { class: 'doc-t' + (b.chica ? ' chica' : '') + (b.filas.some(function (f) { return f.quitar; }) ? ' editable' : '') },
      h('thead', null, h('tr', null, b.cols.map(function (c) { return h('th', { scope: 'col', class: c.a === 'd' ? 'der' : null, style: c.w ? 'width:' + (c.w / 1.839).toFixed(1) + '%' : null }, c.t); }))), cuerpo,
      b.pie ? h('tfoot', null, h('tr', null, b.pie.length === 1 ? h('td', { colspan: nCols, class: 'doc-nota' }, b.pie[0]) : [h('td', { colspan: nCols - 1 }, b.pie[0]), h('td', { class: 'der' }, b.pie[1])])) : null));
  }
  function bloqueHtml(b) {
    if (b.k === 'tabla') return tablaHtml(b);
    if (b.k === 'totales') return h('dl', { class: 'doc-totales' }, b.filas.map(function (f) { return h('div', { class: f[2] || null }, h('dt', null, f[0]), h('dd', null, f[1])); }));
    if (b.k === 'valor') return h('div', { class: 'doc-valor' }, h('span', null, b.etiqueta), h('strong', null, b.valor), h('em', null, b.letras));
    if (b.k === 'resumen') return h('div', { class: 'doc-resumen' }, b.cajas.map(function (c) { return h('div', { class: c[2] ? 'fuerte' : null }, h('span', null, c[0]), h('strong', null, c[1])); }));
    if (b.k === 'firmas') return h('div', { class: 'doc-firmas' }, [b.izq, b.der].map(function (f) { return h('div', null, h('b', null, f[0]), h('span', null, f[1]), h('small', null, 'Nombre, documento y firma')); }));
    return h('section', { class: 'doc-bloque doc-texto' + (b.chico ? ' chico' : '') + (b.rojo ? ' rojo' : '') }, b.titulo ? h('h4', null, b.titulo) : null, h('p', null, b.texto));
  }
  function hoja(m, empresa) {
    return h('article', { class: 'doc-hoja' },
      m.anulada ? h('div', { class: 'doc-sello', 'aria-hidden': 'true' }, m.sello || 'ANULADA') : null,
      h('header', { class: 'doc-cab' },
        h('div', { class: 'doc-negocio' }, empresa.logo ? h('img', { src: empresa.logo, alt: 'Logo de ' + empresa.nombre, onError: function (e) { e.target.hidden = true; } }) : null,
          h('div', null, h('b', null, limpio(empresa.nombre)), lineasEmpresa(empresa).map(function (l) { return h('span', null, limpio(l)); }))),
        h('div', { class: 'doc-num' }, h('span', null, m.titulo), h('strong', null, numeroTxt(m)), m.anulada ? h('b', { class: 'doc-anulada' }, m.sello || 'ANULADA') : null)),
      m.para || m.derecha.length ? h('div', { class: 'doc-datos' },
        m.para ? h('div', null, h('span', { class: 'doc-et' }, m.para.titulo), h('b', null, m.para.nombre), m.para.lineas.map(function (l) { return h('span', null, l); })) : h('div'),
        m.derecha.length ? h('dl', null, m.derecha.map(function (x) { return h('div', null, h('dt', null, x[0]), h('dd', null, x[1])); })) : null) : null,
      m.bloques.map(bloqueHtml),
      m.elaboro ? h('p', { class: 'doc-elaboro' }, 'Elaborado por ' + m.elaboro) : null);
  }

  // ---------- PDF ----------
  var libreria = null, logos = {};
  function script(src) {
    return new Promise(function (listo, mal) {
      var s = document.createElement('script');
      s.src = src; s.onload = function () { listo(); }; s.onerror = function () { s.parentNode.removeChild(s); mal(new Error('No se pudo cargar lo necesario para hacer el PDF. Revise el internet e intente de nuevo.')); };
      document.head.appendChild(s);
    });
  }
  function cargarPdf() {
    if (!libreria) {
      libreria = script('./vendor/jspdf/jspdf.umd.min.js').then(function () { return script('./vendor/jspdf/jspdf.plugin.autotable.min.js'); }).then(function () { return window.jspdf.jsPDF; });
      libreria.catch(function () { libreria = null; });
    }
    return libreria;
  }
  /** Logo listo para el PDF, sin fondo transparente y a un tamaño que no lo haga pesado. null si no hay o no se puede leer: el documento sale igual. */
  function prepararLogo(src) {
    if (!src) return Promise.resolve(null);
    if (!logos[src]) {
      logos[src] = new Promise(function (listo) {
        var img = new Image();
        img.onerror = function () { listo(null); };
        img.onload = function () {
          try {
            if (!img.naturalWidth || !img.naturalHeight) { listo(null); return; }
            var k = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
            var g = c.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
            listo({ datos: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height });
          } catch (e) { listo(null); }
        };
        img.src = src;
      });
    }
    return logos[src];
  }
  /** La letra del PDF solo trae los signos del español de siempre: lo demás (emojis, flechas) se quita para que no salgan símbolos raros. Los tabuladores de un texto pegado de Word quedan como un espacio. */
  function limpio(s) {
    return String(s === null || s === undefined ? '' : s).normalize('NFC').replace(/[\u2010-\u2012\u2212]/g, '-').replace(/[\t\u2000-\u200a\u202f]/g, ' ').replace(/\u25cf/g, '\u2022')
      .replace(/[^\n\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, '').replace(/ {2,}/g, ' ').replace(/ ([.,;:])/g, '$1').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  var TINTA = [21, 25, 31], SUAVE = [91, 100, 114], LINEA = [213, 217, 224], FONDO = [243, 245, 248], ACENTO = [31, 78, 140], ROJO = [180, 35, 24];
  /** Modelo → {blob, paginas}. Tamaño carta, medidas en milímetros. */
  function hacerPdf(m, empresa, jsPDF, logo) {
    var doc = new jsPDF({ unit: 'mm', format: 'letter', compress: true }), W = 215.9, H = 279.4, X1 = 16, X2 = W - 16, FIN = H - 18, ARRIBA = 24, y;
    function letra(tam, negrita, color) { doc.setFont('helvetica', negrita ? 'bold' : 'normal'); doc.setFontSize(tam); doc.setTextColor.apply(doc, color || TINTA); }
    function alto(tam) { return tam * 0.3528 * 1.28; }
    function raya(x, yy, x2, color, grueso) { doc.setDrawColor.apply(doc, color || LINEA); doc.setLineWidth(grueso || 0.2); doc.line(x, yy, x2, yy); }
    /** Renglones que caben en ese ancho (la librería mide un poco menos de lo que ocupa la letra). El espacio fijo ya cumplió: escrito mide de más y corre lo que va a la derecha. */
    function partir(s, ancho) { return doc.splitTextToSize(limpio(s), ancho * 0.985).map(function (l) { return l.replace(/\u00a0/g, ' '); }); }
    /** Escribe desde yy (borde de arriba) y devuelve dónde quedó. La letra se escoge antes, con su mismo tamaño. */
    function escribir(s, x, yy, ancho, tam, derecha) {
      partir(s, ancho).forEach(function (l) { doc.text(l, x, yy + tam * 0.3528 * 0.95, derecha ? { align: 'right' } : undefined); yy += alto(tam); });
      return yy;
    }
    function cabe(mm) { if (y + mm > FIN) { doc.addPage(); y = ARRIBA; } }

    // Encabezado: negocio a la izquierda; nombre y número del documento a la derecha
    var xn = X1, yIzq = 14, yDer = 14, finLogo = 14;
    if (logo) {
      var k = Math.min(44 / logo.w, 22 / logo.h);
      doc.addImage(logo.datos, 'JPEG', X1, 13, logo.w * k, logo.h * k, 'logo', 'FAST');
      xn = X1 + logo.w * k + 5; finLogo = 13 + logo.h * k;
    }
    var anchoN = X2 - 66 - xn;
    letra(14, true); yIzq = escribir(empresa.nombre, xn, yIzq, anchoN, 14) + 0.6;
    letra(8.5, false, SUAVE); lineasEmpresa(empresa).forEach(function (l) { yIzq = escribir(l, xn, yIzq, anchoN, 8.5); });
    letra(10, true, ACENTO); yDer = escribir(m.titulo.toUpperCase(), X2, yDer, 62, 10, true) + 0.8;
    if (numeroTxt(m)) { var tn = m.numero ? 19 : 13; letra(tn, true); yDer = escribir(numeroTxt(m), X2, yDer, 62, tn, true); }
    if (m.anulada) {
      letra(10, true, ROJO); var sello = m.sello || 'ANULADA', as = doc.getTextWidth(sello) + 6;
      doc.setDrawColor.apply(doc, ROJO); doc.setLineWidth(0.5); doc.roundedRect(X2 - as, yDer + 0.6, as, 6.6, 1.2, 1.2); doc.text(sello, X2 - 3, yDer + 5.2, { align: 'right' }); yDer += 8;
    }
    y = Math.max(yIzq, yDer, finLogo) + 3;
    raya(X1, y, X2, ACENTO, 0.7); y += 5;

    // Quién recibe y datos del documento
    if (m.para || m.derecha.length) {
      var y1 = y, y2 = y;
      if (m.para) {
        letra(7.5, true, SUAVE); y1 = escribir(m.para.titulo.toUpperCase(), X1, y1, 100, 7.5) + 0.4;
        letra(12, true); y1 = escribir(m.para.nombre, X1, y1, 104, 12) + 0.3;
        letra(9, false, TINTA); m.para.lineas.forEach(function (l) { y1 = escribir(l, X1, y1, 104, 9) + 0.3; });
      }
      m.derecha.forEach(function (x) {
        letra(9, false, SUAVE); doc.text(limpio(x[0]), X2 - 68, y2 + 3.1);
        var libre = 65 - doc.getTextWidth(limpio(x[0]));
        letra(9, true); y2 = escribir(x[1], X2, y2, libre, 9, true) + 1.2;
      });
      y = Math.max(y1, y2) + 4;
    }

    /** Alto de las firmas con su espacio para firmar. Un nombre largo ocupa varios renglones. */
    function altoFirmas(b) { letra(9, false); return 34 + (m.elaboro ? 4 : 0) + (Math.max(partir(b.izq[1], 67).length, partir(b.der[1], 67).length) - 1) * alto(9); }
    /** Lo que hay que dejar libre después de un bloque para que el que sigue, si es el de las firmas, no quede solo en otra hoja. */
    function conFirmas(sigue) { return sigue && sigue.k === 'firmas' ? altoFirmas(sigue) + 5 : 0; }

    /** Opciones de la tabla para estas filas; el pie solo va con las últimas. anchos: los medidos, para que las columnas queden iguales en todas las páginas. */
    function opcionesTabla(b, lista, conPie, anchos) {
      var tam = b.chica ? 8.3 : 9, relleno = b.chica ? 1.35 : 1.8, n = b.cols.length, estilos = {}, pie;
      b.cols.forEach(function (c, i) { estilos[i] = { cellWidth: anchos ? anchos[i] : c.w || 'auto', halign: c.a === 'd' ? 'right' : 'left', fontStyle: c.neg ? 'bold' : 'normal' }; });
      if (b.pie && conPie) {
        pie = b.pie.length === 1 ? [{ content: limpio(b.pie[0]), colSpan: n, styles: { halign: 'left', fontStyle: 'normal', fontSize: 8, textColor: SUAVE, cellPadding: { top: 3, bottom: 1, left: 0, right: 0 } } }]
          : [{ content: limpio(b.pie[0]), colSpan: n - 1, styles: { halign: 'left' } }, { content: limpio(b.pie[1]), styles: { halign: 'right' } }];
      }
      return {
        margin: { left: X1, right: W - X2, top: ARRIBA, bottom: H - FIN }, theme: 'plain', rowPageBreak: 'avoid', showHead: 'everyPage', showFoot: 'lastPage', tableWidth: X2 - X1,
        head: [b.cols.map(function (c) { return limpio(c.t); })], foot: pie ? [pie] : undefined,
        body: lista.map(function (f) {
          if (f.banda) return [{ content: limpio(f.banda), colSpan: n, styles: { fontStyle: 'bold', fontSize: 9.5, textColor: ACENTO, fillColor: [232, 240, 251], cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 } } }];
          if (f.sub) return [{ content: limpio(f.sub), colSpan: n - 1, styles: { fontSize: 7.8, fontStyle: 'normal', textColor: SUAVE, halign: 'left', cellPadding: { top: 0.5, bottom: 0.7, left: 6, right: 2 } } }, { content: limpio(f.val), styles: { fontSize: 7.8, fontStyle: 'normal', textColor: SUAVE, halign: 'right', cellPadding: { top: 0.5, bottom: 0.7, left: 2, right: 2 } } }];
          return f.c.map(limpio);
        }),
        styles: { font: 'helvetica', fontSize: tam, textColor: TINTA, cellPadding: { top: relleno, bottom: relleno, left: 2, right: 2 }, overflow: 'linebreak', valign: 'top' },
        headStyles: { fontStyle: 'bold', fontSize: 8, textColor: TINTA, fillColor: FONDO, valign: 'middle' }, footStyles: { fontStyle: 'bold', fontSize: tam + 0.5, textColor: TINTA }, columnStyles: estilos,
        didParseCell: function (x) {
          if (x.section === 'head') x.cell.styles.halign = b.cols[x.column.index].a === 'd' ? 'right' : 'left';
          if (x.section === 'body' && lista[x.row.index].sigue) x.cell.styles.cellPadding = { top: 0.2, bottom: relleno, left: 2, right: 2 };
        },
        didDrawCell: function (x) { // raya entre filas; no va si la fila siguiente es la continuación de esta
          if (x.section === 'foot') return;
          var otra = x.section === 'body' ? lista[x.row.index + 1] : null;
          if (otra && (otra.sub || otra.sigue)) return;
          raya(x.cell.x, x.cell.y + x.cell.height, x.cell.x + x.cell.width, x.section === 'head' ? LINEA : [230, 233, 238], 0.2);
        }
      };
    }
    /** Alto de cada fila y ancho de cada columna, medidos en un documento aparte. */
    function medir(b) {
      var r = { filas: [], anchos: [], head: 0, foot: 0 };
      new jsPDF({ unit: 'mm', format: 'letter' }).autoTable(Object.assign(opcionesTabla(b, b.filas, true), {
        startY: ARRIBA, didDrawCell: function (x) {
          if (x.section === 'body') r.filas[x.row.index] = x.row.height; else r[x.section] = x.row.height;
          if (x.section === 'head') r.anchos[x.column.index] = x.column.width;
        }
      }));
      return r;
    }
    /**
     * Los cortes de página se escogen aquí: el título de una categoría no se queda sin su primera línea, ni una factura sin su primer equipo, ni el total o las firmas solos en otra página.
     * Si la página empieza a mitad de un modelo o de una factura, se repite cuál es.
     */
    function tabla(b, sigue) {
      var alto = medir(b), n = b.filas.length, tope = FIN - 0.5, titulo = b.titulo ? 6 : 0, partes = [], desde = 0;
      function junto(i) {
        var mm = alto.filas[i];
        while (i + 1 < n && (b.filas[i].banda || (b.filas[i + 1].sub && !b.filas[i].sub))) mm += alto.filas[++i];
        return mm + (i === n - 1 ? alto.foot + conFirmas(sigue) : 0);
      }
      // Una tabla corta que va antes de las firmas (los pagos) pasa completa con ellas
      var inicio = n <= 8 && conFirmas(sigue) ? alto.filas.reduce(function (s, x) { return s + x; }, alto.foot + conFirmas(sigue)) : junto(0);
      if (y + titulo + alto.head + inicio > tope) { doc.addPage(); y = ARRIBA; }
      if (b.titulo) { letra(9.5, true); y = escribir(b.titulo, X1, y, X2 - X1, 9.5) + 1.2; }
      var pos = y + alto.head;
      b.filas.forEach(function (f, i) {
        if (i > desde && pos + junto(i) > tope) { partes.push(b.filas.slice(desde, i)); desde = i; pos = ARRIBA + alto.head + (f.sigue ? 2 : f.sub ? alto.filas[i] : 0); }
        pos += alto.filas[i];
      });
      partes.push(b.filas.slice(desde));
      partes.forEach(function (lista, k) {
        if (k) { doc.addPage(); y = ARRIBA; }
        if (lista[0].sigue) lista[0] = { c: [lista[0].de].concat(lista[0].c.slice(1)) };
        else if (lista[0].sub) lista.unshift({ sub: lista[0].de, val: '' });
        doc.autoTable(Object.assign(opcionesTabla(b, lista, k === partes.length - 1, alto.anchos), { startY: y }));
      });
      y = doc.lastAutoTable.finalY + 5;
    }
    function totales(b, sigue) {
      var ancho = 92, altoT = b.filas.reduce(function (s, f) { return s + (f[2] === 'saldo' ? 9 : 6.4); }, 0);
      b.filas.forEach(function (f) { // la caja crece si la etiqueta y el valor no caben con aire en el medio
        letra(10, true); var e = doc.getTextWidth(limpio(f[0])); letra(12.5, true); ancho = Math.max(ancho, e + doc.getTextWidth(limpio(f[1])) + 13);
      });
      var x = Math.max(X2 - ancho, X1);
      cabe(altoT + 2 + conFirmas(sigue));
      b.filas.forEach(function (f) {
        if (f[2] === 'saldo') {
          doc.setFillColor.apply(doc, FONDO); doc.rect(x, y, X2 - x, 8.4, 'F');
          letra(10, true); doc.text(limpio(f[0]), x + 2.5, y + 5.5); letra(12.5, true); doc.text(limpio(f[1]), X2 - 2, y + 5.7, { align: 'right' }); y += 9;
        } else {
          var fuerte = f[2] === 'fuerte';
          letra(fuerte ? 10 : 9.5, fuerte); doc.text(limpio(f[0]), x + 2.5, y + 4.2); doc.text(limpio(f[1]), X2 - 2, y + 4.2, { align: 'right' }); y += 6.4;
        }
      });
      y += 4.5;
    }
    function valor(b) {
      letra(10.5, false); var letras = partir(b.letras, X2 - X1 - 12), al = 21 + letras.length * alto(10.5);
      cabe(al + 5);
      doc.setFillColor.apply(doc, FONDO); doc.roundedRect(X1, y, X2 - X1, al, 1.5, 1.5, 'F');
      letra(9, false, SUAVE); doc.text(limpio(b.etiqueta), X1 + 6, y + 6.5);
      letra(22, true); doc.text(limpio(b.valor), X1 + 6, y + 15.5);
      letra(10.5, false); escribir(b.letras, X1 + 6, y + 18, X2 - X1 - 12, 10.5);
      y += al + 5.5;
    }
    function resumen(b) {
      var n = b.cajas.length, sep = 4, an = (X2 - X1 - sep * (n - 1)) / n;
      cabe(22);
      b.cajas.forEach(function (c, i) {
        var x = X1 + i * (an + sep);
        doc.setFillColor.apply(doc, c[2] ? ACENTO : FONDO); doc.roundedRect(x, y, an, 16.5, 1.5, 1.5, 'F');
        letra(8.5, false, c[2] ? [255, 255, 255] : SUAVE); doc.text(limpio(c[0]), x + 4, y + 5.8);
        letra(14, true, c[2] ? [255, 255, 255] : TINTA); doc.text(limpio(c[1]), x + 4, y + 12.6);
      });
      y += 21.5;
    }
    function firmas(b) {
      var mm = altoFirmas(b), mas = mm - 34 - (m.elaboro ? 4 : 0);
      cabe(mm); y += 17;
      [[b.izq, X1, X1 + 84], [b.der, X2 - 84, X2]].forEach(function (f) {
        raya(f[1], y, f[2], TINTA, 0.3);
        letra(9, true); doc.text(limpio(f[0][0]), f[1], y + 4.4);
        letra(9, false); escribir(f[0][1], f[1] + 17, y + 1.4, 67, 9);
        letra(7.5, false, SUAVE); doc.text('Nombre, documento y firma', f[1], y + 12 + mas);
      });
      y += 15 + mas;
    }
    function texto(b, sigue) {
      var tam = b.chico ? 8 : 9.5, color = b.rojo ? ROJO : b.chico ? SUAVE : TINTA;
      letra(tam, !!b.rojo); var n = partir(b.texto, X2 - X1).length;
      var firma = n <= 20 ? conFirmas(sigue) : 0; // unas condiciones largas sí se pueden cortar entre dos hojas
      cabe((b.titulo ? 6 : 0) + (firma ? n : Math.min(n, 6)) * alto(tam) + 2 + firma);
      if (b.titulo) { letra(9.5, true); y = escribir(b.titulo, X1, y, X2 - X1, 9.5) + 0.6; }
      letra(tam, !!b.rojo, color);
      partir(b.texto, X2 - X1).forEach(function (l) { cabe(alto(tam)); y = escribir(l, X1, y, X2 - X1 + 5, tam); });
      y += 4;
    }
    m.bloques.forEach(function (b, i) { ({ tabla: tabla, totales: totales, valor: valor, resumen: resumen, firmas: firmas, texto: texto })[b.k](b, m.bloques[i + 1]); });
    if (m.elaboro) { cabe(5); letra(7.5, false, SUAVE); escribir('Elaborado por ' + m.elaboro, X1, y, X2 - X1, 7.5); }

    // Al final, cuando ya se sabe cuántas páginas son: pie, encabezado de las que siguen y sello de anulada
    var paginas = doc.getNumberOfPages(), nombre = unir([m.titulo, numeroTxt(m)], ' ');
    for (var i = 1; i <= paginas; i++) {
      doc.setPage(i);
      if (m.anulada) {
        var s = m.sello || 'ANULADA', t = 40 * Math.PI / 180;
        doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.13 })); letra(98, true, ROJO);
        var ls = doc.getTextWidth(s); doc.text(s, W / 2 - ls / 2 * Math.cos(t) + 11, H / 2 + ls / 2 * Math.sin(t) + 8, { angle: 40 });
        doc.restoreGraphicsState();
      }
      if (i > 1) {
        letra(8.5, true); doc.text(limpio(nombre), X1, 14); letra(8.5, false, SUAVE);
        if (m.para) { var nom = partir(m.para.nombre, 95); doc.text(nom[0] + (nom.length > 1 ? '…' : ''), X2, 14, { align: 'right' }); }
        raya(X1, 17, X2, LINEA, 0.3);
      }
      raya(X1, H - 12.5, X2, LINEA, 0.2); letra(7.5, false, SUAVE);
      doc.text(partir(unir([empresa.nombre, nombre]), 140)[0], X1, H - 8.5);
      doc.text('Página ' + i + ' de ' + paginas, X2, H - 8.5, { align: 'right' });
    }
    doc.setProperties({ title: limpio(unir([nombre, m.para && m.para.nombre])), author: limpio(empresa.nombre) });
    return { blob: doc.output('blob'), paginas: paginas };
  }

  // ---------- ventana ----------
  /** Algunos celulares con lápiz dicen tener ratón: por eso también cuenta una pantalla táctil angosta. */
  function enCelular() { return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.innerWidth < 760); }
  var abierto = '', MARCADO = 'Listo: quedó marcado como enviado.';

  /**
   * Abre un documento para verlo y enviarlo.
   * o: {tipo:'remision' (id = venta) | 'recibo' (id = abono) | 'consignacion' (id = lote) | 'estado' (id = cliente; filtros {desde, hasta}) | 'lista' (filtros {cliente_id, categoria, incluir_reparacion, solo}),
   *     alCambiar({soporte_enviado, soporte_fecha}) cuando se marca o desmarca la casilla de soporte}
   */
  function abrir(ctx, o) {
    var T = TIPOS[o && o.tipo], llave = JSON.stringify([o && o.tipo, o && o.id, o && o.filtros]);
    if (!T || abierto === llave) return null; // un segundo toque no abre otra ventana igual
    abierto = llave;
    var d = null, m = null, op = { cantidades: !!U.store.get('doc_cantidades') }, pdf = null, haciendo = null, vuelta = 0, espera = null, cerrado = false, marco = null, soporte = null, pausa = null;
    var v = U.modal(T.nombre, { alCerrar: function () { cerrado = true; abierto = ''; clearTimeout(espera); soltar(); quitarImpresion(); } });
    v.dlg.classList.add('doc-dlg');
    var mesa = h('div', { class: 'doc-mesa', tabindex: '0', role: 'region', 'aria-label': 'Vista previa' }), opciones = h('div', { class: 'doc-opciones' }), papel = h('div', { class: 'doc-papel' });
    var msg = h('div', { class: 'mensajes doc-msg', 'aria-live': 'polite' }), contacto = h('div', { class: 'doc-contacto' }), casilla = h('div'), detalle = h('p', { class: 'nota doc-detalle' });
    var bEnviar = boton('Enviar por WhatsApp', 'enviar', enviar, 'btn-pri doc-enviar'), bPdf = boton('Descargar PDF', 'pdf', descargarPdf), bCopiar = boton('Copiar texto', 'copiar', copiar), bImprimir = boton('Imprimir', 'imprimir', imprimir);
    var lado = h('aside', { class: 'doc-lado', 'aria-label': 'Enviar' }, msg, bEnviar, h('div', { class: 'doc-botones' }, bPdf, bCopiar, bImprimir), casilla, contacto, detalle);
    mesa.appendChild(opciones); mesa.appendChild(papel);
    v.cuerpo.appendChild(mesa); v.cuerpo.appendChild(lado);
    cargar();
    return v;

    function boton(texto, id, clic, clase) { return h('button', { type: 'button', class: 'btn ' + (clase || ''), 'data-doc': id, onClick: clic }, texto); }
    function activos(si) { [bEnviar, bPdf, bCopiar, bImprimir].forEach(function (b) { b.disabled = !si; }); }
    function decir(tipo, texto, extra) {
      contacto.hidden = false; U.vaciar(msg);
      if (!texto) return;
      msg.appendChild(h('div', { class: 'aviso ' + tipo, role: tipo === 'error' ? 'alert' : 'status' }, h('p', null, texto), extra || null));
      if (extra) quieto();
    }
    /**
     * Medio segundo sin recibir toques en los botones. El segundo de un doble toque bajaría dos archivos, abriría dos chats o,
     * como los botones del aviso salen donde estaban otros, caería en «Sí, ya lo envié» y lo marcaría sin haberlo enviado.
     */
    function quieto() {
      lado.style.pointerEvents = 'none'; clearTimeout(pausa);
      pausa = setTimeout(function () { lado.style.pointerEvents = ''; }, 500);
    }

    function cargar(alListo) {
      activos(false); decir();
      U.vaciar(papel).appendChild(h('div', { class: 'doc-hoja doc-espera' }, 'Preparando el documento…'));
      API.llamar(T.accion, T.pedido(o)).then(function (r) {
        if (cerrado) return;
        d = r;
        if (T.recortar) T.recortar(d, o);
        pintar();
        casilla.textContent = '';
        if (T.soporte) {
          // si algo falla, el aviso sale en esta ventana y no en la pantalla de atrás
          soporte = UI.casillaSoporte(Object.assign({}, ctx, { avisar: decir }), {
            tipo: T.soporte, id: idSoporte(), enviado: d.soporte_enviado, fecha: d.soporte_fecha,
            alCambiar: function (si, f) { cambioSoporte(si, f); if (si) decir('ok', MARCADO); else decir(); }
          });
          casilla.appendChild(soporte.nodo);
        }
        activos(!m.vacia);
        if (alListo) alListo();
      }, function (e) {
        if (cerrado) return;
        U.vaciar(papel).appendChild(h('div', { class: 'doc-hoja doc-espera' }, U.aviso('error', e.message), h('button', { type: 'button', class: 'btn', onClick: function () { cargar(); } }, 'Intentar de nuevo')));
      });
    }
    function idSoporte() { return T.soporte === 'consignacion' ? d.numero || o.id : o.id; }
    function cambioSoporte(si, f) { d.soporte_enviado = si; d.soporte_fecha = f; if (o.alCambiar) o.alCambiar({ soporte_enviado: si, soporte_fecha: f }); }

    function pintar() {
      m = dejarComoPdf(T.modelo(d, op, repintar));
      U.vaciar(v.dlg.querySelector('.dlg-cab h2')).appendChild(h('span', null, m.titulo + ' ', m.numero ? h('span', { class: 'doc-junto' }, numeroTxt(m)) : null));
      v.dlg.setAttribute('aria-label', unir([m.titulo, m.numero && numeroTxt(m)], ' '));
      U.vaciar(opciones); (T.opciones ? T.opciones(d, op, repintar, ctx) : []).forEach(function (n) { if (n) opciones.appendChild(n); });
      U.vaciar(papel).appendChild(hoja(m, d.empresa));
      pintarContacto();
      quitarImpresion();
      soltar();
      haciendo = null; vuelta++; detalle.textContent = '';
      clearTimeout(espera); espera = setTimeout(preparar, 250); // el PDF se deja listo: compartir exige que salga de inmediato al tocar el botón
    }
    function repintar() { var alto = mesa.scrollTop; decir(); pintar(); mesa.scrollTop = alto; activos(!m.vacia); }

    /** Teléfono del cliente al que se le va a enviar. En la lista general no hay cliente: se elige el chat. */
    function telefono() { return o.tipo === 'lista' ? d.telefono : d.cliente.telefono; }
    function idCliente() { return o.tipo === 'lista' ? d.cliente_id : d.cliente.id; }
    function pintarContacto() {
      U.vaciar(contacto);
      if (!idCliente()) return;
      var nombre = o.tipo === 'lista' ? d.cliente : d.cliente.nombre;
      contacto.classList.toggle('falta', !UI.telefonoWa(telefono()));
      if (UI.telefonoWa(telefono())) contacto.appendChild(h('p', { class: 'nota' }, 'WhatsApp de ' + nombre + ': ', h('span', { class: 'doc-junto' }, telTxt(telefono()))));
      else {
        contacto.appendChild(h('p', { class: 'nota' }, nombre + (telefono() ? ' tiene un teléfono que no sirve para WhatsApp: ' + telefono() : ' no tiene teléfono guardado.')));
        contacto.appendChild(boton('Agregar teléfono', 'telefono', agregarTelefono));
      }
    }
    function agregarTelefono(ev) {
      var b = ev.currentTarget;
      b.disabled = true; // mientras llega la ficha: otro toque abriría dos ventanas
      // También los inactivos: si no aparece, la ventana se abriría para un cliente nuevo y quedaría repetido
      UI.leer('listarTerceros', { incluirInactivos: true }).then(function (l) {
        b.disabled = false;
        if (cerrado) return null;
        var t = l.filter(function (x) { return x.id === idCliente(); })[0];
        if (!t) throw new Error('No se encontró la ficha del cliente. Agréguele el teléfono desde Clientes y vuelva a abrir el documento.');
        return Clientes.editar(ctx, t, { tipo: 'cliente', foco: 'telefono_whatsapp' });
      }).then(function (t) {
        if (!t || cerrado) return;
        cargar(function () {
          if (UI.telefonoWa(telefono())) decir('ok', 'Cliente guardado. Ya puede enviar el documento.');
          else decir('adv', 'El cliente sigue sin un teléfono que sirva para WhatsApp.');
        });
      }).catch(function (e) { b.disabled = false; if (!cerrado) decir('error', e.message); });
    }

    // ---------- PDF listo ----------
    /** Libera el PDF anterior, con calma: en el iPhone la descarga lo lee después de que la persona la acepta. */
    function soltar() {
      if (pdf) setTimeout(function (url) { URL.revokeObjectURL(url); }, 60000, pdf.url);
      pdf = null;
    }
    function preparar() {
      clearTimeout(espera);
      var n = vuelta, esta = Promise.all([cargarPdf(), prepararLogo(d.empresa.logo)]).then(function (r) {
        if (cerrado) throw new Error('');
        if (n !== vuelta) return haciendo || preparar(); // el documento cambió mientras cargaba: vale el último
        var x = hacerPdf(m, d.empresa, r[0], r[1]);
        pdf = { blob: x.blob, nombre: m.archivo, paginas: x.paginas, url: URL.createObjectURL(x.blob) };
        detalle.textContent = pdf.nombre + ' · ' + (x.paginas === 1 ? '1 página' : x.paginas + ' páginas');
        return pdf;
      });
      haciendo = esta;
      esta.catch(function () { if (haciendo === esta) haciendo = null; });
      return esta;
    }
    /** Corre fn con el PDF. Si ya está hecho, de inmediato: así el navegador lo reconoce como un toque del usuario. */
    function conPdf(b, fn) {
      function correr(x) { quieto(); fn(x); }
      if (pdf) { correr(pdf); return; }
      var antes = b.textContent, nota = false;
      b.disabled = true; b.textContent = 'Preparando…';
      // La primera vez hay que bajar lo que hace el PDF: con internet lento se le dice qué puede hacer mientras tanto
      var demora = setTimeout(function () { if (cerrado) return; nota = true; decir('info', 'El internet está lento y todavía no baja lo que hace el PDF. Puede esperar, o enviarlo sin PDF con "Copiar texto".'); }, 12000);
      function listo() { clearTimeout(demora); b.disabled = false; b.textContent = antes; if (nota && !cerrado) decir(); }
      (haciendo || preparar()).then(function (x) { listo(); if (!cerrado) correr(x); }, function (e) { listo(); if (!cerrado) decir('error', e.message || 'No se pudo hacer el PDF.'); });
    }
    function bajar(x) {
      var a = h('a', { href: x.url, download: x.nombre });
      v.dlg.appendChild(a); a.click(); v.dlg.removeChild(a);
    }
    function descargarPdf() { conPdf(bPdf, function (x) { bajar(x); decir('ok', 'PDF descargado: ' + x.nombre); }); }

    function copiar() {
      var t = m.texto(true);
      UI.copiar(t).then(function (si) {
        if (si) decir('ok', 'Texto copiado. Péguelo en el chat' + (idCliente() ? '.' : ' o en el grupo.'));
        else decir('adv', 'Este navegador no deja copiar solo. Mantenga presionado el texto y elija Copiar:', h('textarea', { class: 'doc-copia', rows: 6, readonly: true, value: t, onFocus: function (e) { e.target.select(); } }));
      });
    }

    // ---------- WhatsApp ----------
    function enviar() {
      conPdf(bEnviar, function (x) {
        var f = null;
        try { f = new File([x.blob], x.nombre, { type: 'application/pdf' }); } catch (e) { f = null; }
        // En el celular se comparte el archivo; en el computador es más directo abrir el chat del cliente.
        if (enCelular() && f && navigator.share && navigator.canShare && navigator.canShare({ files: [f] })) {
          var texto = m.texto(false), copiado = false;
          UI.copiar(texto).then(function (si) { copiado = si; }); // algunos celulares comparten el PDF sin el texto
          navigator.share({ files: [f], text: texto, title: x.nombre }).then(function () {
            anotarCobro();
            var pegar = copiado ? ' Si WhatsApp no puso el mensaje, péguelo: quedó copiado.' : '';
            if (porMarcar()) preguntar('¿Ya le envió el documento al cliente?' + pegar); else decir('ok', 'Listo.' + pegar);
          }, function (e) {
            if (e && e.name === 'AbortError') decir('info', 'No se envió. Puede intentarlo de nuevo cuando quiera.');
            else if (e && e.name === 'NotAllowedError') decir('info', 'El PDF está listo. Toque otra vez «Enviar por WhatsApp».');
            else if (e && e.name === 'InvalidStateError') decir('info', 'Ya hay una ventana de compartir abierta: elija ahí el chat. Si no la ve, use «Descargar PDF» y adjúntelo en WhatsApp.');
            else porChat(x);
          });
        } else porChat(x);
      });
    }
    function porChat(x) {
      if (idCliente() && !UI.telefonoWa(telefono())) {
        decir('adv', 'Este cliente no tiene un teléfono para WhatsApp.', h('div', { class: 'doc-op-fila' }, boton('Agregar teléfono', 'telefono-2', agregarTelefono, 'btn-pri'), boton('Elegir el chat a mano', 'chat', function () { abrirChat(x); })));
        contacto.hidden = true;
        return;
      }
      abrirChat(x);
    }
    /** El enlace de WhatsApp no acepta textos muy largos: se corta en un renglón completo y el resto va en el PDF. */
    function mensaje() {
      var t = m.texto(false), l = t.split('\n');
      if (encodeURIComponent(t).length <= 5000) return t;
      while (encodeURIComponent(l.join('\n')).length > 4800) l.pop();
      return l.join('\n') + '\n…\nLa información completa va en el PDF.';
    }
    function abrirChat(x) {
      var texto = mensaje(), tel = telefono();
      anotarCobro(); bajar(x); UI.whatsapp(tel, texto);
      preguntar('Se descargó «' + x.nombre + '» y se abrió WhatsApp con el mensaje escrito. ' + (UI.telefonoWa(tel) ? '' : 'Elija el chat. ') + 'Adjunte ahí el PDF descargado y envíelo.',
        h('button', { type: 'button', class: 'btn', 'data-doc': 'otra-vez', onClick: function () { UI.whatsapp(tel, texto); } }, 'Abrir WhatsApp otra vez'));
    }
    /** Mandarle el estado de cuenta a quien debe es cobrarle: queda anotado solo. */
    function anotarCobro() { if (o.tipo === 'estado' && d.saldo > 0) Cobros.enviado(ctx, idCliente(), o.alCambiar); }
    function porMarcar() { return !!T.soporte && !d.soporte_enviado; }
    /** La casilla solo se marca si la persona dice que lo envió: la app no puede saberlo. */
    function preguntar(texto, extra) {
      decir('info', texto, h('div', { class: 'doc-op-fila' }, porMarcar() ? [boton('Sí, ya lo envié', 'si-enviado', marcar, 'btn-pri'), boton('Todavía no', 'no-enviado', function () { decir(); })] : null, extra || null));
    }
    function marcar() {
      var b = msg.querySelector('[data-doc="si-enviado"]');
      b.disabled = true;
      API.llamar('marcarSoporte', { tipo: T.soporte, id: idSoporte(), enviado: true }, { op: API.nuevaOp() }).then(function (r) {
        r = r || { enviado: true, fecha: U.ahoraISO() }; // quedó, pero la respuesta se perdió en la red
        if (cerrado) { if (o.alCambiar) o.alCambiar({ soporte_enviado: r.enviado, soporte_fecha: r.fecha }); return; }
        soporte.poner(r.enviado, r.fecha); cambioSoporte(r.enviado, r.fecha); decir('ok', MARCADO);
      }, function (e) {
        if (cerrado) ctx.avisar('error', 'No se pudo anotar que ya envió el soporte: ' + e.message);
        else decir('error', 'No se pudo anotar que ya lo envió. ' + e.message, h('div', { class: 'doc-op-fila' }, boton('Sí, ya lo envié', 'si-enviado', marcar, 'btn-pri')));
      });
    }

    // ---------- imprimir ----------
    /** En el computador se imprime el mismo PDF. Donde el navegador no abre PDF por dentro (celulares), se imprime la vista previa. */
    function imprimir() {
      if (enCelular() || !navigator.pdfViewerEnabled) {
        imprimirHoja(); quieto(); // después: en el computador todo espera hasta que se cierra la ventana de imprimir
        return;
      }
      conPdf(bImprimir, function (x) {
        quitarImpresion();
        marco = h('iframe', { class: 'doc-marco', title: 'Impresión', tabindex: '-1', 'aria-hidden': 'true' });
        marco.onload = function () { marco.onload = null; try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch (e) { imprimirHoja(); } };
        marco.src = x.url; v.dlg.appendChild(marco);
      });
    }
    function imprimirHoja() {
      quitarImpresion();
      marco = h('div', { class: 'doc-impresion' }, hoja(m, d.empresa));
      document.body.appendChild(marco); document.body.classList.add('doc-imprimiendo');
      window.print(); // la hoja se queda hasta cerrar: Android la vuelve a pedir si se cambia el papel o las páginas
    }
    function quitarImpresion() {
      document.body.classList.remove('doc-imprimiendo');
      if (marco && marco.parentNode) marco.parentNode.removeChild(marco);
      marco = null;
    }
  }

  window.Docs = { abrir: abrir };
})();
