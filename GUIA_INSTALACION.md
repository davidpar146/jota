# JOTA: guía de instalación paso a paso

Esta guía es para el dueño de JOTA. No hace falta saber programar: siga los pasos en orden, copiando y pegando. En cada paso se explica **qué** hacer y **por qué**. Así, si una pantalla de Google o GitHub cambia de lugar, usted sabrá qué está buscando.

**Tiempo estimado:** alrededor de 1 hora.

**Qué necesita:**

- Un computador con Chrome.
- La cuenta de Google **imaxxcell880@gmail.com**. Con ella se crean la hoja y el Apps Script: será la dueña de los datos.
- La cuenta de GitHub **davidpar146**, la misma de Skadii e IMAX Cali.
- Acceso al proyecto de Google Cloud donde está el ID de cliente que ya usa IMAX.
- La carpeta `app/` que le entregamos:
  - `carga/`: datos iniciales y esta guía.
  - `apps-script/`: el "cerebro" que corre en Google.
  - `web/`: la app.
- El celular del asistente (cfcordoba15@gmail.com) para la prueba final.

> **Nota importante sobre las cuentas.** El código de la app vive en GitHub, en la cuenta **davidpar146**. Pero la hoja **JOTA_DB** y el **Apps Script** deben crearse con la cuenta de Google **imaxxcell880@gmail.com**.
>
> ¿Por qué? El Apps Script corre "como su dueño". Si lo crea con otra cuenta, los datos, los respaldos y los correos de aviso quedarían en esa otra cuenta.

## Cómo funciona, en una frase

La app es solo la "pantalla". Le pide los datos al cerebro (Apps Script), que es el único que abre la hoja **JOTA_DB**, verifica quién es usted y decide qué puede ver cada usuario. Por eso la hoja no se comparte con nadie, ni siquiera con el asistente.

```
Celular / PC (davidpar146.github.io/jota)  ──►  Apps Script (corre como imaxxcell880)  ──►  Hoja JOTA_DB (privada)
```

> **Advertencia: el código es público, los datos no.**
>
> GitHub Pages gratis exige que el repositorio sea público. Cualquiera puede leer el código de la app, y eso está bien: no trae claves ni datos. Los datos (clientes, costos, cartera) viven **solo** en JOTA_DB, en el Drive de imaxxcell880@gmail.com.
>
> - **Nunca** suba a GitHub `JOTA_DB_inicial.xlsx`, ningún `.csv` ni `web/demo-data.local.json`. Este último trae sus datos reales para probar la app en un computador y está excluido del repositorio.
> - **Una vez al mes**, abra JOTA_DB, pulse **Compartir** y confirme que solo aparece usted.

---

## Paso 1. Subir la base de datos a Drive y convertirla en hoja de Google

1. Entre a [drive.google.com](https://drive.google.com) con **imaxxcell880@gmail.com**.
2. Pulse **Nuevo → Subir archivo** y elija `JOTA_DB_inicial.xlsx`, el archivo que le entregó el director (no está en GitHub porque trae sus datos).
3. Haga doble clic en el archivo. Se abre en "vista de Excel", con la etiqueta **.XLSX** junto al nombre.
4. Vaya a **Archivo → Guardar como Hojas de cálculo de Google**. Se abre una copia ya convertida.
5. En esa copia, haga clic en el nombre (arriba a la izquierda) y cámbielo a **`JOTA_DB`**.
6. **No la comparta con nadie.**
7. En Drive, mande a la papelera el `JOTA_DB_inicial.xlsx` subido. Guarde una copia en su PC.

**¿Por qué?**

- Apps Script solo trabaja con hojas de Google, no con archivos de Excel.
- Borrar el .xlsx evita tener dos versiones de los datos y trabajar en la equivocada.

**Qué debe ver:**

- 25 pestañas: usuarios, parametros, terceros, bodegas, productos, equipos, ventas, etc. Varias están vacías, solo con encabezados. Es normal: se llenan en las fases 2 a 4.
- En `equipos`, la columna `imei` debe mostrar los 15 dígitos completos (por ejemplo `354331121070180`), no `3,54E+14`. El archivo trae esas columnas en formato texto justamente para eso.

> No edite a mano la fila 1 (encabezados) ni las columnas `id`. La app busca las columnas por su nombre, y los ids son la "cédula" de cada registro.

## Paso 2. Pegar el código de Apps Script en la hoja

1. Con JOTA_DB abierta (cuenta imaxxcell880), vaya a **Extensiones → Apps Script**. Póngale al proyecto el nombre **JOTA API**.
2. Pegue cada archivo `.gs` de la carpeta `apps-script/` del repositorio:
   1. En el editor, pulse **+ → Secuencia de comandos** y póngale el mismo nombre, sin `.gs`.
   2. Abra el archivo en su PC con el Bloc de notas, copie **todo** y péguelo, reemplazando lo que traiga.
   3. El `Código.gs` que viene por defecto: bórrelo, o pegue en él el contenido de `Codigo.gs`.
3. Pegue el manifiesto:
   1. Vaya a **Configuración del proyecto** (el engranaje).
   2. Marque **"Mostrar el archivo de manifiesto appsscript.json en el editor"**.
   3. En el editor, abra `appsscript.json` y reemplace su contenido con el de `apps-script/appsscript.json`.
4. En **Configuración del proyecto**, ponga la zona horaria en **(GMT-05:00) Bogotá**.
5. Guarde con Ctrl+S.

**No pegue** la carpeta `test/`. Son pruebas para un computador de desarrollo.

**¿Por qué así?**

- Si el script se crea desde la hoja, queda "pegado" a ella y no hay que escribir el ID de la hoja en ningún lado.
- El manifiesto le dice a Google qué permisos necesita el script y en qué zona horaria trabaja. Eso importa para que los semáforos cuenten bien los días.

**Opcional, para quien use la terminal:** `npm install -g @google/clasp`, luego `clasp login` con imaxxcell880, `clasp clone <ID del script>`, copiar los archivos (sin `test/`) y `clasp push`.

## Paso 3. Ejecutar `setup()` y aceptar los permisos

1. En la lista desplegable de arriba, elija **`setup`** y pulse **Ejecutar**.
2. Pulse **Revisar permisos** y elija imaxxcell880@gmail.com.
3. Aparecerá la pantalla **"Google no ha verificado esta app"**. Pulse **Configuración avanzada → Ir a JOTA API (no seguro) → Permitir**.
4. Espere a que el registro diga **"Ejecución completada"**.

**¿Por qué sale esa advertencia y por qué es seguro aquí?**

- Google la muestra con cualquier script que no haya pasado su revisión comercial. Esa revisión es para apps que se ofrecen al público.
- Este script lo pegó usted, corre en **su** cuenta y solo toca **su** hoja, su carpeta de respaldos y su correo.
- Los permisos sirven para lo siguiente:
  - leer y escribir la hoja;
  - crear la carpeta de respaldos;
  - enviarle el correo de avisos;
  - validar el ingreso con Google.

**Qué hace `setup()`:**

- Verifica que estén las 25 pestañas con sus encabezados y crea las que falten.
- Llena `parametros` y `usuarios` solo si estuvieran vacíos.
- Con el archivo que usted subió, en la práctica solo verifica, porque los datos ya vienen cargados.

## Paso 4. Revisar el ID de cliente de Google que ya tiene (el de IMAX)

No hay que crear un proyecto nuevo. Se reutiliza el ID de cliente que ya usa IMAX, porque autoriza el mismo origen `https://davidpar146.github.io`.

1. Entre a [console.cloud.google.com](https://console.cloud.google.com) y elija, en el selector de arriba, **el proyecto donde está el ID de cliente de IMAX**.
2. Revise los usuarios autorizados. Vaya a **APIs y servicios → Pantalla de consentimiento de OAuth**. En algunas cuentas se llama **Google Auth Platform → Público**.
   - Si dice **"En producción"**, no hay que hacer nada.
   - Si dice **"Prueba"**, en **Usuarios de prueba** deben estar `imaxxcell880@gmail.com`, `davidpar146@gmail.com` y `cfcordoba15@gmail.com`. Agregue el que falte.
3. Revise el origen. Vaya a **APIs y servicios → Credenciales** (o **Clientes**) y abra el ID de cliente de tipo "Aplicación web". En **Orígenes de JavaScript autorizados** debe seguir estando `https://davidpar146.github.io`, sin barra final y sin `/jota`. No lo cambie: de él dependen también sus otras apps.
4. Copie el **ID de cliente** (termina en `.apps.googleusercontent.com`). Péguelo en la hoja JOTA_DB: pestaña `parametros`, fila `oauth_client_id`, columna `valor`.
   - En `web/config.js` lo pone el director del proyecto; usted no tiene que editarlo.
   - No hace falta el "secreto del cliente"; no se usa.

**¿Por qué?**

- La app le pide a Google una credencial que dice "esta persona es fulano@gmail.com".
- El cerebro revisa dos cosas:
  - que la credencial venga de **ese** ID de cliente, que es el valor que usted pegó en `parametros`;
  - que el correo esté en la pestaña `usuarios` con `activo` = TRUE.
- Como el origen es el dominio completo `davidpar146.github.io`, un mismo ID sirve para Skadii, IMAX y JOTA.
- El ID de cliente no es una clave secreta. Aun así, no hace falta escribirlo en ningún otro documento.

## Paso 5. Publicar el cerebro como aplicación web

1. En el editor de Apps Script, vaya a **Implementar → Nueva implementación**. En el engranaje, elija **Aplicación web**.
2. Configúrela así:
   - Descripción: `fase 1`
   - **Ejecutar como: Yo (imaxxcell880@gmail.com)**
   - **Quién tiene acceso: Cualquier persona** (no "Cualquier persona con cuenta de Google")
3. Pulse **Implementar** y acepte los permisos si los vuelve a pedir.
4. Copie la **URL de la aplicación web**, la que termina en **`/exec`**, y envíesela al director para que la ponga en `web/config.js` (`API_URL`).

**¿Por qué "Yo" y "Cualquier persona"?**

- **"Yo":** el script abre la hoja con su permiso. Así la hoja nunca se comparte con el asistente, y él solo recibe lo que el script le muestra: nunca costos, utilidades ni bancos.
- **"Cualquier persona":** es un requisito técnico. Con la otra opción, el navegador bloquea la conexión entre GitHub Pages y Google.
- Eso no deja la app abierta: toda petición sin sesión válida de uno de los dos correos se rechaza y queda en la bitácora.

## Paso 6. Ejecutar `instalarActivadores()`

1. En el editor, elija **`instalarActivadores`** y pulse **Ejecutar**.
2. En **Activadores** (el reloj, a la izquierda) deben aparecer dos:
   - el correo de avisos, cada 15 minutos;
   - el respaldo diario, entre las 2 y las 3 a. m.

**¿Por qué?** Son tareas automáticas que corren sin abrir la app:

- **Correo de avisos:** un solo correo cada 15 minutos con lo que hizo el asistente. Así no se gasta el límite gratuito de 100 correos al día.
- **Respaldo diario:** una copia en la carpeta `JOTA_RESPALDOS` de su Drive. Se guardan 30 copias diarias y la del día 1 de cada mes durante un año.

Si la ejecuta otra vez, reemplaza los activadores anteriores; no los duplica.

## Paso 7. Publicar la app en GitHub Pages (cuenta davidpar146)

1. **Haga público el repositorio.** El repositorio **`jota`** ya existe en la cuenta **davidpar146**. Vaya a **Settings → General**, baje a **Danger Zone → Change visibility → Change to public** y confirme. GitHub Pages gratis solo publica repositorios públicos, igual que Skadii e imax-cali.
2. **Los archivos.** El director ya subió el código: la app queda en la raíz del repositorio y el servidor en `apps-script/`. El repositorio excluye `demo-data.local.json` (que trae sus datos reales), así que nunca se publica.
3. **Active Pages.** En el repositorio, vaya a **Settings → Pages**. En "Build and deployment", elija Source: **Deploy from a branch**, Branch: **main**, carpeta **/ (root)**, y pulse **Save**.
4. **Abra la app.** Espere 1 o 2 minutos y abra **https://davidpar146.github.io/jota/**.

**¿Por qué GitHub Pages?**

- Es un hosting gratuito con candado HTTPS. Usted ya lo usa en sus otras dos apps.
- La cámara del celular y "Agregar a pantalla de inicio" solo funcionan en páginas HTTPS.

## Paso 8. Instalar la app en el celular y en el PC

- **Android (Chrome):** abra https://davidpar146.github.io/jota/ y pulse el menú **⋮ → Instalar app** (o **Agregar a pantalla de inicio**).
- **iPhone (Safari):** abra la dirección y pulse **Compartir** (cuadro con flecha) **→ Agregar a pantalla de inicio**.
- **PC (Chrome o Edge):** abra la dirección y pulse el ícono **Instalar** de la barra de direcciones, o vaya al menú → **Instalar JOTA**.

La primera vez que use el escáner, el navegador pide permiso para la cámara: pulse **Permitir**.

**¿Por qué?**

- La app abre a pantalla completa, con su ícono, sin pasar por ninguna tienda, y se actualiza sola.
- Necesita internet siempre, porque los datos viven en Google.

## Paso 9. Primera prueba con los dos usuarios

| # | Quién | Qué hacer | Qué debe pasar |
|---|---|---|---|
| 1 | Administrador | Entrar con imaxxcell880@gmail.com (o davidpar146@gmail.com, también administrador) | Ve el Inicio con montos: inventario a costo ~$448 M, cartera ~$1.740 M |
| 2 | Administrador | Inventario → General y Por bodega | BODEGA IMAX con 228 equipos, BODEGA UNICENTRO vacía y los consignatarios con sus equipos |
| 3 | Administrador | Buscar un IMEI conocido | Ficha del equipo, con costo |
| 4 | Asistente | Entrar con cfcordoba15@gmail.com en su celular | Entra **sin** ver costos ni utilidades |
| 5 | Asistente | Trasladar un equipo de BODEGA IMAX a BODEGA UNICENTRO | El equipo cambia de bodega |
| 6 | Administrador | Mirar la campana | Aparece el aviso del traslado |
| 7 | Administrador | Esperar hasta 15 minutos | Llega el correo de resumen |
| 8 | Administrador | Ajustes → Bitácora | Se ve el traslado con quién, cuándo y el antes y el después |
| 9 | Otra persona | Intentar entrar con otro correo | Google o la app lo rechazan |
| 10 | Administrador | Al día siguiente, abrir Drive → `JOTA_RESPALDOS` | Hay una copia `JOTA_DB_aaaa-mm-dd` |

Si el traslado era solo de prueba, devuelva el equipo. Ese movimiento también queda registrado.

## Cómo actualizar después

**Código nuevo del cerebro (`apps-script/`):**

1. Pegue los archivos cambiados (como en el paso 2) y guarde.
2. Si la entrega lo indica, ejecute `setup()`. Solo agrega lo que falta; no borra datos.
3. Vaya a **Implementar → Administrar implementaciones → lápiz → Versión: Nueva versión → Implementar**.

*¿Por qué?* Con "Nueva implementación" la URL `/exec` cambiaría y habría que editar `config.js`. Así se mantiene.

**App nueva (`web/`):**

- La sube el director al repositorio `jota`; en 1 o 2 minutos queda publicada.
- En el celular, cierre la app del todo y ábrala de nuevo para que tome la versión nueva.

**Reglas que puede cambiar sin tocar código:** en la pestaña `parametros` puede ajustar:

- los días del semáforo;
- la tasa del día;
- el correo que recibe los avisos;
- `correo_avisos` = FALSE, para apagar el correo.

## Si algo falla

| Lo que ve | Causa probable | Qué hacer |
|---|---|---|
| "Google no ha verificado esta app" | Es normal en scripts propios | Configuración avanzada → Ir a JOTA API → Permitir (paso 3) |
| Al entrar: "Error 400: origin_mismatch" | El origen autorizado no es `https://davidpar146.github.io` | Revíselo en Credenciales (paso 4) y espere 5 minutos |
| Al entrar: "Error 403: access_denied" o "app en fase de prueba" | Ese correo no está en Usuarios de prueba | Agréguelo (paso 4) |
| La app dice "No autorizado" o pide el ingreso una y otra vez | El correo no está en `usuarios`, tiene `activo` = FALSE, o falta o está mal `oauth_client_id` en `parametros` | Revise esas dos pestañas |
| "No se pudo conectar" o la app queda cargando | La URL de `config.js` está mal, se usó la URL `/dev`, o el acceso no es "Cualquier persona" | Repita el paso 5 y envíe al director la URL `/exec` correcta |
| La app muestra datos de ejemplo | `API_URL` está vacía: la app quedó en modo demostración | El director debe poner la URL `/exec` en `config.js` |
| Cambié el código del cerebro y no se nota | No se publicó una versión nueva | Administrar implementaciones → Nueva versión |
| No llegan correos | No se ejecutó `instalarActivadores()`, `correo_avisos` = FALSE o se agotaron los 100 correos del día | Revise Activadores y `parametros`. La campana funciona igual |
| No hay copia en `JOTA_RESPALDOS` | Faltan activadores o permisos | Ejecute `instalarActivadores()` y acepte |
| La cámara no abre | El permiso de cámara está negado | En el navegador: candado → Permisos → Cámara → Permitir. También puede escribir el IMEI o usar un lector USB o Bluetooth |
| Un IMEI aparece como `3,54E+14` en la hoja | Alguien lo escribió a mano en la hoja | Seleccione la columna → Formato → Número → **Texto sin formato** y vuelva a escribirlo. Mejor: registre siempre desde la app |
| `setup()` avisa de encabezados distintos | Alguien cambió la fila 1 | Use Archivo → Historial de versiones para deshacer |
| "Servicio invocado demasiadas veces" | Se superó una cuota gratuita del día | Espere al día siguiente; si se repite, avísenos |

## Cuidados permanentes

- **Mensual:**
  - Revise **Compartir** en JOTA_DB: solo debe aparecer usted.
  - Revise que `JOTA_RESPALDOS` tenga copias recientes.
  - Descargue a su PC la copia del día 1: Archivo → Descargar → Microsoft Excel.
- **Siempre:** mantenga la **verificación en 2 pasos** y un correo de recuperación en imaxxcell880@gmail.com. Si se pierde esa cuenta, se pierden la base y el cerebro.
- **Para que alguien deje de entrar:** ponga `activo` = FALSE en `usuarios`. Su sesión vence en máximo 6 horas.
- **Nunca** suba a GitHub archivos con datos: `.xlsx`, `.csv` o `demo-data.local.json`.
