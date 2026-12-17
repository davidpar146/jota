# CLAUDE.md — JOTA

App web (PWA, JavaScript sin framework ni compilación) + backend Google Apps Script sobre la hoja `JOTA_DB`.

## Reglas
- **Repositorio público: nada de datos reales.** Ni `.xlsx`, ni `.csv`, ni `demo-data.local.json`, ni nombres de clientes en pruebas o en `demo-data.json` (solo datos ficticios).
- **Mismo dominio que Skadii e imax-cali** (`davidpar146.github.io`): toda clave de `localStorage`/`sessionStorage`/IndexedDB y todo nombre de caché del service worker lleva el prefijo `jota_`. Rutas siempre relativas (`./`).
- **El asistente nunca ve costos** (costo_*, USDT, márgenes, cuentas). El filtro se hace en el servidor (`apps-script/`); la app tampoco los muestra. Los nombres de producto no llevan valores en USDT.
- El contrato entre app y servidor está en `docs/CONTRATO_FASE1.md` (acciones, formas de respuesta, códigos de error). Cambiar uno exige cambiar el otro y `mock.js` (modo demostración).
- Toda escritura del servidor va con `LockService`, deja bitácora y, si la hace el asistente, notificación al administrador.
- Antes de subir: `cd apps-script && node --test test/*.test.js`, y si cambió algún `.gs`, `./apps-script/armar_unico.sh` para regenerar `apps-script/dist/JOTA_servidor.gs` (el archivo único que el dueño pega en el editor).
- Textos de la interfaz en español; semáforos siempre con texto, no solo color.
