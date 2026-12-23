# JOTA

Inventario, ventas, cartera, compras en USDT y finanzas de un mayorista de equipos Apple. App web instalable (PWA) que habla con un servidor de Google Apps Script sobre una hoja privada.

- **La app:** archivos de la raíz y `modulos/`. Se publica con GitHub Pages en https://davidpar146.github.io/jota/. Sin `API_URL` en `config.js` abre en **modo demostración** con datos ficticios.
- **El servidor:** `apps-script/`. El archivo que se pega en el editor es `apps-script/dist/JOTA_servidor.gs`.
- **Instalar y actualizar:** `GUIA_INSTALACION.md`.
- **Para desarrollar:** `CLAUDE.md` (reglas y pruebas), `README_WEB.md` (cómo está armada la app) y `docs/` (contratos entre app y servidor).

**Importante:** el repositorio es público. Nunca suba datos reales ni correos de las personas; los datos viven solo en la hoja del dueño.
