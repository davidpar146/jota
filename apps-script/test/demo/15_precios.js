'use strict';
/** Precios: márgenes de clientes en % y en pesos, un precio de lista fijo y la ganancia mínima en 3 %. Los cambios quedan repartidos en los últimos 28 días. */
module.exports = (env) => {
  const el = (dias, hora) => env.reloj(env.dia(dias) + 'T' + hora + ':00-05:00');

  el(27, '09:20');
  // El margen de este cliente sube a 3,5 %: con 2 % su precio sugerido quedaría por debajo de la ganancia mínima.
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000001', margen_tipo: 'pct', margen_valor: 3.5 }], nota: 'Nuevo acuerdo' });
  env.ok('guardarMargenes', { proteccion: { tipo: 'pct', valor: 3 }, nota: 'Para no quedar por debajo aunque suba el dólar' });

  // Una promoción que empieza y termina: el margen vuelve a quedar como estaba, pero el historial lo cuenta.
  el(21, '11:05');
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000002', margen_tipo: 'cop', margen_valor: 150000 }], nota: 'Promoción de dos semanas' });
  el(7, '16:40');
  env.ok('guardarMargenes', { clientes: [{ id: 'TE-000002', margen_tipo: 'cop', margen_valor: 180000 }], nota: 'Terminó la promoción' });

  // iPad Air M3: el calculado es 2.240.000 y el mínimo 2.192.870
  el(3, '10:15');
  env.ok('guardarPrecioLista', { producto_id: 'PR-000007', precio_lista: 2250000 });

  env.reloj(env.dia(0) + 'T09:00:00-05:00'); // los demás módulos siguen desde hoy
};
