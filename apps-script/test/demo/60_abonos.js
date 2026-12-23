'use strict';
/**
 * Abonos de los clientes con facturas de antes de la app: CLIENTE ALFA (501 y 502) y CLIENTE DELTA (503 y 504, esta sin fecha).
 * En banco, efectivo y USDT, uno del asistente, uno que termina una factura y pasa a la siguiente, uno anulado y dos con el recibo ya enviado.
 * La 501 queda debiendo un poco para que la demostración tenga un cliente en rojo.
 */
module.exports = (env) => {
  const ALFA = 'TE-000002', DELTA = 'TE-000005';
  const banco = env.cuenta('banco'), efectivo = env.cuenta('efectivo'), wallet = env.cuenta('wallet');
  const a1 = env.ok('registrarAbono', { cliente_id: ALFA, fecha: env.dia(26), medio_id: banco, monto: 8000000, nota: 'transferencia' });
  const a2 = env.ok('registrarAbono', { cliente_id: ALFA, fecha: env.dia(18), medio_id: wallet, monto: 1500, tasa: 3620 }); // 5.430.000
  env.ok('registrarAbono', { cliente_id: DELTA, fecha: env.dia(14), medio_id: efectivo, monto: 3000000, nota: 'lo recibió el asistente en la bodega' }, env.asis);
  env.ok('registrarAbono', { cliente_id: ALFA, fecha: env.dia(9), medio_id: banco, monto: 2500000 }); // a la 501 le quedan 2.070.000
  env.ok('registrarAbono', { cliente_id: DELTA, fecha: env.dia(5), medio_id: banco, monto: 5500000, nota: 'dos consignaciones' }); // termina la 503 y sigue con la 504
  const mal = env.ok('registrarAbono', { cliente_id: DELTA, fecha: env.dia(3), medio_id: efectivo, monto: 1000000 });
  env.ok('anularAbono', { id: mal.id, motivo: 'Era de otro cliente' });
  [a1, a2].forEach((a) => env.ok('marcarSoporte', { tipo: 'abono', id: a.id, enviado: true }));
};
