# CLAUDE.md — JOTA

App web (PWA, JavaScript sin framework ni compilación) + backend Google Apps Script sobre la hoja `JOTA_DB`. Negocio: mayorista de equipos Apple que compra en USDT y vende a crédito.

## Reglas
- **Repositorio público: nada de datos reales.** Ni `.xlsx`, ni `.csv`, ni `demo-data.local.json`, ni nombres de clientes, totales o precios del negocio en pruebas o en `demo-data.json` (solo datos ficticios).
- **El dominio `davidpar146.github.io` lo comparten otras apps**: toda clave de `localStorage`/`sessionStorage`/IndexedDB y todo nombre de caché del service worker lleva el prefijo `jota_`. Rutas siempre relativas (`./`).
- **El asistente nunca ve costos** (costo_*, valores de compra en USDT, márgenes, ganancia, saldos de bancos, gastos). El filtro se hace en el servidor (`apps-script/`); la app tampoco los muestra. Los mensajes de error que le llegan al asistente tampoco los dejan ver. Los nombres de producto no llevan valores en USDT.
- El contrato entre app y servidor está en `docs/CONTRATO_FASE1.md` y `docs/CONTRATO_FASE2.md` (acciones, formas de respuesta, códigos de error). Cambiar uno exige cambiar el otro.
- Toda escritura del servidor va dentro de `conLock_` (todo o nada), deja bitácora y, si la hace el asistente, notificación al administrador. Nada se borra: se marca anulado.
- En Apps Script todas las funciones son globales: dos con el mismo nombre se pisan sin avisar. Las auxiliares de un módulo empiezan con el nombre del módulo.
- Textos de la interfaz en español claro, tratando de "usted"; semáforos siempre con texto, no solo color. Cada pantalla debe servir en un celular de 390 px y en computador.

## Cómo está armado
- Núcleo del servidor: `Db.gs` (hoja y bloqueo), `Dinero.gs` (caja, 4x1000, gastos), `Costos.gs` (pedidos, flete, costo por equipo), `VentasNucleo.gs` (facturas y abonos), `PreciosNucleo.gs` (márgenes y protección). Los módulos (`Ventas.gs`, `Abonos.gs`, `Pedidos.gs`…) solo exponen acciones.
- App: `screens.js` (inventario y recepción), `modulos/ui.js` (controles compartidos) y un archivo por módulo en `modulos/`.
- Google tarda 2 o 3 segundos en contestar. Al volver a una pantalla se ve lo último que contestó y, cuando llega lo de ahora, se pone al día sola (`seguirla` en `app.js`). Por eso cada pantalla nueva define `ctx.releer`, o `ctx.ponerAlDia` si en ella se arma algo; la ventana que no usa nada de la pantalla lleva `propia: true`, y la que le manda algo a un cliente, `aMano: true`. Las tarjetas con botones llevan `data-id` (las filas de `tabla` lo llevan solas): así la app no confunde los que dicen lo mismo.
- El modo demostración (`mock.js` + `simulador.js`) corre en el navegador **el servidor verdadero** (`apps-script/dist/JOTA_servidor.gs`) con `demo-data.json`: no hay respuestas simuladas que mantener.

## Probar
- Servidor: `cd apps-script && node --test test/*.test.js`.
- Pantallas en un navegador real: `node apps-script/test/ui.js` (o `node apps-script/test/ui.js ventas`). Usa los `.gs` sueltos y genera los datos de ejemplo al vuelo.
- Ver la app en demostración sin publicar: `node apps-script/test/servidor_demo.js 8801`.
- Con los datos reales (privados, fuera del repositorio): variable `JOTA_DATOS_REALES`.

## Antes de subir
1. Las dos pruebas de arriba.
2. Si cambió algún `.gs` o los datos de ejemplo: `./apps-script/armar_unico.sh` y `node apps-script/test/generar_demo.js` (regeneran el archivo único que el dueño pega en el editor y `demo-data.json`).
3. Subir la versión de `CACHE` en `sw.js`, `VERSION_APP` en `app.js` y `data-app-version` en `index.html` (el mismo número: con él la app sabe si la página abierta ya no es la publicada o quedó mezclada) y agregar a `ARCHIVOS` cualquier archivo nuevo de la app (menos `actualizar.html`, que debe salir siempre del sitio).
4. Si cambió el servidor, el dueño debe pegar `dist/JOTA_servidor.gs` y publicar una versión nueva: la app avisa mientras falte (`VERSION_API` en `Config.gs` y `VERSION_SERVIDOR` en `api.js`).
