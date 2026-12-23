'use strict';
/**
 * Bancos: un aporte, dos compras de USDT a tasas distintas, un traslado a efectivo, un retiro, intereses y una conciliación.
 * Deja plata de sobra: de estas cuentas pagan compras, gastos, servicio técnico y préstamos.
 *   Bancolombia: 18.500.000 + 120.000.000 − 35.600.000 − 5.000.000 − 43.680.000 + 38.500 − 4x1000
 *   Wallet:      1.500 (a 3.540) + 10.000 (a 3.560) + 12.000 (a 3.640) = 23.500 USDT, a 3.599,57 en promedio
 */
module.exports = (env) => {
  const banco = env.cuenta('banco'), efectivo = env.cuenta('efectivo'), wallet = env.cuenta('wallet');
  env.ok('registrarMovimiento', { cuenta_id: banco, tipo: 'ingreso', fecha: env.dia(28), monto: 120000000, nota: 'Aporte del socio' });
  env.ok('registrarCompraUsdt', { tipo: 'compra', fecha: env.dia(25), cuenta_id: banco, wallet_id: wallet, usdt: 10000, tasa: 3560, tercero: 'VENDEDOR P2P UNO' });
  env.ok('trasladarDinero', { origen_id: banco, destino_id: efectivo, fecha: env.dia(20), monto: 5000000, nota: 'Para la caja del local', gmf: true });
  // El extracto de la quincena cuadró: quedan marcados todos los del banco hasta ese día
  const c = env.ok('getConciliacion', { cuenta_id: banco, fecha: env.dia(15) });
  env.ok('conciliar', { cuenta_id: banco, fecha: env.dia(15), saldo_banco: c.saldo_sistema, movimientos: c.pendientes.map((m) => m.id), nota: 'Extracto de la quincena' });
  env.ok('registrarMovimiento', { cuenta_id: efectivo, tipo: 'retiro', fecha: env.dia(14), monto: 1500000, nota: 'Retiro del socio' });
  env.ok('registrarCompraUsdt', { tipo: 'compra', fecha: env.dia(12), cuenta_id: banco, wallet_id: wallet, usdt: 12000, tasa: 3640, tercero: 'VENDEDOR P2P DOS' });
  env.ok('registrarMovimiento', { cuenta_id: banco, tipo: 'ingreso', fecha: env.dia(5), monto: 38500, nota: 'Intereses ganados' });
};
