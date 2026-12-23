# JOTA: servidor (Google Apps Script)

Web App sobre la hoja `JOTA_DB`. Acciones y formas de respuesta: `../docs/CONTRATO_FASE1.md` y `../docs/CONTRATO_FASE2.md`.

El dueño pega un solo archivo en el editor: `dist/JOTA_servidor.gs`, que se arma con `./armar_unico.sh`.

## Núcleo

| Archivo | Qué hace |
|---|---|
| `Config.gs` | Esquema de pestañas (`ESQUEMA`), prefijos de id, parámetros iniciales, llaves sensibles y versiones |
| `Codigo.gs` | `doGet`, `doPost`, tabla de acciones con roles. Para el asistente quita las llaves sensibles de toda respuesta |
| `Db.gs` | Lectura y escritura por encabezado, `siguienteId_` y `conLock_` (guarda todo junto al final o no guarda nada; si Google falla mientras escribe, lo que faltó lo termina la petición siguiente) |
| `Util.gs` | Errores, fechas de Bogotá, números y validación de lo que llega |
| `Auth.gs` | Ingreso con Google, lista de usuarios y sesión de 6 horas. Revisa `activo` en cada petición |
| `Dinero.gs` | Movimientos de caja, saldos, 4x1000, compras de USDT y gastos |
| `Costos.gs` | Pedidos, pagos a proveedores a distintas tasas, flete por equipo y costo de cada equipo |
| `VentasNucleo.gs` | Facturas, abonos y su aplicación (la factura más vieja primero), anulaciones y devoluciones |
| `PreciosNucleo.gs` | Márgenes (cliente, general, factura), redondeo, protección de ganancias y lista de precios |
| `Setup.gs` | `instalar()`, `setup()` y la actualización automática de la hoja al publicar una versión nueva |
| `Bitacora.gs`, `Notificaciones.gs`, `Respaldo.gs`, `Tasa.gs`, `Inventario.gs`, `Cartera.gs`, `Inicio.gs`, `Empresa.gs` | Lo que dice su nombre |

## Módulos

Cada uno expone sus acciones con una función `accionesNombre_()` que `Codigo.gs` busca por su nombre: `Terceros.gs`, `Precios.gs`, `Ventas.gs`, `Abonos.gs`, `Consignaciones.gs`, `Equipos.gs`, `Conteos.gs`, `Bancos.gs`, `Pedidos.gs`, `Gastos.gs`, `Prestamos.gs`, `Resumen.gs`, `Control.gs`, `Documentos.gs`, `Cobros.gs`, `Carga.gs` (el Excel de datos), `Buscar.gs` (el buscador de Inicio) y `Revision.gs` (si todo lo guardado cuadra). `PuestaAlDia.gs` no tiene acciones: arma lo que falta por completar y las alertas que usan `Inicio.gs` y `Resumen.gs`.

## Pruebas

```bash
cd apps-script
node --test test/*.test.js      # servidor
node test/ui.js                 # pantallas en un navegador real (node test/ui.js ventas: solo una)
```

Requieren Node 18 o superior. Los servicios de Google están simulados en `../simulador.js`, el mismo que usa el modo demostración.

`test/datos_reales.test.js` corre solo si existe la variable `JOTA_DATOS_REALES` con la ruta de los datos privados, que no están en el repositorio.

## Decisiones que conviene conocer

- **Actualización de la hoja.** La primera petición después de publicar una versión nueva guarda una copia, agrega las pestañas y columnas que falten al final y pone en formato texto los ids, IMEI, números y fechas. Nunca borra ni reordena.
- **Un guardado no se repite.** La app manda un número de operación (`op`); si el celular reintenta, el servidor devuelve la respuesta anterior.
- **Semáforos con "mayor o igual".** Crédito: amarillo desde el día 15, rojo desde el 30, contados desde la fecha de la factura. Consignación: amarillo desde el día 1, rojo desde el 2. Sin fecha queda en amarillo con "fecha por confirmar".
- **Aviso del asistente.** El administrador recibe una fila visible y un correo agrupado; el asistente no recibe nada. También llega lo que intenta y no se le permite: precios por debajo del mínimo y acciones que son solo del administrador.
- **`ip_aprox`** queda vacío: Apps Script no expone la IP.
- **Permiso `drive` completo.** `drive.file` no alcanza para copiar JOTA_DB, porque no la creó el script.
- **Correos.** No se escriben en el código: el primer administrador es la cuenta dueña de la hoja y los demás se agregan desde la app.

## Límites conocidos

- No hay pruebas contra Google real: los servicios están simulados, incluida la zona horaria (Bogotá, UTC−5 fija).
- Cada petición lee completas las pestañas que necesita. Con miles de filas va bien; con decenas de miles en `bitacora` conviene archivarla.
