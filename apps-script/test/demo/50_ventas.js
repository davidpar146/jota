'use strict';
/**
 * Facturas de ejemplo de los últimos 28 días (equipos 1 a 4, 7, 8 y 10 a 16).
 * Los equipos 2 y 11 vuelven al inventario con la factura anulada: con ellos se prueba la pantalla de Nueva venta.
 */
const SOCIO = 'TE-000001', ALFA = 'TE-000002', BETA = 'TE-000003', GAMA = 'TE-000004', DELTA = 'TE-000005';

module.exports = (env) => {
  const banco = env.cuenta('banco'), efectivo = env.cuenta('efectivo'), wallet = env.cuenta('wallet');

  /** Vende al precio que sugiere el servidor para ese cliente. pagos(total) → [{medio_id, monto, tasa?}] */
  function vender(dias, cliente, equipos, o, sesion) {
    const margen = o.margen ? { margen_tipo: o.margen[0], margen_valor: o.margen[1] } : {};
    const lineas = env.ok('cotizar', Object.assign({ cliente_id: cliente, equipos: equipos.map(env.eq) }, margen)).equipos.map((e) => ({ equipo_id: e.id, precio_cop: e.sugerido }));
    const total = lineas.reduce((s, l) => s + l.precio_cop, 0);
    const v = env.ok('crearVenta', Object.assign({
      cliente_id: cliente, fecha: env.dia(dias), tipo: o.tipo, lineas, observacion: o.observacion || '', pagos: o.pagos ? o.pagos(total) : []
    }, margen), sesion);
    if (o.soporte) env.ok('marcarSoporte', { tipo: 'venta', id: v.id, enviado: true });
    return v;
  }
  const usdt = (pesos, tasa) => ({ medio_id: wallet, monto: Math.round(pesos / tasa * 100) / 100, tasa });

  vender(27, SOCIO, [1], { tipo: 'contado', soporte: true, pagos: (t) => [{ medio_id: banco, monto: t }] });
  vender(23, ALFA, [3, 13], { tipo: 'credito', soporte: true, observacion: 'Recibe en el local 4', pagos: () => [{ medio_id: efectivo, monto: 3000000 }] });
  vender(19, BETA, [7], { tipo: 'contado', soporte: true, pagos: (t) => [usdt(t, 3620)] });
  const caida = vender(17, GAMA, [2, 11], { tipo: 'credito' });
  env.ok('anularVenta', { id: caida.id, motivo: 'El cliente desistió antes de recoger los equipos' });
  vender(13, DELTA, [4, 14], { tipo: 'credito', observacion: 'Se entregó con cargador' });
  vender(7, GAMA, [8], { tipo: 'contado', pagos: (t) => [{ medio_id: efectivo, monto: t }] }, env.asis);
  vender(5, BETA, [15], { tipo: 'credito', margen: ['cop', 120000] });
  vender(3, ALFA, [10, 12], { tipo: 'credito', soporte: true, pagos: () => [{ medio_id: banco, monto: 4000000 }] });
  vender(1, DELTA, [16], { tipo: 'contado', pagos: (t) => [{ medio_id: efectivo, monto: 1000000 }, usdt(t - 1000000, 3650)] });
};
