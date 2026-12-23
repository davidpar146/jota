'use strict';
/** Inicio (getInicio) cuando faltan costos o hay abonos previos: ninguna cifra en cero o rebajada sin decir por qué. Datos ficticios. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { base } = require('./base');

test('inventario por ubicación: dice a cuántos equipos les falta el costo, solo al administrador', () => {
  const env = base([1000000, 0, '']);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000003'), { bodega_id: 'BO-000002', reparaciones_cop: 150000, costo_total: 150000 }));
  const por = (ses) => Object.fromEntries(env.ok('getInicio', {}, ses).porBodega.map((b) => [b.bodega_id, b]));
  const a = por();
  assert.deepEqual([a['BO-000001'].unidades, a['BO-000001'].costo, a['BO-000001'].sin_costo], [2, 1000000, 1]);
  assert.equal(a['BO-000002'].sin_costo, 1, 'con solo la reparación tampoco se sabe cuánto costó');
  Object.values(por(env.asis)).forEach((b) => assert.deepEqual(Object.keys(b).filter((k) => /costo/.test(k)), []));
});

test('en consignación: la cifra ya descuenta lo que han pagado, y lo dice', () => {
  const env = base();
  env.sembrar('bodegas', [{ id: 'BO-000003', nombre: 'CONSIGNACIÓN - CLIENTE DOS', tipo: 'consignacion', tercero_id: 'TE-000004', activa: true }]);
  env.fijarParametro('contador_BO', 3);
  env.sembrar('consignaciones', [{ id: 'CO-000001', fecha_entrega: '2026-12-01', tercero_id: 'TE-000004', equipo_id: 'EQ-000001', precio_pactado: 1200000, estado: 'en_consignacion', abonado_migrado: 500000 }]);
  env.lock((c) => c.actualizar_('equipos', c.buscar_('equipos', 'id', 'EQ-000001'), { estado: 'consignado', bodega_id: 'BO-000003' }));
  const k = env.ok('getInicio', {}).kpis.find((x) => x.label === 'En consignación');
  assert.equal(k.valor, 700000);
  assert.match(k.nota, /1 equipo al precio pactado menos lo que han pagado/);
});

test('cliente con el plazo vencido: cuenta en amarillo aunque la factura sea reciente, igual que en Cartera', () => {
  const env = base([1000000, 1000000]);
  env.venta('TE-000001', [['EQ-000001', 1500000]], { fecha: '2026-12-10', vence: '2026-12-15' }); // hoy es 20 de diciembre: apenas lleva 10 días, pero ya se venció
  env.venta('TE-000004', [['EQ-000002', 1500000]], { fecha: '2026-12-10', vence: '2026-12-20' }); // vence hoy: todavía está a tiempo
  assert.deepEqual(Array.from(env.ok('getCartera', {}), (c) => c.semaforo), ['verde', 'verde'], 'el semáforo solo cuenta los días desde la factura');
  [[env.admin, 'CLIENTE UNO debe $1.500.000 (10 días)'], [env.asis, 'CLIENTE UNO tiene saldo pendiente (10 días)']].forEach(([ses, dice]) => {
    const r = env.ok('getInicio', {}, ses), a = r.alertas.filter((x) => x.nivel === 'amarillo' && x.texto === dice);
    assert.match(r.kpis.map((k) => k.nota).join(' | '), /\b1 en amarillo/);
    assert.equal(a.length, 1, 'siendo uno solo, dice quién es: ' + r.alertas.map((x) => x.texto).join(' | '));
    assert.equal(a[0].ruta.op + a[0].ruta.params.t, 'estadoTE-000001', 'y lleva a su cuenta');
  });
});
