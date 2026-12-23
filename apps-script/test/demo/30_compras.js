'use strict';
/**
 * Demostración de compras (todo ficticio): tres pedidos en USDT, sus fletes y una deuda suelta.
 *   P-0001  recibido y pagado en dos partes a tasas distintas; su flete ya se pagó.
 *   P-0002  llegó una parte (la recibió el asistente); falta saldo y falta pagar el flete.
 *   P-0003  recién hecho: dos referencias, sin pagar y sin recibir.
 */
module.exports = (env) => {
  const USA = 'TE-000006', TALLER = 'TE-000007', TRANSPORTADORA = 'TE-000008';
  const wallet = env.cuenta('wallet'), banco = env.cuenta('banco');
  const hoy = env.dia(0) + 'T09:00:00-05:00';
  /** Recibe n equipos de una línea del pedido, hace `dias` días (la fecha de ingreso es la del reloj). */
  const recibir = (linea, n, dias, bodega, sesion) => {
    env.reloj(env.dia(dias) + 'T15:20:00-05:00');
    env.ok('recibirLote', { pedido_linea_id: linea, procedencia: 'nuevo', bateria_pct: 100, bodega_id: bodega, unidades: Array.from({ length: n }, () => ({ imei: env.imei() })) }, sesion);
    env.reloj(hoy);
  };

  // Una tasa por día, para que al registrar un pago con fecha pasada la app proponga la de ese día.
  env.sembrar('tasas_dia', Array.from({ length: 28 }, (_, i) => 28 - i).map((d) => ({ fecha: env.dia(d) + ' 10:00', tasa_usdt_hoy: 3650 - Math.round(d * 4.5) + (d % 3) * 6, fuente: 'Tasa de ejemplo', usuario: 'automático' })));
  env.ctx.reiniciarCache_();

  // 2 × 860 = 1.720 USDT: 900 a 3.520 al pedir y 820 a 3.610 desde el banco cuando llegó. Flete de 60 USDT pagado a 3.630.
  const uno = env.ok('guardarPedido', {
    proveedor_id: USA, moneda: 'USDT', fecha: env.dia(26), tasa: 3520, nota: 'Garantía de 1 año con el fabricante', lineas: [{ producto_id: 'PR-000004', cantidad: 2, valor_unit: 860 }],
    pago: { cuenta_id: wallet, monto: 900, tasa: 3520 }
  });
  const fleteUno = env.ok('registrarFlete', { pedido_id: uno.id, fecha: env.dia(20), valor: 60, moneda: 'USDT', tasa: 3560, proveedor_id: TRANSPORTADORA, nota: 'Guía 0001' });
  recibir(uno.lineas[0].id, 2, 16, 'BO-000001');
  env.ok('pagarProveedor', { cxp_id: uno.cuentas[0].id, cuenta_id: banco, fecha: env.dia(15), monto: 820, tasa: 3610 });
  env.ok('pagarProveedor', { cxp_id: fleteUno.id, cuenta_id: wallet, fecha: env.dia(9), monto: 60, tasa: 3630 });

  // 3 × 560 = 1.680 USDT: pagó 400; llegaron 2 y falta 1. El flete (45 USDT) está por pagar.
  const dos = env.ok('guardarPedido', {
    proveedor_id: USA, moneda: 'USDT', fecha: env.dia(11), tasa: 3600, lineas: [{ producto_id: 'PR-000007', cantidad: 3, valor_unit: 560 }], pago: { cuenta_id: wallet, monto: 400, tasa: 3600 }
  });
  recibir(dos.lineas[0].id, 2, 4, 'BO-000002', env.asis);
  env.ok('registrarFlete', { pedido_id: dos.id, fecha: env.dia(4), valor: 45, moneda: 'USDT', tasa: 3630, proveedor_id: TRANSPORTADORA, nota: 'Guía 0002' });

  // 4 × 930 + 2 × 390 = 4.500 USDT, hecho ayer.
  env.ok('guardarPedido', { proveedor_id: USA, moneda: 'USDT', fecha: env.dia(1), tasa: 3645, lineas: [{ producto_id: 'PR-000009', cantidad: 4, valor_unit: 930 }, { producto_id: 'PR-000008', cantidad: 2, valor_unit: 390 }] });

  env.ok('guardarPorPagar', { concepto: 'Saldo anterior', proveedor_id: TALLER, moneda: 'COP', valor: 350000, fecha: env.dia(6), vence: env.dia(-9), nota: 'Tres pantallas, de antes de usar la app' });
};
