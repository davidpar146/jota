'use strict';
/** Clientes y proveedores: ficha, guardar, completar contactos, desactivar y unir repetidos. Datos ficticios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base, ADMIN } = require('./base');

/** Lo que el asistente no debe recibir por ningún lado. */
const PROHIBIDO = /costo|margen|utilidad|ganancia|por_pagar|prestamo|usdt"/i;
const avisos = (env, para) => env.filas('notificaciones').filter((n) => !para || n.para === para);

/** Un pedido de 1.000 USDT con 800 ya pagados y un flete de $300.000 sin pagar: se le deben 200 USDT y $300.000. */
function deudas(env, proveedor) {
  env.sembrar('pedidos', [{ id: 'PE-000001', fecha: '2026-12-01', proveedor_id: proveedor, total_usdt: 1000, estado: 'abierto', numero: 'P-1', moneda: 'USDT' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000001', pedido_id: 'PE-000001', producto_id: 'PR-000001', cantidad: 2, valor_unit_usdt: 500, recibidos: 1 }]);
  env.sembrar('cuentas_por_pagar', [
    { id: 'CP-000001', fecha: '2026-12-01', proveedor_id: proveedor, pedido_id: 'PE-000001', concepto: 'mercancia', moneda: 'USDT', valor: 1000, tasa_registro: 3500, estado: 'abierta' },
    { id: 'CP-000002', fecha: '2026-12-05', proveedor_id: proveedor, concepto: 'flete', moneda: 'COP', valor: 300000, estado: 'abierta' },
    { id: 'CP-000003', fecha: '2026-12-06', proveedor_id: proveedor, concepto: 'flete', moneda: 'COP', valor: 999000, estado: 'anulada' }
  ]);
  env.sembrar('pagos_proveedor', [{ id: 'PG-000001', fecha: '2026-12-01', cxp_id: 'CP-000001', proveedor_id: proveedor, pedido_id: 'PE-000001', moneda: 'USDT', monto: 800, tasa: 3500, monto_cop: 2800000 }]);
}

test('ficha del cliente: lo que debe, lo más viejo, lo comprado y la ganancia; el asistente no ve ni margen ni ganancia', () => {
  const env = base([1000000, 2000000, '']);
  env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-12-01' }); // hace 19 días: amarillo (15 a 29)
  env.venta('TE-000001', [['EQ-000002', 2300000]], { fecha: '2026-12-18' });
  env.venta('TE-000001', [['EQ-000003', 900000]], { fecha: '2026-12-19' }); // sin costo cargado
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 500000, fecha: '2026-12-19' }); // paga la más vieja
  env.lock((c) => c.anularAbono_(c.registrarAbono_({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 100000 }, ADMIN).abono, 'prueba'));
  env.sembrar('consignaciones', [
    { id: 'CO-000001', fecha_entrega: '2026-12-19', tercero_id: 'TE-000001', equipo_id: 'EQ-000009', precio_pactado: 1500000, estado: 'en_consignacion' },
    { id: 'CO-000002', fecha_entrega: '2026-12-10', tercero_id: 'TE-000001', equipo_id: 'EQ-000008', precio_pactado: 7000000, estado: 'devuelta' }
  ]);

  const f = env.ok('getTercero', { id: 'TE-000001' });
  // 1.200.000 − 500.000 = 700.000 · + 2.300.000 + 900.000 = 3.900.000 por cobrar
  assert.equal(f.saldo, 3900000);
  assert.deepEqual(f.facturas.map((x) => [x.numero, x.saldo]), [['0001', 700000], ['0002', 2300000], ['0003', 900000]], 'la más vieja primero');
  assert.equal([f.dias, f.semaforo, f.a_favor].join(), '19,amarillo,0');
  assert.equal([f.compras, f.comprado_cop].join(), '3,4400000');
  assert.deepEqual(f.ultimas_ventas.map((x) => x.numero), ['0003', '0002', '0001'], 'la más nueva primero');
  assert.equal(f.ultimos_abonos.length, 1, 'el abono anulado no aparece');
  assert.deepEqual(f.ultimos_abonos[0], { id: f.ultimos_abonos[0].id, fecha: '2026-12-19', medio: 'Efectivo', moneda: 'COP', monto_moneda: 500000, tasa: '', monto_cop: 500000, nota: '', soporte_enviado: false });
  assert.equal([f.consignaciones, f.consignacion_cop].join(), '1,1500000', 'solo lo que sigue donde el cliente');
  // ganancia: (1.200.000 − 1.000.000) + (2.300.000 − 2.000.000) = 500.000; la tercera factura no suma porque le falta el costo
  assert.equal([f.utilidad, f.utilidad_sin_costo].join(), '500000,1');
  // y de esa ganancia solo está pagada la parte del abono: 200.000 × 500.000 / 1.200.000 = 83.333 (el abono anulado no cuenta)
  assert.equal(f.utilidad_realizada, 83333);
  assert.deepEqual(f.margen_efectivo, { tipo: 'pct', valor: 5, origen: 'general' });
  assert.equal(f.plazo, 15);
  assert.deepEqual(f.por_pagar, []);

  const a = env.ok('getTercero', { id: 'TE-000001' }, env.asis);
  assert.equal(JSON.stringify(a).match(PROHIBIDO), null);
  assert.equal([a.saldo, a.facturas.length, a.ultimos_abonos.length, a.comprado_cop].join(), '3900000,3,1,4400000', 'lo demás sí le llega');
  // y el servidor ya no se lo manda aunque no existiera el filtro general
  const crudo = env.ctx.accionGetTercero_({ id: 'TE-000001' }, { email: 'x', rol: 'asistente' });
  assert.equal(JSON.stringify(crudo).match(PROHIBIDO), null);
  assert.equal(env.falla('getTercero', { id: 'TE-000099' }), 'VALIDATION');
});

test('ficha del proveedor: cuentas por pagar en USDT y pesos, pedidos y préstamo; solo el administrador', () => {
  const env = base();
  deudas(env, 'TE-000002');
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'PRESTAMISTA UNO', tipo: 'prestamista', activo: true }]);
  env.sembrar('prestamos', [{ id: 'PS-000001', acreedor_id: 'TE-000005', nombre: 'PRESTAMO UNO', capital: 10000000, saldo_capital: 8000000, tasa_mensual: 0.04, activo: true }]);
  const f = env.ok('getTercero', { id: 'TE-000002' });
  // 200 USDT × 3.700 = 740.000 + 300.000 = 1.040.000
  assert.deepEqual(f.por_pagar.map((c) => [c.concepto, c.moneda, c.valor, c.pagado, c.pendiente, c.pendiente_cop, c.pedido_numero]), [['mercancia', 'USDT', 1000, 800, 200, 740000, 'P-1'], ['flete', 'COP', 300000, 0, 300000, 300000, '']]);
  assert.equal([f.por_pagar_usdt, f.por_pagar_cop, f.por_pagar_total_cop, f.por_pagar_cuentas].join(), '200,300000,1040000,2');
  assert.deepEqual(f.pedidos, [{ id: 'PE-000001', numero: 'P-1', fecha: '2026-12-01', estado: 'abierto', moneda: 'USDT', total: 1000, unidades: 2, recibidas: 1 }]);
  assert.equal([f.saldo, f.compras, f.semaforo].join(), '0,0,');
  assert.deepEqual(f.pagado_de_mas, []);
  const p = env.ok('getTercero', { id: 'TE-000005' });
  assert.deepEqual(p.prestamos, [{ id: 'PS-000001', nombre: 'PRESTAMO UNO', saldo_capital: 8000000 }]);
  assert.equal([p.por_pagar_total_cop, p.prestamo_cop].join(), '0,8000000', 'los mismos totales que trae la lista');

  const lista = env.ok('listarTerceros', { con_deuda: true });
  const de = (id) => lista.find((t) => t.id === id);
  assert.equal([de('TE-000002').por_pagar_usdt, de('TE-000002').por_pagar_cop, de('TE-000002').por_pagar_total_cop, de('TE-000002').por_pagar_cuentas].join(), '200,300000,1040000,2');
  assert.equal([de('TE-000005').prestamo_cop, de('TE-000005').por_pagar_total_cop].join(), '8000000,0');
  assert.equal(de('TE-000001').por_pagar_total_cop, 0, 'a quien no se le debe, cero');
  assert.equal(env.ok('listarTerceros', {}).some((t) => 'por_pagar_usdt' in t), false, 'solo si se pide');
  // una deuda con alguien que no está marcado como proveedor tampoco se pierde
  env.sembrar('cuentas_por_pagar', [{ id: 'CP-000009', fecha: '2026-12-07', proveedor_id: 'TE-000004', concepto: 'otro', moneda: 'COP', valor: 50000, estado: 'abierta' }]);
  assert.equal(env.ok('listarTerceros', { con_deuda: true }).find((t) => t.id === 'TE-000004').por_pagar_total_cop, 50000);
  assert.equal(env.ok('getTercero', { id: 'TE-000004', con_deuda: true }).por_pagar_total_cop, 50000);
  // el asistente ve el contacto del proveedor y nada de la deuda, aunque la pida
  [env.ok('listarTerceros', { con_deuda: true }, env.asis), env.ok('getTercero', { id: 'TE-000002' }, env.asis)].forEach((x) => assert.equal(JSON.stringify(x).match(PROHIBIDO), null));
});

test('crear: nombre en mayúsculas, WhatsApp con indicativo, margen con historial y todo en la bitácora', () => {
  const env = base();
  const t = env.ok('guardarTercero', {
    nombre: '  cliente   ñandú ', tipo: 'cliente', telefono_whatsapp: '300 123 4567', documento: '900.123.456-1', direccion: 'Calle 1 # 2-3', ciudad: 'Bogotá', correo: 'Compras@Ejemplo.com',
    nota: 'paga los viernes', plazo_dias: 30, nivel_precio: 'a', margen_tipo: 'cop', margen_valor: 150000
  });
  assert.deepEqual(t, {
    id: 'TE-000005', nombre: 'CLIENTE ÑANDÚ', tipo: 'cliente', nivel_precio: 'A', ciudad: 'Bogotá', telefono_whatsapp: '573001234567', recibieron: [], documento: '900.123.456-1', direccion: 'Calle 1 # 2-3',
    correo: 'compras@ejemplo.com', plazo_dias: 30, nota: 'paga los viernes', activo: true, margen_tipo: 'cop', margen_valor: 150000, cupo_cop: ''
  });
  const h = env.filas('margenes_hist');
  assert.equal(h.length, 1);
  assert.equal([h[0].tercero_id, h[0].tipo, h[0].valor, h[0].anterior_tipo, h[0].venta_id, h[0].usuario].join(), 'TE-000005,cop,150000,,,' + ADMIN.email);
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'guardarTercero' && b.ref_id === 'TE-000005').length, 1);
  assert.equal(avisos(env).length, 0, 'lo que hace el administrador no se avisa');
  // lo mínimo: solo el nombre
  const m = env.ok('guardarTercero', { nombre: 'solo nombre' });
  assert.equal([m.nombre, m.tipo, m.telefono_whatsapp, m.plazo_dias, m.margen_tipo].join('|'), 'SOLO NOMBRE|cliente|||');
  assert.equal(env.filas('margenes_hist').length, 1, 'sin margen propio no hay historial');
  ['', '   '].forEach((n) => assert.equal(env.falla('guardarTercero', { nombre: n, tipo: 'cliente' }), 'VALIDATION'));
  assert.equal(env.falla('guardarTercero', { nombre: 'X UNO', tipo: 'marciano' }), 'VALIDATION');
  assert.equal(env.falla('guardarTercero', { nombre: 'X UNO', correo: 'no es correo' }), 'VALIDATION');
  assert.equal(env.falla('guardarTercero', { nombre: 'X UNO', plazo_dias: 400 }), 'VALIDATION');
  assert.equal(env.falla('guardarTercero', { nombre: 'X UNO', nivel_precio: 'Z' }), 'VALIDATION');
  assert.equal(env.falla('guardarTercero', { nombre: 'X UNO', margen_tipo: 'pct', margen_valor: 900 }), 'VALIDATION');
  assert.equal(env.filas('terceros').some((x) => x.nombre === 'X UNO'), false, 'si algo está mal no queda nada a medias');
});

test('WhatsApp: se acepta como la gente lo escribe y se rechaza lo incompleto', () => {
  const env = base();
  const tel = (v) => env.ctx.tercerosTelefono_(v);
  const mal = (v) => { try { tel(v); return ''; } catch (e) { return e.apiCode; } };
  [
    ['300 123 4567', '573001234567'], ['(300) 123-4567', '573001234567'], ['+57 300 123 4567', '573001234567'], ['573001234567', '573001234567'], ['0057 300 1234567', '573001234567'],
    ['601 123 4567', '576011234567'], ['+1 (305) 555-0100', '13055550100'], ['0034 600 123 456', '34600123456'], ['+65 8123 4567', '6581234567'], ['1 305 555 0100', '13055550100'], ['(+34) 600 123 456', '34600123456'], ['', ''], [null, ''], [3001234567, '573001234567']
  ].forEach(([de, a]) => assert.equal(tel(de), a, String(de)));
  ['300 123', '30012345678', '57 300 123 456', '+57 300 123 45678', '3001234567 / 3109876543', '2125550100', 'no tiene'].forEach((v) => assert.equal(mal(v), 'VALIDATION', v));
  assert.equal(env.ctx.tercerosTelefonoTexto_('573001234567'), '+57 300 123 4567');
});

test('editar: solo cambia lo que llega; el margen deja historial solo si de verdad cambió', () => {
  const env = base();
  env.ok('guardarTercero', { id: 'TE-000001', ciudad: 'Cali' });
  let f = env.fila('terceros', 'TE-000001');
  assert.equal([f.nombre, f.ciudad, f.telefono_whatsapp, f.plazo_dias, f.nivel_precio, f.tipo].join(), 'CLIENTE UNO,Cali,573000000001,15,B,cliente');
  const bit = () => env.filas('bitacora').filter((b) => b.accion === 'guardarTercero').length;
  assert.equal(bit(), 1);
  env.ok('guardarTercero', { id: 'TE-000001', ciudad: 'Cali', nombre: 'cliente uno', plazo_dias: 15 });
  assert.equal(bit(), 1, 'guardar sin cambios no ensucia la bitácora');

  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 8 });
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 8 }); // igual: no se repite
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'cop', margen_valor: 200000 });
  const t = env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: '', margen_valor: '' }); // vuelve al general
  assert.equal([t.margen_tipo, t.margen_valor].join('|'), '|');
  const h = env.ok('getTercero', { id: 'TE-000001' }).margenes;
  assert.deepEqual(h.map((m) => [m.anterior_tipo, m.anterior_valor, m.tipo, m.valor]), [['cop', 200000, '', ''], ['pct', 8, 'cop', 200000], ['', '', 'pct', 8]], 'lo más nuevo primero');
  assert.deepEqual(Object.keys(h[0]), ['id', 'fecha', 'tercero_id', 'tercero', 'venta_id', 'venta_numero', 'tipo', 'valor', 'anterior_tipo', 'anterior_valor', 'usuario', 'nota']);
  assert.equal(h[0].tercero, 'CLIENTE UNO');

  // un teléfono viejo mal escrito no impide corregir otra cosa, pero sí hay que arreglarlo para cambiarlo
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000004'), { telefono_whatsapp: '12345' }));
  assert.equal(env.ok('guardarTercero', { id: 'TE-000004', telefono_whatsapp: '12345', ciudad: 'Pasto' }).ciudad, 'Pasto');
  assert.equal(env.falla('guardarTercero', { id: 'TE-000004', telefono_whatsapp: '123456' }), 'VALIDATION');
  f = env.ok('guardarTercero', { id: 'TE-000001', telefono_whatsapp: '', plazo_dias: 0 });
  assert.equal([f.telefono_whatsapp, f.plazo_dias].join('|'), '|', 'vacío borra; plazo 0 = el general');
});

test('nombre único entre los activos; el mismo WhatsApp o documento se pregunta', () => {
  const env = base();
  let r = env.api('guardarTercero', { nombre: 'Cliente  Uno', tipo: 'cliente' }, env.admin);
  assert.equal(r.code, 'CONFLICT');
  assert.match(r.error, /Ya existe CLIENTE UNO como cliente/);
  r = env.api('guardarTercero', { nombre: 'proveedor uno', tipo: 'cliente' }, env.admin);
  assert.equal(r.code, 'CONFLICT', 'también si está con otro tipo');
  assert.match(r.error, /Ya existe PROVEEDOR UNO como proveedor\. Use esa ficha .* y queda también como cliente/);
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000003'), { tipo: 'socio' }));
  r = env.api('guardarTercero', { nombre: 'socio uno', tipo: 'proveedor' }, env.asis);
  assert.match(r.error, /SOCIO UNO como socio/, 'dice lo que de verdad es, y algo que el asistente sí puede hacer');
  assert.equal(/toque Editar|Unir/.test(r.error), false);
  assert.equal(env.falla('guardarTercero', { id: 'TE-000004', nombre: 'CLIENTE ÚNO' }), 'CONFLICT', 'las tildes no lo hacen distinto');

  r = env.api('guardarTercero', { nombre: 'CLIENTE TRES', telefono_whatsapp: '300 000 0001' }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_repetido');
  assert.match(r.error, /\+57 300 000 0001 de CLIENTE TRES ya está en la ficha de CLIENTE UNO/);
  assert.equal(env.filas('terceros').length, 4, 'sin confirmar no se crea');
  assert.equal(env.ok('guardarTercero', { nombre: 'CLIENTE TRES', telefono_whatsapp: '300 000 0001', confirmar_repetido: true }).id, 'TE-000005');
  assert.equal(env.falla('guardarTercero', { id: 'TE-000005', ciudad: 'Cali' }), '', 'si no se toca el teléfono no se vuelve a preguntar');

  env.ok('guardarTercero', { id: 'TE-000001', documento: '900.123.456-1' });
  r = env.api('guardarTercero', { id: 'TE-000004', documento: 'NIT 900123456' }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_repetido', 'el mismo NIT escrito de otra forma');

  assert.match(r.error, /guarde y después una las dos fichas con "Unir con un repetido"/, 'las dos fichas ya existen: cancelar no arregla nada');
  r = env.api('guardarTercero', { id: 'TE-000004', documento: 'NIT 900123456' }, env.asis);
  assert.match(r.error, /pídale al administrador que una las dos fichas/);

  // una ficha inactiva no bloquea el nombre, pero se pregunta: casi siempre conviene reactivarla
  env.ok('cambiarEstadoTercero', { id: 'TE-000004', activo: false });
  r = env.api('guardarTercero', { nombre: 'CLIENTE DOS' }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_repetido');
  // con dos cosas por avisar se hace una sola pregunta que dice las dos: un "sí" no puede tapar la que no se mostró
  r = env.api('guardarTercero', { nombre: 'CLIENTE DOS', telefono_whatsapp: '300 000 0001' }, env.admin);
  assert.match(r.error, /^• Ya hubo una ficha con el nombre CLIENTE DOS y está inactiva\. .*\n• El WhatsApp \+57 300 000 0001 de CLIENTE DOS ya está en la ficha de CLIENTE UNO y 1 más\nSi es la misma persona, cancele .* ¿Crear una nueva de todas formas\?$/);
  assert.equal(env.falla('guardarTercero', { nombre: 'CLIENTE DOS', confirmar_repetido: true }), '');
  assert.equal(env.falla('cambiarEstadoTercero', { id: 'TE-000004', activo: true }), 'CONFLICT', 'ya hay otro activo con ese nombre');
});

test('asistente: crea clientes y proveedores y completa contacto; plazo, nivel y margen se ignoran; todo le llega al administrador', () => {
  const env = base();
  const t = env.ok('guardarTercero', { nombre: 'cliente nuevo', tipo: 'cliente', telefono_whatsapp: '3001112233', plazo_dias: 90, nivel_precio: 'A', margen_tipo: 'pct', margen_valor: 1 }, env.asis);
  assert.equal(JSON.stringify(t).match(PROHIBIDO), null);
  let f = env.fila('terceros', t.id);
  assert.equal([f.nombre, f.telefono_whatsapp, f.plazo_dias, f.nivel_precio, f.margen_tipo, f.margen_valor].join('|'), 'CLIENTE NUEVO|573001112233||||');
  assert.equal(env.filas('margenes_hist').length, 0);
  env.ok('guardarTercero', { id: 'TE-000001', ciudad: 'Cali', plazo_dias: 90, margen_tipo: 'pct', margen_valor: 1, nivel_precio: 'C' }, env.asis);
  f = env.fila('terceros', 'TE-000001');
  assert.equal([f.ciudad, f.plazo_dias, f.nivel_precio, f.margen_tipo].join('|'), 'Cali|15|B|');
  const msgs = avisos(env, ADMIN.email).map((n) => n.mensaje);
  assert.deepEqual(msgs, ['Asistente: creó el cliente CLIENTE NUEVO', 'Asistente: cambió los datos de CLIENTE UNO: ciudad']);

  // tipos: puede sumar "proveedor" a un cliente, no quitarle "cliente" ni crear socios o prestamistas
  assert.equal(env.ok('guardarTercero', { id: 'TE-000001', tipo: 'proveedor' }, env.asis).tipo, 'cliente,proveedor');
  assert.equal(env.ok('guardarTercero', { nombre: 'OTRO', tipo: 'proveedor,socio' }, env.asis).tipo, 'proveedor');
  assert.equal(env.falla('guardarTercero', { nombre: 'OTRO MAS', tipo: 'prestamista' }, env.asis), 'VALIDATION');
  assert.equal(env.ok('guardarContactos', { contactos: [{ id: 'TE-000004', ciudad: 'Neiva' }] }, env.asis).guardados, 1);
  ['cambiarEstadoTercero', 'unirTerceros'].forEach((a) => assert.equal(env.falla(a, { id: 'TE-000001', activo: false, repetidos: ['TE-000004'] }, env.asis), 'FORBIDDEN'));
});

test('cambiar el nombre cambia el de su bodega de consignación; quitar el tipo no esconde cuentas vivas', () => {
  const env = base();
  env.sembrar('bodegas', [
    { id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE UNO', tipo: 'consignacion', tercero_id: 'TE-000001', activa: true },
    { id: 'BO-000004', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true },
    { id: 'BO-000005', nombre: 'LOCAL DEL SUR', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }
  ]);
  env.ok('guardarTercero', { id: 'TE-000001', nombre: 'Cliente Primero' });
  env.ok('guardarTercero', { id: 'TE-000004', nombre: 'Cliente Segundo' });
  assert.deepEqual(env.filas('bodegas').slice(2).map((b) => b.nombre), ['CONSIGNACIÓN - CLIENTE PRIMERO', 'CONSIGNACIÓN - CLIENTE SEGUNDO', 'LOCAL DEL SUR'], 'con dos bodegas solo cambia la que llevaba su nombre');

  env.venta('TE-000001', [['EQ-000001', 1200000]]);
  assert.equal(env.falla('guardarTercero', { id: 'TE-000001', tipo: 'proveedor' }), 'VALIDATION', 'tiene una factura: no puede dejar de ser cliente');
  assert.equal(env.ok('guardarTercero', { id: 'TE-000001', tipo: 'proveedor,cliente' }).tipo, 'cliente,proveedor');
  deudas(env, 'TE-000002');
  assert.equal(env.falla('guardarTercero', { id: 'TE-000002', tipo: 'cliente' }), 'VALIDATION');
  assert.equal(env.ok('guardarTercero', { id: 'TE-000004', tipo: 'proveedor' }).tipo, 'proveedor', 'sin movimientos sí se puede');
  env.ok('guardarTercero', { id: 'TE-000004', tipo: 'proveedor,prestamista' });
  env.sembrar('prestamos', [{ id: 'PS-000001', acreedor_id: 'TE-000004', nombre: 'PRESTAMO UNO', capital: 9000000, saldo_capital: 9000000, activo: true }]);
  assert.equal(env.falla('guardarTercero', { id: 'TE-000004', tipo: 'proveedor' }), 'VALIDATION', 'se le debe un préstamo');
  env.lock((c) => c.actualizar_('prestamos', c.buscar_('prestamos', 'id', 'PS-000001'), { saldo_capital: 0 }));
  assert.equal(env.ok('guardarTercero', { id: 'TE-000004', tipo: 'proveedor' }).tipo, 'proveedor', 'ya pagado, sí');
});

test('margen mal escrito en la hoja: la ficha abre, lo dice y se puede corregir; el que se manda mal no queda en 0', () => {
  const env = base();
  env.sembrar('terceros', [
    { id: 'TE-000005', nombre: 'CLIENTE RARO', tipo: 'cliente', margen_tipo: 'porcentaje', margen_valor: 'cinco', activo: true },
    { id: 'TE-000006', nombre: 'CLIENTE ALTO', tipo: 'cliente', margen_tipo: 'pct', margen_valor: 500, activo: true },
    { id: 'TE-000007', nombre: 'CLIENTE BIEN', tipo: 'cliente', margen_tipo: 'pct', margen_valor: '7,5', activo: true }
  ]);
  ['TE-000005', 'TE-000006'].forEach((id) => {
    const f = env.ok('getTercero', { id });
    assert.equal(f.tercero.margen_revisar, true);
    assert.deepEqual(f.margen_efectivo, { tipo: '', valor: '', origen: 'cliente', revisar: true });
    assert.equal(env.ok('guardarTercero', { id, ciudad: 'Cali' }).margen_revisar, true, 'corregir otro dato no lo toca');
    // al asistente no le llega ni que hay algo por revisar
    assert.equal(JSON.stringify([env.ok('getTercero', { id }, env.asis), env.ok('listarTerceros', {}, env.asis)]).match(PROHIBIDO), null);
  });
  assert.deepEqual(env.ok('listarTerceros', {}).filter((t) => t.margen_revisar).map((t) => t.id).sort(), ['TE-000005', 'TE-000006']);
  assert.deepEqual(env.ok('getTercero', { id: 'TE-000007' }).margen_efectivo, { tipo: 'pct', valor: 7.5, origen: 'cliente' });

  let t = env.ok('guardarTercero', { id: 'TE-000005', margen_tipo: 'pct', margen_valor: 5 });
  assert.equal([t.margen_tipo, t.margen_valor, t.margen_revisar].join(), 'pct,5,');
  t = env.ok('guardarTercero', { id: 'TE-000006', margen_tipo: '', margen_valor: '' });
  assert.equal([t.margen_tipo, t.margen_valor, t.margen_revisar].join(), ',,', 'vacío = el general');
  assert.deepEqual(env.filas('margenes_hist').map((m) => [m.tercero_id, m.tipo, m.valor, m.nota]), [
    ['TE-000005', 'pct', 5, 'desde la ficha (en la hoja estaba mal escrito)'], ['TE-000006', '', '', 'desde la ficha (en la hoja estaba mal escrito)']
  ]);

  // lo que no es un número no puede quedar como 0 %: sería venderle al costo
  ['20%', '12abc', 'cinco', true, {}, [5], '..'].forEach((v) => assert.equal(env.falla('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: v }), 'VALIDATION', JSON.stringify(v)));
  assert.equal(env.falla('guardarTercero', { id: 'TE-000001', margen_valor: 5 }), 'VALIDATION', 'sin decir si es % o $');
  assert.equal(env.fila('terceros', 'TE-000001').margen_valor, '');
  env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 8 });
  assert.equal(env.falla('guardarTercero', { id: 'TE-000001', margen_tipo: 'cop' }), 'VALIDATION', '8 % no son $8');
  assert.equal(env.ok('guardarTercero', { id: 'TE-000001', margen_valor: '9,5' }).margen_valor, 9.5, 'solo el valor: conserva el %');
  assert.equal(env.ok('guardarTercero', { id: 'TE-000001', margen_tipo: 'pct', margen_valor: 0 }).margen_valor, 0, 'el 0 escrito a propósito sí vale');
});

test('completar datos: muchos de una vez, todo o nada, con un solo registro y un solo aviso', () => {
  const env = base();
  let r = env.api('guardarContactos', { contactos: [{ id: 'TE-000003', telefono_whatsapp: '3002223344' }, { id: 'TE-000004', telefono_whatsapp: '300' }, { id: 'TE-000099', ciudad: 'Cali' }] }, env.asis);
  assert.equal(r.code, 'VALIDATION');
  assert.match(r.error, /CLIENTE DOS: El WhatsApp "300" no está completo/);
  assert.equal(env.fila('terceros', 'TE-000003').telefono_whatsapp, '', 'si uno está mal no se guarda ninguno');

  r = env.ok('guardarContactos', { contactos: [
    { id: 'TE-000003', telefono_whatsapp: '300 222 3344', documento: '1.020.304', ciudad: ' Cali ', plazo_dias: 90 }, { id: 'TE-000004', telefono_whatsapp: '310 222 3344' }, { id: 'TE-000001', telefono_whatsapp: '573000000001' }
  ] }, env.asis);
  assert.deepEqual(r, { guardados: 2 }, 'el que llegó igual no cuenta');
  const f = env.fila('terceros', 'TE-000003');
  assert.equal([f.telefono_whatsapp, f.documento, f.ciudad, f.plazo_dias].join('|'), '573002223344|1.020.304|Cali|', 'solo entran los datos de contacto');
  assert.equal(env.filas('bitacora').filter((b) => b.accion === 'guardarContactos').length, 1);
  assert.deepEqual(avisos(env, ADMIN.email).map((n) => n.mensaje), ['Asistente: completó los datos de contacto de SOCIO UNO, CLIENTE DOS']);

  // el mismo número en dos fichas: se pregunta (una sola línea) y se puede aceptar
  const dos = { contactos: [{ id: 'TE-000001', telefono_whatsapp: '3005556677' }, { id: 'TE-000004', telefono_whatsapp: '3005556677' }] };
  r = env.api('guardarContactos', dos, env.admin);
  assert.equal([r.code, r.campo, r.error.split('•').length - 1].join(), 'CONFIRMAR,confirmar_repetido,1');
  assert.equal(env.ok('guardarContactos', Object.assign({ confirmar_repetido: true }, dos)).guardados, 2);
  assert.equal(env.falla('guardarContactos', {}), 'VALIDATION');
  assert.equal(env.ok('guardarContactos', { contactos: [{ id: 'TE-000001', ciudad: '' }] }).guardados, 0, 'nada que cambiar');
});

test('desactivar: solo sin cuentas vivas, y dice cuáles son', () => {
  const env = base();
  const error = (id) => env.api('cambiarEstadoTercero', { id, activo: false }, env.admin);
  const v = env.venta('TE-000001', [['EQ-000001', 1200000]]);
  let r = error('TE-000001');
  assert.equal(r.code, 'CONFLICT');
  assert.match(r.error, /debe \$1\.200\.000 en 1 factura\./);
  env.abono({ tercero_id: 'TE-000001', medio_id: env.cuenta('Efectivo'), monto: 1500000 }); // sobran 300.000
  assert.match(error('TE-000001').error, /tiene \$300\.000 a favor/);
  assert.deepEqual(env.ok('listarTerceros', { con_a_favor: true }, env.asis).filter((t) => t.a_favor).map((t) => [t.id, t.a_favor]), [['TE-000001', 300000]], 'la lista también lo dice');
  assert.equal(env.fila('ventas', v.venta.id).saldo, 0);

  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-19', tercero_id: 'TE-000004', equipo_id: 'EQ-000002', precio_pactado: 2300000, estado: '' }]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { estado: 'consignado', bodega_id: 'BO-000003' }));
  assert.match(error('TE-000004').error, /tiene 1 equipo en consignación/);
  deudas(env, 'TE-000002');
  assert.match(error('TE-000002').error, /se le deben 200 USDT y \$300\.000/);
  // lo que se le pagó de más es plata que él le debe al negocio: se ve en su ficha y tampoco se puede desactivar
  env.sembrar('pagos_proveedor', [{ id: 'PG-000002', fecha: '2026-12-06', cxp_id: 'CP-000001', proveedor_id: 'TE-000002', pedido_id: 'PE-000001', moneda: 'USDT', monto: 250, tasa: 3600, monto_cop: 900000 }, { id: 'PG-000003', fecha: '2026-12-06', cxp_id: 'CP-000002', proveedor_id: 'TE-000002', moneda: 'COP', monto: 300000, monto_cop: 300000 }]);
  const f = env.ok('getTercero', { id: 'TE-000002' });
  assert.deepEqual([f.por_pagar, f.pagado_de_mas], [[], [{ cxp_id: 'CP-000001', deuda: 'Mercancía del pedido P-1', valor: 50, moneda: 'USDT' }]]);
  assert.match(error('TE-000002').error, /le debe a usted 50 USDT que le pagó de más/);
  assert.equal('pagado_de_mas' in env.ok('getTercero', { id: 'TE-000002' }, env.asis), false, 'el asistente no lo ve');
  assert.equal(env.filas('terceros').every((t) => t.activo === true), true);

  // devuelto el equipo, ya se puede: también se va su bodega vacía
  env.lock((c) => { c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000002'), { estado: 'disponible', bodega_id: 'BO-000001' }); c.actualizar_('consignaciones', c.buscar_('consignaciones', 'id', 'CO-000001'), { estado: 'devuelta' }); });
  assert.equal(env.ok('cambiarEstadoTercero', { id: 'TE-000004', activo: false }).activo, false);
  assert.equal(env.fila('bodegas', 'BO-000003').activa, false);
  assert.equal(env.ok('listarTerceros', { tipo: 'cliente' }).some((t) => t.id === 'TE-000004'), false);
  assert.equal(env.ok('listarTerceros', { tipo: 'cliente', incluirInactivos: true }).some((t) => t.id === 'TE-000004'), true, 'la historia no se pierde');
  assert.equal(env.ok('cambiarEstadoTercero', { id: 'TE-000004', activo: true }).activo, true);
  [undefined, null, '', 'abc', {}, []].forEach((v) => assert.equal(env.falla('cambiarEstadoTercero', { id: 'TE-000004', activo: v }), 'VALIDATION', 'algo que no se entiende no desactiva a nadie: ' + JSON.stringify(v)));
  assert.equal(env.fila('terceros', 'TE-000004').activo, true);

  // un pedido ya pagado que no ha llegado también es una cuenta viva
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'PROVEEDOR DOS', tipo: 'proveedor', activo: true }]);
  env.sembrar('pedidos', [{ id: 'PE-000002', fecha: '2026-12-01', proveedor_id: 'TE-000005', total_usdt: 1000, estado: 'abierto', numero: '2', moneda: 'USDT' }]);
  env.sembrar('pedido_lineas', [{ id: 'LP-000002', pedido_id: 'PE-000002', producto_id: 'PR-000001', cantidad: 3, valor_unit_usdt: 300, recibidos: 1 }]);
  assert.match(error('TE-000005').error, /PROVEEDOR DOS porque tiene 1 pedido por llegar/);
  env.lock((c) => c.actualizar_('pedido_lineas', c.buscar_('pedido_lineas', 'id', 'LP-000002'), { recibidos: 3 }));
  assert.equal(env.ok('cambiarEstadoTercero', { id: 'TE-000005', activo: false }).activo, false, 'recibido completo, sí');
});

test('datos raros: ni objetos ni ids con espacios dejan algo mal guardado o un error sin explicar', () => {
  const env = base();
  const antes = JSON.stringify(env.filas('terceros'));
  ['nombre', 'telefono_whatsapp', 'documento', 'ciudad', 'direccion', 'correo', 'nota', 'plazo_dias', 'nivel_precio'].forEach((k) => [{}, { a: 1 }, ['x']].forEach((v) => {
    assert.equal(env.falla('guardarTercero', { id: 'TE-000001', [k]: v }), 'VALIDATION', k);
  }));
  assert.equal(env.falla('guardarContactos', { contactos: [{ id: 'TE-000001', ciudad: { a: 1 } }] }), 'VALIDATION');
  ['__proto__', 'constructor', 'TE-000099', '', null, {}].forEach((id) => assert.equal(env.falla('guardarContactos', { contactos: [{ id, ciudad: 'Cali' }] }), 'VALIDATION', String(id)));
  assert.equal(JSON.stringify(env.filas('terceros')), antes);
  // los ids se limpian igual en toda la app
  assert.equal(env.falla('unirTerceros', { id: 'TE-000001', repetidos: [' TE-000001 '] }), 'VALIDATION', 'consigo mismo, aunque venga con espacios');
  assert.equal(env.falla('unirTerceros', { id: ' TE-000001', repetidos: ['TE-000004 ', null, ' '], confirmar_unir: true }), '');
  assert.equal(env.fila('terceros', 'TE-000004').activo, false);
});

test('unir: toda pestaña que guarda un tercero está en la lista de enlaces', () => {
  const { ctx } = base();
  const enlaces = JSON.parse(JSON.stringify(ctx.TERCEROS_ENLACES)).map((e) => e[0] + '.' + e[1]).sort();
  const enEsquema = [];
  Object.keys(ctx.ESQUEMA).forEach((t) => ctx.ESQUEMA[t].forEach((c) => { if (/^(tercero|cliente|proveedor|acreedor)_/.test(c)) enEsquema.push(t + '.' + c); }));
  assert.deepEqual(enlaces, enEsquema.sort());
});

test('unir clientes: pasa la historia, completa datos y vuelve a repartir los abonos (la más vieja primero)', () => {
  const env = base();
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'CLIENTE UNO S.A.S.', tipo: 'cliente', telefono_whatsapp: '573000000005', documento: '900111222-3', ciudad: 'Cali', nota: 'paga los viernes', margen_tipo: 'cop', margen_valor: 150000, activo: true }]);
  env.fijarParametro('contador_TE', 5);
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE UNO S.A.S.', tipo: 'consignacion', tercero_id: 'TE-000005', activa: true }]);
  env.fijarParametro('contador_BO', 3);
  // CLIENTE UNO debe 1.200.000. Su repetido compró por 2.100.000 y abonó 2.500.000: le quedan 400.000 a favor.
  const f1 = env.venta('TE-000001', [['EQ-000001', 1200000]], { fecha: '2026-12-10' }).venta;
  const f2 = env.venta('TE-000005', [['EQ-000002', 2100000]], { fecha: '2026-12-05' }).venta;
  env.abono({ tercero_id: 'TE-000005', medio_id: env.cuenta('Efectivo'), monto: 2500000, fecha: '2026-12-06' });
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-19', tercero_id: 'TE-000005', equipo_id: 'EQ-000003', precio_pactado: 3300000, estado: 'en_consignacion' }]);
  env.lock((c) => { c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { estado: 'consignado', bodega_id: 'BO-000003' }); c.registrarMargen_('TE-000005', '', { tipo: 'cop', valor: 150000 }, null, ADMIN, 'antes'); });
  const caja = env.saldo('Efectivo');

  let r = env.api('unirTerceros', { id: 'TE-000001', repetidos: ['TE-000005'] }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_unir');
  assert.match(r.error, /De CLIENTE UNO S\.A\.S\.: 1 factura, 1 abono, 1 equipo entregado en consignación \(todavía tiene 1\), 1 cambio de margen, 1 bodega de consignación, \$400\.000 a favor\. Se completa con su documento, ciudad y margen de \$150\.000 por equipo\./);
  assert.equal(/OJO/.test(r.error), false, 'solo uno tiene documento: no hay de qué avisar');
  assert.match(r.error, /Lo que hay a favor se aplica a la factura más vieja/);
  assert.equal(env.fila('ventas', f2.id).cliente_id, 'TE-000005', 'mientras no confirme no se mueve nada');

  const t = env.ok('unirTerceros', { id: 'TE-000001', repetidos: ['TE-000005'], confirmar_unir: true });
  assert.equal([t.nombre, t.telefono_whatsapp, t.documento, t.ciudad, t.margen_tipo, t.margen_valor].join('|'), 'CLIENTE UNO|573000000001|900111222-3|Cali|cop|150000', 'conserva lo suyo y completa lo vacío');
  assert.equal(t.nota, 'paga los viernes · Otro WhatsApp: +57 300 000 0005');
  // los 400.000 a favor pagan la factura de CLIENTE UNO: 1.200.000 − 400.000 = 800.000
  const f = env.ok('getTercero', { id: 'TE-000001' });
  assert.equal([f.saldo, f.a_favor, f.compras, f.comprado_cop, f.consignaciones].join(), '800000,0,2,3300000,1');
  assert.equal(env.fila('ventas', f1.id).saldo, 800000);
  // ganancia realizada de ese abono: 200.000 × 400.000 / 1.200.000 = 66.667
  assert.equal(env.filas('aplicacion_abonos').find((a) => a.venta_id === f1.id).utilidad_realizada, 66667);
  assert.equal(env.saldo('Efectivo'), caja, 'la caja no se toca');
  assert.equal(f.margenes.length, 2, 'el historial del repetido y el cambio al unirlos');
  assert.equal(env.fila('bodegas', 'BO-000003').nombre + '|' + env.fila('bodegas', 'BO-000003').tercero_id, 'CONSIGNACIÓN - CLIENTE UNO|TE-000001');

  const viejo = env.fila('terceros', 'TE-000005');
  assert.equal(viejo.activo, false);
  assert.match(viejo.nota, /^Unido a CLIENTE UNO el 20\/12\/2026/);
  r = env.api('guardarTercero', { nombre: 'cliente uno s.a.s.' }, env.asis);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_repetido');
  assert.match(r.error, /ya existía y se unió con CLIENTE UNO\./, 'quien busque el nombre viejo se entera de dónde quedó');
  const cartera = env.ok('getCartera');
  assert.deepEqual(cartera.map((c) => [c.tercero_id, c.saldo]), [['TE-000001', 800000]]);
  const bit = env.filas('bitacora').find((b) => b.accion === 'unirTerceros' && b.ref_id === 'TE-000005');
  assert.deepEqual(JSON.parse(bit.despues_json).movido.ventas, [f2.id], 'la bitácora dice qué se movió');
  // lo que le compraron las dos fichas: (1.200.000 − 1.000.000) + (2.100.000 − 2.000.000) = 300.000; ya pagó 66.667 de la primera y toda la segunda
  assert.equal([f.utilidad, f.utilidad_realizada].join(), '300000,166667');

  // la ficha vieja se puede consultar y dice dónde quedó todo; activarla otra vez se pregunta
  assert.deepEqual(env.ok('getTercero', { id: 'TE-000005' }, env.asis).unido_a, { id: 'TE-000001', nombre: 'CLIENTE UNO' });
  assert.equal(f.unido_a, null);
  r = env.api('cambiarEstadoTercero', { id: 'TE-000005', activo: true }, env.admin);
  assert.equal([r.code, r.campo].join(), 'CONFIRMAR,confirmar_unido');
  assert.match(r.error, /se unió con CLIENTE UNO: sus facturas y abonos están en esa ficha/);
  // si la que quedó también se une con otra, se llega hasta la última
  env.ok('unirTerceros', { id: 'TE-000004', repetidos: ['TE-000001'], confirmar_unir: true });
  assert.deepEqual(env.ok('getTercero', { id: 'TE-000005' }).unido_a, { id: 'TE-000004', nombre: 'CLIENTE DOS' });
  assert.equal(env.ok('getTercero', { id: 'TE-000004' }).saldo, 800000, 'y la plata llega completa');
  // quien todavía tenga abierta la ficha vieja se entera de cuál quedó, en vez de pedir que la activen
  [['crearVenta', { cliente_id: 'TE-000005', tipo: 'credito', lineas: [{ equipo_id: 'EQ-000001', precio_cop: 1500000 }] }], ['editarVenta', { id: f1.id, cliente_id: 'TE-000005' }],
    ['entregarConsignacion', { cliente_id: 'TE-000005', equipos: [{ equipo_id: 'EQ-000001', precio_pactado: 1500000 }] }], ['registrarAbono', { cliente_id: 'TE-000005', medio_id: env.cuenta('Efectivo'), monto: 100000 }]].forEach(([accion, datos]) =>
    assert.equal(env.api(accion, datos, accion === 'editarVenta' ? env.admin : env.asis).error, 'CLIENTE UNO S.A.S. se unió con CLIENTE DOS: elija esa ficha.', accion));
  assert.equal(env.ok('cambiarEstadoTercero', { id: 'TE-000005', activo: true, confirmar_unido: true }).activo, true);
});

test('unir: antes de confirmar se dice qué datos se completan y si los documentos son distintos', () => {
  const env = base();
  env.sembrar('terceros', [
    { id: 'TE-000005', nombre: 'CLIENTE DOS SAS', tipo: 'cliente', telefono_whatsapp: '573000000005', documento: '900.111.222-3', plazo_dias: 45, margen_tipo: 'pct', margen_valor: 2.5, activo: true },
    { id: 'TE-000006', nombre: 'CLIENTE 2', tipo: 'cliente', documento: 'NIT 900111222', ciudad: 'Cali', plazo_dias: 60, activo: true },
    { id: 'TE-000007', nombre: 'CLIENTE DOZ', tipo: 'cliente', documento: '1020304', activo: true }
  ]);
  const pregunta = (repetidos) => env.api('unirTerceros', { id: 'TE-000004', repetidos }, env.admin).error;
  let q = pregunta(['TE-000005', 'TE-000006']);
  assert.match(q, /De CLIENTE DOS SAS: no tiene movimientos\. Se completa con su WhatsApp, documento, plazo de 45 días y margen de 2,5 %\./);
  assert.match(q, /De CLIENTE 2: no tiene movimientos\. Se completa con su ciudad\./, 'el plazo ya lo puso el anterior');
  assert.equal(/OJO/.test(q), false, 'es el mismo NIT escrito de otra forma');
  q = pregunta(['TE-000005', 'TE-000007']);
  assert.match(q, /OJO: tienen documentos distintos \(CLIENTE DOS: 900\.111\.222-3; CLIENTE DOZ: 1020304\)\. Si no son la misma persona, cancele\./);
  const t = env.ok('unirTerceros', { id: 'TE-000004', repetidos: ['TE-000005', 'TE-000006'], confirmar_unir: true });
  assert.equal([t.telefono_whatsapp, t.documento, t.ciudad, t.plazo_dias, t.margen_tipo, t.margen_valor].join('|'), '573000000005|900.111.222-3|Cali|45|pct|2.5', 'queda como se dijo');
});

test('unir clientes que ya tenían bodega de consignación: queda una sola, con sus equipos y el movimiento', () => {
  const env = base();
  env.sembrar('bodegas', [
    { id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE UNO', tipo: 'consignacion', tercero_id: 'TE-000001', activa: true },
    { id: 'BO-000004', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }
  ]);
  env.fijarParametro('contador_BO', 4);
  env.lock((c) => ['EQ-000001', 'EQ-000002'].forEach((x, i) => c.actualizar_('equipos', c.buscar_('equipos', 'id', x), { estado: 'consignado', bodega_id: i ? 'BO-000004' : 'BO-000003' })));
  env.ok('unirTerceros', { id: 'TE-000001', repetidos: ['TE-000004'], confirmar_unir: true });
  assert.deepEqual(env.filas('bodegas').slice(2).map((b) => [b.id, b.tercero_id, b.activa]), [['BO-000003', 'TE-000001', true], ['BO-000004', 'TE-000001', false]]);
  assert.equal(env.fila('equipos', 'EQ-000002').bodega_id, 'BO-000003');
  const m = env.filas('movimientos_inventario').filter((x) => x.equipo_id === 'EQ-000002');
  assert.equal(m.length + '|' + m[0].tipo + '|' + m[0].bodega_origen + '|' + m[0].bodega_destino, '1|traslado|BO-000004|BO-000003');
  assert.equal(env.filas('movimientos_inventario').some((x) => x.equipo_id === 'EQ-000001'), false, 'el que ya estaba no se mueve');
});

test('unir proveedores: pedidos, deudas, pagos, equipos, reparaciones y préstamos; y lo que no se puede unir', () => {
  const env = base();
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'PROVEEDOR 1', tipo: 'proveedor', correo: 'ventas@ejemplo.com', activo: true }, { id: 'TE-000006', nombre: 'YA NO', tipo: 'cliente', activo: false }]);
  deudas(env, 'TE-000005');
  env.sembrar('reparaciones', [{ id: 'RE-000001', equipo_id: 'EQ-000001', fecha: '2026-12-02', descripcion: 'pantalla', valor_cop: 90000, proveedor_id: 'TE-000005' }]);
  env.sembrar('prestamos', [{ id: 'PS-000001', acreedor_id: 'TE-000005', nombre: 'PRESTAMO UNO', capital: 1000000, saldo_capital: 1000000, activo: true }]);
  env.sembrar('compras_usdt', [{ id: 'CD-000001', fecha: '2026-12-02', proveedor_p2p: 'TE-000005', usdt: 100 }, { id: 'CD-000002', fecha: '2026-12-02', proveedor_p2p: 'VENDEDOR SUELTO', usdt: 100 }]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { proveedor_id: 'TE-000005' }));
  assert.equal(env.falla('unirTerceros', { id: 'TE-000002', repetidos: [] }), 'VALIDATION');
  assert.equal(env.falla('unirTerceros', { id: 'TE-000002', repetidos: ['TE-000002'] }), 'VALIDATION', 'consigo mismo');
  assert.equal(env.falla('unirTerceros', { id: 'TE-000006', repetidos: ['TE-000005'] }), 'VALIDATION', 'la que queda debe estar activa');
  assert.equal(env.falla('unirTerceros', { id: 'TE-000002', repetidos: ['TE-000099'] }), 'VALIDATION');

  // se unen dos de una vez, uno de ellos cliente: la ficha queda con los dos tipos
  const t = env.ok('unirTerceros', { id: 'TE-000002', repetidos: ['TE-000005', 'TE-000004', 'TE-000005'], confirmar_unir: true });
  assert.equal([t.tipo, t.correo, t.nivel_precio].join('|'), 'cliente,proveedor|ventas@ejemplo.com|A');
  const enlaces = JSON.parse(JSON.stringify(env.ctx.TERCEROS_ENLACES));
  enlaces.forEach(([tabla, col]) => assert.equal(env.filas(tabla).some((r) => ['TE-000005', 'TE-000004'].includes(r[col])), false, tabla + ' sin restos del repetido'));
  assert.equal(env.fila('compras_usdt', 'CD-000002').proveedor_p2p, 'VENDEDOR SUELTO');
  const f = env.ok('getTercero', { id: 'TE-000002' });
  assert.equal([f.por_pagar_usdt, f.por_pagar_cop, f.pedidos.length].join(), '200,300000,1');
  assert.equal(env.filas('terceros').filter((x) => x.activo === false).length, 3);
});
