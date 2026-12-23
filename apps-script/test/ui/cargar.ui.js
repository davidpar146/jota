'use strict';
/** Control › Cargar Excel: descargar la plantilla, llenarla, ver los cambios, guardar y volver a subirla sin repetir. */
const fs = require('node:fs');
module.exports = async ({ abrir, assert, foto }) => {
  const t = await abrir({ rol: 'admin' }), p = t.page;
  await t.ir('control/cargar');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-plantilla]')]);
  assert.match(d.suggestedFilename(), /^JOTA_datos_\d{4}-\d\d-\d\d\.xlsx$/);
  const base64 = fs.readFileSync(await d.path()).toString('base64');
  /** Abre el Excel, cambia celdas por [hoja, texto o número de la fila, título de la columna, valor], agrega filas [hoja, {título: valor}] y lo vuelve a armar. mover: {columna: hoja a la que se le mete una a la izquierda, nombre: [hoja, otro nombre], fecha: la que va en el nombre de cada hoja, otra: una hoja que solo acompaña} */
  const conCambios = (cambios, nuevas, mover) => p.evaluate(async ([b64, cs, ns, mv]) => {
    const libro = await XLSX_JOTA.leer(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
    cs.forEach(([hoja, fila, titulo, valor]) => {
      const f = libro.find((x) => x.nombre === hoja).filas;
      (typeof fila === 'number' ? f[fila - 1] : f.find((x) => x.some((c) => String(c) === fila)))[f[0].indexOf(titulo)] = valor;
    });
    (ns || []).forEach(([hoja, o]) => { const f = libro.find((x) => x.nombre === hoja).filas; f.push(f[0].map((x) => (o[x] === undefined ? null : o[x]))); });
    if (mv && mv.columna) { libro.find((x) => x.nombre === mv.columna).filas.forEach((f) => f.unshift('.')); libro.find((x) => x.nombre === mv.nombre[0]).nombre = mv.nombre[1]; }
    if (mv && mv.fecha) libro.forEach((x) => { if (x.nombre !== 'Original') x.nombre += ' ' + mv.fecha; });
    if (mv && mv.sinOriginal) libro.splice(libro.findIndex((x) => x.nombre === 'Original'), 1);
    if (mv && mv.otra) libro.push({ nombre: mv.otra, filas: mv.filas || [['#', 'Pregunta', 'Su respuesta'], [1, '¿Ya pagó?', null]] });
    if (mv && mv.solo) libro.splice(0, libro.length, libro[libro.length - 1]);
    const blob = XLSX_JOTA.libro(libro.map((x) => ({ nombre: x.nombre, encabezados: x.filas[0], filas: x.filas.slice(1) })));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, [base64, cambios, nuevas, mover]).then((b) => Buffer.from(b));
  const subir = async (buffer, name) => {
    await p.setInputFiles('input[type=file]', { name: name || 'datos.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
    await p.waitForFunction(() => !/Leyendo/.test(document.querySelector('main').innerText), null, { timeout: 20000 });
  };

  // sin cambios: lo dice y no ofrece guardar
  await subir(await conCambios([]));
  assert.match(await p.locator('main').innerText(), /no hay nada que cambiar/);
  assert.equal(await p.locator('[data-guardar-carga]').count(), 0);

  // ponerse al día con un cuaderno que siguió andando: lo que llegó, lo que se vendió con su número, abonos sin cuenta, lo que debían de antes, entregas y gastos
  const bodega = (await t.api('listarBodegas')).find((b) => b.tipo !== 'consignacion').nombre;
  const alDia = await conCambios([], [
    ['Equipos nuevos', { 'IMEI o serie': '860000000000009', Equipo: 'IPHONE 16 128GB', 'Nuevo o usado': 'Nuevo', Bodega: bodega, 'Fecha en que llegó': '2026-12-18', 'o costo en pesos': 3000000, Color: 'Negro' }],
    ['Deudas de antes', { Fecha: '2026-10-03', Cliente: 'CLIENTE GAMA', 'Qué es': 'Préstamo de octubre', Valor: 900000, 'Debe hoy': 400000 }],
    ['Facturas nuevas', { Fecha: '2026-12-19', Cliente: 'CLIENTE GAMA', 'IMEI o serie': '860000000000009', Precio: 3400000, 'Contado o crédito': 'Crédito', 'Número de la factura (si ya tiene)': '#701' }],
    ['Abonos', { Fecha: '2026-12-20', Cliente: 'CLIENTE GAMA', Valor: 500000 }],
    ['Consignación nueva', { Fecha: '2026-12-20', Cliente: 'CLIENTE BETA', 'IMEI o serie': '351710971015838', Precio: 5200000, '¿Cuánto ha pagado?': 200000 }],
    ['Gastos nuevos', { Fecha: '2026-12-20', 'Descripción': 'Bolsas y cinta', Valor: 82000, 'Categoría': 'Empaques e insumos' }]
  ], { otra: 'Por confirmar', fecha: '22-dic' }); // las hojas de una actualización llevan la fecha en el nombre
  await subir(alDia, 'actualizacion.xlsx');
  const deCarga = (id) => p.locator('[data-carga="' + id + '"]').innerText();
  assert.match(await deCarga('nuevos'), /860000000000009[\s\S]*llega a [\s\S]*costó \$3\.000\.000[\s\S]*color NEGRO/);
  assert.match(await deCarga('deudas'), /queda por cobrar con el número ANT-1, del 3-oct-2026: vale \$900\.000 y debe \$400\.000/);
  assert.match(await deCarga('ventas'), /factura 701 del 19-dic-2026 por \$3\.400\.000, debe \$3\.400\.000/);
  assert.match(await deCarga('abonos'), /\$500\.000 del 20-dic-2026 \(sin medio de pago: no suma en ninguna cuenta\)[\s\S]*queda debiendo \$3\.300\.000/);
  assert.match(await deCarga('entregas'), /del 20-dic-2026 por \$5\.200\.000, ya pagó \$200\.000/);
  assert.match(await deCarga('gastos_nuevos'), /\$82\.000 del 20-dic-2026 en Empaques e insumos, sin sacarlo de ninguna cuenta/);
  assert.equal(await p.locator('main .card .mensajes').innerText(), '', 'la hoja "Por confirmar" acompaña: no es un error');
  assert.equal(await p.locator('[data-avisos-carga]').count(), 0, 'sin nada que revisar no sale la tarjeta');
  await foto(t, 'al dia');
  await p.click('[data-guardar-carga]');
  await p.waitForFunction(() => /Se guardaron 6 cambios\./.test(document.querySelector('#app').innerText), null, { timeout: 20000 });
  await subir(alDia, 'actualizacion.xlsx');
  assert.match(await p.locator('main').innerText(), /no hay nada que cambiar/, 'subirlo otra vez no repite nada');

  // algo que ya se anotó en la app con otra fecha: se dice arriba, antes de guardar, y no impide guardar
  const abonado = await t.api('registrarAbono', { cliente_id: 'TE-000003', monto: 150000, medio_id: (await t.api('mediosPago')).find((m) => m.moneda === 'COP').medio_id, fecha: '2026-12-21' });
  assert.ok(abonado);
  const parecido = await conCambios([], [['Abonos', { Fecha: '2026-12-22', Cliente: 'CLIENTE BETA', Valor: 150000 }]], { fecha: '22-dic', sinOriginal: true });
  await subir(parecido, 'actualizacion.xlsx');
  const revise = () => p.locator('[data-avisos-carga]').innerText();
  assert.match(await revise(), /^Revise antes de guardar \(1\)[\s\S]*no impide guardar[\s\S]*CLIENTE BETA · abono\s+Abonos\s+\d+\s+En la app CLIENTE BETA ya tiene un abono que este archivo no trae igual: \$150\.000 del 21-dic-2026/);
  assert.match(await p.locator('main').innerText(), /Mire primero lo que hay por revisar, arriba/);
  assert.equal(await p.evaluate(() => { const a = document.querySelector('[data-avisos-carga]'), b = document.querySelector('[data-carga]'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }), true, 'va antes que las demás tarjetas');
  await foto(t, 'revise');
  const cel = await abrir({ rol: 'admin', movil: true });
  await cel.api('registrarAbono', { cliente_id: 'TE-000003', monto: 150000, medio_id: (await cel.api('mediosPago')).find((m) => m.moneda === 'COP').medio_id, fecha: '2026-12-21' });
  await cel.ir('control/cargar');
  await cel.page.setInputFiles('input[type=file]', { name: 'actualizacion.xlsx', mimeType: 'application/octet-stream', buffer: parecido });
  await cel.page.waitForSelector('[data-avisos-carga]', { timeout: 20000 });
  assert.equal(await cel.desborda(), false);
  await foto(cel, 'revise celular');
  await p.click('[data-guardar-carga]');
  await p.waitForFunction(() => /Se guardaron 1 cambio\./.test(document.querySelector('#app').innerText), null, { timeout: 20000 });
  assert.match(await revise(), /^Quedó para revisar \(1\)[\s\S]*ya quedó guardado/);

  const lleno = await conCambios([
    ['Clientes', 'CLIENTE ALFA', 'WhatsApp', 3009998877], ['Clientes', 'CLIENTE ALFA', 'Margen %', 8], ['Clientes', 'CLIENTE ALFA', 'Margen en pesos por equipo', null],
    ['Mi negocio', 'Días de plazo a crédito', 'Escriba aquí', 20]
  ], [
    ['Cuentas', { Nombre: 'Daviplata', Tipo: 'Banco', Moneda: 'Pesos', '¿Cobra 4x1000?': 'No', Saldo: 750000, 'Fecha del saldo': '2026-12-01' }],
    ['Facturas nuevas', { Fecha: '2026-12-02', Cliente: 'NO EXISTE', 'IMEI o serie': '1', Precio: 1000 }]
  ]);
  await subir(lleno);
  assert.match(await p.locator('[data-carga="clientes"]').innerText(), /CLIENTE ALFA[\s\S]*WhatsApp 573009998877 · margen 8 %/);
  assert.match(await p.locator('[data-carga="cuentas"]').innerText(), /Daviplata[\s\S]*cuenta nueva en pesos/);
  assert.match(await p.locator('[data-carga="ventas"]').innerText(), /No encuentro el cliente "NO EXISTE"/);
  assert.equal((await t.api('listarTerceros', { tipo: 'cliente' })).find((x) => x.nombre === 'CLIENTE ALFA').telefono_whatsapp === '573009998877', false, 'todavía no se guarda');
  await foto(t, 'vista');
  await p.click('[data-guardar-carga]');
  await p.waitForFunction(() => /Se guardaron \d+ cambios\. Queda 1 fila por corregir/.test(document.querySelector('#app').innerText), null, { timeout: 20000 });
  assert.equal((await t.api('listarTerceros', { tipo: 'cliente' })).find((x) => x.nombre === 'CLIENTE ALFA').telefono_whatsapp, '573009998877');
  assert.ok((await t.api('mediosPago')).some((m) => m.nombre === 'Daviplata'));
  await subir(lleno);
  assert.equal(await p.locator('[data-carga="clientes"]').count(), 0, 'lo que ya quedó igual no se repite');
  assert.doesNotMatch(await p.locator('#app').innerText(), /Se guardaron/, 'ese mensaje era del archivo anterior');

  // la misma plantilla descargada hace días: lo que cambió en la app después no se devuelve
  await t.api('guardarTercero', { id: 'TE-000003', plazo_dias: 20 });
  await subir(await conCambios([['Clientes', 'CLIENTE BETA', 'Ciudad', 'Pasto']]));
  assert.match(await p.locator('[data-carga="clientes"]').innerText(), /CLIENTE BETA\s+\d+\s+ciudad Pasto\s*$/);

  // un archivo con cosas corridas: lo que no se va a cargar se dice
  await subir(await conCambios([['Mi negocio', 'Días de plazo a crédito', 'Escriba aquí', 25], ['Facturas', 2, 'Nota', 'ya la pagó']],
    [['Cuentas', { Nombre: 'Nequi', Saldo: 90000, 'Fecha del saldo': '2026-12-01', Nota: 'Ejemplo' }]], { columna: 'Mi negocio', nombre: ['Equipos nuevos', 'Los que llegaron'] }));
  assert.match(await p.locator('[data-carga="negocio"]').innerText(), /Plazo de crédito[\s\S]*25 días/, 'una columna de más no esconde lo escrito');
  const dice = await p.locator('main .card .mensajes').innerText();
  assert.match(dice, /En la hoja "Cuentas", la fila \d+ dice "EJEMPLO" y no se carga/);
  assert.match(dice, /En la hoja "Facturas", la fila 2 solo trae una nota, y la nota sola no cambia nada/);
  assert.match(dice, /La hoja "Los que llegaron" no es de la plantilla y no se carga/);

  // una fórmula con error (#REF!) no es una celda vacía: se dice en qué fila está
  const conError = (await conCambios([['Facturas', 2, 'Saldo de HOY (si cambió)', '#REF!']])).toString('latin1').replace(/t="inlineStr"( s="\d+")?><is><t xml:space="preserve">#REF!<\/t><\/is>/, (x) => 't="e"><v>#REF!</v>'.padEnd(x.length));
  await subir(Buffer.from(conError, 'latin1'));
  assert.match(await p.locator('[data-carga="facturas"]').innerText(), /No entiendo el saldo de hoy: dice "#REF!"/);

  // contestar en la hoja de las preguntas no cambia nada: se dice cuáles contestó
  const preguntas = [['Por confirmar con usted'], [null], ['#', 'Pregunta', 'Su respuesta'], ['Antes de subir'], [1, '¿Ya pagó?', 'Sí, en efectivo'], [2, '¿Qué día?', ' '], [4, '¿Cuántos?', 3]];
  await subir(await conCambios([['Mi negocio', 'Días de plazo a crédito', 'Escriba aquí', 25]], [], { otra: 'Por confirmar', filas: preguntas }));
  assert.match(await p.locator('main .card .mensajes').innerText(), /^\s*\S*\s*La app no lee lo que contestó en la hoja "Por confirmar" \(preguntas 1, 4\): escribirlo ahí no cambia nada\. Lo demás sí lo puede guardar, y eso se corrige después en la app, como dice esa misma hoja\.\s*$/);
  assert.equal(await p.locator('[data-guardar-carga]').count(), 1, 'y deja guardar lo demás');

  // archivos que no sirven
  await subir(await conCambios([], [], { otra: 'Ventas del mes', solo: true }), 'mi cuaderno.xlsx');
  assert.match(await p.locator('main').innerText(), /El archivo "mi cuaderno\.xlsx" no tiene las hojas de la plantilla/);
  await subir(Buffer.from('hola'), 'nota.txt');
  assert.match(await p.locator('main').innerText(), /no es un Excel \.xlsx/);

  // celular
  const m = await abrir({ rol: 'admin', movil: true });
  await m.ir('control/cargar');
  await m.page.setInputFiles('input[type=file]', { name: 'datos.xlsx', mimeType: 'application/octet-stream', buffer: lleno });
  await m.page.waitForSelector('[data-guardar-carga]', { timeout: 20000 });
  assert.equal(await m.desborda(), false);
  await foto(m, 'celular');
  // el asistente no la ve
  const a = await abrir({ rol: 'asistente' });
  await a.ir('control/cargar');
  assert.match(a.page.url(), /inicio\/resumen/);
};
