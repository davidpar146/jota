# JOTA

Control de inventario y cartera de JOTA (mayorista de equipos Apple). App web instalable (PWA) que habla con un Web App de Google Apps Script sobre la hoja privada `JOTA_DB`.

- **La app:** archivos de la raíz (`index.html`, `*.js`, `styles.css`). Se publica con GitHub Pages en https://davidpar146.github.io/jota/. Sin `config.js` lleno abre en **modo demostración** con datos ficticios.
- **El servidor:** `apps-script/` (se pega en el editor de Apps Script de la hoja). Pruebas: `cd apps-script && node --test test/*.test.js`.
- **Instalación paso a paso:** `GUIA_INSTALACION.md`.
- **Diseño técnico:** `docs/`.

**Importante:** el repositorio es público. Nunca suba datos reales (`.xlsx`, `.csv`, `demo-data.local.json`); los datos viven solo en la hoja `JOTA_DB` del Drive.
