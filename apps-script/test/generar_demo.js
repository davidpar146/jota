'use strict';
/**
 * Genera demo-data.json (datos FICTICIOS del modo demostración) usando las acciones reales del servidor,
 * para que todo cuadre: inventario, pedidos, ventas, abonos, consignación, caja, gastos y préstamo.
 *   node apps-script/test/generar_demo.js
 * Cada módulo agrega sus datos en PASOS (función que recibe env). Nada de nombres ni datos reales.
 */
const fs = require('node:fs');
const path = require('node:path');
const { crearEntorno } = require('./harness');

const HOY = '2026-12-20';
let semilla = 20261220;
function azar(n) { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; }
function dia(menos) { return new Date(Date.UTC(2026, 11, 20) - menos * 86400000).toISOString().slice(0, 10); }
/** IMEI ficticio de 15 dígitos con verificador correcto. */
let serieImei = 0;
function imei() {
  const b = '35' + String(100000 + azar(899999)) + String(1000000 + ((++serieImei * 7919) % 8999999)).slice(0, 6);
  let s = 0;
  for (let i = 0; i < 14; i++) { let x = +b[13 - i]; if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } s += x; }
  return b + ((10 - (s % 10)) % 10);
}

const PRODUCTOS = [
  ['iPhone', 'IPHONE 17 PRO MAX', '256GB', 'NARANJA', 1280], ['iPhone', 'IPHONE 17 PRO MAX', '256GB', 'AZUL', 1280], ['iPhone', 'IPHONE 17 PRO', '256GB', 'SILVER', 1120],
  ['iPhone', 'IPHONE 17', '256GB', 'NEGRO', 860], ['iPhone', 'IPHONE 16 PRO MAX USADO', '256GB', 'NATURAL', 900], ['iPhone', 'IPHONE 15 USADO', '128GB', 'ROSADO', 470],
  ['iPad', 'IPAD AIR M3', '128GB', 'GRIS', 560], ['Watch', 'APPLE WATCH SERIES 11 46MM', '', 'NEGRO', 390], ['Mac', 'MACBOOK AIR M4 13', '256GB', 'MEDIANOCHE', 930]
];

function base(env) {
  env.sembrar('bodegas', [
    { id: 'BO-000001', nombre: 'BODEGA NORTE', tipo: 'propia', activa: true }, { id: 'BO-000002', nombre: 'BODEGA CENTRO', tipo: 'propia', activa: true },
    { id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE BETA', tipo: 'consignacion', tercero_id: 'TE-000003', activa: true },
    { id: 'BO-000004', nombre: 'CONSIGNACIÓN - CLIENTE GAMA', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }
  ]);
  const t = (n, nombre, tipo, nivel, ciudad, extra) => Object.assign({ id: 'TE-00000' + n, nombre, tipo, nivel_precio: nivel, ciudad, activo: true }, extra);
  env.sembrar('terceros', [
    t(1, 'CLIENTE SOCIO DEMO', 'cliente,socio', 'SOCIO', 'Bogotá', { plazo_dias: 30, telefono_whatsapp: '573000000001', documento: '900000001-1', margen_tipo: 'pct', margen_valor: 2 }),
    t(2, 'CLIENTE ALFA', 'cliente', 'A', 'Bogotá', { plazo_dias: 15, telefono_whatsapp: '573000000002', documento: '900000002-2', direccion: 'Calle 1 # 2-03 local 4', margen_tipo: 'cop', margen_valor: 180000 }),
    t(3, 'CLIENTE BETA', 'cliente', 'B', 'Cali', { plazo_dias: 15, telefono_whatsapp: '573000000003' }),
    t(4, 'CLIENTE GAMA', 'cliente', 'C', 'Medellín', { plazo_dias: 15 }),
    t(5, 'CLIENTE DELTA', 'cliente', 'B', 'Bogotá', { plazo_dias: 8, telefono_whatsapp: '573000000005', margen_tipo: 'pct', margen_valor: 6 }),
    t(6, 'PROVEEDOR USA DEMO', 'proveedor', '', 'Miami'), t(7, 'SERVICIO TÉCNICO DEMO', 'proveedor', '', 'Bogotá'), t(8, 'TRANSPORTADORA DEMO', 'proveedor', '', 'Miami'),
    t(9, 'PRESTAMISTA DEMO', 'prestamista', '', 'Bogotá')
  ]);
  env.sembrar('productos', PRODUCTOS.map((p, i) => ({ id: 'PR-00000' + (i + 1), categoria: p[0], modelo: p[1], capacidad: p[2], color: p[3], sku_texto: p.slice(1, 4).filter(Boolean).join(' '), activo: true })));
  // inventario que ya estaba antes de empezar a usar la app
  const eqs = [];
  for (let i = 0; i < 40; i++) {
    const p = i % PRODUCTOS.length, usado = /USADO/.test(PRODUCTOS[p][1]), d = 2 + azar(50), usd = PRODUCTOS[p][4], costo = Math.round(usd * (3480 + azar(120)) / 1000) * 1000;
    const sinCosto = i === 17 || i === 31, flete = 85000;
    eqs.push({
      id: 'EQ-' + String(i + 1).padStart(6, '0'), imei: imei(), producto_id: 'PR-00000' + (p + 1), procedencia: usado ? 'usado' : 'nuevo', bateria_pct: usado ? 84 + azar(12) : 100,
      proveedor_id: 'TE-000006', fecha_ingreso: dia(d), bodega_id: i % 3 === 2 ? 'BO-000002' : 'BO-000001', estado: i === 22 || i === 35 ? 'reparacion' : 'disponible',
      costo_usdt: sinCosto ? '' : usd, costo_cop: sinCosto ? '' : costo, flete_asignado: sinCosto ? '' : flete, costo_total: sinCosto ? '' : costo + flete, costo_estimado: false
    });
  }
  env.sembrar('equipos', eqs);
  env.sembrar('movimientos_inventario', eqs.map((e, i) => ({ id: 'MI-' + String(i + 1).padStart(6, '0'), fecha: e.fecha_ingreso + ' 10:00', equipo_id: e.id, tipo: 'ingreso', bodega_destino: e.bodega_id, usuario: 'admin@ejemplo.com' })));
  // cartera que venía de antes (sin líneas ni costo, como en una carga inicial)
  env.sembrar('ventas', [
    { id: 'VE-000001', fecha: dia(49), cliente_id: 'TE-000002', tipo: 'credito', total_cop: 30000000, saldo: 18000000, estado: 'abierta', numero: '501', usuario: 'migracion' },
    { id: 'VE-000002', fecha: dia(12), cliente_id: 'TE-000002', tipo: 'credito', total_cop: 15000000, saldo: 15000000, estado: 'abierta', numero: '502', usuario: 'migracion' },
    { id: 'VE-000003', fecha: dia(20), cliente_id: 'TE-000005', tipo: 'credito', total_cop: 9800000, saldo: 7800000, estado: 'abierta', numero: '503', usuario: 'migracion' },
    { id: 'VE-000004', fecha: '', cliente_id: 'TE-000005', tipo: 'credito', total_cop: 4300000, saldo: 4300000, estado: 'abierta', numero: '504', usuario: 'migracion', observacion: 'fecha por confirmar en el cuaderno' }
  ]);
  env.sembrar('abonos', [
    { id: 'AB-000001', fecha: dia(40), tercero_id: 'TE-000002', moneda: 'COP', monto_moneda: 12000000, monto_cop: 12000000, usuario: 'migracion', nota: 'abono migrado' },
    { id: 'AB-000002', fecha: dia(15), tercero_id: 'TE-000005', moneda: 'COP', monto_moneda: 2000000, monto_cop: 2000000, usuario: 'migracion', nota: 'abono migrado' }
  ]);
  env.sembrar('aplicacion_abonos', [{ id: 'AP-000001', abono_id: 'AB-000001', venta_id: 'VE-000001', monto_cop: 12000000 }, { id: 'AP-000002', abono_id: 'AB-000002', venta_id: 'VE-000003', monto_cop: 2000000 }]);
  // consignación que venía de antes
  const con = [[5, 3, 0, 5220000, 0], [6, 3, 1, 4550000, 1000000], [9, 4, 5, 5245000, 0]];
  con.forEach(([n, ter, dias, precio, abonado], i) => {
    const id = 'EQ-' + String(n).padStart(6, '0'), h = env.hoja('equipos'), enc = h.datos[0], f = h.datos.find((r) => r[0] === id);
    f[enc.indexOf('estado')] = 'consignado'; f[enc.indexOf('bodega_id')] = 'BO-00000' + ter;
    env.sembrar('consignaciones', [{ id: 'CO-00000' + (i + 1), fecha_entrega: dia(dias), tercero_id: 'TE-00000' + ter, equipo_id: id, precio_pactado: precio, estado: 'en_consignacion', abonado_migrado: abonado }]);
  });
  ['EQ', 'BO', 'TE', 'VE', 'AB', 'AP', 'MI', 'CO', 'PR'].forEach((p) => {
    const t2 = env.ctx.PREFIJOS[p];
    env.fijarParametro('contador_' + p, env.filas(t2).length);
  });
  env.fijarParametro('fecha_saldos_iniciales', dia(30));
  env.fijarParametro('consecutivo_venta', 0);
  env.fijarParametro('empresa_nombre', 'JOTA DEMO');
  env.fijarParametro('empresa_documento', '900.000.000-0');
  env.fijarParametro('empresa_direccion', 'Carrera 0 # 0-00, local 1');
  env.fijarParametro('empresa_ciudad', 'Bogotá');
  env.fijarParametro('empresa_telefono', '300 000 0000');
  env.fijarParametro('remision_condiciones', 'Equipo revisado y recibido a satisfacción. Garantía de 30 días por fallas de fábrica; no cubre golpes ni humedad.');
  env.fijarParametro('tasa_auto', 3650);
  env.fijarParametro('tasa_auto_fecha', HOY + ' 09:50');
  const c = env.hoja('cuentas'), enc = c.datos[0];
  c.datos.slice(1).forEach((f) => {
    f[enc.indexOf('fecha_saldo')] = dia(30);
    f[enc.indexOf('saldo_inicial')] = { banco: 18500000, efectivo: 4200000, wallet: 1500 }[f[enc.indexOf('tipo')]] || 0;
    if (f[enc.indexOf('tipo')] === 'wallet') f[enc.indexOf('tasa_inicial')] = 3540;
  });
}

/**
 * Datos de cada módulo: archivos test/demo/NN_modulo.js que exportan (env) => {…} y usan env.ok('accion', datos, sesion).
 * Se corren en orden de nombre. env.dia(n) = hace n días; env.eq(n) = id del equipo n; env.cuenta('banco'|'efectivo'|'wallet') = medio de pago;
 * env.imei() = IMEI nuevo; env.asis = sesión del asistente.
 */
const DIR_PASOS = path.join(__dirname, 'demo');
const PASOS = fs.readdirSync(DIR_PASOS).filter((f) => f.endsWith('.js')).sort().map((f) => require(path.join(DIR_PASOS, f)));

function generar() {
  semilla = 20261220; serieImei = 0; // siempre los mismos datos, aunque se generen varias veces en la misma corrida
  const env = crearEntorno();
  env.reloj(HOY + 'T09:00:00-05:00');
  env.ctx.setup();
  env.usuarios();
  base(env);
  env.ctx.reiniciarCache_();
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
  const exp = String(Math.floor(Date.parse(HOY + 'T20:00:00-05:00') / 1000));
  env.token('ta', 'admin@ejemplo.com', { exp }); env.token('ts', 'asistente@ejemplo.com', { exp });
  env.admin = env.ok('login', { idToken: 'ta' }, ''); env.admin = env.admin.session;
  env.asis = env.ok('login', { idToken: 'ts' }, '').session;
  env.dia = dia; env.imei = imei;
  env.eq = (n) => 'EQ-' + String(n).padStart(6, '0');
  env.cuenta = (tipo) => env.filas('cuentas').find((c) => c.tipo === tipo).id;
  PASOS.forEach((p) => p(env));
  env.fijarParametro('oauth_client_id', '');
  return env;
}

/** El texto de demo-data.json. */
function exportar() {
  const env = generar(), hojas = {};
  env.libro.getSheets().forEach((h) => { hojas[h.nombre] = h.datos.map((f) => Array.from({ length: h.datos[0].length }, (_, j) => { const v = f[j]; return v === undefined || v === null ? '' : v instanceof Date || Object.prototype.toString.call(v) === '[object Date]' ? env.ctx.celdaATexto_(v) : v; })); });
  return '{\n"_nota":"Datos de ejemplo ficticios (no son datos del negocio).",\n"generado":"' + HOY + '",\n"hojas":{\n' + Object.keys(hojas).map((n) => JSON.stringify(n) + ':[\n' + hojas[n].map((f) => JSON.stringify(f)).join(',\n') + '\n]').join(',\n') + '\n}\n}\n';
}

if (require.main === module) {
  const txt = exportar();
  fs.writeFileSync(path.join(__dirname, '..', '..', 'demo-data.json'), txt);
  console.log('demo-data.json listo (' + Math.round(txt.length / 1024) + ' KB)');
}

module.exports = { generar, exportar, dia };
