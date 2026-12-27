# JOTA · cómo está armada la app

PWA sin framework ni compilación. Se publica tal cual en GitHub Pages; todas las rutas son relativas.

## Verla sin publicar

```
node apps-script/test/servidor_demo.js 8801
```

Abra http://localhost:8801/. Con `API_URL` vacío en `config.js` la app entra en **modo demostración**: ejecuta en el navegador el servidor verdadero (los `.gs`) sobre hojas en memoria, con datos ficticios. Lo que usted cambie vive en `sessionStorage` y se borra con "Reiniciar datos de demostración".

En la versión publicada, la demostración usa `apps-script/dist/JOTA_servidor.gs` y `demo-data.json`, que se regeneran así:

```
./apps-script/armar_unico.sh && node apps-script/test/generar_demo.js
```

En `localhost` se puede probar con datos reales si existe `demo-data.local.json`, un archivo privado que **nunca** se sube.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html`, `styles.css` | Estructura y estilos. Cada módulo tiene su bloque marcado en `styles.css` |
| `config.js` | `API_URL` (dirección `/exec` del servidor) y `OAUTH_CLIENT_ID` |
| `util.js` (`U`) | Ayudas: crear elementos sin riesgo, formatos, fechas, IMEI, ventanas |
| `api.js` (`API`) | Llamadas al servidor: tiempo límite, un reintento, número de operación para no guardar dos veces y lo último que contestó cada lista (solo en la memoria de la pestaña) |
| `menu.js` | Menú radial y las opciones de cada rol. Solo la sección abierta se llena de su color, unida a sus opciones; la pantalla donde está va oscura, con «Está aquí» |
| `app.js` | Ingreso, encabezado, rutas (`#seccion/opcion?parametros`), campana de avisos, aviso de versión nueva y lo de antes a la vista mientras llega lo de ahora (`seguirla`) |
| `screens.js` (`Pantallas`) | Inventario, traslados, recepción, bodegas, bitácora y piezas comunes (tablas, tarjetas) |
| `modulos/ui.js` (`UI`) | Controles compartidos: cliente, medio de pago, pagos, margen, periodo, selector de equipos, botón de guardar |
| `modulos/*.js` | Un archivo por módulo: ventas, cartera, consignacion, clientes, precios, equipos, compras, bancos, gastos, plan, resumen, control, cargar (el Excel de datos), ayuda, documentos |
| `scanner.js`, `vendor/` | Cámara y lectura de etiquetas; librerías que se cargan solo cuando hacen falta |
| `xlsx.js` | Escribir y leer Excel |
| `mock.js`, `simulador.js` | Modo demostración |
| `sw.js` | Pide siempre la versión publicada y guarda una copia de los archivos para un corte breve de internet o cuando está muy lento; en ese caso `app.js` avisa y la actualiza. Nunca guarda datos |
| `actualizar.html` | Enlace para un equipo que sigue abriendo una versión anterior: baja la publicada y abre la pantalla que diga el enlace (`actualizar.html#control/cargar`). No va en `ARCHIVOS` de `sw.js`: así nunca sale de la copia vieja |

## Reglas

- El dominio `davidpar146.github.io` lo comparten otras apps: todo lo que se guarda en el navegador lleva el prefijo `jota_`.
- El asistente nunca recibe costos: el servidor no los envía y la app no los pinta.
- Llamadas al servidor: `POST` con `Content-Type: text/plain`, para que el navegador no pida permiso previo (Apps Script no lo soporta).
