'use strict';
/**
 * Cobros y cupos de la demostración (datos ficticios), con los abonos que ya quedaron:
 *   CLIENTE ALFA   prometió 5.000.000 para hace 3 días y no pagó; ayer no contestó. Cupo de 30.000.000: le queda poco.
 *   CLIENTE DELTA  cumplió una promesa hace 5 días y prometió otra para hoy. Cupo de 15.000.000.
 *   CLIENTE BETA   sin nada anotado y sin cupo.
 */
module.exports = (env) => {
  const ALFA = 'TE-000002', DELTA = 'TE-000005';
  const cobrar = (dias, hora, cliente, d, sesion) => { env.reloj(`${env.dia(dias)}T${hora}:00-05:00`); env.ok('anotarCobro', Object.assign({ cliente_id: cliente }, d), sesion); };
  cobrar(8, '10:20', DELTA, { como: 'persona', nota: 'Pasó por la bodega y pidió unos días', promesa_fecha: env.dia(5), promesa_cop: 5000000 });
  cobrar(6, '15:10', ALFA, { como: 'llamada', nota: 'Está esperando que le paguen a él', promesa_fecha: env.dia(3), promesa_cop: 5000000 }, env.asis);
  cobrar(4, '09:30', ALFA, { como: 'whatsapp', solo: true }, env.asis);
  cobrar(2, '11:45', DELTA, { como: 'whatsapp', nota: 'Consigna cuando abra el banco', promesa_fecha: env.dia(0), promesa_cop: 2000000 }, env.asis);
  cobrar(1, '16:00', ALFA, { como: 'llamada', nota: 'No contestó' });
  env.reloj(env.dia(0) + 'T09:00:00-05:00');
  env.ok('guardarTercero', { id: ALFA, cupo_cop: 30000000 });
  env.ok('guardarTercero', { id: DELTA, cupo_cop: 15000000 });
};
