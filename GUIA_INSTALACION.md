# JOTA: guía de instalación y actualización

Para el dueño de JOTA. No hace falta saber programar: siga los pasos en orden, copiando y pegando.

La app es solo la pantalla. Le pide los datos al **servidor** (Apps Script), que es el único que abre la hoja privada **JOTA_DB**, revisa quién es usted y decide qué puede ver cada persona. Por eso la hoja no se comparte con nadie, ni con el asistente.

```
Celular o computador (la app)  ──►  Servidor (Apps Script, corre con su cuenta)  ──►  Hoja JOTA_DB (privada)
```

> **El código es público; los datos, no.** Nunca suba a GitHub archivos `.xlsx`, `.csv` ni `demo-data.local.json`.

---

## A. Actualizar el servidor

Hágalo cada vez que le entreguemos un `JOTA_servidor.gs` nuevo, o cuando la app muestre el aviso "Falta actualizar el servidor de Google" o "Hay una versión nueva del servidor de Google". Tarda unos 3 minutos y se hace en un computador.

1. Abra la hoja **JOTA_DB** con la cuenta de Google dueña de la hoja y vaya a **Extensiones → Apps Script**.
2. A la izquierda abra **Código.gs**. Haga clic en el texto, presione **Ctrl + A** (en un Mac, **Cmd + A**) y luego la tecla de borrar, para dejarlo vacío.
3. Copie el código nuevo **completo** y péguelo ahí. Está en el archivo `JOTA_servidor.gs` que le entregamos o, más fácil, en la app: entre como administrador, en el aviso amarillo toque **Ver los pasos** y luego **Copiar el código nuevo**. Guarde con **Ctrl + S** (en un Mac, **Cmd + S**).
4. Arriba a la derecha: **Implementar → Gestionar implementaciones** (en algunas cuentas dice *Administrar*).
5. Pulse el **lápiz**. En **Versión** elija **Nueva versión** y pulse **Implementar**.
6. Abra la app y entre (si tenía abiertos los pasos, toque **Ya lo publiqué**: la app comprueba que quedó). La primera vez puede tardar cerca de un minuto: guarda una copia de seguridad en la carpeta `JOTA_RESPALDOS` y agrega a la hoja las columnas nuevas. No borra nada.

**Lo que más se olvida:**

- Guardar no basta. La app sigue usando la versión anterior hasta que usted elija **Nueva versión** (paso 5).
- No use "Nueva implementación": cambia la dirección del servidor y la app deja de encontrarlo.
- Si en el editor hay otros archivos `.gs` además de `Código.gs`, bórrelos (tres puntos → Borrar). Deje solo `Código.gs` y `appsscript.json`.

---

## B. Primeros pasos en la app

**Si llenó el Excel de datos por completar**, súbalo en **Control › Cargar Excel**: muestra qué va a cambiar y qué filas tienen algo por corregir, y guarda cuando usted lo confirme. Puede subirlo por partes o varias veces; lo que ya quedó igual no se repite. Ahí mismo se descarga una plantilla con los datos de hoy.

**Qué le falta.** En Inicio, la tarjeta **Puesta al día** dice cuántos datos faltan de cada cosa y abre la pantalla donde se completan. Desaparece sola cuando no falta nada.

Si prefiere hacerlo a mano, vaya en este orden, porque cada paso sirve para el siguiente:

1. **Finanzas › Medios de pago.** Revise sus cuentas, agregue las que falten y prenda **Cobra 4x1000 en cada salida** en las que lo cobran. Luego toque **Poner saldos iniciales** y escriba cuánto había en cada una y qué día. Desde ese día empieza a contar el resumen del negocio.
2. **Control › Mi negocio.** Nombre, NIT, dirección, teléfono, texto de garantía y logo: salen en las remisiones, los recibos y la lista de precios.
3. **Ventas › Márgenes.** Margen general, ganancia mínima que quiere proteger y margen propio de los clientes que lo tengan.
4. **Ventas › Clientes › Completar datos.** WhatsApp de sus clientes, para enviarles remisiones y estados de cuenta.
5. **Inventario › Servicio técnico.** Si quedaron equipos ahí de forma provisional: filtro **Desde la carga inicial**, márquelos y toque **Ya están listos**.
6. **Inventario › Productos › Equipos sin costo.** Sin el costo, la app no puede calcular la ganancia de un equipo ni protegerla.
7. **Ventas › Facturas › Sin fecha.** Si hay alguna, ábrala y con **Editar** póngale su fecha: sin ella no se sabe cuántos días lleva la deuda.
8. **Finanzas › Plan de capital › Ajustar datos.** Si tiene un préstamo: desde qué fecha cuentan los intereses y cuánto debía ese día.

**El día a día.** En **Inicio › Ayuda** están los pasos de cada tarea (vender, cobrar, recibir equipos, comprar USDT, conciliar el banco…). El botón **?** de arriba abre la ayuda de la pantalla en la que está.

---

## C. Instalar desde cero

Solo si va a empezar con una hoja nueva.

### 1. La hoja
1. Entre a [drive.google.com](https://drive.google.com) con la cuenta que será la dueña de los datos.
2. Suba `JOTA_DB_inicial.xlsx` (se lo entregamos aparte, porque trae sus datos). Ábralo y elija **Archivo → Guardar como Hojas de cálculo de Google**. A la copia póngale **JOTA_DB**.
3. Mande a la papelera el `.xlsx` subido, para no tener dos versiones. No comparta la hoja con nadie.

Si va a empezar sin datos, basta una hoja de Google vacía que se llame **JOTA_DB**.

### 2. El servidor
1. En la hoja: **Extensiones → Apps Script**. Borre lo que trae **Código.gs** y pegue completo `JOTA_servidor.gs`.
2. En **Configuración del proyecto** (el engranaje), marque **Mostrar el archivo de manifiesto "appsscript.json" en el editor**. Abra ese archivo y reemplace su contenido por el de `apps-script/appsscript.json`. Guarde.
3. En la lista de funciones de arriba elija **instalar** y pulse **Ejecutar**.
4. Google pide permiso: **Revisar permisos**, su cuenta y, en "Google no ha verificado esta app", **Configuración avanzada → Ir a… → Permitir**. Ese aviso sale con todo script propio; este corre en su cuenta y solo toca su hoja, su carpeta de respaldos y su correo.

`instalar` crea las pestañas que falten, deja como administrador a la cuenta dueña de la hoja y programa tres tareas: tasa del dólar cada 15 minutos, correo de avisos cada 15 minutos y respaldo diario de madrugada. Si lo corre otra vez no duplica nada.

### 3. El ingreso con Google
1. En [console.cloud.google.com](https://console.cloud.google.com) → **APIs y servicios → Credenciales**, abra (o cree) un **ID de cliente de OAuth** de tipo *Aplicación web*.
2. En **Orígenes de JavaScript autorizados** debe estar `https://davidpar146.github.io`, sin barra al final.
3. En **Pantalla de consentimiento** (o *Público*): si está en modo *Prueba*, agregue como usuarios de prueba los correos que van a entrar.
4. Copie el **ID de cliente** (termina en `.apps.googleusercontent.com`) y péguelo en la hoja, pestaña `parametros`, fila `oauth_client_id`, columna `valor`. Debe ser el mismo que está en `config.js`. No es una clave secreta.

### 4. Publicar el servidor
1. **Implementar → Nueva implementación** → engranaje → **Aplicación web**.
2. **Ejecutar como: Yo**. **Quién tiene acceso: Cualquier persona**. Pulse **Implementar**.
3. Copie la dirección que termina en `/exec` y póngala en `config.js` (`API_URL`).

"Cualquier persona" no deja la app abierta: toda petición sin un ingreso válido se rechaza. Los ingresos fallidos se anotan en la bitácora, máximo 20 cada 6 horas.

### 5. Las demás personas
En la app, **Control › Usuarios → Agregar usuario**: el correo de Google de cada quien y su rol, administrador o asistente. Si la pantalla de consentimiento (paso 3) está en modo *Prueba*, agregue también ese correo allá, en los usuarios de prueba.

### 6. Ponerla en el celular y en el computador
- **iPhone (Safari):** Compartir → **Agregar a pantalla de inicio**.
- **Android (Chrome):** menú ⋮ → **Instalar app**.
- **Computador (Chrome o Edge):** ícono **Instalar** de la barra de direcciones.

La primera vez que use la cámara, el navegador pide permiso: **Permitir**.

---

## D. Si algo falla

| Lo que ve | Qué hacer |
|---|---|
| "Hay una versión nueva de JOTA" o "Esta página es de la versión anterior de JOTA" | Toque **Actualizar** y espere a que se abra sola. En un computador también sirve Ctrl + F5 (en un Mac: Cmd + Option + R en Safari, Cmd + Shift + R en Chrome) |
| "Este Excel no tiene las hojas de la plantilla… pase los datos allí", o las pantallas no se parecen a las de esta guía | Ese equipo sigue abriendo una versión anterior. Ábralo desde `https://davidpar146.github.io/jota/actualizar.html`: baja la publicada y abre JOTA |
| "Falta actualizar el servidor de Google" o "Esta función necesita la versión nueva del servidor" | Haga la parte A. Casi siempre falta el paso 5 (Nueva versión) |
| "No se pudo abrir el archivo" al abrir Apps Script o al implementar | Hay varias cuentas de Google abiertas. Use una ventana de incógnito e ingrese solo con la cuenta dueña de la hoja |
| "Error 400: origin_mismatch" al entrar | Revise el origen autorizado (parte C, paso 3) y espere 5 minutos |
| "Error 403: access_denied" al entrar | Ese correo no está en los usuarios de prueba (parte C, paso 3) |
| "El token no es para esta aplicación" | El `oauth_client_id` de la hoja no es el mismo de la app. Cópielo de nuevo |
| "El correo … no está autorizado para usar JOTA" | Un administrador debe agregarlo en Control › Usuarios → **Agregar usuario** (o tocar **Dar acceso**, si se lo habían quitado) |
| "Sin conexión con el servidor" o "El servidor de Google tardó demasiado en responder" | Revise el internet e intente de nuevo: la app no guarda dos veces lo mismo. Si sigue, confirme que el acceso de la implementación sea "Cualquier persona" |
| La app abre en modo demostración | `API_URL` está vacía en `config.js` |
| No llegan correos o no hay respaldos | En el editor ejecute otra vez **instalar** y acepte los permisos |
| La cámara no abre | Permítala en el navegador (candado → Permisos). También puede escribir el IMEI o usar un lector USB o Bluetooth |
| "Hay … datos que no cuadran" en Inicio | Toque el aviso. Se abre **Control › Revisar datos**: dice qué no cuadra y qué hacer. Lo que la app puede corregir trae el botón **Arreglar**, que antes de guardar le dice qué va a cambiar |
| Alguien borró o dañó algo en la hoja | En la hoja: **Archivo → Historial de versiones**. O use la copia del día en `JOTA_RESPALDOS`. Después, **Control › Revisar datos → Revisar ahora** |

## E. Cuidados

- Use la **verificación en 2 pasos** en la cuenta dueña de la hoja: si se pierde esa cuenta, se pierden los datos.
- En un computador que usen los dos, toque **Salir** al terminar y no deje abierta su cuenta de Google. Mientras se use, el ingreso dura hasta 14 horas: quien siga ahí trabaja con los permisos de quien entró.
- De vez en cuando cuente los equipos en **Inventario › Contar bodega**: lee las cajas con la cámara y dice cuáles faltan y cuáles sobran. Contar no cambia el inventario.
- Cada madrugada la app comprueba sola que todo cuadre y, si algo no, avisa en Inicio. Para comprobarlo usted: **Control › Revisar datos → Revisar ahora**.
- Una vez al mes: en JOTA_DB pulse **Compartir** y confirme que solo aparece usted; revise que `JOTA_RESPALDOS` tenga copias recientes; descargue una con **Control › Exportar todo → Descargar copia completa**.
- No edite a mano la fila 1 ni las columnas `id` de la hoja. Lo que se pueda hacer desde la app, hágalo desde la app: así queda registrado quién y cuándo.
- Para que alguien deje de entrar: **Control › Usuarios → Quitar acceso**. Lo pierde de inmediato.

## F. Reglas que usa la app

Así funciona hoy. La segunda columna dice dónde lo cambia usted; lo que dice *en el programa* hay que pedirlo.

| Regla | Dónde se cambia |
|---|---|
| Una factura pasa a amarillo a los 15 días de su fecha y a rojo a los 30. Una consignación, al día siguiente y a los 2 días. El color solo avisa: no impide vender | **Control › Parámetros** |
| El asistente puede venderle a crédito a un cliente que se pasa de su cupo, si confirma. A usted le llega el aviso | **Control › Parámetros** |
| El asistente no puede vender por debajo de la ganancia mínima; usted sí, confirmando. Un equipo sin costo no tiene mínimo | **Ventas › Márgenes** |
| Un abono paga primero la factura más vieja. Las que vinieron sin fecha van después de las viejas que sí la tienen y antes de las hechas en la app. Lo que sobra le queda a favor al cliente | Al registrar el abono puede escoger otra factura |
| Cada producto tiene un solo precio fijo, para nuevos y usados. Sin precio fijo, la lista sale con la unidad más costosa | **Ventas › Lista de precios** |
| El interés del préstamo cuenta desde el día en que empezó hasta el mismo día del mes siguiente. Los días sueltos valen su parte de un mes de 30 | **Finanzas › Plan de capital**, la fecha y la tasa |
| El asistente ve cuánto entró por cada medio de pago, pero no el saldo de las cuentas | En el programa |
| Un conteo de bodega no incluye lo que está en servicio técnico | En el programa |
| No se reciben equipos usados como parte de pago, ni se cruza lo que un cliente debe con lo que a él se le debe como proveedor | En el programa |
| Unir clientes o productos repetidos no se puede deshacer | |
