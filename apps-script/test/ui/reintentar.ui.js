'use strict';
/** Ventanas que piden datos al abrirse: si se cae el internet lo dicen y se vuelve a intentar ahí mismo, sin cerrarlas. Y la Bitácora sale por tandas. */
module.exports = async ({ abrir, assert }) => {
  const t = await abrir({ rol: 'admin', movil: true }), p = t.page, dlg = p.locator('dialog[open]').last(), main = p.locator('main');
  /** La próxima vez que se pida esa acción, no hay internet. */
  const cortar = (accion) => p.evaluate((a) => {
    const antes = API.llamar;
    API.llamar = function (x) { if (x !== a) return antes.apply(API, arguments); API.llamar = antes; return Promise.reject(new Error('No hay internet.')); };
    UI.olvidar();
  }, accion);
  const seRepone = async (espera) => {
    await dlg.getByText('No hay internet.').waitFor(); await dlg.getByRole('button', { name: 'Intentar de nuevo' }).click();
    await espera.first().waitFor(); assert.equal(await dlg.getByText('No hay internet.').count(), 0); assert.equal(await t.desborda(), false);
  };
  const cerrar = async () => { await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]')); };

  await t.ir('inicio/resumen'); await cortar('getTasa'); await main.locator('[data-tasa="historial"]').click();
  await seRepone(dlg.getByText('Se guarda una lectura cada hora')); await cerrar();

  await t.ir('inventario/servicio'); await cortar('listarEquipos'); await main.getByRole('button', { name: 'Registrar arreglo' }).click();
  await seRepone(dlg.locator('.selec-eq')); await cerrar();

  await t.ir('inventario/productos'); await main.locator('.tabla tbody tr').first().waitFor(); await cortar('listarEquipos'); await main.locator('.tabla tbody tr').first().click();
  await seRepone(dlg.locator('.eqp-unidades tbody tr')); await cerrar();

  await t.ir('ventas/clientes'); await main.getByText('CLIENTE ALFA').first().click(); await p.locator('[data-accion="unir"]').waitFor();
  await cortar('getCartera'); await p.locator('[data-accion="unir"]').click(); await seRepone(dlg.locator('.selec-eq')); await cerrar().catch(() => {});

  // 105 cambios de una vez son 15.000 px de alto en el celular: salen 50 y se piden más
  await t.ir('control/bitacora'); await main.locator('tbody tr').first().waitFor();
  const filas = () => main.locator('tbody tr').count(), van = Number((await main.innerText()).match(/(\d+) cambios/)[1]);
  assert.ok(van > 60, 'la demostración trae suficientes'); assert.equal(await filas(), 50);
  await main.getByRole('button', { name: 'Ver más (' + (van - 50) + ')' }).click(); assert.equal(await filas(), Math.min(van, 100));
  await main.getByLabel('Buscar').fill('venta'); await p.waitForTimeout(350); assert.ok(await filas() <= 50, 'al buscar vuelve a la primera tanda');
  await t.cerrar();
};
