'use strict';
/**
 * Entorno listo para probar un módulo, con datos ficticios. Hoy = 2026-12-20 10:00, tasa de hoy = 3.700.
 *   const { base, ADMIN, ASISTENTE } = require('./base');
 *   const env = base();                 // 3 equipos disponibles con costo 1.000.000, 2.000.000 y 3.000.000 (EQ-000001…3)
 *   const env = base([500000, '']);     // 2 equipos; el segundo sin costo
 *   env.ok('accion', datos)             // como administrador; con env.asis como tercer parámetro, como asistente
 *   env.falla('accion', datos, sesion)  // código del error
 */
const { crearEntorno } = require('./harness');

const ADMIN = { email: 'admin@ejemplo.com', nombre: 'Administrador', rol: 'admin' };
const ASISTENTE = { email: 'asistente@ejemplo.com', nombre: 'Asistente', rol: 'asistente' };

function base(costos) {
  const env = crearEntorno();
  env.preparar();
  env.reloj('2026-12-20T10:00:00-05:00');
  env.fijarParametro('tasa_usdt_hoy', 3700);
  env.sembrar('bodegas', [
    { id: 'BO-000001', nombre: 'BODEGA UNO', tipo: 'propia', activa: true }, { id: 'BO-000002', nombre: 'BODEGA DOS', tipo: 'propia', activa: true }
  ]);
  env.sembrar('terceros', [
    { id: 'TE-000001', nombre: 'CLIENTE UNO', tipo: 'cliente', nivel_precio: 'B', plazo_dias: 15, telefono_whatsapp: '573000000001', activo: true },
    { id: 'TE-000002', nombre: 'PROVEEDOR UNO', tipo: 'proveedor', activo: true },
    { id: 'TE-000003', nombre: 'SOCIO UNO', tipo: 'cliente,socio', nivel_precio: 'SOCIO', activo: true },
    { id: 'TE-000004', nombre: 'CLIENTE DOS', tipo: 'cliente', nivel_precio: 'A', activo: true }
  ]);
  env.sembrar('productos', [{ id: 'PR-000001', categoria: 'iPhone', modelo: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', precio_base_B: 4000000 }]);
  env.sembrar('equipos', (costos || [1000000, 2000000, 3000000]).map((c, i) => ({
    id: 'EQ-00000' + (i + 1), imei: '35000000000000' + (i + 1), producto_id: 'PR-000001', procedencia: 'nuevo', fecha_ingreso: '2026-12-01',
    bodega_id: 'BO-000001', estado: 'disponible', costo_cop: c, costo_total: c
  })));
  env.fijarParametro('contador_EQ', (costos || [1, 2, 3]).length);
  env.fijarParametro('contador_TE', 4); env.fijarParametro('contador_BO', 2); env.fijarParametro('contador_PR', 1);
  /** id de un medio de pago por nombre: 'Bancolombia' (cobra 4x1000), 'Efectivo', 'Wallet USDT' */
  env.cuenta = (n) => env.filas('cuentas').find((c) => c.nombre === n).id;
  env.saldo = (n) => { env.ctx.reiniciarCache_(); return env.ctx.saldosCuentas_()[env.cuenta(n)].saldo; };
  /** Ejecuta funciones del núcleo dentro del bloqueo: env.lock((c) => c.registrarVenta_({...}, ADMIN)) */
  env.lock = (fn) => env.ctx.conLock_(() => fn(env.ctx));
  /** Factura directa por el núcleo: env.venta('TE-000001', [['EQ-000001', 1100000]], {tipo:'contado', pagos:[…]}) → {venta, lineas, abonos} */
  env.venta = (cliente, equipos, extra) => env.lock((c) => c.registrarVenta_(Object.assign({
    cliente: c.buscar_('terceros', 'id', cliente), tipo: 'credito',
    lineas: equipos.map(([id, precio]) => ({ equipo: c.buscar_('equipos', 'id', id), precio_cop: precio }))
  }, extra || {}), ADMIN));
  env.abono = (d) => env.lock((c) => c.registrarAbono_(d, ADMIN));
  return env;
}

module.exports = { base, ADMIN, ASISTENTE };
