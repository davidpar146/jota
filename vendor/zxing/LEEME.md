# Lector de códigos de barras (zxing-wasm 2.2.4)

Copia sin cambios de `zxing-wasm@2.2.4` (npm): `dist/iife/reader/index.js` → `zxing-reader.js` y `dist/reader/zxing_reader.wasm`.
Licencia MIT (ver `LICENSE`); el motor es zxing-cpp (Apache-2.0).
Se sirve desde la propia app para que leer no dependa de otro sitio. `scanner.js` lo carga solo al leer una foto o al abrir la cámara en un navegador que no trae lector propio, como el del iPhone.
