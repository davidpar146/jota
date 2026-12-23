'use strict';
/**
 * Carga las filas reales de JOTA_DB_inicial.xlsx (exportadas a jota_db_inicial.json) y comprueba los totales.
 * Ni los datos ni los totales están en el repositorio, que es público: se leen de la carpeta privada que indique
 * JOTA_DATOS_REALES (jota_db_inicial.json y, a su lado, esperado.json).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { crearEntorno } = require('./harness');

const FIXTURE = process.env.JOTA_DATOS_REALES || path.join(__dirname, 'fixtures', 'jota_db_inicial.json');
// Los datos reales son privados y no van al repositorio: sin el archivo, estas pruebas se saltan.
const ESPERADO = path.join(path.dirname(FIXTURE), 'esperado.json');
const SIN_DATOS = !(fs.existsSync(FIXTURE) && fs.existsSync(ESPERADO)) && 'sin datos reales (son privados)';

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

test('datos reales: la actualización no pierde nada y los totales cuadran', { skip: SIN_DATOS }, () => {
  const env = entornoReal(), esp = JSON.parse(fs.readFileSync(ESPERADO, 'utf8'));
  const antes = Object.fromEntries(['equipos', 'ventas', 'abonos', 'aplicacion_abonos', 'consignaciones', 'gastos', 'terceros', 'productos', 'plan_capital'].map((t) => [t, env.filas(t)]));
  const informe = env.ctx.setup();
  // lo que ya estaba queda igual, columna por columna; solo se agregan columnas, pestañas y parámetros. Las notas del Excel pasan a palabras normales y su original queda en nota_carga
  const NOTAS = { equipos: 'nota', terceros: 'nota', consignaciones: 'nota', ventas: 'observacion', abonos: 'nota' };
  for (const [t, filas] of Object.entries(antes)) {
    const ahora = env.filas(t);
    assert.equal(ahora.length, filas.length, t);
    filas.forEach((f, i) => Object.keys(f).forEach((k) => assert.equal(String(ahora[i][k === NOTAS[t] ? 'nota_carga' : k]), String(f[k]), `${t} ${f.id} ${k}`)));
    if (NOTAS[t]) ahora.forEach((f) => assert.doesNotMatch(f[NOTAS[t]], /[Oo]rigen |[Mm]igrad|SIN COSTO|fila \d|EQUIPOS|dueño|FIFO/, `${t} ${f.id}`));
  }
  assert.ok(env.filas('equipos').filter((e) => e.color).length > 0, 'el color que venía en la nota queda en su columna');
  assert.ok(informe.includes(`gastos: ${esp.gastos} enlazados a su categoría`), informe.join(' | '));
  assert.equal(env.filas('gastos').every((g) => g.categoria_id), true);
  assert.equal(env.filas('parametros').length, new Set(env.filas('parametros').map((p) => p.clave)).size, 'no siembra claves repetidas');
  assert.equal(env.ctx.setup().filter((l) => !/no reconocidas/.test(l)).length, 0, 'la segunda vez no cambia nada');
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
  env.usuarios();
  env.token('ta', 'admin@ejemplo.com', { exp: String(Math.floor(Date.parse('2026-12-16T16:00:00Z') / 1000)) });
  env.token('ts', 'asistente@ejemplo.com', { exp: String(Math.floor(Date.parse('2026-12-16T16:00:00Z') / 1000)) });
  const admin = env.api('login', { idToken: 'ta' }).data.session;
  const asis = env.api('login', { idToken: 'ts' }).data.session;

  const cartera = env.api('getCartera', {}, admin).data;
  const facturas = cartera.flatMap((c) => c.facturas);
  const totalCartera = cartera.reduce((s, c) => s + c.saldo, 0);
  assert.equal(facturas.length, esp.facturas);
  assert.equal(totalCartera, esp.cartera);
  assert.equal(facturas.filter((f) => !f.fecha && /fecha por confirmar/i.test(f.observacion)).length, esp.facturas_sin_fecha);
  assert.ok(esp.numeros.every((n) => facturas.some((f) => f.numero === n)));

  const con = env.api('getConsignaciones', {}, admin).data;
  assert.equal(con.length, esp.consignaciones);
  assert.equal(con.reduce((s, c) => s + c.precio_pactado, 0), esp.consignacion_pactado);
  assert.equal(con.reduce((s, c) => s + c.saldo, 0), esp.consignacion_saldo);
  assert.ok(con.every((c) => c.imei && c.tercero));

  const ini = env.api('getInicio', {}, admin).data;
  const kpi = (l) => ini.kpis.find((k) => k.label === l).valor;
  assert.equal(kpi('Inventario a costo'), esp.inventario_costo, 'costo_total incluye reparaciones');
  const costoCopPropio = env.filas('equipos').filter((e) => e.estado !== 'consignado').reduce((s, e) => s + (Number(e.costo_cop) || 0), 0);
  assert.equal(costoCopPropio, esp.costo_cop_propio);
  assert.equal(kpi('Cartera por cobrar'), esp.cartera);
  assert.equal(kpi('En consignación'), esp.consignacion_saldo);

  const eqs = env.api('listarEquipos', {}, asis).data;
  assert.equal(eqs.length, esp.equipos);
  assert.ok(eqs.every((e) => !Object.keys(e).some((k) => /costo/.test(k))), 'sin llaves de costo');
  assert.ok(eqs.some((e) => e.color === 'NEGRA'), 'color leído de la nota');
  const iniAs = env.api('getInicio', {}, asis).data;
  assert.ok(iniAs.porBodega.every((b) => !('costo' in b)));
  assert.equal(iniAs.kpis.some((k) => k.formato === 'cop'), false);

  // escritura sobre datos reales: el siguiente id respeta los contadores migrados
  const r = env.api('recibirEquipo', { imei: '350000000000017', producto_texto: 'IPHONE 17', procedencia: 'nuevo', bodega_id: 'BO-000002' }, asis);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.id, esp.siguiente_equipo);
  const t = env.api('trasladarEquipo', { imei: eqs[0].imei, bodega_destino: 'BO-000002' }, asis);
  assert.equal(t.ok, true, JSON.stringify(t));
  assert.equal(env.api('trasladarEquipo', { imei: eqs[0].imei, bodega_destino: 'BO-000003' }, admin).code, 'VALIDATION', 'a consignación se entrega desde Cartera');
});

test('datos reales: nada de lo que consulta el asistente trae lo que costó, tampoco dentro de un nombre o una nota', { skip: SIN_DATOS }, () => {
  const env = entornoReal(), malos = [];
  env.ctx.setup();
  env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
  env.usuarios();
  env.token('ts', 'asistente@ejemplo.com', { exp: String(Math.floor(Date.parse('2026-12-16T16:00:00Z') / 1000)) });
  const asis = env.api('login', { idToken: 'ts' }).data.session, dice = /usdt|\busd|us\$|cost[oó]|margen|ganancia|utilidad|p[eé]rdida|comprad[oa] (a|en)/i;
  const pedir = (accion, data) => { const r = env.api(accion, data, asis); assert.equal(r.ok, true, accion + ': ' + r.error); return r.data; };
  // El mensaje dice dónde está, sin repetir el texto: estos datos son privados.
  const revisar = (o, donde) => Object.entries(o || {}).forEach(([k, v]) => {
    if (v && typeof v === 'object') revisar(v, donde + '.' + (v.id || k));
    else if (/^(nota|producto|productos|modelo|capacidad|color|descripcion|observacion|motivo)$/.test(k) && dice.test(String(v))) malos.push(donde + '.' + k);
  });
  revisar(pedir('listarEquipos', { estado: 'todos' }), 'equipos');
  revisar(pedir('listarProductos', { incluir_inactivos: true }), 'productos');
  revisar(pedir('listarTerceros', { incluirInactivos: true }), 'terceros');
  revisar(pedir('listarVentas', {}), 'ventas');
  revisar(pedir('historialConsignaciones', {}), 'consignaciones');
  revisar(pedir('listarReparaciones', {}), 'reparaciones');
  revisar(pedir('datosListaPrecios', {}), 'lista de precios para clientes');
  env.filas('equipos').forEach((e) => {
    const o = pedir('getEquipo', { id: e.id }), t = JSON.stringify(Object.assign({}, o, { venta: null, consignacion: null })); // el precio de venta puede coincidir con el costo
    revisar(o.movimientos, 'historial de ' + e.id);
    [e.costo_usdt, e.costo_cop, e.costo_total, e.reparaciones_cop].map(Number).filter((n) => n > 100).forEach((n) => { if (new RegExp('(?<![\\d.,])' + n + '(?!\\d)').test(t)) malos.push('costo de ' + e.id); });
  });
  assert.deepEqual([...new Set(malos)], []);
});
