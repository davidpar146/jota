'use strict';
/**
 * Consignación de la demostración (datos ficticios). Usa los equipos 19 a 22 y las consignaciones que ya venían (equipos 5, 6 y 9).
 * Queda: CLIENTE ALFA con dos equipos de hoy, CLIENTE BETA con uno de hoy y uno de ayer (ya abonó), CLIENTE DELTA con uno de hace 3 días que entregó el asistente,
 * uno que CLIENTE GAMA vendió y otro que devolvió.
 */
module.exports = (env) => {
  const ALFA = 'TE-000002', GAMA = 'TE-000004', DELTA = 'TE-000005';
  /** Entrega al precio sugerido para ese cliente (y nunca por debajo del mínimo protegido, sea cual sea la configuración de precios). */
  const entregar = (cliente, equipos, extra, sesion) => env.ok('entregarConsignacion', Object.assign({
    cliente_id: cliente,
    equipos: env.ok('cotizar', { cliente_id: cliente, equipos: equipos.map(env.eq) }).equipos.map((q) => ({ equipo_id: q.id, precio_pactado: Math.max(q.sugerido, Math.ceil(q.minimo / 10000) * 10000) }))
  }, extra), sesion);

  // vendida: salió hace 11 días y la pagó de contado hace 7, parte en efectivo y parte por el banco
  const v = entregar(GAMA, [22], { fecha: env.dia(11) });
  env.ok('venderConsignacion', {
    ids: v.consignaciones.map((c) => c.id), fecha: env.dia(7), tipo: 'contado',
    pagos: [{ medio_id: env.cuenta('efectivo'), monto: 1000000 }, { medio_id: env.cuenta('banco'), monto: v.total_cop - 1000000 }]
  });
  // hace 3 días, por el asistente, con la remisión ya enviada
  const d = entregar(DELTA, [21], { fecha: env.dia(3), nota: 'Lo recogió el mensajero del cliente' }, env.asis);
  env.ok('marcarSoporte', { tipo: 'consignacion', id: d.lote, enviado: true }, env.asis);
  // devuelta: la que tenía CLIENTE GAMA desde antes
  const g = env.ok('getConsignaciones', {}).find((c) => c.equipo_id === env.eq(9));
  env.ok('devolverConsignacion', { ids: [g.id], bodega_id: 'BO-000001', fecha: env.dia(1), nota: 'No lo vendió' }, env.asis);
  // hoy, dos equipos
  entregar(ALFA, [19, 20], { fecha: env.dia(0) });
};
