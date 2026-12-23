'use strict';
const fs = require('node:fs'), path = require('node:path');
/** La ayuda: cada paso nombra botones que existen, cada "Ir a…" abre su pantalla y al asistente no le salen temas de costos, bancos ni gastos. */
module.exports = async ({ abrir, assert, foto }) => {
  const APP = path.join(__dirname, '..', '..', '..');
  const plano = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  // Los programas de la app, sin la ayuda: un nombre que no esté aquí es un botón que ya no existe o que cambió de nombre
  const programas = plano(['screens.js', 'menu.js'].concat(fs.readdirSync(path.join(APP, 'modulos')).filter((f) => f !== 'ayuda.js').map((f) => 'modulos/' + f)).map((f) => fs.readFileSync(path.join(APP, f), 'utf8')).join('\n'));
  await Promise.all([temas('admin'), temas('asistente'), pantalla()]);

  async function temas(rol) {
    const t = await abrir({ rol, movil: false }), p = t.page;
    const lista = await p.evaluate((admin) => Ayuda.para(admin).flatMap((g) => g.temas), rol === 'admin');
    assert.ok(lista.length > 8, 'hay temas');
    const nombres = (x) => x.pasos.join(' ').split('**').filter((y, i) => i % 2);
    for (const x of lista) for (const n of nombres(x)) assert.ok(programas.includes(plano(n)), `"${n}", de "${x.pregunta}", no está en la app`);
    if (rol === 'asistente') {
      const todo = JSON.stringify(lista);
      assert.doesNotMatch(todo, /costo|ganancia|margen|4x1000|USDT|gasto|banco/i, 'nada de lo que el asistente no ve');
      assert.ok(!lista.some((x) => /^(finanzas|control)\//.test(x.ruta)));
    }
    for (const ruta of new Set(lista.map((x) => x.ruta))) {
      await t.ir(ruta);
      assert.equal(await p.evaluate(() => location.hash.slice(1)), ruta, 'se abre ' + ruta);
      if (ruta === 'cartera/estado') { await p.locator('main').getByRole('button', { name: /CLIENTE ALFA/ }).click(); await t.quieto(); } // los botones salen al elegir el cliente
      const seVe = plano(await p.evaluate(() => { document.querySelectorAll('main details').forEach((d) => { d.open = true; }); return document.querySelector('main').innerText; }));
      for (const x of lista.filter((y) => y.ruta === ruta && nombres(y).length)) {
        let donde = seVe;
        if (/^Abra la factura/.test(x.pasos[0])) { // esos botones están dentro de la factura
          await p.locator('main tbody tr', { hasText: '0008' }).first().click();
          await p.locator('dialog[open]', { hasText: 'Factura 0008' }).waitFor();
          donde = plano(await p.locator('dialog[open]').innerText());
          for (const n of /^Corregir/.test(x.pregunta) ? nombres(x) : nombres(x).slice(0, 1)) assert.ok(donde.includes(plano(n)), `en la factura no está "${n}"`);
          await p.keyboard.press('Escape'); await p.locator('dialog[open]').waitFor({ state: 'detached' });
        }
        assert.ok(nombres(x).some((n) => donde.includes(plano(n))), `en ${ruta} no se ve ninguno de los botones de "${x.pregunta}"`);
      }
    }
    assert.deepEqual(t.errores, []);
    await t.cerrar();
  }

  async function pantalla() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    // el "?" de una pantalla abre la ayuda con lo de esa pantalla de primero
    await t.ir('cartera/abonos');
    assert.equal(await t.desborda(), false);
    await p.getByRole('button', { name: 'Ayuda de esta pantalla' }).click(); await t.quieto();
    await p.getByRole('heading', { name: 'En la pantalla donde estaba' }).waitFor();
    const primero = p.locator('.ayuda-tema').first();
    assert.equal(await primero.locator('summary').innerText(), 'Registrar un abono');
    assert.ok(await primero.getByText('Se paga la factura más vieja').isVisible(), 'ya está abierto');
    await foto(t, 'ayuda-abonos');
    // buscar con una palabra, con tilde o sin ella
    const busca = p.getByRole('searchbox', { name: '¿Qué quiere hacer?' });
    await busca.fill('consignacion'); await p.waitForTimeout(260);
    assert.ok(await p.locator('.ayuda-tema', { hasText: 'Entregar equipos en consignación' }).isVisible());
    await busca.fill('conciliacion'); await p.waitForTimeout(260);
    assert.equal(await p.locator('.ayuda-tema').count(), 1);
    await foto(t, 'ayuda-buscar');
    await p.getByRole('button', { name: 'Ir a Finanzas › Conciliar' }).click(); await t.quieto();
    assert.equal(await p.evaluate(() => location.hash), '#finanzas/conciliar');
    await t.ir('inicio/ayuda');
    assert.equal(await p.getByRole('button', { name: 'Ayuda de esta pantalla' }).count(), 0);
    await p.getByRole('searchbox').fill('zzzz'); await p.waitForTimeout(260);
    await p.getByText('No hay nada con esas palabras').waitFor();
    assert.equal(await t.desborda(), false);
    assert.deepEqual(t.errores, []);
    await t.cerrar();
  }
};
