'use strict';
/**
 * Carga las filas reales de JOTA_DB_inicial.xlsx (privado, no está en el repositorio) (exportadas a
 * fixtures/jota_db_inicial.json con exportar_fixture.py) y comprueba los totales.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { crearEntorno } = require('./harness');

const FIXTURE = path.join(__dirname, 'fixtures', 'jota_db_inicial.json');
// Los datos reales son privados y no van al repositorio: sin el archivo, estas pruebas se saltan.
const SIN_DATOS = !fs.existsSync(FIXTURE) && 'sin datos reales (fixtures/jota_db_inicial.json es privado)';

function entornoReal() {
  const env = crearEntorno();
  const datos = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  for (const [nombre, filas] of Object.entries(datos)) {
    const h = env.libro.insertSheet(nombre);
    h.datos = filas.map((r) => r.slice());
  }
  env.reloj('2026-12-16T10:00:00-05:00');
  return env;
}

test('datos reales: setup no cambia nada y los totales cuadran', { skip: SIN_DATOS }, () => {
  const env = entornoReal();
  const informe = env.ctx.setup();
  // la hoja real se cargó antes de la tasa automática y de la recepción por lote: setup solo agrega lo nuevo
  assert.equal(informe.filter((l) => !/orden distinto|no reconocidas/.test(l)).sort().join(' | '), 'equipos: se agregaron al final imei2, eid, upc | parametros: sembradas tasa_monto_referencia', 'encabezados completos: ' + informe.join(' | '));
  assert.equal(env.filas('parametros').length, 57, 'no siembra claves repetidas');
  assert.equal(env.ctx.setup().filter((l) => !/orden distinto|no reconocidas/.test(l)).length, 0, 'la segunda vez no cambia nada');
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
  env.token('ta', 'imaxxcell880@gmail.com', { exp: String(Math.floor(Date.parse('2026-12-16T16:00:00Z') / 1000)) });
  env.token('ts', 'cfcordoba15@gmail.com', { exp: String(Math.floor(Date.parse('2026-12-16T16:00:00Z') / 1000)) });
  const admin = env.api('login', { idToken: 'ta' }).data.session;
  const asis = env.api('login', { idToken: 'ts' }).data.session;

  const cartera = env.api('getCartera', {}, admin).data;
  const facturas = cartera.flatMap((c) => c.facturas);
  const totalCartera = cartera.reduce((s, c) => s + c.saldo, 0);
  assert.equal(facturas.length, 58);
  assert.equal(totalCartera, 1739554350);
  assert.equal(facturas.filter((f) => /fecha por confirmar/.test(f.observacion)).length, 6);
  assert.ok(facturas.some((f) => f.numero === '555A') && facturas.some((f) => f.numero === '555B'));

  const con = env.api('getConsignaciones', {}, admin).data;
  assert.equal(con.length, 14);
  assert.equal(con.reduce((s, c) => s + c.precio_pactado, 0), 36842000);
  assert.equal(con.reduce((s, c) => s + c.saldo, 0), 29192000);
  assert.ok(con.every((c) => c.imei && c.tercero));

  const ini = env.api('getInicio', {}, admin).data;
  const kpi = (l) => ini.kpis.find((k) => k.label === l).valor;
  // costo_total incluye reparaciones (arquitectura 1): 448.145.900 de costo_cop + 100.000 de la reparación de EQ-000211
  assert.equal(kpi('Inventario a costo'), 448245900);
  const costoCopPropio = env.filas('equipos').filter((e) => e.estado !== 'consignado').reduce((s, e) => s + (Number(e.costo_cop) || 0), 0);
  assert.equal(costoCopPropio, 448145900);
  assert.equal(kpi('Cartera por cobrar'), 1739554350);
  assert.equal(kpi('En consignación'), 29192000);

  const eqs = env.api('listarEquipos', {}, asis).data;
  assert.equal(eqs.length, 242);
  assert.ok(eqs.every((e) => !Object.keys(e).some((k) => /costo/.test(k))), 'sin llaves de costo');
  assert.ok(eqs.some((e) => e.color === 'NEGRA'), 'color leído de la nota');
  const iniAs = env.api('getInicio', {}, asis).data;
  assert.ok(iniAs.porBodega.every((b) => !('costo' in b)));
  assert.equal(iniAs.kpis.some((k) => k.formato === 'cop'), false);

  // escritura sobre datos reales: el siguiente id respeta los contadores migrados
  const r = env.api('recibirEquipo', { imei: '350000000000017', producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000002' }, asis);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.id, 'EQ-000243');
  const t = env.api('trasladarEquipo', { imei: eqs[0].imei, bodega_destino: 'BO-000002' }, asis);
  assert.equal(t.ok, true, JSON.stringify(t));
  assert.equal(env.api('trasladarEquipo', { imei: eqs[0].imei, bodega_destino: 'BO-000003' }, admin).code, 'VALIDATION', 'consignación es fase 2');

  console.log(`[datos reales] cartera ${totalCartera} en ${facturas.length} facturas; inventario a costo ${kpi('Inventario a costo')} (costo_cop ${costoCopPropio}); consignación ${kpi('En consignación')}`);
});
