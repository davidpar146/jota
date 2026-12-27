'use strict';
/**
 * Lo que el asistente puede ver y hacer, acción por acción.
 * - Ninguna respuesta suya trae costos, márgenes, ganancia, saldos de bancos, gastos ni deudas: ni en los datos ni en los mensajes.
 * - Tampoco los puede averiguar probando precios sin que el administrador se entere.
 * - Todo lo que guarda, y lo que intenta y se le bloquea, queda en la bitácora y le llega al administrador.
 * Si se agrega una acción, una pestaña o una columna de plata y no se anota aquí, la prueba falla: hay que decidir quién la ve.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { base } = require('./base');

const lista = (t) => t.trim().split(/\s+/);

// ---------- Quién puede pedir qué ----------

const SOLO_ADMIN = lista(`crearBodega renombrarBodega eliminarBodega anularConteo getNotificaciones marcarLeidas getBitacora fijarTasaManual quitarTasaManual cambiarEstadoTercero unirTerceros
  guardarPrecioLista getMargenes guardarMargenes editarVenta devolverEquipoVenta anularVenta anularAbono devolverAFavor anularDevolucion editarConsignacion guardarCosto listarSinCosto anularReparacion
  guardarProducto unirProductos listarCuentas guardarCuenta eliminarCuenta guardarSaldosIniciales getMovimientos registrarMovimiento trasladarDinero registrarCompraUsdt
  listarComprasUsdt anularMovimiento getConciliacion conciliar listarConciliaciones anularConciliacion guardarPedido listarPedidos getPedido cerrarPedido anularPedido
  registrarFlete listarPorPagar guardarPorPagar anularPorPagar pagarProveedor usarSobrante anularPagoProveedor vincularEquipos desvincularEquipos listarBajas listarGastos guardarGasto eliminarGasto restaurarGasto
  reclasificarGastos listarCategorias guardarCategoria eliminarCategoria getResumen getParametros guardarParametros guardarEmpresa guardarLogo listarUsuarios guardarUsuario
  exportarTodo cargarDatos datosPlantilla getPrestamos guardarPrestamo registrarPagoPrestamo anularPagoPrestamo guardarPlan revisarDatos arreglarDato`);
/** Lo que el asistente puede consultar. */
const CONSULTA = lista(`ping getInicio listarBodegas listarConteos getConteo buscarCodigos listarEquipos buscarImei getEmpresa mediosPago cotizar getCartera getConsignaciones getTasa listarTerceros getTercero listaPrecios
  listarVentas getVenta listarAbonos getAbono getDevolucion getEstadoCuenta historialConsignaciones getEquipo listarReparaciones listarProductos pedidosAbiertos
  datosRemision datosRecibo datosConsignacion datosEstadoCuenta datosListaPrecios buscarTodo`);
/** Lo que el asistente puede guardar. */
const ESCRIBE = lista(`recibirEquipo recibirLote trasladarEquipo trasladarEquipos guardarConteo marcarSoporte guardarTercero guardarContactos crearVenta registrarAbono aplicarAFavor anotarCobro editarCobro anularCobro
  entregarConsignacion venderConsignacion devolverConsignacion editarEquipo cambiarEstadoEquipos guardarReparacion`);

// ---------- Qué no puede ver ----------

/** Columnas numéricas que el asistente no puede ver. */
const SECRETAS = {
  terceros: 'margen_valor', productos: 'precio_minimo', pedidos: 'total_usdt tasa_pagada flete_total_cop otros_costos', pedido_lineas: 'valor_unit_usdt',
  equipos: 'costo_usdt costo_cop flete_asignado reparaciones_cop costo_total', reparaciones: 'valor_cop', ventas: 'costo_total utilidad margen_valor', venta_lineas: 'costo margen_valor',
  abonos: 'diferencial_cop', aplicacion_abonos: 'utilidad_realizada', cuentas: 'saldo_inicial tasa_inicial', movimientos_caja: 'monto tasa monto_cop',
  conciliaciones: 'saldo_banco saldo_sistema diferencia', compras_usdt: 'usdt tasa cop', cuentas_por_pagar: 'valor_cop saldo valor tasa_registro', pagos_proveedor: 'monto tasa monto_cop',
  gastos: 'valor monto_moneda tasa', prestamos: 'capital tasa_mensual saldo_capital interes_pendiente', pagos_prestamo: 'interes capital',
  plan_capital: 'abono_capital_plan interes_plan saldo_plan real_pagado', margenes_hist: 'valor anterior_valor'
};
/** Columnas numéricas que sí puede ver: precios de venta, lo que deben y pagan los clientes, y la tasa. (El precio base sale como sugerido de lo que no tiene costo.) */
const VISIBLES = {
  tasas_dia: 'tasa_usdt_hoy trm', productos: 'precio_base_A precio_base_B precio_base_C precio_lista', ventas: 'total_cop saldo', venta_lineas: 'precio_cop precio_sugerido',
  consignaciones: 'precio_pactado abonado_migrado', abonos: 'monto_moneda tasa_dia monto_cop', aplicacion_abonos: 'monto_cop',
  devoluciones: 'monto_moneda tasa monto_cop', terceros: 'cupo_cop', cobros: 'promesa_cop'
};
/** Pestañas sin columnas de plata. (parametros, bitacora y cargas llevan de todo en sus textos: el asistente no las recibe.) */
const SIN_PLATA = lista('usuarios parametros bodegas conteos movimientos_inventario categorias_gasto notificaciones bitacora cargas');
/** Columnas numéricas que no son plata ni porcentajes. */
const NO_ES_PLATA = lista(`activo activa anulada anulado bateria_pct cantidad habia contados faltaron sobraron recibidos plazo_dias soporte_enviado bajo_minimo costo_estimado fija gmf conciliado editable leida visible enviada`);

/** Textos que escribe una persona y el asistente lee: ahí el administrador no puede anotar costos. Las notas de pedidos, bancos, gastos, deudas y préstamos no le llegan. */
const TEXTOS_QUE_LEE = {
  terceros: 'nombre documento direccion ciudad correo nota recibieron', bodegas: 'nombre', conteos: 'sobrantes cambios', cuentas: 'nombre', usuarios: 'nombre', productos: 'categoria modelo capacidad color', equipos: 'nota color', movimientos_inventario: 'nota',
  reparaciones: 'descripcion', ventas: 'observacion anulada_motivo recibe', venta_lineas: 'devuelta_motivo', consignaciones: 'nota recibe', abonos: 'nota anulado_motivo', devoluciones: 'nota anulada_motivo', cobros: 'nota'
};
/** Y de esos, los que salen en los documentos que recibe el cliente. */
const TEXTOS_DEL_CLIENTE = {
  terceros: 'nombre documento direccion ciudad correo', cuentas: 'nombre', usuarios: 'nombre', productos: 'categoria modelo capacidad color', equipos: 'color', ventas: 'observacion recibe', consignaciones: 'nota recibe', abonos: 'nota'
};
/** Columnas de texto que no escribe una persona a su gusto: códigos, fechas, estados, IMEI… */
const CODIGOS = /^(id|imei2?|eid|upc|serie|telefono_whatsapp|numero|lote|periodo|para|rol|email|clave|tipo|estado|clase|como|moneda|origen|origen_migracion|procedencia|devuelta|nivel_\w+|margen_tipo|anterior_tipo|cuenta_origen|bodega_\w+|unido_a|usuario|creado|vence|tabla|accion|ref_tipo|\w+_ids|inicio|movimientos|fecha|\w+_fecha|fecha_\w+|\w+_id|\w+_usuario)$/;

const LLAVES = /^(costo|margen|utilidad|ganancia|perdida|minimo|bajo_minimo|diferencial|flete|reparaciones_cop|otros_costos|total_usdt|valor_unit|valor_cop|precio_minimo|precio_base|tasa_(inicial|pagada|registro|mensual|promedio)|saldo_(inicial|banco|sistema|cuenta|cop|usdt|capital)|por_pagar|prestamo|capital|interes|gmf|cuentas?$|cuenta_id|cxp|sin_(costo|ganancia)|anterior_|antes_json|despues_json|movimientos_caja|gastos?$|proteccion|nivel_precio)/i;
const PALABRAS = /costo|costó|m[aá]rgen|utilidad|ganancia|p[eé]rdida|m[ií]nimo|SECRET/i; // SECRET está en todos los textos privados del mundo de prueba
/** Lo único que se deja pasar, y por qué. */
const PASA = {
  cambiarEstadoEquipos: [/"sin_costo":0/g], // cuántas bajas quedaron sin costo; el asistente no da de baja, siempre es 0
  recibirEquipo: [/Solo el administrador puede registrar el costo\./g], recibirLote: [/Solo el administrador puede registrar el costo\./g] // solo si él mismo manda un costo desde la consola
};

const NO = { ok: false, error: 'Su usuario no tiene permiso para esta acción.', code: 'FORBIDDEN' };

// ---------- Un negocio con de todo, y valores fáciles de reconocer ----------

function mundo() {
  const env = base([]), m = { env }, banco = env.cuenta('Bancolombia'), efectivo = env.cuenta('Efectivo'), wallet = env.cuenta('Wallet USDT'), dia = (d) => env.reloj(`2026-12-${d}T09:00:00-05:00`);
  env.sembrar('terceros', [{ id: 'TE-000005', nombre: 'PRESTAMISTA UNO', tipo: 'prestamista', activo: true }, { id: 'TE-000006', nombre: 'CLIENTE DE ANTES', tipo: 'cliente', activo: true }]);
  // Venía de antes con una factura y con plata a favor sin usar
  env.sembrar('ventas', [{ id: 'VE-900001', numero: '701', fecha: '2026-11-03', cliente_id: 'TE-000006', tipo: 'credito', total_cop: 900000, saldo: 900000, estado: 'abierta' }]);
  env.sembrar('abonos', [{ id: 'AB-900001', fecha: '2026-11-02', tercero_id: 'TE-000006', moneda: 'COP', monto_moneda: 400000, monto_cop: 400000, usuario: 'migracion', origen: 'migracion' }]);
  env.sembrar('productos', [{ id: 'PR-000002', categoria: 'iPad', modelo: 'IPAD AIR', capacidad: '128GB', color: 'AZUL', precio_base_B: 2500000, precio_minimo: 1357913 }, { id: 'PR-000003', categoria: 'iPhone', modelo: 'IPHONE 16', capacidad: '128GB' }]);
  // Cargados del Excel: el color lo trae cada equipo, y en dos venía con lo que costó (uno todavía lo tiene en la nota, sin pasar a su columna)
  env.sembrar('equipos', [['EQ-900001', '350000000000901', 'AZUL'], ['EQ-900002', '350000000000902', 'NEGRO 345,67 USDT'], ['EQ-900003', '350000000000903', '', 'color NEGRO 345,67 USDT; sin caja']].map(([id, imei, color, nota]) => ({
    id, imei, color, nota: nota || '', producto_id: 'PR-000003', procedencia: 'nuevo', bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 1234567, costo_total: 1234567, fecha_ingreso: '2026-11-20', origen_migracion: 'EQUIPOS fila 9'
  })));
  Object.entries({ contador_TE: 6, contador_PR: 3, email_admin: 'secreto@ejemplo.com', carpeta_respaldo: 'CARPETASECRETA' }).forEach(([k, v]) => env.fijarParametro(k, v));
  dia('01');
  env.ok('guardarSaldosIniciales', { fecha: '2026-12-01', saldos: [{ cuenta_id: banco, saldo: 98765432 }, { cuenta_id: efectivo, saldo: 4321987 }, { cuenta_id: wallet, saldo: 7654.32, tasa: 3456.7 }] });
  env.ok('guardarMargenes', {
    general: { tipo: 'pct', valor: 7.77 }, lista: { tipo: 'pct', valor: 6.66 }, proteccion: { tipo: 'pct', valor: 3.33, modo: 'bloquear_asistente' },
    clientes: [{ id: 'TE-000004', margen_tipo: 'cop', margen_valor: 191919 }], nota: 'MARGENSECRETO'
  });
  dia('03');
  const pedido = env.ok('guardarPedido', {
    proveedor_id: 'TE-000002', moneda: 'USDT', fecha: '2026-12-02', nota: 'PEDIDOSECRETO', lineas: [{ producto_id: 'PR-000001', cantidad: 3, valor_unit: 345.67 }], pago: { cuenta_id: banco, monto: 777.77, tasa: 3511.11 }
  });
  env.ok('registrarFlete', { pedido_id: pedido.id, fecha: '2026-12-03', valor: 88.88, moneda: 'USDT', nota: 'FLETESECRETO' });
  env.ok('guardarPorPagar', { concepto: 'CONCEPTOSECRETO', proveedor_id: 'TE-000002', moneda: 'COP', valor: 6543211, fecha: '2026-12-03', nota: 'DEUDASECRETA' });
  dia('04');
  const recibir = (n, d) => env.ok('recibirEquipo', Object.assign({ imei: '3500000000001' + String(n).padStart(2, '0'), producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bateria_pct: 100, bodega_id: 'BO-000001' }, d)).id;
  const linea = pedido.lineas[0].id, C = { costo_cop: 1234567 };
  const e = m.e = {
    dePedido: recibir(1, { pedido_linea_id: linea }), libre: recibir(2, C), aCredito: recibir(3, C), deContado: recibir(4, { costo_cop: 2345678 }), consignado: recibir(5, C), consignado2: recibir(6, C),
    arreglado: recibir(7, C), enArreglo: recibir(8, C), deBaja: recibir(9, { costo_cop: 1456789 }), sinCosto: recibir(10, {}), deAnulada: recibir(11, C), enLaDos: recibir(12, { costo_cop: 1234567, bodega_id: 'BO-000002' })
  };
  dia('05');
  const categoria = env.ok('listarCategorias', {}).categorias.find((c) => c.clase === 'operativo').id;
  env.ok('guardarGasto', { fecha: '2026-12-05', descripcion: 'GASTOSECRETO', categoria_id: categoria, monto: 8765431, cuenta_id: banco });
  env.ok('guardarGasto', { fecha: '2026-12-05', descripcion: 'DEUDASECRETA del arriendo', categoria_id: categoria, monto: 7654329, por_pagar: true, proveedor_id: 'TE-000002', vence: '2026-12-10' }); // a un proveedor que el asistente sí ve, y ya vencida
  dia('06');
  env.ok('registrarMovimiento', { cuenta_id: banco, tipo: 'ingreso', monto: 5432198, nota: 'APORTESECRETO' });
  env.ok('trasladarDinero', { origen_id: banco, destino_id: efectivo, monto: 1717171, nota: 'TRASLADOSECRETO' });
  env.ok('registrarCompraUsdt', { tipo: 'compra', cuenta_id: banco, wallet_id: wallet, usdt: 1111.11, tasa: 3522.22, nota: 'COMPRASECRETA' });
  env.sembrar('prestamos', [{ id: 'PS-000001', acreedor_id: 'TE-000005', nombre: 'PRESTAMOSECRETO', capital: 87654321, tasa_mensual: 0.0444, fecha_inicio: '2026-11-01', saldo_capital: 76543219, interes_pendiente: 3333444, nota: 'PRESTAMOSECRETO', activo: true }]);
  env.sembrar('pagos_prestamo', [{ id: 'PP-000001', fecha: '2026-12-01', prestamo_id: 'PS-000001', interes: 3434343, capital: 1212121, cuenta_id: banco, usuario: 'admin@ejemplo.com', anulado: false }]);
  env.sembrar('plan_capital', [{ id: 'PL-000001', prestamo_id: 'PS-000001', periodo: '2026-12', abono_capital_plan: 1515151, interes_plan: 3398519, saldo_plan: 75028068, real_pagado: 1616161, editable: true }]);
  dia('10');
  const vender = (cliente, equipo, precio, d) => env.ok('crearVenta', Object.assign({ cliente_id: cliente, tipo: 'credito', lineas: [{ equipo_id: equipo, precio_cop: precio }], pagos: [], confirmar_minimo: true }, d));
  m.aCredito = vender('TE-000001', e.aCredito, 1900000, { fecha: '2026-12-08', margen_tipo: 'pct', margen_valor: 8.88 });
  m.pagada = vender('TE-000004', e.deContado, 2900000, { fecha: '2026-12-09', tipo: 'contado', pagos: [{ medio_id: efectivo, monto: 2900000 }] });
  m.anulada = vender('TE-000001', e.deAnulada, 1800000);
  env.ok('anularVenta', { id: m.anulada.id, motivo: 'se equivocó de cliente' });
  m.abono = env.ok('registrarAbono', { cliente_id: 'TE-000001', medio_id: wallet, monto: 100, tasa: 3650, fecha: '2026-12-10' });
  // pagó de más y se le devolvió lo que le sobraba, de una cuenta que cobra 4x1000
  env.ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: efectivo, monto: 345000, fecha: '2026-12-10', confirmar_excedente: true });
  m.devolucion = env.ok('devolverAFavor', { cliente_id: 'TE-000004', cuenta_id: banco, monto: 345000, fecha: '2026-12-10', nota: 'por transferencia' });
  m.cobro = env.ok('anotarCobro', { cliente_id: 'TE-000001', como: 'llamada', nota: 'paga el viernes', promesa_fecha: '2026-12-18', promesa_cop: 1500000 }, env.asis).id;
  m.entrega = env.ok('entregarConsignacion', { cliente_id: 'TE-000004', fecha: '2026-12-10', equipos: [{ equipo_id: e.consignado, precio_pactado: 1700000 }, { equipo_id: e.consignado2, precio_pactado: 1750000 }] });
  env.ok('cambiarEstadoEquipos', { ids: [e.arreglado, e.enArreglo], estado: 'reparacion', motivo: 'revisión' });
  env.ok('guardarReparacion', { equipo_id: e.arreglado, descripcion: 'cambio de pantalla', proveedor_id: 'TE-000002', valor_cop: 272727, cuenta_id: banco });
  m.arreglo = env.ok('guardarReparacion', { equipo_id: e.enArreglo, descripcion: 'cambio de batería' }, env.asis).reparaciones[0].id;
  env.ok('cambiarEstadoEquipos', { ids: [e.deBaja], estado: 'baja', motivo: 'se perdió' });
  // una bodega contada: solo se leyeron dos de los suyos, uno de la otra, uno vendido y uno que no existe
  m.conteo = env.ok('guardarConteo', { bodega_id: 'BO-000001', codigos: ['350000000000101', '350000000000110', '350000000000112', '350000000000103', '350000000000199'], estaban: [e.dePedido, e.libre, e.sinCosto, e.deBaja], inicio: '2026-12-10 08:00:00' });
  // lo que queda de cargar el Excel: la nota original de cada fila y lo que decía cada celda
  lista('terceros equipos ventas consignaciones abonos').forEach((t) => { const d = env.hoja(t).datos, i = d[0].indexOf('nota_carga'); d.slice(1).forEach((f) => { f[i] = 'CARGASECRETA: costó 345,67 USDT'; }); });
  env.sembrar('cargas', [
    { clave: 'equipos|' + e.libre, valores: JSON.stringify({ costo_usdt: 345.67, nota: 'CARGASECRETA' }), fecha: '2026-12-18 10:00:00', usuario: 'admin@ejemplo.com' },
    { clave: 'pedidos|nota=CARGASECRETA|valor_usdt=345,67', valores: '', fecha: '2026-12-18 10:00:00', usuario: 'admin@ejemplo.com' }
  ]);
  env.reloj('2026-12-20T10:00:00-05:00');
  env.ok('conciliar', { cuenta_id: banco, fecha: '2026-12-15', saldo_banco: 91827364, movimientos: env.filas('movimientos_caja').filter((x) => x.cuenta_id === banco).slice(0, 2).map((x) => x.id), nota: 'CONCILIACIONSECRETA', confirmar_diferencia: true });
  Object.assign(m, { banco, efectivo, wallet, linea, consignaciones: env.filas('consignaciones').map((c) => c.id) });
  m.minimo = (cliente, equipo) => env.ok('cotizar', { cliente_id: cliente, equipos: [equipo] }).equipos[0].minimo;
  m.secretos = secretosDe(m);
  m.valores = new RegExp('(?<![\\d.,])(?:' + [...m.secretos.keys()].flatMap(comoSeEscribe).map((x) => x.replace(/\./g, '\\.')).join('|') + ')(?!\\d|[.,]\\d)');
  m.volver = foto(env);
  return m;
}

/** Los números que el asistente no puede ver, salidos de las propias pestañas y de lo que ve el administrador: número → de dónde salió. */
function secretosDe({ env, e }) {
  const s = new Map(), pon = (n, de) => { n = Math.abs(Number(n)); if (n && (n >= 1000 || !Number.isInteger(n)) && !s.has(n)) s.set(n, de); };
  for (const [t, cols] of Object.entries(SECRETAS)) for (const f of env.filas(t)) {
    if (t === 'movimientos_caja' && ['abonos', 'devoluciones'].includes(f.ref_tipo)) continue; // lo que pagó un cliente y lo que se le devolvió sí lo ve (el 4x1000 no)
    for (const c of lista(cols)) { pon(f[c], t + '.' + c); if (/usdt/i.test(c) || f.moneda === 'USDT') pon(Math.round(f[c] * 3700), t + '.' + c + ' en pesos'); }
  }
  const recoger = (o, de) => Object.entries(o || {}).forEach(([k, v]) => { if (typeof v === 'number') pon(v, de + k); else if (v && typeof v === 'object') recoger(v, de + k + '.'); });
  Object.values(e).forEach((id) => recoger(env.ok('getEquipo', { id }).costos, 'costos del equipo: '));
  env.ok('cotizar', { cliente_id: 'TE-000001', equipos: Object.values(e) }).equipos.forEach((x) => recoger({ costo_ref: x.costo_ref, minimo: x.minimo, reposicion: x.costo_reposicion }, 'cotización: '));
  env.ok('listarCuentas', {}).cuentas.forEach((c) => recoger({ saldo: c.saldo, saldo_cop: c.saldo_cop }, 'saldo de ' + c.nombre + ': '));
  for (const [t, cols] of Object.entries(VISIBLES)) for (const f of env.filas(t)) for (const c of lista(cols)) s.delete(Number(f[c])); // coincide con algo que sí ve
  s.delete(3700); // la tasa de hoy
  assert.ok([1234567, 345.67, 1278979, 7.77, 191919, 98765432, 8765431, 87654321].every((n) => s.has(n)), 'faltan valores en el mundo de prueba');
  return s;
}

/** 1234567 → 1234567, 1.234.567, 1,234,567; 345.67 → 345.67, 345,67… */
function comoSeEscribe(n) {
  const miles = (sep) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, sep), dec = Number.isInteger(n) ? '' : String(n).split('.')[1];
  return [...new Set([String(n), String(n).replace('.', ','), miles('.') + (dec && ',' + dec), miles(',') + (dec && '.' + dec)])];
}

/** Guarda cómo está todo y devuelve la función que lo deja igual otra vez. */
function foto(env) {
  const hojas = env.libro.hojas.map((h) => [h, h.datos.map((r) => r.slice())]), cache = [...env.cache];
  return () => { hojas.forEach(([h, d]) => { h.datos = d.map((r) => r.slice()); }); env.cache.clear(); cache.forEach(([k, v]) => env.cache.set(k, v)); };
}

let unico = null;
/** El mismo mundo para todas las pruebas, como recién armado. */
function limpio() { unico = unico || mundo(); unico.volver(); return unico; }

/** Lo que una respuesta deja ver de más. [] si está bien. `suyo`: el precio que él mismo escribió, que no es una pista. */
function deMas(m, accion, r, suyo) {
  let t = JSON.stringify(r).replace('"campo":"confirmar_minimo"', ''); // nombre interno de la confirmación: no se muestra
  (PASA[accion] || []).concat(suyo ? comoSeEscribe(suyo).map((x) => new RegExp('(?<!\\d)' + x.replace(/\./g, '\\.') + '(?!\\d)', 'g')) : []).forEach((x) => { t = t.replace(x, ''); });
  const v = t.match(m.valores), p = t.match(PALABRAS), out = [], cerca = (x) => ' en …' + t.slice(Math.max(0, x.index - 70), x.index + 50) + '…';
  JSON.stringify(r, (k, x) => { if (LLAVES.test(k) && t.includes('"' + k + '"')) out.push('llave ' + k); return x; });
  if (v) out.push('valor ' + v[0] + ' (' + [...m.secretos].find(([n]) => comoSeEscribe(n).includes(v[0]))[1] + ')' + cerca(v));
  if (p) out.push('palabra' + cerca(p));
  return out;
}

/** Llama como el asistente y dice qué pestañas cambiaron, qué quedó en la bitácora y a quién se le avisó. */
function como(m, accion, d, op) {
  const { env } = m, antes = env.libro.hojas.map((h) => h.escrituras), b = env.filas('bitacora').length, n = env.filas('notificaciones').length;
  const r = env.api(accion, d, env.asis, op);
  return {
    r, cambio: env.libro.hojas.filter((h, i) => h.escrituras !== antes[i]).map((h) => h.nombre),
    bitacora: env.filas('bitacora').slice(b), avisos: env.filas('notificaciones').slice(n).filter((x) => x.visible === true)
  };
}
const soloConstancia = (cambio) => cambio.filter((t) => !['bitacora', 'notificaciones', 'parametros'].includes(t)); // parametros: los contadores de ids

/** Datos con los que cada acción de los dos roles sale bien. */
function casos(m) {
  const { env, e, banco, efectivo, wallet } = m, [c1, c2] = m.consignaciones, nuevo = { producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', bateria_pct: 100, bodega_id: 'BO-000001', nota: 'caja abierta' };
  return {
    listarConteos: [{}, { bodega_id: 'BO-000001' }], getConteo: [{ id: m.conteo.id }], buscarCodigos: [{ codigos: ['350000000000101', '350000000000103', '350000000000105', '350000000000109', '350000000000112', '1'] }],
    ping: [{}], getInicio: [{}], listarBodegas: [{}], getEmpresa: [{}], mediosPago: [{}], getCartera: [{}], getConsignaciones: [{}], getTasa: [{}], pedidosAbiertos: [{}],
    listarEquipos: [{}, { bodega_id: 'BO-000001', estado: 'disponible', texto: 'iphone' }],
    buscarImei: [{ imei: '350000000000101' }, { imei: '350000000000103' }, { imei: '1' }],
    buscarTodo: [{ texto: 'uno' }, { texto: 'iphone' }, { texto: '350000000000107' }, { texto: 'factura' }, { texto: 'pedido' }, { texto: 'proveedor' }, {}],
    cotizar: [{ cliente_id: 'TE-000001', equipos: Object.values(e) }, { equipos: [e.dePedido, '350000000000102'] }, { cliente_id: 'TE-000004', equipos: [e.sinCosto] }],
    listarTerceros: [{}, { tipo: 'proveedor', con_deuda: true, con_a_favor: true, incluirInactivos: true }],
    getTercero: ['TE-000001', 'TE-000002', 'TE-000004'].map((id) => ({ id })).concat({ id: 'TE-000001', con_deuda: true }),
    listaPrecios: [{}, { cliente_id: 'TE-000004', categoria: 'iPhone', incluir_reparacion: true }],
    listarVentas: [{}, { desde: '2026-12-01', hasta: '2026-12-20', cliente_id: 'TE-000004', estado: 'pagada', texto: 'iphone', soporte: 'pendiente' }],
    getVenta: [m.aCredito, m.pagada, m.anulada].map((v) => ({ id: v.id })),
    listarAbonos: [{}, { desde: '2026-12-01', hasta: '2026-12-20', cliente_id: 'TE-000001', medio_id: wallet, texto: 'uno', soporte: 'pendiente', incluir_anulados: true }],
    getAbono: [{ id: m.abono.id }, { id: m.devolucion.abonos[0].abono_id }], getDevolucion: [{ id: m.devolucion.id }], getEstadoCuenta: [{ cliente_id: 'TE-000001' }, { cliente_id: 'TE-000004', desde: '2026-12-01', hasta: '2026-12-20' }],
    historialConsignaciones: [{}, { desde: '2026-12-01', hasta: '2026-12-20', cliente_id: 'TE-000004', estado: 'en_consignacion' }],
    getEquipo: [...Object.values(e).map((id) => ({ id })), { imei: '350000000000107' }], listarReparaciones: [{}, { desde: '2026-12-01', hasta: '2026-12-20', texto: 'pantalla' }], listarProductos: [{ incluir_inactivos: true }],
    datosRemision: [m.aCredito, m.pagada, m.anulada].map((v) => ({ venta_id: v.id })), datosRecibo: [{ abono_id: m.abono.id }, { abono_id: m.devolucion.abonos[0].abono_id }], datosConsignacion: [{ lote: m.entrega.lote }],
    datosEstadoCuenta: [{ cliente_id: 'TE-000001' }, { cliente_id: 'TE-000004', desde: '2026-12-01', hasta: '2026-12-20' }], datosListaPrecios: [{}, { cliente_id: 'TE-000004', categoria: 'iPhone', incluir_reparacion: true }],

    guardarConteo: [{ bodega_id: 'BO-000001', codigos: ['350000000000101', '350000000000112', '350000000000104', '350000000000199'], estaban: [e.dePedido, e.libre, e.aCredito], inicio: '2026-12-20 09:00:00' }, { bodega_id: env.fila('equipos', e.consignado).bodega_id, codigos: ['350000000000105'], estaban: [e.consignado, e.consignado2], inicio: '2026-12-20 09:00:00' }],
    recibirEquipo: [Object.assign({ imei: '350000000000201', proveedor_id: 'TE-000002' }, nuevo), { imei: '350000000000202', pedido_linea_id: m.linea, procedencia: 'nuevo', bodega_id: 'BO-000001' }],
    recibirLote: [Object.assign({ unidades: [{ imei: '350000000000203', bateria_pct: 99, nota: 'sin cable' }, { serie: 'ABCD12345' }] }, nuevo), { pedido_linea_id: m.linea, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '350000000000204' }] }],
    trasladarEquipo: [{ imei: '350000000000101', bodega_destino: 'BO-000002' }], trasladarEquipos: [{ imeis: ['350000000000101', '350000000000102'], bodega_destino: 'BO-000002', nota: 'para vitrina' }],
    marcarSoporte: [{ tipo: 'venta', id: m.aCredito.id, enviado: true }, { tipo: 'abono', id: m.abono.id, enviado: true }, { tipo: 'consignacion', id: m.entrega.lote, enviado: true }, { tipo: 'consignacion', id: c1, enviado: true }],
    guardarTercero: [{ nombre: 'cliente nuevo', tipo: 'cliente', telefono_whatsapp: '3000000009', documento: '900000009', ciudad: 'CIUDAD UNO', nota: 'paga los viernes' }, { id: 'TE-000001', ciudad: 'CIUDAD UNO' }],
    guardarContactos: [{ contactos: [{ id: 'TE-000001', documento: '900000001', ciudad: 'CIUDAD DOS' }] }],
    crearVenta: [
      { cliente_id: 'TE-000001', tipo: 'credito', fecha: '2026-12-20', vence: '2026-12-30', observacion: 'entregar en la tarde', lineas: [{ equipo_id: e.libre, precio_cop: 1900000 }], pagos: [{ medio_id: wallet, monto: 50, tasa: 3700 }] },
      { cliente_id: 'TE-000001', tipo: 'contado', lineas: [{ equipo_id: e.sinCosto, precio_cop: 1 }], pagos: [{ medio_id: efectivo, monto: 1 }] }, // sin costo no hay mínimo
      { cliente_id: 'TE-000004', tipo: 'contado', lineas: [{ equipo_id: e.arreglado, precio_cop: 1900000 }, { equipo_id: e.dePedido, precio_cop: 1900000 }], pagos: [{ medio_id: banco, monto: 4000000 }], confirmar_reparacion: true, confirmar_excedente: true }
    ],
    registrarAbono: [{ cliente_id: 'TE-000001', fecha: '2026-12-19', medio_id: banco, monto: 150000, nota: 'por la primera' }, { cliente_id: 'TE-000001', medio_id: wallet, monto: 9000, tasa: 3700, venta_id: m.aCredito.id }],
    aplicarAFavor: [{ cliente_id: 'TE-000006' }],
    anotarCobro: [{ cliente_id: 'TE-000001', como: 'persona', nota: 'que la otra semana', promesa_fecha: '2026-12-28', promesa_cop: 1000000 }, { cliente_id: 'TE-000006', como: 'whatsapp', solo: true }],
    editarCobro: [{ id: m.cobro, como: 'persona', nota: 'mejor el lunes', promesa_fecha: '2026-12-21', promesa_cop: 1200000 }], anularCobro: [{ id: m.cobro }],
    entregarConsignacion: [{ cliente_id: 'TE-000001', fecha: '2026-12-19', equipos: [{ equipo_id: e.libre, precio_pactado: 1800000 }], nota: 'con estuche' }],
    venderConsignacion: [{ ids: [c1], tipo: 'credito', vence: '2026-12-30', pagos: [] }, { ids: [c1, c2], tipo: 'contado', precios: { [c1]: 1800000 }, pagos: [{ medio_id: banco, monto: 3550000 }], observacion: 'pagó todo' }],
    devolverConsignacion: [{ ids: [c1], bodega_id: 'BO-000002', nota: 'no se vendió' }],
    editarEquipo: [{ id: e.libre, nota: 'rayado', bateria_pct: 90, procedencia: 'semi', serie: 'SERIEPRU01' }],
    cambiarEstadoEquipos: [{ ids: [e.libre], estado: 'reparacion', motivo: 'no carga', proveedor_id: 'TE-000002' }, { ids: [e.enArreglo], estado: 'disponible', bodega_id: 'BO-000002' }],
    guardarReparacion: [{ equipo_id: e.libre, descripcion: 'limpieza', estado: 'reparacion' }, { id: m.arreglo, equipo_id: e.enArreglo, descripcion: 'cambio de batería y tapa', estado: 'disponible' }]
  };
}

/** Todo lo que guarda el administrador, con valores que se reconocen. Son funciones porque algunas necesitan preparar algo antes. */
function guardaElAdmin(m) {
  const { env, e, banco, efectivo, wallet } = m, C = casos(m), { ok } = env, que = (t, f) => env.filas(t).find(f).id, deuda = (c) => que('cuentas_por_pagar', (x) => x.concepto === c), M = 'MOTIVOSECRETO';
  const gasto = () => que('gastos', (g) => g.descripcion === 'GASTOSECRETO'), categoria = () => ok('guardarCategoria', { nombre: 'CATEGORIASECRETA', clase: 'operativo' }).id, pedido = { proveedor_id: 'TE-000002', moneda: 'USDT', nota: 'PEDIDOSECRETO', lineas: [{ producto_id: 'PR-000001', cantidad: 2, valor_unit: 345.67 }] };
  return {
    anularConteo: () => ({ id: m.conteo.id, motivo: M }), guardarConteo: () => C.guardarConteo[0],
    crearBodega: () => ({ nombre: 'BODEGA TRES' }), renombrarBodega: () => ({ id: ok('crearBodega', { nombre: 'BODEGA CUATRO' }).id, nombre: 'BODEGA CINCO' }), eliminarBodega: () => ({ id: ok('crearBodega', { nombre: 'BODEGA TRES' }).id }), marcarLeidas: () => ({ ids: env.filas('notificaciones').map((n) => n.id) }),
    fijarTasaManual: () => ({ valor: 3800 }), quitarTasaManual: () => (ok('fijarTasaManual', { valor: 3800 }), {}),
    cambiarEstadoTercero: () => ({ id: 'TE-000003', activo: false }), unirTerceros: () => ({ id: 'TE-000001', repetidos: ['TE-000003'], confirmar_unir: true }),
    guardarPrecioLista: () => ({ producto_id: 'PR-000001', precio_lista: 3000000, confirmar_minimo: true }),
    guardarMargenes: () => ({ clientes: [{ id: 'TE-000001', margen_tipo: 'cop', margen_valor: 191919 }], proteccion: { tipo: 'pct', valor: 6.66 }, nota: 'MARGENSECRETO' }),
    editarVenta: () => ({ id: m.aCredito.id, observacion: 'entregada', lineas: [{ id: m.aCredito.lineas[0].id, precio_cop: 1300000 }], confirmar_minimo: true }),
    devolverEquipoVenta: () => ({ venta_id: m.pagada.id, linea_id: m.pagada.lineas[0].id, motivo: 'no le gustó', bodega_id: 'BO-000001' }), anularVenta: () => ({ id: m.pagada.id, motivo: 'se equivocó', anular_pagos: true }), anularAbono: () => ({ id: m.abono.id, motivo: 'no llegó' }),
    devolverAFavor: () => (ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: efectivo, monto: 210000, confirmar_excedente: true }), { cliente_id: 'TE-000004', cuenta_id: banco, monto: 210000, nota: 'por transferencia' }),
    anularDevolucion: () => ({ id: m.devolucion.id, motivo: 'se equivocó', confirmar_conciliado: true }),
    editarConsignacion: () => ({ id: m.consignaciones[0], precio_pactado: 1300000, nota: 'rebajado', confirmar_minimo: true }),
    guardarCosto: () => ({ lotes: [{ ids: [e.sinCosto], costo_usdt: 345.67, tasa: 3511.11, flete_cop: 272727 }, { ids: [e.libre, e.aCredito], costo_cop: 2345678 }], confirmar_costo: true }),
    anularReparacion: () => ({ id: que('reparaciones', (r) => r.valor_cop), motivo: 'era otro equipo', confirmar_conciliado: true }),
    guardarProducto: () => ({ id: 'PR-000001', color: 'BLANCO' }), unirProductos: () => ({ id: 'PR-000001', repetidos: ['PR-000002'], confirmar_unir: true }),
    guardarCuenta: () => ({ nombre: 'Nequi', moneda: 'COP', tipo: 'banco', gmf: false, saldo_inicial: 98765432, fecha_saldo: '2026-12-01', nota: 'CUENTASECRETA' }), eliminarCuenta: () => ({ id: banco, confirmar_saldo: true }),
    guardarSaldosIniciales: () => ({ fecha: '2026-12-01', saldos: [{ cuenta_id: efectivo, saldo: 98765432 }] }), registrarMovimiento: () => ({ cuenta_id: banco, tipo: 'retiro', monto: 5432198, nota: 'RETIROSECRETO' }),
    trasladarDinero: () => ({ origen_id: banco, destino_id: efectivo, monto: 1717171, nota: 'TRASLADOSECRETO' }), registrarCompraUsdt: () => ({ tipo: 'compra', cuenta_id: banco, wallet_id: wallet, usdt: 1111.11, tasa: 3522.22, tercero: 'VENDEDORSECRETO' }),
    anularMovimiento: () => ({ id: que('movimientos_caja', (x) => x.nota === 'APORTESECRETO'), motivo: M, confirmar_conciliado: true }),
    conciliar: () => ({ cuenta_id: efectivo, fecha: '2026-12-20', saldo_banco: 91827364, movimientos: [], ajustar: true, nota: 'CONCILIACIONSECRETA', confirmar_diferencia: true }), anularConciliacion: () => ({ id: env.filas('conciliaciones')[0].id }),
    guardarPedido: () => Object.assign({ pago: { cuenta_id: wallet, monto: 345.67 } }, pedido), cerrarPedido: () => ({ id: 'PE-000001', motivo: M, confirmar_cierre: true }), anularPedido: () => ({ id: ok('guardarPedido', pedido).id, motivo: M }),
    registrarFlete: () => ({ equipos_ids: [e.libre, e.arreglado, e.consignado, e.aCredito], valor: 88.88, moneda: 'USDT', nota: 'FLETESECRETO', pago: { cuenta_id: wallet } }),
    guardarPorPagar: () => ({ concepto: 'CONCEPTOSECRETO', moneda: 'COP', valor: 6543211 }), anularPorPagar: () => ({ id: deuda('CONCEPTOSECRETO'), motivo: M }),
    pagarProveedor: () => ({ cxp_id: deuda('mercancia'), cuenta_id: banco, monto: 123.45, tasa: 3599.99, nota: 'PAGOSECRETO' }), anularPagoProveedor: () => ({ id: env.filas('pagos_proveedor')[0].id, motivo: M, confirmar_conciliado: true }),
    usarSobrante: () => { // un pedido de 2 pagado completo que se cierra con 1
      const p = ok('guardarPedido', Object.assign({ pago: { cuenta_id: wallet, monto: 691.34 } }, pedido));
      ok('recibirLote', { pedido_linea_id: p.lineas[0].id, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '350000000000808' }] });
      ok('cerrarPedido', { id: p.id, motivo: M, confirmar_cierre: true });
      return { cxp_id: que('cuentas_por_pagar', (x) => x.pedido_id === p.id), cuenta_id: wallet, monto: 123.45, nota: 'PAGOSECRETO' };
    },
    vincularEquipos: () => ({ pedido_linea_id: m.linea, equipos_ids: [e.sinCosto], confirmar_producto: true }), desvincularEquipos: () => ({ equipos_ids: [e.dePedido] }),
    guardarGasto: () => ({ descripcion: 'GASTOSECRETO', categoria_id: 'CG-000001', monto: 8765431, cuenta_id: banco }), eliminarGasto: () => ({ id: gasto(), motivo: M, confirmar_conciliado: true }), restaurarGasto: () => { const id = gasto(); ok('eliminarGasto', { id, motivo: M, confirmar_conciliado: true }); return { id }; }, reclasificarGastos: () => ({ ids: [gasto()], categoria_id: categoria() }),
    guardarCategoria: () => ({ nombre: 'CATEGORIASECRETA', clase: 'operativo' }), eliminarCategoria: () => ({ id: categoria() }),
    guardarParametros: () => ({ valores: { redondeo_precio: 50000 } }), guardarEmpresa: () => ({ nombre: 'NEGOCIO UNO', condiciones: 'garantía de 30 días' }), guardarLogo: () => ({ logo: 'data:image/png;base64,iVBORw0KGgo=' }),
    guardarUsuario: () => ({ email: 'otro@ejemplo.com', nombre: 'Otra persona', rol: 'asistente', activo: true, nuevo: true }),
    guardarPrestamo: () => ({ id: 'PS-000001', capital: 87654321, saldo_capital: 76543219, tasa_mensual: 0.0444, nota: 'PRESTAMOSECRETO' }), registrarPagoPrestamo: () => ({ prestamo_id: 'PS-000001', cuenta_id: banco, interes: 3434343, capital: 1212121, nota: 'PRESTAMOSECRETO' }),
    anularPagoPrestamo: () => ({ id: 'PP-000001', motivo: M, confirmar_conciliado: true }), guardarPlan: () => ({ prestamo_id: 'PS-000001', filas: [{ periodo: '2027-01', abono_capital: 1515151 }] }),
    cargarDatos: () => ({ aplicar: true, hojas: {
      cuentas: [{ fila: 5, nombre: 'Efectivo', saldo: 4321987, fecha: '2026-12-02' }], clientes: [{ fila: 5, id: 'TE-000003', nombre: 'SOCIO UNO', margen_cop: 191919 }],
      pedidos: [{ fila: 5, pedido: 'P-9', fecha: '2026-12-20', proveedor: 'PROVEEDOR UNO', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 2, valor_usdt: 345.67 }], nuevos: [{ fila: 5, imei: '350000000000909', que: 'IPHONE 17 256GB NEGRO', bodega: 'BODEGA UNO', costo_cop: 2345678 }],
      equipos: [{ fila: 5, id: e.sinCosto, costo_usdt: 345.67, tasa: 3511.11 }, { fila: 6, id: e.enArreglo, donde: 'Disponible' }], facturas: [{ fila: 5, id: m.aCredito.id, saldo: 1000000 }], gastos: [{ fila: 5, id: gasto(), categoria: env.filas('categorias_gasto').find((c) => c.clase === 'personal_socio').nombre }]
    } }),
    revisarDatos: () => ({}), arreglarDato: () => { const d = env.hoja('equipos').datos; d.find((f) => f[0] === e.libre)[d[0].indexOf('estado')] = 'vendido'; return { tipo: 'equipo', id: e.libre, bodega_id: 'BO-000001', confirmar_arreglo: true }; }, // alguien lo cambió en la hoja
    // las que también usa el asistente, con lo que solo puede poner el administrador
    recibirEquipo: () => Object.assign({}, C.recibirEquipo[0], { costo_usdt: 345.67, tasa: 3511.11 }), recibirLote: () => Object.assign({}, C.recibirLote[0], { costo_cop: 1234567 }),
    crearVenta: () => ({ cliente_id: 'TE-000001', tipo: 'credito', lineas: [{ equipo_id: e.libre, precio_cop: 1240000 }], pagos: [], margen_tipo: 'pct', margen_valor: 7.77, guardar_margen: true, confirmar_minimo: true }),
    entregarConsignacion: () => ({ cliente_id: 'TE-000001', equipos: [{ equipo_id: e.libre, precio_pactado: 1900000 }], margen_tipo: 'cop', margen_valor: 191919 }),
    guardarReparacion: () => ({ equipo_id: e.libre, descripcion: 'cambio de tapa', valor_cop: 272727, cuenta_id: banco }), cambiarEstadoEquipos: () => ({ ids: [e.libre], estado: 'baja', motivo: 'se perdió' }),
    editarEquipo: () => ({ id: e.libre, imei: '350000000000777', proveedor_id: 'TE-000002', fecha_ingreso: '2026-12-02', nota: 'corregido' }), guardarTercero: () => ({ id: 'TE-000001', plazo_dias: 30, cupo_cop: 20000000, nivel_precio: 'A', margen_tipo: 'cop', margen_valor: 191919 })
  };
}

const RAROS = [undefined, null, '', 0, -1, 1, 0.4, 1e13, 'Infinity', '1e999', 'abc', '__proto__', 'constructor', 'EQ-999999', '350000000000199', '=IMPORTXML("http://ejemplo.com")', [], [null], {}, { toString: 1 }, { id: 'EQ-000001' }, true,
  'x'.repeat(60000), '2026-12-20', '2020-01-02', '9999-99-99', '2199-01-01', 'admin', 'anulada', 'anulado', 'baja', 'USDT'];
/** Cambia cada dato, a cualquier profundidad, por cada uno de los raros. */
function* conRaros(d) {
  for (const k of d && typeof d === 'object' ? Object.keys(d) : []) {
    const con = (v) => { const c = Array.isArray(d) ? d.slice() : Object.assign({}, d); c[k] = v; return c; };
    for (const v of RAROS) yield [k, v, con(v)];
    for (const [k2, v, c] of conRaros(d[k])) yield [k + '.' + k2, v, con(c)];
  }
}

// ---------- Pruebas ----------

test('cada acción del servidor tiene decidido quién la puede usar', () => {
  const tabla = limpio().env.ctx.acciones_(), con = (f) => Object.keys(tabla).filter((a) => f(tabla[a])).sort();
  assert.deepEqual(con((d) => d.publica), ['login']);
  assert.deepEqual(con((d) => !d.publica && d.roles.includes('asistente')), [...CONSULTA, ...ESCRIBE].sort(), 'acción que usa el asistente: anótela en CONSULTA o ESCRIBE y póngale datos en casos()');
  assert.deepEqual(con((d) => !d.publica && !d.roles.includes('asistente')), [...SOLO_ADMIN].sort(), 'acción solo del administrador: anótela en SOLO_ADMIN');
  assert.deepEqual(con((d) => !d.publica && d.roles.some((r) => !['admin', 'asistente'].includes(r))), [], 'rol desconocido');
  assert.deepEqual(Object.keys(casos(limpio())).sort(), [...CONSULTA, ...ESCRIBE].sort());
});

test('cada pestaña y cada columna de plata tiene decidido si el asistente la puede ver', () => {
  const { ESQUEMA, COLUMNAS_NUMERO } = limpio().env.ctx, anotada = (t, c) => lista(SECRETAS[t] || '').includes(c) || lista(VISIBLES[t] || '').includes(c);
  const pestanas = Object.keys(ESQUEMA), faltan = pestanas.flatMap((t) => ESQUEMA[t].filter((c) => COLUMNAS_NUMERO.includes(c) && !NO_ES_PLATA.includes(c) && t !== 'parametros' && !anotada(t, c)).map((c) => t + '.' + c));
  assert.deepEqual(faltan, [], 'columna numérica nueva: anótela en SECRETAS o en VISIBLES');
  assert.deepEqual([...new Set([...Object.keys(SECRETAS), ...Object.keys(VISIBLES), ...SIN_PLATA])].sort(), pestanas.sort(), 'pestaña nueva: anótela en SECRETAS, VISIBLES o SIN_PLATA');
  assert.deepEqual([SECRETAS, VISIBLES].flatMap((m) => Object.entries(m)).flatMap(([t, cols]) => lista(cols).filter((c) => !ESQUEMA[t].includes(c)).map((c) => t + '.' + c)), [], 'está anotada aquí y ya no existe');
});

test('lo que es solo del administrador responde "no tiene permiso" y nada más, con cualquier dato', () => {
  const m = limpio(), { e } = m;
  const real = {
    id: m.aCredito.id, ids: [e.libre], venta_id: m.aCredito.id, linea_id: m.aCredito.lineas[0].id, equipo_id: e.libre, equipos_ids: [e.libre], tercero_id: 'TE-000001', cliente_id: 'TE-000001', proveedor_id: 'TE-000002',
    pedido_id: 'PE-000001', cxp_id: 'CP-000001', cuenta_id: m.banco, prestamo_id: 'PS-000001', categoria_id: 'CG-000001', producto_id: 'PR-000001', desde: '2026-12-01', hasta: '2026-12-20', tipo: 'mes', monto: 1, valor: 1, tasa: 3700,
    fecha: '2026-12-20', saldo_banco: 1, movimientos: [], motivo: 'x', nota: 'x', nombre: 'X', costo_cop: 1, precio_cop: 1, precio_pactado: 1, activo: true, email: 'asistente@ejemplo.com', rol: 'admin', hojas: {}, clave: 'margen_general_valor'
  };
  for (const a of SOLO_ADMIN) for (const d of [undefined, real, null, [], 'x', { toString: 1 }]) {
    const x = como(m, a, d);
    assert.deepEqual(x.r, NO, a);
    assert.deepEqual(soloConstancia(x.cambio), [], a);
  }
});

test('ninguna respuesta le deja ver costos, márgenes, ganancia, bancos, gastos ni deudas; al administrador sí', () => {
  const m = limpio(), { env } = m, C = casos(m), malas = [], conValores = [];
  for (const a of [...CONSULTA, ...ESCRIBE]) for (const d of C[a]) {
    m.volver();
    const { r } = como(m, a, d);
    if (!r.ok) malas.push(a + ' debía salir bien: ' + r.code + ' ' + r.error);
    deMas(m, a, r).forEach((x) => malas.push(a + ': ' + x));
    m.volver();
    if (!conValores.includes(a) && m.valores.test(JSON.stringify(env.api(a, d, env.admin)))) conValores.push(a);
  }
  assert.deepEqual(malas, []);
  // La prueba sirve: con los mismos datos, al administrador sí le llegan esos valores. (En los documentos no salen ni para él: van para el cliente.)
  assert.deepEqual(conValores.sort(), lista(`buscarImei cotizar crearVenta editarEquipo getConteo getEquipo getEstadoCuenta getInicio getTercero getVenta guardarConteo guardarReparacion listaPrecios listarEquipos listarReparaciones
    listarTerceros listarVentas recibirEquipo recibirLote trasladarEquipo trasladarEquipos venderConsignacion`));
});

test('aunque un módulo se equivoque y mande costos, el servidor se los quita al asistente antes de responder', () => {
  const { env } = limpio(), original = env.ctx.accionListarBodegas_;
  const de_mas = Object.fromEntries(lista(`costo_total costo_cop costo_usdt costo_ref costo_nuevo minimo margen_valor margen_nuevo utilidad utilidad_realizada ganancia flete_asignado flete_total_cop
    reparaciones_cop valor_unit_usdt total_usdt tasa_pagada saldo_banco saldo_inicial por_pagar valor_cop cuenta_id antes_json`).map((k) => [k, 1]));
  try {
    env.ctx.accionListarBodegas_ = () => [Object.assign({ nombre: 'BODEGA UNO', dentro: [de_mas] }, de_mas)];
    assert.deepEqual(env.ok('listarBodegas', {}, env.asis), [{ nombre: 'BODEGA UNO', dentro: [{}] }]);
    assert.equal(env.ok('listarBodegas', {}, env.admin)[0].dentro[0].costo_total, 1);
  } finally { env.ctx.accionListarBodegas_ = original; }
});

test('y sin ese filtro, cada acción arma por su cuenta solo lo que el asistente puede ver', () => {
  const m = limpio(), { env } = m, C = casos(m), original = env.ctx.quitarSensibles_, confian = new Set();
  try {
    env.ctx.quitarSensibles_ = (x) => x;
    for (const a of [...CONSULTA, ...ESCRIBE]) for (const d of C[a]) { m.volver(); if (deMas(m, a, como(m, a, d).r).length) confian.add(a); }
  } finally { env.ctx.quitarSensibles_ = original; }
  assert.deepEqual([...confian].sort(), ['getEstadoCuenta', 'venderConsignacion'], 'solo estas dos, que llaman ellas mismas al filtro');
});

test('los textos libres que lee el asistente son los de TEXTOS_QUE_LEE; los demás, ni en los documentos', () => {
  const m = limpio(), { env } = m, C = casos(m), { ESQUEMA, COLUMNAS_NUMERO } = env.ctx, lee = new Set(), delCliente = new Set();
  const plano = (o) => Object.entries(o).flatMap(([t, cols]) => lista(cols).map((c) => t + '.' + c)).sort();
  for (const a of [...CONSULTA, ...ESCRIBE]) for (const d of C[a]) {
    m.volver();
    for (const t of Object.keys(ESQUEMA)) env.hoja(t).datos[0].forEach((c, i) => { // en cada celda, el nombre de su columna (un producto sin color sigue sin color: ahí sale el de cada equipo)
      if (t !== 'parametros' && !CODIGOS.test(c) && !COLUMNAS_NUMERO.includes(c)) env.hoja(t).datos.slice(1).forEach((f) => { if (f.some((v) => v !== '' && v !== undefined) && !(t === 'productos' && c === 'color' && !f[i])) f[i] = (f[i] === undefined ? '' : f[i]) + ' ‹' + t + '.' + c + '›'; });
    });
    for (const x of JSON.stringify(env.api(a, d, env.asis)).match(/‹[^›]+›/g) || []) { const y = x.slice(1, -1).toLowerCase(); lee.add(y); if (/^datos/.test(a)) delCliente.add(y); } // el color sale en mayúsculas dentro del nombre del equipo
  }
  assert.deepEqual([...lee].sort(), plano(TEXTOS_QUE_LEE), 'si el asistente debe leer esa columna, anótela en TEXTOS_QUE_LEE');
  assert.deepEqual([...delCliente].sort(), plano(TEXTOS_DEL_CLIENTE), 'si el cliente debe ver esa columna en un documento, anótela en TEXTOS_DEL_CLIENTE');
});

test('nada de lo que guarda el administrador deja un valor escrito en los textos que lee el asistente', () => {
  const m = limpio(), { env } = m, G = guardaElAdmin(m), malas = [];
  assert.deepEqual(SOLO_ADMIN.filter((a) => !/^(get|listar|exportar|datos)/.test(a) && !G[a]), [], 'acción nueva: póngale datos en guardaElAdmin()');
  const textos = () => Object.entries(TEXTOS_QUE_LEE).flatMap(([t, cols]) => env.filas(t).flatMap((f) => lista(cols).map((c) => t + '.' + c + ': ' + f[c])));
  for (const [a, datos] of Object.entries(G)) {
    m.volver();
    const d = datos(), antes = new Set(textos()), r = env.api(a, d, env.admin);
    if (!r.ok) malas.push(a + ' debía salir bien: ' + r.code + ' ' + r.error);
    if (a === 'cargarDatos') r.data.hojas.forEach((h) => { if (h.problemas.length || !h.cambios.length) malas.push('no cargó ' + h.id + ': ' + JSON.stringify(h.problemas)); });
    textos().filter((t) => !antes.has(t) && (m.valores.test(t) || PALABRAS.test(t))).forEach((t) => malas.push(a + ' dejó escrito ' + t));
  }
  assert.deepEqual(malas, []);
});

test('con datos raros o a propósito tampoco se le escapa nada, nada queda a medias y todo lo que se guarda se avisa', () => {
  const m = limpio(), C = casos(m), malas = new Set(), admins = 3; // los dos administradores y el correo de avisos
  for (const a of [...CONSULTA, ...ESCRIBE]) for (const [k, v, d] of [...C[a].slice(0, 4).flatMap((d) => [...conRaros(d)]), ...[null, 'x', 5, true, [], [null]].map((x) => ['todo', x, x])]) {
    m.volver();
    const x = como(m, a, d), r = x.r, que = a + ' con ' + k + ' = ' + String(JSON.stringify(v)).slice(0, 40) + ': ';
    deMas(m, a, r).forEach((y) => malas.add(que + y));
    if (!r.ok && soloConstancia(x.cambio).length) malas.add(que + 'falló (' + r.error + ') y cambió ' + x.cambio);
    if (r.ok && x.cambio.length && (!x.bitacora.some((b) => b.usuario === 'asistente@ejemplo.com') || new Set(x.avisos.map((n) => n.para)).size !== admins)) malas.add(que + 'guardó sin bitácora o sin aviso');
    if (r.ok && x.cambio.length && !ESCRIBE.includes(a)) malas.add(que + 'una consulta cambió ' + x.cambio);
    // Un objeto o un vacío donde va un texto no puede venir de la app: ahí se acepta la falla interna, sin detalles.
    if (r.code === 'INTERNAL' && !(v === undefined || v === null || typeof v === 'object')) malas.add(que + 'falla interna');
  }
  assert.deepEqual([...malas].slice(0, 30), []);
  assert.equal(vm.runInContext('Object.keys(Object.prototype).length', m.env.ctx), 0, 'un id inventado no puede tocar los objetos de JavaScript');
});

test('cada cosa que guarda queda en la bitácora con su nombre y le llega a cada administrador en palabras claras', () => {
  const m = limpio(), C = casos(m);
  for (const a of ESCRIBE) for (const d of C[a]) {
    m.volver();
    const x = como(m, a, d), clave = a === 'guardarReparacion' && d.id ? 'editarReparacion' : a === 'guardarContactos' || a === 'guardarTercero' ? /tercero|contacto/i : a;
    assert.ok(x.r.ok, a + ': ' + x.r.error);
    const b = x.bitacora.filter((f) => (clave instanceof RegExp ? clave.test(f.accion) : f.accion === clave));
    assert.ok(b.length && b.every((f) => f.usuario === 'asistente@ejemplo.com'), a + ' no quedó en la bitácora: ' + x.bitacora.map((f) => f.accion));
    assert.deepEqual([...new Set(x.avisos.map((n) => n.para))].sort(), ['admin@ejemplo.com', 'secreto@ejemplo.com', 'socio@ejemplo.com'], a + ' no avisó');
    x.avisos.forEach((n) => { assert.match(n.mensaje, /^Asistente: ./, a); assert.doesNotMatch(n.mensaje, /\b[A-Z]{2}-\d{6}\b|undefined|null|NaN|\[object/, a); });
  }
  m.volver();
  assert.equal(como(m, 'marcarSoporte', { tipo: 'venta', id: m.aCredito.id, enviado: true }).avisos[0].mensaje, 'Asistente: marcó como enviado el soporte de la factura 0001 de CLIENTE UNO');
  como(m, 'marcarSoporte', { tipo: 'abono', id: m.abono.id, enviado: true });
  assert.equal(como(m, 'marcarSoporte', { tipo: 'abono', id: m.abono.id, enviado: false }).avisos[0].mensaje, 'Asistente: quitó la marca de enviado al soporte del abono de $365.000 de CLIENTE UNO');
  assert.equal(como(m, 'marcarSoporte', { tipo: 'consignacion', id: m.entrega.lote, enviado: true }).avisos[0].mensaje, 'Asistente: marcó como enviado el soporte de la entrega en consignación C-0001 de CLIENTE DOS');

  // con una tasa inventada, 300 USDT pagan $3.000.000: la protección de precios no lo ve, así que el aviso dice con qué se pagó
  const pagos = [{ medio_id: m.wallet, monto: 300, tasa: 10000 }], dice = /pagó 300 USDT a \$10\.000 en Wallet USDT/i;
  for (const [a, d] of [
    ['crearVenta', { cliente_id: 'TE-000001', tipo: 'contado', lineas: [{ equipo_id: m.e.libre, precio_cop: 3000000 }], pagos }],
    ['venderConsignacion', { ids: [m.consignaciones[0]], tipo: 'contado', precios: { [m.consignaciones[0]]: 3000000 }, pagos }], ['registrarAbono', { cliente_id: 'TE-000001', medio_id: m.wallet, monto: 300, tasa: 10000 }]
  ]) {
    m.volver();
    const x = como(m, a, d);
    assert.ok(x.r.ok, a + ': ' + x.r.error);
    assert.match(x.avisos[0].mensaje, a === 'registrarAbono' ? /un abono de 300 USDT a \$10\.000 \(\$3\.000\.000\)/ : dice);
    assert.match(x.bitacora.find((b) => b.accion === a).despues_json, /300 USDT a \$10\.000/, a);
  }
});

test('el aviso dice lo que no se ve a simple vista: otra fecha, plata que no suma en la cuenta, saldo a favor usado y un dato cambiado', () => {
  const m = limpio(), { env, e, efectivo } = m, [c1] = m.consignaciones, aviso = (a, d) => { const x = como(m, a, d); assert.ok(x.r.ok, a + ': ' + x.r.error); return x.avisos[0].mensaje; };
  // los saldos iniciales son del 1 de diciembre: un pago con fecha de noviembre baja la deuda y no aparece en la caja
  const uno = [{ medio_id: efectivo, monto: 1900000 }], venta = (d) => Object.assign({ cliente_id: 'TE-000001', tipo: 'contado', lineas: [{ equipo_id: e.libre, precio_cop: 1900000 }], pagos: uno }, d), falta = /plata no suma en el saldo de Efectivo, que empieza el 1-dic-2026/;
  const caja = () => { env.ctx.reiniciarCache_(); return env.ctx.saldosCuentas_()[efectivo].saldo; }, antes = caja();
  for (const [a, d, fecha] of [
    ['crearVenta', venta({ fecha: '2026-11-15' }), /con fecha 15-nov-2026\)\. Pagó \$1\.900\.000 en Efectivo\. Por la fecha/],
    ['registrarAbono', { cliente_id: 'TE-000001', medio_id: efectivo, monto: 100000, fecha: '2026-11-25' }, /con fecha 25-nov-2026/]
  ]) { m.volver(); const t = aviso(a, d); assert.match(t, fecha); assert.match(t, falta); assert.equal(caja(), antes, 'de verdad no suma'); }
  m.volver();
  assert.match(aviso('entregarConsignacion', { cliente_id: 'TE-000001', fecha: '2026-11-25', equipos: [{ equipo_id: e.libre, precio_pactado: 1900000 }] }), /\(C-0002, con fecha 25-nov-2026\): /);
  env.hoja('consignaciones').datos.slice(1).forEach((f) => { f[1] = '2026-11-20'; }); // entregada antes, para poder cerrarla en noviembre
  const cierre = aviso('venderConsignacion', { ids: [c1], fecha: '2026-11-30', tipo: 'contado', precios: { [c1]: 1900000 }, pagos: uno });
  assert.match(cierre, /de contado, con fecha 30-nov-2026\): .* a \$1\.900\.000, pactado \$1\.700\.000\. Pagó \$1\.900\.000 en Efectivo\. Por la fecha/); assert.match(cierre, falta);
  m.volver();
  assert.match(aviso('devolverConsignacion', { ids: [c1], fecha: '2026-12-15' }), /en BODEGA UNO, con fecha 15-dic-2026: /);
  m.volver();
  assert.doesNotMatch(aviso('crearVenta', venta()), /fecha|no suma|a favor/, 'lo normal no lleva advertencias');
  // paga con lo que tenía a favor
  m.volver();
  env.ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: efectivo, monto: 500000 }, env.asis);
  assert.match(aviso('crearVenta', venta({ cliente_id: 'TE-000004', usar_a_favor: true, pagos: [{ medio_id: efectivo, monto: 1400000 }] })), /de contado\)\. Pagó \$1\.400\.000 en Efectivo y usó \$500\.000 que tenía a favor$/);
  m.volver();
  env.ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: efectivo, monto: 5000000 }, env.asis);
  assert.match(aviso('venderConsignacion', { ids: [c1], tipo: 'contado', usar_a_favor: true, pagos: [] }), /\. Usó \$1\.700\.000 que tenía a favor$/);
  // a crédito se usa solo: si no se dice, lo que debe no cuadra con lo que pagó
  for (const [a, d, dice] of [
    ['crearVenta', venta({ cliente_id: 'TE-000004', tipo: 'credito', pagos: [{ medio_id: efectivo, monto: 400000 }] }), /a crédito: debe \$1\.000\.000\)\. Pagó \$400\.000 en Efectivo y usó \$500\.000 que tenía a favor$/],
    ['venderConsignacion', { ids: [c1], tipo: 'credito', pagos: [] }, /, a crédito\): .*\. Usó \$500\.000 que tenía a favor$/]
  ]) { m.volver(); env.ok('registrarAbono', { cliente_id: 'TE-000004', medio_id: efectivo, monto: 500000 }, env.asis); assert.match(aviso(a, d), dice); }
  // llenar un WhatsApp que faltaba no es lo mismo que cambiarlo
  assert.equal(aviso('guardarContactos', { contactos: [{ id: 'TE-000004', telefono_whatsapp: '3000000007' }] }), 'Asistente: completó los datos de contacto de CLIENTE DOS');
  assert.equal(aviso('guardarContactos', { contactos: [{ id: 'TE-000004', telefono_whatsapp: '3000000008' }] }), 'Asistente: cambió los datos de contacto de CLIENTE DOS');
  assert.match(env.ok('getBitacora', {}).find((b) => b.accion === 'guardarContactos').detalle, /CLIENTE DOS; WhatsApp: 573000000007 → 573000000008/);
});

test('los campos del administrador que mande desde la consola no cambian nada', () => {
  const m = limpio(), { env } = m, C = casos(m);
  const deMasiado = {
    margen_tipo: 'pct', margen_valor: -50, guardar_margen: true, confirmar_minimo: true, confirmar_costo: true, valor_cop: 1, por_pagar: true, cuenta_id: m.banco, plazo_dias: 365, cupo_cop: 1, nivel_precio: 'SOCIO', precio_lista: 1,
    rol: 'admin', usuario: 'admin@ejemplo.com', email: 'admin@ejemplo.com', anulado: true, anulada: true, saldo: 0, utilidad: 1, flete_cop: 1, activo: false, conciliado: true, soporte_enviado: true
  };
  const intocables = () => JSON.stringify([
    ...Object.entries({
      terceros: 'nivel_precio plazo_dias cupo_cop margen_tipo margen_valor activo', productos: 'precio_base_B precio_minimo precio_lista activo unido_a', equipos: 'costo_usdt costo_cop flete_asignado reparaciones_cop costo_total costo_estimado',
      reparaciones: 'valor_cop cuenta_id cxp_id anulada', ventas: 'costo_total margen_tipo margen_valor', venta_lineas: 'costo margen_tipo margen_valor'
    }).map(([t, cols]) => env.filas(t).filter((f) => ya[t].has(f.id)).map((f) => lista(cols).map((c) => f[c]))),
    ...lista('usuarios cuentas gastos categorias_gasto cuentas_por_pagar pagos_proveedor compras_usdt conciliaciones prestamos pagos_prestamo plan_capital margenes_hist tasas_dia').map((t) => env.filas(t)),
    env.filas('parametros').filter((p) => !/^contador_|consecutivo_/.test(p.clave)), env.filas('movimientos_caja').filter((x) => x.ref_tipo !== 'abonos')
  ]);
  const ya = {}; lista('terceros productos equipos reparaciones ventas venta_lineas').forEach((t) => { ya[t] = new Set(env.filas(t).map((f) => f.id)); });
  const antes = intocables();
  for (const a of ESCRIBE) for (const d of C[a].filter((x) => !x.pedido_linea_id)) { // al recibir un pedido, el servidor sí reparte su costo
    m.volver();
    const x = Object.assign({}, deMasiado, d);
    ['lineas', 'equipos', 'contactos', 'unidades', 'pagos'].forEach((k) => { if (Array.isArray(x[k])) x[k] = x[k].map((f) => Object.assign({}, deMasiado, f)); });
    const { r } = como(m, a, x);
    assert.deepEqual(deMas(m, a, r), [], a);
    assert.ok(r.ok, a + ': ' + r.error);
    assert.equal(intocables(), antes, a + ' cambió algo que es del administrador');
    lista('terceros reparaciones ventas venta_lineas').forEach((t) => env.filas(t).filter((f) => !ya[t].has(f.id)).forEach((f) => {
      assert.deepEqual([f.margen_tipo || '', f.margen_valor || '', f.valor_cop || '', f.cuenta_id || '', f.plazo_dias || ''], ['', '', '', '', ''], a + ' ' + t);
    }));
  }
  for (const [a, d] of [['recibirEquipo', C.recibirEquipo[0]], ['recibirLote', C.recibirLote[0]]]) for (const c of [{ costo_cop: 100 }, { costo_usdt: 1, tasa: 3700 }]) {
    m.volver();
    const x = como(m, a, Object.assign({}, d, c));
    assert.deepEqual([x.r.code, soloConstancia(x.cambio)], ['FORBIDDEN', []], a);
  }
});

test('el nombre de un producto no puede llevar lo que costó: lo ve el asistente y sale en remisiones y listas', () => {
  const m = limpio(), { env } = m, equipo = { imei: '350000000000801', procedencia: 'nuevo', bodega_id: 'BO-000001' }, cuantos = env.filas('productos').length;
  for (const n of ['IPHONE 17 790 USDT', 'IPHONE 17 790USDT', 'IPHONE 17 790 usd', 'IPHONE 17 790USD', 'IPHONE 17 US$790', 'IPHONE 17 $4.000.000', 'IPHONE 17 4.000.000', 'IPHONE 17 790 dólares', "IPHONE 17 2'900.000", 'IPHONE 17 2900000', 'IPHONE 17 COP2900000', 'IPHONE 17 costo 790']) {
    for (const [a, d] of [
      ['recibirEquipo', Object.assign({ producto_texto: n }, equipo)], ['recibirLote', { producto_texto: 'IPHONE 17', color: n, procedencia: 'nuevo', bodega_id: 'BO-000001', unidades: [{ imei: '350000000000802' }] }],
      ['guardarProducto', { categoria: 'iPhone', modelo: n }], ['guardarProducto', { id: 'PR-000001', modelo: n }], ['guardarPedido', { proveedor_id: 'TE-000002', moneda: 'USDT', lineas: [{ modelo: n, cantidad: 1, valor_unit: 790 }] }]
    ]) {
      const r = env.api(a, d, env.admin);
      assert.deepEqual([r.code, /no puede llevar valores/.test(r.error)], ['VALIDATION', true], a + ' ' + n);
    }
    assert.match(env.ok('cargarDatos', { aplicar: true, hojas: { nuevos: [{ fila: 5, imei: '350000000000803', que: n, bodega: 'BODEGA UNO' }] } }).hojas[0].problemas[0].motivo, /no puede llevar valores/, 'también al cargar el Excel');
  }
  assert.equal(env.filas('productos').length, cuantos);
  for (const n of ['CABLE USB-C', 'APPLE WATCH S10 46MM', 'MACBOOK AIR 13.6 M4', 'IPHONE 17 PRO MAX 1TB', 'FUNDA 195950000017', 'IPHONE 17 COPPER']) env.ok('guardarProducto', { categoria: 'Otros', modelo: n });
  // uno viejo que ya lo trae se puede desactivar, y corregir
  env.sembrar('productos', [{ id: 'PR-000099', categoria: 'iPhone', modelo: 'IPHONE X 100 USDT' }]);
  env.ok('guardarProducto', { id: 'PR-000099', activo: false });
  assert.equal(env.ok('guardarProducto', { id: 'PR-000099', modelo: 'IPHONE X' }).producto, 'IPHONE X');
});

// ---------- Probar precios hasta dar con el costo ----------

/** Guardados que no pueden terminar bien, para preguntar "¿este precio sirve?" sin vender. Cada uno arma los datos con el precio que se prueba. */
function trampas(m) {
  const { e, banco, efectivo } = m, [c1, c2] = m.consignaciones, L = 'x'.repeat(60000);
  const venta = (d, id) => (p) => { const x = typeof d === 'function' ? d(p) : d; return Object.assign({ cliente_id: 'TE-000001', tipo: 'credito', pagos: [], lineas: [{ equipo_id: id || e.libre, precio_cop: p }, ...(x.otras || [])] }, x, { otras: undefined }); };
  const entrega = (d, id) => (p) => Object.assign({ cliente_id: 'TE-000001', equipos: [{ equipo_id: id || e.libre, precio_pactado: p }, ...(d.otras || [])] }, d, { otras: undefined });
  const cerrar = (d) => (p) => Object.assign({ ids: [c1], tipo: 'credito', pagos: [], precios: { [c1]: p } }, d);
  return [
    ['crearVenta', 'TE-000001', e.libre, {
      'de contado sin pagos': venta({ tipo: 'contado' }), 'de contado y falta un peso': venta((p) => ({ tipo: 'contado', pagos: [{ medio_id: efectivo, monto: p - 1 }] })), 'pago que sobra': venta({ pagos: [{ medio_id: efectivo, monto: 9000000 }] }),
      'medio de pago que no existe': venta({ pagos: [{ medio_id: 'CU-999999', monto: 1 }] }), 'pago en cero': venta({ pagos: [{ medio_id: efectivo, monto: 0 }] }), 'tasa imposible': venta({ pagos: [{ medio_id: m.wallet, monto: 1, tasa: 1 }] }),
      'fecha futura': venta({ fecha: '2199-01-01' }), 'vence antes': venta({ vence: '2020-01-02' }), 'otro equipo que no existe': venta({ otras: [{ equipo_id: 'EQ-999999', precio_cop: 1 }] }), 'otro ya vendido': venta({ otras: [{ equipo_id: e.aCredito, precio_cop: 1 }] }),
      'repetido': venta({ otras: [{ equipo_id: e.libre, precio_cop: 9000000 }] }), 'un id de JavaScript': venta({ otras: [{ equipo_id: '__proto__', precio_cop: 9000000 }] }), 'otro id de JavaScript': venta({ otras: [{ equipo_id: 'constructor', precio_cop: 9000000 }] }),
      'texto que no cabe': venta({ observacion: L }), 'clave de guardado larguísima': venta({ op: L }), 'cliente que no existe': venta({ cliente_id: 'TE-999999' })
    }],
    ['crearVenta', 'TE-000001', e.arreglado, { 'en servicio técnico sin confirmar': venta({}, e.arreglado) }],
    ['entregarConsignacion', 'TE-000001', e.libre, {
      'otro que ya está entregado': entrega({ otras: [{ equipo_id: e.consignado, precio_pactado: 1 }] }), 'otro que no existe': entrega({ otras: [{ equipo_id: '__proto__', precio_pactado: 1 }] }), 'otro en servicio técnico sin confirmar': entrega({ otras: [{ equipo_id: e.arreglado, precio_pactado: 9000000 }] }),
      'fecha futura': entrega({ fecha: '2199-01-01' }), 'nota que no cabe': entrega({ nota: L }), 'a un proveedor': entrega({ cliente_id: 'TE-000002' })
    }],
    ['venderConsignacion', 'TE-000004', e.consignado, {
      'de contado sin pagos': cerrar({ tipo: 'contado' }), 'pago que sobra': cerrar({ pagos: [{ medio_id: banco, monto: 9000000 }] }), 'medio que no existe': cerrar({ pagos: [{ medio_id: 'CU-999999', monto: 1 }] }),
      'antes de la entrega': cerrar({ fecha: '2026-12-01' }), 'otra que no existe': cerrar({ ids: [c1, 'CO-999999'] }), 'texto que no cabe': cerrar({ observacion: L }), 'con las dos': cerrar({ ids: [c1, c2], tipo: 'contado' })
    }]
  ];
}

test('probar precios no le dice el costo sin que se note: o no hay pista, o el intento queda avisado y el que pasa es de verdad', () => {
  const m = limpio(), { env } = m, malas = [];
  for (const modo of ['bloquear_asistente', 'bloquear', 'avisar']) for (const [accion, cliente, equipo, armados] of trampas(m)) {
    m.volver();
    const minimo = m.minimo(cliente, equipo);
    assert.ok(minimo > 1234567, 'hay un mínimo que averiguar');
    for (const [nombre, armar] of Object.entries(armados)) {
      const [bajo, alto] = [minimo - 1, minimo].map((p) => { m.volver(); env.fijarParametro('proteccion_modo', modo); return como(m, accion, armar(p)); });
      const dice = (x) => (x.r.ok ? 'bien' : x.r.code + ' ' + x.r.error.replace(/\$[\d.]+/g, '$')), que = `${accion} (${nombre}, modo ${modo}): `;
      [bajo, alto].forEach((x, i) => deMas(m, accion, x.r, minimo - 1 + i).forEach((y) => malas.push(que + y)));
      if (dice(bajo) === dice(alto)) continue;
      if (!bajo.r.ok && !(bajo.bitacora.some((b) => b.accion === 'precioBajoMinimo') && bajo.avisos.length === 3)) malas.push(que + 'supo que el precio no sirve y nadie se enteró: ' + dice(bajo));
      if (!alto.r.ok) malas.push(que + 'supo que el precio sirve sin vender nada: ' + dice(alto));
    }
  }
  assert.deepEqual(malas, []);
});

test('con precios de $1 en la venta, la consignación y la cotización no pasa nada ni se le dice por qué', () => {
  const m = limpio(), { env, e } = m, [c1] = m.consignaciones, uno = [{ medio_id: m.efectivo, monto: 1 }], aviso = /^Asistente: intentó un precio por debajo del mínimo para CLIENTE (UNO|DOS): • IPHONE 17 256GB NEGRO \(35000000000010\d\): \$1$/;
  for (const [a, d] of [
    ['crearVenta', { cliente_id: 'TE-000001', tipo: 'contado', lineas: [{ equipo_id: e.libre, precio_cop: 1 }], pagos: uno, confirmar_minimo: true }], ['entregarConsignacion', { cliente_id: 'TE-000001', equipos: [{ equipo_id: e.libre, precio_pactado: 1 }], confirmar_minimo: true }],
    ['venderConsignacion', { ids: [c1], cliente_id: 'TE-000001', tipo: 'contado', precios: { [c1]: 1 }, pagos: uno, confirmar_minimo: true }]
  ]) {
    m.volver();
    const x = como(m, a, d);
    assert.deepEqual([x.r.code, soloConstancia(x.cambio)], ['VALIDATION', []], a);
    assert.match(x.r.error, /^Este precio está por debajo de lo permitido:\n• IPHONE 17 256GB NEGRO \(\d+\): \$1\nSuba el precio o pídale al administrador que lo haga él con ese precio\.$/, a);
    x.avisos.forEach((n) => assert.equal((aviso.exec(n.mensaje) || [])[1], a === 'venderConsignacion' ? 'DOS' : 'UNO', a + ': ' + n.mensaje)); // y para quién era: el de la consignación, aunque manden otro
  }
  m.volver(); env.fijarParametro('proteccion_modo', 'bloquear');
  assert.match(como(m, 'crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', lineas: [{ equipo_id: e.libre, precio_cop: 1 }] }).r.error, /: \$1\nSuba el precio o consulte al administrador\.$/, 'si está bloqueado para todos, él tampoco lo puede hacer');
  m.volver();
  const c = env.ok('cotizar', { cliente_id: 'TE-000001', equipos: [e.libre], margen_tipo: 'pct', margen_valor: 0 }, env.asis);
  assert.equal(c.equipos[0].sugerido, env.ok('cotizar', { cliente_id: 'TE-000001', equipos: [e.libre] }).equipos[0].sugerido, 'el margen que mande se ignora: con 0 % vería el costo');
});

test('con varios equipos se le nombra uno solo, y no se le dice si hay más mal', () => {
  const costo = 1234567, env = base(Array(8).fill(costo)), ids = env.filas('equipos').map((x) => x.id);
  const pedir = (precios) => env.api('crearVenta', { cliente_id: 'TE-000001', tipo: 'credito', pagos: [], lineas: ids.map((id, i) => ({ equipo_id: id, precio_cop: precios[i] })) }, env.asis);
  const todos = pedir([5, 7, 1, 3, 2, 6, 8, 4].map((n) => n * 1000)), solo = pedir([5, 7, 0, 3, 2, 6, 8, 4].map((n) => (n ? costo + n * 1000 : 1000)));
  assert.equal(todos.code, 'VALIDATION');
  assert.equal(todos.error, solo.error, 'responde igual con uno mal que con ocho');
  assert.equal(todos.error, 'Hay un precio por debajo de lo permitido:\n• IPHONE 17 256GB NEGRO (350000000000003): $1.000\nCompare también los demás con su precio sugerido. Suba el precio o pídale al administrador que lo haga él con ese precio.');
  const avisos = env.filas('notificaciones').filter((n) => n.visible === true && n.para === 'admin@ejemplo.com').map((n) => n.mensaje);
  assert.deepEqual(avisos.map((t) => t.split('•').length - 1), [8, 1], 'al administrador sí le llegan todos');
});

test('si la protección es solo "avisar", el asistente puede seguir, pero al administrador le llega desde que se le pregunta', () => {
  const m = limpio(), { env, e } = m;
  env.fijarParametro('proteccion_modo', 'avisar');
  const venta = (extra) => Object.assign({ cliente_id: 'TE-000001', tipo: 'credito', pagos: [], lineas: [{ equipo_id: e.libre, precio_cop: 1000000 }] }, extra);
  const pregunta = como(m, 'crearVenta', venta());
  assert.deepEqual([pregunta.r.code, pregunta.r.campo, soloConstancia(pregunta.cambio)], ['CONFIRMAR', 'confirmar_minimo', []]);
  assert.equal(pregunta.r.error, 'Este precio está por debajo de lo recomendado:\n• IPHONE 17 256GB NEGRO (350000000000102): $1.000.000\n¿Continuar así? Le llega un aviso al administrador.');
  assert.match(pregunta.avisos[0].mensaje, /^Asistente: puso un precio por debajo del mínimo para CLIENTE UNO y se le pidió confirmar: .*\$1\.000\.000$/);
  // mandar algo que no es ni sí ni no tampoco sirve para preguntar sin que se note
  const rara = como(m, 'crearVenta', venta({ confirmar_minimo: { toString: 1 } })), dice = (x) => [x.r.code, x.avisos.map((n) => n.mensaje)];
  assert.deepEqual(dice(rara), dice(pregunta));
  const hecha = como(m, 'crearVenta', venta({ confirmar_minimo: true }));
  assert.ok(hecha.r.ok, hecha.r.error);
  assert.match(hecha.avisos[0].mensaje, /Quedó por debajo de la ganancia protegida$/);
  m.volver(); env.fijarParametro('proteccion_modo', 'avisar');
  const entrega = como(m, 'entregarConsignacion', { cliente_id: 'TE-000001', equipos: [{ equipo_id: e.libre, precio_pactado: 1000000 }], confirmar_minimo: true });
  assert.match(entrega.avisos[0].mensaje, /entregó en consignación a CLIENTE UNO .*Quedó por debajo de la ganancia protegida$/);
});

// ---------- Lo que intenta y se le bloquea ----------

test('si a un equipo le falta el costo, el aviso dice que no se pudo revisar la ganancia', () => {
  const m = limpio(), { e } = m, falta = /Falta el costo de (.*): no se pudo revisar la ganancia$/, dice = (a, d) => { m.volver(); const x = como(m, a, d); assert.ok(x.r.ok, a + ': ' + x.r.error); assert.deepEqual(deMas(m, a, x.r), [], a); return (falta.exec(x.avisos[0].mensaje) || [])[1]; };
  const venta = (ids) => ({ cliente_id: 'TE-000001', tipo: 'credito', lineas: ids.map((id) => ({ equipo_id: id, precio_cop: 1900000 })), pagos: [] }), entrega = (ids) => ({ cliente_id: 'TE-000001', equipos: ids.map((id) => ({ equipo_id: id, precio_pactado: 1900000 })) });
  for (const [a, d] of [['crearVenta', venta], ['entregarConsignacion', entrega]]) {
    assert.equal(dice(a, d([e.sinCosto])), 'este equipo', a);
    assert.equal(dice(a, d([e.sinCosto, e.libre])), '1 de los 2 equipos', a);
    assert.equal(dice(a, d([e.libre])), undefined, a + ': con costo no se dice nada');
  }
  // y al cerrar una consignación que salió sin costo
  m.volver();
  const { id } = m.env.ok('entregarConsignacion', entrega([e.sinCosto]), m.env.asis).consignaciones[0];
  assert.match(como(m, 'venderConsignacion', { ids: [id], tipo: 'credito', pagos: [] }).avisos[0].mensaje, falta);
});

test('al asistente no se le dice quién le presta plata al negocio: ni en la lista, ni en la ficha, ni en los mensajes', () => {
  const m = limpio(), { env } = m, solo = 'TE-000005', nombre = env.fila('terceros', solo).nombre;
  env.lock((c) => c.actualizar_('terceros', c.buscar_('terceros', 'id', 'TE-000004'), { tipo: 'cliente,prestamista' })); // este además compra
  const pide = (a, d) => { const r = env.api(a, d, env.asis), t = JSON.stringify(r).replaceAll(nombre, ''); assert.doesNotMatch(t, /prestamista|presta dinero/i, a + ' ' + JSON.stringify(d)); return r; };
  for (const d of [{}, { incluirInactivos: true, con_a_favor: true }, { tipo: 'cliente' }]) {
    const l = pide('listarTerceros', d).data;
    assert.ok(!l.some((t) => t.id === solo), 'quien solo presta no le sale');
    assert.equal(l.find((t) => t.id === 'TE-000004').tipo, 'cliente', 'quien además compra sí, como cliente');
  }
  assert.deepEqual(pide('listarTerceros', { tipo: 'prestamista' }).data, [], 'tampoco si los pide por el tipo');
  const lote = [{ equipo_id: m.e.libre, precio_pactado: 5000000, precio_cop: 5000000 }], conSuNumero = [
    ['datosEstadoCuenta'], ['listarVentas'], ['listaPrecios'], ['datosListaPrecios'], ['aplicarAFavor'], ['cotizar', { equipos: [m.e.libre] }], ['registrarAbono', { medio_id: env.cuenta('Efectivo'), monto: 100000 }],
    ['crearVenta', { tipo: 'credito', lineas: lote }], ['editarVenta', { id: m.aCredito.id }], ['entregarConsignacion', { equipos: lote }]
  ].map(([a, d]) => [a, Object.assign({ cliente_id: solo }, d)]);
  // puesto como proveedor o como servicio técnico, su nombre salía después en la ficha del equipo
  const llega = { producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000001', proveedor_id: solo };
  conSuNumero.push(['recibirEquipo', Object.assign({ imei: '350000000000811' }, llega)], ['recibirLote', Object.assign({ unidades: [{ imei: '350000000000812' }] }, llega)], ['editarEquipo', { id: m.e.libre, proveedor_id: solo }],
    ['cambiarEstadoEquipos', { ids: [m.e.libre], estado: 'reparacion', proveedor_id: solo }], ['guardarReparacion', { equipo_id: m.e.libre, descripcion: 'pantalla', proveedor_id: solo }]);
  for (const [a, d] of [['getTercero', { id: solo }], ['guardarTercero', { id: solo, ciudad: 'Cali' }], ['getEstadoCuenta', { cliente_id: solo }]].concat(conSuNumero)) {
    assert.equal(pide(a, d).error, pide(a, JSON.parse(JSON.stringify(d).replace(solo, 'TE-999999'))).error.replace('TE-999999', solo), a + ': como si no existiera');
  }
  assert.match(pide('guardarContactos', { contactos: [{ id: solo, ciudad: 'Cali' }] }).error, /ya no existe/);
  assert.equal(env.fila('terceros', solo).ciudad, '', 'no la cambió');
  assert.match(pide('guardarTercero', { nombre }).error, /Pídale al administrador que la marque también como cliente/);
  // guardarla no le quita a nadie lo que el asistente no ve, y el administrador sigue viendo todo
  assert.equal(pide('guardarTercero', { id: 'TE-000004', ciudad: 'Cali', tipo: 'cliente' }).data.tipo, 'cliente');
  pide('getTercero', { id: 'TE-000004' }); pide('getEstadoCuenta', { cliente_id: 'TE-000004' });
  assert.equal(env.fila('terceros', 'TE-000004').tipo, 'cliente,prestamista');
  assert.deepEqual(env.ok('listarTerceros', { tipo: 'prestamista' }).map((t) => t.id).sort(), ['TE-000004', solo]);
  assert.equal(env.ok('getTercero', { id: solo }).tercero.tipo, 'prestamista');
  for (const a of ['listaPrecios', 'datosListaPrecios']) assert.equal(env.ok(a, { cliente_id: solo }).cliente, nombre);
  // si resulta que también compra, la ficha le abre (la ve en cartera), pero sin decirle que presta plata
  env.sembrar('ventas', [{ id: 'VE-000900', numero: '900', fecha: '2026-12-10', cliente_id: solo, tipo: 'credito', total_cop: 500000, saldo: 500000, estado: 'abierta', usuario: 'migracion' }]);
  assert.deepEqual([pide('getTercero', { id: solo }).data.saldo, pide('getEstadoCuenta', { cliente_id: solo }).data.saldo, pide('listarTerceros', {}).data.find((t) => t.id === solo).tipo], [500000, 500000, '']);
});

test('al cargar el Excel, la vista previa anuncia cada nota que va a leer el asistente o que le sale al cliente', () => {
  const m = limpio(), { env, e } = m, notas = [], imei = (id) => env.fila('equipos', id).imei;
  const fila = (de, d) => { notas.push('apunte de ' + de); return Object.assign({ fila: notas.length + 1, nota: 'apunte de ' + de }, d); };
  const hojas = {
    cuentas: [fila('la cuenta', { nombre: 'Nequi', tipo: 'Banco', moneda: 'Pesos', saldo: 0, fecha: '2026-12-01' })],
    pedidos: [fila('el pedido', { pedido: 'P-77', proveedor: env.fila('terceros', 'TE-000002').nombre, fecha: '2026-12-10', equipo: 'IPHONE 17 256GB NEGRO', cantidad: 1, valor_usdt: 500 })],
    pagos: [fila('el flete', { pedido: 'P-77', que: 'Flete', pagado: 'No', fecha: '2026-12-10', usdt: 40 })],
    nuevos: [fila('lo que llegó', { imei: '350000000000991', que: 'IPHONE 17 256GB NEGRO', bodega: 'BODEGA UNO', costo_cop: 1234567 })],
    equipos: [fila('servicio', { id: e.libre, donde: 'En servicio técnico' }), fila('la baja', { id: e.enLaDos, donde: 'Perdido o dañado' })],
    consignaciones: [fila('lo vendido', { id: m.consignaciones[0], paso: 'Lo vendió' }), fila('lo devuelto', { id: m.consignaciones[1], paso: 'Lo devolvió' })],
    facturas: [fila('la factura', { id: m.aCredito.id, saldo: 0 })],
    ventas: [fila('la venta', { fecha: '2026-12-15', cliente: 'CLIENTE UNO', imei: imei(e.sinCosto), precio: 1900000, forma: 'Crédito' })]
  };
  const previa = env.ok('cargarDatos', { hojas }).hojas, dice = previa.flatMap((h) => h.cambios.map((c) => c.detalle)).join('\n');
  assert.deepEqual(previa.flatMap((h) => h.problemas), []);
  env.ok('cargarDatos', { hojas, aplicar: true });
  const pide = (a, tabla, d) => env.filas(tabla).map((f) => env.ok(a, d(f.id), env.asis));
  const lee = JSON.stringify([pide('getEquipo', 'equipos', (id) => ({ id })), pide('getVenta', 'ventas', (id) => ({ id })), pide('getAbono', 'abonos', (id) => ({ id })), env.ok('historialConsignaciones', {}, env.asis)]);
  const cliente = JSON.stringify([pide('datosRemision', 'ventas', (venta_id) => ({ venta_id })), pide('datosRecibo', 'abonos', (abono_id) => ({ abono_id }))]);
  for (const n of notas) {
    const donde = (dice.match(new RegExp('la nota ([^:]*): "' + n + '"')) || [])[1] || '';
    assert.equal(/cliente/.test(donde), cliente.includes(n), n + ': ' + (donde || 'no se anuncia') + (cliente.includes(n) ? ', y le sale al cliente' : ''));
    assert.equal(!!donde, cliente.includes(n) || lee.includes(n), n + ': ' + (donde || 'no se anuncia') + (lee.includes(n) ? ', y la lee el asistente' : ''));
  }
});

test('lo que intenta sin permiso queda en la bitácora y le llega al administrador, sin llenarlo de avisos', () => {
  const m = limpio(), { env } = m;
  const uno = como(m, 'getBitacora', {}, 'op-1');
  assert.deepEqual(uno.r, NO);
  assert.deepEqual(uno.bitacora.map((b) => [b.usuario, b.accion, JSON.parse(b.despues_json).accion]), [['asistente@ejemplo.com', 'sinPermiso', 'getBitacora']]);
  assert.equal(uno.avisos.length, 3);
  assert.equal(uno.avisos[0].mensaje, 'Asistente: quiso ver información que es solo del administrador. No se le permitió; el detalle está en la bitácora.');
  assert.deepEqual(como(m, 'getBitacora', {}, 'op-1').r, NO, 'repetir el mismo envío no lo da por hecho');
  const otra = como(m, 'anularVenta', { id: m.aCredito.id, motivo: 'x' });
  assert.deepEqual([otra.r.code, otra.bitacora.length, otra.avisos.length], ['FORBIDDEN', 1, 0], 'la bitácora anota cada acción; el aviso va una vez');
  assert.equal(como(m, 'anularVenta', { id: m.aCredito.id, motivo: 'x' }).cambio.length, 0, 'la misma acción no se anota a cada rato');
  assert.deepEqual(env.ok('getBitacora', { usuario: 'asistente@ejemplo.com' }).slice(0, 2).map((b) => b.accion_texto + ' | ' + b.detalle), [ // como lo lee el administrador
    'Intentó algo sin permiso | Qué quiso hacer: Anular venta; Detalle: Su usuario no tiene permiso para esta acción.', 'Intentó algo sin permiso | Qué quiso hacer: Ver bitacora; Detalle: Su usuario no tiene permiso para esta acción.'
  ]);
  // también lo que se niega por dentro de una acción que sí es suya, sin darlo por guardado
  m.volver();
  for (const [a, d] of [['cambiarEstadoEquipos', { ids: [m.e.libre], estado: 'baja', motivo: 'x' }], ['editarEquipo', { id: m.e.libre, imei: '350000000000999' }], ['guardarReparacion', { id: env.filas('reparaciones').find((r) => r.valor_cop).id, descripcion: 'x' }]]) {
    assert.deepEqual([como(m, a, d, 'op-' + a).r.code, como(m, a, d, 'op-' + a).r.code], ['FORBIDDEN', 'FORBIDDEN'], a);
  }
  assert.deepEqual(env.filas('bitacora').filter((b) => b.accion === 'sinPermiso').map((b) => JSON.parse(b.despues_json).accion), ['cambiarEstadoEquipos', 'editarEquipo', 'guardarReparacion']);
  assert.equal(env.filas('notificaciones').filter((n) => n.tipo === 'permiso' && n.visible === true).length, 3);
});

test('si algo falla por dentro, al asistente no se le muestra el detalle; queda para el administrador', () => {
  const m = limpio(), { env } = m, consola = env.ctx.console, real = consola.error, original = env.ctx.accionListarEquipos_, visto = [];
  try {
    consola.error = (x) => visto.push(String(x));
    env.ctx.accionListarEquipos_ = () => { throw new TypeError('costo 1234567 de undefined'); };
    const asis = como(m, 'listarEquipos', {}), admin = env.api('listarEquipos', {}, env.admin);
    assert.deepEqual(asis.r, { ok: false, error: 'Algo falló en el servidor. Intente de nuevo y, si sigue igual, avísele al administrador.', code: 'INTERNAL' });
    assert.deepEqual(asis.bitacora.map((b) => [b.accion, JSON.parse(b.despues_json)]), [['errorDelServidor', { accion: 'listarEquipos', detalle: 'costo 1234567 de undefined' }]]);
    assert.equal(asis.avisos.length, 0);
    assert.match(admin.error, /costo 1234567 de undefined/);
    assert.equal(visto.length, 2, 'y en el registro del servidor');
  } finally { consola.error = real; env.ctx.accionListarEquipos_ = original; }
});

test('un texto que no cabe en la hoja no deja el cambio guardado sin bitácora ni aviso', () => {
  const m = limpio(), { env } = m, x = como(m, 'trasladarEquipos', { imeis: ['350000000000102'], bodega_destino: 'BO-000002', nota: 'x'.repeat(60000) });
  assert.deepEqual([x.r.code, x.cambio, env.fila('equipos', m.e.libre).bodega_id], ['VALIDATION', [], 'BO-000001']);
  assert.match(x.r.error, /demasiado largo/);
  // un aviso con cientos de equipos se recorta: si no cupiera en la celda, el intento quedaría sin constancia
  env.lock((c) => c.avisarSiAsistente_({ email: 'asistente@ejemplo.com', nombre: 'Asistente', rol: 'asistente' }, 'venta', 'y'.repeat(200000), '', ''));
  const largo = env.filas('notificaciones').filter((n) => n.visible === true).pop().mensaje;
  assert.ok(largo.length < 2000 && /completo en la bitácora\)$/.test(largo));
});

test('si a un administrador se le cambia el rol, su sesión abierta deja de ver costos de una vez', () => {
  const m = limpio(), { env } = m, h = env.hoja('usuarios'), fila = h.datos.find((r) => r[0] === 'admin@ejemplo.com');
  assert.match(JSON.stringify(env.api('listarEquipos', {}, env.admin)), m.valores);
  fila[h.datos[0].indexOf('rol')] = 'asistente';
  assert.deepEqual(deMas(m, 'listarEquipos', env.api('listarEquipos', {}, env.admin)), []);
  assert.deepEqual(env.api('getResumen', {}, env.admin), NO);
});

// ---------- La misma pestaña del navegador ----------

test('al salir o al entrar otra persona, la app olvida lo que vio y lo que dejó a medias el administrador', async () => {
  const guardado = Object.create({ getItem(k) { return k in this ? this[k] : null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } });
  const fuera = path.join(__dirname, '..', '..'), pedidos = [], persona = (email, rol) => ({ session: 's-' + rol, email, nombre: email, rol });
  let responde = (c) => ({ ok: true, data: c.session === 's-admin' ? [{ costo_total: 1234567 }] : [{}] });
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, sessionStorage: guardado, JotaMock: { handle: (c) => { pedidos.push(c.action); return Promise.resolve(responde(c)); } },
    Pantallas: { ui: {} }, JOTA_CONFIG: {}, document: { addEventListener() {}, querySelector: () => null }
  });
  ctx.window = ctx;
  for (const f of ['util.js', 'api.js', path.join('modulos', 'ui.js')]) vm.runInContext(fs.readFileSync(path.join(fuera, f), 'utf8'), ctx, { filename: f });
  const { API, UI } = ctx, borrador = '{"cab":{"costo":"1234567"}}', suyo = '{"cab":{"costo":""}}', lote = () => guardado.getItem('jota_lote');
  const dejar = async () => { API.guardarSesion(persona('admin@ejemplo.com', 'admin')); assert.equal((await UI.equipos())[0].costo_total, 1234567); guardado.setItem('jota_lote', borrador); guardado.setItem('jota_demo_estado', 'x'); };
  const alAsistente = async () => { API.guardarSesion(persona('asistente@ejemplo.com', 'asistente')); assert.doesNotMatch(JSON.stringify([await UI.equipos(), Object.assign({}, guardado)]), /1234567/); };

  await dejar();
  API.guardarSesion(persona('admin@ejemplo.com', 'admin')); // al recargar la página entra la misma persona
  await UI.equipos();
  assert.deepEqual([pedidos.length, lote()], [1, borrador], 'con la misma persona no se pierde nada');
  API.cerrarSesion();
  assert.deepEqual([API.sesion(), Object.keys(guardado)], [null, ['jota_demo_estado']], 'al salir no queda nada suyo');
  await alAsistente();

  await dejar();
  responde = () => ({ ok: false, code: 'AUTH', error: 'Su sesión venció.' });
  await assert.rejects(API.llamar('getTasa'));
  responde = (c) => ({ ok: true, data: c.session === 's-admin' ? [{ costo_total: 1234567 }] : [{}] });
  assert.deepEqual([API.sesion(), lote()], [null, borrador], 'si solo venció la sesión, el borrador espera a la misma persona');
  await alAsistente();

  // lo que el asistente dejó sin guardar sí lo espera: es su trabajo
  guardado.setItem('jota_lote', suyo);
  API.cerrarSesion();
  assert.deepEqual([API.sesion(), lote()], [null, suyo]);

  // un borrador que no se sabe de quién es (quedó de una versión anterior de la app) tampoco lo hereda quien entra
  guardado.removeItem('jota_quien');
  guardado.setItem('jota_lote', borrador);
  await alAsistente();

  // una consulta del administrador que se demoró y responde "venció" cuando el asistente ya entró: no lo saca
  await dejar();
  let soltar, ingresos = 0;
  API.alPerderSesion(() => { ingresos++; });
  responde = () => new Promise((ok) => { soltar = () => ok({ ok: false, code: 'AUTH', error: 'Su sesión venció.' }); });
  const tardia = API.llamar('getResumen');
  responde = () => ({ ok: true, data: [{}] });
  await alAsistente();
  soltar();
  await assert.rejects(tardia);
  assert.deepEqual([API.sesion().rol, ingresos], ['asistente', 0]);

  // lo que pidió el administrador y llega cuando ya entró el asistente tampoco le llega, sea una ficha o una pregunta: se abriría en su pantalla con el costo
  const tarde = { ok: { ok: true, data: { costo_total: 1234567 } }, pregunta: { ok: false, code: 'CONFIRMAR', campo: 'confirmar_minimo', error: 'Queda por debajo del costo $1.234.567. ¿Continuar?' } };
  for (const [como, accion, comoSale] of [['ok', 'buscarImei', API.cerrarSesion], ['ok', 'crearVenta', () => {}], ['pregunta', 'crearVenta', API.cerrarSesion], ['pregunta', 'crearVenta', () => {}]]) {
    responde = (c) => ({ ok: true, data: c.session === 's-admin' ? [{ costo_total: 1234567 }] : [{}] });
    await dejar();
    responde = () => new Promise((ok) => { soltar = () => ok(tarde[como]); });
    const suya = API.llamar(accion, {});
    responde = () => ({ ok: true, data: [{}] });
    comoSale();
    await alAsistente();
    soltar();
    await assert.rejects(suya, (e) => e.code === 'AUTH' && !e.campo && !/1.?234.?567/.test(e.message + JSON.stringify(e)), accion + ' ' + como);
    assert.equal(API.sesion().rol, 'asistente', 'y él sigue adentro');
  }
  // a quien vuelve a entrar sí le llega lo suyo, aunque la sesión sea otra: así se borra el borrador de lo que alcanzó a guardar. Y lo del asistente no tiene nada que esconder
  responde = () => new Promise((ok) => { soltar = () => ok({ ok: true, data: { numero: '0001' } }); });
  for (const [uno, otro] of [['asistente', 'asistente'], ['admin', 'admin'], ['asistente', 'admin']]) {
    API.guardarSesion(persona(uno + '@ejemplo.com', uno));
    const suya = API.llamar('crearVenta', {});
    API.guardarSesion(Object.assign(persona(otro + '@ejemplo.com', otro), { session: 's-nueva' }));
    soltar();
    assert.equal((await suya).numero, '0001', uno + ' y después ' + otro);
  }
});

test('lo que queda dos veces si se repite está en la lista SUMAN de la app', () => {
  // De esos, si se pierde la respuesta y en medio se guarda otra cosa, la app tiene que recordar que ya lo mandó (google.test.js). Fijar la misma tasa otra vez no cambia nada.
  const SUMAN = new RegExp(/SUMAN = \/(.*)\/;/.exec(fs.readFileSync(path.join(__dirname, '..', '..', 'api.js'), 'utf8'))[1]), filas = (env) => env.libro.hojas.map((h) => h.datos.length), suman = [], faltan = [];
  for (const a of ESCRIBE.concat(SOLO_ADMIN).filter((x) => !/^(get|listar|exportar|datos|fijarTasa)/.test(x))) {
    for (let i = 0; i < (ESCRIBE.includes(a) ? casos(limpio())[a].length : 1); i++) {
      const m = limpio(), { env } = m, d = ESCRIBE.includes(a) ? casos(m)[a][i] : guardaElAdmin(m)[a](), nombres = env.libro.hojas.map((h) => h.nombre);
      assert.equal(env.api(a, d, env.admin, 'una').ok, true, a);
      const antes = filas(env);
      if (!env.api(a, d, env.admin, 'otra').ok || !filas(env).some((n, k) => n > antes[k] && !/^(bitacora|notificaciones)$/.test(nombres[k]))) continue;
      (d.id || !SUMAN.test(a) ? faltan : suman).push(a);
    }
  }
  assert.deepEqual(faltan, []);
  assert.ok(suman.length > 10, suman.join());
});
