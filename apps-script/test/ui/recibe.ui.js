'use strict';
/** Quién recibe (nombre y cédula): se escribe una vez, se recuerda para ese cliente y sale en la firma de la remisión y en el mensaje. En la venta y en la entrega en consignación, con el asistente. */
const QUIEN = 'PEDRO DE PRUEBA, C.C. 1.000.000', BETA = 'TE-000003';
module.exports = async ({ abrir, assert, foto }) => {
  const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
  p.setDefaultTimeout(12000);
  const libres = (await t.api('listarEquipos', {})).filter((e) => e.estado === 'disponible' && /^\d{15}$/.test(e.imei));
  const cot = (await t.api('cotizar', { cliente_id: BETA, equipos: libres.map((e) => e.id) })).equipos.filter((e) => e.sugerido);
  const [uno, dos] = cot, nombre = (await t.api('getTercero', { id: BETA })).tercero.nombre;
  const agregar = async (e) => { const c = p.getByRole('textbox', { name: 'Buscar equipo' }); await c.fill(e.imei); await c.press('Enter'); };
  const recibe = p.getByRole('textbox', { name: /^Quién recibe/ }), sugeridos = p.getByRole('group', { name: 'Ya han recibido' });

  const conPrecio = () => p.waitForFunction(() => { const n = document.querySelector('.vta-linea'); return n && n.querySelector('input').value && !/Calculando/.test(n.innerText); });

  // ---- en la venta
  await t.ir('ventas/nueva?cliente=' + BETA);
  await agregar(uno);
  await conPrecio();
  assert.equal(await sugeridos.isVisible(), false, 'nadie ha recibido todavía');
  await recibe.fill('  ' + QUIEN + ' ');
  // la venta a medias también lo guarda
  await p.reload(); await p.waitForSelector('.btn-jota');
  await p.getByRole('button', { name: 'Seguir con esa' }).click();
  await conPrecio();
  assert.equal(await recibe.inputValue(), QUIEN);
  await recibe.scrollIntoViewIfNeeded();
  await foto(t, 'venta');
  assert.equal(await t.desborda(), false);
  await p.click('[data-guardar-venta]');
  await p.locator('[data-venta-guardada]').waitFor();
  const id = await p.locator('[data-venta-guardada]').getAttribute('data-venta-guardada');
  assert.equal((await t.api('getVenta', { id })).recibe, QUIEN);
  await p.getByRole('button', { name: 'Enviar remisión' }).click();
  await p.locator('.doc-firmas').getByText(QUIEN).waitFor();
  assert.match(await p.locator('.doc-hoja').innerText(), new RegExp(nombre), 'el cliente sigue saliendo arriba');
  await foto(t, 'remision', p.locator('.doc-hoja'));
  await p.locator('dialog[open]').getByRole('button', { name: 'Cerrar' }).first().click();
  await p.getByRole('button', { name: 'Ver factura' }).click();
  await p.locator('.vta-ficha').getByText(QUIEN).waitFor();
  await p.locator('dialog[open]').getByRole('button', { name: 'Cerrar' }).first().click();

  // ---- en la siguiente se escoge con un toque; al cambiar de cliente, no se le queda el del anterior
  await t.ir('inicio/resumen'); await t.ir('ventas/nueva?cliente=' + BETA);
  await sugeridos.getByRole('button', { name: QUIEN }).click();
  assert.notEqual(await p.evaluate(() => document.activeElement.tagName), 'INPUT', 'en el celular no se abre el teclado: ya quedó escrito');
  assert.equal(await recibe.inputValue(), QUIEN);
  assert.equal(await sugeridos.isVisible(), false);
  await p.getByRole('combobox', { name: 'Cliente' }).fill('alfa'); await p.getByRole('option', { name: /CLIENTE ALFA/i }).click();
  assert.equal(await recibe.inputValue(), '');

  // ---- en la entrega en consignación
  await t.ir('inicio/resumen'); await t.ir('cartera/consignacion?tab=entregar&t=' + BETA + '&equipos=' + dos.id);
  await p.waitForFunction(() => { const i = document.querySelector('.cs-elegido-precio input'); return i && i.value; });
  await sugeridos.getByRole('button', { name: QUIEN }).click();
  await recibe.scrollIntoViewIfNeeded();
  await foto(t, 'consignacion');
  assert.equal(await t.desborda(), false);
  await p.getByRole('button', { name: 'Entregar', exact: true }).last().click();
  await p.getByRole('button', { name: 'Enviar remisión de consignación' }).click();
  await p.locator('.doc-firmas').getByText(QUIEN).waitFor();
  await p.locator('dialog[open]').getByRole('button', { name: 'Cerrar' }).first().click();
  await p.getByText('Recibió: ' + QUIEN).first().waitFor();
  await t.cerrar();
};
