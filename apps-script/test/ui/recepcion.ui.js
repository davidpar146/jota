'use strict';
/** Recepción por lote con varias fotos: qué entra solo y qué queda para revisar. La lectura de la foto se reemplaza (los códigos son inventados); lo demás es la app. */
const imei = (n) => { // 14 dígitos + el de verificación
  const s = '35000000' + String(n).padStart(6, '0'); let t = 0;
  for (let i = 0; i < 14; i++) { let d = +s[i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } t += d; }
  return s + (10 - t % 10) % 10;
};
module.exports = async ({ abrir, assert }) => {
  const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
  /** fotos: los códigos que trae cada una. */
  const elegir = async (fotos) => {
    await p.evaluate((l) => {
      Scanner.tomarFotos = () => Promise.resolve(l.map((c, i) => Object.assign(new Blob(['x']), { codigos: c, name: 'IMG_' + (i + 1) + '.jpg' })));
      Scanner.leerFoto = (f) => Promise.resolve({ codigos: f.codigos.map((x) => ({ texto: x, formato: '' })), ancho: 4000, alto: 3000, ms: 10 });
    }, fotos);
    await p.locator('[data-galeria]').click();
    await p.getByText(/^Fotos leídas: /).waitFor();
    return (await p.getByText(/^Fotos leídas: /).innerText()).replace(/\s+/g, ' ');
  };
  const lote = () => p.locator('main .tabla').first().locator('tbody tr').count();
  await t.ir('compras/lote');
  await p.getByLabel('Producto (modelo)').fill('IPHONE 17');
  // tres cajas: dos completas y una de la que solo se leyó el serial
  let r = await elegir([[imei(901), 'SF2LXA1B2C3'], ['F2LXA1B2C4'], [imei(902), 'SF2LXA1B2C5']]);
  assert.match(r, /Fotos leídas: 3\. Agregadas al lote: 2\. Para revisar a mano: serial F2LXA1B2C4 \(no se leyó el IMEI\)/);
  assert.equal(await lote(), 2);
  assert.equal(await t.desborda(), false);
  await p.getByRole('button', { name: 'Vaciar lote' }).click();
  await p.getByRole('button', { name: 'Sí, vaciar' }).click();
  await p.waitForFunction(() => /Aún no hay equipos en el lote/.test(document.querySelector('main').innerText));
  // unos Mac no tienen IMEI: entran con el serial
  await p.getByLabel('Producto (modelo)').fill('MACBOOK AIR M4 13');
  r = await elegir([['C02XA1B2C3'], ['C02XA1B2C4'], ['C02XA1B2C3']]);
  assert.match(r, /Agregadas al lote: 2\. Para revisar a mano: serial C02XA1B2C3 \(repetida\)/);
  assert.equal(await lote(), 2);
  // y si las demás cajas del lote traen IMEI, la que no lo trae se revisa aunque el producto no diga iPhone
  await p.getByRole('button', { name: 'Vaciar lote' }).click();
  await p.getByRole('button', { name: 'Sí, vaciar' }).click();
  await p.waitForFunction(() => /Aún no hay equipos en el lote/.test(document.querySelector('main').innerText));
  await p.getByLabel('Producto (modelo)').fill('');
  r = await elegir([['DMPXA1B2C3'], [imei(903), 'DMPXA1B2C4']]);
  assert.match(r, /Agregadas al lote: 1\. Para revisar a mano: serial DMPXA1B2C3 \(no se leyó el IMEI\)/);
  // Una caja trae varios códigos y la cámara los va viendo todos: es UN equipo, no uno por código. Al serial le sobra la S del código de barras.
  await p.evaluate(() => {
    let n = 0; window.caja = [];
    navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.getContext('2d').fillRect(0, 0, 9, 9); return c.captureStream(5); };
    window.BarcodeDetector = class { static async getSupportedFormats() { return ['code_128']; } async detect() { return window.caja.length ? [{ rawValue: window.caja[n++ % window.caja.length] }] : []; } };
  });
  const ver = (...l) => p.evaluate((x) => { window.caja = x; }, l), siguiente = p.getByRole('button', { name: 'Escanear la siguiente caja' });
  const nuevos = () => p.evaluate(() => API.llamar('listarEquipos', {}).then((l) => l.map((e) => e.imei))), habia = await nuevos(), van = async () => (await nuevos()).filter((x) => habia.indexOf(x) < 0);
  await t.ir('compras/recepcion'); await p.getByLabel('Producto (modelo)').fill('IPHONE 17 PRO');
  await p.getByRole('button', { name: 'Encender cámara' }).click();
  await ver('1PMXYZ3LL/A', 'SF2LXA1B2C9'); await p.getByText('Ese es el serial (F2LXA1B2C9). Apunte al código del IMEI.').waitFor();
  await ver('1PMXYZ3LL/A', 'SF2LXA1B2C9', imei(911), imei(912)); await p.getByText(/^Registrado: IPHONE 17 PRO /).waitFor(); await p.waitForTimeout(1200);
  const [caja1, otro] = await van(); assert.ok(caja1 && !otro, 'una caja, un equipo: ' + [caja1, otro]); // con el IMEI 1 o con el 2: el que la cámara vio primero
  await ver(imei(913)); await siguiente.click(); await p.getByText('Registrado: IPHONE 17 PRO (' + imei(913) + ')').waitFor();
  await ver(); await p.getByLabel('Producto (modelo)').fill('MACBOOK AIR M4 13'); await siguiente.click(); await ver('SC02XA1B2C9'); await p.getByText('Registrado: MACBOOK AIR M4 13 (C02XA1B2C9)').waitFor();
  assert.equal((await van()).length, 3); assert.equal(await t.desborda(), false);
  // toca "Escanear la siguiente caja" con la misma todavía delante: el IMEI 2, que ya se había visto junto al que se tomó, no entra como otro equipo
  await ver(); await p.getByLabel('Producto (modelo)').fill('IPHONE 17 PRO'); await p.evaluate(() => { BarcodeDetector.prototype.detect = async () => window.caja.map((x) => ({ rawValue: x })); });
  await siguiente.click(); await ver(imei(914), imei(915)); await p.getByText('Registrado: IPHONE 17 PRO (' + imei(914) + ')').waitFor(); await p.waitForTimeout(400);
  await siguiente.click(); await ver(imei(915)); await p.getByText('Ese código es de la caja que ya leyó. Apunte a la siguiente.').waitFor();
  await ver(imei(914)); await p.waitForTimeout(600); assert.equal(await siguiente.isVisible(), false, 'la misma caja no cuenta: sigue esperando la siguiente'); assert.equal(await p.getByText('No se registra otra vez').count(), 0);
  await ver(imei(916)); await p.getByText('Registrado: IPHONE 17 PRO (' + imei(916) + ')').waitFor(); assert.equal((await van()).length, 5);
  // Trasladar: la cámara queda abierta y marca uno tras otro; y sirve pegar lo que se copia de un chat, con el modelo al lado
  await ver(); await t.ir('inventario/trasladar'); await p.getByRole('button', { name: 'Escanear con la cámara' }).click();
  await ver(imei(913)); await p.getByText('Marcado: IPHONE 17 PRO (' + imei(913) + ').').waitFor();
  await ver('SC02XA1B2C9'); await p.getByText('Van 2 equipos').waitFor(); await ver('999999999999999'); await p.getByText('no está en el inventario. Revise si ya se vendió.').waitFor(); await ver();
  await p.getByRole('button', { name: 'Listo', exact: true }).click(); await p.getByText('2 equipos marcados').waitFor();
  await p.locator('[data-desmarcar]').click(); await p.getByText('Pegar varios IMEI a la vez').click();
  await p.getByLabel('Pegar varios IMEI').fill('IPHONE 17 PRO 256 ' + imei(913) + '\nIPHONE 17 PRO 256 AZUL ' + caja1); await p.getByRole('button', { name: 'Marcar los pegados' }).click(); await p.getByText('Marcados 2 equipos.').waitFor();
  await p.locator('[data-desmarcar]').click(); // con equipos marcados, la app pregunta antes de salir
  // En un iPhone el navegador no trae lector: la cámara lee con el de la foto (vendor/zxing). Se le muestra un código de barras (Code 39) dibujado.
  const sinLectorPropio = () => {
    delete window.BarcodeDetector;
    const C39 = { 0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000', 7: '000100101', 8: '100100100', 9: '001100100', '*': '010010100' };
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1280; c.height = 720;
    window.dibujar = (texto) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#000';
      let x = 200; for (const l of '*' + texto + '*') { [...C39[l]].forEach((a, i) => { const w = a === '1' ? 8 : 3; if (i % 2 === 0) g.fillRect(x, 200, w, 300); x += w; }); x += 3; }
    };
    dibujar('0'); setInterval(() => g.fillRect(0, 0, 1, 1), 100); window.camaras = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.camaras++; return c.captureStream(10); };
    window.leer = async (texto) => { dibujar(texto); try { return (await Scanner.leerFoto(await new Promise((r) => c.toBlob(r)))).codigos.map((x) => x.texto).join(); } catch (e) { return e.message; } };
  };
  await p.evaluate(sinLectorPropio);
  await t.ir('inicio/resumen'); await t.ir('ventas/nueva');
  const eq = await p.evaluate(() => UI.equipos().then((l) => l.find((e) => e.estado === 'disponible' && /^\d{15}$/.test(e.imei))));
  await p.evaluate((x) => dibujar(x), eq.imei);
  await p.getByRole('button', { name: 'Escanear con la cámara' }).first().click();
  await p.locator('dialog[open]').getByText('Agregado: ').waitFor({ timeout: 15000 });
  assert.match(await p.locator('dialog[open]').innerText(), new RegExp(eq.imei));
  assert.equal(await p.evaluate(() => Array.from(document.scripts).some((x) => /vendor\/zxing\//.test(x.src))), true, 'leyó con el lector propio');
  await p.locator('dialog[open]').getByRole('button', { name: 'Listo' }).click();
  await t.cerrar();
  // La primera vez hay que bajar el lector. Si se corta, lo dice, y la siguiente foto se lee sin recargar la app
  const t2 = await abrir({ rol: 'asistente', movil: true }), q = t2.page, dlg = q.locator('dialog[open]'); let modo = 'cortar'; const quietas = [];
  await q.route('**/zxing_reader.wasm', (x) => (modo === 'cortar' ? x.abort() : modo === 'retener' ? void quietas.push(x) : x.continue()));
  await q.evaluate(sinLectorPropio);
  assert.equal(await q.evaluate((x) => leer(x), imei(930)), 'No se pudo cargar el lector de códigos. Revise el internet e intente de nuevo.');
  await t2.ir('ventas/nueva'); const camara = q.getByRole('button', { name: 'Escanear con la cámara' }).first();
  await camara.click(); await dlg.getByText('No se pudo cargar el lector de códigos').waitFor(); await dlg.getByRole('button', { name: 'Escribir el IMEI' }).click();
  // Mientras baja, el cuadro lo dice (antes quedaba negro); y si cierra antes de que termine, no se prende la cámara
  modo = 'retener'; await camara.click(); await dlg.locator('.camara').getByText('Bajando el lector de códigos').waitFor();
  await dlg.getByRole('button', { name: 'Listo' }).click(); modo = 'seguir'; for (const x of quietas.splice(0)) await x.continue();
  assert.equal(await q.evaluate((x) => leer(x), imei(930)), imei(930)); assert.equal(await q.evaluate(() => window.camaras), 0);
  await q.evaluate((x) => dibujar(x), eq.imei); await camara.click(); await dlg.getByText('Agregado: ').waitFor({ timeout: 15000 });
  assert.equal(await dlg.locator('.camara .txt').count(), 0); assert.equal(await q.evaluate(() => window.camaras), 1);
  const otros = t2.errores.filter((x) => !/wasm|ArrayBuffer/.test(x)); t2.errores.length = 0; t2.errores.push(...otros); // lo que dice el navegador por las bajadas que se cortaron a propósito
  await t2.cerrar();
};
