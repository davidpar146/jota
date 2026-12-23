'use strict';
/**
 * Clientes de la demostración: tres más, con y sin WhatsApp, y un cambio de margen.
 * CLIENTE OMEGA está escrito de dos formas a propósito: sirve para probar "Unir con un repetido".
 */
module.exports = (env) => {
  const el = (dias, hora) => env.reloj(env.dia(dias) + 'T' + hora + ':00-05:00');

  el(26, '10:20');
  const epsilon = env.ok('guardarTercero', { nombre: 'Cliente Epsilon', tipo: 'cliente', telefono_whatsapp: '300 000 0010', documento: '900000010-1', ciudad: 'Pereira', direccion: 'Carrera 5 # 10-20' }, env.asis);
  el(25, '08:40');
  env.ok('guardarTercero', { id: epsilon.id, margen_tipo: 'pct', margen_valor: 4, plazo_dias: 20 });
  el(18, '15:10');
  env.ok('guardarTercero', { nombre: 'Cliente Omega', tipo: 'cliente', ciudad: 'Bogotá' }, env.asis);
  el(11, '09:30');
  env.ok('guardarTercero', { id: epsilon.id, margen_tipo: 'cop', margen_valor: 150000 }); // pasó de 4 % a pesos por equipo
  el(6, '11:45');
  env.ok('guardarTercero', { nombre: 'Cliente Omega Celulares', tipo: 'cliente', documento: '900000011-2', nota: 'Pide factura a nombre del local' }, env.asis);

  env.reloj(env.dia(0) + 'T09:00:00-05:00');
};
