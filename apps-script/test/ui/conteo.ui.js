'use strict';
/** Contar una bodega: con lector, pegando una lista y con la cámara; con 300 equipos, sin red y cerrando la pestaña; con equipos sin IMEI o repetidos; y qué se hace después con cada diferencia. */
const imei = (n) => { // 14 dígitos inventados + el de verificación
  const s = '35777000' + String(n).padStart(6, '0'); let t = 0;
  for (let i = 0; i < 14; i++) { let d = +s[i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } t += d; }
  return s + (10 - t % 10) % 10;
};

const luhn = (s) => [...s].reverse().reduce((t, x, i) => { const d = i % 2 ? +x * 2 : +x; return t + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;

module.exports = async ({ abrir, assert, foto }) => {
  const plano = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
  const van = (t) => plano(t.page.locator('.cnt-cab .cnt-van'));
  const lista = (t, cual) => t.page.locator('[data-lista=' + cual + ']');
  const ventana = (t) => t.page.locator('dialog[open]').last();
  const cnt = (t, marca) => t.page.locator('[data-cnt="' + marca + '"]').first();
  const aviso = (t, texto) => t.page.locator('main').getByText(texto).first().waitFor({ timeout: 8000 });
  const bodega = async (t, nombre) => (await t.api('listarBodegas')).find((b) => b.nombre === nombre);
  const hay = async (t, b) => (await t.api('listarEquipos')).filter((e) => e.bodega_id === b.id && (e.estado === 'disponible' || e.estado === 'consignado'));
  /** Un lector USB o Bluetooth: escribe donde esté el cursor y manda Enter. */
  const lector = async (t, ...codigos) => { for (const c of codigos) { await t.page.keyboard.type(String(c)); await t.page.keyboard.press('Enter'); } };
  const terminar = async (t) => { await cnt(t, 'terminar').click(); await ventana(t).getByRole('button', { name: 'Terminar y guardar' }).click(); };
  /** Botones y campos más bajos que un dedo (40 px). */
  const chicos = (t) => t.page.evaluate(() => Array.from(document.querySelectorAll('.cnt button, .cnt-linea button, .cnt input:not([type=checkbox]), dialog[open] button')).filter((b) => b.offsetParent && b.getBoundingClientRect().height < 39.5).map((b) => b.innerText || b.className));
  /** Lo que se sale de su tarjeta o de su ventana, aunque la página no se desborde. */
  const salidos = (t) => t.page.evaluate(() => Array.from(document.querySelectorAll('.cnt .card, dialog[open]')).flatMap((c) => Array.from(c.querySelectorAll('button, input, p, b, small, span, .aviso')).filter((e) => e.offsetParent && !e.closest('table') && e.getBoundingClientRect().right > c.getBoundingClientRect().right).map((e) => e.innerText || e.className)));
  /** Lo que se bajaría a Excel, sin descargarlo. */
  const excel = async (t, base) => {
    await t.page.evaluate(() => { XLSX_JOTA.descargar = (nombre, hojas) => { window.excel = hojas; }; });
    await t.page.locator('[data-exportar=' + base + ']').click();
    return t.page.evaluate(() => window.excel);
  };
  /** Cámara y lector de mentira: en cada cuadro ven otro de los códigos que haya en window.caja. window.sono: cómo sonó la última lectura. */
  const camara = (t) => t.page.evaluate(() => {
    let n = 0; window.caja = [];
    navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.getContext('2d').fillRect(0, 0, 9, 9); window.camara = c.captureStream(5); return window.camara; };
    window.BarcodeDetector = class { static async getSupportedFormats() { return ['code_128']; } async detect() { return window.caja.length ? [{ rawValue: window.caja[n++ % window.caja.length] }] : []; } };
    U.pitido = (mal) => { window.sono = mal ? 'mal' : 'bien'; };
  });
  const ver = (t, ...codigos) => t.page.evaluate((l) => { window.caja = l; window.sono = ''; }, codigos);
  const dice = (t, x) => ventana(t).locator('.aviso').getByText(x).waitFor({ timeout: 6000 });
  /** Sin internet: lo que se le pida al servidor falla hasta volver a llamar con true. */
  const red = (t, si) => t.page.evaluate((x) => {
    window.deVerdad = window.deVerdad || JotaMock.handle;
    JotaMock.handle = x ? window.deVerdad : () => Promise.resolve({ ok: false, code: 'RED', error: 'Sin conexión con el servidor.' });
    if (x) window.dispatchEvent(new Event('online'));
  }, si);

  // ---------- El asistente, en el celular, con 300 equipos ----------
  async function muchos() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page, b = await bodega(t, 'BODEGA CENTRO');
    for (const k of [0, 1, 2]) await t.api('recibirLote', { bodega_id: b.id, producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', unidades: Array.from({ length: 100 }, (_, i) => ({ imei: imei(1000 + k * 100 + i), imei2: imei(5000 + k * 100 + i) })) });
    const aqui = await hay(t, b), n = aqui.length;
    assert.ok(n >= 300);
    await t.ir('inventario/contar');
    assert.match(await plano(p.locator('[data-contar="' + b.id + '"]')), /^BODEGA CENTRO 309 equipos · Nunca se ha contado Contar ›$/);
    await p.locator('[data-contar="' + b.id + '"]').click(); await t.quieto();
    assert.equal(await van(t), 'Van 0 de ' + n);
    assert.match(await plano(lista(t, 'faltan')), /^Faltan por contar · 308 Otro equipo de esta bodega está en servicio técnico: ese no se cuenta\./);
    await foto(t, 'celular-empieza');
    // cada lectura, con guardar en el aparato y volver a pintar las tres listas
    const ms = await p.evaluate((l) => {
      const c = document.querySelector('.cnt-cab input');
      return l.map((x) => { const t0 = performance.now(); c.value = x; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); void document.body.offsetHeight; return performance.now() - t0; }).sort((x, y) => x - y);
    }, aqui.slice(0, 200).map((e, i) => (i % 2 && e.imei2) || e.imei));
    if (process.env.FOTOS) console.log('  una lectura con ' + n + ' equipos: ' + ms[100].toFixed(1) + ' ms (la más lenta, ' + ms[199].toFixed(1) + ' ms)');
    assert.ok(ms[100] < 80, 'cada lectura responde al instante: ' + ms[100].toFixed(1) + ' ms');
    assert.equal(await van(t), 'Van 200 de ' + n);
    // el mismo, por su otro IMEI: lo dice y no lo suma
    const doble = aqui.find((e) => e.imei2);
    await p.locator('.cnt-cab input').fill(doble.imei2); await p.locator('.cnt-cab input').press('Enter');
    assert.match(await plano(p.locator('.cnt-cab .mensajes')), new RegExp('^Ese ya está contado: IPHONE 17 256GB NEGRO · ' + doble.imei));
    assert.equal(await van(t), 'Van 200 de ' + n);

    // se recarga la página (el celular la cerró al bloquearse) y sigue donde iba
    await p.reload(); await p.waitForSelector('.cnt-cab'); await t.quieto();
    assert.equal(await van(t), 'Van 200 de ' + n);
    assert.match(await plano(p.locator('.cnt-cab .mensajes')), /^Sigue el conteo que empezó .+ hace/);
    // se va la red: se sigue contando; lo que no está en el inventario queda por consultar
    await red(t, false);
    await p.evaluate((l) => { const c = document.querySelector('.cnt-cab input'); l.forEach((x) => { c.value = x; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }); }, aqui.slice(200, n - 2).map((e) => e.imei).concat(imei(9001)));
    assert.equal(await van(t), 'Van ' + (n - 2) + ' de ' + n);
    await p.locator('[data-tab=sobran]').click();
    await lista(t, 'sobran').getByText('Sin conexión: falta consultar qué dice la app').waitFor({ timeout: 8000 });
    // sale de la pantalla y vuelve, todavía sin red
    await t.ir('inventario/contar'); await cnt(t, 'seguir').waitFor({ timeout: 8000 });
    assert.match(await plano(cnt(t, 'a-medias')), new RegExp('^Hay un conteo sin terminar BODEGA CENTRO: van ' + (n - 2) + ' de ' + n + '\\. Lo empezó .+ en este aparato\\. Seguir el conteo de BODEGA CENTRO Empezar otro$'));
    await cnt(t, 'seguir').click(); await p.waitForSelector('.cnt-cab', { timeout: 8000 });
    assert.equal(await van(t), 'Van ' + (n - 2) + ' de ' + n);
    await terminar(t);
    await ventana(t).getByText('Sin conexión con el servidor.').waitFor({ timeout: 8000 });
    await foto(t, 'celular-sin-red');
    await red(t, true);
    await ventana(t).getByRole('button', { name: 'Terminar y guardar' }).click();
    await aviso(t, 'El conteo de BODEGA CENTRO quedó guardado.'); await t.quieto();
    assert.equal(await p.evaluate(() => localStorage.getItem('jota_conteo')), null, 'ya no hay nada a medias');
    assert.deepEqual((await t.api('listarConteos')).map((c) => [c.bodega, c.habia, c.contados, c.faltaron, c.sobraron].join()), ['BODEGA CENTRO,' + n + ',' + (n - 1) + ',2,1'], 'quedó una sola vez');
    // él ve qué falta, pero no cuánto costó ni cómo darlo de baja
    const visto = await plano(p.locator('main'));
    assert.match(visto, /No se encontraron · 2 .*Sobran o están en otra parte · 1 .*La app decía: No está en el inventario/);
    assert.doesNotMatch(visto, /\$|[Cc]osto|Costó|Dar de baja|Anular/);
    assert.deepEqual(await chicos(t), []);
    assert.equal(await t.desborda(), false); assert.deepEqual(await salidos(t), []);
    assert.doesNotMatch(JSON.stringify(await excel(t, 'conteo')), /[Cc]osto/);
    await foto(t, 'asistente-resultado');

    // al administrador le llega el aviso, y lo abre
    await p.getByRole('button', { name: 'Salir' }).click(); await p.click('[data-entrar=admin]'); await p.waitForSelector('.btn-campana'); await t.quieto();
    await t.ir('inicio/avisos');
    const a = p.locator('.avi', { hasText: 'contó BODEGA CENTRO' });
    assert.match(await plano(a), new RegExp('contó BODEGA CENTRO\\. Debía haber ' + n + ': están ' + (n - 2) + ', faltan 2 y sobra 1\\. No se encontró: '));
    await a.click(); await aviso(t, 'No se encontraron · 2');
  }

  // ---------- El administrador, en el computador: qué hacer con cada diferencia ----------
  async function diferencias() {
    const t = await abrir({ rol: 'admin' }), p = t.page, norte = await bodega(t, 'BODEGA NORTE'), centro = await bodega(t, 'BODEGA CENTRO');
    const aqui = await hay(t, norte), alla = await hay(t, centro), n = aqui.length, nuevo = imei(1);
    const vendido = (await t.api('listarVentas')).ventas.flatMap((v) => (v.estado === 'anulada' ? [] : v.detalle.filter((d) => /^\d{15}$/.test(d.imei) && !d.devuelta).map((d) => ({ imei: d.imei, cliente: v.cliente })))).at(-1);
    const [vieja, mueve, f1, f2] = aqui.filter((e) => e.costo_total), resto = aqui.filter((e) => ![vieja, mueve, f1, f2].includes(e));
    await t.ir('inventario/bodega?b=' + norte.id);
    assert.match(await plano(p.locator('.cnt-linea')), /^Nunca se ha contado Contar bodega$/);
    await p.locator('.cnt-linea [data-cnt=contar]').click(); await t.quieto();
    // con el cursor en un botón, el lector igual cuenta (y su Enter no lo oprime)
    await cnt(t, 'terminar').focus();
    await lector(t, vieja.imei);
    assert.equal(await p.locator('dialog[open]').count(), 0);
    await lista(t, 'estan').locator('h2').click(); await p.evaluate(() => document.activeElement.blur());
    await lector(t, alla[0].imei);
    assert.equal(await van(t), 'Van 1 de ' + n);
    assert.match(await plano(p.locator('.cnt-cab .mensajes')), new RegExp(alla[0].imei + ' no debía estar aquí: quedó en "Sobran"\\. La app dice: En BODEGA CENTRO\\.$'));
    // un número mal escrito no se cuenta; con los últimos 4 basta si solo uno termina así
    await lector(t, nuevo.slice(0, 14) + (Number(nuevo[14]) + 1) % 10);
    assert.match(await plano(p.locator('.cnt-cab .mensajes')), /^Revise el IMEI \d+: parece tener un número mal/);
    await p.locator('.cnt-cab input').fill('');
    const cola = resto[0].imei.slice(-6);
    await lector(t, cola);
    assert.equal(await van(t), 'Van 2 de ' + n);
    // se pega el resto de una lista, con uno repetido
    await p.evaluate((texto) => { const d = new DataTransfer(); d.setData('text', texto); document.querySelector('.cnt-cab input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, resto.map((e) => e.imei).concat(alla[1].imei, vendido.imei, nuevo).join('\n'));
    assert.equal(await plano(p.locator('.cnt-cab .mensajes')), 'Se contaron ' + (resto.length - 1) + ' de aquí. 3 no debían estar aquí: quedaron en "Sobran". 1 ya estaba contado.');
    await lista(t, 'sobran').getByText(/Vendido a /).waitFor({ timeout: 8000 });
    const sobran = await plano(lista(t, 'sobran'));
    assert.match(sobran, /^Sobran o están en otra parte · 4 /);
    assert.match(sobran, new RegExp(nuevo + ' No está en el inventario'));
    assert.match(sobran, new RegExp(vendido.imei + ' · Vendido a ' + vendido.cliente + ' · factura '));
    // uno leído por error se quita y se vuelve a leer
    await lista(t, 'estan').locator('[data-imei="' + vieja.imei + '"] [data-cnt=quitar]').click();
    assert.equal(await van(t), 'Van ' + resto.length + ' de ' + n);
    await lector(t, vieja.imei);
    await foto(t, 'computador-contando');
    // leyó primero el otro IMEI de la caja, que no se había anotado al recibir el equipo
    const sin2 = resto.find((e) => !e.imei2 && /^\d{15}$/.test(e.imei)), otro = Array.from({ length: 10 }, (_, k) => sin2.imei.slice(0, 8) + '000001' + k).find((x) => x !== sin2.imei && luhn(x));
    await lista(t, 'estan').locator('[data-imei="' + sin2.imei + '"] [data-cnt=quitar]').click();
    await lector(t, otro, sin2.imei);
    assert.match(await plano(lista(t, 'sobran')), /otra parte · 5 /);
    assert.match(await plano(p.locator('.cnt-cab .mensajes')), new RegExp('^✓ .*' + sin2.imei + ' Si el ' + otro + ' es de esta misma caja, quítelo: es un solo equipo\\. Quitar el ' + otro + '$'));
    await p.setViewportSize({ width: 390, height: 844 }); assert.deepEqual(await salidos(t), []); await p.setViewportSize({ width: 1280, height: 900 });
    await p.getByRole('button', { name: 'Quitar el ' + otro }).click();
    assert.match(await plano(lista(t, 'sobran')), /otra parte · 4 /); assert.equal(await van(t), 'Van ' + (n - 3) + ' de ' + n);
    // mientras cuenta, otra persona saca uno de esta bodega
    await t.api('trasladarEquipo', { imei: mueve.imei, bodega_destino: centro.id });
    await cnt(t, 'terminar').click();
    assert.match(await plano(ventana(t)), /Faltan 3 por contar: .+ Si termina ahora, quedan como faltantes\. Sobran 4 o están en otra parte\./);
    await foto(t, 'computador-terminar');
    await ventana(t).getByRole('button', { name: 'Terminar y guardar' }).click();
    await aviso(t, 'El conteo de BODEGA NORTE quedó guardado.'); await t.quieto();
    const kpis = () => plano(p.locator('.kpis'));
    assert.match(await kpis(), new RegExp('^Debía haber ' + (n - 1) + ' Se contaron ' + (n + 1) + ' Faltaron 2 Sobraron 4 Costo de lo que falta ' + (await p.evaluate((x) => U.cop(x), f1.costo_total + f2.costo_total)).replace(/[$.]/g, '\\$&') + '$'));
    assert.match(await plano(lista(t, 'cambios')), new RegExp('^Cambiaron mientras se contaba · 1 .*' + mueve.imei + ' En BODEGA CENTRO Cambió Ver ficha$'));
    assert.deepEqual(await chicos(t), []);
    await foto(t, 'computador-resultado');
    const hojas = await excel(t, 'conteo');
    assert.deepEqual([hojas[0].filas.length, hojas[0].encabezados.at(-1), hojas[0].filas.find((f) => f[3] === f1.imei).slice(0, 1).concat(hojas[0].filas.find((f) => f[3] === f1.imei).slice(4))], [7, 'Costo', ['No se encontró', 'En BODEGA NORTE', 'En BODEGA NORTE', 'No', f1.costo_total]]);

    // traer para acá los dos que estaban en la otra bodega
    await p.getByRole('button', { name: 'Trasladar 2 para acá' }).click(); await ventana(t).getByRole('button', { name: 'Sí, trasladar' }).click();
    await aviso(t, 'Listo: ya están en BODEGA NORTE.');
    await lista(t, 'sobran').locator('[data-imei="' + alla[1].imei + '"]').getByText('Resuelto').waitFor();
    assert.equal((await hay(t, norte)).filter((e) => [alla[0].id, alla[1].id].includes(e.id)).length, 2);
    // recibir el que no existe: llega con su IMEI y la bodega puestos, y no se registra solo
    await lista(t, 'sobran').locator('[data-imei="' + nuevo + '"] [data-cnt=recibir]').click(); await t.quieto();
    assert.deepEqual(await p.evaluate(() => [document.querySelector('[aria-label="IMEI leído"]').value, document.querySelector('main select').closest('.card') ? 1 : 0]), [nuevo, 1]);
    assert.equal(await p.getByLabel('Bodega de llegada').inputValue(), norte.id);
    assert.equal(await t.api('buscarImei', { imei: nuevo }), null);
    await p.getByLabel('Producto (modelo)').fill('IPHONE 17 256GB AZUL'); await p.getByRole('button', { name: 'Registrar equipo' }).click();
    await aviso(t, /^Registrado: /);
    await p.goBack(); await t.quieto();
    assert.match(await plano(lista(t, 'sobran').locator('[data-imei="' + nuevo + '"]')), /IPHONE 17 256GB AZUL .* La app decía: No está en el inventario Hoy: En BODEGA NORTE Resuelto Ver ficha$/);
    // dar de baja uno de los que faltan
    await lista(t, 'faltan').locator('[data-imei="' + f1.imei + '"] [data-cnt=baja]').click();
    await ventana(t).getByText('Pérdida', { exact: true }).click();
    await ventana(t).getByRole('button', { name: 'Dar de baja' }).click();
    await aviso(t, 'quedó dado de baja'); await lista(t, 'faltan').getByText('Hoy: Dado de baja').waitFor();
    assert.match(await kpis(), /Faltaron 2 Hoy siguen faltando 1 /);

    // el historial, Bodegas y Por bodega
    await cnt(t, 'todos').click(); await t.quieto();
    assert.match(await plano(cnt(t, 'historial').locator('tbody tr').first()), new RegExp('^BODEGA NORTE \\S+ \\S+ \\S+ ' + (n - 1) + ' 2 4$'));
    assert.deepEqual((await excel(t, 'conteos'))[0].filas[0].slice(1), ['BODEGA NORTE', 'Administrador', n - 1, n + 1, 2, 4, '']);
    await t.ir('inventario/bodegas'); await aviso(t, 'Contada hoy · faltaron 2 y sobraron 4');
    await t.ir('inventario/bodega?b=' + norte.id); await p.getByRole('button', { name: 'Contada hoy · faltaron 2 y sobraron 4' }).click(); await t.quieto();
    // anular: queda marcado en el historial y la bodega vuelve a "Nunca se ha contado"
    await cnt(t, 'anular').click(); await ventana(t).getByLabel('Motivo').fill('Conteo de prueba'); await ventana(t).getByRole('button', { name: 'Anular conteo' }).click();
    await aviso(t, 'Este conteo está anulado. Motivo: Conteo de prueba');
    assert.equal(await p.locator('[data-cnt=baja], [data-cnt=recibir], .cnt-marca').count(), 0);
    await cnt(t, 'todos').click(); await t.quieto();
    assert.match(await plano(cnt(t, 'historial').locator('tbody tr').first()), /^BODEGA NORTE Anulado /);
    assert.match(await plano(p.locator('[data-contar="' + norte.id + '"]')), /Nunca se ha contado/);
  }

  // ---------- Con la cámara, en la bodega de un cliente, y cerrando la pestaña ----------
  async function conCamara() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    const b = (await t.api('listarBodegas')).find((x) => x.tipo === 'consignacion' && x.unidades === 2), suyos = await hay(t, b), norte = await bodega(t, 'BODEGA NORTE');
    await camara(t);
    await t.ir('inventario/contar'); await p.locator('[data-contar="' + b.id + '"]').click(); await t.quieto();
    await cnt(t, 'camara').click();
    await ver(t, suyos[0].imei); await dice(t, new RegExp('^Van 1 de 2\\s+✓ .*' + suyos[0].imei));
    // una caja que no está en el inventario: su serial, sus dos IMEI y el código del modelo son un solo equipo, que queda con el IMEI
    await ver(t, 'SF98CONTE77'); await dice(t, /no debía estar aquí/);
    await ver(t, '1PMXYZ3LLA', imei(801), 'SF98CONTE77', imei(802)); await dice(t, /Si ya está leyendo otra caja/); await p.waitForTimeout(700);
    await foto(t, 'camara');
    // y si primero lee el serial de una que sí está, que no se había anotado, tampoco cuenta doble
    await ver(t); await p.waitForTimeout(4300); await ver(t, 'SF98CONTE88'); await dice(t, /^Van 1 de 2\s+F98CONTE88 no debía/); await ver(t, 'SF98CONTE88', suyos[1].imei); await dice(t, new RegExp('^Van 2 de 2\\s+✓ .*' + suyos[1].imei + '\\s+El F98CONTE88 es de esta misma caja'));
    await ver(t); await ventana(t).getByRole('button', { name: 'Listo' }).click();
    assert.equal(await p.evaluate(() => window.camara.getTracks().some((x) => x.readyState === 'live')), false, 'la cámara queda apagada');
    assert.equal(await van(t), 'Van 2 de 2');
    await p.locator('[data-tab=sobran]').click();
    await lista(t, 'sobran').getByText('No está en el inventario').waitFor({ timeout: 6000 });
    assert.match(await plano(lista(t, 'sobran')), new RegExp('^Sobran o están en otra parte · 1 (' + imei(801) + '|' + imei(802) + ') No está en el inventario Quitar$'));
    assert.equal(await t.desborda(), false); assert.deepEqual(await salidos(t), []);
    assert.deepEqual(await chicos(t), []);

    // cierra la pestaña y abre la app otra vez: ofrece seguirlo, y para contar otra bodega hay que dejarlo
    const otra = await p.context().newPage(), t2 = Object.assign({}, t, { page: otra });
    await p.close();
    await otra.goto(t.url); await otra.click('[data-entrar=admin]'); await otra.waitForSelector('.btn-jota'); await otra.waitForTimeout(400);
    await otra.evaluate((x) => { location.hash = '#inventario/contar?b=' + x; }, norte.id);
    await otra.getByText('Primero termine el conteo de ' + b.nombre).waitFor({ timeout: 8000 });
    await cnt(t2, 'seguir').click(); await otra.waitForSelector('.cnt-cab');
    assert.equal(await van(t2), 'Van 2 de 2');
    await otra.goBack(); await cnt(t2, 'otro').click(); await ventana(t2).getByRole('button', { name: 'Borrar y empezar otro' }).click();
    await otra.locator('.cnt-cab').waitFor(); assert.match(await plano(otra.locator('.cnt-cab')), /^BODEGA NORTE Van 0 de /);
    assert.equal(await otra.evaluate(() => localStorage.getItem('jota_conteo')), null);
  }

  // ---------- Una caja tras otra: se apunta hasta que suene y se pasa a la siguiente ----------
  async function cajasSeguidas() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page, b = await bodega(t, 'BODEGA NORTE');
    await t.api('recibirLote', { bodega_id: b.id, producto_texto: 'IPHONE 17', capacidad: '256GB', color: 'NEGRO', procedencia: 'nuevo', unidades: [1, 2, 3].map((n) => ({ imei: imei(n) })) }); // sin anotarles el IMEI 2
    const n = (await hay(t, b)).length;
    await camara(t); await t.ir('inventario/contar?b=' + b.id); await cnt(t, 'camara').click();
    const apuntar = async (...codigos) => { await ver(t, ...codigos); await p.waitForFunction(() => window.sono, null, { timeout: 6000 }); const s = await p.evaluate(() => window.sono); await ver(t); await p.waitForTimeout(500); return s; };
    const sonaron = []; // del mismo modelo, tres de la app y tres que no están; la última muestra primero el IMEI que no se anotó
    for (const caja of [[1], [801], [2], [802], [803], [813, 3]]) sonaron.push(await apuntar(...caja.map(imei)));
    assert.deepEqual(sonaron, ['bien', 'mal', 'bien', 'mal', 'mal', 'bien']);
    // una que no está y no se le sigue apuntando no se cuenta: dice qué hacer
    await p.waitForTimeout(4000); await ver(t, imei(804)); await dice(t, 'El ' + imei(804) + ' no está en el inventario. Si la caja trae otro IMEI, apúntele a ese; si no, siga apuntando hasta que la cuente.');
    await ver(t); await foto(t, 'camara-no-esta');
    await ventana(t).getByRole('button', { name: 'Listo' }).click();
    assert.equal(await van(t), 'Van 3 de ' + n);
    await p.locator('[data-tab=sobran]').click(); await lista(t, 'sobran').getByText('No está en el inventario').first().waitFor({ timeout: 6000 });
    assert.match(await plano(lista(t, 'sobran')), new RegExp('^Sobran o están en otra parte · 3 ' + [803, 802, 801].map((x) => imei(x) + ' No está en el inventario Quitar').join(' ') + '$'));
    // al tocar dos veces "Quitar" no se va también el que sube
    await lista(t, 'sobran').locator('[data-cnt=quitar]').first().evaluate((b) => {
      const r = b.getBoundingClientRect(), clientX = r.left + 20, clientY = r.top + 15;
      [1, 2].forEach(() => document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch', clientX, clientY })));
    });
    assert.match(await plano(lista(t, 'sobran')), /otra parte · 2 /);
    assert.equal(await plano(p.locator('.cnt-cab .mensajes')), 'Se quitó del conteo: ' + imei(803) + '.');
  }

  // ---------- Datos raros: sin IMEI, el mismo IMEI en dos bodegas, y muchos en la bodega que no es ----------
  async function rarezas() {
    const t = await abrir({ rol: 'admin' }), p = t.page, b = await bodega(t, 'BODEGA CENTRO'), norte = await bodega(t, 'BODEGA NORTE'), ajenos = Array.from({ length: 310 }, (_, i) => imei(2000 + i));
    const [serial, sin, doble, cola, ...resto] = await hay(t, b), n = resto.length + 4;
    await p.evaluate(([con, sin, doble, bodega_id, ajenos]) => {
      const e = JSON.parse(sessionStorage.getItem('jota_demo_estado')), h = e.hojas.equipos, de = (id) => h.find((f) => f[h[0].indexOf('id')] === id), poner = (f, o) => { Object.keys(o).forEach((k) => { f[h[0].indexOf(k)] = o[k]; }); return f; };
      poner(de(con), { imei: '', serie: 'C02XYZ1234' }); poner(de(sin), { imei: '', imei2: '', serie: '' });
      h.splice(1, 0, poner(de(doble).slice(), { id: 'EQ-009000', bodega_id })); // el de la otra bodega está antes en la hoja
      ajenos.forEach((imei, i) => h.push(poner(de(doble).slice(), { id: 'EQ-00' + (9001 + i), imei, imei2: '', serie: '', bodega_id })));
      sessionStorage.setItem('jota_demo_estado', JSON.stringify(e));
    }, [serial.id, sin.id, doble.id, norte.id, ajenos]);
    await p.reload(); await p.waitForSelector('.btn-jota'); await t.ir('inventario/contar?b=' + b.id);
    assert.match(await plano(lista(t, 'faltan')), new RegExp('^Faltan por contar · ' + n + ' .* Sin IMEI( |$)'));
    await lector(t, 'SC02XYZ1234', doble.imei, cola.imei.slice(-6));
    assert.equal(await van(t), 'Van 3 de ' + n);
    await lector(t, cola.imei.slice(-6)); // otra vez los últimos números de uno que ya se contó
    assert.match(await plano(p.locator('.cnt-cab .mensajes')), new RegExp('^Ese ya está contado: .* · ' + cola.imei + '\\.$'));
    await p.evaluate((texto) => { const d = new DataTransfer(); d.setData('text', texto); document.querySelector('.cnt-cab input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, ajenos.concat(imei(9100)).join('\n'));
    await terminar(t); await aviso(t, 'El conteo de BODEGA CENTRO quedó guardado.'); await t.quieto();
    assert.match(await plano(p.locator('.kpis')), new RegExp('^Debía haber ' + n + ' Se contaron 314 Faltaron ' + (n - 3) + ' Sobraron 311 '));
    // el que no tiene IMEI era la caja que "no está en el inventario": al escribírselo, los dos quedan resueltos
    await lista(t, 'faltan').getByText('El que dice "Sin IMEI" no se puede escanear: si su caja quedó en "Sobran", no la reciba: escríbale ese IMEI en su ficha.').waitFor();
    await t.api('editarEquipo', { id: sin.id, imei: imei(9100) });
    // se trasladan de a 300, que es lo que recibe el servidor
    await p.getByRole('button', { name: 'Trasladar 300 para acá' }).click(); await ventana(t).getByRole('button', { name: 'Sí, trasladar' }).click();
    await aviso(t, 'Listo: ya están en BODEGA CENTRO.'); await p.getByRole('button', { name: 'Trasladar 10 para acá' }).waitFor();
    assert.match(await plano(lista(t, 'faltan').locator('[data-imei="Sin IMEI"]')), new RegExp(' Sin IMEI Hoy: En BODEGA CENTRO · sí estaba: se leyó como ' + imei(9100) + ' Resuelto Ver ficha$'));
    assert.match(await plano(lista(t, 'sobran').locator('[data-imei="' + imei(9100) + '"]')), /Resuelto Ver ficha$/);
    await foto(t, 'computador-sin-imei');
  }

  await Promise.all([muchos(), diferencias(), conCamara(), cajasSeguidas(), rarezas()]);
};
