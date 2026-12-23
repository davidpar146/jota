'use strict';
/**
 * Préstamo ficticio de $80.000.000 al 3 % mensual que empezó hace 4 meses, con un plan de 10 meses y tres pagos.
 * El plan se guarda con el reloj de hace 28 días para que la comparación tenga un mes cumplido, uno a medias y ocho por delante.
 */
module.exports = (env) => {
  const sumarMes = (periodo, n) => new Date(Date.UTC(+periodo.slice(0, 4), +periodo.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
  const hoy = env.dia(0), primero = env.dia(28).slice(0, 7);

  env.reloj(env.dia(28) + 'T09:00:00-05:00');
  const p = env.ok('guardarPrestamo', {
    nombre: 'PRÉSTAMO DE CAPITAL DEMO', acreedor_id: 'TE-000009', capital: 80000000, tasa_mensual: 0.03, fecha_inicio: env.dia(122),
    nota: 'Datos de ejemplo'
  });
  // $2.000.000, $4.000.000 y ocho meses de $9.250.000 = $80.000.000
  const abonos = [2000000, 4000000].concat(Array(8).fill(9250000));
  env.ok('guardarPlan', { prestamo_id: p.id, filas: abonos.map((a, i) => ({ periodo: sumarMes(primero, i), abono_capital: a })) });
  env.reloj(hoy + 'T09:00:00-05:00');

  const pago = (dias, cuenta, interes, capital, nota) =>
    env.ok('registrarPagoPrestamo', { prestamo_id: p.id, fecha: env.dia(dias), cuenta_id: env.cuenta(cuenta), interes, capital, nota });
  pago(27, 'banco', 4800000, 2000000, 'Dos meses de interés');
  pago(12, 'banco', 2400000, 1000000, '');
  pago(4, 'efectivo', 0, 1500000, 'Abono extra');
};
