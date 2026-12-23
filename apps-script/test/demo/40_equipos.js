'use strict';
/**
 * Demostración · servicio técnico, bajas, costos y productos (equipos 18, 23, 36, 37 y 38).
 * El 32 queda sin costo y el 36 en servicio técnico desde la carga inicial, para tener de los dos casos.
 */
module.exports = (env) => {
  const SERVICIO = 'TE-000007';
  // Los movimientos quedan con la hora del servidor: se atrasa el reloj para repartirlos en el mes y se devuelve al terminar.
  const el = (dias, hora, hacer) => { env.reloj(env.dia(dias) + 'T' + hora + ':00-05:00'); hacer(); };

  // 37: se envió, volvió arreglado y el arreglo se pagó de una vez
  el(16, '10:20', () => env.ok('cambiarEstadoEquipos', { ids: [env.eq(37)], estado: 'reparacion', motivo: 'Cambio de pantalla', proveedor_id: SERVICIO }));
  el(12, '16:45', () => {
    const arreglo = env.ok('getEquipo', { id: env.eq(37) }).reparaciones[0].id;
    env.ok('guardarReparacion', { id: arreglo, fecha: env.dia(12), valor_cop: 650000, cuenta_id: env.cuenta('banco'), fecha_pago: env.dia(12), estado: 'disponible', bodega_id: 'BO-000001' });
  });
  // 23: lo registró el asistente; le falta el valor y sigue en servicio
  el(8, '11:10', () => env.ok('guardarReparacion', { equipo_id: env.eq(23), descripcion: 'Cambio de batería', proveedor_id: SERVICIO }, env.asis));
  // 18: no tenía costo; el arreglo queda por pagar
  el(5, '09:30', () => {
    env.ok('guardarCosto', { ids: [env.eq(18)], costo_usdt: 930, tasa: 3560 });
    env.ok('guardarReparacion', { equipo_id: env.eq(18), descripcion: 'Cambio de teclado', proveedor_id: SERVICIO, valor_cop: 480000, por_pagar: true });
  });
  // 38: baja; su costo queda como pérdida sin salida de caja
  el(3, '15:00', () => env.ok('cambiarEstadoEquipos', { ids: [env.eq(38)], estado: 'baja', motivo: 'Robo en el transporte' }));
  // 36: su producto quedó mal escrito al recibirlo, para probar "Repetidos"
  el(2, '08:40', () => {
    const mal = env.ok('guardarProducto', { categoria: 'Mac', modelo: 'MACBOOK AIR M4 13', capacidad: '256GB', color: 'MEDINOCHE' });
    env.ok('editarEquipo', { id: env.eq(36), producto_id: mal.id });
  });
  el(0, '09:00', () => {});
};
