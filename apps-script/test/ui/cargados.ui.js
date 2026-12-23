'use strict';
/** Un equipo que vino en la carga inicial sin costo: el precio que se sugiere es el de esa carga y puede estar viejo. Se dice en Nueva venta, Entregar y Precio sugerido, a los dos roles. */
const texto = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
module.exports = async ({ abrir, assert, foto }) => {
  const IMEI = '350000990000014';
  for (const rol of ['asistente', 'admin']) {
    const t = await abrir({ rol, movil: true }), p = t.page, espera = rol === 'admin' ? /puede estar viejo: (revíselo|no se conoce el costo)/ : /puede estar viejo[.:] confírmelo con el administrador/i;
    await p.evaluate((imei) => { // la demostración guarda sus hojas en la pestaña del navegador para sobrevivir a una recarga
      const e = JSON.parse(sessionStorage.getItem('jota_demo_estado')), poner = (n, o) => e.hojas[n].push(e.hojas[n][0].map((c) => (o[c] === undefined ? '' : o[c])));
      const bodega = e.hojas.bodegas[1][e.hojas.bodegas[0].indexOf('id')];
      poner('productos', { id: 'PR-000990', categoria: 'iPhone', modelo: 'IPHONE 13 PRUEBA', capacidad: '128GB', precio_base_A: 1150000, precio_base_B: 1200000, precio_base_C: 1250000 });
      poner('equipos', { id: 'EQ-000990', imei, producto_id: 'PR-000990', procedencia: 'usado', bodega_id: bodega, estado: 'disponible' });
      sessionStorage.setItem('jota_demo_estado', JSON.stringify(e));
    }, IMEI);
    await p.reload(); await p.waitForSelector('.btn-jota');
    const agregar = async () => { const c = p.getByRole('textbox', { name: 'Buscar equipo' }); await c.fill(IMEI); await c.press('Enter'); };
    const cliente = (await t.api('listarTerceros', { tipo: 'cliente' })).find((c) => c.nombre === 'CLIENTE ALFA');
    await t.ir('ventas/nueva?c=' + cliente.id); await agregar();
    await p.locator('.vta-linea').getByText(espera).waitFor();
    assert.match(await p.locator('.vta-linea input').first().inputValue(), /1\.2\d0\.000|1\.1\d0\.000/);
    if (rol === 'asistente') await foto(t, 'precio-viejo');
    assert.equal(await t.desborda(), false);
    await t.ir('ventas/precio?c=' + cliente.id); await agregar();
    await p.locator('main').getByText(espera).first().waitFor();
    // con un precio fijo puesto por el administrador ya no se avisa
    if (rol === 'admin') {
      await t.api('guardarPrecioLista', { producto_id: 'PR-000990', precio_lista: 1500000 });
      await t.ir('inicio/resumen'); await t.ir('ventas/precio?c=' + cliente.id); await agregar();
      await p.locator('main').getByText('Es el precio fijo de la lista: no se conoce el costo.').waitFor();
      assert.doesNotMatch(await texto(p.locator('main')), /puede estar viejo/);
    }
    await t.cerrar();
  }
};
