'use strict';
/** Gastos de ejemplo de los últimos 28 días (ficticios): de varias categorías y cuentas, uno en USDT, uno personal, uno sin cuenta, dos por revisar y uno que falta pagar. */
module.exports = (env) => {
  const parqueadero = env.ok('guardarCategoria', { nombre: 'Parqueadero', clase: 'operativo' }).id;
  const ids = {};
  env.ok('listarCategorias', {}).categorias.forEach((c) => { ids[c.nombre] = c.id; });
  const banco = env.cuenta('banco'), efectivo = env.cuenta('efectivo'), wallet = env.cuenta('wallet');
  [
    [27, 'Arriendo del local', 'Arriendo y administración', 2800000, banco],
    [26, 'Internet y servicios públicos', 'Servicios y aseo', 389000, banco],
    [24, 'Nómina, primera quincena', 'Nómina y honorarios', 1450000, banco],
    [21, 'Domicilios de la semana', 'Transporte y domicilios', 96000, efectivo],
    [18, 'Cajas, bolsas y cinta', 'Empaques e insumos', 142000, efectivo],
    [15, 'Pauta en redes', 'Publicidad y ventas', 60, wallet, 3620],
    [13, 'Mercado de la casa', 'Gasto personal o familiar', 380000, efectivo],
    [10, 'Nómina, segunda quincena', 'Nómina y honorarios', 1450000, banco],
    [8, 'Parqueadero del mes', 'Parqueadero', 180000, efectivo],
    [6, 'Vitrina para el local', 'Equipos y mobiliario', 1150000, banco],
    [5, 'Compra sin recibo', 'Sin soporte (revisar)', 230000, ''],
    [4, 'Honorarios del contador', 'Nómina y honorarios', 400000, banco],
    [2, 'Domicilio a cliente', 'Transporte y domicilios', 28000, efectivo],
    [1, 'Pago varios', 'Sin soporte (revisar)', 75000, efectivo]
  ].forEach(([hace, descripcion, categoria, monto, cuenta, tasa]) => {
    env.ok('guardarGasto', { fecha: env.dia(hace), descripcion, categoria_id: categoria === 'Parqueadero' ? parqueadero : ids[categoria], monto, cuenta_id: cuenta, tasa });
  });
  env.ok('guardarGasto', { fecha: env.dia(3), descripcion: 'Volantes y tarjetas', categoria_id: ids['Publicidad y ventas'], monto: 260000, por_pagar: true, vence: env.dia(-9) });
};
