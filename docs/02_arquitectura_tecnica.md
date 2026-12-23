# JOTA — Arquitectura técnica

Componentes, todo gratuito:
- **App (PWA)**: HTML/JS estático en GitHub Pages, instalable en celular y PC. No guarda datos de negocio, solo la sesión.
- **API**: Google Apps Script desplegado como Web App, *Ejecutar como: yo (admin)*, *Acceso: cualquier persona*. La seguridad la hace el propio script verificando el login (sección 2).
- **Base de datos**: un Google Sheet `JOTA_DB` en el Drive del dueño, **sin compartir con nadie**.
- **Respaldo**: carpeta `JOTA_RESPALDOS` en el mismo Drive.

## 1. Modelo de datos (una pestaña por tabla)

Convenciones:
- La fila 1 es el encabezado.
- `id` es texto con prefijo (`EQ-000123`), generado con un contador en `parametros` bajo `LockService`.
- Pesos (COP) en entero, USDT con 2 decimales, fechas ISO `yyyy-mm-dd hh:mm`.
- Sheets no tiene índices. La API arma mapas en memoria (id → fila) por petición y busca el IMEI con `TextFinder`. Las llaves "únicas" las valida la API.
- Columnas marcadas **[S]** son sensibles: solo el admin las recibe.
- Ningún registro se borra físicamente: `estado = anulado` + bitácora.

| Pestaña | Columnas (tipo) | Llaves / reglas |
|---|---|---|
| usuarios | email, nombre, rol(admin/asistente), activo(bool) | PK email. Lista blanca |
| parametros | clave, valor, nota | PK clave. Contadores, días de semáforo (15/30 crédito, 1/2 consignación), % niveles A/B/C, % socio, peso de flete por categoría |
| tasas_dia | fecha, tasa_usdt_hoy, trm, fuente, usuario | PK fecha |
| terceros | id, nombre, tipo(cliente/proveedor/socio/prestamista, varios separados por coma), nivel_precio(A/B/C/SOCIO), telefono_whatsapp, ciudad, plazo_dias, nota, activo | PK id; nombre único |
| bodegas | id, nombre, tipo(propia/consignación), tercero_id (si es consignación), activa | PK id |
| productos | id, categoria(iPhone/iPad/Watch/Mac/DJI/Otro), modelo, capacidad, color, sku_texto, precio_base_A, precio_base_B, precio_base_C, precio_minimo[S] | PK id; único (modelo+capacidad+color) |
| pedidos | id, fecha, proveedor_id, total_usdt[S], tasa_pagada[S], flete_total_cop[S], otros_costos[S], estado(abierto/recibido/cerrado), nota | PK id |
| pedido_lineas | id, pedido_id, producto_id, cantidad, valor_unit_usdt[S], recibidos | FK pedido, producto |
| equipos | id, imei, serie, producto_id, procedencia(nuevo/usado/semi/retoma), bateria_pct, pedido_linea_id, proveedor_id, fecha_ingreso, bodega_id, estado(disponible/consignado/vendido/reparación/anulado), costo_usdt[S], costo_cop[S], flete_asignado[S], reparaciones_cop[S], costo_total[S], venta_linea_id | PK id; **imei único** |
| movimientos_inventario | id, fecha, equipo_id, tipo(ingreso/traslado/consigna/devolución/venta/ajuste), bodega_origen, bodega_destino, usuario, nota | FK equipo |
| reparaciones | id, equipo_id, fecha, descripcion, valor_cop[S], proveedor_id | se suma a costo_total |
| ventas | id, fecha, cliente_id, tipo(contado/crédito/consignación), vence, total_cop, costo_total[S], utilidad[S], saldo, estado(abierta/pagada/anulada), usuario | PK id. El semáforo se calcula con fecha + parametros |
| venta_lineas | id, venta_id, equipo_id, precio_cop, precio_sugerido, nivel_usado, bajo_minimo(bool), costo[S] | FK venta, equipo |
| consignaciones | id, fecha_entrega, tercero_id, equipo_id, precio_pactado, estado(en_consignación/vendido/devuelto), venta_id, fecha_cierre | semáforo 1/2 días |
| abonos | id, fecha, tercero_id, cuenta_id, moneda(COP/USDT), monto_moneda, tasa_dia, monto_cop, diferencial_cop[S], usuario, nota | |
| aplicacion_abonos | id, abono_id, venta_id, monto_cop, utilidad_realizada[S] | se aplica FIFO (venta más antigua primero) |
| cuentas | id, nombre(Banco/Efectivo/Wallet USDT…), moneda, saldo_inicial[S] | [S] toda la pestaña |
| movimientos_caja | id, fecha, cuenta_id, tipo(ingreso/egreso/traslado/4x1000), monto, ref_tipo, ref_id, nota | [S] |
| compras_usdt | id, fecha, cuenta_origen, wallet_id, usdt, tasa, cop, proveedor_p2p | [S] alimenta la tasa ponderada |
| cuentas_por_pagar | id, fecha, proveedor_id, pedido_id, valor_cop, saldo, vence | [S] |
| gastos | id, fecha, descripcion, clase(operativo/financiero/personal), subcategoria, valor, cuenta_id, usuario | [S] |
| prestamos | id, acreedor_id, nombre, capital, tasa_mensual, fecha_inicio, saldo_capital, interes_pendiente, tasas_antes | [S] |
| plan_capital | id, prestamo_id, periodo, abono_capital_plan, interes_plan, saldo_plan, real_pagado, editable(bool) | [S] es un simulador que el admin edita libremente |
| notificaciones | id, fecha, para(email), tipo, mensaje, ref_tipo, ref_id, leida(bool), visible(bool) | |
| bitacora | id, fecha, usuario, accion, tabla, ref_id, antes_json, despues_json, ip_aprox | solo se agrega; nunca se edita |

## 2. Autenticación

1. **Proyecto en Google Cloud** (gratis):
   - Crear un ID de cliente OAuth tipo "Aplicación web".
   - Origen JavaScript autorizado: `https://<usuario>.github.io`.
   - Pantalla de consentimiento "Externa" en modo *Prueba*, con los 2 correos como usuarios de prueba.
   - Solo se piden los alcances `openid email profile`, que no requieren verificación de Google.
2. **En la PWA**: Google Identity Services (`google.accounts.id.initialize` + botón "Acceder con Google") entrega un **ID token (JWT)** que dura 1 hora.
3. La PWA llama `POST {action:"login", idToken}` a la URL `…/exec` con `Content-Type: text/plain`. Así es una *petición simple* y **no hay preflight CORS**, que Apps Script no soporta.
   - Apps Script responde con una redirección 302 a `script.googleusercontent.com`. `fetch` la sigue sola y la respuesta trae `Access-Control-Allow-Origin: *`. Por eso el despliegue debe ser "Cualquier persona". Con "Cualquier persona con cuenta Google", la llamada exigiría cookies y fallaría por CORS.
   - No se pueden leer encabezados ni códigos HTTP personalizados: los errores viajan en el JSON (`{ok:false, error}`).
4. **En Apps Script** (`login`):
   - `UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=…")`. Antes se comprueba aquí la firma, con las claves públicas de Google: si el token no lo firmó Google o su correo no es de un usuario activo, se consulta máximo 60 veces cada 6 horas.
   - Se verifica `aud` = ID de cliente, `iss` = accounts.google.com, `exp` vigente y `email_verified`.
   - Se busca el `email` en `usuarios` con `activo = true`. Si no está, se rechaza y se anota en la bitácora (máximo 20 cada 6 horas).
   - Se crea un **token de sesión** aleatorio (`Utilities.getUuid()`) guardado en `CacheService` → `{email, rol}` por 6 h (el máximo de caché). Mientras se usa se renueva cada media hora, hasta 14 h desde el ingreso: así no se vence a mitad de una venta. Se devuelve a la PWA, que lo guarda en `sessionStorage`.
   - Las demás llamadas envían `{action, session, data}`. Si la sesión venció, la PWA pide de nuevo el token a Google en silencio (`auto_select`).
5. **Filtro por rol en el servidor**:
   - Cada acción declara qué roles la pueden usar.
   - Para cada tabla hay una lista de columnas permitidas al asistente. Las respuestas se arman solo con esas columnas: los campos [S] **nunca salen** del servidor.
   - Como el asistente no tiene acceso al Sheet, no hay otra forma de que vea los costos.
   - El código de la PWA es público (GitHub Pages gratis exige repositorio público). No contiene secretos; el ID de cliente no es secreto.
6. Toda escritura se hace dentro de `LockService.getScriptLock()` para evitar que dos cambios simultáneos choquen.

## 3. Acciones de la API

B = escribe en bitácora. N = notifica al admin.

| Acción | Rol | Entrada → salida | Efectos |
|---|---|---|---|
| login | ambos | idToken → sesión, rol, nombre | B (también los intentos fallidos) |
| getInicio | ambos | — → KPIs del rol | admin: utilidad potencial/real, cartera, caja, inventario a costo. Asistente: unidades por bodega, semáforos, tareas |
| getTasa / setTasa | ambos / admin | fecha, tasa | B |
| buscarImei | ambos | imei → ficha del equipo (filtrada) | — |
| crearPedido / editarPedido | admin | cabecera + líneas | B |
| recibirEquipo | ambos | pedido_linea, imei, bodega, procedencia, batería → equipo | valida IMEI único, recalcula costo y flete. B, N si lo hace el asistente |
| trasladarEquipo | ambos | equipo(s), bodega destino → ok | movimiento. B, N si lo hace el asistente |
| entregarConsignacion / devolverConsignacion | ambos | equipos, tercero, precio pactado → consignación | B, N si lo hace el asistente |
| registrarVenta | ambos | cliente, tipo, líneas(imei, precio) → venta y aviso de "bajo mínimo" | el asistente ve solo "precio bajo mínimo", nunca el costo. B, N si está bajo el mínimo o si lo hace el asistente |
| anularVenta | admin | id, motivo | revierte equipo y aplicaciones de abonos. B |
| registrarAbono | ambos | tercero, cuenta, moneda, monto → abono y aplicación FIFO | conversión a pesos con la tasa del día y diferencial cambiario. B, N si lo hace el asistente |
| getCartera | ambos | filtros → ventas con saldo y semáforo | — |
| estadoCuenta | ambos | tercero → PDF/HTML (IMEI, abonos, saldo) | — |
| listaPrecios | ambos | nivel o cliente → PDF/imagen para WhatsApp | sin costos |
| sugerirPrecio | admin (el asistente recibe solo el precio) | producto, tasa, flete, margen → precio y desglose | — |
| CRUD terceros / productos | ambos crean; admin edita o elimina | | B |
| CRUD bodegas | admin | | B |
| gastos, cuentas, movimientos de caja, compras USDT, cuentas por pagar | admin | | B |
| préstamos / planCapital (simular, guardar) | admin | parámetros → tabla editable | B |
| reparaciones | admin | equipo, valor | suma al costo. B |
| getNotificaciones / marcarLeida | ambos | | — |
| getBitacora | admin | filtros | — |
| exportarExcel | admin | rango → copia .xlsx en Drive | B |

## 4. Pantallas

En celular, menú inferior. En PC, menú lateral y tablas anchas.

1. **Inicio**
   - Admin: tasa del día (editable); utilidad hoy, del mes, potencial del inventario y real cobrada; cartera por semáforo; consignaciones vencidas; caja por cuenta; gastos del mes por clase.
   - Asistente: unidades por bodega y lista de pendientes (consignaciones en amarillo o rojo, clientes por cobrar), sin montos de costo.
2. **Escanear**: botón grande de cámara con lector de códigos de barras (librería JS gratuita, p. ej. ZXing). También acepta lector Bluetooth o escritura a mano.
   - Muestra la ficha del equipo y acciones rápidas: recibir, trasladar, consignar, vender.
   - El escaneo es uno por uno. Hay sonido y vibración de confirmación, y alerta si el IMEI está duplicado.
3. **Inventario**
   - Pestaña "General": todo, con columna bodega o consignatario.
   - Pestaña "Por bodega": selector de bodega.
   - Filtros por modelo, procedencia y estado. Solo el admin ve el costo y el margen.
4. **Venta / Consignación**
   - Elegir cliente: su nivel A/B/C pone el precio sugerido.
   - El precio se puede escribir a mano. Si queda bajo el mínimo, aparece en rojo "PÉRDIDA" (para el asistente: "bajo precio mínimo") **sin bloquear la venta**.
5. **Cartera**: lista de clientes con saldo y semáforo. Detalle por cliente con facturas, abonos y botón **Enviar estado de cuenta por WhatsApp** (enlace `wa.me` + PDF).
6. **Precios**: calculadora con tasa, flete, margen y nivel; lista de precios para compartir.
7. **Finanzas** (solo admin): cuentas, USDT, gastos por clase, cuentas por pagar, préstamos y plan de capital editable.
8. **Ajustes**:
   - Admin: bodegas, usuarios, parámetros, bitácora y respaldos.
   - Asistente: solo su perfil.

Semáforos:
- **Crédito**: verde menos de 15 días, amarillo de 15 a 29, rojo desde 30.
- **Consignación**: verde el día 0, amarillo el día 1, rojo desde el día 2.

En rojo solo se avisa; no se bloquea nada.

## 5. Notificaciones

- **Admin**:
  - Cada acción del asistente con la marca N crea una fila en `notificaciones` (`para` = admin, `visible = true`). La campana de la app muestra el contador; se actualiza cada 60 s mientras la app está abierta.
  - Además llega un correo con `MailApp.sendEmail`. La cuota de cuentas Gmail gratuitas es **100 destinatarios por día**. Para no gastarla, se envía un **resumen agrupado cada 15 minutos** con un activador por tiempo, y un correo inmediato solo para ventas bajo mínimo.
  - El admin puede apagar el correo en `parametros`.
- **Asistente ("silenciosa")**: se registra en `notificaciones` con `visible = false` para su correo. No ve banner, no recibe correo ni sonido. Solo la ve en "Mis movimientos" si la busca.
- No se usan notificaciones push nativas: requerirían un servidor y servicios aparte.

## 6. Respaldo, límites y despliegue

**Respaldo diario**:
- Activador por tiempo a las 2 a. m. que hace `DriveApp.getFileById(DB).makeCopy("JOTA_DB_aaaa-mm-dd", carpetaRespaldos)`.
- Retención: se conservan 30 copias diarias y la del día 1 de cada mes durante 12 meses; las demás se envían a la papelera.
- Una vez por semana también se exporta un .xlsx.
- El historial de versiones del propio Sheet es una red de seguridad adicional.

**Límites gratuitos (cuenta Gmail) que importan**:

| Límite | Valor |
|---|---|
| Tiempo por ejecución | 6 min |
| Tiempo total de activadores | 90 min/día |
| Llamadas a URL externas (UrlFetch) | 20.000/día. Se usan en el ingreso (la sesión queda en caché) y en la tasa, cada 15 minutos |
| Correos | 100 destinatarios/día |
| Ejecuciones simultáneas | unas 30 |
| Celdas por Sheet | 10 millones |
| Valor guardado en caché | 100 KB por llave, 6 h máximo |

El volumen de JOTA está muy por debajo de todo esto. Cada llamada tarda 1 a 3 s, lo cual es aceptable.

**Despliegue paso a paso para el dueño**:
1. Con la cuenta dueña de los datos, abrir el enlace "Crear copia" de la plantilla `JOTA_DB` (trae pestañas, encabezados y datos migrados).
2. En el Sheet: Extensiones → Apps Script. Pegar el código entregado y guardar.
3. Ejecutar la función `instalar()` una vez y aceptar los permisos. Esto crea la carpeta de respaldos, los activadores y los usuarios.
4. Implementar → Nueva implementación → Aplicación web. Ejecutar como **yo**; acceso **cualquier persona**. Copiar la URL `/exec`.
5. En console.cloud.google.com:
   - Crear un proyecto.
   - Configurar la pantalla de consentimiento como Externa, en Prueba, con los 2 correos como usuarios de prueba.
   - Crear credencial OAuth "Aplicación web" con origen `https://<usuario>.github.io`.
   - Copiar el ID de cliente.
6. En github.com: crear la cuenta y el repositorio `jota`. Subir los archivos de la PWA y editar `config.js` con la URL `/exec` y el ID de cliente. Activar Settings → Pages.
7. Pegar el ID de cliente también en la pestaña `parametros` (`oauth_client_id`).
8. Abrir `https://<usuario>.github.io/jota` en cada celular → "Agregar a pantalla de inicio". Entrar con cada correo y probar.
9. **Cada vez que cambie el código de Apps Script**: Implementar → Administrar implementaciones → editar → nueva versión. Así la URL no cambia.

## 7. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Alguien comparte el Sheet con el asistente por error | Revisión mensual de permisos en el Inicio del admin; la API no lo necesita compartido |
| El token o la sesión se filtran | La sesión dura 6 h sin uso y 14 h como máximo; el admin puede poner `activo = false`; bitácora con los intentos fallidos (máximo 20 cada 6 horas, para que nadie desde afuera llene la hoja) |
| Cambios simultáneos o filas desordenadas | LockService, IDs propios, la API nunca depende del orden de las filas |
| Edición manual del Sheet que rompe fórmulas | Los datos crudos no llevan fórmulas (la API calcula); encabezados protegidos; validaciones de datos |
| Latencia (1 a 3 s) y cuotas | Caché de catálogos en la PWA; resúmenes de correo agrupados |
| Google cambia algo de Apps Script, GIS o CORS | Arquitectura simple y documentada; respaldo .xlsx semanal para migrar si hace falta |
| Pérdida de la cuenta admin | Verificación en 2 pasos obligatoria y correo de recuperación; respaldos en el mismo Drive y una copia mensual descargada al PC |
| Repositorio público | Sin secretos en la PWA; toda la autorización está en el servidor |
| Cámara bloqueada o enfoque malo en algunos celulares | Entrada manual o lector Bluetooth; validación del IMEI de 15 dígitos (Luhn) o del número de serie |
| Migración con datos sucios | Se carga solo lo vivo a hoy más un resumen anual, con un reporte de excepciones (IMEI duplicados, fechas imposibles) para que el admin lo revise |
