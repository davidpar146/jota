'use strict';
/** Control: datos del negocio y logo, parámetros, usuarios y descargas. Administrador en computador y celular; el asistente no entra. */
const fs = require('node:fs');

/** Imagen hecha en el navegador → archivo para el campo de subir. dibujo(cx, ancho, alto) corre dentro de la página. */
async function imagen(p, nombre, tipo, ancho, alto, dibujo) {
  const b64 = await p.evaluate(([t, w, h, d]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    new Function('cx', 'w', 'h', d)(c.getContext('2d'), w, h);
    return c.toDataURL(t, 0.95).split(',')[1];
  }, [tipo, ancho, alto, dibujo]);
  return { name: nombre, mimeType: tipo, buffer: Buffer.from(b64, 'base64') };
}
/** Hojas de un .xlsx de xlsx.js (viene sin comprimir): {nombre: xml}. */
function hojasDe(ruta) {
  const b = fs.readFileSync(ruta), partes = {};
  for (let i = 0; b.readUInt32LE(i) === 0x04034b50;) {
    const tam = b.readUInt32LE(i + 18), n = b.readUInt16LE(i + 26), ini = i + 30 + n + b.readUInt16LE(i + 28);
    partes[b.toString('utf8', i + 30, i + 30 + n)] = b.toString('utf8', ini, ini + tam);
    i = ini + tam;
  }
  const nombres = [...partes['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  return Object.fromEntries(nombres.map((n, i) => [n, partes[`xl/worksheets/sheet${i + 1}.xml`]]));
}

module.exports = async ({ abrir, assert, foto }) => {
  await Promise.all([computador(), celular(), asistente()]);

  // ---------- administrador en computador ----------
  async function computador() {
    const t = await abrir({ rol: 'admin' }), p = t.page;
    const campo = (etiqueta) => p.locator('main').getByLabel(etiqueta, { exact: true });
    const boton = (texto) => p.getByRole('button', { name: texto, exact: true });
    const mensaje = () => p.locator('main .ctl-hecho').innerText();

    // MI NEGOCIO: la vista de la remisión cambia mientras se escribe
    await t.ir('control/empresa');
    const vista = p.locator('.ctl-hoja');
    await foto(t, 'pc-empresa');
    await p.getByLabel('Correo').fill('ventas@');
    await boton('Guardar datos').click();
    await p.getByText('Revise el correo "ventas@"').waitFor();
    await p.getByLabel('Correo').fill('ventas@ejemplo.com');
    await p.getByLabel('Nombre del negocio').fill('NEGOCIO DE EJEMPLO');
    assert.match(await vista.innerText(), /NEGOCIO DE EJEMPLO[\s\S]*ventas@ejemplo\.com/);
    // el texto sugerido no reemplaza lo escrito sin preguntar
    const cond = p.getByLabel('Garantía y condiciones'), original = await cond.inputValue();
    assert.ok(original.length > 20, 'la demostración ya trae condiciones');
    await p.getByText('Ver un texto sugerido').click();
    await boton('Usar este texto').click();
    await p.locator('dialog[open]').getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await cond.inputValue(), original);
    await boton('Usar este texto').click();
    await p.locator('dialog[open] [data-si="1"]').click();
    assert.match(await vista.innerText(), /Equipos usados: 30 días de garantía/);
    // el documento sale como en la remisión de verdad: solo números = NIT; una cédula se escribe con C.C.
    const doc = campo(/^NIT o cédula/), docAntes = await doc.inputValue();
    await doc.fill('1020304050');
    assert.match(await vista.innerText(), /\nNIT 1020304050\n[\s\S]*Entregado a: [\s\S]*Condiciones y garantía/);
    await p.getByText('Si es su cédula, escriba C.C. antes del número').waitFor();
    await doc.fill('C.C. 1020304050');
    assert.match(await vista.innerText(), /\nC\.C\. 1020304050\n/);
    assert.equal(await p.getByText('Si es su cédula').count(), 0);
    await doc.fill(docAntes);
    const veces = async () => (await t.api('getBitacora', { limite: 50 })).filter((b) => b.accion === 'guardarEmpresa').length, vecesAntes = await veces();
    await boton('Guardar datos').dblclick();
    await p.locator('.ctl-hecho').waitFor();
    assert.match(await mensaje(), /Datos guardados/);
    let emp = await t.api('getEmpresa');
    assert.deepEqual([emp.nombre, emp.correo, emp.condiciones.split('\n').length], ['NEGOCIO DE EJEMPLO', 'ventas@ejemplo.com', 6]);
    assert.equal(await veces() - vecesAntes, 1, 'tocar dos veces guarda una sola vez');

    // LOGO: transparente y grande, foto pesada, SVG sin medidas; todos deben caber en una celda (45.000 letras)
    const archivo = p.locator('.ctl-logo input[type=file]'), prev = p.locator('.ctl-logo-caja img');
    const subir = async (f) => { await archivo.setInputFiles(f); await p.waitForFunction(() => !/Preparando la imagen/.test(document.querySelector('.ctl-logo').innerText)); };
    const leer = () => prev.evaluate((im) => {
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const cx = c.getContext('2d'); cx.drawImage(im, 0, 0);
      return { tipo: im.src.slice(5, im.src.indexOf(';')), letras: im.src.length, w: c.width, h: c.height, esquina: cx.getImageData(0, 0, 1, 1).data[3] };
    });
    await subir({ name: 'carta.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 no es una imagen') });
    await p.getByText('No se pudo abrir esa imagen').waitFor();
    await subir(await imagen(p, 'blanco.png', 'image/png', 300, 100, 'cx.fillStyle="#fff";cx.fillRect(50,20,200,60)'));
    await p.getByText('Ese logo es blanco').waitFor();
    // foto de celular con mucho detalle: 2.000 × 1.500 con ruido
    await subir(await imagen(p, 'foto.jpg', 'image/jpeg', 2000, 1500, 'var s=7;for(var i=0;i<9000;i++){s=(s*16807)%2147483647;cx.fillStyle="hsl("+(s%360)+",70%,"+(20+s%60)+"%)";cx.fillRect(s%w,(s>>8)%h,60,60)}'));
    let l = await leer();
    assert.ok(l.letras < 45000 && l.w <= 480 && l.w >= 40, JSON.stringify(l));
    await foto(t, 'pc-logo-foto');
    await subir({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" rx="4" fill="#1F4E8C"/><circle cx="12" cy="10" r="6" fill="#fff"/></svg>') });
    l = await leer();
    assert.deepEqual([l.tipo, l.w, l.h], ['image/png', 480, 240], 'el SVG se convierte a imagen grande y nítida');
    // logo de 1.600 × 1.200 con mucho borde transparente: se recorta a lo dibujado (800 × 300 → 480 × 180) y sigue transparente
    await subir(await imagen(p, 'logo.png', 'image/png', 1600, 1200, 'cx.fillStyle="#1F4E8C";cx.beginPath();cx.ellipse(800,600,400,150,0,0,7);cx.fill();cx.fillStyle="#fff";cx.font="bold 170px sans-serif";cx.textAlign="center";cx.fillText("EJEMPLO",800,660)'));
    l = await leer();
    assert.deepEqual([l.tipo, l.w, l.h, l.esquina], ['image/png', 480, 180, 0]);
    assert.equal(await vista.locator('img').count(), 1, 'también se ve en la remisión antes de guardar');
    assert.equal((await t.api('getEmpresa')).logo, '', 'elegirlo no lo guarda');
    await boton('Guardar logo').click();
    await p.getByText('Logo guardado').waitFor();
    emp = await t.api('getEmpresa');
    assert.ok(emp.logo.startsWith('data:image/png;base64,') && emp.logo.length < 45000);
    await foto(t, 'pc-empresa-logo');
    await t.ir('control/bitacora'); await t.ir('control/empresa');
    assert.equal(await prev.count(), 1, 'al volver sigue ahí');
    await boton('Quitar').click();
    await p.locator('dialog[open]').getByRole('button', { name: 'Quitar', exact: true }).click();
    await p.getByText('Logo quitado').waitFor();
    assert.equal((await t.api('getEmpresa')).logo, '');
    // quien elige un logo y toca Guardar datos espera que queden las dos cosas
    await subir({ name: 'logo.svg', mimeType: '', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="30"><rect width="90" height="30" fill="#2E6B5E"/></svg>') });
    await p.getByLabel('Ciudad').fill('Ciudad Ejemplo');
    await boton('Guardar datos').click();
    await p.getByText('Datos y logo guardados').waitFor();
    emp = await t.api('getEmpresa');
    assert.deepEqual([emp.ciudad, emp.logo.slice(0, 15)], ['Ciudad Ejemplo', 'data:image/png;']);

    // PARÁMETROS
    await t.ir('control/parametros');
    const regla = (k) => p.locator(`[data-clave="${k}"]`), num = (k) => regla(k).locator('input');
    const barra = p.locator('.ctl-barra');
    assert.equal(await barra.isVisible(), false, 'sin cambios no hay nada que guardar');
    await foto(t, 'pc-parametros');
    await num('plazo_credito').fill('20');
    assert.equal(await regla('plazo_credito').locator('.ctl-ejemplo').innerText(), await p.evaluate(() => 'Una factura de hoy vencería el ' + U.fecha(UI.masDias(U.hoyISO(), 20)) + '.'));
    await num('interes_mensual').fill('3,5'); // 4.000.000 × 3,5 % = 140.000
    assert.match(await regla('interes_mensual').innerText(), /quieto 30 días le cuesta \$\s140\.000/);
    const redondeo = regla('redondeo_precio').locator('select'), redAntes = await redondeo.evaluate((n) => n.selectedOptions[0].text);
    // 3.412.300 → 3.450.000 de a 50.000, o 3.500.000 de a 100.000 (los datos de Márgenes pueden traer otro redondeo)
    const [redAhora, precio] = redAntes === '$50.000' ? ['$100.000', '3.500.000'] : ['$50.000', '3.450.000'];
    await redondeo.selectOption({ label: redAhora });
    assert.ok((await regla('redondeo_precio').innerText()).replace(/\s/g, ' ').includes('se sugiere en $ ' + precio));
    assert.match(await barra.innerText(), /3 cambios sin guardar\./);
    // amarillo después del rojo: avisa al escribir y no deja guardar
    await num('semaforo_credito_amarillo').fill('30');
    await p.locator('[data-grupo="credito"] .ctl-escala').getByText('El amarillo debe empezar antes que el rojo').waitFor();
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    assert.equal(await barra.locator('.aviso.error').innerText(), 'En "Ventas a crédito", el amarillo debe empezar antes que el rojo.');
    assert.equal(await num('semaforo_credito_amarillo').evaluate((n) => n === document.activeElement), true, 'lleva al dato que hay que corregir');
    assert.equal((await t.api('getParametros')).grupos[0].items[0].valor, 15, 'no se guardó nada');
    await foto(t, 'pc-parametros-error');
    await num('semaforo_credito_amarillo').fill('15');
    await num('plazo_credito').fill('400');
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    assert.equal(await barra.locator('.aviso.error').innerText(), '"Plazo para pagar" debe estar entre 1 y 365 días.');
    await num('plazo_credito').fill('20');
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    await p.locator('.ctl-hecho').waitFor();
    assert.deepEqual((await mensaje()).split('\n').map((x) => x.trim()).filter(Boolean), ['Guardado.', 'Plazo para pagar: 15 días → 20 días', `Redondear los precios a: ${redAntes} → ${redAhora}`, 'Interés mensual del capital: 3 % al mes → 3,5 % al mes', 'Deshacer']);
    await foto(t, 'pc-parametros-guardado');
    await boton('Deshacer').click();
    await p.getByText('Todo volvió a como estaba').waitFor();
    assert.equal(await num('plazo_credito').inputValue(), '15');
    assert.equal(await num('interes_mensual').inputValue(), '3');
    // numeración: se escribe como sale en el papel, avisa antes de cambiar y después no deja bajar
    const sig = async () => (await t.api('getParametros')).grupos.flatMap((g) => g.items).find((i) => i.clave === 'siguiente_factura');
    const antes = await sig(), meta = antes.valor + 200;
    assert.equal(await num('siguiente_factura').inputValue(), antes.muestra);
    await num('siguiente_factura').fill(String(meta));
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    const conf = p.locator('dialog[open]');
    await conf.getByText(/quedan sin usar/).waitFor();
    await foto(t, 'pc-numeracion');
    await conf.locator('[data-si="1"]').click();
    await p.locator('.ctl-hecho').waitFor();
    assert.equal(await p.locator('.ctl-hecho').getByRole('button', { name: 'Deshacer' }).count(), 0, 'la numeración no se devuelve');
    assert.equal((await sig()).valor, meta);
    await num('siguiente_factura').fill(antes.muestra);
    assert.match(await regla('siguiente_factura').innerText(), /Solo puede subir/);
    // con cambios sin guardar, los botones que llevan a otra pantalla preguntan
    await boton('Ir a Márgenes').click();
    await conf.getByText('se pierde lo que escribió').waitFor();
    await conf.getByRole('button', { name: 'Cancelar' }).click();
    assert.match(await p.evaluate(() => location.hash), /control\/parametros/);
    await boton('Descartar').click();
    assert.equal(await barra.isVisible(), false);
    assert.doesNotMatch(await p.locator('main').innerText(), /oauth|contador|_/i, 'sin nombres técnicos en pantalla');

    // USUARIOS
    await t.ir('control/usuarios');
    const fila = (texto) => p.locator('.ctl-usuarios tbody tr', { hasText: texto });
    assert.match(await fila('alguien@ejemplo.com').innerText(), /Sin acceso/);
    const mia = fila('Usted');
    assert.equal(await mia.locator('[data-accion="quitar"]').count(), 0, 'nadie se quita el acceso a sí mismo');
    await foto(t, 'pc-usuarios');
    await p.getByRole('button', { name: 'Agregar usuario' }).click();
    const ventana = p.locator('dialog[open]');
    await ventana.getByLabel('Correo de Google').fill('nueva.persona@gmal.com');
    assert.match(await ventana.innerText(), /¿Quiso escribir @gmail\.com\?/);
    await ventana.getByLabel('Correo de Google').fill('Nueva.Persona@ejemplo.com');
    await ventana.getByRole('button', { name: 'Agregar', exact: true }).click();
    await ventana.getByText('Escriba el nombre.').waitFor();
    await ventana.getByLabel('Nombre', { exact: false }).last().fill('Nueva Persona');
    await foto(t, 'pc-usuario-nuevo');
    await ventana.getByRole('button', { name: 'Agregar', exact: true }).click();
    await p.locator('.ctl-hecho').waitFor();
    assert.match(await mensaje(), /Nueva Persona ya puede entrar como asistente/);
    assert.match(await fila('nueva.persona@ejemplo.com').innerText(), /Asistente[\s\S]*Con acceso/);
    await foto(t, 'pc-usuario-agregado');
    // repetido: no cambia al que ya estaba
    await p.getByRole('button', { name: 'Agregar usuario' }).click();
    await ventana.getByLabel('Correo de Google').fill('nueva.persona@ejemplo.com');
    await ventana.getByLabel('Nombre', { exact: false }).last().fill('Otra');
    await ventana.getByRole('button', { name: 'Agregar', exact: true }).click();
    await ventana.getByText('Ese correo ya está en la lista: Nueva Persona').waitFor();
    // otra persona con el mismo nombre: avisa, y se puede seguir
    const largo = 'una.persona.con.un.correo.larguisimo.de.verdad@empresa-importadora-de-ejemplo.com';
    await ventana.getByLabel('Correo de Google').fill(largo);
    await ventana.getByLabel('Nombre', { exact: false }).last().fill('nueva persona');
    await ventana.getByRole('button', { name: 'Agregar', exact: true }).click();
    const pregunta = p.locator('dialog[open]').filter({ hasText: 'Ya hay otra persona que se llama Nueva Persona' });
    await pregunta.waitFor();
    await foto(t, 'pc-usuario-repetido');
    await pregunta.getByRole('button', { name: 'Cancelar' }).click();
    await ventana.getByLabel('Nombre', { exact: false }).last().fill('Persona Dos');
    await ventana.getByRole('button', { name: 'Agregar', exact: true }).click();
    await p.getByText('Persona Dos ya puede entrar').waitFor();
    // un correo larguísimo no saca de la vista los botones de la ventana
    await p.setViewportSize({ width: 390, height: 844 });
    for (const accion of ['cambiar', 'quitar']) {
      await fila(largo).locator(`[data-accion="${accion}"]`).click();
      assert.equal(await ventana.evaluate((n) => n.scrollWidth > n.clientWidth + 1), false, accion + ': la ventana no se sale a lo ancho');
      await foto(t, 'cel-correo-largo-' + accion);
      await ventana.getByRole('button', { name: 'Cancelar' }).click();
    }
    assert.equal(await fila(largo).evaluate((n) => [...n.querySelectorAll('b, small')].some((x) => x.getBoundingClientRect().right > n.getBoundingClientRect().right)), false, 'en la lista se lee completo');
    await p.setViewportSize({ width: 1280, height: 900 });
    // el nombre propio sí se cambia; el rol y el acceso no
    await mia.locator('[data-accion="cambiar"]').click();
    assert.equal(await ventana.locator('.seg').count(), 0);
    await ventana.getByText('solo los puede cambiar otro administrador').waitFor();
    await ventana.getByRole('button', { name: 'Cancelar' }).click();
    // cambiar el rol y deshacer
    await fila('nueva.persona').locator('[data-accion="cambiar"]').click();
    await ventana.locator('.seg [data-id="admin"]').click();
    await ventana.getByRole('button', { name: 'Guardar', exact: true }).click();
    await p.getByText('ahora es administrador').waitFor();
    await boton('Deshacer').click();
    await p.getByText('volvió a ser asistente').waitFor();
    // quitar el acceso y devolverlo
    await fila('nueva.persona').locator('[data-accion="quitar"]').click();
    await foto(t, 'pc-usuario-quitar');
    await ventana.getByRole('button', { name: 'Quitar acceso' }).click();
    await p.getByText('Nueva Persona ya no puede entrar').waitFor();
    assert.match(await fila('nueva.persona').innerText(), /Sin acceso/);
    assert.equal((await t.api('listarUsuarios')).find((u) => u.email === 'nueva.persona@ejemplo.com').activo, false);
    await boton('Deshacer').click();
    await p.getByText('tiene acceso otra vez').waitFor();
    // lo que hizo cada quien: la persona nueva también sale en el filtro de la bitácora
    await fila('nueva.persona').locator('[data-accion="actividad"]').click(); await t.quieto();
    const filtro = p.locator('main select');
    assert.equal(await filtro.evaluate((n) => n.selectedOptions[0] && n.selectedOptions[0].text), 'Nueva Persona');
    await p.getByText('No hay cambios con ese filtro').waitFor();
    await filtro.selectOption({ label: 'Administrador' }); await t.quieto();
    assert.match(await p.locator('main table').innerText(), /Cambió un usuario[\s\S]*Nueva Persona/);
    await foto(t, 'pc-bitacora');

    // EXPORTAR: los dos archivos se leen y no llevan nada delicado
    await t.ir('control/exportar');
    const bajar = async (id) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(`[data-exportar="${id}"]`)]); return { nombre: d.suggestedFilename(), hojas: hojasDe(await d.path()) }; };
    const r = await bajar('resumen');
    assert.match(r.nombre, /^JOTA_resumen_\d{4}-\d\d-\d\d\.xlsx$/);
    assert.deepEqual(Object.keys(r.hojas), ['Inventario', 'Bodegas', 'Cartera', 'Facturas', 'Consignación', 'Bitácora']);
    assert.match(r.hojas['Bitácora'], /Vendedor de ejemplo/);
    const [ult] = await t.api('getBitacora', { limite: 1 });
    assert.ok(r.hojas['Bitácora'].includes('>Qué hizo<') && r.hojas['Bitácora'].includes('>' + (ult.accion_texto || ult.accion) + '<'), 'con las mismas palabras de la pantalla Bitácora');
    const c = await bajar('copia_completa');
    assert.match(c.nombre, /^JOTA_copia_completa_\d{4}-\d\d-\d\d\.xlsx$/);
    ['Equipos', 'Facturas', 'Clientes y proveedores', 'Bancos y caja', 'Usuarios', 'Parámetros', 'Bitácora'].forEach((n) => assert.ok(c.hojas[n], n));
    assert.match(c.hojas.Usuarios, /nueva\.persona@ejemplo\.com/);
    assert.match(c.hojas['Parámetros'], /NEGOCIO DE EJEMPLO/);
    assert.match(c.hojas['Bitácora'], /Cambió un usuario/, 'la bitácora sale en palabras');
    assert.doesNotMatch(Object.values(c.hojas).join(''), /oauth_client_id|data:image|contador_/);
    await p.getByText(/JOTA_copia_completa_.*con \d+ hojas/).waitFor();
    await p.locator('.ctl-descarga').nth(1).getByText('Ver qué trae').click();
    await foto(t, 'pc-exportar');

    // La red se corta justo al guardar: el servidor confirma que ya quedó, pero sin los datos. Debe decirlo, no quedarse callado.
    await p.evaluate(() => { const o = API.llamar; API.llamar = (a, d, x) => o(a, d, x).then((v) => (/^guardar/.test(a) ? null : v)); });
    await t.ir('control/empresa');
    await p.getByLabel('Ciudad').fill('Otra Ciudad');
    await boton('Guardar datos').click();
    await p.getByText('Datos guardados').waitFor();
    assert.match(await vista.innerText(), /Otra Ciudad/);
    await t.ir('control/parametros');
    await num('plazo_credito').fill('21');
    await p.getByRole('button', { name: 'Guardar cambios' }).click();
    await p.getByText('Quedó guardado.').waitFor(); await t.quieto();
    assert.equal(await num('plazo_credito').inputValue(), '21');
    await t.ir('control/usuarios');
    await fila('nueva.persona').locator('[data-accion="quitar"]').click();
    await ventana.getByRole('button', { name: 'Quitar acceso' }).click();
    await p.getByText('Quedó guardado.').waitFor(); await t.quieto();
    assert.match(await fila('nueva.persona').innerText(), /Sin acceso/);
  }

  // ---------- administrador en celular ----------
  async function celular() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    for (const op of ['empresa', 'parametros', 'usuarios', 'exportar']) {
      await t.ir('control/' + op);
      assert.equal(await t.desborda(), false, op + ' no se sale a lo ancho');
      const bajos = await p.evaluate(() => [...document.querySelector('main > .pila').querySelectorAll('button, input:not([type=checkbox]):not(.sr), select, summary')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 39.5).map((b) => (b.innerText || b.getAttribute('aria-label') || b.type) + ' ' + b.getBoundingClientRect().height));
      assert.deepEqual(bajos, [], op + ': todo se puede tocar con el dedo');
      await foto(t, 'cel-' + op);
    }
    // cambiar una regla y quitar el acceso, con el dedo
    await t.ir('control/parametros');
    // la barra de guardar no tapa lo que se está cambiando: ni una lista al borde de abajo, ni cuando ya van muchos cambios
    const seVe = (l) => l.evaluate((n) => n.getBoundingClientRect().bottom <= document.querySelector('.ctl-barra').getBoundingClientRect().top);
    const lista = p.locator('[data-clave="redondeo_precio"] select');
    await lista.evaluate((n) => scrollBy(0, n.getBoundingClientRect().bottom - innerHeight + 10));
    assert.ok(await lista.evaluate((n) => n.getBoundingClientRect().bottom > innerHeight - 40), 'quedó abajo del todo');
    await lista.selectOption({ label: 'Sin redondear' });
    assert.match(await p.locator('.ctl-barra').innerText(), /1 cambio sin guardar: Redondear los precios a\./);
    assert.ok(await seVe(lista), 'se ve lo que se eligió');
    for (const k of ['plazo_credito', 'semaforo_credito_rojo', 'semaforo_consig_rojo', 'interes_mensual', 'siguiente_factura', 'tasa_monto_referencia']) {
      const dato = p.locator(`[data-clave="${k}"] input`);
      await dato.click();
      await p.keyboard.press('End');
      await p.keyboard.type('1');
      assert.ok(await seVe(dato), k + ': no lo tapa la barra');
    }
    await foto(t, 'cel-parametros-varios');
    await p.getByRole('button', { name: 'Descartar', exact: true }).tap();
    await p.locator('[data-clave="semaforo_consig_rojo"] input').fill('5');
    assert.match(await p.locator('[data-grupo="consignacion"] .ctl-escala').innerText(), /Al día: el mismo día[\s\S]*Amarillo: 1 a 4 días[\s\S]*Rojo: 5 días o más/);
    assert.equal(await t.desborda(), false);
    await foto(t, 'cel-parametros-barra').catch(() => {});
    await p.getByRole('button', { name: 'Guardar cambios' }).tap();
    await p.getByText('Consignación en rojo desde: 2 días → 5 días').waitFor();
    assert.ok(await p.locator('.ctl-hecho').evaluate((n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'el resultado queda a la vista');
    await t.ir('control/usuarios');
    await p.getByRole('button', { name: 'Agregar usuario' }).tap();
    await p.locator('dialog[open]').getByLabel('Correo de Google').fill('desde.celular@ejemplo.com');
    await p.locator('dialog[open]').getByLabel('Nombre', { exact: false }).last().fill('Desde Celular');
    await foto(t, 'cel-usuario-nuevo');
    await p.locator('dialog[open]').getByRole('button', { name: 'Agregar', exact: true }).tap();
    await p.getByText('Desde Celular ya puede entrar').waitFor();
    assert.equal(await t.desborda(), false);
    await foto(t, 'cel-usuario-agregado');
    // alguien quedó en la hoja con el rol mal escrito: se le quita el acceso sin problema y, al devolvérselo, la app pide el rol
    await p.evaluate(() => {
      const d = JSON.parse(sessionStorage.getItem('jota_demo_estado')), l = d.hojas.usuarios;
      l.find((f) => f[0] === 'desde.celular@ejemplo.com')[l[0].indexOf('rol')] = 'vendedor';
      sessionStorage.setItem('jota_demo_estado', JSON.stringify(d));
    });
    await p.reload();
    await p.waitForSelector('.btn-jota');
    await t.ir('control/usuarios');
    const suya = p.locator('.ctl-usuarios tbody tr').filter({ hasText: 'desde.celular@ejemplo.com' }), ventana = p.locator('dialog[open]');
    assert.match(await suya.innerText(), /No puede entrar: falta el rol/);
    await suya.getByRole('button', { name: /Quitar el acceso/ }).tap();
    await ventana.getByRole('button', { name: 'Quitar acceso' }).tap();
    await p.getByText('Desde Celular ya no puede entrar').waitFor();
    await suya.getByRole('button', { name: /Dar acceso/ }).tap();
    await ventana.getByRole('button', { name: 'Dar acceso' }).tap();
    await ventana.getByText('Elija el rol: administrador o asistente.').waitFor();
    await foto(t, 'cel-dar-acceso-sin-rol');
    await ventana.getByText('Asistente', { exact: true }).tap();
    await ventana.getByRole('button', { name: 'Dar acceso' }).tap();
    await p.getByText('Desde Celular ya puede entrar otra vez').waitFor();
    assert.match(await suya.innerText(), /Asistente[\s\S]*● Con acceso/);
  }

  // ---------- asistente ----------
  async function asistente() {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    await p.click('.btn-jota');
    await p.waitForTimeout(500);
    const menu = await p.evaluate(() => (document.querySelector('.menu-capa, [role=dialog], dialog[open]') || document.body).innerText);
    assert.match(menu, /Inventario/);
    assert.doesNotMatch(menu, /Control|Parámetros|Usuarios|Mi negocio|Exportar todo/);
    await foto(t, 'cel-asistente-menu');
    await p.keyboard.press('Escape');
    for (const op of ['empresa', 'parametros', 'usuarios', 'exportar']) {
      await t.ir('control/' + op);
      assert.match(await p.evaluate(() => location.hash), /^#inicio\/resumen/, op + ': lo devuelve al inicio');
      assert.equal(await p.locator('[class^="ctl-"], [class*=" ctl-"]').count(), 0);
    }
    for (const [accion, data] of [['getParametros', {}], ['guardarParametros', { valores: { plazo_credito: 90 } }], ['guardarEmpresa', { nombre: 'X' }], ['guardarLogo', { logo: '' }], ['listarUsuarios', {}], ['guardarUsuario', { email: 'x@ejemplo.com', nombre: 'X', rol: 'admin' }], ['exportarTodo', {}]]) {
      assert.equal(await p.evaluate(([a, d]) => API.llamar(a, d).then(() => 'PASÓ', (e) => e.code), [accion, data]), 'FORBIDDEN', accion);
    }
  }
};
