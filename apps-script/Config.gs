/**
 * JOTA fase 1 - Configuración general.
 * Esquema de la base (pestañas y encabezados exactos del contrato), parámetros
 * iniciales, usuarios iniciales y columnas sensibles.
 */

/** Si el script se usa independiente (no ligado a la hoja), poner aquí el ID de JOTA_DB. */
var SPREADSHEET_ID = '';

var ZONA = 'America/Bogota';
var VERSION_API = 'fase1-1.0.0';
var DURACION_SESION_SEG = 21600; // 6 h, el máximo de CacheService

/** Reloj para pruebas: si tiene valor (fecha ISO o milisegundos) se usa como "ahora". */
var RELOJ_ = null;

/** Pestañas y encabezados, en el orden exacto del contrato (sección 1 + ajustes de la fase 1). */
var ESQUEMA = {
  usuarios: ['email', 'nombre', 'rol', 'activo'],
  parametros: ['clave', 'valor', 'nota'],
  tasas_dia: ['fecha', 'tasa_usdt_hoy', 'trm', 'fuente', 'usuario'],
  terceros: ['id', 'nombre', 'tipo', 'nivel_precio', 'telefono_whatsapp', 'ciudad', 'plazo_dias', 'nota', 'activo'],
  bodegas: ['id', 'nombre', 'tipo', 'tercero_id', 'activa'],
  productos: ['id', 'categoria', 'modelo', 'capacidad', 'color', 'sku_texto', 'precio_base_A', 'precio_base_B', 'precio_base_C', 'precio_minimo'],
  pedidos: ['id', 'fecha', 'proveedor_id', 'total_usdt', 'tasa_pagada', 'flete_total_cop', 'otros_costos', 'estado', 'nota'],
  pedido_lineas: ['id', 'pedido_id', 'producto_id', 'cantidad', 'valor_unit_usdt', 'recibidos'],
  equipos: ['id', 'imei', 'serie', 'producto_id', 'procedencia', 'bateria_pct', 'pedido_linea_id', 'proveedor_id', 'fecha_ingreso', 'bodega_id', 'estado', 'costo_usdt', 'costo_cop', 'flete_asignado', 'reparaciones_cop', 'costo_total', 'venta_linea_id', 'nota', 'origen_migracion', 'imei2', 'eid', 'upc'],
  movimientos_inventario: ['id', 'fecha', 'equipo_id', 'tipo', 'bodega_origen', 'bodega_destino', 'usuario', 'nota'],
  reparaciones: ['id', 'equipo_id', 'fecha', 'descripcion', 'valor_cop', 'proveedor_id'],
  ventas: ['id', 'fecha', 'cliente_id', 'tipo', 'vence', 'total_cop', 'costo_total', 'utilidad', 'saldo', 'estado', 'usuario', 'numero', 'observacion', 'origen_migracion'],
  venta_lineas: ['id', 'venta_id', 'equipo_id', 'precio_cop', 'precio_sugerido', 'nivel_usado', 'bajo_minimo', 'costo'],
  consignaciones: ['id', 'fecha_entrega', 'tercero_id', 'equipo_id', 'precio_pactado', 'estado', 'venta_id', 'fecha_cierre', 'abonado_migrado', 'nota', 'origen_migracion'],
  abonos: ['id', 'fecha', 'tercero_id', 'cuenta_id', 'moneda', 'monto_moneda', 'tasa_dia', 'monto_cop', 'diferencial_cop', 'usuario', 'nota'],
  aplicacion_abonos: ['id', 'abono_id', 'venta_id', 'monto_cop', 'utilidad_realizada'],
  cuentas: ['id', 'nombre', 'moneda', 'saldo_inicial'],
  movimientos_caja: ['id', 'fecha', 'cuenta_id', 'tipo', 'monto', 'ref_tipo', 'ref_id', 'nota'],
  compras_usdt: ['id', 'fecha', 'cuenta_origen', 'wallet_id', 'usdt', 'tasa', 'cop', 'proveedor_p2p'],
  cuentas_por_pagar: ['id', 'fecha', 'proveedor_id', 'pedido_id', 'valor_cop', 'saldo', 'vence'],
  gastos: ['id', 'fecha', 'descripcion', 'clase', 'subcategoria', 'valor', 'cuenta_id', 'usuario'],
  prestamos: ['id', 'acreedor_id', 'nombre', 'capital', 'tasa_mensual', 'fecha_inicio', 'saldo_capital', 'interes_pendiente'],
  plan_capital: ['id', 'prestamo_id', 'periodo', 'abono_capital_plan', 'interes_plan', 'saldo_plan', 'real_pagado', 'editable'],
  notificaciones: ['id', 'fecha', 'para', 'tipo', 'mensaje', 'ref_tipo', 'ref_id', 'leida', 'visible', 'enviada'],
  bitacora: ['id', 'fecha', 'usuario', 'accion', 'tabla', 'ref_id', 'antes_json', 'despues_json', 'ip_aprox']
};

/** Prefijo de id → pestaña. */
var PREFIJOS = {
  EQ: 'equipos', BO: 'bodegas', TE: 'terceros', VE: 'ventas', AB: 'abonos',
  AP: 'aplicacion_abonos', MI: 'movimientos_inventario', CO: 'consignaciones',
  NO: 'notificaciones', BI: 'bitacora', PR: 'productos', GA: 'gastos',
  PS: 'prestamos', PL: 'plan_capital'
};

/** Parámetros que siembra setup() si faltan (nunca sobrescribe los existentes). */
function parametrosIniciales_() {
  var lista = [
    ['oauth_client_id', '', 'ID de cliente OAuth (Google Cloud). Obligatorio para el ingreso.'],
    ['tasa_usdt_hoy', 3570, 'Tasa vigente (copia para leer en la hoja; la calcula el sistema)'],
    ['tasa_monto_referencia', 5000000, 'Binance P2P: solo anuncios que aceptan una compra de este valor en pesos'],
    ['semaforo_credito_amarillo', 15, 'Días desde la factura para amarillo'],
    ['semaforo_credito_rojo', 30, 'Días desde la factura para rojo'],
    ['semaforo_consig_amarillo', 1, 'Días desde la entrega en consignación para amarillo'],
    ['semaforo_consig_rojo', 2, 'Días desde la entrega en consignación para rojo'],
    ['email_admin', 'imaxxcell880@gmail.com', 'Correo que recibe los avisos (además, todos los usuarios admin activos)'],
    ['carpeta_respaldo', 'JOTA_RESPALDOS', 'Carpeta de Drive para las copias diarias'],
    ['correo_avisos', true, 'FALSE para apagar el correo agrupado de avisos']
  ];
  Object.keys(PREFIJOS).forEach(function (p) {
    lista.push(['contador_' + p, 0, 'Último número usado para ids ' + p + '-']);
  });
  return lista;
}

function usuariosIniciales_() {
  return [
    ['imaxxcell880@gmail.com', 'Administrador', 'admin', true],
    ['cfcordoba15@gmail.com', 'Asistente', 'asistente', true],
    ['davidpar146@gmail.com', 'Admin davidpar146', 'admin', true]
  ];
}

/**
 * Llaves que el asistente nunca recibe. Se eliminan de cualquier respuesta
 * (a cualquier profundidad) antes de enviarla, como segunda barrera.
 */
var CLAVES_SENSIBLES = [
  'costo_usdt', 'costo_cop', 'flete_asignado', 'reparaciones_cop', 'costo_total', 'costo',
  'utilidad', 'utilidad_realizada', 'diferencial_cop', 'precio_minimo', 'saldo_inicial',
  'total_usdt', 'tasa_pagada', 'flete_total_cop', 'otros_costos', 'valor_unit_usdt',
  'valor_cop', 'cuenta_id', 'antes_json', 'despues_json'
];

/** Estados de equipo que cuentan como inventario vivo. */
var ESTADOS_ACTIVOS = ['disponible', 'consignado', 'reparacion'];
