'use strict';
/** Control › Cargar Excel: descargar la plantilla, llenarla, ver los cambios, guardar y volver a subirla sin repetir. */
const fs = require('node:fs');
module.exports = async ({ abrir, assert, foto }) => {
  const t = await abrir({ rol: 'admin' }), p = t.page;
  await t.ir('control/cargar');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-plantilla]')]);
  assert.match(d.suggestedFilename(), /^JOTA_datos_\d{4}-\d\d-\d\d\.xlsx$/);
  const base64 = fs.readFileSync(await d.path()).toString('base64');
  /** Abre el Excel, cambia celdas por [hoja, texto o número de la fila, título de la columna, valor], agrega filas [hoja, {título: valor}] y lo vuelve a armar. mover: {columna: hoja a la que se le mete una a la izquierda, nombre: [hoja, otro nombre]} */
  const conCambios = (cambios, nuevas, mover) => p.evaluate(async ([b64, cs, ns, mv]) => {
    const libro = await XLSX_JOTA.leer(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
    cs.forEach(([hoja, fila, titulo, valor]) => {
      const f = libro.find((x) => x.nombre === hoja).filas;
      (typeof fila === 'number' ? f[fila - 1] : f.find((x) => x.some((c) => String(c) === fila)))[f[0].indexOf(titulo)] = valor;
    });
    (ns || []).forEach(([hoja, o]) => { const f = libro.find((x) => x.nombre === hoja).filas; f.push(f[0].map((x) => (o[x] === undefined ? null : o[x]))); });
    if (mv) { libro.find((x) => x.nombre === mv.columna).filas.forEach((f) => f.unshift('.')); libro.find((x) => x.nombre === mv.nombre[0]).nombre = mv.nombre[1]; }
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

  // archivos que no sirven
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
