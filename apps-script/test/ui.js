'use strict';
/**
 * Pruebas de pantallas en un navegador real, sobre la demostración (servidor verdadero, datos ficticios).
 *   node apps-script/test/ui.js            → todas
 *   node apps-script/test/ui.js ventas     → solo test/ui/ventas.ui.js
 *   FOTOS=/carpeta node apps-script/test/ui.js ventas  → además guarda las fotos que pida la prueba
 * Cada archivo exporta async function ({ abrir, assert, foto }) y debe durar menos de un minuto.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { abrir } = require('./navegador');

const DIR = path.join(__dirname, 'ui');
const pedidos = process.argv.slice(2);
const archivos = fs.readdirSync(DIR).filter((f) => f.endsWith('.ui.js')).filter((f) => !pedidos.length || pedidos.includes(f.replace('.ui.js', ''))).sort();

async function correr(f) {
  const t0 = Date.now(), abiertos = [];
  try {
    await require(path.join(DIR, f))({
      assert,
      abrir: async (o) => { const t = await abrir(o); abiertos.push(t); return t; },
      foto: async (t, nombre) => { if (process.env.FOTOS) await t.foto(path.join(process.env.FOTOS, f.replace('.ui.js', '-') + nombre + '.png')); }
    });
    for (const t of abiertos) assert.deepEqual(t.errores, [], 'errores en el navegador');
    return `ok     ${f} (${((Date.now() - t0) / 1000).toFixed(1)} s)`;
  } catch (e) {
    const extra = [];
    for (const t of abiertos) { try { extra.push('  en pantalla: ' + (await t.page.evaluate(() => (document.querySelector('dialog[open]') || document.querySelector('#app')).innerText)).replace(/\s+/g, ' ').slice(0, 500)); if (t.errores.length) extra.push('  errores: ' + t.errores.join(' | ').slice(0, 600)); } catch (x) { /* cerrada */ } }
    return `FALLA  ${f}: ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n  ')}\n${extra.join('\n')}`;
  } finally { for (const t of abiertos) await t.cerrar().catch(() => {}); }
}

(async () => {
  const cola = archivos.slice(), salida = [];
  await Promise.all([0, 1, 2].map(async () => { while (cola.length) { const r = await correr(cola.shift()); salida.push(r); console.log(r); } }));
  const malas = salida.filter((r) => r.startsWith('FALLA')).length;
  console.log(`${salida.length - malas} de ${salida.length} pruebas de pantalla pasaron`);
  process.exit(malas ? 1 : 0);
})();
