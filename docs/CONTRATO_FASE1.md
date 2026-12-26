# JOTA, fase 1: contrato común entre backend, app y carga de datos

Lean esto antes de escribir código. Si algo no está aquí, se sigue `../02_arquitectura_tecnica.md`. Si las dos fuentes chocan, manda este documento.

## Alcance de la fase 1

- Base de datos en una hoja de Google con **todas** las pestañas del modelo (sección 1 de la arquitectura), aunque varias se usen desde la fase 2.
- Ingreso con Google y lista blanca de usuarios, con sesión de 6 horas que se alarga mientras se usa (14 como máximo).
- **Inicio:** KPIs según el rol.
- **Inventario:**
  - Vista general o por bodega.
  - Búsqueda por IMEI.
  - Traslados.
  - Crear y eliminar bodegas (solo el admin, y solo si la bodega está vacía).
- **Recepción:** escaneo con la cámara o lector, con IMEI único y bodega de llegada.
- **Bitácora** (admin) y **notificaciones**:
  - La campana del admin muestra lo que hizo el asistente.
  - Correo agrupado cada 15 minutos.
  - Las acciones del asistente quedan registradas, pero a él no le llega ningún aviso.
- **Cartera y consignación de solo lectura**, con los semáforos. Abonos y ventas son de la fase 2.
- **Respaldo diario** en una carpeta de Drive.

## Pestañas y columnas

- Exactamente las de la tabla de la sección 1 de `02_arquitectura_tecnica.md`.
- El nombre de la pestaña va en minúsculas tal como está escrito, por ejemplo `pedido_lineas`.
- Los encabezados son el nombre de la columna sin el tipo ni la marca `[S]`. Por ejemplo, `costo_cop[S]` se escribe `costo_cop`.
- Fechas como texto ISO: `yyyy-mm-dd`, o `yyyy-mm-dd hh:mm` si llevan hora.
- Pesos como número entero. USDT con 2 decimales.
- Booleanos como `TRUE` o `FALSE`.

Ajustes de la fase 1 al modelo:

| Pestaña | Ajuste |
|---|---|
| `equipos` | Se agregan al final `nota` y `origen_migracion`. `estado` admite `disponible`, `consignado`, `vendido`, `reparacion` y `anulado`. |
| `ventas` | Se agregan al final `numero` (texto, por ejemplo `905A`), `observacion` y `origen_migracion`. Las facturas migradas van en esta pestaña con `total_cop` = valor original y `saldo` = saldo actual. |
| `abonos` | Lo ya abonado en lo migrado entra como **un abono sintético por factura** (`nota` = "abono migrado"), con su fila en `aplicacion_abonos`. |
| `bodegas.tipo` | `propia` o `consignacion`. |
| `terceros.tipo` | Lista separada por comas: `cliente`, `proveedor`, `socio` y/o `prestamista`. |
| `usuarios` | La primera vez, la cuenta dueña de la hoja como `admin` (nombre "Administrador"). Los demás se agregan desde la app (Control › Usuarios). Los avisos del asistente llegan a todos los admin activos y a `email_admin`, si está escrito. |
| `parametros` | Claves mínimas, que se pueden cambiar en la hoja sin tocar código: `oauth_client_id` (vacío), `tasa_usdt_hoy` (3570), `semaforo_credito_amarillo` (15), `semaforo_credito_rojo` (30), `semaforo_consig_amarillo` (1), `semaforo_consig_rojo` (2), `contador_*` (uno por prefijo de id), `email_admin` (vacío) y `carpeta_respaldo` (JOTA_RESPALDOS). |

Prefijos de id: `EQ-` equipos, `BO-` bodegas, `TE-` terceros, `VE-` ventas, `AB-` abonos, `AP-` aplicaciones, `MI-` movimientos, `CO-` consignaciones, `NO-` notificaciones, `BI-` bitácora, `PR-` productos, `GA-` gastos.

## Transporte

- `POST` a la URL `/exec` del Web App, con `Content-Type: text/plain;charset=utf-8`.
- El cuerpo es JSON: `{"action": "...", "session": "...", "data": {...}}`.
- Respuesta correcta: `{"ok": true, "data": ...}`. Error: `{"ok": false, "error": "mensaje en español para el usuario", "code": "AUTH|FORBIDDEN|VALIDATION|CONFLICT|INTERNAL"}`.
- Si la respuesta trae `code: "AUTH"`, la app vuelve a pedir el ingreso.

## Acciones de la fase 1

| Acción | Rol | `data` de entrada | `data` de salida |
|---|---|---|---|
| `login` | — | `{idToken}` | `{session, email, nombre, rol}` |
| `ping` | ambos | — | `{email, rol, ahora}` |
| `getInicio` | ambos | — | admin: `{kpis:[{label,valor,nota}], alertas:[{nivel:"rojo"\|"amarillo"\|"info", texto}], porBodega:[{bodega_id,nombre,unidades,costo}]}`. Asistente: lo mismo, pero sin `costo` y sin KPIs de dinero (solo unidades y conteos). |
| `listarBodegas` | ambos | — | `[{id,nombre,tipo,tercero_id,activa,unidades}]` |
| `crearBodega` | admin | `{nombre, tipo, tercero_id?}` | bodega |
| `renombrarBodega` | admin | `{id, nombre}` | bodega. Las de consignación no: llevan el nombre del cliente (`guardarTercero`) |
| `eliminarBodega` | admin | `{id}` | `{ok}`. Error `CONFLICT` si tiene equipos. Se marca `activa=FALSE`, no se borra. |
| `listarEquipos` | ambos | `{bodega_id?, estado?, texto?}` | `[{id,imei,producto,categoria,modelo,capacidad,color,serie?,imei2?,eid?,upc?,procedencia,bateria_pct,bodega_id,bodega,estado,fecha_ingreso, costo_total*}]`. *`costo_total` solo para el admin. `categoria` es la del catálogo (`Sin categoría` si está vacía); `color` sale del producto o de "color X" en la nota. |
| `buscarImei` | ambos | `{imei}` | equipo (mismo filtro) más sus `movimientos:[{fecha,tipo,origen,destino,usuario}]`, o `null` |
| `recibirEquipo` | ambos | `{imei, producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop?*, proveedor_id?, nota?}`. *Solo el admin puede enviar costo. | equipo. Error `CONFLICT` si el IMEI existe ("El IMEI X ya está en BODEGA Y"). |
| `trasladarEquipo` | ambos | `{imei, bodega_destino}` | equipo actualizado |
| `recibirLote` | ambos | `{producto_texto, capacidad?, color?, procedencia, bateria_pct?, bodega_id, costo_cop?*, proveedor_id?, nota?, unidades:[{imei?, imei2?, serie?, eid?, upc?, bateria_pct?, nota?}]}` (máx. 100) | `{cantidad, producto, bodega, equipos:[...]}`. Misma referencia para todo el lote; cada unidad necesita IMEI o serial (sin IMEI se usa el serial). Todo o nada: repetidos dentro del lote → `VALIDATION` "No se recibió nada. Revise: …"; un IMEI 1/2, serial o EID ya registrado → `CONFLICT`. *costo solo admin. Una fila de bitácora y un aviso. `buscarImei` y `recibirEquipo` también reconocen IMEI 2 y serial; `recibirEquipo` acepta `imei2, serie, eid, upc`. |
| `trasladarEquipos` | ambos | `{imeis:[...], bodega_destino, nota?}` (máx. 300, sin repetidos) | `{cantidad, destino, equipos:[...]}`. Todo o nada: si algún IMEI no existe, está vendido/anulado o ya está en el destino, responde `VALIDATION` "No se trasladó nada. Revise: …" y no cambia nada. Solo bodegas propias (la consignación va de a uno con `trasladarEquipo`). Una fila de bitácora y un aviso al administrador si lo hace el asistente. |
| `listarTerceros` | ambos | `{tipo?}` | `[{id,nombre,tipo,nivel_precio,ciudad}]` (`nivel_precio` solo al administrador) |
| `getCartera` | ambos | — | `[{tercero_id,nombre,nivel_precio (solo al administrador),saldo,dias,semaforo,facturas:[{id,numero,fecha,dias,total_cop,abonado,saldo,semaforo,observacion}]}]` |
| `getConsignaciones` | ambos | — | `[{id,imei,producto,tercero,fecha_entrega,dias,precio_pactado,abonado,saldo,semaforo}]` |
| `getNotificaciones` | admin | — | `[{id,fecha,tipo,mensaje,leida}]` (solo las visibles para su correo) |
| `marcarLeidas` | admin | `{ids}` | `{ok}` |
| `getBitacora` | admin | `{desde?, usuario?, limite?}` | `[{fecha,usuario,nombre,accion,tabla,ref_id,detalle}]` (`usuario` es el correo; `nombre`, el de la persona) |

**Semáforo:** valores `verde`, `amarillo` y `rojo`, calculados en el servidor con los parámetros. Una factura sin fecha queda en `amarillo` con la observación "fecha por confirmar".

**Bitácora:** toda escritura agrega una fila con `antes_json` y `despues_json`.

**Avisos:** si quien escribe es el asistente, también se crea una notificación para `email_admin` (`visible=TRUE`) y una copia para el asistente con `visible=FALSE`.

**Correo:** un activador cada 15 minutos manda un solo correo con las notificaciones no enviadas. Para eso se agrega la columna `enviada` al final de `notificaciones`.

**Respaldo:** un activador diario a las 2 a. m. copia el archivo a `JOTA_RESPALDOS` y conserva 30 copias diarias más la del día 1 de cada mes, hasta 12.

## Archivos y responsables

- `app/apps-script/`: backend (asistente B).
  - `Codigo.gs` y archivos por módulo.
  - `appsscript.json`.
  - `setup()`, que crea las pestañas que falten, revisa los encabezados y siembra `parametros` y `usuarios` si están vacíos.
  - `instalarActivadores()`.
  - Pruebas locales en `app/apps-script/test/` con Node y simulaciones de SpreadsheetApp, CacheService, LockService, UrlFetchApp, MailApp y DriveApp.
- `app/web/`: app (asistente A).
  - `index.html`, `app.js`, `styles.css`, `manifest.webmanifest`, `sw.js` y `config.js` (`API_URL` y `OAUTH_CLIENT_ID`, vacíos por defecto).
  - Sin framework y sin paso de compilación.
  - **Modo demostración:** si `API_URL` está vacío, usa un backend simulado en memoria que respeta este contrato, con datos de `demo-data.json`, para probarla sin Google.
  - Menú radial: JOTA en el centro, las secciones alrededor y, afuera, las opciones de la sección abierta. Solo esa sección se llena de color; la pantalla actual va oscura, con «Está aquí». El árbol de la maqueta se quitó a pedido del dueño.
  - Escáner con `BarcodeDetector` si existe; si no, `@zxing/browser` desde jsDelivr. Siempre queda la opción de escribir el IMEI a mano o usar un lector USB o Bluetooth.
- `app/carga/`: datos iniciales y guía (asistente C).
  - Script Python que convierte `../datos/*.csv` en `JOTA_DB_inicial.xlsx`, con una hoja por pestaña y los encabezados exactos. Se sube a Drive y se abre como hoja de Google.
  - `demo-data.json` para el modo demostración de la app.
  - `GUIA_INSTALACION.md` para alguien que no programa.

## Tasa USDT automática (agregado el 17-dic-2026)

| Acción | Rol | Entrada | Salida |
|---|---|---|---|
| `getTasa` | ambos | — | `{valor, fuente, fecha, manual, vence, desactualizada, auto:{valor, fuente, fecha} o null (la automática, aunque haya una manual), historial:[{fecha, valor, fuente, usuario}]}` (últimas 48) |
| `fijarTasaManual` | admin | `{valor}` entre 1.000 y 10.000 | tasa vigente; vale hasta las 23:59 del día. Lo que falta por pagar en USDT y el costo de sus equipos quedan de una vez a esa tasa. VALIDATION si está fuera de rango |
| `quitarTasaManual` | admin | — | tasa vigente (los costos por pagar en USDT vuelven a ella); VALIDATION si no hay manual activa |

- `getInicio` agrega `tasa: {valor, fuente, fecha, manual, vence, desactualizada}`.
- Activador `actualizarTasa` cada 15 min: Binance P2P (compra de USDT en COP, mediana de los 5 anuncios más baratos que aceptan `tasa_monto_referencia` pesos, 5.000.000 por defecto); si falla, CoinGecko. Guarda `tasa_auto`, `tasa_auto_fuente`, `tasa_auto_fecha` y `tasa_auto_detalle` en `parametros`, y una fila por hora en `tasas_dia`.
- `tasa_usdt_hoy` queda como copia de la tasa vigente, para leerla en la hoja. El sistema usa `tasaVigente_()`: manual vigente → automática → `tasa_usdt_hoy`. La automática se marca desactualizada después de 90 minutos.
