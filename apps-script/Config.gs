/**
 * JOTA - Configuración general.
 * Esquema de la base (pestañas y encabezados), parámetros iniciales, usuarios iniciales y columnas sensibles.
 * Las columnas nuevas SIEMPRE se agregan al final de su pestaña: la API lee por encabezado, no por posición.
 */

/** Si el script se usa independiente (no ligado a la hoja), poner aquí el ID de JOTA_DB. */
var SPREADSHEET_ID = '';

var ZONA = 'America/Bogota';
/** Versión del servidor. La app compara este número y avisa si falta publicar una versión nueva. */
var VERSION_API = '2.3.0';
/** Súbala cuando cambien pestañas, columnas o parámetros: la primera petición actualiza la hoja sola. Si solo se agregó una columna y se olvida, igual se actualiza (ver versionHoja_). */
var VERSION_ESQUEMA = '2.0.0';
var DURACION_SESION_SEG = 21600; // 6 h, el máximo de CacheService

/** Reloj para pruebas: si tiene valor (fecha ISO o milisegundos) se usa como "ahora". */
var RELOJ_ = null;

/** Pestañas y encabezados, en el orden exacto del contrato (docs/CONTRATO_FASE1.md y docs/CONTRATO_FASE2.md). */
var ESQUEMA = {
  usuarios: ['email', 'nombre', 'rol', 'activo'],
  parametros: ['clave', 'valor', 'nota'],
  tasas_dia: ['fecha', 'tasa_usdt_hoy', 'trm', 'fuente', 'usuario'],
  terceros: ['id', 'nombre', 'tipo', 'nivel_precio', 'telefono_whatsapp', 'ciudad', 'plazo_dias', 'nota', 'activo',
    'documento', 'direccion', 'correo', 'margen_tipo', 'margen_valor', 'nota_carga', 'recibieron', 'cupo_cop'],
  bodegas: ['id', 'nombre', 'tipo', 'tercero_id', 'activa'],
  productos: ['id', 'categoria', 'modelo', 'capacidad', 'color', 'sku_texto', 'precio_base_A', 'precio_base_B', 'precio_base_C', 'precio_minimo',
    'precio_lista', 'activo', 'unido_a'],
  pedidos: ['id', 'fecha', 'proveedor_id', 'total_usdt', 'tasa_pagada', 'flete_total_cop', 'otros_costos', 'estado', 'nota',
    'numero', 'moneda', 'usuario', 'creado', 'fecha_estimada'],
  pedido_lineas: ['id', 'pedido_id', 'producto_id', 'cantidad', 'valor_unit_usdt', 'recibidos', 'anulada'],
  equipos: ['id', 'imei', 'serie', 'producto_id', 'procedencia', 'bateria_pct', 'pedido_linea_id', 'proveedor_id', 'fecha_ingreso', 'bodega_id', 'estado', 'costo_usdt', 'costo_cop', 'flete_asignado', 'reparaciones_cop', 'costo_total', 'venta_linea_id', 'nota', 'origen_migracion', 'imei2', 'eid', 'upc',
    'costo_estimado', 'color', 'nota_carga'],
  movimientos_inventario: ['id', 'fecha', 'equipo_id', 'tipo', 'bodega_origen', 'bodega_destino', 'usuario', 'nota'],
  conteos: ['id', 'fecha', 'bodega_id', 'inicio', 'habia', 'contados', 'faltaron', 'sobraron', 'faltantes', 'sobrantes', 'cambios', 'faltantes_ids', 'sobrantes_ids', 'cambios_ids', 'usuario', 'anulado', 'anulado_motivo'],
  reparaciones: ['id', 'equipo_id', 'fecha', 'descripcion', 'valor_cop', 'proveedor_id',
    'cuenta_id', 'usuario', 'anulada', 'creado', 'cxp_id', 'anulada_motivo'],
  ventas: ['id', 'fecha', 'cliente_id', 'tipo', 'vence', 'total_cop', 'costo_total', 'utilidad', 'saldo', 'estado', 'usuario', 'numero', 'observacion', 'origen_migracion',
    'margen_tipo', 'margen_valor', 'origen', 'soporte_enviado', 'soporte_fecha', 'soporte_usuario', 'anulada_fecha', 'anulada_motivo', 'creado', 'nota_carga', 'recibe'],
  venta_lineas: ['id', 'venta_id', 'equipo_id', 'precio_cop', 'precio_sugerido', 'nivel_usado', 'bajo_minimo', 'costo',
    'margen_tipo', 'margen_valor', 'bodega_id', 'devuelta', 'devuelta_motivo', 'consignacion_id'],
  consignaciones: ['id', 'fecha_entrega', 'tercero_id', 'equipo_id', 'precio_pactado', 'estado', 'venta_id', 'fecha_cierre', 'abonado_migrado', 'nota', 'origen_migracion',
    'lote', 'usuario', 'soporte_enviado', 'soporte_fecha', 'bodega_origen', 'creado', 'nota_carga', 'recibe'],
  abonos: ['id', 'fecha', 'tercero_id', 'cuenta_id', 'moneda', 'monto_moneda', 'tasa_dia', 'monto_cop', 'diferencial_cop', 'usuario', 'nota',
    'anulado', 'anulado_motivo', 'origen', 'venta_id', 'soporte_enviado', 'soporte_fecha', 'creado', 'nota_carga'],
  aplicacion_abonos: ['id', 'abono_id', 'venta_id', 'monto_cop', 'utilidad_realizada',
    'fija', 'anulada', 'fecha', 'devolucion_id'],
  devoluciones: ['id', 'fecha', 'tercero_id', 'cuenta_id', 'moneda', 'monto_moneda', 'tasa', 'monto_cop', 'nota', 'usuario', 'anulada', 'anulada_motivo', 'creado'],
  cobros: ['id', 'fecha', 'tercero_id', 'como', 'nota', 'promesa_fecha', 'promesa_cop', 'ultimo_abono_id', 'usuario', 'anulado', 'creado'],
  cuentas: ['id', 'nombre', 'moneda', 'saldo_inicial',
    'tipo', 'gmf', 'fecha_saldo', 'tasa_inicial', 'activa', 'nota'],
  movimientos_caja: ['id', 'fecha', 'cuenta_id', 'tipo', 'monto', 'ref_tipo', 'ref_id', 'nota',
    'tasa', 'monto_cop', 'usuario', 'conciliado', 'anulado', 'creado'],
  conciliaciones: ['id', 'fecha', 'cuenta_id', 'saldo_banco', 'saldo_sistema', 'diferencia', 'movimientos', 'ajuste_id', 'usuario', 'nota', 'creado', 'anulada'],
  compras_usdt: ['id', 'fecha', 'cuenta_origen', 'wallet_id', 'usdt', 'tasa', 'cop', 'proveedor_p2p',
    'tipo', 'usuario', 'nota', 'anulado', 'creado'],
  cuentas_por_pagar: ['id', 'fecha', 'proveedor_id', 'pedido_id', 'valor_cop', 'saldo', 'vence',
    'concepto', 'moneda', 'valor', 'tasa_registro', 'estado', 'equipos_ids', 'nota', 'usuario', 'creado'],
  pagos_proveedor: ['id', 'fecha', 'cxp_id', 'proveedor_id', 'pedido_id', 'cuenta_id', 'moneda', 'monto', 'tasa', 'monto_cop', 'nota', 'usuario', 'anulado', 'creado', 'cruce_id'],
  gastos: ['id', 'fecha', 'descripcion', 'clase', 'subcategoria', 'valor', 'cuenta_id', 'usuario',
    'categoria_id', 'moneda', 'monto_moneda', 'tasa', 'origen', 'ref_id', 'anulado', 'creado'],
  categorias_gasto: ['id', 'nombre', 'clase', 'activa'],
  prestamos: ['id', 'acreedor_id', 'nombre', 'capital', 'tasa_mensual', 'fecha_inicio', 'saldo_capital', 'interes_pendiente',
    'nota', 'activo', 'tasas_antes'],
  pagos_prestamo: ['id', 'fecha', 'prestamo_id', 'interes', 'capital', 'cuenta_id', 'gasto_id', 'nota', 'usuario', 'anulado', 'creado'],
  plan_capital: ['id', 'prestamo_id', 'periodo', 'abono_capital_plan', 'interes_plan', 'saldo_plan', 'real_pagado', 'editable'],
  margenes_hist: ['id', 'fecha', 'tercero_id', 'venta_id', 'tipo', 'valor', 'anterior_tipo', 'anterior_valor', 'usuario', 'nota'],
  notificaciones: ['id', 'fecha', 'para', 'tipo', 'mensaje', 'ref_tipo', 'ref_id', 'leida', 'visible', 'enviada'],
  bitacora: ['id', 'fecha', 'usuario', 'accion', 'tabla', 'ref_id', 'antes_json', 'despues_json', 'ip_aprox'],
  cargas: ['clave', 'valores', 'fecha', 'usuario']
};

/** Columnas que guardan números o TRUE/FALSE. Todas las demás se guardan como texto (IMEI, EID, fechas, números de factura…). */
var COLUMNAS_NUMERO = ['valor', 'activo', 'activa', 'tasa_usdt_hoy', 'trm', 'plazo_dias', 'margen_valor', 'anterior_valor',
  'precio_base_A', 'precio_base_B', 'precio_base_C', 'precio_minimo', 'precio_lista', 'total_usdt', 'tasa_pagada', 'flete_total_cop', 'otros_costos',
  'cantidad', 'valor_unit_usdt', 'recibidos', 'anulada', 'anulado', 'bateria_pct', 'costo_usdt', 'costo_cop', 'flete_asignado', 'reparaciones_cop',
  'costo_total', 'costo_estimado', 'valor_cop', 'total_cop', 'utilidad', 'saldo', 'soporte_enviado', 'precio_cop', 'precio_sugerido', 'bajo_minimo', 'costo',
  'precio_pactado', 'abonado_migrado', 'monto_moneda', 'tasa_dia', 'monto_cop', 'diferencial_cop', 'utilidad_realizada', 'fija', 'saldo_inicial', 'gmf', 'tasa_inicial',
  'monto', 'tasa', 'conciliado', 'saldo_banco', 'saldo_sistema', 'diferencia', 'usdt', 'cop', 'tasa_registro', 'capital', 'tasa_mensual', 'saldo_capital', 'interes_pendiente',
  'interes', 'abono_capital_plan', 'interes_plan', 'saldo_plan', 'real_pagado', 'editable', 'leida', 'visible', 'enviada', 'cupo_cop', 'promesa_cop',
  'habia', 'contados', 'faltaron', 'sobraron'];

/** Prefijo de id → pestaña. */
var PREFIJOS = {
  EQ: 'equipos', BO: 'bodegas', TE: 'terceros', VE: 'ventas', AB: 'abonos',
  AP: 'aplicacion_abonos', MI: 'movimientos_inventario', CO: 'consignaciones',
  NO: 'notificaciones', BI: 'bitacora', PR: 'productos', GA: 'gastos',
  PS: 'prestamos', PL: 'plan_capital',
  LV: 'venta_lineas', RE: 'reparaciones', CU: 'cuentas', MC: 'movimientos_caja', CL: 'conciliaciones',
  CD: 'compras_usdt', PE: 'pedidos', LP: 'pedido_lineas', CP: 'cuentas_por_pagar', PG: 'pagos_proveedor',
  CG: 'categorias_gasto', PP: 'pagos_prestamo', MH: 'margenes_hist', DV: 'devoluciones', CR: 'cobros', CT: 'conteos'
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
    ['email_admin', '', 'Otro correo que recibe los avisos (siempre los reciben los administradores activos)'],
    ['carpeta_respaldo', 'JOTA_RESPALDOS', 'Carpeta de Drive para las copias diarias'],
    ['correo_avisos', true, 'FALSE para apagar el correo agrupado de avisos'],
    ['version_esquema', '', 'Versión de las pestañas (la escribe el sistema)'],
    ['notas_de_carga', '', 'Si las notas de la carga inicial ya están en palabras normales (lo escribe el sistema)'],
    ['fecha_saldos_iniciales', '', 'Desde esta fecha cuentan los saldos iniciales y el resumen'],
    ['redondeo_precio', 10000, 'Los precios sugeridos se redondean hacia arriba a este valor'],
    ['margen_general_tipo', 'pct', 'Margen por defecto: pct (% sobre el costo) o cop (pesos por equipo)'],
    ['margen_general_valor', 5, 'Margen por defecto para clientes sin margen propio'],
    ['lista_margen_tipo', 'pct', 'Margen de la lista de precios general: pct o cop'],
    ['lista_margen_valor', 5, 'Margen de la lista de precios general'],
    ['proteccion_tipo', 'pct', 'Ganancia mínima protegida: pct (% sobre el costo) o cop (pesos por equipo)'],
    ['proteccion_valor', 0, 'Ganancia mínima protegida (0 = nunca por debajo del costo)'],
    ['proteccion_modo', 'bloquear_asistente', 'Bajo el mínimo: avisar | bloquear_asistente | bloquear'],
    ['plazo_credito', 15, 'Días de plazo por defecto en ventas a crédito'],
    ['cupo_asistente', true, 'TRUE: si con una venta a crédito el cliente pasa de su cupo, el asistente puede hacerla si confirma. FALSE: no puede'],
    ['consecutivo_venta', 0, 'Último número de factura/remisión usado (la primera es 0001)'],
    ['consecutivo_consignacion', 0, 'Último número de remisión de consignación usado (C-0001)'],
    ['gmf_4x1000', 0.004, '4x1000'],
    ['interes_mensual', 0.03, 'Costo mensual del dinero, para calcular cuánto cuesta tener un equipo quieto'],
    ['empresa_nombre', 'JOTA', 'Nombre en la remisión y los documentos'],
    ['empresa_documento', '', 'NIT o cédula en los documentos'],
    ['empresa_direccion', '', 'Dirección en los documentos'],
    ['empresa_ciudad', '', 'Ciudad en los documentos'],
    ['empresa_telefono', '', 'Teléfono en los documentos'],
    ['empresa_correo', '', 'Correo en los documentos'],
    ['remision_condiciones', '', 'Texto de garantía y condiciones al final de la remisión'],
    ['empresa_logo', '', 'Logo (imagen pequeña en texto; se carga desde Control › Mi negocio)']
  ];
  Object.keys(PREFIJOS).forEach(function (p) {
    lista.push(['contador_' + p, 0, 'Último número usado para ids ' + p + '-']);
  });
  return lista;
}

/**
 * La primera vez entra como administrador la cuenta dueña de la hoja; los demás se agregan en Control › Usuarios.
 * Aquí no se escriben correos: este código es público.
 */
function usuariosIniciales_() {
  var correo = '';
  try { correo = String(ss_().getOwner().getEmail() || '').trim().toLowerCase(); } catch (x) { correo = ''; }
  return correo ? [[correo, 'Administrador', 'admin', true]] : [];
}

/** Medios de pago con los que arranca (solo si la pestaña cuentas está vacía). [nombre, moneda, tipo, 4x1000] */
function cuentasIniciales_() {
  return [
    ['Bancolombia', 'COP', 'banco', true],
    ['Efectivo', 'COP', 'efectivo', false],
    ['Wallet USDT', 'USDT', 'wallet', false]
  ];
}

/** Las 4 clases de gasto. Las categorías dentro de cada clase sí se crean, cambian y borran desde la app. */
var CLASES_GASTO = [
  { id: 'operativo', nombre: 'Operativo' },
  { id: 'financiero', nombre: 'Financiero' },
  { id: 'personal_socio', nombre: 'Personal / socio' },
  { id: 'inversion_local', nombre: 'Inversión en el local' }
];

/** Categorías de gasto que se siembran. La clave es otra forma de escribirlas que también se reconoce. */
function categoriasIniciales_() {
  return [
    ['arriendo_y_administracion', 'Arriendo y administración', 'operativo'],
    ['nomina_y_honorarios', 'Nómina y honorarios', 'operativo'],
    ['publicidad_y_ventas', 'Publicidad y ventas', 'operativo'],
    ['servicios_y_aseo', 'Servicios y aseo', 'operativo'],
    ['transporte_y_domicilios', 'Transporte y domicilios', 'operativo'],
    ['papeleria_y_oficina', 'Papelería y oficina', 'operativo'],
    ['empaques_e_insumos', 'Empaques e insumos', 'operativo'],
    ['perdidas_siniestros', 'Pérdidas y siniestros', 'operativo'],
    ['otros_operativos', 'Otros operativos', 'operativo'],
    ['interes_prestamos', 'Intereses de préstamos', 'financiero'],
    ['gmf_4x1000', '4x1000', 'financiero'],
    ['comisiones_bancarias', 'Comisiones bancarias', 'financiero'],
    ['gasto_personal_familiar', 'Gasto personal o familiar', 'personal_socio'],
    ['retiro_socio', 'Retiro del socio', 'personal_socio'],
    ['otra_empresa_o_tercero', 'Otra empresa o tercero', 'personal_socio'],
    ['sin_soporte_revisar', 'Sin soporte (revisar)', 'personal_socio'],
    ['remodelacion_local', 'Remodelación del local', 'inversion_local'],
    ['equipos_y_mobiliario', 'Equipos y mobiliario', 'inversion_local']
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
  'valor_cop', 'cuenta_id', 'antes_json', 'despues_json',
  'margen', 'margen_tipo', 'margen_valor', 'margen_pct', 'margen_origen', 'margen_real_pct', 'anterior_tipo', 'anterior_valor',
  'utilidad_pct', 'utilidad_potencial', 'utilidad_neta', 'minimo', 'costo_estimado', 'costo_unitario', 'costo_ref', 'costo_promedio',
  'costo_dinero', 'costos', 'saldo_usdt', 'pagado_usdt', 'tasa_efectiva', 'saldo_banco', 'saldo_cuenta', 'tasa_inicial', 'por_pagar', 'gmf',
  'precio_base_A', 'precio_base_B', 'precio_base_C', 'nivel_precio'
];
/** Y cualquier otra llave que empiece así. */
var PREFIJO_SENSIBLE = /^(costo|margen|utilidad|ganancia|perdida)/i;

/** Estados de equipo que cuentan como inventario vivo. */
var ESTADOS_ACTIVOS = ['disponible', 'consignado', 'reparacion'];
