# JOTA fase 1: backend (Google Apps Script)

API del Web App sobre la hoja `JOTA_DB`. Sigue `../docs/CONTRATO_FASE1.md`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `appsscript.json` | Zona America/Bogota, V8, Web App (ejecuta como quien implementa, acceso "cualquier persona") y permisos. |
| `Config.gs` | `SPREADSHEET_ID` opcional, esquema de pestañas y encabezados, prefijos de id, parámetros y usuarios iniciales, llaves sensibles. |
| `Util.gs` | Errores `{code}`, fechas ISO (hora de Bogotá), días transcurridos, números, textos y el filtro `quitarSensibles_`. |
| `Db.gs` | Lectura y escritura por encabezado, caché por petición, `siguienteId_` (contadores) y `conLock_` (LockService). |
| `Codigo.gs` | `doGet`, `doPost`, tabla de acciones con roles y enrutador. Para el asistente, quita las llaves sensibles de toda respuesta. |
| `Auth.gs` | `login` (tokeninfo: aud, iss, exp, email_verified, lista blanca) y sesión de 6 h en CacheService. Revisa `activo` en cada llamada. |
| `Inventario.gs` | Bodegas (listar, crear, eliminar), equipos (listar, buscar IMEI), `recibirEquipo` y `trasladarEquipo`. |
| `Cartera.gs` | Terceros, cartera y consignación de solo lectura, con semáforos. |
| `Inicio.gs` | KPIs, alertas y unidades por bodega según el rol. |
| `Notificaciones.gs` | Avisos cuando escribe el asistente, campana del admin, `marcarLeidas` y `enviarCorreoAvisos` (activador de 15 min). |
| `Bitacora.gs` | `registrarBitacora_` (antes y después) y `getBitacora` con un detalle legible. |
| `Respaldo.gs` | `respaldoDiario` (activador de las 2 a. m.) con retención de 30 copias diarias más 12 mensuales. |
| `Setup.gs` | `setup()`, `instalarActivadores()` e `instalar()`, que hace las dos cosas y crea la carpeta de respaldos. |
| `test/` | Arnés Node con simulaciones de los servicios de Google y las pruebas. |

## Pruebas

```bash
cd apps-script
node --test test/*.test.js
```

Requieren Node 18 o superior y no tienen dependencias.

`test/datos_reales.test.js` usa `test/fixtures/jota_db_inicial.json`. Para regenerarlo desde la carga (requiere openpyxl):

```bash
python3 test/exportar_fixture.py
```

## Instalación (resumen)

1. Abrir JOTA_DB → Extensiones → Apps Script.
2. Pegar los `.gs` y el `appsscript.json` (activar "Mostrar el archivo de manifiesto" en la configuración).
3. Ejecutar `instalar()` y aceptar los permisos.
4. Implementar como aplicación web.

## Decisiones

- **Semáforo con "≥":** crédito verde de 0 a 14 días, amarillo de 15 a 29 y rojo desde 30. Consignación verde el día 0, amarillo el 1 y rojo desde el 2. Los días se cuentan desde `ventas.fecha` (no desde `vence`) y desde `fecha_entrega`. Sin fecha válida queda en amarillo con "fecha por confirmar".
- **Cartera:** ventas con `saldo > 0` que no estén anuladas ni pagadas y cuyo tipo no sea consignación. `abonado` = `total_cop − saldo`.
- **Consignación:** solo `estado = en_consignacion`. `abonado` = `abonado_migrado` + lo abonado a la venta enlazada (`venta_id`), si la hay. Por eso `consignaciones` lleva al final `abonado_migrado`, `nota` y `origen_migracion`, como en la carga.
- **"Inventario a costo"** (KPI del admin): suma `costo_total` de los equipos disponibles o en reparación en bodegas propias. Incluye reparaciones. Lo consignado va aparte en "En consignación" (saldo por cobrar). `porBodega` sí muestra también las bodegas de consignación.
- **Ids:** si `contador_<PREFIJO>` es mayor que 0 se usa ese valor; si es 0 o no existe, se parte del mayor id de la pestaña. Se agregan los prefijos `PS` (préstamos) y `PL` (plan de capital).
- **`recibirEquipo`:**
  - Busca el producto por texto, capacidad y color, y si no existe lo crea (queda en la bitácora).
  - La procedencia es libre pero obligatoria, y se guarda en minúsculas.
  - El IMEI o serie se normaliza: sin espacios ni guiones, en mayúsculas, de 6 a 20 caracteres. No se valida Luhn, para aceptar series.
  - Si el asistente envía un costo distinto de 0, responde `FORBIDDEN`.
  - No se recibe en bodegas de consignación.
- **`trasladarEquipo`:**
  - Solo mueve equipos disponibles o en reparación, y solo hacia bodegas propias.
  - Llevar un equipo a consignación será "Entregar en consignación" en la fase 2, porque debe crear la fila en `consignaciones`.
- **`listarBodegas`:** solo las activas, salvo que se envíe `{incluirInactivas:true}`.
- **`listarEquipos`:**
  - Sin `estado` devuelve el inventario vivo (disponible, consignado y reparación). `estado:"todos"` devuelve todo.
  - Cada equipo trae además `nota` y `color`; si el producto no tiene color, se toma de la nota ("color NEGRA; …").
- **Campos extra que no rompen el contrato:**
  - `getInicio.kpis[].formato` (`cop` o `num`) y `porBodega[].tipo`.
  - `getBitacora` trae `id`, `antes_json` y `despues_json` además de `detalle`.
  - `getNotificaciones` trae `ref_tipo` y `ref_id`.
- **Aviso del asistente:**
  - El admin recibe una fila visible.
  - El asistente recibe una copia con `visible=FALSE`, `leida=TRUE` y `enviada=TRUE`, para que nunca se le envíe un correo.
  - `correo_avisos=FALSE` apaga el correo; los avisos se marcan como enviados igual.
- **`marcarLeidas`** también deja una fila en la bitácora, porque toda escritura la deja.
- **`ip_aprox`** queda vacío: Apps Script no expone la IP del cliente.
- **Permiso `drive` completo:** `drive.file` no alcanza para abrir el archivo JOTA_DB, que no lo creó el script, ni para buscar la carpeta por nombre. Esto no se pudo verificar en vivo.
- **`setup()`:**
  - Nunca borra datos.
  - Si a una pestaña le faltan columnas, las agrega al final. Las columnas extra se dejan.
  - Agrega las claves de `parametros` que falten, sin tocar las existentes.
  - Siembra `usuarios` solo si está vacía.
  - Pone en formato texto las columnas de id, IMEI, serie, número y fechas, para que Sheets no las convierta.

## Límites conocidos

- No hay pruebas contra Google real: los servicios están simulados, incluida la zona horaria (Bogotá, UTC−5 fija).
- El respaldo semanal en .xlsx de la arquitectura no está incluido en la fase 1.
- Cada petición lee las pestañas completas. Con el volumen actual (cientos de equipos) no hay problema; con decenas de miles de filas en la bitácora conviene archivarla.
