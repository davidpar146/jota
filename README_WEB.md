# JOTA · app web (fase 1)

PWA sin framework ni compilación. Se publica tal cual en GitHub Pages (`https://davidpar146.github.io/jota/`). Todas las rutas son relativas.

## Probar en modo demostración

Si `API_URL` está vacío en `config.js`, la app usa un backend simulado en memoria (`mock.js`). Ese simulador responde todas las acciones del contrato de la fase 1, incluidos los errores `AUTH`, `FORBIDDEN`, `VALIDATION` y `CONFLICT`. En lugar del botón de Google aparecen dos botones: **Entrar como Administrador** y **Entrar como Asistente**.

```
cd jota   # la raíz del repositorio
python3 -m http.server 8000
# abrir http://localhost:8000/
```

- **Datos de la demostración:**
  - En `localhost`, primero se intenta cargar `demo-data.local.json`, que trae los datos reales. Lo genera el script de carga (no está en el repositorio) y **nunca se sube a GitHub** (está en `.gitignore`).
  - Si ese archivo no está, o si la app no corre en `localhost`, se carga `demo-data.json`, que trae datos **ficticios** y sí se puede publicar.
- Los cambios hechos en la demostración viven en `sessionStorage`, bajo `jota_demo_estado`. El botón "Reiniciar datos de demostración" de la pantalla de ingreso los borra.
- La cámara solo funciona con `https` o en `localhost`. El escaneo usa `BarcodeDetector` y, si el navegador no lo tiene, carga `@zxing/browser` desde jsDelivr. Siempre se puede escribir el IMEI a mano o usar un lector USB/Bluetooth: el lector escribe el código y "Enter" lo registra.

### Forma de `demo-data.json` / `demo-data.local.json`

```json
{
  "_nota": "texto libre", "generado": "2026-12-16",
  "bodegas":   [{"id":"BO-000001","nombre":"BODEGA IMAX","tipo":"propia|consignacion","tercero_id":"","activa":true}],
  "equipos":   [{"id":"EQ-000001","imei":"35…","producto":"IPHONE 17 PRO MAX 256GB","procedencia":"nuevo|usado|semi|retoma",
                 "bateria_pct":100,"bodega_id":"BO-000001","estado":"disponible|consignado|reparacion|vendido|anulado",
                 "fecha_ingreso":"2026-12-01","costo_total":4950000,"proveedor_id":"TE-000006","nota":""}],
  "terceros":  [{"id":"TE-000001","nombre":"…","tipo":"cliente,socio","nivel_precio":"A|B|C|SOCIO","ciudad":""}],
  "cartera":   [/* exactamente la salida de getCartera */],
  "consignaciones": [/* exactamente la salida de getConsignaciones */],
  "movimientos": [{"equipo_id":"EQ-000001","fecha":"2026-12-01 10:00","tipo":"ingreso|traslado|consigna|devolución","origen":"","destino":"BODEGA IMAX","usuario":"…"}]
}
```

`movimientos` es opcional. El simulador también acepta `estado: "en_reparacion"` y `tipo: "bodega"`, y los normaliza.

## Configurar el servidor real

Edite `config.js`:

```js
window.JOTA_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/XXXX/exec',   // URL /exec del Web App
  OAUTH_CLIENT_ID: 'NNNN.apps.googleusercontent.com'          // ID de cliente OAuth "Aplicación web"
};
```

- **Ingreso:** con `OAUTH_CLIENT_ID` aparece el botón "Acceder con Google" (Google Identity Services). El ID token se envía en `login` y la sesión que responde el servidor se guarda en `sessionStorage` (`jota_sesion`).
- **Llamadas al servidor:** todas son `POST` con `Content-Type: text/plain;charset=utf-8`, así que no hay preflight CORS. Si la respuesta trae `code: "AUTH"`, la app vuelve a la pantalla de ingreso.
- **En Google Cloud:** el origen autorizado debe ser `https://davidpar146.github.io`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html`, `styles.css` | Estructura y estilos (Inter, tarjetas blancas, chips de semáforo con texto) |
| `config.js` | `API_URL` y `OAUTH_CLIENT_ID` |
| `util.js` | Ayudas (DOM seguro, formatos, validación IMEI/Luhn, diálogos) |
| `api.js` | Transporte al Web App o al simulador |
| `mock.js` | Backend simulado del modo demostración |
| `scanner.js` | Cámara: `BarcodeDetector` o ZXing bajo demanda |
| `menu.js` | Menú radial en árbol (secciones, opciones, "Próximamente") |
| `screens.js` | Pantallas de la fase 1 |
| `app.js` | Ingreso, encabezado, rutas (`#seccion/opcion`), campana |
| `sw.js` | Guarda solo los archivos estáticos (caché `jota_static_v1`). Nunca guarda la API ni los `demo-data*.json` |
| `manifest.webmanifest`, `icons/` | Instalación como app (`start_url` y `scope` = `./`) |

El dominio `davidpar146.github.io` lo comparten otras apps. Por eso todo lo que se guarda en el navegador lleva el prefijo `jota_`.

## Notas de seguridad

- El asistente nunca ve costos:
  - El servidor no los envía.
  - La app tampoco pinta columnas ni campos de costo para ese rol.
- El repositorio es público: no hay secretos en el código, y los datos reales solo están en `demo-data.local.json`, que no se sube.
